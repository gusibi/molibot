import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { RealSuperMomoExecutor, type ExecutionSession } from "./executor.js";

test("steer refuses a replacement run after preparing attachments", async () => {
  let activeRunId = "original";
  const steered: string[] = [];
  const runner = {
    snapshotActiveRun: () => ({ runId: activeRunId }),
    steer: () => { steered.push(activeRunId); return true; }
  };
  const executor = Object.create(RealSuperMomoExecutor.prototype) as RealSuperMomoExecutor;
  Object.assign(executor, {
    runtimeFor: () => ({ store: { forSession: () => ({ getWorkspaceDir: () => "" }) } }),
    liveRunner: () => ({ runner }),
    loadInboundAttachments: async () => {
      activeRunId = "replacement";
      return [];
    }
  });
  const session: ExecutionSession = {
    conversation: { kind: "agent", agentId: "default", conversationId: "conversation" },
    conversationId: "conversation", agentId: "default", externalUserId: "owner", runnerChatId: "chat"
  };
  assert.deepEqual(await executor.steer({ session, runId: "original", text: "再加上分地区的数据" }), { accepted: false });
  assert.equal(activeRunId, "replacement");
  assert.deepEqual(await executor.steer({ session, text: "再加一列" }), { accepted: false });
  assert.deepEqual(steered, []);
  assert.deepEqual(await executor.steer({ session, runId: "replacement", text: "再加一列" }), { accepted: true, runId: "replacement" });
  assert.deepEqual(steered, ["replacement"]);
});

test("concurrent first default selections leave exactly one persisted conversation", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "momo-default-session-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, ["--import", "./scripts/register-loader.js", "--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import { getRuntime } from './src/lib/server/app/runtime.ts';
    import { RealSuperMomoExecutor, superMomoExternalUserId } from './src/lib/server/superMomo/executor.ts';
    import { SuperMomoService } from './src/lib/server/superMomo/service.ts';
    import { SuperMomoStore, superMomoScopeKey } from './src/lib/server/superMomo/store.ts';

    const scope = { kind: 'app', operatorId: 'owner', workspaceId: 'personal' };
    const scopeKey = superMomoScopeKey(scope);
    const runtime = getRuntime();
    const store = new SuperMomoStore(process.env.DATA_DIR + '/momo-test.sqlite');
    const executor = new RealSuperMomoExecutor();
    const originalCreate = executor.createOrResolveSession.bind(executor);
    let releaseCreation;
    const creationBarrier = new Promise(resolve => { releaseCreation = resolve; });
    let creationStarted;
    const started = new Promise(resolve => { creationStarted = resolve; });
    executor.createOrResolveSession = async (input) => {
      creationStarted();
      await creationBarrier;
      return originalCreate(input);
    };
    const executed = [];
    executor.run = async (input) => {
      executed.push(input.session.conversationId);
      return { status: 'completed', text: '已完成' };
    };
    const service = new SuperMomoService({
      store, executor, preferences: null, tasks: [],
      routeClassifier: async () => ({ intent: 'clarify' }),
      resolveScopeContext: () => ({
        scopeKey, workspaceId: scope.workspaceId, settings: runtime.getSettings(),
        access: { enabled: true, agentIds: ['default'], projectIds: [], defaultAgentId: 'default' }
      })
    });
    const a = await service.submit({ scope, text: '帮我整理一份技术报告' });
    const b = await service.submit({ scope, text: '帮我整理另一份技术报告' });
    const selectDefault = (result) => service.submit({
      scope, text: '', clarificationId: result.clarification.id, clarificationOptionId: 'continue_default'
    });
    const first = selectDefault(a);
    await started;
    const second = selectDefault(b);
    try {
      // Let the second selection reach dispatch while the first session is still being created.
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(store.getRequest(b.request.id).status, 'queued');
    } finally {
      releaseCreation();
    }
    const submissions = await Promise.all([first, second]);
    const settled = await Promise.all(submissions.map(result => service.waitForRequest(result.request.id, 1000)));
    assert.deepEqual(settled.map(request => request.status), ['completed', 'completed']);
    const conversationId = settled[0].conversationId;
    assert.ok(conversationId);
    assert.deepEqual(settled.map(request => request.conversationId), [conversationId, conversationId]);
    assert.deepEqual(executed, [conversationId, conversationId]);
    assert.deepEqual(runtime.sessions.listConversations('web', superMomoExternalUserId(scope))
      .map(conversation => conversation.id), [conversationId]);
    store.close();
    process.exit(0);
  `], { env: { ...process.env, DATA_DIR: root, DB_DIR: join(root, "db"), PI_CODING_AGENT_DIR: join(root, "pi") }, timeout: 15_000 });
});

test("App caches and refreshes model-generated profiles, then dispatches through the real classifier and Runner", { timeout: 60_000 }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "momo-dispatch-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const requests: Array<{ model: string; messages: Array<{ role: string; content: unknown }> }> = [];
  let researchGenerations = 0;
  let defaultReturnedEmpty = false;
  let finishPausedAnswer: (() => void) | undefined;
  const provider = createServer(async (req, res) => {
    if (req.method === "POST" && req.url === "/test/release-preview") {
      finishPausedAnswer?.();
      res.writeHead(204).end();
      return;
    }
    if (!req.url?.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw) as typeof requests[number];
    requests.push(request);
    const prompt = request.messages.map(({ content }) => String(content)).join("\n");
    const routing = prompt.includes("First check ALL sessions");
    const generation = prompt.includes("Create a short routing profile");
    let text = `ANSWER_FROM_${request.model}`;
    if (generation) {
      const metadata = JSON.parse(String(request.messages.find((message) => message.role === "user")?.content));
      const research = metadata.id === "researcher";
      const empty = research && request.model === "general" && !defaultReturnedEmpty;
      if (empty) defaultReturnedEmpty = true;
      else if (research) researchGenerations++;
      text = empty ? "" : research && researchGenerations === 3 ? '{"name":"缺少选用条件"}' : JSON.stringify({
        name: research ? (researchGenerations === 1 ? "港股研究员" : "港股投研顾问") : "领域助手",
        description: research ? "汇总港股行情和公司估值资料" : "根据获准资料整理领域任务",
        useWhen: research ? "查询港股行情、公司财报或估值" : "用户明确指定本领域助手",
        avoidWhen: research ? "通用问答和运营项目的私有账号数据" : "普通问答或其他领域已有明确负责人"
      });
    } else if (routing) {
      const state = String(request.messages.find(({ role }) => role === "user")?.content);
      const input = state.startsWith("{") ? JSON.parse(state) : { request: state.replace(/^request: /, "") };
      const sessions = input.targets.flatMap((t: any) => t.sessions);
      const current = sessions.find((s: any) => s.current);
      const investmentChoice = input.targets.find((t: any) => t.name === "港股投研顾问");
      const investment = /长鑫存储|台积电/.test(input.request);
      const followUp = input.request === "毛利率差距呢？" && current?.turns.at(-1)?.user.includes("长鑫存储")
        && current.turns.at(-1).assistant?.includes("ANSWER_FROM_research");
      const related = input.request === "那气压降低后呢？" && current?.turns.at(-1)?.user.includes("沸腾");
      const earlier = input.request === "回到之前的两家公司，再比较一下研发投入。" &&
        sessions.find((c: any) => c.turns.some((t: any) => t.user.includes("长鑫存储和中芯国际") && t.assistant?.includes("ANSWER_FROM_research")));
      const session = earlier || ((followUp || related) && current);
      const level = session ? "continue_" + session.id
        : "new_" + (investment ? investmentChoice : input.targets.find((t: any) => t.isDefault))?.id;
      text = JSON.stringify({ level, confidence: investment ? 0.52 : followUp ? 0.95 : 0.65 });
    }
    const base = { id: "test", object: "chat.completion.chunk", created: 1, model: request.model };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    function writeDelta(content: string) {
      res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] })}\n\n`);
    }
    if (!routing && !generation && prompt.includes("我的记忆索引") && !request.messages.some(m => m.role === "tool")) {
      const tool = { index: 0, id: "call_lookup", type: "function", function: {
        name: "memory_read", arguments: JSON.stringify({ action: "list_index", label: "查阅主题" })
      } };
      res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [tool] }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    if (!routing && !generation && prompt.includes("我的记忆索引") && request.messages.some(m => m.role === "tool")) {
      const release = new Promise<void>((resolve) => { finishPausedAnswer = resolve; });
      writeDelta("索引中没有主题。");
      await release;
    }
    if (!routing && !generation && prompt.includes("长鑫存储和中芯国际")
      && String(request.messages.filter(({ role }) => role === "user").at(-1)?.content).includes("长鑫存储和中芯国际")) {
      const release = new Promise<void>((resolve) => { finishPausedAnswer = resolve; });
      writeDelta("先比较两家公司的业务。");
      await release;
    }
    writeDelta(text);
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  t.after(() => { finishPausedAnswer?.(); provider.close(); });
  const { port } = provider.address() as { port: number };

  await promisify(execFile)(process.execPath, ["--import", "./scripts/register-loader.js", "--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import { mkdirSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { getProjectStore } from './src/lib/server/projects/store.ts';
    import { getRuntime } from './src/lib/server/app/runtime.ts';
    import { getSuperMomoService, setSuperMomoServiceForTests } from './src/lib/server/superMomo/service.ts';
    import { RealSuperMomoExecutor, superMomoExternalUserId } from './src/lib/server/superMomo/executor.ts';
    import { POST, GET } from './src/routes/api/super-momo/+server.ts';

    const runtime = getRuntime();
    const settings = runtime.getSettings();
    const modelKey = (id) => 'custom|local-momo-test|' + id;
    const agents = Array.from({ length: 99 }, (_, i) => ({
      id: 'specialist-' + String(i).padStart(2, '0'), name: 'Specialist ' + i, description: 'Domain ' + i, enabled: true
    }));
    agents.push({ id: 'researcher', name: 'Researcher', description: '', enabled: true,
      modelRouting: { textModelKey: modelKey('research') } });
    runtime.updateSettings({
      providerMode: 'custom', defaultCustomProviderId: 'local-momo-test', defaultAgentId: 'default', permissionMode: 'accept_edits',
      customProviders: [{ id: 'local-momo-test', name: 'Local test', enabled: true, protocol: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:${port}/v1', apiKey: 'test', path: '/chat/completions', defaultModel: 'general',
        models: ['general', 'research', 'decision'].map(id => ({ id, enabled: true, tags: ['text'], supportedRoles: ['system','user','assistant','tool','developer'] })) }],
      modelRouting: { ...settings.modelRouting, textModelKey: modelKey('general') },
      modelFallback: { ...settings.modelFallback, mode: 'same-provider' },
      adaptiveThinking: { ...settings.adaptiveThinking, selectedDecisionModelId: '', decisionModels: [] },
      agents: [...settings.agents.filter(a => a.id === 'default'), ...agents]
    });

    const skillDir = join(process.env.DATA_DIR, 'sessions', 'researcher', 'skills', 'hong-kong-market');
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, 'SKILL.md'), [
      '---', 'name: hong-kong-market', 'description: 港股行情和投资研究', '---', 'PRIVATE_SKILL_BODY'
    ].join('\\n'));

    const url = new URL('http://localhost/api/super-momo?view=config');
    const config = async () => (await (await GET({ url })).json()).config;
    async function post(body) {
      return (await POST({ url, request: new Request(url, { method: 'POST', body: JSON.stringify(body) }) })).json();
    }
    const initial = await config();
    assert.equal(initial.appRouting.eligibleAgents.length, 100);
    assert.equal(initial.appRouting.recommendedAgentIds.length, 5);
    assert.equal(initial.appRouting.confirmedAgentIds, null);
    assert.deepEqual(initial.allowed.agentIds, ['default']);
    const chosen = ['researcher', ...initial.appRouting.recommendedAgentIds.filter(id => id !== 'researcher').slice(0, 4)];
    assert.equal((await post({ action: 'app_routing_save', agentIds: [...chosen, 'specialist-98'] })).ok, false);
    assert.equal((await post({ action: 'app_routing_save', agentIds: ['missing'] })).ok, false);
    const profileAction = { action: 'app_routing_profile', agentId: 'researcher' };
    const [initialized, shared] = await Promise.all([post(profileAction), post(profileAction)]);
    assert.equal(initialized.ok, true, JSON.stringify(initialized));
    assert.equal(initialized.profile.name, '港股研究员');
    assert.deepEqual(shared.profile, initialized.profile);
    assert.deepEqual((await post(profileAction)).profile, initialized.profile);
    assert.equal((await post({ action: 'app_routing_save', agentIds: chosen })).ok, true);
    const refreshed = await post({ ...profileAction, refresh: true });
    assert.equal(refreshed.profile.name, '港股投研顾问');
    assert.equal((await post({ ...profileAction, refresh: true })).error, 'momo_routing_profile_invalid');
    assert.deepEqual((await post(profileAction)).profile, refreshed.profile);
    assert.equal(runtime.getSettings().agents.find(a => a.id === 'researcher').name, 'Researcher');
    const saved = await config();
    getSuperMomoService().store.close();
    setSuperMomoServiceForTests(undefined);
    const reloaded = await config();
    assert.deepEqual(reloaded, saved);
    assert.deepEqual(reloaded.appRouting.confirmedAgentIds, chosen);
    assert.deepEqual(reloaded.allowed.agentIds, ['default', ...chosen]);
    assert.equal(reloaded.agents.find(agent => agent.id === 'researcher').routingProfile.name, '港股投研顾问');
    async function submit(text, expectedAgent, expectedResponse, preview = "") {
      const result = await post({ action: 'submit', text });
      assert.equal(result.ok, true);
      const service = getSuperMomoService();
      if (preview) {
        try {
          const historyUrl = new URL('http://localhost/api/super-momo?view=history');
          let group;
          const deadline = Date.now() + 3000;
          do {
            const history = await (await GET({ url: historyUrl })).json();
            group = history.items.find(item => item.request.id === result.request.id);
            if (group?.request.streamingText) break;
            await new Promise(resolve => setTimeout(resolve, 25));
          } while (Date.now() < deadline);
          assert.equal(group?.request.status, 'running');
          assert.equal(group?.request.streamingText, preview);
          assert.equal(group.messages.some(m => m.role === 'assistant'), false);
        } finally {
          await fetch('http://127.0.0.1:${port}/test/release-preview', { method: 'POST' });
        }
      }
      const completed = await service.waitForRequest(result.request.id, 10000);
      assert.equal(completed.status, 'completed', JSON.stringify(completed));
      assert.equal(completed.agentId, expectedAgent);
      const routed = service.store.listActivities(completed.scopeKey, { requestId: completed.id, kinds: ['request_routed'] })[0];
      assert.ok(routed.detail.classification.model);
      assert.deepEqual(routed.detail.attempts, ["selected"]);
      assert.equal(routed.detail.modelCalls, 1);
      if (text === "毛利率差距呢？") {
        assert.equal(routed.detail.classification.choice, "continue_S1");
        assert.equal(routed.detail.classification.confidence, 0.95);
        assert.doesNotMatch(JSON.stringify(routed.detail), /ANSWER_FROM_research/);
      }
      const owner = superMomoExternalUserId(reloaded.scope);
      assert.equal(runtime.sessions.getConversationById(completed.conversationId, 'web', owner)?.agentId, expectedAgent);
      assert.equal(completed.streamingText, undefined);
      assert.doesNotMatch(JSON.stringify(runtime.sessions.listMessages(completed.conversationId)), /Use the results already available/);
      const answers = service.store.listMessagesForRequest(completed.id).filter(m => m.role === 'assistant');
      assert.deepEqual(answers.map(m => m.content), [preview + expectedResponse]);
      return completed.conversationId;
    }
    const analysis = await submit('帮我分析一下长鑫存储和中芯国际', 'researcher', 'ANSWER_FROM_research', '先比较两家公司的业务。');
    assert.equal(await submit('毛利率差距呢？', 'researcher', 'ANSWER_FROM_research'), analysis);
    assert.notEqual(await submit('台积电最近一季的营收是多少？', 'researcher', 'ANSWER_FROM_research'), analysis);
    runtime.updateSettings({ adaptiveThinking: {
      ...runtime.getSettings().adaptiveThinking, selectedDecisionModelId: 'llm',
      decisionModels: [{ id: 'llm', provider: 'llm', enabled: true, llmModelKey: modelKey('decision') }]
    } });
    assert.equal((await post({ action: 'app_routing_profile', agentId: chosen[1], refresh: true })).ok, true);
    const boiling = await submit('水在标准大气压下多少度沸腾？', 'default', 'ANSWER_FROM_general');
    assert.equal(await submit('那气压降低后呢？', 'default', 'ANSWER_FROM_general'), boiling);
    assert.notEqual(await submit('我的记忆索引里有哪些主题？', 'default', 'ANSWER_FROM_general', '索引中没有主题。'), boiling);

    assert.equal(await submit('回到之前的两家公司，再比较一下研发投入。', 'researcher', 'ANSWER_FROM_research'), analysis);
    const project = getProjectStore().create({ name: 'Market Digest', createDirectory: true,
      instructions: 'PRIVATE_PROJECT_INSTRUCTIONS' });
    const projectAction = { action: 'project_routing_profile', projectId: project.id };
    assert.equal((await post({ ...projectAction, projectId: 'missing' })).error, 'project_not_authorized');
    const generated = await post(projectAction);
    assert.equal(generated.ok, true, JSON.stringify(generated));
    assert.deepEqual((await post(projectAction)).profile, generated.profile);
    assert.equal((await post({ ...projectAction, refresh: true })).ok, true);
    const afterProject = await config();
    assert.equal(afterProject.projects.find(p => p.id === project.id).routingProfile.useWhen, generated.profile.useWhen);
    assert.equal(getProjectStore().get(project.id).instructions, 'PRIVATE_PROJECT_INSTRUCTIONS');
    getSuperMomoService().store.close();
    setSuperMomoServiceForTests(undefined);
    assert.deepEqual((await config()).projects, afterProject.projects);
    const executor = new RealSuperMomoExecutor();
    const scope = { kind: 'bot', channel: 'feishu', instanceId: 'test', chatId: 'test', senderId: 'owner', isGroup: false };
    const target = { kind: 'agent', agentId: 'default' };
    const workspaceId = 'local-channel';
    const session = await executor.createOrResolveSession({ scope, target, workspaceId, newSession: true });
    const workspaceDir = join(process.env.DATA_DIR, 'source');
    mkdirSync(join(workspaceDir, 'attachments'), { recursive: true });
    writeFileSync(join(workspaceDir, 'attachments', 'test-note.txt'), 'sample');
    const media = { workspaceDir, imageContents: [], attachments: [{ local: 'attachments/test-note.txt',
      original: 'test-note.txt', mediaType: 'file', isImage: false, isAudio: false }] };
    const run = { scope, target, workspaceId, session, text: '附件传递测试', requestId: 'test-media', media, hooks: {} };
    const result = await executor.run(run);
    assert.equal(result.status, 'completed');
    const appScope = { kind: 'app', operatorId: 'owner', workspaceId: 'personal' };
    const appSession = await executor.createOrResolveSession({ scope: appScope, target, workspaceId: 'personal', newSession: true });
    const appResult = await executor.run({
      scope: appScope, target, workspaceId: 'personal', session: appSession, text: '桌面附件传递测试', requestId: 'test-app-media',
      media: { workspaceDir, imageContents: [], attachments: [{ local: 'attachments/test-note.txt', original: 'test-note.txt', mediaType: 'file', isImage: false, isAudio: false, workspaceDir }] },
      hooks: {}
    });
    assert.equal(appResult.status, 'completed');
    media.attachments[0].local = '../source/attachments/../../settings.json';
    await assert.rejects(executor.run(run), /invalid_channel_attachment|ENOENT/);
    process.exit(0);
  `], { env: { ...process.env, DATA_DIR: root, DB_DIR: join(root, "db"), PI_CODING_AGENT_DIR: join(root, "pi") }, timeout: 45_000 });

  const routes = requests.filter((request) => JSON.stringify(request.messages).includes("First check ALL sessions"));
  assert.deepEqual(routes.map((request) => request.model), ["general", "general", "general", "decision", "decision", "decision", "decision"]);
  const generations = requests.filter((request) => JSON.stringify(request.messages).includes("Create a short routing profile"));
  assert.deepEqual(generations.map(({ model }) => model), ["general", "research", ...Array(6).fill("general"), "decision", "decision", "decision"]);
  assert.equal(generations.filter((request) => JSON.stringify(request.messages).includes("specialist Project")).length, 2);
  assert.match(JSON.stringify(generations), /港股行情和投资研究/);
  assert.doesNotMatch(JSON.stringify(generations), /PRIVATE_SKILL_BODY|PRIVATE_PROJECT_INSTRUCTIONS|apiKey|specialist-98/);
  for (const route of routes) {
    const prompt = JSON.stringify(route.messages);
    const state = JSON.parse(String(route.messages.find(m => m.role === "user")?.content));
    const profile = state.targets.find((t: any) => t.name === "港股投研顾问");
    assert.equal(profile.useWhen, "查询港股行情、公司财报或估值");
    assert.equal(profile.avoidWhen, "通用问答和运营项目的私有账号数据");
    assert.equal(state.targets.filter((t: any) => t.kind === "agent" && !t.isDefault).length, 5);
    assert.equal(state.targets.filter((t: any) => t.isDefault).length, 1);
    assert.doesNotMatch(prompt, /specialist-98|PRIVATE_SKILL_BODY|PRIVATE_PROJECT_INSTRUCTIONS/);
    for (const session of state.targets.flatMap((t: any) => t.sessions)) {
      assert.match(session.id, /^S[0-9]+$/);
      for (const turn of session.turns) assert.match(turn.time, /T[0-9:]+[+-][0-9]+:[0-9]+$/);
    }
  }
  const turns = requests.filter((request) => !routes.includes(request) && !generations.includes(request));
  const channel = turns.find(({ messages }) => JSON.stringify(messages).includes("附件传递测试"));
  assert.ok(channel);
  assert.match(JSON.stringify(channel.messages), /test-note\.txt/);
  assert.match(JSON.stringify(channel.messages), /reading this in feishu/);
  assert.doesNotMatch(JSON.stringify(channel.messages), /Rich Response UI \(Desktop/);
  const desktopAttachment = turns.find(({ messages }) => JSON.stringify(messages).includes("桌面附件传递测试"));
  assert.ok(desktopAttachment);
  assert.match(JSON.stringify(desktopAttachment.messages), /test-note\.txt/);
  const lookup = turns.filter(({ messages }) => JSON.stringify(messages).includes("我的记忆索引"));
  assert.equal(lookup.length, 2, "one tool call and its normal continuation, no extra generation");
  assert.doesNotMatch(JSON.stringify(lookup[0].messages), /Use the results already available/);
  assert.match(JSON.stringify(lookup[1].messages), /Use the results already available/);
  const resumed = turns.find(({ messages }) => JSON.stringify(messages).includes("回到之前的两家公司，再比较一下研发投入。"));
  assert.equal(resumed?.model, "research");
  assert.match(JSON.stringify(resumed?.messages), /长鑫存储和中芯国际/);
  assert.doesNotMatch(JSON.stringify(resumed?.messages), /水在标准大气压下多少度沸腾|台积电最近一季/);
  const continuation = turns.find(({ messages }) => JSON.stringify(messages).includes("那气压降低后呢？"));
  assert.ok(continuation);
  assert.match(JSON.stringify(continuation.messages), /水在标准大气压下多少度沸腾/);
  assert.match(JSON.stringify(continuation.messages), /without a fixed opening label/);
  assert.doesNotMatch(JSON.stringify(continuation.messages), /Lead with the shortest supported answer/);
  assert.ok(turns.some(({ model, messages }) => model === "research" && JSON.stringify(messages).includes("长鑫存储和中芯国际")));
  assert.ok(turns.some(({ model, messages }) => model === "general" && JSON.stringify(messages).includes("水在标准大气压下")));
});

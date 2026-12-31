import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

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
    const routing = prompt.includes("Select the single authorized agent or project");
    const investmentChoice = /\b(a\d+): \[Agent\] 港股投研顾问 \(id: researcher\)/.exec(prompt)?.[1];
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
      const investment = /长鑫存储|台积电/.test(input.request);
      const followUp = input.request === "毛利率差距呢？" && input.previousRequestInFocusedConversation?.includes("长鑫存储");
      const level = followUp ? "continue" : investment ? (investmentChoice ?? "clarify") : "none";
      text = JSON.stringify({ level, confidence: investment ? 0.52 : 0.95 });
    }
    const base = { id: "test", object: "chat.completion.chunk", created: 1, model: request.model };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    function writeDelta(content: string) {
      res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] })}\n\n`);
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
    import { superMomoExternalUserId } from './src/lib/server/superMomo/executor.ts';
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
    async function submit(text, expectedAgent, expectedResponse, expectPreview = false) {
      const result = await post({ action: 'submit', text });
      assert.equal(result.ok, true);
      const service = getSuperMomoService();
      if (expectPreview) {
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
          assert.equal(group?.request.streamingText, '先比较两家公司的业务。');
          assert.equal(group.messages.some(m => m.role === 'assistant'), false);
        } finally {
          await fetch('http://127.0.0.1:${port}/test/release-preview', { method: 'POST' });
        }
      }
      const completed = await service.waitForRequest(result.request.id, 10000);
      assert.equal(completed.status, 'completed', JSON.stringify(completed));
      assert.equal(completed.agentId, expectedAgent);
      const owner = superMomoExternalUserId(reloaded.scope);
      assert.equal(runtime.sessions.getConversationById(completed.conversationId, 'web', owner)?.agentId, expectedAgent);
      assert.equal(completed.streamingText, undefined);
      const answers = service.store.listMessagesForRequest(completed.id).filter(m => m.role === 'assistant');
      assert.deepEqual(answers.map(m => m.content), [(expectPreview ? '先比较两家公司的业务。' : '') + expectedResponse]);
      return completed.conversationId;
    }
    const analysis = await submit('帮我分析一下长鑫存储和中芯国际', 'researcher', 'ANSWER_FROM_research', true);
    assert.equal(await submit('毛利率差距呢？', 'researcher', 'ANSWER_FROM_research'), analysis);
    assert.notEqual(await submit('台积电最近一季的营收是多少？', 'researcher', 'ANSWER_FROM_research'), analysis);
    runtime.updateSettings({ adaptiveThinking: {
      ...runtime.getSettings().adaptiveThinking, selectedDecisionModelId: 'llm',
      decisionModels: [{ id: 'llm', provider: 'llm', enabled: true, llmModelKey: modelKey('decision') }]
    } });
    assert.equal((await post({ action: 'app_routing_profile', agentId: chosen[1], refresh: true })).ok, true);
    await submit('水在标准大气压下多少度沸腾？', 'default', 'ANSWER_FROM_general');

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
    process.exit(0);
  `], { env: { ...process.env, DATA_DIR: root, DB_DIR: join(root, "db") }, timeout: 45_000 });

  const routes = requests.filter((request) => JSON.stringify(request.messages).includes("Select the single authorized agent or project"));
  assert.deepEqual(routes.map((request) => request.model), ["general", "general", "general", "decision"]);
  const generations = requests.filter((request) => JSON.stringify(request.messages).includes("Create a short routing profile"));
  assert.deepEqual(generations.map(({ model }) => model), ["general", "research", ...Array(6).fill("general"), "decision", "decision", "decision"]);
  assert.equal(generations.filter((request) => JSON.stringify(request.messages).includes("specialist Project")).length, 2);
  assert.match(JSON.stringify(generations), /港股行情和投资研究/);
  assert.doesNotMatch(JSON.stringify(generations), /PRIVATE_SKILL_BODY|PRIVATE_PROJECT_INSTRUCTIONS|apiKey|specialist-98/);
  for (const route of routes) {
    const prompt = JSON.stringify(route.messages);
    assert.match(prompt, /港股投研顾问 \(id: researcher\)/);
    assert.match(prompt, /Use when: 查询港股行情、公司财报或估值/);
    assert.match(prompt, /Avoid when: 通用问答和运营项目的私有账号数据/);
    assert.equal([...prompt.matchAll(/\[Agent\]/g)].length, 5);
    assert.doesNotMatch(prompt, /id: default|id: specialist-98/);
  }
  const turns = requests.filter((request) => !routes.includes(request) && !generations.includes(request));
  assert.ok(turns.some(({ model, messages }) => model === "research" && JSON.stringify(messages).includes("长鑫存储和中芯国际")));
  assert.ok(turns.some(({ model, messages }) => model === "general" && JSON.stringify(messages).includes("水在标准大气压下")));
});

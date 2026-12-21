import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "./support/fixtures";
import { replyTo } from "./support/actions";
import { modelRequestMatchers } from "./support/model-service";

function oneSecondWav(): string {
  const pcmBytes = 16_000;
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + pcmBytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24);
  wav.writeUInt32LE(16_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(pcmBytes, 40);
  return wav.toString("base64");
}

test("Meeting Notes exposes saved speech when notes fail and retries only the failed recording", async ({ instance, page, request }, testInfo) => {
  let failSpeech = true;
  let speechRequests = 0;
  const speechProvider = createServer(async (req, res) => {
    speechRequests++;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    res.setHeader("content-type", "application/json");
    if (req.url !== "/audio/transcriptions" || !bytes.includes("RIFF")) {
      res.writeHead(400).end(JSON.stringify({ error: "Expected multipart WAV" }));
    } else if (failSpeech && bytes.includes('filename="00000001-')) {
      res.writeHead(403).end(JSON.stringify({ error: "Fixture permission failure" }));
    } else {
      res.end(JSON.stringify({ text: bytes.includes('filename="00000001-') ? "Send the review on Friday." : "Review the launch brief." }));
    }
  });
  await new Promise<void>(resolve => speechProvider.listen(0, "127.0.0.1", resolve));
  try {
    const origin = { origin: instance.endpoint };
    const post = async (path: string, data: unknown) => {
      const response = await request.post(instance.endpoint + path, { headers: origin, data });
      expect(response.ok(), await response.text()).toBe(true);
    };
    await post("/api/desktop/miniapps/builtin", { appId: "meeting-notes" });
    await post("/api/desktop/providers", {
      id: "meeting-test-stt", name: "Speech fixture", enabled: true, protocol: "openai-compatible",
      baseUrl: `http://127.0.0.1:${(speechProvider.address() as AddressInfo).port}`, apiKey: "test-only",
      path: "/audio/transcriptions", defaultModel: "speech-fixture",
      models: [{ id: "speech-fixture", tags: ["stt"] }]
    });
    const config = await request.patch(instance.endpoint + "/api/desktop/miniapps/ai", {
      headers: origin,
      data: { transcriptionModelKey: "custom|meeting-test-stt|speech-fixture", textModelKey: "custom|ui-test|fixture" }
    });
    expect(config.ok(), await config.text()).toBe(true);
    let failNotes = true;
    replyTo(instance.model, "Final transcript evidence:", modelRequest => {
      if (failNotes) return { type: "error", status: 500, message: "Fixture notes model error" };
      const line = modelRequestMatchers(modelRequest).lastUserText.split("\n")
        .find(item => item.includes("Send the review on Friday."));
      const marker = line?.match(/\[u:[^\]]+\]/)?.[0];
      return { type: "text", text: `## Action Items\n\n- Send the review on Friday. ${marker}` };
    });

    const base = instance.endpoint + "/miniapps/meeting-notes";
    await page.setExtraHTTPHeaders({ "x-molibot-miniapp-proxy": "v1" });
    // Emulate the native microphone with two synthetic WAV chunks. The browser
    // still exercises the app, real ingress route, worker, and AI host.
    await page.addInitScript(({ audioBase64 }) => {
      let capture: { meetingId: string; trackId: string; state: string; durationMs: number } | null = null;
      async function ingest(payload: unknown) {
        const response = await fetch("/api/desktop/miniapps/audio", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload)
        });
        if (!response.ok) throw new Error(await response.text());
      }
      window.addEventListener("message", async event => {
        const { protocol, requestId, action, meetingId, trackId } = event.data ?? {};
        if (protocol !== "molibot-miniapp-host-capability" || event.data.type === "result") return;
        try {
          if (action === "audio.start") {
            capture = { meetingId, trackId, state: "recording", durationMs: 2_000 };
            for (let seq = 0; seq < 2; seq++) {
              await ingest({
                ...capture, action: "chunk", appId: "meeting-notes", seq, startMs: seq * 1_000,
                endMs: (seq + 1) * 1_000, mimeType: "audio/wav", audioBase64
              });
            }
          } else if (action === "audio.stop" && capture) {
            await ingest({ ...capture, action: "finish", appId: "meeting-notes", expectedLastSeq: 1, endMs: 2_000 });
            capture = null;
          }
          window.postMessage({ protocol, requestId, type: "result", ok: true, payload: capture ?? { active: false } }, "*");
        } catch (cause) {
          window.postMessage({ protocol, requestId, type: "result", ok: false, error: String(cause) }, "*");
        }
      });
    }, { audioBase64: oneSecondWav() });

    await page.setViewportSize({ width: 390, height: 844 });
    const opened = await page.goto(`${base}/index.html?locale=zh-CN&theme=light`);
    expect(opened?.ok()).toBe(true);
    await expect(page.getByText("语音模型 · speech-fixture")).toBeVisible();
    await page.getByRole("button", { name: "开始录音" }).click();
    await expect(page.locator("#live-captions-list")).toContainText("Review the launch brief.");
    await expect(page.locator("#live-detail")).toContainText("Review the launch brief.");
    await expect(page.getByText("语音服务拒绝了凭据或权限。")).toBeVisible();
    await page.getByRole("button", { name: "结束会议" }).click();
    await page.getByRole("button", { name: "确认结束" }).click();
    await expect(page.getByText(/纪要模型未能完成生成/)).toBeVisible();
    const history = page.getByRole("tabpanel", { name: "历史记录" });
    await expect(history.getByText("Review the launch brief.", { exact: true })).toBeVisible();
    await page.context().grantPermissions(["clipboard-read"], { origin: instance.endpoint });
    await history.getByRole("button", { name: "复制逐字稿" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Review the launch brief.");
    const audio = page.locator("#meeting-audio");
    await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).duration)).toBeCloseTo(2);
    await page.screenshot({ path: testInfo.outputPath("meeting-partial.png") });

    failSpeech = false;
    failNotes = false;
    await page.getByRole("button", { name: "重试语音识别" }).click();
    await expect(history.locator(".timeline")).toContainText("Send the review on Friday.");
    await expect(page.getByRole("button", { name: "填入待办草稿" })).toBeVisible();
    await page.getByRole("button", { name: "回听原音 00:01" }).click();
    await expect(page.getByRole("button", { name: "暂停", exact: true })).toBeVisible();
    expect(await audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeGreaterThanOrEqual(1);
    const todoDraft = page.waitForFunction(() => Boolean((window as Window & { meetingDraft?: string }).meetingDraft));
    await page.evaluate(() => window.addEventListener("message", event => {
      if (event.data?.action === "composer.insert") {
        (window as Window & { meetingDraft?: string }).meetingDraft = event.data.payload.text;
      }
    }));
    await page.getByRole("button", { name: "填入待办草稿" }).click();
    await todoDraft;
    expect(await page.evaluate(() => (window as Window & { meetingDraft?: string }).meetingDraft))
      .toContain("@todo 添加待办：Send the review on Friday.");
    expect(speechRequests).toBe(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.setViewportSize({ width: 1440, height: 940 });
    await page.screenshot({ path: testInfo.outputPath("meeting-recovered.png"), fullPage: true });
  } finally {
    await new Promise<void>((resolve, reject) => speechProvider.close(error => error ? reject(error) : resolve()));
  }
});


function pcmWav(seconds: number): Buffer {
  const sampleRate = 16_000;
  const samples = Math.floor(sampleRate * seconds);
  const pcm = Buffer.alloc(samples * 2);
  for (let index = 0; index < samples; index += 1) {
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 8_000), index * 2);
  }
  const wav = Buffer.alloc(44 + pcm.length);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + pcm.length, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(pcm.length, 40); pcm.copy(wav, 44);
  return wav;
}

test("Meeting Notes imports audio with diarized bilingual captions and exports DOCX and M4A", async ({ instance, page, request }, testInfo) => {
  const speechProvider = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    res.setHeader("content-type", "application/json");
    if (req.url !== "/v1/audio/transcriptions" || !bytes.includes("RIFF")) {
      res.writeHead(400).end(JSON.stringify({ error: "Expected multipart WAV" }));
      return;
    }
    res.end(JSON.stringify({
      text: "Hello team. Let us review the launch.",
      durationSeconds: 2,
      segments: [
        { start: 0, end: 0.9, speaker: "Speaker 1", text: "Hello team." },
        { start: 1.0, end: 2, speaker: "Speaker 2", text: "Let us review the launch." }
      ]
    }));
  });
  await new Promise<void>(resolve => speechProvider.listen(0, "127.0.0.1", resolve));
  try {
    const origin = { origin: instance.endpoint };
    const post = async (path: string, data: unknown) => {
      const response = await request.post(instance.endpoint + path, { headers: origin, data });
      expect(response.ok(), await response.text()).toBe(true);
    };
    await post("/api/desktop/miniapps/builtin", { appId: "meeting-notes" });
    await post("/api/desktop/providers", {
      id: "meeting-import-stt", name: "Speech import fixture", enabled: true, protocol: "openai-compatible",
      baseUrl: `http://127.0.0.1:${(speechProvider.address() as AddressInfo).port}/v1`, apiKey: "test-only",
      path: "/v1/chat/completions", sttPath: "/v1/audio/transcriptions", defaultModel: "speech-fixture",
      models: [{ id: "speech-fixture", tags: ["stt"] }]
    });
    const config = await request.patch(instance.endpoint + "/api/desktop/miniapps/ai", {
      headers: origin,
      data: { transcriptionModelKey: "custom|meeting-import-stt|speech-fixture", textModelKey: "custom|ui-test|fixture" }
    });
    expect(config.ok(), await config.text()).toBe(true);
    instance.model.script({
      name: "translation-fixture",
      when: modelRequest => modelRequestMatchers(modelRequest).systemIncludes("Translate meeting transcript lines"),
      reply: modelRequest => {
        const items = JSON.parse(modelRequestMatchers(modelRequest).lastUserText) as Array<{ id: string }>;
        return { type: "text", text: JSON.stringify(items.map(item => ({ id: item.id, translation: "大家好。我们来回顾发布。" }))) };
      }
    });
    instance.model.script({
      name: "notes-fixture",
      reply: { type: "text", text: "## Summary\n\n- Launch review\n\n## Action Items\n\n- Follow up" }
    });

    const base = instance.endpoint + "/miniapps/meeting-notes";
    await page.addInitScript(() => {
      window.addEventListener("message", event => {
        const { protocol, requestId, action, type } = event.data ?? {};
        if (protocol !== "molibot-miniapp-host-capability" || type === "result") return;
        window.postMessage({
          protocol, requestId, type: "result", ok: true,
          payload: action === "audio.status" ? { active: false } : {}
        }, "*");
      });
    });
    await page.setExtraHTTPHeaders({ "x-molibot-miniapp-proxy": "v1" });
    const opened = await page.goto(`${base}/index.html?locale=zh-CN&theme=light`);
    expect(opened?.ok()).toBe(true);
    await page.locator("#meeting-language").selectOption("en-US");
    await page.locator("#translation-target").selectOption("zh-CN");
    await page.locator("#import-audio-file").setInputFiles({
      name: "standup.wav",
      mimeType: "audio/wav",
      buffer: pcmWav(2)
    });
    await expect(page.getByRole("tabpanel", { name: "历史记录" })).toBeVisible();
    const history = page.getByRole("tabpanel", { name: "历史记录" });
    await expect(history.locator("#meeting-title")).toHaveValue("standup");
    await expect(history.locator(".timeline")).toContainText("Hello team.");
    await expect(history.locator(".timeline")).toContainText("Speaker 2");
    await expect(history.locator(".timeline")).toContainText("大家好。我们来回顾发布。");
    await expect(history.getByText("Follow up")).toBeVisible();

    const docxPromise = page.waitForEvent("download");
    await history.getByRole("button", { name: "导出纪要 (DOCX)" }).click();
    const docx = await docxPromise;
    expect(docx.suggestedFilename()).toBe("standup.docx");
    const docxPath = await docx.path();
    expect(docxPath).toBeTruthy();
    expect(readFileSync(docxPath as string).subarray(0, 2).toString("ascii")).toBe("PK");

    const m4aPromise = page.waitForEvent("download");
    await history.getByRole("button", { name: "下载录音 (M4A)" }).click();
    const m4a = await m4aPromise;
    expect(m4a.suggestedFilename()).toBe("standup.m4a");
    const m4aPath = await m4a.path();
    expect(m4aPath).toBeTruthy();
    expect(readFileSync(m4aPath as string).length).toBeGreaterThan(500);

    await page.setViewportSize({ width: 1440, height: 940 });
    await page.screenshot({ path: testInfo.outputPath("meeting-import-translated.png"), fullPage: true });
  } finally {
    await new Promise<void>((resolve, reject) => speechProvider.close(error => error ? reject(error) : resolve()));
  }
});

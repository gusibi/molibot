import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import createMeetingNotes from "./builtin/meeting-notes/server/index.mjs";

type HttpResponse = Awaited<ReturnType<ReturnType<typeof createMeetingNotes>["handleHttp"]>>;
function meetingBody(response: HttpResponse) {
  assert.ok("meeting" in response.body);
  assert.ok(response.body.meeting);
  return response.body.meeting;
}

function meetingsBody(response: HttpResponse) {
  assert.ok("meetings" in response.body);
  assert.ok(response.body.meetings);
  return response.body.meetings;
}

function chunkBody(response: HttpResponse) {
  assert.ok("chunk" in response.body);
  assert.ok(response.body.chunk);
  return response.body.chunk;
}

function request(path: string, options: { method?: string; body?: unknown; query?: Record<string, string[]>; contentType?: string } = {}) {
  return {
    method: options.method ?? "GET",
    path,
    query: options.query ?? {},
    body: options.body,
    contentType: options.contentType,
    signal: new AbortController().signal
  };
}

async function waitFor<T>(read: () => Promise<T> | T, accept: (value: T) => boolean, timeoutMs = 2_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!accept(value)) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for state: ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
    value = await read();
  }
  return value;
}

function contextOver(
  dataDir: string,
  overrides: {
    transcribe?: (input: { path: string; language?: string }) => Promise<{
      text: string;
      durationSeconds: number;
      segments?: Array<{ start?: number; end?: number; speaker?: string; text: string }>;
    }>;
    generateText?: (input: { prompt: string; system?: string }) => Promise<{ text: string; usage: { inputTokens: number; outputTokens: number; totalTokens: number } }>;
  } = {}
) {
  return {
    appId: "meeting-notes",
    dataDir,
    logger: { info() {}, warn() {}, error() {} },
    ai: {
      transcribe: overrides.transcribe ?? (async ({ path }) => ({ text: `Transcript ${basename(path)}`, durationSeconds: 5 })),
      generateText: overrides.generateText ?? (async () => ({
        text: "# Summary\n\nGenerated",
        usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 }
      }))
    }
  };
}

async function createMeeting(runtime: ReturnType<typeof createMeetingNotes>, title = "Design review") {
  const created = await runtime.handleHttp(request("/meetings", { method: "POST", body: { title, language: "zh-CN" } }));
  assert.equal(created.status, 201);
  assert.equal(meetingBody(created).title, title);
  assert.ok("track" in created.body);
  assert.equal(created.body.track.sourceKind, "microphone");
  return created.body as { meeting: { id: string }; track: { id: string } };
}

async function addChunk(
  runtime: ReturnType<typeof createMeetingNotes>,
  meetingId: string,
  trackId: string,
  seq: number,
  startMs: number,
  endMs: number,
  bytes = new Uint8Array([seq + 1, 2, 3])
) {
  return runtime.handleHttp(request(`/chunks/${meetingId}`, {
    method: "POST",
    query: {
      trackId: [trackId],
      seq: [String(seq)],
      startMs: [String(startMs)],
      endMs: [String(endMs)]
    },
    body: bytes,
    contentType: "audio/webm"
  }));
}

test("multi-track chunks are idempotent and finalization reports an explicit missing sequence", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-v2-"));
  const transcriptionCalls = new Map<string, number>();
  const summaryPrompts: string[] = [];
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async ({ path }) => {
      transcriptionCalls.set(path, (transcriptionCalls.get(path) ?? 0) + 1);
      return { text: `Text for ${readFileSync(join(dataDir, path))[0]}`, durationSeconds: 5 };
    },
    generateText: async ({ prompt }) => {
      summaryPrompts.push(prompt);
      return { text: "# Summary\n\nPartial but explicit", usage: { inputTokens: 5, outputTokens: 4, totalTokens: 9 } };
    }
  }));
  const { meeting, track } = await createMeeting(runtime);

  const first = await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000);
  const duplicate = await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000);
  assert.equal(first.status, 202);
  assert.equal(chunkBody(duplicate).id, chunkBody(first).id);
  await addChunk(runtime, meeting.id, track.id, 2, 10_000, 15_000);

  const finishing = await runtime.handleHttp(request(`/meetings/${meeting.id}/finish`, {
    method: "POST",
    body: { tracks: [{ id: track.id, expectedLastSeq: 2, endMs: 15_000 }] }
  }));
  assert.ok(["finalizing", "summarizing", "partial"].includes(meetingBody(finishing).status));

  const detail = await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))),
    (value) => value.status === "partial"
  );
  assert.deepEqual(detail.completeness.missingChunks, [{ trackId: track.id, seq: 1 }]);
  assert.equal(detail.completeness.failedChunks.length, 0);
  assert.equal(detail.tracks[0].expectedLastSeq, 2);
  assert.deepEqual(detail.chunks.map((chunk: { seq: number }) => chunk.seq), [0, 2]);
  assert.equal(detail.utterances.length, 2);
  assert.ok(summaryPrompts.length >= 1);
  assert.ok(summaryPrompts.every((prompt) => Buffer.byteLength(prompt, "utf8") < 64 * 1024));
  assert.equal([...transcriptionCalls.values()].reduce((sum, count) => sum + count, 0), 2);
  runtime.dispose();
});

test("finish is a barrier and never summarizes while a received chunk is still transcribing", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-barrier-"));
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  let transcriptionStarted = false;
  let summaryCalls = 0;
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => {
      transcriptionStarted = true;
      await blocked;
      return { text: "The delayed transcript", durationSeconds: 5 };
    },
    generateText: async () => {
      summaryCalls += 1;
      return { text: "# Summary\n\nComplete", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
    }
  }));
  const { meeting, track } = await createMeeting(runtime);
  await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000);
  await waitFor(() => transcriptionStarted, Boolean);

  await runtime.handleHttp(request(`/meetings/${meeting.id}/finish`, {
    method: "POST",
    body: { tracks: [{ id: track.id, expectedLastSeq: 0, endMs: 5_000 }] }
  }));
  const before = meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`))));
  assert.equal(before.status, "finalizing");
  assert.equal(summaryCalls, 0);

  release();
  const completed = await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))),
    (value) => value.status === "ready"
  );
  assert.equal(completed.completeness.missingChunks.length, 0);
  assert.equal(completed.captureWarning, "");
  assert.ok(completed.endedAt);
  assert.equal(summaryCalls, 1);
  runtime.dispose();
});

test("a recording produces bounded provisional notes before it is stopped", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-live-notes-"));
  const prompts: string[] = [];
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async ({ path }) => ({ text: `Spoken ${basename(path)}`, durationSeconds: 10 }),
    generateText: async ({ prompt }) => {
      prompts.push(prompt);
      return { text: "## Decisions\n\n- Provisional", usage: { inputTokens: 2, outputTokens: 2, totalTokens: 4 } };
    }
  }));
  const { meeting, track } = await createMeeting(runtime);
  for (let seq = 0; seq < 6; seq += 1) {
    await addChunk(runtime, meeting.id, track.id, seq, seq * 10_000, (seq + 1) * 10_000);
  }
  const live = await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))),
    (value) => Boolean(value.liveNotes)
  );
  assert.equal(live.status, "recording");
  assert.equal(live.liveNotesThroughMs, 60_000);
  assert.ok(prompts.length >= 1);
  assert.ok(prompts.every((prompt) => prompt.length < 12_000));
  runtime.dispose();
});

test("restart requeues an orphaned transcription instead of terminalizing the whole processing pipeline", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-restart-v2-"));
  const first = createMeetingNotes(contextOver(dataDir));
  const { meeting, track } = await createMeeting(first);
  const added = await addChunk(first, meeting.id, track.id, 0, 0, 5_000);
  await waitFor(
    async () => meetingBody((await first.handleHttp(request(`/meetings/${meeting.id}`)))).chunks[0],
    (chunk) => chunk.status === "complete"
  );
  first.dispose();

  const db = new DatabaseSync(join(dataDir, "meetings.sqlite"));
  db.prepare("UPDATE audio_chunks SET status='transcribing' WHERE id=?").run(chunkBody(added).id);
  db.prepare("UPDATE meetings SET status='finalizing' WHERE id=?").run(meeting.id);
  db.close();

  let resumedCalls = 0;
  const restarted = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => {
      resumedCalls += 1;
      return { text: "Recovered transcript", durationSeconds: 5 };
    }
  }));
  await restarted.handleHttp(request(`/meetings/${meeting.id}/finish`, {
    method: "POST",
    body: { tracks: [{ id: track.id, expectedLastSeq: 0, endMs: 5_000 }] }
  }));
  const recovered = await waitFor(
    async () => meetingBody((await restarted.handleHttp(request(`/meetings/${meeting.id}`)))),
    (value) => value.status === "ready"
  );
  assert.equal(resumedCalls, 1);
  assert.equal(recovered.chunks[0].status, "complete");
  restarted.dispose();
});

test("a v1 draft database is backed up and never read through a compatibility layer", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-old-schema-"));
  const old = new DatabaseSync(join(dataDir, "meetings.sqlite"));
  old.exec("CREATE TABLE meetings (id TEXT PRIMARY KEY, title TEXT); INSERT INTO meetings VALUES ('old', 'Old draft');");
  old.close();
  mkdirSync(join(dataDir, "audio", "old"), { recursive: true });
  writeFileSync(join(dataDir, "audio", "old", "draft.webm"), new Uint8Array([1, 2, 3]));

  const runtime = createMeetingNotes(contextOver(dataDir));
  const listed = runtime.handleHttp(request("/meetings"));
  assert.ok(listed instanceof Promise);
  const names = readdirSync(dataDir);
  assert.ok(names.some((name) => name.startsWith("meetings.sqlite.backup-")));
  assert.ok(names.some((name) => name.startsWith("audio.backup-")));
  const current = new DatabaseSync(join(dataDir, "meetings.sqlite"));
  assert.equal(current.prepare("PRAGMA user_version").get()?.user_version, 3);
  assert.equal(current.prepare("SELECT COUNT(*) AS count FROM meetings").get()?.count, 0);
  current.close();
  runtime.dispose();
});

test("deleting a meeting removes every retained track chunk", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-delete-v2-"));
  const runtime = createMeetingNotes(contextOver(dataDir));
  const { meeting, track } = await createMeeting(runtime);
  const added = await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000);
  await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))).chunks[0],
    (chunk) => chunk.status === "complete"
  );
  const retainedPath = join(dataDir, chunkBody(added).audioPath);
  assert.equal(existsSync(retainedPath), true);
  await runtime.handleHttp(request(`/meetings/${meeting.id}/finish`, {
    method: "POST",
    body: { tracks: [{ id: track.id, expectedLastSeq: 0, endMs: 5_000 }] }
  }));
  await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))).status,
    (status) => status === "ready"
  );
  await runtime.tools.delete({ id: meeting.id });
  assert.equal(existsSync(retainedPath), false);
  runtime.dispose();
});

test("an active capture cannot be deleted or forced into summary generation", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-active-guard-"));
  const runtime = createMeetingNotes(contextOver(dataDir));
  const { meeting } = await createMeeting(runtime);
  const regenerate = await runtime.handleHttp(request(`/meetings/${meeting.id}/regenerate`, { method: "POST", body: {} }));
  const remove = await runtime.handleHttp(request(`/meetings/${meeting.id}`, { method: "DELETE" }));
  assert.equal(regenerate.status, 409);
  assert.equal(remove.status, 409);
  const detail = await runtime.handleHttp(request(`/meetings/${meeting.id}`));
  assert.equal(meetingBody(detail).status, "recording");
  runtime.dispose();
});

test("pause and resume are idempotent meeting state transitions", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-pause-"));
  const runtime = createMeetingNotes(contextOver(dataDir));
  const { meeting } = await createMeeting(runtime);

  const paused = await runtime.handleHttp(request(`/meetings/${meeting.id}/pause`, { method: "POST", body: {} }));
  assert.equal(paused.status ?? 200, 200);
  assert.equal(meetingBody(paused).status, "paused");

  const pausedAgain = await runtime.handleHttp(request(`/meetings/${meeting.id}/pause`, { method: "POST", body: {} }));
  assert.equal(pausedAgain.status ?? 200, 200);
  assert.equal(meetingBody(pausedAgain).status, "paused");

  const resumed = await runtime.handleHttp(request(`/meetings/${meeting.id}/resume`, { method: "POST", body: {} }));
  assert.equal(resumed.status ?? 200, 200);
  assert.equal(meetingBody(resumed).status, "recording");
  runtime.dispose();
});

test("a paused meeting is protected as active and becomes interrupted after service restart", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-paused-restart-"));
  const first = createMeetingNotes(contextOver(dataDir));
  const { meeting } = await createMeeting(first);
  const paused = await first.handleHttp(request(`/meetings/${meeting.id}/pause`, { method: "POST", body: {} }));
  assert.equal(paused.status ?? 200, 200);
  assert.equal(meetingBody(paused).status, "paused");

  const regenerate = await first.handleHttp(request(`/meetings/${meeting.id}/regenerate`, { method: "POST", body: {} }));
  const remove = await first.handleHttp(request(`/meetings/${meeting.id}`, { method: "DELETE" }));
  assert.equal(regenerate.status, 409);
  assert.equal(remove.status, 409);
  first.dispose();

  const restarted = createMeetingNotes(contextOver(dataDir));
  const detail = await restarted.handleHttp(request(`/meetings/${meeting.id}`));
  assert.equal(meetingBody(detail).status, "interrupted");

  const reconciled = await restarted.handleHttp(request(`/meetings/${meeting.id}/pause`, { method: "POST", body: {} }));
  assert.equal(meetingBody(reconciled).status, "paused");
  restarted.dispose();
});

test("history search covers titles, notes, and transcript text and returns active duration", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-history-search-"));
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => ({ text: "Project Atlas launch", durationSeconds: 5 })
  }));
  const { meeting, track } = await createMeeting(runtime, "Weekly planning");
  await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000);
  await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))).utterances.length,
    (count) => count === 1
  );

  const byTranscript = await runtime.handleHttp(request("/meetings", { query: { q: ["atlas"] } }));
  assert.equal(meetingsBody(byTranscript).length, 1);
  assert.equal(meetingsBody(byTranscript)[0].id, meeting.id);
  assert.equal(meetingsBody(byTranscript)[0].durationMs, 0);

  await runtime.handleHttp(request(`/meetings/${meeting.id}/finish`, {
    method: "POST",
    body: { tracks: [{ id: track.id, expectedLastSeq: 0, endMs: 5_000 }] }
  }));
  const completed = await waitFor(
    async () => meetingsBody((await runtime.handleHttp(request("/meetings", { query: { q: ["weekly"] } }))))[0],
    (item) => item?.status === "ready"
  );
  assert.equal(completed.durationMs, 5_000);
  runtime.dispose();
});

test("meeting audio streaming and batch retry transcription routes work correctly", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-audio-"));
  let failTranscription = true;
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => {
      if (failTranscription) {
        throw Object.assign(new Error("No STT capability"), { code: "capability_unavailable" });
      }
      return { text: "Meeting transcript text", durationSeconds: 5 };
    }
  }));

  const { meeting, track } = await createMeeting(runtime, "Audio Test Meeting");
  // 创建一个合成的 44-byte WAV header + PCM
  const wavHeader = Buffer.alloc(44);
  wavHeader.write("RIFF", 0);
  wavHeader.writeUInt32LE(44 - 8 + 4, 4);
  wavHeader.write("WAVE", 8);
  wavHeader.write("fmt ", 12);
  wavHeader.writeUInt32LE(16, 16);
  wavHeader.writeUInt16LE(1, 20); // PCM
  wavHeader.writeUInt16LE(1, 22); // Mono
  wavHeader.writeUInt32LE(16000, 24); // 16kHz
  wavHeader.writeUInt32LE(32000, 28); // byte rate
  wavHeader.writeUInt16LE(2, 32); // block align
  wavHeader.writeUInt16LE(16, 34); // bits per sample
  wavHeader.write("data", 36);
  wavHeader.writeUInt32LE(4, 40); // 4 bytes PCM
  const pcmData = Buffer.from([0x00, 0x10, 0x00, 0x20]);
  const wavBytes = Buffer.concat([wavHeader, pcmData]);

  const chunkRes = await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000, wavBytes);
  assert.equal(chunkRes.status, 202);
  const chunkId = chunkBody(chunkRes).id;

  // 测试单个 chunk 音频获取
  const chunkAudioRes = await runtime.handleHttp(request(`/chunks/${chunkId}/audio`));
  assert.equal(chunkAudioRes.status, 200);
  assert.ok(chunkAudioRes.body instanceof Buffer || chunkAudioRes.body instanceof Uint8Array);

  // 测试整场会议音频获取
  const meetingAudioRes = await runtime.handleHttp(request(`/meetings/${meeting.id}/audio`));
  assert.equal(meetingAudioRes.status, 200);
  assert.ok(meetingAudioRes.headers);
  assert.ok(meetingAudioRes.body instanceof Uint8Array);
  assert.equal(meetingAudioRes.headers["content-type"], "audio/wav");
  assert.ok(meetingAudioRes.body.byteLength > 0);

  // 等待转写失败
  const failedMeeting = await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))),
    (m) => m.completeness.failedChunks.length > 0
  );
  assert.equal(failedMeeting.completeness.failedChunks.length, 1);

  // 模拟配置好 STT 后进行重试
  failTranscription = false;
  const retryRes = await runtime.handleHttp(request(`/meetings/${meeting.id}/retry-transcription`, { method: "POST", body: "{}" }));
  assert.equal(retryRes.status, 202);

  // 等待重试成功
  const recoveredMeeting = await waitFor(
    async () => meetingBody((await runtime.handleHttp(request(`/meetings/${meeting.id}`)))),
    (m) => m.completeness.failedChunks.length === 0 && m.utterances.length > 0
  );
  assert.equal(recoveredMeeting.utterances[0].text, "Meeting transcript text");

  runtime.dispose();
});

test("a text-model failure leaves the saved transcript independently usable", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-summary-failure-"));
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => ({ text: "Review the brief on Friday.", durationSeconds: 5 }),
    generateText: async () => { throw Object.assign(new Error("Unavailable"), { code: "provider_failed" }); }
  }));
  const { meeting, track } = await createMeeting(runtime);
  try {
    await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000);
    await runtime.handleHttp(request(`/meetings/${meeting.id}/finish`, {
      method: "POST", body: { tracks: [{ id: track.id, expectedLastSeq: 0, endMs: 5_000 }] }
    }));
    const result = await waitFor(
      async () => meetingBody(await runtime.handleHttp(request(`/meetings/${meeting.id}`))),
      (value) => value.status === "partial" || value.status === "failed"
    );
    assert.equal(result.status, "partial");
    assert.equal(result.transcription.status, "ready");
    assert.equal(result.utterances[0].text, "Review the brief on Friday.");
    assert.equal(result.error, "provider_failed");
  } finally {
    runtime.dispose();
  }
});

test("a successful speech response with no spoken text is terminal and skips notes generation", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-silence-"));
  let summaryCalls = 0;
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => ({ text: "", durationSeconds: 5 }),
    generateText: async () => {
      summaryCalls++;
      return { text: "No notes required", usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
    }
  }));
  const { meeting, track } = await createMeeting(runtime);
  try {
    await addChunk(runtime, meeting.id, track.id, 0, 0, 5_000);
    await runtime.handleHttp(request(`/meetings/${meeting.id}/finish`, {
      method: "POST", body: { tracks: [{ id: track.id, expectedLastSeq: 0, endMs: 5_000 }] }
    }));
    const result = await waitFor(
      async () => meetingBody(await runtime.handleHttp(request(`/meetings/${meeting.id}`))),
      (value) => !["finalizing", "summarizing"].includes(value.status)
    );
    assert.equal(result.transcription.status, "no_speech");
    assert.equal(result.chunks[0].attempts, 1);
    assert.equal(result.completeness.failedChunks.length, 0);
    assert.equal(result.summary, "");
    assert.equal(summaryCalls, 0);
  } finally {
    runtime.dispose();
  }
});

test("meeting language reaches transcription and manual notes edits persist", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-language-edit-"));
  const languages: Array<string | undefined> = [];
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async (input) => {
      languages.push(input.language);
      return { text: "Quarterly review notes.", durationSeconds: 5 };
    },
    generateText: async () => ({
      text: "## Summary\n\nGenerated notes",
      usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 }
    })
  }));
  const active = await runtime.handleHttp(request("/meetings", { method: "POST", body: { title: "Bilingual review", language: "en-US" } }));
  assert.equal(active.status, 201);
  assert.equal(meetingBody(active).language, "en-US");
  const activeMeeting = meetingBody(active);
  const activeTrackId = (active.body as { track: { id: string } }).track.id;
  const activeEdit = await runtime.handleHttp(request(`/meetings/${activeMeeting.id}`, {
    method: "PATCH",
    body: { summary: "Cannot edit while recording" }
  }));
  assert.equal(activeEdit.status, 409);
  await addChunk(runtime, activeMeeting.id, activeTrackId, 0, 0, 5_000);
  await waitFor(
    async () => meetingBody(await runtime.handleHttp(request(`/meetings/${activeMeeting.id}`))).utterances.length,
    (count) => count === 1
  );
  assert.deepEqual(languages, ["en-US"]);

  const created = await createMeeting(runtime, "Customer call");
  await addChunk(runtime, created.meeting.id, created.track.id, 0, 0, 5_000);
  assert.deepEqual(languages, ["en-US", "zh-CN"]);
  await runtime.handleHttp(request(`/meetings/${created.meeting.id}/finish`, {
    method: "POST",
    body: { tracks: [{ id: created.track.id, expectedLastSeq: 0, endMs: 5_000 }] }
  }));
  await waitFor(
    async () => meetingBody(await runtime.handleHttp(request(`/meetings/${created.meeting.id}`))),
    (value) => value.status === "ready"
  );

  const manual = "## Decisions\n\n- Ship on Friday\n\n**Owner:** Alex";
  const edited = await runtime.handleHttp(request(`/meetings/${created.meeting.id}`, {
    method: "PATCH",
    body: { summary: manual }
  }));
  assert.equal(edited.status ?? 200, 200);
  assert.equal(meetingBody(edited).summary, manual);
  assert.equal(meetingBody(edited).error, "");

  const renamed = await runtime.handleHttp(request(`/meetings/${created.meeting.id}`, {
    method: "PATCH",
    body: { title: "Customer call — revised" }
  }));
  assert.equal(meetingBody(renamed).title, "Customer call — revised");
  assert.equal(meetingBody(renamed).summary, manual);

  const invalid = await runtime.handleHttp(request(`/meetings/${created.meeting.id}`, {
    method: "PATCH",
    body: { summary: 42 }
  }));
  assert.equal(invalid.status, 400);
  const missing = await runtime.handleHttp(request("/meetings/00000000-0000-0000-0000-000000000000", {
    method: "PATCH",
    body: { summary: "Unknown" }
  }));
  assert.equal(missing.status, 404);
  runtime.dispose();
});

test("live notes still run while transcription keeps the queue non-empty", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-live-busy-"));
  const prompts: string[] = [];
  let releaseBlocked!: () => void;
  const blocked = new Promise<void>((resolve) => { releaseBlocked = resolve; });
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async ({ path }) => {
      const seq = Number(basename(path).slice(0, 8));
      if (seq >= 6) await blocked;
      return { text: `Spoken chunk ${seq}`, durationSeconds: 10 };
    },
    generateText: async ({ prompt }) => {
      prompts.push(prompt);
      return { text: "## Decisions\n\n- Provisional", usage: { inputTokens: 2, outputTokens: 2, totalTokens: 4 } };
    }
  }));
  try {
    const { meeting, track } = await createMeeting(runtime);
    for (let seq = 0; seq < 10; seq += 1) {
      await addChunk(runtime, meeting.id, track.id, seq, seq * 10_000, (seq + 1) * 10_000);
    }
    const live = await waitFor(
      async () => {
        const body = meetingBody(await runtime.handleHttp(request(`/meetings/${meeting.id}`)));
        return { liveNotes: body.liveNotes, pending: body.transcription.pending, status: body.status };
      },
      (value) => Boolean(value.liveNotes)
    );
    assert.equal(live.status, "recording");
    assert.ok(live.pending > 0, "live notes must run without waiting for the transcription queue to drain");
    assert.ok(prompts.length >= 1);
    assert.ok(prompts.every((prompt) => prompt.length < 12_000));
  } finally {
    releaseBlocked();
    runtime.dispose();
  }
});

test("meeting UI does not use modal dialogs and provides audio playback & export controls", () => {
  const source = readFileSync(new URL("./builtin/meeting-notes/ui/app.js", import.meta.url), "utf8");
  const markup = readFileSync(new URL("./builtin/meeting-notes/ui/index.html", import.meta.url), "utf8");
  const manifest = JSON.parse(readFileSync(new URL("./builtin/meeting-notes/manifest.json", import.meta.url), "utf8"));
  assert.doesNotMatch(source, /\b(?:confirm|prompt|alert)\s*\(/);
  assert.match(source, /dataset\.armed/);
  assert.match(source, /host-capability/);
  assert.match(source, /Settings → Mini Apps → AI/);
  assert.match(source, /设置 → 小程序 → AI/);
  assert.match(source, /\["recording", "paused", "transcribing", "finalizing", "summarizing", "queued"\]/);
  assert.match(source, /audio\.pause/);
  assert.match(source, /audio\.resume/);
  assert.match(source, /audio-player-card/);
  assert.match(source, /meeting-timeline/);
  assert.match(source, /download-audio-btn/);
  assert.match(source, /export-markdown-btn/);
  assert.match(source, /retry-transcription-btn/);
  assert.match(source, /meeting-language/);
  assert.match(source, /data-action="edit-notes"/);
  assert.match(source, /data-action="export-print"/);
  assert.match(source, /notes-editor/);
  assert.match(source, /printableMeetingHtml/);
  assert.match(source, /hostCapability\("file\.save"/);
  assert.match(source, /importAudioFile/);
  assert.match(source, /decodeAudioData/);
  assert.match(source, /pollLive/);
  assert.match(source, /captions\.show/);
  assert.match(source, /captions\.hide/);
  assert.match(source, /translation-target/);
  assert.match(source, /capture-source/);
  assert.match(source, /buildMeetingDocx/);
  assert.match(source, /download-m4a-btn/);
  assert.match(source, /data-action="translate-meeting"/);
  assert.match(markup, /id="import-audio-file"/);
  assert.match(markup, /id="capture-source"/);
  assert.match(markup, /id="translation-target"/);
  assert.match(markup, /id="live-captions"/);
  assert.match(markup, /id="caption-window-toggle"/);
  assert.match(source, /editingMeetingId/);
  assert.match(source, /if \(editingMeetingId === id\) return;/);
  assert.match(markup, /id="meeting-language"/);
  assert.ok(manifest.host.capabilities.includes("audioCapture"));
  assert.ok(manifest.host.capabilities.includes("fileSave"));
  assert.ok(manifest.host.capabilities.includes("captionWindow"));
  assert.match(markup, /id="live-view"/);
  assert.match(markup, /id="history-view"/);
  assert.match(markup, /id="history-search"/);
  assert.match(markup, /role="tablist"/);
  assert.match(markup, /id="capture-health"/);
  assert.match(markup, /class="signal-bars"/);
  assert.match(markup, /id="history-count"/);
  assert.match(markup, /id="history-filters"/);
  assert.match(markup, /aria-live="polite"/);
  assert.match(source, /searchSequence/);
  assert.match(source, /searchDebounce/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /\["ArrowLeft", "ArrowRight", "Home", "End"\]/);
  assert.match(source, /setBusy\(/);
  assert.match(source, /document\.activeElement !== el\.live_title/);
  assert.doesNotMatch(source.match(/function renderCapture\(\) \{[\s\S]*?\n\}/)?.[0] || "", /finish_confirm\.hidden = true/);
  assert.doesNotMatch(source, /new MediaRecorder\(/);
  const runtime = readFileSync(new URL("./builtin/meeting-notes/server/index.mjs", import.meta.url), "utf8");
  assert.match(runtime, /meeting_notes_transcription_failed/);
  assert.match(runtime, /meeting_notes_summary_failed/);
  const bootstrap = readFileSync(new URL("./bootstrap.ts", import.meta.url), "utf8");
  assert.match(bootstrap, /meetingNotesUiExportSource/);
  assert.match(bootstrap, /"ui\/export\.js": meetingNotesUiExportSource/);
});



test("a v2 database migrates in place to v3 without losing meetings, transcripts, or audio", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-v2-migrate-"));
  const old = new DatabaseSync(join(dataDir, "meetings.sqlite"));
  old.exec(`
    CREATE TABLE meetings (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL, language TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL, ended_at TEXT, summary TEXT NOT NULL DEFAULT '', live_notes TEXT NOT NULL DEFAULT '',
      live_notes_through_ms INTEGER NOT NULL DEFAULT 0, summary_completeness TEXT NOT NULL DEFAULT 'none',
      capture_warning TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE tracks (
      id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      source_kind TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', sample_rate INTEGER, channels INTEGER,
      expected_last_seq INTEGER, end_ms INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE audio_chunks (
      id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
      start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, audio_path TEXT NOT NULL, mime TEXT NOT NULL,
      bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, status TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
      duration_seconds REAL NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT,
      error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(track_id, seq), CHECK(end_ms > start_ms)
    );
    CREATE TABLE utterances (
      id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, chunk_id TEXT NOT NULL UNIQUE REFERENCES audio_chunks(id) ON DELETE CASCADE,
      start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, speaker_label TEXT NOT NULL DEFAULT '', text TEXT NOT NULL,
      confidence REAL, is_final INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    INSERT INTO meetings (id,title,status,language,started_at,ended_at,summary,created_at,updated_at)
      VALUES ('m1','Legacy review','ready','zh-CN','2026-01-01T00:00:00.000Z','2026-01-01T00:05:00.000Z','Legacy summary','2026-01-01T00:00:00.000Z','2026-01-01T00:05:00.000Z');
    INSERT INTO tracks (id,meeting_id,source_kind,label,expected_last_seq,end_ms,created_at,updated_at)
      VALUES ('t1','m1','microphone','Microphone',0,5000,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    INSERT INTO audio_chunks (id,meeting_id,track_id,seq,start_ms,end_ms,audio_path,mime,bytes,sha256,status,text,duration_seconds,created_at,updated_at)
      VALUES ('c1','m1','t1',0,0,5000,'audio/m1/0.bin','audio/wav',3,'abc','complete','Spoken legacy',5,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    INSERT INTO utterances (id,meeting_id,track_id,chunk_id,start_ms,end_ms,text,created_at,updated_at)
      VALUES ('u1','m1','t1','c1',0,5000,'Legacy transcript','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    PRAGMA user_version=2;
  `);
  old.close();
  mkdirSync(join(dataDir, "audio", "m1"), { recursive: true });
  writeFileSync(join(dataDir, "audio", "m1", "0.bin"), new Uint8Array([1, 2, 3]));

  const runtime = createMeetingNotes(contextOver(dataDir));
  const detail = meetingBody(await runtime.handleHttp(request("/meetings/m1")));
  assert.equal(detail.title, "Legacy review");
  assert.equal(detail.summary, "Legacy summary");
  assert.equal(detail.translationTarget, "");
  assert.equal(detail.utterances[0].text, "Legacy transcript");
  assert.equal(detail.utterances[0].translation, "");
  assert.ok(readdirSync(dataDir).some((name) => name.startsWith("meetings.sqlite.backup-")));

  // The migrated table now permits several diarized utterances per chunk.
  const db = new DatabaseSync(join(dataDir, "meetings.sqlite"));
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 3);
  const columns = db.prepare("PRAGMA table_info(meetings)").all().map((column) => column.name);
  assert.ok(columns.includes("translation_target"));
  db.prepare("INSERT INTO utterances (id,meeting_id,track_id,chunk_id,start_ms,end_ms,speaker_label,text,created_at,updated_at) VALUES ('u2','m1','t1','c1',0,2000,'Speaker A','Second segment','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM utterances WHERE chunk_id='c1'").get()?.count, 2);
  db.close();
  runtime.dispose();
});

test("silent chunks complete without transcription and live polling returns only changed utterances", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-live-cursor-"));
  let transcribeCalls = 0;
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => {
      transcribeCalls += 1;
      return {
        text: "First line Second line",
        durationSeconds: 5,
        segments: [
          { start: 0, end: 2.5, speaker: "Speaker 1", text: "First line" },
          { start: 2.5, end: 5, speaker: "Speaker 2", text: "Second line" }
        ]
      };
    }
  }));
  const created = await runtime.handleHttp(request("/meetings", {
    method: "POST",
    body: { title: "Bilingual sync", language: "zh-CN", sourceKind: "system" }
  }));
  assert.equal(created.status, 201);
  assert.equal((created.body as { track: { sourceKind: string } }).track.sourceKind, "system");
  const { id: meetingId } = meetingBody(created);
  const { id: trackId } = (created.body as { track: { id: string } }).track;

  const silent = await runtime.handleHttp(request(`/chunks/${meetingId}`, {
    method: "POST",
    query: { trackId: [trackId], seq: ["0"], startMs: ["0"], endMs: ["5000"], silent: ["1"] },
    body: new Uint8Array([1, 2, 3]),
    contentType: "audio/wav"
  }));
  assert.equal(silent.status, 202);
  assert.equal(chunkBody(silent).status, "complete");

  const spoken = await runtime.handleHttp(request(`/chunks/${meetingId}`, {
    method: "POST",
    query: { trackId: [trackId], seq: ["1"], startMs: ["5000"], endMs: ["10000"] },
    body: new Uint8Array([4, 5, 6]),
    contentType: "audio/wav"
  }));
  assert.equal(spoken.status, 202);
  const detail = await waitFor(
    async () => meetingBody(await runtime.handleHttp(request(`/meetings/${meetingId}`))),
    (body) => body.utterances.length === 2
  );
  assert.equal(transcribeCalls, 1);
  assert.equal(detail.utterances[0].speakerLabel, "Speaker 1");
  assert.equal(detail.utterances[1].speakerLabel, "Speaker 2");
  assert.equal(detail.utterances[0].chunkId, detail.utterances[1].chunkId);

  const initial = await runtime.handleHttp(request(`/meetings/${meetingId}/live`));
  assert.equal(initial.status ?? 200, 200);
  const initialBody = initial.body as { utterances: Array<{ id: string }>; cursor: string; transcription: { status: string } };
  assert.equal(initialBody.utterances.length, 2);
  assert.equal(initialBody.transcription.status, "ready");

  const unchanged = await runtime.handleHttp(request(`/meetings/${meetingId}/live`, {
    query: { since: [initialBody.cursor] }
  }));
  assert.equal((unchanged.body as { utterances: unknown[] }).utterances.length, 0);
  runtime.dispose();
});

test("translation target produces persisted bilingual utterances and rejects malformed targets", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-translate-"));
  const translationPrompts: string[] = [];
  const runtime = createMeetingNotes(contextOver(dataDir, {
    transcribe: async () => ({ text: "Hello everyone", durationSeconds: 5 }),
    generateText: async ({ prompt, system }) => {
      if (String(system).includes("Translate meeting transcript")) {
        translationPrompts.push(prompt);
        const items = JSON.parse(prompt) as Array<{ id: string }>;
        return {
          text: JSON.stringify(items.map((item) => ({ id: item.id, translation: "大家好" }))),
          usage: { inputTokens: 4, outputTokens: 3, totalTokens: 7 }
        };
      }
      return { text: "# Summary", usage: { inputTokens: 4, outputTokens: 3, totalTokens: 7 } };
    }
  }));
  const bad = await runtime.handleHttp(request("/meetings", {
    method: "POST",
    body: { title: "Bad target", language: "zh-CN", translationTarget: "not a locale" }
  }));
  assert.equal(bad.status, 400);
  const created = await runtime.handleHttp(request("/meetings", {
    method: "POST",
    body: { title: "Translated", language: "zh-CN", translationTarget: "en" }
  }));
  assert.equal(created.status, 201);
  assert.equal(meetingBody(created).translationTarget, "en");
  const { id: meetingId } = meetingBody(created);
  const { id: trackId } = (created.body as { track: { id: string } }).track;
  await addChunk(runtime, meetingId, trackId, 0, 0, 5_000);
  const detail = await waitFor(
    async () => meetingBody(await runtime.handleHttp(request(`/meetings/${meetingId}`))),
    (body) => body.utterances.length === 1 && body.utterances[0].translation === "大家好"
  );
  assert.equal(detail.utterances[0].text, "Hello everyone");
  assert.ok(translationPrompts.length >= 1);
  const patched = await runtime.handleHttp(request(`/meetings/${meetingId}`, {
    method: "PATCH",
    body: { translationTarget: "ja" }
  }));
  assert.equal(meetingBody(patched).translationTarget, "ja");
  runtime.dispose();
});

test("M4A export converts audio on macOS and rejects unsupported formats", async (t) => {
  if (process.platform !== "darwin" || !existsSync("/usr/bin/afconvert")) {
    t.skip("afconvert is only available on macOS");
    return;
  }
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-meeting-m4a-"));
  const runtime = createMeetingNotes(contextOver(dataDir));
  const { meeting, track } = await createMeeting(runtime);
  const sampleRate = 16_000;
  const samples = sampleRate / 2;
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) {
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8_000), i * 2);
  }
  const wav = Buffer.alloc(44 + pcm.length);
  wav.write("RIFF", 0, "ascii"); wav.writeUInt32LE(36 + pcm.length, 4); wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii"); wav.writeUInt32LE(pcm.length, 40); pcm.copy(wav, 44);
  await runtime.handleHttp(request(`/chunks/${meeting.id}`, {
    method: "POST",
    query: { trackId: [track.id], seq: ["0"], startMs: ["0"], endMs: ["500"] },
    body: new Uint8Array(wav),
    contentType: "audio/wav"
  }));
  await waitFor(
    async () => meetingBody(await runtime.handleHttp(request(`/meetings/${meeting.id}`))).chunks[0].status,
    (status) => status === "complete"
  );
  const exported = await runtime.handleHttp(request(`/meetings/${meeting.id}/audio`, {
    query: { format: ["m4a"] }
  }));
  assert.equal(exported.status, 200);
  assert.equal(exported.headers?.["content-type"], "audio/mp4");
  const audio = exported.body as Buffer;
  assert.ok(audio.length > wav.length / 4);
  assert.equal(audio.toString("ascii", 4, 8), "ftyp");
  const unsupported = await runtime.handleHttp(request(`/meetings/${meeting.id}/audio`, {
    query: { format: ["ogg"] }
  }));
  assert.equal(unsupported.status, 400);
  runtime.dispose();
});


test("DOCX export writes a valid stored ZIP package with escaped OOXML content", async () => {
  const { buildMeetingDocx, crc32 } = await import(new URL("./builtin/meeting-notes/ui/export.js", import.meta.url).href);
  const bytes = buildMeetingDocx({
    title: "周会 <同步> & 复盘",
    meta: "Dec 22 · 00:30",
    notes: "## Decisions\n- **Ship** Friday [u:abc]\n1. Follow up",
    transcript: [{ time: "00:01", speaker: "Alice", text: "Hello <team>", translation: "大家好" }],
    labels: { notesTitle: "Notes", transcriptTitle: "Transcript", noNotes: "(No notes)" }
  });
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const crc = view.getUint32(offset + 14, true);
    const compressed = view.getUint32(offset + 18, true);
    const size = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    assert.equal(method, 0);
    assert.equal(compressed, size);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), crc);
    entries.set(name, decoder.decode(data));
    offset = start + size;
  }
  assert.deepEqual([...entries.keys()], ["[Content_Types].xml", "_rels/.rels", "word/document.xml"]);
  const documentXml = entries.get("word/document.xml") ?? "";
  assert.match(documentXml, /周会 &lt;同步&gt; &amp; 复盘/);
  assert.match(documentXml, /Hello &lt;team&gt;/);
  assert.match(documentXml, /大家好/);
  assert.doesNotMatch(documentXml, /\[u:abc\]/);
  assert.match(documentXml, /<w:b\/>/);
  assert.match(entries.get("[Content_Types].xml") ?? "", /wordprocessingml\.document\.main\+xml/);
});

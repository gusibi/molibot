import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const DB_SCHEMA_VERSION = 3;
const MAX_AI_JOBS = 2;
const NOTES_TIMEOUT_MS = 45_000;
const MAX_TRACK_SEQ = 100_000;
const SUMMARY_WINDOW_CHARS = 8_000;
const SUMMARY_REDUCE_CHARS = 12_000;
const LIVE_NOTES_INTERVAL_MS = 60_000;
const LIVE_NOTES_EVIDENCE_CHARS = 6_000;
const RETRY_DELAYS_MS = [1_000, 3_000];
const RETRYABLE_AI_ERRORS = new Set(["provider_failed", "provider_timeout", "rate_limited"]);
const TRANSLATION_INTERVAL_MS = 12_000;
const TRANSLATION_BATCH_SIZE = 8;
const TRANSLATION_BATCH_CHARS = 3_000;
const SOURCE_KINDS = new Set(["microphone", "system", "import"]);
const TRACK_LABELS = { microphone: "Microphone", system: "System audio", import: "Imported audio" };

function text(value) { return String(value ?? "").trim(); }
function now() { return new Date().toISOString(); }
function int(value, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw Object.assign(new Error(`${name} must be an integer between ${min} and ${max}.`), { status: 400 });
  }
  return parsed;
}
function backupStamp() { return new Date().toISOString().replace(/[^0-9]/g, ""); }

function normalizeLanguage(value) {
  const raw = text(value);
  if (!raw) return "";
  try {
    return new Intl.Locale(raw).toString();
  } catch {
    throw Object.assign(new Error("language must be a BCP-47 tag."), { status: 400 });
  }
}

function prepareStorage(context) {
  const dbPath = path.join(context.dataDir, "meetings.sqlite");
  if (!fs.existsSync(dbPath)) return;
  let version = 0;
  try {
    const probe = new DatabaseSync(dbPath);
    version = Number(probe.prepare("PRAGMA user_version").get()?.user_version ?? 0);
    probe.close();
  } catch {
    version = 0;
  }
  if (version === DB_SCHEMA_VERSION) return;
  const stamp = backupStamp();
  if (version === 2) {
    // v2 -> v3 is additive and preserves meetings, transcripts and audio. Take
    // a file backup first, then let the open step rebuild the utterances table
    // (to drop the single-utterance-per-chunk constraint) in place.
    for (const suffix of ["", "-wal", "-shm"]) {
      const source = `${dbPath}${suffix}`;
      if (fs.existsSync(source)) fs.copyFileSync(source, `${dbPath}.backup-${stamp}${suffix}`);
    }
    context.logger?.warn?.("meeting_notes_schema_migrate", { from: version, to: DB_SCHEMA_VERSION });
    return;
  }

  for (const suffix of ["", "-wal", "-shm"]) {
    const source = `${dbPath}${suffix}`;
    if (fs.existsSync(source)) fs.renameSync(source, `${dbPath}.backup-${stamp}${suffix}`);
  }
  const audioDir = path.join(context.dataDir, "audio");
  if (fs.existsSync(audioDir)) fs.renameSync(audioDir, path.join(context.dataDir, `audio.backup-${stamp}`));
  context.logger?.warn?.("meeting_notes_schema_reset", { from: version, to: DB_SCHEMA_VERSION });
}

function splitBounded(value, maxChars) {
  const source = text(value);
  if (!source) return [];
  const parts = [];
  for (let offset = 0; offset < source.length; offset += maxChars) {
    parts.push(source.slice(offset, offset + maxChars));
  }
  return parts;
}

function groupBounded(items, maxChars) {
  const groups = [];
  let current = [];
  let size = 0;
  for (const item of items.flatMap((value) => splitBounded(value, maxChars))) {
    if (current.length && size + item.length > maxChars) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += item.length;
  }
  if (current.length) groups.push(current);
  return groups;
}

export default function create(context) {
  fs.mkdirSync(context.dataDir, { recursive: true });
  prepareStorage(context);
  const db = new DatabaseSync(path.join(context.dataDir, "meetings.sqlite"));
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
  const existingVersion = Number(db.prepare("PRAGMA user_version").get()?.user_version ?? 0);
  if (existingVersion === 2) {
    // v3 allows one chunk to yield several speaker-labelled utterances, so the
    // old UNIQUE(chunk_id) constraint is rebuilt away without losing rows.
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS utterances_v3 (
        id TEXT PRIMARY KEY,
        meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
        chunk_id TEXT NOT NULL REFERENCES audio_chunks(id) ON DELETE CASCADE,
        start_ms INTEGER NOT NULL,
        end_ms INTEGER NOT NULL,
        speaker_label TEXT NOT NULL DEFAULT '',
        text TEXT NOT NULL,
        translation TEXT NOT NULL DEFAULT '',
        confidence REAL,
        is_final INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT OR IGNORE INTO utterances_v3
        (id, meeting_id, track_id, chunk_id, start_ms, end_ms, speaker_label, text, translation, confidence, is_final, created_at, updated_at)
        SELECT id, meeting_id, track_id, chunk_id, start_ms, end_ms, speaker_label, text, '', confidence, is_final, created_at, updated_at FROM utterances;
      DROP TABLE utterances;
      ALTER TABLE utterances_v3 RENAME TO utterances;
      COMMIT;
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS utterances_timeline_idx ON utterances(meeting_id, start_ms, end_ms);
      ALTER TABLE meetings ADD COLUMN translation_target TEXT NOT NULL DEFAULT '';
      PRAGMA user_version=3;
    `);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS meetings (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT '',
      translation_target TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      ended_at TEXT,
      summary TEXT NOT NULL DEFAULT '',
      live_notes TEXT NOT NULL DEFAULT '',
      live_notes_through_ms INTEGER NOT NULL DEFAULT 0,
      summary_completeness TEXT NOT NULL DEFAULT 'none',
      capture_warning TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tracks (
      id TEXT PRIMARY KEY,
      meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      source_kind TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      sample_rate INTEGER,
      channels INTEGER,
      expected_last_seq INTEGER,
      end_ms INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audio_chunks (
      id TEXT PRIMARY KEY,
      meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      start_ms INTEGER NOT NULL,
      end_ms INTEGER NOT NULL,
      audio_path TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      status TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      duration_seconds REAL NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT,
      error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(track_id, seq),
      CHECK(end_ms > start_ms)
    );
    CREATE TABLE IF NOT EXISTS utterances (
      id TEXT PRIMARY KEY,
      meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
      chunk_id TEXT NOT NULL REFERENCES audio_chunks(id) ON DELETE CASCADE,
      start_ms INTEGER NOT NULL,
      end_ms INTEGER NOT NULL,
      speaker_label TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      translation TEXT NOT NULL DEFAULT '',
      confidence REAL,
      is_final INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audio_chunks_queue_idx ON audio_chunks(status, next_attempt_at, created_at);
    CREATE INDEX IF NOT EXISTS utterances_timeline_idx ON utterances(meeting_id, start_ms, end_ms);
    PRAGMA user_version=3;
  `);

  const recoveredAt = now();
  db.prepare("UPDATE audio_chunks SET status='queued', next_attempt_at=NULL, error='', updated_at=? WHERE status='transcribing'").run(recoveredAt);
  db.prepare("UPDATE meetings SET status='finalizing', error='', updated_at=? WHERE status='summarizing'").run(recoveredAt);
  db.prepare("UPDATE meetings SET status='interrupted', error='Recording was interrupted. Saved audio is still available.', updated_at=? WHERE status IN ('recording','paused')").run(recoveredAt);

  let disposed = false;
  let pumpScheduled = false;
  let activeTranscriptions = 0;
  let retryTimer = null;
  const liveNoteJobs = new Set();
  const summaryJobs = new Set();
  const translationJobs = new Set();
  const translationTimers = new Map();
  const translationLastAt = new Map();
  const failedTranslations = new Set();

  const meetingRow = (row) => row && ({
    id: row.id,
    title: row.title,
    status: row.status,
    language: row.language,
    translationTarget: row.translation_target || "",
    startedAt: row.started_at,
    endedAt: row.ended_at,
    summary: row.summary,
    liveNotes: row.live_notes,
    liveNotesThroughMs: row.live_notes_through_ms,
    summaryCompleteness: row.summary_completeness,
    captureWarning: row.capture_warning,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
  const trackRow = (row) => row && ({
    id: row.id,
    meetingId: row.meeting_id,
    sourceKind: row.source_kind,
    label: row.label,
    sampleRate: row.sample_rate,
    channels: row.channels,
    expectedLastSeq: row.expected_last_seq,
    endMs: row.end_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
  const chunkRow = (row) => row && ({
    id: row.id,
    meetingId: row.meeting_id,
    trackId: row.track_id,
    seq: row.seq,
    startMs: row.start_ms,
    endMs: row.end_ms,
    audioPath: row.audio_path,
    mime: row.mime,
    bytes: row.bytes,
    status: row.status,
    text: row.text,
    durationSeconds: row.duration_seconds,
    attempts: row.attempts,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
  const utteranceRow = (row) => row && ({
    id: row.id,
    meetingId: row.meeting_id,
    trackId: row.track_id,
    chunkId: row.chunk_id,
    startMs: row.start_ms,
    endMs: row.end_ms,
    speakerLabel: row.speaker_label,
    text: row.text,
    translation: row.translation || "",
    confidence: row.confidence,
    isFinal: Boolean(row.is_final),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });

  const getMeeting = (id) => meetingRow(db.prepare("SELECT * FROM meetings WHERE id=?").get(id));
  const getTracks = (id) => db.prepare("SELECT * FROM tracks WHERE meeting_id=? ORDER BY created_at, id").all(id).map(trackRow);
  const getChunks = (id) => db.prepare("SELECT * FROM audio_chunks WHERE meeting_id=? ORDER BY start_ms, track_id, seq").all(id).map(chunkRow);
  const getUtterances = (id) => db.prepare("SELECT * FROM utterances WHERE meeting_id=? ORDER BY start_ms, end_ms, id").all(id).map(utteranceRow);

  function completeness(meetingId, tracks = getTracks(meetingId), chunks = getChunks(meetingId)) {
    const byTrack = new Map();
    for (const chunk of chunks) {
      if (!byTrack.has(chunk.trackId)) byTrack.set(chunk.trackId, new Set());
      byTrack.get(chunk.trackId).add(chunk.seq);
    }
    const missingChunks = [];
    for (const track of tracks) {
      if (track.expectedLastSeq === null) continue;
      const present = byTrack.get(track.id) ?? new Set();
      for (let seq = 0; seq <= track.expectedLastSeq; seq += 1) {
        if (!present.has(seq)) missingChunks.push({ trackId: track.id, seq });
      }
    }
    return {
      missingChunks,
      failedChunks: chunks.filter((chunk) => chunk.status === "failed").map((chunk) => ({ id: chunk.id, trackId: chunk.trackId, seq: chunk.seq, error: chunk.error })),
      pendingChunks: chunks.filter((chunk) => chunk.status === "queued" || chunk.status === "transcribing").map((chunk) => ({ id: chunk.id, trackId: chunk.trackId, seq: chunk.seq, status: chunk.status }))
    };
  }

  function detail(id) {
    const meeting = getMeeting(id);
    if (!meeting) return null;
    const tracks = getTracks(id);
    const chunks = getChunks(id);
    const utterances = getUtterances(id);
    const coverage = completeness(id, tracks, chunks);
    const processed = chunks.filter((chunk) => chunk.status === "complete").length;
    const pending = coverage.pendingChunks.length;
    const failed = coverage.failedChunks.length;
    const status = pending ? "processing"
      : failed || coverage.missingChunks.length ? (utterances.length ? "partial" : "failed")
      : utterances.length ? "ready"
      : processed ? "no_speech" : "waiting";
    return {
      ...meeting,
      tracks, chunks, utterances,
      completeness: coverage,
      transcription: { status, processed, pending, failed, total: chunks.length }
    };
  }

  const list = (query = "") => {
    const needle = text(query).toLowerCase();
    const pattern = `%${needle}%`;
    return db.prepare(`
    SELECT m.*,
      (SELECT COUNT(*) FROM tracks t WHERE t.meeting_id=m.id) AS track_count,
      (SELECT COUNT(*) FROM audio_chunks c WHERE c.meeting_id=m.id) AS chunk_count,
      COALESCE((SELECT MAX(t.end_ms) FROM tracks t WHERE t.meeting_id=m.id), 0) AS duration_ms
    FROM meetings m
    WHERE ?='' OR lower(m.title) LIKE ? OR lower(m.summary) LIKE ? OR lower(m.live_notes) LIKE ?
      OR EXISTS (SELECT 1 FROM utterances u WHERE u.meeting_id=m.id AND lower(u.text) LIKE ?)
    ORDER BY m.created_at DESC
  `).all(needle, pattern, pattern, pattern, pattern).map((row) => ({
      ...meetingRow(row),
      trackCount: row.track_count,
      chunkCount: row.chunk_count,
      durationMs: row.duration_ms
    }));
  };

  function createMeeting(input = {}) {
    const stamp = now();
    const meetingId = randomUUID();
    const trackId = randomUUID();
    const title = text(input.title) || `Meeting ${stamp.slice(0, 16).replace("T", " ")}`;
    const language = normalizeLanguage(input.language);
    const translationTarget = normalizeLanguage(input.translationTarget);
    const sourceKind = text(input.sourceKind) || "microphone";
    if (!SOURCE_KINDS.has(sourceKind)) {
      throw Object.assign(new Error("sourceKind must be microphone, system, or import."), { status: 400 });
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO meetings (id,title,status,language,translation_target,started_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(meetingId, title.slice(0, 200), "recording", language, translationTarget, stamp, stamp, stamp);
      db.prepare("INSERT INTO tracks (id,meeting_id,source_kind,label,created_at,updated_at) VALUES (?,?,?,?,?,?)")
        .run(trackId, meetingId, sourceKind, TRACK_LABELS[sourceKind], stamp, stamp);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { meeting: detail(meetingId), track: trackRow(db.prepare("SELECT * FROM tracks WHERE id=?").get(trackId)) };
  }

  function extensionFor(mime) {
    if (mime.includes("ogg")) return "ogg";
    if (mime.includes("mp4")) return "m4a";
    if (mime.includes("mpeg")) return "mp3";
    if (mime.includes("wav")) return "wav";
    if (mime.includes("flac")) return "flac";
    return "webm";
  }

  function addChunk(meetingId, input, body, mime) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    const trackId = text(input.trackId);
    const track = trackRow(db.prepare("SELECT * FROM tracks WHERE id=? AND meeting_id=?").get(trackId, meetingId));
    if (!track) throw Object.assign(new Error("Track not found for this meeting."), { status: 404 });
    const seq = int(input.seq, "seq", { max: MAX_TRACK_SEQ });
    const startMs = int(input.startMs, "startMs", { max: Number.MAX_SAFE_INTEGER });
    const endMs = int(input.endMs, "endMs", { min: startMs + 1, max: Number.MAX_SAFE_INTEGER });
    if (!(body instanceof Uint8Array) || body.byteLength === 0) throw Object.assign(new Error("Audio body is required."), { status: 400 });
    const sha256 = createHash("sha256").update(body).digest("hex");
    const existing = chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE track_id=? AND seq=?").get(trackId, seq));
    if (existing) {
      const row = db.prepare("SELECT sha256 FROM audio_chunks WHERE id=?").get(existing.id);
      if (row.sha256 !== sha256 || existing.startMs !== startMs || existing.endMs !== endMs) {
        throw Object.assign(new Error("Chunk sequence already exists with different audio or timing."), { status: 409 });
      }
      return existing;
    }

    const relative = `audio/${meetingId}/${trackId}/${String(seq).padStart(8, "0")}-${randomUUID()}.${extensionFor(mime)}`;
    const absolute = path.join(context.dataDir, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, body);
    const stamp = now();
    const id = randomUUID();
    const silent = input.silent === true || input.silent === "true" || input.silent === "1";
    try {
      db.prepare(`INSERT INTO audio_chunks
        (id,meeting_id,track_id,seq,start_ms,end_ms,audio_path,mime,bytes,sha256,status,text,duration_seconds,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, meetingId, trackId, seq, startMs, endMs, relative, mime, body.byteLength, sha256,
          silent ? "complete" : "queued", "", silent ? (endMs - startMs) / 1000 : 0, stamp, stamp);
    } catch (error) {
      fs.rmSync(absolute, { force: true });
      const raced = chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE track_id=? AND seq=?").get(trackId, seq));
      if (raced) return raced;
      throw error;
    }
    if (!silent) schedulePump();
    return chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE id=?").get(id));
  }

  function nextQueuedChunk() {
    return chunkRow(db.prepare(`
      SELECT * FROM audio_chunks
      WHERE status='queued' AND (next_attempt_at IS NULL OR next_attempt_at<=?)
      ORDER BY created_at, track_id, seq LIMIT 1
    `).get(now()));
  }

  function scheduleRetryWakeup() {
    if (disposed) return;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    const next = db.prepare("SELECT next_attempt_at FROM audio_chunks WHERE status='queued' AND next_attempt_at IS NOT NULL ORDER BY next_attempt_at LIMIT 1").get();
    if (!next?.next_attempt_at) return;
    const delay = Math.max(1, new Date(next.next_attempt_at).getTime() - Date.now());
    retryTimer = setTimeout(() => {
      retryTimer = null;
      schedulePump();
    }, delay);
    retryTimer.unref?.();
  }

  function schedulePump() {
    if (disposed || pumpScheduled) return;
    pumpScheduled = true;
    queueMicrotask(() => {
      pumpScheduled = false;
      pump();
    });
  }

  function pump() {
    if (disposed) return;
    const transcriptionSlots = MAX_AI_JOBS - liveNoteJobs.size - summaryJobs.size - translationJobs.size;
    while (activeTranscriptions < transcriptionSlots) {
      const queued = nextQueuedChunk();
      if (!queued) break;
      const changed = db.prepare("UPDATE audio_chunks SET status='transcribing', attempts=attempts+1, next_attempt_at=NULL, error='', updated_at=? WHERE id=? AND status='queued'")
        .run(now(), queued.id);
      if (!changed.changes) continue;
      activeTranscriptions += 1;
      void transcribeChunk(queued.id)
        .catch((error) => context.logger?.error?.("meeting_notes_chunk_worker_failed", { chunkId: queued.id, error: error instanceof Error ? error.message : String(error) }))
        .finally(() => {
          activeTranscriptions -= 1;
          schedulePump();
        });
    }
    // A free slot can observe a future backoff. When all slots are busy their
    // completion will wake the pump, so an already-due item must not spin.
    if (activeTranscriptions < transcriptionSlots) scheduleRetryWakeup();
  }

  function scheduleLiveNotes(meetingId) {
    // Live notes share the bounded AI pool with transcription but must still
    // run while a recording keeps the upload queue non-empty: reserve a slot
    // instead of waiting for a completely idle pipeline.
    if (disposed || liveNoteJobs.has(meetingId) ||
        activeTranscriptions + liveNoteJobs.size + summaryJobs.size + translationJobs.size > MAX_AI_JOBS) return;
    liveNoteJobs.add(meetingId);
    void updateLiveNotes(meetingId)
      .then(() => true)
      .catch((error) => {
        context.logger?.warn?.("meeting_notes_live_summary_failed", {
          meetingId,
          error: error instanceof Error ? error.message : String(error)
        });
        return false;
      })
      .then((succeeded) => {
        liveNoteJobs.delete(meetingId);
        schedulePump();
        if (!succeeded || disposed) return;
        const meeting = getMeeting(meetingId);
        const latest = Number(db.prepare("SELECT COALESCE(MAX(end_ms),0) AS end_ms FROM utterances WHERE meeting_id=?").get(meetingId)?.end_ms ?? 0);
        if (meeting?.status === "recording" && latest - meeting.liveNotesThroughMs >= LIVE_NOTES_INTERVAL_MS) {
          queueMicrotask(() => scheduleLiveNotes(meetingId));
        }
      });
  }

  async function updateLiveNotes(meetingId) {
    const meeting = getMeeting(meetingId);
    if (!meeting || meeting.status !== "recording") return;
    const latest = Number(db.prepare("SELECT COALESCE(MAX(end_ms),0) AS end_ms FROM utterances WHERE meeting_id=?").get(meetingId)?.end_ms ?? 0);
    if (latest - meeting.liveNotesThroughMs < LIVE_NOTES_INTERVAL_MS) return;
    const evidence = getUtterances(meetingId)
      .filter((item) => item.endMs > meeting.liveNotesThroughMs)
      .map((item) => `[${item.startMs}-${item.endMs}ms] ${item.text}`)
      .join("\n")
      .slice(-LIVE_NOTES_EVIDENCE_CHARS);
    if (!evidence) return;
    const result = await context.ai.generateText({
      system: "Maintain concise provisional meeting notes during a live meeting. Use Decisions, Action Items, and Open Questions. Only include evidence present in the input; never invent owners or deadlines.",
      prompt: `Meeting: ${meeting.title}\n\nPrevious provisional notes:\n${meeting.liveNotes.slice(-4_000) || "None yet."}\n\nNew transcript evidence:\n${evidence}`,
      maxTokens: 700,
      signal: AbortSignal.timeout(NOTES_TIMEOUT_MS)
    });
    if (disposed) return;
    db.prepare("UPDATE meetings SET live_notes=?, live_notes_through_ms=?, updated_at=? WHERE id=? AND status='recording'")
      .run(text(result.text), latest, now(), meetingId);
  }

  function untranslatedUtterances(meetingId, limit = 50) {
    return db.prepare(`SELECT * FROM utterances WHERE meeting_id=? AND translation='' AND trim(text)<>'' ORDER BY start_ms, id LIMIT ?`)
      .all(meetingId, limit)
      .map(utteranceRow)
      .filter((utterance) => !failedTranslations.has(utterance.id));
  }

  function clearTranslationTimer(meetingId) {
    const timer = translationTimers.get(meetingId);
    if (timer) clearTimeout(timer);
    translationTimers.delete(meetingId);
  }

  function scheduleTranslation(meetingId, { immediate = false } = {}) {
    if (disposed) return;
    const meeting = getMeeting(meetingId);
    if (!meeting?.translationTarget) return;
    if (translationJobs.has(meetingId)) return;
    if (!untranslatedUtterances(meetingId, 1).length) return;
    const last = translationLastAt.get(meetingId) ?? 0;
    const wait = immediate ? 0 : Math.max(0, last + TRANSLATION_INTERVAL_MS - Date.now());
    if (wait > 0) {
      if (translationTimers.has(meetingId)) return;
      const timer = setTimeout(() => {
        translationTimers.delete(meetingId);
        scheduleTranslation(meetingId, { immediate: true });
      }, wait);
      timer.unref?.();
      translationTimers.set(meetingId, timer);
      return;
    }
    if (activeTranscriptions + liveNoteJobs.size + translationJobs.size + summaryJobs.size > MAX_AI_JOBS) {
      if (!translationTimers.has(meetingId)) {
        const timer = setTimeout(() => {
          translationTimers.delete(meetingId);
          scheduleTranslation(meetingId, { immediate: true });
        }, 1_000);
        timer.unref?.();
        translationTimers.set(meetingId, timer);
      }
      return;
    }
    translationJobs.add(meetingId);
    translationLastAt.set(meetingId, Date.now());
    void translateMeetingBatch(meetingId, meeting.translationTarget)
      .catch((error) => context.logger?.warn?.("meeting_notes_translation_failed", {
        meetingId,
        code: text(error?.code) || "translation_failed"
      }))
      .finally(() => {
        translationJobs.delete(meetingId);
        schedulePump();
        if (!disposed && getMeeting(meetingId)?.translationTarget && untranslatedUtterances(meetingId, 1).length) {
          scheduleTranslation(meetingId);
        }
      });
  }

  async function translateMeetingBatch(meetingId, target) {
    const items = [];
    let chars = 0;
    for (const utterance of untranslatedUtterances(meetingId, 50)) {
      if (items.length >= TRANSLATION_BATCH_SIZE) break;
      if (items.length && chars + utterance.text.length > TRANSLATION_BATCH_CHARS) break;
      items.push(utterance);
      chars += utterance.text.length;
    }
    if (!items.length) return;
    const targetLabel = target.startsWith("zh")
      ? "Simplified Chinese (zh-CN)"
      : target.startsWith("en") ? "English (en)" : target;
    try {
      const result = await context.ai.generateText({
        system: `Translate meeting transcript lines into ${targetLabel}. Keep meaning, numbers, and names accurate. Return ONLY a JSON array of objects {"id":"<input id>","translation":"<translation>"} covering every input id. No markdown fences or commentary.`,
        prompt: JSON.stringify(items.map((item) => ({ id: item.id, text: item.text }))),
        maxTokens: 4_000,
        signal: AbortSignal.timeout(NOTES_TIMEOUT_MS)
      });
      if (disposed) return;
      const raw = text(result.text).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const start = raw.indexOf("[");
      const end = raw.lastIndexOf("]");
      let parsed = null;
      try {
        parsed = start >= 0 && end > start ? JSON.parse(raw.slice(start, end + 1)) : null;
      } catch {
        parsed = null;
      }
      if (!Array.isArray(parsed)) throw Object.assign(new Error("Invalid translation response."), { code: "provider_response" });
      const known = new Set(items.map((item) => item.id));
      const update = db.prepare("UPDATE utterances SET translation=?, updated_at=? WHERE id=? AND meeting_id=? AND translation=''");
      const stamp = now();
      const translatedIds = new Set();
      let applied = 0;
      for (const entry of parsed) {
        if (!entry || typeof entry !== "object") continue;
        const id = text(entry.id);
        const translation = text(entry.translation);
        if (!known.has(id) || !translation) continue;
        translatedIds.add(id);
        const changed = update.run(translation.slice(0, 4_000), stamp, id, meetingId);
        applied += Number(changed.changes ?? 0);
      }
      if (!applied) throw Object.assign(new Error("Translation response contained no matching lines."), { code: "provider_response" });
      for (const item of items) if (!translatedIds.has(item.id)) failedTranslations.add(item.id);
    } catch (error) {
      if (disposed) return;
      for (const item of items) failedTranslations.add(item.id);
      throw error;
    }
  }

  function speakerSegments(result, chunk) {
    const segments = Array.isArray(result.segments) ? result.segments : [];
    const usable = segments.filter((segment) => segment && typeof segment.text === "string" && segment.text.trim());
    if (!usable.length || !usable.some((segment) => text(segment.speaker))) return null;
    return usable.map((segment) => {
      let startMs = Number.isFinite(segment.start) ? chunk.startMs + Math.round(segment.start * 1000) : chunk.startMs;
      startMs = Math.min(Math.max(startMs, chunk.startMs), Math.max(chunk.startMs, chunk.endMs - 1));
      let endMs = Number.isFinite(segment.end) ? chunk.startMs + Math.round(segment.end * 1000) : null;
      if (endMs === null || endMs <= startMs) endMs = Math.min(chunk.endMs, startMs + 3_000);
      if (endMs > chunk.endMs) endMs = chunk.endMs;
      if (endMs <= startMs) endMs = startMs + 1;
      return {
        startMs,
        endMs,
        speakerLabel: text(segment.speaker).slice(0, 60),
        text: text(segment.text)
      };
    }).filter((segment) => segment.text);
  }

  async function transcribeChunk(chunkId) {
    const chunk = chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE id=?").get(chunkId));
    if (!chunk) return;
    try {
      const meeting = getMeeting(chunk.meetingId);
      const result = await context.ai.transcribe({ path: chunk.audioPath, language: meeting?.language || undefined });
      if (disposed) return;
      const transcript = text(result.text);
      const segments = speakerSegments(result, chunk);
      const rows = segments ?? (transcript
        ? [{ startMs: chunk.startMs, endMs: chunk.endMs, speakerLabel: "", text: transcript }]
        : []);
      const chunkText = transcript || rows.map((row) => row.text).join("\n");
      const stamp = now();
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("UPDATE audio_chunks SET status='complete', text=?, duration_seconds=?, error='', next_attempt_at=NULL, updated_at=? WHERE id=?")
          .run(chunkText, Number(result.durationSeconds ?? 0), stamp, chunkId);
        db.prepare("DELETE FROM utterances WHERE chunk_id=?").run(chunkId);
        const insert = db.prepare(`INSERT INTO utterances
          (id,meeting_id,track_id,chunk_id,start_ms,end_ms,speaker_label,text,confidence,is_final,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const row of rows) {
          insert.run(randomUUID(), chunk.meetingId, chunk.trackId, chunk.id, row.startMs, row.endMs, row.speakerLabel, row.text, null, 1, stamp, stamp);
        }
        db.exec("COMMIT");
        if (rows.length) scheduleLiveNotes(chunk.meetingId);
        scheduleTranslation(chunk.meetingId);
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } catch (error) {
      if (disposed) return;
      const current = chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE id=?").get(chunkId));
      if (!current) return;
      const code = text(error?.code) || "transcription_failed";
      context.logger?.warn?.("meeting_notes_transcription_failed", {
        meetingId: current.meetingId,
        chunkId,
        seq: current.seq,
        code
      });
      const retryIndex = current.attempts - 1;
      if (RETRYABLE_AI_ERRORS.has(code) && retryIndex < RETRY_DELAYS_MS.length) {
        const delay = code === "rate_limited" ? 60_000 : RETRY_DELAYS_MS[retryIndex];
        const nextAttemptAt = new Date(Date.now() + delay).toISOString();
        db.prepare("UPDATE audio_chunks SET status='queued', next_attempt_at=?, error=?, updated_at=? WHERE id=?")
          .run(nextAttemptAt, code, now(), chunkId);
      } else {
        db.prepare("UPDATE audio_chunks SET status='failed', next_attempt_at=NULL, error=?, updated_at=? WHERE id=?")
          .run(code, now(), chunkId);
      }
    }
    await maybeFinalize(chunk.meetingId);
  }

  function finish(meetingId, input = {}) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    if (!Array.isArray(input.tracks) || input.tracks.length === 0) {
      throw Object.assign(new Error("tracks must describe every completed capture track."), { status: 400 });
    }
    const tracks = getTracks(meetingId);
    const submitted = new Map(input.tracks.map((item) => [text(item?.id), item]));
    if (tracks.some((track) => !submitted.has(track.id)) || submitted.size !== tracks.length) {
      throw Object.assign(new Error("tracks must describe every completed capture track exactly once."), { status: 400 });
    }
    const stamp = now();
    const captureWarning = text(input.captureError).slice(0, 500);
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const track of tracks) {
        const value = submitted.get(track.id);
        const empty = value.expectedLastSeq === null && value.endMs === 0;
        if (empty && db.prepare("SELECT 1 FROM audio_chunks WHERE track_id=? LIMIT 1").get(track.id)) {
          throw Object.assign(new Error("Capture completion cannot omit received audio."), { status: 409 });
        }
        const expectedLastSeq = empty ? null : int(value.expectedLastSeq ?? undefined, "expectedLastSeq", { max: MAX_TRACK_SEQ });
        const endMs = empty ? 0 : int(value.endMs, "endMs", { min: 1, max: Number.MAX_SAFE_INTEGER });
        db.prepare("UPDATE tracks SET expected_last_seq=?, end_ms=?, updated_at=? WHERE id=?")
          .run(expectedLastSeq, endMs, stamp, track.id);
      }
      db.prepare("UPDATE meetings SET status='finalizing', ended_at=COALESCE(ended_at,?), summary_completeness='none', capture_warning=?, error='', updated_at=? WHERE id=?")
        .run(stamp, captureWarning, stamp, meetingId);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    schedulePump();
    scheduleTranslation(meetingId, { immediate: true });
    void maybeFinalize(meetingId);
    return detail(meetingId);
  }

  async function summarizeWindow(parts, title) {
    const prompt = `Meeting title: ${title}\n\nFinal transcript evidence:\n\n${parts.join("\n\n")}`;
    const result = await context.ai.generateText({
      system: "Create evidence-grounded Markdown meeting notes. Use Summary, Key Decisions, Action Items, and Open Questions. Cite each decision and action item with an exact [u:...] marker from the transcript. Never invent names, owners, deadlines, or facts.",
      prompt,
      maxTokens: 1400,
      signal: AbortSignal.timeout(NOTES_TIMEOUT_MS)
    });
    return text(result.text);
  }

  async function reduceSummaries(summaries, title) {
    let current = summaries;
    while (current.length > 1) {
      const groups = groupBounded(current, SUMMARY_REDUCE_CHARS);
      const next = [];
      for (const group of groups) {
        const result = await context.ai.generateText({
          system: "Merge these evidence-grounded partial meeting notes into concise Markdown. Keep Summary, Key Decisions, Action Items, and Open Questions. Preserve source markers and do not invent details.",
          prompt: `Meeting title: ${title}\n\nPartial notes:\n\n${group.join("\n\n---\n\n")}`,
          maxTokens: 1800,
          signal: AbortSignal.timeout(NOTES_TIMEOUT_MS)
        });
        next.push(text(result.text));
      }
      if (next.length === current.length && next.length > 1) {
        current = [await summarizeWindow(next, title)];
      } else {
        current = next;
      }
    }
    return current[0] || "";
  }

  async function summarizeMeeting(meetingId) {
    const meeting = getMeeting(meetingId);
    if (!meeting) return;
    try {
      const utterances = getUtterances(meetingId);
      const evidence = utterances.map((item) => `[u:${item.id} ${item.startMs}-${item.endMs}ms] ${item.speakerLabel ? `${item.speakerLabel}: ` : ""}${item.text}`);
      const coverage = completeness(meetingId);
      const partial = coverage.missingChunks.length > 0 || coverage.failedChunks.length > 0 || Boolean(meeting.captureWarning);
      if (!evidence.length) {
        const error = coverage.failedChunks.length ? "no_transcript"
          : !getChunks(meetingId).length ? "no_audio" : "";
        db.prepare("UPDATE meetings SET status=?, summary_completeness='none', error=?, updated_at=? WHERE id=? AND status='summarizing'")
          .run(error ? "failed" : partial ? "partial" : "ready", error, now(), meetingId);
        return;
      }

      const windows = groupBounded(evidence, SUMMARY_WINDOW_CHARS);
      const partials = [];
      for (const window of windows) {
        if (disposed || getMeeting(meetingId)?.status !== "summarizing") return;
        partials.push(await summarizeWindow(window, meeting.title));
      }
      if (disposed || getMeeting(meetingId)?.status !== "summarizing") return;
      const summary = await reduceSummaries(partials, meeting.title);
      if (!summary) throw Object.assign(new Error("No meeting notes returned."), { code: "provider_response" });
      if (disposed) return;
      const changed = db.prepare("UPDATE meetings SET status=?, summary=?, summary_completeness=?, error='', updated_at=? WHERE id=? AND status='summarizing'")
        .run(partial ? "partial" : "ready", summary, partial ? "partial" : "complete", now(), meetingId);
      if (changed.changes) announceReady();
    } catch (error) {
      if (disposed) return;
      const code = text(error?.code) || "summary_failed";
      context.logger?.warn?.("meeting_notes_summary_failed", { meetingId, code });
      // A text-model failure does not downgrade independently persisted speech.
      db.prepare("UPDATE meetings SET status='partial', error=?, updated_at=? WHERE id=? AND status='summarizing'")
        .run(code, now(), meetingId);
    }
  }

  async function maybeFinalize(meetingId) {
    if (disposed || summaryJobs.has(meetingId)) return;
    const meeting = getMeeting(meetingId);
    if (!meeting || meeting.status !== "finalizing") return;
    const pending = db.prepare("SELECT COUNT(*) AS count FROM audio_chunks WHERE meeting_id=? AND status IN ('queued','transcribing')").get(meetingId).count;
    if (Number(pending) > 0) return;
    const changed = db.prepare("UPDATE meetings SET status='summarizing', updated_at=? WHERE id=? AND status='finalizing'").run(now(), meetingId);
    if (!changed.changes) return;
    summaryJobs.add(meetingId);
    try {
      await summarizeMeeting(meetingId);
    } finally {
      summaryJobs.delete(meetingId);
      schedulePump();
      if (!disposed && getMeeting(meetingId)?.status === "finalizing") void maybeFinalize(meetingId);
    }
  }

  function regenerate(meetingId) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    if (["recording", "paused"].includes(meeting.status)) throw Object.assign(new Error("Stop the active recording before regenerating notes."), { status: 409 });
    if (summaryJobs.has(meetingId)) return detail(meetingId);
    db.prepare("UPDATE meetings SET status='finalizing', summary_completeness='none', error='', updated_at=? WHERE id=?")
      .run(now(), meetingId);
    for (const utterance of getUtterances(meetingId)) failedTranslations.delete(utterance.id);
    scheduleTranslation(meetingId, { immediate: true });
    void maybeFinalize(meetingId);
    return detail(meetingId);
  }

  function setCaptureState(meetingId, target) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    const allowed = ["recording", "paused", ...(!meeting.endedAt ? ["interrupted"] : [])];
    if (!allowed.includes(meeting.status)) {
      throw Object.assign(new Error("This meeting is no longer active."), { status: 409 });
    }
    if (meeting.status !== target) {
      db.prepare("UPDATE meetings SET status=?, error='', updated_at=? WHERE id=?").run(target, now(), meetingId);
    }
    return detail(meetingId);
  }

  function updateMeeting(meetingId, input = {}) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    const assignments = [];
    const values = [];
    if (input.title !== undefined) {
      const value = text(input.title);
      if (!value) throw Object.assign(new Error("Title is required."), { status: 400 });
      assignments.push("title=?");
      values.push(value.slice(0, 200));
    }
    if (input.translationTarget !== undefined) {
      const target = normalizeLanguage(input.translationTarget);
      assignments.push("translation_target=?");
      values.push(target);
      failedTranslations.clear();
    }
    if (input.summary !== undefined) {
      if (typeof input.summary !== "string") {
        throw Object.assign(new Error("summary must be a string."), { status: 400 });
      }
      if (["recording", "paused", "finalizing", "summarizing"].includes(meeting.status)) {
        throw Object.assign(new Error("Wait for processing to finish before editing the notes."), { status: 409 });
      }
      const value = input.summary.replace(/\r\n/g, "\n").trim();
      if (value.length > 200_000) {
        throw Object.assign(new Error("Meeting notes are limited to 200,000 characters."), { status: 400 });
      }
      assignments.push("summary=?", "error=''");
      values.push(value);
    }
    if (!assignments.length) return detail(meetingId);
    assignments.push("updated_at=?");
    values.push(now(), meetingId);
    db.prepare(`UPDATE meetings SET ${assignments.join(", ")} WHERE id=?`).run(...values);
    if (input.translationTarget !== undefined) scheduleTranslation(meetingId, { immediate: true });
    return detail(meetingId);
  }

  function retryTranslation(meetingId, input = {}) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    if (input.target !== undefined) {
      const target = normalizeLanguage(input.target);
      db.prepare("UPDATE meetings SET translation_target=?, updated_at=? WHERE id=?").run(target, now(), meetingId);
    }
    const current = getMeeting(meetingId);
    if (!current.translationTarget) {
      throw Object.assign(new Error("Set a translation target first."), { status: 400 });
    }
    for (const utterance of getUtterances(meetingId)) failedTranslations.delete(utterance.id);
    scheduleTranslation(meetingId, { immediate: true });
    return detail(meetingId);
  }

  function liveSnapshot(meetingId, since = "") {
    const meeting = getMeeting(meetingId);
    if (!meeting) return null;
    const cursor = text(since);
    const utterances = cursor
      ? db.prepare("SELECT * FROM utterances WHERE meeting_id=? AND updated_at >= ? ORDER BY start_ms, end_ms, id").all(meetingId, cursor).map(utteranceRow)
      : getUtterances(meetingId);
    const tracks = getTracks(meetingId);
    const chunks = getChunks(meetingId);
    const coverage = completeness(meetingId, tracks, chunks);
    const processed = chunks.filter((chunk) => chunk.status === "complete").length;
    const pending = coverage.pendingChunks.length;
    const failed = coverage.failedChunks.length;
    const transcriptionStatus = pending ? "processing"
      : failed || coverage.missingChunks.length ? (utterances.length ? "partial" : "failed")
      : utterances.length ? "ready"
      : processed ? "no_speech" : "waiting";
    return {
      meeting: {
        id: meeting.id,
        title: meeting.title,
        status: meeting.status,
        language: meeting.language,
        translationTarget: meeting.translationTarget,
        startedAt: meeting.startedAt,
        endedAt: meeting.endedAt,
        liveNotes: meeting.liveNotes,
        liveNotesThroughMs: meeting.liveNotesThroughMs,
        summary: meeting.summary,
        summaryCompleteness: meeting.summaryCompleteness,
        error: meeting.error,
        updatedAt: meeting.updatedAt
      },
      utterances,
      transcription: {
        status: transcriptionStatus,
        processed,
        pending,
        failed,
        total: chunks.length
      },
      cursor: now()
    };
  }

  async function compressedAudio(meetingId, format) {
    if (format !== "m4a") throw Object.assign(new Error("Unsupported audio export format."), { status: 400 });
    const source = getMeetingAudioBuffer(meetingId);
    if (!source) return null;
    const directory = path.join(context.dataDir, "audio", meetingId);
    fs.mkdirSync(directory, { recursive: true });
    const key = createHash("sha256").update(source).digest("hex").slice(0, 16);
    const outputPath = path.join(directory, `export-${key}.m4a`);
    if (fs.existsSync(outputPath)) return fs.readFileSync(outputPath);
    const inputPath = path.join(directory, `export-${key}.wav`);
    fs.writeFileSync(inputPath, source);
    try {
      if (process.platform !== "darwin") {
        throw Object.assign(new Error("M4A export uses the built-in macOS audio converter."), { status: 501 });
      }
      await execFileAsync("/usr/bin/afconvert", ["-f", "m4af", "-d", "aac", inputPath, outputPath], { timeout: 120_000 });
      return fs.readFileSync(outputPath);
    } catch (error) {
      if (error?.status) throw error;
      context.logger?.warn?.("meeting_notes_audio_export_failed", { meetingId, format, code: text(error?.code) || "conversion_failed" });
      throw Object.assign(new Error("Audio conversion failed."), { status: 500 });
    } finally {
      fs.rmSync(inputPath, { force: true });
    }
  }

  function retryChunk(chunkId) {
    const chunk = chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE id=?").get(chunkId));
    if (!chunk) throw Object.assign(new Error("Chunk not found."), { status: 404 });
    if (chunk.status !== "failed") return chunk;
    if (!fs.existsSync(path.join(context.dataDir, chunk.audioPath))) throw Object.assign(new Error("Retained audio is missing."), { status: 409 });
    db.prepare("UPDATE audio_chunks SET status='queued', attempts=0, next_attempt_at=NULL, error='', updated_at=? WHERE id=?")
      .run(now(), chunkId);
    const meeting = getMeeting(chunk.meetingId);
    if (meeting?.endedAt) db.prepare("UPDATE meetings SET status='finalizing', error='', updated_at=? WHERE id=?").run(now(), chunk.meetingId);
    schedulePump();
    return chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE id=?").get(chunkId));
  }

  function retryMeetingTranscription(meetingId) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    const failedChunks = db.prepare("SELECT id FROM audio_chunks WHERE meeting_id=? AND status='failed'").all(meetingId);
    for (const row of failedChunks) {
      const chunk = chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE id=?").get(row.id));
      if (!fs.existsSync(path.join(context.dataDir, chunk.audioPath))) {
        db.prepare("UPDATE audio_chunks SET error='audio_missing', updated_at=? WHERE id=?").run(now(), row.id);
        continue;
      }
      retryChunk(row.id);
    }
    return detail(meetingId);
  }

  function getMeetingAudioBuffer(meetingId) {
    const chunks = getChunks(meetingId);
    if (!chunks.length) return null;
    const existingChunkPaths = chunks
      .map((c) => path.join(context.dataDir, c.audioPath))
      .filter((p) => fs.existsSync(p));
    if (!existingChunkPaths.length) return null;

    if (existingChunkPaths.length === 1) {
      return fs.readFileSync(existingChunkPaths[0]);
    }

    const pcmBuffers = [];
    let formatHeader = null;

    for (const filePath of existingChunkPaths) {
      const fileBuf = fs.readFileSync(filePath);
      if (fileBuf.length < 44 || fileBuf.toString("ascii", 0, 4) !== "RIFF") {
        continue;
      }
      let dataOffset = 12;
      let dataLength = 0;
      while (dataOffset < fileBuf.length - 8) {
        const chunkType = fileBuf.toString("ascii", dataOffset, dataOffset + 4);
        const chunkSize = fileBuf.readUInt32LE(dataOffset + 4);
        if (chunkType === "data") {
          dataOffset += 8;
          dataLength = Math.min(chunkSize, fileBuf.length - dataOffset);
          break;
        }
        dataOffset += 8 + chunkSize;
      }
      if (dataLength > 0) {
        if (!formatHeader) {
          formatHeader = Buffer.from(fileBuf.subarray(0, dataOffset));
        }
        pcmBuffers.push(fileBuf.subarray(dataOffset, dataOffset + dataLength));
      }
    }

    if (!pcmBuffers.length || !formatHeader) {
      return fs.readFileSync(existingChunkPaths[0]);
    }

    const totalPcmLength = pcmBuffers.reduce((sum, b) => sum + b.length, 0);
    const combinedHeader = Buffer.from(formatHeader);
    if (combinedHeader.length >= 8) {
      combinedHeader.writeUInt32LE(totalPcmLength + combinedHeader.length - 8, 4);
    }
    if (combinedHeader.length >= 8) {
      combinedHeader.writeUInt32LE(totalPcmLength, combinedHeader.length - 4);
    }

    return Buffer.concat([combinedHeader, ...pcmBuffers]);
  }

  function remove(meetingId) {
    const meeting = getMeeting(meetingId);
    if (!meeting) throw Object.assign(new Error("Meeting not found."), { status: 404 });
    if (["recording", "paused"].includes(meeting.status)) throw Object.assign(new Error("Stop the active recording before deleting this meeting."), { status: 409 });
    db.prepare("DELETE FROM meetings WHERE id=?").run(meetingId);
    fs.rmSync(path.join(context.dataDir, "audio", meetingId), { recursive: true, force: true });
  }

  function announceReady() {
    const current = context.badge?.get?.() ?? null;
    const unseen = current && current.kind === "count" ? current.count : 0;
    context.badge?.set({ kind: "count", count: unseen + 1 });
  }

  function meetingCard(meeting, subtitle) {
    const state = completeness(meeting.id);
    return {
      title: meeting.title || "Meeting",
      subtitle,
      icon: "microphone",
      fields: [
        { label: "Tracks", value: String(getTracks(meeting.id).length) },
        { label: "Chunks", value: String(getChunks(meeting.id).length) },
        ...(state.missingChunks.length ? [{ label: "Missing", value: String(state.missingChunks.length) }] : []),
        ...(state.failedChunks.length ? [{ label: "Failed", value: String(state.failedChunks.length) }] : [])
      ],
      link: `molibot://miniapp/${context.appId}/meeting/${encodeURIComponent(meeting.id)}`
    };
  }

  async function route(request) {
    const parts = request.path.split("/").filter(Boolean);
    try {
      if (request.path === "/transcription-status" && request.method === "GET") {
        return { body: await context.ai.transcriptionStatus?.() ?? { configured: null } };
      }
      if (request.path === "/meetings" && request.method === "GET") return { body: { meetings: list(request.query.q?.[0]) } };
      if (request.path === "/meetings" && request.method === "POST") return { status: 201, body: createMeeting(request.body), changed: true };
      if (parts[0] === "meetings" && parts[1] && parts.length === 2 && request.method === "GET") return { body: { meeting: detail(parts[1]) } };
      if (parts[0] === "meetings" && parts[2] === "audio" && request.method === "GET") {
        const format = text(request.query.format?.[0]).toLowerCase();
        if (format) {
          const audioBuf = await compressedAudio(parts[1], format);
          if (!audioBuf) return { status: 404, body: { error: "Audio not found." } };
          return { status: 200, headers: { "content-type": "audio/mp4" }, body: audioBuf };
        }
        const audioBuf = getMeetingAudioBuffer(parts[1]);
        if (!audioBuf) return { status: 404, body: { error: "Audio not found." } };
        return {
          status: 200,
          headers: { "content-type": "audio/wav" },
          body: audioBuf
        };
      }
      if (parts[0] === "meetings" && parts[2] === "live" && request.method === "GET") {
        const snapshot = liveSnapshot(parts[1], request.query.since?.[0] ?? "");
        if (!snapshot) return { status: 404, body: { error: "Meeting not found." } };
        return { body: snapshot };
      }
      if (parts[0] === "meetings" && parts[2] === "translate" && request.method === "POST") {
        return { status: 202, body: { meeting: retryTranslation(parts[1], request.body ?? {}) }, changed: true };
      }
      if (parts[0] === "meetings" && parts[2] === "pause" && request.method === "POST") return { body: { meeting: setCaptureState(parts[1], "paused") }, changed: true };
      if (parts[0] === "meetings" && parts[2] === "resume" && request.method === "POST") return { body: { meeting: setCaptureState(parts[1], "recording") }, changed: true };
      if (parts[0] === "meetings" && parts[2] === "finish" && request.method === "POST") return { status: 202, body: { meeting: finish(parts[1], request.body) }, changed: true };
      if (parts[0] === "meetings" && parts[2] === "regenerate" && request.method === "POST") return { status: 202, body: { meeting: regenerate(parts[1]) }, changed: true };
      if (parts[0] === "meetings" && parts[2] === "retry-transcription" && request.method === "POST") return { status: 202, body: { meeting: retryMeetingTranscription(parts[1]) }, changed: true };
      if (parts[0] === "meetings" && parts[1] && parts.length === 2 && request.method === "PATCH") return { body: { meeting: updateMeeting(parts[1], request.body ?? {}) }, changed: true };
      if (parts[0] === "meetings" && parts[1] && parts.length === 2 && request.method === "DELETE") { remove(parts[1]); return { body: { ok: true }, changed: true }; }
      if (parts[0] === "chunks" && parts[1] && parts.length === 2 && request.method === "POST") {
        const chunk = addChunk(parts[1], {
          trackId: request.query.trackId?.[0],
          seq: request.query.seq?.[0],
          startMs: request.query.startMs?.[0],
          endMs: request.query.endMs?.[0],
          silent: request.query.silent?.[0]
        }, request.body, request.contentType || "application/octet-stream");
        return { status: 202, body: { chunk }, changed: true };
      }
      if (parts[0] === "chunks" && parts[2] === "audio" && request.method === "GET") {
        const chunk = chunkRow(db.prepare("SELECT * FROM audio_chunks WHERE id=?").get(parts[1]));
        if (!chunk) return { status: 404, body: { error: "Chunk not found." } };
        const chunkPath = path.join(context.dataDir, chunk.audioPath);
        if (!fs.existsSync(chunkPath)) return { status: 404, body: { error: "Audio file missing." } };
        const data = fs.readFileSync(chunkPath);
        return {
          status: 200,
          headers: { "content-type": chunk.mime || "audio/wav" },
          body: data
        };
      }
      if (parts[0] === "chunks" && parts[2] === "retry" && request.method === "POST") return { status: 202, body: { chunk: retryChunk(parts[1]) }, changed: true };
      return { status: 404, body: { error: "Not found." } };
    } catch (error) {
      if (error?.status) return { status: error.status, body: { error: error.message } };
      throw error;
    }
  }

  schedulePump();
  for (const meeting of list().filter((item) => item.status === "finalizing")) void maybeFinalize(meeting.id);

  return {
    tools: {
      list: async () => ({ content: [{ type: "text", text: `${list().length} meeting(s).` }], structuredContent: list() }),
      get: async ({ id }) => {
        const meeting = getMeeting(id);
        return {
          content: [{ type: "text", text: meeting?.summary || "Meeting found." }],
          structuredContent: detail(id),
          ...(meeting ? { card: meetingCard(meeting, meeting.status) } : {})
        };
      },
      regenerate: async ({ id }) => {
        const meeting = regenerate(id);
        return {
          content: [{ type: "text", text: "Meeting note regeneration started." }],
          structuredContent: meeting,
          changed: true,
          ...(getMeeting(id) ? { card: meetingCard(getMeeting(id), "Regenerating notes") } : {})
        };
      },
      delete: async ({ id }) => { remove(id); return { content: [{ type: "text", text: "Meeting permanently deleted." }], changed: true }; }
    },
    handleHttp: route,
    dispose() {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      for (const timer of translationTimers.values()) clearTimeout(timer);
      translationTimers.clear();
      db.close();
    }
  };
}

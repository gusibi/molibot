const strings = {
  en: {
    title:"Meeting Notes", live:"Live", history:"History",
    loading:"Loading…",
    readyTitle:"Record a meeting", defaultTitle:"Meeting", privacy:"Audio is saved locally and sent to the configured speech model for transcription.",
    newMeeting:"Start recording", pause:"Pause", resume:"Resume", endMeeting:"End meeting", finishNow:"End now", cancel:"Cancel",
    finishConfirm:"End recording?", finishHint:"Your saved audio and transcript will be kept.", recording:"Recording", paused:"Paused", captureHealthy:"Microphone active", capturePaused:"Microphone paused", captureStopped:"Preparing your notes",
    historyTitle:"Meeting history", historyBody:"Search notes, transcripts, and recordings.", search:"Search meetings", meetingTitle:"Meeting title", filterLabel:"Meeting status",
    empty:"No meetings yet", emptyBody:"Finished meetings will stay here with their audio, transcript, and notes.", noResults:"No matching meetings.", filterAll:"All", filterProcessing:"Processing", filterComplete:"Complete", filterAttention:"Needs attention",
    backHistory:"← Back to history", today:"Today", yesterday:"Yesterday", earlier:"Earlier",
    delete:"Delete meeting", confirmAction:"Confirm permanent delete", regenerate:"Regenerate notes", retry:"Retry",
    transcript:"Transcript", notes:"Meeting notes", noNotes:"Notes will grow here as the conversation continues.",
    audio:"Retained audio", sync:"Audio is saved every 10 seconds", pending:"Uploading saved audio…",
    confirmDelete:"Click confirm again to permanently delete this meeting and all retained audio.",
    interrupted:"This meeting was interrupted. Saved audio and completed text are still available.", incomplete:"Some audio could not be processed. The notes are marked partial.",
    setupConfigured:"Speech model · {model}", setupMissing:"No speech model is configured. You can record now and transcribe later from History.",
    setupUnknown:"Speech model configuration could not be checked.",
    transcriptProgress:"{processed}/{total} audio segments processed", transcriptPending:"Transcribing saved audio…",
    transcriptEmpty:"No speech was recognized in the saved audio.", transcriptFailed:"Some audio still needs transcription.",
    transcriptWaiting:"Waiting for the first audio segment…", transcriptUnavailable:"No audio segments have been saved.",
    transcriptionFailed:"{count} audio segment(s) need attention. Your recordings are available to play and retry.",
    summaryStatus:"Notes are separate from the transcript.", copyTranscript:"Copy transcript", transcriptCopied:"Transcript copied", copyFailed:"Could not copy the transcript.",
    sourceAudio:"Play source segment", todoDraft:"Send to Todo draft",
    speechErrors:{
      capability_unavailable:"Set a speech model in Mini Apps → Manage → AI, then retry.",
      provider_auth:"The speech provider rejected its credentials or permissions.",
      provider_endpoint:"The speech provider rejected the transcription endpoint.",
      provider_response:"The speech provider did not return a compatible transcription.",
      provider_timeout:"The speech provider timed out.",
      provider_failed:"The speech provider could not process this segment.",
      invalid_request:"The audio was rejected as invalid or unsupported.",
      audio_missing:"The saved audio segment is missing."
    },
    summaryFailed:"The notes model could not finish. Check the Mini App text model in Settings → Mini Apps → AI, then regenerate notes.", diagnostic:"Diagnostic code",
    playAudio:"Play", pauseAudio:"Pause", speed:"Speed", downloadAudio:"Download Audio (WAV)", exportMarkdown:"Export Notes (MD)", retryTranscription:"Retry Speech Recognition", jumpToPlay:"Play from this line",
    state:{ recording:"Recording",paused:"Paused",finalizing:"Finishing",summarizing:"Writing notes",ready:"Ready",partial:"Partial",failed:"Failed",interrupted:"Interrupted",queued:"Queued",transcribing:"Transcribing" }
  },
  zh: {
    title:"会议纪要", live:"会议现场", history:"历史记录",
    loading:"加载中…",
    readyTitle:"录制会议", defaultTitle:"会议", privacy:"录音保存在本机。转写时，音频会发送给已配置的语音模型。",
    newMeeting:"开始录音", pause:"暂停", resume:"继续录音", endMeeting:"结束会议", finishNow:"确认结束", cancel:"取消",
    finishConfirm:"结束录音？", finishHint:"已经保存的音频和转写内容都会保留。", recording:"正在录音", paused:"已暂停", captureHealthy:"麦克风工作正常", capturePaused:"麦克风已暂停", captureStopped:"正在整理会议内容",
    historyTitle:"会议历史", historyBody:"查找会议纪要、转写内容和原始录音。", search:"搜索会议", meetingTitle:"会议标题", filterLabel:"会议状态",
    empty:"还没有历史会议", emptyBody:"完成的会议会连同音频、转写和纪要安全保存在这里。", noResults:"没有找到匹配的会议。", filterAll:"全部", filterProcessing:"处理中", filterComplete:"已完成", filterAttention:"需处理",
    backHistory:"← 返回历史记录", today:"今天", yesterday:"昨天", earlier:"更早",
    delete:"删除会议", confirmAction:"确认永久删除", regenerate:"重新生成纪要", retry:"重试",
    transcript:"会议转写", notes:"会议纪要", noNotes:"纪要会随着对话逐步出现在这里。",
    audio:"已保留音频", sync:"音频每 10 秒安全保存一次", pending:"正在上传已保存音频…",
    confirmDelete:"请再次点击确认，永久删除这场会议及全部原始音频。",
    interrupted:"会议曾被中断；已保存的音频和文字仍然可用。", incomplete:"部分音频未能处理，当前纪要已标记为不完整。",
    setupConfigured:"语音模型 · {model}", setupMissing:"尚未配置语音模型。可以先录音，之后在历史记录里转写。",
    setupUnknown:"暂时无法查看语音模型配置。",
    transcriptProgress:"已处理 {processed}/{total} 段音频", transcriptPending:"正在转写已保存的录音…",
    transcriptEmpty:"已处理录音，未识别到语音。", transcriptFailed:"还有录音段等待重试。",
    transcriptWaiting:"等待保存第一段录音…", transcriptUnavailable:"这场会议还没有保存的录音。",
    transcriptionFailed:"有 {count} 段音频需处理。已保存的录音可以回听和重试。",
    summaryStatus:"纪要与逐字稿分别处理。", copyTranscript:"复制逐字稿", transcriptCopied:"已复制逐字稿", copyFailed:"无法复制逐字稿。",
    sourceAudio:"回听原音", todoDraft:"填入待办草稿",
    speechErrors:{
      capability_unavailable:"请在小程序 → 管理 → AI 中设置语音模型后重试。",
      provider_auth:"语音服务拒绝了凭据或权限。",
      provider_endpoint:"语音服务拒绝了转写端点，请检查地址。",
      provider_response:"语音服务未返回可读取的转写结果。",
      provider_timeout:"语音服务超时。",
      provider_failed:"语音服务未能处理这段录音。",
      invalid_request:"音频格式或时长不受语音服务支持。",
      audio_missing:"该段录音文件已缺失。"
    },
    summaryFailed:"纪要模型未能完成生成。请到“设置 → 小程序 → AI”检查文本模型，然后重新生成纪要。", diagnostic:"诊断代码",
    playAudio:"播放", pauseAudio:"暂停", speed:"倍速", downloadAudio:"下载录音 (WAV)", exportMarkdown:"导出纪要 (MD)", retryTranscription:"重试语音识别", jumpToPlay:"播放本段录音",
    state:{ recording:"录音中",paused:"已暂停",finalizing:"收尾中",summarizing:"整理纪要中",ready:"已完成",partial:"部分完成",failed:"失败",interrupted:"已中断",queued:"排队中",transcribing:"转写中" }
  }
};

const params = new URLSearchParams(location.search);
const locale = String(params.get("locale") || "en").startsWith("zh") ? "zh" : "en";
const t = strings[locale];
document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
document.querySelectorAll("[data-i18n]").forEach((node) => { node.textContent = t[node.dataset.i18n] || node.textContent; });
document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => { node.placeholder = t[node.dataset.i18nPlaceholder] || node.placeholder; });

const el = Object.fromEntries([
  "view-tabs","live-tab","history-tab","status","transcription-setup","live-view","history-view","live-empty","live-session","new","live-title","live-state-label","record-dot","timer","capture-health","recording-sync","pause","stop","finish-confirm","finish-now","finish-cancel","live-detail","history-list-pane","history-new","history-search","history-count","history-filters","meetings","boot_loading","empty","history-detail","history-back","detail"
].map((id) => [id.replaceAll("-", "_"), document.getElementById(id)]));
el.live_title.setAttribute("aria-label", t.meetingTitle);
el.history_filters.setAttribute("aria-label", t.filterLabel);

let meetings = [];
let historyResults = [];
let selected = "";
let activeCapture = null;
let view = "live";
let historyFilter = "all";
let refreshTimer = null;
let searchDebounce = null;
let searchSequence = 0;
let hostSequence = 0;
let captureObservedAt = Date.now();
let historySignature = "";
let liveSignature = "";
let refreshing = false;
const hostRequests = new Map();

{
  const parts = String(params.get("path") || "").split("/");
  if (parts[0] === "meeting" && parts[1]) { selected = parts[1]; view = "history"; }
}

function status(message, error = false) {
  el.status.hidden = !message;
  el.status.textContent = message || "";
  el.status.dataset.error = String(error);
}

function setBusy(button, busy, label = "") {
  button.disabled = busy;
  button.dataset.busy = String(busy);
  if (label) {
    if (busy) button.dataset.label = button.textContent;
    button.textContent = busy ? label : button.dataset.label || button.textContent;
  }
}

async function api(path, init = {}) {
  const response = await fetch(`./api${path}`, { ...init, headers:{ "content-type":"application/json", ...(init.headers || {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}

function hostAudio(action, payload = {}) {
  const requestId = `meeting_${Date.now()}_${hostSequence++}`;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { hostRequests.delete(requestId); reject(new Error("Desktop audio host did not respond.")); }, action === "audio.stop" ? 120000 : 15000);
    hostRequests.set(requestId, { resolve, reject, timeout });
    parent.postMessage({ protocol:"molibot-miniapp-host-capability", version:1, requestId, action, ...payload }, "*");
  });
}

window.addEventListener("message", (event) => {
  const message = event.data;
  if (event.source !== parent || message?.protocol !== "molibot-miniapp-host-capability" || message?.type !== "result") return;
  const pending = hostRequests.get(message.requestId);
  if (!pending) return;
  clearTimeout(pending.timeout);
  hostRequests.delete(message.requestId);
  if (message.ok) pending.resolve(message.payload || {});
  else pending.reject(new Error(message.error || "Desktop audio request failed."));
});

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (character) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "\"":"&quot;", "'":"&#39;" })[character]);
}
function stateLabel(value) { return t.state[value] || String(value || ""); }
function stateTone(value) {
  if (value === "ready") return "done";
  if (["failed", "interrupted", "partial"].includes(value)) return "alert";
  if (["recording", "paused", "transcribing", "finalizing", "summarizing", "queued"].includes(value)) return "busy";
  return "neutral";
}
function chip(value) { return `<span class="chip" data-tone="${stateTone(value)}">${escapeHtml(stateLabel(value))}</span>`; }
function clock(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
function displayDuration(meeting) {
  const trackEnd = Math.max(0, ...(meeting.tracks || []).map((track) => track.endMs || 0));
  if (trackEnd) return clock(trackEnd);
  const start = Date.parse(meeting.startedAt || meeting.createdAt || 0);
  const end = Date.parse(meeting.endedAt || meeting.updatedAt || 0);
  return Number.isFinite(start) && Number.isFinite(end) ? clock(Math.max(0, end - start)) : "00:00";
}
function timecode(milliseconds) { return clock(milliseconds); }
function formatDay(value) { return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", { month:"short", day:"numeric" }).format(new Date(value)); }
function formatTime(value) { return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", { hour:"2-digit", minute:"2-digit" }).format(new Date(value)); }
function dayKey(value) {
  const date = new Date(value); const today = new Date(); const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  const key = (item) => `${item.getFullYear()}-${item.getMonth()}-${item.getDate()}`;
  if (key(date) === key(today)) return t.today;
  if (key(date) === key(yesterday)) return t.yesterday;
  return formatDay(value);
}
function diagnosticMessage(template, code, count = 0) { return `${template.replace("{count}", String(count))} ${t.diagnostic}: ${code || "provider_failed"}`; }

function setView(next) {
  view = next;
  el.live_view.hidden = next !== "live";
  el.history_view.hidden = next !== "history";
  el.live_tab.setAttribute("aria-selected", String(next === "live"));
  el.history_tab.setAttribute("aria-selected", String(next === "history"));
  if (next === "history") renderHistory();
}

function captureElapsed() {
  if (!activeCapture) return 0;
  return (activeCapture.durationMs || 0) + (activeCapture.state === "recording" ? Date.now() - captureObservedAt : 0);
}

function renderCapture() {
  const active = Boolean(activeCapture);
  el.live_empty.hidden = active;
  el.live_session.hidden = !active;
  if (!active) {
    if (liveSignature) {
      liveSignature = "";
      el.live_detail.replaceChildren();
    }
    return;
  }
  const meeting = meetings.find((item) => item.id === activeCapture.meetingId);
  if (document.activeElement !== el.live_title) el.live_title.value = meeting?.title || (locale === "zh" ? "未命名会议" : "Untitled meeting");
  el.live_state_label.textContent = stateLabel(activeCapture.state);
  el.live_session.dataset.state = activeCapture.state;
  el.timer.textContent = clock(captureElapsed());
  el.recording_sync.textContent = activeCapture.uploadError || (activeCapture.state === "stopped" ? t.pending : t.sync);
  el.capture_health.textContent = activeCapture.state === "paused" ? t.capturePaused : activeCapture.state === "stopped" ? t.captureStopped : t.captureHealthy;
  el.pause.textContent = activeCapture.state === "paused" ? t.resume : t.pause;
  el.pause.disabled = activeCapture.state === "stopped";
}

async function syncMeetingCaptureState() {
  if (!activeCapture || !["recording", "paused"].includes(activeCapture.state)) return;
  const meeting = meetings.find((item) => item.id === activeCapture.meetingId);
  if (meeting && meeting.status !== activeCapture.state) {
    await api(`/meetings/${meeting.id}/${activeCapture.state === "paused" ? "pause" : "resume"}`, { method:"POST", body:"{}" });
  }
}

async function refreshCapture() {
  const capture = await hostAudio("audio.status");
  activeCapture = capture.active === false ? null : capture;
  captureObservedAt = Date.now();
  if (activeCapture?.meetingId) {
    if (view === "live") selected = activeCapture.meetingId;
    await syncMeetingCaptureState();
  }
  renderCapture();
}

async function load() {
  meetings = (await api("/meetings")).meetings;
  historyResults = meetings;
  if (el.history_search.value.trim()) await searchHistory();
  renderHistory();
  if (activeCapture?.meetingId) await renderLiveDetail(activeCapture.meetingId);
  if (view === "history" && selected && !el.history_detail.hidden) await showHistoryDetail(selected);
}

function renderHistory() {
  const query = el.history_search.value.trim();
  const visible = historyResults.filter((meeting) => {
    if (meeting.id === activeCapture?.meetingId) return false;
    if (historyFilter === "processing") return ["finalizing", "summarizing"].includes(meeting.status);
    if (historyFilter === "complete") return meeting.status === "ready";
    if (historyFilter === "attention") return ["partial", "failed", "interrupted"].includes(meeting.status);
    return true;
  });
  el.history_count.textContent = String(visible.length);
  el.empty.hidden = visible.length > 0;
  el.empty.querySelector("h3").textContent = meetings.length && query ? t.noResults : t.empty;
  const groups = new Map();
  for (const meeting of visible) {
    const key = dayKey(meeting.startedAt || meeting.createdAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(meeting);
  }
  el.meetings.replaceChildren(...[...groups].map(([label, items]) => {
    const section = document.createElement("section"); section.className = "meeting-group";
    section.innerHTML = `<h3>${escapeHtml(label)}</h3>`;
    for (const meeting of items) {
      const button = document.createElement("button"); button.type = "button"; button.className = "meeting-item";
      button.innerHTML = `<span class="meeting-symbol" data-tone="${stateTone(meeting.status)}" aria-hidden="true"><i></i></span><span class="meeting-main"><strong>${escapeHtml(meeting.title)}</strong><span>${escapeHtml(formatTime(meeting.startedAt || meeting.createdAt))} · ${clock(meeting.durationMs || 0)}</span></span><span class="meeting-meta">${chip(meeting.status)}<span class="chevron">›</span></span>`;
      button.onclick = () => void showHistoryDetail(meeting.id).catch((cause) => status(cause.message, true));
      section.append(button);
    }
    return section;
  }));
}

async function searchHistory() {
  const sequence = ++searchSequence;
  const query = el.history_search.value.trim();
  const results = (await api(`/meetings${query ? `?q=${encodeURIComponent(query)}` : ""}`)).meetings;
  if (sequence !== searchSequence) return;
  historyResults = results;
  renderHistory();
}

function transcriptMarkup(meeting) {
  if (!meeting.utterances.length) {
    const state = meeting.transcription.status;
    const message = state === "processing" ? t.transcriptPending
      : state === "no_speech" ? t.transcriptEmpty
      : state === "failed" ? t.transcriptFailed
      : ["recording", "paused"].includes(meeting.status) ? t.transcriptWaiting
      : t.transcriptUnavailable;
    return `<p class="content-empty">${escapeHtml(message)}</p>`;
  }
  return `<ol class="timeline" id="meeting-timeline">${meeting.utterances.map((utterance) => `
    <li id="utterance-${utterance.id}" data-chunk="${escapeHtml(utterance.chunkId)}">
      <div class="timeline-time-col">
        <time>${timecode(utterance.startMs)}</time>
        <button type="button" class="timeline-play-btn" data-play-chunk="${escapeHtml(utterance.chunkId)}" title="${t.jumpToPlay || '播放本句'}">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
        </button>
      </div>
      <div>
        <strong>${escapeHtml(utterance.speakerLabel || (locale === "zh" ? "现场" : "Room"))}</strong>
        <p>${escapeHtml(utterance.text)}</p>
      </div>
    </li>`).join("")}</ol>`;
}

function notesMarkup(notes, meeting, canPlay) {
  const utterances = new Map(meeting.utterances.map((item) => [item.id, item]));
  let actionItems = false;
  return notes.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      actionItems = /action items|行动项|待办/i.test(heading[1]);
      return `<h3>${escapeHtml(heading[1])}</h3>`;
    }
    const markers = [...line.matchAll(/\[u:([a-f0-9-]+)(?:\s+[^\]]*)?\]/gi)];
    const citations = [...new Set(markers.map((match) => match[1]))]
      .map((id) => utterances.get(id)).filter(Boolean);
    const item = /^\s*(?:[-*]|\d+[.)])\s+/.test(line);
    const content = line.replace(/\[u:[a-f0-9-]+(?:\s+[^\]]*)?\]/gi, "")
      .replace(/^\s*(?:[-*]|\d+[.)])\s+/, "").replace(/\*\*/g, "").trim();
    if (!content) return "";
    const actions = (canPlay ? citations : []).map((utterance) =>
      `<button class="btn btn-tertiary evidence-link" type="button" data-play-chunk="${escapeHtml(utterance.chunkId)}">${t.sourceAudio} ${timecode(utterance.startMs)}</button>`
    );
    if (canPlay && item && actionItems && citations.length) {
      actions.push(`<button class="btn btn-tertiary evidence-link" type="button" data-todo="${escapeHtml(content)}">${t.todoDraft}</button>`);
    }
    return `<div class="notes-line"><p>${escapeHtml(content)}</p>${actions.length ? `<div class="evidence-actions">${actions.join("")}</div>` : ""}</div>`;
  }).join("");
}

function meetingContent(meeting, history) {
  const bytes = meeting.chunks.reduce((sum, chunk) => sum + chunk.bytes, 0);
  const failureCodes = [...new Set(meeting.completeness.failedChunks.map((chunk) => chunk.error).filter(Boolean))];
  const failed = meeting.transcription.failed;
  const incomplete = meeting.captureWarning || meeting.completeness.missingChunks.length;
  const notes = meeting.summary || meeting.liveNotes;
  const hasAudio = meeting.chunks.length > 0;
  const summaryError = meeting.error && !["no_transcript", "no_audio"].includes(meeting.error)
    && ["partial", "failed"].includes(meeting.status);
  const progress = t.transcriptProgress.replace("{processed}", meeting.transcription.processed).replace("{total}", meeting.transcription.total);

  return `
    ${history ? `<div class="detail-heading"><div><input id="meeting-title" class="detail-title" aria-label="${t.meetingTitle}" value="${escapeHtml(meeting.title)}"><p>${escapeHtml(formatDay(meeting.startedAt || meeting.createdAt))} · ${displayDuration(meeting)} · ${(bytes / 1024 / 1024).toFixed(1)} MiB</p></div>${chip(meeting.status)}</div>` : ""}
    ${meeting.status === "interrupted" ? `<p class="banner" data-error="true">${t.interrupted}</p>` : ""}
    ${failed ? `
      <div class="retry-stt-bar">
        <div><strong>${escapeHtml(t.transcriptionFailed.replace("{count}", failed))}</strong>
        <p>${escapeHtml(failureCodes.map((code) => t.speechErrors[code] || t.speechErrors.provider_failed).join(" "))}</p></div>
        <button type="button" data-action="retry-transcription-btn" class="btn btn-secondary">${t.retryTranscription}</button>
      </div>` : ""}
    ${incomplete && !failed ? `<p class="banner" data-error="true">${t.incomplete}</p>` : ""}
    
    ${history && hasAudio ? `
      <div class="audio-player-card" id="audio-player-card">
        <audio id="meeting-audio" preload="metadata" src="./api/meetings/${encodeURIComponent(meeting.id)}/audio"></audio>
        <div class="player-main-row">
          <button type="button" id="audio-play-toggle" class="player-play-btn" aria-label="${t.playAudio || '播放'}">
            <svg id="play-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            <svg id="pause-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" hidden><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
          </button>
          <div class="player-progress-wrap">
            <input type="range" id="audio-progress" class="player-progress-bar" min="0" max="100" value="0" step="0.1" />
            <div class="player-time-row">
              <span id="audio-current-time">00:00</span>
              <span id="audio-total-time">${clock(meeting.durationMs || 0)}</span>
            </div>
          </div>
          <button type="button" id="audio-speed-btn" class="speed-select-btn" title="${t.speed || '倍速'}">1.0x</button>
        </div>
      </div>
    ` : ""}

    <div class="content-grid">
      <section><header class="content-heading"><div><h2>${t.transcript}</h2><p>${escapeHtml(progress)}</p></div>
      ${meeting.utterances.length ? `<button type="button" data-action="copy-transcript" class="btn btn-tertiary">${t.copyTranscript}</button>` : ""}</header>
      ${transcriptMarkup(meeting)}</section>
      <section><h2>${t.notes}${meeting.liveNotes && !meeting.summary ? ` · ${timecode(meeting.liveNotesThroughMs)}` : ""}</h2>
      ${summaryError ? `<p class="banner" data-error="true">${escapeHtml(diagnosticMessage(t.summaryFailed, meeting.error))}</p>` : ""}
      <div class="notes-body">${notes ? notesMarkup(notes, meeting, history && hasAudio) : `<p class="content-empty">${["recording", "paused", "summarizing"].includes(meeting.status) ? t.noNotes : t.summaryStatus}</p>`}</div></section>
    </div>
    ${history ? `
      <div class="detail-actions">
        ${hasAudio ? `<button id="download-audio-btn" class="btn btn-secondary">${t.downloadAudio || "下载录音 (WAV)"}</button>` : ""}
        ${notes || meeting.utterances.length ? `<button id="export-markdown-btn" class="btn btn-secondary">${t.exportMarkdown || "导出纪要 (MD)"}</button>` : ""}
        ${meeting.utterances.length ? `<button id="regenerate" class="btn btn-secondary"${["finalizing", "summarizing"].includes(meeting.status) ? " disabled" : ""}>${t.regenerate}</button>` : ""}
        <button id="delete" class="btn btn-tertiary btn-danger-text">${t.delete}</button>
      </div>` : ""}`;
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch { /* The embedded custom protocol may lack clipboard permission. */ }
  }
  const restore = document.activeElement;
  const field = document.createElement("textarea");
  field.className = "clipboard-buffer";
  field.value = value;
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    restore?.focus();
  }
}

function wireResultActions(container, meeting) {
  const retry = container.querySelector("[data-action='retry-transcription-btn']");
  if (retry) retry.onclick = async () => {
    setBusy(retry, true);
    try {
      await api(`/meetings/${encodeURIComponent(meeting.id)}/retry-transcription`, { method: "POST", body: "{}" });
      await load();
    } catch (cause) {
      status(cause.message, true);
    } finally {
      setBusy(retry, false);
    }
  };
  const copy = container.querySelector("[data-action='copy-transcript']");
  if (copy) copy.onclick = async () => {
    const copied = await copyText(meeting.utterances.map((item) => `[${timecode(item.startMs)}] ${item.text}`).join("\n"));
    status(copied ? t.transcriptCopied : t.copyFailed, !copied);
  };
  for (const button of container.querySelectorAll("[data-todo]")) {
    button.onclick = () => parent.postMessage({
      protocol: "molibot-miniapp", version: 1, action: "composer.insert",
      payload: {
        text: locale === "zh"
          ? `@todo 添加待办：${button.dataset.todo}（来源：${meeting.title}）`
          : `@todo Add a to-do: ${button.dataset.todo} (from ${meeting.title})`,
        mode: "append"
      }
    }, "*");
  }
}

async function renderLiveDetail(id) {
  const { meeting } = await api(`/meetings/${encodeURIComponent(id)}`);
  if (activeCapture?.meetingId !== id || !meeting) return;
  const signature = JSON.stringify(meeting);
  if (signature === liveSignature) return;
  liveSignature = signature;
  el.live_detail.innerHTML = meetingContent(meeting, false);
  wireResultActions(el.live_detail, meeting);
}

async function showHistoryDetail(id) {
  selected = id;
  const { meeting } = await api(`/meetings/${encodeURIComponent(id)}`);
  if (selected !== id || !meeting) return;
  const signature = JSON.stringify(meeting);
  if (signature === historySignature && !el.history_detail.hidden) return;
  if (el.detail.contains(document.activeElement) && document.activeElement?.id === "meeting-title") return;
  historySignature = signature;
  const previousAudio = el.detail.querySelector("audio");
  const sameAudio = previousAudio?.dataset.meetingId === id;
  const playback = sameAudio ? { time: previousAudio.currentTime, rate: previousAudio.playbackRate, playing: !previousAudio.paused } : null;
  previousAudio?.pause();
  el.history_list_pane.hidden = true;
  el.history_detail.hidden = false;
  el.detail.innerHTML = meetingContent(meeting, true);
  wireResultActions(el.detail, meeting);
  
  const titleInput = document.getElementById("meeting-title");
  if (titleInput) {
    titleInput.onchange = (event) => void api(`/meetings/${id}`, { method:"PATCH", body:JSON.stringify({ title:event.target.value }) }).then(load).catch((cause) => status(cause.message, true));
  }
  
  const regenBtn = document.getElementById("regenerate");
  if (regenBtn) {
    regenBtn.onclick = () => void api(`/meetings/${id}/regenerate`, { method:"POST", body:"{}" }).then(load).catch((cause) => status(cause.message, true));
  }

  // 音频播放控制与音字同步
  const audio = document.getElementById("meeting-audio");
  const playToggle = document.getElementById("audio-play-toggle");
  const playIcon = document.getElementById("play-icon");
  const pauseIcon = document.getElementById("pause-icon");
  const progress = document.getElementById("audio-progress");
  const currentTimeLabel = document.getElementById("audio-current-time");
  const totalTimeLabel = document.getElementById("audio-total-time");
  const speedBtn = document.getElementById("audio-speed-btn");
  const timeline = el.detail.querySelector("#meeting-timeline");

  if (audio && playToggle) {
    // Playback concatenates retained segments. A missing segment leaves a gap
    // in transcript time, but occupies no space in the assembled audio.
    let elapsed = 0;
    const playbackOffsets = new Map(meeting.chunks.map((chunk) => {
      const offset = elapsed;
      elapsed += chunk.endMs - chunk.startMs;
      return [chunk.id, { offset, duration: chunk.endMs - chunk.startMs }];
    }));
    audio.dataset.meetingId = id;
    const SPEEDS = [1.0, 1.25, 1.5, 2.0];
    let speedIndex = Math.max(0, SPEEDS.indexOf(playback?.rate ?? 1));
    audio.playbackRate = SPEEDS[speedIndex];
    if (speedBtn) speedBtn.textContent = `${SPEEDS[speedIndex]}x`;

    const syncPlayState = () => {
      const isPlaying = !audio.paused && !audio.ended;
      playToggle.setAttribute("aria-label", isPlaying ? t.pauseAudio : t.playAudio);
      if (playIcon) playIcon.hidden = isPlaying;
      if (pauseIcon) pauseIcon.hidden = !isPlaying;
    };

    playToggle.onclick = () => {
      if (audio.paused) {
        audio.play().catch((err) => status(err.message, true));
      } else {
        audio.pause();
      }
      syncPlayState();
    };

    audio.onplay = syncPlayState;
    audio.onpause = syncPlayState;
    audio.onended = () => {
      syncPlayState();
      if (progress) progress.value = 0;
      if (currentTimeLabel) currentTimeLabel.textContent = "00:00";
      if (timeline) {
        timeline.querySelectorAll("li.active-playing").forEach((li) => li.classList.remove("active-playing"));
      }
    };

    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0 && totalTimeLabel) {
        totalTimeLabel.textContent = clock(audio.duration * 1000);
      }
    };

    audio.ontimeupdate = () => {
      const curSec = audio.currentTime || 0;
      const duration = audio.duration || ((meeting.durationMs || 0) / 1000) || 1;
      if (progress) progress.value = Math.min(100, (curSec / duration) * 100);
      if (currentTimeLabel) currentTimeLabel.textContent = clock(curSec * 1000);

      // 音字同步高亮
      if (timeline) {
        const curMs = curSec * 1000;
        for (const item of timeline.querySelectorAll("li[data-chunk]")) {
          const segment = playbackOffsets.get(item.dataset.chunk);
          const active = Boolean(segment && curMs >= segment.offset && curMs < segment.offset + segment.duration);
          item.classList.toggle("active-playing", active);
        }
      }
    };

    if (progress) {
      progress.oninput = () => {
        const duration = audio.duration || ((meeting.durationMs || 0) / 1000);
        if (duration) {
          audio.currentTime = (Number(progress.value) / 100) * duration;
        }
      };
    }

    if (speedBtn) {
      speedBtn.onclick = () => {
        speedIndex = (speedIndex + 1) % SPEEDS.length;
        const s = SPEEDS[speedIndex];
        audio.playbackRate = s;
        speedBtn.textContent = `${s.toFixed(2).replace(/\.00$/, ".0")}x`;
      };
    }

    for (const button of el.detail.querySelectorAll("[data-play-chunk]")) {
      button.onclick = () => {
        const segment = playbackOffsets.get(button.dataset.playChunk);
        if (!segment) return;
        audio.currentTime = segment.offset / 1000;
        void audio.play().catch((cause) => status(cause.message, true));
      };
    }
  }

  // 下载录音
  const downloadAudioBtn = document.getElementById("download-audio-btn");
  if (downloadAudioBtn) {
    downloadAudioBtn.onclick = () => {
      const a = document.createElement("a");
      const safeTitle = (meeting.title || "Meeting").replace(/[\\/:*?"<>|]/g, "_");
      a.download = `${safeTitle}.wav`;
      a.href = `./api/meetings/${encodeURIComponent(meeting.id)}/audio`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
  }

  // 导出 Markdown 纪要
  const exportMdBtn = document.getElementById("export-markdown-btn");
  if (exportMdBtn) {
    exportMdBtn.onclick = () => {
      const title = meeting.title || "Meeting Notes";
      const dateStr = formatDay(meeting.startedAt || meeting.createdAt);
      const lines = [
        `# ${title}`,
        ``,
        `> **日期**: ${dateStr}  `,
        `> **时长**: ${displayDuration(meeting)}  `,
        `> **状态**: ${meeting.status}  `,
        ``,
        `## 会议纪要`,
        ``,
        meeting.summary || meeting.liveNotes || "（无纪要内容）",
        ``,
        `## 逐字稿`,
        ``
      ];
      if (meeting.utterances && meeting.utterances.length) {
        for (const u of meeting.utterances) {
          lines.push(`- **[${timecode(u.startMs)}] ${u.speakerLabel || (locale === "zh" ? "现场" : "Room")}**: ${u.text}`);
        }
      } else {
        lines.push(`（无逐字稿内容）`);
      }
      const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
      const a = document.createElement("a");
      const safeTitle = title.replace(/[\\/:*?"<>|]/g, "_");
      a.download = `${safeTitle}.md`;
      const url = URL.createObjectURL(blob);
      a.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
  }

  const deleteButton = document.getElementById("delete");
  if (deleteButton) {
    deleteButton.onclick = () => {
      if (deleteButton.dataset.armed !== "true") { deleteButton.dataset.armed = "true"; deleteButton.textContent = t.confirmAction; status(t.confirmDelete, true); return; }
      void api(`/meetings/${id}`, { method:"DELETE" }).then(() => { selected = ""; el.history_detail.hidden = true; el.history_list_pane.hidden = false; status(""); return load(); }).catch((cause) => status(cause.message, true));
    };
  }
}

async function begin() {
  for (const button of [el.new, el.history_new]) setBusy(button, true);
  let created = null;
  try {
    status("");
    const startedAt = new Date();
    const title = `${t.defaultTitle} ${formatDay(startedAt)} ${formatTime(startedAt)}`;
    created = await api("/meetings", { method:"POST", body:JSON.stringify({ title }) });
    selected = created.meeting.id;
    activeCapture = await hostAudio("audio.start", { meetingId:created.meeting.id, trackId:created.track.id });
    captureObservedAt = Date.now();
    setView("live");
    renderCapture();
    await load().catch((cause) => status(cause.message, true));
  } catch (cause) {
    if (created?.meeting?.id) {
      const capture = await hostAudio("audio.status").catch(() => null);
      if (capture?.meetingId === created.meeting.id) activeCapture = capture;
      else if (capture?.active === false) {
        await api(`/meetings/${encodeURIComponent(created.meeting.id)}/finish`, {
          method:"POST",
          body:JSON.stringify({ tracks:[{ id:created.track.id, expectedLastSeq:null, endMs:0 }] })
        }).catch(() => {});
      }
    }
    renderCapture();
    status(cause.message, true);
  } finally {
    for (const button of [el.new, el.history_new]) setBusy(button, false);
  }
}

async function togglePause() {
  if (!activeCapture || activeCapture.state === "stopped") return;
  setBusy(el.pause, true);
  try {
    const next = activeCapture.state === "paused" ? "recording" : "paused";
    activeCapture = await hostAudio(next === "paused" ? "audio.pause" : "audio.resume");
    captureObservedAt = Date.now();
    await api(`/meetings/${activeCapture.meetingId}/${next === "paused" ? "pause" : "resume"}`, { method:"POST", body:"{}" });
    await load(); renderCapture(); status("");
  } catch (cause) { status(cause.message, true); await refreshCapture().catch(() => {}); await load().catch(() => {}); }
  finally { setBusy(el.pause, false); }
}

async function stop() {
  if (!activeCapture) return;
  setBusy(el.finish_now, true);
  el.recording_sync.textContent = t.pending;
  try {
    const meetingId = activeCapture.meetingId;
    await hostAudio("audio.stop");
    activeCapture = null; selected = meetingId;
    await load(); renderCapture(); setView("history"); await showHistoryDetail(meetingId); status("");
  } catch (cause) { status(cause.message, true); await refreshCapture().catch(() => {}); await load().catch(() => {}); }
  finally { setBusy(el.finish_now, false); }
}

el.live_tab.onclick = () => setView("live");
el.history_tab.onclick = () => setView("history");
el.view_tabs.onkeydown = (event) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const tabs = [el.live_tab, el.history_tab];
  const current = Math.max(0, tabs.indexOf(document.activeElement));
  const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
  tabs[next].click();
};
el.new.onclick = el.history_new.onclick = () => void begin();
el.pause.onclick = () => void togglePause();
el.stop.onclick = () => { el.finish_confirm.hidden = false; el.stop.setAttribute("aria-expanded", "true"); el.finish_cancel.focus(); };
el.finish_cancel.onclick = () => { el.finish_confirm.hidden = true; el.stop.setAttribute("aria-expanded", "false"); el.stop.focus(); };
el.finish_now.onclick = () => void stop();
el.history_search.oninput = () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => void searchHistory().catch((cause) => status(cause.message, true)), 220);
};
el.history_filters.onclick = (event) => {
  const button = event.target.closest("button[data-filter]");
  if (!button) return;
  historyFilter = button.dataset.filter;
  for (const item of el.history_filters.querySelectorAll("button")) item.setAttribute("aria-pressed", String(item === button));
  renderHistory();
};
el.history_back.onclick = () => { el.detail.querySelector("audio")?.pause(); selected = ""; el.history_detail.hidden = true; el.history_list_pane.hidden = false; renderHistory(); };
el.live_title.onchange = (event) => { if (activeCapture) void api(`/meetings/${activeCapture.meetingId}`, { method:"PATCH", body:JSON.stringify({ title:event.target.value }) }).then(load).catch((cause) => status(cause.message, true)); };
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !el.finish_confirm.hidden) {
    el.finish_confirm.hidden = true;
    el.stop.setAttribute("aria-expanded", "false");
    el.stop.focus();
  }
});

async function refreshTranscriptionSetup() {
  try {
    const { configured, model } = await api("/transcription-status");
    el.transcription_setup.textContent = configured
      ? t.setupConfigured.replace("{model}", model)
      : configured === false ? t.setupMissing : t.setupUnknown;
    el.transcription_setup.dataset.missing = String(configured === false);
  } catch {
    el.transcription_setup.textContent = t.setupUnknown;
  }
}

await load().catch((cause) => status(cause.message, true));
void refreshTranscriptionSetup();
window.addEventListener("focus", () => void refreshTranscriptionSetup());
el.boot_loading?.remove();
await refreshCapture().catch((cause) => status(cause.message, true));
if (view === "history" && selected) await showHistoryDetail(selected).catch((cause) => status(cause.message, true));
setView(view);
refreshTimer = setInterval(async () => {
  if (refreshing || document.hidden) return;
  refreshing = true;
  try {
    if (activeCapture) await refreshCapture();
    await load();
    renderCapture();
  } catch { /* Retry the read while preserving the last displayed transcript. */ }
  finally { refreshing = false; }
}, 2_000);
window.addEventListener("pagehide", () => { clearInterval(refreshTimer); clearTimeout(searchDebounce); for (const request of hostRequests.values()) clearTimeout(request.timeout); hostRequests.clear(); });

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../api";

export interface ComposerRecordingState {
  recording: boolean;
  seconds: number;
  busy: boolean;
}

export interface ComposerRecorderOptions {
  /** Current localized error for environments without microphone capture. */
  unsupportedMessage: () => string;
  onState: (state: ComposerRecordingState) => void;
  onError: (message: string) => void;
  onFiles: (files: File[]) => void;
}

export interface ComposerRecorder {
  toggle(): Promise<void>;
  finish(send: boolean): Promise<void>;
  dispose(): void;
}

type NativeRecordingResult = {
  audioBase64: string;
  mimeType: string;
  durationMs: number;
  sampleRate: number;
  channels: number;
};

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * Shared microphone recorder for every composer host (Chat, Project Chat, Rooms,
 * MOMO). Keeping the native/browser capture path here means a new voice mode is
 * added to the shared composer once instead of being mirrored per surface.
 */
export function createComposerRecorder(options: ComposerRecorderOptions): ComposerRecorder {
  let recording = false;
  let busy = false;
  let seconds = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let stream: MediaStream | null = null;

  function emit(): void {
    options.onState({ recording, seconds, busy });
  }

  function startTimer(): void {
    seconds = 0;
    timer = setInterval(() => {
      seconds += 1;
      emit();
    }, 1000);
    emit();
  }

  function stopTimer(): void {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function teardownStream(): void {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    mediaRecorder = null;
    chunks = [];
  }

  function errorMessage(cause: unknown): string {
    return cause instanceof Error ? cause.message : String(cause);
  }

  async function toggle(): Promise<void> {
    if (busy) return;
    if (recording) {
      await finish(true);
      return;
    }
    options.onError("");

    if (isTauriRuntime()) {
      busy = true;
      emit();
      try {
        await invoke("start_recording");
        recording = true;
        startTimer();
      } catch (cause) {
        options.onError(errorMessage(cause));
      } finally {
        busy = false;
        emit();
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      options.onError(options.unsupportedMessage());
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (cause) {
      options.onError(errorMessage(cause));
      return;
    }
    chunks = [];
    try {
      mediaRecorder = new MediaRecorder(stream);
    } catch (cause) {
      options.onError(errorMessage(cause));
      teardownStream();
      return;
    }
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    mediaRecorder.onstop = () => {
      teardownStream();
    };
    mediaRecorder.start();
    recording = true;
    startTimer();
  }

  async function finish(send: boolean): Promise<void> {
    if (!recording || busy) return;

    if (isTauriRuntime()) {
      busy = true;
      stopTimer();
      emit();
      try {
        if (!send) {
          await invoke("cancel_recording");
          return;
        }
        const result = await invoke<NativeRecordingResult>("stop_recording");
        const bytes = base64ToBytes(result.audioBase64);
        if (bytes.length === 0) return;
        const mimeType = result.mimeType || "audio/wav";
        options.onFiles([
          new File([bytes.buffer as ArrayBuffer], `recording-${Date.now()}.wav`, { type: mimeType })
        ]);
      } catch (cause) {
        options.onError(errorMessage(cause));
        try {
          await invoke("cancel_recording");
        } catch {
          /* ignore */
        }
      } finally {
        recording = false;
        busy = false;
        seconds = 0;
        emit();
      }
      return;
    }

    if (!mediaRecorder) {
      recording = false;
      seconds = 0;
      emit();
      return;
    }
    stopTimer();
    const recorder = mediaRecorder;
    const recordedChunks = chunks;
    const stopped = new Promise<void>((resolve) => {
      if (recorder.state === "inactive") {
        resolve();
        return;
      }
      recorder.onstop = () => {
        teardownStream();
        resolve();
      };
    });
    try {
      recorder.stop();
    } catch {
      /* ignore */
    }
    await stopped;
    recording = false;
    seconds = 0;
    emit();
    if (!send || recordedChunks.length === 0) return;
    const blob = new Blob(recordedChunks, { type: recorder.mimeType || "audio/webm" });
    const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
    options.onFiles([
      new File([blob], `recording-${Date.now()}.${ext}`, { type: blob.type })
    ]);
  }

  function dispose(): void {
    stopTimer();
    if (recording && isTauriRuntime()) {
      void invoke("cancel_recording").catch(() => {
        /* ignore */
      });
    }
    teardownStream();
    recording = false;
    busy = false;
    seconds = 0;
  }

  return { toggle, finish, dispose };
}

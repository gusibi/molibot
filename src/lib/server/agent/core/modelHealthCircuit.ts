import { createHash } from "node:crypto";

export function modelHealthIdentity(model: { id: string; api?: string; baseUrl?: string }, credential?: string): string {
  if (!model.api && !model.baseUrl && !credential) return model.id;
  return createHash("sha256").update(JSON.stringify([model.id, model.api, model.baseUrl, credential])).digest("hex");
}

/**
 * Process-wide circuit breaker for model candidates.
 *
 * When `modelFallback.mode` is `"any-enabled"` or a session pins a retired
 * model, a permanently broken candidate (`model_not_found`, `unknown provider`,
 * `api_key_expired`, `402 Insufficient Balance`) would otherwise be retried on
 * every turn and burn the retry budget. Transient failures (repeated first-token
 * timeouts or connection resets) get a short cooldown so traffic shifts to a
 * healthy fallback without waiting minutes per turn.
 */

export type ModelCircuitKind = "permanent" | "transient";

interface ModelHealthEntry {
  consecutiveTransientFailures: number;
  openUntilMs: number;
  kind?: ModelCircuitKind;
}

const PERMANENT_COOLDOWN_MS = 20 * 60_000;
const TRANSIENT_COOLDOWN_MS = 2 * 60_000;
const TRANSIENT_FAILURE_THRESHOLD = 2;

const PERMANENT_FAILURE_PATTERN =
  /model_not_found|unknown provider for model|unknown model|api_key_expired|auth_unavailable|authentication_error|permission_error|invalid.*(?:api.?key|token)|insufficient balance|insufficient_quota|quota exceeded|payment required|\b(?:401|402|403)\b/i;

const PAYLOAD_OR_CONTEXT_PATTERN =
  /\b413\b|request entity too large|context.?length|max.?tokens|total tokens of image and text exceed|too long/i;

const TRANSIENT_FAILURE_PATTERN =
  /timed? ?out|timeout|econnreset|connection error|connection reset|fetch failed|socket|terminated|temporarily unavailable|\b50[0234]\b|overloaded|at capacity|model_cooldown|prefill_cap_refused|\b429\b/i;

export class ModelHealthCircuit {
  private readonly entries = new Map<string, ModelHealthEntry>();

  private key(provider: string, modelId: string): string {
    return `${provider}::${modelId}`;
  }

  classifyFailure(errorMessage: string): ModelCircuitKind | null {
    const text = String(errorMessage ?? "").trim();
    if (!text) return null;
    if (PAYLOAD_OR_CONTEXT_PATTERN.test(text)) return null;
    if (PERMANENT_FAILURE_PATTERN.test(text)) return "permanent";
    if (TRANSIENT_FAILURE_PATTERN.test(text)) return "transient";
    return null;
  }

  recordFailure(provider: string, modelId: string, errorMessage: string, now = Date.now()): ModelCircuitKind | null {
    const kind = this.classifyFailure(errorMessage);
    if (!kind) return null;
    const k = this.key(provider, modelId);
    const prev = this.entries.get(k) ?? { consecutiveTransientFailures: 0, openUntilMs: 0 };

    if (kind === "permanent") {
      this.entries.set(k, {
        consecutiveTransientFailures: 0,
        openUntilMs: now + PERMANENT_COOLDOWN_MS,
        kind: "permanent"
      });
      return "permanent";
    }

    const nextCount = prev.consecutiveTransientFailures + 1;
    const shouldOpen = nextCount >= TRANSIENT_FAILURE_THRESHOLD;
    this.entries.set(k, {
      consecutiveTransientFailures: shouldOpen ? 0 : nextCount,
      openUntilMs: shouldOpen ? now + TRANSIENT_COOLDOWN_MS : prev.openUntilMs,
      kind: shouldOpen ? "transient" : prev.kind
    });
    return shouldOpen ? "transient" : null;
  }

  recordSuccess(provider: string, modelId: string): void {
    this.entries.delete(this.key(provider, modelId));
  }

  getState(provider: string, modelId: string, now = Date.now()): { open: boolean; kind?: ModelCircuitKind; remainingMs: number } {
    const entry = this.entries.get(this.key(provider, modelId));
    if (!entry || entry.openUntilMs <= now) {
      return { open: false, remainingMs: 0 };
    }
    return { open: true, kind: entry.kind, remainingMs: entry.openUntilMs - now };
  }

  /**
   * Reorder candidates so healthy models run first and permanently broken
   * fallback models are skipped when at least one healthy candidate exists.
   * If every candidate is open, keep the original primary candidate as a
   * last-resort probe so the run still surfaces a real error instead of empty.
   */
  selectCandidates<T extends { model: { provider: string; id: string }; healthIdentity?: string }>(
    candidates: T[],
    now = Date.now()
  ): { ordered: T[]; skippedCount: number } {
    if (candidates.length <= 1) return { ordered: candidates, skippedCount: 0 };

    const healthy: T[] = [];
    const transientOpen: T[] = [];
    const permanentOpen: T[] = [];

    for (const candidate of candidates) {
      const state = this.getState(candidate.model.provider, candidate.healthIdentity ?? candidate.model.id, now);
      if (!state.open) {
        healthy.push(candidate);
      } else if (state.kind === "permanent") {
        permanentOpen.push(candidate);
      } else {
        transientOpen.push(candidate);
      }
    }

    if (healthy.length > 0) {
      return {
        ordered: [...healthy, ...transientOpen],
        skippedCount: permanentOpen.length
      };
    }

    if (transientOpen.length > 0) {
      return {
        ordered: transientOpen,
        skippedCount: permanentOpen.length
      };
    }

    return {
      ordered: [candidates[0]],
      skippedCount: Math.max(0, candidates.length - 1)
    };
  }

  reset(): void {
    this.entries.clear();
  }
}

export const sharedModelHealthCircuit = new ModelHealthCircuit();

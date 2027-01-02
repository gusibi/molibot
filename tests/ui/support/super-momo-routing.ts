import { modelRequestMatchers, type ModelRequest, type ModelService } from './model-service';

export interface RouteMomoState {
  request?: string;
  currentSession?: string;
  targets?: Array<{
    id: string;
    kind: 'agent' | 'project';
    isDefault?: boolean;
    name?: string;
    description?: string;
    aliases?: string;
    useWhen?: string;
    avoidWhen?: string;
    sessions?: Array<{ id: string; current?: boolean }>;
  }>;
  activeTasks?: Array<{ id: string; status?: string }>;
}

const ROUTE_DECISION_SHAPE = /Return only a JSON object with this shape: \{"level":"([^"]+)","confidence":0\.0\}/;

/** True only for the structured MOMO route_target decision request. */
export function isMomoRoutingRequest(input: ModelRequest): boolean {
  if (input.tools.length !== 0 || !ROUTE_DECISION_SHAPE.test(input.system)) return false;
  try {
    const state = JSON.parse(modelRequestMatchers(input).lastUserText) as RouteMomoState;
    return Boolean(state) && typeof state === 'object' && typeof state.request === 'string' && Array.isArray(state.targets);
  } catch {
    return false;
  }
}

function parseRouteRequest(input: ModelRequest): { state: RouteMomoState; keys: string[] } | null {
  if (!isMomoRoutingRequest(input)) return null;
  const raw = modelRequestMatchers(input).lastUserText;
  try {
    const state = JSON.parse(raw) as RouteMomoState;
    if (!state || typeof state !== 'object' || typeof state.request !== 'string' || !Array.isArray(state.targets)) return null;
    const keys = ROUTE_DECISION_SHAPE.exec(input.system)?.[1]?.split('|').filter(Boolean) ?? [];
    return { state, keys };
  } catch {
    return null;
  }
}

function matchesTarget(target: NonNullable<RouteMomoState['targets']>[number], selector: string): boolean {
  const needle = selector.trim().toLowerCase();
  if (!needle) return false;
  if (target.id.toLowerCase() === needle) return true;
  const haystack = [target.name, target.description, target.aliases, target.useWhen, target.avoidWhen]
    .filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(needle);
}

/**
 * Pick one valid route_target choice from the current request state.
 * `choose` can return an explicit criteria key (`continue_S1`, `merge_T1`, …),
 * a target selector (default / agent name), or the semantic shortcuts
 * `default` and `clarify` (a low-confidence project choice, which the
 * classifier turns into a clarification).
 */
function selectChoice(
  text: string,
  state: RouteMomoState,
  keys: string[],
  choose: (text: string, state: RouteMomoState) => string
): { level: string; confidence: number } {
  const targets = state.targets ?? [];

  // Progress queries stay read-only whenever the state exposes a status choice.
  if (/^进度$/.test(text.trim())) {
    const statusKey = keys.find(key => /^status_T\d+$/.test(key))
      ?? keys.find(key => /status|progress/i.test(key));
    if (statusKey) return { level: statusKey, confidence: 0.95 };
    // The current route_target contract only exposes status_T* for live tasks.
    // Return the unavailable control instead of silently executing "进度" as a task.
    if (keys.includes('unavailable')) return { level: 'unavailable', confidence: 0.95 };
  }

  const raw = choose(text, state) || 'default';
  const requested = raw.trim();

  if (keys.includes(requested)) return { level: requested, confidence: 0.95 };

  if (requested === 'clarify') {
    const clarifyKey = keys.find(key => /clarify/i.test(key));
    if (clarifyKey) return { level: clarifyKey, confidence: 0.95 };
    const project = targets.find(target => target.kind === 'project');
    const key = project ? 'new_' + project.id : undefined;
    if (key && keys.includes(key)) return { level: key, confidence: 0.35 };
    // No project candidate: use a low-confidence continuation when one exists;
    // the classifier treats it as a failed routing decision.
    const continuation = keys.find(key => /^continue_S\d+$/.test(key));
    if (continuation) return { level: continuation, confidence: 0.35 };
    return { level: 'unavailable', confidence: 0.35 };
  }

  const defaultTarget = targets.find(target => target.isDefault)
    ?? targets.find(target => target.kind === 'agent')
    ?? targets[0];
  if (requested === 'default' || requested === 'none') {
    const key = defaultTarget ? 'new_' + defaultTarget.id : undefined;
    if (key && keys.includes(key)) return { level: key, confidence: 0.95 };
  }

  const byTarget = targets.find(target => target.kind === 'agent' && matchesTarget(target, requested))
    ?? targets.find(target => matchesTarget(target, requested));
  if (byTarget) {
    const key = 'new_' + byTarget.id;
    if (keys.includes(key)) return { level: key, confidence: 0.95 };
  }

  throw new Error(`routeMomo: no route_target choice matches "${requested}" (available: ${keys.join(', ')})`);
}

// Register before answer scripts. Routing state repeats the user text plus
// recent turns, so register this script before replyTo() scripts.
export function routeMomo(
  model: ModelService,
  choose: (text: string, state: RouteMomoState) => string = () => 'default'
) {
  model.script({
    name: 'momo-routing',
    when: input => isMomoRoutingRequest(input),
    reply: input => {
      const parsed = parseRouteRequest(input);
      if (!parsed) return { type: 'error', status: 400, message: 'malformed momo routing request' };
      const text = parsed.state.request ?? '';
      return { type: 'text', text: JSON.stringify(selectChoice(text, parsed.state, parsed.keys, choose)) };
    }
  });
}

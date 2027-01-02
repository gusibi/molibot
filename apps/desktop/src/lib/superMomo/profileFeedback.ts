import type { Translation } from "../i18n";

export function routingProfileError(copy: Translation, error: unknown, refresh = false): string {
  const code = error instanceof Error ? error.message : "";
  const message = ({
    momo_routing_profile_model_unavailable: copy.superMomoRoutingModelRequired,
    momo_routing_profile_decision_model_required: copy.superMomoRoutingModelRequired,
    momo_routing_profile_provider_error: copy.superMomoRoutingProviderError,
    momo_routing_profile_empty: copy.superMomoRoutingEmptyResponse,
    momo_routing_profile_timeout: copy.superMomoRoutingTimeout,
    momo_routing_profile_invalid: copy.superMomoRoutingInvalidResponse
  } as Record<string, string>)[code] ?? copy.superMomoRoutingProfileFailed;
  return refresh ? `${message} ${copy.superMomoRoutingPreviousKept}` : message;
}

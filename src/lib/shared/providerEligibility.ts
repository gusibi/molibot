export function isEnabledTextProvider(provider: {
  enabled: boolean;
  models: readonly { tags?: readonly string[] }[];
}): boolean {
  return provider.enabled !== false
    && provider.models.some(model => !Array.isArray(model.tags) || model.tags.includes("text"));
}

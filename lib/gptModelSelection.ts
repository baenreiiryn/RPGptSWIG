export type BridgeModel = { slug: string; displayName: string };

export function normalizeBridgeModels(value: unknown): BridgeModel[] {
  if (!Array.isArray(value)) return [];
  const models = new Map<string, BridgeModel>();
  for (const entry of value) {
    if (!entry || typeof entry.slug !== "string" || !entry.slug.trim() || models.has(entry.slug)) continue;
    models.set(entry.slug, {
      slug: entry.slug,
      displayName: typeof entry.displayName === "string" && entry.displayName.trim() ? entry.displayName : entry.slug,
    });
  }
  return [...models.values()];
}

// Never substitute a different model when the preference is absent or unavailable.
export function availableModel(models: BridgeModel[], preference: string): string {
  return models.some((entry) => entry.slug === preference) ? preference : "";
}

export function modelDisplayName(models: BridgeModel[], model: string): string {
  return models.find((entry) => entry.slug === model)?.displayName || "";
}

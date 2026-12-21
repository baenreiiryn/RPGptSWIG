export const startingCompanionOptions = [0, 1, 2, 3] as const;
export type StartingCompanionCount = (typeof startingCompanionOptions)[number];
export type CompanionDraft = {
  id: string;
  name: string;
  role: string;
  appearance?: string;
};

export function startingPartyReady(count: StartingCompanionCount, companions: readonly CompanionDraft[]) {
  return count === 0 || companions.length === count;
}

export function startingPartyForSave(count: StartingCompanionCount, companions: readonly CompanionDraft[]) {
  if (!startingPartyReady(count, companions)) {
    throw new Error("Gere o grupo escolhido ou selecione Sozinho.");
  }
  return count === 0 ? [] : [...companions];
}

export async function generateStartingCompanions(
  count: StartingCompanionCount,
  request: (count: Exclude<StartingCompanionCount, 0>) => Promise<string>,
  createId: () => string,
): Promise<CompanionDraft[]> {
  if (!count) return [];
  const text = (await request(count)).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const first = text.indexOf("[");
  const last = text.lastIndexOf("]");
  const candidates = first >= 0 && last > first ? [text, text.slice(first, last + 1)] : [text];
  for (const candidate of candidates) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      continue;
    }
    const entries = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && "companions" in parsed && Array.isArray(parsed.companions)
        ? parsed.companions
        : [];
    const names = new Set<string>();
    const result: Omit<CompanionDraft, "id">[] = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== "object" || typeof entry.name !== "string" || typeof entry.role !== "string") continue;
      const name = entry.name.trim();
      const role = entry.role.trim();
      const key = name.normalize("NFC").toLocaleLowerCase("pt-BR");
      if (!name || !role || names.has(key)) continue;
      names.add(key);
      result.push({ name, role, appearance: typeof entry.appearance === "string" ? entry.appearance.trim() || undefined : undefined });
      if (result.length === count) return result.map((draft) => ({ ...draft, id: createId() }));
    }
  }
  throw new Error("A IA não retornou a quantidade escolhida. Tente gerar novamente ou selecione Sozinho.");
}

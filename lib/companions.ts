import type { GameState, Npc } from "@/lib/game";

export type CompanionOffer = { reason: string; campaignMinute: number };
export type CompanionSheet = {
  reason: string;
  joinedAt: number;
  evasion: number;
  maxHp: number;
  maxStress: number;
};

const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .toLocaleLowerCase("pt-BR").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const clean = (value: unknown, max: number) => typeof value === "string"
  ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";

export function basicCompanionSheet(joinedAt: number, reason: string): CompanionSheet {
  return { reason, joinedAt, evasion: 10, maxHp: 4, maxStress: 3 };
}

// Old saves didn't flag companions. Recover only those with a creation record, not
// every NPC in the same location or every person mentioned by the narrator.
function legacyStartingNames(state: GameState) {
  const memories = state.campaign.restartSnapshot?.memories ?? [];
  return new Set(memories.flatMap(({ kind, text }) => {
    if (kind !== "fact") return [];
    const match = text.match(/^(.+?)\s+\([^)]*\)\s+acompanha o grupo\s*(?:\.|e acabou de conhecer)/i);
    return match ? [normalize(match[1])] : [];
  }));
}

export function partyCompanions(state: GameState): Array<Npc & { companion: CompanionSheet }> {
  const initialNames = legacyStartingNames(state);
  const snapshot = state.campaign.restartSnapshot;
  const oldIds = Array.isArray(snapshot?.npcs) ? new Set(snapshot.npcs.filter(npc => initialNames.has(normalize(npc.name))).map(npc => npc.id)) : null;
  return state.npcs.flatMap(npc => {
    if (npc.companion) return [{ ...npc, companion: npc.companion }];
    if (!(oldIds ? oldIds.has(npc.id) : initialNames.has(normalize(npc.name)))) return [];
    return [{ ...npc, companion: basicCompanionSheet(snapshot?.time?.campaignMinute ?? 0, "Companheiro inicial da campanha.") }];
  });
}

type Reply = { state: GameState; result: { ok: boolean; error?: string; status?: string; npcId?: string } };

export function proposeCompanion(state: GameState, argument: unknown): Reply {
  const fail = (error: string): Reply => ({ state, result: { ok: false, error } });
  if (state.campaign.system !== "Daggerheart") return fail("Recrutamento disponível em campanhas de Daggerheart.");
  if (state.pendingRoll) return fail("Aguarde o resultado da rolagem antes de propor a entrada do NPC.");
  if (!argument || typeof argument !== "object") return fail("Proposta de entrada inválida.");
  const args = argument as Record<string, unknown>;
  const npcId = typeof args.npcId === "string" ? args.npcId.trim() : "";
  if (npcId.length > 2048) return fail("ID de NPC inválido.");
  const suppliedName = clean(args.name, 80);
  const reason = clean(args.reason, 240);
  const nameKey = normalize(suppliedName);
  if (!reason || (!npcId && !nameKey)) return fail("Informe o NPC e o motivo do pedido real de entrada no grupo.");
  const candidates = npcId ? state.npcs.filter(npc => npc.id === npcId) : state.npcs.filter(npc => normalize(npc.name) === nameKey);
  if (candidates.length > 1) return fail("Há mais de um NPC com esse nome; use o ID correto.");
  const known = candidates[0];
  if (npcId && !known) return fail("ID de NPC desconhecido.");
  if (known && nameKey && normalize(known.name) !== nameKey) return fail("O nome informado não corresponde ao ID do NPC.");
  const name = known?.name ?? suppliedName;
  const key = normalize(name);
  const animal = state.character.daggerheart?.animalCompanion?.name;
  if (!key || key === normalize(state.character.name) || (animal && key === normalize(animal))) {
    return fail("O personagem e seu companheiro animal já possuem cadastro próprio.");
  }
  if (known && partyCompanions(state).some(npc => npc.id === known.id)) {
    return { state, result: { ok: true, status: "already-joined", npcId: known.id } };
  }
  if (known?.companionOffer) return { state, result: { ok: true, status: "already-offered", npcId: known.id } };
  const companionOffer = { reason, campaignMinute: state.time.campaignMinute };
  const npc: Npc = known ? { ...known, companionOffer } : {
    id: `npc-companion-${encodeURIComponent(key)}`,
    name,
    role: clean(args.role, 120) || "Aliado",
    appearance: clean(args.appearance, 240) || undefined,
    relation: "neutral",
    location: state.campaign.scene,
    companionOffer,
  };
  if (!known && state.npcs.some(entry => entry.id === npc.id)) return fail("Já existe um NPC com esse identificador.");
  const npcs = known ? state.npcs.map(entry => entry.id === npc.id ? npc : entry) : [...state.npcs, npc];
  return { state: { ...state, npcs }, result: { ok: true, status: "awaiting-player", npcId: npc.id } };
}

export function resolveCompanionOffer(state: GameState, npcId: string, accept: boolean): GameState {
  if (state.campaign.system !== "Daggerheart" || state.pendingRoll) return state;
  const npc = state.npcs.find(entry => entry.id === npcId);
  if (!npc?.companionOffer || npc.companion) return state;
  const { companionOffer, ...known } = npc;
  const next = accept
    ? { ...known, relation: "friendly" as const, companion: basicCompanionSheet(state.time.campaignMinute, companionOffer.reason) }
    : known;
  return { ...state, npcs: state.npcs.map(entry => entry.id === npcId ? next : entry) };
}

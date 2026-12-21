import { partyCompanions } from "@/lib/companions";
import type { GameState } from "@/lib/game";
import { ownedCharacterAbilities, gmInstructions } from "@/lib/gm";
import { expansionContext } from "@/lib/expansionTransformations";
import { restAbilityAvailability, restCycleFor } from "@/lib/longRest";
import { formatCampaignDateTime } from "@/lib/campaignTime";
import { ensureCraftingState } from "@/lib/crafting";

const normalize = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const terms = (text: string) => new Set(normalize(text).match(/[a-z0-9]{4,}/g) || []);
function relevance(text: string, keys: Set<string>) {
  let count = 0;
  for (const term of terms(text)) if (keys.has(term)) count++;
  return count;
}
function relevant<T>(values: T[], keys: Set<string>, limit: number) {
  return values.map((value, index) => ({ value, index, score: relevance(JSON.stringify(value), keys) }))
    .sort((a, b) => b.score - a.score || b.index - a.index).slice(0, limit).map((entry) => entry.value);
}
const clip = (value: string | undefined, length: number) => value && value.length > length ? value.slice(0, length) + "…" : value;

/** Images, saved snapshots, and full histories are never needed to narrate a local text turn. */
export function compactLocalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compactLocalValue);
  if (value && typeof value === "object") return Object.fromEntries(
    Object.entries(value).filter(([key, entry]) =>
      !["image", "art", "imageDraft", "sceneVisual", "restartSnapshot", "recovery", "gmRecovery"].includes(key) &&
      !(typeof entry === "string" && entry.startsWith("data:")))
      .map(([key, entry]) => [key, compactLocalValue(entry)]),
  );
  return value;
}

export function localToolNames(state: GameState, playerText: string) {
  const text = normalize(playerText);
  const names = new Set([
    "request_player_roll", "scene_set", "advance_time", "memory_search", "memory_record",
    "timeline_entry_add", "character_adjust_resource", "character_receive_damage", "condition_set",
  ]);
  const add = (...group: string[]) => group.forEach((name) => names.add(name));
  const d = state.character.daggerheart;
  if (state.campaign.system === "Daggerheart") add("companion_offer_join");
  // Common actions remain available; specialized schemas are supplied when the scene needs them.
  if (/compr|vend|item|invent|pocao|pego|pegar|recolh|equip|arma|tesour|ouro|recompens|loot|consum|moeda/.test(text)) add("inventory_adjust");
  if (/missao|quest|tarefa|contrat|objetivo|aceit|entreg|recompens/.test(text)) add("quest_add", "quest_set_status");
  if (/clima|chuva|neblina|tempest|neve|vento|frio|calor/.test(text)) add("set_weather");
  if (/prazo|agenda|calend|amanha|encontro marcado|efeito tempor/.test(text)) add("calendar_event_add", "calendar_event_update", "calendar_event_remove");
  if (/descans|dorm|repous|acamp|rest |vigili/.test(text) || d?.restCycle?.active) add("character_long_rest", "character_rest_move_spend", "character_ability_use", "character_tracker_set", "character_ability_refresh");
  if (/habilid|magia|carta|inspir|encoraj|ataqu|conjur|poder|gast|ativ|uso|combate|dano|defend|proteg/.test(text)) add("character_tracker_set", "character_ability_use", "character_ability_refresh");
  if (d?.animalCompanion) add("animal_companion_adjust_stress");
  if (d?.transformation || /druida|forma de fera|transform|metamorf/.test(text)) add("character_transformation_set");
  if (d?.expansionTransformations?.length || /vampir|lobisom|fantasma|semideus|transform/.test(text)) add("character_expansion_transformation_set", "character_expansion_transformation_action");
  if (state.crafting?.pendingAttempt || /forj|fabric|craft|alquimi|encant|receita|artesan/.test(text)) add("craft_recipe_learn", "craft_request_roll", "craft_reject_attempt", "craft_award_xp");
  if (/marco|nivel|milestone|avanc/.test(text)) add("campaign_milestone_level_up");
  if (/revel|segredo|pista/.test(text)) add("timeline_entry_set_visibility");
  return names;
}

export function buildLocalTurnInput(state: GameState, playerText: string) {
  const recent = state.messages.slice(-4).map(({ role, text }) => ({ role, text: clip(text, 600) }));
  const keys = terms([playerText, state.campaign.scene, ...recent.map((entry) => entry.text)].join(" "));
  const d = state.character.daggerheart;
  const abilities = ownedCharacterAbilities(state);
  const detailed = relevant(abilities, keys, 3);
  const { restartSnapshot: _snapshot, ...campaign } = state.campaign;
  const { image: _image, daggerheart: _daggerheart, progression: _progression, ...character } = state.character;
  const crafting = ensureCraftingState(state.crafting);
  const packet = compactLocalValue({
    campaign: { ...campaign, adventureHook: clip(campaign.adventureHook, 800) },
    character: {
      ...character, appearance: clip(character.appearance, 350),
      daggerheart: d ? {
        class: d.class, subclass: d.subclass, ancestry: d.ancestry, community: d.community,
        traits: d.traits, experiences: d.experiences, history: clip(d.history, 1000), pronouns: d.pronouns,
        animalCompanion: d.animalCompanion, trackers: d.trackers, transformation: d.transformation,
        connections: d.connections, domainCards: d.domainCards,
      } : undefined,
    },
    abilities: abilities.map(({ id, name, sourceId }) => ({ id, name, sourceId })),
    relevantAbilityRules: detailed,
    expansionTransformations: d?.expansionTransformations?.length ? expansionContext(state) : undefined,
    restCycle: d ? restCycleFor(state) : undefined,
    sessionAbilityUses: d ? restAbilityAvailability(state) : undefined,
    inventory: relevant(state.inventory, keys, 12).map(({ id, name, qty, detail, sourceId }) => ({ id, name, qty, detail: clip(detail, 180), sourceId })),
    crafting: crafting.pendingAttempt || localToolNames(state, playerText).has("craft_recipe_learn") ? {
      progress: crafting.progress, pendingAttempt: crafting.pendingAttempt, recipes: relevant(crafting.recipes, keys, 3),
    } : undefined,
    activeQuests: relevant(state.quests.filter((quest) => quest.status === "active"), keys, 4),
    partyCompanions: partyCompanions(state).map(({ id, name }) => ({ id, name })),
    npcs: relevant(state.npcs, keys, 5).map((npc) => ({ ...npc, appearance: clip(npc.appearance, 200), secret: clip(npc.secret, 300) })),
    memories: relevant(state.memories, keys, 5).map((entry) => ({ kind: entry.kind, text: clip(entry.text, 380) })),
    timeline: state.timeline?.slice(-3).map((entry) => ({ title: entry.title, description: clip(entry.description, 220) })),
    time: { date: formatCampaignDateTime(state.time), campaignMinute: state.time.campaignMinute, weather: state.time.weather, events: state.time.events.slice(0, 3) },
    recentDialogue: recent,
    pendingRoll: state.pendingRoll ?? null,
    rollHistory: state.rollHistory?.slice(-2),
    pendingLevelUp: state.pendingLevelUp ?? null,
  });
  return [{ role: "user", content: "ESTADO ATUAL (recorte relevante; não invente dados omitidos):\n" +
    JSON.stringify(packet) + "\nAÇÃO DO JOGADOR:\n" + playerText }];
}

export function localGmInstructions(state: GameState, playerText: string) {
  const names = localToolNames(state, playerText);
  const specialistRules = gmInstructions(state.campaign.system).split("\n").filter((rule) => (
    (names.has("craft_recipe_learn") && /^(CRAFTING:|Se uma combinação|Se a combinação|Em receitas|Se a tentativa|Nunca invente fórmula|Não narre sucesso\/falha|Receitas-base|Quando um professor|Para treinamento)/.test(rule)) ||
    (names.has("character_long_rest") && /^(REGRA DO ORACLERPG|DESCANSO LONGO|USOS LIMITADOS|EFEITOS DO CICLO)/.test(rule)) ||
    (names.has("character_expansion_transformation_action") && /^(TRANSFORMAÇÕES DA EXPANSÃO|SEMI-DEUS|DADOS DAS TRANSFORMAÇÕES|DANO E MORTE DAS TRANSFORMAÇÕES|METAMORFO)/.test(rule)) ||
    (names.has("character_transformation_set") && rule.startsWith("FORMA DE FERA")) ||
    (names.has("character_tracker_set") && /^(TRACKERS|INSPIRAÇÃO DO BARDO)/.test(rule))
  ));
  return [
    "MESTRE LOCAL do OracleRPG. Sistema: " + state.campaign.system + ".",
    "Narre exclusivamente em português brasileiro, no papel do mestre: ambiente concreto, NPCs e consequências. Não dê instruções de atuação, não saia do papel e não responda pelo jogador. Use 2–4 parágrafos curtos, falas separadas por travessão. Termine com uma situação jogável.",
    "O estado e os resultados do motor são a verdade. Use as funções fornecidas antes de alterar recursos, objetos, missões, cena ou tempo. Nunca simule uma função só escrevendo seu nome. Não invente dados omitidos. Use memory_search para fatos anteriores; registre fatos importantes sem duplicar.",
    "Se precisar de um teste do jogador, chame request_player_roll com fórmula e CD; pare até o resultado. Nunca invente a rolagem ou narre seu desfecho antes dela. Se o resultado já está no contexto, use-o, sem pedir a mesma rolagem novamente. Use scene_set para novo local físico; advance_time só pelo tempo que realmente passou.",
    ...(state.campaign.system === "Daggerheart" ? [
      "Daggerheart: teste de Dualidade = 2d12 (Esperança/Medo) + traço, rollKind=duality, actionType=check/attack/reaction. Informe target quando souber. O motor interpreta resultados e modificadores. PV e Fadiga são MARCADOS; positivo em hp marca dano e negativo cura. Dano bruto use character_receive_damage. Não escolha movimento de morte pelo jogador. Não duplique recursos nem efeitos.",
      "Se um NPC quiser entrar de verdade no grupo, registre companion_offer_join e indique a aba Companheiros para o jogador confirmar. Não use para mera presença, ajuda temporária ou enquanto a decisão depender de uma rolagem.",
      "Respeite as habilidades, ancestralidade, comunidade e companheiro registrados; não invente poderes. Consulte a disponibilidade de usos e trackers, e só aplique efeitos de habilidades possuídas.",
    ] : []),
    ...specialistRules,
  ].join("\n");
}

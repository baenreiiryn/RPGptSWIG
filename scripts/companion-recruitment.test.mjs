import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const target = path.join(process.cwd(), specifier.slice(2));
      return nextResolve(pathToFileURL(/\.[a-z0-9]+$/i.test(target) ? target : target + ".ts").href, context);
    }
    if (specifier.startsWith(".") && !/\.[a-z0-9]+$/i.test(specifier)) {
      try { return nextResolve(specifier + ".ts", context); } catch {}
    }
    return nextResolve(specifier, context);
  },
});
const { initialState, createCampaignRestartSnapshot, restartCampaignFromSnapshot } = await import("../lib/game.ts");
const { executeGmTool } = await import("../lib/gm.ts");
const { runGmTurn } = await import("../lib/gmTurn.ts");
const { partyCompanions, resolveCompanionOffer, basicCompanionSheet } = await import("../lib/companions.ts");

const solo = () => ({ ...structuredClone(initialState), npcs: [], memories: [] });
const offerArgs = { name: "Líria", role: "Batedora", reason: "Quer viajar com o grupo", appearance: "Capa verde" };
const call = (name, args, id) => ({ type: "function_call", name, arguments: JSON.stringify(args), call_id: id });
const offer = (state, args = offerArgs) => executeGmTool(state, "companion_offer_join", JSON.stringify(args));

for (const model of ["gpt-mock", "local:gemma-4-e2b-it"]) {
  test(`solo recruit offers a real NPC and accepts a single sheet (${model})`, async () => {
    const state = solo();
    const calls = [];
    const turn = await runGmTurn(state, "Líria diz que quer seguir viagem com o grupo.", async (payload) => {
      calls.push(payload);
      assert.ok(payload.tools.some(tool => tool.name === "companion_offer_join"));
      if (calls.length === 1) return { output: [call("companion_offer_join", offerArgs, "npc-offer")] };
      assert.ok(payload.input.some(item => item.type === "function_call_output" && JSON.parse(item.output).status === "awaiting-player"));
      return { output_text: "Líria espera sua resposta." };
    }, { model });
    const npc = turn.state.npcs[0];
    assert.ok(npc.companionOffer);
    assert.equal(partyCompanions(turn.state).length, 0);
    const joined = resolveCompanionOffer(turn.state, npc.id, true);
    assert.equal(calls.length, 2); // accepting the offer didn't ask the model
    const [sheet] = partyCompanions(JSON.parse(JSON.stringify(joined)));
    assert.equal(sheet.id, npc.id);
    assert.equal(sheet.appearance, "Capa verde");
    assert.equal(sheet.companion.evasion, 10);
    assert.equal(sheet.companion.maxHp, 4);
    assert.equal(resolveCompanionOffer(joined, npc.id, true), joined);
    assert.equal(offer(joined, { ...offerArgs, name: "  LIRIA  " }).result.status, "already-joined");
  });
}

test("a present or friendly NPC does not become a companion, and decline leaves them known", async () => {
  const npc = { id: "nilo", name: "Nilo", role: "Guarda", relation: "friendly", location: "Ponte" };
  const state = { ...solo(), npcs: [npc] };
  const turn = await runGmTurn(state, "Nilo nos empresta uma lanterna.", async () => ({ output_text: "Ele acena e volta ao posto." }), { model: "local:gemma-4-e2b-it" });
  assert.deepEqual(partyCompanions(turn.state), []);
  assert.deepEqual(turn.state.npcs, [npc]);
  const pending = offer(state, { npcId: npc.id, reason: "Quer viajar com o grupo" }).state;
  assert.deepEqual(resolveCompanionOffer(pending, npc.id, false).npcs, [npc]);
});

test("known IDs preserve canonical identity and repeated requests do not duplicate the character", () => {
  const state = { ...solo(), npcs: [{ id: "official-liria", name: "Líria", role: "Batedora", relation: "neutral", location: "Ponte", secret: "GM-only" }] };
  assert.equal(offer(state, { ...offerArgs, npcId: "missing" }).result.ok, false);
  assert.equal(offer(state, { npcId: "official-liria", name: "Pessoa errada", reason: "Viajar" }).result.ok, false);
  const result = offer(state, { ...offerArgs, name: "LIRIA", npcId: "official-liria" });
  assert.equal(result.state.npcs.length, 1);
  assert.equal(result.result.npcId, "official-liria");
  assert.doesNotMatch(JSON.stringify(result.result), /GM-only/);
  assert.equal(offer(result.state, { ...offerArgs, name: "liria" }).result.status, "already-offered");
  const joined = resolveCompanionOffer(result.state, "official-liria", true);
  assert.equal(partyCompanions(joined)[0].secret, "GM-only");
});

test("the offer and acceptance wait for a player roll even if the model outputs the offer first", async () => {
  const state = solo();
  const turn = await runGmTurn(state, "Quero convencer a batedora a viajar comigo.", async () => ({ output: [
    call("companion_offer_join", offerArgs, "npc-offer"),
    call("request_player_roll", { label: "Convencer", reason: "Ela hesita", formula: "2d12", rollKind: "duality", target: 12 }, "roll")
  ] }), { model: "gpt-mock" });
  assert.ok(turn.state.pendingRoll);
  assert.deepEqual(turn.state.npcs, []);
  const pending = offer(state).state;
  const pendingRoll = { ...pending, pendingRoll: turn.state.pendingRoll };
  assert.equal(resolveCompanionOffer(pendingRoll, pending.npcs[0].id, true), pendingRoll);
});

test("old starting parties are displayed, animal state is independent, and later recruits can exceed three", () => {
  const old = { id: "old", name: "Zora", role: "Guia", relation: "friendly", location: "Ponte" };
  const ordinary = { ...old, id: "nilo", name: "Nilo" };
  const animal = { name: "Bruma", kind: "Loba" };
  let state = { ...solo(), npcs: [old, ordinary], memories: [
    { id: "start", kind: "fact", text: "Zora (Guia) acompanha o grupo e acabou de conhecer Lia." },
  ] };
  state.character.daggerheart = { ...state.character.daggerheart, animalCompanion: animal };
  assert.equal(offer(state, { ...offerArgs, name: "bruma" }).result.ok, false);
  const startSnapshot = createCampaignRestartSnapshot(state);
  state = { ...state, campaign: { ...state.campaign, restartSnapshot: startSnapshot } };
  assert.deepEqual(partyCompanions(state).map(npc => npc.id), ["old"]);
  for (const name of ["Líria", "Ugo", "Téo"]) {
    const pending = offer(state, { ...offerArgs, name }).state;
    const last = pending.npcs.at(-1);
    state = resolveCompanionOffer(pending, last.id, true);
  }
  assert.equal(partyCompanions(state).length, 4);
  assert.equal(state.character.daggerheart.animalCompanion, animal);
  assert.deepEqual(partyCompanions(restartCampaignFromSnapshot(state)).map(npc => npc.id), ["old"]);
  assert.equal(basicCompanionSheet(123, "Entrou").joinedAt, 123);
});

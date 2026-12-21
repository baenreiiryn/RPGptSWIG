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
const { initialState } = await import("../lib/game.ts");
const { responsePath, installedLocalModels } = await import("../lib/localAi.ts");
const { buildLocalTurnInput, localToolNames, compactLocalValue } = await import("../lib/localGm.ts");
const { runGmTurn } = await import("../lib/gmTurn.ts");
const { responseTools } = await import("../lib/gm.ts");

test("local and GPT routes remain independent and only installed local models are selectable", () => {
  assert.equal(responsePath("local:gemma-4-e2b-it"), "/local/responses");
  assert.equal(responsePath("gpt-account-model"), "/responses");
  assert.deepEqual(installedLocalModels(null), []);
  const a = { slug: "local:gemma-4-e2b-it", installed: true };
  assert.deepEqual(installedLocalModels({ supported: true, models: [a, { slug: "local:gemma-4-e4b-it", installed: false }] }), [a]);
});

test("local turn retains actual action and relevant memories without media or restart snapshots", () => {
  const state = structuredClone(initialState);
  state.character.image = "data:image/png;base64,THIS_MUST_NOT_BE_SENT";
  state.campaign.restartSnapshot = { image: "THIS_SNAPSHOT_MUST_NOT_BE_SENT" };
  state.memories = Array.from({ length: 25 }, (_, index) => ({ id: String(index), kind: "fact", text: "irrelevante " + index, createdAt: "2026-12-01" }));
  state.memories[0].text = "O medalhão lunar está com a guardiã.";
  const input = buildLocalTurnInput(state, "Pergunto à guardiã pelo medalhão lunar.")[0].content;
  assert.match(input, /medalhão lunar está com a guardiã/);
  assert.match(input, /Pergunto à guardiã pelo medalhão lunar/);
  assert.doesNotMatch(input, /THIS_MUST_NOT_BE_SENT|THIS_SNAPSHOT_MUST_NOT_BE_SENT/);
  assert.deepEqual(compactLocalValue({ image: "x", hp: 2, nested: { recovery: {}, test: 1 } }), { hp: 2, nested: { test: 1 } });
});

test("local tools keep core dice and scene tools and selectively include crafting/rest mechanics", () => {
  const state = structuredClone(initialState);
  const calm = localToolNames(state, "Eu olho pela janela.");
  const craft = localToolNames(state, "Quero forjar uma espada.");
  const rest = localToolNames(state, "Vamos descansar.");
  assert.ok(calm.has("request_player_roll") && calm.has("scene_set"));
  assert.equal(calm.has("craft_recipe_learn"), false);
  assert.ok(craft.has("craft_recipe_learn") && craft.has("craft_request_roll"));
  assert.ok(rest.has("character_long_rest"));
  assert.ok(calm.size < responseTools.length);
});

test("local game executes the same verified player-roll tool, with no GPT fallback", async () => {
  const state = structuredClone(initialState);
  const calls = [];
  const result = await runGmTurn(state, "Quero escalar a parede.", async (payload) => {
    calls.push(payload);
    return { output: [{
      type: "function_call", name: "request_player_roll", call_id: "local-1",
      arguments: JSON.stringify({ label: "Escalar", reason: "A parede é íngreme.", formula: "2d12", rollKind: "duality", target: 12, actionType: "check" }),
    }] };
  }, { model: "local:gemma-4-e2b-it" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, "local:gemma-4-e2b-it");
  assert.match(calls[0].instructions, /^MESTRE LOCAL/);
  assert.ok(result.state.pendingRoll);
  assert.equal(result.state.pendingRoll.label, "Escalar");
});

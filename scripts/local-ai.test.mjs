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

test("local campaign opening still requires scene_set before narrating", async () => {
  const state = structuredClone(initialState);
  const calls = [];
  const result = await runGmTurn(state, "ABERTURA AUTOMÁTICA DA CAMPANHA: abra a aventura.", async (payload) => {
    calls.push(payload);
    if (calls.length === 1) return { output: [{
      type: "function_call", name: "scene_set", call_id: "local-opening",
      arguments: JSON.stringify({ scene: "Ponte do Vale", reason: "Primeiro local visível." }),
    }] };
    return { output_text: "Um guarda espera na ponte." };
  }, { model: "local:gemma-4-e2b-it" });
  assert.deepEqual(calls[0].toolChoice, { type: "function", name: "scene_set" });
  assert.equal(calls[1].toolChoice, undefined);
  assert.ok(calls[1].input.some(item => item.type === "function_call_output" && item.call_id === "local-opening" && JSON.parse(item.output).ok));
  assert.equal(result.narration, "Um guarda espera na ponte.");
  assert.ok(!result.state.pendingRoll);
  assert.equal(result.state.campaign.scene, "Ponte do Vale");
});

test("local roll repair still creates a player roll instead of auto-resolving it", async () => {
  const state = structuredClone(initialState);
  const calls = [];
  const result = await runGmTurn(state, "Quero escalar a parede.", async (payload) => {
    calls.push(payload);
    if (calls.length === 1) return { output_text: "Role 2d12 para escalar." };
    return { output: [{
      type: "function_call", name: "request_player_roll", call_id: "local-repair",
      arguments: JSON.stringify({ label: "Escalar", reason: "A parede é íngreme.", formula: "2d12", rollKind: "duality", target: 12, actionType: "check" }),
    }] };
  }, { model: "local:gemma-4-e2b-it" });
  assert.deepEqual(calls[1].toolChoice, { type: "function", name: "request_player_roll" });
  assert.deepEqual(calls[1].tools.map(tool => tool.name), ["request_player_roll"]);
  assert.equal(calls.length, 2);
  assert.equal(result.state.pendingRoll?.label, "Escalar");
});

test("local opening retries invalid scene arguments without publishing rejected narration", async () => {
  const state = structuredClone(initialState);
  const calls = [];
  const result = await runGmTurn(state, "ABERTURA AUTOMÁTICA DA CAMPANHA: abra a aventura.", async (payload) => {
    calls.push(payload);
    if (calls.length <= 2) return {
      output_text: calls.length === 1 ? "Esta abertura não deve ser publicada." : "",
      output: [{
        type: "function_call", name: "scene_set", call_id: "scene-" + calls.length,
        arguments: calls.length === 1 ? "{}" : JSON.stringify({ scene: "Ponte do Vale", reason: "Primeira cena." }),
      }],
    };
    return { output_text: "O guarda espera na ponte." };
  }, { model: "local:gemma-4-e2b-it" });
  assert.equal(calls.length, 3);
  assert.equal(calls[1].toolChoice.name, "scene_set");
  assert.equal(calls[2].toolChoice, undefined);
  assert.equal(result.state.campaign.scene, "Ponte do Vale");
  assert.equal(result.narration, "O guarda espera na ponte.");
});

test("local required turn does not accept plain text as a valid starting scene", async () => {
  const state = structuredClone(initialState);
  await assert.rejects(
    runGmTurn(state, "ABERTURA AUTOMÁTICA DA CAMPANHA: abra a aventura.", async () => ({ output_text: "Não registrei a cena." }), { model: "local:gemma-4-e2b-it" }),
    /ação obrigatória/,
  );
});

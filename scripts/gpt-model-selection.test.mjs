import assert from "node:assert/strict";
import test from "node:test";
import { availableModel, normalizeBridgeModels, modelDisplayName } from "../lib/gptModelSelection.ts";

const models = [
  { slug: "provider-large", displayName: "Large" },
  { slug: "provider-light", displayName: "Light" },
];

test("there is no automatic model choice, even when only one model is offered", () => {
  assert.equal(availableModel(models, ""), "");
  assert.equal(availableModel([models[0]], ""), "");
  assert.equal(availableModel([], ""), "");
});

test("a saved exact choice survives reordered lists and reconnects", () => {
  assert.equal(availableModel(models, "provider-light"), "provider-light");
  assert.equal(availableModel([...models].reverse(), "provider-light"), "provider-light");
  assert.equal(availableModel([], "provider-light"), "");
  assert.equal(availableModel(models, "provider-light"), "provider-light");
});

test("removed or unknown models never fall back to another model", () => {
  assert.equal(availableModel([models[0]], "provider-light"), "");
  assert.equal(availableModel(models, "unavailable"), "");
});

test("the model list uses only unique valid slugs advertised by the provider", () => {
  assert.deepEqual(normalizeBridgeModels([
    ...models, null, { slug: "  " }, { slug: 4 }, { slug: "provider-light", displayName: "duplicate" }, { slug: "third" },
  ]), [...models, { slug: "third", displayName: "third" }]);
  assert.deepEqual(normalizeBridgeModels(null), []);
  assert.equal(modelDisplayName(models, "provider-light"), "Light");
  assert.equal(modelDisplayName(models, "unknown"), "");
});

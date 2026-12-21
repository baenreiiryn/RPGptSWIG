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
const { generateStartingCompanions, startingCompanionOptions, startingPartyForSave, startingPartyReady } =
  await import("../lib/characterCreation/startingParty.ts");
const { initialState } = await import("../lib/game.ts");
const { buildCampaignOpeningPrompt } = await import("../lib/gm.ts");
const fixtures = [
  { name: "Guarda", role: "Guia", appearance: "Capa verde" },
  { name: "Curandeira", role: "Médica" },
  { name: "Navegante", role: "Piloto" },
  { name: "Bardo", role: "Músico" },
];

test("starting alone performs no generation and drops any stale companions", async () => {
  assert.deepEqual(startingCompanionOptions, [0, 1, 2, 3]);
  let requests = 0;
  const party = await generateStartingCompanions(0, async () => {
    requests++;
    throw new Error("must not call AI");
  }, () => { throw new Error("must not allocate an ID"); });
  assert.deepEqual(party, []);
  assert.equal(requests, 0);
  assert.ok(startingPartyReady(0, fixtures));
  assert.deepEqual(startingPartyForSave(0, fixtures), []);
});

test("asking for 1, 2 or 3 keeps only the selected count and forwards it to the active provider", async () => {
  for (const expected of [1, 2, 3]) {
    let next = 1;
    const requests = [];
    const party = await generateStartingCompanions(expected, async count => {
      requests.push(count);
      return JSON.stringify({ companions: [fixtures[0], { ...fixtures[0], name: " GUARDA " }, ...fixtures.slice(1)] });
    }, () => "npc-" + next++);
    assert.deepEqual(requests, [expected]);
    assert.deepEqual(party.map(x => x.name), fixtures.slice(0, expected).map(x => x.name));
    assert.equal(new Set(party.map(x => x.id)).size, expected);
    assert.deepEqual(startingPartyForSave(expected, party), party);
  }
});

test("incomplete or invalid output cannot silently create an undersized party", async () => {
  await assert.rejects(generateStartingCompanions(2, async () => JSON.stringify([fixtures[0], { role: "?" }]), () => "npc"), /quantidade escolhida/);
  assert.equal(startingPartyReady(2, [fixtures[0]]), false);
  assert.throws(() => startingPartyForSave(2, [fixtures[0]]), /selecione Sozinho/);
});

test("solo opening may retain an animal but prohibits invented starting party members", () => {
  const original = structuredClone(initialState);
  const prompt = buildCampaignOpeningPrompt({ ...original, npcs: [] }, "creation");
  assert.match(prompt, /começa sem companheiros de grupo/);
  assert.match(prompt, /companheiro animal registrado na ficha/);
  const petIndependent = buildCampaignOpeningPrompt({ ...original, npcs: [{ id: "zora", name: "Zora", companion: { reason: "Inicial" } }] }, "creation");
  assert.match(petIndependent, /Companheiros inicialmente disponíveis no contexto: Zora/);
  assert.doesNotMatch(petIndependent, /começa sem companheiros de grupo/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildDaggerheartHistoryPrompt, startingAnimalCompanion } from "../lib/characterCreation/history.ts";

const animalDraft = {
  isRanger: true,
  name: "Ayla",
  kind: " Roc jovem ",
  image: "data:image/webp;base64,private-reference",
  appearance: " Plumagem azul e dourada, asas salpicadas e olhos cinzentos. ",
  damageType: "magic",
  experiences: ["Vigília das alturas", "Caçadora veloz"],
};
const choice = (name) => ({ name, description: "Descrição do compêndio" });
const characterDraft = {
  name: "Lyria",
  pronouns: "ela/dela",
  appearance: "Cabelos prateados, chifres curtos e asas translúcidas.",
  tone: "Fantasia heroica",
  level: 1,
  classEntry: choice("Patrulheiro"),
  subclassEntry: choice("Treinador"),
  ancestry: [choice("Infernis"), choice("Fada")],
  community: choice("Selvagem"),
  classFeatures: ["Foco do Patrulheiro"],
  subclassFeatures: ["Companheiro Animal"],
  ancestryFeatures: ["Asas", "Chifres"],
  communityFeatures: ["Sobrevivência"],
  traits: ["Agilidade: 2"],
  experiences: ["Caçadora das ruínas"],
  domainCards: ["Instinto de sobrevivência"],
  equipment: ["Arco longo", "Manto"],
  animalCompanion: startingAnimalCompanion(animalDraft),
  isBeastbound: true,
  connections: [
    { name: "Nilo", connection: "Cresceram juntos" },
    { name: "Estranho", connection: " " },
  ],
};

test("history request contains the same current animal type, name, appearance and experiences saved by the wizard", () => {
  const request = buildDaggerheartHistoryPrompt(characterDraft);
  const payload = JSON.parse(request.content);
  const saved = characterDraft.animalCompanion;
  assert.equal(payload.companheiroAnimal.nome, saved.name);
  assert.equal(payload.companheiroAnimal.tipo, saved.kind);
  assert.equal(payload.companheiroAnimal.descriçãoVisual, saved.appearance);
  assert.deepEqual(payload.companheiroAnimal.experiências, saved.experiences.map(e => e.name));
  assert.equal(payload.companheiroAnimal.tipoDeDano, "mágico");
  assert.match(request.instructions, /ele deve fazer parte da história/);
  assert.match(request.instructions, /Preserve a espécie e a aparência/);
  assert.doesNotMatch(request.content, /base64|private-reference/);
});

test("regeneration uses changed final-step values without the previous animal or appearance", () => {
  const first = buildDaggerheartHistoryPrompt(characterDraft);
  const changedCompanion = startingAnimalCompanion({
    ...animalDraft,
    name: "Bruma",
    kind: "Loba lunar",
    appearance: "Pelo negro e uma marca branca na testa.",
    image: "",
  });
  const next = buildDaggerheartHistoryPrompt({
    ...characterDraft,
    appearance: "Cabelos negros",
    animalCompanion: changedCompanion,
    connections: [{ name: "Nilo", connection: "Rivais de infância" }],
  });
  assert.notEqual(first.content, next.content);
  const payload = JSON.parse(next.content);
  assert.equal(payload.companheiroAnimal.nome, "Bruma");
  assert.equal(payload.companheiroAnimal.tipo, "Loba lunar");
  assert.equal(payload.companheiroAnimal.descriçãoVisual, "Pelo negro e uma marca branca na testa.");
  assert.equal(payload.personagem.aparência, "Cabelos negros");
  assert.equal(payload.vínculosPrévios[0].vínculo, "Rivais de infância");
  assert.doesNotMatch(next.content, /Ayla|Roc jovem|Plumagem azul|Cresceram juntos|Cabelos prateados/);
});

test("manual descriptions work without a portrait; blank or hidden animal drafts do not invent companions", () => {
  const manual = startingAnimalCompanion({ ...animalDraft, image: "", name: "", kind: "" });
  assert.equal(manual.appearance, animalDraft.appearance.trim());
  const prompt = JSON.parse(buildDaggerheartHistoryPrompt({ ...characterDraft, animalCompanion: manual }).content);
  assert.equal(prompt.companheiroAnimal.nome, undefined);
  assert.equal(prompt.companheiroAnimal.tipo, undefined);
  assert.equal(startingAnimalCompanion({ ...animalDraft, isRanger: false }), undefined);
  assert.equal(startingAnimalCompanion({ ...animalDraft, name: "", kind: "", image: "", appearance: "" }), undefined);
  const empty = JSON.parse(buildDaggerheartHistoryPrompt({ ...characterDraft, animalCompanion: undefined }).content);
  assert.equal(empty.companheiroAnimal, undefined);
});

test("optional narrative pets do not acquire Beastbound mechanics, and only explicit group connections are passed", () => {
  const payload = JSON.parse(buildDaggerheartHistoryPrompt({ ...characterDraft, isBeastbound: false }).content);
  assert.equal(payload.companheiroAnimal.tipo, "Roc jovem");
  assert.match(payload.companheiroAnimal.vínculo, /narrativo/);
  assert.equal(payload.companheiroAnimal.experiências, undefined);
  assert.equal(payload.companheiroAnimal.tipoDeDano, undefined);
  assert.deepEqual(payload.vínculosPrévios, [{ nome: "Nilo", vínculo: "Cresceram juntos" }]);
  assert.deepEqual(payload.cartasDeDomínio, characterDraft.domainCards);
  assert.deepEqual(payload.equipamento, characterDraft.equipment);
});

test("the character wizard builds the outgoing history from its live controls and saves the same companion draft", () => {
  const source = readFileSync(new URL("../components/NewCampaignWizard.tsx", import.meta.url), "utf8");
  assert.match(source, /kind: animalKind,[\s\S]*appearance: animalAppearance/);
  assert.equal((source.match(/animalCompanion: animalCompanionResult\(\)/g) || []).length, 2);
  assert.match(source, /const prompt = currentHistoryPrompt\(\)/);
  assert.match(source, /content: prompt\.content/);
  assert.match(source, /setLastGeneratedHistoryContext\(prompt\.content\)/);
  assert.ok(source.indexOf('aria-label="Descrição visual do companheiro animal"') < source.indexOf('aria-label="História do personagem"'));
});

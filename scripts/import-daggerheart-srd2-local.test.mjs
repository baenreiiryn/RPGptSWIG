import fs from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";

test("bundled SRD 2.0 import preserves IDs, relationships, metadata and artwork", () => {
  const result = spawnSync(process.execPath, ["scripts/import-daggerheart-compendium.mjs"], {encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);
  const overlay=JSON.parse(fs.readFileSync("lib/compendium/daggerheart-srd2.pt-BR.json","utf8"));
  const data=JSON.parse(fs.readFileSync("lib/compendium/daggerheart.generated.json","utf8"));
  const ids=new Map(data.entries.map(e=>[e.id,e]));
  assert.equal(ids.size,data.entries.length);
  assert.equal(overlay.entries.length,531);
  assert.ok(data.entries.length>=1131+overlay.entries.filter(row=>!row.replace).length);
  for(const {entry,replace} of overlay.entries){
    if(replace) assert.equal(entry.id,replace);
    const loaded=ids.get(entry.id);
    assert.equal(loaded.sourceId,entry.sourceId);
    assert.equal(loaded.name,entry.name);
    assert.ok(loaded.description || loaded.equipmentDetail,entry.id);
    assert.ok(!loaded.description.includes("@Lookup["),entry.id + " contains unresolved Foundry macro");
    if(loaded.category==="equipment"){
      assert.ok(["common","uncommon","rare","very-rare"].includes(loaded.rarity),entry.id);
      if(loaded.type==="weapon") assert.ok(loaded.equipmentTier && loaded.weaponSlot && loaded.hands && loaded.equipmentDetail,entry.id);
      if(loaded.type==="armor") assert.ok(loaded.equipmentTier && loaded.equipmentDetail,entry.id);
    }
    assert.ok(loaded.art,entry.id+" is missing its art");
    assert.ok(fs.existsSync("public"+decodeURIComponent(loaded.art)),loaded.art);
  }
  if(data.entries.some(e=>e.type==="environment")) assert.ok(data.categories.some(e=>e.id==="environments"));
  for(const e of data.entries.filter(e=>["ancestry","community","subclass","transformation"].includes(e.type))){
    const kids=data.entries.filter(f=>f.type===e.type+"Feature"&&f.parent===e.sourceId);
    assert.ok(kids.length,e.name);
    if(e.type==="ancestry" || e.type==="transformation")assert.equal(kids.length,2,e.name);
    if(e.type==="subclass")for(const tier of ["foundation","specialization","mastery"])assert.ok(kids.some(k=>k.tier===tier),e.name);
  }
});

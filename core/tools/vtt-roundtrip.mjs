// vtt-roundtrip.mjs — Phase 4 verification harness for core/js/vtt-data.js.
// Round-trips party + villains through Foundry (dnd5e actor list and single
// actor) and Roll20 (export payload and single character) shapes, checking
// field survival, pc/npc split, and merge-stability of ids on re-import
// (the same upsert key js/app.js importPartyRoster uses: characterId || id).
//
// Run: node core/tools/vtt-roundtrip.mjs   (exit 0 = all checks pass)

import '../js/vtt-data.js'; // IIFE attaches globalThis.VTT (no window in Node)

const VTT = globalThis.VTT;

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

const party = [{
  id: 'pc-1', characterId: 'pc-1', name: 'Thorn', player: 'Alice', type: 'pc',
  level: 5, str: 16, dex: 14, con: 15, int: 10, wis: 12, cha: 8,
  hp: 38, hpMax: 44, tempHp: 0, ac: 18, speed: '30 ft.',
  classes: [{ name: 'Fighter', level: 5, subclass: 'Battle Master' }],
  class: 'Fighter', subclass: 'Battle Master',
  feats: ['Alert', 'Great Weapon Master'],
  resistances: 'poison', immunities: '', vulnerabilities: '',
  conditions: [], spellSlots: {}
}];
const villains = [{
  id: 'npc-1', characterId: 'npc-1', name: 'Vizier Sunscarred', player: 'NPC', type: 'npc',
  level: 14, str: 18, dex: 16, con: 17, int: 13, wis: 15, cha: 16,
  hp: 210, hpMax: 210, tempHp: 0, ac: 20, speed: '30 ft.',
  classes: [{ name: 'Wizard', level: 14, subclass: '' }],
  class: 'Wizard', subclass: '',
  feats: ['Alert'],
  resistances: 'fire, cold', immunities: 'poison', vulnerabilities: '',
  conditions: ['blinded'], spellSlots: {}
}];

// ---- Foundry round-trip ----
const actors = VTT.buildFoundryExport(party, villains);
ok('foundry: export is non-empty array', Array.isArray(actors) && actors.length === 2);
ok('foundry: isFoundryList detects export', VTT.isFoundryList(actors));
const fv = VTT.normalizeFoundryList(actors);
ok('foundry: split pc/npc', fv.party.length === 1 && fv.villains.length === 1);
const thorn = fv.party[0], viz = fv.villains[0];
ok('foundry: names', thorn.name === 'Thorn' && viz.name === 'Vizier Sunscarred');
ok('foundry: types', thorn.type === 'pc' && viz.type === 'npc');
ok('foundry: Thorn ac/hp', thorn.ac === 18 && thorn.hp === 38 && thorn.hpMax === 44);
ok('foundry: Vizier ac/hp', viz.ac === 20 && viz.hp === 210 && viz.hpMax === 210);
ok('foundry: abilities', thorn.str === 16 && viz.wis === 15);
ok('foundry: speed', thorn.speed === '30 ft.');
ok('foundry: class+subclass', thorn.class === 'Fighter' && thorn.subclass === 'Battle Master');
ok('foundry: feats', thorn.feats.includes('Alert') && thorn.feats.includes('Great Weapon Master'));
ok('foundry: resistances', thorn.resistances === 'poison' && viz.resistances === 'fire, cold');
ok('foundry: immunities', viz.immunities === 'poison');
ok('foundry: level', thorn.level === 5 && viz.level === 14);

// stable ids => re-import merges instead of duplicating (app.js merge logic)
ok('foundry: normalized id stable (pc)', thorn.id === 'pc-1');
ok('foundry: normalized id stable (npc)', viz.id === 'npc-1');
// simulate importPartyRoster merge mode (upsert by characterId || id)
function mergeSim(existing, incoming) {
  const byId = list => { const m = new Map(); (list || []).forEach(ch => { const id = ch.characterId || ch.id; if (id) m.set(id, ch); }); return m; };
  const m = byId(existing);
  incoming.forEach(ch => { const id = ch.characterId || ch.id || 'uid-' + Math.random().toString(36).slice(2, 8); m.set(id, { ...ch, id, characterId: id }); });
  return Array.from(m.values());
}
const afterFirst = mergeSim([], fv.party.concat(fv.villains));
const again = VTT.normalizeFoundryList(VTT.buildFoundryExport(party, villains));
const afterSecond = mergeSim(afterFirst, again.party.concat(again.villains));
ok('foundry: re-import merges, no duplicates', afterSecond.length === 2);

// single-actor path
const single = actors[1];
ok('foundry: isFoundryActor single npc', VTT.isFoundryActor(single));
const sv = VTT.normalizeFoundry(single);
ok('foundry: single npc -> villains', sv.party.length === 0 && sv.villains.length === 1 && sv.villains[0].name === 'Vizier Sunscarred');

// ---- Roll20 round-trip ----
const payload = VTT.buildRoll20Export(party, villains, 'Test Campaign');
ok('roll20: payload detected', VTT.isRoll20(payload));
ok('roll20: each character detected', payload.characters.every(c => VTT.isRoll20(c)));
const rv = VTT.normalizeRoll20(payload);
ok('roll20: split pc/npc', rv.party.length === 1 && rv.villains.length === 1);
const rThorn = rv.party[0], rViz = rv.villains[0];
ok('roll20: names', rThorn.name === 'Thorn' && rViz.name === 'Vizier Sunscarred');
ok('roll20: ac/abilities', rThorn.ac === 18 && rThorn.str === 16 && rViz.wis === 15);
ok('roll20: hp current', rThorn.hp === 38 && rViz.hp === 210);
ok('roll20: hpMax preserved', rThorn.hpMax === 44 && rViz.hpMax === 210);
ok('roll20: feats', rThorn.feats.includes('Alert') && rViz.feats.includes('Alert'));
ok('roll20: npc hint explicit', rViz.type === 'npc' && rThorn.type === 'pc');
ok('roll20: id stable (pc)', rThorn.id === 'pc-1');
ok('roll20: id stable (npc)', rViz.id === 'npc-1');
const rAfter = mergeSim(mergeSim([], rv.party.concat(rv.villains)), rv.party.concat(rv.villains));
ok('roll20: re-import merges, no duplicates', rAfter.length === 2);

// foreign-shape detection must not misfire
ok('detect: plain object not foundry/roll20', !VTT.isFoundryActor({ foo: 1 }) && !VTT.isRoll20({ foo: 1 }));
ok('detect: DSC roster passthrough not VTT', !VTT.isFoundryList([{ name: 'x' }]) && !VTT.isRoll20({ format: 'DSC-roster-v1' }));

console.log('\n' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
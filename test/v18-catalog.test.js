// v1.8 — data-driven character & skin system (design brief): operators.json schema, tiers,
// unlock rules, placeholders, review gating, and the Immortal model budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { loadGameData, loadLegacyGameData, CATALOG_JSON, PROGRESSION_JSON } from '../test-support/catalog-helper.js';
import {
  getCatalog, getItem, sortedOperators, sortedSkins, lookOf, unlockRule, isUnlocked, unlockHint, crateItems, freeItems,
  normalizeCatalog, setCatalog, migrateId, isVisible, STATUS,
} from '../src/characters/CharacterCatalog.js';
import { RARITY_ORDER, RARITY_RANK, normalizeRarity } from '../src/progression/Rarity.js';
import { OPERATOR_SKINS } from '../src/characters/OperatorSkins.js';
import { WEAPON_SKINS } from '../src/progression/Loadout.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);
const exists = (p) => fs.existsSync(pub(p));

test('operators.json follows the brief schema', () => {
  const raw = CATALOG_JSON();
  const ids = new Set();
  let defaults = 0;
  for (const op of raw.operators) {
    assert.match(op.id, /^[a-z][a-z0-9_]{1,30}$/, op.id);
    assert.ok(op.name_fa && /[\u0600-\u06FF]/.test(op.name_fa), `${op.id}: Persian name`);
    assert.ok(RARITY_ORDER.includes(op.rarity), `${op.id}: tier`);
    assert.ok(['default', 'crate', 'tbd'].includes(op.unlock), `${op.id}: unlock`);
    assert.ok(op.model.endsWith('/model.glb') && op.model.includes(`characters/${op.id}/`), `${op.id}: assets/characters/<id>/model.glb`);
    assert.ok(op.status === undefined || Object.values(STATUS).includes(op.status), `${op.id}: status (omitted = ready)`);
    if (op.unlock === 'default') defaults++;
    assert.ok(!ids.has(op.id)); ids.add(op.id);
    for (const s of op.skins) {
      assert.ok(!ids.has(s.id), `unique ${s.id}`); ids.add(s.id);
      assert.ok(s.name_fa && RARITY_ORDER.includes(s.rarity) && ['default', 'crate', 'tbd'].includes(s.unlock), s.id);
      assert.ok(['texture', 'model'].includes(s.type), s.id);
      if (s.type === 'texture') assert.match(s.textures?.map || '', new RegExp(`skins/${s.id}/basecolor\\.(jpg|png|webp)$`), `${s.id}: textures.map`);
      else assert.match(s.model || '', new RegExp(`skins/${s.id}/model\\.glb$`), `${s.id}: own GLB`);
    }
  }
  assert.equal(defaults, 1, 'exactly one free starting operator');
  // no collision with weapon skins (one wallet) or the procedural look ids
  for (const id of ids) { assert.ok(!WEAPON_SKINS.some(w => w.id === id)); assert.ok(!id.startsWith('op-')); }
});

test('brief content: basic soldier (common, default), 5 rare environment skins, epic crate operators, mythic Immortal', () => {
  loadGameData({ review: true });
  const soldier = getItem('soldier');
  assert.equal(soldier.rarity, 'common'); assert.equal(soldier.unlock, 'default');
  const env = sortedSkins('soldier');
  assert.deepEqual(env.map(s => s.id).sort(), ['soldier_alborz', 'soldier_desert', 'soldier_hyrcanian', 'soldier_night', 'soldier_urban']);
  for (const s of env) { assert.equal(s.rarity, 'rare'); assert.equal(s.type, 'texture'); }
  assert.deepEqual(env.map(s => s.name).sort(), ['البرز', 'تکاور صحرا', 'شب‌رو', 'شهری', 'هیرکانی'].sort());
  const crateOps = getCatalog().operators.filter(o => o.unlock === 'crate');
  assert.ok(crateOps.length >= 2 && crateOps.every(o => o.rarity === 'epic'));
  for (const o of crateOps) for (const s of o.skins.filter(k => k.type === 'model')) assert.equal(s.rarity, 'legendary', `${s.id}: themed skin = legendary`);
  const imm = getItem('immortal');
  assert.equal(imm.rarity, 'mythic'); assert.equal(imm.unlock, 'tbd'); assert.equal(imm.kind, 'operator');
  // highest tier first
  const order = sortedOperators().map(o => RARITY_RANK[o.rarity]);
  assert.deepEqual(order, [...order].sort((a, b) => b - a));
  assert.equal(sortedOperators()[0].id, 'immortal');
  loadGameData();
});

test('placeholders: every pending item shows a stand-in that really exists; ready items ship their files', () => {
  loadGameData();
  for (const it of getCatalog().items) {
    const look = lookOf(it.id);
    if (it.status === 'pending') {
      assert.ok(look && !look.real, `${it.id}: placeholder`);
      assert.ok(OPERATOR_SKINS.some(s => s.id === look.look), `${it.id}: procedural look ${look.look}`);
      if (look.body) assert.ok(exists(look.body), `${it.id}: ${look.body}`);
    }
    if (it.status === 'ready') {
      const files = [it.model, it.textures?.map].filter(Boolean);
      for (const f of files) assert.ok(exists(f), `${it.id}: ${f} missing`);
    }
    if (it.icon) assert.ok(exists(it.icon), `${it.id}: icon`);
  }
});

test('review items (Immortal) stay hidden until the owner approves: only ?review shows them', () => {
  loadLegacyGameData();
  const imm = getItem('immortal');
  assert.equal(imm.status, 'review');
  assert.ok(!isVisible(imm));
  assert.ok(!sortedOperators().some(o => o.id === 'immortal'));
  assert.ok(!crateItems(PROGRESSION_JSON().unlocks).includes(imm));
  assert.ok(!isUnlocked(imm, { owned: () => true, level: 99 }), 'never usable while in review');
  loadLegacyGameData({ review: true });
  assert.ok(isVisible(getItem('immortal')));
  const look = lookOf('immortal');
  assert.ok(look.real && look.body === 'assets/characters/immortal/model.glb' && exists(look.body));
  loadLegacyGameData();
});

test('Immortal model: within the character budget, skinned for the game skeleton, feet on the ground, ~1.8 m', async () => {
  const gltf = await loadWithoutImages(pub('assets/characters/immortal/model.glb'));
  let tris = 0, skinned = 0; const box = new THREE.Box3();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    // like the other operator bodies: skin attributes in game-skeleton bone order, bound at runtime (attachOperatorBody)
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    if (si && sw) { skinned++; for (let i = 0; i < sw.count; i += 97) assert.ok(Math.abs(sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i) - 1) < 1e-3); }
    o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  assert.ok(tris <= 15000, `${tris} tris`);
  assert.ok(skinned >= 1);
  assert.ok(fs.statSync(pub('assets/characters/immortal/model.glb')).size < 1.5e6, 'small download');
  const h = box.max.y - box.min.y;
  assert.ok(h > 1.6 && h < 2.1, `height ${h}`);
  assert.ok(Math.abs(box.min.y) < .08, `feet at y=0 (${box.min.y})`);
});

test('unlock rules come from progression.json: id rule beats tag, levels unlock soldier skins, owned stays owned', () => {
  loadLegacyGameData();
  const rules = PROGRESSION_JSON().unlocks; rules.immortal = { type: 'locked' }; rules.kaveh = { type: 'locked' };
  const desert = getItem('soldier_desert');
  assert.equal(unlockRule(desert, rules).type, 'level');
  assert.ok(!isUnlocked(desert, { owned: new Set(), level: 1, rules }));
  assert.ok(isUnlocked(desert, { owned: new Set(), level: unlockRule(desert, rules).level, rules }));
  assert.match(unlockHint(desert, rules), /سطح/);
  assert.equal(unlockRule(getItem('commando'), rules).type, 'crate');
  assert.ok(!isUnlocked(getItem('commando'), { owned: new Set(), level: 99, rules }));
  assert.ok(isUnlocked(getItem('commando'), { owned: new Set(['commando']), rules }));
  assert.ok(isUnlocked(getItem('soldier'), { owned: new Set(), rules }));
  assert.deepEqual(freeItems(rules).map(i => i.id), ['soldier']);
  // tbd with no rule = locked ("به‌زودی"), and a new rule in the config changes it without code
  const tbd = { id: 'x_tbd', unlock: 'tbd', status: 'ready', rarity: 'rare' };
  assert.equal(unlockRule(tbd, {}).type, 'locked');
  assert.equal(unlockRule(tbd, { tbd: { type: 'level', level: 2 } }).type, 'level');
});

test('catalogue loader is defensive: legacy tiers map to the 5 tiers, junk is dropped, v1.7 ids migrate', () => {
  assert.equal(normalizeRarity('uncommon'), 'rare');
  assert.equal(normalizeRarity('weird'), 'common');
  const c = normalizeCatalog({ operators: [
    { id: 'ok_op', name_fa: 'الف', rarity: 'uncommon', unlock: 'crate', model: 'assets/characters/ok_op/model.glb', status: 'ready', skins: [null, { id: 'BAD' }, { id: 'ok_skin', name_fa: 'ب', rarity: 'epic', type: 'texture', textures: { map: 'skins/ok_skin/basecolor.jpg' }, unlock: 'tbd' }] },
    { id: 'ok_op', name_fa: 'dup' }, null, 'junk'] });
  assert.equal(c.operators.length, 1);
  assert.equal(c.operators[0].rarity, 'rare');
  assert.deepEqual(c.operators[0].skins.map(s => s.id), ['ok_skin']);
  assert.equal(c.operators[0].skins[0].textures.map, 'assets/characters/ok_op/skins/ok_skin/basecolor.jpg');
  assert.doesNotThrow(() => normalizeCatalog(null));
  loadGameData();
  for (const [old, now] of [['op-ranger', 'soldier'], ['op-desert', 'soldier_desert'], ['op-commando', 'commando'], ['op-jungle', 'ranger'], ['op-nebula', 'raider_nebula']]) assert.equal(migrateId(old), now);
  assert.equal(migrateId('op-unknown'), null);
  setCatalog(CATALOG_JSON()); // restore
});

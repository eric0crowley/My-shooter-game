// v1.1 — characters & operator skins: catalogue, persistence, bots, crates,
// shader uniforms, procedural gear on the real UAL soldier, blood / gore setting.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  OPERATOR_SKINS, OPERATOR_KEY, DEFAULT_OPERATOR, TEAM_COLORS, getOperatorSkin, loadOperator, saveOperator,
  botOperatorSkin, skinUniformValues, operatorMaterial, applyOperatorSkin, armTint, bindBonePositions, buildGear,
} from '../src/characters/OperatorSkins.js';
import { optimizeCharacter, OPERATOR_PARTS } from '../src/characters/CharacterOptimizer.js';
import { CRATES, Wallet, getCrate, poolOf, crateOdds, rollSkin, allCosmetics, setProgression } from '../src/progression/Crates.js';
import { getCatalog, getItem, setCatalog } from '../src/characters/CharacterCatalog.js';
import { loadLegacyGameData as loadGameData, CATALOG_JSON } from '../test-support/catalog-helper.js';
import { WEAPON_SKINS } from '../src/progression/Loadout.js';
import { BODY_PERK } from '../src/ui/OperatorMenu.js';
import { attachOperatorBody, detachOperatorBody } from '../src/characters/OperatorModels.js';
import { SKIN_SWATCH } from '../src/ui/MainMenu.js';
import { normalizeSettings } from '../src/core/Settings.js';
import { ShotEffects } from '../src/player/ShotEffects.js';
import { SOLDIER_CLIPS } from '../src/characters/RiggedCharacters.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const RARITIES = ['common', 'rare', 'epic', 'legendary', 'mythic'];

test('placeholder look library: 15 procedural looks + 2 body models covering every tier', () => {
  // the procedural looks are temporary stand-ins behind catalogue items until the design team's models arrive
  assert.equal(OPERATOR_SKINS.filter(s => !s.body).length, 15);
  assert.equal(OPERATOR_SKINS.filter(s => s.body).length, 2);
  assert.equal(new Set(OPERATOR_SKINS.map(s => s.id)).size, OPERATOR_SKINS.length);
  assert.ok(OPERATOR_SKINS.every(s => s.id.startsWith('op-') && s.name && RARITIES.includes(s.rarity)));
  for (const r of RARITIES) assert.ok(OPERATOR_SKINS.some(s => s.rarity === r), `missing tier ${r}`);
  assert.ok(!OPERATOR_SKINS.some(s => WEAPON_SKINS.some(w => w.id === s.id)));
  for (const s of OPERATOR_SKINS) {
    const rank = RARITIES.indexOf(s.rarity);
    if (rank >= 2) assert.ok(s.gear?.length || s.body, `${s.id}: epic+ wears an outfit (procedural gear or a full body model)`); else assert.ok(!s.gear?.length, `${s.id}: low tiers are colour/camo only`);
    if (rank >= 3) { assert.ok(s.killCounter, `${s.id}: wrist kill counter`); assert.ok(s.glow); }
    if (s.rarity === 'mythic') assert.ok(s.entryFx !== undefined && s.camo?.type === 'energy', `${s.id}: animated camo + entry FX`);
    if (s.lobbyIdle) assert.ok(rank >= 3);
    assert.match(SKIN_SWATCH(s), /gradient/, `${s.id}: menu swatch renders`);
    for (const part of [...Object.keys(s.pal || {}), ...Object.keys(s.glow || {}), ...(s.camo?.parts || [])])
      assert.ok(OPERATOR_PARTS.includes(part), `${s.id}: unknown part ${part}`);
  }
  assert.ok(OPERATOR_SKINS.some(s => s.rarity === 'legendary' && s.lobbyIdle === 'Idle_FoldArms_Loop'));
  assert.ok(BODY_PERK);
  assert.equal(SOLDIER_CLIPS.hitHead, 'Hit_Head');
});

test('operator choice persists (catalogue ids), migrates v1.7 ids, falls back safely; bots are deterministic', () => {
  loadGameData();
  const st = memory();
  assert.equal(loadOperator(st).skin, 'soldier', 'new players start as the basic soldier');
  assert.ok(saveOperator(st, { skin: 'commando_sentinel' }));
  assert.equal(loadOperator(st).skin, 'commando_sentinel');
  st.setItem(OPERATOR_KEY, '{"skin":"op-nebula"}'); assert.equal(loadOperator(st).skin, 'raider_nebula', 'v1.7 save migrates');
  st.setItem(OPERATOR_KEY, '{"skin":"op-hacked"}'); assert.equal(loadOperator(st).skin, 'soldier');
  st.setItem(OPERATOR_KEY, 'not json'); assert.equal(loadOperator(st).skin, 'soldier');
  st.setItem(OPERATOR_KEY, '{"skin":"immortal"}'); assert.equal(loadOperator(st).skin, 'soldier', 'review items never load outside ?review');
  assert.equal(getOperatorSkin('nope').id, 'soldier');
  const d = getOperatorSkin('commando');
  assert.equal(d.rarity, 'epic'); assert.ok(d.placeholder); assert.match(d.body, /ksk\.glb$/);
  assert.equal(getOperatorSkin('op-commando').id, 'op-commando', 'raw procedural looks still resolve (LAN peers on v1.7)');
  assert.ok(saveOperator(st, { skin: 'op-commando' })); assert.equal(loadOperator(st).skin, 'commando');
  const rank = id => RARITIES.indexOf(getOperatorSkin(id).rarity);
  for (let i = 0; i < 20; i++) {
    assert.equal(botOperatorSkin(i, 'normal'), botOperatorSkin(i, 'normal'));
    assert.ok(rank(botOperatorSkin(i, 'easy')) <= 1);
    assert.ok(rank(botOperatorSkin(i, 'normal')) <= 2);
    assert.ok(!getOperatorSkin(botOperatorSkin(i, 'hard')).body, 'bots never load body GLBs');
  }
  assert.ok(new Set([...Array(8)].map((_, i) => botOperatorSkin(i))).size >= 4, 'a squad looks varied');
  for (let i = 0; i < 30; i++) for (const k of ['easy', 'normal', 'hard']) assert.ok(rank(botOperatorSkin(i, k)) < 4, 'never mythic');
});

test('operator crate drops only crate-unlock catalogue items; weapon crates never do; free items are owned', () => {
  loadGameData();
  const op = getCrate('operator');
  assert.ok(op && op.pity > 0 && op.price === undefined);
  const pool = poolOf(op);
  assert.ok(pool.length >= 4 && pool.every(it => it.unlock === 'crate' && getItem(it.id)));
  assert.ok(!pool.some(it => it.id === 'soldier' || it.id === 'immortal' || it.id.startsWith('soldier_')), 'default / tbd items never drop');
  for (const c of CRATES.filter(c => c.pool === 'weapon')) assert.equal(poolOf(c), WEAPON_SKINS);
  const odds = crateOdds(op); assert.ok(Math.abs(Object.values(odds).reduce((a, b) => a + b, 0) - 100) < 1e-9, 'odds are percentages');
  let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) assert.ok(pool.includes(rollSkin(op, rand)));
  for (let i = 0; i < 200; i++) assert.ok(WEAPON_SKINS.includes(rollSkin(getCrate('field'), rand)));
  const w = new Wallet(memory());
  assert.ok(w.owns('soldier')); assert.ok(!w.owns('commando'));
  w.grantCrate('operator', 1);
  const res = w.open('operator', rand); assert.ok(getItem(res.skin.id)); assert.ok(w.owns(res.skin.id));
  const w2 = new Wallet(memory()); w2.grantCrate('operator', op.pity);
  const got = [...Array(op.pity)].map(() => w2.open('operator', () => 0).skin.rarity);
  assert.ok(got.includes('legendary'), 'pity');
  assert.equal(allCosmetics().length, WEAPON_SKINS.length + getCatalog().items.length);
  // v1.7 wallets keep what they owned
  const old = memory(); old.setItem('rof-wallet-v1', JSON.stringify({ coins: 10, owned: ['op-sentinel', 'op-ghost', 'nebula'] }));
  const w3 = new Wallet(old);
  assert.ok(w3.owns('commando_sentinel') && w3.owns('ghost') && w3.owns('nebula'));
  assert.ok(w3.crateCount('operator') >= 1, 'existing players get the welcome crates too');
});

test('adding an operator needs only JSON: a new crate operator appears in the pool and in bots/menus', () => {
  const raw = CATALOG_JSON();
  raw.operators.push({ id: 'scout', name_fa: 'دیده‌بان', rarity: 'epic', unlock: 'crate', model: 'assets/characters/scout/model.glb', status: 'ready', skins: [
    { id: 'scout_ash', name_fa: 'خاکستر', rarity: 'rare', type: 'texture', textures: { map: 'skins/scout_ash/basecolor.jpg' }, unlock: 'crate', status: 'ready' }] });
  setCatalog(raw);
  try {
    assert.ok(poolOf(getCrate('operator')).some(it => it.id === 'scout'));
    const d = getOperatorSkin('scout_ash');
    assert.equal(d.body, 'assets/characters/scout/model.glb', 'texture skin keeps the operator model');
    assert.equal(d.bodyMap, 'assets/characters/scout/skins/scout_ash/basecolor.jpg', 'and swaps only the map');
    assert.equal(d.placeholder, false);
  } finally { loadGameData(); }
});

test('skin uniforms: per-part palette, team colour on the accent, camo off on the low tier', () => {
  const N = OPERATOR_PARTS.length + 1, accent = OPERATOR_PARTS.indexOf('accent') + 1;
  const v = skinUniformValues(getOperatorSkin('op-forest'), { team: 'enemy', quality: 'medium' });
  assert.equal(v.pal.length, N); assert.equal(v.glow.length, N); assert.equal(v.mask.length, N);
  const red = new THREE.Color().setHex(TEAM_COLORS.enemy, THREE.SRGBColorSpace);
  assert.ok(Math.abs(v.pal[accent].x - red.r) < 1e-6 && v.pal[accent].w === 1);
  assert.ok(v.camoOn);
  assert.ok(!skinUniformValues(getOperatorSkin('op-forest'), { quality: 'low' }).camoOn, 'no camo noise on low phones');
  const ally = skinUniformValues(getOperatorSkin('op-forest'), { team: 'ally' });
  assert.notDeepEqual(ally.pal[accent].toArray(), v.pal[accent].toArray());
  // one cached material per base+skin+team+tier → shared shader programs
  const base = new THREE.MeshStandardMaterial({ name: 'merged:fabric' });
  const a = operatorMaterial(base, 'op-forest', { team: 'enemy' }), b = operatorMaterial(base, 'op-forest', { team: 'enemy' });
  assert.equal(a, b); assert.notEqual(a, operatorMaterial(base, 'op-forest', { team: 'ally' }));
  assert.equal(a.customProgramCacheKey(), operatorMaterial(base, 'op-tiger', { team: 'ally' }).customProgramCacheKey());
  assert.equal(armTint('op-ranger'), null);
  const t = armTint('op-nebula'); assert.ok(t.isColor && t.b > t.r, 'nebula arms lean blue');
});

// --- real asset: gear must sit on the body, never float -----------------------------------------
globalThis.self ??= globalThis;
const loadGlb = (p) => new Promise((res, rej) => { const b = fs.readFileSync(p); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '', res, rej); });
let soldierP = null;
const soldier = () => soldierP ??= loadGlb('public/third-party/ual-characters/soldier.glb').then(async g => { await optimizeCharacter(g.scene, { lods: false }); return g.scene; });

test('epic+ outfits: gear is one skinned draw bound to the soldier skeleton and hugs the body', async () => {
  const template = await soldier();
  for (const id of OPERATOR_SKINS.filter(s => s.gear?.length).map(s => s.id)) {
    const model = SkeletonUtils.clone(template);
    const res = applyOperatorSkin(model, id, { team: 'enemy', quality: 'medium' });
    assert.ok(res.ok && res.gear, `${id}: gear built`);
    let body = null, gears = 0; model.traverse(o => { if (o.isSkinnedMesh && o.name !== 'operator-gear') body = o; if (o.name === 'operator-gear') gears++; });
    assert.equal(gears, 1, 'single gear draw');
    assert.equal(res.gear.skeleton, body.skeleton);
    const g = res.gear.geometry, pos = g.attributes.position, w = g.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 1e-5);
    // gear hugs the body: every vertex within 15 cm of the skin (bind pose)
    const bp = body.geometry.attributes.position, q = new THREE.Vector3(), v = new THREE.Vector3();
    let worst = 0;
    for (let i = 0; i < pos.count; i += 3) {
      v.fromBufferAttribute(pos, i); let best = Infinity;
      for (let j = 0; j < bp.count; j += 4) { const d = q.fromBufferAttribute(bp, j).distanceToSquared(v); if (d < best) best = d; }
      worst = Math.max(worst, Math.sqrt(best));
    }
    assert.ok(worst < .15, `${id}: gear floats ${worst.toFixed(3)} m from the body`);
    // re-dressing replaces (never stacks) the gear; dressing down removes it
    applyOperatorSkin(model, id); applyOperatorSkin(model, 'op-ranger');
    let left = 0; model.traverse(o => { if (o.name === 'operator-gear') left++; }); assert.equal(left, 0);
  }
});

test('every gear piece touches the body (inner face within 4 cm) and none sticks out more than 15 cm', async () => {
  const template = await soldier();
  let body; template.traverse(o => { if (o.isSkinnedMesh) body = o; });
  const bp = body.geometry.attributes.position, q = new THREE.Vector3(), v = new THREE.Vector3();
  for (const key of ['plates', 'backpack', 'respirator', 'visor', 'pads', 'kneepads']) {
    const gear = buildGear(body, [key]); assert.ok(gear, key);
    const pos = gear.geometry.attributes.position; let near = Infinity, far = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i); let best = Infinity;
      for (let j = 0; j < bp.count; j += 2) best = Math.min(best, q.fromBufferAttribute(bp, j).distanceToSquared(v));
      near = Math.min(near, Math.sqrt(best)); far = Math.max(far, Math.sqrt(best));
    }
    assert.ok(near < .04, `${key}: closest point ${near.toFixed(3)} m — floats`);
    assert.ok(far < .15, `${key}: sticks out ${far.toFixed(3)} m`);
  }
});

test('gear follows a pose: posed gear stays attached to the posed body (no bind-pose leftovers)', async () => {
  const template = await soldier();
  const anims = await loadGlb('public/third-party/ual-characters/animations.glb');
  const model = SkeletonUtils.clone(template);
  model.position.set(4, 0, -2); model.rotation.y = 2.1;
  const { gear } = applyOperatorSkin(model, 'op-sentinel', { quality: 'medium' });
  let body; model.traverse(o => { if (o.isSkinnedMesh && o.name !== 'operator-gear') body = o; });
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(anims.animations.find(c => c.name === 'Idle_FoldArms_Loop')).play(); mixer.update(.7);
  model.updateMatrixWorld(true);
  const skinned = (m, i) => { const v = new THREE.Vector3().fromBufferAttribute(m.geometry.attributes.position, i); m.applyBoneTransform(i, v); return v.applyMatrix4(m.matrixWorld); };
  const bp = body.geometry.attributes.position, gp = gear.geometry.attributes.position;
  const bodyPosed = []; for (let j = 0; j < bp.count; j += 6) bodyPosed.push(skinned(body, j));
  let worst = 0;
  for (let i = 0; i < gp.count; i += 7) { const v = skinned(gear, i); worst = Math.max(worst, Math.min(...bodyPosed.map(b => b.distanceTo(v)))); }
  assert.ok(worst < .16, `posed gear drifts ${worst.toFixed(3)} m`);
  // the bind-pose bones the gear was built from are real skeleton bones
  const bones = bindBonePositions(body); for (const n of ['Head', 'spine_02', 'spine_03', 'calf_l']) assert.ok(bones[n]);
});

test('gore setting validates and blood respects it: full splats, reduced drops only, off = grey dust', () => {
  assert.equal(normalizeSettings({}).gore, 'full');
  assert.equal(normalizeSettings({ gore: 'off' }).gore, 'off');
  assert.equal(normalizeSettings({ gore: 'reduced' }).gore, 'reduced');
  assert.equal(normalizeSettings({ gore: 'splatter' }).gore, 'full');
  const fx = new ShotEffects(new THREE.Scene());
  const p = new THREE.Vector3(0, 1.2, 0), d = new THREE.Vector3(0, 0, -1);
  assert.ok(fx.bloodHit(p, d, { gore: 'full', kill: true, floorY: 0 }) >= 0, 'kill leaves a floor splat');
  assert.equal(fx.bloodHit(p, d, { gore: 'reduced', kill: true }), -1);
  assert.equal(fx.bloodHit(p, d, { gore: 'off', kill: true }), -1);
  const last = (fx.next - 1) % fx.capacity;
  assert.ok(Math.abs(fx.base[last * 3] - fx.base[last * 3 + 1]) < .1, 'off: neutral grey particles, no red');
  fx.bloodHit(p, d, { gore: 'full', headshot: true, kill: false });
  const k = ((fx.next - 1) % fx.capacity) * 3; assert.ok(fx.base[k] > fx.base[k + 1] * 5, 'full: red');
  // splat pool is bounded and lands on the floor
  for (let i = 0; i < 60; i++) fx.bloodHit(p, d, { gore: 'full', kill: true, floorY: .5 });
  assert.ok(fx.bloodNext <= 60 + 2 && fx.blood.count === fx.bloodCapacity);
  const m = new THREE.Matrix4(), pos = new THREE.Vector3(); fx.blood.getMatrixAt((fx.bloodNext - 1) % fx.bloodCapacity, m); pos.setFromMatrixPosition(m);
  assert.ok(Math.abs(pos.y - .512) < 1e-6);
  fx.clear?.();
});

test('operator body: re-attaching never removes the soldier from its actor (v1.6.1 empty-stage bug)', async () => {
  const template = await soldier();
  const group = new THREE.Group(), model = SkeletonUtils.clone(template); group.add(model);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .5)); model.getObjectByName('hand_r').add(gun);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, .1, 0, 0, 0, .1, 0], 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const parts = [{ geometry: g, material: new THREE.MeshStandardMaterial() }];
  const count = () => { let n = 0; model.traverse(o => { if (o.name === 'operator-body') n++; }); return n; };
  attachOperatorBody(model, parts, 'ksk');
  attachOperatorBody(model, parts, 'ksk'); // startup path: dressed twice
  assert.equal(model.parent, group, 'model stays in the actor group');
  assert.equal(count(), 1, 'one body, never stacked');
  assert.ok(gun.visible && gun.parent, 'gun untouched');
  let shown = 0; model.traverse(o => { if (o.isSkinnedMesh && o.visible && o.name !== 'operator-body') shown++; });
  assert.equal(shown, 0, 'soldier skin hidden under the body');
  detachOperatorBody(model);
  assert.equal(model.parent, group); assert.equal(count(), 0);
  let back = 0; model.traverse(o => { if (o.isSkinnedMesh && o.visible) back++; });
  assert.ok(back > 0, 'soldier visible again after detach');
  assert.ok(BODY_PERK.length > 8 && OPERATOR_SKINS.filter(s => s.body).length === 2);
});

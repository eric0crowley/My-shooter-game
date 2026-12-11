import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GS_SLOTS, ATTACHMENTS, MAX_ATTACHMENTS, getAttachment, fits, normalizeBuild, canEquip, buildStats, gunsmithBars, attachmentNotes, weaponLevel, GunsmithStore, GUNSMITH_KEY, encodeShare, decodeShare } from '../src/progression/Gunsmith.js';
import { buildAttachmentView, gunBounds } from '../src/player/GunsmithView.js';
import { WEAPONS } from '../src/player/Weapon.js';
import { getModelSpec, applyModelStats, defaultLoadout, WEAPON_MODELS } from '../src/progression/Loadout.js';

const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)) }; };
const baseOf = (slot, model) => { const b = WEAPONS.find(w => w.id === slot); return { ...b, ...applyModelStats(b, getModelSpec(slot, model)) }; };

test('catalogue: 9 slots, every attachment has a pro and a con (or a non-stat perk), unique ids', () => {
  assert.equal(GS_SLOTS.length, 9);
  assert.equal(new Set(ATTACHMENTS.map(a => a.id)).size, ATTACHMENTS.length);
  for (const s of GS_SLOTS) assert.ok(ATTACHMENTS.some(a => a.slot === s.id), `slot ${s.id} has parts`);
  for (const a of ATTACHMENTS) {
    const notes = attachmentNotes(a);
    assert.ok(notes.some(n => n.good), `${a.id} has a pro`);
    if (a.slot !== 'perk' || Object.keys(a.fx).length > 1) assert.ok(notes.some(n => !n.good), `${a.id} has a con`);
    assert.ok(a.level >= 1 && a.level <= 5);
  }
  // every weapon slot gets at least 5 slots worth of parts
  for (const slot of Object.keys(WEAPON_MODELS)) assert.ok(new Set(ATTACHMENTS.filter(a => fits(a, slot)).map(a => a.slot)).size >= 5, slot);
});

test('max 5 attachments, one per slot, wrong-weapon parts dropped', () => {
  const all = { optic: 'acog', laser: 'laser', muzzle: 'suppressor', barrel: 'longbarrel', underbarrel: 'vgrip', ammo: 'extmag', reargrip: 'stipple' };
  const b = normalizeBuild(all, 'rifle');
  assert.equal(Object.keys(b).length, MAX_ATTACHMENTS);
  assert.deepEqual(normalizeBuild({ optic: 'acog', stock: 'heavystock', muzzle: 'suppressor' }, 'pistol'), { muzzle: 'suppressor' });
  assert.deepEqual(normalizeBuild({ optic: 'suppressor', muzzle: 'nope' }, 'rifle'), {});
  assert.match(canEquip(b, 'heavystock', 'rifle'), /حداکثر/);
  assert.equal(canEquip(b, 'holo', 'rifle'), '', 'swapping inside a used slot is fine');
  assert.match(canEquip({}, 'acog', 'rifle', 2), /سطح ۴|سطح 4/);
});

test('buildStats: pros and cons change the real numbers; empty build = model stats', () => {
  const base = baseOf('rifle', 'm4a1');
  const none = buildStats(base, {});
  for (const k of ['damage', 'fireRate', 'spread', 'mag', 'reload']) assert.equal(none[k], base[k], k);
  assert.equal(none.mobility, 1); assert.equal(none.optic, null);
  const s = buildStats(base, { muzzle: 'suppressor', ammo: 'extmag', optic: 'acog', underbarrel: 'vgrip' });
  assert.ok(s.falloff[1] > base.falloff[1], 'suppressor: more range');
  assert.ok(s.adsTime > none.adsTime, 'heavier: slower ADS');
  assert.equal(s.mag, Math.round(base.mag * 1.5));
  assert.ok(s.reload > base.reload && s.recoil < none.recoil && s.quiet && s.optic.reticle === 'acog' && s.adsFov === 28);
  assert.equal(s.muzzleDevice, 'suppressor'); assert.equal(s.underbarrel, 'vgrip');
  const sn = buildStats(baseOf('sniper', getModelSpec('sniper').id), { optic: 'acog' });
  assert.equal(sn.optic, null, 'snipers keep their own scope');
  const fast = buildStats(base, { stock: 'nostock', barrel: 'shortbarrel' });
  assert.ok(fast.mobility > 1.1 && fast.recoil > none.recoil);
  const bars = gunsmithBars(none, s); assert.equal(bars.length, 7);
  for (const b of bars) assert.ok(b.before >= 0 && b.before <= 1 && b.after >= 0 && b.after <= 1, b.label);
});

test('weapon levels unlock with kills; store persists and validates', () => {
  assert.deepEqual([0, 4, 5, 15, 30, 50, 999].map(weaponLevel), [1, 1, 2, 3, 4, 5, 5]);
  const st = mem(); const g = new GunsmithStore(st);
  assert.match(g.setAttachment('m4a1', 'rifle', 'optic', 'acog'), /سطح/);
  assert.equal(g.setAttachment('m4a1', 'rifle', 'optic', 'reddot'), '');
  let up = 0; for (let i = 0; i < 5; i++) up = g.addKill('m4a1') || up;
  assert.equal(up, 2); assert.equal(g.level('m4a1'), 2);
  assert.equal(g.setAttachment('m4a1', 'rifle', 'muzzle', 'compensator'), '');
  const again = new GunsmithStore(st);
  assert.deepEqual(again.build('m4a1', 'rifle'), { optic: 'reddot', muzzle: 'compensator' });
  assert.equal(again.kills.m4a1, 5);
  again.setAttachment('m4a1', 'rifle', 'optic', null); assert.deepEqual(again.build('m4a1', 'rifle'), { muzzle: 'compensator' });
  st.setItem(GUNSMITH_KEY, '{"builds":{"m4a1":{"optic":"zzz"}},"kills":{"m4a1":-3},"presets":[{"name":1}]}');
  const bad = new GunsmithStore(st); assert.deepEqual(bad.build('m4a1', 'rifle'), {}); assert.equal(bad.level('m4a1'), 1); assert.equal(bad.presets.length, 0);
  for (let i = 0; i < 9; i++) bad.savePreset(`p${i}`, 'RF1-x');
  assert.equal(bad.presets.length, 6); assert.equal(bad.presets[0].name, 'p3');
});

test('share code round-trips models, skins and attachments; junk is rejected', () => {
  const lo = defaultLoadout(); lo.rifle = { ...lo.rifle, model: 'ak47', skin: 'ak-persepolis' };
  const code = encodeShare(lo, { ak47: { optic: 'holo', muzzle: 'suppressor' } });
  assert.match(code, /^RF1-[A-Za-z0-9_-]+$/);
  const d = decodeShare(code);
  assert.equal(d.loadout.rifle.model, 'ak47'); assert.equal(d.loadout.rifle.skin, 'ak-persepolis');
  assert.deepEqual(d.builds.ak47, { optic: 'holo', muzzle: 'suppressor' });
  assert.equal(decodeShare('hello'), null); assert.equal(decodeShare('RF1-!!!'), null); assert.equal(decodeShare(''), null);
});

test('attachment meshes sit on the gun: suppressor ahead of the muzzle, optic on top, few draws', () => {
  const tpl = new THREE.Group(); const gun = new THREE.Mesh(new THREE.BoxGeometry(.06, .1, .7), new THREE.MeshBasicMaterial());
  gun.position.set(.18, -.2, -.6); tpl.add(gun); const parent = new THREE.Group(); parent.add(tpl);
  const box = gunBounds(tpl); assert.ok(Math.abs(box.min.z + .95) < 1e-6);
  const muzzle = new THREE.Vector3(.18, -.17, -.95), view = new THREE.Group();
  const w = buildStats(baseOf('rifle', 'm4a1'), { muzzle: 'suppressor', optic: 'reddot', laser: 'laser', underbarrel: 'vgrip' });
  const av = buildAttachmentView(view, tpl, muzzle, w);
  assert.ok(av.muzzleShift > .1, 'muzzle moves to the end of the suppressor');
  const ob = new THREE.Box3().setFromObject(av.optic); assert.ok(ob.min.y >= box.max.y - 1e-6, 'optic above the gun');
  let meshes = 0; av.group.traverse(o => { if (o.isMesh) meshes++; });
  assert.ok(meshes <= 6, `meshes ${meshes}`);
  assert.equal(buildAttachmentView(new THREE.Group(), tpl, muzzle, buildStats(baseOf('rifle', 'm4a1'), {})).group, null, 'no parts → nothing added');
});

test('wiring: weapon applies builds (not in gun game), menu panel, optic reticle, weapon XP', () => {
  const weapon = readFileSync(new URL('../src/player/Weapon.js', import.meta.url), 'utf8');
  assert.match(weapon, /this\.gunGameTier \? \{\} : normalizeBuild/);
  assert.match(weapon, /buildAttachmentView\(this\.view, model, this\.parts\.muzzle, w\)/);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  assert.match(main, /gunsmithStore\.addKill\(model\)/);
  assert.match(frameLoop, /weapon\.current\?\.mobility/);
  assert.match(main, /soundEffects\.shot\(id, weapon\.loadout\?\.\[id\]\?\.model, !!weapon\.current\?\.quiet\)/);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="gunsmith-panel"/); assert.match(html, /id="optic-reticle"/);
});

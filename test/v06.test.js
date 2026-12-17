import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RECOIL_PROFILES, RecoilState, KickSprings, CameraFeel, TracerPool, bakeEdgeWear, patternOffset, makeRng } from '../src/player/WeaponFeel.js';
import { Weapon } from '../src/player/Weapon.js';
import { Spring } from '../src/thirdParty/Spring.js';

test('spray pattern: first shot flies true, then climbs and snakes sideways', () => {
  const r = new RecoilState(3), p = RECOIL_PROFILES.rifle;
  const first = r.shot(p); assert.equal(first.x, 0); assert.equal(first.y, 0);
  let ys = [], xs = [];
  for (let i = 1; i < 30; i++) { r.update(.1, p); const s = r.shot(p); ys.push(s.y); xs.push(s.x); }
  assert.ok(ys[8] > 2.5 && ys[8] < 5, 'about 3-4.5 degrees after 10 shots');
  assert.ok(Math.min(...xs) < -.4 && Math.max(...xs) > .2, 'snakes both ways');
});

test('recoil recovers after the trigger is released and the pattern resets', () => {
  const r = new RecoilState(), p = RECOIL_PROFILES.rifle;
  for (let i = 0; i < 8; i++) { r.shot(p); r.update(.1, p); }
  assert.ok(r.y > 1);
  for (let i = 0; i < 60; i++) r.update(.02, p);
  assert.ok(Math.hypot(r.x, r.y) < .01); r.shot(p); assert.equal(r.index, 1);
});

test('ADS and per-model scale reduce the punch; patterns are deterministic', () => {
  const p = RECOIL_PROFILES.rifle, a = new RecoilState(5), b = new RecoilState(5);
  for (let i = 0; i < 6; i++) { a.shot(p); b.shot(p, { ads: 1, scale: .8 }); }
  assert.ok(b.y < a.y * .7);
  const r1 = makeRng(9), r2 = makeRng(9); assert.equal(r1(), r2());
  assert.deepEqual(patternOffset(RECOIL_PROFILES.pistol, 0), [0, 0]);
});

test('exact kick springs stay stable at 30 Hz and settle', () => {
  const k = new KickSprings(); k.kick(RECOIL_PROFILES.shotgun.kick, () => .5);
  let peak = 0;
  for (let i = 0; i < 30; i++) { k.step(1 / 30, 28, .7); peak = Math.max(peak, k.x.rx); assert.ok(Number.isFinite(k.x.rx)); }
  assert.ok(peak > 0.05); assert.ok(Math.abs(k.x.rx) < 1e-3 && Math.abs(k.x.z) < 1e-3);
});

test('camera feel: landing dips, strafing rolls, everything returns to rest', () => {
  const c = new CameraFeel(); c.land(16);
  let minY = 0; for (let i = 0; i < 10; i++) minY = Math.min(minY, c.update(.016).y);
  assert.ok(minY < -.01);
  for (let i = 0; i < 40; i++) c.update(.016, { strafe: 1 }); assert.ok(c.out.roll < -.01);
  for (let i = 0; i < 200; i++) c.update(.016); assert.ok(Math.abs(c.out.roll) < 1e-3 && Math.abs(c.out.y) < 1e-3);
  const r = new CameraFeel(); r.land(16); assert.equal(r.update(.016, { reduceMotion: true }).y, 0);
});

test('tracers travel and expire', () => {
  const scene = new THREE.Scene(), t = new TracerPool(scene, 4);
  t.spawn(new THREE.Vector3(), new THREE.Vector3(0, 0, -40)); assert.equal(t.active, 1);
  t.update(.05); assert.equal(t.active, 1); for (let i = 0; i < 10; i++) t.update(.05); assert.equal(t.active, 0);
  t.dispose(); assert.equal(t.mesh.parent, null);
});

test('edge wear mask: box corners are convex, values stay in range', () => {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2); const a = bakeEdgeWear(g);
  assert.equal(a.count, g.attributes.position.count);
  let max = -2, min = 2; for (let i = 0; i < a.count; i++) { max = Math.max(max, a.array[i]); min = Math.min(min, a.array[i]); }
  assert.ok(max > .3 && max <= 1 && min >= -1);
  // face centres are flat, corners are edges
  const pos = g.attributes.position; let centre = null, corner = null;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(pos.getX(i)), ay = Math.abs(pos.getY(i)), az = Math.abs(pos.getZ(i));
    if (ax + ay + az < .51 && centre === null) centre = a.array[i];
    if (ax > .49 && ay > .49 && az > .49 && corner === null) corner = a.array[i];
  }
  assert.ok(corner > centre + .3);
});

function gun() {
  const camera = new THREE.PerspectiveCamera(75, 1, .1, 100); camera.position.set(0, 1, 0); camera.updateMatrixWorld(true);
  const w = Object.create(Weapon.prototype);
  Object.assign(w, { camera, baseFov: 75, view: new THREE.Group(), flash: { intensity: 0 }, flashTime: 0, getEnemyMeshes: () => [], colliders: [],
    raycaster: new THREE.Raycaster(), weapons: [{ id: 'rifle', ammo: 30, mag: 30, spread: 0, fireRate: .1, cooldown: 0, reloading: false, pellets: 1, range: 100, damage: 20, draw: .5 },
      { id: 'pistol', ammo: 12, mag: 12, spread: 0, fireRate: .2, cooldown: 0, reloading: false, pellets: 1, range: 100, damage: 30, draw: .3 }],
    index: 0, triggerDown: false, firedThisPress: false, aimHeld: false, aimTime: 0, aimBlend: 0, shotPenalty: 0, recoilSpring: new Spring(6, .8),
    recoveredModels: new Map(), openStrikeModels: new Map(), dustlineModels: new Map() });
  return w;
}

test('weapon: spray moves bullets up while the camera shows only part of it', () => {
  const w = gun(); let impacts = [];
  w.onImpact = (p) => impacts.push(p.clone());
  w.colliders = [{ minX: -50, maxX: 50, minY: -50, maxY: 50, minZ: -21, maxZ: -20 }];
  for (let i = 0; i < 10; i++) { w.fire(); w.update(.1); }
  assert.equal(impacts.length, 10);
  assert.ok(Math.abs(impacts[0].y - 1) < 1e-6, 'first bullet on the crosshair');
  assert.ok(impacts[9].y > 1.6, 'tenth bullet well above');
  const vp = w.viewPunch; assert.ok(vp.pitch > 0 && vp.pitch < w.recoil.y * Math.PI / 180);
});

test('weapon: draw blocks firing, inspect cancels on fire, landing dips the gun', () => {
  const w = gun(); let shots = 0; const real = w.fire.bind(w); w.fire = () => { shots++; real(); };
  w.switchTo(1); assert.ok(w.busy); w.setTrigger(true); w.setTrigger(false); assert.equal(shots, 0);
  w.update(.31); assert.ok(!w.busy); w.setTrigger(true); w.setTrigger(false); assert.equal(shots, 1);
  w.update(.3); assert.equal(w.inspect(), true); w.update(.5); assert.ok(Math.abs(w.view.rotation.y) > .3);
  w.setTrigger(true); w.setTrigger(false); assert.equal(w.inspectT, 0);
  const g = gun(); g.update(.016, { grounded: true }); const y0 = g.view.position.y; g.land(16);
  for (let i = 0; i < 4; i++) g.update(.016, { grounded: true }); assert.ok(g.view.position.y < y0 - .01);
});

import { normalizeLoadout, WEAR_LEVELS, getWear, WEAPON_SKINS } from '../src/progression/Loadout.js';
import { skinMaterial, applySkin } from '../src/progression/WeaponSkins.js';
test('loadout wear grade and pattern seed are validated', () => {
  const n = normalizeLoadout({ rifle: { model: 'm4a1', skin: 'sunset', wear: 'bs', seed: 417 }, pistol: { wear: 'zz', seed: 5000 } });
  assert.equal(n.rifle.wear, 'bs'); assert.equal(n.rifle.seed, 417);
  assert.equal(n.pistol.wear, 'mw'); assert.equal(n.pistol.seed, 0);
  assert.ok(WEAR_LEVELS.every((w, i) => i === 0 || w.value > WEAR_LEVELS[i - 1].value));
  assert.equal(getWear('nope').id, 'mw'); assert.ok(WEAPON_SKINS.length >= 12);
});
test('skins: every skin compiles to a cached material and the mesh gets a wear mask', () => {
  const base = new THREE.MeshStandardMaterial();
  for (const s of WEAPON_SKINS) {
    const m = skinMaterial(base, s.id, { wear: 'ft', seed: 3 });
    assert.notEqual(m, base); assert.equal(skinMaterial(base, s.id, { wear: 'ft', seed: 3 }), m);
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <emissivemap_fragment>' };
    m.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /aWear/); assert.match(shader.fragmentShader, /skChip/);
    assert.ok(shader.uniforms.skinWear.value > .2);
  }
  assert.notEqual(skinMaterial(base, 'tiger', { wear: 'fn' }), skinMaterial(base, 'tiger', { wear: 'bs' }));
  const root = new THREE.Group(), gun = new THREE.Mesh(new THREE.BoxGeometry(), base), arm = new THREE.Mesh(new THREE.BoxGeometry(), base);
  arm.name = 'arm_r'; root.add(gun, arm); applySkin(root, 'neon', { wear: 'ww', seed: 9 });
  assert.ok(gun.geometry.attributes.aWear); assert.equal(arm.material, base); assert.notEqual(gun.material, base);
});

test('sniper: scoped spread is pin-point, hip spread is not, bolt cycle drops the scope', async () => {
  const { WEAPONS } = await import('../src/player/Weapon.js');
  const { applyModelStats, getModelSpec, defaultLoadout } = await import('../src/progression/Loadout.js');
  const base = WEAPONS.find(x => x.id === 'sniper');
  assert.ok(base && base.scoped && base.bolt && base.mag === 5);
  assert.equal(defaultLoadout().sniper.model, 'r700');
  const w = Object.create(Weapon.prototype);
  w.weapons = [{ ...base, ...applyModelStats(base, getModelSpec('sniper', 'r700')), ammo: 5, cooldown: 0, reloading: false }];
  w.index = 0;
  w.aimBlend = 0; const hip = w.getSpread();
  w.aimBlend = 1; const ads = w.getSpread();
  assert.ok(hip > .05 && ads < .001, `hip ${hip} ads ${ads}`);
  w.aimBlend = .5; assert.ok(w.getSpread() > .02, 'half-raised scope is still inaccurate (no quick-scope)');
  assert.equal(w.scoped, false); w.aimBlend = .9; assert.equal(w.scoped, true);
  w.movementPenalty = .01; w.aimBlend = 1;
  assert.ok(w.getSpread() > .015, 'moving while scoped is punished');
  // v1.9.5 balance: a body shot inside the band one-shots a 100 HP bot, the 220 m tail needs two,
  // and the head is always lethal. (Before 1.9.5 the body never one-shot, which made the weapon
  // strictly worse than the rifle it shares a loadout with.)
  const { shotDamage } = await import('../src/combat/DamageModel.js');
  assert.ok(shotDamage(base, 20, { part: 'body' }) >= 100, 'close body shot must be lethal');
  assert.ok(shotDamage(base, 200, { part: 'body' }) < 100, 'distant body shot needs a second round');
  assert.ok(shotDamage(base, 200, { part: 'head' }) >= 100, 'head is lethal at the far end');
});

test('model recoil multiplier: AK kicks harder than M4A1', async () => {
  const { WEAPONS } = await import('../src/player/Weapon.js');
  const { applyModelStats, getModelSpec } = await import('../src/progression/Loadout.js');
  const rifle = WEAPONS.find(x => x.id === 'rifle');
  const ak = applyModelStats(rifle, getModelSpec('rifle', 'ak47')), m4 = applyModelStats(rifle, getModelSpec('rifle', 'm4a1'));
  const run = (scale) => { const r = new RecoilState(5); let p; for (let i = 0; i < 10; i++) { p = r.shot(RECOIL_PROFILES.rifle, { scale }); r.update(.1, RECOIL_PROFILES.rifle); } return r.y; };
  assert.ok(ak.recoil > m4.recoil);
  assert.ok(run(ak.recoil) > run(m4.recoil) * 1.3);
});

test('flinch: damage knocks the aim, scales with damage, recovers, honours reduce-motion', () => {
  const w = Object.create(Weapon.prototype);
  w.weapons = [{ id: 'rifle', spread: .01, cooldown: 0 }]; w.index = 0; w.aimBlend = 0;
  assert.equal(w.flinch(20, { reduceMotion: true }), 0);
  assert.equal(w.recoil?.y || 0, 0);
  const small = w.flinch(10); const y1 = w.recoil.y;
  w.recoil.reset();
  const big = w.flinch(40); const y2 = w.recoil.y;
  assert.ok(big > small && y2 > y1 && y2 > .5);
  for (let i = 0; i < 60; i++) w.recoil.update(1 / 30, RECOIL_PROFILES.rifle);
  assert.ok(w.recoil.y < .01, 'recovers within 2 s');
  assert.ok(w.flinch(500) <= 1);
});

test('scope sway: only while scoped; holding breath stills it for 3 s, then it gets worse', () => {
  const w = Object.create(Weapon.prototype);
  w.weapons = [{ id: 'sniper', scoped: true, spread: .07, scopedSpread: .0006, cooldown: 0 }]; w.index = 0;
  const run = (secs, motion) => { let m = 0; for (let i = 0; i < secs * 30; i++) { w.updateScopeSway(1 / 30, motion); m = Math.max(m, Math.hypot(w.scopeSway.x, w.scopeSway.y)); } return m; };
  w.aimBlend = 0; assert.ok(run(2, {}) < 1e-6, 'no sway from the hip');
  w.aimBlend = 1; const free = run(4, {});
  assert.ok(free > .2 && free < 1.2, `free sway ${free}`);
  run(1, { holdBreath: true }); const held = run(1, { holdBreath: true });
  assert.ok(held < free * .4 && w.holdingBreath, `held ${held}`);
  run(1.2, { holdBreath: true });
  assert.equal(w.breathOut, true); assert.equal(w.holdingBreath, false);
  const after = run(2, { holdBreath: true });
  assert.ok(after > free * .9, 'exhausted: cannot hold, sways more');
  assert.ok(Math.abs(w.viewPunch.yaw) > 0 || Math.abs(w.viewPunch.pitch) > 0);
});

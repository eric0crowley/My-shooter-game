import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BALLISTIC_PROFILES,
  BallisticSystem,
  attachWeaponBallistics,
  ballisticDropAt,
  ballisticHoldoverMils,
  ballisticProfileFor,
  ballisticTimeOfFlight,
  isBallisticWeapon,
  zeroElevationPitch,
} from '../src/combat/Ballistics.js';
import { buildAttachmentView, bindWeaponGunsmithContext, createParallaxReticleMaterial, disposeAttachmentView } from '../src/player/GunsmithView.js';
import { buildStats } from '../src/progression/Gunsmith.js';
import { WEAPONS } from '../src/player/Weapon.js';
import { getModelSpec, applyModelStats } from '../src/progression/Loadout.js';

const baseOf = (slot, model) => {
  const b = WEAPONS.find((w) => w.id === slot);
  return { ...b, ...applyModelStats(b, getModelSpec(slot, model)) };
};

test('AAA-P1-5 ballistics math: 25m zero, realistic drop at 100m-150m, barrel velocity scaling', () => {
  const stock = ballisticProfileFor(buildStats(baseOf('sniper', getModelSpec('sniper').id), {}));
  const longB = ballisticProfileFor(buildStats(baseOf('sniper', getModelSpec('sniper').id), { barrel: 'longbarrel' }));
  const shortB = ballisticProfileFor(buildStats(baseOf('sniper', getModelSpec('sniper').id), { barrel: 'shortbarrel' }));
  assert.ok(longB.speed > stock.speed && shortB.speed < stock.speed);
  assert.ok(zeroElevationPitch(stock.zeroRange, stock.speed, stock.gravity) > 0);
  assert.ok(Math.abs(ballisticDropAt(25, stock)) < 1e-4, 'zeroed at 25m');
  assert.ok(ballisticDropAt(100, stock) > 0.5 && ballisticDropAt(100, stock) < 1.5, 'meaningful drop at 100m');
  assert.ok(ballisticDropAt(150, longB) < ballisticDropAt(150, stock), 'long barrel shoots flatter');
  assert.ok(ballisticTimeOfFlight(120, stock) > 0.4 && ballisticHoldoverMils(120, stock) > 5);
  assert.equal(isBallisticWeapon({ id: 'sniper' }), true);
  assert.equal(isBallisticWeapon({ id: 'rifle' }), false);
});

test('AAA-P1-5 BallisticSystem: delayed flight time and bullet drop on long-range sniper shot', () => {
  const scene = new THREE.Scene();
  const ballistics = new BallisticSystem(scene, { capacity: 8 });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.7, 0);
  camera.updateMatrixWorld();

  const enemy = { alive: true, hp: 200, damage: 0, takeDamage(d) { this.damage += d; this.hp -= d; if (this.hp <= 0) this.alive = false; } };
  const targetMesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 1.4), new THREE.MeshBasicMaterial());
  // At 120m with ~1.2m drop, place target center slightly lower to catch dropped round cleanly.
  const drop120 = ballisticDropAt(120, BALLISTIC_PROFILES.sniper);
  targetMesh.position.set(0, 1.7 - drop120, -120);
  targetMesh.userData.enemy = enemy;
  scene.add(targetMesh);

  let hitCount = 0;
  let shotEvents = 0;
  const sniperProfile = { ...WEAPONS.find((w) => w.id === 'sniper'), ammo: 5, cooldown: 0, spread: 0, recoil: 0 };
  const gun = {
    camera,
    view: new THREE.Group(),
    weapons: [sniperProfile],
    index: 0,
    colliders: [],
    get current() { return this.weapons[this.index]; },
    getEnemyMeshes: () => [targetMesh],
    ensureFx() {},
    getSpread: () => 0,
    profile: () => ({ kick: { back: 0.07, up: 5.5, roll: 2, yaw: 0.9, omega: 26, zeta: 0.7 }, viewTrack: 0.65, step: [0.2, 3.4], jitter: 0, reset: 0.9 }),
    onShot: () => { shotEvents++; },
    onHit: () => { hitCount++; },
    fire() { return 'hitscan'; },
  };
  attachWeaponBallistics(gun, ballistics);

  // Rifle delegates to hitscan base fire()
  gun.weapons.push({ ...WEAPONS[0], ammo: 30, cooldown: 0 });
  gun.index = 1;
  assert.equal(gun.fire(), 'hitscan');

  // Sniper uses ballistic flight (not instant hit at t=0)
  gun.index = 0;
  assert.equal(gun.fire(), true);
  assert.equal(shotEvents, 1);
  assert.equal(enemy.damage, 0, 'round is still in flight at t=2ms');
  assert.equal(ballistics.activeCount, 1);

  for (let i = 0; i < 40; i++) ballistics.update(0.02);
  assert.ok(enemy.damage > 80, `expected sniper impact damage after ~0.5s flight, got ${enemy.damage}`);
  assert.equal(hitCount, 1);
  assert.equal(ballistics.activeCount, 0);

  // clear() aborts in-flight rounds cleanly
  gun.fire();
  assert.equal(ballistics.activeCount, 1);
  ballistics.clear();
  assert.equal(ballistics.activeCount, 0);
});

test('AAA-P1-5 GunsmithView FPP: distinct muzzle/grip/barrel/mag/stock/grip parts + parallax optic within <=6 meshes', () => {
  const tpl = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.7), new THREE.MeshBasicMaterial());
  body.position.set(0.18, -0.2, -0.6);
  tpl.add(body);
  const parent = new THREE.Group();
  parent.add(tpl);
  const muzzle = new THREE.Vector3(0.18, -0.17, -0.95);

  const v1 = new THREE.Group();
  const avComp = buildAttachmentView(v1, tpl, muzzle, buildStats(baseOf('rifle', 'm4a1'), { muzzle: 'compensator', underbarrel: 'agrip', optic: 'holo' }));
  const v2 = new THREE.Group();
  const avSupp = buildAttachmentView(v2, tpl, muzzle, buildStats(baseOf('rifle', 'm4a1'), { muzzle: 'suppressor', underbarrel: 'vgrip', optic: 'acog' }));
  assert.ok(avSupp.muzzleShift > avComp.muzzleShift, 'suppressor extends muzzle farther than compensator');

  // Full 8-slot context via bindWeaponGunsmithContext + <=6 meshes
  const fullView = new THREE.Group();
  const mockWeapon = {
    view: fullView,
    gunGameTier: false,
    loadout: { rifle: { model: 'm4a1' } },
    builds: { m4a1: { muzzle: 'flashhider', barrel: 'longbarrel', underbarrel: 'vgrip', ammo: 'extmag', stock: 'heavystock', reargrip: 'quickgrip', laser: 'laser2', optic: 'reddot' } },
    current: { id: 'rifle' },
  };
  bindWeaponGunsmithContext(mockWeapon);
  const wFull = buildStats(baseOf('rifle', 'm4a1'), { optic: 'reddot', laser: 'laser2', muzzle: 'flashhider', underbarrel: 'vgrip', barrel: 'longbarrel' });
  const avFull = buildAttachmentView(fullView, tpl, muzzle, wFull);
  let meshCount = 0;
  let reticleMesh = null;
  avFull.group.traverse((o) => {
    if (o.isMesh) {
      meshCount++;
      if (o.name === 'gs-optic-reticle') reticleMesh = o;
    }
  });
  assert.ok(meshCount <= 6, `expected <=6 meshes, got ${meshCount}`);
  assert.ok(reticleMesh && reticleMesh.material.isShaderMaterial, 'optic has GLSL parallax reticle ShaderMaterial');
  assert.ok(reticleMesh.material.uniforms.uParallax.value > 0);
  assert.ok(avFull.muzzleShift > 0.08, 'longbarrel + flashhider combines muzzleShift');

  const matHolo = createParallaxReticleMaterial({ reticle: 'holo', color: '#ff5a3a' });
  assert.equal(matHolo.isShaderMaterial, true);
  matHolo.dispose();
  disposeAttachmentView(avFull);
  assert.equal(avFull.group.parent, null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { WEAPONS, Weapon } from '../src/player/Weapon.js';
import { applyWeaponBalance, measureWeaponTtkTable } from '../src/combat/WeaponBalance.js';
import { SecondaryFireController } from '../src/combat/SecondaryFire.js';
import { filterViewPunch, stabilizeReduceMotionFov } from '../src/player/CameraComfort.js';
import { PlayerBody } from '../src/player/ThirdPerson.js';

const root = fileURLToPath(new URL('..', import.meta.url));

function makeDummyWeapon() {
  const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 200);
  const g = Object.create(Weapon.prototype);
  Object.assign(g, {
    camera: cam,
    baseFov: 75,
    aimBlend: 0,
    sprintBlend: 0,
    weapons: WEAPONS.map(w => ({ ...w, ammo: w.mag, cooldown: 0, reloading: false, reloadRemaining: 0 })),
    index: 0,
    view: new THREE.Group(),
    unarmed: false,
    shotsFired: 0,
  });
  g.fire = function fireStub() {
    const w = this.current;
    if (!w || w.ammo <= 0) return false;
    w.ammo -= 1;
    w.cooldown = w.fireRate;
    this.shotsFired += 1;
    this.onShot?.(w.id);
    return true;
  };
  return g;
}

test('2.1 WeaponBalance improves pistol long-range TTK under 0.8s and keeps shotgun close-range focused', () => {
  const w = makeDummyWeapon();
  applyWeaponBalance(w);
  // Idempotent on repeat call
  const before = w.weapons.find(x => x.id === 'shotgun').damage;
  applyWeaponBalance(w);
  assert.equal(w.weapons.find(x => x.id === 'shotgun').damage, before);

  const table = measureWeaponTtkTable(w.weapons, [10, 20, 40, 50]);
  assert.ok(table.rifle[10].ttk <= 0.45);
  assert.ok(table.rifle[40].ttk <= 0.60);
  assert.ok(table.pistol[10].ttk <= 0.40);
  assert.ok(table.pistol[40].ttk <= 0.80, `pistol 40m TTK ${table.pistol[40].ttk}s should beat old 0.88-1.10s`);
  assert.ok(table.pistol[50].ttk <= 0.80, `pistol 50m TTK ${table.pistol[50].ttk}s should stay under 0.80s`);
  assert.ok(table.pistol[40].ttk > table.rifle[40].ttk, 'pistol stays slower than rifle at 40m');
  assert.ok(table.shotgun[10].ttk <= 0.72, 'shotgun remains lethal at 10m');
  assert.ok(table.shotgun[40].shots >= 3, 'buckshot needs >=3 shots at 40m so slug alt-fire matters');
});

test('2.2 SecondaryFire supports rifle 3-round burst, shotgun slug, pistol double-tap, and bolt sniper single mode', () => {
  const w = makeDummyWeapon();
  applyWeaponBalance(w);
  const sf = new SecondaryFireController(w);
  sf.syncAll();
  w.onShot = (id) => sf.onShot(id);

  // Rifle: auto -> 3-round burst
  assert.equal(sf.modeInfo('rifle', 'en').modeId, 'auto');
  const rifleToggle = sf.toggle('rifle');
  assert.equal(rifleToggle.changed, true);
  assert.equal(rifleToggle.modeId, 'burst3');
  assert.equal(w.current.auto, false);
  assert.ok(w.current.spread < 0.015, 'burst mode tightens rifle spread');

  assert.equal(w.fire(), true);
  assert.equal(w.current.ammo, 29);
  sf.update(0.065);
  assert.equal(w.current.ammo, 28);
  sf.update(0.065);
  assert.equal(w.current.ammo, 27);
  assert.ok(w.current.cooldown >= 0.24 - 1e-6);

  // Switch cancel prevents stray rounds on switch
  w.fire();
  assert.equal(w.current.ammo, 26);
  sf.cancelBurst();
  sf.update(0.1);
  assert.equal(w.current.ammo, 26);

  // Pistol: semi -> rapid double-tap
  w.index = w.weapons.findIndex(x => x.id === 'pistol');
  assert.equal(sf.toggle('pistol').modeId, 'double');
  w.fire();
  assert.equal(w.current.ammo, 11);
  sf.update(0.085);
  assert.equal(w.current.ammo, 10);
  sf.update(0.085);
  assert.equal(w.current.ammo, 10, 'double-tap fires exactly two rounds');

  // Shotgun: buckshot -> single accurate slug and clean restore
  w.index = w.weapons.findIndex(x => x.id === 'shotgun');
  const buckDamage = w.current.damage;
  assert.equal(sf.toggle('shotgun').modeId, 'slug');
  assert.equal(w.current.pellets, 1);
  assert.ok(w.current.damage >= 75);
  assert.ok(w.current.spread <= 0.01);
  assert.ok(w.current.range >= 70);
  assert.equal(sf.toggle('shotgun').modeId, 'buckshot');
  assert.equal(w.current.pellets, 9);
  assert.equal(w.current.damage, buckDamage);

  // Sniper: bolt single-mode only
  w.index = w.weapons.findIndex(x => x.id === 'sniper');
  assert.equal(sf.hasSecondary('sniper'), false);
  assert.equal(sf.toggle('sniper').changed, false);
});

test('D4 CameraComfort zeroes viewPunch and suppresses sprint FOV kick when reduceMotion is active', () => {
  const punch = { pitch: 0.04, yaw: -0.02 };
  assert.deepEqual(filterViewPunch(punch, { reduceMotion: false }), punch);
  assert.deepEqual(filterViewPunch(punch, { reduceMotion: true }), { pitch: 0, yaw: 0 });

  const w = makeDummyWeapon();
  w.sprintBlend = 1;
  w.aimBlend = 0;
  w.camera.fov = 75 * 1.02; // simulated Weapon.js reduceMotion sprint kick
  const fixed = stabilizeReduceMotionFov(w, { reduceMotion: true });
  assert.equal(fixed, true);
  assert.ok(Math.abs(w.camera.fov - 75) < 1e-6);

  // ADS zoom still applies cleanly when reduceMotion is active
  w.aimBlend = 1;
  w.camera.fov = 56;
  stabilizeReduceMotionFov(w, { reduceMotion: true });
  assert.ok(w.camera.fov < 60);
});

test('E3 ThirdPerson clamps torso twist and pitch so rapid turns never over-twist the spine', () => {
  const src = readFileSync(root + 'src/player/ThirdPerson.js', 'utf8');
  assert.match(src, /const twist = Math\.max\(-0\.85, Math\.min\(0\.85, rawTwist\)\);/);
  assert.match(src, /const clampedPitch = Math\.max\(-0\.85, Math\.min\(0\.85, pitch\)\);/);
  assert.equal(typeof PlayerBody, 'function');
});

test('loadout rebuild invalidates cached base stats without compounding active secondary modifiers',()=>{
  const gun=makeDummyWeapon();
  gun.loadCC0Model=()=>{};
  gun.buildViewModel=()=>{};
  const secondary=new SecondaryFireController(gun);
  const sync=()=>{applyWeaponBalance(gun);secondary.syncAll();};
  sync(); secondary.toggle('shotgun'); secondary.toggle('rifle');
  for(let i=0;i<3;i++){
    gun.setLoadout({rifle:{model:'ak47'},shotgun:{model:'classic'}});
    sync(); sync();
    assert.equal(gun.current.damage,27);
    assert.equal(gun.current.auto,false);
    assert.equal(gun.weapons[2].pellets,1);
    assert.ok(gun.weapons[2].damage>90);
  }
  secondary.resetModes();
  assert.equal(gun.current.auto,true);
  assert.equal(gun.weapons[2].pellets,9);
  assert.equal(gun.weapons[2].damage,14.5833);
  gun.setLoadout({});sync();
  assert.equal(gun.current.damage,22);
  assert.equal(gun.weapons[2].damage,12.5);
});

test('scheduled burst stops when the attack gate closes between rounds',()=>{
  const gun=makeDummyWeapon();
  const secondary=new SecondaryFireController(gun);
  secondary.toggle('rifle');
  gun.onShot=id=>secondary.onShot(id);
  gun.fire(); gun.canFire=()=>false;
  secondary.update(.2);
  assert.equal(gun.shotsFired,1);
  assert.equal(secondary.pendingShots,0);
});

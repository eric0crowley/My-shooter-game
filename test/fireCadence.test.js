import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Weapon, WEAPONS } from '../src/player/Weapon.js';
import { stepSimulation } from '../src/core/SimulationTime.js';

function makeGun({ interval = .082, auto = true, ammo = 100000, realFire = false } = {}) {
  const gun = Object.create(Weapon.prototype);
  const camera = new THREE.PerspectiveCamera(75);
  Object.assign(gun, {
    weapons: [{ ...WEAPONS[0], fireRate: interval, auto, ammo, mag: ammo, cooldown: 0, reloading: false, reloadRemaining: 0, spread: 0 }],
    index: 0, triggerDown: false, firedThisPress: false,
    view: new THREE.Group(), flashTime: 0, flash: { intensity: 0 },
    recoveredModels: new Map(), openStrikeModels: new Map(), dustlineModels: new Map(),
    camera, raycaster: new THREE.Raycaster(), getEnemyMeshes: () => [], colliders: [],
    ensureFx() {}, shots: 0, onShot() { this.shots++; },
  });
  if (!realFire) gun.fire = () => { gun.shots++; gun.current.ammo--; gun.current.cooldown = gun.current.fireRate; };
  return gun;
}

function runCadence(frames, opts) {
  const gun = makeGun(opts);
  gun.setTrigger(true); // Same immediate shot at t=0 on every device.
  for (const dt of frames) stepSimulation(dt, step => gun.update(step));
  return gun.shots;
}
function regular(fps, seconds = 10) { return Array(fps * seconds).fill(1 / fps); }
function irregular(seconds = 10) {
  const result = [], pattern = [1/120, 1/30, .12, 1/90, .047, 1/60];
  let left = seconds, i = 0;
  while (left > 1e-10) { const dt = Math.min(left, pattern[i++ % pattern.length]); result.push(dt); left -= dt; }
  return result;
}

for (const interval of [.082, .1, .06, .025]) {
  test(`C01 automatic cadence is independent of 30/60/90/120 FPS and jitter (${interval}s)`, (t) => {
    const expected = 1 + Math.floor((10 + 1e-9) / interval);
    const counts = [30, 60, 90, 120].map(fps => runCadence(regular(fps), { interval }));
    counts.push(runCadence(irregular(), { interval }));
    t.diagnostic(JSON.stringify({ interval, fps: [30, 60, 90, 120, "irregular"], counts, expected }));
    for (const count of counts) assert.ok(Math.abs(count - expected) <= 1, `${count} shots, expected ${expected} ±1; all=${counts}`);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `counts=${counts}`);
  });
}

test('C01 actual fire path consumes ammo and invokes onShot at equal rates', () => {
  const counts = [30, 120].map(fps => runCadence(regular(fps, 2), { realFire: true }));
  assert.deepEqual(counts, [25, 25]);
});

test('C01 several shots can be due inside a single simulation step', () => {
  const gun = makeGun({ interval: .02 }); gun.setTrigger(true);
  gun.update(.05);
  assert.equal(gun.shots, 3);
  assert.ok(Math.abs(gun.current.cooldown - .01) < 1e-9);
});

test('C01 a long stall has bounded catch-up and leaves no debt for the next frame', () => {
  const gun = makeGun({ interval: .001 }); gun.setTrigger(true);
  gun.update(60);
  assert.ok(gun.shots <= 5, `unbounded burst: ${gun.shots}`);
  assert.ok(gun.current.cooldown >= 0);
  const before = gun.shots;
  gun.update(1/120);
  assert.ok(gun.shots - before <= 4);
});

test('C01 pausing simulation and releasing the trigger never bank shots', () => {
  const gun = makeGun(); gun.setTrigger(true);
  const before = gun.shots;
  // Paused game does not call Weapon.update. A zero-time step cannot fire.
  for (let i = 0; i < 100; i++) gun.update(0);
  assert.equal(gun.shots, before);
  gun.setTrigger(false); gun.update(.25);
  gun.setTrigger(true);
  assert.equal(gun.shots, before + 1);
  gun.update(1/120);
  assert.equal(gun.shots, before + 1);
});

for (const gate of ['reload', 'draw', 'sprint']) {
  test(`C01 ${gate} does not accumulate automatic-fire debt`, () => {
    const gun = makeGun(); gun.setTrigger(true);
    if (gate === 'reload') { gun.current.ammo = 2; gun.startReload(); }
    if (gate === 'draw') gun.drawRemaining = 5;
    if (gate === 'sprint') gun.sprintBlend = 1;
    gun.update(.05);
    assert.equal(gun.shots, 1);
    gun.current.reloading = false; gun.current.reloadRemaining = 0;
    gun.drawRemaining = 0; gun.sprintBlend = 0;
    gun.update(.25);
    assert.equal(gun.shots, 2, 'resuming should fire once, not replay blocked time');
  });
}

test('C01 semi-auto remains one shot per press, including a quick mobile tap', () => {
  const gun = makeGun({ auto: false });
  gun.setTrigger(true); gun.setTrigger(false);
  assert.equal(gun.shots, 1);
  gun.update(.25); gun.setTrigger(true); gun.update(.25);
  assert.equal(gun.shots, 2);
  gun.update(.25); assert.equal(gun.shots, 2);
  gun.setTrigger(false); gun.setTrigger(true); assert.equal(gun.shots, 3);
});

test('C01 empty magazine cannot underflow during catch-up', () => {
  const gun = makeGun({ interval: .01, ammo: 2 });
  gun.setTrigger(true); gun.update(.05);
  assert.equal(gun.shots, 2); assert.equal(gun.ammo, 0); assert.equal(gun.reloading, true);
});

test('C01 invalid or non-positive time never fires or corrupts cooldown', () => {
  const gun = makeGun(); gun.setTrigger(true);
  const cooldown = gun.current.cooldown;
  for (const dt of [NaN, Infinity, -1, 0]) gun.update(dt);
  assert.equal(gun.shots, 1); assert.equal(gun.current.cooldown, cooldown);
});

test('C01 global simulation cap prevents a pause-sized normal-rifle burst', () => {
  const gun = makeGun(); gun.setTrigger(true);
  stepSimulation(60, dt => gun.update(dt));
  assert.equal(gun.shots, 4); // t=0 plus .082, .164, .246, not 60 seconds of fire.
  const before = gun.shots; gun.update(1/120);
  assert.equal(gun.shots, before);
});

test('C01 synchronous weapon switch in a shot callback stops the old burst', () => {
  const gun = makeGun({ interval: .01 }); gun.setTrigger(true);
  const old = gun.current;
  gun.weapons.push({ ...old, id: 'pistol', auto: false, cooldown: 0, ammo: 12, mag: 12, draw: .32 });
  gun.buildViewModel = () => {};
  gun.fire = () => { gun.shots++; old.ammo--; old.cooldown = old.fireRate; gun.switchTo(1); };
  gun.update(.05);
  assert.equal(gun.shots, 2); assert.equal(gun.index, 1); assert.equal(gun.ammo, 12);
});

for (const auto of [false,true]) test(`last round between frames starts exactly one reload (auto=${auto})`,()=>{
  const gun=makeGun({auto,ammo:1,realFire:true});
  let cues=0; gun.onReload=()=>cues++;
  gun.setTrigger(true); gun.setTrigger(false);
  gun.update(1/60);
  assert.equal(gun.shots,1);
  assert.equal(gun.reloading,true);
  assert.equal(cues,1);
  gun.update(gun.current.reload);
  assert.equal(gun.ammo,1);
  assert.equal(gun.shots,1);
});

test('last round cannot reload a replacement weapon inside the shot callback',()=>{
  const gun=makeGun({ammo:1,realFire:true});
  gun.weapons.push({...gun.current,id:'pistol',ammo:0});
  gun.onShot=()=>{gun.index=1;};
  gun.setTrigger(true); gun.setTrigger(false);
  assert.equal(gun.reloading,false);
});

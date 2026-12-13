import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Enemy } from '../src/ai/EnemyManager.js';
import { findEnemyFromObject, firstVisibleEnemyHit } from '../src/player/Weapon.js';
import { AutoFire, pickAssistTarget, assistPull, assistSnap, assistTargetForEnemy } from '../src/player/AimAssist.js';
import { segmentBoxEntry } from '../src/core/collision.js';
import { PlayerAim } from '../src/player/PlayerAim.js';
import { ViewModeController } from '../src/player/ThirdPerson.js';

// Exercise the actual main-loop functions with real Three.js actors, raycasts,
// PlayerAim and AutoFire; input/trigger and surrounding application are faked.
const src = readFileSync(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
const excerpt = (a, b) => {
  const x = src.indexOf(a), y = src.indexOf(b, x);
  if (x < 0 || y < 0) throw Error('Missing main integration function: ' + a);
  return src.slice(x, y);
};
const targetsFn = excerpt('  function assistTargets() {', '\n  function rotateView(').replace(/\bstate\./g, '');
const mobileFn = excerpt('  function updateMobileAim(dt, frozen) {', '\n  syncGyroListener();').replace(/\bstate\./g, '');
const buildStep = new Function('ctx', `
  const { THREE, camera, player, weapon, world, enemyMgr, preferences, playerAim, autoFire,
    assistEye, pickAssistTarget, assistPull, assistSnap, assistTargetForEnemy, segmentBoxEntry, findEnemyFromObject } = ctx;
  let assistPick = null, assistLookT = 0, autoFiring = false, assistAimWas = false, fireHeld = false;
  let movePointerId = null, gameOver = false, gyroPending = { yaw: 0, pitch: 0 };
  const aimAssistOn = () => false, autoFireOn = () => true, aimSensitivityScale = () => 1;
  const rotateView = () => {};
  const assistLos = (eye, p) => world.colliders.every(b => segmentBoxEntry(eye,p,b) === null);
  function resetMobileAim() { assistPick=null; autoFire.reset(); if(autoFiring) {autoFiring=false; weapon.setTrigger(false);} }
  ${targetsFn}
  ${mobileFn}
  return updateMobileAim;
`);

function setup({colliders = [], mode = 'fpp'} = {}) {
  const camera = new THREE.PerspectiveCamera(); camera.rotation.order = 'YXZ'; camera.position.set(0,1.7,0);
  const scene = new THREE.Scene();
  const manager = { useDetailedBots: false, useRealZombies: false, useStylizedZombies: false };
  const enemy = new Enemy(scene, new THREE.Vector3(0,0,-10), manager, 'bot');
  const world = { colliders }, enemyMgr = { enemies: [enemy] }, otherTargets = [];
  const ray = new THREE.Raycaster();
  const player = { alive: true, crouchBlend: 0, mantling: false };
  const weapon = { current: { range: 30, scoped: false, auto: true }, aimHeld: false, aimBlend: 0,
    triggerDown: false, setTrigger(value) { this.triggerDown = value; } };
  const playerAim = new PlayerAim({ camera, viewMode: new ViewModeController(mode), colliders,
    raycastTarget: (o,d,r,n) => firstVisibleEnemyHit(ray, [...enemyMgr.enemies.filter(e => e.alive && e.team !== 'ally').map(e => e.group), ...otherTargets], o,d,r,n) });
  const autoFire = new AutoFire();
  const ctx = { THREE, camera, player, weapon, world, enemyMgr, preferences: {gyro: 'off'}, playerAim, autoFire,
    assistEye: {}, pickAssistTarget, assistPull, assistSnap, assistTargetForEnemy, segmentBoxEntry, findEnemyFromObject };
  ctx.input = { sprint: false };
  // main uses input as a lexical variable; make it visible to the fixture factory.
  const step = new Function('ctx', 'input', `return (${buildStep.toString()})(ctx);`)(ctx, ctx.input);
  return { enemy, camera, colliders, player, weapon, playerAim, autoFire, otherTargets, input: ctx.input, step };
}
const wall = () => ({ minX:-1,maxX:1,minY:1.6,maxY:1.9,minZ:-8.1,maxZ:-7.9 });

test('auto-fire does not start if real nominal shot hits cover although chest LOS is clear', () => {
  const f = setup({colliders:[wall()]}); f.step(.06, false); f.step(.06, false);
  assert.equal(f.weapon.triggerDown, false);
});
test('auto-fire still starts on a clear living enemy after its normal delay', () => {
  const f = setup(); f.step(.06, false); assert.equal(f.weapon.triggerDown, false); f.step(.06, false);
  assert.equal(f.weapon.triggerDown, true);
});
test('cover appearing in the shot path stops active auto-fire immediately', () => {
  const f = setup(); f.step(.06, false); f.step(.06, false); assert.equal(f.weapon.triggerDown, true);
  f.colliders.push(wall()); f.step(.01, false); assert.equal(f.weapon.triggerDown, false);
});
test('auto-fire does not acquire dead or allied actors', () => {
  for (const change of [e => e.alive = false, e => e.team = 'ally']) {
    const f = setup(); change(f.enemy); f.step(.2, false); assert.equal(f.weapon.triggerDown, false);
  }
});
test('a shootable barrel in front of an enemy is not treated as an auto-fire enemy', () => {
  const f = setup(); const barrel = new THREE.Mesh(new THREE.BoxGeometry(1,2,1), new THREE.MeshBasicMaterial());
  barrel.position.set(0,1,-5); barrel.userData.enemy = { alive: true }; f.otherTargets.push(barrel);
  f.step(.2, false); assert.equal(f.weapon.triggerDown, false);
});
test('scoped auto-fire still waits for scope readiness', () => {
  const f = setup(); f.weapon.current.scoped = true; f.weapon.scoped = false;
  f.step(.2, false); assert.equal(f.weapon.triggerDown, false);
  f.weapon.scoped = true; f.step(.11, false); assert.equal(f.weapon.triggerDown, true);
});
test('sprint or reload blocks active auto-fire immediately', () => {
  for (const block of [f => f.input.sprint = true, f => f.weapon.current.reloading = true]) {
    const f = setup(); f.step(.11, false); assert.equal(f.weapon.triggerDown, true);
    block(f); f.step(.01, false); assert.equal(f.weapon.triggerDown, false);
  }
});
test('third-person does not auto-fire when shoulder camera misses the enemy', () => {
  const f = setup({mode:'tpp'}); f.enemy.group.position.x = -.33; f.step(.11, false);
  assert.equal(f.playerAim.lastSolution?.shot.kind, 'range');
  assert.equal(f.weapon.triggerDown, false);
});
test('cover blocking both chest LOS and the shot stops auto-fire during release grace', () => {
  const f = setup(); f.step(.11, false); assert.equal(f.weapon.triggerDown, true);
  f.colliders.push({minX:-1,maxX:1,minY:0,maxY:3,minZ:-8.1,maxZ:-7.9});
  f.step(.01, false); assert.equal(f.weapon.triggerDown, false);
});
test('brief unobstructed loss of target retains release grace', () => {
  const f = setup(); f.step(.11, false); assert.equal(f.weapon.triggerDown, true);
  f.enemy.group.position.x = 5; f.step(.01, false);
  assert.equal(f.weapon.triggerDown, true); f.step(.13, false); assert.equal(f.weapon.triggerDown, false);
});
test('non-enemy shootable object stops auto-fire during release grace', () => {
  const f = setup(); f.step(.11, false); assert.equal(f.weapon.triggerDown, true);
  f.enemy.group.position.x = 5;
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
  barrel.position.set(0, 1, -5); barrel.userData.enemy = { alive: true }; f.otherTargets.push(barrel);
  f.step(.01, false); assert.equal(f.weapon.triggerDown, false);
});
test('ground in the nominal shot path stops auto-fire during release grace', () => {
  const f = setup(); f.step(.11, false); assert.equal(f.weapon.triggerDown, true);
  f.camera.rotation.x = -.5; f.step(.01, false); assert.equal(f.weapon.triggerDown, false);
});

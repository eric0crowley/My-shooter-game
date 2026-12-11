// v1.9.5 — per-frame allocation guards.
// The 1.9.4 audit listed two allocations that still ran every frame (a throwaway
// Vector3 and a cloned remote-player array) plus the string build inside the
// character LOD picker. Those are now scratch objects; these tests keep them out.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { NetworkPlayers } from '../src/net/NetworkPlayers.js';
import { updateCharacterLod } from '../src/characters/CharacterOptimizer.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFileSync(root + p, 'utf8');

// The frame body, sliced by line so the regexes cannot accidentally match a helper.
function animateFrameBody() {
  const lines = read('src/main.js').split('\n');
  const start = lines.findIndex(l => l.startsWith('function animateFrame('));
  assert.ok(start > 0, 'animateFrame is still there');
  let end = start;
  while (end < lines.length && lines[end] !== '}') end++;
  return lines.slice(start, end + 1).join('\n');
}

test('main.js & FrameLoop.js: the frame body allocates no Vector3, and its velocity scratch is module scope', () => {
  const src = read('src/main.js');
  const frameLoop = read('src/match/FrameLoop.js');
  assert.match(src, /^const visualVelocity = new THREE\.Vector3\(\);$/m, 'one shared scratch vector');
  const body = animateFrameBody();
  assert.ok(!/new THREE\.Vector3\(/.test(body), 'animateFrame must not build vectors');
  assert.ok(!/new THREE\.Vector3\(/.test(frameLoop), 'FrameLoop must not build vectors');
  assert.match(body, /visualVelocity\.set\(0, 0, 0\)/, 'the scratch is reset every frame');
  assert.match(frameLoop, /visualVelocity\.x \+= dxVisual/, 'still integrated from the sim');
});

test('main.js, FrameLoop.js & Glue.js: the LAN update gets the map iterator, not a cloned array', () => {
  const src = read('src/main.js');
  const frameLoop = read('src/match/FrameLoop.js');
  const glue = read('src/lan/Glue.js');
  assert.match(frameLoop, /networkPlayers\.update\(remotePlayerStates\.values\(\)/);
  assert.ok(!/networkPlayers\.update\(\[\.\.\.remotePlayerStates/.test(src));
  assert.ok(!/networkPlayers\.update\(\[\.\.\.remotePlayerStates/.test(frameLoop));
  assert.ok(!/\[getLocalPlayerState\(\), \.\.\.remotePlayerStates\.values\(\)\]/.test(src), 'roster is built without spreading the map');
  assert.ok(!/\[localState, \.\.\.remotePlayerStates\.values\(\)\]/.test(glue), 'Glue roster is built without spreading the map');
});

test('NetworkPlayers: update() keeps no per-frame Vector3/Set allocation', () => {
  const src = read('src/net/NetworkPlayers.js');
  const update = src.slice(src.indexOf('  update(playerStates, localId, dt) {'));
  const body = update.slice(0, update.indexOf('\n  clear() {') + 1);
  const fresh = body.match(/new THREE\.Vector3\(\)/g) || [];
  assert.equal(fresh.length, 1, 'the only fresh vector is the lazy per-actor velocity');
  assert.match(body, /if \(!actor\.vel\) actor\.vel = new THREE\.Vector3\(\);/, 'and it is created once per actor, not per frame');
  assert.ok(!/new Set\(/.test(body), 'the seen-set is reused');
  assert.match(body, /seen\.clear\(\)/);
  assert.match(body, /_netVel\.subVectors\(/, 'velocity reuses a scratch vector');
  assert.match(body, /actor\.prev\.copy\(/, 'prev is copied, not cloned');
});

test('NetworkPlayers: actors still follow, ignore the local id, and are dropped when gone', () => {
  const players = new NetworkPlayers(new THREE.Scene());
  assert.equal(players.update([], 'host', 1 / 60), undefined, 'update returns nothing and does not throw');
  const states = [
    { id: 'host', x: 5, y: 1.7, z: 5, yaw: 0, alive: true },   // local player: ignored
    { id: 'p2', x: 10, y: 1.7, z: 0, yaw: 1.2, alive: true },
  ];
  players.update(states, 'host', 1 / 60);
  const actor = players.actors.get('p2');
  assert.ok(actor, 'remote actor created');
  assert.equal(actor.initialized, true);
  assert.ok(Math.abs(actor.group.position.x - 10) < 1e-6, 'first state snaps into place');
  assert.equal(players.actors.has('host'), false, 'never renders the local player');

  // A second frame lerps toward the new position instead of snapping.
  players.update([{ id: 'p2', x: 20, y: 1.7, z: 0, yaw: 1.2, alive: true }], 'host', 1 / 60);
  const x = actor.group.position.x;
  assert.ok(x > 10 && x < 20, `lerped (x=${x})`);

  // Garbage states are skipped, not fatal.
  players.update([{ id: 'p3' }, { id: 'p4', x: NaN, y: 1.7, z: 0, yaw: 0 }, null], 'host', 1 / 60);
  assert.equal(players.actors.has('p3'), false);
  assert.equal(players.actors.has('p4'), false);

  // Vanished players are disposed.
  players.update([], 'host', 1 / 60);
  assert.equal(players.actors.size, 0, 'the reused seen-set still drops stale actors');
});

test('CharacterOptimizer: the LOD signature is numeric, not a built string', () => {
  const src = read('src/characters/CharacterOptimizer.js');
  assert.ok(!/const sig = root\.children\.length \+/.test(src), 'no per-call string signature');
  assert.match(src, /__lodSigCount/);
  assert.match(src, /__lodSigLast/);

  // Behaviour: swapping the model must still invalidate the cached mesh list.
  const rootGroup = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  rootGroup.add(mesh);
  const camera = new THREE.Vector3(0, 0, 0);
  const first = updateCharacterLod(rootGroup, camera);
  assert.equal(typeof first, 'number');
  rootGroup.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  assert.equal(typeof updateCharacterLod(rootGroup, camera), 'number', 'second call with a new child must not throw');
  assert.equal(rootGroup.__lodSigCount, 2);
});

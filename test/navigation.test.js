import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { Enemy } from '../src/ai/EnemyManager.js';
import { segmentIntersectsBox } from '../src/core/collision.js';

const cover = { minX: -3, maxX: 3, minZ: -1, maxZ: 1 };
test('navigation routes around cover with conservative corner clearance', () => {
  const nav = new NavigationGrid([cover], 20);
  const start = {x:0,z:-8}, goal = {x:0,z:8};
  const path = nav.findPath(start, goal);
  assert.ok(path.length > 0);
  let prev = start;
  for (const next of path) { assert.equal(segmentIntersectsBox(prev.x,prev.z,next.x,next.z,cover), false); prev=next; }
  assert.ok(path.some(p => Math.abs(p.x) >= 4));
});

test('blocked zombie goes around a wall and reaches the target instead of freezing', () => {
  const scene = new THREE.Scene();
  const manager = { navigation:new NavigationGrid([cover], 20), onKill() {}, spawnTracer() {} };
  const zombie = new Enemy(scene, new THREE.Vector3(0,0,-8), manager, 'zombie');
  const target = { alive:true, camera:{position:new THREE.Vector3(0,1.7,8)}, health:1000,
    damage(n) { this.health -= n; } };
  for (let i=0; i<600; i++) zombie.update(.05,target,[cover],20);
  const from=zombie.group.position;
  assert.ok(Math.hypot(from.x, from.z-8) < 2.5, `enemy stopped at ${from.x.toFixed(1)}, ${from.z.toFixed(1)}`);
  assert.ok(target.health<1000);
});

test('unreachable separated zones return an empty path', () => {
  const wall = { minX:-20, maxX:20, minZ:-1, maxZ:1 };
  const nav = new NavigationGrid([wall],20);
  assert.deepEqual(nav.findPath({x:0,z:-8},{x:0,z:8}), []);
});

test('arena obstacle layout has routes from enemy spawn lanes to the player', () => {
  const defs = [
    [-10,-10,4,4], [10,10,4,4], [12,-8,3,3], [-12,8,3,3], [0,0,6,2],
    [-8,14,3,6], [8,-14,3,6], [18,0,3,8], [-18,0,3,8], [0,18,8,3], [0,-18,8,3]
  ];
  const boxes = defs.map(([x,z,w,d]) => ({minX:x-w/2,maxX:x+w/2,minZ:z-d/2,maxZ:z+d/2}));
  const nav = new NavigationGrid(boxes,30);
  for (const [x,z] of [[-20,-20],[20,-20],[-22,0],[22,0],[0,-24],[-14,-14],[14,14]]) {
    assert.ok(nav.findPath({x,z},{x:-5,z:24}).length > 0, `no route from ${x},${z}`);
  }
});

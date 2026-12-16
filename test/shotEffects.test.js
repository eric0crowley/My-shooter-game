import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShotEffects } from '../src/player/ShotEffects.js';
import { segmentBoxEntry } from '../src/core/collision.js';

test('segment slab entry finds front surface, handles parallel rays and finite range',()=>{
  const box={minX:-1,maxX:1,minY:0,maxY:2,minZ:-6,maxZ:-4};
  const hit=segmentBoxEntry({x:0,y:1,z:0},{x:0,y:1,z:-10},box);
  assert.equal(hit.t,.4);assert.deepEqual(hit.normal,{x:0,y:0,z:1});
  assert.equal(segmentBoxEntry({x:2,y:1,z:0},{x:2,y:1,z:-10},box),null);
  assert.equal(segmentBoxEntry({x:0,y:1,z:0},{x:0,y:1,z:-3},box),null);
  assert.equal(segmentBoxEntry({x:0,y:1,z:-5},{x:0,y:1,z:-10},box).t,0);
});

test('impact sparks are bounded, expire, and clear without allocating new objects',()=>{
  const scene=new THREE.Scene(),fx=new ShotEffects(scene,8),points=fx.points;
  for(let i=0;i<25;i++)fx.impact({x:1,y:2,z:3},{x:0,y:0,z:1});
  assert.equal(fx.life.length,8);assert.equal(fx.points,points);assert.ok(fx.life.every(v=>v>0));
  fx.update(.4);assert.ok(fx.life.every(v=>v===0));
  for(let i=0;i<8;i++)assert.equal(fx.positions[i*3+1],-1000);
  fx.impact({x:0,y:0,z:0},{x:0,y:1,z:0});fx.clear();assert.ok(fx.life.every(v=>v===0));
});

test('armorHit and muzzleSmoke emit bounded cyan sparks/puffs and expire cleanly', () => {
  const scene = new THREE.Scene(), fx = new ShotEffects(scene, 24);
  fx.armorHit({ x: 1, y: 1.5, z: -4 }, { x: 0, y: 0, z: -1 }, { broken: false });
  assert.ok(fx.life.some(v => v > 0));
  fx.armorHit({ x: 1, y: 1.5, z: -4 }, { x: 0, y: 0, z: -1 }, { broken: true });
  assert.ok(fx.puffLife.some(v => v > 0));
  fx.muzzleSmoke({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 }, { quiet: false });
  assert.ok(fx.puffLife.some(v => v > 0));
  fx.update(0.5);
  assert.ok(fx.life.every(v => v === 0));
  assert.ok(fx.puffLife.every(v => v === 0));
  fx.dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { panFor, attenuate, occludedBy, spatialize, EAR } from '../src/audio/Spatial.js';

const listener = { x: 0, y: 0, z: 0 };

test('a sound to the right pans right, to the left pans left, ahead stays centred', () => {
  assert.ok(panFor({ x: 10, z: 0 }, listener, 0) > 0.9, 'east is hard right when looking north');
  assert.ok(panFor({ x: -10, z: 0 }, listener, 0) < -0.9);
  assert.equal(panFor({ x: 0, z: -10 }, listener, 0), 0, 'straight ahead');
  assert.equal(panFor({ x: 0, z: 10 }, listener, 0), 0, 'behind is centred in plain stereo');
});

test('panning follows the way the player is facing', () => {
  // facing east (yaw = +90°) makes the same eastern sound dead ahead
  const yaw = Math.PI / 2;
  assert.ok(Math.abs(panFor({ x: 10, z: 0 }, listener, yaw)) < 1e-6);
  assert.ok(panFor({ x: 0, z: -10 }, listener, yaw) > 0.9, 'now the northern sound is to the right');
});

test('very close sounds are not glued to one ear', () => {
  const near = panFor({ x: 0.2, z: 0 }, listener, 0, { spread: 2 });
  assert.ok(Math.abs(near) <= 1);
  assert.equal(panFor({ x: 0, z: 0 }, listener, 0), 0, 'no distance, no direction');
  assert.equal(panFor(null, listener, 0), 0);
});

test('distance fades a sound out, and stops fading past the range', () => {
  assert.equal(attenuate({ x: 3, z: 0 }, listener, { near: 6, range: 45 }), 1, 'close is full volume');
  const mid = attenuate({ x: 25, z: 0 }, listener, { near: 6, range: 45 });
  assert.ok(mid > 0 && mid < 0.5, `mid distance is quieter, got ${mid}`);
  assert.equal(attenuate({ x: 100, z: 0 }, listener, { near: 6, range: 45 }), 0, 'past the range is silent');
  assert.ok(attenuate({ x: 20, z: 0 }, listener) > attenuate({ x: 35, z: 0 }, listener), 'monotonic');
});

test('a wall between the shooter and your ears is detected, a low kerb is not', () => {
  const wall = { minX: -2, maxX: 2, minZ: 5, maxZ: 6, minY: 0, maxY: 3 };
  assert.equal(occludedBy({ x: 0, y: 0, z: 12 }, listener, [wall]), true);
  assert.equal(occludedBy({ x: 0, y: 0, z: -12 }, listener, [wall]), false, 'behind you is not blocked by it');
  const kerb = { minX: -2, maxX: 2, minZ: 2, maxZ: 3, minY: 0, maxY: 0.4 };
  assert.equal(occludedBy({ x: 0, y: 0, z: 12 }, listener, [kerb]), false, 'you hear over a kerb');
  const beam = { minX: -2, maxX: 2, minZ: 2, maxZ: 3, minY: 3, maxY: 4 };
  assert.equal(occludedBy({ x: 0, y: 0, z: 12 }, listener, [beam]), false, 'a roof beam above the ears is not a wall');
  assert.equal(occludedBy({ x: 0, y: 0, z: 12 }, listener, []), false);
});

test('spatialize muffles a blocked sound without silencing it', () => {
  const wall = { minX: -2, maxX: 2, minZ: 5, maxZ: 6, minY: 0, maxY: 3 };
  const open = spatialize({ x: 0, y: 0, z: 12 }, listener, 0, { colliders: [] });
  const blocked = spatialize({ x: 0, y: 0, z: 12 }, listener, 0, { colliders: [wall] });
  assert.equal(open.occluded, false);
  assert.equal(blocked.occluded, true);
  assert.ok(blocked.gain > 0 && blocked.gain < open.gain, 'audible but quieter behind the wall');
  assert.equal(blocked.silent, false);
  const far = spatialize({ x: 0, y: 0, z: 200 }, listener, 0);
  assert.equal(far.silent, true, 'past the range nothing plays at all');
  assert.equal(EAR, 1.6);
});

test('nearby sounds stay on the correct side for wide spreads',()=>{
  for(const x of [.1,1,2,3]){
    const pan=panFor({x,z:0},listener,0,{spread:2});
    assert.ok(pan>0 && pan<=1);
    assert.equal(pan,-panFor({x:-x,z:0},listener,0,{spread:2}));
  }
});

test('occlusion follows the current floor and checks intervening slabs',()=>{
  const wall={minX:-1,maxX:1,minZ:4,maxZ:5,minY:8,maxY:11};
  const slab={minX:-5,maxX:5,minZ:-5,maxZ:5,minY:6,maxY:6.3};
  const top={x:0,y:8,z:0};
  assert.ok(occludedBy({x:0,y:8,z:10},top,[wall]));
  assert.ok(occludedBy(top,listener,[slab]));
  assert.equal(occludedBy({x:0,y:8,z:10},top,[slab]),false);
  assert.equal(attenuate({x:0,y:46,z:0},listener),0);
});

test('a camera supplied at ear height is not lifted into the ceiling',()=>{
  const ceiling={minX:-5,maxX:5,minZ:-5,maxZ:5,minY:2.5,maxY:3.5};
  const mix=spatialize({x:3,y:0,z:0},{x:0,y:1.7,z:0},0,{colliders:[ceiling],listenerLift:0});
  assert.equal(mix.occluded,false);
});

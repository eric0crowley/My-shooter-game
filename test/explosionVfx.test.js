import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ExplosionEffects } from '../src/combat/ExplosionVfx.js';
import { ExplosionEffects as ReExported } from '../src/combat/Explosives.js';

// three.js objects (Points, BufferGeometry, DataTexture, lights) all work without a WebGL context, so
// the whole effect can be stepped frame by frame in node. This is what a headless test can prove:
// particles exist, they end up where they should, and everything is switched off again afterwards.
function fixture(tier = 'high') {
  const scene = new THREE.Scene();
  const fx = new ExplosionEffects(scene, { tier, capacity: 3, viewport: () => ({ height: 900, fov: 62 }) });
  return { scene, fx };
}

const live = (fx, kind) => fx.layers[kind].geometry.drawRange.count;

test('the explosion module is reachable through the old import path', () => {
  assert.equal(ReExported, ExplosionEffects);
});

test('a spawned blast produces embers, smoke and sparks', () => {
  const { fx } = fixture('high');
  fx.spawn({ x: 0, y: 0.7, z: 0 }, 6);
  for (let i = 0; i < 12; i++) fx.update(1 / 60); // 0.2 s: the flash is over and the plume is up
  assert.ok(live(fx, 'fire') > 20, `embers: ${live(fx, 'fire')}`);
  assert.ok(live(fx, 'smoke') > 0, 'smoke starts a moment after the flash');
  assert.ok(live(fx, 'sparks') > 5, `sparks: ${live(fx, 'sparks')}`);
  const pts = fx.layers.fire;
  assert.ok(pts.points.visible, 'the ember layer is drawn');
  assert.ok(pts.size[0] > 0 && pts.alpha[0] > 0, 'first ember has a size and an opacity');
  assert.ok(pts.alpha[0] <= 1);
});

test('particles stay inside the buffers even when blasts overlap', () => {
  const { fx } = fixture('high');
  for (let i = 0; i < 6; i++) fx.spawn({ x: i, y: 0.7, z: 0 }, 8);
  fx.update(1 / 60);
  for (const kind of ['fire', 'smoke', 'sparks']) {
    const layer = fx.layers[kind];
    assert.ok(layer.geometry.drawRange.count <= layer.capacity, `${kind} overflowed its buffer`);
    assert.ok(fx.blasts.length <= 3, 'old blasts are recycled, not accumulated');
  }
});

test('a low-end phone draws fewer particles than a flagship', () => {
  const counts = {};
  for (const tier of ['low', 'high']) {
    const { fx } = fixture(tier);
    fx.spawn({ x: 0, y: 0.7, z: 0 }, 6);
    for (let i = 0; i < 12; i++) fx.update(1 / 60);
    counts[tier] = live(fx, 'fire');
  }
  assert.ok(counts.low < counts.high, `low ${counts.low} should be below high ${counts.high}`);
  assert.ok(counts.low > 10, 'but the explosion must still read as an explosion');
});

test('debris spreads away from the blast and rises', () => {
  const { fx } = fixture('high');
  fx.spawn({ x: 0, y: 0.7, z: 0 }, 6);
  const spreadAt = () => {
    const layer = fx.layers.fire;
    let maxR = 0, maxY = 0;
    for (let i = 0; i < layer.geometry.drawRange.count; i++) {
      maxR = Math.max(maxR, Math.hypot(layer.position[i * 3], layer.position[i * 3 + 2]));
      maxY = Math.max(maxY, layer.position[i * 3 + 1]);
    }
    return { maxR, maxY };
  };
  fx.update(1 / 60);
  const early = spreadAt();
  for (let i = 0; i < 18; i++) fx.update(1 / 60);
  const late = spreadAt();
  assert.ok(late.maxR > early.maxR, 'the fireball expands');
  assert.ok(late.maxY > 0.9, 'and climbs above the detonation point');
});

test('the flash and the dust ring fade out quickly', () => {
  const { fx } = fixture('high');
  fx.spawn({ x: 0, y: 0.7, z: 0 }, 6);
  fx.update(1 / 60);
  assert.ok(fx.flash.visible && fx.flash.material.opacity > 0);
  assert.ok(fx.ring.visible && fx.ring.material.opacity > 0);
  const earlyScale = fx.ring.scale.x;
  for (let i = 0; i < 20; i++) fx.update(1 / 60);
  assert.ok(fx.ring.scale.x > earlyScale, 'the ring is pushed outward');
  for (let i = 0; i < 40; i++) fx.update(1 / 60);
  assert.equal(fx.flash.visible, false);
  assert.equal(fx.ring.visible, false);
});

test('the light comes on with the blast and goes out', () => {
  const { fx } = fixture('high');
  fx.spawn({ x: 2, y: 0.7, z: -3 }, 6);
  fx.update(1 / 60);
  assert.ok(fx.light.intensity > 20, 'the blast lights the scene');
  assert.ok(Math.abs(fx.light.position.x - 2) < 1e-6, 'from where it happened');
  for (let i = 0; i < 40; i++) fx.update(1 / 60);
  assert.equal(fx.light.intensity, 0);
});

test('the scorch mark stays on the floor long after the fire is gone', () => {
  const { fx } = fixture('high');
  fx.spawn({ x: 0, y: 0.7, z: 0 }, 6);
  for (let i = 0; i < 120; i++) fx.update(1 / 60);
  const scorch = fx.scorchPool[0];
  assert.ok(scorch.mesh.visible, 'still scorched two seconds later');
  assert.ok(scorch.mesh.position.y < 0.1, 'and it lies on the ground');
  for (let i = 0; i < 700; i++) fx.update(1 / 60);
  assert.equal(scorch.mesh.visible, false, 'but not forever');
});

test('after a few seconds nothing is drawn at all, and clear() wipes everything', () => {
  const { fx } = fixture('high');
  fx.spawn({ x: 0, y: 0.7, z: 0 }, 6);
  for (let i = 0; i < 6 * 60; i++) fx.update(1 / 60);
  for (const kind of ['fire', 'smoke', 'sparks']) assert.equal(live(fx, kind), 0, `${kind} still alive`);
  fx.spawn({ x: 0, y: 0.7, z: 0 }, 6);
  fx.update(1 / 60);
  assert.ok(live(fx, 'fire') > 0);
  fx.clear();
  assert.equal(live(fx, 'fire'), 0);
  assert.equal(fx.light.intensity, 0);
  assert.equal(fx.flash.visible, false);
});

test('point size scales with the drawing buffer so the effect looks the same on any screen', () => {
  const scene = new THREE.Scene();
  const small = new ExplosionEffects(scene, { tier: 'high', viewport: () => ({ height: 540, fov: 62 }) });
  const large = new ExplosionEffects(new THREE.Scene(), { tier: 'high', viewport: () => ({ height: 1440, fov: 62 }) });
  assert.ok(large.sizeScale() > small.sizeScale() * 2.5);
  small.spawn({ x: 0, y: 0.7, z: 0 }, 6);
  small.update(1 / 60);
  assert.ok(small.layers.fire.points.material.uniforms.uSizeScale.value > 0);
});

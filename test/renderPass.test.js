import test from 'node:test';
import assert from 'node:assert/strict';
import { renderWorldPasses } from '../src/render/WorldPasses.js';

function fixture(throwAt = 0) {
  const bg = {}, fog = {}, scene = { background: bg, fog };
  const calls = [];
  const renderer = { autoClear: true, shadowMap: { autoUpdate: true },
    info: { reset() { calls.push('reset'); } },
    clearDepth() { calls.push('depth'); },
    render(s, camera) { calls.push(camera); if (calls.filter(x => x === 'world' || x === 'view').length === throwAt) throw new Error('render'); }
  };
  return { scene, renderer, bg, fog, calls };
}
test('world and view pass preserve order and restore shared renderer/scene state', () => {
  const f = fixture(); renderWorldPasses(f.renderer, f.scene, 'world', 'view', true);
  assert.deepEqual(f.calls, ['reset', 'world', 'depth', 'view']);
  assert.equal(f.scene.background, f.bg); assert.equal(f.scene.fog, f.fog);
  assert.equal(f.renderer.autoClear, true); assert.equal(f.renderer.shadowMap.autoUpdate, true);
});
test('throwing view pass restores background, fog and renderer flags before propagating', () => {
  const f = fixture(2);
  assert.throws(() => renderWorldPasses(f.renderer, f.scene, 'world', 'view', true), /render/);
  assert.equal(f.scene.background, f.bg); assert.equal(f.scene.fog, f.fog);
  assert.equal(f.renderer.autoClear, true); assert.equal(f.renderer.shadowMap.autoUpdate, true);
});
test('nondefault renderer flags are preserved, not forced to true', () => {
  const f = fixture(); f.renderer.autoClear = false; f.renderer.shadowMap.autoUpdate = false;
  renderWorldPasses(f.renderer, f.scene, 'world', 'view', true);
  assert.equal(f.renderer.autoClear, false); assert.equal(f.renderer.shadowMap.autoUpdate, false);
});
test('hidden viewmodel skips second pass; world failure never clears depth', () => {
  const f = fixture(); renderWorldPasses(f.renderer, f.scene, 'world', 'view', false);
  assert.deepEqual(f.calls, ['reset', 'world']);
  const bad = fixture(1);
  assert.throws(() => renderWorldPasses(bad.renderer, bad.scene, 'world', 'view', true), /render/);
  assert.deepEqual(bad.calls, ['reset', 'world']);
});
test('clearDepth exception also rolls back every temporary render setting', () => {
  const f = fixture(); f.renderer.clearDepth = () => { throw new Error('depth'); };
  assert.throws(() => renderWorldPasses(f.renderer, f.scene, 'world', 'view', true), /depth/);
  assert.equal(f.scene.background, f.bg); assert.equal(f.scene.fog, f.fog);
  assert.equal(f.renderer.autoClear, true); assert.equal(f.renderer.shadowMap.autoUpdate, true);
});

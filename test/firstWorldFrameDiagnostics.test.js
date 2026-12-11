import test from 'node:test';
import assert from 'node:assert/strict';
import { BootDiagnostics } from '../src/core/BootDiagnostics.js';
import { createFrameRunner } from '../src/match/FrameLoop.js';

// Execute the actual production draw wrapper with fake GPU calls: no source
// regex can tell us that a RETURN marker did not precede a failed render.
function fixture(draw) {
  const d = new BootDiagnostics();
  const state = { firstWorldFramePending: true };
  const runner = createFrameRunner({
    state,
    deps: {
      bootDiagnostics: d,
      renderWorldPasses: draw,
      renderer: {},
      scene: {},
      camera: {},
      viewCamera: {},
      weapon: { view: { visible: true } },
      decalProbe: null,
      decals: null,
    },
  });
  return { d, render: runner.renderWorldAndViewmodel };
}

test('actual first world draw records return only after successful render, just once', () => {
  const order = [];
  const f = fixture(() => { order.push(f.d.lastStage); });
  f.render();
  f.render();
  assert.deepEqual(f.d.snapshot().events.map(e => e.stage), ['first-world-render-enter', 'first-world-render-return']);
  assert.deepEqual(order, ['first-world-render-enter', 'first-world-render-return']);
});

test('actual first world draw propagates a render fault without a false return checkpoint', () => {
  const error = Error('GPU submit failed');
  const f = fixture(() => { throw error; });
  assert.throws(() => f.render(), error);
  assert.deepEqual(f.d.snapshot().events.map(e => e.stage), ['first-world-render-enter']);
});

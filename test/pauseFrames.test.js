import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PauseFrameGate } from '../src/render/PauseFrameGate.js';
test('paused world draws once, not at the active game frame rate', () => {
  const gate = new PauseFrameGate();
  assert.equal(gate.tick(true, 844, 390), true);
  for (let i = 0; i < 120; i++) assert.equal(gate.tick(true, 844, 390), false);
});
test('resume always draws and the next pause gets its own fresh image', () => {
  const gate = new PauseFrameGate(); gate.tick(true, 640, 360);
  for (let i = 0; i < 3; i++) assert.equal(gate.tick(false, 640, 360), true);
  assert.equal(gate.tick(true, 640, 360), true);
  assert.equal(gate.tick(true, 640, 360), false);
});
test('rotation and explicit GPU recovery invalidation each redraw exactly once', () => {
  const gate = new PauseFrameGate(); gate.tick(true, 844, 390);
  assert.equal(gate.tick(true, 390, 844), true);
  assert.equal(gate.tick(true, 390, 844), false);
  gate.invalidate(); assert.equal(gate.tick(true, 390, 844), true);
  assert.equal(gate.tick(true, 390, 844), false);
});
test('integration gates only visible pause, after audio pause and before simulation/render', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const ctxSrc = readFileSync(new URL('../src/match/ContextAndShadows.js', import.meta.url), 'utf8');
  const frame = main.slice(main.indexOf('function animateFrame('));
  assert.match(frame, /pauseFrameGate.tick\(!running && !gameOver && pauseScreen.style.display !== 'none', window.innerWidth, window.innerHeight\)/);
  assert.ok(frame.indexOf('ambience.setPaused') < frame.indexOf('pauseFrameGate.tick'));
  assert.ok(frame.indexOf('pauseFrameGate.tick') < frame.indexOf('stepSimulation('));
  assert.match(ctxSrc, /restored: \(\) => \{\s*pauseFrameGate\.invalidate\(\)/);
});

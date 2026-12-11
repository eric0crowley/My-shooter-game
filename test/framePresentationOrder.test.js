import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
const frame = frameLoop.slice(frameLoop.indexOf('function presentFrame('));
function at(s) { const i = frame.indexOf(s); assert.ok(i >= 0, `missing frame stage ${s}`); return i; }

test('C09 TPP pose and current camera boom update before this frame renders', () => {
  assert.ok(at('const off = playerAim.prepare(') < at('camera.position.add(tppOffset)'));
  assert.ok(at('playerBodyCtl.update(elapsed') < at('else renderWorldAndViewmodel()'));
});
test('C09 skin-specific FPP hands are updated before rendering, not one frame after', () => {
  assert.ok(at('updateFppArms(elapsed);') < at('else renderWorldAndViewmodel()'));
  assert.ok(at('const off = playerAim.prepare(') < at('updateFppArms(elapsed);'));
});
test('C09 contact shadows use the current pose before rendering', () => {
  assert.ok(at('blobShadows.update(blobShadowSources())') < at('else renderWorldAndViewmodel()'));
});
test('C09 render-only camera offsets are still removed after the draw', () => {
  assert.ok(at('camera.position.add(tppOffset)') < at('else renderWorldAndViewmodel()'));
  assert.ok(at('else renderWorldAndViewmodel()') < at('camera.position.sub(tppOffset)'));
  assert.ok(at('camera.position.sub(tppOffset)') < at('updatePerfStatsOverlay('));
});
test('camera fallback visibility is committed after the current view-mode solution', () => {
  assert.ok(at('const off = playerAim.prepare(') < at('weapon.view.visible = !scoped'));
  assert.ok(at('weapon.view.visible = !scoped') < at('else renderWorldAndViewmodel()'));
});
test('final camera safety includes cosmetic offsets and is reverted after draw', () => {
  assert.ok(at('camera.position.add(tppOffset)') < at('constrainCamera(renderEye, camera.position'));
  assert.ok(at('camera.position.y += viewDYPos') < at('constrainCamera(renderEye, camera.position'));
  assert.ok(at('constrainCamera(renderEye, camera.position') < at('else renderWorldAndViewmodel()'));
  assert.ok(at('else renderWorldAndViewmodel()') < at('camera.position.sub(renderSafetyOffset)'));
});

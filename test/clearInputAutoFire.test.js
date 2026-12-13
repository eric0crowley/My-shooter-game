import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Exercise the real reset functions and their ordering with the same hold-button
// release semantics as the touch fire binding, without relying on a device.
const source = readFileSync(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
function block(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `missing source block ${start}`);
  return source.slice(a, b);
}
const code = block('  function clearInput() {', '\n  function updateMobileAim(').replace(/\bstate\./g, '') + '\n' +
  block('  function resetMobileAim() {', '\n  function clearInput(');

for (const manualHeld of [false, true]) {
  test(`clearInput disables automatic fire when manual touch is ${manualHeld ? 'held' : 'not held'}`, () => {
    let trigger = true, resets = 0;
    const weapon = {setTrigger(v) {trigger = v;}, setAim() {}};
    const ctx = {input:{}, weapon, movePointerId:7, moveStickMag:1, lookPointerId:9, previousLookPoint:{},
      crouchToggle:true, sprintHeld:true, sprintToggle:true, sprintCtl:{}, resetSprintControl(){},
      document:{body:{classList:{remove(){}}},getElementById(){return {setAttribute(){}}}},
      moveKnob:{style:{}}, assistPick:{}, assistLookT:1, autoFire:{reset(){resets++;}}, gyroPending:{},
      autoFiring:true, fireHeld:manualHeld, heldButtonResets:[], touchSprintBtn:{setAttribute(){}}};
    ctx.heldButtonResets.push(() => {ctx.fireHeld=false; ctx.weapon.setTrigger(ctx.autoFiring);});
    vm.runInNewContext(code + '\nclearInput();',ctx);
    assert.equal(ctx.autoFiring,false,'automatic trigger state must be cleared');
    assert.equal(trigger,false,'held-button release must not reactivate trigger');
    assert.equal(ctx.fireHeld,false);assert.equal(resets,1);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { ZombieAudio } from '../src/audio/ZombieAudio.js';
const e = (x, kind='zombie', alive=true) => ({kind,alive,group:{position:{x,z:0}}});
test('zombie calls require nearby living zombies and are rate-limited', () => {
  const calls=[]; const audio=new ZombieAudio((pos,d) => calls.push([pos.x,d]), () => 0);
  const listener={x:0,z:0};
  audio.update(2,[e(1,'bot'),e(2,'zombie',false),e(30)],listener);
  assert.deepEqual(calls,[]);
  audio.update(1,[e(10),e(4)],listener);
  assert.deepEqual(calls,[[4,4]]);
  audio.update(3,[e(4)],listener); assert.equal(calls.length,1);
  audio.update(1,[e(4)],listener); assert.equal(calls.length,2);
});
test('zero simulation time does not advance vocalization timer', () => {
  let calls=0; const audio=new ZombieAudio(() => calls++,()=>0);
  audio.update(0,[e(2)],{x:0,z:0}); assert.equal(calls,0);
  audio.update(1.4,[e(2)],{x:0,z:0}); assert.equal(calls,0);
  audio.update(.2,[e(2)],{x:0,z:0}); assert.equal(calls,1);
});

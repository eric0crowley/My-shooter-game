import test from 'node:test';
import assert from 'node:assert/strict';
import {PerformanceMeter} from '../src/core/PerformanceMeter.js';
test('FPS meter uses real elapsed time instead of capped simulation time',()=>{
  const m=new PerformanceMeter();const render={calls:25,triangles:1000};
  assert.equal(m.frame(.5,render),null);
  assert.deepEqual(m.frame(.5,render),{fps:2,calls:25,triangles:1000});
  assert.equal(m.frame(NaN,render),null);m.reset();assert.equal(m.frames,0);
});

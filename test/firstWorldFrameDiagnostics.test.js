import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BootDiagnostics } from '../src/core/BootDiagnostics.js';

// Execute the actual production draw wrapper with fake GPU calls: no source
// regex can tell us that a RETURN marker did not precede a failed render.
const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const drawSource=main.slice(main.indexOf('let firstWorldFramePending = true;'),main.indexOf('\nconst clock ='));
function fixture(draw) {
  const d=new BootDiagnostics();
  const make=new Function('bootDiagnostics','renderWorldPasses','renderer','scene','camera','viewCamera','weapon','decalProbe','decals',drawSource+'\nreturn renderWorldAndViewmodel;');
  return {d,render:make(d,draw,{}, {}, {}, {}, {view:{visible:true}},null,null)};
}
test('actual first world draw records return only after successful render, just once',()=>{
  const order=[];const f=fixture(()=>{order.push(f.d.lastStage)});
  f.render();f.render();
  assert.deepEqual(f.d.snapshot().events.map(e=>e.stage),['first-world-render-enter','first-world-render-return']);
  assert.deepEqual(order,['first-world-render-enter','first-world-render-return']);
});
test('actual first world draw propagates a render fault without a false return checkpoint',()=>{
  const error=Error('GPU submit failed');const f=fixture(()=>{throw error});
  assert.throws(()=>f.render(),error);
  assert.deepEqual(f.d.snapshot().events.map(e=>e.stage),['first-world-render-enter']);
});

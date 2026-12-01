import test from 'node:test';
import assert from 'node:assert/strict';
import {stepSimulation} from '../src/core/SimulationTime.js';

test('slow frames advance their elapsed time in safe, limited substeps',()=>{
  let steps=[];const advanced=stepSimulation(.2,dt=>steps.push(dt));
  assert.equal(steps.length,4);assert.ok(steps.every(dt=>dt<=.05));assert.ok(Math.abs(advanced-.2)<1e-9);
});
test('long stalls are capped and invalid times never step backwards',()=>{
  let count=0;const advanced=stepSimulation(8,()=>{count++});
  assert.equal(count,5);assert.equal(advanced,.25);
  assert.equal(stepSimulation(-1,()=>{throw Error('negative');}),0);
  assert.equal(stepSimulation(NaN,()=>{throw Error('NaN');}),0);
});
test('simulation stops further substeps when the game ends',()=>{
  let n=0;stepSimulation(.2,()=>{n++;return false});assert.equal(n,1);
});

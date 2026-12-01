import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseFairSpawn } from '../src/ai/EnemyManager.js';
const player=(x,z,alive=true)=>({alive,camera:{position:{x,z}}});
test('spawn selection avoids every living player, not just host',()=>{
  const spawns=[{x:1,z:1},{x:30,z:0},{x:15,z:30}];
  const selected=chooseFairSpawn(spawns,[player(0,0),player(30,0)],()=>0);
  assert.deepEqual(selected,{x:15,z:30});
});
test('when all spawn points are near a player, select the least dangerous',()=>{
  const spawns=[{x:2,z:0},{x:8,z:0},{x:11,z:0}];
  assert.equal(chooseFairSpawn(spawns,player(0,0)),spawns[2]);
});
test('dead players do not reserve a spawn point',()=>{
  const spawns=[{x:0,z:0},{x:30,z:0}];
  assert.equal(chooseFairSpawn(spawns,[player(0,0,false),player(30,0)],()=>0),spawns[0]);
});

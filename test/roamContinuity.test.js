import test from 'node:test';
import assert from 'node:assert/strict';
import { BrDirector } from '../src/ai/BrBots.js';
import { FfaDirector } from '../src/ai/FfaBots.js';
import { TeamDirector } from '../src/ai/TeamBots.js';

function fixture(Type) {
  const director=Object.assign(Object.create(Type.prototype),{
    state:{phase:'live'},br:{phase:'live'},m:{elapsed:12},points:[],centre:{x:0,z:0},
    loot:[],reviveGoalFor:()=>null,
    // End the tick before combat so only the director clock is exercised.
    tryEvadeHazard:()=>true,
  });
  const bot={slot:1,brHasWeapon:true,group:{position:{x:1,y:0,z:2}},goal:{x:1,z:2,hold:true},goalAge:0,goalHeld:0};
  return {director,bot};
}
for(const Type of [BrDirector,FfaDirector,TeamDirector]) {
  for(const hz of [30,60,90,120]) test(`${Type.name} patrol ages exactly once at ${hz}Hz`,()=>{
    const {director,bot}=fixture(Type);
    const tick=()=>director.stepBot(bot,1/hz,null,[],120);
    for(let i=0;i<hz;i++) tick();
    assert.ok(Math.abs(bot.goalAge-1)<1e-6);
    assert.ok(Math.abs(bot.goalHeld-1)<1e-6);
    bot.group.position.x=12;
    tick();
    assert.equal(bot.goalHeld,0);
    bot.group.position.x=1;
    const old=bot.goal;
    for(let i=0;i<4*hz;i++) tick();
    if(Type!==TeamDirector) assert.notEqual(director.goalFor(bot),old);
  });
}
test('BR idle watch never reads a concealed enemy position',()=>{
  const {director,bot}=fixture(BrDirector);
  director.opponentsOf=()=>[{pos:{x:75,z:55}}];
  assert.deepEqual(director.watchPoint(bot),director.centre);
  bot.heard={x:2,z:3,at:11};
  assert.deepEqual(director.watchPoint(bot),{x:2,z:3});
  bot.lastKnownPlayer={x:4,z:8,at:10};
  assert.deepEqual(director.watchPoint(bot),{x:4,z:8});
  director.m.elapsed=24;
  assert.deepEqual(director.watchPoint(bot),director.centre);
});

test('BR patrol abandons consumed pickups and keeps distant landmarks within the safe ring',()=>{
  const {director,bot}=fixture(BrDirector);
  director.points=[{x:120,z:80}];
  director.storm={snapshot:()=>({center:{x:0,z:0},radius:8,state:'wait'}),contains:(x,z)=>Math.hypot(x,z)<=8};
  bot.goal.pickup={active:false};
  const goal=director.goalFor(bot);
  assert.equal(goal.pickup,undefined);
  assert.ok(director.storm.contains(goal.x,goal.z));
});

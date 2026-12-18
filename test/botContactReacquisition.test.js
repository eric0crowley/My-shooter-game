import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Enemy } from '../src/ai/EnemyManager.js';
import { SndDirector } from '../src/ai/SndBots.js';
import { TeamDirector } from '../src/ai/TeamBots.js';

function practice() {
  let shots = 0;
  const m = { botDifficulty: 'normal', spawnTracer() { shots++; }, useDetailedBots: false };
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(), m, 'bot');
  bot.moveToward = () => {}; bot.attackCooldown = 0;
  const player = { alive: true, camera: { position: new THREE.Vector3(0, 1.7, 10) }, damage() {} };
  const step = n => { for (let i=0;i<n;i++) bot.update(.05, player, [], 200); };
  return { bot, player, step, shots: () => shots };
}
for (const z of [30, 80]) test(`practice bot forgets sustained contact outside ${z === 30 ? 'shooting' : 'detection'} range and reacts again`, () => {
  const f = practice(); f.step(30); assert.equal(f.bot.inContact, true);
  f.player.camera.position.z = z; f.step(30);
  assert.equal(f.bot.inContact, false);
  f.bot.attackCooldown = 0; const before = f.shots();
  f.player.camera.position.z = 10; f.step(1);
  assert.ok(f.bot.reactionLeft > 0); assert.equal(f.shots(), before);
});
test('practice bot keeps brief interruptions from resetting reaction', () => {
  const f = practice(); f.step(30); f.player.camera.position.z = 30; f.step(10);
  assert.equal(f.bot.inContact, true); f.player.camera.position.z = 10; f.step(1);
  assert.equal(f.bot.inContact, true); assert.equal(f.bot.lostContact, 0);
});
test('practice bot forgets a target that remains dead or absent', () => {
  const f = practice(); f.step(30); f.player.alive = false; f.step(30);
  assert.equal(f.bot.inContact, false);
});
for (const Director of [SndDirector, TeamDirector]) test(`${Director.name} does not add separate short contact losses together`, () => {
  const bot = { alive:true, team:'enemy', slot:4, group:new THREE.Group(), inContact:true, lostContact:0,
    reactionLeft:0, contactTime:3, attackCooldown:99, sndRetarget:999, strafeT:1, strafeDir:0, speed:0, shootRange:22, detectRange:30 };
  const player = {alive:true, camera:{position:new THREE.Vector3(0,1.7,5)}, damage(){}};
  const target = {pos:player.camera.position, isPlayer:true, player};
  const d = Object.create(Director.prototype);
  Object.assign(d,{m:{elapsed:1, botDifficulty:'normal', spawnTracer(){}}, state:{phase:'live', cancelPlant(){},cancelDefuse(){}},
    goalFor:()=>({x:0,z:0,hold:true}), watchPoint:()=>({x:0,z:10})});
  const step = (hasTarget, n) => {bot.sndTarget = hasTarget ? target : null; for(let i=0;i<n;i++) d.stepBot(bot,.05,player,[],50);};
  step(false,14); assert.equal(bot.inContact,true);
  step(true,1); assert.equal(bot.lostContact,0);
  step(false,14); assert.equal(bot.inContact,true);
  step(false,12); assert.equal(bot.inContact,false);
});

test('practice: crossing into range during navigation cannot skip acquisition',()=>{
  const f=practice();
  f.player.camera.position.z=f.bot.shootRange+.05;
  f.bot.navigateToward=()=>{f.bot.group.position.z+=.1;};
  f.step(1);
  assert.equal(f.shots(),0);
  f.step(1);
  assert.ok(f.bot.reactionLeft>0);
  assert.equal(f.shots(),0);
});

test('practice: visible teammate beats nearer hidden player; changing actor costs reaction',()=>{
  const f=practice();
  const other={alive:true,camera:{position:new THREE.Vector3(5,1.7,12)},damage(){}};
  const players=[f.player,other];
  const wall=[{minX:-.5,maxX:.5,minY:0,maxY:3,minZ:4,maxZ:5}];
  for(let i=0;i<30;i++) f.bot.update(.05,players,wall,50);
  assert.ok(f.shots()>0);
  const before=f.shots();
  other.alive=false;f.bot.attackCooldown=0;
  f.bot.update(.05,players,[],50);
  assert.equal(f.shots(),before);
  assert.ok(f.bot.reactionLeft>0);
  assert.equal(f.bot.targetSpeed,0);
});

test('training pursues sight and audible clues, never live silent coordinates behind cover',async()=>{
  const {hearPractice}=await import('../src/ai/PracticeSearch.js');
  const {bot,player,shots}=practice();
  const m=bot.manager;
  Object.assign(m,{mode:'training',elapsed:0,enemies:[bot],practiceSpawn:{x:-5,z:20},spawns:[{x:8,z:8,y:0}]});
  const wall=[{minX:-20,maxX:20,minY:0,maxY:4,minZ:2,maxZ:3}];
  let goal;
  bot.navigateToward=p=>{goal=[p.x,p.z];};
  const tick=(boxes=wall)=>bot.update(.05,player,boxes,50);
  tick();assert.deepEqual(goal,[-5,20]);
  tick([]);
  player.camera.position.set(9,1.7,12);m.elapsed=1;tick();
  assert.deepEqual(goal,[0,10]);
  assert.equal(hearPractice(m,player.camera.position,'shot',{suppressed:true}),0);
  assert.equal(hearPractice(m,player.camera.position,'shot',{}),1);
  player.camera.position.x=13;tick();assert.deepEqual(goal,[9,12]);
  m.elapsed=6;tick();assert.deepEqual(goal,[-5,20]);
  assert.equal(shots(),0);
});

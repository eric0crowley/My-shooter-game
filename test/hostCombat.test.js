import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { processHostLanMessage } from '../src/lan/Glue.js';
import { BallisticSystem } from '../src/combat/Ballistics.js';

function fixture(weapon='rifle') {
  const hits=[],throws=[];
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(3,3,.5));
  mesh.position.set(0,1.7,-8);
  mesh.userData.enemy={alive:true,takeDamage(n){assert.equal(ctx.remoteDamage,true);hits.push(n);}};
  const shooter={x:0,y:1.7,z:0,yaw:0,pitch:0,weapon,alive:true,health:100};
  const peer={joined:true};
  const ctx={lanMatchStarted:true,remoteDamage:false,lanPeers:new Map([['p',peer]]),remotePlayerStates:new Map([['p',shooter]]),
    enemyMgr:{getMeshes:()=>[mesh]},colliders:[],ballistics:new BallisticSystem(new THREE.Scene()),
    grenades:{throwAt:(...args)=>throws.push(args)}};
  const fire=(seq,now,extra={})=>{
    ctx.nowMs=()=>now;
    if (!ctx.manualPose) peer.lastPoseAt=now;
    return processHostLanMessage('p',{type:'fire',slot:weapon,seq,aim:[0,0,-1],amount:999,enemyId:123,...extra},ctx);
  };
  return {ctx,peer,shooter,fire,hits,throws,mesh};
}
const wall={minX:-4,maxX:4,minY:0,maxY:4,minZ:-5,maxZ:-3,tag:'concrete'};
test('host computes target and damage from geometry, rejects replay, wrong slot, reverse aim and solid cover',async()=>{
  const {ctx,hits,fire}=fixture();
  await fire(1,0); await fire(2,10); await fire(2,300);
  await fire(3,400,{slot:'sniper'}); await fire(4,500,{aim:[0,0,1]});
  assert.deepEqual(hits,[22]);
  ctx.colliders=[wall]; await fire(5,600,{origin:[0,1.7,-6]});
  assert.deepEqual(hits,[22]); assert.equal(ctx.remoteDamage,false);
});
test('host simulates sniper flight, applies one full impact and stops at cover',async()=>{
  for(const blocked of [false,true]){
    const {ctx,hits,fire}=fixture('sniper');
    if(blocked) ctx.colliders=[wall];
    await fire(1,0); assert.deepEqual(hits,[]);
    ctx.ballistics.update(.05); ctx.ballistics.update(.05);
    assert.deepEqual(hits,blocked?[]:[105]);
    assert.equal(ctx.remoteDamage,false);
  }
});
test('shotgun pellets spend one round per volley, not per hit, and wait for reload',async()=>{
  const {hits,fire}=fixture('shotgun');
  for(let i=0;i<7;i++) await fire(i+1,i*800);
  assert.equal(hits.length,54);
  await fire(8,6000); assert.equal(hits.length,54, 'waiting alone does not reload');
  await fire(9,6100,{type:'reload'});
  await fire(10,6900); assert.equal(hits.length,54);
  await fire(11,7900); assert.equal(hits.length,63);
});
test('host reconstructs grenade launch, limits stock and rejects client blast position',async()=>{
  const {fire,throws}=fixture();
  for(const seq of [1,2,3]) await fire(seq,seq*1000,{type:'throw',pos:{x:88,y:9,z:42}});
  assert.equal(throws.length,2); assert.equal(throws[0][0].x,0); assert.equal(throws[0][0].z,-.6);
  assert.equal(throws[0][2].owner.remote,true);
});

test('grenade starts on the shooter side of thin cover',async()=>{
  const {ctx,fire,throws}=fixture();
  ctx.colliders=[{...wall,minZ:-.33,maxZ:-.3}];
  await fire(1,0,{type:'throw'});
  assert.ok(throws[0][0].z>-.22 && throws[0][0].z<0);
});

test('no damage during pause, after death, or with stale pose',async()=>{
  const {ctx,fire,peer,shooter,hits}=fixture();
  ctx.manualPose=true;
  await fire(0,0);
  peer.lastPoseAt=0;
  await fire(1,501);
  peer.lastPoseAt=600;
  ctx.running=false;
  await fire(2,600);
  ctx.running=true; shooter.alive=false;
  await fire(3,800);
  assert.deepEqual(hits,[]);
});

test('host derives model and attachment stats once, ignoring arbitrary multipliers and slot changes',async()=>{
  const {fire,hits,peer}=fixture();
  await fire(1,0,{model:'invalid'});
  assert.equal(hits.length,0);
  await fire(2,100,{model:'ak47',build:{ammo:'extmag',perk:'fmj',damage:9000},mag:999});
  const mag=peer.combat.slots.get('rifle');
  assert.equal(mag.rounds,44);
  assert.deepEqual(hits,[29]);
  await fire(3,300,{model:'m4a1',build:{ammo:'fastmag'}});
  assert.equal(mag.rounds,43);
  assert.deepEqual(hits,[29,29]);
});

test('paused wall time cannot refill a partial magazine or accelerate host fire',async()=>{
  const {ctx,fire,peer,hits}=fixture();
  ctx.enemyMgr.elapsed=1;
  await fire(1,1000);
  await fire(2,1020,{type:'reload'});
  await fire(3,5000);
  assert.equal(hits.length,1);
  ctx.enemyMgr.elapsed=2.4;
  await fire(4,5100);
  assert.equal(peer.combat.slots.get('rifle').rounds,29);
  assert.equal(hits.length,2);
});

test('host resolves a slug as one projectile and shares rounds with buckshot',async()=>{
  const {fire,hits,peer}=fixture('shotgun');
  await fire(1,0,{secondary:true});
  assert.deepEqual(hits,[78]);
  await fire(2,500);
  assert.equal(hits.length,1);
  await fire(3,800);
  assert.equal(hits.length,10);
  assert.equal(peer.combat.slots.get('shotgun').rounds,4);
});

test('host permits burst followups but holds recovery across mode changes',async()=>{
  const {fire,hits}=fixture();
  for(const [seq,t] of [[1,0],[2,65],[3,130]]) await fire(seq,t,{secondary:true});
  assert.equal(hits.length,3);
  await fire(4,230);
  assert.equal(hits.length,3);
  await fire(5,370);
  assert.equal(hits.length,4);
});

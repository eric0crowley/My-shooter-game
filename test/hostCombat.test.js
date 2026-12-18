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
  await fire(8,6000); assert.equal(hits.length,63);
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
  peer.lastPoseAt=0;
  await fire(1,501);
  peer.lastPoseAt=600;
  ctx.running=false;
  await fire(2,600);
  ctx.running=true; shooter.alive=false;
  await fire(3,800);
  assert.deepEqual(hits,[]);
});

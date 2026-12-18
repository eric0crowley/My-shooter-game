import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {blastCanHit,BarrelSystem,GrenadeSystem} from '../src/combat/Explosives.js';
import {bindCombatEvents} from '../src/match/CombatFeedbackBinder.js';

test('grenade and raised chain barrels preserve thrower, elevation and team',()=>{
  const scene=new Scene(),enemy={team:'enemy'},ally={team:'ally'},events=[];
  const barrels=new BarrelSystem(scene,[{x:0,y:7,z:0}],[],(pos,hit)=>events.push({pos,hit}));
  const barrel=barrels.barrels[0];
  assert.equal(barrel.position.y,7.6);
  const grenades=new GrenadeSystem(scene,[],100,(_,hit)=>barrels.blastDamage(barrel,999,hit.owner));
  grenades.throwAt({x:0,y:8,z:0},{x:0,y:0,z:0},{fuse:.01,owner:enemy});
  grenades.update(.02);
  barrels.update(1);
  assert.equal(events.length,1);
  assert.equal(events[0].hit.owner,enemy);
  assert.equal(events[0].pos.y,7.7);
  assert.equal(blastCanHit(enemy,{team:'enemy'}),false);
  assert.equal(blastCanHit(enemy,ally),true);
  assert.equal(blastCanHit(enemy,null),true);
  assert.equal(blastCanHit(ally,null),false);
  assert.equal(blastCanHit(null,ally),false);
  assert.equal(blastCanHit(null,enemy),true);
  assert.equal(blastCanHit({team:'solo1'},{team:'solo2'}),true);
  barrels.reset();
  barrel.takeDamage(999);
  barrels.update(.05);
  assert.equal(events[1].hit.owner,null);
});

for(const mode of ['ffa','br']) test(`${mode}: only local eliminations enter the player reward queue`,()=>{
  const enemyMgr={},state={activeMode:mode,pendingKills:[]},credits=[];
  const {flushPendingKills}=bindCombatEvents({enemyMgr,state,player:{},weapon:{},
    combatFeed:{botKill(){}},matchStats:{botKill(){}},statsActor:a=>a,
    getZombiePerks:()=>({getKillHeal:()=>0}),soundEffects:{tone(){}},creditKill:e=>credits.push(e)});
  enemyMgr.onKillEvent({lastHit:{by:{team:'solo2',sndName:'bot'}}},'bot2');
  if(mode==='br') {
    enemyMgr.onKillEvent({lastHit:{storm:true}},null);
    enemyMgr.onKillEvent({lastHit:{part:'body'}},null);
  }
  const local={lastHit:{part:'body'}};
  enemyMgr.onKillEvent(local,mode==='br'?'player':null);
  flushPendingKills();
  assert.deepEqual(credits,[local]);
});

for (const mode of ['training','zombie','gungame']) test(`${mode}: record a death before settlement`,()=>{
  const player={},events=[];
  bindCombatEvents({enemyMgr:{},state:{activeMode:mode},player,weapon:{},isTeamMode:()=>false,
    statsActor:a=>a,matchStats:{playerDied:()=>events.push('death')},
    endGame:()=>events.push('end'),gunGameDeath:()=>events.push('respawn')});
  player.onDeath();
  assert.deepEqual(events,['death',mode==='gungame'?'respawn':'end']);
});

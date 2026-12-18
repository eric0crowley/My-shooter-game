import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Weapon, WEAPONS } from '../src/player/Weapon.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function gun() {
  const w=Object.create(Weapon.prototype);
  Object.assign(w,{weapons:[{...WEAPONS[0],ammo:30,mag:30,cooldown:0,reloading:false,reloadRemaining:0}],
    index:0, triggerDown:false, firedThisPress:false, view:new THREE.Group(), camera:new THREE.PerspectiveCamera(),
    flashTime:0, flash:{intensity:0}, shots:0, fire(){this.shots++;this.current.ammo--;this.current.cooldown=this.current.fireRate;}});
  return w;
}
const source=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
function extract(start,end,ctx){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a,`missing ${start}`);return vm.runInNewContext(`(${source.slice(a,b).trim()})`,ctx);}

test('blocked attack cannot fire on the immediate press or queue a shot until unblocked',()=>{
  const w=gun();let allowed=false;w.canFire=()=>allowed;
  w.setTrigger(true); assert.equal(w.shots,0);assert.equal(w.current.ammo,30);assert.equal(w.triggerDown,false);
  allowed=true;w.update(.05);assert.equal(w.shots,0,'no queued attack after respawn or prep');
  w.setTrigger(true);assert.equal(w.shots,1);assert.equal(w.current.ammo,29);
});

test('held automatic fire stops as soon as state becomes blocked',()=>{
  const w=gun();let allowed=true;w.canFire=()=>allowed;w.setTrigger(true);
  assert.equal(w.shots,1);allowed=false;w.update(.2);
  assert.equal(w.shots,1);assert.equal(w.triggerDown,false);
  allowed=true;w.update(.2);assert.equal(w.shots,1,'release and new press required');
});

test('actual match rule blocks death, pause, game over and S&D prep or bomb action',()=>{
  const ctx={running:true,gameOver:false,player:{alive:true},activeMode:'snd',isTeamMode:m=>['tdm','dom','hp'].includes(m),teamState:null,ffaState:null,snd:{phase:'live'},sndHold:false,sndActionOn:false};
  ctx.isRoundFrozen=extract('function isRoundFrozen() {','\nweapon.canFire = canPlayerAttack;',ctx);
  const can=extract('function canPlayerAttack() {','\nfunction isRoundFrozen()',ctx);
  assert.equal(can(),true);ctx.player.alive=false;assert.equal(can(),false);ctx.player.alive=true;
  ctx.running=false;assert.equal(can(),false);ctx.running=true;ctx.gameOver=true;assert.equal(can(),false);ctx.gameOver=false;
  ctx.snd.phase='prep';assert.equal(can(),false);ctx.snd.phase='live';ctx.sndHold=true;ctx.sndActionOn=true;assert.equal(can(),false);
  ctx.sndActionOn=false;assert.equal(can(),true);ctx.activeMode='tdm';ctx.snd.phase='prep';assert.equal(can(),true);
  ctx.ffaState=ctx.teamState={phase:'prep'};
  for(const mode of ['tdm','dom','hp','ffa']) {
    ctx.activeMode=mode;ctx.teamState.phase='prep';assert.equal(can(),false);
    ctx.teamState.phase='live';assert.equal(can(),true);
  }
});

test('actual grenade action follows the same combat gate',()=>{
  let throws=0,sounds=0,allowed=false;
  const ctx={lanRole:null,canPlayerAttack:()=>allowed,grenades:{count:2,throwFrom(){throws++;return true;}},camera:{},player:{vel:{}},soundEffects:{grenadeThrow(){sounds++;}},updateHud(){}};
  const go=extract('function throwGrenade() {','\nweapon.onHit = (info) => {',ctx);
  go();assert.equal(throws,0);allowed=true;go();assert.equal(throws,1);assert.equal(sounds,1);
});

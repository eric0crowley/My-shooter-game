import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Weapon } from '../src/player/Weapon.js';
import { Spring } from '../src/thirdParty/Spring.js';
import { Player } from '../src/player/Player.js';

function gun() {
  const camera=new THREE.PerspectiveCamera(75,1,.1,100);
  const gun=Object.create(Weapon.prototype);
  Object.assign(gun,{camera,baseFov:75,view:new THREE.Group(),flash:{intensity:0},flashTime:0,
    weapons:[{id:'rifle',ammo:30,mag:30,spread:.02,fireRate:.1,cooldown:0,reloading:false}],index:0,
    triggerDown:false,firedThisPress:false,aimHeld:false,aimTime:0,aimBlend:0,shotPenalty:0,recoilSpring:new Spring(6,.8)});
  return gun;
}

test('ADS interpolates FOV and reduces the actual shot spread; release restores them',()=>{
  const w=gun(),base=w.getSpread();w.setAim(true);w.update(.1);
  assert.ok(w.camera.fov<75&&w.camera.fov>56);assert.ok(w.getSpread()<base);
  w.update(.1);assert.equal(w.camera.fov,56);assert.ok(Math.abs(w.getSpread()-.013)<1e-9);
  w.setAim(false);w.update(.2);assert.equal(w.camera.fov,75);assert.equal(w.getSpread(),base);
});

test('recoil and accuracy penalty rise on firing and recover with simulation time',()=>{
  const w=gun();w.getEnemyMeshes=()=>[];w.colliders=[];w.raycaster=new THREE.Raycaster();
  w.fire();assert.ok(w.shotPenalty>0);assert.ok(w.recoilSpring.v>0);
  w.update(.03);assert.ok(w.view.position.z>0);
  const before=w.getSpread();for(let i=0;i<100;i++)w.update(.02);
  assert.ok(w.getSpread()<before);assert.ok(Math.abs(w.view.position.z)<.0001);
});

test('aim movement slows player while preserving normal movement',()=>{
  const run=aim=>{const c=new THREE.PerspectiveCamera(),p=new Player(c,[],new THREE.Vector3());p.update(.05,{forward:true,aim},100);return Math.hypot(p.vel.x,p.vel.z);};
  assert.ok(run(1)<run(0));assert.ok(run(1)>0);
});

test('spring stays finite through long steps and settles at its target',()=>{
  const spring=new Spring(6,.8);spring.kick(4);assert.ok(Number.isFinite(spring.step(.5)));
  for(let i=0;i<80;i++) spring.step(.016);assert.ok(Math.abs(spring.x)<1e-6);
});

test('reload lowers the weapon and releases ADS temporarily, then restores aim',()=>{
  const w=gun();w.current.reload=1.4;w.current.reloadRemaining=1.4;w.current.reloading=true;w.setAim(true);
  w.update(.7);assert.ok(w.view.position.y<-.1);assert.ok(w.view.rotation.z<-.2);assert.equal(w.aimBlend,0);
  w.update(.7);assert.equal(w.current.reloading,false);assert.ok(Math.abs(w.view.rotation.z)<.012); // v0.6: idle breathing keeps a tiny roll
  w.update(.2);assert.equal(w.aimBlend,1);
});

test('weapon bob follows real movement, decays on stopping and is suppressed in ADS',()=>{
  const w=gun();for(let i=0;i<15;i++)w.update(.02,{speed:9,grounded:true});
  assert.ok(w.bobAmount>.9);assert.ok(Math.abs(w.view.position.y)>0);
  for(let i=0;i<35;i++)w.update(.02,{speed:0,grounded:true});assert.ok(w.bobAmount<.002);
  w.update(.2,{speed:9,grounded:false});assert.ok(w.bobAmount<.002);
  const hip=gun(), aimed=gun(); aimed.setAim(true);
  for(let i=0;i<20;i++) { hip.update(.02,{speed:9,grounded:true}); aimed.update(.02,{speed:9,grounded:true}); }
  assert.ok(Math.abs(aimed.view.position.x + .272) < Math.abs(hip.view.position.x) * .26);
});

test('movement and jumping widen actual spread and accuracy recovers after stopping',()=>{
  const w=gun(), base=w.getSpread();
  for(let i=0;i<40;i++)w.update(.02,{speed:9,grounded:true});
  assert.ok(w.getSpread()>base+.006);
  for(let i=0;i<40;i++)w.update(.02,{speed:0,grounded:false});
  assert.ok(w.getSpread()>base+.011);
  for(let i=0;i<80;i++)w.update(.02,{speed:0,grounded:true});
  assert.ok(Math.abs(w.getSpread()-base)<1e-6);
});

test('reduce motion suppresses cosmetic bob without changing movement accuracy',()=>{
  const standard=gun(), reduced=gun();
  for(let i=0;i<20;i++) {
    standard.update(.02,{speed:9,grounded:true});
    reduced.update(.02,{speed:9,grounded:true,reduceMotion:true});
  }
  assert.notEqual(standard.view.position.y,0);assert.equal(reduced.view.position.y,0);
  assert.equal(standard.getSpread(),reduced.getSpread());
});

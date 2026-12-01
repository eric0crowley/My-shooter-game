import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { segmentIntersectsBox3D } from '../src/core/collision.js';
import { Weapon } from '../src/player/Weapon.js';

const cover = { minX: -1, maxX: 1, minY: 0, maxY: 3, minZ: -6, maxZ: -4 };

test('finite bullet segments hit cover, but not empty space, behind target or above cover', () => {
  assert.equal(segmentIntersectsBox3D({x:0,y:1,z:0},{x:0,y:1,z:-10},cover), true);
  assert.equal(segmentIntersectsBox3D({x:4,y:1,z:0},{x:4,y:1,z:-10},cover), false);
  assert.equal(segmentIntersectsBox3D({x:0,y:1,z:0},{x:0,y:1,z:-3},cover), false);
  assert.equal(segmentIntersectsBox3D({x:0,y:4,z:0},{x:0,y:4,z:-10},cover), false);
  assert.equal(segmentIntersectsBox3D({x:0,y:1,z:0},{x:0,y:1,z:-10},{...cover,minY:undefined,maxY:undefined}), true);
});

test('weapon fire applies damage only when the enemy is not behind cover', () => {
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0,1,0); camera.updateMatrixWorld(true);
  const enemy = {damage: 0, takeDamage(n) { this.damage += n; }};
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1,2,1), new THREE.MeshBasicMaterial());
  mesh.position.set(0,1,-10); mesh.userData.enemy = enemy; mesh.updateMatrixWorld(true);
  const weapon = Object.create(Weapon.prototype);
  Object.assign(weapon, { camera, scene: new THREE.Scene(), getEnemyMeshes: () => [mesh],
    colliders: [cover], raycaster: new THREE.Raycaster(), view: new THREE.Group(),
    weapons: [{ ammo: 10, fireRate: .1, pellets: 1, spread: 0, range: 100, damage: 20 }],
    index: 0, onShot: null, onHit: null, onEnemyHit: null });
  weapon.fire(); assert.equal(enemy.damage, 0); assert.equal(weapon.current.ammo, 9);
  weapon.colliders = []; weapon.fire(); assert.ok(enemy.damage > 0); assert.equal(weapon.current.ammo, 8);
});

test('shotgun pellets skip a target already killed by an earlier pellet', () => {
  const camera=new THREE.PerspectiveCamera();camera.position.set(0,1,0);camera.updateMatrixWorld(true);
  const enemy={alive:true,hits:0,takeDamage(){this.hits++;this.alive=false}};
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshBasicMaterial());
  mesh.position.set(0,1,-5);mesh.userData.enemy=enemy;mesh.updateMatrixWorld(true);
  const weapon=Object.create(Weapon.prototype);
  let sent=0;
  Object.assign(weapon,{camera,scene:new THREE.Scene(),getEnemyMeshes:()=>[mesh],colliders:[],raycaster:new THREE.Raycaster(),view:new THREE.Group(),weapons:[{ammo:1,fireRate:.1,pellets:9,spread:0,range:100,damage:20}],index:0,onShot:null,onHit:null,onEnemyHit:()=>sent++});
  weapon.fire();assert.equal(enemy.hits,1);assert.equal(sent,1);
});

test('nearest cover wins over enemy and produces an impact at the front face', () => {
  const camera=new THREE.PerspectiveCamera();camera.position.set(0,1,0);camera.updateMatrixWorld(true);
  const enemy={alive:true,hits:0,takeDamage(){this.hits++;}};
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshBasicMaterial());
  mesh.position.set(0,1,-10);mesh.userData.enemy=enemy;mesh.updateMatrixWorld(true);
  const weapon=Object.create(Weapon.prototype);let point,normal;
  Object.assign(weapon,{camera,scene:new THREE.Scene(),getEnemyMeshes:()=>[mesh],colliders:[{...cover,minZ:-8,maxZ:-7},cover],raycaster:new THREE.Raycaster(),view:new THREE.Group(),weapons:[{ammo:3,fireRate:.1,pellets:1,spread:0,range:100,damage:20}],index:0,onShot:null,onHit:null,onEnemyHit:null,onImpact:(p,n)=>{point=p;normal=n;}});
  weapon.fire();assert.equal(enemy.hits,0);assert.ok(Math.abs(point.z+4)<1e-8);assert.equal(normal.z,1);
  point=null;weapon.colliders=[{...cover,minZ:-15,maxZ:-14}];weapon.fire();assert.equal(enemy.hits,1);assert.equal(point,null);
});

test('hit feedback distinguishes a headshot kill and fires once for a shotgun blast',()=>{
  const camera=new THREE.PerspectiveCamera();camera.position.set(0,1,0);camera.updateMatrixWorld(true);
  const enemy={alive:true,takeDamage(){this.alive=false;}};
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshBasicMaterial());
  mesh.position.set(0,1,-5);mesh.userData.enemy=enemy;mesh.userData.part='head';mesh.updateMatrixWorld(true);
  const gun=Object.create(Weapon.prototype);let events=[];
  Object.assign(gun,{camera,getEnemyMeshes:()=>[mesh],colliders:[],raycaster:new THREE.Raycaster(),
    weapons:[{ammo:1,fireRate:.1,pellets:9,spread:0,range:100,damage:20}],index:0,
    onHit:info=>events.push(info)});
  gun.fire();assert.deepEqual(events,[{headshot:true,killed:true}]);
});

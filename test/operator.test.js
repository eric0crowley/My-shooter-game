import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Operator } from '../src/characters/Operator.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { isRaycastVisible, Weapon } from '../src/player/Weapon.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';

const asset='public/openstrike/characters/operator.glb';
test('real OpenStrike operator clones independent skeletons and poses its stride', async () => {
  const gltf=await loadWithoutImages(asset);
  const a=new Operator(gltf),b=new Operator(gltf);
  assert.notEqual(a.joints.thigh_r,b.joints.thigh_r);
  a.shot(); assert.equal(a.flash.visible,true); a.pose(.12,true); assert.equal(a.flash.visible,false);
  assert.notEqual(a.joints.thigh_r.rotation.x,0);
  assert.equal(b.joints.thigh_r.rotation.x,0);
  assert.equal(a.model.getObjectByName('bodyember'),undefined);
  assert.equal(a.model.getObjectByName('bodyranger').visible,true);
  assert.equal(a.model.getObjectByName('headranger').parent,a.joints.head);
  for (const name of ['upper_r','fore_r','thigh_r','shin_r']) {
    assert.ok(a.joints[name].position.toArray().every(Number.isFinite));
    assert.ok(a.joints[name].quaternion.toArray().every(Number.isFinite));
  }
});

test('operator proxy hitboxes register separate head and body hits',async()=>{
  const gltf=await loadWithoutImages(asset),actor=new Operator(gltf),scene=new THREE.Scene();
  scene.add(actor.group);scene.updateMatrixWorld(true);
  const ray=new THREE.Raycaster();
  const hitAt=y=>{ray.set(new THREE.Vector3(0,y,4),new THREE.Vector3(0,0,-1));return ray.intersectObject(actor.group,true).filter(h=>isRaycastVisible(h.object))[0]?.object.userData.part;};
  assert.equal(hitAt(1.7),'head');assert.equal(hitAt(1.05),'body');assert.equal(hitAt(2.2),undefined);
});

test('actor replacement and cleanup do not destroy shared OpenStrike model resources',async()=>{
  const gltf=await loadWithoutImages(asset),scene=new THREE.Scene();
  const manager=new EnemyManager(scene,[new THREE.Vector3(1,0,0)],[],30);
  manager.operatorTemplate=gltf;manager.setDetailedBots(true);
  const enemy=manager.registerEnemy(new Enemy(scene,new THREE.Vector3(),manager,'bot'));
  assert.ok(enemy.operator);assert.equal(enemy.fallbackVisual.visible,false);
  let sourceMesh;gltf.scene.traverse(o=>{if(o.isMesh&&!sourceMesh)sourceMesh=o});
  let disposed=0;sourceMesh.geometry.addEventListener('dispose',()=>disposed++);
  let actorSkin; enemy.operator.model.traverse(o=>{if(o.isSkinnedMesh&&!actorSkin) actorSkin=o});
  actorSkin.skeleton.computeBoneTexture();
  let boneDisposed=0; actorSkin.skeleton.boneTexture.addEventListener('dispose',()=>boneDisposed++);
  manager.clearActors();assert.equal(disposed,0);assert.equal(boneDisposed,1);
  const again=new Enemy(scene,new THREE.Vector3(),manager,'bot');assert.ok(again.operator);
});

test('lightweight bot setting preserves procedural fallback when the model is available', async()=>{
  const gltf=await loadWithoutImages(asset),scene=new THREE.Scene();
  const manager=new EnemyManager(scene,[new THREE.Vector3()],[],30);manager.operatorTemplate=gltf;
  manager.setDetailedBots(false);
  const light=new Enemy(scene,new THREE.Vector3(),manager,'bot');
  assert.equal(light.operator,undefined);assert.equal(light.fallbackVisual.visible,true);
  manager.setDetailedBots(true);
  const detailed=new Enemy(scene,new THREE.Vector3(),manager,'bot');
  assert.ok(detailed.operator);assert.equal(detailed.fallbackVisual.visible,false);
});


test('the normal weapon damages the new operator head proxy',async()=>{
  const gltf=await loadWithoutImages(asset),scene=new THREE.Scene();
  const manager=new EnemyManager(scene,[new THREE.Vector3()],[],30);manager.operatorTemplate=gltf;manager.setDetailedBots(true);
  const enemy=manager.registerEnemy(new Enemy(scene,new THREE.Vector3(0,0,-6),manager,'bot'));
  const camera=new THREE.PerspectiveCamera();camera.position.set(0,1.7,0);scene.add(camera);scene.updateMatrixWorld(true);
  const weapon=Object.create(Weapon.prototype);
  Object.assign(weapon,{camera,scene,getEnemyMeshes:()=>manager.getMeshes(),colliders:[],raycaster:new THREE.Raycaster(),view:new THREE.Group(),weapons:[{ammo:1,fireRate:.1,pellets:1,spread:0,range:100,damage:20}],index:0,onShot:null,onHit:null,onEnemyHit:null});
  weapon.fire();assert.equal(enemy.health,60);
});

test('setDetailedBots does not eagerly load 129-mesh operator.glb ahead of primary RiggedLibrary', async () => {
  const origDoc = globalThis.document;
  globalThis.document = {};
  try {
    const manager = new EnemyManager(new THREE.Scene(), [new THREE.Vector3()], [], 30);
    let operatorCalls = 0;
    manager.loadOperator = () => { operatorCalls++; return Promise.resolve(); };
    manager.setDetailedBots(true);
    assert.equal(manager.useDetailedBots, true);
    assert.equal(operatorCalls, 0);
  } finally {
    globalThis.document = origDoc;
  }
});

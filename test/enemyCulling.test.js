import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { EnemyVisualCuller } from '../src/render/EnemyCulling.js';
import { Operator } from '../src/characters/Operator.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { isRaycastVisible } from '../src/player/Weapon.js';

test('offscreen actors are culled without hiding hit proxies; returning restores visuals',async()=>{
  const c=new EnemyVisualCuller(),camera=new THREE.PerspectiveCamera(75,1,.1,100);camera.position.set(0,1.7,0);camera.updateProjectionMatrix();
  const operator=new Operator(await loadWithoutImages('public/openstrike/characters/operator.glb'));
  const group=new THREE.Group();group.add(operator.group);group.position.set(0,0,10);
  const enemy={group,operator};c.update(camera,[enemy]);assert.equal(operator.model.visible,false);
  assert.equal(operator.group.children.filter(o=>o.isMesh).every(o=>o.visible),true);
  group.position.set(0,0,-10);c.update(camera,[enemy]);assert.equal(operator.model.visible,true);
  group.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(new THREE.Vector3(0,1.7,0),new THREE.Vector3(0,0,-1));
  const hits=ray.intersectObject(group,true).filter(h=>isRaycastVisible(h.object));
  assert.equal(hits[0]?.object.userData.part,'head');assert.equal(hits[0].object.material.visible,false);
});

test('own-rig puppet models are also culled when offscreen or occluded', () => {
  const c = new EnemyVisualCuller();
  const camera = new THREE.PerspectiveCamera(75, 1, .1, 100);
  camera.position.set(0, 1.7, 0);
  camera.updateProjectionMatrix();
  const model = new THREE.Group();
  const puppetModel = new THREE.Group();
  const group = new THREE.Group();
  group.position.set(0, 0, 10);
  const enemy = { group, animatedZombie: { model, puppet: { model: puppetModel } } };
  c.update(camera, [enemy]);
  assert.equal(model.visible, false);
  assert.equal(puppetModel.visible, false);
  group.position.set(0, 0, -10);
  c.update(camera, [enemy]);
  assert.equal(model.visible, true);
  assert.equal(puppetModel.visible, true);
});

test('occlusion only hides a fully covered actor, not an exposed or tall actor',async()=>{
  const {fullyOccluded}=await import('../src/render/EnemyCulling.js');
  const eye={x:0,y:1.7,z:0}, actor={x:0,y:0,z:-10};
  const cover={minX:-5,maxX:5,minY:0,maxY:5,minZ:-6,maxZ:-4};
  assert.equal(fullyOccluded(eye,actor,[cover]),true);
  assert.equal(fullyOccluded(eye,actor,[{...cover,maxY:1.5}]),false);
  assert.equal(fullyOccluded(eye,actor,[{...cover,minX:0}]),false);
  assert.equal(fullyOccluded(eye,actor,[{...cover,minZ:-14,maxZ:-12}]),false);
});

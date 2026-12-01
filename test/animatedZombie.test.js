import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AnimatedZombie } from '../src/characters/AnimatedZombie.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { isRaycastVisible } from '../src/player/Weapon.js';

import { loadWithoutImages } from '../test-support/glb-helper.js';

test('all three real zombie GLBs contain independent animated skeletons', async () => {
  for (const id of ['a','b','c']) {
    const gltf = await loadWithoutImages(`public/third-party/quaternius/zombie_${id}.glb`);
    const names=gltf.animations.map(a=>a.name);
    assert.ok(names.includes('Walk'));assert.ok(names.includes('Idle'));assert.ok(names.includes('Punch'));
    const a = new AnimatedZombie(gltf), b = new AnimatedZombie(gltf);
    const findSkin = root => { let found; root.traverse(o=>{if(o.isSkinnedMesh && !found) found=o}); return found; };
    assert.ok(findSkin(a.model)); assert.notEqual(findSkin(a.model).skeleton,findSkin(b.model).skeleton);
    a.update(.1,true); assert.equal(a.current.getClip().name,'Walk');
    assert.equal(a.attack(),true); assert.equal(a.current.getClip().name,'Punch');
    a.update(5,false); assert.equal(a.current.getClip().name,'Idle');
    a.dispose();b.dispose();
  }
});

test('hidden fallback parts cannot be selected by the hitscan', () => {
  const root=new THREE.Group(), hidden=new THREE.Group(), mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());
  root.add(hidden); hidden.add(mesh); hidden.visible=false;
  assert.equal(isRaycastVisible(mesh),false);
  hidden.visible=true;assert.equal(isRaycastVisible(mesh),true);
});


test('zombie death animation finishes before reuse; asset survives cleanup', async () => {
  const template=await loadWithoutImages('public/third-party/quaternius/zombie_a.glb');
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, [new THREE.Vector3(3,0,3)], [], 30);
  mgr.zombieTemplates=[template]; mgr.useStylizedZombies=true;
  const enemy = mgr.registerEnemy(new Enemy(scene,new THREE.Vector3(),mgr,'zombie'));
  assert.ok(enemy.animatedZombie); assert.equal(enemy.fallbackVisual.visible,false);
  let disposed=0; let shared;
  template.scene.traverse(o=>{if(o.isMesh&&!shared) shared=o.geometry});
  shared.addEventListener('dispose',()=>disposed++);
  enemy.takeDamage(9999);
  assert.equal(enemy.alive,false); assert.equal(enemy.group.visible,true);
  assert.equal(enemy.animatedZombie.current.getClip().name,'Death');
  assert.equal(mgr.getMeshes().length,0);
  enemy.update(3, null, [], 30); assert.equal(enemy.group.visible,false);
  mgr.clearActors(); assert.equal(disposed,0);
});


test('animated zombies have predictable head and body proxy hits', async () => {
  const gltf=await loadWithoutImages('public/third-party/quaternius/zombie_a.glb');
  const z=new AnimatedZombie(gltf); const scene=new THREE.Scene();scene.add(z.group);scene.updateMatrixWorld(true);
  const ray=new THREE.Raycaster();
  const hitAt=y=>{ray.set(new THREE.Vector3(0,y,4),new THREE.Vector3(0,0,-1));return ray.intersectObject(z.group,true).filter(h=>isRaycastVisible(h.object))[0]?.object.userData.part;};
  assert.equal(hitAt(1.5),'head');assert.equal(hitAt(.9),'body');assert.equal(hitAt(2.1),undefined);
  z.dispose();
});

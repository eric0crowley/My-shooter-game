import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWorld } from '../src/world/World.js';

test('instanced arena detail preserves cover collision boxes and bounds',()=>{
  const originalLoad=THREE.TextureLoader.prototype.load;
  const originalDocument=globalThis.document;
  THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
  globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({fillRect(){},fillText(){}})})};
  try {
    const scene=new THREE.Scene(), world=buildWorld(scene);
    const instances=scene.children.filter(o=>o.isInstancedMesh);
    assert.deepEqual(instances.map(o=>o.count).sort((a,b)=>a-b),[11,11,11,11,17,30,55]);
    assert.equal(world.colliders.length,15);
    const center=world.colliders.find(b=>b.minX===-3&&b.maxX===3&&b.minZ===-1&&b.maxZ===1);
    assert.ok(center); assert.equal(center.maxY,3);
    const cover=instances.find(o=>o.material.map && o.count===11);
    const transform=new THREE.Matrix4();cover.getMatrixAt(4,transform);
    const box=new THREE.Box3().setFromObject(new THREE.Mesh(cover.geometry)).applyMatrix4(transform);
    assert.deepEqual(box.min.toArray(),[-3,0,-1]);assert.deepEqual(box.max.toArray(),[3,3,1]);
  } finally { THREE.TextureLoader.prototype.load=originalLoad;globalThis.document=originalDocument; }
});

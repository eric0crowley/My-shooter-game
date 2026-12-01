import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { batchStaticMeshes } from '../src/render/StaticBatcher.js';
import { buildLods } from '../src/characters/CharacterOptimizer.js';

function interleavePosition(g) {
  const a=g.attributes.position, raw=new Float32Array(a.count*4);
  for (let i=0;i<a.count;i++){raw[i*4]=a.getX(i);raw[i*4+1]=a.getY(i);raw[i*4+2]=a.getZ(i);raw[i*4+3]=123;}
  g.setAttribute('position',new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(raw,4),3,0));
  return g;
}
test('static batching handles interleaved positions and normalized color without altering source',()=>{
  const root=new THREE.Group(), mat=new THREE.MeshBasicMaterial({vertexColors:true});
  const make=()=>{const g=interleavePosition(new THREE.BoxGeometry());let colors=new Uint8Array(g.attributes.position.count*3);for(let i=0;i<colors.length;i+=3){colors[i]=255;colors[i+1]=128;colors[i+2]=0;}g.setAttribute('color',new THREE.Uint8BufferAttribute(colors,3,true));return g;};
  const ga=make(),gb=make(),a=new THREE.Mesh(ga,mat),b=new THREE.Mesh(gb,mat);b.position.x=3;root.add(a,b);
  const original=ga.attributes.position.data.array.slice(), colors=ga.attributes.color.array.slice();
  const result=batchStaticMeshes(root,{accept:o=>o===a||o===b});assert.deepEqual(result,{before:2,after:1});
  assert.deepEqual(ga.attributes.position.data.array,original);assert.deepEqual(ga.attributes.color.array,colors);
  const m=root.children.find(o=>o.userData.batched),c=m.geometry.attributes.color;assert.ok(m);assert.ok(Math.abs(c.getX(0)-1)<1e-7);assert.ok(Math.abs(c.getY(0)-128/255)<1e-6);assert.equal(c.getZ(0),0);assert.ok(m.geometry.boundingBox.max.x>3);
});
test('character LOD simplification accepts interleaved position attributes',async()=>{
  await MeshoptSimplifier.ready;
  const g=interleavePosition(new THREE.BoxGeometry(1,2,3,3,3,3)); const original=g.attributes.position.data.array.slice();
  const levels=buildLods(g);assert.equal(levels.length,3);for(const lv of levels){assert.ok(lv.geometry.index.count>0);assert.ok(lv.geometry.index.array.every(i=>i<g.attributes.position.count));}
  assert.deepEqual(g.attributes.position.data.array,original);
});

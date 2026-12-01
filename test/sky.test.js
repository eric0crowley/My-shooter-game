import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {addSky} from '../src/render/Sky.js';

test('procedural sky is self-contained and does not occlude world geometry',()=>{
  const scene=new THREE.Scene(),sky=addSky(scene);
  assert.equal(scene.children.includes(sky),true);assert.equal(sky.material.side,THREE.BackSide);
  assert.equal(sky.material.depthWrite,false);assert.equal(sky.material.depthTest,false);
  assert.ok(sky.geometry.attributes.position.count>0);
});

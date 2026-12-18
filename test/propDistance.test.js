import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { distanceBatch } from '../src/maps/PropDistance.js';
import { instanceModel } from '../src/maps/ModelProps.js';

test('dimensioned instances fit bottom centre even with authored offset and yaw', () => {
  const src = new THREE.Mesh(new THREE.BoxGeometry(1,2,3), new THREE.MeshStandardMaterial());
  src.position.set(-3,7,2);
  const [mesh] = instanceModel(new THREE.Group(),src,[{x:6,y:3,z:-7,dimensions:[4,5,6],rotY:Math.PI/2}]);
  const b = new THREE.Box3().setFromObject(mesh);
  assert.ok(b.min.distanceTo(new THREE.Vector3(3,3,-9)) < 1e-5);
  assert.ok(b.max.distanceTo(new THREE.Vector3(9,8,-5)) < 1e-5);
});

test('near and far cover stay complementary across hysteresis, teleports and repeated ticks', () => {
  const points = [0,40,80].map(x=>({x,z:0}));
  const src = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
  const create = () => instanceModel(new THREE.Group(),src,points)[0];
  const near = create(), far = create();
  const refresh = distanceBatch(points,[near],[far]);
  const xs = m => Array.from({length:m.count},(_,i)=>m.instanceMatrix.array[16*i+12]);
  for (const [x,expected] of [[0,[0]],[21,[0,40]],[25,[40]],[80,[80]],[160,[]],[0,[0]]]) {
    refresh(x,0,20);
    assert.deepEqual(xs(near),expected);
    assert.deepEqual([...xs(near),...xs(far)].sort((a,b)=>a-b),[0,40,80]);
    assert.equal(near.visible,!!expected.length);
    const v = near.instanceMatrix.version;
    refresh(x,0,20);
    assert.equal(near.instanceMatrix.version,v);
  }
});

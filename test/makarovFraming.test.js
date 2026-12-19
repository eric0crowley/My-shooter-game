import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3,PerspectiveCamera,Vector3} from 'three';
import {WEAPON_MODELS} from '../src/progression/Loadout.js';
import {loadWithoutImages} from '../test-support/glb-helper.js';

test('Makarov slide clears the bottom touch strip in hip view',async()=>{
  const spec=WEAPON_MODELS.pistol.find(m=>m.id==='makarov');
  const model=(await loadWithoutImages(new URL('../public/'+spec.file,import.meta.url))).scene;
  const origin=new Vector3(...spec.viewOrigin);
  model.position.set(...spec.offset).multiplyScalar(.68).add(origin);
  model.scale.setScalar(.68*spec.gunScale);
  const bounds=new Box3().setFromObject(model);
  const camera=new PerspectiveCamera(72,844/390,.01,10);
  for(const z of [bounds.min.z,bounds.max.z]) {
    const tip=new Vector3(bounds.max.x,bounds.max.y,z).project(camera);
    assert.ok(tip.y>-.75 && tip.y<-.15 && tip.x>0 && tip.x<.6);
  }
});

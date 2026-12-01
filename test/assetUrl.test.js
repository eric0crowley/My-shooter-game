import test from 'node:test';
import assert from 'node:assert/strict';
import {assetUrl} from '../src/core/AssetUrl.js';
test('runtime recovered assets respect root, relative and prefixed Vite deployments',()=>{
  assert.equal(assetUrl('/recovered/weapons/m4a1.obj','/'),'/recovered/weapons/m4a1.obj');
  assert.equal(assetUrl('/recovered/audio/shot.wav','/my-game/'),'/my-game/recovered/audio/shot.wav');
  assert.equal(assetUrl('recovered/audio/shot.wav','./'),'./recovered/audio/shot.wav');
  assert.equal(assetUrl('/x','/my-game'),'/my-game/x');
});

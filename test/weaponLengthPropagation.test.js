import test from 'node:test';
import assert from 'node:assert/strict';
import {loadWithoutImages} from '../test-support/glb-helper.js';
import {RiggedLibrary, RiggedActor} from '../src/characters/RiggedCharacters.js';
import {PlayerBody} from '../src/player/ThirdPerson.js';
const load=p=>loadWithoutImages(new URL(`../public/${p}`,import.meta.url));

test('third-person rifle holder preserves actual template length for support hand solver',async()=>{
  const model=(await load('third-party/ual-characters/soldier.glb')).scene;
  const animations=(await load('third-party/ual-characters/animations.glb')).animations;
  const template=(await load('third-party/cc0-guns/bot_rifle.glb')).scene;
  template.userData.length=.56;
  const lib=new RiggedLibrary(model,model,animations);
  const body=new PlayerBody(lib,template);
  assert.ok(body.actor.gun && body.rifle);
  assert.equal(body.actor.gun.userData.length,.56);
  assert.equal(body.rifle.length,.56);
  assert.equal(template.userData.length,.56);
  body.actor.dispose();
});

test('third-person holder does not copy invalid gun length',async()=>{
  const model=(await load('third-party/ual-characters/soldier.glb')).scene;
  const animations=(await load('third-party/ual-characters/animations.glb')).animations;
  const template=(await load('third-party/cc0-guns/bot_rifle.glb')).scene;
  template.userData.length=-1;
  const body=new PlayerBody(new RiggedLibrary(model,model,animations),template);
  assert.equal(body.rifle.length,.6); // RifleRig fallback for invalid/missing metadata
  body.actor.dispose();
});

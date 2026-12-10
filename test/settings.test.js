import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings, saveSettings, normalizeSettings } from '../src/core/Settings.js';

const defMut = { lowGravity: false, oneShot: false, headshotOnly: false, infiniteAmmo: false };

test('input preferences clamp unsafe values and tolerate corrupt or blocked storage',()=>{
  assert.deepEqual(normalizeSettings({lookSensitivity:9,reduceMotion:true}),{lookSensitivity:1.8,reduceMotion:true,showStats:false,showRadar:true,highGraphics:false,graphics:'auto',fpsCap:60,dynamicResolution:true,cameraMode:'fpp',botDifficulty:'normal',music:true,announcer:true,gore:'full',fov:75,adsSensitivity:1,colorblind:'off',lang:'fa',aimAssist:true,fireMode:'manual',gyro:'off',gyroSensitivity:1,touchScale:1,hudScale:1,highContrast:false,reduceFlash:false,ambienceVolume:1,mutators:defMut});
  assert.equal(normalizeSettings({lookSensitivity:.1}).lookSensitivity,.5);
  assert.deepEqual(loadSettings({getItem(){return '{broken'}}),{lookSensitivity:1,reduceMotion:false,showStats:false,showRadar:true,highGraphics:false,graphics:'auto',fpsCap:60,dynamicResolution:true,cameraMode:'fpp',botDifficulty:'normal',music:true,announcer:true,gore:'full',fov:75,adsSensitivity:1,colorblind:'off',lang:'fa',aimAssist:true,fireMode:'manual',gyro:'off',gyroSensitivity:1,touchScale:1,hudScale:1,highContrast:false,reduceFlash:false,ambienceVolume:1,mutators:defMut});
  assert.equal(saveSettings({setItem(){throw Error('blocked')}},{}),false);
});
test('input preferences persist without relying on network',()=>{
  const map=new Map();const store={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)};
  assert.equal(saveSettings(store,{lookSensitivity:1.25,reduceMotion:true,reduceFlash:true,ambienceVolume:.6}),true);
  assert.deepEqual(loadSettings(store),{lookSensitivity:1.25,reduceMotion:true,showStats:false,showRadar:true,highGraphics:false,graphics:'auto',fpsCap:60,dynamicResolution:true,cameraMode:'fpp',botDifficulty:'normal',music:true,announcer:true,gore:'full',fov:75,adsSensitivity:1,colorblind:'off',lang:'fa',aimAssist:true,fireMode:'manual',gyro:'off',gyroSensitivity:1,touchScale:1,hudScale:1,highContrast:false,reduceFlash:true,ambienceVolume:.6,mutators:defMut});
});
test('radar defaults on and can be switched off',()=>{
  assert.equal(normalizeSettings({}).showRadar,true);
  assert.equal(normalizeSettings({showRadar:false}).showRadar,false);
});

test('high graphics (HDRI lighting) is opt-in',()=>{
  assert.equal(normalizeSettings({}).highGraphics,false);
  assert.equal(normalizeSettings({highGraphics:true}).highGraphics,true);
});

test('v1.3 settings: FOV, ADS sensitivity, colour-blind palette and language are clamped and validated', () => {
  assert.equal(normalizeSettings({fov:200}).fov,95); assert.equal(normalizeSettings({fov:10}).fov,60); assert.equal(normalizeSettings({fov:'x'}).fov,75);
  assert.equal(normalizeSettings({adsSensitivity:.73}).adsSensitivity,.75); assert.equal(normalizeSettings({adsSensitivity:9}).adsSensitivity,1.6);
  assert.equal(normalizeSettings({colorblind:'deutan'}).colorblind,'deutan'); assert.equal(normalizeSettings({colorblind:'pink'}).colorblind,'off');
  assert.equal(normalizeSettings({lang:'en'}).lang,'en'); assert.equal(normalizeSettings({lang:'de'}).lang,'fa');
});

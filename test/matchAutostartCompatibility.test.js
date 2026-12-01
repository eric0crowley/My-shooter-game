import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { LoadingReadiness } from '../src/core/LoadingReadiness.js';
const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const a=main.indexOf('function startGame('), b=main.indexOf("controls.addEventListener('lock'",a);
assert.ok(a>=0 && b>a);
const startSource=main.slice(a,b).trim();

test('actual match entry rejects S&D on a world without bomb sites before reset',()=>{
 let resets=0, error='';
 const ctx={contextRecovery:{canRender:true},retryMatchReward:null,world:{sites:null},currentMapId:'range',
  MAPS:[{id:'range'}],mapSupportsMode:(mode,map)=>mode!=='snd'||!!map?.snd,
  showError:message=>{error=message},preferences:{lang:'fa'},loadingMatchRejected:false,
  bootDiagnostics:{mark(){}},recoverDailyProgress:()=>true,soundEffects:{music(){}},
  normalizeMode:()=> 'training', resetGame:()=>{resets++;throw Error('reached reset')}, activeMode:'training',wasCrouched:false};
 if(main.includes('function showIncompatibleMapError(')) {
  const start=main.indexOf('function showIncompatibleMapError('), end=main.indexOf('\n// v1.5 menu 2:',start);
  ctx.showIncompatibleMapError=vm.runInNewContext(`(${main.slice(start,end).trim()})`,ctx);
 }
 const start=vm.runInNewContext(`(${startSource})`,ctx);
 assert.doesNotThrow(()=>start('snd',{requestPointer:false}));
 assert.equal(resets,0); assert.equal(ctx.activeMode,'training'); assert.match(error,/نقشه|سایت/);
 assert.equal(ctx.loadingMatchRejected,true);
});

test('rejected handoff can dismiss loading once resources are ready without claiming a match is prepared',()=>{
 const r=new LoadingReadiness(['world']);assert.equal(r.canDismiss({matchExpected:false,matchPrepared:false}),false);
 r.complete('world');assert.equal(r.canDismiss({matchExpected:false,matchPrepared:false}),true);
 assert.match(main,/matchExpected: !!loadingMatch && !loadingMatchRejected/);
 assert.match(main,/startGame\(mode, \{ requestPointer: false \}\)/);
});

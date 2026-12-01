import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const extract=(a,b)=>{const i=main.indexOf(a),j=main.indexOf(b,i); if(i<0||j<0) throw Error(a); return main.slice(i,j);};
const prime=extract('let audioPrimed = false;', "\naddEventListener('pointerdown', primeMenuAudio");
const setting=extract("const musicToggle = document.getElementById('music-toggle');", "\nconst goreSelect =");
function setup() {
  let resolve; const pending=new Promise(r=>resolve=r); const calls=[]; let change;
  const soundEffects={unlock:()=>pending, music:k=>calls.push(k),setMusicEnabled(){}};
  const button={checked:true,addEventListener:(name,fn)=>{if(name==='change')change=fn;}};
  const document={getElementById:id=>id==='music-toggle'?button:null};
  const startScreen={style:{display:''}}, preferences={music:true};
  const make=new Function('soundEffects','document','startScreen','preferences','saveSettings','preferenceStorage',`
    let running=false, gameOver=false; ${prime}\n${setting}
    return { prime:primeMenuAudio, running:v=>running=v, gameOver:v=>gameOver=v };
  `);
  const controls=make(soundEffects,document,startScreen,preferences,()=>{},{});
  return {resolve,calls,change:()=>change(),button,startScreen,controls};
}
test('deferred menu unlock does not start menu music after the menu is hidden and game is paused',async()=>{
  const f=setup(); f.controls.prime(); f.startScreen.style.display='none'; f.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(f.calls,[]);
});
test('deferred settings unlock does not start menu music after a match starts',async()=>{
  const f=setup(); f.change(); f.controls.running(true); f.startScreen.style.display='none'; f.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(f.calls,[]);
});
test('a completed unlock still starts menu music while the menu is open',async()=>{
  const f=setup(); f.controls.prime(); f.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(f.calls,['menu']);
});

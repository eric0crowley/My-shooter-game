import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const a = main.indexOf("  bootDiagnostics.mark('match-audio');");
const endToken = "}).catch(error => bootDiagnostics.failure('audio-start-failed', error, { fallbackReady: true }));";
const b = main.indexOf(endToken, a) + endToken.length;
assert.ok(a >= 0 && b > a);
const code = main.slice(a,b);
function setup(){
 let callbacks=[], calls=[];
 const soundEffects={unlock:()=>new Promise(r=>callbacks.push(r)),matchStart:()=>calls.push('start')};
 const ambience={start:id=>calls.push('ambience:'+id),setPaused:p=>calls.push('paused:'+p)};
 const make=new Function('soundEffects','ambience',`let matchAudioEpoch=0, running=true, gameOver=false, currentMapId='yard', ambiencePaused=false;
 const debugFlags={has:()=>false},bootDiagnostics={mark(){},failure(){}};
 return { run(){ ${code} }, epoch(){matchAudioEpoch++}, running(v){running=v}, gameOver(v){gameOver=v}, map(v){currentMapId=v} };`);
 return { c:make(soundEffects,ambience), callbacks,calls };
}
const flush=async()=>{await Promise.resolve();await Promise.resolve();};
test('match unlock completing after return to menu produces no match audio',async()=>{
 const f=setup();f.c.run();f.c.epoch();f.c.running(false);f.c.gameOver(true);f.callbacks[0]();await flush();assert.deepEqual(f.calls,[]);
});
test('old match unlock cannot start or override audio in a later match',async()=>{
 const f=setup();f.c.run();f.c.epoch();f.c.map('bazaar');f.c.run();f.callbacks[1]();await flush();f.callbacks[0]();await flush();assert.deepEqual(f.calls,['start','ambience:bazaar','paused:false']);
});
test('late unlock while paused starts ambience muted, without a match-start stinger',async()=>{
 const f=setup();f.c.run();f.c.running(false);f.callbacks[0]();await flush();assert.deepEqual(f.calls,['ambience:yard','paused:true']);
});
test('audio generation is invalidated on reset, end, and return to menu',()=>{
 const anchors=[/function resetGame\(mode = activeMode\) \{/,/function returnToMenu\(\) \{/,/function endGame\(\{[^)]*\) \{/];
 for(const re of anchors){
  const at=main.search(re); assert.ok(at>=0,`anchor ${re} exists`);
  const fragment=main.slice(at,at+450); assert.match(fragment,/matchAudioEpoch\+\+/);
 }
});

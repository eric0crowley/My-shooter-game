import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const flow=main.slice(main.indexOf('function startGame('),main.indexOf("\ncontrols.addEventListener('lock'"));
function fixture(touch=false) {
  return new Function(`
    let requests=0,entered=0,loadingMatchPrepared=false,wasCrouched=false,activeMode='training',ambiencePaused=false,matchAudioEpoch=0,running=false,gameOver=false,currentMapId='yard';
    const contextRecovery={canRender:true}, retryMatchReward=null, recoverDailyProgress=()=>true;
    const bootDiagnostics={mark(){},failure(){}}, debugFlags=new URLSearchParams();
    const soundEffects={unlock:()=>Promise.resolve(),matchStart(){},music(){}},ambience={start(){},setPaused(){}};
    const normalizeMode=x=>x, resetGame=()=>{}, isTouchDevice=${touch},enterGame=()=>entered++;
    const startScreen={style:{display:'flex'}},pauseScreen={style:{display:'none'}};
    const controls={lock(){requests++}},requestGamePointerLock=()=>requests++;
    ${flow}
    return {startGame,state:()=>({requests,entered,prepared:loadingMatchPrepared,start:startScreen.style.display,pause:pauseScreen.style.display})};
  `)();
}
test('actual desktop autostart prepares the match and exposes Resume without a gesture-less lock request',()=>{
  const f=fixture();f.startGame('training',{requestPointer:false});
  assert.deepEqual(f.state(),{requests:0,entered:0,prepared:true,start:'none',pause:'flex'});
});
test('actual direct desktop Start still requests lock but does not start simulation itself',()=>{
  const f=fixture();f.startGame('training');assert.equal(f.state().requests,1);assert.equal(f.state().entered,0);
});
test('touch autostart still enters directly and never requests pointer lock',()=>{
  const f=fixture(true);f.startGame('training',{requestPointer:false});
  assert.equal(f.state().requests,0);assert.equal(f.state().entered,1);assert.equal(f.state().prepared,true);
});

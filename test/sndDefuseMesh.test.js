import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SndDirector } from '../src/ai/SndBots.js';

// Connect the actual main callback to the real director's mesh synchronizer.
test('bot or player defuse hides the planted bomb mesh immediately', () => {
  const src=readFileSync(new URL('../src/main.js', import.meta.url),'utf8');
  const start=src.indexOf('enemyMgr.onSndEvent = (event, bot) => {');
  const end=src.indexOf('\nconst { flushPendingKills',start);
  assert.ok(start>=0 && end>start);
  const callback=src.slice(start,end);
  for (const actor of ['bot','player']) {
    const snd={bomb:{state:'defused'}}, mesh={visible:true};
    const dir=Object.create(SndDirector.prototype); Object.assign(dir,{state:snd,bombMesh:mesh});
    const enemyMgr={snd:dir}, combatFeed={showBanner(){}};
    new Function('enemyMgr','activeMode','combatFeed','snd','soundEffects',callback)(enemyMgr,'snd',combatFeed,snd,{});
    enemyMgr.onSndEvent('defused',{team:'ally',sndName:actor});
    assert.equal(mesh.visible,false,actor);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const main = read('src/main.js');
const lifecycle = read('src/match/Lifecycle.js');
const frameLoop = read('src/match/FrameLoop.js');
const hud = read('src/ui/HUD.js');
const manager = read('src/ai/EnemyManager.js');
const menu = read('src/ui/MenuV2.js');
const html = read('index.html');

test('free-for-all is a real mode: card, launch, setup, clock and respawn are all wired', () => {
  const main = read('src/main.js');
  const combat = read('src/match/CombatFeedbackBinder.js');
  const lifecycle = read('src/match/Lifecycle.js');
  const frameLoop = read('src/match/FrameLoop.js');
  const hud = read('src/ui/HUD.js');
  const manager = read('src/ai/EnemyManager.js');
  const menu = read('src/ui/MenuV2.js');
  const html = read('index.html');

  assert.match(menu, /id: 'ffa'/, 'menu card');
  assert.match(html, /id="start-ffa-btn"/, 'card markup');
  assert.match(main, /import \{ FfaState, FFA, ffaRanking, pickFfaSpawn \}/, 'state imported');
  assert.match(main, /mode === 'ffa'/, 'normalizeMode accepts it');
  assert.match(lifecycle, /nextMode === 'ffa' \? ffaStartOptions\(\) : null/, 'the manager gets the state + layout');
  assert.match(frameLoop, /if \(state\.activeMode === 'ffa'\) \{ updateFfa\(dt\);/, 'the match clock runs every frame');
  assert.match(combat, /activeMode === 'ffa'[\s\S]{0,80}ffaPlayerDied\(\)/, 'player death respawns in FFA');
  assert.match(lifecycle, /ffaState\.reset\(\[\{ id: 'player'/, 'the scoreboard is reset with the real bots');
});

test('the enemy manager routes ffa mode and credits kills to the scoreboard', () => {
  assert.match(manager, /mode === 'ffa'/, 'start() accepts ffa');
  assert.match(manager, /this\.ffa = new FfaDirector\(/, 'director created');
  assert.match(manager, /this\.ffa\.onBotDied\(enemy\)/, 'kills reach the leaderboard');
  assert.match(manager, /this\.ffa\.update\(dt,/, 'director ticks (respawns)');
  assert.match(manager, /this\.manager\.snd \|\| this\.manager\.team \|\| this\.manager\.ffa/, 'bots step through the ffa director');
});

test('the HUD shows your kills against the leader instead of a team score', () => {
  assert.match(hud, /isFfa = stats\.mode === 'ffa'/);
  assert.match(hud, /همه علیه همه · ۸ نفر/);
  // the team/FFA panel is handed to updateTeam after updateSnd (which must not hide it in between)
  assert.match(hud, /this\.updateTeam\(teamPanel \? \(isTeam \? stats\.team : stats\.ffa\) : null\)/);
  assert.match(hud, /updateSnd\(isSnd \? stats\.snd : null, \{ keepPanel: teamPanel \}\)/);
  assert.match(hud, /رهبر \$\{t\.leader\.name\}/);
});

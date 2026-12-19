import { pickTeamSpawn } from '../modes/TeamModes.js';

/**
 * Mode-specific runtime controllers (Gun Game, Team/Dom/HP, FFA, S&D, Streaks)
 * extracted from src/main.js.
 */
export function createModeControllers({
  THREE,
  document,
  world,
  camera,
  player,
  weapon,
  grenades,
  enemyMgr,
  explosionFx,
  soundEffects,
  combatFeed,
  scoreKeeper,
  matchStats,
  statsActor,
  numberFa,
  clearInput,
  updateHud,
  endGame,
  dailyEvent,
  scheduleMatchEffect,
  getMainMenu,
  debugFlags,
  isTouchDevice,
  preferences,
  preferenceStorage,
  state,
  constants,
  helpers,
}) {
  const { GUN_LADDER, GG_RESPAWN_DELAY, TEAM, TDM, DOM, HP, TEAM_LABEL, FFA, SND, SND_REASON } = constants;
  const {
    ggTierName, ggEquip, pickRespawn, openYaw, teamSpawns, pickFlagSpots,
    pickFfaSpawn, ffaRanking, playerFeetPosition,
    usesStreaks, getStreak, airstrikePoints, renderStreakMenu, normalizeStreakPrefs, saveStreakPrefs,
    sndPlacePlayer, teamPlacePlayer, ffaPlacePlayer,
  } = helpers;

  function gunGameKill() {
    if (state.gameOver || state.gunGame.finished) return;
    const r = state.gunGame.playerKill();
    if (r.won) { queueMicrotask(() => { if (!state.gameOver) endGame({ gg: 'win' }); }); return; }
    if (r.promoted) {
      dailyEvent('gglevel');
      soundEffects.tone(660, 0.12, 'triangle', 0.07, 1320);
      combatFeed.showBanner(
        state.gunGame.isFinal ? 'سلاح آخر!' : `سلاح ${numberFa.format(state.gunGame.level + 1)} از ${numberFa.format(GUN_LADDER.length)}`,
        ggTierName(r.tier),
        state.gunGame.isFinal ? 'streak' : 'clear',
      );
      ggEquip();
    }
    updateHud();
  }
  function gunGameDeath() {
    soundEffects.death();
    const attacker = enemyMgr.lastAttacker;
    const r = state.gunGame.playerDied(Number.isInteger(attacker?.slot) ? attacker.slot : null);
    scoreKeeper.died();
    clearInput();
    weapon.setTrigger(false);
    if (r?.won) { endGame({ gg: 'lose' }); return; }
    document.body.classList.add('gg-dead');
    combatFeed.showBanner('کشته شدی', r ? `${r.bot.name} رفت سلاح ${numberFa.format(r.bot.level + 1)}` : 'بازگشت به میدان…', 'wave');
    state.ggRespawn = GG_RESPAWN_DELAY;
    updateHud();
  }
  function gunGameRespawn() {
    const bots = enemyMgr.enemies.filter(e => e.alive).map(e => e.group.position);
    const points = [world.playerSpawn, ...world.enemySpawns];
    const p = pickRespawn(points, bots);
    player.reset(new THREE.Vector3(p.x, world.playerSpawn.y, p.z), openYaw(p, world.colliders));
    document.body.classList.remove('gg-dead');
    ggEquip();
  }
  function updateGunGame(dt) {
    if (state.ggRespawn > 0) {
      state.ggRespawn -= dt;
      if (state.ggRespawn <= 0) { state.ggRespawn = 0; gunGameRespawn(); }
    }
    const r = state.gunGame.update(dt);
    if (r?.won) { endGame({ gg: 'lose' }); return; }
    if (r && r.bot.level === GUN_LADDER.length - 1) combatFeed.showBanner(`${r.bot.name} به سلاح آخر رسید!`, 'عجله کن', 'wave');
    if (r) updateHud();
  }

  // ---------- Killstreaks ----------
  const streakBtn = document.getElementById('streak-btn');
  function updateStreakButton() {
    if (!streakBtn) return;
    const id = usesStreaks(state.activeMode) && !state.lanRole ? state.streakTracker.next : null;
    const s = id && getStreak(id);
    streakBtn.hidden = !s;
    if (s) {
      streakBtn.querySelector('span').textContent = s.icon;
      streakBtn.querySelector('small').textContent = s.name;
      streakBtn.dataset.count = state.streakTracker.ready.length > 1 ? numberFa.format(state.streakTracker.ready.length) : '';
    }
  }
  function streakEarned(ids) {
    for (const id of ids) {
      const s = getStreak(id);
      combatFeed.showBanner(`${s.name} آماده است`, isTouchDevice ? 'دکمهٔ بالا-راست را بزن' : 'کلید ۵', 'streak');
      soundEffects.tone(880, .16, 'triangle', .07, 1320);
    }
    if (ids.length) updateStreakButton();
  }
  function aimPoint() {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const p = camera.position.clone();
    for (let d = 0; d < 70; d += .5) {
      p.addScaledVector(dir, .5);
      if (p.y <= 0) return { x: p.x, z: p.z };
      for (const b of world.colliders) {
        if (p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ && p.y < b.maxY && p.y > (b.minY || 0)) {
          return { x: p.x - dir.x, z: p.z - dir.z };
        }
      }
    }
    return { x: camera.position.x + dir.x * 25, z: camera.position.z + dir.z * 25 };
  }
  function useStreak() {
    if (!state.running || state.gameOver || !usesStreaks(state.activeMode) || player.alive === false) return;
    const id = state.streakTracker.use();
    if (!id) return;
    dailyEvent('streak');
    const s = getStreak(id), now = enemyMgr.elapsed;
    if (id === 'resupply') {
      weapon.refill();
      grenades.count = Math.max(grenades.count, 4);
      player.health = player.maxHealth;
      soundEffects.pickup();
    } else if (id === 'uav') {
      state.uavUntil = now + s.duration;
      soundEffects.tone(420, .5, 'sine', .05, 840);
    } else if (id === 'airstrike') {
      const t = aimPoint();
      airstrikePoints(t, camera.rotation.y).forEach((q, i) => state.strikeQueue.push({ at: now + 2.2 + i * .22, x: q.x, z: q.z }));
      soundEffects.noise?.(2.4, .07, 700);
    } else if (id === 'barrage') {
      const targets = enemyMgr.enemies.filter(e => e.alive && e.team !== 'ally').sort(() => Math.random() - .5).slice(0, 3);
      targets.forEach((e, k) => {
        for (let i = 0; i < 3; i++) state.strikeQueue.push({ at: now + 2.5 + k * 1.1 + i * .25, follow: e, ox: (Math.random() - .5) * 3, oz: (Math.random() - .5) * 3 });
      });
      soundEffects.noise?.(1.6, .06, 500);
    }
    combatFeed.showBanner(s.name, id === 'airstrike' ? 'هواپیما در راه است' : id === 'barrage' ? 'توپخانه شلیک کرد' : s.text, 'streak');
    updateStreakButton();
    updateHud();
  }
  if (streakBtn) streakBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); useStreak(); });
  addEventListener('keydown', (e) => { if (e.code === 'Digit5' && state.running) useStreak(); });
  {
    const menuEl = document.getElementById('streak-menu');
    const draw = () => renderStreakMenu(
      menuEl,
      state.streakPrefs,
      (p) => { state.streakPrefs = normalizeStreakPrefs(p); saveStreakPrefs(preferenceStorage, state.streakPrefs); draw(); },
      (n) => numberFa.format(n),
    );
    draw();
  }

  // ---------- Team / Domination / Hardpoint ----------
  function teamPlayerDied() {
    soundEffects.death();
    scoreKeeper.died();
    clearInput();
    weapon.setTrigger(false);
    const by = enemyMgr.lastAttacker;
    matchStats.playerDied(statsActor(by));
    if (state.teamState.addKill('enemy')) updateHud();
    combatFeed.botKill(by?.sndName || 'دشمن', 'تو', { killerAlly: false });
    document.body.classList.add('gg-dead');
    combatFeed.showBanner('کشته شدی', `بازگشت تا ${numberFa.format(TEAM.respawn)} ثانیه`, 'wave');
    state.teamRespawn = TEAM.respawn;
    updateHud();
  }
  function teamRespawnPlayer() {
    const threats = enemyMgr.enemies.filter(e => e.alive && e.team === 'enemy').map(e => e.group.position);
    const layout = state.getTeamLayout();
    const occupied = enemyMgr.enemies.filter(e => e.alive && e.team === 'ally').map(e => e.group.position);
    // The player keeps first choice of the safest available pad.
    const best = pickTeamSpawn(layout.ally, threats, () => 0, occupied);
    teamPlacePlayer(best);
    weapon.setLoadout(getMainMenu().loadout, { deferViewBuild: true });
    weapon.onConfigSync?.();
    weapon.reset();
    weapon.setTrigger(false);
    grenades.reset();
  }
  function teamHudStats() {
    const s = state.teamState;
    return {
      mode: s.mode, us: s.score.ally, them: s.score.enemy, limit: s.cfg.scoreLimit, phase: s.phase,
      timer: s.phase === 'prep' ? s.timer : s.clock,
      flags: s.flags.map(f => ({ name: f.name, owner: f.owner, progress: f.progress, contested: f.contested })),
      dead: state.teamRespawn > 0 ? state.teamRespawn : 0,
      hillClock: s.mode === 'hp' ? s.hillClock : 0,
    };
  }
  function teamAnnounce() {
    const s = state.teamState;
    const sub = s.mode === 'dom' ? `پرچم‌های A، B و C را بگیر · تا ${numberFa.format(DOM.scoreLimit)} امتیاز`
      : s.mode === 'hp' ? `منطقه را نگه دار؛ هر ثانیه یک امتیاز · هر ${numberFa.format(HP.rotate)} ثانیه جابه‌جا می‌شود · تا ${numberFa.format(HP.scoreLimit)}`
      : `اولین تیم با ${numberFa.format(TDM.scoreLimit)} حذف برنده است`;
    combatFeed.showBanner(`${TEAM_LABEL[s.mode]} · ۴ در برابر ۴`, sub, 'wave');
  }
  function teamRadarMarks() {
    const col = { ally: '#3fa9ff', enemy: '#ff4a3d' };
    return state.teamState.flags.map(f => ({ x: f.x, z: f.z, label: f.name, color: f.contested ? '#ffc04a' : col[f.owner] || '#e8e2d0' }));
  }

  // ---------- Free-for-all ----------
  function ensureFfaLayout() {
    if (state.ffaLayout) return state.ffaLayout;
    const nav = enemyMgr.navigation;
    const spawns = teamSpawns(world, nav);
    const all = [];
    for (const p of [...spawns.ally, ...spawns.enemy]) {
      if (all.every(a => Math.hypot(a.x - p.x, a.z - p.z) > 4)) all.push({ x: p.x, z: p.z });
    }
    state.ffaLayout = { spawns: all, flags: pickFlagSpots(nav, world.bounds, world.flagSpots), centre: { x: 0, z: 0 } };
    return state.ffaLayout;
  }
  function ffaStartOptions() { return { state: state.ffaState, layout: ensureFfaLayout() }; }
  function ffaThreats() { return enemyMgr.enemies.filter(e => e.alive).map(e => e.group.position); }
  function ffaPlayerDied() {
    soundEffects.death();
    scoreKeeper.died();
    clearInput();
    weapon.setTrigger(false);
    const by = enemyMgr.lastAttacker;
    matchStats.playerDied(statsActor(by));
    if (state.ffaState && by?.ffaId) state.ffaState.addKill(by.ffaId, 'player');
    combatFeed.botKill(by?.sndName || 'دشمن', 'تو', { killerAlly: false });
    document.body.classList.add('gg-dead');
    combatFeed.showBanner('کشته شدی', `بازگشت تا ${numberFa.format(FFA.respawn)} ثانیه`, 'wave');
    state.ffaRespawn = FFA.respawn;
    updateHud();
  }
  function ffaRespawnPlayer() {
    const spot = pickFfaSpawn(ensureFfaLayout().spawns, ffaThreats(), { fallback: { x: 0, z: 0 } });
    ffaPlacePlayer(spot);
    weapon.setLoadout(getMainMenu().loadout, { deferViewBuild: true });
    weapon.onConfigSync?.();
    weapon.reset();
    weapon.setTrigger(false);
    grenades.reset();
  }
  function ffaAnnounce() {
    combatFeed.showBanner('همه علیه همه', `۸ نفر، هر کس برای خودش · اولین نفر با ${numberFa.format(FFA.scoreLimit)} حذف`, 'wave');
  }
  function updateFfa(dt) {
    const ffaState = state.ffaState;
    if (!ffaState) return;
    if (state.ffaRespawn > 0) { state.ffaRespawn -= dt; if (state.ffaRespawn <= 0) { state.ffaRespawn = 0; ffaRespawnPlayer(); } }
    for (const ev of ffaState.update(dt)) {
      if (ev.type === 'live') { combatFeed.showBanner('برو!', 'همه علیه همه', 'clear'); soundEffects.matchStart(); }
      else if (ev.type === 'over') { endGame({ team: ev.winner === 'player' ? 'win' : 'lose', ffa: ffaRanking(ffaState.leaderboard()) }); return; }
    }
    if (ffaState.over && !state.gameOver) { endGame({ team: ffaState.winner === 'player' ? 'win' : 'lose', ffa: ffaRanking(ffaState.leaderboard()) }); return; }
    if (ffaState.phase === 'live') updateHud();
  }

  // ---------- Search & Destroy ----------
  function sndHudStats() {
    const dir = enemyMgr.snd, snd = state.snd, side = snd.playerSide;
    const allies = dir.teamBots('ally'), enemies = dir.teamBots('enemy');
    return {
      round: snd.round, side, us: snd.us, them: snd.them, phase: snd.phase, timer: snd.timer,
      fuse: snd.bomb.fuse, site: snd.bomb.site || '',
      allyAlive: allies.filter(b => b.alive).length + (player.alive !== false ? 1 : 0), allyTotal: allies.length + 1,
      enemyAlive: enemies.filter(b => b.alive).length, enemyTotal: enemies.length,
      carrier: snd.bomb.state === 'carried' && snd.bomb.carrier === 'player' && player.alive !== false,
    };
  }
  function sndStartOptions() {
    return { state: state.snd, layout: { sites: world.sites, attackerSpawns: world.attackerSpawns, defenderSpawns: world.defenderSpawns } };
  }
  function sndPlayerDied() {
    soundEffects.death();
    scoreKeeper.died();
    clearInput();
    weapon.setTrigger(false);
    state.sndHold = false;
    const droppedFeet = playerFeetPosition(player);
    droppedFeet.y = player.floorY ?? droppedFeet.y;
    const r = state.snd.actorDied('player', droppedFeet);
    if (r?.dropped) enemyMgr.snd?.syncBombMesh();
    const by = enemyMgr.lastAttacker;
    matchStats.playerDied(statsActor(by));
    combatFeed.botKill(by?.sndName || 'دشمن', 'تو', { killerAlly: false });
    document.body.classList.add('gg-dead');
    if (state.snd.phase !== 'end') combatFeed.showBanner('کشته شدی', r?.dropped ? 'بمب افتاد — هم‌تیمی‌ها برش می‌دارند' : 'تماشای هم‌تیمی تا راند بعد', 'wave');
    updateHud();
  }
  function sndRoundBanner() {
    const snd = state.snd;
    const won = snd.roundWinner === 'ally';
    const title = snd.over ? (snd.over === 'ally' ? 'پیروزی!' : 'شکست') : (won ? 'راند را بردید' : 'راند را باختید');
    combatFeed.showBanner(title, `${SND_REASON[snd.reason] || ''} · ${numberFa.format(snd.us)} : ${numberFa.format(snd.them)}`, won ? 'clear' : 'wave');
    soundEffects.tone(won ? 660 : 300, .35, won ? 'triangle' : 'sawtooth', .07, won ? 990 : 200);
  }
  function sndAnnounceRound() {
    const snd = state.snd;
    const side = snd.playerSide === 'att' ? 'حمله' : 'دفاع';
    const sub = snd.playerSide === 'att' ? 'بمب را در سایت A یا B بکار' : 'از سایت‌ها دفاع کن';
    combatFeed.showBanner(`راند ${numberFa.format(snd.round)} · ${side}`, snd.isMatchPoint ? 'امتیاز مسابقه!' : sub, 'wave');
  }
  function updateSnd(dt, { sndBombExploded, sndActionEl, sndActionLabel }) {
    const dir = enemyMgr.snd, snd = state.snd;
    if (!dir || !snd) return;
    const pos = playerFeetPosition(player), alive = player.alive !== false;
    if (alive && snd.playerSide === 'att' && snd.bomb.state === 'dropped' && snd.tryPickup('player', pos)) {
      dir.syncBombMesh();
      combatFeed.showBanner('بمب را برداشتی', 'برو سمت سایت A یا B', 'clear');
    }
    const canPlant = alive && snd.canPlant('player', pos);
    const canDefuse = alive && snd.playerSide === 'def' && snd.canDefuse(pos);
    let progress = 0;
    if (state.sndHold && canPlant) {
      const r = snd.plantTick('player', dt, pos);
      progress = r?.progress || 0;
      if (r?.done) {
        dir.syncBombMesh();
        enemyMgr.onSndEvent('planted', { team: 'ally', sndName: 'تو' });
        scoreKeeper.score += 100;
        combatFeed.setScore(scoreKeeper.score);
      }
    } else snd.cancelPlant('player');
    if (state.sndHold && canDefuse) {
      const r = snd.defuseTick('player', dt, pos);
      progress = r?.progress || 0;
      if (r?.done) {
        enemyMgr.onSndEvent('defused', { team: 'ally', sndName: 'تو' });
        scoreKeeper.score += 150;
        combatFeed.setScore(scoreKeeper.score);
      }
    } else snd.cancelDefuse('player');
    state.sndActionOn = canPlant || canDefuse;
    if (sndActionEl) {
      sndActionEl.classList.toggle('on', state.sndActionOn);
      sndActionEl.classList.toggle('defuse', canDefuse);
      sndActionEl.style.setProperty('--p', progress.toFixed(3));
      const label = canDefuse ? 'خنثی' : 'کاشتن';
      if (sndActionLabel.textContent !== label) sndActionLabel.textContent = label;
    }
    if (snd.phase === 'planted') {
      state.sndBeep -= dt;
      if (state.sndBeep <= 0) {
        state.sndBeep = Math.max(.18, snd.bomb.fuse / SND.fuse * 1.4);
        const p = snd.bomb.pos, d = Math.hypot(pos.x - p.x, pos.z - p.z);
        soundEffects.tone(1500, .06, 'square', Math.max(.015, .07 - d * .0015), 1500);
      }
    }
    const events = snd.update(dt, dir.alive(player));
    for (const ev of events) {
      if (ev === 'live') { combatFeed.showBanner('برو!', snd.playerSide === 'att' ? 'حمله' : 'دفاع', 'clear'); soundEffects.matchStart(); }
      if (ev === 'live' && debugFlags.has('sndsite')) {
        const site = world.sites[debugFlags.get('sndsite') || 'A'] || world.sites.A;
        const q = site.plants[0];
        player.reset(new THREE.Vector3(q.x, (site.y ?? 0) + player.eyeHeight, q.z), 0);
        if (debugFlags.has('sndhold')) state.sndHold = true;
      } else if (ev === 'end') {
        if (snd.bomb.state === 'exploded') sndBombExploded();
        sndRoundBanner();
        if (snd.roundWinner === 'ally') dailyEvent('sndround');
      } else if (ev === 'round') {
        dir.beginRound();
        sndPlacePlayer();
        sndAnnounceRound();
      } else if (ev === 'half') {
        scheduleMatchEffect(() => { if (state.activeMode === 'snd') combatFeed.showBanner('تعویض نیمه', 'حالا شما مدافع هستید', 'streak'); }, 1600);
      } else if (ev === 'match') {
        endGame({ snd: snd.over === 'ally' ? 'win' : 'lose' });
        return;
      }
    }
    if (!alive) {
      const mate = dir.teamBots('ally').find(b => b.alive);
      if (mate) {
        const y = mate.group.rotation.y, mp = mate.group.position;
        camera.position.lerp(new THREE.Vector3(mp.x - Math.sin(y) * 2.6, 2.5, mp.z - Math.cos(y) * 2.6), Math.min(1, dt * 6));
        camera.rotation.set(-.32, y + Math.PI, 0, 'YXZ');
      }
    }
  }
  function sndRadarMarks() {
    const out = [];
    for (const s of Object.values(world.sites || {})) {
      out.push({ x: s.x, z: s.z, label: s.name, color: state.snd?.bomb.site === s.name ? '#ff4a3d' : '#ffb347' });
    }
    const b = state.snd?.bomb;
    if (b && (b.state === 'planted' || (b.state === 'dropped' && state.snd.playerSide === 'att'))) {
      out.push({ x: b.pos.x, z: b.pos.z, label: '✹', color: '#ff4a3d', fill: 'rgba(60,0,0,.8)' });
    }
    return out;
  }

  return {
    gunGameKill, gunGameDeath, gunGameRespawn, updateGunGame,
    updateStreakButton, streakEarned, aimPoint, useStreak,
    teamPlayerDied, teamRespawnPlayer, teamHudStats, teamAnnounce, teamRadarMarks,
    ensureFfaLayout, ffaStartOptions, ffaThreats, ffaPlayerDied, ffaRespawnPlayer, ffaAnnounce, updateFfa,
    sndHudStats, sndStartOptions, sndPlayerDied, sndRoundBanner, sndAnnounceRound, updateSnd, sndRadarMarks,
  };
}

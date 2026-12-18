/**
 * Enemy, weapon hit, player damage/death, and wave-lifecycle event bindings
 * extracted from src/main.js.
 */
export function bindCombatEvents({
  camera,
  world,
  player,
  weapon,
  enemyMgr,
  hud,
  shotEffects,
  killFx,
  damageFlinch,
  weaponMotion,
  killcamRing,
  killcamReplay,
  cameraFeel,
  haptics,
  soundEffects,
  combatFeed,
  scoreKeeper,
  matchStats,
  statsActor,
  callouts,
  preferences,
  numberFa,
  isTeamMode,
  relativeBearing,
  groundSurface,
  sendEnemyDamage,
  creditKill,
  getPhase2,
  getPlayerBodyCtl,
  getZombiePerks,
  getZombieSession,
  offerPerks,
  gunGameDeath,
  teamPlayerDied,
  ffaPlayerDied,
  sndPlayerDied,
  brRuntime,
  clearInput,
  endGame,
  state,
}) {
  function flushPendingKills() {
    for (const enemy of state.pendingKills) creditKill(enemy, { explosion: true });
    state.pendingKills = [];
  }

  enemyMgr.onKillEvent = (enemy, killerId) => {
    const activeMode = state.activeMode;
    const nonPlayerKill = activeMode === 'br' ? killerId !== 'player'
      : activeMode === 'ffa' ? !!enemy.lastHit?.by
        : (activeMode === 'snd' || isTeamMode(activeMode)) && (enemy.team === 'ally' || enemy.lastHit?.by);
    if (nonPlayerKill) {
      const by = activeMode === 'br' && !killerId ? null : enemy.lastHit?.by;
      combatFeed.botKill(by?.sndName || '—', enemy.sndName || 'ربات', { killerAlly: by?.team === 'ally' });
      matchStats.botKill(statsActor(by), statsActor(enemy), by?.team || null);
      if (enemy.group) soundEffects.bodyfall(enemy.group.position, camera.position, camera);
      return;
    }
    if (enemy.kind === 'zombie' && enemy.group) soundEffects.zombieDie(enemy.group.position, camera.position, camera, enemy.role);
    if (enemy.group) soundEffects.bodyfall(enemy.group.position, camera.position, camera);
    const heal = getZombiePerks().getKillHeal();
    if (heal && player.alive && state.lanRole !== 'client' && !state.remoteDamage) {
      player.health = Math.min(player.maxHealth, player.health + heal);
    }
    if (state.lanRole === 'client') return;
    if (state.remoteDamage) { combatFeed.teammateKill?.(enemy); return; }
    soundEffects.tone(680, 0.09, 'triangle', 0.06, 920);
    state.pendingKills.push(enemy);
  };

  enemyMgr.onZombieMob = (wave) => { soundEffects.waveStart(wave); combatFeed.showBanner('هجوم از پشت!', 'مراقب پشت سرت باش', 'wave'); };
  enemyMgr.onCallerTriggered = () => { soundEffects.waveStart(enemyMgr.wave); combatFeed.showBanner('فریاد هجوم‌آور!', 'گلهٔ زامبی‌ها تحریک شدند', 'wave'); };
  enemyMgr.onZombieTelegraph = (enemy) => { if (enemy.group) soundEffects.zombieAttack(enemy.group.position, camera.position, camera, enemy.role); };
  enemyMgr.onWaveStart = (wave) => {
    soundEffects.waveStart(wave);
    const sub = wave >= 3 && wave % 3 === 0 ? 'غول‌پیکر در راه است' : wave === 2 ? 'زامبی‌های دونده اضافه شدند' : 'آماده باش';
    combatFeed.showBanner(`موج ${numberFa.format(wave)}`, sub, 'wave');
  };

  function runFeedDemo() {
    const victim = () => ({ kind: state.activeMode === 'zombie' ? 'zombie' : 'bot', role: ['walker', 'stalker', 'breaker'][Math.floor(Math.random() * 3)] });
    const gun = (headshot) => () => { enemyMgr.onKillEvent(victim()); weapon.onHit({ killed: true, headshot }); };
    const boom = () => enemyMgr.onKillEvent(victim());
    [[3000, gun(true)], [5500, gun(false)], [8000, boom], [10500, gun(false)], [13000, gun(true)]]
      .forEach(([ms, fn]) => setTimeout(() => { if (!state.gameOver) fn(); }, ms));
  }

  enemyMgr.onWaveCleared = (wave) => {
    const zRes = state.activeMode === 'zombie' ? getZombieSession().onWaveCleared(wave) : null;
    if (state.activeMode === 'zombie' && state.lanRole !== 'client' && !zRes?.victory) offerPerks();
    const bonus = 100 * wave;
    scoreKeeper.score += bonus;
    combatFeed.setScore(scoreKeeper.score);
    combatFeed.showBanner(`موج ${numberFa.format(wave)} پاک شد`, `پاداش +${numberFa.format(bonus)}`, 'clear');
  };

  weapon.onEnemyHit = (enemy, amount, point, dir, part) => {
    if (enemy.alive === false && weapon.skinFx?.kill) killFx.play(enemy, weapon.skinFx.kill, weapon.skinFx.killPower);
    if (point && dir) {
      const armorHit = enemyMgr.lastPlayerArmorHit;
      if (armorHit?.armor) shotEffects.armorHit?.(point, dir, { broken: !!armorHit.broken });
      if (!armorHit?.armor || armorHit?.broken || enemy.alive === false) {
        shotEffects.bloodHit(point, dir, { gore: preferences.gore, headshot: part === 'head', kill: enemy.alive === false, floorY: enemy.group?.position?.y || 0, colliders: world?.colliders });
      }
    }
    sendEnemyDamage(enemy, amount);
  };

  player.onDamage = (amount, source) => {
    hud.showDamage();
    const bearing = source ? relativeBearing(camera.position, camera.rotation.y, source) : 0;
    if (source) {
      hud.showDamageDirection(bearing);
      state.lastDamageSource = { x: source.x, y: source.y || 0, z: source.z };
    }
    soundEffects.damage(amount);
    const flinch = weapon.flinch(amount, { reduceMotion: preferences.reduceMotion });
    if (flinch) cameraFeel.addTrauma(.18 * flinch);
    damageFlinch.trigger(amount, bearing, { reduceMotion: preferences.reduceMotion, scoped: !!(weapon.scoped && weapon.aimBlend > 0.5) });
    haptics.damage(amount);
  };

  player.onDeath = () => {
    const activeMode = state.activeMode;
    if (state.gameOver) return;
    // Other mode controllers account for deaths themselves (including BR revives).
    if (['training','zombie','gungame'].includes(activeMode)) {
      matchStats.playerDied(statsActor(enemyMgr.lastAttacker));
    }
    if (activeMode === 'gungame') { gunGameDeath(); return; }
    if (activeMode === 'snd') { sndPlayerDied(); return; }
    if (isTeamMode(activeMode)) { teamPlayerDied(); return; }
    if (activeMode === 'ffa') { ffaPlayerDied(); return; }
    if (activeMode === 'br') {
      brRuntime.onPlayerDeath({ player, soundEffects, scoreKeeper, clearInput, weapon, enemyMgr, matchStats, statsActor, combatFeed, endGame });
      return;
    }
    if (killcamReplay && killcamRing && !state.lanRole && killcamRing.count >= 10) {
      const frames = killcamRing.snapshot();
      const en = preferences.lang === 'en';
      clearInput?.();
      state.running = false;
      const started = killcamReplay.start({
        frames,
        camera,
        title: en ? 'KILLCAM' : 'بازپخش حذف',
        subtitle: en ? 'Last 3.5s' : '۳٫۵ ثانیهٔ پایانی',
        lang: preferences.lang,
        onFinish: () => endGame(),
      });
      if (started) return;
    }
    endGame();
  };
  player.onLand = (speed) => {
    soundEffects.land(speed, groundSurface());
    if (speed >= 5 && player.alive !== false) {
      enemyMgr.hearAt?.({ x: camera.position.x, y: player.floorY ?? 0, z: camera.position.z }, 'land', { playerNoise: true });
    }
    weapon.land(speed);
    weaponMotion?.onLand?.(speed);
    cameraFeel.land(speed);
    if (speed >= 2.2) getPlayerBodyCtl?.()?.land?.();
  };

  void callouts;
  void getPhase2;

  return { flushPendingKills, runFeedDemo };
}

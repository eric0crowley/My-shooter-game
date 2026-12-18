export function createMatchLifecycle({ state, deps }) {
  const {
    THREE, document, scene,
    getContextRecovery, bootDiagnostics, debugFlags,
    world, MAPS, currentMapId, mapSupportsMode, normalizeMode,
    player, weapon, ballistics, grenades, barrels, controls, requestGamePointerLock,
    enemyMgr, brRuntime, gunGame, snd,
    ensureTeamLayout, getTeamLayout, teamStartOptions, teamPlacePlayer, teamAnnounce,
    ensureFfaLayout, ffaStartOptions, ffaPlacePlayer, ffaThreats, pickFfaSpawn,
    sndStartOptions, sndPlacePlayer, sndAnnounceRound, ggEquip,
    armPlayerShield, scheduleMatchEffect,
    isTeamMode, isTouchDevice, useDetailedBotModels, applyMatchMutators, resetPickups,
    resetStamina, stamina, resetPerks, usesSkillCard, skillPerks, streakPrefs,
    zombiePerks, zombieSession, zombieAudio, streakTracker, updateStreakButton,
    scoreKeeper, matchStats, statsActor, combatFeed, lowHealthEl,
    opticReticle, shotEffects, killFx, explosionFx, shells, droppedWeapons, cameraFeel, stepSmoothing,
    muzzleLights, damageFlinch, reloadAudioSync, wallPullback, weaponMotion, killcamRing, killcamReplay,
    performanceMeter, perfReport, soundEffects, ambience, mainMenu,
    preferences, preferenceStorage, dailyJournal, recoverDailyProgress,
    createMatchId, settleMatch, loadBest, teamMatchBonus, publishMatchReward,
    weaponXpSummary, boardHtml, drawDaily, postMatch, lobbyMembers,
    operatorMenu, playerCard, levelFromXp, numberFa, startVote, stopVote,
    clearInput, resetMobileAim, updateHud, refreshEmoteButton, showError,
    showMainMenu, closeLanSession, lanTransport, getLanRole, getLanMatchStarted,
    installDevMatchDemos, viewMode, ensurePlayerBody, getPlayerBodyCtl,
    emoteItem, playMatchEmote, assistLos, offerPerks, runFeedDemo,
    input, camera, DomFlags, TeamMatchState, FfaState,
    getMenuStage, precompileMatchShaders, phase2,
    startScreen, pauseScreen, overScreen, lanScreen, pauseCopy, rewardSavePanel,
    finalScore, finalLabel, finalWaveRow, finalWave,
  } = deps;

  function showIncompatibleMapError(mode = 'snd') {
    const br = mode === 'br';
    showError(preferences.lang === 'en'
      ? (br ? 'Battle Royale requires Qayen, Island, or Alcatraz; select one of those maps.' : 'This map is not ready for Search & Destroy; select a map with bomb sites.')
      : (br ? 'این نقشه برای بتل رویال آماده نیست؛ قاین، جزیره یا آلکاتراز را انتخاب کنید.' : 'این نقشه برای جست‌وجو و نابودی آماده نیست؛ نقشه‌ای با سایت بمب انتخاب کنید.'));
  }

  function enterGame() {
    if (!getContextRecovery()?.canRender || state.retryMatchReward) return;
    if (!recoverDailyProgress()) return;
    startScreen.style.display = 'none';
    pauseScreen.style.display = 'none';
    overScreen.style.display = 'none';
    state.running = true;
    bootDiagnostics.mark('running');
    state.gameOver = false;
    document.body.classList.add('playing');
    refreshEmoteButton();
    pauseCopy.textContent = isTouchDevice
      ? 'برای ادامه، دکمهٔ ادامه را بزن.'
      : 'برای ادامه، دکمه را بزن یا روی صفحه کلیک کن.';
  }

  function resetGame(mode = state.activeMode) {
    state.matchAudioEpoch++;
    document.body.classList.toggle('br-mode', mode === 'br');
    try { state.currentMatchId = createMatchId(); } catch { state.currentMatchId = null; showError('شناسهٔ امن مسابقه ساخته نشد؛ ثبت جایزه ممکن نیست.'); }
    opticReticle?.classList.remove('on'); document.body.classList.remove('optic-ads');
    clearInput();
    resetMobileAim();
    bootDiagnostics.mark('reset-effects');
    shotEffects.clear();
    ballistics?.clear?.();
    killFx.clear(); state.skinStage = 1;
    explosionFx.clear();
    shells.clear();
    droppedWeapons?.clear?.();
    grenades.reset();
    barrels.reset();
    resetStamina(stamina);
    state.cameraShake = 0;
    cameraFeel.reset();
    stepSmoothing?.reset?.();
    muzzleLights?.clear?.();
    damageFlinch?.reset?.();
    reloadAudioSync?.reset?.();
    wallPullback?.reset?.();
    weaponMotion?.reset?.();
    killcamRing?.reset?.();
    killcamReplay?.stop?.();
    state.lastDamageSource = null;
    state.stepDistance = 0;
    performanceMeter.reset();
    perfReport.reset(); // a new match must not inherit the previous match's frame times
    zombieAudio.reset();
    enemyMgr.setStylizedZombies(document.getElementById('stylized-zombies').checked);
    enemyMgr.setDetailedBots(useDetailedBotModels(document.getElementById('lightweight-bots').checked));
    const nextMode = normalizeMode(mode);
    state.activeMode = nextMode;
    document.body.classList.toggle('zombie-mode', nextMode === 'zombie');
    document.body.classList.toggle('gungame-mode', nextMode === 'gungame');
    document.body.classList.toggle('snd-mode', nextMode === 'snd');
    document.body.classList.toggle('team-mode', isTeamMode(nextMode));
    document.body.classList.toggle('ffa-mode', nextMode === 'ffa');
    document.body.classList.toggle('br-mode', nextMode === 'br');
    document.body.classList.remove('gg-dead', 'br-in-storm');
    if (nextMode !== 'br' && typeof brRuntime !== 'undefined') brRuntime.syncNonBr({ world, camera, weapon, mode: nextMode, onMapClose: () => !isTouchDevice && requestGamePointerLock() });
    state.teamRespawn = 0;
    bootDiagnostics.mark('reset-player-weapon');
    player.reset(world.playerSpawn, world.playerSpawnYaw || 0);
    // Ordinary arena modes start from the player's selected loadout. Gun Game
    // intentionally uses the ladder, equipped later after this reset.
    if (nextMode !== 'gungame') { weapon.setLoadout(mainMenu.loadout, { deferViewBuild: true }); weapon.onConfigSync?.(); }
    weapon.reset(); weapon.onResetModes?.();
    state.ggRespawn = 0;
    resetPerks();
    const lanRole = getLanRole();
    if (usesSkillCard(nextMode) && !lanRole) { zombiePerks.grantSkillPerks(skillPerks(streakPrefs.skill)); } // v1.4 skill card
    if (typeof zombieSession !== 'undefined') zombieSession.reset();
    streakTracker.setSelected(streakPrefs.streaks); streakTracker.reset(); state.uavUntil = -1; state.strikeQueue = [];
    state.matchWeaponKills = {};
    player.health = player.maxHealth;
    if (nextMode === 'snd') snd.reset();
    if (isTeamMode(nextMode)) {
      ensureTeamLayout();
      const layout = getTeamLayout();
      if (!state.teamState) state.teamState = new TeamMatchState(nextMode, layout.flags);
      state.teamState.hillSpots = layout.hills;
      state.teamState.reset(nextMode);
    }
    state.ffaRespawn = 0;
    if (nextMode === 'ffa') { ensureFfaLayout(); if (!state.ffaState) state.ffaState = new FfaState(); }
    bootDiagnostics.mark('reset-enemies');
    if (nextMode === 'br') {
      brRuntime.start({ world, scene, enemyMgr, player, weapon, grenades, combatFeed, soundEffects, teamSpawns: deps.teamSpawns, pickFlagSpots: deps.pickFlagSpots, armPlayerShield, scheduleMatchEffect, squad: document.getElementById('br-squad')?.checked !== false, onMapClose: () => !isTouchDevice && requestGamePointerLock() });
    } else {
      enemyMgr.start(nextMode, nextMode === 'snd' ? sndStartOptions() : isTeamMode(nextMode) ? teamStartOptions() : nextMode === 'ffa' ? ffaStartOptions() : null);
      if (nextMode === 'ffa' && state.ffaState) {
        // the scoreboard exists only once the bots do
        state.ffaState.reset([{ id: 'player', name: 'تو' }, ...enemyMgr.enemies.filter(e => e.ffaId).map(e => ({ id: e.ffaId, name: e.sndName }))]);
      }
      if (isTeamMode(nextMode)) {
        teamPlacePlayer();
        if (!state.teamFlagsFx) state.teamFlagsFx = new DomFlags(scene);
        const layout = getTeamLayout();
        if (nextMode === 'dom') state.teamFlagsFx.build(layout.flags);
        else if (nextMode === 'hp') state.teamFlagsFx.build(state.teamState.flags);
        else state.teamFlagsFx.clear();
        scheduleMatchEffect(() => { if (isTeamMode(state.activeMode)) teamAnnounce(); }, 400);
      } else state.teamFlagsFx?.clear();
      if (nextMode === 'snd') { sndPlacePlayer(); scheduleMatchEffect(() => { if (state.activeMode === 'snd') sndAnnounceRound(); }, 400); }
      if (nextMode === 'ffa') { ffaPlacePlayer(pickFfaSpawn(ensureFfaLayout().spawns, ffaThreats(), { fallback: { x: 0, z: 0 } })); scheduleMatchEffect(() => { if (state.activeMode === 'ffa') deps.ffaAnnounce(); }, 400); }
      // modes without their own placement helper (training / zombie / gun game) get the same window
      if (!isTeamMode(nextMode) && nextMode !== 'snd' && nextMode !== 'ffa') armPlayerShield();
      if (nextMode === 'gungame') { gunGame.reset(enemyMgr.enemies.filter(e => e.kind === 'bot').length); ggEquip(); }
      resetPickups(world.pickups, { enabled: false });
    }
    if (nextMode === 'br') state.teamFlagsFx?.clear();
    bootDiagnostics.mark('reset-hud');
    scoreKeeper.reset();
    matchStats.reset(enemyMgr.enemies.filter(e => e.sndName).map(statsActor));
    state.pendingKills = [];
    combatFeed.clear();
    lowHealthEl?.style.setProperty('--low', '0');
    phase2?.reset?.();
    enemyMgr.botDifficulty = preferences.botDifficulty;
    if (typeof applyMatchMutators === 'function') applyMatchMutators({ player, enemyMgr, mutators: lanRole ? null : preferences.mutators });
    updateHud();
    updateStreakButton();
    state.gameOver = false;
    overScreen.style.display = 'none';
    postMatch.close();
    stopVote();
  }

  function startGame(mode = 'training', { requestPointer = true } = {}) {
    if (!getContextRecovery()?.canRender || state.retryMatchReward) return;
    if ((mode === 'snd' || mode === 'br') && ((mode === 'snd' && !world.sites) || !mapSupportsMode(mode, MAPS.find(m => m.id === currentMapId)))) {
      state.loadingMatchRejected = true;
      showIncompatibleMapError(mode);
      return;
    }
    bootDiagnostics.mark('match-requested');
    bootDiagnostics.mark('match-recovery');
    if (!recoverDailyProgress()) { bootDiagnostics.mark('match-save-blocked'); return; }
    soundEffects.music(null);
    state.wasCrouched = false;
    state.activeMode = normalizeMode(mode);
    bootDiagnostics.mark('match-reset');
    getMenuStage?.()?.trimForMatch?.();
    resetGame(state.activeMode);
    state.loadingMatchPrepared = true;
    phase2?.onMatchStart?.(state.activeMode);
    precompileMatchShaders?.();
    bootDiagnostics.mark('match-audio');
    const audioEpoch = state.matchAudioEpoch;
    void soundEffects.unlock().then(() => {
      bootDiagnostics.mark('audio-unlock-return');
      if (audioEpoch !== state.matchAudioEpoch || state.gameOver) return;
      if (state.running) soundEffects.matchStart();
      if (!debugFlags.has('noambience')) {
        ambience.start(currentMapId);
        state.ambiencePaused = !state.running;
        ambience.setPaused(state.ambiencePaused);
      }
      bootDiagnostics.mark('audio-ambience-return');
    }).catch(error => bootDiagnostics.failure('audio-start-failed', error, { fallbackReady: true }));
    bootDiagnostics.mark('match-prepared');
    if (debugFlags.size) installDevMatchDemos({
      debugFlags, isRunning: () => state.running, isGameOver: () => state.gameOver, getActiveMode: () => state.activeMode,
      weapon, input, player, camera, world, enemyMgr, killFx, streakTracker, updateStreakButton,
      viewMode, ensurePlayerBody, getPlayerBodyCtl, emoteItem, playMatchEmote, assistLos,
      offerPerks, endGame, isTeamMode, getTeamState: () => state.teamState, getSnd: () => snd,
      setDemoStick: (x, y, mag) => { state.movePointerId = 'demo'; input.moveX = x; input.moveY = y; state.moveStickMag = mag; },
      runFeedDemo, THREE,
    });
    if (isTouchDevice) {
      enterGame();
      return;
    }
    // Autostart after a map reload may not retain a desktop user gesture.
    // Expose Resume while requesting pointer lock rather than trapping the user.
    startScreen.style.display = 'none';
    pauseScreen.style.display = 'flex';
    if (requestPointer) requestGamePointerLock();
    else bootDiagnostics.mark('pointer-lock-awaiting-gesture');
  }

  function returnToMenu() {
    state.matchAudioEpoch++;
    document.body.classList.remove('br-mode');
    postMatch.close();
    stopVote();
    ambience.stop();
    brRuntime.clear();
    document.body.classList.remove('br-mode', 'br-in-storm');
    state.gameOver = true;
    state.running = false;
    droppedWeapons?.clear?.();
    stepSmoothing?.reset?.();
    muzzleLights?.clear?.();
    damageFlinch?.reset?.();
    reloadAudioSync?.reset?.();
    wallPullback?.reset?.();
    weaponMotion?.reset?.();
    killcamRing?.reset?.();
    killcamReplay?.stop?.();
    state.lastDamageSource = null;
    soundEffects.music('menu');
    if (getLanRole()) void closeLanSession();
    clearInput();
    document.body.classList.remove('playing');
    if (controls.isLocked) controls.unlock();
    lanScreen.style.display = 'none';
    pauseScreen.style.display = 'none';
    overScreen.style.display = 'none';
    showMainMenu();
  }

  function endGame({ gg = null, snd: sndResult = null, team: teamResult = null, ffa: ffaResult = null, br: brResult = null, zombie: zombieResult = null } = {}) {
    // Claim completion before UI; persistent settlement also deduplicates by match ID.
    if (state.gameOver) return;
    if (typeof zombieSession !== 'undefined') zombieSession.closeShop({ lock: false });
    state.matchAudioEpoch++;
    state.gameOver = true;
    state.running = false;
    deps.flushPendingKills();
    scoreKeeper.died();
    // Persist before touching result-screen DOM or playing result audio.
    const mode = state.activeMode;
    const lanRole = getLanRole();
    const previousBest = loadBest(preferenceStorage, mode);
    const zResult = zombieResult || (mode === 'zombie' ? 'lose' : null);
    const result = gg === 'win' || sndResult === 'win' || teamResult === 'win' || brResult?.won || zResult === 'win' ? 'win'
      : gg === 'lose' || sndResult === 'lose' || teamResult === 'lose' || zResult === 'lose' || (brResult && !brResult.won) ? 'lose' : teamResult === 'draw' ? 'draw' : null;
    const summary = Object.freeze({ mode, kills: enemyMgr.kills, deaths: matchStats?.you?.deaths || 0, points: scoreKeeper.score,
      wave: mode === 'zombie' ? enemyMgr.wave : 0, bestStreak: scoreKeeper.bestStreak, headshots: scoreKeeper.headshots,
      result, sndResult, teamResult, teamBonus: isTeamMode(mode) && teamResult ? teamMatchBonus(teamResult) : 0,
      lanRole, endedAt: Date.now(), first: gg === 'win' || ((mode === 'snd' || isTeamMode(mode)) && matchStats.mvpRow(null) === matchStats.you) });
    const matchId = state.currentMatchId; // retry closes over this match, never the next one
    let settlement = settleMatch(preferenceStorage, matchId, summary, dailyJournal);
    const newBest = settlement.ok && settlement.value.newBest;
    const attempt = () => {
      if (!settlement.ok) settlement = settleMatch(preferenceStorage, matchId, summary, dailyJournal);
      if (settlement.ok) {
        publishMatchReward(settlement.value);
        state.retryMatchReward = null;
        rewardSavePanel.hidden = true;
      } else {
        state.retryMatchReward = attempt;
        rewardSavePanel.hidden = false;
        const cratesRow = document.getElementById('final-crates-row'); if (cratesRow) cratesRow.hidden = true;
        for (const id of ['final-coins', 'final-xp', 'final-winstreak']) {
          const el = document.getElementById(id); if (el) el.textContent = 'ثبت نشد / Not saved';
        }
      }
    };
    attempt();
    opticReticle?.classList.remove('on'); document.body.classList.remove('optic-ads');
    if ((!gg || gg === 'lose') && !sndResult && !teamResult && !brResult?.won && zResult !== 'win') soundEffects.death();
    state.teamRespawn = 0; document.body.classList.remove('team-mode');
    state.ffaRespawn = 0; document.body.classList.remove('ffa-mode');
    document.body.classList.remove('br-mode', 'br-in-storm');
    if (typeof brRuntime !== 'undefined') brRuntime.clear();
    state.sndHold = false; document.body.classList.remove('snd-mode');
    document.body.classList.remove('gg-dead');
    state.ggRespawn = 0;
    if (lanRole === 'host' && getLanMatchStarted()) {
      void lanTransport.send({ type: 'end' }).catch(() => {});
    }
    clearInput();
    document.body.classList.remove('playing');
    finalScore.textContent = numberFa.format(enemyMgr.kills);
    finalLabel.textContent = mode === 'zombie' ? 'زامبی ازبین‌رفته' : 'حذف';
    const overTitle = document.getElementById('over-title');
    if (overTitle) {
      overTitle.dataset.default ??= overTitle.textContent;
      overTitle.textContent = gg === 'win' ? 'برندهٔ گان‌گیم!' : gg === 'lose' ? `${gunGame.winner?.name || 'ربات'} برنده شد`
        : sndResult ? `${sndResult === 'win' ? 'پیروزی' : 'شکست'} ${numberFa.format(snd.us)} : ${numberFa.format(snd.them)}`
          : teamResult && isTeamMode(mode) && state.teamState ? `${teamResult === 'win' ? 'پیروزی' : teamResult === 'draw' ? 'مساوی' : 'شکست'} ${numberFa.format(state.teamState.score.ally)} : ${numberFa.format(state.teamState.score.enemy)}`
            : ffaResult?.length ? `${teamResult === 'win' ? 'برندهٔ میدان!' : 'باختی'} — ${ffaResult.map(r => `${numberFa.format(r.place)}. ${r.name} ${numberFa.format(r.kills)}`).join(' · ')}`
              : brResult ? (brResult.won ? `برندهٔ ${brResult.squad ? 'جوخهٔ بتل رویال' : 'بتل رویال'}! رتبه ۱ از ${numberFa.format(brResult.total)}` : `رتبه ${brResult.squad ? 'تیم ' : ''}${numberFa.format(brResult.place)} از ${numberFa.format(brResult.total)}`)
                : zResult ? (zResult === 'win' ? 'پاک‌سازی کامل! موج ۵ دفع شد' : `سقوط در موج ${numberFa.format(enemyMgr.wave)}`)
                  : overTitle.dataset.default;
    }
    finalWaveRow.style.display = mode === 'zombie' ? 'block' : 'none';
    finalWave.textContent = numberFa.format(enemyMgr.wave);
    soundEffects.music(gg === 'win' || sndResult === 'win' || teamResult === 'win' || brResult?.won || zResult === 'win' || (gg !== 'lose' && sndResult !== 'lose' && teamResult !== 'lose' && !brResult && !zResult && newBest && scoreKeeper.score > 0) ? 'win' : 'lose');
    document.getElementById('final-points').textContent = numberFa.format(scoreKeeper.score);
    document.getElementById('final-headshots').textContent = numberFa.format(scoreKeeper.headshots);
    document.getElementById('final-streak').textContent = numberFa.format(scoreKeeper.bestStreak);
    { const w = document.getElementById('final-weapon'), txt = weaponXpSummary(); if (w) { w.textContent = txt; w.hidden = !txt; } }
    { // v1.6 full results: accuracy, headshot %, win streak + team scoreboard with MVP
      const streak = settlement.ok ? settlement.value.streak : null;
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      set('final-acc', `${numberFa.format(matchStats.accuracy())}٪`);
      set('final-hsrate', `${numberFa.format(matchStats.headshotRate())}٪`);
      if (settlement.ok) set('final-winstreak', streak ? (result === 'win' && streak.cur > 1 ? `${numberFa.format(streak.cur)} 🔥` : numberFa.format(streak.cur)) : '—');
      const board = document.getElementById('final-board');
      const teamy = mode === 'snd' || isTeamMode(mode);
      const mmrUpdate = settlement.ok ? settlement.value.rec?.mmrUpdate : null;
      const breakdownHtml = phase2?.buildPostMatchBreakdown?.(mmrUpdate) || '';
      if (board) {
        const tableHtml = teamy ? boardHtml(matchStats, { result, lang: preferences.lang,
          allyScore: mode === 'snd' ? snd.us : state.teamState?.score.ally, enemyScore: mode === 'snd' ? snd.them : state.teamState?.score.enemy }) : '';
        board.hidden = !(tableHtml || breakdownHtml);
        board.innerHTML = tableHtml + breakdownHtml;
      }
      overScreen.classList.toggle('has-board', teamy || !!breakdownHtml);
    }
    drawDaily();
    const bestEl = document.getElementById('final-best');
    bestEl.textContent = !settlement.ok ? 'رکورد ذخیره نشد / Not saved' : newBest ? '★ رکورد جدید!' : `رکورد: ${numberFa.format(Math.max(previousBest, scoreKeeper.score))}`;
    bestEl.classList.toggle('new-record', newBest);
    if (controls.isLocked) controls.unlock();
    const showResults = () => { overScreen.style.display = 'flex'; startVote(); };
    // v1.6: team modes + S&D first line the squad up (likes, MVP), then the full results
    const teamy = mode === 'snd' || isTeamMode(mode);
    const mmrUpdate = settlement.ok ? settlement.value.rec?.mmrUpdate : null;
    const breakdownHtml = phase2?.buildPostMatchBreakdown?.(mmrUpdate) || '';
    if (teamy && postMatch.available && !debugFlags.has('nopostmatch')) {
      postMatch.lobbyMembers = lobbyMembers();
      postMatch.show({ rows: matchStats.table('ally'), result, mvpId: matchStats.mvpRow(result)?.id, youSkin: operatorMenu.skinId,
        playerLevel: levelFromXp(playerCard.profile.stats.xp).level, youLabel: preferences.lang === 'en' ? 'You' : (playerCard.profile.name || 'تو'),
        score: mode === 'snd' ? [snd.us, snd.them] : isTeamMode(mode) && state.teamState ? [state.teamState.score.ally, state.teamState.score.enemy] : null,
        breakdownHtml }, showResults);
    } else showResults();
  }

  return { enterGame, startGame, showIncompatibleMapError, resetGame, returnToMenu, endGame };
}
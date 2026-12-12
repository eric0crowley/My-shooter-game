// Frame-time HUD, radar, optic/scope overlays, low-health vignette, and perf overlay.
// Extracted from src/main.js (step 3 of docs/MAIN-SPLIT-FA.md).

export function buildHudUpdateState({
  activeMode,
  enemyMgr,
  lanRole,
  lanTransport,
  gunGame,
  GUN_LADDER,
  snd,
  sndHudStats,
  teamState,
  isTeamMode,
  teamHudStats,
  ffaState,
  brRuntime,
  zombieSession,
  lanPeers,
  remotePlayerStates,
  secondaryFire,
  weapon,
  preferences,
}) {
  return {
    mode: activeMode,
    kills: enemyMgr.kills,
    wave: enemyMgr.wave,
    remainingCount: enemyMgr.remainingCount,
    waveIntermission: enemyMgr.waveIntermission,
    online: lanRole !== null,
    relay: !!lanTransport?.isRelay,
    gg: activeMode === 'gungame'
      ? { level: gunGame.level, levels: GUN_LADDER.length, tierKills: gunGame.tierKills, tierNeed: gunGame.tier.kills, leader: gunGame.leader }
      : null,
    snd: activeMode === 'snd' && snd && enemyMgr.snd ? sndHudStats() : null,
    team: isTeamMode(activeMode) && teamState && enemyMgr.team ? teamHudStats() : null,
    ffa: activeMode === 'ffa' && ffaState && enemyMgr.ffa ? ffaState.stats('player') : null,
    br: activeMode === 'br' ? brRuntime.hudStats() : null,
    zombie: activeMode === 'zombie' ? zombieSession.hudStats() : null,
    playerCount: lanRole === 'host' ? lanPeers.size + 1 : remotePlayerStates.size,
    fireMode: secondaryFire.modeInfo(weapon.current?.id, preferences.lang),
  };
}

export function createLowHealthController({ lowHealthEl, lowHealthLevel, soundEffects }) {
  let heartbeatTimer = 0;
  return {
    reset() {
      heartbeatTimer = 0;
      lowHealthEl?.style.setProperty('--low', '0');
      lowHealthEl?.classList.remove('beat');
    },
    update(dt, player) {
      const level = player?.alive ? lowHealthLevel(player.health, player.maxHealth) : 0;
      lowHealthEl?.style.setProperty('--low', level.toFixed(3));
      if (level <= 0) {
        heartbeatTimer = 0;
        return;
      }
      heartbeatTimer -= dt;
      if (heartbeatTimer <= 0) {
        heartbeatTimer = 1 / (1.05 + level);
        soundEffects.heartbeat(0.5 + 0.5 * level);
        lowHealthEl?.classList.remove('beat');
        void lowHealthEl?.offsetWidth;
        lowHealthEl?.classList.add('beat');
      }
    },
  };
}

export function createRadarUpdater({
  radar,
  camera,
  enemyMgr,
  barrels,
  grenades,
  brRuntime,
  shouldShowEnemyOnRadar,
  radarAllies,
  getActiveMode,
  getUavUntil,
  getTeamState,
  isTeamMode,
  sndRadarMarks,
  teamRadarMarks,
  getRemotePlayerStates,
}) {
  const enemies = [];
  const pickups = [];
  const barrelList = [];
  const grenadeList = [];
  let lastBrState = null;

  const fillRadarLists = () => {
    enemies.length = 0;
    barrelList.length = 0;
    grenadeList.length = 0;
    pickups.length = 0;
    const uavActive = enemyMgr.elapsed < getUavUntil();
    for (const e of enemyMgr.enemies) {
      if (shouldShowEnemyOnRadar(e, uavActive)) enemies.push(e.group.position);
    }
    for (const b of barrels.barrels) {
      if (b.alive) barrelList.push(b.position);
    }
    for (const g of grenades.live) {
      grenadeList.push(g.pos);
    }
    lastBrState = getActiveMode() === 'br' ? brRuntime.radarState() : null;
    return lastBrState;
  };

  return function updateRadar(dt) {
    radar.update(dt, () => {
      const mode = getActiveMode();
      const teamState = getTeamState();
      return {
        _s: fillRadarLists(),
        position: camera.position,
        yaw: camera.rotation.y,
        enemies,
        barrels: barrelList,
        pickups: mode === 'br' ? brRuntime.radarExtra().lootPickups : pickups,
        marks: mode === 'snd'
          ? sndRadarMarks()
          : isTeamMode(mode) && (teamState?.mode === 'dom' || teamState?.mode === 'hp')
            ? teamRadarMarks()
            : [],
        storm: lastBrState?.storm || null,
        waypoint: lastBrState?.waypoint || null,
        flight: lastBrState?.flight || null,
        allies: radarAllies(getRemotePlayerStates().values(), enemyMgr.enemies, mode === 'snd' || isTeamMode(mode) || mode === 'br'),
        grenades: grenadeList,
      };
    });
  };
}

export function syncScopeAndOpticOverlay({ weapon, vis, opticReticle, scopeOverlay, scopeBreath, doc, distance }) {
  const scoped = !!vis?.scopedOverlay;
  const optic = weapon.current?.optic;
  const opticOn = !!optic && !scoped && weapon.aimBlend > 0.6 && !!vis?.opticReady;
  if (opticOn !== opticReticle?.classList.contains('on') || (optic && opticReticle?.dataset.kind !== optic.reticle)) {
    opticReticle?.classList.toggle('on', opticOn);
    doc.body.classList.toggle('optic-ads', opticOn);
    if (optic && opticReticle) {
      opticReticle.className = `${optic.reticle}${opticOn ? ' on' : ''}`;
      opticReticle.dataset.kind = optic.reticle;
      opticReticle.style.setProperty('--ret', optic.color);
    }
  }
  if (scoped !== doc.body.classList.contains('scoped')) {
    doc.body.classList.toggle('scoped', scoped);
    scopeOverlay?.classList.toggle('on', scoped);
  }
  if (scoped && scopeBreath) {
    scopeBreath.style.setProperty('--b', (weapon.breath ?? 1).toFixed(3));
    scopeBreath.classList.toggle('out', !!weapon.breathOut);
    scopeBreath.classList.toggle('hold', !!weapon.holdingBreath);
  }
  if (scoped && scopeOverlay) {
    const rangeEl = scopeOverlay.__rofRangeEl ?? (scopeOverlay.__rofRangeEl = scopeOverlay.querySelector?.('#scope-range') || null);
    if (rangeEl) {
      const text = Number.isFinite(distance) && distance > 0 ? `${Math.round(distance)}m` : '--m';
      if (rangeEl.__rofText !== text) { rangeEl.__rofText = text; rangeEl.textContent = text; }
    }
  }
}

export function updateAimBlockedState({ playerAim, weapon, running, gameOver, aimBlocked, doc }) {
  const solution = running && !gameOver
    ? playerAim.resolve(null, null, weapon.current?.range || 120, 'hud')
    : null;
  const blocked = !!solution?.blocked;
  if (blocked !== aimBlocked) {
    doc.body.classList.toggle('aim-blocked', blocked);
  }
  return solution ? solution.blocked : false;
}

export function updatePerfStatsOverlay({
  perfStats,
  active,
  showStats,
  wallElapsed,
  perfReport,
  performanceMeter,
  perfTelemetry,
  renderer,
  graphicsTier,
  debugPerf,
  perfBreakdown,
}) {
  if (!perfStats) return;
  if (!active || !showStats) {
    perfStats.style.display = 'none';
    return;
  }
  perfStats.style.display = 'block';
  perfReport.push(wallElapsed);
  const sample = performanceMeter.frame(wallElapsed, renderer.info.render);
  if (sample && !perfTelemetry.isHeld()) {
    const stats = perfReport.summary();
    perfStats.textContent = `${sample.fps} FPS · میانگین ${stats.fps} · بدترین ۱٪ ${stats.low} · ${sample.calls} draws · ${Math.round(sample.triangles / 1000)}k tris · ${graphicsTier} ×${renderer.getPixelRatio().toFixed(2)}`
      + '\n' + 'برای فرستادن گزارش، همین کادر را بزن';
  }
  if (sample && debugPerf) perfStats.textContent += '\n' + perfBreakdown();
}

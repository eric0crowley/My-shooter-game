/**
 * Blob contact-shadow generator and WebGL context loss/recovery wiring
 * extracted from src/main.js.
 */
export function createBlobShadowSources({ enemyMgr, player, networkPlayers }) {
  return function* blobShadowSources() {
    for (const e of enemyMgr.enemies) {
      if (!e.alive || !e.group?.visible) continue;
      const p = e.group.position;
      yield { x: p.x, y: Math.max(0, p.y), z: p.z, r: .42 };
    }
    if (player.alive !== false) {
      const eyeH = player.eyeNow();
      yield { x: player.camera.position.x, y: Math.max(0, player.camera.position.y - eyeH), z: player.camera.position.z, r: .4 };
    }
    for (const a of networkPlayers.actors.values()) {
      if (a.group.visible) yield { x: a.group.position.x, y: a.group.position.y, z: a.group.position.z, r: .42 };
    }
  };
}

export function createContextRecoveryBinding({
  ContextRecovery,
  document,
  window,
  location,
  canvas,
  renderer,
  controls,
  weapon,
  ambience,
  pauseFrameGate,
  frameLimiter,
  clock,
  pauseScreen,
  preferences,
  bootDiagnostics,
  applyPixelRatio,
  clearInput,
  resetMobileAim,
  getRunning,
  setRunning,
  getGameOver,
}) {
  const contextPanel = document.getElementById('context-recovery');
  const contextMessage = document.getElementById('context-message');
  document.getElementById('context-reload')?.addEventListener('click', () => location.reload());

  const contextRecovery = new ContextRecovery(canvas, {
    lost: () => {
      const wasPlaying = getRunning();
      setRunning(false);
      clearInput();
      weapon.setTrigger(false);
      resetMobileAim();
      document.body.classList.remove('playing');
      ambience.setPaused(true);
      if (controls.isLocked) controls.unlock();
      if (wasPlaying && !getGameOver()) pauseScreen.style.display = 'flex';
      if (contextPanel) contextPanel.hidden = false;
      if (contextMessage) contextMessage.textContent = preferences.lang === 'en'
        ? 'Graphics interrupted. The game is paused while the GPU recovers.'
        : 'ارتباط گرافیکی قطع شد. بازی تا بازیابی گرافیک متوقف است.';
    },
    restored: () => {
      pauseFrameGate.invalidate();
      renderer.resetState();
      renderer.setSize(window.innerWidth, window.innerHeight);
      applyPixelRatio();
      renderer.shadowMap.needsUpdate = true;
      frameLimiter.set(preferences.fpsCap);
      clock.getDelta();
      if (contextPanel) contextPanel.hidden = true;
    },
    failed: (error) => {
      bootDiagnostics.failure('graphics-failed', error);
      console.warn('Graphics recovery failed.', error);
      if (contextPanel) contextPanel.hidden = false;
      if (contextMessage) contextMessage.textContent = preferences.lang === 'en'
        ? 'Graphics could not recover. Reloading starts a new session; the current match will be lost.'
        : 'بازیابی گرافیک ناموفق بود. بارگذاری دوباره، مسابقهٔ جاری را از بین می‌برد.';
    },
  });
  if (renderer.getContext().isContextLost()) contextRecovery.onLost({ preventDefault() {} });
  return contextRecovery;
}

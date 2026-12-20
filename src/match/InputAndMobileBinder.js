import { cycleWeapon } from '../player/CycleWeapon.js';
/**
 * Desktop keyboard/mouse, touch joystick/look, mobile aim-assist/auto-fire/gyro,
 * pause/resume, back-button handler, and end-of-match map-vote bindings.
 */
export function createInputAndMobileBinding({
  THREE,
  document,
  window,
  location,
  canvas,
  camera,
  controls,
  world,
  player,
  weapon,
  enemyMgr,
  playerAim,
  brRuntime,
  zombieSession,
  zombiePerks,
  soundEffects,
  preferences,
  isTouchDevice,
  input,
  keyMap,
  PERK_KEYS,
  choosePerk,
  throwGrenade,
  toggleFireMode,
  setViewMode,
  getViewMode,
  toggleEmotePanel,
  closeEmotePanel,
  getEmoteCtl,
  getPhase2,
  getMainMenu,
  getMatchLifecycle,
  getLanGlue,
  bindHoldButton,
  movePad,
  moveKnob,
  touchSprintBtn,
  startScreen,
  pauseScreen,
  overScreen,
  lanScreen,
  pauseRestartBtn,
  MAPS,
  MENU_MAPS,
  VOTE_SECONDS,
  VOTE_MODES,
  VOTE_MODES_EN,
  mapPreview,
  drawMapPreview,
  voteOptions,
  tallyVotes,
  isTeamMode,
  numberFa,
  currentMapId,
  mapStorage,
  sessionStore,
  bootStorage = null,
  saveMapId,
  matchReloadUrl,
  showError,
  segmentBoxEntry,
  assistTargetForEnemy,
  assistSlowdown,
  pickAssistTarget,
  assistSnap,
  assistPull,
  findEnemyFromObject,
  AutoFireController,
  analogStick,
  gyroDelta,
  toggleSprintControl,
  resetSprintControl,
  sprintCtl,
  createMapVoteController,
  installBackHandler,
  getKillcamReplay,
  flashlight,
  state,
}) {
  const autoFire = new AutoFireController();
  const assistEye = { x: 0, y: 0, z: 0 };
  let autoFiring = false;
  let fireHeld = false;
  let assistPick = null;
  let assistLookT = 0;
  let assistAimWas = false;
  let gyroPending = { yaw: 0, pitch: 0 };
  let gyroLastT = 0;
  let gyroListening = false;
  let movePadRect = null;
  const invalidateMovePadRect = () => { movePadRect = null; };

  function zoomSensitivityScale() {
    const w = weapon.current;
    if (w?.scoped) return THREE.MathUtils.lerp(1, (w.adsFov || 56) / 75, weapon.aimBlend);
    if (w?.optic && w.adsFov < 40) return THREE.MathUtils.lerp(1, Math.max(.45, w.adsFov / 60), weapon.aimBlend);
    return 1 - .25 * weapon.aimBlend;
  }
  function aimSensitivityScale() {
    return zoomSensitivityScale() * THREE.MathUtils.lerp(1, preferences.adsSensitivity, weapon.aimBlend);
  }

  function aimAssistOn() { return isTouchDevice && preferences.aimAssist; }
  function autoFireOn() { return isTouchDevice && preferences.fireMode === 'auto'; }
  function assistLos(eye, p) {
    for (const b of world.colliders) if (segmentBoxEntry(eye, p, b) !== null) return false;
    return true;
  }
  function assistTargets() {
    const out = [], crouching = (player.crouchBlend || 0) > .5;
    for (const e of enemyMgr.enemies) {
      if (!e.alive || !e.group.visible || e.team === 'ally') continue;
      out.push(assistTargetForEnemy(e, crouching));
    }
    return out;
  }
  function rotateView(dYaw, dPitch) {
    camera.rotation.y += dYaw;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x + dPitch, -Math.PI / 2 + 0.035, Math.PI / 2 - 0.035);
  }
  function onDeviceMotion(e) {
    const now = performance.now(), dt = gyroLastT ? Math.min(.1, (now - gyroLastT) / 1000) : 0;
    gyroLastT = now;
    if (!state.running || preferences.gyro === 'off' || !e.rotationRate) return;
    const angle = screen.orientation?.angle ?? window.orientation ?? 90;
    const d = gyroDelta(e.rotationRate, dt, angle, preferences.gyroSensitivity);
    gyroPending.yaw += d.yaw;
    gyroPending.pitch += d.pitch;
  }
  function syncGyroListener() {
    const want = isTouchDevice && preferences.gyro !== 'off';
    if (want && !gyroListening) { window.addEventListener('devicemotion', onDeviceMotion); gyroListening = true; }
    else if (!want && gyroListening) { window.removeEventListener('devicemotion', onDeviceMotion); gyroListening = false; }
    gyroPending = { yaw: 0, pitch: 0 };
    gyroLastT = 0;
  }
  function resetMobileAim() {
    assistPick = null;
    assistLookT = 0;
    autoFire.reset();
    gyroPending = { yaw: 0, pitch: 0 };
    if (autoFiring) {
      autoFiring = false;
      if (!fireHeld) weapon.setTrigger(false);
    }
  }
  function clearInput() {
    resetMobileAim();
    input.forward = false;
    input.back = false;
    input.left = false;
    input.right = false;
    input.jump = false;
    input.jumpPressed = false;
    input.moveX = 0;
    input.moveY = 0;
    state.movePointerId = null;
    weapon.setTrigger(false);
    weapon.setAim(false);
    input.aim = 0;
    input.sprint = false;
    input.crouch = false;
    state.crouchToggle = false;
    document.getElementById('touch-crouch')?.setAttribute('aria-pressed', 'false');
    state.sprintHeld = false;
    state.sprintToggle = false;
    resetSprintControl(sprintCtl);
    state.moveStickMag = 0;
    document.body.classList.remove('sprinting');
    document.getElementById('touch-aim').setAttribute('aria-pressed', 'false');
    touchSprintBtn?.setAttribute('aria-pressed', 'false');
    for (const reset of state.heldButtonResets) reset();
    moveKnob.style.transform = 'translate(0, 0)';
    state.lookPointerId = null;
    state.previousLookPoint = null;
  }

  function updateMobileAim(dt, frozen) {
    assistLookT = Math.max(0, assistLookT - dt);
    const gyroOn = preferences.gyro === 'always' || (preferences.gyro === 'ads' && weapon.aimHeld);
    if (gyroOn && !frozen && player.alive !== false) {
      const k = aimSensitivityScale();
      rotateView(gyroPending.yaw * k, gyroPending.pitch * k);
      if (Math.abs(gyroPending.yaw) + Math.abs(gyroPending.pitch) > 1e-4) assistLookT = Math.max(assistLookT, .1);
    }
    gyroPending.yaw = 0;
    gyroPending.pitch = 0;
    const assist = aimAssistOn(), auto = autoFireOn();
    if ((!assist && !auto) || player.alive === false || frozen || state.gameOver) {
      if (assistPick || autoFiring) resetMobileAim();
      return;
    }
    const cp = camera.position;
    assistEye.x = cp.x; assistEye.y = cp.y; assistEye.z = cp.z;
    const ads = weapon.aimBlend || 0;
    assistPick = pickAssistTarget({ eye: assistEye, yaw: camera.rotation.y, pitch: camera.rotation.x, targets: assistTargets(), ads, range: weapon.current?.range || 100, los: assistLos });
    if (assist) {
      if (weapon.aimHeld && !assistAimWas) { const s = assistSnap(assistPick); rotateView(s.yaw, s.pitch); }
      const active = assistLookT > 0 || state.movePointerId !== null || weapon.triggerDown;
      const d = assistPull(assistPick, dt, { ads, active });
      rotateView(d.yaw, d.pitch);
    }
    assistAimWas = weapon.aimHeld;
    if (auto) {
      const w = weapon.current;
      let blocked = !!(w?.reloading || weapon.busy || input.sprint || weapon.sprintOut?.locked || player.mantling);
      let onTarget = !!assistPick?.onTarget;
      if ((onTarget || autoFiring) && !blocked) {
        const shot = playerAim.resolve(null, null, w?.range || 100, 'auto-fire').shot;
        const actor = shot.hit && findEnemyFromObject(shot.hit.object);
        const enemyHit = !!(actor && actor.alive !== false && actor.team !== 'ally' && enemyMgr.enemies.includes(actor));
        if (onTarget) {
          onTarget = enemyHit;
          if (!onTarget) blocked = true;
        } else if (shot.kind === 'cover' || shot.kind === 'ground' || (shot.kind === 'target' && !enemyHit)) {
          blocked = true;
        }
      }
      const want = autoFire.update(dt, onTarget, { scoped: !!w?.scoped, scopedReady: weapon.scoped, blocked });
      if (want !== autoFiring) { autoFiring = want; if (!fireHeld) weapon.setTrigger(want); }
      else if (want && !fireHeld && w && !w.auto && weapon.firedThisPress && w.cooldown <= 0) {
        weapon.setTrigger(false);
        weapon.setTrigger(true);
      }
    } else if (autoFiring) {
      autoFiring = false;
      autoFire.reset();
      if (!fireHeld) weapon.setTrigger(false);
    }
  }
  syncGyroListener();

  function pauseGame() {
    if (!state.running || state.gameOver) return;
    zombieSession.closeShop({ lock: false });
    if (pauseRestartBtn) pauseRestartBtn.hidden = state.lanRole === 'client';
    resetMobileAim();
    if (isTouchDevice) {
      clearInput();
      state.running = false;
      document.body.classList.remove('playing');
      pauseScreen.style.display = 'flex';
    } else {
      controls.unlock();
    }
  }

  // Desktop keyboard/mouse
  document.addEventListener('keydown', (event) => {
    const kc = getKillcamReplay?.();
    if (kc?.active && (event.code === 'Space' || event.code === 'Escape' || event.code === 'Enter')) {
      event.preventDefault();
      kc.stop(camera);
      return;
    }
    if (event.code === 'Escape' && zombieSession.isShopOpen()) { zombieSession.closeShop(); return; }
    if (event.code === 'Escape' && isTouchDevice && state.running) { pauseGame(); return; }
    const action = keyMap[event.code];
    if (action && state.running) {
      if (action === 'jump' && !event.repeat) input.jumpPressed = true;
      input[action] = true;
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
    }
    if (!state.running) return;
    const perkKey = PERK_KEYS.indexOf(event.code);
    if (perkKey >= 0 && zombiePerks.isOpen() && !event.repeat) { choosePerk(perkKey); return; }
    if (event.code === 'KeyF' && !event.repeat) weapon.setAim(!weapon.aimHeld);
    if (event.code === 'KeyR') weapon.startReload();
    if (event.code >= 'Digit1' && event.code <= 'Digit4') weapon.switchTo(Number(event.code[5]) - 1);
    if (event.code === 'KeyQ') cycleWeapon(weapon);
    if (event.code === 'KeyG' && !event.repeat) throwGrenade();
    if (event.code === 'KeyH' && !event.repeat) toggleFireMode();
    if (event.code === 'KeyL' && !event.repeat && flashlight) { flashlight.toggle(); soundEffects.ui?.('click'); }
    if (event.code === 'KeyV' && !event.repeat) weapon.inspect();
    if (getPhase2()?.handleKeyDown(event)) return;
    if (event.code === 'KeyT' && !event.repeat) setViewMode(getViewMode() === 'tpp' ? 'fpp' : 'tpp');
    if (event.code === 'KeyB' && !event.repeat) toggleEmotePanel();
    if (event.code === 'KeyU' && state.activeMode === 'zombie' && !event.repeat) { zombieSession.toggleShop(); return; }
    if (event.code === 'KeyM' && !event.repeat) { brRuntime.toggleMap({ requestLock: () => !isTouchDevice && state.requestGamePointerLock() }); return; }
    if (event.code === 'KeyC' || event.code === 'ControlLeft') { input.crouch = true; if (event.code === 'ControlLeft') event.preventDefault(); }
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') state.sprintHeld = true;
  });
  document.addEventListener('keyup', (event) => {
    const action = keyMap[event.code];
    if (action) input[action] = false;
    if (event.code === 'KeyC' || event.code === 'ControlLeft') input.crouch = state.crouchToggle;
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') state.sprintHeld = false;
  });
  document.addEventListener('mousedown', (event) => {
    if (!state.running || event.target.closest('button')) return;
    if (event.button === 0) weapon.setTrigger(true);
    if (event.button === 2) { event.preventDefault(); weapon.setAim(true); }
  });
  document.addEventListener('mouseup', (event) => {
    if (event.button === 0) weapon.setTrigger(false);
    if (event.button === 2) weapon.setAim(false);
  });
  document.addEventListener('contextmenu', (event) => { if (state.running) event.preventDefault(); });
  document.addEventListener('wheel', (event) => {
    if (!state.running) return;
    event.preventDefault();
    if (event.deltaY > 0) cycleWeapon(weapon);
    else if (event.deltaY < 0) cycleWeapon(weapon, -1);
  }, { passive: false });

  // Touch stick & right-side look
  function updateMoveStick(event) {
    const rect = movePadRect || (movePadRect = movePad.getBoundingClientRect());
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const maxDistance = rect.width * 0.31;
    const stick = analogStick(event.clientX - centerX, event.clientY - centerY, maxDistance);
    moveKnob.style.transform = `translate(${stick.knobX}px, ${stick.knobY}px)`;
    input.moveX = stick.x;
    input.moveY = stick.forward;
    state.moveStickMag = stick.mag || 0;
  }
  movePad.addEventListener('pointerdown', (event) => {
    if (!state.running || !isTouchDevice || state.movePointerId !== null) return;
    event.preventDefault();
    state.movePointerId = event.pointerId;
    movePad.setPointerCapture(event.pointerId);
    updateMoveStick(event);
  });
  movePad.addEventListener('pointermove', (event) => {
    if (event.pointerId === state.movePointerId) {
      event.preventDefault();
      updateMoveStick(event);
    }
  });
  function releaseMoveStick(event) {
    if (event.pointerId !== state.movePointerId) return;
    state.movePointerId = null;
    input.moveX = 0;
    input.moveY = 0;
    state.moveStickMag = 0;
    moveKnob.style.transform = 'translate(0, 0)';
  }
  movePad.addEventListener('pointerup', releaseMoveStick);
  movePad.addEventListener('pointercancel', releaseMoveStick);
  movePad.addEventListener('lostpointercapture', releaseMoveStick);

  function applyTouchLook(dx, dy) {
    if (dx || dy) assistLookT = .15;
    const slow = aimAssistOn() ? assistSlowdown(assistPick, weapon.aimBlend || 0) : 1;
    const sensitivity = (window.innerWidth < 600 ? 0.0042 : 0.0036) * preferences.lookSensitivity * aimSensitivityScale() * slow;
    camera.rotation.y -= dx * sensitivity;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - dy * sensitivity, -Math.PI / 2 + 0.035, Math.PI / 2 - 0.035);
  }
  canvas.addEventListener('pointerdown', (event) => {
    if (!isTouchDevice || event.pointerType === 'mouse' || !state.running || state.lookPointerId !== null) return;
    if (event.clientX < window.innerWidth * 0.4) return;
    event.preventDefault();
    state.lookPointerId = event.pointerId;
    state.previousLookPoint = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== state.lookPointerId || !state.previousLookPoint) return;
    const dx = event.clientX - state.previousLookPoint.x;
    const dy = event.clientY - state.previousLookPoint.y;
    state.previousLookPoint = { x: event.clientX, y: event.clientY };
    applyTouchLook(dx, dy);
  });
  function releaseLook(event) {
    if (event.pointerId !== state.lookPointerId) return;
    state.lookPointerId = null;
    state.previousLookPoint = null;
  }
  canvas.addEventListener('pointerup', releaseLook);
  canvas.addEventListener('pointercancel', releaseLook);
  canvas.addEventListener('lostpointercapture', releaseLook);

  bindHoldButton(
    document.getElementById('touch-fire'),
    () => { fireHeld = true; weapon.setTrigger(true); },
    () => { fireHeld = false; weapon.setTrigger(autoFiring); },
    true,
    applyTouchLook,
  );
  bindHoldButton(document.getElementById('touch-jump'), () => { input.jumpPressed = true; input.jump = true; }, () => { input.jump = false; });

  function syncTouchAimButton() {
    document.getElementById('touch-aim')?.setAttribute('aria-pressed', String(!!weapon.aimHeld));
  }
  function onTap(el, fn) {
    el?.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); fn(event); });
  }
  onTap(document.getElementById('touch-aim'), () => {
    if (!state.running) return;
    weapon.setAim(!weapon.aimHeld);
    syncTouchAimButton();
  });
  onTap(document.getElementById('touch-reload'), () => { if (state.running) weapon.startReload(); });
  onTap(document.getElementById('touch-switch'), () => { if (state.running) cycleWeapon(weapon); });
  onTap(document.getElementById('touch-altfire'), () => toggleFireMode());
  onTap(document.getElementById('touch-grenade'), () => throwGrenade());
  onTap(document.getElementById('touch-crouch'), (event) => {
    if (!state.running) return;
    state.crouchToggle = !state.crouchToggle;
    input.crouch = state.crouchToggle;
    event.currentTarget.setAttribute('aria-pressed', String(state.crouchToggle));
  });
  {
    const sprintBtn = touchSprintBtn;
    onTap(sprintBtn, () => {
      if (!state.running) return;
      if (weapon.scoped) { state.touchHoldBreath = true; return; }
      state.sprintToggle = toggleSprintControl(sprintCtl);
      sprintBtn.setAttribute('aria-pressed', String(state.sprintToggle));
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) sprintBtn.addEventListener(ev, () => { state.touchHoldBreath = false; });
  }

  const resumeFromPause = () => {
    void soundEffects.unlock().catch(() => {});
    if (isTouchDevice) getMatchLifecycle().enterGame();
    else state.requestGamePointerLock();
  };
  document.getElementById('resume-btn').addEventListener('click', resumeFromPause);
  pauseRestartBtn?.addEventListener('click', () => {
    if (state.retryMatchReward || state.lanRole === 'client') return;
    pauseScreen.style.display = 'none';
    if (state.lanRole === 'host' && state.lanMatchStarted) { void getLanGlue().startHostedMatch(); return; }
    getMatchLifecycle().startGame(state.activeMode);
  });
  document.getElementById('pause-btn').addEventListener('click', pauseGame);
  document.getElementById('pause-menu-btn').addEventListener('click', () => getMatchLifecycle().returnToMenu());
  document.getElementById('game-over-menu-btn').addEventListener('click', () => getMatchLifecycle().returnToMenu());

  installBackHandler({
    getState: () => ({
      playerCardOpen: !document.getElementById('player-card')?.hidden,
      bigMapOpen: brRuntime.isMapOpen(),
      hudEditorOpen: document.body.classList.contains('hud-editing'),
      emotePanelOpen: getEmoteCtl().isPanelOpen(),
      crateOddsOpen: !document.getElementById('crate-odds')?.hidden,
      lanOpen: lanScreen.style.display !== 'none',
      running: state.running,
      gameOver: state.gameOver,
      pauseOpen: pauseScreen.style.display !== 'none',
      gameOverOpen: overScreen.style.display !== 'none',
      menuOpen: startScreen.style.display !== 'none',
      menuTab: startScreen.dataset.tab || 'play',
    }),
    handlers: {
      'close-player-card': () => document.querySelector('[data-card-close]')?.click(),
      'close-big-map': () => brRuntime.toggleMap(),
      'close-hud-editor': () => document.querySelector('.hud-ed-done')?.click(),
      'close-emote-panel': closeEmotePanel,
      'close-crate-odds': () => { const el = document.getElementById('crate-odds'); if (el) el.hidden = true; },
      'leave-lan': () => void getLanGlue().leaveLanLobby(),
      pause: pauseGame,
      resume: resumeFromPause,
      'return-menu': () => getMatchLifecycle().returnToMenu(),
      'menu-play-tab': () => getMainMenu().showTab('play'),
    },
  });

  const mapVoteCtl = createMapVoteController({
    document, MAPS, VOTE_SECONDS, VOTE_MODES, VOTE_MODES_EN,
    mapPreview, drawMapPreview,
    getVoteOptions: () => voteOptions(MENU_MAPS, currentMapId, state.activeMode),
    tallyVotes, isTeamMode, numberFa, soundEffects,
    getLang: () => preferences.lang, getLanRole: () => state.lanRole, getActiveMode: () => state.activeMode,
  });
  let vote = null;
  const stopVote = () => { vote = mapVoteCtl.stopVote(); };
  const startVote = () => { vote = mapVoteCtl.startVote(); };
  const resolveVote = () => mapVoteCtl.resolveVote();
  document.getElementById('replay-current')?.addEventListener('click', () => {
    if (!vote || state.retryMatchReward || state.lanRole || !state.gameOver) return;
    stopVote();
    getMatchLifecycle().startGame(state.activeMode);
  });
  function playVoteWinner() {
    if (state.retryMatchReward) return false;
    const r = resolveVote();
    if (!r) return false;
    const o = vote.options[r.winner];
    stopVote();
    if (o.map === currentMapId) { getMatchLifecycle().startGame(o.mode); return true; }
    saveMapId(o.map, mapStorage);
    // Deliberate handoff: the next page arms its own boot sentinel, and leaving
    // this one armed would report an unfinished load that never failed.
    try { bootStorage?.removeItem?.('rof-boot-sentinel-v1'); } catch { /* private mode */ }
    location.replace(matchReloadUrl(location.href, o.map, o.mode, sessionStore));
    return true;
  }
  document.getElementById('restart-btn').addEventListener('click', () => {
    if (state.retryMatchReward) return;
    if (!state.lanRole && vote && playVoteWinner()) return;
    if (state.lanRole === 'client') { getMatchLifecycle().returnToMenu(); return; }
    if (state.lanRole === 'host' && state.lanMatchStarted) {
      void (async () => {
        try {
          await getLanGlue().lanTransport.send({ type: 'start', mode: state.activeMode, map: currentMapId });
          getLanGlue().startLanMatch(state.activeMode);
        } catch (error) {
          showError(error?.message || 'شروع دوبارهٔ بازی شبکه‌ای ناموفق بود.');
        }
      })();
      return;
    }
    getMatchLifecycle().resetGame();
    if (isTouchDevice) getMatchLifecycle().enterGame();
    else {
      overScreen.style.display = 'none';
      state.requestGamePointerLock();
    }
  });

  return {
    invalidateMovePadRect,
    zoomSensitivityScale,
    aimSensitivityScale,
    assistLos,
    rotateView,
    syncGyroListener,
    resetMobileAim,
    clearInput,
    updateMobileAim,
    syncTouchAimButton,
    onTap,
    pauseGame,
    resumeFromPause,
    stopVote,
    startVote,
  };
}

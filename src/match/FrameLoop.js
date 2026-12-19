import { resolveFppBodyPlacement } from '../player/OwnerVisibility.js';

const _fppBodyPos = { x: 0, y: 0, z: 0 };
const _zeroFlinch = { pitch: 0, yaw: 0, roll: 0 };

export function createFrameRunner({ state, deps }) {
  const {
    document, scene, camera, renderer, controls,
    world, player, weapon, ballistics, grenades, barrels, shotEffects, killFx, explosionFx, shells, droppedWeapons,
    enemyMgr, brRuntime, skyline, updateSky, cameraFeel, stepSmoothing, muzzleLights, damageFlinch, reloadAudioSync, wallPullback, weaponMotion,
    killcamRing, killcamReplay, secondaryFire, blobShadows, enemyVisualCuller,
    playerAim, networkPlayers, remotePlayerStates, getLanPlayersSnapshot, getLocalPlayerState,
    buildHostStatePacket, tickNet,
    lanTransport, getLanRole, getLanMatchStarted, getLocalLanId, getLocalPlayerName,
    getEnemyTargets, isTeamMode, updateGunGame, updateSnd, updateTeam, updateFfa,
    updateStrikes, regenConfig, updatePerkPicker, zombieSession, zombieAudio, lowHealthCtl,
    updatePickups, updateZoneLabel, updateRadar, flushPendingKills, blobShadowSources,
    ensurePlayerBody, getPlayerBody, getPlayerBodyCtl, updateFppArms, fppBodyCtl, emoteCtl,
    syncScopeAndOpticOverlay, updateAimBlockedState, shareLightsWithViewmodel, updateCharacterLod,
    filterViewPunch, stabilizeReduceMotionFov, stepInfiniteAmmo, reactiveStage, stageReact, updateSkinFx,
    updateSprintControl, updateStamina, standUp, syncTouchAimButton, updateMobileAim, groundSurface,
    paintPlayerShield, updateHud, aimSensitivityScale, preferences, scoreKeeper, combatFeed, numberFa,
    soundEffects, input, sndFrozenInput, stamina, isTouchDevice, touchSprintBtn, getTouchHoldBreath,
    viewMode, TPP, constrainCamera, devBodyYaw, BASE_GROUND_SPEED, zombiePerks,
    opticReticle, scopeOverlay, scopeBreath, graphicsTier, getMenuStage, postMatch, startScreen, menuPoster,
    applyPixelRatio, renderWorldPasses, viewCamera, selectiveGlow, decals, decalProbe, shouldClearBootSentinel,
    clearBootSentinel, bootStorage, bootDiagnostics, loadingReadiness, loadingMatch, devShot,
    dynamicRes, updatePerfStatsOverlay, perfStats, perfReport, performanceMeter, perfTelemetry,
    debugFlags, perfBreakdown, endGame, sndActionEl, sndActionLabel, phase2,
    visualVelocity, tppOffset, shakeOffset, renderEye, renderSafetyOffset, renderSafeEnd,
  } = deps;

  const isBarrelTrigger = (p) =>
    (camera.position.x - p.x) ** 2 + (camera.position.z - p.z) ** 2 < 2.56 ||
    enemyMgr.enemies.some(e => e.alive && (e.group.position.x - p.x) ** 2 + (e.group.position.z - p.z) ** 2 < 1.44);

  const _grassMovers = Array.from({ length: 12 }, () => ({ x: 0, z: 0, dx: 0, dz: 1, radius: 1.25, strength: 0.78 }));
  const _activeMovers = [];
  const _grassExtra = { camera, movers: _activeMovers };

  function stepFrameSimulation(dt) {
    if (!state.running || state.gameOver) return false;
    input.aim = weapon.aimBlend;
    const movingForward = input.forward || (input.moveY || 0) > 0.35;
    if (isTouchDevice) {
      // v1.1.1 sprint lock: push the stick past its ring (or hold it at the rim), or tap the button.
      const want = updateSprintControl(deps.sprintCtl, dt, {
        active: state.movePointerId !== null,
        forward: input.moveY || 0,
        x: input.moveX || 0,
        mag: state.moveStickMag,
        keyboardForward: !!input.forward,
      });
      if (want !== state.sprintToggle) {
        state.sprintToggle = want;
        touchSprintBtn?.setAttribute('aria-pressed', String(want));
      }
    }
    const frozen = !!deps.isRoundFrozen?.();
    const canMove = !frozen && player.alive !== false;
    const wantRun = canMove && (state.sprintHeld || state.sprintToggle) && movingForward;
    if (wantRun && !state.prevWantRun && !player.sliding) standUp(); // starting to sprint stands you up
    state.prevWantRun = wantRun;
    if (weapon.aimHeld !== state.lastAimHeld) {
      state.lastAimHeld = weapon.aimHeld;
      syncTouchAimButton();
      soundEffects.sights(state.lastAimHeld);
    }
    if (stamina.locked && !state.staminaWasLocked) soundEffects.catchBreath();
    state.staminaWasLocked = !!stamina.locked;
    input.sprint = updateStamina(stamina, dt, {
      wantsSprint: canMove && (state.sprintHeld || state.sprintToggle),
      moving: movingForward && player.onGround,
      blocked: weapon.aimHeld || weapon.triggerDown || weapon.reloading || ((player.crouchBlend || 0) > .5 && !player.sliding && input.crouch),
    });
    input.jetpack = canMove && !!(state.sprintHeld || state.sprintToggle);
    if (input.sprint !== document.body.classList.contains('sprinting')) document.body.classList.toggle('sprinting', input.sprint);
    const oldX = camera.position.x, oldZ = camera.position.z;
    if (frozen) { weapon.setTrigger(false); sndFrozenInput.crouch = input.crouch; }
    if (player.alive !== false) player.update(dt, frozen ? sndFrozenInput : input, world.bounds);
    else weapon.setTrigger(false);
    input.jumpPressed = false; // discard even when frozen or dead
    updateMobileAim(dt, frozen);
    const dxVisual = camera.position.x - oldX, dzVisual = camera.position.z - oldZ;
    const distance = Math.hypot(dxVisual, dzVisual);
    const teleported = distance > 1.5;
    if (!teleported) { visualVelocity.x += dxVisual; visualVelocity.z += dzVisual; }
    stepSmoothing?.update(dt, {
      floorY: player.floorY ?? 0,
      onGround: !!player.onGround,
      mantling: !!player.mantling,
      alive: player.alive !== false,
      teleported,
      reduceMotion: preferences.reduceMotion,
    });
    const moveSpeed = dt > 0 && !teleported ? distance / dt : 0;
    const sprintPose = !!(input.sprint && !player.sliding && moveSpeed > .4);
    skyline.update(dt);
    updateSky?.(dt);
    _activeMovers.length = 0;
    const enemies = enemyMgr?.enemies;
    if (enemies) {
      const cx = camera.position.x, cz = camera.position.z;
      for (let i = 0; i < enemies.length && _activeMovers.length < _grassMovers.length; i++) {
        const e = enemies[i];
        if (!e?.alive || !e.group?.position) continue;
        const ex = e.group.position.x, ez = e.group.position.z;
        if ((ex - cx) * (ex - cx) + (ez - cz) * (ez - cz) > 2304) continue;
        const slot = _grassMovers[_activeMovers.length];
        slot.x = ex; slot.z = ez;
        slot.dx = e.velocity?.x ?? 0; slot.dz = e.velocity?.z ?? 1;
        _activeMovers.push(slot);
      }
    }
    world.update?.(dt, camera.position, _grassExtra);
    {
      // v1.2 reactive camo: 3 stages by kill streak (mythic level 5/6 unlock stages 2/3)
      const fx = weapon.skinFx, stage = reactiveStage(scoreKeeper.streak || 0, fx?.stages || 1);
      if (stage > state.skinStage && fx?.stages > 1) combatFeed.showBanner(`کموی واکنشی — مرحلهٔ ${numberFa.format(stage)}`, '', 'streak');
      state.skinStage = stage;
      updateSkinFx(dt, stageReact(stage, fx?.baseReact || 0), preferences.reduceMotion);
    }
    const lanRole = getLanRole();
    weapon.setKillCount(scoreKeeper.kills || 0); // legendary wrist counter (redraws only on change)
    weapon.update(dt, {
      speed: Math.min(13, moveSpeed),
      grounded: player.onGround || player.mantling,
      reduceMotion: preferences.reduceMotion,
      sprinting: sprintPose || player.mantling,
      crouching: player.crouchBlend > .5,
      holdBreath: state.sprintHeld || getTouchHoldBreath(),
    });
    ballistics?.update(dt);
    secondaryFire.update(dt);
    stabilizeReduceMotionFov(weapon, { reduceMotion: preferences.reduceMotion });
    stepInfiniteAmmo(weapon, grenades, lanRole ? null : preferences.mutators);
    { const c = (player.crouchBlend || 0) > .5; if (c !== state.wasCrouched) { state.wasCrouched = c; soundEffects.crouch(); } }
    {
      // Strafe roll follows the real sideways velocity, not the key press.
      const yaw = camera.rotation.y, side = player.vel.x * Math.cos(yaw) - player.vel.z * Math.sin(yaw);
      cameraFeel.update(dt, { strafe: side / 9, reduceMotion: preferences.reduceMotion });
    }
    muzzleLights?.update(dt);
    damageFlinch?.update(dt, { reduceMotion: preferences.reduceMotion });
    {
      const yaw = camera.rotation.y;
      const side = player.vel.x * Math.cos(yaw) - player.vel.z * Math.sin(yaw);
      weaponMotion?.update(dt, {
        weapon,
        yaw,
        pitch: camera.rotation.x,
        sprinting: sprintPose,
        onGround: !!(player.onGround || player.mantling),
        strafe: side / 9,
        moveSpeed,
        velY: player.vel?.y || 0,
        crouchBlend: player.crouchBlend || 0,
        reduceMotion: preferences.reduceMotion,
      });
    }
    wallPullback?.update(dt, {
      eye: playerAim.eye,
      forward: playerAim.forward,
      colliders: world.colliders,
      weaponId: weapon.current?.id,
      aimBlend: weapon.aimBlend,
      running: state.running,
      gameOver: state.gameOver,
      thirdPerson: viewMode.thirdPerson,
      unarmed: !!weapon.unarmed,
      scoped: !!weapon.scoped && (weapon.aimBlend || 0) > 0.5,
    });
    reloadAudioSync?.update({
      reloadBeat: weapon.current?.reloadBeat,
      reloading: !!weapon.reloading,
      reloadRemaining: weapon.current?.reloadRemaining,
      reloadTotal: weapon.current?.reload,
      weaponId: weapon.current?.id,
      modelId: weapon.loadout?.[weapon.current?.id]?.model,
      paused: !state.running || state.gameOver,
      playerDead: player.alive === false,
    });
    // Footsteps (design cue: Footsteps.cs) follow real displacement, not input.
    if (teleported || player.alive === false || player.sliding || player.mantling) {
      state.stepDistance = 0;
    } else if (player.onGround && moveSpeed > 1.5) {
      state.stepDistance += moveSpeed * dt;
      const stride = input.sprint ? 2.75 : 2.15;
      if (state.stepDistance >= stride) {
        state.stepDistance %= stride;
        soundEffects.footstep(input.sprint, groundSurface());
        if (player.crouchBlend < .5) {
          enemyMgr.hearAt?.({ x: camera.position.x, y: player.floorY ?? 0, z: camera.position.z },
            input.sprint ? 'sprint' : 'step', { playerNoise: true });
        }
      }
    } else state.stepDistance = Math.min(state.stepDistance, 1.2);
    shotEffects.update(dt);
    state.fxClock += dt; killFx.update(dt, state.fxClock);
    deps.flashlight?.update?.(camera);
    soundEffects.updateSynth?.(
      state.fxClock,
      state.activeMode === 'zombie' ? 0.55 : 1,
      Math.max(0, 1 - (player.health || 100) / (player.maxHealth || 100)),
      state.activeMode === 'zombie' ? 0.6 : 0,
    );
    shells.update(dt);
    droppedWeapons?.update(dt, world.colliders);
    grenades.update(dt);
    enemyMgr.activeHazards = grenades.live?.length ? grenades.live : null;
    barrels.update(dt, isBarrelTrigger);
    explosionFx.update(dt);
    state.cameraShake = Math.max(0, state.cameraShake - dt * 1.8);
    phase2?.update?.(dt);
    enemyMgr.update(dt, getEnemyTargets());
    if (killcamRing && player.alive !== false) {
      const kSrc = state.lastDamageSource || enemyMgr.enemies?.find(e => e?.alive && e.team !== 'ally' && e.group?.position)?.group?.position || null;
      killcamRing.sample(dt, {
        time: enemyMgr.elapsed || 0,
        playerPos: camera.position,
        playerYaw: camera.rotation.y,
        playerPitch: camera.rotation.x,
        killerPos: kSrc,
        shotFlash: (weapon.flashTime || 0) > 0 ? 1 : 0,
        weaponId: weapon.current?.id || 'rifle',
      });
    }
    if (state.activeMode === 'zombie' && player.alive !== false) zombieAudio.update(dt, enemyMgr.enemies, camera.position);
    if (!state.running || state.gameOver) return false;
    if (state.activeMode === 'gungame') { updateGunGame(dt); if (!state.running || state.gameOver) return false; }
    if (state.activeMode === 'snd') { updateSnd(dt); if (!state.running || state.gameOver) return false; }
    if (isTeamMode(state.activeMode)) { updateTeam(dt); if (!state.running || state.gameOver) return false; }
    if (state.activeMode === 'ffa') { updateFfa(dt); if (!state.running || state.gameOver) return false; }
    if (state.activeMode === 'br') {
      brRuntime.update(dt, { camera, player, weapon, enemyMgr, combatFeed, soundEffects, endGame, updateHud, reviveHold: state.sndHold, reviveActionEl: sndActionEl, reviveActionLabel: sndActionLabel });
      if (!state.running || state.gameOver) return false;
    }
    updateStrikes();
    player.regen(dt, regenConfig());
    updatePerkPicker(dt);
    zombieSession.update(dt, enemyMgr.elapsed);
    lowHealthCtl.update(dt, player);
    updatePickups(world.pickups, player, weapon, dt, null, grenades, null, { enabled: false });
    updateZoneLabel(dt);
    // The radar draw is throttled to 15 Hz inside Radar.update; hand it a builder so the
    // filters/maps below only run when a frame is actually drawn.
    if (preferences.showRadar) updateRadar(dt);
    if (lanRole && getLanMatchStarted() && (state.lanSendTimer += dt) >= 0.1) {
      state.lanSendTimer %= 0.1;
      void lanTransport.send(lanRole === 'host'
        ? (buildHostStatePacket ? buildHostStatePacket() : { type: 'state', game: enemyMgr.getNetworkState(), players: getLanPlayersSnapshot() })
        : { type: 'player', playerId: getLocalLanId(), name: getLocalPlayerName(), state: getLocalPlayerState() }).catch(() => {});
    }
    tickNet?.(dt);
    return dt;
  }

  function renderWorldAndViewmodel() {
    if (state.firstWorldFramePending) bootDiagnostics.mark('first-world-render-enter');
    renderWorldPasses(renderer, scene, camera, viewCamera, weapon.view.visible, selectiveGlow);
    if (state.firstWorldFramePending) {
      state.firstWorldFramePending = false;
      bootDiagnostics.mark('first-world-render-return');
    }
    if (decalProbe && decals && ++decalProbe.n % 30 === 0) decalProbe.run();
  }

  function presentFrame({ elapsed, wallElapsed, visualDt }) {
    const lanRole = getLanRole();
    const running = state.running;
    const gameOver = state.gameOver;
    const activeMode = state.activeMode;

    if (lanRole && getLanMatchStarted()) {
      networkPlayers.cameraPosition = camera.position;
      // v1.9.5: the update loop is a for..of, so hand it the iterator instead of cloning the map per frame.
      networkPlayers.update(remotePlayerStates.values(), lanRole === 'host' ? 'host' : getLocalLanId(), elapsed);
    }
    if (state.pendingKills.length) flushPendingKills();
    // C09: prepare the CURRENT pose, FPP hands and camera boom before drawing.
    // Gameplay eye position is still unmodified here.
    {
      const eyeNow = camera.position;
      // Simulation already advanced the boom once per weapon substep. Refresh
      // collision/current pose only; rendering must not advance blend a second time.
      const off = playerAim.prepare(running && !gameOver ? 0 : elapsed);
      tppOffset.copy(off);
      const playerBodyCtl = getPlayerBodyCtl();
      const playerBody = getPlayerBody();
      const fppBodyEnabled = !debugFlags?.has?.('nofppbody');
      const fppScoped = deps.viewPresentationState().scopedOverlay;
      if (playerBodyCtl) {
        const brAboard = activeMode === 'br' && brRuntime?.drop?.playerPhase === 'aboard';
        const fppBodyActive = !!fppBodyCtl?.apply(playerBodyCtl, {
          enabled: fppBodyEnabled && !fppScoped && !brAboard,
          running,
          thirdPerson: viewMode.thirdPerson,
          playerAlive: player.alive !== false && !brAboard,
        });
        const show = deps.viewPresentationState().showThirdBody || fppBodyActive;
        if (show && !playerBody.visible) playerBodyCtl.snapPose(camera.rotation.y + devBodyYaw, { reloading: !!weapon.reloading });
        playerBody.visible = show;
        if (show) {
          playerBodyCtl.syncWeaponVisual(weapon.thirdPersonVisual());
          const eye = player.eyeNow();
          if (fppBodyActive) {
            resolveFppBodyPlacement({
              eyeNow,
              yaw: camera.rotation.y,
              crouchBlend: player.crouchBlend || 0,
              sliding: !!player.sliding,
              out: _fppBodyPos,
            });
          } else {
            _fppBodyPos.x = eyeNow.x;
            _fppBodyPos.y = eyeNow.y;
            _fppBodyPos.z = eyeNow.z;
          }
          playerBodyCtl.update(elapsed, {
            position: _fppBodyPos, feetY: eyeNow.y - eye, yaw: camera.rotation.y + devBodyYaw, pitch: camera.rotation.x,
            velocity: visualDt > 0 ? visualVelocity.multiplyScalar(1 / visualDt) : visualVelocity,
            sprint: !!input.sprint, crouch: (player.crouchBlend || 0) > .5, onGround: player.onGround,
            aiming: (weapon.aimBlend || 0) > .2 || weapon.triggerDown, reloading: !!weapon.reloading,
            sliding: !!player.sliding, reloadTime: weapon.current?.reloadRemaining || weapon.current?.reload || 1.4,
            hideGun: fppBodyActive,
            terrainHeightAt: world.colliders?.terrainHeightAt || null,
            aimTarget: playerAim?.lastSolution?.target || null,
          });
        }
      } else if (viewMode.mode === 'tpp' || (running && fppBodyEnabled)) ensurePlayerBody();
      if (running && !gameOver && !viewMode.thirdPerson && !weapon.unarmed && !fppScoped) {
        wallPullback?.applyToView(weapon.view, { reduceMotion: preferences.reduceMotion });
        weaponMotion?.applyToView(weapon.view, { aimBlend: weapon.aimBlend || 0, reduceMotion: preferences.reduceMotion, weaponId: weapon.current?.id });
      }
      updateFppArms(elapsed);
      emoteCtl.syncReturnToFpp();
    }
    if (running && !gameOver) {
      controls.pointerSpeed = preferences.lookSensitivity * aimSensitivityScale();
      // Sniper scope: reticle overlay, viewmodel hidden behind the lens, only once the camera reaches the eye.
      const vis = deps.viewPresentationState();
      const airborne = activeMode === 'br' && brRuntime?.drop?.isPlayerAirborne?.();
      if (airborne) brRuntime.drop.fppThirdPerson = viewMode.thirdPerson;
      const scoped = vis.scopedOverlay;
      player.groundSpeed = BASE_GROUND_SPEED * zombiePerks.getSpeedMul() * (weapon.current?.mobility || 1);
      syncScopeAndOpticOverlay({ weapon, vis, opticReticle, scopeOverlay, scopeBreath, doc: document, distance: playerAim.lastSolution?.cameraDistance });
      weapon.view.visible = !scoped && !weapon.unarmed && !viewMode.thirdPerson && !airborne && !((activeMode === 'snd' || isTeamMode(activeMode) || activeMode === 'br') && player.alive === false);
      document.body.classList.toggle('tpp', viewMode.thirdPerson);
      deps.hud.setAimFeedback(weapon);
      paintPlayerShield(elapsed);
      updateHud();
    }
    if (running && !gameOver) blobShadows.update(blobShadowSources());
    else blobShadows.update([]);
    enemyVisualCuller.update(camera, enemyMgr.enemies, world.colliders);
    // HUD and real shots consume the same finite aim solution (including valid
    // targets), not a cover-only ray sampled once every three rendered frames.
    state.aimBlocked = updateAimBlockedState({ playerAim, weapon, running, gameOver, aimBlocked: state.aimBlocked, doc: document });
    // Lights spawned later (explosions, muzzle flashes) must light the viewmodel too.
    if ((state.lightShareTimer -= elapsed) <= 0) { state.lightShareTimer = 2; shareLightsWithViewmodel(scene); }
    // v0.9 character LODs: weaker tiers switch earlier; zoomed scopes later.
    {
      const bias = ({ low: 1.5, medium: 1.2, high: 1 })[graphicsTier] * (camera.fov / (weapon.baseFov || camera.fov));
      for (const e of enemyMgr.enemies) if (e.alive && e.group.visible) updateCharacterLod(e.group, camera.position, bias);
    }
    // Explosion shake is a temporary render-only offset; gameplay position is untouched.
    const shake = running && !gameOver && !preferences.reduceMotion ? state.cameraShake * state.cameraShake * 0.16 : 0;
    shakeOffset.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    renderEye.copy(camera.position);
    camera.position.add(shakeOffset);
    camera.position.add(tppOffset);
    // v0.6 render-only view offsets: the tracked share of the weapon's aim punch
    // plus landing dip / strafe roll / trauma. Removed again after rendering, so
    // gameplay aim, movement and networking never see them.
    const feelOn = running && !gameOver;
    const punch = feelOn ? filterViewPunch(weapon.viewPunch, { reduceMotion: preferences.reduceMotion }) : { pitch: 0, yaw: 0 };
    const feel = feelOn ? cameraFeel.out : { pitch: 0, yaw: 0, roll: 0, y: 0 };
    const flinch = feelOn && damageFlinch ? damageFlinch.out : _zeroFlinch;
    const brBank = feelOn && activeMode === 'br' && brRuntime?.drop?.isPlayerAirborne?.() && !viewMode.thirdPerson && !preferences.reduceMotion
      ? (brRuntime.drop.bankRoll || 0) * 0.34
      : 0;
    const stepY = feelOn && stepSmoothing && !preferences.reduceMotion ? stepSmoothing.offsetY : 0;
    const viewDX = punch.pitch + feel.pitch + flinch.pitch, viewDY = punch.yaw + feel.yaw + flinch.yaw, viewDZ = feel.roll + flinch.roll + brBank, viewDYPos = feel.y + stepY;
    camera.rotation.x += viewDX; camera.rotation.y += viewDY; camera.rotation.z += viewDZ; camera.position.y += viewDYPos;
    // Cosmetic translation is part of the ACTUAL endpoint too. Do not let shake
    // or the landing dip push a previously safe TPP camera through cover.
    renderSafetyOffset.set(0, 0, 0);
    if (viewMode.blend > 0) {
      constrainCamera(renderEye, camera.position, world.colliders, TPP.radius, TPP.minFloor, renderSafeEnd);
      // If cosmetics alone crowd the owner body, retain the already-safe boom.
      if (viewMode.thirdPerson && Math.hypot(renderSafeEnd.x - renderEye.x, renderSafeEnd.z - renderEye.z) < TPP.ownerClearance) {
        renderSafeEnd.copy(renderEye).add(tppOffset);
      }
      renderSafetyOffset.copy(renderSafeEnd).sub(camera.position);
      camera.position.add(renderSafetyOffset);
    }
    // While the main menu covers the screen its own stage renders instead.
    const postVisible = postMatch.open;
    const menuVisible = startScreen.style.display !== 'none' || postVisible;
    const menuStage = getMenuStage();
    menuStage?.setActive(menuVisible);
    if (postVisible) postMatch.update(wallElapsed);
    // v1.1.2: the lobby is one character — render it sharp (full device pixels, max 2)
    // instead of the in-match tier/dynamic-resolution ratio that made it look pixelated.
    // A drawing-buffer resize clears WebGL. Resize before drawing, never
    // between the last pass and the browser presenting that frame.
    const resolutionChanged = running && !gameOver && dynamicRes.frame(wallElapsed) !== null;
    if (resolutionChanged || menuVisible !== state.lastMenuVisible) {
      state.lastMenuVisible = menuVisible;
      state.menuSharp = menuVisible;
      applyPixelRatio();
    }
    // v1.5 menu 3: the Play tab is a painted poster (home-bg + hero) that covers
    // the canvas, so the 3D operator only renders on the other tabs — the lobby
    // costs the phone almost nothing while it sits on Play.
    if (killcamReplay?.active) {
      killcamReplay.update(wallElapsed, camera);
      const prevVis = weapon.view.visible;
      weapon.view.visible = false;
      renderWorldPasses(renderer, scene, camera, viewCamera, false, selectiveGlow);
      weapon.view.visible = prevVis;
    } else if (menuVisible && menuStage) { renderer.info.reset(); if (postVisible || !menuPoster()) menuStage.render(); state.menuFrameRendered = true; }
    else renderWorldAndViewmodel();
    if (!state.bootSentinelCleared && shouldClearBootSentinel({
      readinessReady: loadingReadiness.ready, loadingDone: state.loadingDone, loadingMatch: !!loadingMatch,
      loadingMatchPrepared: state.loadingMatchPrepared, loadingMatchRejected: state.loadingMatchRejected,
      firstWorldFramePending: state.firstWorldFramePending, menuFrameRendered: state.menuFrameRendered,
      fatalFailure: state.fatalBootFailure, contextLost: renderer.getContext()?.isContextLost?.(),
    })) {
      state.bootSentinelCleared = true;
      clearBootSentinel(bootStorage);
    }
    if (devShot.pending) devShot.capture();
    weaponMotion?.revertView(weapon.view);
    wallPullback?.revertView(weapon.view);
    camera.position.sub(renderSafetyOffset);
    camera.position.sub(shakeOffset);
    camera.position.sub(tppOffset);
    camera.rotation.x -= viewDX; camera.rotation.y -= viewDY; camera.rotation.z -= viewDZ; camera.position.y -= viewDYPos;
    updatePerfStatsOverlay({
      perfStats, active: running && !gameOver, showStats: preferences.showStats,
      wallElapsed, perfReport, performanceMeter, perfTelemetry, renderer, graphicsTier,
      debugPerf: debugFlags.has('perfdebug'), perfBreakdown,
    });
  }

  return { stepFrameSimulation, presentFrame, renderWorldAndViewmodel };
}
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFrameRunner } from '../src/match/FrameLoop.js';

function makeHarness(overrides = {}) {
  const calls = [];
  const state = {
    running: true,
    gameOver: false,
    activeMode: 'training',
    movePointerId: null,
    moveStickMag: 0,
    sprintHeld: false,
    sprintToggle: false,
    prevWantRun: false,
    lastAimHeld: false,
    staminaWasLocked: false,
    sndHold: false,
    sndActionOn: false,
    skinStage: 1,
    wasCrouched: false,
    stepDistance: 0,
    fxClock: 0,
    cameraShake: 0,
    lanSendTimer: 0,
    pendingKills: [],
    aimBlocked: false,
    lightShareTimer: 2,
    lastMenuVisible: null,
    menuSharp: false,
    menuFrameRendered: false,
    firstWorldFramePending: false,
    bootSentinelCleared: true,
    loadingDone: true,
    loadingMatchPrepared: true,
    loadingMatchRejected: false,
    fatalBootFailure: false,
    ...overrides.state,
  };
  const bodyClasses = new Set();
  const camera = {
    position: new THREE.Vector3(10, 1.7, 20),
    rotation: { x: 0.1, y: 0.5, z: 0 },
    fov: 75,
  };
  const weapon = {
    aimBlend: 0,
    aimHeld: false,
    triggerDown: false,
    reloading: false,
    baseFov: 75,
    skinFx: { stages: 1, baseReact: 0 },
    view: { visible: true },
    viewPunch: { pitch: 0.02, yaw: -0.01 },
    current: { mobility: 1, range: 100 },
    setTrigger(v) { calls.push(['setTrigger', v]); },
    setKillCount(k) { calls.push(['setKillCount', k]); },
    update(dt, opts) { calls.push(['weapon.update', dt, opts]); },
  };
  const player = {
    alive: true,
    onGround: true,
    sliding: false,
    mantling: false,
    crouchBlend: 0,
    groundSpeed: 6,
    vel: new THREE.Vector3(),
    eyeNow: () => 1.6,
    update(dt) { camera.position.x += dt * 3; calls.push(['player.update', dt]); },
    regen() { calls.push(['player.regen']); },
  };
  const runner = createFrameRunner({
    state,
    deps: {
      document: { body: { classList: { contains: c => bodyClasses.has(c), toggle: (c, v) => (v ? bodyClasses.add(c) : bodyClasses.delete(c)) } } },
      scene: {},
      camera,
      renderer: { info: { reset() {} }, getContext: () => ({ isContextLost: () => false }) },
      controls: { pointerSpeed: 1 },
      world: { bounds: {}, pickups: [], colliders: [], update() {} },
      player,
      weapon,
      grenades: { update() {} },
      barrels: { update() {} },
      shotEffects: { update() {} },
      killFx: { update() {} },
      explosionFx: { update() {} },
      shells: { update() {} },
      enemyMgr: { enemies: [], elapsed: 0, update(dt) { calls.push(['enemyMgr.update', dt]); }, getNetworkState: () => ({}) },
      brRuntime: { update() { calls.push(['brRuntime.update']); } },
      skyline: { update() {} },
      cameraFeel: { out: { pitch: 0.01, yaw: 0.02, roll: 0.03, y: 0.05 }, update() {} },
      secondaryFire: { update() {} },
      blobShadows: { update(list) { calls.push(['blobShadows.update', list.length]); } },
      enemyVisualCuller: { update() {} },
      playerAim: { prepare: (dt) => { calls.push(['playerAim.prepare', dt]); return new THREE.Vector3(0.4, 0.2, 0.8); } },
      networkPlayers: { update() {} },
      remotePlayerStates: new Map(),
      getLanPlayersSnapshot: () => [],
      getLocalPlayerState: () => ({}),
      lanTransport: { send: async () => {} },
      getLanRole: () => null,
      getLanMatchStarted: () => false,
      getLocalLanId: () => 'local',
      getLocalPlayerName: () => 'P1',
      getEnemyTargets: () => [],
      isTeamMode: () => false,
      updateGunGame() {},
      updateSnd() {},
      updateTeam() {},
      updateFfa() {},
      updateStrikes() {},
      regenConfig: () => ({}),
      updatePerkPicker() {},
      zombieSession: { update() {} },
      zombieAudio: { update() {} },
      lowHealthCtl: { update() {} },
      updatePickups() {},
      updateZoneLabel() {},
      updateRadar() { calls.push(['updateRadar']); },
      flushPendingKills() {},
      blobShadowSources: () => [{ x: 0 }],
      ensurePlayerBody() {},
      getPlayerBody: () => null,
      getPlayerBodyCtl: () => null,
      viewPresentationState: () => ({ showThirdBody: false, scopedOverlay: false }),
      hud: { setAimFeedback() {} },
      updateFppArms() {},
      emoteCtl: { syncReturnToFpp() {} },
      syncScopeAndOpticOverlay() {},
      updateAimBlockedState: () => false,
      shareLightsWithViewmodel() {},
      updateCharacterLod() {},
      filterViewPunch: vp => vp,
      stabilizeReduceMotionFov() {},
      stepInfiniteAmmo() {},
      reactiveStage: () => 1,
      stageReact: () => 0,
      updateSkinFx() {},
      sprintCtl: {},
      updateSprintControl: () => false,
      updateStamina: () => false,
      standUp() {},
      syncTouchAimButton() {},
      updateMobileAim() {},
      groundSurface: () => 'concrete',
      paintPlayerShield() {},
      updateHud() { calls.push(['updateHud']); },
      aimSensitivityScale: () => 1,
      preferences: { reduceMotion: false, showRadar: true, lookSensitivity: 1, showStats: false, mutators: null },
      scoreKeeper: { streak: 0, kills: 3 },
      combatFeed: { showBanner() {} },
      numberFa: { format: n => String(n) },
      soundEffects: { sights() {}, catchBreath() {}, crouch() {}, footstep() {} },
      input: { forward: false, moveY: 0, moveX: 0, crouch: false, aim: 0, sprint: false },
      snd: null,
      sndFrozenInput: { crouch: false },
      stamina: { locked: false },
      isTouchDevice: false,
      touchSprintBtn: null,
      getTouchHoldBreath: () => false,
      viewMode: { mode: 'fpp', thirdPerson: false, blend: 0 },
      TPP: { radius: 0.2, minFloor: 0.25, ownerClearance: 0.3 },
      constrainCamera() {},
      devBodyYaw: 0,
      BASE_GROUND_SPEED: 6,
      zombiePerks: { getSpeedMul: () => 1 },
      opticReticle: null,
      scopeOverlay: null,
      scopeBreath: null,
      graphicsTier: 'medium',
      getMenuStage: () => null,
      postMatch: { open: false, update() {} },
      startScreen: { style: { display: 'none' } },
      menuPoster: () => false,
      applyPixelRatio() { calls.push(['applyPixelRatio']); },
      renderWorldPasses() { calls.push(['renderWorldPasses']); },
      viewCamera: {},
      decals: null,
      decalProbe: null,
      shouldClearBootSentinel: () => false,
      clearBootSentinel() {},
      bootStorage: null,
      bootDiagnostics: { mark() {} },
      loadingReadiness: { ready: true },
      loadingMatch: null,
      devShot: { pending: false },
      dynamicRes: { frame: () => null },
      updatePerfStatsOverlay() { calls.push(['updatePerfStatsOverlay']); },
      perfStats: null,
      perfReport: null,
      performanceMeter: null,
      perfTelemetry: null,
      debugFlags: new Set(),
      perfBreakdown: null,
      endGame() {},
      sndActionEl: null,
      sndActionLabel: null,
      visualVelocity: new THREE.Vector3(),
      tppOffset: new THREE.Vector3(),
      shakeOffset: new THREE.Vector3(),
      renderEye: new THREE.Vector3(),
      renderSafetyOffset: new THREE.Vector3(),
      renderSafeEnd: new THREE.Vector3(),
      ...overrides.deps,
    },
  });
  return { runner, state, camera, calls, player };
}

test('FrameLoop stepFrameSimulation returns false when paused/gameOver and updates simulation otherwise', () => {
  const paused = makeHarness({ state: { running: false } });
  assert.equal(paused.runner.stepFrameSimulation(0.016), false);
  assert.equal(paused.calls.length, 0);

  const active = makeHarness();
  const dt = active.runner.stepFrameSimulation(0.016);
  assert.equal(dt, 0.016);
  assert.ok(active.calls.some(c => c[0] === 'player.update'));
  assert.ok(active.calls.some(c => c[0] === 'enemyMgr.update'));
  assert.ok(active.calls.some(c => c[0] === 'updateRadar'));
});

test('FrameLoop presentFrame restores camera position and rotation after render-only offsets', () => {
  const h = makeHarness();
  const startPos = h.camera.position.clone();
  const startRot = { ...h.camera.rotation };

  h.runner.presentFrame({ elapsed: 0.016, wallElapsed: 0.016, visualDt: 0.016 });

  assert.ok(h.camera.position.distanceTo(startPos) < 1e-6, 'camera position restored after render offsets');
  assert.ok(Math.abs(h.camera.rotation.x - startRot.x) < 1e-9);
  assert.ok(Math.abs(h.camera.rotation.y - startRot.y) < 1e-9);
  assert.ok(Math.abs(h.camera.rotation.z - startRot.z) < 1e-9);
  assert.deepEqual(h.calls.find(c => c[0] === 'playerAim.prepare'), ['playerAim.prepare', 0]);
  assert.ok(h.calls.some(c => c[0] === 'renderWorldPasses'));
  assert.ok(h.calls.some(c => c[0] === 'applyPixelRatio'));
  assert.ok(h.calls.some(c => c[0] === 'updatePerfStatsOverlay'));
});

test('dynamic resolution resizes once before drawing, never clearing a completed frame', () => {
  const h = makeHarness({deps:{dynamicRes:{frame:()=>.8}}});
  for(let i=0;i<2;i++) {
    h.calls.length=0;
    h.runner.presentFrame({elapsed:.05,wallElapsed:.1,visualDt:.05});
    const order=h.calls.map(([name])=>name).filter(name=>['applyPixelRatio','renderWorldPasses'].includes(name));
    assert.deepEqual(order,['applyPixelRatio','renderWorldPasses']);
  }
});

test('real footsteps alert nearby bots, crouching stays stealthy and teleports do not create step debt',()=>{
  const sounds=[];
  const h=makeHarness({deps:{enemyMgr:{enemies:[],elapsed:0,update(){},hearAt(p,type){sounds.push(type);}}}});
  const tick=()=>h.runner.stepFrameSimulation(.05);
  h.state.stepDistance=2.1;
  tick();
  assert.deepEqual(sounds,['step']);
  h.player.crouchBlend=1;
  h.state.stepDistance=2.1;
  tick();
  h.player.crouchBlend=0;
  h.player.update=()=>{h.camera.position.x+=40;};
  tick();
  assert.equal(h.state.stepDistance,0);
  assert.deepEqual(sounds,['step']);
});

test('prep reads live round state and never spends sprint stamina or queues jump',()=>{
  let frozen=true;
  const input={forward:true,jumpPressed:true};
  const requests=[];
  const h=makeHarness({state:{sprintHeld:true},deps:{input,isRoundFrozen:()=>frozen,
    updateStamina:(_s,_dt,opts)=>{requests.push(opts.wantsSprint);return opts.wantsSprint;}}});
  const moves=[];
  h.player.update=(_dt,m)=>moves.push(!!m.forward);
  h.runner.stepFrameSimulation(.016);
  assert.equal(input.jumpPressed,false);
  assert.equal(input.jetpack,false);
  frozen=false;
  h.runner.stepFrameSimulation(.016);
  assert.deepEqual(requests,[false,true]);
  assert.deepEqual(moves,[false,true]);
});

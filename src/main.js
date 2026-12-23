import { cycleWeapon } from './player/CycleWeapon.js';
import { updateCharacterLod } from './characters/CharacterOptimizer.js';
import { ViewModeController, PlayerBody, resolveViewPresentation, TPP } from './player/ThirdPerson.js';
import { constrainCamera } from './player/CameraSafety.js';
import { StepSmoothing } from './player/StepSmoothing.js';
import { PlayerAim } from './player/PlayerAim.js';
import { installGrading, applyVignette, GRADES } from './render/Grading.js';
import { decalPlan, addDecals, decalAtlas } from './render/Decals.js';
import { TIER_PRESETS, resolveTier, gpuInfo, pixelRatioFor, DynamicResolution, FrameLimiter } from './render/Graphics.js';
import { createShaderWarmupController } from './render/ShaderPrecompile.js';
import { BlobShadows } from './render/BlobShadows.js';
import { VIEW_LAYER, VIEWMODEL_FOV, worldVerticalFov } from './player/ViewArms.js';
import { applyVersionLabel } from './version.js';
import { updateSkinFx } from './progression/WeaponSkins.js';
import { ProgressStore, createMatchId } from './progression/ProgressStore.js';
import { DailyJournal } from './progression/DailyRewards.js';
import { settleMatch } from './progression/MatchRewards.js';
import { Wallet } from './progression/Crates.js';
import { CrateMenu } from './ui/CrateMenu.js';
import { HudLayouts, HudEditor, applyLayout, setTouchScale } from './ui/HudLayout.js';
import { SKIN_SWATCH } from './ui/MainMenu.js';
import * as THREE from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';

import { buildMap, resolveMapId, saveMapId, MAPS, mapPreview, surfaceAt, MENU_MAPS, mapForMode, savedMenuMap, SESSION_MAP_KEY } from './maps/index.js';
import { GunGameState, GUN_LADDER, GG_RESPAWN_DELAY, pickRespawn, tierLoadout, openYaw } from './modes/GunGame.js';
import { SearchDestroyState, SND, SND_REASON } from './modes/SearchDestroy.js';
import { playerFeetPosition } from './modes/ObjectiveSpace.js';
import { getModelSpec } from './progression/Loadout.js';
import { KillFx } from './combat/KillFx.js';
import { GunsmithStore } from './progression/Gunsmith.js';
import { reactiveStage, stageReact } from './progression/SkinFx.js';
import { resolveCircleBoxes, segmentBoxEntry } from './core/collision.js';
import { AutoFire, gyroDelta, pickAssistTarget, assistSlowdown, assistPull, assistSnap, assistTargetForEnemy } from './player/AimAssist.js';
import { updateMapCompatibility, alignSelectedMap, drawMapPreview } from './ui/MapMenu.js';
import { createHdriController, mountMapPicker, createPhase2Runtime } from './match/Phase2Runtime.js';
import { mapSupportsMode, compatibleMapsForMode } from './maps/MapCompatibility.js';
import { matchReloadUrl, consumeOneShotStart } from './core/MatchReload.js';
import { voteOptions, tallyVotes, VOTE_SECONDS, VOTE_MODES, VOTE_MODES_EN } from './ui/MapVote.js';
import { Player } from './player/Player.js';
import { Weapon, firstVisibleEnemyHit, findEnemyFromObject } from './player/Weapon.js';
import { BallisticSystem, attachWeaponBallistics } from './combat/Ballistics.js';
import { KillcamRingBuffer } from './combat/Killcam.js';
import { KillcamReplayController } from './ui/KillcamReplay.js';
import { WeaponMotionLayer } from './player/WeaponMotionLayer.js';
import { bindWeaponGunsmithContext } from './player/GunsmithView.js';
import { EnemyManager } from './ai/EnemyManager.js';
import { HUD } from './ui/HUD.js';
import { buildHudUpdateState, createLowHealthController, createRadarUpdater, syncScopeAndOpticOverlay, updateAimBlockedState, updatePerfStatsOverlay } from './hud/FrameHud.js';
import { createMatchLifecycle } from './match/Lifecycle.js';
import { createFrameRunner } from './match/FrameLoop.js';
import { createLobbyMenuBinding } from './match/LobbyMenuBinder.js';
import { createSettingsBinding } from './match/SettingsBinder.js';
import { createModeControllers } from './match/ModeControllersBinder.js';
import { createInputAndMobileBinding } from './match/InputAndMobileBinder.js';
import { setupRendererAndWorld } from './match/WorldBootSetup.js';
import { bindCombatEvents } from './match/CombatFeedbackBinder.js';
import { createBlobShadowSources, createContextRecoveryBinding } from './match/ContextAndShadows.js';
import { createFppArmsController } from './player/FppArmsController.js';
import { createFppBodySampleController } from './player/OwnerVisibility.js';
import { radarAllies } from './ui/RadarActors.js';
import { bindHoldButton as bindHoldButtonRaw } from './ui/HoldButton.js';
import { installProgressTransfer } from './ui/ProgressTransfer.js';
import { createDevShot, installShotBindings } from './dev/ShotCapture.js';
import { createDecalProbe } from './dev/DecalProbe.js';
import { installDevMatchDemos, installMemLogProbe, installLayoutProbe, installShotProbes } from './dev/DevProbes.js';
import { installTestHook } from './dev/TestHook.js';
import { installDevConsoleLoggers, computePerfBreakdown } from './core/PerfBreakdown.js';
import { buildPerfContext, createPerfTelemetry } from './core/PerfTelemetry.js';
import { createPreferencesController } from './ui/PreferencesBinder.js';
import { createEmoteController } from './player/EmoteController.js';
import { createMapVoteController } from './ui/MapVoteController.js';
import { createZombiePerkController } from './modes/ZombiePerks.js';
import { createZombieSessionController } from './modes/ZombieSession.js';
import { createGamepadState, pickActiveGamepad, stepGamepad } from './player/GamepadInput.js';
import { installBackHandler } from './ui/BackHandler.js';
import { SessionTransport, DEFAULT_PORT, loadSavedRelayUrl, bindRelayUrlInput, runRelayLobbyAction } from './net/SessionTransport.js';
import { createLanUiController, parseLanQrPayload, takePendingLanRejoin, lanLobbyReloadUrl, consumeOneShotLanRejoin } from './net/LanQrUi.js';
import { createLanGlue } from './lan/Glue.js';
import { NetworkPlayers } from './net/NetworkPlayers.js';
import { announcerLine, SoundEffects, surfaceFor } from './audio/SoundEffects.js';
import { ZombieAudio } from './audio/ZombieAudio.js';
import { analogStick } from './player/TouchStick.js';
import { createSprintControl, resetSprintControl, toggleSprintControl, updateSprintControl } from './player/SprintControl.js';
import { ShotEffects } from './player/ShotEffects.js';
import { updatePickups, resetPickups } from './world/Pickups.js';
import { stepSimulation } from './core/SimulationTime.js';
import { ContextRecovery } from './core/ContextRecovery.js';
import { renderPerkChoices } from './ui/PerkChoices.js';
import { renderWorldPasses } from './render/WorldPasses.js';
import { SelectiveGlow } from './render/SelectiveGlow.js';
import { PauseFrameGate } from './render/PauseFrameGate.js';
import { LoadingReadiness } from './core/LoadingReadiness.js';
import { BootDiagnostics, loadingStatusText } from './core/BootDiagnostics.js';
import { PointerLockRequest } from './core/PointerLockRequest.js';
import { loadSettings, saveSettings as saveSettingsRaw, PALETTES } from './core/Settings.js';
import { applyAccessibility, bindAccessibilityControls } from './core/Accessibility.js';
import { applyMatchMutators, bindMutatorControls, stepInfiniteAmmo } from './modes/Mutators.js';
import { withoutDevOverrides } from './core/DevOverrides.js';
// dev URL flags (?lang, ?colorblind) change preferences for this page only: saving writes the stored value back
const devOverrides = {};
const saveSettings = (storage, prefs) => saveSettingsRaw(storage, withoutDevOverrides(prefs, devOverrides));
import { translatePage } from './core/I18n.js';
import { materialForBox, materialForGround } from './combat/Materials.js';
import { PlayerCardUI, levelFromXp } from './progression/PlayerCard.js';
import { lobbySquad } from './ui/Squad.js';
import { PostMatchScreen } from './ui/PostMatch.js';
import { showLoadingTip, renderLoadingScreen, setLoadingPercent, loadingPercent, rotateTipCard, skipLoadingTips } from './ui/LoadingTips.js';
import { addSky, setSkyColors, setSkyTier, updateSky } from './render/Sky.js';
import { PerformanceMeter } from './core/PerformanceMeter.js';
import { PerfReport } from './core/PerfReport.js';
import { EnemyVisualCuller } from './render/EnemyCulling.js';
import { GrenadeSystem, BarrelSystem, ExplosionEffects, blastCanHit, collectExplosionHits } from './combat/Explosives.js';
import { createStamina, updateStamina, resetStamina } from './player/Stamina.js';
import { Radar, relativeBearing } from './ui/Radar.js';
import { ShellCasings } from './player/ShellCasings.js';
import { DroppedWeaponPool } from './combat/DroppedWeapons.js';
import { MainMenu } from './ui/MainMenu.js';
import { OperatorMenu } from './ui/OperatorMenu.js';
import { useDetailedBotModels, getOperatorSkin, armTint } from './characters/OperatorSkins.js';
import { ScoreKeeper, CombatFeedView, loadBest } from './ui/CombatFeed.js';
import { REGEN, lowHealthLevel } from './player/Vitals.js';
import { CameraFeel, RECOIL_PROFILES } from './player/WeaponFeel.js';
import { MuzzleLightPool, DamageFlinchController, createReloadAudioSync, createHapticsController } from './player/GunplayJuice.js';
import { WallPullbackController } from './player/WallPullback.js';
import { resolveReloadPhase } from './player/ReloadHands.js';
import { applyWeaponBalance } from './combat/WeaponBalance.js';
import { SecondaryFireController } from './combat/SecondaryFire.js';
import { filterViewPunch, stabilizeReduceMotionFov } from './player/CameraComfort.js';
import { PERK_KEYS, rollPerks, perkModifiers } from './combat/Perks.js';
import { addMapProps } from './world/MapProps.js';
import { batchStaticMeshes } from './render/StaticBatcher.js';
import { addSkyline } from './render/Skyline.js';
import { assetUrl } from './core/AssetUrl.js';
import { loadCatalog, CATALOG_URL, getItem, getCatalog } from './characters/CharacterCatalog.js';
import { loadOwnRigPack } from './characters/OwnRig.js';
import { SkinViewArms, waitForOwnRigArms } from './player/SkinViewArms.js';
import { loadProgression, PROGRESSION_URL, getProgression } from './progression/Crates.js';
import { itemSwatch } from './ui/OperatorMenu.js';
import { MenuStage } from './ui/MenuStage.js';
import { TeamMatchState, isTeamMode, TEAM, TDM, DOM, HP, TEAM_LABEL, pickFlagSpots, pickHillSpots, teamSpawns, teamMatchBonus } from './modes/TeamModes.js';
import { FfaState, FFA, ffaRanking, pickFfaSpawn } from './modes/FreeForAll.js';
import { BrRuntime } from './modes/battleRoyale/BrRuntime.js';
import { publishMatchRewardUi, weaponXpSummaryText } from './ui/MatchRewardUi.js';
import { DomFlags } from './modes/DomFlags.js';
import { DailyChallenges, renderDaily } from './progression/Daily.js';
import { Ambience } from './audio/Ambience.js';
import { resolveAcousticZone } from './audio/Acoustics.js';
import { CalloutController } from './audio/Callouts.js';
import { initMenuV2, MODE_CARDS } from './ui/MenuV2.js';
import { MatchStats, boardHtml } from './modes/MatchStats.js';
import { SPAWN_SHIELD, armSpawnShield, shieldFraction } from './player/SpawnShield.js';
import { StreakTracker, loadStreakPrefs, saveStreakPrefs, normalizeStreakPrefs, renderStreakMenu, getStreak, usesStreaks, usesSkillCard, skillPerks, airstrikePoints, shouldShowEnemyOnRadar } from './combat/Killstreaks.js';
import { bootstrapSafeBoot, armBootSentinel, advanceBootSentinel, clearBootSentinel, shouldClearBootSentinel, bootRecoveryMessage, recoverLoadingToSafeMenu, showSafeBootButton } from './core/SafeBoot.js';
// C16: display tips while resources load; no forced reading time or blind timeout dismissal.
const loadingScreen = document.getElementById('loading-screen');
const loadingShownAt = performance.now();
let pendingAutoStart = null;
let loadingMatchPrepared = false, loadingMatchRejected = false, fatalBootFailure = false, menuFrameRendered = false, bootSentinelCleared = false;
const { storage: bootStorage, sessionStore: bootSession, recovery: bootRecovery } = bootstrapSafeBoot({ win: window, hist: history, loc: location });
const loadingReadiness = new LoadingReadiness(['runtime', 'world', 'menu']);
const traceBoot = new URLSearchParams(location.search).has('boottrace');
const bootDiagnostics = new BootDiagnostics({
  onEvent: traceBoot ? ({stage, atMs}) => console.info(`ROF_BOOT ${stage} ${atMs}`) : null,
});
bootDiagnostics.mark('boot');
if (traceBoot) window.__rofBootDiagnostics = () => bootDiagnostics.snapshot(loadingReadiness.pending);
try { showLoadingTip(document, loadSettings(bootStorage).lang); } catch { showLoadingTip(document, 'fa', null); }
const loadingLang = (() => { try { return loadSettings(bootStorage).lang; } catch { return 'fa'; } })();
const oneShotStart = consumeOneShotStart(location.href, url => history.replaceState(history.state, '', url), id => MODE_CARDS.some(m => m.id === id));
const oneShotLanRejoin = consumeOneShotLanRejoin(location.href, url => history.replaceState(history.state, '', url), id => MAPS.some(m => m.id === id));
const loadingMatch = (() => {
  if (oneShotLanRejoin) return null;
  let mode = null;
  try { if (sessionStorage.getItem('rof-lan-autorejoin')) return null; mode = sessionStorage.getItem('rof-autostart'); } catch { /* private mode */ }
  mode = new URLSearchParams(location.search).get('autostart') || oneShotStart || mode;
  if (!mode) return null;
  let id = null; try { id = resolveMapId(location.search, bootStorage, bootSession); } catch { id = resolveMapId(location.search); }
  const map = MAPS.find(m => m.id === id), card = MODE_CARDS.find(m => m.id === mode);
  const en = loadingLang === 'en';
  return { mode, mapName: map ? (en ? map.en : map.name) : '', mapArt: map?.art || null, modeName: card ? (en ? card.en : card.fa) : '' };
})();
armBootSentinel(bootStorage, { mapId: resolveMapId(location.search, bootStorage, bootSession), mode: loadingMatch?.mode || null, phase: 'boot-start' });
try { renderLoadingScreen(document, { lang: loadingLang, match: loadingMatch, mode: loadingMatch?.mode }); } catch (e) { console.warn('loading screen', e); }
let loadingReal = 0, loadingDone = false;
THREE.DefaultLoadingManager.onProgress = (_url, loaded, total) => { if (total > 0) loadingReal = Math.max(loadingReal, loaded / total); };
let loadingSlow = false;
function refreshLoadingStatus() {
  const status = document.getElementById('loading-status');
  if (status) { status.hidden = false; status.textContent = loadingStatusText(bootDiagnostics.snapshot(loadingReadiness.pending), loadingLang); }
}
const loadingTicker = setInterval(() => {
  setLoadingPercent(document, loadingPercent(loadingReal, performance.now() - loadingShownAt, loadingDone), loadingLang);
  if (loadingSlow) refreshLoadingStatus();
}, 120);
const loadingTipTicker = setInterval(() => { try { rotateTipCard(document, { lang: loadingLang }); } catch { /* optional */ } }, 4000);
document.getElementById('loading-skip-tips')?.addEventListener('click', () => skipLoadingTips(document));
function recoverToSafeMenu(reason = 'boot-stalled', err = null) {
  loadingMatchRejected = true; pendingAutoStart = null; bootSentinelCleared = true;
  recoverLoadingToSafeMenu({ loadingReadiness, storage: bootStorage, sessionStore: bootSession, hist: history, loc: location, mapId: resolveMapId(location.search, bootStorage, bootSession), mode: loadingMatch?.mode || null, reason, err, lang: loadingLang,
    onRecovered: ({ message }) => { try { running = false; } catch { /* early boot */ } const ss = document.getElementById('start-screen'); if (ss) ss.style.display = 'flex'; hideLoadingScreen(); showError(err ? `${message} (${err.message || err})` : message); } });
}
const loadingWatchdog = setTimeout(() => { if (!loadingDone) { loadingSlow = true; refreshLoadingStatus(); showSafeBootButton(document, loadingLang, () => recoverToSafeMenu('loading-stalled')); } }, 15000);
function hideLoadingScreen() {
  if (!loadingScreen || loadingDone || !loadingReadiness.canDismiss({ matchExpected: !!loadingMatch && !loadingMatchRejected, running, matchPrepared: loadingMatchPrepared })) return;
  loadingDone = true; clearInterval(loadingTicker); clearInterval(loadingTipTicker); clearTimeout(loadingWatchdog);
  setLoadingPercent(document, 100, loadingLang);
  if (!loadingMatch) alignSelectedMap(document.getElementById('map-grid'));
  loadingScreen.classList.add('done'); setTimeout(() => loadingScreen.remove(), 450);
}
const errorEl = document.getElementById('error');
const showError = (message) => { errorEl.style.display = 'block'; errorEl.textContent = message; };
let preferenceStorage = null;
try { preferenceStorage = window.localStorage; } catch { /* Failures are reported at settlement. */ }
preferenceStorage = new ProgressStore(preferenceStorage);
try { preferenceStorage.read(); } catch { showError('اطلاعات ذخیره‌شده قابل خواندن نیست؛ برای جلوگیری از آسیب، بازنویسی نشد.'); }
const preferences = loadSettings(preferenceStorage);
window.addEventListener('error', (event) => { fatalBootFailure = true; bootDiagnostics.failure('unhandled-error', event.error || event.message); if (!loadingDone) showSafeBootButton(document, loadingLang, () => recoverToSafeMenu('unhandled-error', event.error || event.message)); showError(`Error: ${event.message || event.error || 'Unknown error'}`); });
window.addEventListener('unhandledrejection', (event) => { const reason = event.reason; fatalBootFailure = true; bootDiagnostics.failure('unhandled-rejection', reason); if (!loadingDone) showSafeBootButton(document, loadingLang, () => recoverToSafeMenu('unhandled-rejection', reason)); showError(`Promise Error: ${(reason && reason.message) || reason || 'Unknown error'}`); });

const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
// ?touch (dev): force the phone/touch UI on a desktop browser (layout audits at phone sizes).
const isTouchDevice = navigator.maxTouchPoints > 0 || coarsePointer || new URLSearchParams(location.search).has('touch');
document.body.classList.toggle('touch-device', isTouchDevice);

// ---------- Renderer / scene / camera ----------
const canvas = document.getElementById('game');
const earlyPrefs = (() => { try { return loadSettings(window.localStorage); } catch { return loadSettings(null); } })();
const debugFlags = new URLSearchParams(location.search);
let running = false, gameOver = false, menuSharp = false, ambience = null;
const worldBoot = await setupRendererAndWorld({
  THREE, document, window, location, canvas, earlyPrefs, preferences, isTouchDevice,
  bootStorage, bootSession, loadingScreen, loadingReadiness, bootDiagnostics, debugFlags, loadingMatch, showError,
  setFatalBootFailure: (v) => { fatalBootFailure = v; },
  setLoadingMatchRejected: (v) => { loadingMatchRejected = v; },
  getRunning: () => running, getGameOver: () => gameOver, getMenuSharp: () => menuSharp, getAmbience: () => ambience,
  deps: {
    TIER_PRESETS, resolveTier, gpuInfo, pixelRatioFor, DynamicResolution, FrameLimiter,
    createShaderWarmupController, VIEW_LAYER, VIEWMODEL_FOV, worldVerticalFov,
    addSky, setSkyColors, setSkyTier, applyVersionLabel,
    buildMap, resolveMapId, saveMapId, MAPS, mapPreview, MENU_MAPS, savedMenuMap, SESSION_MAP_KEY,
    advanceBootSentinel, installGrading, applyVignette, GRADES,
    batchStaticMeshes, decalPlan, addDecals, decalAtlas, addMapProps, addSkyline,
    BlobShadows, SelectiveGlow, createHdriController, mountMapPicker, assetUrl,
  },
});
const {
  renderer, gpu, scene, camera, viewCamera, skyDome, world, worldMaxY,
  decals, skyline, blobShadows, selectiveGlow, flashlight, shaderWarmup, dynamicRes, frameLimiter,
  mapStorage, sessionStore, currentMapId, menuMapId,
  tierPreset, applyPixelRatio, applyHighGraphics, shareLightsWithViewmodel,
} = worldBoot;
let graphicsTier = worldBoot.getGraphicsTier();
// Play tab = poster (only in landscape, where the menu-3 layout applies)
const menuPoster = () => (startScreen.dataset.tab || 'play') === 'play' && innerWidth > innerHeight;
const controls = new PointerLockControls(camera, document.body);
// Three r160 drops the modern requestPointerLock Promise. Keep its mouse and
// change listeners, but own requests so denial cannot become unhandled.
const pointerLockRequest = new PointerLockRequest(controls.domElement, {
  onFailure: error => {
    bootDiagnostics.failure('pointer-lock-denied', error, { fallbackReady: true });
    if (!contextRecovery.canRender || running || gameOver) return;
    pauseScreen.style.display = 'flex';
    pauseCopy.textContent = preferences.lang === 'en'
      ? 'Mouse capture was not granted. Click Resume to retry. If this is an embedded preview, open the game in its own tab.'
      : 'کنترل ماوس فعال نشد؛ برای تلاش دوباره «ادامهٔ بازی» را بزن. اگر بازی در پیش‌نمایش توکار باز است، آن را در تب جدا باز کن.';
  },
});
scene.add(camera);

// Barrels add their colliders before the enemy navigation grid is built.
const barrels = new BarrelSystem(scene, world.barrelSpots ?? [], world.colliders, (position, options) => triggerExplosion(position, options));
const player = new Player(camera, world.colliders, world.playerSpawn);
if (world.playerSpawnYaw) camera.rotation.set(0, world.playerSpawnYaw, 0);
// ---------- v0.9 first/third person ----------
const viewMode = new ViewModeController(earlyPrefs.cameraMode);
let playerBody = null, playerBodyCtl = null, playerBodyLoading = false;
// ?perfdebug / ?jslog (dev): corner log box and visible-mesh triangle/draw breakdown.
const debugErrors = installDevConsoleLoggers({ search: location.search, addEventListener, document });
function perfBreakdown() { return computePerfBreakdown({ scene, camera, enemyMgr, debugErrors }); }
const tppOffset = new THREE.Vector3();
const fppBodyCtl = createFppBodySampleController();
let fppArmsCtl = null;
function viewPresentationState() {
  const playerDead = player.alive === false && (activeMode === 'snd' || isTeamMode(activeMode) || activeMode === 'br');
  const bodyLoading = !!(playerBodyCtl && waitForOwnRigArms(playerBodyCtl.actor.operatorSkin, playerBodyCtl.actor.puppet));
  return resolveViewPresentation({ running, thirdPerson: viewMode.thirdPerson, fppOpticReady: viewMode.fppOpticReady, weaponScoped: weapon.scoped, unarmed: weapon.unarmed, playerDead, hasSkinArms: !!fppArmsCtl?.hasArms(), stockArmsFlag: debugFlags.has('stockarms'), bodyLoading });
}
function updateFppArms(dt) {
  if (!fppArmsCtl) {
    fppArmsCtl = createFppArmsController({
      camera, weapon, debugFlags, SkinViewArmsClass: SkinViewArms, waitForOwnRig: waitForOwnRigArms,
    });
  }
  fppArmsCtl.update(dt, {
    running,
    thirdPerson: viewMode.thirdPerson,
    playerDead: player.alive === false,
    reduceMotion: preferences.reduceMotion,
    playerBodyCtl,
    ensurePlayerBody,
    viewPresentationState,
  });
}
installMemLogProbe({ search: location.search, renderer, scene, getMenuStage: () => menuStage, getRunning: () => running, getPlayerBodyCtl: () => playerBodyCtl });
const devBodyYaw = +(new URLSearchParams(location.search).get('bodyyaw') || 0); // dev: turn the TPP body to see it in profile
function ensurePlayerBody() {
  if (playerBodyCtl || playerBodyLoading) return;
  if (enemyMgr.riggedLibrary) {
    try {
      playerBodyCtl = new PlayerBody(enemyMgr.riggedLibrary, enemyMgr.riggedGunTemplate);
      playerBodyCtl.actor.setOperatorSkin(operatorMenu.skinId, { team: 'ally', quality: graphicsTier, gear: graphicsTier !== 'low' });
      playerBody = playerBodyCtl.group; scene.add(playerBody);
    } catch (error) { console.warn('Third-person body unavailable.', error); playerBodyLoading = true; }
    return;
  }
  playerBodyLoading = true;
  Promise.resolve(enemyMgr.loadRigged()).finally(() => { playerBodyLoading = false; });
}
function setViewMode(mode) {
  viewMode.set(mode);
  preferences.cameraMode = viewMode.mode; saveSettings(preferenceStorage, preferences);
  const btn = document.getElementById('view-toggle');
  if (btn) { btn.setAttribute('aria-pressed', String(viewMode.mode === 'tpp')); btn.querySelector('b').textContent = viewMode.mode === 'tpp' ? 'سوم‌شخص' : 'اول‌شخص'; }
  if (viewMode.mode === 'tpp') ensurePlayerBody();
}
const weapon = new Weapon(camera, scene, () => [...enemyMgr.getMeshes(), ...barrels.getMeshes()], world.colliders);
worldBoot.bindWeapon(weapon);
const ballistics = new BallisticSystem(scene);
attachWeaponBallistics(weapon, ballistics);
bindWeaponGunsmithContext(weapon);
const secondaryFire = new SecondaryFireController(weapon);
function syncTouchAltFireButton() {
  const btn = document.getElementById('touch-altfire');
  if (!btn) return;
  const info = secondaryFire.modeInfo(weapon.current?.id, preferences.lang);
  btn.disabled = !info.hasSecondary;
  btn.setAttribute('aria-pressed', String(info.secondaryActive));
}
weapon.onConfigSync = () => { applyWeaponBalance(weapon); secondaryFire.syncAll(); syncTouchAltFireButton(); };
weapon.onResetModes = () => { secondaryFire.resetModes(); syncTouchAltFireButton(); };
weapon.onConfigSync();
function toggleFireMode() {
  if (!running || gameOver) return;
  const res = secondaryFire.toggle();
  if (!res.changed) return;
  soundEffects.ui('choose');
  syncTouchAltFireButton();
  updateHud();
}
weapon.viewLayer = VIEW_LAYER; weapon.viewCamera = viewCamera; weapon.viewFov = VIEWMODEL_FOV;
weapon.applyViewLayer();
shareLightsWithViewmodel(scene);
let lightShareTimer = 2;
let aimBlocked = false;
// TPP: bullets leave the eye but land on what the shoulder camera's crosshair covers.
const _tppRay = new THREE.Raycaster();
const playerAim = new PlayerAim({
  camera, viewMode, colliders: world.colliders,
  getState: () => ({ aim: weapon.aimBlend || 0, dead: !running || gameOver || player.alive === false }),
  raycastTarget: (origin, dir, range, near) => firstVisibleEnemyHit(_tppRay, weapon.getEnemyMeshes(), origin, dir, range, near),
});
weapon.beforeAimStep = dt => { tppOffset.copy(playerAim.prepare(dt)); };
weapon.muzzleOverride = (out) => {
  const flash = viewMode.thirdPerson && playerBody?.visible ? playerBodyCtl?.actor?.flash : null;
  if (!flash) return false;
  flash.updateWorldMatrix(true, false);
  // the body is drawn shifted by nothing (the camera moves, not the body)
  out.setFromMatrixPosition(flash.matrixWorld);
  return true;
};
// Opt-in local QA evidence; no telemetry unless ?aimprobe is explicitly used.
const aimProbe = debugFlags.has('aimprobe') ? [] : null;
weapon.aimResolver = (origin, dir, range) => {
  const solution = playerAim.resolve(origin, dir, range);
  if (aimProbe && aimProbe.length < 48) {
    aimProbe.push({ stamp: solution.stamp, eye: origin.toArray(), sampledEye: playerAim.eye.toArray(),
      forward: dir.toArray(), camera: solution.cameraOrigin.toArray(), target: solution.target.toArray(),
      impact: solution.impact.toArray(), blocked: solution.blocked, range,
      refreshMatchesEye: origin.distanceTo(playerAim.eye) < 1e-7 });
    void fetch('/__camera-report', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag: 'aim-game-smoke', source: 'live main aimResolver, nominal aim before recoil/spread', events: aimProbe }) }).catch(() => {});
  }
  tppOffset.copy(playerAim.offset);
  return solution.direction;
};
const enemyMgr = new EnemyManager(
  scene,
  world.enemySpawns,
  world.colliders,
  world.bounds
);
enemyMgr.graphicsTier = graphicsTier;
enemyMgr.practiceSpawn = world.playerSpawn;
const hud = new HUD();
const lanTransport = new SessionTransport({ relayUrl: loadSavedRelayUrl(preferenceStorage) });
bindRelayUrlInput(document, preferenceStorage, lanTransport);
const networkPlayers = new NetworkPlayers(scene, {
  bodyFactory: () => {
    if (!enemyMgr.riggedLibrary) { enemyMgr.loadRigged(); return null; }
    const body = new PlayerBody(enemyMgr.riggedLibrary, enemyMgr.riggedGunTemplate);
    body.actor.setOperatorSkin(getCatalog().testVisualsOnly ? 'soldier' : 'op-ranger', { team: 'ally', quality: graphicsTier, gear: graphicsTier !== 'low' });
    return body;
  },
  lodBias: () => ({ low: 1.5, medium: 1.2, high: 1 })[graphicsTier] || 1, maxY: worldMaxY,
  onShot: (actor, _s, to) => { soundEffects.enemyShot(actor.group.position, camera.position, camera, { colliders: world.colliders, indoor: currentIndoor }); enemyMgr.spawnTracer(actor.group.position, to, true, 0xffd27a); if (lanRole === 'host') enemyMgr.hearAt(actor.group.position, 'shot'); },
  onDeath: (actor) => { soundEffects.bodyfall(actor.group.position, camera.position, camera); combatFeed.teammateDown?.(actor.name); },
});
const soundEffects = new SoundEffects();
// v0.8 audio: the first gesture on the menu unlocks audio and starts the menu track;
// every menu button gets a short UI click (licensed Hazmob pack, CC0/synth fallback).
let audioPrimed = false;
function primeMenuAudio() {
  if (audioPrimed) return; audioPrimed = true;
  void soundEffects.unlock().then(() => {
    if (!running && startScreen.style.display !== 'none' && preferences.music) soundEffects.music('menu');
  }).catch(() => {});
}
addEventListener('pointerdown', primeMenuAudio, { once: true, capture: true });
addEventListener('keydown', primeMenuAudio, { once: true, capture: true });
document.addEventListener('click', (e) => {
  if (running) return;
  const b = e.target.closest?.('button, .map-card, [role="tab"]');
  if (!b || b.disabled) return;
  soundEffects.ui(b.classList.contains('menu-tab') || b.getAttribute('role') === 'tab' ? 'tab' : 'click');
}, true);
const zombieAudio = new ZombieAudio((position) => soundEffects.zombie(position, camera.position, camera));
const shotEffects = new ShotEffects(scene);
world.registerDisposable?.(() => shotEffects.dispose?.());
world.registerDisposable?.(() => soundEffects.disposeSynth?.());
const killFx = new KillFx(scene); // v1.2 skin kill effects
let skinStage = 1, fxClock = 0;
const enemyVisualCuller = new EnemyVisualCuller();
// v1.8.14: real blast VFX (embers + smoke plume + sparks + dust ring). The particle count follows the
// graphics tier, and the point-sprite scale follows the real drawing buffer so it looks the same on any screen.
const explosionFx = new ExplosionEffects(scene, {
  tier: graphicsTier,
  viewport: () => ({ height: renderer.domElement.height, fov: camera.fov }),
});
const grenades = new GrenadeSystem(scene, world.colliders, world.bounds, (position, options) => triggerExplosion(position, options));
const shells = new ShellCasings(scene);
const stamina = createStamina();
const radar = new Radar(document.getElementById('radar'), world.colliders, world.bounds);
let sprintToggle = false;
const sprintCtl = createSprintControl(); // v1.1.1 touch sprint lock
let moveStickMag = 0;
let sprintHeld = false;
let cameraShake = 0;
const cameraFeel = new CameraFeel();
const stepSmoothing = new StepSmoothing();
const muzzleLights = new MuzzleLightPool(scene, { capacity: 3, viewLayer: VIEW_LAYER });
const droppedWeapons = new DroppedWeaponPool(scene, {
  capacity: 6,
  onBounce: (pos) => {
    const d = Math.hypot(pos.x - camera.position.x, pos.z - camera.position.z);
    if (d < 22) soundEffects.tone?.(210, 0.045, 'triangle', Math.max(0.008, 0.028 * (1 - d / 22)), 95);
  },
});
const damageFlinch = new DamageFlinchController();
const wallPullback = new WallPullbackController();
const weaponMotion = new WeaponMotionLayer();
const killcamRing = new KillcamRingBuffer();
const killcamReplay = new KillcamReplayController({ document });
let lastDamageSource = null;
const haptics = createHapticsController({ isTouch: () => isTouchDevice, isEnabled: () => preferences.haptics !== false });
const reloadAudioSync = createReloadAudioSync({ resolveReloadPhase, soundEffects, onStage: stage => { haptics.reloadStage(stage); if (stage === 'mag-out') callouts.trigger('reload'); } });
const _muzzlePos = new THREE.Vector3();
const _muzzleDir = new THREE.Vector3();
// v1.9.4: cached DOM handles — these were looked up inside the per-frame / per-substep path
const touchSprintBtn = document.getElementById('touch-sprint');
const scopeOverlay = document.getElementById('scope-overlay');
const opticReticle = document.getElementById('optic-reticle');
const scopeBreath = document.getElementById('scope-breath');
let touchHoldBreath = false;
let crouchToggle = false;
let stepDistance = 0;
let lookPointerId = null;
let previousLookPoint = null;
let movePointerId = null;
const heldButtonResets = [];
const startScreen = document.getElementById('start-screen');
const pauseScreen = document.getElementById('pause-screen');
const overScreen = document.getElementById('game-over');
const finalScore = document.getElementById('final-score');
const finalLabel = document.getElementById('final-label');
const finalWaveRow = document.getElementById('final-wave-row');
const finalWave = document.getElementById('final-wave');
const pauseCopy = document.getElementById('pause-copy');
const movePad = document.getElementById('move-pad');
const moveKnob = document.getElementById('move-knob');
const lanScreen = document.getElementById('lan-screen');
const lanStatus = document.getElementById('lan-status');
const lanHostSetup = document.getElementById('lan-host-setup');
const lanJoinSetup = document.getElementById('lan-join-setup');
const lanAddressValue = document.getElementById('lan-address-value');
const lanHostInput = document.getElementById('lan-host-input');
const lanPlayerList = document.getElementById('lan-player-list');
const lanStartMatchButton = document.getElementById('lan-start-match-btn');
const input = { forward: false, back: false, left: false, right: false, jump: false, moveX: 0, moveY: 0, aim: 0, sprint: false };
const keyMap = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right', Space: 'jump', ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right' };
let inputBinding = null;
const invalidateMovePadRect = () => inputBinding?.invalidateMovePadRect?.();
const syncGyroListener = () => inputBinding?.syncGyroListener?.();
const aimSensitivityScale = () => inputBinding?.aimSensitivityScale?.() ?? 1;
const assistLos = (eye, p) => inputBinding?.assistLos?.(eye, p) ?? true;
const clearInput = () => inputBinding?.clearInput();
const pauseGame = () => inputBinding?.pauseGame();
const resumeFromPause = () => inputBinding?.resumeFromPause();
const resetMobileAim = () => inputBinding?.resetMobileAim();
const updateMobileAim = (dt, frozen) => inputBinding?.updateMobileAim(dt, frozen);
const syncTouchAimButton = () => inputBinding?.syncTouchAimButton();
const rotateView = (y, p) => inputBinding?.rotateView(y, p);
const startVote = () => inputBinding?.startVote();
const stopVote = () => inputBinding?.stopVote();
const onTap = (el, fn) => el?.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); fn(event); });
const shakeOffset = new THREE.Vector3();
// v1.9.5: one scratch velocity instead of a fresh Vector3 every frame.
const visualVelocity = new THREE.Vector3();
const renderEye = new THREE.Vector3(), renderSafetyOffset = new THREE.Vector3(), renderSafeEnd = new THREE.Vector3();
grenades.onBounce = (position) => soundEffects.grenadeBounce(position, camera.position);
shells.onBounce = (position) => soundEffects.shellTink(position, camera.position, weapon.current?.id);
const remotePlayerStates = new Map();
const lanPeers = new Map();
let activeMode = 'training';
// v1.2 modes: training | zombie | gungame (LAN still offers training/zombie only); v1.3 adds snd (maps with bomb sites)
const normalizeMode = (mode) => (mode === 'zombie' || mode === 'gungame' || mode === 'ffa' || mode === 'br' || isTeamMode(mode) || (mode === 'snd' && world.sites) ? mode : 'training');
const snd = world.sites ? new SearchDestroyState(world.sites) : null;
let sndHold = false, sndBeep = 0, sndActionOn = false;
const sndFrozenInput = { forward: false, back: false, left: false, right: false, jump: false, moveX: 0, moveY: 0, aim: 0, sprint: false, crouch: false };
const gunGame = new GunGameState(GUN_LADDER);
let ggRespawn = 0;
// v1.4 TDM / Domination (4 v 4 with allied bots, respawns)
let teamState = null, teamLayout = null, teamRespawn = 0, teamFlagsFx = null;
let ffaState = null, ffaLayout = null, ffaRespawn = 0;
const brRuntime = new BrRuntime();
let lanRole = null;
let localLanId = 'host';
let localPlayerName = 'میزبان';
let localSpawnSlot = 0;
let lanMatchStarted = false;
let lanSendTimer = 0;
let selectedLanMode = 'zombie';
let localShotCount = 0;
const numberFa = new Intl.NumberFormat('fa-IR', { useGrouping: false, maximumFractionDigits: 0 });

// v1.4 killstreaks + skill card (chosen in the Loadout page)
let streakPrefs = loadStreakPrefs(preferenceStorage);
const streakTracker = new StreakTracker(streakPrefs.streaks);
let uavUntil = -1, strikeQueue = [];
// v1.4 daily challenges (coins at once, XP with the match result) + weapon XP summary
let matchWeaponKills = {};
let currentMatchId = null, retryMatchReward = null;
// v1.3 player card (name, avatar, frame, level/XP, career stats)
const playerCard = new PlayerCardUI({ storage: preferenceStorage, chip: document.getElementById('player-chip'), dialog: document.getElementById('player-card') });

// v0.3 main menu: tabs + loadout (weapon model & skin) + 3D operator stage.
let menuStage = null;
try { menuStage = new MenuStage(renderer, document.getElementById('start-screen'), { tier: graphicsTier }); }
catch (error) { console.warn('Menu stage disabled.', error); }
// Operator visuals are optional; during direct match launches defer lobby setup until returning to menu.
if (loadingMatch) {
  loadingReadiness.complete('menu');
  bootDiagnostics.mark('menu-deferred');
} else {
  bootDiagnostics.mark('menu-loading');
  Promise.resolve(menuStage?.load()).then(() => { loadingReadiness.complete('menu'); bootDiagnostics.mark('menu-ready'); }, error => {
    loadingReadiness.fail('menu', error, { fallbackReady: true });
    bootDiagnostics.failure('menu-fallback', error, { fallbackReady: true });
  });
}
if (debugFlags.has('resetwallet')) { try { preferenceStorage?.removeItem('rof-wallet-v1'); } catch { /* optional */ } }
// v1.8 data-driven characters + crate rules (public/assets/…). ?review = the owner's preview of
// models that are delivered but not yet approved (never saved, never shown otherwise).
bootDiagnostics.mark('catalog-loading');
await Promise.all([
  loadCatalog(assetUrl(CATALOG_URL), { review: debugFlags.has('review') }),
  loadProgression(assetUrl(PROGRESSION_URL)),
]);
bootDiagnostics.mark('catalog-ready');
// Recover before constructing any day-rolling UI model or hydrating the wallet.
const dailyJournal = new DailyJournal(preferenceStorage);
const bootDailyRecovery = dailyJournal.recover();
// This test build deliberately renders real soldier bots even on low settings.
if (getCatalog().testVisualsOnly) {
  const lightweight = document.getElementById('lightweight-bots');
  if (lightweight) { lightweight.checked = false; lightweight.closest('label').style.display = 'none'; }
}
const wallet = new Wallet(preferenceStorage);
const daily = new DailyChallenges({ getItem: key => preferenceStorage.getItem(key), setItem() {} });
const gunsmithStore = new GunsmithStore(preferenceStorage); // v1.2 attachments + weapon levels
weapon.setBuilds(gunsmithStore.builds);
const lobbyBinding = createLobbyMenuBinding({
  document, startScreen, pauseScreen, preferenceStorage, debugFlags, wallet, gunsmithStore,
  weapon, soundEffects, playerCard, preferences, numberFa,
  getMenuStage: () => menuStage, getPlayerBodyCtl: () => playerBodyCtl, getGraphicsTier: () => graphicsTier,
  invalidateMovePadRect, applyLayout, setTouchScale, HudLayouts, HudEditor, MainMenu, CrateMenu,
  OperatorMenu, PostMatchScreen, lobbySquad, levelFromXp, getItem, getOperatorSkin, getProgression,
  armTint, itemSwatch, SKIN_SWATCH, assetUrl, isTouchDevice,
});
const { mainMenu, crateMenu, operatorMenu, postMatch, lobbyMembers } = lobbyBinding;
const applyHudLayout = () => lobbyBinding.applyHudLayout();
const perfStats = document.getElementById('perf-stats');
const performanceMeter = new PerformanceMeter();
// v1.9: a rolling frame-time history, so a player can send real numbers instead of "it is laggy"
const perfReport = new PerfReport();
const perfTelemetry = createPerfTelemetry({
  perfStats,
  perfReport,
  getContext: () => buildPerfContext({
    modeName: (() => { try { return MODE_CARDS.find((m) => m.id === activeMode)?.fa || activeMode; } catch { return ''; } })(),
    aliveBots: (() => { try { return enemyMgr.enemies.filter((e) => e.alive).length; } catch { return null; } })(),
    tier: (() => { try { return graphicsTier; } catch { return ''; } })(),
    renderer,
    gpu,
  }),
});
perfStats?.addEventListener('click', () => perfTelemetry.onCopyClick(async (text) => { await navigator.clipboard?.writeText(text); }));
const optimizeButton = document.getElementById('optimize-btn'), optimizeNote = document.getElementById('optimize-note');
const prefsController = createPreferencesController({
  document, preferences, storage: preferenceStorage, saveSettings, PALETTES,
  applyAccessibility, bindAccessibilityControls, bindMutatorControls, numberFa,
  weapon, camera, worldVerticalFov, getRadar: () => radar, syncGyroListener,
  getGraphicsTier: () => graphicsTier, applyHudLayout, onWeatherChange: (p) => { ambience?.setVolume?.(p.ambienceVolume); world.stormWeather?.setAccessibility?.(p); },
});
const { applyFov, applyPalette, displayPreferences } = prefsController;
const { lookSlider, reduceMotion, showStats, showRadar, graphicsSelect, fpsCapSelect, dynamicResToggle, touchScaleSlider } = prefsController.elements;
touchScaleSlider?.addEventListener('input', () => prefsController.onTouchScaleInput(touchScaleSlider.value));
/**
 * v1.9: one button for a player who does not want to know what "dynamic resolution" means. It picks
 * the safe side of every performance setting at once and says what it did, in plain words.
 */
optimizeButton?.addEventListener('click', () => {
  const detected = graphicsTier;
  preferences.graphics = detected === 'high' ? 'medium' : 'low';
  preferences.fpsCap = 60;
  preferences.dynamicResolution = true;
  preferences.reduceMotion = true;
  preferences.showStats = true;
  saveSettings(preferenceStorage, preferences);
  applyGraphicsTier();
  displayPreferences();
  const frames = preferences.graphics === 'low' ? 'کم' : 'متوسط';
  if (optimizeNote) {
    optimizeNote.hidden = false;
    optimizeNote.classList.remove('warn');
    optimizeNote.textContent = `انجام شد: کیفیت گرافیک «${frames}»، وضوح پویا روشن، کاهش حرکت روشن، نمایش FPS روشن. اگر باز کند بود، FPS را از همین صفحه بخوان و برایم بفرست.`;
  }
  soundEffects.ui('choose');
});
displayPreferences();
applyFov(); applyPalette();
let settingsBinding = null;
const applyGraphicsTier = () => settingsBinding?.applyGraphicsTier();
const dailyEvent = (ev, amount = 1) => settingsBinding?.dailyEvent(ev, amount);
const recoverDailyProgress = () => settingsBinding?.recoverDailyProgress() ?? false;
const drawDaily = () => settingsBinding?.drawDaily();
const updateZoneLabel = (dt) => settingsBinding?.updateZoneLabel(dt, { camera, currentMapId, resolveAcousticZone });
if (debugFlags.has('firemode')) { const v = debugFlags.get('firemode') === 'manual' ? 'manual' : 'auto'; devOverrides.fireMode = { dev: v, stored: preferences.fireMode }; preferences.fireMode = v; } // dev: ?firemode=auto (not saved)
if (debugFlags.has('lang')) { const v = debugFlags.get('lang') === 'en' ? 'en' : 'fa'; devOverrides.lang = { dev: v, stored: preferences.lang }; preferences.lang = v; } // dev: ?lang=en (not saved)
if (debugFlags.has('colorblind')) { const v = debugFlags.get('colorblind') || 'deutan'; devOverrides.colorblind = { dev: v, stored: preferences.colorblind }; preferences.colorblind = v; applyPalette(); }
translatePage(document, preferences.lang);
if (bootRecovery.recovered) showError(bootRecoveryMessage(bootRecovery, preferences.lang));
if (preferences.lang === 'en') { const l = document.getElementById('map-current-label'); if (l) l.textContent = '— ' + (MAPS.find(m => m.id === currentMapId)?.en || ''); }
applyHighGraphics(tierPreset().hdri);

function updateHud() {
  hud.update(player, weapon, buildHudUpdateState({
    activeMode, enemyMgr, lanRole, lanTransport, gunGame, GUN_LADDER,
    snd, sndHudStats, teamState, isTeamMode, teamHudStats, ffaState,
    brRuntime, zombieSession, lanPeers, remotePlayerStates, secondaryFire, weapon, preferences,
  }));
  hud.updateTactical({ grenades: grenades.count, stamina: stamina.value, staminaLocked: stamina.locked, sprinting: stamina.sprinting });
}

// ---------- Explosions (grenades + barrels) ----------
// Original implementation; the sample APK only contributed the system list.
let guestActionSeq = 0;
function sendGuestAction(type, direction, slot) {
  if (lanRole !== 'client' || !lanMatchStarted || !running || !player.alive) return;
  // Refresh the host-validated pose before the intent on the ordered transport.
  // A rapid turn or weapon swap can otherwise precede the next 10 Hz snapshot.
  void lanTransport.send({type:'player',state:getLocalPlayerState()}).catch(() => {});
  const model = weapon.loadout?.[slot]?.model;
  const build = model ? weapon.builds?.[model] : undefined;
  const secondary = !!slot && secondaryFire.isSecondary(slot);
  void lanTransport.send({type, seq: ++guestActionSeq, aim: direction.toArray(), slot, model, build, secondary}).catch(() => {});
}
weapon.onFireIntent = (slot, dir) => sendGuestAction('fire', dir, slot);

function triggerExplosion(position, { radius = 6, maxDamage = 120, source = 'grenade', barrel = null, owner = null, selfDamage = true } = {}) {
  enemyMgr.hearAt(position, 'explosion');   // v1.8: an explosion is heard from much farther away
  explosionFx.spawn(position, radius);
  soundEffects.explosion(position, camera.position, { colliders: world.colliders });
  const playerDistance = camera.position.distanceTo(position);
  cameraShake = Math.max(cameraShake, Math.max(0, 1 - playerDistance / (radius * 3.2)));
  const candidates = [];
  for (const enemy of enemyMgr.enemies) {
    if (!enemy.alive || !blastCanHit(owner, enemy)) continue;
    const p = enemy.group.position;
    candidates.push({ kind: 'enemy', enemy, alive: true, position: { x: p.x, y: p.y + 1, z: p.z } });
  }
  for (const other of barrels.barrels) {
    if (other === barrel || !other.alive || other.fuse >= 0) continue;
    candidates.push({ kind: 'barrel', barrel: other, alive: true, position: other.position });
  }
  if (player.alive && selfDamage && (!owner || blastCanHit(owner, null))) candidates.push({ kind: 'player', alive: true, position: { x: camera.position.x, y: camera.position.y - player.eyeNow() + 1.2, z: camera.position.z } });
  const hits = collectExplosionHits(position, radius, maxDamage, candidates, world.colliders);
  let hitEnemy = false, killed = false;
  for (const { candidate, amount } of hits) {
    if (candidate.kind === 'enemy') {
      const previous = remoteDamage;
      if (owner?.remote) remoteDamage = true;
      try { candidate.enemy.takeDamage(amount, { explosion: true, by: owner, from: position }); }
      finally { remoteDamage = previous; }
      hitEnemy = true;
      killed ||= candidate.enemy.alive === false;
    } else if (candidate.kind === 'barrel') {
      barrels.blastDamage(candidate.barrel, amount, owner);
    } else if (candidate.kind === 'player') {
      // Self-damage is reduced so a close grenade hurts without being an instant loss.
      enemyMgr.lastAttacker = owner;
      player.damage(Math.min(45, amount * 0.5), position);
    }
  }
  if (hitEnemy && !owner) { hud.showHit({ killed }); soundEffects.hit(); }
  haptics.explosion(playerDistance, radius);
  updateHud();
  return hits;
}

function throwGrenade() {
  if (!canPlayerAttack()) return;
  if (!grenades.throwFrom(camera, player.vel)) {
    if (grenades.count <= 0) soundEffects.emptyGrenade();
    return;
  }
  if (lanRole === 'client') sendGuestAction('throw', camera.getWorldDirection(_muzzleDir));
  soundEffects.grenadeThrow();
  if (typeof playerBodyCtl !== 'undefined') playerBodyCtl?.throwGrenade?.();
  if (typeof callouts !== 'undefined') callouts.trigger('grenade');
  updateHud();
}

weapon.onHit = (info) => {
  if (info.killed && pendingKills.length) {
    for (const enemy of pendingKills) creditKill(enemy, { headshot: info.headshot });
    pendingKills = [];
  }
  const armorHit = enemyMgr.consumePlayerArmorHit?.();
  hud.showHit({ ...info, armor: !!armorHit?.armor, armorBroken: !!armorHit?.broken });
  soundEffects.hit(info.headshot, info.killed);
  if (armorHit?.armor) soundEffects.armorCrack(armorHit.broken);
  if (armorHit?.broken) callouts.trigger('armorBreak');
  haptics.hit({ headshot: info.headshot, killed: info.killed });
  if (running) matchStats.hit(!!info.headshot, info.damage || 0);
};
weapon.onShot = (id) => {
  player.breakShield(); // v1.9.4: shooting forfeits spawn protection
  phase2?.onPlayerShot?.();
  secondaryFire.onShot(id);
  soundEffects.shot(id, weapon.loadout?.[id]?.model, !!weapon.current?.quiet);
  haptics.shot(id, { suppressed: !!weapon.current?.quiet });
  if (!weapon.current?.noFlash) {
    weapon.muzzleWorld(_muzzlePos);
    camera.getWorldDirection(_muzzleDir);
    muzzleLights.flash(_muzzlePos, { color: weapon.skinFx?.tracerColor ?? 0xffc872, intensity: id === 'shotgun' ? 7 : id === 'sniper' ? 7.5 : 5.2, quiet: !!weapon.current?.quiet });
    shotEffects.muzzleSmoke?.(_muzzlePos, _muzzleDir, { quiet: !!weapon.current?.quiet });
  }
  if (weapon.maxAmmo >= 6 && weapon.ammo > 0 && weapon.ammo <= 3) { soundEffects.lowAmmoTick(weapon.ammo); if (weapon.ammo === 2) callouts.trigger('lowAmmo'); }
  // v1.8: the bots hear the player's gunfire from where it came from (suppressed carries less)
  enemyMgr.hearAt(camera.position, 'shot', { suppressed: !!weapon.current?.quiet });
  playerBodyCtl?.shot();
  localShotCount++;
  if (running) matchStats.shot();
  cameraFeel.addTrauma((RECOIL_PROFILES[weapon.current?.profile || id] || RECOIL_PROFILES.rifle).trauma * (1 - .5 * weapon.aimBlend));
  // bolt-action: the case comes out when the bolt is pulled (~35% of the cycle)
  if (weapon.current?.bolt) {
    const delay = (weapon.current.fireRate || 1.3) * .36 * 1000;
    setTimeout(() => { if (running && !gameOver && weapon.current?.id === id) shells.eject(camera, id, player.vel); }, delay);
  } else shells.eject(camera, id, player.vel);
};
// v1.4 per-material impacts: sparks on metal, splinters on wood, dust on stone/dirt, splashes on water
weapon.onImpact = (point, normal, box) => {
  const mat = box ? materialForBox(box, currentMapId) : materialForGround(currentMapId, point.x, point.z);
  const fx = shotEffects.impact(point, normal, mat);
  soundEffects.impact(point, camera.position, camera, false, fx.sound, { colliders: world.colliders });
};
// Audio remains driven by reloadAudioSync; only notify the authoritative host here.
weapon.onReload = slot => {
  if (lanRole === 'client') sendGuestAction('reload', camera.getWorldDirection(_muzzleDir), slot);
};
// v1.1.2 template handling sounds: draw/ready on switch, sights up/down on ADS.
weapon.onSwitch = (id) => { secondaryFire.cancelBurst(); syncTouchAltFireButton(); if (running) soundEffects.ready(id, weapon.loadout?.[id]?.model); };
let lastAimHeld = false, staminaWasLocked = false;
// v1.1.2: footstep / landing surface from the map and what the player stands on.
const groundSurface = () => surfaceAt(currentMapId, camera.position.x, camera.position.z) || surfaceFor(currentMapId, camera.position.y - player.eyeHeight);
weapon.onDryFire = () => soundEffects.dryFire();
player.onJump = () => soundEffects.jump();
// v1.1.1 slide + "sprint stands you up" (CODM feel).
function standUp() {
  if (!crouchToggle) return;
  crouchToggle = false; input.crouch = false;
  document.getElementById('touch-crouch')?.setAttribute('aria-pressed', 'false');
}
player.onSlide = () => { soundEffects.playerSlide(groundSurface()); cameraFeel.land?.(5); };
player.onSlideEnd = () => { if (sprintHeld || sprintToggle) standUp(); };
// v1.6.2 mantle: cloth rustle on the grab, a light landing on top; a crouch toggle is cleared (you climb up standing)
player.onMantle = () => { soundEffects.climb(); cameraFeel.land?.(4); standUp(); };
player.onMantleEnd = () => { soundEffects.land(5, groundSurface()); weapon.land?.(5); };
let prevWantRun = false;
// v1.8.13: bot footsteps. Walking and sprinting bots can be located by ear, and a bot behind a
// wall sounds duller (lowpass) instead of just quieter, which is what tells you it is indoors.
enemyMgr.onBotStep = (enemy, sprint) => soundEffects.botStep(enemy.group.position, camera.position, camera, {
  colliders: world.colliders, sprint, zombie: enemy.kind === 'zombie',
});
// v1.8.16: an enemy sliding — positional, because that scrape is how you hear a flank coming.
enemyMgr.onBotSlide = (bot) => {
  soundEffects.botSlide(bot.group.position, camera.position, camera, { colliders: world.colliders });
};
// Enemy gunfire is audible (it used to be silent) and near misses crack past.
enemyMgr.onBotShot = (from, target, hit, targetPlayer) => {
  soundEffects.enemyShot(from, camera.position, camera, { colliders: world.colliders, indoor: currentIndoor });
  muzzleLights.flash(from, { intensity: 4.5, distance: 10, duration: 0.05 });
  // The firing director already emitted one hearing event with shooter and suppressor metadata.
  if (!hit && targetPlayer === player) soundEffects.whiz(from, camera.position, camera, { colliders: world.colliders });
};
// v1.8.15: a bot pulls the pin on you. The sound is positional and the banner only fires when the
// grenade is actually coming your way, so the warning itself is useful information.
enemyMgr.onBotGrenadeWindup = (bot) => {
  soundEffects.botGrenade(bot.group.position, camera.position, camera, { colliders: world.colliders });
  const aim = bot.grenadeTarget;
  if (!aim) return;
  const d = Math.hypot(aim.x - camera.position.x, aim.z - camera.position.z);
  if (d < 9) combatFeed.showBanner('نارنجک دشمن!', 'از سنگر بزن بیرون', 'wave');
};
// The lob itself: the trajectory was solved by the bot brain, this just makes the metal real.
enemyMgr.onBotGrenade = (bot, plan) => {
  if (!plan) return;
  bot?.animatedZombie?.throwGrenade?.();
  grenades.throwAt(plan.from, plan.vel, { fuse: plan.fuse, owner: bot });
};
enemyMgr.onBotDropWeapon = (bot, pose) => {
  if (!pose) return;
  droppedWeapons.spawn({ ...pose, shooterPos: bot?.lastHit?.from || null });
};
// ---------- Combat feedback (kill feed, points, streaks, wave banners) ----------
const scoreKeeper = new ScoreKeeper();
const matchStats = new MatchStats(); // v1.6 full results: K/D per player, accuracy, headshot %
const combatFeed = new CombatFeedView(document);
const callouts = new CalloutController({ soundEffects, combatFeed, getLang: () => preferences.lang, isEnabled: () => preferences.announcer !== false });
let pendingKills = [];
// EnemyManager netId is stable across respawns and LAN snapshots; labels are not IDs.
const statsActor = e => e?.sndName ? { id: `bot:${e.netId}`, name: e.sndName, team: e.team } : null;
let remoteDamage = false; // LAN teammate damage: not our kill
function creditKill(enemy, { headshot = false, explosion = false, melee = false } = {}) {
  const victim = enemy.kind === 'bot' ? 'bot' : (enemy.role || 'walker');
  const result = scoreKeeper.kill({ time: enemyMgr.elapsed || 0, victim, headshot, explosion });
  matchStats.playerKill(statsActor(enemy), { points: result.points, headshot });
  phase2?.recordKillEvent?.({ enemy, headshot, explosion, melee, points: result.points });
  combatFeed.kill(result, weapon.name, { headshot, explosion });
  if (usesStreaks(activeMode) && !lanRole) streakEarned(streakTracker.onKill(scoreKeeper.streak));
  dailyEvent('kill'); if (headshot) dailyEvent('headshot'); if (enemy.kind === 'zombie') { dailyEvent('zombie'); zombieSession.onZombieKill(enemy, { headshot }); }
  dailyEvent('chain', scoreKeeper.streak);
  { const m = weapon.loadout?.[weapon.current?.id]?.model; if (m && !explosion) matchWeaponKills[m] = (matchWeaponKills[m] || 0) + 1; }
  combatFeed.setScore(scoreKeeper.score);
  const line = preferences.announcer ? announcerLine({ chain: scoreKeeper.chain, headshot, firstBlood: scoreKeeper.kills === 1 }) : null;
  if (!(line && soundEffects.announce(line, { force: scoreKeeper.chain >= 3 })) && (result.streakName || (result.chainName && result.chainName !== 'دوبل کیل'))) soundEffects.tone(520, 0.22, 'sawtooth', 0.05, 1040);
  if (!line && !explosion) callouts.trigger(scoreKeeper.chain >= 2 ? 'multiKill' : (headshot ? 'headshot' : 'enemyDown'));
  if (activeMode === 'gungame') gunGameKill();
  else if (!explosion) {
    // v1.2 Gunsmith: weapon XP — kills with a model unlock its attachments
    const model = weapon.loadout?.[weapon.current?.id]?.model;
    const up = model ? gunsmithStore.addKill(model) : 0;
    if (up) setTimeout(() => combatFeed.showBanner(`سطح سلاح ${numberFa.format(up)}`, `${weapon.name} · قطعهٔ تازه در گان‌اسمیت باز شد`, 'clear'), 900);
  }
}

// ---------- v1.2 Gun Game ----------
function ggTierName(tier) { return getModelSpec(tier.slot, tier.model)?.name || tier.model; }
function ggEquip() {
  const tier = gunGame.tier;
  weapon.setGunGameTier(tierLoadout(mainMenu.loadout, tier), tier.slot); weapon.onConfigSync?.();
  syncTouchAimButton();
  updateHud();
}
// ---------- v1.3 zone name under the radar + settings binding ----------
const radarEl = document.getElementById('radar');
radarEl?.addEventListener('click', (e) => { if (activeMode === 'br' && running && !gameOver) { e.preventDefault(); e.stopPropagation(); brRuntime.toggleMap({ requestLock: () => !isTouchDevice && requestGamePointerLock() }); } });
ambience = new Ambience(soundEffects); // v1.4 per-map ambient audio
ambience.setVolume(preferences.ambienceVolume); ambience.setWeatherMood(world.mood?.getMood?.() || 'calm');
let ambiencePaused = false, matchAudioEpoch = 0;
function scheduleMatchEffect(callback, delay) {
  const epoch = matchAudioEpoch;
  return setTimeout(() => { if (epoch === matchAudioEpoch && !gameOver) callback(); }, delay);
}
let currentIndoor = 0; // v1.8.17: how enclosed the player is right now
settingsBinding = createSettingsBinding({
  THREE, document, renderer, scene, world, skyDome, enemyMgr, explosionFx, selectiveGlow, shaderWarmup,
  dynamicRes, frameLimiter, performanceMeter, perfStats, soundEffects, ambience,
  preferences, preferenceStorage, saveSettings, applyAccessibility, applyHighGraphics,
  applyPixelRatio, resolveTier, gpu, isTouchDevice,
  getGraphicsTier: () => graphicsTier, setGraphicsTier: (t) => { graphicsTier = t; },
  tierPreset, getMenuStage: () => menuStage, displayPreferences,
  elements: { lookSlider, reduceMotion, showStats, showRadar, graphicsSelect, fpsCapSelect, dynamicResToggle },
  dailyJournal, bootDailyRecovery, daily, wallet, Wallet, crateMenu, combatFeed, numberFa, renderDaily,
  startScreen, getRunning: () => running, pauseGame: () => pauseGame(),
  onAcousticIndoor: {
    setSkyTier,
    onIndoor: (v, ac) => { currentIndoor = v; soundEffects.setIndoor(v); soundEffects.setAcousticProfile(ac); },
  },
});
const weaponXpSummary = () => weaponXpSummaryText(matchWeaponKills, gunsmithStore, numberFa);

// ---------- Mode controllers (Gun Game / Team / FFA / S&D / Streaks) ----------
function ensureTeamLayout() {
  if (teamLayout) return teamLayout;
  const nav = enemyMgr.navigation, half = world.bounds;
  const spawns = teamSpawns(world, nav);
  teamLayout = { ...spawns, flags: pickFlagSpots(nav, half, world.flagSpots), hills: pickHillSpots(nav, half, spawns) };
  return teamLayout;
}
function teamPlacePlayer(spot = null) {
  const p = spot || teamLayout.ally[0];
  const yaw = spot ? openYaw(p, world.colliders) : (world.playerSpawnYaw ?? openYaw(p, world.colliders));
  player.reset(new THREE.Vector3(p.x, world.playerSpawn.y, p.z), yaw);
  player.health = player.maxHealth;
  armPlayerShield();
  document.body.classList.remove('gg-dead');
}
function ffaPlacePlayer(spot = null) {
  const p = spot || modeCtl.ensureFfaLayout().spawns[0] || { x: 0, z: 0 };
  const yaw = !spot && world.playerSpawnYaw != null ? world.playerSpawnYaw : openYaw(p, world.colliders);
  player.reset(new THREE.Vector3(p.x, world.playerSpawn.y, p.z), yaw);
  player.health = player.maxHealth;
  armPlayerShield();
  document.body.classList.remove('gg-dead');
}
function sndPlacePlayer() {
  const side = snd.playerSide;
  const p = (side === 'att' ? world.attackerSpawns : world.defenderSpawns)[0];
  const yaw = side === 'att' ? (world.playerSpawnYaw ?? 0) : (world.id === 'outpost' ? openYaw(p, world.colliders) : Math.PI);
  player.reset(new THREE.Vector3(p.x, world.playerSpawn.y, p.z), yaw);
  player.health = player.maxHealth;
  armPlayerShield();
  weapon.setLoadout(mainMenu.loadout, { deferViewBuild: true }); weapon.onConfigSync?.();
  weapon.reset(); weapon.setTrigger(false);
  grenades.reset();
  bootDiagnostics.mark('reset-hud');
  resetPickups(world.pickups, { enabled: false });
  document.body.classList.remove('gg-dead');
  sndHold = false;
}
function sndBombExploded() {
  const p = snd.bomb.pos; if (!p) return;
  const pos = new THREE.Vector3(p.x, .4, p.z);
  explosionFx.spawn(pos, 9);
  soundEffects.explosion(pos, camera.position, { colliders: world.colliders });
  const d = camera.position.distanceTo(pos);
  cameraShake = Math.max(cameraShake, Math.max(0, 1 - d / 30));
  if (player.alive && d < 9) player.damage(400, pos);
  for (const b of enemyMgr.enemies) if (b.alive && Math.hypot(b.group.position.x - p.x, b.group.position.z - p.z) < 9) { b.lastHit = { by: { sndName: 'بمب', team: snd.teamOf('att') } }; b.health = 0; b.die(); }
  if (enemyMgr.snd?.bombMesh) enemyMgr.snd.bombMesh.visible = false;
}
function updateStrikes() {
  if (!strikeQueue.length) return;
  const now = enemyMgr.elapsed;
  for (let i = strikeQueue.length - 1; i >= 0; i--) {
    const q = strikeQueue[i]; if (q.at > now) continue;
    strikeQueue.splice(i, 1);
    const x = q.follow ? q.follow.group.position.x + q.ox : q.x, z = q.follow ? q.follow.group.position.z + q.oz : q.z;
    triggerExplosion(new THREE.Vector3(x, .3, z), { radius: 5.5, maxDamage: 200, source: 'airstrike', selfDamage: false });
  }
}
function updateTeam(dt) {
  const dir = enemyMgr.team; if (!dir || !teamState) return;
  if (teamRespawn > 0) { teamRespawn -= dt; if (teamRespawn <= 0) { teamRespawn = 0; teamRespawnPlayer(); } }
  const events = teamState.update(dt, teamState.mode === 'dom' || teamState.mode === 'hp' ? dir.presence(player) : {});
  for (const ev of events) {
    if (ev.type === 'live') { combatFeed.showBanner('برو!', TEAM_LABEL[teamState.mode], 'clear'); soundEffects.matchStart(); }
    else if (ev.type === 'captured') {
      const ours = ev.team === 'ally';
      const mine = ours && player.alive !== false && teamState.flagAt(camera.position.x, camera.position.z, playerFeetPosition(player).y)?.name === ev.flag;
      combatFeed.showBanner(ours ? `پرچم ${ev.flag} گرفته شد` : `پرچم ${ev.flag} از دست رفت`, ours ? 'ادامه بده!' : 'پسش بگیر', ours ? 'clear' : 'wave');
      if (mine) { scoreKeeper.score += 100; combatFeed.setScore(scoreKeeper.score); dailyEvent('flag'); }
      soundEffects.tone(ours ? 760 : 300, .18, 'triangle', .06, ours ? 1140 : 220);
    } else if (ev.type === 'neutral' && ev.team === 'ally') soundEffects.tone(560, .1, 'triangle', .04, 700);
    else if (ev.type === 'hill-held') {
      const ours = ev.team === 'ally';
      if (ours && player.alive !== false && teamState.flagAt(camera.position.x, camera.position.z, playerFeetPosition(player).y)) { scoreKeeper.score += 50; combatFeed.setScore(scoreKeeper.score); dailyEvent('flag'); }
      combatFeed.showBanner(ours ? 'منطقه دست ماست' : 'دشمن منطقه را گرفت', ours ? 'نگهش دار!' : 'برو داخل منطقه', ours ? 'clear' : 'wave');
      soundEffects.tone(ours ? 760 : 300, .16, 'triangle', .05, ours ? 1040 : 240);
    } else if (ev.type === 'hill-contested') soundEffects.tone(480, .08, 'square', .03, 520);
    else if (ev.type === 'hill-warn') combatFeed.showBanner(`منطقه تا ${numberFa.format(ev.in)} ثانیه جابه‌جا می‌شود`, `بعدی: منطقهٔ ${ev.next}`, 'wave');
    else if (ev.type === 'hill-moved') {
      teamFlagsFx?.build(teamState.flags);
      combatFeed.showBanner(`منطقهٔ ${ev.flag} فعال شد`, 'خودت را برسان', 'clear');
      soundEffects.tone(620, .2, 'triangle', .06, 930);
    }
    else if (ev.type === 'over') { endGame({ team: ev.winner === 'ally' ? 'win' : ev.winner === 'draw' ? 'draw' : 'lose' }); return; }
  }
  teamFlagsFx?.update(dt, teamState.flags);
  if (teamState.phase === 'live') updateHud();
}

const modeCtl = createModeControllers({
  THREE, document, world, camera, player, weapon, grenades, enemyMgr, explosionFx, soundEffects,
  combatFeed, scoreKeeper, matchStats, statsActor, numberFa,
  clearInput: () => clearInput(), updateHud: () => updateHud(), endGame: (o) => endGame(o),
  dailyEvent, scheduleMatchEffect, getMainMenu: () => mainMenu, debugFlags, isTouchDevice,
  preferences, preferenceStorage,
  state: {
    get running() { return running; }, get gameOver() { return gameOver; }, get activeMode() { return activeMode; },
    get lanRole() { return lanRole; }, gunGame, snd, streakTracker,
    get streakPrefs() { return streakPrefs; }, set streakPrefs(v) { streakPrefs = v; },
    get ggRespawn() { return ggRespawn; }, set ggRespawn(v) { ggRespawn = v; },
    get uavUntil() { return uavUntil; }, set uavUntil(v) { uavUntil = v; },
    get strikeQueue() { return strikeQueue; },
    get teamState() { return teamState; }, getTeamLayout: () => teamLayout,
    get teamRespawn() { return teamRespawn; }, set teamRespawn(v) { teamRespawn = v; },
    get ffaState() { return ffaState; },
    get ffaLayout() { return ffaLayout; }, set ffaLayout(v) { ffaLayout = v; },
    get ffaRespawn() { return ffaRespawn; }, set ffaRespawn(v) { ffaRespawn = v; },
    get sndHold() { return sndHold; }, set sndHold(v) { sndHold = v; },
    get sndBeep() { return sndBeep; }, set sndBeep(v) { sndBeep = v; },
    get sndActionOn() { return sndActionOn; }, set sndActionOn(v) { sndActionOn = v; },
  },
  constants: { GUN_LADDER, GG_RESPAWN_DELAY, TEAM, TDM, DOM, HP, TEAM_LABEL, FFA, SND, SND_REASON },
  helpers: {
    ggTierName, ggEquip, pickRespawn, openYaw, teamSpawns, pickFlagSpots,
    pickFfaSpawn, ffaRanking, playerFeetPosition,
    usesStreaks, getStreak, airstrikePoints, renderStreakMenu, normalizeStreakPrefs, saveStreakPrefs,
    triggerExplosion, sndPlacePlayer, teamPlacePlayer, ffaPlacePlayer,
  },
});
const {
  gunGameKill, gunGameDeath, updateGunGame, updateStreakButton, streakEarned,
  teamPlayerDied, teamRespawnPlayer, teamHudStats, teamAnnounce, teamRadarMarks,
  ensureFfaLayout, ffaStartOptions, ffaThreats, ffaPlayerDied, ffaAnnounce, updateFfa,
  sndHudStats, sndStartOptions, sndPlayerDied, sndAnnounceRound, sndRadarMarks,
} = modeCtl;
const updateSnd = (dt) => modeCtl.updateSnd(dt, { sndBombExploded, sndActionEl, sndActionLabel });

// ---------- v1.9.4 spawn protection ----------
const spawnShieldEl = document.getElementById('spawn-shield');
let spawnShieldPaint = -1;
function armPlayerShield(duration = SPAWN_SHIELD.duration) {
  armSpawnShield(player.shield, camera.position, duration);
  spawnShieldPaint = -1;
  if (running) combatFeed.showBanner('محافظت تولد', `${numberFa.format(SPAWN_SHIELD.duration)} ثانیه مصونیت — با شلیک یا حرکت تمام می‌شود`, 'streak');
}
function paintPlayerShield() {
  const shield = player.shield;
  if (!running || !shieldFraction(shield)) {
    if (spawnShieldPaint !== 0) { spawnShieldPaint = 0; spawnShieldEl?.classList.remove('on'); spawnShieldEl?.style.setProperty('--shield', '0'); }
    return;
  }
  const fraction = shieldFraction(shield);
  if (Math.abs(fraction - spawnShieldPaint) < .02) return;
  spawnShieldPaint = fraction;
  spawnShieldEl?.style.setProperty('--shield', fraction.toFixed(3));
  spawnShieldEl?.classList.add('on');
}
const teamStartOptions = () => ({ state: teamState, layout: ensureTeamLayout() });
enemyMgr.onSndEvent = (event, bot) => {
  if (activeMode !== 'snd') return;
  const ally = bot?.team === 'ally';
  if (event === 'planted') {
    combatFeed.showBanner('بمب کار گذاشته شد!', `سایت ${snd.bomb.site} · ${ally ? 'از بمب محافظت کن' : 'برو خنثی‌اش کن'}`, ally ? 'clear' : 'streak');
    soundEffects.tone(880, .25, 'square', .06, 440);
  } else if (event === 'defused') {
    enemyMgr.snd?.syncBombMesh();
    combatFeed.showBanner('بمب خنثی شد', ally ? `${bot.sndName} خنثی کرد` : 'دشمن بمب را خنثی کرد', ally ? 'clear' : 'wave');
  } else if (event === 'pickup' && ally) combatFeed.botKill(bot.sndName, 'بمب را برداشت', { killerAlly: true });
};
const { flushPendingKills, runFeedDemo } = bindCombatEvents({
  camera, world, player, weapon, enemyMgr, hud, shotEffects, killFx, damageFlinch, weaponMotion, killcamRing, killcamReplay, cameraFeel, haptics,
  soundEffects, combatFeed, scoreKeeper, matchStats, statsActor, callouts, preferences, numberFa,
  isTeamMode, relativeBearing, groundSurface, creditKill,
  getPhase2: () => phase2, getPlayerBodyCtl: () => playerBodyCtl, getZombiePerks: () => zombiePerks, getZombieSession: () => zombieSession,
  offerPerks: () => offerPerks(), gunGameDeath, teamPlayerDied, ffaPlayerDied, sndPlayerDied,
  brRuntime, clearInput, endGame: (o) => endGame(o),
  state: {
    get running() { return running; }, set running(v) { running = v; },
    get activeMode() { return activeMode; },
    get gameOver() { return gameOver; },
    get lanRole() { return lanRole; },
    get remoteDamage() { return remoteDamage; },
    get lastDamageSource() { return lastDamageSource; }, set lastDamageSource(v) { lastDamageSource = v; },
    get pendingKills() { return pendingKills; }, set pendingKills(v) { pendingKills = v; },
  },
});

// ---------- State and input ----------
function canPlayerAttack() {
  if (!running || gameOver || player.alive === false) return false;
  return !isRoundFrozen();
}
function isRoundFrozen() {
  if (activeMode === 'ffa') return ffaState?.phase === 'prep';
  if (isTeamMode(activeMode)) return teamState?.phase === 'prep';
  return activeMode === 'snd' && !!snd && (snd.phase === 'prep' || (sndHold && sndActionOn));
}
weapon.canFire = canPlayerAttack;

// ---------- Zombie perks & session ----------
const BASE_GROUND_SPEED = player.groundSpeed;
const zombiePerks = createZombiePerkController({ perkPicker: document.getElementById('perk-picker'), REGEN, perkModifiers, rollPerks, renderPerkChoices, getActiveMode: () => activeMode, player, weapon, combatFeed, soundEffects, numberFa, updateHud });
const { regenConfig, offerPerks, choosePerk, updatePerkPicker, resetPerks } = zombiePerks;
const zombieSession = createZombieSessionController({ scene, document, getActiveMode: () => activeMode, getLanRole: () => lanRole, getRunning: () => running, getGameOver: () => gameOver, isTouchDevice, requestGamePointerLock, controls, player, weapon, grenades, combatFeed, soundEffects, numberFa, updateHud, baseDamageMul: () => zombiePerks.getDamageMul(), endGame: (o) => endGame(o) });

const lowHealthEl = document.getElementById('low-health');
const lowHealthCtl = createLowHealthController({ lowHealthEl, lowHealthLevel, soundEffects });
function showMainMenu() {
  startScreen.style.display = '';
  lowHealthCtl.reset();
  document.getElementById('damage-vignette')?.classList.remove('active');
  document.getElementById('damage-direction')?.replaceChildren();
  document.body.classList.remove('zombie-mode'); zombieSession.closeShop({ lock: false });
}

// v1.9.8: progress recovery — the replacement for the cloud backup turned off in 1.9.6.
installProgressTransfer({ document, storage: window.localStorage, clipboard: navigator.clipboard,
  confirmImport: s => window.confirm(`پیشرفت فعلی با ${s.matches} مسابقه و ${s.coins} سکهٔ این کد جایگزین می‌شود. ادامه؟`), onApplied: () => location.reload() });
const lanGlue = createLanGlue({
  grenades, barrels, ballistics,
  THREE, document, location, window, sessionStore, preferenceStorage, MAPS, DEFAULT_PORT,
  world, worldMaxY, player, weapon, input, enemyMgr, networkPlayers, lanTransport, soundEffects,
  canRender: () => contextRecovery.canRender, recoverDailyProgress, resolveCircleBoxes,
  resetGame: (mode) => resetGame(mode), enterGame: () => enterGame(),
  requestGamePointerLock: () => requestGamePointerLock(), updateHud: () => updateHud(),
  clearInput: () => clearInput(), showMainMenu: () => showMainMenu(), showError,
  endGame: (opts) => endGame(opts), getPostMatch: () => postMatch, isTouchDevice,
  getOperatorSkinId: () => operatorMenu.skinId,
  combatFeed, getLang: () => preferences.lang,
  lanPeers, remotePlayerStates,
  state: {
    get lanRole() { return lanRole; }, set lanRole(v) { lanRole = v; },
    get localLanId() { return localLanId; }, set localLanId(v) { localLanId = v; },
    get localPlayerName() { return localPlayerName; }, set localPlayerName(v) { localPlayerName = v; },
    get localSpawnSlot() { return localSpawnSlot; }, set localSpawnSlot(v) { localSpawnSlot = v; },
    get lanMatchStarted() { return lanMatchStarted; }, set lanMatchStarted(v) { lanMatchStarted = v; },
    get selectedLanMode() { return selectedLanMode; }, set selectedLanMode(v) { selectedLanMode = v; },
    get localShotCount() { return localShotCount; }, set localShotCount(v) { localShotCount = v; },
    get remoteDamage() { return remoteDamage; }, set remoteDamage(v) { remoteDamage = v; },
    get loadingMatchPrepared() { return loadingMatchPrepared; }, set loadingMatchPrepared(v) { loadingMatchPrepared = v; },
    get currentMapId() { return currentMapId; },
    get activeMode() { return activeMode; }, set activeMode(v) { activeMode = v; },
    get retryMatchReward() { return retryMatchReward; },
    get running() { return running; }, set running(v) { running = v; },
    get gameOver() { return gameOver; }, set gameOver(v) { gameOver = v; },
  },
  dom: {
    startScreen, lanScreen, lanStatus, lanHostSetup, lanJoinSetup, lanAddressValue,
    lanHostInput, lanPlayerList, lanStartMatchButton, pauseScreen, overScreen, errorEl,
  },
  helpers: { parseLanQrPayload, takePendingLanRejoin, lanLobbyReloadUrl, createLanUiController, runRelayLobbyAction, oneShotLanRejoin },
});
const {
  getLocalPlayerState, getLanPlayersSnapshot, buildHostStatePacket, tickNet, getEnemyTargets, closeLanSession, lanRejoinBoot,
} = lanGlue;

function bindHoldButton(button, onPress, onRelease, dragToLook = false, onDrag = null) {
  return bindHoldButtonRaw(button, {
    onPress, onRelease, dragToLook,
    isRunning: () => running,
    onDrag: onDrag || (() => {}),
    resets: heldButtonResets,
  });
}

const phase2 = createPhase2Runtime({
  document, scene, camera, player, world, enemyMgr, barrels, weapon, soundEffects, combatFeed, cameraFeel, preferences,
  matchStats, scoreKeeper, playerCard, preferenceStorage, isTouchDevice, input,
  getElapsed: () => enemyMgr.elapsed, isRunning: () => running, isGameOver: () => gameOver,
  isFrozen: isRoundFrozen,
  onKill: ({ enemy, headshot }) => { if (enemy) creditKill(enemy, { headshot, explosion: false, melee: true }); },
  getPlayerBodyCtl: () => playerBodyCtl,
  onTap,
});
{
  const viewBtn = document.getElementById('view-toggle');
  viewBtn?.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
  viewBtn?.addEventListener('click', (e) => { e.stopPropagation(); setViewMode(viewMode.mode === 'tpp' ? 'fpp' : 'tpp'); });
  setViewMode(viewMode.mode);
}
const emoteCtl = createEmoteController({
  document, getOperatorSkin, getSkinId: () => operatorMenu.skinId, loadOwnRigPack, assetUrl,
  isRunning: () => running, isPlayerAlive: () => player.alive, getViewMode: () => viewMode.mode, setViewMode,
  ensurePlayerBody, getPlayerBodyCtl: () => playerBodyCtl,
});
const { emoteItem, refreshEmoteButton, closeEmotePanel, toggleEmotePanel, playMatchEmote } = emoteCtl;
const pauseRestartBtn = document.getElementById('pause-restart-btn');

inputBinding = createInputAndMobileBinding({
  THREE, document, window, location, canvas, camera, controls, world, player, weapon, enemyMgr, playerAim,
  brRuntime, zombieSession, zombiePerks, soundEffects, preferences, isTouchDevice, input, keyMap, PERK_KEYS,
  choosePerk, throwGrenade, toggleFireMode, setViewMode, getViewMode: () => viewMode.mode,
  toggleEmotePanel, closeEmotePanel, getEmoteCtl: () => emoteCtl, getPhase2: () => phase2,
  getMainMenu: () => mainMenu, getMatchLifecycle: () => matchLifecycle, getLanGlue: () => lanGlue,
  bindHoldButton, movePad, moveKnob, touchSprintBtn, startScreen, pauseScreen, overScreen, lanScreen, pauseRestartBtn,
  MAPS, MENU_MAPS, VOTE_SECONDS, VOTE_MODES, VOTE_MODES_EN, mapPreview, drawMapPreview, voteOptions, tallyVotes,
  isTeamMode, numberFa, currentMapId, mapStorage, sessionStore, saveMapId, matchReloadUrl, showError, bootStorage,
  segmentBoxEntry, assistTargetForEnemy, assistSlowdown, pickAssistTarget, assistSnap, assistPull, findEnemyFromObject,
  AutoFireController: AutoFire, analogStick, gyroDelta, toggleSprintControl, resetSprintControl, sprintCtl,
  createMapVoteController, installBackHandler,
  getKillcamReplay: () => killcamReplay,
  flashlight,
  state: {
    get running() { return running; }, set running(v) { running = v; },
    get gameOver() { return gameOver; },
    get activeMode() { return activeMode; },
    get lanRole() { return lanRole; },
    get lanMatchStarted() { return lanMatchStarted; },
    get retryMatchReward() { return retryMatchReward; },
    get movePointerId() { return movePointerId; }, set movePointerId(v) { movePointerId = v; },
    get lookPointerId() { return lookPointerId; }, set lookPointerId(v) { lookPointerId = v; },
    get previousLookPoint() { return previousLookPoint; }, set previousLookPoint(v) { previousLookPoint = v; },
    get moveStickMag() { return moveStickMag; }, set moveStickMag(v) { moveStickMag = v; },
    get sprintHeld() { return sprintHeld; }, set sprintHeld(v) { sprintHeld = v; },
    get sprintToggle() { return sprintToggle; }, set sprintToggle(v) { sprintToggle = v; },
    get crouchToggle() { return crouchToggle; }, set crouchToggle(v) { crouchToggle = v; },
    get touchHoldBreath() { return touchHoldBreath; }, set touchHoldBreath(v) { touchHoldBreath = v; },
    heldButtonResets,
    requestGamePointerLock: () => requestGamePointerLock(),
  },
});

// ---------- Start / pause / restart flow ----------
function requestGamePointerLock() {
  if (!contextRecovery.canRender || retryMatchReward) return;
  startScreen.style.display = 'none';
  overScreen.style.display = 'none';
  pauseScreen.style.display = 'flex';
  bootDiagnostics.mark('pointer-lock-request');
  const result = pointerLockRequest.request({ userGesture: navigator.userActivation?.isActive ?? true });
  bootDiagnostics.mark(`pointer-lock-${result}`);
  if (result === 'locked') enterGame();
}

const enterGame = () => matchLifecycle.enterGame();
let wasCrouched = false;
const startGame = (mode = 'training', opts = {}) => matchLifecycle.startGame(mode, opts);
const resetGame = (mode = activeMode) => matchLifecycle.resetGame(mode);
const endGame = (opts = {}) => matchLifecycle.endGame(opts);

controls.addEventListener('lock', enterGame);
controls.addEventListener('unlock', () => {
  clearInput();
  if (!gameOver && !brRuntime.isMapOpen()) {
    running = false;
    document.body.classList.remove('playing');
    pauseScreen.style.display = 'flex';
  }
});

const showIncompatibleMapError = (mode = 'snd') => matchLifecycle.showIncompatibleMapError(mode);
function launchMode(mode) {
  if (!mapSupportsMode(mode, MAPS.find(m => m.id === menuMapId))) {
    // The player asked for a mode; make the map follow instead of answering with
    // an error and leaving them to hunt for a compatible card.
    const fallback = compatibleMapsForMode(mode, MENU_MAPS)[0];
    if (!fallback) { showIncompatibleMapError(mode); return; }
    clearBootSentinel(bootStorage);
    saveMapId(fallback.id, mapStorage);
    document.getElementById('map-grid')?.classList.add('loading');
    location.replace(matchReloadUrl(location.href, fallback.id, mode, sessionStore));
    return;
  }
  const want = mapForMode(mode, menuMapId);
  if (want !== currentMapId && !lanRole) {
    // A deliberate map handoff is not a failed boot. The next page arms its own
    // sentinel at boot-start, but leaving this one armed made a fast tap (before
    // the menu's first frame) look like a crash and reset the player to range.
    clearBootSentinel(bootStorage);
    const url = matchReloadUrl(location.href, want, mode, sessionStore);
    document.getElementById('map-grid')?.classList.add('loading');
    location.replace(url);
    return;
  }
  startGame(mode);
}
const syncMenuPlayCompat = (mode) => {
  const grid = document.getElementById('map-grid');
  updateMapCompatibility(grid, MENU_MAPS, mode, preferences.lang);
  alignSelectedMap(grid);
  const currentMap = MAPS.find(m => m.id === menuMapId);
  const label = document.getElementById('map-current-label');
  if (label) {
    const needsBrPick = mode === 'br' && !currentMap?.br;
    label.textContent = needsBrPick
      ? (preferences.lang === 'en' ? '— Select a BR map' : '— نقشهٔ بتل رویال را انتخاب کن')
      : ('— ' + (currentMap?.name || ''));
  }
  const btn = document.getElementById('menu-play-btn'); if (btn) btn.disabled = !mapSupportsMode(mode, currentMap);
};
const menuV2 = initMenuV2(startScreen, {
  storage: mapStorage, launch: launchMode, lang: preferences.lang, onSelect: syncMenuPlayCompat,
  visible: () => startScreen.style.display !== 'none' && !document.getElementById('player-card')?.offsetParent,
});
syncMenuPlayCompat(menuV2?.selected);
{
  const v = document.querySelector('#start-screen .brand-version')?.textContent || '';
  for (const el of document.querySelectorAll('[data-footer-version]')) el.textContent = v;
}
const sndActionEl = document.getElementById('snd-action'), sndActionLabel = sndActionEl?.querySelector('b');
if (sndActionEl) {
  const down = (e) => { e.preventDefault(); e.stopPropagation(); if (activeMode === 'br' && running) brRuntime.drop.queueAirAction(); sndHold = true; };
  const up = (e) => { e?.stopPropagation?.(); sndHold = false; };
  sndActionEl.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) sndActionEl.addEventListener(ev, up);
}
addEventListener('keydown', (e) => { if (e.code === 'KeyE' && (activeMode === 'snd' || activeMode === 'br') && running) sndHold = true; });
addEventListener('keyup', (e) => { if (e.code === 'KeyE') sndHold = false; });

// C20: failure UI is DOM-based and remains available during a GPU interruption.
const rewardSavePanel = document.getElementById('reward-save-error');
document.getElementById('reward-save-retry')?.addEventListener('click', () => retryMatchReward?.());
document.getElementById('reward-save-abandon')?.addEventListener('click', () => {
  // Explicitly discard an UNCOMMITTED reward; never tell the player it was saved.
  retryMatchReward = null; rewardSavePanel.hidden = true;
});
window.addEventListener('beforeunload', event => {
  if (retryMatchReward || dailyJournal.volatile.length) { event.preventDefault(); event.returnValue = ''; }
});
const publishMatchReward = (receipt) => publishMatchRewardUi(receipt, { wallet, preferenceStorage, playerCard, daily, numberFa, scoreKeeper, crateMenu, drawDaily });
updateHud();
const matchLifecycle = createMatchLifecycle({
  state: {
    get running() { return running; }, set running(v) { running = v; },
    get gameOver() { return gameOver; }, set gameOver(v) { gameOver = v; },
    get activeMode() { return activeMode; }, set activeMode(v) { activeMode = v; },
    get wasCrouched() { return wasCrouched; }, set wasCrouched(v) { wasCrouched = v; },
    get loadingMatchPrepared() { return loadingMatchPrepared; }, set loadingMatchPrepared(v) { loadingMatchPrepared = v; },
    get loadingMatchRejected() { return loadingMatchRejected; }, set loadingMatchRejected(v) { loadingMatchRejected = v; },
    get matchAudioEpoch() { return matchAudioEpoch; }, set matchAudioEpoch(v) { matchAudioEpoch = v; },
    get ambiencePaused() { return ambiencePaused; }, set ambiencePaused(v) { ambiencePaused = v; },
    get currentMatchId() { return currentMatchId; }, set currentMatchId(v) { currentMatchId = v; },
    get skinStage() { return skinStage; }, set skinStage(v) { skinStage = v; },
    get cameraShake() { return cameraShake; }, set cameraShake(v) { cameraShake = v; },
    get stepDistance() { return stepDistance; }, set stepDistance(v) { stepDistance = v; },
    get teamRespawn() { return teamRespawn; }, set teamRespawn(v) { teamRespawn = v; },
    get ffaRespawn() { return ffaRespawn; }, set ffaRespawn(v) { ffaRespawn = v; },
    get ggRespawn() { return ggRespawn; }, set ggRespawn(v) { ggRespawn = v; },
    get uavUntil() { return uavUntil; }, set uavUntil(v) { uavUntil = v; },
    get strikeQueue() { return strikeQueue; }, set strikeQueue(v) { strikeQueue = v; },
    get matchWeaponKills() { return matchWeaponKills; }, set matchWeaponKills(v) { matchWeaponKills = v; },
    get teamState() { return teamState; }, set teamState(v) { teamState = v; },
    get teamFlagsFx() { return teamFlagsFx; }, set teamFlagsFx(v) { teamFlagsFx = v; },
    get ffaState() { return ffaState; }, set ffaState(v) { ffaState = v; },
    get pendingKills() { return pendingKills; }, set pendingKills(v) { pendingKills = v; },
    get sndHold() { return sndHold; }, set sndHold(v) { sndHold = v; },
    get retryMatchReward() { return retryMatchReward; }, set retryMatchReward(v) { retryMatchReward = v; },
    get movePointerId() { return movePointerId; }, set movePointerId(v) { movePointerId = v; },
    get moveStickMag() { return moveStickMag; }, set moveStickMag(v) { moveStickMag = v; },
  },
  deps: {
    THREE, document, scene,
    getContextRecovery: () => contextRecovery, bootDiagnostics, debugFlags,
    world, MAPS, currentMapId, mapSupportsMode, normalizeMode,
    player, weapon, ballistics, grenades, barrels, controls, requestGamePointerLock,
    enemyMgr, brRuntime, gunGame, snd,
    ensureTeamLayout, getTeamLayout: () => teamLayout, teamStartOptions, teamPlacePlayer, teamAnnounce,
    ensureFfaLayout, ffaStartOptions, ffaPlacePlayer, ffaThreats, pickFfaSpawn, ffaAnnounce,
    sndStartOptions, sndPlacePlayer, sndAnnounceRound, ggEquip,
    armPlayerShield, scheduleMatchEffect, teamSpawns, pickFlagSpots,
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
    showMainMenu, closeLanSession, lanTransport, getLanRole: () => lanRole, getLanMatchStarted: () => lanMatchStarted,
    installDevMatchDemos, viewMode, ensurePlayerBody, getPlayerBodyCtl: () => playerBodyCtl,
    emoteItem, playMatchEmote, assistLos, offerPerks, runFeedDemo,
    flushPendingKills, input, camera, DomFlags, TeamMatchState, FfaState,
    getMenuStage: () => menuStage,
    precompileMatchShaders: () => shaderWarmup.warmUpNow({ includeWorld: true, includeView: true }),
    phase2,
    startScreen, pauseScreen, overScreen, lanScreen, pauseCopy, rewardSavePanel,
    finalScore, finalLabel, finalWaveRow, finalWave,
  },
});

// Stop held inputs if the browser backgrounds the game.
window.addEventListener('blur', () => { if (running) pauseGame(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) pauseGame();
});

// ---------- Resize + render ----------
window.addEventListener('resize', () => {
  invalidateMovePadRect();
  camera.aspect = window.innerWidth / window.innerHeight;
  weapon.baseFov = worldVerticalFov(camera.aspect, preferences.fov);
  if (!weapon.aimBlend) camera.fov = weapon.baseFov;
  camera.updateProjectionMatrix();
  viewCamera.aspect = camera.aspect; viewCamera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  selectiveGlow?.resize(window.innerWidth, window.innerHeight);
  applyPixelRatio();
});

const blobShadowSources = createBlobShadowSources({ enemyMgr, player, networkPlayers });

const decalProbe = createDecalProbe({ debugFlags, renderer, decals, scene, camera });
const gamepadState = createGamepadState();
const devShot = createDevShot(renderer);
try { pendingAutoStart = sessionStorage.getItem('rof-autostart'); sessionStorage.removeItem('rof-autostart'); } catch { /* private mode */ }
pendingAutoStart = loadingMatchRejected || lanRejoinBoot ? null : (debugFlags.get('autostart') || oneShotStart || pendingAutoStart);
const autoStartNotBefore = performance.now() + Math.max(0, Number(debugFlags.get('autodelay')) || 0);
installLayoutProbe({ debugFlags, devShot });
installShotProbes({ debugFlags, camera, getMenuStage: () => menuStage, shotEffects, preferences, THREE });
installShotBindings({ devShot, debugFlags, isRunning: () => running });
let firstWorldFramePending = true;

const clock = new THREE.Clock();
const pauseFrameGate = new PauseFrameGate();
const contextRecovery = createContextRecoveryBinding({
  ContextRecovery, document, window, location, canvas, renderer, controls, weapon, ambience,
  pauseFrameGate, frameLimiter, clock, pauseScreen, preferences, bootDiagnostics, applyPixelRatio,
  clearInput, resetMobileAim, getRunning: () => running, setRunning: (v) => { running = v; }, getGameOver: () => gameOver,
});
let lastMenuVisible = null;
const updateRadar = createRadarUpdater({
  radar, camera, enemyMgr, barrels, grenades, brRuntime, shouldShowEnemyOnRadar, radarAllies,
  getActiveMode: () => activeMode, getUavUntil: () => uavUntil, getTeamState: () => teamState,
  isTeamMode, sndRadarMarks, teamRadarMarks, getRemotePlayerStates: () => remotePlayerStates,
});
const { stepFrameSimulation, presentFrame } = createFrameRunner({
  state: {
    get running() { return running; },
    get gameOver() { return gameOver; },
    get activeMode() { return activeMode; },
    get movePointerId() { return movePointerId; },
    get moveStickMag() { return moveStickMag; },
    get sprintHeld() { return sprintHeld; },
    get sprintToggle() { return sprintToggle; }, set sprintToggle(v) { sprintToggle = v; },
    get prevWantRun() { return prevWantRun; }, set prevWantRun(v) { prevWantRun = v; },
    get lastAimHeld() { return lastAimHeld; }, set lastAimHeld(v) { lastAimHeld = v; },
    get staminaWasLocked() { return staminaWasLocked; }, set staminaWasLocked(v) { staminaWasLocked = v; },
    get sndHold() { return sndHold; },
    get sndActionOn() { return sndActionOn; },
    get skinStage() { return skinStage; }, set skinStage(v) { skinStage = v; },
    get wasCrouched() { return wasCrouched; }, set wasCrouched(v) { wasCrouched = v; },
    get stepDistance() { return stepDistance; }, set stepDistance(v) { stepDistance = v; },
    get fxClock() { return fxClock; }, set fxClock(v) { fxClock = v; },
    get cameraShake() { return cameraShake; }, set cameraShake(v) { cameraShake = v; },
    get lanSendTimer() { return lanSendTimer; }, set lanSendTimer(v) { lanSendTimer = v; },
    get pendingKills() { return pendingKills; },
    get aimBlocked() { return aimBlocked; }, set aimBlocked(v) { aimBlocked = v; },
    get lightShareTimer() { return lightShareTimer; }, set lightShareTimer(v) { lightShareTimer = v; },
    get lastMenuVisible() { return lastMenuVisible; }, set lastMenuVisible(v) { lastMenuVisible = v; },
    get menuSharp() { return menuSharp; }, set menuSharp(v) { menuSharp = v; },
    get menuFrameRendered() { return menuFrameRendered; }, set menuFrameRendered(v) { menuFrameRendered = v; },
    get firstWorldFramePending() { return firstWorldFramePending; }, set firstWorldFramePending(v) { firstWorldFramePending = v; },
    get bootSentinelCleared() { return bootSentinelCleared; }, set bootSentinelCleared(v) { bootSentinelCleared = v; },
    get loadingDone() { return loadingDone; },
    get loadingMatchPrepared() { return loadingMatchPrepared; },
    get lastDamageSource() { return lastDamageSource; }, set lastDamageSource(v) { lastDamageSource = v; },
    get loadingMatchRejected() { return loadingMatchRejected; },
    get fatalBootFailure() { return fatalBootFailure; },
  },
  deps: {
    document, scene, camera, renderer, controls,
    world, player, weapon, ballistics, grenades, barrels, shotEffects, killFx, explosionFx, shells, droppedWeapons,
    enemyMgr, brRuntime, skyline, updateSky: (dt) => updateSky(skyDome, dt), cameraFeel, stepSmoothing, muzzleLights, damageFlinch, reloadAudioSync, wallPullback, weaponMotion, killcamRing, killcamReplay,
    secondaryFire, blobShadows, enemyVisualCuller, flashlight,
    playerAim, networkPlayers, remotePlayerStates, getLanPlayersSnapshot, getLocalPlayerState,
    buildHostStatePacket, tickNet,
    lanTransport, getLanRole: () => lanRole, getLanMatchStarted: () => lanMatchStarted,
    getLocalLanId: () => localLanId, getLocalPlayerName: () => localPlayerName,
    getEnemyTargets, isTeamMode, updateGunGame, updateSnd, updateTeam, updateFfa,
    updateStrikes, regenConfig, updatePerkPicker, zombieSession, zombieAudio, lowHealthCtl,
    updatePickups, updateZoneLabel, updateRadar, flushPendingKills, blobShadowSources,
    ensurePlayerBody, getPlayerBody: () => playerBody, getPlayerBodyCtl: () => playerBodyCtl,
    viewPresentationState, hud, updateFppArms, fppBodyCtl, emoteCtl,
    syncScopeAndOpticOverlay, updateAimBlockedState, shareLightsWithViewmodel, updateCharacterLod,
    filterViewPunch, stabilizeReduceMotionFov, stepInfiniteAmmo, reactiveStage, stageReact, updateSkinFx,
    sprintCtl, updateSprintControl, updateStamina, standUp, syncTouchAimButton, updateMobileAim, groundSurface,
    paintPlayerShield, updateHud, aimSensitivityScale, preferences, scoreKeeper, combatFeed, numberFa,
    soundEffects, input, isRoundFrozen, sndFrozenInput, stamina, isTouchDevice, touchSprintBtn,
    getTouchHoldBreath: () => touchHoldBreath,
    viewMode, TPP, constrainCamera, devBodyYaw, BASE_GROUND_SPEED, zombiePerks,
    opticReticle, scopeOverlay, scopeBreath, graphicsTier, getMenuStage: () => menuStage,
    postMatch, startScreen, menuPoster, applyPixelRatio, renderWorldPasses, viewCamera, selectiveGlow, decals, decalProbe,
    shouldClearBootSentinel, clearBootSentinel, bootStorage, bootDiagnostics, loadingReadiness, loadingMatch, devShot,
    dynamicRes, updatePerfStatsOverlay, perfStats, perfReport, performanceMeter, perfTelemetry,
    debugFlags, perfBreakdown, endGame, sndActionEl, sndActionLabel, phase2,
    visualVelocity, tppOffset, shakeOffset, renderEye, renderSafetyOffset, renderSafeEnd,
  },
});
function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  try { animateFrame(now); } catch (error) { contextRecovery.fail(error); }
}
function animateFrame(now) {
  if (!contextRecovery.canRender) { clock.getDelta(); return; }
  if (pendingAutoStart && loadingReadiness.ready && now >= autoStartNotBefore) {
    const mode = pendingAutoStart; pendingAutoStart = null;
    try { startGame(mode, { requestPointer: false }); }
    catch (err) { recoverToSafeMenu('match-start-error', err); }
    if (!loadingMatchRejected && !loadingMatchPrepared) recoverToSafeMenu('match-not-prepared');
    else if (loadingMatchPrepared) advanceBootSentinel(bootStorage, 'match-reset');
    bootDiagnostics.mark('match-handoff-return');
  }
  if (loadingReadiness.canDismiss({ matchExpected: !!loadingMatch && !loadingMatchRejected, running, matchPrepared: loadingMatchPrepared })) hideLoadingScreen();
  // Frame cap (30/60) for 90/120 Hz phones: skipped vsyncs do no work at all.
  if (!frameLimiter.tick(now / 1000)) return;
  const wallElapsed = clock.getDelta();
  const elapsed = Math.min(wallElapsed, .25);
  { const paused = !running || gameOver; if (paused !== ambiencePaused) { ambiencePaused = paused; ambience.setPaused(paused); } if (!paused) ambience.update(elapsed); }
  // A static pause overlay needs one fresh world image, not continuous GPU work.
  if (!pauseFrameGate.tick(!running && !gameOver && pauseScreen.style.display !== 'none', window.innerWidth, window.innerHeight)) return;
  if (typeof navigator !== 'undefined' && navigator.getGamepads) {
    const activePad = pickActiveGamepad(navigator.getGamepads());
    if (activePad) phase2?.notifyInput('gamepad');
    stepGamepad(gamepadState, activePad, elapsed, {
      running, gameOver, frozen: isRoundFrozen(),
      lookScale: preferences.lookSensitivity * aimSensitivityScale(), input,
      onLook: (dy, dp) => player.alive !== false && rotateView(dy, dp),
      onFire: (on) => weapon.setTrigger(on), onAim: (on) => weapon.setAim(on),
      onCrouch: () => { crouchToggle = !crouchToggle; input.crouch = crouchToggle; },
      onReload: () => weapon.startReload(), onSwitchNext: () => cycleWeapon(weapon),
      onSwitchSlot: (i) => weapon.switchTo(i), onSprint: (on) => { sprintHeld = on; },
      onGrenade: () => throwGrenade(),
      onPauseToggle: () => { if (running) pauseGame(); else if (pauseScreen.style.display !== 'none') resumeFromPause(); },
      onToggleMap: () => brRuntime.toggleMap({ requestLock: () => !isTouchDevice && requestGamePointerLock() }),
    });
  }
  playerAim.beginFrame();
  visualVelocity.set(0, 0, 0); let visualDt = 0;
  if (running && !gameOver) stepSimulation(elapsed, dt => {
    const stepped = stepFrameSimulation(dt);
    if (stepped === false) return false;
    visualDt += stepped;
  });
  presentFrame({ elapsed, wallElapsed, visualDt });
}
loadingReadiness.complete('runtime');
bootDiagnostics.mark('runtime-ready');
installTestHook({
  getSnapshot: () => ({
    playing: document.body.classList.contains('playing'),
    running,
    gameOver,
    map: typeof currentMapId === 'string' ? currentMapId : null,
    mode: null,
    hp: player?.hp,
    alive: player?.alive,
    ammo: weapon?.ammo,
    kills: null,
    streakReady: (() => {
      const btn = document.getElementById('streak-btn');
      return Boolean(btn && !btn.hidden);
    })(),
    renderer,
  }),
});
animate();

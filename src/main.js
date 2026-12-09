import { updateCharacterLod } from './characters/CharacterOptimizer.js';
import { ViewModeController, PlayerBody, TPP } from './player/ThirdPerson.js';
import { constrainCamera } from './player/CameraSafety.js';
import { PlayerAim } from './player/PlayerAim.js';
import { installGrading, applyVignette, GRADES } from './render/Grading.js';
import { decalPlan, addDecals, decalAtlas } from './render/Decals.js';
import { TIER_PRESETS, resolveTier, gpuInfo, pixelRatioFor, DynamicResolution, FrameLimiter } from './render/Graphics.js';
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
import { pickAssistTarget, assistSlowdown, assistPull, assistSnap, AutoFire, gyroDelta } from './player/AimAssist.js';
import { renderMapPicker, updateMapCompatibility, alignSelectedMap, selectionUrlForMap, drawMapPreview } from './ui/MapMenu.js';
import { mapSupportsMode } from './maps/MapCompatibility.js';
import { matchReloadUrl, consumeOneShotStart } from './core/MatchReload.js';
import { voteOptions, tallyVotes, VOTE_SECONDS, VOTE_MODES, VOTE_MODES_EN } from './ui/MapVote.js';
import { Player } from './player/Player.js';
import { Weapon, firstVisibleEnemyHit, findEnemyFromObject } from './player/Weapon.js';
import { EnemyManager } from './ai/EnemyManager.js';
import { HUD } from './ui/HUD.js';
import { radarAllies } from './ui/RadarActors.js';
import { bindHoldButton as bindHoldButtonRaw } from './ui/HoldButton.js';
import { installProgressTransfer } from './ui/ProgressTransfer.js';
import { createDevShot, installShotBindings } from './dev/ShotCapture.js';
import { createDecalProbe } from './dev/DecalProbe.js';
import { installDevMatchDemos } from './dev/DevProbes.js';
import { createGamepadState, pickActiveGamepad, stepGamepad } from './player/GamepadInput.js';
import { installBackHandler } from './ui/BackHandler.js';
import { LanTransport, DEFAULT_PORT } from './net/LanTransport.js';
import { createLanUiController, parseLanQrPayload, takePendingLanRejoin, lanLobbyReloadUrl, consumeOneShotLanRejoin } from './net/LanQrUi.js';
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
import { addSky, setSkyColors } from './render/Sky.js';
import { PerformanceMeter } from './core/PerformanceMeter.js';
import { PerfReport } from './core/PerfReport.js';
import { EnemyVisualCuller } from './render/EnemyCulling.js';
import { GrenadeSystem, BarrelSystem, ExplosionEffects, collectExplosionHits } from './combat/Explosives.js';
import { createStamina, updateStamina, resetStamina } from './player/Stamina.js';
import { Radar, relativeBearing } from './ui/Radar.js';
import { ShellCasings } from './player/ShellCasings.js';
import { MainMenu } from './ui/MainMenu.js';
import { OperatorMenu } from './ui/OperatorMenu.js';
import { useDetailedBotModels, getOperatorSkin, armTint } from './characters/OperatorSkins.js';
import { ScoreKeeper, CombatFeedView, loadBest } from './ui/CombatFeed.js';
import { REGEN, lowHealthLevel } from './player/Vitals.js';
import { CameraFeel, RECOIL_PROFILES } from './player/WeaponFeel.js';
import { PERK_KEYS, rollPerks, perkModifiers } from './combat/Perks.js';
import { addMapProps } from './world/MapProps.js';
import { batchStaticMeshes } from './render/StaticBatcher.js';
import { addSkyline } from './render/Skyline.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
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
import { Ambience, indoorLevel } from './audio/Ambience.js';
import { initMenuV2, MODE_CARDS } from './ui/MenuV2.js';
import { MatchStats, boardHtml } from './modes/MatchStats.js';
import { SPAWN_SHIELD, armSpawnShield, shieldFraction } from './player/SpawnShield.js';
import { StreakTracker, loadStreakPrefs, saveStreakPrefs, normalizeStreakPrefs, renderStreakMenu, getStreak, usesStreaks, usesSkillCard, skillPerks, airstrikePoints } from './combat/Killstreaks.js';
// C16: display tips while resources load; no forced reading time or blind timeout dismissal.
const loadingScreen = document.getElementById('loading-screen');
const loadingShownAt = performance.now();
let loadingMatchPrepared = false, loadingMatchRejected = false;
const loadingReadiness = new LoadingReadiness(['runtime', 'world', 'menu']);
const bootDiagnostics = new BootDiagnostics();
bootDiagnostics.mark('boot');
// Opt-in QA access only; returns detached copies, with no storage/network writes.
if (new URLSearchParams(location.search).has('boottrace')) {
  window.__rofBootDiagnostics = () => bootDiagnostics.snapshot(loadingReadiness.pending);
}
try { showLoadingTip(document, loadSettings(window.localStorage).lang); } catch { showLoadingTip(document, 'fa', null); }
// v1.6: a match load (map change reloads the page with a pending autostart) shows the map art, name and mode
// and stays up until the match runs; a cold start shows the boot art. Both: two tip cards + a percent bar.
const loadingLang = (() => { try { return loadSettings(window.localStorage).lang; } catch { return 'fa'; } })();
// A storage-free map handoff is consumed once so later reloads do not restart it.
const oneShotStart = consumeOneShotStart(location.href, url => history.replaceState(history.state, '', url), id => MODE_CARDS.some(m => m.id === id));
const oneShotLanRejoin = consumeOneShotLanRejoin(location.href, url => history.replaceState(history.state, '', url), id => MAPS.some(m => m.id === id));
const loadingMatch = (() => {
  if (oneShotLanRejoin) return null;
  let mode = null;
  try { if (sessionStorage.getItem('rof-lan-autorejoin')) return null; mode = sessionStorage.getItem('rof-autostart'); } catch { /* private mode */ }
  mode = new URLSearchParams(location.search).get('autostart') || oneShotStart || mode;
  if (!mode) return null;
  let id = null; try { id = resolveMapId(location.search, window.localStorage, sessionStorage); } catch { id = resolveMapId(location.search); }
  const map = MAPS.find(m => m.id === id), card = MODE_CARDS.find(m => m.id === mode);
  const en = loadingLang === 'en';
  return { mode, mapName: map ? (en ? map.en : map.name) : '', mapArt: map?.art || null, modeName: card ? (en ? card.en : card.fa) : '' };
})();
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
// A slow load reports its state, but never pretends resources are ready.
const loadingWatchdog = setTimeout(() => {
  if (loadingDone) return;
  loadingSlow = true; refreshLoadingStatus();
}, 15000);
function hideLoadingScreen() {
  if (!loadingScreen || loadingDone || !loadingReadiness.canDismiss({ matchExpected: !!loadingMatch && !loadingMatchRejected, running, matchPrepared: loadingMatchPrepared })) return;
  loadingDone = true; clearInterval(loadingTicker); clearInterval(loadingTipTicker); clearTimeout(loadingWatchdog);
  setLoadingPercent(document, 100, loadingLang);
  // The row may not have been laid out when the picker was built. Align only
  // as loading finishes, before the player can interact with the menu.
  if (!loadingMatch) alignSelectedMap(document.getElementById('map-grid'));
  loadingScreen.classList.add('done'); // immediately stops intercepting touches
  setTimeout(() => loadingScreen.remove(), 450); // cosmetic fade only, no gameplay wait
}

const errorEl = document.getElementById('error');
function showError(message) {
  errorEl.style.display = 'block';
  errorEl.textContent = message;
}

window.addEventListener('error', (event) => {
  bootDiagnostics.failure('unhandled-error', event.error || event.message);
  showError(`Error: ${event.message || event.error || 'Unknown error'}`);
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  bootDiagnostics.failure('unhandled-rejection', reason);
  showError(`Promise Error: ${(reason && reason.message) || reason || 'Unknown error'}`);
});

const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
// ?touch (dev): force the phone/touch UI on a desktop browser (layout audits at phone sizes).
const isTouchDevice = navigator.maxTouchPoints > 0 || coarsePointer || new URLSearchParams(location.search).has('touch');
document.body.classList.toggle('touch-device', isTouchDevice);

// ---------- Renderer / scene / camera ----------
const canvas = document.getElementById('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isTouchDevice,
    powerPreference: 'high-performance',
  });
} catch (error) {
  showError('مرورگر از WebGL پشتیبانی نمی‌کند. لطفاً با مرورگر به‌روزتری بازی را باز کن.');
  throw error;
}
renderer.setSize(window.innerWidth, window.innerHeight);
// v0.9 graphics tier (auto-detected from the GPU or chosen in Settings).
const earlyPrefs = (() => { try { return loadSettings(window.localStorage); } catch { return loadSettings(null); } })();
const gpu = gpuInfo(renderer);
let graphicsTier = resolveTier(earlyPrefs.graphics, { ...gpu, touch: gpu.touch || isTouchDevice });
const tierPreset = () => TIER_PRESETS[graphicsTier];
const dynamicRes = new DynamicResolution({ target: earlyPrefs.fpsCap || 60, min: tierPreset().minScale });
dynamicRes.enabled = earlyPrefs.dynamicResolution;
const frameLimiter = new FrameLimiter(earlyPrefs.fpsCap);
let menuSharp = false; // v1.1.2: lobby renders at full device pixels (max 2)
function applyPixelRatio() {
  const pr = menuSharp
    ? Math.min(window.devicePixelRatio || 1, graphicsTier === 'low' ? 1.5 : 2)
    : pixelRatioFor(graphicsTier, window.devicePixelRatio || 1, dynamicRes.enabled ? dynamicRes.scale : 1);
  if (Math.abs(renderer.getPixelRatio() - pr) > .001) renderer.setPixelRatio(pr);
}
applyPixelRatio();
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = tierPreset().shadows !== 'off';
renderer.shadowMap.type = tierPreset().shadows === 'dynamic' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
// 'static' tier: the world never moves, so the sun shadow map is rendered once.
renderer.shadowMap.autoUpdate = tierPreset().shadows === 'dynamic';
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x83918a);
scene.fog = new THREE.Fog(0x83918a, 48, 100);

const camera = new THREE.PerspectiveCamera(
  worldVerticalFov(window.innerWidth / window.innerHeight),
  window.innerWidth / window.innerHeight,
  0.1,
  200
);
camera.rotation.order = 'YXZ';
// v0.9 viewmodel camera: a child of the world camera that only sees the gun +
// arms layer, with its own fixed FOV and a 1 cm near plane.
const viewCamera = new THREE.PerspectiveCamera(VIEWMODEL_FOV, camera.aspect, 0.01, 10);
viewCamera.layers.set(VIEW_LAYER);
camera.add(viewCamera);
// Lights must be on both layers to light the viewmodel.
function shareLightsWithViewmodel(root) {
  root.traverse((o) => { if (o.isLight) o.layers.enable(VIEW_LAYER); });
}

// ---------- World + actors ----------
const skyDome = addSky(scene);
const debugFlags = new URLSearchParams(location.search);
applyVersionLabel(); // v1.8.4: menu/footer show the version the build actually is (version.json)
// v1.7 mobile aiming state (declared early: resetGame/pause may run before the touch section)
let assistPick = null, assistLookT = 0, fireHeld = false, autoFiring = false, assistAimWas = false;
const autoFire = new AutoFire();
const assistEye = { x: 0, y: 0, z: 0 };
let gyroPending = { yaw: 0, pitch: 0 }, gyroLastT = 0, gyroListening = false;
// v0.8: map registry (training yard / harbor). Chosen in the Play tab.
let mapStorage = null;
try { mapStorage = window.localStorage; } catch { /* storage blocked */ }
let sessionStore = null; try { sessionStore = sessionStorage; } catch { /* private mode */ }
const currentMapId = resolveMapId(location.search, mapStorage, sessionStore);
// the map on the menu card (when the training yard is loaded, the player's chosen map)
const menuMapId = MENU_MAPS.some(m => m.id === currentMapId) ? currentMapId : savedMenuMap(mapStorage);
bootDiagnostics.mark('world-building');
const world = buildMap(currentMapId, scene, { assetUrl, renderer, tier: graphicsTier });
const worldMaxY = Math.max(16, (world?.colliders?.reduce((m, c) => Math.max(m, Number.isFinite(c?.maxY) ? c.maxY : 0), 0) || 0) + 6);
bootDiagnostics.mark('world-built');
// v1.0 per-map sky colours + simple grading (exposure); KTX2 textures stream in.
if (world.sky) setSkyColors(skyDome, world.sky);
// v1.0.1 colour grading baked into the tone-mapping chunk (0 extra passes).
const gradeName = world.grading || currentMapId;
installGrading(gradeName);
renderer.toneMappingExposure = (GRADES[gradeName] || GRADES.neutral).exposure;
if (graphicsTier !== 'low') applyVignette(document.getElementById('grade-vignette'), (GRADES[gradeName] || GRADES.neutral).vignette);
Promise.resolve(world.ready).then(() => {
  renderer.shadowMap.needsUpdate = true; loadingReadiness.complete('world');
  bootDiagnostics.mark('world-ready');
}, error => {
  // World geometry/collision is built synchronously; optional PBR/props may
  // fail and use their existing procedural fallback, not block the menu forever.
  console.warn('World visuals unavailable; using the built fallback scene.', error);
  loadingReadiness.fail('world', error, { fallbackReady: true });
  bootDiagnostics.failure('world-fallback', error, { fallbackReady: true });
});
// v0.9 mobile: merge static same-material world meshes (draw calls).
// v1.9.5: the merged result was never read — only the merging had an effect.
if (!debugFlags.has('nobatch')) batchStaticMeshes(scene);
// v1.0.1 decals (stains, cracks, contact AO, labels, dry grass): 2–3 instanced draws.
const decals = debugFlags.has('nodecals') ? null : (() => {
  const theme = { range: 'desert', harbor: 'harbor', yard: 'yard' }[currentMapId] || 'desert';
  const plan = decalPlan(world.colliders, {
    half: world.bounds, theme, seed: currentMapId.length * 31 + 7,
    keepClear: [world.playerSpawn, ...world.enemySpawns], extras: world.decalExtras || [],
  });
  if (graphicsTier === 'low') plan.grass.length = 0; // alpha-test defeats early-Z on weak GPUs
  return addDecals(scene, plan, { debug: debugFlags.has('decaldebug') });
})();
if (debugFlags.has('decalatlas')) {
  for (const [i, m] of [[0, true], [1, false]]) {
    const c = decalAtlas(m).image; c.style.cssText = `position:fixed;z-index:999;top:90px;left:${10 + i * 300}px;width:280px;height:280px;background:#f0f;`; document.body.appendChild(c);
  }
}
if (world.cameraFar && camera.far < world.cameraFar) { camera.far = world.cameraFar; camera.updateProjectionMatrix(); }
if (world.atmosphere) {
  scene.background = new THREE.Color(world.atmosphere.background);
  scene.fog = new THREE.Fog(...world.atmosphere.fog);
}
// v0.3 map dressing (Poly Haven CC0 props) + HDRI image-based lighting.
if (world.mapProps !== false) addMapProps(scene, world.colliders, assetUrl, { visuals: !debugFlags.has('noprops'), clutter: tierPreset().clutter !== false });
const skyline = addSkyline(scene, assetUrl, { ...(world.skyline || {}), enabled: world.skyline !== false && tierPreset().skyline && !debugFlags.has('noskyline') && !debugFlags.has('noprops') });
// Sun shadow resolution per tier.
scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) o.shadow.mapSize.set(tierPreset().shadowMap, tierPreset().shadowMap); });
const blobShadows = new BlobShadows(scene);
// HDRI image-based lighting is opt-in ("high graphics"): building the PMREM
// map and recompiling every material is too heavy for weak phones.
let hdriRequested = false;
let hdriTexture = null;
function applyHighGraphics(on) {
  if (!on) { scene.environment = null; return; }
  if (hdriTexture) { scene.environment = hdriTexture; scene.environmentIntensity = .45; return; }
  if (hdriRequested || debugFlags.has('nohdri')) return;
  hdriRequested = true;
  new RGBELoader().loadAsync(assetUrl('third-party/polyhaven/hanger_exterior_cloudy_1k.hdr')).then((hdr) => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose(); pmrem.dispose();
    hdriTexture = env;
    if (preferences.highGraphics) { scene.environment = env; scene.environmentIntensity = .45; }
  }).catch((error) => { hdriRequested = false; console.warn('HDRI environment unavailable.', error); });
}
// Map picker (Play tab): switching saves the choice and reloads the page so
// every static system (navigation grid, radar, colliders) is rebuilt cleanly.
renderMapPicker(document.getElementById('map-grid'), {
  maps: MENU_MAPS, current: menuMapId, preview: mapPreview,
  onPick(id) {
    const saved = saveMapId(id, mapStorage);
    try { sessionStore?.removeItem(SESSION_MAP_KEY); } catch { /* private mode */ }
    document.getElementById('map-grid')?.classList.add('loading');
    location.replace(selectionUrlForMap(location.href, id, saved));
  },
});
{
  const label = document.getElementById('map-current-label');
  if (label) label.textContent = '— ' + (MAPS.find(m => m.id === menuMapId)?.name || '');
}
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
const barrels = new BarrelSystem(scene, world.barrelSpots, world.colliders, (position, options) => triggerExplosion(position, options));
const player = new Player(camera, world.colliders, world.playerSpawn);
if (world.playerSpawnYaw) camera.rotation.set(0, world.playerSpawnYaw, 0);
// ---------- v0.9 first/third person ----------
const viewMode = new ViewModeController(earlyPrefs.cameraMode);
let playerBody = null, playerBodyCtl = null, playerBodyLoading = false;
// ?perfdebug: which objects cost the most triangles / draw calls.
const debugErrors = [];
// ?jslog (dev): console warnings/errors in a corner box (phones and the headless checks have no console)
if (location.search.includes('jslog')) {
  const box = document.createElement('pre');
  box.id = 'jslog'; box.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99999;max-width:60vw;max-height:40vh;overflow:auto;margin:0;padding:4px;font:11px monospace;color:#ffd;background:#000a;pointer-events:none;white-space:pre-wrap';
  const add = (t) => { box.textContent = (box.textContent + '\n' + t).slice(-3000); if (!box.isConnected) document.body?.appendChild(box); };
  addEventListener('error', (e) => add('ERR ' + e.message));
  addEventListener('unhandledrejection', (e) => add('PROMISE ' + (e.reason?.stack || e.reason)));
  for (const k of ['error', 'warn']) { const f = console[k].bind(console); console[k] = (...a) => { add(k.toUpperCase() + ' ' + a.map(x => x?.stack || String(x)).join(' ').slice(0, 400)); f(...a); }; }
}
if (location.search.includes('perfdebug')) {
  addEventListener('error', (e) => debugErrors.push(String(e.message).slice(0, 80)));
  addEventListener('unhandledrejection', (e) => debugErrors.push('promise: ' + String(e.reason?.message || e.reason).slice(0, 70)));
  const ce = console.error.bind(console), cw = console.warn.bind(console);
  console.error = (...a) => { debugErrors.push('E ' + a.map(String).join(' ').slice(0, 80)); ce(...a); };
  console.warn = (...a) => { debugErrors.push('W ' + a.map(String).join(' ').slice(0, 80)); cw(...a); };
}
function perfBreakdown() {
  const rows = new Map();
  const add = (key, t, d) => { const r = rows.get(key) || [0, 0]; r[0] += t; r[1] += d; rows.set(key, r); };
  scene.traverseVisible((o) => {
    if (!o.isMesh) return;
    const g = o.geometry; let t = g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
    if (o.isInstancedMesh) t *= o.count;
    const d = Array.isArray(o.material) ? Math.max(1, g.groups.length) : 1;
    let top = o; while (top.parent && top.parent !== scene && top.parent !== camera) top = top.parent;
    add((top.parent === camera ? 'cam:' : '') + (top.name || top.type) + (top.name ? '' : '/' + (o.name || o.material?.name || o.geometry.type).slice(0, 18)) + (o.isSkinnedMesh ? '*' : ''), t, d);
  });
  const lods = enemyMgr.enemies.filter(e => e.alive).map(e => { const m = e.group.__lodMeshes; return Math.round(e.group.position.distanceTo(camera.position)) + 'm:' + (m ? m.length + '/' + (m[0] ? m[0].geometry.index.count / 3 : '-') : 'none') + (e.group.visible ? '' : 'h'); }).join(' ');
  return 'errors ' + debugErrors.length + (debugErrors.length ? ': ' + debugErrors.slice(-3).join(' | ') : '') + '\nbots ' + lods + '\n' + [...rows].sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).slice(0, 22).map(([k, [t, d]]) => `${k}: ${Math.round(t / 1000)}k/${d}`).join('\n');
}
const tppOffset = new THREE.Vector3();
// v1.8 first person = the operator's own arms (SkinViewArms), rebuilt whenever the third-person look changes.
// ?stockarms (dev) keeps the old view-model arms.
let fppArms = null, fppArmsSig = '';
function updateFppArms(dt) {
  const fpp = running && !viewMode.thirdPerson && !debugFlags.has('stockarms');
  if (!fpp) { if (fppArms) fppArms.group.visible = false; return; }
  if (!playerBodyCtl) { ensurePlayerBody(); return; }
  const a = playerBodyCtl.actor;
  if (waitForOwnRigArms(a.operatorSkin, a.puppet)) {
    fppArmsSig = '';
    fppArms?.dispose(); fppArms = null;
    weapon.setSkinArms(false);
    return;
  }
  const sig = `${a.operatorSkin?.id}|${a.model.userData.operatorBody || ''}|${a.puppet ? a.puppetKey : '-'}`;
  if (sig !== fppArmsSig) {
    fppArmsSig = sig;
    fppArms?.dispose(); fppArms = null;
    try {
      const arms = new SkinViewArms(a.visualModel, { layer: VIEW_LAYER, isolateWeights: a.operatorSkin?.item?.operatorId === 'soldier', capCut: !debugFlags.has('armshell'), debugMaterial: debugFlags.get('armdebug'), isolation: debugFlags.get('armisolation') || 'arm', shoulderDepth: debugFlags.has('armdepth') && Number.isFinite(parseFloat(debugFlags.get('armdepth'))) ? parseFloat(debugFlags.get('armdepth')) : -0.5 });
      if (arms.ok) { fppArms = arms; camera.add(arms.group); }
    } catch (e) { console.warn('Operator arms unavailable; stock arms stay.', e); }
    weapon.setSkinArms(!!fppArms);
  }
  fppArms?.update(weapon.viewInstance, weapon.viewInstance?.userData.handTargets, dt);
}
// ?memlog (dev): memory snapshot every 2 s -> preview server /__log (readable even when the tab hangs)
if (location.search.includes('memlog')) {
  const t0 = performance.now();
  const texBytes = (root) => { const seen = new Set(); let b = 0; root?.traverse?.(o => { for (const m of [].concat(o.material || [])) for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) { const t = m[k], im = t?.image; if (t && !seen.has(t) && im?.width) { seen.add(t); b += im.width * im.height * 4 * 1.33; } } }); return [seen.size, Math.round(b / 1048576)]; };
  setInterval(() => {
    const mem = performance.memory, inf = renderer.info;
    let skinned = 0, own = 0; scene.traverse(o => { if (o.isSkinnedMesh) skinned++; if (o.name === 'own-rig-body') own++; });
    const res = performance.getEntriesByType('resource').filter(r => /\.(glb|ktx2|webp|png|jpg|bin)/.test(r.name)).sort((x, y) => y.decodedBodySize - x.decodedBodySize).slice(0, 6).map(r => r.name.split('/').slice(-2).join('/') + ':' + Math.round(r.decodedBodySize / 1024) + 'K');
    const ms = menuStage?.scene ? texBytes(menuStage.scene) : null;
    fetch('/__log', { method: 'POST', body: JSON.stringify({ t: Math.round((performance.now() - t0) / 1000), running, heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null, heapTotMB: mem ? Math.round(mem.totalJSHeapSize / 1048576) : null,
      geo: inf.memory.geometries, tex: inf.memory.textures, progs: inf.programs?.length, tris: inf.render.triangles, calls: inf.render.calls, skinned, own, sceneTex: texBytes(scene), menuTex: ms, emote: playerBodyCtl?.emoteId || null, res }) }).catch(() => {});
  }, 2000);
}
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
const hud = new HUD();
const lanTransport = new LanTransport();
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
// v1.9.4: cached DOM handles — these were looked up inside the per-frame / per-substep path
const touchSprintBtn = document.getElementById('touch-sprint');
// v1.9.4: the thumb pad's rect, cached for the length of a drag (a pointermove used to force a layout
// read 60-120 times a second). The cache is dropped when the layout, window or touch scale changes.
let movePadRect = null;
function invalidateMovePadRect() { movePadRect = null; }
const scopeOverlay = document.getElementById('scope-overlay');
const opticReticle = document.getElementById('optic-reticle');
const scopeBreath = document.getElementById('scope-breath');
let touchHoldBreath = false;
// Look sensitivity follows the zoom (scoped rifles) or eases a little in ADS.
function zoomSensitivityScale() {
  const w = weapon.current;
  if (w?.scoped) return THREE.MathUtils.lerp(1, (w.adsFov || 56) / 75, weapon.aimBlend);
  if (w?.optic && w.adsFov < 40) return THREE.MathUtils.lerp(1, Math.max(.45, w.adsFov / 60), weapon.aimBlend); // ACOG
  return 1 - .25 * weapon.aimBlend;
}
// v1.3 player-tuned ADS multiplier on top of the zoom-matched scale
function aimSensitivityScale() { return zoomSensitivityScale() * THREE.MathUtils.lerp(1, preferences.adsSensitivity, weapon.aimBlend); }
let crouchToggle = false;
let stepDistance = 0;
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
const numberFa = new Intl.NumberFormat('fa-IR', { useGrouping: false, maximumFractionDigits: 0 });

let preferenceStorage = null;
try { preferenceStorage = window.localStorage; } catch { /* Failures are reported at settlement. */ }
preferenceStorage = new ProgressStore(preferenceStorage);
try { preferenceStorage.read(); } catch { showError('اطلاعات ذخیره‌شده قابل خواندن نیست؛ برای جلوگیری از آسیب، بازنویسی نشد.'); }
// v1.4 killstreaks + skill card (chosen in the Loadout page)
let streakPrefs = loadStreakPrefs(preferenceStorage);
const streakTracker = new StreakTracker(streakPrefs.streaks);
let uavUntil = -1, strikeQueue = [];
// v1.4 daily challenges (coins at once, XP with the match result) + weapon XP summary
let matchWeaponKills = {};
let currentMatchId = null, retryMatchReward = null;
const preferences = loadSettings(preferenceStorage);
// v1.3 player card (name, avatar, frame, level/XP, career stats)
const playerCard = new PlayerCardUI({ storage: preferenceStorage, chip: document.getElementById('player-chip'), dialog: document.getElementById('player-card') });

// v0.3 main menu: tabs + loadout (weapon model & skin) + 3D operator stage.
let menuStage = null;
try { menuStage = new MenuStage(renderer, document.getElementById('start-screen')); }
catch (error) { console.warn('Menu stage disabled.', error); }
// Operator visuals are optional: the painted menu remains usable on failure.
bootDiagnostics.mark('menu-loading');
Promise.resolve(menuStage?.load()).then(() => { loadingReadiness.complete('menu'); bootDiagnostics.mark('menu-ready'); }, error => {
  loadingReadiness.fail('menu', error, { fallbackReady: true });
  bootDiagnostics.failure('menu-fallback', error, { fallbackReady: true });
});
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
// This is a read-only UI view. Only staged transactions may persist daily state.
const daily = new DailyChallenges({ getItem: key => preferenceStorage.getItem(key), setItem() {} });
const cosmeticSwatch = (s) => (s?.kind ? itemSwatch(s, SKIN_SWATCH, assetUrl) : SKIN_SWATCH(s));
const gunsmithStore = new GunsmithStore(preferenceStorage); // v1.2 attachments + weapon levels
weapon.setBuilds(gunsmithStore.builds);
const mainMenu = new MainMenu(document.getElementById('start-screen'), {
  storage: preferenceStorage,
  isOwned: (id) => debugFlags.has('allskins') || wallet.owns(id), // ?allskins = QA view only, never saved
  mythic: {
    level: (id) => wallet.mythicLevel(id),
    cards: () => wallet.cards,
    upgrade: (id) => { const l = wallet.upgradeMythic(id); if (l) { weapon.setFxLevels(wallet.levels); soundEffects.crateWin?.('mythic'); crateMenu?.updateCoins?.(); } return l; },
  },
  gunsmith: { store: gunsmithStore, onChange: () => weapon.setBuilds(gunsmithStore.builds) },
  onLoadoutChange: (loadout, slot) => {
    weapon.setFxLevels(wallet.levels);
    weapon.setLoadout(loadout);
    menuStage?.setWeapon(slot, loadout[slot].model, loadout[slot].skin, loadout[slot]);
  },
});
weapon.setFxLevels(wallet.levels);
weapon.setLoadout(mainMenu.loadout);
// Skins equipped before v0.7 stay unlocked (no one loses what they had).
for (const entry of Object.values(mainMenu.loadout)) if (entry?.skin) wallet.owned.add(entry.skin);
wallet.save();
mainMenu.renderLoadout();
const crateMenu = new CrateMenu(document.getElementById('start-screen'), {
  wallet,
  swatch: cosmeticSwatch,
  sound: {
    open: () => soundEffects.crateOpen(),
    tick: () => soundEffects.crateTick(),
    reveal: (r) => soundEffects.crateWin(r),
  },
  onWin: () => { mainMenu.renderLoadout(); operatorMenu.render(); },
  onEquip: (skin) => { if (getItem(skin.id)) { operatorMenu.equip(skin.id); mainMenu.showTab('operator'); } else mainMenu.equipSkin(skin.id); },
});
// v1.1 operator skins: lobby stage, third-person body and first-person arms.
const operatorMenu = new OperatorMenu(document.getElementById('start-screen'), {
  storage: preferenceStorage, swatch: SKIN_SWATCH, url: assetUrl,
  isOwned: (id) => debugFlags.has('allskins') || wallet.owns(id),
  level: () => levelFromXp(playerCard.profile.stats.xp).level,
  rules: () => getProgression().unlocks,
  onChange: (id) => { operatorPreview = null; applyOperatorLook(id, true); },
  onPreview: (id) => { operatorPreview = id; soundEffects.ui('choose'); menuStage?.setOperator(id); },
  onLocked: () => mainMenu.showTab('crates'),
  onEmote: (e) => { soundEffects.ui('choose'); menuStage?.playEmote(e.clip, e.loop); },
});
let operatorPreview = null; // a locked operator/skin being tried on in the lobby (never saved)
function applyOperatorLook(id = operatorMenu.skinId, fromMenu = false) {
  const skin = getOperatorSkin(id);
  if (fromMenu) soundEffects.ui('choose');
  menuStage?.setOperator(skin.id, { silent: !fromMenu });
  const glow = Object.values(skin.glow || {})[0]?.[0] ?? 0xffa640;
  weapon.setOperatorLook(armTint(skin.id), skin.killCounter ? glow : null);
  playerBodyCtl?.actor?.setOperatorSkin(skin.id, { team: 'ally', quality: graphicsTier, gear: graphicsTier !== 'low' });
}
if (debugFlags.get('operator')) operatorMenu.equip(debugFlags.get('operator')); // dev: ?operator=op-ghost
else applyOperatorLook();
const hudLayouts = new HudLayouts(preferenceStorage);
const applyHudLayout = () => {
  setTouchScale(preferences.touchScale); // the HUD editor applies layouts itself; it must agree
  applyLayout(hudLayouts.current, document, { touchScale: preferences.touchScale });
  invalidateMovePadRect?.(); // the thumb pad may have moved or resized (v1.9.4 cached rect)
};
applyHudLayout();
document.getElementById('hud-edit-btn')?.addEventListener('click', () => {
  const startScreen = document.getElementById('start-screen');
  startScreen.style.visibility = 'hidden';
  new HudEditor({ layouts: hudLayouts, isTouch: isTouchDevice, onClose: () => { startScreen.style.visibility = ''; } }).open();
});
mainMenu.onTab = (id) => {
  if (id !== 'operator' && operatorPreview) { operatorPreview = null; menuStage?.setOperator(operatorMenu.skinId, { silent: true }); operatorMenu.focus = operatorMenu.skinId; operatorMenu.render(); }
  menuStage?.setShowcase(id === 'loadout'); menuStage?.setSquadVisible(id !== 'operator' && id !== 'loadout'); };
// v1.6 squad: two teammates beside the operator in the lobby (name + level tags), and the post-match line-up
function lobbyMembers() {
  const level = levelFromXp(playerCard.profile.stats.xp).level;
  return lobbySquad({ count: 2, playerLevel: level, playerSkin: operatorMenu.skinId })
    .map(m => ({ ...m, levelText: preferences.lang === 'en' ? `Lv ${m.level}` : `سطح ${numberFa.format(m.level)}` }));
}
if (menuStage) {
  menuStage.setTagLayer(document.getElementById('squad-tags'));
  menuStage.setSquadVisible(true);
  void menuStage.setSquad(lobbyMembers(), 'lobby');
}
const postMatch = new PostMatchScreen(document.getElementById('post-match'), menuStage, { lang: () => preferences.lang, sound: () => soundEffects.ui('choose'), seconds: debugFlags.has('pmhold') ? 1e9 : undefined });
menuStage?.setWeapon('rifle', mainMenu.loadout.rifle.model, mainMenu.loadout.rifle.skin, mainMenu.loadout.rifle);
const lookSlider = document.getElementById('look-sensitivity');
const lookLabel = document.getElementById('sensitivity-value');
const reduceMotion = document.getElementById('reduce-motion');
const showStats = document.getElementById('show-stats');
const showRadar = document.getElementById('show-radar');
const graphicsSelect = document.getElementById('graphics-quality');
const fpsCapSelect = document.getElementById('fps-cap');
const dynamicResToggle = document.getElementById('dynamic-resolution');
const perfStats = document.getElementById('perf-stats');
const performanceMeter = new PerformanceMeter();
// v1.9: a rolling frame-time history, so a player can send real numbers instead of "it is laggy"
const perfReport = new PerfReport();
/** Everything a maintainer needs besides the frame times themselves. */
function perfContext() {
  let device = '';
  try {
    const render = String(gpu?.renderer || '').slice(0, 60);
    device = [render, `DPR ${(window.devicePixelRatio || 1).toFixed(2)}`, `cores ${navigator.hardwareConcurrency || 0}`].filter(Boolean).join(' · ');
  } catch { device = ''; }
  return {
    mode: (() => { try { return MODE_CARDS.find((m) => m.id === activeMode)?.fa || activeMode; } catch { return ''; } })(),
    bots: (() => { try { return enemyMgr.enemies.filter((e) => e.alive).length; } catch { return null; } })(),
    tier: (() => { try { return graphicsTier; } catch { return ''; } })(),
    calls: (() => { try { return renderer.info.render.calls; } catch { return null; } })(),
    triangles: (() => { try { return renderer.info.render.triangles; } catch { return null; } })(),
    pixelRatio: (() => { try { return renderer.getPixelRatio(); } catch { return null; } })(),
    resolution: `${window.innerWidth}×${window.innerHeight}`,
    device,
  };
}
let perfHold = 0, copyTimer = 0;
perfStats?.addEventListener('click', async () => {
  const text = perfReport.text(perfContext());
  let copied = false;
  try { await navigator.clipboard?.writeText(text); copied = true; } catch { copied = false; }
  perfStats.dataset.copied = copied ? '1' : '0';
  clearTimeout(copyTimer);
  // the ticker below rewrites this box once a second; keep the confirmation on screen while it means something
  copyTimer = setTimeout(() => { perfStats.dataset.copied = '0'; }, 3000);
  if (!copied) { // no clipboard permission (some browsers): show it so it can be read off the screen
    perfHold = performance.now() + 12000;
    perfStats.textContent = text;
    perfStats.style.whiteSpace = 'normal';
    perfStats.style.maxWidth = '92vw';
    perfStats.style.pointerEvents = 'auto';
  }
});
const touchScaleSlider = document.getElementById('touch-scale'), touchScaleLabel = document.getElementById('touch-scale-value');
const optimizeButton = document.getElementById('optimize-btn'), optimizeNote = document.getElementById('optimize-note');
// v1.3 settings: ADS sensitivity, FOV, colour-blind palette, language
const adsSlider = document.getElementById('ads-sensitivity'), adsLabel = document.getElementById('ads-sensitivity-value');
const fovSlider = document.getElementById('fov-setting'), fovLabel = document.getElementById('fov-value');
const colorblindSelect = document.getElementById('colorblind-mode'), langSelect = document.getElementById('lang-select');
// v1.7 mobile aiming settings
const aimAssistToggle = document.getElementById('aim-assist'), fireModeSelect = document.getElementById('fire-mode');
const gyroSelect = document.getElementById('gyro-mode'), gyroSlider = document.getElementById('gyro-sensitivity'), gyroLabel = document.getElementById('gyro-sensitivity-value');
aimAssistToggle?.addEventListener('change', () => { preferences.aimAssist = aimAssistToggle.checked; saveSettings(preferenceStorage, preferences); });
fireModeSelect?.addEventListener('change', () => { preferences.fireMode = fireModeSelect.value; saveSettings(preferenceStorage, preferences); });
gyroSelect?.addEventListener('change', () => { preferences.gyro = gyroSelect.value; saveSettings(preferenceStorage, preferences); syncGyroListener(); displayPreferences(); });
gyroSlider?.addEventListener('input', () => { preferences.gyroSensitivity = Number(gyroSlider.value) / 100; saveSettings(preferenceStorage, preferences); displayPreferences(); });
function applyFov() {
  weapon.baseFov = worldVerticalFov(camera.aspect, preferences.fov);
  if (!weapon.aimBlend) { camera.fov = weapon.baseFov; camera.updateProjectionMatrix(); }
}
function applyPalette() {
  const pal = PALETTES[preferences.colorblind] || PALETTES.off;
  const st = document.documentElement.style;
  st.setProperty('--enemy', pal.enemy); st.setProperty('--ally', pal.ally); st.setProperty('--kill', pal.kill);
  document.body.dataset.colorblind = preferences.colorblind;
  applyAccessibility(preferences, document);
  if (radar) { radar.enemyColor = pal.enemy; radar.allyColor = pal.ally; }
}
adsSlider?.addEventListener('input', () => {
  preferences.adsSensitivity = Number(adsSlider.value) / 100; saveSettings(preferenceStorage, preferences); displayPreferences();
});
fovSlider?.addEventListener('input', () => {
  preferences.fov = Number(fovSlider.value); saveSettings(preferenceStorage, preferences); applyFov(); displayPreferences();
});
colorblindSelect?.addEventListener('change', () => {
  preferences.colorblind = colorblindSelect.value; saveSettings(preferenceStorage, preferences); applyPalette();
});
langSelect?.addEventListener('change', () => {
  preferences.lang = langSelect.value; saveSettings(preferenceStorage, preferences);
  location.reload(); // the static texts are translated once at boot
});
function displayPreferences() {
  if (adsSlider) { adsSlider.value = String(Math.round(preferences.adsSensitivity * 100)); adsLabel.textContent = `${numberFa.format(preferences.adsSensitivity * 100)}٪`; }
  if (fovSlider) { fovSlider.value = String(preferences.fov); fovLabel.textContent = `${numberFa.format(preferences.fov)}°`; }
  if (colorblindSelect) colorblindSelect.value = preferences.colorblind;
  if (langSelect) langSelect.value = preferences.lang;
  if (aimAssistToggle) aimAssistToggle.checked = preferences.aimAssist;
  if (fireModeSelect) fireModeSelect.value = preferences.fireMode;
  if (gyroSelect) gyroSelect.value = preferences.gyro;
  if (gyroSlider) { gyroSlider.value = String(Math.round(preferences.gyroSensitivity * 100)); gyroLabel.textContent = `${numberFa.format(preferences.gyroSensitivity * 100)}٪`; gyroSlider.closest('label').style.display = preferences.gyro === 'off' ? 'none' : ''; }
  lookSlider.value = String(Math.round(preferences.lookSensitivity * 100));
  lookLabel.textContent = `${numberFa.format(preferences.lookSensitivity * 100)}٪`;
  reduceMotion.checked = preferences.reduceMotion;
  showStats.checked = preferences.showStats;
  showRadar.checked = preferences.showRadar;
  if (graphicsSelect) graphicsSelect.value = preferences.graphics;
  if (fpsCapSelect) fpsCapSelect.value = String(preferences.fpsCap);
  if (dynamicResToggle) dynamicResToggle.checked = preferences.dynamicResolution;
  if (touchScaleSlider) { touchScaleSlider.value = String(Math.round(preferences.touchScale * 100)); touchScaleLabel.textContent = `${numberFa.format(Math.round(preferences.touchScale * 100))}٪`; }
  const detected = document.getElementById('graphics-detected');
  if (detected) detected.textContent = '· ' + ({ low: 'کم', medium: 'متوسط', high: 'زیاد' })[graphicsTier];
  document.body.classList.toggle('radar-off', !preferences.showRadar);
  syncAccessibility();
  syncMutators?.();
}
const syncAccessibility = bindAccessibilityControls({ preferences, storage: preferenceStorage, saveSettings, doc: document, numberFa });
const syncMutators = bindMutatorControls({ preferences, storage: preferenceStorage, saveSettings, doc: document });
touchScaleSlider?.addEventListener('input', () => { preferences.touchScale = Number(touchScaleSlider.value) / 100; saveSettings(preferenceStorage, preferences); displayPreferences(); applyHudLayout(); });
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
if (debugFlags.has('firemode')) { const v = debugFlags.get('firemode') === 'manual' ? 'manual' : 'auto'; devOverrides.fireMode = { dev: v, stored: preferences.fireMode }; preferences.fireMode = v; } // dev: ?firemode=auto (not saved)
if (debugFlags.has('lang')) { const v = debugFlags.get('lang') === 'en' ? 'en' : 'fa'; devOverrides.lang = { dev: v, stored: preferences.lang }; preferences.lang = v; } // dev: ?lang=en (not saved)
if (debugFlags.has('colorblind')) { const v = debugFlags.get('colorblind') || 'deutan'; devOverrides.colorblind = { dev: v, stored: preferences.colorblind }; preferences.colorblind = v; applyPalette(); }
translatePage(document, preferences.lang);
if (preferences.lang === 'en') { const l = document.getElementById('map-current-label'); if (l) l.textContent = '— ' + (MAPS.find(m => m.id === currentMapId)?.en || ''); }
applyHighGraphics(tierPreset().hdri);
const botDifficultySelect = document.getElementById('bot-difficulty');
if (botDifficultySelect) {
  botDifficultySelect.value = preferences.botDifficulty;
  botDifficultySelect.addEventListener('change', () => {
    preferences.botDifficulty = botDifficultySelect.value; saveSettings(preferenceStorage, preferences);
    enemyMgr.botDifficulty = preferences.botDifficulty;
  });
}
// Switching tier live: pixel ratio, shadow mode and HDRI change at once
// (materials recompile once); the skyline follows on the next map load.
function applyGraphicsTier() {
  graphicsTier = resolveTier(preferences.graphics, { ...gpu, touch: gpu.touch || isTouchDevice });
  enemyMgr.graphicsTier = graphicsTier;
  explosionFx.tier = graphicsTier; world.grassField?.setTier?.(graphicsTier);
  const p = tierPreset();
  dynamicRes.min = p.minScale; dynamicRes.reset();
  applyPixelRatio();
  const wantShadows = p.shadows !== 'off';
  if (renderer.shadowMap.enabled !== wantShadows) {
    renderer.shadowMap.enabled = wantShadows;
    scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  }
  renderer.shadowMap.type = p.shadows === 'dynamic' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = p.shadows === 'dynamic';
  scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow && o.shadow.mapSize.x !== p.shadowMap) { o.shadow.mapSize.set(p.shadowMap, p.shadowMap); o.shadow.map?.dispose(); o.shadow.map = null; } });
  renderer.shadowMap.needsUpdate = true;
  preferences.highGraphics = p.hdri;
  applyHighGraphics(p.hdri);
  displayPreferences();
}
graphicsSelect?.addEventListener('change', () => {
  preferences.graphics = graphicsSelect.value; saveSettings(preferenceStorage, preferences); applyGraphicsTier();
});
fpsCapSelect?.addEventListener('change', () => {
  preferences.fpsCap = Number(fpsCapSelect.value); saveSettings(preferenceStorage, preferences);
  frameLimiter.set(preferences.fpsCap); dynamicRes.target = preferences.fpsCap || 60; dynamicRes.reset(dynamicRes.scale);
});
dynamicResToggle?.addEventListener('change', () => {
  preferences.dynamicResolution = dynamicResToggle.checked; saveSettings(preferenceStorage, preferences);
  dynamicRes.enabled = preferences.dynamicResolution; dynamicRes.reset(); applyPixelRatio();
});
lookSlider.addEventListener('input', () => {
  preferences.lookSensitivity = Math.max(.5, Math.min(1.8, Number(lookSlider.value) / 100));
  displayPreferences(); saveSettings(preferenceStorage, preferences);
});
reduceMotion.addEventListener('change', () => { preferences.reduceMotion = reduceMotion.checked; saveSettings(preferenceStorage, preferences); applyAccessibility(preferences, document); });
showRadar.addEventListener('change', () => {
  preferences.showRadar = showRadar.checked; saveSettings(preferenceStorage, preferences);
  displayPreferences();
});
const musicToggle = document.getElementById('music-toggle');
const announcerToggle = document.getElementById('announcer-toggle');
if (musicToggle) {
  musicToggle.checked = preferences.music;
  soundEffects.setMusicEnabled(preferences.music);
  musicToggle.addEventListener('change', () => {
    preferences.music = musicToggle.checked; saveSettings(preferenceStorage, preferences);
    soundEffects.setMusicEnabled(preferences.music);
    if (preferences.music && !running) void soundEffects.unlock().then(() => {
      if (!running && startScreen.style.display !== 'none' && preferences.music) soundEffects.music('menu');
    }).catch(() => {});
  });
}
const goreSelect = document.getElementById('gore-level');
if (goreSelect) {
  goreSelect.value = preferences.gore;
  goreSelect.addEventListener('change', () => { preferences.gore = goreSelect.value; saveSettings(preferenceStorage, preferences); });
}
if (announcerToggle) {
  announcerToggle.checked = preferences.announcer;
  announcerToggle.addEventListener('change', () => { preferences.announcer = announcerToggle.checked; saveSettings(preferenceStorage, preferences); });
}
showStats.addEventListener('change', () => {
  preferences.showStats = showStats.checked; saveSettings(preferenceStorage, preferences);
  performanceMeter.reset(); perfStats.textContent = '';
  if (!preferences.showStats) perfStats.style.display = 'none';
});

function updateHud() {
  hud.update(player, weapon, {
    mode: activeMode,
    kills: enemyMgr.kills,
    wave: enemyMgr.wave,
    remainingCount: enemyMgr.remainingCount,
    waveIntermission: enemyMgr.waveIntermission,
    online: lanRole !== null,
    gg: activeMode === 'gungame' ? { level: gunGame.level, levels: GUN_LADDER.length, tierKills: gunGame.tierKills, tierNeed: gunGame.tier.kills, leader: gunGame.leader } : null,
    snd: activeMode === 'snd' && snd && enemyMgr.snd ? sndHudStats() : null,
    team: isTeamMode(activeMode) && teamState && enemyMgr.team ? teamHudStats() : null,
    ffa: activeMode === 'ffa' && ffaState && enemyMgr.ffa ? ffaState.stats('player') : null,
    br: activeMode === 'br' ? brRuntime.hudStats() : null,
    playerCount: lanRole === 'host' ? lanPeers.size + 1 : remotePlayerStates.size,
  });
  hud.updateTactical({ grenades: grenades.count, stamina: stamina.value, staminaLocked: stamina.locked, sprinting: stamina.sprinting });
}

// ---------- Explosions (grenades + barrels) ----------
// Original implementation; the sample APK only contributed the system list.
function sendEnemyDamage(enemy, amount) {
  if (lanRole !== 'client' || !Number.isInteger(enemy.netId)) return;
  // The host rejects single messages above 75 damage, so large blasts are split.
  let remaining = amount;
  while (remaining > 0.01) {
    const part = Math.min(75, remaining);
    remaining -= part;
    void lanTransport.send({ type: 'damage', enemyId: enemy.netId, amount: part }).catch(() => {});
  }
}

function triggerExplosion(position, { radius = 6, maxDamage = 120, source = 'grenade', barrel = null, selfDamage = true } = {}) {
  enemyMgr.hearAt(position, 'explosion');   // v1.8: an explosion is heard from much farther away
  explosionFx.spawn(position, radius);
  soundEffects.explosion(position, camera.position, { colliders: world.colliders });
  const playerDistance = camera.position.distanceTo(position);
  cameraShake = Math.max(cameraShake, Math.max(0, 1 - playerDistance / (radius * 3.2)));
  const candidates = [];
  for (const enemy of enemyMgr.enemies) {
    if (!enemy.alive || enemy.team === 'ally') continue; // v1.3: no friendly fire in S&D
    const p = enemy.group.position;
    candidates.push({ kind: 'enemy', enemy, alive: true, position: { x: p.x, y: 1, z: p.z } });
  }
  for (const other of barrels.barrels) {
    if (other === barrel || !other.alive || other.fuse >= 0) continue;
    candidates.push({ kind: 'barrel', barrel: other, alive: true, position: other.position });
  }
  if (player.alive && selfDamage) candidates.push({ kind: 'player', alive: true, position: { x: camera.position.x, y: 1.2, z: camera.position.z } });
  const hits = collectExplosionHits(position, radius, maxDamage, candidates, world.colliders);
  let hitEnemy = false, killed = false;
  for (const { candidate, amount } of hits) {
    if (candidate.kind === 'enemy') {
      candidate.enemy.takeDamage(amount);
      sendEnemyDamage(candidate.enemy, amount);
      hitEnemy = true;
      killed ||= candidate.enemy.alive === false;
    } else if (candidate.kind === 'barrel') {
      barrels.blastDamage(candidate.barrel, amount);
    } else if (candidate.kind === 'player') {
      // Self-damage is reduced so a close grenade hurts without being an instant loss.
      player.damage(Math.min(45, amount * 0.5), position);
    }
  }
  if (hitEnemy) { hud.showHit({ killed }); soundEffects.hit(); }
  if (isTouchDevice && navigator.vibrate && playerDistance < radius * 2.5) navigator.vibrate(60);
  updateHud();
  return hits;
}

function throwGrenade() {
  if (!canPlayerAttack()) return;
  if (!grenades.throwFrom(camera, player.vel)) {
    if (grenades.count <= 0) soundEffects.emptyGrenade();
    return;
  }
  soundEffects.grenadeThrow();
  updateHud();
}

updateHud();
weapon.onHit = (info) => {
  if (info.killed && pendingKills.length) {
    for (const enemy of pendingKills) creditKill(enemy, { headshot: info.headshot });
    pendingKills = [];
  }
  hud.showHit(info);
  soundEffects.hit(info.headshot, info.killed);
  if (running) matchStats.hit(!!info.headshot);
};
weapon.onShot = (id) => {
  player.breakShield(); // v1.9.4: shooting forfeits spawn protection
  soundEffects.shot(id, weapon.loadout?.[id]?.model, !!weapon.current?.quiet);
  if (weapon.maxAmmo >= 6 && weapon.ammo > 0 && weapon.ammo <= 3) soundEffects.lowAmmoTick(weapon.ammo);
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
weapon.onReload = (id) => soundEffects.reload(id, weapon.current?.reload, weapon.loadout?.[id]?.model);
// v1.1.2 template handling sounds: draw/ready on switch, sights up/down on ADS.
weapon.onSwitch = (id) => { if (running) soundEffects.ready(id, weapon.loadout?.[id]?.model); };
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
  enemyMgr.hearAt(from, 'shot');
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
  grenades.throwAt(plan.from, plan.vel, { fuse: plan.fuse });
};
// ---------- Combat feedback (kill feed, points, streaks, wave banners) ----------
const scoreKeeper = new ScoreKeeper();
const matchStats = new MatchStats(); // v1.6 full results: K/D per player, accuracy, headshot %
const combatFeed = new CombatFeedView(document);
let pendingKills = [];
// EnemyManager netId is stable across respawns and LAN snapshots; labels are not IDs.
const statsActor = e => e?.sndName ? { id: `bot:${e.netId}`, name: e.sndName, team: e.team } : null;
let remoteDamage = false; // LAN teammate damage: not our kill
function creditKill(enemy, { headshot = false, explosion = false } = {}) {
  const victim = enemy.kind === 'bot' ? 'bot' : (enemy.role || 'walker');
  const result = scoreKeeper.kill({ time: enemyMgr.elapsed || 0, victim, headshot, explosion });
  matchStats.playerKill(statsActor(enemy), { points: result.points, headshot });
  combatFeed.kill(result, weapon.name, { headshot, explosion });
  if (usesStreaks(activeMode) && !lanRole) streakEarned(streakTracker.onKill(scoreKeeper.streak));
  dailyEvent('kill'); if (headshot) dailyEvent('headshot'); if (enemy.kind === 'zombie') dailyEvent('zombie');
  dailyEvent('chain', scoreKeeper.streak);
  { const m = weapon.loadout?.[weapon.current?.id]?.model; if (m && !explosion) matchWeaponKills[m] = (matchWeaponKills[m] || 0) + 1; }
  combatFeed.setScore(scoreKeeper.score);
  const line = preferences.announcer ? announcerLine({ chain: scoreKeeper.chain, headshot, firstBlood: scoreKeeper.kills === 1 }) : null;
  if (!(line && soundEffects.announce(line, { force: scoreKeeper.chain >= 3 })) && (result.streakName || (result.chainName && result.chainName !== 'دوبل کیل'))) soundEffects.tone(520, 0.22, 'sawtooth', 0.05, 1040);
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
  weapon.setGunGameTier(tierLoadout(mainMenu.loadout, tier), tier.slot);
  syncTouchAimButton();
  updateHud();
}
function gunGameKill() {
  if (gameOver || gunGame.finished) return;
  const r = gunGame.playerKill();
  if (r.won) { queueMicrotask(() => { if (!gameOver) endGame({ gg: 'win' }); }); return; }
  if (r.promoted) {
    dailyEvent('gglevel');
    soundEffects.tone(660, 0.12, 'triangle', 0.07, 1320);
    combatFeed.showBanner(gunGame.isFinal ? 'سلاح آخر!' : `سلاح ${numberFa.format(gunGame.level + 1)} از ${numberFa.format(GUN_LADDER.length)}`, ggTierName(r.tier), gunGame.isFinal ? 'streak' : 'clear');
    ggEquip();
  }
  updateHud();
}
function gunGameDeath() {
  soundEffects.death();
  const attacker = enemyMgr.lastAttacker;
  const r = gunGame.playerDied(Number.isInteger(attacker?.slot) ? attacker.slot : null);
  scoreKeeper.died();
  clearInput(); weapon.setTrigger(false);
  if (r?.won) { endGame({ gg: 'lose' }); return; }
  document.body.classList.add('gg-dead');
  combatFeed.showBanner('کشته شدی', r ? `${r.bot.name} رفت سلاح ${numberFa.format(r.bot.level + 1)}` : 'بازگشت به میدان…', 'wave');
  ggRespawn = GG_RESPAWN_DELAY;
  updateHud();
}
function gunGameRespawn() {
  const bots = enemyMgr.enemies.filter(e => e.alive).map(e => e.group.position);
  const points = [world.playerSpawn, ...world.enemySpawns];
  const p = pickRespawn(points, bots);
  const spawn = new THREE.Vector3(p.x, world.playerSpawn.y, p.z);
  player.reset(spawn, openYaw(p, world.colliders)); // face open ground, roughly towards the middle
  document.body.classList.remove('gg-dead');
  ggEquip();
}
function updateGunGame(dt) {
  if (ggRespawn > 0) { ggRespawn -= dt; if (ggRespawn <= 0) { ggRespawn = 0; gunGameRespawn(); } }
  const r = gunGame.update(dt);
  if (r?.won) { endGame({ gg: 'lose' }); return; }
  if (r && r.bot.level === GUN_LADDER.length - 1) combatFeed.showBanner(`${r.bot.name} به سلاح آخر رسید!`, 'عجله کن', 'wave');
  if (r) updateHud();
}
// ---------- v1.3 zone name under the radar (maps with named areas) ----------
const zoneEl = document.getElementById('zone-label'), radarEl = document.getElementById('radar');
radarEl?.addEventListener('click', (e) => { if (activeMode === 'br' && running && !gameOver) { e.preventDefault(); e.stopPropagation(); brRuntime.toggleMap({ requestLock: () => !isTouchDevice && requestGamePointerLock() }); } });
const ambience = new Ambience(soundEffects); // v1.4 per-map ambient audio
let ambiencePaused = false, matchAudioEpoch = 0;
// Use the same match lifecycle token that protects delayed audio. A timeout
// from an abandoned match must never announce inside its replacement.
function scheduleMatchEffect(callback, delay) {
  const epoch = matchAudioEpoch;
  return setTimeout(() => {
    if (epoch === matchAudioEpoch && !gameOver) callback();
  }, delay);
}
let zoneTimer = 0, zoneName = null, currentIndoor = 0; // v1.8.17: how enclosed the player is right now
document.body.classList.toggle('has-zone', !!world.zoneAt);
function updateZoneLabel(dt) {
  if (!zoneEl || !world.zoneAt) return;
  zoneTimer -= dt; if (zoneTimer > 0) return;
  zoneTimer = .25;
  { const v = world.indoor ?? indoorLevel(world.zoneAt(camera.position.x, camera.position.z)); currentIndoor = v; soundEffects.setIndoor(v); ambience.setIndoor(v); } // v1.4 reverb + muffled ambience
  const name = preferences.showRadar ? world.zoneAt(camera.position.x, camera.position.z) : null;
  if (name !== zoneName) { zoneName = name; zoneEl.textContent = name || ''; zoneEl.classList.toggle('on', !!name); }
  if (name && radarEl) { // follow the radar (it can be moved in the HUD editor)
    const r = radarEl.getBoundingClientRect();
    zoneEl.style.left = `${Math.round(r.left + r.width / 2)}px`; zoneEl.style.top = `${Math.round(r.bottom + 3)}px`;
  }
}
// ---------- v1.4 daily challenges ----------
function dailyEvent(ev, amount = 1) {
  const result = dailyJournal.submit(ev, amount, Date.now());
  displayDailyRecovery(result); drawDaily();
  if (!result.ok && running) pauseGame();
}
function displayDailyRecovery(result) {
  if (result.ok || result.completed?.length) {
    Object.assign(wallet, new Wallet(preferenceStorage)); daily.load();
    crateMenu.updateCoins();
    for (const c of result.completed || []) {
      setTimeout(() => combatFeed.showBanner('چالش روزانه انجام شد!', `${c.text} · +${numberFa.format(c.coins)} ◈`, 'streak'), 700);
      soundEffects.tone(990, .2, 'triangle', .07, 1480);
    }
  }
  const status = document.getElementById('daily-save-status');
  if (status) {
    status.hidden = result.ok;
    const text = status.querySelector('p');
    if (text) text.textContent = dailyJournal.volatile.length
      ? 'ذخیره رد شد؛ بخشی از رویدادها فقط در حافظه است. پیش از خروج دوباره تلاش کن. Unsaved events: retry before leaving.'
      : 'رویدادها در صف بازیابی ذخیره‌اند؛ ثبت جایزه هنوز کامل نشده است. Recovery pending: retry save.';
  }
}
function recoverDailyProgress() {
  const result = dailyJournal.recover(); displayDailyRecovery(result); drawDaily(); return result.ok;
}
document.getElementById('daily-save-retry')?.addEventListener('click', recoverDailyProgress);
displayDailyRecovery(bootDailyRecovery);
const dailyEl = document.getElementById('daily-panel');
const drawDaily = () => renderDaily(dailyEl, daily, (n) => numberFa.format(n));
drawDaily();
/** "M4 · level 3 (12/15)" for the weapons used this match. */
const weaponXpSummary = () => weaponXpSummaryText(matchWeaponKills, gunsmithStore, numberFa);
// ---------- v1.4 killstreaks ----------
const streakBtn = document.getElementById('streak-btn');
function updateStreakButton() {
  if (!streakBtn) return;
  const id = usesStreaks(activeMode) && !lanRole ? streakTracker.next : null, s = id && getStreak(id);
  streakBtn.hidden = !s;
  if (s) { streakBtn.querySelector('span').textContent = s.icon; streakBtn.querySelector('small').textContent = s.name; streakBtn.dataset.count = streakTracker.ready.length > 1 ? numberFa.format(streakTracker.ready.length) : ''; }
}
function streakEarned(ids) {
  for (const id of ids) {
    const s = getStreak(id);
    combatFeed.showBanner(`${s.name} آماده است`, isTouchDevice ? 'دکمهٔ بالا-راست را بزن' : 'کلید ۵', 'streak');
    soundEffects.tone(880, .16, 'triangle', .07, 1320);
  }
  if (ids.length) updateStreakButton();
}
/** Point the crosshair is on (ground or the first collider), max 70 m. */
function aimPoint() {
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const p = camera.position.clone();
  for (let d = 0; d < 70; d += .5) {
    p.addScaledVector(dir, .5);
    if (p.y <= 0) return { x: p.x, z: p.z };
    for (const b of world.colliders) if (p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ && p.y < b.maxY && p.y > (b.minY || 0)) return { x: p.x - dir.x, z: p.z - dir.z };
  }
  return { x: camera.position.x + dir.x * 25, z: camera.position.z + dir.z * 25 };
}
function useStreak() {
  if (!running || gameOver || !usesStreaks(activeMode) || player.alive === false) return;
  const id = streakTracker.use(); if (!id) return;
  dailyEvent('streak');
  const s = getStreak(id), now = enemyMgr.elapsed;
  if (id === 'resupply') {
    weapon.refill(); grenades.count = Math.max(grenades.count, 4); player.health = player.maxHealth;
    soundEffects.pickup();
  } else if (id === 'uav') {
    uavUntil = now + s.duration;
    soundEffects.tone(420, .5, 'sine', .05, 840);
  } else if (id === 'airstrike') {
    const t = aimPoint();
    airstrikePoints(t, camera.rotation.y).forEach((q, i) => strikeQueue.push({ at: now + 2.2 + i * .22, x: q.x, z: q.z }));
    soundEffects.noise?.(2.4, .07, 700);
  } else if (id === 'barrage') {
    const targets = enemyMgr.enemies.filter(e => e.alive && e.team !== 'ally').sort(() => Math.random() - .5).slice(0, 3);
    targets.forEach((e, k) => { for (let i = 0; i < 3; i++) strikeQueue.push({ at: now + 2.5 + k * 1.1 + i * .25, follow: e, ox: (Math.random() - .5) * 3, oz: (Math.random() - .5) * 3 }); });
    soundEffects.noise?.(1.6, .06, 500);
  }
  combatFeed.showBanner(s.name, id === 'airstrike' ? 'هواپیما در راه است' : id === 'barrage' ? 'توپخانه شلیک کرد' : s.text, 'streak');
  updateStreakButton(); updateHud();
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
if (streakBtn) streakBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); useStreak(); });
addEventListener('keydown', (e) => { if (e.code === 'Digit5' && running) useStreak(); });
{
  const menuEl = document.getElementById('streak-menu');
  const draw = () => renderStreakMenu(menuEl, streakPrefs, (p) => { streakPrefs = normalizeStreakPrefs(p); saveStreakPrefs(preferenceStorage, streakPrefs); draw(); }, (n) => numberFa.format(n));
  draw();
}
// ---------- v1.9.4 spawn protection ----------
// Armed wherever the player is placed on the map. Walking away from the spawn point or firing ends
// it early (see src/player/SpawnShield.js), so it protects a spawn, not a camping spot.
const spawnShieldEl = document.getElementById('spawn-shield');
let spawnShieldPaint = -1;
function armPlayerShield(duration = SPAWN_SHIELD.duration) {
  armSpawnShield(player.shield, camera.position, duration);
  spawnShieldPaint = -1;
  if (running) combatFeed.showBanner('محافظت تولد', `${numberFa.format(SPAWN_SHIELD.duration)} ثانیه مصونیت — با شلیک یا حرکت تمام می‌شود`, 'streak');
}
function paintPlayerShield(dt) {
  const shield = player.shield;
  if (!running || !shieldFraction(shield)) {
    if (spawnShieldPaint !== 0) { spawnShieldPaint = 0; spawnShieldEl?.classList.remove('on'); spawnShieldEl?.style.setProperty('--shield', '0'); }
    return;
  }
  const fraction = shieldFraction(shield);
  if (Math.abs(fraction - spawnShieldPaint) < .02) return; // the CSS transition does the smoothing
  spawnShieldPaint = fraction;
  spawnShieldEl?.style.setProperty('--shield', fraction.toFixed(3));
  spawnShieldEl?.classList.add('on');
}

// ---------- v1.4 Team Deathmatch / Domination ----------
function ensureTeamLayout() {
  if (teamLayout) return teamLayout;
  const nav = enemyMgr.navigation, half = world.bounds;
  const spawns = teamSpawns(world, nav);
  teamLayout = { ...spawns, flags: pickFlagSpots(nav, half, world.flagSpots), hills: pickHillSpots(nav, half, spawns) };
  return teamLayout;
}
function teamStartOptions() { return { state: teamState, layout: ensureTeamLayout() }; }
function teamPlacePlayer(spot = null) {
  const p = spot || teamLayout.ally[0];
  player.reset(new THREE.Vector3(p.x, world.playerSpawn.y, p.z), 0) // allies spawn on +z and look toward -z;
  player.health = player.maxHealth;
  armPlayerShield();
  document.body.classList.remove('gg-dead');
}
function teamPlayerDied() {
  soundEffects.death();
  scoreKeeper.died();
  clearInput(); weapon.setTrigger(false);
  const by = enemyMgr.lastAttacker;
  matchStats.playerDied(statsActor(by));
  if (teamState.addKill('enemy')) updateHud();
  combatFeed.botKill(by?.sndName || 'دشمن', 'تو', { killerAlly: false });
  document.body.classList.add('gg-dead');
  combatFeed.showBanner('کشته شدی', `بازگشت تا ${numberFa.format(TEAM.respawn)} ثانیه`, 'wave');
  teamRespawn = TEAM.respawn;
  updateHud();
}
function teamRespawnPlayer() {
  const threats = enemyMgr.enemies.filter(e => e.alive && e.team === 'enemy').map(e => e.group.position);
  let best = teamLayout.ally[0], bd = -1;
  for (const p of teamLayout.ally) { const d = threats.length ? Math.min(...threats.map(t => Math.hypot(t.x - p.x, t.z - p.z))) : 99; if (d > bd) { bd = d; best = p; } }
  teamPlacePlayer(best);
  // A team respawn must use the player's saved selection, not transient state.
  weapon.setLoadout(mainMenu.loadout, { deferViewBuild: true });
  weapon.reset(); weapon.setTrigger(false); grenades.reset();
}
function teamHudStats() {
  const s = teamState;
  return { mode: s.mode, us: s.score.ally, them: s.score.enemy, limit: s.cfg.scoreLimit, phase: s.phase, timer: s.phase === 'prep' ? s.timer : s.clock,
    flags: s.flags.map(f => ({ name: f.name, owner: f.owner, progress: f.progress, contested: f.contested })),
    dead: teamRespawn > 0 ? teamRespawn : 0, hillClock: s.mode === 'hp' ? s.hillClock : 0 };
}
function teamAnnounce() {
  const sub = teamState.mode === 'dom' ? `پرچم‌های A، B و C را بگیر · تا ${numberFa.format(DOM.scoreLimit)} امتیاز`
    : teamState.mode === 'hp' ? `منطقه را نگه دار؛ هر ثانیه یک امتیاز · هر ${numberFa.format(HP.rotate)} ثانیه جابه‌جا می‌شود · تا ${numberFa.format(HP.scoreLimit)}`
    : `اولین تیم با ${numberFa.format(TDM.scoreLimit)} حذف برنده است`;
  combatFeed.showBanner(`${TEAM_LABEL[teamState.mode]} · ۴ در برابر ۴`, sub, 'wave');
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
    // v1.5 Hardpoint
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
function teamRadarMarks() {
  const col = { ally: '#3fa9ff', enemy: '#ff4a3d' };
  return teamState.flags.map(f => ({ x: f.x, z: f.z, label: f.name, color: f.contested ? '#ffc04a' : col[f.owner] || '#e8e2d0' }));
}
// ---------- v1.8 Free-for-all ----------
function ensureFfaLayout() {
  if (ffaLayout) return ffaLayout;
  const nav = enemyMgr.navigation;
  const spawns = teamSpawns(world, nav);
  const all = [];
  for (const p of [...spawns.ally, ...spawns.enemy]) {
    if (all.every(a => Math.hypot(a.x - p.x, a.z - p.z) > 4)) all.push({ x: p.x, z: p.z });
  }
  ffaLayout = { spawns: all, flags: pickFlagSpots(nav, world.bounds, world.flagSpots), centre: { x: 0, z: 0 } };
  return ffaLayout;
}
function ffaStartOptions() { return { state: ffaState, layout: ensureFfaLayout() }; }
function ffaPlacePlayer(spot = null) {
  const p = spot || ensureFfaLayout().spawns[0] || { x: 0, z: 0 };
  player.reset(new THREE.Vector3(p.x, world.playerSpawn.y, p.z), 0);
  player.health = player.maxHealth;
  armPlayerShield();
  document.body.classList.remove('gg-dead');
}
function ffaThreats() {
  const list = enemyMgr.enemies.filter(e => e.alive).map(e => e.group.position);
  return list;
}
function ffaPlayerDied() {
  soundEffects.death();
  scoreKeeper.died();
  clearInput(); weapon.setTrigger(false);
  const by = enemyMgr.lastAttacker;
  matchStats.playerDied(statsActor(by));
  if (ffaState && by?.ffaId) ffaState.addKill(by.ffaId, 'player');
  combatFeed.botKill(by?.sndName || 'دشمن', 'تو', { killerAlly: false });
  document.body.classList.add('gg-dead');
  combatFeed.showBanner('کشته شدی', `بازگشت تا ${numberFa.format(FFA.respawn)} ثانیه`, 'wave');
  ffaRespawn = FFA.respawn;
  updateHud();
}
function ffaRespawnPlayer() {
  const spot = pickFfaSpawn(ensureFfaLayout().spawns, ffaThreats(), { fallback: { x: 0, z: 0 } });
  ffaPlacePlayer(spot);
  weapon.setLoadout(mainMenu.loadout, { deferViewBuild: true });
  weapon.reset(); weapon.setTrigger(false); grenades.reset();
}
function ffaAnnounce() {
  combatFeed.showBanner('همه علیه همه', `۸ نفر، هر کس برای خودش · اولین نفر با ${numberFa.format(FFA.scoreLimit)} حذف`, 'wave');
}
function updateFfa(dt) {
  if (!ffaState) return;
  if (ffaRespawn > 0) { ffaRespawn -= dt; if (ffaRespawn <= 0) { ffaRespawn = 0; ffaRespawnPlayer(); } }
  for (const ev of ffaState.update(dt)) {
    if (ev.type === 'live') { combatFeed.showBanner('برو!', 'همه علیه همه', 'clear'); soundEffects.matchStart(); }
    else if (ev.type === 'over') { endGame({ team: ev.winner === 'player' ? 'win' : 'lose', ffa: ffaRanking(ffaState.leaderboard()) }); return; }
  }
  if (ffaState.over && !gameOver) { endGame({ team: ffaState.winner === 'player' ? 'win' : 'lose', ffa: ffaRanking(ffaState.leaderboard()) }); return; }
  if (ffaState.phase === 'live') updateHud();
}
// ---------- v1.3 Search & Destroy ----------
function sndHudStats() {
  const dir = enemyMgr.snd, side = snd.playerSide;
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
  return { state: snd, layout: { sites: world.sites, attackerSpawns: world.attackerSpawns, defenderSpawns: world.defenderSpawns } };
}
function sndPlacePlayer() {
  const side = snd.playerSide;
  const p = (side === 'att' ? world.attackerSpawns : world.defenderSpawns)[0];
  player.reset(new THREE.Vector3(p.x, world.playerSpawn.y, p.z), side === 'att' ? 0 : Math.PI);
  player.health = player.maxHealth;
  armPlayerShield();
  weapon.setLoadout(mainMenu.loadout, { deferViewBuild: true });
  weapon.reset(); weapon.setTrigger(false);
  grenades.reset();
  bootDiagnostics.mark('reset-hud');
  resetPickups(world.pickups);
  document.body.classList.remove('gg-dead');
  sndHold = false;
}
function sndPlayerDied() {
  soundEffects.death();
  scoreKeeper.died();
  clearInput(); weapon.setTrigger(false); sndHold = false;
  const droppedFeet = playerFeetPosition(player);
  droppedFeet.y = player.floorY ?? droppedFeet.y; // settle on the current support, not camera height
  const r = snd.actorDied('player', droppedFeet);
  if (r?.dropped) enemyMgr.snd?.syncBombMesh();
  const by = enemyMgr.lastAttacker;
  matchStats.playerDied(statsActor(by));
  combatFeed.botKill(by?.sndName || 'دشمن', 'تو', { killerAlly: false });
  document.body.classList.add('gg-dead');
  if (snd.phase !== 'end') combatFeed.showBanner('کشته شدی', r?.dropped ? 'بمب افتاد — هم‌تیمی‌ها برش می‌دارند' : 'تماشای هم‌تیمی تا راند بعد', 'wave');
  updateHud();
}
function sndRoundBanner() {
  const won = snd.roundWinner === 'ally';
  const title = snd.over ? (snd.over === 'ally' ? 'پیروزی!' : 'شکست') : (won ? 'راند را بردید' : 'راند را باختید');
  combatFeed.showBanner(title, `${SND_REASON[snd.reason] || ''} · ${numberFa.format(snd.us)} : ${numberFa.format(snd.them)}`, won ? 'clear' : 'wave');
  soundEffects.tone(won ? 660 : 300, .35, won ? 'triangle' : 'sawtooth', .07, won ? 990 : 200);
}
function sndAnnounceRound() {
  const side = snd.playerSide === 'att' ? 'حمله' : 'دفاع';
  const sub = snd.playerSide === 'att' ? 'بمب را در سایت A یا B بکار' : 'از سایت‌ها دفاع کن';
  combatFeed.showBanner(`راند ${numberFa.format(snd.round)} · ${side}`, snd.isMatchPoint ? 'امتیاز مسابقه!' : sub, 'wave');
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
function updateSnd(dt) {
  const dir = enemyMgr.snd; if (!dir || !snd) return;
  const pos = playerFeetPosition(player), alive = player.alive !== false;
  // pick up a dropped bomb by walking over it
  if (alive && snd.playerSide === 'att' && snd.bomb.state === 'dropped' && snd.tryPickup('player', pos)) {
    dir.syncBombMesh(); combatFeed.showBanner('بمب را برداشتی', 'برو سمت سایت A یا B', 'clear');
  }
  // hold-to-plant / hold-to-defuse
  const canPlant = alive && snd.canPlant('player', pos);
  const canDefuse = alive && snd.playerSide === 'def' && snd.canDefuse(pos);
  let progress = 0;
  if (sndHold && canPlant) {
    const r = snd.plantTick('player', dt, pos); progress = r?.progress || 0;
    if (r?.done) { dir.syncBombMesh(); enemyMgr.onSndEvent('planted', { team: 'ally', sndName: 'تو' }); scoreKeeper.score += 100; combatFeed.setScore(scoreKeeper.score); }
  } else snd.cancelPlant('player');
  if (sndHold && canDefuse) {
    const r = snd.defuseTick('player', dt, pos); progress = r?.progress || 0;
    if (r?.done) { enemyMgr.onSndEvent('defused', { team: 'ally', sndName: 'تو' }); scoreKeeper.score += 150; combatFeed.setScore(scoreKeeper.score); }
  } else snd.cancelDefuse('player');
  sndActionOn = canPlant || canDefuse;
  if (sndActionEl) {
    sndActionEl.classList.toggle('on', sndActionOn);
    sndActionEl.classList.toggle('defuse', canDefuse);
    sndActionEl.style.setProperty('--p', progress.toFixed(3));
    const label = canDefuse ? 'خنثی' : 'کاشتن';
    if (sndActionLabel.textContent !== label) sndActionLabel.textContent = label;
  }
  // planted bomb beeps faster as the fuse burns
  if (snd.phase === 'planted') {
    sndBeep -= dt;
    if (sndBeep <= 0) {
      sndBeep = Math.max(.18, snd.bomb.fuse / SND.fuse * 1.4);
      const p = snd.bomb.pos, d = Math.hypot(pos.x - p.x, pos.z - p.z);
      soundEffects.tone(1500, .06, 'square', Math.max(.015, .07 - d * .0015), 1500);
    }
  }
  const events = snd.update(dt, dir.alive(player));
  for (const ev of events) {
    if (ev === 'live') { combatFeed.showBanner('برو!', snd.playerSide === 'att' ? 'حمله' : 'دفاع', 'clear'); soundEffects.matchStart(); }
    // dev: ?sndsite[=A|B] puts you on a site's plant spot when the round goes live; ?sndhold holds the action
    if (ev === 'live' && debugFlags.has('sndsite')) { const site = world.sites[debugFlags.get('sndsite') || 'A'] || world.sites.A; const q = site.plants[0]; player.reset(new THREE.Vector3(q.x, (site.y ?? 0) + player.eyeHeight, q.z), 0); if (debugFlags.has('sndhold')) sndHold = true; }
    else if (ev === 'end') { if (snd.bomb.state === 'exploded') sndBombExploded(); sndRoundBanner(); if (snd.roundWinner === 'ally') dailyEvent('sndround'); }
    else if (ev === 'round') { dir.beginRound(); sndPlacePlayer(); sndAnnounceRound(); }
    else if (ev === 'half') scheduleMatchEffect(() => { if (activeMode === 'snd') combatFeed.showBanner('تعویض نیمه', 'حالا شما مدافع هستید', 'streak'); }, 1600);
    else if (ev === 'match') { endGame({ snd: snd.over === 'ally' ? 'win' : 'lose' }); return; }
  }
  // spectate a living teammate while dead
  if (!alive) {
    const mate = dir.teamBots('ally').find(b => b.alive);
    if (mate) {
      const y = mate.group.rotation.y, mp = mate.group.position;
      camera.position.lerp(new THREE.Vector3(mp.x - Math.sin(y) * 2.6, 2.5, mp.z - Math.cos(y) * 2.6), Math.min(1, dt * 6));
      camera.rotation.set(-.32, y + Math.PI, 0, 'YXZ');
    }
  }
}
// A gun kill is confirmed by weapon.onHit in the same frame (with the
// headshot flag); anything still pending at frame end came from explosions.
function flushPendingKills() {
  for (const enemy of pendingKills) creditKill(enemy, { explosion: true });
  pendingKills = [];
}
enemyMgr.onKillEvent = (enemy) => {
  if ((activeMode === 'snd' || isTeamMode(activeMode)) && (enemy.team === 'ally' || enemy.lastHit?.by)) { // a bot made this kill
    const by = enemy.lastHit?.by;
    combatFeed.botKill(by?.sndName || '—', enemy.sndName || 'ربات', { killerAlly: by?.team === 'ally' });
    matchStats.botKill(statsActor(by), statsActor(enemy), by?.team || null);
    if (enemy.group) soundEffects.bodyfall(enemy.group.position, camera.position, camera);
    return;
  }
  if (enemy.kind === 'zombie' && enemy.group) soundEffects.zombieDie(enemy.group.position, camera.position, camera);
  if (enemy.group) soundEffects.bodyfall(enemy.group.position, camera.position, camera);
  const heal = perkModifiers(ownedPerks).killHeal;
  if (heal && player.alive && lanRole !== 'client' && !remoteDamage) player.health = Math.min(player.maxHealth, player.health + heal);
  if (lanRole === 'client') return;
  if (remoteDamage) { combatFeed.teammateKill?.(enemy); return; }
  soundEffects.tone(680, 0.09, 'triangle', 0.06, 920);
  pendingKills.push(enemy);
};
enemyMgr.onZombieMob = (wave) => { soundEffects.waveStart(wave); combatFeed.showBanner('هجوم از پشت!', 'مراقب پشت سرت باش', 'wave'); };
enemyMgr.onCallerTriggered = () => { soundEffects.waveStart(enemyMgr.wave); combatFeed.showBanner('فریاد هجوم‌آور!', 'گلهٔ زامبی‌ها تحریک شدند', 'wave'); };
enemyMgr.onZombieTelegraph = (enemy) => { if (enemy.group) soundEffects.zombieAttack(enemy.group.position, camera.position, camera); };
enemyMgr.onWaveStart = (wave) => {
  soundEffects.waveStart(wave);
  const sub = wave >= 3 && wave % 3 === 0 ? 'غول‌پیکر در راه است' : wave === 2 ? 'زامبی‌های دونده اضافه شدند' : 'آماده باش';
  combatFeed.showBanner(`موج ${numberFa.format(wave)}`, sub, 'wave');
};
// Dev-only: ?feeddemo drives the real kill hooks so the feed can be checked
// without aiming in the sandbox browser.
function runFeedDemo() {
  const victim = () => ({ kind: activeMode === 'zombie' ? 'zombie' : 'bot', role: ['walker', 'stalker', 'breaker'][Math.floor(Math.random() * 3)] });
  const gun = (headshot) => () => { enemyMgr.onKillEvent(victim()); weapon.onHit({ killed: true, headshot }); };
  const boom = () => enemyMgr.onKillEvent(victim());
  [[3000, gun(true)], [5500, gun(false)], [8000, boom], [10500, gun(false)], [13000, gun(true)]]
    .forEach(([ms, fn]) => setTimeout(() => { if (!gameOver) fn(); }, ms));
}
enemyMgr.onWaveCleared = (wave) => {
  if (activeMode === 'zombie' && lanRole !== 'client') offerPerks();
  const bonus = 100 * wave;
  scoreKeeper.score += bonus;
  combatFeed.setScore(scoreKeeper.score);
  combatFeed.showBanner(`موج ${numberFa.format(wave)} پاک شد`, `پاداش +${numberFa.format(bonus)}`, 'clear');
};
weapon.onEnemyHit = (enemy, amount, point, dir, part) => {
  if (enemy.alive === false && weapon.skinFx?.kill) killFx.play(enemy, weapon.skinFx.kill, weapon.skinFx.killPower);
  if (point && dir) shotEffects.bloodHit(point, dir, { gore: preferences.gore, headshot: part === 'head', kill: enemy.alive === false, floorY: enemy.group?.position?.y || 0 });
  sendEnemyDamage(enemy, amount);
};
player.onDamage = (amount, source) => {
  hud.showDamage();
  if (source) hud.showDamageDirection(relativeBearing(camera.position, camera.rotation.y, source));
  soundEffects.damage(amount);
  const flinch = weapon.flinch(amount, { reduceMotion: preferences.reduceMotion });
  if (flinch) cameraFeel.addTrauma(.18 * flinch);
  if (isTouchDevice && navigator.vibrate) navigator.vibrate([22, 26, 22]);
};
player.onDeath = () => { if (activeMode === 'gungame' && !gameOver) gunGameDeath(); else endGame(); };
{ const base = player.onDeath; player.onDeath = () => { if (activeMode === 'snd' && !gameOver) sndPlayerDied(); else base(); }; } // v1.3 S&D: spectate until the round ends
{ const base = player.onDeath; player.onDeath = () => { if (isTeamMode(activeMode) && !gameOver) teamPlayerDied(); else base(); }; } // v1.4 team modes: respawn
{ const base = player.onDeath; player.onDeath = () => { if (activeMode === 'ffa' && !gameOver) ffaPlayerDied(); else base(); }; } // v1.8 free-for-all: respawn
{ const base = player.onDeath; player.onDeath = () => { if (activeMode === 'br' && !gameOver) brRuntime.onPlayerDeath({ player, soundEffects, scoreKeeper, clearInput, weapon, enemyMgr, matchStats, statsActor, combatFeed, endGame }); else base(); }; }
player.onLand = (speed) => { soundEffects.land(speed, groundSurface()); weapon.land(speed); cameraFeel.land(speed); };

// ---------- State and input ----------
const input = {
  forward: false,
  back: false,
  left: false,
  right: false,
  jump: false,
  moveX: 0,
  moveY: 0,
  aim: 0,
  sprint: false,
};
const keyMap = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'jump',
  ArrowUp: 'forward',
  ArrowDown: 'back',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

let running = false;
let gameOver = false;
// All immediate attacks share the same guard as the S&D movement freeze.
function canPlayerAttack() {
  if (!running || gameOver || player.alive === false) return false;
  return !(activeMode === 'snd' && snd && (snd.phase === 'prep' || (sndHold && sndActionOn)));
}
weapon.canFire = canPlayerAttack;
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

function clearInput() {
  // Disarm auto-fire before touch hold releases: their callback otherwise
  // restores the previous automatic trigger while the game is stopping.
  resetMobileAim();
  input.forward = false;
  input.back = false;
  input.left = false;
  input.right = false;
  input.jump = false;
  input.moveX = 0;
  input.moveY = 0;
  movePointerId = null;
  weapon.setTrigger(false);
  weapon.setAim(false);
  input.aim = 0;
  input.sprint = false;
  input.crouch = false;
  crouchToggle = false;
  document.getElementById('touch-crouch')?.setAttribute('aria-pressed', 'false');
  sprintHeld = false;
  sprintToggle = false;
  resetSprintControl(sprintCtl);
  moveStickMag = 0;
  document.body.classList.remove('sprinting');
  document.getElementById('touch-aim').setAttribute('aria-pressed', 'false');
  touchSprintBtn?.setAttribute('aria-pressed', 'false');
  for (const reset of heldButtonResets) reset();
  moveKnob.style.transform = 'translate(0, 0)';
  lookPointerId = null;
  previousLookPoint = null;
}

function setLanStatus(message, isError = false) {
  lanStatus.textContent = message;
  lanStatus.classList.toggle('error', isError);
}

function toAsciiDigits(value) {
  return String(value).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
}

function renderLanPlayers() {
  lanPlayerList.replaceChildren();
  const hostEntry = document.createElement('div');
  hostEntry.className = 'lan-player-entry';
  hostEntry.textContent = 'میزبان · این گوشی';
  lanPlayerList.append(hostEntry);
  for (const peer of lanPeers.values()) {
    const entry = document.createElement('div');
    entry.className = 'lan-player-entry';
    entry.textContent = peer.joined ? `${peer.name} · آماده` : 'گوشی متصل شد؛ در حال ورود…';
    lanPlayerList.append(entry);
  }
  lanStartMatchButton.disabled = ![...lanPeers.values()].some((peer) => peer.joined);
}

function openLanLobby(role) {
  lanRole = role;
  localLanId = role === 'host' ? 'host' : `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  localPlayerName = role === 'host' ? 'میزبان' : 'مهمان';
  localSpawnSlot = 0;
  lanMatchStarted = false;
  lanPeers.clear();
  remotePlayerStates.clear();
  networkPlayers.clear();
  startScreen.style.display = 'none';
  lanScreen.style.display = 'flex';
  lanHostSetup.hidden = role !== 'host';
  lanJoinSetup.hidden = role !== 'client';
  lanAddressValue.textContent = 'در حال آماده‌سازی…';
  renderLanPlayers();
  if (!lanTransport.available) {
    setLanStatus('شبکهٔ محلی در پیش‌نمایش وب فعال نیست؛ برای این قابلیت باید APK را روی اندروید نصب کنی.', true);
    return;
  }
  setLanStatus(role === 'host' ? 'در حال شروع میزبان شبکهٔ محلی…' : 'IP میزبان را وارد کن؛ هر دو گوشی باید روی یک وای‌فای باشند.');
}

async function startLanHost() {
  void soundEffects.unlock().catch(() => {});
  openLanLobby('host');
  lanUi.updateHostQr('', DEFAULT_PORT);
  await lanUi.refreshPreflight();
  if (!lanTransport.available) return;
  try {
    await lanListenersReady;
    const result = await lanTransport.startHost(DEFAULT_PORT);
    lanAddressValue.textContent = `${result.address}:${result.port}`;
    lanUi.updateHostQr(result.address, result.port);
    setLanStatus(result.address === '127.0.0.1'
      ? 'هات‌اسپات یا وای‌فای را روشن کن تا QR و IP ساخته شود.'
      : 'میزبان آماده است؛ بقیه به هات‌اسپات وصل شوند و بارکد QR را اسکن کنند.');
  } catch (error) {
    setLanStatus(error?.message || 'شروع میزبان شبکهٔ محلی ناموفق بود.', true);
  }
}

function openLanJoin() {
  void soundEffects.unlock().catch(() => {});
  openLanLobby('client');
  void lanUi.refreshPreflight();
  if (lanTransport.available) lanHostInput.focus();
}

let lastLanTarget = null;
async function connectToLanHost(scanned = null) {
  void soundEffects.unlock().catch(() => {});
  if (!lanTransport.available) {
    setLanStatus('اتصال LAN فقط از داخل APK اندروید ممکن است.', true);
    return;
  }
  const raw = scanned ? scanned.host : toAsciiDigits(lanHostInput.value).trim();
  const parsed = scanned || parseLanQrPayload(raw);
  const host = parsed?.host || raw;
  const port = parsed?.port || DEFAULT_PORT;
  if (!host) {
    setLanStatus('بارکد QR را اسکن کن یا IP میزبان را وارد کن.', true);
    lanHostInput.focus();
    return;
  }
  lastLanTarget = { host, port };
  if (parsed?.map && parsed.map !== currentMapId && MAPS.some(m => m.id === parsed.map)) {
    location.replace(lanLobbyReloadUrl(location.href, parsed.map, { host, port, map: parsed.map }, sessionStore));
    return;
  }
  const button = document.getElementById('lan-connect-btn');
  button.disabled = true;
  setLanStatus('در حال اتصال به میزبان…');
  try {
    await lanListenersReady;
    await lanTransport.connect(host, port);
    if (lanRole !== 'client') { try { await lanTransport.close('client'); } catch {} return; }
    localPlayerName = 'مهمان';
    await lanTransport.send({ type: 'join', playerId: localLanId, name: localPlayerName });
    setLanStatus('وصل شدی؛ منتظر شروع بازی از سوی میزبان بمان.');
  } catch (error) {
    if (lanTransport.role === 'client') {
      try { await lanTransport.close('client'); } catch {}
    }
    setLanStatus(error?.message || 'اتصال انجام نشد؛ وای‌فای و IP میزبان را بررسی کن.', true);
  } finally {
    button.disabled = false;
  }
}

function makePlayerState(id, name, state) {
  const x = Number(state?.x), y = Number(state?.y), z = Number(state?.z), yaw = Number(state?.yaw), pitch = Number(state?.pitch);
  if (![x, y, z, yaw, pitch].every(Number.isFinite)) return null;
  const maxEyeY = typeof worldMaxY === 'number' && Number.isFinite(worldMaxY) ? worldMaxY : 24;
  const clampedY = THREE.MathUtils.clamp(y, 0.5, maxEyeY);
  const rawFeet = Number(state?.feetY);
  const feetY = Number.isFinite(rawFeet) ? THREE.MathUtils.clamp(rawFeet, 0, maxEyeY - 0.5) : THREE.MathUtils.clamp(clampedY - (state.crouch === true ? 1.12 : 1.7), 0, maxEyeY - 0.5);
  return {
    id, name: String(name || 'بازیکن').slice(0, 20),
    x: THREE.MathUtils.clamp(x, -world.bounds + 0.5, world.bounds - 0.5), y: clampedY, feetY, z: THREE.MathUtils.clamp(z, -world.bounds + 0.5, world.bounds - 0.5),
    yaw, pitch: THREE.MathUtils.clamp(pitch, -Math.PI / 2, Math.PI / 2), health: THREE.MathUtils.clamp(Number(state.health) || 0, 0, player.maxHealth),
    weapon: String(state.weapon || '').slice(0, 24), alive: state.alive !== false, crouch: state.crouch === true, onGround: state.onGround !== false,
    aiming: state.aiming === true, reloading: state.reloading === true, sliding: state.sliding === true, sprint: state.sprint === true,
    shots: Math.max(0, Math.min(1e9, Math.floor(Number(state.shots) || 0))),
  };
}

let localShotCount = 0;
function getLocalPlayerState() {
  const eye = typeof player.eyeNow === 'function' ? player.eyeNow() : (player.eyeHeight || 1.7);
  return {
    id: localLanId, name: localPlayerName,
    x: player.camera.position.x, y: player.camera.position.y, feetY: Math.max(0, player.camera.position.y - eye), z: player.camera.position.z,
    yaw: player.camera.rotation.y, pitch: player.camera.rotation.x, health: player.health, weapon: weapon.current.id,
    alive: player.alive, crouch: (player.crouchBlend || 0) > .5, onGround: player.onGround !== false,
    aiming: (weapon.aimBlend || 0) > .2 || !!weapon.triggerDown, reloading: !!weapon.reloading, sliding: !!player.sliding, sprint: !!input.sprint, shots: localShotCount,
  };
}

function getLanPlayersSnapshot() {
  // v1.9.5: build the 5-slot roster without spreading the whole map into a throwaway array.
  const out = [getLocalPlayerState()];
  for (const state of remotePlayerStates.values()) { if (out.length >= 5) break; out.push(state); }
  return out;
}

function getEnemyTargets() {
  if (lanRole !== 'host' || !lanMatchStarted) return [player];
  const targets = [player];
  for (const [peerId, state] of remotePlayerStates) {
    if (!state.alive) continue;
    targets.push({
      alive: true,
      camera: { position: new THREE.Vector3(state.x, state.y, state.z) },
      damage(amount, source) {
        const current = remotePlayerStates.get(peerId);
        if (!current?.alive || !lanPeers.get(peerId)?.joined) return;
        current.health = Math.max(0, current.health - amount);
        current.alive = current.health > 0;
        const src = source && Number.isFinite(source.x) && Number.isFinite(source.z) ? { x: Math.round(source.x * 100) / 100, y: Math.round((source.y || 0) * 100) / 100, z: Math.round(source.z * 100) / 100 } : null; void lanTransport.sendTo(peerId, src ? { type: 'playerDamage', amount, source: src } : { type: 'playerDamage', amount }).catch(() => {});
      },
    });
  }
  return targets;
}

async function closeLanSession(notifyPeers = true) {
  const role = lanRole;
  if (!role) return;
  lanRole = null;
  lanMatchStarted = false;
  if (notifyPeers && lanTransport.available) {
    try { await lanTransport.send({ type: role === 'host' ? 'roomClosed' : 'leave' }); } catch {}
  }
  try { await lanTransport.close(role); } catch {}
  lanPeers.clear();
  remotePlayerStates.clear();
  networkPlayers.clear();
}

async function leaveLanLobby() {
  lanUi.stopScanner();
  await closeLanSession();
  lanScreen.style.display = 'none';
  showMainMenu();
}

function startLanMatch(mode) {
  if (!contextRecovery.canRender || retryMatchReward) return;
  if (!recoverDailyProgress()) return;
  const role = lanRole;
  if (!role) return;
  activeMode = mode === 'zombie' ? 'zombie' : 'training';
  lanMatchStarted = true;
  resetGame(activeMode);
  loadingMatchPrepared = true;
  enemyMgr.networkClient = role === 'client';
  if (role === 'client') {
    const angle = localSpawnSlot * (Math.PI * 2 / 5);
    const spawn = world.playerSpawn.clone();
    spawn.x += Math.sin(angle) * 3;
    spawn.z -= Math.cos(angle) * 3;
    [spawn.x, spawn.z] = resolveCircleBoxes(spawn.x, spawn.z, 0.45, world.colliders);
    player.reset(spawn);
  }
  lanScreen.style.display = 'none';
  if (isTouchDevice) enterGame();
  else requestGamePointerLock();
  updateHud();
}

async function startHostedMatch() {
  if (lanRole !== 'host' || ![...lanPeers.values()].some((peer) => peer.joined)) {
    setLanStatus('برای شروع، دست‌کم یک گوشی مهمان باید وصل شود.', true);
    return;
  }
  try {
    await lanTransport.send({ type: 'start', mode: selectedLanMode, map: currentMapId });
    startLanMatch(selectedLanMode);
  } catch (error) {
    setLanStatus(error?.message || 'شروع بازی شبکه‌ای ناموفق بود.', true);
  }
}

function removeLanPeer(peerId) {
  lanPeers.delete(peerId);
  remotePlayerStates.delete(peerId);
  renderLanPlayers();
  updateHud();
}

async function handleHostMessage(peerId, message) {
  if (!peerId || !message || typeof message.type !== 'string') return;
  const peer = lanPeers.get(peerId);
  if (message.type === 'join') {
    const joinedPeer = peer || { id: peerId, joined: false, name: 'مهمان' };
    joinedPeer.joined = true;
    joinedPeer.name = String(message.name || 'مهمان').slice(0, 20);
    joinedPeer.playerId = typeof message.playerId === 'string' ? message.playerId.slice(0, 60) : peerId;
    const usedSlots = new Set();
    for (const [id, other] of lanPeers) if (id !== peerId && Number.isInteger(other?.spawnSlot)) usedSlots.add(other.spawnSlot);
    let slot = joinedPeer.spawnSlot;
    if (!Number.isInteger(slot) || slot < 1 || slot > 4 || usedSlots.has(slot)) {
      slot = 1; while (slot <= 4 && usedSlots.has(slot)) slot++;
      if (slot > 4) { lanPeers.delete(peerId); renderLanPlayers(); try { await lanTransport.sendTo(peerId, { type: 'roomFull', maxPlayers: 5 }); } catch {} const closeOverflow = () => { if (!lanPeers.has(peerId)) void lanTransport.disconnectPeer?.(peerId).catch(() => {}); }; if (typeof setTimeout === 'function') setTimeout(closeOverflow, 80); else closeOverflow(); return; }
    }
    joinedPeer.spawnSlot = slot;
    lanPeers.set(peerId, joinedPeer);
    renderLanPlayers();
    try {
      await lanTransport.sendTo(peerId, {
        type: 'welcome',
        name: localPlayerName,
        spawnSlot: joinedPeer.spawnSlot,
        map: currentMapId,
      });
      if (lanMatchStarted) {
        await lanTransport.sendTo(peerId, { type: 'start', mode: activeMode, map: currentMapId });
        await lanTransport.sendTo(peerId, {
          type: 'state',
          game: enemyMgr.getNetworkState(),
          players: getLanPlayersSnapshot(),
        });
      }
    } catch (error) {
      setLanStatus(error?.message || 'ارسال اطلاعات اتاق به مهمان ناموفق بود.', true);
    }
    return;
  }

  if (message.type === 'player' && peer?.joined && message.state) {
    const playerId = peer.playerId || peerId;
    const state = makePlayerState(playerId, peer.name, message.state);
    if (state) {
      const previous = remotePlayerStates.get(peerId);
      state.health = previous?.health ?? player.maxHealth;
      state.alive = previous?.alive ?? true;
      remotePlayerStates.set(peerId, state);
    }
    return;
  }

  // Ignore damage until this transport peer has actually joined the room.
  // This admission check is not a substitute for server-authoritative combat.
  if (message.type === 'damage' && lanMatchStarted && peer?.joined) {
    const id = Number(message.enemyId);
    const amount = Number(message.amount);
    if (!Number.isInteger(id) || !Number.isFinite(amount) || amount <= 0 || amount > 75) return;
    const enemy = enemyMgr.enemies.find((candidate) => candidate.netId === id);
    if (enemy?.alive) {
      remoteDamage = true;
      try { enemy.takeDamage(amount); } finally { remoteDamage = false; }
    }
    return;
  }

  if (message.type === 'heal' && lanMatchStarted && peer?.joined) {
    const amount = Number(message.amount);
    const remotePlayer = remotePlayerStates.get(peerId);
    if (!remotePlayer?.alive || !Number.isFinite(amount) || amount <= 0 || amount > 30) return;
    remotePlayer.health = Math.min(player.maxHealth, remotePlayer.health + amount);
    return;
  }

  if (message.type === 'leave') removeLanPeer(peerId);
}

// Host and guests must load the same map (colliders/spawns are static).
function lanMapMismatch(hostMap) {
  if (!hostMap || hostMap === currentMapId) return false;
  if (MAPS.some(m => m.id === hostMap)) {
    const parsedInput = parseLanQrPayload(toAsciiDigits(lanHostInput.value).trim());
    const host = lastLanTarget?.host || parsedInput?.host || '';
    const port = lastLanTarget?.port || parsedInput?.port || DEFAULT_PORT;
    if (host) {
      const nextUrl = lanLobbyReloadUrl(location.href, hostMap, { host, port, map: hostMap }, sessionStore);
      void closeLanSession(false).finally(() => { location.replace(nextUrl); });
      return true;
    }
  }
  const name = MAPS.find(m => m.id === hostMap)?.name || hostMap;
  setLanStatus(`میزبان روی نقشهٔ «${name}» است. از تب «بازی» همان نقشه را انتخاب کن و دوباره وصل شو.`, true);
  return true;
}

function handleClientMessage(message) {
  if (!message || typeof message.type !== 'string') return;
  if (message.type === 'welcome') {
    localSpawnSlot = THREE.MathUtils.clamp(Math.floor(Number(message.spawnSlot) || 1), 1, 4);
    if (lanMapMismatch(message.map)) return;
    setLanStatus(`${String(message.name || 'میزبان').slice(0, 20)} را پیدا کردی؛ منتظر شروع بازی بمان.`);
  } else if (message.type === 'playerDamage' && lanMatchStarted) {
    const amount = Number(message.amount);
    if (Number.isFinite(amount) && amount > 0 && amount <= 32) {
      player.damage(amount, message.source && Number.isFinite(message.source.x) && Number.isFinite(message.source.z) ? { x: message.source.x, y: Number(message.source.y) || 0, z: message.source.z } : null);
      updateHud();
    }
  } else if (message.type === 'start') {
    if (lanMapMismatch(message.map)) return;
    startLanMatch(message.mode);
  } else if (message.type === 'state' && lanMatchStarted) {
    if (message.game) enemyMgr.applyNetworkState(message.game);
    remotePlayerStates.clear();
    if (Array.isArray(message.players)) {
      for (const remote of message.players.slice(0, 5)) {
        const state = makePlayerState(remote.id, remote.name, remote);
        if (state) remotePlayerStates.set(state.id, state);
      }
    }
    updateHud();
  } else if (message.type === 'end') { if (running && !gameOver) endGame();
  } else if (message.type === 'roomFull') { void handleLanDisconnected('اتاق شبکهٔ محلی پر است (حداکثر ۵ بازیکن).');
  } else if (message.type === 'roomClosed') { void handleLanDisconnected('میزبان بازی را بست.'); }
}

async function handleLanDisconnected(message = 'ارتباط شبکهٔ محلی قطع شد.') {
  const role = lanRole;
  if (!role) return;
  lanRole = null;
  lanMatchStarted = false;
  running = false;
  gameOver = true;
  clearInput();
  document.body.classList.remove('playing');
  pauseScreen.style.display = 'none';
  overScreen.style.display = 'none';
  lanScreen.style.display = 'none';
  showMainMenu();
  networkPlayers.clear();
  remotePlayerStates.clear();
  lanPeers.clear();
  try { await lanTransport.close(role); } catch {}
  showError(message);
  window.setTimeout(() => { errorEl.style.display = 'none'; }, 5000);
}

async function handleLanMessage(event) {
  const message = event?.message;
  if (lanRole === 'host') await handleHostMessage(event.peerId, message);
  else if (lanRole === 'client') handleClientMessage(message);
}

const lanListenersReady = Promise.all([
  lanTransport.listen('peerConnected', (event) => {
    if (lanRole !== 'host' || lanPeers.size >= 4) return;
    lanPeers.set(event.peerId, { id: event.peerId, name: 'مهمان', joined: false });
    renderLanPlayers();
    setLanStatus('یک گوشی وصل شد؛ در حال تکمیل ورود بازیکن…');
  }),
  lanTransport.listen('peerDisconnected', (event) => {
    if (lanRole === 'host') removeLanPeer(event.peerId);
  }),
  lanTransport.listen('message', (event) => {
    void handleLanMessage(event).catch((error) => setLanStatus(error?.message || 'دریافت پیام ناموفق بود.', true));
  }),
  lanTransport.listen('disconnected', () => {
    if (lanRole === 'client') void handleLanDisconnected();
  }),
  lanTransport.listen('error', (event) => {
    setLanStatus(event?.message || 'خطای شبکهٔ محلی رخ داد.', true);
  }),
]);

// v1.9.8: progress recovery — the replacement for the cloud backup turned off in 1.9.6.
installProgressTransfer({ document, storage: window.localStorage, clipboard: navigator.clipboard,
  confirmImport: s => window.confirm(`پیشرفت فعلی با ${s.matches} مسابقه و ${s.coins} سکهٔ این کد جایگزین می‌شود. ادامه؟`), onApplied: () => location.reload() });
const lanUi = createLanUiController({
  document, lanTransport, getRole: () => lanRole, getMode: () => selectedLanMode, setMode: (m) => { selectedLanMode = m; },
  getMapId: () => currentMapId, setHostInput: (val) => { lanHostInput.value = val; },
  onHost: startLanHost, onJoin: openLanJoin, connectToHost: (parsed) => connectToLanHost(parsed),
  onStartMatch: startHostedMatch, onBack: leaveLanLobby, setStatus: setLanStatus, addressEl: lanAddressValue,
});
let lanRejoinBoot = false;
{
  const pendingLan = takePendingLanRejoin(sessionStore) || oneShotLanRejoin;
  if (pendingLan && (!pendingLan.map || pendingLan.map === currentMapId)) {
    lanRejoinBoot = true;
    openLanJoin();
    lastLanTarget = { host: pendingLan.host, port: pendingLan.port };
    lanHostInput.value = `${pendingLan.host}${pendingLan.port !== DEFAULT_PORT ? ':' + pendingLan.port : ''}`;
    queueMicrotask(() => { void connectToLanHost(pendingLan); });
  }
}

document.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && isTouchDevice && running) {
    pauseGame();
    return;
  }

  const action = keyMap[event.code];
  if (action && running) {
    input[action] = true;
    if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
  }
  if (!running) return;

  const perkKey = PERK_KEYS.indexOf(event.code);
  if (perkKey >= 0 && perkPicker && !perkPicker.hidden && !event.repeat) { choosePerk(perkKey); return; }
  if (event.code === 'KeyF' && !event.repeat) weapon.setAim(!weapon.aimHeld);
  if (event.code === 'KeyR') weapon.startReload();
  if (event.code === 'Digit1') weapon.switchTo(0);
  if (event.code === 'Digit2') weapon.switchTo(1);
  if (event.code === 'Digit3') weapon.switchTo(2);
  if (event.code === 'Digit4') weapon.switchTo(3);
  if (event.code === 'KeyQ') weapon.switchNext();
  if (event.code === 'KeyG' && !event.repeat) throwGrenade();
  if (event.code === 'KeyV' && !event.repeat) weapon.inspect();
  if (event.code === 'KeyT' && !event.repeat) setViewMode(viewMode.mode === 'tpp' ? 'fpp' : 'tpp');
  if (event.code === 'KeyB' && !event.repeat) toggleEmotePanel();
  if (event.code === 'KeyM' && !event.repeat) { brRuntime.toggleMap({ requestLock: () => !isTouchDevice && requestGamePointerLock() }); return; }
  if (event.code === 'KeyC' || event.code === 'ControlLeft') { input.crouch = true; if (event.code === 'ControlLeft') event.preventDefault(); }
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') sprintHeld = true;
});

document.addEventListener('keyup', (event) => {
  const action = keyMap[event.code];
  if (action) input[action] = false;
  if (event.code === 'KeyC' || event.code === 'ControlLeft') input.crouch = crouchToggle;
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') sprintHeld = false;
});

document.addEventListener('mousedown', (event) => {
  if (!running || event.target.closest('button')) return;
  if (event.button === 0) weapon.setTrigger(true);
  if (event.button === 2) { event.preventDefault(); weapon.setAim(true); }
});
document.addEventListener('mouseup', (event) => {
  if (event.button === 0) weapon.setTrigger(false);
  if (event.button === 2) weapon.setAim(false);
});
document.addEventListener('contextmenu', (event) => { if (running) event.preventDefault(); });

document.addEventListener('wheel', (event) => {
  if (!running) return;
  event.preventDefault();
  if (event.deltaY > 0) weapon.switchNext();
  else if (event.deltaY < 0) weapon.switchPrev();
}, { passive: false });

// Left virtual joystick: the strength of the drag also controls movement speed.
// v1.9.4: the pad's rect is cached for the length of a drag. A pointermove used to force a layout read
// on every touch event (60-120 times a second); the pad only moves when the layout, the window or the
// touch-button scale changes, so the cache is dropped on those.
function updateMoveStick(event) {
  const rect = movePadRect || (movePadRect = movePad.getBoundingClientRect());
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const maxDistance = rect.width * 0.31;
  const stick = analogStick(event.clientX - centerX, event.clientY - centerY, maxDistance);
  moveKnob.style.transform = `translate(${stick.knobX}px, ${stick.knobY}px)`;
  input.moveX = stick.x;
  input.moveY = stick.forward;
  moveStickMag = stick.mag || 0;
}

movePad.addEventListener('pointerdown', (event) => {
  if (!running || !isTouchDevice || movePointerId !== null) return;
  event.preventDefault();
  movePointerId = event.pointerId;
  movePad.setPointerCapture(event.pointerId);
  updateMoveStick(event); // picks up the cached rect, measured on the first event of the drag
});
movePad.addEventListener('pointermove', (event) => {
  if (event.pointerId === movePointerId) {
    event.preventDefault();
    updateMoveStick(event);
  }
});
function releaseMoveStick(event) {
  if (event.pointerId !== movePointerId) return;
  movePointerId = null;
  input.moveX = 0;
  input.moveY = 0;
  moveStickMag = 0;
  moveKnob.style.transform = 'translate(0, 0)';
}
movePad.addEventListener('pointerup', releaseMoveStick);
movePad.addEventListener('pointercancel', releaseMoveStick);
movePad.addEventListener('lostpointercapture', releaseMoveStick);

function applyTouchLook(dx, dy) {
  if (dx || dy) assistLookT = .15; // v1.7: the player is actively aiming → rotational assist may help
  const slow = aimAssistOn() ? assistSlowdown(assistPick, weapon.aimBlend || 0) : 1;
  const sensitivity = (window.innerWidth < 600 ? 0.0042 : 0.0036) * preferences.lookSensitivity * aimSensitivityScale() * slow;
  camera.rotation.y -= dx * sensitivity;
  camera.rotation.x = THREE.MathUtils.clamp(
    camera.rotation.x - dy * sensitivity,
    -Math.PI / 2 + 0.035,
    Math.PI / 2 - 0.035
  );
}

// Dragging on the open right side of a touch screen turns the camera.
canvas.addEventListener('pointerdown', (event) => {
  if (!isTouchDevice || event.pointerType === 'mouse' || !running || lookPointerId !== null) return;
  if (event.clientX < window.innerWidth * 0.4) return;
  event.preventDefault();
  lookPointerId = event.pointerId;
  previousLookPoint = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerId !== lookPointerId || !previousLookPoint) return;
  const dx = event.clientX - previousLookPoint.x;
  const dy = event.clientY - previousLookPoint.y;
  previousLookPoint = { x: event.clientX, y: event.clientY };
  applyTouchLook(dx, dy);
});
function releaseLook(event) {
  if (event.pointerId !== lookPointerId) return;
  lookPointerId = null;
  previousLookPoint = null;
}
canvas.addEventListener('pointerup', releaseLook);
canvas.addEventListener('pointercancel', releaseLook);
canvas.addEventListener('lostpointercapture', releaseLook);

// v1.9.5: the pointer plumbing lives in src/ui/HoldButton.js (tested on its own);
// this wrapper injects the game state it cannot see.
function bindHoldButton(button, onPress, onRelease, dragToLook = false) {
  return bindHoldButtonRaw(button, {
    onPress,
    onRelease,
    dragToLook,
    isRunning: () => running,
    onDrag: applyTouchLook,
    resets: heldButtonResets,
  });
}

bindHoldButton(
  document.getElementById('touch-fire'),
  () => { fireHeld = true; weapon.setTrigger(true); },
  () => { fireHeld = false; weapon.setTrigger(autoFiring); },
  true
);

// ---------- v1.7 mobile aiming: aim assist, simple (auto) fire, gyroscope ----------
function aimAssistOn() { return isTouchDevice && preferences.aimAssist; }
function autoFireOn() { return isTouchDevice && preferences.fireMode === 'auto'; }
function assistLos(eye, p) {
  for (const b of world.colliders) if (segmentBoxEntry(eye, p, b) !== null) return false;
  return true;
}
function assistTargets() {
  const out = [];
  for (const e of enemyMgr.enemies) {
    if (!e.alive || !e.group.visible || e.team === 'ally') continue;
    const p = e.group.position;
    out.push({ x: p.x, y: p.y, z: p.z, chest: (player.crouchBlend || 0) > .5 && e.kind === 'zombie' ? 1.1 : 1.25 });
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
  if (!running || preferences.gyro === 'off' || !e.rotationRate) return;
  const angle = screen.orientation?.angle ?? window.orientation ?? 90;
  const d = gyroDelta(e.rotationRate, dt, angle, preferences.gyroSensitivity);
  gyroPending.yaw += d.yaw; gyroPending.pitch += d.pitch;
}
function syncGyroListener() {
  const want = isTouchDevice && preferences.gyro !== 'off';
  if (want && !gyroListening) { window.addEventListener('devicemotion', onDeviceMotion); gyroListening = true; }
  else if (!want && gyroListening) { window.removeEventListener('devicemotion', onDeviceMotion); gyroListening = false; }
  gyroPending = { yaw: 0, pitch: 0 }; gyroLastT = 0;
}
function resetMobileAim() {
  assistPick = null; assistLookT = 0; autoFire.reset(); gyroPending = { yaw: 0, pitch: 0 };
  if (autoFiring) { autoFiring = false; if (!fireHeld) weapon.setTrigger(false); }
}
function updateMobileAim(dt, frozen) {
  assistLookT = Math.max(0, assistLookT - dt);
  // Gyro first (it is the player's own input), scaled like touch look.
  const gyroOn = preferences.gyro === 'always' || (preferences.gyro === 'ads' && weapon.aimHeld);
  if (gyroOn && !frozen && player.alive !== false) {
    const k = aimSensitivityScale();
    rotateView(gyroPending.yaw * k, gyroPending.pitch * k);
    if (Math.abs(gyroPending.yaw) + Math.abs(gyroPending.pitch) > 1e-4) assistLookT = Math.max(assistLookT, .1);
  }
  gyroPending.yaw = 0; gyroPending.pitch = 0;
  const assist = aimAssistOn(), auto = autoFireOn();
  if ((!assist && !auto) || player.alive === false || frozen || gameOver) { if (assistPick || autoFiring) resetMobileAim(); return; }
  const cp = camera.position; assistEye.x = cp.x; assistEye.y = cp.y; assistEye.z = cp.z;
  const ads = weapon.aimBlend || 0;
  assistPick = pickAssistTarget({ eye: assistEye, yaw: camera.rotation.y, pitch: camera.rotation.x, targets: assistTargets(), ads, range: weapon.current?.range || 100, los: assistLos });
  if (assist) {
    if (weapon.aimHeld && !assistAimWas) { const s = assistSnap(assistPick); rotateView(s.yaw, s.pitch); }
    const active = assistLookT > 0 || movePointerId !== null || weapon.triggerDown;
    const d = assistPull(assistPick, dt, { ads, active });
    rotateView(d.yaw, d.pitch);
  }
  assistAimWas = weapon.aimHeld;
  if (auto) {
    const w = weapon.current;
    let blocked = !!(w?.reloading || weapon.busy || input.sprint || player.mantling);
    let onTarget = !!assistPick?.onTarget;
    if ((onTarget || autoFiring) && !blocked) {
      // Check the nominal eye/shoulder shot even in release grace: a wall can
      // hide the assist target before it is considered for the on-target ray.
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
    // Semi-auto guns: pull again as soon as the gun is ready (one press = one shot).
    else if (want && !fireHeld && w && !w.auto && weapon.firedThisPress && w.cooldown <= 0) { weapon.setTrigger(false); weapon.setTrigger(true); }
  } else if (autoFiring) { autoFiring = false; autoFire.reset(); if (!fireHeld) weapon.setTrigger(false); }
}
syncGyroListener();
bindHoldButton(document.getElementById('touch-jump'), () => { input.jump = true; }, () => { input.jump = false; });
// The weapon owns ADS state; UI attributes only reflect it. Tier promotion,
// respawn and other input paths can change aiming without a touch-button tap.
function syncTouchAimButton() {
  document.getElementById('touch-aim')?.setAttribute('aria-pressed', String(!!weapon.aimHeld));
}
// v1.6.2: action buttons react on pointerdown — while the left thumb holds the stick,
// Android WebView often swallows the second finger's "click" (crouch/slide never fired).
function onTap(el, fn) {
  el?.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); fn(event); });
}
onTap(document.getElementById('touch-aim'), () => {
  if (!running) return;
  weapon.setAim(!weapon.aimHeld);
  syncTouchAimButton();
});
onTap(document.getElementById('touch-reload'), () => {
  if (running) weapon.startReload();
});
onTap(document.getElementById('touch-switch'), () => {
  if (running) weapon.switchNext();
});
onTap(document.getElementById('touch-grenade'), () => throwGrenade());
{
  const viewBtn = document.getElementById('view-toggle');
  viewBtn?.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
  viewBtn?.addEventListener('click', (e) => { e.stopPropagation(); setViewMode(viewMode.mode === 'tpp' ? 'fpp' : 'tpp'); });
  setViewMode(viewMode.mode);
}
// v1.8 emotes in a match (own-rig operators). FPP switches to TPP for the emote and back afterwards.
const emoteUi = { btn: document.getElementById('emote-btn'), panel: document.getElementById('emote-panel'), item: null, back: null };
function emoteItem() { const it = getOperatorSkin(operatorMenu.skinId)?.item; return it?.rig === 'own' && it.emotes?.length ? it : null; }
function refreshEmoteButton() {
  const it = emoteItem();
  if (emoteUi.btn) emoteUi.btn.hidden = !it;
  if (!it) { closeEmotePanel(); return; }
  if (emoteUi.item === it) return;
  emoteUi.item = it;
  const groups = [['emote', 'حرکت‌ها'], ['dance', 'رقص‌ها']];
  emoteUi.panel.replaceChildren(...groups.flatMap(([k, t]) => {
    const list = it.emotes.filter(e => (e.kind === 'dance') === (k === 'dance'));
    if (!list.length) return [];
    const h = document.createElement('h4'); h.textContent = t;
    const row = document.createElement('div'); row.className = 'row';
    for (const e of list) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = e.name || e.id; if (k === 'dance') b.className = 'dance';
      b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
      b.addEventListener('click', (ev) => { ev.stopPropagation(); playMatchEmote(e); });
      row.append(b);
    }
    return [h, row];
  }));
}
function closeEmotePanel() { if (emoteUi.panel) emoteUi.panel.style.display = 'none'; }
function toggleEmotePanel() {
  if (!running || !emoteItem()) return;
  const open = emoteUi.panel.style.display === 'none';
  emoteUi.panel.style.display = open ? 'block' : 'none';
  if (open && document.pointerLockElement) document.exitPointerLock?.();
}
async function playMatchEmote(e) {
  closeEmotePanel();
  const it = emoteItem(); if (!it || !running || player.alive === false) return;
  if (viewMode.mode !== 'tpp') { emoteUi.back = 'fpp'; setViewMode('tpp'); }
  ensurePlayerBody();
  try {
    const puppet = await playerBodyCtl?.actor?.puppetReady;
    if (!puppet) return;
    if (!puppet.has(e.clip)) puppet.addClips(await loadOwnRigPack(it, 'lobby', assetUrl));
    playerBodyCtl.emote(e.clip, { loop: !!e.loop, duration: e.kind === 'dance' ? 10 : 6 });
  } catch (err) { console.warn('Emote failed.', err); }
}
emoteUi.btn?.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
emoteUi.btn?.addEventListener('click', (ev) => { ev.stopPropagation(); toggleEmotePanel(); });
onTap(document.getElementById('touch-crouch'), (event) => {
  if (!running) return;
  crouchToggle = !crouchToggle; input.crouch = crouchToggle;
  event.currentTarget.setAttribute('aria-pressed', String(crouchToggle));
});
{
  // While scoped the sprint button doubles as "hold breath" (press and hold).
  const sprintBtn = touchSprintBtn;
  onTap(sprintBtn, () => {
    if (!running) return;
    if (weapon.scoped) { touchHoldBreath = true; return; } // scoped: hold breath while pressed
    sprintToggle = toggleSprintControl(sprintCtl);
    sprintBtn.setAttribute('aria-pressed', String(sprintToggle));
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) sprintBtn.addEventListener(ev, () => { touchHoldBreath = false; });
}

// ---------- Start / pause / restart flow ----------
// Desktop simulation still starts only after Three's real lock event (or an
// already-held lock). Preparation and Promise resolution are NOT acquisition.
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

function enterGame() {
  if (!contextRecovery.canRender || retryMatchReward) return;
  if (!recoverDailyProgress()) return;
  startScreen.style.display = 'none';
  pauseScreen.style.display = 'none';
  overScreen.style.display = 'none';
  running = true;
  bootDiagnostics.mark('running');
  gameOver = false;
  document.body.classList.add('playing');
  refreshEmoteButton();
  pauseCopy.textContent = isTouchDevice
    ? 'برای ادامه، دکمهٔ ادامه را بزن.'
    : 'برای ادامه، دکمه را بزن یا روی صفحه کلیک کن.';
}

let wasCrouched = false;
function startGame(mode = 'training', { requestPointer = true } = {}) {
  if (!contextRecovery.canRender || retryMatchReward) return;
  // This is the final entry guard, also covering URL/session autostarts and
  // post-match handoffs which do not pass through the menu's map picker.
  if (mode === 'snd' && (!world.sites || !mapSupportsMode(mode, MAPS.find(m => m.id === currentMapId)))) {
    loadingMatchRejected = true;
    showIncompatibleMapError();
    return;
  }
  bootDiagnostics.mark('match-requested');
  bootDiagnostics.mark('match-recovery');
  if (!recoverDailyProgress()) { bootDiagnostics.mark('match-save-blocked'); return; }
  soundEffects.music(null);
  wasCrouched = false;
  activeMode = normalizeMode(mode);
  bootDiagnostics.mark('match-reset');
  resetGame(activeMode);
  loadingMatchPrepared = true;
  bootDiagnostics.mark('match-audio');
  const audioEpoch = matchAudioEpoch;
  void soundEffects.unlock().then(() => {
    bootDiagnostics.mark('audio-unlock-return');
    if (audioEpoch !== matchAudioEpoch || gameOver) return;
    if (running) soundEffects.matchStart();
    if (!debugFlags.has('noambience')) {
      ambience.start(currentMapId);
      ambiencePaused = !running;
      ambience.setPaused(ambiencePaused);
    }
    bootDiagnostics.mark('audio-ambience-return');
  }).catch(error => bootDiagnostics.failure('audio-start-failed', error, { fallbackReady: true }));
  bootDiagnostics.mark('match-prepared');
  if (debugFlags.size) installDevMatchDemos({
    debugFlags, isRunning: () => running, isGameOver: () => gameOver, getActiveMode: () => activeMode,
    weapon, input, player, camera, world, enemyMgr, killFx, streakTracker, updateStreakButton,
    viewMode, ensurePlayerBody, getPlayerBodyCtl: () => playerBodyCtl, emoteItem, playMatchEmote, assistLos,
    offerPerks, endGame, isTeamMode, getTeamState: () => teamState, getSnd: () => snd,
    setDemoStick: (x, y, mag) => { movePointerId = 'demo'; input.moveX = x; input.moveY = y; moveStickMag = mag; },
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

controls.addEventListener('lock', enterGame);
controls.addEventListener('unlock', () => {
  clearInput();
  if (!gameOver && !brRuntime.isMapOpen()) {
    running = false;
    document.body.classList.remove('playing');
    pauseScreen.style.display = 'flex';
  }
});

function showIncompatibleMapError() {
  showError(preferences.lang === 'en'
    ? 'This map is not ready for Search & Destroy; select a map with bomb sites.'
    : 'این نقشه برای جست‌وجو و نابودی آماده نیست؛ نقشه‌ای با سایت بمب انتخاب کنید.');
}
// v1.5 menu 2: a card tap selects the mode, a second tap / PLAY / Enter starts it.
function launchMode(mode) {
  // Never silently replace the selected map. S&D needs authored bomb sites.
  if (!mapSupportsMode(mode, MAPS.find(m => m.id === menuMapId))) {
    showIncompatibleMapError();
    return;
  }
  // All modes, including bot training, use the player's chosen map.
  const want = mapForMode(mode, menuMapId);
  if (want !== currentMapId && !lanRole) {
    const url = matchReloadUrl(location.href, want, mode, sessionStore);
    document.getElementById('map-grid')?.classList.add('loading');
    location.replace(url);
    return;
  }
  startGame(mode);
}
const menuV2 = initMenuV2(startScreen, {
  storage: mapStorage, launch: launchMode, lang: preferences.lang,
  onSelect: mode => updateMapCompatibility(document.getElementById('map-grid'), MENU_MAPS, mode, preferences.lang),
  visible: () => startScreen.style.display !== 'none' && !document.getElementById('player-card')?.offsetParent,
});
updateMapCompatibility(document.getElementById('map-grid'), MENU_MAPS, menuV2?.selected, preferences.lang);
{ // footer: season + the same version string as the top bar
  const v = document.querySelector('#start-screen .brand-version')?.textContent || '';
  for (const el of document.querySelectorAll('[data-footer-version]')) el.textContent = v;
}
const sndActionEl = document.getElementById('snd-action'), sndActionLabel = sndActionEl?.querySelector('b');
if (sndActionEl) {
  const down = (e) => { e.preventDefault(); e.stopPropagation(); sndHold = true; };
  const up = (e) => { e?.stopPropagation?.(); sndHold = false; };
  sndActionEl.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) sndActionEl.addEventListener(ev, up);
}
addEventListener('keydown', (e) => { if (e.code === 'KeyE' && (activeMode === 'snd' || activeMode === 'br') && running) sndHold = true; });
addEventListener('keyup', (e) => { if (e.code === 'KeyE') sndHold = false; });
function sndRadarMarks() {
  const out = [];
  for (const s of Object.values(world.sites || {})) out.push({ x: s.x, z: s.z, label: s.name, color: snd?.bomb.site === s.name ? '#ff4a3d' : '#ffb347' });
  const b = snd?.bomb;
  if (b && (b.state === 'planted' || (b.state === 'dropped' && snd.playerSide === 'att'))) out.push({ x: b.pos.x, z: b.pos.z, label: '✹', color: '#ff4a3d', fill: 'rgba(60,0,0,.8)' });
  return out;
}

const resumeFromPause = () => {
  void soundEffects.unlock().catch(() => {});
  if (isTouchDevice) enterGame();
  else requestGamePointerLock();
};
const pauseRestartBtn = document.getElementById('pause-restart-btn');
document.getElementById('resume-btn').addEventListener('click', resumeFromPause);
pauseRestartBtn?.addEventListener('click', () => {
  if (retryMatchReward || lanRole === 'client') return;
  pauseScreen.style.display = 'none';
  if (lanRole === 'host' && lanMatchStarted) { void startHostedMatch(); return; }
  startGame(activeMode);
});
document.getElementById('pause-btn').addEventListener('click', pauseGame);
document.getElementById('pause-menu-btn').addEventListener('click', returnToMenu);
document.getElementById('game-over-menu-btn').addEventListener('click', returnToMenu);
installBackHandler({
  getState: () => ({
    playerCardOpen: !document.getElementById('player-card')?.hidden,
    bigMapOpen: brRuntime.isMapOpen(),
    hudEditorOpen: document.body.classList.contains('hud-editing'),
    emotePanelOpen: emoteUi.panel && emoteUi.panel.style.display !== 'none',
    crateOddsOpen: !document.getElementById('crate-odds')?.hidden,
    lanOpen: lanScreen.style.display !== 'none',
    running, gameOver,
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
    'leave-lan': () => void leaveLanLobby(),
    pause: pauseGame,
    resume: resumeFromPause,
    'return-menu': returnToMenu,
    'menu-play-tab': () => mainMenu.showTab('play'),
  },
});
// ---------- v1.3 end-of-match vote: 3 map + mode options, bots vote too ----------
const mapVoteEl = document.getElementById('map-vote'), voteOptionsEl = document.getElementById('vote-options');
const voteTimerEl = document.getElementById('vote-timer'), restartBtn = document.getElementById('restart-btn');
let vote = null;
function stopVote() {
  if (vote?.timer) clearInterval(vote.timer);
  vote = null;
  if (mapVoteEl) mapVoteEl.hidden = true;
  if (restartBtn) restartBtn.textContent = RESTART_TEXT();
}
// v1.4: vote texts follow the interface language
const voteEn = () => preferences.lang === 'en';
const voteMapName = (id) => { const m = MAPS.find(x => x.id === id); return (voteEn() ? m?.en : m?.name) || id; };
const voteModeName = (mode) => (voteEn() ? VOTE_MODES_EN : VOTE_MODES)[mode] || mode;
const voteNum = (n) => (voteEn() ? String(n) : numberFa.format(n));
const RESTART_TEXT = () => (voteEn() ? 'Play again' : 'شروع دوباره');
const nextMatchText = (o) => (voteEn() ? `Next match: ${voteLabel(o)}` : `بازی بعدی: ${voteLabel(o)}`);
function voteLabel(o) { return `${voteMapName(o.map)} — ${voteModeName(o.mode)}`; }
function startVote() {
  stopVote();
  if (lanRole || !mapVoteEl || !voteOptionsEl) return;
  const options = voteOptions(MENU_MAPS, currentMapId, activeMode);
  vote = { options, choice: -1, left: VOTE_SECONDS, result: null, timer: 0, cards: [] };
  voteOptionsEl.textContent = '';
  options.forEach((o, i) => {
    const card = document.createElement('button'); card.type = 'button'; card.className = 'vote-card';
    const c = document.createElement('canvas'); c.width = c.height = 64; drawMapPreview(c, mapPreview(o.map));
    const name = document.createElement('strong'); name.textContent = voteMapName(o.map);
    const mode = document.createElement('small'); mode.textContent = voteModeName(o.mode);
    const count = document.createElement('em'); count.className = 'vote-count';
    card.append(c, name, mode, count);
    card.addEventListener('click', () => {
      if (!vote || vote.result) return;
      vote.choice = i;
      vote.cards.forEach((k, j) => k.classList.toggle('mine', j === i));
      restartBtn.textContent = nextMatchText(o);
      soundEffects.tone(720, .06, 'triangle', .05, 900);
    });
    vote.cards.push(card); voteOptionsEl.append(card);
  });
  voteTimerEl.textContent = voteNum(vote.left);
  mapVoteEl.hidden = false;
  vote.timer = setInterval(() => {
    if (!vote) return;
    vote.left--; voteTimerEl.textContent = voteNum(Math.max(0, vote.left));
    if (vote.left <= 0) resolveVote();
  }, 1000);
}
function resolveVote() {
  if (!vote) return null;
  if (vote.result) return vote.result;
  clearInterval(vote.timer);
  const r = tallyVotes(vote.options, vote.choice, activeMode === 'snd' || isTeamMode(activeMode) ? 7 : 6);
  vote.result = r;
  vote.cards.forEach((card, i) => { card.classList.toggle('won', i === r.winner); card.querySelector('.vote-count').textContent = voteEn() ? `${r.counts[i]} vote${r.counts[i] === 1 ? '' : 's'}` : `${numberFa.format(r.counts[i])} رأی`; });
  voteTimerEl.textContent = '';
  restartBtn.textContent = nextMatchText(vote.options[r.winner]);
  return r;
}
function playVoteWinner() {
  if (retryMatchReward) return false;
  const r = resolveVote(); if (!r) return false;
  const o = vote.options[r.winner];
  stopVote();
  if (o.map === currentMapId) { startGame(o.mode); return true; }
  saveMapId(o.map, mapStorage); // URL fallback still carries the winner when persistence is blocked.
  location.replace(matchReloadUrl(location.href, o.map, o.mode, sessionStore));
  return true;
}
document.getElementById('restart-btn').addEventListener('click', () => {
  if (retryMatchReward) return;
  if (!lanRole && vote && playVoteWinner()) return;
  if (lanRole === 'client') {
    returnToMenu();
    return;
  }
  if (lanRole === 'host' && lanMatchStarted) {
    void (async () => {
      try {
        await lanTransport.send({ type: 'start', mode: activeMode, map: currentMapId });
        startLanMatch(activeMode);
      } catch (error) {
        showError(error?.message || 'شروع دوبارهٔ بازی شبکه‌ای ناموفق بود.');
      }
    })();
    return;
  }
  resetGame();
  if (isTouchDevice) enterGame();
  else {
    overScreen.style.display = 'none';
    requestGamePointerLock();
  }
});

function pauseGame() {
  if (!running || gameOver) return;
  if (pauseRestartBtn) pauseRestartBtn.hidden = lanRole === 'client';
  resetMobileAim();
  if (isTouchDevice) {
    clearInput();
    running = false;
    document.body.classList.remove('playing');
    pauseScreen.style.display = 'flex';
  } else {
    controls.unlock();
  }
}

// ---------- Zombie perks (pick 1 of 3 after each cleared wave) ----------
const BASE_GROUND_SPEED = player.groundSpeed;
let perkSpeedMul = 1; // × Gunsmith mobility, applied every frame
const perkPicker = document.getElementById('perk-picker');
let ownedPerks = {};
let perkChoices = [];
let perkTimer = 0;
function regenConfig() {
  const base = REGEN[activeMode] || REGEN.training;
  const cut = perkModifiers(ownedPerks).regenDelayCut;
  return cut ? { ...base, delay: Math.max(2, base.delay - cut) } : base;
}
function applyPerks() {
  const m = perkModifiers(ownedPerks);
  const oldMax = player.maxHealth;
  player.maxHealth = 100 + m.maxHealthBonus;
  if (player.maxHealth > oldMax) player.health += player.maxHealth - oldMax;
  player.health = Math.min(player.health, player.maxHealth);
  perkSpeedMul = m.speedMul;
  weapon.reloadSpeed = m.reloadSpeed;
  weapon.damageMul = m.damageMul;
}
function offerPerks() {
  perkChoices = rollPerks(ownedPerks);
  if (!perkChoices.length || !perkPicker) return;
  const cards = perkPicker.querySelector('.perk-cards');
  renderPerkChoices(cards, perkChoices, { owned: ownedPerks, format: numberFa.format, onChoose: choosePerk });
  perkTimer = 12;
  perkPicker.hidden = false;
}
function choosePerk(i) {
  const perk = perkChoices[i];
  if (!perk || perkPicker.hidden) return;
  ownedPerks[perk.id] = (ownedPerks[perk.id] || 0) + 1;
  applyPerks();
  perkPicker.hidden = true; perkChoices = [];
  combatFeed.showBanner(perk.name, perk.text, 'streak');
  soundEffects.tone(660, .12, 'triangle', .07, 990);
  updateHud();
}
function updatePerkPicker(dt) {
  if (!perkPicker || perkPicker.hidden) return;
  perkTimer -= dt;
  const t = perkPicker.querySelector('.perk-timer');
  if (t) t.textContent = numberFa.format(Math.max(0, Math.ceil(perkTimer)));
  if (perkTimer <= 0) choosePerk(0);
}
function resetPerks() {
  ownedPerks = {}; perkChoices = [];
  if (perkPicker) perkPicker.hidden = true;
  applyPerks();
}

// Low-health treatment: red/dark vignette that pulses with a heartbeat.
const lowHealthEl = document.getElementById('low-health');
// v1.1.2: one way back to the lobby. Clears inline display (the CSS grid layout
// was being overridden by 'flex') and every combat overlay that sits under the
// menu — a leftover low-health vignette tinted the menu red after a death.
function showMainMenu() {
  startScreen.style.display = '';
  lowHealthEl?.style.setProperty('--low', '0'); lowHealthEl?.classList.remove('beat');
  heartbeatTimer = 0;
  document.getElementById('damage-vignette')?.classList.remove('active');
  document.getElementById('damage-direction')?.replaceChildren();
  document.body.classList.remove('zombie-mode');
}
let heartbeatTimer = 0;
function updateLowHealth(dt) {
  const level = player.alive ? lowHealthLevel(player.health, player.maxHealth) : 0;
  lowHealthEl?.style.setProperty('--low', level.toFixed(3));
  if (level <= 0) { heartbeatTimer = 0; return; }
  heartbeatTimer -= dt;
  if (heartbeatTimer <= 0) {
    heartbeatTimer = 1 / (1.05 + level);
    soundEffects.heartbeat(.5 + .5 * level);
    lowHealthEl?.classList.remove('beat'); void lowHealthEl?.offsetWidth; lowHealthEl?.classList.add('beat');
  }
}

function resetGame(mode = activeMode) {
  matchAudioEpoch++;
  document.body.classList.toggle('br-mode', mode === 'br');
  try { currentMatchId = createMatchId(); } catch { currentMatchId = null; showError('شناسهٔ امن مسابقه ساخته نشد؛ ثبت جایزه ممکن نیست.'); }
  opticReticle?.classList.remove('on'); document.body.classList.remove('optic-ads');
  clearInput();
  resetMobileAim();
  bootDiagnostics.mark('reset-effects');
  shotEffects.clear();
  killFx.clear(); skinStage = 1;
  explosionFx.clear();
  shells.clear();
  grenades.reset();
  barrels.reset();
  resetStamina(stamina);
  cameraShake = 0;
  cameraFeel.reset();
  stepDistance = 0;
  performanceMeter.reset();
  perfReport.reset(); // a new match must not inherit the previous match's frame times
  zombieAudio.reset();
  enemyMgr.setStylizedZombies(document.getElementById('stylized-zombies').checked);
  enemyMgr.setDetailedBots(useDetailedBotModels(document.getElementById('lightweight-bots').checked));
  activeMode = normalizeMode(mode);
  document.body.classList.toggle('zombie-mode', activeMode === 'zombie');
  document.body.classList.toggle('gungame-mode', activeMode === 'gungame');
  document.body.classList.toggle('snd-mode', activeMode === 'snd');
  document.body.classList.toggle('team-mode', isTeamMode(activeMode));
  document.body.classList.toggle('ffa-mode', activeMode === 'ffa');
  document.body.classList.toggle('br-mode', activeMode === 'br');
  document.body.classList.remove('gg-dead', 'br-in-storm');
  if (activeMode !== 'br' && typeof brRuntime !== 'undefined') brRuntime.syncNonBr({ world, camera, weapon, mode: activeMode, onMapClose: () => !isTouchDevice && requestGamePointerLock() });
  teamRespawn = 0;
  bootDiagnostics.mark('reset-player-weapon');
  player.reset(world.playerSpawn, world.playerSpawnYaw || 0);
  // Ordinary arena modes start from the player's selected loadout. Gun Game
  // intentionally uses the ladder, equipped later after this reset.
  if (activeMode !== 'gungame') { weapon.setLoadout(mainMenu.loadout, { deferViewBuild: true }); }
  weapon.reset();
  ggRespawn = 0;
  resetPerks();
  if (usesSkillCard(activeMode) && !lanRole) { Object.assign(ownedPerks, skillPerks(streakPrefs.skill)); applyPerks(); } // v1.4 skill card
  streakTracker.setSelected(streakPrefs.streaks); streakTracker.reset(); uavUntil = -1; strikeQueue = [];
  matchWeaponKills = {};
  player.health = player.maxHealth;
  if (activeMode === 'snd') snd.reset();
  if (isTeamMode(activeMode)) { ensureTeamLayout(); teamState ??= new TeamMatchState(activeMode, teamLayout.flags); teamState.hillSpots = teamLayout.hills; teamState.reset(activeMode); }
  ffaRespawn = 0;
  if (activeMode === 'ffa') { ensureFfaLayout(); ffaState ??= new FfaState(); }
  bootDiagnostics.mark('reset-enemies');
  if (activeMode === 'br') {
    brRuntime.start({ world, scene, enemyMgr, player, weapon, grenades, combatFeed, soundEffects, teamSpawns, pickFlagSpots, armPlayerShield, scheduleMatchEffect, squad: document.getElementById('br-squad')?.checked !== false, onMapClose: () => !isTouchDevice && requestGamePointerLock() });
  } else {
    enemyMgr.start(activeMode, activeMode === 'snd' ? sndStartOptions() : isTeamMode(activeMode) ? teamStartOptions() : activeMode === 'ffa' ? ffaStartOptions() : null);
    if (activeMode === 'ffa' && ffaState) {
      // the scoreboard exists only once the bots do
      ffaState.reset([{ id: 'player', name: 'تو' }, ...enemyMgr.enemies.filter(e => e.ffaId).map(e => ({ id: e.ffaId, name: e.sndName }))]);
    }
    if (isTeamMode(activeMode)) {
      teamPlacePlayer();
      teamFlagsFx ??= new DomFlags(scene);
      if (activeMode === 'dom') teamFlagsFx.build(teamLayout.flags); else if (activeMode === 'hp') teamFlagsFx.build(teamState.flags); else teamFlagsFx.clear();
      scheduleMatchEffect(() => { if (isTeamMode(activeMode)) teamAnnounce(); }, 400);
    } else teamFlagsFx?.clear();
    if (activeMode === 'snd') { sndPlacePlayer(); scheduleMatchEffect(() => { if (activeMode === 'snd') sndAnnounceRound(); }, 400); }
    if (activeMode === 'ffa') { ffaPlacePlayer(pickFfaSpawn(ensureFfaLayout().spawns, ffaThreats(), { fallback: { x: 0, z: 0 } })); scheduleMatchEffect(() => { if (activeMode === 'ffa') ffaAnnounce(); }, 400); }
    // modes without their own placement helper (training / zombie / gun game) get the same window
    if (!isTeamMode(activeMode) && activeMode !== 'snd' && activeMode !== 'ffa') armPlayerShield();
    if (activeMode === 'gungame') { gunGame.reset(enemyMgr.enemies.filter(e => e.kind === 'bot').length); ggEquip(); }
    resetPickups(world.pickups);
  }
  if (activeMode === 'br') teamFlagsFx?.clear();
  bootDiagnostics.mark('reset-hud');
  scoreKeeper.reset();
  matchStats.reset(enemyMgr.enemies.filter(e => e.sndName).map(statsActor));
  pendingKills = [];
  combatFeed.clear();
  lowHealthEl?.style.setProperty('--low', '0');
  enemyMgr.botDifficulty = preferences.botDifficulty;
  if (typeof applyMatchMutators === 'function') applyMatchMutators({ player, enemyMgr, mutators: lanRole ? null : preferences.mutators });
  updateHud();
  updateStreakButton();
  gameOver = false;
  overScreen.style.display = 'none';
  postMatch.close();
  stopVote();
}

function returnToMenu() {
  matchAudioEpoch++;
  document.body.classList.remove('br-mode');
  postMatch.close();
  stopVote();
  ambience.stop();
  brRuntime.clear();
  document.body.classList.remove('br-mode', 'br-in-storm');
  gameOver = true;
  running = false;
  soundEffects.music('menu');
  if (lanRole) void closeLanSession();
  clearInput();
  document.body.classList.remove('playing');
  if (controls.isLocked) controls.unlock();
  lanScreen.style.display = 'none';
  pauseScreen.style.display = 'none';
  overScreen.style.display = 'none';
  showMainMenu();
}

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

function endGame({ gg = null, snd: sndResult = null, team: teamResult = null, ffa: ffaResult = null, br: brResult = null } = {}) {
  // Claim completion before UI; persistent settlement also deduplicates by match ID.
  if (gameOver) return;
  matchAudioEpoch++;
  gameOver = true;
  running = false;
  flushPendingKills();
  scoreKeeper.died();
  // Persist before touching result-screen DOM or playing result audio.
  const previousBest = loadBest(preferenceStorage, activeMode);
  const result = gg === 'win' || sndResult === 'win' || teamResult === 'win' || brResult?.won ? 'win'
    : gg === 'lose' || sndResult === 'lose' || teamResult === 'lose' || (brResult && !brResult.won) ? 'lose' : teamResult === 'draw' ? 'draw' : null;
  const summary = Object.freeze({ mode: activeMode, kills: enemyMgr.kills, points: scoreKeeper.score,
    wave: activeMode === 'zombie' ? enemyMgr.wave : 0, bestStreak: scoreKeeper.bestStreak, headshots: scoreKeeper.headshots,
    result, sndResult, teamResult, teamBonus: teamResult ? teamMatchBonus(teamResult) : 0,
    lanRole, endedAt: Date.now(), first: gg === 'win' || ((activeMode === 'snd' || isTeamMode(activeMode)) && matchStats.mvpRow(null) === matchStats.you) });
  const matchId = currentMatchId; // retry closes over this match, never the next one
  let settlement = settleMatch(preferenceStorage, matchId, summary, dailyJournal);
  const newBest = settlement.ok && settlement.value.newBest;
  const attempt = () => {
    if (!settlement.ok) settlement = settleMatch(preferenceStorage, matchId, summary, dailyJournal);
    if (settlement.ok) {
      publishMatchReward(settlement.value);
      retryMatchReward = null;
      rewardSavePanel.hidden = true;
    } else {
      retryMatchReward = attempt;
      rewardSavePanel.hidden = false;
      const cratesRow = document.getElementById('final-crates-row'); if (cratesRow) cratesRow.hidden = true;
      for (const id of ['final-coins', 'final-xp', 'final-winstreak']) {
        const el = document.getElementById(id); if (el) el.textContent = 'ثبت نشد / Not saved';
      }
    }
  };
  attempt();
  opticReticle?.classList.remove('on'); document.body.classList.remove('optic-ads');
  if ((!gg || gg === 'lose') && !sndResult && !teamResult && !brResult?.won) soundEffects.death();
  teamRespawn = 0; document.body.classList.remove('team-mode');
  ffaRespawn = 0; document.body.classList.remove('ffa-mode');
  document.body.classList.remove('br-mode', 'br-in-storm');
  if (typeof brRuntime !== 'undefined') brRuntime.clear();
  sndHold = false; document.body.classList.remove('snd-mode');
  document.body.classList.remove('gg-dead');
  ggRespawn = 0;
  if (lanRole === 'host' && lanMatchStarted) {
    void lanTransport.send({ type: 'end' }).catch(() => {});
  }
  clearInput();
  document.body.classList.remove('playing');
  finalScore.textContent = numberFa.format(enemyMgr.kills);
  finalLabel.textContent = activeMode === 'zombie' ? 'زامبی ازبین‌رفته' : 'حذف';
  const overTitle = document.getElementById('over-title');
  if (overTitle) {
    overTitle.dataset.default ??= overTitle.textContent;
    overTitle.textContent = gg === 'win' ? 'برندهٔ گان‌گیم!' : gg === 'lose' ? `${gunGame.winner?.name || 'ربات'} برنده شد`
      : sndResult ? `${sndResult === 'win' ? 'پیروزی' : 'شکست'} ${numberFa.format(snd.us)} : ${numberFa.format(snd.them)}`
        : teamResult ? `${teamResult === 'win' ? 'پیروزی' : teamResult === 'draw' ? 'مساوی' : 'شکست'} ${numberFa.format(teamState.score.ally)} : ${numberFa.format(teamState.score.enemy)}`
          : ffaResult?.length ? `${teamResult === 'win' ? 'برندهٔ میدان!' : 'باختی'} — ${ffaResult.map(r => `${numberFa.format(r.place)}. ${r.name} ${numberFa.format(r.kills)}`).join(' · ')}`
            : brResult ? (brResult.won ? `برندهٔ بتل رویال! رتبه ۱ از ${numberFa.format(brResult.total)}` : `رتبه ${numberFa.format(brResult.place)} از ${numberFa.format(brResult.total)}`)
              : overTitle.dataset.default;
  }
  finalWaveRow.style.display = activeMode === 'zombie' ? 'block' : 'none';
  finalWave.textContent = numberFa.format(enemyMgr.wave);
  soundEffects.music(gg === 'win' || sndResult === 'win' || teamResult === 'win' || brResult?.won || (gg !== 'lose' && sndResult !== 'lose' && teamResult !== 'lose' && !brResult && newBest && scoreKeeper.score > 0) ? 'win' : 'lose');
  document.getElementById('final-points').textContent = numberFa.format(scoreKeeper.score);
  document.getElementById('final-headshots').textContent = numberFa.format(scoreKeeper.headshots);
  document.getElementById('final-streak').textContent = numberFa.format(scoreKeeper.bestStreak);
  { const w = document.getElementById('final-weapon'), txt = weaponXpSummary(); if (w) { w.textContent = txt; w.hidden = !txt; } }
  { // v1.6 full results: accuracy, headshot %, win streak + team scoreboard with MVP
    const result = gg === 'win' || sndResult === 'win' || teamResult === 'win' ? 'win' : gg === 'lose' || sndResult === 'lose' || teamResult === 'lose' ? 'lose' : teamResult === 'draw' ? 'draw' : null;
    const streak = settlement.ok ? settlement.value.streak : null;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('final-acc', `${numberFa.format(matchStats.accuracy())}٪`);
    set('final-hsrate', `${numberFa.format(matchStats.headshotRate())}٪`);
    if (settlement.ok) set('final-winstreak', streak ? (result === 'win' && streak.cur > 1 ? `${numberFa.format(streak.cur)} 🔥` : numberFa.format(streak.cur)) : '—');
    const board = document.getElementById('final-board');
    const teamy = activeMode === 'snd' || isTeamMode(activeMode);
    if (board) {
      board.hidden = !teamy;
      board.innerHTML = teamy ? boardHtml(matchStats, { result, lang: preferences.lang,
        allyScore: activeMode === 'snd' ? snd.us : teamState?.score.ally, enemyScore: activeMode === 'snd' ? snd.them : teamState?.score.enemy }) : '';
    }
    overScreen.classList.toggle('has-board', teamy);
  }
  drawDaily();
  const bestEl = document.getElementById('final-best');
  bestEl.textContent = !settlement.ok ? 'رکورد ذخیره نشد / Not saved' : newBest ? '★ رکورد جدید!' : `رکورد: ${numberFa.format(Math.max(previousBest, scoreKeeper.score))}`;
  bestEl.classList.toggle('new-record', newBest);
  if (controls.isLocked) controls.unlock();
  const showResults = () => { overScreen.style.display = 'flex'; startVote(); };
  // v1.6: team modes + S&D first line the squad up (likes, MVP), then the full results
  const teamy = activeMode === 'snd' || isTeamMode(activeMode);
  if (teamy && postMatch.available && !debugFlags.has('nopostmatch')) {
    postMatch.lobbyMembers = lobbyMembers();
    postMatch.show({ rows: matchStats.table('ally'), result, mvpId: matchStats.mvpRow(result)?.id, youSkin: operatorMenu.skinId,
      playerLevel: levelFromXp(playerCard.profile.stats.xp).level, youLabel: preferences.lang === 'en' ? 'You' : (playerCard.profile.name || 'تو'),
      score: activeMode === 'snd' ? [snd.us, snd.them] : teamState ? [teamState.score.ally, teamState.score.enemy] : null }, showResults);
  } else showResults();
}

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
  applyPixelRatio();
});

function* blobShadowSources() {
  for (const e of enemyMgr.enemies) {
    if (!e.alive || !e.group?.visible) continue;
    const p = e.group.position;
    yield { x: p.x, y: Math.max(0, p.y), z: p.z, r: .42 };
  }
  // The local player gets a contact shadow in FPP too (seen when looking down,
  // CODM-style presence) — feet = eye minus the current (crouch-blended) eye height.
  if (player.alive !== false) {
    const eyeH = player.eyeNow();
    yield { x: player.camera.position.x, y: Math.max(0, player.camera.position.y - eyeH), z: player.camera.position.z, r: .4 };
  }
  for (const a of networkPlayers.actors.values()) if (a.group.visible) yield { x: a.group.position.x, y: a.group.position.y, z: a.group.position.z, r: .42 };
}

// World first, then the viewmodel over a cleared depth buffer (no wall clipping,
// FOV independent). Shadow maps are not re-rendered for the second pass.
const decalProbe = createDecalProbe({ debugFlags, renderer, decals, scene, camera });
const gamepadState = createGamepadState();
// ?shots (dev): press P to POST the WebGL canvas to the preview server (tools/preview-server.py).
const devShot = createDevShot(renderer);
// ?layoutaudit (dev, with tools/preview-server.py): POST the boxes of every visible HUD/menu/touch element
// to /__log so tools/layout-audit.py can draw them over a canvas shot and flag overlaps at phone sizes.
// ?autostart=training|zombie starts a match once the menu is up.
let pendingAutoStart = null;
try { pendingAutoStart = sessionStorage.getItem('rof-autostart'); sessionStorage.removeItem('rof-autostart'); } catch { /* private mode */ }
pendingAutoStart = lanRejoinBoot ? null : (debugFlags.get('autostart') || oneShotStart || pendingAutoStart);
// Explicit QA delay remains opt-in, never the production default.
const autoStartNotBefore = performance.now() + Math.max(0, Number(debugFlags.get('autodelay')) || 0);
if (debugFlags.has('layoutaudit')) {
  const SEL = '#hud *, #touch-controls *, #view-toggle, #radar, #kill-feed, #hud-editor, #start-screen .menu-topbar, #start-screen .menu-tab, #start-screen .menu-body, #start-screen .mode-card, #start-screen .map-card, #start-screen .menu-heading, #crosshair, #hit-marker, #streak-banner, #perk-picker';
  window.__rofAudit = (tag) => {
    const out = { tag, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, playing: document.body.classList.contains('playing'), boxes: [] };
    for (const el of document.querySelectorAll(SEL)) {
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      let op = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const c = getComputedStyle(e); op *= +c.opacity; if (c.display === 'none' || c.visibility === 'hidden') { op = 0; break; } }
      if (op < .05) continue;
      const txt = (el.children.length ? '' : (el.textContent || '').trim().slice(0, 24));
      out.boxes.push({ id: el.id || '', cls: String(el.className?.baseVal ?? el.className ?? '').split(' ').slice(0, 2).join('.'), tag: el.tagName.toLowerCase(), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), txt, op: +op.toFixed(2), z: cs.zIndex });
    }
    fetch('/__log', { method: 'POST', body: JSON.stringify(out) }).catch(() => {});
    try { devShot.pending = 'audit-' + tag; } catch { /* shots off */ }
    return out;
  };
  setTimeout(() => window.__rofAudit('menu'), 3000);
  if (debugFlags.has('autostart')) setTimeout(() => window.__rofAudit('game'), +(debugFlags.get('autodelay') || 0) + 5000);
}
if (debugFlags.has('shots')) {
  // dev: L dumps the menu operator's gear vs body (world space) to the preview server log
  window.__rofLog = (o) => fetch('/__log', { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o) });
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyB') { // blood probe: a kill burst 3 m ahead, on the floor
      const d = new THREE.Vector3(); camera.getWorldDirection(d); d.y = 0; d.normalize();
      const pt = camera.position.clone().addScaledVector(d, 3); pt.y = Math.max(.9, camera.position.y - .5);
      for (let k = 0; k < 3; k++) shotEffects.bloodHit(pt, d, { gore: preferences.gore, headshot: k === 0, kill: true, floorY: 0 });
      return;
    }
    if (e.code === 'KeyK') { const g = menuStage?.actor?.model?.getObjectByName('operator-gear'); if (g) g.material = new THREE.MeshBasicMaterial({ color: 0x00ff00 }); return; }
    if (e.code === 'KeyJ') { menuStage?.actor?.model?.traverse(o => { if (o.isSkinnedMesh && o.name !== 'operator-gear') o.visible = !o.visible; }); return; }
    if (e.code !== 'KeyL') return;
    const model = menuStage?.actor?.model; if (!model) return;
    model.updateMatrixWorld(true);
    const out = { meshes: [] }; const v = new THREE.Vector3();
    model.traverse(o => { if (o.isSkinnedMesh) {
      const p = []; for (const i of [0, 30, 100]) { if (i >= o.geometry.attributes.position.count) continue; v.fromBufferAttribute(o.geometry.attributes.position, i); const b = v.toArray(); o.applyBoneTransform(i, v); v.applyMatrix4(o.matrixWorld); p.push({ i, bind: b.map(x => +x.toFixed(3)), world: v.toArray().map(x => +x.toFixed(3)) }); }
      out.meshes.push({ name: o.name, bindMode: o.bindMode, bindMatrix: o.bindMatrix.elements.map(x => +x.toFixed(3)), matrixWorld: o.matrixWorld.elements.map(x => +x.toFixed(3)), parent: o.parent?.name, sameSkel: o.skeleton === model.getObjectByName('operator-gear')?.skeleton, p });
    } });
    window.__rofLog(out);
  });
}
// ?autoshot=<ms> (dev, with tools/preview-server.py): a canvas shot every <ms> while a match runs
installShotBindings({ devShot, debugFlags, isRunning: () => running });
let firstWorldFramePending = true;
function renderWorldAndViewmodel() {
  if (firstWorldFramePending) bootDiagnostics.mark('first-world-render-enter');
  renderWorldPasses(renderer, scene, camera, viewCamera, weapon.view.visible);
  if (firstWorldFramePending) {
    firstWorldFramePending = false;
    bootDiagnostics.mark('first-world-render-return');
  }
  if (decalProbe && decals && ++decalProbe.n % 30 === 0) decalProbe.run();
}

const clock = new THREE.Clock();
const pauseFrameGate = new PauseFrameGate();
// C25: Three restores its internal GPU resources; game state stays paused.
const contextPanel = document.getElementById('context-recovery');
const contextMessage = document.getElementById('context-message');
document.getElementById('context-reload')?.addEventListener('click', () => location.reload());
const contextRecovery = new ContextRecovery(canvas, {
  lost: () => {
    const wasPlaying = running;
    running = false; clearInput(); weapon.setTrigger(false); resetMobileAim();
    document.body.classList.remove('playing');
    ambience.setPaused(true);
    if (controls.isLocked) controls.unlock();
    if (wasPlaying && !gameOver) pauseScreen.style.display = 'flex';
    if (contextPanel) contextPanel.hidden = false;
    if (contextMessage) contextMessage.textContent = preferences.lang === 'en'
      ? 'Graphics interrupted. The game is paused while the GPU recovers.'
      : 'ارتباط گرافیکی قطع شد. بازی تا بازیابی گرافیک متوقف است.';
  },
  restored: () => {
    pauseFrameGate.invalidate();
    renderer.resetState();
    renderer.setSize(window.innerWidth, window.innerHeight); applyPixelRatio();
    renderer.shadowMap.needsUpdate = true;
    frameLimiter.set(preferences.fpsCap); clock.getDelta();
    if (contextPanel) contextPanel.hidden = true;
    // No enterGame here: Resume requires an explicit gesture after recovery.
  },
  failed: error => {
    bootDiagnostics.failure('graphics-failed', error);
    console.warn('Graphics recovery failed.', error);
    if (contextPanel) contextPanel.hidden = false;
    if (contextMessage) contextMessage.textContent = preferences.lang === 'en'
      ? 'Graphics could not recover. Reloading starts a new session; the current match will be lost.'
      : 'بازیابی گرافیک ناموفق بود. بارگذاری دوباره، مسابقهٔ جاری را از بین می‌برد.';
  },
});
// Cover a loss during top-level async boot, before these game listeners existed.
if (renderer.getContext().isContextLost()) contextRecovery.onLost({ preventDefault() {} });
let lastMenuVisible = null;
function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  try { animateFrame(now); } catch (error) { contextRecovery.fail(error); }
}
function animateFrame(now) {
  if (!contextRecovery.canRender) { clock.getDelta(); return; }
  if (pendingAutoStart && loadingReadiness.ready && now >= autoStartNotBefore) {
    const mode = pendingAutoStart; pendingAutoStart = null;
    // A map reload/rAF does not carry the original desktop click's activation.
    startGame(mode, { requestPointer: false });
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
    stepGamepad(gamepadState, pickActiveGamepad(navigator.getGamepads()), elapsed, {
      running, gameOver, frozen: activeMode === 'snd' && snd && (snd.phase === 'prep' || (sndHold && sndActionOn)),
      lookScale: preferences.lookSensitivity * aimSensitivityScale(), input,
      onLook: (dy, dp) => player.alive !== false && rotateView(dy, dp),
      onFire: (on) => weapon.setTrigger(on), onAim: (on) => weapon.setAim(on),
      onCrouch: () => { crouchToggle = !crouchToggle; input.crouch = crouchToggle; },
      onReload: () => weapon.startReload(), onSwitchNext: () => weapon.switchNext(),
      onSwitchSlot: (i) => weapon.switchTo(i), onSprint: (on) => { sprintHeld = on; },
      onGrenade: () => throwGrenade(),
      onPauseToggle: () => { if (running) pauseGame(); else if (pauseScreen.style.display !== 'none') resumeFromPause(); },
      onToggleMap: () => brRuntime.toggleMap({ requestLock: () => !isTouchDevice && requestGamePointerLock() }),
    });
  }
  playerAim.beginFrame();
  visualVelocity.set(0, 0, 0); let visualDt = 0;
  if (running && !gameOver) stepSimulation(elapsed, dt => {
    if (!running || gameOver) return false;
    input.aim = weapon.aimBlend;
    const movingForward = input.forward || (input.moveY || 0) > 0.35;
    if (isTouchDevice) {
      // v1.1.1 sprint lock: push the stick past its ring (or hold it at the rim), or tap the button.
      const want = updateSprintControl(sprintCtl, dt, { active: movePointerId !== null, forward: input.moveY || 0, x: input.moveX || 0, mag: moveStickMag, keyboardForward: !!input.forward });
      if (want !== sprintToggle) { sprintToggle = want; touchSprintBtn?.setAttribute('aria-pressed', String(want)); }
    }
    const wantRun = (sprintHeld || sprintToggle) && movingForward;
    if (wantRun && !prevWantRun && !player.sliding) standUp(); // starting to sprint stands you up
    prevWantRun = wantRun;
    if (weapon.aimHeld !== lastAimHeld) { lastAimHeld = weapon.aimHeld; syncTouchAimButton(); soundEffects.sights(lastAimHeld); }
    if (stamina.locked && !staminaWasLocked) soundEffects.catchBreath();
    staminaWasLocked = !!stamina.locked;
    input.sprint = updateStamina(stamina, dt, {
      wantsSprint: sprintHeld || sprintToggle,
      moving: movingForward && player.onGround,
      blocked: weapon.aimHeld || weapon.triggerDown || weapon.reloading || ((player.crouchBlend || 0) > .5 && !player.sliding && input.crouch),
    });
    if (input.sprint !== document.body.classList.contains('sprinting')) document.body.classList.toggle('sprinting', input.sprint);
    const oldX = camera.position.x, oldZ = camera.position.z;
    const sndFrozen = activeMode === 'snd' && snd && (snd.phase === 'prep' || (sndHold && sndActionOn));
    if (sndFrozen) { weapon.setTrigger(false); sndFrozenInput.crouch = input.crouch; }
    if (player.alive !== false) player.update(dt, sndFrozen ? sndFrozenInput : input, world.bounds);
    else weapon.setTrigger(false);
    updateMobileAim(dt, sndFrozen);
    const dxVisual = camera.position.x - oldX, dzVisual = camera.position.z - oldZ;
    visualVelocity.x += dxVisual; visualVelocity.z += dzVisual; visualDt += dt;
    const moveSpeed = dt > 0 ? Math.hypot(dxVisual, dzVisual) / dt : 0;
    skyline.update(dt);
    world.update?.(dt, camera.position);
    {
      // v1.2 reactive camo: 3 stages by kill streak (mythic level 5/6 unlock stages 2/3)
      const fx = weapon.skinFx, stage = reactiveStage(scoreKeeper.streak || 0, fx?.stages || 1);
      if (stage > skinStage && fx?.stages > 1) combatFeed.showBanner(`کموی واکنشی — مرحلهٔ ${numberFa.format(stage)}`, '', 'streak');
      skinStage = stage;
      updateSkinFx(dt, stageReact(stage, fx?.baseReact || 0), preferences.reduceMotion);
    }
    weapon.setKillCount(scoreKeeper.kills || 0); // legendary wrist counter (redraws only on change)
    weapon.update(dt, { speed: Math.min(13, moveSpeed), grounded: player.onGround || player.mantling, reduceMotion: preferences.reduceMotion, sprinting: (input.sprint && !player.sliding) || player.mantling, crouching: player.crouchBlend > .5, holdBreath: sprintHeld || touchHoldBreath });
    stepInfiniteAmmo(weapon, grenades, lanRole ? null : preferences.mutators);
    { const c = (player.crouchBlend || 0) > .5; if (c !== wasCrouched) { wasCrouched = c; soundEffects.crouch(); } }
    {
      // Strafe roll follows the real sideways velocity, not the key press.
      const yaw = camera.rotation.y, side = player.vel.x * Math.cos(yaw) - player.vel.z * Math.sin(yaw);
      cameraFeel.update(dt, { strafe: side / 9, reduceMotion: preferences.reduceMotion });
    }
    // Footsteps (design cue: Footsteps.cs) follow real displacement, not input.
    if (player.onGround && moveSpeed > 1.5) {
      stepDistance += moveSpeed * dt;
      const stride = input.sprint ? 2.75 : 2.15;
      if (stepDistance >= stride) { stepDistance -= stride; soundEffects.footstep(input.sprint, groundSurface()); }
    } else stepDistance = Math.min(stepDistance, 1.2);
    shotEffects.update(dt);
    fxClock += dt; killFx.update(dt, fxClock);
    shells.update(dt);
    grenades.update(dt);
    barrels.update(dt, (p) => Math.hypot(camera.position.x - p.x, camera.position.z - p.z) < 1.6
      || enemyMgr.enemies.some(e => e.alive && Math.hypot(e.group.position.x - p.x, e.group.position.z - p.z) < 1.2));
    explosionFx.update(dt);
    cameraShake = Math.max(0, cameraShake - dt * 1.8);
    enemyMgr.update(dt, getEnemyTargets());
    if (activeMode === 'zombie' && player.alive !== false) zombieAudio.update(dt, enemyMgr.enemies, camera.position);
    if (!running || gameOver) return false;
    if (activeMode === 'gungame') { updateGunGame(dt); if (!running || gameOver) return false; }
    if (activeMode === 'snd') { updateSnd(dt); if (!running || gameOver) return false; }
    if (isTeamMode(activeMode)) { updateTeam(dt); if (!running || gameOver) return false; }
    if (activeMode === 'ffa') { updateFfa(dt); if (!running || gameOver) return false; }
    if (activeMode === 'br') { brRuntime.update(dt, { camera, player, weapon, enemyMgr, combatFeed, soundEffects, endGame, updateHud, reviveHold: sndHold, reviveActionEl: sndActionEl, reviveActionLabel: sndActionLabel }); if (!running || gameOver) return false; }
    updateStrikes();
    player.regen(dt, regenConfig());
    updatePerkPicker(dt);
    updateLowHealth(dt);
    if (activeMode !== 'br') updatePickups(world.pickups, player, weapon, dt, restored => {
      if (lanRole === 'client') void lanTransport.send({ type: 'heal', amount: restored }).catch(() => {});
    }, grenades, () => soundEffects.pickup());
    updateZoneLabel(dt);
    // The radar draw is throttled to 15 Hz inside Radar.update; hand it a builder so the
    // filters/maps below only run when a frame is actually drawn.
    if (preferences.showRadar) radar.update(dt, () => ({
      position: camera.position,
      yaw: camera.rotation.y,
      enemies: enemyMgr.enemies.filter(e => e.alive && e.team !== 'ally' && ((activeMode !== 'snd' && !isTeamMode(activeMode)) || enemyMgr.elapsed < uavUntil || enemyMgr.elapsed - (e.lastShotAt ?? -9) < 1.6)).map(e => e.group.position),
      marks: activeMode === 'snd' ? sndRadarMarks() : isTeamMode(activeMode) && (teamState?.mode === 'dom' || teamState?.mode === 'hp') ? teamRadarMarks() : [],
      pickups: activeMode === 'br' ? brRuntime.radarExtra().lootPickups : world.pickups.filter(p => p.active && p.type !== 'health').map(p => ({ position: p.mesh.position, color: '#ffc85c' })),
      ...(activeMode === 'br' ? brRuntime.radarState() : { storm: null, waypoint: null, flight: null }),
      barrels: barrels.barrels.filter(b => b.alive).map(b => b.position),
      allies: radarAllies(remotePlayerStates.values(), enemyMgr.enemies, activeMode === 'snd' || isTeamMode(activeMode) || activeMode === 'br'),
      grenades: grenades.live.map(g => g.pos),
    }));
    if (lanRole && lanMatchStarted) {
      lanSendTimer += dt;
      if (lanSendTimer >= 0.1) {
        lanSendTimer %= 0.1;
        if (lanRole === 'host') {
          void lanTransport.send({
            type: 'state',
            game: enemyMgr.getNetworkState(),
            players: getLanPlayersSnapshot(),
          }).catch(() => {});
        } else {
          void lanTransport.send({
            type: 'player',
            playerId: localLanId,
            name: localPlayerName,
            state: getLocalPlayerState(),
          }).catch(() => {});
        }
      }
    }
  });
  if (lanRole && lanMatchStarted) {
    networkPlayers.cameraPosition = camera.position;
    // v1.9.5: the update loop is a for..of, so hand it the iterator instead of cloning the map per frame.
    networkPlayers.update(remotePlayerStates.values(), lanRole === 'host' ? 'host' : localLanId, elapsed);
  }
  if (pendingKills.length) flushPendingKills();
  // C09: prepare the CURRENT pose, FPP hands and camera boom before drawing.
  // Gameplay eye position is still unmodified here.
  {
    const eyeNow = camera.position;
    // Simulation already advanced the boom once per weapon substep. Refresh
    // collision/current pose only; rendering must not advance blend a second time.
    const off = playerAim.prepare(running && !gameOver ? 0 : elapsed);
    tppOffset.copy(off);
    if (playerBodyCtl) {
      const show = viewMode.thirdPerson && running;
      playerBody.visible = show;
      if (show) {
        playerBodyCtl.syncWeaponVisual(weapon.thirdPersonVisual());
        const eye = player.eyeNow();
        playerBodyCtl.update(elapsed, { position: eyeNow, feetY: eyeNow.y - eye, yaw: camera.rotation.y + devBodyYaw, pitch: camera.rotation.x,
          velocity: visualDt > 0 ? visualVelocity.multiplyScalar(1 / visualDt) : visualVelocity, sprint: !!input.sprint, crouch: (player.crouchBlend || 0) > .5, onGround: player.onGround,
          aiming: (weapon.aimBlend || 0) > .2 || weapon.triggerDown, reloading: !!weapon.reloading,
          sliding: !!player.sliding, reloadTime: weapon.current?.reloadRemaining || weapon.current?.reload || 1.4 });
      }
    } else if (viewMode.mode === 'tpp') ensurePlayerBody();
    updateFppArms(elapsed);
    if (emoteUi.back && playerBodyCtl && !playerBodyCtl.emoting && playerBodyCtl.actor?.puppet && !playerBodyCtl.actor.puppet.locked) { emoteUi.back = null; setViewMode('fpp'); }
  }
  if (running && !gameOver) {
    controls.pointerSpeed = preferences.lookSensitivity * aimSensitivityScale();
    // Sniper scope: reticle overlay, viewmodel hidden behind the lens.
    const scoped = weapon.scoped;
    player.groundSpeed = BASE_GROUND_SPEED * perkSpeedMul * (weapon.current?.mobility || 1);
    // v1.2 Gunsmith optic: red dot / holo / ACOG reticle while aiming
    const optic = weapon.current?.optic, opticOn = !!optic && !scoped && weapon.aimBlend > .6 && !viewMode.thirdPerson;
    if (opticOn !== opticReticle?.classList.contains('on') || (optic && opticReticle?.dataset.kind !== optic.reticle)) {
      opticReticle?.classList.toggle('on', opticOn);
      document.body.classList.toggle('optic-ads', opticOn);
      if (optic && opticReticle) { opticReticle.className = `${optic.reticle}${opticOn ? ' on' : ''}`; opticReticle.dataset.kind = optic.reticle; opticReticle.style.setProperty('--ret', optic.color); }
    }
    if (scoped !== document.body.classList.contains('scoped')) {
      document.body.classList.toggle('scoped', scoped);
      scopeOverlay?.classList.toggle('on', scoped);
    }
    weapon.view.visible = !scoped && !weapon.unarmed && !viewMode.thirdPerson && !((activeMode === 'snd' || isTeamMode(activeMode)) && player.alive === false);
    document.body.classList.toggle('tpp', viewMode.thirdPerson);
    if (scoped && scopeBreath) {
      scopeBreath.style.setProperty('--b', (weapon.breath ?? 1).toFixed(3));
      scopeBreath.classList.toggle('out', !!weapon.breathOut);
      scopeBreath.classList.toggle('hold', !!weapon.holdingBreath);
    }
    hud.setAimFeedback(weapon);
    paintPlayerShield(elapsed);
    updateHud();
  }
  if (running && !gameOver) blobShadows.update(blobShadowSources());
  else blobShadows.update([]);
  enemyVisualCuller.update(camera, enemyMgr.enemies, world.colliders);
  // HUD and real shots consume the same finite aim solution (including valid
  // targets), not a cover-only ray sampled once every three rendered frames.
  {
    const solution = running && !gameOver
      ? playerAim.resolve(null, null, weapon.current?.range || 120, 'hud') : null;
    const blocked = !!solution?.blocked;
    if (blocked !== aimBlocked) {
      aimBlocked = solution ? solution.blocked : false; document.body.classList.toggle('aim-blocked', blocked);
    }
  }
  // Lights spawned later (explosions, muzzle flashes) must light the viewmodel too.
  if ((lightShareTimer -= elapsed) <= 0) { lightShareTimer = 2; shareLightsWithViewmodel(scene); }
  // v0.9 character LODs: weaker tiers switch earlier; zoomed scopes later.
  {
    const bias = ({ low: 1.5, medium: 1.2, high: 1 })[graphicsTier] * (camera.fov / (weapon.baseFov || camera.fov));
    for (const e of enemyMgr.enemies) if (e.alive && e.group.visible) updateCharacterLod(e.group, camera.position, bias);
  }
  // Explosion shake is a temporary render-only offset; gameplay position is untouched.
  const shake = running && !gameOver && !preferences.reduceMotion ? cameraShake * cameraShake * 0.16 : 0;
  shakeOffset.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  renderEye.copy(camera.position);
  camera.position.add(shakeOffset);
  camera.position.add(tppOffset);
  // v0.6 render-only view offsets: the tracked share of the weapon's aim punch
  // plus landing dip / strafe roll / trauma. Removed again after rendering, so
  // gameplay aim, movement and networking never see them.
  const feelOn = running && !gameOver;
  const punch = feelOn ? weapon.viewPunch : { pitch: 0, yaw: 0 };
  const feel = feelOn ? cameraFeel.out : { pitch: 0, yaw: 0, roll: 0, y: 0 };
  const viewDX = punch.pitch + feel.pitch, viewDY = punch.yaw + feel.yaw, viewDZ = feel.roll, viewDYPos = feel.y;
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
  menuStage?.setActive(menuVisible);
  if (postVisible) postMatch.update(wallElapsed);
  // v1.1.2: the lobby is one character — render it sharp (full device pixels, max 2)
  // instead of the in-match tier/dynamic-resolution ratio that made it look pixelated.
  if (menuVisible !== lastMenuVisible) {
    lastMenuVisible = menuVisible;
    menuSharp = menuVisible;
    applyPixelRatio();
  }
  // v1.5 menu 3: the Play tab is a painted poster (home-bg + hero) that covers
  // the canvas, so the 3D operator only renders on the other tabs — the lobby
  // costs the phone almost nothing while it sits on Play.
  if (menuVisible && menuStage) { renderer.info.reset(); if (postVisible || !menuPoster()) menuStage.render(); }
  else renderWorldAndViewmodel();
  if (devShot.pending) devShot.capture();
  camera.position.sub(renderSafetyOffset);
  camera.position.sub(shakeOffset);
  camera.position.sub(tppOffset);
  camera.rotation.x -= viewDX; camera.rotation.y -= viewDY; camera.rotation.z -= viewDZ; camera.position.y -= viewDYPos;
  if (running && !gameOver) {
    if (dynamicRes.frame(wallElapsed) !== null) applyPixelRatio();
  }
  if (running && !gameOver && preferences.showStats) {
    perfStats.style.display = 'block';
    perfReport.push(wallElapsed);
    const sample = performanceMeter.frame(wallElapsed, renderer.info.render);
    if (sample && performance.now() >= perfHold) {
      const stats = perfReport.summary();
      perfStats.textContent = `${sample.fps} FPS · میانگین ${stats.fps} · بدترین ۱٪ ${stats.low} · ${sample.calls} draws · ${Math.round(sample.triangles / 1000)}k tris · ${graphicsTier} ×${renderer.getPixelRatio().toFixed(2)}`
        + '\n' + 'برای فرستادن گزارش، همین کادر را بزن';
    }
    if (sample && debugFlags.has('perfdebug')) perfStats.textContent += '\n' + perfBreakdown();
  } else perfStats.style.display = 'none';
}
loadingReadiness.complete('runtime');
bootDiagnostics.mark('runtime-ready');
animate();

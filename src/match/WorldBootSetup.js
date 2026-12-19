import { installMeshBvh, buildSceneMeshBvh, buildSceneMeshBvhAsync, disposeSceneMeshBvh } from '../render/MeshBvh.js';
import { createPupilFlashlight } from '../render/PupilFlashlight.js';

/**
 * Renderer, camera/viewmodel dual-layer setup, map world build, decals,
 * props/skyline, and initial HDRI/shader-warmup wiring extracted from src/main.js.
 */
export async function setupRendererAndWorld({
  THREE,
  document,
  window,
  location,
  canvas,
  earlyPrefs,
  preferences,
  isTouchDevice,
  bootStorage,
  bootSession,
  loadingScreen,
  loadingReadiness,
  bootDiagnostics,
  debugFlags,
  loadingMatch,
  showError,
  setFatalBootFailure,
  setLoadingMatchRejected,
  getRunning,
  getGameOver,
  getMenuSharp,
  getAmbience,
  deps,
}) {
  const {
    TIER_PRESETS, resolveTier, gpuInfo, pixelRatioFor, DynamicResolution, FrameLimiter,
    createShaderWarmupController, VIEW_LAYER, VIEWMODEL_FOV, worldVerticalFov,
    addSky, setSkyColors, setSkyTier, applyVersionLabel,
    buildMap, resolveMapId, saveMapId, MAPS, mapPreview, MENU_MAPS, savedMenuMap, SESSION_MAP_KEY,
    advanceBootSentinel, installGrading, applyVignette, GRADES,
    batchStaticMeshes, decalPlan, addDecals, decalAtlas, addMapProps, addSkyline,
    BlobShadows, SelectiveGlow, createHdriController, mountMapPicker, assetUrl,
  } = deps;

  // A promise microtask alone cannot service queued WebView input/Back
  // callbacks. Separate expensive phases without gating startup on a rAF
  // (which may be suspended when the app is backgrounded).
  const yieldBoot = async stage => {
    bootDiagnostics.mark(stage);
    if (window.scheduler?.yield) await window.scheduler.yield();
    else await new Promise(resolve => setTimeout(resolve, 0));
  };
  if (isTouchDevice) await yieldBoot('renderer-start');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouchDevice, powerPreference: 'high-performance' });
  } catch (error) {
    showError('مرورگر از WebGL پشتیبانی نمی‌کند. لطفاً با مرورگر به‌روزتری بازی را باز کن.');
    throw error;
  }
  renderer.setSize(window.innerWidth, window.innerHeight);

  const gpu = gpuInfo(renderer);
  let graphicsTier = resolveTier(earlyPrefs.graphics, { ...gpu, touch: gpu.touch || isTouchDevice });
  document.body.dataset.graphicsTier = graphicsTier;
  const tierPreset = () => TIER_PRESETS[graphicsTier];
  const dynamicRes = new DynamicResolution({ target: earlyPrefs.fpsCap || 60, min: tierPreset().minScale });
  dynamicRes.enabled = earlyPrefs.dynamicResolution;
  const frameLimiter = new FrameLimiter(earlyPrefs.fpsCap);

  function applyPixelRatio() {
    const pr = getMenuSharp()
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
  renderer.shadowMap.autoUpdate = tierPreset().shadows === 'dynamic';
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x83918a);
  scene.fog = new THREE.Fog(0x83918a, 48, 100);

  const camera = new THREE.PerspectiveCamera(
    worldVerticalFov(window.innerWidth / window.innerHeight),
    window.innerWidth / window.innerHeight,
    0.1,
    200,
  );
  camera.rotation.order = 'YXZ';
  const viewCamera = new THREE.PerspectiveCamera(VIEWMODEL_FOV, camera.aspect, 0.01, 10);
  viewCamera.layers.set(VIEW_LAYER);
  camera.add(viewCamera);

  let weaponRef = null;
  const shaderWarmup = createShaderWarmupController({ renderer, scene, camera, viewCamera, getViewRoot: () => weaponRef?.view, bootDiagnostics });
  function shareLightsWithViewmodel(root) {
    root.traverse((o) => { if (o.isLight) o.layers.enable(VIEW_LAYER); });
  }

  const skyDome = addSky(scene);
  applyVersionLabel();

  let mapStorage = null;
  try { mapStorage = window.localStorage; } catch { /* storage blocked */ }
  let sessionStore = null;
  try { sessionStore = sessionStorage; } catch { /* private mode */ }
  const currentMapId = resolveMapId(location.search, mapStorage, sessionStore);
  const menuMapId = MENU_MAPS.some(m => m.id === currentMapId) ? currentMapId : savedMenuMap(mapStorage);

  if (graphicsTier === 'low') await yieldBoot('renderer-ready');
  bootDiagnostics.mark('world-building');
  let world;
  try {
    world = buildMap(currentMapId, scene, {
      assetUrl, renderer, tier: graphicsTier,
      onThunder: (d) => getAmbience()?.triggerThunder?.(d),
      onMoodChange: (m) => getAmbience()?.setWeatherMood?.(m),
    });
  } catch (error) {
    setFatalBootFailure(true);
    setLoadingMatchRejected(true);
    if (loadingScreen) loadingScreen.style.display = 'none';
    showError(`Error: ${error?.message || error}`);
    throw error;
  }
  advanceBootSentinel(bootStorage, 'world-built');
  const worldMaxY = Math.max(16, (world?.colliders?.reduce((m, c) => Math.max(m, Number.isFinite(c?.maxY) ? c.maxY : 0), 0) || 0) + 6);
  if (debugFlags.has('nopatina')) world.patina?.setStrength?.(0);
  else if (debugFlags.has('patinadebug')) world.patina?.setStrength?.(2.4);
  bootDiagnostics.mark('world-built');

  if (world.sky) setSkyColors(skyDome, world.sky);
  setSkyTier(skyDome, graphicsTier);
  const gradeName = world.grading || currentMapId;
  installGrading(gradeName);
  renderer.toneMappingExposure = (GRADES[gradeName] || GRADES.neutral).exposure;
  if (graphicsTier !== 'low') applyVignette(document.getElementById('grade-vignette'), (GRADES[gradeName] || GRADES.neutral).vignette);

  Promise.resolve(world.ready).then(() => {
    renderer.shadowMap.needsUpdate = true;
    loadingReadiness.complete('world');
    bootDiagnostics.mark('world-ready');
    shaderWarmup.invalidate();
    if (!loadingMatch) shaderWarmup.scheduleIdle({ delayMs: 450, isBusy: () => getRunning() || getGameOver() });
  }, (error) => {
    console.warn('World visuals unavailable; using the built fallback scene.', error);
    loadingReadiness.fail('world', error, { fallbackReady: true });
    bootDiagnostics.failure('world-fallback', error, { fallbackReady: true });
  });

  if (!debugFlags.has('nobatch')) batchStaticMeshes(scene);
  if (graphicsTier === 'low') await yieldBoot('static-batched');
  installMeshBvh();
  if (!debugFlags.has('nobvh')) {
    buildSceneMeshBvh(scene);
    Promise.resolve(world.ready).then(() => {
      if (!world.disposed) return buildSceneMeshBvhAsync(scene, { isAborted: () => world.disposed });
    }).catch(() => {});
  }
  world.registerDisposable?.(() => disposeSceneMeshBvh(scene));
  if (graphicsTier === 'low') await yieldBoot('spatial-index-ready');
  const decals = debugFlags.has('nodecals') ? null : (() => {
    const theme = { range: 'desert', harbor: 'harbor', yard: 'yard' }[currentMapId] || 'desert';
    const plan = decalPlan(world.colliders, {
      half: world.bounds, theme, seed: currentMapId.length * 31 + 7,
      keepClear: [world.playerSpawn, ...world.enemySpawns], extras: world.decalExtras || [],
    });
    if (graphicsTier === 'low') plan.grass.length = 0;
    return addDecals(scene, plan, { debug: debugFlags.has('decaldebug') });
  })();
  if (debugFlags.has('decalatlas')) {
    for (const [i, m] of [[0, true], [1, false]]) {
      const c = decalAtlas(m).image;
      c.style.cssText = `position:fixed;z-index:999;top:90px;left:${10 + i * 300}px;width:280px;height:280px;background:#f0f;`;
      document.body.appendChild(c);
    }
  }
  if (world.cameraFar && camera.far < world.cameraFar) { camera.far = world.cameraFar; camera.updateProjectionMatrix(); }
  if (world.atmosphere) {
    scene.background = new THREE.Color(world.atmosphere.background);
    scene.fog = new THREE.Fog(...world.atmosphere.fog);
  }
  world.mood?.attachTargets?.({ scene, sky: skyDome, renderer, baseExposure: renderer.toneMappingExposure });
  if (world.mapProps !== false) {
    addMapProps(scene, world.colliders, assetUrl, {
      visuals: !debugFlags.has('noprops'),
      clutter: tierPreset().clutter !== false,
      after: world.ready,
    });
  }
  const skyline = addSkyline(scene, assetUrl, {
    ...(world.skyline || {}),
    enabled: world.skyline !== false && tierPreset().skyline && !debugFlags.has('noskyline') && !debugFlags.has('noprops'),
  });
  scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) o.shadow.mapSize.set(tierPreset().shadowMap, tierPreset().shadowMap); });
  const blobShadows = new BlobShadows(scene);
  const selectiveGlow = SelectiveGlow
    ? new SelectiveGlow({ width: window.innerWidth, height: window.innerHeight, enabled: graphicsTier === 'high' })
    : null;
  if (selectiveGlow) world.registerDisposable?.(selectiveGlow);
  const flashlight = createPupilFlashlight(scene, {
    enabled: currentMapId === 'metro' || world.mood?.getMood?.() === 'night',
    shadowsOn: graphicsTier === 'high',
    mapRes: graphicsTier === 'high' ? 1024 : 512,
  });
  world.registerDisposable?.(() => flashlight.dispose());
  const applyHighGraphics = createHdriController({ scene, renderer, assetUrl, debugFlags, world, preferences, shaderWarmup });
  window.addEventListener('pagehide', () => world?.dispose?.());
  mountMapPicker({
    document, MAPS, menuMapId,
    opts: { maps: MENU_MAPS, current: menuMapId, preview: mapPreview, saveMapId, mapStorage, sessionStore, SESSION_MAP_KEY, world },
  });

  return {
    renderer, gpu, scene, camera, viewCamera, skyDome, world, worldMaxY,
    decals, skyline, blobShadows, selectiveGlow, flashlight, shaderWarmup, dynamicRes, frameLimiter,
    mapStorage, sessionStore, currentMapId, menuMapId,
    getGraphicsTier: () => graphicsTier,
    setGraphicsTier: (t) => { graphicsTier = t; },
    tierPreset, applyPixelRatio, applyHighGraphics, shareLightsWithViewmodel,
    bindWeapon: (w) => { weaponRef = w; },
  };
}

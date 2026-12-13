/**
 * Settings UI listeners, graphics tier live switching, and daily challenge recovery.
 */
export function createSettingsBinding({
  THREE,
  document,
  renderer,
  scene,
  world,
  skyDome,
  enemyMgr,
  explosionFx,
  selectiveGlow,
  shaderWarmup,
  dynamicRes,
  frameLimiter,
  performanceMeter,
  perfStats,
  soundEffects,
  ambience,
  preferences,
  preferenceStorage,
  saveSettings,
  applyAccessibility,
  applyHighGraphics,
  applyPixelRatio,
  resolveTier,
  gpu,
  isTouchDevice,
  getGraphicsTier,
  setGraphicsTier,
  tierPreset,
  getMenuStage,
  displayPreferences,
  elements,
  dailyJournal,
  bootDailyRecovery,
  daily,
  wallet,
  Wallet,
  crateMenu,
  combatFeed,
  numberFa,
  renderDaily,
  startScreen,
  getRunning,
  pauseGame,
  onAcousticIndoor,
}) {
  const { lookSlider, reduceMotion, showStats, showRadar, graphicsSelect, fpsCapSelect, dynamicResToggle } = elements;

  const botDifficultySelect = document.getElementById('bot-difficulty');
  if (botDifficultySelect) {
    botDifficultySelect.value = preferences.botDifficulty;
    botDifficultySelect.addEventListener('change', () => {
      preferences.botDifficulty = botDifficultySelect.value;
      saveSettings(preferenceStorage, preferences);
      enemyMgr.botDifficulty = preferences.botDifficulty;
    });
  }

  function applyGraphicsTier() {
    const tier = resolveTier(preferences.graphics, { ...gpu, touch: gpu.touch || isTouchDevice });
    setGraphicsTier(tier);
    document.body.dataset.graphicsTier = tier;
    getMenuStage()?.setTier?.(tier);
    shaderWarmup.invalidate();
    enemyMgr.graphicsTier = tier;
    explosionFx.tier = tier;
    selectiveGlow?.setTier?.(tier);
    world.setTier?.(tier);
    skyDome && onAcousticIndoor?.setSkyTier?.(skyDome, tier);
    const p = tierPreset();
    dynamicRes.min = p.minScale;
    dynamicRes.reset();
    applyPixelRatio();
    const wantShadows = p.shadows !== 'off';
    if (renderer.shadowMap.enabled !== wantShadows) {
      renderer.shadowMap.enabled = wantShadows;
      scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    }
    renderer.shadowMap.type = p.shadows === 'dynamic' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = p.shadows === 'dynamic';
    scene.traverse((o) => {
      if (o.isDirectionalLight && o.castShadow && o.shadow.mapSize.x !== p.shadowMap) {
        o.shadow.mapSize.set(p.shadowMap, p.shadowMap);
        o.shadow.map?.dispose();
        o.shadow.map = null;
      }
    });
    renderer.shadowMap.needsUpdate = true;
    preferences.highGraphics = p.hdri;
    applyHighGraphics(p.hdri);
    displayPreferences();
  }

  graphicsSelect?.addEventListener('change', () => {
    preferences.graphics = graphicsSelect.value;
    saveSettings(preferenceStorage, preferences);
    applyGraphicsTier();
  });
  fpsCapSelect?.addEventListener('change', () => {
    preferences.fpsCap = Number(fpsCapSelect.value);
    saveSettings(preferenceStorage, preferences);
    frameLimiter.set(preferences.fpsCap);
    dynamicRes.target = preferences.fpsCap || 60;
    dynamicRes.reset(dynamicRes.scale);
  });
  dynamicResToggle?.addEventListener('change', () => {
    preferences.dynamicResolution = dynamicResToggle.checked;
    saveSettings(preferenceStorage, preferences);
    dynamicRes.enabled = preferences.dynamicResolution;
    dynamicRes.reset();
    applyPixelRatio();
  });
  lookSlider.addEventListener('input', () => {
    preferences.lookSensitivity = Math.max(.5, Math.min(1.8, Number(lookSlider.value) / 100));
    displayPreferences();
    saveSettings(preferenceStorage, preferences);
  });
  reduceMotion.addEventListener('change', () => {
    preferences.reduceMotion = reduceMotion.checked;
    saveSettings(preferenceStorage, preferences);
    applyAccessibility(preferences, document);
    world.stormWeather?.setAccessibility?.(preferences);
  });
  showRadar.addEventListener('change', () => {
    preferences.showRadar = showRadar.checked;
    saveSettings(preferenceStorage, preferences);
    displayPreferences();
  });

  const musicToggle = document.getElementById('music-toggle');
  const announcerToggle = document.getElementById('announcer-toggle');
  if (musicToggle) {
    musicToggle.checked = preferences.music;
    soundEffects.setMusicEnabled(preferences.music);
    musicToggle.addEventListener('change', () => {
      preferences.music = musicToggle.checked;
      saveSettings(preferenceStorage, preferences);
      soundEffects.setMusicEnabled(preferences.music);
      if (preferences.music && !getRunning()) {
        void soundEffects.unlock().then(() => {
          if (!getRunning() && startScreen.style.display !== 'none' && preferences.music) soundEffects.music('menu');
        }).catch(() => {});
      }
    });
  }
  const goreSelect = document.getElementById('gore-level');
  if (goreSelect) {
    goreSelect.value = preferences.gore;
    goreSelect.addEventListener('change', () => {
      preferences.gore = goreSelect.value;
      saveSettings(preferenceStorage, preferences);
    });
  }
  if (announcerToggle) {
    announcerToggle.checked = preferences.announcer;
    announcerToggle.addEventListener('change', () => {
      preferences.announcer = announcerToggle.checked;
      saveSettings(preferenceStorage, preferences);
    });
  }
  showStats.addEventListener('change', () => {
    preferences.showStats = showStats.checked;
    saveSettings(preferenceStorage, preferences);
    performanceMeter.reset();
    perfStats.textContent = '';
    if (!preferences.showStats) perfStats.style.display = 'none';
  });

  const dailyEl = document.getElementById('daily-panel');
  const drawDaily = () => renderDaily(dailyEl, daily, (n) => numberFa.format(n));

  function displayDailyRecovery(result) {
    if (result.ok || result.completed?.length) {
      Object.assign(wallet, new Wallet(preferenceStorage));
      daily.load();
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
  function dailyEvent(ev, amount = 1) {
    const result = dailyJournal.submit(ev, amount, Date.now());
    displayDailyRecovery(result);
    drawDaily();
    if (!result.ok && getRunning()) pauseGame();
  }
  function recoverDailyProgress() {
    const result = dailyJournal.recover();
    displayDailyRecovery(result);
    drawDaily();
    return result.ok;
  }
  document.getElementById('daily-save-retry')?.addEventListener('click', recoverDailyProgress);
  displayDailyRecovery(bootDailyRecovery);
  drawDaily();

  // Zone label + acoustic indoor tracking
  const zoneEl = document.getElementById('zone-label');
  const radarEl = document.getElementById('radar');
  let zoneTimer = 0;
  let zoneName = null;
  document.body.classList.toggle('has-zone', !!world.zoneAt);

  function updateZoneLabel(dt, { camera, currentMapId, resolveAcousticZone }) {
    if (!zoneEl || !world.zoneAt) return;
    zoneTimer -= dt;
    if (zoneTimer > 0) return;
    zoneTimer = .25;
    const ac = resolveAcousticZone({
      mapId: currentMapId,
      zoneName: world.zoneAt(camera.position.x, camera.position.z),
      position: camera.position,
      colliders: world.colliders,
      forcedIndoor: world.indoor ?? null,
    });
    const v = ac.indoor;
    onAcousticIndoor?.onIndoor?.(v, ac);
    ambience.setIndoor(v);
    world.stormWeather?.setIndoor?.(v);
    const name = preferences.showRadar ? world.zoneAt(camera.position.x, camera.position.z) : null;
    if (name !== zoneName) {
      zoneName = name;
      zoneEl.textContent = name || '';
      zoneEl.classList.toggle('on', !!name);
    }
    if (name && radarEl) {
      const r = radarEl.getBoundingClientRect();
      zoneEl.style.left = `${Math.round(r.left + r.width / 2)}px`;
      zoneEl.style.top = `${Math.round(r.bottom + 3)}px`;
    }
  }

  return { applyGraphicsTier, dailyEvent, displayDailyRecovery, recoverDailyProgress, drawDaily, updateZoneLabel };
}

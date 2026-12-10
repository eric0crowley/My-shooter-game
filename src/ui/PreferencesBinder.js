// Visual, aiming & accessibility preferences binder + displayPreferences/applyFov/applyPalette,
// extracted from src/main.js in Milestone 0 (F1) with zero behavior change.

export function createPreferencesController({
  document: doc,
  preferences,
  storage,
  saveSettings,
  PALETTES,
  applyAccessibility,
  bindAccessibilityControls,
  bindMutatorControls,
  numberFa,
  weapon,
  camera,
  worldVerticalFov,
  getRadar,
  syncGyroListener,
  getGraphicsTier,
  applyHudLayout,
  onWeatherChange = null,
  reload = () => location.reload(),
}) {
  const lookSlider = doc.getElementById('look-sensitivity');
  const lookLabel = doc.getElementById('sensitivity-value');
  const reduceMotion = doc.getElementById('reduce-motion');
  const ambienceVolumeSlider = doc.getElementById('ambience-volume');
  const ambienceVolumeLabel = doc.getElementById('ambience-volume-value');
  const showStats = doc.getElementById('show-stats');
  const showRadar = doc.getElementById('show-radar');
  const graphicsSelect = doc.getElementById('graphics-quality');
  const fpsCapSelect = doc.getElementById('fps-cap');
  const dynamicResToggle = doc.getElementById('dynamic-resolution');
  const touchScaleSlider = doc.getElementById('touch-scale');
  const touchScaleLabel = doc.getElementById('touch-scale-value');
  const adsSlider = doc.getElementById('ads-sensitivity');
  const adsLabel = doc.getElementById('ads-sensitivity-value');
  const fovSlider = doc.getElementById('fov-setting');
  const fovLabel = doc.getElementById('fov-value');
  const colorblindSelect = doc.getElementById('colorblind-mode');
  const langSelect = doc.getElementById('lang-select');
  const aimAssistToggle = doc.getElementById('aim-assist');
  const fireModeSelect = doc.getElementById('fire-mode');
  const gyroSelect = doc.getElementById('gyro-mode');
  const gyroSlider = doc.getElementById('gyro-sensitivity');
  const gyroLabel = doc.getElementById('gyro-sensitivity-value');

  function applyFov() {
    weapon.baseFov = worldVerticalFov(camera.aspect, preferences.fov);
    if (!weapon.aimBlend) {
      camera.fov = weapon.baseFov;
      camera.updateProjectionMatrix();
    }
  }

  function applyPalette() {
    const pal = PALETTES[preferences.colorblind] || PALETTES.off;
    const st = doc.documentElement.style;
    st.setProperty('--enemy', pal.enemy);
    st.setProperty('--ally', pal.ally);
    st.setProperty('--kill', pal.kill);
    doc.body.dataset.colorblind = preferences.colorblind;
    applyAccessibility(preferences, doc);
    const radar = getRadar();
    if (radar) {
      radar.enemyColor = pal.enemy;
      radar.allyColor = pal.ally;
    }
  }

  let syncAccessibility = () => {};
  let syncMutators = () => {};

  function displayPreferences() {
    if (adsSlider) { adsSlider.value = String(Math.round(preferences.adsSensitivity * 100)); adsLabel.textContent = `${numberFa.format(preferences.adsSensitivity * 100)}٪`; }
    if (fovSlider) { fovSlider.value = String(preferences.fov); fovLabel.textContent = `${numberFa.format(preferences.fov)}°`; }
    if (colorblindSelect) colorblindSelect.value = preferences.colorblind;
    if (langSelect) langSelect.value = preferences.lang;
    if (aimAssistToggle) aimAssistToggle.checked = preferences.aimAssist;
    if (fireModeSelect) fireModeSelect.value = preferences.fireMode;
    if (gyroSelect) gyroSelect.value = preferences.gyro;
    if (gyroSlider) {
      gyroSlider.value = String(Math.round(preferences.gyroSensitivity * 100));
      gyroLabel.textContent = `${numberFa.format(preferences.gyroSensitivity * 100)}٪`;
      const lbl = gyroSlider.closest('label');
      if (lbl) lbl.style.display = preferences.gyro === 'off' ? 'none' : '';
    }
    lookSlider.value = String(Math.round(preferences.lookSensitivity * 100));
    lookLabel.textContent = `${numberFa.format(preferences.lookSensitivity * 100)}٪`;
    reduceMotion.checked = preferences.reduceMotion;
    if (ambienceVolumeSlider) {
      const vol = Number.isFinite(preferences.ambienceVolume) ? preferences.ambienceVolume : 1;
      ambienceVolumeSlider.value = String(Math.round(vol * 100));
      if (ambienceVolumeLabel) ambienceVolumeLabel.textContent = `${numberFa.format(Math.round(vol * 100))}٪`;
    }
    showStats.checked = preferences.showStats;
    showRadar.checked = preferences.showRadar;
    if (graphicsSelect) graphicsSelect.value = preferences.graphics;
    if (fpsCapSelect) fpsCapSelect.value = String(preferences.fpsCap);
    if (dynamicResToggle) dynamicResToggle.checked = preferences.dynamicResolution;
    if (touchScaleSlider) { touchScaleSlider.value = String(Math.round(preferences.touchScale * 100)); touchScaleLabel.textContent = `${numberFa.format(Math.round(preferences.touchScale * 100))}٪`; }
    const detected = doc.getElementById('graphics-detected');
    if (detected) detected.textContent = '· ' + ({ low: 'کم', medium: 'متوسط', high: 'زیاد' })[getGraphicsTier()];
    doc.body.classList.toggle('radar-off', !preferences.showRadar);
    syncAccessibility();
    syncMutators?.();
  }

  aimAssistToggle?.addEventListener('change', () => { preferences.aimAssist = aimAssistToggle.checked; saveSettings(storage, preferences); });
  fireModeSelect?.addEventListener('change', () => { preferences.fireMode = fireModeSelect.value; saveSettings(storage, preferences); });
  gyroSelect?.addEventListener('change', () => { preferences.gyro = gyroSelect.value; saveSettings(storage, preferences); syncGyroListener(); displayPreferences(); });
  gyroSlider?.addEventListener('input', () => { preferences.gyroSensitivity = Number(gyroSlider.value) / 100; saveSettings(storage, preferences); displayPreferences(); });
  adsSlider?.addEventListener('input', () => { preferences.adsSensitivity = Number(adsSlider.value) / 100; saveSettings(storage, preferences); displayPreferences(); });
  fovSlider?.addEventListener('input', () => { preferences.fov = Number(fovSlider.value); saveSettings(storage, preferences); applyFov(); displayPreferences(); });
  colorblindSelect?.addEventListener('change', () => { preferences.colorblind = colorblindSelect.value; saveSettings(storage, preferences); applyPalette(); });
  langSelect?.addEventListener('change', () => { preferences.lang = langSelect.value; saveSettings(storage, preferences); reload(); });

  syncAccessibility = bindAccessibilityControls({ preferences, storage, saveSettings, doc, numberFa, onChange: () => onWeatherChange?.(preferences) });
  syncMutators = bindMutatorControls({ preferences, storage, saveSettings, doc });

  ambienceVolumeSlider?.addEventListener('input', () => {
    preferences.ambienceVolume = Math.max(0, Math.min(1, Number(ambienceVolumeSlider.value) / 100));
    saveSettings(storage, preferences);
    displayPreferences();
    onWeatherChange?.(preferences);
  });

  function onTouchScaleInput(value) {
    preferences.touchScale = Number(value) / 100;
    saveSettings(storage, preferences);
    displayPreferences();
    applyHudLayout();
  }

  return {
    applyFov,
    applyPalette,
    displayPreferences,
    onTouchScaleInput,
    elements: {
      lookSlider,
      lookLabel,
      reduceMotion,
      showStats,
      showRadar,
      graphicsSelect,
      fpsCapSelect,
      dynamicResToggle,
      touchScaleSlider,
    },
  };
}

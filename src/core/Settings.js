import { normalizeMutators } from '../modes/Mutators.js';

export const SETTINGS_KEY = 'rage-of-fight-controls-v1';
function clampNum(v, min, max, def, step) {
  const n = Number(v);
  if (v === undefined || v === null || v === '' || !Number.isFinite(n)) return def;
  return +(Math.round(Math.max(min, Math.min(max, n)) / step) * step).toFixed(2);
}
/** v1.3 colour-blind palettes: enemy / ally / kill accents (radar, kill feed, nameplates). */
export const PALETTES = {
  off: { enemy: '#ff3b47', ally: '#6fd4ff', kill: '#ff7464' },
  deutan: { enemy: '#ff9d1a', ally: '#3d8bff', kill: '#ffb84d' }, // red-green: orange vs blue
  tritan: { enemy: '#ff2e7e', ally: '#20d6c0', kill: '#ff6aa6' }, // blue-yellow: magenta vs teal
};
export function normalizeSettings(data = {}) {
  const look = Number(data.lookSensitivity);
  return {
    lookSensitivity: Number.isFinite(look) && look > 0 ? Math.max(.5, Math.min(1.8, look)) : 1,
    reduceMotion: data.reduceMotion === true,
    showStats: data.showStats === true,
    showRadar: data.showRadar !== false,
    highGraphics: data.highGraphics === true,
    // v0.9 graphics: 'auto' picks a tier from the GPU (Graphics.js).
    graphics: ['auto', 'low', 'medium', 'high'].includes(data.graphics) ? data.graphics : (data.highGraphics === true ? 'high' : 'auto'),
    fpsCap: [0, 30, 60].includes(Number(data.fpsCap)) ? Number(data.fpsCap) : 60,
    dynamicResolution: data.dynamicResolution !== false,
    cameraMode: data.cameraMode === 'tpp' ? 'tpp' : 'fpp',
    botDifficulty: ['easy', 'normal', 'hard'].includes(data.botDifficulty) ? data.botDifficulty : 'normal',
    music: data.music !== false,
    announcer: data.announcer !== false,
    // v1.1 body hits: full blood, reduced (dark drops, no splats) or off (dust only).
    gore: ['full', 'reduced', 'off'].includes(data.gore) ? data.gore : 'full',
    // v1.3: field of view (16:9 vertical-equivalent degrees), ADS look multiplier,
    // colour-blind palette for enemy/ally markers, interface language.
    fov: clampNum(data.fov, 60, 95, 75, 1),
    adsSensitivity: clampNum(data.adsSensitivity, .4, 1.6, 1, .05),
    colorblind: ['off', 'deutan', 'tritan'].includes(data.colorblind) ? data.colorblind : 'off',
    lang: data.lang === 'en' ? 'en' : 'fa',
    // v1.7 mobile aiming: aim assist (touch only), simple/auto fire, gyroscope.
    aimAssist: data.aimAssist !== false,
    fireMode: data.fireMode === 'auto' ? 'auto' : 'manual',
    gyro: ['off', 'ads', 'always'].includes(data.gyro) ? data.gyro : 'off',
    gyroSensitivity: clampNum(data.gyroSensitivity, .2, 3, 1, .05),
    // v1.9: one slider for the size of every on-screen touch button (0.7 = small, 1.5 = big thumbs)
    touchScale: clampNum(data.touchScale, .7, 1.5, 1, .05),
    // Roadmap 0.5: basic accessibility (HUD text scale + high-contrast markers)
    hudScale: clampNum(data.hudScale, .85, 1.35, 1, .05),
    highContrast: data.highContrast === true,
    // B5/W3: storm/lightning accessibility + ambient weather volume
    reduceFlash: data.reduceFlash === true,
    ambienceVolume: clampNum(data.ambienceVolume, 0, 1, 1, .05),
    // Roadmap 2.4: custom match mutators
    mutators: normalizeMutators(data.mutators),
  };
}
export function loadSettings(storage) {
  try { return normalizeSettings(JSON.parse(storage?.getItem(SETTINGS_KEY) || '{}')); }
  catch { return normalizeSettings(); }
}
export function saveSettings(storage, data) {
  try { storage?.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(data))); return true; }
  catch { return false; }
}

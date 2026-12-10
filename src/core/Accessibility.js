// Roadmap 0.5 — Basic accessibility helpers: HUD text scale, reduce-motion CSS state,
// and high-contrast markers/HUD outlines. Pure DOM/CSS-variable binding.

export const HUD_SCALE_MIN = 0.85;
export const HUD_SCALE_MAX = 1.35;

export function clampHudScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return +(Math.round(Math.max(HUD_SCALE_MIN, Math.min(HUD_SCALE_MAX, n)) / 0.05) * 0.05).toFixed(2);
}

export function applyAccessibility(preferences = {}, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return { hudScale: 1, highContrast: false, reduceMotion: false, reduceFlash: false };
  const hudScale = clampHudScale(preferences.hudScale ?? 1);
  const highContrast = preferences.highContrast === true;
  const reduceMotion = preferences.reduceMotion === true;
  const reduceFlash = preferences.reduceFlash === true;

  doc.documentElement?.style?.setProperty('--hud-scale', String(hudScale));
  if (doc.body?.dataset) {
    doc.body.dataset.highContrast = highContrast ? 'true' : 'false';
    doc.body.dataset.reduceMotion = reduceMotion ? 'true' : 'false';
    doc.body.dataset.reduceFlash = reduceFlash ? 'true' : 'false';
  }
  return { hudScale, highContrast, reduceMotion, reduceFlash };
}

export function bindAccessibilityControls({
  preferences,
  storage,
  saveSettings,
  doc = typeof document !== 'undefined' ? document : null,
  numberFa = { format: (v) => String(v) },
  onChange = null,
} = {}) {
  const slider = doc?.getElementById('hud-scale') || null;
  const label = doc?.getElementById('hud-scale-value') || null;
  const contrastToggle = doc?.getElementById('high-contrast') || null;
  const reduceFlashToggle = doc?.getElementById('reduce-flash') || null;

  const sync = () => {
    const state = applyAccessibility(preferences, doc);
    if (slider) slider.value = String(Math.round(state.hudScale * 100));
    if (label) label.textContent = `${numberFa.format(Math.round(state.hudScale * 100))}٪`;
    if (contrastToggle) contrastToggle.checked = state.highContrast;
    if (reduceFlashToggle) reduceFlashToggle.checked = state.reduceFlash;
    onChange?.(state);
  };

  slider?.addEventListener('input', () => {
    preferences.hudScale = clampHudScale(Number(slider.value) / 100);
    saveSettings?.(storage, preferences);
    sync();
  });

  contrastToggle?.addEventListener('change', () => {
    preferences.highContrast = !!contrastToggle.checked;
    saveSettings?.(storage, preferences);
    sync();
  });

  reduceFlashToggle?.addEventListener('change', () => {
    preferences.reduceFlash = !!reduceFlashToggle.checked;
    saveSettings?.(storage, preferences);
    sync();
  });

  sync();
  return sync;
}

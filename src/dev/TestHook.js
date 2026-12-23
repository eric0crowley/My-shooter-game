// Opt-in read-only test & telemetry hook (`?test=1`).
// Zero overhead and nothing attached to `window` during normal play.

/**
 * Returns true only when the URL search string explicitly enables `?test=1`.
 * @param {string} search
 */
export function isTestHookEnabled(search = '') {
  try {
    return new URLSearchParams(search).get('test') === '1';
  } catch {
    return false;
  }
}

/**
 * Builds a compact, JSON-safe snapshot of the running match and renderer telemetry.
 * @param {() => object} getSnapshot
 */
export function buildGameState(getSnapshot) {
  const s = getSnapshot ? getSnapshot() : {};
  const r = s.renderer?.info;
  return {
    playing: Boolean(s.playing),
    running: Boolean(s.running),
    gameOver: Boolean(s.gameOver),
    map: s.map ?? null,
    mode: s.mode ?? null,
    hp: typeof s.hp === 'number' ? Math.round(s.hp) : null,
    alive: s.alive !== false,
    ammo: typeof s.ammo === 'number' ? s.ammo : null,
    kills: typeof s.kills === 'number' ? s.kills : null,
    streakReady: Boolean(s.streakReady),
    renderer: r ? {
      calls: r.render?.calls ?? 0,
      triangles: r.render?.triangles ?? 0,
      geometries: r.memory?.geometries ?? 0,
      textures: r.memory?.textures ?? 0,
    } : null,
  };
}

/**
 * Installs `window.gameState()` only when `?test=1` is present in `targetWindow.location.search`.
 * @param {object} opts
 * @param {() => object} opts.getSnapshot
 * @param {Window|object} [opts.targetWindow]
 * @returns {boolean} true if installed
 */
export function installTestHook({ getSnapshot, targetWindow = typeof window !== 'undefined' ? window : null } = {}) {
  if (!targetWindow || !isTestHookEnabled(targetWindow.location?.search || '')) return false;
  targetWindow.gameState = () => buildGameState(getSnapshot);
  return true;
}

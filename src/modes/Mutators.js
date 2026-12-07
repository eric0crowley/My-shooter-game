// Roadmap 2.4 — Custom match mutators (Low Gravity, One-Shot, Headshots Only, Infinite Ammo).

export const MUTATOR_DEFAULTS = Object.freeze({
  lowGravity: false,
  oneShot: false,
  headshotOnly: false,
  infiniteAmmo: false,
});

export const MUTATOR_PHYSICS = Object.freeze({
  normalGravity: 22.0,
  lowGravity: 10.5,
  normalJumpSpeed: 8.2,
  lowGravityJumpSpeed: 10.4,
});

export function normalizeMutators(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    lowGravity: src.lowGravity === true,
    oneShot: src.oneShot === true,
    headshotOnly: src.headshotOnly === true,
    infiniteAmmo: src.infiniteAmmo === true,
  };
}

export function applyMatchMutators({ player = null, enemyMgr = null, mutators = null } = {}) {
  const m = normalizeMutators(mutators);
  if (player) {
    player.mutators = m;
    player.gravity = m.lowGravity ? MUTATOR_PHYSICS.lowGravity : MUTATOR_PHYSICS.normalGravity;
    player.jumpSpeed = m.lowGravity ? MUTATOR_PHYSICS.lowGravityJumpSpeed : MUTATOR_PHYSICS.normalJumpSpeed;
  }
  if (enemyMgr) {
    enemyMgr.mutators = m;
  }
  return m;
}

export function stepInfiniteAmmo(weapon = null, grenades = null, mutators = null) {
  if (!mutators?.infiniteAmmo) return false;
  if (weapon?.current) {
    weapon.current.ammo = weapon.current.magSize;
    if (Number.isFinite(weapon.current.reserve)) {
      weapon.current.reserve = Math.max(weapon.current.reserve, weapon.current.magSize * 4);
    }
  }
  if (grenades && Number.isFinite(grenades.count)) {
    grenades.count = Math.max(grenades.count, 4);
  }
  return true;
}

const CONTROL_IDS = Object.freeze([
  ['mut-low-gravity', 'lowGravity'],
  ['mut-one-shot', 'oneShot'],
  ['mut-headshot-only', 'headshotOnly'],
  ['mut-infinite-ammo', 'infiniteAmmo'],
]);

export function bindMutatorControls({ preferences, storage, saveSettings, doc }) {
  if (!doc || !preferences) return () => normalizeMutators(preferences?.mutators);
  const sync = () => {
    const m = normalizeMutators(preferences.mutators);
    preferences.mutators = m;
    for (const [id, key] of CONTROL_IDS) {
      const el = doc.getElementById(id);
      if (el) el.checked = !!m[key];
    }
    return m;
  };
  for (const [id, key] of CONTROL_IDS) {
    const el = doc.getElementById(id);
    el?.addEventListener('change', () => {
      preferences.mutators = normalizeMutators({ ...preferences.mutators, [key]: !!el.checked });
      saveSettings?.(storage, preferences);
    });
  }
  sync();
  return sync;
}

// v1.9.40 — bullet penetration through thin cover (CoD-style).
//
// Pure logic only — no THREE import, no scene access, so it is fully testable
// and cannot drift out of sync with the weapon stats.

const EPS = 1e-6;

/**
 * Materials, keyed by the collider's `material` tag (or mapped from `box.tag`).
 * `penetration` = metres of THIS material one round can cross.
 * `retention`   = fraction of damage that survives crossing it.
 */
export const MATERIALS = Object.freeze({
  glass:      { penetration: 5.0,  retention: 0.92 }, // shatters, barely slows the round
  fence:      { penetration: 3.0,  retention: 0.90 }, // chain-link / thin mesh
  plywood:    { penetration: 1.2,  retention: 0.85 },
  sheetmetal: { penetration: 0.8,  retention: 0.80 }, // a single skin / car body / kiosk
  wood:       { penetration: 0.5,  retention: 0.65 }, // plank / crate / boat
  sandbag:    { penetration: 0.35, retention: 0.55 }, // packed sandbags / sacks / cargo
  brick:      { penetration: 0.15, retention: 0.30 },
  steel:      { penetration: 0.12, retention: 0.15 }, // shipping-container wall / heavy metal
  concrete:   { penetration: 0.08, retention: 0.05 },
  rock:       { penetration: 0,    retention: 0 },    // never
  terrain:    { penetration: 0,    retention: 0 },
});

/** Anything the map did not tag behaves like concrete: assume it stops rounds. */
export const DEFAULT_MATERIAL = 'concrete';

/** Bridge existing map collider `tag` values into penetration materials. */
export const TAG_PENETRATION_MATERIAL = Object.freeze({
  glass: 'glass',
  fence: 'fence',
  shack: 'plywood', shanty: 'plywood', stall: 'plywood', scaffold: 'plywood', rail: 'plywood', plywood: 'plywood',
  kiosk: 'sheetmetal', elec: 'sheetmetal', sign: 'sheetmetal', turnstile: 'sheetmetal',
  booth: 'sheetmetal', vending: 'sheetmetal', bin: 'sheetmetal', mcart: 'sheetmetal',
  dumpster: 'sheetmetal', shed: 'sheetmetal', hangar: 'sheetmetal', roof: 'sheetmetal',
  icebox: 'sheetmetal', car: 'sheetmetal', bus: 'sheetmetal', truck: 'sheetmetal', sheetmetal: 'sheetmetal',
  wood: 'wood', crate: 'wood', cart: 'wood', bench: 'wood', hull: 'wood', cabin: 'wood',
  boat: 'wood', timber: 'wood', pallet: 'wood', palm: 'wood', tree: 'wood', pier: 'wood',
  sandbag: 'sandbag', sacks: 'sandbag', carpets: 'sandbag', cargo: 'sandbag', tires: 'sandbag',
  brick: 'brick', lowwall: 'brick', planter: 'brick', mud: 'brick', hall: 'brick',
  steel: 'steel', container: 'steel', barrel: 'steel', buffer: 'steel', lamp: 'steel',
  rock: 'rock', terrain: 'terrain',
  // G1: names used by the newly tagged fixed cover. These two are also used by
  // existing Qayen/Island tags; both map to the same concrete value the
  // conservative fallback already produced, so their ballistics do not change.
  concrete: 'concrete', jersey: 'concrete',
});

/**
 * Per-weapon penetration BUDGET, expressed in "rifle equivalents".
 */
export const WEAPON_PENETRATION = Object.freeze({
  rifle: 1.0,
  pistol: 0.3,
  shotgun: 0.2,
  sniper: 2.5,
});

export const defaultPenetration = 1.0;

export function penetrationFor(weapon) {
  if (!weapon) return defaultPenetration;
  const byId = WEAPON_PENETRATION[weapon.id];
  if (Number.isFinite(byId)) return byId;
  if (Number.isFinite(weapon.penetration)) return weapon.penetration;
  return defaultPenetration;
}

export function materialOf(box) {
  const mat = box?.material;
  if (typeof mat === 'string') {
    if (MATERIALS[mat]) return MATERIALS[mat];
    const mapped = TAG_PENETRATION_MATERIAL[mat];
    if (mapped && MATERIALS[mapped]) return MATERIALS[mapped];
  }
  const tag = box?.tag;
  if (typeof tag === 'string') {
    const mapped = TAG_PENETRATION_MATERIAL[tag];
    if (mapped && MATERIALS[mapped]) return MATERIALS[mapped];
  }
  return MATERIALS[DEFAULT_MATERIAL];
}

export function thicknessAlong(entryT, exitT, segmentLength) {
  const len = Number.isFinite(segmentLength) ? Math.max(0, segmentLength) : 0;
  if (!Number.isFinite(entryT) || !Number.isFinite(exitT)) return 0;
  return Math.max(0, (exitT - entryT)) * len;
}

export function resolvePenetration({ budget = defaultPenetration, crossings = [], targetDist = Infinity, range = 200 } = {}) {
  let left = Number.isFinite(budget) ? Math.max(0, budget) : 0;
  let mul = 1;
  let crossed = 0;
  let blockedBy = null;
  const limit = Number.isFinite(range) ? range : 200;

  for (const c of crossings) {
    if (!c || !Number.isFinite(c.distance)) continue;
    if (c.distance > limit) break;
    if (c.distance > targetDist) break;

    const mat = c.material && MATERIALS[c.material] ? MATERIALS[c.material] : materialOf(c.box);
    const thick = Math.max(0, Number(c.thickness) || 0);
    const cost = mat.penetration > 0 ? thick / mat.penetration : Infinity;

    if (cost > left + EPS) {
      blockedBy = c;
      return { stopsAt: c.distance, damageMul: 0, crossed, blockedBy, targetReached: false, budgetLeft: left };
    }
    left = Math.max(0, left - cost);
    mul *= mat.retention;
    crossed += 1;
  }

  const targetReached = targetDist <= limit;
  return {
    stopsAt: targetReached ? targetDist : limit,
    damageMul: mul,
    crossed,
    blockedBy: null,
    targetReached,
    budgetLeft: left,
  };
}

export function penetratedDamage(baseDamage, damageMul) {
  const d = Number.isFinite(baseDamage) ? baseDamage : 0;
  const m = Number.isFinite(damageMul) ? Math.max(0, Math.min(1, damageMul)) : 1;
  return d * m;
}

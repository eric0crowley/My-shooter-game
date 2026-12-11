// Roadmap 2.1 — measured TTK balance profiles applied on top of WEAPONS / Gunsmith
// without altering the protected Weapon.js source file.

import { shotsToKill, timeToKill, volleyDamage } from './DamageModel.js';

// Ratios and falloff bands derived against the raw WEAPONS base table:
// - pistol: slightly faster follow-up and flatter long-range floor so backup TTK
//   at 40-50m drops from 1.10s to ~0.76s without overtaking the carbine (0.55s).
// - shotgun: strong close-quarters punch up to 8-10m (1-2 blasts <= 0.72s) while
//   dropping off sharply past 28m so the new slug alt-fire (2.2) owns 20-40m.
export const WEAPON_BALANCE_RULES = Object.freeze({
  rifle: Object.freeze({
    damageScale: 1,
    fireRateScale: 1,
    falloff: Object.freeze([16, 60, 0.6]),
  }),
  pistol: Object.freeze({
    damageScale: 1,
    fireRateScale: 0.19 / 0.22,
    falloff: Object.freeze([12, 48, 0.62]),
  }),
  shotgun: Object.freeze({
    damageScale: 12.5 / 12,
    fireRateScale: 0.72 / 0.75,
    falloff: Object.freeze([8, 28, 0.32]),
  }),
  sniper: Object.freeze({
    damageScale: 1,
    fireRateScale: 1,
    falloff: Object.freeze([55, 95, 0.75]),
  }),
});

/**
 * Apply 2.1 TTK balance overrides to a Weapon instance's active `weapons` array.
 * Idempotent per weapon profile object (`_balanceApplied` marker) so Gunsmith
 * multipliers applied in `setLoadout()` are preserved accurately.
 */
export function applyWeaponBalance(weapon) {
  if (!weapon || !Array.isArray(weapon.weapons)) return weapon;
  for (const w of weapon.weapons) {
    if (!w || w._balanceApplied) continue;
    const rule = WEAPON_BALANCE_RULES[w.id];
    if (!rule) continue;
    if (rule.damageScale !== 1) w.damage = Number(((w.damage || 0) * rule.damageScale).toFixed(4));
    if (rule.fireRateScale !== 1) w.fireRate = Number(((w.fireRate || 0) * rule.fireRateScale).toFixed(4));
    w.falloff = [...rule.falloff];
    w._balanceApplied = true;
  }
  return weapon;
}

/**
 * Compute TTK and shots-to-kill across standard engagement distances (10m, 20m, 40m)
 * for automated balance verification and reporting.
 */
export function measureWeaponTtkTable(weapons, distances = [10, 20, 40], health = 100) {
  const table = {};
  for (const w of weapons || []) {
    if (!w?.id) continue;
    table[w.id] = {};
    for (const d of distances) {
      table[w.id][d] = {
        volley: Number(volleyDamage(w, d).toFixed(2)),
        shots: shotsToKill(w, d, { health }),
        ttk: Number(timeToKill(w, d, { health }).toFixed(3)),
      };
    }
  }
  return table;
}

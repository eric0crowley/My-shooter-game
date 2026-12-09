// v1.9.5 — the sniper band, measured instead of argued about.
// The 1.9.4 audit found the bolt-action needed two body shots (92 damage) while the
// rifle killed in 0.40 s, i.e. the sniper was never worth picking. These tests pin
// the band so a later damage tweak cannot quietly undo it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { distanceScale, shotDamage, volleyDamage, shotsToKill, timeToKill, survivesBodyShot } from '../src/combat/DamageModel.js';
import { WEAPONS } from '../src/player/Weapon.js';

const weapon = id => WEAPONS.find(w => w.id === id);
const sniper = weapon('sniper');
const root = fileURLToPath(new URL('..', import.meta.url));

test('distance falloff: flat up to near, straight down to floor, flat past far', () => {
  const band = [20, 60, .5];
  assert.equal(distanceScale(0, band), 1);
  assert.equal(distanceScale(20, band), 1, 'no damage loss inside the near band');
  assert.equal(distanceScale(60, band), .5);
  assert.equal(distanceScale(600, band), .5, 'never below the floor');
  const mid = distanceScale(40, band);
  assert.ok(mid < 1 && mid > .5, 'halfway is between the two ends');
  // monotonic: never healing with distance
  let prev = Infinity;
  for (let d = 0; d <= 200; d += 2.5) { const k = distanceScale(d, band); assert.ok(k <= prev + 1e-12, `damage rose at ${d} m`); prev = k; }
});

test('distance falloff: malformed input degrades instead of throwing', () => {
  assert.equal(distanceScale(NaN, [20, 60, .5]), 1);
  assert.equal(distanceScale(20, null), distanceScale(20, [12, 57, .5]), 'no band uses the documented default');
  assert.equal(shotDamage(null, 10), 0);
  assert.equal(shotDamage({}, 10, { part: 'head' }), 0);
});

test('sniper v1.9.5: one body shot kills a 100 HP bot inside the band, two past it', () => {
  assert.equal(sniper.damage, 105);
  assert.equal(shotsToKill(sniper, 0), 1);
  assert.equal(shotsToKill(sniper, 55), 1, 'inside the near band');
  assert.equal(shotsToKill(sniper, 75), 1, '~75 m is still a one-shot body');
  assert.equal(shotsToKill(sniper, 90), 2, 'past the band it needs a second round');
  assert.equal(shotsToKill(sniper, 200), 2);
  assert.equal(timeToKill(sniper, 40), 0, 'a one-shot body costs no extra trigger time');
  assert.equal(timeToKill(sniper, 120), sniper.fireRate, 'two shots costs one bolt cycle');
});

test('sniper v1.9.5: the head is a one-shot kill at every range the weapon can reach', () => {
  for (const d of [0, 55, 75, 120, 200, sniper.range]) {
    assert.ok(volleyDamage(sniper, d, { part: 'head' }) >= 100, `head at ${d} m`);
  }
});

test('sniper v1.9.5: the tough perk (+25 HP) survives a body shot but not a head shot', () => {
  assert.equal(survivesBodyShot(sniper, 10, 100), false);
  assert.equal(survivesBodyShot(sniper, 10, 125), true, 'a 125 HP player lives through one body shot');
  assert.ok(shotDamage(sniper, 10, { part: 'head' }) > 125);
  assert.equal(survivesBodyShot(sniper, 10, 250), true, 'two body shots still needed');
});

test('balance band: no weapon is dead weight at fighting range', () => {
  const at10 = WEAPONS.map(w => ({ id: w.id, ttk: timeToKill(w, 10) }));
  for (const { id, ttk } of at10) assert.ok(ttk <= 1.0, `${id} needs ${ttk.toFixed(2)} s to kill at 10 m`);
  // and the sniper is the only one that can end a fight with a single trigger pull anywhere
  for (const w of WEAPONS) {
    if (w.id === 'sniper') continue;
    if (shotsToKill(w, 10) === 1 && (w.pellets || 1) > 1) continue; // the shotgun's cone is all-or-nothing
    assert.ok(shotsToKill(w, 60) >= 2, `${w.id} one-shots a bot at 60 m`);
  }
});

test('balance band: the rifle stays the reliable mid-range pick', () => {
  const rifle = weapon('rifle');
  assert.equal(shotsToKill(rifle, 10), 5);
  assert.ok(timeToKill(rifle, 10) <= .45, 'rifle TTK must stay under half a second');
  assert.ok(timeToKill(rifle, 10) < timeToKill(sniper, 90), 'the rifle wins a fight the sniper misses');
});

test('the shot path actually uses the shared damage model', () => {
  const src = readFileSync(root + 'src/player/Weapon.js', 'utf8');
  assert.match(src, /import \{ shotDamage \} from '\.\.\/combat\/DamageModel\.js';/);
  // v1.9.40: the multiplier is now the product of the weapon's own multiplier and
  // whatever survived bullet penetration, so the pattern pins both factors.
  assert.match(src, /const dmg = shotDamage\(w, hit\.distance, \{ part: .*mul: \(this\.damageMul \|\| 1\) \* \(impact\.damageMul \?\? 1\)/);
  assert.equal(/w\.damage \* \(this\.damageMul/.test(src), false, 'the inline formula is gone, not duplicated');
  // v1.9.40: the same shot path must feed the penetration budget, or the feature is dead code.
  assert.match(src, /penetration: penetrationFor\(w\)/);
  assert.match(src, /import \{ penetrationFor \} from '\.\.\/combat\/Penetration\.js';/);
});

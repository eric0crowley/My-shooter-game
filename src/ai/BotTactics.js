// v1.8 bot tactics — the pieces that make a squad feel like a squad instead of a firing line.
//
// Three behaviours, all of them decided by pure functions so they can be tested without a scene:
//   1. LANES   - the squad splits across the map instead of all taking the same road.
//   2. COVER   - a bot that is losing a firefight backs into real cover and peeks from it.
//   3. HEARING - gunfire and explosions are heard from where they happened, up to a radius that
//                depends on the sound (a suppressed shot is quiet, an explosion is not).
// Plus three personalities so not every bot reacts the same way.
//
// Nothing here touches three.js or the HUD: callers pass plain numbers and collider boxes
// ({ minX, maxX, minZ, maxZ, minY?, maxY? }) exactly as the world already stores them.
import { segmentBoxEntry } from '../core/collision.js';

// Chest height for cover sight tests: bots duck, so waist-high cover does count. Testing at 1.5 m
// would reject every waist-high wall, which is most of the cover in our maps.
export const EYE = 1.15;

// ---------------------------------------------------------------- lanes
/** Lane multiplier per slot, deterministic and spread out: -1 (left), +1 (right), 0 (mid)... */
export function laneFor(slot = 0) {
  const order = [0, -1, 1, -0.5, 0.5];
  return order[Math.abs(slot) % order.length];
}

/**
 * Push a goal sideways along the lane so two bots heading for the same point take different roads.
 * `axis` is the direction the squad is advancing in (default: north/-Z); the lane runs across it.
 */
export function laneGoal(goal, lane = 0, spread = 5, axis = { x: 0, z: -1 }) {
  // advancing toward -Z splits the squad along X: lane -1 goes left (-X), +1 goes right.
  const len = Math.hypot(axis.x, axis.z) || 1;
  const px = -axis.z / len, pz = axis.x / len;   // perpendicular to the advance (right-hand side)
  return { ...goal, x: goal.x + px * lane * spread, z: goal.z + pz * lane * spread, lane };
}

// ---------------------------------------------------------------- hearing
/** How far a sound carries, in metres. Suppressed shots are deliberately short. */
export const HEARING = Object.freeze({
  shot: 38,
  suppressed: 11,
  explosion: 52,
  step: 7,
  sprint: 11,
  land: 6,
});

export function hearingRadius(type = 'shot', { suppressed = false } = {}) {
  if (suppressed) return Math.min(HEARING[type] ?? HEARING.shot, HEARING.suppressed);
  return HEARING[type] ?? HEARING.shot;
}

/** Does `listener` ({x,z}) hear `event` ({x,z,type,suppressed})? */
export function hears(listener, event) {
  if (!listener || !event) return false;
  if (![listener.x, listener.z, event.x, event.z].every(Number.isFinite)) return false;
  const r = hearingRadius(event.type, event);
  const dy = Number.isFinite(event.y) && Number.isFinite(listener.y) ? event.y - listener.y : 0;
  return Math.hypot(event.x - listener.x, dy, event.z - listener.z) <= r;
}

// ---------------------------------------------------------------- personalities
export const PERSONAS = Object.freeze({
  aggressive: { id: 'aggressive', retreatBelow: 0.15, coverHold: 1.5, hearScale: 1.15, strafe: 1.2 },
  cautious: { id: 'cautious', retreatBelow: 0.5, coverHold: 3.5, hearScale: 1.0, strafe: 0.8 },
  sniper: { id: 'sniper', retreatBelow: 0.3, coverHold: 2.5, hearScale: 0.9, strafe: 0.5 },
});

const ROTATION = ['cautious', 'aggressive', 'sniper'];

/** Personality per slot, deterministic (so a squad always mixes). */
export function personaFor(slot = 0) {
  return PERSONAS[ROTATION[Math.abs(slot) % ROTATION.length]];
}

// ---------------------------------------------------------------- cover
const cand = { x: 0, z: 0 };

/**
 * The nearest spot that is actually hidden from `threat`.
 *
 * For every collider we build the candidate behind its far face (relative to the threat), then we
 * verify it: the eye-height segment from the threat to the candidate must hit that collider. Cover
 * that does not block the line of sight is not cover, so it is thrown away instead of sampled.
 *
 * Returns { x, z, box, distance } or null.
 */
export function pickCover({ from, threat, colliders = [], maxDist = 16, margin = 0.9, eye = EYE } = {}) {
  if (!from || !threat || !colliders.length) return null;
  let best = null;
  for (const box of colliders) {
    if (!box || ![box.minX, box.maxX, box.minZ, box.maxZ].every(Number.isFinite)) continue;
    const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
    const dx = cx - threat.x, dz = cz - threat.z;
    const halfX = (box.maxX - box.minX) / 2, halfZ = (box.maxZ - box.minZ) / 2;
    if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) continue;
    // step out of the far face along the dominant axis
    if (Math.abs(dx) >= Math.abs(dz)) {
      cand.x = cx + Math.sign(dx) * (halfX + margin);
      cand.z = cz;
    } else {
      cand.x = cx;
      cand.z = cz + Math.sign(dz) * (halfZ + margin);
    }
    if (![cand.x, cand.z].every(Number.isFinite)) continue;
    const distance = Math.hypot(cand.x - from.x, cand.z - from.z);
    if (distance > maxDist) continue;
    if (best && distance >= best.distance) continue;
    // verification: this box has to sit between the threat's eye and the spot
    const hit = segmentBoxEntry(
      { x: threat.x, y: (threat.y ?? 0) + eye, z: threat.z },
      { x: cand.x, y: (from.y ?? 0) + eye, z: cand.z },
      box,
    );
    if (!hit) continue;
    best = { x: cand.x, z: cand.z, box, distance };
  }
  return best;
}

/** Should this bot break off the fight and take cover? */
export function shouldRetreat(health, maxHealth, persona = PERSONAS.cautious, { sinceDamaged = Infinity, distance = 0 } = {}) {
  const frac = maxHealth > 0 ? health / maxHealth : 0;
  if (!(frac > 0)) return false;                 // dead bots do not retreat
  if (sinceDamaged > 4) return false;            // not recently shot: hold the position
  if (distance < 4) return false;                // point blank: run and you just lose the gunfight
  return frac <= persona.retreatBelow;
}

/**
 * Lateral peek spot next to a cover box so a bot in cover can step out to
 * fire a short burst and retract behind cover again.
 */
export function coverPeekPoint(cover, threat, side = 1, offset = 0.95) {
  if (!cover || !threat) return null;
  const dx = threat.x - cover.x;
  const dz = threat.z - cover.z;
  const len = Math.hypot(dx, dz) || 1;
  const tx = -dz / len;
  const tz = dx / len;
  const s = side >= 0 ? 1 : -1;
  return { x: cover.x + tx * s * offset, z: cover.z + tz * s * offset };
}

// A sentry can face a remembered point, not track a hidden actor through walls.
export function watchClue(bot, now = 0) {
  const seen = bot.lastKnownPlayer, heard = bot.heard;
  if (seen && now >= seen.at && now - seen.at < 8) return { x: seen.x, z: seen.z };
  if (heard && now >= heard.at && now - heard.at < 5) return { x: heard.x, z: heard.z };
  return null;
}

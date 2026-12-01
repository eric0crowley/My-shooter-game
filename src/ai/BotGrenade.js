// v1.8.15 — bots that cook you out of a hiding place.
//
// The bot tactics so far only reacted to what a bot could *see* (cover, lanes, hearing). That left one
// hole a human player finds immediately: sit behind the same rock, pop up, shoot, hide again, and no bot
// ever does anything about it. Now a bot that has lost sight of you but knows where you went will lob a
// grenade over the cover.
//
// Fairness rules, all of them deliberate:
//   * the bot must have seen you recently (no psychic knowledge),
//   * it must have been blind to you for a couple of seconds (you are actually hiding),
//   * you must be in a mid-range band (someone on top of you throws nothing — that would be suicide),
//   * one grenade per life, then a long cooldown,
//   * a visible wind-up before the throw, so the grenade is a warning and not a trap.
//
// Everything here is pure: no three.js, no audio, no timers of its own.
import { segmentBoxEntry } from '../core/collision.js';

export const BOT_GRENADE = Object.freeze({
  minRange: 7,        // m — closer than this the blast would catch the thrower too
  maxRange: 23,       // m — further than this is a wasted grenade
  blindTime: 2.0,     // s of not seeing you before it decides you are camping
  memoryTime: 5.0,    // s the last known position stays believable
  windup: 1.35,       // s of visible/audible telegraph before the throw
  fuse: 1.9,          // s after the throw
  cooldown: 12,       // s before the same bot may think about another one
  perLife: 1,
  aimBehind: 1.6,     // m past you, away from the bot: lands behind your cover, not on it
  gravity: 18,        // must match GRENADE.gravity in combat/Explosives.js
  maxSpeed: 24,       // m/s — sanity clamp on the solved throw velocity
  // these two mirror the grenade's own bouncing physics (combat/Explosives.js GRENADE)
  restitution: 0.38,
  friction: 0.62,
  allyClearance: 5.5, // m — do not drop one on a teammate's head
});

/**
 * Track how long a point has been "the same place". Used for the hiding spot: if the bot keeps
 * remembering the same position while it cannot see you, you are camping there.
 * Mutates and returns the track so the caller does not have to store two fields.
 */
export function updateCamp(track, point, dt, { campRadius = 1.6 } = {}) {
  const t = track || { x: 0, z: 0, time: 0 };
  if (!point) return t;
  const moved = Math.hypot(point.x - t.x, point.z - t.z);
  if (moved > campRadius) {
    t.x = point.x; t.z = point.z; t.time = 0;
    return t;
  }
  t.time += Math.max(0, Number.isFinite(dt) ? dt : 0);
  return t;
}

/** Is the remembered position worth a grenade right now? Pure gate, easy to test. */
export function shouldThrow({
  distance = Infinity,
  blindFor = 0,
  visible = true,
  used = 0,
  winding = false,
  cooldown = 0,
  allyNear = false,
  alive = true,
  config = BOT_GRENADE,
} = {}) {
  if (!alive) return false;
  if (winding) return false;
  if (used >= config.perLife) return false;
  if (cooldown > 0) return false;
  if (allyNear) return false;
  if (visible) return false;                       // you can be shot: no need for a grenade
  if (!(distance >= config.minRange)) return false;
  if (!(distance <= config.maxRange)) return false;
  return blindFor >= config.blindTime;
}

/**
 * How far a thrown grenade keeps travelling after it first touches the ground.
 *
 * A real grenade bounces: each bounce shortens the hop (restitution) and scrubs off forward speed
 * (ground friction), so the total slip is a geometric series. Ignoring it made every bot grenade land
 * about four metres too long — measured, not guessed (see the grenade-system test).
 */
export function settleDistance(horizontalSpeed, impactSpeed, {
  restitution = BOT_GRENADE.restitution,
  friction = BOT_GRENADE.friction,
  gravity = BOT_GRENADE.gravity,
} = {}) {
  const vh = Math.max(0, horizontalSpeed || 0);
  const vy = Math.max(0, impactSpeed || 0);
  if (!(gravity > 0) || !(vh > 0) || !(vy > 0)) return 0;
  const r = Math.min(1, Math.max(0, restitution * friction));
  if (r >= 0.98) return Infinity;
  // Σ 2·(vy·eᵏ)/g · (vh·fᵏ)
  return (2 * vh * vy / gravity) * (r / (1 - r));
}

function solveArc(from, aim, { gravity, floor }) {
  const dx = aim.x - from.x, dz = aim.z - from.z;
  const horizontal = Math.hypot(dx, dz);
  const dy = floor - (from.y ?? 1.35);
  const flight = Math.min(1.35, Math.max(0.62, 0.45 + horizontal * 0.055));
  const vx = dx / flight;
  const vz = dz / flight;
  const vy = (dy + 0.5 * gravity * flight * flight) / flight;
  return { vx, vy, vz, flight, horizontal };
}

/**
 * Solve the lob. Given where the bot stands and where it wants the grenade to come to rest, return the
 * launch velocity, the first-touchdown point and the flight time. A shorter, flatter throw for close
 * targets and a high arc for far ones keeps the grenade coming down *over* the cover.
 */
export function planLob(from, to, {
  gravity = BOT_GRENADE.gravity,
  aimBehind = BOT_GRENADE.aimBehind,
  maxSpeed = BOT_GRENADE.maxSpeed,
  fuse = BOT_GRENADE.fuse,
} = {}) {
  if (!from || !to) return null;
  const dx0 = to.x - from.x, dz0 = to.z - from.z;
  const flat = Math.hypot(dx0, dz0);
  const ux = flat > 1e-4 ? dx0 / flat : 0;
  const uz = flat > 1e-4 ? dz0 / flat : 1;
  // Where the grenade should come to rest: just past the player, on the far side from the bot.
  const rest = { x: to.x + ux * aimBehind, z: to.z + uz * aimBehind };
  const floor = 0.09;

  // Throw short by the expected roll-out, then re-solve: the shorter throw bounces less, so three
  // passes are enough to converge inside a few centimetres.
  let aim = { x: rest.x, z: rest.z };
  let arc = solveArc(from, aim, { gravity, floor });
  let slip = 0;
  for (let i = 0; i < 4; i++) {
    const vh = Math.hypot(arc.vx, arc.vz);
    const drop = Math.max(0, (from.y ?? 1.35) - floor);
    const impact = Math.sqrt(Math.max(0, arc.vy * arc.vy + 2 * gravity * drop));
    slip = settleDistance(vh, impact, { gravity });
    if (!Number.isFinite(slip) || slip < 0.05) break;
    aim = { x: rest.x - ux * slip, z: rest.z - uz * slip };
    arc = solveArc(from, aim, { gravity, floor });
  }

  let { vx, vy, vz } = arc;
  const speed = Math.hypot(vx, vy, vz);
  if (speed > maxSpeed) {
    const k = maxSpeed / speed;
    vx *= k; vy *= k; vz *= k;
  }
  return {
    from: { x: from.x, y: from.y ?? 1.35, z: from.z },
    landing: rest,                       // where it comes to rest (this is what the blast is judged on)
    impact: aim,                         // where it first touches down
    vel: { x: vx, y: vy, z: vz },
    gravity,
    flight: arc.flight,
    rollOut: slip,
    fuse,
    // the fuse keeps running while the grenade is in the air, so the player's dodge window is
    // windup + fuse ≈ 3.3 s from the sound of the pin to the bang
    dodge: BOT_GRENADE.windup + fuse,
  };
}

/** Would the blast of a grenade landing here catch one of `allies` ({x,z} points)? */
export function allyInBlast(landing, allies = [], radius = BOT_GRENADE.allyClearance) {
  if (!landing || !Array.isArray(allies)) return false;
  for (const a of allies) {
    if (!a) continue;
    const x = a.x ?? a.position?.x;
    const z = a.z ?? a.position?.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (Math.hypot(x - landing.x, z - landing.z) <= radius) return true;
  }
  return false;
}

/** Can the bot see the remembered spot? (Cover test at chest height, same convention as BotTactics.) */
export function canSeePoint(from, point, colliders = [], eye = 1.35) {
  if (!from || !point) return false;
  const a = { x: from.x, y: (from.y ?? 0) + eye, z: from.z };
  const b = { x: point.x, y: (point.y ?? 0) + 1.15, z: point.z };
  for (const box of colliders || []) {
    if (!box) continue;
    if (Number.isFinite(box.maxY) && box.maxY < 0.9) continue;  // a kerb is not cover
    if (segmentBoxEntry(a, b, box)) return false;
  }
  return true;
}

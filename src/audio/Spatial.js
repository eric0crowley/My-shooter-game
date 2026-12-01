// Small, pure spatial-audio helpers. Everything here is testable without an AudioContext: the game
// feeds the numbers into a StereoPanner / lowpass filter itself.
//
// Why not three.js PositionalAudio? The engine already plays every sound as a decoded buffer through
// hand-built nodes (and falls back to synth when a sample is missing), and the listener is the camera,
// not an audio object. These three functions are the whole model and can be unit-tested.
import { segmentBoxEntry } from '../core/collision.js';

/** Height of the listener's "ears" above the feet, used for occlusion tests (metres). */
export const EAR = 1.6;

/**
 * Equal-ish power stereo pan from the listener's yaw toward a world position.
 * +1 is hard right, -1 hard left, 0 is straight ahead or behind.
 * `spread` halves the panic at very close range so a sound at your feet is not glued to one ear.
 */
export function panFor(position, listener, yaw = 0, { maxPan = 1, spread = 1 } = {}) {
  if (!position || !listener) return 0;
  const dx = position.x - listener.x, dz = position.z - listener.z;
  const distance = Math.hypot(dx, dz);
  if (!(distance > 1e-4)) return 0;
  // camera looks down -Z when yaw = 0: right = (cos yaw, -sin yaw)
  const right = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
  const lateral = right / (distance + (1 - spread) * spread);
  return Math.max(-maxPan, Math.min(maxPan, lateral));
}

/**
 * Distance attenuation. Full volume inside `near`, silent past `range`, and a gentle inverse-ish
 * curve between so a rifle 30 m away is still audible but clearly far.
 */
export function attenuate(position, listener, { near = 6, range = 45, floor = 0 } = {}) {
  if (!position || !listener) return 1;
  const d = Math.hypot(position.x - listener.x, position.z - listener.z);
  if (d <= near) return 1;
  if (d >= range) return floor;
  const t = (d - near) / (range - near);
  return Math.max(floor, (1 - t) * (1 - t));
}

/**
 * Is the straight line between two ears blocked by world geometry? Boxes below `lowest` are ignored
 * (you can hear over a sandbag), which is why the default is knee height rather than zero.
 */
export function occludedBy(position, listener, colliders = [], { ear = EAR, lowest = 0.9 } = {}) {
  if (!position || !listener || !Array.isArray(colliders) || !colliders.length) return false;
  const from = { x: listener.x, y: (listener.y ?? 0) + ear, z: listener.z };
  const to = { x: position.x, y: (position.y ?? 0) + ear, z: position.z };
  for (const box of colliders) {
    if (!box) continue;
    const top = Number.isFinite(box.maxY) ? box.maxY : Infinity;
    if (top < lowest) continue;                       // a kerb is not a wall
    if (Number.isFinite(box.minY) && box.minY > ear + 0.4) continue; // a roof beam above the ears
    if (segmentBoxEntry(from, to, box)) return true;
  }
  return false;
}

/** One call that gives a caller everything: where to pan, how loud, and whether to muffle. */
export function spatialize(position, listener, yaw = 0, { range = 45, near = 6, colliders = null, muffle = 0.5 } = {}) {
  const base = attenuate(position, listener, { range, near });
  const blocked = occludedBy(position, listener, colliders || []);
  return {
    pan: panFor(position, listener, yaw),
    gain: blocked ? base * muffle : base,
    occluded: blocked,
    silent: base <= 0.001,
  };
}

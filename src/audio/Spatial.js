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
  const lateral = right / (Math.max(distance, spread));
  return Math.max(-maxPan, Math.min(maxPan, lateral));
}

/**
 * Distance attenuation. Full volume inside `near`, silent past `range`, and a gentle inverse-ish
 * curve between so a rifle 30 m away is still audible but clearly far.
 */
export function attenuate(position, listener, { near = 6, range = 45, floor = 0 } = {}) {
  if (!position || !listener) return 1;
  const d = Math.hypot(position.x - listener.x, (position.y ?? 0) - (listener.y ?? 0), position.z - listener.z);
  if (d <= near) return 1;
  if (d >= range) return floor;
  const t = (d - near) / (range - near);
  return Math.max(floor, (1 - t) * (1 - t));
}

/**
 * Is the straight line between two ears blocked by world geometry? Boxes below `lowest` are ignored
 * (you can hear over a sandbag), which is why the default is knee height rather than zero.
 */
export function occludedBy(position, listener, colliders = [], { ear = EAR, listenerLift = ear, lowest = 0.9 } = {}) {
  if (!position || !listener || !Array.isArray(colliders) || !colliders.length) return false;
  const from = { x: listener.x, y: (listener.y ?? 0) + listenerLift, z: listener.z };
  const to = { x: position.x, y: (position.y ?? 0) + ear, z: position.z };
  const lower = Math.min(from.y, to.y), upper = Math.max(from.y, to.y);
  for (const box of colliders) {
    if (!box) continue;
    const top = Number.isFinite(box.maxY) ? box.maxY : Infinity;
    // Reject only outside this ear-to-source segment, not above a world-space
    // ceiling. Upper floors can contain both walls and intervening slabs.
    if (top < lower || top < Math.min(listener.y ?? 0, position.y ?? 0) + lowest || box.minY > upper) continue;
    if (segmentBoxEntry(from, to, box)) return true;
  }
  return false;
}

/**
 * Vertical / elevation audio cue: sounds above the listener gain brighter upper harmonics
 * and slight pitch lift; sounds below lose top-end air and sit slightly warmer/lower.
 */
export function elevationCue(position, listener, { threshold = 1.6 } = {}) {
  if (!position || !listener) {
    return { dy: 0, band: 'level', pitchMul: 1, brightHz: 18000 };
  }
  const dy = (position.y ?? 0) - (listener.y ?? 0);
  if (dy >= threshold) {
    const k = Math.min(1, (dy - threshold) / 6);
    return {
      dy,
      band: 'above',
      pitchMul: 1 + 0.1 * k,
      brightHz: 18000,
    };
  }
  if (dy <= -threshold) {
    const k = Math.min(1, (-dy - threshold) / 6);
    return {
      dy,
      band: 'below',
      pitchMul: 1 - 0.1 * k,
      brightHz: Math.round(4200 - 2100 * k),
    };
  }
  return { dy, band: 'level', pitchMul: 1, brightHz: 18000 };
}

/** One call that gives a caller everything: where to pan, how loud, elevation cue, and whether to muffle. */
export function spatialize(position, listener, yaw = 0, { range = 45, near = 6, colliders = null, muffle = 0.5, listenerLift = EAR } = {}) {
  const base = attenuate(position, listener, { range, near });
  const blocked = occludedBy(position, listener, colliders || [], {listenerLift});
  const elevation = elevationCue(position, listener);
  return {
    pan: panFor(position, listener, yaw),
    gain: blocked ? base * muffle : base,
    occluded: blocked,
    elevation,
    silent: base <= 0.001,
  };
}

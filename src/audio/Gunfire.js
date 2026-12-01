// v1.8.17 — how a gunshot carries.
//
// Before this, enemy fire switched between two samples at a hard 20 m line: inside that it was a rifle
// shot, outside it was "a distant gunshot", and nothing in between. Real gunfire blends, and the room
// it happens in decides what comes back at you: outdoors you hear a long quiet tail, in the metro you
// hear a short hard slapback off the tiles.
//
// This module is pure numbers: weights for the near/far layers and up to three echoes with a delay and
// a gain each. The engine plays the layers; nothing here touches Web Audio, so it can be tested.

const clamp01 = (v) => (!Number.isFinite(v) ? 0 : v < 0 ? 0 : v > 1 ? 1 : v);

/** Smooth 0→1 ramp between `edge0` and `edge1`. */
export function smoothstep(edge0, edge1, x) {
  if (!(edge1 > edge0)) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** How much of the dry "crack" (near) and the dull "report" (far) a shot at `distance` should get. */
export function gunfireLayers(distance) {
  const d = Math.max(0, Number.isFinite(distance) ? distance : 0);
  return {
    near: 1 - smoothstep(10, 34, d),
    far: smoothstep(14, 40, d),
  };
}

/**
 * Echoes for one shot.
 * @param {number} distance metres from the listener
 * @param {number} indoor 0 = open field, 1 = tiled corridor
 * @returns {{delay: number, gain: number, rate: number, kind: 'slap'|'tail'}[]}
 */
export function echoesFor(distance, indoor = 0) {
  const d = Math.max(0, Number.isFinite(distance) ? distance : 0);
  const ind = clamp01(indoor);
  const { near, far } = gunfireLayers(d);
  const out = [];
  // Sound takes ~3 ms per metre out and the same back: the first reflection arrives after 2d/343.
  const roundTrip = Math.min(0.26, 0.02 + (2 * d) / 343);

  if (far > 0.02) {
    out.push({ kind: 'tail', delay: roundTrip, gain: 0.24 * far * (1 - 0.3 * ind), rate: 0.94 });
    if (ind > 0.25) {
      // tiled/roofed spaces: a second, harder bounce off the walls right after the first
      out.push({ kind: 'slap', delay: roundTrip + 0.045 + 0.03 * (1 - ind), gain: 0.3 * far * ind, rate: 1.02 });
    } else if (far > 0.55) {
      // open ground: a long, quiet answer from the far side of the map
      out.push({ kind: 'tail', delay: Math.min(0.6, roundTrip * 2.3), gain: 0.12 * far, rate: 0.86 });
    }
  }
  // Indoors even a close shot comes back off the wall in front of you.
  if (ind > 0.35 && near > 0.05) {
    out.push({ kind: 'slap', delay: 0.038 + 0.02 * (1 - ind), gain: 0.14 * ind * near, rate: 1.04 });
  }
  return out.slice(0, 3);
}

/**
 * Everything the engine needs for one enemy shot.
 * @returns {{near: number, far: number, echoes: {delay:number,gain:number,rate:number,kind:string}[], indoor: number}}
 */
export function gunfireMix(distance, indoor = 0) {
  const ind = clamp01(indoor);
  return { ...gunfireLayers(distance), echoes: echoesFor(distance, ind), indoor: ind };
}

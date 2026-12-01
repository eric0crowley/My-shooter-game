// v1.8.16 — bots slide.
//
// The last item on the v1.8 list. A bot that gets shot while it is out in the open should not keep
// walking upright in a straight line: it drops into a short slide, covers ground quickly and gets to
// cover. The move is deliberately short and on a long cooldown so it reads as a dodge, not as a
// permanent speed boost.
//
// Pure numbers only: the director runs the timer and Enemy.moveToward asks slideSpeedCurve() how much
// faster this frame should be. The (minimal) body pose lives in EnemyManager with the rest of the
// procedural bot animation.

export const BOT_SLIDE = Object.freeze({
  duration: 0.62,        // s from the start of the slide to standing up again
  speedMul: 1.7,         // peak speed multiplier at the start of the slide
  cooldown: 6.5,         // s before the same bot may slide again
  minSpeed: 2.0,         // m/s — a bot standing still does not slide
  sinceDamage: 0.45,     // s after being hit during which the slide may start
  minThreat: 5,          // m — no point sliding away from someone who is on top of you
  maxThreat: 28,         // m — and no point sliding away from someone far away
  lean: 0.26,            // rad — how far the visual tips forward
  drop: 0.30,            // m — how far the visual drops towards the floor
});

/** How much faster the bot moves at normalised slide time k (0 = start, 1 = standing up). */
export function slideSpeedCurve(k, config = BOT_SLIDE) {
  // tolerate being handed straight to Array.map (the index would arrive as `config`)
  const cfg = config && typeof config === 'object' ? config : BOT_SLIDE;
  const t = Math.min(1, Math.max(0, Number.isFinite(k) ? k : 0));
  // most of the push comes at the beginning, then it bleeds off — a slide, not a sprint
  return 1 + (cfg.speedMul - 1) * Math.pow(1 - t, 1.6);
}

/** Should this bot start a slide right now? All conditions have to hold. */
export function shouldSlide({
  alive = true,
  sliding = false,
  cooldown = 0,
  speed = 0,
  sinceDamage = Infinity,
  threatDistance = Infinity,
  config = BOT_SLIDE,
} = {}) {
  if (!alive || sliding) return false;
  if (cooldown > 0) return false;
  if (!(speed >= config.minSpeed)) return false;
  if (!(sinceDamage <= config.sinceDamage)) return false;
  if (!(threatDistance >= config.minThreat)) return false;
  return threatDistance <= config.maxThreat;
}

/**
 * Advance a slide. Returns the pose the bot should be drawn with this frame:
 * { sliding, k, lean, drop, speedMul }. Ends the slide (and starts the cooldown) by itself.
 * `state` is the bot's own { t, dur, cooldown } record, mutated in place so nothing allocates.
 */
export function stepSlide(state, dt, config = BOT_SLIDE) {
  const s = state || { t: 0, dur: config.duration, cooldown: 0, active: false };
  s.cooldown = Math.max(0, (s.cooldown || 0) - dt);
  if (!s.active) return { sliding: false, k: 0, lean: 0, drop: 0, speedMul: 1, state: s };
  s.t += Math.max(0, Number.isFinite(dt) ? dt : 0);
  const k = Math.min(1, s.t / s.dur);
  if (k >= 1) {
    s.active = false;
    s.t = 0;
    s.cooldown = config.cooldown;
    return { sliding: false, k: 0, lean: 0, drop: 0, speedMul: 1, state: s };
  }
  // ease the body down in the first quarter and back up in the last quarter
  const ease = Math.sin(Math.PI * Math.min(1, k * 1.06));
  return {
    sliding: true,
    k,
    lean: config.lean * ease,
    drop: config.drop * ease,
    speedMul: slideSpeedCurve(k, config),
    state: s,
  };
}

/** Begin a slide on `state` (idempotent: a bot already sliding is left alone). */
export function beginSlide(state, config = BOT_SLIDE) {
  const s = state || { t: 0, dur: config.duration, cooldown: 0, active: false };
  if (s.active) return s;
  s.active = true;
  s.t = 0;
  s.dur = config.duration;
  return s;
}

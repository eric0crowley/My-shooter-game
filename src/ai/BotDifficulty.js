// Bot gunfight difficulty. Idea and structure adapted from
// counter-strike-in-browser (MIT, src/ai/Difficulty.js): bots need a reaction
// time after first seeing you, flinch when shot, and are less accurate at range,
// against a moving target, and in the first moments after contact.
// v1.9.2 balance: a bot hit used to be 8 damage at every difficulty, which made one bot need about
// 38 seconds to kill a standing player (the player kills a bot in 0.4 s). Damage now scales with the
// difficulty and the base is 12, so the three settings finally feel different. The numbers are
// deliberately still forgiving — `docs/AUDIT-FA.md` §4 has the maths and the next knob.
export const BOT_DIFFICULTY = Object.freeze({
  easy: Object.freeze({ label: 'آسان', hit: .26, reaction: [.75, 1.05], fireRate: 1.35, damage: 10, flinch: .45 }),
  normal: Object.freeze({ label: 'معمولی', hit: .36, reaction: [.45, .7], fireRate: 1.05, damage: 12, flinch: .28 }),
  hard: Object.freeze({ label: 'سخت', hit: .48, reaction: [.25, .42], fireRate: .8, damage: 15, flinch: .12 }),
});
export const DEFAULT_BOT_DIFFICULTY = 'normal';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const getBotDifficulty = (name) => BOT_DIFFICULTY[name] || BOT_DIFFICULTY[DEFAULT_BOT_DIFFICULTY];

export function botHitChance({ difficulty = DEFAULT_BOT_DIFFICULTY, distance = 0, shootRange = 22, targetSpeed = 0, sinceContact = 9 } = {}) {
  const d = getBotDifficulty(difficulty);
  const range = 1 - .5 * clamp((distance - 6) / Math.max(1, shootRange - 6), 0, 1);
  const move = targetSpeed > 5.5 ? .55 : targetSpeed > 2 ? .75 : 1;
  const settle = sinceContact < 1.5 ? .7 : 1;
  return clamp(d.hit * range * move * settle, .03, .9);
}

/**
 * Damage of one bot hit at this difficulty. `base` is the bot's own damage (12 for the shipped bots,
 * so LAN peers and legacy paths stay consistent); the difficulty scales it.
 */
export function botDamage(difficulty = DEFAULT_BOT_DIFFICULTY, base = 12) {
  const d = getBotDifficulty(difficulty);
  const reference = BOT_DIFFICULTY.normal.damage;
  return Math.max(1, Math.round((Number.isFinite(base) ? base : reference) * (d.damage / reference)));
}

export function reactionTime(difficulty, random = Math.random) {
  const [a, b] = getBotDifficulty(difficulty).reaction;
  return a + (b - a) * random();
}

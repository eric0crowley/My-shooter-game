// Bot gunfight difficulty. Idea and structure adapted from
// counter-strike-in-browser (MIT, src/ai/Difficulty.js): bots need a reaction
// time after first seeing you, flinch when shot, and are less accurate at range,
// against a moving target, and in the first moments after contact.
export const BOT_DIFFICULTY = Object.freeze({
  easy: Object.freeze({ label: 'آسان', hit: .26, reaction: [.75, 1.05], fireRate: 1.35, flinch: .45 }),
  normal: Object.freeze({ label: 'معمولی', hit: .36, reaction: [.45, .7], fireRate: 1.1, flinch: .28 }),
  hard: Object.freeze({ label: 'سخت', hit: .48, reaction: [.25, .42], fireRate: .85, flinch: .12 }),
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

export function reactionTime(difficulty, random = Math.random) {
  const [a, b] = getBotDifficulty(difficulty).reaction;
  return a + (b - a) * random();
}

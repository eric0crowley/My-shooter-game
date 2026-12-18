// Tiny accumulated rounding errors must not cost a whole simulation tick.
// The tolerance is in seconds, not frames or normalized progress.
export const TIME_EPSILON = 1e-9;
export function countdown(seconds,dt) {
  const left=seconds-dt;
  return left<=TIME_EPSILON ? 0 : left;
}

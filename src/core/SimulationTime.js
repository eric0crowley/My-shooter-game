// Split a slow frame into bounded substeps rather than truncating it to 50ms.
// Drop excessive elapsed time (backgrounding, multi-second stalls) to prevent
// an unbounded catch-up spiral and large collision jumps.
export function stepSimulation(elapsed, step, maxFrame = .25, maxStep = .05) {
  const time = Number.isFinite(elapsed) ? Math.max(0, Math.min(elapsed, maxFrame)) : 0;
  if (!time) return 0;
  const count = Math.ceil(time / maxStep);
  const dt = time / count;
  let advanced = 0;
  for (let i = 0; i < count; i++) {
    if (step(dt) === false) break;
    advanced += dt;
  }
  return advanced;
}

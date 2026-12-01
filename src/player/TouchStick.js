/* Analog stick response adapted from Riposte: Frontline, src/09q-tactile.js,
 * Copyright (c) 2026 BenDBSS, MIT. See public/third-party/riposte/LICENSE.txt.
 * Applies a radial dead zone and reaches full movement before the edge. */
export function analogStick(dx, dy, radius) {
  const len = Math.hypot(dx, dy);
  if (!(radius > 0) || !len) return { x: 0, forward: 0, knobX: 0, knobY: 0 };
  const m = len / radius;
  const speed = m < 0.14 ? 0 : Math.min(1, (m - 0.14) / (0.9 - 0.14));
  const visual = len > radius ? radius / len : 1;
  return { x: dx / len * speed, forward: -dy / len * speed, knobX: dx * visual, knobY: dy * visual, mag: m };
}

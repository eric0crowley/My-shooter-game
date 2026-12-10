// v1.7 — mobile aim help (CODM-style), all pure so it can be unit tested.
//
//  • Slowdown ("friction"): while the crosshair is near an enemy, touch look
//    sensitivity drops so a swipe does not fly past the target.
//  • Pull ("rotational assist"): only while the player is actively aiming
//    (dragging, moving or firing) the view eases toward the target's chest,
//    stronger in ADS. It never aims on its own when the player is idle.
//  • ADS snap: starting ADS near a target turns part of the way onto it.
//  • Auto fire (simple mode): fires while the crosshair is on a visible enemy.
//
// Angles follow three.js YXZ camera rotation: yaw = rotation.y (left +),
// pitch = rotation.x (up +). Forward = (-sin yaw, 0, -cos yaw).

export function assistTargetForEnemy(e, playerCrouching = false) {
  const p = e?.group?.position || e;
  if (!p) return null;
  if (e?.brDowned) return { x: p.x, y: p.y || 0, z: p.z, chest: 0.45, height: 0.75 };
  if (e?.slide?.active) return { x: p.x, y: p.y || 0, z: p.z, chest: 0.72, height: 1.15 };
  if (e?.crouching) return { x: p.x, y: p.y || 0, z: p.z, chest: 0.88, height: 1.3 };
  return { x: p.x, y: p.y || 0, z: p.z, chest: playerCrouching && e?.kind === 'zombie' ? 1.1 : 1.25 };
}

export const AIM_ASSIST = Object.freeze({
  maxRange: 55,          // metres
  coneHip: 0.9,          // metres around the chest that count as "near" (hip)
  coneAds: 1.25,         // ...when aiming down sights
  maxAngleHip: 7 * Math.PI / 180,
  maxAngleAds: 10 * Math.PI / 180,
  slowHip: 0.6,          // look sensitivity multiplier inside the cone
  slowAds: 0.45,
  pullHip: 2.2,          // 1/s — fraction of the angle error closed per second
  pullAds: 4.2,
  maxPullRate: 0.9,      // rad/s cap so it never feels like a lock-on
  snapFraction: 0.55,    // ADS snap closes this share of the error
  snapAngle: 9 * Math.PI / 180,
  bodyHalfWidth: 0.34,   // auto fire: crosshair on the body box (≈ shoulders)
  bodyHeight: 1.85,
  chest: 1.25,           // chest height above the feet
  head: 1.62,
});

export const wrapAngle = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

// Yaw/pitch that look from `eye` at point `p`.
export function anglesTo(eye, p) {
  const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
  const flat = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, flat), dist: Math.hypot(flat, dy) };
}

/**
 * Pick the best assist target.
 * targets: [{ x, y (feet), z, id?, visible? }] — callers pass only alive enemies.
 * los(eye, point) → boolean (optional): line of sight check.
 * Returns null or { target, point, yawErr, pitchErr, angle, dist, cone, onTarget }.
 */
export function pickAssistTarget({ eye, yaw, pitch, targets, ads = 0, range = Infinity, los = null, cfg = AIM_ASSIST }) {
  const maxRange = Math.min(cfg.maxRange, range || Infinity);
  const coneM = cfg.coneHip + (cfg.coneAds - cfg.coneHip) * ads;
  const maxAngle = cfg.maxAngleHip + (cfg.maxAngleAds - cfg.maxAngleHip) * ads;
  let best = null;
  for (const t of targets) {
    if (!t || t.visible === false) continue;
    const point = { x: t.x, y: (t.y || 0) + (t.chest ?? cfg.chest), z: t.z };
    const a = anglesTo(eye, point);
    if (a.dist > maxRange || a.dist < 0.6) continue;
    const yawErr = wrapAngle(a.yaw - yaw), pitchErr = a.pitch - pitch;
    const angle = Math.hypot(yawErr * Math.cos(a.pitch), pitchErr);
    const cone = Math.min(maxAngle, Math.atan2(coneM, a.dist));
    if (angle > cone) continue;
    // Prefer the target closest to the crosshair, then the nearer one.
    const score = angle / cone + a.dist / maxRange * 0.25;
    if (best && score >= best.score) continue;
    if (los && !los(eye, point)) continue;
    best = { target: t, point, yawErr, pitchErr, angle, dist: a.dist, cone, score, onTarget: crosshairOnBody(eye, yaw, pitch, t, cfg) };
  }
  return best;
}

// Does the crosshair ray cross the target's body (a standing box, feet → head)?
export function crosshairOnBody(eye, yaw, pitch, t, cfg = AIM_ASSIST) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);           // flat forward
  const dx = t.x - eye.x, dz = t.z - eye.z;
  const along = dx * fx + dz * fz;                            // distance along the view
  if (along <= 0.3) return false;
  const lateral = Math.abs(dx * fz - dz * fx);                // sideways miss
  const rayY = eye.y + Math.tan(pitch) * along;
  const feet = t.y || 0, top = feet + (t.height ?? cfg.bodyHeight);
  return lateral <= cfg.bodyHalfWidth && rayY >= feet + 0.15 && rayY <= top;
}

// Look sensitivity multiplier for this frame.
export function assistSlowdown(pick, ads = 0, cfg = AIM_ASSIST) {
  if (!pick) return 1;
  const s = cfg.slowHip + (cfg.slowAds - cfg.slowHip) * ads;
  // Full effect near the centre, fading to 1 at the cone edge.
  const k = 1 - Math.min(1, pick.angle / pick.cone);
  return 1 - (1 - s) * (0.35 + 0.65 * k);
}

// Rotation (dYaw, dPitch) to add this frame. `active` = the player is aiming
// (dragging the view, moving or holding fire); no pull when idle.
export function assistPull(pick, dt, { ads = 0, active = false, cfg = AIM_ASSIST } = {}) {
  if (!pick || !active || dt <= 0) return { yaw: 0, pitch: 0 };
  const rate = cfg.pullHip + (cfg.pullAds - cfg.pullHip) * ads;
  const f = 1 - Math.exp(-rate * dt);
  let dy = pick.yawErr * f, dp = pick.pitchErr * f * 0.6; // vertical pull is softer
  const cap = cfg.maxPullRate * dt, mag = Math.hypot(dy, dp);
  if (mag > cap) { dy *= cap / mag; dp *= cap / mag; }
  return { yaw: dy, pitch: dp };
}

// One-shot correction when ADS starts.
export function assistSnap(pick, cfg = AIM_ASSIST) {
  if (!pick || pick.angle > cfg.snapAngle) return { yaw: 0, pitch: 0 };
  return { yaw: pick.yawErr * cfg.snapFraction, pitch: pick.pitchErr * cfg.snapFraction * 0.8 };
}

// Auto fire state machine: press after a short "on target" delay, release a
// little after leaving the target (avoids flicker). Scoped rifles only fire
// once fully aimed.
export class AutoFire {
  constructor({ delay = 0.1, release = 0.12 } = {}) { this.delay = delay; this.release = release; this.on = 0; this.off = 0; this.firing = false; }
  reset() { this.on = 0; this.off = 0; this.firing = false; }
  update(dt, onTarget, { scoped = false, scopedReady = true, blocked = false } = {}) {
    const can = onTarget && !blocked && (!scoped || scopedReady);
    if (can) { this.on += dt; this.off = 0; if (this.on >= this.delay) this.firing = true; }
    else { this.on = 0; this.off += dt; if (this.off >= this.release || blocked) this.firing = false; }
    return this.firing;
  }
}

// Gyro: device rotation rate (deg/s, DeviceMotionEvent.rotationRate) to a view
// delta in radians for a landscape screen. angle = screen.orientation.angle.
export function gyroDelta(rate, dt, angle = 90, sensitivity = 1) {
  if (!rate || !(dt > 0)) return { yaw: 0, pitch: 0 };
  const d2r = Math.PI / 180 * sensitivity * dt;
  const beta = rate.beta || 0, gamma = rate.gamma || 0;
  const a = ((angle % 360) + 360) % 360;
  if (a === 90) return { yaw: beta * d2r, pitch: -gamma * d2r };
  if (a === 270) return { yaw: -beta * d2r, pitch: gamma * d2r };
  // Portrait fallback (not used by the game, kept sane).
  return { yaw: gamma * d2r, pitch: beta * d2r };
}

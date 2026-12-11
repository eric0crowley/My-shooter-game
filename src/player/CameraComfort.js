// CAMERA-PLAN-FA D4 — ensure reduceMotion disables every decorative camera layer
// (aim-punch view tracking, scope sway, sprint FOV kick) without altering actual aim or shots.

/**
 * Filter render-only viewPunch offset so reduceMotion removes decorative camera
 * kick and sway while keeping gameplay shooting untouched.
 */
export function filterViewPunch(punch, { reduceMotion = false } = {}) {
  if (!punch || reduceMotion) return { pitch: 0, yaw: 0 };
  return punch;
}

/**
 * Suppress decorative sprint FOV kick when reduceMotion is active so running does
 * not pulse the viewport zoom; preserves intentional ADS / scope magnification.
 */
export function stabilizeReduceMotionFov(weapon, { reduceMotion = false } = {}) {
  if (!reduceMotion || !weapon?.camera || !weapon?.baseFov) return false;
  const w = weapon.current;
  const adsFov = ((w?.adsFov || 56) * weapon.baseFov) / 75;
  const targetFov = weapon.baseFov + (adsFov - weapon.baseFov) * (weapon.aimBlend || 0);
  if (Math.abs(weapon.camera.fov - targetFov) > 0.001) {
    weapon.camera.fov = targetFov;
    weapon.camera.updateProjectionMatrix?.();
    return true;
  }
  return false;
}

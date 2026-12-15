import * as THREE from 'three';

const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

/**
 * C1/C2/C5 supplemental weapon calibration profiles (non-protected models: CC0,
 * OpenStrike shotgun, and fallback models) plus reach and near-plane safety helpers.
 */
export const EXTRA_WEAPON_PROFILES = freeze({
  ak47: {
    family: 'rifle',
    elbows: { r: 86, l: 120 },
    poles: { r: [0.9, -0.45, 0.05], l: [-0.45, -1.0, 0.25] },
    rigWrists: { ual: { l: [-0.015, 0.010, -0.200] } },
    reloadSockets: { mag: [0.0, -0.14, -0.16], bolt: [0.04, 0.05, -0.12] },
    reachLimit: 0.51,
  },
  m4a1: {
    family: 'rifle',
    elbows: { r: 85, l: 120 },
    poles: { r: [0.91, -0.42, 0.06], l: [-0.45, -1.0, 0.25] },
    rigWrists: { ual: { l: [-0.015, 0.010, -0.200] } },
    reloadSockets: { mag: [0.0, -0.15, -0.15], bolt: [0.0, 0.06, -0.04] },
    reachLimit: 0.51,
  },
  makarov: {
    family: 'pistol',
    elbows: { r: 85, l: 140 },
    poles: { r: [0.8, -1.0, 0.0], l: [-0.9, -1.0, 0.0] },
    reloadSockets: { mag: [0.0, -0.16, 0.02], bolt: [0.0, 0.05, -0.05] },
    reachLimit: 0.48,
  },
  pump: {
    family: 'shotgun',
    elbows: { r: 84, l: 122 },
    poles: { r: [0.9, -0.45, 0.06], l: [-0.45, -1.0, 0.25] },
    reloadSockets: { mag: [0.0, -0.08, -0.22], pump: [0.0, -0.03, -0.28] },
    reachLimit: 0.52,
  },
  classic: {
    family: 'shotgun',
    elbows: { r: 84, l: 122 },
    poles: { r: [0.9, -0.45, 0.06], l: [-0.45, -1.0, 0.25] },
    reloadSockets: { mag: [0.0, -0.08, -0.22], pump: [0.0, -0.03, -0.28] },
    reachLimit: 0.52,
  },
  r700: {
    family: 'rifle',
    elbows: { r: 82, l: 120 },
    poles: { r: [0.92, -0.42, 0.05], l: [-0.45, -1.0, 0.25] },
    rigWrists: { ual: { l: [-0.015, 0.010, -0.200] } },
    reloadSockets: { mag: [0.0, -0.12, -0.15], bolt: [0.05, 0.05, -0.06] },
    reachLimit: 0.52,
  },
  // Profiled baselines also keep explicit reload socket fallbacks when nodes are absent in mocks.
  carbine: {
    family: 'rifle',
    elbows: { r: 85, l: 112 },
    poles: { r: [0.91, -0.42, 0.06], l: [-0.35, -1.0, 0.30] },
    rWristOverride: [-0.001, -0.065, 0.005],
    lWristOverride: [-0.034, -0.070, -0.205],
    lFingerOverride: [0.86, 0.00, -0.44],
    lPalmOverride: [0.74, 0.67, 0.0],
    ualLeftWristOverride: [-0.025, -0.014, -0.205],
    reloadSockets: { mag: [0.0, -0.14, -0.16], bolt: [0.0, 0.05, -0.06] },
    reachLimit: 0.52,
  },
  deagle: {
    family: 'pistol',
    reloadSockets: { mag: [0.0, -0.18, 0.02], bolt: [0.0, 0.06, -0.04] },
    reachLimit: 0.48,
  },
});

export function getExtraWeaponProfile(modelId, weaponId) {
  return EXTRA_WEAPON_PROFILES[modelId] || EXTRA_WEAPON_PROFILES[weaponId] || null;
}

/**
 * Clamp a wrist target relative to the dominant anchor so extreme ADS/recoil/reload
 * poses never push an arm past its reachable IK envelope (C2).
 */
export function clampReachTarget(wrist, anchor, maxDistance = 0.52, out = new THREE.Vector3()) {
  if (!wrist?.isVector3) return out.set(0, 0, 0);
  out.copy(wrist);
  if (!anchor?.isVector3 || !Number.isFinite(maxDistance) || maxDistance <= 0) return out;
  const dx = out.x - anchor.x;
  const dy = out.y - anchor.y;
  const dz = out.z - anchor.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > maxDistance && d > 1e-6) {
    const s = maxDistance / d;
    out.set(anchor.x + dx * s, anchor.y + dy * s, anchor.z + dz * s);
  }
  return out;
}

/**
 * Apply C1/C2 supplemental calibration to a shallow-cloned handTargets structure
 * without mutating the source calibration on viewInstance.
 */
export function applyExtraCalibration(targets, { modelId = null, weaponId = null, armReach = null } = {}) {
  if (!targets || !targets.r?.wrist || !targets.l?.wrist) return targets;
  const profile = getExtraWeaponProfile(modelId, weaponId);
  const out = {
    ...targets,
    r: { ...targets.r, wrist: targets.r.wrist.clone() },
    l: { ...targets.l, wrist: targets.l.wrist.clone() },
    poles: targets.poles ? { ...targets.poles } : {},
  };
  if (profile) {
    out.pistol = out.pistol ?? (profile.family === 'pistol');
    if (!targets.profileId) {
      if (profile.elbows && !targets.elbows) out.elbows = { ...profile.elbows };
      if (profile.poles) {
        if (!out.poles.r && profile.poles.r) out.poles.r = new THREE.Vector3(...profile.poles.r);
        if (!out.poles.l && profile.poles.l) out.poles.l = new THREE.Vector3(...profile.poles.l);
      }
      if (profile.rigWrists && !targets.rigWrists) {
        out.rigWrists = {};
        for (const [rig, map] of Object.entries(profile.rigWrists)) {
          out.rigWrists[rig] = Object.fromEntries(
            Object.entries(map).map(([side, xyz]) => [side, new THREE.Vector3(...xyz)])
          );
        }
      }
    } else if (targets.profileId === 'os-carbine-v1') {
      // FP-POSE rest-grip refinement (non-protected wrapper over os-carbine-v1):
      // wraps support hand under/alongside handguard without top-rail finger poke
      // and frames trigger grip cleanly while keeping left elbow below bottom edge.
      if (profile.rWristOverride) out.r.wrist.set(...profile.rWristOverride);
      if (profile.lWristOverride) out.l.wrist.set(...profile.lWristOverride);
      if (profile.lFingerOverride) out.l.finger = new THREE.Vector3(...profile.lFingerOverride);
      if (profile.lPalmOverride) out.l.palm = new THREE.Vector3(...profile.lPalmOverride);
      if (profile.elbows) out.elbows = { ...profile.elbows };
      if (profile.poles) {
        if (profile.poles.r) out.poles.r = new THREE.Vector3(...profile.poles.r);
        if (profile.poles.l) out.poles.l = new THREE.Vector3(...profile.poles.l);
      }
      if (profile.ualLeftWristOverride) {
        out.rigWrists = { ...(targets.rigWrists || {}), ual: { ...(targets.rigWrists?.ual || {}), l: new THREE.Vector3(...profile.ualLeftWristOverride) } };
      }
    }
    if (profile.reloadSockets) out.reloadSockets = profile.reloadSockets;
  }
  const limit = Number.isFinite(armReach) && armReach > 0
    ? Math.min(profile?.reachLimit ?? 0.52, armReach * 0.96)
    : (profile?.reachLimit ?? 0.52);
  // Keep support wrist within reachable separation from dominant wrist.
  clampReachTarget(out.l.wrist, out.r.wrist, limit, out.l.wrist);
  return out;
}

/**
 * C5: verify viewmodel camera + world camera FOV/aspect pairings stay clear of the near plane
 * and keep bounded frustum projection across portrait/landscape phones and ADS zoom.
 */
export function evaluateViewFrustumSafety({ aspect = 16 / 9, worldFov = 75, viewFov = 62, near = 0.01, shoulderDepth = -0.5 } = {}) {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const safeWorld = Number.isFinite(worldFov) && worldFov > 5 && worldFov < 140 ? worldFov : 75;
  const safeView = Number.isFinite(viewFov) && viewFov > 5 && viewFov < 140 ? viewFov : 62;
  const safeNear = Number.isFinite(near) && near > 0 ? near : 0.01;
  const projRatio = Math.tan((safeWorld * Math.PI) / 360) / Math.tan((safeView * Math.PI) / 360);
  const sleeveBehindEye = shoulderDepth <= -0.15;
  const nearClear = safeNear <= 0.03;
  return {
    ok: Number.isFinite(projRatio) && projRatio > 0 && safeAspect >= 0.4 && safeAspect <= 2.6 && sleeveBehindEye && nearClear,
    aspect: safeAspect,
    worldFov: safeWorld,
    viewFov: safeView,
    near: safeNear,
    projRatio,
    sleeveBehindEye,
    nearClear,
  };
}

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
    elbows: { r: 86, l: 116 },
    poles: { r: [0.42, -1.0, 0.38], l: [-0.40, -1.0, 0.28] },
    rWristOverride: [-0.002, -0.078, 0.004],
    lWristOverride: [-0.032, -0.072, -0.220],
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.88, 0.12, -0.45],
    lPalmOverride: [-0.14, 0.99, 0.00],
    rigWrists: { ual: { l: [-0.028, -0.056, -0.215] } },
    reloadSockets: { mag: [0.0, -0.14, -0.16], bolt: [0.04, 0.05, -0.12] },
    reachLimit: 0.51,
  },
  m4a1: {
    family: 'rifle',
    elbows: { r: 85, l: 116 },
    poles: { r: [0.42, -1.0, 0.38], l: [-0.40, -1.0, 0.28] },
    rWristOverride: [-0.002, -0.072, 0.004],
    lWristOverride: [-0.032, -0.068, -0.215],
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.88, 0.12, -0.45],
    lPalmOverride: [-0.14, 0.99, 0.00],
    rigWrists: { ual: { l: [-0.028, -0.054, -0.210] } },
    reloadSockets: { mag: [0.0, -0.15, -0.15], bolt: [0.0, 0.06, -0.04] },
    reachLimit: 0.51,
  },
  makarov: {
    family: 'pistol',
    elbows: { r: 110, l: 112 },
    poles: { r: [0.8, -1.0, 0.0], l: [-0.9, -1.0, 0.0] },
    rWristOverride: [0.024, -0.228, 0.082],
    lWristOverride: [-0.028, -0.248, 0.055],
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.32, -0.72, -0.60],
    lPalmOverride: [0.92, 0.34, 0.08],
    reloadSockets: { mag: [0.0, -0.16, 0.02], bolt: [0.0, 0.05, -0.05] },
    reachLimit: 0.48,
  },
  pump: {
    family: 'shotgun',
    elbows: { r: 84, l: 118 },
    poles: { r: [0.42, -1.0, 0.38], l: [-0.42, -1.0, 0.28] },
    rWristOverride: [-0.002, -0.066, 0.012],
    lWristOverride: [-0.028, -0.068, -0.255],
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.88, 0.12, -0.45],
    lPalmOverride: [-0.14, 0.99, 0.00],
    rigWrists: { ual: { l: [-0.026, -0.054, -0.245] } },
    reloadSockets: { mag: [0.005, -0.055, 0.145], pump: [0.0, -0.015, 0.015] },
    reachLimit: 0.52,
  },
  classic: {
    family: 'shotgun',
    elbows: { r: 84, l: 118 },
    poles: { r: [0.42, -1.0, 0.38], l: [-0.42, -1.0, 0.28] },
    rWristOverride: [-0.002, -0.072, 0.010],
    lWristOverride: [-0.030, -0.068, -0.245],
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.88, 0.12, -0.45],
    lPalmOverride: [-0.14, 0.99, 0.00],
    rigWrists: { ual: { l: [-0.028, -0.054, -0.240] } },
    reloadSockets: { mag: [0.005, -0.06, 0.135], pump: [0.0, -0.015, 0.012] },
    reachLimit: 0.52,
  },
  r700: {
    family: 'rifle',
    elbows: { r: 82, l: 118 },
    poles: { r: [0.92, -0.42, 0.05], l: [-0.40, -1.0, 0.28] },
    rWristOverride: [0.006, -0.072, 0.025],
    lWristOverride: [-0.026, -0.070, -0.215],
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.88, 0.12, -0.45],
    lPalmOverride: [-0.14, 0.99, 0.00],
    rigWrists: { ual: { l: [-0.024, -0.056, -0.210] } },
    reloadSockets: { mag: [0.0, -0.12, -0.15], bolt: [0.05, 0.05, -0.06] },
    reachLimit: 0.52,
  },
  // Profiled baselines also keep explicit reload socket fallbacks when nodes are absent in mocks.
  carbine: {
    family: 'rifle',
    elbows: { r: 85, l: 112 },
    poles: { r: [0.42, -1.0, 0.38], l: [-0.35, -1.0, 0.30] },
    rWristOverride: [-0.001, -0.065, 0.005],
    lWristOverride: [-0.034, -0.070, -0.205],
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.88, 0.12, -0.45],
    lPalmOverride: [-0.14, 0.99, 0.00],
    ualLeftWristOverride: [-0.030, -0.056, -0.205],
    reloadSockets: { mag: [0.0, -0.14, -0.16], bolt: [0.0, 0.05, -0.06] },
    reachLimit: 0.52,
  },
  deagle: {
    family: 'pistol',
    rFingerOverride: [-0.15, -0.82, -0.55],
    rPalmOverride: [-0.98, 0.16, 0.03],
    lFingerOverride: [0.32, -0.72, -0.60],
    lPalmOverride: [0.92, 0.34, 0.08],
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
    if (profile.rWristOverride) out.r.wrist.set(...profile.rWristOverride);
    if (profile.lWristOverride) out.l.wrist.set(...profile.lWristOverride);
    if (profile.rFingerOverride) out.r.finger = new THREE.Vector3(...profile.rFingerOverride);
    if (profile.rPalmOverride) out.r.palm = new THREE.Vector3(...profile.rPalmOverride);
    if (profile.lFingerOverride) out.l.finger = new THREE.Vector3(...profile.lFingerOverride);
    if (profile.lPalmOverride) out.l.palm = new THREE.Vector3(...profile.lPalmOverride);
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
    } else if (targets.profileId === 'os-carbine-v1' || targets.profileId === 'dustline-deagle-v1') {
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

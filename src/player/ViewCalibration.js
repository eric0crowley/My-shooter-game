import * as THREE from 'three';

const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
// Model-local metres BEFORE the template's hip transform. Pinned asset hashes
// are checked by tests, not rehashed on a phone. Wrist anchors were measured
// from the existing meshes, rounded, then locked; they are no longer inferred
// from the extended sleeve on each build. Sight is an initial aperture/notch
// reference, not max Y and not a completed optical/pixel calibration.
export const VIEW_PROFILES = freeze({
  'os-carbine-v1': {
    version: 1, family: 'rifle', asset: 'openstrike/weapons/carbine.glb',
    assetSHA256: '75724c02ac5a6884d5d3e5a346bf4f62264c49875d93e4f378805534c8bde078',
    hip: { position: [.27, -.27, -.55], scale: 1 },
    requiredNodes: ['body', 'mag', 'bolt', 'arm_r', 'arm_l'],
    hands: {
      r: { wrist: [-.001, -.065, .005], finger: [-.15, -.8, -.55], palm: [-1, -.15, 0] },
      l: { wrist: [-.035, -.065, -.265], finger: [.75, .35, -.45], palm: [.45, .8, 0] },
    },
    // Smaller UAL gloves need a higher wrist than the armoured Mixamo hand.
    rigWrists: { ual: { l: [-.028, -.005, -.265] } },
    poles: { r: [.91, -.42, .06], l: [-.9, -1, 0] }, elbows: { r: 85, l: 140 },
    sight: [0, .105, -.081], muzzle: [0, .046, -.535], parts: { mag: 'mag', bolt: 'bolt' },
  },
  'dustline-deagle-v1': {
    version: 1, family: 'pistol', asset: 'third-party/dustline/view_deagle.glb',
    assetSHA256: '251da24e640061a30d6d3732354d331bcb2593fe7f7d15ef263c996aa17d663c',
    hip: { position: [.24, -.23, -.55], scale: .68 },
    requiredNodes: ['bolt003', 'magazine003', 'trigger_hand003', 'support_hand003'],
    hands: {
      r: { wrist: [.072, -.172, .046], finger: [-.15, -.8, -.55], palm: [-1, -.15, 0] },
      l: { wrist: [-.070, -.237, -.035], finger: [.3, -.7, -.5], palm: [1, 0, .2] },
    },
    poles: { r: [.8, -1, 0], l: [-.9, -1, 0] }, elbows: { r: 85, l: 140 },
    sight: [0, .132, .067], muzzle: [0, .025, -.3605], parts: { mag: 'magazine003', bolt: 'bolt003' },
  },
});
const vec3 = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
const length = a => Math.hypot(...a);
export function validViewProfile(p) {
  if (!p || p.version !== 1 || !['rifle', 'pistol'].includes(p.family) || !vec3(p.muzzle) || !vec3(p.sight)) return false;
  if (!vec3(p.hip?.position) || !(p.hip.scale > 0) || !Number.isFinite(p.hip.scale) || !Array.isArray(p.requiredNodes)) return false;
  for (const side of ['r', 'l']) {
    const h = p.hands?.[side];
    if (!h || !vec3(h.wrist) || !vec3(h.finger) || !vec3(h.palm) || !vec3(p.poles?.[side])) return false;
    const f = length(h.finger), palm = length(h.palm);
    if (f < 1e-5 || palm < 1e-5 || length(p.poles[side]) < 1e-5 || Math.abs(h.finger.reduce((s, x, i) => s + x * h.palm[i], 0) / f / palm) > .98) return false;
    if (!(p.elbows?.[side] > 30 && p.elbows[side] < 175)) return false;
  }
  for (const overrides of Object.values(p.rigWrists || {})) {
    if (!Object.entries(overrides).every(([side, xyz]) => ['r', 'l'].includes(side) && vec3(xyz))) return false;
  }
  return true;
}
export function bindViewProfile(root, id) {
  if (!VIEW_PROFILES[id]) return false;
  root.userData.viewProfileId = id; return true;
}

/** Returned vectors belong to THIS instance. Never mutate the immutable table
 * or cache a world-space point: view sway/ADS/recoil changes every frame. */
export function resolveViewCalibration(root, { inferTargets = null } = {}) {
  const id = root.userData?.viewProfileId, p = VIEW_PROFILES[id];
  const scale = root.scale;
  const compatible = validViewProfile(p) && scale.x > 0 && Math.abs(scale.x - scale.y) < 1e-8 && Math.abs(scale.x - scale.z) < 1e-8
    && p.requiredNodes.every(name => !!root.getObjectByName(name));
  if (!compatible) {
    const t = inferTargets?.() || null;
    const valid = t && ['r', 'l'].every(s => t[s]?.wrist?.toArray().every(Number.isFinite));
    return { source: valid ? 'inferred' : 'none', profileId: null, reason: p ? 'incompatible-model-transform-or-nodes' : 'unprofiled-model', targets: valid ? t : null, muzzle: null, sight: null, aim: null, parts: null };
  }
  if (root.matrixAutoUpdate) root.updateMatrix();
  const targets = { profileId: id, pistol: p.family === 'pistol', elbows: { ...p.elbows }, poles: {} };
  for (const s of ['r', 'l']) {
    targets[s] = {};
    for (const k of ['wrist', 'finger', 'palm']) targets[s][k] = new THREE.Vector3(...p.hands[s][k]);
    targets.poles[s] = new THREE.Vector3(...p.poles[s]);
  }
  targets.rigWrists = {};
  for (const [rig, overrides] of Object.entries(p.rigWrists || {})) {
    targets.rigWrists[rig] = Object.fromEntries(Object.entries(overrides).map(([side, xyz]) => [side, new THREE.Vector3(...xyz)]));
  }
  const point = xyz => new THREE.Vector3(...xyz).applyMatrix4(root.matrix);
  const sight = point(p.sight);
  return { source: 'profile', profileId: id, version: p.version, reason: null, targets,
    muzzle: point(p.muzzle), sight, aim: { x: -sight.x, y: -sight.y }, parts: { ...p.parts } };
}

/** Small explicit hand-size correction in MODEL space, never an accumulating
 * bone scale or a world-space target cached from a previous pose. */
export function handTargetsForRig(targets, rig) {
  const wrists = targets?.rigWrists?.[rig];
  if (!wrists) return targets;
  return { ...targets, r: { ...targets.r, wrist: wrists.r || targets.r.wrist }, l: { ...targets.l, wrist: wrists.l || targets.l.wrist } };
}

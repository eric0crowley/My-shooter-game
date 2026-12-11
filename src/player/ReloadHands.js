import * as THREE from 'three';

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * D1 / D2: shared reload phase contract consumed by FPP hand poses, TPP body animation,
 * and LAN player state snapshots.
 */
export function resolveReloadPhase({ reloading = false, reloadRemaining = 0, reloadTotal = 1.4, weaponId = 'rifle' } = {}) {
  if (!reloading) {
    return { active: false, phase: 'idle', progress: 0, supportWeight: 0, socket: 'grip' };
  }
  const total = Number.isFinite(reloadTotal) && reloadTotal > 0.05 ? reloadTotal : 1.4;
  const rem = Number.isFinite(reloadRemaining) ? Math.max(0, reloadRemaining) : 0;
  const progress = Math.max(0, Math.min(1, 1 - rem / total));

  if (weaponId === 'shotgun') {
    if (progress < 0.14) return { active: true, phase: 'start', progress, supportWeight: smoothstep(0, 0.14, progress) * 0.4, socket: 'mag' };
    if (progress < 0.80) return { active: true, phase: 'mag-in', progress, supportWeight: 0.85, socket: 'mag' };
    if (progress < 0.94) return { active: true, phase: 'bolt', progress, supportWeight: 1, socket: 'pump' };
    return { active: true, phase: 'regrip', progress, supportWeight: 1 - smoothstep(0.94, 1, progress), socket: 'grip' };
  }

  if (progress < 0.12) {
    return { active: true, phase: 'start', progress, supportWeight: smoothstep(0, 0.12, progress) * 0.45, socket: 'mag' };
  }
  if (progress < 0.28) {
    return { active: true, phase: 'release', progress, supportWeight: 0.45 + 0.55 * smoothstep(0.12, 0.28, progress), socket: 'mag' };
  }
  if (progress < 0.52) {
    return { active: true, phase: 'mag-out', progress, supportWeight: 1, socket: 'mag' };
  }
  if (progress < 0.74) {
    return { active: true, phase: 'mag-in', progress, supportWeight: 1, socket: 'mag' };
  }
  if (progress < 0.88) {
    return { active: true, phase: 'bolt', progress, supportWeight: 1, socket: 'bolt' };
  }
  return { active: true, phase: 'regrip', progress, supportWeight: 1 - smoothstep(0.88, 1, progress), socket: 'grip' };
}

const _magWorld = new THREE.Vector3();
const _pumpWorld = new THREE.Vector3();
const _invInst = new THREE.Matrix4();

function nodeLocalInInstance(node, viewInstance, out) {
  if (!node || !viewInstance) return false;
  viewInstance.updateMatrixWorld(true);
  node.updateMatrixWorld(true);
  _invInst.copy(viewInstance.matrixWorld).invert();
  out.setFromMatrixPosition(node.matrixWorld).applyMatrix4(_invInst);
  return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z);
}

/**
 * D1: support-hand reload choreography controller for SkinViewArms.
 * Reuses a cloned target slot without mutating viewInstance.userData.handTargets,
 * and cleans up immediately on cancel, weapon switch, death, or pause.
 */
export function createReloadHandPoseController() {
  const scratchLeftWrist = new THREE.Vector3();
  const scratchGoal = new THREE.Vector3();
  let lastWeaponId = null;
  let lastPhase = 'idle';

  function reset() {
    lastWeaponId = null;
    lastPhase = 'idle';
  }

  function resolve(weapon, targets, { reduceMotion = false, paused = false, playerDead = false } = {}) {
    if (!targets || !targets.l?.wrist || !targets.r?.wrist) return targets;
    const cur = weapon?.current;
    if (!cur || paused || playerDead || cur.id !== lastWeaponId) {
      lastWeaponId = cur?.id || null;
      if (paused || playerDead || !cur?.reloading) {
        lastPhase = 'idle';
        return targets;
      }
    }
    const state = resolveReloadPhase({
      reloading: !!cur.reloading,
      reloadRemaining: cur.reloadRemaining,
      reloadTotal: cur.reload,
      weaponId: cur.id,
    });
    lastPhase = state.phase;
    if (!state.active || state.supportWeight <= 1e-4) return targets;

    const inst = weapon.viewInstance;
    const parts = weapon.parts || {};
    const fallbacks = targets.reloadSockets || {};
    const baseWrist = targets.l.wrist;

    // Resolve interaction socket in viewInstance local space.
    let hasGoal = false;
    if (state.socket === 'bolt') {
      if (parts.boltNode && nodeLocalInInstance(parts.boltNode, inst, scratchGoal)) {
        scratchGoal.x -= 0.025;
        scratchGoal.y -= 0.015;
        hasGoal = true;
      } else if (fallbacks.bolt) {
        scratchGoal.copy(baseWrist).add({ x: fallbacks.bolt[0], y: fallbacks.bolt[1], z: fallbacks.bolt[2] });
        hasGoal = true;
      }
    } else if (state.socket === 'pump') {
      if (parts.pumpNode && nodeLocalInInstance(parts.pumpNode, inst, _pumpWorld)) {
        const pull = smoothstep(0.80, 0.88, state.progress) * (1 - smoothstep(0.88, 0.94, state.progress));
        scratchGoal.copy(_pumpWorld);
        scratchGoal.y -= 0.03;
        scratchGoal.z += 0.07 * pull;
        hasGoal = true;
      } else if (fallbacks.pump) {
        scratchGoal.copy(baseWrist).add({ x: fallbacks.pump[0], y: fallbacks.pump[1], z: fallbacks.pump[2] });
        hasGoal = true;
      }
    } else {
      if (parts.magNode && nodeLocalInInstance(parts.magNode, inst, _magWorld)) {
        scratchGoal.copy(_magWorld);
        scratchGoal.y -= 0.04;
        hasGoal = true;
      } else if (fallbacks.mag) {
        scratchGoal.copy(baseWrist).add({ x: fallbacks.mag[0], y: fallbacks.mag[1], z: fallbacks.mag[2] });
        hasGoal = true;
      }
    }

    if (!hasGoal) {
      // Safe generic magazine drop arc beneath the receiver if no node or fallback exists.
      scratchGoal.set(baseWrist.x + 0.02, baseWrist.y - 0.14, baseWrist.z + 0.09);
    }

    // Add downward drop dip during mag-out / mag-in when using static fallback offsets.
    if (state.phase === 'mag-out' && !parts.magNode) {
      const dip = smoothstep(0.28, 0.44, state.progress);
      scratchGoal.y -= 0.09 * dip;
    } else if (state.phase === 'mag-in' && !parts.magNode) {
      const lift = smoothstep(0.52, 0.72, state.progress);
      scratchGoal.y -= 0.09 * (1 - lift);
    }

    const motionScale = reduceMotion ? 0.45 : 1;
    const w = Math.max(0, Math.min(1, state.supportWeight * motionScale));
    scratchLeftWrist.copy(baseWrist).lerp(scratchGoal, w);

    return {
      ...targets,
      l: { ...targets.l, wrist: scratchLeftWrist },
    };
  }

  return {
    resolve,
    reset,
    get lastPhase() { return lastPhase; },
  };
}

import { handTargetsForRig } from './ViewCalibration.js';
import * as THREE from 'three';
import { SkinViewArms, waitForOwnRigArms } from './SkinViewArms.js';
import { VIEW_LAYER } from './ViewArms.js';
import { applyExtraCalibration, clampReachTarget } from './ExtraWeaponCalibrations.js';
import { createReloadHandPoseController } from './ReloadHands.js';

export const DEFAULT_FPP_ARM_ISOLATION = 'forearm';

/**
 * Cover bare skin on rolled-up-sleeve FPP operator arms (e.g. default `soldier`)
 * with tactical dark-olive sleeve/glove shading on the cloned FPP arm material
 * without modifying the protected `soldier/model.glb` or `SkinViewArms.js`.
 */
export function applyFppSleeveMaterial(material) {
  if (!material?.isMaterial || material.userData?.fppSleeveApplied) return material;
  const prevCompile = material.onBeforeCompile;
  const prevKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey.bind(material)
    : null;
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|rof-fpp-sleeve-v2`;
  material.onBeforeCompile = (shader, renderer) => {
    if (typeof prevCompile === 'function' && prevCompile !== THREE.Material.prototype.onBeforeCompile) {
      prevCompile.call(material, shader, renderer);
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        /* glsl */`#include <map_fragment>
      {
        float rofSkinR = diffuseColor.r / max(diffuseColor.g, 0.001);
        float rofSkinG = diffuseColor.g / max(diffuseColor.b, 0.001);
        float rofSkinMask = smoothstep(1.10, 1.22, rofSkinR)
          * smoothstep(1.06, 1.16, rofSkinG)
          * smoothstep(0.02, 0.05, diffuseColor.r);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.065, 0.072, 0.058), rofSkinMask);
      }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */`#include <emissivemap_fragment>
      #ifdef USE_EMISSIVEMAP
      {
        float rofEmR = emissiveColor.r / max(emissiveColor.g, 0.001);
        float rofEmG = emissiveColor.g / max(emissiveColor.b, 0.001);
        float rofEmSkin = smoothstep(1.10, 1.22, rofEmR)
          * smoothstep(1.06, 1.16, rofEmG)
          * smoothstep(0.02, 0.05, emissiveColor.r);
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.065, 0.072, 0.058) * emissive, rofEmSkin);
      }
      #endif`
      );
  };
  material.userData = { ...(material.userData || {}), fppSleeveApplied: true };
  material.needsUpdate = true;
  return material;
}

export function applyFppSleeveToArms(arms, operatorId) {
  if (!arms?.model || operatorId !== 'soldier') return 0;
  let patched = 0;
  arms.model.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m?.isMaterial && !m.userData?.fppSleeveApplied) {
        applyFppSleeveMaterial(m);
        patched++;
      }
    }
  });
  return patched;
}

/**
 * C3 / C4 / D1 / F1 controller for first-person operator arms.
 * Handles asynchronous rig availability, rapid operator switches, fallback safety,
 * supplemental calibration, reload hand choreography, and clean disposal.
 */
export function createFppArmsController({
  camera,
  weapon,
  debugFlags,
  SkinViewArmsClass = SkinViewArms,
  waitForOwnRig = waitForOwnRigArms,
  warn = (...args) => console.warn(...args),
}) {
  let fppArms = null;
  let fppArmsSig = '';
  let buildEpoch = 0;
  const reloadPose = createReloadHandPoseController();
  const calibratedCache = new WeakMap();
  const scratchClamp = new THREE.Vector3();

  function clearArms() {
    fppArmsSig = '';
    if (fppArms) {
      fppArms.dispose();
      fppArms = null;
    }
    weapon.setSkinArms(false);
    reloadPose.reset();
  }

  function hasArms() {
    return !!fppArms;
  }

  function currentWeaponModelId() {
    const id = weapon.current?.id;
    return id ? (weapon.loadout?.[id]?.model || null) : null;
  }

  function buildCalibratedTargets(rawTargets, arms) {
    if (!rawTargets) return null;
    const modelId = currentWeaponModelId();
    const weaponId = weapon.current?.id || null;
    const reach = arms?.reach0 ? arms.reach0 * (arms.scale || 1) : null;
    const rig = arms?.rig?.rigName;
    let cached = calibratedCache.get(rawTargets);
    if (!cached || cached.modelId !== modelId || cached.weaponId !== weaponId || cached.rig !== rig || cached.reach !== reach) {
      const next = applyExtraCalibration(rawTargets, { modelId, weaponId, armReach: reach });
      // Resolve per-rig grip once, BEFORE choreography. Otherwise SkinViewArms
      // reapplies the static wrist after reload IK and erases the entire reach.
      const resolved = handTargetsForRig(next, rig);
      cached = { modelId, weaponId, rig, reach, targets: resolved === next ? next : { ...resolved, rigWrists: null } };
      calibratedCache.set(rawTargets, cached);
    }
    return cached.targets;
  }

  function parseFloatFlag(name) {
    const raw = debugFlags?.get?.(name);
    const val = parseFloat(raw);
    return Number.isFinite(val) ? val : null;
  }

  function update(dt, {
    running,
    thirdPerson,
    playerDead = false,
    reduceMotion = false,
    playerBodyCtl,
    ensurePlayerBody,
    viewPresentationState,
  }) {
    const stockArms = !!debugFlags?.has?.('stockarms');
    const fpp = !!running && !thirdPerson && !stockArms;
    if (!fpp) {
      if (fppArms) fppArms.group.visible = false;
      if (!running || playerDead) reloadPose.reset();
      return;
    }
    if (!playerBodyCtl) {
      ensurePlayerBody?.();
      return;
    }
    const actor = playerBodyCtl.actor;
    if (waitForOwnRig(actor.operatorSkin, actor.puppet)) {
      buildEpoch++;
      clearArms();
      return;
    }
    const opId = actor.operatorSkin?.item?.operatorId || actor.operatorSkin?.item?.id || actor.operatorSkin?.id;
    const sig = `${actor.operatorSkin?.id || ''}|${actor.model?.userData?.operatorBody || ''}|${actor.puppet ? actor.puppetKey : '-'}`;
    if (sig !== fppArmsSig) {
      const seq = ++buildEpoch;
      clearArms();
      fppArmsSig = sig;
      try {
        const isolation = debugFlags?.get?.('armisolation') || DEFAULT_FPP_ARM_ISOLATION;
        const arms = new SkinViewArmsClass(actor.visualModel, {
          layer: VIEW_LAYER,
          isolateWeights: opId === 'soldier',
          capCut: !debugFlags?.has?.('armshell'),
          debugMaterial: debugFlags?.get?.('armdebug'),
          isolation,
          shoulderDepth: debugFlags?.has?.('armdepth') ? (parseFloatFlag('armdepth') ?? -0.5) : -0.5,
        });
        // Guard against an interleaved or cancelled build overwriting newer state.
        if (seq !== buildEpoch) {
          arms.dispose?.();
          return;
        }
        if (arms.ok) {
          if (!debugFlags?.has?.('armdebug')) {
            applyFppSleeveToArms(arms, opId);
          }
          fppArms = arms;
          camera.add(arms.group);
        }
      } catch (error) {
        warn('Operator arms unavailable; stock arms stay.', error);
      }
      weapon.setSkinArms(!!fppArms);
    }

    const vis = viewPresentationState();
    if (fppArms) fppArms.group.visible = vis.showFppSkinArms;
    if (!vis.showFppSkinArms) return;

    const rawTargets = weapon.viewInstance?.userData?.handTargets || null;
    if (!rawTargets) {
      fppArms?.update(weapon.viewInstance, null, dt);
      return;
    }

    const calibrated = buildCalibratedTargets(rawTargets, fppArms);
    const posed = reloadPose.resolve(weapon, calibrated, {
      reduceMotion,
      paused: !running,
      playerDead,
    });
    if (posed && posed !== calibrated && posed.l?.wrist && posed.r?.wrist) {
      const reach = fppArms?.reach0 ? fppArms.reach0 * (fppArms.scale || 1) : 0.52;
      clampReachTarget(posed.l.wrist, posed.r.wrist, reach * 0.96, scratchClamp);
      posed.l.wrist.copy(scratchClamp);
    }
    fppArms?.update(weapon.viewInstance, posed, dt);
  }

  function dispose() {
    buildEpoch++;
    clearArms();
  }

  return {
    update,
    dispose,
    hasArms,
    get signature() { return fppArmsSig; },
    get reloadPhase() { return reloadPose.lastPhase; },
    get arms() { return fppArms; },
  };
}

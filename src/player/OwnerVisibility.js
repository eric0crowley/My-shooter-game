/**
 * E1 / E2 / AAA-P1-3: Visibility contract across owner FPP, owner TPP, shadows,
 * menu preview, and remote observers, plus productionized owner FPP legs &
 * lower-torso presence across all operator rigs (UAL + own-rig puppets) and
 * stances (standing, crouching, sliding, reloading).
 */

export function resolveVisibilityContract({
  role = 'owner',
  thirdPerson = false,
  running = false,
  playerAlive = true,
  fppBodyEnabled = true,
} = {}) {
  if (role === 'remote' || role === 'preview') {
    return {
      head: true,
      hairHat: true,
      tppArms: true,
      tppTorso: true,
      tppLegs: true,
      fppSkinArms: false,
      shadowCast: role === 'preview' || playerAlive !== false,
    };
  }

  // Local owner
  if (!running) {
    return {
      head: false,
      hairHat: false,
      tppArms: false,
      tppTorso: false,
      tppLegs: false,
      fppSkinArms: false,
      shadowCast: false,
    };
  }

  if (thirdPerson) {
    return {
      head: true,
      hairHat: true,
      tppArms: true,
      tppTorso: true,
      tppLegs: true,
      fppSkinArms: false,
      shadowCast: playerAlive !== false,
    };
  }

  // First-person owner: never render head/hat/TPP arms; contact shadow stays active,
  // and lower torso + legs render in standard FPP unless opted out (AAA-P1-3).
  const showSample = !!fppBodyEnabled && playerAlive !== false;
  return {
    head: false,
    hairHat: false,
    tppArms: false,
    tppTorso: showSample,
    tppLegs: showSample,
    fppSkinArms: true,
    shadowCast: playerAlive !== false,
  };
}

const UPPER_HIDE_RE = /^(spine2|chest|upperchest|head|neck|clavicle|shoulder|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky|.*(Spine2|Chest|Head|Neck|Shoulder|Arm|ForeArm|Hand|Helmet|Hat|Hair|Visor|Mask))/i;
const HEAD_PROP_RE = /(helmet|hat|head|mask|visor|hair)/i;

/**
 * Stance-calibrated FPP body setback behind the camera eye so standing, crouch,
 * and slide keep lower-torso/legs framed below the view without clipping the near plane.
 */
export function resolveFppBodyPlacement({ eyeNow, yaw = 0, crouchBlend = 0, sliding = false, out }) {
  const c = Math.max(0, Math.min(1, Number.isFinite(crouchBlend) ? crouchBlend : 0));
  const setback = sliding ? 0.38 : 0.16 + 0.08 * c;
  out.x = eyeNow.x + Math.sin(yaw) * setback;
  out.y = sliding ? eyeNow.y - 0.04 : eyeNow.y;
  out.z = eyeNow.z + Math.cos(yaw) * setback;
  return out;
}

/**
 * AAA-P1-3: Productionized FPP lower-body presence controller.
 * Targets whichever character skeleton is active (`actor.visualModel` for both
 * UAL soldiers and own-rig operators like Immortal/Trooper/Heavy/Sniper),
 * detects rig/skin swaps cleanly, hides upper chest/neck/head/arm bones plus
 * non-skinned headgear props and held TPP gun in FPP, and restores everything
 * cleanly when switching to TPP or disabling.
 */
export function createFppBodySampleController() {
  const hiddenBones = [];
  const hiddenProps = [];
  let hiddenGun = null;
  let active = false;
  let activeRoot = null;
  let activeGun = null;

  function restore() {
    for (let i = 0; i < hiddenBones.length; i++) {
      const entry = hiddenBones[i];
      entry.obj.scale.copy(entry.scale);
    }
    hiddenBones.length = 0;
    for (let i = 0; i < hiddenProps.length; i++) {
      const entry = hiddenProps[i];
      entry.obj.visible = entry.visible;
    }
    hiddenProps.length = 0;
    if (hiddenGun) {
      hiddenGun.obj.visible = hiddenGun.visible;
      hiddenGun = null;
    }
    active = false;
    activeRoot = null;
    activeGun = null;
  }

  function apply(playerBodyCtl, { enabled = false, running = false, thirdPerson = false, playerAlive = true } = {}) {
    const root = playerBodyCtl?.actor?.visualModel || playerBodyCtl?.actor?.puppet || playerBodyCtl?.actor?.model || null;
    const gun = playerBodyCtl?.actor?.gun || null;
    const want = !!enabled && !!running && !thirdPerson && playerAlive !== false && !!root;
    if (!want) {
      if (active) restore();
      return false;
    }
    if (active && (root !== activeRoot || gun !== activeGun)) {
      restore();
    }
    if (!active) {
      root.traverse((obj) => {
        if (obj.isBone && UPPER_HIDE_RE.test(obj.name || '')) {
          hiddenBones.push({ obj, scale: obj.scale.clone() });
          obj.scale.set(0.0001, 0.0001, 0.0001);
        } else if (obj.isMesh && !obj.isSkinnedMesh && HEAD_PROP_RE.test(obj.name || '')) {
          hiddenProps.push({ obj, visible: obj.visible });
          obj.visible = false;
        }
      });
      if (gun) {
        hiddenGun = { obj: gun, visible: gun.visible };
        gun.visible = false;
      }
      active = true;
      activeRoot = root;
      activeGun = gun;
    } else if (gun && gun.visible) {
      // External animation rigs (e.g. RifleRig.update) run each frame and may set gun.visible = true.
      gun.visible = false;
    }
    return true;
  }

  return {
    apply,
    restore,
    get isActive() { return active; },
  };
}

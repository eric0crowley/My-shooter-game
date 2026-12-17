import * as THREE from 'three';

/**
 * Clean-room camera-proximity ordered dithering (MIT pattern from ThreeJS_UE_TPS_FPS CameraDither).
 * Dissolves lit character/prop fragments smoothly within `[near, far]` metres of the camera lens
 * using screen-space Interleaved Gradient Noise so the TPS/FPP camera never slices open hollow meshes.
 *
 * - Zero per-frame CPU overhead (reads view-space position directly via `vCamDitherPos`).
 * - Chains safely over any pre-existing `onBeforeCompile` & `customProgramCacheKey` (e.g. OperatorSkins, ZombieLook).
 * - Leaves shadow depth passes solid (`customDepthMaterial` untouched).
 */

const DEFAULT_NEAR = 0.38;
const DEFAULT_FAR = 0.94;

const IGN_GLSL = /* glsl */ `
float rofCamDitherIgn(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
`;

export function isCameraDitherEligible(material) {
  if (!material || !material.isMaterial) return false;
  if (material.colorWrite === false || material.visible === false) return false;
  if (material.userData?.noCameraDither || material.userData?.cameraDitherApplied) return false;
  return !!(
    material.isMeshStandardMaterial
    || material.isMeshPhysicalMaterial
    || material.isMeshLambertMaterial
    || material.isMeshPhongMaterial
  );
}

/**
 * Patch a single Three.js lit material in-place (idempotent) to dither-dissolve near the camera.
 */
export function applyCameraDither(material, { near = DEFAULT_NEAR, far = DEFAULT_FAR } = {}) {
  if (!isCameraDitherEligible(material)) return material;
  const dNear = Number.isFinite(near) ? Math.max(0.05, near) : DEFAULT_NEAR;
  const dFar = Number.isFinite(far) ? Math.max(dNear + 0.05, far) : DEFAULT_FAR;

  const prevCompile = material.onBeforeCompile;
  const prevKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey.bind(material)
    : null;
  const tag = `rof_cam_dither_${dNear.toFixed(2)}_${dFar.toFixed(2)}`;

  material.customProgramCacheKey = () => `${prevKey ? `${prevKey()}|` : ''}${tag}`;
  material.onBeforeCompile = (shader, renderer) => {
    if (typeof prevCompile === 'function' && prevCompile !== THREE.Material.prototype.onBeforeCompile) {
      prevCompile.call(material, shader, renderer);
    }
    shader.uniforms.uCamDitherNear = { value: dNear };
    shader.uniforms.uCamDitherFar = { value: dFar };

    if (!shader.vertexShader.includes('vCamDitherPos')) {
      shader.vertexShader = 'varying vec3 vCamDitherPos;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n  vCamDitherPos = -mvPosition.xyz;',
        );
    }

    if (!shader.fragmentShader.includes('uCamDitherNear')) {
      shader.fragmentShader = 'uniform float uCamDitherNear;\nuniform float uCamDitherFar;\nvarying vec3 vCamDitherPos;\n'
        + IGN_GLSL
        + shader.fragmentShader.replace(
          '#include <alphatest_fragment>',
          `#include <alphatest_fragment>
           float camDitherDist = length(vCamDitherPos);
           if (camDitherDist < uCamDitherFar) {
             float camDitherFade = smoothstep(uCamDitherNear, uCamDitherFar, camDitherDist);
             if (camDitherFade <= 0.001 || rofCamDitherIgn(gl_FragCoord.xy) > camDitherFade) discard;
           }`,
        );
    }
  };

  material.userData = { ...(material.userData || {}), cameraDitherApplied: true };
  material.needsUpdate = true;
  return material;
}

/**
 * Traverse a character/object hierarchy and patch all eligible lit materials.
 */
export function applyCameraDitherToRoot(root, opts = {}) {
  if (!root || typeof root.traverse !== 'function') return 0;
  let patched = 0;
  root.traverse((obj) => {
    if (!obj?.isMesh || obj.userData?.noCameraDither || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (isCameraDitherEligible(m)) {
        applyCameraDither(m, opts);
        patched += 1;
      }
    }
  });
  return patched;
}

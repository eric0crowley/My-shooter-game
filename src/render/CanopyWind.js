// Subtle GPU wind sway for instanced tree canopies (MeshStandardMaterial).
// Anchors the lower crown near the trunk while gently swaying upper foliage.

export function applyCanopyWind(material, { windStrength = 0.08 } = {}) {
  if (!material) return null;
  const uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: windStrength },
  };
  const prevKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey.bind(material)
    : null;
  material.customProgramCacheKey = () => (prevKey ? `${prevKey()}-canopy-wind-v1` : 'canopy-wind-v1');
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.(shader, renderer);
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindStrength;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 treeBase = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float swayH = clamp((position.y + 1.8) * 0.28, 0.0, 1.0);
  float gust = sin(uTime * 1.45 + treeBase.x * 0.19 + treeBase.z * 0.13)
    + 0.35 * cos(uTime * 2.4 + treeBase.z * 0.31);
  transformed.x += gust * uWindStrength * swayH;
  transformed.z += gust * uWindStrength * 0.58 * swayH;
#endif`
      );
  };
  material.needsUpdate = true;
  let active = true;
  return {
    uniforms,
    baseWind: windStrength,
    isActive: () => active,
    setTier(nextTier) {
      active = nextTier !== 'low';
      if (!active) uniforms.uWindStrength.value = 0;
      else if (uniforms.uWindStrength.value === 0) uniforms.uWindStrength.value = windStrength;
    },
    update(dt) {
      if (!active) return;
      uniforms.uTime.value += Math.min(0.05, Math.max(0, dt || 0));
    },
  };
}

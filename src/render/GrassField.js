import * as THREE from 'three';

// Lightweight, WebGL-safe instanced grass system (Three.js 0.160 compatible).
// Uses one InstancedMesh draw call, vertex-shader rolling wind + player foot
// bending, species profiles (ryegrass / bowed / fescue), root AO + sunlit tip
// translucency, and graphicsTier scaling (disabled on 'low').

export const GRASS_TIERS = Object.freeze({
  low: { count: 0, maxDist: 0 },
  medium: { count: 1400, maxDist: 28 },
  high: { count: 2800, maxDist: 42 },
});

export const GRASS_BLADE_HEIGHT = 0.52;

export const GRASS_SPECIES = Object.freeze({
  ryegrass: Object.freeze({
    bladeHeight: GRASS_BLADE_HEIGHT,
    baseWidth: 0.095,
    lean: 0.09,
    windStrength: 0.12,
    tipGlow: 0.16,
    rootTint: 0.46,
    tipTint: 1.18,
  }),
  bowed: Object.freeze({
    bladeHeight: 0.68,
    baseWidth: 0.10,
    lean: 0.17,
    windStrength: 0.16,
    tipGlow: 0.24,
    rootTint: 0.42,
    tipTint: 1.24,
  }),
  fescue: Object.freeze({
    bladeHeight: 0.42,
    baseWidth: 0.085,
    lean: 0.08,
    windStrength: 0.11,
    tipGlow: 0.12,
    rootTint: 0.50,
    tipTint: 1.14,
  }),
});

function hash01(n, salt = 0) {
  const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Build a single 3-segment tapered 3D grass blade (6 triangles, y in [0, height]). */
export function buildGrassBladeGeometry(height = GRASS_BLADE_HEIGHT, { baseWidth = 0.095, lean = 0.09 } = {}) {
  const safeHeight = Number.isFinite(height) && height > 0.05 ? height : GRASS_BLADE_HEIGHT;
  const safeWidth = Number.isFinite(baseWidth) && baseWidth > 0.01 ? baseWidth : 0.095;
  const safeLean = Number.isFinite(lean) ? lean : 0.09;
  const geo = new THREE.PlaneGeometry(safeWidth, safeHeight, 1, 3);
  geo.translate(0, safeHeight * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / safeHeight));
    const taper = 1 - Math.pow(t, 1.35) * 0.92;
    pos.setX(i, pos.getX(i) * taper);
    pos.setZ(i, t * t * safeLean);
  }
  geo.computeVertexNormals();
  return geo;
}

function insideCollider(x, z, colliders, pad = 0.45) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c) continue;
    if (Number.isFinite(c.maxY) && c.maxY <= 0.05) continue;
    if (x >= c.minX - pad && x <= c.maxX + pad && z >= c.minZ - pad && z <= c.maxZ + pad) {
      // Ignore elevated bridges/decks far above ground (maxY > 0.2 with minY > 0.5)
      if (Number.isFinite(c.minY) && c.minY > 0.6) continue;
      return true;
    }
  }
  return false;
}

function createGrassMaterial(uniforms) {
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
  });
  mat.customProgramCacheKey = () => 'grass-field-v3';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uMaxDist = uniforms.uMaxDist;
    shader.uniforms.uBladeHeight = uniforms.uBladeHeight;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uTipGlow = uniforms.uTipGlow;
    shader.uniforms.uRootTint = uniforms.uRootTint;
    shader.uniforms.uTipTint = uniforms.uTipTint;
    shader.uniforms.uPlayerPos = uniforms.uPlayerPos;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform float uMaxDist;
uniform float uBladeHeight;
uniform vec2 uWindDir;
uniform float uTipGlow;
uniform vec3 uPlayerPos;
varying float vGrassH;
varying float vTipSun;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float gh = clamp(position.y / max(uBladeHeight, 0.01), 0.0, 1.0);
vGrassH = gh;
vTipSun = pow(gh, 1.5) * uTipGlow;
#ifdef USE_INSTANCING
  vec3 bladeBase = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float distCam = length(bladeBase.xz - uPlayerPos.xz);
  float distFade = 1.0 - smoothstep(uMaxDist * 0.72, max(uMaxDist, 0.01), distCam);
  transformed *= distFade;
  float wave = sin(dot(bladeBase.xz, uWindDir) * 0.22 - uTime * 2.25);
  float flutter = 0.42 * cos(uTime * 3.1 + bladeBase.x * 0.68 - bladeBase.z * 0.52);
  float gust = wave + flutter;
  vec2 worldDisp = (uWindDir * gust + vec2(-uWindDir.y, uWindDir.x) * (flutter * 0.35)) * (uWindStrength * gh * gh);
  vec2 fromPlayer = bladeBase.xz - uPlayerPos.xz;
  float dPlayer = length(fromPlayer);
  float push = (1.0 - smoothstep(0.25, 1.75, dPlayer)) * step(0.001, dPlayer) * (gh * gh);
  worldDisp += (fromPlayer / max(dPlayer, 0.001)) * (push * 0.42);
  vec2 ax = instanceMatrix[0].xz;
  vec2 az = instanceMatrix[2].xz;
  transformed.x += dot(worldDisp, ax) / max(0.01, dot(ax, ax));
  transformed.z += dot(worldDisp, az) / max(0.01, dot(az, az));
  transformed.y -= abs(gust) * uWindStrength * 0.11 * gh * gh + push * 0.14;
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uRootTint;
uniform float uTipTint;
varying float vGrassH;
varying float vTipSun;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb *= mix(uRootTint, uTipTint, vGrassH);
diffuseColor.rgb += vec3(0.18, 0.22, 0.06) * vTipSun;`
      );
  };
  return mat;
}

/**
 * Scatter wind-animated, foot-bending instanced grass blades on grass-eligible ground.
 * @returns {{ mesh: THREE.InstancedMesh, placed: number, capacity: number, species: object, uniforms: object, update: Function, setTier: Function, dispose: Function }}
 */
export function createGrassField(scene, {
  tier = 'medium',
  species = null,
  bladeHeight = null,
  baseWidth = null,
  lean = null,
  tipGlow = null,
  windDir = null,
  bounds = 100,
  colliders = [],
  isGrass = null,
  heightAt = null,
  palette = null,
  windStrength = null,
  seed = 19,
  onTierChange = null,
} = {}) {
  const sp = typeof species === 'string'
    ? (GRASS_SPECIES[species] || GRASS_SPECIES.ryegrass)
    : (species || GRASS_SPECIES.ryegrass);
  const resolvedHeight = Number.isFinite(bladeHeight) && bladeHeight > 0.05 ? bladeHeight : sp.bladeHeight;
  const resolvedWidth = Number.isFinite(baseWidth) && baseWidth > 0.01 ? baseWidth : sp.baseWidth;
  const resolvedLean = Number.isFinite(lean) ? lean : sp.lean;
  const resolvedWind = Number.isFinite(windStrength) ? windStrength : sp.windStrength;
  const resolvedTipGlow = Number.isFinite(tipGlow) ? tipGlow : sp.tipGlow;

  const highCfg = GRASS_TIERS.high;
  const capacity = highCfg.count;
  const tierCfg = GRASS_TIERS[tier] || GRASS_TIERS.medium;
  const bladeColors = palette || [
    [0.19, 0.46, 0.15],
    [0.31, 0.61, 0.21],
  ];
  const [c0, c1] = bladeColors;

  const geo = buildGrassBladeGeometry(resolvedHeight, { baseWidth: resolvedWidth, lean: resolvedLean });
  const wDir = Array.isArray(windDir) && windDir.length >= 2
    ? new THREE.Vector2(windDir[0], windDir[1]).normalize()
    : new THREE.Vector2(0.86, 0.51).normalize();
  const uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: resolvedWind },
    uMaxDist: { value: tierCfg.maxDist },
    uBladeHeight: { value: resolvedHeight },
    uWindDir: { value: wDir },
    uTipGlow: { value: resolvedTipGlow },
    uRootTint: { value: sp.rootTint },
    uTipTint: { value: sp.tipTint },
    uPlayerPos: { value: new THREE.Vector3() },
  };
  const mat = createGrassMaterial(uniforms);
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.name = 'grass-field';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = false;
  mesh.castShadow = false;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const safeBounds = Number.isFinite(bounds) && bounds > 0 ? bounds : 0;
  let placed = 0;
  const maxAttempts = capacity * 10;

  for (let attempt = 0; safeBounds > 0 && attempt < maxAttempts && placed < capacity; attempt++) {
    const x = (hash01(attempt, seed) * 2 - 1) * safeBounds;
    const z = (hash01(attempt, seed + 7) * 2 - 1) * safeBounds;
    if (isGrass && !isGrass(x, z)) continue;
    if (insideCollider(x, z, colliders)) continue;
    const rootY = heightAt ? heightAt(x, z) : 0;
    if (!Number.isFinite(rootY) || rootY < -0.05) continue;

    // Group blades slightly into natural 2-blade tufts for lush density
    const tuftCount = 1 + (attempt % 3 === 0 ? 1 : 0);
    for (let k = 0; k < tuftCount && placed < capacity; k++) {
      const ox = k === 0 ? 0 : (hash01(placed, seed + 13) - 0.5) * 0.28;
      const oz = k === 0 ? 0 : (hash01(placed, seed + 19) - 0.5) * 0.28;
      const bx = x + ox;
      const bz = z + oz;
      let by = rootY;
      if (k > 0) {
        if (Math.abs(bx) > safeBounds || Math.abs(bz) > safeBounds) continue;
        if (isGrass && !isGrass(bx, bz)) continue;
        if (insideCollider(bx, bz, colliders)) continue;
        by = heightAt ? heightAt(bx, bz) : 0;
        if (!Number.isFinite(by) || by < -0.05) continue;
      }
      const yaw = hash01(placed, seed + 23) * Math.PI * 2;
      const hScale = 0.78 + hash01(placed, seed + 29) * 0.62;
      const wScale = 0.85 + hash01(placed, seed + 31) * 0.4;
      dummy.position.set(bx, by, bz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(wScale, hScale, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);

      const mixT = hash01(placed, seed + 37);
      col.setRGB(
        c0[0] + (c1[0] - c0[0]) * mixT,
        c0[1] + (c1[1] - c0[1]) * mixT,
        c0[2] + (c1[2] - c0[2]) * mixT
      );
      mesh.setColorAt(placed, col);
      placed++;
    }
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const setTier = (nextTier) => {
    const cfg = GRASS_TIERS[nextTier] || GRASS_TIERS.medium;
    const active = Math.min(placed, cfg.count);
    mesh.count = active;
    mesh.visible = active > 0;
    uniforms.uMaxDist.value = cfg.maxDist;
    onTierChange?.(nextTier);
  };
  setTier(tier);
  scene.add(mesh);

  const update = (dt, focusPos = null) => {
    if (!mesh.visible) return;
    uniforms.uTime.value += Math.min(0.05, Math.max(0, dt || 0));
    if (focusPos && Number.isFinite(focusPos.x) && Number.isFinite(focusPos.z)) {
      uniforms.uPlayerPos.value.set(focusPos.x, focusPos.y || 0, focusPos.z);
    }
  };

  const dispose = () => {
    scene.remove(mesh);
    geo.dispose();
    mat.dispose();
  };

  return {
    mesh,
    placed,
    capacity,
    species: {
      bladeHeight: resolvedHeight,
      baseWidth: resolvedWidth,
      lean: resolvedLean,
      windStrength: resolvedWind,
      tipGlow: resolvedTipGlow,
    },
    uniforms,
    update,
    setTier,
    dispose,
  };
}

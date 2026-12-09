import * as THREE from 'three';

// Lightweight, WebGL-safe instanced grass system (Three.js 0.160 compatible).
// Uses one InstancedMesh draw call, vertex-shader wind + player foot bending,
// root-to-tip ambient occlusion, and graphicsTier scaling (disabled on 'low').

export const GRASS_TIERS = Object.freeze({
  low: { count: 0, maxDist: 0 },
  medium: { count: 1400, maxDist: 28 },
  high: { count: 2800, maxDist: 42 },
});

export const GRASS_BLADE_HEIGHT = 0.52;

function hash01(n, salt = 0) {
  const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Build a single 3-segment tapered 3D grass blade (6 triangles, y in [0, GRASS_BLADE_HEIGHT]). */
export function buildGrassBladeGeometry(height = GRASS_BLADE_HEIGHT) {
  const baseWidth = 0.095;
  const geo = new THREE.PlaneGeometry(baseWidth, height, 1, 3);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / height));
    const taper = 1 - Math.pow(t, 1.35) * 0.92;
    pos.setX(i, pos.getX(i) * taper);
    pos.setZ(i, t * t * 0.09);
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
  mat.customProgramCacheKey = () => 'grass-field-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uMaxDist = uniforms.uMaxDist;
    shader.uniforms.uBladeHeight = uniforms.uBladeHeight;
    shader.uniforms.uPlayerPos = uniforms.uPlayerPos;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform float uMaxDist;
uniform float uBladeHeight;
uniform vec3 uPlayerPos;
varying float vGrassH;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float gh = clamp(position.y / max(uBladeHeight, 0.01), 0.0, 1.0);
vGrassH = gh;
#ifdef USE_INSTANCING
  vec3 bladeBase = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float distCam = length(bladeBase.xz - uPlayerPos.xz);
  float distFade = 1.0 - smoothstep(uMaxDist * 0.72, max(uMaxDist, 0.01), distCam);
  transformed *= distFade;
  float gust = sin(uTime * 1.9 + bladeBase.x * 0.35 + bladeBase.z * 0.27)
    + 0.45 * cos(uTime * 3.1 + bladeBase.x * 0.7 - bladeBase.z * 0.5);
  vec2 worldDisp = vec2(gust, gust * 0.55) * (uWindStrength * gh * gh);
  vec2 fromPlayer = bladeBase.xz - uPlayerPos.xz;
  float dPlayer = length(fromPlayer);
  float push = (1.0 - smoothstep(0.25, 1.75, dPlayer)) * step(0.001, dPlayer) * (gh * gh);
  worldDisp += (fromPlayer / max(dPlayer, 0.001)) * (push * 0.42);
  vec2 ax = instanceMatrix[0].xz;
  vec2 az = instanceMatrix[2].xz;
  transformed.x += dot(worldDisp, ax) / max(0.01, dot(ax, ax));
  transformed.z += dot(worldDisp, az) / max(0.01, dot(az, az));
  transformed.y -= push * 0.14;
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vGrassH;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb *= mix(0.46, 1.18, vGrassH);`
      );
  };
  return mat;
}

/**
 * Scatter wind-animated, foot-bending instanced grass blades on grass-eligible ground.
 * @returns {{ mesh: THREE.InstancedMesh, capacity: number, uniforms: object, update: Function, setTier: Function, dispose: Function } | null}
 */
export function createGrassField(scene, {
  tier = 'medium',
  bounds = 100,
  colliders = [],
  isGrass = null,
  heightAt = null,
  palette = null,
  windStrength = 0.13,
  seed = 19,
} = {}) {
  const highCfg = GRASS_TIERS.high;
  const capacity = highCfg.count;
  const tierCfg = GRASS_TIERS[tier] || GRASS_TIERS.medium;
  const bladeColors = palette || [
    [0.19, 0.46, 0.15],
    [0.31, 0.61, 0.21],
  ];
  const [c0, c1] = bladeColors;

  const geo = buildGrassBladeGeometry(GRASS_BLADE_HEIGHT);
  const uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: windStrength },
    uMaxDist: { value: tierCfg.maxDist },
    uBladeHeight: { value: GRASS_BLADE_HEIGHT },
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

  return { mesh, placed, capacity, uniforms, update, setTier, dispose };
}

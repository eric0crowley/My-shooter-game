import * as THREE from 'three';

// GrassSystem v2 (Three.js 0.160.1 WebGL2-safe, clean-room port of tiled LOD + interaction).
// Features:
//  - Backlit subsurface scattering (SSS), wind waves, and wetness sheen (`uWetness`)
//  - 256x256 real-time `uInteractionMap` trampling & decay around player/actors
//  - 512x512 baked `uGrassMap`, `uColorMap`, and `uHeightMap` ([-16, +48] m RG16)
//  - Camera-relative 4-tier LOD tile pool (`tileGroup`) with frustum culling (<= 31 tiles, <= 32 draws)
//  - `low` tier completely disabled (0 draws, 0 texture uploads), full `dispose()`

export const GRASS_TIERS = Object.freeze({
  low: { count: 0, maxDist: 0, tileDist: 0 },
  medium: { count: 1400, maxDist: 28, tileDist: 44 },
  high: { count: 2800, maxDist: 42, tileDist: 62 },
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

const TILE_LOD_CONFIGS = Object.freeze({
  medium: [
    { dist: 0.34, density: 260, segs: 3 },
    { dist: 0.60, density: 130, segs: 2 },
    { dist: 0.84, density: 60, segs: 2 },
    { dist: 1.0, density: 28, segs: 1 },
  ],
  high: [
    { dist: 0.35, density: 480, segs: 3 },
    { dist: 0.62, density: 240, segs: 3 },
    { dist: 0.85, density: 105, segs: 2 },
    { dist: 1.0, density: 42, segs: 1 },
  ],
});

const HEIGHT_MIN = -16.0;
const HEIGHT_SPAN = 64.0;
const MAX_VISIBLE_TILES = 31;

function hash01(n, salt = 0) {
  const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Build a single 3-segment tapered 3D grass blade (6 triangles, y in [0, height]). */
export function buildGrassBladeGeometry(height = GRASS_BLADE_HEIGHT, { baseWidth = 0.095, lean = 0.09, segments = 3 } = {}) {
  const safeHeight = Number.isFinite(height) && height > 0.05 ? height : GRASS_BLADE_HEIGHT;
  const safeWidth = Number.isFinite(baseWidth) && baseWidth > 0.01 ? baseWidth : 0.095;
  const safeLean = Number.isFinite(lean) ? lean : 0.09;
  const segs = Math.max(1, Math.min(5, Math.round(segments || 3)));
  const geo = new THREE.PlaneGeometry(safeWidth, safeHeight, 1, segs);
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
      if (Number.isFinite(c.minY) && c.minY > 0.6) continue;
      return true;
    }
  }
  return false;
}

function createInteractionTexture(size = 256) {
  const buf = new Uint8Array(size * size * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 128;
    buf[i + 1] = 128;
    buf[i + 2] = 0;
    buf[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { tex, buf, size };
}

function createPlaceholderMap(r, g, b, a) {
  const buf = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(buf, 1, 1, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function bakeWorldMaps({ size = 512, mapSpan, colliders, isGrass, heightAt, palette }) {
  const count = size * size;
  const grassBuf = new Uint8Array(count * 4);
  const colorBuf = new Uint8Array(count * 4);
  const heightBuf = new Uint8Array(count * 4);
  const colMask = new Uint8Array(count);

  const half = mapSpan * 0.5;
  const pad = 0.45;
  // Pre-rasterize collider footprints in O(sum collider texel area) instead of O(size^2 * colliders).
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c) continue;
    if (Number.isFinite(c.maxY) && c.maxY <= 0.05) continue;
    if (Number.isFinite(c.minY) && c.minY > 0.6) continue;
    const x0 = Math.max(0, Math.floor(((c.minX - pad + half) / mapSpan) * size));
    const x1 = Math.min(size - 1, Math.ceil(((c.maxX + pad + half) / mapSpan) * size));
    const z0 = Math.max(0, Math.floor(((c.minZ - pad + half) / mapSpan) * size));
    const z1 = Math.min(size - 1, Math.ceil(((c.maxZ + pad + half) / mapSpan) * size));
    for (let pz = z0; pz <= z1; pz++) {
      const row = pz * size;
      for (let px = x0; px <= x1; px++) colMask[row + px] = 1;
    }
  }

  const [c0, c1] = palette;
  const invSize = 1 / size;
  for (let pz = 0; pz < size; pz++) {
    const wz = ((pz + 0.5) * invSize - 0.5) * mapSpan;
    const row = pz * size;
    for (let px = 0; px < size; px++) {
      const wx = ((px + 0.5) * invSize - 0.5) * mapSpan;
      const idx = row + px;
      const o = idx * 4;
      const blocked = colMask[idx] !== 0;
      const eligible = !blocked && (!isGrass || isGrass(wx, wz));
      const hRaw = heightAt ? heightAt(wx, wz) : 0;
      const hOk = Number.isFinite(hRaw) && hRaw >= -0.05;
      const density = eligible && hOk ? (210 + Math.floor(hash01(idx, 11) * 45)) : 0;
      const hScale = eligible && hOk ? (150 + Math.floor(hash01(idx, 23) * 105)) : 0;

      grassBuf[o] = density;
      grassBuf[o + 1] = hScale;
      grassBuf[o + 2] = 0;
      grassBuf[o + 3] = 255;

      const mixT = hash01(idx, 37);
      colorBuf[o] = Math.max(0, Math.min(255, Math.round((c0[0] + (c1[0] - c0[0]) * mixT) * 255)));
      colorBuf[o + 1] = Math.max(0, Math.min(255, Math.round((c0[1] + (c1[1] - c0[1]) * mixT) * 255)));
      colorBuf[o + 2] = Math.max(0, Math.min(255, Math.round((c0[2] + (c1[2] - c0[2]) * mixT) * 255)));
      colorBuf[o + 3] = 255;

      const clampedH = Number.isFinite(hRaw) ? Math.max(HEIGHT_MIN, Math.min(HEIGHT_MIN + HEIGHT_SPAN, hRaw)) : 0;
      const hNorm = (clampedH - HEIGHT_MIN) / HEIGHT_SPAN;
      const scaled = hNorm * 255;
      const hi = Math.floor(scaled);
      const lo = Math.floor((scaled - hi) * 255);
      heightBuf[o] = hi;
      heightBuf[o + 1] = lo;
      heightBuf[o + 2] = 0;
      heightBuf[o + 3] = 255;
    }
  }

  const grassMap = new THREE.DataTexture(grassBuf, size, size, THREE.RGBAFormat);
  grassMap.wrapS = grassMap.wrapT = THREE.ClampToEdgeWrapping;
  grassMap.magFilter = grassMap.minFilter = THREE.LinearFilter;
  grassMap.generateMipmaps = false;
  grassMap.needsUpdate = true;

  const colorMap = new THREE.DataTexture(colorBuf, size, size, THREE.RGBAFormat);
  colorMap.wrapS = colorMap.wrapT = THREE.ClampToEdgeWrapping;
  colorMap.magFilter = colorMap.minFilter = THREE.LinearFilter;
  colorMap.generateMipmaps = false;
  colorMap.needsUpdate = true;

  const heightMap = new THREE.DataTexture(heightBuf, size, size, THREE.RGBAFormat);
  heightMap.wrapS = heightMap.wrapT = THREE.ClampToEdgeWrapping;
  heightMap.magFilter = heightMap.minFilter = THREE.NearestFilter;
  heightMap.generateMipmaps = false;
  heightMap.needsUpdate = true;

  return { grassMap, colorMap, heightMap };
}

function createGrassMaterial(uniforms, { tiled = false } = {}) {
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
  });
  mat.customProgramCacheKey = () => (tiled ? 'grass-field-v4-tiled' : 'grass-field-v4');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uMaxDist = uniforms.uMaxDist;
    shader.uniforms.uTileMaxDist = uniforms.uTileMaxDist;
    shader.uniforms.uBladeHeight = uniforms.uBladeHeight;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uTipGlow = uniforms.uTipGlow;
    shader.uniforms.uRootTint = uniforms.uRootTint;
    shader.uniforms.uTipTint = uniforms.uTipTint;
    shader.uniforms.uPlayerPos = uniforms.uPlayerPos;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uInteractionMap = uniforms.uInteractionMap;
    shader.uniforms.uInterCenter = uniforms.uInterCenter;
    shader.uniforms.uInterCoverage = uniforms.uInterCoverage;
    shader.uniforms.uGrassMap = uniforms.uGrassMap;
    shader.uniforms.uColorMap = uniforms.uColorMap;
    shader.uniforms.uHeightMap = uniforms.uHeightMap;
    shader.uniforms.uMapSpan = uniforms.uMapSpan;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform float uMaxDist;
uniform float uTileMaxDist;
uniform float uBladeHeight;
uniform vec2 uWindDir;
uniform float uTipGlow;
uniform vec3 uPlayerPos;
uniform vec3 uSunDir;
uniform sampler2D uInteractionMap;
uniform vec2 uInterCenter;
uniform float uInterCoverage;
uniform sampler2D uGrassMap;
uniform sampler2D uColorMap;
uniform sampler2D uHeightMap;
uniform float uMapSpan;
varying float vGrassH;
varying float vTipSun;
varying float vBacklitSSS;
${tiled ? 'attribute vec3 aOffset;\nattribute float aPhase;\nvarying vec3 vTileColor;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        tiled
          ? `#include <begin_vertex>
float gh = clamp(position.y / max(uBladeHeight, 0.01), 0.0, 1.0);
vGrassH = gh;
vTipSun = pow(gh, 1.5) * uTipGlow;
vec3 tileOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
float wx = tileOrigin.x + aOffset.x;
float wz = tileOrigin.z + aOffset.y;
vec2 mapUV = vec2(wx, wz) / max(uMapSpan, 1.0) + 0.5;
vec2 clampedUV = clamp(mapUV, 0.001, 0.999);
vec4 gSample = texture2D(uGrassMap, clampedUV);
float inSpan = step(0.0, mapUV.x) * step(mapUV.x, 1.0) * step(0.0, mapUV.y) * step(mapUV.y, 1.0);
float randThresh = fract(sin(dot(vec2(wx, wz), vec2(12.9898, 78.233))) * 43758.5453);
float alive = step(randThresh, gSample.r) * inSpan;
float camDist = length(vec2(wx - uPlayerPos.x, wz - uPlayerPos.z));
float distFade = (1.0 - smoothstep(uTileMaxDist * 0.72, max(uTileMaxDist, 0.01), camDist)) * alive;
float yaw = aPhase * 6.2831853;
float cy = cos(yaw);
float sy = sin(yaw);
float sScale = (0.78 + 0.55 * aOffset.z) * (0.65 + 0.55 * gSample.g);
transformed.x *= (0.85 + 0.32 * aOffset.z) * distFade;
transformed.y *= sScale * distFade;
transformed.z *= distFade;
vec3 rot = vec3(
  transformed.x * cy - transformed.z * sy,
  transformed.y,
  transformed.x * sy + transformed.z * cy
);
float wave = sin(dot(vec2(wx, wz), uWindDir) * 0.22 - uTime * 2.25);
float flutter = 0.42 * cos(uTime * 3.1 + wx * 0.68 - wz * 0.52);
float gust = wave + flutter;
vec2 worldDisp = (uWindDir * gust + vec2(-uWindDir.y, uWindDir.x) * (flutter * 0.35)) * (uWindStrength * gh * gh);
vec2 fromPlayer = vec2(wx, wz) - uPlayerPos.xz;
float dPlayer = length(fromPlayer);
float push = (1.0 - smoothstep(0.25, 1.75, dPlayer)) * step(0.001, dPlayer) * (gh * gh);
worldDisp += (fromPlayer / max(dPlayer, 0.001)) * (push * 0.42);
vec2 iUV = (vec2(wx, wz) - uInterCenter) / max(uInterCoverage, 1.0) + 0.5;
if (iUV.x > 0.01 && iUV.x < 0.99 && iUV.y > 0.01 && iUV.y < 0.99) {
  vec4 inter = texture2D(uInteractionMap, iUV);
  float crush = inter.b;
  if (crush > 0.01) {
    vec2 pushDir = normalize(inter.rg * 2.0 - 1.0 + vec2(0.0001));
    worldDisp += pushDir * (crush * 0.58 * gh);
    rot.y *= (1.0 - crush * 0.52);
  }
}
vec4 hTex = texture2D(uHeightMap, clampedUV);
float groundY = (hTex.r + hTex.g / 255.0) * ${HEIGHT_SPAN.toFixed(1)} + (${HEIGHT_MIN.toFixed(1)});
rot.x += aOffset.x + worldDisp.x;
rot.z += aOffset.y + worldDisp.y;
rot.y += groundY - abs(gust) * uWindStrength * 0.11 * gh * gh - push * 0.14;
transformed = rot;
vec3 worldBlade = tileOrigin + transformed;
vec3 viewDir = normalize(worldBlade - cameraPosition);
vBacklitSSS = pow(max(dot(viewDir, -normalize(uSunDir)), 0.0), 2.2) * pow(gh, 1.35);
vTileColor = texture2D(uColorMap, clampedUV).rgb;`
          : `#include <begin_vertex>
float gh = clamp(position.y / max(uBladeHeight, 0.01), 0.0, 1.0);
vGrassH = gh;
vTipSun = pow(gh, 1.5) * uTipGlow;
vBacklitSSS = 0.0;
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
  vec2 iUV = (bladeBase.xz - uInterCenter) / max(uInterCoverage, 1.0) + 0.5;
  float crushY = 1.0;
  if (iUV.x > 0.01 && iUV.x < 0.99 && iUV.y > 0.01 && iUV.y < 0.99) {
    vec4 inter = texture2D(uInteractionMap, iUV);
    float crush = inter.b;
    if (crush > 0.01) {
      vec2 pushDir = normalize(inter.rg * 2.0 - 1.0 + vec2(0.0001));
      worldDisp += pushDir * (crush * 0.55 * gh);
      crushY = 1.0 - crush * 0.5;
    }
  }
  vec2 ax = instanceMatrix[0].xz;
  vec2 az = instanceMatrix[2].xz;
  transformed.x += dot(worldDisp, ax) / max(0.01, dot(ax, ax));
  transformed.z += dot(worldDisp, az) / max(0.01, dot(az, az));
  transformed.y = transformed.y * crushY - abs(gust) * uWindStrength * 0.11 * gh * gh - push * 0.14;
  vec3 viewDir = normalize(bladeBase - cameraPosition);
  vBacklitSSS = pow(max(dot(viewDir, -normalize(uSunDir)), 0.0), 2.2) * pow(gh, 1.35);
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uRootTint;
uniform float uTipTint;
uniform float uTipGlow;
uniform float uWetness;
varying float vGrassH;
varying float vTipSun;
varying float vBacklitSSS;
${tiled ? 'varying vec3 vTileColor;' : ''}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${tiled ? 'diffuseColor.rgb *= vTileColor;' : ''}
diffuseColor.rgb *= mix(uRootTint, uTipTint, vGrassH);
diffuseColor.rgb *= mix(1.0, 0.72, uWetness);
diffuseColor.rgb += vec3(0.18, 0.22, 0.06) * vTipSun;
diffuseColor.rgb += vec3(0.38, 0.44, 0.14) * vBacklitSSS * (0.35 + uTipGlow * 1.6);
diffuseColor.rgb += vec3(0.55, 0.62, 0.68) * (uWetness * pow(vGrassH, 2.0) * 0.20);`
      );
  };
  return mat;
}

function buildTileTemplate(tileSize, bladeHeight, baseWidth, lean, lodIdx, density, segs, seed) {
  const bladeGeo = buildGrassBladeGeometry(bladeHeight, { baseWidth, lean, segments: segs });
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = bladeGeo.index;
  geo.attributes.position = bladeGeo.attributes.position;
  geo.attributes.normal = bladeGeo.attributes.normal;
  geo.attributes.uv = bladeGeo.attributes.uv;

  const offsets = new Float32Array(density * 3);
  const phases = new Float32Array(density);
  for (let i = 0; i < density; i++) {
    const k = i + lodIdx * 1009;
    offsets[i * 3] = (hash01(k, seed + 51) - 0.5) * tileSize;
    offsets[i * 3 + 1] = (hash01(k, seed + 59) - 0.5) * tileSize;
    offsets[i * 3 + 2] = hash01(k, seed + 67);
    phases[i] = hash01(k, seed + 73);
  }

  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.instanceCount = density;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), tileSize * 0.85);
  return geo;
}

/**
 * Scatter wind-animated, foot-bending instanced grass blades on grass-eligible ground.
 * On large/tiled maps (`tiled: true`), also runs camera-relative 4-LOD frustum-culled tiles
 * backed by 512x512 GrassMap/ColorMap/HeightMap and 256x256 InteractionMap.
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
  sunDir = null,
  tiled = false,
  tileSize = 18,
  densityScale = 1,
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

  const scale = Number.isFinite(densityScale) && densityScale > 0 ? Math.min(1, densityScale) : 1;
  const highCfg = GRASS_TIERS.high;
  const capacity = Math.round(highCfg.count * scale);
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
  const sDir = Array.isArray(sunDir) && sunDir.length >= 3
    ? new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize()
    : new THREE.Vector3(0.45, 0.55, 0.35).normalize();

  const safeBounds = Number.isFinite(bounds) && bounds > 0 ? bounds : 0;
  const mapSpan = Math.max(20, safeBounds * 2);
  const interCoverage = safeBounds > 64 ? 256 : 128;
  const interaction = createInteractionTexture(256);

  const useTiled = Boolean(tiled && safeBounds > 0);
  const bakedMaps = useTiled
    ? bakeWorldMaps({ size: 512, mapSpan, colliders, isGrass, heightAt, palette: bladeColors })
    : {
      grassMap: createPlaceholderMap(255, 255, 0, 255),
      colorMap: createPlaceholderMap(255, 255, 255, 255),
      heightMap: createPlaceholderMap(64, 0, 0, 255),
    };

  const uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: resolvedWind },
    uMaxDist: { value: tierCfg.maxDist },
    uTileMaxDist: { value: tierCfg.tileDist },
    uBladeHeight: { value: resolvedHeight },
    uWindDir: { value: wDir },
    uTipGlow: { value: resolvedTipGlow },
    uRootTint: { value: sp.rootTint },
    uTipTint: { value: sp.tipTint },
    uPlayerPos: { value: new THREE.Vector3() },
    uSunDir: { value: sDir },
    uWetness: { value: 0 },
    uInteractionMap: { value: interaction.tex },
    uInterCenter: { value: new THREE.Vector2(0, 0) },
    uInterCoverage: { value: interCoverage },
    uGrassMap: { value: bakedMaps.grassMap },
    uColorMap: { value: bakedMaps.colorMap },
    uHeightMap: { value: bakedMaps.heightMap },
    uMapSpan: { value: mapSpan },
  };

  const mat = createGrassMaterial(uniforms, { tiled: false });
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.name = 'grass-field';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = false;
  mesh.castShadow = false;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let placed = 0;
  const maxAttempts = capacity * 10;

  for (let attempt = 0; safeBounds > 0 && attempt < maxAttempts && placed < capacity; attempt++) {
    const x = (hash01(attempt, seed) * 2 - 1) * safeBounds;
    const z = (hash01(attempt, seed + 7) * 2 - 1) * safeBounds;
    if (isGrass && !isGrass(x, z)) continue;
    if (insideCollider(x, z, colliders)) continue;
    const rootY = heightAt ? heightAt(x, z) : 0;
    if (!Number.isFinite(rootY) || rootY < -0.05) continue;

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
  scene.add(mesh);

  // Camera-relative 4-tier LOD tile pool (enabled for tiled maps on medium/high).
  let currentTier = tier in GRASS_TIERS ? tier : 'medium';
  let tileMat = null;
  let tileGroup = null;
  const tileTemplates = new Map();
  const tiles = [];
  const frustum = new THREE.Frustum();
  const projMatrix = new THREE.Matrix4();
  let visibleTiles = 0;
  let visibleBlades = 0;

  const ensureTilePool = (targetTier) => {
    if (!useTiled) return;
    const lods = TILE_LOD_CONFIGS[targetTier];
    if (!lods) {
      if (tileGroup) tileGroup.visible = false;
      for (const t of tiles) t.mesh.visible = false;
      visibleTiles = 0;
      visibleBlades = 0;
      return;
    }
    if (!tileMat) tileMat = createGrassMaterial(uniforms, { tiled: true });
    if (!tileGroup) {
      tileGroup = new THREE.Group();
      tileGroup.name = 'grass-tile-field';
      scene.add(tileGroup);
    }
    tileGroup.visible = true;

    const maxDist = GRASS_TIERS[targetTier].tileDist;
    const gridRadius = Math.ceil(maxDist / tileSize);
    const needed = (gridRadius * 2 + 1) * (gridRadius * 2 + 1);
    const defaultSpec = lods[lods.length - 1];
    const defaultKey = `${targetTier}-${lods.length - 1}`;
    if (!tileTemplates.has(defaultKey)) {
      tileTemplates.set(
        defaultKey,
        buildTileTemplate(tileSize, resolvedHeight, resolvedWidth, resolvedLean, lods.length - 1, defaultSpec.density, defaultSpec.segs, seed)
      );
    }
    const defaultGeo = tileTemplates.get(defaultKey);

    if (tiles.length !== needed) {
      for (const t of tiles) tileGroup.remove(t.mesh);
      tiles.length = 0;
      for (let gz = -gridRadius; gz <= gridRadius; gz++) {
        for (let gx = -gridRadius; gx <= gridRadius; gx++) {
          const tm = new THREE.Mesh(defaultGeo, tileMat);
          tm.frustumCulled = false;
          tm.matrixAutoUpdate = false;
          tm.visible = false;
          tileGroup.add(tm);
          tiles.push({ gx, gz, mesh: tm, sphere: new THREE.Sphere(new THREE.Vector3(), tileSize * 0.85) });
        }
      }
    }
  };

  let interDirty = false;
  let interHasActive = false;
  const stampInteraction = (worldX, worldZ, dirX = 0, dirZ = 1, radius = 1.4, strength = 0.95) => {
    if (currentTier === 'low' || !Number.isFinite(worldX) || !Number.isFinite(worldZ)) return;
    const half = interCoverage * 0.5;
    const u = (worldX - uniforms.uInterCenter.value.x + half) / interCoverage;
    const v = (worldZ - uniforms.uInterCenter.value.y + half) / interCoverage;
    if (u < 0 || u > 1 || v < 0 || v > 1) return;

    const size = interaction.size;
    const pxCenter = Math.floor(u * size);
    const pyCenter = Math.floor(v * size);
    const radPx = Math.max(2, Math.ceil((radius / interCoverage) * size));
    const len = Math.hypot(dirX, dirZ);
    const nx = len > 1e-4 ? dirX / len : 0;
    const nz = len > 1e-4 ? dirZ / len : 1;
    const encX = Math.round((nx * 0.5 + 0.5) * 255);
    const encZ = Math.round((nz * 0.5 + 0.5) * 255);
    const buf = interaction.buf;

    for (let dy = -radPx; dy <= radPx; dy++) {
      const py = pyCenter + dy;
      if (py < 0 || py >= size) continue;
      for (let dx = -radPx; dx <= radPx; dx++) {
        const px = pxCenter + dx;
        if (px < 0 || px >= size) continue;
        const d = Math.hypot(dx, dy) / radPx;
        if (d > 1) continue;
        const falloff = (1 - d * d) * strength;
        const idx = (py * size + px) * 4;
        const cur = buf[idx + 2] / 255;
        if (falloff > cur) {
          buf[idx] = encX;
          buf[idx + 1] = encZ;
          buf[idx + 2] = Math.min(255, Math.round(falloff * 255));
          interDirty = true;
          interHasActive = true;
        }
      }
    }
  };

  const setTier = (nextTier) => {
    currentTier = nextTier in GRASS_TIERS ? nextTier : 'medium';
    const cfg = GRASS_TIERS[currentTier];
    const active = Math.min(placed, Math.round(cfg.count * scale));
    mesh.count = active;
    mesh.visible = active > 0;
    uniforms.uMaxDist.value = cfg.maxDist;
    uniforms.uTileMaxDist.value = cfg.tileDist;
    ensureTilePool(currentTier);
    onTierChange?.(currentTier);
  };
  setTier(tier);

  let prevFocusX = NaN;
  let prevFocusZ = NaN;

  const update = (dt, focusPos = null, extra = null) => {
    if (currentTier === 'low' || (!mesh.visible && (!tileGroup || !tileGroup.visible))) return;
    uniforms.uTime.value += Math.min(0.05, Math.max(0, dt || 0));

    const fx = focusPos && Number.isFinite(focusPos.x) ? focusPos.x : uniforms.uPlayerPos.value.x;
    const fy = focusPos && Number.isFinite(focusPos.y) ? focusPos.y : uniforms.uPlayerPos.value.y;
    const fz = focusPos && Number.isFinite(focusPos.z) ? focusPos.z : uniforms.uPlayerPos.value.z;
    if (focusPos && Number.isFinite(focusPos.x) && Number.isFinite(focusPos.z)) {
      uniforms.uPlayerPos.value.set(fx, fy, fz);
      if (Number.isFinite(prevFocusX) && Number.isFinite(prevFocusZ)) {
        const mdx = fx - prevFocusX;
        const mdz = fz - prevFocusZ;
        if (mdx * mdx + mdz * mdz > 1e-4) {
          stampInteraction(fx, fz, mdx, mdz, 1.35, 0.88);
        }
      }
      prevFocusX = fx;
      prevFocusZ = fz;
    }

    if (interHasActive) {
      let anyLeft = false;
      const buf = interaction.buf;
      for (let i = 2; i < buf.length; i += 4) {
        if (buf[i] > 0) {
          const next = Math.max(0, Math.floor(buf[i] * 0.965) - 1);
          buf[i] = next;
          if (next > 0) anyLeft = true;
          interDirty = true;
        }
      }
      interHasActive = anyLeft;
    }

    const movers = extra?.movers;
    if (Array.isArray(movers)) {
      for (let i = 0; i < movers.length; i++) {
        const m = movers[i];
        if (!m) continue;
        stampInteraction(m.x, m.z, m.dx ?? 0, m.dz ?? 1, m.radius ?? 1.4, m.strength ?? 0.95);
      }
    }

    if (interDirty) {
      interaction.tex.needsUpdate = true;
      interDirty = false;
    }

    if (!useTiled || !tileGroup || !tileGroup.visible) return;
    const lods = TILE_LOD_CONFIGS[currentTier];
    if (!lods) return;

    const cam = extra?.camera;
    let useFrustum = false;
    if (cam && cam.projectionMatrix && cam.matrixWorldInverse) {
      projMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projMatrix);
      useFrustum = true;
    }

    const maxDist = uniforms.uTileMaxDist.value;
    const camTileX = Math.round(fx / tileSize);
    const camTileZ = Math.round(fz / tileSize);
    let countTiles = 0;
    let countBlades = 0;

    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      const wx = (camTileX + tile.gx) * tileSize;
      const wz = (camTileZ + tile.gz) * tileSize;
      const dist = Math.hypot(wx - fx, wz - fz);

      if (dist > maxDist + tileSize * 0.75 || countTiles >= MAX_VISIBLE_TILES) {
        tile.mesh.visible = false;
        continue;
      }
      if (Math.abs(wx) > safeBounds + tileSize * 0.6 || Math.abs(wz) > safeBounds + tileSize * 0.6) {
        tile.mesh.visible = false;
        continue;
      }
      if (useFrustum) {
        tile.sphere.center.set(wx, fy * 0.25, wz);
        if (!frustum.intersectsSphere(tile.sphere)) {
          tile.mesh.visible = false;
          continue;
        }
      }

      const normDist = dist / Math.max(1, maxDist);
      let lodIdx = lods.length - 1;
      for (let l = 0; l < lods.length; l++) {
        if (normDist <= lods[l].dist) {
          lodIdx = l;
          break;
        }
      }
      const spec = lods[lodIdx];
      const key = `${currentTier}-${lodIdx}`;
      let targetGeo = tileTemplates.get(key);
      if (!targetGeo) {
        targetGeo = buildTileTemplate(tileSize, resolvedHeight, resolvedWidth, resolvedLean, lodIdx, spec.density, spec.segs, seed);
        tileTemplates.set(key, targetGeo);
      }
      if (tile.mesh.geometry !== targetGeo) tile.mesh.geometry = targetGeo;
      tile.mesh.position.set(wx, 0, wz);
      tile.mesh.updateMatrix();
      tile.mesh.visible = true;
      countTiles++;
      countBlades += spec.density;
    }

    visibleTiles = countTiles;
    visibleBlades = countBlades;
  };

  const dispose = () => {
    scene.remove(mesh);
    geo.dispose();
    mat.dispose();
    if (tileGroup) {
      scene.remove(tileGroup);
      tiles.length = 0;
    }
    for (const tGeo of tileTemplates.values()) tGeo.dispose();
    tileTemplates.clear();
    tileMat?.dispose();
    interaction.tex.dispose();
    bakedMaps.grassMap.dispose();
    bakedMaps.colorMap.dispose();
    bakedMaps.heightMap.dispose();
  };

  return {
    mesh,
    tileGroup,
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
    maps: {
      interactionMap: interaction.tex,
      grassMap: bakedMaps.grassMap,
      colorMap: bakedMaps.colorMap,
      heightMap: bakedMaps.heightMap,
    },
    getStats: () => ({
      visibleTiles,
      visibleBlades,
      visibleDraws: (mesh.visible ? 1 : 0) + visibleTiles,
      tiled: useTiled,
    }),
    stampInteraction,
    update,
    setTier,
    dispose,
  };
}

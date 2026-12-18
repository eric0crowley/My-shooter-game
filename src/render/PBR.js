import * as THREE from 'three';

// v1.0 realistic surfaces (roadmap §5.1).
//
// • Poly Haven CC0 sets, pre-encoded to KTX2 by tools/build-textures.py:
//   colour = ETC1S (sRGB), normal = UASTC, ARM = ETC1S (AO / Rough / Metal).
//   On the GPU they stay block-compressed (ETC2/ASTC): ≈ 0.7 MB per 1K map
//   instead of 5.3 MB for a decoded JPG — 4–8× less memory on phones.
// • Low tier: 512 px colour + normal; Medium/High: 1024 px colour + normal + ARM.
// • World-projected UVs: the texture is mapped from world position along the
//   dominant axis of the surface normal (ONE sample per map, unlike
//   triplanar's three). Instanced, merged and stretched boxes therefore all
//   keep the same real-world texel density, so one material serves a whole map.
// • Anti-tiling: a cheap two-octave value noise (8–20 m) varies brightness.

// `mean` = linear mean albedo of the source texture. Textures are normalised by
// it, so the material colour IS the average surface colour and the texture only
// adds detail ('luma' sets: painted metals take their hue from the tint alone).
export const PBR_SETS = {
  sand: { metres: 4, roughness: 1, metalness: 0, macro: .22, mean: [.287, .158, .073] },
  plaster: { metres: 3, detail: .42, normalScale: .55, roughness: 1, metalness: 0, macro: .14, mean: [.203, .152, .086] },
  concrete: { metres: 3, roughness: 1, metalness: 0, macro: .16, mean: [.093, .094, .089] },
  asphalt: { metres: 4, roughness: 1, metalness: 0, macro: .18, mean: [.104, .103, .091] },
  rustmetal: { metres: 2.5, roughness: 1, metalness: .15, macro: .1, mean: [.162, .046, .026], luma: true },
  corrugated: { metres: 2, roughness: 1, metalness: .12, macro: .08, mean: [.099, .098, .083], luma: true },
  planks: { metres: 2, roughness: 1, metalness: 0, macro: .1, mean: [.081, .057, .044] },
  plate: { metres: 1.5, roughness: 1, metalness: .2, macro: .06, mean: [.049, .033, .012], luma: true },
};

export function pbrTierConfig(tier = 'medium') {
  if (tier === 'low') return { size: 512, maps: ['diff', 'nor'], anisotropy: 1 };
  if (tier === 'high') return { size: 1024, maps: ['diff', 'nor', 'arm'], anisotropy: 4 };
  return { size: 1024, maps: ['diff', 'nor', 'arm'], anisotropy: 2 };
}

const NOISE = /* glsl */`
float pbrHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float pbrNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pbrHash(i), pbrHash(i + vec2(1.0, 0.0)), f.x), mix(pbrHash(i + vec2(0.0, 1.0)), pbrHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

/** Patch a MeshStandardMaterial to use world-projected UVs (+ macro variation). */
export function applyWorldProjection(material, { metres = 3, macro = .15, detail = 1, mean = [.5, .5, .5], luma = false } = {}) {
  const uniforms = { uDetail: { value: detail }, uWorldTexScale: { value: 1 / metres }, uMacro: { value: macro }, uTexMean: { value: new THREE.Vector3(...mean) }, uLumaMode: { value: luma ? 1 : 0 } };
  material.userData.pbrUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWorldTexScale;\nvarying vec3 vPbrWorld;\nvarying vec3 vPbrLocal;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
      {
        vPbrLocal = position;
        vec4 wpP = vec4(transformed, 1.0);
        vec3 wnP = objectNormal;
        #ifdef USE_INSTANCING
          wpP = instanceMatrix * wpP; wnP = mat3(instanceMatrix) * wnP;
        #endif
        wpP = modelMatrix * wpP; wnP = mat3(modelMatrix) * wnP;
        vec3 anP = abs(wnP);
        vec2 wuv = anP.y > max(anP.x, anP.z) ? wpP.xz : (anP.x > anP.z ? vec2(wpP.z, wpP.y) : wpP.xy);
        wuv *= uWorldTexScale;
        #ifdef USE_MAP
          vMapUv = wuv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = wuv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = wuv;
        #endif
        #ifdef USE_METALNESSMAP
          vMetalnessMapUv = wuv;
        #endif
        #ifdef USE_AOMAP
          vAoMapUv = wuv;
        #endif
        vPbrWorld = wpP.xyz;
      }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDetail; uniform float uMacro;\nuniform vec3 uTexMean;\nuniform float uLumaMode;\nvarying vec3 vPbrWorld;\nvarying vec3 vPbrLocal;\n' + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
        if (uLumaMode > 0.5) {
          const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
          diffuseColor.rgb = diffuse * (dot(sampledDiffuseColor.rgb, LW) / max(dot(uTexMean, LW), 1e-3));
        } else {
          diffuseColor.rgb = mix(diffuse, diffuseColor.rgb / max(uTexMean, vec3(1e-3)), uDetail);
        }
      #endif
      {
        float mvP = pbrNoise(vPbrWorld.xz * .07 + vPbrWorld.y * .03) * .65 + pbrNoise(vPbrWorld.xz * .21 + 17.0) * .35;
        float boxBaseAo = smoothstep(-0.55, 0.25, vPbrLocal.y);
        float boxCornerAo = 1.0 - 0.10 * smoothstep(0.32, 0.50, abs(vPbrLocal.x)) * smoothstep(0.32, 0.50, abs(vPbrLocal.z));
        float boxEdgeWear = 1.0 + 0.045 * smoothstep(0.42, 0.50, vPbrLocal.y) * max(smoothstep(0.38, 0.50, abs(vPbrLocal.x)), smoothstep(0.38, 0.50, abs(vPbrLocal.z)));
        diffuseColor.rgb *= (1.0 + uMacro * (mvP * 2.0 - 1.0)) * mix(0.84, 1.0, boxBaseAo) * boxCornerAo * boxEdgeWear;
      }`);
  };
  material.customProgramCacheKey = () => 'pbr-world-v2';
  material.needsUpdate = true;
  return material;
}

/**
 * Texture/material cache for one scene. Works without a renderer (tests, or a
 * failed transcoder): materials then simply keep their flat colour.
 */
export class PBRLibrary {
  constructor({ renderer = null, assetUrl = (p) => p, tier = 'medium', loader = null } = {}) {
    this.renderer = renderer; this.assetUrl = assetUrl; this.tier = tier; this.cfg = pbrTierConfig(tier);
    this.textures = new Map(); this.resolvedTextures = new Set(); this.materials = new Map(); this.pending = [];
    this.loader = loader; this.ownsLoader = false; this.failed = false; this.disposed = false;
  }

  /** One shared KTX2Loader (a single transcoder worker pool) per library. */
  getLoader() {
    if (this.disposed) return Promise.resolve(null);
    if (this.loaderPromise) return this.loaderPromise;
    if (this.loader || !this.renderer) { this.loaderPromise = Promise.resolve(this.loader); return this.loaderPromise; }
    this.loaderPromise = import('three/examples/jsm/loaders/KTX2Loader.js').then(({ KTX2Loader }) => {
      if (this.disposed) return null;
      this.loader = new KTX2Loader().setTranscoderPath(this.assetUrl('basis/')).setWorkerLimit(this.tier === 'low' ? 1 : 2).detectSupport(this.renderer);
      this.ownsLoader = true;
      return this.loader;
    }).catch((error) => { this.failed = true; console.warn('KTX2 unavailable; flat materials.', error); return null; });
    return this.loaderPromise;
  }

  texture(set, map) {
    if (this.disposed) return Promise.resolve(null);
    const key = `${set}/${this.cfg.size}/${map}`;
    if (!this.textures.has(key)) {
      this.textures.set(key, this.getLoader().then((loader) => {
        if (!loader || this.disposed) return null;
        return loader.loadAsync(this.assetUrl(`textures/${key}.ktx2`)).then((t) => {
          if (this.disposed) { t?.dispose?.(); return null; }
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = map === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = this.cfg.anisotropy;
          this.resolvedTextures.add(t);
          return t;
        });
      }).catch((error) => { console.warn(`Texture ${key} failed.`, error); return null; }));
    }
    return this.textures.get(key);
  }

  /** opts: { color, metres, macro, roughness, metalness, normalScale, name } */
  material(set, opts = {}) {
    const spec = PBR_SETS[set];
    if (!spec) throw new Error('Unknown PBR set ' + set);
    const key = set + JSON.stringify(opts);
    if (this.materials.has(key)) return this.materials.get(key);
    const m = new THREE.MeshStandardMaterial({
      name: opts.name || set,
      color: opts.color ?? 0xffffff,
      roughness: opts.roughness ?? (this.cfg.maps.includes('arm') ? spec.roughness : .9),
      metalness: opts.metalness ?? (this.cfg.maps.includes('arm') ? spec.metalness : spec.metalness * .4),
    });
    applyWorldProjection(m, { metres: opts.metres ?? spec.metres, macro: opts.macro ?? spec.macro, detail: spec.detail, mean: spec.mean, luma: spec.luma });
    this.materials.set(key, m);
    const job = Promise.all(this.cfg.maps.map(map => this.texture(set, map))).then(([diff, nor, arm]) => {
      if (this.disposed) return m;
      if (diff) m.map = diff;
      if (nor) { m.normalMap = nor; m.normalScale.setScalar(opts.normalScale ?? spec.normalScale ?? 1); }
      if (arm) { m.aoMap = arm; m.roughnessMap = arm; m.metalnessMap = arm; m.aoMapIntensity = .85; }
      m.needsUpdate = true;
      return m;
    });
    this.pending.push(job);
    return m;
  }

  get ready() {
    const count = this.pending.length;
    return Promise.all(this.pending).finally(() => {
      if (this.pending.length === count && this.ownsLoader && this.loader && typeof this.loader.dispose === 'function') {
        try { this.loader.dispose(); } catch { /* ignore */ }
        this.loader = null;
        this.loaderPromise = null;
        this.ownsLoader = false;
      }
    });
  }

  dispose() {
    if (this === FLAT_PBR || this.disposed) return;
    this.disposed = true;
    for (const tex of this.resolvedTextures) {
      try { tex?.dispose?.(); } catch { /* ignore */ }
    }
    this.resolvedTextures.clear();
    this.textures.clear();
    for (const mat of this.materials.values()) {
      try { mat?.dispose?.(); } catch { /* ignore */ }
    }
    this.materials.clear();
    this.pending.length = 0;
    if (this.ownsLoader && this.loader && typeof this.loader.dispose === 'function') {
      try { this.loader.dispose(); } catch { /* ignore */ }
    }
    this.loader = null;
    this.loaderPromise = null;
    this.ownsLoader = false;
  }
}

/** Shared fallback library (no textures) so builders work in tests. */
export const FLAT_PBR = new PBRLibrary();

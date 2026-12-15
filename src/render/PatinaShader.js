import * as THREE from 'three';

/**
 * Clean-room procedural multi-channel patina texture + GLES3 onBeforeCompile shader injector.
 * Adapted from Hollow Wake Cleanroom (MIT) for Three.js r160.1:
 * injects world-space triplanar grime, vertical moisture streaks, oxide patina, and
 * wet puddle sheen without UV seams, extra draw calls, or extra files in `public/`.
 */
export function createPatinaTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 133791;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

  const fbm = new Float32Array(size * size);
  const drip = new Float32Array(size * size);

  for (let grid = 4; grid <= 64; grid *= 2) {
    const lut = Float32Array.from({ length: grid * grid }, () => rnd());
    const step = size / grid;
    const weight = Math.pow(4 / grid, 0.55);
    const gMask = grid - 1;
    for (let y = 0; y < size; y++) {
      const fy = y / step;
      const iy = fy | 0;
      const ty = fy - iy;
      const sy = ty * ty * (3 - 2 * ty);
      const y0 = iy & gMask;
      const y1 = (iy + 1) & gMask;
      for (let x = 0; x < size; x++) {
        const fx = x / step;
        const ix = fx | 0;
        const tx = fx - ix;
        const sx = tx * tx * (3 - 2 * tx);
        const x0 = ix & gMask;
        const x1 = (ix + 1) & gMask;
        const v00 = lut[y0 * grid + x0];
        const v10 = lut[y0 * grid + x1];
        const v01 = lut[y1 * grid + x0];
        const v11 = lut[y1 * grid + x1];
        const v = (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy;
        fbm[y * size + x] += v * weight;
      }
    }
  }

  for (let x = 0; x < size; x++) {
    let accum = fbm[x];
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < size; y++) {
        accum = accum * 0.90 + fbm[y * size + x] * 0.10;
        drip[y * size + x] = accum;
      }
    }
  }

  for (let i = 0; i < size * size; i++) {
    const n = Math.min(1, Math.max(0, fbm[i] * 0.62));
    const d = Math.min(1, Math.max(0, drip[i] * 0.72));
    const puddle = Math.min(1, Math.max(0, (n * 0.7 + d * 0.45 - 0.35) * 1.9));
    const j = i * 4;
    data[j] = (n * 255) | 0;
    data[j + 1] = (d * 255) | 0;
    data[j + 2] = (puddle * 255) | 0;
    data[j + 3] = 255;
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const DEFAULT_TIME = { value: 0 };
const DEFAULT_STRENGTH = { value: 1.25 };

/**
 * Inject world-space triplanar weathering/patina onto any MeshStandardMaterial.
 * Chained safely over any pre-existing `onBeforeCompile` hook.
 */
export function applyTriplanarPatina(material, patinaTex, {
  mode = 'stone',
  strength = 0.55,
  wetFloor = false,
  timeUniform = null,
  strengthUniform = null,
} = {}) {
  if (!material?.isMeshStandardMaterial || !patinaTex || material.userData?.patinaApplied) {
    return material;
  }
  const prevCompile = material.onBeforeCompile;
  const prevKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey.bind(material)
    : null;
  const tag = `rof_patina_${mode}_${wetFloor ? 'w' : 'd'}`;
  const isMetal = mode === 'metal';
  const tintVec = isMetal ? 'vec3(0.46, 0.27, 0.17)' : 'vec3(0.56, 0.50, 0.42)';
  const uTime = timeUniform || DEFAULT_TIME;
  const uStrength = strengthUniform || DEFAULT_STRENGTH;

  material.customProgramCacheKey = () => `${prevKey ? `${prevKey()}|` : ''}${tag}`;
  material.onBeforeCompile = (shader, renderer) => {
    if (typeof prevCompile === 'function' && prevCompile !== THREE.Material.prototype.onBeforeCompile) {
      prevCompile.call(material, shader, renderer);
    }
    shader.uniforms.uPatina = { value: patinaTex };
    shader.uniforms.uPatinaTime = uTime;
    shader.uniforms.uPatinaStrength = uStrength;

    shader.vertexShader = 'varying vec3 vPatinaPos;\nvarying vec3 vPatinaNorm;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `vPatinaPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vPatinaNorm = normalize(mat3(modelMatrix) * objectNormal);
         #include <project_vertex>`
      );

    shader.fragmentShader = 'uniform sampler2D uPatina;\nuniform float uPatinaTime;\nuniform float uPatinaStrength;\nvarying vec3 vPatinaPos;\nvarying vec3 vPatinaNorm;\n' +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         vec3 triW = pow(abs(normalize(vPatinaNorm)), vec3(4.0));
         triW /= max(0.001, triW.x + triW.y + triW.z);
         vec3 patSc = vPatinaPos * 0.24;
         vec3 pX = texture2D(uPatina, patSc.zy).rgb;
         vec3 pY = texture2D(uPatina, patSc.xz + vec2(0.17, 0.61)).rgb;
         vec3 pZ = texture2D(uPatina, patSc.xy + vec2(0.43, 0.29)).rgb;
         vec3 patSample = pX * triW.x + pY * triW.y + pZ * triW.z;
         float groundCrease = 1.0 - smoothstep(0.04, 0.85, abs(vPatinaPos.y));
         float oxide = clamp(smoothstep(0.56, 0.90, patSample.r * 0.75 + groundCrease * 0.22) * uPatinaStrength, 0.0, 1.0);
         float damp = clamp(smoothstep(0.45, 0.84, patSample.g) * uPatinaStrength, 0.0, 1.0);
         diffuseColor.rgb *= mix(vec3(1.0), ${tintVec}, oxide * ${(strength * 0.62).toFixed(3)});
         diffuseColor.rgb *= (1.0 - damp * ${(strength * 0.24).toFixed(3)});
         roughnessFactor = clamp(roughnessFactor * (1.0 - damp * 0.36) + oxide * 0.18, 0.08, 0.96);
         ${wetFloor ? `
           float ripple = texture2D(uPatina, vPatinaPos.xz * 0.16 + vec2(uPatinaTime * 0.012, uPatinaTime * 0.007)).g;
           float pool = clamp(smoothstep(0.52, 0.68, patSample.b + ripple * 0.14) * triW.y * uPatinaStrength, 0.0, 1.0);
           diffuseColor.rgb *= (1.0 - pool * 0.26);
           roughnessFactor = mix(roughnessFactor, 0.08, pool * 0.82);
         ` : ''}`
      ).replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         metalnessFactor *= (1.0 - oxide * 0.55);`
      );
  };
  material.userData = { ...(material.userData || {}), patinaApplied: true };
  material.needsUpdate = true;
  return material;
}

export function createPatinaBank() {
  const texture = createPatinaTexture(256);
  const sharedTime = { value: 0 };
  const sharedStrength = { value: 1.25 };
  const applied = new Set();

  return {
    texture,
    sharedTime,
    sharedStrength,
    setStrength(value) {
      sharedStrength.value = Math.max(0, Math.min(3, Number.isFinite(value) ? value : 1.25));
      return sharedStrength.value;
    },
    apply(material, opts = {}) {
      if (!material) return material;
      applyTriplanarPatina(material, texture, { ...opts, timeUniform: sharedTime, strengthUniform: sharedStrength });
      applied.add(material);
      return material;
    },
    update(dt) {
      sharedTime.value += dt || 0;
    },
    dispose() {
      texture.dispose();
      applied.clear();
    },
  };
}

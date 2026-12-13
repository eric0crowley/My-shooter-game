import * as THREE from 'three';

export const GLOW_LAYER = 2;

export function markSelectiveGlow(root) {
  if (!root) return root;
  if (typeof root.traverse === 'function') {
    root.traverse((obj) => {
      if (obj?.layers?.enable) obj.layers.enable(GLOW_LAYER);
    });
  } else if (root.layers?.enable) {
    root.layers.enable(GLOW_LAYER);
  }
  return root;
}

const BLOOM_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BLOOM_FRAG = /* glsl */`
uniform sampler2D tGlow;
uniform vec2 uTexel;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  vec2 o = uTexel * 1.75;
  vec3 sum = texture2D(tGlow, vUv).rgb * 0.24;
  sum += texture2D(tGlow, vUv + vec2(o.x, 0.0)).rgb * 0.13;
  sum += texture2D(tGlow, vUv - vec2(o.x, 0.0)).rgb * 0.13;
  sum += texture2D(tGlow, vUv + vec2(0.0, o.y)).rgb * 0.13;
  sum += texture2D(tGlow, vUv - vec2(0.0, o.y)).rgb * 0.13;
  sum += texture2D(tGlow, vUv + vec2(o.x, o.y)).rgb * 0.06;
  sum += texture2D(tGlow, vUv + vec2(-o.x, o.y)).rgb * 0.06;
  sum += texture2D(tGlow, vUv + vec2(o.x, -o.y)).rgb * 0.06;
  sum += texture2D(tGlow, vUv + vec2(-o.x, -o.y)).rgb * 0.06;
  float luma = dot(sum, vec3(0.2126, 0.7152, 0.0722));
  vec3 bloom = sum * smoothstep(0.18, 0.92, luma) * uIntensity;
  gl_FragColor = vec4(bloom, 1.0);
}`;

/**
 * Half-resolution selective emissive glow pass (high graphics tier only).
 * Renders only objects enabled on GLOW_LAYER into a half-res render target,
 * then composites a 9-tap bloom halo additively with zero heap allocations.
 */
export class SelectiveGlow {
  constructor({ width = 640, height = 360, enabled = false, intensity = 0.65 } = {}) {
    this.enabled = Boolean(enabled);
    this.disposed = false;
    this.width = Math.max(32, Math.floor(width * 0.5));
    this.height = Math.max(32, Math.floor(height * 0.5));
    this.target = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.target.texture.generateMipmaps = false;
    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tGlow: { value: this.target.texture },
        uTexel: { value: new THREE.Vector2(1 / this.width, 1 / this.height) },
        uIntensity: { value: intensity },
      },
      vertexShader: BLOOM_VERT,
      fragmentShader: BLOOM_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.quad = new THREE.Mesh(this.quadGeo, this.material);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this._savedClearColor = new THREE.Color();
  }

  setTier(tier) {
    this.enabled = !this.disposed && tier === 'high';
  }

  resize(width, height) {
    if (this.disposed) return;
    const nw = Math.max(32, Math.floor((width || 640) * 0.5));
    const nh = Math.max(32, Math.floor((height || 360) * 0.5));
    if (nw === this.width && nh === this.height) return;
    this.width = nw;
    this.height = nh;
    this.target.setSize(nw, nh);
    this.material.uniforms.uTexel.value.set(1 / nw, 1 / nh);
  }

  render(renderer, scene, camera) {
    if (!this.enabled || this.disposed || !renderer?.setRenderTarget || !scene || !camera?.layers) return;
    if (scene.traverseVisible) {
      let hasGlow = false;
      scene.traverseVisible((o) => {
        if (!hasGlow && (o.isMesh || o.isPoints) && o.layers?.isEnabled?.(GLOW_LAYER)) hasGlow = true;
      });
      if (!hasGlow) return;
    }
    const prevTarget = renderer.getRenderTarget?.() ?? null;
    const prevMask = camera.layers.mask;
    const prevAutoClear = renderer.autoClear;
    const prevShadowAuto = renderer.shadowMap ? renderer.shadowMap.autoUpdate : true;
    const prevBg = scene.background;
    const prevFog = scene.fog;
    const prevClearAlpha = renderer.getClearAlpha?.() ?? 1;
    renderer.getClearColor?.(this._savedClearColor);

    try {
      camera.layers.set(GLOW_LAYER);
      scene.background = null;
      scene.fog = null;
      renderer.autoClear = false;
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);

      renderer.setRenderTarget(prevTarget);
      renderer.render(this.quadScene, this.quadCamera);
    } finally {
      camera.layers.mask = prevMask;
      scene.background = prevBg;
      scene.fog = prevFog;
      renderer.autoClear = prevAutoClear;
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setRenderTarget(prevTarget);
      if (renderer.setClearColor) renderer.setClearColor(this._savedClearColor, prevClearAlpha);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;
    try { this.target?.dispose?.(); } catch { /* ignore */ }
    try { this.quadGeo?.dispose?.(); } catch { /* ignore */ }
    try { this.material?.dispose?.(); } catch { /* ignore */ }
  }
}

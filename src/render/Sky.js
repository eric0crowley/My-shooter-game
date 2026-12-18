import * as THREE from 'three';

// Low-cost, original procedural sky with optional high-tier FBM clouds. No external image dependency.
export function addSky(scene) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      sunDirection: { value: new THREE.Vector3(20, 40, 10).normalize() },
      horizon: { value: new THREE.Color(0.66, 0.70, 0.65) },
      zenith: { value: new THREE.Color(0.29, 0.44, 0.50) },
      uTime: { value: 0 },
      uCloudIntensity: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDirection;
      uniform vec3 sunDirection;
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform float uTime;
      uniform float uCloudIntensity;
      float skyHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float skyNoise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x),
          mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float skyFbm(vec2 p) {
        float v = 0.0; float a = 0.5;
        for (int i = 0; i < 3; i++) { v += a * skyNoise(p); p *= 2.04; a *= 0.5; }
        return v;
      }
      void main() {
        vec3 direction = normalize(vDirection);
        float h = smoothstep(-0.06, 0.65, direction.y);
        vec3 color = mix(horizon, zenith, h);
        float sun = max(dot(direction, sunDirection), 0.0);
        color += vec3(0.55, 0.43, 0.25) * pow(sun, 240.0) * 0.44;
        color += vec3(0.15, 0.13, 0.10) * pow(sun, 18.0) * 0.15;
        if (uCloudIntensity > 0.001 && direction.y > 0.02) {
          vec2 cuv = direction.xz / (direction.y + 0.18) * 1.45 + vec2(uTime * 0.012, uTime * 0.006);
          float c = smoothstep(0.46, 0.78, skyFbm(cuv)) * smoothstep(0.02, 0.28, direction.y);
          vec3 cloudCol = mix(horizon * 1.08, vec3(0.98, 0.95, 0.90), 0.35 + 0.45 * pow(sun, 4.0));
          color = mix(color, cloudCol, c * uCloudIntensity);
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(130, 24, 12), material);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  scene.add(sky);
  return sky;
}

export function setSkyTier(sky, tier) {
  const u = sky?.material?.uniforms;
  if (u?.uCloudIntensity) u.uCloudIntensity.value = tier === 'high' ? 0.42 : 0;
}

export function updateSky(sky, dt) {
  const u = sky?.material?.uniforms;
  if (u?.uTime && u?.uCloudIntensity?.value > 0) {
    u.uTime.value += Math.min(0.05, Math.max(0, dt || 0));
  }
}

/** v1.0: per-map sky colours ({ horizon, zenith } as hex, sun as [x,y,z]). */
export function setSkyColors(sky, { horizon, zenith, sun } = {}) {
  const u = sky?.material?.uniforms; if (!u) return;
  if (horizon !== undefined) u.horizon.value.setHex(horizon, THREE.LinearSRGBColorSpace); // shader writes raw values
  if (zenith !== undefined) u.zenith.value.setHex(zenith, THREE.LinearSRGBColorSpace);
  if (sun) u.sunDirection.value.set(...sun).normalize();
}

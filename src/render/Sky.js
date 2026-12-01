import * as THREE from 'three';

// Low-cost, original procedural sky. It has no external image dependency.
export function addSky(scene) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { sunDirection: { value: new THREE.Vector3(20,40,10).normalize() }, horizon: { value: new THREE.Color(0.66, 0.70, 0.65) }, zenith: { value: new THREE.Color(0.29, 0.44, 0.50) } },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDirection;
      uniform vec3 sunDirection;
      uniform vec3 horizon;
      uniform vec3 zenith;
      void main() {
        vec3 direction = normalize(vDirection);
        float h = smoothstep(-0.06, 0.65, direction.y);
        vec3 color = mix(horizon, zenith, h);
        float sun = max(dot(direction, sunDirection), 0.0);
        color += vec3(0.55, 0.43, 0.25) * pow(sun, 240.0) * 0.44;
        color += vec3(0.15, 0.13, 0.10) * pow(sun, 18.0) * 0.15;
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

/** v1.0: per-map sky colours ({ horizon, zenith } as hex, sun as [x,y,z]). */
export function setSkyColors(sky, { horizon, zenith, sun } = {}) {
  const u = sky?.material?.uniforms; if (!u) return;
  if (horizon !== undefined) u.horizon.value.setHex(horizon, THREE.LinearSRGBColorSpace); // shader writes raw values
  if (zenith !== undefined) u.zenith.value.setHex(zenith, THREE.LinearSRGBColorSpace);
  if (sun) u.sunDirection.value.set(...sun).normalize();
}

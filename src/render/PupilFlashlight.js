import * as THREE from 'three';

/**
 * Clean-room Fresnel collimator flashlight.
 * Adapted from Hollow Wake Cleanroom (MIT):
 * - Procedural 256x256 DataTexture for SpotLight.map (hot center + machining ring + chromatic rim).
 * - Single-draw-call additive volumetric cone with grazing Fresnel fade (zero raymarch cost).
 */
export function createPupilTexture(size = 256) {
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const a = Math.atan2(v, u);
      const r = Math.hypot(u, v * 0.96);
      const w = r * (1 + 0.01 * Math.cos(6 * a) + 0.004 * Math.sin(13 * a));
      const core = 0.62 * Math.exp(-w * w * 14.0) + 0.26 * Math.exp(-Math.pow(w * 2.7, 4));
      const spill = 0.14 * Math.exp(-w * w * 2.1) + 0.04 * Math.exp(-Math.pow((w - 0.58) * 18, 2));
      const rings = 1 + 0.03 * Math.cos(w * 72 + Math.sin(a * 5)) * Math.min(1, Math.max(0, (w - 0.15) * 3));
      const edgeFade = 1 - Math.min(1, Math.max(0, (w - 0.72) / 0.26));
      const intensity = (core + spill) * rings * edgeFade * edgeFade;
      const j = (y * size + x) * 4;
      bytes[j] = Math.min(255, Math.max(0, intensity * 0.96 * 255)) | 0;
      bytes[j + 1] = Math.min(255, Math.max(0, intensity * 1.0 * 255)) | 0;
      bytes[j + 2] = Math.min(255, Math.max(0, intensity * (0.94 + 0.12 * w) * 255)) | 0;
      bytes[j + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createPupilFlashlight(scene, {
  enabled: initialEnabled = false,
  shadowsOn = false,
  mapRes = 512,
  intensity = 145,
  distance = 32,
} = {}) {
  const pupilTex = createPupilTexture(256);
  const spot = new THREE.SpotLight(0xeefaff, intensity, distance, 0.56, 0.42, 1.55);
  spot.map = pupilTex;
  spot.castShadow = !!shadowsOn;
  spot.shadow.mapSize.set(mapRes, mapRes);
  spot.shadow.bias = -0.0022;
  spot.shadow.normalBias = 0.055;
  spot.shadow.camera.near = 0.5;
  spot.shadow.camera.far = 28;

  const coneLen = 10.5;
  const coneGeo = new THREE.CylinderGeometry(0.06, 1.45, coneLen, 36, 4, true);
  coneGeo.translate(0, -coneLen * 0.5, 0);
  coneGeo.rotateX(-Math.PI * 0.5);

  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xb8f3ff) },
      uOpacity: { value: 0.145 },
    },
    vertexShader: `
      varying vec3 vViewPos;
      varying vec3 vViewNormal;
      varying float vAlong;
      void main() {
        vAlong = clamp(position.z / 10.5, 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vViewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vViewPos;
      varying vec3 vViewNormal;
      varying float vAlong;
      void main() {
        vec3 viewDir = normalize(-vViewPos);
        float edge = pow(abs(dot(viewDir, normalize(vViewNormal))), 2.1);
        float axial = smoothstep(0.0, 0.22, vAlong) * pow(1.0 - vAlong, 2.2);
        gl_FragColor = vec4(uColor, edge * axial * uOpacity);
      }
    `,
  });

  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.name = 'pupil-flashlight-cone';
  cone.frustumCulled = false;
  cone.raycast = () => {};

  let enabled = !!initialEnabled;
  spot.visible = enabled;
  cone.visible = enabled;
  scene?.add?.(spot, spot.target, cone);

  const _dir = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const baseIntensity = intensity;

  function setEnabled(next) {
    enabled = !!next;
    spot.visible = enabled;
    cone.visible = enabled;
    return enabled;
  }

  return {
    spot,
    cone,
    get enabled() {
      return enabled;
    },
    setEnabled,
    toggle() {
      return setEnabled(!enabled);
    },
    setShadowQuality(on, res) {
      spot.castShadow = !!on;
      if (res && spot.shadow.mapSize.x !== res) {
        spot.shadow.mapSize.set(res, res);
        if (spot.shadow.map) {
          spot.shadow.map.dispose();
          spot.shadow.map = null;
        }
      }
    },
    update(camera, flickerFactor = 1) {
      if (!enabled || !camera) return;
      camera.getWorldDirection(_dir);
      _right.crossVectors(_dir, camera.up).normalize();
      spot.position.copy(camera.position).addScaledVector(_right, 0.14);
      spot.position.y -= 0.06;
      spot.target.position.copy(spot.position).addScaledVector(_dir, 6.0);
      spot.target.updateMatrixWorld();
      spot.intensity = baseIntensity * flickerFactor;

      cone.position.copy(spot.position).addScaledVector(_dir, 0.25);
      cone.lookAt(spot.target.position);
      coneMat.uniforms.uOpacity.value = 0.145 * flickerFactor;
    },
    dispose() {
      pupilTex.dispose();
      coneGeo.dispose();
      coneMat.dispose();
      if (spot.shadow.map) {
        spot.shadow.map.dispose();
        spot.shadow.map = null;
      }
      scene?.remove?.(spot, spot.target, cone);
    },
  };
}

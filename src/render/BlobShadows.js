// v0.9 — cheap contact shadows under characters (one instanced draw call).
// Phones render no dynamic shadow map (see Graphics.js), so without these the
// bots look like they float. A soft radial blob grounds them for ~0 cost.
import * as THREE from 'three';

function blobTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)'); grad.addColorStop(.55, 'rgba(0,0,0,0.32)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BlobShadows {
  constructor(scene, max = 24) {
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: blobTexture(), color: 0xffffff, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
    if (!mat.map) { mat.color.set(0x000000); mat.opacity = .3; }
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.name = 'blob-shadows'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    this.mesh.raycast = () => {};
    this.mesh.count = 0; this.max = max;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    scene.add(this.mesh);
  }
  /** items: iterable of { x, y, z, r } (y = feet height). */
  update(items) {
    let n = 0;
    for (const it of items) {
      if (n >= this.max) break;
      const r = it.r || .45;
      this._p.set(it.x, (it.y || 0) + .025, it.z); this._s.set(r * 2, 1, r * 2);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(n++, this._m);
    }
    this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
    return n;
  }
}

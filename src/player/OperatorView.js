import * as THREE from 'three';
import { findArmRoots } from './ViewArms.js';
import { isArmMesh } from '../progression/WeaponSkins.js';

// v1.1 first-person side of operator skins:
//  * sleeve/glove tint of the view-model arms (soft multiply, cached per base material),
//  * legendary+ wrist kill counter: a tiny glowing display on the support arm's wrist
//    (canvas texture, redrawn only when the number changes; 1 draw).

const tintCache = new Map();
export function tintArms(root, tint) {
  if (!tint) return 0;
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !isArmMesh(o, root)) return;
    const tintOne = (m) => {
      const key = m.uuid + '|' + tint.getHexString();
      if (!tintCache.has(key)) { const c = m.clone(); c.color = (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(tint); tintCache.set(key, c); }
      return tintCache.get(key);
    };
    o.material = Array.isArray(o.material) ? o.material.map(tintOne) : tintOne(o.material);
    n++;
  });
  return n;
}

/** Wrist anchor of the support (left) arm in that arm's local space, or null. */
export function wristAnchor(root) {
  const arms = findArmRoots(root);
  const arm = arms.find(a => /support|arm_l/i.test(a.name)) || null;
  if (!arm) return null;
  root.updateMatrixWorld(true);
  const toArm = new THREE.Matrix4().copy(arm.matrixWorld).invert();
  const pts = [];
  arm.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const m = new THREE.Matrix4().multiplyMatrices(toArm, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 1500));
    for (let i = 0; i < pos.count; i += step) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
  });
  if (pts.length < 8) return null;
  // Hand end = the end furthest from the camera (view models look down -Z in root space).
  const toRoot = arm.matrixWorld.clone().premultiply(new THREE.Matrix4().copy(root.matrixWorld).invert());
  const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length);
  // principal axis (power iteration)
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of pts) { const x = p.x - c.x, y = p.y - c.y, z = p.z - c.z; xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z; }
  const ax = new THREE.Vector3(1, .7, .4).normalize(), t = new THREE.Vector3();
  for (let i = 0; i < 24; i++) { t.set(xx * ax.x + xy * ax.y + xz * ax.z, xy * ax.x + yy * ax.y + yz * ax.z, xz * ax.x + yz * ax.y + zz * ax.z); if (t.lengthSq() < 1e-20) break; ax.copy(t).normalize(); }
  let tmin = Infinity, tmax = -Infinity;
  for (const p of pts) { const s = p.clone().sub(c).dot(ax); tmin = Math.min(tmin, s); tmax = Math.max(tmax, s); }
  const endA = c.clone().addScaledVector(ax, tmax), endB = c.clone().addScaledVector(ax, tmin);
  const zA = endA.clone().applyMatrix4(toRoot).z, zB = endB.clone().applyMatrix4(toRoot).z;
  const hand = zA < zB ? endA : endB, elbow = zA < zB ? endB : endA;
  const dir = elbow.clone().sub(hand).normalize();
  const span = hand.distanceTo(elbow);
  // wrist ≈ 22 % up the arm from the fingertips; sit on the top surface
  const wrist = hand.clone().addScaledVector(dir, Math.min(.16, span * .22));
  const upRoot = new THREE.Vector3(0, 1, 0).transformDirection(new THREE.Matrix4().copy(toRoot).invert());
  const side = upRoot.addScaledVector(dir, -upRoot.dot(dir)).normalize();
  let radius = 0;
  for (const p of pts) { const v = p.clone().sub(wrist); if (Math.abs(v.dot(dir)) < .02) radius = Math.max(radius, v.addScaledVector(dir, -v.dot(dir)).dot(side)); }
  return { arm, position: wrist.addScaledVector(side, Math.max(.012, radius) + .004), dir, up: side };
}

export class KillCounter {
  constructor(color = 0xffa640) {
    this.canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.value = -1; this.color = new THREE.Color(color);
    if (this.canvas) { this.canvas.width = 128; this.canvas.height = 64; }
    this.texture = this.canvas ? new THREE.CanvasTexture(this.canvas) : null;
    if (this.texture) this.texture.colorSpace = THREE.SRGBColorSpace;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(.05, .008, .034), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: .5, metalness: .4 }));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(.042, .026).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.texture, color: this.texture ? 0xffffff : color, toneMapped: false }));
    screen.position.y = .0045;
    const strap = new THREE.Mesh(new THREE.BoxGeometry(.016, .006, .05), housing.material);
    strap.position.y = -.002;
    this.group = new THREE.Group(); this.group.name = 'kill-counter';
    this.group.add(housing, screen, strap);
    this.group.traverse(o => { o.raycast = () => {}; });
    this.set(0);
  }
  set(n) {
    n = Math.max(0, Math.min(999, n | 0));
    if (n === this.value || !this.canvas) return;
    this.value = n;
    const g = this.canvas.getContext('2d', { willReadFrequently: true }); if (!g) return;
    g.fillStyle = '#050607'; g.fillRect(0, 0, 128, 64);
    g.fillStyle = '#' + this.color.getHexString(); g.globalAlpha = .25; g.fillRect(4, 4, 120, 56); g.globalAlpha = 1;
    g.font = 'bold 44px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = g.fillStyle; g.shadowBlur = 8;
    g.fillText(String(n).padStart(3, '0'), 64, 35);
    this.texture.needsUpdate = true;
  }
  /** Wrist transform in `root` space (call BEFORE view-model merging moves arm meshes). */
  static anchorIn(root) {
    const a = wristAnchor(root);
    if (!a) return null;
    // y = arm surface normal, z = along the forearm
    const z = a.dir.clone(), y = a.up.clone(), x = new THREE.Vector3().crossVectors(y, z).normalize();
    const local = new THREE.Matrix4().makeBasis(x, y, z).setPosition(a.position);
    root.updateMatrixWorld(true);
    return new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(a.arm.matrixWorld).multiply(local);
  }
  /** Place on `root` with a matrix from anchorIn(). */
  attach(root, matrix) {
    if (!matrix) return false;
    root.add(this.group);
    matrix.decompose(this.group.position, this.group.quaternion, this.group.scale);
    return true;
  }
}

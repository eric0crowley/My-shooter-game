import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/** A shared material + per-instance colour: many looks, one draw call. */
export const tint = (material, color) => ({ material, color, isTint: true });
const unwrap = (m, color) => (m && m.isTint ? [m.material, color ?? m.color] : [m, color]);

// v1.8.1 — coplanar finish plates.
// A thin floor/cap plate laid exactly on top of a structural box puts two faces in the SAME plane,
// and the depth buffer cannot order them: that is the shimmer that looks like z-fighting at grazing
// angles (platforms, ticket halls, stair treads, well and low-wall caps). Lifting the plate by a
// sub-millimetre-scale epsilon removes the shared plane; colliders and the walkable height stay as
// they were, and the offset is far below what a phone screen can resolve.
export const FINISH_LIFT = 0.0015; // metres (1.5 mm)
/** Placement of a plate of `thickness` whose visible top should sit at `topY`. */
export function finishPlate(topY, thickness, lift = FINISH_LIFT) {
  return { centerY: topY + lift - thickness / 2, top: topY + lift, bottom: topY + lift - thickness };
}

/**
 * Collects box parts and turns them into ONE InstancedMesh per material
 * (v0.8 Harbor, shared by every map since v1.0). Optional per-part colour
 * (multiplied with the material colour) and arbitrary rotation.
 */
export class BoxBatch {
  constructor(geometry = null) { this.parts = new Map(); this.geometry = geometry || new THREE.BoxGeometry(1, 1, 1); }
  add(material, x, y, z, sx, sy, sz, rotY = 0, color = null) {
    [material, color] = unwrap(material, color);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push({ x, y, z, sx, sy, sz, rotY, color });
    return this;
  }
  /** Box with a full quaternion (fronds, tilted beams). */
  addRotated(material, x, y, z, sx, sy, sz, q, color = null) {
    [material, color] = unwrap(material, color);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push({ x, y, z, sx, sy, sz, q, color });
    return this;
  }
  /** Box stretched from point a to point b (beams, braces, cables). */
  beam(material, a, b, thickness, color = null) {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const length = dir.length(); dir.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
    return this.addRotated(material, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, thickness, length, thickness, q, color);
  }
  /** Architectural column with plinth base and upper cornice capital (zero extra draw calls). */
  addPillarTrim(material, x, z, bottomY, height, width = 0.5, { trimMat = material, color = null, trimColor = null } = {}) {
    const plinthH = Math.min(0.28, height * 0.12);
    const capH = Math.min(0.24, height * 0.1);
    this.add(material, x, bottomY + height / 2, z, width, height, width, 0, color);
    this.add(trimMat, x, bottomY + plinthH / 2, z, width + 0.14, plinthH, width + 0.14, 0, trimColor);
    this.add(trimMat, x, bottomY + height - capH / 2, z, width + 0.16, capH, width + 0.16, 0, trimColor);
    return this;
  }
  /** Recessed doorway frame (left/right jamb pilasters + header lintel). */
  addDoorFrame(material, x, bottomY, z, width, height, depth = 0.28, { axis = 'z', trimMat = material, jamb = 0.16, color = null } = {}) {
    const halfW = width / 2;
    if (axis === 'z') {
      this.add(material, x - halfW, bottomY + height / 2, z, jamb, height, depth, 0, color);
      this.add(material, x + halfW, bottomY + height / 2, z, jamb, height, depth, 0, color);
      this.add(trimMat, x, bottomY + height + jamb * 0.55, z, width + jamb * 2, jamb * 1.1, depth + 0.06, 0, color);
    } else {
      this.add(material, x, bottomY + height / 2, z - halfW, depth, height, jamb, 0, color);
      this.add(material, x, bottomY + height / 2, z + halfW, depth, height, jamb, 0, color);
      this.add(trimMat, x, bottomY + height + jamb * 0.55, z, depth + 0.06, jamb * 1.1, width + jamb * 2, 0, color);
    }
    return this;
  }
  /** Overhead utility conduit/pipe run with optional ceiling hangers. */
  addConduitRun(material, x1, y, z1, x2, z2, { thickness = 0.07, hangerStep = 4, ceilingY = null, color = null } = {}) {
    this.beam(material, [x1, y, z1], [x2, y, z2], thickness, color);
    if (ceilingY !== null && ceilingY > y + 0.05) {
      const dist = Math.hypot(x2 - x1, z2 - z1);
      const steps = Math.max(1, Math.floor(dist / Math.max(1.5, hangerStep)));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const hx = x1 + (x2 - x1) * t;
        const hz = z1 + (z2 - z1) * t;
        this.add(material, hx, (y + ceilingY) / 2, hz, thickness * 0.55, ceilingY - y, thickness * 0.55, 0, color);
      }
    }
    return this;
  }
  /** Upper architectural cornice / ledge band. */
  addCorniceBand(material, x, y, z, w, d, overhang = 0.14, thickness = 0.16, color = null) {
    return this.add(material, x, y, z, w + overhang, thickness, d + overhang, 0, color);
  }
  get count() { let n = 0; for (const l of this.parts.values()) n += l.length; return n; }
  build(parent, { castShadow = true, receiveShadow = true } = {}) {
    const o = new THREE.Object3D(); const meshes = []; const c = new THREE.Color();
    for (const [material, list] of this.parts) {
      const mesh = new THREE.InstancedMesh(this.geometry, material, list.length);
      const coloured = list.some(p => p.color !== null && p.color !== undefined);
      list.forEach((p, i) => {
        o.position.set(p.x, p.y, p.z); o.scale.set(p.sx, p.sy, p.sz);
        if (p.q) o.quaternion.copy(p.q); else o.quaternion.setFromAxisAngle(UP, p.rotY || 0);
        o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
        if (coloured) mesh.setColorAt(i, c.set(p.color ?? 0xffffff));
      });
      mesh.castShadow = castShadow; mesh.receiveShadow = receiveShadow;
      mesh.computeBoundingSphere(); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      parent.add(mesh); meshes.push(mesh);
    }
    return meshes;
  }
}

import * as THREE from 'three';
import { segmentHitsBox3D } from '../core/collision.js';

const _center = { x: 0, y: 0, z: 0 };
const _corner = { x: 0, y: 0, z: 0 };

// The detailed actors have many meshes whose individual skinned bounds can be
// unreliable. Cull each visual as a conservative whole-body sphere instead;
// hit proxies remain visible to raycasting and enemy simulation is untouched.
export class EnemyVisualCuller {
  constructor() {
    this.frustum = new THREE.Frustum();
    this.projectionView = new THREE.Matrix4();
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 2.5);
  }
  update(camera, enemies, colliders = []) {
    camera.updateMatrixWorld();
    this.projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projectionView);
    for (const enemy of enemies) {
      if (!enemy.operator && !enemy.animatedZombie) continue;
      this.sphere.center.copy(enemy.group.position).y += .9;
      const inView = this.frustum.intersectsSphere(this.sphere)
        && !fullyOccluded(camera.position, enemy.group.position, colliders);
      if (enemy.operator) enemy.operator.model.visible = inView;
      if (enemy.animatedZombie) {
        if (enemy.animatedZombie.model) enemy.animatedZombie.model.visible = inView;
        if (enemy.animatedZombie.puppet?.model) enemy.animatedZombie.puppet.model.visible = inView;
      }
    }
  }
}

// Hide only if a *single* solid box blocks every corner of a generously sized
// actor AABB. Sampling corners of the enclosing box is conservative for convex
// AABB occluders; it intentionally does not combine multiple occluders.
export function fullyOccluded(origin, position, colliders) {
  const px = position.x, py = position.y, pz = position.z;
  _center.x = px; _center.y = py + 1.05; _center.z = pz;
  for (const box of colliders) {
    // Convex AABB fast-reject: if the actor center ray clears this box, all 8 outer corners cannot all be blocked by it.
    if (!segmentHitsBox3D(origin, _center, box, 0.9999)) continue;
    let covered = true;
    for (let xi = 0; xi < 2 && covered; xi++) {
      _corner.x = px + (xi ? 1.25 : -1.25);
      for (let zi = 0; zi < 2 && covered; zi++) {
        _corner.z = pz + (zi ? 1.25 : -1.25);
        for (let yi = 0; yi < 2; yi++) {
          _corner.y = py + (yi ? 2.3 : -0.2);
          if (!segmentHitsBox3D(origin, _corner, box, 0.9999)) { covered = false; break; }
        }
      }
    }
    if (covered) return true;
  }
  return false;
}

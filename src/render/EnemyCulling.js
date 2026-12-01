import * as THREE from 'three';
import { segmentBoxEntry } from '../core/collision.js';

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
      if (enemy.animatedZombie) enemy.animatedZombie.model.visible = inView;
    }
  }
}

// Hide only if a *single* solid box blocks every corner of a generously sized
// actor AABB. Sampling corners of the enclosing box is conservative for convex
// AABB occluders; it intentionally does not combine multiple occluders.
export function fullyOccluded(origin, position, colliders) {
  for (const box of colliders) {
    let covered = true;
    for (const dx of [-1.25, 1.25]) {
      for (const dz of [-1.25, 1.25]) {
        for (const y of [-.2, 2.3]) {
          const corner = { x:position.x+dx, y:position.y+y, z:position.z+dz };
          const entry = segmentBoxEntry(origin, corner, box);
          if (!entry || entry.t >= .9999) { covered = false; break; }
        }
        if (!covered) break;
      }
      if (!covered) break;
    }
    if (covered) return true;
  }
  return false;
}

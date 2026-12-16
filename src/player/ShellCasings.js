import * as THREE from 'three';

// Ejected brass (design cue: ShellEjection in the sample APK; original code).
// One InstancedMesh, fixed pool, no allocation per shot.
export function stepCasing(c, dt, floorY = 0.012) {
  if (c.life <= 0) return false;
  c.life = Math.max(0, c.life - dt);
  if (!c.resting) {
    c.vy -= 14 * dt;
    c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
    c.rx += c.spin * dt; c.rz += c.spin * 0.7 * dt;
    if (c.y <= floorY) {
      c.y = floorY;
      if (c.vy < -1.4 && c.bounces < 2) {
        c.vy = -c.vy * 0.32; c.vx *= 0.5; c.vz *= 0.5; c.bounces++; c.bounced = true;
      } else {
        c.vy = 0; c.vx = 0; c.vz = 0; c.resting = true; c.rx = Math.PI / 2;
      }
    }
  }
  return c.life > 0;
}

export const SHELL_STYLE = {
  rifle: { color: 0xc99a3c, length: 0.036, radius: 0.0040 },
  pistol: { color: 0xd1a446, length: 0.020, radius: 0.0042 },
  shotgun: { color: 0xa3261d, length: 0.052, radius: 0.0078 },
  sniper: { color: 0xcf9f42, length: 0.056, radius: 0.0048 },
};

export class ShellCasings {
  constructor(scene, capacity = 24) {
    this.capacity = capacity;
    this.items = Array.from({ length: capacity }, () => ({ life: 0 }));
    this.next = 0;
    this.onBounce = null;
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 7);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.24, metalness: 0.9 });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.count = capacity;
    this.color = new THREE.Color();
    this.transform = new THREE.Object3D();
    for (let i = 0; i < capacity; i++) {
      this.mesh.setColorAt(i, this.color.set(0xc99a3c));
      this.hide(i);
    }
    scene.add(this.mesh);
  }

  hide(i) {
    this.transform.position.set(0, -1000, 0); this.transform.scale.setScalar(0.0001);
    this.transform.updateMatrix(); this.mesh.setMatrixAt(i, this.transform.matrix);
  }

  // Spawns at the receiver ejection port and kicks the casing right/up/back.
  eject(camera, weaponId = 'rifle', playerVelocity = { x: 0, z: 0 }) {
    const style = SHELL_STYLE[weaponId] || SHELL_STYLE.rifle;
    const e = camera.matrixWorld.elements;
    const right = { x: e[0], y: e[1], z: e[2] };
    const up = { x: e[4], y: e[5], z: e[6] };
    const back = { x: e[8], y: e[9], z: e[10] };
    const origin = new THREE.Vector3(); camera.getWorldPosition(origin);
    const i = this.next++ % this.capacity;
    const side = 1.7 + Math.random() * 1.1, lift = 1.3 + Math.random() * 0.9, rear = 0.5 + Math.random() * 0.6;
    this.items[i] = {
      life: 2.2, resting: false, bounces: 0, style,
      x: origin.x + right.x * 0.20 - up.x * 0.12 - back.x * 0.52,
      y: origin.y + right.y * 0.20 - up.y * 0.12 - back.y * 0.52,
      z: origin.z + right.z * 0.20 - up.z * 0.12 - back.z * 0.52,
      vx: right.x * side + up.x * lift + back.x * rear + (playerVelocity.x || 0),
      vy: right.y * side + up.y * lift + back.y * rear,
      vz: right.z * side + up.z * lift + back.z * rear + (playerVelocity.z || 0),
      rx: Math.random() * 3, rz: Math.random() * 3, spin: 20 + Math.random() * 14,
    };
    this.mesh.setColorAt(i, this.color.set(style.color));
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    let dirty = false;
    for (let i = 0; i < this.capacity; i++) {
      const c = this.items[i];
      if (!(c.life > 0)) continue;
      c.bounced = false;
      const alive = stepCasing(c, dt);
      if (c.bounced && this.onBounce) this.onBounce({ x: c.x, y: c.y, z: c.z });
      if (!alive) this.hide(i);
      else {
        const fade = Math.min(1, c.life / 0.4);
        this.transform.position.set(c.x, c.y, c.z);
        this.transform.rotation.set(c.rx, 0, c.rz);
        this.transform.scale.set(c.style.radius * fade, c.style.length * fade, c.style.radius * fade);
        this.transform.updateMatrix();
        this.mesh.setMatrixAt(i, this.transform.matrix);
      }
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (let i = 0; i < this.capacity; i++) { this.items[i] = { life: 0 }; this.hide(i); }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry?.dispose?.();
    this.mesh.material?.dispose?.();
  }
}

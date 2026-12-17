import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { applyCameraDitherToRoot } from '../render/CameraDither.js';

// Every enemy owns an independent skeleton/mixer but shares immutable source
// geometry and materials. The manager must not dispose those shared resources.
export class AnimatedZombie {
  constructor(gltf) {
    this.group = new THREE.Group();
    this.model = cloneSkeleton(gltf.scene);
    this.model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(this.model);
    const size = bounds.getSize(new THREE.Vector3());
    if (!Number.isFinite(size.y) || size.y < 0.1) throw new Error('Zombie model has no usable height');
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = 1.72 / size.y;
    this.model.scale.setScalar(scale);
    this.model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.userData.sharedZombieAsset = true;
      o.raycast = () => {}; // Collision uses predictable, inexpensive proxy volumes.
      o.castShadow = true;
      o.frustumCulled = false;
    });
    this.group.add(this.model);
    applyCameraDitherToRoot(this.model);
    // Simple, fixed hit volume. It is an approximation, not bone-following.
    const hitMaterial = new THREE.MeshBasicMaterial({ transparent:true, opacity:0, colorWrite:false, depthWrite:false, visible:false });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.38,.7,4,8), hitMaterial);
    body.position.set(0,.78,0); body.userData.part = 'body';
    const head = new THREE.Mesh(new THREE.SphereGeometry(.23, 10, 8), hitMaterial);
    head.position.set(0, 1.50, .05); head.userData.part = 'head';
    this.group.add(body,head);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map(gltf.animations.map(clip => [clip.name.toLowerCase(), this.mixer.clipAction(clip)]));
    this.current = null;
    this.oneShotRemaining = 0;
    this.play('idle', true);
  }
  play(name, loop = true) {
    const action = this.actions.get(name);
    if (!action || (action === this.current && loop)) return false;
    if (this.current) this.current.fadeOut(.12);
    action.reset(); action.enabled = true;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.fadeIn(.12).play(); this.current = action;
    if (!loop) this.oneShotRemaining = action.getClip().duration;
    return true;
  }
  attack() { return this.play('punch', false); }
  update(dt, moving) {
    if (this.oneShotRemaining > 0) this.oneShotRemaining = Math.max(0, this.oneShotRemaining - dt);
    if (this.oneShotRemaining === 0) this.play(moving ? 'walk' : 'idle', true);
    this.mixer.update(dt);
  }
  reset() { this.oneShotRemaining = 0; this.play('idle', true); }
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); }
}

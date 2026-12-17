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
    this.dead = false;
    this.play('idle', true);
  }
  play(name, loop = true) {
    const action = this.actions.get(name);
    if (!action || (action === this.current && loop)) return false;
    if (name === 'death') this.dead = true;
    if (this.current) this.current.fadeOut(.12);
    action.reset(); action.enabled = true;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.fadeIn(.12).play(); this.current = action;
    if (!loop) this.oneShotRemaining = action.getClip().duration;
    return true;
  }
  attack(moving = false) {
    if (this.dead) return false;
    if (moving && this.actions.has('run_attack')) return this.play('run_attack', false);
    return this.play('punch', false);
  }
  hitReact() {
    if (this.dead || this.oneShotRemaining > 0) return false;
    return this.play('hitreact', false);
  }
  update(dt, moving, speed = null, opts = null) {
    if (this.dead) { this.mixer.update(dt); return; }
    if (this.oneShotRemaining > 0) this.oneShotRemaining = Math.max(0, this.oneShotRemaining - dt);
    if (this.oneShotRemaining === 0) {
      let clip = moving ? 'walk' : 'idle';
      if (moving && opts?.wounded && this.actions.has('crawl')) {
        clip = 'crawl';
      } else if (moving && Number.isFinite(speed) && speed >= 2.8) {
        if (this.actions.has('run_arms')) clip = 'run_arms';
        else if (this.actions.has('run')) clip = 'run';
      }
      this.play(clip, true);
      if (Number.isFinite(speed) && this.current) {
        const ref = clip === 'crawl' ? 1.1 : (clip === 'run' || clip === 'run_arms') ? 4.2 : 1.9;
        this.current.timeScale = THREE.MathUtils.clamp(speed / ref, 0.45, 2.1);
      }
    }
    this.mixer.update(dt);
  }
  reset() { this.dead = false; this.oneShotRemaining = 0; this.play('idle', true); }
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); }
}

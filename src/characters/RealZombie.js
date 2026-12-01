import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ZOMBIE_NOMINAL_SPEED, gaitAmplitude, zombiePhase } from './Gait.js';

// Original procedural animation on the CC0 City Zombie mesh. No animations
// from the source FBX package are used: their Mixamo-like rig needs review.
export class RealZombie {
  constructor(template) {
    this.group = new THREE.Group();
    this.model = cloneSkeleton(template);
    this.model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(this.model);
    const height = bounds.max.y - bounds.min.y;
    if (!(height > .1)) throw new Error('Invalid zombie bounds');
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = 1.72 / height;
    this.model.scale.setScalar(scale);
    this.model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.userData.sharedZombieAsset = true;
      o.frustumCulled = false; o.castShadow = true; o.raycast = () => {};
    });
    this.group.add(this.model);
    this.joints = {};
    for (const key of ['Spine','Spine1','Neck','Head','LeftArm','RightArm','LeftForeArm','RightForeArm','LeftUpLeg','RightUpLeg','LeftLeg','RightLeg']) {
      const bone = this.model.getObjectByName(`CityDeadOutfit${key}`);
      if (!bone) throw new Error(`Zombie bone missing: ${key}`);
      this.joints[key] = {bone, rest: bone.quaternion.clone()};
    }
    const hitMaterial = new THREE.MeshBasicMaterial({transparent:true,opacity:0,colorWrite:false,depthWrite:false,visible:false});
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.34,.75,4,8), hitMaterial);
    body.position.set(0,.85,0); body.userData.part='body';
    const head = new THREE.Mesh(new THREE.SphereGeometry(.23,10,8),hitMaterial);
    head.position.set(0,1.55,0);head.userData.part='head';
    this.group.add(body,head);
    this.time = Math.random()*6; this.oneShotRemaining=0; this.dead=false;
    // v1.9.3: the shamble follows the speed it is actually moving at (see Gait.js)
    this.phase = this.time;
    this.mixer = {update: dt => this.update(dt,false)};
    this.pose(false);
  }
  joint(key, x=0,y=0,z=0) {
    const {bone,rest} = this.joints[key];
    bone.quaternion.copy(rest).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x,y,z)));
  }
  pose(moving, speed = ZOMBIE_NOMINAL_SPEED) {
    const t=this.time, swing=moving ? Math.sin(this.phase)*gaitAmplitude(speed) : 0;
    const breathe=Math.sin(t*2.1);
    const strike=this.oneShotRemaining>0 && !this.dead ? Math.sin((1-this.oneShotRemaining/.6)*Math.PI) : 0;
    const fall=this.dead ? Math.min(1,(1.2-this.oneShotRemaining)/.8) : 0;
    this.joint('Spine', .16+fall*.8, 0, breathe*.035);
    this.joint('Spine1', .08, 0, Math.sin(t*1.5)*.035);
    this.joint('Neck', -.12,0,Math.sin(t*1.8)*.05);
    this.joint('Head', .08, 0, -.12+Math.sin(t*1.2)*.04);
    this.joint('LeftArm', .85-strike*.4, 0, .6 + swing*.08);
    this.joint('RightArm', .9-strike*.4, 0, -.6 + swing*.08);
    this.joint('LeftForeArm', .12, 0, .15);
    this.joint('RightForeArm', .12, 0, -.15);
    this.joint('LeftUpLeg', swing*.30,0,.05); this.joint('RightUpLeg', -swing*.30,0,-.05);
    this.joint('LeftLeg', Math.max(0,-swing)*.22,0,0); this.joint('RightLeg', Math.max(0,swing)*.22,0,0);
    this.group.position.y = moving && !this.dead ? Math.abs(Math.sin(this.phase))*gaitAmplitude(speed)*.022 : 0;
  }
  update(dt, moving, speed = ZOMBIE_NOMINAL_SPEED) {
    this.time += dt;
    this.phase = zombiePhase(this.phase, moving ? speed : 0, dt);
    this.oneShotRemaining = Math.max(0, this.oneShotRemaining - dt);
    this.pose(moving, speed);
  }
  attack() { if (!this.dead && this.oneShotRemaining <= 0) this.oneShotRemaining=.6; }
  play(name) { if(name!=='death')return false; this.dead=true;this.oneShotRemaining=1.2;return true; }
  reset() { this.dead=false;this.oneShotRemaining=0;this.group.position.y=0;this.phase=Math.random()*6;this.pose(false); }
  dispose() {}
}

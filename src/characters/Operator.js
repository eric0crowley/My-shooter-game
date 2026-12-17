import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { NOMINAL_SPEED, gaitAmplitude, gaitPhase, gaitWave } from './Gait.js';
import { applyCameraDitherToRoot } from '../render/CameraDither.js';
import { HurtFlinch } from './HurtFlinch.js';

// v1.9.3: the walk cycle is driven by real ground speed (see Gait.js) and allocates nothing per frame.
const DOWN = new THREE.Vector3(0, -0.44, 0);
const _knee = new THREE.Vector3();

// OpenStrike's operator ships without animation clips. This is our modest
// procedural posing adapter, not a port of OpenStrike's full IK/ragdoll rig.
export class Operator {
  constructor(gltf, outfit = 'ranger', gunTemplate = null) {
    this.group = new THREE.Group();
    this.model = cloneSkeleton(gltf.scene);
    this.model.rotation.y = Math.PI; // OpenStrike faces -Z; our enemies face +Z.
    this.group.add(this.model);
    this.joints = {};
    for (const name of ['pelvis','chest','head','upper_r','upper_l','fore_r','fore_l','thigh_r','thigh_l','shin_r','shin_l']) {
      const bone = this.model.getObjectByName(name);
      if (!bone) throw new Error(`Missing operator joint: ${name}`);
      this.joints[name] = bone;
    }
    const body = this.model.getObjectByName(`body${outfit}`);
    let hasSkin = false; body?.traverse(o => { if (o.isSkinnedMesh) hasSkin = true; });
    if (!hasSkin) throw new Error('Missing operator skinned body');
    // GLTFLoader sanitizes periods in node names. A multi-primitive node may be a Group.
    // Drop the two unworn outfits from this instance to avoid traversing their
    // meshes every frame; underlying resources stay owned by the template.
    for (const child of [...this.model.children]) {
      if (/(ember|azure|ranger)$/.test(child.name) && !child.name.endsWith(outfit)) this.model.remove(child);
    }
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.userData.sharedOperatorAsset = true;
      o.castShadow = true;
      // Stable gameplay hit proxies instead of detailed animated triangles.
      o.raycast = () => {};
      o.frustumCulled = false;
    });
    for (const part of ['pelvis','chest','head','upper_r','upper_l','fore_r','fore_l','shin_r','shin_l']) {
      const gear = this.model.getObjectByName(`${part}${outfit}`);
      if (gear) this.joints[part].add(gear);
    }
    // Gloves and boots are rigid meshes in the asset; they track the end of
    // the corresponding forearm / shin rather than independent skeleton joints.
    for (const [part, parent, length] of [['hand_r','fore_r',.27],['hand_l','fore_l',.27],['foot_r','shin_r',.43],['foot_l','shin_l',.43]]) {
      const gear = this.model.getObjectByName(`${part}${outfit}`);
      if (gear) { this.joints[parent].add(gear); gear.position.set(0,-length,0); }
    }
    const dark = new THREE.MeshStandardMaterial({color:0x202725, roughness:.7, metalness:.25});
    const gun = new THREE.Group();
    for (const [w,h,d,x,y,z] of [[.11,.13,.62,0,0,0],[.08,.08,.38,0,.01,-.45],[.08,.24,.12,0,-.15,.08]]) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),dark); mesh.position.set(x,y,z); mesh.castShadow=false; gun.add(mesh);
    }
    gun.position.set(.04,1.19,-.43); this.model.add(gun);
    this.gun = gun;
    const material = new THREE.MeshBasicMaterial({transparent:true,opacity:0,colorWrite:false,depthWrite:false,visible:false});
    for (const [geometry,y,part] of [[new THREE.CapsuleGeometry(.31,.75,4,8),.91,'body'],[new THREE.SphereGeometry(.22,10,8),1.7,'head']]) {
      const hitbox=new THREE.Mesh(geometry,material); hitbox.position.y=y;hitbox.userData.part=part;this.group.add(hitbox);
    }
    this.time = 0;
    // v1.9.3: leg phase advances with distance walked, not with wall-clock time.
    this.phase = 0;
    this.legs = [[this.joints.thigh_r, this.joints.shin_r, 1], [this.joints.thigh_l, this.joints.shin_l, -1]];
    this.pelvisBaseY = this.joints.pelvis.position.y;
    if (gunTemplate) this.setGun(gunTemplate);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(.07, 6, 4),
      new THREE.MeshBasicMaterial({color:0xffc369}));
    this.flash.position.set(0,0,-.57); this.flash.visible = false;
    this.flash.raycast = () => {};
    this.gun.add(this.flash); this.flashRemaining = 0;
    this.hurtFlinch = new HurtFlinch();
    applyCameraDitherToRoot(this.model);
    this.armPose();
    this.pose(0,false);
  }
  setGun(gltf) {
    if (!gltf || this.hasRealGun) return;
    this.gun.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.model.remove(this.gun);
    const gun = gltf.scene.clone(true);
    for (const child of gun.children) if (!['body','mag','bolt'].includes(child.name)) child.visible = false;
    gun.traverse(o => { if (o.isMesh) { o.userData.sharedOperatorAsset = true; o.raycast = () => {}; o.castShadow=false; } });
    gun.position.set(.04,1.19,-.43);
    this.model.add(gun); this.gun = gun; this.hasRealGun = true;
  }
  shot() { this.flashRemaining = .07; this.flash.visible = true; }
  setGunVisible(visible) {
    const show = !!visible;
    if (this.gun) this.gun.visible = show;
    if (this.flash && !show) { this.flash.visible = false; this.flashRemaining = 0; }
  }
  getHeldGunPose() {
    if (!this.gun || !this.gun.visible) return null;
    this.group.updateWorldMatrix(true, false);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    this.gun.getWorldPosition(position);
    this.gun.getWorldQuaternion(quaternion);
    return { object: this.gun, position, quaternion, length: 0.56 };
  }
  flinch(opts = {}) { this.hurtFlinch?.impulse(opts); }
  resetFlinch() { this.hurtFlinch?.reset(); }
  armPose() {
    const {upper_r,upper_l,fore_r,fore_l} = this.joints;
    // Two-bone arm solve toward two approximate grips. This adapts the
    // model's flat, independently-positioned joints; it is not full-body IK.
    for (const [upper,fore,side, target] of [
      [upper_r,fore_r,1,new THREE.Vector3(.14,1.20,-.27)],
      [upper_l,fore_l,-1,new THREE.Vector3(-.06,1.20,-.42)],
    ]) {
      const delta = target.clone().sub(upper.position);
      const distance = Math.min(delta.length(), .29 + .27 - .001);
      const direction = delta.normalize();
      const a = (.29*.29 - .27*.27 + distance*distance) / (2*distance);
      const h = Math.sqrt(Math.max(0,.29*.29-a*a));
      const pole = new THREE.Vector3(side*.35,-1,.15);
      const perp = pole.sub(direction.clone().multiplyScalar(pole.dot(direction))).normalize();
      const elbow = upper.position.clone().addScaledVector(direction,a).addScaledVector(perp,h);
      const wrist = upper.position.clone().addScaledVector(direction,distance);
      upper.quaternion.setFromUnitVectors(new THREE.Vector3(0,-1,0),elbow.clone().sub(upper.position).normalize());
      fore.position.copy(elbow);
      fore.quaternion.setFromUnitVectors(new THREE.Vector3(0,-1,0),wrist.sub(elbow).normalize());
    }
  }
  /**
   * @param dt seconds
   * @param moving whether the bot is walking this frame
   * @param speed ground speed in m/s; the stride follows it (2.5 rad of phase per metre walked, which
   *   is the old fixed 8 rad/s at the nominal 3.2 m/s, and 45% of that while strafing)
   */
  pose(dt, moving, speed = moving ? NOMINAL_SPEED : 0) {
    this.hurtFlinch?.unapply();
    this.time += dt;
    this.flashRemaining = Math.max(0,this.flashRemaining-dt);
    this.flash.visible = this.flashRemaining > 0;
    const sp = moving ? speed : 0;
    this.phase = gaitPhase(this.phase, sp, dt);
    const wave = gaitWave(this.phase, sp);
    for (const [thigh, shin, sign] of this.legs) {
      thigh.rotation.set(wave * sign * .45, 0, sign * .087);
      shin.rotation.set(wave * sign * .25 + Math.max(0, -wave * sign) * .25, 0, sign * .087);
      shin.position.copy(thigh.position).add(_knee.copy(DOWN).applyQuaternion(thigh.quaternion));
    }
    // a small head-height bob at double cadence sells the weight without moving the hitboxes
    const pelvis = this.joints.pelvis;
    if (pelvis) pelvis.position.y = this.pelvisBaseY + Math.abs(Math.sin(this.phase)) * .03 * gaitAmplitude(sp);
    if (this.hurtFlinch?.update(dt) || this.hurtFlinch?.active) {
      this.hurtFlinch.applyToBones({ chest: this.joints.chest, head: this.joints.head });
    }
  }
}

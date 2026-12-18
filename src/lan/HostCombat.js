import { Vector3, Raycaster } from 'three';
import { getModelSpec, applyModelStats } from '../progression/Loadout.js';
import { normalizeBuild, buildStats } from '../progression/Gunsmith.js';
import { WEAPONS, firstVisibleEnemyHit, findEnemyFromObject } from '../player/Weapon.js';
import { traceAimRay } from '../player/AimSolution.js';
import { SecondaryFireController, SECONDARY_MODES } from '../combat/SecondaryFire.js';
import { shotDamage } from '../combat/DamageModel.js';
import { penetrationFor } from '../combat/Penetration.js';
import { applyWeaponBalance } from '../combat/WeaponBalance.js';
import { ballisticProfileFor } from '../combat/Ballistics.js';
import { GRENADE, safeGrenadeLaunch } from '../combat/Explosives.js';

// Pin a canonical model/build to each slot for this match. Changing an ID
// mid-magazine must not create ammunition or bypass the prior cooldown.
function createMagazine(slot, msg) {
  const base = WEAPONS.find(w => w.id === slot);
  if (!base) return null;
  const spec = getModelSpec(slot, msg.model);
  if (msg.model != null && spec.id !== msg.model) return null;
  const build = normalizeBuild(msg.build, slot);
  const profile = buildStats({...base, ...applyModelStats(base, spec)}, build);
  applyWeaponBalance({weapons:[profile]});
  const alternate = {...profile};
  const modes = new SecondaryFireController({weapons:[alternate]});
  modes.toggle(slot);
  return { profile, alternate, rounds:profile.mag, reloadEnd:null, burst:0 };
}
const ray = new Raycaster();
const up = new Vector3(0,1,0);

export function resolveGuestAction(ctx, peer, shooter, msg, now) {
  if (!shooter?.alive || !(shooter.health > 0) || ctx.gameOver || !Number.isFinite(now)) return;
  const {x,y,z,yaw,pitch}=shooter;
  if (![x,y,z,yaw,pitch].every(Number.isFinite) || !Array.isArray(msg.aim) || msg.aim.length!==3 || !msg.aim.every(Number.isFinite)) return;
  const aim=new Vector3(...msg.aim);
  if (Math.abs(aim.lengthSq()-1)>.01) return;
  aim.normalize();
  const facing=new Vector3(-Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw)*Math.cos(pitch));
  if (aim.dot(facing)<.8) return;
  const origin=new Vector3(x,y,z);
  const combat=peer.combat ??= {seq:0, next:0, slots:new Map(), grenades:GRENADE.startCount, throwAt:0};
  if (!Number.isSafeInteger(msg.seq) || msg.seq<=combat.seq) return;
  combat.seq=msg.seq;
  if (msg.type==='throw') {
    if (!ctx.grenades || !combat.grenades || now<combat.throwAt) return;
    const launch=safeGrenadeLaunch(origin,aim,undefined,ctx.colliders);
    combat.grenades--;
    combat.throwAt=now+GRENADE.cooldown*1000;
    ctx.grenades.throwAt(launch.pos,launch.vel,{owner:{team:'ally',remote:true}});
    return;
  }
  if (msg.slot !== shooter.weapon || !['fire','reload'].includes(msg.type)) return;
  const mag = combat.slots.get(msg.slot) ?? createMagazine(msg.slot, msg);
  if (!mag) return;
  const secondary = msg.secondary === true ? SECONDARY_MODES[msg.slot].secondary : null;
  const w = secondary ? mag.alternate : mag.profile;
  if (mag.reloadEnd !== null) {
    if (now + 25 < mag.reloadEnd) return;
    mag.rounds = w.mag;
    mag.reloadEnd = null;
  }
  if (msg.type === 'reload') {
    if (mag.rounds < w.mag) mag.reloadEnd = now + w.reload * 1000;
    return;
  }
  if (shooter.reloading || now + 25 < combat.next || mag.rounds <= 0) return;
  mag.rounds--;
  combat.slots.set(w.id,mag);
  // All modes spend the same magazine and share the next-fire deadline.
  let interval = w.fireRate;
  if (secondary?.burstCount) {
    if (now > combat.next + 150) mag.burst = 0;
    mag.burst++;
    const last = mag.burst >= secondary.burstCount || !mag.rounds;
    interval = last ? Math.max(w.fireRate, secondary.burstCooldown) : secondary.burstGap;
    if (last) mag.burst = 0;
  } else mag.burst = 0;
  combat.next=Math.max(now,combat.next)+1000*interval;
  const targets=()=>[...ctx.enemyMgr.getMeshes(),...(ctx.barrels?.getMeshes() || [])];
  function damage(enemy,amount,hit){
    const previous=ctx.remoteDamage;
    ctx.remoteDamage=true;
    try {
      if (enemy.kind==='barrel') ctx.barrels.damage(enemy,amount,0,{team:'ally',remote:true});
      else enemy.takeDamage(amount,hit);
    } finally { ctx.remoteDamage=previous; }
  }
  const profile=ballisticProfileFor(w);
  if (profile) {
    ctx.ballistics.spawn({origin,dir:aim,profile,weaponProfile:w,weapon:{getEnemyMeshes:targets,colliders:ctx.colliders,resolveRemoteHit:damage}});
    return;
  }
  const meshes=targets();
  const right=new Vector3().crossVectors(aim,up).normalize();
  if (!right.lengthSq()) right.set(1,0,0);
  const vertical=new Vector3().crossVectors(right,aim);
  const dir=new Vector3();
  for(let i=0;i<w.pellets;i++) {
    dir.copy(aim);
    if(w.pellets>1){
      const a=Math.random()*Math.PI*2, r=Math.sqrt(Math.random())*w.spread;
      dir.addScaledVector(right,Math.cos(a)*r).addScaledVector(vertical,Math.sin(a)*r).normalize();
    }
    const targetHit=firstVisibleEnemyHit(ray,meshes,origin,dir,w.range);
    if (!targetHit) continue;
    const impact=traceAimRay(origin,dir,w.range,{colliders:ctx.colliders,targetHit,penetration:penetrationFor(w)});
    if (!impact.hit) continue;
    const enemy=findEnemyFromObject(impact.hit.object);
    const part=impact.hit.object.userData?.part==='head'?'head':'body';
    damage(enemy,shotDamage(w,impact.distance,{part,mul:impact.damageMul??1}),{part,from:origin});
  }
}

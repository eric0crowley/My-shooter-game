import { anyColliderSegmentHit } from '../core/ColliderBvh.js';
import { isSegmentBlockedBySmoke } from '../combat/TacticalGear.js';

// Shared by practice and team/S&D bots. Inputs are world-space feet (shooter)
// and an eye/chest aim point (target). Scratch objects keep LOS allocation-free.
export const BOT_EYE_HEIGHT = 1.55;

// A short interruption preserves combat contact; only a continuous 1.2-second
// loss starts a fresh reaction period when an opponent is acquired again.
export function loseBotContact(bot, dt) {
  if (!bot.inContact) return;
  bot.lostContact = (bot.lostContact || 0) + dt;
  if (bot.lostContact > 1.2) { bot.inContact = false; bot.lostContact = 0; }
}

const losFrom = { x: 0, y: 0, z: 0 };
const losTo = { x: 0, y: 0, z: 0 };
export function botLineOfSight(from, target, colliders, eyeHeight = BOT_EYE_HEIGHT) {
  losFrom.x = from.x; losFrom.y = (from.y || 0) + eyeHeight; losFrom.z = from.z;
  losTo.x = target.x; losTo.y = Number.isFinite(target.y) ? target.y : 1.4; losTo.z = target.z;
  if (isSegmentBlockedBySmoke(losFrom, losTo)) return false;
  if (anyColliderSegmentHit(losFrom, losTo, colliders)) return false;
  const terrainFn = typeof colliders?.terrainHeightAt === 'function' ? colliders.terrainHeightAt : null;
  if (terrainFn) {
    const dx = losTo.x - losFrom.x, dy = losTo.y - losFrom.y, dz = losTo.z - losFrom.z;
    const dist = Math.hypot(dx, dy, dz);
    const steps = Math.min(48, Math.max(2, Math.ceil(dist / 2.5)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = losFrom.x + dx * t, sy = losFrom.y + dy * t, sz = losFrom.z + dz * t;
      if (sy < terrainFn(sx, sz) - 0.08) return false;
    }
  }
  return true;
}

/** Last-moment shot gate, AFTER shooter movement; acquisition is not permission
 * to damage a cached target. Keep the existing horizontal shootRange tuning. */
export function canBotShoot(bot, actor, target, colliders) {
  if (bot.alive === false || !actor || actor.alive === false || !target) return false;
  // Training-only onboarding ceasefire, set by Phase2Runtime from the live
  // tutorial: a first-timer is never shot while reading how to move or reload.
  if (bot.manager?.practiceCeasefire) return false;
  if ((bot.flashedUntil || 0) > (bot.manager?.elapsed ?? 0)) return false;
  const from = bot.group.position;
  if (![from.x, from.z, target.x, target.z, bot.shootRange].every(Number.isFinite)) return false;
  if (Math.hypot(target.x - from.x, target.z - from.z) > bot.shootRange) return false;
  return botLineOfSight(from, target, colliders, bot.eyeHeight || BOT_EYE_HEIGHT);
}

// Direct practice and survival targets, not objective director assignments.
// Keep solo and zombie LOS lazy until after detection and wander checks.
export function selectPracticeTarget(enemy, player, colliders) {
  const candidates = Array.isArray(player) ? player : [player];
  let targetPlayer = null;
  let visiblePriority = false;
  const rankSight = enemy.kind === 'bot' && candidates.length > 1;
  let target = null;
  let distance = Infinity;
  const from = enemy.group.position;
  for (const candidate of candidates) {
    if (!candidate?.camera?.position || candidate.alive === false) continue;
    const candidateDistance = Math.hypot(
      candidate.camera.position.x - from.x,
      candidate.camera.position.z - from.z
    );
    // A nearer player behind cover must not blind a guard to exposed teammates.
    if (visiblePriority && candidateDistance >= distance) continue;
    const visible = rankSight && candidateDistance <= enemy.detectRange && enemy.hasLineOfSight(candidate.camera.position, colliders);
    if (visible !== visiblePriority ? visible : candidateDistance < distance) {
      visiblePriority = visible;
      targetPlayer = candidate;
      target = candidate.camera.position;
      distance = candidateDistance;
    }
  }
  return {targetPlayer, target, distance, visible: rankSight ? visiblePriority : undefined};
}

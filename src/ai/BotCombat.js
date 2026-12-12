import { segmentBoxEntry } from '../core/collision.js';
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
  for (let i = 0; i < colliders.length; i++) {
    if (segmentBoxEntry(losFrom, losTo, colliders[i]) !== null) return false;
  }
  return true;
}

/** Last-moment shot gate, AFTER shooter movement; acquisition is not permission
 * to damage a cached target. Keep the existing horizontal shootRange tuning. */
export function canBotShoot(bot, actor, target, colliders) {
  if (bot.alive === false || !actor || actor.alive === false || !target) return false;
  if ((bot.flashedUntil || 0) > (bot.manager?.elapsed ?? 0)) return false;
  const from = bot.group.position;
  if (![from.x, from.z, target.x, target.z, bot.shootRange].every(Number.isFinite)) return false;
  if (Math.hypot(target.x - from.x, target.z - from.z) > bot.shootRange) return false;
  return botLineOfSight(from, target, colliders, bot.eyeHeight || BOT_EYE_HEIGHT);
}

import { sameObjectiveLevel } from '../modes/ObjectiveSpace.js';
// v1.3 Search & Destroy bot director. Owns the round flow for the bots: puts
// both teams on their spawns, hands out the bomb, picks the attack plan, keeps
// defenders on their sites and rotates them on a callout, and drives every
// bot (allies included) through targeting, shooting, planting and defusing.
// Allies fight the enemy bots directly (bot-vs-bot damage); the player can
// never hit an ally (EnemyManager.getMeshes excludes them).

import * as THREE from 'three';
import { markSelectiveGlow } from '../render/SelectiveGlow.js';
import { getBotDifficulty, botHitChance, botDamage, reactionTime, DEFAULT_BOT_DIFFICULTY } from './BotDifficulty.js';
import { SND, SND_NAMES, sndAssignments } from '../modes/SearchDestroy.js';
import { spawnFloorAt } from '../core/collision.js';
import { canBotShoot, loseBotContact } from './BotCombat.js';
import { pickCover, personaFor, shouldRetreat, coverPeekPoint, hears } from './BotTactics.js';
import { shareSquadContact, activeSquadAssist, coordinateEngagement } from './BotCoordination.js';
import { isSegmentBlockedBySmoke } from '../combat/TacticalGear.js';

import { BOT_GRENADE, shouldThrow, planLob, allyInBlast, canSeePoint } from './BotGrenade.js';
import { BOT_SLIDE, shouldSlide, beginSlide } from './BotSlide.js';
const VIEW_COS = Math.cos(THREE.MathUtils.degToRad(75)); // 150° vision cone
const NEAR_SENSE = 9; // a bot always notices someone this close (footsteps)
const RETARGET = .15;

export function markerTexture(color) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
  g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 4;
  g.beginPath?.(); g.moveTo?.(32, 54); g.lineTo?.(10, 16); g.lineTo?.(54, 16); g.closePath?.(); g.fill?.(); g.stroke?.();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class SndDirector {
  /** state: SearchDestroyState; layout: { sites, attackerSpawns, defenderSpawns } */
  constructor(manager, state, layout) {
    this.m = manager; this.state = state; this.layout = layout;
    this.plan = 'A'; this.callout = null; this.calloutAge = 0;
    this.bombMesh = null; this.bombLight = null; this.blink = 0;
    this.allyMarker = null;
    // v1.8: bots react to gunfire they can hear. S&D keeps its site discipline, team modes roam.
    this.investigateHeard = false;
    this.heardCount = 0;
  }

  get bots() { return (this.m?.enemies || []).filter(e => e.kind === 'bot'); }
  teamBots(team) { return this.bots.filter(b => b.team === team); }
  sideBots(side) { return this.teamBots(this.state.teamOf(side)); }
  spawnsFor(side) { return side === 'att' ? this.layout.attackerSpawns : this.layout.defenderSpawns; }
  /** Player is passed in because the director never stores it. */
  alive(player) {
    const out = { att: 0, def: 0 };
    for (const b of this.bots) if (b.alive) out[this.state.sideOf(b.team)]++;
    if (player && player.alive !== false) out[this.state.playerSide]++;
    return out;
  }

  /** Create the 7 bots once per match (3 allies + 4 enemies). */
  createTeams(EnemyClass, scene) {
    const allyCount = SND.teamSize - 1, enemyCount = SND.teamSize;
    let slot = 0;
    for (let i = 0; i < allyCount + enemyCount; i++) {
      const team = i < allyCount ? 'ally' : 'enemy';
      const bot = this.m.registerEnemy(new EnemyClass(scene, new THREE.Vector3(0, 0, 0), this.m, 'bot', { team }));
      bot.slot = slot++; bot.team = team;
      bot.sndName = team === 'ally' ? SND_NAMES.ally[i % SND_NAMES.ally.length] : SND_NAMES.enemy[(i - allyCount) % SND_NAMES.enemy.length];
      bot.group.userData.team = team;
      if (team === 'ally') this.addMarker(bot);
    }
    this.ensureBombMesh(scene);
  }

  addMarker(bot) {
    if (!this.allyMarker) {
      const map = markerTexture('#5fc8ff');
      this.allyMarker = map ? new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }) : null;
    }
    if (!this.allyMarker) return;
    const s = new THREE.Sprite(this.allyMarker); s.scale.set(.32, .32, .32); s.position.y = 2.25; s.renderOrder = 5;
    s.userData.ignoreHit = true; s.raycast = () => {};
    bot.group.add(s); bot.marker = s;
  }

  ensureBombMesh(scene) {
    if (this.bombMesh) return;
    const g = new THREE.Group(); g.name = 'snd-bomb';
    const body = new THREE.Mesh(new THREE.BoxGeometry(.42, .16, .28), new THREE.MeshStandardMaterial({ color: 0x3b3f2c, roughness: .7 }));
    body.position.y = .08; g.add(body);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(.18, .02, .12), new THREE.MeshStandardMaterial({ color: 0x111111 })); pad.position.set(-.06, .17, 0); g.add(pad);
    this.bombLight = new THREE.Mesh(new THREE.SphereGeometry(.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
    this.bombLight.position.set(.12, .18, 0); markSelectiveGlow(this.bombLight); g.add(this.bombLight);
    g.visible = false; scene.add(g); this.bombMesh = g;
  }

  /** Reset every bot on its side's spawns and hand out the bomb. */
  beginRound(random = Math.random) {
    const st = this.state;
    this.plan = random() < .5 ? 'A' : 'B';
    this.callout = null; this.calloutAge = 0;
    for (const side of ['att', 'def']) {
      const spawns = this.spawnsFor(side), bots = this.sideBots(side);
      const offset = this.state.teamOf(side) === 'ally' ? 1 : 0; // the player stands on spawn 0
      const sites = sndAssignments(bots.length, side, this.plan, random);
      bots.forEach((b, i) => {
        const p = spawns[(i + offset) % spawns.length];
        b.spawnAt(new THREE.Vector3(p.x, 0, p.z));
        b.respawnAt = null; b.sndSite = sites[i]; b.sndHold = null; b.sndTarget = null; b.sndRetarget = 0;
        b.lastHit = null; b.inContact = false; b.reactionLeft = 0; b.lastShotAt = -9; b.lastDamagedAt = -9; b.sndPathGoal = null;
        b.group.rotation.y = side === 'att' ? Math.PI : 0; // face the other half of the map
      });
    }
    // the player carries the bomb when attacking; otherwise a random enemy does
    if (st.playerSide === 'att') st.giveBomb('player');
    else { const att = this.sideBots('att'); if (att.length) st.giveBomb(att[Math.floor(random() * att.length)].slot); }
    this.syncBombMesh();
  }

  botBySlot(slot) { return this.bots.find(b => b.slot === slot) || null; }

  onBotDied(bot) {
    const r = this.state.actorDied(bot.slot, bot.group.position);
    if (r?.dropped) this.syncBombMesh();
    return r;
  }

  syncBombMesh() {
    const b = this.state.bomb, g = this.bombMesh; if (!g) return;
    g.visible = b.state === 'dropped' || b.state === 'planted';
    if (g.visible) g.position.set(b.pos.x, b.pos.y ?? spawnFloorAt(b.pos.x, b.pos.z, this.m.colliders || []), b.pos.z); // v1.5: on the platform / upper hall
  }

  /** Opponents of a bot: [{ pos (eye/chest point), alive, isPlayer, bot }] */
  opponentsOf(bot, player) {
    const out = [];
    for (const b of this.bots) {
      if (b === bot || !b.alive || b.team === bot.team) continue;
      const p = b.group.position;
      out.push({ pos: { x: p.x, y: p.y + 1.35, z: p.z }, bot: b });
    }
    if (bot.team === 'enemy' && player && player.alive !== false && player.camera) out.push({ pos: player.camera.position, isPlayer: true, player });
    return out;
  }

  /** Per-frame director work that is not per bot. */
  update(dt, player) {
    const st = this.state;
    this.calloutAge += dt;
    if (this.calloutAge > 12) this.callout = null;
    // bots pick up a dropped bomb by walking over it
    if (st.bomb.state === 'dropped') {
      for (const b of this.sideBots('att')) if (b.alive && st.tryPickup(b.slot, b.group.position)) { this.syncBombMesh(); this.m.onSndEvent?.('pickup', b); break; }
    }
    if (this.bombMesh?.visible && st.bomb.state === 'planted') {
      this.blink += dt * (st.bomb.fuse < 10 ? 9 : 4);
      this.bombLight.visible = Math.sin(this.blink * Math.PI) > 0;
    } else if (this.bombLight) this.bombLight.visible = true;
  }

  /**
   * Somebody fired (or something blew up) at `pos`. Every bot close enough remembers where.
   * Suppressed shots carry much less (see BotTactics.hearingRadius).
   */
  hear(pos, type = 'shot', { suppressed = false, by = null, playerNoise = false } = {}) {
    if (!pos || !Array.isArray(this.m?.enemies)) return 0;   // manager not wired yet (fixtures)
    let heard = 0;
    const now = Number.isFinite(this.m.elapsed) ? this.m.elapsed : 0;
    for (const b of this.bots) {
      if (!b.alive || b === by || (playerNoise && b.team === 'ally')) continue;
      const persona = b.persona || (b.persona = personaFor(b.slot ?? 0));
      const event = { x: pos.x, y: pos.y, z: pos.z, type, suppressed };
      if (!hears(b.group.position, event)) continue;
      // a personality scales how far it cares, not how far the sound travels
      const reach = Math.hypot(event.x - b.group.position.x, event.z - b.group.position.z);
      const limit = (type === 'explosion' ? 52 : type === 'shot' ? 38 : 11) * persona.hearScale;
      if (reach > limit) continue;
      // A nearby step must not erase a fresh explosion or gunshot clue.
      if (playerNoise && b.heard && now - b.heard.at < .8 && ['shot', 'explosion'].includes(b.heard.type)) continue;
      b.heard = { x: pos.x, z: pos.z, at: now, type };
      heard++;
    }
    this.heardCount += heard;
    return heard;
  }

  /**
   * v1.8.16: a bot that is hit while it is moving slides for about half a second. The speed itself is
   * applied by Enemy.moveToward (speedScale), the pose by EnemyManager; this only runs the clock and
   * decides when.
   */
  updateSlide(bot, dt) {
    if (bot.kind !== 'bot') return false;
    if (bot.slide?.active) return true;
    const now = Number.isFinite(this.m.elapsed) ? this.m.elapsed : 0;
    const sinceDamage = now - (bot.lastDamagedAt ?? -99);
    const target = bot.sndTarget;
    const threat = target
      ? (target.isPlayer ? target.player?.camera?.position : target.bot?.group?.position)
      : null;
    const threatDistance = threat
      ? Math.hypot(threat.x - bot.group.position.x, threat.z - bot.group.position.z)
      : Infinity;
    const moving = bot.botMoving || (bot.actualMoveSpeed ?? 0) > 0.5;
    if (!shouldSlide({
      alive: bot.alive !== false,
      sliding: !!bot.slide?.active,
      cooldown: bot.slide?.cooldown || 0,
      speed: moving ? Math.max(bot.speed || 0, 2.4) : 0,
      sinceDamage,
      threatDistance,
    })) return false;
    if (!bot.slide) bot.slide = { t: 0, dur: BOT_SLIDE.duration, cooldown: 0, active: false };
    beginSlide(bot.slide);
    this.m.onBotSlide?.(bot);
    return true;
  }

  /**
   * v1.8.15: a player who keeps hiding behind the same rock gets a grenade lobbed over it.
   * Returns true while the bot is busy (pin out), so the caller skips normal combat this frame.
   */
  updateGrenade(bot, dt, player, colliders) {
    if (bot.kind !== 'bot' || bot.alive === false) return false;
    const now = Number.isFinite(this.m.elapsed) ? this.m.elapsed : 0;
    const g = bot.grenade || (bot.grenade = { used: 0, windup: 0, cooldown: 0 });
    g.cooldown = Math.max(0, g.cooldown - dt);

    if (g.windup > 0) {
      g.windup -= dt;
      bot.botMoving = false;
      if (g.windup <= 0) {
        const from = { x: bot.group.position.x, y: bot.group.position.y + 1.35, z: bot.group.position.z };
        const aim = bot.grenadeTarget || bot.lastKnownPlayer;
        const plan = aim ? planLob(from, aim) : null;
        if (plan && typeof this.m.onBotGrenade === 'function') {
          g.used += 1;
          g.cooldown = BOT_GRENADE.cooldown;
          bot.grenadeTarget = null;
          this.m.onBotGrenade(bot, plan);
        }
      }
      return true;
    }

    // AAA-P2-2: bots deploy a tactical smoke/flash once per life in S&D when blinded or flanking
    const memory = bot.lastKnownPlayer;
    if (!bot.tacticalUsed && typeof this.m.onBotTactical === 'function' && memory && (now - memory.at) <= BOT_GRENADE.memoryTime && (bot.blindFor || 0) > 1.2) {
      bot.tacticalUsed = true;
      const kind = bot.health < bot.maxHealth * 0.55 ? 'smoke' : 'flash';
      this.m.onBotTactical(bot, kind, memory);
    }
    if (!memory || now - memory.at > BOT_GRENADE.memoryTime) { bot.blindFor = 0; return false; }
    const from = bot.group.position;
    const distance = Math.hypot(memory.x - from.x, memory.z - from.z);
    if (distance > BOT_GRENADE.maxRange + 6) { bot.blindFor = 0; return false; }
    const visible = canSeePoint(from, memory, colliders);
    bot.blindFor = visible ? 0 : (bot.blindFor || 0) + dt;
    if (!shouldThrow({ distance, blindFor: bot.blindFor, visible, used: g.used, cooldown: g.cooldown, alive: bot.alive !== false })) return false;

    const plan = planLob(from, memory);
    if (!plan) return false;
    // never drop one on a friend: one draw call worth of ally positions is nothing
    const allies = [];
    for (const other of this.m.enemies || []) {
      if (other === bot || !other.alive) continue;
      if (!this.sameTeam(bot, other)) continue;
      allies.push(other.group.position);
    }
    if (allyInBlast(plan.landing, allies)) return false;

    g.windup = BOT_GRENADE.windup;
    bot.grenadeTarget = { x: memory.x, y: memory.y ?? 0.9, z: memory.z };
    this.m.onBotGrenadeWindup?.(bot);
    return true;
  }

  /** Do two bots fight on the same side? (Free-for-all has no teams: everyone is an enemy.) */
  sameTeam(a, b) {
    if (!a || !b) return false;
    if (a.ffaId != null || b.ffaId != null || a.brId != null || b.brId != null) return false;
    return a.team != null && a.team === b.team;
  }

  /**
   * Losing a firefight? back into cover instead of strafing in the open, then
   * alternate crouch-hide behind cover with brief lateral peeks.
   */
  tryCover(bot, threat, colliders, bounds, dt, distance) {
    if (typeof bot.navigateToward !== 'function' || !threat) return false;
    const persona = bot.persona || (bot.persona = personaFor(bot.slot ?? 0));
    const now = Number.isFinite(this.m.elapsed) ? this.m.elapsed : 0;
    const sinceDamaged = now - (bot.lastDamagedAt ?? -9);
    if (!shouldRetreat(bot.health, bot.maxHealth || 100, persona, { sinceDamaged, distance })) {
      bot.cover = null;
      bot.coverPhase = null;
      return false;
    }
    if (!bot.cover || now > (bot.coverUntil || 0)) {
      bot.cover = pickCover({ from: bot.group.position, threat, colliders, maxDist: 18 });
      bot.coverUntil = now + persona.coverHold + 1.4;
      bot.coverPhase = 'hide';
      bot.coverPhaseUntil = now + 0.75;
      bot.coverPeekSide = (bot.slot & 1) ? 1 : -1;
    }
    if (!bot.cover) return false;
    const d = Math.hypot(bot.cover.x - bot.group.position.x, bot.cover.z - bot.group.position.z);
    if (d < 0.75 || (bot.coverPhase === 'peek' && d < 1.25)) {
      if (now >= (bot.coverPhaseUntil || 0)) {
        if (bot.coverPhase === 'hide') {
          bot.coverPhase = 'peek';
          bot.coverPhaseUntil = now + 0.95;
        } else {
          bot.coverPhase = 'hide';
          bot.coverPhaseUntil = now + 0.85;
        }
      }
      bot.group.rotation.y = Math.atan2(threat.x - bot.group.position.x, threat.z - bot.group.position.z);
      if (bot.coverPhase === 'peek') {
        const peek = coverPeekPoint(bot.cover, threat, bot.coverPeekSide || 1, 0.95);
        if (peek) {
          const pd = Math.hypot(peek.x - bot.group.position.x, peek.z - bot.group.position.z);
          if (pd > 0.25) {
            const speed = bot.speed;
            bot.speed = speed * 0.85;
            bot.moveToward(peek, dt, colliders, bounds, pd, true);
            bot.speed = speed;
          }
        }
        return true; // own movement; the fire gate below still runs
      }
      // Retract to the actual anchor before crouching; the arrival radius
      // alone can leave most of a peeking bot exposed.
      if (d > .18) {
        bot.navigateToward(bot.cover, dt, colliders, bounds, d, false);
        return true;
      }
      bot.botCrouch = true;
      bot.botMoving = false;
      return true;
    }
    const speed = bot.speed;
    bot.speed = speed * 1.3;
    bot.navigateToward(bot.cover, dt, colliders, bounds, d, false);
    bot.speed = speed;
    bot.group.rotation.y = Math.atan2(threat.x - bot.group.position.x, threat.z - bot.group.position.z);
    return true;
  }

  /** Pillar 4: Evade live frag grenades within 7.5m by sprinting/sliding perpendicular/away. */
  tryEvadeHazard(bot, dt, colliders, bounds) {
    const hazards = this.m.activeHazards;
    if (!hazards?.length) return false;
    const from = bot.group.position;
    let nearest = null;
    let bestD2 = 7.5 * 7.5;
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!h?.pos || h.fuse <= 0.05) continue;
      const dx = from.x - h.pos.x;
      const dz = from.z - h.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; nearest = h.pos; }
    }
    if (!nearest) return false;
    const dx = from.x - nearest.x;
    const dz = from.z - nearest.z;
    const dist = Math.hypot(dx, dz) || 0.1;
    const gx = Math.max(-bounds + 1, Math.min(bounds - 1, from.x + (dx / dist) * 6.5));
    const gz = Math.max(-bounds + 1, Math.min(bounds - 1, from.z + (dz / dist) * 6.5));
    const speed = bot.speed;
    bot.speed = speed * 1.35;
    bot.moveToward({ x: gx, z: gz }, dt, colliders, bounds, 6.5, true);
    bot.speed = speed;
    bot.botMoving = true;
    bot.group.rotation.y = Math.atan2(gx - from.x, gz - from.z);
    return true;
  }

  /** Where should this bot go now? → { x, z, hold, action } */
  goalFor(bot, player) {
    const st = this.state, side = st.sideOf(bot.team), sites = this.layout.sites;
    const slotSpot = (siteName, k = bot.slot) => { const s = sites[siteName]; const list = s.plants || [s]; return list[k % list.length]; };
    if (st.bomb.state === 'planted') {
      const bp = st.bomb.pos;
      if (side === 'def') {
        const defuser = this.closestTo(bp, this.sideBots('def').filter(b => b.alive));
        if (defuser === bot) return { x: bp.x, z: bp.z, hold: false, action: 'defuse' };
        return { ...slotSpot(st.bomb.site, bot.slot + 1), hold: true };
      }
      return { ...slotSpot(st.bomb.site, bot.slot + 1), hold: true }; // attackers guard the bomb
    }
    if (side === 'att') {
      if (st.bomb.state === 'carried' && st.bomb.carrier === bot.slot) return { ...slotSpot(this.plan, 0), hold: false, action: 'plant' };
      if (st.bomb.state === 'dropped') {
        const playerAtt = st.playerSide === 'att' && player && player.alive !== false;
        const runner = this.closestTo(st.bomb.pos, this.sideBots('att').filter(b => b.alive));
        const playerCloser = playerAtt && runner && Math.hypot(player.camera.position.x - st.bomb.pos.x, player.camera.position.z - st.bomb.pos.z) < Math.hypot(runner.group.position.x - st.bomb.pos.x, runner.group.position.z - st.bomb.pos.z);
        if (runner === bot && !playerCloser) return { x: st.bomb.pos.x, z: st.bomb.pos.z, hold: false, action: 'pickup' };
      }
      // escort: follow the plan; when the player carries the bomb, push toward the site the player heads to
      let site = this.plan;
      if (st.bomb.state === 'carried' && st.bomb.carrier === 'player' && player?.camera) {
        const p = player.camera.position, a = sites.A, b = sites.B;
        site = Math.hypot(p.x - a.x, p.z - a.z) < Math.hypot(p.x - b.x, p.z - b.z) ? 'A' : 'B';
      }
      return { ...slotSpot(site, bot.slot + 1), hold: true };
    }
    // defenders: hold the assigned site; rotate on a callout
    const site = this.callout || bot.sndSite || 'A';
    return { ...slotSpot(site, bot.slot), hold: true };
  }

  closestTo(p, bots) {
    let best = null, d = Infinity;
    for (const b of bots) { const k = Math.hypot(b.group.position.x - p.x, b.group.position.z - p.z); if (k < d) { d = k; best = b; } }
    return best;
  }

  canSense(bot, opp, colliders) {
    const from = bot.group.position, dx = opp.pos.x - from.x, dz = opp.pos.z - from.z, d = Math.hypot(dx, dz);
    if (d > Math.min(bot.detectRange, bot.shootRange * 1.05)) return false; // farther: keep playing the objective
    // Quiet crouch-walking removes the rear proximity cue, not line of sight.
    const sneaking = opp.isPlayer && opp.player?.crouchBlend >= .5 && !opp.player.sliding;
    const awareness = sneaking ? 1.5 : NEAR_SENSE;
    if (d > awareness && this.m.elapsed - (bot.lastDamagedAt ?? -9) > 2) {
      const fx = Math.sin(bot.group.rotation.y), fz = Math.cos(bot.group.rotation.y);
      if ((fx * dx + fz * dz) / Math.max(d, 1e-6) < VIEW_COS) return false;
    }
    return bot.hasLineOfSight(opp.pos, colliders);
  }

  /** One bot step (replaces Enemy.update for bots in S&D). */
  stepBot(bot, dt, player, colliders, bounds) {
    const st = this.state;
    bot.botMoving = false;
    bot.botCrouch = false;
    if (st.phase === 'prep' || st.phase === 'over') return;
    // goalFor can run more than once (or not at all during combat). Age
    // cached patrols here, once per live simulation step across directors.
    if (bot.goal) {
      bot.goalAge = (bot.goalAge || 0) + dt;
      const pos = bot.group.position;
      const arrived = Math.hypot(bot.goal.x - pos.x, bot.goal.z - pos.z) < 1.3
        && (!bot.goal.flag || sameObjectiveLevel(pos, bot.goal));
      bot.goalHeld = arrived ? (bot.goalHeld || 0) + dt : 0;
    }
    const persona = bot.persona || (bot.persona = personaFor(bot.slot ?? 0));
    const from = bot.group.position;
    const now = Number.isFinite(this.m.elapsed) ? this.m.elapsed : 0;
    // Pillar 4: Flashbang stagger — blind lateral stumble without accurate fire
    if ((bot.flashedUntil || 0) > now) {
      const side = (bot.slot & 1) ? 1 : -1;
      const sx = from.x + Math.cos(bot.group.rotation.y) * side * 2.0;
      const sz = from.z - Math.sin(bot.group.rotation.y) * side * 2.0;
      const speed = bot.speed;
      bot.speed = speed * 0.55;
      bot.moveToward({ x: sx, z: sz }, dt, colliders, bounds, 2, true);
      bot.speed = speed;
      bot.group.rotation.y += side * dt * 2.4;
      bot.botMoving = true;
      return;
    }
    // Pillar 4: Frag grenade evasion — sprint away from live grenades within blast threat radius
    if (this.tryEvadeHazard(bot, dt, colliders, bounds)) {
      st.cancelPlant?.(bot.slot);
      st.cancelDefuse?.(bot.slot);
      return;
    }
    // v1.8.15: cooking someone out of cover — while the pin is out the bot stands still and stops
    // shooting, which is the player's cue to move.
    if (this.updateGrenade(bot, dt, player, colliders)) return;
    // v1.8.16: getting shot while out in the open buys a short slide towards cover.
    this.updateSlide(bot, dt);
    // --- targeting (throttled) ---
    bot.sndRetarget = (bot.sndRetarget || 0) - dt;
    if (bot.sndRetarget <= 0) {
      bot.sndRetarget = RETARGET;
      let best = null, bestD = Infinity;
      for (const opp of this.opponentsOf(bot, player)) {
        if (!this.canSense(bot, opp, colliders)) continue;
        const d = Math.hypot(opp.pos.x - from.x, opp.pos.z - from.z);
        // Prefer a still-visible opponent over a marginally closer challenger.
        // Compare actors, not the temporary descriptors rebuilt by opponentsOf.
        const incumbent = (opp.player || opp.bot) === bot.contactActor && bot.inContact;
        const priority = incumbent ? d * .85 : d;
        if (priority < bestD) { bestD = priority; best = opp; }
      }
      bot.sndTarget = best;
      if (best) shareSquadContact(this.teamBots(bot.team), bot, best.pos, this.m.elapsed);
      if (best && st.sideOf(bot.team) === 'def') { // callout: an attacker spotted near a site
        const s = st.siteAt(best.pos.x, best.pos.z) || this.nearSite(best.pos, 14);
        if (s) { this.callout = s; this.calloutAge = 0; }
      }
    }
    const t = bot.sndTarget;
    const targetAlive = t && (t.isPlayer ? t.player.alive !== false : t.bot.alive);
    const difficulty = this.m.botDifficulty || DEFAULT_BOT_DIFFICULTY;
    if (t && targetAlive) {
      // Bot aim points were snapshots from acquisition. Refresh them even
      // between retarget ticks; player camera points are live references.
      const actor = t.isPlayer ? t.player : t.bot;
      if (bot.contactActor && bot.contactActor !== actor) {
        // A different opponent needs fresh reaction time, not the previous
        // target's accumulated accuracy or a spurious velocity spike.
        bot.inContact = false;
        bot.lastTargetPos = null;
        bot.targetSpeed = 0;
        bot.cover = bot.coverPhase = null;
      }
      bot.contactActor = actor;
      const p = t.isPlayer ? t.player.camera.position : t.bot.group.position;
      const tp = t.isPlayer ? p : { x: p.x, y: p.y + 1.35, z: p.z };
      t.pos = tp;
      const dx = tp.x - from.x, dz = tp.z - from.z, distance = Math.hypot(dx, dz);
      bot.group.rotation.y = Math.atan2(dx, dz);
      // break off any plant/defuse
      st.cancelPlant(bot.slot); st.cancelDefuse(bot.slot);
      bot.lastKnownPlayer = { x: tp.x, y: tp.y ?? 0, z: tp.z, at: Number.isFinite(this.m.elapsed) ? this.m.elapsed : 0 };
      bot.blindFor = 0;
      if (!bot.inContact) { bot.inContact = true; bot.contactTime = 0; bot.reactionLeft = reactionTime(difficulty); }
      else bot.contactTime += dt;
      bot.lostContact = 0;
      const prev = bot.lastTargetPos;
      const raw = prev && dt > 0 ? Math.hypot(tp.x - prev.x, tp.z - prev.z) / dt : 0;
      bot.targetSpeed = (bot.targetSpeed || 0) + (Math.min(12, raw) - (bot.targetSpeed || 0)) * Math.min(1, dt * 6);
      bot.lastTargetPos = { x: tp.x, z: tp.z };
      if (bot.reactionLeft > 0) bot.reactionLeft = Math.max(0, bot.reactionLeft - dt);
      bot.attackCooldown -= dt;
      // Natural combat footwork: vary strafe cadence by persona, add brief aiming pauses/crouches,
      // and back off diagonally when an opponent gets too close.
      bot.strafeT = (bot.strafeT ?? Math.random() * 1.4) - dt;
      if (bot.strafeT <= 0) {
        const pauseChance = persona.id === 'sniper' ? 0.36 : persona.id === 'cautious' ? 0.24 : 0.14;
        if (bot.strafeDir && Math.random() < pauseChance) {
          bot.strafeDir = 0;
          bot.strafeT = 0.32 + Math.random() * 0.42;
        } else {
          bot.strafeDir = bot.strafeDir ? (Math.random() < 0.72 ? -bot.strafeDir : bot.strafeDir) : (Math.random() < 0.5 ? -1 : 1);
          bot.strafeT = 0.6 + Math.random() * 0.85;
        }
      }
      // objective runners (bomb carrier, defuser, bomb pickup) keep walking while they shoot at range
      const goal = distance > 9 ? this.goalFor(bot, player) : null;
      if (goal && goal.action) {
        const gd = Math.hypot(goal.x - from.x, goal.z - from.z);
        const speed = bot.speed; bot.speed = speed * .7;
        if (gd > .6 || (goal.flag && !sameObjectiveLevel(from, goal))) {
          bot.navigateToward(goal, dt, colliders, bounds, gd, false, goal.flag ? goal.y : null);
        }
        bot.speed = speed;
        bot.group.rotation.y = Math.atan2(dx, dz);
      } else if (this.tryCover(bot, tp, colliders, bounds, dt, distance)) {
        // A crouched bot must not shoot through the wall from a standing eye point.
        if (bot.botCrouch) return;
      } else {
        const coord = distance > 5
          ? coordinateEngagement({ bot, squadBots: this.teamBots(bot.team), targetPos: tp, colliders, bounds })
          : { role: 'solo', goal: null };
        if (coord.goal) {
          const cd = Math.hypot(coord.goal.x - from.x, coord.goal.z - from.z);
          const speed = bot.speed; bot.speed = speed * .72;
          bot.navigateToward(coord.goal, dt, colliders, bounds, cd, false);
          bot.speed = speed;
          bot.group.rotation.y = Math.atan2(dx, dz);
        } else if (bot.strafeDir) {
          const forwardBias = distance < 4.5 ? -0.55 : (distance > 16 ? 0.25 : 0);
          const sx = from.x + Math.cos(bot.group.rotation.y) * bot.strafeDir * 2.2 + Math.sin(bot.group.rotation.y) * forwardBias * 1.4;
          const sz = from.z - Math.sin(bot.group.rotation.y) * bot.strafeDir * 2.2 + Math.cos(bot.group.rotation.y) * forwardBias * 1.4;
          const speed = bot.speed;
          const strafeScale = Math.min(0.82, Math.max(0.42, 0.56 * (persona.strafe || 1)));
          bot.speed = speed * strafeScale;
          bot.moveToward({ x: sx, z: sz }, dt, colliders, bounds, 2.2, true);
          bot.speed = speed;
        } else if (!bot.slide?.active && (persona.id === 'sniper' || persona.id === 'cautious' || distance > 9)) {
          bot.botCrouch = true;
        }
      }
      if (bot.attackCooldown > 0 || bot.reactionLeft > 0
        || !canBotShoot(bot, t.isPlayer ? t.player : t.bot, tp, colliders)) return;
      const tuning = getBotDifficulty(difficulty);
      bot.attackCooldown = tuning.fireRate * (.9 + Math.random() * .2);
      // bot-vs-bot duels are a bit less accurate than shots at the player (keeps fights readable)
      const shotDistance = Math.hypot(tp.x - from.x, tp.z - from.z);
      const chance = botHitChance({ difficulty, distance: shotDistance, shootRange: bot.shootRange, targetSpeed: bot.targetSpeed, sinceContact: bot.contactTime || 0 }) * (t.isPlayer ? 1 : 1.15);
      const hit = Math.random() < chance;
      bot.lastShotAt = this.m.elapsed;
      this.hear(from, 'shot', { suppressed: !!bot.suppressed, by: bot });
      this.m.onBotShot?.(from, tp, hit, t.isPlayer ? t.player : null);
      bot.operator?.shot(); bot.animatedZombie?.shot?.();
      this.m.spawnTracer(from, tp, hit);
      if (hit) {
        if (t.isPlayer) { this.m.lastAttacker = bot; t.player.damage(botDamage(difficulty, bot.damage), from); }
        else { t.bot.lastDamagedAt = this.m.elapsed; t.bot.takeDamage(bot.damage, { part: 'body', from: from.clone ? from.clone() : { ...from }, by: bot }); }
      }
      return;
    }
    loseBotContact(bot, dt);
    // Losing sight is the intended result of retreating. Finish the maneuver
    // against the last observed point without tracking a hidden opponent.
    if (bot.cover && bot.lastKnownPlayer && now < bot.coverUntil) {
      const memory = bot.lastKnownPlayer;
      const range = Math.hypot(memory.x - from.x, memory.z - from.z);
      if (this.tryCover(bot, memory, colliders, bounds, dt, range)) return;
    }
    // Pillar 4: Smoke flank & suppression fire toward recent memory when LOS breaks briefly
    if (bot.lastKnownPlayer && (now - bot.lastKnownPlayer.at) < 2.6) {
      const mem = bot.lastKnownPlayer;
      const memDist = Math.hypot(mem.x - from.x, mem.z - from.z);
      if (memDist > 2.5 && memDist <= bot.shootRange) {
        const smoked = isSegmentBlockedBySmoke(
          { x: from.x, y: (from.y || 0) + 1.5, z: from.z },
          { x: mem.x, y: (mem.y || 1.3), z: mem.z },
        );
        if (smoked) {
          // Flank laterally around smoke rather than walking blindly through it
          const side = (bot.slot & 1) ? 1 : -1;
          const fx = from.x + Math.cos(bot.group.rotation.y) * side * 3.5;
          const fz = from.z - Math.sin(bot.group.rotation.y) * side * 3.5;
          const speed = bot.speed;
          bot.speed = speed * 0.88;
          bot.moveToward({ x: fx, z: fz }, dt, colliders, bounds, 3.5, true);
          bot.speed = speed;
          bot.group.rotation.y = Math.atan2(mem.x - from.x, mem.z - from.z);
        }
        bot.suppressCooldown = Math.max(0, (bot.suppressCooldown || 0) - dt);
        if (bot.suppressCooldown <= 0 && (bot.attackCooldown || 0) <= 0 && memDist < 34) {
          bot.suppressCooldown = smoked ? 1.45 : 0.95;
          bot.attackCooldown = 0.35;
          bot.group.rotation.y = Math.atan2(mem.x - from.x, mem.z - from.z);
          const aimJitter = {
            x: mem.x + (Math.random() - 0.5) * 1.4,
            y: Math.max(0.8, (mem.y || 1.3) + (Math.random() - 0.5) * 0.5),
            z: mem.z + (Math.random() - 0.5) * 1.4,
          };
          this.hear(from, 'shot', { suppressed: !!bot.suppressed, by: bot });
          this.m.onBotShot?.(from, aimJitter, false, player);
          bot.operator?.shot();
          this.m.spawnTracer(from, aimJitter, false);
        }
      }
    }
    if ((bot.motion?.blocked || 0) >= 0.34) {
      bot.stuckElapsed = (bot.stuckElapsed || 0) + dt;
      if (bot.stuckElapsed > 1.2) {
        bot.goal = null;
        bot.cover = null;
        bot.heard = null;
        bot.squadAssist = null;
        bot.path = [];
        bot.pathTimer = 0;
        bot.stuckElapsed = 0;
      }
    } else {
      bot.stuckElapsed = 0;
    }
    // --- objective ---
    const goal = this.goalFor(bot, player);
    const assist = !goal.action ? activeSquadAssist(bot, this.m.elapsed) : null;
    if (assist) {
      const ad = Math.hypot(assist.x - from.x, assist.z - from.z);
      if (ad > 3.5) {
        const before = { x: from.x, z: from.z };
        const speed = bot.speed; bot.speed = speed * .92;
        bot.navigateToward(assist, dt, colliders, bounds, ad, false);
        bot.speed = speed;
        bot.botMoving = true;
        const mx = from.x - before.x, mz = from.z - before.z;
        if (Math.abs(mx) + Math.abs(mz) > 1e-4) bot.group.rotation.y = Math.atan2(mx, mz);
        return;
      }
      bot.squadAssist = null;
    }
    // a sound heard a moment ago is worth a look, but only when the objective can wait
    if (this.investigateHeard && bot.heard && !goal.action && this.m.elapsed - bot.heard.at < 5) {
      const hx = bot.heard.x - from.x, hz = bot.heard.z - from.z, hd = Math.hypot(hx, hz);
      if (hd > 2.5) {
        const before = { x: from.x, z: from.z };
        const speed = bot.speed;
        bot.speed = speed * .9;
        bot.navigateToward({ x: bot.heard.x, z: bot.heard.z }, dt, colliders, bounds, hd, false);
        bot.speed = speed;
        bot.botMoving = true;
        const mx = from.x - before.x, mz = from.z - before.z;
        if (Math.abs(mx) + Math.abs(mz) > 1e-4) bot.group.rotation.y = Math.atan2(mx, mz);
        return;
      }
      bot.heard = null;
    }
    const gd = Math.hypot(goal.x - from.x, goal.z - from.z);
    if (goal.action === 'plant' && gd < .8) {
      const r = st.plantTick(bot.slot, dt, from);
      if (r?.done) { this.syncBombMesh(); this.m.onSndEvent?.('planted', bot); }
      return;
    }
    if (goal.action === 'defuse' && st.canDefuse(from)) {
      const r = st.defuseTick(bot.slot, dt, from);
      if (r?.done) this.m.onSndEvent?.('defused', bot);
      return;
    }
    if (goal.action === 'pickup' && gd < 1) return; // update() handles the pickup
    if (gd < (goal.hold ? 1.1 : .5) && (!goal.flag || sameObjectiveLevel(from, goal))) { // holding: watch the likely approach and crouch-hold cover
      const look = this.watchPoint(bot);
      const cycle = (Number.isFinite(this.m.elapsed) ? this.m.elapsed : 0) * 0.55 + (bot.slot || 0) * 1.7;
      const sweep = Math.tanh(Math.sin(cycle) * 2.2) * 0.52;
      bot.group.rotation.y = Math.atan2(look.x - from.x, look.z - from.z) + sweep;
      if (!goal.action && (persona.id === 'sniper' || persona.id === 'cautious')) bot.botCrouch = true;
      return;
    }
    const before = { x: from.x, z: from.z };
    const travelScale = (gd > 13 || (goal.action && gd > 6)) ? 1.32 : (gd < 3.2 ? 0.56 : 1);
    const baseSpeed = bot.speed;
    bot.speed = baseSpeed * travelScale;
    bot.navigateToward(goal, dt, colliders, bounds, gd, false, goal.flag ? goal.y : null);
    bot.speed = baseSpeed;
    const mx = from.x - before.x, mz = from.z - before.z;
    if (Math.abs(mx) + Math.abs(mz) > 1e-4) bot.group.rotation.y = Math.atan2(mx, mz);
  }

  nearSite(p, range) {
    for (const s of Object.values(this.layout.sites)) if (Math.hypot(p.x - s.x, p.z - s.z) < range) return s.name;
    return null;
  }

  /** Defenders look toward the map's attacker half; attackers toward the site's far side. */
  watchPoint(bot) {
    const side = this.state.sideOf(bot.team);
    const spawns = this.spawnsFor(side === 'def' ? 'att' : 'def');
    return { x: (spawns[0].x + bot.group.position.x) / 2, z: spawns[0].z };
  }

  dispose(scene) {
    if (this.bombMesh) { scene.remove(this.bombMesh); this.bombMesh.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.bombMesh = null; }
  }
}

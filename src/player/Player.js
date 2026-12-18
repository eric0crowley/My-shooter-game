import { regenStep } from './Vitals.js';
import { limitSprintTurn, sprintBlend, SPRINT_MOMENTUM } from './Momentum.js';
import { absorbSpawnHit, breakSpawnShield, createSpawnShield, shieldActive, stepSpawnShield } from './SpawnShield.js';
import * as THREE from 'three';
import { resolveCircleBoxes, clamp, floorHeightAt, spawnFloorAt, landingSurfaceAt, STEP_UP, ceilingHeightAt } from '../core/collision.js';

/**
 * v1.6.2 mantle (CoD-style ledge climb): jump at a box while pushing forward and
 * the hands catch its edge — the player pulls up and stands on top.
 * maxHeight: tallest ledge above the floor you jumped from (shipping containers
 * are 2.56 m, the outpost block stack 3.05 m; sheds / houses stay out of reach).
 */
// v1.9.2: Player.update runs up to five times per frame on a slow frame. Building a Vector3 per
// direction there was ~20 short-lived objects per frame; these three scratch vectors are reused.
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _wish = new THREE.Vector3();

export const PLAYER_HEAD_CLEARANCE = .15; // eye-to-top-of-head clearance
export const MANTLE = Object.freeze({ maxHeight: 3.1, minHeight: .3, reach: 2.25, probe: .45, minSize: .7, edge: .8, headroom: 1.75 });

/**
 * Surfaces the player can stand on: walkable `floor` boxes plus every
 * climbable obstacle top (flat solid box ≤ maxHeight, ≥ minSize wide, not part
 * of the perimeter, not hanging in the air). Bots keep using `floor` boxes only.
 */
export function standSurfaces(colliders, bounds = Infinity, cfg = MANTLE) {
  const out = [];
  for (const b of colliders) {
    if (b.floor) { out.push(b); continue; }
    if (!Number.isFinite(b.maxY) || (b.minY || 0) > 0 || b.noClimb) continue;
    if (b.maxY <= STEP_UP || b.maxY > cfg.maxHeight) continue;
    if (Math.min(b.maxX - b.minX, b.maxZ - b.minZ) < cfg.minSize) continue;
    if (b.minX < -bounds + cfg.edge || b.maxX > bounds - cfg.edge || b.minZ < -bounds + cfg.edge || b.maxZ > bounds - cfg.edge) continue;
    out.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, minY: 0, maxY: b.maxY, floor: true, climb: true, src: b });
  }
  return out;
}

// First-person controller with Quake-style movement. Ground acceleration,
// friction and air control are intentionally kept small and easy to tune.
export class Player {
  constructor(camera, colliders, spawn) {
    this.camera = camera;
    this.colliders = colliders;
    this.radius = 0.5;
    this.eyeHeight = 1.7;

    // v1.1.1: walk 6.2 m/s, sprint 1.5× (9.3) — v1.1 walked at 9 m/s, so sprint
    // felt like nothing (and bots move at 2.5-3.8 m/s).
    this.groundSpeed = 6.2;
    this.groundAccel = 90.0;
    this.airAccel = 14.0;
    this.friction = 9.0;
    this.stopSpeed = 2.5;
    this.gravity = 22.0;
    this.jumpSpeed = 8.2;
    // v1.9.6: jump is edge-triggered with a short landing buffer.
    // `input.jump` is a level flag (the touch button stays true while held), so the old
    // check re-fired the moment the feet touched the ground — holding the button bunny-hopped
    // forever (1.9.1 audit item 6). Now a press is latched for jumpBufferTime and spent on the
    // first frame the player is grounded: tap just before landing still jumps, holding does not.
    this.jumpBufferTime = .12;
    this.jumpBuffer = 0;
    this.prevJumpHeld = false;
    // v1.9.6: the mirror of the buffer — walking off a ledge keeps the jump available for a
    // tenth of a second, so a press on the last step of a platform does not silently vanish.
    this.coyoteTime = .1;
    this.coyote = 0;
    this.sprintMultiplier = 1.5;
    this.landingSpeed = 0;
    this.onLand = null;
    // v0.6 crouch: lower eye, slower and steadier (Weapon reads crouchBlend).
    this.crouchHeight = 1.12;
    this.crouchSpeed = .52;
    this.crouchBlend = 0;
    // v1.1.1 slide (CODM-style): crouch while sprinting → a short low slide that
    // keeps (and tops up) your speed; jump out of it to keep the momentum.
    // v1.6.2: longer, faster, lower (the v1.1.1 slide was barely faster than a sprint).
    this.slideDuration = .95;
    this.slideSpeed = 13.5;
    this.slideFriction = 1.0;
    this.slideEye = .85;
    this.slideCooldownTime = .6;
    this.slideTime = 0;
    this.slideCooldown = 0;
    this.prevCrouch = false;
    this.onSlide = null;
    this.onSlideEnd = null;
    // v1.6.2 mantle state (see MANTLE)
    this.mantle = null;
    this.onMantle = null;
    this.onMantleEnd = null;
    this.launchFloor = 0;
    this.noJump = 0;

    this.vel = new THREE.Vector3();
    this.onGround = true;
    this.health = 100;
    this.maxHealth = 100;
    this.alive = true;
    this.downed = false;
    this.onDeath = null;
    this.onDamage = null;
    // v1.9.4 spawn protection: armed by the game at every respawn (never by reset() itself, so a
    // caller that does not ask for a shield does not silently get one).
    this.shield = createSpawnShield();
    this.shieldEnded = false;

    camera.position.copy(spawn);
    camera.position.y = this.eyeHeight;
  }

  reset(spawn, yaw = 0) {
    this.camera.position.copy(spawn);
    // v1.5: spawns may stand on a platform (multi-level maps); never on a balcony / bridge
    this.floorY = spawnFloorAt(spawn.x, spawn.z, this.colliders);
    this.camera.position.y = this.floorY + this.eyeHeight;
    this.camera.rotation.set(0, yaw, 0);
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.crouchBlend = 0; this.slideBlend = 0; this.standBlocked = false;
    this.slideTime = 0; this.slideCooldown = 0; this.prevCrouch = false;
    this.mantle = null; this.launchFloor = this.floorY; this.noJump = 0;
    this.jumpBuffer = 0; this.prevJumpHeld = false; this.coyote = 0;
    this.health = this.maxHealth;
    this.alive = true;
    this.downed = false;
    this.sinceDamage = 99;
    this.shieldEnded = false;
    this.armorFilter = null;
    this.airborneUpdate = null;
    this.gravity = 22.0;
    this.jumpSpeed = 8.2;
    this.mutators = null;
    // a respawn drops any leftover protection; the game arms a fresh one where it places the player
    if (this.shield) breakSpawnShield(this.shield);
  }

  /** True while spawn protection absorbs hits. */
  get shielded() { return shieldActive(this.shield); }

  /** Drop spawn protection early (the player fired). */
  breakShield() { return breakSpawnShield(this.shield); }

  // CoD-style regeneration (see Vitals.js); called once per simulation step.
  regen(dt, cfg) {
    this.sinceDamage = (this.sinceDamage ?? 99) + dt;
    if (this.alive && !this.downed) this.health = regenStep(this.health, this.maxHealth, this.sinceDamage, dt, cfg);
  }

  // source (optional) is the world position of the attacker or blast, used
  // for the directional damage indicator.
  damage(amount, source = null, opts = null) {
    if (!this.alive || amount <= 0) return;
    // v1.9.4 spawn protection: a freshly spawned player is not a free kill
    if (!opts?.bypassShield && absorbSpawnHit(this.shield, amount)) return;
    if (this.armorFilter && !opts?.bypassArmor) amount = this.armorFilter(amount, source);
    if (this.mutators?.oneShot && !opts?.storm && amount > 0) amount = Math.max(amount, this.health || 999);
    if (amount <= 0) return;
    const oldHealth = this.health;
    this.health = Math.max(0, this.health - amount);
    this.sinceDamage = 0;
    if (this.health < oldHealth && this.onDamage) this.onDamage(amount, source);
    if (this.health <= 0) {
      this.alive = false;
      if (this.onDeath) this.onDeath();
    }
  }

  get sliding() { return this.slideTime > 0; }
  get mantling() { return !!this.mantle; }

  /** Climbable/walkable surfaces, rebuilt when the collider list changes (barrels come and go). */
  surfaces(bounds) {
    const key = this.colliders.length + ':' + bounds;
    if (this._surfKey !== key || this._surfSrc !== this.colliders) { this._surf = standSurfaces(this.colliders, bounds); this._surfKey = key; this._surfSrc = this.colliders; }
    return this._surf;
  }

  /** Eye height above the feet right now (crouch / slide blended). */
  eyeNow() {
    const base = this.eyeHeight - (this.eyeHeight - (this.crouchHeight ?? this.eyeHeight)) * (this.crouchBlend || 0);
    return base - (base - (this.slideEye ?? base)) * (this.slideBlend || 0);
  }

  /** Try to catch a ledge ahead (airborne, pushing forward). Returns true when a mantle starts. */
  tryMantle(forward, feet, bounds) {
    const r = this.radius, px = this.camera.position.x, pz = this.camera.position.z;
    const ax = px + forward.x * (r + MANTLE.probe), az = pz + forward.z * (r + MANTLE.probe);
    let best = null;
    for (const s of this.surfaces(bounds)) {
      if (ax < s.minX || ax > s.maxX || az < s.minZ || az > s.maxZ) continue;
      const top = s.maxY;
      if (top <= feet + MANTLE.minHeight || top > feet + MANTLE.reach || top - this.launchFloor > MANTLE.maxHeight) continue;
      if (!best || top > best.maxY) best = s;
    }
    if (!best) return false;
    const top = best.maxY;
    // landing spot: a little further in, kept inside the top; it must be clear (no wall / roof on top)
    const lx = clamp(px + forward.x * (r + .55), best.minX + .05, best.maxX - .05), lz = clamp(pz + forward.z * (r + .55), best.minZ + .05, best.maxZ - .05);
    const land = r * .8;
    for (const c of this.colliders) {
      if (c === best || c === best.src) continue;
      if (lx + land < c.minX || lx - land > c.maxX || lz + land < c.minZ || lz - land > c.maxZ) continue;
      if ((c.minY || 0) < top + MANTLE.headroom && (c.maxY ?? Infinity) > top + .05) return false;
    }
    const eyeTop = this.crouchHeight ?? this.eyeHeight;
    const height = top - feet;
    this.mantle = { t: 0, dur: clamp(.28 + .1 * height, .3, .55), fx: px, fz: pz, fy: this.camera.position.y, tx: lx, tz: lz, ty: top + eyeTop, top, fwdX: forward.x, fwdZ: forward.z };
    if (this.slideTime > 0) this.endSlide();
    this.vel.set(0, 0, 0);
    this.onGround = false;
    this.onMantle?.(top - this.launchFloor);
    return true;
  }

  stepMantle(dt) {
    const m = this.mantle; m.t += dt;
    const k = Math.min(1, m.t / m.dur);
    const up = 1 - (1 - Math.min(1, k / .7)) ** 2; // pull up first (ease-out) …
    const over = Math.min(1, Math.max(0, (k - .35) / .65)); // … then roll over the edge
    const sm = over * over * (3 - 2 * over);
    this.camera.position.set(m.fx + (m.tx - m.fx) * sm, m.fy + (m.ty - m.fy) * up, m.fz + (m.tz - m.fz) * sm);
    this.crouchBlend = Math.max(this.crouchBlend || 0, .9 * Math.sin(Math.PI * Math.min(1, k * 1.1)));
    if (k >= 1) {
      this.mantle = null;
      this.crouchBlend = 1; // finishes low, then stands up through the normal crouch blend
      this.camera.position.set(m.tx, m.ty, m.tz);
      this.floorY = m.top; this.launchFloor = m.top;
      this.onGround = true; this.vel.set(m.fwdX * 2, 0, m.fwdZ * 2);
      this.noJump = .25;
      this.onMantleEnd?.(m.top);
    }
  }

  endSlide() {
    if (this.slideTime <= 0) return;
    this.slideTime = 0;
    this.slideCooldown = this.slideCooldownTime;
    this.onSlideEnd?.();
  }

  update(dt, input, bounds) {
    if (!this.alive) return;
    // v1.9.4: the protection window runs out, or ends when the player walks away from the spawn
    this.shieldEnded = stepSpawnShield(this.shield, dt, this.camera.position).ended;
    if (this.airborneUpdate) { this.airborneUpdate(dt, input, bounds); return; }
    if (this.mantle) { this.stepMantle(dt); this.prevCrouch = !!input.crouch; return; }
    this.noJump = Math.max(0, (this.noJump || 0) - dt);

    // Build movement directions from the camera, ignoring its pitch.
    const forward = _forward, right = _right;
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    right.crossVectors(forward, _up).normalize();

    // Keyboard values and the virtual joystick share the same movement path.
    const ix = (input.right ? 1 : 0) - (input.left ? 1 : 0) + (input.moveX || 0);
    const iz = (input.forward ? 1 : 0) - (input.back ? 1 : 0) + (input.moveY || 0);
    const wish = _wish.set(0, 0, 0);
    wish.addScaledVector(forward, iz);
    wish.addScaledVector(right, ix);

    let wishSpeed = 0;
    if (wish.lengthSq() > 1e-6) {
      const crouching = this.downed || (this.crouchBlend || 0) > .5;
      const sprint = !this.downed && input.sprint && iz > 0 && !crouching ? this.sprintMultiplier : 1;
      wishSpeed = this.groundSpeed * sprint * (1 - (1 - (this.crouchSpeed ?? 1)) * (this.crouchBlend || 0)) * (this.downed ? 0.45 : 1) * Math.min(1, wish.length()) * (1 - .2 * clamp(input.aim || 0, 0, 1));
      wish.normalize();
    }

    // Slide: starts on the crouch press while sprinting fast on the ground.
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    const crouchPressed = !!input.crouch && !this.prevCrouch;
    this.prevCrouch = !!input.crouch;
    const horiz = Math.hypot(this.vel.x, this.vel.z);
    if (!this.downed && crouchPressed && input.sprint && this.onGround && this.slideTime <= 0 && this.slideCooldown <= 0 && horiz > this.groundSpeed * .8) {
      const s = Math.max(horiz * 1.2, this.slideSpeed) / horiz;
      this.vel.x *= s; this.vel.z *= s;
      this.slideTime = this.slideDuration;
      this.onSlide?.();
    }
    if (this.slideTime > 0) {
      this.slideTime -= dt;
      wishSpeed = 0; // committed to the slide direction
      if (this.slideTime <= 0 || horiz < 3) { this.slideTime = Math.max(this.slideTime, 1e-6); this.endSlide(); }
    }

    // Vertical motion: gravity and a grounded jump.
    // v1.9.6: latch the press, spend it on landing (see jumpBufferTime in the constructor).
    const jumpHeld = !this.downed && !!input.jump;
    if ((!this.downed && input.jumpPressed) || (jumpHeld && !this.prevJumpHeld)) this.jumpBuffer = this.jumpBufferTime;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.prevJumpHeld = jumpHeld;
    this.vel.y -= this.gravity * dt;
    if (this.jumpBuffer > 0 && (this.onGround || this.coyote > 0) && !(this.noJump > 0)) {
      this.jumpBuffer = 0;
      this.coyote = 0;
      if (this.slideTime > 0) this.endSlide(); // slide-jump keeps the momentum
      this.vel.y = this.jumpSpeed;
      this.onGround = false;
      this.onJump?.();
    }

    // v1.9.9: remember where the body was heading before this frame's input, so the sprint turn can
    // be limited against it (a walk is untouched — see Momentum.js for why).
    const turnFromX = this.vel.x, turnFromZ = this.vel.z;

    // Ground friction gives the player a quick stop without flattening air movement.
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && speed > 0) {
      const control = Math.max(speed, this.stopSpeed);
      const drop = control * (this.slideTime > 0 ? this.slideFriction : this.friction) * dt;
      const scale = Math.max(speed - drop, 0) / speed;
      this.vel.x *= scale;
      this.vel.z *= scale;
    }

    // Accelerate toward the chosen direction while preserving some air control.
    const accel = this.onGround ? this.groundAccel : this.airAccel;
    if (wishSpeed > 0) {
      const groundCap = this.onGround && this.slideTime <= 0
        ? Math.max(wishSpeed, Math.hypot(this.vel.x, this.vel.z))
        : Infinity;
      const current = this.vel.x * wish.x + this.vel.z * wish.z;
      const add = wishSpeed - current;
      if (add > 0) {
        const amount = Math.min(accel * dt * wishSpeed, add);
        this.vel.x += amount * wish.x;
        this.vel.z += amount * wish.z;
      }
      // Roadmap 2.3: Quake-style perpendicular acceleration on diagonal input overshoots
      // wishSpeed (+17% to 10.85 m/s); cap grounded non-sliding horizontal speed cleanly.
      if (Number.isFinite(groundCap)) {
        const nextSpeed = Math.hypot(this.vel.x, this.vel.z);
        if (nextSpeed > groundCap) {
          const clampScale = groundCap / nextSpeed;
          this.vel.x *= clampScale;
          this.vel.z *= clampScale;
        }
      }
    }

    // v1.9.9: sprinting has a turning circle. Applied on the ground only — in the air the whole
    // point of air control is the little adjustments you make on the way up and down.
    if (this.onGround) {
      // the strength comes from the *wish* speed, not the current speed: a diagonal walk also
      // overshoots walk speed for a frame, and that should never feel like a car
      const heading = limitSprintTurn(turnFromX, turnFromZ, this.vel.x, this.vel.z, dt,
        { ...SPRINT_MOMENTUM, strength: sprintBlend(wishSpeed) });
      this.vel.x = heading.x;
      this.vel.z = heading.z;
      this.sprintCarve = heading.limited ? heading.blend : 0;
    } else {
      this.sprintCarve = 0;
    }

    // Resolve horizontal collisions so the player slides along arena cover.
    let nx = this.camera.position.x + this.vel.x * dt;
    let nz = this.camera.position.z + this.vel.z * dt;
    const feet = this.camera.position.y - this.eyeNow();
    const terrainAtCur = typeof this.colliders?.terrainHeightAt === 'function' ? Math.max(0, this.colliders.terrainHeightAt(nx, nz)) : 0;
    // v1.6.2 mantle: airborne + pushing forward into a ledge within reach → climb it
    if (!this.onGround && iz > .3 && this.tryMantle(forward, Math.max(terrainAtCur, feet), bounds)) return;
    [nx, nz] = resolveCircleBoxes(nx, nz, this.radius, this.colliders, Math.max(terrainAtCur, feet), STEP_UP, this.eyeNow() + PLAYER_HEAD_CLEARANCE);
    nx = clamp(nx, -bounds + this.radius, bounds - this.radius);
    nz = clamp(nz, -bounds + this.radius, bounds - this.radius);

    // Keep physical feet fixed while the eye blends down/up. Standing or
    // ending a slide cannot grow the head into a roof (C05).
    const previousCrouch = this.crouchBlend || 0, previousSlide = this.slideBlend || 0;
    const previousEye = this.eyeNow();
    this.crouchBlend = previousCrouch + (((input.crouch || this.slideTime > 0 || this.downed) ? 1 : 0) - previousCrouch) * (1 - Math.exp(-14 * dt));
    this.slideBlend = previousSlide + ((this.slideTime > 0 ? 1 : 0) - previousSlide) * (1 - Math.exp(-12 * dt));
    let ceiling = ceilingHeightAt(nx, nz, this.radius, feet, this.colliders);
    this.standBlocked = this.eyeNow() > previousEye && feet + this.eyeNow() + PLAYER_HEAD_CLEARANCE > ceiling;
    if (this.standBlocked) { this.crouchBlend = previousCrouch; this.slideBlend = previousSlide; }
    const eye = this.eyeNow();
    // Floor under the player: ground, reachable walkable obstacle top, or a solid roof landed on from above.
    const surf = this.surfaces(bounds);
    const feetCheck = Math.max(terrainAtCur, feet);
    let ground = Math.max(
      floorHeightAt(nx, nz, feetCheck, surf),
      landingSurfaceAt(nx, nz, feetCheck, this.colliders),
    );
    // A step is not traversable if it would lift the head into its roof.
    if (ground > feet && ground + eye + PLAYER_HEAD_CLEARANCE > ceiling) {
      nx = this.camera.position.x; nz = this.camera.position.z;
      ground = Math.max(
        floorHeightAt(nx, nz, feetCheck, surf),
        landingSurfaceAt(nx, nz, feetCheck, this.colliders),
      );
      ceiling = ceilingHeightAt(nx, nz, this.radius, feet, this.colliders);
    }
    this.floorY = ground;
    const stand = ground + eye;
    let y = feet + eye + this.vel.y * dt;
    // Swept head collision; stop upward velocity at the underside before the
    // next horizontal step can treat the overhead slab as a side wall.
    if (this.vel.y > 0 && y + PLAYER_HEAD_CLEARANCE > ceiling) {
      y = Math.max(feet + eye, ceiling - PLAYER_HEAD_CLEARANCE);
      this.vel.y = 0;
    }
    if (this.onGround && this.vel.y <= 0 && y > stand && y - stand < .6) y = stand; // stairs down: stay grounded
    if (y <= stand) {
      if (!this.onGround && this.vel.y < -6 && this.onLand) this.onLand(-this.vel.y);
      y = stand;
      this.vel.y = 0;
      this.onGround = true;
      this.launchFloor = ground;
    } else {
      if (this.onGround) this.launchFloor = ground; // left the floor (jump or walked off an edge)
      this.onGround = false;
    }
    // v1.9.6 coyote window: refreshed while grounded, counted down in the air.
    this.coyote = this.onGround ? this.coyoteTime : Math.max(0, this.coyote - dt);

    this.camera.position.set(nx, y, nz);
  }
}

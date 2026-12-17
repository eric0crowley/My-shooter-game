const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);

/**
 * Render-only vertical step smoothing for stairs, curbs, and terrain micro-steps.
 * Gameplay physics (`player.camera.position.y`, `player.floorY`, collision, and hitboxes)
 * remain instantaneous; this absorbs sudden grounded `floorY` steps into a transient
 * render offset that decays smoothly back to zero.
 */
export class StepSmoothing {
  constructor({ rate = 18, maxOffset = 0.58, maxStep = 0.72, minStep = 0.015 } = {}) {
    this.rate = rate;
    this.maxOffset = maxOffset;
    this.maxStep = maxStep;
    this.minStep = minStep;
    this.offsetY = 0;
    this.lastFloorY = null;
    this.wasGrounded = false;
  }

  reset() {
    this.offsetY = 0;
    this.lastFloorY = null;
    this.wasGrounded = false;
  }

  /**
   * Advance smoothing after `player.update`.
   * @returns {number} Render-only Y offset to apply during presentation.
   */
  update(dt, {
    floorY = 0,
    onGround = true,
    mantling = false,
    alive = true,
    teleported = false,
    reduceMotion = false,
  } = {}) {
    if (!alive || teleported || !Number.isFinite(floorY)) {
      this.reset();
      if (alive && Number.isFinite(floorY)) {
        this.lastFloorY = floorY;
        this.wasGrounded = !!onGround;
      }
      return 0;
    }
    if (reduceMotion) {
      this.offsetY = 0;
      this.lastFloorY = floorY;
      this.wasGrounded = !!onGround;
      return 0;
    }

    if (onGround && !mantling) {
      if (this.wasGrounded && this.lastFloorY !== null) {
        const delta = floorY - this.lastFloorY;
        if (Math.abs(delta) > this.minStep && Math.abs(delta) <= this.maxStep) {
          this.offsetY = clamp(this.offsetY - delta, -this.maxOffset, this.maxOffset);
        } else if (Math.abs(delta) > this.maxStep) {
          // Teleport / respawn discontinuity: snap cleanly rather than interpolating a jump.
          this.offsetY = 0;
        }
      }
      this.lastFloorY = floorY;
      this.wasGrounded = true;
    } else {
      if (mantling) this.offsetY = 0;
      this.lastFloorY = floorY;
      this.wasGrounded = false;
    }

    if (Number.isFinite(dt) && dt > 0 && Math.abs(this.offsetY) > 1e-5) {
      this.offsetY *= Math.exp(-this.rate * Math.min(dt, 0.05));
      if (Math.abs(this.offsetY) < 0.0005) this.offsetY = 0;
    }
    return this.offsetY;
  }
}

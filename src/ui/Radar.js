// Rotating radar mini-map (design cue: bl_MiniMap / bl_MMCompass in the sample
// APK; original canvas implementation, no third-party code).

// Converts a world offset into camera-relative coordinates for a YXZ camera.
// forward > 0 means in front of the player, right > 0 means to the right.
export function toLocal(dx, dz, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { right: dx * c - dz * s, forward: -dx * s - dz * c };
}

// Radar pixel position (player forward = up). Points outside range are pinned
// to the rim so the player still sees the direction of a distant threat.
export function worldToRadar(dx, dz, yaw, range, radiusPx) {
  const { right, forward } = toLocal(dx, dz, yaw);
  const distance = Math.hypot(right, forward);
  const scale = radiusPx / range;
  let x = right * scale, y = -forward * scale;
  const inside = distance <= range;
  if (!inside && distance > 0) {
    const k = (radiusPx - 3) / (distance * scale);
    x *= k; y *= k;
  }
  return { x, y, inside, distance };
}

// Angle (radians, clockwise from straight ahead) from the player to a source.
export function relativeBearing(playerPos, yaw, sourcePos) {
  const { right, forward } = toLocal(sourcePos.x - playerPos.x, sourcePos.z - playerPos.z, yaw);
  return Math.atan2(right, forward);
}

export class Radar {
  constructor(canvas, colliders, bounds, range = 26) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext?.('2d') || null;
    this.colliders = colliders;
    this.bounds = bounds;
    this.range = range;
    this.timer = 0;
    this.enabled = true;
  }

  /**
   * v1.9.2: `source` is an object OR a function that builds the data. The frame passes a function,
   * because collecting enemies/pickups/barrels costs five array allocations and this canvas only
   * redraws 15 times a second — at 60-120 FPS that was ~300 throwaway arrays per second for nothing.
   */
  update(dt, source) {
    if (!this.ctx || !this.enabled) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1 / 15;
    this.draw(typeof source === 'function' ? source() : source);
  }

  draw({ position, yaw, enemies = [], pickups = [], barrels = [], allies = [], grenades = [], marks = [], storm = null, waypoint = null, flight = null }) {
    const ctx = this.ctx, canvas = this.canvas;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const size = canvas.clientWidth || 132;
    if (canvas.width !== Math.round(size * dpr)) { canvas.width = Math.round(size * dpr); canvas.height = Math.round(size * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath(); ctx.arc(r, r, r - 1, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(8, 16, 18, 0.62)'; ctx.fillRect(0, 0, size, size);

    // Range rings and the compass "north" marker (world -Z).
    ctx.strokeStyle = 'rgba(160, 230, 220, 0.14)'; ctx.lineWidth = 1;
    for (const k of [0.33, 0.66]) { ctx.beginPath(); ctx.arc(r, r, r * k, 0, Math.PI * 2); ctx.stroke(); }

    // Cover blocks (rotated rectangles).
    const scale = (r - 2) / this.range;
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(yaw);
    ctx.scale(scale, scale);
    ctx.translate(-position.x, -position.z);
    ctx.fillStyle = 'rgba(190, 200, 188, 0.30)';
    for (const b of this.colliders) {
      if (b.barrel) continue;
      ctx.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
    }
    if (storm) {
      if (storm.nextRadius > 0.25) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 224, 112, 0.72)';
        ctx.lineWidth = 1.4 / scale;
        ctx.setLineDash([4 / scale, 4 / scale]);
        ctx.beginPath();
        ctx.arc(storm.nextCenter.x, storm.nextCenter.z, storm.nextRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (storm.radius > 0.25) {
        ctx.strokeStyle = 'rgba(56, 216, 255, 0.95)';
        ctx.lineWidth = 2 / scale;
        ctx.beginPath();
        ctx.arc(storm.center.x, storm.center.z, storm.radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (flight?.active && flight.start && flight.end) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 224, 128, 0.78)';
      ctx.lineWidth = 1.6 / scale;
      ctx.setLineDash([4 / scale, 4 / scale]);
      ctx.beginPath();
      ctx.moveTo(flight.start.x, flight.start.z);
      ctx.lineTo(flight.end.x, flight.end.z);
      ctx.stroke();
      ctx.setLineDash([]);
      if (flight.plane && (flight.progress ?? 0) < 1) {
        ctx.translate(flight.plane.x, flight.plane.z);
        ctx.rotate(Math.atan2(flight.end.z - flight.start.z, flight.end.x - flight.start.x));
        const s = 5.5 / scale;
        ctx.fillStyle = '#ffe082';
        ctx.beginPath();
        ctx.moveTo(s, 0); ctx.lineTo(-s * 0.5, -s * 0.75); ctx.lineTo(-s * 0.25, 0); ctx.lineTo(-s * 0.5, s * 0.75);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();

    const dot = (p, color, radius, pin = false) => {
      const q = worldToRadar(p.x - position.x, p.z - position.z, yaw, this.range, r - 2);
      if (!q.inside && !pin) return;
      ctx.fillStyle = color;
      ctx.globalAlpha = q.inside ? 1 : 0.55;
      ctx.beginPath(); ctx.arc(r + q.x, r + q.y, radius, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    };
    for (const p of pickups) dot(p.position, p.color, 2.6);
    for (const p of barrels) dot(p, '#ff7a3d', 2.4);
    for (const p of grenades) dot(p, '#ffd34d', 2.2);
    for (const p of allies) dot(p, this.allyColor || '#6fd4ff', 3.4, true);
    for (const p of enemies) dot(p, this.enemyColor || '#ff3b47', 3.2, true);
    // v1.3 objective marks (bomb sites, the bomb): a letter in a ring, pinned to the rim
    for (const m of marks) {
      const q = worldToRadar(m.x - position.x, m.z - position.z, yaw, this.range, r - 8);
      ctx.globalAlpha = q.inside ? 1 : .7;
      ctx.fillStyle = m.fill || 'rgba(20,20,20,.7)'; ctx.strokeStyle = m.color || '#ffb347'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(r + q.x, r + q.y, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = m.color || '#ffb347'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(m.label || '', r + q.x, r + q.y + .5);
      ctx.globalAlpha = 1;
    }
    if (waypoint && Number.isFinite(waypoint.x) && Number.isFinite(waypoint.z)) {
      const q = worldToRadar(waypoint.x - position.x, waypoint.z - position.z, yaw, this.range, r - 6);
      const px = r + q.x, py = r + q.y;
      ctx.save();
      ctx.globalAlpha = q.inside ? 1 : 0.85;
      ctx.fillStyle = '#ffcc47';
      ctx.strokeStyle = '#1b1404';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px, py - 5.5);
      ctx.lineTo(px + 5, py);
      ctx.lineTo(px, py + 5.5);
      ctx.lineTo(px - 5, py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // North tick on the rim.
    const north = worldToRadar(0, -1, yaw, 1, r - 9);
    ctx.fillStyle = 'rgba(230, 240, 232, 0.8)';
    ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', r + north.x, r + north.y);

    // Player arrow (always pointing up).
    ctx.fillStyle = '#e9fff6';
    ctx.beginPath(); ctx.moveTo(r, r - 7); ctx.lineTo(r + 5, r + 5); ctx.lineTo(r, r + 2); ctx.lineTo(r - 5, r + 5); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(160, 230, 220, 0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(r, r, r - 1, 0, Math.PI * 2); ctx.stroke();
  }
}

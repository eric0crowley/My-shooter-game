import { inputHint } from './InputHint.js';
// Roadmap 1.7: Interactive Tactical Big-Map + BR Inventory/Armor Inspector.
// Pure projection/formatting/drawing helpers plus a self-contained DOM overlay
// toggled via `M` or tapping the minimap radar.

const SLOT_LABELS = Object.freeze({
  rifle: 'تفنگ تهاجمی',
  shotgun: 'شات‌گان',
  sniper: 'تک‌تیرانداز',
  pistol: 'تپانچه',
});

const BR_ARMOR_ABSORB_PCT = 60;

const TIER_COLORS = Object.freeze({
  S: '#ffd147',
  A: '#b87cff',
  B: '#58d6ff',
});

/** Project world (x, z) into 2D Big-Map canvas pixels [pad .. size - pad]. */
export function worldToMapPx(x, z, bounds = 120, size = 400, pad = 18) {
  const b = Math.max(1, Number(bounds) || 120);
  const span = Math.max(1, size - pad * 2);
  return {
    x: pad + ((x + b) / (2 * b)) * span,
    y: pad + ((z + b) / (2 * b)) * span,
  };
}

/** Inverse-project canvas pixels back to clamped world (x, z). */
export function mapPxToWorld(px, py, bounds = 120, size = 400, pad = 18) {
  const b = Math.max(1, Number(bounds) || 120);
  const span = Math.max(1, size - pad * 2);
  const nx = Math.max(0, Math.min(1, (px - pad) / span));
  const ny = Math.max(0, Math.min(1, (py - pad) / span));
  return {
    x: Math.round((nx * 2 * b - b) * 10) / 10,
    z: Math.round((ny * 2 * b - b) * 10) / 10,
  };
}

/** Convert pointer client coordinates on a CSS-scaled/bordered canvas to world (x, z). */
export function clientPointToMapWorld(clientX, clientY, rect, metrics = {}, bounds = 120, logicalSize = 440, pad = 18) {
  const borderLeft = Number(metrics?.clientLeft) || 0;
  const borderTop = Number(metrics?.clientTop) || 0;
  const rawW = Number(rect?.width) || logicalSize;
  const rawH = Number(rect?.height) || rawW;
  const cw = (Number(metrics?.clientWidth) > 0 ? Number(metrics.clientWidth) : (rawW - borderLeft * 2)) || logicalSize;
  const ch = (Number(metrics?.clientHeight) > 0 ? Number(metrics.clientHeight) : (rawH - borderTop * 2)) || cw;
  const lx = ((clientX - ((Number(rect?.left) || 0) + borderLeft)) / Math.max(1, cw)) * logicalSize;
  const ly = ((clientY - ((Number(rect?.top) || 0) + borderTop)) / Math.max(1, ch)) * logicalSize;
  return mapPxToWorld(lx, ly, bounds, logicalSize, pad);
}

/** Format StormRing snapshot text cleanly across wait / shrink / closed states. */
export function formatStormHeader(snap) {
  if (!snap) return inputHint('برای پین‌گذاری روی نقشه ضربه بزن · M بستن', 'برای ثبت مقصد نقشه را لمس کن');
  const phase = Math.max(1, Number(snap.phase) || 1);
  if (snap.state === 'closed') return `حلقه ${phase} · منطقه بسته شد · کلیک برای پین`;
  const shrinking = snap.state === 'shrink' || !!snap.shrinking;
  const rawSec = snap.timeLeft ?? snap.timer ?? 0;
  const sec = Number.isFinite(rawSec) ? Math.max(0, Math.ceil(rawSec)) : 0;
  return `حلقه ${phase} · ${shrinking ? 'در حال کوچک شدن' : 'زمان امن'} (${sec}s) · کلیک برای پین`;
}

/** Format BR armor + equipped weapons + ammo reserves for the backpack inspector. */
export function formatBrBackpack(inventory, weapon) {
  const armorVal = Math.max(0, Math.round(inventory?.armor?.value || 0));
  const armorTier = inventory?.armor?.tier || 0;
  const armorMax = inventory?.armor?.max || (armorTier === 3 ? 100 : armorTier === 2 ? 75 : armorTier === 1 ? 50 : 0);
  const ammoMap = inventory?.ammo || {};
  const allowed = weapon?.allowedSlots instanceof Set ? weapon.allowedSlots : null;
  const activeId = weapon && !weapon.unarmed ? weapon.current?.id : null;

  const slots = ['rifle', 'shotgun', 'sniper', 'pistol'].map((slotId) => {
    const w = weapon?.weapons?.find((item) => item.id === slotId) || null;
    const unlocked = !allowed || allowed.has(slotId);
    const reserve = Math.max(0, Math.round(ammoMap[slotId] ?? w?.reserve ?? 0));
    return {
      id: slotId,
      label: SLOT_LABELS[slotId] || slotId,
      equipped: !!w && unlocked,
      active: activeId === slotId,
      name: unlocked && w ? (w.displayName || w.name) : 'خالی',
      ammo: unlocked && w ? w.ammo : 0,
      mag: unlocked && w ? w.mag : 0,
      reserve,
    };
  });

  const totalAmmo = slots.reduce((sum, s) => sum + s.ammo + s.reserve, 0);
  return {
    armor: {
      tier: armorTier,
      label: armorTier > 0 ? `جلیقهٔ سطح ${armorTier}` : 'بدون زره',
      value: armorVal,
      max: armorMax,
      absorbPct: BR_ARMOR_ABSORB_PCT,
    },
    slots,
    totalAmmo,
  };
}

/** Build a pure renderable snapshot for the Big-Map canvas (safe in Node tests). */
export function buildTacticalMapState({
  world = null,
  position = { x: 0, z: 0 },
  yaw = 0,
  storm = null,
  flight = null,
  loot = [],
  allies = [],
  marks = [],
  waypoint = null,
  mode = 'br',
  aliveCount = 0,
  totalCount = 0,
} = {}) {
  const bounds = world?.bounds || 120;
  const px = position?.x || 0;
  const pz = position?.z || 0;
  const nearbyLoot = [];
  for (const entry of loot || []) {
    if (!entry?.active || !entry.item) continue;
    if (Math.hypot(entry.x - px, entry.z - pz) <= 28) {
      nearbyLoot.push({
        x: entry.x,
        z: entry.z,
        type: entry.item.type,
        tier: entry.item.tier || 1,
        color: `#${(entry.item.color || 0x5cc9ff).toString(16).padStart(6, '0')}`,
      });
    }
  }
  return {
    mapId: world?.id || 'range',
    mode,
    bounds,
    colliders: world?.colliders || [],
    pois: world?.brPois || [],
    storm,
    flight,
    nearbyLoot,
    allies,
    marks,
    waypoint,
    player: { x: px, z: pz, yaw: yaw || 0 },
    zoneName: typeof world?.zoneAt === 'function' ? world.zoneAt(px, pz) : '',
    aliveCount,
    totalCount,
  };
}

/** Draw the interactive 2D tactical map onto a square CanvasRenderingContext2D. */
export function drawTacticalMap(ctx, size, state, pad = 18) {
  if (!ctx || !state) return;
  const { bounds, colliders, pois, storm, flight = null, nearbyLoot, allies, marks, waypoint, player, mapId } = state;

  ctx.clearRect(0, 0, size, size);
  // Map surface tone
  ctx.fillStyle = (mapId === 'island' || mapId === 'alcatraz') ? '#082c3a' : mapId === 'qayen' ? '#251e16' : '#10181b';
  ctx.fillRect(0, 0, size, size);

  const tl = worldToMapPx(-bounds, -bounds, bounds, size, pad);
  const br = worldToMapPx(bounds, bounds, bounds, size, pad);
  const innerW = br.x - tl.x;
  const innerH = br.y - tl.y;

  ctx.fillStyle = (mapId === 'island' || mapId === 'alcatraz') ? '#173828' : mapId === 'qayen' ? '#362d22' : '#162124';
  ctx.fillRect(tl.x, tl.y, innerW, innerH);

  // Subtle tactical grid lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    const gx = tl.x + (innerW * i) / 6;
    const gy = tl.y + (innerH * i) / 6;
    ctx.beginPath(); ctx.moveTo(gx, tl.y); ctx.lineTo(gx, br.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tl.x, gy); ctx.lineTo(br.x, gy); ctx.stroke();
  }

  // Colliders (buildings, platforms, covers)
  const scale = innerW / (bounds * 2);
  ctx.fillStyle = 'rgba(214, 222, 218, 0.30)';
  for (const b of colliders) {
    if (b.barrel) continue;
    const p0 = worldToMapPx(b.minX, b.minZ, bounds, size, pad);
    const w = Math.max(1.2, (b.maxX - b.minX) * scale);
    const h = Math.max(1.2, (b.maxZ - b.minZ) * scale);
    ctx.fillStyle = b.floor ? 'rgba(130, 175, 160, 0.25)' : 'rgba(218, 224, 220, 0.32)';
    ctx.fillRect(p0.x, p0.y, w, h);
  }

  // Storm shading + current & next safe-zone circles
  if (storm && storm.radius > 0.25) {
    const sc = worldToMapPx(storm.center.x, storm.center.z, bounds, size, pad);
    const sr = storm.radius * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.arc(sc.x, sc.y, sr, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(22, 130, 210, 0.24)';
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#38d8ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sr, 0, Math.PI * 2);
    ctx.stroke();

    if (storm.nextRadius > 0.25) {
      const nc = worldToMapPx(storm.nextCenter.x, storm.nextCenter.z, bounds, size, pad);
      const nr = storm.nextRadius * scale;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 224, 112, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(nc.x, nc.y, nr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Nearby ground loot (<28 m)
  for (const item of nearbyLoot) {
    const p = worldToMapPx(item.x, item.z, bounds, size, pad);
    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Objective marks (S&D / Dom / HP)
  for (const m of marks) {
    const p = worldToMapPx(m.x, m.z, bounds, size, pad);
    ctx.fillStyle = m.color || '#ffb347';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0e1416';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.label || '', p.x, p.y + 0.5);
  }

  // 3-Tier BR POIs
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const poi of pois) {
    const p = worldToMapPx(poi.x, poi.z, bounds, size, pad);
    const col = TIER_COLORS[poi.tier] || '#9ad';
    ctx.fillStyle = 'rgba(10, 16, 20, 0.84)';
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText(poi.tier, p.x, p.y + 0.5);

    ctx.fillStyle = 'rgba(244, 248, 250, 0.92)';
    ctx.font = '600 9.5px sans-serif';
    ctx.fillText(poi.name, p.x, p.y + 14);
  }

  // Allies
  for (const a of allies) {
    const p = worldToMapPx(a.x, a.z, bounds, size, pad);
    ctx.fillStyle = a.downed ? '#ffae38' : '#6fd4ff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, a.downed ? 5.2 : 4.2, 0, Math.PI * 2);
    ctx.fill();
    if (a.downed) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  // Transport plane corridor + aircraft icon during BR air drop
  if (flight?.active && flight.start && flight.end) {
    const fa = worldToMapPx(flight.start.x, flight.start.z, bounds, size, pad);
    const fb = worldToMapPx(flight.end.x, flight.end.z, bounds, size, pad);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 224, 128, 0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(fa.px ?? fa.x, fa.py ?? fa.y);
    ctx.lineTo(fb.px ?? fb.x, fb.py ?? fb.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (flight.plane && (flight.progress ?? 0) < 1) {
      const fp = worldToMapPx(flight.plane.x, flight.plane.z, bounds, size, pad);
      ctx.translate(fp.x, fp.y);
      ctx.rotate(Math.atan2(fb.y - fa.y, fb.x - fa.x));
      ctx.fillStyle = '#ffe082';
      ctx.strokeStyle = '#091318';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-4, -6.5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Player heading + arrow
  const pp = worldToMapPx(player.x, player.z, bounds, size, pad);
  if (waypoint && Number.isFinite(waypoint.x) && Number.isFinite(waypoint.z)) {
    const wp = worldToMapPx(waypoint.x, waypoint.z, bounds, size, pad);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 204, 71, 0.78)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(pp.x, pp.y);
    ctx.lineTo(wp.x, wp.y);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ffcc47';
    ctx.strokeStyle = '#1b1404';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(wp.x, wp.y - 8);
    ctx.lineTo(wp.x + 7, wp.y);
    ctx.lineTo(wp.x, wp.y + 8);
    ctx.lineTo(wp.x - 7, wp.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(pp.x, pp.y);
  ctx.rotate(-(player.yaw || 0));
  ctx.fillStyle = '#e9fff6';
  ctx.strokeStyle = '#091815';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(6, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export class BrTacticalMap {
  constructor() {
    this.open = false;
    this.waypoint = null;
    this.root = null;
    this.canvas = null;
    this.ctx = null;
    this.side = null;
    this.headerZone = null;
    this.headerPhase = null;
    this.onClose = null;
    this.context = null;
    this.radarBound = false;
    this.renderTimer = 0;
  }

  ensureDom() {
    if (this.root || typeof document === 'undefined' || !document.body) return;
    const root = document.createElement('div');
    root.id = 'br-tactical-map';
    root.className = 'br-tactical-map';
    root.hidden = true;
    root.innerHTML = `
      <div class="br-map-shell">
        <div class="br-map-head">
          <div class="br-map-title">
            <strong data-map-zone>نقشهٔ تاکتیکی</strong>
            <small data-map-phase>برای پین‌گذاری روی نقشه ضربه بزن · M بستن</small>
          </div>
          <button type="button" class="br-map-close" aria-label="بستن نقشه">×</button>
        </div>
        <div class="br-map-body">
          <canvas class="br-map-canvas" width="440" height="440"></canvas>
          <aside class="br-bag-panel" aria-label="تجهیزات و کوله‌پشتی"></aside>
        </div>
      </div>`;
    document.body.appendChild(root);
    this.root = root;
    this.canvas = root.querySelector('.br-map-canvas');
    this.ctx = this.canvas?.getContext?.('2d') || null;
    this.side = root.querySelector('.br-bag-panel');
    this.headerZone = root.querySelector('[data-map-zone]');
    this.headerPhase = root.querySelector('[data-map-phase]');

    root.querySelector('.br-map-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    this.canvas?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = this.canvas.getBoundingClientRect();
      const bounds = this.context?.world?.bounds || 120;
      this.waypoint = clientPointToMapWorld(e.clientX, e.clientY, rect, this.canvas, bounds, 440, 18);
      this.renderNow();
    });
    root.addEventListener('pointerdown', (e) => {
      if (e.target === root) this.close();
    });

    if (!this.radarBound) {
      this.radarBound = true;
      const radarEl = document.getElementById('radar');
      radarEl?.addEventListener('click', (e) => {
        if (!document.body.classList.contains('playing') && !this.open) return;
        e.stopPropagation();
        this.toggle();
      });
      document.addEventListener('keydown', (e) => {
        if (this.open && e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.close();
        }
      }, true);
    }
  }

  setContext(ctx) {
    this.context = ctx;
  }

  toggle(opts = {}) {
    if (opts.onClose) this.onClose = opts.onClose;
    if (this.open) this.close();
    else this.show();
  }

  show() {
    this.ensureDom();
    if (!this.root) return;
    this.open = true;
    this.root.hidden = false;
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.renderNow();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    if (this.root) this.root.hidden = true;
    if (typeof this.onClose === 'function') this.onClose();
  }

  clear() {
    this.waypoint = null;
    this.open = false;
    if (this.root) this.root.hidden = true;
  }

  update(dt) {
    if (!this.open) return;
    this.renderTimer -= dt;
    if (this.renderTimer > 0) return;
    this.renderTimer = 0.1;
    this.renderNow();
  }

  renderNow() {
    if (!this.open || !this.ctx || !this.context) return;
    const { world, camera, storm, flight, loot, allies, inventory, weapon, aliveCount, totalCount, mode } = this.context;
    const size = 440;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    if (this.canvas.width !== Math.round(size * dpr)) {
      this.canvas.width = Math.round(size * dpr);
      this.canvas.height = Math.round(size * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const state = buildTacticalMapState({
      world,
      position: camera?.position,
      yaw: camera?.rotation?.y || 0,
      storm: storm?.snapshot?.() || null,
      flight: flight || null,
      loot,
      allies: allies || [],
      waypoint: this.waypoint,
      mode: mode || 'br',
      aliveCount,
      totalCount,
    });
    drawTacticalMap(this.ctx, size, state, 18);

    if (this.headerZone) {
      const z = state.zoneName || 'نقشهٔ تاکتیکی';
      this.headerZone.textContent = aliveCount ? `${z} · ${aliveCount}/${totalCount} زنده` : z;
    }
    if (this.headerPhase) {
      if (flight?.active && flight.phase !== 'landed') {
        this.headerPhase.textContent = flight.phase === 'aboard'
          ? 'پرش از هواپیما · برای فرود پین بزن'
          : `ارتفاع ${flight.altitude}م · ${flight.phase === 'freefall' ? inputHint('Space/E برای چتر', 'دکمهٔ چتر را لمس کن') : 'چتر باز است'}`;
      } else {
        this.headerPhase.textContent = formatStormHeader(state.storm);
      }
    }

    if (this.side) {
      const bag = formatBrBackpack(inventory, weapon);
      const dist = this.waypoint && camera?.position
        ? Math.round(Math.hypot(this.waypoint.x - camera.position.x, this.waypoint.z - camera.position.z))
        : null;
      const wpZone = this.waypoint && typeof world?.zoneAt === 'function' ? world.zoneAt(this.waypoint.x, this.waypoint.z) : '';
      const pct = bag.armor.max > 0 ? Math.min(100, Math.round((bag.armor.value / bag.armor.max) * 100)) : 0;

      this.side.innerHTML = `
        <div class="br-bag-card">
          <div class="br-bag-row"><strong>${bag.armor.label}</strong><span>${bag.armor.value}/${bag.armor.max || 0}</span></div>
          <div class="br-bag-bar"><i style="width:${pct}%"></i></div>
          <small>جذب گلوله: ${bag.armor.tier > 0 ? `${bag.armor.absorbPct}%` : '۰%'}</small>
        </div>
        <div class="br-bag-slots">
          ${bag.slots.map((s) => `
            <button type="button" class="br-bag-slot ${s.active ? 'active' : ''} ${s.equipped ? '' : 'empty'}" data-slot="${s.id}">
              <span>${s.label}</span>
              <strong>${s.name}</strong>
              <small>${s.equipped ? `${s.ammo} / ${s.reserve}` : `ذخیره: ${s.reserve}`}</small>
            </button>
          `).join('')}
        </div>
        <div class="br-bag-card br-wp-card">
          <div class="br-bag-row"><strong>پین مسیر</strong><span>${dist !== null ? `${dist} m` : 'ندارد'}</span></div>
          <small>${wpZone || 'روی نقشه کلیک کن تا علامت‌گذاری شود'}</small>
          ${this.waypoint ? '<button type="button" class="br-wp-clear">پاک کردن پین</button>' : ''}
        </div>
      `;

      this.side.querySelectorAll('.br-bag-slot[data-slot]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const slot = btn.dataset.slot;
          const idx = weapon?.weapons?.findIndex((w) => w.id === slot);
          if (idx >= 0 && (!weapon.allowedSlots || weapon.allowedSlots.has(slot))) {
            weapon.setUnarmed(false);
            weapon.switchTo(idx);
            this.renderNow();
          }
        });
      });
      this.side.querySelector('.br-wp-clear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.waypoint = null;
        this.renderNow();
      });
    }
  }
}

import * as THREE from 'three';
import { segmentBoxEntry } from '../core/collision.js';

export const COMMAND_WHEEL_ITEMS = Object.freeze([
  { id: 'attack', fa: 'حمله!', en: 'Attack!', glyph: '⚡', color: '#ff8a3a' },
  { id: 'defend', fa: 'دفاع از موقعیت', en: 'Defend', glyph: '🛡', color: '#5cb8ff' },
  { id: 'backup', fa: 'نیاز به پشتیبانی', en: 'Need Backup', glyph: '✚', color: '#6be38b' },
  { id: 'enemy', fa: 'دشمن دیده شد!', en: 'Enemy Spotted!', glyph: '⚠', color: '#ff5252' },
]);

export function raycastPingPoint(origin, dir, colliders = [], maxDist = 75) {
  if (!origin || !dir) return { x: 0, y: 1.2, z: 0, distance: 12 };
  const end = {
    x: origin.x + dir.x * maxDist,
    y: origin.y + dir.y * maxDist,
    z: origin.z + dir.z * maxDist,
  };
  let bestT = 1;
  for (let i = 0; i < colliders.length; i++) {
    const hit = segmentBoxEntry(origin, end, colliders[i]);
    const t = typeof hit === 'number' ? hit : hit?.t;
    if (Number.isFinite(t) && t >= 0 && t < bestT) bestT = t;
  }
  if (dir.y < -0.02) {
    const groundT = (0 - origin.y) / (dir.y * maxDist);
    if (groundT > 0 && groundT < bestT) bestT = groundT;
  }
  const dist = Math.max(1.5, Math.min(maxDist, bestT * maxDist));
  return {
    x: origin.x + dir.x * dist,
    y: Math.max(0.25, origin.y + dir.y * dist),
    z: origin.z + dir.z * dist,
    distance: Math.round(dist),
  };
}

export class TacticalCommsController {
  constructor({ document, scene, camera, colliders, combatFeed, soundEffects, getLang }) {
    this.document = document;
    this.scene = scene;
    this.camera = camera;
    this.colliders = colliders;
    this.combatFeed = combatFeed;
    this.soundEffects = soundEffects;
    this.getLang = getLang || (() => 'fa');

    this.wheelEl = document?.getElementById('command-wheel') || null;
    this.markerEl = document?.getElementById('ping-marker') || null;
    this.activePing = null;
    this.beacon = null;
    this.wheelOpen = false;
    this._proj = new THREE.Vector3();

    this.buildWheel();
  }

  buildWheel() {
    if (!this.wheelEl) return;
    this.wheelEl.textContent = '';
    const en = this.getLang() === 'en';
    for (let i = 0; i < COMMAND_WHEEL_ITEMS.length; i++) {
      const item = COMMAND_WHEEL_ITEMS[i];
      const btn = this.document.createElement('button');
      btn.type = 'button';
      btn.className = 'cw-item';
      btn.dataset.cmd = item.id;
      btn.style.setProperty('--cw-color', item.color);
      btn.innerHTML = `<span>${item.glyph}</span><b>${en ? item.en : item.fa}</b><small>${i + 1}</small>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.issueCommand(item.id);
        this.setWheelOpen(false);
      });
      this.wheelEl.appendChild(btn);
    }
  }

  setWheelOpen(open) {
    this.wheelOpen = !!open;
    if (this.wheelEl) {
      if (this.wheelOpen) this.buildWheel();
      this.wheelEl.hidden = !this.wheelOpen;
    }
  }

  toggleWheel() {
    this.setWheelOpen(!this.wheelOpen);
    return this.wheelOpen;
  }

  placePing(kindId = 'enemy') {
    const item = COMMAND_WHEEL_ITEMS.find(c => c.id === kindId) || COMMAND_WHEEL_ITEMS[3];
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const cols = typeof this.colliders === 'function' ? this.colliders() : (this.colliders || []);
    const hit = raycastPingPoint(this.camera.position, dir, cols);
    this.activePing = { ...hit, item, life: 6.5 };

    if (this.scene) {
      if (!this.beacon) {
        this.beacon = new THREE.Mesh(
          new THREE.RingGeometry(0.28, 0.42, 16),
          new THREE.MeshBasicMaterial({ color: item.color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
        );
        this.beacon.rotation.x = -Math.PI / 2;
        this.scene.add(this.beacon);
      }
      this.beacon.material.color.set(item.color);
      this.beacon.position.set(hit.x, Math.max(0.08, hit.y * 0.25), hit.z);
      this.beacon.visible = true;
    }
    this.soundEffects?.ui?.('choose');
    return this.activePing;
  }

  issueCommand(kindId = 'attack') {
    const item = COMMAND_WHEEL_ITEMS.find(c => c.id === kindId) || COMMAND_WHEEL_ITEMS[0];
    const ping = this.placePing(item.id);
    const en = this.getLang() === 'en';
    this.combatFeed?.showBanner?.(`${item.glyph} ${en ? item.en : item.fa}`, `${ping.distance}m`, 'wave');
    return ping;
  }

  reset() {
    this.activePing = null;
    this.setWheelOpen(false);
    if (this.markerEl) this.markerEl.hidden = true;
    if (this.beacon) this.beacon.visible = false;
  }

  update(dt) {
    if (!this.activePing) {
      if (this.markerEl) this.markerEl.hidden = true;
      return;
    }
    this.activePing.life -= dt;
    if (this.activePing.life <= 0) {
      this.reset();
      return;
    }
    if (!this.markerEl || !this.camera) return;
    this._proj.set(this.activePing.x, this.activePing.y + 0.3, this.activePing.z).project(this.camera);
    if (this._proj.z > 1) {
      this.markerEl.hidden = true;
      return;
    }
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;
    const x = Math.max(24, Math.min(w - 24, (this._proj.x * 0.5 + 0.5) * w));
    const y = Math.max(24, Math.min(h - 24, (-this._proj.y * 0.5 + 0.5) * h));
    const dist = Math.round(Math.hypot(this.activePing.x - this.camera.position.x, this.activePing.z - this.camera.position.z));
    this.markerEl.hidden = false;
    this.markerEl.style.left = `${Math.round(x)}px`;
    this.markerEl.style.top = `${Math.round(y)}px`;
    this.markerEl.style.setProperty('--ping-color', this.activePing.item.color);
    this.markerEl.textContent = `${this.activePing.item.glyph} ${dist}m`;
  }
}

// v1.4 Domination flag markers: a pole, a cloth in the owner's colour, a
// ground ring that fills with capture progress, and a letter sprite.
// 4 draws per flag; colours only change on ownership/progress changes.

import * as THREE from 'three';

export const FLAG_COLORS = { ally: 0x3fa9ff, enemy: 0xff4a3d, none: 0xe8e2d0 };

function letterTexture(letter) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
  g.fillStyle = 'rgba(10,12,16,.72)'; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 32, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class DomFlags {
  constructor(scene) { this.scene = scene; this.items = []; this.t = 0; }

  build(flags) {
    this.clear();
    const poleGeo = new THREE.CylinderGeometry(.04, .05, 3, 6); poleGeo.translate(0, 1.5, 0);
    const clothGeo = new THREE.PlaneGeometry(.9, .55); clothGeo.translate(.45, 2.65, 0);
    for (const f of flags) {
      const g = new THREE.Group(); g.name = `dom-flag-${f.name}`; g.position.set(f.x, f.y || 0, f.z); // v1.5: zones on a raised platform
      const pole = new THREE.Mesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x9a9a9a, metalness: .6, roughness: .4 }));
      const clothMat = new THREE.MeshBasicMaterial({ color: FLAG_COLORS.none, side: THREE.DoubleSide });
      const cloth = new THREE.Mesh(clothGeo, clothMat);
      const ringMat = new THREE.MeshBasicMaterial({ color: FLAG_COLORS.none, transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(new THREE.RingGeometry(f.r - .18, f.r, 48, 1, 0, Math.PI * 2), ringMat);
      ring.rotation.x = -Math.PI / 2; ring.position.y = .04;
      const fill = new THREE.Mesh(new THREE.RingGeometry(f.r - .5, f.r - .2, 48, 1, 0, Math.PI * 2), ringMat.clone());
      fill.rotation.x = -Math.PI / 2; fill.position.y = .05;
      if (f.hill) { ringMat.opacity = .7; } // v1.5 Hardpoint zone: a brighter ring
      const tex = letterTexture(f.name);
      const label = tex ? new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })) : null;
      if (label) { label.position.y = 3.6; label.scale.set(.8, .8, .8); label.renderOrder = 6; g.add(label); }
      for (const o of [pole, cloth, ring, fill]) { o.raycast = () => {}; o.userData.ignoreHit = true; g.add(o); }
      if (label) label.raycast = () => {};
      this.scene.add(g);
      this.items.push({ name: f.name, group: g, cloth, clothMat, ring, fill, key: '' });
    }
  }

  /** flags: TeamMatchState.flags */
  update(dt, flags) {
    this.t += dt;
    for (const it of this.items) {
      const f = flags.find(x => x.name === it.name); if (!f) continue;
      it.cloth.rotation.y = Math.sin(this.t * 2.2 + it.group.position.x) * .25; // flutter
      const key = `${f.owner}|${f.capturing}|${f.contested}|${Math.round(f.progress * 24)}`;
      if (key === it.key) continue;
      it.key = key;
      it.clothMat.color.setHex(FLAG_COLORS[f.owner || 'none']);
      it.ring.material.color.setHex(f.contested ? 0xffc04a : FLAG_COLORS[f.owner || 'none']);
      const lean = f.progress > 0 ? 'ally' : f.progress < 0 ? 'enemy' : 'none';
      const amount = Math.abs(f.progress);
      it.fill.visible = amount > .01 && Math.abs(amount - 1) > .001 || (amount > .01 && !f.owner);
      if (it.fill.visible) {
        it.fill.material.color.setHex(FLAG_COLORS[lean]);
        it.fill.geometry.dispose();
        it.fill.geometry = new THREE.RingGeometry(f.r - .5, f.r - .2, 32, 1, Math.PI / 2, -Math.PI * 2 * amount);
      }
    }
  }

  clear() {
    for (const it of this.items) {
      this.scene.remove(it.group);
      it.group.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); o.material?.map?.dispose?.(); o.material?.dispose?.(); });
    }
    this.items = [];
  }
}

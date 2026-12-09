// ?decalprobe: numeric A/B of the decal layer (pixel diff with/without), shown in the DOM.
export function createDecalProbe({ debugFlags, renderer, decals, scene, camera }) {
  if (!debugFlags?.has('decalprobe')) return null;
  return {
    n: 0,
    grab() {
      const gl = renderer.getContext();
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    },
    run() {
      const target = decals.group.getObjectByName(debugFlags.get('decalprobe') || '') || decals.group;
      const on = this.grab();
      target.visible = false;
      renderer.render(scene, camera);
      const off = this.grab();
      target.visible = true;
      renderer.render(scene, camera);
      let sum = 0, changed = 0, darker = 0, maxd = 0;
      const n = on.length / 4;
      for (let i = 0; i < on.length; i += 4) {
        const d = (off[i] + off[i + 1] + off[i + 2]) - (on[i] + on[i + 1] + on[i + 2]);
        sum += Math.abs(d);
        if (Math.abs(d) > 9) changed++;
        if (d > 9) darker++;
        if (Math.abs(d) > maxd) maxd = Math.abs(d);
      }
      let el = document.getElementById('decal-probe');
      if (!el) {
        el = document.createElement('div');
        el.id = 'decal-probe';
        el.style.cssText = 'position:fixed;z-index:999;top:4px;left:4px;color:#0f0;background:#000;font:12px monospace';
        document.body.appendChild(el);
      }
      el.textContent = `PROBE[${target.name}] mean=${(sum / n / 3).toFixed(2)} changed=${(100 * changed / n).toFixed(1)}% darker=${(100 * darker / n).toFixed(1)}% max=${maxd} counts=${JSON.stringify(decals.counts)}`;
    },
  };
}

// In-match performance telemetry context & click-to-copy handler,
// extracted from src/main.js in Milestone 0 (F1) with zero behavior change.

export function buildPerfContext({ modeName, aliveBots, tier, renderer, gpu, win = globalThis.window }) {
  let device = '';
  try {
    const render = String(gpu?.renderer || '').slice(0, 60);
    const dpr = win?.devicePixelRatio || 1;
    const cores = win?.navigator?.hardwareConcurrency || globalThis.navigator?.hardwareConcurrency || 0;
    device = [render, `DPR ${dpr.toFixed(2)}`, `cores ${cores}`].filter(Boolean).join(' · ');
  } catch {
    device = '';
  }
  return {
    mode: modeName,
    bots: aliveBots,
    tier,
    calls: (() => { try { return renderer.info.render.calls; } catch { return null; } })(),
    triangles: (() => { try { return renderer.info.render.triangles; } catch { return null; } })(),
    pixelRatio: (() => { try { return renderer.getPixelRatio(); } catch { return null; } })(),
    resolution: `${win?.innerWidth || 0}×${win?.innerHeight || 0}`,
    device,
  };
}

export function createPerfTelemetry({
  perfStats,
  perfReport,
  getContext,
  nowFn = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let perfHold = 0;
  let copyTimer = 0;

  async function onCopyClick(writeClipboard) {
    const text = perfReport.text(getContext());
    let copied = false;
    try {
      await writeClipboard(text);
      copied = true;
    } catch {
      copied = false;
    }
    if (!perfStats) return copied;
    perfStats.dataset.copied = copied ? '1' : '0';
    clearTimer(copyTimer);
    // Keep the confirmation on screen while it means something.
    copyTimer = setTimer(() => { perfStats.dataset.copied = '0'; }, 3000);
    if (!copied) {
      perfHold = nowFn() + 12000;
      perfStats.textContent = text;
      perfStats.style.whiteSpace = 'normal';
      perfStats.style.maxWidth = '92vw';
      perfStats.style.pointerEvents = 'auto';
    }
    return copied;
  }

  return {
    onCopyClick,
    isHeld: (now = nowFn()) => now < perfHold,
    getHoldUntil: () => perfHold,
  };
}

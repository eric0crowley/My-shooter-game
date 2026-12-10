// In-match operator emote picker & FPP->TPP temporary camera switching,
// extracted from src/main.js in Milestone 0 (F1) with zero behavior change.

export function createEmoteController({
  document: doc,
  getOperatorSkin,
  getSkinId,
  loadOwnRigPack,
  assetUrl,
  isRunning,
  isPlayerAlive,
  getViewMode,
  setViewMode,
  ensurePlayerBody,
  getPlayerBodyCtl,
  exitPointerLock = () => { if (doc.pointerLockElement) doc.exitPointerLock?.(); },
  warn = (...a) => console.warn(...a),
}) {
  const state = {
    btn: doc.getElementById('emote-btn'),
    panel: doc.getElementById('emote-panel'),
    item: null,
    back: null,
  };

  function emoteItem() {
    const it = getOperatorSkin(getSkinId())?.item;
    return it?.rig === 'own' && it.emotes?.length ? it : null;
  }

  function closeEmotePanel() {
    if (state.panel) state.panel.style.display = 'none';
  }

  async function playMatchEmote(e) {
    closeEmotePanel();
    const it = emoteItem();
    if (!it || !isRunning() || isPlayerAlive() === false) return;
    if (getViewMode() !== 'tpp') {
      state.back = 'fpp';
      setViewMode('tpp');
    }
    ensurePlayerBody();
    try {
      const ctl = getPlayerBodyCtl();
      const puppet = await ctl?.actor?.puppetReady;
      if (!puppet) return;
      if (!puppet.has(e.clip)) puppet.addClips(await loadOwnRigPack(it, 'lobby', assetUrl));
      ctl.emote(e.clip, { loop: !!e.loop, duration: e.kind === 'dance' ? 10 : 6 });
    } catch (err) {
      warn('Emote failed.', err);
    }
  }

  function refreshEmoteButton() {
    const it = emoteItem();
    if (state.btn) state.btn.hidden = !it;
    if (!it) {
      closeEmotePanel();
      return;
    }
    if (state.item === it) return;
    state.item = it;
    const groups = [['emote', 'حرکت‌ها'], ['dance', 'رقص‌ها']];
    state.panel.replaceChildren(...groups.flatMap(([k, t]) => {
      const list = it.emotes.filter((e) => (e.kind === 'dance') === (k === 'dance'));
      if (!list.length) return [];
      const h = doc.createElement('h4');
      h.textContent = t;
      const row = doc.createElement('div');
      row.className = 'row';
      for (const e of list) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.textContent = e.name || e.id;
        if (k === 'dance') b.className = 'dance';
        b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
        b.addEventListener('click', (ev) => { ev.stopPropagation(); void playMatchEmote(e); });
        row.append(b);
      }
      return [h, row];
    }));
  }

  function toggleEmotePanel() {
    if (!isRunning() || !emoteItem()) return;
    const open = state.panel.style.display === 'none';
    state.panel.style.display = open ? 'block' : 'none';
    if (open) exitPointerLock();
  }

  function isPanelOpen() {
    return !!(state.panel && state.panel.style.display !== 'none');
  }

  function syncReturnToFpp() {
    const ctl = getPlayerBodyCtl();
    if (state.back && ctl && !ctl.emoting && ctl.actor?.puppet && !ctl.actor.puppet.locked) {
      state.back = null;
      setViewMode('fpp');
    }
  }

  state.btn?.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
  state.btn?.addEventListener('click', (ev) => { ev.stopPropagation(); toggleEmotePanel(); });

  return {
    emoteItem,
    refreshEmoteButton,
    closeEmotePanel,
    toggleEmotePanel,
    playMatchEmote,
    isPanelOpen,
    syncReturnToFpp,
    get back() { return state.back; },
    set back(v) { state.back = v; },
  };
}

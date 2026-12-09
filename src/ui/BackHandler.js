// Pure state resolver for Android hardware Back / Escape navigation so pressing Back
// closes dialogs or pauses an active match instead of immediately killing the app.

export function resolveBackAction(state) {
  if (!state) return 'exit';
  if (state.playerCardOpen) return 'close-player-card';
  if (state.bigMapOpen) return 'close-big-map';
  if (state.hudEditorOpen) return 'close-hud-editor';
  if (state.emotePanelOpen) return 'close-emote-panel';
  if (state.crateOddsOpen) return 'close-crate-odds';
  if (state.lanOpen) return 'leave-lan';
  if (state.running && !state.gameOver) return 'pause';
  if (state.pauseOpen) return 'resume';
  if (state.gameOverOpen) return 'return-menu';
  if (state.menuOpen && state.menuTab && state.menuTab !== 'play') return 'menu-play-tab';
  return 'exit';
}

export function installBackHandler({ getState, handlers }) {
  const handle = () => {
    const action = resolveBackAction(getState?.());
    if (action === 'exit') return false;
    handlers?.[action]?.();
    return true;
  };
  if (typeof window !== 'undefined') window.__rofHandleBack = handle;
  return handle;
}

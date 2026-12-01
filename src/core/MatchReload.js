/** Build a map-change handoff. The URL keeps the chosen map even if storage is blocked. */
export function matchReloadUrl(href, mapId, mode, sessionStore) {
  let sessionSaved = false;
  try {
    if (sessionStore) {
      sessionStore.removeItem('rof-session-map');
      sessionStore.setItem('rof-autostart', mode);
      sessionSaved = sessionStore.getItem('rof-autostart') === mode;
    }
  } catch { /* private mode: use the one-shot URL handoff */ }
  const url = new URL(href);
  url.searchParams.delete('autostart');
  url.searchParams.set('map', mapId);
  if (sessionSaved) url.searchParams.delete('rof-start-once');
  else url.searchParams.set('rof-start-once', mode);
  return url.toString();
}

/** Consume only the internal one-shot marker; preserve all unrelated URL flags. */
export function consumeOneShotStart(href, replace, isMode) {
  const url = new URL(href);
  const mode = url.searchParams.get('rof-start-once');
  if (mode === null) return null;
  url.searchParams.delete('rof-start-once');
  try { replace(url.toString()); } catch { /* storage/history can be restricted */ }
  return isMode(mode) ? mode : null;
}

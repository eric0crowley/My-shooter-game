/** Menu metadata determines which maps can host a mode; the world still guards launch. */
export function mapSupportsMode(mode, map) {
  if (!map) return false;
  if (mode === 'snd') return map.snd === true;
  if (mode === 'br') return map.br === true;
  return true;
}

export function compatibleMapsForMode(mode, maps = []) {
  return (maps || []).filter((m) => mapSupportsMode(mode, m));
}

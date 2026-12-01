/** Menu metadata determines which maps can host a mode; the world still guards launch. */
export function mapSupportsMode(mode, map) {
  return !!map && (mode !== 'snd' || map.snd === true);
}

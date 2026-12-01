// v1.8.6 — view-model arm debug looks, for settling "is that a hole or just dark cloth?" from a
// single screenshot. ?armdebug=normals paints the arms with their surface normals (a hole exposes
// the interior, which shades as a hard patch), ?armdebug=solid paints them flat magenta (silhouette
// and any missing triangle read instantly).
import * as THREE from 'three';

/** A material for the given debug mode, or null when the mode is unknown (the game look is kept). */
export function armDebugMaterial(mode, three = THREE) {
  if (!mode) return null;
  if (mode === 'normals') return new three.MeshNormalMaterial({ side: three.DoubleSide });
  if (mode === 'solid') return new three.MeshBasicMaterial({ color: 0xff2fd0, side: three.DoubleSide });
  return null;
}

/** The modes the URL flag accepts. */
export const ARM_DEBUG_MODES = ['normals', 'solid'];

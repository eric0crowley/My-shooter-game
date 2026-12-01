// v1.8.8 — view-model arm debug looks, for settling "is that a hole / is that our cap?" from a
// screenshot instead of a guess.
//   ?armdebug=normals  surface normals (a hole or a back-facing patch shows a hard colour edge)
//   ?armdebug=solid    flat magenta (a hole would show the world through it)
//   ?armdebug=caps     grey arm + BRIGHT GREEN cap fans: if the dark wedge turns green, it is our cap
import * as THREE from 'three';

/** All materials a debug mode needs (the first one is used for single-material meshes). */
export function armDebugMaterials(mode, three = THREE) {
  if (!mode) return null;
  if (mode === 'normals') return [new three.MeshNormalMaterial({ side: three.DoubleSide })];
  if (mode === 'solid') return [new three.MeshBasicMaterial({ color: 0xff2fd0, side: three.DoubleSide })];
  if (mode === 'caps') return [
    new three.MeshBasicMaterial({ color: 0x8a8a8a, side: three.DoubleSide }),
    new three.MeshBasicMaterial({ color: 0x22ff55, side: three.DoubleSide }),
  ];
  return null;
}

/** The single material for the given debug mode, or null (keeps the game look). */
export function armDebugMaterial(mode, three = THREE) {
  return armDebugMaterials(mode, three)?.[0] ?? null;
}

/** The modes the URL flag accepts. */
export const ARM_DEBUG_MODES = ['normals', 'solid', 'caps'];

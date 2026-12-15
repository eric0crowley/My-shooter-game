import * as THREE from 'three';

// v1.0.1 colour grading (roadmap §5.4) without a post-processing pass.
// A full-screen LUT pass costs a render target + an extra fill of every pixel
// (≈ 1.5–3 ms on a Mali-G72 class GPU). Instead the grade is compiled INTO the
// tone-mapping step of every lit material (a few ALU ops per pixel, 0 passes,
// 0 textures). The map is fixed for the lifetime of the page, so the grade is
// baked in as constants once, before the first frame compiles any shader.
//
// Grade parameters (applied after ACES, in display-like gamma space):
//   exposure  multiplier before tone mapping (renderer.toneMappingExposure)
//   lift      added to shadows (rgb), gain multiplies highlights (rgb)
//   gamma     midtone power, saturation, contrast (around mid grey)
//   vignette  0…1 strength of a soft edge darkening (CSS overlay, no shader cost)

export const GRADES = {
  neutral: { exposure: 1.05, lift: [0, 0, 0], gain: [1, 1, 1], gamma: 1, saturation: 1, contrast: 1, vignette: 0 },
  // CODM desert: warm, bright, punchy; slightly lifted warm shadows
  desert: { exposure: 1.12, lift: [.018, .012, .0], gain: [1.04, 1.0, .93], gamma: .98, saturation: 1.1, contrast: 1.07, vignette: .18 },
  // overcast steel harbour: cool highlights, slightly desaturated, firmer contrast
  harbor: { exposure: 1.04, lift: [.0, .008, .016], gain: [.96, 1.0, 1.05], gamma: 1.02, saturation: .9, contrast: 1.08, vignette: .2 },
  // training yard: near-neutral with a hint of warmth
  // v1.5 metro: cool fluorescent white, slightly green-cyan shadows, deeper vignette
  metro: { exposure: 1.1, lift: [.0, .012, .014], gain: [.98, 1.0, 1.02], gamma: 1.0, saturation: .96, contrast: 1.07, vignette: .26 },
  // v1.5 lenj dock: hot Gulf afternoon — golden highlights, warm lifted shadows, a touch more saturation
  // v1.6.1 desert outpost: harsh noon sun — bright, slightly bleached, warm dust in the shadows
  outpost: { exposure: 1.08, lift: [.025, .016, .006], gain: [1.04, 1.0, .93], gamma: 1.0, saturation: 1.02, contrast: 1.08, vignette: .18 },
  qayen: { exposure: 1.09, lift: [.02, .014, .004], gain: [1.04, 1.0, .94], gamma: .98, saturation: 1.06, contrast: 1.06, vignette: .15 },
  island: { exposure: 1.08, lift: [.004, .014, .012], gain: [1.02, 1.03, .98], gamma: .98, saturation: 1.12, contrast: 1.05, vignette: .14 },
  alcatraz: { exposure: 1.07, lift: [.004, .011, .014], gain: [.99, 1.01, 1.03], gamma: 1.0, saturation: .98, contrast: 1.06, vignette: .16 },
  lenj: { exposure: 1.1, lift: [.02, .012, .004], gain: [1.05, 1.0, .92], gamma: .98, saturation: 1.08, contrast: 1.06, vignette: .16 },
  yard: { exposure: 1.06, lift: [.008, .006, .0], gain: [1.02, 1.0, .97], gamma: 1, saturation: 1.04, contrast: 1.03, vignette: .12 },
};

const f = v => (Number.isInteger(v) ? v.toFixed(1) : String(+v.toFixed(4)));
const v3 = a => `vec3(${a.map(f).join(', ')})`;

/** GLSL for one grade (pure; unit-tested). */
export function gradeGLSL(grade) {
  const g = { ...GRADES.neutral, ...grade };
  return /* glsl */`
vec3 rofGrade(vec3 c) {
  c = sqrt(max(c, 0.0));                                   // ≈ display gamma
  c = c * ${v3(g.gain)} + ${v3(g.lift)} * (1.0 - c);       // lift / gain
  c = pow(max(c, 0.0), vec3(${f(g.gamma)}));               // midtones
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, ${f(g.saturation)});                 // saturation
  c = (c - 0.5) * ${f(g.contrast)} + 0.5;                  // contrast
  c = clamp(c, 0.0, 1.0);
  return c * c;                                            // back to linear
}`;
}

const MARK = '/* rof-grade */';

/**
 * Bake a grade into THREE.ShaderChunk (call before the first render).
 * Idempotent: re-installing replaces the previous grade. Only tone-mapped
 * materials are graded (UI-like toneMapped:false materials stay exact).
 */
export function installGrading(name = 'neutral', { chunks = THREE.ShaderChunk } = {}) {
  const grade = GRADES[name] || GRADES.neutral;
  const ORIGINAL = { pars: stripGrade(chunks.tonemapping_pars_fragment), frag: stripGrade(chunks.tonemapping_fragment) };
  if (name === 'neutral' || !GRADES[name]) {
    chunks.tonemapping_pars_fragment = ORIGINAL.pars; chunks.tonemapping_fragment = ORIGINAL.frag;
    return { name: 'neutral', grade: GRADES.neutral };
  }
  chunks.tonemapping_pars_fragment = `${ORIGINAL.pars}\n${MARK}\n${gradeGLSL(grade)}\n${MARK}`;
  chunks.tonemapping_fragment = `${ORIGINAL.frag}\n${MARK}\n#if defined( TONE_MAPPING )\n  gl_FragColor.rgb = rofGrade( gl_FragColor.rgb );\n#endif\n${MARK}`;
  return { name, grade };
}

function stripGrade(src) {
  const i = src.indexOf(MARK);
  return i < 0 ? src : src.slice(0, i).replace(/\s+$/, '');
}

/** The vignette is a CSS radial gradient over the canvas: zero GPU shader cost. */
export function applyVignette(element, strength = 0) {
  if (!element?.style) return;
  element.style.background = strength > 0
    ? `radial-gradient(ellipse at center, rgba(0,0,0,0) 58%, rgba(0,0,0,${Math.min(.6, strength * 1.6).toFixed(3)}) 100%)`
    : 'none';
}

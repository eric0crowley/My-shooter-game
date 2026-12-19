// World-space ground splat. Reuse the island's existing gravel/sand samplers;
// no overlapping decals, new draw calls or changes to the collision heightfield.
export function applyIslandGround(material, gravel, sand) {
  if (!gravel || !sand || !material.map) return;
  material.customProgramCacheKey = () => 'island-surface-v2';
  material.onBeforeCompile = shader => {
    shader.uniforms.islandGravel = { value: gravel };
    shader.uniforms.islandSand = { value: sand };
    shader.vertexShader = 'varying vec2 islandXZ;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nislandXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = `varying vec2 islandXZ;
uniform sampler2D islandGravel;
uniform sampler2D islandSand;
` + shader.fragmentShader.replace('#include <color_fragment>', `
#include <color_fragment>
vec2 pIsland = islandXZ;
vec2 apIsland = abs(pIsland);
vec3 gravel = texture2D(islandGravel, pIsland * .19).rgb;
vec3 sand = texture2D(islandSand, pIsland * .095).rgb;
float mottling = texture2D(islandGravel, pIsland * .023).g;
float wear = clamp((gravel.g - .15) * 2.4 + (mottling - .18) * 3., -.8, .8);
// Main crossroads and east-west service lanes at the port and airbase.
float lane = min(min(apIsland.x,apIsland.y), max(abs(apIsland.y - 84.), apIsland.x - 46.));
float path = 1. - smoothstep(2.3, 4.8, lane + wear);
float ruts = 1. - smoothstep(.09,.34,abs(lane - 1.22 + wear * .06));
float beach = smoothstep(101.,113.,max(apIsland.x,apIsland.y) + wear * 4.);
vec2 yard = abs(pIsland - vec2(20.,96.));
float pad = 1. - smoothstep(0.,2.,max(yard.x - 9.,yard.y - 9.) + wear);
float road = max(path,pad);
vec3 aggregate = gravel * vec3(.84,.77,.66) * (1. - .28 * ruts * path);
// Faded amber loading boundary, derivative-filtered at oblique angles.
float edgeDist = max(yard.x - 7.,yard.y - 5.5);
float pixel = max(fwidth(edgeDist),.005);
float line = (1. - smoothstep(.055,.095 + pixel, abs(edgeDist))) * min(1.,.10/pixel);
aggregate = mix(aggregate,vec3(.76,.45,.08),line * clamp(.66 + wear,.08,.88));
diffuseColor.rgb *= 1. + wear * .31;
diffuseColor.rgb = mix(diffuseColor.rgb, sand * vec3(.96,.84,.68),beach);
diffuseColor.rgb = mix(diffuseColor.rgb, aggregate,road * .94);
`).replace('#include <normal_fragment_maps>', `
#include <normal_fragment_maps>
#ifdef USE_NORMALMAP_TANGENTSPACE
  // Fade leaf relief with the same coverage as the grass albedo.
  normal = normalize(mix(normal, nonPerturbedNormal, max(beach, road)));
#endif
`);
  };
}

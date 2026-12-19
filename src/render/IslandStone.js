import { BufferGeometry, Float32BufferAttribute } from 'three';

// Unit-sized fractured stone. Tactical blocks keep flat tops and broad
// vertical faces for mantle and shot parity; coastal stacks can taper freely.
export function islandStone(coastal = false) {
  const positions = [], uv = [];
  const outline = [[-.5,-.44],[-.44,-.5],[.46,-.5],[.5,-.46],[.5,.45],[.45,.5],[-.46,.5],[-.5,.46]];
  const ring = (y, scale) => outline.map(([x,z]) => [x*scale,y,z*scale]);
  const base = ring(-.5,1);
  const ledge = ring(.46,1);
  const top = ring(.5,.94);
  if (coastal) {
    const heights = [.32,.43,.5,.39,.26,.37,.48,.42];
    for (let i=0; i<8; i++) {
      const taper = .54 + .06*((i*3)%5);
      top[i] = [outline[i][0]*taper+.06, heights[i], outline[i][1]*taper-.04];
      ledge[i][1] = heights[(i+3)%8] - .32;
      ledge[i][i%2 ? 0 : 2] *= .62;
    }
  }
  function face(a,b,c,axis) {
    for (const p of [a,b,c]) {
      positions.push(p[0],p[1],p[2]);
      uv.push(p[axis === 0 ? 2 : 0]+.5,p[axis === 1 ? 2 : 1]+.5);
    }
  }
  for (let i=0; i<8; i++) {
    const j = (i+1)%8;
    const axis = i%4 === 3 ? 0 : 2;
    for (const [lower,upper] of [[base,ledge],[ledge,top]]) {
      face(lower[i],upper[i],upper[j],axis);
      face(lower[i],upper[j],lower[j],axis);
    }
    face([0,.5,0],top[j],top[i],1);
    if (!coastal) face([0,-.5,0],base[i],base[j],1);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  return geo;
}

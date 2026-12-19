import { BufferGeometry, Float32BufferAttribute } from 'three';

// One opaque instanced mesh. Each whorl has alternating long, drooping tips
// and short forks, closed underneath for approaches up the hillside.
export function pineCrown(low = false) {
  const points = [], colors = [];
  function face(a, b, c, light) {
    for (const [x,y,z,tone] of [a,b,c]) {
      points.push(x,y,z);
      const value = light * tone;
      colors.push(value * .88, value, value * .93);
    }
  }
  const layers = [
    // radius, rim height, leader height, branch pairs
    [1.9,-1.63,-.31,14], [1.72,-1.14,.22,13], [1.47,-.61,.69,12],
    [1.19,-.10,1.08,11], [.89,.39,1.48,9], [.55,.94,1.9,7],
  ];
  layers.forEach(([radius, y, top, count], layer) => {
    if (low && layer === 1) return;
    if (low) count = Math.ceil(count * .6);
    const ring = [];
    for (let i=0; i<count*2; i++) {
      const angle = layer * 2.4 + i * Math.PI / count;
      const fork = i % 2;
      const reach = radius * (.82 + .18 * ((i*17 + layer*7)%13)/12 - fork*.32);
      const drop = .26 * ((i*7 + layer*3)%11)/10;
      ring.push([Math.cos(angle)*reach, y-drop+fork*.2, Math.sin(angle)*reach, fork ? .58 : 1.1]);
    }
    const leader = [0,top,0,.8], core = [0,y+.25,0,.26];
    ring.forEach((a,i) => {
      const b = ring[(i+1)%ring.length];
      face(leader,b,a,.72 + layer*.06);
      face(core,a,b,.53);
    });
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(points,3));
  geo.setAttribute('color', new Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

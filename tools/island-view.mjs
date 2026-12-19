// Fixed lens and camera positions for comparing the same port without HUD or bots.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir } from 'node:fs/promises';
const dir = '.cache/island-view';
await mkdir(dir,{recursive:true});
const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
await server.listen();
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:960,height:540}});
  page.on('pageerror',err=>{console.error(err);process.exitCode=1;});
  page.on('console',msg=>{if(msg.type()==='log') console.log(msg.text()); if(msg.type()==='error'){console.error(msg.text());process.exitCode=1;}});
  await page.route('**/view.html',r=>r.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(server.resolvedUrls.local[0]+'view.html');
  await page.evaluate(async()=>{
    const THREE = await import('/node_modules/three/build/three.module.js');
    const {buildIsland} = await import('/src/maps/Island.js');
    const {addSky,setSkyColors} = await import('/src/render/Sky.js');
    const renderer = new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(960,540);
    document.body.append(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60,16/9,.08,600);
    const world = buildIsland(scene,{tier:'medium',assetUrl:p=>'/'+p});
    setSkyColors(addSky(scene),world.sky);
    await world.ready;
    let invalid = 0;
    scene.traverse(o=>{ if (o.isMesh && ![o.material].flat().every(m=>m?.isMaterial)) invalid++; });
    if (invalid) throw Error(`Invalid materials on ${invalid} meshes`);
    const props = scene.getObjectByName("island-real-props");
    if(world.stats.assets.glbsLoaded !== 13 || !props.children.length) throw Error("Missing Island props");
    const boxes = [];
    props.traverse(m=>{
      if (!m.isInstancedMesh || !m.name.startsWith('island-container-')) return;
      for (let i=0; i<m.count; i++) {
        const mat = new THREE.Matrix4();
        m.getMatrixAt(i,mat);
        m.geometry.computeBoundingBox();
        boxes.push(m.geometry.boundingBox.clone().applyMatrix4(mat));
      }
    });
    if (boxes.length !== 8) throw Error('Expected eight container instances');
    for (const box of boxes) {
      const size = box.getSize(new THREE.Vector3());
      if (Math.min(size.distanceTo(new THREE.Vector3(11,2.1,4)),
        size.distanceTo(new THREE.Vector3(10,2,3.5))) > .001) throw Error('Container size mismatch');
    }
    window.drawView = ([x,y,z,...target])=>{
      camera.position.set(x,y,z);
      camera.lookAt(...(target.length ? target : [20,2,96]));
      world.update(0,camera.position);
      renderer.render(scene,camera);
      return {...renderer.info.render};
    };
  });
  for(const [name,pos] of Object.entries({village:[-77,1.7,3,-84,2,16],coast:[112,1.7,26,140,3,26],grove:[50,1.7,37,58,3.5,28],pier:[5,2,104],above:[-4,16,113],side:[32,2,80]})) {
    const stats = await page.evaluate(p=>window.drawView(p),pos);
    console.log(name,stats);
    if (!stats.calls || stats.calls > 36 || stats.triangles >= 150000) throw Error(`${name}: medium render budget`);
    await page.screenshot({path:`${dir}/${name}.jpg`,quality:94});
  }
  await page.evaluate(async()=>{
    const {Scene} = await import('/node_modules/three/build/three.module.js');
    const {buildIsland} = await import('/src/maps/Island.js');
    const scene = new Scene();
    const world = buildIsland(scene,{tier:'medium',assetUrl:p=>p.endsWith('.glb') ? 'data:application/octet-stream;base64,AA==' : '/'+p});
    await world.ready;
    world.update(0,{x:5,z:104});
    const covers = scene.getObjectByName('island-cover-fallback');
    if (world.stats.assets.glbsLoaded || !covers.visible || covers.children.length !== 3 ||
        covers.children.some(m=>!m.visible || !m.count || !m.material.isMaterial)) {
      throw Error('Missing models must preserve all cover batches');
    }
  });
} finally {await browser.close();await server.close();}

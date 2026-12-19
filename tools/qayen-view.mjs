// Fixed lens and camera positions for comparing the same plaza without HUD or bots.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir } from 'node:fs/promises';
const dir = '.cache/qayen-view';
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
    const {buildQayen} = await import('/src/maps/Qayen.js');
    const {addSky,setSkyColors} = await import('/src/render/Sky.js');
    const renderer = new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(960,540);
    document.body.append(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60,16/9,.08,600);
    const world = buildQayen(scene,{tier:'medium',assetUrl:p=>'/'+p});
    setSkyColors(addSky(scene),world.sky);
    await world.ready;
    let invalid = 0;
    scene.traverse(o=>{ if (o.isMesh && ![o.material].flat().every(m=>m?.isMaterial)) invalid++; });
    if (invalid) throw Error(`Invalid materials on ${invalid} meshes`);
    const props = scene.getObjectByName("qayen-real-props");
    if(world.stats.assets.glbsLoaded !== 9 || !props.children.length) throw Error("Missing Qayen props");
    window.drawView = ([x,y,z,...target])=>{
      camera.position.set(x,y,z);
      camera.lookAt(...(target.length ? target : [-15, y>10 ? 6 : 4,0]));
      world.update(0,camera.position);
      renderer.render(scene,camera);
      return {...renderer.info.render};
    };
  });
  for(const [name,pos] of Object.entries({road:[57,1.7,37,57,0,28],street:[-3,1.7,2],roof:[-2,18,17],square:[5,1.7,-5]})) {
    const stats = await page.evaluate(p=>window.drawView(p),pos);
    console.log(name,stats);
    assert.ok(stats.triangles > 0 && stats.triangles < 150000, `${name}: medium triangle budget`);
    assert.ok(stats.calls > 0 && stats.calls <= 36, `${name}: medium draw budget`);
    await page.screenshot({path:`${dir}/${name}.jpg`,quality:94});
  }
} finally {await browser.close();await server.close();}

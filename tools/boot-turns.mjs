// Package first. Reproduce the emulator's menu -> training navigation and
// record renderer stalls separately from time to the first playing frame.
import {chromium} from 'playwright';
import {preview} from 'vite';
import assert from 'node:assert/strict';
const server=await preview({preview:{host:'127.0.0.1',port:0,open:false}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({hasTouch:true,viewport:{width:844,height:390}});
  const errors=[],marks=[];
  page.on('console',msg=>{if(msg.text().startsWith('ROF_BOOT '))marks.push(msg.text());});
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(profile=>{
    window.slowGL=[];
    if(profile){
      const gl=WebGL2RenderingContext.prototype;
      for(const name of ['getProgramInfoLog','getShaderInfoLog','getProgramParameter','getShaderParameter','texImage2D','texSubImage2D','generateMipmap','drawElements','drawArrays','drawElementsInstanced','bufferData','getUniformLocation','getActiveUniform','getError','finish','flush','clear']){
        const method=gl[name];
        gl[name]=function(...args){
          const start=performance.now();
          const value=method.apply(this,args);
          const duration=performance.now()-start;
          if(duration>=16 && window.slowGL.length<128)window.slowGL.push([name,Math.round(start),Math.round(duration)]);
          return value;
        };
      }
    }
    window.stalls=[];
    new PerformanceObserver(list=>{
      for(const {startTime,duration} of list.getEntries())window.stalls.push([Math.round(startTime),duration]);
    }).observe({type:'longtask',buffered:true});
  },process.env.PROFILE_GL==='1');
  const root=server.resolvedUrls.local[0];
  await page.goto(root+'?boottrace');
  await page.waitForSelector('#start-training-btn:enabled');
  await page.waitForSelector('#loading-screen:not(.done)',{state:'hidden'});
  await page.goto(root+'?map=yard&autostart=training&touch&fastload&nohdri&boottrace');
  await page.waitForFunction(()=>document.body.matches('.playing')&&document.querySelector('#touch-fire')?.offsetWidth&&!!window.__rofHandleBack);
  const report=await page.evaluate(()=>({tier:document.body.dataset.graphicsTier,elapsed:Math.round(performance.now()),slowGL:window.slowGL,stalls:window.stalls,diagnostics:window.__rofBootDiagnostics()}));
  assert.equal(await page.evaluate(()=>window.__rofHandleBack()),true);
  await page.tap('#resume-btn');
  await page.waitForSelector('#resume-btn',{state:'hidden'});
  assert.deepEqual(errors,[]);
  for(const {stage,atMs} of report.diagnostics.events) assert.ok(marks.includes(`ROF_BOOT ${stage} ${atMs}`));
  console.log(JSON.stringify(report));
} finally {await browser.close();await server.close();}

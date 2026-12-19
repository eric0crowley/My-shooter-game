// Exercise production simulation with an idle player. Batch fixed 50ms ticks
// between renders in this local Vite instance only. No injected scores or results.
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const cases={island:'br',qayen:'br',alcatraz:'br',harbor:'tdm',shahrak:'gungame',bazaar:'snd',persepolis:'dom',metro:'hp',lenj:'ffa',outpost:'snd'};
const dir='.cache/playthrough';
await mkdir(dir,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{name:'playthrough',transform(code,id){
  if(!id.endsWith('/src/main.js'))return;
  return code+`\nwindow.playthrough=()=>{
    for(let i=0;i<100 && running && !gameOver;i++){
      playerAim.beginFrame();
      if(stepFrameSimulation(.05)===false)break;
    }
    return {mode:activeMode,map:currentMapId,gameOver,running,kills:enemyMgr.kills,deaths:matchStats.you?.deaths,
      playerAlive:activeMode==='br'?brRuntime.state.actors.get('player')?.alive:undefined,
      survivors:activeMode==='br'?brRuntime.state.aliveCount:undefined,scores:teamState?.score,round:snd?.round,leader:ffaState?.leader()?.kills};
  };`;
}}]});
await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
try {
  const maps=process.argv.slice(2);
  for(const map of maps.length?maps:Object.keys(cases)){
    const mode=cases[map];assert.ok(mode);
    const page=await browser.newPage({hasTouch:true,viewport:{width:740,height:360}});
    const row={map,mode,errors:[],accelerated:true};
    page.on('pageerror',e=>row.errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)row.errors.push(r.url());});
    try {
      await page.goto(`${server.resolvedUrls.local[0]}?map=${map}&autostart=${mode}&touch&fastload&nohdri`);
      await page.waitForSelector('body.playing');
      if(mode==='br') {
        await page.waitForSelector('body.br-aboard');
        await page.tap('#touch-jump');
      }
      for(let i=0;i<300;i++) {
        const state=await page.evaluate(()=>window.playthrough());
        assert.equal(state.map,map);assert.equal(state.mode,mode);
        row.state=state;
        if(state.gameOver)break;
        assert.ok(state.running,'unexpected pause');
      }
      assert.ok(row.state.gameOver,'match failed to finish');
      if(mode==='br') {
        assert.equal(typeof row.state.playerAlive,'boolean');
        assert.equal(row.state.deaths,row.state.playerAlive?0:1,'BR elimination and results disagree');
      }
      await page.waitForSelector('#game-over-menu-btn',{timeout:60000});
      row.result=await page.locator('#over-title').innerText();
      assert.ok(row.result.trim());
      await page.screenshot({path:`${dir}/${map}.jpg`});
      await page.tap('#game-over-menu-btn');
      await page.waitForSelector('#start-screen');
      assert.equal(await page.locator('body.playing').count(),0);
      row.menu=true;
    }catch(e){row.errors.push(e.message);}
    finally {await page.close();}
    console.log(JSON.stringify(row));
    await writeFile(`${dir}/${map}.json`,JSON.stringify(row,null,2));
    if(row.errors.length)process.exitCode=1;
  }
}finally{await browser.close();await server.close();}

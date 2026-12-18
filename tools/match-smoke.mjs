// npm run build first. Map names select cases; match end is tested in Yard.
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const cases = {yard:'training',range:'zombie',harbor:'tdm',shahrak:'gungame',bazaar:'snd',persepolis:'dom',metro:'hp',lenj:'ffa',outpost:'snd',qayen:'br',island:'br',alcatraz:'br'};
const [width,height] = (process.env.MATCH_SIZE || '844x390').split('x').map(Number);
const folder = `.cache/matches-${width}x${height}`;
await mkdir(folder,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
const server = await preview({preview:{host:'127.0.0.1',port:0,open:false}});
const results = [];
try {
  for (const id of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cases)) {
    const mode = cases[id];
    assert.ok(mode);
    const page = await browser.newPage({hasTouch:true,viewport:{width,height}});
    const row = {id,mode,errors:[]};
    results.push(row);
    page.on('console',msg=>{if (msg.text().includes('World visuals unavailable')) row.errors.push(msg.text());});
    page.on('pageerror',e=>row.errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400) row.errors.push(`${r.status()} ${new URL(r.url()).pathname}`);});
    const capture = suffix=>page.screenshot({path:`${folder}/${id}-${suffix}.jpg`,quality:88});
    try {
      await page.goto(`${server.resolvedUrls.local[0]}?map=${id}&autostart=${mode}&touch&fastload&nohdri`);
      await page.waitForSelector(mode==='br'?'body.playing.br-aboard':'body.playing');
      await page.evaluate(async()=>{
        for(let frame=0;frame<6;frame++) await new Promise(resolve=>requestAnimationFrame(resolve));
      });
      await capture('start');
      if (mode==='br') {
        await page.tap(id==='island' ? '#touch-jump' : '#snd-action');
        await page.waitForSelector('body.playing.br-mode:not(.br-aboard)');
        await capture('jump');
        await page.waitForFunction(()=>document.body.matches('.playing.br-mode') && /^(حلقه|طوفان|کوچک‌شدن|خارج حلقه|آماده‌باش)/.test(document.querySelector('#snd-hint').textContent),null,{timeout:150000});
        row.groundHint = await page.locator('#snd-hint').textContent();
        await capture('ground');
      }
      row.controls = await page.evaluate(()=>{
        const buttons = [...document.querySelectorAll('.touch-actions button')].filter(el=>el.offsetWidth);
        const conflicts=[];
        const ammo = document.querySelector('#bottom-right').getBoundingClientRect();
        for (const [i,b] of buttons.entries()) {
          const r=b.getBoundingClientRect();
          if(r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight) conflicts.push(`${b.id} clipped`);
          if(ammo.width && r.left<ammo.right && r.right>ammo.left && r.top<ammo.bottom && r.bottom>ammo.top) conflicts.push(`${b.id}:ammo`);
          for(const [x,y] of [[.5,.5],[.5,.15],[.5,.85],[.15,.5],[.85,.5]]) {
            const hit=document.elementFromPoint(r.x+r.width*x,r.y+r.height*y);
            if(!b.contains(hit)) { conflicts.push(`${b.id} blocked by ${hit?.id || hit?.tagName}`); break; }
          }
          for(const other of buttons.slice(i+1)) {
            const s=other.getBoundingClientRect();
            if(Math.hypot(r.x+r.width/2-s.x-s.width/2,r.y+r.height/2-s.y-s.height/2)<(r.width+s.width)/2-1) conflicts.push(`${b.id}:${other.id}`);
          }
        }
        return {count:buttons.length,conflicts};
      });
      if(id==='yard') {
        for(const button of ['pause-btn','pause-restart-btn','pause-btn','resume-btn']) await page.tap(`#${button}`);
        await page.waitForSelector('body.playing');
        const full=await page.locator('#ammo').textContent();
        await page.locator('#touch-fire').tap();
        await page.waitForFunction(value=>document.querySelector('#ammo').textContent!==value,full,{timeout:6000});
        row.shot=await page.locator('#ammo').textContent();
        await page.locator('#touch-reload').tap();
        await page.waitForSelector('#bottom-right.reloading');
        // A GPU readback here stalls the software renderer during live combat.
        await page.waitForFunction(value=>document.querySelector('#ammo').textContent===value,full);
      }
      if(id==='yard' || process.env.MATCH_END==='1') {
        // No terminal fixture or clock override: let the running match resolve.
        const start=Date.now();
        await page.waitForSelector('#game-over-menu-btn',{timeout:mode==='br'?600000:1200000});
        row.endWaitSeconds=Math.round((Date.now()-start)/1000);
        row.result=await page.locator('#over-title').innerText();
        assert.ok(row.result.trim());
        await capture('end');
        if(id==='yard' && process.env.MATCH_RESTART==='1') {
          await page.tap('#replay-current');
          await page.waitForSelector('body.playing');
          const fresh=await page.locator('#ammo').textContent();
          await page.tap('#touch-fire');
          await page.waitForFunction(v=>document.querySelector('#ammo').textContent!==v,fresh,{timeout:8000});
          row.restartShot=await page.locator('#ammo').textContent();
          await page.tap('#pause-btn');
          await page.tap('#pause-menu-btn');
        }
        else await page.tap('#game-over-menu-btn');
        await page.waitForSelector('#start-screen');
        assert.equal(await page.locator('body.playing').count(),0);
      }
    } catch(e) { row.errors.push(e.message); await capture('failure'); }
    finally { await page.close(); }
    console.log(JSON.stringify(row));
    await writeFile(`${folder}/results.json`,JSON.stringify(results,null,2));
  }
  if(results.some(r=>r.errors.length || r.controls?.count!==11 || r.controls.conflicts.length)) process.exitCode=1;
} finally {await browser.close();await server.close();}

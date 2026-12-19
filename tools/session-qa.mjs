// Local test-only module instrumentation. No hooks are shipped to the game.
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {WEAPON_MODELS} from '../src/progression/Loadout.js';
const modes={yard:'training',range:'zombie',harbor:'tdm',shahrak:'gungame',bazaar:'snd',persepolis:'dom',metro:'hp',lenj:'ffa',outpost:'snd',qayen:'br',island:'br',alcatraz:'br'};
const guns=Object.fromEntries(Object.entries(WEAPON_MODELS).flatMap(([slot,models])=>models.map(m=>[m.id,slot])));
const dir='.cache/session-qa';
await mkdir(dir,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{name:'session-fixture',transform(code,id){
  if(id.endsWith('/src/main.js')) return code+`\nwindow.fixture={weapon,player,sync:reloadAudioSync,get mode(){return activeMode},get map(){return currentMapId},get ranking(){return ffaRanking(ffaState.leaderboard())},endGame};`;
}}]});
await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
try {
  const chosen=process.argv.slice(2);
  for(const key of chosen.length?chosen:[...Object.keys(guns),...Object.keys(modes)]) {
    const slot=guns[key],map=slot?'yard':key,mode=modes[map];
    assert.ok(mode);
    const page=await browser.newPage({hasTouch:true,viewport:{width:844,height:390}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)errors.push(r.url());});
    const shot=phase=>page.screenshot({path:`${dir}/${key}-${phase}.jpg`,quality:88});
    try {
      await page.goto(`${server.resolvedUrls.local[0]}?map=${map}&autostart=${mode}&touch&fastload&nohdri`);
      await page.waitForSelector('body.playing');
      assert.deepEqual(await page.evaluate(()=>[window.fixture.map,window.fixture.mode]),[map,mode]);
      if(slot){
        // Keep bot damage out of isolated weapon checks; inputs still go through touch UI.
        await page.evaluate(async({slot,key})=>{
          const {weapon:w,player}=window.fixture;
          player.damage=()=>{};
          w.setLoadout({...w.loadout,[slot]:{...w.loadout[slot],model:key}});
          w.onConfigSync();
          await Promise.all(w.cc0Loading.values());
          w.switchTo(w.weapons.findIndex(g=>g.id===slot));
        },{slot,key});
        await page.waitForFunction(key=>{const w=window.fixture.weapon;return !w.busy && w.loadout[w.current.id].model===key && w.view?.visible;},key);
        if(process.env.LAST_ROUND==='1') {
          await page.evaluate(()=>{
            const w=window.fixture.weapon,previous=w.onReload;
            w.current.ammo=1;
            window.fixture.cues=0;
            w.onReload=function(...args){window.fixture.cues++;return previous?.apply(this,args);};
          });
          await page.tap('#touch-fire');
          await page.waitForFunction(()=>{
            const {weapon:w,cues}=window.fixture;
            return cues && !w.reloading && w.ammo===w.maxAmmo;
          });
          assert.equal(await page.evaluate(()=>window.fixture.cues),1);
          assert.deepEqual(errors,[]);
          console.log('PASS last round',key);
          continue;
        }
        await shot('hip');
        await page.tap('#touch-aim');
        await page.waitForFunction(()=>window.fixture.weapon.aimBlend>.9);
        await shot('aim');
        await page.tap('#touch-fire');
        await page.waitForFunction(()=>{const w=window.fixture.weapon;return w.ammo<w.maxAmmo;});
        await page.tap('#touch-aim');
        await page.waitForFunction(()=>window.fixture.weapon.aimBlend<.05 && !window.fixture.weapon.busy);
        // Capture the transition even when the shortest reload finishes between polls.
        await page.evaluate(()=>{
          const w=window.fixture.weapon,previous=w.onReload;
          if(w.current.id==='shotgun') {
            const sync=window.fixture.sync, update=sync.update;
            window.fixture.cues=[];
            sync.update=args=>{
              const cue=update(args);
              if(cue) window.fixture.cues.push(cue);
              return cue;
            };
          }
          w.onReload=id=>{
            if(w.current.reloading && w.ammo<w.maxAmmo)window.fixture.startedReload=id;
            previous?.call(w,id);
          };
        });
        if(process.env.RELOAD_REVIEW==='1') await page.evaluate(()=>{
          const w=window.fixture.weapon, step=w.update;
          window.fixture.stopAt=.10;
          w.update=function(...args){
            const p=1-this.current.reloadRemaining/this.current.reload;
            // Limit only the reload clock, not the rest of the simulation.
            const seconds=(window.fixture.stopAt-p)*this.current.reload;
            this.reloadSpeed=this.current.reloading && args[0]>0
              ? Math.max(1e-8,Math.min(.25,seconds/args[0])) : .25;
            return step.apply(this,args);
          };
        });
        await page.tap('#touch-reload');
        await page.waitForFunction(slot=>window.fixture.startedReload===slot,slot);
        if(process.env.RELOAD_REVIEW==='1') {
          for(const phase of [.10,.25,.47,.50,.74,.75,.86,.90]) {
            await page.evaluate(p=>{window.fixture.stopAt=p;},phase);
            await page.waitForFunction(p=>{const w=window.fixture.weapon.current;return w.reloading && 1-w.reloadRemaining/w.reload>=p-1e-7;},phase,{timeout:90000});
            const actual=await page.evaluate(()=>{
              const w=window.fixture.weapon.current;
              return 1-w.reloadRemaining/w.reload;
            });
            assert.ok(Math.abs(actual-phase)<.001, `${key} reload ${phase} drifted to ${actual}`);
            await shot(`reload-${phase}`);
          }
          await page.evaluate(()=>{window.fixture.stopAt=2;});
        }
        await page.waitForFunction(()=>{const w=window.fixture.weapon;return !w.current.reloading && w.ammo===w.maxAmmo;});
        if(slot==='shotgun') {
          const cues=await page.evaluate(()=>window.fixture.cues);
          assert.deepEqual(cues,['mag-out','mag-in','bolt']);
        }
      } else {
        // Inject only the terminal result, testing settlement and menu, not mode balance.
        await page.evaluate(mode=>{
          const terminal = {br:{br:{place:2,total:8,won:false,kills:0}},training:{},zombie:{zombie:'lose'},snd:{snd:'lose'},gungame:{gg:'lose'}};
          if(mode==='ffa') terminal.ffa={team:'lose',ffa:window.fixture.ranking};
          window.fixture.endGame(terminal[mode]||{team:'lose'});
        },mode);
        await page.waitForSelector('#game-over-menu-btn');
        if(mode==='ffa') assert.match(await page.locator('#over-title').textContent(),/باختی.*۱\./);
        await shot('results');
        await page.tap('#game-over-menu-btn');
        await page.waitForSelector('#start-screen');
        assert.equal(await page.locator('body.playing').count(),0);
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',key);
    } catch(e){console.error('FAIL',key,e.stack,errors);await shot('failure');process.exitCode=1;}
    finally{await page.close();}
  }
} finally {await browser.close();await server.close();}

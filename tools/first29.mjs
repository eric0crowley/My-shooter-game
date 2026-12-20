import {preview} from 'vite';
import {chromium} from 'playwright';
const s=await preview({preview:{port:0,host:'127.0.0.1'}});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
p.on('pageerror',e=>console.log(e.message));
const shot=async name=>{await p.screenshot({path:`docs/evidence/first29/${process.env.PREFIX??(process.env.GUIDED?'guided-':'')}${name}.jpg`,quality:88}); console.log(name,(await p.locator('body').innerText()).slice(0,120).replace(/\s+/g,' '),'| safe:',await p.locator('[data-tut-safe]').isVisible().catch(()=>false),'| over:',await p.isVisible('#game-over').catch(()=>false))};
try{
await p.goto(s.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
await shot('load');await p.waitForSelector('#loading-screen:not(.done)',{state:'hidden',timeout:60000});await shot('menu');
await p.tap('#start-training-btn',{timeout:8000});await p.waitForSelector('body.playing',{timeout:60000});await shot('entry');
if(process.env.GUIDED){
 const c=await p.context().newCDPSession(p);
 const pad=await p.locator('#move-pad').boundingBox();
 for(const [type,dy] of [['touchStart',0],['touchMove',-44],['touchEnd',0]]){
   await c.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:pad.x+pad.width/2,y:pad.y+pad.height/2+dy}]});
   if(type==='touchMove')await p.waitForSelector('[data-lesson=fire]',{timeout:6000});
 }
 await shot('move');
}
await p.tap('#touch-aim');await shot('aim');await p.tap('#touch-fire');await shot('fire');await p.tap('#touch-reload');await shot('reload');
if(process.env.GUIDED){await p.locator('#touch-melee').tap({timeout:15000}).catch(async e=>{if(!await p.isVisible('#game-over'))throw e;});await shot(await p.isVisible('#game-over')?'defeat':'melee');}
}finally{await b.close();await s.close()}

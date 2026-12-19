// Render the packaged results CSS and real scoreboard with a full roster and vote.
import {readFileSync,mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
import {MatchStats,boardHtml} from '../src/modes/MatchStats.js';
const html=readFileSync('dist/index.html','utf8');
const css=readFileSync(`dist/${html.match(/rel="stylesheet"[^>]+href="([^"]+)"/)[1]}`,'utf8');
const panel=html.match(/<section id="game-over"[\s\S]*?<\/section>/)[0];
const stats=new MatchStats();
stats.reset(Array.from({length:7},(_,i)=>({name:`بازیکن ${i}`,team:i<3?'ally':'enemy'})));
const board=boardHtml(stats,{result:'lose',allyScore:25,enemyScore:40});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
mkdirSync('.cache/results',{recursive:true});
try {
  for(const longTitle of [false,true]) for(const [width,height] of [[568,320],[740,360],[844,390],[915,412],[1024,600]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true});
    await page.setContent(`<!doctype html><html lang="fa" dir="rtl"><style>${css}</style><body class="touch-device">${panel}</body></html>`);
    const problems=await page.evaluate(({board,longTitle})=>{
      const el=id=>document.getElementById(id);
      const over=el('game-over');over.style.display='flex';over.classList.add('has-board');
      if(longTitle)el('over-title').textContent='باختی — ۱. پلنگ ۱۵ · ۲. کبری ۱۳ · ۳. رعد ۱۳';
      el('final-board').hidden=false;el('final-board').innerHTML=board;
      el('final-weapon').hidden=false;el('final-weapon').textContent='کارابین · سطح ۲';
      el('final-best').textContent='رکورد: ۱۲۳۴';
      el('final-crates-row').hidden=false;el('map-vote').hidden=false;
      el('vote-options').innerHTML='<button class="vote-card"><canvas width="40" height="40"></canvas><strong>میدان تمرین</strong><small>بتل رویال</small></button>'.repeat(3);
      if(longTitle)over.querySelectorAll('.vote-card strong').forEach(el=>{el.textContent='میدان تمرین و اردوگاه';});
      const failures=[];
      const panel=over.querySelector('.panel');
      if(panel.scrollWidth>panel.clientWidth+1)failures.push('horizontal overflow');
      for(const button of over.querySelectorAll('button')){
        const r=button.getBoundingClientRect();
        for(const y of [r.top+3,r.bottom-3])if(!button.contains(document.elementFromPoint(r.x+r.width/2,y))){
          failures.push(button.id||'vote');break;
        }
      }
      return failures;
    },{board,longTitle});
    console.log(width,height,longTitle,problems);
    if(problems.length)process.exitCode=1;
    await page.screenshot({path:`.cache/results/${width}-${longTitle}.jpg`});
    await page.close();
  }
}finally{await browser.close();}

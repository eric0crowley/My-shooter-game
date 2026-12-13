import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressStore, PROGRESS_KEY } from '../src/progression/ProgressStore.js';
import { DailyChallenges, DAILY_KEY, dailyFor, dayKey } from '../src/progression/Daily.js';
import { Wallet } from '../src/progression/Crates.js';
import { settleMatch } from '../src/progression/MatchRewards.js';
import { loadProfile, matchXp } from '../src/progression/PlayerCard.js';
import { DailyJournal, DAILY_OUTBOX_KEY } from '../src/progression/DailyRewards.js';
const now = new Date(2026,10,28,12).getTime();
function setup() {
  const data=new Map(); const raw={data,block:null,writes:[],getItem:k=>data.get(k)??null,setItem(k,v){if(this.block?.(k))throw new Error('quota');this.writes.push(k);data.set(k,String(v));}};
  const store=new ProgressStore(raw);new Wallet(store,()=>now);
  const challenge=dailyFor(dayKey(new Date(now))).find(c=>!['teamwin'].includes(c.ev));
  assert.ok(challenge); const j=new DailyJournal(store);
  const summary={mode:'training',kills:0,headshots:0,points:0,endedAt:now,result:null,lanRole:null};
  return {raw,store,challenge,j,summary};
}
const daily = s => JSON.parse(s.getItem(DAILY_KEY)||'{}');
test('D1 one atomic commit contains daily completion, coins and pending XP',()=>{
  const {raw,store,j,challenge:c}=setup();const before=new Wallet(store).coins;raw.writes=[];
  const r=j.submit(c.ev,c.need,now);assert.equal(r.ok,true);assert.equal(r.completed.length,1);
  assert.equal(daily(store).done[c.id],true);assert.equal(new Wallet(store).coins,before+c.coins);
  assert.equal(daily(store).pendingXp,c.xp);assert.equal(raw.writes.filter(k=>k===PROGRESS_KEY).length,1);
});
test('D2 pending XP survives exit/reload and is consumed by a solo match exactly once',()=>{
  const {raw,store,j,challenge:c,summary}=setup();j.submit(c.ev,c.need,now);
  const reloaded=new ProgressStore(raw);new DailyJournal(reloaded).recover();
  assert.equal(daily(reloaded).pendingXp,c.xp);
  const r=settleMatch(reloaded,'match:xp',summary);assert.equal(r.ok,true);
  assert.equal(r.value.rec.gained,matchXp({})+c.xp);assert.equal(daily(reloaded).pendingXp,0);
  const xp=loadProfile(reloaded).stats.xp;settleMatch(new ProgressStore(raw),'match:xp',summary);
  assert.equal(loadProfile(reloaded).stats.xp,xp);
  const next=settleMatch(reloaded,'match:next',summary);assert.equal(next.value.rec.gained,matchXp({}));
});
test('D3 failed main commit + exit + recovery replays accepted intent without half payment',()=>{
  const {raw,store,j,challenge:c}=setup();const before=raw.getItem(PROGRESS_KEY);
  raw.block=k=>k===PROGRESS_KEY;const r=j.submit(c.ev,c.need,now);assert.equal(r.ok,false);
  assert.equal(raw.getItem(PROGRESS_KEY),before);assert.ok(raw.getItem(DAILY_OUTBOX_KEY));
  raw.block=null;const reload=new ProgressStore(raw);assert.equal(new DailyJournal(reload).recover().ok,true);
  assert.equal(daily(reload).pendingXp,c.xp);assert.equal(daily(reload).done[c.id],true);
  assert.equal(new DailyJournal(reload).recover().ok,true);assert.equal(daily(reload).pendingXp,c.xp);
});
test('D4 crash after commit but before journal cleanup never repeats progress or reward',()=>{
  const {raw,store,j,challenge:c}=setup();let n=0;raw.block=k=>k===DAILY_OUTBOX_KEY&&++n>1;
  j.submit(c.ev,c.need,now);const coins=new Wallet(store).coins;
  assert.equal(daily(store).pendingXp,c.xp);raw.block=null;
  const reload=new ProgressStore(raw);new DailyJournal(reload).recover();
  assert.equal(new Wallet(reload).coins,coins);assert.equal(daily(reload).pendingXp,c.xp);
});
test('D5 repeated challenge completion after reload does not pay twice',()=>{
  const {raw,store,j,challenge:c}=setup();j.submit(c.ev,c.need,now);const coins=new Wallet(store).coins;
  const reload=new ProgressStore(raw);new DailyJournal(reload).submit(c.ev,c.need*5,now);
  assert.equal(new Wallet(reload).coins,coins);assert.equal(daily(reload).pendingXp,c.xp);
});
test('D6 midnight, reset and revisiting an old challenge day preserve XP and claim identity',()=>{
  const {store,j,challenge:c}=setup();j.submit(c.ev,c.need,now);const coins=new Wallet(store).coins;
  const tomorrow=new Date(now+86400000);new DailyChallenges(store,()=>tomorrow);
  assert.equal(daily(store).pendingXp,c.xp);j.submit(c.ev,c.need,now);
  assert.equal(new Wallet(store).coins,coins);assert.equal(daily(store).pendingXp,c.xp);
});
test('D7 denied journal append changes nothing; in-page retry can still persist it',()=>{
  const {raw,store,j,challenge:c}=setup();const before=raw.getItem(PROGRESS_KEY);raw.block=()=>true;
  assert.equal(j.submit(c.ev,c.need,now).ok,false);assert.equal(raw.getItem(PROGRESS_KEY),before);
  raw.block=null;assert.equal(j.recover().ok,true);assert.equal(daily(store).pendingXp,c.xp);
});
test('D8 failed XP settlement preserves pending XP and retry after reload consumes it once',()=>{
  const {raw,store,j,challenge:c,summary}=setup();j.submit(c.ev,c.need,now);raw.block=k=>k===PROGRESS_KEY;
  assert.equal(settleMatch(store,'match:failxp',summary).ok,false);assert.equal(daily(store).pendingXp,c.xp);
  raw.block=null;assert.equal(settleMatch(new ProgressStore(raw),'match:failxp',summary).ok,true);
  assert.equal(daily(store).pendingXp,0);assert.equal(loadProfile(store).stats.xp,matchXp({})+c.xp);
});
test('D9 LAN match does not consume XP it cannot add to the solo career',()=>{
  const {store,j,challenge:c,summary}=setup();j.submit(c.ev,c.need,now);
  settleMatch(store,'match:lan',{...summary,lanRole:'client'});assert.equal(daily(store).pendingXp,c.xp);
  settleMatch(store,'match:solo',summary);assert.equal(daily(store).pendingXp,0);
});
test('D10 corrupt/newer outbox is preserved and blocks recovery instead of overwriting',()=>{
  for(const value of ['{bad','{"schemaVersion":99}', '{"schemaVersion":1,"nextSeq":1,"entries":[{}]}']){
    const {raw,store}=setup();raw.setItem(DAILY_OUTBOX_KEY,value);
    assert.equal(new DailyJournal(store).recover().ok,false);assert.equal(raw.getItem(DAILY_OUTBOX_KEY),value);
  }
});

test('D11 acknowledged replay never rolls a newer day backward or drops its progress',()=>{
  const {raw,store,j,challenge:c}=setup();let n=0;raw.block=k=>k===DAILY_OUTBOX_KEY&&++n>1;
  j.submit(c.ev,c.need,now);raw.block=null;
  const d=new DailyChallenges(store,()=>new Date(now+86400000));d.progress.example=7;d.save();
  new DailyJournal(store).recover();assert.equal(daily(store).day,dayKey(new Date(now+86400000)));
  assert.equal(daily(store).progress.example,7);assert.equal(daily(store).pendingXp,c.xp);
});
test('D12 all existing pending XP survives a later denied save followed by exit/reload',()=>{
  const {raw,store,j,challenge:c}=setup();j.submit(c.ev,c.need,now);raw.block=()=>true;
  const other = dailyFor(dayKey(new Date(now))).find(x => x.id !== c.id);
  assert.equal(j.submit(other.ev,1,now).ok,false);
  raw.block=null;const reload=new ProgressStore(raw);assert.equal(daily(reload).pendingXp,c.xp);
  assert.equal(new Wallet(reload).coins,new Wallet(store).coins);
});
test('D13 schema 1 upgrades in place without losing profile/receipts; schema 2 rejects old writers',()=>{
  const {raw,store}=setup();const old=JSON.parse(raw.getItem(PROGRESS_KEY));old.schemaVersion=1;old.receipts.old={coins:5};raw.setItem(PROGRESS_KEY,JSON.stringify(old));
  assert.equal(store.transaction(s=>{s.setItem(DAILY_KEY,'{}');return true;}).ok,true);
  assert.equal(JSON.parse(raw.getItem(PROGRESS_KEY)).schemaVersion,2);
  assert.equal(store.once('old',()=>{throw new Error('replay');}).value.coins,5);
});
test('D14 invalid events and invalid match IDs cannot create payout',()=>{
  const {store,j}=setup();const before=store.getItem(PROGRESS_KEY);
  for(const args of [['kill',-1,now],['kill',Infinity,now],['kill',1,NaN],['<script>',1,now]])assert.equal(j.submit(...args).ok,false);
  for(const id of [null,undefined,0])assert.equal(store.once(id,()=>1).ok,false);
  assert.equal(store.getItem(PROGRESS_KEY),before);
});
test('D15 delayed events spanning midnight recover in FIFO order with old-day partial progress',()=>{
  const {raw,store,j,challenge:c}=setup();j.submit(c.ev,c.need-1,now);raw.block=k=>k===PROGRESS_KEY;
  j.submit(c.ev,c.best ? c.need : 1,now+1000);j.submit('kill',1,now+86400000);raw.block=null;
  const reload=new ProgressStore(raw);assert.equal(new DailyJournal(reload).recover().ok,true);
  assert.equal(daily(reload).pendingXp,c.xp);assert.equal(daily(reload).claimed[`${dayKey(new Date(now))}/${c.id}`],true);
});
test('D16 team-win challenge uses the same claim ledger and leaves pending XP for LAN',()=>{
  const {store,summary}=setup();let at,c;
  for(let i=0;i<60;i++){at=now+i*86400000;c=dailyFor(dayKey(new Date(at))).find(c=>c.ev==='teamwin');if(c)break;}
  const d=new DailyChallenges(store,()=>new Date(at));d.progress[c.id]=c.need-1;d.save();
  const result=settleMatch(store,'match:teamdaily',{...summary,endedAt:at,teamResult:'win',result:'win',lanRole:'host'});
  assert.equal(result.ok,true);assert.equal(daily(store).pendingXp,c.xp);
  const coins=new Wallet(store).coins;new DailyJournal(store).submit('teamwin',c.need,at);
  assert.equal(new Wallet(store).coins,coins);assert.equal(daily(store).pendingXp,c.xp);
});

import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
test('D17 real process exit: accepted intent recovers in a fresh Node process and credits XP once',t=>{
  const dir=mkdtempSync(join(tmpdir(),'rof-daily-'));
  const modules={store:new URL('../src/progression/ProgressStore.js',import.meta.url).href,daily:new URL('../src/progression/Daily.js',import.meta.url).href,journal:new URL('../src/progression/DailyRewards.js',import.meta.url).href,wallet:new URL('../src/progression/Crates.js',import.meta.url).href,reward:new URL('../src/progression/MatchRewards.js',import.meta.url).href,profile:new URL('../src/progression/PlayerCard.js',import.meta.url).href};
  const common=`import fs from 'node:fs';import {ProgressStore,PROGRESS_KEY} from '${modules.store}';import {DailyJournal} from '${modules.journal}';import {dailyFor,dayKey,DAILY_KEY} from '${modules.daily}';import {Wallet} from '${modules.wallet}';import {settleMatch} from '${modules.reward}';import {loadProfile,matchXp} from '${modules.profile}';const file=${JSON.stringify(join(dir,'storage.json'))};let data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};let deny=false;const raw={getItem:k=>data[k]??null,setItem(k,v){if(deny&&k===PROGRESS_KEY)throw Error('quota');data[k]=v;fs.writeFileSync(file,JSON.stringify(data));}};const store=new ProgressStore(raw);const at=${now};const c=dailyFor(dayKey(new Date(at))).find(c=>c.ev!=='teamwin');`;
  try{
    const a=spawnSync(process.execPath,['--input-type=module','-e',common+`new Wallet(store);deny=true;const r=new DailyJournal(store).submit(c.ev,c.need,at);if(r.ok)process.exit(9);process.exit(73);`],{encoding:'utf8'});
    assert.equal(a.status,73,a.stderr);
    const b=spawnSync(process.execPath,['--input-type=module','-e',common+`const j=new DailyJournal(store);if(!j.recover().ok)throw Error('recovery');const pending=JSON.parse(store.getItem(DAILY_KEY)).pendingXp;const s={mode:'training',kills:0,points:0,headshots:0,endedAt:at};const first=settleMatch(store,'match:process',s);const xp=loadProfile(store).stats.xp;settleMatch(store,'match:process',s);console.log(JSON.stringify({pending,expected:c.xp,xp,expectedXp:matchXp({})+c.xp,after:JSON.parse(store.getItem(DAILY_KEY)).pendingXp,replayXp:loadProfile(store).stats.xp,ok:first.ok}));`],{encoding:'utf8'});
    assert.equal(b.status,0,b.stderr);const r=JSON.parse(b.stdout);assert.equal(r.ok,true);assert.equal(r.pending,r.expected);assert.equal(r.xp,r.expectedXp);assert.equal(r.after,0);assert.equal(r.replayXp,r.xp);t.diagnostic('exit='+a.status+'; fresh-process recovery='+JSON.stringify(r));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('D18 production wiring no longer resets volatile dailyXp or performs split challenge payment',()=>{
  const source=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
  const settingsBinder=readFileSync(new URL('../src/match/SettingsBinder.js',import.meta.url),'utf8');
  const lifecycle=readFileSync(new URL('../src/match/Lifecycle.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/\bdailyXp\b/);
  assert.doesNotMatch(settingsBinder,/\bdailyXp\b/);
  assert.doesNotMatch(lifecycle,/\bdailyXp\b/);
  const start=settingsBinder.indexOf('function dailyEvent('),end=settingsBinder.indexOf('function recoverDailyProgress(',start);
  assert.match(settingsBinder.slice(start,end),/dailyJournal.submit/);assert.doesNotMatch(settingsBinder.slice(start,end),/wallet.earn|daily.record/);
  assert.ok(source.indexOf('const bootDailyRecovery = dailyJournal.recover()')<source.indexOf('const daily = new DailyChallenges'));
  assert.match(lifecycle,/settleMatch\(preferenceStorage, matchId, summary, dailyJournal\)/);
  assert.match(source,/new DailyChallenges\(\{ getItem: key => preferenceStorage.getItem\(key\), setItem\(\) \{\} \}\)/);
});
test('D19 the same challenge on a different calendar day legitimately pays again',()=>{
  const {store,j,challenge:c}=setup();j.submit(c.ev,c.need,now);let at,next;
  for(let i=1;i<90;i++){at=now+i*86400000;next=dailyFor(dayKey(new Date(at))).find(x=>x.id===c.id);if(next)break;}
  assert.ok(next);const coins=new Wallet(store).coins;j.submit(next.ev,next.need,at);
  assert.equal(new Wallet(store).coins,coins+next.coins);assert.equal(daily(store).pendingXp,c.xp+next.xp);
});
test('D20 settlement refuses to overtake a durable daily intent that still cannot commit',()=>{
  const {raw,store,j,challenge:c,summary}=setup();raw.block=k=>k===PROGRESS_KEY;j.submit(c.ev,c.need,now);
  const result=settleMatch(store,'match:blocked',summary,j);assert.equal(result.ok,false);assert.equal(loadProfile(store).stats.matches,0);
  raw.block=null;const reload=new ProgressStore(raw);const r=settleMatch(reload,'match:blocked',summary);
  assert.equal(r.ok,true);assert.equal(r.value.consumedDailyXp,c.xp);assert.equal(daily(reload).pendingXp,0);
});
test('D21 irrelevant or already-paid events do not rewrite the wallet/ledger on every kill',()=>{
  const {raw,j,challenge:c}=setup();j.submit(c.ev,c.need,now);raw.writes=[];
  j.submit(c.ev,c.need,now);j.submit('eventnotselected',1,now);j.submit(c.ev,0,now);
  assert.equal(raw.writes.length,0);
});

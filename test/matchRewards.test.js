import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressStore } from '../src/progression/ProgressStore.js';
import { settleMatch } from '../src/progression/MatchRewards.js';
import { Wallet, WALLET_KEY, setProgression } from '../src/progression/Crates.js';
import { PROFILE_KEY, loadProfile } from '../src/progression/PlayerCard.js';
import { WIN_STREAK_KEY } from '../src/modes/MatchStats.js';
import { DAILY_KEY, DailyChallenges, dayKey } from '../src/progression/Daily.js';
const endedAt = new Date(2026, 0, 10, 12).getTime();
function setup() {
  const data = new Map(); const raw = { fail: false, getItem: k => data.get(k) ?? null, setItem(k,v) { if (this.fail) throw new Error('quota'); data.set(k,v); } };
  setProgression({ crates: [{ id:'field', weights:{rare:100} }], earn:[{ event:'match_played', crate:'field',count:1 }] });
  const store = new ProgressStore(raw); new Wallet(store, () => endedAt);
  return { raw, store, summary: { mode:'tdm', kills:3, points:300, headshots:1, bestStreak:2, result:'win', teamResult:'win', teamBonus:120, dailyXp:50, endedAt, lanRole:null, first:true } };
}
test('C20 coins, career XP, crates, daily state, best and win streak settle together once', () => {
  const { store, summary } = setup();const before = new Wallet(store).coins;
  const a = settleMatch(store,'match:a',summary); assert.equal(a.ok,true); assert.ok(a.value.coins>120);
  assert.equal(new Wallet(store).coins,before+a.value.coins); assert.equal(new Wallet(store).crateCount('field'),1);
  assert.equal(loadProfile(store).stats.matches,1); assert.ok(loadProfile(store).stats.xp>0);
  assert.equal(JSON.parse(store.getItem(WIN_STREAK_KEY)).cur,1);
  assert.equal(settleMatch(store,'match:a',summary).duplicate,true);assert.equal(loadProfile(store).stats.matches,1);
});
test('C20 failed storage publishes no wallet, profile, daily or streak changes; reloaded retry is safe', () => {
  const {raw,store,summary} = setup();const before = [WALLET_KEY,PROFILE_KEY,DAILY_KEY,WIN_STREAK_KEY].map(k=>store.getItem(k));raw.fail=true;
  assert.equal(settleMatch(store,'match:fail',summary).ok,false);
  assert.deepEqual([WALLET_KEY,PROFILE_KEY,DAILY_KEY,WIN_STREAK_KEY].map(k=>store.getItem(k)),before);
  raw.fail=false;const reloaded = new ProgressStore(raw);assert.equal(settleMatch(reloaded,'match:fail',summary).ok,true);
  assert.equal(settleMatch(new ProgressStore(raw),'match:fail',summary).duplicate,true);
});
test('C20 LAN client preserves prior policy: coins only, no career/crates/streak', () => {
  const {store,summary}=setup();summary.lanRole='client';const r=settleMatch(store,'match:client',summary);
  assert.equal(r.ok,true);assert.equal(r.value.rec,null);assert.deepEqual(r.value.got,[]);assert.equal(r.value.streak,null);
  assert.equal(loadProfile(store).stats.matches,0);
});
test('C20 LAN host earns crates but not solo career or solo win streak', () => {
  const {store,summary}=setup();summary.lanRole='host';const r=settleMatch(store,'match:host',summary);
  assert.equal(r.ok,true);assert.equal(r.value.got.length,1);assert.equal(r.value.rec,null);assert.equal(r.value.streak,null);
});
test('C20 completed team-win daily coins and XP are included in the same commit', () => {
  const {store,summary}=setup();let date;
  for(let i=1;i<60;i++){const d=new Date(2026,0,i,12);const daily=new DailyChallenges(null,()=>d);if(daily.list.some(c=>c.ev==='teamwin')){date=d;break;}}
  assert.ok(date); const daily=new DailyChallenges(store,()=>date);const c=daily.list.find(c=>c.ev==='teamwin');
  daily.progress[c.id]=c.need-1;daily.save();summary.endedAt=date.getTime();
  const r=settleMatch(store,'match:daily',summary);assert.equal(r.ok,true);assert.equal(r.value.completed.length,1);
  assert.equal(JSON.parse(store.getItem(DAILY_KEY)).done[c.id],true);assert.equal(JSON.parse(store.getItem(DAILY_KEY)).day,dayKey(date));
  const again=settleMatch(store,'match:daily',summary);assert.equal(again.value.coins,r.value.coins);
});
test('C29 practice (training/zombie) settles coins and XP but never moves ranked MMR', () => {
  const { store, summary } = setup();
  const before = loadProfile(store).stats.mmr;
  const practice = { ...summary, mode: 'training', result: 'lose', teamResult: null, teamBonus: 0 };
  const r = settleMatch(store, 'match:practice', practice);
  assert.equal(r.ok, true);
  assert.equal(r.value.rec.mmrUpdate, null);
  assert.equal(loadProfile(store).stats.mmr, before);
  assert.ok(r.value.rec.gained > 0, 'practice still pays career XP');
  assert.ok(r.value.coins > 0, 'practice still pays coins');
  const ranked = settleMatch(store, 'match:ranked', { ...summary, mode: 'tdm' });
  assert.ok(ranked.value.rec.mmrUpdate, 'team modes stay ranked');
  assert.notEqual(loadProfile(store).stats.mmr, before);
});

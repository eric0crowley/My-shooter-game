import test from 'node:test';
import assert from 'node:assert/strict';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { TeamDirector } from '../src/ai/TeamBots.js';
import { persepolisLayout, persepolisColliders, PERSEPOLIS_HALF } from '../src/maps/PersepolisLayout.js';
import { pickFlagSpots, teamSpawns, distanceField } from '../src/modes/TeamModes.js';

test('Persepolis: reachable home courts before midfield and comparable routes for both sides',()=>{
  const world=persepolisLayout();
  const nav=new NavigationGrid(persepolisColliders(world),PERSEPOLIS_HALF);
  const flags=pickFlagSpots(nav,PERSEPOLIS_HALF,world.flagSpots);
  assert.deepEqual(flags.map(({x,z})=>({x,z})),world.flagSpots);
  const costs=Object.values(teamSpawns(world,nav)).map(starts=>{
    const fields=starts.map(start=>distanceField(nav,start));
    return flags.map(flag=>{
      const {x,z}=nav.cell(flag);
      const lengths=fields.map(field=>field[z*nav.width+x]);
      assert.ok(lengths.every(Number.isFinite));
      return lengths.reduce((a,b)=>a+b,0)/lengths.length;
    });
  });
  const [[a,b,c],[d,e,f]]=costs;
  assert.ok(a<b && b<c && f<e && e<d,JSON.stringify(costs));
  assert.ok(Math.abs(a-f)<4 && Math.abs(b-e)<3,JSON.stringify(costs));
});

test('team spawns face the opposing half even after swapping sides',()=>{
  const d=Object.create(TeamDirector.prototype);
  d.advance={ally:{x:0,z:30},enemy:{x:0,z:-30}};
  for(const team of ['ally','enemy']) {
    const bot={team,spawnAt(){},group:{rotation:{}}};
    d.place(bot,{x:1,z:1});
    assert.ok(Math.cos(bot.group.rotation.y)*d.advance[team].z>0);
  }
});

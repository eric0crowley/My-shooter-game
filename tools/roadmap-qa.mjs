// Reproducible evidence, not automatic acceptance. Device and artistic checks stay manual.
import {spawnSync,execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,openSync,closeSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const head=git('rev-parse','HEAD');
const folder=`.cache/roadmap/${head.slice(0,10)}-${Date.now()}`;
mkdirSync(folder,{recursive:true});
const report={head,dirty:git('status','--porcelain'),started:new Date().toISOString(),checks:[],manual:['license rights and unique archives','art and playability','physical Android and multi-device network','balance from real matches']};
const save=()=>writeFileSync(`${folder}/report.json`,JSON.stringify(report,null,2));
function check(name,phases,argv,validate,blocked=false){
  const log=`${folder}/${name}.log`;
  const row={name,phases,argv,log,status:blocked?'blocked':'running'};
  report.checks.push(row);save();
  if(blocked){process.exitCode=1;return false;}
  const fd=openSync(log,'w');
  try {
    const result=spawnSync(argv[0],argv.slice(1),{stdio:['ignore',fd,fd]});
    if(result.error)throw result.error;
    assert.equal(result.status,0,`${name}: ${result.signal||result.status}`);
    validate?.(readFileSync(log,'utf8'));
    row.status='passed';
  }catch(e){row.status='failed';row.reason=e.message;process.exitCode=1;}
  finally{closeSync(fd);save();console.log(name,row.status,log);}
  return row.status==='passed';
}
if(!check('ancestry',[0],['node','tools/verify-project.mjs']))throw Error('Unexpected project base');
check('archives',[0],['bash','tools/archive-audit.sh'],text=>{
  const hashes=text.split('\n').filter(line=>/^[0-9a-f]{64} {2}/.test(line));
  assert.equal(hashes.length,25);
  assert.equal(hashes.join('\n'),readFileSync('docs/source-archives.sha256','utf8').trim());
});
check('audit',[1],['npm','audit']);
check('lint',[1],['npm','run','lint']);
check('suite',[1,2,3,5,6,7,8,9,10,11,12,13,14],['npm','test']);
check('combat',[5,6,10,13],['node','tools/audit-probes.mjs']);
check('performance',[2,8,9],['node','tools/perf-baseline.mjs','--json'],text=>{
  const {entries}=JSON.parse(text);
  const maps=new Set(entries.map(e=>e.mapId));
  assert.equal(maps.size,12);
  for(const map of maps)for(const tier of ['low','medium','high']){
    const e=entries.find(e=>e.mapId===map && e.tier===tier);
    assert.ok(e?.batched.visibleTris>0 && e.batched.visibleTris<150000,`${map} ${tier} triangles`);
  }
});
check('shaders',[9],['npm','run','smoke:shaders']);
const built=check('web',[15],['npm','run','build']);
if(process.argv.includes('--browser')){
  check('results',[12],['node','tools/results-layout.mjs'],null,!built);
  check('webgl',[9],['npm','run','smoke:shaders:webgl']);
  check('boot',[3,15],['npm','run','smoke:boot'],null,!built);
  for(const map of ['qayen','island','alcatraz'])check(map,[4,8,9],['node',`tools/${map}-view.mjs`]);
  check('sessions',[3,6,12],['node','tools/session-qa.mjs']);
  check('matches',[3,8,12],['node','tools/match-smoke.mjs'],null,!built);
}
report.finished=new Date().toISOString();save();

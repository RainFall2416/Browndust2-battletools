'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'solver-hunt-'));
process.env.SOLVER_STATE=tmp;
const {open,engine,get}=require('../tools/ai/store.cjs');
const {stateCache}=require('../tools/ai/state.cjs');
const {rows,mutate}=require('../tools/ai/solve.cjs');
const {observe,fragments,graft,choosePhase}=require('../tools/ai/adaptive.cjs');
const {execFileSync}=require('node:child_process');
function run(args){
  return JSON.parse(execFileSync(process.execPath,[path.resolve(__dirname,'../tools/solver.cjs'),...args.split(' ')],
    {env:{...process.env,SOLVER_DATA_ROOT:tmp},encoding:'utf8',stdio:'pipe',windowsHide:true}));
}
const {verifyPlan}=require('../tools/ai/replay.cjs');
const ctx=open(),e=engine(ctx);
test.after(()=>{ctx.db.close();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})});

test('T15 stops scoring at the allied turn even when the boss survives a final pulse',()=>{
  const {screenScore}=require('../tools/ai/replay.cjs');
  for(const [id,expected] of [['F558',720000],['F679',72000],['F501',0]]){
    const c=get(ctx.db,id),p=e.validateNew(e.decode(c.data)),k=e.prepare(p);
    const logged=k.evaluate(k.input,true),v=e.T.simulate(p);
    assert.equal(v.turns.at(-1).secondTick,expected);
    assert.equal(logged.total,c.total+expected);
    assert.equal(screenScore(logged,15),c.total);
    verifyPlan(e,c,ctx.m);
  }
  assert.equal(screenScore({total:80,d13:73,kill:0},13),73);
  assert.equal(screenScore({total:80,kill:11},15),80);
  assert.equal(screenScore({total:80,d13:80,kill:0},15),80); // fixed script
});

test('water state reuse agrees with uncached screening for both ET timelines',()=>{
  let seed=3911;
  const rand=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*n);
  const fields=z=>z&&[z.invalid,z.debt,z.death,z.openingGauge,z.kill,z.d13,z.total];
  for(const ref of ['F680','F711','F501']){
    const c=get(ctx.db,ref),p=e.decode(c.data),k=e.prepare(p),cache=stateCache(k,p);
    for(let i=0;i<6000;i++){
      const turns=structuredClone(c.data.turns);
      for(let j=0,n=1+rand(5);j<n;j++)mutate(turns,p,['skill','order','burst','position'][rand(4)],rand);
      const x=rows(k,turns);
      assert.deepEqual(fields(cache.evaluate(x)),fields(k.evaluate(x)));
    }
    assert(cache.stats.hits>0&&cache.stats.blocked>0&&cache.stats.probes>0);
  }
});
test('equal totals can preserve different SP routes, splice intervals, rotate and reset',()=>{
  const a=observe(e,get(ctx.db,'F680')),b=observe(e,get(ctx.db,'F1002'));
  assert.equal(a.total,b.total);
  assert.notEqual(a.sp[6],b.sp[6]);
  assert.notEqual(a.state,b.state);
  const pieces=fragments(a,[a,b],5);
  assert(pieces.some(x=>x.sp>0&&x.focused));
  const turns=structuredClone(a.turns);
  graft(turns,pieces,()=>0,0);
  assert.notDeepEqual(turns,a.turns);
  const s={stale:0,switches:0};
  assert.equal(choosePhase(s,0),'local');
  s.stale=8;
  assert.equal(choosePhase(s,0),'splice');
  s.stale=0;
  assert.equal(choosePhase(s,0),'local');
  assert.equal(s.switches,2);
});
test('one shared budget, exact accounting, verified improvements and human numbers',()=>{
  for(const folder of ['seasons/current','data/catalog'])
    fs.cpSync(path.resolve(__dirname,'..',folder),path.join(tmp,folder),{recursive:true});
  for(const opt of ['--turn 12','--et 1 --seeds F680','--seeds F680,F680','--random 4294967296','--budget 0'])
    assert.throws(()=>run('hunt '+opt));
  const r=run('hunt --budget 18001 --workers 2 --random 227 --seeds F680,F1096');
  assert.equal(r.computed+r.hits+r.blocked+r.duplicates,18001);
  const phases=Object.values(r.efficiency.counts);
  for(const [key,value] of [['computed',r.computed],['tried',18001],['verified',r.verified]])
    assert.equal(phases.reduce((s,x)=>s+x[key],0),value);
  const progress=run('progress');
  assert.equal(progress.computed,r.computed);
  assert.equal(progress.skipped,r.hits+r.blocked);
  assert(r.switches>0&&r.grafts>0&&r.graftValid>0&&r.blocked>0);
  assert.match(r.best,/^F\d+$/);
  assert.equal(get(ctx.db,r.best).needed-get(ctx.db,r.best).total,r.gap);
  const saved=ctx.db.prepare('SELECT id FROM plan WHERE num=0').all();
  assert.equal(saved.length,r.verified);
  for(const {id} of saved)verifyPlan(e,get(ctx.db,id),ctx.m);
  assert.equal(ctx.db.prepare('SELECT count(*) n FROM seen WHERE owner IS NOT NULL').get().n,0);
  const auto=run('hunt --gear ring24 --budget 2201 --workers 1 --random 7 --turn 11 --et 1');
  assert.equal(auto.efficiency.fronts.length,4);
  assert(auto.efficiency.fronts.every(n=>n>0));
  assert.equal(auto.tier,'primary');
  assert(auto.prepared>0);
  const {p}=verifyPlan(e,get(ctx.db,auto.best),ctx.m);
  const normal=p.units.flatMap(u=>u.equipment).filter(x=>!e.T.battle.items.get(x.id).fixedRef);
  assert.deepEqual(normal.filter(x=>x.ref!==23).map(x=>[e.T.battle.items.get(x.id).name,x.ref]),[['毒蛇之手',24]]);
  assert.equal(auto.computed+auto.duplicates+auto.blocked+auto.hits,2201);
  assert.equal(get(ctx.db,auto.best).data.units.length,8);
  for(const opt of ['--groups 0','--groups 5','--offset 1','--groups 2 --seeds F680'])
    assert.throws(()=>run('hunt '+opt));
  const grouped=run('hunt --groups 3 --budget 3001 --workers 2 --random 54');
  assert(grouped.available>=3);
  assert.deepEqual(grouped.groups.map(r=>r.tested),[1001,1000,1000]);
  const names=id=>get(ctx.db,id).data.units.map(u=>u[0]).sort().join();
  assert.equal(new Set(grouped.groups.map(g=>names(g.best))).size,3);
  for(const group of grouped.groups){
    assert(group.seeds.every(id=>names(id)===names(group.best)));
    assert(group.gain>=0);
    verifyPlan(e,get(ctx.db,group.best),ctx.m);
  }
  const later=run('hunt --groups 1 --offset 3 --budget 300 --random 55 --phase burst');
  assert.deepEqual(Object.keys(later.efficiency.counts),['burst']);
  assert.throws(()=>run('hunt --budget 20 --phase typo'));
  assert(grouped.groups.every(g=>names(g.best)!==names(later.best)));
  const undone=Buffer.alloc(32,42);
  ctx.db.prepare('INSERT INTO seen VALUES(?,NULL)').run(undone);
  ctx.db.prepare('INSERT INTO pending_batch VALUES(?,?)').run('interrupted',undone);
  const parallel=run('hunt --seeds F680 --workers 4 --budget 20001 --random 37');
  assert.equal(parallel.workers,4);
  assert.equal(parallel.computed+parallel.duplicates+parallel.blocked+parallel.hits,20001);
  assert.equal(ctx.db.prepare('SELECT count(*) n FROM pending_batch').get().n,0);
  assert(!ctx.db.prepare('SELECT 1 FROM seen WHERE k=?').get(undone));
  assert.throws(()=>run('hunt --workers 25 --budget 100'));
  assert.throws(()=>run('hunt --target 15 --groups 2'));
  assert.throws(()=>run('hunt --target 15 --seeds F680'));
  const t15=run('hunt --target 15 --turn 15 --workers 4 --budget 24001 --random 27 --seeds F501,F1052');
  assert.equal(t15.workers,4);
  assert.equal(t15.baseline,'R16');
  assert.equal(t15.computed+t15.duplicates+t15.blocked+t15.hits,24001);
  const c=get(ctx.db,t15.best);
  assert.equal(c.target,15);
  assert.equal(c.total-ctx.m.event.boss.hp,t15.over);
  assert.equal(ctx.m.event.boss.hp-c.total,t15.gap); // Panel-only R16 has no comparable grades.
  assert.deepEqual(c.data.profile,get(ctx.db,'F501').data.profile);
  verifyPlan(e,c,ctx.m);
});
test('24-way hunt partitions an uneven budget and assigns each fragment once',()=>{
  const {lanes}=require('../tools/ai/solve.cjs');
  const pieces=Array.from({length:50},(_,i)=>i);
  const jobs=lanes({workers:24,seeds:['F680'],policies:[{offset:0,pieces}],random:42,budget:120001});
  assert.equal(jobs.length,24);
  assert.equal(jobs.reduce((n,x)=>n+x.budget,0),120001);
  assert.equal(new Set(jobs.map(x=>x.random)).size,24);
  assert.deepEqual(jobs.flatMap(x=>x.policy.pieces).sort((a,b)=>a-b),pieces);
});

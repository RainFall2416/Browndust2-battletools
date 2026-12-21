'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tide-hunt-'));
process.env.TIDE_STATE=tmp;
const {open,engine,get}=require('../tools/ai/store.cjs');
const {stateCache}=require('../tools/ai/state.cjs');
const {rows,mutate}=require('../tools/ai/solve.cjs');
const {observe,fragments,graft,choosePhase}=require('../tools/ai/adaptive.cjs');
const {execFileSync}=require('node:child_process');
function run(args){
  return JSON.parse(execFileSync(process.execPath,[path.resolve(__dirname,'../tools/tide.cjs'),...args.split(' ')],
    {env:{...process.env,TIDE_DATA_ROOT:tmp},encoding:'utf8',stdio:'pipe',windowsHide:true}));
}
const {verifyPlan}=require('../tools/ai/replay.cjs');
const ctx=open(),e=engine(ctx);
test.after(()=>{ctx.db.close();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})});

test('water state reuse agrees with uncached screening for both ET timelines',()=>{
  let seed=3911;
  const rand=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*n);
  const fields=z=>z&&[z.invalid,z.debt,z.death,z.openingGauge,z.kill,z.d13,z.total];
  for(const ref of ['F680','F711']){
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
  const auto=run('hunt --budget 2201 --workers 1 --random 7 --turn 11 --et 1');
  assert.equal(auto.computed+auto.duplicates+auto.blocked+auto.hits,2201);
  assert.equal(get(ctx.db,auto.best).data.units.length,8);
});

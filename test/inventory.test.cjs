'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'solver-inventory-'));
for(const sub of ['data/catalog','seasons/current'])
  fs.cpSync(path.resolve(__dirname,'..',sub),path.join(tmp,sub),{recursive:true});
process.env.SOLVER_DATA_ROOT=tmp;
process.env.SOLVER_STATE=path.join(tmp,'state');
const {open,get,engine,inputKey}=require('../tools/ai/store.cjs');
const {verifyPlan}=require('../tools/ai/replay.cjs');
const inv=require('../tools/ai/inventory.cjs');
const ctx=open(),e=engine(ctx),{db,m}=ctx;
test.after(()=>{db.close();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})});
const cli=s=>JSON.parse(execFileSync(process.execPath,[require.resolve('../tools/solver.cjs'),...s.split(' ')],
  {windowsHide:true,encoding:'utf8',stdio:'pipe'}));

test('independent budgets use real slot grades and retain existing fingerprints',()=>{
  const c=get(db,'F680'),seen=new Set();
  for(const counts of ['000','010','111','120','201','222','777']){
    const mode='auto-'+[...counts].join('-'),r=inv.allocate(e,c.data,mode);
    const p=e.validateNew(e.decode(r.data)),z=inv.inspect(e,p,mode);
    assert.equal(z.outputs,2);
    assert.deepEqual(z.used,[...counts].map(n=>Math.min(+n,2)));
    const k=e.prepare(p);
    assert.equal(inputKey(e.encode(k.restore(k.input))),inputKey(r.data));
    if(counts==='222')assert.equal(inputKey(r.data),inputKey(get(db,'F765').data));
    if(counts==='120')assert.deepEqual(z.actors,[['達非','24/24/23'],['涅肯達莉亞','23/24/23']]);
    seen.add(inputKey(r.data));
  }
  assert.equal(seen.size,6);
  const p=e.decode(c.data);
  const actors=damage=>inv.attackers(p,{turns:[{rows:damage.map((damage,i)=>({i,damage}))}]});
  assert.deepEqual(actors([0,0,1,0,0,5000,100,0]),[6]);
  assert.deepEqual(actors([0,0,1,50,0,5000,100,150]),[7,6,3]);
  verifyPlan(e,c,m);
});

test('auto loop, tactical interventions, groups and resumes enforce independent caps',()=>{
  const flags=' --weapon24 1 --ring24 2';
  const loop='loop --target 13 --workers 2 --budget 128';
  for(const invalid of ['--gloves24 8','--weapon24 1.5','--ring24=-1','--weapon24 1 --gear main24'])
    assert.throws(()=>cli(loop+' --batches 1 '+invalid));
  assert.throws(()=>cli('hunt --target 15 --weapon24 1 --budget 32'),/縮短回合/);
  const a=cli(loop+flags+' --batches 3 --intervene 2');
  assert.equal(a.gear,'auto-1-2-0');
  assert.deepEqual(a.loadout.used,[1,2,0]);
  assert.equal(a.batches,3);
  const b=cli('hunt --groups 2 --budget 256 --workers 2'+flags);
  assert.equal(b.gear,a.gear);
  const ids=[a.last.best,a.leader,b.best,...cli('best'+flags).top.map(c=>c.id)];
  for(const id of ids){
    const {p}=verifyPlan(e,get(db,id),m);
    const actual=inv.inspect(e,p,a.gear);
    assert.equal(actual.used[2],0);
  }
  const zero=cli(loop+' --batches 1');
  assert.deepEqual(zero.loadout.used,[0,0,0]);
  assert.equal(zero.cycle,1);
  const high=cli(loop+' --weapon24 2 --ring24 2 --gloves24 2 --batches 1');
  assert.deepEqual(high.loadout.used,[2,2,2]);
  assert.equal(high.cycle,1);
  assert.equal(db.prepare('SELECT count(*) n FROM search_trend').get().n,3);
  assert.equal(cli('loop-status --target 13 --brief').loops[0].gear,high.gear);
  assert.equal(cli('hunt --budget 32'+flags).prepared,undefined);
});

test('fixed-grade rolls accept a legal water kill below the record threshold',()=>{
  const fit=cli('tune --id F501 --budget 12');
  assert(fit.valid>0);
  assert.equal(fit.kill,15);
  const {grades}=require('../tools/ai/competition.cjs');
  const child=get(db,fit.id);
  assert.equal(grades(m,child.data),grades(m,get(db,'F501').data));
  verifyPlan(e,child,m);
});

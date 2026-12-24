'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'solver-gear-'));
for(const sub of ['data/catalog','seasons/current'])
  fs.cpSync(path.resolve(__dirname,'..',sub),path.join(tmp,sub),{recursive:true});
process.env.SOLVER_DATA_ROOT=tmp;
process.env.SOLVER_STATE=path.join(tmp,'state');
const {open,get,engine,inputKey}=require('../tools/ai/store.cjs');
const {verifyPlan}=require('../tools/ai/replay.cjs');
const {inspect}=require('../tools/ai/gear.cjs');
const ctx=open(),e=engine(ctx),{db,m}=ctx;
test.after(()=>{db.close();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})});
const cli=s=>JSON.parse(execFileSync(process.execPath,[require.resolve('../tools/solver.cjs'),...s.split(' ')],
  {windowsHide:true,encoding:'utf8',stdio:'pipe'}));

test('same actions, different grades retain distinct keys and actual slots',()=>{
  const original=get(db,'F680'),{allocate}=require('../tools/ai/refinement.cjs');
  const a=allocate(e,original.data),b=allocate(e,original.data,'main24');
  const low=e.encode(a.p),high=e.encode(b.p);
  assert.deepEqual(low.turns,high.turns);
  assert.notEqual(inputKey(low),inputKey(high));
  assert(b.total>a.total);
  assert.throws(()=>inspect(e,{data:low},'main24'),/實際配裝/);
  assert.throws(()=>inspect(e,{data:high},'ring24'),/實際配裝/);
  assert.throws(()=>e.decode({...high,profile:{weapon:[high.primary]}}),/武器與手部/);
  assert.deepEqual(e.encode(allocate(e,high).p),low);
  verifyPlan(e,original,m);
});

test('controller propagates authorized grades through rotation and automatic interventions',()=>{
  const loop='loop --target 13 --workers 2 --budget 128 --batches 1';
  assert.throws(()=>cli(loop+' --gear typo'),/gear/);
  assert.throws(()=>cli('loop --target 15 --gear main24 --batches 1'),/縮短回合/);
  assert.throws(()=>cli('loop --target 15 --gear locked --batches 1'),/完整配裝/);
  assert.throws(()=>cli('hunt --seeds F680 --gear main24 --budget 20'),/配裝模式/);
  const low=cli(loop+' --gear ring24');
  assert.equal(low.gear,'ring24');
  assert.equal(low.loadout.main,'23/24/23');
  const high=cli('loop --target 13 --workers 2 --budget 128 --batches 4 --intervene 2 --gear main24');
  assert.equal(high.cycle,4);
  assert.equal(high.gear,'main24');
  assert.equal(high.tier,'main24');
  assert.equal(high.loadout.main,'24/24/24');
  assert.equal(high.loadout.secondary,'23/23/23');
  assert(high.prepared>0);
  const brief=cli('loop-status --target 13 --brief').loops[0];
  assert.deepEqual(brief.loadout,high.loadout);
  assert.equal(brief.gear,high.gear);
  assert.equal(brief.workers,2);
  assert.equal(db.prepare('SELECT count(*) n FROM search_trend').get().n,2);
  assert.equal(get(db,low.last.best).tier,'primary');
  for(const id of [high.leader,high.last.best,high.tactic.seed,high.tactic.reverse,high.tactic.team].filter(Boolean)){
    const c=get(db,id);
    assert.equal(c.tier,'main24');
    const {p}=verifyPlan(e,c,m);
    const raised=p.units.flatMap((u,i)=>u.equipment.flatMap(x=>{
      const item=e.T.battle.items.get(x.id);
      return item.fixedRef||x.ref===23?[]:[[i,item.part,x.ref]];
    }));
    assert.deepEqual(raised,['Weapon','Jewelry','Gloves'].map(k=>[c.data.primary,k,24]));
  }
  const page=fs.readFileSync(path.join(tmp,'solver-failures.html'),'utf8');
  assert(page.includes('13/main24')&&page.includes('13/primary'));
  assert.throws(()=>cli('hunt --gear ring24 --seeds '+high.last.best+' --budget 32'),/配裝模式/);
  const normal=cli(loop+' --gear ring24');
  assert.equal(normal.loadout.main,'23/24/23');
  assert.equal(normal.cycle,1);
  assert.equal(normal.prepared,undefined);
});

test('all24 reuses exact dual carry seeds and rejects both with extra support upgrades',()=>{
  const {selection}=require('../tools/ai/hunt.cjs');
  const {isAll}=require('../tools/ai/gear.cjs');
  const pool=selection(ctx,2,[],1,13,null,false,'all24');
  assert.equal(pool.prepared,0);
  assert(pool.candidates.length>1);
  assert(pool.candidates.every(c=>isAll(get(db,c.id).data)));
  assert.throws(()=>cli('hunt --gear all24 --budget 24 --seeds F680'),/雙輸出/);
  assert.throws(()=>cli('loop --gear all24 --target 15 --batches 1'),/縮短回合/);
  const top=cli('best --target 13 --tier all24').top;
  assert.equal(top[0].total,pool.leader.total);
  assert(top.every(c=>isAll(get(db,c.id).data)));
  const r=cli('loop --target 13 --gear all24 --budget 128 --workers 2 --batches 1');
  assert.equal(r.loadout.main,'24/24/24');
  assert.equal(r.loadout.secondary,'24/24/24');
  assert.equal(r.gear,'all24');
  assert.equal(r.cycle,1);
  const c=get(db,r.last.best);
  const {p}=verifyPlan(e,c,m);
  assert(isAll(c.data));
  for(const [i,u] of p.units.entries())for(const x of u.equipment){
    const w=e.T.battle.items.get(x.id);
    assert.equal(x.ref,w.fixedRef??([6,7].includes(i)&&['Weapon','Jewelry','Gloves'].includes(w.part)?24:23));
  }
  const grouped=cli('hunt --gear all24 --groups 2 --budget 128 --workers 2');
  for(const g of grouped.groups)assert(isAll(get(db,g.best).data));
  const reverse=cli('reverse --id '+r.leader+' --budget 32');
  assert(isAll(get(db,reverse.id).data));
});

test('same-turn lock selects only the record grade allocation',()=>{
  const {selection}=require('../tools/ai/hunt.cjs');
  const record={id:'F501',turn:15};
  const pool=selection(ctx,2,[],0,15,record,false,'locked');
  assert.equal(pool.gear,'locked');
  assert.equal(pool.tier,'weapon');
  assert(pool.candidates.length>0);
  const grades=id=>db.prepare('SELECT grades FROM replay_grades WHERE id=?').get(id).grades;
  assert(pool.candidates.every(c=>grades(c.id)===grades(record.id)));
  assert.throws(()=>selection(ctx,2,[],0,15,record,false,'ring24'),/locked/);
});

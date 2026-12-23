'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tide-gear-'));
for(const sub of ['data/catalog','seasons/current'])
  fs.cpSync(path.resolve(__dirname,'..',sub),path.join(tmp,sub),{recursive:true});
process.env.TIDE_DATA_ROOT=tmp;
process.env.TIDE_STATE=path.join(tmp,'state');
const {open,get,engine,inputKey}=require('../tools/ai/store.cjs');
const {verifyPlan}=require('../tools/ai/replay.cjs');
const {inspect}=require('../tools/ai/gear.cjs');
const ctx=open(),e=engine(ctx),{db,m}=ctx;
test.after(()=>{db.close();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})});
const cli=s=>JSON.parse(execFileSync(process.execPath,[require.resolve('../tools/tide.cjs'),...s.split(' ')],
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
  const low=cli(loop);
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
  const page=fs.readFileSync(path.join(tmp,'Tide-Failures.html'),'utf8');
  assert(page.includes('13/main24')&&page.includes('13/primary'));
  assert.throws(()=>cli('hunt --gear ring24 --seeds '+high.last.best+' --budget 32'),/配裝模式/);
  const normal=cli(loop);
  assert.equal(normal.loadout.main,'23/24/23');
  assert.equal(normal.cycle,1);
  assert.equal(normal.prepared,undefined);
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

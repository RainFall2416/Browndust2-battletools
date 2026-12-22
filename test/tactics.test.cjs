'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tide-tactics-'));
const root=path.resolve(__dirname,'..');
for(const name of ['data/catalog','seasons/current'])fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true});
process.env.TIDE_DATA_ROOT=dir;
process.env.TIDE_STATE=path.join(dir,'db');
const {open,engine,get}=require('../tools/ai/store.cjs');
const {verifyPlan}=require('../tools/ai/replay.cjs');
const ctx=open(),e=engine(ctx);
test.after(()=>{ctx.db.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})});
function run(args,tool='tide'){
  const s=execFileSync(process.execPath,['tools/'+tool+'.cjs',...args.split(' ')],
    {cwd:root,encoding:'utf8',stdio:'pipe',windowsHide:true});
  assert.equal(s.trim().split('\n').length,1);
  return JSON.parse(s);
}
function verify(id){return verifyPlan(e,get(ctx.db,id),ctx.m).v}

test('controlled intervention separates immediate and delayed effects without changing history',()=>{
  const before=run('status'),c=get(ctx.db,'F680');
  const cmd='cause --id F680 --turn 11 --slot 8 --kind skill';
  const r=run(cmd),x=r.top[0];
  assert.equal(r.tested,1);
  assert.equal(r.verified,1);
  assert.equal(x.actor,'達非');
  assert.equal(x.peak,13);
  const v=verify('F680');
  c.data.turns[5][3][7]=0;
  const alt=e.T.simulate(e.decode(c.data));
  assert.equal(x.net,alt.total-v.total);
  assert.equal(x.now,alt.turns[5].roundDamage-v.turns[5].roundDamage);
  assert.equal(x.later,x.net-x.now);
  assert(x.later<0&&x.sp>0);
  assert(run(cmd+' --since '+r.cursor).unchanged);
  assert(run('cause --id F501 --kind hero').blocked.some(([s])=>s.includes('冷卻')));
  assert.deepEqual(run('status'),before);
});

test('inverse search funds a checkpoint, verifies the full tail and reuses its public number',()=>{
  const cmd='reverse --id F680 --turn 11 --damage 38000000000 --round 6000000000 --sp 10 --links 90';
  const r=run(cmd),t=verify(r.id).turns[5];
  assert(r.added&&r.verified&&r.met&&r.before.sp<10&&r.computed<=1200);
  assert.deepEqual(r.missing,{});
  assert(t.secondTick>0&&r.at.sp>=10&&r.at.links>=90&&r.at.round>=6000000000);
  assert.equal(r.at.damage,t.total-t.secondTick);
  assert.equal(r.at.round,t.roundDamage-t.secondTick);
  assert.equal(r.prefix[1],38000000000-r.at.round);
  const again=run(cmd);
  assert(!again.added&&again.id===r.id);
  assert.equal(verify('F680').turns[5].start-verify('F680').turns[5].spent,8);
  const miss=run('reverse --id F711 --damage 100000000000 --budget 32');
  assert(!miss.met&&miss.missing.damage===100000000000-miss.at.damage);
  const t15=run('reverse --id F501 --budget 24');
  assert.equal(t15.goal.damage,95096371276);
  assert.deepEqual(get(ctx.db,t15.id).data.profile,get(ctx.db,'F501').data.profile);
});

test('exploration really swaps cores, includes unseen combinations and keeps blocked trials separate',()=>{
  const base=get(ctx.db,'F680'),r=run('explore --id F680 --limit 6 --budget 80');
  assert(r.verified>=2&&r.results.some(x=>x.blocked)&&r.results.some(x=>x.unseen&&x.id));
  assert.equal(new Set(r.results.map(x=>x.core.join())).size,6);
  for(const x of r.results){
    if(x.blocked){assert(!x.id);continue}
    const c=get(ctx.db,x.id),v=verify(x.id);
    assert.deepEqual(c.data.units.slice(3,5).map(u=>u[0]),x.core);
    assert.notDeepEqual(x.core,r.base);
    assert.equal(x.computed,80);
    assert.equal(v.total,x.total);
    assert.deepEqual(c.data.profile,base.data.profile);
    assert.equal(x.focus[0],v.turns[6].roundDamage-base.meta.damage[6]);
  }
  assert(run('check','history')['Tide-Failures.html']>0);
});

test('reject mismatched, legacy, disabled or out-of-range requests',()=>{
  run('invalidate --id F1096','history');
  for(const args of ['cause --id F416','reverse --turn 10','reverse --id F680 --et 1','reverse --sp 31',
    'reverse --budget 0','explore --slots 4,6','explore --limit 7','cause --slot 10','cause --kind unknown',
    ...['cause','reverse','explore'].map(cmd=>cmd+' --id F1096')])assert.throws(()=>run(args),/Command failed/);
  verify('F1096');
});

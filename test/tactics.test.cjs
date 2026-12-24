'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'solver-tactics-'));
const root=path.resolve(__dirname,'..');
for(const name of ['data/catalog','seasons/current'])fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true});
process.env.SOLVER_DATA_ROOT=dir;
process.env.SOLVER_STATE=path.join(dir,'db');
const {open,engine,get,insert,exact,inputKey}=require('../tools/ai/store.cjs');
const {verifyPlan}=require('../tools/ai/replay.cjs');
const ctx=open(),e=engine(ctx);
test.after(()=>{ctx.db.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})});
function run(args,tool='solver'){
  const s=execFileSync(process.execPath,['tools/'+tool+'.cjs',...args.split(' ')],
    {cwd:root,encoding:'utf8',stdio:'pipe',windowsHide:true});
  assert.equal(s.trim().split('\n').length,1);
  return JSON.parse(s);
}
function verify(id){return verifyPlan(e,get(ctx.db,id),ctx.m).v}

test('pressure is per actor; payment and SP failure are traced without writing a replay',()=>{
  const before=run('status'),cmd='constraint --id F501 --turn 15 --start 23 --protect 3';
  const r=run(cmd),[off,on]=r.trials;
  assert(r.required&&r.met&&r.tested===2&&r.verified===1);
  assert.deepEqual(r.best,{shield:false});
  assert.deepEqual(off.trigger,{turn:12,boss:'收縮水壓',count:9,limit:10,purged:false});
  assert.equal(on.trigger.count,10);
  assert(on.trigger.purged);
  assert.deepEqual(off.payment,{turn:13,spent:18,cut:1,source:[9,'芮彼泰雅','水上精靈 +5 潛能']});
  assert.deepEqual(on.payment,{turn:13,spent:19,cut:0});
  assert.deepEqual([off.start,off.need,on.start,on.need],[23,23,22,23]);
  assert.match(on.blocked,/T15.*1 SP/);
  assert(!on.total&&off.total===get(ctx.db,'F501').total);
  assert(run(cmd+' --since '+r.cursor).unchanged);
  assert(!run('constraint --id F501 --protect 5').met);
  assert(!run('constraint --id F501 --start 24').met);
  assert.deepEqual(run('cause --id F501 --kind effect --slot 3').best,r.best);
  const tie=run('constraint --id F680');
  assert(!tie.required&&tie.verified===2&&tie.best.shield);
  assert.deepEqual(run('constraint --id F711').options,[]);
  assert.deepEqual(run('status'),before);
});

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
  assert.equal(t15.goal.damage,ctx.m.event.boss.hp); // R16 lacks a verifiable loadout.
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
  assert(run('check','history')['solver-failures.html']>0);
});

test('reject mismatched, legacy, disabled or out-of-range requests',()=>{
  run('invalidate --id F1096','history');
  for(const args of ['cause --id F416','reverse --turn 10','reverse --id F680 --et 1','reverse --sp 31',
    'reverse --budget 0','explore --slots 4,6','explore --limit 7','cause --slot 10','cause --kind unknown',
    'constraint --protect 0','constraint --start 31','reverse --protect 10',
    ...['cause','constraint','reverse','explore'].map(cmd=>cmd+' --id F1096')])assert.throws(()=>run(args),/Command failed/);
  verify('F1096');
});

test('reverse and auto hunt can rescue a shield-on seed without changing its actions or grades',()=>{
  // Reduce the final burst so the shield-on version is a legal, losing seed.
  for(const n of [1,2]){
    const {rule,tier,target,needed,data}=get(ctx.db,'F501'),id='Mshield'+n;
    data.shield=true;
    data.turns.at(-1)[3][4]-=n;
    const v=e.T.simulate(e.decode(data));
    assert(!v.errors&&!v.kill);
    insert(ctx.db,{id,rule,tier,target,needed,data,total:v.total-v.turns.at(-1).secondTick,kill:v.kill,
      damage:v.turns.map(t=>t.roundDamage)});
    verify(id);
    const r=n===1?run(`reverse --id ${id} --damage 0 --protect 3 --start 23 --budget 1`):
      run(`hunt --target 15 --seeds ${id} --workers 1 --budget 8 --random 239`);
    if(n===1){
      assert(r.before.purged&&!r.at.purged&&r.met&&r.verified);
      assert.equal(r.before.start,22);
      assert.equal(r.at.start,23);
      assert.deepEqual(r.edits,[]);
    }else assert.equal(r.computed+r.duplicates+r.hits+r.blocked,8);
    assert.deepEqual(r.effects,{shield:false});
    const best=r.id??r.best;
    assert.equal(verify(best).kill,15);
    // Hunt can subsequently improve the order or burst. Check the isolated
    // switch was itself replayed and saved before those improvements.
    const off={...data,shield:false};
    const saved=ctx.db.prepare('SELECT id FROM plan WHERE exact=?').get(exact(inputKey(off),off.turns));
    assert.equal(verify(saved.id).kill,15);
    assert.deepEqual(get(ctx.db,saved.id).data,off);
    assert.deepEqual(get(ctx.db,id).data,data);
    if(n===1){
      run(`invalidate --id ${r.id}`,'history');
      const blocked=run(`constraint --id ${id} --protect 3`);
      assert(!blocked.met&&!blocked.required&&blocked.trials[1].excluded);
      const miss=run(`reverse --id ${id} --damage 0 --protect 3 --start 23 --budget 1`);
      assert(!miss.met&&miss.at.purged);
      assert.deepEqual(miss.missing,{protect:1,start:1});
    }
  }
});

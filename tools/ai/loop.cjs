'use strict';
// A single controller per target and boss. Children run one bounded hunt
// at a time, so the engine and in-memory caches are reset between batches.
const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {active,check,json,transaction}=require('./catalog.cjs');
const {due,intervene}=require('./intervention.cjs');
const {standings}=require('./records.cjs');

function alive(pid){
  try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
function list(db){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='search_loop'").get())return [];
  return db.prepare('SELECT * FROM search_loop ORDER BY target').all().map(r=>({
    target:r.target,pid:r.pid,running:!!r.pid&&alive(r.pid),stopping:!!r.stop,
    updated:r.updated,...JSON.parse(r.info)
  }));
}
function status(ctx){
  const {db}=ctx;
  const jobs=db.prepare('SELECT count(*) jobs,sum(expires<unixepoch()) expired FROM job WHERE owner IS NOT NULL').get();
  const pending=db.prepare("SELECT 1 FROM sqlite_master WHERE name='pending_batch'").get()?
    db.prepare('SELECT count(*) n FROM pending_batch').get().n:0;
  return {season:ctx.m.id,current:standings(ctx).current,jobs:jobs.jobs,expired:jobs.expired||0,pending,
    pageRetry:require('./publish.cjs').pending(db),loops:list(db)};
}
function stopReason(record,target,baseline){
  if(!record)return;
  if(record.turn<target)return 'shorter';
  if(record.turn===target&&(target===13||record.total>baseline))return 'goal';
}
function options(target,batch,available){
  const turns=target===15?[15,13,11,9,7,5,3,1]:[13,11,9,7,5,3,1];
  const turn=turns[batch%turns.length];
  // Revisit other rosters on T13 instead of spending every round on the leaders.
  if(target===13&&batch%4===3){
    const offset=available?(3*Math.floor(batch/4))%available:0;
    return ['--turn',turn,'--groups',3,'--offset',offset];
  }
  return ['--turn',turn];
}
async function control(ctx,cmd,{target,budget=target===15?300000:400000,workers=target===15?16:8,batches,intervene:interval=6,gear,group},publishHistory){
  const {db,m}=ctx;
  if(cmd==='loop-status')return status(ctx);
  const fixed=m.engine==='fixed-v1';
  check(!ctx.frozen&&ctx.dir===active,'只支援現行首領');
  require('./store.cjs').goal(m,target);
  check(target===13||target===15,'請指定 --target 13 或 15');
  if(cmd==='loop-stop'){
    if(list(db).some(r=>r.target===target&&r.running))
      db.prepare('UPDATE search_loop SET stop=1 WHERE target=?').run(target);
    return status(ctx);
  }
  check(workers>=1&&workers<=24&&budget>=16&&budget<=2000000,'workers 1～24，budget 16～2000000');
  check(interval===0||interval>=2,'intervene 須為 0 或至少 2');
  check(batches===undefined||batches>0,'batches 須大於零，持續搜尋請省略');
  db.exec('CREATE TABLE IF NOT EXISTS search_loop(target INTEGER PRIMARY KEY,pid INTEGER,stop INTEGER,updated INTEGER,info TEXT)');
  const info={interval,workers,budget,batches:0,proposals:0,computed:0,verified:0,busyRetries:0,started:Date.now(),state:'starting'};
  ctx.group=group;
  const current=()=>require('./competition.cjs').record(ctx,target,info.group??group);
  info.gear=require('./gear.cjs').resolve(ctx,target,current(),gear).mode;
  const initial=current();
  let baseline=initial?.id&&initial.turn<=target&&initial.id!==m.benchmark.ref?initial.total:m.event.boss.hp-1;
  const reason=()=>{
    const r=current();
    if(r?.id===m.benchmark.ref)return;
    if(r?.id&&info.gear==='locked')return !initial||r.turn<initial.turn||r.total>baseline?'goal':undefined;
    return stopReason(r,target,baseline);
  };
  info.baseline=baseline;
  transaction(db,()=>{
    const previous=list(db).find(r=>r.target===target);
    check(!previous?.running,'該目標已有持續搜尋');
    const resume=previous?.gear===info.gear?previous:null;
    info.rounds=resume?.rounds??0;
    info.offsets=resume?.offsets??{};
    info.cycle=resume?.cycle??resume?.batches??0;
    info.available=resume?.available??0;
    db.prepare('INSERT OR REPLACE INTO search_loop VALUES(?,?,0,unixepoch(),?)').run(target,process.pid,json(info));
  });
  const save=db.prepare('UPDATE search_loop SET updated=unixepoch(),info=? WHERE target=? AND pid=?');
  const paused=db.prepare('SELECT stop FROM search_loop WHERE target=? AND pid=?');
  const stopped=()=>reason()||paused.get(target,process.pid)?.stop!==0;
  function run(cmd,...args){
    if(cmd!=='cause'&&require('./inventory.cjs').automatic(info.gear))args.push('--gear',info.gear);
    info.state=cmd;
    save.run(json(info),target,process.pid);
    const r=spawnSync(process.execPath,[require.resolve('../tide.cjs'),cmd,'--season',m.id,'--target',String(target),...args.map(String)],{encoding:'utf8',windowsHide:true});
    if(r.error)throw r.error;
    if(r.status!==0)throw Error(r.stderr.trim().slice(0,240)||cmd+' failed '+r.status);
    return JSON.parse(r.stdout);
  }
  let retries=0,next;
  try{
    for(;;){
      const stop=reason();
      if(stop){info.state=stop;break}
      if(paused.get(target,process.pid)?.stop!==0){info.state='stopped';break}
      if(info.batches===batches){info.state='complete';break}
      const disk=fs.statfsSync(ctx.folder);
      if(disk.bavail*disk.bsize<8*1024**3){
        info.state='waiting-for-space';
        save.run(json(info),target,process.pid);
        await delay(30000);
        continue;
      }
      if(!info.loadout){
        info.et=fixed?0:group?JSON.parse(db.prepare('SELECT family FROM ranked WHERE pool=?').get(group).family)[1]:2;
        const pool=require('./hunt.cjs').selection(ctx,info.et,[],0,target,current(),false,info.gear);
        const {engine,seed}=require('./store.cjs');
        const c=seed(db,pool.leader.id);
        info.loadout=require('./gear.cjs').inspect(engine(ctx),c,info.gear);
        info.leader=require('./archive.cjs').number(db,c);
        info.tier=pool.tier;
        info.group=db.prepare('SELECT pool FROM ranked WHERE uid=?').get(c.id)?.pool??group;
        if(target===15&&pool.prepared&&current()?.turn===target&&current()?.pool===info.group){
          info.gear='locked';info.tier=c.tier;
          info.baseline=baseline=current().total;
        }
        if(pool.prepared){
          info.prepared=pool.prepared;
          info.state='publishing';
          save.run(json(info),target,process.pid);
          publishHistory();
        }
        continue; // A converted seed may already have won, or a stop was requested.
      }
      const extra=fixed?[]:next??options(target,info.cycle,info.available);
      info.state='searching';
      info.turn=extra[1];
      info.batchStarted=Date.now();
      save.run(json(info),target,process.pid);
      const args=['hunt','--season',m.id,'--target',target,'--gear',info.gear,'--budget',budget,'--workers',workers,...(info.group?['--group',info.group,'--et',info.et]:[]),...extra];
      const r=spawnSync(process.execPath,[require.resolve('../tide.cjs'),...args.map(String)],{encoding:'utf8',windowsHide:true});
      if(r.error)throw r.error;
      if(r.status!==0){
        if(reason())continue;
        if(/SQLITE_BUSY|database is locked/i.test(r.stderr)){
          info.busyRetries++;
          info.state='retrying';
          save.run(json(info),target,process.pid);
          await delay(Math.min(30000,1000*2**Math.min(5,retries++)));
          continue;
        }
        if(extra.includes('--groups')&&r.stderr.includes('此範圍無符合條件')&&info.available){
          info.available=0;
          continue;
        }
        throw Error(r.stderr.trim().slice(0,240)||'搜尋程序異常退出 '+r.status);
      }
      retries=0;
      const z=JSON.parse(r.stdout);
      check(z.gear===info.gear&&z.tier===info.tier&&z.loadout,'子程序配裝不符，已停止');
      info.loadout=z.loadout;
      info.leader=z.leader;
      if(z.available)info.available=z.available;
      next=undefined;
      info.cycle++;
      info.trend=z.trend;
      info.tier=z.tier;
      if(z.prepared)info.prepared=(info.prepared||0)+z.prepared;
      info.batches++;
      info.proposals+=z.computed+z.duplicates+z.hits+z.blocked;
      info.computed+=z.computed;
      info.verified+=z.verified;
      info.last={turn:info.turn,elapsedMs:Date.now()-info.batchStarted,workers:z.workers,db:z.db,
        perSec:z.efficiency.perSec,counts:z.efficiency.counts,best:z.best,over:z.over,gap:z.gap,verified:z.verified,record:z.record};
      if(!fixed&&due(z.trend,interval)&&!stopped()){
        try{next=intervene(info,run,stopped)}
        catch(e){
          if(stopped())continue;
          if(!/SQLITE_BUSY|database is locked/i.test(e.message))throw e;
          info.busyRetries++;
          info.tactic.stage='busy';
        }
      }
    }
  }catch(e){
    info.state='error';info.error=e.message.slice(0,240);throw e;
  }finally{
    db.prepare('UPDATE search_loop SET pid=NULL,stop=0,updated=unixepoch(),info=? WHERE target=? AND pid=?')
      .run(json(info),target,process.pid);
  }
  return {season:m.id,target,...info,current:current()};
}
module.exports={control,list,stopReason};

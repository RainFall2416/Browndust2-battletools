'use strict';
// One controller owns a season-bound worker pool. Each lane receives a fresh
// seed and cache. Only the parent accesses the search database.
const cpu=require('./cpu.cjs');
const publication=require('./publish.cjs');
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
function stopReason(record,target,baseline,killOnly=false){
  if(!record)return;
  if(record.turn<target)return 'shorter';
  if(record.turn===target&&(killOnly||record.total>baseline))return 'goal';
}
function options(aim,batch,available,rotate){
  const turn=aim-2*(batch%((aim+1)/2));
  if(rotate&&batch%4===3){
    const offset=available?(3*Math.floor(batch/4))%available:0;
    return ['--turn',turn,'--groups',3,'--offset',offset];
  }
  return ['--turn',turn];
}
async function control(ctx,cmd,{target,budget=400000,workers:limit,batches,intervene:interval=6,gear,group,cpu:mode},publishHistory,parse){
  const workers=limit??(mode==='full'?16:8);
  const {db,m}=ctx;
  if(cmd==='loop-status')return status(ctx);
  const fixed=m.engine==='fixed-v1';
  check(!ctx.frozen&&ctx.dir===active,'只支援現行首領');
  if(cmd==='loop-stop'&&target===undefined){
    const active=list(db).filter(r=>r.running);
    if(!active.length)return status(ctx);
    check(active.length===1,'多個搜尋執行中，請指定要停止的工作');
    target=active[0].target;
  }
  const plan=target===undefined?require('./objective.cjs').automatic(ctx,group):null;
  if(plan){
    target=plan.target;
    group=plan.group;
    gear??=plan.gear;
  }
  require('./store.cjs').goal(m,target);
  if(cmd==='loop-stop'){
    if(list(db).some(r=>r.target===target&&r.running))
      db.prepare('UPDATE search_loop SET stop=1 WHERE target=?').run(target);
    return status(ctx);
  }
  check(workers>=1&&workers<=24&&budget>=16&&budget<=2000000,'workers 1～24，budget 16～2000000');
  check(interval===0||interval>=2,'intervene 須為 0 或至少 2');
  check(batches===undefined||batches>0,'batches 須大於零，持續搜尋請省略');
  db.exec('CREATE TABLE IF NOT EXISTS search_loop(target INTEGER PRIMARY KEY,pid INTEGER,stop INTEGER,updated INTEGER,info TEXT)');
  const schedule=cpu.scheduler(mode??(limit===undefined?'auto':'system'),workers);
  const info={...plan,interval,cpu:schedule.mode,cap:schedule.cap,workers,budget,batches:0,proposals:0,computed:0,verified:0,busyRetries:0,started:Date.now(),state:'starting'};
  if(plan?.objective==='minimum')return {season:m.id,...info,state:'minimum'};
  ctx.group=group;
  const current=()=>require('./competition.cjs').record(ctx,target,info.group??group);
  info.gear=require('./gear.cjs').resolve(ctx,target,current(),gear).mode;
  const initial=current();
  let baseline=initial?.id&&initial.turn<=target&&initial.id!==m.benchmark.ref?initial.total:m.event.boss.hp-1;
  const reason=()=>{
    const r=current();
    if(r?.id===m.benchmark.ref)return;
    if(plan)return stopReason(r,info.aim,baseline,true);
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
    const r=spawnSync(process.execPath,[require.resolve('../solver.cjs'),cmd,'--season',m.id,'--target',String(target),...args.map(String)],{encoding:'utf8',windowsHide:true});
    if(r.error)throw r.error;
    if(r.status!==0)throw Error(r.stderr.trim().slice(0,240)||cmd+' failed '+r.status);
    return JSON.parse(r.stdout);
  }
  let retries=0,next,dirty=false;
  const perf=info.perf={searchMs:0,theoryMs:0,publishMs:0,pages:0,solveMs:0,cpuMs:0};
  function flush(){
    const mark=performance.now();
    publishHistory();
    perf.publishMs+=Math.round(performance.now()-mark);
    perf.pages++;
    dirty=false;
  }
  ctx.pool=require('./pool.cjs').createPool(schedule.mode);
  try{
    for(;;){
      if(paused.get(target,process.pid)?.stop!==0){info.state='stopped';break}
      const stop=reason();
      if(stop){
        if(!plan||!current()?.pool){info.state=stop;break}
        // Keep the original lease and remaining batch budget. A different
        // script requires a new claim and may already be running elsewhere.
        const updated=require('./objective.cjs').automatic(ctx,info.group);
        if(updated.target!==target){info.state=stop;info.next=updated;break}
        check(updated.kill&&updated.kill<=info.aim,'新擊殺紀錄已變更，請重新啟動');
        Object.assign(info,updated);
        if(!info.aim){info.state='minimum';break}
        group=ctx.group=info.group;
        info.baseline=baseline=current().total;
        if(info.batches===batches){info.state='complete';break}
        info.loadout=info.trend=next=undefined;
        info.cycle=0;
        continue;
      }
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
        if(pool.prepared&&current()?.pool===info.group){
          info.gear='locked';info.tier=c.tier;
          info.baseline=baseline=current().total;
        }
        if(pool.prepared){
          info.prepared=pool.prepared;
          info.state='publishing';
          save.run(json(info),target,process.pid);
          flush();
        }
        continue; // A converted seed may already have won, or a stop was requested.
      }
      const extra=fixed?[]:next??options(info.aim??target,info.cycle,info.available,target===require('./water-season.cjs').short);
      info.workers=schedule.workers;
      info.state='searching';
      info.turn=extra[1]??info.aim;
      info.batchStarted=Date.now();
      save.run(json(info),target,process.pid);
      const args=['hunt','--season',m.id,'--target',target,'--gear',info.gear,'--budget',budget,'--workers',info.workers,
        ...(info.group?['--group',info.group,'--et',info.et]:[]),...(info.aim&&info.aim<target?['--aim',info.aim]:[]),...extra];
      const before=publication.generation(db),load=cpu.sample();
      let z;
      try{
        const {o}=parse(args.map(String));
        z=await require('./hunt.cjs').hunt(ctx,o);
      }catch(error){
        if(publication.generation(db)!==before)dirty=true;
        if(reason())continue;
        if(/SQLITE_BUSY|database is locked/i.test(error.message)){
          info.busyRetries++;
          info.state='retrying';
          save.run(json(info),target,process.pid);
          await delay(Math.min(30000,1000*2**Math.min(5,retries++)));
          continue;
        }
        if(extra.includes('--groups')&&error.message.includes('此範圍無符合條件')&&info.available){
          info.available=0;
          continue;
        }
        throw error;
      }
      retries=0;
      const searchMs=Date.now()-info.batchStarted;
      const cpuLoad=schedule.adjust(load,z.db);
      info.affinity=ctx.pool.affinity;
      perf.searchMs+=searchMs;
      perf.solveMs+=z.db.solveMs;
      perf.cpuMs+=z.db.cpuMs;
      if(fixed&&due(z.trend,interval)&&!stopped()){
        const round=info.rounds++;
        const tactic=info.tactic={cycle:info.cycle+1,stage:'tune',seed:z.best};
        try{
          Object.assign(tactic,require('./evolve.cjs').develop(ctx,z.best,44,z.random,round,stopped));
          tactic.stage='done';
        }catch(error){
          if(!/SQLITE_BUSY|database is locked|候選仍在搜尋中/i.test(error.message))throw error;
          info.busyRetries++;
          tactic.stage='busy';
        }
      }
      const mark=performance.now();
      if(db.prepare('SELECT 1 FROM unfinished LIMIT 1').get()){
        try{require('./theory.cjs').drain(ctx,64)}
        catch(error){console.warn('理論工作保留待續',error.message.slice(0,160))}
      }
      const theoryMs=Math.round(performance.now()-mark);
      perf.theoryMs+=theoryMs;
      if(publication.generation(db)!==before){
        dirty=true;
        publication.queue(db);
      }
      const pending=publication.pending(db);
      if(z.won||pending?.due<=Date.now()/1000)flush();
      if(!pending)dirty=false;
      check(z.gear===info.gear&&z.tier===info.tier&&z.loadout,'本批配裝不符，已停止');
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
      const cpuPct=Math.round(1000*z.db.cpuMs/Math.max(1,z.db.solveMs*load.cores))/10;
      info.last={teams:z.teams,turn:info.turn,searchMs,theoryMs,cpuPct,...cpuLoad,elapsedMs:Date.now()-info.batchStarted,workers:z.workers,db:z.db,
        perSec:z.efficiency.perSec,counts:z.efficiency.counts,best:z.best,kill:z.kill,over:z.over,gap:z.gap,verified:z.verified,record:z.record};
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
    try{
      await ctx.pool.close();
      info.affinity=ctx.pool.affinity;
      delete ctx.pool;
      if(dirty||publication.pending(db)?.code==='queued')flush();
    }catch(error){
      info.state='error';info.error=error.message.slice(0,240);throw error;
    }finally{
      perf.elapsedMs=Date.now()-info.started;
      perf.perSec=Math.round(info.computed*1000/Math.max(1,perf.elapsedMs));
      db.prepare('UPDATE search_loop SET pid=NULL,stop=0,updated=unixepoch(),info=? WHERE target=? AND pid=?')
        .run(json(info),target,process.pid);
    }
  }
  return {season:m.id,target,...info,current:current()};
}
module.exports={control,list,stopReason};

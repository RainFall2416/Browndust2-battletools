'use strict';
const water=require('./water-season.cjs');
const {randomUUID}=require('node:crypto');
const {isMainThread,workerData,parentPort}=require('node:worker_threads');
const {hash,json,read,check,transaction}=require('./catalog.cjs');
const {seed:usable,engine,insert,inputKey,exact}=require('./store.cjs');
const {award,better}=require('./records.cjs');
const {simulate,replay,screenScore,complete}=require('./replay.cjs');
const {variants,edits}=require('./constraint.cjs');

const strategies=['order','position','skill','burst'];
const version=hash([__filename,'./replay.cjs','./constraint.cjs','./state.cjs']
  .map(name=>read(require.resolve(name))));
const chunkSize=512;
function jobId(ctx,seed,mode,random){
  return hash([ctx.scope,ctx.preview??false,version,seed.exact,mode,random,ctx.db.prepare('SELECT uid FROM replay_flag ORDER BY uid').all()]).slice(0,24);
}
// Keep one compact undo list per live batch. The large fingerprint index
// is written once per proposal, never rewritten just to clear an owner.
function release(db,owner){
  const row=db.prepare('SELECT keys FROM pending_batch WHERE owner=?').get(owner);
  if(!row)return;
  const undo=db.prepare('DELETE FROM seen WHERE k=?');
  for(let i=0;i<row.keys.length;i+=32)undo.run(row.keys.subarray(i,i+32));
  db.prepare('DELETE FROM pending_batch WHERE owner=?').run(owner);
}
function claim(db,id,seed,params,budget){
  return transaction(db,()=>{
    // Recover abandoned reservations even if a different seed is resumed first.
    for(const {owner} of db.prepare('SELECT owner FROM pending_batch WHERE NOT EXISTS(SELECT 1 FROM job WHERE job.owner=pending_batch.owner AND expires>=unixepoch())').all())release(db,owner);
    db.exec('DELETE FROM seen WHERE owner IN (SELECT owner FROM job WHERE expires<unixepoch());'+
      'UPDATE job SET owner=NULL,expires=NULL WHERE expires<unixepoch()');
    let s={attempted:0,evaluated:0,screened:0,verified:0,best:seed.total,bestKill:seed.kill,bestId:seed.id,
      rng:params.random,stale:0,arms:strategies.map(()=>[0,0])};
    db.prepare('INSERT OR IGNORE INTO job VALUES(?,?,?,NULL,NULL,?)').run(id,seed.id,json(params),json(s));
    const row=db.prepare('SELECT *, expires>=unixepoch() live FROM job WHERE id=?').get(id);
    s=JSON.parse(row.checkpoint);
    if(row.owner&&row.live)return {state:'busy',s};
    if(s.attempted>=budget||s.won){
      db.prepare('UPDATE job SET owner=NULL,expires=NULL WHERE id=?').run(id);
      return {state:'cached',s};
    }
    const owner=randomUUID();
    db.prepare('UPDATE job SET owner=?,expires=unixepoch()+120 WHERE id=?').run(owner,id);
    return {owner,s};
  });
}
function mutate(turns,p,mode,random,j=random(turns.length)) {
  const [hero,pos,order,acts]=turns[j];
  if(!p.route16){
    const i=random(order.length);
    if(mode==='position'){
      const cell=(pos[i]+1+random(24))%25,b=pos.indexOf(cell);
      if(b>=0)pos[b]=pos[i];
      pos[i]=cell;
    }else if(mode==='order'&&order.length>1){
      const to=(i+1+random(order.length-1))%order.length;
      order.splice(to,0,order.splice(i,1)[0]);
    }else if(mode==='skill'){
      const n=p.units[i].skills.length;
      if(n)acts[i]=4*(((acts[i]>>2)+1+random(n))%(n+1));
    }else if(mode==='burst'){
      const cap=p.units[i].skills[(acts[i]>>2)-1]?.max;
      if(cap)acts[i]=(acts[i]&~3)+((acts[i]%4+1+random(cap))%(cap+1));
    }
    return;
  }
  const a=random(8);
  if(mode==='order'){
    const seq=order.filter(i=>i!==8);
    const to=(a+1+random(7))%8;
    seq.splice(to,0,seq.splice(a,1)[0]);
    if(pos.length===9)seq.splice(seq.indexOf(5)+1,0,8);
    turns[j][2]=seq;
  }else if(mode==='position'){
    const i=acts[8]>=0?random(9):a;
    const cell=(pos[i]+1+random(24))%25;
    const b=pos.indexOf(cell);
    if(b===8&&acts[8]<0)return;
    if(b>=0)pos[b]=pos[i];
    pos[i]=cell;
  }else if(mode==='skill'){
    // Keep ET deployment timing fixed for each evaluator.
    if(a===2&&acts[a]>>2===3)return;
    const count=a===2?2:p.units[a].skills.length;
    acts[a]=4*(((acts[a]>>2)+1+random(count))%(count+1));
  }else{
    if((hero===1||hero===4)&&random(4)===0){turns[j][0]=5-hero;return}
    const eligible=acts.slice(0,8).flatMap((v,i)=>p.units[i].skills[(v>>2)-1]?.max?[i]:[]);
    if(!eligible.length)return;
    const i=eligible[random(eligible.length)], k=acts[i]>>2;
    const cap=p.units[i].skills[k-1].max;
    acts[i]=4*k+((acts[i]%4+1+random(cap))%(cap+1));
  }
}
function rows(k,turns){
  if(k.fromTurns)return k.fromTurns(turns);
  return turns.map(([g,p,o,a])=>({g,p,o:o.filter(i=>i!==8),
    a:a.map((v,i)=>i===8?v>>2:4*k.m.types[i][v>>2]+(v&3))}));
}
// The main thread owns the only boss connection for this search. Each lane
// has one outstanding request at most. Never hold a DB lock while waiting on a worker.
function ask(message){
  return new Promise((resolve,reject)=>{
    parentPort.once('message',r=>r.error?reject(Error(r.error)):resolve(r));
    parentPort.postMessage(message);
  });
}
let resident;
async function run({preview,aim,m,pinned,ref,budget,mode,policy,id,seed,owner,s,state,initial}){
  const counters=['hits','blocked','probes','switches','grafts','graftValid','verified'];
  for(const key of counters)s[key]??=0;
  const before={...s};
  const byPhase={},times={propose:0,admit:0,screen:0,replay:0,commit:0};
  const report=status=>({byPhase,times,seed:ref,job:id,status,attempted:s.attempted,computed:s.evaluated-before.evaluated,
    duplicates:s.attempted-before.attempted-(s.evaluated-before.evaluated),screened:s.screened-before.screened,
    ...Object.fromEntries(counters.map(k=>[k,s[k]-before[k]])),
    best:s.bestId,effects:s.effects,kill:s.bestKill,total:s.best,record:s.record,gap:(s.bestKill&&s.bestKill<seed.target?m.event.boss.hp:seed.needed)-s.best,won:!!s.won});
  if(!owner)return report(state);
  if(!resident)resident={m,pinned};
  check(resident.m.id===m.id && json(resident.pinned)===json(pinned),'worker 期別不符');
  const e=engine(resident);
  {
    const p=e.validateNew(e.decode(seed.data));
    // A setting changes the initial state, even for identical actions. Share
    // neither prefix rejections nor scores between its prepared evaluators.
    const configs=variants(e,p,seed.data,mode==='auto'?undefined:[]).map(({p:q,base})=>{
      const k=e.prepare(q),back=e.encode(k.restore(k.input));
      check(inputKey(back)===base&&json(back.turns)===json(seed.data.turns),'不支援此種子的技能或出手序');
      const state=require('./state.cjs');
      const cache=e.fixed?state.fixedCache(k,q,e.T):policy&&state.stateCache(k,q);
      return {k,base,cache};
    });
    check(exact(configs[0].base,seed.data.turns)===seed.exact,'種子輸入不符');
    const discovery=e.fixed&&require('./discovery.cjs');
    const front=e.fixed&&!preview?[{metrics:discovery.metrics(e.T.simulate(p))}]:[];
    let anchor=initial;
    const adaptive=policy&&require('./adaptive.cjs');
    const pieces=policy?.pieces||[];
    s.stats??=pieces.map(()=>[0,0]);
    const rand=n=>Math.floor(((s.rng=(Math.imul(s.rng,1664525)+1013904223)>>>0)/4294967296)*n);
    // Double buffer: freeze the completed checkpoint before drawing more RNG.
    // Commit it with the next admission, atomically replacing the undo list.
    let previous;
    while(s.attempted<budget&&!s.won){
      let tick=performance.now();
      const count=Math.min(chunkSize,budget-s.attempted), batch=new Map();
      const rates=s.arms.map(([n,good])=>(good+1)/(n+4));
      const exploit=rates.indexOf(Math.max(...rates));
      const phase=policy?.schedule?.[(Math.floor(s.attempted/chunkSize)+policy.offset)%policy.schedule.length];
      let metrics;
      if(phase){
        if(s.phase!==undefined&&s.phase!==phase)s.switches++;
        s.phase=phase;
        metrics=byPhase[phase]??={tried:0,computed:0,verified:0,wins:0};
      }
      // Keep exploring under-sampled donors, but prefer splices with a track
      // record of clearing the SP, survival, cooldown and gauge checks.
      const promising=pieces.filter((_,i)=>s.stats[i][0]<12||s.stats[i][1]*5>=s.stats[i][0]);
      // Probe the unmodified timeline first, then pair mutations within the
      // same proposal budget. Explicit single-action modes keep settings fixed.
      let i=0;
      function propose(config,turns,arm,piece){
        const key=exact(config.base,turns);
        batch.set(key,{config,turns,arm,key,source:piece?.source,donor:piece&&pieces.indexOf(piece)});
        i++;
      }
      while(i<count&&s.attempted+i<configs.length-1)propose(configs[s.attempted+i+1],seed.data.turns,0);
      while(i<count){
        const arm=mode==='auto'?(rand(4)===0?exploit:rand(4)):strategies.indexOf(mode);
        const turns=(rand(5)?anchor:seed.data.turns).map(([g,p,o,a])=>[g,p.slice(),o.slice(),a.slice()]);
        let changes=1+rand(Math.min(5,2+Math.floor(s.stale/4))),piece,focus;
        if(policy){
          const index=Math.floor((s.attempted+i-(configs.length-1))/configs.length);
          const direct=index<pieces.length;
          if(direct||phase==='splice'||!rand(5)){
            const menu=!direct&&promising.length&&rand(5)?promising:pieces;
            piece=adaptive.graft(turns,menu,rand,direct?index:undefined);
          }
          focus=policy.focus??piece?.end??(turns.length-1-rand(3));
          if(direct)changes=0;
          else if(phase==='burst'){
            adaptive.transfer(turns,p,rand,focus);
            changes=1+rand(3);
          }else if(phase==='range')changes=3+rand(4);
          else if(phase==='splice')changes=2+rand(3);
        }
        for(let h=0;h<changes;h++){
          let action=strategies[h&&mode==='auto'?rand(4):arm];
          if(policy&&phase!=='range'&&action==='skill'&&rand(4))action=strategies[rand(2)];
          const limit=aim&&aim<seed.target?(aim+1)/2:turns.length;
          const j=policy&&phase!=='range'&&focus<limit&&rand(3)===0?focus:rand(limit);
          mutate(turns,p,action,rand,j);
        }
        for(const config of configs){
          if(i>=count)break;
          propose(config,turns,arm,piece);
        }
      }
      // The lease, admission and checkpoint are transactional. Never hold a lock while simulating.
      const entries=[...batch.values()];
      const keys=Buffer.concat(entries.map(v=>Buffer.from(v.key,'hex')));
      times.propose+=performance.now()-tick;
      tick=performance.now();
      const {mask,stop}=await ask({keys,previous});
      previous=undefined;
      times.admit+=performance.now()-tick;
      tick=performance.now();
      if(stop)return report('superseded');
      const todo=entries.filter((_,i)=>mask[i]);
      s.attempted+=count;
      s.evaluated+=todo.length;
      const improvements=[],previousBest=s.bestId;
      const skipped=s.hits+s.blocked;
      for(const {config:{k,cache},turns,arm,key,source,donor} of todo){
        const hits=cache?.stats.hits;
        const x=rows(k,turns), z=cache?cache.evaluate(x):k.evaluate(x);
        if(source){s.grafts++;s.stats[donor][0]++}
        s.arms[arm][0]++;
        if(!z||z.invalid||z.debt||z.death||(!e.fixed&&z.openingGauge<1000&&!(z.kill&&z.kill<7))||(z.kill&&z.kill%2!==1))continue;
        if(!cache||hits===cache.stats.hits)s.screened++;
        if(source){s.graftValid++;s.stats[donor][1]++}
        // For a surviving boss the unlogged T15 total is only an upper bound.
        // Request the last enemy tick only for potential improvements, even
        // on a state-cache hit. Logging the entire search would be expensive.
        const bound=screenScore(z,seed.target);
        if(bound>=s.best*0.98)s.arms[arm][1]++;
        if(!e.fixed&&!preview&&!better(z.kill,bound,s.bestKill,s.best))continue;
        const score=!e.fixed&&seed.target===water.long&&!z.kill
          ?screenScore(k.evaluate(x,true),seed.target):bound;
        if(!e.fixed&&!preview&&!better(z.kill,score,s.bestKill,s.best))continue;
        times.screen+=performance.now()-tick;
        tick=performance.now();
        try{
          const q=e.validateNew(k.restore(x));
          const v=e.T.simulate(q);
          if((!e.fixed&&!v.native16)||!complete(v,turns.length))continue;
          const total=v.total-v.turns.at(-1).secondTick;
          if(total!==score||v.kill!==z.kill)continue;
          const improves=better(v.kill,total,s.bestKill,s.best);
          const discoveryV1=e.fixed?discovery.metrics(v):undefined;
          if(!preview){
            if(!e.fixed&&!improves)continue;
            if(e.fixed){
              const entry={metrics:discoveryV1};
              if(!discovery.admit(front,entry)&&!improves)continue;
            }
          }
          const data=e.encode(q);
          check(exact(inputKey(data),data.turns)===key,'重建動作不符');
          const decoded=e.decode(data), checked=simulate(e,decoded);
          check(checked.total===total&&checked.v.kill===v.kill,'精簡輸入重播不符');
          replay(e,decoded,v);
          s.verified++;
          const uid='C'+key.slice(0,20);
          if(better(v.kill,total,s.bestKill,s.best)){
            s.best=total;
            s.effects=edits(p,seed.data,data).effects;
            s.bestId=uid;
            s.bestKill=v.kill;
            anchor=turns;
          }
          improvements.push({id:uid,rule:m.rule,tier:seed.tier,target:seed.target,total,needed:seed.needed,kill:v.kill,
            data,discoveryV1,damage:v.turns.map(t=>t.roundDamage),parent:ref,...(source?{parents:[ref,source]}:{}),job:id});
        }finally{times.replay+=performance.now()-tick;tick=performance.now()}
      }
      times.screen+=performance.now()-tick;
      if(policy||e.fixed)for(const key of ['hits','blocked','probes'])
        s[key]=before[key]+configs.reduce((sum,c)=>sum+(c.cache?.stats[key]??0),0);
      if(metrics){
        metrics.tried+=count;
        metrics.computed+=todo.length-(s.hits+s.blocked-skipped);
        metrics.verified+=improvements.length;
        if(improvements.length&&better(s.bestKill,s.best,policy.high.kill,policy.high.total))metrics.wins++;
      }
      s.stale=(e.fixed?s.bestId!==previousBest:improvements.length)?0:s.stale+1;
      if(!improvements.length && s.attempted<budget){
        previous=json(s);
        continue;
      }
      tick=performance.now();
      const {record}=await ask({improvements,checkpoint:s});
      times.commit+=performance.now()-tick;
      if(record){s.won=true;s.record=record}
    }
    return report(s.won?'won':'done');
  }
}
function writer(db,stats,gear){
  const pending=db.prepare('INSERT OR IGNORE INTO seen(k) VALUES(?)');
  const reserve=db.prepare('INSERT INTO pending_batch(owner,keys) VALUES(?,?)');
  const renew=db.prepare('UPDATE job SET expires=unixepoch()+120 WHERE id=? AND owner=?');
  const commit=db.prepare('UPDATE job SET checkpoint=?,expires=unixepoch()+120 WHERE id=? AND owner=?');
  const finish=db.prepare('DELETE FROM pending_batch WHERE owner=?');
  const faster=db.prepare("SELECT 1 FROM real_record WHERE kill<? AND json_extract(family,'$[0]')<? LIMIT 1");
  return (id,owner,target,message)=>{
    const start=performance.now();
    return transaction(db,()=>{
      const wait=performance.now()-start;
      stats.locks++;
      stats.waitMs+=wait;
      stats.maxWaitMs=Math.max(wait,stats.maxWaitMs);
      return apply(id,owner,target,message);
    });
  };
  function apply(id,owner,target,message){
    if(message.previous){
      check(commit.run(message.previous,id,owner).changes===1,'過期工作不可提交');
      finish.run(owner);
    }
    if(message.keys){
      if(faster.get(target,target))return {stop:true};
      check(renew.run(id,owner).changes===1,'工作租約已轉移');
      const keys=message.keys,mask=new Uint8Array(keys.length/32),undo=[];
      for(let i=0;i<mask.length;i++){
        const key=keys.subarray(i*32,i*32+32);
        if(pending.run(key).changes){mask[i]=1;undo.push(key)}
      }
      if(undo.length)reserve.run(owner,Buffer.concat(undo));
      return {mask};
    }
    const {improvements,checkpoint}=message;
    for(const result of improvements){
      insert(db,result);
      require('./inventory.cjs').remember(db,gear,result.id);
      const record=result.kill&&award(db,result.id);
      if(record){checkpoint.won=true;checkpoint.record=record}
    }
    check(commit.run(json(checkpoint),id,owner).changes===1,'過期工作不可提交');
    finish.run(owner);
    return {record:checkpoint.record};
  }
}
async function lane(ctx,pool,write,{seed:ref,budget,random,policy},mode,aim){
  const {db,m,pinned}=ctx,seed=usable(db,ref);
  check(seed.rule===m.rule,'新搜尋不允許沿用舊規則 '+ref);
  const id=jobId(ctx,seed,aim&&aim<seed.target?[mode,policy,aim]:policy?[mode,policy]:mode,random);
  const {owner,s,state}=claim(db,id,seed,{mode,random,policy},budget);
  const data={aim,preview:ctx.preview,m,pinned,ref,budget,mode,policy,id,seed,owner,s,state};
  if(!owner)return run(data);
  try{
    data.initial=usable(db,s.bestId).data.turns;
    return await pool.execute(data,message=>write(id,owner,seed.target,message));
  }finally{
    transaction(db,()=>{
      release(db,owner);
      db.prepare('UPDATE job SET owner=NULL,expires=NULL WHERE id=? AND owner=?').run(id,owner);
    });
  }
}
// Split a hunt budget over independent RNG streams. Plain solve retains
// one cumulative checkpoint per seed, even when worker counts change.
function lanes({parallel,seeds,random,budget,policies,budgets,workers}){
  const jobs=seeds.map((seed,i)=>({seed,budget:budgets?.[i]??budget,random,policy:policies?.[i],count:1}));
  if(policies||parallel){
    for(let n=jobs.length;n<workers;n++){
      const job=jobs.reduce((a,b)=>a.budget/a.count>=b.budget/b.count?a:b);
      if(job.budget/(job.count+1)<(parallel?8:4096))break;
      job.count++;
    }
  }
  return jobs.flatMap(({seed,budget,random,policy,count})=>Array.from({length:count},(_,lane)=>({
    seed,budget:Math.floor(budget/count)+(lane<budget%count?1:0),
    random:(random+Math.imul(lane,0x9e3779b1))>>>0,
    policy:!policy||count===1?policy:{...policy,offset:(policy.offset+lane)%(policy.schedule?.length??require('./adaptive.cjs').phases.length),
      pieces:policy.pieces.filter((_,i)=>i%count===lane)}
  })));
}
async function solve(ctx,options){
  const {seeds,workers,mode,budget,random}=options;
  check(seeds.length>=1&&seeds.length<=16&&new Set(seeds).size===seeds.length,'需 1～16 條不同種子');
  check(['auto',...strategies].includes(mode),'策略錯誤');
  check(Number.isSafeInteger(budget)&&budget>0&&Number.isInteger(random)&&random>=0&&random<=0xffffffff,'請指定正整數 budget 和 uint32 random');
  check(Number.isInteger(workers)&&workers>=1&&workers<=24,'workers 範圍 1～24');
  for(const id of seeds)check(usable(ctx.db,id).rule===ctx.m.rule,'舊規則僅可重播 '+id);
  ctx.db.exec('CREATE INDEX IF NOT EXISTS inflight ON seen(owner) WHERE owner IS NOT NULL;'+
    'CREATE TABLE IF NOT EXISTS pending_batch(owner TEXT PRIMARY KEY,keys BLOB NOT NULL) WITHOUT ROWID');
  ctx.db.exec('PRAGMA cache_size=-65536; PRAGMA wal_autocheckpoint=8192');
  const stats=options.stats??{};
  Object.assign(stats,{locks:0,waitMs:0,maxWaitMs:0});
  const results=[],jobs=lanes(options),write=writer(ctx.db,stats,options.gear);
  const pool=ctx.pool??require('./pool.cjs').createPool();
  const start=performance.now(),cpu=process.cpuUsage();
  let cursor=0;
  async function next(){
    while(cursor<jobs.length){
      try{
        const r=await lane(ctx,pool,write,jobs[cursor++],mode,options.aim);
        results.push(r);
        if(options.policies&&(r.won||r.status==='superseded'))cursor=jobs.length;
      }catch(err){cursor=jobs.length;throw err}
    }
  }
  // On failure finish the remaining in-flight transactions before the caller closes SQLite.
  const settled=await Promise.allSettled(Array.from({length:Math.min(workers,jobs.length)},next));
  if(!ctx.pool)await pool.close();
  const usage=process.cpuUsage(cpu);
  stats.solveMs=Math.round(performance.now()-start);
  stats.cpuMs=Math.round((usage.user+usage.system)/1000);
  stats.workerMs=Object.fromEntries(['propose','admit','screen','replay','commit'].map(key=>
    [key,Math.round(results.reduce((total,r)=>total+r.times[key],0))]));
  const failed=settled.find(x=>x.status==='rejected');
  if(failed)throw failed.reason;
  const sum=key=>results.reduce((a,r)=>a+r[key],0);
  const ranked=results.sort((a,b)=>(a.kill||99)-(b.kill||99)||b.total-a.total||a.seed.localeCompare(b.seed));
  if(options.policies||options.parallel)return ranked;
  return {season:ctx.m.id,groups:results.length,computed:sum('computed'),duplicates:sum('duplicates'),
    screened:sum('screened'),busy:results.filter(r=>r.status==='busy').length,
    cached:results.filter(r=>r.status==='cached').length,wins:results.filter(r=>r.won).map(r=>r.record),
    top:ranked.slice(0,3).map(({seed,best,gap,attempted,effects})=>({seed,best,gap,attempted,effects}))};
}
if(!isMainThread&&workerData?.solver){
  function listen(){
    parentPort.once('message',async data=>{
      try{
        const value=await run(data);
        listen();
        parentPort.postMessage({done:true,value});
      }catch(e){parentPort.postMessage({done:true,error:e.message})}
    });
  }
  listen();
}
module.exports={release,solve,rows,mutate,lanes};

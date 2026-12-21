'use strict';
const {randomUUID}=require('node:crypto');
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const {hash,json,read,check,transaction}=require('./catalog.cjs');
const {open,get,engine,insert,inputKey,exact,goal}=require('./store.cjs');
const {simulate,replay}=require('./replay.cjs');

const strategies=['order','position','skill','burst'];
const version=hash(read(__filename)+read(require.resolve('./replay.cjs')));
const chunkSize=512;
function jobId(ctx,seed,mode,random){
  return hash([ctx.scope,version,seed.exact,mode,random]).slice(0,24);
}
function claim(db,id,seed,params,budget){
  return transaction(db,()=>{
    // Recover abandoned reservations even if a different seed is resumed first.
    db.exec('DELETE FROM seen WHERE owner IN (SELECT owner FROM job WHERE expires<unixepoch());'+
      'UPDATE job SET owner=NULL,expires=NULL WHERE expires<unixepoch()');
    let s={attempted:0,evaluated:0,screened:0,verified:0,best:seed.total,bestId:seed.id,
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
function run(ctx,e,options){
  const {db,m}=ctx,{seed:ref,budget,mode,random}=options, seed=get(db,ref);
  check(seed.rule===m.rule,'新搜尋不允許沿用舊規則 '+ref);
  const {policy}=options;
  const id=jobId(ctx,seed,policy?[mode,policy]:mode,random);
  const {owner,s,state}=claim(db,id,seed,{mode,random,policy},budget);
  const counters=['hits','blocked','probes','switches','grafts','graftValid','verified'];
  for(const key of counters)s[key]??=0;
  const before={...s};
  const report=status=>({seed:ref,job:id,status,attempted:s.attempted,computed:s.evaluated-before.evaluated,
    duplicates:s.attempted-before.attempted-(s.evaluated-before.evaluated),screened:s.screened-before.screened,
    ...(policy?Object.fromEntries(counters.map(k=>[k,s[k]-before[k]])):{}),
    best:s.bestId,gap:seed.needed-s.best,won:!!s.won});
  if(!owner)return report(state);
  const pending=db.prepare('INSERT OR IGNORE INTO seen VALUES(?,?)');
  const renew=db.prepare('UPDATE job SET expires=unixepoch()+120 WHERE id=? AND owner=?');
  const commit=db.prepare('UPDATE job SET checkpoint=?,expires=unixepoch()+120 WHERE id=? AND owner=?');
  const finish=db.prepare('UPDATE seen SET owner=NULL WHERE owner=?');
  try{
    const p=e.validateNew(e.decode(seed.data)), k=e.prepare(p), base=inputKey(seed.data);
    check(exact(base,e.encode(k.restore(k.input)).turns)===seed.exact,'不支援此種子的技能或出手序');
    const initial=get(db,s.bestId).data.turns;
    let anchor=initial;
    const cache=policy&&require('./state.cjs').stateCache(k,p);
    const adaptive=policy&&require('./adaptive.cjs');
    const pieces=policy?.pieces||[];
    s.stats??=pieces.map(()=>[0,0]);
    const rand=n=>Math.floor(((s.rng=(Math.imul(s.rng,1664525)+1013904223)>>>0)/4294967296)*n);
    while(s.attempted<budget&&!s.won){
      const count=Math.min(chunkSize,budget-s.attempted), batch=new Map();
      const rates=s.arms.map(([n,good])=>(good+1)/(n+4));
      const exploit=rates.indexOf(Math.max(...rates));
      const phase=policy&&adaptive.choosePhase(s,policy.offset);
      // Keep exploring under-sampled donors, but prefer splices with a track
      // record of clearing the SP, survival, cooldown and gauge checks.
      const promising=pieces.filter((_,i)=>s.stats[i][0]<12||s.stats[i][1]*5>=s.stats[i][0]);
      for(let i=0;i<count;i++){
        const arm=mode==='auto'?(rand(4)===0?exploit:rand(4)):strategies.indexOf(mode);
        const turns=(rand(5)?anchor:seed.data.turns).map(([g,p,o,a])=>[g,p.slice(),o.slice(),a.slice()]);
        let changes=1+rand(Math.min(5,2+Math.floor(s.stale/4))),piece,focus;
        if(policy){
          const direct=s.attempted+i<pieces.length;
          if(direct||phase==='splice'||!rand(5)){
            const menu=!direct&&promising.length&&rand(5)?promising:pieces;
            piece=adaptive.graft(turns,menu,rand,direct?s.attempted+i:undefined);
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
          const j=policy&&phase!=='range'&&rand(3)===0?focus:undefined;
          mutate(turns,p,action,rand,j);
        }
        const key=exact(base,turns);
        batch.set(key,{turns,arm,key,source:piece?.source,donor:piece&&pieces.indexOf(piece)});
      }
      // The lease, admission and checkpoint are transactional. Never hold a lock while simulating.
      const todo=transaction(db,()=>{
        check(renew.run(id,owner).changes===1,'工作租約已轉移');
        return [...batch.values()].filter(v=>pending.run(Buffer.from(v.key,'hex'),owner).changes);
      });
      s.attempted+=count;
      s.evaluated+=todo.length;
      const improvements=[];
      for(const {turns,arm,key,source,donor} of todo){
        const hits=cache?.stats.hits;
        const x=rows(k,turns), z=cache?cache.evaluate(x):k.evaluate(x);
        if(source){s.grafts++;s.stats[donor][0]++}
        s.arms[arm][0]++;
        if(!z||z.invalid||z.debt||z.death||(!e.fixed&&z.openingGauge<1000)||(z.kill&&z.kill!==seed.target))continue;
        if(!cache||hits===cache.stats.hits)s.screened++;
        if(source){s.graftValid++;s.stats[donor][1]++}
        const score=seed.target===13?z.d13:z.total;
        if(score>=s.best*0.98)s.arms[arm][1]++;
        if(score<=s.best)continue;
        const q=e.validateNew(k.restore(x));
        const v=e.T.simulate(q);
        if((!e.fixed&&!v.native16)||v.errors||v.turns.length!==turns.length||
          v.turns.some(t=>t.blocked||t.start<t.spent||t.start>30||t.end>30||t.end<0||
            t.arrival?.hp===0||t.rows.some(r=>!r.hp||r.hpAfterHit===0)))continue;
        const total=v.total-v.turns.at(-1).secondTick;
        if(total!==score||total<=s.best||(v.kill&&v.kill!==seed.target))continue;
        const data=e.encode(q);
        check(exact(inputKey(data),data.turns)===key,'重建動作不符');
        const decoded=e.decode(data), checked=simulate(e,decoded);
        check(checked.total===total&&checked.v.kill===v.kill,'精簡輸入重播不符');
        replay(e,decoded,v);
        s.verified++;
        s.best=total;
        s.bestId='C'+key.slice(0,20);
        s.won=v.kill===seed.target&&total>=goal(m,seed.target);
        anchor=turns;
        improvements.push({id:s.bestId,rule:m.rule,tier:seed.tier,target:seed.target,total,needed:seed.needed,kill:v.kill,
          data,damage:v.turns.map(t=>t.roundDamage),parent:ref,...(source?{parents:[ref,source]}:{}),job:id,passed:s.won});
      }
      if(cache)for(const key of ['hits','blocked','probes'])s[key]=before[key]+cache.stats[key];
      s.stale=improvements.length?0:s.stale+1;
      transaction(db,()=>{
        check(commit.run(json(s),id,owner).changes===1,'過期工作不可提交');
        for(const result of improvements)insert(db,result);
        finish.run(owner);
      });
    }
    return report(s.won?'won':'done');
  }finally{
    transaction(db,()=>{
      db.prepare('DELETE FROM seen WHERE owner=?').run(owner);
      db.prepare('UPDATE job SET owner=NULL,expires=NULL WHERE id=? AND owner=?').run(id,owner);
    });
  }
}
async function solve(ctx,options){
  const {seeds,workers,mode,budget,random}=options;
  check(seeds.length>=1&&seeds.length<=16&&new Set(seeds).size===seeds.length,'需 1～16 條不同種子');
  check(['auto',...strategies].includes(mode),'策略錯誤');
  check(Number.isSafeInteger(budget)&&budget>0&&Number.isInteger(random)&&random>=0&&random<=0xffffffff,'請指定正整數 budget 和 uint32 random');
  check(Number.isInteger(workers)&&workers>=1&&workers<=16,'workers 範圍 1～16');
  for(const id of seeds)check(get(ctx.db,id).rule===ctx.m.rule,'舊規則僅可重播 '+id);
  ctx.db.exec('CREATE INDEX IF NOT EXISTS inflight ON seen(owner) WHERE owner IS NOT NULL');
  const results=[];
  let cursor=0;
  async function next(){
    while(cursor<seeds.length){
      const index=cursor++,seed=seeds[index];
      const policy=options.policies?.[index];
      const r=await new Promise((resolve,reject)=>{
        const worker=new Worker(__filename,{workerData:{season:ctx.m.id,scope:ctx.scope,seed,mode,budget:options.budgets?.[index]??budget,random,policy}});
        worker.once('message',value=>value.error?reject(Error(value.error)):resolve(value));
        worker.once('error',reject);
        worker.once('exit',n=>{if(n)reject(Error('worker exit '+n))});
      });
      results.push(r);
      if(options.policies&&r.won)cursor=seeds.length;
    }
  }
  await Promise.all(Array.from({length:Math.min(workers,seeds.length)},next));
  const sum=key=>results.reduce((a,r)=>a+r[key],0);
  const ranked=results.sort((a,b)=>a.gap-b.gap||a.seed.localeCompare(b.seed));
  if(options.policies)return ranked;
  return {season:ctx.m.id,groups:results.length,computed:sum('computed'),duplicates:sum('duplicates'),
    screened:sum('screened'),busy:results.filter(r=>r.status==='busy').length,
    cached:results.filter(r=>r.status==='cached').length,wins:results.filter(r=>r.won).map(r=>r.best),
    top:ranked.slice(0,3).map(({seed,best,gap,attempted})=>({seed,best,gap,attempted}))};
}
if(!isMainThread){
  try{
    const ctx=open(workerData.season);
    try{check(!ctx.frozen&&ctx.scope===workerData.scope,'期別已變更');parentPort.postMessage(run(ctx,engine(ctx),workerData))}
    finally{ctx.db.close()}
  }catch(e){parentPort.postMessage({error:workerData.seed+' '+e.message})}
}
module.exports={solve,rows,mutate};

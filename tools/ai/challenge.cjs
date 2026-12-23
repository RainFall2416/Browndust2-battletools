'use strict';
// Strict novelty mode: do not place non-improving test plans on the main leaderboard.
const {randomUUID}=require('node:crypto');
const {hash,json,check,transaction}=require('./catalog.cjs');
const {seed:get,best,engine,insert,exact,inputKey,deck}=require('./store.cjs');
const {mutate,rows}=require('./solve.cjs');
// Compare the T13 prefix even for longer plans. Ignore gear, crit mode and unspawned ET.
function signature(p){
  return hash(p.rounds.slice(0,7).map((r,j)=>[r.hero??0,r.order
    .filter(i=>(p.units[i].join??1)<=j*2+1)
    .map(i=>[p.units[i].name,r.pos[i],r.actions[i].id,r.actions[i].b??0])]));
}
const {replay,verifyPlan,screenScore,complete}=require('./replay.cjs');

function structure(turns){
  return hash(turns.slice(0,7).map(([h,pos,order])=>[h,order.filter(i=>i!==8).map(i=>[i,pos[i]])]));
}
function known(ctx,e){
  const {db}=ctx;
  const history=new Set(), layouts=new Set();
  const {records}=deck(db);
  for(const {turns} of records){
    layouts.add(hash(turns.slice(0,7).map(r=>[r.g??0,r.order.map(([i,,,pos])=>[i,pos])])));
  }
  for(const {data} of db.prepare('SELECT data FROM plan').iterate()){
    const d=JSON.parse(data);
    history.add(signature(e.decode(d)));
    layouts.add(structure(d.turns));
  }
  return {history,layouts};
}
function stamp(p,turns){
  return hash(turns.map(([hero,pos,order,actions],j)=>[hero,order.filter(i=>p.units[i].join<=2*j+1)
    .map(i=>[p.units[i].name,pos[i],actions[i]>>2,actions[i]&3])]));
}
function setup(db){
  db.exec('CREATE TABLE IF NOT EXISTS legacy_t13(route TEXT PRIMARY KEY) WITHOUT ROWID;'+
    'CREATE TABLE IF NOT EXISTS explored_t13(route TEXT PRIMARY KEY,batch TEXT,round INTEGER) WITHOUT ROWID');
}
function challenge(ctx,{target,rounds,budget,random=1,seeds,gear}){
  check(target===13,'challenge 限 --target 13');
  check(Number.isInteger(random)&&random>=0&&random<=0xffffffff,'--random 範圍為 uint32');
  check(Number.isInteger(rounds)&&rounds>0&&rounds<=100,'--rounds 1～100');
  check(Number.isInteger(budget)&&budget>0&&budget<=10000,'--budget 每輪 1～10000 次提案');
  const {db,m}=ctx;
  setup(db);
  const fixed=m.engine==='fixed-v1';
  if(!seeds&&!fixed&&!gear)require('./baseline.cjs').prepare(ctx);
  seeds??=best(db,m,{target:13,tier:gear??(fixed?'fixed':'primary'),et:fixed?0:2,crit:fixed?+m.event.template.allCrit:1,limit:8}).filter(r=>!r.kill).map(r=>r.id);
  check(seeds.length>0&&new Set(seeds).size===seeds.length&&seeds.length<=16,'需 1～16 個不同種子');
  const e=engine(ctx), {history,layouts}=known(ctx,e);
  const pool=seeds.map(id=>{
    const seed=get(db,id);
    check(seed.target===13&&seed.rule===m.rule&&seed.kill===0,'只可用本期未擊殺的 T13 種子');
    const p=e.validateNew(e.decode(seed.data)),k=e.prepare(p);
    check(signature(p)===stamp(p,seed.data.turns),'編碼與角色出手不符');
    return {seed,p,k,base:inputKey(seed.data)};
  });
  const batch=randomUUID();
  // Repeating a strict challenge must explore another stream, including after a crash.
  random=transaction(db,()=>{
    const used=db.prepare('SELECT 1 FROM run_t13 WHERE stream=?');
    let stream=random;
    while(used.get(stream))stream=(stream+0x9e3779b1)>>>0;
    db.prepare('INSERT INTO run_t13 VALUES(?,?,?,?)').run(batch,stream,rounds,budget);
    return stream;
  });
  const old=db.prepare('SELECT 1 FROM legacy_t13 WHERE route=? UNION ALL SELECT 1 FROM explored_t13 WHERE route=? LIMIT 1');
  const seen=db.prepare('INSERT OR IGNORE INTO seen VALUES(?,NULL)');
  const admit=db.prepare('INSERT INTO explored_t13 VALUES(?,?,?)');
  const store=db.prepare('INSERT INTO trials_t13 VALUES(?,?,?)');
  const modes=['order','position','burst','skill'];
  const rand=n=>Math.floor(((random=(Math.imul(1664525,random)+1013904223)>>>0)/4294967296)*n);
  let computed=0,screened=0;
  const results=[];
  for(let round=1;round<=rounds;round++){
    const {seed,p,k,base}=pool[(round-1)%pool.length];
    const list=[];
    // Reserve short batches. Once admitted these proposals stay excluded even if the process stops.
    for(let start=0;start<budget;start+=256){
      const proposals=[];
      for(let i=start;i<Math.min(budget,start+256);i++){
        const turns=seed.data.turns.map(([g,p,o,a])=>[g,p.slice(),o.slice(),a.slice()]);
        const n=2+rand(4);
        for(let j=0;j<n;j++)mutate(turns,p,modes[rand(4)],rand);
        if(layouts.has(structure(turns)))continue;
        const route=stamp(p,turns);
        if(!history.has(route))proposals.push({turns,route,key:exact(base,turns)});
      }
      const work=transaction(db,()=>proposals.filter(({route,key})=>{
        if(old.get(route,route)||!seen.run(Buffer.from(key,'hex')).changes)return false;
        admit.run(route,batch,round);
        return true;
      }));
      for(const x of work){
        const z=k.evaluate(rows(k,x.turns));
        computed++;
        if(!z||z.invalid||z.death||z.debt||(!e.fixed&&z.openingGauge<1000&&!(z.kill&&z.kill<7))||z.kill&&z.kill%2!==1)continue;
        screened++;
        list.push({...x,kill:z.kill,score:screenScore(z,13)});
      }
    }
    list.sort((a,b)=>(a.kill||99)-(b.kill||99)||b.score-a.score);
    let picked;
    for(const x of list){
      const q=e.validateNew(k.restore(rows(k,x.turns))),v=e.T.simulate(q);
      if((!e.fixed&&!v.native16)||!complete(v,7)||x.kill!==v.kill)continue;
      const total=v.total-v.turns.at(-1).secondTick;
      if(total!==x.score)continue;
      const data=e.encode(q);
      check(exact(inputKey(data),data.turns)===x.key&&signature(q)===x.route,'還原後軸不一致');
      replay(e,q,v);
      if(ctx.preview&&picked){
        const {insert}=require('./store.cjs');
        insert(db,{id:'C'+x.key.slice(0,20),rule:m.rule,target:13,tier:seed.tier,seed:seed.id,total,
          needed:m.event.boss.hp,kill:v.kill,damage:v.turns.map(t=>t.roundDamage),data});
        continue;
      }
      picked={id:'X'+batch.slice(0,8)+'-'+round,rounds,rule:m.rule,target:13,tier:seed.tier,seed:seed.id,total,
        needed:m.event.boss.hp,kill:v.kill,damage:v.turns.map(t=>t.roundDamage),data,exact:x.key,route:x.route};
      if(!ctx.preview)break;
    }
    check(picked,'第 '+round+' 輪無新合法軸，未通過。批次 '+batch);
    layouts.add(structure(picked.data.turns));
    transaction(db,()=>{
      store.run(batch,round,json(picked));
      if(picked.total>seed.total){
        const {exact:key,route,...rest}=picked;
        insert(db,{...rest,id:'C'+key.slice(0,20),batch});
        require('./inventory.cjs').remember(db,gear,'C'+key.slice(0,20));
      }
    });
    picked.record=require('./records.cjs').award(db,picked.id);
    results.push(picked);
  }
  const top=results.sort((a,b)=>(a.kill||99)-(b.kill||99)||b.total-a.total)[0];
  return {batch,target,rounds,computed,excluded:budget*rounds-computed,screened,
    kills:results.filter(r=>r.kill).length,records:results.flatMap(r=>r.record?[r.record]:[]),best:top.record||top.id,total:top.total,gap:top.needed-top.total};
}
function audit(ctx,batch){
  check(batch,'需要 --id 批次編號');
  const {db,m}=ctx,e=engine(ctx),distinct=new Set();
  const rows=db.prepare('SELECT round,record FROM trials_t13 WHERE batch=? ORDER BY round').all(batch);
  check(rows.length,'找不到批次');
  const run=db.prepare('SELECT requested FROM run_t13 WHERE batch=?').get(batch);
  if(run)check(run.requested===rows.length,'批次未完成');
  const entry=db.prepare('SELECT batch,round FROM explored_t13 WHERE route=?');
  const old=db.prepare('SELECT 1 FROM legacy_t13 WHERE route=?');
  const archived=new Set();
  for(const {data} of db.prepare('SELECT data FROM plan WHERE num>0').iterate())
    archived.add(signature(e.decode(JSON.parse(data))));
  const checked=db.prepare('SELECT 1 FROM seen WHERE k=? AND owner IS NULL');
  const layouts=new Set();
  let kills=0;
  for(const {round,record} of rows){
    const r=JSON.parse(record);
    const {p,v}=verifyPlan(e,{...r,meta:{damage:r.damage}},m);
    const key=signature(p), first=entry.get(key);
    check((r.rounds??rows.length)===rows.length&&round===distinct.size+1,'批次不完整');
    check(r.target===13&&r.rule===m.rule&&complete(v,7)&&(!v.kill||v.kill<=13&&v.kill%2===1),'非 T13 方案');
    check(!archived.has(key)&&!old.get(key)&&checked.get(Buffer.from(r.exact,'hex')),'未通過歷史比對 '+r.id);
    const layout=structure(r.data.turns);
    check(!layouts.has(layout),'同批站位和順序重複');
    layouts.add(layout);
    check(key===r.route&&!distinct.has(key)&&first?.batch===batch&&first.round===round,'重複路線 '+r.id);
    distinct.add(key);
    if(v.kill)kills++;
  }
  return {batch,target:13,distinct:distinct.size,replayed:rows.length,kills};
}
module.exports={challenge,audit,stamp,structure,signature};

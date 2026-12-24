'use strict';
// Accessible only through boss-* commands. Solver workers never load research notes or captures.
const fs=require('node:fs'),path=require('node:path');
const {isDeepStrictEqual:equal}=require('node:util');
const {active,home,draft,archived,check,safe,parse,database,transaction,json,hash,catalog}=require('./catalog.cjs');
const {fields,adapter,trace}=require('./fixed.cjs');
const {neutral}=require('./neutral.cjs');
const {open,goal,exact,inputKey}=require('./store.cjs');
const {simulate,replay}=require('./replay.cjs');

function init(id){
  const folder=draft(id),current=path.join(active,'season.json');
  check((!fs.existsSync(current)||parse(current).id!==id)&&
    ![folder,home('current',id),archived(id)].some(f=>fs.existsSync(f)),'期別已存在');
  fs.mkdirSync(path.dirname(folder),{recursive:true});
  fs.mkdirSync(folder);
  const db=database(path.join(folder,'boss.sqlite'));
  try{
    db.exec('CREATE TABLE evidence(n INTEGER PRIMARY KEY,kind TEXT,topic TEXT,body TEXT,digest TEXT UNIQUE,withdrawn INTEGER DEFAULT 0)');
    return {season:id,stage:'research',next:'boss-log --id '+id+' --file private/observations.json'};
  }finally{db.close()}
}
const nonempty=(s,n=200)=>typeof s==='string'&&s.trim().length>0&&s.length<=n;
function log(db,id,file){
  const batch=parse(file);
  fields(batch,['id'],['experiments','traces','notes','withdraw']);
  check(batch.id===id,'觀測期別不符');
  return transaction(db,()=>{
    check(!fs.existsSync(path.join(draft(id),'inputs')),'建檔已鎖定');
    let added=0;
    for(const n of batch.withdraw??[]){
      check(Number.isSafeInteger(n)&&db.prepare('UPDATE evidence SET withdrawn=1 WHERE n=? AND withdrawn=0').run(n).changes,'無可撤回的觀測 '+n);
    }
    for(const kind of ['notes','experiments','traces'])for(const item of batch[kind]??[]){
      check(nonempty(item.source),'請記錄實測或資料來源');
      if(kind==='traces'){
        fields(item,['source','seed','turns']);
        check(Number.isInteger(item.seed)&&item.seed>0&&item.seed<=16&&Array.isArray(item.turns)&&item.turns.length>=1&&item.turns.length<=20
          &&item.turns.every(r=>Array.isArray(r)&&r.length===6&&r.every(v=>Number.isSafeInteger(v)&&v>=0)),'實測需逐輪記錄 6 個數值');
      }else{
        check(nonempty(item.topic,48),'請指定 topic');
        if(kind==='experiments'){
          fields(item,['topic','source','setup','observed','predictions']);
          check(nonempty(item.setup)&&item.predictions&&typeof item.predictions==='object'&&!Array.isArray(item.predictions)
            &&Object.keys(item.predictions).length>=2&&Object.keys(item.predictions).every(k=>nonempty(k,48)),'需指定條件與至少兩種假說');
          check([item.observed,...Object.values(item.predictions)].every(v=>typeof v==='boolean'||Number.isFinite(v)||nonempty(v,120)),'請使用單一可觀測讀數');
        }else check(nonempty(item.note,8000),'筆記不可空白');
      }
      const key=hash([kind,item]);
      added+=db.prepare('INSERT OR IGNORE INTO evidence(kind,topic,body,digest) VALUES(?,?,?,?)')
        .run(kind,item.topic??'F'+item.seed,json(item),key).changes;
    }
    return {added,...summary(db)};
  });
}
function evidence(db,kind){
  return db.prepare('SELECT n,body FROM evidence WHERE kind=? AND withdrawn=0 ORDER BY n').all(kind)
    .map(r=>({...JSON.parse(r.body),n:r.n}));
}
function analyze(db){
  const groups=new Map();
  for(const {topic,setup,observed,predictions} of evidence(db,'experiments')){
    const matches=Object.keys(predictions).filter(k=>predictions[k]===observed);
    const g=groups.get(topic)||{topic,setups:new Set(),remaining:matches};
    g.setups.add(setup);
    g.remaining=g.remaining.filter(k=>matches.includes(k));
    groups.set(topic,g);
  }
  return [...groups.values()].map(({topic,setups,remaining})=>({topic,conditions:setups.size,remaining,
    state:!remaining.length?'conflict':remaining.length>1||setups.size<2?'test':'supported'}));
}
function summary(db,topic){
  const groups=analyze(db);
  if(topic){
    const rows=db.prepare('SELECT n,kind,body FROM evidence WHERE topic=? AND withdrawn=0 ORDER BY n DESC LIMIT 5').all(topic);
    return {topic,result:groups.find(g=>g.topic===topic),recent:rows.map(({n,kind,body})=>({n,kind,entry:JSON.parse(body)}))};
  }
  const pending=groups.filter(g=>g.state!=='supported');
  const counts=db.prepare('SELECT kind,count(*) n FROM evidence WHERE withdrawn=0 GROUP BY kind').all();
  return {...Object.fromEntries(counts.map(r=>[r.kind,r.n])),topics:groups.length,
    pending:pending.length,review:pending.slice(0,5).map(g=>[g.topic,g.state]),supported:groups.filter(g=>g.state==='supported').slice(0,5).map(g=>[g.topic,g.remaining[0]])};
}
function compile(db,id,file,seal){
  const spec=parse(file);
  check(spec.engine==='fixed-v1','尚無符合機制的引擎。請保留研究資料，先擴充並驗證模型');
  const {boss,benchmark,catalog:version}=spec;
  check(benchmark===undefined||Number.isSafeInteger(benchmark)&&benchmark>=boss.hp&&benchmark<Number.MAX_SAFE_INTEGER,'基準須為不低於 HP 的總傷害');
  const cat=catalog(version),pinned={catalog:cat.digest};
  const event={boss,skillIds:[],collection:{atk:0,matk:0,hp:0,prop:0,rate:0},fixedId:id};
  try{require('../../src/runtime.cjs').use(cat.load(event))}finally{cat.db.close()}
  const seeds=neutral(spec,id),target=seeds[0].rounds.length*2-1;
  event.template=seeds[0];
  const m={id,workflow:2,catalog:version,target,engine:'fixed-v1',rule:'fixed',event,
    benchmark:benchmark===undefined?{ref:'kill',total:boss.hp-1}:{ref:'manual',total:benchmark}};
  m.templateGrades=[23,...require('./inventory.cjs').slots(require('../../src/planner.js').battle,event.template)];
  const e=adapter(m),known=new Set(),expected=evidence(db,'traces'),missing=[],diff=[],rows=[],predicted=[];
  const raw=e.T,finish=require('../../history/finish.js');
  e.T={...raw,simulate:p=>finish(raw.simulate(p),p)};
  const units=event.template.units.map(u=>[u.name]);
  const mismatch=expected.find(x=>x.seed>seeds.length);
  if(mismatch)throw Error('存在未納入的實測軸 F'+mismatch.seed);
  let firstKill;
  for(const [i,p] of seeds.entries()){
    const seed=i+1,{v,total}=simulate(e,p);
    check((!v.kill||v.kill%2===1&&total>=p.hp)&&v.turns.every(t=>t.spent<=t.start&&t.rows.every(r=>r.hp>0&&r.hpAfterHit!==0)),'F'+seed+' 擊殺回合、SP 或生存不符');
    replay(e,p,v);
    const data=e.encode(p),key=exact(inputKey(data),data.turns);
    check(!known.has(key),'建檔用排軸重複');known.add(key);
    const ledger=trace(v),tests=expected.filter(x=>x.seed===seed);
    if(!tests.length)missing.push(seed);
    if(!i){firstKill=v.kill;predicted.push(...ledger)}
    for(const t of tests){
      const j=ledger.findIndex((r,j)=>!equal(t.turns[j],r));
      if(j!==-1||t.turns.length!==ledger.length){
        const k=j<0?ledger.length:j;
        diff.push({n:t.n,seed,turn:2*k+1,observed:t.turns[k],model:ledger[k]});
      }
    }
    data.units=units.map((_,i)=>i);
    rows.push(json({id:'F'+seed,title:'本期實測對照 '+seed,rule:m.rule,target,tier:'fixed',
      total,needed:goal(m,target),kill:v.kill,damage:v.turns.map(t=>t.roundDamage),data}));
  }
  const groups=analyze(db);
  const conclusions=Object.fromEntries(groups.filter(g=>g.state==='supported').map(g=>[g.topic,g.remaining[0]]));
  const unresolved=groups.filter(g=>g.state!=='supported'||!Object.hasOwn(spec.conclusions??{},g.topic)||spec.conclusions[g.topic]!==g.remaining[0]);
  const ready=!missing.length&&!diff.length&&!unresolved.length&&equal(conclusions,spec.conclusions??{});
  const report={season:id,horizon:target,kill:firstKill,ready,seeds:rows.length,missing,differences:diff.length,first:diff[0],unresolved:unresolved.map(g=>g.topic).slice(0,5)};
  if(!seal)return {...report,...(!ready?{expectedConclusions:conclusions,firstSeedModel:predicted}:{})};
  check(ready,'建檔未通過，先用 boss-probe 核對實測、技能假說與逐輪差異');
  return {m,pinned,rows,units};
}
function run(cmd,options){
  const {id,file,topic}=options;
  safe(id);
  if(cmd==='boss-init')return init(id);
  const folder=[draft(id),home('current',id),archived(id)].find(f=>fs.existsSync(path.join(f,'boss.sqlite')));
  check(folder,'請先用 boss-init --id '+id);
  const locked=folder!==draft(id)||fs.existsSync(path.join(folder,'inputs'));
  check(!locked||cmd==='boss-gaps','已鎖定的建檔只供查詢，修訂請建立新 ID');
  const db=database(path.join(folder,'boss.sqlite'),locked);
  let ready;
  try{
    check(db.prepare("SELECT 1 FROM sqlite_master WHERE name='evidence'").get(),'此期沒有從零建檔紀錄');
    if(cmd==='boss-gaps')return {season:id,stage:locked?'locked':'research',...summary(db,topic)};
    check(file,'需提供 --file');
    if(cmd==='boss-team')return require('./team.cjs').team(db,options);
    if(cmd==='boss-log')return log(db,id,file);
    if(cmd==='boss-probe')return compile(db,id,file,false);
    check(cmd==='boss-lock','未知指令');
    ready=transaction(db,()=>{
      check(!fs.existsSync(path.join(folder,'inputs')),'建檔已鎖定');
      const {m,pinned,rows,units}=compile(db,id,file,true);
      return require('./season.cjs').saveDraft(m,pinned,rows,units,true);
    });
  }finally{db.close()}
  open(id,true).db.close();
  return ready;
}
module.exports={run};

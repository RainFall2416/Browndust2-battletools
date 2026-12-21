'use strict';
// SQLite is the only history reader. The browser pages are offline snapshots of one season.
const {open,deck,get,insert,goal,inputKey,exact}=require('./store.cjs');
const {transaction,check}=require('./catalog.cjs');
function read(fn){
  const ctx=open();
  try{return fn(ctx)}finally{ctx.db.close()}
}
const readDeck=()=>read(({db})=>deck(db));
const records=()=>readDeck().records;
const benchmark=()=>read(({m})=>m.benchmark.total);
function expand(c,m){
  if(c.rule==='fixed'){
    const e=require('./fixed.cjs').adapter(m);
    const p=e.validateNew(e.decode(c.data));
    const {id,target,total,needed,kill,rule,meta}=c;
    p.name=('T'+target+' · '+id).slice(0,40);
    return {id,p,rule,target,total,needed,kill,title:meta.title||p.name,
      note:meta.note||'固定劇本重播',damage:meta.damage};
  }
  const {T}=require('../raid-search.cjs');
  const p=T.clean(require('../raid-review.cjs').decode(c.data));
  const {id,target,total,needed,kill,rule,meta}=c;
  const {damage}=meta;
  const from=meta.seed||meta.parent;
  const title=meta.title||'本機搜尋 · '+id;
  const note=meta.note||('通過完整重播'+(from?'，起點 '+from:'')+'。');
  const tier=rule==='carry71'?T.battle.carryTier(p):T.battle.raidTier(p);
  const label=rule==='carry71'||['weapon','gloves','both'].includes(tier)?T.battle.tierNames[tier]:p.units[0].ref+' 分';
  p.name=('T'+target+' · '+label+' · '+title).slice(0,40);
  return {p,title,note,target,total,needed,kill,damage,...(rule==='legacy'?{}:{rule}),
    ...(c.data.profile?{profile:c.data.profile}:{}),...(!c.num?{id}:{})};
}
function snapshot({db,m}){
  const failures=[], highlights=[];
  // A challenge improvement has an X replay and a C leaderboard alias. Show it once.
  const previous=new Map([[15,m.benchmark.total]]);
  const scores=new Map();
  for(const r of db.prepare("SELECT exact,num,target,total,json_extract(meta,'$.improved') AS improved FROM plan WHERE rule=? ORDER BY rowid").iterate(m.rule)){
    const best=previous.get(r.target)??0;
    if(!r.num&&r.improved!==0)scores.set(r.exact,{record:r.total>best,previous:best});
    previous.set(r.target,Math.max(r.total,best));
  }
  for(const r of db.prepare('SELECT * FROM replay_results ORDER BY num=0,num,id').iterate()){
    const c=get(db,r.id), entry={...expand(c,m),id:c.id};
    if(!r.won)failures.push(entry);
    if(r.won||scores.has(r.exact))highlights.push({...entry,won:!!r.won,...scores.get(r.exact)});
  }
  return {m,...deck(db),failures,highlights};
}
// Fixed F numbers are used by legacy search programs and the original regression fixtures.
let fixed;
function seeds(){
  return fixed??=read(({db,m})=>db.prepare('SELECT id FROM plan WHERE num>0 ORDER BY num').all().map(({id})=>expand(get(db,id),m)));
}
function lineups(){
  return read(({db})=>db.prepare('SELECT id FROM plan WHERE num>=39 ORDER BY num').all().map(({id})=>{
    const {meta:{title,note},rule,data,total}=get(db,id);
    return {title,note,...(rule==='legacy'?{}:{rule}),...data,total};
  }));
}
function register(rows){
  return read(({db,m})=>transaction(db,()=>{
    const {T,validateNew}=require('../raid-search.cjs');
    const {decode}=require('../raid-review.cjs');
    const {simulate,replay}=require('./replay.cjs');
    let count=0;
    for(const {title,note,rule,total,...data} of rows){
      const key=exact(inputKey(data),data.turns);
      if(db.prepare('SELECT 1 FROM plan WHERE exact=?').get(key))continue;
      check(rule===m.rule,'不接受舊規則');
      const p=validateNew(decode(data)),v=simulate({T},p);
      check(v.total===total,'結算不符');
      replay({T},p,v.v);
      const target=p.rounds.length*2-1;
      insert(db,{id:'C'+key.slice(0,20),title,note,rule,total,data,target,needed:goal(m,target),
        tier:T.battle.carryTier(p),kill:v.v.kill,damage:v.v.turns.map(t=>t.roundDamage)});
      db.prepare('INSERT OR IGNORE INTO seen VALUES(?,NULL)').run(Buffer.from(key,'hex'));
      count++;
    }
    return count;
  }));
}
module.exports={readDeck,records,benchmark,snapshot,seeds,lineups,register};

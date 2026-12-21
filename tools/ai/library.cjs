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
    p.name=('T'+(kill||target)+' · '+(meta.title||'固定劇本')).slice(0,40);
    return {id,p,rule,target,total,needed,kill,title:meta.title||p.name,
      note:meta.note||'固定劇本重播',damage:meta.damage};
  }
  const {T}=require('../raid-search.cjs');
  const raw=require('../raid-review.cjs');
  const p=T.clean(c.data.primary===undefined?raw.decode(c.data):require('./refinement.cjs').water({...raw,T}).decode(c.data));
  const {id,target,total,needed,kill,rule,meta}=c;
  const {damage}=meta;
  const from=meta.seed||meta.parent;
  const title=meta.title||'本機搜尋 · '+id;
  const note=meta.note||('通過完整重播'+(from?'，起點 '+from:'')+'。');
  const tier=rule==='carry71'?T.battle.carryTier(p):T.battle.raidTier(p);
  const label=c.data.primary!==undefined?'單主力 24':rule==='carry71'||['weapon','gloves','both'].includes(tier)?T.battle.tierNames[tier]:p.units[0].ref+' 分';
  p.name=('T'+(kill||target)+' · '+label+' · '+title).slice(0,40);
  return {p,title,note,target,total,needed,kill,damage,...(c.data.primary!==undefined?{primary:c.data.primary}:{}),...(rule==='legacy'?{}:{rule}),
    ...(c.data.profile?{profile:c.data.profile}:{}),...(!c.num?{id}:{})};
}
// UI labels describe the actual difference, including changes inherited from another plan.
function forReader(db,c,lookup){
  const id=lookup(c.id);
  check(id,'排軸缺少流水號');
  const short=ref=>lookup(ref)||(/^F\d+$/.test(ref)?ref:'來源軸');
  const clean=s=>s?.replace(/(?:[MC][a-f0-9]{20}|X[a-f0-9]{8}-\d+)/gi,short);
  const meta={...c.meta,title:clean(c.meta.title),note:clean(c.meta.note)};
  const parents=meta.parents??[meta.parent??meta.seed].filter(Boolean);
  if(!c.num&&parents.length){
    const a=get(db,parents[0]), turns=[], types=new Set(), captions=[];
    const team=c.data.units.flatMap(([name],i)=>name!==a.data.units[i]?.[0]?[name]:[]);
    if(team.length)types.add('換人');
    for(const [j,[hero,pos,order,acts]] of c.data.turns.slice(0,c.kill?(c.kill+1)/2:c.data.turns.length).entries()){
      const [h,p,o,v]=a.data.turns[j], edits=[];
      if(hero!==h)edits.push('英雄');
      if(pos.some((x,i)=>x!==p[i]))edits.push('站位');
      if(order.some((x,i)=>x!==o[i]))edits.push('出手順序');
      if(acts.some((x,i)=>(x>>2)!==(v[i]>>2)))edits.push('技能');
      if(acts.some((x,i)=>(x&3)!==(v[i]&3)))edits.push('爆發');
      if(!edits.length)continue;
      turns.push(2*j+1);
      edits.forEach(x=>types.add(x));
      captions.push('T'+(2*j+1)+' 調整'+edits.join('、'));
    }
    const when=turns.length>3?'多輪':turns.map(t=>'T'+t).join('、');
    const what=types.size>3?'綜合調整':types.size?[...types].join('、')+'調整':'配裝調整';
    const teamLabel=c.rule==='fixed'?'固定隊伍':c.data.units.length===9?'雙 ET':'單 ET';
    const delta=c.total-a.total;
    meta.title=teamLabel+' · '+[when,what].filter(Boolean).join(' ');
    meta.note='以 '+short(a.id)+' 為基礎'+(parents[1]?'，搭配 '+short(parents[1]):'')+'。'+
      (team.length?'換入'+team.join('、')+'。':'')+(captions.length?captions.join('，')+'。':'')+
      (delta?'結算傷害'+(delta>0?'增加':'減少')+' '+Math.abs(delta).toLocaleString('zh-TW')+'。':'結算傷害不變。');
  }
  meta.title??='本期排軸';
  meta.note??='通過完整重播。';
  return {...c,id,meta};
}
function snapshot({db,m}){
  const failures=[], highlights=[];
  const rows=db.prepare('SELECT r.*,s.num AS serial FROM replay_results r JOIN replay_number s ON s.uid=r.id ORDER BY s.num').all();
  check(rows.length===db.prepare('SELECT count(*) n FROM replay_results').get().n,'流水號對照不完整');
  const numbers=new Map(rows.map(r=>[r.id,r.recordNum?'R'+r.recordNum:'F'+r.serial]));
  const byInput=new Map(rows.map(r=>[r.exact,numbers.get(r.id)]));
  // A challenge improvement has an X replay and a C leaderboard alias. Show it once.
  for(const r of db.prepare("SELECT id,exact FROM plan WHERE num=0").iterate())
    if(!numbers.has(r.id))numbers.set(r.id,byInput.get(r.exact));
  const board=require('./records.cjs').standings({db,m});
  const old=deck(db);
  const flags=new Map(db.prepare('SELECT uid,reason FROM replay_flag').all().map(f=>[f.uid,f.reason]));
  old.records.forEach((r,i)=>{
    const key='R'+(i+1);
    if(flags.has(key)){r.invalid=true;r.reason=flags.get(key)}
  });
  for(const r of rows){
    const c=forReader(db,get(db,r.id),ref=>numbers.get(ref)), entry={...expand(c,m),id:c.id};
    entry.invalid=!!r.invalid;
    if(r.invalid)entry.reason=r.reason;
    if(r.recordNum){
      highlights.push({...entry,won:!!r.won,previous:r.previous,over:r.total-m.event.boss.hp});
    }else{
      const turn=r.kill||r.target;
      entry.longer=!!board.current&&turn>board.current.turn;
      const best=board.byTurn.find(b=>b.turn===turn);
      entry.needed=best?best.total+1:m.event.boss.hp;
      failures.push(entry);
    }
  }
  // R16 stores panels only. F32 is the documented comparison, not the
  // original loadout. Keep it explicitly separate from the replay ledger.
  let reference;
  const comparison=m.id==='water-001'&&failures.find(c=>c.id==='F32'&&!c.invalid);
  if(comparison){
    const B=require('../raid-search.cjs').T.battle;
    reference=require('../../history/sheet.js').gear(B,B.snapshot(comparison.p,comparison.p.rounds[0]));
  }
  return {m,...old,board,failures,highlights,reference};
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
module.exports={readDeck,records,benchmark,snapshot,seeds,lineups,register,forReader};

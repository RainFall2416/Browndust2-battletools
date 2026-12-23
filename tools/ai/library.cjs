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
    const e=require('./inventory.cjs').fixed(m);
    const p=e.validateNew(e.decode(c.data));
    const {id,target,total,needed,kill,rule,meta}=c;
    p.name=('T'+(kill||target)+' · '+(meta.title||'固定劇本')).slice(0,40);
    return {id,p,rule,target,total,needed,kill,title:meta.title||p.name,
      note:meta.note||'固定劇本重播',damage:meta.damage};
  }
  const {T}=require('../raid-search.cjs');
  const raw=require('../raid-review.cjs');
  const p=T.clean(c.data.primary===undefined?raw.decode(c.data):require('./inventory.cjs').water({...raw,T},m).decode(c.data));
  const {id,target,total,needed,kill,rule,meta}=c;
  const {damage}=meta;
  const from=meta.seed||meta.parent;
  const title=meta.title||'本機搜尋 · '+id;
  const note=meta.note||('通過完整重播'+(from?'，起點 '+from:'')+'。');
  const tier=rule==='carry71'?T.battle.carryTier(p):T.battle.raidTier(p);
  const custom=Array.isArray(c.data.primary);
  const main24=!custom&&c.data.primary!==undefined&&(m.refinement==='single24'||require('./refinement.cjs').isMain(c.data));
  const label=custom?'按件分配':main24?'主輸出三件 24':c.data.primary!==undefined?'單毒蛇 24':rule==='carry71'||['weapon','gloves','both'].includes(tier)?T.battle.tierNames[tier]:p.units[0].ref+' 分';
  p.name=('T'+(kill||target)+' · '+label+' · '+title).slice(0,40);
  return {p,title,note,target,total,needed,kill,damage,...(c.data.primary!==undefined?{primary:c.data.primary}:{}),...(rule==='legacy'?{}:{rule}),
    ...(custom?{gear:'custom'}:main24?{gear:'main24'}:{}),...(c.data.profile?{profile:c.data.profile}:{}),...(!c.num?{id}:{})};
}
// UI labels describe the actual difference, including changes inherited from another plan.
function forReader(db,c,lookup,resolve=ref=>get(db,ref)){
  const id=lookup(c.id);
  check(id,'排軸缺少流水號');
  const short=ref=>lookup(ref)||(/^F\d+$/.test(ref)?ref:'來源軸');
  const clean=s=>s?.replace(/(?:[MC][a-f0-9]{20}|X[a-f0-9]{8}-\d+)/gi,short);
  const meta={...c.meta,title:clean(c.meta.title),note:clean(c.meta.note)};
  const parents=meta.parents??[meta.parent??meta.seed].filter(Boolean);
  if(!c.num&&parents.length){
    const a=resolve(parents[0]), turns=[], types=new Set(), captions=[];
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
// Copy only replay inputs and metadata in a short WAL read transaction.
// Release its snapshot before decoding thousands of plans or rendering HTML.
function capture({db,m}){
  db.exec('BEGIN');
  try{
    const rows=db.prepare('SELECT r.*,s.num AS serial FROM replay_results r LEFT JOIN replay_number s ON s.uid=r.id ORDER BY s.num').all();
    check(rows.every(r=>r.serial!=null),'流水號對照不完整');
    const plans=db.prepare('SELECT * FROM plan').all();
    const trials=db.prepare('SELECT record FROM trials_t13').all();
    const board=require('./records.cjs').standings({db,m});
    const theory=[],sources=new Map();
    const thresholds=new Map(board.byTurn.filter(r=>r.group).map(r=>[r.group,
      require('./competition.cjs').threshold(db,{...r,pool:r.group},m.event.boss.hp)]));
    if(require('./competition.cjs').exists(db,'ranked')){
      const jobs=new Map();
      for(const item of db.prepare('SELECT uid,series,reason,parts,size,cursor done FROM theory_source LEFT JOIN theory_job USING(series) ORDER BY uid').iterate()){
        const {uid,series,reason,size,done}=item;
        if(series&&!jobs.has(series)){
          jobs.set(series,theory.length);
          const cells=db.prepare('SELECT kill,total,reason FROM theory_cell WHERE series=? ORDER BY mask').all(series);
          theory.push([JSON.parse(item.parts),cells.map(c=>[c.kill,c.total,c.reason])]);
        }
        sources.set(uid,{index:jobs.get(series),reason,done,size});
      }
      const pools=new Map(db.prepare('SELECT uid,pool,preview FROM ranked').all().map(r=>[r.uid,r]));
      for(const row of rows){
        const r=pools.get(row.id);
        row.pool=r?.pool;
        row.threshold=thresholds.get(r?.pool);
        row.preview=!!r?.preview;
        row.theory=sources.get(row.id);
      }
    }
    const old=deck(db);
    const flags=db.prepare('SELECT uid,reason FROM replay_flag').all();
    db.exec('COMMIT');
    return {rows,plans,trials,board,old,flags,theory};
  }catch(e){db.exec('ROLLBACK');throw e}
}
function snapshot({db,m},{stream=false}={}){
  const {rows,plans,trials,board,old,theory,flags:rawFlags}=capture({db,m});
  const highlights=[],inputs=new Map();
  const numbers=new Map(rows.map(r=>[r.id,r.recordNum?'R'+r.recordNum:'F'+r.serial]));
  const aliases=new Map(rows.map(r=>['F'+r.serial,r.id]));
  const byInput=new Map(rows.map(r=>[r.exact,numbers.get(r.id)]));
  for(const r of rows)if(r.recordNum)aliases.set('R'+r.recordNum,r.id);
  for(const r of plans){
    inputs.set(r.id,r);
    if(!numbers.has(r.id))numbers.set(r.id,byInput.get(r.exact));
  }
  for(const {record} of trials){
    const c=JSON.parse(record);
    inputs.set(c.id,{...c,meta:{damage:c.damage,seed:c.seed}});
  }
  function resolve(ref){
    const r=inputs.get(ref)??inputs.get(aliases.get(ref));
    check(r,'快照找不到排軸 '+ref);
    return typeof r.data==='string'?{...r,meta:JSON.parse(r.meta),data:JSON.parse(r.data)}:r;
  }
  const flags=new Map(rawFlags.map(f=>[f.uid,f.reason]));
  old.records.forEach((r,i)=>{
    const key='R'+(i+1);
    if(flags.has(key)){r.invalid=true;r.reason=flags.get(key)}
  });
  function expandRow(r){
    const c=forReader(db,resolve(r.id),ref=>numbers.get(ref),resolve), entry={...expand(c,m),id:c.id};
    if(c.rule==='carry71'&&c.tier==='both'&&require('./gear.cjs').isAll(c.data))entry.gear='all24';
    entry.invalid=!!r.invalid;
    entry.theory=r.theory;
    entry.group=r.pool;
    if(r.preview){
      entry.preview=true;
      entry.note=(r.recordNum?'預演 F'+r.serial+' 已轉 R1 · ':r.kill?'預演・已擊殺 · ':'預演・未擊殺 · ')+entry.note;
    }
    if(r.invalid)entry.reason=r.reason;
    return entry;
  }
  for(const r of rows)if(r.recordNum){
    highlights.push({...expandRow(r),won:!!r.won&&!!r.kill,previous:r.previous,over:r.total-m.event.boss.hp});
  }
  // The offline failure log grows continuously. Expand it one row at a time
  // using only the in-memory snapshot, with no read transaction left open.
  function* failures(){
    for(const r of rows)if(!r.recordNum){
      const entry=expandRow(r);
      const turn=r.kill||r.target;
      entry.longer=!!board.current&&turn>board.current.turn;
      const best=board.byTurn.find(b=>b.turn===turn&&b.group===r.pool);
      entry.needed=best?r.threshold:m.event.boss.hp;
      yield entry;
    }
  }
  // R16 stores panels only. F32 is the documented comparison, not the
  // original loadout. Keep it explicitly separate from the replay ledger.
  let reference;
  const source=m.id==='water-001'&&rows.find(r=>r.serial===32&&!r.recordNum&&!r.invalid);
  if(source){
    const comparison=expandRow(source);
    const B=require('../raid-search.cjs').T.battle;
    reference=require('../../history/sheet.js').gear(B,B.snapshot(comparison.p,comparison.p.rounds[0]));
  }
  return {m,...old,theory,board,failures:stream?failures():[...failures()],highlights,reference};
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

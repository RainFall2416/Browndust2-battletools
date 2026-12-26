'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {root,check,json,transaction}=require('./catalog.cjs');
const {open,engine,get,deck}=require('./store.cjs');
const {verifyPlan}=require('./replay.cjs');
const {standings}=require('./records.cjs');
function number(db,c){
  const row=db.prepare('SELECT s.num,r.recordNum FROM replay_results r JOIN replay_number s ON s.uid=r.id WHERE r.exact=? ORDER BY r.id=? DESC LIMIT 1').get(c.exact,c.id);
  check(row,'沒有對應的流水號');
  return row.recordNum?'R'+row.recordNum:'F'+row.num;
}
function summary({db,m},won){
  const filter=won?'r.won=1 AND r.kill>0':'r.recordNum IS NULL';
  const count=db.prepare('SELECT count(*) n FROM replay_results r WHERE '+filter).get().n;
  const latest=db.prepare(`SELECT CASE WHEN r.recordNum IS NULL THEN 'F'||s.num ELSE 'R'||r.recordNum END id,
    r.target,r.total,r.kill,r.invalid FROM replay_results r JOIN replay_number s ON s.uid=r.id
    WHERE ${filter} ORDER BY s.num DESC LIMIT 3`).all();
  if(!won)return {season:m.id,category:'failures',count,latest};
  const {records}=deck(db);
  const invalid=db.prepare("SELECT coalesce('R'||t.num,CASE WHEN s.num IS NOT NULL THEN 'F'||s.num ELSE f.uid END) id,f.reason FROM replay_flag f LEFT JOIN trophy t USING(uid) LEFT JOIN replay_number s USING(uid)").all();
  const wins=records.flatMap((r,i)=>r.kill&&!(m.id==='water-001'&&i===2)&&!invalid.some(f=>f.id==='R'+(i+1))?[{id:'R'+(i+1),total:r.total,kill:r.kill}]:[]);
  return {season:m.id,category:'success',count:count+wins.length,representatives:records.length,
    historicalWins:wins.length,newWins:count,...standings({db,m}),invalid,latest:[...latest,...wins.reverse()].slice(0,3)};
}
function mark(ctx,id,reason,invalid){
  const {db,frozen}=ctx;
  check(!frozen,'封存庫唯讀');
  check(/^[FR][1-9]\d*$/.test(id),'請提供 F 或 R 號');
  check(!reason||reason.length<=200,'原因最多 200 字');
  return transaction(db,()=>{
    let uid=id,display=id;
    if(id[0]!=='R'||!db.prepare('SELECT 1 FROM representative WHERE num=?').get(+id.slice(1))){
      const c=get(db,id);
      display=number(db,c);
      uid=db.prepare('SELECT id FROM replay_results WHERE exact=? ORDER BY id=? DESC LIMIT 1').get(c.exact,c.id).id;
    }
    if(invalid)db.prepare('INSERT OR REPLACE INTO replay_flag VALUES(?,?,unixepoch())').run(uid,reason||'人工標記');
    else db.prepare('DELETE FROM replay_flag WHERE uid=?').run(uid);
    return {id:display,invalid,...standings(ctx)};
  });
}
function verify(ctx,id){
  const {m,db}=ctx, e=engine(ctx);
  let representatives=0,plans=0;
  const {tables,records}=require('../../history/data.js')(deck(db));
  const H=require('../../history/core.js')(require('../history.cjs').enginesForNode(),tables);
  for(const [i,r] of records.entries()){
    if(id&&id!=='R'+(i+1))continue;
    const z=H.recalc(r.engine,r.o,r.rows);
    check(H.match(z,r.rows)&&z.total===r.total&&z.kill===r.kill&&z.over===r.over,'代表方案重播失敗 R'+(i+1));
    representatives++;
  }
  const rows=id?(representatives?[]:[{id}]):db.prepare('SELECT id FROM replay_results').all();
  for(const row of rows){
    try{verifyPlan(e,get(db,row.id),m);plans++}
    catch(err){throw Error(row.id+' '+err.message)}
  }
  if(id)check(plans+representatives===1,'找不到 '+id);
  return {season:m.id,representatives,plans,ok:true};
}
function main([command,...args]){
  check(['verify','export','audit','success','failures','number','invalidate','restore'].includes(command),'history.cjs verify|export|audit|success|failures|number [--season ID] [--id F680]');
  const flags={};
  for(let i=0;i<args.length;i+=2){
    check(['--season','--id','--reason'].includes(args[i])&&args[i+1],'參數錯誤');
    flags[args[i]]=args[i+1];
  }
  const ctx=open(flags['--season'],true);
  try {
    if(command==='failures'||command==='success')return summary(ctx,command==='success');
    const id=flags['--id'];
    if(command==='invalidate'||command==='restore'){
      const result=mark(ctx,id,flags['--reason'],command==='invalidate');
      if(ctx.dir===require('./catalog.cjs').active)require('../history.cjs').pages(false);
      return result;
    }
    if(command==='audit')return require('./challenge.cjs').audit(ctx,id);
    if(command==='verify')return verify(ctx,id);
    check(id,'請提供 --id');
    const c=get(ctx.db,id);
    if(command==='number')return {season:ctx.m.id,id:number(ctx.db,c)};
    const e=engine(ctx);
    const {saved}=verifyPlan(e,c,ctx.m);
    const dest=path.join(root,'private/exports',ctx.m.id);
    fs.mkdirSync(dest,{recursive:true});
    const display=require('./library.cjs').forReader(ctx.db,c,ref=>{
      if(ref===c.id)return number(ctx.db,c);
      if(/^[FR]\d+$/.test(ref))return ref;
      const row=ctx.db.prepare('SELECT num FROM replay_number WHERE uid=?').get(ref);
      if(row)return number(ctx.db,get(ctx.db,ref));
      const alias=ctx.db.prepare('SELECT id,exact FROM plan WHERE id=?').get(ref);
      return alias&&number(ctx.db,alias);
    });
    saved.name=(display.id+' · T'+c.target+' · '+display.meta.title).slice(0,40);
    const file=path.join(dest,display.id+'.json');
    fs.writeFileSync(file,json(saved),{flag:'wx'});
    return {file};
  }finally{ctx.db.close()}
}
module.exports={main,number,verify};

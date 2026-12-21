'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {root,check,json}=require('./catalog.cjs');
const {open,engine,get,deck}=require('./store.cjs');
const {verifyPlan}=require('./replay.cjs');
function summary({db,m},won){
  const count=db.prepare('SELECT count(*) n FROM replay_results WHERE won=?').get(+won).n;
  const latest=db.prepare('SELECT id,target,total,kill FROM replay_results WHERE won=? ORDER BY num=0 DESC,num DESC,id LIMIT 3').all(+won);
  if(!won)return {season:m.id,category:'failures',count,latest};
  const {records}=deck(db);
  // R3 is the retired cooldown counterexample. R14/R15 are nonlethal control cases.
  const wins=records.flatMap((r,i)=>r.kill&&!(m.id==='water-001'&&i===2)?[{id:'R'+(i+1),total:r.total,kill:r.kill}]:[]);
  return {season:m.id,category:'success',count:count+wins.length,representatives:records.length,
    historicalWins:wins.length,newWins:count,latest:[...latest,...wins.reverse()].slice(0,3)};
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
  const rows=id?(id.startsWith('R')?[]:[{id}]):db.prepare('SELECT id FROM replay_results').all();
  for(const row of rows){
    try{verifyPlan(e,get(db,row.id),m);plans++}
    catch(err){throw Error(row.id+' '+err.message)}
  }
  if(id)check(plans+representatives===1,'找不到 '+id);
  return {season:m.id,representatives,plans,ok:true};
}
function main([command,...args]){
  check(['verify','export','audit','success','failures'].includes(command),'history.cjs verify|export|audit|success|failures [--season ID] [--id F680]');
  const flags={};
  for(let i=0;i<args.length;i+=2){
    check(['--season','--id'].includes(args[i])&&args[i+1],'參數錯誤');
    flags[args[i]]=args[i+1];
  }
  const ctx=open(flags['--season'],true);
  try {
    if(command==='failures'||command==='success')return summary(ctx,command==='success');
    const id=flags['--id'];
    if(command==='audit')return require('./challenge.cjs').audit(ctx,id);
    if(command==='verify')return verify(ctx,id);
    const c=get(ctx.db,id), e=engine(ctx);
    const {saved}=verifyPlan(e,c,ctx.m);
    const dest=path.join(root,'private/exports',ctx.m.id);
    fs.mkdirSync(dest,{recursive:true});
    const file=path.join(dest,c.id+'.json');
    fs.writeFileSync(file,json(saved),{flag:'wx'});
    return {file};
  }finally{ctx.db.close()}
}
module.exports={main};

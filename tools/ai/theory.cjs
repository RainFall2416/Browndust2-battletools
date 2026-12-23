'use strict';
const {check,json,hash,transaction}=require('./catalog.cjs');
const {get,engine}=require('./store.cjs');
const {verifyPlan}=require('./replay.cjs');
const inv=require('./inventory.cjs');
const {group,grades}=require('./competition.cjs');

function describe(ctx,c){
  const e=engine(ctx),B=e.T.battle;
  const {p}=verifyPlan(e,c,ctx.m);
  const base=inv.basePlan(e,c.data),v=e.T.simulate(base);
  check(inv.valid(e,base,v),'全 23 基準失效，待核對');
  const roles=inv.attribution(base,v);
  check(roles.length,'無可歸屬直接傷害，待核對');
  const parts=[];
  for(const {slot} of [...roles].sort((a,b)=>a.slot-b.slot)){
    for(const part of inv.parts){
      const index=p.units[slot].equipment.findIndex(a=>{
        const w=B.items.get(a.id);
        return !w.fixedRef&&w.part===part&&(part!=='Jewelry'||w.name==='毒蛇之手');
      });
      if(index<0)continue;
      const a=p.units[slot].equipment[index];
      parts.push([slot,part,index]);
      a.ref=a.override=23;
    }
  }
  const series=hash([ctx.scope,'direct-1pct-v1',e.encode(p),parts]);
  return {series,roles,parts,p,size:2**parts.length};
}
function evaluate(ctx,s,family,mask){
  const e=engine(ctx),q=structuredClone(s.p);
  for(const [k,[slot,,index]] of s.parts.entries()){
    const a=q.units[slot].equipment[index];
    a.ref=a.override=23+((mask>>k)&1);
  }
  const g=grades(ctx.m,e.encode(q)),pool=group(family,g);
  let kill=null,total=null,reason=null,checksum=null;
  try{
    const p=e.validateNew(e.T.clean(q)),v=e.T.simulate(p);
    const last=v.turns.at(-1);
    if(!inv.valid(e,p,v)){
      reason=v.turns.some(t=>t.spent>t.start)?'SP 不足':
        v.turns.some(t=>t.rows.some(r=>!r.hp||r.hpAfterHit===0))?'死亡':
        v.turns.length<p.rounds.length&&!v.kill?'缺後續動作':'動作失效';
    }else{
      kill=v.kill;
      total=v.total-last.secondTick;
      checksum=hash(v.turns.map(t=>[t.start,t.spent,t.end,t.roundDamage,t.rows.map(r=>r.hp)])).slice(0,24);
    }
  }catch(err){reason=err.message.slice(0,120)}
  return [s.series,mask,pool,g,kill,total,reason,checksum];
}
// Replay outside the writer lock. The compare-and-swap on cursor makes two
// consumers of the same chunk harmless, including retries after a crash.
function drain(ctx,limit=64,only){
  const {db}=ctx;
  check(!ctx.frozen&&Number.isSafeInteger(limit)&&limit>0&&limit<=65536,'limit 1～65536，封存庫唯讀');
  let computed=0,review=0;
  const head=db.prepare(`SELECT u.*,s.series FROM unfinished u JOIN theory_source s USING(uid)
    WHERE (? IS NULL OR u.uid=?) ORDER BY u.serial LIMIT 1`);
  const put=db.prepare('INSERT INTO theory_cell VALUES(?,?,?,?,?,?,?,?)');
  while(computed+review<limit){
    const r=head.get(only??null,only??null);
    if(!r)break;
    let s;
    try{s=describe(ctx,get(db,r.uid))}
    catch(err){
      db.prepare('UPDATE theory_source SET reason=? WHERE uid=?').run(err.message.slice(0,120),r.uid);
      review++;continue;
    }
    if(!r.series)transaction(db,()=>{
      db.prepare('INSERT OR IGNORE INTO theory_job VALUES(?,?,?,?,0)').run(s.series,json(s.roles),json(s.parts),s.size);
      db.prepare('UPDATE theory_source SET series=? WHERE uid=?').run(s.series,r.uid);
    });
    check(!r.series||r.series===s.series,'理論系列與模型不符');
    const {cursor}=db.prepare('SELECT cursor FROM theory_job WHERE series=?').get(s.series);
    const end=Math.min(cursor+32,cursor+limit-computed-review,s.size),rows=[];
    for(let i=cursor;i<end;i++)rows.push(evaluate(ctx,s,r.family,i));
    if(!rows.length)continue;
    transaction(db,()=>{
      if(!db.prepare('UPDATE theory_job SET cursor=? WHERE series=? AND cursor=?').run(end,s.series,cursor).changes)return;
      for(const row of rows)put.run(...row);
      computed+=rows.length;
    });
  }
  transaction(db,()=>{
    for(const {uid} of db.prepare('SELECT uid FROM waiting JOIN ranked USING(uid) ORDER BY serial').all()){
      db.prepare('DELETE FROM waiting WHERE uid=?').run(uid);
      db.prepare('INSERT INTO decision VALUES(?)').run(uid);
    }
  });
  return {computed,review,pending:db.prepare('SELECT count(*) n FROM unfinished').get().n};
}
function report(ctx,{id,mask,limit,gear}){
  const {db,m}=ctx;
  if(id===m.benchmark.ref&&!db.prepare('SELECT 1 FROM trophy WHERE num=?').get(+id.slice(1)))
    return {id,reason:'缺原裝，無法推算'};
  const c=get(db,id);
  const r=db.prepare('SELECT * FROM usable_rank WHERE uid=?').get(c.id);
  check(r,'失效或舊版資料無法推算');
  if(limit!==undefined){
    check(!ctx.frozen,'封存庫唯讀');
    db.prepare(`INSERT OR IGNORE INTO theory_source(uid) SELECT uid FROM ranked WHERE uid=?
      AND (uid IN (SELECT uid FROM trophy) OR uid IN (SELECT uid FROM best_failure))`).run(c.id);
    drain(ctx,limit,c.id);
  }
  const s=db.prepare('SELECT * FROM theory_source LEFT JOIN theory_job USING(series) WHERE uid=?').get(c.id);
  const info={id,group:r.pool,grades:JSON.parse(r.grades),rule:'direct-1pct-v1',done:s?.cursor??0,size:s?.size,
    roles:JSON.parse(s?.roles??'[]'),parts:JSON.parse(s?.parts??'[]'),reason:s?s.reason:'未排程'};
  if(mask!==undefined){
    check(mask<s?.size,'mask 超出範圍');
    const cell=db.prepare('SELECT grades,kill,total,reason,checksum FROM theory_cell WHERE series=? AND mask=?').get(s.series,mask);
    if(cell){
      const g=JSON.parse(cell.grades);
      const limits=gear?inv.limits(gear):JSON.parse(r.grades).slice(1).map(a=>a===24?c.data.units.length:a.length);
      info.cell={...cell,mask,grades:g,overBudget:g.slice(1).some((a,j)=>(a===24?c.data.units.length:a.length)>limits[j]),
        gap:cell.total===null?null:m.event.boss.hp-cell.total};
    }else info.pending=true;
  }
  const ref=db.prepare(`SELECT 'F'||serial id,kill,total FROM reference WHERE pool=? AND uid<>?
    ORDER BY coalesce(nullif(kill,0),99),total DESC,serial LIMIT 1`).get(r.pool,c.id);
  const missing=db.prepare('SELECT count(*) n FROM unfinished WHERE family=? AND uid<>?').get(r.family,c.id).n;
  return {...info,reference:ref,missing};
}
module.exports={describe,evaluate,drain,report};

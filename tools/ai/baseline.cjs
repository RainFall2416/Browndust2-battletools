'use strict';
const water=require('./water-season.cjs');
const {engine,seed,exact,inputKey}=require('./store.cjs');
const {allocate}=require('./refinement.cjs');
const {replay}=require('./replay.cjs');

// The original water season shipped without single-ring seeds. Bootstrap a
// separate pool once per search condition, leaving every old replay intact.
function prepare(ctx,{target,et=2,crit=1,tier='primary'}={}){
  const {db,m}=ctx;
  if(m.engine!=='water-v1'||(m.refinement&&tier!=='main24')||ctx.frozen)return 0;
  target??=require('./objective.cjs').automatic(ctx).target;
  const filter='rule=? AND target=? AND et=? AND crit=? AND exact NOT IN (SELECT exact FROM excluded_input)';
  const args=[m.rule,target,et,crit];
  if(db.prepare(`SELECT 1 FROM plan WHERE tier=? AND ${filter} LIMIT 1`).get(tier,...args))return 0;
  const source=target===water.long?'weapon':'both';
  const sources=db.prepare(`SELECT id FROM (
    SELECT id,row_number() OVER (PARTITION BY json_extract(data,'$.units[3][0]','$.units[4][0]','$.units[6][0]','$.units[7][0]')
      ORDER BY CASE WHEN kill>0 THEN kill ELSE 99 END,total DESC,rowid) n
    FROM plan WHERE tier IN (?,?) AND ${filter}) WHERE n=1`).all(source,tier==='main24'?'primary':source,...args);
  const e=engine(ctx),excluded=db.prepare('SELECT 1 FROM excluded_input WHERE exact=?');
  let added=0;
  for(const {id} of sources){
    const c=seed(db,id),r=allocate(e,c.data,tier);
    if(!r)continue;
    const data=e.encode(r.p);
    if(excluded.get(exact(inputKey(data),data.turns)))continue;
    replay(e,r.p,r.v);
    const saved=require('./tactics.cjs').save({...ctx,e,c:{...c,tier}},{...r,data,kill:r.v.kill},[id]);
    if(saved.added)added++;
  }
  return added;
}
module.exports={prepare};

'use strict';
const {check,json,transaction}=require('./catalog.cjs');
const fields=['weapon24','ring24','gloves24'];
const parts=['Weapon','Jewelry','Gloves'];
const empty='auto-0-0-0';
const automatic=mode=>/^auto-[0-7]-[0-7]-[0-7]$/.test(mode);
const limits=mode=>mode.split('-').slice(1).map(Number);
function options(o){
  if(!fields.some(k=>o[k]!==undefined)&&o.gear!=='auto')return;
  check(!o.gear||o.gear==='auto','件數不可與指定配裝模式混用');
  check(!o.tier,'件數不可與 tier 混用');
  const counts=fields.map(k=>o[k]??0);
  check(counts.every(n=>Number.isInteger(n)&&n>=0&&n<=7),'24 分件數請填 0～7');
  o.gear='auto-'+counts.join('-');
}

// Preserve historical fingerprints for identical physical loadouts. For
// layouts the old codec cannot express, primary is a sorted list of ring
// slots. Both inputKey and the same-turn SQL grade lock include that field.
function layout(rings,profile){
  if(json(rings)==='[6,7]')return undefined;
  if(rings.length===1&&[6,7].includes(rings[0])&&(!profile||
    ['weapon','gloves'].every(k=>json(profile[k])===json(rings))))return rings[0];
  return rings;
}
function slots(B,p){
  return parts.map(part=>p.units.flatMap((u,i)=>u.equipment.some(a=>{
    const w=B.items.get(a.id);
    return w.part===part&&!w.fixedRef&&a.ref===24;
  })?[i]:[]));
}
function water(raw,m){
  const old=require('./refinement.cjs').water(raw,m.refinement);
  if(m.id!=='water-001')return old;
  const B=raw.T.battle;
  function encode(p){
    if(p.units[0].ref!==23)return old.encode(p);
    const d=raw.encode(p),rings=slots(B,p)[1];
    const primary=layout(rings,d.profile);
    return primary===undefined?d:{...d,primary};
  }
  function decode(d){
    if(!Array.isArray(d.primary))return old.decode(d);
    const p=raw.decode({...d,ref:23});
    for(const [i,u] of p.units.entries())for(const a of u.equipment){
      const w=B.items.get(a.id);
      if(w.part==='Jewelry'&&!w.fixedRef)a.ref=a.override=d.primary.includes(i)?24:23;
    }
    check(json(slots(B,p)[1])===json(d.primary),'毒蛇分配與實際裝備不符');
    return raw.T.clean(p);
  }
  function validateNew(p){
    const d=encode(p);
    if(!Array.isArray(d.primary))return old.validateNew(p);
    for(const u of p.units){
      let raised=0;
      for(const a of u.equipment){
        const w=B.items.get(a.id);
        if(w.fixedRef){check(a.ref===w.fixedRef,'魔獸裝分數不符');continue}
        if(a.ref===23)continue;
        check(a.ref===24&&parts.includes(w.part)&&(w.part!=='Jewelry'||w.name==='毒蛇之手'),'一般裝備僅武器、毒蛇、手部可升至 24');
        raised++;
      }
      check(p.rounds.length!==8||raised<=2,'T15 每人最多兩件 24');
    }
    raw.validateNew(raw.equip(structuredClone(p),23,{}));
    return p;
  }
  return {...old,encode,decode,validateNew};
}

// Measure direct output on an equal-grade replay, including delayed joins.
// Ignore summons and incidental hits below 1% of equipable actors' damage.
function attackers(p,v){
  const damage=p.units.map(()=>0);
  for(const t of v.turns)for(const r of t.rows)if(p.units[r.i]?.equipment.length)damage[r.i]+=r.damage;
  const sum=damage.reduce((a,b)=>a+b,0);
  return damage.flatMap((x,i)=>x>0&&100*x>=sum?[i]:[]).sort((a,b)=>damage[b]-damage[a]);
}
function allocate(e,data,mode){
  const B=e.T.battle,{complete}=require('./replay.cjs');
  const p=e.decode({...data,primary:[],profile:undefined,ref:23});
  const baseline=e.T.simulate(p),roles=attackers(p,baseline);
  const limitsByPart=limits(mode);
  const candidates=parts.map((part,j)=>roles.filter(i=>p.units[i].equipment.some(a=>{
    const w=B.items.get(a.id);
    return w.part===part&&!w.fixedRef&&(j!==1||w.name==='毒蛇之手');
  })));
  // Compare full-team outcomes. Keep the best few partial combinations
  // only for unusually large rosters. This is outside the proposal loop.
  let beam=[{v:baseline,p,total:baseline.total-(baseline.turns.at(-1)?.secondTick??0)}];
  const rank=(a,b)=>(a.v.kill||99)-(b.v.kill||99)||b.total-a.total;
  for(const [j,ids] of candidates.entries()){
    const n=Math.min(limitsByPart[j],ids.length);
    if(!n)continue;
    const next=[];
    for(const prior of beam){
      for(let mask=1;mask<(1<<ids.length);mask++){
        const pick=ids.filter((_,k)=>mask&(1<<k));
        if(pick.length!==n)continue;
        const q=structuredClone(prior.p);
        for(const i of pick){
          const a=q.units[i].equipment.find(a=>B.items.get(a.id).part===parts[j]);
          a.ref=a.override=24;
        }
        const plan=e.T.clean(q),v=e.T.simulate(plan);
        if(!v.native16||!complete(v,plan.rounds.length))continue;
        next.push({p:plan,v,total:v.total-v.turns.at(-1).secondTick});
      }
    }
    if(next.length)beam=next.sort(rank).slice(0,16);
  }
  const best=beam[0];
  if(!best.v.native16||!complete(best.v,p.rounds.length))return;
  e.validateNew(best.p);
  return {...best,data:e.encode(best.p),kill:best.v.kill,roles};
}
function inspect(e,p,mode){
  const applied=slots(e.T.battle,p),counts=limits(mode);
  check(applied.every((a,j)=>a.length<=counts[j]),'實際使用件數超過指定數量');
  const indices=attackers(p,e.T.simulate(p));
  const used=applied.map(a=>a.length);
  const actors=[...new Set([...indices,...applied.flat()])].map(i=>[p.units[i].name,
    applied.map(a=>a.includes(i)?24:23).join('/')]);
  return {limits:counts,used,outputs:indices.length,actors};
}
function tier(e,r){
  const d=r.data;
  return Array.isArray(d.primary)?'custom':d.primary===undefined?e.T.battle.carryTier(r.p??e.decode(d)):d.profile?'main24':'primary';
}

// The same physical replay can serve several inventories. Store membership
// separately, never copy or reclassify an existing replay to admit it.
function remember(db,mode,id){
  if(automatic(mode))db.prepare('INSERT OR IGNORE INTO inventory_plan VALUES(?,?)').run(mode,id);
}
function available(db){
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE name='inventory_plan'").get();
}
function prepare(ctx,{target,et,crit=1},mode){
  const {db,m}=ctx;
  const {seed,engine,exact,inputKey}=require('./store.cjs');
  const {replay}=require('./replay.cjs');
  const {save}=require('./tactics.cjs');
  db.exec('CREATE TABLE IF NOT EXISTS inventory_plan(mode TEXT,uid TEXT,PRIMARY KEY(mode,uid)) WITHOUT ROWID');
  const valid='rule=? AND target=? AND et=? AND crit=? AND exact NOT IN (SELECT exact FROM excluded_input)';
  const params=[m.rule,target,et,crit];
  if(db.prepare(`SELECT 1 FROM inventory_plan i JOIN plan p ON p.id=i.uid WHERE i.mode=? AND ${valid} LIMIT 1`).get(mode,...params))return 0;
  const sources=db.prepare(`SELECT id FROM (
    SELECT id,row_number() OVER (PARTITION BY json_extract(data,'$.units[3][0]','$.units[4][0]','$.units[6][0]','$.units[7][0]')
      ORDER BY CASE WHEN kill>0 THEN kill ELSE 99 END,total DESC,rowid) n
    FROM plan WHERE ${valid}) WHERE n=1`).all(...params);
  const e=engine(ctx),excluded=db.prepare('SELECT 1 FROM excluded_input WHERE exact=?');
  const ids=[];
  let added=0;
  for(const {id} of sources){
    const c=seed(db,id),r=allocate(e,c.data,mode);
    if(!r)continue;
    const key=exact(inputKey(r.data),r.data.turns);
    if(excluded.get(key))continue;
    replay(e,r.p,r.v);
    const existing=db.prepare('SELECT id FROM plan WHERE exact=? LIMIT 1').get(key);
    if(existing){ids.push(existing.id);continue}
    const result=save({...ctx,e,c:{...c,tier:tier(e,r)}},r,[id]);
    ids.push(seed(db,result.id).id);
    if(result.added)added++;
  }
  transaction(db,()=>{for(const id of ids)remember(db,mode,id)});
  return added;
}
module.exports={fields,options,automatic,empty,limits,water,attackers,allocate,inspect,tier,prepare,remember,available};

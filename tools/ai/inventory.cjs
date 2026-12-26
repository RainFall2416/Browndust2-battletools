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

  const B=raw.T.battle;
  function encode(p){
    if(p.units[0].ref!==23)return old.encode(p);
    const d=raw.encode(p),rings=slots(B,p)[1];
    const primary=m.refinement&&rings.length!==1?rings:layout(rings,d.profile);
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

function levels(B,units){
  for(const u of units)for(const a of u.equipment){
    const w=B.items.get(a.id);
    if(w.fixedRef)check(a.ref===w.fixedRef&&!u.skills.some(s=>s.power>0),'魔獸裝僅供純輔助');
    else check(a.ref===23||a.ref===24&&parts.includes(w.part)&&
      (w.part!=='Jewelry'||w.name==='毒蛇之手'),'一般裝備只有武器、毒蛇、手部可用 24');
  }
}
// An omitted profile means the exact pinned template, including for old saves.
// Encode overrides through the same three slot lists as the water adapter.
function fixed(m){
  const {adapter}=require('./fixed.cjs'),old=adapter(m),B=old.T.battle;
  const original=slots(B,m.event.template);
  function encode(p){
    const d=old.encode(p),s=slots(B,p);
    return json(s)===json(original)?d:{...d,ref:23,primary:s[1],profile:{weapon:s[0],gloves:s[2]}};
  }
  function decode(d){
    const p=structuredClone(old.decode(d));
    if(d.primary===undefined){
      check(!d.profile&&d.ref===undefined,'缺少固定劇本分配');
      if(!d.units.some(row=>row.length>1))return p;
      d={...d,ref:23,primary:original[1],profile:{weapon:original[0],gloves:original[2]}};
    }
    const s=[d.profile?.weapon??[],d.primary,d.profile?.gloves??[]];
    check(d.ref===23&&s.every(Array.isArray),'固定劇本配裝格式錯誤');
    for(const [i,u] of p.units.entries())for(const a of u.equipment){
      const w=B.items.get(a.id);
      if(!w.fixedRef)a.ref=a.override=s[parts.indexOf(w.part)]?.includes(i)?24:23;
    }
    levels(B,p.units);
    check(json(s)===json(slots(B,p)),'配裝與可用部位不符');
    return old.T.clean(p);
  }
  return {...old,encode,decode,prepare:p=>adapter({...m,event:{...m.event,template:p}}).prepare(p)};
}
function basePlan(e,d){return e.decode({...d,primary:[],profile:undefined,ref:23})}
function valid(e,p,v){
  return (e.fixed||v.native16)&&require('./replay.cjs').complete(v,p.rounds.length);
}

// Measure direct output on an equal-grade replay, including delayed joins.
// Ignore summons and incidental hits below 1% of equipable actors' damage.
function attribution(p,v){
  const damage=p.units.map(()=>0);
  for(const t of v.turns)for(const r of t.rows)if(p.units[r.i]?.equipment.length)damage[r.i]+=r.damage;
  const sum=damage.reduce((a,b)=>a+b,0);
  return damage.flatMap((x,i)=>x>0&&100*x>=sum?[{slot:i,name:p.units[i].name,share:x/sum}]:[]).sort((a,b)=>b.share-a.share);
}
function attackers(p,v){return attribution(p,v).map(a=>a.slot)}
function allocate(e,data,mode){
  const B=e.T.battle;
  const p=basePlan(e,data);
  const baseline=e.T.simulate(p),roles=attackers(p,baseline);
  if(!valid(e,p,baseline))return;
  const limitsByPart=limits(mode);
  const candidates=parts.map((part,j)=>roles.filter(i=>p.units[i].equipment.some(a=>{
    const w=B.items.get(a.id);
    return w.part===part&&!w.fixedRef&&(j!==1||w.name==='毒蛇之手');
  })));
  // Compare full-team outcomes. Keep the best few partial combinations
  // for each part. Full enumeration belongs to the theory queue.
  let beam=[{v:baseline,p,total:baseline.total-(baseline.turns.at(-1)?.secondTick??0)}];
  const rank=(a,b)=>(a.v.kill||99)-(b.v.kill||99)||b.total-a.total;
  for(const [j,ids] of candidates.entries()){
    const n=Math.min(limitsByPart[j],ids.length);
    if(!n)continue;
    const next=[beam[0]];
    for(const prior of beam){
      for(let mask=1;mask<(1<<ids.length);mask++){
        const pick=ids.filter((_,k)=>mask&(1<<k));
        if(pick.length>n||pick.length<n&&(e.fixed||p.rounds.length!==8))continue;
        const q=structuredClone(prior.p);
        for(const i of pick){
          const a=q.units[i].equipment.find(a=>B.items.get(a.id).part===parts[j]);
          a.ref=a.override=24;
        }
        const plan=e.T.clean(q),v=e.T.simulate(plan);
        if(!valid(e,plan,v))continue;
        try{e.validateNew(plan)}catch{continue}
        next.push({p:plan,v,total:v.total-v.turns.at(-1).secondTick});
      }
    }
    beam=next.sort(rank).slice(0,8);
  }
  const best=beam[0];
  if(!roles.length&&(!e.fixed||limitsByPart.some(Boolean)))return;
  e.validateNew(best.p);
  return {...best,data:e.encode(best.p),kill:best.v.kill,roles};
}
function inspect(e,p,mode){
  const applied=slots(e.T.battle,p),counts=limits(mode);
  check(applied.every((a,j)=>a.length<=counts[j]),'實際使用件數超過指定數量');
  const base=basePlan(e,e.encode(p)),v=e.T.simulate(base);
  const indices=valid(e,base,v)?attackers(base,v):[];
  const used=applied.map(a=>a.length);
  const actors=[...new Set([...indices,...applied.flat()])].map(i=>[p.units[i].name,
    parts.map(part=>{
      const a=p.units[i].equipment.find(x=>e.T.battle.items.get(x.id).part===part);
      return a?.ref??'—';
    }).join('/')]);
  return {limits:counts,used,outputs:indices.length,actors,...(!indices.length?{review:'待核對直接傷害'}:{})};
}
function tier(e,r){
  if(e.fixed)return 'fixed';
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
    SELECT id,row_number() OVER (PARTITION BY (SELECT group_concat(json_extract(value,'$[0]')) FROM json_each(plan.data,'$.units'))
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
module.exports={parts,basePlan,valid,attribution,slots,fixed,levels,fields,options,automatic,empty,limits,water,attackers,allocate,inspect,tier,prepare,remember,available};

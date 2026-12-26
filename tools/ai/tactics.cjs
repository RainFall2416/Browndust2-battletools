'use strict';
const water=require('./water-season.cjs');
const {check,json,transaction}=require('./catalog.cjs');
const {seed,engine,insert,inputKey,exact,goal,best}=require('./store.cjs');
const {award,better}=require('./records.cjs');
const {number}=require('./archive.cjs');
const {verifyPlan,replay}=require('./replay.cjs');
const {changes,point,search}=require('./reverse.cjs');
const {diagnose,variants,valid,failure,edits:effectEdits}=require('./constraint.cjs');

function rounds(v){
  return v.turns.map((t,j)=>t.roundDamage-(j===v.turns.length-1?t.secondTick:0));
}
function differences(v,base){
  const x=rounds(v),y=rounds(base);
  return Array.from({length:Math.max(x.length,y.length)},(_,i)=>(x[i]??0)-(y[i]??0));
}
function cause(ctx,o){
  const {e,p,v,c}=ctx;
  const {kind,slot,turn,limit=3}=o;
  check(!kind||['skill','burst','order','position','hero','effect'].includes(kind),'kind 用 skill、burst、order、position、hero 或 effect');
  check(slot===undefined||slot>=1&&slot<=p.units.length,'slot 請用隊員格號，從 1 起算');
  check(!turn||turn<=(v.kill||c.target),'已擊殺，該回合沒有行動');
  if(kind==='effect')return diagnose(ctx,o);
  const impacts=[],blocked=new Map();
  let tested=0;
  for(const [j,t] of v.turns.entries()){
    if(turn&&t.t!==turn)continue;
    for(const edit of changes(p,c.data.turns[j],j,false)){
      const {kind:k,i,value,row}=edit;
      if(kind&&kind!==k||slot&&i+1!==slot)continue;
      tested++;
      const turns=c.data.turns.slice();
      turns[j]=row;
      const q=e.validateNew(e.decode({...c.data,turns}));
      check(json(e.encode(q).turns)===json(turns),'反事實動作被改寫');
      const alt=e.T.simulate(q);
      if(!valid(e,alt,turns.length)){
        const reason=failure(alt);
        blocked.set(reason,(blocked.get(reason)||0)+1);
        continue;
      }
      replay(e,q,alt);
      const delta=differences(alt,v),net=delta.reduce((a,b)=>a+b,0);
      const peak=delta.reduce((a,d,n)=>Math.abs(d)>Math.abs(delta[a])?n:a,j);
      const x=alt.turns[j],a=alt.turns[peak],b=v.turns[peak];
      const effect=a&&b&&a.rows.map(r=>{
        const old=b.rows.find(s=>s.i===r.i);
        return [p.units[r.i].name,r.damage-(old?.damage??0),r.live.length-(old?.live.length??0)];
      }).sort((u,w)=>Math.abs(w[1])-Math.abs(u[1]))[0];
      const skill=t.rows.find(r=>r.i===i)?.s;
      impacts.push({turn:t.t,actor:p.units[i]?.name??'蘭斯洛特',edit:k,to:value,
        ...(['skill','burst'].includes(k)?{skill:skill.skinId??skill.name}:{}),
        net,now:delta[j],later:net-delta[j],sp:x.start-x.spent-(t.start-t.spent),links:x.links-t.links,
        peak:2*peak+1,...(effect?.[1]?{hit:effect}:{}),...(alt.kill!==v.kill?{kill:alt.kill}:{})});
    }
  }
  impacts.sort((a,b)=>Math.abs(b.net)-Math.abs(a.net)||Math.abs(b.sp)-Math.abs(a.sp));
  const constraint=!kind&&!turn&&diagnose(ctx,o);
  return {tested,verified:impacts.length,top:impacts.slice(0,limit),
    signals:require('./strategy.cjs').signals(impacts,v.kill),
    ...(constraint.required?{required:constraint.best}:{}),
    blocked:[...blocked].sort((a,b)=>b[1]-a[1]).slice(0,2)};
}

// Only persist a finalist. Fast screens from hunt may already have a fingerprint
// without a replay; never take a reservation from an in-flight worker.
function save({db,m,c,e,gear},r,parents){
  const inv=require('./inventory.cjs');
  const key=exact(inputKey(r.data),r.data.turns);
  if(key===c.exact)return {id:number(db,c)};
  return transaction(db,()=>{
    for(const id of parents)seed(db,id);
    const old=db.prepare('SELECT id,exact,invalid FROM replay_results WHERE exact=?').get(key);
    if(old){
      check(!old.invalid,'候選已標記失效');
      inv.remember(db,gear,old.id);
      return {id:number(db,old)};
    }
    const bytes=Buffer.from(key,'hex');
    if(!db.prepare('INSERT OR IGNORE INTO seen VALUES(?,NULL)').run(bytes).changes){
      check(!db.prepare('SELECT owner FROM seen WHERE k=?').get(bytes).owner,'候選仍在搜尋中');
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='pending_batch'").get())
        check(!db.prepare('SELECT 1 FROM pending_batch WHERE instr(keys,?)').get(bytes),'候選仍在搜尋中');
    }
    const id='M'+key.slice(0,20),{target,rule}=c;
    const tier=inv.automatic(gear)?inv.tier(e,r):c.tier;
    insert(db,{id,rule,tier,target,needed:goal(m,target),total:r.total,kill:r.kill,data:r.data,
      parents,discoveryV1:e.fixed?require('./discovery.cjs').metrics(r.v):undefined,damage:r.v.turns.map(t=>t.roundDamage)});
    verifyPlan(e,seed(db,id),m);
    inv.remember(db,gear,id);
    return {id:number(db,{id,exact:key}),added:true,record:award(db,id)};
  });
}
function reverse(ctx,o){
  const {c,p,v,required}=ctx;
  const turn=o.turn??c.target,j=turn>>1;
  check(turn<=(v.kill||c.target),'已擊殺，該回合沒有行動');
  const goal={turn,damage:o.damage??(turn===c.target?required:p.hp),round:o.round,sp:o.sp,links:o.links,
    start:o.start,protect:o.protect};
  check((goal.sp??0)<=30,'sp 不能超過 30');
  check(o.focus===undefined||o.focus%2===1&&o.focus<=turn,'focus 須為目標內奇數輪');
  const result=search(ctx,p,c.data,{...goal,faster:o.damage===undefined},o.budget??1200,o.focus);
  check(result,'起點未通過快算');
  const {at,computed,total,kill,missing}=result;
  const before=point(v,j,goal);
  const edits=c.data.turns.flatMap((row,i)=>json(row)===json(result.data.turns[i])?[]:[2*i+1]);
  // Conditional on this replay's suffix; changing earlier turns requires a new replay.
  const prior=at.damage-at.round;
  return {goal,before,at,missing,met:!Object.keys(missing).length,computed,edits,...effectEdits(p,c.data,result.data),
    prefix:[prior,Math.max(0,goal.damage-at.round)],total,kill,verified:true,
    ...save(ctx,result,[c.id])};
}

function lineups(c,slots,names,parents){
  // Reuse the anchor's grades even when the source has a different allocation.
  const data=structuredClone(c.data);
  for(const [i,n] of slots.entries()){
    if(names[i]===data.units[n-1][0])continue;
    const src=parents.find(b=>b.data.units[n-1][0]===names[i]).data;
    data.units[n-1]=src.units[n-1];
    data.turns.forEach((row,j)=>row[3][n-1]=src.turns[j][3][n-1]);
  }
  const trials=[data];
  for(const b of parents){
    const turns=structuredClone(b.data.turns);
    for(const [i,[name]] of data.units.entries()){
      if(name!==b.data.units[i][0])turns.forEach((row,j)=>row[3][i]=data.turns[j][3][i]);
    }
    trials.push({...data,turns});
  }
  return trials;
}

function explore(ctx,o){
  const {db,e,c,v,candidates,required}=ctx;
  const {limit=3,offset=0,budget=320,turn=c.target}=o;
  const raw=o.slots??'4,5',slots=raw.split(',').map(Number);
  check(/^[1-578](,[1-578])?$/.test(raw)&&new Set(slots).size===slots.length,
    'slots 請選一至兩格非 ET 隊員，如 4,5');
  const core=d=>slots.map(n=>d.units[n-1][0]);
  const base=core(c.data),members=c.data.units.map(u=>u[0]);
  const donors=slots.map(()=>new Map()),known=new Map();
  for(const row of candidates){
    const units=JSON.parse(row.units),names=core({units});
    for(const [i,name] of names.entries())if(!donors[i].has(name))donors[i].set(name,row.id);
    if(units.every(([name],i)=>slots.includes(i+1)||members[i]===name)&&!known.has(json(names)))
      known.set(json(names),row.id);
  }
  const pairs=slots.length===1?[...donors[0].keys()].map(n=>[n]):
    [...donors[0].keys()].flatMap(a=>[...donors[1].keys()].map(b=>[a,b]));
  const options=pairs.filter(names=>{
    const team=members.slice();
    names.forEach((n,i)=>team[slots[i]-1]=n);
    return json(names)!==json(base)&&new Set(team).size===team.length;
  });
  // Alternate observed and unobserved combinations; a low total may hide a strong late turn.
  const prior=[...known.keys()].filter(key=>key!==json(base)).map(key=>JSON.parse(key));
  const fresh=options.filter(n=>!known.has(json(n)));
  const queue=Array.from({length:Math.max(prior.length,fresh.length)},(_,i)=>[prior[i],fresh[i]]).flat().filter(Boolean);
  check(queue.length>offset,'此範圍沒有其他陣容，請改 slots 或 offset');
  const results=[];
  for(const names of queue.slice(offset,offset+limit)){
    const source=known.get(json(names));
    const ids=source?[source]:names.flatMap((n,i)=>n===base[i]?[]:[donors[i].get(n)]);
    const parents=[...new Set(ids)].map(id=>seed(db,id));
    const trial={core:names,unseen:!source};
    let start,reason;
    // Copy equipment and skill timelines, retaining the anchor's grade profile.
    // Also try the donor's full timeline when the recipient cannot fund it.
    for(let d of lineups(c,slots,names,parents)){
      const inv=require('./inventory.cjs');
      if(inv.automatic(ctx.gear)){
        const allocated=inv.allocate(e,d,ctx.gear);
        if(!allocated){reason='換隊後配裝不可行';continue}
        d=allocated.data;
      }
      const p=e.validateNew(e.decode(d)),back=e.encode(p);
      if(inputKey(back)!==inputKey(d)||json(back.turns)!==json(d.turns)){reason='配裝或登場不相容';continue}
      for(const a of variants(e,p,d)){
        if(ctx.excluded.has(exact(a.base,d.turns))){reason='已標記失效';continue}
        const sim=e.T.simulate(a.p);
        if(!valid(e,sim,d.turns.length)){reason??=sim.native16?failure(sim):'專項引擎不支援此組合或動作';continue}
        const total=sim.total-sim.turns.at(-1).secondTick;
        if(ctx.preview){
          replay(e,a.p,sim);
          save(ctx,{data:a.data,v:sim,total,kill:sim.kill},[c.id,...parents.map(b=>b.id)]);
        }
        if(!start||better(sim.kill,total,start.kill,start.total))start={p:a.p,d:a.data,total,kill:sim.kill};
      }
    }
    if(!start){results.push({...trial,blocked:reason});continue}
    const r=search(ctx,start.p,start.d,{turn:c.target,damage:required,faster:true},budget);
    if(!r){results.push({...trial,blocked:'起點失效或未通過快算'});continue}
    const delta=differences(r.v,v),peak=delta.indexOf(Math.max(...delta));
    const focus=r.v.turns[turn>>1];
    const life=Math.floor(100*Math.min(...r.v.turns.flatMap(t=>t.rows.map(x=>Math.min(x.hp,x.hpAfterHit??x.hp)/x.maxHp))));
    results.push({...trial,...save(ctx,r,[c.id,...parents.map(b=>b.id)]),...effectEdits(start.p,c.data,r.data),
      computed:r.computed,kill:r.kill,total:r.total,life,
      gain:r.total-start.total,peak:[2*peak+1,delta[peak]],focus:focus&&[delta[turn>>1],focus.start-focus.spent,focus.links]});
  }
  results.sort((a,b)=>(a.kill||99)-(b.kill||99)||(b.total??0)-(a.total??0));
  return {slots,base,turn,available:queue.length,offset,verified:results.filter(r=>r.id).length,results};
}

function run(ctx,cmd,o){
  const {db,m}=ctx,e=engine(ctx);
  const requested=o.id&&seed(db,o.id),target=o.target??requested?.target??require('./objective.cjs').automatic(ctx).target;
  const competition=require('./competition.cjs');
  const group=requested&&db.prepare('SELECT pool FROM ranked WHERE uid=?').get(requested.id)?.pool;
  const record=competition.record(ctx,target,group);
  const et=o.et??(e.fixed?0:requested?requested.data.units.length-7:2);
  require('./store.cjs').goal(m,target);
  check((!requested||requested.target===target&&requested.rule===m.rule),'請用當期規則、同目標的種子');
  check(e.fixed?et===0&&cmd!=='explore':[1,2].includes(et)&&(!requested||requested.data.units.length===7+et),'ET 或引擎不相容');
  check(o.turn===undefined||o.turn%2===1&&o.turn<=target,'turn 請用目標內的奇數回合');
  check(o.limit===undefined||o.limit>=1&&o.limit<=6,'limit 1～6');
  check(o.budget===undefined||o.budget>=1&&o.budget<=5000,'budget 1～5000');
  const readonly=cmd==='cause'||cmd==='constraint';
  check(readonly||!record||record.turn>=target||record.pool,'已取得較短回合，停止搜尋較長軸');
  let c=requested,candidates;
  if(e.fixed){
    const id=!readonly&&(!c||o.gear)?require('./fixed-search.cjs').selection(ctx,target,record,o.gear,c?[c.id]:[]).leader.id:
      c?.id??best(db,m,{target,tier:'fixed',et,crit:+m.event.template.allCrit})[0]?.id;
    check(id,'無有效種子');
    c=seed(db,id);
  }else if(!c||!readonly){
    const gear=o.gear??(c&&target===water.short&&m.id==='water-001'&&(!record||record.turn>target)&&
      require('./gear.cjs').isAll(c.data)?'all24':undefined);
    const pool=require('./hunt.cjs').selection(ctx,et,c?[c.id]:[],cmd==='explore'?1:0,target,record,readonly,gear);
    candidates=pool.candidates;
    o.gear=pool.gear;
    c??=seed(db,pool.leader.id);
  }
  const {p,v}=verifyPlan(e,c,m);
  check(o.start===undefined||o.start<=p.cap,'start 超過 SP 上限');
  check(o.protect===undefined||!e.fixed&&o.protect>=1&&o.protect<=p.units.length,'protect 請用水王隊員格號，從 1 起算');
  check(cmd!=='constraint'||!o.turn||o.turn<=(v.kill||c.target),'已擊殺，該回合沒有行動');
  const required=competition.threshold(db,record,p.hp);
  const excluded=new Set(db.prepare('SELECT exact FROM excluded_input').all().map(x=>x.exact));
  const info={...ctx,c,e,p,v,candidates,required,excluded,gear:o.gear};
  const result=({cause,reverse,explore,constraint:diagnose})[cmd](info,o);
  const header={season:m.id,seed:number(db,c),target};
  if(o.brief&&result.signals)return {...header,...result.signals,blocked:result.blocked,required:result.required};
  return {...header,...result};
}
module.exports={run,save};

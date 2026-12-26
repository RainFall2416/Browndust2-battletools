'use strict';
const {check,hash}=require('./catalog.cjs');
const {seed,engine,exact,inputKey}=require('./store.cjs');
const discovery=require('./discovery.cjs');
const {source,validResult,persist}=require('./loadout.cjs');
const {number}=require('./archive.cjs');
const inv=require('./inventory.cjs');

// Score each point separately: a strong opening must not hide a weak finish.
function points(v){
  return v.turns.map(t=>[t.roundDamage,t.end,Math.min(...t.rows.map(r=>r.hp)),
    t.rows.reduce((n,r)=>n+r.parts.filter(z=>z.weak).length,0),t.links]);
}
function differences(a,b){
  const x=points(a),y=points(b);
  const names=['damage','sp','hp','weak','links'];
  const result=[];
  for(let k=0;k<names.length;k++){
    let best=0,at,lost;
    for(let i=0;i<Math.min(x.length,y.length);i++){
      const d=y[i][k]-x[i][k];
      if(d>best){best=d;at=2*i+1;lost=undefined}
      else if(at&&d<=0&&!lost)lost=2*i+1;
    }
    if(at)result.push([names[k],at,best,lost??null]);
  }
  return result;
}
function core(ctx,units){
  const base=ctx.m.event.template.units;
  return hash(units.map(([name,u],i)=>[name,(u??base[i]).skills.map(s=>s.skinId).sort()])
    .sort((a,b)=>a[0].localeCompare(b[0])));
}
// Keep public IDs at the boundary. Rank only enabled rows of the same grade group.
function frontier(ctx,base,limit=4,gear,offset=0){
  const {db}=ctx;
  const group=db.prepare('SELECT pool FROM usable_rank WHERE uid=?').get(base.id)?.pool;
  if(limit<=1||!group)return [base];
  const auto=inv.automatic(gear),e=engine(ctx);
  // Data is immutable. Check live flags, group and inventory on every selection.
  // Bulk-load compact metrics first, and backfill older rows from their own replay.
  const cached=ctx.discoveryScores??=new Map();
  const rows=db.prepare('SELECT r.uid,r.kill,r.total FROM usable_rank r WHERE r.pool=? '+
    (auto?'AND EXISTS(SELECT 1 FROM inventory_plan i WHERE i.uid=r.uid AND i.mode=?) ':'')+
    'ORDER BY r.serial');
  const candidates=[];
  for(const row of rows.iterate(group,...(auto?[gear]:[]))){
    let info=cached.get(row.uid);
    if(!info){
      const c=seed(db,row.uid);
      info={core:core(ctx,c.data.units),metrics:c.meta.discoveryV1??discovery.metrics(e.T.simulate(e.decode(c.data)))};
      cached.set(row.uid,info);
    }
    candidates.push({...row,...info});
  }
  const others=discovery.select(candidates,limit,offset).filter(x=>x.uid!==base.id);
  if(!others.length&&candidates.length>1)others.push(...discovery.select(candidates.filter(x=>x.uid!==base.id),1));
  return [base,...others.slice(0,limit-1).map(r=>seed(db,r.uid))];
}
// Compare a second, pressure-aware roll profile without moving any grade,
// changing exclusive effects, or filling empty or beast gear slots.
function refit(T,p){
  const B=T.battle;
  const pressure=p.rounds.reduce((n,r)=>n+(r.incomingType==='魔'?1:-1)*r.incoming,0);
  let changed=false;
  const units=p.units.map(u=>{
    const carry=u.skills.some(s=>s.power>0);
    const equipment=u.equipment.map(a=>{
      const w=B.items.get(a.id);
      if(w.fixedRef)return a;
      const attack=carry&&!['Helmet','Armor'].includes(w.part);
      const stats=attack?['CDMG','CDMG',u.atkType==='魔'?'MATK%':'ATK%']:
        Array(3).fill(pressure>0?'MDEF':'DEF');
      const subs=stats.map((s,k)=>w.sub.some(x=>x.key===s)?s:a.subs[k]).filter(Boolean);
      if(subs.join()===a.subs.join())return a;
      changed=true;
      return {...a,subs};
    });
    return {...u,equipment};
  });
  return changed?{...p,units}:undefined;
}
function replacement(T,p,i,candidate,base){
  const u=p.units[i],B=require('../../src/book.js'),ch=T.battle.characters.get(candidate.name);
  const costumes=candidate.skills.map(s=>ch.costumes.find(x=>x.costumeId===s.id));
  const actor=B.makeUnit({...ch,costumes},new Map(costumes.map(c=>[c.costumeId,B.rowFor(c,5,true)])),p.arena?'parts-v1':'single-neutral');
  if(p.neutral)for(const s of actor.skills)s.fx=s.fx.filter(require('./neutral.cjs').applicable);
  const same=u.name===actor.name;
  if(same&&u.training)actor.training=u.training;
  const pressure=p.rounds.reduce((n,r)=>n+(r.incomingType==='魔'?1:-1)*r.incoming,0);
  const kit=require('./refinement.cjs').gear(T.battle,ch,false,candidate.damage>0,pressure>0);
  const equipment=u.equipment.map(old=>{
    const w=T.battle.items.get(old.id);
    const a=kit.equipment.find(x=>T.battle.items.get(x.id).part===w.part);
    if(same||w.fixedRef)return old;
    return {...a,override:old.ref};
  });
  if(u.equipment.some(a=>a.ref===24&&!T.battle.items.get(a.id).fixedRef)&&!candidate.damage)return false;
  if(u.equipment.some(a=>T.battle.items.get(a.id).fixedRef)&&actor.skills.some(s=>s.power>0))return false;
  p.units[i]={...actor,...T.battle.gear(actor,{ref:23,equipment})};
  for(const [j,r] of p.rounds.entries()){
    const old=base.rounds[j].actions[i],skill=u.skills[old.id-1]?.skinId;
    const index=actor.skills.findIndex(s=>s.skinId===skill);
    r.actions[i]=index>=0?T.action(index+1,Math.min(old.b,actor.skills[index].max)):T.action(0);
  }
  return true;
}
// A donor supplies a segment, not a precomputed state. Match common skills
// by costume ID. Read position/order as slot permutations, never copy HP or SP.
function splice(T,p,donor,start,end){
  for(let j=start;j<end;j++){
    const r=p.rounds[j],d=donor.rounds[j];
    r.pos=d.pos.slice();r.order=d.order.slice();
    for(const [i,u] of p.units.entries()){
      const k=donor.units.findIndex(v=>v.name===u.name);
      if(k<0)continue;
      const a=d.actions[k],skill=donor.units[k].skills[a.id-1];
      const index=u.skills.findIndex(s=>s.skinId===skill?.skinId);
      if(a.id<=0)r.actions[i]=T.action(a.id);
      else if(index>=0)r.actions[i]=T.action(index+1,Math.min(a.b,u.skills[index].max));
    }
  }
}
function evolve(ctx,{id,from,slot,slots,allow,skill,turn,budget=24,random=1}){
  const {db,m}=ctx,src=source(ctx,id),{p,e,c,v,lock}=src;
  check(e.fixed,'此期請使用 explore 或 mix');
  check(budget>=1&&budget<=256&&random<=0xffffffff,'換隊預算 1～256');
  check(slot===undefined||slot>=1&&slot<=p.units.length,'隊員格超出範圍');
  const T=e.T,roster=require('./team.cjs').roster(T,require('../../src/book.js'),allow?.split(','),p.arena,skill);
  const donorId=from??(!allow&&!skill?frontier(ctx,c,2)[1]?.id:undefined);
  const donor=donorId&&source(ctx,donorId);
  check(!donor||donor.group===src.group&&donor.c.id!==c.id,'需另一個同級有效起點');
  check(turn===undefined||from&&turn%2===1&&turn<=c.target,'指定重組回合需 --from 和有效奇數回合');
  check(!skill||roster.length,'查無可模擬的服裝或尚未確認範圍');
  const signals=donor?differences(v,donor.v):[];
  const prior=db.prepare('SELECT id,exact FROM replay_results WHERE exact=?');
  const ids=[];
  const seen=new Set(),trials=[],failures={};
  const rand=n=>Math.floor(((random=(Math.imul(random,1664525)+1013904223)>>>0)/4294967296)*n);
  let tested=0,replans=0,synergy;
  const experiment=slots!==undefined;
  function evaluate(plan,depth,offset,inherit){
    const proposal=discovery.rebuild(T,plan,{depth,offset,inherit});
    replans+=proposal.tries;
    const alt=refit(T,plan);
    if(alt){
      const second=discovery.rebuild(T,alt,{depth,offset,inherit});
      replans+=second.tries;
      if(second.valid&&(!proposal.valid||discovery.order(second,proposal)<0)&&
        validResult(e,m,second.p,lock))return second.p;
    }
    return proposal.p;
  }
  const outside=roster.filter(x=>!p.units.some(u=>u.name===x.name));
  if(experiment||(!slot&&!allow&&!skill&&!turn&&!from&&budget>=8&&outside.length>=2&&p.units.length>=2)){
    const size=experiment?slots.split(',').length:Math.min(budget>=12?3:2,outside.length,p.units.length);
    const indices=experiment?slots.split(',').map(x=>Number(x)-1):p.units.map((_,i)=>i);
    const names=experiment?allow?.split(','):[];
    check([2,3].includes(size)&&budget>=2**size&&!slot&&!skill&&!from&&!turn&&
      indices.every(i=>Number.isInteger(i)&&i>=0&&i<p.units.length)&&new Set(indices).size===indices.length,
      '協同測試需指定兩或三個不同格位與足夠預算');
    if(experiment)check(names?.length===size&&new Set(names).size===size&&names.every(n=>outside.some(x=>x.name===n)),
      '請按格位順序指定兩或三名不在原隊的角色');
    else{
      for(let n=0;n<size;n++){
        const i=n+rand(indices.length-n);
        [indices[n],indices[i]]=[indices[i],indices[n]];
        const role=['damage','support','sp'][n];
        const options=outside.filter(x=>!names.includes(x.name)).sort((a,b)=>b[role]-a[role]);
        names.push(options[rand(Math.min(6,options.length))].name);
      }
      indices.length=size;
    }
    // A complete 2^k design. Rebuild all controls from the same blank actions.
    const controls=[];
    synergy=discovery.factorial(names,mask=>{
      tested++;
      const q=structuredClone(p);
      for(const [n,i] of indices.entries())if(mask&(1<<n)){
        if(!replacement(T,q,i,outside.find(x=>x.name===names[n]),p))return;
      }
      const plan=e.validateNew(evaluate(q,3,0,false));
      const d=e.encode(plan),key=exact(inputKey(d),d.turns);
      if(db.prepare('SELECT 1 FROM excluded_input WHERE exact=?').get(key))return;
      const r=validResult(e,m,plan,lock);
      if(!r)return;
      const x={r,mask,gains:differences(v,r.v)};
      controls[mask]=x;
      const found=prior.get(key);
      if(found)ids[mask]=number(db,found);
      else if(!seen.has(key))trials.push(x);
      seen.add(key);
      return {valid:true,total:r.total,kill:r.kill};
    });
    synergy.slots=indices.map(i=>i+1);
    synergy.valid=controls.filter(Boolean).length;
    synergy.ids=ids;ids.length=2**size;
  }
  for(let n=0;!experiment&&n<budget*10&&tested<budget;n++){
    const graft=donor&&(from||n%3===0);
    const focus=turn??(graft&&signals.length&&n%4!==3?signals[n%signals.length]?.[1]:undefined);
    let q=structuredClone(p);
    const j=focus?focus>>1:rand(q.rounds.length),i=slot===undefined?rand(q.units.length):slot-1;
    let swap;
    if(graft){
      const actor=donor.p.units[i];
      if(n%2===0&&!q.units.some(u=>u.name===actor.name)&&!allow&&!skill&&
          q.units[i].equipment.length===actor.equipment.length&&
          q.units[i].equipment.every(a=>actor.equipment.some(b=>a.ref===b.ref&&
            T.battle.items.get(a.id).part===T.battle.items.get(b.id).part))){
        q.units[i]=structuredClone(actor);
        for(const r of q.rounds)r.actions[i]=T.action(0);
        swap=[i+1,actor.name];
      }
      const prefix=n%2===0;
      splice(T,q,donor.p,!turn&&prefix?0:j,!turn&&!prefix?q.rounds.length:j+1);
    }
    if(!graft||allow||skill){
      const choices=roster.filter(u=>!q.units.some((a,k)=>a.name===u.name&&(i!==k||!skill)));
      if(!choices.length)continue;
      const entry=choices[rand(choices.length)];
      if(!replacement(T,q,i,entry,p))continue;
      swap=[i+1,entry.name];
      if(n%3!==0)q.rounds[j].actions[i]=T.action(1+rand(entry.skills.length));
    }
    if(!turn&&n>=2&&n%4===2){
      const k=rand(q.units.length),r=q.rounds[j];
      [r.pos[i],r.pos[k]]=[r.pos[k],r.pos[i]];
    }
    if(!graft)q=evaluate(q,3,n,true);
    q=e.validateNew(q);
    const d=e.encode(q),key=exact(inputKey(d),d.turns);
    if(seen.has(key)||prior.get(key))continue;
    seen.add(key);tested++;
    const trial=validResult(e,m,q,lock);
    if(!trial){
      const failed=e.T.simulate(q).turns.find(t=>t.problems.length||t.rows.some(r=>!r.hp||r.hpAfterHit===0));
      const reason=failed?'T'+failed.t+' '+(failed.problems[0]??'生存'):'無效';
      failures[reason]=(failures[reason]??0)+1;
      continue;
    }
    trials.push({r:trial,swap,graft:!!graft,turn:graft?2*j+1:undefined,gains:differences(v,trial.v)});
  }
  trials.sort((a,b)=>(a.r.kill||99)-(b.r.kill||99)||b.r.total-a.r.total);
  for(const x of trials)Object.assign(x,{kill:x.r.kill,total:x.r.total,metrics:discovery.metrics(x.r.v),core:core(ctx,x.r.data.units)});
  const selected=discovery.select(trials,3);
  const graft=trials.find(x=>x.graft);
  if(graft&&!selected.includes(graft))selected.push(graft);
  const retained=new Set(ctx.preview?trials:[...selected,...discovery.pareto(trials),...trials.filter(x=>x.mask!==undefined)]);
  const top=[];
  for(const x of retained){
    const parents=x.graft?[c.id,donor.c.id]:[c.id];
    const saved=persist(ctx,src,x.r,parents);
    if(x.mask!==undefined)ids[x.mask]=saved.id;
    if(selected.includes(x))top.push({...saved,mask:x.mask,swap:x.swap,graft:x.graft,turn:x.turn,kill:x.r.kill,total:x.r.total,gains:x.gains});
  }
  return {tested,replans,synergy,valid:trials.length,verified:retained.size,from:donor&&number(db,donor.c),signals,top,failures};
}
// Spend a bounded part of a single local call on roster and gear. Publish once.
function develop(ctx,id,budget,random,offset=0,stop=()=>false){
  const swaps=Math.max(1,Math.round(budget*2/7));
  const fit=require('./loadout.cjs').tune(ctx,{id,budget:budget-swaps,offset});
  const alt=stop()?{top:[],tested:0,valid:0,verified:0}:evolve(ctx,{id:fit.id,budget:swaps,random});
  const best=alt.top[0];
  return {fit:{id:fit.id,delta:fit.delta,computed:fit.computed,verified:fit.verified},
    team:best?.id,synergy:alt.synergy,replans:alt.replans,gains:best?.gains,blocked:!alt.valid,tested:alt.tested,valid:alt.valid,
    computed:fit.computed+alt.tested,verified:fit.verified+alt.verified,
    record:fit.record??alt.top.find(t=>t.record)?.record};
}
module.exports={evolve,frontier,differences,develop};

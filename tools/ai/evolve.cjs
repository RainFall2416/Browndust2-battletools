'use strict';
const {check,hash}=require('./catalog.cjs');
const {seed,engine,exact,inputKey}=require('./store.cjs');
const {better}=require('./records.cjs');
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
function frontier(ctx,base,limit=4,gear){
  const {db}=ctx;
  const group=db.prepare('SELECT pool FROM usable_rank WHERE uid=?').get(base.id)?.pool;
  const list=[base],seen=new Set([core(ctx,base.data.units)]);
  if(limit<=1||!group)return list;
  const auto=inv.automatic(gear);
  // Cache once per connection, then parse only new input rows. Apply flags and
  // inventory restrictions before ranking, including after a flag is cleared.
  db.exec('CREATE TEMP TABLE IF NOT EXISTS squad(serial INTEGER PRIMARY KEY,core TEXT)');
  const index=db.prepare('INSERT INTO squad VALUES (?,?)');
  const pending=db.prepare("SELECT r.serial,json_extract(p.data,'$.units') units FROM ranked r JOIN plan p ON p.id=r.uid "+
    "WHERE r.serial>coalesce((SELECT max(serial) FROM squad),0) ORDER BY r.serial");
  for(const row of pending.iterate())index.run(row.serial,core(ctx,JSON.parse(row.units)));
  const rows=db.prepare("SELECT uid,core FROM (SELECT r.uid,s.core,r.kill,r.total,r.serial,"+
    "row_number() OVER(PARTITION BY s.core ORDER BY nullif(r.kill,0) ASC NULLS LAST,r.total DESC,r.serial) n "+
    "FROM usable_rank r JOIN squad s USING(serial) WHERE r.pool=? "+
    (auto?"AND EXISTS(SELECT 1 FROM inventory_plan i WHERE i.uid=r.uid AND i.mode=?) ":"")+
    ") WHERE n=1 ORDER BY nullif(kill,0) ASC NULLS LAST,total DESC,serial LIMIT 13");
  const alternatives=[];
  for(const {uid,core:key} of rows.iterate(group,...(auto?[gear]:[]))){
    if(!seen.has(key))alternatives.push(seed(db,uid));
    if(alternatives.length===12)break;
  }
  if(!alternatives.length)return list;
  const e=engine(ctx),reference=e.T.simulate(e.decode(base.data));
  const scored=alternatives.map(c=>({c,gains:differences(reference,e.T.simulate(e.decode(c.data)))}));
  // Always retain a higher-ranked challenger before distributing the other slots.
  if(better(scored[0].c.kill,scored[0].c.total,base.kill,base.total))list.push(scored.shift().c);
  const covered=new Set();
  while(scored.length&&list.length<limit){
    const value=x=>x.gains.filter(([k,t])=>!covered.has(k+t)).length;
    scored.sort((a,b)=>value(b)-value(a));
    const first=scored.shift();
    list.push(first.c);
    first.gains.forEach(([k,t])=>covered.add(k+t));
  }
  return list;
}
function replacement(T,p,i,candidate,base){
  const u=p.units[i],B=require('../../src/book.js'),ch=T.battle.characters.get(candidate.name);
  const costumes=candidate.skills.map(s=>ch.costumes.find(x=>x.costumeId===s.id));
  const actor=B.makeUnit({...ch,costumes},new Map(costumes.map(c=>[c.costumeId,B.rowFor(c,5,true)])));
  if(p.neutral)for(const s of actor.skills)s.fx=s.fx.filter(require('./neutral.cjs').applicable);
  const same=u.name===actor.name;
  if(same&&u.training)actor.training=u.training;
  const kit=require('./refinement.cjs').gear(T.battle,ch,false,candidate.damage>0,false);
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
function evolve(ctx,{id,from,slot,allow,skill,turn,budget=24,random=1}){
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
  const prior=db.prepare('SELECT 1 FROM replay_results WHERE exact=?');
  const seen=new Set(),trials=[],failures={};
  const rand=n=>Math.floor(((random=(Math.imul(random,1664525)+1013904223)>>>0)/4294967296)*n);
  let tested=0;
  for(let n=0;n<budget*10&&tested<budget;n++){
    const graft=donor&&(from||n%3===0);
    const focus=turn??(graft&&signals.length&&n%4!==3?signals[n%signals.length]?.[1]:undefined);
    const q=structuredClone(p),j=focus?focus>>1:rand(q.rounds.length),i=slot===undefined?rand(q.units.length):slot-1;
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
  const selected=[trials[0],trials.find(x=>x.graft),
    trials.slice(1).sort((a,b)=>b.gains.length-a.gains.length)[0]].filter(Boolean);
  const top=[];
  for(const x of new Set(ctx.preview?trials:selected)){
    const parents=x.graft?[c.id,donor.c.id]:[c.id];
    const saved=persist(ctx,src,x.r,parents);
    if(selected.includes(x))top.push({...saved,swap:x.swap,graft:x.graft,turn:x.turn,kill:x.r.kill,total:x.r.total,gains:x.gains});
  }
  return {tested,valid:trials.length,verified:ctx.preview?trials.length:top.length,from:donor&&number(db,donor.c),signals,top,failures};
}
// Spend a bounded part of a single local call on roster and gear. Publish once.
function develop(ctx,id,budget,random,offset=0,stop=()=>false){
  const swaps=Math.max(1,Math.round(budget*2/7));
  const fit=require('./loadout.cjs').tune(ctx,{id,budget:budget-swaps,offset});
  const alt=stop()?{top:[],tested:0,valid:0,verified:0}:evolve(ctx,{id:fit.id,budget:swaps,random});
  const best=alt.top[0];
  return {fit:{id:fit.id,delta:fit.delta,computed:fit.computed,verified:fit.verified},
    team:best?.id,gains:best?.gains,blocked:!alt.valid,tested:alt.tested,valid:alt.valid,
    computed:fit.computed+alt.tested,verified:fit.verified+alt.verified,
    record:fit.record??alt.top.find(t=>t.record)?.record};
}
module.exports={evolve,frontier,differences,develop};

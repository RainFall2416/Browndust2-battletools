'use strict';
const {complete}=require('./replay.cjs');
const finish=require('../../history/finish.js');
const order=(a,b)=>(a.kill||99)-(b.kill||99)||b.total-a.total;

// All components are maximized. The first two still decide official records.
function metrics(v){
  const turns=v.turns;
  return [v.kill?100-v.kill:0,v.total-turns.at(-1).secondTick,
    Math.max(...turns.map(t=>t.roundDamage-t.secondTick)),
    Math.max(...turns.map(t=>t.rows.reduce((n,r)=>n+r.parts.filter(x=>x.weak).length,0))),
    Math.max(...turns.map(t=>t.links)),
    Math.min(...turns.map(t=>t.end)),
    Math.min(...turns.flatMap(t=>t.rows.map(r=>r.hp))),
    turns[Math.floor((turns.length-1)/2)].total];
}
const axes=['speed','total','peak','weak','links','sp','hp','opening'];
function dominates(a,b){
  return a.every((v,i)=>v>=b[i])&&a.some((v,i)=>v>b[i]);
}
function admit(keep,row){
  const v=row.metrics;
  if(keep.some(x=>dominates(x.metrics,v)||x.core===row.core&&x.metrics.every((z,i)=>z===v[i])))return false;
  for(let i=keep.length-1;i>=0;i--)if(dominates(v,keep[i].metrics))keep.splice(i,1);
  keep.push(row);
  return true;
}
function pareto(rows){
  const keep=[];
  for(const row of rows)admit(keep,row);
  return keep;
}
function advantages(a,b){
  if(!a||!b||a===b)return;
  return axes.filter((_,i)=>a[i]>b[i]);
}
// Use full non-dominated set first, then backfill. Never rank by total before
// testing dominance. Rotate niches so that a four-lane limit cannot starve SP.
function select(rows,limit,offset=0){
  if(!rows.length||limit<1)return [];
  const ranked=rows.slice().sort(order),front=pareto(ranked);
  const list=[ranked[0]],used=new Set([ranked[0].core]);
  const add=(r,unique)=>{if(!r||list.includes(r)||unique&&used.has(r.core)||list.length>=limit)return;
    used.add(r.core);list.push(r)};
  for(const distinct of [true,false]){
    for(let i=0;i<axes.length-2&&list.length<limit;i++){
      const k=2+(offset+i)%(axes.length-2);
      const best=front.reduce((a,b)=>!a||b.metrics[k]>a.metrics[k]?b:a,null);
      add(best,distinct);
    }
    for(const r of front)add(r,distinct);
  }
  for(const r of ranked)add(r,true);
  return list;
}
function assess(T,p){
  const v=finish(T.simulate(p),p),total=v.total-v.turns.at(-1).secondTick;
  const valid=complete(v,p.rounds.length)&&(!v.kill||total>=p.hp);
  return {p,v,total,valid,kill:v.kill};
}
function weight(T,p,r,u,s,id,pos,j){
  if(p.waterRaid){
    const cells=T.battle.waterTargets(u,pos,s,{id});
    return !cells?0:cells.reduce((a,x)=>a+(x.weak?2:1),0);
  }
  if(!p.arena)return 1;
  const phase=p.arena.phases.findLast(q=>q.turn<=2*j+1);
  return T.battle.targets(p.arena,phase,pos,u,s,{id}).reduce((a,x)=>a+x.weak*x.scale,0);
}
// Build independent actions from T1. One plan spends early, another banks
// resources for the end. Charge at opening, never spend this turn's refunds.
function construct(T,p,variant){
  const q={...p,rounds:[]},ready=p.units.map(u=>u.skills.map(()=>1));
  const stats=p.units.map(u=>T.battle.panel(u));
  let sp=p.initial;
  for(const [j,original] of p.rounds.entries()){
    const t=2*j+1,remaining=p.rounds.length-j-1;
    const r={...original,hero:0,pos:[],order:p.units.map((_,i)=>i),actions:p.units.map(()=>T.action(0))};
    q.rounds.push(r);
    const values=p.units.map((u,i)=>{
      const choices=u.skills.map((s,k)=>{
        if(ready[i][k]>t)return;
        const area=Math.max(...[0,5,10,15,20].map(pos=>weight(T,p,r,u,s,k+1,pos,j)));
        const damage=s.power*Math.max(1,s.hits)*stats[i].atk*area/100;
        const buff=s.fx.reduce((n,x)=>n+(x.area==='self'?1:3),0);
        const setup=buff+s.gain+Number(s.fieldFx||false)*2;
        const hold=variant%3===1&&remaining&&remaining*2<=s.cd;
        const priority=(damage+stats[i].atk*(setup+0.4*s.hits))/
          (1+s.sp/6)*(hold?0.05:1);
        return {i,k,s,damage,setup,priority};
      }).filter(Boolean);
      return choices;
    });
    const pool=values.flat().sort((a,b)=>b.priority-a.priority);
    const chosen=new Map();
    for(const x of pool){
      if(chosen.has(x.i)||x.s.sp>sp||variant%3===1&&remaining&&remaining*2<=x.s.cd&&x.damage>x.setup*stats[x.i].atk)continue;
      if(variant%3===2&&(j+x.i+variant)%4===0&&remaining)continue;
      const b=variant%2===0&&remaining?0:x.s.max;
      const cost=x.s.sp+(T.battle.burstCost(x.s,b)?.sp??b);
      const use=cost<=sp?b:0;
      sp-=use?cost:x.s.sp;
      r.actions[x.i]=T.action(x.k+1,use);
      chosen.set(x.i,x);
      ready[x.i][x.k]=t+Math.max(1,x.s.cd+1-(T.battle.burstCost(x.s,use)?.cd??0));
    }
    const power=i=>chosen.get(i)?.damage??stats[i].atk;
    const lead=i=>(chosen.get(i)?.setup??0)*10000+(chosen.get(i)?.s.hits??0)*500-power(i);
    r.order.sort((a,b)=>lead(b)-lead(a)||a-b);
    const taken=new Set();
    for(const i of r.order.slice().sort((a,b)=>power(b)-power(a))){
      const s=chosen.get(i)?.s??{},u=p.units[i];
      let pos,high=-Infinity;
      for(let z=0;z<25;z++){
        if(taken.has(z))continue;
        const danger=r.area.includes(z)?r.incoming*(1-Math.min(90,r.incomingType==='魔'?stats[i].mr:stats[i].def)/100)/stats[i].hp:0;
        const coverage=weight(T,p,r,u,s,r.actions[i].id,z,j);
        const nearby=[...taken].reduce((n,x)=>n+Number(Math.abs(x%5-z%5)+Math.abs((x/5|0)-(z/5|0))<=1),0);
        const score=coverage*(variant%3===0?1:4)-danger*(variant%3===0?100:14)+nearby*0.6+
          ((z*17+variant*11+i*3+j)%23)/100;
        if(score>high){high=score;pos=z}
      }
      r.pos[i]=pos;taken.add(pos);
    }
    const v=T.simulate(q),last=v.turns.at(-1);
    sp=last.next;
    if(v.kill&&v.kill<=t){
      for(const rest of p.rounds.slice(j+1))q.rounds.push({...rest,hero:0,actions:p.units.map(()=>T.action(0))});
      break;
    }
  }
  return q;
}
function rebuild(T,p,{depth=3,offset=0,inherit=true}={}){
  let tries=0,best;
  function trial(q){
    const x=assess(T,q);tries++;
    const survival=y=>y.v.turns.find(t=>t.problems.length||t.rows.some(r=>!r.hp||r.hpAfterHit===0))?.t??99;
    if(!best||(!best.valid&&x.valid)||x.valid===best.valid&&
        (x.valid?order(x,best)<0:survival(x)>survival(best)))best=x;
  }
  if(inherit)trial(p);
  const plain={...p,rounds:p.rounds.map(r=>({...r,hero:0,actions:p.units.map(()=>T.action(0))}))};
  trial(plain);
  for(let n=0;n<depth;n++)trial(construct(T,plain,offset+n));
  // Coordinate repair over skills, delayed casts and order. Only accept a
  // complete simulation, never carry HP, buffs or cooldown between attempts.
  for(let step=0;step<depth*4;step++){
    const j=(offset+step)%p.rounds.length,i=(step+Math.floor(step/p.rounds.length)+offset)%p.units.length;
    const q={...best.p,rounds:best.p.rounds.slice()},r=q.rounds[j]=structuredClone(q.rounds[j]);
    const u=q.units[i],a=r.actions[i];
    if(step%4===3){
      const k=(i+1+offset)%p.units.length;
      [r.pos[i],r.pos[k]]=[r.pos[k],r.pos[i]];
      r.order.reverse();
    }else if(u.skills.length){
      const id=(a.id+1+(step%2))%(u.skills.length+1);
      r.actions[i]=T.action(id,id&&step%3===1?u.skills[id-1].max:0);
    }
    trial(q);
  }
  return {...best,tries};
}
// Inclusion-exclusion on independently rebuilt controls. A missing control
// or an earlier finish cannot be treated as zero damage or proof of synergy.
function factorial(names,test){
  const full=(1<<names.length)-1,rows=[];
  for(let mask=0;mask<=full;mask++)rows.push(test(mask));
  const usable=rows.every(r=>r?.valid&&r.kill===rows[0].kill);
  let interaction=0;
  if(usable)for(const [mask,r] of rows.entries()){
    const missing=names.filter((_,i)=>!(mask&(1<<i))).length;
    interaction+=(missing%2?-1:1)*r.total;
  }
  return {names,totals:rows.map(r=>r?.valid?r.total:null),kills:rows.map(r=>r?.valid?r.kill:null),
    interaction:usable?interaction:null};
}
module.exports={admit,advantages,metrics,axes,pareto,select,order,assess,construct,rebuild,factorial};

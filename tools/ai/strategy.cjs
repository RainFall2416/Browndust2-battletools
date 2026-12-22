'use strict';
const phases=['local','splice','burst','range'];

// Rank verified parents only. A weaker measured prefix can still win later.
function checkpoints(turns){
  return turns.map((t,j)=>{
    if(j<2||j>5||!turns[j+1])return null;
    const hp=Math.min(...t.rows.map(r=>r.hp/r.maxHp));
    const locked=t.rows.reduce((n,r)=>n+r.cd.filter(cd=>cd>t.t+2).length+
      Number(r.next>t.t+2),0);
    return [t.total,turns[j+1].start,Math.round(hp*100),-locked];
  });
}
function frontier(choices,j){
  const list=choices.filter(c=>c.points[j]);
  return list.filter(c=>!list.some(d=>{
    const a=c.points[j],b=d.points[j];
    return b.every((v,i)=>v>=a[i])&&b.some((v,i)=>v>a[i]);
  }));
}
function diversify(choices,anchors,focus,stream){
  const fronts=[2,3,4,5].map(j=>frontier(choices,j));
  // Keep two lanes from the original policy. Rotate checkpoint and objective
  // to avoid always taking the same damage leader from each front.
  const start=focus>=2&&focus<=5?focus-2:stream%4;
  const chosen=anchors.slice(0,2);
  for(let i=0;i<4&&chosen.length<4;i++){
    const k=(start+i)%4,axis=1+(stream+i)%3;
    const pool=fronts[k].filter(c=>!chosen.includes(c));
    pool.sort((a,b)=>b.points[k+2][axis]-a.points[k+2][axis]||b.total-a.total);
    if(pool.length)chosen.push(pool[0]);
  }
  for(const c of anchors)if(chosen.length<4&&!chosen.includes(c))chosen.push(c);
  anchors.splice(0,anchors.length,...chosen);
  return fronts.map(f=>f.length);
}

// Rolling evidence is scoped exactly like trend. Only full replay gains count
// as improvements. Cap historical influence and reserve exploration for each phase.
function weights(history,stale){
  return phases.map((name,i)=>{
    const {tried=0,verified=0,wins=0}=history[name]||{};
    const base=stale<2?[4,3,2,1]:[1,3,3,3];
    return base[i]+Math.min(4,Math.round((verified+4*wins)*4096/(tried+4096)));
  });
}
function schedule(weights){
  const owed=weights.map(()=>0),sum=weights.reduce((a,b)=>a+b,0);
  return Array.from({length:sum},()=>{
    weights.forEach((w,i)=>owed[i]+=w);
    const i=owed.indexOf(Math.max(...owed));
    owed[i]-=sum;
    return phases[i];
  });
}
function collect(rows){
  const out={};
  for(const r of rows)for(const [name,x] of Object.entries(r.byPhase||{})){
    const y=out[name]??={tried:0,computed:0,verified:0,wins:0};
    for(const key of Object.keys(y))y[key]+=x[key];
  }
  return out;
}
function learn(history,counts){
  for(const [name,x] of Object.entries(counts)){
    const old=history[name]||{};
    history[name]=Object.fromEntries(Object.entries(x).map(([k,v])=>[k,v+(old[k]||0)*0.875]));
  }
  return history;
}

function signals(impacts,kill=0){
  // A shorter kill outranks extra damage. Unchanged kill turns are omitted
  // from impacts, and a lost kill is encoded as zero.
  const delta=x=>((x.kill??kill)||99)-(kill||99);
  const rank=(a,b)=>delta(a)-delta(b)||b.net-a.net;
  const up=impacts.filter(x=>delta(x)<0||(!delta(x)&&x.net>0)).sort(rank)[0];
  const risk=impacts.filter(x=>delta(x)>0||(!delta(x)&&x.net<0)).sort(rank).at(-1);
  const trade=impacts.filter(x=>!delta(x)&&x.net<=0&&x.sp>0).sort((a,b)=>b.net/b.sp-a.net/a.sp)[0];
  const short=x=>x&&{turn:x.turn,actor:x.actor,edit:x.edit,to:x.to,net:x.net,sp:x.sp,kill:x.kill};
  return {up:short(up),risk:short(risk),trade:short(trade)};
}
module.exports={phases,checkpoints,frontier,diversify,weights,schedule,collect,learn,signals};

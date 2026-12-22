'use strict';
const {json,check}=require('./catalog.cjs');
const {inputKey,exact}=require('./store.cjs');
const {rows}=require('./solve.cjs');
const {screenScore,replay}=require('./replay.cjs');
const {variants,valid,pressure}=require('./constraint.cjs');

// One change at a time. Preserve Diana's deployment and the two ETs' order.
function* changes(p,turn,j,search){
  const [hero,pos,order,acts]=turn;
  const active=order.filter(i=>acts[i]>=0),seq=order.filter(i=>i!==8);
  function edit(kind,i,value,k,index,to){
    const row=structuredClone(turn);
    row[k][index]=to;
    return {kind,i,value,row};
  }
  for(const i of active){
    const a=acts[i],s=a>>2;
    if(p.route16&&i===2&&s===3)continue;
    if(a&3)yield edit('burst',i,0,3,i,a&~3);
    if(a)yield edit('skill',i,0,3,i,0);
    if(!search)continue;
    if((a&3)<p.units[i].skills[s-1]?.max)yield edit('burst',i,(a&3)+1,3,i,a+1);
    for(let n=1;n<=p.units[i].skills.length;n++){
      if(s===n||p.route16&&i===2&&n===3)continue;
      yield edit('skill',i,n,3,i,n*4);
    }
  }
  if(hero){
    const row=structuredClone(turn);
    row[0]=search&&[1,4].includes(hero)?5-hero:0;
    yield {kind:'hero',i:-1,value:row[0],row};
  }
  for(let h=1;h<seq.length;h++){
    const row=structuredClone(turn),q=seq.slice(),i=q[h];
    [q[h-1],q[h]]=[q[h],q[h-1]];
    if(order.includes(8))q.splice(q.indexOf(5)+1,0,8);
    row[2]=q;
    yield {kind:'order',i,value:seq[h-1]+1,row};
  }
  for(const [n,i] of active.entries()){
    for(const other of active.slice(n+1,search?undefined:n+2)){
      const change=edit('position',i,pos[other],1,i,pos[other]);
      change.row[1][other]=pos[i];
      yield change;
    }
  }
  if(search)for(let cell=0;cell<25;cell++){
    // Interleave actors so even a small per-turn budget visits different slots.
    for(const i of active){
      const to=(cell+pos[i]+1+j)%25;
      if(!pos.includes(to))yield edit('position',i,to,1,i,to);
    }
  }
}

// The target is measured before the enemy tick, including at intermediate turns.
function point(v,j,goal){
  const t=v.turns[j]??v.turns.at(-1);
  const trigger=goal.protect&&pressure(v,goal.protect);
  return {turn:t.t,damage:t.total-t.secondTick,round:t.roundDamage-t.secondTick,sp:t.start-t.spent,links:t.links,
    ...(goal.start!==undefined?{start:t.start}:{}),
    ...(goal.protect?{purged:!!trigger?.purged&&trigger.turn<goal.turn}:{})};
}
function deficit(x,goal){
  const missing={};
  if(x.purged)missing.protect=1;
  for(const k of ['damage','round','sp','links','start']){
    if(k==='damage'&&goal.faster&&x.kill&&x.kill<goal.turn)continue;
    if(goal[k]&&k!=='damage'&&x.turn!==goal.turn)missing[k]=goal[k];
    else if(x[k]<goal[k])missing[k]=goal[k]-x[k];
  }
  return missing;
}
function rank(x,goal){
  const gap=deficit(x,goal);
  return Object.keys(gap).reduce((n,k)=>n+(k==='protect'?1:gap[k]/goal[k]),0);
}
function screen(e,k,turns,j,goal){
  const x=rows(k,turns),z=k.evaluate(x,true);
  if(!z||z.invalid||z.debt||z.death||(z.kill&&z.kill%2!==1)||
    (!e.fixed&&z.openingGauge<1000&&!(z.kill&&z.kill<7)))return;
  const total=screenScore(z,turns.length*2-1);
  if(e.fixed)return {...point(e.T.simulate(k.restore(x)),j,goal),total,kill:z.kill};
  const h=Math.min(j,z.trace.length-1),t=z.trace[h];
  return {turn:t.t,damage:t.sum-t.enemyTick,round:t.damage-t.enemyTick,sp:t.start-t.spend,
    links:t.links-(z.trace[h-1]?.links??0),total,kill:z.kill,
    ...(goal.start!==undefined?{start:t.start}:{}),
    ...(goal.protect?{purged:z.trace.some(r=>r.dispel?.u<goal.turn&&!!(r.dispel.mask&(1<<(goal.protect-1))))}:{})};
}
function compare(a,b){
  return a.loss-b.loss||(a.kill||99)-(b.kill||99)||b.total-a.total;
}
// Work backwards from the burst. Keep a second route with spare SP for the
// suffix. Always resimulate from T1: moving a buff can change the suffix itself.
function search({e,excluded},p,data,goal,budget,focus){
  const configs=variants(e,p,data).map(a=>({...a,k:e.prepare(a.p)}));
  const j=goal.turn>>1,seen=new Set(),top=[];
  let computed=0;
  function consider(turns){
    let node;
    for(const config of configs){
      if(computed>=budget)break;
      const key=exact(config.base,turns);
      if(seen.has(key)||excluded.has(key))continue;
      seen.add(key);
      if(turns!==data.turns||config.data!==data)computed++;
      const x=screen(e,config.k,turns,j,goal);
      if(!x)continue;
      const next={config,turns,...x,loss:rank(x,goal)};
      if(!node||compare(next,node)<0)node=next;
    }
    if(node)top.push(node);
    return node;
  }
  const base=consider(data.turns);
  if(!base)return;
  let beam=[base];
  for(let h=j;h>=0;h--){
    // Give the sensitive turn three shares without changing the final goal.
    const bonus=focus===undefined?0:2;
    const end=Math.ceil(budget*(j-h+1+(2*h+1<=focus?bonus:0))/(j+1+bonus));
    const menus=beam.map(b=>changes(p,b.turns[h],h,true));
    let more=true;
    while(computed<end&&more){
      more=false;
      for(const [i,menu] of menus.entries()){
        const edit=menu.next().value;
        if(!edit||computed>=end)continue;
        more=true;
        const turns=beam[i].turns.slice();
        turns[h]=edit.row;
        const candidate=consider(turns);
        // A larger burst can be unaffordable in isolation. Work backwards
        // through earlier casts to pay for it before discarding the suffix.
        if(!candidate&&edit.kind==='burst'&&edit.value>0){
          for(let t=h-1;t>=0&&computed<end;t--){
            const donor=turns[t][3].findIndex(a=>a>0&&(a&3));
            if(donor<0)continue;
            const paid=turns.slice();
            paid[t]=structuredClone(turns[t]);
            paid[t][3][donor]--;
            if(consider(paid))break;
          }
        }
      }
    }
    top.sort(compare);
    const spare=top.reduce((a,b)=>b.sp>a.sp?b:a);
    beam=[...new Set([top[0],spare,top[1]].filter(Boolean))];
    top.length=Math.min(top.length,12);
  }
  // A fast score alone is never a result. Reject even an equal-total mismatch
  // in target-turn damage, chain, SP or the round-trip input.
  for(const x of [...top,base]){
    const d={...x.config.data,turns:x.turns},q=e.validateNew(e.decode(d));
    const encoded=e.encode(q);
    if(inputKey(encoded)!==x.config.base||json(encoded.turns)!==json(d.turns))continue;
    const v=e.T.simulate(q),at=point(v,j,goal);
    if(!valid(e,v,d.turns.length)||x.kill!==v.kill||x.total!==v.total-v.turns.at(-1).secondTick||
       Object.keys(at).some(key=>x[key]!==at[key]))continue;
    replay(e,q,v);
    return {data:d,v,at,computed,total:x.total,kill:v.kill,missing:deficit(x,goal)};
  }
  throw Error('起點與完整重播不一致');
}
module.exports={changes,point,search};

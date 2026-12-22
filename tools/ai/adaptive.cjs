'use strict';
const {json,hash}=require('./catalog.cjs');
const {inputKey}=require('./store.cjs');
const {checkpoints,phases}=require('./strategy.cjs');

// Only for allocating search effort among verified parents. Never prune an
// unseen candidate just because its damage or an observed trace is the same.
function observe(e,c){
  const p=e.validateNew(e.decode(c.data)),v=e.T.simulate(p);
  const turns=v.turns.map(t=>[t.start,t.spent,t.end,t.roundDamage,t.links,t.gauge,t.heroStatus,
    t.boss,t.clear,t.purged,t.rows.map(r=>[r.i,r.hp,r.shield,r.cd,r.purged,r.pressureCount,
      r.live,r.auras?.map(a=>[a.skill,a.targets,a.end])])]);
  const state=hash([inputKey(c.data),c.data.turns.map(t=>[t[0],t[3]]),turns]);
  return {id:c.id,total:c.total,state,points:checkpoints(v.turns),damage:c.meta.damage,sp:v.turns.map(t=>t.start-t.spent),
    life:Math.min(...v.turns.flatMap(t=>t.rows.map(r=>Math.min(r.hp,r.hpAfterHit??r.hp)/r.maxHp))),
    roster:c.data.units.map(u=>u[0]),turns:c.data.turns};
}
function fragments(a,pool,focus){
  const list=[],seen=new Set();
  for(const b of pool){
    if(b.state===a.state||b.turns.length!==a.turns.length||b.roster.length!==a.roster.length)continue;
    const same=json(a.roster)===json(b.roster);
    for(let j=0;j<a.turns.length;j++){
      let gain=0,sp=0;
      for(let end=j;end<Math.min(j+3,a.damage.length,b.damage.length);end++){
        gain+=b.damage[end]-a.damage[end];
        sp=Math.max(sp,b.sp[end]-a.sp[end]);
        if(gain<=0&&!sp)continue;
        const cols=same?[0,1,2,3]:[1,2];
        const edits=[];
        for(let i=j;i<=end;i++){
          const from=b.turns[i],to=a.turns[i];
          for(const col of cols){
            // The prepared evaluator fixes ET cast and arrival, including
            // inactive positions. Do not splice a different timeline into it.
            if((from[3][8]<0)!==(to[3][8]<0)||
              ((from[3][2]>>2)===3)!==((to[3][2]>>2)===3))continue;
            if(json(from[col])!==json(to[col]))edits.push([i,col,from[col]]);
          }
        }
        if(!edits.length)continue;
        const key=json(edits);
        if(seen.has(key))continue;
        seen.add(key);
        list.push({source:b.id,edits,gain,sp,j,end,focused:focus>=j&&focus<=end});
      }
    }
  }
  // Reserve space for cheaper SP schedules even when a late burst is larger.
  const ranked=list.sort((x,y)=>+y.focused-+x.focused||y.gain-x.gain||x.edits.length-y.edits.length);
  const cheap=list.filter(x=>x.sp>0).sort((x,y)=>y.sp-x.sp||y.gain-x.gain);
  return [...new Set([...ranked.slice(0,24),...cheap.slice(0,12)])];
}

function choosePhase(s,offset){
  const next=(offset+Math.floor(s.stale/8))%phases.length;
  if(s.phase!==undefined&&s.phase!==next)s.switches++;
  s.phase=next;
  return phases[next];
}
function graft(turns,pieces,rand,index){
  if(!pieces.length)return;
  const piece=pieces[index??rand(pieces.length)];
  const partial=index===undefined&&rand(3)===0;
  const col=partial?piece.edits[rand(piece.edits.length)][1]:null;
  for(const [i,k,value] of piece.edits)if(col===null||k===col)turns[i][k]=Array.isArray(value)?value.slice():value;
  return piece;
}
// Transfer burst investment across turns, often freeing SP before T13.
function transfer(turns,p,rand,focus){
  const up=[],down=[];
  for(const [j,[,,,a]] of turns.entries()){
    for(let i=0;i<8;i++){
      const cap=p.units[i].skills[(a[i]>>2)-1]?.max;
      if(!cap)continue;
      if(a[i]&3)down.push([j,i]);
      if((a[i]&3)<cap)up.push([j,i]);
    }
  }
  const preferred=up.filter(([j])=>j===focus);
  const dest=preferred.length?preferred:up;
  if(!dest.length)return;
  const [j,i]=dest[rand(dest.length)],eligible=down.filter(([t,u])=>t<=j&&(j!==t||i!==u));
  if(!eligible.length)return;
  const [t,u]=eligible[rand(eligible.length)];
  turns[t][3][u]--;
  turns[j][3][i]++;
}
module.exports={observe,fragments,choosePhase,graft,transfer,phases};

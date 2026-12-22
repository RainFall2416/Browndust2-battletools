'use strict';
const {check,json}=require('./catalog.cjs');
const {inputKey,exact}=require('./store.cjs');
const {better}=require('./records.cjs');
const {complete,replay}=require('./replay.cjs');

// Only independent pre-battle switches supported by the season codec. Never
// remove arbitrary fx: other potentials can also change cost, range or cooldown.
function switches(p,data){
  const s=p.units[2]?.skills[2];
  if(!p.route16||s?.skinId!=='Diana_3'||s.level!==5||!s.potential||typeof data.shield!=='boolean')return [];
  const cast=data.turns.findIndex(t=>(t[3][2]>>2)===3);
  return cast<0?[]:[{key:'shield',slot:3,actor:p.units[2].name,skill:s.skinId,effect:'自身防護罩',cast:2*cast+1}];
}
function variants(e,p,data,options=switches(p,data)){
  const list=[{p,data,base:inputKey(data),settings:Object.fromEntries(options.map(({key})=>[key,data[key]]))}];
  for(const {key} of options){
    for(const a of list.slice()){
      const d={...a.data,[key]:!a.data[key]},q=e.validateNew(e.decode(d)),back=e.encode(q),base=inputKey(d);
      check(inputKey(back)===base&&json(back.turns)===json(d.turns),'戰前開關改寫了其他輸入');
      list.push({p:q,data:d,base,settings:{...a.settings,[key]:d[key]}});
    }
  }
  return list;
}
function edits(p,before,after){
  const changed=switches(p,after).filter(({key})=>before[key]!==after[key]);
  return changed.length?{effects:Object.fromEntries(changed.map(({key})=>[key,after[key]]))}:{};
}
function valid(e,v,n){
  return (e.fixed||v.native16)&&(!v.kill||v.kill%2===1)&&complete(v,n);
}
function failure(v){
  for(const t of v.turns){
    if(t.problems.length)return t.problems[0].replace(/^(?!T\d)/,'T'+t.t+' ').slice(0,80);
    if(t.rows.some(r=>!r.hp||r.hpAfterHit===0)||t.arrival?.hp===0)return 'T'+t.t+' 陣亡';
  }
  return '未通過專項模擬';
}
// The enemy checks each actor separately. Only pressureCount is measured
// after the hit; counting the UI's live effects would include expired shields.
function pressure(v,slot){
  for(const t of v.turns){
    const r=t.rows.find(x=>x.i===slot-1);
    if(r?.pressureCount!=null&&t.clear>0)
      return {turn:t.t+1,boss:t.boss,count:r.pressureCount,limit:t.clear,purged:r.pressureCount>=t.clear};
  }
}
function diagnose({e,p,c,v:original,excluded},o){
  const options=switches(p,c.data).filter(x=>!o.slot||o.slot===x.slot);
  const turn=o.turn??(original.kill||c.target),slot=o.protect??options[0]?.slot;
  const trials=[],runs=[];
  for(const {p:q,data,base,settings} of variants(e,p,c.data,options)){
    const row={settings};
    trials.push(row);
    if(excluded.has(exact(base,data.turns))){row.excluded=true;continue}
    const v=q===p?original:e.T.simulate(q),t=v.turns[turn>>1],trigger=slot&&pressure(v,slot);
    if(!e.fixed&&!v.native16){row.blocked='專項引擎不支援';continue}
    runs.push({row,v});
    if(trigger)row.trigger=trigger;
    if(t)Object.assign(row,{start:t.start,need:t.spent});
    if(!valid(e,v,data.turns.length)){row.blocked=failure(v);continue}
    if(q!==p)replay(e,q,v);
    const protectedLoss=o.protect&&trigger?.purged&&trigger.turn<turn;
    Object.assign(row,{kill:v.kill,total:v.total-v.turns.at(-1).secondTick,
      met:!!t&&t.start>=(o.start??0)&&!protectedLoss});
  }
  // Report the first changed payment, with the actual source of the retained
  // discount. A threshold crossing alone does not imply a downstream loss.
  if(slot&&runs.length>1){
    for(let j=0;j<c.data.turns.length;j++){
      const ts=runs.map(({v})=>v.turns[j]);
      if(ts.some(t=>!t||t.blocked))break;
      const actors=ts.map(t=>t.rows.find(r=>r.i===slot-1));
      if(actors.some(r=>!r)||actors.every(r=>r.cut===actors[0].cut))continue;
      for(const [i,{row}] of runs.entries()){
        const a=actors[i],buff=a.cut&&a.opening.find(b=>b.effects.some(x=>x.kind==='cost'));
        row.payment={turn:ts[i].t,spent:ts[i].spent,cut:a.cut,...(buff?{source:[buff.start,buff.source,buff.skill]}:{})};
      }
      break;
    }
  }
  const feasible=trials.filter(x=>x.met);
  const best=feasible.reduce((a,b)=>!a||better(b.kill,b.total,a.kill,a.total)?b:a,null);
  return {goal:{turn,start:o.start,protect:o.protect},options,tested:runs.length,
    verified:trials.filter(x=>x.total!==undefined).length,met:!!best,best:best?.settings,
    required:!!best&&feasible.length===1&&runs.length===trials.length&&runs.length>1,trials};
}
module.exports={switches,variants,edits,valid,failure,pressure,diagnose};

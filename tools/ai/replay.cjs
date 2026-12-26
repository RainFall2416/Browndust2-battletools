'use strict';
const water=require('./water-season.cjs');
const {isDeepStrictEqual:equal}=require('node:util');
const {check,json}=require('./catalog.cjs');
const {exact,inputKey,goal}=require('./store.cjs');
function simulate(e,p){
  const v=e.T.simulate(p);
  check((e.fixed||v.native16)&&!v.errors&&v.turns.length===(v.kill?(v.kill+1)/2:p.rounds.length)&&!v.turns.some(t=>t.blocked),'未通過模擬引擎');
  return {v,total:v.total-v.turns.at(-1).secondTick};
}
function replay(e,p,v){
  const saved=e.T.recorded(p);
  const q=e.T.clean(JSON.parse(json(saved)));
  const again=simulate(e,q).v;
  const ledger=x=>x.turns.map(t=>[t.start,t.spent,t.end,t.total,t.roundDamage,t.secondTick,t.phase,t.element,t.entities,t.rows.map(r=>[r.hp,r.shield,r.links,r.purged,r.parts])]);
  check(again.kill===v.kill&&again.total===v.total&&equal(ledger(again),ledger(v)),'重播結果不符');
  return saved;
}
function verifyPlan(e,c,m){
  const p=e.decode(c.data);
  if(c.rule===m.rule)e.validateNew(p);
  const back=e.encode(p);
  check(exact(inputKey(back),back.turns)===c.exact,'輸入往返不符');
  const {v,total}=simulate(e,p);
  check(total===c.total&&v.kill===c.kill&&c.target===p.rounds.length*2-1&&c.needed===goal(m,c.target)
    && equal(v.turns.map(t=>t.roundDamage),c.meta.damage),'逐輪或結算不符');
  return {p,v,saved:replay(e,p,v)};
}
function screenScore(z,target){
  if(z.kill&&z.kill<target)return z.total;
  if(target===water.short)return z.d13;
  // Water's raw T15 sum includes the enemy pulse after the last allied
  // action. Fixed scripts already expose the allied total and have no trace.
  return z.total-(z.trace?.at(-1)?.enemyTick??0);
}
function complete(v,n){
  return !v.errors&&v.turns.length===(v.kill?(v.kill+1)/2:n)&&v.turns.every(t=>!t.blocked&&
    t.start>=t.spent&&t.start<=30&&t.end<=30&&t.end>=0&&t.arrival?.hp!==0&&
    t.rows.every(r=>r.hp&&r.hpAfterHit!==0));
}
module.exports={simulate,replay,verifyPlan,screenScore,complete};

'use strict';
// Reproduction keeps the original horizon and ET schedule. Score and validate
// only the played prefix, through the killing ally turn (never the enemy tick).
function solverFinish(v,p){
  if(!v.kill||v.kill>=2*p.rounds.length-1||v.kill%2!==1)return v;
  const turns=v.turns.slice(0,(v.kill+1)/2),last=turns.at(-1);
  if(last?.t!==v.kill||last.total-last.secondTick<p.hp)return {...v,errors:v.errors||1};
  return {...v,turns,total:last.total,errors:turns.reduce((n,t)=>n+t.problems.length,0)};
}
if(typeof module!=='undefined')module.exports=solverFinish;

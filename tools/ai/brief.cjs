'use strict';
// The brief view is a projection. It never feeds the solver or changes scoring.
function hunt(r){
  const {best,computed,screened,verified,duplicates,hits,blocked,won,record,tier,gap}=r;
  return {tier,development:r.development,teams:r.teams,aim:r.aim,met:r.met,kill:r.kill,gear:r.gear,loadout:r.loadout,best,batchGap:gap,gap:r.trend.gap,stale:r.trend.stale,improved:r.trend.improved,
    computed,screened,verified,duplicates,hits,blocked,perSec:r.efficiency.perSec,waitMs:r.db.waitMs,won,record};
}
function decision(l){
  if(!l.running||l.stopping)return l.error?'inspect':'stopped';
  const stale=l.trend?.stale??0;
  if(!l.interval||stale<2*l.interval)return 'monitor';
  if(['cause','reverse','explore'].includes(l.state))return 'monitor';
  if(l.tactic?.fit)return 'evolve';
  if(l.tactic?.team)return 'mix';
  return l.tactic?.blocked?'constraint':'explore';
}
function status(s){
  const {season,current,expired,pending,pageRetry}=s;
  return {season,current,expired,pending,pageRetry,loops:s.loops.map(l=>{
    const {target,running,state,batches,computed,busyRetries,error,tactic:t}=l;
    return {target,aim:l.aim,kill:l.kill,objective:l.objective,running,state,workers:l.workers,cpu:l.cpu,cpuPct:l.last?.cpuPct,waitPct:l.last?.waitPct,gear:l.gear,loadout:l.loadout,batches,computed,busyRetries,error,stale:l.trend?.stale,
      gap:l.trend?.gap,best:l.last?.best,perSec:l.last?.perSec,next:decision(l),
      tactic:t&&{cycle:t.cycle,stage:t.stage,focus:t.focus,why:t.reason,risk:t.risk,blocked:t.blocked,
        seed:t.seed,reverse:t.reverse,team:t.team,fit:t.fit,valid:t.valid,interaction:t.synergy?.interaction}};
  })};
}
module.exports={hunt,status,decision};

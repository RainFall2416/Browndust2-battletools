'use strict';
function due(trend,interval){
  return interval>0&&!trend.improved&&trend.stale>0&&trend.stale%interval===0;
}

// Only compact decisions cross the controller boundary. Each stage runs
// in a fresh child, with the same season, target and replay grade checks.
function intervene(info,run,stop){
  const n=info.rounds??0;
  info.rounds=n+1;
  const summary=info.tactic={cycle:info.cycle};
  const budget=Math.min(1200,Math.floor(info.budget/2));
  function step(cmd,...args){
    summary.stage=cmd;
    return run(cmd,...args);
  }
  const anchor=n%2?info.last.best:info.leader;
  const cause=step('cause','--limit',6,...(anchor?['--id',anchor]:[]));
  const list=cause.top;
  const {up,risk,trade}=cause.signals??require('./strategy.cjs').signals(list);
  const impact=up??(n%2===0?trade:null)??list[n%Math.max(1,list.length)];
  summary.reason=up?'gain':impact&&impact===trade?'sp':'sensitive';
  summary.risk=risk?.turn;
  summary.blocked=cause.blocked?.[0]?.[0];
  const focus=impact?.turn??info.turn;
  Object.assign(summary,{seed:cause.seed,focus,net:impact?.net});
  if(stop())return;
  const r=step('reverse','--id',cause.seed,'--focus',focus,'--budget',budget);
  Object.assign(summary,{reverse:r.id,met:r.met,computed:r.computed});
  if(stop())return;
  const pairs=['4,5','3,4','5,7','2,5','1,4','4,8'];
  const slots=pairs[n%pairs.length];
  const offsets=info.offsets??={};
  const offset=offsets[slots]??0;
  summary.slots=slots;
  let pool;
  try{
    pool=step('explore','--id',r.id,'--slots',slots,'--turn',focus,'--limit',2,
      '--offset',offset,'--budget',Math.min(320,Math.floor(budget/2)));
  }catch(e){
    if(!e.message.includes('此範圍沒有其他陣容'))throw e;
    pool={available:0,results:[]};
  }
  offsets[slots]=offset+2<pool.available?offset+2:0;
  const valid=pool.results.filter(x=>x.id);
  const best=valid[0];
  const local=valid.find(x=>x.focus?.[0]>0);
  summary.computed+=valid.reduce((s,x)=>s+x.computed,0);
  Object.assign(summary,{stage:'done',verified:valid.length,team:best?.id});
  if(stop())return;
  const seeds=[...new Set([r.id,best?.id,local?.id].filter(Boolean))];
  return ['--turn',focus,'--seeds',seeds.join(',')];
}
module.exports={due,intervene};

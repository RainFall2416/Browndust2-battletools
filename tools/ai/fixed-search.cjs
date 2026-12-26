'use strict';
const {check}=require('./catalog.cjs');
const {best,seed,engine,goal}=require('./store.cjs');
const {inspect,resolve}=require('./gear.cjs');
const inv=require('./inventory.cjs');
const {number}=require('./archive.cjs');

function selection(ctx,target,record,gear,requested=[]){
  const {db,m}=ctx;
  goal(m,target);
  const first=requested.length?seed(db,requested[0]):undefined;
  const {mode,tier,bound}=resolve(ctx,target,record,gear,first);
  const filters={target,et:0,crit:+m.event.template.allCrit,tier};
  const prepared=inv.automatic(mode)?inv.prepare(ctx,filters,mode):0;
  const id=first?.id??bound?.id??best(db,m,filters)[0]?.id;
  check(id,'該配裝沒有可重播的種子');
  const leader=seed(db,id);
  if(ctx.group)check(db.prepare('SELECT 1 FROM usable_rank WHERE pool=? AND uid=?').get(ctx.group,id),'配裝不同組');
  const grades=c=>require('./competition.cjs').grades(m,c.data);
  if(bound)check(grades(bound)===grades(leader),'須鎖定同級配裝');
  if(inv.automatic(mode))check(db.prepare('SELECT 1 FROM inventory_plan WHERE mode=? AND uid=?').get(mode,id),'種子與件數不符');
  return {leader,tier,gear:mode,prepared,lock:grades(leader)};
}
async function hunt(ctx,{target=ctx.m.target,aim,workers=2,budget=1000,gear,seeds=[],random=require('node:crypto').randomInt(0x100000000),et,group,turn,groups,phase}){
  check(!et&&!groups&&!phase&&!turn&&seeds.length<=1,'固定劇本只接受一個起點，不支援 ET 或水王專用策略');
  check(budget>=8&&budget<=2000000,'budget 8～2000000');
  const started=performance.now(),{db,m}=ctx;
  ctx.group=group;
  const record=require('./competition.cjs').record(ctx,target,group);
  const pool=selection(ctx,target,record,gear,seeds),{leader,tier,lock,prepared}=pool;
  const trend=require('./trend.cjs').begin(db,{target,et:0,tier,grades:lock},leader);
  const stats={};
  const results=await require('./solve.cjs').solve(ctx,{seeds:[leader.id],budget,mode:'auto',gear:pool.gear,
    parallel:true,aim,random,workers,stats});
  const sum=k=>results.reduce((n,r)=>n+r[k],0);
  const hits=sum('hits'),blocked=sum('blocked'),computed=sum('computed')-hits-blocked,r=results[0],c=seed(db,r.best),hp=m.event.boss.hp;
  const goal=require('./competition.cjs').threshold(db,record,hp);
  const progress=trend.finish(r);
  progress.gap=Math.max(0,goal-progress.best);
  const win=results.find(x=>x.record);
  return {target,random,workers:results.length,tier,gear:pool.gear,prepared,loadout:inspect(engine(ctx),c,pool.gear),
    best:number(db,c),leader:number(db,leader),trend:progress,computed,duplicates:sum('duplicates'),hits,blocked,
    verified:sum('verified'),screened:sum('screened'),kill:r.kill,over:Math.max(0,r.total-hp),gap:goal-r.total,
    record:win?.record,won:!!win,db:stats,efficiency:{perSec:Math.round(1000*computed/Math.max(1,performance.now()-started))}};
}
module.exports={hunt,selection};

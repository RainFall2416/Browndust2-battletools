'use strict';
const {check}=require('./catalog.cjs');
const {best,seed,engine,goal}=require('./store.cjs');
const {inspect,resolve}=require('./gear.cjs');
const inv=require('./inventory.cjs');
const {number}=require('./archive.cjs');

function groupLeader(db,group,mode){
  const auto=inv.automatic(mode);
  return db.prepare("SELECT uid FROM usable_rank r WHERE pool=? "+
    (auto?"AND EXISTS(SELECT 1 FROM inventory_plan i WHERE i.uid=r.uid AND i.mode=?) ":"")+
    "ORDER BY nullif(kill,0) ASC NULLS LAST,total DESC,serial LIMIT 1")
    .get(group,...(auto?[mode]:[]))?.uid;
}
function selection(ctx,target,record,gear,requested=[]){
  const {db,m}=ctx;
  goal(m,target);
  const first=requested.length?seed(db,requested[0]):undefined;
  const {mode,tier,bound}=resolve(ctx,target,record,gear,first);
  const filters={target,et:0,crit:+m.event.template.allCrit,tier};
  const prepared=inv.automatic(mode)?inv.prepare(ctx,filters,mode):0;
  const group=ctx.group??(bound&&db.prepare('SELECT pool FROM usable_rank WHERE uid=?').get(bound.id)?.pool);
  const id=first?.id??(group?groupLeader(db,group,mode):bound?.id??best(db,m,filters)[0]?.id);
  check(id,'該配裝沒有可重播的種子');
  const leader=seed(db,id);
  if(ctx.group)check(db.prepare('SELECT 1 FROM usable_rank WHERE pool=? AND uid=?').get(ctx.group,id),'配裝不同組');
  const grades=c=>require('./competition.cjs').grades(m,c.data);
  if(bound)check(grades(bound)===grades(leader),'須鎖定同級配裝');
  if(inv.automatic(mode))check(db.prepare('SELECT 1 FROM inventory_plan WHERE mode=? AND uid=?').get(mode,id),'種子與件數不符');
  return {leader,tier,gear:mode,prepared,lock:grades(leader)};
}
async function hunt(ctx,{target=ctx.m.target,aim,workers=2,budget=1000,develop,gear,seeds=[],random=require('node:crypto').randomInt(0x100000000),et,group,turn,groups,phase}){
  check(!et&&!phase&&!turn&&seeds.length<=4&&(groups===undefined||!seeds.length&&groups>=1&&groups<=4),
    '同級起點最多四隊，groups 與 seeds 擇一，不支援 ET 或水王專用策略');
  check(budget>=8&&budget<=2000000,'budget 8～2000000');
  check(develop===undefined||!seeds.length&&develop>=2&&develop<=896&&budget>=develop+8,
    'develop 須為 2～896 並保留至少 8 次排軸預算，不與 seeds 並用');
  check(random<=0xffffffff&&workers>=1&&workers<=24,'請核對 random 和 workers');
  const started=performance.now(),{db,m}=ctx;
  ctx.group=group;
  const record=require('./competition.cjs').record(ctx,target,group);
  const pool=selection(ctx,target,record,gear,seeds),{leader,tier,lock,prepared}=pool;
  const trend=require('./trend.cjs').begin(db,{target,et:0,tier,grades:lock},leader);
  let development,start=leader;
  if(develop){
    development=require('./evolve.cjs').develop(ctx,leader.id,develop,random);
    budget-=development.computed;
    const groupId=db.prepare('SELECT pool FROM usable_rank WHERE uid=?').get(leader.id).pool;
    start=seed(db,groupLeader(db,groupId,pool.gear));
  }
  const list=seeds.length?seeds.map(id=>seed(db,id)):
    require('./evolve.cjs').frontier(ctx,start,Math.min(groups??(budget>=64?4:1),Math.floor(budget/8)),pool.gear,trend.stale);
  const rank=db.prepare('SELECT pool FROM usable_rank WHERE uid=?');
  const groupId=rank.get(leader.id)?.pool;
  for(const c of list){
    check(groupId&&rank.get(c.id)?.pool===groupId,'起點需同級同劇本');
    if(inv.automatic(pool.gear))check(db.prepare('SELECT 1 FROM inventory_plan WHERE mode=? AND uid=?').get(pool.gear,c.id),'種子與件數不符');
  }
  check(budget>=8*list.length,'每隊至少分配 8 次');
  const budgets=list.map((_,i)=>Math.floor(budget/list.length)+(i<budget%list.length?1:0));
  const stats={};
  const results=await require('./solve.cjs').solve(ctx,{seeds:list.map(c=>c.id),budgets,budget,mode:'auto',gear:pool.gear,
    parallel:true,aim,random,workers,stats});
  const sum=k=>results.reduce((n,r)=>n+r[k],0);
  const hits=sum('hits'),blocked=sum('blocked'),computed=sum('computed')-hits-blocked,r=results[0],c=seed(db,r.best),hp=m.event.boss.hp;
  const goal=require('./competition.cjs').threshold(db,record,hp);
  const progress=trend.finish(r);
  progress.gap=Math.max(0,goal-progress.best);
  const win=results.find(x=>x.record)??(development?.record?development:undefined);
  const teams=list.map((c,i)=>{
    const jobs=results.filter(r=>r.seed===c.id);
    const score=c=>ctx.discoveryScores?.get(c.id)?.metrics;
    const advantages=require('./discovery.cjs').advantages(score(c),score(start));
    return {id:number(db,c),advantages,budget:budgets[i],computed:jobs.reduce((n,r)=>n+r.computed-r.hits-r.blocked,0),
      verified:jobs.reduce((n,r)=>n+r.verified,0),best:number(db,seed(db,jobs[0].best)),delta:jobs[0].total-c.total};
  });
  return {target,random,development,teams,workers:Math.min(workers,results.length),tier,gear:pool.gear,prepared,loadout:inspect(engine(ctx),c,pool.gear),
    best:number(db,c),leader:number(db,leader),trend:progress,computed,duplicates:sum('duplicates'),hits,blocked,
    verified:sum('verified'),screened:sum('screened'),kill:r.kill,over:Math.max(0,r.total-hp),gap:goal-r.total,
    record:win?.record,won:!!win,db:stats,efficiency:{perSec:Math.round(1000*computed/Math.max(1,performance.now()-started))}};
}
module.exports={hunt,selection};

'use strict';
const water=require('./water-season.cjs');
const {randomInt}=require('node:crypto');
const {check,hash,read}=require('./catalog.cjs');
const {get,engine,seed}=require('./store.cjs');
const {observe,fragments,phases}=require('./adaptive.cjs');
const {solve}=require('./solve.cjs');
const strategy=require('./strategy.cjs');
const {allFilter,allGrades,isAll}=require('./gear.cjs');
const inventory=require('./inventory.cjs');
const version=hash(['./strategy.cjs','./adaptive.cjs','./state.cjs','./hunt.cjs'].map(f=>read(require.resolve(f)))).slice(0,12);

function selection(ctx,et,requested,groups,target,record,readonly=false,gear){
  if(ctx.m.engine==='fixed-v1')return require('./fixed-search.cjs').selection(ctx,target,record,gear,requested);
  const {db,m}=ctx;
  const input=requested.map(id=>seed(db,id));
  const resolved=require('./gear.cjs').resolve(ctx,target,record,gear,input[0]);
  const {bound,mode}=resolved;
  const original=target===water.long?'weapon':'both';
  let tier=resolved.tier;
  const auto=inventory.automatic(mode);
  check(bound||auto||tier==='primary'||tier==='main24'||!m.refinement&&(tier===original||tier==='custom'||mode==='original'),'請選本期預設配裝或同條件原軸');
  const all=mode==='all24';
  const prepared=readonly||bound||all||input.length?0:auto?inventory.prepare(ctx,{target,et},mode):require('./baseline.cjs').prepare(ctx,{target,et,tier});
  const indexed=auto&&inventory.available(db);
  const member=indexed&&db.prepare('SELECT 1 FROM inventory_plan WHERE mode=? AND uid=?');
  if(readonly&&auto&&!gear&&!input.length&&(!indexed||!db.prepare('SELECT 1 FROM inventory_plan i JOIN plan p ON i.uid=p.id WHERE i.mode=? AND p.target=? AND p.et=?').get(mode,target,et)))tier=original;
  const useIndex=auto&&tier===mode;
  check(!useIndex||indexed,'尚無此件數組合，請先啟動自動選種');
  const fits=c=>c.rule===m.rule&&(useIndex?member.get(mode,c.id):c.tier===tier)&&c.target===target&&c.data.allCrit!==false&&
    c.data.units.length===7+et&&(!all||isAll(c.data));
  check(input.every(fits),'請選當期 T'+target+' 同 ET、本期預設配裝、全致命的軸');
  check(new Set(input.map(c=>c.exact)).size===input.length,'種子重複');
  let candidates=db.prepare(`SELECT id,total,kill,exact,json_extract(meta,'$.damage') damage,
    CASE WHEN ? THEN json_extract(data,'$.units') END units FROM plan
    WHERE rule=? AND target=? AND ${useIndex?'id IN (SELECT uid FROM inventory_plan WHERE mode=?)':'tier=?'} AND et=? AND crit=1 ${all?'AND '+allFilter:''}
    AND exact NOT IN (SELECT exact FROM excluded_input) ORDER BY total DESC,rowid`)
    .all(groups||0,m.rule,target,tier,et).map(r=>({...r,damage:JSON.parse(r.damage)}));
  // Include challenge-only replays even when they never entered the leaderboard.
  if(target===water.short)for(const {record} of db.prepare("SELECT record FROM trials_t13 WHERE json_extract(record,'$.exact') NOT IN (SELECT exact FROM excluded_input)").iterate()){
    const c=JSON.parse(record);
    if(fits(c))candidates.push({id:c.id,total:c.total,kill:c.kill,damage:c.damage,exact:c.exact,units:groups&&JSON.stringify(c.data.units)});
  }
  check(candidates.length,'本期無可用種子');
  candidates.sort((a,b)=>(a.kill||99)-(b.kill||99)||b.total-a.total);
  let lock=all?allGrades:undefined;
  if(target===water.long||bound||auto||ctx.group){
    // Resolve the grade view once, not one UNION / trial JSON scan per seed.
    const grades=new Map(db.prepare('SELECT uid id,pool grades FROM ranked').all().map(r=>[r.id,r.grades]));
    const key=id=>grades.get(id);
    lock=ctx.group??key(bound?.id||input[0]?.id||candidates[0].id);
    check(lock&&(!bound||key(bound.id)===lock),'找不到同級原裝');
    check(input.every(c=>key(c.id)===lock),'同回合刷溢傷須固定裝備分數');
    candidates=candidates.filter(c=>key(c.id)===lock);
    check(candidates.length,'查無相同裝備分數的 T15 起點');
  }
  return {candidates,leader:candidates[0],input,tier,lock,prepared,gear:mode};
}
function pool(ctx,et,stream,requested,focus,groups,offset=0,target,record,requestedGear){
  const {db}=ctx;
  const {candidates,leader,input,tier,lock,prepared,gear}=selection(ctx,et,requested,groups,target,record,false,requestedGear);
  const trend=require('./trend.cjs').begin(db,{target,et,tier,grades:lock},leader);
  if(groups)return {...grouped(ctx,candidates,groups,offset,focus,stream),trend,prepared,tier,gear,global:leader.id};
  const selected=new Set([...input.map(c=>c.id),leader.id]);
  const sample=(list,n)=>{
    for(let i=0;i<Math.min(n,list.length);i++)selected.add(list[(stream+i)%list.length].id);
  };
  sample(candidates.filter(c=>c.total===leader.total),8);
  sample(candidates.slice(0,150),6);
  sample(candidates,6);
  const length=(target+1)/2;
  for(let j=0;j<length;j++){
    const byDamage=candidates.slice().sort((a,b)=>(b.damage[j]??0)-(a.damage[j]??0));
    selected.add(byDamage[0].id);
    sample(byDamage.slice(0,16),j===focus?5:1);
  }
  const e=engine(ctx),states=new Map();
  for(const id of selected){
    const c=observe(e,get(db,id));
    if(!states.has(c.state))states.set(c.state,c);
  }
  const choices=[...states.values()];
  const anchors=[];
  const add=c=>{if(c&&!anchors.includes(c))anchors.push(c)};
  const sorted=score=>choices.slice().sort((a,b)=>score(b)-score(a));
  if(requested.length){
    for(const c of choices)if(input.some(x=>x.id===c.id))add(c);
  }else if(trend.stale>=2){
    // Keep the leader available for fragments. Seek different turn, SP and
    // survival profiles instead of giving all lanes to tied damage leaders.
    const j=focus??stream%length;
    const outside=choices.filter(c=>c.total!==leader.total);
    const rotate=list=>{if(list.length)add(list[trend.stale%list.length])};
    rotate(outside);
    add(sorted(c=>c.damage[j]??0)[0]);
    if(trend.strategy==='burst')add(sorted(c=>c.sp[j]??-1)[0]);
    else if(trend.strategy==='range')add(sorted(c=>c.life)[0]);
    else add(sorted(c=>Math.min(...c.sp))[0]);
    for(let i=0;i<choices.length&&anchors.length<4;i++)add(choices[(i+stream)%choices.length]);
  }else{
    add(choices[0]);
    add(sorted(c=>c.total+Math.min(c.sp.at(-1),3)*1e8)[0]);
    const j=focus??stream%length;
    add(sorted(c=>c.damage[j]??0)[0]);
    // Rotate the fourth slot through other neighborhoods even on a long plateau.
    for(let i=0;i<choices.length&&anchors.length<4;i++)add(choices[(i+stream)%choices.length]);
  }
  return {choices,anchors,leader,merged:selected.size-states.size,trend,prepared,tier,gear,global:leader.id};
}
// Keep different rosters in separate competitions. Sample only a few
// replays per roster for SP and survival, keeping the damage leader unconditionally.
function grouped(ctx,candidates,count,offset,focus,stream){
  const byTeam=new Map(),seen=new Set();
  for(const c of candidates){
    if(c.kill||seen.has(c.exact))continue;
    seen.add(c.exact);
    const names=JSON.parse(c.units).map(u=>u[0]);
    const key=JSON.stringify(names.slice().sort());
    if(!byTeam.has(key))byTeam.set(key,{names,rows:[]});
    byTeam.get(key).rows.push(c);
  }
  const teams=[...byTeam.values()].slice(offset,offset+count);
  check(teams.length,'此範圍無符合條件的未擊殺陣容');
  const choices=[],anchors=[],e=engine(ctx);
  let merged=0;
  for(const team of teams){
    const {rows}=team,sample=new Set(rows.slice(0,3));
    for(let j=0;j<7;j++)sample.add(rows.reduce((a,b)=>a.damage[j]>=b.damage[j]?a:b));
    for(let i=0;i<4;i++)sample.add(rows[(i+stream)%rows.length]);
    const unique=new Map();
    for(const r of sample){
      const c=observe(e,get(ctx.db,r.id));
      if(!unique.has(c.state))unique.set(c.state,c);
      else merged++;
    }
    const list=[...unique.values()];
    choices.push(...list);
    const best=score=>list.reduce((a,b)=>score(a)>=score(b)?a:b);
    const selected=new Set([list[0],best(c=>Math.min(...c.sp)),best(c=>c.life)]);
    if(focus!==undefined)selected.add(best(c=>c.damage[focus]));
    team.seeds=[...selected];
    anchors.push(...team.seeds);
  }
  return {choices,anchors,leader:teams[0].rows[0],merged,teams,available:byTeam.size};
}
function split(n,total){
  return Array.from({length:n},(_,i)=>Math.floor(total/n)+(i<total%n?1:0));
}
async function hunt(ctx,o){
  const started=performance.now();
  check(o.phase===undefined||phases.includes(o.phase),'phase 請用 local、splice、burst 或 range');
  const {target:specified,budget=300000,workers=Math.min(require('node:os').availableParallelism(),budget>=40000?4:2),et=2,seeds=[],random=randomInt(0x100000000)}=o;
  if(ctx.m.engine==='fixed-v1')return require('./fixed-search.cjs').hunt(ctx,o);
  const target=specified??(seeds.length?seed(ctx.db,seeds[0]).target:require('./objective.cjs').automatic(ctx).target);
  require('./store.cjs').goal(ctx.m,target);
  ctx.group=o.group;
  const record=require('./competition.cjs').record(ctx,target,o.group);
  check(target!==water.long||!record||record.turn>=water.long||record.pool,'已取得較短回合，停止搜尋 T15 溢傷');
  check(target===water.short||o.groups===undefined,'失敗分組僅適用 T13');
  check(et===1||et===2,'ET 只可為 1 或 2');
  check(random>=0&&random<=0xffffffff&&Number.isInteger(random),'random 超出範圍');
  check(Number.isInteger(workers)&&workers>=1&&workers<=24,'workers 範圍 1～24');
  check(budget>=8&&budget<=2000000&&seeds.length<=8,'總提案 8～2000000，最多 8 條種子');
  check(o.turn===undefined||o.turn%2===1&&o.turn<=target,'請選目標內的奇數回合');
  const focus=o.turn===undefined?undefined:o.turn>>1;
  check(o.groups===undefined?o.offset===undefined:!seeds.length&&o.groups>=1&&o.groups<=4,
    'groups 只可為 1～4，不可與 seeds 並用，offset 需配合 groups');
  const {choices,anchors,leader,merged,teams,available,trend,prepared,tier,gear,global}=pool(ctx,et,random,seeds,focus,o.groups,o.offset,target,record,o.gear);
  const {db}=ctx;
  const label=id=>require('./archive.cjs').number(db,get(db,id));
  const hp=ctx.m.event.boss.hp;
  const goal=require('./competition.cjs').threshold(db,record,hp);

  const fronts=!teams&&!seeds.length?strategy.diversify(choices,anchors,focus,random):undefined;
  const weights=strategy.weights(trend.history,trend.stale);
  const schedule=o.phase?[o.phase]:strategy.schedule(weights);
  const policies=anchors.map((a,i)=>({version,focus,offset:(random+i)%schedule.length,
    schedule,high:trend.high,
    pieces:fragments(a,choices,focus)}));
  const budgets=teams?split(teams.length,budget).flatMap((n,i)=>split(teams[i].seeds.length,n)):split(anchors.length,budget);
  check(budgets.every(n=>n>0),'請提高分組總預算');
  const inspect=id=>require('./gear.cjs').inspect(engine(ctx),seed(db,id),gear);
  for(const a of anchors)inspect(a.id);
  const stats={};
  const results=await solve(ctx,{stats,aim:o.aim,seeds:anchors.map(c=>c.id),mode:'auto',workers,budget,random,policies,budgets,gear});
  const sum=k=>results.reduce((n,r)=>n+r[k],0);
  const best=results[0],hits=sum('hits'),blocked=sum('blocked');
  const improved=results.find(r=>r.verified);
  const groups=teams?.map(({names,rows,seeds})=>{
    const runs=results.filter(r=>seeds.some(c=>c.id===r.seed)),best=runs[0];
    return {core:names.slice(3,5),count:rows.length,seeds:seeds.map(c=>label(c.id)),
      tested:runs.reduce((n,r)=>n+r.computed+r.duplicates,0),
      ...(best?{best:label(best.best),gap:best.gap,gain:best.total-rows[0].total}:{})};
  });
  const counts=strategy.collect(results);
  const progress=trend.finish(best,counts);
  progress.gap=Math.max(0,goal-progress.best);
  const elapsedMs=Math.max(1,Math.round(performance.now()-started));
  const computed=sum('computed')-hits-blocked;
  const efficiency={elapsedMs,perSec:Math.round(computed*1000/elapsedMs),
    verifiedPerMillion:computed?Math.round(sum('verified')*1e6/computed):null,
    fronts,weights:o.phase?undefined:weights,counts};
  return {random,tier,gear,kill:best.kill,loadout:inspect(best.best),leader:label(progress.improved?best.best:global),
    efficiency,prepared:prepared||undefined,trend:progress,db:{locks:stats.locks,waitMs:Math.round(stats.waitMs),maxWaitMs:Math.ceil(stats.maxWaitMs),solveMs:stats.solveMs,cpuMs:stats.cpuMs,workerMs:stats.workerMs},...(target===water.long?{target,baseline:record?.id,over:best.kill?best.total-hp:0,
      anchor:label(best.seed),locked:true}:{}),workers:Math.min(workers,results.length),available,groups,computed,duplicates:sum('duplicates'),merged,
    hits,blocked,probes:sum('probes'),switches:sum('switches'),grafts:sum('grafts'),
    graftValid:sum('graftValid'),screened:sum('screened'),verified:sum('verified'),
    ...(results.some(r=>r.status==='busy'||r.status==='cached')?{idle:results.filter(r=>['busy','cached'].includes(r.status)).length}:{}),
    ...(improved?{changed:[label(improved.seed),label(improved.best)]}:{}),
    best:label(best.best),effects:best.effects,gap:best.kill&&best.kill<(record?.turn??target)?hp-best.total:goal-best.total,
    gain:leader.kill&&leader.kill!==best.kill?0:Math.max(0,best.total-leader.total),
    record:results.find(r=>r.record)?.record,won:results.some(r=>r.won)};
}
module.exports={hunt,selection};

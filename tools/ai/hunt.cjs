'use strict';
const {randomInt}=require('node:crypto');
const {check,hash,read}=require('./catalog.cjs');
const {get,engine}=require('./store.cjs');
const {observe,fragments,phases}=require('./adaptive.cjs');
const {solve}=require('./solve.cjs');
const version=hash(['./adaptive.cjs','./state.cjs','./hunt.cjs'].map(f=>read(require.resolve(f)))).slice(0,12);

function pool(ctx,et,stream,requested,focus){
  const {db,m}=ctx;
  const fits=c=>c.rule===m.rule&&c.tier==='both'&&c.target===13&&c.data.allCrit!==false&&
    c.data.units.length===7+et;
  const input=requested.map(id=>get(db,id));
  check(input.every(fits),'請選當期 T13 同 ET、武器手部 24、全致命的軸');
  check(new Set(input.map(c=>c.exact)).size===input.length,'種子重複');
  const candidates=db.prepare(`SELECT id,total,json_extract(meta,'$.damage') damage FROM plan
    WHERE rule=? AND target=13 AND tier='both' AND et=? AND crit=1 ORDER BY total DESC,rowid`)
    .all(m.rule,et).map(r=>({...r,damage:JSON.parse(r.damage)}));
  // Include challenge-only replays even when they never entered the leaderboard.
  for(const {record} of db.prepare('SELECT record FROM trials_t13').iterate()){
    const c=JSON.parse(record);
    if(fits(c))candidates.push({id:c.id,total:c.total,damage:c.damage});
  }
  check(candidates.length,'本期無可用種子');
  candidates.sort((a,b)=>b.total-a.total);
  const leader=candidates[0];
  const selected=new Set([...input.map(c=>c.id),leader.id]);
  const sample=(list,n)=>{
    for(let i=0;i<Math.min(n,list.length);i++)selected.add(list[(stream+i)%list.length].id);
  };
  sample(candidates.filter(c=>c.total===leader.total),8);
  sample(candidates.slice(0,150),6);
  sample(candidates,6);
  for(let j=0;j<7;j++){
    const byDamage=candidates.slice().sort((a,b)=>b.damage[j]-a.damage[j]);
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
  }else{
    add(sorted(c=>c.total)[0]);
    add(sorted(c=>c.total+Math.min(c.sp[6],3)*1e8)[0]);
    const j=focus??stream%7;
    add(sorted(c=>c.damage[j])[0]);
    // Rotate the fourth slot through other neighborhoods even on a long plateau.
    for(let i=0;i<choices.length&&anchors.length<4;i++)add(choices[(i+stream)%choices.length]);
  }
  return {choices,anchors,leader,merged:selected.size-states.size};
}
async function hunt(ctx,o){
  const {budget=300000,workers=2,et=2,seeds=[],random=randomInt(0x100000000)}=o;
  check(ctx.m.engine==='water-v1','hunt 目前限定 water-v1');
  check(et===1||et===2,'ET 只可為 1 或 2');
  check(budget>=8&&budget<=2000000&&seeds.length<=8,'總提案 8～2000000，最多 8 條種子');
  check(o.turn===undefined||o.turn%2===1&&o.turn<=13,'請選 T1～T13 的奇數回合');
  const focus=o.turn===undefined?undefined:o.turn>>1;
  const {choices,anchors,leader,merged}=pool(ctx,et,random,seeds,focus);
  const {db}=ctx;
  const label=id=>require('./archive.cjs').number(db,get(db,id));
  const gap=ctx.m.event.boss.hp-leader.total;
  if(gap<=0&&get(db,leader.id).kill===13)return {best:label(leader.id),gap,won:true,computed:0};
  const policies=anchors.map((a,i)=>({version,focus,offset:(random+i)%phases.length,
    pieces:fragments(a,choices,focus)}));
  const budgets=anchors.map((_,i)=>Math.floor(budget/anchors.length)+(i<budget%anchors.length?1:0));
  const results=await solve(ctx,{seeds:anchors.map(c=>c.id),mode:'auto',workers,budget,random,policies,budgets});
  const sum=k=>results.reduce((n,r)=>n+r[k],0);
  const best=results[0],hits=sum('hits'),blocked=sum('blocked');
  const improved=results.find(r=>r.verified);
  return {random,computed:sum('computed')-hits-blocked,duplicates:sum('duplicates'),merged,
    hits,blocked,probes:sum('probes'),switches:sum('switches'),grafts:sum('grafts'),
    graftValid:sum('graftValid'),screened:sum('screened'),verified:sum('verified'),
    ...(results.some(r=>r.status==='busy'||r.status==='cached')?{idle:results.filter(r=>['busy','cached'].includes(r.status)).length}:{}),
    ...(improved?{changed:[label(improved.seed),label(improved.best)]}:{}),
    best:label(best.best),gap:best.gap,gain:Math.max(0,gap-best.gap),won:best.won};
}
module.exports={hunt};

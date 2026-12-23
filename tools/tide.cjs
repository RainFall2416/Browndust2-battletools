'use strict';
// Machine interface. stdout is a single bounded JSON value, even for many workers.
const {parseArgs}=require('node:util');
const {open,best,get}=require('./ai/store.cjs');
const {catalog,publish,check,hash}=require('./ai/catalog.cjs');
const inventory=require('./ai/inventory.cjs');
const commands={
  'boss-init':'id','boss-log':'id file','boss-gaps':'id topic','boss-probe':'id file','boss-lock':'id file',
  'boss-team':'id file size budget random allow from',
  loop:'target budget workers batches intervene gear', 'loop-status':'since brief target', 'loop-stop':'target',
  hunt:'target budget workers seeds turn et random groups offset phase brief gear',compare:'seeds',mix:'seeds take budget workers random',
  cause:'id target et turn slot kind limit since brief',
  constraint:'id target et turn start protect since',
  reverse:'id focus target et turn damage round sp links start protect budget since',
  explore:'id target et turn slots limit offset budget since',
  challenge:'target rounds budget random seeds',
  status:'since',best:'target tier et crit limit',solve:'target tier et crit limit seeds workers budget mode random',
  progress:'since',turn:'id turn',skill:'id level potential',gear:'id',boss:'',
  'catalog-add':'version file','season-new':'id version boss benchmark seeds','season-activate':'id'
};
function parse(argv){
  const [cmd='status',...args]=argv;
  check(Object.hasOwn(commands,cmd),'請使用 '+Object.keys(commands).join(' / '));
  const keys=commands[cmd].split(' ').filter(Boolean);
  if(['loop','hunt','best','solve','challenge','reverse','explore'].includes(cmd))keys.push(...inventory.fields);
  if(['reverse','explore'].includes(cmd))keys.push('gear');
  if(!cmd.startsWith('boss-')&&!['catalog-add','season-activate'].includes(cmd))keys.push('season');
  const opts=Object.fromEntries(keys.map(key=>[key,{type:key==='brief'?'boolean':'string'}]));
  const {values,tokens}=parseArgs({args,options:opts,tokens:true});
  check(new Set(tokens.map(t=>t.name)).size===tokens.length,'參數不可重複');
  for(const [k,v] of Object.entries(values)){
    if(k==='brief')continue;
    check(v.length>0,'不可留空 '+k);
    if([...inventory.fields,'target','et','crit','limit','turn','level','potential','workers','budget','random','benchmark','rounds','batches','intervene','focus','size','groups','offset','slot','damage','round','sp','links','start','protect'].includes(k)){
      check(/^\d+$/.test(v)&&Number.isSafeInteger(+v),'需為正整數或零 '+k);
      values[k]=+v;
    }
  }
  if(values.seeds)values.seeds=values.seeds.split(',');
  inventory.options(values);
  return {cmd,o:values};
}
function delta(value,since){
  const cursor=hash(value).slice(0,16);
  return cursor===since?{cursor,unchanged:true}:{cursor,...value};
}
function rebuild(file,command='build'){
  const {execFileSync}=require('node:child_process');
  return execFileSync(process.execPath,[require.resolve('./'+file+'.cjs'),command],{windowsHide:true,stdio:'pipe',encoding:'utf8'});
}
function publishHistory(){
  const {deferred}=JSON.parse(rebuild('history','publish'));
  if(deferred)console.warn('搜尋已入庫，歷史頁延後發布 '+deferred.file+' '+deferred.code);
}
async function main(argv){
  const {cmd,o}=parse(argv);
  if(cmd.startsWith('boss-'))return require('./ai/research.cjs').run(cmd,o);
  if(cmd==='catalog-add'){
    check(o.version&&o.file,'需要 --version 和 --file');
    const stats=publish(o.version,o.file);
    const c=catalog(o.version);c.db.close();
    return stats;
  }
  if(cmd==='season-activate'){
    const changed=require('./ai/season.cjs').activate(o.id);
    rebuild('build');
    rebuild('history');
    return {active:changed.active,archived:changed.archived};
  }
  const write=['solve','challenge','mix','hunt','reverse','explore'].includes(cmd);
  const ctx=open(o.season,write||cmd==='loop'||cmd==='season-new'||cmd==='compare'||cmd==='cause'||cmd==='constraint');
  const {db,m,scope}=ctx;
  const season=m.id;
  const fixed=m.engine==='fixed-v1';
  const refresh=write&&ctx.dir===require('./ai/catalog.cjs').active;
  const count=()=>db.prepare('SELECT (SELECT count(*) FROM plan)+(SELECT count(*) FROM trials_t13) n').get().n;
  const before=refresh?count():0;
  try{
    check(!ctx.frozen||!write,'封存庫只供查詢和重播，請先啟用或新建期別');
    check(!inventory.automatic(o.gear)||m.id==='water-001','按件分配目前適用 water-001');
    if(['solve','challenge'].includes(cmd)&&m.id==='water-001'&&!o.tier){
      check(!o.seeds||!o.gear,'指定原軸續搜不可同時改件數');
      if(!o.seeds){
        const target=o.target??13,record=require('./ai/records.cjs').standings(ctx).current;
        if(record?.turn===target&&record.id!==m.benchmark.ref)throw Error('同回合刷新請使用 hunt --gear locked');
        o.gear=require('./ai/gear.cjs').resolve(ctx,target,record,o.gear).mode;
        inventory.prepare(ctx,{target,et:o.et??2,crit:o.crit??1},o.gear);
      }
    }
    if(cmd==='loop-status'){
      const r=await require('./ai/loop.cjs').control(ctx,cmd,o);
      if(o.target!==undefined){
        check([13,15].includes(o.target),'target 13 或 15');
        r.loops=r.loops.filter(l=>l.target===o.target);
      }
      return delta(o.brief?require('./ai/brief.cjs').status(r):r,o.since);
    }
    if(cmd==='loop'||cmd==='loop-stop')return await require('./ai/loop.cjs').control(ctx,cmd,o,publishHistory);
    if(cmd==='hunt'){
      const r=await require('./ai/hunt.cjs').hunt(ctx,o);
      return o.brief?require('./ai/brief.cjs').hunt(r):r;
    }
    if(['cause','constraint','reverse','explore'].includes(cmd))return delta(require('./ai/tactics.cjs').run(ctx,cmd,o),o.since);
    if(cmd==='compare')return require('./ai/mix.cjs').compare(ctx,o);
    if(cmd==='mix'){
      check(o.budget===undefined||o.budget>0,'budget 需大於零');
      check(o.workers===undefined||o.workers>=1&&o.workers<=24,'workers 1～24');
      check(o.random===undefined||o.random<=0xffffffff,'random 超出範圍');
      const summary=require('./ai/mix.cjs').mix(ctx,o);
      if(o.budget&&summary.top.length&&!summary.top[0].won){
        const result=await require('./ai/solve.cjs').solve(ctx,{seeds:summary.top.map(r=>r.id),mode:'auto',
          workers:o.workers??2,budget:o.budget,random:o.random??1});
        summary.refine={computed:result.computed,duplicates:result.duplicates,wins:result.wins};
        if(result.top[0]?.gap<summary.top[0].gap)summary.refine.best=result.top[0];
        summary.top.length=1;
      }
      return summary;
    }
    if(cmd==='challenge')return require('./ai/challenge.cjs').challenge(ctx,o);
    if(cmd==='season-new'){
      check(o.boss&&o.seeds&&o.id&&o.benchmark,'需要 --boss --seeds --id --benchmark');
      return require('./ai/season.cjs').create(ctx,o);
    }
    if(cmd==='status'){
      const counts=db.prepare("SELECT count(*) plans,sum(rule=?) eligible,sum(num=0) discoveries FROM plan").get(m.rule);
      return delta({season,current:require('./ai/records.cjs').standings(ctx).current,rev:scope.slice(0,16),catalog:m.catalog,boss:m.event.boss.name,rule:m.rule,...counts,
        ...(fixed?{engine:m.engine,target:m.target}:{}),
        grades:fixed?'fixed':m.id==='water-001'?inventory.empty:m.refinement??'ring24',
        next:'node tools/tide.cjs best'+(o.season?' --season '+season:'')+(fixed?'':' --target 13 --et 2 --crit 1')},o.since);
    }
    if(cmd==='progress'){
      const totals=db.prepare("SELECT count(*) jobs,count(CASE WHEN expires>=unixepoch() THEN 1 END) running,coalesce(sum(json_extract(checkpoint,'$.attempted')),0) attempted,coalesce(sum(json_extract(checkpoint,'$.evaluated')),0) computed FROM job").get();
      const recent=db.prepare("SELECT seed,json_extract(checkpoint,'$.bestId') best,json_extract(checkpoint,'$.attempted') attempted FROM job ORDER BY rowid DESC LIMIT 3").all();
      const wins=db.prepare("SELECT id FROM active_trophy WHERE turn=(SELECT min(turn) FROM active_trophy) AND id<>? ORDER BY total DESC LIMIT 5").all(m.benchmark.ref).map(r=>r.id);
      const skipped=db.prepare("SELECT coalesce(sum(coalesce(json_extract(checkpoint,'$.hits'),0)+coalesce(json_extract(checkpoint,'$.blocked'),0)),0) as skipped FROM job").get().skipped;
      return delta({season,...totals,computed:totals.computed-skipped,duplicates:totals.attempted-totals.computed,skipped,recent,wins},o.since);
    }
    if(cmd==='boss')return {season,...m.event.boss,benchmark:m.benchmark};
    if(cmd==='turn'){
      const c=get(db,o.id||'');
      check(o.turn%2===1&&o.turn<=(c.kill||c.target),'turn 請填方案內的奇數回合');
      const j=(o.turn-1)/2,[hero,pos,order,a]=c.data.turns[j];
      return {season,id:c.id,turn:o.turn,hero,roundDamage:c.meta.damage[j],
        actions:order.map(i=>[c.data.units[i][0],pos[i],a[i]>>2,a[i]&3])};
    }
    if(cmd==='skill'||cmd==='gear'){
      const c=catalog(m.catalog);
      try{
        check(o.id,'需要 --id');
        const {owner,value}=c.one(cmd==='gear'?'gear':'costume',o.id);
        if(cmd==='gear'){
          const {name,part,main1,main2,sub,fixedRef}=value;
          return {season,id:o.id,owner,name,part,main1,main2,fixedRef,sub:sub.map(t=>t.key)};
        }
        const v=value.rows.find(r=>r.level===(o.level??5)&&+r.potential===(o.potential??1));
        check(v,'等級 0～5，潛能 0 或 1');
        return {season,id:o.id,owner,name:value.costumeName,mapped:m.event.skillIds.includes(o.id),base:v};
      }finally{c.db.close()}
    }
    const filters={target:o.target??m.target??13,tier:o.tier??o.gear??(fixed?'fixed':m.id==='water-001'?inventory.empty:'primary'),
      et:o.et??(fixed?0:2),crit:o.crit??(fixed?+m.event.template.allCrit:1),limit:o.limit??3};
    if(cmd==='best')return {season,rule:m.rule,...filters,top:best(db,m,filters)};
    if(o.seeds){
      check(!['tier','et','crit','limit'].some(k=>k in o),'指定 seeds 時請勿混用自動選種參數');
      const targets=new Set(o.seeds.map(id=>get(db,id).target));
      check(targets.size===1&&(o.target===undefined||targets.has(o.target)),'不同目標回合請分批執行');
    }
    check(o.budget,'請用 --budget 指定每條種子的累計提案上限');
    if(!o.seeds&&filters.tier==='primary')require('./ai/baseline.cjs').prepare(ctx,filters);
    const seeds=o.seeds||best(db,m,filters).map(r=>r.id);
    check(seeds.length,'無符合條件的本期種子');
    return await require('./ai/solve.cjs').solve(ctx,{seeds,mode:o.mode||'auto',budget:o.budget,workers:o.workers??2,random:o.random??1,gear:o.gear});
  }finally{
    const pending=refresh&&require('./ai/publish.cjs').pending(db);
    const update=refresh&&(count()!==before||pending?.due<=Date.now()/1000);
    db.close();
    if(update)publishHistory();
  }
}
main(process.argv.slice(2)).then(value=>console.log(JSON.stringify(value))).catch(err=>{
  console.error(JSON.stringify({error:err.message.slice(0,300)}));process.exitCode=1;
});

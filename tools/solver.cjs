'use strict';
// The three desktop controls display human-readable output. All other commands return one JSON value.
const {parseArgs}=require('node:util');
const {open,best,get}=require('./ai/store.cjs');
const {catalog,publish,check,hash}=require('./ai/catalog.cjs');
const inventory=require('./ai/inventory.cjs');
const commands={
  'preview-status':'brief','preview-prepare':'group','preview-confirm':'id revision','preview-resume':'',
  tune:'id slot budget offset',evolve:'id from slot slots allow skill turn budget random',
  theory:'id mask limit','theory-run':'limit',
  'boss-init':'id','boss-log':'id file','boss-gaps':'id topic','boss-probe':'id file','boss-lock':'id file',
  'boss-team':'id file size budget random allow from slots swap',
  'coverage':'version file',
  loop:'cpu target budget workers batches intervene gear', 'loop-status':'since brief target', 'loop-stop':'target',
  hunt:'target aim develop budget workers seeds turn et random groups offset phase brief gear',compare:'seeds',mix:'seeds take budget workers random',
  cause:'id target et turn slot kind limit since brief',
  constraint:'id target et turn start protect since',
  reverse:'id focus target et turn damage round sp links start protect budget since',
  explore:'id target et turn slots limit offset budget since',
  challenge:'target rounds budget random seeds',
  status:'since',best:'target tier et crit limit',solve:'target tier et crit limit seeds workers budget mode random',
  progress:'since',turn:'id turn',skill:'id level potential',gear:'id',boss:'',
  'catalog-add':'version file','season-new':'id version boss benchmark seeds','season-activate':'id','season-archive':'id'
};
function parse(argv){
  const [cmd='status',...args]=argv;
  check(Object.hasOwn(commands,cmd),'請使用 '+Object.keys(commands).join(' / '));
  const keys=commands[cmd].split(' ').filter(Boolean);
  if(['theory','loop','hunt','best','solve','challenge','reverse','explore'].includes(cmd))keys.push(...inventory.fields);
  if(['loop','hunt'].includes(cmd))keys.push('group');
  if(['reverse','explore'].includes(cmd))keys.push('gear');
  if(!cmd.startsWith('boss-')&&!['catalog-add','season-activate'].includes(cmd))keys.push('season');
  const opts=Object.fromEntries(keys.map(key=>[key,{type:key==='brief'?'boolean':'string'}]));
  const {values,tokens}=parseArgs({args,options:opts,tokens:true});
  check(new Set(tokens.map(t=>t.name)).size===tokens.length,'參數不可重複');
  for(const [k,v] of Object.entries(values)){
    if(k==='brief')continue;
    check(v.length>0,'不可留空 '+k);
    if([...inventory.fields,'mask','target','aim','et','crit','limit','turn','level','potential','workers','budget','random','benchmark','rounds','batches','intervene','focus','size','groups','develop','offset','slot','damage','round','sp','links','start','protect'].includes(k)){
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
  if(cmd==='season-archive'){
    const result=require('./ai/season.cjs').archive(o.season,o.id);
    rebuild('build');
    return result;
  }
  if(cmd==='season-activate'){
    const changed=require('./ai/season.cjs').activate(o.id);
    rebuild('build');
    rebuild('history');
    return {active:changed.active,archived:changed.archived};
  }
  if(cmd==='coverage'){
    const spec=o.file&&require('./ai/catalog.cjs').parse(o.file);
    if(o.file)check(spec?.engine==='fixed-v1'&&['parts-v1','single-neutral'].includes(spec.scope)&&
      (spec.scope==='parts-v1')===!!spec.arena&&Array.isArray(spec.rounds)&&spec.catalog,'請使用含正確 scope 和 arena 的固定劇本');
    const source=spec?.catalog??o.version??require('./ai/catalog.cjs').pending()?.catalog;
    check(source,'請提供 --version 圖鑑版本 或 --file 當期劇本');
    const cat=catalog(source);
    try{require('../src/runtime.cjs').use(cat.load({boss:{},skillIds:[]}))}finally{cat.db.close()}
    const T=require('../src/planner.js');
    const field=spec?.arena&&T.battle.arena(spec.arena,spec.rounds.length);
    return {catalog:source,scope:field?'parts-v1':'single-neutral',...require('./ai/team.cjs').coverage(T,require('../src/book.js'),field)};
  }
  const pending=require('./ai/catalog.cjs').pendingStatus();
  if(pending&&(!o.season||o.season===pending.season)){
    if(['status','boss'].includes(cmd))return delta(pending,o.since);
    if(['loop-status','loop-stop'].includes(cmd))return delta({...pending,loops:[],jobs:0},o.since);
    throw Error('本期尚未啟用，請先建檔。'+pending.next);
  }
  const write=['tune','evolve','solve','challenge','mix','hunt','reverse','explore'].includes(cmd);
  const ctx=open(o.season,write||cmd.startsWith('preview-')||cmd.startsWith('theory')||cmd==='loop'||cmd==='season-new'||cmd==='compare'||cmd==='cause'||cmd==='constraint');
  const {db,m,scope}=ctx;
  const season=m.id;
  const fixed=m.engine==='fixed-v1';
  let leave;
  const publishes=write||cmd==='preview-confirm'||cmd==='preview-prepare'||cmd==='theory'&&o.limit!==undefined||
    cmd==='theory-run'&&process.env.SOLVER_BATCH_PARENT!==String(process.ppid);
  const refresh=publishes&&ctx.dir===require('./ai/catalog.cjs').active;
  // A theory-only chunk or a deferred award can change either page without
  // allocating a new replay number. Read all counters in one WAL snapshot.
  const generation=()=>require('./ai/publish.cjs').generation(db);
  const before=refresh?generation():null;
  try{
    check(!ctx.frozen||!write,'封存庫只供查詢和重播，請先啟用或新建期別');
    if(cmd.startsWith('preview-'))return require('./ai/preview.cjs').run(ctx,cmd,o);
    if(cmd==='theory-run')return require('./ai/theory.cjs').drain(ctx,o.limit);
    if(cmd==='theory')return require('./ai/theory.cjs').report(ctx,o);
    if(write||cmd==='loop')leave=require('./ai/preview.cjs').enter(ctx);
    if(['hunt','solve','best'].includes(cmd)&&o.target===undefined&&!o.seeds){
      const plan=require('./ai/objective.cjs').automatic(ctx,o.group);
      o.target=plan.target;
      if(cmd!=='best'){
        if(!plan.aim)return {season,state:'minimum',...plan};
        o.aim=plan.aim;
      }
      if(cmd==='solve'&&plan.gear==='locked'&&!o.tier)o.seeds=[plan.source];
      if(cmd==='hunt'){
        o.group=plan.group;
        o.gear??=plan.gear;
      }
    }
    if(cmd==='challenge')check(o.target===13,'challenge 僅支援 T13');
    if(['solve','challenge'].includes(cmd)&&!o.tier){
      check(!o.seeds||!o.gear,'指定原軸續搜不可同時改件數');
      if(!o.seeds){
        const target=o.target,record=require('./ai/records.cjs').standings(ctx).current;
        if(record?.turn===target&&record.id!==m.benchmark.ref)throw Error('同回合刷新請使用 hunt --gear locked');
        o.gear=require('./ai/gear.cjs').resolve(ctx,target,record,o.gear).mode;
        require('./ai/store.cjs').goal(m,target);
        inventory.prepare(ctx,{target,et:o.et??(fixed?0:2),crit:o.crit??(fixed?+m.event.template.allCrit:1)},o.gear);
      }
    }
    if(cmd==='loop-status'){
      const r=await require('./ai/loop.cjs').control(ctx,cmd,o);
      if(o.target!==undefined){
        require('./ai/store.cjs').goal(m,o.target);
        r.loops=r.loops.filter(l=>l.target===o.target);
      }
      return delta(o.brief?require('./ai/brief.cjs').status(r):r,o.since);
    }
    if(cmd==='loop'||cmd==='loop-stop')return await require('./ai/loop.cjs').control(ctx,cmd,o,publishHistory,parse);
    if(cmd==='tune'||cmd==='evolve'){
      check(o.id,'請指定當期有效 --id');
      return cmd==='tune'?require('./ai/loadout.cjs').tune(ctx,o):require('./ai/evolve.cjs').evolve(ctx,o);
    }
    if(cmd==='hunt'){
      check(fixed||o.develop===undefined,'develop 僅適用固定劇本');
      if(o.aim!==undefined)check(o.aim%2===1&&o.aim<=o.target,'測試回合超出當期劇本');
      const r=await require('./ai/hunt.cjs').hunt(ctx,o);
      if(o.aim){
        r.aim=o.aim;
        r.met=!!r.kill&&r.kill<=o.aim;
      }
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
        grades:inventory.empty,stage:ctx.frozen?'archived':require('./ai/competition.cjs').state(db).stage,
        next:ctx.frozen?'node tools/history.cjs success --season '+season:'node tools/solver.cjs best'+(o.season?' --season '+season:'')},o.since);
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
          const {name,part,main1,main2,sub,fixedRef,extra}=value;
          return {season,id:o.id,owner,name,part,main1,main2,fixedRef,extra,sub:sub.map(t=>t.key)};
        }
        const v=value.rows.find(r=>r.level===(o.level??5)&&+r.potential===(o.potential??1));
        check(v,'等級 0～5，潛能 0 或 1');
        return {season,id:o.id,owner,name:value.costumeName,mapped:m.event.skillIds.includes(o.id),base:v};
      }finally{c.db.close()}
    }
    const filters={target:o.target,tier:o.tier??o.gear??(m.workflow===2&&!inventory.available(db)?(fixed?'fixed':'custom'):inventory.empty),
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
    return await require('./ai/solve.cjs').solve(ctx,{seeds,aim:o.aim,mode:o.mode||'auto',budget:o.budget,workers:o.workers??2,random:o.random??1,gear:o.gear});
  }finally{
    leave?.();
    if(write&&leave&&db.prepare('SELECT 1 FROM unfinished LIMIT 1').get()){
      const {spawnSync}=require('node:child_process');
      const r=spawnSync(process.execPath,[__filename,'theory-run','--season',season,'--limit','64'],{encoding:'utf8',windowsHide:true,
        env:{...process.env,SOLVER_BATCH_PARENT:String(process.pid)}});
      if(r.status!==0)console.warn('理論工作保留待續',r.stderr?.slice(0,160));
    }
    const pending=refresh&&require('./ai/publish.cjs').pending(db);
    const update=refresh&&(cmd==='preview-confirm'||generation()!==before||pending?.due<=Date.now()/1000);
    db.close();
    if(update)publishHistory();
  }
}
const argv=process.argv.slice(2);
if(['start','stop','monitor'].includes(argv[0])){
  require('./solver-control.cjs').main(argv).catch(err=>{console.error(err.message);process.exitCode=1});
}else main(argv).then(value=>console.log(JSON.stringify(value))).catch(err=>{
  console.error(JSON.stringify({error:err.message.slice(0,300)}));process.exitCode=1;
});

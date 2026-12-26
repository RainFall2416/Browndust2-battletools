'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {dataRoot,active,home,archived,draft,local,pending,check,safe,parse,source,json,catalog}=require('./catalog.cjs');
const {seed:get,lock,engine,goal,open}=require('./store.cjs');
const {simulate,replay}=require('./replay.cjs');
function create(ctx,{id,version,boss,benchmark,seeds}){
  check(ctx.m.engine==='water-v1','復刻移植只支援 water-v1，新首領請用 boss-init');
  safe(id);
  check(id!==parse(path.join(active,'season.json')).id&&![draft(id),archived(id),home('current',id)].some(f=>fs.existsSync(f)),'期別已存在');
  const m=structuredClone(ctx.m);
  m.id=id;
  m.workflow=2;
  m.refinement='ring24';
  m.catalog=version||m.catalog;
  const spec=parse(boss);
  const allowed=['hp','name','weak','body','pressureHP','breakHP','mineDuration','mineGuard','guaranteedCritChain'];
  for(const [k,v] of Object.entries(spec)){
    check(allowed.includes(k)||json(m.event.boss[k])===json(v),'water-v1 尚未支援修改 '+k);
  }
  check(Object.hasOwn(spec,'hp')&&typeof spec.name==='string'&&spec.name.trim(),'首領需指定 name 和 hp');
  const b=Object.assign(m.event.boss,spec);
  const cells=v=>Array.isArray(v)&&v.length>0&&v.every(n=>Number.isInteger(n)&&n>=0&&n<25)&&new Set(v).size===v.length;
  check(cells(b.body)&&cells(b.weak)&&b.weak.every(n=>b.body.includes(n))&&
    b.body.every((n,i)=>!i||n>b.body[i-1])&&[0,1,2,3,4].every(y=>b.body.filter(n=>Math.floor(n/5)===y).length>=2),'部位需排序，每排至少兩格，弱點須在部位內');
  check(Number.isSafeInteger(b.hp)&&b.hp>0&&b.hp<=1e14&&Number.isSafeInteger(benchmark)&&benchmark>=b.hp&&benchmark<Number.MAX_SAFE_INTEGER,'benchmark 須為本期 T15 基準總傷害，至少等於 HP');
  check([b.pressureHP,b.breakHP,b.mineGuard,b.mineDuration,b.guaranteedCritChain].every(Number.isInteger)
    && b.breakHP>=0&&b.breakHP<b.pressureHP&&b.pressureHP<=100&&b.mineGuard>=0&&b.mineGuard<=100&&b.mineDuration>=0&&b.guaranteedCritChain>0,'機制數值不正確');
  m.benchmark={ref:'manual',total:benchmark};
  const cat=catalog(m.catalog), pinned={catalog:cat.digest};
  cat.db.close();
  const e=engine({m,pinned}), units=[],index=new Map();
  check(seeds.length>0&&new Set(seeds).size===seeds.length,'需指定不同種子');
  const rows=seeds.map((ref,i)=>{
    const old=get(ctx.db,ref);
    check(old.rule===m.rule,'不支援舊規則 '+ref);
    const inv=require('./inventory.cjs'),selected=inv.allocate(e,old.data,inv.empty);
    check(selected,'全 23 基準未通過 SP、存活及戰鬥核對 '+ref);
    const {p}=selected;
    check(p.hp===b.hp,'首領設定不一致');
    const {v,total}=simulate(e,p);
    replay(e,p,v);
    const data=e.encode(p);
    data.units=data.units.map(u=>{
      const key=json(u);
      if(!index.has(key)){index.set(key,units.length);units.push(u)}
      return index.get(key);
    });
    return json({id:'F'+(i+1),rule:m.rule,tier:inv.tier(e,selected),title:'移植種子 '+ctx.m.id+'/'+ref,
      target:old.target,total,needed:goal(m,old.target),kill:v.kill,damage:v.turns.map(t=>t.roundDamage),data});
  });
  return saveDraft(m,pinned,rows,units);
}
function saveDraft(m,pinned,rows,units,research=false){
  const {id}=m,dir=local(id);
  fs.mkdirSync(path.dirname(draft(id)),{recursive:true});
  const staging=fs.mkdtempSync(path.join(path.dirname(draft(id)),'.draft-'));
  const save=(name,data)=>fs.writeFileSync(path.join(staging,name),data+'\n',{flag:'wx'});
  save('season.json',JSON.stringify(m,null,2));
  save('representatives.json',json({records:[],parameters:[]}));
  save('loadouts.json',json(units));
  save('plans.jsonl',rows.join('\n'));
  save('lock.json',JSON.stringify(lock(staging,pinned.catalog),null,2));
  if(!research)fs.mkdirSync(draft(id));
  fs.renameSync(staging,dir);
  if(!research)open(id,true).db.close();
  return {season:id,catalog:m.catalog,seeds:rows.length,active:false};
}
// Materialise the browser snapshot from the selected version, independently of SQLite.
function offline(m){
  if(!m.event)m={...m,event:{pendingId:m.id,boss:{},skillIds:[]}};
  const {roster,gear,ranges,cooldownReduction,worn}=parse(source(m.catalog));
  const {collection,bursts,fullPotential,potentialOff,...rest}=m.event;
  const raid15={...rest,ranges,cooldownReduction,collection,bursts,fullPotential,potentialOff};
  function array(meta,key,rows){
    return json(meta).slice(0,-1)+',"'+key+'":[\n'+rows.map(r=>json(r)).join(',\n')+'\n]}';
  }
  const {characters,...rosterMeta}=roster, {items,...gearMeta}=gear;
  return "'use strict';\n// Offline BD2DB numerical snapshot. One line per character or equipment item.\nconst SolverData = {\n  roster: "+
    array({...rosterMeta,raid15},'characters',characters)+',\n  gear: '+array({...gearMeta,worn},'items',items)+
    '\n};\nif (typeof module !== "undefined") module.exports = SolverData;\n';
}
// Seal an existing season without creating a battle model for its successor.
// Open the original schema read-only first, so archiving cannot award results
// or migrate an old history. Only checkpoint the WAL before the directory move.
function archive(id,next){
  safe(id);safe(next);
  const dest=archived(id),file=path.join(active,'season.json');
  check(fs.existsSync(file)&&parse(file).id===id&&id!==next&&!pending(),'請核對目前期別與新草稿 ID');
  check(!fs.existsSync(dest)&&!fs.existsSync(home('current',next))&&!fs.existsSync(archived(next)),'封存或新期別已存在');
  const draftInfo=require('./research.cjs').run('boss-gaps',{id:next});
  check(draftInfo.stage==='research','新期必須是尚未鎖定的研究草稿');
  const ctx=open(undefined,true,true);
  const {folder,m}=ctx;
  try{
    for(const dir of [folder,active])check(fs.realpathSync(dir)===dir&&!fs.lstatSync(dir).isSymbolicLink(),'請使用專案內的實體期別目錄');
    check(!fs.existsSync(path.join(folder,'inputs')),'資料庫目錄已有 inputs');
  }finally{ctx.db.close()}
  const db=require('./catalog.cjs').database(ctx.file);
  try{
    const exists=name=>require('./competition.cjs').exists(db,name);
    check(!require('./loop.cjs').list(db).some(r=>r.running),'請先停止持續搜尋');
    check(!db.prepare('SELECT 1 FROM job WHERE owner IS NOT NULL LIMIT 1').get(),'仍有運算租約');
    if(exists('active_writer'))check(!require('./preview.cjs').busy(db),'仍有寫入中工作');
    if(exists('pending_batch'))check(!db.prepare('SELECT 1 FROM pending_batch LIMIT 1').get(),'有未完成的批次');
    if(exists('page_retry'))check(!db.prepare('SELECT 1 FROM page_retry LIMIT 1').get(),'請先更新歷史頁');
    check(!db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy,'仍有連線使用首領庫');
    check(db.prepare('PRAGMA journal_mode=DELETE').get().journal_mode==='delete','首領庫無法封存');
  }finally{db.close()}
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  const staging=fs.mkdtempSync(path.join(path.dirname(active),'.pending-'));
  const undo=[];
  function move(a,b){
    check(!fs.existsSync(b),'封存目的地已存在 '+b);
    fs.renameSync(a,b);
    undo.unshift(()=>fs.renameSync(b,a));
  }
  try{
    fs.writeFileSync(path.join(staging,'pending.json'),json({id:next,catalog:m.catalog})+'\n',{flag:'wx'});
    move(folder,dest);
    move(active,path.join(dest,'inputs'));
    for(const name of ['solver.html','solver-history.html','solver-failures.html']){
      const source=path.join(dataRoot,name);
      if(fs.existsSync(source))move(source,path.join(dest,name));
    }
    move(staging,active);
  }catch(e){
    for(const rollback of undo)rollback();
    throw e;
  }
  return {archived:id,...require('./catalog.cjs').pendingStatus()};
}
function activate(id){
  const next=open(safe(id),true);
  let prev,tmp;
  try{
    const waiting=pending();
    if(fs.existsSync(path.join(active,'season.json')))prev=open(undefined,true);
    const dest=prev&&archived(prev.m.id), current=home('current',id);
    check(next.dir!==active&&(!dest||!fs.existsSync(dest))&&!fs.existsSync(current),'期別相同或本機目錄已存在');
    for(const ctx of [next,prev].filter(Boolean)){
      check(!ctx.db.prepare('SELECT 1 FROM job WHERE owner IS NOT NULL AND expires>=unixepoch()').get(),'仍有運算中工作');
      check(!require('./loop.cjs').list(ctx.db).some(r=>r.running),'請先停止持續搜尋，等該批完成後再換季');
      for(const dir of [ctx.folder,ctx.dir])check(fs.realpathSync(dir)===dir&&!fs.lstatSync(dir).isSymbolicLink(),'請使用專案內的實體期別目錄');
      if(!ctx.frozen){
        check(!require('./preview.cjs').busy(ctx.db),'仍有寫入中工作');
        check(!ctx.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy,'仍有連線使用首領庫');
        check(ctx.db.prepare('PRAGMA journal_mode=DELETE').get().journal_mode==='delete','首領庫無法封存');
      }
    }
    const output=path.join(dataRoot,'src/bookdata.js');
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.mkdirSync(path.dirname(current),{recursive:true});
    fs.mkdirSync(path.dirname(active),{recursive:true});
    if(dest)fs.mkdirSync(path.dirname(dest),{recursive:true});
    tmp=output+'.'+process.pid+'.tmp';
    fs.writeFileSync(tmp,offline(next.m),{flag:'wx'});
    // Close all SQLite handles before moving the entire boss directory on Windows.
    next.db.close();
    prev?.db.close();
    const undo=[];
    function move(a,b){
      fs.renameSync(a,b);
      undo.unshift(()=>fs.renameSync(b,a));
    }
    try{
      if(prev){
        move(prev.folder,dest);
        move(active,path.join(dest,'inputs'));
      }
      if(waiting){
        check(fs.readdirSync(active).length===1,'暫定目錄還有其他檔案，請先確認');
        move(active,tmp+'.pending');
      }
      move(next.dir,active);
      move(next.folder,current);
      fs.renameSync(tmp,output);
    }catch(err){
      for(const rollback of undo)rollback();
      throw err;
    }
    if(waiting){fs.unlinkSync(path.join(tmp+'.pending','pending.json'));fs.rmdirSync(tmp+'.pending')}
    return {active:id,archived:prev?.m.id,rebuild:'npm run build'};
  }finally{
    if(next.db.isOpen)next.db.close();
    if(prev?.db.isOpen)prev.db.close();
    if(tmp&&fs.existsSync(tmp))fs.unlinkSync(tmp);
  }
}
module.exports={create,archive,activate,offline,saveDraft};

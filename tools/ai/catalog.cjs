'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
// Tests can supply a separate data directory. No executable modules load from it.
const dataRoot = process.env.SOLVER_DATA_ROOT || process.env.TIDE_DATA_ROOT || root;
const currentState=path.join(root,'private/solver'),legacyState=path.join(root,'private/tide');
// Existing installations must not silently create an empty second boss database.
const state=process.env.SOLVER_STATE||process.env.TIDE_STATE||
  (fs.existsSync(currentState)||!fs.existsSync(legacyState)?currentState:legacyState);
const json = JSON.stringify;
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : json(value)).digest('hex');
const read = file => fs.readFileSync(file,'utf8').replace(/\r\n?/g,'\n');
const parse = file => JSON.parse(read(file));
function check(ok, msg) { if (!ok) throw Error(msg); }
function safe(id) {
  check(typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(id), '版本或期別 ID 僅用小寫英數、-、_');
  return id;
}
const source = version => path.join(dataRoot,'data/catalog',safe(version)+'.json');
const active = path.join(dataRoot,'seasons/current');
// Each ID denotes one occurrence of one boss, including reruns.
const home = (kind,id) => path.join(state,kind,safe(id));
function pending(){
  const file=path.join(active,'pending.json');
  if(!fs.existsSync(file))return;
  check(!fs.existsSync(path.join(active,'season.json')),'當期同時存在正式設定與暫定標記');
  const {id,catalog}=parse(file);
  return {id:safe(id),catalog:safe(catalog)};
}
function pendingStatus(){
  const p=pending();
  if(!p)return;
  const locked=fs.existsSync(path.join(draft(p.id),'inputs','season.json'));
  const ready=fs.existsSync(path.join(draft(p.id),'boss.sqlite'));
  return {season:p.id,stage:locked?'locked':'research',pending:true,boss:null,attribute:null,
    next:'node tools/solver.cjs '+(locked?'season-activate':ready?'boss-gaps':'boss-init')+' --id '+p.id};
}
const archived = id => home('archive',id);
const draft = id => home('drafts',id);
const local = id => path.join(fs.existsSync(archived(id)) ? archived(id) : draft(id),'inputs');
const seasonDir = id => !id || (fs.existsSync(path.join(active,'season.json'))&&parse(path.join(active,'season.json')).id===id) ? active : local(id);
function database(file,readOnly=false) {
  const {DatabaseSync} = require('node:sqlite');
  if(readOnly)return new DatabaseSync(file,{readOnly:true,timeout:15000});
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const db = new DatabaseSync(file, {timeout:15000});
  try{
    // Concurrent first opens can fail the shared -> exclusive upgrade
    // immediately, even with busy_timeout. Retry only this setup operation.
    const deadline=performance.now()+15000;
    for(let wait=5;;wait=Math.min(wait*2,100)){
      try{db.exec('PRAGMA journal_mode=WAL');break}
      catch(e){
        if((e.errcode&255)!==5||performance.now()>=deadline)throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,wait);
      }
    }
    db.exec('PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON');
    return db;
  }catch(e){db.close();throw e}
}
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const value=fn(); db.exec('COMMIT'); return value; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
function unique(list,field) {
  const ids=new Set();
  for (const row of list) {
    const id=row[field];
    check(typeof id==='string' && id.trim() && !ids.has(id),'重複或缺少 '+field+' '+id);
    ids.add(id);
  }
  return ids;
}
function validate(c) {
  const chars=c.roster.characters, items=[...c.gear.items,...c.worn];
  const owners=unique(chars,'characterId');
  unique(chars,'character');
  unique(items,'weaponId');
  unique(c.gear.items,'name');
  unique(c.roster.summons,'summonId');
  const skins=unique(chars.flatMap(ch=>ch.costumes),'costumeId');
  for(const ch of chars){
    check(ch.maxlevel && ch.costumes.length,'缺角色資料 '+ch.characterId);
    for (const s of ch.costumes) {
      const levels=new Set();
      for(const v of s.rows){
        check(Number.isInteger(v.level)&&v.level>=0&&v.level<=5&&typeof v.potential==='boolean'
          &&Number.isInteger(v.SP)&&Number.isInteger(v.CD)&&typeof v.range==='string','技能數值 '+s.costumeId);
        levels.add(v.level+':'+v.potential);
      }
      check(levels.size===12&&s.rows.length===12&&s.effects&&Array.isArray(s.burst),'服裝資料不完整 '+s.costumeId);
    }
  }
  for(const s of c.roster.summons) check(skins.has(s.costumeId),'召喚物來源無效 '+s.summonId);
  for(const w of items) check((!w.characterId||owners.has(w.characterId)) && w.main1.length && w.main2.length
    && w.sub.length && Array.isArray(w.refine) && ['Weapon','Helmet','Armor','Gloves','Jewelry'].includes(w.part),'裝備欄位或角色無效 '+w.weaponId);
  check(c.gear.items.every(w=>!w.wornOnly)&&c.worn.every(w=>w.wornOnly),'限定穿戴裝備須獨立');
  return {characters:chars.length,costumes:skins.size,items:c.gear.items.length};
}
function publish(version,file){
  const c=parse(file), counts=validate(c);
  fs.mkdirSync(path.dirname(source(version)),{recursive:true});
  fs.writeFileSync(source(version),json(c).replaceAll('{"characterId":','\n{"characterId":').replaceAll('{"weaponId":','\n{"weaponId":')+'\n',{flag:'wx'});
  return {version,...counts};
}
function catalog(version) {
  const raw=read(source(version)), digest=hash(raw);
  const db=database(path.join(state,'catalog.sqlite'));
  try {
    db.exec('CREATE TABLE IF NOT EXISTS version(v TEXT PRIMARY KEY,digest TEXT,metadata TEXT);'+
      'CREATE TABLE IF NOT EXISTS entry(v TEXT REFERENCES version(v),kind TEXT,id TEXT,owner TEXT,body TEXT,PRIMARY KEY(v,kind,id)) WITHOUT ROWID');
    const get=db.prepare('SELECT digest,metadata FROM version WHERE v=?');
    if(!get.get(version)) transaction(db,()=>{
      if(get.get(version))return;
      const c=JSON.parse(raw);
      validate(c);
      const {characters,...roster}=c.roster, {items,...gear}=c.gear;
      const metadata={...c,roster,gear};
      db.prepare('INSERT INTO version VALUES(?,?,?)').run(version,digest,json(metadata));
      const put=db.prepare('INSERT INTO entry VALUES(?,?,?,?,?)');
      for(const {costumes,...ch} of characters){
        put.run(version,'character',ch.characterId,'',json({...ch,order:costumes.map(s=>s.costumeId)}));
        for(const s of costumes)put.run(version,'costume',s.costumeId,ch.characterId,json(s));
      }
      for(const w of items)put.run(version,'gear',w.weaponId,w.characterId||'',json(w));
    });
    check(get.get(version).digest===digest,'已發布的圖鑑被更改，請還原並另建新版本');
    const single=db.prepare('SELECT owner,body FROM entry WHERE v=? AND kind=? AND id=?');
    const rows=kind=>db.prepare('SELECT body FROM entry WHERE v=? AND kind=?').all(version,kind).map(r=>JSON.parse(r.body));
    return {
      db,digest,
      one(kind,id) {
        const r=single.get(version,kind,id);
        check(r,'圖鑑沒有 '+id);
        return {owner:r.owner,value:JSON.parse(r.body)};
      },
      load(event) {
        const {roster,gear,worn,ranges,cooldownReduction}=JSON.parse(get.get(version).metadata);
        const skins=new Map(rows('costume').map(s=>[s.costumeId,s]));
        const characters=rows('character').map(({order,...ch})=>({...ch,costumes:order.map(id=>skins.get(id))}));
        const raid15={...event,ranges,cooldownReduction};
        const summons=roster.summons.map(x=>x.summonId);
        for(const id of event.skillIds)check(!id||skins.has(id)||summons.includes(id),'缺少專項技能 '+id);
        return {roster:{...roster,characters,raid15},gear:{...gear,items:rows('gear'),worn}};
      }
    };
  } catch(e){db.close();throw e}
}
module.exports={root,dataRoot,state,source,active,pending,pendingStatus,local,seasonDir,home,archived,draft,read,parse,hash,json,check,safe,database,transaction,validate,publish,catalog};

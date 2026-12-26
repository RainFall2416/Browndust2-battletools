'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {root,active,home,archived,seasonDir,read,parse,hash,json,check,safe,catalog,database,transaction}=require('./catalog.cjs');
const water=require('./water-season.cjs');
const files=['season.json','representatives.json','loadouts.json','plans.jsonl'];
const engineFiles=['battle','book','names','planner','squad','sixteen','teams','axis','archive/water-001/search','archive/water-001/short-replay','raid-rules','archive/water-001/rules'].map(n=>'src/'+n+'.js')
  .concat('src/runtime.cjs','tools/raid-search.cjs','tools/raid-review.cjs','history/data.js','history/core.js',
    ...fs.readdirSync(path.join(root,'history/models')).sort().map(n=>'history/models/'+n));
// 7179873 -> extracted 202612 rules. Accept only the exact reviewed engine
// pairs for existing inputs. New seasons always pin the complete new sources.
const extractedRules=new Map([
  // water-v1
  ['b0a8b21d0044a7310ebbdcbccbd95311eba788ed748615a76c96db8f4e0fed94',
   '69e566c306177a96a680f134a9646dcb039bd7ae8202eb26ae7f6d73de3d2f1f'],
  // fixed-v1
  ['a14e030d53df8b9b94b75bda797fe006854b5a33f9f7167107dce69091219602',
   '68333000967b976cd7e1b4113a16c66ad5ec37e63bf93ce420fe2c7e5202508f'],
  // Only fixed-v1 profile validation changed. The replay codec is unchanged.
  ['68333000967b976cd7e1b4113a16c66ad5ec37e63bf93ce420fe2c7e5202508f',
   '18bbf41d8d688809c173a608376665fac9f74ac7f8557ff9c4c03c4dd6c5f32a'],
  ['6ae0d33de6e096f53af4d0e074c581218802456f294da99a98626a4597c1bbec',
   'f54476e4a9025a094513814420c5165f71fe7a03574891e0dbac77dff58d76f0'],
  // single24
  ['f15fc92839dcdd7eb7b8fa4970d67d1d3246ee30a4a89481302d34067711315c',
   'a76c020c510003c4a7fd6ce7a4a65ba215bddbb406768809a289174ebb5db575'],
  // ring24 before and after rule extraction. The dual codec only changes
  // inputs that explicitly include a primary with both raised slot arrays.
  ['f321a14c7fd02bbcaad70cd48f3474a5f87eda7d2c11f6fbcc14bbc6b6c75edb',
   '70390d4535941d6cee5255fe7532208fa9de3e07cda0de3b76fe64b560c86d51'],
  ['ef5c15ea8b203d365a9b546d033c521dffd8ebb190e4aff95c6ca136588f4bac',
   '70390d4535941d6cee5255fe7532208fa9de3e07cda0de3b76fe64b560c86d51'],
  // Reviewed namespace rename and optional fixed search screen. Full replay rules unchanged.
  ['69e566c306177a96a680f134a9646dcb039bd7ae8202eb26ae7f6d73de3d2f1f',
   '4ae2edae5edb17a373eb39a5e0f11b004721c38f218510e1b989f490a988f446'],
  ['49c1e3da39c914eadd63b6e1cef7a1eb8e05f0aca6644ab62dc02ea93fabdaea',
   '370452a11ad7af4bed070f9ac8bfa0f394461beada1124346a742aca2eba5bb1'],
  ['18bbf41d8d688809c173a608376665fac9f74ac7f8557ff9c4c03c4dd6c5f32a',
   '61dc089fdf357e0535cd43e4239fe9a4ebb9006e6e542aa0c047dd5f9418f529'],
  ['f54476e4a9025a094513814420c5165f71fe7a03574891e0dbac77dff58d76f0',
   '95ff87bef8f4976a20ce21e51c20fb5706d668fabb54642c1726268997b8e4ec'],
  ['a76c020c510003c4a7fd6ce7a4a65ba215bddbb406768809a289174ebb5db575',
   '7b8df07c94e38ec32c9367655201b9e6e7f243982bb4c43e0067789beb13db26'],
  ['6503e9461d7af4eb868544937af7ddba33e09e934c5438c676d2ce1ac20fb444',
   '6f967dc9b404745c463b51bc95c06094b4f0cce9c1c8cac5db8c1c2f17d82132'],
  ['70390d4535941d6cee5255fe7532208fa9de3e07cda0de3b76fe64b560c86d51',
   '58886628e943784412f66b625626d061921dc4c4e1427d78c8d845b6d4963036'],
  ['26449c6297dc8ac382e1c3f73b164c714dcac1873fecc065b5d8cc8e8fc4727d',
   'edbff8a679fc21941f10fba08d0d4fad1ef65f61bf2fc9d4594256d883ab1fdd'],
  // Reviewed arena and variable-actor codec. Legacy templates omit both features.
  ['4ae2edae5edb17a373eb39a5e0f11b004721c38f218510e1b989f490a988f446',
   '1329dd497a8f80105c68e4427eeabe4bd7512fb3a2d0b61d7467e6ea9e94b32e'],
  ['370452a11ad7af4bed070f9ac8bfa0f394461beada1124346a742aca2eba5bb1',
   'ac77358da5c75aee1a2e3e1494c4bb268245e0df14ab43af662419746ec1255d'],
  ['61dc089fdf357e0535cd43e4239fe9a4ebb9006e6e542aa0c047dd5f9418f529',
   '8e88ee8012531cd077c5b8939a71b6f5abeab9a05b22a3627e3e70a304469983'],
  ['95ff87bef8f4976a20ce21e51c20fb5706d668fabb54642c1726268997b8e4ec',
   '5767e3ec492bcad204f8cc67487eeb947bcb5c66f1ca0722ab60a7cc5e4de777'],
  ['7b8df07c94e38ec32c9367655201b9e6e7f243982bb4c43e0067789beb13db26',
   'e1727268bb428a1c81181824e5256789790a3586e2009f822c5b8f83370c515f'],
  ['6f967dc9b404745c463b51bc95c06094b4f0cce9c1c8cac5db8c1c2f17d82132',
   '59e458c1bc5873dd0b350f4629467596cff1154d01b2de7a82da43402fc199b5'],
  ['58886628e943784412f66b625626d061921dc4c4e1427d78c8d845b6d4963036',
   '8dfea02404f4dfc9a9fea63d9278fa7ab62fb6c22478a41f772fd3792d97efce'],
  ['edbff8a679fc21941f10fba08d0d4fad1ef65f61bf2fc9d4594256d883ab1fdd',
   'ed9d88d79b3fd6b8d997f04f0f759652c4c05fa8027501902305a4c091e5b942'],
  // New fixed-script skill metadata is opt-in. Retain prior replay inputs.
  ['1329dd497a8f80105c68e4427eeabe4bd7512fb3a2d0b61d7467e6ea9e94b32e',
   '89ce1ad134eca261cec6b5fab637cce984a71e4d17996b2fd73253af31d4afea'],
  ['ac77358da5c75aee1a2e3e1494c4bb268245e0df14ab43af662419746ec1255d',
   'f3baa0d445f18aa24332353864818cdabab235130be4d95cea25da7dcc7e9afe'],
  ['8e88ee8012531cd077c5b8939a71b6f5abeab9a05b22a3627e3e70a304469983',
   'a2990acccff5dd1c80fb0c06221d417e1889a52419cc0673f9f46d0dcc9d97d9'],
  ['5767e3ec492bcad204f8cc67487eeb947bcb5c66f1ca0722ab60a7cc5e4de777',
   'c391b131ef68030ae944af5f769b854e40c6e7289d3880f7f1aed1eaeb24f0cd'],
  ['e1727268bb428a1c81181824e5256789790a3586e2009f822c5b8f83370c515f',
   'ebdbea271ffdb8b44a30c379d1f6345b320a075f94684b05078f01cb84ac1019'],
  ['59e458c1bc5873dd0b350f4629467596cff1154d01b2de7a82da43402fc199b5',
   'b13f9c17e8f61916cbb7f75703790c4a4c8e6f3f9fbb067a501e8c2b99d56b5c'],
  ['8dfea02404f4dfc9a9fea63d9278fa7ab62fb6c22478a41f772fd3792d97efce',
   '0d402aa0a98f081682ceafa71b52964d8336e35e62eb3f9656589f1196462f07'],
  ['ed9d88d79b3fd6b8d997f04f0f759652c4c05fa8027501902305a4c091e5b942',
   '706faef727c9014c91c522c166332dea22bf9f93e297c336de0c2660f1b63fb4'],
]);
function matchesLock(actual,pinned){
  // Walk only explicitly reviewed forward transitions. All data hashes must still match.
  let engine=pinned.engine;
  for(let i=0;engine!==actual.engine && i<extractedRules.size;i++){
    if(!extractedRules.has(engine))return false;
    engine=extractedRules.get(engine);
  }
  return engine===actual.engine && json({...actual,engine:pinned.engine})===json(pinned);
}
function lock(dir,catalogHash){
  const {engine,refinement,workflow}=parse(path.join(dir,'season.json'));
  const modules=engine==='fixed-v1'?[...engineFiles,'tools/ai/fixed.cjs']:
    refinement==='single24'?[...engineFiles,'tools/ai/refinement-v1.cjs']:
    refinement==='ring24'?[...engineFiles,'tools/ai/refinement-v1.cjs','tools/ai/refinement.cjs']:engineFiles;
  if(workflow===2)modules.push('tools/ai/inventory.cjs','history/finish.js');
  return {catalog:catalogHash,engine:hash(modules.map(name=>read(path.join(root,name)))),
    inputs:Object.fromEntries(files.map(file=>[file,hash(read(path.join(dir,file)))]))};
}
function idSort(id){return id[0]==='F'?Number(id.slice(1)):0}
function inputKey(data) {
  // The codec fixes the skill order, potentials, training and all raid constants.
  // Turn arrays are positional. Sort only object fields whose order is insignificant.
  const {ref,profile={},allCrit=true,shield,units}=data;
  const input=[ref,profile.weapon??null,profile.gloves??null,allCrit,shield,units];
  if(data.primary!==undefined)input.push(data.primary);
  return hash(input);
}
const exact=(base,turns)=>hash(base+json(turns));
const route=d=>hash([d.units.map(u=>u[0]),d.turns]);
function insert(db,entry){
  const {id,rule,tier,target,total,needed,kill,data,...meta}=entry;
  const key=exact(inputKey(data),data.turns);
  db.prepare('INSERT INTO plan VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id,idSort(id),rule,target,tier,rule==='fixed'?0:data.units.length-7,+(data.allCrit!==false),total,needed,kill,key,route(data),json(meta),json(data));
  return key;
}
function createSchema(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS meta(scope TEXT PRIMARY KEY);'+
    'CREATE TABLE IF NOT EXISTS boss(id TEXT PRIMARY KEY,manifest TEXT NOT NULL,version_lock TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS representative(num INTEGER PRIMARY KEY,body TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS replay_parameters(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS plan(id TEXT PRIMARY KEY,num INTEGER,rule TEXT,target INTEGER,tier TEXT,et INTEGER,crit INTEGER,total INTEGER,needed INTEGER,kill INTEGER,exact TEXT,route TEXT,meta TEXT,data TEXT);'+
    'CREATE UNIQUE INDEX IF NOT EXISTS identity ON plan(rule,exact);'+
    'CREATE INDEX IF NOT EXISTS rank ON plan(rule,target,tier,et,crit,total DESC,num,id);'+
    'CREATE TABLE IF NOT EXISTS job(id TEXT PRIMARY KEY,seed TEXT,params TEXT,owner TEXT,expires INTEGER,checkpoint TEXT);'+
    'CREATE TABLE IF NOT EXISTS seen(k BLOB PRIMARY KEY,owner TEXT) WITHOUT ROWID;'+
    'CREATE TABLE IF NOT EXISTS run_t13(batch TEXT PRIMARY KEY,stream INTEGER UNIQUE,requested INTEGER,budget INTEGER);'+
    'CREATE TABLE IF NOT EXISTS trials_t13(batch TEXT,round INTEGER,record TEXT,PRIMARY KEY(batch,round)) WITHOUT ROWID');
  // A stable, per-boss public number, allocated in the same transaction as the replay.
  // X trials can also have a C leaderboard alias. Allocate only for the canonical replay.
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='replay_number'").get())transaction(db,()=>{
    db.exec(`CREATE TABLE IF NOT EXISTS replay_number(num INTEGER PRIMARY KEY,uid TEXT NOT NULL UNIQUE);
      INSERT OR IGNORE INTO replay_number SELECT num,id FROM plan WHERE num>0 ORDER BY num;
      INSERT OR IGNORE INTO replay_number(uid)
        SELECT json_extract(record,'$.id') FROM trials_t13 t JOIN run_t13 b USING(batch) ORDER BY b.rowid,t.round;
      INSERT OR IGNORE INTO replay_number(uid)
        SELECT p.id FROM plan p WHERE p.num=0 AND json_extract(p.meta,'$.batch') IS NULL ORDER BY p.rowid;
      CREATE TRIGGER IF NOT EXISTS number_plan AFTER INSERT ON plan
        WHEN json_extract(new.meta,'$.batch') IS NULL BEGIN
          INSERT INTO replay_number(num,uid) VALUES(NULLIF(new.num,0),new.id);
        END;
      CREATE TRIGGER IF NOT EXISTS number_trial AFTER INSERT ON trials_t13 BEGIN
          INSERT INTO replay_number(uid) VALUES(json_extract(new.record,'$.id'));
        END;`);
  });
}
function indexDeck(db,dir){
  const {records,parameters}=parse(path.join(dir,'representatives.json'));
  db.prepare('INSERT INTO replay_parameters VALUES(1,?)').run(json(parameters));
  const put=db.prepare('INSERT INTO representative VALUES(?,?)');
  records.forEach((r,i)=>put.run(i+1,json(r)));
}
function deck(db){
  const records=db.prepare('SELECT body FROM representative ORDER BY num').all().map(r=>JSON.parse(r.body));
  const parameters=JSON.parse(db.prepare('SELECT body FROM replay_parameters WHERE id=1').get().body);
  return {records,parameters};
}
function indexHistory(db,dir,scope,manifest){
  const rows=read(path.join(dir,'plans.jsonl')).trim();
  const units=parse(path.join(dir,'loadouts.json'));
  const add=db.prepare('INSERT OR IGNORE INTO seen VALUES(?,NULL)');
  for(const line of rows?rows.split('\n'):[]){
    const c=JSON.parse(line);
    c.data.units=c.data.units.map(i=>units[i]);
    check(c.needed===goal(manifest,c.target),'門檻不一致 '+c.id);
    const key=insert(db,c);
    if(c.rule===manifest.rule)add.run(Buffer.from(key,'hex'));
  }
  db.prepare('INSERT INTO meta VALUES(?)').run(scope);
}
function goal(m,target){
  if(m.engine==='fixed-v1')check(m.target===target,'本期尚未驗證這個目標');
  else check(m.engine==='water-v1'&&(target===water.short||target===water.long),'本期尚未驗證這個目標');
  return m.workflow===2||target===water.short?m.event.boss.hp:m.benchmark.total+1;
}
function open(id,verify=false,readOnly=false){
  const dir=seasonDir(id);
  if(dir===active){
    const p=require('./catalog.cjs').pendingStatus();
    check(!p,'本期首領暫定，尚未啟用求解器。'+p?.next);
  }
  check(fs.existsSync(path.join(dir,'season.json')),'無已驗證的首領設定，建檔中請用 boss-gaps --id '+id);
  const m=parse(path.join(dir,'season.json'));
  check(((m.engine==='water-v1'&&m.rule==='carry71')||(m.engine==='fixed-v1'&&m.rule==='fixed'))&&(!id||id===m.id),'不支援的期別、引擎或規則');
  const pinned=parse(path.join(dir,'lock.json'));
  const scope=hash(pinned);
  const folder=dir===active?home('current',m.id):path.dirname(dir);
  const frozen=readOnly||folder===archived(m.id);
  const file=path.join(folder,'boss.sqlite');
  check(dir!==active||!fs.existsSync(archived(m.id)),'此期別已封存，請用 season-activate 回復或指定新的期別 ID');
  const db=database(file,frozen);
  try {
    if(!frozen)createSchema(db);
    const current=()=>db.prepare('SELECT scope FROM meta').get()?.scope;
    check(hash(read(path.join(dir,'season.json')))===pinned.inputs['season.json'],'期別設定被修改，請新建期別');
    const hasDeck=()=>db.prepare('SELECT 1 FROM replay_parameters WHERE id=1').get();
    check(!current()||current()===scope,'此首領庫已綁定其他版本，請建立新期別');
    if(!current()||!hasDeck()||verify){
      const cat=catalog(m.catalog);
      try{check(matchesLock(lock(dir,cat.digest),pinned),'資料或引擎與期別鎖定版本不符，請還原或建立新版')}
      finally{cat.db.close()}
      if(!frozen)transaction(db,()=>{
        if(!current())indexHistory(db,dir,scope,m);
        if(!hasDeck())indexDeck(db,dir);
      });
    }
    check(current()===scope,'版本不符');
    if(!frozen&&!db.prepare('SELECT 1 FROM boss').get())
      db.prepare('INSERT OR IGNORE INTO boss VALUES(?,?,?)').run(m.id,json(m),json(pinned));
    const row=db.prepare('SELECT * FROM boss WHERE id=?').get(m.id);
    check(row&&row.manifest===json(m)&&row.version_lock===json(pinned),'首領資料與版本不符');
    require('./records.cjs').install(db,frozen);
    return {m:JSON.parse(row.manifest),scope,dir,db,pinned,folder,file,frozen};
  }catch(e){db.close();throw e}
}
function get(db,id){
  if(/^R[1-9]\d*$/.test(id)){
    const r=db.prepare('SELECT uid FROM trophy WHERE num=?').get(+id.slice(1));
    check(r,'本期無此新增紀錄，舊代表方案請用 history verify '+id);
    id=r.uid;
  }
  const r=db.prepare('SELECT * FROM plan WHERE id=?').get(id);
  if(!r&&/^F\d+$/.test(id)&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='replay_number'").get()){
    const alias=db.prepare('SELECT uid FROM replay_number WHERE num=?').get(Number(id.slice(1)));
    if(alias&&alias.uid!==id)return get(db,alias.uid);
  }
  if(!r&&/^X[a-f0-9]{8}-\d+$/.test(id)&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='trials_t13'").get()){
    const [prefix,n]=id.slice(1).split('-');
    const matches=db.prepare("SELECT record FROM trials_t13 WHERE batch LIKE ? AND round=?").all(prefix+'-%',+n);
    check(matches.length===1,'查無此測試軸或編號不唯一 '+id);
    const row=JSON.parse(matches[0].record);
    check(row.id===id,'批次編號不符');
    return {...row,meta:{damage:row.damage,seed:row.seed}};
  }
  check(r,'本期無此方案 '+id);
  return {...r,meta:JSON.parse(r.meta),data:JSON.parse(r.data)};
}
function seed(db,id){
  const c=get(db,id);
  check(require('./records.cjs').available(db,c),'此軸已標記失效 '+id);
  return c;
}
function best(db,m,{target,tier,et,crit,limit=3}){
  const fixed=m.engine==='fixed-v1';
  goal(m,target);
  check((fixed?et===0&&target===m.target:[1,2].includes(et))&&[0,1].includes(crit)&&Number.isInteger(limit)&&limit>0&&limit<=16,'請確認 target/et/crit/limit');
  const all=tier==='all24'&&m.id==='water-001'&&target===water.short;
  const inv=require('./inventory.cjs'),auto=inv.automatic(tier);
  check(auto|| (fixed?tier==='fixed':all||auto||['standard','weapon','gloves','both','crossWG','crossGW','partial','custom','primary','main24'].includes(tier)),'配裝類型不明');
  if(auto&&!inv.available(db))return [];
  const q=db.prepare(`SELECT id,total,needed-total gap,kill,route FROM plan WHERE rule=? AND target=? AND ${auto?'id IN (SELECT uid FROM inventory_plan WHERE mode=?)':'tier=?'} AND et=? AND crit=? ${all?'AND '+require('./gear.cjs').allFilter:''} AND exact NOT IN (SELECT exact FROM excluded_input) ORDER BY CASE WHEN kill>0 THEN kill ELSE 99 END,total DESC,num,id`);
  const seen=new Set(), result=[];
  for(const {route,...r} of q.iterate(m.rule,target,all?'both':tier,et,crit)){
    if(!seen.has(route)){seen.add(route);result.push(r)}
    if(result.length===limit)break;
  }
  return result;
}
function engine(ctx){
  if(ctx.adapter)return ctx.adapter;
  const {m,pinned}=ctx;
  const cat=catalog(m.catalog);
  try{
    check(cat.digest===pinned.catalog,'圖鑑鎖定版本不符');
    require('../../src/runtime.cjs').use(cat.load(m.event));
  }finally{cat.db.close()}
  const e=m.engine==='fixed-v1'?require('./inventory.cjs').fixed(m):
    require('./inventory.cjs').water({...require('../raid-search.cjs'),...require('../raid-review.cjs')},m);
  const finish=require('../../history/finish.js'),raw=e.T;
  e.T={...raw,simulate:p=>finish(raw.simulate(p),p)};
  if(e.fixed){
    const prepare=e.prepare;
    e.prepare=p=>{
      const k=prepare(p),evaluate=k.evaluate;
      k.evaluate=rows=>{
        const z=evaluate(rows);
        if(!z.kill||z.kill>=m.target)return z;
        const v=e.T.simulate(k.restore(rows)),total=v.total-v.turns.at(-1).secondTick;
        return {total,d13:total,kill:v.kill,invalid:v.errors,death:v.turns.some(t=>t.rows.some(r=>!r.hp||r.hpAfterHit===0)),
          debt:v.turns.some(t=>t.start<t.spent)};
      };
      return k;
    };
  }
  return ctx.adapter=e;
}
module.exports={open,engine,best,get,seed,insert,goal,lock,matchesLock,inputKey,exact,route,deck};

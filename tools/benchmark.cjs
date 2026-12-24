'use strict';
// Run the same script against two trusted checkouts. Never open a live boss DB.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {values:o}=require('node:util').parseArgs({options:{
  root:{type:'string'},budget:{type:'string',default:'12000'},runs:{type:'string',default:'4'},
  raw:{type:'boolean'},brief:{type:'boolean'}
}});
const root=path.resolve(o.root||path.join(__dirname,'..'));
const runs=Number(o.runs),budget=Number(o.budget);
if(!Number.isInteger(runs)||runs<1||runs>100||!Number.isInteger(budget)||budget<16||budget>2000000)
  throw Error('runs 1..100, budget 16..2000000');
if(JSON.parse(fs.readFileSync(path.join(root,'seasons/current/season.json'),'utf8')).id!=='water-001')
  throw Error('This benchmark requires the water-001 fixtures');
const parent=fs.realpathSync(os.tmpdir());
for(const target of [13,15]){
  const tmp=fs.mkdtempSync(path.join(parent,'solver-bench-'));
  try{
    for(const dir of ['data/catalog','seasons/current'])fs.cpSync(path.join(root,dir),path.join(tmp,dir),{recursive:true});
    const cli=args=>execFileSync(process.execPath,['tools/solver.cjs',...args.map(String)],{cwd:root,encoding:'utf8',
      windowsHide:true,env:{...process.env,SOLVER_DATA_ROOT:tmp,SOLVER_STATE:path.join(tmp,'state')}}).trim();
    const {season,rev,plans}=JSON.parse(cli(['status']));
    const file=path.join(tmp,'state','current',season,'boss.sqlite');
    const initialSize=fs.statSync(file).size;
    const {DatabaseSync}=require('node:sqlite');
    const fresh=new DatabaseSync(file,{readOnly:true});
    let last;
    try{last=fresh.prepare('SELECT max(rowid) AS id FROM plan').get().id}finally{fresh.close()}
    let ms=0,computed=0,verified=0,duplicates=0,hits=0,blocked=0,wins=0,waitMs=0,screened=0;
    const gaps=[],messages=[];
    for(let i=0;i<runs;i++){
      const args=['hunt','--target',target,'--turn',target-2*(i%4),'--random',227+i,'--budget',budget,'--workers',1];
      if(o.brief)args.push('--brief');
      const start=performance.now(),out=cli(args);
      ms+=performance.now()-start;
      const r=JSON.parse(out);
      if(o.raw)messages.push(['node tools/solver.cjs '+args.join(' '),out]);
      computed+=r.computed;verified+=r.verified;duplicates+=r.duplicates;hits+=r.hits;blocked+=r.blocked;
      screened+=r.screened;waitMs+=r.db?.waitMs??r.waitMs;
      gaps.push(r.trend?.gap??r.gap);
      wins+=Number(r.trend?.improved??r.improved);
      if(r.won)break;
    }
    const proposed=computed+duplicates+hits+blocked;
    const storageBytes=fs.statSync(file).size-initialSize;
    const db=new DatabaseSync(file,{readOnly:true});
    let teams;
    try{
      const roster=data=>JSON.parse(data).units.map(u=>u[0]).sort().join('|');
      const inputs=new Set(),outputs=new Set();
      for(const row of db.prepare('SELECT rowid,data FROM plan WHERE target=?').iterate(target)){
        (row.rowid<=last?inputs:outputs).add(roster(row.data));
      }
      teams={represented:outputs.size,new:[...outputs].filter(k=>!inputs.has(k)).length};
    }finally{db.close()}
    console.log(JSON.stringify({season,rev,plans,target,budget,runs:gaps.length,proposed,computed,screened,teams,
      storageBytes,bytesPerAdmission:proposed>duplicates?Math.round(storageBytes/(proposed-duplicates)):null,
      duplicatePct:proposed?+(100*duplicates/proposed).toFixed(2):null,
      duplicates,hits,blocked,verified,improvedBatches:wins,gaps,waitMs,ms:Math.round(ms),
      perSec:Math.round(computed*1000/ms),verifiedPerMillion:computed?Math.round(verified*1e6/computed):null,
      ...(o.raw?{messages}:{})}));
  }finally{
    if(path.dirname(fs.realpathSync(tmp))!==parent||fs.lstatSync(tmp).isSymbolicLink())throw Error('Unexpected temp path');
    fs.rmSync(tmp,{recursive:true,maxRetries:3});
  }
}

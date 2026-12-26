'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFile,execFileSync}=require('node:child_process');
const {promisify}=require('node:util');
const {stopReason}=require('../tools/ai/loop.cjs');

test('long searches respect the earliest kill and a strictly higher overkill',()=>{
  assert.equal(stopReason(null,13,100),undefined);
  assert.equal(stopReason({turn:15,total:100},15,100),undefined);
  assert.equal(stopReason({turn:15,total:101},15,100),'goal');
  assert.equal(stopReason({turn:15,total:101},13,100),undefined);
  assert.equal(stopReason({turn:13,total:50},15,100),'shorter');
  assert.equal(stopReason({turn:13,total:50},13,100,true),'goal');
  assert.equal(stopReason({turn:11,total:50},13,100),'shorter');
});
test('two independent CLI controllers share a single boss and finish without pending batches',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'solver-dual-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const root=path.resolve(__dirname,'..');
  for(const sub of ['data/catalog','seasons/current'])
    fs.cpSync(path.join(root,sub),path.join(dir,sub),{recursive:true});
  const opts={cwd:root,windowsHide:true,encoding:'utf8',env:{...process.env,SOLVER_STATE:path.join(dir,'state'),SOLVER_DATA_ROOT:dir}};
  const args=s=>['tools/solver.cjs',...s.split(' ')];
  const cli=s=>JSON.parse(execFileSync(process.execPath,args(s),{...opts,stdio:'pipe'}));
  const run=async s=>JSON.parse((await promisify(execFile)(process.execPath,args(s),opts)).stdout);
  assert.deepEqual(cli('loop-status').loops,[]);
  const results=await Promise.all([15,13].map(target=>run('loop --target '+target+' --workers 2 --budget 8192 --batches 1')));
  for(const r of results){
    assert.equal(r.state,'complete');
    assert.equal(r.batches,1);
    // T15 creates the first reproducible all-23 record during preparation.
    assert.equal(r.tier,r.target===15?'custom':'auto-0-0-0');
    assert.equal(r.gear,r.target===15?'locked':'auto-0-0-0');
    assert.deepEqual(r.loadout.used,[0,0,0]);
    assert(r.prepared>0);
    assert.equal(r.proposals,8192);
    assert.equal(r.busyRetries,0);
    assert(r.last.db.locks>0);
    assert.equal(r.cpu,'system');
    assert(r.perf.solveMs>0 && r.perf.cpuMs>0 && r.perf.perSec>0);
    assert(r.last.cpuPct>=0 && r.last.db.workerMs.screen>0);
    assert(r.last.waitPct>=0 && r.last.waitPct<=100);
  }
  const status=cli('loop-status');
  assert.equal(status.loops.length,2);
  const brief=cli('loop-status --target 13 --brief');
  assert.deepEqual(brief.loops.map(l=>l.target),[13]);
  assert.equal(brief.loops[0].next,'stopped');
  assert(cli('loop-status --target 13 --brief --since '+brief.cursor).unchanged);
  assert(!status.loops.some(s=>s.running));
  assert.equal(status.expired+status.jobs+status.pending,0);
  const resumed=cli('loop --target 15 --workers 2 --budget 1024 --batches 2');
  assert.equal(resumed.cycle,3);
  assert.equal(resumed.batches,2);
  assert.equal(resumed.proposals,2048);
  assert.equal(cli('loop-status').pending,0);
  assert(resumed.perf.pages<=1);
  assert(!resumed.prepared);
  assert.equal(resumed.last.turn,11);
  assert(resumed.trend.best>=results.find(r=>r.target===15).trend.best);
  if(resumed.trend.stale===3)assert.equal(resumed.trend.strategy,'splice');
  const history=cmd=>JSON.parse(execFileSync(process.execPath,['tools/history.cjs',cmd],{...opts,stdio:'pipe'}));
  const log=path.join(dir,'solver-failures.html');
  if(!results.some(r=>r.verified))history('build');
  assert.equal(history('check')['solver-failures.html'],fs.statSync(log).size);
  fs.writeFileSync(log,fs.readFileSync(log,'utf8').replaceAll('\n','\r\n'));
  history('check');
  fs.appendFileSync(log,'x');
  assert.throws(()=>history('check'),/Rebuild solver-failures/);
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(path.join(dir,'state/current/water-001/boss.sqlite'));
  try{
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
    assert.equal(db.prepare('SELECT count(*) n FROM plan WHERE num=0').get().n,results.reduce((n,r)=>n+r.verified+r.prepared,resumed.verified));
    db.prepare('UPDATE search_loop SET pid=? WHERE target=13').run(process.pid);
    assert.throws(()=>cli('loop --target 13 --budget 200 --batches 1'),/已有持續搜尋/);
    assert(cli('loop-stop --target 13').loops.find(l=>l.target===13).stopping);
    assert(!cli('loop-status').loops.find(l=>l.target===15).stopping);
  }finally{db.close()}
});

test('simultaneous first opens agree on WAL mode in one new database',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'solver-wal-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const code=`
    const db=require('./tools/ai/catalog.cjs').database(process.argv[1]);
    db.exec('CREATE TABLE IF NOT EXISTS start(id INTEGER PRIMARY KEY);INSERT INTO start DEFAULT VALUES');
    console.log(db.prepare('PRAGMA journal_mode').get().journal_mode);
    db.close();
  `;
  const file=path.join(dir,'shared.sqlite');
  const children=await Promise.all(Array.from({length:8},()=>promisify(execFile)(process.execPath,
    ['-e',code,file],{cwd:path.resolve(__dirname,'..'),windowsHide:true})));
  assert(children.every(r=>r.stdout.trim()==='wal'));
  const db=require('../tools/ai/catalog.cjs').database(file,true);
  try{assert.equal(db.prepare('SELECT count(*) n FROM start').get().n,8)}finally{db.close()}
});

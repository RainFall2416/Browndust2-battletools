'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');

test('desktop control pins the season, prevents duplicates and drains only the requested loop',t=>{
  const root=path.resolve(__dirname,'..');
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'solver control '));
  for(const sub of ['data/catalog','seasons/current'])
    fs.cpSync(path.join(root,sub),path.join(folder,sub),{recursive:true});
  const opts={cwd:folder,windowsHide:true,stdio:'pipe',encoding:'utf8',
    env:{...process.env,SOLVER_DATA_ROOT:folder,SOLVER_STATE:path.join(folder,'state')}};
  const run=(...args)=>execFileSync(process.execPath,[path.join(root,'tools/solver.cjs'),...args],opts);
  const status=()=>JSON.parse(execFileSync(process.execPath,[path.join(root,'tools/solver.cjs'),'loop-status'],opts));
  t.after(()=>{
    run('stop','--all');
    fs.rmSync(folder,{recursive:true,force:true,maxRetries:5});
  });
  assert.throws(()=>run('start','--season','different','--target','13'),/目前啟用/);
  assert.throws(()=>run('stop','--all','--target','13'),/不可/);
  assert.match(run('stop','--all'),/沒有符合/);
  assert.match(run('start','--workers','2','--budget','512','--batches','12'),/auto-0-0-0/);
  const row=status().loops.find(r=>r.target===13);
  assert(row.running);
  assert.deepEqual([row.kill,row.aim,row.objective],[15,13,'shorten']);
  assert.deepEqual(row.loadout.used,[0,0,0]);
  assert.throws(()=>run('start','--target','13'),/未重複啟動/);
  run('stop','--target','15');
  assert.equal(status().loops.find(r=>r.target===13).pid,row.pid);
  assert.match(run('stop','--target','13'),/已停止/);
  const end=status();
  assert(!end.loops.some(r=>r.running));
  assert.equal(end.pending+end.jobs,0);
});

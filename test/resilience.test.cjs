'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {DatabaseSync}=require('node:sqlite');
const {issue,pending,publish}=require('../tools/ai/publish.cjs');
const {begin}=require('../tools/ai/trend.cjs');

function database(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE replay_flag(uid TEXT PRIMARY KEY)');
  return db;
}
test('a locked offline file retries outside the write transaction and cannot roll back a newer publication',t=>{
  const db=database(t);
  const files=[{tmp:'a',dest:'History.html'},{tmp:'b',dest:'Failures.html'}];
  let locked=true,attempts=0,waits=0;
  const moved=[];
  t.mock.method(Atomics,'wait',()=>{assert(!db.isTransaction);waits++});
  t.mock.method(fs,'renameSync',(src,dest)=>{
    attempts++;
    if(locked&&dest==='History.html')throw Object.assign(Error('busy'),{code:'EPERM'});
    moved.push(src);
  });
  const old=issue(db);
  const next=issue(db);
  const failed=publish(db,next,files);
  assert.equal(failed.code,'EPERM');
  assert.equal(failed.file,'History.html');
  assert.equal(waits,5);
  assert.equal(attempts,7);
  assert.deepEqual(moved,['b']);
  assert.equal(pending(db).ticket,next);
  assert.equal(db.prepare('SELECT published FROM page_generation').get().published,0);
  locked=false;
  publish(db,old,files);
  assert.deepEqual(moved,['b']);
  const latest=issue(db);
  publish(db,latest,files);
  assert.deepEqual(moved,['b','b','a']);
  assert.equal(pending(db),null);
  assert.equal(db.prepare('SELECT published FROM page_generation').get().published,latest);
  publish(db,next,files);
  assert.deepEqual(moved,['b','b','a']);
});
test('transient file contention recovers in place and unrelated IO errors remain visible',t=>{
  const db=database(t),files=[{tmp:'a',dest:'History.html'}];
  let calls=0;
  t.mock.method(fs,'renameSync',()=>{
    calls++;
    if(calls!==3)throw Object.assign(Error('failed'),{code:['','EBUSY','EACCES','','ENOSPC'][calls]});
  });
  assert.equal(publish(db,issue(db),files),null);
  assert.equal(calls,3);
  assert.equal(pending(db),null);
  assert.throws(()=>publish(db,issue(db),files),{code:'ENOSPC'});
});
test('a subgroup gain or tied damage cannot reset a plateau, and grade, ET and validity changes are isolated',t=>{
  const db=database(t);
  const opts={target:15,et:2,tier:'weapon',grades:'one'};
  const leader={total:100,kill:15};
  const start=(opt={},c=leader)=>begin(db,{...opts,...opt},c);
  assert.equal(start().finish(leader).stale,1);
  assert.equal(start().finish({total:98,kill:15}).stale,2);
  for(const strategy of ['splice','burst','range']){
    const trend=start();
    assert.equal(trend.strategy,strategy);
    assert.equal(trend.finish(leader).best,100);
  }
  for(const key of [{et:1},{grades:'two'},{target:13}])assert.equal(start(key).stale,0);
  db.exec("INSERT INTO replay_flag VALUES('disabled')");
  assert.equal(start().stale,0);
  db.exec('DELETE FROM replay_flag');
  const slow=start(),high={total:101,kill:15};
  assert.equal(start().finish(high).stale,0);
  assert.equal(slow.finish(leader).best,101);
  assert.equal(start({},high).finish({total:78,kill:13}).stale,0);
});

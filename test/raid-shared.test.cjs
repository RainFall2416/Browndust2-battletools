'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const rules=require('../src/raid-rules');
const water=require('../src/archive/water-001/rules');
const example=require('../src/example');
const {lock,matchesLock}=require('../tools/ai/store.cjs');

test('both 202612 models share geometry and water rules but keep separate mutable boards',()=>{
  const a=require('../src/archive/water-001/short-replay')(example().skills,0,false);
  const b=require('../src/archive/water-001/search')(example().skills,3,false);
  for(const m of [a,b]){
    assert.equal(m.loc,rules.loc);
    assert.equal(m.hazard,water.hazard);
    assert.equal(m.gauge,water.gauge);
  }
  assert.notEqual(a.boards,b.boards);
  const n=b.boards.length;
  a.layout([7,6,5,4,3,2,1,0]);
  assert.equal(b.boards.length,n);
  assert(!('hazard' in rules));
  assert.equal(rules.baseHit(100,1.2,0.5,1,1),360);
});
test('standalone browser entry points load the shared sources before their callers',()=>{
  const root=path.join(__dirname,'..');
  for(const file of ['index.html','replay.html']){
    const context=vm.createContext({skills:example().skills});
    const html=fs.readFileSync(path.join(root,file),'utf8');
    for(const [,name] of html.matchAll(/src="(src\/(?:raid|archive\/water-001\/)[^"]+\.js)"/g)){
      vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),context);
    }
    for(const id of file==='index.html'?[15]:[13,15])
      assert.equal(vm.runInContext('createRaid'+id+'(skills,0,false).parse("C3")',context),12);
  }
});
test('legacy lock accepts only reviewed engine pairs with identical inputs',()=>{
  const dir=path.join(__dirname,'../seasons/current');
  const old=JSON.parse(fs.readFileSync(path.join(dir,'lock.json'),'utf8'));
  const current=lock(dir,old.catalog);
  assert(matchesLock(current,old));
  assert(matchesLock(current,current));
  for(const patch of [{engine:'changed'},{catalog:'changed'},{inputs:{}}])
    assert(!matchesLock({...current,...patch},old));
  assert(!matchesLock(current,{...old,engine:'unrecognized'}));
});

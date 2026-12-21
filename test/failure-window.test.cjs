'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {windowFor}=require('../tools/ai/failure-window.cjs');

const sample=(n,opts={})=>({id:'F'+n,rule:'fixed',target:13,total:n,p:{units:[]},...opts});
test('small and empty histories need no deferred blocks',()=>{
  for(const n of [0,1,2000]){
    const rows=Array.from({length:n},(_,i)=>sample(i+1));
    const {initial,blocks,scope}=windowFor(rows);
    assert.deepEqual(initial,rows);
    assert.equal(scope.counts.all,n);
    assert.equal(blocks.length,0);
  }
});
test('latest 2000 failures plus valid highlights retain order across R gaps, flags and ties',()=>{
  const rows=Array.from({length:2350},(_,i)=>sample(i*2+1));
  rows[0].total=rows[1].total=8000;
  Object.assign(rows[2],{total:9999,invalid:true,reason:'核對中'});
  Object.assign(rows[3],{total:9999,longer:true,target:15});
  rows[4].target=15;
  const {initial,blocks,scope}=windowFor(rows);
  assert.deepEqual(scope.counts,{all:2350,13:2348,15:2});
  assert.deepEqual(scope.picks,{'13/fixed':'F1','15/fixed':'F9'});
  assert.deepEqual(initial,[rows[0],rows[4],...rows.slice(-2000)]);
  assert.equal(blocks.length,3);
  assert.equal(blocks.filter(b=>b.first<=301&&b.last>=301).length,1);
  const decoded=blocks.flatMap(b=>JSON.parse(gunzipSync(Buffer.from(b.payload,'base64'))));
  assert.deepEqual(decoded,rows.slice(0,-2000));
  const restored=new Map([...initial,...decoded].map(c=>[c.id,c]));
  assert.equal(restored.size,rows.length);
  for(const c of rows)assert.deepEqual(restored.get(c.id),c);
  rows[0].invalid=true;
  assert.equal(windowFor(rows).scope.picks['13/fixed'],'F3');
  rows[0].invalid=false;
  assert.equal(windowFor(rows).scope.picks['13/fixed'],'F1');
});
test('highlights already in the latest 2000 are never duplicated',()=>{
  const rows=Array.from({length:2200},(_,i)=>sample(i+1));
  assert.deepEqual(windowFor(rows).initial,rows.slice(-2000));
});

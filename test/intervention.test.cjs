'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {due,intervene}=require('../tools/ai/intervention.cjs');

test('plateau cadence respects improvement and manual mode',()=>{
  assert.deepEqual([0,2,5,6,7,12].filter(stale=>due({stale},6)),[6,12]);
  assert(!due({stale:6,improved:true},6));
  assert(!due({stale:6},0));
});

test('sensitive turn directs inverse search, verified teams feed one hunt',()=>{
  const info={budget:400000,cycle:6,turn:13};
  const calls=[];
  const run=(cmd,...args)=>{
    calls.push([cmd,...args]);
    if(cmd==='cause')return {seed:'F1',top:[{turn:1,net:-100},{turn:9,net:20}]};
    if(cmd==='reverse')return {id:'F2',computed:40,met:false};
    return {available:5,results:[{blocked:true},{id:'F3',computed:2},{id:'F4',computed:3,focus:[5]}]};
  };
  assert.deepEqual(intervene(info,run,()=>false),['--turn',9,'--seeds','F2,F3,F4']);
  assert.deepEqual(calls[1],['reverse','--id','F1','--focus',9,'--budget',1200]);
  assert.deepEqual(calls[2].slice(0,3),['explore','--id','F2']);
  assert.equal(info.tactic.computed,45);
  assert.equal(info.offsets['4,5'],2);
  assert(!JSON.stringify(info).includes('results'));
});

test('pause or goal interrupts between stages and empty roster pool is safe',()=>{
  for(const limit of [1,2,3]){
    let count=0;
    const result=intervene({budget:32,turn:15},cmd=>{
      count++;
      if(cmd==='cause')return {seed:'F1',top:[]};
      if(cmd==='reverse')return {id:'F1',computed:4};
      throw Error('此範圍沒有其他陣容');
    },()=>count===limit&&limit<3);
    assert.equal(count,limit);
    assert.deepEqual(result,limit===3?['--turn',15,'--seeds','F1']:undefined);
  }
});

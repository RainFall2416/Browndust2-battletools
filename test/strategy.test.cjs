'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {frontier,diversify,weights,learn,schedule,signals}=require('../tools/ai/strategy.cjs');
const {begin}=require('../tools/ai/trend.cjs');
const {intervene}=require('../tools/ai/intervention.cjs');
const brief=require('../tools/ai/brief.cjs');

test('different checkpoints keep resource trades and ignore dominated prefixes only for selection',()=>{
  const make=(d,sp,hp,cd)=>({points:[,,[d,sp,hp,cd]],total:d});
  const a=make(100,1,10,-2),b=make(80,10,10,-2),c=make(80,1,20,0),d=make(60,1,10,-2);
  const candidates=[a,b,c,d],anchors=[a,d];
  assert.deepEqual(frontier(candidates,2),[a,b,c]);
  assert.deepEqual(diversify(candidates,anchors,2,0),[3,0,0,0]);
  assert(anchors.includes(b)&&anchors.includes(a));
  assert.equal(candidates.length,4);
});
test('scope-specific evidence shifts the next budget and maintains exploration',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE replay_flag(uid TEXT)');
  const base={target:13,et:2,tier:'primary',grades:'same'};
  const leader={total:100,kill:0};
  const counts={burst:{tried:10000,computed:8000,verified:12,wins:0}};
  const first=begin(db,base,leader),second=begin(db,base,leader);
  first.finish(leader,counts);
  second.finish(leader,counts);
  const history=begin(db,base,leader).history;
  assert.deepEqual(history,learn(structuredClone(counts),counts));
  assert.deepEqual(begin(db,{...base,grades:'other'},leader).history,{});
  const w=weights(history,2);
  assert(w[2]>weights({},2)[2]);
  assert.equal(new Set(schedule(w)).size,4);
  assert.equal(schedule(w).filter(x=>x==='burst').length,w[2]);
});
test('a small positive change outside the absolute top six drives the next search',()=>{
  const top=Array.from({length:6},(_,i)=>({turn:1,net:-500+i,sp:0}));
  const sig=signals([...top,{turn:9,net:3,sp:0},{turn:7,net:-10,sp:5}]);
  assert.equal(sig.risk.net,-500);
  const faster=signals([{turn:11,net:-200,kill:13},{turn:7,net:50},{turn:5,net:100,kill:0}],15);
  assert.equal(faster.up.kill,13);
  assert.equal(faster.risk.kill,0);
  assert.equal(sig.trade.turn,7);
  const info={budget:48,turn:13};
  const next=intervene(info,cmd=>cmd==='cause'?{top,signals:sig,seed:'F1'}:
    cmd==='reverse'?{id:'F2',computed:3}:{results:[],available:0},()=>false);
  assert.equal(next[1],9);
  assert.equal(info.tactic.reason,'gain');
});
test('brief decisions wait for persistent stagnation and respect stop',()=>{
  const l={running:true,interval:6,trend:{stale:11}};
  assert.equal(brief.decision(l),'monitor');
  l.trend.stale++;
  assert.equal(brief.decision(l),'explore');
  l.tactic={team:'F3'};
  assert.equal(brief.decision(l),'mix');
  l.stopping=true;
  assert.equal(brief.decision(l),'stopped');
});

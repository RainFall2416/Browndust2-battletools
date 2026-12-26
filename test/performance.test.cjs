'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {next,scheduler}=require('../tools/ai/cpu.cjs');
const {fixedCache}=require('../tools/ai/state.cjs');
const {initial,adapter}=require('../tools/ai/fixed.cjs');
const {complete}=require('../tools/ai/replay.cjs');
const finish=require('../history/finish.js');

test('CPU modes respect explicit limits, sustained pressure and recovery',()=>{
  const a={mode:'auto',current:6,cap:8,busy:.4,wait:.25};
  assert.equal(next(a),7);
  assert.equal(next({...a,busy:.95}),5);
  assert.equal(next({...a,wait:.62}),5);
  assert.equal(next({...a,current:8}),8);
  assert.equal(next({...a,mode:'system',busy:1}),8);
  assert.equal(next({...a,current:1,busy:.95}),1);
  assert.equal(next({...a,wait:.49}),6);
  assert(scheduler('background',12).workers<=6);
  assert.throws(()=>scheduler('bad',8));
});

test('fixed screening agrees with full replays on valid, fatal, illegal and early kill routes',()=>{
  const id='screen';
  const model={id,engine:'fixed-v1',catalog:'test',scope:'single-neutral',allCrit:true,
    boss:{name:'測試',hp:99999999,def:0,initial:15,regen:6,normal:1,chain:10},
    rounds:Array.from({length:5},()=>({boss:'直線攻擊',area:[12,7,2],incoming:100,incomingType:'物',clear:0,delta:0,scale:100})),
    team:[{name:'拉德爾',skills:[{id:'Lathel_1',level:5,potential:true}]},
      {name:'悠絲緹亞',skills:[{id:'Justia_2',level:5,potential:true}]}]};
  let legal=0,rejected=0,blocked=0,early=0;
  for(const mode of ['normal','lowSP','fatal','early']){
    const [p]=initial(model,id);
    if(mode==='lowSP')p.initial=0;
    if(mode==='fatal')p.rounds[0].incoming=9999999;
    if(mode==='early')p.hp=1;
    const e=adapter({event:{template:p}}),k=e.prepare(p),cache=fixedCache(k,p,e.T);
    for(let i=0;i<96;i++){
      const turns=structuredClone(k.input);
      for(const [j,r] of turns.entries()){
        if(i>>j&1)r[3][0]=4;
        if((i>>j)&2)r[3][1]=4;
        if(i&32)r[2].reverse();
        r[1]=[(i&1)?12:3,4];
      }
      const q=k.restore(turns),v=finish(e.T.simulate(q),q),z=cache.evaluate(turns);
      assert.equal(!!(z&&!z.invalid&&!z.death&&!z.debt),complete(v,turns.length),mode+' '+i);
      if(complete(v,turns.length)){
        legal++;
        if(v.kill===1)early++;
        assert.equal(z.total,v.total-v.turns.at(-1).secondTick);
        assert.equal(z.kill,v.kill);
      }else rejected++;
    }
    blocked+=cache.stats.blocked;
  }
  assert(legal&&rejected&&blocked&&early);
});

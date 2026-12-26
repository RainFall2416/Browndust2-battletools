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

test('multipart masks, phase transitions and five measured matchups agree with full replay',()=>{
  const id='board',elements=['火','水','風','光','暗'];
  const parts=[{cell:10},{cell:11,weak:2},{cell:13},{cell:15}];
  const arena={phases:[{turn:1,element:'無',parts},{turn:3,element:'無',parts:[{cell:11}]}],
    moves:{normal:{target:'front',offsets:[[0,0],[1,0],[2,0],[-1,0]]}}};
  const model={id,engine:'fixed-v1',catalog:'test',scope:'parts-v1',allCrit:true,arena,
    boss:{name:'分區',hp:99999999,def:0,initial:15,regen:6,normal:1,chain:10},
    rounds:[1,3].map(()=>({boss:'測試',area:[12],incoming:100,incomingType:'物',clear:0,delta:0,scale:100})),
    team:[{name:'拉德爾',skills:[]}],seeds:[{pos:[[12],[12]]}]};
  const [p]=initial(model,id),e=adapter({event:{template:p}}),B=e.T.battle;
  const baseline=e.T.simulate(p),a=baseline.turns[0].rows[0];
  assert.deepEqual(a.parts.map(x=>x.tile),[10,11]);
  assert.equal(a.parts[1].damage,2*a.parts[0].damage);
  assert.deepEqual(baseline.turns[1].rows[0].parts.map(x=>x.tile),[11]);
  const moved=structuredClone(p);
  moved.arena.phases[0].parts[1].weak=1;
  moved.arena.phases[0].parts[2].weak=2;
  assert.equal(e.T.simulate(moved).turns[0].roundDamage,a.damage-a.parts[0].damage);
  const targets=(move,at=12)=>B.targets({moves:{normal:move}},p.arena.phases[0],at,p.units[0],{},{id:0}).map(x=>x.cell);
  assert.deepEqual(targets({target:'skip'}),[11]);
  assert.deepEqual(targets({target:'back'}),[13]);
  assert.deepEqual(targets({target:'fixed',cell:14,offsets:[[1,0],[0,0]]}),[]);
  assert.deepEqual(targets({target:'all'}),[10,11,13,15]);
  assert.deepEqual(targets({target:'front'},0),[]);
  p.units[0].prop=80;
  assert.equal(e.T.simulate(p).total,baseline.total);
  for(const element of elements)for(const bonus of [true,false]){
    const q=structuredClone(p),phase=q.arena.phases[0];
    phase.element=element;
    phase.match=Object.fromEntries(elements.map(k=>[k,{out:bonus?1.5:1,in:bonus?2:1,bonus}]));
    const v=e.T.simulate(q),first=v.turns[0].rows[0];
    assert.equal(first.damage>2*a.damage,bonus);
    if(!bonus)assert.equal(first.damage,a.damage);
    assert.equal(first.incoming,a.incoming*(bonus?2:1));
    assert.equal(v.turns[1].roundDamage,baseline.turns[1].roundDamage);
    const k=adapter({event:{template:q}}).prepare(q);
    assert.equal(fixedCache(k,q,e.T).evaluate(k.input).total,v.total);
    assert.equal(e.T.simulate(e.T.clean(JSON.parse(JSON.stringify(e.T.recorded(q))))).total,v.total);
  }
  const bad=phase=>()=>B.arena({...arena,phases:[phase]},2);
  assert.throws(bad({turn:1,element:'火',parts}));
  assert.throws(bad({turn:1,element:'無',parts:[parts[0],parts[0]]}));
  assert.throws(bad({turn:2,element:'無',parts}));
  assert.throws(()=>B.arena({...arena,entities:[{}]},2),/召喚/);
});
test('exclusive equipment rolls use both item menus and unordered triples without rewriting extra',()=>{
  const B=require('../src/planner.js').battle,{rolls}=require('../tools/ai/loadout.cjs');
  let count=0;
  for(const w of B.items.values()){
    if(!w.characterId||!w.extra.length)continue;
    const before=JSON.stringify(w.extra),n=w.sub.length;
    const opts=[...rolls(w)];
    assert.equal(opts.length,w.main1.length*w.main2.length*n*(n+1)*(n+2)/6);
    assert.equal(new Set(opts.map(x=>JSON.stringify(x))).size,opts.length);
    for(const x of opts){
      assert.equal(x.subs.length,3);
      assert(w.main1.some(a=>a.key===x.main1)&&w.main2.some(a=>a.key===x.main2));
      assert(!('extra' in x));
    }
    assert.equal(JSON.stringify(w.extra),before);
    count++;
  }
  assert(count>0);
});

test('scripted effects count hit cells once, respect opening SP and preserve old conversions',()=>{
  const T=require('../src/planner.js'),B=require('../src/book.js');
  const c=T.battle.skins.get('Olivier_2'),row=B.rowFor(c,5,true);
  assert(B.convert(c,row).omitted.includes('applyActionSp_increase'));
  const [p]=initial({id:'refund',engine:'fixed-v1',catalog:'test',scope:'parts-v1',allCrit:true,
    arena:{phases:[{turn:1,element:'無',parts:[{cell:0},{cell:1},{cell:3}]}],
      moves:{Olivier_2:{target:'all'}}},
    boss:{name:'測試',hp:999999999,def:0,initial:2,regen:0,normal:1,chain:10},
    rounds:[1,3].map(()=>({boss:'測試',area:[],incoming:0,incomingType:'物',clear:0,delta:0,scale:100})),
    team:[{name:'奧利維爾',skills:[{id:c.costumeId,level:5,potential:true}]}],
    seeds:[{actions:[[4],[0]]}]},'refund');
  const v=T.simulate(p);
  assert.equal(v.turns[0].spent,2);
  assert.equal(v.turns[0].gain,3);
  assert.equal(v.turns[1].start,3);
  assert.equal(T.simulate(T.clean(JSON.parse(JSON.stringify(T.recorded(p))))).turns[1].start,3);
  assert.equal(T.prepareScreen(p)(p).total,v.total);
  p.initial=1;
  assert(T.simulate(p).errors>0);
  const focus=T.battle.skins.get('Zenith_1');
  assert(B.convert(focus,B.rowFor(focus,5,true),'parts-v1').omitted.includes('applyConcentratedFire'));
  assert.deepEqual(B.convert(focus,B.rowFor(focus,5,true),'single-neutral').omitted,[]);
});
test('factorial effects require every control at the same horizon, niches survive a total-only cutoff',()=>{
  const d=require('../tools/ai/discovery.cjs');
  const x=d.factorial(['A','B'],i=>({valid:true,total:[500,480,490,620][i],kill:0}));
  assert.equal(x.interaction,150);
  assert.equal(d.factorial(['A','B','C'],i=>({valid:true,total:100+i+(i===7?24:0),kill:0})).interaction,24);
  assert.equal(d.factorial(['A','B'],i=>({valid:i!==1,total:i,kill:0})).interaction,null);
  assert.equal(d.factorial(['A','B'],i=>({valid:true,total:i,kill:i===3?7:0})).interaction,null);
  const rows=Array.from({length:32},(_,i)=>({core:i,total:500-i,kill:0,metrics:[0,500-i,i===31?300:100,0,0,i===28?30:0,0,0]}));
  assert.deepEqual(d.select(rows,3).map(x=>x.core),[0,31,28]);
  const front=d.pareto(rows);
  assert.deepEqual(front.map(x=>x.core),[0,28,31]);
  assert.equal(d.admit(front,rows[31]),false);
  assert.deepEqual(d.advantages(rows[31].metrics,rows[0].metrics),['peak']);
});

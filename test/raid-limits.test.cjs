'use strict';
require('./isolated-state.cjs');
const test=require('node:test'),assert=require('node:assert/strict');
const {T,S,equipNew,piece}=require('../tools/raid-search.cjs');const {encode,decode}=require('../tools/raid-review.cjs');let p=S.preset(false);p.units[0].equipment[4]=piece('守護的龍鱗','HP%');p.units[3].equipment[3]=piece('毒蛇之手','MATK%');p.units[3].equipment[4]=piece('守護的龍鱗','MATK%');
const build=(target,profile)=>{
  let q=T.copy(p);
  q.rounds.length=(target+1)/2;
  return equipNew(q,profile);
};
test('聯合戰搜尋強制檢查 SP，回合結束與下輪起始都不超過 30',()=>{
  const {prepare}=require('../tools/raid-search.cjs');
  for(const target of [13,15]){
    const p=build(target,{});
    assert.throws(()=>prepare(p,{strict:false}),/當回合可用 SP/);
    // Reject nonstandard SP settings before simulation or history encoding.
    const {validateNew}=require('../tools/raid-search.cjs');
    for (const field of ['cap','initial','regen','normal','delta']) {
      const q=T.copy(p);
      if (field==='delta') q.rounds[1].delta=-1;
      else q[field]--;
      assert.throws(()=>prepare(q),/上限 30 SP/);
      assert.throws(()=>validateNew(q),/上限 30 SP/);
    }
    const k=prepare(p),rows=k.input.slice(0,3);
    for(const r of rows){
      r.a.fill(0,0,8);
      r.o=[2,6,5,4,7,0,1,3];
      r.p=[5,7,13,9,1,3,11,19,0];
      r.g=0;
    }
    const z=k.evaluate(rows,true);
    assert.ok(z.trace.every(t=>t.spend<=t.start && t.end>=0));
    assert.deepEqual(z.trace.map(t=>[t.start,t.spend,t.end]),[[15,3,20],[30,0,30],[30,0,30]]);
  }
});
test('新方案按每位主力分開檢查三件裝備，魔獸裝固定 24 分',()=>{
  const tiers=new Set();
  for(let n=0;n<4;n++)for(let d=0;d<4;d++){
    let profile={weapon:[],gloves:[]};
    for(let [i,v]of [[6,n],[7,d]]){
      if(v&1)profile.weapon.push(i);
      if(v&2)profile.gloves.push(i);
    }
    for(let target of [13,15]){
      if(target===15&&(n===3||d===3)){
        assert.throws(()=>build(target,profile),/71 分/);
        continue;
      }
      const a=build(target,profile),b=decode(encode(a));
      const scores=q=>q.units.map(u=>u.equipment.map(e=>[e.id,e.ref]));
      assert.deepEqual(scores(a),scores(b));
      for(let u of b.units)for(let e of u.equipment){
        const w=T.battle.items.get(e.id);
        if(w.fixedRef)assert.equal(e.ref,24);
        else if(['Armor','Helmet'].includes(w.part))assert.equal(e.ref,23);
        assert.equal(e.subs.length,3);
      }
      tiers.add(T.battle.carryTier(b));
    }
  }
  assert.equal(tiers.size,7);
  for(let v of [[8],[5],[7,7],[-1],[0.5],25])assert.throws(()=>build(13,{gloves:v}));
});
test('提前到 T11 或延後到 T15 的二號機保留登場當輪的普攻',()=>{
  const row=encode(build(15,{weapon:[6],gloves:[7]}));
  const cast=row.turns.findIndex(r=>r[3][2]===12);
  assert.equal(cast,5);
  for(const j of [4,5,6])for(const move of [0,4]){
    const input=T.copy(row);
    input.turns[cast][3][2]=0;
    input.turns[j][3][2]=12;
    for(let [i,r]of input.turns.entries()) r[3][8]=i<=j?-4:i===j+1?move:4;
    const q=decode(input);
    assert.equal(q.units[8].join,2*j+3);
    assert.deepEqual(encode(q).turns,input.turns);
  }
});
test('二號機召喚當輪先受到收縮水壓，死亡後不再行動',()=>{
  const {prepare}=require('../tools/raid-search.cjs');
  const base=require('../tools/ai/library.cjs').seeds().find(c=>c.rule==='carry71' && c.title.includes('六條物防保住二號機')).p;
  for (const [n,damage,hp] of [[0,29219,0],[5,20644,0],[6,18928,1584]]){
    const raw=T.copy(base);
    for(let i=n;i<6;i++)raw.units[2].equipment[Math.floor(i/3)].subs[i%3]='MATK%';
    const q=T.clean(raw), k=prepare(q),z=k.evaluate(k.input,true),v=T.simulate(q);
    const hit={i:8,hpBefore:20512,damage,hp};
    assert.deepEqual(v.turns[5].arrival,hit);
    assert.deepEqual(z.trace[5].arrival,hit);
    assert.deepEqual(T.recorded(q).rounds[5].combatLog.arrival,hit);
    assert.equal(z.death,hp?0:12);
    assert.equal(z.total,v.total);
    assert.equal(v.turns[6].rows.some(r=>r.i===8),hp>0);
  }
});
test('克蕾西亞是 C3 唯一目標時，快算能剔除滿血仍會倒下的裝備',()=>{
  const {prepare}=require('../tools/raid-search.cjs');
  const base=require('../tools/ai/library.cjs').seeds().find(c=>c.rule==='carry71' && c.title.includes('克蕾西亞 C3 單獨誘敵')).p;
  for(const fragile of [false,true]){
    const q=T.copy(base);
    if(fragile)q.units[4].equipment[2]=piece('銀河王冠','MATK%','MDEF','HP%');
    const a=equipNew(q,{weapon:[6,7],gloves:[6,7]}),k=prepare(a),v=T.simulate(a);
    assert.equal(k.evaluate(k.input).death,fragile?4:0);
    assert.equal(v.turns[1].rows.find(r=>r.i===4).hpAfterHit,fragile?0:5980);
  }
});
test('新搜尋篩除 T10 克蕾西亞滿血也無法承受的物理單擊',()=>{
  const {prepare}=require('../tools/raid-search.cjs');
  const q=build(13,{weapon:[6,7],gloves:[6,7]});
  q.units[4].equipment[1]=piece('業火長袍','MATK%');
  q.units[4].equipment[2]=piece('銀河王冠','MATK%','MDEF','HP%');
  const k=prepare(equipNew(q,{weapon:[6,7],gloves:[6,7]}));
  for(const pos of [10,23]){
    const x=[
      [[8,2,14,7,12,9,3,13,0],'12430657',[0,16,31,0,0,56,0,68,-1],0],
      [[7,21,1,17,15,5,13,11,0],'03154276',[15,0,0,84,0,56,62,72,-1],0],
      [[17,18,10,16,12,7,11,13,0],'01354267',[8,23,0,80,51,56,66,72,-1],0],
      [[7,2,12,6,8,17,13,11,0],'03452617',[4,25,0,0,0,56,61,68,-1],3],
      [[7,6,12,14,pos,17,11,13,0],'01345267',[15,22,31,80,50,56,0,72,-1],2],
      [[7,6,14,8,12,17,13,11,0],'03452167',[8,26,88,84,52,56,63,68,-1],1],
      [[6,17,13,5,11,7,10,12,16],'01342567',[8,23,0,80,51,0,66,78,1],0],
    ].map(([p,order,a,g])=>({p,o:[...order].map(Number),a,g}));
    const z=k.evaluate(x),v=T.simulate(k.restore(x));
    assert.equal(v.errors,0);
    assert.equal(z.death,pos===10?10:0);
    assert.equal(v.turns[4].rows.find(r=>r.i===4).hpAfterHit===0,pos===10);
  }
});
test('淨化巫女單獨承受契約後失去減費，雙風保留增強',()=>{
  const {prepare}=require('../tools/raid-search.cjs');
  const q=build(13,{weapon:[6,7],gloves:[6,7]});
  const k=prepare(q),x=k.input.slice(0,3);
  for(let r of x){
    r.p=[7,1,21,12,15,17,11,13,0];
    r.o=[7,0,3,5,4,2,6,1];
    r.g=0;
    r.a.fill(0,0,8);
  }
  x[0].a[0]=4;
  x[1].a[3]=84;
  x[2].a[3]=80;
  const z=k.evaluate(x,true),hit=z.trace[1];
  assert.equal(hit.contractActor,3);
  assert.equal(hit.wiped,false);
  assert.equal(hit.deductUntil[3],0);
  assert.equal(hit.shrineUntil[3],0);
  assert.deepEqual(hit.shrineUntil.slice(6,8),[9,9]);
  assert.equal(z.trace[2].costs.find(r=>r.a===3).sp,1);
  x[1].p[4]=10;
  assert.equal(k.evaluate(x),null);
});
test('克蕾西亞僅在單人 C3 契約套用較低的校準值',()=>{
  const {prepare}=require('../tools/raid-search.cjs');
  const q=build(15,{weapon:[6,7]});
  q.units[4].equipment[1]=piece('業火長袍','MATK%');
  q.units[4].equipment[2]=piece('殺戮頭盔',['DEF','DEF','CDMG']);
  const k=prepare(equipNew(q,{weapon:[6,7]})),x=k.input.slice(0,3);
  for(const r of x){
    r.g=0;
    r.p=[7,1,3,9,10,17,11,13,0];
    r.a.fill(0,0,8);
  }
  const v=k.loadouts[1][4];
  const factor=(1-Math.min(90,v.def)/100)*v.element.incoming;
  assert.ok(v.hp>T.battle.floor(T.battle.raid.calibration.contractSoloC3*factor));
  assert.ok(v.hp<=T.battle.floor(T.battle.raid.calibration.contract*factor));
  assert.equal(k.evaluate(x).death,4);
  x[1].p[4]=12;
  assert.equal(k.evaluate(x).death,0);
});
test('只驗證本批新增的排軸和每輪裝備',()=>{
  const {validateNew}=require('../tools/raid-search.cjs');
  const {review}=require('../tools/raid-review.cjs');
  for(const c of require('../tools/ai/library.cjs').seeds().filter(c=>c.rule==='carry71')){
    validateNew(c.p);
    const v=T.simulate(c.p);
    assert.equal(review({p:c.p,total:v.total,ally:c.total}).total,c.total);
    const audit=T.recorded(c.p);
    for(const [j,t] of v.turns.entries()) for (const row of t.rows){
      if(!row.hit)continue;
      const saved=audit.rounds[j].combatLog.rows.find(x=>x.i===row.i);
      assert.equal(saved.hpAfterHit,row.hpAfterHit);
      assert.ok(row.hpAfterHit>0&&row.hpAfterHit<=row.hp);
    }
  }
});
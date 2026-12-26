'use strict';
const {check,json}=require('./catalog.cjs');
const {engine,seed,inputKey,exact}=require('./store.cjs');
const {verifyPlan,complete}=require('./replay.cjs');
const {better}=require('./records.cjs');
const {grades}=require('./competition.cjs');
const {number}=require('./archive.cjs');

// Enumerate multisets, not 6 permutations of the same three substats.
// Main lines use their own item lists. No changes to the item's fixed extra.
function* rolls(w){
  const keys=w.sub.map(x=>x.key).sort();
  for(const a of w.main1)for(const b of w.main2)
    for(let i=0;i<keys.length;i++)for(let j=i;j<keys.length;j++)for(let k=j;k<keys.length;k++)
      yield {main1:a.key,main2:b.key,subs:[keys[i],keys[j],keys[k]]};
}
const signature=a=>json([a.id,a.main1,a.main2,...a.subs.slice().sort()]);
const vector=p=>[p.atk,p.crit,p.rate,p.prop,p.hp,p.def,p.mr];
function menus(B,p,slot){
  const menus=[];
  for(const [i,u] of p.units.entries()){
    if(slot!==undefined&&i+1!==slot||u.autoET||u.name==='ET001')continue;
    const kit=B.gear(u);
    for(const [j,old] of kit.equipment.entries()){
      const w=B.items.get(old.id);
      const options=[w];
      // Only a same-slot, same-grade replacement is legal. A 24-point
      // Viper cannot become an exclusive accessory.
      if(!w.fixedRef&&!(w.part==='Jewelry'&&old.ref===24)){
        for(const item of B.items.values())if(item.part===w.part&&item.characterId&&item.character===u.name&&
          item.weaponId!==old.id&&!item.fixedRef&&!item.wornOnly)options.push(item);
      }
      const seen=new Set([json(vector(B.panel(u,kit)))]);
      const offense=[],guard=[],balanced=[];
      for(const item of options)for(const choice of rolls(item)){
        const piece={...old,...choice,id:item.weaponId};
        if(signature(piece)===signature(old))continue;
        kit.equipment[j]=piece;
        const panel=B.panel(u,kit),key=json(vector(panel));
        if(seen.has(key))continue;
        seen.add(key);
        const power=panel.atk*(1+(panel.crit+6*Math.max(0,panel.rate-100))*
          (p.allCrit?1:Math.min(1,panel.rate/100))/100);
        const survival=panel.hp/(1-Math.min(90,panel.def,panel.mr)/100);
        const option={piece,power,survival};
        offense.push(option);guard.push(option);balanced.push(option);
      }
      kit.equipment[j]=old;
      offense.sort((a,b)=>b.power-a.power);
      guard.sort((a,b)=>b.survival-a.survival);
      balanced.sort((a,b)=>b.power*b.survival-a.power*a.survival);
      const set=new Set();
      for(let n=0;n<offense.length;n++)for(const a of [offense,guard,balanced])set.add(a[n].piece);
      if(set.size)menus.push({i,j,part:w.part,choices:[...set]});
    }
  }
  return menus;
}
function validResult(e,m,p,lock){
  const q=e.validateNew(p),data=e.encode(q);
  check(grades(m,data)===lock,'詞條或換人不得改變煉製分配');
  const v=e.T.simulate(q);
  if(e.fixed&&q.units.some(u=>u.equipment.some(a=>a.ref===24))){
    const inv=require('./inventory.cjs'),base=inv.basePlan(e,data);
    const actors=inv.attackers(base,e.T.simulate(base));
    if(inv.slots(e.T.battle,q).flat().some(i=>!actors.includes(i)))return;
  }
  if(!complete(v,q.rounds.length)||!e.fixed&&!v.native16)return;
  const total=v.total-v.turns.at(-1).secondTick;
  // A historical record threshold can exceed boss HP. It governs promotion,
  // never the legality of an otherwise complete kill.
  if(v.kill&&total<m.event.boss.hp)return;
  return {p:q,data,v,total,kill:v.kill};
}
function source(ctx,id){
  const {m,db}=ctx;
  const c=seed(db,id),e=engine(ctx);
  check(c.rule===m.rule,'請用當期有效重播');
  const {p,v}=verifyPlan(e,c,m);
  const lock=grades(m,c.data);
  const group=db.prepare('SELECT pool FROM usable_rank WHERE uid=?').get(c.id)?.pool;
  check(group,'無有效同級組');
  return {c,e,p,v,lock,group};
}
function persist(ctx,src,r,parents=[src.c.id]){
  const {c,e}=src;
  check(grades(ctx.m,r.data)===src.lock,'不可跨組儲存');
  const original=JSON.stringify(require('./inventory.cjs').slots(e.T.battle,src.p));
  check(JSON.stringify(require('./inventory.cjs').slots(e.T.battle,r.p))===original,'煉製分數不符');
  const out=require('./tactics.cjs').save({...ctx,c,e},r,parents);
  const inv=require('./inventory.cjs');
  if(inv.available(ctx.db)){
    const child=seed(ctx.db,out.id);
    ctx.db.prepare('INSERT OR IGNORE INTO inventory_plan(mode,uid) SELECT mode,? FROM inventory_plan WHERE uid=?').run(child.id,c.id);
  }
  return out;
}
function tune(ctx,{id,slot,budget=96,offset=0}){
  const {db,m}=ctx,src=source(ctx,id),{p,e,c,lock}=src;
  check(Number.isInteger(budget)&&budget>=1&&budget<=4096&&Number.isSafeInteger(offset)&&offset>=0,'詞條預算 1～4096');
  check(slot===undefined||slot>=1&&slot<=p.units.length,'隊員格超出範圍');
  const list=menus(e.T.battle,p,slot);
  let best={p,v:src.v,total:c.total,kill:c.kill,data:c.data},computed=0,valid=0,skipped=0;
  const seen=new Set(),excluded=db.prepare('SELECT 1 FROM replay_results WHERE exact=?');
  const changes=new Map();
  let winner,added=0;
  // Coordinate descent: retain each verified improvement before considering
  // the next slot. Round-robin across pieces prevents a weapon consuming all trials.
  const count=Math.max(0,...list.map(x=>x.choices.length));
  for(let n=0;n<count&&computed<budget;n++)for(const {i,j,part,choices} of list){
    if(computed>=budget)break;
    if(n>=choices.length)continue;
    const piece=choices[(n+offset)%choices.length];
    const q=structuredClone(best.p);
    q.units[i].equipment[j]=piece;
    const data=e.encode(q),key=exact(inputKey(data),data.turns);
    if(key===c.exact||key===exact(inputKey(best.data),best.data.turns)||seen.has(key)||excluded.get(key)){skipped++;continue}
    seen.add(key);
    computed++;
    let result;
    try{result=validResult(e,m,q,lock)}
    catch(error){
      // A seasonal codec can require a Viper even in a 23-point slot.
      if(e.fixed||!error.message.includes('毒蛇之手'))throw error;
      continue;
    }
    if(!result)continue;
    valid++;
    const row=ctx.preview&&persist(ctx,src,result);
    if(row?.added)added++;
    if(!better(result.kill,result.total,best.kill,best.total))continue;
    best=result;winner=row;
    changes.set(i+'/'+j,[i+1,part,e.T.battle.items.get(piece.id).name,piece.main1,piece.main2,piece.subs]);
  }
  const saved=changes.size?(winner||persist(ctx,src,best)):{id:number(db,c)};
  return {...saved,group:src.group,computed,valid,skipped,slots:list.length,changes:[...changes.values()],
    kill:best.kill,total:best.total,delta:best.total-c.total,verified:ctx.preview?added:+!!saved.added};
}
module.exports={tune,source,persist,validResult,rolls};

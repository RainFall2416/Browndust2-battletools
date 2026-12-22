'use strict';
const {check}=require('./catalog.cjs');
// The original file is part of the engine digest for existing single24 seasons.
const previous=require('./refinement-v1.cjs');

function gear(B,u,primary,carry,magicGuard){
  const kit=previous.gear(B,u,false,carry,magicGuard);
  if(primary)kit.equipment.find(e=>B.items.get(e.id).name==='毒蛇之手').override=24;
  return kit;
}
function checkLevels(B,units){
  let main;
  for(const [i,u] of units.entries()){
    for(const e of u.equipment){
      const w=B.items.get(e.id);
      if(w.fixedRef){
        check(e.ref===w.fixedRef&&!u.skills.some(s=>s.power>0),'魔獸裝只供純輔助使用，保留固定分數');
      }else if(e.ref!==23){
        check(main===undefined&&e.ref===24&&w.name==='毒蛇之手','全隊僅主輸出一件毒蛇之手 24 分，其餘一般裝備 23 分');
        main=i;
      }
    }
  }
  // Unequipped observation scripts are valid during boss research.
  if(units.some(u=>u.equipment.length))check(main!==undefined,'缺少主輸出的 24 分毒蛇之手');
  return main;
}
function water(raw,policy){
  const old=previous.water(raw);
  if(policy==='single24')return old;
  return {...old,
    decode(d){
      if(d.primary===undefined&&policy!=='ring24')return raw.decode(d);
      check(d.primary===6||d.primary===7,'水王主輸出須為第 7 或 8 格');
      const p=raw.decode({...d,ref:23,profile:{}});
      const ring=p.units[13-d.primary].equipment.find(e=>raw.T.battle.items.get(e.id).name==='毒蛇之手');
      check(ring,'次輸出缺少毒蛇之手');
      ring.ref=ring.override=23;
      return raw.T.clean(p);
    },
    validateNew(p){
      const B=raw.T.battle;
      if(policy!=='ring24'&&old.encode(p).primary===undefined)return raw.validateNew(p);
      check([6,7].includes(checkLevels(B,p.units)),'水王主輸出須為第 7 或 8 格');
      // Run the original raid checks on a copy, never upgrade the candidate.
      raw.validateNew(raw.equip(structuredClone(p),23,{}));
      return p;
    }
  };
}
function allocate(e,data){
  const {complete}=require('./replay.cjs');
  return [6,7].map(primary=>{
    const p=e.validateNew(e.decode({...data,primary})),v=e.T.simulate(p);
    return {p,v,total:v.total-v.turns.at(-1).secondTick};
  }).filter(({p,v})=>v.native16&&complete(v,p.rounds.length))
    .sort((a,b)=>(a.v.kill||99)-(b.v.kill||99)||b.total-a.total)[0];
}
module.exports={gear,checkLevels,water,allocate};

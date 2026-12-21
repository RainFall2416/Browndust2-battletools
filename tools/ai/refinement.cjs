'use strict';
const {check}=require('./catalog.cjs');
const high=new Set(['Weapon','Gloves','Jewelry']);
const level=(part,main)=>main&&high.has(part)?24:23;

// Role estimates only initialise a draft. The model can keep a different
// primary by exchanging the three grades together before measuring a seed.
function gear(B,u,primary,carry,magicGuard){
  const magic=u.atkType==='魔',attack=magic?'MATK%':'ATK%';
  const names=[magic?'毀滅者之眼':'雷霆槌子',magicGuard?'業火長袍':'不死黃金盔甲',
    magicGuard?'銀河王冠':'死亡頭盔',carry?'毒蛇之手':'魅惑之眼',magic?'背叛的束縛':'神王的銀臂'];
  return {ref:23,equipment:names.map(name=>{
    const item=[...B.items.values()].find(w=>w.name===name&&!w.characterId&&!w.fixedRef);
    check(item,'圖鑑缺少基準裝備 '+name);
    const sub=item.sub.some(x=>x.key===attack)?attack:carry?'CDMG':'HP%';
    return {id:item.weaponId,main1:item.main1[0].key,main2:item.main2[0].key,
      subs:carry?[sub,sub,'CDMG']:['HP%','HP%',sub],override:level(item.part,primary)};
  })};
}
function checkLevels(B,units){
  let main;
  for(const u of units){
    const slots=u.equipment.map(e=>({item:B.items.get(e.id),ref:e.ref}));
    const primary=slots.some(x=>!x.item.fixedRef&&x.ref===24);
    if(primary){
      check(!main,'只有一名主輸出可用一般 24 分裝備');
      main=u.name;
      check(slots.some(x=>x.item.name==='毒蛇之手')&&slots.length===5,'主輸出須含毒蛇之手及五件裝備');
    }
    for(const {item,ref} of slots){
      if(item.fixedRef){
        check(!primary&&!u.skills.some(s=>s.power>0),'魔獸裝只供純輔助使用');
      }else check(ref===level(item.part,primary),u.name+' 的裝備不符主輸出三件 24、其餘 23 的基準');
    }
  }
}

// Legacy water input implicitly gave both carries a 24-point ring. New
// seasons encode the primary explicitly. Keep old inputs byte-identical.
function standard(raw,d,primary){
  check(primary===6||primary===7,'水王主輸出須為第 7 或 8 格');
  const p=raw.decode({...d,ref:23,profile:{weapon:[primary],gloves:[primary]}});
  const second=p.units[13-primary];
  const ring=second.equipment.find(e=>raw.T.battle.items.get(e.id).name==='毒蛇之手');
  check(ring,'次輸出缺少毒蛇之手');
  ring.ref=ring.override=23;
  return raw.T.clean(p);
}
function water(raw){
  function primary(p){
    const low=[6,7].filter(i=>p.units[i].equipment.some(e=>raw.T.battle.items.get(e.id).name==='毒蛇之手'&&e.ref===23));
    if(!low.length)return;
    check(low.length===1,'只能有一名主輸出');
    return 13-low[0];
  }
  return {...raw,
    decode:d=>d.primary===undefined?raw.decode(d):standard(raw,d,d.primary),
    encode(p){
      const d=raw.encode(p),i=primary(p);
      return i===undefined?d:{...d,primary:i};
    },
    validateNew(p){
      const main=primary(p);
      if(main===undefined)return raw.validateNew(p);
      for(const [i,u] of p.units.entries())for(const e of u.equipment){
        const w=raw.T.battle.items.get(e.id);
        check(e.ref===(w.fixedRef??level(w.part,i===main)),'本期裝備等級不符 '+u.name);
      }
      // Check the historical non-equipment invariants on a disposable copy.
      raw.validateNew(raw.equip(structuredClone(p),23,{}));
      return p;
    }
  };
}
function tier(m){return m.refinement==='single24'?'primary':'both'}
module.exports={gear,checkLevels,water,tier};

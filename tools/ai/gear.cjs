'use strict';
const water=require('./water-season.cjs');
const {check}=require('./catalog.cjs');
const inventory=require('./inventory.cjs');
// Historical "both" also includes support upgrades. Reuse the exact subset
// without duplicating its fingerprints, F numbers or same-turn grade lock.
const allGrades='[23,null,[6,7],[6,7]]';
const allFilter=`json_extract(data,'$.ref','$.primary','$.profile.weapon','$.profile.gloves')='${allGrades}'`;
const isAll=d=>JSON.stringify([d.ref,d.primary,d.profile?.weapon,d.profile?.gloves])===allGrades;

// A panel-only benchmark has no reproducible grades. Never infer them
// from a comparison replay. A full same-turn record always takes priority.
function resolve(ctx,target,record,gear,input){
  const {db,m}=ctx;
  const baseline=gear==='locked'&&db.prepare('SELECT 1 FROM trophy WHERE num=1 AND turn=0 AND uid NOT IN (SELECT uid FROM replay_flag)').get();
  const ref=record?.id&&record.turn<=target&&record.id!==m.benchmark.ref?record.id:baseline?'R1':null;
  const bound=ref?require('./store.cjs').seed(db,ref):null;
  if(bound)check(bound.target===target,'原軸目標長度不符');
  if(bound&&ctx.group)check(db.prepare('SELECT 1 FROM usable_rank WHERE pool=? AND uid=?').get(ctx.group,bound.id),'原軸同級組不符');
  const mode=gear??(bound?'locked':!input?inventory.empty:m.engine==='fixed-v1'?'original':input?.tier==='main24'||m.refinement==='single24'?'main24':
    input&&input.tier!=='primary'?'original':'ring24');
  check(!gear||inventory.automatic(gear)||['ring24','main24','all24','locked'].includes(gear),'gear 請用 auto、ring24、main24、all24 或 locked');
  check(mode!=='locked'||bound,'locked 需要同回合有效紀錄的完整配裝，面板不能代替原裝');
  check(!bound||mode==='locked','同回合刷新須使用 --gear locked');
  if(inventory.automatic(mode)){
    check(['water-v1','fixed-v1'].includes(m.engine),'引擎未提供配裝介面');
    check(mode===inventory.empty||(!record||record.turn>target),'僅允許縮短回合時升裝');
    return {mode,tier:mode,bound};
  }
  if(m.engine==='fixed-v1'){
    check(['locked','original'].includes(mode),'固定劇本請用件數或鎖裝');
    return {mode,tier:'fixed',bound};
  }
  if(mode==='all24'){
    check(m.id==='water-001'&&target===water.short&&(!record||record.turn>target),'all24 僅供本期 T13 縮短回合');
    check(!input||input.tier==='both'&&isAll(input.data),'指定種子與雙輸出配裝不符');
    return {mode,tier:'both',bound};
  }
  check(mode!=='main24'||m.refinement==='single24'||target===water.short&&(!record||record.turn>target),
    'main24 只允許縮短回合，不能用於同回合刷溢傷');
  check(mode!=='ring24'||m.refinement!=='single24','此舊期別固定主輸出三件 24');
  const tier=bound?.tier??(mode==='main24'&&m.refinement!=='single24'?'main24':
    mode==='original'?input.tier:'primary');
  check(!input||input.tier===tier,'指定種子與配裝模式不符');
  return {mode,tier,bound};
}

// Read the actual decoded slots. Reject any mismatch before dispatching
// work, even if the row is indexed under the requested tier.
function inspect(e,c,mode){
  const p=e.validateNew(e.decode(c.data));
  const grades=i=>{
    const u=p.units[i];
    return ['Weapon','Jewelry','Gloves'].map(part=>{
      const item=u.equipment.find(x=>e.T.battle.items.get(x.id).part===part);
      check(item&&(part!=='Jewelry'||e.T.battle.items.get(item.id).name==='毒蛇之手'),'缺少輸出裝備');
      return item.ref;
    }).join('/');
  };
  const i=c.data.primary;
  if(inventory.automatic(mode))return inventory.inspect(e,p,mode);
  if(e.fixed||Array.isArray(i)){
    check(mode==='locked'||mode==='original','自訂配裝與指定配裝不符');
    const {limits,...actual}=inventory.inspect(e,p,'auto-7-7-7');
    return actual;
  }
  if(mode==='all24'){
    const main=grades(6),secondary=grades(7);
    check(isAll(c.data)&&main==='24/24/24'&&secondary==='24/24/24','兩名輸出都須武器、毒蛇、手部 24');
    for(const [n,u] of p.units.entries())for(const a of u.equipment){
      const w=e.T.battle.items.get(a.id);
      const raised=(n===6||n===7)&&['Weapon','Jewelry','Gloves'].includes(w.part);
      check(a.ref===(w.fixedRef??(raised?24:23)),'雙輸出模式有額外升裝 '+u.name);
    }
    return {primary:p.units[6].name,main,secondaryName:p.units[7].name,secondary};
  }
  if(i===undefined){
    check(mode==='original'||mode==='locked','缺少指定主輸出');
    return {slot7:grades(6),slot8:grades(7)};
  }
  const main=grades(i),secondary=grades(13-i);
  if(mode!=='locked'){
    check(main===(mode==='main24'?'24/24/24':'23/24/23')&&secondary==='23/23/23',
      '實際配裝與 '+mode+' 不符，拒絕搜尋');
  }
  return {primary:p.units[i].name,main,secondary};
}
module.exports={resolve,inspect,allFilter,allGrades,isAll};

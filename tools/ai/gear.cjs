'use strict';
const {check}=require('./catalog.cjs');
const {get}=require('./store.cjs');

// A panel-only benchmark has no reproducible grades. Never infer them
// from a comparison replay. A full same-turn record always takes priority.
function resolve(ctx,target,record,gear,input){
  const {db,m}=ctx;
  const bound=record?.turn===target&&record.id!==m.benchmark.ref?get(db,record.id):null;
  const mode=gear??(bound?'locked':input?.tier==='main24'||m.refinement==='single24'?'main24':
    input&&input.tier!=='primary'?'original':'ring24');
  check(!gear||['ring24','main24','locked'].includes(gear),'gear 請用 ring24、main24 或 locked');
  check(mode!=='locked'||bound,'locked 需要同回合有效紀錄的完整配裝，面板不能代替原裝');
  check(!bound||mode==='locked','同回合刷新須使用 --gear locked');
  check(mode!=='main24'||m.refinement==='single24'||target===13&&(!record||record.turn>target),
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
module.exports={resolve,inspect};

'use strict';
// Compile neutral-only effects into the new boss template. The serialized
// template is also used by fast search, full simulation and the offline pages.
// No existing locked template or shared character data is rewritten.
const {initial}=require('./fixed.cjs');
const {check}=require('./catalog.cjs');
const applicable=f=>f.kind!=='prop'&&f.kind!=='light';
function neutral(spec,id){
  const plans=initial(spec,id);
  const B=require('../../src/planner.js').battle;
  require('./refinement.cjs').checkLevels(B,plans[0].units);
  for(const p of plans)for(const u of p.units){
    for(const s of u.skills)s.fx=s.fx.filter(applicable);
    // The standard planner adds equipment ADMG at the point of impact.
    // Fail closed until loadouts can separate it from the other stats.
    check(B.panel(u).prop===0,u.name+' 的裝備或養成含屬性增傷，尚不支援在無屬性劇本結算');
  }
  return plans;
}
module.exports={applicable,neutral};

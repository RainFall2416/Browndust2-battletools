'use strict';
// Compile neutral-only effects into the new boss template. The serialized
// template is also used by fast search, full simulation and the offline pages.
// No existing locked template or shared character data is rewritten.
const {initial}=require('./fixed.cjs');
const applicable=f=>f.kind!=='prop'&&f.kind!=='light';
function neutral(spec,id){
  const plans=initial(spec,id);
  const B=require('../../src/planner.js').battle;
  require('./inventory.cjs').levels(B,plans[0].units);
  // Neutrality is resolved at impact. Keep mixed skills and equipment intact.
  // Legacy single-target profiles also omit property-only buffs as before.
  if(spec.scope==='single-neutral')
    for(const p of plans)for(const u of p.units)for(const s of u.skills)s.fx=s.fx.filter(applicable);
  return plans;
}
module.exports={applicable,neutral};

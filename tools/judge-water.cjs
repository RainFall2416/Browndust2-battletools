'use strict';
// Post-search only. Never expose a reference, a native preset or a score
// threshold to the blind process. Read the archived season without activating it.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const digest=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
const root=path.resolve(__dirname,'..','private/solver/experiments');
function sealed(name){
  assert.match(name,/^blind-water-[a-zA-Z0-9_-]{6}$/);
  const file=path.join(root,name,'result.json'),bytes=fs.readFileSync(file);
  assert.equal(digest(bytes),fs.readFileSync(file+'.sha256','utf8').trim(),'盲測結果校驗失敗');
  const data=JSON.parse(bytes);
  assert.equal(data.report.model,'waterRaid-general');
  assert.equal(data.report.best,data.results[0].total);
  return {...data,name};
}
function main(names){
  assert(names.length,'提供已封存的 blind-water-XXXXXX 資料夾名稱');
  const runs=names.map(sealed);
  assert.equal(new Set(runs.map(r=>r.report.seed)).size,runs.length,'重複種子');
  const store=require('./ai/store.cjs'),D=require('./ai/discovery.cjs');
  const {replay}=require('./ai/replay.cjs');
  const ctx=store.open('water-001',true,true);
  try{
    const e=store.engine(ctx),{T}=e,native=require('../src/sixteen.js');
    const ref=require('../history/data.js')(store.deck(ctx.db)).records[15];
    assert(require('./ai/archive.cjs').verify(ctx,'R16').ok);
    const {hp}=ctx.m.event.boss;
    const scores=runs.map(({name,report,results,synergies})=>{
      let accepted=0;
      for(const row of results){
        const p=T.clean(row.plan);
        assert(p.waterRaid&&!p.route16&&p.hp===hp&&p.rounds.length===8&&p.units.length===7);
        assert(p.units.every(u=>!u.autoET&&u.equipment.length===5&&u.equipment.every(a=>a.ref===23)));
        assert.equal(row.core,p.units.map(u=>u.name).sort().join('/'));
        const x=D.assess(T,p);
        assert(x.valid);
        assert.equal(x.total,row.total);
        assert.equal(x.kill,row.kill);
        assert.deepEqual(D.metrics(x.v),row.metrics);
        replay({...e,fixed:true},p,x.v);
        if(native.evaluate({...p,route16:true}))accepted++;
      }
      const usable=synergies.filter(x=>x.interaction!==null);
      return {name,...report,core:results[0].core,replayed:results.length,nativeAccepted:accepted,
        comparable:usable.length,positive:usable.filter(x=>x.interaction>0).length,
        beatsControls:usable.filter(x=>x.totals.at(-1)>Math.max(...x.totals.slice(0,-1))).length,
        hpPct:report.best*100/hp,nominalR16Pct:report.best*100/ref.total};
    });
    return {hp,reference:{id:'R16',total:ref.total,kill:ref.kill,over:ref.over},scores};
  }finally{ctx.db.close()}
}
if(require.main===module)console.log(JSON.stringify(main(process.argv.slice(2)),null,2));
module.exports={sealed,main};

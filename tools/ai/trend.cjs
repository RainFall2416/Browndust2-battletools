'use strict';
const {hash,transaction}=require('./catalog.cjs');
const {better}=require('./records.cjs');

// Best playable input under these constraints, not the goal (e.g. R16)
// and not the leader of a temporarily selected subgroup.
function begin(db,{target,et,tier,grades},leader){
  db.exec('CREATE TABLE IF NOT EXISTS search_trend(scope TEXT PRIMARY KEY,kill INTEGER,total INTEGER,stale INTEGER,batches INTEGER)');
  const flags=db.prepare('SELECT uid FROM replay_flag ORDER BY uid').all();
  const scope=hash([target,et,tier,grades,flags]);
  const read=()=>db.prepare('SELECT * FROM search_trend WHERE scope=?').get(scope);
  db.exec('CREATE TABLE IF NOT EXISTS search_strategy(scope TEXT PRIMARY KEY,history TEXT)');
  const history=()=>JSON.parse(db.prepare('SELECT history FROM search_strategy WHERE scope=?').get(scope)?.history||'{}');
  const old=read();
  const stale=old&&old.total===leader.total&&old.kill===leader.kill?old.stale:0;
  const strategy=stale<2?'local':['splice','burst','range'][(stale-2)%3];
  return {strategy,stale,high:{kill:leader.kill,total:leader.total},history:history(),finish(best,counts){
    return transaction(db,()=>{
      const previous=read();
      if(counts&&Object.keys(counts).length){
        const updated=require('./strategy.cjs').learn(history(),counts);
        db.prepare('INSERT OR REPLACE INTO search_strategy VALUES(?,?)').run(scope,JSON.stringify(updated));
      }
      // Do not regress when another hunt finished between sampling and save.
      let high=leader;
      if(previous&&better(previous.kill,previous.total,high.kill,high.total))high=previous;
      const gained=better(best.kill,best.total,high.kill,high.total);
      if(gained)high=best;
      const reset=gained||(previous&&better(leader.kill,leader.total,previous.kill,previous.total));
      const next=reset?0:(previous?.stale??0)+1;
      db.prepare('INSERT OR REPLACE INTO search_trend VALUES(?,?,?,?,?)')
        .run(scope,high.kill,high.total,next,(previous?.batches??0)+1);
      return {strategy,stale:next,best:high.total,kill:high.kill,improved:gained};
    });
  }};
}
module.exports={begin};

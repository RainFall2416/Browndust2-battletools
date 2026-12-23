'use strict';
const {check,transaction,hash,json}=require('./catalog.cjs');
const {state,leaders,exists}=require('./competition.cjs');
const {get,engine}=require('./store.cjs');
const {verifyPlan,complete}=require('./replay.cjs');

function enter(ctx){
  const {db}=ctx;
  transaction(db,()=>{
    const w=state(db);
    check(['formal','preview'].includes(w.stage),'該期正在準備轉正，已停止接新批');
    ctx.preview=w.stage==='preview';
    ctx.revision=w.revision;
    db.prepare('INSERT OR REPLACE INTO active_writer VALUES(?)').run(process.pid);
  });
  return ()=>db.prepare('DELETE FROM active_writer WHERE pid=?').run(process.pid);
}
function busy(db){
  for(const {pid} of db.prepare('SELECT pid FROM active_writer').all()){
    try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH')db.prepare('DELETE FROM active_writer WHERE pid=?').run(pid)}
  }
  const writers=db.prepare('SELECT count(*) n FROM active_writer').get().n;
  const leases=db.prepare('SELECT count(*) n FROM job WHERE owner IS NOT NULL AND expires>=unixepoch()').get().n;
  if(!writers&&!leases&&exists(db,'pending_batch')){
    for(const {owner} of db.prepare('SELECT owner FROM pending_batch').all())require('./solve.cjs').release(db,owner);
    db.exec('UPDATE job SET owner=NULL,expires=NULL WHERE expires<unixepoch()');
  }
  const pending=exists(db,'pending_batch')?db.prepare('SELECT count(*) n FROM pending_batch').get().n:0;
  return writers+leases+pending;
}
function run(ctx,cmd,o){
  const {db,m,scope}=ctx,season=m.id;
  check(o.season===season,'請明確指定 --season');
  const w=state(db);
  const count=()=>db.prepare('SELECT count(*) n FROM trophy').get().n;
  const status=()=>({season,stage:state(db).stage,records:count(),intent:JSON.parse(state(db).intent??'null'),
    groups:leaders(db).map(r=>({...r,grades:JSON.parse(r.grades),gap:m.event.boss.hp-r.total}))});
  if(cmd==='preview-status')return status();
  check(!ctx.frozen,'封存庫唯讀');
  const result=()=>({season,stage:'formal',from:state(db).chosen,to:'R1',intent:JSON.parse(state(db).intent)});
  if(cmd==='preview-confirm'&&w.stage==='formal'&&w.token&&w.token===o.revision&&w.chosen===o.id)return result();
  const guard=()=>check(m.workflow===2&&state(db).stage!=='formal'&&!count(),'只允許尚無 R 的預演期別');
  guard();
  if(cmd==='preview-resume')return transaction(db,()=>{
    guard();
    db.exec("UPDATE workflow SET stage='preview',revision=revision+1,chosen=NULL,token=NULL");
    return {season,stage:'preview'};
  });
  function winner(group){
    const rows=leaders(db);
    const best=group?rows.find(r=>r.group===group):rows.length===1&&rows[0];
    check(best,'請從 preview-status 選擇有效的 --group');
    return best;
  }
  const revision=(r)=>hash([season,scope,state(db).revision,r,get(db,r.id).exact]).slice(0,24);
  function verify(r){
    const c=get(db,r.id),{v,p}=verifyPlan(engine(ctx),c,m);
    check(complete(v,p.rounds.length),'候選未通過完整重播');
    return c;
  }
  if(cmd==='preview-prepare'){
    const pending=transaction(db,()=>{
      guard();
      if(exists(db,'search_loop'))db.exec('UPDATE search_loop SET stop=1');
      if(state(db).stage==='preview')db.exec("UPDATE workflow SET stage='draining',revision=revision+1");
      return busy(db);
    });
    if(pending)return {season,stage:'draining',pending,next:'preview-prepare'};
    const r=transaction(db,()=>{
      guard();check(['draining','ready'].includes(state(db).stage)&&!busy(db),'仍有寫入');
      db.exec("UPDATE workflow SET stage='ready'");
      return winner(o.group);
    });
    const stats=require('./theory.cjs').drain(ctx,512);
    if(stats.pending)return {season,stage:'ready',...stats,next:'preview-prepare'};
    verify(r);
    return transaction(db,()=>{
      guard();
      check(state(db).stage==='ready'&&winner(r.group).id===r.id,'預演已變更');
      const token=revision(r);
      db.prepare('UPDATE workflow SET chosen=?,token=?').run(r.id,token);
      return {season,stage:'ready',...r,grades:JSON.parse(r.grades),gap:m.event.boss.hp-r.total,
        verified:true,revision:token,...stats};
    });
  }
  check(cmd==='preview-confirm'&&w.stage==='ready'&&o.id&&o.id===w.chosen&&o.revision===w.token,'請先重新準備並核對 F 號與版本');
  const r=leaders(db).find(r=>r.id===o.id);
  check(r,'候選已變更');
  const c=verify(r);
  const shorter=m.engine==='water-v1'&&c.kill>13&&db.prepare('SELECT 1 FROM usable_rank WHERE json_extract(family,\'$[0]\')=13').get();
  const intent={objective:!c.kill||shorter?'kill':'overkill',target:shorter?13:c.target,
    seed:'R1',group:r.group,gear:shorter?'auto-0-0-0':'locked'};
  transaction(db,()=>{
    const now=state(db);
    if(now.stage==='formal'&&now.chosen===o.id&&now.token===o.revision)return;
    guard();
    check(now.stage==='ready'&&!busy(db)&&now.chosen===o.id&&now.token===o.revision&&
      revision(winner(r.group))===o.revision,'快照已變更，請重新準備');
    db.prepare("UPDATE workflow SET stage='formal',revision=revision+1,intent=?").run(json(intent));
    db.prepare('INSERT INTO trophy VALUES(1,?,?,?,NULL)').run(c.id,c.kill,c.total);
    db.prepare('INSERT OR IGNORE INTO theory_source(uid) VALUES(?)').run(c.id);
  });
  return result();
}
module.exports={enter,run,busy};

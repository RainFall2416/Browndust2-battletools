'use strict';
const {transaction}=require('./catalog.cjs');

// replay_number is the append order shared by all workers. A challenge X row
// can have a C alias in plan: only the canonical replay receives a number.
function legacyGrades(db){
  db.exec(`CREATE VIEW IF NOT EXISTS replay_grades AS
    SELECT id,json_array(json_extract(data,'$.ref'),json_extract(data,'$.primary'),
      json_extract(data,'$.profile.weapon'),json_extract(data,'$.profile.gloves')) AS grades
    FROM (SELECT id,data FROM plan UNION ALL
      SELECT json_extract(record,'$.id'),json_extract(record,'$.data') FROM trials_t13);
`);
}
// Materialize the challenge fingerprints once. A correlated JSON scan per
// plan costs O(plans * trials) and used to stall both page builders.
function replayInput(scope=''){
  return `CREATE ${scope}VIEW replay_input AS
    WITH trials AS MATERIALIZED (
      SELECT t.record,json_extract(t.record,'$.exact') AS fingerprint
      FROM trials_t13 t JOIN run_t13 USING(batch)
    )
    SELECT id,num,target,total,needed,kill,exact,rule FROM plan
      WHERE num>0 OR exact IS NULL OR exact NOT IN
        (SELECT fingerprint FROM trials WHERE fingerprint IS NOT NULL)
    UNION ALL
    SELECT json_extract(record,'$.id'),0,13,json_extract(record,'$.total'),json_extract(record,'$.needed'),
      json_extract(record,'$.kill'),fingerprint,json_extract(record,'$.rule') FROM trials;`;
}
function upgradeInput(db){
  const old=()=>db.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='replay_input'")
    .get()?.sql.includes('NOT EXISTS(SELECT 1 FROM trials WHERE fingerprint=p.exact)');
  if(old())transaction(db,()=>{
    if(old())db.exec('DROP VIEW replay_input;'+replayInput());
  });
}
function install(db,frozen){
  const m=JSON.parse(db.prepare('SELECT manifest FROM boss').get().manifest);
  const upgrade=()=>require('./competition.cjs').install(db,m);
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='trophy'").get()){
    if(!frozen){upgradeInput(db);legacyGrades(db);upgrade()}
    return;
  }
  const create=()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='trophy'").get())return;
    const scope=frozen?'TEMP ':'';
    db.exec(`CREATE ${scope}TABLE trophy(num INTEGER PRIMARY KEY,uid TEXT UNIQUE NOT NULL,
      turn INTEGER NOT NULL,total INTEGER NOT NULL,previous INTEGER);
      CREATE ${scope}TABLE replay_flag(uid TEXT PRIMARY KEY,reason TEXT NOT NULL,marked INTEGER NOT NULL);
      CREATE ${scope}VIEW active_trophy AS
        SELECT 'R'||num AS id,turn,total FROM trophy
          WHERE uid NOT IN (SELECT uid FROM replay_flag)
        UNION ALL
        SELECT json_extract(manifest,'$.benchmark.ref'),15,json_extract(manifest,'$.benchmark.total')
          FROM boss WHERE json_extract(manifest,'$.benchmark.total')>=json_extract(manifest,'$.event.boss.hp')
            AND json_extract(manifest,'$.benchmark.ref') NOT IN (SELECT uid FROM replay_flag);
      ${replayInput(scope)}
      CREATE ${scope}VIEW excluded_input AS
        SELECT r.exact FROM replay_flag f JOIN replay_input r ON r.id=f.uid;
      CREATE ${scope}VIEW eligible_kill AS
        SELECT r.id,r.kill,r.total,s.num AS serial FROM replay_input r JOIN replay_number s ON s.uid=r.id
        WHERE r.rule=json_extract((SELECT manifest FROM boss),'$.rule')
          AND r.kill BETWEEN 1 AND r.target AND r.kill%2=1
          AND r.total>=json_extract((SELECT manifest FROM boss),'$.event.boss.hp')
          AND NOT EXISTS(SELECT 1 FROM replay_flag f WHERE f.uid=r.id);
      ${frozen?'':'DROP VIEW IF EXISTS replay_results;'}
      CREATE ${scope}VIEW replay_results AS
        SELECT r.id,r.num,r.target,r.total,r.needed,r.kill,r.exact,t.num IS NOT NULL AND f.uid IS NULL AS won,
          t.num AS recordNum,t.previous,f.uid IS NOT NULL AS invalid,f.reason
        FROM replay_input r LEFT JOIN trophy t ON t.uid=r.id LEFT JOIN replay_flag f ON f.uid=r.id;`);
    // Historical model replays keep their original R numbers. Only the current
    // rules and the season's pinned benchmark can constrain future records.
    const award=`INSERT INTO trophy(num,uid,turn,total,previous)
      SELECT 1+coalesce((SELECT max(num) FROM trophy),(SELECT max(num) FROM representative),0),
        c.id,c.kill,c.total,(SELECT max(total) FROM active_trophy WHERE turn=c.kill)
      FROM eligible_kill c WHERE c.id=REF AND NOT EXISTS(
        SELECT 1 FROM active_trophy t WHERE t.turn<c.kill OR (t.turn=c.kill AND t.total>=c.total))`;
    const add=db.prepare(award.replace('REF','?'));
    if(m.workflow!==2)for(const row of db.prepare('SELECT id FROM eligible_kill ORDER BY serial').all())add.run(row.id);

  };
  if(frozen)create();else {transaction(db,()=>{create();legacyGrades(db)});upgrade()}
}
function standings({db,m}){
  const hp=m.event.boss.hp;
  const grouped=require('./competition.cjs').exists(db,'ranked');
  const records=db.prepare(grouped?
    "SELECT a.*,r.pool FROM active_trophy a LEFT JOIN real_record r ON 'R'||r.num=a.id ORDER BY a.turn,r.num,a.total":
    'SELECT * FROM active_trophy ORDER BY total').all();
  const byTurn=new Map();
  for(const {id,turn,total,pool} of records){
    const key=turn+'-'+(pool??'panel');
    if(!byTurn.has(key)||byTurn.get(key).total<total)byTurn.set(key,{id,turn,total,over:total-hp,...(pool?{group:pool}:{})});
  }
  const best=[...byTurn.values()].sort((a,b)=>a.turn-b.turn).filter(r=>r.group||!records.some(a=>a.turn===r.turn&&a.pool));
  const first=best[0];
  return {current:first&&best[1]?.turn===first.turn?{turn:first.turn,groups:best.filter(r=>r.turn===first.turn).length}:first??null,byTurn:best};
}
function award(db,id){
  const row=db.prepare('SELECT num FROM trophy WHERE uid=? AND uid NOT IN (SELECT uid FROM replay_flag)').get(id);
  if(row)return 'R'+row.num;
}
function available(db,c){
  return !db.prepare('SELECT 1 FROM excluded_input WHERE exact=?').get(c.exact);
}
function better(kill,total,otherKill,otherTotal){
  return (kill||Infinity)===(otherKill||Infinity)?total>otherTotal:(kill||Infinity)<(otherKill||Infinity);
}
module.exports={install,standings,award,available,better};

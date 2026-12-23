'use strict';
const {hash,json,transaction,check}=require('./catalog.cjs');
const exists=(db,name)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(name);
const state=db=>exists(db,'workflow')?db.prepare('SELECT * FROM workflow').get():{stage:'formal',revision:0};
const order='CASE WHEN kill>0 THEN kill ELSE 99 END,total DESC,serial';
// The database is already pinned to one boss/model/catalog. Arrays are indexed
// by roster slot, never by damage rank or action order. 24 denotes all slots.
function grades(m,d){
  if(m.engine==='fixed-v1'&&d.primary===undefined)return json(m.templateGrades??'template');
  const list=x=>x===24?24:Array.isArray(x)?[...x].sort((a,b)=>a-b):[];
  return json([d.ref??23,list(d.profile?.weapon),d.primary===undefined?[6,7]:
    Array.isArray(d.primary)?list(d.primary):[d.primary],list(d.profile?.gloves)]);
}
function group(family,g){return hash([family,g]).slice(0,20)}
function install(db,m){
  db.function('raid_grades',{deterministic:true},data=>grades(m,JSON.parse(data)));
  db.function('raid_group',{deterministic:true},group);
  if(exists(db,'workflow'))return;
  transaction(db,()=>{
    if(exists(db,'workflow'))return;
    const preview=m.workflow===2&&!db.prepare('SELECT 1 FROM trophy').get();
    const hp=m.event.boss.hp;
    check(Number.isSafeInteger(hp)&&hp>0,'首領 HP 不符');
    // Index old replays once without re-awarding or scheduling the entire archive.
    db.exec(`CREATE TABLE workflow(stage TEXT,revision INTEGER,chosen TEXT,token TEXT,intent TEXT);
      INSERT INTO workflow VALUES('${preview?'preview':'formal'}',1,NULL,NULL,NULL);
      CREATE TABLE active_writer(pid INTEGER PRIMARY KEY);
      CREATE TABLE ranked(uid TEXT PRIMARY KEY,serial INTEGER UNIQUE,family TEXT,grades TEXT,
        pool TEXT,kill INTEGER,total INTEGER,preview INTEGER);
      CREATE INDEX ranked_pool ON ranked(pool,kill,total DESC,serial);
      CREATE TABLE theory_source(uid TEXT PRIMARY KEY,series TEXT,reason TEXT);
      CREATE INDEX shared_series ON theory_source(series);
      CREATE TABLE theory_job(series TEXT PRIMARY KEY,roles TEXT,parts TEXT,size INTEGER,cursor INTEGER);
      CREATE TABLE theory_cell(series TEXT,mask INTEGER,pool TEXT,grades TEXT,kill INTEGER,total INTEGER,
        reason TEXT,checksum TEXT,PRIMARY KEY(series,mask)) WITHOUT ROWID;
      CREATE INDEX reference_pool ON theory_cell(pool,kill,total DESC);
      CREATE TABLE decision(uid TEXT PRIMARY KEY);
      CREATE TABLE waiting(uid TEXT PRIMARY KEY);
      CREATE VIEW usable_rank AS SELECT * FROM ranked WHERE uid NOT IN (SELECT uid FROM replay_flag);
      CREATE VIEW real_record AS SELECT r.*,t.num FROM usable_rank r JOIN trophy t USING(uid) WHERE t.turn>0;
      CREATE VIEW reference AS SELECT c.*,s.uid,r.serial FROM theory_cell c
        JOIN theory_source s USING(series) JOIN usable_rank r ON r.uid=s.uid WHERE c.reason IS NULL;
      DROP TRIGGER IF EXISTS same_turn_grades;
      DROP TRIGGER IF EXISTS award_replay;
      DROP VIEW active_trophy;
      CREATE VIEW active_trophy AS SELECT 'R'||num id,kill turn,total FROM real_record
        ${m.workflow===2?'':`UNION ALL SELECT json_extract(manifest,'$.benchmark.ref'),15,json_extract(manifest,'$.benchmark.total')
          FROM boss WHERE json_extract(manifest,'$.benchmark.total')>=${hp}
          AND json_extract(manifest,'$.benchmark.ref') NOT IN (SELECT uid FROM replay_flag)`};
      CREATE INDEX IF NOT EXISTS trial_identity ON trials_t13(json_extract(record,'$.id'));
      CREATE VIEW rank_input AS SELECT id,rule,json_array(target,et,crit) family,raid_grades(data) grades,kill,total FROM plan
        UNION ALL SELECT json_extract(record,'$.id'),json_extract(record,'$.rule'),
        json_array(13,CASE WHEN json_extract(record,'$.rule')='fixed' THEN 0 ELSE json_array_length(record,'$.data.units')-7 END,
          coalesce(json_extract(record,'$.data.allCrit'),1)),raid_grades(json_extract(record,'$.data')),
          json_extract(record,'$.kill'),json_extract(record,'$.total') FROM trials_t13;
      INSERT INTO ranked SELECT id,s.num,family,grades,raid_group(family,grades),kill,total,${+preview}
        FROM rank_input JOIN replay_number s ON s.uid=id WHERE rule=json_extract((SELECT manifest FROM boss),'$.rule');
      CREATE VIEW best_failure AS SELECT * FROM (SELECT r.*,row_number() OVER(PARTITION BY pool ORDER BY ${order}) rn
        FROM usable_rank r WHERE uid NOT IN (SELECT uid FROM trophy)) WHERE rn=1;
      CREATE VIEW unfinished AS SELECT r.family,r.pool,r.serial,s.uid FROM theory_source s JOIN usable_rank r USING(uid)
        LEFT JOIN theory_job j USING(series) WHERE s.reason IS NULL AND (s.series IS NULL OR j.cursor<j.size);
      CREATE TRIGGER freeze_replay BEFORE INSERT ON replay_number WHEN (SELECT stage FROM workflow)='ready'
        BEGIN SELECT RAISE(ABORT,'預演快照已凍結'); END;
      CREATE TRIGGER freeze_award BEFORE INSERT ON trophy WHEN (SELECT stage FROM workflow)<>'formal'
        BEGIN SELECT RAISE(ABORT,'預演不可授獎'); END;
      CREATE TRIGGER award_replay AFTER INSERT ON replay_number BEGIN
        INSERT INTO ranked SELECT id,NEW.num,family,grades,raid_group(family,grades),kill,total,
          (SELECT stage FROM workflow)<>'formal' FROM rank_input WHERE id=NEW.uid AND rule=json_extract((SELECT manifest FROM boss),'$.rule');
      END;
      CREATE TRIGGER rank_new AFTER INSERT ON ranked BEGIN
        INSERT INTO decision VALUES(NEW.uid);
      END;
      CREATE TRIGGER decide_record AFTER INSERT ON decision BEGIN
        INSERT OR IGNORE INTO waiting SELECT uid FROM usable_rank r WHERE uid=NEW.uid AND preview=0 AND kill>0
          AND EXISTS(SELECT 1 FROM real_record t WHERE t.pool=r.pool AND t.kill=r.kill AND t.total<r.total)
          AND EXISTS(SELECT 1 FROM unfinished u WHERE u.family=r.family AND u.pool<>r.pool AND u.serial<r.serial);
        INSERT INTO trophy(num,uid,turn,total,previous)
          SELECT 1+coalesce((SELECT max(num) FROM trophy),(SELECT max(num) FROM representative),0),r.uid,r.kill,r.total,
            (SELECT max(total) FROM real_record t WHERE t.pool=r.pool AND t.kill=r.kill)
          FROM usable_rank r WHERE uid=NEW.uid AND preview=0 AND kill BETWEEN 1 AND json_extract(family,'$[0]')
            AND kill%2=1 AND total>=${hp} AND uid NOT IN (SELECT uid FROM waiting)
            AND NOT EXISTS(SELECT 1 FROM active_trophy WHERE turn<r.kill)
            AND NOT EXISTS(SELECT 1 FROM real_record t WHERE t.pool=r.pool AND
              (t.kill<r.kill OR t.kill=r.kill AND (t.total>=r.total OR EXISTS(
                 SELECT 1 FROM reference c WHERE c.pool=r.pool AND c.uid<>r.uid AND c.serial<r.serial
                 AND (c.kill BETWEEN 1 AND r.kill-1 OR c.kill=r.kill AND c.total>=r.total)))));
        INSERT OR IGNORE INTO theory_source(uid) SELECT uid FROM usable_rank r WHERE uid=NEW.uid
          AND uid NOT IN (SELECT uid FROM waiting) AND (uid IN (SELECT uid FROM trophy) OR
            NOT EXISTS(SELECT 1 FROM usable_rank b WHERE b.pool=r.pool AND b.uid<>r.uid
              AND b.uid NOT IN (SELECT uid FROM trophy) AND
              (coalesce(nullif(b.kill,0),99)<coalesce(nullif(r.kill,0),99) OR b.kill=r.kill AND
                (b.total>r.total OR b.total=r.total AND b.serial<r.serial))));
        DELETE FROM decision WHERE uid=NEW.uid;
      END;
      CREATE TRIGGER flag_change AFTER INSERT ON replay_flag BEGIN
        UPDATE workflow SET revision=revision+1;
        INSERT OR IGNORE INTO theory_source(uid) SELECT uid FROM best_failure
          WHERE pool=(SELECT pool FROM ranked WHERE uid=NEW.uid);
      END;
      CREATE TRIGGER flag_restore AFTER DELETE ON replay_flag BEGIN UPDATE workflow SET revision=revision+1; END;`);
    if(preview)db.exec('INSERT INTO theory_source(uid) SELECT uid FROM best_failure');
  });
}
function leaders(db){
  return db.prepare(`SELECT pool AS 'group',family,grades,'F'||serial id,kill,total FROM
    (SELECT *,row_number() OVER(PARTITION BY pool ORDER BY ${order}) n FROM usable_rank)
    WHERE n=1 ORDER BY serial`).all();
}
function record(ctx,target,pool){
  const {db}=ctx;
  if(!exists(db,'ranked'))return require('./records.cjs').standings(ctx).current;
  if(pool)check(db.prepare("SELECT 1 FROM usable_rank WHERE pool=? AND json_extract(family,'$[0]')=?").get(pool,target),'無此目標或有效同級組');
  const fastest=db.prepare('SELECT min(turn) turn FROM active_trophy').get().turn;
  const rows=db.prepare(`SELECT 'R'||num id,kill turn,total,pool FROM real_record
    WHERE json_extract(family,'$[0]')=? AND (? IS NULL OR pool=?) AND kill=? ORDER BY num`).all(target,pool??null,pool??null,fastest);
  check(new Set(rows.map(r=>r.pool)).size<=1,'多組同回合紀錄，請指定 --group');
  if(rows.length)return rows.reduce((a,b)=>a.total>=b.total?a:b);
  if(fastest<target&&fastest!==null)return {turn:fastest};
  return db.prepare('SELECT * FROM active_trophy WHERE turn>? OR (turn=? AND id=?) ORDER BY turn LIMIT 1').get(target,target,ctx.m.benchmark.ref);
}
// A theory value can raise a same-group renewal threshold, never claim a kill.
function threshold(db,record,hp){
  if(!record?.pool)return hp;
  const ref=db.prepare('SELECT max(total) total FROM reference WHERE pool=? AND kill=?').get(record.pool,record.turn);
  return Math.max(record.total,ref.total??0)+1;
}
module.exports={threshold,install,state,exists,leaders,group,grades,record,order};

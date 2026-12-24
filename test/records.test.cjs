'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'solver-record-'));
process.env.SOLVER_STATE=path.join(tmp,'state');
process.env.SOLVER_DATA_ROOT=tmp;
for(const dir of ['seasons/current','data/catalog'])
  fs.cpSync(path.resolve(__dirname,'..',dir),path.join(tmp,dir),{recursive:true});
const {open,get,seed,insert,best}=require('../tools/ai/store.cjs');
const {standings,award,better}=require('../tools/ai/records.cjs');
const {number}=require('../tools/ai/archive.cjs');
const ctx=open(),{db,m}=ctx;
test.after(()=>{db.close();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})});
const hp=m.event.boss.hp;
const top=()=>standings(ctx).current;
test('legacy replay view upgrades in place without changing numbering or records',()=>{
  const view=db.prepare("SELECT sql FROM sqlite_master WHERE name='replay_input'").get().sql;
  const old=view.replace(' AS MATERIALIZED (',' AS (')
    .replace(/exact IS NULL OR exact NOT IN\s+\(SELECT fingerprint FROM trials WHERE fingerprint IS NOT NULL\)/,
      'NOT EXISTS(SELECT 1 FROM trials WHERE fingerprint=p.exact)').replace('FROM plan\n','FROM plan p\n');
  assert.notEqual(old,view);
  const rows=()=>db.prepare('SELECT r.*,s.num serial FROM replay_results r JOIN replay_number s ON r.id=s.uid ORDER BY s.num').all();
  db.exec('DROP VIEW replay_input;'+old);
  const before=rows();
  const migrated=open();
  migrated.db.close();
  assert.equal(db.prepare("SELECT sql FROM sqlite_master WHERE name='replay_input'").get().sql,view);
  assert.deepEqual(rows(),before);
});
const read=(args,entry='history')=>JSON.parse(execFileSync(process.execPath,
  ['tools/'+entry+'.cjs',...args.split(' ')],{cwd:path.resolve(__dirname,'..'),encoding:'utf8',windowsHide:true,stdio:'pipe'}));
// Registration-only synthetic ledger. Real simulator round trips run in solver.test.
test('atomic records, shorter turns, invalidation, stable R and X aliases',()=>{
  assert.equal(top().id,'R16');
  const add=(id,target,kill,total,profile)=>{
    const c=get(db,'F680');
    c.data.units[0][1]=id;
    if(profile)c.data.profile=profile;
    const entry={id,target,kill,total,needed:target===15?m.benchmark.total+1:hp,rule:m.rule,
      tier:c.tier,data:c.data,damage:c.meta.damage};
    insert(db,entry);
    return award(db,id);
  };
  assert.equal(add('A',15,15,m.benchmark.total+1),'R17');
  assert.equal(add('B',15,15,m.benchmark.total+1),undefined);
  assert.equal(add('C',15,15,m.benchmark.total+5),'R18');
  assert.equal(add('D',15,13,hp),'R19');
  assert.equal(add('E',15,15,m.benchmark.total+999),undefined);
  assert.equal(add('F',13,13,hp+10),'R20');
  assert.equal(add('G',13,13,hp+5),undefined);
  assert.equal(add('H',13,11,hp+1),'R21');
  assert.equal(add('I',13,13,hp+100),undefined);
  assert.equal(top().turn,11);
  assert.deepEqual(standings(ctx).byTurn.map(c=>c.id),['R21','R19','R20','R18']);
  assert.equal(get(db,'R21').id,'H');
  assert.equal(number(db,get(db,'H')),'R21');
  const flag=db.prepare('INSERT INTO replay_flag VALUES(?,?,unixepoch())');
  flag.run('H','game mismatch');
  assert.deepEqual(top(),{turn:13,groups:2});
  assert.throws(()=>seed(db,'R21'));
  assert.equal(get(db,'R21').id,'H');
  assert.equal(add('J',13,13,hp+15),'R22');
  db.exec("DELETE FROM replay_flag WHERE uid='H'");
  assert.equal(top().id,'R21');
  assert.equal(add('K',13,13,hp+20),undefined);
  assert.equal(add('L',13,11,hp+2),'R23');
  assert(better(9,hp,11,hp+20));
  assert(!better(11,hp+20,9,hp));
  const sample=get(db,'F680'),id='X1234abcd-1';
  const x={id,exact:'trial',total:hp+3,needed:hp,kill:11,target:13,rule:m.rule,tier:'both',data:sample.data,damage:sample.meta.damage};
  db.prepare('INSERT INTO run_t13 VALUES(?,?,?,?)').run('1234abcd-test',123,1,5);
  db.prepare('INSERT INTO trials_t13 VALUES(?,?,?)').run('1234abcd-test',1,JSON.stringify(x));
  assert.equal(top().id,'R24');
  assert.equal(get(db,'R24').id,id);
  const wins=read('success');
  assert.equal(wins.newWins,8);
  assert.equal(read('failures').count,1139);
  assert.equal(db.prepare('SELECT count(*) n FROM trophy').get().n,8);
  const upgraded={weapon:24,gloves:24};
  assert.equal(add('Upgrade',13,11,hp+100,upgraded),'R25');
  assert.equal(db.prepare('SELECT count(distinct pool) n FROM real_record WHERE kill=11').get().n,2);
  assert.equal(add('Shorter',13,9,hp+10,upgraded),'R26');
  assert.equal(add('Downgrade',13,9,hp+100),'R27');
  // Cross-grade work still pending, so the existing group cannot refresh yet.
  assert.equal(add('Same',13,9,hp+20,upgraded),undefined);
  assert(db.prepare("SELECT 1 FROM waiting WHERE uid='Same'").get());
  // A confirmed comparison cell can block renewal but never becomes a replay.
  const high=db.prepare("SELECT * FROM ranked WHERE uid='Upgrade'").get();
  db.exec("UPDATE theory_source SET reason='unavailable'; UPDATE theory_source SET series='fixture',reason=NULL WHERE uid='Downgrade'");
  db.prepare('INSERT INTO theory_job VALUES(?,?,?,?,?)').run('fixture','[]','[]',1,1);
  db.prepare('INSERT INTO theory_cell VALUES(?,?,?,?,?,?,?,?)').run('fixture',0,high.pool,high.grades,9,hp+21,null,'test');
  require('../tools/ai/theory.cjs').drain(ctx,1);
  assert.equal(award(db,'Same'),undefined);
  assert.equal(add('Tie',13,9,hp+21,upgraded),undefined);
  assert.equal(add('Beyond',13,9,hp+22,upgraded),'R28');
  flag.run('Downgrade','exclude source');
  assert.equal(db.prepare('SELECT count(*) n FROM reference').get().n,0);
  db.exec("DELETE FROM replay_flag WHERE uid='Downgrade'");
  assert.equal(db.prepare('SELECT count(*) n FROM reference').get().n,1);

});
test('a disabled representative and a disabled F seed remain replayable on an isolated copy',()=>{
  const opts={target:13,tier:'both',et:2,crit:1,limit:1};
  assert(best(db,m,opts)[0]);
  const alt=path.join(tmp,'fresh');
  const cli=(args,entry='history')=>JSON.parse(execFileSync(process.execPath,['tools/'+entry+'.cjs',...args.split(' ')],
    {cwd:path.resolve(__dirname,'..'),env:{...process.env,SOLVER_STATE:alt},windowsHide:true,encoding:'utf8',stdio:'pipe'}));
  assert.equal(cli('invalidate --id R16 --reason mismatch').current,null);
  assert.equal(cli('verify --id R16').representatives,1);
  assert.equal(cli('success').historicalWins,12);
  assert.equal(cli('restore --id R16').current.id,'R16');
  assert.equal(cli('invalidate --id F680').invalid,true);
  // F680 belongs to the historical dual-24 pool, not the new default.
  assert.notEqual(cli('best --tier both','solver').top[0].id,'F680');
  assert.throws(()=>cli('solve --seeds F680 --budget 1','solver'));
  assert.equal(cli('verify --id F680').ok,true);
  assert.equal(cli('restore --id F680').invalid,false);
  assert.equal(cli('best --tier both','solver').top[0].id,'F680');
  assert.equal(cli('success').invalid.length,0);
});

'use strict';
const {check}=require('./catalog.cjs');
const {seed,engine}=require('./store.cjs');
const {verifyPlan,complete}=require('./replay.cjs');

// The replay length is immutable. A shorter win may still use every round
// of that same input. Only switch codecs when a matching seed exists.
function next(db,c,v){
  const kill=v.kill||0;
  const aim=kill?v.turns.at(-2)?.t:v.turns.at(-1).t;
  const shorter=kill&&aim&&aim!==c.target&&db.prepare(
    'SELECT 1 FROM plan WHERE rule=? AND target=? AND exact NOT IN (SELECT exact FROM excluded_input) LIMIT 1'
  ).get(c.rule,aim);
  return {target:shorter?aim:c.target,kill,aim:aim??null,objective:!aim?'minimum':kill?'shorten':'kill'};
}
function automatic(ctx,group){
  const {db,m}=ctx;
  // A panel result cannot provide a turn trace or a loadout. Prefer a
  // confirmed replay, including a non-killing R1, then use a valid F.
  const row=ctx.frozen&&!require('./competition.cjs').exists(db,'usable_rank')?
    db.prepare(`SELECT p.id uid,'F'||n.num ref FROM plan p JOIN replay_number n ON n.uid=p.id
      WHERE p.rule=? AND p.exact NOT IN (SELECT exact FROM excluded_input)
      ORDER BY nullif(p.kill,0) ASC NULLS LAST,p.target DESC,n.num LIMIT 1`).get(m.rule):
    db.prepare(`SELECT uid,pool,'R'||num ref FROM trophy JOIN usable_rank USING(uid)
    WHERE (? IS NULL OR pool=?) ORDER BY nullif(kill,0) ASC NULLS LAST,num DESC LIMIT 1`).get(group??null,group??null)
    ??db.prepare(`SELECT uid,pool,'F'||serial ref FROM usable_rank WHERE (? IS NULL OR pool=?)
      ORDER BY nullif(kill,0) ASC NULLS LAST,json_extract(family,'$[0]') DESC,serial LIMIT 1`).get(group??null,group??null);
  check(row,'當期沒有有效的完整重播，請先完成首領建檔與模擬');
  const c=seed(db,row.uid),{p,v}=verifyPlan(engine(ctx),c,m);
  check(complete(v,p.rounds.length),'起點未通過完整重播');
  const plan=next(db,c,v);
  if(plan.target===c.target){
    if(row.ref.startsWith('R'))plan.gear='locked';
    if(group||plan.gear)plan.group=row.pool;
  }
  return {...plan,source:row.ref};
}
module.exports={automatic,next};

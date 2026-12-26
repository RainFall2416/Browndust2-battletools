'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
function sandbox(t){
  // Deliberately no seasons/current, prior boss, historical plans or private fingerprints.
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'solver-new-boss-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}));
  fs.cpSync(path.join(root,'data/catalog'),path.join(folder,'data/catalog'),{recursive:true});
  const state=path.join(folder,'private/solver');
  const opts={cwd:root,env:{...process.env,SOLVER_DATA_ROOT:folder,SOLVER_STATE:state},encoding:'utf8',stdio:'pipe',windowsHide:true};
  const cli=(args,tool='solver')=>execFileSync(process.execPath,['tools/'+tool+'.cjs',...args.split(' ')],opts);
  const run=(args,tool)=>JSON.parse(cli(args,tool));
  const send=(cmd,value)=>{
    const f=path.join(folder,'in.json');
    fs.writeFileSync(f,JSON.stringify(value));
    return JSON.parse(execFileSync(process.execPath,['tools/solver.cjs',cmd,'--id',value.id,'--file',f],opts));
  };
  return {run,cli,send,state,folder};
}
function model(id){
  return {id,engine:'fixed-v1',catalog:'bd2-20261220',target:13,scope:'single-neutral',allCrit:true,
    boss:{name:'測試王',hp:999999999,def:0,initial:15,regen:6,normal:1,chain:10},
    rounds:Array.from({length:7},(_,i)=>({boss:'直線攻擊',area:[12,7,2],incoming:i===6?0:100,
      incomingType:'物',clear:0,delta:0,scale:100})),
    team:[{name:'拉德爾',skills:[{id:'Lathel_1',level:5,potential:true}]},
      {name:'悠絲緹亞',skills:[{id:'Justia_2',level:5,potential:true}]}]};
}
// Synthetic control fixture. These numbers do not come from the production water boss.
const turns=[[15,0,17,992,190,0],[23,0,25,992,190,0],[30,0,30,992,190,0],
  [30,0,30,992,190,0],[30,0,30,992,190,0],[30,0,30,992,190,0],[30,0,30,992,0,0]];
const trace={seed:1,source:'synthetic regression',turns};
test('new boss keeps evidence private, separates conflicting hypotheses and refuses unverifiable releases',t=>{
  const {run,send,state}=sandbox(t);
  const id='unknown-01',spec=model(id);
  assert.equal(run('boss-init --id '+id).stage,'research');
  assert.throws(()=>run('boss-init --id '+id));
  assert.throws(()=>run('boss-init --id ../bad'));
  assert.throws(()=>run('season-activate --id '+id));
  assert.throws(()=>run('solve --season '+id+' --budget 100'));
  assert.deepEqual(run('boss-gaps --id '+id).review,[]);
  assert(!fs.existsSync(path.join(state,'catalog.sqlite')));
  const noTeam={...spec};
  delete noTeam.team;
  assert.throws(()=>send('boss-probe',noTeam),/team/);
  const single=send('boss-probe',{...spec,team:spec.team.slice(0,1)});
  const pair=send('boss-probe',spec);
  assert.notDeepEqual(single.firstSeedModel,pair.firstSeedModel);
  assert.equal(pair.ready,false);
  assert.throws(()=>send('boss-lock',spec),/未通過/);
  assert.throws(()=>send('boss-probe',{...spec,engine:'unknown'}),/擴充/);
  assert.throws(()=>send('boss-probe',{...spec,boss:{...spec.boss,counter:true}}),/不支援/);
  const e1={topic:'range',source:'test A',setup:'front',observed:100,predictions:{line:100,all:100}};
  const e2={...e1,source:'test B',setup:'side',observed:0,predictions:{line:0,all:100}};
  assert.equal(send('boss-log',{id,experiments:[e1,e2]}).pending,0);
  assert.equal(send('boss-log',{id,experiments:[e1,e2]}).added,0);
  const e3={...e2,source:'bad sample',observed:100};
  assert.equal(send('boss-log',{id,experiments:[e3]}).review[0][1],'conflict');
  assert.throws(()=>send('boss-lock',spec));
  const reading=structuredClone(trace);
  reading.turns[2][4]++;
  send('boss-log',{id,withdraw:[3],traces:[reading]});
  spec.conclusions={range:'line'};
  const diff=send('boss-probe',spec);
  assert.equal(diff.first.turn,5);
  assert.equal(diff.ready,false);
  assert.deepEqual(run('boss-gaps --id '+id+' --topic range').result.remaining,['line']);
  assert.throws(()=>send('boss-lock',spec));
  send('boss-log',{id,withdraw:[diff.first.n],traces:[trace]});
  assert(send('boss-probe',spec).ready);
  assert.equal(send('boss-lock',spec).seeds,1);
  assert.throws(()=>send('boss-log',{id,experiments:[e1]}));
  assert(!fs.readFileSync(path.join(state,'drafts',id,'inputs','season.json'),'utf8').includes('test A'));
});
test('cold start without a prior boss returns to cheap queries, replay, search, audit and season isolation',t=>{
  const {run,send,state,folder,cli}=sandbox(t);
  const id='first-01',spec=model(id);
  run('boss-init --id '+id);
  send('boss-log',{id,notes:[{topic:'notes',source:'private',note:'LONG_PRIVATE_NOTE'.repeat(300)}],traces:[trace]});
  send('boss-lock',spec);
  assert.equal(run('season-activate --id '+id).active,id);
  const status=run('status');
  assert.equal(status.plans,1);
  assert.equal(status.engine,'fixed-v1');
  assert(JSON.stringify(status).length<350);
  assert(run('status --since '+status.cursor).unchanged);
  assert.equal(run('best').top[0].total,6944);
  assert.equal(run('verify','history').plans,1);
  assert(run('cause --id F1 --turn 1 --kind order').verified);
  assert.throws(()=>run('explore --id F1'));
  const first=run('solve --seeds F1 --budget 200');
  assert(first.computed>0&&first.top[0].best.startsWith('C'));
  assert.equal(run('solve --seeds F1 --budget 200').computed,0);
  assert.equal(run('compare --seeds F1,'+first.top[0].best).turns.length,7);
  assert(run('mix --seeds F1,'+first.top[0].best).tried>0);
  const x=run('challenge --target 13 --rounds 3 --budget 100 --seeds F1');
  assert.equal(run('audit --id '+x.batch,'history').distinct,3);
  const inverse=run('reverse --id F1 --turn 5 --damage 2976 --sp 1 --budget 32');
  assert(inverse.met&&inverse.at.turn===5&&run('verify --id '+inverse.id,'history').ok);
  assert(run('verify','history').plans>=4);
  assert(run('check','history')['solver-failures.html']>0);
  assert(cli('--check','build').includes('solver.html'));
  for(const name of ['solver.html','solver-history.html','solver-failures.html']){
    const html=fs.readFileSync(path.join(folder,name),'utf8');
    assert(html.includes('測試王')&&!html.includes('LONG_PRIVATE_NOTE'));
  }
  const next=model('next-02');
  next.boss.hp=6600;
  run('boss-init --id '+next.id);
  send('boss-log',{id:next.id,traces:[trace]});
  send('boss-lock',next);
  run('season-activate --id '+next.id);
  assert(fs.existsSync(path.join(state,'archive',id,'boss.sqlite')));
  assert.equal(run('success','history').newWins,0);
  assert.equal(run('failures','history').count,1);
  const ready=run('preview-prepare --season '+next.id);
  assert.equal(ready.id,'F1');
  const promote='preview-confirm --season '+next.id+' --id F1 --revision '+ready.revision;
  assert.throws(()=>run(promote+'bad'));
  assert.equal(run(promote).to,'R1');
  assert.equal(run(promote).to,'R1');
  assert.equal(run('success','history').newWins,1);
  assert.equal(run('failures','history').count,0);
  assert.equal(run('boss-gaps --id '+id).notes,1);
  assert.equal(run('progress').attempted,0);
  assert.equal(run('audit --season '+id+' --id '+x.batch,'history').replayed,3);
});
test('draft a first roster without history, explore replacements and require real observations',t=>{
  const {run,send,folder}=sandbox(t);
  const id='team-01',spec=model(id);
  delete spec.team;
  run('boss-init --id '+id);
  const first=send('boss-team',spec);
  assert.equal(first.tested,12);
  assert(first.swaps>0);
  assert.equal(first.top.length,3);
  assert.equal(new Set(first.top[0].team).size,8);
  assert(first.top[0].valid);
  const args='boss-team --id '+id+' --file '+path.join(folder,'in.json');
  const next=run(args+' --from '+first.top[0].id+' --budget 3');
  assert.equal(next.prior,12);
  assert.equal(next.tested,3);
  assert(next.swaps>0);
  assert.equal(next.comparison.base,first.top[0].id);
  assert(next.top.some(r=>r.id===next.comparison.child&&r.parent===first.top[0].id));
  assert.throws(()=>run(args+' --allow 墨菲亞 --size 1'),/無可模擬技能/);
  const narrow=run(args+' --allow 拉德爾,悠絲緹亞 --size 2 --budget 3');
  assert.equal(narrow.tested,1);
  assert.equal(run(args+' --allow 悠絲緹亞,拉德爾 --size 2 --budget 3').tested,0);
  assert.throws(()=>run(args+' --size 2 --from '+first.top[0].id));
  const draft=JSON.parse(fs.readFileSync(path.resolve(root,first.file),'utf8'));
  const main=first.top[0].carries[0];
  for(const u of draft.team)assert.deepEqual(u.equipment.map(e=>e.override),
    [23,23,23,23,23]);
  const raised=structuredClone(draft);
  raised.team.find(u=>u.name!==main).equipment[0].override=24;
  assert.equal(send('boss-probe',raised).ready,false);
  const old=structuredClone(draft);
  old.team.find(u=>u.name===main).equipment[4].override=24;
  assert.equal(send('boss-probe',old).ready,false);
  const missing=structuredClone(draft);
  missing.team.find(u=>u.name===main).equipment[1].override=24;
  assert.throws(()=>send('boss-probe',missing),/一般裝備/);
  const probe=send('boss-probe',draft);
  assert.equal(probe.ready,false);
  assert.deepEqual(probe.missing,[1]);
  assert.throws(()=>send('boss-lock',draft));
  const blocked=send('boss-team',{...spec,rounds:spec.rounds.map(r=>({...r,
    area:Array.from({length:25},(_,i)=>i),incoming:1000000}))});
  assert.deepEqual(blocked.top,[]);
  assert.equal(blocked.file,undefined);
  assert.equal(blocked.diagnostics[0].next,'survival');
});
test('single-neutral ignores property and light bonuses, but keeps other effects and rejects unsupported mechanics',t=>{
  const {run,send}=sandbox(t);
  const id='neutral-01',spec=model(id);
  run('boss-init --id '+id);
  spec.team[0]={name:'芮彼泰雅',skills:[{id:'Refithea_3',level:5,potential:true}]};
  const probe=(cell,hp=spec.boss.hp)=>send('boss-probe',{...spec,boss:{...spec.boss,hp},seeds:[{
    pos:spec.rounds.map(()=>[0,cell]),actions:spec.rounds.map((_,i)=>[i===0?4:0,0])}]});
  const far=probe(24),near=probe(1);
  assert.equal(far.firstSeedModel[0][3],528);
  assert.equal(near.firstSeedModel[0][3],528);
  assert(near.firstSeedModel[0][1]>0);
  const short=probe(1,500);
  assert.equal(short.firstSeedModel.length,1);
  assert.throws(()=>send('boss-probe',{...spec,boss:{...spec.boss,weak:[1]}}),/不支援/);
  spec.team[0]={name:'艾瑞克',skills:[{id:'Alec_1',level:5,potential:true}],
    training:{bond:'Alec_1',atk:0,hp:0,rate:0}};
  assert(send('boss-probe',spec).firstSeedModel.length>0);
  for(const skill of ['Morpeah_1','Morpeah_2']){
    spec.team[0]={name:'墨菲亞',skills:[{id:skill,level:5,potential:true}]};
    assert.throws(()=>send('boss-probe',spec),/未支援效果/);
  }
});

test('fixed rosters enumerate each output slot, resume unfinished masks and guard R1',t=>{
  const {run,send,folder}=sandbox(t);
  const B=require('../src/planner.js').battle;
  const {gear}=require('../tools/ai/refinement.cjs');
  for(const count of [1,2,3]){
    const id='sets-'+count,spec=model(id);
    spec.team.push({name:'克萊',skills:[]});
    spec.team=spec.team.slice(0,count).map(u=>({...u,...gear(B,B.characters.get(u.name),false,true,false)}));
    run('boss-init --id '+id);
    const turns=send('boss-probe',spec).firstSeedModel;
    send('boss-log',{id,traces:[{...trace,turns}]});
    send('boss-lock',spec);
    const read='theory --season '+id+' --id F1';
    const a=run(read+' --limit 3 --mask 0');
    assert.equal(a.roles.length,count);
    assert.equal(a.done,3);
    assert.equal(a.size,8**count);
    assert.equal(a.cell.reason,null);
    const last=run(read+' --limit 512 --mask '+(a.size-1));
    assert.equal(last.done,a.size);
    assert(last.cell.overBudget&&last.cell.total>a.cell.total);
    assert.equal(run('failures --season '+id,'history').count,1);
    assert.equal(run('success --season '+id,'history').newWins,0);
    if(count!==2)continue;
    run('season-activate --id '+id);
    // A theory-only update must refresh both page snapshots even without a new F.
    const batch=run('hunt --budget 32 --workers 2 --weapon24 1 --ring24 2 --gloves24 1');
    assert.equal(batch.workers,2);
    assert.deepEqual(batch.loadout.used,[1,2,1]);
    assert(run('verify --id '+batch.best,'history').ok);
    run('theory-run --season '+id+' --limit 1');
    assert(run('check','history')['solver-failures.html']>0);
    const groups=run('preview-status --season '+id).groups;
    assert.equal(groups.length,2);
    assert.throws(()=>run('preview-prepare --season '+id));
    const prep='preview-prepare --season '+id+' --group '+groups[1].group;
    const r=run(prep);
    assert.throws(()=>run('solve --seeds F1 --budget 8'));
    run('invalidate --id '+r.id,'history');
    assert.throws(()=>run('preview-confirm --season '+id+' --id '+r.id+' --revision '+r.revision));
    run('restore --id '+r.id,'history');
    const next=run(prep);
    assert.notEqual(next.revision,r.revision);
    const ack=run('preview-confirm --season '+id+' --id '+next.id+' --revision '+next.revision);
    assert.equal(ack.intent.objective,'kill');
    const resumed=run('loop --season '+id+' --workers 2 --budget 32 --batches 1');
    assert.deepEqual([resumed.objective,resumed.kill,resumed.aim,resumed.batches],['kill',0,13,1]);
    assert.deepEqual(resumed.loadout.used,[1,2,1]);
    assert.equal(run('success','history').current,null);
    assert(run('verify --id R1','history').ok);
    assert.equal(run('number --id '+next.id,'history').id,'R1');
    assert(run('check','history')['solver-history.html']>0);
    assert(fs.readFileSync(path.join(folder,'solver-history.html'),'utf8').includes('已轉 R1'));
  }
});

test('unconfigured turns follow the replay, including a shorter win on the same script',t=>{
  const {run,send}=sandbox(t);
  const id='auto-turn',spec=model(id);
  delete spec.target;
  spec.rounds.length=5;
  spec.rounds.at(-1).incoming=0;
  spec.boss.hp=4600;
  run('boss-init --id '+id);
  assert.throws(()=>send('boss-probe',{...spec,target:13}),/長度不符/);
  const probe=send('boss-probe',spec);
  assert.deepEqual([probe.horizon,probe.kill],[9,9]);
  send('boss-log',{id,traces:[{...trace,turns:probe.firstSeedModel}]});
  send('boss-lock',spec);
  run('season-activate --id '+id);
  const ready=run('preview-prepare --season '+id);
  const {intent}=run('preview-confirm --season '+id+' --id F1 --revision '+ready.revision);
  assert.deepEqual([intent.target,intent.kill,intent.aim,intent.gear],[9,9,7,'locked']);
  const loop=run('loop --workers 2 --budget 32 --batches 1');
  assert.deepEqual([loop.target,loop.last.turn,loop.gear,loop.batches],[9,7,'locked',1]);
  assert.equal(loop.kill,run('success','history').current.turn);
  assert.equal(loop.aim,loop.kill===1?null:loop.kill-2);
  assert.equal(run('loop-status --target 9 --brief').loops[0].aim,loop.aim);
  assert(run('verify --id R1','history').ok);
});

test('the earliest possible win never starts a pointless automatic search',t=>{
  const {run,send}=sandbox(t);
  const id='first-turn',spec=model(id);
  delete spec.target;
  spec.rounds.push(...spec.rounds.slice(0,3));
  spec.boss.hp=500;
  run('boss-init --id '+id);
  const probe=send('boss-probe',spec);
  assert.deepEqual([probe.horizon,probe.kill],[19,1]);
  send('boss-log',{id,traces:[{...trace,turns:probe.firstSeedModel}]});
  send('boss-lock',spec);
  run('season-activate --id '+id);
  const r=run('loop --batches 1');
  assert.deepEqual([r.state,r.aim,r.computed],['minimum',null,0]);
  assert.equal(run('hunt --brief').state,'minimum');
  assert.equal(run('solve --budget 8').state,'minimum');
  assert.equal(run('success','history').newWins,0);
});

test('archive before the new boss is known, then activate only after verification',t=>{
  const {run,send,folder,cli,state}=sandbox(t);
  function prepare(id){
    const spec=model(id);
    delete spec.target;
    send('boss-log',{id,traces:[trace]});
    send('boss-lock',spec);
  }
  run('boss-init --id old-01');
  prepare('old-01');
  run('season-activate --id old-01');
  const pages=['solver.html','solver-history.html','solver-failures.html'];
  const original=pages.map(name=>fs.readFileSync(path.join(folder,name)));
  for(const page of original){
    assert(page.includes('<title>Kazran · '));
    assert(page.includes('href="data:image/png;base64,'));
    assert(page.includes('src="data:image/png;base64,'));
    assert(!page.includes('__ICON__'));
  }
  run('boss-init --id pending-01');
  assert.throws(()=>run('season-archive --season other --id pending-01'));
  const archived=run('season-archive --season old-01 --id pending-01');
  assert.equal(archived.archived,'old-01');
  const status=run('status');
  assert.match(cli('monitor'),/暫定/);
  assert.deepEqual([status.season,status.stage,status.boss,status.attribute],['pending-01','research',null,null]);
  assert.equal(status.next,'node tools/solver.cjs boss-gaps --id pending-01');
  assert.equal(run('boss-gaps --id pending-01').topics,0);
  assert.deepEqual(run('loop-status --brief').loops,[]);
  assert.throws(()=>run('hunt --budget 16'),/尚未啟用/);
  assert.throws(()=>cli('start --workers 1','solver'),/暫定/);
  assert.throws(()=>run('season-activate --id pending-01'));
  assert(run('verify --season old-01 --id F1','history').ok);
  assert.throws(()=>run('invalidate --season old-01 --id F1','history'),/唯讀/);
  const prev=path.join(state,'archive','old-01');
  pages.forEach((name,i)=>assert.deepEqual(fs.readFileSync(path.join(prev,name)),original[i]));
  assert(!fs.readFileSync(path.join(folder,'src/bookdata.js'),'utf8').includes('測試王'));
  assert(cli('--check','build').includes('solver.html'));
  prepare('pending-01');
  assert.equal(run('status').stage,'locked');
  assert.equal(run('season-activate --id pending-01').active,'pending-01');
  assert.equal(run('status').stage,'preview');
  assert(run('verify --season old-01 --id F1','history').ok);
});

test('parts squads keep grades across refitting, replacement, crossover and parallel search',t=>{
  const {run,send}=sandbox(t);
  const id='parts-01',spec=model(id);
  spec.scope='parts-v1';
  spec.arena={phases:[{turn:1,element:'無',parts:Array.from({length:25},(_,cell)=>({cell,weak:cell%5===0?2:1}))}],
    moves:{Lathel_1:{target:'front',offsets:[[0,0],[1,0]]},Justia_2:{target:'front'},Alec_1:{target:'all'}}};
  const B=require('../src/planner.js').battle;
  const {gear}=require('../tools/ai/refinement.cjs');
  spec.team=spec.team.map(u=>({...u,...gear(B,B.characters.get(u.name),false,true,false)}));
  for(const u of spec.team)for(const a of u.equipment)a.subs=Array(3).fill('HP');
  run('boss-init --id '+id);
  const {team,...script}=spec;
  const draft=send('boss-team',script);
  assert(draft.top[0]?.valid);
  const probe=send('boss-probe',spec);
  send('boss-log',{id,traces:[{...trace,turns:probe.firstSeedModel}]});
  send('boss-lock',spec);
  run('season-activate --id '+id);
  const a=run('tune --id F1 --budget 16');
  assert(a.delta>0&&a.verified&&a.slots===10);
  run('verify --id '+a.id,'history');
  const b=run('evolve --id F1 --slot 1 --allow 艾瑞克 --skill Alec_1 --budget 3');
  assert(b.top.length);
  const alt=b.top[0].id;
  run('verify --id '+alt,'history');
  const result=run('hunt --seeds F1,'+alt+' --target 13 --budget 40 --workers 2');
  assert.equal(result.teams.length,2);
  assert.deepEqual(result.teams.map(t=>t.budget),[20,20]);
  const mix=run('evolve --id '+a.id+' --from '+alt+' --turn 3 --slot 1 --budget 6');
  assert(mix.top.some(r=>r.graft&&r.turn===3));
  assert.throws(()=>run('evolve --id '+a.id+' --from '+alt+' --turn 2'),/奇數/);
  run('verify --id '+mix.top[0].id,'history');
  const auto=run('hunt --groups 3 --budget 64 --workers 2 --random 151');
  assert(auto.teams.length>=2);
  assert.equal(auto.teams.reduce((n,x)=>n+x.budget,0),64);
  assert.equal(auto.teams.reduce((n,x)=>n+x.computed,0),auto.computed);
  const joint=run('hunt --develop 14 --budget 64 --workers 2 --random 77 --brief');
  assert.equal(joint.teams.reduce((n,x)=>n+x.budget,joint.development.computed),64);
  assert.equal(run('preview-status --season '+id).records,0);
  const upgraded=run('hunt --weapon24 1 --ring24 1 --gloves24 1 --budget 24 --workers 1');
  assert.deepEqual(upgraded.loadout.used,[1,1,1]);
  const fit=run('tune --id '+upgraded.best+' --budget 6');
  assert.notEqual(fit.group,a.group);
  assert.throws(()=>run('hunt --seeds '+a.id+','+fit.id+' --budget 32'),/同級/);
  assert.throws(()=>run('evolve --id '+a.id+' --from '+fit.id+' --budget 3'),/同級/);
  run('verify --id '+fit.id,'history');
});

test('stalled fixed loop invokes local gear and roster exploration without changing grades',t=>{
  const {run,send}=sandbox(t);
  const id='stall-01',spec=model(id);
  spec.team=[{name:'拉德爾',skills:[]}];
  run('boss-init --id '+id);
  const probe=send('boss-probe',spec);
  send('boss-log',{id,traces:[{...trace,turns:probe.firstSeedModel}]});
  send('boss-lock',spec);
  run('season-activate --id '+id);
  const loop=run('loop --budget 16 --batches 2 --workers 1 --intervene 2');
  assert.equal(loop.tactic.stage,'done');
  assert.equal(loop.tactic.fit.computed,0);
  assert(loop.tactic.valid>0);
  assert.deepEqual(loop.loadout.used,[0,0,0]);
  run('verify --id '+loop.tactic.team,'history');
});

test('pair and triple controls can be reloaded by public id, with no cross-grade promotion',t=>{
  const {run,send,folder}=sandbox(t),id='combine-01',spec=model(id);
  spec.team.push({name:'克萊',skills:[]});
  const {team,...script}=spec;
  run('boss-init --id '+id);
  const cov=run('coverage --version '+spec.catalog);
  assert(cov.eligible>58&&cov.usable>95&&cov.blocked.summon>=3);
  const proposal=send('boss-team',script).top[0];
  const pool=['艾瑞克','克萊','拉德爾','悠絲緹亞','海倫娜','泰瑞絲','蕾拉','貝那卡','奧利維爾','女神官','西利亞','芮彼泰雅'];
  const names=pool.filter(n=>!proposal.team.includes(n)).slice(0,2);
  const a=run('boss-team --id '+id+' --file '+path.join(folder,'in.json')+' --from '+proposal.id+' --slots 1,2 --swap '+names.join(',')+' --budget 4');
  assert.equal(a.synergy.ids[0],proposal.id);
  assert.equal(new Set(a.synergy.ids).size,4);
  const probe=send('boss-probe',spec);
  send('boss-log',{id,traces:[{...trace,turns:probe.firstSeedModel}]});
  send('boss-lock',spec);
  run('season-activate --id '+id);
  const command='evolve --id F1 --slots 1,2,3 --allow 艾瑞克,奧利維爾,蕾拉 --budget 8';
  const b=run(command);
  assert.equal(b.tested,8);
  assert.equal(b.synergy.valid,8);
  assert.equal(new Set(b.synergy.ids).size,8);
  assert(Number.isFinite(b.synergy.interaction));
  assert(b.replans>=8);
  run('verify --id '+b.synergy.ids[7],'history');
  const repeat=run(command);
  assert.deepEqual(repeat.synergy,b.synergy);
  assert.equal(repeat.verified,0);
  const auto=run('hunt --budget 128 --develop 28 --workers 1 --brief');
  assert.equal(auto.development.synergy.ids.length,4);
  assert(auto.development.replans>0);
  assert(auto.teams.length>=2);
  assert.equal(run('preview-status --season '+id).records,0);
  assert.throws(()=>run('evolve --id F1 --slots 1,1 --allow 艾瑞克,奧利維爾 --budget 4'));
});

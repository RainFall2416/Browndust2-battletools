'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
function sandbox(t){
  // Deliberately no seasons/current, prior boss, historical plans or private fingerprints.
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'tide-new-boss-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}));
  fs.cpSync(path.join(root,'data/catalog'),path.join(folder,'data/catalog'),{recursive:true});
  const state=path.join(folder,'private/tide');
  const opts={cwd:root,env:{...process.env,TIDE_DATA_ROOT:folder,TIDE_STATE:state},encoding:'utf8',stdio:'pipe',windowsHide:true};
  const cli=(args,tool='tide')=>execFileSync(process.execPath,['tools/'+tool+'.cjs',...args.split(' ')],opts);
  const run=(args,tool)=>JSON.parse(cli(args,tool));
  const send=(cmd,value)=>{
    const f=path.join(folder,'in.json');
    fs.writeFileSync(f,JSON.stringify(value));
    return JSON.parse(execFileSync(process.execPath,['tools/tide.cjs',cmd,'--id',value.id,'--file',f],opts));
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
  const first=run('solve --seeds F1 --budget 200');
  assert(first.computed>0&&first.top[0].best.startsWith('C'));
  assert.equal(run('solve --seeds F1 --budget 200').computed,0);
  assert.equal(run('compare --seeds F1,'+first.top[0].best).turns.length,7);
  assert(run('mix --seeds F1,'+first.top[0].best).tried>0);
  const x=run('challenge --target 13 --rounds 3 --budget 100 --seeds F1');
  assert.equal(run('audit --id '+x.batch,'history').distinct,3);
  assert(run('verify','history').plans>=4);
  assert(run('check','history')['Tide-Failures.html']>0);
  assert(cli('--check','build').includes('Tide.html'));
  for(const name of ['Tide.html','Tide-History.html','Tide-Failures.html']){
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
  assert.equal(run('success','history').newWins,1);
  assert.equal(run('failures','history').count,0);
  assert.equal(run('boss-gaps --id '+id).notes,1);
  assert.equal(run('progress').attempted,0);
  assert.equal(run('audit --season '+id+' --id '+x.batch,'history').replayed,3);
});

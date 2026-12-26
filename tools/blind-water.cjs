'use strict';
// Standalone evaluation. The parent exports a narrow whitelist, never the
// verified skill list, named actors, loadouts, old turns or score threshold.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const digest=x=>createHash('sha256').update(x).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
function run(){
  const {values:o}=require('node:util').parseArgs({options:{seed:{type:'string',default:'227'},teams:{type:'string',default:'96'},steps:{type:'string',default:'800'}}});
  const seed=+o.seed,teams=+o.teams,steps=+o.steps;
  if(![seed,teams,steps].every(Number.isSafeInteger)||seed<0||seed>0xffffffff||teams<8||teams>10000||steps<0||steps>100000)throw Error('seed / teams / steps');
  const root=path.resolve(__dirname,'..'),home=path.join(root,'private/solver');
  const {catalog,event}=read(path.join(home,'archive/water-001/inputs/season.json'));
  if(!/^[a-z0-9-]+$/.test(catalog))throw Error('catalog');
  const {boss,collection,calibration:{slash,contract}}=event;
  const input={seed,teams,steps,boss,collection,calibration:{slash,contract},catalog};
  if(boss.attribute!=='水'||!Number.isFinite(contract)||!Number.isFinite(slash))throw Error('水王設定不完整');
  const base=path.join(home,'experiments');
  fs.mkdirSync(base,{recursive:true});
  const dir=fs.mkdtempSync(path.join(base,'blind-water-'));
  const copy=['tools/blind-water.cjs','history/finish.js','src/planner.js','src/battle.js','src/runtime.cjs','src/book.js','src/names.js',
    ...['catalog','discovery','store','water-season','neutral','fixed','replay','team','refinement','refinement-v1'].map(f=>'tools/ai/'+f+'.cjs')];
  fs.mkdirSync(path.join(dir,'history/models'),{recursive:true});
  for(const f of copy){
    fs.mkdirSync(path.dirname(path.join(dir,f)),{recursive:true});
    fs.copyFileSync(path.join(root,f),path.join(dir,f));
  }
  const shared=fs.readFileSync(path.join(root,'data/catalog',catalog+'.json'));
  fs.writeFileSync(path.join(dir,'catalog.json'),shared);
  fs.writeFileSync(path.join(dir,'input.json'),JSON.stringify({...input,catalogHash:digest(shared)}));
  console.log(path.relative(root,dir));
  const result=spawnSync(process.execPath,['--permission','--allow-fs-read='+dir,'--allow-fs-write='+dir,
    'tools/blind-water.cjs','--isolated'],{cwd:dir,stdio:'inherit',windowsHide:true,env:{SystemRoot:process.env.SystemRoot??''}});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('盲測未完成');
  const file=path.join(dir,'result.json');
  const hash=digest(fs.readFileSync(file));
  fs.writeFileSync(file+'.sha256',hash+'\n',{flag:'wx'});
  console.log('SHA256',hash);
}
function isolated(){
  const input=read('input.json'),{boss,collection,calibration,seed,teams,steps}=input;
  const {gear,roster,ranges,cooldownReduction,worn}=read('catalog.json');
  require('../src/runtime.cjs').use({roster:{...roster,raid15:{boss,collection,calibration,ranges,cooldownReduction,skillIds:[]}},gear:{...gear,worn}});
  const T=require('../src/planner.js'),B=T.battle,book=require('../src/book.js');
  const D=require('./ai/discovery.cjs'),team=require('./ai/team.cjs');
  const moves={};
  for(const c of B.skins.values()){
    const row=book.rowFor(c,5,true),shape=ranges[row?.range.split('_')[1]];
    if(!shape||!['最前方','跳過'].includes(c.target))continue;
    moves[c.costumeId]={target:c.target==='跳過'?'skip':'front',
      offsets:shape.rows.flatMap((ys,x)=>ys.flatMap(y=>[[x-shape.anchor,y]]))};
  }
  const match=Object.fromEntries(['火','水','風','光','暗'].map(k=>{
    const a=B.waterElement(k);
    return [k,{out:1+a.prop,in:a.incoming,bonus:!!a.wind}];
  }));
  const field=B.arena({moves,phases:[{turn:1,element:boss.attribute,match,parts:boss.body.map(cell=>({cell,weak:boss.weak.includes(cell)?2:1}))}]},8);
  const pool=team.roster(T,book,undefined,field);
  const actors=new Map();
  for(const x of pool){
    const ch=B.characters.get(x.name),costumes=x.skills.map(s=>B.skins.get(s.id));
    const u=book.makeUnit({...ch,costumes},new Map(costumes.map(c=>[c.costumeId,book.rowFor(c,5,true)])),'parts-v1');
    const kit=require('./ai/refinement.cjs').gear(B,ch,false,x.damage>0,false);
    for(const a of kit.equipment){
      const w=B.items.get(a.id);
      if(['Helmet','Armor'].includes(w.part))a.subs=['DEF','DEF','DEF'];
      else if(x.damage)a.subs=['CDMG','CDMG',u.atkType==='物'?'ATK%':'MATK%'];
    }
    const training={bond:costumes[0].costumeId,atk:u.atkType==='物'?collection.atk:collection.matk,hp:collection.hp,rate:collection.rate};
    actors.set(x.name,{...u,training,prop:collection.prop,...B.gear(u,kit)});
    x.damage*=1+(match[ch.attribute]?.bonus?collection.prop/100:0);
  }
  let rng=seed;
  const random=n=>Math.floor(((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296)*n);
  function build(names){
    const p=B.waterRaid(T.create('guild',names.map(n=>actors.get(n)),8));
    p.def=boss.def;p.rounds.at(-1).incoming=0;
    return T.clean(p);
  }
  const ranks=['sp','support','survival','damage'].map(k=>pool.slice().sort((a,b)=>b[k]-a[k]));
  const seen=new Map(),valid=[],synergies=[];
  let probes=0;
  function measure(names){
    const core=names.slice().sort().join('/');if(seen.has(core))return seen.get(core);
    const x=D.rebuild(T,build(names.slice().sort()),{depth:4,inherit:false});
    probes+=x.tries;
    const r={...x,core,names,metrics:D.metrics(x.v)};
    seen.set(core,r);
    if(x.valid)valid.push(r);
    return r;
  }
  function pick(k,blocked,width){
    const options=ranks[k].filter(x=>!blocked.includes(x.name));
    return options[random(Math.min(options.length,width))].name;
  }
  for(let n=0;seen.size<teams&&n<teams*5;n++){
    const leaders=D.select(valid,6,n);
    if(n%3===2&&leaders.length&&teams-seen.size>=7){
      const base=leaders[random(leaders.length)],slots=[];
      const size=n%2?3:2;
      while(slots.length<size){const i=random(7);if(!slots.includes(i))slots.push(i)}
      const replacements=[];
      for(let k=0;k<size;k++)replacements.push(pick([3,1,0][k],[...base.names,...replacements],12));
      const result=D.factorial(replacements,mask=>{
        const names=base.names.slice();
        for(const [k,i] of slots.entries())if(mask&(1<<k))names[i]=replacements[k];
        return measure(names);
      });
      synergies.push({...result,slots,base:base.names});
    }else{
      const names=[];
      for(const k of [0,1,3,2,1,3,3])names.push(pick(k,names,n===0?1:3+random(16)));
      measure(names);
    }
  }
  if(!valid.length)throw Error('沒有通過存活及 SP 核對的陣容');
  const leaders=valid.slice().sort(D.order).slice(0,3);
  const top=[...new Set([...leaders,...D.select(valid,6)])],baseline=top[0].total;
  const checks=new Set();
  for(let n=0;n<steps;n++){
    const k=n%2?Math.floor(n/2)%top.length:Math.floor(n/2)%Math.min(3,top.length),base=top[k];
    const p={...base.p,rounds:structuredClone(base.p.rounds)};
    for(let count=1+random(4);count>0;count--){
      const j=random(8),i=random(7),r=p.rounds[j],u=p.units[i],b=random(7);
      switch(random(5)){
        case 0:[r.order[i],r.order[b]]=[r.order[b],r.order[i]];break;
        case 1:T.move(r,i,random(25));break;
        case 2:r.hero=r.hero?0:2;break;
        default:{
          const id=random(u.skills.length+1);
          r.actions[i]=T.action(id,id?random(1+u.skills[id-1].max):0);
        }
      }
    }
    const key=digest(base.core+JSON.stringify(p.rounds));
    if(checks.has(key))continue;
    checks.add(key);
    const x=D.assess(T,p);
    if(x.valid&&D.order(x,base)<0)top[k]={...base,...x,metrics:D.metrics(x.v)};
  }
  const replay=require('./ai/replay.cjs').replay,finish=require('../history/finish.js');
  const results=top.sort(D.order).map(({core,p,v,kill,total,metrics})=>{
    const plan=replay({fixed:true,T:{...T,simulate:q=>finish(T.simulate(q),q)}},p,v);
    if(plan.units.some(u=>u.equipment.some(a=>a.ref!==23)))throw Error('grade');
    return {core,total,kill,metrics,plan};
  });
  const report={model:'waterRaid-general',seed,available:pool.length,teams:seen.size,legal:valid.length,probes,
    changes:checks.size,pareto:D.pareto(valid).length,baseline,experiments:synergies.length,best:results[0].total,kill:results[0].kill};
  fs.writeFileSync('result.json',JSON.stringify({report,synergies,results}),{flag:'wx'});
  console.log(JSON.stringify(report));
}
if(require.main===module){
  if(process.argv[2]==='--isolated')isolated();
  else run();
}

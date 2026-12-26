'use strict';
// Draft experiments never enter the verified replay tables. A model must
// choose and measure a candidate before boss-lock can release the season.
const fs=require('node:fs'),path=require('node:path');
const {check,parse,json,hash,catalog,draft}=require('./catalog.cjs');
const {neutral,applicable}=require('./neutral.cjs');
const {complete}=require('./replay.cjs');
const finish=require('../../history/finish.js');
const discovery=require('./discovery.cjs');
function roster(T,B,allowed,field,skillId){
  const pool=[];
  for(const ch of T.battle.characters.values()){
    if(allowed&&!allowed.includes(ch.character))continue;
    const choices=[];
    for(const c of ch.costumes){
      const row=B.rowFor(c,5,true);
      if(!row||row.extra||c.summons?.length||c.costumeId==='Diana_3'||skillId&&c.costumeId!==skillId)continue;
      if(field&&['最前方','跳過'].includes(c.target)&&!field.moves[c.costumeId])continue;
      const {skill,omitted}=B.convert(c,row,field?'parts-v1':'single-neutral');
      if(omitted.length)continue;
      if(field&&skill.hits&&(skill.power||!['自己','我方'].includes(c.target))&&!field.moves[c.costumeId])continue;
      const ally=skill.fx.filter(f=>(field?.phases.some(q=>q.match[ch.attribute]?.bonus)||applicable(f))&&f.area!=='self');
      const guard=ally.filter(f=>/heal|barrier|shield|guard|def|mitig/i.test(f.kind)).length;
      const coverage=field?Math.max(0,...field.phases.map(q=>{
        const weight=q.match[ch.attribute]?.out??1;
        return weight*Math.max(...[0,5,10,15,20].map(pos=>T.battle.targets(field,q,pos,ch,skill,{id:1})
          .reduce((sum,x)=>sum+x.weak*x.scale,0)));
      })):1;
      const damage=skill.power*ch.maxlevel.atk/100*coverage;
      const vulnerable=Object.values(c.effects).some(e=>e.applyTarget==='enemy'&&e.params.vulnerabilityType);
      const refund=Object.values(c.effects).find(e=>e.fnName==='applyActionSp_increase'&&e.applyTarget==='ally');
      const income=skill.gain+(refund?(row[refund.params.per_value]??refund.params.per_value):0);
      const value=damage/(1+skill.sp/4)+500*income+300*(ally.length+Number(vulnerable))+100*skill.hits;
      choices.push({id:c.costumeId,value,guard,damage,sp:income,links:skill.hits,buff:ally.length+Number(vulnerable)});
    }
    if(!choices.length)continue;
    choices.sort((a,b)=>b.value-a.value);
    const skills=choices.slice(0,3);
    const best=k=>Math.max(...skills.map(s=>s[k]));
    pool.push({name:ch.character,alternates:choices.slice(3).map(s=>s.id),skills:skills.map(s=>({id:s.id,level:5,potential:true})),
      damage:best('damage'),sp:best('sp'),buff:best('buff'),support:best('buff')*3+best('links'),
      survival:best('guard')*10000+ch.maxlevel.hp});
  }
  if(allowed)for(const name of allowed)check(pool.some(x=>x.name===name),
    name+' 未收錄或無可模擬技能，fixed-v1 不支援動態召喚及自毀');
  return pool;
}
function order(a,b){
  return +b.valid-+a.valid||b.survived-a.survived||(a.kill||99)-(b.kill||99)||b.total-a.total||b.spare-a.spare;
}
function evaluate(T,spec,team){
  const carries=team.filter(u=>u.damage>0).sort((a,b)=>b.damage-a.damage).slice(0,2);
  if(!carries.length)carries.push(team[0]);
  const pressure=spec.rounds.reduce((n,r)=>n+(r.incomingType==='魔'?1:-1)*r.incoming,0);
  const model={...spec,team:team.map(u=>({name:u.name,skills:u.skills,
    ...require('./refinement.cjs').gear(T.battle,T.battle.characters.get(u.name),false,carries.includes(u),pressure>0)}))};
  const p=neutral(model,model.id)[0];
  // Arrange around the safest available centre. Damage dealers act after setup.
  for(const [j,r] of p.rounds.entries()){
    const cells=Array.from({length:25},(_,i)=>i);
    const cost=i=>(r.area.includes(i)?100:0)+Math.abs(i%5-2)+Math.abs(Math.floor(i/5)-2);
    const phase=p.arena?.phases.findLast(x=>x.turn<=2*j+1);
    r.pos=team.map((_,index)=>{
      const u=p.units[index];
      function value(pos){
        if(!phase)return -cost(pos);
        const coverage=Math.max(...[{},...u.skills].map((s,id)=>T.battle.targets(p.arena,phase,pos,u,s,{id})
          .reduce((sum,z)=>sum+z.weak*z.scale,0)));
        return coverage*20-cost(pos);
      }
      cells.sort((a,b)=>value(b)-value(a));
      return cells.shift();
    });
    r.order.sort((a,b)=>team[b].sp-team[a].sp||team[b].support-team[a].support||team[a].damage-team[b].damage);
  }
  const base=T.simulate(p);
  const built=discovery.rebuild(T,p);
  const plans=base.errors?[built.p]:[built.p,T.draft(p).plan];
  const trials=plans.map(q=>{
    const v=finish(T.simulate(q),q),last=v.turns.at(-1);
    const total=v.total-last.secondTick;
    const alive=v.turns.findIndex(t=>t.rows.some(a=>!a.hp||a.hpAfterHit===0));
    const valid=complete(v,q.rounds.length)&&(!v.kill||total>=p.hp);
    if(valid)require('./replay.cjs').replay({fixed:true,T:{...T,simulate:x=>finish(T.simulate(x),x)}},q,v);
    const failure=v.turns.find(t=>t.problems.length||t.spent>t.start||t.rows.some(r=>!r.hp||r.hpAfterHit===0));
    const spare=Math.min(...v.turns.map(t=>t.start-t.spent));
    const production=team.map((u,i)=>({i,damage:v.turns.reduce((s,t)=>s+(t.rows.find(a=>a.i===i)?.damage||0),0)}));
    const weak=production.filter(x=>!team[x.i].sp&&!team[x.i].buff).sort((a,b)=>a.damage-b.damage)[0]?.i;
    const next=alive>=0?'survival':spare<=1?'sp':v.turns.some(t=>t.links<5)?'support':'damage';
    const seed={order:q.rounds.map(r=>r.order),pos:q.rounds.map(r=>r.pos),
      actions:q.rounds.map(r=>r.actions.map(a=>4*a.id+a.b))};
    return {model:{...model,seeds:[seed]},metrics:discovery.metrics(v),core:team.map(u=>u.name).sort().join('/'),carries:carries.map(u=>u.name),failure:failure&&[failure.t,failure.problems[0]??"生存"],valid,spare,kill:v.kill,total,next,weak,
      survived:alive<0?99:alive*2+1};
  });
  return trials.sort(order)[0];
}
function team(db,{file,id,size=8,budget=12,random=1,allow,from,slots:positions,swap}){
  const spec=parse(file);
  check(spec.id===id&&spec.engine==='fixed-v1'&&['single-neutral','parts-v1'].includes(spec.scope),'請使用已支援的當期模型');
  check(!('team' in spec||'seeds' in spec),'請提供未指定 team 與 seeds 的首領劇本，續測可加 --from P號');
  check(size>=1&&size<=8&&budget>=1&&budget<=64&&random<=0xffffffff,'size 1～8，budget 1～64，random 為 uint32');
  const cat=catalog(spec.catalog);
  const allowed=allow?.split(',');
  const scope=hash([spec,cat.digest,size,allowed?.slice().sort(),6]);
  try{
    require('../../src/runtime.cjs').use(cat.load({boss:spec.boss,skillIds:[],collection:{atk:0,matk:0,hp:0,prop:0,rate:0},fixedId:id}));
  }finally{cat.db.close()}
  const T=require('../../src/planner.js'),B=require('../../src/book.js');
  const pool=roster(T,B,allowed,spec.arena&&T.battle.arena(spec.arena,spec.rounds.length));
  check(pool.length>=size,'可用角色不足，請縮小 size 或調整名單');
  db.exec('CREATE TABLE IF NOT EXISTS team_trial(n INTEGER PRIMARY KEY,scope TEXT,k TEXT,body TEXT,UNIQUE(scope,k))');
  const prior=db.prepare('SELECT * FROM team_trial WHERE scope=? ORDER BY n').all(scope);
  const seen=new Set(prior.map(r=>r.k));
  const results=prior.map(r=>({...JSON.parse(r.body),n:r.n}));
  const source=from&&results.find(r=>'P'+r.n===from);
  check(!from||source,'候選隊伍不在相同劇本、名單及人數下');
  const rand=n=>Math.floor(((random=(Math.imul(random,1664525)+1013904223)>>>0)/4294967296)*n);
  const roles=['sp','support','damage','survival','damage','support','damage','damage'];
  const rank=Object.fromEntries([...new Set(roles)].map(k=>[k,pool.slice().sort((a,b)=>b[k]-a[k])]));
  const save=db.prepare('INSERT OR IGNORE INTO team_trial(scope,k,body) VALUES(?,?,?)');
  let tested=0,swaps=0,synergy;
  const key=slots=>hash(slots.map(x=>[x.name,...x.skills.map(s=>s.id).sort()]).sort((a,b)=>a[0].localeCompare(b[0])));
  const parentSlots=parent=>parent.model.team.map(u=>({...pool.find(x=>x.name===u.name),skills:u.skills}));
  if(positions||swap){
    const slots=positions?.split(',').map(n=>Number(n)-1),names=swap?.split(',');
    check(source&&slots&&names&&[2,3].includes(slots.length)&&names.length===slots.length&&budget>=2**slots.length&&
      slots.every(n=>Number.isInteger(n)&&n>=0&&n<size)&&new Set(slots).size===slots.length&&new Set(names).size===names.length&&
      names.every(name=>pool.some(x=>x.name===name)&&!source.model.team.some(u=>u.name===name)),
      '協同測試需要同範圍 --from P號、--slots 與 --swap，兩或三個不同的外部角色及足夠預算');
    const ids=[];
    synergy=discovery.factorial(names,mask=>{
      const lineup=parentSlots(source);
      slots.forEach((i,k)=>{if(mask&(1<<k))lineup[i]=pool.find(x=>x.name===names[k])});
      const k=key(lineup);
      let row=results.find(x=>key(x.model.team)===k);
      if(!row){
        row=evaluate(T,spec,lineup);row.parent=from;
        const saved=save.run(scope,k,json(row));
        check(saved.changes,'另一程序已寫入，請重新查詢');
        row.n=saved.lastInsertRowid;tested++;swaps++;
        results.push(row);
      }
      ids.push('P'+row.n);
      return row;
    });
    Object.assign(synergy,{ids,slots:slots.map(i=>i+1)});
  }
  for(let i=0;!synergy&&i<budget*12&&tested<budget;i++){
    results.sort(order);
    const promising=discovery.select(results.filter(r=>r.valid),4,i);
    const parent=source||promising[i%Math.max(1,promising.length)]||results[0];
    const replace=parent&&i%3!==2;
    const slots=replace?parentSlots(parent):[];
    const slot=replace?(i%3===0?(parent.weak??rand(size)):rand(size)):0;
    if(replace)slots[slot]=null;
    for(let j=slot;j<size;j++){
      if(slots[j])continue;
      const role=replace?(i%3===0?parent.next:roles[rand(roles.length)]):size<3?'damage':roles[j];
      const choices=rank[role].filter(c=>!slots.some(u=>u?.name===c.name));
      const count=Math.min(choices.length,1+i);
      slots[j]=choices[rand(count)];
    }
    if(source&&replace){
      const candidate=slots[slot];
      if(candidate.alternates.length){
        const skills=candidate.skills.slice();
        skills[rand(skills.length)]={id:candidate.alternates[rand(candidate.alternates.length)],level:5,potential:true};
        slots[slot]={...candidate,skills};
      }
    }
    const k=key(slots);
    if(seen.has(k))continue;
    seen.add(k);
    const result=evaluate(T,spec,slots);
    if(replace)result.parent='P'+parent.n;
    const saved=save.run(scope,k,json(result));
    if(!saved.changes)continue;
    if(replace)swaps++;
    tested++;
    results.push({...result,n:saved.lastInsertRowid});
  }
  const folder=path.join(draft(id),'teams');
  fs.mkdirSync(folder,{recursive:true});
  results.sort(order);
  const shortlist=discovery.select(results.filter(r=>r.valid),3,prior.length);
  const failed=results.find(r=>!r.valid);
  if(!shortlist.length&&failed)shortlist.push(failed);
  const child=from&&results.find(r=>r.parent===from);
  if(child&&!shortlist.includes(child))shortlist.push(child);
  if(synergy)for(const x of results)if(synergy.ids.includes('P'+x.n)&&!shortlist.includes(x))shortlist.push(x);
  const entries=shortlist.map(r=>{
    const ref='P'+r.n;
    const dest=path.join(folder,ref+'.json');
    if(r.valid&&!fs.existsSync(dest))fs.writeFileSync(dest,json(r.model),{flag:'wx'});
    return {id:ref,parent:r.parent,advantages:r.valid?discovery.advantages(r.metrics,shortlist[0].metrics):undefined,team:r.model.team.map(u=>u.name),carries:r.carries,valid:r.valid,kill:r.kill,total:r.total,
      spare:r.spare,next:r.next,failure:r.failure,...(r.survived===99?{}:{loss:r.survived})};
  });
  check(entries.length,'候選已由其他程序提交，請重查');
  const top=entries.filter(r=>r.valid),diagnostics=entries.filter(r=>!r.valid);
  return {stage:'draft',tested,swaps,synergy,prior:prior.length,
    ...(child?{comparison:{base:from,child:'P'+child.n,delta:child.total-source.total,
      preferred:order(child,source)<0?'P'+child.n:from}}:{}),top,
    ...(diagnostics.length?{diagnostics}:{}),
    ...(top.length?{file:path.relative(process.cwd(),path.join(folder,top[0].id+'.json'))}:{})};
}
function coverage(T,B,field){
  const out={characters:T.battle.characters.size,costumes:T.battle.skins.size,eligible:0,usable:0,
    blocked:{},effects:{}};
  const plans=roster(T,B,undefined,field);
  const ids=new Set(plans.flatMap(x=>[...x.skills.map(s=>s.id),...x.alternates]));
  out.eligible=plans.length;out.usable=ids.size;
  for(const c of T.battle.skins.values()){
    if(ids.has(c.costumeId))continue;
    const row=B.rowFor(c,5,true);
    const missing=row?B.convert(c,row,field?'parts-v1':'single-neutral').omitted:[];
    const reason=c.summons?.length||c.costumeId==='Diana_3'?'summon':!row||row.extra?'special':missing.length?'effects':'range';
    out.blocked[reason]=(out.blocked[reason]??0)+1;
    if(reason==='effects')for(const f of new Set(missing))out.effects[f]=(out.effects[f]??0)+1;
  }
  out.effects=Object.entries(out.effects).sort((a,b)=>b[1]-a[1]).slice(0,8);
  return out;
}
module.exports={team,roster,coverage,evaluate};

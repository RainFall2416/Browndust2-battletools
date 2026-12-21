'use strict';
// AI supplies the intent. The engine owns roster copying, validation and replay.
const {check,transaction,json}=require('./catalog.cjs');
const {engine,get,insert,inputKey,exact,goal}=require('./store.cjs');
const {replay}=require('./replay.cjs');
const fields=['hero','position','order','skills'];
function parents(ctx,seeds){
  check(seeds?.length===2&&seeds[0]!==seeds[1],'指定兩條不同排軸 --seeds A,B');
  const [a,b]=seeds.map(id=>get(ctx.db,id));
  check(a.rule===ctx.m.rule&&b.rule===ctx.m.rule&&a.target===b.target,'需同目標、當期規則的兩條軸');
  check(a.data.units.length===b.data.units.length,'請先選相同 ET 數的兩條軸');
  check((a.data.allCrit!==false)===(b.data.allCrit!==false),'致命設定不同，請選相同條件');
  return [a,b];
}
function compare(ctx,{seeds}){
  const [a,b]=parents(ctx,seeds),e=engine(ctx);
  const [x,y]=[a,b].map(r=>e.T.simulate(e.decode(r.data)).turns);
  const slots=a.data.units.flatMap(([name],i)=>name===b.data.units[i][0]?[]:[[i+1,name,b.data.units[i][0]]]);
  return {seeds,target:a.target,total:[a.total,b.total],slots,
    turns:a.data.turns.map((t,j)=>[2*j+1,a.meta.damage[j],b.meta.damage[j]-a.meta.damage[j],
      x[j].start-x[j].spent,y[j].start-y[j].spent,fields.filter((_,i)=>json(t[i])!==json(b.data.turns[j][i])).join('+')])};
}
function strategies(a,b){
  const result=[];
  for(let t=1;t<a.target;t+=2)result.push('1-'+t+':all',(t+2)+'-'+a.target+':all');
  for(const field of ['position','order','skills','position+order','hero']){
    result.push('1-'+a.target+':'+field);
    for(let t=1;t<=a.target;t+=2)result.push(t+':'+field);
  }
  if(a.rule!=='fixed')for(const i of [1,2,3,4,5,7,8])result.push('team:'+i);
  return result;
}
function compose(a,b,spec){
  const d=structuredClone(a.data),src=b.data;
  check(spec.length<=240,'組合指令太長');
  const parts=spec.split(',');
  // Roster transfers include the selected slot's bond, equipment, upgrades and all actions.
  for(const part of parts.filter(s=>s.startsWith('team:'))){
    check(a.rule!=='fixed','固定劇本使用已驗證的隊員');
    const slots=part.slice(5).split('+').map(Number);
    check(slots.every(i=>[1,2,3,4,5,7,8].includes(i)),'team 用 1 起算，ET 須隨召喚者');
    const chosen=new Set(slots.map(i=>i-1));
    for(const i of chosen){
      d.units[i]=src.units[i];
      if(i===2)d.shield=src.shield;
      d.turns.forEach((t,j)=>{
        t[3][i]=src.turns[j][3][i];
        if(i===2&&d.units.length===9)t[3][8]=src.turns[j][3][8];
      });
    }
    const raised=(u,key,i)=>u.profile?.[key]===24||Array.isArray(u.profile?.[key])&&u.profile[key].includes(i);
    const profile={};
    for(const key of ['weapon','gloves']){
      const above=[0,1,2,3,4,6,7].filter(i=>raised(chosen.has(i)?src:d,key,i));
      if(above.length)profile[key]=above;
    }
    delete d.profile;
    if(Object.keys(profile).length)d.profile=profile;
  }
  check(new Set(d.units.map(u=>u[0])).size===d.units.length,'隊員重複');
  for(const part of parts.filter(s=>!s.startsWith('team:'))){
    const match=/^(\d+)(?:-(\d+))?:([a-z+]+)$/.exec(part);
    check(match,'格式如 1-5:order,13:skills');
    const first=+match[1],last=+(match[2]||match[1]);
    check(first%2===1&&last%2===1&&first<=last&&last<=a.target,'只可用目標內的我方奇數回合');
    const take=match[3]==='all'?fields:match[3].split('+');
    for(const field of take){
      const k=fields.indexOf(field);
      check(k>=0,'可選 all、order、position、skills、hero');
      if(k===3)check(d.units.every(([n],i)=>src.units[i][0]===n),'角色不同，先用 team 選取 B 的不同角色');
      for(let t=first;t<=last;t+=2)d.turns[t>>1][k]=src.turns[t>>1][k];
    }
  }
  return d;
}
function evaluate(e,p,target){
  const k=e.prepare(p),z=k.evaluate(k.input,true);
  if(!z||z.invalid)return '技能、冷卻或召喚時機';
  if(z.debt)return 'SP 不足';
  if(z.death)return '隊員陣亡';
  if(!e.fixed&&z.openingGauge<1000)return '英雄充能不足';
  const v=e.T.simulate(p);
  if((!e.fixed&&!v.native16)||v.errors||v.turns.length!==p.rounds.length)return '未通過完整模擬';
  if(v.kill&&v.kill!==target)return '擊殺回合不同';
  for(const t of v.turns){
    if(t.blocked||t.start<t.spent||t.start>30||t.end>30||t.end<0)return 'T'+t.t+' 行動或 SP 不符';
    if(t.arrival?.hp===0||t.rows.some(r=>!r.hp||r.hpAfterHit===0))return 'T'+t.t+' 陣亡';
  }
  const total=v.total-v.turns.at(-1).secondTick;
  check(total===(target===13?z.d13:z.total),'快算與結算不符');
  replay(e,p,v);
  return {total,kill:v.kill,damage:v.turns.map(t=>t.roundDamage)};
}
function mix(ctx,{seeds,take}){
  const {db,m}=ctx,[a,b]=parents(ctx,seeds),{target}=a;
  const specs=take?take.split('|'):strategies(a,b);
  check(!take||specs.length<=16,'最多 16 個指定組合');
  const e=engine(ctx), rejected=new Map(),results=[];
  const claim=db.prepare('INSERT OR IGNORE INTO seen VALUES(?,NULL)');
  const known=db.prepare('SELECT id FROM replay_results WHERE exact=? LIMIT 1');
  let duplicates=0,prior;
  for(const spec of specs){
    let p,data;
    try{
      const d=compose(a,b,spec);
      p=e.validateNew(e.decode(d));
      data=e.encode(p);
      check(json(d.turns)===json(data.turns),'召喚時機或行動不相容');
    }catch(err){
      const reason=err.message.slice(0,65);
      rejected.set(reason,(rejected.get(reason)||0)+1);
      continue;
    }
    const key=exact(inputKey(data),data.turns);
    transaction(db,()=>{
      if(!claim.run(Buffer.from(key,'hex')).changes){
        duplicates++;
        if(specs.length===1)prior=known.get(key)?.id;
        return;
      }
      const scored=evaluate(e,p,target);
      if(typeof scored==='string'){
        rejected.set(scored,(rejected.get(scored)||0)+1);
        return;
      }
      const id='M'+key.slice(0,20),needed=goal(m,target);
      const gain=scored.total-Math.max(a.total,b.total);
      insert(db,{id,data,target,needed,rule:m.rule,tier:e.fixed?'fixed':e.T.battle.carryTier(p),...scored,
        parents:seeds,take:spec,improved:gain>0,note:seeds.join(' + ')+'　採用 B 的 '+spec});
      results.push({id,take:spec,total:scored.total,gain,gap:needed-scored.total,won:scored.kill===target&&scored.total>=needed});
    });
  }
  results.sort((x,y)=>+y.won-+x.won||y.total-x.total);
  return {target,tried:specs.length,duplicates,prior,verified:results.length,
    rejected:Object.fromEntries([...rejected].sort((a,b)=>b[1]-a[1]).slice(0,3)),top:results.slice(0,3)};
}
module.exports={mix,compare};

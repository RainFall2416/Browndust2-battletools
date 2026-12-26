'use strict';
// A verified turn script. Legacy single-neutral plans keep their original codec.
const {check,json}=require('./catalog.cjs');
function fields(obj,required,optional=[]){
  check(obj&&typeof obj==='object'&&!Array.isArray(obj),'設定須為物件');
  for(const k of required)check(Object.hasOwn(obj,k),'尚缺 '+k);
  for(const k of Object.keys(obj))check(required.includes(k)||optional.includes(k),'fixed-v1 不支援 '+k);
}
function initial(profile,id){
  const T=require('../../src/planner.js'),B=require('../../src/book.js');
  fields(profile,['id','engine','catalog','boss','rounds','team','allCrit','scope'],['target','seeds','benchmark','conclusions','arena']);
  check(profile.id===id&&profile.engine==='fixed-v1'&&['single-neutral','parts-v1'].includes(profile.scope),'需明確指定本期 ID、fixed-v1 與適用範圍');
  const {target,boss,team,rounds,allCrit}=profile;
  check((profile.scope==='parts-v1')===(profile.arena!==undefined),'parts-v1 必須提供 arena，單體劇本不可附加部位');
  check(Array.isArray(rounds)&&rounds.length>=1&&rounds.length<=20,'需列出 1～20 輪完整敵方行動');
  check(target===undefined||target===rounds.length*2-1,'舊版 target 與劇本長度不符');
  fields(boss,['name','hp','def','initial','regen','normal','chain']);
  const label=s=>typeof s==='string'&&s.trim()&&s.length<=40&&!/[<>&]/.test(s);
  check(label(boss.name)&&typeof allCrit==='boolean','首領名稱或致命模式不正確');
  check(Array.isArray(team)&&team.length>=1&&team.length<=8,'固定劇本支援 1～8 名隊員');
  const actors=team.map(slot=>{
    fields(slot,['name','skills'],['ref','equipment','training']);
    const ch=T.battle.characters.get(slot.name),choices=new Map();
    check(ch&&Array.isArray(slot.skills),'圖鑑查無角色或技能清單');
    const costumes=slot.skills.map(s=>{
      fields(s,['id','level','potential']);
      const c=ch.costumes.find(v=>v.costumeId===s.id);
      const row=c&&B.rowFor(c,s.level,s.potential);
      check(row&&!choices.has(s.id),'技能不存在或重複 '+s.id);
      check(!c.summons?.length&&s.id!=='Diana_3','此技能仍有未支援效果，動態召喚 '+s.id);
      check(!row.extra&&!B.convert(c,row,profile.scope).omitted.length,'此技能仍有未支援效果 '+s.id);
      choices.set(s.id,row);
      return c;
    });
    const u=B.makeUnit({...ch,costumes},choices,profile.scope);
    return {...u,...T.battle.gear(u,slot),...(slot.training?{training:slot.training}:{})};
  });
  check(new Set(actors.map(u=>u.name)).size===actors.length,'隊員不可重複');
  const base=T.create('guild',actors,rounds.length);
  if(profile.arena){
    base.arena=T.battle.arena(profile.arena,rounds.length);
    for(const u of actors)for(const s of u.skills){
      const id=s.skinId;
      if(s.hits&& (s.power||!['自己','我方'].includes(T.battle.skins.get(id)?.target)))
        check(base.arena.moves[id],'未確認技能範圍 '+id);
    }
  }else base.neutral=true;
  const {name,...stats}=boss;
  Object.assign(base,stats,{enemy:name,name,allCrit});
  rounds.forEach((r,j)=>{
    fields(r,['boss','area','incoming','incomingType','clear','delta','scale']);
    check(label(r.boss)&&Number.isSafeInteger(r.incoming)&&['物','魔'].includes(r.incomingType),'請核對第 '+(2*j+2)+' 回合名稱、傷害與類型');
    Object.assign(base.rounds[j],r);
  });
  const seeds=profile.seeds??[{}];
  check(Array.isArray(seeds)&&seeds.length>0&&seeds.length<=16,'需 1～16 條建檔用排軸');
  return seeds.map(seed=>{
    fields(seed,[],['pos','order','actions']);
    const p=structuredClone(base);
    for(const [field,values] of Object.entries(seed)){
      check(Array.isArray(values)&&values.length===rounds.length,'各輪需指定 '+field);
      values.forEach((row,j)=>{
        check(Array.isArray(row)&&row.length===actors.length,'欄位數量須與隊員相同');
        p.rounds[j][field]=field==='actions'?row.map(a=>{
          check(Number.isSafeInteger(a)&&a>=0&&a<=67,'技能須以 4×技能序號＋爆發填寫');
          return T.action(a>>2,a&3);
        }):row;
      });
    }
    return T.clean(p);
  });
}
function simulate(T,p){
  const v=T.simulate(p),last=v.turns.at(-1);
  // A final enemy tick cannot give an earlier player-turn kill.
  if(v.kill===last.t&&v.total-last.secondTick<p.hp)v.kill=0;
  return v;
}
function adapter(m){
  const T=require('../../src/planner.js');
  const base=m.event.template;
  const units=base.units.map(u=>[u.name]);
  // Keep old names-only rows byte-identical. Changed actors carry their
  // serialized stats/skills/loadout, independent of the grade allocation.
  function actor(u){
    const {equipment,ref,...body}=u;
    return {...body,equipment:equipment.map(({ref,override,...item})=>item)};
  }
  const original=base.units.map(u=>json(actor(u)));
  function encode(p){
    const roster=p.units.map((u,i)=>{
      const current=actor(u);
      return json(current)===original[i]?units[i]:[u.name,current];
    });
    return {units:roster,allCrit:p.allCrit,turns:p.rounds.map(r=>[0,r.pos,r.order,r.actions.map(a=>a.id*4+a.b)])};
  }
  function restore(turns){
    return {...base,rounds:turns.map(([,pos,order,a],i)=>({...base.rounds[i],pos,order,
      actions:a.map(n=>T.action(n>>2,n&3))}))};
  }
  function decode(data){
    check(data.allCrit===base.allCrit&&data.units.length===units.length&&data.turns.length===base.rounds.length,'劇本或陣容不一致');
    const p=restore(data.turns);
    if(json(data.units)===json(units))return p;
    p.units=data.units.map(([name,body],i)=>{
      if(!body){check(units[i][0]===name,'隊員資料不足');return base.units[i]}
      check(body.name===name&&T.battle.characters.has(name)&&!body.autoET,'隊員不符');
      return {...body,ref:23};
    });
    check(new Set(p.units.map(u=>u.name)).size===units.length,'隊員不可重複');
    return T.clean(p);
  }
  function validateNew(p){
    const q=T.clean(p);
    check(q.units.length===units.length&&q.rounds.length===base.rounds.length&&!q.waterRaid,'固定劇本輸入不符');
    return q;
  }
  function prepare(p){
    return {input:encode(p).turns,restore,fromTurns:turns=>turns,evaluate(turns){
      const v=simulate(T,restore(turns));
      const total=v.total-v.turns.at(-1).secondTick;
      return {invalid:v.errors,kill:v.kill,death:v.turns.some(t=>t.rows.some(r=>!r.hp||r.hpAfterHit===0)),
        debt:v.turns.some(t=>t.spent>t.start),total,d13:total};
    }};
  }
  return {T:{...T,simulate:p=>simulate(T,p)},decode,encode,validateNew,prepare,fixed:true};
}
function trace(v){
  return v.turns.map(t=>[t.start,t.spent,t.end,t.roundDamage,t.rows.reduce((s,r)=>s+(r.incoming||0),0),t.purged.length]);
}
module.exports={adapter,initial,trace,fields};

'use strict';
const {gzipSync}=require('node:zlib');
const limit=2000;

// Rank against the complete snapshot before limiting the browser's initial rows.
// Entries arrive in increasing serial order. Keep the oldest on a damage tie.
function windowFor(failures){
  const recent=[],picks=new Map(),wind=new Map(),teams=new Map(),gear=new Map();
  const counts={all:0},blocks=[];
  let older=[];
  function best(map,key,c){
    if(!map.has(key)||require('./records.cjs').better(c.kill,c.total,map.get(key).kill,map.get(key).total))map.set(key,c);
  }
  function consider(c){
    if(c.invalid||c.longer)return;
    const {target,p,rule}=c,u=p.units;
    const group=c.group?'/'+c.group:'';
    if(rule==='fixed'){best(picks,target+'/fixed'+group,c);return}
    const {battle}=require('../raid-search.cjs').T;
    if(c.primary!==undefined||rule==='carry71')
      best(picks,target+'/'+(c.gear??(c.primary!==undefined?'primary':battle.carryTier(p)))+group,c);
    if(rule==='carry71'&&p.allCrit&&['芮彼泰雅','海倫娜','黛安娜'].every((name,i)=>u[i].name===name)){
      if(target===13&&u.length===8&&['黎維塔','克蕾西亞','ET001'].every((name,i)=>u[i+3].name===name)
        &&u.slice(6).every(a=>a.attribute==='風'))
        best(wind,u.slice(6).map(a=>a.name).sort().join('/'),c);
      if(u[6].name==='涅肯達莉亞'&&u[7].name==='達非'){
        const key=u.slice(3,5).map(a=>a.name).sort().join('、');
        if(!teams.has(key))teams.set(key,new Map());
        best(teams.get(key),target+'/'+u.length,c);
      }
    }
    if(c.note?.startsWith('雙風固定排程對照。')){
      const raised=unit=>{
        const parts=unit.equipment.filter(e=>e.ref===24).map(e=>battle.items.get(e.id).part);
        return Number(parts.includes('Weapon'))+2*Number(parts.includes('Gloves'));
      };
      const n=raised(u[6]),d=raised(u[7]),key=[target,n,d].join('/');
      if(!gear.has(key))gear.set(key,{target,n,d});
      gear.get(key)[p.allCrit?'full':'normal']=c;
    }
  }
  function pack(){
    if(!older.length)return;
    const first=+older[0].id.slice(1),last=+older.at(-1).id.slice(1);
    const targets=[...new Set(older.map(c=>c.target))].join(',');
    const payload=gzipSync(JSON.stringify(older),{level:1}).toString('base64');
    blocks.push({first,last,targets,payload});
    older=[];
  }
  for(const c of failures){
    consider(c);
    counts[c.target]=(counts[c.target]||0)+1;
    const i=counts.all++%limit;
    if(recent[i])older.push(recent[i]);
    recent[i]=c;
    if(older.length===128)pack();
  }
  pack();
  const initial=new Map(recent.map(c=>[c.id,c]));
  const keep=c=>{initial.set(c.id,c);return c.id};
  const ids=map=>Object.fromEntries(Array.from(map,([key,c])=>[key,keep(c)]));
  const complete=r=>r?.normal&&r.full;
  const scope={limit,counts,picks:ids(picks),wind:Array.from(wind.values(),keep),
    teams:Array.from(teams,([name,rows])=>({name,best:ids(rows)})),
    gear:Array.from(gear.values()).filter(r=>complete(r)&&complete(gear.get(r.target+'/0/0')))
      .map(({target,n,d,normal,full})=>({target,n,d,normal:keep(normal),full:keep(full)}))};
  return {scope,blocks,initial:[...initial.values()].sort((a,b)=>+a.id.slice(1)-b.id.slice(1))};
}
module.exports={windowFor};

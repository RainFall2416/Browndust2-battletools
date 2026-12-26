'use strict';
// One cache per prepared water-v1 evaluator. Equipment, summon timing, enemy,
// crit policy and starting resources are constant for the lifetime of this map.
// Preserve every position-dependent input to the archived water model and raid-search's bait
// filter. Damage targeting depends on row, ally effects on these exact masks.
// Never use this key to substitute one full replay for another.
function transition(m,round,{p,a,o,g},j){
  const n=a[8]===undefined||a[8]<0?8:9;
  let key=String.fromCharCode(g,...o,...a);
  for(let i=0;i<n;i++){
    const q=p[i];
    const bits=Math.floor(q/5) |
      (m.near(p[0],q)<<3) | (m.cross(p[2],q)<<4) | (m.diamond(p[2],q)<<5) |
      (m.diagonal(p[5],q)<<6) | (n===9&&m.diagonal(p[8],q)?128:0) |
      (m.hazard(2*j+1,q)<<8) | (round.area.includes(q)<<9) |
      (j===1&&i===4&&q===12?1024:0);
    key+=String.fromCharCode(bits);
  }
  for(let i=0;i<8;i++){
    const skill=a[i]>>2;
    if(skill!==21&&skill!==31)continue;
    let mask=0;
    for(let u=0;u<n;u++){
      const distance=Math.abs(p[u]%5-p[i]%5)+Math.abs(Math.floor(p[u]/5)-Math.floor(p[i]/5));
      if(distance<=(skill===21?3:2))mask|=1<<u;
    }
    key+=String.fromCharCode(mask);
  }
  return key;
}
function stateCache(k,p){
  // Intern transitions per round. A path from the same initial condition fixes
  // SP, HP, shields, links, cooldowns, hero, persistent effects and boss phase.
  const tables=p.rounds.map(()=>new Map());
  const scores=new Map(), prefixes=new Map();
  let serial=0;
  const stats={hits:0,blocked:0,probes:0};
  function evaluate(rows){
    if(serial>60000||scores.size>=40000){
      for(const t of tables)t.clear();
      scores.clear();prefixes.clear();serial=0;
    }
    let key='', probe=0;
    for(let j=0;j<rows.length;j++){
      const t=tables[j],r=rows[j],raw=String.fromCharCode(r.g,...r.o,...r.a,...r.p);
      let id=t.get(raw);
      if(id===undefined){
        const effect=transition(k.m,p.rounds[j],r,j);
        id=t.get(':'+effect);
        if(id===undefined)t.set(':'+effect,id=++serial);
        t.set(raw,id);
      }
      key+=String.fromCharCode(id);
      if(j===rows.length-1)break;
      const count=prefixes.get(key);
      if(count===-1){stats.blocked++;return null}
      if(count===3&&!probe)probe=j+1;
    }
    if(scores.has(key)){stats.hits++;return scores.get(key)}
    const z=k.evaluate(rows);
    // Keep only the scalar fast-screen result. The original route must still
    // pass the authoritative full simulation and recorded replay on improvement.
    scores.set(key,z&&{invalid:z.invalid,debt:z.debt,death:z.death,openingGauge:z.openingGauge,
      kill:z.kill,d13:z.d13,total:z.total});
    if(!z){
      // A bad suffix is not proof of a bad prefix. Verify a popular failing
      // prefix directly. In strict water-v1, requireSummon=0 and truncating
      // only skips the last enemy action, never adds a rejection.
      if(probe){
        stats.probes++;
        prefixes.set(key.slice(0,probe),k.evaluate(rows.slice(0,probe))===null?-1:4);
      }
      for(let n=1;n<key.length;n++){
        const prefix=key.slice(0,n),v=prefixes.get(prefix)||0;
        if(v>=0&&v<3)prefixes.set(prefix,v+1);
      }
    }
    return z;
  }
  return {evaluate,stats};
}
// Per-loadout fixed scripts only. The full ordered prefix (including every
// position and action) must match. A rejected suffix never poisons its parent.
function fixedCache(k,p,T){
  const screen=T.prepareScreen(p);
  if(!screen)return;
  // Fixed-v1 encodes bounded integer cells, actor indices and skill IDs.
  // All rounds in one evaluator have the same roster and fixed-length arrays.
  const round=([g,pos,order,acts])=>String.fromCharCode(g,...pos,...order,...acts);
  const failures=new Set(),stats={hits:0,blocked:0,probes:0};
  function evaluate(turns){
    let key='';
    for(let i=0;i<turns.length-1;i++){
      key+=round(turns[i]);
      if(failures.has(key)){stats.blocked++;return null}
    }
    const z=screen(k.restore(turns));
    if(!z)return k.evaluate(turns);
    if(z.reject && z.reject<turns.length){
      if(failures.size>=4096)failures.clear();
      failures.add(turns.slice(0,z.reject).map(round).join(''));
    }
    return z;
  }
  return {evaluate,stats};
}
module.exports={transition,stateCache,fixedCache};

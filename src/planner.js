'use strict';
// The free planner has no party, named turn, kill route or board constraints from the two raid archives.
const Solver = (() => {
  const B=typeof module!=='undefined'?require('./battle.js'):SolverBattle;
  const widths = { guild: 5, hunt: 3 };
  const areas = {
    self: '自己',
    all: '全隊',
    block: '周圍 3×3',
    diag: '斜角與自己',
    cross1: '十字一格',
    cross2: '十字兩格',
    cross: '十字三格',
    diamond2: '菱形兩格',
    diamond: '菱形三格',
    row: '同一行',
    column: '同一列',
    next: '下一位（迴圈）',
  };
  const kinds = {
    shield:'能量防衛 · 施放者攻擊 %',hpShield:'能量防衛 · 目標生命 %',
    barrier:'減傷 %',magicGuard:'魔法減傷 %',physicalGuard:'物理減傷 %',
    heal:'持續治療 · 施放者攻擊 %',hpHeal:'持續治療 · 目標生命 %',currentHeal:'持續治療 · 施放者生命 %',
    lowCombo:'5 連以下增傷 %',chainPower:'連鎖傷害 %',
    atk: '攻擊 / 魔力 %',
    physical: '物理攻擊 %',
    magic: '魔法力 %',
    light: '光屬性隊員追加屬傷 %',
    prop: '屬性傷害 %',
    rate: '致命率 %',
    crit: '致命傷害 %',
    boost: '增傷 %',
    combo: '10 連鎖起增傷 %',
    chain: '每擊追加連鎖',
    cost: '下次起 SP 減費',
    cd: '即時減冷卻',
    flag: '狀態標記',
    refund: '回合結束回 SP',
  };
  const special = {
    none: '常規',
    moon: '變身後免費重放',
    inn: '客棧暖陽爆發 2 達上限，爆發 3 增加護盾',
    heaven: '天守繼承者爆發 3 增加連鎖',
    wrap: '殘破木乃伊爆發增加消耗並減少冷卻',
    shot: '致命之眼追加段數',
    finish: '詭計戀人爆發 3 減少冷卻',
  };
  const heroes = ['無', '輝煌武技', '湖畔庇佑', '救贖之擊', '阿隆戴特的狂潮'];
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const range = (n) => Array.from({ length: n }, (_, i) => i);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const limit = (p) => (p.mode === 'guild' ? 9 : 5);
  const size = (p) => widths[p.mode] * (p.mode === 'guild' ? 5 : 4);
  const nameAt = (p, pos) => 'ABCDE'[Math.floor(pos / widths[p.mode])] + ((pos % widths[p.mode]) + 1);
  const effect = (kind = 'atk', value = 50, turns = 4, area = 'all', bonus = 0, extra = {}) => ({
    kind,
    value,
    turns,
    area,
    bonus,
    min: 0,
    cap: 1,
    aura: false,
    group: '',
    ...extra,
  });
  const skill = (name = '新技能', sp = 2, cd = 3, hits = 1, power = 150, fx = [], extra = {}) => ({
    name,
    sp,
    cd,
    hits,
    power,
    fx,
    gain: 0,
    max: 0,
    boost: 0,
    rule: 'none',
    ...extra,
  });
  const unit = (name = '自訂角色', skills = [skill()], atk = 2000, extra = {}) => ({
    name,
    skills,
    atk,
    rate: 50,
    crit: 200,
    prop: 0,
    join: 1,
    fee: 0,
    ref:B.ref,equipment:[],
    ...extra,
  });
  const action = (id = 0, b = 0) => ({ id, b, parts: 1, weak: 0 });
  const posList = (p) => (p.mode === 'guild' ? [12, 7, 11, 13, 17, 6, 16, 8, 18] : [4, 3, 5, 7, 1]);
  function round(p, prev) {
    const n = p.units.length;
    return {
      order: prev ? [...prev.order] : range(n),
      pos: prev ? [...prev.pos] : posList(p).slice(0, n),
      actions: range(n).map(() => action()),
      boss: '',
      area: [],
      clear: 0,
      delta: 0,
      note: '',
      hero: 0,
      scale: 100,
      extra: 0,
    };
  }
  function create(mode = 'guild', units = [], count = mode === 'guild' ? 8 : 6) {
    const guild = mode === 'guild';
    const p = {
      format: 'tide/1',
      name: guild ? '公會戰 · 新方案' : '魔獸追蹤者 · 新方案',
      mode,
      initial: 15,
      cap: guild ? 30 : 20,
      regen: guild ? 12 : 3,
      normal: 1,
      enemy: '訓練目標',
      hp: 10000000,
      def: 0,
      chain: 10,
      allCrit: true,
      units: copy(units),
      rounds: [],
    };
    for (let i = 0; i < count; i++) p.rounds.push(round(p));
    return p;
  }
  function appendUnit(p, u) {
    if (p.units.length >= limit(p)) throw Error('編隊已滿，請先移除成員');
    const slot = p.units.push(copy(u)) - 1;
    for (const r of p.rounds) {
      r.order.push(slot);
      r.pos.push([...posList(p), ...range(size(p))].find((c) => !r.pos.includes(c)));
      r.actions.push(action());
      if(r.lockedGear) r.lockedGear.push(B.gear(u));
    }
  }
  function removeUnit(p, k) {
    p.units.splice(k, 1);
    for (const r of p.rounds) {
      r.order = r.order.filter((i) => i !== k).map((i) => (i > k ? i - 1 : i));
      r.pos.splice(k, 1);
      r.actions.splice(k, 1);
      r.lockedGear?.splice(k,1);
    }
  }
  function removeSkill(p, k, index) {
    p.units[k].skills.splice(index, 1);
    for (const r of p.rounds) {
      const a = r.actions[k];
      if (a.id === index + 1) r.actions[k] = action();
      else if (a.id > index + 1) a.id--;
    }
  }
  function move(r, k, pos) {
    const other = r.pos.indexOf(pos);
    if (other >= 0) r.pos[other] = r.pos[k];
    r.pos[k] = pos;
  }
  function reorder(r, k, target) {
    const a = r.order.indexOf(k),
      b = r.order.indexOf(target);
    if (a >= 0 && b >= 0) r.order.splice(b, 0, ...r.order.splice(a, 1));
  }
  function active(p, r, t) {
    return r.order.filter((i) => p.units[i].join <= t);
  }
  function inside(w, from, to, shape) {
    const x = Math.abs((from % w) - (to % w)),
      y = Math.abs(Math.floor(from / w) - Math.floor(to / w));
    switch (shape) {
      case 'all':
        return true;
      case 'diag':
        return x === y && x <= 1;
      case 'block':
        return Math.max(x, y) <= 1;
      case 'cross1':
        return x + y <= 1;
      case 'cross2':
        return x * y === 0 && x + y <= 2;
      case 'diamond2':
        return x + y <= 2;
      case 'cross':
        return x * y === 0 && x + y <= 3;
      case 'diamond':
        return x + y <= 3;
      case 'row':
        return !y;
      case 'column':
        return !x;
      default:
        return from === to;
    }
  }
  function coverage(p, r, i, shape, t) {
    if (shape === 'next') {
      const seq = active(p, r, t);
      return seq.length ? [r.pos[seq[(seq.indexOf(i) + 1) % seq.length]]] : [];
    }
    return range(size(p)).filter((x) => inside(widths[p.mode], r.pos[i], x, shape));
  }
  function getSkill(p, i, a) {
    if (a.id === -1) return skill('待機', 0, 0, 0, 0);
    if (!a.id) return skill('普攻', 0, 0, 1, 100, [], { gain: p.normal });
    return p.units[i].skills[a.id - 1];
  }
  // Reconstruct only documented properties. Private annotations and unknown properties never reach an export.
  function clean(obj) {
    const ok = (cond, label) => {
      if (!cond) throw Error('方案格式錯誤 · ' + label);
    };
    const text = (x, max = 40) => {
      ok(typeof x === 'string' && x.length <= max, '名稱或備註');
      return x;
    };
    const array = (x, lo, hi, fn) => {
      ok(Array.isArray(x) && x.length >= lo && x.length <= hi, '項目數量');
      return x.map(fn);
    };
    const int = (x, lo = 0, hi = 100) => {
      ok(Number.isSafeInteger(x) && x >= lo && x <= hi, '整數超出範圍');
      return x;
    };
    const number = (x, max) => {
      ok(Number.isFinite(x) && x >= 0 && x <= max, '面板或倍率');
      return x;
    };
    const one = (x, list) => {
      ok(Object.hasOwn(list, x) && typeof x === 'string', '選項無效');
      return x;
    };
    const bool = (x) => {
      ok(typeof x === 'boolean', '開關無效');
      return x;
    };
    const named = (x) => {
      ok(text(x).trim(), '名稱為空');
      return x;
    };
    ok(obj?.format === 'tide/1', '請選擇自由排軸 JSON，舊檔請用專項複算');
    const p = {
      format: 'tide/1',
      name: named(obj.name),
      mode: one(obj.mode, widths),
      initial: int(obj.initial, 0, 999),
      cap: int(obj.cap, 1, 999),
      regen: int(obj.regen, 0, 999),
      normal: int(obj.normal),
      enemy: named(obj.enemy),
      hp: int(obj.hp, 1, 1e14),
      def: number(obj.def, 100),
      chain: number(obj.chain, 100),
      allCrit: bool(obj.allCrit),
      ...(obj.waterRaid===true&&obj.mode==='guild'?{waterRaid:true}:{}),
      ...(obj.route16===true&&obj.waterRaid&&obj.mode==='guild'?{route16:true}:{}),
    };
    ok(p.initial <= p.cap, '初始 SP 不能超過上限');
    p.units = array(obj.units, 0, limit(p), (u) => ({
      name: named(u.name),
      ...B.gear(u),
      ...(u.training?{training:{bond:text(u.training.bond),hp:number(u.training.hp,1000),atk:number(u.training.atk,1000),rate:number(u.training.rate,1000)}}:{}),
      ...(u.autoET?{autoET:bool(u.autoET)}:{}),
      ...(u.hp===undefined?{}:{hp:int(u.hp,1,1e8)}),
      ...(u.def===undefined?{}:{def:number(u.def,1000)}),
      ...(u.mr===undefined?{}:{mr:number(u.mr,1000)}),
      ...(u.atkType === undefined ? {} : { atkType: one(u.atkType, { 物: 1, 魔: 1 }) }),
      ...(u.attribute === undefined ? {} : { attribute: one(u.attribute, { 無: 1, 光: 1, 暗: 1, 風: 1, 火: 1, 水: 1 }) }),
      atk: number(u.atk, 100000),
      rate: number(u.rate, 1000),
      crit: number(u.crit, 10000),
      prop: number(u.prop, 10000),
      join: int(u.join, 1, 39),
      fee: int(u.fee),
      skills: array(u.skills, 0, 16, (s) =>
        skill(
          named(s.name),
          int(s.sp),
          int(s.cd),
          int(s.hits, 0, 50),
          number(s.power, 100000),
          array(s.fx, 0, 8, (e) =>
            effect(
              one(e.kind, kinds),
              number(e.value, 10000),
              int(e.turns, 1, 100),
              one(e.area, areas),
              number(e.bonus, 10000),
              {
                aura: bool(e.aura),
                ...(e.domain?{domain:bool(e.domain)}:{}),
                min: int(e.min, 0, 3),
                cap: int(e.cap, 1, 10),
                group: text(e.group, 20),
              }
            )
          ),
          {
            gain: int(s.gain),
            ...(s.fieldFx?{fieldFx:bool(s.fieldFx)}:{}),
            max: int(s.max, 0, 3),
            boost: number(s.boost, 10000),
            rule: one(s.rule, special),
            ...(s.skinId===undefined?{}:{skinId:named(s.skinId),level:int(s.level,0,5),potential:bool(s.potential)}),
          }
        )
      ),
    }));
    ok(
      p.units.every((u) => u.join % 2 === 1),
      '登場時間請填我方奇數回合'
    );
    const n = p.units.length;
    const distinct = (a, len, max) => {
      const cells = array(a, len ?? 0, len ?? max, (x) => int(x, 0, max - 1));
      ok(new Set(cells).size === cells.length, '重複順位或站位');
      return cells;
    };
    p.rounds = array(obj.rounds, 1, 20, (r) => ({
      ...(r.lockedGear?{lockedGear:array(r.lockedGear,n,n,(v,i)=>B.gear(p.units[i],v))}:{}),
      ...(r.completed?{completed:array(r.completed,0,9,x=>{
        const name=named(x.name);
        return {name,...B.gear({name},x)};
      })}:{}),
      ...(r.incoming===undefined?{}:{incoming:int(r.incoming,0,1e12),incomingType:one(r.incomingType??'物',{物:1,魔:1})}),
      order: distinct(r.order, n, n),
      pos: distinct(r.pos, n, size(p)),
      area: distinct(r.area, null, size(p)),
      boss: text(r.boss),
      note: text(r.note, 160),
      clear: int(r.clear, 0, 99),
      delta: int(r.delta, -999, 999),
      hero: int(r.hero, 0, p.mode === 'guild' ? heroes.length - 1 : 0),
      scale: number(r.scale, 1000),
      extra: int(r.extra, 0, 1e14),
      actions: array(r.actions, n, n, (a, i) => {
        const id = int(a.id, -1, p.units[i].skills.length),
          parts = int(a.parts, 1, 25);
        return {
          id,
          b: int(a.b, 0, id > 0 ? p.units[i].skills[id - 1].max : 0),
          parts,
          weak: int(a.weak, 0, parts),
        };
      }),
    }));
    if(obj.arena!==undefined){
      ok(!p.waterRaid&&p.mode==='guild','部位劇本與模式不相容');
      p.arena=B.arena(obj.arena,p.rounds.length);
    }
    if(obj.neutral===true&&!p.waterRaid&&!p.arena)p.neutral=true;
    return deployET(p);
  }

  // Keep automatically summoned units distinct from manually positioned pre-battle ET001.
  function deployET(p) {
    if(!B.et)return p;
    const casts=[];
    for(const [n,r] of p.rounds.entries()) for(const i of active(p,r,2*n+1)){
      const s=getSkill(p,i,r.actions[i]);
      if(s.skinId==='Diana_3') casts.push({n,i,s});
    }
    const auto=p.units.flatMap((u,i)=>u.autoET?[i]:[]);
    while(auto.length>casts.length) removeUnit(p,auto.pop());
    for(const [j,{n,i,s}] of casts.entries()){
      if(auto[j]===undefined && p.units.length>=limit(p)) break;
      const owner=B.panel(p.units[i],B.gear(p.units[i],p.rounds[n].lockedGear?.[i]??p.units[i]));
      const v=B.et.level[s.level],e=B.et.effects['1'];
      const bot=unit(p.route16?'ET001 二號機':'ET001 · '+(j+1),[skill(B.et.skillName,v.SP,v.CD,0,0,[
        effect('prop',v.VALUE1,e.meta.duration,'diag',0,{cap:e.params.max})
      ])],owner.atk,{autoET:true,prop:owner.prop,join:n*2+(p.route16?3:1),atkType:B.et.atkType,attribute:B.et.attribute,
        hp:owner.hp,def:owner.def,mr:owner.mr,crit:owner.crit,rate:owner.rate});
      if(auto[j]!==undefined){
        const k=auto[j], old=p.units[k];
        p.units[k]=bot;
        for(let m=0;m<p.rounds.length;m++){
          if(m*2+1<old.join && m*2+1>=bot.join)p.rounds[m].actions[k]=action(1);
        }
        continue;
      }
      const k=p.units.length;
      appendUnit(p,bot);
      for(const [m,r] of p.rounds.entries()){
        r.pos[k]=range(size(p)).find(cell=>!r.pos.slice(0,k).includes(cell));
        r.order.pop();
        r.order.splice(r.order.indexOf(i)+1,0,k);
        r.actions[k]=action(m*2+1>=bot.join?1:-1);
      }
    }
    return p;
  }

  function recorded(p) {
    const result=clean(p);
    for(const [j,v] of simulate(result).turns.entries()){
      const r=result.rounds[j];
      r.gearLog=v.gearLog;
      r.combatLog={t:v.t,start:v.start,spent:v.spent,end:v.end,damage:v.roundDamage,total:v.total,gauge:v.gauge,
          ...(v.arrival?{arrival:v.arrival}:{}),
          ...(v.phase?{phase:v.phase,element:v.element,entities:v.entities}:{}),
          hero:heroes[r.hero],heroDamage:v.heroDamage||0,heroDot:v.heroDot||0,blocked:!!v.blocked,problems:v.problems,boss:v.boss||r.boss,
        rows:v.rows.map(({i,s,opening,live,final,hpBefore,hpAfterHit,hp,purged,damage,dot,pressureCount,cost,b,
          hit,shieldBefore,absorbed,incoming,healed,shield,links,parts})=>({
          i,name:result.units[i].name,skill:s.name,position:nameAt(result,r.pos[i]),burst:b,cost,
          opening,live,final,hpBefore,hpAfterHit,hp,purged,pressureCount,damage,dot,
          hit,shieldBefore,absorbed,incoming,healed,shield,links,parts
        }))};
    }
    return result;
  }
  function complete(p,n) {
    const r=p.rounds[n];
    r.lockedGear=p.units.map(u=>B.gear(u));
    r.completed=p.units.map((u,i)=>({name:u.name,...copy(r.lockedGear[i])}));
  }
  function replace(p,k,u,n,id=0,b=0) {
    p.units[k]=copy(u);
    for(const [index,r] of p.rounds.entries()) {
      const prev=r.actions[k];
      r.actions[k]=index===n?{...prev,id,b}:action();
      if(r.lockedGear)r.lockedGear[k]=B.gear(u);
    }
  }

  function simulate(p) {
    if(p.route16)return (typeof module!=='undefined'?require('./sixteen.js'):SolverSixteen).simulate(p,simulateCore);
    return simulateCore(p);
  }
  // Fixed search changes actions, order and positions only. Snapshot gear once
  // per prepared loadout. Never expose these cached panels to the editor.
  function prepareScreen(p) {
    if(p.route16 || p.waterRaid || p.units.some(u=>u.autoET || u.skills.some(s=>s.skinId==='Diana_3')))return;
    const panels=p.rounds.map(r=>B.snapshot(p,r));
    return candidate=>simulateCore(candidate,undefined,panels);
  }
  function simulateCore(p,native,panels) {
    if(p.units.some(u=>u.autoET || u.skills.some(s=>s.skinId==='Diana_3')))p=deployET(copy(p));
    const ready = p.units.map((u) => u.skills.map(() => 1)),
      heroReady = heroes.map(() => 0);
    let effects = [],
      sp = p.initial,
      total = 0,
      links = 0,
      kill = 0,
      killDamage = 0,
      summoned = 0,
      errors = 0;
    const turns = [], cells=B.enemies(), health=[];
    let domain=null;
    if(p.units.some(u=>u.name==='ET001'&&u.join===1&&u.fee>0&&!u.autoET)){
      const source=p.units.findIndex(u=>u.skills.some(s=>s.skinId==='Diana_3'));
      if(source>=0){
        const skill=p.units[source].skills.findIndex(s=>s.skinId==='Diana_3')+1;
        const s=p.units[source].skills[skill-1];
        for(const [index,f] of s.fx.entries())if(f.kind==='barrier'&&f.area==='self'){
          effects.push({...f,source,skill,index,name:s.name,target:source,excluded:[],layers:1,amount:f.value,start:1,end:1+f.turns});
        }
      }
    }
    for (const [roundIndex, r] of p.rounds.entries()) {
      const replay=native?.trace[roundIndex];
      const t = 2 * roundIndex + 1,
        seq = active(p, r, t).filter(i=>health[i]!==0),
        problems = [];
      const phase=p.arena?.phases.findLast(x=>x.turn<=t);
      const parts=phase&&new Map(phase.parts.map(z=>[z.cell,z]));
      const matchup=u=>phase?.match[u.attribute];
      const start = sp,
        gauge = Math.min(1000, links + Math.min(100, (total * 100) / p.hp) * 75);
      const gearLog=panels?.[roundIndex]??B.snapshot(p,r),units=p.units.map((u,i)=>({...u,...gearLog[i].panel}));
      for(const [i,u] of units.entries())health[i]=Math.min(health[i]??u.hp,u.hp);
      const events=[];
      let spawned=units.filter(u=>u.autoET&&u.join===t+(p.route16?2:0)).length;
      B.nextPhase(cells,t);
      let guaranteed = p.waterRaid && B.raid.boss.weak.some(z => cells[z].chain >= B.raid.boss.guaranteedCritChain);
      effects = effects.filter((f) => f.end > t && (!f.aura||f.domain||health[f.source]>0));
      for (const f of effects) if(f.shields && f.aura) f.shields={};
      const eligible = (f, i) =>
        (f.kind !== 'physical' || p.units[i].atkType === '物') &&
        (f.kind !== 'magic' || p.units[i].atkType === '魔') &&
        (f.kind !== 'light' || p.units[i].attribute === '光');
      const applies = (f, i, at) =>
        eligible(f, i) &&
        f.end > at &&
        !f.excluded.includes(i) &&
        (!f.shields || (f.shields[i]??f.grant)>0) &&
        (f.aura ? inside(widths[p.mode], r.pos[f.source], r.pos[i], f.area) : f.target === i);
      const on = (i, at = t) => effects.filter((f) => applies(f, i, at));
      const sum = (i, kind, at = t) =>
        on(i, at)
          .filter((f) => f.kind === kind)
          .reduce((v, f) => v + f.amount, 0);
      const attack=(i,at=t)=>B.floor(units[i].atk*(1+(sum(i,'atk',at)+sum(i,'physical',at)+sum(i,'magic',at))/100));
      const shield=(i,at)=>on(i,at).reduce((n,f)=>n+(f.shields?(f.shields[i]??f.grant):0),0);
      function strike(i,z,at,raw,weak,type,dot=false,basic=false,forced=false,part){
        if(type==='constant')return raw;
        const u=units[i],plus=k=>sum(i,k,at);
        const rate=u.rate+plus('rate'),crit=Math.min(10000,u.crit+plus('crit')+Math.max(0,rate-100)*6);
        const chance=type==='fixed'?0:p.allCrit||guaranteed||forced?1:Math.min(1,rate/100);
        const element = p.waterRaid && B.waterElement(u.attribute);
        const match=matchup(u);
        const bonus=(u.prop+plus('prop')+plus('light'))/100;
        const prop=phase?(match?.out??1)+(match?.bonus?bonus:0):p.neutral?1:
          element&&!element.wind?1+element.prop:1+bonus;
        const key=u.atkType==='魔'?'MDEF':'DEF';
        const reduction=z.debuffs.filter(x=>x.key===key&&x.end>at).reduce((v,x)=>v+x.value,0);
        const def=['fixed','pure'].includes(type)?0:Math.max(0,(part?.def??p.def)-reduction);
        const chainBuff=z.debuffs.filter(d=>d.key==='chain'&&d.end>at).reduce((v,d)=>v+d.value,0);
        const chain=1+Math.min(100,z.chain)*(p.chain+(z.chainEnd>at?3:0)+plus('chainPower')+chainBuff)/100;
        const amp=plus('boost')+(z.chain>=10?plus('combo'):0)+(z.chain<=5?plus('lowCombo'):0)+(domain?.end>at?domain.amp:0)
          + B.vulnerability(z,at,u,dot,basic)+(p.waterRaid&&at>=4&&at<12?100:0);
        const base=chance*B.floor(B.floor(raw*(1+crit/100))*prop)+(1-chance)*B.floor(raw*prop);
        const armor=z.guardUntil>at?.1:1;
        return B.floor(B.floor(base*(1-def/100)*chain*(part?.weak??(weak?2:1))*(part?.scale??1))*r.scale/100*(1+amp/100)*armor);
      }
      function tick(at){
        let amount=0;
        for(const [tile,z] of cells.entries())for(const d of z.dots)if(d.end>at&&(!parts||parts.has(tile))){
          const raw=B.floor(attack(d.source,at)*d.layers*d.power/100);
          const value=strike(d.source,z,at,raw,d.weak,d.damageType,true,false,false,parts?.get(tile));
          amount+=value;
          const actor=rows.find(x=>x.i===d.source);
          if(actor)actor.dot+=value;
        }
        for(const i of seq) if(health[i]>0)for(const f of on(i,at)){
          const base=f.kind==='heal'?attack(f.source,at):f.kind==='currentHeal'?health[f.source]:f.kind==='hpHeal'?units[i].hp:0;
          if(!base)continue;
          let amount=B.floor(base*f.amount/100);
          if(f.kind==='heal' && units[f.source].skills[f.skill-1]?.skinId==='Helena_2'){
            // B-idol's periodic heal can crit. Use the caster's stats at this tick,
            // including crit rate above 100%, before capping at the recipient's HP.
            const caster=units[f.source], rate=caster.rate+sum(f.source,'rate',at);
            const crit=Math.min(10000,caster.crit+sum(f.source,'crit',at)+Math.max(0,rate-100)*6);
            const chance=p.allCrit?1:clamp(rate,0,100)/100;
            amount=B.floor(chance*B.floor(amount*(1+crit/100))+(1-chance)*amount);
          }
          const healed=Math.min(units[i].hp-health[i],amount);
          health[i]+=healed;
          rows.find(x=>x.i===i).healed+=healed;
        }
        return amount;
      }
      const badges = (i, at = t) => {
        const map = new Map();
        for (const f of on(i, at)) {
          if(f.aura && i===f.source && units[i].skills[f.skill-1]?.skinId==='Diana_1'){
            // The caster also shows an aura-source icon. It grants no extra stats.
            const marker=i+'/'+f.skill+'/source';
            if(!map.has(marker))map.set(marker,{label:f.name+' · 光環來源',end:f.end,start:f.start,
              source:units[i].name,skill:f.name,remaining:f.end-at,effects:[]});
          }
          const key = f.source + '/' + f.skill + '/' + (f.group ? 'g' + f.group : f.index);
          const info = f.kind === 'flag' ? f.group || kinds.flag : kinds[f.kind] + ' ' + f.amount;
          if (map.has(key)) map.get(key).label += ' · ' + info;
          else map.set(key, { label: f.name + ' · ' + info, end: f.end, start:f.start,
            source:units[f.source].name,skill:f.name,remaining:f.end-at,effects:[] });
          map.get(key).effects.push({kind:f.kind,amount:f.amount,layers:f.layers,aura:f.aura});
        }
        return [...map.values()];
      };
      let gain = 0,
        damage = 0,
        spent = 0;
      if (!seq.length) problems.push('沒有已登場的隊員');
      if (r.hero) {
        if (!summoned) {
          if (gauge < 1000) problems.push('蘭斯洛特還差 ' + Math.ceil(1000 - gauge) + ' 點充能');
          summoned = t;
        }
        if (t >= summoned + 6) problems.push('已超過蘭斯洛特的三輪行動期限');
        if (heroReady[r.hero] > t) problems.push(heroes[r.hero] + ' 在 T' + heroReady[r.hero] + ' 恢復');
        heroReady[r.hero] = t + [0, 2, 8, 8, 2][r.hero];
        if (r.hero === 2) {
          for (const cds of ready) cds.fill(t);
          gain += 25;
        }
      }
      // Reserve all costs from the round opening snapshot. Refunds cannot pay for today's actions.
      const rows = seq.map((i) => {
        const a = r.actions[i],
          u = p.units[i],
          s = getSkill(p, i, a),
          b = a.b;
        const free =
          s.rule === 'moon' && on(i).some((f) => f.source === i && f.skill === a.id && f.transform);
        const fee = u.join === t ? u.fee : 0;
        const base = free ? 0 : s.sp + (B.burstCost(s,b)?.sp ?? (b + (s.rule === 'wrap' && b ? 1 : 0)));
        const cut = Math.min(base, Math.floor(sum(i, 'cost')));
        const cost = base - cut + fee;
        spent += cost;
        return { i, a, s, b, free, fee, cut, cost, opening:panels?undefined:badges(i),issues: [], gain: free ? 0 : s.gain };
      });
      if (panels && spent > start) return {invalid:1,debt:true,reject:roundIndex+1};
      if (spent > start) problems.push('預付缺 ' + (spent - start) + ' SP，回能在行動後結算');
      // Parts use a common ordered list. A hit on N parts addresses indices 0..N-1.

      const beforeLinks = links;
      for (const row of rows) {
        const { i, a, s, b, free } = row,
          u = units[i], meta=B.info(s,b);
        Object.assign(row,{dot:0,healed:0,absorbed:0,incoming:0,hpBefore:health[i],parts:[]});
        if (!panels) row.cd = ready[i].map((v) => (v > t ? v : 0));
        if (!panels) row.before = badges(i);
        if (a.id > 0 && !free) {
          const when = ready[i][a.id - 1];
          if (when > t) {
            const msg = s.name + ' 要到 T' + (when % 2 ? when : when + 1) + ' 才能施放';
            row.issues.push(msg);
            problems.push(u.name + ' · ' + msg);
          }
          const bonus = B.burstCost(s,b)?.cd ?? (b === 3 ? (s.rule === 'wrap' ? 2 : s.rule === 'finish' ? 4 : 0) : 0);
          ready[i][a.id - 1] = t + Math.max(1, s.cd + 1 - bonus);
        }
        gain += row.gain;
        row.targets = new Set();
        row.cells = new Set();
        const fx = s.fx.map(f => s.skinId === 'Teresse_2'
          ? {...f, bonus:0, value:f.value + (f.kind === 'currentHeal' ? 0 : 25 * Math.min(2,b)), turns:b===3?6:4}
          : f);
        if (s.skinId === 'Venaka_1' && b) fx.push(effect('magic',100,4,'self'));
        if(meta.id==='Diana_3'){
          if(spawned-->0)events.push(p.route16?'召喚 ET001 二號機，下一輪開始行動':'ET001 已召喚，可調整位置和動作');
          else problems.push('ET001 沒有空位，請保留一個召喚位置');
        }
        if(s.rule==='inn' && b===3)fx.push(effect('shield',200,8,'next'));
        if(s.rule==='heaven' && b===3)fx.push(effect('chain',1,2,'self'));
        if(s.rule==='wrap'){
          row.marks=Math.min(10,cells.filter(z=>z.mark>t).length);
          if(row.marks)fx.push(effect('chainPower',row.marks*2,2,'self'));
        }
        if(meta.effects.some(e=>e.fnName==='applyDomain')){
          effects=effects.filter(f=>!f.domain);
          const buff=meta.effects.find(e=>e.meta.isDomain && e.applyTarget==='enemy');
          domain={end:t+10,amp:buff?B.read(meta,buff.params.value):0};
        }
        for(const e of meta.effects){
          const v=B.read(meta,e.params.value);
          if(s.fieldFx&&e.fnName==='applyBuffDurationExtend'&&e.target==='self'){
            // A field aura belongs to its caster, not to its recipients.
            for(const f of on(i))if(!f.aura&&f.target===i)f.end+=v;
          }
          if(e.fnName==='applySelfCostHp' && e.params.scaleFrom==='CURRENT_HP')health[i]-=B.floor(health[i]*v/100);
          if(e.fnName==='applyHeal' && e.target==='self' && e.meta.triggerTiming==='beforeHit'){
            row.healed=Math.min(u.hp-health[i],B.floor(u.hp*v/100));health[i]+=row.healed;
          }
        }
        if (s.rule === 'moon' && !free)
          fx.push(effect('flag', 0, 6, 'self', 0, { group: '變身', transform: true }));
        for (const [index, f] of fx.entries()) {
          if (f.min > b) continue;
          const cells = f.area==='next'?[r.pos[seq[(seq.indexOf(i)+1)%seq.length]]]:coverage(p, r, i, f.area, t);
          cells.forEach((c) => row.cells.add(c));
          const targets = seq.filter((j) => cells.includes(r.pos[j]) && eligible(f, j));
          targets.forEach((j) => row.targets.add(j));
          const amount = f.value + f.bonus * (s.rule === 'inn' ? Math.min(b, 2) : b);
          if (f.kind === 'cd') {
            for (const j of targets) ready[j] = ready[j].map((x) => Math.max(t, x - Math.floor(amount)));
            continue;
          }
          const aura = f.aura && f.area !== 'next';
          for (const j of aura ? [-1] : targets) {
            const isShield=f.kind==='shield'||f.kind==='hpShield';
            const grant=isShield?B.floor((f.kind==='hpShield'?(s.skinId==='Rou_2'?u.hp:(units[j]||u).hp):attack(i))*amount/100):0;
            const match = (e) =>
              e.source === i && e.skill === a.id && e.index === index && e.target === j;
            const old = effects.find(match);
            const layers = Math.min(f.cap, 1 + (old?.layers || 0));
            effects = effects.filter((e) => !match(e));
            effects.push({
              ...f,
              ...(isShield?{shields:{},grant}:{}),
              source: i,
              skill: a.id,
              name: s.name,
              index,
              target: j,
              excluded: [],
              aura,
              layers,
              amount: amount * layers,
              start:t,
              end: t + f.turns,
            });
          }
        }
        const hits=meta.values.HIT1 ?? s.hits+((s.rule==='shot'&&b>=2)||((s.rule==='wrap'||s.skinId==='Celia_2')&&b)?2:0);
        const mult=s.power+s.boost*b+(s.rule==='shot'&&b===3?30:0)+(s.rule==='wrap'&&b>=2?10:0);
        const added=1+Math.floor(sum(i,'chain'));
        const direct=meta.effects.find(e=>e.meta.triggerTiming==='onHit' && e.meta.damageType);
        const type=direct?.meta.damageType;
        row.damage=0;
        row.links=0;
        const targets=phase?B.targets(p.arena,phase,r.pos[i],u,s,a).map(part=>({z:part.cell,weak:part.weak>1,part})):
          (p.waterRaid&&B.waterTargets(u,r.pos[i],s,a))||range(a.parts).map(z=>({z,weak:z<a.weak}));
        if(s.fieldFx&&targets.length)for(const e of meta.effects){
          if(e.fnName!=='applyActionSp_increase'||e.applyTarget!=='ally'||e.params.type!=='plus')continue;
          const n=B.read(meta,e.params.base_value)+targets.length*B.read(meta,e.params.per_value);
          gain+=n;row.gain+=n;
        }
        // All tiles of a multi-target hit resolve together. Only subsequent hits get the guarantee.
        const forcedAt = p.waterRaid && !guaranteed ? B.critFrom(targets, z=>cells[z].chain, added) : Infinity;
        row.fromChain=cells[targets[0]?.z??0].chain;
        const buffs=badges(i).length;
        for(let part=0;part<targets.length && hits>0;part++){
          const {z:tile,weak}=targets[part],z=cells[tile];
          const apply=phase=>B.status(meta,phase,z,t,i,a,hits,weak,part);
          apply('beforeHit');
          const before=z.chain, startDamage=row.damage;
          const bleed=z.dots.filter(x=>x.type==='bleed').reduce((n,d)=>n+d.layers,0);
          for(let h=0;h<hits;h++){
            const power=B.power(meta,z,part,mult,buffs,row.cost,targets.length,added);
            let raw=B.floor(attack(i)*power/100);
            if(type==='hpShield')raw=B.floor((u.hp*power+shield(i,t)*B.read(meta,direct.params.shieldValue))/100);
            if(type==='constant')raw=power;
            if(type==='hp' && direct.params.scaleSource==='target')raw=B.floor(p.hp*power/100);
            row.damage+=strike(i,z,t,raw,weak,type,false,a.id===0,h>=forcedAt,targets[part].part);
            row.links+=added;
            z.chain+=added;
            if(!h)apply('afterFirstHit');
          }
          apply('turnEndBeforeNextTurn');
          apply('afterAction');
          if (!panels) row.parts.push({tile,weak,before,after:z.chain,bleed,damage:row.damage-startDamage,
            ...(phase?{multiplier:targets[part].part.weak,scale:targets[part].part.scale}:{})});
        }
        if (hits >= forcedAt) guaranteed = true;
        if (!panels) {
          row.live = badges(i);
          row.auras = [];
          for (const f of effects) {
            if (!f.aura || f.source !== i) continue;
            const targets = seq.filter(j => applies(f,j,t));
            if (row.auras.some(a => a.skill === f.skill && a.area === f.area &&
              a.end === f.end && a.targets.join() === targets.join())) continue;
            row.auras.push({
              skill: f.skill, name: f.name, area: f.area, end: f.end, targets,
              cells: coverage(p,r,i,f.area,t),
            });
          }
        }
        damage += row.damage;
        links += row.links;
        if (!kill && total + damage >= p.hp) {
          kill = t;
          killDamage = total + damage;
        }
      }
      const firstTick=tick(t);
      if(!kill && total+damage+firstTick>=p.hp){kill=t;killDamage=total+damage+firstTick}
      B.nextPhase(cells,t+1);
      if(p.waterRaid&&t===7)for(const z of cells)if(z.dots.length)z.guardUntil=28;
      for(const f of effects)if(f.aura&&f.shields)f.shields={};
      let regenFx = 0;
      const purged = [];
      for (const row of rows) {
        const { i, a } = row;
        const when = a.id > 0 ? ready[i][a.id - 1] : 0;
        row.next = when ? (when % 2 ? when : when + 1) : 0;
        row.final = badges(i, t + 1);
        row.hit = r.area.includes(r.pos[i]);
        row.purged = replay?.dispel ? !!(replay.dispel.mask & (1<<i)) : !!(row.hit && r.clear && row.final.length >= r.clear);
        const clearFirst=p.waterRaid&&t===3&&row.purged;
        row.shieldBefore=shield(i,t+1);
        if(row.hit && r.incoming){
          const magic=r.incomingType==='魔';
          const guard=clearFirst?1:on(i,t+1).filter(f=>['barrier',magic?'magicGuard':'physicalGuard'].includes(f.kind))
            .reduce((v,f)=>v*(1-clamp(f.amount,0,100)/100),1);
          const element=p.waterRaid?B.waterElement(units[i].attribute).incoming:(matchup(units[i])?.in??1);
          let incoming=B.floor(r.incoming*(1-Math.min(90,magic?units[i].mr:units[i].def)/100)*guard*element);
          for(const f of on(i,t+1))if(f.shields&&!clearFirst){
            const left=f.shields[i]??f.grant, used=Math.min(left,incoming);
            f.shields[i]=left-used;
            row.absorbed+=used;
            incoming-=used;
          }
          // Raid log records direct HP loss before dispel and end-of-turn recovery.
          const life=replay?.life?.find(x=>x.actor===i);
          row.incoming=Math.min(health[i],life?.hit??incoming);
          health[i]-=row.incoming;
          if(!health[i])events.push(units[i].name+' 倒下');
        }
        row.hpAfterHit=health[i];
        if (row.purged) purged.push(i);
        regenFx += Math.floor(sum(i, 'refund'));
      }
      // ET002 arrives immediately, although its first selectable action is next turn.
      let arrival;
      if(p.route16 && replay?.executed==='C1'){
        for(const [i,u] of units.entries())if(u.autoET && u.join===t+2){
          const element=B.waterElement(u.attribute).incoming;
          const loss=B.floor(r.incoming*(1-Math.min(90,u.def)/100)*element);
          arrival={i,hpBefore:health[i],damage:loss,hp:Math.max(0,health[i]-loss)};
          health[i]=arrival.hp;
          events.push(u.name+' 召喚後受到 '+loss+' 傷害，剩餘生命 '+health[i]);
        }
      }
      if (purged.length) {
        effects = effects.filter(
          (f) => f.domain || (f.transform && p.units[f.source].skills[f.skill-1]?.skinId) || (!purged.includes(f.target) && !(f.aura && purged.includes(f.source)))
        );
        for (const f of effects) if (f.aura && !f.domain && !p.waterRaid) f.excluded.push(...purged);
      }
      const secondTick=tick(t+1),dot=firstTick+secondTick;
      for(const row of rows){
        row.hp=health[row.i];row.maxHp=units[row.i].hp;row.shield=shield(row.i,t+1);
      }
      gain += regenFx;
      const end = clamp(start - spent + gain, 0, p.cap);
      sp = clamp(end + p.regen + r.delta, 0, p.cap);
      total += damage + dot + r.extra;
      if (!Number.isSafeInteger(total)) problems.push('數值超出可靠精度，請降低面板或倍率');
      if (!kill && total >= p.hp) {
        kill = t;
        killDamage = total;
      }
      errors += problems.length;
      if (panels) {
        const death=rows.some(row=>!row.hp || row.hpAfterHit===0);
        if (errors || death) return {invalid:errors,death,reject:roundIndex+1};
        if (kill || roundIndex===p.rounds.length-1) {
          const score=total-secondTick;
          // Ambiguous enemy tick ordering needs the unabridged verifier.
          if (kill && score<p.hp) return null;
          return {kill,total:score,d13:score,invalid:0,death:false,debt:false};
        }
        continue;
      }
      turns.push({
        t,
        ...(phase?{element:phase.element,phase:phase.turn,entities:[]}:{}),
        rows,
        start,
        spent,
        gain,
        end,
        next: sp,
        damage, dot,firstTick,secondTick,roundDamage:damage+dot+r.extra,events,gearLog,
        ...(arrival?{arrival}:{}),
        extra: r.extra,
        total,
        gauge,
        heroStatus:summoned?(t>=summoned+6?'召喚已結束':'已召喚，行動至 T'+(summoned+4)):
          gauge>=1000?'可召喚':'尚差 '+Math.ceil(1000-gauge)+' 點',
        links: links - beforeLinks,
        problems,
        purged,
        invalid: errors > 0,
      });
    }
    return { turns, total, kill, killDamage, errors, links };
  }
  function suggest(p, n) {
    const r = p.rounds[n],
      seq = active(p, r, n * 2 + 1),
      copyPlan = copy(p),
      variants = [];
    const check = (order) => {
      copyPlan.rounds[n].order = order;
      const x = simulate(copyPlan);
      variants.push({
        order,
        errors: x.errors,
        kill: x.kill,
        total: x.total,
        score: x.killDamage || x.total,
        turn: x.turns[n].roundDamage,
      });
    };
    check([...r.order]);
    for (let a = 0; a < seq.length; a++)
      for (let b = a + 1; b < seq.length; b++) {
        const v = [...r.order],
          i = v.indexOf(seq[a]),
          j = v.indexOf(seq[b]);
        [v[i], v[j]] = [v[j], v[i]];
        check(v);
      }
    return variants.sort(
      (a, b) => a.errors - b.errors || (a.kill || 100) - (b.kill || 100) || b.score - a.score
    );
  }
  function draft(input, start = 0, budget = 480) {
    const plan = copy(input),
      changes = [];
    let result = simulate(plan),
      attempts = 0;
    if (result.errors) throw Error('請先修復標記的衝突，再試填普攻位');
    for (let n = start; n < plan.rounds.length; n++) {
      const r = plan.rounds[n];
      if (result.kill && result.kill < 2 * n + 1) break;
      for (const i of active(plan, r, 2 * n + 1)) {
        if (r.actions[i].id !== 0) continue;
        const prev = r.actions[i],
          u = plan.units[i];
        for (let id = 1; id <= u.skills.length; id++) {
          if (attempts >= budget) return { plan, changes, result, attempts, limited: true };
          r.actions[i] = { ...prev, id };
          attempts++;
          const trial = simulate(plan);
          if (!trial.errors) {
            changes.push({ n, i, id });
            result = trial;
            break;
          }
          r.actions[i] = prev;
        }
      }
    }
    return { plan, changes, result, attempts, limited: false };
  }
  return {
    battle:B,recorded,replace,complete,
    widths,
    kinds,
    areas,
    heroes,
    special,
    copy,
    range,
    clamp,
    limit,
    size,
    nameAt,
    unit,
    skill,
    effect,
    action,
    round,
    create,
    appendUnit,
    removeUnit,
    removeSkill,
    move,
    reorder,
    active,
    coverage,
    getSkill,
    clean,
    simulate,
    prepareScreen,
    suggest,
    draft,
  };
})();
if (typeof module !== 'undefined') module.exports = Solver;

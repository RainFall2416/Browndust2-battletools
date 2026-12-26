'use strict';
const SolverBattle = ((data) => {
  const ref = 22;
  const parts = ['Weapon', 'Armor', 'Helmet', 'Jewelry', 'Gloves'];
  const items = new Map(data?.gear.items.map((w) => [w.weaponId, w]));
  // An equipped exception, deliberately excluded from the selectable UR catalogue.
  if (data?.gear.worn) for (const item of data.gear.worn) items.set(item.weaponId, item);
  if (data && !data.gear.worn)
    items.set('worn-ring', {
      weaponId: 'worn-ring',
      name: '高級憤怒之環',
      part: 'Gloves',
      slot: '手套',
      wornOnly: true,
      characterId: 'Refithea',
      character: '芮彼泰雅',
      extra: [],
      main1: [{ key: 'MATK%', value: 15, unit: '%' }],
      main2: [{ key: 'CR', value: 5, unit: '%' }],
      sub: [
        { key: 'HP', value: 57, unit: '' },
        { key: 'CDMG', value: 10.8, unit: '%' },
      ],
      refine: [
        { key: 'MATK%', value: 1 },
        { key: 'CR', value: 0.336 },
      ],
    });
  // Equipped exceptions stay outside the 193-item library. The SR glove's physical
  // main stats are inactive for Granadair. Its defensive substats still apply.
  if (data && !data.gear.worn) {
    const worn = { character: '葛拉娜德', characterId: 'Granadair', wornOnly: true, extra: [] };
    items.set('worn-eye', {
      ...worn,
      weaponId: 'worn-eye',
      name: '頂級魅惑之眼',
      part: 'Jewelry',
      slot: '飾品',
      main1: [{ key: 'CDMG', value: 40, unit: '%' }],
      main2: [{ key: 'HP%', value: 24, unit: '%' }],
      sub: [
        { key: 'MATK', value: 10, unit: '' },
        { key: 'CDMG', value: 14.4, unit: '%' },
        { key: 'MDEF', value: 3.45, unit: '%' },
      ],
      refine: [
        { key: 'CDMG', value: 2.68 },
        { key: 'HP%', value: 1.6 },
      ],
    });
    items.set('worn-talos', {
      ...worn,
      weaponId: 'worn-talos',
      name: '塔洛斯・穆斯',
      part: 'Gloves',
      slot: '手套',
      main1: [{ key: 'ATK%', value: 14, unit: '%' }],
      main2: [{ key: 'ATK', value: 21, unit: '' }],
      sub: [
        { key: 'MDEF', value: 2.01, unit: '%' },
        { key: 'HP%', value: 5.04, unit: '%' },
        { key: 'DEF', value: 2.01, unit: '%' },
      ],
      refine: [
        { key: 'ATK%', value: 0 },
        { key: 'ATK', value: 0 },
      ],
    });
  }
  const characters = new Map(data?.roster.characters.map((ch) => [ch.character, ch]));
  const skins = new Map();
  for (const ch of characters.values()) for (const c of ch.costumes) skins.set(c.costumeId, c);
  const floor = (n) => Math.floor(n + 1e-7);
  function gear(u, input = u) {
    const score = input.ref ?? ref,
      list = input.equipment ?? [],
      slots = new Set();
    const invalid = () => {
      throw Error('裝備或煉製分數無效 · ' + u.name);
    };
    if (!Number.isInteger(score) || score < 0 || score > 24 || !Array.isArray(list) || list.length > 5)
      invalid();
    return {
      ref: score,
      equipment: list.map((piece) => {
        const w = items.get(piece.id);
        if (!w || slots.has(w.part) || (w.characterId && w.character !== u.name)) invalid();
        slots.add(w.part);
        const { main1, main2, subs = [] } = piece;
        if (
          !w.main1.some((x) => x.key === main1) ||
          !w.main2.some((x) => x.key === main2) ||
          !Array.isArray(subs) ||
          subs.length > 3 ||
          subs.some((key) => !w.sub.some((x) => x.key === key))
        )
          invalid();
        const override = piece.override;
        if (override !== undefined && (!Number.isInteger(override) || override < 0 || override > 24))
          invalid();
        return {
          id: w.weaponId,
          main1,
          main2,
          subs: [...subs],
          ref: w.fixedRef ?? override ?? score,
          ...(w.fixedRef || override === undefined ? {} : { override }),
        };
      }),
    };
  }
  function panel(u, loadout = gear(u)) {
    const base = characters.get(u.name)?.maxlevel;
    const raw = {
      ...u,
      hp: u.hp ?? base?.hp ?? 1000,
      def: u.def ?? base?.def ?? 0,
      mr: u.mr ?? base?.mr ?? 0,
    };
    if (!loadout.equipment.length && !u.training) return raw;
    const stats = {};
    const add = (key, v) => (stats[key] = (stats[key] || 0) + v);
    if (u.training) {
      const ch = characters.get(u.name);
      if (!ch) throw Error('找不到角色能力資料');
      const linked = ch.costumes.find((c) => c.costumeId === u.training.bond);
      for (const x of [
        ...ch.engraving,
        ...ch.awakening,
        ...ch.costumes.flatMap((c) => c.permanentStats),
        ...(linked?.bondingStat || []),
      ])
        add(x.key, parseFloat(x.value));
      add('ATK%', u.training.atk);
      add('MATK%', u.training.atk);
      add('HP%', u.training.hp);
      add('CR', u.training.rate);
    }
    for (const piece of loadout.equipment) {
      const w = items.get(piece.id);
      for (const slot of ['main1', 'main2']) {
        const key = piece[slot],
          x = w[slot].find((v) => v.key === key);
        const v =
          w.refine.find((v) => v.key === key).value * (6 + (w.fixedRef ?? piece.override ?? loadout.ref));
        add(key, x.value + (x.unit === '%' ? floor(v * 100) / 100 : floor(v)));
      }
      for (const x of w.extra) add(x.key, x.value);
      for (const k of piece.subs) add(k, w.sub.find((x) => x.key === k).value);
    }
    const scaled = (n, k) => floor((n + (stats[k] || 0)) * (1 + (stats[k + '%'] || 0) / 100));
    const pct = (base, key) => Math.round((base + (stats[key] || 0)) * 100) / 100;
    return {
      ...raw,
      atk: scaled(u.atk, u.atkType === '魔' ? 'MATK' : 'ATK'),
      hp: scaled(raw.hp, 'HP'),
      rate: pct(u.rate, 'CR'),
      crit: pct(u.crit, 'CDMG'),
      prop: pct(u.prop, 'ADMG'),
      def: pct(raw.def, 'DEF'),
      mr: pct(raw.mr, 'MDEF'),
    };
  }
  // Fixed beast pieces do not count as optional upgrades in any slot.
  const tierNames = {
    standard: '基準 23', weapon: '武器 24', gloves: '手部 24', both: '武器手部 24',
    past23: '舊配裝 23', past24: '舊配裝 24',
    crossWG: '涅肯武器、達非手部', crossGW: '涅肯手部、達非武器', partial: '個別調整'
  };
  function raidTier(p) {
    if (p.units[0].ref === 24) return 'past24';
    const raised = new Set();
    for (const [i,u] of p.units.entries()) {
      if (i===5 || i===8) continue;
      if (u.equipment.length !== 5) return 'past23';
      for (const e of u.equipment) {
        const w=items.get(e.id);
        if (w.part==='Jewelry' && (i===6 || i===7)) {
          if (w.name!=='毒蛇之手' || e.ref!==24) return 'past23';
        } else if (w.fixedRef) {
          if (w.fixedRef!==24 || e.ref!==24 || !['芮彼泰雅','海倫娜','黛安娜','葛拉娜德','厄爾比斯'].includes(u.name)) return 'past23';
        } else if (e.ref!==23) {
          if (e.ref!==24 || !['Weapon','Gloves'].includes(w.part)) return 'past23';
          raised.add(w.part);
        }
      }
    }
    return raised.size===2 ? 'both' : raised.has('Weapon') ? 'weapon' : raised.has('Gloves') ? 'gloves' : 'standard';
  }
  function carryTier(p) {
    const key=[6,7].map(i=>['Weapon','Gloves'].map(part=>
      p.units[i].equipment.find(e=>items.get(e.id).part===part)?.ref===24?'1':'0').join('')).join('');
    return ({'0000':'standard','1010':'weapon','0101':'gloves','1111':'both','1001':'crossWG','0110':'crossGW'})[key]||'partial';
  }
  function snapshot(p, r) {
    const logs = p.units.map((u, i) => {
      const loadout = gear(u, r.lockedGear?.[i] ?? u);
      const { atk, hp, rate, crit, prop, def, mr } = panel(u, loadout);
      return { name: u.name, ...loadout, panel: { atk, hp, rate, crit, prop, def, mr } };
    });
    const owner = p.units.findIndex((u) => u.skills.some((s) => s.skinId === 'Diana_3'));
    if (owner >= 0)
      for (const [i, u] of p.units.entries()) {
        if (u.name === 'ET001' && u.fee > 0 && u.join === 1 && !u.autoET)
          logs[i].panel = { ...logs[owner].panel };
      }
    return logs;
  }
  // Skill identity survives label edits. Read values only from the embedded catalogue.
  function info(s, b = 0) {
    const c = skins.get(s.skinId);
    if (!c) return { effects: [], values: {}, id: '' };
    const values = { ...c.rows.find((x) => x.level === s.level && x.potential === s.potential) };
    for (const fire of c.burst.slice(0, b)) for (const x of fire.switches || []) values[x.target] += x.value;
    const delta = burstCost(s,b);
    if (delta && values.SP !== undefined) {
      values.SP += delta.sp;
      values.CD = Math.max(0, values.CD - delta.cd);
    }
    const effects = Object.values(c.effects).filter(({ meta: m }) =>
      m.plusSource === 'burst'
        ? b >= m.plusLevel
        : s.potential || (m.plusSource !== 'skillPotential' && m.conditionType !== 'plusIsOpend')
    );
    return { effects, values, id: c.costumeId };
  }
  const read = (meta, key) => (typeof key === 'number' ? key : meta.values[key]);
  // Coordinates on the enemy board are independent of the incoming attack
  // area. Each phase explicitly names its active cells. Cell identities persist.
  const elements=['火','水','風','光','暗'];
  function arena(input,horizon){
    const ok=(b,label)=>{if(!b)throw Error('首領部位設定無效 · '+label)};
    const num=(v,max=100)=>Number.isFinite(v)&&v>=0&&v<=max;
    const cell=n=>Number.isInteger(n)&&n>=0&&n<25;
    const fields=(o,keys)=>ok(o&&typeof o==='object'&&!Array.isArray(o)&&
      Object.keys(o).every(k=>keys.includes(k)),'未知欄位');
    fields(input,['phases','moves','entities']);
    ok(input.entities===undefined||Array.isArray(input.entities)&&!input.entities.length,'動態召喚尚未啟用');
    ok(Array.isArray(input.phases)&&input.phases.length>0&&input.phases.length<=horizon,'階段');
    let last=0;
    const phases=input.phases.map(q=>{
      fields(q,['turn','element','match','parts']);
      ok(Number.isInteger(q.turn)&&q.turn%2===1&&q.turn>last&&q.turn<=horizon*2-1&&(last||q.turn===1),'轉相回合');
      last=q.turn;
      ok(elements.includes(q.element)||q.element==='無','屬性未確認');
      const match={};
      if(q.element!=='無'){
        fields(q.match,elements);
        for(const k of elements){
          const v=q.match[k];
          fields(v,['out','in','bonus']);
          ok(num(v.out)&&num(v.in)&&typeof v.bonus==='boolean','相剋倍率 '+k);
          match[k]={out:v.out,in:v.in,bonus:v.bonus};
        }
      }else ok(q.match===undefined||q.match&&typeof q.match==='object'&&!Array.isArray(q.match)&&!Object.keys(q.match).length,'無屬性不可指定相剋');
      const seen=new Set();
      ok(Array.isArray(q.parts)&&q.parts.length>0&&q.parts.length<=25,'有效格');
      const parts=q.parts.map(a=>{
        fields(a,['cell','weak','scale','def']);
        ok(cell(a.cell)&&!seen.has(a.cell)&&num(a.weak??1)&&(a.weak??1)>=1&&num(a.scale??1)&&
          (a.def===undefined||num(a.def)),'部位或倍率');
        seen.add(a.cell);
        return {cell:a.cell,weak:a.weak??1,scale:a.scale??1,...(a.def===undefined?{}:{def:a.def})};
      }).sort((a,b)=>a.cell-b.cell);
      return {turn:last,element:q.element,match,parts};
    });
    const moves={};
    ok(input.moves===undefined||input.moves&&typeof input.moves==='object'&&!Array.isArray(input.moves),'技能形狀');
    for(const [key,v] of Object.entries(input.moves??{})){
      ok(key.length<=80&&key.length>0&&!(key in Object.prototype),'技能代號');
      fields(v,['target','offsets','cell']);
      ok(['front','skip','back','fixed','all'].includes(v.target)&&(v.target!=='fixed'||cell(v.cell)),'鎖定');
      const offsets=v.offsets??[[0,0]];
      ok(Array.isArray(offsets)&&offsets.length&&offsets.length<=25&&
        offsets.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(x=>Number.isInteger(x)&&Math.abs(x)<=4))&&
        new Set(offsets.map(a=>a.join())).size===offsets.length,'範圍');
      moves[key]={target:v.target,offsets:offsets.map(a=>a.slice()),...(v.target==='fixed'?{cell:v.cell}:{})};
    }
    return {phases,moves,entities:[]};
  }
  function targets(field,phase,pos,u,s,a){
    const id=a.id>0?s.skinId:'normal';
    const move=field.moves[id+':'+(a.b||0)]??field.moves[a.id>0?id:'normal:'+u.name]??field.moves[id];
    if(a.id<0)return [];
    if(!move&&a.id>0){
      if(!s.hits||!s.power&&['自己','我方'].includes(skins.get(id)?.target))return [];
      throw Error('未確認技能範圍 '+id);
    }
    const {target='front',offsets=[[0,0]],cell}=move??{};
    if(target==='all')return phase.parts;
    const y=Math.floor(pos/5),row=phase.parts.filter(z=>Math.floor(z.cell/5)===y);
    const anchor=target==='fixed'?cell:row.at(target==='skip'?1:target==='back'?-1:0)?.cell;
    if(anchor===undefined)return [];
    const result=[];
    for(const [dx,dy] of offsets){
      const x=anchor%5+dx,r=Math.floor(anchor/5)+dy;
      if(x<0||x>=5||r<0||r>=5)continue;
      const part=phase.parts.find(p=>p.cell===r*5+x);
      if(part)result.push(part);
    }
    return result;
  }
  function enemies() {
    return Array.from({ length: 25 }, () => ({
      chain: 0,
      limit: 0,
      until: 0,
      mark: 0,
      chainEnd: 0,
      dots: [],
      debuffs: [],
    }));
  }
  function nextPhase(cells, t) {
    for (const z of cells) {
      z.chain = z.until > t ? Math.min(z.limit, z.chain) : 0;
      z.dots = z.dots.filter((d) => d.end > t);
      z.debuffs = z.debuffs.filter((d) => d.end > t);
    }
  }
  function stack(z, d) {
    const same = (x) => x.source === d.source && x.skill === d.skill && x.type === d.type;
    const old = z.dots.find(same);
    d.layers = Math.min(d.cap, d.layers + (old?.layers || 0));
    z.dots = z.dots.filter((x) => !same(x)).concat(d);
  }
  function status(meta, phase, z, t, i, a, hits, weak, part) {
    for (const { meta: m, params: v, fnName: f } of meta.effects) {
      if (m.triggerTiming !== phase) continue;
      const duration = read(meta, m.duration),
        end = duration === -1 ? Infinity : t + duration;
      if (v.scope === 'mainTarget' && part !== 0) continue;
      if (m.hasCondition && m.conditionType !== 'plusIsOpend' && m.conditionType !== 'debuffCountThreshold')
        continue;
      if (m.conditionType === 'debuffCountThreshold' && z.debuffs.length + z.dots.length < v.threshold)
        continue;
      function set(key, value) {
        z.debuffs = z.debuffs.filter((x) => x.source !== i || x.skill !== a.id || x.key !== key);
        z.debuffs.push({ source: i, skill: a.id, key, value, end });
      }
      if (v.stateKey === 'ChainRetention') {
        z.until = end;
        z.limit = read(meta, v.value);
      }
      if (v.stateKey === 'IgnoreEvasionMark') z.mark = end;
      if (v.buffKey === 'ChainDMG' && meta.id === 'Nekyndalia_1') z.chainEnd = end;
      if (f === 'applyStatDebuff') set(v.statKey, read(meta, v.value));
      if (f === 'applyConcentratedFire') set('focus', 1);
      if (f === 'applyDebuff') set(v.debuffKey, 1);
      if (f === 'applyDebuffDurationExtend') {
        for (const d of [...z.dots, ...z.debuffs])
          if (v.ownerScope !== 'caster' || i === d.source) d.end += read(meta, v.value);
      }
      if (eTarget(f, m, v) && meta.id !== 'Nekyndalia_1') {
        if (v.buffKey === 'ChainDMG') set('chain', read(meta, v.value));
        else if (f === 'applyBuff_boolean') {
          const condition = v.name === 'isMainTarget' ? part === 0 : z.chain >= 6;
          set(
            v.vulnerabilityType || (condition ? v.trueVulnerabilityType : v.falseVulnerabilityType),
            read(meta, condition ? v.true_value : v.false_value)
          );
        } else set(v.vulnerabilityType, read(meta, v.value));
      }
      if (f === 'applyRemoveStatus' && v.dotTypes)
        z.dots = z.dots.filter((d) => !v.dotTypes.includes(d.type));
      if (m.statusKind === 'dot' && (!m.hasCondition || m.conditionType === 'plusIsOpend')) {
        stack(z, {
          source: i,
          skill: a.id,
          type: m.dotType,
          weak,
          end,
          power: read(meta, v.value),
          layers: f === 'applyDmg_stack' ? hits : 1,
          cap: v.max || 1,
          damageType: m.damageType,
          fiend: v.fiendAtkType,
        });
      }
    }
  }
  function eTarget(f, m, v) {
    return (
      ['applyBuff', 'applyBuff_boolean', 'applyBuff_attack'].includes(f) &&
      !m.isDomain &&
      (v.vulnerabilityType || v.falseVulnerabilityType || v.buffKey === 'ChainDMG')
    );
  }
  function vulnerability(z, at, unit, dot, basic) {
    const keys = [
      'all',
      unit.atkType === '魔' ? 'magic' : 'physical',
      { 風: 'wind', 光: 'light', 暗: 'dark', 火: 'fire', 水: 'water' }[unit.attribute],
    ];
    if (dot) keys.push('dot');
    if (basic) keys.push('basicAttack');
    if (unit.name.startsWith('ET001')) keys.push('summon');
    return z.debuffs.filter((x) => x.end > at && keys.includes(x.key)).reduce((n, x) => n + x.value, 0);
  }
  function power(meta, z, part, base, buffs, cost, parts, step) {
    const e = meta.effects.find((x) => x.meta.triggerTiming === 'onHit' && x.fnName.startsWith('applyDmg'));
    if (!e) return base;
    const p = e.params,
      v = (k) => read(meta, p[k]),
      chain = z.chain + (p.effectPosition === 'after' ? step : 0);
    const debuffs = z.debuffs.length + z.dots.length;
    switch (e.fnName) {
      case 'applyDmg_stack': {
        if (p.name !== 'perStatusTotal' || e.meta.effectInputDotType !== 'bleed') break;
        const n = z.dots.filter((x) => x.type === 'bleed').reduce((a, x) => a + x.layers, 0);
        return n ? n * v('stack_value') : base;
      }
      case 'applyDmg_main_sub':
        return part ? v('sub_value') : base;
      case 'applyDmg_main_sub_reduce':
        return Math.max(0, (part ? v('sub_value') : base) - (parts - 1) * v('per_value'));
      case 'applyDmg_chainUnder':
        return chain <= p.chainThreshold ? v('main_value') : v('sub_value');
      case 'applyDmg_chainOver':
        return chain >= p.chainThreshold ? v('main_value') : v('sub_value');
      case 'applyDmg_chainMulti':
        return chain % p.chainThreshold === 0 ? v('main_value') : v('sub_value');
      case 'applyDmg_boolean':
        if (p.name === 'isUnderDot') return z.dots.length ? v('true_value') : base;
        if (p.name === 'isUnderTarget')
          return z.debuffs.some((x) => x.key === 'focus') ? v('true_value') : base;
        if (p.name === 'isVulnerability')
          return z.debuffs.some((x) => ['all', 'magic', 'physical', 'dark', 'wind', 'light'].includes(x.key))
            ? v('true_value')
            : base;
        if (p.name === 'debuffCountThreshold') return debuffs >= p.threshold ? v('true_value') : base;
        break;
      case 'applyDmg_increase': {
        const n = { perTarget: parts, perBuff: buffs, perDebuff: debuffs, perCostSp: cost }[p.name];
        if (n !== undefined) return base + n * v('per_value');
      }
    }
    return base;
  }
  const et = data?.roster.summons.find((s) => s.summonId === 'MagicAmplifierET001');
  // Build immutable-by-convention lookup tables once, never in the search loop.
  const verified = data?.roster.raid15;
  const costs = new Map();
  for (const [id, c] of skins) {
    let sp = 0, cd = 0;
    costs.set(id, [{ sp, cd }, ...c.burst.map((part, i) => {
      sp += part.spCost;
      cd += verified?.cooldownReduction[id]?.[i] ?? 0;
      return { sp, cd };
    })]);
  }
  function burstCost(s, b) {
    return costs.get(s.skinId)?.[b];
  }
  function critFrom(targets, links, step) {
    let first = Infinity;
    for (const z of targets) {
      if (z.weak) first = Math.min(first, Math.ceil((verified.boss.guaranteedCritChain - links(z.z)) / step));
    }
    return Math.max(0, first);
  }
  const raid = verified && { ...verified, skills: verified.skillIds.map((skinId) => {
    if (!skinId) return null;
    if (skinId === et.summonId) return [et.level[verified.level]];
    const skin = skins.get(skinId);
    const s = { skinId, level: verified.level, potential: verified.potential };
    return Array.from({ length: skin.burst.length + 1 }, (_, b) => info(s, b).values);
  }) };
  const body = raid?.boss.body;
  const waterPatterns = new Map();
  function waterTargets(u, pos, s, a) {
    const y = Math.floor(pos / 5);
    if (!a.id) {
      const row = body.filter(z => Math.floor(z / 5) === y);
      const z = row[['黛安娜', '達非', '葛拉娜德', '萊維亞', '女神官', '奧爾施塔因', '西利亞', '厄爾比斯'].includes(u.name) ? 1 : 0];
      return [{ z, weak: raid.boss.weak.includes(z) }];
    }
    const skin = skins.get(s.skinId);
    if (!skin || !['最前方','跳過'].includes(skin.target)) return null;
    const code = skin.rows.find(x => x.level === s.level && x.potential === s.potential)?.range.split('_')[1];
    const shape = raid.ranges[code];
    if (!shape) return null;
    const key = [code, skin.target, y].join('/');
    if (!waterPatterns.has(key)) {
      const row = body.filter(z => Math.floor(z / 5) === y);
      const front = row[skin.target === '跳過' ? 1 : 0] % 5;
      waterPatterns.set(key, body.filter(z =>
        shape.rows[z % 5 - front + shape.anchor]?.includes(Math.floor(z / 5) - y)
      ).map(z => ({ z, weak: raid.boss.weak.includes(z) })));
    }
    return waterPatterns.get(key);
  }
  // Resolve the 5 targeting rows just once, including skip and offset anchors.
  if (raid) raid.targets = raid.skillIds.map((skinId) => {
    const s = {skinId, level: raid.level, potential: raid.potential};
    if (!waterTargets({}, 0, s, {id:1})) return null;
    return Array.from({length:5}, (_,y) => waterTargets({}, y*5, s, {id:1}).map(c => body.indexOf(c.z)));
  });
  const vsWater = raid?.boss.affinity;
  function waterElement(attribute) {
    return vsWater[attribute] ?? vsWater.neutral;
  }
  function waterRaid(p) {
    p.waterRaid = true;
    p.name = '公會聯合戰 · ' + raid.boss.name;
    p.enemy = raid.boss.name;
    p.hp = raid.boss.hp;
    p.initial = raid.boss.initialSP;
    p.regen = raid.boss.regen * 2;
    p.allCrit = true;
    for (const [n, r] of p.rounds.entries()) {
      r.boss = n === 1 ? '與深海的契約' : n === 3 ? '山脈斬' : '大地支配者';
      r.clear = n === 1 ? 1 : 0;
      // Inferred from T4 HP changes after dispel, before defence and elemental affinity.
      r.incoming = n === 1 ? raid.calibration.contract : raid.calibration.slash;
      r.incomingType = '物';
      r.area = Array.from({ length: 25 }, (_, i) => i).filter((i) => {
        const x = i % 5,
          y = Math.floor(i / 5);
        return n === 1 ? (x + y) % 2 === 0 : n === 3 ? Math.abs(y - 2) <= 1 : x < 5 - Math.abs(y - 2);
      });
      r.note = n === 1 ? '依本場生命差推估先驅散再受擊。棋盤格內的隊員會失去增益，請注意低生命隊員。' : '';
    }
    return p;
  }
  return {
    ref,
    parts,
    items,
    labels: data?.gear.labels || {},
    characters,
    skins,
    gear,
    panel,
    snapshot, raidTier, carryTier, tierNames,
    info,
    read,
    arena,targets,enemies,
    nextPhase,
    status,
    power,
    floor,
    et,
    vulnerability,
    raid, burstCost, critFrom,
    waterElement,
    waterTargets,
    waterRaid,
  };
})(
  typeof module !== 'undefined' ? require('./runtime.cjs').get() : typeof SolverData !== 'undefined' ? SolverData : null
);
if (typeof module !== 'undefined') module.exports = SolverBattle;

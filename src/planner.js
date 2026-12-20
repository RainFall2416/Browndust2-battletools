'use strict';
// The free planner has no party, named turn, kill route or board constraints from the two raid archives.
const Tide = (() => {
  const widths = { guild: 5, hunt: 3 };
  const areas = {
    self: '自己',
    all: '全队',
    block: '周围 3×3',
    diag: '斜角与自己',
    cross: '十字三格',
    diamond: '菱形三格',
    row: '同一行',
    column: '同一列',
    next: '下一位（循环）',
  };
  const kinds = {
    atk: '攻击 / 魔力 %',
    prop: '属性伤害 %',
    rate: '暴率 %',
    crit: '暴伤 %',
    boost: '增伤 %',
    combo: '10 连起增伤 %',
    chain: '每击追加连锁',
    cost: '下次起 SP 减费',
    cd: '即时减冷却',
    flag: '状态标记',
    refund: '回合结束回 SP',
  };
  const special = {
    none: '常规',
    moon: '变身后免费重放',
    inn: '客栈二火封顶，三火加盾',
    heaven: '天守三火加连锁',
    wrap: '白绫爆发额外费与减冷却',
    shot: '神枪手追加段数',
    finish: '机智恋人三火减冷却',
  };
  const heroes = ['无', '辉煌武技', '湖畔庇佑', '救赎之击', '阿隆戴特的狂潮'];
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
  const unit = (name = '自定义角色', skills = [skill()], atk = 2000, extra = {}) => ({
    name,
    skills,
    atk,
    rate: 50,
    crit: 200,
    prop: 0,
    join: 1,
    fee: 0,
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
      name: guild ? '公会战 · 新方案' : '魔兽追踪者 · 新方案',
      mode,
      initial: 15,
      cap: guild ? 30 : 20,
      regen: guild ? 12 : 3,
      normal: 1,
      enemy: '训练目标',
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
    if (p.units.length >= limit(p)) throw Error('编队已满，请先移除成员');
    const slot = p.units.push(copy(u)) - 1;
    for (const r of p.rounds) {
      r.order.push(slot);
      r.pos.push([...posList(p), ...range(size(p))].find((c) => !r.pos.includes(c)));
      r.actions.push(action());
    }
  }
  function removeUnit(p, k) {
    p.units.splice(k, 1);
    for (const r of p.rounds) {
      r.order = r.order.filter((i) => i !== k).map((i) => (i > k ? i - 1 : i));
      r.pos.splice(k, 1);
      r.actions.splice(k, 1);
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
    if (a.id === -1) return skill('待机', 0, 0, 0, 0);
    if (!a.id) return skill('普攻', 0, 0, 1, 100, [], { gain: p.normal });
    return p.units[i].skills[a.id - 1];
  }
  // Reconstruct only documented properties. Private annotations and unknown properties never reach an export.
  function clean(obj) {
    const ok = (cond, label) => {
      if (!cond) throw Error('方案格式错误 · ' + label);
    };
    const text = (x, max = 40) => {
      ok(typeof x === 'string' && x.length <= max, '名称或备注');
      return x;
    };
    const array = (x, lo, hi, fn) => {
      ok(Array.isArray(x) && x.length >= lo && x.length <= hi, '条目数量');
      return x.map(fn);
    };
    const int = (x, lo = 0, hi = 100) => {
      ok(Number.isSafeInteger(x) && x >= lo && x <= hi, '整数超出范围');
      return x;
    };
    const number = (x, max) => {
      ok(Number.isFinite(x) && x >= 0 && x <= max, '面板或倍率');
      return x;
    };
    const one = (x, list) => {
      ok(Object.hasOwn(list, x) && typeof x === 'string', '选项无效');
      return x;
    };
    const bool = (x) => {
      ok(typeof x === 'boolean', '开关无效');
      return x;
    };
    const named = (x) => {
      ok(text(x).trim(), '名称为空');
      return x;
    };
    ok(obj?.format === 'tide/1', '请选择自由排轴 JSON，旧档请用专项复算');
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
    };
    ok(p.initial <= p.cap, '初始 SP 不能超过上限');
    p.units = array(obj.units, 0, limit(p), (u) => ({
      name: named(u.name),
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
                min: int(e.min, 0, 3),
                cap: int(e.cap, 1, 10),
                group: text(e.group, 20),
              }
            )
          ),
          {
            gain: int(s.gain),
            max: int(s.max, 0, 3),
            boost: number(s.boost, 10000),
            rule: one(s.rule, special),
          }
        )
      ),
    }));
    ok(
      p.units.every((u) => u.join % 2 === 1),
      '登场时间填我方奇数回合'
    );
    const n = p.units.length;
    const distinct = (a, len, max) => {
      const cells = array(a, len ?? 0, len ?? max, (x) => int(x, 0, max - 1));
      ok(new Set(cells).size === cells.length, '重复顺位或站位');
      return cells;
    };
    p.rounds = array(obj.rounds, 1, 20, (r) => ({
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
    return p;
  }

  function simulate(p) {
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
    const turns = [];
    for (const [roundIndex, r] of p.rounds.entries()) {
      const t = 2 * roundIndex + 1,
        seq = active(p, r, t),
        problems = [];
      const start = sp,
        gauge = Math.min(1000, links + Math.min(100, (total * 100) / p.hp) * 75);
      effects = effects.filter((f) => f.end > t);
      const applies = (f, i, at) =>
        f.end > at &&
        !f.excluded.includes(i) &&
        (f.aura ? inside(widths[p.mode], r.pos[f.source], r.pos[i], f.area) : f.target === i);
      const on = (i, at = t) => effects.filter((f) => applies(f, i, at));
      const sum = (i, kind, at = t) =>
        on(i, at)
          .filter((f) => f.kind === kind)
          .reduce((v, f) => v + f.amount, 0);
      const badges = (i, at = t) => {
        const map = new Map();
        for (const f of on(i, at)) {
          const key = f.source + '/' + f.skill + '/' + (f.group ? 'g' + f.group : f.index);
          const info = f.kind === 'flag' ? f.group || kinds.flag : kinds[f.kind] + ' ' + f.amount;
          if (map.has(key)) map.get(key).label += ' · ' + info;
          else map.set(key, { label: f.name + ' · ' + info, end: f.end });
        }
        return [...map.values()];
      };
      let gain = 0,
        damage = 0,
        spent = 0;
      if (!seq.length) problems.push('没有已登场的队员');
      if (r.hero) {
        if (!summoned) {
          if (gauge < 1000) problems.push('兰斯洛特还差 ' + Math.ceil(1000 - gauge) + ' 点充能');
          summoned = t;
        }
        if (t >= summoned + 6) problems.push('已超过兰斯洛特的三轮行动窗口');
        if (heroReady[r.hero] > t) problems.push(heroes[r.hero] + ' 在 T' + heroReady[r.hero] + ' 恢复');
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
        const base = free ? 0 : s.sp + b + (s.rule === 'wrap' && b ? 1 : 0);
        const cut = Math.min(base, Math.floor(sum(i, 'cost')));
        const cost = base - cut + fee;
        spent += cost;
        return { i, a, s, b, free, fee, cut, cost, issues: [], gain: free ? 0 : s.gain };
      });
      if (spent > start) problems.push('预付缺 ' + (spent - start) + ' SP，回能在行动后结算');
      // Parts use a common ordered list. A hit on N parts addresses indices 0..N-1.
      const chains = Array(25).fill(0);
      const beforeLinks = links;
      for (const row of rows) {
        const { i, a, s, b, free } = row,
          u = p.units[i];
        row.cd = ready[i].map((v) => (v > t ? v : 0));
        row.before = badges(i);
        if (a.id > 0 && !free) {
          const when = ready[i][a.id - 1];
          if (when > t) {
            const msg = s.name + ' 要到 T' + (when % 2 ? when : when + 1) + ' 才能释放';
            row.issues.push(msg);
            problems.push(u.name + ' · ' + msg);
          }
          const bonus = b === 3 ? (s.rule === 'wrap' ? 2 : s.rule === 'finish' ? 4 : 0) : 0;
          ready[i][a.id - 1] = t + Math.max(1, s.cd + 1 - bonus);
        }
        gain += row.gain;
        row.targets = new Set();
        row.cells = new Set();
        const fx = s.fx.slice();
        if (s.rule === 'inn' && b === 3) fx.push(effect('flag', 0, 4, 'next', 0, { group: '护盾' }));
        if (s.rule === 'moon' && !free)
          fx.push(effect('flag', 0, 6, 'self', 0, { group: '变身', transform: true }));
        for (const [index, f] of fx.entries()) {
          if (f.min > b) continue;
          const cells = coverage(p, r, i, f.area, t);
          cells.forEach((c) => row.cells.add(c));
          const targets = seq.filter((j) => cells.includes(r.pos[j]));
          targets.forEach((j) => row.targets.add(j));
          const amount = f.value + f.bonus * (s.rule === 'inn' ? Math.min(b, 2) : b);
          if (f.kind === 'cd') {
            for (const j of targets) ready[j] = ready[j].map((x) => Math.max(t, x - Math.floor(amount)));
            continue;
          }
          const aura = f.aura && f.area !== 'next';
          for (const j of aura ? [-1] : targets) {
            const match = (e) =>
              e.source === i && e.skill === a.id && e.index === index && e.target === j;
            const old = effects.find(match);
            const layers = Math.min(f.cap, 1 + (old?.layers || 0));
            effects = effects.filter((e) => !match(e));
            effects.push({
              ...f,
              source: i,
              skill: a.id,
              name: s.name,
              index,
              target: j,
              excluded: [],
              aura,
              layers,
              amount: amount * layers,
              end: t + f.turns,
            });
          }
        }
        const atk = Math.floor(u.atk * (1 + sum(i, 'atk') / 100));
        const rate = u.rate + sum(i, 'rate'),
          crit = Math.min(10000, u.crit + sum(i, 'crit') + Math.max(0, rate - 100) * 6);
        const critFactor = 1 + ((p.allCrit ? 1 : Math.min(1, rate / 100)) * crit) / 100;
        const factor = ((1 + (u.prop + sum(i, 'prop')) / 100) * (1 - p.def / 100) * r.scale) / 100;
        const hits = s.hits + ((s.rule === 'shot' && b >= 2) || (s.rule === 'wrap' && b) ? 2 : 0);
        const mult =
          s.power +
          s.boost * b +
          (s.rule === 'shot' && b === 3 ? 30 : 0) +
          (s.rule === 'wrap' && b >= 2 ? 10 : 0);
        const amp = sum(i, 'boost'),
          combo = sum(i, 'combo');
        const added = 1 + Math.floor(sum(i, 'chain')) + (s.rule === 'heaven' && b === 3 ? 1 : 0);
        row.damage = 0;
        row.links = 0;
        row.fromChain = chains[0];
        for (let part = 0; part < a.parts; part++) {
          for (let h = 0; h < hits; h++) {
            const chain = 1 + (Math.min(100, chains[part]) * p.chain) / 100;
            row.damage += Math.floor(
              Math.floor((atk * mult) / 100) *
                critFactor *
                factor *
                chain *
                (1 + (amp + (chains[part] >= 10 ? combo : 0)) / 100) *
                (part < a.weak ? 2 : 1) +
                1e-7
            );
            row.links += added;
            chains[part] += added;
          }
        }
        row.live = badges(i);
        damage += row.damage;
        links += row.links;
        if (!kill && total + damage >= p.hp) {
          kill = t;
          killDamage = total + damage;
        }
      }
      let regenFx = 0;
      const purged = [];
      for (const row of rows) {
        const { i, a } = row;
        const when = a.id > 0 ? ready[i][a.id - 1] : 0;
        row.next = when ? (when % 2 ? when : when + 1) : 0;
        row.final = badges(i, t + 1);
        row.hit = r.area.includes(r.pos[i]);
        row.purged = !!(row.hit && r.clear && row.final.length >= r.clear);
        if (row.purged) purged.push(i);
        regenFx += Math.floor(sum(i, 'refund'));
      }
      if (purged.length) {
        effects = effects.filter(
          (f) => !purged.includes(f.target) && !(f.aura && purged.includes(f.source))
        );
        for (const f of effects) if (f.aura) f.excluded.push(...purged);
      }
      gain += regenFx;
      const end = clamp(start - spent + gain, 0, p.cap);
      sp = clamp(end + p.regen + r.delta, 0, p.cap);
      total += damage + r.extra;
      if (!Number.isSafeInteger(total)) problems.push('数值超出可靠精度，请降低面板或倍率');
      if (!kill && total >= p.hp) {
        kill = t;
        killDamage = total;
      }
      errors += problems.length;
      turns.push({
        t,
        rows,
        start,
        spent,
        gain,
        end,
        next: sp,
        damage,
        extra: r.extra,
        total,
        gauge,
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
        turn: x.turns[n].damage,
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
    if (result.errors) throw Error('请先修复标记的冲突，再试填普攻位');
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
    suggest,
    draft,
  };
})();
if (typeof module !== 'undefined') module.exports = Tide;

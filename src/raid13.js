'use strict';
// Standalone numeric model. Inputs are skill parameters and a sequence of decisions.
function createRaid13(data, slot = 0, expanded = true) {
  if (![0, 1, 3, 4].includes(slot)) throw Error('unsupported team');
  const lookup = Object.fromEntries(data.map(([n, s, x]) => [n, x])),
    boss = data[0][2],
    N = lookup.内肯达莉亚,
    F = lookup.达非;
  const defaults = {
    hp: boss.HP,
    fa: F.魔法力,
    na: N.魔法力,
    fc: F['暴击率%'],
    nc: N['暴击率%'],
    fd: F['暴伤%'],
    nd: N['暴伤%'],
    fdef: F['物防%'],
    ndef: N['物防%'],
    fh: F.HP,
    nh: N.HP,
    fx: 0,
    ng: 2,
    nm: 0,
    markHit: 60,
    early: 11,
    et: 4,
    dot: 2,
    mummy: 7,
    shield: 11000,
    slash: 23820,
    screen: true,
    strict: true,
  };
  const roles = ['芮彼泰雅', '海伦娜', '黛安娜', '黎维塔', '克蕾西亚', 'ET001', '内肯达莉亚', '达非'],
    short = ['芮', '海', '黛', '黎', '克', 'ET', '内', '达'];
  const hero = ['', '辉煌武技', '湖畔庇佑', '救赎之击', '阿隆戴特的狂潮'];
  const name = [
    '普攻',
    '水上精灵',
    '纯白祝福',
    '贪梦之星',
    '顶尖偶像',
    'B级偶像',
    '客栈晴晖',
    '未知探究者',
    '反乌托邦',
    '暗黑圣女',
    '温泉管理员',
    '奇迹玫瑰',
    '天守传人',
    '纠察队',
    'ET001',
    '神枪手',
    '白绫轻缠',
    '暑假',
    '明月',
    '机智恋人',
    '葛洛堤女王',
    '净化巫女',
    '魔法匠心',
  ];
  const sp = name.map((n) => lookup[n]?.SP || 0),
    cd = name.map((n) => lookup[n]?.CD || 0),
    refund = name.map((n) => lookup[n]?.回复SP || 0);
  refund[0] = 1;
  const types = [
    [0, 1, 2, 3],
    [0, 4, 5, 6],
    [0, 7, 8, 22],
    [0, 9, 10, 11],
    [0, 12, 13],
    [0, 14],
    [0, 15, 16],
    [0, 17, 18, 19],
  ];
  const replace = slot ? roles[slot] : '';
  if (slot) {
    roles[slot] = '葛拉纳德';
    short[slot] = '葛';
    types[slot] = [0, 20, 21];
  }
  const diamond = (p, q) =>
    Math.abs((p % 5) - (q % 5)) + Math.abs(Math.floor(p / 5) - Math.floor(q / 5)) <= 3;
  const nextActor = (seq, j) => seq[(j + 1) % 8];
  // Only a transformed Moon can legally be cast while its original timer is still running.
  function clearOld(ready, plan, i, t) {
    const retained = kind(plan[i + 7]) === 18 && ready[18] > t ? ready[18] : 0;
    ready.fill(0);
    ready[18] = retained;
  }
  const innBonus = (b) => 2 + 0.4 * Math.min(2, b);
  const recoverAt = (t, k, b, full) =>
    t + cd[k] + 1 - (k === 19 && b === 3 ? 4 : (k === 16 && b === 3) || (k === 13 && full) ? 2 : 0);
  function cap(k, o) {
    return k === 15
      ? o.ng
      : k === 16
        ? o.nm
        : k === 19
          ? o.fx
          : k === 6 && !o.full
            ? 2
            : lookup[name[k]]?.爆发上限 || 0;
  }
  const code = (k, b = 0) => 4 * k + b,
    kind = (x) => x >> 2,
    stage = (x) => x & 3;
  const loc = (i) => 'ABCDE'[(i / 5) | 0] + ((i % 5) + 1),
    parse = (s) => 'ABCDE'.indexOf(s[0]) * 5 + Number(s[1]) - 1,
    y = (i) => Math.floor(i / 5),
    x = (i) => i % 5;
  const near = (a, b) => Math.abs(x(a) - x(b)) <= 1 && Math.abs(y(a) - y(b)) <= 1;
  const cross = (a, b) =>
    (x(a) === x(b) || y(a) === y(b)) && Math.abs(x(a) - x(b)) + Math.abs(y(a) - y(b)) <= 3;
  const hazard = (t, p, skill = '') =>
    skill === 'C1' ||
    (t === 3
      ? (y(p) + x(p)) % 2 === 0
      : t === 7
        ? Math.abs(y(p) - 2) <= 1
        : x(p) < 5 - Math.abs(y(p) - 2));
  const pose = (t) =>
    t === 3 ? '与深海的契约' : t === 7 ? '山脉斩' : t >= 19 ? '大陆沉降' : '大地支配者';
  // Snapshot active damage-over-time effects on each boss part when B2 resolves.
  function mountainMask(bleed, end, blood, when = 8) {
    let mask = 0;
    for (let z = 0; z < bleed.length; z++)
      if ((bleed[z] > 0 && end[z] > when) || blood[z] > when) mask |= 1 << z;
    return mask;
  }
  function partGuard(z, t, mask, global = 1) {
    return mask & (1 << z) && t >= 8 && t < 28 ? Math.min(0.1, global) : global;
  }
  // User-provided coefficients. Loss is in percentage points, computed before the first allied action.
  function gauge(links, loss) {
    let damage = Math.min(100, Math.max(0, loss)) * 75,
      raw = links + damage;
    return {
      links,
      loss,
      damage,
      raw,
      value: Math.min(1000, raw),
      ready: raw >= 1000,
      need: Math.max(0, 1000 - raw),
      needHP: Math.max(0, (1000 - links) / 75),
    };
  }
  const nextPlayerRound = (t) => t + (t % 2 ? 2 : 1);
  // Check the HP threshold only at the opening of an allied round. Order C1 -> C2 or C4.
  function booking(t, half, pressure, closed, sum, hp) {
    if (!half || closed || t < nextPlayerRound(half)) return '';
    if (!pressure) return 'C1';
    if (t > pressure) return sum * 10 >= 7 * hp ? 'C4' : 'C2';
    return '';
  }
  const cells = boss.部位.split(' ').map(parse),
    weak = cells.map((i) => boss.弱点.split(' ').includes(loc(i)));
  const rows = [0, 1, 2, 3, 4].map((j) => cells.map((p, i) => i).filter((i) => y(cells[i]) === j));
  const patterns = Array.from({ length: 20 }, (_, k) =>
    rows.map((row, h) => {
      const a = cells[row[0]],
        b = cells[row[1]];
      return cells
        .map((p, i) => i)
        .filter((i) => {
          let p = cells[i],
            d = x(p) - x(a),
            v = Math.abs(y(p) - h);
          if (k === 17 || k === 19) return near(p, b);
          if (k === 18) return v === 0 && Math.abs(x(p) - x(b)) <= 1;
          if (k === 16) return d >= 0 && d <= 2 && v <= 1;
          if (k === 12 || k === 11) return d >= 0 && d <= (k === 12 ? 2 : 1) && v <= d;
          if (k === 13) return v === 0 && d < 3;
          if (k === 15) return v === 0;

          return i === row[0];
        });
    })
  );
  const skip = rows.map((r) => r.slice(1, 2));
  // The anchor, one tile forward, and the adjacent side tile. Earlier layouts keep their historical rule.
  const elbow = [-1, 1].map((side) =>
    rows.map((row, h) => {
      const x0 = x(cells[row[0]]);
      return cells
        .map((_, i) => i)
        .filter((i) => {
          const u = x(cells[i]) - x0,
            v = y(cells[i]) - h;
          return (v === 0 && (u === 0 || u === 1)) || (v === side && u === 0);
        });
    })
  );
  const range = (k, p, o, a = -1) =>
    k === 13 && o?.corner
      ? elbow[o.mirror ? 1 : 0][y(p)]
      : k === 0 && (a === 2 || a === 7 || (a === slot && slot !== 0))
        ? skip[y(p)]
        : patterns[k][y(p)];
  // A placement is produced by geometric constraints. No input formation is used.
  const boards = [],
    boardIds = new Map();
  const diagonal = (a, b) => Math.abs(x(a) - x(b)) === 1 && Math.abs(y(a) - y(b)) === 1;
  function supportRange(k, origin) {
    let list = [];
    for (let i = 0; i < 25; i++)
      if (
        k === 7
          ? cross(origin, i)
          : k === 21
            ? diamond(origin, i)
            : k === 20
              ? true
              : k === 14
                ? origin === i || diagonal(origin, i)
                : k >= 1 && k <= 3 && near(origin, i)
      )
        list.push(i);
    return list;
  }
  function layout(p) {
    const key = p.join(',');
    if (boardIds.has(key)) return boardIds.get(key);
    if (
      p.length !== 8 ||
      new Set(p).size !== 8 ||
      p.some((v) => !Number.isInteger(v) || v < 0 || v >= 25)
    )
      throw Error('bad board');
    let covered = 0,
      amplified = 0;
    for (let n = 0; n < 8; n++) {
      if (near(p[0], p[n])) covered |= 1 << n;
      if (n === 5 || diagonal(p[5], p[n])) amplified |= 1 << n;
    }
    const i = boards.length;
    boardIds.set(key, i);
    boards.push({ p, key, covered, amplified });
    return i;
  }
  function relocate(p, who, q) {
    const a = p.slice(),
      other = p.indexOf(q);
    if (other >= 0) a[other] = p[who];
    a[who] = q;
    return a;
  }
  function addET(stacks, expires, t, mask, limit) {
    for (let a = 0; a < 8; a++) {
      if (expires[a] <= t) {
        stacks[a] = 0;
        expires[a] = 0;
      }
      if (mask & (1 << a)) {
        stacks[a] = Math.min(limit, stacks[a] + 1);
        expires[a] = t + 4;
      }
    }
  }
  function arrange(rowF, rowN, rowG, rowL, shape, side, avoid) {
    let p = Array(8).fill(-1),
      taken = new Set(),
      r = side ? 3 : 1;
    function put(w, j, cols) {
      for (let l of cols) {
        let z = j * 5 + l;
        if (!taken.has(z)) {
          taken.add(z);
          p[w] = z;
          return true;
        }
      }
      return false;
    }
    put(0, r, [2]);
    put(7, rowF, [1, 3]);
    put(6, rowN, [3, 1]);
    if (avoid) {
      if (!put(4, rowG, [1, 3])) put(4, 4, [1, 3]);
      put(2, 4, [3, 1]);
      put(3, 0, [1, 3]);
      put(1, 2 * r === 2 ? 3 : 1, [2, 0, 4]);
      put(5, r, [4, 0]);
    } else {
      if (shape === 0) put(2, 2, [2]);
      put(4, rowG, [2, 0, 4, 1, 3]);
      put(3, rowL, [2, 0, 4, 1, 3]);
      if (p[2] < 0) put(2, 2, [2, 4, 0, 1, 3]);
      put(1, shape === 2 ? 0 : 4 - r, shape === 2 ? [3, 4, 2] : [2, 1, 3, 4, 0]);
      put(5, shape === 2 ? 4 : r, shape === 2 ? [4, 3, 2] : [1, 3, 4, 0, 2]);
    }
    if (p.every((i) => i >= 0)) layout(p);
  }
  for (let side of [0, 1])
    for (let f of [2, 1, 3])
      for (let n of [2, 1, 3])
        for (let g of [2, 1])
          for (let l of [2, 3]) {
            for (let shape = 0; shape < 3; shape++) arrange(f, n, g, l, shape, side, false);
            arrange(f, n, g, l, 0, side, true);
          }
  // Keep old indices for replay. Generate alternative ET positions and both orientations of the supports.
  const oldCount = boards.length,
    repairs = [];
  for (let i = 0; i < oldCount; i++) {
    const p = boards[i].p;
    let ids = new Set([i]);
    for (let q of [...supportRange(14, p[6]), ...supportRange(14, p[7])]) {
      if (q === p[6] || q === p[7] || q === p[0]) continue;
      ids.add(layout(relocate(p, 5, q)));
    }
    if (y(p[6]) === 2 && y(p[7]) === 2) {
      for (let [r, e] of [
        [7, 17],
        [17, 7],
      ]) {
        let u = relocate(relocate(p, 0, r), 5, e);
        ids.add(layout(u));
        for (let actor of [1, 2, 3, 4]) {
          for (let q of [12, r - 1, r + 1]) {
            if ([0, 5, 6, 7].includes(u.indexOf(q))) continue;
            ids.add(layout(relocate(u, actor, q)));
          }
        }
      }
    }
    repairs.push(Array.from(ids));
  }
  // Full 3x3 opening, including the summon. C2/C4 or B3/D3 can share both support areas.
  const opening = [];
  for (let [et, n, f] of [
    [7, 13, 11],
    [17, 13, 11],
    [7, 11, 13],
    [17, 11, 13],
    [11, 7, 17],
    [13, 7, 17],
    [11, 17, 7],
    [13, 17, 7],
  ]) {
    const around = [6, 8, 16, 18, 11, 13, 7, 17].filter((p) => ![et, n, f].includes(p));
    for (let q = 0; q < 5; q++)
      for (let step = 1; step <= 4; step++) {
        const p = Array.from({ length: 4 }, (_, j) => around[(q + j * step) % 5]);
        opening.push(layout([12, ...p, et, n, f]));
      }
  }
  // Legacy candidate IDs. Only boards passing the per-cell checkerboard test enter the T3 pool.
  for (const b of boards.slice())
    if (b.p.every((p) => !hazard(3, p)) && (b.covered & b.amplified & 192) === 192) {
      for (let who of [1, 3, 4]) for (let q of [10, 14]) layout(relocate(b.p, who, q));
    }
  if (expanded) {
    // Allow swaps with either support and both carry positions. Keep the T3 dispel holes empty.
    const pool = boards.filter((b) => b.p.every((p) => !hazard(3, p)));
    for (const { p } of pool)
      for (let who of [0, 1, 2, 3, 4, 5, 6, 7]) {
        for (let q = 0; q < 25; q++) if (!hazard(3, q)) layout(relocate(p, who, q));
      }
  }
  // Allow either one of the two supports to withhold a status from a carry at T11.
  const selective = [];
  for (let a of [7, 17])
    for (let c of [10, 14, 12, 6, 8, 16, 18, 0, 4, 20, 24])
      for (let g of [12, 10, 14])
        for (let s of [0, 4, 20, 24, 1, 3, 21, 23, 10, 14, 6, 8, 16, 18]) {
          const p = [a, -1, c, s, g, 24 - a, 13, 11];
          if (new Set(p).size !== 8) continue;
          for (let h of [6, 8, 16, 18, 2, 22])
            if (!p.includes(h)) {
              p[1] = h;
              break;
            }
          selective.push(layout(p));
        }
  // Persistent plan ids after legacy layouts, shared by offline viewer and replay.
  layout([17, 7, 1, 23, 13, 15, 21, 11]);
  layout([7, 6, 14, 9, 13, 8, 12, 11]);
  for (const b of [
    [17, 3, 24, 10, 12, 7, 13, 11],
    [7, 10, 14, 8, 13, 6, 12, 11],
    [7, 6, 10, 1, 12, 8, 13, 11],
  ])
    layout(b);
  layout([17, 3, 1, 23, 12, 7, 13, 11]);
  layout([17, 3, 1, 23, 10, 7, 13, 11]);
  layout([17, 5, 1, 23, 12, 7, 13, 11]);
  layout([7, 1, 5, 23, 12, 17, 13, 11]);
  const regular = [],
    safe = [],
    spread = [],
    doubleCover = [];
  for (let [i, b] of boards.entries()) {
    if (b.p.every((v) => !hazard(3, v))) safe.push(i);
    if ((b.covered & b.amplified & 192) === 192) doubleCover.push(i);
    if (cross(b.p[2], b.p[7]) && cross(b.p[2], b.p[6]) && (b.covered & 192) === 192) regular.push(i);
    if (b.p[2] === 12 && b.p[6] === 13 && b.p[7] === 11 && b.p[1] < 5) spread.push(i);
  }
  // F or N can be the recipient of the inn. Stable buffs first, chain setup before carries.
  const orders = [];
  for (let dps of [
    [6, 7],
    [7, 6],
  ])
    for (let guest of [6, 7])
      for (let setup of [
        [4, 3],
        [3, 4],
      ]) {
        let line = [0, 5, 2, ...setup, ...dps];
        line.splice(line.indexOf(guest), 0, 1);
        orders.push([[0, 1, 5, 2, ...setup, ...dps], line]);
      }
  // Last-place Inn targets the first actor after their action, so their newly started cooldown is eligible.
  const wraps = [];
  for (let first of [7, 6])
    for (let setup of [
      [3, 4],
      [4, 3],
    ]) {
      const line = [first, 0, 5, 2, ...setup, 13 - first, 1];
      if (first === 7) wraps.push(orders.length);
      orders.push([[0, 1, 5, 2, ...setup, 6, 7], line]);
    }
  const width = 11; // eight actions, order, placement, golem
  const compare = (a, b) => (a.kill || 100) - (b.kill || 100) || b.total - a.total;
  function createEvaluator(opts) {
    if ((opts?.slot || 0) !== slot) throw Error('team mismatch');
    const o = { ...defaults, ...opts },
      fmax = o.fh,
      nmax = o.nh,
      atk = [o.na, o.fa],
      rate = [o.nc * 0.01, o.fc * 0.01],
      crit = [o.nd * 0.01, o.fd * 0.01],
      attr = [(o.nwind ?? N['风伤%']) * 0.01, (o.fwind ?? F['风伤%']) * 0.01];
    const count = cells.length,
      chain = new Float64Array(count),
      keep = new Int32Array(count),
      ceil = new Int32Array(count),
      bleed = new Int32Array(count),
      end = new Int32Array(count),
      summer = new Int32Array(count),
      moonDot = new Int32Array(count),
      summerEnd = new Int32Array(count),
      moonEnd = new Int32Array(count),
      mark = new Int32Array(count),
      debuff = new Int32Array(count),
      blood = new Int32Array(count);
    const etStacks = new Uint8Array(8),
      etUntil = new Int32Array(8),
      deduct = new Int32Array(8),
      ready = new Int32Array(name.length),
      gReady = new Int32Array(5),
      shrine = new Int32Array(8),
      innShield = new Float64Array(8),
      shieldExpiry = new Int32Array(8),
      paid = new Int32Array(8),
      guest = new Int32Array(8),
      water = new Int32Array(8),
      dream = new Int32Array(8);
    const purged = new Int32Array(8),
      etB = new Uint8Array(8),
      tB = new Int32Array(8);
    const available = (until, span, actor, at) => until > at && purged[actor] < until - span;
    const caps = name.map((_, k) => cap(k, o)),
      hp = [nmax, fmax],
      maxhp = hp.slice(),
      raw = [(1 - o.ndef / 100) * 0.5, (1 - o.fdef / 100) * 0.5];
    // Each stage truncates independently. The small epsilon corrects binary representation at integral boundaries.
    const down = (v) => Math.floor(v + 1e-7);
    function baseHit(magic, coefficient, prop, bonus, probability) {
      const raw = down(down(magic) * coefficient),
        crit = down(down(raw * (1 + bonus)) * (1 + prop));
      return probability >= 1 ? crit : crit * probability + down(raw * (1 + prop)) * (1 - probability);
    }
    const rolls = o.replay?.rolls;
    // Force the hit outcome only. The actual rate still determines excess-rate critical damage.
    const roll = o.allCrit ? () => 1 : (t, k, n, probability) => rolls?.[t]?.[k]?.[n] ?? probability;
    function evaluate(plan, log = false) {
      for (let arr of [
        etB,
        tB,
        purged,
        etStacks,
        etUntil,
        chain,
        keep,
        ceil,
        bleed,
        end,
        summer,
        moonDot,
        summerEnd,
        moonEnd,
        mark,
        debuff,
        blood,
        deduct,
        ready,
        gReady,
        shrine,
        innShield,
        shieldExpiry,
        guest,
        water,
        dream,
      ])
        arr.fill(0);
      let debt = 0,
        queen = 0,
        dBonus = 0,
        hBonus = 0,
        lBonus = 0,
        dreamVal = [0, 0, 0, 0, 0, 0, 0, 0],
        innVal = [0, 0, 0, 0, 0, 0, 0, 0],
        aura = 0,
        healing = 0,
        defense = 0,
        mitigation = 0,
        hot = 0,
        idol = 0,
        chapel = 0,
        moon = 0,
        mana = boss.初始SP,
        sum = 0,
        kill = 0,
        first = 0,
        blocked = 0,
        pressure = 0,
        closed = 0,
        broken = 0,
        mine = 0,
        reserved = 0,
        death = 0,
        minLife = 1,
        half = 0,
        trace = log ? [] : null,
        prev = 0,
        totalLinks = 0,
        mountain = 0,
        preShield = 0,
        chargeAt = 0;
      let d8 = 0,
        d9 = 0,
        d10 = 0,
        d12 = 0,
        d13 = 0,
        d14 = 0,
        maxBuff = 0,
        excess = 0,
        etRisk = 0,
        openingGauge = 0,
        d13Direct = 0;
      hp[0] = nmax;
      hp[1] = fmax;
      for (let i = 0, t = 1; i < plan.length; i += width, t += 2) {
        const g = plan[i + 10],
          turnBoard = boards[plan[i + 9]],
          pos = turnBoard.p,
          cover = turnBoard.covered,
          seq = orders[plan[i + 8]][kind(plan[i + 1]) === 6 ? 1 : 0];
        if (o.ring && !o.preview && t === 1 && (pos[0] !== 12 || cover !== 255 || kind(plan[i]) !== 1))
          return null;
        if (
          o.wrap &&
          t === 3 &&
          (kind(plan[i + 7]) !== 18 || kind(plan[i + 1]) !== 6 || seq[0] !== 7 || seq[7] !== 1)
        )
          return null;
        if (o.noWrap && kind(plan[i + 1]) === 6 && seq[7] === 1) return null;
        if (o.noLake && g === 2) return null;
        const last = t === 13,
          start = mana,
          costs = log ? [] : null;
        if (g) {
          if (!first) {
            first = t;
            chargeAt = totalLinks;
            if (o.minLinks && chargeAt < o.minLinks) return null;
            const loss = (100 * sum) / o.hp;
            openingGauge = chargeAt + loss * 75;
            if (o.checkGauge && chargeAt + loss * 75 < 1000 + (o.chargePad || 0)) return null;
            if (o.requireSummon && first !== o.requireSummon) return null;
          }
          if (first < o.early || gReady[g] > t || t >= first + 6) return null;
          gReady[g] = t + (g === 2 || g === 3 ? 8 : 2);
        }
        if (t === 11 && plan[57] === 88 && plan[54] !== 2) return null;
        if (t !== 11 && kind(plan[i + 2]) === 22) return null;
        const second = t >= 13 ? turnBoard.second : null;
        if (t >= 13 && !!second !== (plan[57] === 88)) return null;
        if (second) addET(etB, tB, t, 0, o.et);
        const queued = booking(t, half, pressure, closed, sum, o.hp);
        if (queued === 'C1' && !reserved) reserved = t;
        // A low T12 reading cannot undo C1. By default the next enemy action
        // resolves C4. An earlier vulnerability is a separate timing hypothesis.
        if (queued === 'C4') {
          broken = t + (o.deferBreak === false ? 0 : 1);
          closed = t;
        }
        if (queued === 'C2' && o.mineOnQueue) {
          mine = t;
          blocked = t + 10;
          closed = t;
        }
        const breakActive = broken > 0 && t >= broken && t < broken + (o.shortBreak ? 2 : 3);
        if (t === 1) mana -= spGuard();
        let returns = 0,
          burst = 0,
          white = 0,
          ward = 0,
          stageBefore = sum,
          discounts = 0;
        for (let a = 0; a < 8; a++) {
          const k = kind(plan[i + a]),
            b = stage(plan[i + a]),
            free = k === 18 && moon > t;
          if (b > caps[k] || (!free && ready[k] > t) || !types[a].includes(k)) return null;
          const add = b + (k === 16 && b ? 1 : 0);
          if (log && !free && deduct[a] > t && sp[k] + add > 0) discounts |= 1 << a;
          paid[a] = free ? 0 : Math.max(0, sp[k] + add - (deduct[a] > t ? 1 : 0));
          burst += add;
          mana -= paid[a];
          returns += refund[k];
        }
        if (second && second.skill) mana--;
        if (mana < 0 && o.lab) {
          debt -= mana;
          mana = 0;
        }
        if (mana < 0)
          return o.diagnostic && log
            ? {
                invalid: 'SP',
                failT: t,
                required: start - mana,
                available: start,
                trace,
                pressure,
                reserved,
                half,
                total: sum,
                kill: 0,
                death,
              }
            : null;
        // Lock choices against the pre-turn cooldown state. Clear old timers before registering this turn's casts.
        const oldReady = log ? Array.from(ready) : null;
        if (g === 2) clearOld(ready, plan, i, t);
        let restored = 0;
        const spent = start - mana,
          guard = blocked > t ? 0.1 : 1,
          inv = g === 3 || breakActive;
        addET(etStacks, etUntil, t, 0, o.et);
        const etBefore = log ? Array.from(etStacks) : null;
        let wallLive = [0, 0, 0, 0, 0, 0, 0, 0],
          etMask = 0,
          refMask = 0,
          whiteChain = 0,
          dispel = null;
        // The off-pattern T3 board is allowed only in the two-round calibration fixture.
        const observed = o.replay && plan.length === 2 * width && t === 3;
        const wiped = t === 3 && o.glaciaBait && slot !== 4 && hazard(t, pos[4]);
        if (t === 3 && !observed && pos.some((p, a) => hazard(t, p) && !(wiped && a === 4))) return null;
        const helperLog = log ? [] : null;
        const gHits = g === 1 || g === 3 ? 1 : g === 4 ? 9 : 0;
        for (let z = 0; z < count; z++) {
          if (t >= summerEnd[z]) summer[z] = 0;
          if (t >= moonEnd[z]) moonDot[z] = 0;
          bleed[z] = summer[z] + moonDot[z];
          end[z] = Math.max(summerEnd[z], moonEnd[z]);
          if (t >= keep[z]) chain[z] = 0;
          if (g === 1) blood[z] = t + 10;
          if (gHits && (g !== 4 || Math.abs(y(cells[z]) - 2) <= 1)) {
            const prior = chain[z],
              coef = 0.1 + (debuff[z] > t ? 0.03 : 0),
              w = weak[z] ? 2 : 1;
            const chainBonus = 1 + Math.min(100, prior) * coef;
            chain[z] += gHits;
            totalLinks += gHits;

            if (g === 4) {
              for (let h = 0; h < 9; h++) sum += down(96000 * w * (1 + Math.min(100, prior + h) * coef));
              continue;
            }
            const raw = g === 1 ? 84000 : 600000,
              v = o.helperDetail ? down(raw * w * chainBonus) : raw;
            sum += v;
            if (log) helperLog.push({ cell: loc(cells[z]), prior, coef, w, raw, damage: v });
          }
        }
        for (let j = 0; j < 8; j++) {
          const a = seq[j],
            k = kind(plan[i + a]),
            b = stage(plan[i + a]),
            bit = 1 << a,
            free = k === 18 && moon > t;
          if (k && !free) ready[k] = recoverAt(t, k, b, o.full);
          let cooldowns = log && k === 6 ? [] : null;
          const s0 = sum;
          if (a === 7 && k !== 18 && !o.keepMoon) moon = 0;
          if (k === 18 && !free) moon = t + 6;
          if (k >= 1 && k <= 3) refMask = cover;
          if (k === 1 || k === 3)
            for (let z = 0; z < 8; z++)
              if (cover & (1 << z)) {
                if (k === 1) {
                  deduct[z] = t + 8;
                  water[z] = t + 8;
                } else {
                  dream[z] = t + 6;
                  dreamVal[z] = 1.25 + (o.selfDream ? 0 : 0.5 * b);
                }
              }
          if (k === 2) white = cover;
          if (k === 3) mitigation = t + 6;
          if (k === 4) defense = t + 4;
          if (k === 5) {
            idol = t + 4;
            hBonus = 1.15 + 0.25 * b;
          }
          if (k === 6) {
            let next = nextActor(seq, j);
            guest[next] = t + 8;
            innVal[next] = innBonus(b);
            if (b === 3) {
              innShield[next] =
                2 *
                (o.helenaMatk ?? 3114) *
                (1 +
                  (available(idol, 4, a, t) ? hBonus : 0) +
                  (available(queen, 4, a, t) ? 0.8 : 0) +
                  (available(queen - 2, 2, a, t) ? 0.7 : 0));
              shieldExpiry[next] = t + 8;
            }
            for (let q of types[next])
              if (ready[q] > t) {
                if (log) cooldowns.push({ k: q, from: ready[q], to: Math.max(t, ready[q] - 2) });
                ready[q] = Math.max(t, ready[q] - 2);
              }
          }
          if (k === 20) queen = t + 4;
          if (k === 21)
            for (let target = 0; target < 8; target++)
              if (diamond(pos[a], pos[target])) shrine[target] = t + 6;
          if (k === 7) {
            aura = t + 8;
            dBonus = 2.2 + 0.25 * b;
          }
          if (k === 8) ward = o.shield;
          if (k === 9) chapel = t + 4;
          if (k === 10) {
            lBonus = 1.3 + 0.15 * b;
            hot = t + 6;
            healing = t + 4;
          }
          if (k === 14) {
            etMask = turnBoard.amplified;
            addET(etStacks, etUntil, t, etMask, o.et);
          }
          if (a === 5 && second) {
            if (second.skill) addET(etB, tB, t, second.mask, o.et);
            else {
              let bx = range(0, second.pos, o, 5),
                links = kind(plan[i]) === 2 && near(pos[0], second.pos) ? 2 : 1;
              for (let z of bx) {
                chain[z] += links;
                totalLinks += links;
              }
              returns++;
            }
          }
          let cast = log
            ? {
                a,
                k,
                b,
                pos: pos[a],
                sp: paid[a],
                free,
                back: refund[k],
                next: k === 6 ? nextActor(seq, j) : null,
                cooldowns,
                innPct: k === 6 ? Math.round(100 * innBonus(b)) : undefined,
                innWard: k === 6 && b === 3 ? innShield[nextActor(seq, j)] : undefined,
                readyAt: k ? ready[k] : 0,
                discount: discounts & bit ? 1 : 0,
              }
            : null;
          const step = 1 + (white & bit ? 1 : 0) + (k === 12 && b === 3 ? 1 : 0);
          if (k === 0 || k === 11 || k === 12 || k === 13) {
            const list = range(k, pos[a], o, a),
              links = (k === 11 || k === 12 ? 5 : k === 13 ? 3 : 1) * step;
            if (o.full && o.glacia && (k === 12 || k === 13)) {
              const raw = down(
                down(
                  o.glacia *
                    (1 +
                      (available(idol, 4, a, t) ? hBonus : 0) +
                      (available(queen, 4, a, t) ? 0.8 : 0) +
                      (available(queen - 2, 2, a, t) ? 0.7 : 0))
                ) * (k === 12 ? 1.6 : 3.6)
              );

              const gain = o.glaciaAmp && shrine[a] > t ? 2.2 : 1;
              for (let z of list)
                for (let h = 0; h < links; h += step)
                  sum += down(
                    down(
                      raw *
                        (weak[z] ? 2 : 1) *
                        (1 + Math.min(100, chain[z] + h) * (0.1 + (debuff[z] > t ? 0.03 : 0)))
                    ) *
                      (gain + (available(hot, 6, a, t) && chain[z] + h >= 10 ? lBonus : 0))
                  );
            }

            if (k === 0 && a < 6 && a !== 3 && o.aux?.[a])
              for (let z of list) {
                const u = o.aux[a],
                  dm = available(aura, 8, 2, t) && cross(pos[2], pos[a]);
                const cr =
                  u.cr * 0.01 +
                  (dm ? 0.3 : 0) +
                  (available(idol, 4, a, t) ? 0.5 : 0) +
                  (available(chapel, 4, a, t) ? 0.5 : 0);
                const bonus = u.cd * 0.01 + (dream[a] > t ? dreamVal[a] : 0) + Math.max(0, cr - 1) * 6;
                const stat =
                  u.stat *
                  (1 +
                    (available(idol, 4, a, t) ? hBonus : 0) +
                    (available(queen, 4, a, t) ? 0.8 : 0) +
                    (available(queen - 2, 2, a, t) ? 0.7 : 0));
                const prop = u.wind
                  ? 0.5 +
                    (water[a] > t ? 0.5 : 0) +
                    (white & bit ? 1 : 0) +
                    (dm ? dBonus : 0) +
                    etStacks[a] * 0.5
                  : 0;
                const amp =
                  (available(hot, 6, a, t) && chain[z] >= 10 ? lBonus : 0) +
                  (u.wind && t >= 5 && t <= 11 ? 1 : 0) +
                  (inv ? 2 : 0) +
                  (guest[a] > t ? innVal[a] : 0) +
                  (shrine[a] > t ? 1.2 : 0);
                const hit = baseHit(stat, 1, prop, bonus, 1);
                const damage = down(
                  down(
                    hit *
                      (weak[z] ? 2 : 1) *
                      (1 + Math.min(100, chain[z]) * (0.1 + (debuff[z] > t ? 0.03 : 0)))
                  ) *
                    (1 + amp) *
                    partGuard(z, t, mountain, guard)
                );
                sum += damage;
                if (log)
                  cast.aux = {
                    cell: loc(cells[z]),
                    before: chain[z],
                    cr,
                    bonus,
                    stat,
                    prop,
                    amp,
                    hit,
                    damage,
                  };
              }
            if ((k === 11 || (k === 0 && a === 3)) && o.rose) {
              const sheet = o.rose,
                dm = available(aura, 8, 2, t) && cross(pos[2], pos[a]);
              const cr =
                sheet.cr * 0.01 +
                (k === 11 ? 1 : 0) +
                (dm ? 0.3 : 0) +
                (available(idol, 4, a, t) ? 0.5 : 0) +
                (available(chapel, 4, a, t) ? 0.5 : 0);
              const bonus = Math.min(
                100,
                sheet.cd * 0.01 + (dream[a] > t ? dreamVal[a] : 0) + Math.max(0, cr - 1) * 6
              );
              const amp = 1 + (inv ? 2 : 0) + (guest[a] > t ? innVal[a] : 0);
              const attack =
                k === 11 ? sheet.hp : sheet.stat * (1 + (available(chapel, 4, a, t) ? 1.15 : 0));
              const direct = baseHit(attack, k === 11 ? 0.12 : 1, 0, bonus, 1);
              const detail = log ? [] : null;
              let amount = 0;
              for (let z of list) {
                const before = chain[z];
                let deal = 0;
                for (let j = 0; j < (k === 11 ? 5 : 1); j++) {
                  const ch = before + j * step,
                    factor = 1 + Math.min(ch, 100) * (0.1 + (debuff[z] > t ? 0.03 : 0));
                  const scale = amp + (available(hot, 6, a, t) && ch >= 10 ? lBonus : 0);
                  const hit = down(
                    down(direct * (weak[z] ? 2 : 1) * factor) * scale * partGuard(z, t, mountain, guard)
                  );
                  deal += down(hit * 0.5);
                }
                amount += deal;
                if (log) detail.push({ cell: loc(cells[z]), before, deal });
              }
              sum += amount;
              if (log) {
                cast.damage = amount;
                cast.rose = { dm, cr, bonus, amp, attack, direct, step, detail };
              }
            }
            if (k === 0 && a >= 6)
              for (let z of list) {
                const ix = a - 6,
                  p = available(aura, 8, 2, t) && cross(pos[2], pos[a]),
                  cr =
                    rate[ix] +
                    (p ? 0.3 : 0) +
                    (available(idol, 4, a, t) ? 0.5 : 0) +
                    (available(chapel, 4, a, t) ? 0.5 : 0);
                const dmg = baseHit(
                  atk[ix] *
                    (1 +
                      (available(idol, 4, a, t) ? hBonus : 0) +
                      (available(queen, 4, a, t) ? 0.8 : 0) +
                      (available(queen - 2, 2, a, t) ? 0.7 : 0)),
                  1,
                  attr[ix] +
                    (water[a] > t ? 0.5 : 0) +
                    (white & bit ? 1 : 0) +
                    (p ? dBonus : 0) +
                    etStacks[a] * 0.5,
                  Math.min(100, crit[ix] + (dream[a] > t ? dreamVal[a] : 0) + Math.max(0, cr - 1) * 6),
                  roll(t, 0, a, Math.min(1, cr))
                );
                sum += down(
                  dmg *
                    (weak[z] ? 2 : 1) *
                    (1 + Math.min(100, chain[z]) * (0.1 + (debuff[z] > t ? 0.03 : 0))) *
                    (1 +
                      (t >= 5 && t <= 11 ? 1 : 0) +
                      (inv ? 2 : 0) +
                      (guest[a] > t ? innVal[a] : 0) +
                      (shrine[a] > t ? 1.2 : 0)) *
                    partGuard(z, t, mountain, guard)
                );
              }
            for (let z of list) {
              chain[z] += links;
              totalLinks += links;
              if (k === 12) {
                ceil[z] = b >= 2 ? 20 : 15;
                keep[z] = t + (b ? 6 : 4);
              }
            }

            if (log) {
              cast.cells = list;
              cast.links = links;
              cast.damage = sum - s0;
            }
          }
          if (k >= 15 && k <= 19) {
            const idx = a - 6,
              et = etStacks[a] + etB[a],
              propAura = available(aura, 8, 2, t) && cross(pos[2], pos[a]),
              hasWhite = (white & bit) !== 0;
            let marked = 0;
            if (k === 16) for (let n = 0; n < count; n++) if (mark[n] > t) marked++;
            if (k === 16) whiteChain = Math.min(10, marked);
            const chance =
              rate[idx] +
              (propAura ? 0.3 : 0) +
              (available(idol, 4, a, t) ? 0.5 : 0) +
              (available(chapel, 4, a, t) ? 0.5 : 0);
            const bonus = Math.min(
              100,
              crit[idx] + (dream[a] > t ? dreamVal[a] : 0) + Math.max(0, chance - 1) * 6
            );
            const queenPct =
                (available(queen, 4, a, t) ? 80 : 0) + (available(queen - 2, 2, a, t) ? 70 : 0),
              magic = atk[idx] * (1 + (available(idol, 4, a, t) ? hBonus : 0) + queenPct / 100);
            const prop =
              attr[idx] +
              (water[a] > t ? 0.5 : 0) +
              (hasWhite ? 1 : 0) +
              (propAura ? dBonus : 0) +
              et * 0.5;
            const amp =
              (t >= 5 && t <= 11 ? 1 : 0) +
              (inv ? 2 : 0) +
              (guest[a] > t ? innVal[a] : 0) +
              (shrine[a] > t ? 1.2 : 0);
            const hits =
              k === 15
                ? 10 + (b >= 2 ? 2 : 0)
                : k === 16
                  ? 10 + (b ? 2 : 0)
                  : k === 17
                    ? 4
                    : k === 18
                      ? 2
                      : 1;
            const list = range(k, pos[a], o);
            let stackSum = 0;
            if (log)
              Object.assign(cast, {
                cells: list,
                marked,
                hits,
                prop,
                amp,
                chance,
                bonus,
                magic,
                propAura,
                hasWhite,
                inn: guest[a] > t,
                innApplied: guest[a] > t ? Math.round(100 * innVal[a]) : 0,
                queenPct,
                shrine: shrine[a] > t,
                dream: dream[a] > t,
                et,
                detail: [],
              });
            for (let z of list) {
              const stacks = bleed[z] + (blood[z] > t ? 1 : 0);
              stackSum += stacks;
              if (k === 15) {
                mark[z] = t + 6;
                if (b) debuff[z] = t + 4;
              }
              const coefficient =
                k === 15
                  ? o.markHit / 100 + (b === 3 ? 0.3 : 0)
                  : k === 16
                    ? (o.full ? 0.9 : 0.8) + (b >= 2 ? 0.1 : 0)
                    : k === 17
                      ? 1
                      : k === 18
                        ? 6.5
                        : stacks
                          ? stacks * (3 + 0.5 * Math.min(b, 2))
                          : 1;
              const mult = weak[z] ? 2 : 1;
              const factor =
                0.1 + (debuff[z] > t ? 0.03 : 0) + (k === 16 ? 0.02 * Math.min(10, marked) : 0);
              const reduction = partGuard(z, t, mountain, guard);
              let before = chain[z],
                v = 0,
                current = sum;
              for (let h = 0; h < hits; h++) {
                const ch = chain[z];
                const pr = roll(t, k, h, weak[z] && ch >= 3 ? 1 : Math.min(1, chance));
                const base = baseHit(magic, coefficient, prop, bonus, pr);
                v =
                  down(base * mult * (1 + Math.min(100, ch) * factor)) *
                  (1 + amp + (available(hot, 6, a, t) && ch >= 10 ? lBonus : 0));
                sum += down(v * reduction);
                chain[z] += step;
                totalLinks += step;
              }
              if (k === 17) {
                summer[z] = Math.min(99, summer[z] + hits);
                summerEnd[z] = t + 8;
              }
              if (k === 18) {
                moonDot[z] = Math.min(99, moonDot[z] + hits);
                moonEnd[z] = t + 4;
              }
              if (k === 19) summer[z] = moonDot[z] = summerEnd[z] = moonEnd[z] = blood[z] = 0;
              bleed[z] = summer[z] + moonDot[z];
              end[z] = Math.max(summerEnd[z], moonEnd[z]);
              if (log)
                cast.detail.push({
                  cell: loc(cells[z]),
                  stacks,
                  reduction,
                  coefficient,
                  before,
                  chain: chain[z],
                  hot: available(hot, 6, a, t) && before >= 10,
                  damage: sum - current,
                });
            }
            if (log) {
              cast.stacks = stackSum;
              cast.damage = sum - s0;
            }
          }
          if (log) costs.push(cast);
          if (o.cut && sum >= o.hp) {
            kill = t;
            break;
          }
        }
        if (g === 2) returns += 25;
        if (available(queen, 4, slot, t)) {
          returns++;
          restored++;
        }
        mana = Math.min(30, mana + returns);
        let per = 0,
          after = 0;
        const dotLog = log ? [] : null;
        const auraMask = log
          ? Array.from(pos).reduce(
              (n, p, a) => n | (available(aura, 8, 2, t) && cross(pos[2], p) ? 1 << a : 0),
              0
            )
          : 0;
        // Bleed uses the caster's current stats and the chain at the end of each side's turn.
        // A repeated cast refreshes its own stack group only. Record both sources separately.
        function pulse(u, mask, barrier) {
          const cleanse = observed && u === 4 && hazard(3, pos[7]);
          const activeAura = !cleanse && available(aura, 8, 2, u) && cross(pos[2], pos[7]);
          const cr =
            rate[1] +
            (activeAura ? 0.3 : 0) +
            (!cleanse && available(idol, 4, 7, u) ? 0.5 : 0) +
            (!cleanse && available(chapel, 4, 7, u) ? 0.5 : 0);
          const bonus = Math.min(
            100,
            crit[1] + (!cleanse && dream[7] > u ? dreamVal[7] : 0) + Math.max(0, cr - 1) * 6
          );
          const magic =
            atk[1] *
            (cleanse
              ? 1
              : 1 +
                (available(idol, 4, 7, u) ? hBonus : 0) +
                (available(queen, 4, 7, u) ? 0.8 : 0) +
                (available(queen - 2, 2, 7, u) ? 0.7 : 0));
          const prop =
            attr[1] +
            (cleanse
              ? 0
              : (water[7] > u ? 0.5 : 0) +
                (white & 128 ? 1 : 0) +
                (activeAura ? dBonus : 0) +
                (etUntil[7] > u ? etStacks[7] * 0.5 : 0) +
                (tB[7] > u ? etB[7] * 0.5 : 0));
          const amp =
            (u >= 4 && u < 12 ? 1 : 0) +
            (inv || (o.breakTick && broken === u) ? 2 : 0) +
            (cleanse ? 0 : (guest[7] > u ? innVal[7] : 0) + (shrine[7] > u ? 1.2 : 0));
          let total = 0,
            s = 0,
            m = 0;
          for (let z = 0; z < count; z++) {
            const armor = partGuard(z, u, mask, barrier),
              ch = chain[z];
            if (blood[z] > u) {
              const fac =
                (weak[z] ? 2 : 1) * (1 + Math.min(100, ch) * (0.1 + (debuff[z] > u ? 0.03 : 0)));
              const scale = o.breakTick && broken === u ? 3 : 1;
              total += o.bloodDetail ? down(down(72000 * fac) * scale * armor) : down(72000 * armor);
            }
            if (!bleed[z]) continue;
            const factor =
              (weak[z] ? 2 : 1) * (1 + Math.min(100, ch) * (0.1 + (debuff[z] > u ? 0.03 : 0)));
            const ampTotal = 1 + amp + (available(hot, 6, 7, u) && ch >= 10 ? lBonus : 0);
            const pr = roll(u, 'dot', 0, weak[z] && ch >= 3 ? 1 : Math.min(1, cr));
            if (summerEnd[z] > u)
              s += down(down(baseHit(magic, summer[z], prop, bonus, pr) * factor) * ampTotal * armor);
            if (moonEnd[z] > u)
              m += down(
                down(baseHit(magic, moonDot[z] * 2, prop, bonus, pr) * factor) * ampTotal * armor
              );
          }
          if (log)
            dotLog.push({
              u,
              summer: s,
              moon: m,
              other: total,
              auraActive: !!activeAura,
              prop,
              magic,
              cr,
            });
          return total + s + m;
        }
        // Freeze every recipient's status before clearing anyone. Distinct persistent effects
        // count separately. The aura is one buff. An active Moon transformation counts once.
        function settlePressure(u) {
          let mask = 0;
          const rows = log ? [] : null,
            limit = o.pressureThreshold ?? 11;
          for (let a = 0; a < 8; a++) {
            let count = 0;
            const entries = log ? [] : null;
            const add = (source, effect, n = 1) => {
              count += n;
              if (log) entries.push({ source, effect, n });
            };
            if (water[a] > u) add(1, '属性伤害');
            if (deduct[a] > u) add(1, 'SP 减费');
            if (white & (1 << a)) {
              add(2, '属性伤害');
              add(2, '连锁强化');
              if (wallLive[a]) add(2, '能量护盾');
            }
            if (dream[a] > u) add(3, '暴击伤害');
            if (available(mitigation, 6, 0, u) && cover & (1 << a)) add(3, '光环防护罩');
            if (available(defense, 4, a, u)) add(4, '防护罩');
            if (available(idol, 4, a, u)) {
              add(5, '魔法力');
              add(5, '暴击率');
              add(5, '持续治疗');
            }
            if (guest[a] > u) add(6, '增强');
            if (innShield[a] > 0 && shieldExpiry[a] > u) add(6, '能量护盾');
            if (available(aura, 8, 2, u) && cross(pos[2], pos[a]))
              add(7, '十字光环（属性伤害＋暴击率）');
            if (a === 2 && kind(plan[i + 2]) === 22 && o.node3) add(22, '魔法匠心·自身防护罩');
            if (a === 2 && available(aura, 8, 2, u) && o.selfAura) add(7, '光环来源');
            if (a === 7 && moon > u) add(18, '明月变身');
            if (ward && diamond(pos[2], pos[a])) add(8, '再生护盾');
            if (available(chapel, 4, a, u)) {
              add(9, '攻击力');
              add(9, '暴击率');
            }
            if (available(hot, 6, a, u)) add(10, '连锁条件增强');
            if (available(healing, 4, a, u)) add(10, '持续治疗');
            if (etUntil[a] > u && etStacks[a])
              add(14, '属性伤害 ×' + etStacks[a], o.countEtLayers ? etStacks[a] : 1);
            if (a === 4 && plan[i + 4] === 51) add(12, '天守爆发 3 · 连锁强化');
            if (a === 6 && whiteChain) add(16, '连锁伤害 ×' + whiteChain);
            if (available(queen, 4, a, u)) {
              add(20, '魔法力 +80%');
              if (queen - 2 > u) add(20, '魔法力 +70%');
              if (o.queenCasterOnly === false || a === slot) add(20, '持续回 SP');
            }
            if (shrine[a] > u) add(21, '增强');
            maxBuff = Math.max(maxBuff, count);
            excess += Math.max(0, count - 9);
            etRisk = Math.max(etRisk, count + (o.countEtLayers ? 0 : Math.max(0, etStacks[a] - 1)));
            const clear = !o.skipDispel && count >= limit;
            if (clear) mask |= 1 << a;
            if (log) rows.push({ a, role: roles[a], position: loc(pos[a]), count, clear, entries });
          }
          for (let a = 0; a < 8; a++)
            if (mask & (1 << a)) {
              if (a === 7 && !o.keepMoon) moon = 0;
              purged[a] = u;
              etStacks[a] =
                etUntil[a] =
                water[a] =
                deduct[a] =
                dream[a] =
                shrine[a] =
                guest[a] =
                innShield[a] =
                shieldExpiry[a] =
                  0;
              dreamVal[a] = innVal[a] = 0;
            }
          white &= ~mask;
          if (log) dispel = { u, limit, mask, rows, moonUntil: moon };
        }
        if (t === 13) d13Direct = sum;
        const oldMask = mountain;
        if (t === 7 && (!inv || o.forceMountain)) mountain = mountainMask(bleed, end, blood, t + 1);
        const protectedParts = log ? cells.filter((c, z) => mountain & (1 << z)).map(loc) : null;
        if (o.dot && !kill) per = pulse(t, oldMask, guard);
        for (let z = 0; z < count; z++) chain[z] = keep[z] > t + 1 ? Math.min(ceil[z], chain[z]) : 0;
        let dot = o.dot && !kill ? per : 0;
        sum += dot;
        if (sum >= o.hp) kill = t;
        if (!kill && !half && sum >= o.hp / 2) {
          half = t;
          preShield = sum;
        }
        if (t === 9) d9 = sum;
        if (t === 13) d13 = sum;
        const beforeEnemy = sum,
          life = log ? [] : null;
        let vulnerable = 0,
          executed = '',
          canceled = false;
        const preCleanse =
          log && queued === 'C1'
            ? {
                white,
                etStacks: Array.from(etStacks),
                etUntil: Array.from(etUntil),
                waterUntil: Array.from(water),
                dreamUntil: Array.from(dream),
              }
            : null;
        if (!kill && (!last || observed)) {
          if (wiped) {
            purged[4] = 4;
            water[4] =
              deduct[4] =
              etStacks[4] =
              etUntil[4] =
              dream[4] =
              shrine[4] =
              guest[4] =
              innShield[4] =
              shieldExpiry[4] =
                0;
            dreamVal[4] = innVal[4] = 0;
            white &= ~16;
          }
          if (queued === 'C1') {
            if (!inv) {
              pressure = t + 1;
              executed = 'C1';
            } else canceled = true;
          }
          if (queued === 'C2' && !o.mineOnQueue) {
            closed = t + 1;
            if (inv) canceled = true;
            else if ((o.beforeDot ? sum - per : sum) * 10 >= o.hp * 7 && !o.onlyOpening) {
              broken = t + 1;
              executed = 'C4';
            } else {
              mine = t + 1;
              blocked = mine + 10;
              executed = 'C2';
            }
          }
          if (queued === 'C4') executed = 'C4';
          for (let j = 0; j < 2; j++) {
            const actor = 6 + j,
              hp0 = hp[j],
              max = maxhp[j],
              place = pos[actor];
            const heal =
              (available(idol, 4, actor, t + 1) ? (o.heal ?? 2294) : 0) +
              (available(healing, 4, actor, t + 1) ? 0.25 * max : 0);
            let incoming = 0;
            hp[j] = Math.min(max, hp[j] + heal);
            if (!inv && executed !== 'C4' && hazard(t, place, executed) && !observed) {
              const rawHit = executed === 'C1' ? 79400 : t === 7 ? o.slash : pressure ? 47640 : 23820;
              const protection = available(defense, 4, actor, t + 1)
                ? 0.3
                : available(mitigation, 6, actor, t + 1) && cover & (1 << actor)
                  ? 0.5
                  : 1;
              const absorb =
                (white & (1 << actor) ? 0.5 * max : 0) +
                (purged[actor] < t && diamond(place, pos[2]) ? ward : 0);
              incoming = Math.max(0, Math.ceil(rawHit * raw[j] * protection - absorb - 1e-6));
              if (shieldExpiry[actor] > t && innShield[actor] > 0) {
                const used = Math.min(innShield[actor], incoming);
                innShield[actor] -= used;
                incoming -= used;
              }
              hp[j] -= incoming;
              minLife = Math.min(minLife, hp[j] / max);
              if (hp[j] <= 0) {
                death = death || t + 1;
                vulnerable++;
              }
            }
            if (log) life.push({ actor, hp0, hit: incoming, left: hp[j] });
            hp[j] = Math.min(max, hp[j] + heal);
          }
          if (executed === 'C1') {
            for (let a = 0; a < 8; a++)
              if (white & (1 << a)) {
                const max = a === 6 ? o.nh : a === 7 ? o.fh : o.aux[a].hp;
                const wind = a >= 6 || o.aux[a]?.wind,
                  def = a === 6 ? o.ndef : a === 7 ? o.fdef : o.aux[a].def;
                const protection = available(defense, 4, a, t + 1)
                  ? 0.3
                  : available(mitigation, 6, a, t + 1) && cover & (1 << a)
                    ? 0.5
                    : 1;
                wallLive[a] =
                  Math.floor(max / 2) >
                  Math.ceil(79400 * (wind ? 0.5 : 1) * protection * (1 - def / 100) - 1e-6);
              }
            settlePressure(t + 1);
          }
          if (available(queen, 4, slot, t + 1)) {
            restored++;
            mana = Math.min(30, mana + 1);
          }
          if (o.dot === 2) after = pulse(t + 1, mountain, mine === t + 1 ? 0.1 : guard);
          if (o.dot === 2) {
            sum += after;
            dot += after;
            if (sum >= o.hp) kill = t + 1;
          }
          if (!kill && !half && sum >= o.hp / 2) {
            half = t + 1;
            preShield = sum;
          }
        }
        // An explicit HP reading is applied only after the chosen prefix has ended.
        // Preserve all simulated SP, cooldown, position and effect states.
        let adjustment = 0;
        if (o.observedEnd && t + 1 === o.observedEnd) {
          if (
            kill ||
            !Number.isInteger(o.remainingHP) ||
            o.remainingHP <= 0 ||
            o.remainingHP >= o.hp * 0.5
          )
            return null;
          if (t === 11 && pressure !== 12) return null;
          adjustment = o.hp - o.remainingHP - sum;
          sum += adjustment;
          if (t === 9 && !half) half = 10;
        }
        if (t === 7) d8 = sum;
        if (t === 9) d10 = sum;
        if (t === 11) d12 = sum;
        if (t === 13) d14 = sum;
        if (log)
          trace.push({
            helperLog,
            t,
            g,
            moon,
            moonActive: moon > t,
            wiped: !!wiped,
            deductUntil: Array.from(deduct),
            adjustment,
            dotLog,
            dispel,
            preCleanse,
            oldReady,
            ready: Array.from(ready),
            queenUntil: available(queen, 4, slot, t) ? queen : 0,
            queenSP: restored,
            shrineUntil: Array.from(shrine),
            guestUntil: Array.from(guest),
            support: {
              pos: Array.from(pos),
              auraUntil: aura,
              auraMask,
              refMask,
              etMask,
              etBefore,
              second,
              etB: Array.from(etB),
              etStacks: Array.from(etStacks),
              etUntil: Array.from(etUntil),
              waterUntil: Array.from(water),
              dreamUntil: Array.from(dream),
              white,
              barrier: mitigation > t ? cover & ~(dispel?.mask || 0) : 0,
            },
            costs,
            life,
            protectedParts,
            queued,
            executed,
            canceled,
            breakActive,
            pressure,
            mine,
            broken,
            spend: spent,
            start,
            burst,
            returns,
            end: mana,
            damage: sum - stageBefore,
            remaining: Math.max(0, o.hp - sum),
            sum,
            dot,
            guard,
            links: totalLinks,
            enemyTick: sum - beforeEnemy,
            pre: stageBefore,
            kill,
          });
        mana = Math.min(30, mana + 2 * boss.回合回复);
        if (kill) break;
      }
      if (plan.length < 77)
        return {
          minLife,
          preShield,
          moon,
          first,
          kill,
          over: sum - o.hp,
          chargeAt,
          reserved,
          mana,
          total: sum,
          d8,
          d9,
          d10,
          d12,
          d13,
          d14,
          death,
          maxBuff,
          pressure,
          broken,
          ready: Array.from(ready),
          openingGauge,
          half,
          trace,
        };
      if (o.requireSummon && !first) return null;
      return {
        moon,
        mana,
        ready: Array.from(ready),
        debt,
        d8,
        d9,
        d10,
        d12,
        d13,
        d13Direct,
        d14,
        maxBuff,
        excess,
        etRisk,
        openingGauge,
        reserved,
        pressure,
        mine,
        broken,
        total: sum,
        kill,
        over: kill ? sum - o.hp : 0,
        first,
        trace,
        half,
        death,
        minLife,
        preShield,
        chargeAt,
        links: totalLinks,
      };
    }
    return evaluate;
  }
  function spGuard() {
    return lookup.魔法匠心.SP;
  }
  return {
    selective,
    clearOld,
    slot,
    replace,
    opening,
    wraps,
    nextActor,
    innBonus,
    recoverAt,
    diamond,
    layout,
    relocate,
    diagonal,
    supportRange,
    addET,
    doubleCover,
    repairs,
    oldCount,
    gauge,
    booking,
    nextPlayerRound,
    mountainMask,
    partGuard,
    defaults,
    name,
    hero,
    boss,
    lookup,
    roles,
    short,
    sp,
    cd,
    refund,
    types,
    cap,
    code,
    kind,
    stage,
    loc,
    parse,
    near,
    cross,
    hazard,
    pose,
    cells,
    weak,
    range,
    boards,
    regular,
    safe,
    spread,
    orders,
    width,
    compare,
    createEvaluator,
  };
}
if (typeof module !== 'undefined') module.exports = createRaid13;

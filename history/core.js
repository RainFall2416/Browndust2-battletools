'use strict';
// All statistics for the timeline are recomputed from the actions and damage deltas.
// Engines are local archived versions. Never execute anything from a battle record.
function createHistory(engines, tables) {
  const names = [
    '普攻',
    '水上精靈',
    '純白的祝福',
    '貪婪之星',
    '頂尖偶像',
    'B級偶像',
    '客棧暖陽',
    '未知的探究者',
    '反烏托邦',
    '暗黑聖女',
    '溫泉管理者',
    '奇蹟玫瑰',
    '天守繼承者',
    '糾察隊',
    'ET001',
    '致命之眼',
    '殘破木乃伊',
    '暑假',
    '明月',
    '詭計戀人',
    '葛洛堤女王',
    '淨化巫女',
    '魔法革新者',
  ];
  const roles = [
    '芮彼泰雅',
    '海倫娜',
    '黛安娜',
    '黎維塔',
    '克蕾西亞',
    'ET001',
    '涅肯達莉亞',
    '達非',
    'ET 二號',
  ];
  const hero = ['', '輝煌武技', '湖畔庇佑', '救贖之擊', '阿隆戴特的狂潮'];
  const spell = { C1: '收縮水壓', C2: '水雷', C4: '海嘯的彼岸' };
  const pos = (p) => 'ABCDE'[Math.floor(p / 5)] + (1 + (p % 5));
  const cache = new Map();
  function model(key, slot = 0, expanded = false) {
    const id = key + '-' + slot + '-' + expanded;
    if (!cache.has(id)) cache.set(id, engines[key](tables[key], slot, expanded));
    return cache.get(id);
  }
  function planFromTrace(rows) {
    return rows.flatMap((t) => {
      const actors = t.costs.slice().sort((a, b) => a.a - b.a),
        q = t.support?.second;
      const board = { p: actors.map((c) => c.pos) };
      if (q) board.second = { pos: q.pos, skill: q.skill };
      return [...actors.map((c) => 4 * c.k + (c.b || 0)), t.costs.map((c) => c.a), board, t.g || 0];
    });
  }
  function recalc(key, o, rows) {
    const m = model(key, o.slot || 0),
      base = m.orders.length,
      boards = m.boards.length;
    try {
      const seq = planFromTrace(rows).map((v, i) => {
        if (i % 11 === 8) return m.orders.push([v, v]) - 1;
        if (i % 11 !== 9) return v;
        const bi = m.layout ? m.layout(v.p) : m.boards.findIndex((b) => b.key === v.p.join(','));
        if (bi == null || bi < 0) throw Error('站位表缺失');
        if (!v.second) return bi;
        const mask = v.p.reduce((n, q, k) => (m.diagonal(q, v.second.pos) ? n | (1 << k) : n), 0);
        return m.boards.push({ ...m.boards[bi], second: { ...v.second, mask } }) - 1;
      });
      // Old engines resolve the enemy phase only when another allied turn was scheduled.
      // A lethal enemy tick stops execution before the sentinel can be read.
      const tail = rows.at(-1);
      if (
        tail.enemyTick &&
        tail.sum >= o.hp &&
        tail.sum - tail.enemyTick < o.hp &&
        Number.isInteger(key)
      )
        seq.push(...seq.slice(-11));
      const z = m.createEvaluator(o)(seq, true);
      return z && !z.invalid && z.trace?.length ? z : null;
    } finally {
      m.orders.length = base;
      // layout owns its own index. Drop only synthetic second boards at the tail.
      while (m.boards.length > boards && m.boards.at(-1)?.second) m.boards.pop();
    }
  }
  function match(z, rows) {
    return (
      z?.trace?.length === rows.length &&
      z.trace.every((r, i) => {
        const t = rows[i];
        return (
          ['t', 'sum', 'damage', 'start', 'spend', 'end', 'returns', 'g', 'links', 'enemyTick'].every(
            (k) => (r[k] ?? 0) === (t[k] ?? 0)
          ) &&
          r.costs.length === t.costs.length &&
          r.costs.every((a, j) =>
            ['a', 'sp', 'pos', 'k', 'b', 'damage'].every((k) => (a[k] ?? 0) === (t.costs[j][k] ?? 0))
          )
        );
      })
    );
  }
  function actors(t) {
    const v = t.costs.slice(),
      q = t.support?.second;
    if (q)
      v.splice(v.findIndex((a) => a.a === 5) + 1, 0, {
        a: 8,
        k: q.skill ? 14 : 0,
        b: 0,
        pos: q.pos,
        sp: q.skill ? 1 : 0,
      });
    return v;
  }
  function audit(rows, hp) {
    let sum = 0,
      prev,
      kill = 0;
    return rows.map((t, i) => {
      const a = actors(t),
        issues = [],
        p = a.map((c) => c.pos);
      const pre = sum,
        extra = i === 0 ? 3 : 0,
        paid = a.reduce((n, c) => n + c.sp, extra);
      const end = Math.min(30, t.start - paid + t.returns + Math.max(0, (t.queenSP || 0) - 1));
      sum += t.damage;
      if (!kill && sum >= hp) kill = t.t + (sum - (t.enemyTick || 0) < hp ? 1 : 0);
      if (t.t !== 2 * i + 1) issues.push('回合不連續');
      if (p.length !== new Set(p).size || p.some((p) => !Number.isInteger(p) || p < 0 || p > 24))
        issues.push('站位衝突');
      if (new Set(a.map((c) => c.a)).size !== a.length) issues.push('出手重複');
      if (prev && Math.min(prev.end + 12, 30) !== t.start) issues.push('回合恢復');
      if (paid !== t.spend || end !== t.end) issues.push('SP 賬目');
      if (t.start < paid) issues.push('SP 不足');
      if (t.sum !== sum) issues.push('累計傷害');
      if (t.pre != null && pre !== t.pre) issues.push('起始傷害');
      prev = t;
      return {
        t: t.t,
        pre,
        sum,
        kill,
        extra,
        paid,
        end,
        left: hp - sum,
        pct: 100 * (1 - sum / hp),
        issues,
      };
    });
  }
  return { model, names, roles, hero, spell, pos, recalc, match, actors, audit, planFromTrace };
}
if (typeof module !== 'undefined') module.exports = createHistory;

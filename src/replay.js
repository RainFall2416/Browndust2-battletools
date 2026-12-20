'use strict';
function makeReplay(raid13, raid15) {
  const valid = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  function session(input, idx = 0) {
    const c = input?.cases?.[idx],
      skills = input?.skills;
    valid(
      Array.isArray(skills) && skills.length > 0 && skills.length <= 128 && Array.isArray(c?.plan),
      '缺少技能或回合数据'
    );
    const { plan, options } = c;
    valid(
      plan.length > 0 && plan.length % 11 === 0 && plan.length <= 88 && options,
      '回合数量或参数不正确'
    );
    valid(
      !options.lab &&
        !options.diagnostic &&
        !options.replay &&
        !options.preview &&
        !options.skipDispel &&
        !options.observedEnd &&
        options.remainingHP == null,
      '不支持放宽校验或手动改血的选项'
    );
    const boss = skills[0]?.[2];
    valid(
      typeof boss?.部位 === 'string' &&
        boss.部位.length <= 74 &&
        typeof boss.弱点 === 'string' &&
        boss.弱点.length <= 74,
      '首领区域过大或缺失'
    );
    const cells = boss.部位.split(' ');
    valid(
      cells.every((q) => /^[A-E][1-5]$/.test(q)) &&
        new Set(cells).size === cells.length &&
        [...'ABCDE'].every((r) => cells.filter((s) => s[0] === r).length >= 2),
      '首领每行至少需要两个不同的部位'
    );
    valid(
      skills.every(
        (r) =>
          Array.isArray(r) &&
          typeof r[0] === 'string' &&
          r[0].length <= 128 &&
          r[2] &&
          typeof r[2] === 'object'
      ),
      '技能表格式异常'
    );
    const keys = new Set(skills.map((row) => row[0]));
    valid(
      keys.size === skills.length && keys.has('达非') && keys.has('内肯达莉亚'),
      '请检查重复名称或缺失的主攻角色参数'
    );
    valid(
      [boss.初始SP, boss.回合回复].every((v) => Number.isInteger(v) && v >= 0 && v <= 30),
      '首领 SP 参数不正确'
    );
    const full = plan.length === 88;
    valid(
      (options.slot ?? 0) === (full ? 3 : 0),
      full ? 'T15 专用路线需要 slot 为 3' : '短轴需要 slot 为 0'
    );
    const m = (full ? raid15 : raid13)(skills, full ? 3 : 0, false);
    valid(
      m.boss.HP === options.hp && Number.isSafeInteger(options.hp) && options.hp > 0,
      '首领生命与参数不一致'
    );
    for (const key of m.name.slice(1)) {
      const entry = m.lookup[key];
      valid(
        [entry?.SP, entry?.CD].every((n) => Number.isInteger(n) && n >= 0 && n <= 100),
        '缺少技能费用或冷却数据 · ' + key
      );
    }
    const ev = m.createEvaluator(options);
    function board({ p, second }, i) {
      valid(
        Array.isArray(p) &&
          p.length === 8 &&
          p.every((v) => Number.isInteger(v) && v >= 0 && v < 25) &&
          new Set(p).size === 8,
        '须指定 8 个不同的合法站位'
      );
      const id = m.layout([...p]);
      if (!second) return id;
      const { pos, skill } = second;
      valid(
        i >= 6 &&
          Number.isInteger(pos) &&
          pos >= 0 &&
          pos < 25 &&
          !p.includes(pos) &&
          [0, 1].includes(skill),
        '二号机冲突或参数不正确'
      );
      const mask = p.reduce((n, q, k) => (m.diagonal(q, pos) ? n | (1 << k) : n), 0);
      return m.boards.push({ ...m.boards[id], second: { pos, skill, mask } }) - 1;
    }
    const codes = plan.map((v, i) => {
      const r = i % 11;
      if (r === 8) {
        valid(
          Array.isArray(v) &&
            v.length === 8 &&
            v.every(Number.isInteger) &&
            [...v].sort().join() === '0,1,2,3,4,5,6,7',
          '顺序需为 0 到 7 的排列'
        );
        return m.orders.push([[...v], [...v]]) - 1;
      }
      if (r === 9) return board(v, Math.floor(i / 11));
      valid(
        Number.isInteger(v) && v >= 0 && (r === 10 ? v <= (full ? 3 : 4) : v <= 91),
        '无效的技能编号'
      );
      return v;
    });
    function run(a = codes) {
      const z = ev(a, true);
      if (!z || z.invalid) return null;
      valid(Number.isFinite(z.total), '数值不足，无法结算');
      return z;
    }
    return { m, run, codes };
  }
  // Keep all casts and placements fixed. Try one pairwise swap in the last turn.
  function explore(s) {
    const { m, run, codes } = s;
    const index = codes.length - 3;
    const seq = m.orders[codes[index]][0];
    const rows = [];
    function add(order, result) {
      if (!result || result.death || result.debt || result.trace.length * 11 !== codes.length) return;
      rows.push({ order, kill: result.kill, total: result.total });
    }
    add(seq, run());
    const id = m.orders.length;
    try {
      for (let i = 0; i < 7; i++)
        for (let j = i + 1; j < 8; j++) {
          const v = seq.slice();
          [v[i], v[j]] = [v[j], v[i]];
          m.orders[id] = [v, v];
          const a = codes.slice();
          a[index] = id;
          add(v, run(a));
        }
    } finally {
      m.orders.length = id;
    }
    return rows.sort(m.compare);
  }
  return { session, explore };
}
if (typeof module !== 'undefined')
  module.exports = makeReplay(require('./raid13.js'), require('./raid15.js'));

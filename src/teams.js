'use strict';
const TideTeams = ((T) => {
  const { unit: u, skill: s, effect: f, action: a, create } = T;
  const flag = (name, d, area) => f('flag', 0, d, area, 0, { group: name });
  const support = (name, cost, cd, fx, options) => s(name, cost, cd, 0, 0, fx, options);
  const aura = { aura: true, group: '十字光环' };
  // Editable recipes for the generic approximation, not an exported character database.
  const roster = [
    u(
      '芮彼泰雅',
      [
        support('水上精灵', 6, 7, [f('cost', 1, 8, 'block'), f('prop', 50, 8, 'block')]),
        support('纯白祝福', 2, 1, [
          f('prop', 100, 2, 'block'),
          f('chain', 1, 2, 'block'),
          flag('护盾', 2, 'block'),
        ]),
        support(
          '贪梦之星',
          2,
          5,
          [f('crit', 125, 6, 'block', 50), { ...flag('光环护盾', 6, 'block'), aura: true }],
          { max: 3, gain: 5 }
        ),
      ],
      1300
    ),
    u(
      '海伦娜',
      [
        support('顶尖偶像', 1, 3, [flag('防护罩', 4, 'all')], { gain: 6 }),
        support(
          'B级偶像',
          1,
          3,
          [f('atk', 115, 4, 'all', 25), f('rate', 50, 4, 'all'), flag('持续治疗', 4, 'all')],
          { max: 3 }
        ),
        support('客栈晴晖', 3, 7, [f('boost', 200, 8, 'next', 40), f('cd', 2, 1, 'next')], {
          max: 3,
          rule: 'inn',
        }),
      ],
      1800
    ),
    u(
      '黛安娜',
      [
        support(
          '未知探究者',
          2,
          7,
          [f('prop', 220, 8, 'cross', 25, aura), f('rate', 30, 8, 'cross', 0, aura)],
          { max: 3 }
        ),
        support('反乌托邦', 1, 3, [{ ...flag('再生护盾', 4, 'diamond'), aura: true }]),
        support('魔法匠心', 3, 15, [flag('自身护盾', 2, 'self')]),
      ],
      1400
    ),
    u(
      '黎维塔',
      [
        support('暗黑圣女', 1, 3, [f('rate', 30, 4, 'all'), flag('攻击力', 4, 'all')], { gain: 3 }),
        support('温泉管理员', 2, 5, [f('combo', 130, 6, 'all', 15), flag('持续治疗', 4, 'all')], {
          max: 3,
        }),
        s('奇迹玫瑰', 1, 5, 5, 100),
      ],
      1900
    ),
    u(
      '克蕾西亚',
      [s('天守传人', 3, 3, 5, 160, [], { max: 3, rule: 'heaven' }), s('纠察队', 2, 1, 3, 360)],
      2200
    ),
    u('ET001', [support('魔法增幅', 1, 1, [f('prop', 50, 4, 'diag', 0, { cap: 4 })])], 900, { fee: 3 }),
    u(
      '内肯达莉亚',
      [
        s('神枪手', 3, 3, 10, 60, [], { max: 3, rule: 'shot' }),
        s('白绫轻缠', 5, 3, 10, 90, [], { max: 3, rule: 'wrap' }),
      ],
      3800,
      { rate: 72, crit: 360, prop: 60 }
    ),
    u(
      '达非',
      [
        s('暑假', 4, 5, 4, 100),
        s('明月', 3, 7, 2, 650, [], { rule: 'moon' }),
        s('机智恋人', 5, 9, 1, 300, [], { max: 3, boost: 50, rule: 'finish' }),
      ],
      4100,
      { rate: 70, crit: 380, prop: 60 }
    ),
    u(
      '葛拉纳德',
      [
        support('葛洛堤女王', 1, 3, [f('atk', 80, 4), f('atk', 70, 2), f('refund', 1, 4, 'self')]),
        support('净化巫女', 3, 5, [f('boost', 120, 6, 'diamond')]),
      ],
      1700
    ),
    u(
      '自定义输出',
      [s('连击', 2, 3, 5, 90), s('终结技', 4, 5, 1, 500, [], { boost: 100, max: 3 })],
      3000
    ),
    u(
      '自定义辅助',
      [support('团队增幅', 2, 3, [f('atk', 60, 4)]), support('充能', 1, 3, [], { gain: 5 })],
      1200
    ),
  ];
  function example(mode = 'guild') {
    const guild = mode === 'guild';
    const p = create(
      mode,
      (guild ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 1, 2, 6, 7]).map((i) => roster[i])
    );
    p.name = guild ? '风魔法队 · 自由练习' : '追踪者 · 五人练习';
    p.hp = guild ? 85000000 : 10000000;
    const seqs = guild
      ? [
          [1, 1, 0, 0, 0, 1, 0, 1],
          [3, 3, 1, 0, 1, 1, 0, 2],
          [2, 2, 0, 1, 0, 1, 1, 2],
          [2, 1, 0, 0, 1, 1, 2, 3],
          [1, 2, 0, 0, 0, 1, 1, 1],
          [3, 3, 1, 2, 1, 1, 2, 2],
          [2, 1, 0, 1, 0, 1, 1, 0],
          [2, 2, 0, 0, 1, 1, 2, 3],
        ]
      : [
          [1, 1, 1, 0, 1],
          [0, 3, 0, 0, 2],
          [2, 2, 0, 1, 2],
          [0, 1, 0, 0, 0],
          [0, 0, 1, 1, 1],
          [0, 2, 0, 0, 0],
        ];
    seqs.forEach((seq, n) => {
      const r = p.rounds[n];
      r.actions = seq.map((id) => a(id));
      if (guild) {
        r.pos = [12, 17, 7, 8, 6, 11, 16, 13];
        if (n === 1 || n === 5) r.order = [7, 0, 2, 3, 4, 5, 6, 1];
      } else if (n === 1) r.order = [4, 0, 2, 3, 1];
    });
    if (guild) {
      p.rounds[0].note = '试试移动芮彼，观察 T3 的减费变化。';
      p.rounds[1].note = '客栈放在最后，可以减第一位明月的冷却。';
      p.rounds[5].boss = '收缩水压 · 演示';
      p.rounds[5].area = T.range(25);
      p.rounds[5].clear = 10;
    }
    return p;
  }
  // Import choices only. Do not copy the archive's gear records, solver flags or expected totals.
  function convert(archive, index = 0) {
    const check = (condition) => {
      if (!condition) throw Error('旧档无法转换，请确认是本项目的 T13 / T15 回放');
    };
    const c = archive.cases?.[index],
      v = c?.plan,
      params = c?.options;
    check(
      Array.isArray(v) &&
        v.length >= 11 &&
        v.length <= 88 &&
        v.length % 11 === 0 &&
        params &&
        [0, 3].includes(params.slot ?? 0)
    );
    check(Array.isArray(archive.skills) && archive.skills.length <= 128);
    const full = params.slot === 3;
    const table = [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 22],
      full ? [20, 21] : [9, 10, 11],
      [12, 13],
      [14],
      [15, 16],
      [17, 18, 19],
    ];
    const p = create('guild', roster.slice(0, 8), v.length / 11);
    if (full) p.units[3] = T.copy(roster[8]);
    p.hp = params.hp;
    p.name = ('转入 · ' + String(c.name || '历史回放')).slice(0, 40);
    p.enemy = String(archive.skills[0]?.[0] || '训练目标').slice(0, 40);
    const boss = archive.skills[0]?.[2];
    p.initial = boss?.初始SP ?? 15;
    p.regen = (boss?.回合回复 ?? 6) * 2;
    p.allCrit = params.allCrit !== false;
    for (const [i, u] of p.units.entries()) {
      const z = c.roster?.[i],
        old = archive.skills.find((x) => x?.[0] === u.name)?.[2];
      u.atk = z?.stat ?? old?.魔法力 ?? u.atk;
      u.rate = z?.cr ?? old?.['暴击率%'] ?? u.rate;
      u.crit = z?.cd ?? old?.['暴伤%'] ?? u.crit;
      u.prop = z?.prop ?? old?.['风伤%'] ?? u.prop;
      for (const s of u.skills) {
        const entry = archive.skills.find((x) => x?.[0] === (i === 5 ? 'ET001' : s.name))?.[2];
        if (entry) {
          s.sp = entry.SP ?? s.sp;
          s.cd = entry.CD ?? s.cd;
          s.gain = entry.回复SP ?? 0;
        }
      }
    }
    let joined = -1;
    p.rounds.forEach((r, n) => {
      const j = n * 11,
        b = v[j + 9];
      check(Array.isArray(v[j + 8]) && v[j + 8].length === 8 && Array.isArray(b?.p) && b.p.length === 8);
      r.order = [...v[j + 8]];
      r.pos = [...b.p];
      r.hero = v[j + 10];
      r.actions = table.map((ids, i) => {
        const code = v[j + i];
        check(Number.isInteger(code) && code >= 0 && code <= 91);
        if (code === 0) return a(0);
        const id = ids.indexOf(Math.floor(code / 4)) + 1;
        check(id > 0);
        return a(id, code % 4);
      });
      if (b.second && joined === -1) joined = n;
      if (joined !== -1) check(b.second && [0, 1].includes(b.second.skill));
    });
    if (joined >= 0) {
      T.appendUnit(p, { ...p.units[5], name: 'ET001 二号机', join: joined * 2 + 1, fee: 0 });
      for (let n = joined; n < p.rounds.length; n++) {
        const r = p.rounds[n],
          b = v[n * 11 + 9].second;
        r.order.pop();
        r.order.splice(r.order.indexOf(5) + 1, 0, 8);
        r.pos[8] = b.pos;
        r.actions[8] = a(b.skill);
      }
    }
    p.rounds[0].note = '转自专项回放。请补充首领行动与命中部位，伤害以自由模型重新估算。';
    return T.clean(p);
  }
  return { roster, example, convert };
})(typeof module !== 'undefined' ? require('./planner.js') : Tide);
if (typeof module !== 'undefined') module.exports = TideTeams;

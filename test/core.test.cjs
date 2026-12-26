'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { session, explore } = require('../src/replay.js');
const example = require('../src/example.js');
const gear = require('../src/gear.js');
const models = [require('../src/archive/water-001/short-replay.js'), require('../src/archive/water-001/search.js')];

test('三轮演示可以重复结算，输入保持不变', () => {
  const a = example(),
    before = structuredClone(a),
    s = session(a);
  const z = s.run();
  assert.equal(z.total, 227919967);
  assert.deepEqual(
    z.trace.map((t) => [t.start, t.spend, t.end]),
    [
      [16, 12, 7],
      [15, 5, 13],
      [21, 7, 15],
    ]
  );
  assert.equal(z.trace[1].costs.at(-1).a, 1);
  assert.equal(z.trace[1].costs.at(-1).next, 7);
  assert.deepEqual(s.run(), z);
  assert.deepEqual(a, before);
});
test('原顺序与末轮单次交换可重复比较，结果不污染原轴', () => {
  const s = session(example()),
    n = s.m.orders.length;
  const rows = explore(s);
  assert.equal(rows.length, 29);
  assert.equal(new Set(rows.map((r) => r.order.join(','))).size, 29);
  assert.equal(rows[0].total, 264642547);
  assert.deepEqual(rows[0].order, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(explore(s), rows);
  assert.equal(s.m.orders.length, n);
  assert.equal(s.run().total, 227919967);
});
for (const [idx, factory] of models.entries()) {
  const m = factory(example().skills, idx ? 3 : 0, false),
    title = idx ? 'T15' : 'T13';
  test(title + ' · 范围不会越过边界，ET 只覆盖斜角和自己', () => {
    assert.equal(m.supportRange(1, 12).length, 9);
    assert.equal(m.supportRange(1, 0).length, 4);
    assert.deepEqual(m.supportRange(14, 12), [6, 8, 12, 16, 18]);
    assert.equal(m.diagonal(12, 16), true);
    assert.equal(m.cross(0, 4), false);
    assert.equal(m.parse(m.loc(24)), 24);
  });
  test(title + ' · 半血预约与充能上限', () => {
    assert.equal(m.booking(9, 9, 0, 0, 55, 100), '');
    assert.equal(m.booking(11, 9, 0, 0, 55, 100), 'C1');
    assert.equal(m.booking(11, 10, 0, 0, 55, 100), 'C1');
    assert.equal(m.booking(13, 10, 12, 0, 71, 100), 'C4');
    assert.equal(m.gauge(220, 10.402).value, 1000);
    assert.equal(m.gauge(220, 10).ready, false);
  });
  test(title + ' · 山脉斩按持续伤害生效的部位加盾', () => {
    const mask = m.mountainMask([1, 0, 1], [10, 0, 8], [0, 11, 0], 8);
    assert.equal(mask, 3);
    assert.equal(m.partGuard(0, 8, mask), 0.1);
    assert.equal(m.partGuard(2, 8, mask), 1);
    assert.equal(m.partGuard(0, 28, mask), 1);
  });
  test(title + ' · 排序优先击杀回合，然后比较累计伤害', () => {
    const ranks = [
      { kill: 0, total: 1000 },
      { kill: 15, total: 999 },
      { kill: 13, total: 1 },
      { kill: 13, total: 2 },
    ];
    assert.deepEqual(
      ranks.sort(m.compare).map((x) => x.total),
      [2, 1, 999, 1000]
    );
  });
}
test('输入拒绝重复行动、重叠站位、缺失技能、改血和队伍错配', () => {
  for (const change of [
    (a) => (a.cases[0].plan[8][0] = 1),
    (a) => (a.cases[0].plan[9].p[0] = 7),
    (a) => a.skills.pop(),
    (a) => (a.cases[0].options.remainingHP = 1),
    (a) => (a.cases[0].options.slot = 3),
    (a) => (a.cases[0].plan[9].second = { pos: 1, skill: 1 }),
    (a) => a.cases[0].plan.push(0),
  ]) {
    const a = example();
    change(a);
    assert.throws(() => session(a));
  }
});
test('预付费用不足或 ET 冷却未到时拒绝结算', () => {
  const a = example();
  a.skills[0][2].初始SP = 1;
  assert.equal(session(a).run(), null);
  const b = example();
  b.skills.find((row) => row[0] === 'ET001')[2].CD = 3;
  assert.equal(session(b).run(), null);
});
test('暴率溢出按六倍转暴伤，防御上限独立结算', () => {
  const g = gear({ heroes: [], gear: [] });
  const z = g.final({ HP: 1000, MATK: 100, DEF: 99, MRES: 0, CR: 110, CDMG: 80, ADMG: 0 }, 'MATK', {
    ...g.defaults,
    rate: 0,
    cd: 0,
  });
  assert.deepEqual([z.extra, z.crit, z.def, z.stat], [60, 140, 90, 100]);
});
test('虚构五件装备可分配 15 条副属性，面板能独立复算', () => {
  const hero = {
    id: 'sample',
    kind: 'Magic',
    units: [],
    base: { HP: 1000, MATK: 100, CR: 30, CDMG: 100, DEF: 0, MRES: 0 },
  };
  const values = [0, 5, 6],
    sub = { MATK: values, 'MATK%': values, CR: values, CDMG: values };
  const items = ['Weapon', 'Armor', 'Helmet', 'Jewelry', 'Gloves'].map((slot) => {
    const main = ['Armor', 'Helmet'].includes(slot) ? { DEF: values } : { MATK: values };
    return {
      slot,
      id: slot,
      name: slot,
      category: 'Normal',
      variants: [
        {
          grade: 'UR4',
          stats: [
            ['primary', null, main],
            ['primary', null, main],
            ['secondary', null, sub],
          ],
        },
      ],
    };
  });
  const g = gear({ heroes: [hero], gear: items }),
    best = g.optimize(hero.id);
  assert.equal(best.pieces.flatMap((p) => p.used).length, 15);
  assert.deepEqual(g.final(best.x, 'MATK', best.config), best.panel);
  assert.ok(best.checked > 1);
});

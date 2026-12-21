'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const T = require('../src/planner.js'),
  D = require('../src/teams.js');
const { unit, skill, effect, action, create, simulate, clean } = T;
const turn = (p, n) => simulate(clean(p)).turns[n];
const row = (p, n, i) => turn(p, n).rows.find((x) => x.i === i);
test('两种练习队可往返保存，示例没有预付与冷却冲突', () => {
  for (const mode of ['guild', 'hunt']) {
    const p = D.example(mode);
    const clone = clean(JSON.parse(JSON.stringify(p)));
    assert.deepEqual(clone, p);
    const r = simulate(clone);
    assert.equal(r.errors, 0);
    assert.deepEqual(p, clone);
    assert.equal(T.size(p), mode === 'guild' ? 25 : 12);
  }
});
test('角色、出手顺序和轮数不需要与专项模型相同', () => {
  const p = create('guild', [unit('路人甲'), unit('第二位')], 20);
  p.rounds[4].actions[0] = action(1);
  p.rounds[7].order = [1, 0];
  assert.equal(turn(p, 7).rows[0].i, 1);
  assert.equal(turn(p, 19).t, 39);
  assert.equal(simulate(p).errors, 0);
});
test('加入、移除成员会同步每一轮的顺位和站位', () => {
  const p = create('hunt');
  for (let i = 0; i < 5; i++) T.appendUnit(p, unit('角色' + i));
  assert.throws(() => T.appendUnit(p, unit()));
  const old = p.rounds[0].pos.slice();
  T.move(p.rounds[0], 2, old[0]);
  assert.equal(p.rounds[0].pos[0], old[2]);
  T.reorder(p.rounds[0], 2, 0);
  assert.deepEqual(p.rounds[0].order, [2, 0, 1, 3, 4]);
  T.removeUnit(p, 1);
  assert.deepEqual(clean(p).rounds[0].order, [1, 0, 2, 3]);
});
test('修改角色技能列表会修正动作编号', () => {
  const p = create('guild', [D.roster[1]], 2);
  p.rounds[0].actions[0] = action(1);
  p.rounds[1].actions[0] = action(3, 2);
  T.removeSkill(p, 0, 0);
  assert.equal(row(p, 0, 0).s.name, '普攻');
  assert.equal(row(p, 1, 0).s.name, '客棧暖陽');
});
test('SP 预付不使用同轮回能，减费仅影响下轮起的受益人', () => {
  const p = create('guild', [D.roster[0], D.roster[1], D.roster[2]], 2);
  p.initial = 6;
  for (const r of p.rounds) r.pos = [12, 7, 0];
  p.rounds[0].actions = [action(1), action(1), action(-1)];
  p.rounds[1].actions = [action(-1), action(2), action(1)];
  assert.equal(turn(p, 0).spent, 7);
  assert.match(turn(p, 0).problems[0], /缺 1/);
  assert.equal(row(p, 1, 1).cut, 1);
  assert.equal(row(p, 1, 2).cut, 0);
  assert.equal(turn(p, 1).invalid, true);
});
test('客栈末位给首位减冷却，二火与三火增伤相同', () => {
  const p = create('guild', [D.roster[7], D.roster[1]], 2);
  p.rounds[0].actions = [action(2), action(3, 2)];
  const x = turn(p, 0);
  assert.equal(x.rows[0].next, 7);
  assert.deepEqual([...x.rows[1].targets], [0]);
  p.rounds[0].actions[1].b = 3;
  assert.equal(
    row(p, 1, 0).damage,
    simulate({ ...p, rounds: [{ ...p.rounds[0], actions: [action(2), action(3, 2)] }, p.rounds[1]] })
      .turns[1].rows[0].damage
  );
  assert.equal(row(p, 0, 0).final.length, x.rows[0].final.length + 1);
});
test('湖畔仅重置本次行动之前的冷却，不能清除本轮新冷却', () => {
  const p = create('guild', [unit('A', [skill('技能', 2, 7)])], 3);
  p.hp = 1;
  p.rounds.forEach((r) => (r.actions[0] = action(1)));
  p.rounds[1].hero = 2;
  const x = simulate(p);
  assert.equal(x.turns[1].problems.length, 0);
  assert.equal(x.turns[1].rows[0].next, 11);
  assert.match(x.turns[2].problems[0], /T11/);
});
test('变身可免费重放，触发水压驱散后原有 CD 仍在', () => {
  const p = create('guild', [D.roster[7]], 2);
  p.rounds.forEach((r) => (r.actions[0] = action(2)));
  assert.ok(row(p, 1, 0).free);
  assert.equal(turn(p, 1).spent, 0);
  p.rounds[0].area = [12];
  p.rounds[0].clear = 1;
  assert.deepEqual(turn(p, 0).purged, [0]);
  assert.equal(turn(p, 1).spent, 3);
  assert.equal(turn(p, 1).problems.length, 1);
});
test('光环随站位变化，暴率和属性增益合并计数', () => {
  const p = create('guild', [D.roster[2], unit('主攻')], 2);
  p.rounds[0].actions[0] = action(1);
  assert.equal(row(p, 0, 1).final.length, 1);
  T.move(p.rounds[1], 1, 0);
  assert.equal(row(p, 1, 1).before.length, 0);
});
test('ET 只对斜角和自身生效，晚登场只收一次费用', () => {
  const summon = { ...D.roster[5], join: 3 };
  const p = create('guild', [summon, unit('正上'), unit('斜角')], 3);
  for (const r of p.rounds) {
    r.pos = [12, 7, 6];
    r.actions[0] = action(1);
  }
  assert.equal(turn(p, 0).rows.length, 2);
  const x = row(p, 1, 0);
  assert.equal(x.cost, 4);
  assert.deepEqual([...x.targets], [0, 2]);
  assert.equal(row(p, 2, 0).cost, 1);
});
test('只按施法者计回能效果，驱散会移除跨轮减费', () => {
  const p = create('guild', [D.roster[8], D.roster[0], D.roster[1]], 2);
  p.rounds[0].actions = [action(1), action(1), action(-1)];
  const x = turn(p, 0);
  assert.equal(x.gain, 1);
  assert.equal(x.rows[0].final.length, x.rows[2].final.length + 1);
  p.rounds[1].actions[2] = action(1);
  assert.equal(row(p, 1, 2).cut, 1);
  p.rounds[0].area = [11];
  p.rounds[0].clear = x.rows[2].final.length;
  assert.equal(row(p, 1, 2).cut, 0);
});
test('多部位、弱点、连锁、击杀动作与后续演练分别统计', () => {
  const u = unit('A', [], 100, { crit: 0 });
  const p = create('hunt', [u, u], 2);
  p.hp = 250;
  p.rounds[0].actions[0] = { id: 0, b: 0, parts: 2, weak: 1 };
  const x = simulate(p);
  assert.equal(x.kill, 1);
  assert.equal(x.killDamage, 300);
  assert.equal(x.turns[0].damage, 410);
  assert.equal(x.total, 620);
});
test('单轮顺序推荐不改原稿，试填保留手动技能、待机、部位和其他轮', () => {
  const p = create('hunt', [D.roster[9], D.roster[10]], 5);
  p.rounds[1].actions[0] = action(-1);
  p.rounds[2].actions[0] = action(2, 1);
  p.rounds[3].actions[1].parts = 3;
  const raw = T.copy(p),
    c = T.draft(p, 1);
  assert.equal(c.result.errors, 0);
  assert.ok(c.changes.length);
  assert.deepEqual(c.plan.rounds[0], p.rounds[0]);
  assert.equal(c.plan.rounds[1].actions[0].id, -1);
  assert.equal(c.plan.rounds[2].actions[0].b, 1);
  assert.equal(c.plan.rounds[3].actions[1].parts, 3);
  assert.equal(T.suggest(p, 0).length, 2);
  assert.deepEqual(p, raw);
});
test('拒绝重叠、非法动作、爆发、消耗和越界输入，导出不夹带无关字段', () => {
  for (const change of [
    (p) => (p.rounds[0].pos[1] = 12),
    (p) => (p.rounds[0].order[0] = 1),
    (p) => (p.rounds[0].actions[0].b = 4),
    (p) => (p.units[0].join = 2),
    (p) => (p.units[2].skills[0].sp = -1),
    (p) => (p.rounds[2].actions[1].id = 200),
    (p) => (p.units[1].skills[0].fx[0].kind = 'constructor'),
    (p) => (p.rounds[0].area = [25]),
    (p) => (p.rounds[0].actions[0].weak = 2),
    (p) => (p.rounds[0].scale = 1e308),
  ]) {
    const p = D.example();
    change(p);
    assert.throws(() => clean(p));
  }
  const p = D.example();
  p.extraFields = { secretData: true };
  assert.equal(clean(p).extraFields, undefined);
});
test('单文件版由当前网页源码生成且不加载外部脚本', () => {
  const html = require('../tools/build.cjs')();
  assert(!html.includes('script defer src='));
  assert.match(html, /script-src 'sha256-/);
});
test('旧方案可以转换为任意编辑的草稿，不携带预计算结果和装备表', () => {
  const input = require('../src/example.js')();
  const original = T.copy(input);
  const plan = D.convert(input);
  assert.deepEqual(input, original);
  assert.deepEqual(plan.rounds[1].order, original.cases[0].plan[19]);
  assert.deepEqual(plan.rounds[0].pos, original.cases[0].plan[9].p);
  assert.equal(row(plan, 1, 7).s.name, '明月');
  T.removeUnit(plan, 7);
  assert.equal(turn(plan, 0).rows.length, 7);
  assert.equal(Object.hasOwn(plan, 'cases'), false);
});
test('舊回放的角色及服裝名稱對應台版，保留技能消耗、冷卻和行動編號', () => {
  const B = require('../src/book.js');
  const legacy = require('../src/example.js')();
  const entry = legacy.skills.find(([name]) => name === '客栈晴晖')[2];
  Object.assign(entry, { SP: 4, CD: 6, 回复SP: 3 });
  const p = D.convert(legacy);
  const inn = p.units[1].skills[2];
  assert.equal(p.units[1].name, '海倫娜');
  assert.deepEqual([inn.name, inn.sp, inn.cd, inn.gain], ['客棧暖陽', 4, 6, 3]);
  assert.equal(p.rounds[1].actions[1].id, 3);
  const old = { name: '内肯达莉亚', skills: [{ name: '白绫轻缠' }, { name: '神枪手' }] };
  const ch = B.findCharacter(old.name);
  assert.equal(ch.character, '涅肯達莉亞');
  const matches = B.selections(ch, old);
  assert.equal(matches.get('Nekyndalia_2').i, 0);
  assert.equal(matches.get('Nekyndalia_1').i, 1);
  assert.equal(B.findCharacter('自訂測試角色'), undefined);
});
test('資料庫每套服裝的範圍與效果都有繁中顯示文字', () => {
  const { roster, gear } = require('../src/bookdata.js');
  const B = require('../src/book.js');
  for (const ch of roster.characters)
    for (const c of ch.costumes)
      for (const r of c.rows) {
        assert.match(B.rangeName(r.range), /^[水火風光暗]屬性 · [^a-z]+$/u);
        for (const e of Object.values(c.effects))
          assert.doesNotMatch(B.describe(e, r), /undefined|NaN|VALUE\d|HIT\d|[a-z]+/);
      }
  for (const item of gear.items)
    for (const stat of [...item.main1, ...item.main2, ...item.extra, ...item.sub, ...item.refine])
      assert.match(gear.labels[stat.key], /\p{Script=Han}/u);
});

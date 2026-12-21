'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { T, S, B, piece, equipNew, prepare } = require('../tools/raid-search.cjs');
const { encode, decode } = require('../tools/raid-review.cjs');

test('女神官先加魔法脆弱再攻擊，只有被命中的部位受影響，兩回合後到期', () => {
  const q = S.preset(false);
  q.rounds.length = 7;
  q.units[0].equipment[4] = piece('守護的龍鱗', 'HP%');
  const u = q.units[3] = B.preset({ name: '女神官' });
  u.training = { hp: 80, atk: 80, rate: 50, bond: 'Priestess_1' };
  u.prop = 50;
  u.equipment = [piece('錫杖','MATK%'),piece('不屈的甲冑','CDMG'),
    piece('殺戮頭盔','CDMG'),piece('毒蛇之手','MATK%'),piece('守護的龍鱗','MATK%')];
  for (const r of q.rounds) r.actions[3] = T.action(0);
  const p = equipNew(q), k = prepare(p), x = k.input;
  for (let j = 0; j < x.length; j++) {
    const r = x[j];
    r.a.fill(0,0,8);
    r.o = [3,7,0,1,2,4,5,6];
    r.p = [7,15,9,13,3,5,1,11,0];
    r.g = 0;
  }
  x[5].a[2] = 88;
  x[0].a[3] = 172;
  x[0].a[7] = 68;
  x[1].a[7] = 72;
  const run = () => k.evaluate(x.slice(0,2), true).trace;
  const live = run(), c = live[0].costs[0];
  assert.equal(c.sp,3);
  assert.equal(c.readyAt,3);
  assert.equal(c.hits,1);
  assert.equal(c.coefficient,4);
  const panel = T.battle.panel(u);
  const dmg = T.battle.floor(panel.atk * 4 * (1 + panel.crit / 100));
  const names = T.battle.waterTargets(u,13,u.skills[0],{id:1})
    .map(t => k.m.loc(t.z));
  assert.deepEqual(names,['B2','B3','C1','C2','C3','D2','D3']);
  assert.deepEqual(c.detail.map(d => d.cell),names);
  for (const d of c.detail) {
    const weak = T.battle.raid.boss.weak.includes(k.m.parse(d.cell));
    assert.equal(d.damage,T.battle.floor(dmg * (weak ? 2 : 1) * 1.75));
  }
  const restored = decode(encode(k.restore(x)));
  assert.equal(restored.units[3].skills[0].skinId,'Priestess_1');
  x[0].a[3] = 0;
  const base = run();
  assert.equal(live[1].costs[1].damage,base[1].costs[1].damage);
  x[0].a[3] = 172;
  x[0].p[3] = 23;
  const side = run();
  assert.equal(side[0].costs[0].detail.length,2);
  const hits = trace => trace[0].costs[1].detail.find(d => d.cell === 'C3');
  assert.equal(hits(side).damage, hits(base).damage);
  assert.ok(hits(live).damage > hits(base).damage);
  x[1].a[3] = 172;
  assert.equal(run()[1].costs[0].readyAt,5);
});
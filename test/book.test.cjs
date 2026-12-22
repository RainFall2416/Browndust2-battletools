'use strict';
require('./isolated-state.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/planner');
const D = require('../src/teams');
const B = require('../src/book');
const { roster, gear } = require('../src/bookdata');
function member(id, potential = true) {
  const ch = roster.characters.find((x) => x.characterId === id.split('_')[0]);
  const c = ch.costumes.find((x) => x.costumeId === id);
  return B.makeUnit(ch, new Map([[id, B.rowFor(c, 5, potential)]]));
}
test('每套服裝的六級與潛能開關均可匯入和保存，僅收錄指定 UR 裝備', () => {
  assert.equal(roster.characters.length, 88);
  assert.equal(gear.items.length, 193);
  assert.equal(gear.items.filter((g) => g.tier === 'UR3' && g.fixedRef === 24).length, 75);
  assert.equal(gear.items.filter((g) => g.tier === 'UR4' && !g.characterId).length, 30);
  let count = 0;
  for (const ch of roster.characters) {
    assert.equal(gear.items.filter((g) => g.characterId === ch.characterId && g.tier === 'EX UR').length, 1);
    for (const c of ch.costumes) {
      count++;
      for (let i = 0; i <= 5; i++)
        for (const on of [false, true]) {
          const row = B.rowFor(c, i, on);
          const u = B.makeUnit(ch, new Map([[c.costumeId, row]]));
          const plan = T.create('guild', [u], 1);
          const s = T.clean(JSON.parse(JSON.stringify(plan))).units[0].skills[0];
          assert.deepEqual([s.sp, s.cd], [row.SP, row.CD]);
          assert.deepEqual(s, u.skills[0]);
        }
    }
  }
  assert.equal(count, 194);
});
test('預設隊伍保留順序、動作及站位，重新編輯時按服裝對應動作', () => {
  for (const mode of ['guild', 'hunt']) {
    const original = D.example(mode),
      plan = T.clean(B.fromExample(original));
    assert.deepEqual(plan.rounds, original.rounds);
    assert.equal(T.simulate(plan).errors, 0);
    for (const [i, u] of plan.units.entries()) {
      if (u.name === 'ET001') continue;
      const ch = B.findCharacter(original.units[i].name);
      assert.equal(u.name, ch.character);
      assert.equal(u.atk, ch.maxlevel.atk);
      const found = B.selections(ch, u);
      const rows = new Map([...found].reverse().map(([id, x]) => [id, x.row]));
      assert.deepEqual(B.revise(ch, rows, u, found).unit, u);
    }
    const u = plan.units.at(-1),
      ch = B.findCharacter(u.name);
    assert.deepEqual(
      u.skills.map((s) => s.name.split(' ')[0]),
      ['暑假', '明月', '詭計戀人']
    );
    const rows = new Map([
      [
        'Dalvi_1',
        B.rowFor(
          ch.costumes.find((c) => c.costumeId === 'Dalvi_1'),
          2,
          false
        ),
      ],
    ]);
    const result = B.revise(ch, rows, { ...u, atk: 3528 }, B.selections(ch, u));
    assert.deepEqual(result.refs, [2]);
    assert.equal(result.unit.atk, 3528);
    assert.equal(result.unit.skills[0].name, '明月 +2');
  }
});
// Isolate each effect by eliminating chain damage and critical damage.
function fixture(id, potential = true) {
  const attacker = (type) => T.unit(type, [], 1000, { atkType: type, attribute: '風', crit: 0, rate: 0 });
  const p = T.create('guild', [member(id, potential), attacker('魔'), attacker('物')], 5);
  p.chain = 0;
  for (const r of p.rounds) {
    r.pos = [0, 3, 6];
    r.actions[0] = T.action(-1);
  }
  p.rounds[0].actions[0] = T.action(1);
  return p;
}
const turns = (p) => T.simulate(T.clean(p)).turns;
const damages = (t) => t.rows.filter((x) => x.i).map((x) => x.damage);
test('黛安娜光環會依潛能改變範圍，進出十字與到期後即時重算', () => {
  const p = fixture('Diana_1');
  p.rounds[1].pos = [0, 6, 3];
  p.rounds[2].pos = [1, 3, 6];
  const t = turns(p);
  assert.deepEqual(t.map(damages), [
    [3200, 1000],
    [1000, 3200],
    [3200, 3200],
    [3200, 1000],
    [1000, 1000],
  ]);
  assert.equal(t[0].rows[1].live.length, 1);
  assert.deepEqual(
    t[1].rows[0].auras.map((x) => x.targets),
    [[0, 2]]
  );
  assert.deepEqual(t[4].rows[0].auras, []);
  assert.match(t[0].rows[1].live[0].label, /220.*30/);
  const off = fixture('Diana_1', false);
  off.rounds[1].pos = [0, 2, 6];
  assert.deepEqual(turns(off).slice(0, 2).map(damages), [
    [1000, 1000],
    [3000, 1000],
  ]);
});
test('全體增益無視距離且按出手時間生效，物理與魔法只套用對應的攻擊屬性', () => {
  const p = fixture('Helena_2');
  p.rounds[0].pos = [0, 24, 23];
  const t = turns(p);
  assert.deepEqual(t.slice(0, 3).map(damages), [
    [2150, 1000],
    [2150, 1000],
    [1000, 1000],
  ]);
  assert.ok(t[0].rows[2].live.some((x) => x.label.includes('致命率 % 50')));
  p.rounds[0].order = [1, 0, 2];
  assert.deepEqual(damages(turns(p)[0]), [1000, 1000]);
  assert.deepEqual(damages(turns(fixture('Liberta_2'))[0]), [1000, 2150]);
});
test('一般範圍施放後保留在原隊員，物魔雙增益不重複加成', () => {
  const p = fixture('Teresse_2');
  p.rounds[1].pos = [0, 6, 24];
  assert.deepEqual(turns(p).slice(0, 3).map(damages), [
    [1000, 2200],
    [1000, 2200],
    [1000, 1000],
  ]);
});
test('芮彼的光屬性加成、減費與黛安娜的菱形護盾範圍', () => {
  const p = fixture('Refithea_3');
  p.rounds[0].pos = [0, 1, 6];
  p.units[2].attribute = '光';
  assert.deepEqual(damages(turns(p)[0]), [1500, 2000]);
  assert.equal(turns(p)[0].rows[2].live.length, 2);
  const shield = fixture('Diana_2');
  shield.rounds[0].pos = [0, 3, 24];
  assert.deepEqual([...turns(shield)[0].rows[0].targets], [0, 1]);
});
const S = require('../src/sixteen');
test('第 16 套七名實戰角色的 49 項面板與先發召喚物', () => {
  const p = S.preset(),
    snap = T.battle.snapshot(p, p.rounds[0]);
  assert.deepEqual(
    snap
      .filter((_, i) => i !== 5 && i !== 8)
      .map(({ panel: q }) => [q.hp, q.atk, q.rate, q.crit, q.def, q.mr, q.prop]),
    [
      [21259, 481, 72.72, 242.08, 86.45, 22, 50],
      [8779, 2077, 64.8, 428.16, 80.16, 22, 50],
      [10728, 1788, 62.4, 342.72, 107.28, 29.77, 50],
      [15790, 768, 60, 166.04, 95.31, 40.86, 50],
      [11601, 1528, 60, 405.6, 88.16, 52.52, 80],
      [2818, 3430, 60, 499.56, 94.8, 8, 90],
      [4066, 3269, 60, 492.84, 94.8, 8, 90],
    ]
  );
  assert.deepEqual(snap[5].panel, snap[2].panel);
  assert.equal(snap.flatMap((x) => x.equipment).length, 35);
  const u = p.units[0],
    piece = u.equipment[1];
  T.complete(p, 0);
  piece.override = 19;
  assert.equal(T.battle.snapshot(p, p.rounds[0])[0].equipment[1].ref, 17);
  assert.equal(T.battle.snapshot(p, p.rounds[1])[0].equipment[1].ref, 19);
  delete piece.override;
  assert.equal(T.battle.snapshot(p, p.rounds[1])[0].equipment[1].ref, 22);
  piece.override = 25;
  assert.throws(() => T.clean(p));
});
test('公會聯合戰實測各輪 SP、光環、驅散、倒下與出血消耗', () => {
  const p = T.battle.waterRaid(B.fromExample(D.example()));
  // Freeze the prior field test before the weapon swap and transfer to Granadair.
  const [h, d, l] = [p.units[1], p.units[2], p.units[3]];
  [h.equipment[0], d.equipment[0]] = [d.equipment[0], h.equipment[0]];
  l.equipment.push(...B.preset({ name: '葛拉娜德' }).equipment.slice(1, 3));
  const expected = [5528318, 27917873, 292044314, 232473263, 82314057, 73793694, 34680422, 152065788];
  const vs = turns(p);
  assert.deepEqual(
    vs.map((v) => v.start - v.spent),
    [0, 14, 27, 21, 18, 21, 29, 23]
  );
  assert.deepEqual(
    vs.map((v) => Math.floor(v.gauge / 10)),
    [0, 3, 7, 12, 22, 26, 30, 31]
  );
  assert.deepEqual(vs[1].purged, [0, 3, 4, 6]);
  assert.deepEqual(
    vs[1].rows.map((r) => r.opening.length),
    [3, 3, 5, 3, 3, 4, 3, 4]
  );
  assert.equal(vs[2].rows[0].opening[0].source, '黛安娜');
  assert.ok(vs.slice(2).every((v) => v.rows.every((r) => r.i !== 6)));
  assert.equal(vs[0].rows[7].parts.length, 7);
  assert.equal(vs[3].rows.at(-1).dot, 0);
  assert.ok(vs[3].rows.at(-1).parts.some((x) => x.bleed > 0));
  for (const [i, v] of vs.entries()) {
    assert.ok(Math.abs(v.roundDamage / expected[i] - 1) < 0.05);
    assert.equal(v.extra, 0);
  }
  const out = T.recorded(p);
  assert.equal(out.rounds[0].combatLog.rows[2].opening[0].remaining, 6);
  assert.equal(out.rounds[1].combatLog.rows[0].opening[0].remaining, 6);
  assert.deepEqual(T.clean(out), T.clean(p));
  p.rounds[1].pos[6] = 15;
  assert.ok(turns(p).every((v) => v.rows.length === 8 && !v.invalid));
});
const ids = [[1, 2, 3], [4, 5, 6], [7, 8, 22], [20, 21], [12, 13], [14], [15, 16], [17, 18, 19]];
test('第 16 套預設站位、行動順序、技能、爆發及蘭斯洛特與原始紀錄一致', () => {
  const p = S.preset(),
    record = require('../tools/ai/library.cjs').records()[15];
  assert.equal(p.units[8].join, 13);
  assert.equal(p.units[3].name, '葛拉娜德');
  assert.deepEqual(require('../src/axis').params, require('../tools/ai/library.cjs').readDeck().parameters);
  for (const [j, r] of p.rounds.entries()) {
    const input = record.turns[j];
    assert.equal(r.hero, input.g || 0);
    assert.deepEqual(
      r.order.filter((i) => i !== 8).map((i) => {
        const a = r.actions[i];
        return [i, a.id ? ids[i][a.id - 1] : 0, a.b, r.pos[i]];
      }),
      input.order.map((x) => x.slice(0, 4))
    );
    if (input.second) {
      assert.equal(r.pos[8], input.second.pos);
      assert.equal(r.actions[8].id, input.second.skill);
      assert.equal(r.order.indexOf(5) + 1, r.order.indexOf(8));
    }
  }
  assert.deepEqual(T.clean(T.recorded(p)), p);
});
test('第 16 套實戰逐輪核對首領掉血、SP、收縮水壓、減員與水壓水雷', () => {
  const p = S.preset(),
    v = T.simulate(p);
  const hp = [70070033000, 70063930471, 69688783164, 62318655715, 40151943980,
    34954685798, 26922563792, 25398411802, 24165891921];
  assert.equal(v.native16, true);
  assert.equal(v.errors, 0);
  assert.equal(v.kill, 0);
  assert.equal(p.hp, hp[0]);
  assert.deepEqual(v.turns.map((t) => [t.start, t.start - t.spent]), [
    [15, 0], [22, 1], [21, 1], [15, 1], [22, 0], [30, 7], [21, 5], [25, 2],
  ]);
  for (const [j, t] of v.turns.entries()) {
    const actual = hp[j] - hp[j + 1];
    // T1 開場尚未觸發必定致命。後續各輪相鄰兩次開場血量差包含雙方的持續傷害。
    if (j === 0) {
      assert.equal(p.allCrit, true);
      assert.equal(t.roundDamage - actual, 563164);
    } else {
      assert.ok(Math.abs(t.roundDamage - actual) < 20000, `T${t.t} 實測 ${actual}，試算 ${t.roundDamage}`);
    }
    assert.equal(t.rows.reduce((s, x) => s + x.cost, 0), t.spent);
    assert.equal(t.rows.reduce((s, x) => s + x.damage, 0) + (t.heroDamage || 0) + t.dot, t.roundDamage);
    assert.equal(t.extra, 0);
  }
  const pressure = v.turns[5], mine = v.turns[6];
  const row = (turn, i) => turn.rows.find((r) => r.i === i);
  assert.equal(row(v.turns[1], 4).hp, 6713);
  assert.equal(pressure.boss, '收縮水壓');
  assert.deepEqual(pressure.purged, [2, 4, 6]);
  assert.equal(row(pressure, 1).hp, 0);
  assert.ok(v.turns.slice(6).every((t) => !row(t, 1)));
  assert.deepEqual([2, 4, 6, 7].map((i) => row(pressure, i).hp), [7552, 8001, 257, 4066]);
  assert.equal(row(pressure, 6).healed, 0);
  assert.equal(row(pressure, 7).healed, 3970);
  assert.equal(row(mine, 8).hpBefore, 6758);
  assert.equal(mine.boss, '水壓水雷');
  assert.deepEqual(mine.area, []);
  assert.ok(mine.rows.every((r) => !r.hit && !r.incoming && r.hpBefore === r.hp));
  assert.equal(v.total, 45904667278);
});
test('達非改用詭計戀人羈絆後水壓延至 T14，T15 缺少 2 SP，降低天守爆發可結算', () => {
  const p = S.preset();
  p.units[7].training.bond = 'Dalvi_3';
  const v = T.simulate(p);
  assert.ok(v.turns[4].total < p.hp / 2);
  assert.equal(v.turns[6].boss, '收縮水壓');
  assert.equal(v.turns[7].spent, 25);
  assert.equal(v.turns[7].start, 23);
  assert.equal(v.turns[7].blocked, true);
  assert.match(v.turns[7].problems[0], /缺少 2 SP/);
  assert.equal(v.total, v.turns[6].total);
  assert.equal(v.errors, 1);
  p.rounds[7].actions[4].b = 1;
  const alternative = T.simulate(p);
  assert.equal(alternative.errors, 0);
  assert.equal(alternative.turns[7].spent, 23);
  for (const actor of [6, 7]) {
    const row = alternative.turns[6].rows.find(r => r.i === actor);
    assert.equal(row.purged, true);
    assert.equal(row.pressureCount, 12);
    assert.equal(row.final.filter(b => b.source.startsWith('ET001')).length, 2);
  }
  // 收縮水壓後兩台 ET 都從零層重新疊加。
  const last = S.evaluate(p).trace[7].costs;
  assert.equal(last.find(c => c.a === 6).et, 2);
  assert.equal(last.find(c => c.a === 7).et, 1);
  assert.equal(alternative.total, 48994025275);
  assert.equal(alternative.kill, 0);
  p.units[7].atk++;
  assert.notEqual(T.simulate(p).total, alternative.total);
});
test('單 ET 以第 13 套原位重現黛安娜餘盾驅散，T11 改站 C1 可保留光環並於 T15 擊倒首領', () => {
  const p = S.preset(), record = require('../tools/ai/library.cjs').records()[12];
  p.units[1].training.bond = 'Helena_3';
  p.units.pop();
  for (const [j, r] of p.rounds.entries()) {
    r.actions.length = r.pos.length = 8;
    r.order = r.order.filter((i) => i !== 8);
    if (!j) continue;
    const input = record.turns[j];
    r.hero = input.g || 0;
    r.order = input.order.map(([i]) => i);
    for (const [i, k, burst, pos] of input.order) {
      r.pos[i] = pos;
      r.actions[i] = T.action(k ? ids[i].indexOf(k) + 1 : 0, burst);
    }
  }
  const plan = T.clean(p), original = T.simulate(plan);
  const pressure = original.turns[5];
  const diana = pressure.rows.find((r) => r.i === 2);
  assert.equal(plan.rounds[5].pos[2], 14);
  assert.equal(diana.shieldBefore - diana.absorbed, 1394);
  assert.equal(diana.pressureCount, 10);
  assert.deepEqual(pressure.purged, [2, 6]);
  assert.ok(Math.abs(pressure.roundDamage - (33301069343 - 25469502793)) < 10000);
  assert.equal(original.turns[6].boss, '水壓水雷');
  assert.equal(original.kill, 0);

  // 其餘站位、行動與裝備均維持原案，僅交換 T11 黛安娜與葛拉娜德。
  const pos = plan.rounds[5].pos;
  [pos[2], pos[3]] = [pos[3], pos[2]];
  const template = S.preset(true);
  assert.deepEqual(template.units, plan.units);
  assert.deepEqual(template.rounds.map(({ note, ...r }) => r), plan.rounds.map(({ note, ...r }) => r));
  const v = T.simulate(template);
  assert.equal(T.simulate(T.clean(T.recorded(template))).total, v.total);
  assert.equal(plan.units.length, 8);
  assert.equal(v.native16, true);
  assert.equal(v.errors, 0);
  assert.equal(v.turns[5].rows.find((r) => r.i === 2).pressureCount, 7);
  assert.deepEqual(v.turns[5].purged, [6]);
  assert.equal(v.turns[6].boss, '海嘯的彼岸');
  assert.equal(v.kill, 15);
  assert.equal(v.total, 87273745936);
  assert.equal(v.turns[7].heroDot, 432000);
  assert.equal(v.turns.reduce((a,t)=>a+(t.heroDamage||0)+(t.heroDot||0),0),29547840+21840000);
  assert.equal(S.measurement(template,7).damage,35623943301);
  assert.equal(87273804483 - v.total,58547);
});
test('逐輪核對單 ET 實測。變動配裝或先前站位後不再套用原紀錄', () => {
  const p = S.preset(true);
  const v = T.simulate(p);
  for (const [j, t] of v.turns.entries()) {
    const m = S.measurement(p, j);
    assert.equal(t.start, m.start);
    if (m.damage == null) continue;
    assert.equal(t.start - t.spent, m.left);
    assert.ok(Math.abs(t.roundDamage - m.damage) < 20000);
  }
  assert.deepEqual(v.turns[5].rows.map(x=>x.hp), [21259,10728,15790,11601,10728,257,8925,4066]);
  const pos = p.rounds[5].pos;
  [pos[2],pos[3]] = [pos[3],pos[2]];
  assert.equal(S.measurement(p, 5).damage, 7831566550);
  assert.equal(S.measurement(p, 6), null);
  assert.ok(S.measurement(p, 4));
  p.units[1].training.bond='Helena_2';
  assert.equal(S.measurement(p, 4), null);
});

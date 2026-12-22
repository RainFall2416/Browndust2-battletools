'use strict';
require('./isolated-state.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { T, S, equip, start, prepare } = require('../tools/raid-search.cjs');
const { trial, failures } = require('../tools/raid-trials.cjs');
const records = require('../tools/ai/library.cjs').seeds();

test('滿潛、關潛與爆發逐項對照收藏集', () => {
  const { raid, skins, info, burstCost } = T.battle;
  const get = (skinId, burst = 0, potential = true) =>
    info({ skinId, level:5, potential }, burst).values;
  assert.equal(raid.fullPotential.length,46);
  for (const id of raid.fullPotential) {
    assert(skins.has(id), id);
    assert.equal(skins.get(id).rows.length,12);
    assert.equal(get(id).potential,true);
  }
  for (const {id,burst,...expected} of raid.bursts) {
    const row = get(id,burst);
    for (const [k,v] of Object.entries(expected)) assert.equal(row[k],v,id+' '+k);
  }
  assert.deepEqual(raid.skills[16].map(s => [s.SP,s.CD,s.HIT1]), [[5,3,10],[7,3,12],[8,3,12],[9,1,12]]);
  assert.deepEqual([get('Rou_2',0,false).VALUE2,get('Rou_2').VALUE2],[120,150]);
  assert.deepEqual([get('Tyr_1',0,false).VALUE1,get('Tyr_1').VALUE1],[1200,1400]);
  assert.deepEqual(burstCost({skinId:'Tyr_1'},2),{sp:3,cd:0});
  assert.equal(get('Glacia_2').CD,1);
  assert.equal(get('Dalvi_3',3).CD,5);
  assert.equal(get('Venaka_1',1).CD,1);
  const m = prepare(records[91].p).m;
  assert.equal(m.recoverAt(7,13,0,true),9);
  assert.equal(m.recoverAt(7,16,3,true),9);
});
test('弱點三連鎖使後續所有部位必定致命，未達門檻的同一擊不追溯', () => {
  const p = T.copy(records[91].p);
  p.allCrit = false;
  const z = S.evaluate(p);
  const from = (j,k) => z.trace[j].costs.find(c => c.k===k).critFrom;
  assert.equal(from(0,17),3);
  assert.equal(from(2,15),0);
  assert.equal(T.simulate(p).total,z.total);
  assert.equal(T.battle.critFrom([{z:1,weak:false},{z:2,weak:true}],i=>[0,99,1][i],2),1);
  assert.equal(T.battle.critFrom([{z:1,weak:false}],()=>99,2),Infinity);
});
test('水王攻擊格以資料庫內的目標位置及圖形為準', () => {
  const cells = (skinId,pos=10) => T.battle.waterTargets({},pos,{skinId,level:5,potential:true},{id:1}).map(c=>c.z);
  assert.deepEqual(cells('Rubia_4'),[6,10,16]);
  assert.deepEqual(cells('Glacia_2',15),[11,16,17]);
  assert.deepEqual(cells('Nekyndalia_1'),[10,11,12,13]);
  assert.deepEqual(cells('Dalvi_1'),[10,11,12]);
  assert.deepEqual(cells('Tyr_2'),[7,8,10,11,12,13,17,18]);
  assert.deepEqual(cells('Yozakura_1',5),[6,7,11]);
  assert.deepEqual(cells('Zenith_1'),[11]);
});
test('water boss checks the database attribute for both outgoing and incoming hits', () => {
  const { waterElement } = T.battle;
  for (const [a, prop, incoming] of [
    ['風', 0, 0.5],
    ['火', -0.5, 2],
    ['光', 0, 1],
    ['暗', 0, 1],
    ['水', 0, 1],
  ]) {
    assert.deepEqual(waterElement(a), { wind: a === '風', prop, incoming });
  }
  const p = T.copy(records[91].p),
    k = prepare(p),
    z = k.evaluate(k.input, true);
  assert.equal(z.total, 69799527210);
  assert.equal(z.trace[5].life.find((r) => r.actor === 6).left, 460);
  for (const [actor, expected] of [
    [6, 7.55],
    [7, 7.85],
  ]) {
    const c = z.trace.at(-1).costs.find((r) => r.a === actor);
    assert.equal(c.et, 5);
    assert(c.hasWhite && c.propAura);
    assert(Math.abs(c.prop - expected) < 1e-10);
  }
  p.units[7].attribute = '火';
  assert.equal(S.evaluate(p), null);
});
test('wind attackers follow their own ranges and attribute-dependent formulas', () => {
  for (const [name, code, hits, counts] of [
    ['夜櫻', 40, 3, [1, 3, 2, 3, 1]],
    ['奧爾施塔因', 38, 7],
    ['提爾', 39, 1],
    ['奧利維爾', 35, 6],
    ['萊維亞', 34, 4],
  ]) {
    const c = records.find(
      (r) =>
        r.p.units.some((u) => u.name === name) &&
        S.evaluate(r.p)?.trace.some((t) => t.costs.some((x) => x.k === code))
    );
    assert(c, name);
    const k = prepare(c.p),
      z = k.evaluate(k.input, true);
    const cast = z.trace.flatMap((t) => t.costs).find((x) => x.k === code);
    assert.equal(cast.hits, hits);
    if (counts)
      assert.deepEqual(
        [0, 5, 10, 15, 20].map((pos) => k.m.range(code, pos).length),
        counts
      );
    if (name === '萊維亞') assert.equal(cast.prop, -0.5);
    if (name === '奧利維爾') assert.equal(cast.prop, 0);
    if (code === 39) assert.equal(cast.back, cast.b >= 2 ? cast.cells.length : 0);
  }
});
test('the second ET cannot buff the first ET retroactively', () => {
  const c = records.find((r) => r.total === 27605728427);
  const z = S.evaluate(c.p);
  assert.equal(z.trace.at(-1).costs.find((c) => c.a === 5).aux.prop, 6.45);
  assert.equal(z.total, c.total);
});
test('T15 wind vulnerability replays exclude the T16 enemy bleed tick', () => {
  const c = records.find((r) => r.total === 68520098381);
  const v = T.simulate(c.p);
  assert.equal(v.turns.at(-1).secondTick, 720000);
  assert.equal(v.total - 720000, c.total);
  assert.equal(v.kill, 0);
});

test('failed history regenerates from clean inputs and every export replays', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(failures())), records);
  for (const c of records) {
    const p = T.recorded(c.p),
      v = T.simulate(T.clean(p));
    assert(v.native16 && !v.errors && c.total < c.needed);
    assert.equal(v.kill, c.kill);
    assert.equal(v.total - v.turns.at(-1).secondTick, c.total);
    assert.equal(p.rounds.length, (c.target + 1) / 2);
    for (const [j, r] of p.rounds.entries()) {
      assert(!r.combatLog.blocked);
      const t = v.turns[j];
      assert.equal(r.combatLog.total,t.total);
      assert.equal(r.combatLog.end,t.end);
      for (const [n, saved] of r.combatLog.rows.entries()) {
        const actual = t.rows[n];
        assert.equal(saved.i,actual.i);
        for (const key of ['hpBefore','hp','shieldBefore','absorbed','incoming','healed','shield','links','pressureCount','purged'])
          assert.equal(saved[key],actual[key]);
        for (const key of ['opening','live','final','parts']) assert.deepEqual(saved[key],actual[key]);
      }
      for (const [i, u] of r.gearLog.entries()) {
        if (i === 5 || i === 8) continue;
        assert.equal(u.equipment.length, 5);
        for (const e of u.equipment) {
          const w = T.battle.items.get(e.id);
          assert.equal(e.subs.length, 3);
          if (w.fixedRef) assert([0, 1, 2, 3].includes(i) && u.name !== '黎維塔');
          const carry = [6, 7].includes(i) && w.part === 'Jewelry';
          if (carry) assert.equal(w.name, '毒蛇之手');
          const raised = w.part==='Weapon' ? c.profile?.weapon : w.part==='Gloves' ? c.profile?.gloves : undefined;
          const score=Array.isArray(raised)?(raised.includes(i)?24:23):raised;
          assert.equal(e.ref, w.fixedRef ?? (carry ? 24 : score ?? p.units[0].ref));
          if (c.profile && ['Armor','Helmet'].includes(w.part)) assert.equal(e.ref,w.fixedRef ? 24 : 23);
        }
      }
    }
  }
});
test('gear rejects missing substats and monster equipment on damage dealers', () => {
  const p = start(15);
  p.units[7].equipment[3].subs.pop();
  assert.throws(() => equip(p), /三個副詞條/);
  const q = start(15);
  q.units[3].equipment[0] = q.units[0].equipment[0];
  assert.throws(() => equip(q), /不可用/);
});
test('short route ends before T14 and excludes fallen attackers', () => {
  const p = trial(15, 23, 'mixed'),
    v = T.simulate(p);
  assert.equal(v.turns[6].secondTick, 0);
  assert.equal(v.total, 68765758677);
  assert.equal(S.evaluate(p).trace[5].life.find((x) => x.actor === 6).left, 364);
  const f = T.simulate(trial(15, 23, 'fragile'));
  assert.equal(f.turns[5].rows.find((x) => x.i === 6).hp, 0);
  assert(!f.turns[6].rows.some((x) => x.i === 6));
});
test('Diana can disable just the shield. A different White Blessing position kills Helena', () => {
  const good = trial(16, 24, 'tuned'),
    bad = trial(16, 24, 'exposed');
  const s = good.units[2].skills[2];
  assert.equal(s.sp, 3);
  assert.equal(s.fx.length, 0);
  assert.equal(S.evaluate(good).total, S.evaluate(bad).total);
  const v = T.simulate(good),
    w = T.simulate(bad);
  assert.equal(v.total, 95071411901);
  assert.equal(v.kill, 15);
  assert.equal(w.kill, 0);
  assert.equal(w.turns[5].rows.find((x) => x.i === 1).hp, 0);
  assert(!w.turns[6].rows.some((x) => x.i === 1));
  S.summonShield(s, true);
  assert.equal(s.fx[0].value, 20);
  assert(T.simulate(good).turns[5].purged.includes(2));
  assert(T.simulate(good).errors > 0);
});
test('Wave supplies 9 hits to each of 10 parts, no hero bleed', () => {
  const p = trial(16, 23, 'wave'),
    t = S.evaluate(p).trace[5];
  assert.equal(t.helperLog.length, 90);
  assert(t.helperLog.every((x) => x.raw === 96000));
  assert.equal(T.simulate(p).turns[5].heroDamage, 31034880);
  assert.equal(T.simulate(p).turns[5].heroDot, 0);
  const k = prepare(p);
  assert.equal(k.evaluate(k.input).total, T.simulate(k.restore(k.input)).total);
});

test('Granadair can take either slot alongside Liberta without losing Rose damage', () => {
  for (const [slot, expected] of [
    [4, 59194507951],
    [1, 29765035363],
  ]) {
    const p = trial(15, 24, 'swap' + slot);
    const v = T.simulate(p);
    assert.equal(p.units[slot].name, '葛拉娜德');
    assert.equal(p.units[3].name, '黎維塔');
    assert.equal(v.total, expected);
    assert(v.native16 && !v.errors);
    const k = prepare(p);
    const z = k.evaluate(k.input, true);
    assert.equal(z.total, v.total);
    assert(z.trace.some((t) => t.costs.some((c) => c.a === 3 && c.k === 11 && c.damage > 0)));
    assert.equal(T.simulate(k.restore(k.input)).total, expected);
  }
});
test('two defense rolls keep Glacia alive until the T15 chain setup', () => {
  for (const [ref, hp, total] of [
    [23, 432, 93622532062],
    [24, 1668, 95072510827],
  ]) {
    const good = T.simulate(trial(16, ref, 'glacia'));
    const bad = T.simulate(trial(16, ref, 'helmet1'));
    assert.equal(good.turns[5].rows.find((r) => r.i === 4).hp, hp);
    assert.equal(bad.turns[5].rows.find((r) => r.i === 4).hp, 0);
    assert(!bad.turns[7].rows.some((r) => r.i === 4));
    assert.equal(good.kill, 15);
    assert.equal(good.total, total);
    assert(good.total > bad.total);
  }
});
test('full-board variants keep the relative support areas and collision-free positions', () => {
  const { variants } = require('../tools/raid-boards.cjs');
  for (const p of [trial(15, 24, 'support'), trial(16, 24, 'glacia')]) {
    const { m, input } = prepare(p);
    for (const [j, r] of input.entries()) {
      for (const pos of variants(r, j, m)) {
        assert.equal(new Set(pos).size, pos.length);
        assert(pos.every((x) => x >= 0 && x < 25));
        for (const [a, fn] of [
          [0, m.near],
          [2, m.cross],
          [5, m.diagonal],
          [8, m.diagonal],
        ]) {
          if (a === 8 && j < 6) continue;
          for (let i = 0; i < 8; i++) assert.equal(fn(pos[a], pos[i]), fn(r.p[a], r.p[i]));
        }
      }
    }
  }
});

test('F32 reproduces the archive actions and isolates the full damage gap', () => {
  const source = require('../tools/ai/library.cjs').records()[15];
  const p = trial(16, 24, 'glacia');
  const k = prepare(p);
  const board = k.m.boards.length,
    order = k.m.orders.length;
  const live = k.evaluate(k.input, true);
  const plan = k.input.flatMap((r, i) => [...r.a.slice(0, 8), order + i, board + i, r.g]);
  for (const [j, r] of live.trace.entries()) {
    const archived = source.turns[j];
    assert.equal(r.g, archived.g);
    assert.deepEqual(
      r.costs.map((c) => [c.a, c.k, c.b, c.pos]),
      archived.order.map((a) => a.slice(0, 4))
    );
    if (archived.second) {
      assert.equal(r.support.second.pos, archived.second.pos);
      assert.equal(r.support.second.skill, archived.second.skill);
    }
  }
  const old = k.m.createEvaluator(source.o)(plan, true);
  const mark = k.m.createEvaluator({ ...source.o, markAfterFirstHit: true })(plan, true);
  assert.equal(old.total, source.total);
  assert.deepEqual(
    mark.trace.map((r, i) => old.trace[i].damage - r.damage),
    [0, 0, 12536403, 0, 8476887, 0, 3279158, 0]
  );
  assert.equal(live.total - mark.total, 432000);
  assert.equal(live.trace.at(-1).dotLog[0].other, 432000);
  assert.equal(source.total - live.total, 23860448);
});

test('達非在客棧暖陽後行動，明月未冷卻時保留先前傷害並停止計算', () => {
  const p = T.copy(records[31].p);
  p.rounds[1].order = [0,3,4,5,8,2,6,1,7];
  const v = T.simulate(p);
  assert.ok(v.native16 && v.errors && !v.kill && !v.fallback);
  assert.equal(v.turns[3].total, v.total);
  assert.match(v.turns[4].problems[0], /T9.*達非.*明月.*T11/);
  assert.ok(v.turns.slice(4).every(t => t.blocked && !t.roundDamage));
  const k = prepare(p);
  assert.equal(k.evaluate(k.input, true), null);
});

test('延後首次召喚仍須在二號機登場之前完成重置', () => {
  const p = T.copy(records[181].p);
  p.rounds[3].hero = 0;
  p.rounds[4].hero = 1;
  p.rounds[5].hero = 2;
  const v = T.simulate(p);
  assert.ok(v.native16 && v.errors && !v.kill && !v.fallback);
  assert.match(v.turns[5].problems[0], /T11.*魔法革新者.*T9/);
});

test('反烏托邦依施放順序讀取魔攻，吸收完整水壓後不再另扣生命', () => {
  const p = T.clean(records[5].p);
  for (const i of [6,7]) p.units[i] = T.copy(records[19].p.units[i]);
  const k = prepare(equip(p,24)), x = k.input;
  x[5].a[2] = 32;
  x[5].p = [18,6,8,10,12,7,13,11];
  for (const [order,grant,buffs] of [
    [[0,5,3,4,2,6,1,7],112530,11],
    [[0,5,2,3,4,6,1,7],74162,11],
    [[2,0,5,3,4,6,1,7],74162,12],
  ]) {
    x[5].o = order;
    const z = k.evaluate(x,true), v = T.simulate(k.restore(x));
    assert.ok(v.native16 && !v.errors);
    const r = v.turns[5].rows.find(row => row.i === 6);
    assert.equal(z.trace[5].support.ward, grant);
    assert.equal(z.trace[5].life[0].hit,0);
    assert.equal(r.pressureCount,buffs);
    assert.equal(r.shieldBefore, grant+3207);
    assert.equal(r.absorbed,39700);
    assert.equal(r.incoming,0);
    assert.equal(r.hp,6415);
    assert.equal(v.total,z.total);
  }
});

test('兩道減傷相乘時，快算、耗盾、扣血與水壓驅散使用同一筆受擊值', () => {
  for (const index of [281,282]) {
    const p = records[index].p, k = prepare(p);
    const z = k.evaluate(k.input,true).trace[5], t = T.simulate(p).turns[5];
    for (const actor of [6,7]) {
      const row = t.rows.find(r => r.i === actor);
      assert.equal(row.incoming, z.life.find(l => l.actor===actor).hit);
      assert.equal(row.absorbed + row.incoming,2810);
      assert.equal(row.pressureCount,z.dispel.rows[actor].count);
      if (index === 282 && actor === 7) {
        assert.equal(row.shieldBefore - row.absorbed,217);
        assert.equal(row.pressureCount,14);
        assert.equal(row.incoming,0);
      }
    }
  }
});

test('蘭斯洛特充能、冷卻與行動期限不合時，只保留已執行的輪次', () => {
  for (const [index, reason] of [[3,/T7 蘭斯洛特還差 565 點/],[4,/T9 救贖之擊.*T15/],[6,/T13.*行動期限/]]) {
    const p = T.copy(records[31].p);
    if (index === 3) for(const j of [0,1,2]) p.rounds[j].actions[7] = T.action(0);
    else p.rounds[index].hero = index === 4 ? 3 : 1;
    const v = T.simulate(p);
    assert.ok(v.native16 && v.errors && !v.kill && !v.fallback);
    assert.equal(v.total,v.turns[index-1].total);
    assert.match(v.turns[index].problems[0],reason);
    assert.ok(v.turns.slice(index).every(t=>t.blocked && !t.roundDamage && !t.heroDamage));
  }
});

test('期望傷害排軸的編碼、快算與重播保留致命率設定', () => {
  const {encode,decode} = require('../tools/raid-review.cjs');
  const p = T.copy(records[246].p);
  p.allCrit = false;
  const rebuilt = decode(encode(p)), k = prepare(rebuilt);
  assert.equal(rebuilt.allCrit,false);
  assert.equal(T.simulate(rebuilt).total,69783253657);
  assert.equal(k.evaluate(k.input).total,69783253657);
  assert.equal(decode(encode(records[246].p)).allCrit,true);
});

test('風物理詠與日影依資料庫使用正確範圍、耗費與攻擊力加成', () => {
  const {B} = require('../tools/raid-search.cjs');
  for (const [name,code,sp,cd,hits,counts] of [
    ['詠',41,6,3,4,[2,6,4,6,2]],
    ['日影',42,3,1,12,[1,1,1,1,1]]
  ]) {
    const p = T.copy(records[246].p);
    const u = p.units[4] = B.preset({name});
    assert.equal(u.atkType,'物');
    const k = prepare(p);
    assert.deepEqual([u.skills[0].sp,u.skills[0].cd],[sp,cd]);
    assert.deepEqual([0,5,10,15,20].map(pos=>k.m.range(code,pos).length),counts);
    for(const r of p.rounds) r.actions[4]=T.action(0);
    p.rounds[2].actions[4]=T.action(1);
    const z = S.evaluate(p), c=z.trace[2].costs.find(c=>c.k===code);
    assert.equal(c.hits,hits);
    assert.equal(c.magic,T.battle.snapshot(p,p.rounds[2])[4].panel.atk*2.15);
  }
});

test('T14 兩台 ET 分開計數，達到十項時同時驅散並重算 T15 的 SP', () => {
  for (const id of [242,250]) {
    const p = T.copy(records[id-1].p);
    assert.equal(p.rounds[6].pos[8],8);
    const safe = T.simulate(p);
    const dalvi = turn => turn.rows.find(r=>r.i===7);
    assert.equal(dalvi(safe.turns[6]).pressureCount,9);
    assert.equal(dalvi(safe.turns[6]).purged,false);
    assert.equal(safe.turns[7].spent,25);
    p.rounds[6].pos[8] = 16;
    const old = T.simulate(p), row = dalvi(old.turns[6]);
    assert.equal(row.pressureCount,10);
    assert.equal(row.final.filter(x=>x.source.startsWith('ET001')).length,2);
    assert.equal(row.purged,true);
    assert.equal(old.turns[7].blocked,true);
    assert.match(old.turns[7].problems.join(' '),/缺少 1 SP/);
  }
  for (const id of [277,278]) {
    const z = S.evaluate(records[id-1].p);
    for (let i of [6,7]) {
      assert(z.trace[6].dispel.rows[i].clear);
      assert.equal(z.trace[7].costs.find(c=>c.a===i).et,1);
    }
  }
});
test('湖畔須在重新召喚前使用，二號機在施放魔法革新者的下一輪出手',()=>{
  const p=T.copy(records.find(c=>c.total===45583787670).p);
  assert.equal(p.units[8].join,11);
  const v=T.simulate(p),k=prepare(p);
  assert(v.native16 && !v.errors);
  assert.deepEqual(v.turns.map(t=>t.rows.some(r=>r.i===8)),[false,false,false,false,false,true,true]);
  assert.equal(k.evaluate(k.input).total,v.total);
  p.rounds[3].hero=0;
  p.rounds[4].hero=2;
  const fail=T.simulate(p);
  assert(fail.turns[4].blocked);
  assert.match(fail.turns[4].problems.join(' '),/先前回合/);
});

test('四組配裝保留各部位的魔獸裝 24 分與主力毒蛇之手，只有一般武器與手部可調升', () => {
  const {encode,decode}=require('../tools/raid-review.cjs');
  for (const [tier,profile,expected] of [
    ['standard',{},68772423630],['weapon',{weapon:24},69279597038],
    ['gloves',{gloves:24},69279587707],['both',{weapon:24,gloves:24},69799606438]
  ]) {
    const p=equip(T.copy(records[404].p),23,profile),q=decode(encode(p));
    assert.equal(T.battle.raidTier(q),tier);
    assert.deepEqual(q.units.map(u=>u.equipment.map(e=>e.id)),records[404].p.units.map(u=>u.equipment.map(e=>e.id)));
    assert.equal(T.simulate(q).total,expected);
    for(const r of T.recorded(q).rounds) for(const [i,u] of r.gearLog.entries())
      for (const e of u.equipment) {
        const part=T.battle.items.get(e.id).part;
        const high=T.battle.items.get(e.id).fixedRef || part==='Jewelry'&&[6,7].includes(i)||part==='Gloves'&&profile.gloves||part==='Weapon'&&profile.weapon;
        assert.equal(e.ref,high?24:23);
        assert.equal(e.subs.length,3);
      }
  }
  const base=equip(T.copy(records[404].p),23,{});
  const beasts=[...T.battle.items.values()].filter(w=>w.fixedRef===24);
  for (const part of ['Armor','Helmet','Jewelry','Weapon','Gloves']) {
    const w=beasts.find(x=>x.part===part);
    assert.ok(w,part);
    const u=base.units[1], idx=u.equipment.findIndex(e=>T.battle.items.get(e.id).part===part);
    u.equipment[idx]={id:w.weaponId, main1:w.main1[0].key, main2:w.main2[0].key, subs:Array(3).fill(w.sub[0].key)};
  }
  const checked=equip(base,23,{});
  assert.equal(T.battle.raidTier(checked),'standard');
  assert(checked.units[1].equipment.every(e=>e.ref===24 && T.battle.items.get(e.id).fixedRef===24));
  assert.deepEqual(decode(encode(checked)).units[1].equipment,checked.units[1].equipment);
  checked.units[6].equipment[1]=checked.units[1].equipment[1];
  assert.throws(()=>equip(checked,23,{}),/不可用/);
  assert.throws(()=>equip(T.copy(records[404].p),23,{armor:24}));
  assert.throws(()=>equip(T.copy(records[404].p),24,{}));
});

test('二號機普攻有獨立傷害，依序在一號機之後增加連鎖',()=>{
  const p=records[211].p;
  const z=S.evaluate(p),t=z.trace.at(-1),v=T.simulate(p).turns.at(-1);
  const a=t.costs.findIndex(c=>c.a===5),b=t.costs[a+1];
  assert.equal(b.a,8);
  assert.equal(b.damage,560505);
  assert.equal(b.detail[0].before,t.costs[a].detail[0].chain);
  assert.equal(v.rows.find(r=>r.i===8).damage,b.damage);
  assert.equal(v.total,53646492153);
});

'use strict';
const T = require('../src/planner'),
  S = require('../src/sixteen'),
  B = require('../src/book');
function piece(name, sub, main1, main2) {
  const w = [...T.battle.items.values()].find((x) => x.name === name);
  return {
    id: w.weaponId,
    main1: main1 || w.main1[0].key,
    main2: main2 || w.main2[0].key,
    subs: Array.isArray(sub) ? sub : Array(3).fill(sub),
  };
}
// Beast equipment keeps its fixed refinement in every slot and profile.
function equip(p, ref = 23, profile) {
  if (profile !== undefined && (ref !== 23 || !profile ||
    Object.keys(profile).some(k=>!['weapon','gloves'].includes(k)) ||
    Object.values(profile).some(v=>![23,24].includes(v) && (!Array.isArray(v) ||
      v.some(i=>!Number.isInteger(i)||i<0||!p.units[i]||i===5||i===8) || new Set(v).size!==v.length))))
    throw Error('僅能在 23 分基準上調整武器、手部至 24 分');
  const optional=(v,i)=>Array.isArray(v) ? (v.includes(i)?24:23) : (v??ref);
  for (const [i, u] of p.units.entries()) {
    u.ref = ref;
    for (const e of u.equipment || []) {
      const w = T.battle.items.get(e.id);
      const main = [6,7].includes(i) && w.part === 'Jewelry';
      if (profile && main && w.name !== '毒蛇之手') throw Error('主輸出須穿戴毒蛇之手');
      const score = main && w.name === '毒蛇之手' ? 24 :
        w.part === 'Weapon' ? optional(profile?.weapon,i) : w.part === 'Gloves' ? optional(profile?.gloves,i) : ref;
      e.ref = e.override = w.fixedRef ?? score;
    }
  }
  const clean = T.clean(p);
  for (const u of clean.units)
    for (const e of u.equipment) {
      const item = T.battle.items.get(e.id);
      if (e.subs.length !== 3) throw Error(u.name + ' 的裝備必須有三個副詞條');
      if (
        item.wornOnly ||
        (item.fixedRef && !['芮彼泰雅', '海倫娜', '黛安娜', '葛拉娜德', '厄爾比斯'].includes(u.name))
      )
        throw Error(u.name + ' 不可用 ' + item.name);
    }
  return clean;
}
// Apply the per-carry cap at the entrance to a new search only.
// Decoding archived fights must retain the equipment of that fight.
function requireRaidSP(p) {
  if (p.initial !== 15 || p.cap !== 30 || p.regen !== 12 || p.normal !== 1 ||
      p.rounds.some(r => r.delta !== 0)) {
    throw Error('聯合戰須使用初始 15 SP、上限 30 SP、每輪回復 12 SP、普攻回復 1 SP，禁止手動調整回合 SP');
  }
}
function validateNew(p){
  requireRaidSP(p);
  const target=2*p.rounds.length-1;
  if(![13,15].includes(target)||p.rounds.some(r=>r.lockedGear)) throw Error('新方案須全程固定裝備，從 T1 至 T13 或 T15');
  if(T.battle.raidTier(p).startsWith('past')) throw Error('新方案裝備不符合 23 分基準');
  for(const i of [6,7]){
    const u=p.units[i];
    const parts=['Weapon','Jewelry','Gloves'].map(part=>u.equipment.find(e=>T.battle.items.get(e.id).part===part));
    if(parts.some(e=>!e)||parts[1].ref!==24||T.battle.items.get(parts[1].id).name!=='毒蛇之手')throw Error('主力需裝備 24 分毒蛇之手');
    if(target===15&&parts.reduce((s,e)=>s+e.ref,0)>71)throw Error(u.name+' 的 T15 武器、飾品、手部合計不得超過 71 分');
  }
  return p;
}
function equipNew(p,profile={}) {return validateNew(equip(p,23,profile))}
function start(n, ref = 23) {
  const rec = require('./ai/library.cjs').records()[n - 1],
    p = S.preset(rec.et === 1);
  // Keep beast gear on support units with no damaging skills only.
  p.units[0].equipment[4] = piece('守護的龍鱗', 'HP%');
  p.units[2].equipment = [
    piece('毀滅者之眼', 'MATK%'),
    piece('不屈的甲冑', 'CDMG'),
    piece('白色小精靈', 'MATK%', 'DEF', 'DEF'),
    piece('毒蛇之手', 'MATK%'),
    piece('守護的龍鱗', 'MATK%'),
  ];
  p.units[3].equipment[3] = piece('毒蛇之手', 'MATK%');
  p.units[3].equipment[4] = piece('守護的龍鱗', 'MATK%');
  p.units[1].training.bond = 'Helena_3';
  p.units[6].training.bond = 'Nekyndalia_2';
  p.units[7].equipment[3].subs.fill('MATK%');
  if (!rec.o.slot) {
    const u = (p.units[3] = B.preset({ name: '黎維塔' }));
    u.equipment = [
      piece('毀滅者之眼', 'HP%'),
      piece('不死黃金盔甲', 'HP%'),
      piece('死亡頭盔', 'HP%'),
      piece('黑暗玫瑰念珠', 'HP%', 'CDMG', 'HP%'),
      piece('守護的龍鱗', 'HP%'),
    ];
  }
  const ids = [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 22],
    rec.o.slot ? [20, 21] : [9, 10, 11],
    [12, 13],
    [14],
    [15, 16],
    [17, 18, 19],
  ];
  for (const [j, r] of p.rounds.entries()) {
    r.note = '';
    const x = rec.turns[j];
    if (!x) {
      r.hero = 0;
      for (const i of r.order) r.actions[i] = T.action(0);
      continue;
    }
    r.hero = x.g;
    r.order = x.order.map((c) => c[0]);
    for (const [a, k, b, pos] of x.order) {
      r.actions[a] = T.action(ids[a].indexOf(k) + 1, b);
      r.pos[a] = pos;
    }
    if (p.units[8]) {
      r.order.splice(r.order.indexOf(5) + 1, 0, 8);
      r.pos[8] = T.range(25).find((q) => !r.pos.slice(0, 8).includes(q));
      if (x.second) {
        r.pos[8] = x.second.pos;
        r.actions[8] = T.action(x.second.skill);
      }
    }
  }
  return equip(p, ref);
}

const axis = require('../src/axis');
const createRaid = require('../src/archive/water-001/search');
const fs = require('node:fs');
function mage(p, n = 2, f = 1) {
  if (n) p.units[6].equipment[1] = piece('業火長袍', 'MATK%');
  if (n === 2) p.units[6].equipment[2] = piece('太陽霞光', 'MATK%');
  if (f) p.units[7].equipment[1] = piece('業火長袍', 'MATK%');
  return equip(p, p.units[0].ref);
}
function prepare(p, { strict = true } = {}) {
  if (strict !== true) throw Error('搜尋只允許依當回合可用 SP 出招');
  requireRaidSP(p);
  const solo = p.units.length === 8,
    slot = Math.max(0, p.units.findIndex((u) => u.name === '葛拉娜德'));
  const m = createRaid(axis.params, slot, false, solo, p.units[3].name === '魯', {
    catalog: T.battle.raid,
    support: ['黎維塔', '葛拉娜德', '魯', '萊維亞', '奧利維爾', '奧爾施塔因', '夜櫻', '詠', '日影'].includes(p.units[3].name) ? '' : p.units[3].name,
    wind4: p.units[4].name === '貝那卡',
    tyr: Math.max(0,p.units.findIndex(u=>u.name==='提爾')),
    yomi: Math.max(0,p.units.findIndex(u=>u.name==='詠')),
    hikage: Math.max(0,p.units.findIndex(u=>u.name==='日影')),
    yozakura: Math.max(0,p.units.findIndex(u=>u.name==='夜櫻')),
    olivier: Math.max(0,p.units.findIndex(u=>u.name==='奧利維爾')),
    olstein: Math.max(0,p.units.findIndex(u=>u.name==='奧爾施塔因')),
    levia: Math.max(0,p.units.findIndex(u => u.name === '萊維亞')),
    celia: p.units[4].name === '西利亞',
  });
  const loadouts = p.rounds.map((r) =>
    T.battle.snapshot(p, r).map(({ panel: q }, i) => ({
      stat: q.atk,
      cr: q.rate,
      cd: q.crit,
      prop: q.prop,
      hp: q.hp,
      def: q.def,
      element: T.battle.waterElement(p.units[i].attribute),
    }))
  );
  // Under the contract the sole target is dispelled before damage. If the
  // hit exceeds even full HP we can discard this branch without a replay.
  const contract=p.rounds[1];
  const bait=contract?.clear===1 && contract.incoming===T.battle.raid.calibration.contract &&
    contract.incomingType==='物';
  const glacia=p.units[4].name==='克蕾西亞';
  const aliveMasks = p.rounds.map((_, j) => (solo || 2*j+1 < p.units[8].join ? 255 : 511));
  const run = m.createEvaluator({
    ...axis.opts,
    hp: p.hp,
    allCrit: p.allCrit,
    secondJoin: p.units[8]?.join,
    pressureThreshold: T.battle.raid.calibration.clear,
    requireSummon: 0, // Charge, lifetime and cooldown are still enforced.
    slot,
    endOnAlly: p.rounds.length === 7,
    node3: p.units[2].skills[2].fx.length > 0,
    loadouts,
    // Filter only known physical hits. Other parties still use the full replay.
    glaciaHits: p.units[4].name === '克蕾西亞' && ['黎維塔', '葛拉娜德'].includes(p.units[3].name)
      ? p.rounds.map(r => r.incomingType === '物' ? { area: r.area, damage: r.incoming } : null)
      : null,
    aliveMasks,
    lab: false,
    markAfterFirstHit: true,
    selfAura: true,
  });
  const input = p.rounds.map((r) => ({
    p: r.pos.slice(),
    o: r.order.filter((a) => a !== 8),
    a: r.actions.map(({ id, b }, i) => (i === 8 ? id : 4 * m.types[i][id] + b)),
    g: r.hero,
  }));
  function restore(rows) {
    const q = T.copy(p);
    for (const [j, x] of rows.entries()) {
      const r = q.rounds[j];
      r.pos = x.p.slice();
      r.order = x.o.slice();
      r.hero = x.g;
      if (!solo) r.order.splice(r.order.indexOf(5) + 1, 0, 8);
      r.actions = x.a.map((k, i) =>
        i === 8 ? T.action(k) : T.action(m.types[i].indexOf(k >> 2), k & 3)
      );
    }
    return T.clean(q);
  }
  const seq = new Array(11 * p.rounds.length);
  const base = m.boards.length,
    offset = m.orders.length;
  function evaluate(rows, log = false) {
    for (let j = 0; j < rows.length; j++) {
      const { a, p, o, g } = rows[j],
        k = j * 11;
      for (let i = 0; i < 8; i++) seq[k + i] = a[i];
      m.orders[j + offset] = [o, o];
      const second = !solo && (aliveMasks[j] & 256) ? { pos: p[8], skill: a[8], mask: 0 } : null;
      let covered = 0,
        amplified = 0;
      for (let i = 0; i < 8; i++) {
        if (m.near(p[0], p[i])) covered |= 1 << i;
        if (i === 5 || m.diagonal(p[5], p[i])) amplified |= 1 << i;
        if (second && m.diagonal(p[8], p[i])) second.mask |= 1 << i;
      }
      m.boards[j + base] = { p: p.slice(0, 8), covered, amplified, second };
      seq[k + 8] = j + offset;
      seq[k + 9] = j + base;
      seq[k + 10] = g;
    }
    // A strict prefix is used only to reject already illegal actions. Never
    // let the unused tail inherit decisions from a previous evaluation.
    seq.length = rows.length * 11;
    const z=run(seq,log);
    if(z && bait && rows.length>1 && !z.invalid && (!z.death||z.death>4)){
      const board=rows[1].p;
      const actor=glacia && contract.area.includes(board[4]) ? 4 :
        (slot===3 || slot===4) && rows[1].a[slot]===84 && contract.area.includes(board[slot]) ? slot : -1;
      if(actor>=0 && board.slice(0,8).filter(pos=>contract.area.includes(pos)).length===1){
        const u=loadouts[1][actor];
        const raw=glacia && actor===4 && board[4]===12 ? T.battle.raid.calibration.contractSoloC3 : contract.incoming;
        const hit=T.battle.floor(raw*(1-Math.min(90,u.def)/100)*u.element.incoming);
        if(hit>=u.hp) z.death=4;
      }
    }
    return z;
  }
  return { m, input, restore, evaluate, loadouts };
}
function search(p, target, iterations, seed, file) {
  p = T.copy(p);
  p.rounds = p.rounds.slice(0, (target + 1) / 2);
  if (
    ![13, 15].includes(target) ||
    p.rounds.length !== (target + 1) / 2 ||
    !Number.isSafeInteger(iterations) ||
    iterations < 1
  )
    throw Error('排軸長度或搜尋次數錯誤');
  const stats = { iterations, invalid: 0, sp: 0, dead: 0, checked: 0, rejected: 0 };
  const { m, input, restore, evaluate } = prepare(p);
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const rand = (n) => Math.floor(random() * n);
  const short = target === 13;
  function mutate(rows) {
    const j = rand(target === 13 ? 7 : 8);
    const r = (rows[j] = { ...rows[j] });
    const t = rand(100);
    if (t < 4 && (j === 4 || j === 5)) {
      if (r.g === 1 || r.g === 4) r.g = r.g === 1 ? 4 : 1;
      else {
        const other = 9 - j;
        rows[other] = { ...rows[other] };
        [r.g, rows[other].g] = [rows[other].g, r.g];
      }
    } else if (t < 53) {
      const a = rand(j < 6 ? 8 : r.p.length);
      r.p = m.relocate(r.p, a, rand(2) ? rand(25) : r.p[rand(j < 6 ? 8 : r.p.length)]);
    } else if (t < 69) {
      r.o = r.o.slice();
      r.o.splice(rand(8), 0, r.o.splice(rand(8), 1)[0]);
    } else {
      const i = rand(j < 6 ? 8 : r.a.length);
      r.a = r.a.slice();
      if (i === 8) {
        r.a[8] ^= 1;
        return;
      }
      const list = m.types[i],
        k = t < 85 ? r.a[i] >> 2 : list[rand(list.length)];
      r.a[i] = 4 * k + rand(m.cap(k, axis.opts) + 1);
    }
  }
  let record = 0,
    best = input,
    bestScore = -Infinity;
  const rejected = new Set();
  for (let step = 0; step < iterations;) {
    let current = step && rand(5) ? best : input,
      score = -Infinity;
    const scale = [0.02, 0.07, 0.2, 0.45][rand(4)];
    for (let l = 0; l < 2200 && step < iterations; l++, step++) {
      const rows = current.slice();
      if (l) {
        mutate(rows);
        if (!rand(5)) mutate(rows);
      }
      const z = evaluate(rows);
      if (!z) {
        stats.invalid++;
        continue;
      }
      if (z.death && z.death <= target) {
        stats.dead++;
        continue;
      }
      if (z.debt) { stats.sp++; continue; }
      const total = short ? z.d13 : z.total;
      let value = total / 1e9;
      if (!short && z.broken !== 14)
        value = 30 + Math.min(49.049, z.d13 / 1e9) + (z.d10 > p.hp / 2 ? 2 : 0);
      if (z.kill && z.kill !== target) value -= 30;
      if (value > bestScore) {
        bestScore = value;
        best = rows;
      }
      if (value >= score || random() < Math.exp((value - score) / (scale * (1 - l / 2200)))) {
        score = value;
        current = rows;
      }
      if (z.debt || total <= record || (z.kill && z.kill !== target) || (!short && !z.kill)) continue;
      const key =
        total +
        '|' +
        rows
          .slice(0, -1)
          .map((r) => r.p.join(','))
          .join('/');
      if (rejected.has(key)) continue;
      stats.checked++;
      const q = restore(rows),
        v = T.simulate(q);
      if (
        !v.native16 ||
        v.errors ||
        v.turns[(target - 1) / 2].total - v.turns[(target - 1) / 2].secondTick !== total ||
        v.turns.slice(0, (target - 1) / 2).some((t) => t.rows.some((x) => !x.hp))
      ) {
        stats.rejected++;
        rejected.add(key);
        continue;
      }
      record = total;
      const hit = v.kill === target && (short || record > require('./ai/library.cjs').benchmark());
      const result = { step, record, kill: v.kill, p: q };
      if (hit) {
        const saved = T.recorded(q),
          replay = T.simulate(T.clean(JSON.parse(JSON.stringify(saved))));
        if (!replay.native16 || replay.kill !== target || replay.total !== v.total || replay.errors)
          throw Error('重播不一致');
        fs.writeFileSync(file + '.' + record + '.json', JSON.stringify({ ...result, p: saved }));
      }
      fs.writeFileSync(file, JSON.stringify(result));
      if (step % 100 === 0 || v.kill === target) console.log(step, record, v.kill);
    }
  }
  console.log({ record, ...stats });
  return { record, ...stats };
}
module.exports = { T, S, B, piece, start, equip, equipNew, validateNew, mage, prepare, search };
if (require.main === module) {
  const [n, ref, it, seed, file, source] = process.argv.slice(2);
  if (![13, 14, 15, 16].includes(+n) || ![23, 24].includes(+ref) || !Number.isInteger(+seed) || !file)
    throw Error('請指定種子排軸 13～16、煉製 23 或 24、嘗試次數、亂數種子與輸出路徑');
  const short = +n === 15 || +n === 14;
  let p = source ? JSON.parse(fs.readFileSync(source)).p : start(+n, +ref);
  if (!source && short) {
    p = mage(p, 2, 1);
    p.units[7].equipment[3].subs[0] = 'MATK';
  }
  if (!source && +n === 16) p = require('./raid-trials.cjs').trial(16, +ref, 'tuned');
  search(equip(p, +ref), short ? 13 : 15, +it, +seed, file);
}

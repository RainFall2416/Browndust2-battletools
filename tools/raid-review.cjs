'use strict';
const fs = require('node:fs');
const { T, B, S, prepare, equip, validateNew } = require('./raid-search.cjs');
function encode(p) {
  const units = p.units.map((u, i) => [
    u.name,
    u.training?.bond ?? '',
    u.equipment.map((e) => [e.id, e.main1, e.main2, ...e.subs]),
  ]);
  const turns = p.rounds.map((r) => [r.hero, r.pos, r.order, r.actions.map((a) => 4 * a.id + a.b)]);
  const profile = {};
  if (p.units[0].ref === 23) for (const [part, key] of [['Weapon','weapon'],['Gloves','gloves']]) {
    const pieces=p.units.flatMap((u,i)=>u.equipment.filter(e=>{
      const item=T.battle.items.get(e.id);
      return item.part===part&&!item.fixedRef;
    }).map(e=>({i,ref:e.ref})));
    const raised=pieces.filter(v=>v.ref===24).map(v=>v.i);
    if(raised.length)profile[key]=raised.length===pieces.length?24:raised;
  }
  return { ref: p.units[0].ref, ...(Object.keys(profile).length ? { profile } : {}), ...(p.allCrit === false ? {allCrit:false} : {}), shield: !!p.units[2].skills[2].fx.length, units, turns };
}
function decode(row) {
  const p = S.preset(row.units.length === 8);
  p.allCrit = row.allCrit !== false;
  for (const [i, [name, bond, gear]] of row.units.entries()) {
    if (i === 5 || i === 8) continue;
    const u = (p.units[i] = B.preset({ name }));
    const bonus = T.battle.raid.collection;
    u.training = { bond, hp: bonus.hp, atk: u.atkType === '魔' ? bonus.matk : bonus.atk, rate: bonus.rate };
    u.prop = bonus.prop;
    if (gear.length !== 5 || !T.battle.characters.get(name).costumes.some((c) => c.costumeId === bond))
      throw Error('缺少裝備或羈絆 ' + name);
    u.equipment = gear.map(([id, main1, main2, ...subs]) => ({ id, main1, main2, subs }));
  }
  S.summonShield(p.units[2].skills[2], row.shield);
  p.rounds = row.turns.map(([hero, pos, order, acts], j) => ({
    ...p.rounds[j],
    hero,
    pos: [...pos],
    order: [...order],
    note: '',
    actions: acts.map((v) => T.action(v >> 2, v & 3)),
  }));
  // The template assumes a T13 arrival. Set the actual arrival before
  // cleaning so deployET doesn't assign a default over a saved basic attack.
  if (p.units[8]?.autoET) {
    const cast = p.rounds.findIndex(r=>p.units[2].skills[r.actions[2].id-1]?.skinId==='Diana_3');
    if (cast>=0) p.units[8].join=2*cast+3;
  }
  return equip(p, row.ref, row.profile);
}
function review(input) {
  const raw = T.clean(input.p);
  const row = encode(raw),
    p = decode(row),
    v = T.simulate(p);
  const ref = input.total ?? input.info?.total ?? input.best;
  if (raw.units[8]?.join!==p.units[8]?.join || JSON.stringify(row.turns)!==JSON.stringify(encode(p).turns))
    throw Error('重建後的登場時機、技能、爆發、位置或行動順序不一致');
  if (
    ![23, 24].includes(row.ref) ||
    ![7, 8].includes(row.turns.length) ||
    !v.native16 ||
    v.errors ||
    v.total !== ref ||
    (row.turns.length === 7 && v.turns.at(-1).secondTick) ||
    v.turns.some((t) => t.blocked || t.start < t.spent || t.start > 30 || t.end > 30 || t.end < 0 || t.arrival?.hp===0 || t.rows.some((r) => !r.hp))
  )
    throw Error(JSON.stringify({ ref, total: v.total, native: v.native16, errors: v.errors }));
  for (const [j, r] of raw.rounds.entries()) {
    const panels = (q) =>
      T.battle
        .snapshot(q, q.rounds[j])
        .filter((_, i) => i !== 5 && i !== 8)
        .map((u) => [u.name, u.panel, u.equipment.map((e) => [e.id, e.ref, e.main1, e.main2, ...e.subs])]);
    if (JSON.stringify(panels(raw)) !== JSON.stringify(panels(p)))
      throw Error('來源裝備或面板與重建資料不一致');
  }
  const m = prepare(p, { strict: true }),
    z = m.evaluate(m.input, true);
  if (!z || z.debt || z.death || z.openingGauge < 1000 || z.total !== v.total)
    throw Error('篩選引擎重算不一致');
  const saved = T.recorded(p);
  const imported = T.clean(JSON.parse(JSON.stringify(saved)));
  const replay = T.simulate(imported);
  const logs = (q) => q.rounds.map(({gearLog,combatLog}) => [gearLog, combatLog]);
  if (JSON.stringify(logs(saved)) !== JSON.stringify(logs(T.recorded(imported))))
    throw Error('每輪裝備、增益、護盾、生命或傷害紀錄不一致');
  if (
    !replay.native16 ||
    replay.errors ||
    replay.kill !== v.kill ||
    replay.turns.some((t, j) =>
      ['start', 'spent', 'end', 'total', 'roundDamage'].some((k) => t[k] !== v.turns[j][k])
    )
  )
    throw Error('逐輪結果不符');
  const total = v.total - v.turns.at(-1).secondTick;
  if (
    v.kill &&
    (v.kill !== 15 || row.turns.length !== 8 || total > require('./ai/library.cjs').benchmark())
  )
    throw Error('成功結果請另存歷代排軸館');
  if (input.ally !== undefined && total !== input.ally) throw Error('我方結算值不符');
  return { ...row, total };
}
function register(list) {
  const rows = [];
  const key = (p) => JSON.stringify(encode(p));
  const seen = new Set(require('./ai/library.cjs').seeds().map((c) => key(c.p)));
  for (const [file, title, note] of list) {
    const candidate = JSON.parse(fs.readFileSync(file, 'utf8'));
    validateNew(candidate.p);
    const row = review(candidate);
    const id = key(decode(row));
    if (seen.has(id)) {
      console.log('略過重複', file);
      continue;
    }
    seen.add(id);
    const label = (row.units.length === 8 ? '單' : '雙') + ' ET · ' + title;
    const grade=T.battle.tierNames[T.battle.carryTier(candidate.p)];
    if (('T13 · ' + grade + ' · ' + label).length > 40) throw Error('匯出名稱過長 · ' + label);
    rows.push({ title: label, note, rule:'carry71', ...row });
    console.log(file, row.total);
  }
  return require('./ai/library.cjs').register(rows);
}
module.exports = { encode, decode, review, register };

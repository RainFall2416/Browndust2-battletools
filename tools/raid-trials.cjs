'use strict';
const { T, S, B, piece, start, equip, mage } = require('./raid-search.cjs');
const record15 = require('./ai/library.cjs').benchmark();
function red(p) {
  let u = (p.units[3] = B.preset({ name: '魯' }));
  u.training = { bond: 'Rou_2', hp: 80, atk: 80, rate: 50 };
  u.prop = 50;
  u.equipment = [
    piece('雷霆槌子', 'HP%'),
    piece('不死黃金盔甲', 'HP%'),
    piece('死亡頭盔', 'HP%'),
    piece('魅惑之眼', 'HP%'),
    piece('主神的威嚴', 'HP%'),
  ];
  for (let [j, r] of p.rounds.entries()) r.actions[3] = T.action(j === 1 || j === 4 ? 1 : 0);
  p.rounds[4].actions[6].b = 2;
  p.rounds[5].actions[4] = T.action(0);
  return equip(p, p.units[0].ref);
}
function trial(n, ref, variant) {
  if (/^helmet[013]$/.test(variant)) {
    const p = trial(16, ref, 'glacia');
    const count = Number(variant.at(-1));
    p.units[4].equipment[2].subs = Array(count)
      .fill('DEF')
      .concat(Array(3 - count).fill('CDMG'));
    return equip(p, ref);
  }
  if (variant === 'glacia') {
    const p = trial(16, ref, 'tuned');
    p.units[4].equipment.splice(
      1,
      3,
      piece('業火長袍', 'MATK%'),
      piece('殺戮頭盔', ['DEF', 'DEF', 'CDMG']),
      piece('魅惑之眼', 'MATK%')
    );
    return equip(p, ref);
  }
  if (variant === 'support' || variant === 'soloSupport') {
    const p = trial(15, ref, 'mixed');
    const magic = (name) => piece(name, 'MATK%');
    p.rounds[5].pos = [7, 6, 10, 8, 12, 17, 13, 11, 0];
    p.units[2].equipment.splice(
      0,
      3,
      magic('魔王的禁書'),
      magic('業火長袍'),
      piece('白色小精靈', 'MATK%', 'DEF', 'HP%')
    );
    p.units[3].equipment[1] = piece('海神鱗片', 'HP%');
    p.units[3].equipment[3].main2 = 'HP';
    p.units[4].equipment = [
      piece('冰霜女王', 'MATK%', 'MATK', 'MATK'),
      magic('業火長袍'),
      magic('銀河王冠'),
      magic('毒蛇之手'),
      magic('守護的龍鱗'),
    ];
    if (variant === 'soloSupport') {
      p.units.pop();
      p.rounds[5].actions[2] = T.action(0);
      for (const r of p.rounds) {
        r.actions.pop();
        r.pos.pop();
        r.order = r.order.filter((i) => i !== 8);
      }
    }
    return equip(p, ref);
  }
  if (variant === 'resilient') {
    const p = trial(16, ref, 'tuned');
    p.units[6].equipment[1] = piece('不死黃金盔甲', ['DEF', 'DEF', ref === 23 ? 'DEF' : 'CDMG']);
    if (ref === 23) p.rounds[5].hero = 4;
    else {
      p.rounds[5].pos = [9, 4, 10, 20, 14, 17, 13, 11, 0];
      p.rounds[5].actions[6].b = 1;
      p.rounds[6].actions[6].b = 2;
    }
    return equip(p, ref);
  }
  if (variant === 'hotelPercent') {
    const p = trial(16, ref, 'hotel');
    p.units[7].equipment[3].subs.fill('MATK%');
    p.rounds[1].pos = [17, 3, 21, 1, 12, 7, 13, 11, 0];
    if (ref === 23) {
      p.rounds[5].actions[6].b = 2;
      p.rounds[7].actions[6].b = 1;
    }
    return equip(p, ref);
  }
  if (variant === 'hotel') {
    const p = trial(16, ref, 'tuned');
    p.units[7].equipment[1] = piece('業火長袍', 'MATK%');
    p.units[7].equipment[3].subs[0] = 'MATK';
    p.units[1] = start(15, ref).units[1];
    p.rounds[5].actions[1].b = 3;
    p.rounds[5].actions[6].b = 1;
    return equip(p, ref);
  }
  if (variant === 'swap4' || variant === 'swap1') {
    const slot = Number(variant.at(-1));
    const p = trial(15, ref, 'mixed'),
      q = trial(16, ref, 'tuned');
    p.units[slot] = q.units[3];
    if (slot === 1) for (const i of [6, 7]) p.units[i] = q.units[i];
    S.summonShield(p.units[2].skills[2], false);
    const turns = require('./raid-variants.cjs')[slot + '-' + ref];
    for (const [j, [pos, hero, a, order]] of turns.entries())
      Object.assign(p.rounds[j], {
        pos: pos.slice(),
        hero,
        actions: a.map(([id, b]) => T.action(id, b)),
        order: order.slice(),
      });
    return equip(p, ref);
  }
  let p = start(n, ref);
  const short = n === 14 || n === 15;
  if (short) {
    p.rounds.pop();
    p = mage(p, variant === 'physical' ? 0 : 2, variant === 'physical' ? 0 : 1);
    if (variant !== 'physical') p.units[7].equipment[3].subs[0] = 'MATK';
    if (variant === 'fragile') p.units[6].equipment[2] = piece('銀河王冠', 'MATK%');
  }
  if (variant === 'rou') p = red(p);
  if (variant === 'wave') p.rounds[5].hero = 4;
  if (n === 16) {
    p.units[0].equipment = [
      piece('毀滅者之眼', 'MATK%'),
      piece('不屈的甲冑', 'CDMG'),
      piece('殺戮頭盔', 'CDMG'),
      piece('毒蛇之手', 'MATK%'),
      piece('守護的龍鱗', 'MATK%'),
    ];
    if (['shieldOff', 'tuned', 'exposed'].includes(variant)) S.summonShield(p.units[2].skills[2], false);
    else p.rounds[5].actions[6].b = 1;
    if (variant === 'tuned' || variant === 'exposed') {
      if (variant === 'exposed') p.rounds[5].pos[0] = 9;
      const magic = (name) => piece(name, 'MATK%'),
        crit = (name) => piece(name, 'CDMG');
      p.units[1].training.bond = 'Helena_2';
      p.units[1].equipment = [
        crit('毀滅者之眼'),
        crit('不屈的甲冑'),
        piece('頂尖偶像', 'MATK%', 'DEF', 'DEF'),
        magic('毒蛇之手'),
        piece('守護的龍鱗', ['CDMG', 'MATK%', 'MATK%']),
      ];
      p.units[2].equipment[0] = magic('魔王的禁書');
      p.units[3].training.bond = 'Granadair_1';
      p.units[3].equipment = [
        magic('魔王的禁書'),
        piece('葛洛堤女王', 'MATK%', 'DEF', 'DEF'),
        crit('殺戮頭盔'),
        magic('毒蛇之手'),
        magic('守護的龍鱗'),
      ];
      p.units[4].equipment[0].main2 = 'MATK';
      p.units[4].equipment[3] = magic('毒蛇之手');
      p.units[4].equipment[4] = magic('守護的龍鱗');
    }
  }
  return equip(p, ref);
}
const cases = [
  [15, 23, 'physical', '雙 ET · 保留物防', '雙輸出保留物防甲，先檢查生存和傷害基準。'],
  [
    15,
    23,
    'fragile',
    '雙 ET · 兩件生命百分比',
    '涅肯達莉亞用業火長袍與銀河王冠，檢查 T12 的傷害是否超過生命上限。',
  ],
  [14, 23, 'mixed', '單 ET · 黎維塔', '用溫泉管理者提高連鎖傷害，T11 由蘭斯洛特重置冷卻。'],
  [
    15,
    23,
    'mixed',
    '雙 ET · 固定生命搭配生命百分比',
    '涅肯達莉亞改用業火長袍與太陽霞光。達非用業火長袍及千年簪，毒蛇之手有一條固定魔攻。',
  ],
  [
    16,
    23,
    'sp',
    '雙 ET · 保留減費',
    '調低芮彼泰雅的最大生命，讓純白護盾耗盡。T11 殘破木乃伊改用爆發 1，保留末輪 SP。',
  ],
  [13, 23, 'single', '單 ET · 葛拉娜德', '沿用第 13 套站位，測試 23 分配裝對 T15 溢傷的影響。'],
  [16, 24, 'sp', '雙 ET · 提高裝備分數', '保留減費及 T11 爆發 1，對照全 24 分的破防與溢傷。'],
  [15, 24, 'mixed', '雙 ET · 提高裝備分數', '與 23 分的固定生命混搭方案相同，僅在排軸器調高裝備分數。'],
  [
    15,
    24,
    'wave',
    '雙 ET · 狂潮短軸',
    'T11 改用九段狂潮。提前增加連鎖，T13 詭計戀人少了輝煌武技的出血。',
  ],
  [16, 23, 'wave', '雙 ET · 狂潮破防', 'T11 用狂潮提高連鎖，核對 T13 破防與 T15 引爆。'],
  [
    16,
    23,
    'shieldOff',
    '雙 ET · 停用防護罩',
    '只停用黛安娜魔法革新者的防護罩。兩個減費節點保留，T11 殘破木乃伊可提高到爆發 2。',
  ],
  [
    16,
    24,
    'shieldOff',
    '雙 ET · 停用防護罩',
    '只停用黛安娜魔法革新者的防護罩，保留兩個減費節點。對照 23 分版。',
  ],
  [
    16,
    24,
    'exposed',
    '雙 ET · 海倫娜失去護盾',
    '停用魔法革新者的防護罩，T11 芮彼泰雅在 B5。海倫娜留在 D5，離開純白的祝福範圍，T12 倒下。調整輔助面板方案將芮彼泰雅移回 D4。',
  ],
  [
    15,
    23,
    'rou',
    '雙 ET · 小紅帽魯',
    '魯取代黎維塔，T3 和 T9 使用小紅帽，T9 殘破木乃伊爆發 2，T11 克蕾西亞改普攻回收 SP。',
  ],
  [
    16,
    23,
    'tuned',
    '雙 ET · 調整輔助面板',
    '停用魔法革新者防護罩並保持 T11 芮彼泰雅在 D4。保留主輸出的物防裝和 24 分毒蛇之手。',
  ],
  [
    16,
    24,
    'tuned',
    '雙 ET · 調整輔助面板',
    '停用黛安娜魔法革新者的防護罩。調整海倫娜、黛安娜、葛拉娜德與克蕾西亞的裝備和羈絆，保留主輸出裝備。',
  ],
  ...[23, 24].map((ref) => [
    16,
    ref,
    'hotel',
    '雙 ET · 客棧護盾搭配魔防甲',
    '達非穿業火長袍，毒蛇之手留一條固定魔攻。海倫娜改用客棧暖陽羈絆，T11 客棧暖陽爆發 3，殘破木乃伊降到爆發 1。',
  ]),
  ...[23, 24].map((ref) => [
    15,
    ref,
    'swap4',
    '雙 ET · 葛拉娜德替換克蕾西亞',
    '保留黎維塔及海倫娜，利用葛洛堤女王和淨化巫女增傷。兩名主輸出換魔防生命甲，T11 使用阿隆戴特的狂潮。',
  ]),
  ...[23, 24].map((ref) => [
    15,
    ref,
    'swap1',
    '雙 ET · 葛拉娜德替換海倫娜',
    '保留克蕾西亞和黎維塔。兩名主輸出保留物防甲，檢查失去客棧暖陽及 B 級偶像後的傷害。',
  ]),
  ...[23, 24].map((ref) => [
    16,
    ref,
    'resilient',
    '雙 ET · 涅肯達莉亞生命甲',
    ref === 23
      ? '不死黃金盔甲搭配三條物防，T11 施放阿隆戴特的狂潮。'
      : '不死黃金盔甲搭配兩條物防及一條致命傷害，T11 殘破木乃伊爆發 1，T13 致命之眼爆發 2。',
  ]),
  ...[23, 24].map((ref) => [
    16,
    ref,
    'hotelPercent',
    '雙 ET · 達非百分比魔攻',
    '達非改穿業火長袍，毒蛇之手三條魔法力百分比。調整 T3 站位及 T11 客棧暖陽爆發 3。' +
      (ref === 23 ? 'T15 殘破木乃伊爆發 1。' : 'T11 殘破木乃伊爆發 1。'),
  ]),
  ...[23, 24].map((ref) => [
    15,
    ref,
    'soloSupport',
    '單 ET · 輔助改配魔防生命甲',
    '黛安娜和克蕾西亞換魔防生命裝，提高魔法力。黎維塔改配固定生命，T11 黛安娜普攻。',
  ]),
  ...[23, 24].map((ref) => [
    15,
    ref,
    'support',
    '雙 ET · 輔助改配魔防生命甲',
    '黛安娜和克蕾西亞換魔防生命裝，提高魔法力。黎維塔改配固定生命，T11 黛安娜召喚二號機。',
  ]),
  ...[23, 24].map((ref) => [
    16,
    ref,
    'glacia',
    '雙 ET · 克蕾西亞混搭物防及魔防',
    '克蕾西亞穿業火長袍、殺戮頭盔與魅惑之眼。頭盔留兩條物防及一條致命傷害，其他部位均三條魔法力百分比。保留 T11 純白的祝福，檢查 T12 生存。' +
      (ref === 24
        ? '與歷史第 16 套對照，致命之眼的增傷改於首擊後生效，T5、T9、T13 合計減少 24,292,448。T15 結算增加一筆蘭斯洛特出血 432,000，合計少 23,860,448。'
        : ''),
  ]),
  ...[0, 1, 3].flatMap((count) =>
    [23, 24].map((ref) => [
      16,
      ref,
      'helmet' + count,
      '雙 ET · 克蕾西亞頭盔 ' + count + ' 條物防',
      '對照 F31、F32，殺戮頭盔的三條副詞條改為 ' +
        count +
        ' 條物防、' +
        (3 - count) +
        ' 條致命傷害。' +
        (count < 2
          ? 'T12 克蕾西亞倒下，T15 無法施放天守繼承者。'
          : 'T12 存活，對照兩條物防的傷害差距。'),
    ])
  ),
];
function verify(input, title, note, rule) {
  const p = T.clean(input),
    target = p.rounds.length * 2 - 1;
  const tier = rule==='carry71' ? T.battle.carryTier(p) : T.battle.raidTier(p);
  const score = rule==='carry71' || ['weapon','gloves','both'].includes(tier) ? T.battle.tierNames[tier] : p.units[0].ref + ' 分';
  p.name = 'T' + target + ' · ' + score + ' · ' + title;
  const v = T.simulate(p);
  if (!v.native16 || v.errors || v.turns.some((t) => t.blocked)) throw Error('未完整執行 ' + title);
  const total = v.total - v.turns.at(-1).secondTick;
  const needed = target === 13 ? p.hp : record15 + 1;
  const saved = T.recorded(p),
    again = T.simulate(T.clean(JSON.parse(JSON.stringify(saved))));
  if (again.total !== v.total || again.kill !== v.kill || !again.native16 || again.errors)
    throw Error('重播不一致');
  if (v.kill === target && total >= needed) throw Error('新紀錄須另存成功歷史');
  return {
    p,
    title,
    note,
    target,
    total,
    needed,
    kill: v.kill,
    damage: v.turns.map((t) => t.roundDamage),
  };
}
function failures(append = false) {
  const { decode } = require('./raid-review.cjs');
  const original = append ? require('./ai/library.cjs').seeds() :
    cases.map(([n, ref, variant, title, note]) => verify(trial(n, ref, variant), title, note));
  const offset=original.length-cases.length,rows=require('./ai/library.cjs').lineups();
  if(offset<0||offset>rows.length)throw Error('封存紀錄數量不符');
  return original.concat(
    rows.slice(offset).map((row) => {
      const plan=decode(row);
      if (row.rule==='carry71') require('./raid-search.cjs').validateNew(plan);
      const entry = verify(plan, row.title, row.note, row.rule);
      if (row.rule) entry.rule=row.rule;
      if (row.profile) entry.profile = row.profile;
      if (entry.total !== row.total) throw Error('重建傷害不一致 ' + row.title);
      return entry;
    })
  );
}
if (require.main === module) {
  const rows=failures();
  require('node:assert/strict').deepEqual(JSON.parse(JSON.stringify(rows)),require('./ai/library.cjs').seeds());
  console.log(JSON.stringify({verified:rows.length}));
}
module.exports = { trial, verify, failures };

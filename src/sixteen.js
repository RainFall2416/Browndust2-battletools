'use strict';
const SolverSixteen = ((T, D, B, axis, createRaid) => {
  const ids = [[1, 2, 3], [4, 5, 6], [7, 8, 22], [20, 21], [12, 13], [14], [15, 16], [17, 18, 19]];
  const names = ['芮彼泰雅', '海倫娜', '黛安娜', '葛拉娜德', '克蕾西亞', 'ET001', '涅肯達莉亞', '達非'];
  const variants = new Map();
  const substitutes = {
    厄爾比斯: [24], 貝那卡: [25, 26, 27], 泰瑞絲: [31], 莎美: [32], 艾尼爾: [33], 女神官: [43],
  };
  function roster(liberta, rou, slot, support, celia, levia, olivier, olstein, wind4, tyr, yozakura, yomi, hikage) {
    const team = names.slice(), codes = ids.slice();
    if (liberta) {
      team[3] = '黎維塔';
      codes[3] = [9, 10, 11];
    }
    if (slot === 1 || slot === 4) {
      team[slot] = names[3];
      codes[slot] = ids[3];
    }
    if (support) {
      team[3] = support;
      codes[3] = substitutes[support];
    }
    if (wind4) { team[4] = '貝那卡'; codes[4] = [25,26]; }
    if (tyr) { team[tyr] = '提爾'; codes[tyr] = [39]; }
    if (yomi) { team[yomi] = '詠'; codes[yomi] = [41]; }
    if (hikage) { team[hikage] = '日影'; codes[hikage] = [42]; }
    if (yozakura) { team[yozakura] = '夜櫻'; codes[yozakura] = [40]; }
    if (olivier) {
      team[olivier] = '奧利維爾';
      codes[olivier] = [35,36];
    }
    if (olstein) {
      team[olstein] = '奧爾施塔因';
      codes[olstein] = [38];
    }
    if (levia) {
      team[levia] = '萊維亞';
      codes[levia] = [34];
    }
    if (celia) {
      team[4] = '西利亞';
      codes[4] = [28, 29, 30];
    }
    if (rou) {
      team[3] = '魯';
      codes[3] = [23];
    }
    return { team, codes, skills: team.map((name, i) => B.preset(i === 5 ? D.roster[i] : { name }).skills) };
  }
  function preset(solo = false) {
    const p = T.battle.waterRaid(
      T.create(
        'guild',
        names.map((name, i) => B.preset(i === 5 ? D.roster[i] : { name }))
      )
    );
    Object.assign(p.units[5], T.battle.snapshot(p, p.rounds[0])[2].panel);
    p.name = solo ? '單 ET · 客棧暖陽 · 水之統治者 Lv.15' : '第 16 套 · 雙 ET · 97 層終爆';
    if (solo) p.units[1].training.bond = 'Helena_3';
    const rounds = solo ? [axis.rounds[0], ...axis.soloRounds] : axis.rounds;
    p.route16 = true;
    for (const [j, input] of rounds.entries()) {
      const r = p.rounds[j];
      r.order = input.order.map((x) => x[0]);
      r.hero = input.hero;
      for (const [i, k, b, pos] of input.order) {
        r.pos[i] = pos;
        r.actions[i] = T.action(k ? ids[i].indexOf(k) + 1 : 0, b);
      }
      r.note = [
        '先發召喚 ET001，登場費 3 SP。',
        '克蕾西亞在 C3 承受攻擊，涅肯達莉亞移到 C4。',
        '',
        '蘭斯洛特首次行動。',
        '',
        solo ? '黛安娜站 C1，葛拉娜德站 C5，避免剩餘護盾使黛安娜的十字光環被驅散。' : '魔法革新者召喚二號機。',
        solo ? '確認首領剩餘生命是否降至 30% 以下。' : '二號機首次行動。',
        '',
      ][j];
    }
    const plan = T.clean(p);
    for (const [j, { second }] of rounds.entries())
      if (second) {
        const r = plan.rounds[j];
        r.pos[8] = second.pos;
        r.order.splice(r.order.indexOf(8), 1);
        r.order.splice(r.order.indexOf(5) + 1, 0, 8);
        r.actions[8] = T.action(second.skill);
      }
    return T.clean(plan);
  }
  function evaluate(p, aliveMasks) {
    const solo = p.units.length === 8, liberta = p.units[3]?.name === '黎維塔';
    const rou = p.units[3]?.name === '魯';
    const support = Object.hasOwn(substitutes,p.units[3]?.name) ? p.units[3].name : '';
    const celia = p.units[4]?.name === '西利亞';
    const levia = Math.max(0,p.units.findIndex(u=>u.name==='萊維亞'));
    const olivier = Math.max(0,p.units.findIndex(u=>u.name==='奧利維爾'));
    const olstein = Math.max(0,p.units.findIndex(u=>u.name==='奧爾施塔因'));
    const wind4 = p.units[4]?.name === '貝那卡';
    const tyr = Math.max(0,p.units.findIndex(u=>u.name==='提爾'));
    const yozakura = Math.max(0,p.units.findIndex(u=>u.name==='夜櫻'));
    const yomi = Math.max(0,p.units.findIndex(u=>u.name==='詠'));
    const hikage = Math.max(0,p.units.findIndex(u=>u.name==='日影'));
    const carry = tyr || yozakura || yomi || hikage;
    // Slot-four Venaka is valid on both lengths before the pressure dispel.
    // The raid evaluator still declines an unsupported C1 transition.
    if (wind4 && !liberta && p.units[3]?.name !== names[3]) return null;
    const queenWind = carry === 4 && p.units[3]?.name === names[3] && !tyr;
    if (carry && (!(tyr ? [6,7] : [3,4,6,7]).includes(carry) || [tyr,yozakura,yomi,hikage].filter(Boolean).length !== 1 || (!liberta && carry !== 3 && !queenWind) || wind4 || celia || levia || olivier || olstein)) return null;
    const alt = levia || olivier || olstein;
    if (alt && (![3,4].includes(alt) || support || celia || rou || [levia,olivier,olstein].filter(Boolean).length>1)) return null;
    const longAlternative = (olivier === 4 || olstein === 4) && p.units[3]?.name === names[3];
    if ((support || celia || alt) && ((p.rounds.length !== 7 && !longAlternative && !(['貝那卡','厄爾比斯'].includes(support) && !celia && !alt)) || (celia && !liberta && p.units[3]?.name !== names[3]))) return null;
    const slot = carry === 3 || alt === 3 ? 0 : liberta && p.units[4]?.name === names[3] ? 4
      : liberta && p.units[1]?.name === names[3] ? 1 : liberta || rou || support ? 0 : 3;
    const key = [slot,solo,rou,support,celia,levia,olivier,olstein,wind4,tyr,yozakura,yomi,hikage].join('/');
    if (!variants.has(key)) variants.set(key, { ...roster(liberta, rou, slot, support, celia, levia, olivier, olstein, wind4, tyr, yozakura, yomi, hikage), m: createRaid(axis.params, slot, false, solo, rou, {catalog:T.battle.raid,support,celia,levia,olivier,olstein,wind4,tyr,yozakura,yomi,hikage}) });
    const { team, codes, skills, m } = variants.get(key);
    if (
      (!solo && (p.units.length !== 9 || !p.units[8].autoET || ![11,13,15].includes(p.units[8].join))) ||
      ![7, 8].includes(p.rounds.length) ||
      p.initial !== 15 ||
      p.cap !== 30 ||
      p.regen !== 12 ||
      p.normal !== 1 ||
      p.def ||
      p.chain !== 10 ||
      team.some(
        (name, i) => p.units[i].name !== name ||
          p.units[i].attribute !== (i === 5 ? '風' : T.battle.characters.get(name)?.attribute) || p.units[i].join !== 1 || p.units[i].fee !== (i === 5 ? 3 : 0)
      )
    )
      return null;
    const orderCount = m.orders.length,
      seq = [],
      loadouts = [],
      boards = [];
    try {
      for (const [j, r] of p.rounds.entries()) {
        if (r.scale !== 100 || r.extra || r.delta) return null;
        const order = r.order.filter((i) => i !== 8);
        if (!solo && 2*j+1 >= p.units[8].join && (r.order.indexOf(8) !== r.order.indexOf(5) + 1 || r.actions[8].id < 0)) return null;
        const inputs = codes.map((list, i) => {
          const a = r.actions[i],
            s = T.getSkill(p, i, a);
          if (!a.id) return 0;
          if (a.id < 0 || !list[a.id - 1]) return -1;
          const expected = skills[i][a.id - 1];
          if (
            !expected ||
            s.sp !== expected.sp ||
            s.cd !== expected.cd ||
            s.power !== expected.power ||
            s.hits !== expected.hits ||
            s.gain !== expected.gain ||
            (JSON.stringify(s.fx) !== JSON.stringify(expected.fx) && !(expected.skinId === 'Diana_3' && !s.fx.length)) ||
            (i !== 5 && (s.level !== 5 || !s.potential || s.skinId !== expected.skinId))
          )
            return -1;
          return 4 * list[a.id - 1] + a.b;
        });
        if (inputs.includes(-1)) return null;
        const base = m.layout(r.pos.slice(0, 8));
        boards.push(base);
        seq.push(...inputs, m.orders.push([order, order]) - 1, base, r.hero);
        loadouts.push(
          T.battle
            .snapshot(p, r)
            .map(({ panel: q }, i) => ({
              stat: q.atk,
              cr: q.rate,
              cd: q.crit,
              prop: q.prop,
              hp: q.hp,
              def: q.def,
              element: T.battle.waterElement(p.units[i].attribute),
            }))
        );
      }
      const start = m.boards.length;
      try {
        for (let j = solo ? p.rounds.length : (p.units[8].join-1)/2; j < p.rounds.length; j++) {
          const r = p.rounds[j],
            pos = r.pos[8],
            mask = r.pos.slice(0, 8).reduce((v, x, i) => (m.diagonal(pos, x) ? v | (1 << i) : v), 0);
          seq[j * 11 + 9] =
            m.boards.push({ ...m.boards[boards[j]], second: { pos, skill: r.actions[8].id, mask } }) - 1;
        }
        return m.createEvaluator({
          ...axis.opts, secondJoin: p.units[8]?.join, pressureThreshold: T.battle.raid.calibration.clear, slot, requireSummon: 0, node3: p.units[2].skills.find(s => s.skinId === 'Diana_3')?.fx.some(f => f.kind === 'barrier'), hp: p.hp, allCrit: p.allCrit, diagnostic: true,
          markAfterFirstHit: true, selfAura: true, loadouts, aliveMasks, endOnAlly: p.rounds.length === 7,
        })(seq, true);
      } finally {
        m.boards.length = start;
      }
    } finally {
      m.orders.length = orderCount;
    }
  }
  function simulate(input, core, aliveMasks, pass = 0) {
    const p = T.copy(input),
      z = evaluate(p, aliveMasks);
    if (!z) {
      const v = core(p);
      v.fallback = true;
      return v;
    }
    for (const [j, x] of z.trace.entries()) {
      const r = p.rounds[j];
      // Two live runs with Glacia as the sole C3 target gave 4,888 loss at
      // 88.16% DEF. Keep the separate multi-target estimate in waterRaid.
      if (x.t === 3 && x.wiped && r.pos[4] === 12 && r.incoming === T.battle.raid.calibration.contract &&
          r.pos.slice(0,8).filter(pos => r.area.includes(pos)).length === 1)
        r.incoming = T.battle.raid.calibration.contractSoloC3;
      if (x.executed === 'C1')
        Object.assign(r, { boss: '收縮水壓', area: T.range(25), incoming: T.battle.raid.calibration.pressure, clear: T.battle.raid.calibration.clear });
      if (x.executed === 'C2')
        Object.assign(r, { boss: '水壓水雷', area: [], incoming: 0, clear: 0 });
      else if (x.executed === 'C4' || x.g === 3 || x.breakActive || x.kill || (x.t === 13 && p.rounds.length === 7))
        Object.assign(r, {
          boss: x.kill
            ? '首領倒下'
            : x.executed === 'C4'
              ? '海嘯的彼岸'
              : x.g === 3
                ? '救贖之擊 · 免受攻擊'
                : x.breakActive ? '破防' : '短軸結算',
          area: [],
          incoming: 0,
          clear: 0,
        });
      else if (x.pressure && x.t > x.pressure) r.incoming = 47640;
    }
    const result = core(p, z);
    // A casualty changes subsequent costs and chain counts. Re-evaluate until
    // active rows agree. Each pass fixes at least the earliest differing turn.
    const active = result.turns.map(v => v.rows.reduce((m, row) => m | (1 << row.i), 0));
    if (pass < p.rounds.length && active.some((mask, j) =>
      mask !== (aliveMasks?.[j] ?? (p.units.length === 8 || 2*j+1 < p.units[8].join ? 255 : 511)))) {
      return simulate(input, core, active, pass + 1);
    }
    let total = 0,
      links = 0,
      errors = 0,
      stop = '';
    for (const [j, v] of result.turns.entries()) {
      const x = z.trace[j],
        r = p.rounds[j];
      v.gauge = Math.min(1000, links + (7500 * total) / p.hp);
      v.boss = r.boss;
      v.area = r.area;
      v.clear = r.clear;
      v.problems = [];
      if (!x || stop) {
        v.blocked = true;
        if (!stop && z.invalid === 'SP' && z.failT === v.t) {
          v.start = z.available;
          v.spent = z.required;
          stop =
            'T' +
            v.t +
            ' 需要 ' +
            v.spent +
            ' SP，開場只有 ' +
            v.start +
            ' SP，缺少 ' +
            (v.spent - v.start) +
            ' SP';
        }
        if (!stop && z.failT === v.t && (z.invalid === 'hero' || z.invalid === 'gauge')) {
          v.start = z.available;
          v.spent = 0;
          stop = 'T' + v.t + ' ' + (z.invalid === 'gauge'
            ? '蘭斯洛特還差 ' + Math.ceil(1000 - z.openingGauge) + ' 點充能'
            : z.first < z.earliest ? '本排軸最早於 T' + z.earliest + ' 召喚蘭斯洛特'
            : v.t >= z.first + 6 ? '已超過蘭斯洛特的三輪行動期限'
            : T.heroes[r.hero] + ' 尚在冷卻，T' + z.readyAt + ' 才能使用');
        }
        if (!stop && z.invalid === 'ET' && z.failT === v.t) {
          v.start = z.available;
          v.spent = 0;
          stop = 'T' + v.t + ' 魔法革新者尚在冷卻，須在先前回合（最晚 T' + (v.t - 2) + '）以湖畔庇佑重置冷卻';
        }
        if (!stop && z.invalid === 'CD' && z.failT === v.t) {
          const unit = p.units[z.actor], skill = T.getSkill(p, z.actor, r.actions[z.actor]);
          v.start = z.available;
          v.spent = 0;
          stop = 'T' + v.t + ' ' + unit.name + '的「' + skill.name + '」尚在冷卻，T' + z.readyAt + ' 才能使用';
        }
        if (stop) v.problems.push(stop);
        v.events = ['本輪尚未執行，保留原排軸動作。'];
        v.damage = v.dot = v.roundDamage = v.gain = v.links = v.firstTick = v.secondTick = 0;
        v.end = v.next = v.start;
        v.purged = [];
        v.area = [];
        v.clear = 0;
        v.boss = '未執行';
        for (const row of v.rows) {
          row.damage = row.dot = row.links = row.gain = row.incoming = row.healed = row.absorbed = 0;
          row.hit = row.purged = false;
          row.live = row.final = row.opening;
          row.parts = [];
          row.hp = row.hpBefore;
        }
      } else {
        const helper = x.helperLog.reduce((a, h) => a + h.damage, 0);
        const heroDot = x.dotLog.reduce((a, tick) => a + tick.other, 0);
        Object.assign(v, {
          start: x.start,
          spent: x.spend,
          end: x.end,
          next: Math.min(p.cap, x.end + p.regen),
          gain: x.returns + x.cheerEnemy + (x.queenSP === 2 ? 1 : 0),
          damage: x.damage - x.dot,
          dot: x.dot,
          firstTick: x.dot - x.enemyTick,
          secondTick: x.enemyTick,
          roundDamage: x.damage,
          heroDamage: helper,
          heroDot,
          links: x.links - links,
        });
        total = x.sum;
        links = x.links;
        if (heroDot) v.events.push('蘭斯洛特出血 ' + heroDot.toLocaleString('zh-TW') + '，已計入本輪持續傷害。');
        if (x.queued === 'C2') {
          const before = x.sum - x.enemyTick, diff = before - Math.ceil(p.hp * 7 / 10);
          v.events.push('我方回合末累計 ' + before.toLocaleString('zh-TW') +
            (diff >= 0 ? '，達到破防門檻，超出 ' : '，距破防門檻還差 ') +
            Math.abs(diff).toLocaleString('zh-TW') + '。判定不含敵方回合末傷害。');
        }
        if (helper)
          v.events.push(
            T.heroes[r.hero] +
              ' 傷害 ' +
              helper.toLocaleString('zh-TW') +
              '，增加 ' +
              x.helperLog.length +
              ' 連鎖'
          );
        if (x.t === 9 && total < p.hp / 2)
          v.events.push(
            '距離觸發半血階段還差 ' + Math.ceil(p.hp / 2 - total).toLocaleString('zh-TW') + ' 傷害'
          );
        for (const row of v.rows) {
          const a = x.costs.find((c) => c.a === row.i);
          row.pressureCount = x.dispel?.rows?.find((entry) => entry.a === row.i)?.count;
          row.issues = [];
          row.damage = a?.damage || 0;
          row.dot = row.i === 7 ? x.dot - heroDot : 0;
          if (a) {
            row.cost = a.sp + row.fee;
            row.cut = a.discount;
            row.free = a.free;
            row.gain = a.back;
          }
          if (a?.detail?.length && a.detail.every((d) => Number.isFinite(d.chain))) {
            row.parts = a.detail.map((d) => ({
              tile: mapped(d.cell),
              before: d.before,
              after: d.chain,
              damage: d.damage,
              bleed: d.stacks ?? 0,
              weak: ['A1', 'C3', 'C4', 'E1'].includes(d.cell),
            }));
            row.links = row.parts.reduce((n, d) => n + d.after - d.before, 0);
            if (a.k === 43) {
              const amount = T.battle.raid.skills[a.k][a.b].VALUE1;
              v.events.push('地母神的祭司命中前施加魔法脆弱 ' + amount +
                '%，持續 2 回合。受影響部位為 ' + a.detail.map(d => d.cell).join('、') + '。');
            }
          }
          if (!row.hp && !x.kill)
            v.events.push(p.units[row.i].name + ' 於 T' + (v.t + 1) + ' 倒下，後續回合略過其行動。');
        }
      }
      v.total = total;
      errors += v.problems.length;
      v.invalid = errors > 0;
    }
    return {
      ...result,
      native16: true,
      total,
      links,
      errors,
      kill: stop ? 0 : z.kill || 0,
      killDamage: !stop && z.kill ? total : 0,
    };
  }
  const mapped = (cell) => 'ABCDE'.indexOf(cell[0]) * 5 + Number(cell[1]) - 1;
  // Read-only measurements. Only the display layer calls this function.
  // Match the plan through the selected turn, including effective equipment.
  const measured = [
    { hp: [70070033000,70063930471,69688783164,62318655715,40151943980,34954685798,26922563792,25398411802,24165891921],
      sp: [15,22,21,15,22,30,21,25], left: [0,1,1,1,0,7,5,2] },
    { hp: [70070033000,70063368582,69708582486,62535416959,40368705224,33301069343,24741575470,18420171818,0],
      sp: [15,22,23,20,27,28,30,26], left: [0,3,5,6,11,1,6,1], overkill: 17203771483 },
  ];
  function measurement(p, j) {
    const solo = p.units.length === 8, data = measured[Number(solo)];
    if (!p.route16 || !p.allCrit || p.hp !== data.hp[0] || j < 0 || j >= p.rounds.length) return null;
    const base = (data.base ??= preset(solo));
    if (JSON.stringify(p.units) !== JSON.stringify(base.units)) return null;
    let retry = false;
    for (let k = 0; k <= j; k++) {
      const r = p.rounds[k], original = base.rounds[k];
      if (!original) return null;
      const inputs = ({ order, pos, hero, actions, scale, extra, delta, incoming, area, clear, incomingType }) =>
        JSON.stringify([order,pos,hero,actions,scale,extra,delta,incoming,area,clear,incomingType]);
      if (inputs(r) !== inputs(original)) {
        if (!solo || j !== 5 || k !== 5) return null;
        const pos = original.pos.slice();
        [pos[2],pos[3]] = [pos[3],pos[2]];
        if (inputs(r) !== inputs({ ...original, pos })) return null;
        retry = true;
      }
      if (r.lockedGear && JSON.stringify(T.battle.snapshot(p,r)) !== JSON.stringify(T.battle.snapshot(base,original))) return null;
    }
    const hp = retry ? 25469502793 : data.hp[j+1];
    const overkill = hp === 0 ? data.overkill : 0;
    return { hp, total: data.hp[0] - hp + overkill, damage: data.hp[j] - hp + overkill, start: data.sp[j], left: data.left[j], retry };
  }
  function summonShield(s, enabled) {
    if (s.skinId !== 'Diana_3' || s.level !== 5 || !s.potential) throw Error('需要魔法革新者 +5 潛能');
    const original = B.preset({ name: '黛安娜' }).skills[2];
    s.fx = s.fx.filter(f => f.kind !== 'barrier');
    if (enabled) s.fx.push(...original.fx);
    s.name = original.name + (enabled ? '' : '（停用防護罩）');
  }
  return { preset, evaluate, simulate, measurement, summonShield };
})(
  ...(typeof module !== 'undefined'
    ? [require('./planner'), require('./teams'), require('./book'), require('./axis'), require('./archive/water-001/search')]
    : [Solver, SolverTeams, SolverBook, SolverAxis, createRaid15])
);
if (typeof module !== 'undefined') module.exports = SolverSixteen;

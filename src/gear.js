'use strict';
function buildGear(db) {
  const heroes = Object.fromEntries(db.heroes.map((h) => [h.id, h])),
    rnd = (x) => Math.round(x * 1e5) / 1e5;
  const slots = ['Weapon', 'Armor', 'Helmet', 'Jewelry', 'Gloves'];
  const add = (x, y) => {
    for (let key in y) x[key] = rnd((x[key] || 0) + y[key]);
    return x;
  };
  const defaults = {
    hp: 80,
    atk: 80,
    matk: 80,
    cr: 50,
    engrave: true,
    awaken: true,
    potential: true,
    disabled: [],
    locked: 'auto',
    exclusive: true,
    def: 'DEF',
    ref: 22,
    adv: true,
    rate: 80,
    cd: 100,
    prop: 500,
  };
  const flat = (x, a) => x[a] || 0,
    rel = (x, a) => 1 + (x[a + '%'] || 0) / 100;
  function unarmed(h, o, bond) {
    let s = { ...h.base };
    if (o.engrave) add(s, h.engrave);
    if (o.engrave && o.awaken) add(s, h.awaken);
    add(s, { 'ATK%': o.atk, 'MATK%': o.matk, 'HP%': o.hp, CR: o.cr });
    for (let u of h.units)
      if (o.potential && !o.disabled.includes(u.id)) {
        if (u.permanent) add(s, u.permanent);
        if (bond === u.id && u.bond) add(s, u.bond);
      }
    return s;
  }
  function value(key, arr, score) {
    if (score === 0) return arr[1];
    let x = arr[1] + (score * (arr[2] - arr[1])) / 6;
    return ['ATK', 'MATK', 'HP'].includes(key)
      ? Math.floor(x + 1e-8)
      : rnd(Math.floor(x * 100 + 1e-6) / 100);
  }
  function final(x, a, o) {
    const stat = Math.floor(flat(x, a) * rel(x, a) + 1e-7),
      hp = Math.floor(x.HP * rel(x, 'HP') + 1e-7),
      rate = rnd(x.CR + o.rate),
      extra = rnd(Math.max(0, rate - 100) * 6),
      crit = rnd(Math.min(10000, x.CDMG + extra + o.cd));
    let prop = o.adv ? 50 + (x.ADMG || 0) : 0;
    return {
      hp,
      stat,
      attack: a,
      def: rnd(Math.min(x.DEF, 90)),
      mres: rnd(Math.min(x.MRES, 90)),
      cr: x.CR,
      cd: x.CDMG,
      prop,
      rate,
      extra,
      crit,
      score:
        stat * (1 + (Math.min(1, rate / 100) * crit) / 100) * (1 + (o.adv ? prop + o.prop : 0) / 100),
    };
  }
  function options(h, o, slot, a) {
    const exclusive = db.gear.find((g) => g.owner === h.id && g.slot === slot);
    let gears =
      o.exclusive && exclusive
        ? [exclusive]
        : db.gear.filter((g) => g.category === 'Normal' && g.slot === slot);
    let types = slot === 'Armor' || slot === 'Helmet',
      wanted = o.def === 'mix' ? (slot === 'Armor' ? 'DEF' : 'MRES') : o.def;
    let choices = [];
    for (let g of gears) {
      const v = g.variants.find((v) => v.grade === 'UR4');
      if (!v) continue;
      let [l, r] = v.stats.filter((t) => t[0] === 'primary').map((t) => t[2]);
      let sub = v.stats.find((t) => t[0] === 'secondary')[2],
        ex = v.stats.find((t) => t[0] === 'exclusive')?.[2] || {};
      for (let p in l)
        for (let q in r) {
          if (
            types
              ? p !== wanted || q !== wanted
              : ![p, q].every((k) => [a, a + '%', 'CR', 'CDMG'].includes(k))
          )
            continue;
          let base = add({ [p]: value(p, l[p], o.ref) }, { [q]: value(q, r[q], o.ref) });
          for (let k in ex) add(base, { [k]: ex[k][1] });
          choices.push({
            id: g.id,
            name: g.name,
            slot,
            main: [p, q],
            base,
            ex: Object.keys(ex),
            sub,
            used: [],
          });
        }
    }
    if (!choices.length) throw Error(h.id + ' ' + slot + ' 沒有對應部位');
    return choices;
  }
  function optimize(hid, config = {}) {
    let h = heroes[hid],
      o = { ...defaults, ...config },
      a = h.kind === 'Magic' ? 'MATK' : 'ATK',
      pct = a + '%';
    const possible = o.potential
      ? h.units.filter((u) => u.bond && !o.disabled.includes(u.id)).map((u) => u.id)
      : [];
    let bonds =
      o.locked === 'auto'
        ? possible.length
          ? possible
          : ['']
        : [possible.includes(o.locked) ? o.locked : ''];
    let variants = [[]];
    for (let slot of slots) {
      let picks = options(h, o, slot, a);
      variants = variants.flatMap((v) => picks.map((p) => v.concat(p)));
    }
    let checked = 0,
      best = null;
    for (let bond of bonds) {
      const noGear = unarmed(h, o, bond);
      for (let pieces of variants) {
        const s = pieces.reduce((x, p) => add(x, p.base), { ...noGear }),
          at = pieces.reduce((n, p) => n + (p.sub[a] ? 3 : 0), 0);
        const maxProp = 1 + (o.adv ? 50 + (s.ADMG || 0) + o.prop : 0) / 100;
        const v = pieces.find((p) => p.sub[a]).sub,
          inc = v[a][1],
          mul = v[pct][1],
          r = v.CR[1],
          d = v.CDMG[1];
        for (let i = 0; i <= at; i++)
          for (let j = 0; i + j <= at; j++) {
            const atk = Math.floor((s[a] + inc * i) * (1 + ((s[pct] || 0) + mul * j) / 100) + 1e-7);
            for (let k = 0; k <= 15 - i - j; k++) {
              checked++;
              const l = 15 - i - j - k,
                rate = s.CR + o.rate + r * k,
                crit = Math.min(10000, s.CDMG + d * l + o.cd + Math.max(0, rate - 100) * 6);
              const score = atk * (1 + (Math.min(1, rate / 100) * crit) / 100) * maxProp;
              const steady = Math.min(s.CR + r * k, 100);
              if (
                !best ||
                score > best.score + 1e-6 ||
                (Math.abs(score - best.score) <= 1e-6 && steady > best.steady)
              ) {
                best = {
                  pieces,
                  score,
                  steady,
                  counts: { [a]: i, [pct]: j, CR: k, CDMG: l },
                  bond,
                  noGear,
                };
              }
            }
          }
      }
    }
    let left = { ...best.counts },
      x = { ...best.noGear };
    best.pieces = best.pieces.map((p) => {
      const used = [];
      let sum = { ...p.base };
      for (let k of [a, pct, 'CR', 'CDMG'])
        while (used.length < 3 && left[k] && p.sub[k]) {
          left[k]--;
          used.push(k);
          add(sum, { [k]: p.sub[k][1] });
        }
      if (used.length !== 3) throw Error('副詞條無效');
      add(x, sum);
      return { id: p.id, name: p.name, slot: p.slot, main: p.main, base: p.base, ex: p.ex, used, sum };
    });
    let panel = final(x, a, o);
    if (Math.abs(panel.score - best.score) > 1e-5) throw Error('配裝複算失敗');
    return { ...best, panel, x, id: hid, checked, config: o };
  }
  function params(f, n) {
    let p = {};
    for (let [code, { panel: t }] of [
      ['f', f],
      ['n', n],
    ]) {
      for (let [k, val] of Object.entries({
        a: t.stat,
        c: t.cr,
        d: t.cd,
        h: t.hp,
        def: t.def,
        wind: t.prop,
      }))
        p[code + k] = val;
    }
    return p;
  }
  return { optimize, params, final, unarmed, defaults, value, heroes };
}
if (typeof module !== 'undefined') module.exports = buildGear;

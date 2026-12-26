'use strict';
const SolverBook = ((T, data, localName) => {
  const { characters } = data.roster,
    { items, labels } = data.gear;
  const rowFor = (costume, level, potential) =>
    costume.rows.find((r) => r.level === level && r.potential === potential);
  const value = (row, x) => (typeof x === 'number' ? x : row[x]);
  const stat = { 'ATK%': 'physical', 'MATK%': 'magic', CDMG: 'crit', CR: 'rate', ADMG: 'prop', DMG: 'boost' };
  const target = { self: 'self', all: 'all', nextAllyAction: 'next' };
  const range = {
    all: 'all',
    '004': 'cross1',
    '011': 'block',
    '031': 'cross2',
    '032': 'diamond2',
    '033': 'diag',
    '058': 'cross',
    '050': 'diamond',
  };
  const areaFor = (e, row) =>
    e.target === 'range' || e.meta.isAura ? range[row.range.split('_')[1]] : target[e.target];
  const active = (costume, row) =>
    Object.values(costume.effects).filter(
      (e) =>
        e.meta.plusSource !== 'burst' &&
        (row.potential || (e.meta.plusSource !== 'skillPotential' && e.meta.conditionType !== 'plusIsOpend'))
    );
  // Only newly compiled, deterministic enemy scripts opt in. Keep legacy
  // presets unchanged. No enemy SP pool exists in these scripts.
  function scripted(e,scope) {
    const {fnName:f,params:p,meta:m,applyTarget:side}=e;
    if (!scope || m.hasCondition || m.isDomain) return false;
    if (f==='applyActionSp_increase' && m.triggerTiming==='afterAction' && p.name==='targetAmount')
      return side==='ally' && p.type==='plus' || side==='enemy' && p.type==='minus';
    if (side==='ally') return f==='applyBuffDurationExtend' && e.target==='self' &&
      m.triggerTiming==='beforeHit' && p.scope==='currentBuffsOnly';
    if (side!=='enemy')return false;
    if (f==='applyDmg_boolean' && m.triggerTiming==='onHit')
      return ['isUnderTarget','isVulnerability'].includes(p.name);
    if (!['beforeHit','afterFirstHit','afterAction'].includes(m.triggerTiming))return false;
    if (f==='applyBuff' && (p.buffKey==='ChainDMG'||p.buffKey==='DMG'&&
        ['physical','magic','wind','light','dark','fire','water','all','dot'].includes(p.vulnerabilityType)))return true;
    if (f==='applyBuff_boolean' && p.name==='isMainTarget' && p.vulnerabilityType==='magic')return true;
    if (f==='applyDebuffDurationExtend' && p.scope==='currentDebuffsOnly')return true;
    // Lock-on can change the target on a multi-part board.
    return scope==='single-neutral'&&f==='applyConcentratedFire';
  }
  function convert(c, row, scope) {
    const fx = [],
      effects = active(c, row);
    const dmg = effects.filter(
      (e) =>
        (e.fnName === 'applyDmg' || e.fnName==='applyHpShieldDmg') &&
        e.meta.triggerTiming === 'onHit' &&
        ['normal', 'fixed', 'pure','hpShield','constant'].includes(e.meta.damageType) &&
        !e.meta.hasCondition &&
        !e.params.useFiendAtk &&
        !e.params.scaleFrom
    );
    let gain = 0;
    const hit = dmg.length === 1 ? dmg[0] : null;
    const omitted = [];
    let fieldFx=false;
    const rule =
      {
        Helena_3: 'inn',
        Glacia_3: 'heaven',
        Dalvi_1: 'moon',
        Dalvi_3: 'finish',
        Nekyndalia_1: 'shot',
        Nekyndalia_2: 'wrap',
      }[c.costumeId] || 'none';
    const max = c.costumeId === 'Celia_2' ? 1 :
      rule !== 'none' || ['Helena_2', 'Liberta_1', 'Diana_1', 'Refithea_1', 'Teresse_2', 'Venaka_1', 'Venaka_3', 'Olivier_2', 'Tyr_1'].includes(c.costumeId)
        ? c.burst.length
        : 0;
    for (const e of effects) {
      if (e === hit) continue;
      const { params: p, meta: m, fnName: f } = e;
      const amount = value(row, p.value),
        turns = value(row, m.duration);
      const area = areaFor(e, row);
      if (f==='applyDomain'||(m.isDomain && e.applyTarget==='enemy') ||
         (m.statusKind==='dot' && !p.useFiendAtk && !m.hasCondition) ||
         (f==='applyStatDebuff' && ['DEF','MDEF'].includes(p.statKey) && !m.hasCondition) ||
         (f==='applySelfCostHp' && p.scaleFrom==='CURRENT_HP') ||
         (f==='applyHeal' && m.triggerTiming==='beforeHit' && e.target==='self') ||
         (f==='applyDmg_stack' && p.name==='perStatusTotal') ||
         ['applyDmg_main_sub','applyDmg_increase','applyDmg_chainOver','applyDmg_chainUnder','applyDmg_chainMulti'].includes(f) ||
         (f==='applyDmg_boolean' && p.name==='isUnderDot') ||
         (f==='applyRemoveStatus' && p.dotTypes) ||
         (f==='applySummon' && c.costumeId==='Diana_3') ||
         (f==='applyTransform' && rule==='moon') ||
         ['ChainRetention','IgnoreEvasionMark'].includes(p.stateKey) ||
         (rule==='wrap' && f==='applySelfBuff_stack')) continue;
      if (f === 'applyAura' && effects.some((x) => x.meta.isAura && x.meta.requiresFieldKey === m.fieldKey))
        continue;
      if (c.costumeId === 'Refithea_3' && f === 'applyBuff_boolean' && area) {
        const normal = value(row, p.false_value),
          group = '水上精靈';
        fx.push(
          T.effect('prop', normal, turns, area, 0, { group }),
          T.effect('light', value(row, p.true_value) - normal, turns, area, 0, { group })
        );
        continue;
      }
      if (
        (!m.hasCondition || m.conditionType === 'plusIsOpend') &&
        Number.isFinite(amount) &&
        e.applyTarget === 'ally'
      ) {
        const marker =
          m.shieldKind === 'Barrier'
            ? '防護罩'
            : m.shieldKind === 'EnergyGuard'
              ? '能量防衛'
              : f === 'applyHeal' && m.triggerTiming === 'turnEndBeforeNextTurn'
                ? '持續治療'
                : null;
        if (marker && area && turns > 0 && (m.triggerTiming === 'beforeHit' || marker==='持續治療')) {
          const kind=m.shieldKind==='Barrier' ? (p.atkType==='MATK'?'magicGuard':p.atkType==='ATK'?'physicalGuard':'barrier') :
             m.shieldKind==='EnergyGuard' ? (p.scaleFrom==='MAX_HP'?'hpShield':'shield') :
             p.scaleFrom==='MAX_HP'?'hpHeal':p.scaleFrom==='CURRENT_HP'?'currentHeal':'heal';
          fx.push(T.effect(kind, amount, turns, area, 0, { aura: !!m.isAura, group: marker }));
          continue;
        }
        if (area && f === 'applyActionSp_state' && p.type === 'minus' && turns > 0) {
          fx.push(T.effect('cost', amount, turns, area));
          continue;
        }
        if (area && f === 'applyActionCd_increase' && p.type === 'minus' && e.target === 'nextAllyAction') {
          fx.push(T.effect('cd', amount, 1, area));
          continue;
        }
        if (
          f === 'applyActionSp' &&
          p.type === 'plus' &&
          m.triggerTiming === 'turnEndBeforeNextTurn' &&
          turns > 0
        ) {
          fx.push(T.effect('refund', amount, turns, 'self'));
          continue;
        }
        if (f === 'applyActionSp' && p.type === 'plus' && m.triggerTiming === 'afterAction') {
          gain += amount;
          continue;
        }
        const kind = ['applySelfChain', 'applyChain'].includes(f)
          ? 'chain'
          : p.useChainCondition
            ? p.conditionType==='under' && p.chainThreshold===5 ? 'lowCombo' : p.conditionType === 'over' && p.chainThreshold === 10
              ? 'combo'
              : null
            : ['applyBuff', 'applySelfBuff'].includes(f)
              ? stat[p.buffKey]
              : null;
        if (kind && area && turns > 0 && m.triggerTiming === 'beforeHit') {
          const bonus = max ? c.burst[0]?.switches?.find((x) => x.target === p.value)?.value || 0 : 0;
          fx.push(
            T.effect(kind, amount, turns, area, bonus, {
              aura: !!m.isAura || !!m.isDomain,
              ...(m.isDomain?{domain:true}:{}),
              group: m.stackGroupKey ? '共同增益' : '',
            })
          );
          continue;
        }
      }
      if(scripted(e,scope)){fieldFx=true;continue}
      omitted.push(f);
    }
    const name = c.costumeName + ' +' + row.level + (row.potential ? ' 潛能' : '');
    const baseDamage = effects.find(
      (e) =>
        e.meta.triggerTiming === 'onHit' &&
        e.meta.damageType === 'normal' &&
        e.fnName.startsWith('applyDmg_')
    )?.params;
    const fallback =
      baseDamage?.fallback_value ??
      baseDamage?.false_value ??
      baseDamage?.base_value ??
      baseDamage?.main_value ?? baseDamage?.value;
    const skill = T.skill(
      name,
      row.SP,
      row.CD,
      hit ? value(row, hit.params.hitCount) : row.chain,
      hit ? value(row, hit.params.value) : (value(row, fallback) ?? 0),
      fx,
      { gain, rule, max, ...(fieldFx?{fieldFx:true}:{}), skinId:c.costumeId,level:row.level,potential:row.potential }
    );
    return { skill, omitted };
  }
  function makeUnit(ch, choices, scope) {
    const b = ch.maxlevel;
    return T.unit(
      ch.character,
      ch.costumes
        .filter((c) => choices.has(c.costumeId))
        .map((c) => convert(c, choices.get(c.costumeId),scope).skill),
      b.atk,
      { rate: b.cr, crit: b.cdmg, prop: 0, hp:b.hp,def:b.def,mr:b.mr,atkType: ch.atkType, attribute: ch.attribute }
    );
  }
  // Original skill order is part of the saved round format. Never use the website's list order.
  const original = {
    芮彼泰雅: ['Refithea', 3, 2, 1],
    海倫娜: ['Helena', 1, 2, 3],
    黛安娜: ['Diana', 1, 2, 3],
    黎維塔: ['Liberta', 2, 1, 3],
    魯: ['Rou', 2],
    提爾: ['Tyr', 1],
    夜櫻: ['Yozakura', 1],
    詠: ['Yomi', 1],
    日影: ['Hikage', 1],
    奧爾施塔因: ['Olstein', 2],
    奧利維爾: ['Olivier', 4, 2],
    女神官: ['Priestess', 1],
    萊維亞: ['Levia', 1],
    西利亞: ['Celia', 1, 2, 3],
    厄爾比斯: ['Elpis', 1],
    貝那卡: ['Venaka', 1, 2, 3],
    泰瑞絲: ['Teresse', 2],
    莎美: ['Samay', 2],
    艾尼爾: ['Eleaneer', 3],
    克蕾西亞: ['Glacia', 3, 2],
    涅肯達莉亞: ['Nekyndalia', 1, 2],
    達非: ['Dalvi', 2, 1, 3],
    葛拉娜德: ['Granadair', 1, 2],
  };
  function findCharacter(name) {
    return characters.find((ch) => ch.character === name || ch.characterId === original[localName(name)]?.[0]);
  }
  function preset(u) {
    if (u.name === 'ET001') {
      const et = data.roster.summons.find((s) => s.summonId === 'MagicAmplifierET001');
      const level = et.level[5],
        e = et.effects['1'];
      const fee = rowFor(
        findCharacter('黛安娜').costumes.find((c) => c.costumeId === et.costumeId),
        5,
        true
      ).SP;
      return T.unit(
        'ET001',
        [
          T.skill(et.skillName, level.SP, level.CD, 0, 0, [
            T.effect('prop', level.VALUE1, e.meta.duration, areaFor(e, et), 0, { cap: e.params.max }),
          ]),
        ],
        u.atk,
        { fee, rate: u.rate, crit: u.crit, atkType: et.atkType, attribute: et.attribute }
      );
    }
    const [id, ...order] = original[localName(u.name)],
      ch = findCharacter(u.name);
    const costumes = order.map((n) => ch.costumes.find((c) => c.costumeId === id + '_' + n));
    const unit=makeUnit({ ...ch, costumes }, new Map(costumes.map((c) => [c.costumeId, rowFor(c, 5, true)])));
    const presetGear=(typeof module!=='undefined'?require('./squad.js'):SolverSquad)[id];
    if(presetGear){
      const [bond,pieces]=presetGear;
      const bonus = data.roster.raid15.collection;
      unit.training={bond:id+'_'+bond,atk:unit.atkType==='魔'?bonus.matk:bonus.atk,hp:bonus.hp,rate:bonus.rate};
      unit.prop=bonus.prop;
      unit.equipment=pieces.map(([name,override,subs,main1,main2])=>{
        const w=[...T.battle.items.values()].find(x=>x.name===name);
        return {id:w.weaponId,override,subs:subs.split(' '),main1:main1??w.main1[0].key,main2:main2??w.main2[0].key};
      });
      unit.equipment=T.battle.gear(unit).equipment;
    }
    return unit;
  }
  function fromExample(plan) {
    return { ...plan, units: plan.units.map(preset) };
  }
  const {
    effects: effectNames, params: paramNames, fields, damage, dot, vulnerability, state, timing, stats, element
  } = data.roster.labels;
  const rangeName = (code) => {
    const [attr, id] = code.split('_');
    const shape = id === 'all' ? '全體' : T.areas[range[id]] ?? data.roster.raid15.ranges[id]?.name ?? '範圍編號 ' + id;
    return element[attr] + '屬性 · ' + shape;
  };
  function describe(e, row) {
    const p = e.params,
      m = e.meta,
      key = p.buffKey || p.statKey || p.debuffKey;
    const tag = labels[key] || stats[key] || state[p.stateKey];
    const f = e.fnName.slice(5).split('_')[0];
    const parts = [(effectNames[f] || f) + (tag ? ' · ' + tag : '')];
    if (timing[m.triggerTiming]) parts.push(timing[m.triggerTiming]);
    const area = areaFor(e, row);
    if (e.applyTarget === 'ally' && area) parts.push((m.isAura ? '光環 · ' : '') + T.areas[area]);
    if (p.name === 'targetIsLight') parts.push('光屬性隊員');
    if (m.damageType) parts.push(damage[m.damageType] ?? '特殊傷害');
    if (m.statusKind === 'dot') parts.push(dot[m.dotType] ?? '持續傷害');
    if (p.vulnerabilityType) parts.push('所受' + vulnerability[p.vulnerabilityType] + '傷害增加');
    for (const item of p.summons ?? []) {
      const summon = data.roster.summons.find((x) => x.summonId === item.summonId);
      if (summon) parts.push(summon.name + ' × ' + item.count);
    }
    if (m.hasCondition && !m.plusSource) parts.push('條件式');
    for (const [k, v] of Object.entries(p)) {
      const n = value(row, v);
      if (!paramNames[k] || n == null) continue;
      let unit = '';
      if (
        k === 'value' &&
        (f === 'Dmg' ||
          f === 'SelfCostHp' ||
          ['ATK%', 'MATK%', 'CR', 'CDMG', 'ADMG', 'DEF', 'MDEF', 'DMG'].includes(key))
      )
        unit = '%';
      const title = k === 'value' && f === 'Dmg' && m.triggerTiming === 'onHit' ? '每段' : paramNames[k];
      parts.push(title + ' ' + (p.type === 'minus' ? '−' : '') + n + unit);
    }
    if (m.duration != null) {
      const turns = value(row, m.duration);
      parts.push(turns === -1 ? '持續生效' : turns + ' 回合');
    }
    return parts.join('　');
  }
  function selections(ch, existing, legacy) {
    const found = new Map();
    existing?.skills.forEach((s, i) => {
      const match = s.name.match(/^(.+) \+([0-5])( 潛能)?(?:（停用防護罩）)?$/);
      const code = original[localName(existing.name)];
      const slot = legacy?.skills.findIndex((x) => x.name === localName(s.name));
      const c = match
        ? ch.costumes.find((x) => x.costumeName === match[1])
        : code && (slot >= 0
          ? ch.costumes.find((x) => x.costumeId === code[0] + '_' + code[slot + 1])
          : ch.costumes.find((x) => x.costumeName === localName(s.name)));
      if (c && !found.has(c.costumeId))
        found.set(c.costumeId, { i, row: match ? rowFor(c, +match[2], !!match[3]) : null });
    });
    return found;
  }
  function revise(ch, choices, existing, found) {
    const skills = [],
      refs = [],
      mapped = new Map();
    for (const [id, { i, row }] of found) mapped.set(i, { id, row });
    existing.skills.forEach((s, i) => {
      const entry = mapped.get(i);
      if (entry && !choices.has(entry.id)) return;
      if (entry && (!s.skinId || entry.row !== choices.get(entry.id))) {
        s = convert(
          ch.costumes.find((c) => c.costumeId === entry.id),
          choices.get(entry.id)
        ).skill;
      }
      skills.push(s);
      refs.push(i + 1);
    });
    for (const [id, row] of choices)
      if (!found.has(id)) {
        skills.push(
          convert(
            ch.costumes.find((c) => c.costumeId === id),
            row
          ).skill
        );
        refs.push(null);
      }
    return {
      unit: { ...existing, name: ch.character, atkType: ch.atkType, attribute: ch.attribute, skills },
      refs,
    };
  }
  function mount(root, { esc, apply, replace, full, existing, legacy }) {
    const originalCharacter = existing && findCharacter(existing.name);
    const found = selections(originalCharacter, existing, legacy);
    let gear = false,
      current = originalCharacter || characters[0],
      selected = items[0],
      choices = new Map(),
      mode = 'all';
    const q = (id) => root.querySelector('#book-' + id);
    const option = (v, t) => '<option value="' + esc(v) + '">' + esc(t) + '</option>';
    root.innerHTML =
      '<div class="booknav"><button type="button" id="book-ch">角色與服裝</button><button type="button" id="book-eq">傳說裝備</button><button type="button" id="book-create">自建角色</button></div>' +
      '<div class="bookgrid"><div class="bookside"><input id="book-search" type="search" aria-label="搜尋圖鑑">' +
      '<select id="book-filter" aria-label="分類"></select><small id="book-count"></small><div id="book-list"></div></div>' +
      '<section id="book-detail" aria-live="polite"></section></div>';
    const detail = q('detail'),
      list = q('list'),
      search = q('search'),
      filter = q('filter');
    const stats = (arr) => arr.map((x) => esc(labels[x.key] + ' ' + x.value + x.unit)).join(' ／ ') || '—';
    const bonuses = (arr) => arr.map((x) => esc(x.type) + ' ' + esc(x.value)).join('、') || '—';
    function equip(e) {
      return (
        '<p>專屬能力　' +
        stats(e.extra) +
        '</p><p>主詞條一　' +
        stats(e.main1) +
        '</p><p>主詞條二　' +
        stats(e.main2) +
        '</p>' +
        '<details><summary>副詞條與煉製</summary><p>副詞條　' +
        stats(e.sub) +
        '</p><p>煉製　' +
        stats(e.refine) +
        '</p></details>'
      );
    }
    function preview(c, box) {
      const level = Number(box.querySelector('select').value),
        on = box.querySelector('[data-potential]').checked;
      const r = rowFor(c, level, on);
      if (box.querySelector('[data-include]').checked) choices.set(c.costumeId, r);
      else choices.delete(c.costumeId);
      const { skill: s, omitted } = convert(c, r);
      box.querySelector('.bookvalues').innerHTML =
        '<b>SP ' +
        r.SP +
        '　冷卻 ' +
        r.CD +
        ' 回合　連鎖 ' +
        r.chain +
        '</b>　' +
        esc(c.target) +
        ' · ' +
        esc(rangeName(r.range)) +
        '<p>' +
        active(c, r)
          .map((e) => esc(describe(e, r)))
          .join('<br>') +
        (r.extra ? '<br>潛能追加　' + esc(r.extra) : '') +
        '</p>' +
        '<details><summary>數值與服裝加成</summary><p>' +
        Object.entries(r)
          .filter(([k]) => /^(VALUE|HIT)/.test(k))
          .map(([k, v]) => esc(fields[k]) + '　' + esc(v))
          .join('　') +
        '</p><p>永久　' +
        bonuses(c.permanentStats) +
        '</p><p>連結　' +
        bonuses(c.bondingStat) +
        '</p></details>' +
        '<small>排軸套用　' +
        (s.hits ? s.hits + ' × ' + s.power + '%' : '無一般直傷') +
        '　回復 ' +
        s.gain +
        ' SP' +
        s.fx
          .map(
            (f) =>
              '<br>' +
              esc(
                (f.aura ? '光環 · ' : '') +
                  T.areas[f.area] +
                  '　' +
                  (f.kind === 'flag' ? f.group + '（狀態）' : T.kinds[f.kind] + ' ' + f.value) +
                  '　' +
                  f.turns +
                  ' 回合'
              )
          )
          .join('') +
        (omitted.length || (r.extra && c.costumeId!=='Diana_3') ? '　<span class="bookwarn">另有特殊效果未計入</span>' : '') +
        '</small>';
      q('apply').disabled = full || (!choices.size && current !== originalCharacter);
    }
    function renderDetail() {
      detail.scrollTop = 0;
      if (gear) {
        detail.innerHTML =
          '<h3>' +
          esc(selected.name) +
          '</h3><b>' +
          esc(
            [selected.character, selected.category, selected.tier, selected.slot].filter(Boolean).join(' · ')
          ) +
          '</b>' +
          equip(selected) +
          '<p>'+(selected.fixedRef?'魔獸 UR 固定 24 分。':'預設煉製 22 分，可調整。')+'同一列的主詞條擇一。以上為基準值，不含煉製加成。可在隊員編輯頁登錄裝備。</p>';
        detail.querySelector('details').open = true;
        return;
      }
      const ch = current,
        b = ch.maxlevel,
        own = items.find((x) => x.characterId === ch.characterId),
        editing = ch === originalCharacter;
      choices = new Map();
      detail.innerHTML =
        '<div class="bookheading"><strong>' +
        esc(ch.character) +
        '　' +
        ch.star +
        '★ · ' +
        esc(ch.attribute) +
        ' · ' +
        (ch.atkType === '物' ? '物理' : '魔法') +
        '</strong>' +
        '<button id="book-apply" type="button" class="primary">' +
        (full ? '隊伍已滿' : editing ? '編輯隊員' : replace ? '替換隊員' : '加入編隊') +
        '</button></div>' +
        '<p>滿等基礎　生命 ' +
        b.hp +
        '　' +
        (ch.atkType === '物' ? '攻擊' : '魔法') +
        ' ' +
        b.atk +
        '　致命率 ' +
        b.cr +
        '%　致命傷害 ' +
        b.cdmg +
        '%　防禦 ' +
        b.def +
        '%　魔抗 ' +
        b.mr +
        '%</p>' +
        '<details><summary>刻印、覺醒與專用裝備 · ' +
        esc(own.name) +
        '</summary><p>刻印　' +
        bonuses(ch.engraving) +
        '</p><p>覺醒　' +
        bonuses(ch.awakening) +
        '</p>' +
        equip(own) +
        '</details>' +
        '<p>勾選要帶入的服裝。' +
        (editing
          ? '保留現有面板與順序，變更等級或潛能會重新套用該服裝的技能值。取消勾選會移除該服裝及其動作。'
          : '採用滿等基礎面板，不含裝備與額外加成。' + (replace ? '替換會重設該位置的動作。' : '')) +
        '可在回合設定輸入首領攻擊傷害，檢視護盾與治療。</p>';
      for (const c of ch.costumes) {
        const box = document.createElement('article');
        box.className = 'bookskin';
        box.innerHTML =
          '<div class="bookheading"><label><input type="checkbox" checked data-include> <strong>' +
          esc(c.costumeName) +
          '</strong> · ' +
          esc(c.skillName) +
          '</label>' +
          '<div><select aria-label="強化等級">' +
          [5, 4, 3, 2, 1, 0].map((i) => option(String(i), '+' + i)).join('') +
          '</select> <label><input type="checkbox" checked data-potential> 潛能</label></div></div>' +
          '<small>' +
          esc(c.tags.join(' · ')) +
          '</small><div class="bookvalues"></div>';
        detail.append(box);
        if (editing) {
          const prior = found.get(c.costumeId);
          box.querySelector('[data-include]').checked = !!prior;
          if (prior?.row) {
            box.querySelector('select').value = prior.row.level;
            box.querySelector('[data-potential]').checked = prior.row.potential;
          }
        }
        box.onchange = () => preview(c, box);
        preview(c, box);
      }
      q('apply').onclick = () => {
        if (full || (!choices.size && !editing)) return;
        if (editing) {
          const result = revise(ch, choices, existing, found);
          apply(result.unit, result.refs);
        } else apply(makeUnit(ch, choices));
      };
    }
    function update() {
      const needle = localName(search.value.trim()).toLowerCase(),
        pool = gear ? items : characters;
      const matches = pool.filter((x) => {
        const keywords = gear
          ? [x.name, x.character, x.slot, x.tier,x.category]
          : [
              x.character,
              x.enName,
              x.characterId,
              x.attribute,
              ...x.costumes.flatMap((c) => [c.costumeName, c.skillName, ...c.tags]),
            ];
        return (
          (mode === 'all' || (gear ? x.tier : x.attribute) === mode) &&
          keywords.join(' ').toLowerCase().includes(needle)
        );
      });
      q('count').textContent = matches.length + ' / ' + pool.length + (gear ? ' 件裝備' : ' 位角色');
      list.replaceChildren();
      if (!matches.length) {
        detail.textContent = '沒有符合的資料，請更換關鍵字或分類。';
        return;
      }
      if (!matches.includes(gear ? selected : current)) {
        if (gear) selected = matches[0];
        else current = matches[0];
      }
      for (const x of matches) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.classList.toggle('active', x === (gear ? selected : current));
        btn.innerHTML = gear
          ? esc(x.name) + '<small>' + esc((x.character || x.category) + ' · ' + x.slot+(x.fixedRef?' · 24 分':'')) + '</small>'
          : esc(x.character) +
            '<small>' +
            esc(x.attribute) +
            '　' +
            x.star +
            '★　' +
            x.costumes.length +
            ' 套</small>';
        btn.onclick = () => {
          if (gear) selected = x;
          else current = x;
          list.querySelector('.active')?.classList.remove('active');
          btn.classList.add('active');
          renderDetail();
        };
        list.append(btn);
      }
      renderDetail();
    }
    function tab(useGear) {
      gear = useGear;
      mode = 'all';
      search.value = '';
      q('eq').classList.toggle('active', gear);
      q('ch').classList.toggle('active', !gear);
      search.placeholder = gear ? '裝備、角色或部位' : '角色、服裝、技能或效果';
      filter.innerHTML =
        option('all', gear ? '所有傳說裝備' : '所有屬性') +
        (gear
          ? option('EX UR', '角色專用 EX UR') + option('UR4', '一般傳說 UR4') + option('UR3','魔獸 UR · 固定 24 分')
          : ['火', '水', '風', '光', '暗'].map((x) => option(x, x + '屬性')).join(''));
      update();
    }
    q('ch').onclick = () => tab(false);
    q('eq').onclick = () => tab(true);
    q('create').onclick = () => apply(T.unit());
    q('create').disabled = full;
    q('create').hidden = !!existing;
    filter.onchange = () => {
      mode = filter.value;
      update();
    };
    search.oninput = update;
    tab(false);
  }
  return { describe, rangeName, rowFor, convert, makeUnit, mount, findCharacter, preset, fromExample, selections, revise };
})(
  typeof module !== 'undefined' ? require('./planner.js') : Solver,
  typeof module !== 'undefined' ? require('./runtime.cjs').get() : SolverData,
  typeof module !== 'undefined' ? require('./names.js') : SolverName
);
if (typeof module !== 'undefined') module.exports = SolverBook;

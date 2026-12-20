'use strict';
(() => {
  const T = Tide,
    D = TideTeams,
    $ = (id) => document.getElementById(id),
    app = $('app'),
    popup = $('popup'),
    inside = $('inside');
  const esc = (x) =>
    String(x)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  const num = (n) => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }),
    fmt = (n) =>
      n >= 1e8 ? (n / 1e8).toFixed(2) + ' 亿' : n >= 1e4 ? (n / 1e4).toFixed(1) + ' 万' : num(n);
  const btn = (a, label, key = '', cls = '', other = '') =>
    `<button type="button" data-act="${a}" data-k="${key}" class="${cls}" ${other}>${label}</button>`;
  const opts = (pairs, val) =>
    pairs
      .map(
        ([v, label]) =>
          `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(label)}</option>`
      )
      .join('');
  const field = (path, label, v, min = 0, max = 100, step = 1) =>
    `<label>${label}<input data-f="${path}" type="number" min="${min}" max="${max}" step="${step}" required value="${v}"></label>`;
  const txt = (path, label, v, max = 40, required = true) =>
    `<label>${label}<input type="text" data-f="${path}" value="${esc(v)}" maxlength="${max}" ${required ? 'required' : ''}></label>`;
  const select = (path, label, v, values) =>
    `<label>${label}<select data-f="${path}">${opts(Object.entries(values), v)}</select></label>`;
  const box = (path, label, v) =>
    `<label class="check"><input type="checkbox" data-f="${path}" ${v ? 'checked' : ''}>${label}</label>`;
  const key = 'tide.free.v1',
    history = [],
    future = [];
  let p = T.clean(D.example()),
    n = 0,
    focus = 0,
    enemy = false,
    res,
    modal,
    temp,
    slot,
    skin = 0,
    drag,
    toastTimer,
    saved = '',
    pitch,
    storageBad = false;
  try {
    const old = localStorage.getItem(key);
    if (old && old.length < 3e6) p = T.clean(JSON.parse(old));
  } catch {
    storageBad = true;
  }
  const modeName = () => (p.mode === 'guild' ? '公会联合战' : '魔兽追踪者');
  function toast(s) {
    $('toast').textContent = s;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($('toast').textContent = ''), 3400);
  }
  function store() {
    try {
      localStorage.setItem(key, JSON.stringify(p));
      storageBad = false;
      saved = '已自动保存';
    } catch {
      storageBad = true;
    }
  }
  function change(fn, after) {
    const old = T.copy(p);
    try {
      fn();
      p = T.clean(p);
    } catch (e) {
      p = old;
      throw e;
    }
    history.push(old);
    if (history.length > 60) history.shift();
    future.length = 0;
    after?.();
    store();
    render();
  }
  function jump(which) {
    const from = which === 'undo' ? history : future,
      to = from === history ? future : history;
    if (from.length) {
      to.push(p);
      p = from.pop();
      store();
      render();
    }
  }
  function token(i) {
    const name = p.units[i].name,
      short = name.startsWith('ET') ? 'ET' : Array.from(name)[0];
    return `<span class="token c${i % 9}">${esc(short)}</span>`;
  }
  function title(i) {
    return esc(p.units[i].name);
  }
  function rowHtml(row, j, r, turn) {
    const { i, a, cost, s, b } = row,
      u = p.units[i];
    const choices = [
      [-1, '待机'],
      [0, '普攻'],
      ...u.skills.map((x, k) => [
        k + 1,
        x.name +
          (row.cd[k] && !(a.id === k + 1 && row.free)
            ? ' · CD 至 T' + (row.cd[k] + (row.cd[k] % 2 === 0 ? 1 : 0))
            : ''),
      ]),
    ];
    const line = row.issues.length ? 'conflict' : i === focus ? 'selected' : '';
    return `<tr class="${line}" data-row="${i}">
    <td><div class="rank"><span draggable="true" data-drag="order" data-index="${i}" title="拖动调整顺序">⠿ <b>${j + 1}</b></span><span class="arrows">
    ${btn('up', '▴', i, 'tiny', `aria-label="上移${title(i)}" ${j ? '' : 'disabled'}`)}
    ${btn('down', '▾', i, 'tiny', `aria-label="下移${title(i)}" ${j + 1 === turn.rows.length ? 'disabled' : ''}`)}</span></div></td>
    <td>${btn('pick', token(i) + `<span>${title(i)}<small>${T.nameAt(p, r.pos[i])}${row.hit ? ' · 受击' : ''}${row.purged ? ' · 驱散' : ''}</small></span>`, i, 'pick', `title="选中并查看${title(i)}"`)}</td>
    <td><select class="cast" data-set="skill" data-i="${i}" aria-label="${title(i)}的技能">${opts(choices, a.id)}</select></td>
    <td><select class="fire" data-set="burst" data-i="${i}" aria-label="${title(i)}的爆发" ${s.max ? '' : 'disabled'}>${opts(
      T.range(s.max + 1).map((l) => [l, l ? 'L' + l : '—']),
      b
    )}</select></td>
    <td class="sp" title="登场 ${row.fee} · 减费 ${row.cut} · 回收 ${row.gain}">${cost}${row.gain ? `<small>+${row.gain}</small>` : ''}</td>
    <td class="cd">${row.issues.length ? '冲突' : row.free ? '变身' : row.next ? 'T' + row.next : '—'}</td>
    <td class="right">${btn('hit', row.links ? `${fmt(row.damage)}<small>${a.parts} 部位 · ${row.links} 链</small>` : '辅助', i, 'hit', `title="设置命中部位或查看增益"`)}</td>
  </tr>`;
  }
  function tileBoard(r, turn, chosen) {
    let grid = '';
    const width = T.widths[p.mode];
    for (let z = 0; z < T.size(p); z++) {
      const k = z + width - 1 - 2 * (z % width),
        who = r.pos.indexOf(k),
        j = turn.rows.findIndex((x) => x.i === who),
        live = j !== -1;
      const selected = live && who === focus,
        covered = !enemy && chosen?.cells.has(k),
        danger = r.area.includes(k);
      const classes = [
        'tile',
        danger ? 'danger' : '',
        live && danger ? 'struck' : '',
        covered ? 'covered' : '',
        selected ? 'chosen' : '',
      ].join(' ');
      const label =
        T.nameAt(p, k) +
        (live ? ' ' + p.units[who].name : '') +
        (danger ? ' 受击' : '') +
        (covered ? ' 已覆盖' : '');
      grid += btn(
        'tile',
        `<small>${T.nameAt(p, k)}</small>${live ? token(who) + `<em>${j + 1}</em>` : ''}`,
        k,
        classes,
        `aria-label="${esc(label)}" title="${esc(label)}" data-tile="${k}" ${live && !enemy ? 'draggable="true" data-drag="pos" data-index="' + who + '"' : ''}`
      );
    }
    return `<div class="board ${p.mode}">${grid}</div>`;
  }
  function render() {
    n = T.clamp(n, 0, p.rounds.length - 1);
    res = T.simulate(p);
    const turn = res.turns[n],
      r = p.rounds[n],
      t = turn.t;
    if (!turn.rows.some((x) => x.i === focus)) focus = turn.rows[0]?.i ?? -1;
    const chosen = turn.rows.find((x) => x.i === focus),
      covered = chosen ? [...chosen.targets].map(title) : [];
    const issues = turn.problems.length ? turn.problems : [];
    const verdict = res.errors
      ? res.errors + ' 处冲突'
      : res.kill
        ? '预计 T' + res.kill + ' 击杀'
        : '预计剩余 ' + fmt(p.hp - res.total);
    const at = turn.rows.length;
    const sc = app.querySelector('.scroll')?.scrollLeft || 0;
    const timelineX = $('timeline')?.scrollLeft || 0;
    app.innerHTML = `
   <div class="sub">
   <div><div class="kicker">${modeName()}　/　${esc(p.enemy)}　·　${p.units.length} 人</div>
   ${btn('settings', esc(p.name) + ' <span>✎</span>', '', 'name', 'title="编辑方案与战斗参数"')}</div>
   <div class="tools"><small>${storageBad ? '本地保存不可用，请导出' : saved || '本机草稿'}</small>
     ${btn('undo', '↶', '', 'icon', `title="撤销" aria-label="撤销" ${history.length ? '' : 'disabled'}`)}${btn('redo', '↷', '', 'icon', `title="重做" aria-label="重做" ${future.length ? '' : 'disabled'}`)}
     ${btn('team', '编队与技能')}${btn('settings', '战斗设置')}${btn('overview', '整轴总览', '', 'accent')}
   </div></div>
   <section class="stats">
    <div><small>T${t}　可用 SP</small><b>${turn.start}<span> / ${p.cap}</span></b></div>
    <div class="${turn.spent > turn.start ? 'bad' : ''}"><small>预付 · 行动回收</small><b>−${turn.spent}<span class="mint"> +${turn.gain}</span></b></div>
    <div><small>行动后 → 下轮</small><b>${turn.end}<span> → ${turn.next}</span></b></div>
    <div><small>本轮连锁 · 直伤估算</small><b>${turn.links}<span> / ${fmt(turn.damage)}</span></b></div>
    <div title="全轴 ${num(res.total)} · ${verdict}"><small>${res.kill && !res.errors ? '击杀动作超杀' : '全轴估算'} · ${verdict}</small><b class="${res.errors ? 'warn' : 'mint'}">${fmt(res.kill && !res.errors ? res.killDamage - p.hp : res.total)}</b></div>
   </section>
   <div class="strip"><div id="timeline">${res.turns.map((z, k) => btn('turn', `<b>T${z.t}</b> <small>${z.problems.length ? '! ' + z.problems.length + ' 处' : '余 ' + (z.start - z.spent)}</small>`, k, 'turn ' + (z.problems.length ? 'error ' : '') + (n === k ? 'active' : ''), `aria-pressed="${n === k}" title="${esc(z.problems.join(' / ') || '预付后剩余 ' + (z.start - z.spent) + ' SP')}"`)).join('')}</div>
   ${btn('append', '＋', '', 'icon', 'aria-label="追加回合" title="追加回合" ' + (p.rounds.length >= 20 ? 'disabled' : ''))}</div>
   ${
     issues.length
       ? `<div class="alert">${issues.map(esc).join('　·　')}。后续为假设试算。</div>`
       : res.errors
         ? `<div class="alert">方案有冲突，数值仅供预演。${btn(
             'turn',
             '定位首处冲突 →',
             res.turns.findIndex((x) => x.problems.length),
             'link'
           )}</div>`
         : ''
   }
   <div class="columns">
   <div class="stack">
   <section class="card">
   <div class="bar"><h2>出手顺序 <i>T${t}</i></h2><div class="tools">${btn('copy', '沿用上轮', '', 'link', n ? '' : 'disabled')}${btn('suggest', '试排顺序', '', 'accent', at >= 2 ? '' : 'disabled')}${btn('round', '回合设置')}</div></div>
   <div class="scroll"><table><thead><tr><th>顺位</th><th>队员</th><th>技能 / 服装</th><th>爆发</th><th>SP</th><th>冷却至</th><th class="right">估算直伤</th></tr></thead>
   <tbody>${turn.rows.map((row, j) => rowHtml(row, j, r, turn)).join('')}</tbody></table></div>
   ${at ? '' : '<div class="empty">先从模板添加队员，或创建自己的角色与技能。</div>'}
   <div class="foot">${btn('add', '＋ 添加队员', '', 'link', p.units.length >= T.limit(p) ? 'disabled' : '')}<small>${p.units.length}/${T.limit(p)}　拖动顺位或点箭头换序</small>${btn('wipe', '本轮全普攻', '', 'link')}${btn('draft', '试填普攻位', '', 'accent', at ? '' : 'disabled')}</div>
   </section>
   <section class="card events">
   <div class="bar"><h2>回合事件</h2>${btn('round', '编辑事件与备注', '', 'link')}</div>
   <div class="pad">
   ${p.mode === 'guild' ? `<div class="support"><label>兰斯洛特<select aria-label="兰斯洛特" data-set="hero">${opts(Object.entries(T.heroes), r.hero)}</select></label><small>开场充能估算 ${num(turn.gauge)} / 1000</small></div>` : ''}
   <div class="event"><b>T${t + 1}</b>　${esc(r.boss) || '未指定首领技能'}　<span>${r.area.length} 格 · 命中 ${turn.rows.filter((x) => x.hit).length} 人${r.clear ? ' · ≥' + r.clear + ' 个增益驱散' : ''}</span></div>
   ${turn.purged.length ? `<p class="bad">驱散　${turn.purged.map(title).join('、')}</p>` : ''}
   ${r.note ? `<p>${esc(r.note)}</p>` : ''}
   </div></section>
   </div>
   <div class="stack">
   <section class="card">
    <div class="bar"><h2>站位</h2><div class="switch">${btn('ally', '队友范围', '', enemy ? '' : 'active')}${btn('enemy', '首领覆盖', '', enemy ? 'active' : '')}</div></div>
    <div class="pad">
    ${tileBoard(r, turn, chosen)}
    ${enemy ? `<div class="foot">点格子标记受击${btn('full', '全屏', '', 'link')}${btn('none', '清空', '', 'link')}</div>` : `<p class="hint">选队员后点格子移动或交换，也可以拖动。<br>青框为技能范围，红色为首领覆盖。</p>`}
    ${
      chosen
        ? `<div class="focusbar">${token(focus)}<b>${title(focus)}</b>${btn('edit', '编辑技能', focus, 'link')}</div>
    <p class="hint">${esc(chosen.s.name)}　${covered.length ? '覆盖 ' + covered.join('、') : '无友方范围'}<br>登场费 ${chosen.fee} · 减费 ${chosen.cut} · 行动时 ${chosen.live.length} 个增益</p>
    ${btn('hit', '命中设置与增益明细 →', focus, 'link')}`
        : ''
    }
    </div>
   </section>
   </div></div>
   <p class="fine">自由模式按可编辑参数估算直伤，未自动模拟持续伤害、首领行动与生存。模板面板为练习值。${btn('help', '了解计算规则', '', 'link')}</p>
  `;
    const line = $('timeline'),
      current = line.querySelector('.active');
    line.scrollLeft = timelineX;
    if (
      current.offsetLeft < line.scrollLeft ||
      current.offsetLeft + current.offsetWidth > line.scrollLeft + line.clientWidth
    )
      line.scrollLeft = current.offsetLeft - line.clientWidth / 2 + current.offsetWidth / 2;
    app.querySelector('.scroll').scrollLeft = sc;
  }

  function dialog(label, body, submit = '', wide = false) {
    popup.className = wide ? 'wide' : '';
    inside.innerHTML = `<div class="bar"><h2 id="dialogTitle">${label}</h2>${btn('close', '×', '', 'icon', 'aria-label="关闭"')}</div><form id="editForm"><div class="content">${body}</div><div class="alert" id="err" hidden></div>${submit ? `<div class="dialogend">${btn('close', '取消')}<button class="primary" type="submit">${submit}</button></div>` : ''}</form>`;
    if (!popup.open) popup.showModal();
    inside.querySelector('.content').scrollTop = 0;
  }
  function templates() {
    return `<div class="templates">${D.roster.map((u, k) => btn('template', `<b>${esc(u.name)}</b><small>${u.skills.map((s) => esc(s.name)).join(' / ')}</small>`, k)).join('')}${btn('template', '<b>＋ 从零创建</b><small>自填角色与服装</small>', -1)}</div>`;
  }
  function team() {
    modal = 'team';
    dialog(
      '编队与技能',
      `<p>${modeName()}　${p.units.length} / ${T.limit(p)}　可自定义角色，召唤物可指定登场回合。</p>
  ${p.units.map((u, i) => `<div class="crew">${token(i)}<span><b>${title(i)}</b><small>T${u.join} 登场　${u.skills.length} 套服装</small></span>${btn('edit', '编辑', i)}${btn('replace', '替换', i)}${btn('drop', '移除', i, 'red')}</div>`).join('')}
  <div class="tools">${btn('add', '＋ 添加队员', '', 'primary', p.units.length >= T.limit(p) ? 'disabled' : '')}${btn('borrow', '从其他方案选人')}</div>`
    );
  }
  function editUnit() {
    const u = temp,
      s = u.skills[skin],
      path = 'skills.' + skin + '.';
    const f = (k, label, min = 0, max = 100, step = 1) => field(path + k, label, s[k], min, max, step);
    const rows = s?.fx
      .map((e, j) => {
        const loc = path + 'fx.' + j + '.';
        return `<div class="effect"><div class="bar"><b>效果 ${j + 1}</b>${btn('delFx', '移除', j, 'link red')}</div>
    <div class="inputs">${select(loc + 'kind', '作用', e.kind, T.kinds)}${select(loc + 'area', '目标范围', e.area, T.areas)}
    ${field(loc + 'value', '基础值', e.value, 0, 10000, 0.01)}${field(loc + 'bonus', '每火增加', e.bonus, 0, 10000, 0.01)}
    ${field(loc + 'turns', '持续回合', e.turns, 1)}${field(loc + 'min', '最低爆发', e.min, 0, 3)}
    ${field(loc + 'cap', '叠层上限', e.cap, 1, 10)}${txt(loc + 'group', '合并计数名', e.group, 20, false)}
    ${box(loc + 'aura', '光环随位置移动', e.aura)}</div></div>`;
      })
      .join('');
    dialog(
      slot === p.units.length ? '添加队员' : '编辑队员与技能',
      `
    <div class="inputs">${txt('name', '角色名称', u.name)}${field('join', '登场 T（奇数）', u.join, 1, 39, 2)}${field('fee', '一次性登场 SP', u.fee)}
    ${field('atk', '攻击 / 魔力', u.atk, 0, 1e5, 0.01)}${field('rate', '暴击率 %', u.rate, 0, 1000, 0.01)}${field('crit', '暴击伤害 %', u.crit, 0, 1e4, 0.01)}${field('prop', '属性伤害 %', u.prop, 0, 1e4, 0.01)}</div>
    <h3>技能与服装</h3><div class="tools">${u.skills.map((x, j) => btn('tab', esc(x.name) || '未命名', j, skin === j ? 'active' : '')).join('')}
    ${btn('addSkill', '＋ 新技能', '', 'link', u.skills.length >= 16 ? 'disabled' : '')}</div>
    ${
      s
        ? `<div class="inputs">${txt(path + 'name', '技能名', s.name)}${f('sp', '基础 SP')}${f('cd', '冷却回合')}${f('gain', '行动回 SP')}
    ${f('max', '爆发上限', 0, 3)}${f('hits', '每部位段数', 0, 50)}${f('power', '每段倍率 %', 0, 1e5, 0.01)}${f('boost', '每火加倍率', 0, 1e4, 0.01)}${select(path + 'rule', '特殊规则', s.rule, T.special)}</div>
    <p>纯辅助技能段数填 0。相同技能内填同一合并计数名的效果只算一个增益。持续时间包含我方和敌方回合。改技能参数影响整条轴。</p>
    ${rows}
    <div class="foot">${btn('addFx', '＋ 新增效果', '', 'accent', s.fx.length >= 8 ? 'disabled' : '')}${btn('delSkill', '移除此技能', '', 'link red')}</div>`
        : '<p>只有普攻和待机，点上方新技能添加服装。</p>'
    }
    `,
      '保存队员',
      true
    );
  }
  function overview(printOnly = false) {
    const content = `<h3>${esc(p.name)}　·　${esc(p.enemy)}</h3><p>${modeName()}　${p.initial} 初始 SP · ${p.regen} 每轮回复 · ${res.errors} 处冲突 · 全轴直伤与手动补伤估算 ${num(res.total)}</p>
  <div class="overview">${res.turns
    .map((v, k) => {
      const r = p.rounds[k];
      return `<article><div class="bar"><h3>T${v.t}　${v.start} − ${v.spent} + ${v.gain} → ${v.end} SP</h3>${btn('go', '编辑', k, 'link')}</div>
    <div class="recard"><ol>${v.rows.map((x) => `<li>${title(x.i)}　<b>${esc(x.s.name)} ${x.b ? 'L' + x.b : ''}</b>　${T.nameAt(p, r.pos[x.i])} <small>${x.cost} SP</small></li>`).join('')}</ol>${tileBoard(r, v, null).replaceAll('chosen', '')}</div>
    <p>${r.hero ? T.heroes[r.hero] + ' / ' : ''}${esc(r.boss) || '无指定首领行动'}　累计 ${fmt(v.total)}</p>
    ${v.problems.length ? `<p class="bad">${esc(v.problems.join('　'))}</p>` : ''}${r.note ? `<p>${esc(r.note)}</p>` : ''}</article>`;
    })
    .join('')}</div>`;
    $('paper').innerHTML = content;
    if (printOnly) return;
    modal = 'overview';
    dialog(
      '整轴总览',
      `<div class="tools">${btn('poster', '导出排轴图 PNG', '', 'primary')}${btn('print', '打印 / 存为 PDF')}${btn('export', '导出方案 JSON')}</div>` +
        content.replaceAll('data-act="tile"', 'disabled'),
      '',
      true
    );
  }
  window.addEventListener('beforeprint', () => overview(true));
  function openModal(type, k) {
    modal = type;
    const r = p.rounds[n],
      t = res.turns[n];
    switch (type) {
      case 'new':
        temp = { mode: p.mode, style: 'empty', name: '我的排轴', length: p.mode === 'guild' ? 8 : 6 };
        return dialog(
          '创建方案',
          `<div class="inputs">${txt('name', '方案名', temp.name)}${select('mode', '模式', p.mode, { guild: '公会联合战 · 5 × 5', hunt: '魔兽追踪者 · 3 × 4' })}${select('style', '起点', temp.style, { empty: '空白编队', basic: '练习队 · 全普攻', demo: '练习队 · 示例轴', copy: '复制当前方案' })}${field('length', '我方轮数', temp.length, 1, 20)}</div><p>新建会替换当前草稿，可以撤销。复制当前方案会保留原模式和长度。长期保留多个方案，请分别导出 JSON。</p>`,
          '开始排轴'
        );
      case 'settings':
        temp = T.copy(p);
        return dialog(
          '战斗设置',
          `<div class="inputs">${txt('name', '方案名称', p.name)}${txt('enemy', '首领名称', p.enemy)}
      ${field('hp', '首领生命', p.hp, 1, 1e14)}${field('def', '有效减伤 %', p.def, 0, 100, 0.01)}${field('chain', '每点连锁加伤 %', p.chain, 0, 100, 0.01)}
      ${field('initial', '初始 SP', p.initial, 0, 999)}${field('cap', 'SP 上限', p.cap, 1, 999)}${field('regen', '每轮回复 SP', p.regen, 0, 999)}${field('normal', '每次普攻回复', p.normal)}
      ${box('allCrit', '全程必暴', p.allCrit)}</div>
      <p>新建时可换模式。首领技能、受击范围和手动补伤可在每一轮单独设置。暴率超过 100% 的部分按六倍转化为暴伤。</p>`,
          '保存设置'
        );
      case 'round':
        temp = T.copy(r);
        return dialog(
          'T' + t.t + ' · 回合设置',
          `<div class="inputs">${txt('boss', '首领行动', r.boss, 40, false)}${field('clear', '受击驱散门槛（0 关）', r.clear, 0, 99)}
      ${field('delta', '下轮额外 SP（可负）', r.delta, -999, 999)}${field('scale', '本轮直伤系数 %', r.scale, 0, 1000, 0.01)}
      ${field('extra', '额外伤害（手填）', r.extra, 0, 1e14)}${txt('note', '操作备注', r.note, 160, false)}</div>
      <p>点主界面的「首领覆盖」绘制范围。受击且敌方行动时增益数达到门槛会被驱散。额外伤害可记入持续伤害或协助攻击，不参与连锁。</p>
      <div class="tools">${btn('clone', '复制到下一轮', '', '', p.rounds.length >= 20 ? 'disabled' : '')}${btn('insert', '插入空白轮', '', '', p.rounds.length >= 20 ? 'disabled' : '')}${btn('deleteRound', '删除本轮', '', 'red', p.rounds.length === 1 ? 'disabled' : '')}</div>`,
          '应用到本轮'
        );
      case 'team':
        return team();
      case 'add':
      case 'replace':
        slot = type === 'add' ? p.units.length : k;
        return dialog(
          type === 'add' ? '添加队员' : '替换 ' + title(k),
          `<p>选择可编辑的练习模板，或从零创建。${type === 'replace' ? '替换后该位置的动作恢复为普攻，原有顺位和位置保留。' : ''}</p>` +
            templates()
        );
      case 'draft': {
        const d = T.draft(p, n);
        temp = d.plan;
        const names = d.changes.map(
          ({ n: idx, i, id }) =>
            `<li>T${2 * idx + 1}　${title(i)}　→　${esc(p.units[i].skills[id - 1].name)}</li>`
        );
        return dialog(
          '试填普攻位',
          `<p>从 T${t.t} 起按出手顺序，为普攻位依次尝试角色技能列表中的第一套可用服装，默认不加爆发。保留手动技能、待机、站位和命中设定。只接受整轴无冲突的改动。</p><p>共试算 ${d.attempts} 次，填入 ${names.length} 个动作。${d.limited ? '已达本次尝试上限。' : ''}这是可编辑的草案，不保证提高伤害。</p><h3>全轴估算　${fmt(res.total)} → ${fmt(d.result.total)}</h3><ul>${names.join('')}</ul>`,
          names.length ? '应用试填' : ''
        );
      }
      case 'hit': {
        slot = k;
        const x = t.rows.find((z) => z.i === k);
        temp = T.copy(x.a);
        const buffs = (list) =>
          list.length
            ? list.map((b) => `<li>${esc(b.label)} <small>至 T${b.end - 1}</small></li>`).join('')
            : '<li>无</li>';
        return dialog(
          title(k) + ' · ' + esc(x.s.name),
          `<div class="inputs">${field('parts', '命中部位数', temp.parts, 1, 25)}${field('weak', '其中弱点数', temp.weak, 0, 25)}</div>
      <p>弱点按双倍。每次默认命中第 1 个部位，多个部位视为从第 1 个起连续覆盖。行动前首部位 ${x.fromChain} 链，本次直伤估算 ${num(x.damage)}。</p>
      <h3>行动时 · ${x.live.length} 个增益</h3><ul>${buffs(x.live)}</ul><h3>敌方行动前 · ${x.final.length} 个增益${x.purged ? ' · 触发驱散' : ''}</h3><ul>${buffs(x.final)}</ul>`,
          '保存命中'
        );
      }
      case 'suggest': {
        const list = T.suggest(p, n);
        pitch = list[0];
        const better = pitch.order.join() !== r.order.join();
        return dialog(
          'T' + t.t + ' · 试排顺序',
          `<p>固定其他回合、站位和技能，比较原序和单次两人交换，共 ${list.length} 种。优先减少冲突，再看首次击杀回合、击杀动作结束时的伤害。均未击杀则比较总伤。</p>
      <h3>${better ? '推荐顺序' : '当前顺序已是本轮候选最优之一'}</h3>
      <p>${pitch.order
        .filter((i) => p.units[i].join <= t.t)
        .map(title)
        .join(' → ')}</p>
      <p>冲突 ${res.errors} → ${pitch.errors}　累计估算 ${num(res.total)} → ${num(pitch.total)}</p>
      <p>${res.kill ? 'T' + res.kill + ' 超杀 ' + num(res.killDamage - p.hp) : '未击杀'} → ${pitch.kill ? 'T' + pitch.kill + ' 超杀 ' + num(pitch.score - p.hp) : '未击杀'}</p>
      <p>仅用于比较简化直伤模型。${pitch.errors ? '仍有冲突，请先修正。' : ''}</p>`,
          better ? '应用推荐顺序' : ''
        );
      }
      case 'overview':
        return overview();
      case 'help':
        return dialog(
          '第一次排轴',
          `<ol><li>点「新建」选公会战或魔兽追踪者，空白队伍从「添加队员」开始。也能直接修改练习队。</li>
    <li>用「编队与技能」改面板、技能、效果和登场回合。点技能下拉框选择动作。拖动顺位或点击上下箭头换序。</li>
    <li>点队员后点棋盘移动，点有人的格子交换。切到首领覆盖可画受击格。点伤害数字查看增益和命中部位。</li>
    <li>行动开始统一预付 SP，回能不能支付本轮技能。冷却按我方奇数回合显示。客栈末位指向首位，湖畔庇佑只清已有冷却。</li>
    <li>打开「整轴总览」导出 PNG、打印或保存 PDF。导出 JSON 保存可编辑副本。仅当前草稿自动保存，换设备先导出。</li></ol>
    <h3>适用边界</h3><p>练习数值允许改写，只估算直接伤害。增益按生效范围与同技能合并名计数，标记类效果只参与计数。默认同一轮按相同部位顺序叠连锁。不会自动识别首领血线、存活、盾、持续伤害或真实敌方站位。跨轮伤害、连锁保留等特殊机制需另核。兰斯洛特只检查指令窗口、充能和湖畔重置。召唤物请手动增加角色并设登场时间与费用。</p><p>输入只在本机处理。导入旧档可转为可编辑草稿，原始精算请用完整版中的专项复算。反馈问题建议用虚构数据。</p>`
        );
    }
  }

  let refs = [],
    replacing = false,
    borrowing = false,
    library,
    archive;
  function beginUnit(u, replace) {
    modal = 'edit';
    skin = 0;
    temp = T.copy(u);
    replacing = replace;
    refs = temp.skills.map((_, i) => i + 1);
    editUnit();
  }
  function fail(e) {
    const message = e.message || String(e);
    if (popup.open && $('err')) {
      $('err').hidden = false;
      $('err').textContent = message;
    } else toast(message);
  }
  function finish() {
    if (modal === 'new') {
      const { mode, name, style, length } = temp;
      change(
        () => {
          if (style !== 'copy') {
            const ex = D.example(mode);
            p =
              style === 'empty'
                ? T.create(mode, [], length)
                : style === 'basic'
                  ? T.create(mode, ex.units, length)
                  : ex;
            p.rounds = p.rounds.slice(0, length);
            while (p.rounds.length < length) p.rounds.push(T.round(p, p.rounds.at(-1)));
          }
          p.name = name.trim();
        },
        () => {
          n = 0;
          focus = 0;
          enemy = false;
        }
      );
    }
    if (modal === 'settings' || modal === 'draft')
      change(() => {
        p = temp;
      });
    if (modal === 'round')
      change(() => {
        p.rounds[n] = temp;
      });
    if (modal === 'edit') {
      change(
        () => {
          if (slot === p.units.length) T.appendUnit(p, temp);
          else {
            p.units[slot] = temp;
            for (const r of p.rounds) {
              const a = r.actions[slot],
                idx = refs.indexOf(a.id);
              if (replacing || (a.id > 0 && idx < 0)) r.actions[slot] = T.action();
              else if (a.id > 0) {
                a.id = idx + 1;
                a.b = Math.min(a.b, temp.skills[idx].max);
              }
            }
          }
        },
        () => {
          focus = slot;
          enemy = false;
          if (temp.join > 2 * n + 1) n = Math.min((temp.join - 1) / 2, p.rounds.length - 1);
        }
      );
      if (temp.join > p.rounds.length * 2 - 1) toast('此队员在计划结束后才登场，请增加回合或提前登场。');
    }
    if (modal === 'hit')
      change(
        () => (p.rounds[n].actions[slot] = temp),
        () => {
          focus = slot;
        }
      );
    if (modal === 'suggest') change(() => (p.rounds[n].order = [...pitch.order]));
    popup.close();
  }
  inside.addEventListener('input', (e) => {
    const el = e.target,
      k = el.dataset.f;
    if (!k) return;
    const parts = k.split('.'),
      last = parts.pop();
    const data = parts.reduce((o, k) => o[k], temp);
    data[last] =
      el.type === 'checkbox' ? el.checked : el.type === 'number' ? el.valueAsNumber : el.value;
    if (modal === 'new' && k === 'mode') {
      const len = inside.querySelector('[data-f="length"]');
      if (!len.dataset.touched) len.value = temp.length = temp.mode === 'guild' ? 8 : 6;
    }
    if (modal === 'new' && k === 'length') el.dataset.touched = 'yes';
  });
  inside.addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      finish();
    } catch (ex) {
      fail(ex);
    }
  });
  function save() {
    const blob = new Blob([JSON.stringify(T.clean(p), null, 2)], { type: 'application/json' });
    download(blob, 'json');
  }
  function download(blob, extension) {
    if (!blob) {
      fail(new Error('图片生成失败，请尝试打印或减少轮数'));
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Tide-' + p.name.replace(/[^\p{L}\p{N}_-]/gu, '_') + '.' + extension;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  $('file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw Error('请使用 3 MiB 以内的回放文件');
      const raw = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      if (
        !borrowing &&
        Array.isArray(raw?.cases) &&
        raw.cases.length > 0 &&
        raw.cases.length <= 64 &&
        !raw.format
      ) {
        archive = raw;
        modal = 'convert';
        dialog(
          '选择要转入的专项回放',
          `<p>选择一条转为自由草稿。保留动作、顺序、爆发和站位，采用自由模式的估算规则，不继承旧版的固定路线或伤害结果。首领行动和部位需另设。</p><div class="templates">${raw.cases.map((c, i) => btn('convert', esc(String(c?.name || '方案 ' + (i + 1)).slice(0, 40)), i)).join('')}</div>`
        );
        return;
      }
      const data = T.clean(raw);
      if (borrowing) {
        library = data.units;
        if (!library.length) throw Error('该方案没有队员');
        dialog(
          '从其他方案选人',
          `<div class="templates">${library.map((u, i) => btn('borrowUnit', esc(u.name) + ' · ' + u.skills.length + ' 套服装', i)).join('')}</div>`
        );
      } else {
        change(
          () => {
            p = data;
          },
          () => {
            n = 0;
            focus = 0;
            enemy = false;
          }
        );
        toast('已导入方案，撤销可返回之前的草稿');
      }
    } catch (ex) {
      fail(new Error('未载入文件。' + (ex instanceof SyntaxError ? '不是有效的 JSON。' : ex.message)));
    } finally {
      e.target.value = '';
      borrowing = false;
    }
  });
  function dispatch(act, k) {
    const r = p.rounds[n],
      t = res.turns[n],
      seq = t.rows.map((x) => x.i);
    const refresh = (fn) => {
      const sy = inside.querySelector('.content').scrollTop;
      fn();
      editUnit();
      inside.querySelector('.content').scrollTop = sy;
    };
    switch (act) {
      case 'edit':
        slot = k;
        return beginUnit(p.units[k], false);
      case 'new':
      case 'team':
      case 'help':
      case 'settings':
      case 'round':
      case 'overview':
      case 'add':
      case 'replace':
      case 'hit':
      case 'suggest':
      case 'draft':
        return openModal(act, k);
      case 'close':
        archive = null;
        return popup.close();
      case 'convert': {
        const imported = D.convert(archive, k);
        change(
          () => {
            p = imported;
          },
          () => {
            n = 0;
            focus = 0;
            enemy = false;
          }
        );
        popup.close();
        archive = null;
        toast('已转入可编辑草稿，请核对命中与首领事件。');
        return;
      }
      case 'turn':
      case 'go':
        popup.close();
        n = k;
        return render();
      case 'pick':
        focus = k;
        enemy = false;
        return render();
      case 'enemy':
      case 'ally':
        enemy = act === 'enemy';
        return render();
      case 'tile':
        if (enemy)
          change(() => {
            if (r.area.includes(k)) r.area = r.area.filter((c) => c !== k);
            else r.area.push(k);
          });
        else if (focus !== -1 && r.pos[focus] !== k) change(() => T.move(r, focus, k));
        return;
      case 'full':
      case 'none':
        return change(() => (r.area = act === 'full' ? T.range(T.size(p)) : []));
      case 'up':
      case 'down': {
        const target = seq[seq.indexOf(k) + (act === 'up' ? -1 : 1)];
        if (target !== undefined)
          change(
            () => T.reorder(r, k, target),
            () => {
              focus = k;
            }
          );
        return;
      }
      case 'copy':
        return change(() => {
          const prev = p.rounds[n - 1];
          for (const f of ['order', 'pos', 'actions']) r[f] = T.copy(prev[f]);
        });
      case 'wipe':
        return change(() => (r.actions = p.units.map(() => T.action())));
      case 'append':
        return change(
          () => p.rounds.push(T.round(p, p.rounds.at(-1))),
          () => {
            n = p.rounds.length - 1;
          }
        );
      case 'clone':
      case 'insert': {
        if (!$('editForm').reportValidity()) return;
        change(
          () => {
            p.rounds[n] = temp;
            p.rounds.splice(n + 1, 0, act === 'clone' ? T.copy(temp) : T.round(p, temp));
          },
          () => n++
        );
        popup.close();
        return;
      }
      case 'deleteRound':
        change(() => p.rounds.splice(n, 1));
        popup.close();
        return;
      case 'undo':
      case 'redo':
        return jump(act);
      case 'drop':
        change(() => T.removeUnit(p, k));
        team();
        return;
      case 'template':
        return beginUnit(k < 0 ? T.unit() : D.roster[k], true);
      case 'borrowUnit':
        slot = p.units.length;
        return beginUnit(library[k], true);
      case 'tab':
        skin = k;
        return editUnit();
      case 'addSkill':
        refs.push(null);
        skin = temp.skills.push(T.skill()) - 1;
        return editUnit();
      case 'delSkill':
        temp.skills.splice(skin, 1);
        refs.splice(skin, 1);
        skin = Math.max(0, skin - 1);
        return editUnit();
      case 'addFx':
        temp.skills[skin].fx.push(T.effect());
        editUnit();
        inside.querySelector('.content').scrollTop = inside.querySelector('.content').scrollHeight;
        return;
      case 'delFx':
        return refresh(() => temp.skills[skin].fx.splice(k, 1));
      case 'print':
        popup.close();
        return window.print();
      case 'poster':
        return drawTideChart(p, res).toBlob((blob) => download(blob, 'png'));
      case 'borrow':
        if (p.units.length >= T.limit(p)) throw Error('请先移除一位队员');
        borrowing = true;
        return $('file').click();
      case 'import':
        borrowing = false;
        return $('file').click();
      case 'export':
        return save();
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) {
      try {
        dispatch(b.dataset.act, Number(b.dataset.k));
      } catch (err) {
        fail(err);
      }
    } else if (!e.target.closest('select') && e.target.closest('[data-row]')) {
      focus = Number(e.target.closest('[data-row]').dataset.row);
      enemy = false;
      render();
    }
  });
  app.addEventListener('change', (e) => {
    const { set, i } = e.target.dataset;
    if (!set) return;
    const idx = Number(i),
      r = p.rounds[n],
      v = Number(e.target.value);
    try {
      change(
        () => {
          if (set === 'hero') r.hero = v;
          if (set === 'skill') r.actions[idx] = T.action(v);
          if (set === 'burst') r.actions[idx].b = v;
        },
        () => {
          if (set !== 'hero') {
            focus = idx;
            enemy = false;
          }
        }
      );
      const ctrl = app.querySelector(
        `[data-set="${set}"]${set === 'hero' ? '' : '[data-i="' + idx + '"]'}`
      );
      ctrl?.focus({ preventScroll: true });
    } catch (ex) {
      fail(ex);
    }
  });
  app.addEventListener('dragstart', (e) => {
    const x = e.target.closest('[data-drag]');
    if (!x) return;
    drag = { kind: x.dataset.drag, i: Number(x.dataset.index) };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'tide');
  });
  function target(e) {
    return drag && e.target.closest(drag.kind === 'pos' ? '[data-tile]' : '[data-row]');
  }
  function unmark() {
    app.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
  }
  app.addEventListener('dragover', (e) => {
    const dest = target(e);
    if (dest) {
      e.preventDefault();
      unmark();
      dest.classList.add('over');
    }
  });
  app.addEventListener('drop', (e) => {
    const dest = target(e);
    if (!dest) return;
    e.preventDefault();
    const { kind, i } = drag;
    drag = null;
    change(
      () =>
        kind === 'pos'
          ? T.move(p.rounds[n], i, Number(dest.dataset.tile))
          : T.reorder(p.rounds[n], i, Number(dest.dataset.row)),
      () => {
        focus = i;
        enemy = false;
      }
    );
  });
  app.addEventListener('dragend', () => {
    drag = null;
    unmark();
  });
  document.addEventListener('keydown', (e) => {
    if (popup.open || e.target.closest('input,textarea,select') || (!e.ctrlKey && !e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (['z', 'y', 's'].includes(k)) {
      e.preventDefault();
      if (k === 's') save();
      else jump(k === 'y' || e.shiftKey ? 'redo' : 'undo');
    }
  });
  render();
})();

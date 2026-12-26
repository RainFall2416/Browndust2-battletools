'use strict';
const viewer = makeReplay(createRaid13, createRaid15);
const el = (id) => document.getElementById(id);
const num = (n) => n.toLocaleString('zh-TW');
let data, session, result, index, example, round, actor;
const node = (type, text) => {
  const n = document.createElement(type);
  n.textContent = text;
  return n;
};
function button(label, onClick) {
  const n = node('button', label);
  n.type = 'button';
  n.onclick = onClick;
  return n;
}
function select(input, i, sample) {
  const next = viewer.session(input, i),
    out = next.run();
  if (!out || !out.trace?.length) throw new Error('目前回放未透過費用、冷卻或回合規則驗證');
  data = input;
  session = next;
  result = out;
  index = i;
  example = sample;
  el('cases').replaceChildren(
    ...data.cases.map((x, n) => new Option(String(SolverName(x.name) || '方案 ' + (n + 1)).slice(0, 48), n))
  );
  el('cases').selectedIndex = index;
  el('damage').textContent = num(result.total);
  const diff = result.total - session.m.boss.HP;
  el('label').textContent = diff >= 0 ? '溢出傷害' : '目標剩餘生命';
  el('remaining').textContent = num(Math.abs(diff));
  el('status').textContent = result.death
    ? 'T' + result.death + ' 陣亡'
    : result.kill
      ? 'T' + result.kill + ' 擊殺'
      : '未擊殺';
  el('best').textContent = '';
  el('notice').textContent = sample
    ? '虛構三輪示範 · 費用與面板僅供試用，不作為實戰依據。'
    : '本機回放 · 請核對技能版本、增益計數和輔助存活。';
  show(0);
}
function show(n) {
  round = n;
  actor = null;
  const t = result.trace[n];
  el('turns').replaceChildren(
    ...result.trace.map((s, j) => {
      const b = button('T' + s.t, () => show(j));
      b.setAttribute('aria-pressed', n === j ? 'true' : 'false');
      return b;
    })
  );
  el('headline').textContent = 'T' + t.t + '  行動順序' + (t.g ? '  ·  ' + SolverName(session.m.hero[t.g]) : '');
  el('mana').replaceChildren(
    ...[
      '可用 ' + t.start,
      '消耗 ' + t.spend,
      '預付餘 ' + (t.start - t.spend),
      '行動後 ' + t.end + ' SP',
    ].map((s) => node('span', s))
  );
  draw();
}
function draw() {
  const m = session.m,
    t = result.trace[round],
    rows = [];
  for (const c of t.costs) {
    rows.push({
      ...c,
      title: c.a === 5 ? 'ET 一號機' : SolverName(m.roles[c.a]),
      short: c.a === 5 ? 'E1' : SolverName(m.roles[c.a])[0],
    });
    const b = t.support.second;
    if (c.a === 5 && b)
      rows.push({
        a: 8,
        k: b.skill ? 14 : 0,
        pos: b.pos,
        b: 0,
        sp: b.skill,
        title: 'ET 二號機',
        short: 'E2',
      });
  }
  const focus = rows.find((c) => c.a === actor) || rows.find((c) => c.k >= 1 && c.k <= 3) || rows[0];
  const covered = m.supportRange(focus.k, focus.pos);
  const focusOn = (c) => {
    actor = c.a;
    draw();
  };
  el('list').replaceChildren(
    ...rows.map((r, i) => {
      const n = document.createElement('tr');
      if (r === focus) n.className = 'active';
      const name = node('td', '');
      name.append(button(r.title, () => focusOn(r)));
      const ready = r.k && r.a !== 8 ? t.ready[r.k] : 0;
      n.append(
        node('td', i + 1),
        name,
        ...[SolverName(m.name[r.k]), r.b ? 'L' + r.b : '—', r.sp, ready > t.t ? 'T' + ready : '—', m.loc(r.pos)].map(
          (x) => node('td', x)
        )
      );
      return n;
    })
  );
  const cells = [];
  for (let row = 0; row < 5; row++)
    for (let col = 4; col >= 0; col--) {
      const pos = row * 5 + col,
        r = rows.find((c) => c.pos === pos);
      const tile = r ? button(r.short, () => focusOn(r)) : node('span', m.loc(pos));
      if (r) tile.setAttribute('aria-label', r.title + ' ' + m.loc(pos));
      if (r === focus) tile.className = 'focus';
      else if (covered.includes(pos)) tile.className = 'covered';
      cells.push(tile);
    }
  el('board').replaceChildren(...cells);
  const others = rows.filter((r) => r !== focus && covered.includes(r.pos)).map((c) => c.title);
  const hint =
    focus.k === 6
      ? '客棧效果給下一位行動者 ' + SolverName(m.roles[focus.next])
      : covered.length
        ? '範圍內隊友 ' + (others.join('、') || '無')
        : '此技能未標記友方範圍';
  el('help').textContent = focus.title + ' · ' + SolverName(m.name[focus.k]) + ' · ' + hint + '。點選其他角色切換。';
}
function warn(e) {
  el('cases').selectedIndex = index;
  el('notice').textContent = '未載入，仍顯示原方案。' + String(e.message).slice(0, 90);
}
el('cases').onchange = () => {
  try {
    select(data, el('cases').selectedIndex, example);
  } catch (e) {
    warn(e);
  }
};
el('reset').onclick = () => select(exampleArchive(), 0, true);
el('load').onclick = () => el('file').click();
el('file').onchange = async () => {
  const f = el('file').files[0];
  if (!f) return;
  try {
    if (f.size > 4 * 1024 * 1024) throw new Error('請使用 4 MiB 以內的 JSON 檔案');
    const input = JSON.parse((await f.text()).replace(/^\uFEFF/, ''));
    if (!Array.isArray(input.cases) || !input.cases.length || input.cases.length > 64)
      throw new Error('回放需包含 1 至 64 個方案');
    select(input, 0, false);
  } catch (e) {
    warn(e);
  } finally {
    el('file').value = '';
  }
};
el('save').onclick = () => {
  const link = document.createElement('a');
  link.download = 'demo.json';
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(exampleArchive(), null, 2)], { type: 'application/json' })
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
el('search').onclick = () => {
  const choices = viewer.explore(session),
    best = choices[0];
  const actors = best?.order.map((a) => SolverName(session.m.roles[a])).join(' → ');
  el('best').textContent = best
    ? '透過初篩 ' +
      choices.length +
      ' 種 · 最高累計 ' +
      num(best.total) +
      '。' +
      actors +
      (result.trace.at(-1).support.second ? '。二號機緊隨一號機。' : '')
    : '本輪沒有透過初篩的順序。';
};
select(exampleArchive(), 0, true);

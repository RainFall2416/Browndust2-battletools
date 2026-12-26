'use strict';
(() => {
  const T = Solver,
    D = SolverTeams,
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
  const num = (n) => n.toLocaleString('zh-TW', { maximumFractionDigits: 2 }),
    fmt = (n) =>
      n >= 1e8 ? (n / 1e8).toFixed(2) + ' 億' : n >= 1e4 ? (n / 1e4).toFixed(1) + ' 萬' : num(n);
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
  const script = T.battle.raid?.template;
  const pending = T.battle.raid?.pendingId;
  const key = pending ? 'solver.draft.'+pending : script ? 'solver.fixed.'+T.battle.raid.fixedId : 'solver.route16.v1',
    history = [],
    future = [];
  let previousDraft;
  let p = pending ? T.create() : script ? T.clean(script) : SolverSixteen.preset(),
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
    previousDraft = !pending&&localStorage.getItem('tide.free.v1');
    const old = localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^solver\./,'tide.'));
    if (old && old.length < 3e6) p = T.clean(JSON.parse(old));
  } catch {
    storageBad = true;
  }
  const modeName = () => (p.mode === 'guild' ? '公會聯合戰' : '魔獸追蹤者');
  function toast(s) {
    $('toast').textContent = s;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($('toast').textContent = ''), 3400);
  }
  function store() {
    try {
      localStorage.setItem(key, JSON.stringify(T.recorded(p)));
      storageBad = false;
      saved = '已自動儲存';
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
      [-1, '待機'],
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
    <td><div class="rank"><span draggable="true" data-drag="order" data-index="${i}" title="拖曳調整順序">⠿ <b>${j + 1}</b></span><span class="arrows">
    ${btn('up', '▴', i, 'tiny', `aria-label="上移${title(i)}" ${j ? '' : 'disabled'}`)}
    ${btn('down', '▾', i, 'tiny', `aria-label="下移${title(i)}" ${j + 1 === turn.rows.length ? 'disabled' : ''}`)}</span></div></td>
    <td>${btn('pick', token(i) + `<span>${title(i)}<small>${T.nameAt(p, r.pos[i])}${row.hit ? ' · 受擊' : ''}${row.purged ? ' · 驅散' : ''}</small></span>`, i, 'pick', `title="選擇並查看${title(i)}"`)}</td>
    <td><select class="cast" data-set="skill" data-i="${i}" aria-label="${title(i)}的技能">${opts(choices, a.id)}</select></td>
    <td><select class="fire" data-set="burst" data-i="${i}" aria-label="${title(i)}的爆發" ${s.max ? '' : 'disabled'}>${opts(
      T.range(s.max + 1).map((l) => [l, l ? 'L' + l : '—']),
      b
    )}</select></td>
    <td class="sp" title="登場 ${row.fee} · 減費 ${row.cut} · 回收 ${row.gain}">${cost}${row.gain ? `<small>+${row.gain}</small>` : ''}</td>
    <td class="cd">${row.issues.length ? '衝突' : row.free ? '變身' : row.next ? 'T' + row.next : '—'}</td>
    <td class="right">${btn('hit', turn.blocked?'未執行':row.links ? `${fmt(row.damage)}<small>${row.parts.length} 部位 · ${row.links} 連鎖</small>` : '輔助', i, 'hit', `title="設定命中部位或檢視增益"`)}</td>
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
        aura = !enemy && chosen?.auras.some(a => a.cells.includes(k)),
        covered = !enemy && chosen?.cells.has(k),
        danger = (turn.area||r.area).includes(k);
      const classes = [
        'tile',
        danger ? 'danger' : '',
        live && danger ? 'struck' : '',
        covered ? 'covered' : '',
        aura ? 'aura' : '',
        selected ? 'chosen' : '',
      ].join(' ');
      const label =
        T.nameAt(p, k) +
        (live ? ' ' + p.units[who].name : '') +
        (danger ? ' 受擊' : '') +
        (aura ? ' 光環範圍' : '') +
        (covered ? ' 已覆蓋' : '');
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
    const actual = res.native16 && SolverSixteen.measurement(p, n);
    const verdict = res.errors
      ? res.errors + ' 處衝突'
      : res.kill
        ? '預估 T' + res.kill + ' 擊殺'
        : '預估剩餘 ' + fmt(p.hp - res.total);
    const at = turn.rows.length;
    const sc = app.querySelector('.scroll')?.scrollLeft || 0;
    const timelineX = $('timeline')?.scrollLeft || 0;
    app.innerHTML = `
   <div class="sub">
   <div><div class="kicker">${pending?'首領暫定 · 自由試算 · ':res.native16?(p.units.length===8?'單 ET 專項複算 · ':'雙 ET 專項複算 · '):res.fallback?'自由試算 · ':''}${modeName()}　/　${esc(p.enemy)}　·　${p.units.length} 人</div>
   ${btn('settings', esc(p.name) + ' <span>✎</span>', '', 'name', 'title="編輯方案與戰鬥參數"')}</div>
   <div class="tools"><small>${storageBad ? '無法在本機儲存，請匯出' : saved || '本機草稿'}</small>
     ${btn('undo', '↶', '', 'icon', `title="復原" aria-label="復原" ${history.length ? '' : 'disabled'}`)}${btn('redo', '↷', '', 'icon', `title="重做" aria-label="重做" ${future.length ? '' : 'disabled'}`)}
     ${previousDraft?btn('previousDraft','載入舊草稿','','link'):''}${btn('team', '編隊與技能')}${btn('settings', '戰鬥設定')}${btn('overview', '排軸總覽', '', 'accent')}
   </div></div>
   ${res.fallback?'<div class="alert">目前配置超出第 16 套專項引擎的適用範圍，以下為自由試算。蘭斯洛特傷害與血量階段未套用。</div>':''}
   ${res.native16&&res.errors&&!turn.problems.length?'<div class="alert">'+esc(res.turns.find(v=>v.problems.length).problems.join('　'))+'。累計傷害只計入可執行的回合。</div>':''}
   <section class="stats">
    <div><small>T${t}　可用 SP</small><b>${turn.start}<span> / ${p.cap}</span></b></div>
    <div class="${turn.spent > turn.start ? 'bad' : ''}"><small>預付 · 行動回收</small><b>−${turn.spent}<span class="mint"> +${turn.gain}</span></b></div>
    <div><small>行動後 → 下輪</small><b>${turn.blocked?'—':turn.end}<span> → ${turn.blocked?'—':turn.next}</span></b></div>
    <div><small>本輪連鎖 · 當輪預估傷害</small><b>${turn.links}<span> / ${fmt(turn.roundDamage)}</span></b></div>
    <div title="全軸 ${num(res.total)} · ${verdict}"><small>${res.kill && !res.errors ? '擊殺時溢出傷害' : '全軸估算'} · ${verdict}</small><b class="${res.errors ? 'warn' : 'mint'}">${fmt(res.kill && !res.errors ? res.killDamage - p.hp : res.total)}</b></div>
   </section>
   <div class="strip"><div id="timeline">${res.turns.map((z, k) => btn('turn', `<b>T${z.t}</b> <small>${z.problems.length ? '! ' + z.problems.length + ' 處' : '餘 ' + (z.start - z.spent)}</small>`, k, 'turn ' + (z.problems.length ? 'error ' : '') + (n === k ? 'active' : ''), `aria-pressed="${n === k}" title="${esc(z.problems.join(' / ') || '預付後剩餘 ' + (z.start - z.spent) + ' SP')}"`)).join('')}</div>
   ${btn('append', '＋', '', 'icon', 'aria-label="追加回合" title="追加回合" ' + (p.rounds.length >= 20 ? 'disabled' : ''))}</div>
   ${
     issues.length
       ? `<div class="alert">${issues.map(esc).join('　·　')}。後續回合僅供試算。</div>`
       : res.errors
         ? `<div class="alert">方案有衝突，數值僅供預演。${btn(
             'turn',
             '前往第一處衝突 →',
             res.turns.findIndex((x) => x.problems.length),
             'link'
           )}</div>`
         : ''
   }
   <div class="columns">
   <div class="stack">
   <section class="card">
   <div class="bar"><h2>出手順序 <i>T${t}</i></h2><div class="tools">${btn('copy', '沿用上輪', '', 'link', n ? '' : 'disabled')}${btn('suggest', '試排順序', '', 'accent', at >= 2 ? '' : 'disabled')}${btn('round', '回合設定')}</div></div>
   <div class="scroll"><table><thead><tr><th>順位</th><th>隊員</th><th>技能 / 服裝</th><th>爆發</th><th>SP</th><th>冷卻至</th><th class="right">估算直傷</th></tr></thead>
   <tbody>${turn.rows.map((row, j) => rowHtml(row, j, r, turn)).join('')}</tbody></table></div>
   ${at ? '' : '<div class="empty">從資料庫新增隊員，或建立自己的角色與技能。</div>'}
   <div class="foot">${btn('add', '＋ 新增隊員', '', 'link', p.units.length >= T.limit(p) ? 'disabled' : '')}<small>${p.units.length}/${T.limit(p)}　拖曳順位或點箭頭換序</small>${btn('wipe', '本輪全普攻', '', 'link')}${btn('draft', '試填普攻位', '', 'accent', at ? '' : 'disabled')}</div>
   </section>
   <section class="card events">
   <div class="bar"><h2>回合事件</h2>${btn('round', '編輯事件與備註', '', 'link')}</div>
   <div class="pad">
   ${p.mode === 'guild' ? `<div class="support"><label>蘭斯洛特<select aria-label="蘭斯洛特" data-set="hero">${opts(Object.entries(T.heroes).map(([i,x])=>[i,+i?x:'未安排技能']), r.hero)}</select></label><small>開場充能估算 ${Math.floor(turn.gauge/10)}% · ${turn.heroStatus}</small></div>` : ''}
   <div class="event"><b>T${t + 1}</b>　${esc(turn.boss||r.boss) || '未指定首領技能'}　<span>${(turn.area||r.area).length} 格 · 命中 ${turn.rows.filter((x) => x.hit).length} 人${(turn.clear??r.clear) ? ' · ≥' + (turn.clear??r.clear) + ' 個增益驅散' : ''}</span></div>
   <p><b>當輪預估傷害　${num(turn.roundDamage)}</b><br>直傷 ${num(turn.damage)}　持續 ${num(turn.dot)}　手填 ${num(turn.extra)}</p>
   ${actual ? `<p class="event"><b>實戰核對${actual.retry?' · 黛安娜 C5':''}</b>　SP ${actual.start} → ${actual.left}
   <br>實戰傷害 ${num(actual.damage)}　差額 ${num(Math.abs(turn.roundDamage-actual.damage))}
   <br>${actual.hp ? '首領剩餘生命 '+num(actual.hp) : 'T'+t+' 通關 · 含溢傷總計 '+num(actual.total)}</p>` : ''}
   ${turn.blocked?'<p class="bad">未執行本輪。站位與技能為計畫值。</p>':''}
   ${turn.events.map(e=>'<p>'+esc(e)+'</p>').join('')}
   <div class="tools">${btn('gearLog',r.completed?'已記錄裝備':'本輪裝備') }${btn('complete',r.completed?'更新本輪裝備紀錄':'完成本輪並記錄裝備','','accent')}</div>
   ${turn.purged.length ? `<p class="bad">驅散　${turn.purged.map(title).join('、')}</p>` : ''}
   ${r.note ? `<p>${esc(r.note)}</p>` : ''}
   </div></section>
   </div>
   <div class="stack">
   <section class="card">
    <div class="bar"><h2>站位</h2><div class="switch">${btn('ally', '隊友範圍', '', enemy ? '' : 'active')}${btn('enemy', '首領覆蓋', '', enemy ? 'active' : '')}</div></div>
    <div class="pad">
    ${tileBoard(r, turn, chosen)}
    ${enemy ? `<div class="foot">點格子標記受擊${btn('full', '全選', '', 'link')}${btn('none', '清空', '', 'link')}</div>` : `<p class="hint">先選隊員，再點格子移動或交換，也可以拖曳。<br>青框為技能範圍，紅色為首領覆蓋。</p>`}
    ${
      chosen
        ? `<div class="focusbar">${token(focus)}<b>${title(focus)}</b>${btn('edit', '編輯技能', focus, 'link')}${btn('replace', '替換試算', focus, 'link')}</div>
    <p class="hint">${esc(chosen.s.name)}　${covered.length ? '覆蓋 ' + covered.join('、') : '本次動作無友方範圍'}<br>登場費 ${chosen.fee} · 減費 ${chosen.cut} · 行動時 ${chosen.live.length} 個增益</p>
    ${chosen.auras.map(a => `<p class="hint aura-note">紫色虛線 · ${esc(a.name)} 光環<br>${T.areas[a.area]} · 持續至 T${a.end-1}<br>生效隊員　${a.targets.map(title).join('、') || '無'}</p>`).join('')}
    ${btn('hit', '命中設定與增益明細 →', focus, 'link')}`
        : ''
    }
    </div>
   </section>
   </div></div>
   <p class="fine">當輪估算含直傷、持續傷害與手填傷害。受擊需設定首領覆蓋及傷害。${btn('help', '瞭解計算規則', '', 'link')}</p>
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
    inside.innerHTML = `<div class="bar"><h2 id="dialogTitle">${label}</h2>${btn('close', '×', '', 'icon', 'aria-label="關閉"')}</div><form id="editForm"><div class="content">${body}</div><div class="alert" id="err" hidden></div>${submit ? `<div class="dialogend">${btn('close', '取消')}<button class="primary" type="submit">${submit}</button></div>` : ''}</form>`;
    if (!popup.open) popup.showModal();
    inside.querySelector('.content').scrollTop = 0;
  }
  function team() {
    modal = 'team';
    dialog(
      '編隊與技能',
      `<p>${modeName()}　${p.units.length} / ${T.limit(p)}　可自訂角色，召喚物可指定登場回合。</p>
  ${p.units.map((u, i) => `<div class="crew">${token(i)}<span><b>${title(i)}</b><small>T${u.join} 登場　${u.skills.length} 套服裝</small></span>${btn('edit', '編輯', i)}${btn('replace', '替換', i)}${btn('drop', '移除', i, 'red')}</div>`).join('')}
  <div class="tools">${btn('add', '＋ 新增隊員', '', 'primary', p.units.length >= T.limit(p) ? 'disabled' : '')}${btn('borrow', '從其他方案選人')}</div>`
    );
  }
  let trialId=0,trialBurst=0;
  function equipmentEditor(u){
    const options=[...T.battle.items.values()].filter(x=>!x.characterId||x.character===u.name);
    return T.battle.parts.map((part,j)=>{
      const available=options.filter(x=>x.part===part&&(!x.wornOnly||u.equipment.some(y=>y.id===x.weaponId)));
      const idx=u.equipment.findIndex(y=>T.battle.items.get(y.id)?.part===part);
      const piece=u.equipment[idx], w=T.battle.items.get(piece?.id);
      const choice=(key,label,values,selected)=>select('equipment.'+idx+'.'+key,label,selected,Object.fromEntries(values.map(x=>[x.key,(T.battle.labels[x.key]||x.key)+' '+x.value+x.unit])));
      return `<div class="inputs"><label>${available[0].slot}<select data-equip="${j}">${opts([['','未登錄'],...available.map(x=>[x.weaponId,x.name+(x.fixedRef?' · 魔獸 UR 固定 24 分':'')])],piece?.id||'')}</select></label>
        ${w?'<label>煉製分數<select data-ref="'+idx+'" '+(w.fixedRef?'disabled':'')+'>'+opts(w.fixedRef?[[24,'固定 24 分']]:[['','沿用角色'],...T.range(25).map(i=>[i,i+' 分'])],w.fixedRef??piece.override??'')+'</select></label>'+choice('main1','主詞條一',w.main1,piece.main1)+choice('main2','主詞條二',w.main2,piece.main2)+[0,1,2].map(k=>`<label>副詞條 ${k+1}<select data-sub="${idx}" data-index="${k}">${opts([['','無'],...w.sub.map(x=>[x.key,(T.battle.labels[x.key]||x.key)+' '+x.value+x.unit])],piece.subs[k]||'')}</select></label>`).join(''):''}</div>`;
    }).join('');
  }
  function updatePreview(){
    if(modal!=='edit'||!$('gearStats'))return;
    try{
      const u=T.battle.panel(temp);
      $('gearStats').textContent='目前面板　攻擊 / 魔法 '+num(u.atk)+'　生命 '+num(u.hp)+'　致命率 '+num(u.rate)+'%　致命傷害 '+num(u.crit)+'%　防禦 '+num(u.def)+'%　魔法抵抗 '+num(u.mr)+'%　屬性傷害 '+num(u.prop)+'%';
      if(!$('trialResult'))return;
      const test=T.copy(p);
      T.replace(test,slot,temp,n,trialId,trialBurst);
      const next=T.simulate(T.clean(test)).turns[n], prev=res.turns[n];
      const diff=next.roundDamage-prev.roundDamage;
      $('trialResult').textContent='T'+next.t+' 全隊預估傷害　'+num(prev.roundDamage)+' → '+num(next.roundDamage)+'（'+(diff>0?'+':'')+num(diff)+'）　直傷 '+num(next.damage)+'　持續 '+num(next.dot)+'　手填 '+num(next.extra)+(next.invalid?'　有衝突，僅供試算':'');
    }catch(e){ $('gearStats').textContent=e.message;if($('trialResult'))$('trialResult').textContent='請確認輸入值'; }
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
    <div class="inputs">${select(loc + 'kind', '作用', e.kind, T.kinds)}${select(loc + 'area', '目標範圍', e.area, T.areas)}
    ${field(loc + 'value', '基礎值', e.value, 0, 10000, 0.01)}${field(loc + 'bonus', '每級爆發增加', e.bonus, 0, 10000, 0.01)}
    ${field(loc + 'turns', '持續回合', e.turns, 1)}${field(loc + 'min', '最低爆發', e.min, 0, 3)}
    ${field(loc + 'cap', '疊層上限', e.cap, 1, 10)}${txt(loc + 'group', '合併計數名', e.group, 20, false)}
    ${box(loc + 'aura', '光環隨位置移動', e.aura)}</div></div>`;
      })
      .join('');
    dialog(
      slot === p.units.length ? '新增隊員' : '編輯隊員與技能',
      `
    ${replacing&&slot<p.units.length?`<div class="event"><b>替換 ${title(slot)} · 保留站位和順序</b><div class="inputs"><label>本輪動作<select id="trialId">${opts([[0,'普攻'],[-1,'待機'],...u.skills.map((s,j)=>[j+1,s.name])],trialId)}</select></label><label>爆發<select id="trialBurst">${opts(T.range((u.skills[trialId-1]?.max||0)+1).map(i=>[i,'L'+i]),trialBurst)}</select></label></div><p id="trialResult"></p>儲存才會替換。其他輪次此位置改為普攻，已完成的裝備紀錄保留。</div>`:''}
    <div class="inputs">${txt('name', '角色名稱', u.name)}${field('join', '登場 T（奇數）', u.join, 1, 39, 2)}${field('fee', '一次性登場 SP', u.fee)}
    ${select('atkType', '攻擊類型', u.atkType || '', { '': '未設定', 物: '物理', 魔: '魔法' })}
    ${select('attribute', '屬性', u.attribute || '無', { 無: '無', 光: '光', 暗: '暗', 火: '火', 水: '水', 風: '風' })}
    ${field('atk', '攻擊 / 魔力', u.atk, 0, 1e5, 0.01)}${field('rate', '致命率 %', u.rate, 0, 1000, 0.01)}${field('crit', '致命傷害 %', u.crit, 0, 1e4, 0.01)}${field('prop', '屬性傷害 %', u.prop, 0, 1e4, 0.01)}</div>
    <div class="inputs">${field('hp','生命',u.hp,1,1e8)}${field('def','防禦 %',u.def,0,1000,.01)}${field('mr','魔抗 %',u.mr,0,1000,.01)}${field('ref','煉製分數',u.ref,0,24)}</div>
    ${u.training?'<p>上方為基礎數值，另計刻印、覺醒、服裝永久能力、羈絆與收藏加成。</p><div class="inputs">'+select('training.bond','羈絆服裝',u.training.bond,Object.fromEntries([['','無'],...(T.battle.characters.get(u.name)?.costumes||[]).map(c=>[c.costumeId,c.costumeName])]))+field('training.hp','生命加成 %',u.training.hp,0,1000,.01)+field('training.atk','攻擊加成 %',u.training.atk,0,1000,.01)+field('training.rate','致命率加成 %',u.training.rate,0,1000,.01)+'</div>':''}
    <p id="gearStats"></p><details id="gearEditor"><summary>裝備 · ${u.equipment.length} / 5</summary><p>登錄裝備時請填入未穿戴的基礎數值，避免重複加成。魔獸 UR 固定 24 分，其他部位可單獨指定分數或沿用角色設定。</p>${equipmentEditor(u)}</details>
    <h3>技能與服裝</h3><div class="tools">${u.skills.map((x, j) => btn('tab', esc(x.name) || '未命名', j, skin === j ? 'active' : '')).join('')}
    ${btn('addSkill', '＋ 新技能', '', 'link', u.skills.length >= 16 ? 'disabled' : '')}</div>
    ${
      s
        ? `<div class="inputs">${txt(path + 'name', '技能名', s.name)}${f('sp', '基礎 SP')}${f('cd', '冷卻回合')}${f('gain', '行動回 SP')}
    ${f('max', '爆發上限', 0, 3)}${f('hits', '每部位段數', 0, 50)}${f('power', '每段倍率 %', 0, 1e5, 0.01)}${f('boost', '每級爆發增加倍率', 0, 1e4, 0.01)}${select(path + 'rule', '特殊規則', s.rule, T.special)}</div>
    <p>未設定攻擊類型時不套用物理或魔法限定增益。純輔助技能段數填 0。相同技能內填同一合併計數名的效果只算一個增益。持續時間包含我方和敵方回合。改技能參數影響整份排軸。</p>
    ${s.skinId==='Diana_3' && s.level===5 && s.potential ? btn('summonShield',s.fx.some(f=>f.kind==='barrier')?'停用 20% 防護罩潛能':'啟用 20% 防護罩潛能')+'　保留兩個消耗 SP 減少潛能。':''}
    ${rows}
    <div class="foot">${btn('addFx', '＋ 新增效果', '', 'accent', s.fx.length >= 8 ? 'disabled' : '')}${btn('delSkill', '移除此技能', '', 'link red')}</div>`
        : '<p>只有普攻和待機，點上方新技能新增服裝。</p>'
    }
    `,
      '儲存隊員',
      true
    );
    updatePreview();
  }
  function overview(printOnly = false) {
    const content = `<h3>${esc(p.name)}　·　${esc(p.enemy)}</h3><p>${modeName()}　${p.initial} 初始 SP · ${p.regen} 每輪恢復 · ${res.errors} 處衝突 · 全軸總傷害估算 ${num(res.total)}</p>
  <div class="overview">${res.turns
    .map((v, k) => {
      const r = p.rounds[k];
      return `<article><div class="bar"><h3>T${v.t}　${v.start} − ${v.spent} + ${v.gain} → ${v.end} SP</h3>${btn('go', '編輯', k, 'link')}</div>
    <div class="recard"><ol>${v.rows.map((x) => `<li>${title(x.i)}　<b>${esc(x.s.name)} ${x.b ? 'L' + x.b : ''}</b>　${T.nameAt(p, r.pos[x.i])} <small>${x.cost} SP</small></li>`).join('')}</ol>${tileBoard(r, v, null).replaceAll('chosen', '')}</div>
    <p>${r.hero ? T.heroes[r.hero] + ' / ' : ''}${esc(v.boss||r.boss) || '無指定首領行動'}　累計 ${fmt(v.total)}</p>
    ${v.problems.length ? `<p class="bad">${esc(v.problems.join('　'))}</p>` : ''}${r.note ? `<p>${esc(r.note)}</p>` : ''}</article>`;
    })
    .join('')}</div>`;
    $('paper').innerHTML = content;
    if (printOnly) return;
    modal = 'overview';
    dialog(
      '排軸總覽',
      `<div class="tools">${btn('poster', '匯出排軸圖 PNG', '', 'primary')}${btn('print', '列印 / 存為 PDF')}${btn('export', '匯出方案 JSON')}</div>` +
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
        temp = { mode: p.mode, style: p.mode==='guild'&&!pending?(script?'script':'route16'):'empty', name: '我的排軸', length: p.mode === 'guild' ? 8 : 6 };
        return dialog(
          '建立方案',
          `<div class="inputs">${txt('name', '方案名', temp.name)}${select('mode', '模式', p.mode, { guild: '公會聯合戰 · 5 × 5', hunt: '魔獸追蹤者 · 3 × 4' })}${select('style', '起始範本', temp.style, { empty: '空白編隊', basic: '練習隊 · 全普攻', demo: '練習隊 · 範例排軸', ...(temp.mode==='guild'&&!pending?script?{script:script.enemy}:{route16:'第 16 套 · 雙 ET · 97 層終爆',singleET:'單 ET · 客棧暖陽 · 水之統治者 Lv.15',water:'公會聯合戰 · 水之統治者 Lv.15'}:{}), copy: '複製目前方案' })}${field('length', '我方輪數', temp.length, 1, 20)}</div><p>${pending?'新首領暫定，目前僅供自由試算。':script?'本期固定劇本會沿用已驗證回合。':'水王專項支援七輪或八輪。'}新增方案會替換目前草稿，可以復原。複製目前方案會保留原模式和長度。長期保留多個方案，請分別匯出 JSON。</p>`,
          '開始排軸'
        );
      case 'settings':
        temp = T.copy(p);
        return dialog(
          '戰鬥設定',
          `<div class="inputs">${txt('name', '方案名稱', p.name)}${txt('enemy', '首領名稱', p.enemy)}
      ${field('hp', '首領生命', p.hp, 1, 1e14)}${field('def', '有效減傷 %', p.def, 0, 100, 0.01)}${field('chain', '每點連鎖加傷 %', p.chain, 0, 100, 0.01)}
      ${field('initial', '初始 SP', p.initial, 0, 999)}${field('cap', 'SP 上限', p.cap, 1, 999)}${field('regen', '每輪恢復 SP', p.regen, 0, 999)}${field('normal', '每次普攻恢復', p.normal)}
      ${p.route16?'<p>水王排軸採用專項傷害與 SP 計算。初始與每輪 SP、首領機制、角色或技能參數不相容時，會改為自由試算。</p>':p.waterRaid?'<p>水之統治者 Lv.15 會依預設隊員站位計算命中部位、弱點、屬性與首領階段。適用這場 T1 至 T15 的行動順序。</p>':''}${box('allCrit', '全程必定致命', p.allCrit)}</div>
      <p>新增時可換模式。首領技能、受擊範圍和手動補傷可在每一輪單獨設定。致命率超過 100% 的部分按六倍轉化為致命傷害。</p>`,
          '儲存設定'
        );
      case 'round':
        temp = T.copy(r);
        return dialog(
          'T' + t.t + ' · 回合設定',
          `<div class="inputs">${txt('boss', '首領行動', r.boss, 40, false)}${field('clear', '受擊驅散門檻（0 關）', r.clear, 0, 99)}
      ${field('delta', '下輪額外 SP（可負）', r.delta, -999, 999)}${field('scale', '本輪傷害係數 %', r.scale, 0, 1000, 0.01)}
      ${field('incoming','首領對每人造成的減傷前傷害',r.incoming??0,0,1e12)}${select('incomingType','攻擊類型',r.incomingType??'物',{物:'物理',魔:'魔法'})}
      ${field('extra', '額外傷害（手填）', r.extra, 0, 1e14)}${txt('note', '操作備註', r.note, 160, false)}</div>
      <p>在主畫面點選「首領覆蓋」，再繪製範圍。敵方行動時，受擊隊員的增益數若達到門檻，就會被驅散。輸入減傷前的單次攻擊傷害。額外傷害請勿重複填入已計算的持續傷害。</p>
      <div class="tools">${btn('clone', '複製到下一輪', '', '', p.rounds.length >= 20 ? 'disabled' : '')}${btn('insert', '插入空白輪', '', '', p.rounds.length >= 20 ? 'disabled' : '')}${btn('deleteRound', '刪除本輪', '', 'red', p.rounds.length === 1 ? 'disabled' : '')}</div>`,
          '套用至本輪'
        );
      case 'team':
        return team();
      case 'book':
      case 'add':
      case 'edit':
      case 'replace': {
        const existing = type === 'edit' ? p.units[k] : null;
        const replace = type === 'replace' || !!existing;
        slot = replace ? k : p.units.length;
        modal = 'book';
        dialog('角色與裝備', '<div id="book"></div>', '', true);
        SolverBook.mount($('book'), {
          esc, replace, full: !replace && slot >= T.limit(p),
          existing, legacy: existing && D.roster.find(u => u.name === existing.name),
          apply: (u, ids) => beginUnit(u, !ids, ids),
        });
        return;
      }
      case 'draft': {
        const d = T.draft(p, n);
        temp = d.plan;
        const names = d.changes.map(
          ({ n: idx, i, id }) =>
            `<li>T${2 * idx + 1}　${title(i)}　→　${esc(p.units[i].skills[id - 1].name)}</li>`
        );
        return dialog(
          '試填普攻位',
          `<p>從 T${t.t} 起按出手順序，為普攻位依次嘗試角色技能清單中的第一套可用服裝，預設不加爆發。保留手動技能、待機、站位和命中設定。只接受整軸無衝突的改動。</p><p>共試算 ${d.attempts} 次，填入 ${names.length} 個動作。${d.limited ? '已達本次嘗試上限。' : ''}這是可編輯的草案，不保證提高傷害。</p><h3>全軸估算　${fmt(res.total)} → ${fmt(d.result.total)}</h3><ul>${names.join('')}</ul>`,
          names.length ? '套用試填' : ''
        );
      }
      case 'hit': {
        slot = k;
        const x = t.rows.find((z) => z.i === k);
        temp = T.copy(x.a);
        const auto=p.waterRaid&&(res.native16||T.battle.waterTargets(p.units[k],r.pos[k],x.s,x.a));
        const buffs = (list) =>
          list.length
            ? list.map((b) => `<li>${esc(b.source)} · ${esc(b.label)} <small>T${b.start} 至 T${b.end - 1}，剩 ${b.remaining} 回合</small></li>`).join('')
            : '<li>無</li>';
        return dialog(
          title(k) + ' · ' + esc(x.s.name),
          `${auto?'<p>依水之統治者的部位和站位計算，命中 '+x.parts.length+' 個部位，其中 '+x.parts.filter(v=>v.weak).length+' 個弱點。</p>':`<div class="inputs">${field('parts' , '命中部位數', temp.parts, 1, 25)}${field('weak', '其中弱點數', temp.weak, 0, 25)}</div>
      <p>弱點按雙倍。每次預設命中第 1 個部位，多個部位視為從第 1 個起連續覆蓋。行動前首部位 ${x.fromChain} 連鎖，本次直傷估算 ${num(x.damage)}。</p>`}
      <p>本輪持續傷害 ${num(x.dot)}　生命 ${num(x.hp)} / ${num(x.maxHp)}<br>受擊前護盾 ${num(x.shieldBefore)}　吸收 ${num(x.absorbed)}　扣血 ${num(x.incoming)}${x.hit && Number.isFinite(x.hpAfterHit) ? '　受擊後生命 '+num(x.hpAfterHit) : ''}　全輪治療 ${num(x.healed)}　剩餘護盾 ${num(x.shield)}</p>
      ${x.parts.map((v,j)=>`<small>部位 ${auto?T.nameAt(p,v.tile):j+1}${v.weak?'（弱點）':''}　${v.before} → ${v.after} 連鎖　出血 ${v.bleed} 層　直傷 ${num(v.damage)}</small>`).join('<br>')}
      <h3>開場 · ${x.opening.length} 個增益</h3><ul>${buffs(x.opening)}</ul><h3>行動時 · ${x.live.length} 個增益</h3><ul>${buffs(x.live)}</ul><h3>敵方行動前 · ${x.final.length} 個增益${x.purged ? ' · 觸發驅散' : ''}</h3><ul>${buffs(x.final)}</ul>${x.pressureCount!==undefined?'<p>原生收縮水壓判定計入 '+x.pressureCount+' 個增益。原生模型對二號機增幅、黛安娜自身防護罩的計數與上方技能明細不同。</p>':''}`,
          '儲存命中'
        );
      }
      case 'suggest': {
        const list = T.suggest(p, n);
        pitch = list[0];
        const better = pitch.order.join() !== r.order.join();
        return dialog(
          'T' + t.t + ' · 試排順序',
          `<p>固定其他回合、站位和技能，比較原序和單次兩人交換，共 ${list.length} 種。優先減少衝突，再看首次擊殺回合、擊殺動作結束時的傷害。均未擊殺則比較總傷。</p>
      <h3>${better ? '推薦順序' : '本輪沒有更好的順序'}</h3>
      <p>${pitch.order
        .filter((i) => p.units[i].join <= t.t)
        .map(title)
        .join(' → ')}</p>
      <p>衝突 ${res.errors} → ${pitch.errors}　累計估算 ${num(res.total)} → ${num(pitch.total)}</p>
      <p>${res.kill ? 'T' + res.kill + ' 溢出傷害 ' + num(res.killDamage - p.hp) : '未擊殺'} → ${pitch.kill ? 'T' + pitch.kill + ' 溢出傷害 ' + num(pitch.score - p.hp) : '未擊殺'}</p>
      <p>依目前技能與站位試算。${pitch.errors ? '仍有衝突，請先修正。' : ''}</p>`,
          better ? '套用推薦順序' : ''
        );
      }
      case 'overview':
        return overview();
      case 'help':
        return dialog(
          '第一次排軸',
          `<ol><li>點「新增」選公會戰或魔獸追蹤者，空白隊伍從「新增隊員」開始。也能直接修改練習隊。</li>
    <li>用「編隊與技能」改面板、技能、效果和登場回合。從技能下拉選單選擇動作。拖曳順位或點選上下箭頭換序。</li>
    <li>點隊員後點棋盤移動，點有人的格子交換。切到首領覆蓋可畫受擊格。點傷害數字檢視增益和命中部位。</li>
    <li>行動開始統一預付 SP，本輪恢復的 SP 無法支付同一輪的技能消耗。冷卻按我方奇數回合顯示。客棧末位指向首位，湖畔庇佑只清已有冷卻。</li>
    <li>開啟「排軸總覽」匯出 PNG、列印或儲存 PDF。匯出 JSON 儲存可編輯副本。僅目前草稿自動儲存，換裝置前請先匯出。</li></ol>
    <h3>第 16 套</h3><p>預設以水之統治者專項引擎計算出手、傷害、SP、召喚和首領階段。隊員生命與增益另以自由模型輔助核對。T11 召喚二號機，T13 加入出手。更換隊伍或修改不相容的條件時，會顯示自由試算提示。</p><h3>自由試算範圍</h3><p>命中部位從第一個起順序計算，跨輪按相同編號保留。持續傷害與治療在雙方回合末結算。首領攻擊需手動輸入範圍、類型與減傷前傷害，不會自動推斷實際首領招式、站位與血線。技能卡會列出未計入的效果。新隊員預設煉製 22 分，裝備留空時沿用面板。前往後續輪次時會記錄當輪裝備，也可手動完成最後一輪。</p><p>輸入只在本機處理。匯入舊檔可轉為可編輯草稿，原始精算請用完整版中的專項複算。回報問題時建議使用虛構資料。</p>`
        );
    }
  }

  let refs = [],
    replacing = false,
    borrowing = false,
    library,
    archive;
  function beginUnit(u, replace, ids) {
    modal = 'edit';
    skin = 0;
    temp = T.copy(u);
    const base=T.battle.panel({...temp,equipment:[],training:null});
    for(const key of ['hp','def','mr'])temp[key]=base[key];
    trialId=0;trialBurst=0;
    replacing = replace;
    refs = ids || temp.skills.map((_, i) => i + 1);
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
          if (style==='script'&&script&&mode==='guild') {
            p=T.clean(script);
          }else if (['route16','singleET'].includes(style)&&mode==='guild') {
            p=SolverSixteen.preset(style==='singleET');
          }else if (style !== 'copy') {
            const ex = SolverBook.fromExample(D.example(mode));
            p =
              style === 'empty'
                ? T.create(mode, [], length)
                : style === 'basic'
                  ? T.create(mode, ex.units, length)
                  : ex;
            if(style==='water'&&mode==='guild')T.battle.waterRaid(p);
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
      if (!temp.atkType) delete temp.atkType;
      change(
        () => {
          if (slot === p.units.length) T.appendUnit(p, temp);
          else if(replacing) T.replace(p,slot,temp,n,trialId,trialBurst);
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
      if (temp.join > p.rounds.length * 2 - 1) toast('此隊員在計畫結束後才登場，請增加回合或提前登場。');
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
    if(el.id==='trialId'){trialId=+el.value;trialBurst=0;return editUnit();}
    if(el.id==='trialBurst'){trialBurst=+el.value;return updatePreview();}
    if(modal==='edit' && el.dataset.equip!==undefined){
      const part=T.battle.parts[+el.dataset.equip];
      temp.equipment=temp.equipment.filter(x=>T.battle.items.get(x.id).part!==part);
      const w=T.battle.items.get(el.value);
      if(w)temp.equipment.push({id:w.weaponId,main1:w.main1[0].key,main2:w.main2[0].key,subs:[]});
      const scroll=inside.querySelector('.content').scrollTop;
      editUnit();$('gearEditor').open=true;inside.querySelector('.content').scrollTop=scroll;
      return;
    }
    if(modal==='edit' && el.dataset.ref!==undefined){
      const piece=temp.equipment[+el.dataset.ref];
      if(el.value==='')delete piece.override;
      else piece.override=+el.value;
      return updatePreview();
    }
    if(modal==='edit' && el.dataset.sub!==undefined){
      const piece=temp.equipment[+el.dataset.sub];
      piece.subs[+el.dataset.index]=el.value;
      piece.subs=piece.subs.filter(Boolean);
      $('gearEditor').querySelectorAll('[data-sub="'+el.dataset.sub+'"]').forEach((x,j)=>x.value=piece.subs[j]||'');
      return updatePreview();
    }
    if (!k) return;
    const parts = k.split('.'),
      last = parts.pop();
    const data = parts.reduce((o, k) => o[k], temp);
    data[last] =
      el.type === 'checkbox' ? el.checked : el.type === 'number' ? el.valueAsNumber : el.value;
    if(modal==='edit')updatePreview();
    if (modal === 'new' && k === 'mode') {
      const len = inside.querySelector('[data-f="length"]');
      const style=inside.querySelector('[data-f="style"]');
      if(temp.mode==='hunt'){
        style.querySelector('[value="script"]')?.remove();
        if(['water','route16','singleET','script'].includes(temp.style))temp.style=style.value='demo';
        style.querySelector('[value="water"]')?.remove();
        style.querySelector('[value="route16"]')?.remove();
        style.querySelector('[value="singleET"]')?.remove();
      }else if(script){
        if(!style.querySelector('[value="script"]'))style.add(new Option(script.enemy,'script'));
      }else if(!pending&&!style.querySelector('[value="water"]')){
        style.add(new Option('公會聯合戰 · 水之統治者 Lv.15','water'));
        style.add(new Option('第 16 套 · 雙 ET · 97 層終爆','route16'));
        style.add(new Option('單 ET · 客棧暖陽 · 水之統治者 Lv.15','singleET'));
      }
      if (!len.dataset.touched) len.value = temp.length = temp.mode === 'guild' ? 8 : 6;
    }
    if (modal === 'new' && k === 'length') el.dataset.touched = 'yes';
  });
  inside.addEventListener('submit', (e) => {
    e.preventDefault();
    if (modal === 'book') return;
    try {
      finish();
    } catch (ex) {
      fail(ex);
    }
  });
  function save() {
    const blob = new Blob([JSON.stringify(T.recorded(p), null, 2)], { type: 'application/json' });
    download(blob, 'json');
  }
  function download(blob, extension) {
    if (!blob) {
      fail(new Error('圖片生成失敗，請嘗試列印或減少輪數'));
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'solver-' + p.name.replace(/[^\p{L}\p{N}_-]/gu, '_') + '.' + extension;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  $('file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw Error('請使用 3 MiB 以內的回放檔案');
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
          '選擇要轉入的專項回放',
          `<p>選擇一份回放並轉為自由排軸草稿。保留動作、順序、爆發和站位，採用自由模式的估算規則，不繼承舊版的固定路線或傷害結果。首領行動和命中部位需另外設定。</p><div class="templates">${raw.cases.map((c, i) => btn('convert', esc(String(c?.name || '方案 ' + (i + 1)).slice(0, 40)), i)).join('')}</div>`
        );
        return;
      }
      const data = T.clean(raw);
      if (borrowing) {
        library = data.units;
        if (!library.length) throw Error('該方案沒有隊員');
        dialog(
          '從其他方案選人',
          `<div class="templates">${library.map((u, i) => btn('borrowUnit', esc(u.name) + ' · ' + u.skills.length + ' 套服裝', i)).join('')}</div>`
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
        toast('已匯入方案，復原可返回之前的草稿');
      }
    } catch (ex) {
      fail(new Error('未載入檔案。' + (ex instanceof SyntaxError ? '不是有效的 JSON。' : ex.message)));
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
      case 'previousDraft': {
        const prior=T.clean(JSON.parse(previousDraft));
        return change(()=>{p=prior},()=>{n=0;focus=0;enemy=false;});
      }
      case 'edit':
        slot = k;
        if (SolverBook.findCharacter(p.units[k].name)) return openModal('edit', k);
        return beginUnit(p.units[k], false);
      case 'new':
      case 'team':
      case 'help':
      case 'settings':
      case 'round':
      case 'overview':
      case 'book':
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
        toast('已轉入可編輯草稿，請核對命中與首領事件。');
        return;
      }
      case 'gearLog':
        return dialog('每輪裝備紀錄',p.rounds.map((r,j)=>`<details ${j===n?'open':''}><summary>T${2*j+1}　${r.completed?'已記錄':'試算'}</summary>${(r.completed||res.turns[j].gearLog).map(x=>`<p><b>${esc(x.name)}　預設 ${x.ref} 分</b><br>${x.equipment.map(y=>esc(T.battle.items.get(y.id).name+' · '+y.ref+' 分 · '+[y.main1,y.main2,...y.subs].map(k=>(T.battle.labels[k]||k)+(k.endsWith('%')?' %':'')).join(' / '))).join('<br>')||'未登錄裝備'}</p>`).join('')}</details>`).join('')+'<p>完成後的輪次沿用當時裝備。按「更新本輪裝備紀錄」可改採現在的配裝。</p>');
      case 'complete':
        change(()=>T.complete(p,n));
        toast('已記錄 T'+t.t+' 裝備');
        return;
      case 'turn':
      case 'go':
        popup.close();
        if(k>n && !r.completed)change(()=>T.complete(p,n));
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
          () => { if(!r.completed)T.complete(p,n);p.rounds.push(T.round(p, p.rounds.at(-1))); },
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
            if(!temp.completed)T.complete(p,n);
            const next=act==='clone'?T.copy(temp):T.round(p,temp);
            delete next.completed;
            delete next.lockedGear;
            p.rounds.splice(n+1,0,next);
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
        trialId=trialBurst=0;
        temp.skills.splice(skin, 1);
        refs.splice(skin, 1);
        skin = Math.max(0, skin - 1);
        return editUnit();
      case 'summonShield': {
        const skill = temp.skills[skin];
        SolverSixteen.summonShield(skill, !skill.fx.some(f=>f.kind==='barrier'));
        return editUnit();
      }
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
        return drawSolverChart(p, res).toBlob((blob) => download(blob, 'png'));
      case 'borrow':
        if (p.units.length >= T.limit(p)) throw Error('請先移除一位隊員');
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
    e.dataTransfer.setData('text/plain', 'solver');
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

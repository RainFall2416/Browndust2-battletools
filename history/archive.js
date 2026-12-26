'use strict';
(() => {
  const $ = (s) => document.querySelector(s),
    all = (s) => [...document.querySelectorAll(s)];
  const payload = JSON.parse($('#pack').textContent);
  const { records, tables } = unpackHistory(payload);
  const { highlights,season } = payload;
  const status=(node,c,key)=>{
    node.textContent=c.invalid?'失效 · '+c.reason:'有效';
    node.onclick=()=>window.prompt('離線頁面僅顯示資料。在專案根目錄執行下列指令後重新整理。可加 --reason "原因"。',
      'node tools/history.cjs '+(c.invalid?'restore':'invalidate')+' --season '+season+' --id '+key);
    node.title=c.invalid?'取得取消失效指令':'取得標記失效指令';
  };
  const current=payload.board?.current;
  if(current?.groups)$('#leader').textContent='最快 T'+current.turn+' · '+current.groups+' 組分別比較';
  else if(current)$('#leader').textContent=current.id+' · T'+current.turn+' · 溢傷 '+current.over.toLocaleString('zh-TW');
  const live = $('#live'), pick = $('#recent');
  if (highlights.length) {
    const button = document.createElement('button');
    button.id = 'openRecent';
    button.textContent = '本期紀錄 · ' + highlights.length;
    $('header .tools').prepend(button);
    const digits = n => n.toLocaleString('zh-TW');
    const title = c => !c.kill?c.id+' · 開發基準・未擊殺'+(c.invalid?' · 已失效':''):[ c.id.replace(/^F(\d)$/,'F0$1'), 'T'+c.kill, c.title, c.invalid?'已失效':c.id===current?.id?'目前最佳':'曾破紀錄','溢傷 '+digits(c.over)].join('　');
    for (const [i,c] of highlights.entries()) pick.add(new Option(title(c),i));
    function show() {
      const c = highlights[pick.selectedIndex], p = Solver.clean(c.p), v = solverFinish(Solver.simulate(p),p);
      status($('#liveFlag'),c,c.id);
      if(c.rule==='fixed'&&v.kill===c.target&&v.total-v.turns.at(-1).secondTick<p.hp)v.kill=0;
      const ok = (c.rule==='fixed'||v.native16) && !v.errors && v.kill===c.kill && v.turns.length===c.damage.length &&
        v.turns.every((t,j)=>!t.blocked && t.roundDamage===c.damage[j]) && v.total-v.turns.at(-1).secondTick===c.total;
      $('#saveLive').disabled = $('#imageLive').disabled = !ok;
      $('#imageLive').onclick=()=>SolverSheet.download(SolverSheet.live(Solver,c,p,v));
      $('#score').textContent = ok ? c.note+' 逐輪重播一致。'+(c.invalid?'已停用。':!c.kill?'開發基準・未擊殺':'T'+c.kill+' 溢傷 '+digits(c.over)) : '重播不一致，請重新驗證資料。';
      showTheory(live,c);
      const controls = $('#liveTurns'), detail = $('#liveDetail');
      controls.replaceChildren();
      detail.replaceChildren();
      if (!ok) return;
      function draw(j) {
        const t=v.turns[j], r=p.rounds[j];
        [...controls.children].forEach((b,i)=>b.classList.toggle('solid',i===j));
        detail.replaceChildren();
        const summary=document.createElement('p');
        summary.textContent='T'+t.t+'　傷害 '+digits(t.roundDamage)+'　SP '+t.spent+'/'+t.start+'　'+(Solver.heroes[r.hero]||'無英雄行動');
        const list=document.createElement('ol');
        for (const i of r.order) {
          const u=p.units[i], a=r.actions[i];
          if (u.join>t.t) continue;
          const li=document.createElement('li');
          li.textContent=u.name+'　格 '+r.pos[i]+'　'+(u.skills[a.id-1]?.name || (a.id===0?'普攻':'待機'))+(a.b?'　爆發 '+a.b:'');
          list.append(li);
        }
        detail.append(summary,list);
      }
      for (const [j,t] of v.turns.entries()) {
        const b=document.createElement('button');
        b.textContent='T'+t.t;
        b.onclick=()=>draw(j);
        controls.append(b);
      }
      draw(v.turns.length-1);
      $('#saveLive').onclick=()=>{
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([JSON.stringify({...Solver.recorded(p),name:(c.id+' · '+p.name).slice(0,40)})],{type:'application/json'}));
        link.download='solver-'+c.id+'.json';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),10000);
      };
    }
    $('#dismiss').onclick=()=>live.close();
    $('#retryLive').onclick=pick.onchange=show;
    button.onclick=()=>{
      if(records.length)pause();
      show();
      live.showModal();
    };
    const index=highlights.findIndex(c=>'#'+c.id===location.hash);
    pick.selectedIndex=index>=0?index:Math.max(0,highlights.findIndex(c=>c.id===current?.id));
    if(!records.length || index>=0)queueMicrotask(()=>button.click());
  }
  if (!records.length) {
    $('#recordFlag').hidden=true;
    $('#loading').textContent = highlights.length ? '點選「本期紀錄」重播已收錄的排軸。' : '本期尚無代表方案或新成績。';
    for(const item of all('header [data-do], #showpick'))item.hidden=true;
    return;
  }
  const H = createHistory(engines, tables),
    hp = records[0].o.hp;
  const fmt = (n) =>
    Number.isFinite(n) ? n.toLocaleString('zh-TW', { maximumFractionDigits: 3 }) : '—';
  const yi = (n, k = 4) => (n / 1e8).toFixed(k),
    pct = (n) => Math.max(0, 100 * (1 - n / hp)).toFixed(2) + '%';
  const pad = (x) => String(x).padStart(2, '0'),
    diff = (n) => (n > 0 ? '+' : '') + fmt(n);
  const tag = (t, k = '') => '<span class="tag ' + k + '">' + t + '</span>';
  const row = (a, b, k = '') =>
    '<div class="row"><span class="tip">' + a + '</span><b class="' + k + '">' + b + '</b></div>';
  const note = (s) => '<p class="explain">' + s + '</p>';
  const box = (title, s) => '<section class="card"><h3>' + title + '</h3>' + s + '</section>';
  const table = (heads, lines) =>
    '<div class="scroller"><table><thead><tr>' +
    heads.map((a) => '<th>' + a + '</th>').join('') +
    '</tr></thead><tbody>' +
    lines
      .map(
        ([cells, i]) =>
          '<tr' +
          (i == null ? '' : ' data-t="' + i + '" class="' + (i === turn ? 'select' : '') + '"') +
          '>' +
          cells.map((v) => '<td>' + v + '</td>').join('') +
          '</tr>'
      )
      .join('') +
    '</tbody></table></div>';
  const stage = (i) => (i < 4 ? '早期驗證' : i < 8 ? '海嘯路線' : i < 13 ? '水壓分支' : '終輪衝刺');
  const groups = {
    0: '01　充能、範圍與冷卻',
    4: '02　海嘯與爆發時機',
    8: '03　水壓與增益取捨',
    13: '04　短軸和雙 ET',
  };
  const grade = (i) => (i === 2 ? '已作廢' : i < 4 ? '舊規則' : i < 12 ? '歷史模擬' : '後期模擬');
  const short = ['芮', '海', '黛', '黎', '克', 'ET', '涅', '達', 'Ⅱ'];
  let id = 15,
    turn = 0,
    tab = 'board',
    focus = 0,
    pin = null,
    active,
    rows,
    ledger,
    roles,
    handle = 0,
    toaster;
  const button = (op, title) => '<button data-do="' + op + '">' + title + '</button>';
  function tell(s) {
    clearTimeout(toaster);
    $('#toast').textContent = s;
    $('#toast').hidden = false;
    toaster = setTimeout(() => ($('#toast').hidden = true), 3400);
  }
  function modal(t, s) {
    pause();
    $('#mtitle').textContent = t;
    $('#mcontent').innerHTML = s;
    $('#modal').showModal();
  }
  function explain() {
    modal(
      '這 16 條方案怎麼讀',
      [
        '這次挑戰的首領生命是 70,070,033,000。每條方案保留當時的模型和角色面板，按原規則逐輪重跑。不同版本的差額可能同時來自配裝、規則和操作。',
        '01–04 用來回看早期假設。03 的女王冷卻有誤，已作廢。05–12 展示海嘯、水壓和爆發順序的演變。13–16 用後期模型複算單機、雙機與短軸。',
        '選擇方案後會定位到關鍵輪。點選播放從目前輪開始，停在末輪時再播放會從頭開始。示範模式下可用左右鍵，空格暫停，Esc 返回。',
        '每個回合包括我方行動和隨後發生的敵方結算。SP 先支付再結算恢復，T1 額外支付 3 SP 先制召喚。水壓統計以各自版本記錄為準。紅框只標出能由模型確定的敵方攻擊區域。',
        '核算會驗證動作費用、SP 結餘、傷害、連鎖與歸檔是否一致。模擬不等於實機驗證。面板試算不檢查裝備能否配出。舊版沒有記錄的生存或驅散資料不會補猜。',
        '僅含本專案選出的排軸與必要的計算參數。非官方工具，離線執行。',
      ]
        .map((s) => '<p>' + s + '</p>')
        .join('')
    );
  }
  function label(a) {
    if(a.invalid)return '已失效';
    return (a.kill ? '溢出傷害 ' : '差 ') + yi(Math.abs(a.total - hp), 2) + ' 億';
  }
  function list() {
    $('#pick').innerHTML = records
      .map(
        (a, i) =>
          '<option value="' +
          i +
          '">' +
          pad(i + 1) +
          '　' +
          a.title +
          ' · ' +
          (i === 2 ? '已作廢' : label(a)) +
          '</option>'
      )
      .join('');
    $('#pick').value = id;
    $('#showpick').innerHTML = $('#pick').innerHTML;
    $('#showpick').value = id;
    $('#list').innerHTML = records
      .map(
        (a, i) =>
          (groups[i] ? '<div class="group">' + groups[i] + '</div>' : '') +
          '<button class="entry ' +
          (id === i ? 'on' : '') +
          (pin === i ? ' locked' : '') +
          '" data-i="' +
          i +
          '" aria-current="' +
          (id === i) +
          '"><span class="ix">' +
          pad(i + 1) +
          '</span><strong>' +
          a.title +
          '</strong><small><span>' +
          a.stage +
          ' · T' +
          a.rows.at(-1).t +
          '</span><span class="' +
          (i === 2 ? 'red' : !a.kill ? 'gold' : pin === i ? 'blue' : '') +
          '">' +
          (i === 2 ? '已作廢' : label(a)) +
          '</span></small></button>'
      )
      .join('');
  }
  function replay() {
    const r = H.recalc(active.engine, active.o, active.rows);
    if (
      !H.match(r, active.rows) ||
      r.total !== active.total ||
      r.kill !== active.kill ||
      r.over !== active.over
    )
      throw Error('模型與原檔不一致，已停止回放');
    const checks = H.audit(r.trace, hp);
    if (checks.some((t) => t.issues.length) || checks.at(-1).kill !== r.kill)
      throw Error('SP 或傷害合計未透過');
    rows = r.trace;
    ledger = checks;
  }
  function choose(i, n, autoScroll = true) {
    pause();
    id = i;
    active = records[i];
    roles = [...H.roles];
    if (active.o.slot) roles[active.o.slot] = '葛拉娜德';
    replay();
    turn = n ?? (active.focus - 1) / 2;
    if (tab === 'stats' || tab === 'buff') tab = 'board';
    focus = rows[turn].costs.at(-1).a;
    $('#status').textContent = '';
    $('#name').textContent = active.title;
    status($('#recordFlag'),active,'R'+(i+1));
    $('#labels').innerHTML =
      tag(pad(i + 1) + ' / 16　' + stage(i), 'blue') +
      tag(
        (active.stage.endsWith('ET') ? '' : active.stage + ' · ') +
          (active.et === 2 ? '雙' : '單') +
          ' ET'
      ) +
      tag(grade(id), i === 2 ? 'red' : i < 4 ? 'gold' : 'mint');
    $('#intro').innerHTML = (i < 4 ? '<span class="gold">僅看歷史機制。 </span>' : '') + active.note;
    $('#footer').textContent =
      '原檔複算透過 · ' +
      rows.length +
      ' 個行動輪　/　首領 HP ' +
      fmt(hp) +
      '　/　每輪包含後續敵方結算。所有成績均為對應版本模擬。';
    list();
    paint();
    if (autoScroll) {
      const b = $('.entry.on'),
        l = $('#list'),
        br = b.getBoundingClientRect(),
        lr = l.getBoundingClientRect();
      if (br.bottom > lr.bottom || br.top < lr.top)
        l.scrollTop += br.top - lr.top - l.clientHeight * 0.35;
    }
  }
  function metric(title, v, detail, k = '') {
    return (
      '<div><small>' +
      title +
      '</small><b class="' +
      k +
      '">' +
      v +
      '</b><div class="num">' +
      detail +
      '</div></div>'
    );
  }
  function chart() {
    const t = rows[turn],
      s = ledger[turn],
      gain = active.total - hp;
    $('#metrics').innerHTML =
      metric(
        id === 2 ? '作廢記錄 · 原溢出傷害' : gain >= 0 ? '模擬溢出傷害' : '距擊殺還差',
        yi(Math.abs(gain)) + '<small>億</small>',
        fmt(Math.abs(gain)),
        id === 2 ? 'red' : gain >= 0 ? 'mint' : 'gold'
      ) +
      metric('全軸累計傷害', yi(active.total) + '<small>億</small>', fmt(active.total)) +
      metric('T' + t.t + ' 本輪傷害', yi(t.damage) + '<small>億</small>', fmt(t.damage), 'blue') +
      metric(
        '本輪結束 · 首領生命',
        pct(s.sum),
        s.left <= 0 ? 'T' + s.kill + ' 擊殺' : fmt(s.left),
        s.left <= 0 ? 'mint' : ''
      );
    const y = (n) => 8 + Math.min(1, n / hp) * 83;
    const x = (i, m) => 3 + (i * 94) / (m - 1);
    const ref = records[pin],
      len = Math.max(rows.length, ref?.rows.length || 0);
    const points = (a) => a.map((r, i) => x(i, len) + ',' + y(r.sum)).join(' ');
    const d = points(rows);
    const path = (p, color, dash) =>
      '<polyline points="' +
      p +
      '" fill="none" stroke="' +
      color +
      '" stroke-width="2.3" vector-effect="non-scaling-stroke" ' +
      (dash ? 'stroke-dasharray="6 5"' : '') +
      '/>';
    const lines = [100, 50, 30, 0],
      yp = (q) => 8 + (1 - q / 100) * 83;
    $('#chart').innerHTML =
      '<div class="chartbox"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="首領剩餘生命曲線"><defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#45dfc5" stop-opacity=".23"/><stop offset="1" stop-color="#45dfc5" stop-opacity="0"/></linearGradient></defs>' +
      lines
        .map(
          (q) =>
            '<path d="M0 ' +
            yp(q) +
            'H100" stroke="#36475b" vector-effect="non-scaling-stroke" stroke-dasharray="4 4"/>'
        )
        .join('') +
      '<polygon points="3,94 ' +
      d +
      ' ' +
      x(rows.length - 1, len) +
      ',94" fill="url(#fill)"/>' +
      (ref && pin !== id ? path(points(ref.rows), '#86b9ff', true) : '') +
      path(d, '#56e0c9') +
      '<path d="M' +
      x(turn, len) +
      ' 0V96" stroke="#52bda9" vector-effect="non-scaling-stroke" stroke-dasharray="3 3"/></svg>' +
      lines.map((q) => '<span style="top:' + yp(q) + '%">' + q + '%</span>').join('') +
      rows
        .map(
          (r, i) =>
            '<button data-t="' +
            i +
            '" class="point ' +
            (turn === i ? 'on' : '') +
            '" style="left:' +
            x(i, len) +
            '%;top:' +
            y(r.sum) +
            '%" title="T' +
            r.t +
            '　' +
            pct(r.sum) +
            '" aria-label="T' +
            r.t +
            ' 剩餘 ' +
            pct(r.sum) +
            '"></button>'
        )
        .join('') +
      '</div>';
    $('#turns').innerHTML = rows
      .map(
        (r, i) =>
          '<button class="' +
          (turn === i ? 'active ' : '') +
          (r.t === active.focus ? 'focus' : '') +
          '" data-t="' +
          i +
          '" title="' +
          (r.t === active.focus ? '關鍵回合 · ' : '') +
          pct(r.sum) +
          '">T' +
          r.t +
          '</button>'
      )
      .join('');
    $('[data-do=back]').disabled = !turn;
    $('[data-do=next]').disabled = turn === rows.length - 1;
    $('#compare').textContent = pin === id ? '取消固定' : '固定為對照';
    $('#pinned').hidden = pin === null;
    if (ref)
      $('#pinned').innerHTML =
        '<div class="flex"><span>' +
        (pin === id
          ? '已固定本軸，請選擇另一條方案。'
          : '<span class="blue">┄┄　對照 ' +
            pad(pin + 1) +
            ' · ' +
            ref.title +
            '</span>　全軸總傷差 ' +
            diff(active.total - ref.total) +
            (ref.engine !== active.engine ? '　· 跨模型' : '')) +
        '</span><div class="tools">' +
        button('diff', '逐輪對比') +
        button('unpin', '移除') +
        '</div></div>';
  }
  function enemy(t) {
    if (t.kill === t.t) return '擊殺，無後續行動';
    if (t.executed) return H.spell[t.executed] || t.executed;
    if (t.canceled || t.g === 3)
      return (H.spell[t.queued] || (t.t === 7 ? '山脈斬' : '首領行動')) + ' · 已取消';
    if (t.breakActive) return '破防中';
    if (t.t === rows.at(-1).t && !t.kill) return '本軸到此結束';
    return t.t === 3 ? '與深海的契約' : t.t === 7 ? '山脈斬' : t.pressure ? '震撼大地者' : '大地支配者';
  }
  function attackArea(t) {
    if (t.executed === 'C1') return Array.from({ length: 25 }, (_, i) => i);
    if (
      t.kill === t.t ||
      t.executed ||
      t.g === 3 ||
      t.canceled ||
      t.breakActive ||
      t.t === rows.at(-1).t
    )
      return [];
    const m = H.model(active.engine, active.o.slot);
    return Array.from({ length: 25 }, (_, i) => i).filter((p) => m.hazard(t.t, p, t.executed));
  }
  function board() {
    const t = rows[turn],
      s = ledger[turn],
      a = H.actors(t),
      target = a.find((v) => v.a === focus) || a.at(-1);
    const hit = attackArea(t),
      g = H.hero[t.g];
    const title = 'T' + t.t + '　出手順序　' + tag(a.length + ' 人', 'blue');
    const act =
      '<div class="sheet"><div class="act cols"><span>#</span><span>角色</span><span>操作</span><span>位置</span><span>SP</span></div>' +
      a
        .map(
          (c, j) =>
            '<button class="act ' +
            (target === c ? 'pick' : '') +
            '" data-a="' +
            c.a +
            '"><em class="' +
            ([6, 7].includes(c.a) ? 'dmg' : '') +
            '">' +
            (j + 1) +
            '</em><b>' +
            roles[c.a] +
            '</b><strong>' +
            (c.k === 14 ? '魔法增幅' : H.names[c.k]) +
            (c.b ? '<u>L' + c.b + '</u>' : '') +
            '</strong><span class="tip">' +
            H.pos(c.pos) +
            '</span><span>' +
            c.sp +
            '</span></button>'
        )
        .join('') +
      '</div>' +
      (t.t === 1 ? note('先制　黛安娜召喚 ET001，另計 3 SP。') : '');
    const tiles = Array.from({ length: 25 }, (_, n) => {
      const p = n + 4 - 2 * (n % 5),
        j = a.findIndex((c) => c.pos === p),
        c = a[j],
        klass = 'tile ' + (hit.includes(p) ? 'hit ' : '');
      if (!c) return '<div class="' + klass + 'empty"><label>' + H.pos(p) + '</label></div>';
      return (
        '<button title="' +
        roles[c.a] +
        ' · ' +
        H.pos(p) +
        ' · ' +
        H.names[c.k] +
        '" class="' +
        klass +
        (target === c ? 'pick ' : '') +
        ([6, 7].includes(c.a) ? 'carry' : '') +
        '" data-a="' +
        c.a +
        '"><label>' +
        H.pos(p) +
        '</label>' +
        (c.a === active.o.slot && active.o.slot ? '葛' : short[c.a]) +
        '<i>' +
        (j + 1) +
        '</i></button>'
      );
    }).join('');
    const action =
      '<div class="grid">' +
      tiles +
      '</div><div class="tip">' +
      (hit.length ? '<span class="red">紅框</span> 敵方範圍　' : '') +
      '<span class="mint">青框</span> 目前角色　數字為出手順序</div>' +
      note(
        roles[target.a] +
          ' · ' +
          H.names[target.k] +
          (target.b ? ' L' + target.b : '') +
          '　' +
          (target.damage
            ? '直傷 ' + fmt(target.damage)
            : target.free
              ? '變身免費重放'
              : '消耗 ' + target.sp + ' SP') +
          (target.readyAt > t.t ? '　釋放時預估 T' + target.readyAt + ' 轉好' : '')
      );
    const amt = t.returns + Math.max(0, (t.queenSP || 0) - 1);
    const sp =
      '<div class="subtle">' +
      row('起始 / 支出 / 結餘', t.start + ' / ' + t.spend + ' / ' + t.end, 'mint') +
      '<div class="bar"><i style="width:' +
      (t.spend / t.start) * 100 +
      '%"></i></div>' +
      note('預約後餘 ' + (t.start - s.paid) + '，恢復 ' + amt + '，上限 30。') +
      '</div>';
    const idx = rows.findIndex((v) => v.g),
      base = rows[idx - 1],
      gauge = base ? base.links + (7500 * base.sum) / hp : 0;
    const extras = [
      target.et != null ? 'ET ' + target.et + ' 層' : '',
      target.hasWhite ? '純白' : '',
      target.propAura ? '十字光環' : '',
      target.inn ? '客棧' : '',
      target.shrine ? '巫女' : '',
      target.dream ? '貪夢' : '',
      target.queenPct ? '女王 +' + target.queenPct + '%' : '',
      target.stacks ? target.stacks + ' 層' : '',
    ].filter(Boolean);
    return (
      '<div class="layout">' +
      box(title, act) +
      box('我方站位　<span class="tip">左 5 → 右 1</span>', action) +
      '<div class="stack">' +
      box(
        '回合事件',
        row('蘭斯洛特', g || '—', 'gold') +
          row('首領', enemy(t)) +
          (t.queued ? row('預約', H.spell[t.queued]) : '') +
          (turn === idx && base ? note('行動前充能 ' + gauge.toFixed(3) + ' / 1,000') : '')
      ) +
      box('SP 核算', sp) +
      box(
        '連鎖與增益',
        row('累計連鎖', fmt(t.links), 'blue') +
          (extras.length
            ? '<div class="tags" style="margin-top:10px">' +
              extras.map((v) => tag(v)).join('') +
              '</div>'
            : note('選取雙核的攻擊，檢視該次出手記錄的增益。'))
      ) +
      '</div></div>'
    );
  }
  function math() {
    const t = rows[turn],
      s = ledger[turn],
      a = H.actors(t),
      c = a.filter((x) => x.damage > 0),
      other = t.damage - (t.dot || 0) - c.reduce((n, x) => n + x.damage, 0);
    const last = c.at(-1),
      atk = t.damage - t.dot,
      afterOwn = t.sum - t.enemyTick,
      links = rows[turn - 1]?.links || 0;
    const kill = t.kill === t.t && last && t.sum - last.damage < hp && t.dot === 0;
    const detail = box(
      'T' + t.t + '　傷害構成',
      c.map((x) => row(roles[x.a] + ' · ' + H.names[x.k], fmt(x.damage))).join('') +
        row('其餘傷害（含召喚）', fmt(other)) +
        row('持續傷害（含敵方結算）', fmt(t.dot), 'blue') +
        '<div class="line"></div>' +
        row('本輪合計', fmt(t.damage), 'mint') +
        row('輪前累計', fmt(s.pre)) +
        row('輪後累計', fmt(s.sum)) +
        (kill
          ? '<div class="subtle" style="margin-top:12px">' +
            row('末擊前剩餘', fmt(hp - (s.sum - last.damage))) +
            row('末擊溢出傷害', fmt(s.sum - hp), 'mint') +
            note(fmt(last.damage) + ' − ' + fmt(hp - (s.sum - last.damage)) + ' = ' + fmt(s.sum - hp)) +
            '</div>'
          : '')
    );
    const hpbox = box(
      '血線與充能',
      row('行動前', pct(s.pre)) +
        row('直傷結算後', pct(s.pre + atk)) +
        row('我方結算後', pct(afterOwn)) +
        row('敵方結算後', pct(t.sum)) +
        '<div class="line"></div>' +
        row('相對 50% 血線', diff(afterOwn - hp * 0.5)) +
        row('相對 30% 血線', diff(afterOwn - hp * 0.7)) +
        note('以我方結算後為準。正數表示已越過血線，負數表示還差多少傷害。') +
        '<div class="line"></div>' +
        row('輪前充能（未封頂）', (links + (s.pre / hp) * 7500).toFixed(3), 'gold') +
        note(links + ' 連鎖 + ' + ((s.pre / hp) * 100).toFixed(5) + '% × 75。僅用於核對首次召喚。')
    );
    const details = c
      .map((x) =>
        !x.detail?.length
          ? ''
          : '<details ' +
            (x.a === 7 ? 'open' : '') +
            '><summary>' +
            roles[x.a] +
            ' · ' +
            H.names[x.k] +
            '　' +
            fmt(x.damage) +
            '</summary>' +
            table(
              ['部位', '層數', '起始連鎖', '結算連鎖', '傷害'],
              x.detail.map((r) => [
                [r.cell, r.stacks ?? '—', r.before ?? '—', r.chain ?? '—', fmt(r.damage)],
              ])
            ) +
            '</details>'
      )
      .join('');
    return (
      '<div class="layout two">' +
      detail +
      hpbox +
      '</div><div style="height:12px"></div>' +
      box(
        '逐輪賬目　<span class="tip">點選一行切換回合</span>',
        table(
          ['回合', 'SP 起 / 支 / 餘', '累計連鎖', '本輪傷害', '其中敵方跳傷', '累計傷害', '剩餘 HP'],
          rows.map((r, i) => [
            [
              'T' + r.t,
              [r.start, r.spend, r.end].join(' / '),
              r.links,
              fmt(r.damage),
              fmt(r.enemyTick),
              fmt(r.sum),
              fmt(Math.max(0, hp - r.sum)),
            ],
            i,
          ])
        ) + details
      )
    );
  }
  // Keep the historical model and its original effect keys intact.
  const effectLabels = new Map([
    ['SP 减费', 'SP 減費'],
    ['光环属性伤害', '光環屬性傷害'],
    ['光环暴击率', '光環致命率'],
    ['光环来源', '光環來源'],
    ['光环防护罩', '光環防護罩'],
    ['再生护盾', '再生護盾'],
    ['十字光环（属性伤害＋暴击率）', '十字光環（屬性傷害＋致命率）'],
    ['增强', '增強'],
    ['天守爆发 3 · 连锁强化', '天守爆發 3 · 連鎖強化'],
    ['属性伤害', '屬性傷害'],
    ['持续回 SP', '持續回 SP'],
    ['持续治疗', '持續治療'],
    ['攻击力', '攻擊力'],
    ['明月变身', '明月變身'],
    ['暴击伤害', '致命傷害'],
    ['暴击率', '致命率'],
    ['能量护盾', '能量防衛'],
    ['连锁伤害', '連鎖傷害'],
    ['连锁强化', '連鎖強化'],
    ['连锁条件增强', '連鎖條件增強'],
    ['防护罩', '防護罩'],
    ['魔法匠心·自身防护罩', '魔法革新者·自身防護罩'],
  ]);
  const localEffect = (name) => name.replace(/^[^×]+?(?= ×|$)/, (key) => effectLabels.get(key) ?? key);
  function buffs() {
    const t = rows[turn],
      d = rows.find((r) => r.dispel?.rows?.length),
      v = d?.dispel;
    const pressure = v
      ? table(
          ['角色', '位置', '增益數', '水壓結果'],
          v.rows.map((r) => [
            [
              roles[r.a],
              r.position || H.pos(d.support.pos[r.a]),
              r.count,
              r.clear ? '<span class="red">驅散</span>' : '<span class="mint">保留</span>',
            ],
          ])
        ) +
        note('T' + v.u + ' 水壓 · 達到 ' + v.limit + ' 項觸發。點開角色檢視該版本的逐項計數。') +
        v.rows
          .map(
            (r) =>
              '<details><summary>' +
              roles[r.a] +
              ' · ' +
              r.count +
              ' 項</summary>' +
              note(
                (r.entries || [])
                  .map(
                    (x) =>
                      (H.names[x.source] ? H.names[x.source] + ' / ' : '') +
                      localEffect(x.effect) +
                      (x.n > 1 ? ' ×' + x.n : '')
                  )
                  .join('　·　') || '此版只記錄總數。'
              ) +
              '</details>'
          )
          .join('')
      : note(
          rows.some((r) => r.executed === 'C1')
            ? '此版沒有逐人增益記錄。'
            : '本軸的結算範圍內沒有執行收縮水壓。'
        );
    const life = active.life?.find((v) => v[0] === t.t + 1)?.[1];
    const hits = t.life?.length
      ? table(
          ['雙核', '受擊前', '傷害', '剩餘生命'],
          t.life.map((x) => [[roles[x.actor], fmt(x.hp0), fmt(x.hit), fmt(x.left)]])
        )
      : note('本輪沒有記錄雙核受擊。');
    const allhp = life
      ? '<div class="line"></div><h3>原始存檔 · T' +
        (t.t + 1) +
        ' 生存複核</h3>' +
        table(
          ['隊員', '生命餘量'],
          life.map((n, i) => [
            [roles[i], '<span class="' + (n < 500 ? 'gold' : '') + '">' + fmt(n) + '</span>'],
          ])
        ) +
        note('獨立生存表取該輪受擊後的數值。部分版本的回合治療時點與雙核模型不同。')
      : note('本輪沒有單獨的全隊生存表。');
    return (
      '<div class="layout two">' +
      box('全軸水壓檢查', pressure) +
      box('T' + t.t + ' → T' + (t.t + 1) + '　雙核受擊', hits + allhp) +
      '</div>'
    );
  }
  function stats() {
    const o = active.o;
    const fields = ['a', 'c', 'd']
      .flatMap((k) =>
        ['f', 'n'].map(
          (p) =>
            '<label>' +
            (p === 'f' ? '達非' : '涅肯') +
            ' · ' +
            { a: '魔法力', c: '致命率 %', d: '致命傷害 %' }[k] +
            '<input name="' +
            p +
            k +
            '" type="number" min="' +
            (k === 'a' ? 1 : 0) +
            '" max="' +
            (k === 'a' ? 30000 : 1500) +
            '" step="' +
            (k === 'a' ? 1 : 0.01) +
            '" required value="' +
            o[p + k] +
            '"></label>'
        )
      )
      .join('');
    return (
      '<div class="layout two">' +
      box(
        '保持站位與順序，替換雙核面板',
        '<form id="trial"><div class="fields">' +
          fields +
          '</div><div class="actions"><button class="solid" type="submit">按本版試算</button><button type="reset">恢復原值</button></div></form>' +
          note('只計算目前方案，不會寫回原檔。手填屬性不代表實際可配裝備，生存表仍對應原始面板。')
      ) +
      box(
        '試算對照',
        '<div id="result">' +
          row('歷史累計', fmt(active.total)) +
          row(active.kill ? '模擬溢出傷害' : '距離擊殺', fmt(Math.abs(active.total - hp)), 'mint') +
          note('修改左側數值，檢視總傷變化和關鍵血線。') +
          '</div><div class="line"></div>' +
          table(
            ['原檔', '魔法力', 'HP', '物防', '風傷'],
            ['f', 'n'].map((k) => [
              [
                k === 'f' ? '達非' : '涅肯',
                o[k + 'a'],
                fmt(o[k + 'h']),
                o[k + 'def'] + '%',
                o[k + 'wind'] + '%',
              ],
            ])
          ) +
          note(
            (o.allCrit ? '全程按必暴結算。' : '按當時的致命規則結算。') +
              (id === 2 ? '此版存在女王冷卻錯誤。' : '')
          )
      ) +
      '</div>'
    );
  }
  function trial(form) {
    const p = { ...active.o };
    for (const [k, v] of new FormData(form)) p[k] = Number(v);
    const result = $('#result');
    let next;
    try {
      next = H.recalc(active.engine, p, rows);
    } catch {}
    if (
      !next ||
      next.death ||
      next.debt ||
      !Number.isFinite(next.total) ||
      (!next.kill && next.trace.length !== rows.length)
    ) {
      result.innerHTML =
        '<p class="gold">本面板沒有完成原軸。</p>' +
        note('請檢查充能、SP、首領行動或角色存活。未計算溢出傷害。');
      return;
    }
    const delta = next.total - active.total;
    result.innerHTML =
      row('試算累計', fmt(next.total)) +
      row('與原檔相差', diff(delta), delta < 0 ? 'gold' : 'mint') +
      row(next.kill ? 'T' + next.kill + ' 模擬溢出傷害' : '距擊殺還差', fmt(Math.abs(next.total - hp))) +
      table(
        ['回合', '原剩餘', '試算剩餘', '首領執行'],
        next.trace.map((t, i) => [
          ['T' + t.t, pct(rows[i].sum), pct(t.sum), H.spell[t.executed] || '—'],
        ])
      ) +
      note(
        '同版傷害試算，未重新驗證全隊生存。' +
          (next.trace.some((r, i) => r.executed !== rows[i].executed) ? '首領行動已變化。' : '')
      );
  }
  function comparison() {
    const b = records[pin];
    const selector =
      '<select aria-label="選擇對照方案" id="ref">' +
      records
        .map((c, i) =>
          i === id
            ? ''
            : '<option value="' +
              i +
              '" ' +
              (pin === i ? 'selected' : '') +
              '>' +
              pad(i + 1) +
              ' · ' +
              c.title +
              '</option>'
        )
        .join('') +
      '</select>';
    if (!b || pin === id) return box('選一條方案作對照', button('suggest', '與相鄰方案對比'));
    const n = Math.max(rows.length, b.rows.length);
    const amount = table(
      ['回合', '目前累計', '對照累計', '累計差值', '目前 SP 餘', '對照 SP 餘'],
      Array.from({ length: n }, (_, i) => {
        const a = rows[i],
          r = b.rows[i];
        return [
          [
            'T' + (i * 2 + 1),
            fmt(a?.sum),
            fmt(r?.sum),
            a && r ? diff(a.sum - r.sum) : '—',
            a?.end ?? '—',
            r?.end ?? '—',
          ],
          a ? i : null,
        ];
      })
    );
    const cast = (t, q) => {
      const names = [...H.roles];
      if (q.o.slot) names[q.o.slot] = '葛拉娜德';
      return H.actors(t).map(
        (c) =>
          names[c.a] +
          ' · ' +
          H.names[c.k] +
          (c.b ? ' L' + c.b : '') +
          ' · ' +
          H.pos(c.pos) +
          ' · ' +
          c.sp +
          ' SP'
      );
    };
    const a = cast(rows[turn], active),
      q = b.rows[turn] ? cast(b.rows[turn], b) : [];
    const orders = q.length
      ? table(
          ['順序', '目前方案', '對照方案'],
          Array.from({ length: Math.max(a.length, q.length) }, (_, i) => [
            [
              i + 1,
              a[i] || '—',
              '<span class="' + (a[i] === q[i] ? 'tip' : 'blue') + '">' + (q[i] || '—') + '</span>',
            ],
          ])
        )
      : note('對照方案在這一輪之前已經結束。');
    return box(
      '對照方案　' + selector,
      note(
        '青色實線為目前方案，藍色虛線為對照。差值按目前累計減對照累計計算。不同版本、不同面板的差異不能單獨歸因於站位。'
      ) +
        amount +
        '<div class="line"></div><h3>T' +
        rows[turn].t +
        '　逐位對照</h3>' +
        orders
    );
  }
  function paint() {
    chart();
    all('[data-tab]').forEach((b) => b.classList.toggle('on', tab === b.dataset.tab));
    $('#detail').innerHTML = { board, math, buff: buffs, stats, diff: comparison }[tab]();
    $('#play').textContent = handle ? 'Ⅱ 暫停' : turn === rows.length - 1 ? '▶ 重播' : '▶ 播放';
  }
  function go(i) {
    turn = Math.min(rows.length - 1, Math.max(0, i));
    focus = rows[turn].costs.at(-1).a;
    paint();
  }
  function pause() {
    clearInterval(handle);
    handle = 0;
    $('#play').textContent = turn === rows?.length - 1 ? '▶ 重播' : '▶ 播放';
  }
  function play() {
    if (handle) return pause();
    if (tab === 'stats') tab = 'board';
    if (turn === rows.length - 1) turn = 0;
    handle = setInterval(
      () => {
        if (turn === rows.length - 2) pause();
        go(turn + 1);
      },
      Number($('#speed').value)
    );
    go(turn);
  }
  function compare() {
    pause();
    if (pin == null || pin === id) pin = id === 0 ? 1 : id - 1;
    tab = 'diff';
    list();
    paint();
  }
  function exportPlan() {
    const plan = H.planFromTrace(rows);
    const wave = rows.filter((r) => r.g === 4);
    // The 0.3 free planner keeps the hero action. Hero damage is still a manual input.
    const p = SolverTeams.convert({
      skills: tables[active.engine],
      cases: [{ name: active.title, options: active.o, plan }],
    });
    for (const [i, prefix] of [
      [6, 'n'],
      [7, 'f'],
    ]) {
      const u = p.units[i],
        o = active.o;
      Object.assign(u, {
        atk: o[prefix + 'a'],
        rate: o[prefix + 'c'],
        crit: o[prefix + 'd'],
        prop: o[prefix + 'wind'],
      });
    }
    p.rounds.forEach((r, i) => {
      const t = rows[i];
      r.boss = enemy(t);
      r.area = attackArea(t);
      r.note =
        (t.g === 4 ? '狂潮的直接傷害需手動補充。' : '') +
        (i === 0 ? '歷史方案，匯入後按自由模型估算。' : '');
    });
    const data = JSON.stringify(Solver.clean(p), null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const a = document.createElement('a');
    a.download = 'solver-' + pad(id + 1) + '-' + active.title + '.json';
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    tell(
      wave.length
        ? '已保留狂潮，請用 Kazran 0.3 或以上版本匯入。'
        : '已匯出 JSON，可在 Kazran 自由排軸中匯入。'
    );
  }
  function switchMode() {
    const on = document.body.classList.toggle('present');
    if (on) {
      tab = 'board';
      paint();
    }
    $('[data-do=present]').textContent = on ? '退出示範' : '示範模式';
    window.scrollTo(0, 0);
  }
  const commands = {
    close: () => $('#modal').close(),
    about: explain,
    edit: exportPlan,
    image(){
      pause();
      const report=SolverSheet.legacy(H,active,'R'+(id+1),roles,rows,id===15?payload.reference:null,payload.boss);
      if(id===2)report.invalid=true;
      SolverSheet.download(report);
    },
    play,
    present: switchMode,
    back() {
      pause();
      go(turn - 1);
    },
    next() {
      pause();
      go(turn + 1);
    },
    compare() {
      pause();
      pin = pin === id ? null : id;
      if (tab === 'diff') tab = 'board';
      list();
      paint();
    },
    diff: compare,
    suggest: compare,
    unpin() {
      pin = null;
      if (tab === 'diff') tab = 'board';
      list();
      paint();
    },
    run() {
      pause();
      replay();
      $('#status').textContent =
        '已重新核算 ' +
        rows.length +
        ' 輪，出手、費用、連鎖和傷害均與原檔一致。' +
        (id === 2 ? '舊版的冷卻錯誤仍然存在。' : '');
      tab = 'math';
      paint();
    },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i],[data-do],[data-t],[data-a],[data-tab]');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.do) {
      try {
        commands[d.do]();
      } catch (err) {
        tell(err.message);
        console.error(err);
      }
    } else if (d.i != null) {
      choose(+d.i);
      window.scrollTo(0, 0);
    } else if (d.t != null) {
      pause();
      go(+d.t);
    } else if (d.a != null) {
      pause();
      focus = +d.a;
      $('#detail').innerHTML = board();
    } else if (d.tab === 'diff') compare();
    else if (d.tab) {
      pause();
      tab = d.tab;
      paint();
    }
  });
  document.addEventListener('change', (e) => {
    const a = e.target;
    if (a.id === 'pick' || a.id === 'showpick') {
      choose(+a.value);
      a.blur();
    }
    if (a.id === 'ref') {
      pin = +a.value;
      list();
      paint();
    }
    if (a.id === 'speed' && handle) {
      pause();
      play();
    }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'trial') {
      e.preventDefault();
      trial(e.target);
    }
  });
  document.addEventListener('reset', (e) => {
    if (e.target.id === 'trial') setTimeout(() => trial(e.target), 0);
  });
  document.addEventListener('keydown', (e) => {
    if (
      $('#modal').open || live.open ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      ['SELECT', 'INPUT'].includes(e.target.tagName)
    )
      return;
    const fn = {
      ArrowRight: commands.next,
      ArrowLeft: commands.back,
      ArrowUp: () => choose(Math.max(0, id - 1)),
      ArrowDown: () => choose(Math.min(records.length - 1, id + 1)),
      Escape: () => {
        pause();
        if (document.body.classList.contains('present')) switchMode();
      },
      ' ': play,
    }[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  });
  try {
    $('#app').hidden = false;
    const start=records.findLastIndex((r,i)=>!r.invalid&&r.kill&&i!==2);
    choose(Math.max(0,start),records[Math.max(0,start)].rows.length-1);
    $('#loading').hidden = true;
  } catch (e) {
    $('#app').hidden = true;
    $('#loading').textContent = '讀取失敗 · ' + e.message;
    console.error(e);
  }
})();

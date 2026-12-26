'use strict';
(() => {
  const $ = (id) => document.getElementById(id),
    fmt = (x) => x.toLocaleString('zh-TW');
  const table = (heads, lines) =>
    '<div class="scroll"><table><thead><tr>' +
    heads.map((x) => '<th>' + x + '</th>').join('') +
    '</tr></thead><tbody>' +
    lines.join('') +
    '</tbody></table></div>';
  const row = (cells, attr = '') =>
    '<tr ' + attr + '>' + cells.map((x) => '<td>' + x + '</td>').join('') + '</tr>';
  const cases = JSON.parse($('data').textContent),
    T = Solver;
  const caseId=i=>cases[i].id.replace(/^F(\d)$/,'F0$1');
  if(!cases.length){
    $('cases').textContent='本期尚無未達標的可重播方案。';
    for(const id of ['summary','round','gear'])$(id).hidden=true;
    return;
  }
  const fixed=cases[0].rule==='fixed';
  if(fixed){
    for(const id of ['windPairs','lineupPairs','gearPairs'])$(id).closest('details').hidden=true;
    $('ref').hidden=$('et').hidden=true;
  }
  const scope=JSON.parse($('scope').textContent);
  const {counts,limit}=scope, initial=cases.length;
  const index=new Map(cases.map((c,i)=>[c.id,i]));
  const tierOf=c=>c.gear??(fixed?'fixed':c.primary!==undefined?'primary':c.rule==='carry71'?T.battle.carryTier(c.p):c.p.units[0].ref===24?'past24':'past23');
  const tier=cases.map(tierOf),labels={...T.battle.tierNames,fixed:'固定劇本',primary:'單毒蛇 24',main24:'主輸出三件 24',all24:'雙輸出各三件 24',custom:'按件分配'};
  const caption=i=>tier[i].startsWith('past')?'先前 · '+cases[i].p.name.split(' · ')[1]:labels[tier[i]];
  const targets=Object.keys(counts).filter(k=>k!=='all').map(Number);
  $('picks').innerHTML = targets
    .flatMap((target) =>
      Object.keys(scope.picks).filter(k=>k.startsWith(target+'/')).map(key=>{
        const ref=key.split('/')[1],i=index.get(scope.picks[key]);
        if (i == null) return '';
        const c = cases[i];
        const amount = c.kill ? c.total - c.p.hp : c.total;
        return (
          '<button data-pick="' +
          i +
          '">T' +
          target +
          ' · ' +
          labels[ref] +
          '　' + caseId(i) +
          '<br><strong>' +
          (c.kill ? '溢傷 ' : '傷害 ') +
          (amount / 1e8).toFixed(2) +
          ' 億</strong></button>'
        );
      })
    )
    .join('');
  const wind=scope.wind.map(id=>index.get(id)).sort((a,b)=>cases[b].total-cases[a].total);
  $('windPairs').innerHTML = table(['主力搭配','我方結算傷害','距離本組最高傷害','排程'],wind.map(i=>{
    const c = cases[i];
    return row([c.p.units.slice(6).map(a=>a.name).join('、'),fmt(c.total),fmt(cases[wind[0]].total-c.total),
      '<button data-pick="'+i+'">'+caseId(i)+'</button>']);
  }));
  const lineups=scope.teams.map(({name,best})=>({name,best:Object.fromEntries(
    Object.entries(best).map(([key,id])=>[key,index.get(id)]))}));
  function resultCell(i) {
    if (i == null) return '—';
    const { target, kill, total, p } = cases[i];
    const label = target === 13 ? fmt(total) : kill ? '溢傷 ' + fmt(total - p.hp) : '差 ' + fmt(p.hp - total);
    return '<button data-pick="' + i + '">' + caseId(i) + '</button> ' + label;
  }
  $('lineupPairs').innerHTML = [13,15].map(target => {
    const group = lineups.map(({ name, best }) => {
      const one = best[target+'/8'], two = best[target+'/9'];
      return { name, one, two, high:Math.max(cases[one]?.total ?? 0, cases[two]?.total ?? 0) };
    }).filter(g => g.high).sort((a,b) => b.high-a.high);
    return table(['T'+target+' 隊友','單 ET','雙 ET'],group.map(g =>
      row([g.name, resultCell(g.one), resultCell(g.two)])));
  }).join('');
  // These comparisons use the totals captured at registration. Opening the
  // page never runs the archived plans through a new set of equipment rules.
  const gearGroups={13:new Map(),15:new Map()};
  for(const {target,n,d,normal,full} of scope.gear)
    gearGroups[target].set(4*n+d,{n,d,normal:index.get(normal),full:index.get(full)});
  const parts=['無','武器','手部','兩件'];
  $('gearPairs').innerHTML=[13,15].map(t=>{
    const rows=gearGroups[t], base=rows.get(0);
    if (!base||base.normal==null||base.full==null) return '';
    const delta=(i,b)=>{
      const diff=cases[i].total-cases[b].total;
      return diff>0?'+'+fmt(diff):fmt(diff);
    };
    return '<h3>T'+t+(t===13?' 總傷':' 溢傷')+'</h3>'+table(
      ['涅肯達莉亞','達非','一般暴擊期望','期望增加量','全暴擊','全暴擊增加量'],
      [...rows.values()].filter(r=>r.normal!=null&&r.full!=null).sort((a,b)=>cases[b.normal].total-cases[a.normal].total).map(({n,d,full,normal})=>
        row([parts[n],parts[d],resultCell(normal),delta(normal,base.normal),resultCell(full),delta(full,base.full)])));
  }).join('');
  const serial=c=>Number(c.id.slice(1));
  let selected=initial-1,filter=0,turn=0,v;
  function describe(c,i) {
    const text = new Set([caseId(i),c.title,c.note,caption(i)]);
    for (const unit of c.p.units) {
      text.add(unit.name);
      for (const e of unit.equipment) text.add(T.battle.items.get(e.id)?.name);
    }
    for (const r of c.p.rounds) {
      if (r.hero) text.add(T.heroes[r.hero]);
      for (const [a,action] of r.actions.entries())
        if (action.id > 0) text.add(c.p.units[a].skills[action.id-1]?.name);
    }
    const score=c.p.units.reduce((n,u)=>n+u.equipment.reduce((s,e)=>s+e.ref,0),0);
    return { c,i,words:[...text].join(' ').toLowerCase(),score };
  }
  const catalog=cases.map(describe);
  const gapText=c=>c.invalid?'已失效':c.longer?'須縮短回合':fmt(Math.max(0,c.needed-c.total));
  // Third and fourth fields are the descending and ascending select values.
  const columns=[
    ['選擇方案',r=>serial(r.c),'latest',''],
    ['分數',r=>r.score,'score','scoreAsc'],
    ['結果',r=>r.c.invalid?null:+!!r.c.kill,'kill','killAsc'],
    ['我方結算傷害',r=>r.c.total,'total','totalAsc'],
    ['距目標尚差',r=>r.c.invalid||r.c.longer?null:Math.max(0,r.c.needed-r.c.total),'gapDesc','gap'],
    ['溢傷',r=>r.c.kill?r.c.total-r.c.p.hp:null,'over','overAsc']
  ];
  const order=()=>columns.find(([, ,down,up])=>[down,up].includes($('sort').value));
  function matches() {
    const q = $('query').value.trim().toLowerCase().split(/\s+/);
    const by = $('sort').value;
    const results = catalog.filter(({c,i,words}) =>
      (!filter || c.target === filter) &&
      (!$('ref').value || ($('ref').value==='current' ? !tier[i].startsWith('past') : $('ref').value==='archived' ? tier[i].startsWith('past') : tier[i]===$('ref').value)) &&
      (!$('et').value || c.p.units.length === +$('et').value) &&
      (!$('result').value || Number(!!c.kill) === +$('result').value) &&
      q.every(k=>/^f\d+$/.test(k) ? c.id==='F'+Number(k.slice(1)) : words.includes(k)));
    const [,value,down]=order();
    results.sort((a,b)=>{
      const x=value(a),y=value(b);
      if(x==null||y==null)return Number(x==null)-Number(y==null)||serial(b.c)-serial(a.c);
      return (by===down?y-x:x-y)||serial(b.c)-serial(a.c);
    });
    return results;
  }
  const blocks=[...document.querySelectorAll('script.older')];
  const loaded=new Set();
  let all=false,request=0,timer;
  function reset(){
    clearTimeout(timer);
    request++;
    all=false;
    filter=0;
    $('query').value='';
    for(const el of $('searches').querySelectorAll('select')) el.value=el.id==='sort'?'latest':'';
  }
  function releaseOlder(){
    cases.length=tier.length=catalog.length=initial;
    loaded.clear();
  }
  function filtered(){
    return all||filter||$('query').value.trim()||$('ref').value||$('et').value||$('result').value;
  }
  // These non-executable gzip blocks stay packed until a filter asks for them.
  // An F number can be resolved by range without decoding unrelated blocks.
  async function unpack(block){
    const bytes=Uint8Array.from(atob(block.textContent),c=>c.charCodeAt(0));
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).json();
  }
  function needed(){
    if(!filtered())return [];
    const exact=$('query').value.trim().match(/(?:^|\s)f(\d+)(?=\s|$)/i);
    const num=exact&&Number(exact[1]);
    if(exact&&index.has('F'+num))return [];
    return blocks.filter(b=>!loaded.has(b)&&
      (!filter||b.dataset.targets.split(',').includes(String(filter)))&&
      (!exact||(num>=+b.dataset.first&&num<=+b.dataset.last)));
  }
  async function refresh(){
    clearTimeout(timer);
    const token=++request;
    if(!filtered())releaseOlder();
    const pending=needed();
    if(pending.length){
      $('matchCount').textContent='正在查詢較早紀錄…';
      try{
        for(const b of pending){
          const rows=await unpack(b);
          if(token!==request)return;
          for(const c of rows){
            if(index.has(c.id))continue;
            const i=cases.length;
            cases.push(c);
            tier.push(tierOf(c));
            catalog.push(describe(c,i));
          }
          loaded.add(b);
        }
      }catch(e){
        if(token!==request)return;
        $('matchCount').textContent='無法載入較早紀錄，請重設或使用新版瀏覽器。';
        console.error(e);
        return;
      }
    }
    const rows=matches();
    if(rows.length){
      try{choose(rows[0].i)}
      catch(e){
        $('summary').textContent='無法讀取 · '+e.message;
        console.error(e);
      }
    }else list();
  }
  $('query').addEventListener('input',()=>{
    clearTimeout(timer);
    request++;
    if($('query').value.trim()&&blocks.length)timer=setTimeout(refresh,180);
    else refresh();
  });
  for(const el of $('searches').querySelectorAll('select'))el.addEventListener('change',refresh);
  function list() {
    const prior = $('cases').firstElementChild?.scrollTop || 0;
    $('filters').innerHTML = [0,...targets]
      .map(
        (n) =>
          '<button data-filter="' +
          n +
          '" class="' +
          (n === filter ? 'chosen' : '') +
          '">' +
          (n ? 'T' + n : '全部') +
          ' · ' +
          fmt(counts[n||'all']) +
          '</button>'
      )
      .join('');
    const visible = matches();
    const compact=initial<counts.all&&!filtered();
    $('showAll').hidden=!compact;
    $('scopeLabel').textContent=compact?'各組高亮與最近 '+fmt(limit)+' 筆，排序僅限目前清單':filtered()?'查詢全期紀錄':'全期紀錄';
    $('matchCount').textContent=fmt(visible.length)+' / '+fmt(counts.all)+' 套';
    for (const id of ['summary','round','gear']) $(id).hidden = !visible.length;
    if (!visible.length) {
      $('cases').textContent = '沒有符合條件的排軸。請調整搜尋條件或重設。';
      return;
    }
    $('cases').innerHTML = table(
      columns.map(([title,,down,up],i)=>{
        const by=$('sort').value,arrow=by===down?'↓':by===up?'↑':'↕';
        const hint=i===1?'按全隊實際裝備分數合計排序':'按'+title+'排序';
        return '<button data-sort="'+i+'" title="'+hint+'">'+title+' <span aria-hidden="true">'+arrow+'</span></button>';
      }),
      visible.map(({c,i}) => row(
              [
                '<button data-case="' +
                  i +
                  '">' + caseId(i) +
                  '　T' +
                  c.target +
                  ' · ' +
                  c.title +
                  '</button>',
                caption(i),
                c.invalid?'已失效':c.preview?(c.kill?'預演・已擊殺 T'+c.kill:'預演・未擊殺'):c.kill ? 'T'+c.kill+' 擊殺未破紀錄' : '未擊殺',
                fmt(c.total),
                '<span class="gold">' + gapText(c) + '</span>',
                c.kill ? fmt(c.total - c.p.hp) : '—',
              ],
              'data-id="' + i + '" class="' + (i === selected ? 'chosen' : '') + '"'
            )
      )
    );
    const panel = $('cases').firstElementChild,
      active = panel.querySelector('tr.chosen');
    const column=order();
    panel.querySelectorAll('th')[columns.indexOf(column)].setAttribute('aria-sort',
      $('sort').value===column[2]?'descending':'ascending');
    if (!active) return;
    panel.scrollTop = prior;
    const y = active.offsetTop,
      h = active.offsetHeight;
    if (y < panel.scrollTop + 40 || y + h > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = y - (panel.clientHeight - h) / 2;
  }
  function choose(i) {
    selected = i;
    for (const b of $('picks').children) b.classList.toggle('chosen', +b.dataset.pick === i);
    const c = cases[i],
      p = T.clean(c.p);
    v = solverFinish(T.simulate(p),p);
    if(fixed&&v.kill===c.target&&v.total-v.turns.at(-1).secondTick<p.hp)v.kill=0;
    if (
      (!fixed&&!v.native16) ||
      v.errors ||
      v.kill !== c.kill ||
      v.total - v.turns.at(-1).secondTick !== c.total ||
      v.turns.some((t, j) => t.blocked || t.roundDamage !== c.damage[j] ||
        (c.rule==='carry71' && (t.spent > t.start || t.start > 30 || t.end > 30 || t.end < 0)))
    )
      throw Error('重播與存檔不一致');
    list();
    const deaths = v.turns.flatMap((t) =>
      (t.arrival ? [...t.rows,t.arrival] : t.rows).filter((x) => !x.hp).map((x) => 'T' + (t.t + 1) + ' ' + p.units[x.i].name + ' 倒下')
    );
    const gap = v.turns[6]&&Math.ceil((p.hp * 7) / 10) - (v.turns[6].total - v.turns[6].secondTick);
    const gearBrief = c.rule==='carry71' ? '<p>武器／飾品／手部　'+[6,7].map(index=>{
      const u=p.units[index], scores=['Weapon','Jewelry','Gloves'].map(part=>u.equipment.find(e=>T.battle.items.get(e.id).part===part).ref);
      return u.name+' '+scores.join('／')+'（合計 '+scores.reduce((a,b)=>a+b,0)+' 分）';
    }).join('　')+'</p>' : '';
    const survival = c.rule==='carry71' ? '<p>受擊後最低生命　'+[6,7].map(index=>{
      const hp = v.turns.flatMap(t=>t.rows.filter(x=>x.i===index&&x.hit&&Number.isFinite(x.hpAfterHit)).map(x=>({t:t.t+1,hp:x.hpAfterHit}))).sort((a,b)=>a.hp-b.hp)[0];
      return p.units[index].name+' '+(hp ? fmt(hp.hp)+'（T'+hp.t+'）' : '未受擊');
    }).join('　')+'</p>' : '';
    $('summary').innerHTML =
      '<div class="case-heading"><h2>' +
      caseId(i) +
      '　' +
      p.name +
      '</h2><div class="actions"><button id="retry">重播核對</button><button id="image">匯出圖片</button><button id="save" class="solid">匯出排軸 JSON</button></div></div>' +
      '<p>' +
      c.note +
      '</p><p>' + caption(i) + '　' + (p.allCrit ? '全致命' : '依致命率計算期望值') + '　結算 ' +
      fmt(c.total) +
      '　' +
      (c.kill ? '溢傷 ' + fmt(c.total - p.hp) : '首領剩餘 ' + fmt(p.hp - c.total)) +
      '　<span class="gold">距目標尚差 ' +
      gapText(c) +
      '</span>' +
      '</p>' + gearBrief + survival + '<strong id="check">逐輪重播一致</strong>　' +
      (deaths.join('、') || '全員存活') +
      (!fixed&&v.turns[6]&&c.target === 15
        ? '　T13 ' + (gap > 0 ? '距破防還差 ' : '超出破防門檻 ') + fmt(Math.abs(gap))
        : '') +
      '<h3>逐輪紀錄</h3>' +
      (c.rule==='carry71' ? '<p>SP 顯示消耗量／回合開始時可用量。上限為 30，當回合回復的 SP 從下一輪起可用。</p>' : '') +
      '<div class="actions" id="rounds"></div>';
    showTheory($('summary'),c);
    const flag=document.createElement('button');
    flag.textContent=c.invalid?'失效 · '+c.reason:'有效';
    flag.title=c.invalid?'取得取消失效指令':'取得標記失效指令';
    flag.onclick=()=>window.prompt('在專案根目錄執行後重新整理。可加 --reason "原因"。',
      'node tools/history.cjs '+(c.invalid?'restore':'invalidate')+' --season '+document.body.dataset.season+' --id '+c.id);
    $('summary').querySelector('.actions').prepend(flag);
    draw(deaths.length ? v.turns.findIndex((t) => t.arrival?.hp===0 || t.rows.some((x) => !x.hp)) : v.turns.length - 1);
  }
  function draw(j) {
    turn = j;
    const { p } = cases[selected],
      t = v.turns[j],
      r = p.rounds[j];
    $('rounds').innerHTML = v.turns
      .map(
        (a, k) =>
          '<button data-round="' +
          k +
          '" class="' +
          (k === j ? 'chosen' : '') +
          '">T' +
          a.t +
          (cases[selected].rule==='carry71' ? '<br>SP '+a.spent+'/'+a.start : '') +
          '</button>'
      )
      .join('');
    $('round').innerHTML =
      '<div class="case-heading"><h2>T' +
      t.t +
      '　' +
      (t.boss||r.boss) +
      '</h2><strong>累計 ' +
      fmt(t.total - (j === v.turns.length - 1 ? t.secondTick : 0)) +
      '</strong></div>' +
      '<p>蘭斯洛特 · ' +
      (T.heroes[r.hero] || '無') +
      '　SP ' +
      t.start +
      '，支出 ' +
      t.spent +
      '，結餘 ' +
      t.end +
      '　我方回合末傷害 ' +
      fmt(t.firstTick) +
      '　敵方回合末傷害 ' +
      fmt(t.secondTick) +
      '</p>' +
      (t.arrival ? '<p>T'+(t.t+1)+' 二號機召喚後受到收縮水壓　生命 '+fmt(t.arrival.hpBefore)+'，傷害 '+fmt(t.arrival.damage)+'，'+
        (t.arrival.hp?'剩餘 '+fmt(t.arrival.hp):'<b class="red">倒下</b>')+'</p>' : '') +
      table(
        ['出手順序', '站位', '技能', '爆發', 'SP', '直接傷害', '扣血', '受擊後生命', '回合末生命', '水壓增益數', '驅散'],
        t.rows.map((x, k) =>
          row([
            k + 1 + '　' + p.units[x.i].name,
            T.nameAt(p, r.pos[x.i]),
            x.s.name,
            x.b || '—',
            x.cost,
            fmt(x.damage),
            fmt(x.incoming || 0),
            x.hit && Number.isFinite(x.hpAfterHit) ? fmt(x.hpAfterHit) : '—',
            x.hp ? fmt(x.hp) : '<b class="red">倒下</b>',
            x.pressureCount ?? '—',
            x.purged ? '有' : '—',
          ])
        )
      ) +
      '<details><summary>增益與戰鬥事件</summary>' +
      t.rows
        .map(
          (x) =>
            '<p>' +
            p.units[x.i].name +
            '　' +
            (x.final || [])
              .map((f) => (typeof f === 'string' ? f : f.name || f.label || f.kind))
              .join('、') +
            '</p>'
        )
        .join('') +
      t.events.join('　') +
      '</details>';
    const stat = (s) => T.battle.labels[s] + (s.endsWith('%') ? ' %' : '');
    $('gear').innerHTML =
      '<h2>T' +
      t.t +
      ' 裝備與面板</h2>' +
      t.gearLog
        .map((u, i) => {
          const a = u.panel;
          return (
            '<details ' +
            ([6, 7].includes(i) ? 'open' : '') +
            '><summary>' +
            u.name +
            '　HP ' +
            fmt(a.hp) +
            (p.units[i].atkType === '物' ? ' · 物攻 ' : ' · 魔攻 ') +
            fmt(a.atk) +
            ' · 致命率 ' +
            a.rate +
            '% · 爆傷 ' +
            a.crit +
            '% · 物防 ' +
            a.def +
            '% · 魔防 ' +
            a.mr +
            '%</summary>' +
            (u.equipment.length
              ? table(
                  ['裝備', '分數', '主屬性一', '主屬性二', '副詞條一', '副詞條二', '副詞條三', '固定加成'],
                  u.equipment.map((e) => {
                    const w = T.battle.items.get(e.id);
                    return row([
                      w.name,
                      e.ref,
                      stat(e.main1),
                      stat(e.main2),
                      ...Array.from({length:3},(_,i)=>e.subs[i]).map((s) => {
                        if(!s)return '—';
                        const x = w.sub.find((v) => v.key === s);
                        return T.battle.labels[s] + ' +' + x.value + x.unit;
                      }),
                      w.extra.map(x=>(T.battle.labels[x.key]||x.key)+' +'+x.value+x.unit).join('、')||'—',
                    ]);
                  })
                )
              : '召喚物沿用黛安娜面板') +
            '</details>'
          );
        })
        .join('');
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button,tr[data-id]');
    if (!b) return;
    const d = b.dataset;
    if (d.sort!=null) {
      const [, ,down,up]=columns[+d.sort],select=$('sort');
      select.value=select.value===down?up:select.value===up?down:up==='gap'?up:down;
      refresh().then(()=>{
        const panel=$('cases').firstElementChild;
        if(panel)panel.scrollTop=0;
        $('cases').querySelector('[data-sort="'+d.sort+'"]')?.focus({preventScroll:true});
      });
    } else if(b.id==='showAll'){
      all=true;
      refresh();
    } else if (b.id === 'clearSearch') {
      reset();
      refresh();
    } else if (d.pick != null) {
      reset();
      releaseOlder();
      choose(+d.pick);
    } else if (d.filter != null) {
      all=false;
      filter = +d.filter;
      refresh();
    } else if (d.case != null || d.id != null) choose(Number(d.case ?? d.id));
    else if (d.round != null) draw(+d.round);
    else if (b.id === 'image') {
      const c=cases[selected];
      SolverSheet.download(SolverSheet.live(T,c,c.p,v));
    }
    else if (b.id === 'retry') {
      const j = turn;
      choose(selected);
      draw(j);
      $('check').textContent = '已重新核對 · 每輪一致';
    } else if (b.id === 'save') {
      const a = document.createElement('a'),
        p = cases[selected].p;
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({...T.recorded(p),name:(caseId(selected)+' · '+p.name).slice(0,40)}, null, 2)], { type: 'application/json' })
      );
      a.download = 'solver-' + caseId(selected) + '-' + p.name + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
  });
  function followHash(){
    const hit=location.hash.match(/^#f(\d+)$/i);
    reset();
    if(hit)$('query').value='F'+Number(hit[1]);
    refresh();
  }
  window.addEventListener('hashchange',followHash);
  followHash();
})();

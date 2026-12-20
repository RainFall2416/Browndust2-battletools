'use strict';
// Draw from the current in-memory plan, without avatars, network resources or screenshots.
function drawTideChart(plan, result) {
  const w = 900,
    h = 602,
    gap = 22,
    cols = result.turns.length === 1 ? 1 : 2;
  const canvas = document.createElement('canvas');
  canvas.width = cols * w + (cols + 1) * gap;
  canvas.height = 188 + (h + gap) * Math.ceil(result.turns.length / cols);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('无法生成图片，请使用打印功能');
  const mint = '#62e4c5',
    white = '#e8f2ff',
    gray = '#a1b9d2',
    red = '#ff8892',
    gold = '#ffd483';
  function rect(x, y, b, d, color, border, r = 12, dash = false) {
    ctx.beginPath();
    ctx.roundRect(x, y, b, d, r);
    ctx.fillStyle = color;
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = dash ? 2 : 3;
      ctx.setLineDash(dash ? [6, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  function print(value, x, y, size, color = white, max = w, weight = 500, alignment = 'left') {
    ctx.font = weight + ' ' + size + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = alignment;
    ctx.fillStyle = color;
    let text = String(value);
    if (ctx.measureText(text).width > max) {
      let chars = Array.from(text);
      while (chars.length && ctx.measureText(chars.join('') + '…').width > max) chars.pop();
      text = chars.join('') + '…';
    }
    ctx.fillText(text, x, y);
  }
  const num = (v) => v.toLocaleString('zh-CN');
  rect(0, 0, canvas.width, canvas.height, '#091422', null, 0);
  const space = canvas.width - 2 * gap;
  print(
    '潮 汐   /   T I D E     ·     ' +
      (plan.mode === 'guild' ? '公会联合战' : '魔兽追踪者') +
      '     /     自由排轴',
    gap + 4,
    39,
    21,
    mint
  );
  print(plan.name, gap, 91, 39, white, space - 180, 750);
  print(result.turns.length + ' 轮', canvas.width - gap, 88, 29, white, 165, 700, 'right');
  print(
    plan.enemy +
      '    ·    全轴估算 ' +
      num(result.total) +
      '    ·    ' +
      (result.errors
        ? result.errors + ' 处冲突，仅供试排'
        : result.kill
          ? '预计 T' + result.kill + ' 击杀，超杀 ' + num(result.killDamage - plan.hp)
          : '预计剩余 ' + num(plan.hp - result.total)),
    gap,
    130,
    22,
    result.errors ? red : white,
    space
  );
  print(
    '右侧为第 1 列。红色实框为受击，虚框为首领其余覆盖。简化直伤估算，未验证生存。',
    gap,
    163,
    18,
    gray,
    space
  );
  for (const [n, v] of result.turns.entries()) {
    const r = plan.rounds[n],
      width = Tide.widths[plan.mode];
    ctx.save();
    ctx.translate(gap + (n % cols) * (w + gap), 188 + Math.floor(n / cols) * (h + gap));
    rect(0, 0, w, h, '#122337', v.problems.length ? '#a65467' : '#294057', 18);
    print('T' + v.t, 24, 48, 32, mint, 78, 700);
    print(r.hero ? Tide.heroes[r.hero] : '我方行动', 114, 46, 22, white, 262, 700);
    print(
      'T' + (v.t + 1) + '  ' + (r.boss || '无指定首领行动'),
      w - 24,
      46,
      22,
      gold,
      456,
      600,
      'right'
    );
    for (const [j, row] of v.rows.entries()) {
      const y = 72 + j * 44;
      rect(22, y, 490, 40, '#1b324a', null, 7);
      print(j + 1, 43, y + 27, 19, mint, 33, 750, 'center');
      print(plan.units[row.i].name, 68, y + 27, 19, white, 126, 650);
      print(row.s.name, 200, y + 27, 19, row.issues.length ? red : mint, 138);
      if (row.b) print('L' + row.b, 345, y + 27, 18, gold, 39);
      print(row.cost + ' SP', 392, y + 27, 17, white, 68);
      print(Tide.nameAt(plan, r.pos[row.i]), 496, y + 27, 17, row.purged ? red : gray, 36, 500, 'right');
    }
    for (let k = 0; k < Tide.size(plan); k++) {
      const x = 535 + (width === 3 ? 68 : 0) + (width - 1 - (k % width)) * 68,
        y = 80 + Math.floor(k / width) * 68;
      const j = v.rows.findIndex((row) => r.pos[row.i] === k),
        hit = r.area.includes(k),
        row = v.rows[j];
      rect(x, y, 62, 62, row ? '#18444a' : '#0f1e2e', hit ? red : row ? mint : '#314861', 9, !row);
      if (row) {
        print(Array.from(plan.units[row.i].name)[0], x + 30, y + 38, 24, white, 39, 700, 'center');
        print(j + 1, x + 55, y + 56, 15, gold, 16, 700, 'right');
      } else print(Tide.nameAt(plan, k), x + 31, y + 36, 15, gray, 50, 500, 'center');
    }
    print('累计  ' + num(v.total), 536, 454, 21, white, 336, 650);
    print(
      '可用 ' +
        v.start +
        '   −   预付 ' +
        v.spent +
        '   +   回收 ' +
        v.gain +
        '   →   行动后 ' +
        v.end +
        ' SP',
      24,
      507,
      22,
      v.start < v.spent ? red : mint,
      w - 48,
      650
    );
    print(
      v.problems.join(' / ') ||
        (v.purged.length
          ? '驱散 · ' + v.purged.map((i) => plan.units[i].name).join('、')
          : '本轮直伤 ' + num(v.damage) + '  ·  附加 ' + num(v.extra) + '  ·  连锁 ' + v.links),
      24,
      546,
      19,
      v.problems.length ? red : gray,
      w - 48
    );
    print(r.note || '—', 24, 579, 18, gray, w - 48);
    ctx.restore();
  }
  return canvas;
}

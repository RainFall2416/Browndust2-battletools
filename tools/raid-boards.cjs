'use strict';
const { T } = require('./raid-search.cjs');

function variants(r, j, m) {
  const positions = r.p.slice(0, j < 6 ? 8 : r.p.length);
  const options = new Map();
  for (const rotated of [false, true])
    for (const sign of [1, -1])
      for (const shift of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
        const rows = positions.map(
          (q) => (sign === 1 ? 0 : 4) + shift + sign * (rotated ? q % 5 : Math.floor(q / 5))
        );
        if (rows.some((y) => y < 0 || y > 4) || [0, 4].includes(rows[7])) continue;
        const key = rows.join();
        if (options.has(key)) continue;
        for (const side of [1, -1])
          for (const offset of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
            const cols = positions.map(
              (q) => (side === 1 ? 0 : 4) + offset + side * (rotated ? Math.floor(q / 5) : q % 5)
            );
            if (cols.some((x) => x < 0 || x > 4)) continue;
            const p = rows.map((y, i) => 5 * y + cols[i]);
            if (j === 1 && p.some((u, i) => i !== 4 && m.hazard(3, u))) continue;
            if (p.length < r.p.length) p.push(T.range(25).find((q) => !p.includes(q)));
            // Same attack rows and support coverage. Prefer the layout with fewer enemy targets.
            const score =
              j < 6
                ? p
                    .slice(0, 8)
                    .reduce((v, q, i) => v + (m.hazard(2 * j + 1, q) ? (i >= 6 ? 10 : 1) : 0), 0)
                : 0;
            if (!options.has(key) || options.get(key).score > score) options.set(key, { p, score });
          }
      }
  const raw = options.values();
  const layouts = [r.p];
  for (const v of raw)
    if (
      v.p.join() !== r.p.join() &&
      v.p.some((q, i) => i < 8 && Math.floor(q / 5) !== Math.floor(r.p[i] / 5))
    )
      layouts.push(v.p);
  return layouts;
}
module.exports = { variants };

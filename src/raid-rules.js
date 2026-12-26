'use strict';
// Shared only by models with the same 5×5 geometry, action encoding, turn parity
// and per-stage rounding. No boss thresholds, skill IDs or mutable battle state.
const SolverRaidRules = (() => {
  const code = (k, b = 0) => 4 * k + b,
    kind = (x) => x >> 2,
    stage = (x) => x & 3;
  const loc = (i) => 'ABCDE'[(i / 5) | 0] + ((i % 5) + 1),
    parse = (s) => 'ABCDE'.indexOf(s[0]) * 5 + Number(s[1]) - 1,
    y = (i) => Math.floor(i / 5),
    x = (i) => i % 5;
  const near = (a, b) => Math.abs(x(a) - x(b)) <= 1 && Math.abs(y(a) - y(b)) <= 1;
  const cross = (a, b) =>
    (x(a) === x(b) || y(a) === y(b)) && Math.abs(x(a) - x(b)) + Math.abs(y(a) - y(b)) <= 3;
  const diamond = (p, q) =>
    Math.abs((p % 5) - (q % 5)) + Math.abs(Math.floor(p / 5) - Math.floor(q / 5)) <= 3;
  const diagonal = (a, b) => Math.abs(x(a) - x(b)) === 1 && Math.abs(y(a) - y(b)) === 1;
  function relocate(p, who, q) {
    const a = p.slice(),
      other = p.indexOf(q);
    if (other >= 0) a[other] = p[who];
    a[who] = q;
    return a;
  }
  const nextPlayerRound = (t) => t + (t % 2 ? 2 : 1);
  // Each stage truncates independently. The small epsilon corrects binary representation at integral boundaries.
  const down = (v) => Math.floor(v + 1e-7);
  function baseHit(magic, coefficient, prop, bonus, probability) {
    const raw = down(down(magic) * coefficient),
      crit = down(down(raw * (1 + bonus)) * (1 + prop));
    return probability >= 1 ? crit : crit * probability + down(raw * (1 + prop)) * (1 - probability);
  }
  return Object.freeze({ code, kind, stage, loc, parse, x, y, near, cross, diamond, diagonal, relocate, nextPlayerRound, down, baseHit });
})();
if (typeof module !== 'undefined') module.exports = SolverRaidRules;

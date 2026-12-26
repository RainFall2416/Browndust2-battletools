'use strict';
// 202612水會戰王（water-001 / water-v1）專屬規則。換季後與 raid13、raid15 一同歸檔保留重播。
// 新首領須先驗證機制，再選通用模型或另建當季專屬腳本。
const SolverWater202612 = (() => {
  const { x, y, kind, near, cross, diamond, diagonal } =
    typeof SolverRaidRules !== 'undefined' ? SolverRaidRules : require('./raid-rules');
  const nextActor = (seq, j) => seq[(j + 1) % 8];
  // Only a transformed Moon can legally be cast while its original timer is still running.
  function clearOld(ready, plan, i, t) {
    const retained = kind(plan[i + 7]) === 18 && ready[18] > t ? ready[18] : 0;
    ready.fill(0);
    ready[18] = retained;
  }
  const hazard = (t, p, skill = '') =>
    skill === 'C1' ||
    (t === 3
      ? (y(p) + x(p)) % 2 === 0
      : t === 7
        ? Math.abs(y(p) - 2) <= 1
        : x(p) < 5 - Math.abs(y(p) - 2));
  const pose = (t) =>
    t === 3 ? '与深海的契约' : t === 7 ? '山脉斩' : t >= 19 ? '大陆沉降' : '大地支配者';
  // Snapshot active damage-over-time effects on each boss part when B2 resolves.
  function mountainMask(bleed, end, blood, when = 8) {
    let mask = 0;
    for (let z = 0; z < bleed.length; z++)
      if ((bleed[z] > 0 && end[z] > when) || blood[z] > when) mask |= 1 << z;
    return mask;
  }
  function partGuard(z, t, mask, global = 1) {
    return mask & (1 << z) && t >= 8 && t < 28 ? Math.min(0.1, global) : global;
  }
  // User-provided coefficients. Loss is in percentage points, computed before the first allied action.
  function gauge(links, loss) {
    let damage = Math.min(100, Math.max(0, loss)) * 75,
      raw = links + damage;
    return {
      links,
      loss,
      damage,
      raw,
      value: Math.min(1000, raw),
      ready: raw >= 1000,
      need: Math.max(0, 1000 - raw),
      needHP: Math.max(0, (1000 - links) / 75),
    };
  }
  function supportRange(k, origin) {
    let list = [];
    for (let i = 0; i < 25; i++)
      if (
        k === 7
          ? cross(origin, i)
          : k === 21
            ? diamond(origin, i)
            : k === 20
              ? true
              : k === 14
                ? origin === i || diagonal(origin, i)
                : k >= 1 && k <= 3 && near(origin, i)
      )
        list.push(i);
    return list;
  }
  // Never share the mutable board table between rosters or replay engines.
  function createBoards() {
    const boards = [], boardIds = new Map();
    function layout(p) {
      const key = p.join(',');
      if (boardIds.has(key)) return boardIds.get(key);
      if (
        p.length !== 8 ||
        new Set(p).size !== 8 ||
        p.some((v) => !Number.isInteger(v) || v < 0 || v >= 25)
      )
        throw Error('bad board');
      let covered = 0,
        amplified = 0;
      for (let n = 0; n < 8; n++) {
        if (near(p[0], p[n])) covered |= 1 << n;
        if (n === 5 || diagonal(p[5], p[n])) amplified |= 1 << n;
      }
      const i = boards.length;
      boardIds.set(key, i);
      boards.push({ p, key, covered, amplified });
      return i;
    }
    return { boards, layout };
  }
  return Object.freeze({ nextActor, clearOld, hazard, pose, mountainMask, partGuard, gauge, supportRange, createBoards });
})();
if (typeof module !== 'undefined') module.exports = SolverWater202612;

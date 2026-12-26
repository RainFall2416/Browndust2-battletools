'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const axis = require('../src/axis');
const createRaid = require('../src/archive/water-001/search');

test('致命之眼的連鎖增傷取決於首擊時點，歷史回放保留舊規則', () => {
  const model = createRaid(axis.params, 3, false);
  const plan = axis.rounds.slice(0, 3).flatMap(({ order, hero }) => {
    const actors = [], pos = [], moves = [];
    for (const [actor, skill, burst, cell] of order) {
      actors.push(actor);
      pos[actor] = cell;
      moves[actor] = 4 * skill + burst;
    }
    return [...moves, model.orders.push([actors, actors]) - 1, model.layout(pos), hero];
  });
  const turn = (opts) => model.createEvaluator(opts)(plan, true).trace.at(-1);
  const old = turn(axis.opts);
  const live = turn({ ...axis.opts, markAfterFirstHit: true });
  const parts = (t) => t.costs.find((c) => c.k === 15).detail;
  assert.deepEqual(parts(old).map((p) => p.damage), [316680491, 316680491, 548331467, 264899685]);
  // T5 的 C1、C2 各有 26 鏈，弱點 C3 有 20 鏈。C4 從零鏈開始，首擊不受影響。
  assert.deepEqual(parts(live).map((p) => p.before), [26, 26, 20, 0]);
  assert.deepEqual(parts(live).map((p) => p.damage), [313137595, 313137595, 542880856, 264899685]);
  assert.deepEqual(live.costs.at(-1), old.costs.at(-1));
  assert.equal(live.dot, old.dot);
  assert.equal(live.links, old.links);
});

'use strict';
const { session, explore } = require('../src/replay.js');
const s = session(require('../src/example.js')());
const result = s.run();
console.table(
  result.trace.map((t) => ({ turn: t.t, start: t.start, spent: t.spend, end: t.end, total: t.sum }))
);
const choices = explore(s);
console.log(
  'Best of',
  choices.length,
  'valid final orders',
  choices[0].order.map((i) => s.m.roles[i]).join(' → '),
  choices[0].total
);

'use strict';
require('./isolated-state.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readDeck, enginesForNode, buildHistory } = require('../tools/history.cjs');
const { tables, records } = require('../history/data.js')(readDeck());
const H = require('../history/core.js')(enginesForNode(), tables);
const T = require('../src/planner.js');
const D = require('../src/teams.js');

test('archive covers exactly 16 selected routes, 122 rounds and 979 actions', () => {
  assert.equal(records.length, 16);
  const turns = records.flatMap((r) => r.rows);
  assert.equal(turns.length, 122);
  assert.equal(turns.flatMap(H.actors).length, 979);
});
for (const [index, r] of records.entries()) {
  test('archive ' + (index + 1) + ' · ' + r.title, () => {
    const original = JSON.stringify(r);
    const z = H.recalc(r.engine, r.o, r.rows);
    assert(H.match(z, r.rows));
    assert.deepEqual([z.total, z.kill, z.over], [r.total, r.kill, r.over]);
    assert.equal(z.death, 0);
    assert(!z.debt);
    const ledger = H.audit(z.trace, r.o.hp);
    assert.deepEqual(
      ledger.flatMap((t) => t.issues),
      []
    );
    assert.equal(ledger.at(-1).kill, r.kill);
    assert.equal(r.over, Math.max(0, r.total - r.o.hp));
    const plan = H.planFromTrace(z.trace);
    const p = T.clean(
      D.convert({ skills: tables[r.engine], cases: [{ name: r.title, options: r.o, plan }] })
    );
    assert.equal(p.units.length, 7 + r.et);
    for (const [i, t] of z.trace.entries()) {
      const round = p.rounds[i];
      assert.equal(round.hero, t.g);
      const order = H.actors(t).map((x) => x.a);
      assert.deepEqual(
        round.order.filter((k) => order.includes(k)),
        order
      );
      for (const a of H.actors(t)) assert.equal(round.pos[a.a], a.pos);
    }
    assert.equal(JSON.stringify(r), original);
  });
}
test('historical queen cooldown is isolated to the invalid 3.4 record', () => {
  const cd = (r) => tables[r.engine].find((s) => s[0] === '葛洛堤女王')?.[2].CD;
  assert.equal(cd(records[2]), 1);
  assert.equal(cd(records[3]), 3);
  assert.match(records[2].note, /作廢/);
});
test('late routes distinguish a T13 deficit from the T15 kills', () => {
  assert.equal(records[12].over, 21493898400);
  assert.equal(records[14].kill, 0);
  assert.equal(records[14].o.hp - records[14].total, 226869914);
  const r = records[15],
    z = H.recalc(r.engine, r.o, r.rows);
  assert.equal(z.over, 25026338275);
  assert.equal(z.trace[5].dispel.mask, 80);
  assert.equal(z.trace[7].costs.at(-1).stacks, 97);
  assert.equal(z.trace[7].costs.at(-1).damage, 36501638761);
  const alt = H.recalc(r.engine, { ...r.o, fa: r.o.fa + 1 }, r.rows);
  assert.notEqual(alt.total, z.total);
  assert(!H.match(alt, r.rows));
  assert(H.match(H.recalc(r.engine, r.o, r.rows), r.rows));
});
test('offline history bundles its sources and permits its exact inline script', () => {
  const html = buildHistory();
  const script = html.match(/<script>([\s\S]+?)<\/script>/)[1];
  const vm=require('node:vm');
  new vm.Script(script);
  // Run the actual browser bundle without Node's require or the history UI.
  const end=script.indexOf('engines.solo=');
  assert(end>0);
  const bundled=vm.runInNewContext(script.slice(0,script.indexOf('\n',end))+'\nengines');
  const offline=require('../history/core.js')(bundled,tables);
  for(const r of records){
    const result=offline.recalc(r.engine,r.o,r.rows);
    assert(offline.match(result,r.rows));
    assert.equal(result.total,r.total);
  }
  const sha = createHash('sha256').update(script).digest('base64');
  assert(html.includes("script-src 'sha256-" + sha + "'"));
  assert(html.includes('MIT License'));
  assert(
    !/script-src 'unsafe-inline'|<script[^>]*\bsrc=|__PAYLOAD__|\/\*CSS\*\/|https?:\/\/|[A-Z]:\\/.test(
      html
    )
  );
  assert(!/pieces|bond|roster|https?:\/\/|\.png|\.sqlite|[A-Z]:\\/.test(JSON.stringify(readDeck())));
});
test('free planner accepts Wave in guild mode and rejects unknown hero actions', () => {
  const p = D.example();
  p.rounds[0].hero = 4;
  assert.equal(T.clean(p).rounds[0].hero, 4);
  p.rounds[0].hero = 5;
  assert.throws(() => T.clean(p));
});
test('printable archive sheets retain each actor, burst, skill and board cell without inventing legacy gear',()=>{
  const S=require('../history/sheet.js');
  for(const [i,r] of records.entries()){
    const {trace}=H.recalc(r.engine,r.o,r.rows),roles=[...H.roles];
    if(r.o.slot)roles[r.o.slot]='葛拉娜德';
    const sheet=S.legacy(H,r,'R'+(i+1),roles,trace,null,'測試首領');
    assert.equal(sheet.turns.length,trace.length);
    assert(sheet.units.every(u=>!u.items.length));
    for(const [j,t] of sheet.turns.entries()){
      const actors=H.actors(trace[j]);
      assert.deepEqual(t.actions.map(x=>x[3]),actors.map(a=>H.pos(a.pos)));
      assert.deepEqual(t.actions.map(x=>x[0]),actors.map(a=>roles[a.a]));
      assert(t.actions.every(a=>a[1]));
    }
  }
});

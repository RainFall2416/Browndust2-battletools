'use strict';
// The archive contains only selected turn inputs and numeric control totals.
function unpackHistory({ records, parameters }) {
  const tables = {};
  for (const { engine } of records) {
    if (tables[engine]) continue;
    // Both versions use the same model. Only the Queen cooldown changed.
    tables[engine] =
      engine === 34
        ? parameters.map(([key, label, s]) => [key, label, key === '葛洛堤女王' ? { ...s, CD: 1 } : s])
        : parameters;
  }
  return {
    tables,
    records: records.map(({ turns, ...record }) => ({
      ...record,
      rows: turns.map(({ order, second, ...round }) => ({
        ...round,
        costs: order.map(([a, k, b, pos, sp, damage]) => ({ a, k, b, pos, sp, damage })),
        ...(second ? { support: { second } } : {}),
      })),
    })),
  };
}
if (typeof module !== 'undefined') module.exports = unpackHistory;

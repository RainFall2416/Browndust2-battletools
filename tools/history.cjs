'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const read = (name) =>
  fs.readFileSync(path.resolve(__dirname, '..', name), 'utf8').replace(/\r\n?/g, '\n');
const sources = {
  31: 'history/models/v31.js',
  33: 'history/models/v33.js',
  34: 'history/models/v34.js',
  35: 'history/models/v34.js',
  38: 'history/models/v38.js',
  39: 'history/models/v39.js',
  41: 'history/models/v41.js',
  T13: 'src/raid13.js',
  T15: 'src/raid15.js',
};
function enginesForNode() {
  const engines = Object.fromEntries(Object.entries(sources).map(([k, p]) => [k, require('../' + p)]));
  engines.solo = (data, slot, expanded) => engines.T15(data, slot, expanded, true);
  return engines;
}
const readDeck = () => ({
  records: JSON.parse(read('history/records.json')),
  parameters: JSON.parse(read('history/parameters.json')),
});
function buildHistory() {
  // Wrap each distinct archived CommonJS module once. Normalize LF before computing the inline hash.
  const paths = [...new Set(Object.values(sources))];
  const init = paths
    .map(
      (p, i) =>
        'const engine' +
        i +
        '=(()=>{const module={exports:{}};\n' +
        read(p) +
        '\nreturn module.exports;})();'
    )
    .join('\n');
  const map = Object.entries(sources)
    .map(([k, p]) => JSON.stringify(k) + ':engine' + paths.indexOf(p))
    .join(',');
  const code = [
    "'use strict';",
    init,
    'const engines={' + map + '};',
    'engines.solo=(data,slot,expanded)=>engines.T15(data,slot,expanded,true);',
    ...[
      'history/data.js',
      'history/core.js',
      'src/planner.js',
      'src/teams.js',
      'history/archive.js',
    ].map(read),
  ].join('\n;\n');
  const style = read('history/archive.css');
  if (/<\/(?:script|style)\b/i.test(code + style)) throw Error('Unexpected closing tag');
  const sha = createHash('sha256').update(code).digest('base64');
  return read('history/archive.html')
    .replace('/*CSS*/', () => style)
    .replace('__PAYLOAD__', () => JSON.stringify(readDeck()).replaceAll('<', '\\u003c'))
    .replace("script-src 'unsafe-inline'", () => "script-src 'sha256-" + sha + "'")
    .replace('<!--ARCHIVE_CODE-->', () => '<script>' + code + '</script>')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->');
}
module.exports = { buildHistory, enginesForNode, readDeck };

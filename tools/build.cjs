'use strict';
// Compile the free planner into a single portable page. No network access or third-party tooling.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n?/g, '\n');
const hash = (text) => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
function build() {
  const css = read('planner.css');
  const code = ['src/planner.js', 'src/teams.js', 'src/poster.js', 'src/editor.js']
    .map(read)
    .join('\n;\n');
  if (/<\/(?:script|style)\b/i.test(code + css)) throw Error('Unexpected closing tag in source');
  const page = read('index.html')
    .replace(/<a\s+href="(?:Tide-History|replay)\.html">[^<]+<\/a>/g, '')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->')
    .replace(/<link\s+rel="stylesheet"\s+href="planner\.css"\s*\/?>/, () => '<style>' + css + '</style>')
    .replace(/^[ \t]*<script defer src="src\/[a-z]+\.js"><\/script>\n/gm, '')
    .replace(
      "style-src 'self'; script-src 'self'",
      () => 'style-src ' + hash(css) + '; script-src ' + hash(code)
    )
    .replace('</body>', () => '<script>' + code + '</script></body>');
  if (
    /<(?:link\b|script[^>]*\bsrc=|a\s+href="replay)/i.test(page) ||
    !page.includes(hash(css)) ||
    !page.includes(hash(code))
  )
    throw Error('Portable page is incomplete');
  return page;
}
if (require.main === module) {
  for (const [name, data] of [
    ['Tide.html', build()],
    ['Tide-History.html', require('./history.cjs').buildHistory()],
  ]) {
    const file = path.join(root, name);
    if (process.argv.includes('--check')) {
      if (!fs.existsSync(file) || read(name) !== data)
        throw Error('Rebuild ' + name + ' with node tools/build.cjs');
    } else fs.writeFileSync(file, data);
    console.log(name + ' · ' + Buffer.byteLength(data) + ' bytes');
  }
}
module.exports = build;

'use strict';
// Compile the free planner into a single portable page. No network access or third-party tooling.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const {dataRoot}=require('./ai/catalog.cjs');
const read = (name) => fs.readFileSync(path.join(name==='src/bookdata.js'?dataRoot:root, name), 'utf8').replace(/\r\n?/g, '\n');
const hash = (text) => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
const raidRules = ['src/raid-rules.js', 'src/raid-202612-water.js'];
const core = ['src/bookdata.js', 'src/squad.js', 'src/battle.js', 'src/planner.js', 'src/names.js', 'src/teams.js', 'src/book.js', ...raidRules, 'src/raid15.js','src/axis.js','src/sixteen.js'];
function build() {
  const css = read('planner.css');
  const code = [...core,'src/poster.js', 'src/editor.js']
    .map(read)
    .join('\n;\n');
  if (/<\/(?:script|style)\b/i.test(code + css)) throw Error('Unexpected closing tag in source');
  const page = read('index.html')
    .replace(/<a\s+href="(?:Tide-History|replay)\.html">[^<]+<\/a>/g, '')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->')
    .replace(/<link\s+rel="stylesheet"\s+href="planner\.css"\s*\/?>/, () => '<style>' + css + '</style>')
    .replace(/^[ \t]*<script defer src="src\/[a-z0-9-]+\.js"><\/script>\n/gm, '')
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
  function output(name,data){
    const file=path.join(dataRoot,name);
    if (process.argv.includes('--check')){
      if(!fs.existsSync(file)||fs.readFileSync(file,'utf8').replace(/\r\n?/g,'\n')!==data)throw Error('Rebuild '+name+' with node tools/build.cjs');
    }else fs.writeFileSync(file,data);
  }
  output('src/bookdata.js',require('./ai/season.cjs').offline(require(path.join(dataRoot,'seasons/current/season.json'))));
  const html=build();
  output('Tide.html',html);
  console.log('Tide.html · '+Buffer.byteLength(html)+' bytes');
}
module.exports = build;
module.exports.core = core;
module.exports.raidRules = raidRules;

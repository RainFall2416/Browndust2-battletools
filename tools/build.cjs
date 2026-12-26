'use strict';
// Compile the free planner into a single portable page. No network access or third-party tooling.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const {dataRoot,pending,state}=require('./ai/catalog.cjs');
const read = (name) => fs.readFileSync(path.join(name==='src/bookdata.js'?dataRoot:root, name), 'utf8').replace(/\r\n?/g, '\n');
const hash = (text) => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
const icon='data:image/png;base64,'+fs.readFileSync(path.join(root,'assets/solver.png')).toString('base64');
const raidRules = ['src/raid-rules.js', 'src/archive/water-001/rules.js'];
const core = ['src/bookdata.js', 'src/squad.js', 'src/battle.js', 'src/planner.js', 'src/names.js', 'src/teams.js', 'src/book.js', ...raidRules, 'src/archive/water-001/search.js','src/axis.js','src/sixteen.js'];
function build() {
  const css = read('planner.css');
  const code = [...core,'src/poster.js', 'src/editor.js']
    .map(read)
    .join('\n;\n');
  if (/<\/(?:script|style)\b/i.test(code + css)) throw Error('Unexpected closing tag in source');
  const page = read('index.html')
    .replaceAll('assets/solver.png',icon)
    .replace(/<a\s+href="replay\.html">[^<]+<\/a>/g, '')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->')
    .replace(/<link\s+rel="stylesheet"\s+href="planner\.css"\s*\/?>/, () => '<style>' + css + '</style>')
    .replace(/^[ \t]*<script defer src="src\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.js"><\/script>\n/gm, '')
    .replace(
      "style-src 'self'; script-src 'self'",
      () => 'style-src ' + hash(css) + '; script-src ' + hash(code)
    )
    .replace('</body>', () => '<script>' + code + '</script></body>');
  if (
    /<(?:link\b(?! rel="icon" type="image\/png" href="data:image\/png;base64,)|script[^>]*\bsrc=|a\s+href="replay)/i.test(page) ||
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
  fs.mkdirSync(path.join(dataRoot,'src'),{recursive:true});
  if(pending()){
    const folder=path.join(state,'archive');
    const ids=fs.existsSync(folder)?fs.readdirSync(folder).filter(id=>/^[a-z0-9][a-z0-9_-]*$/.test(id)).sort().reverse():[];
    for(const [name,title] of [['solver-history.html','歷代排軸館'],['solver-failures.html','失敗歷史']]){
      const links=ids.flatMap(id=>{
        const suffix=name==='solver-history.html'?'-History.html':'-Failures.html';
        const file=[name,'Kazran'+suffix,'Tide'+suffix].find(f=>fs.existsSync(path.join(folder,id,f)));
        if(!file)return [];
        const url=path.relative(dataRoot,path.join(folder,id,file)).split(path.sep).map(encodeURIComponent).join('/');
        return '<p><a href="'+url+'">'+id+' · '+title+'</a></p>';
      });
      output(name,'<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><link rel="icon" type="image/png" href="'+icon+'"><title>Kazran · '+title+'</title>'+
        '<style>body{background:#0d1119;color:#eee;font:16px system-ui;max-width:48rem;margin:10vh auto;padding:1rem}a{color:#55e4d0}header{display:flex;align-items:center;gap:12px;font-size:23px;font-weight:700}</style>'+
        '<header><img src="'+icon+'" width="46" height="46" alt="">Kazran</header><h1>'+title+'</h1><p>新首領暫定，尚無當期紀錄。</p>'+links.join('')+'<a href="solver.html">自由排軸</a></html>');
    }
  }
  output('src/bookdata.js',require('./ai/season.cjs').offline(pending()??require(path.join(dataRoot,'seasons/current/season.json'))));
  const html=build();
  output('solver.html',html);
  console.log('solver.html · '+Buffer.byteLength(html)+' bytes');
}
module.exports = build;
module.exports.icon = icon;
module.exports.core = core;
module.exports.raidRules = raidRules;

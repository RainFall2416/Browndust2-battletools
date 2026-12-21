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
const library = require('./ai/library.cjs');
const readDeck = library.readDeck;
const {dataRoot,transaction}=require('./ai/catalog.cjs');
const {open,engine}=require('./ai/store.cjs');
function snapshot(){
  const ctx=open();
  try{
    // WAL readers need a single snapshot across the serial map and the
    // detail queries, including while an unrelated hunt is committing.
    ctx.db.exec('BEGIN');
    const view=library.snapshot(ctx);
    ctx.db.exec('COMMIT');
    return view;
  }finally{ctx.db.close()}
}
function label(m){
  return m.event.boss.name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
function offlineCode(name,m){
  if(name!=='src/bookdata.js')return read(name);
  return require('./ai/season.cjs').offline(m).replace(/"pages":\[[^\]]*\]/g,'"pages":[]');
}
function buildHistory({m,records,parameters,highlights,board,reference}=snapshot()) {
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
    read('history/data.js'),read('history/core.js'),
    ...(highlights.length?require('./build.cjs').core:['src/battle.js','src/planner.js','src/names.js','src/teams.js'])
       .map(name=>offlineCode(name,m)),
    read('history/finish.js'),read('history/sheet.js'),read('history/archive.js'),
  ].join('\n;\n');
  const style = read('history/archive.css');
  if (/<\/(?:script|style)\b/i.test(code + style)) throw Error('Unexpected closing tag');
  const sha = createHash('sha256').update(code).digest('base64');
  return read('history/archive.html')
    .replace('/*CSS*/', () => style)
    .replace('__BOSS__',()=>label(m))
    .replace('__PAYLOAD__', () => JSON.stringify({records,parameters,highlights,board,reference,season:m.id,boss:m.event.boss.name}).replaceAll('<', '\\u003c'))
    .replace("script-src 'unsafe-inline'", () => "script-src 'sha256-" + sha + "'")
    .replace('<!--ARCHIVE_CODE-->', () => '<script>' + code + '</script>')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->');
}
function buildFailures({m,failures,board}) {
  const code = [...require('./build.cjs').core,'history/finish.js','history/sheet.js','history/failures.js'].map(name=>offlineCode(name,m)).join('\n;\n');
  const payload = JSON.stringify(failures).replaceAll('<','\\u003c');
  if (/<\/script\b/i.test(code)) throw Error('Unexpected closing tag in source');
  const html=read('history/failures.html');
  const best=board.current;
  const stats=path.join(dataRoot,'seasons/current/stats.html');
  return html.replace('<body>',()=>'<body data-season="'+m.id+'">').replace('<!--STATS-->',()=>fs.existsSync(stats)?read(stats).trim():'')
    .replace(/<p>這裡收錄完整執行.*?<\/p>/,s=>m.engine==='fixed-v1'?
      '<p>固定劇本 · T'+m.target+' 我方回合結束前擊殺'+(m.benchmark.ref==='kill'?'':'並超過 '+m.benchmark.total+' 傷害')+'。末輪不計敵方回合末傷害。</p>':s)
    .replace(/<p>純輔助的魔獸裝.*?<\/p>/,s=>m.engine==='fixed-v1'?'<p>全程採用建檔時核對的裝備等級。</p>':
      m.refinement==='single24'?'<p>主輸出武器、毒蛇之手及手部 24 分，其餘一般裝備 23 分，純輔助魔獸裝另計。</p>':s)
    .replace(/<p>技能以 \+5 模擬.*?<\/p>/,s=>m.engine==='fixed-v1'?'':s)
    .replace('__BOSS__',()=>label(m))
    .replace('__BASELINE__',()=>best?'目前最快 T'+best.turn+'，溢傷 '+best.over.toLocaleString('zh-TW')+'。':'本期尚未擊殺。')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->')
    .replace('/*CSS*/', () => read('history/archive.css'))
    .replace("'__HASH__'", () => "'sha256-"+createHash('sha256').update(code).digest('base64')+"'" )
    .replace('__DATA__', () => payload)
    .replace('/*JS*/', () => code);
}
function pages(check){
  const ctx=open(undefined,true);
  try{
    engine(ctx);
    // Publish both HTML snapshots from the same committed set of replay IDs.
    return transaction(ctx.db,()=>{
      const view=library.snapshot(ctx),result={};
      for(const [file,build] of [['Tide-History.html',buildHistory],['Tide-Failures.html',buildFailures]]){
        const data=build(view), dest=path.join(dataRoot,file);
        if(check){
          if(read(dest)!==data)throw Error('Rebuild '+file+' with node tools/history.cjs build');
        }else{
          const tmp=dest+'.'+process.pid+'.tmp';
          fs.writeFileSync(tmp,data);
          fs.renameSync(tmp,dest);
        }
        result[file]=Buffer.byteLength(data);
      }
      return result;
    });
  }finally{ctx.db.close()}
}
module.exports = { pages, buildHistory, enginesForNode, readDeck };
if (require.main === module) {
  try { console.log(JSON.stringify(['build','check'].includes(process.argv[2]) ? pages(process.argv[2]==='check') : require('./ai/archive.cjs').main(process.argv.slice(2)))); }
  catch (e) { console.error(JSON.stringify({error:e.message})); process.exitCode=1; }
}

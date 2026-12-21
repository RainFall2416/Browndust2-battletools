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
  try{return library.snapshot(ctx)}finally{ctx.db.close()}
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
function* buildFailures({m,failures,board}) {
  const code = [...require('./build.cjs').core,'history/finish.js','history/sheet.js','history/failures.js'].map(name=>offlineCode(name,m)).join('\n;\n');
  if (/<\/script\b/i.test(code)) throw Error('Unexpected closing tag in source');
  const html=read('history/failures.html');
  const best=board.current;
  const stats=path.join(dataRoot,'seasons/current/stats.html');
  const template=html.replace('<body>',()=>'<body data-season="'+m.id+'">').replace('<!--STATS-->',()=>fs.existsSync(stats)?read(stats).trim():'')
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
    .replace('/*JS*/', () => code);
  const parts=template.split('__DATA__');
  if(parts.length!==2)throw Error('Expected one failure log placeholder');
  const {scope,blocks,initial}=require('./ai/failure-window.cjs').windowFor(failures);
  const [head,tail]=parts[0].split('<!--WINDOW-->');
  if(tail===undefined)throw Error('Expected failure log window');
  yield head+'<script id="scope" type="application/json">'+JSON.stringify(scope).replaceAll('<','\\u003c')+'</script>';
  for(const {first,last,targets,payload} of blocks)
    yield '<script type="application/octet-stream" class="older" data-first="'+first+'" data-last="'+last+'" data-targets="'+targets+'">'+payload+'</script>';
  let chunk=tail+'[',sep='';
  for(const entry of initial){
    chunk+=sep+JSON.stringify(entry).replaceAll('<','\\u003c');
    sep=',';
    if(chunk.length>=262144){yield chunk;chunk=''}
  }
  yield chunk+']'+parts[1];
}
// Match the original newline-tolerant check without loading a large HTML file.
function pageHash(file){
  const hash=createHash('sha256'),fd=fs.openSync(file,'r'),buffer=Buffer.allocUnsafe(262144);
  try{
    let n,cr=false;
    while((n=fs.readSync(fd,buffer))>0){
      const start=cr&&buffer[0]===10?1:0;
      cr=buffer[n-1]===13;
      // Keep UTF-8 bytes intact even when a character crosses a chunk boundary.
      hash.update(buffer.toString('latin1',start,n).replace(/\r\n?/g,'\n'),'latin1');
    }
    return hash.digest('hex');
  }finally{fs.closeSync(fd)}
}
function pages(check){
  const ctx=open(undefined,true),{db}=ctx,files=[];
  try{
    engine(ctx);
    // Two CLIs may finish in the opposite order. Never let a slower builder
    // overwrite an already published, newer pair of pages.
    let ticket;
    if(!check){
      db.exec('CREATE TABLE IF NOT EXISTS page_generation(id INTEGER PRIMARY KEY,issued INTEGER,published INTEGER)');
      ticket=db.prepare('INSERT INTO page_generation VALUES(1,1,0) ON CONFLICT(id) DO UPDATE SET issued=issued+1 RETURNING issued').get().issued;
    }
    const view=library.snapshot(ctx,{stream:true}),result={};
    for(const [file,chunks] of [['Tide-History.html',[buildHistory(view)]],['Tide-Failures.html',buildFailures(view)]]){
      const dest=path.join(dataRoot,file),tmp=dest+'.'+process.pid+'.'+ticket+'.tmp';
      const hash=check?createHash('sha256'):null,fd=check?null:fs.openSync(tmp,'wx');
      if(!check)files.push({tmp,dest});
      result[file]=0;
      try{
        for(const data of chunks){
          result[file]+=Buffer.byteLength(data);
          if(check)hash.update(data);
          else fs.writeFileSync(fd,data);
        }
      }finally{if(!check)fs.closeSync(fd)}
      if(check&&pageHash(dest)!==hash.digest('hex'))throw Error('Rebuild '+file+' with node tools/history.cjs build');
    }
    if(!check)transaction(db,()=>{
      if(!db.prepare('UPDATE page_generation SET published=? WHERE id=1 AND published<?').run(ticket,ticket).changes)return;
      for(const {tmp,dest} of files)fs.renameSync(tmp,dest);
    });
    return result;
  }finally{
    db.close();
    for(const {tmp} of files)fs.rmSync(tmp,{force:true});
  }
}
module.exports = { pages, buildHistory, enginesForNode, readDeck };
if (require.main === module) {
  try { console.log(JSON.stringify(['build','check'].includes(process.argv[2]) ? pages(process.argv[2]==='check') : require('./ai/archive.cjs').main(process.argv.slice(2)))); }
  catch (e) { console.error(JSON.stringify({error:e.message})); process.exitCode=1; }
}

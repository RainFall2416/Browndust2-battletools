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
  T13: 'src/archive/water-001/short-replay.js',
  T15: 'src/archive/water-001/search.js',
};
function enginesForNode() {
  const engines = Object.fromEntries(Object.entries(sources).map(([k, p]) => [k, require('../' + p)]));
  engines.solo = (data, slot, expanded) => engines.T15(data, slot, expanded, true);
  return engines;
}
const library = require('./ai/library.cjs');
const readDeck = library.readDeck;
const {dataRoot}=require('./ai/catalog.cjs');
const publication=require('./ai/publish.cjs');
const {open,engine}=require('./ai/store.cjs');
function snapshot(){
  const ctx=open();
  try{return library.snapshot(ctx,{stream:true})}finally{ctx.db.close()}
}
function label(m){
  return m.event.boss.name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
function offlineCode(name,m){
  if(name!=='src/bookdata.js')return read(name);
  return require('./ai/season.cjs').offline(m).replace(/"pages":\[[^\]]*\]/g,'"pages":[]');
}
function theoryData(theory=[]){
  return theory.map((r,i)=>'<script type="application/json" id="theory-'+i+'">'+JSON.stringify(r).replaceAll('<','\\u003c')+'</script>').join('');
}
function buildHistory({m,theory,records,parameters,highlights,board,reference}=snapshot()) {
  // Wrap each distinct archived CommonJS module once. Normalize LF before computing the inline hash.
  const {core,raidRules}=require('./build.cjs');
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
    ...raidRules.map(read),
    init,
    'const engines={' + map + '};',
    'engines.solo=(data,slot,expanded)=>engines.T15(data,slot,expanded,true);',
    read('history/data.js'),read('history/core.js'),
    ...(highlights.length?core.filter(p=>!raidRules.includes(p)):['src/battle.js','src/planner.js','src/names.js','src/teams.js'])
       .map(name=>offlineCode(name,m)),
    read('history/finish.js'),read('history/sheet.js'),read('history/theory.js'),read('history/archive.js'),
  ].join('\n;\n');
  const style = read('history/archive.css');
  if (/<\/(?:script|style)\b/i.test(code + style)) throw Error('Unexpected closing tag');
  const sha = createHash('sha256').update(code).digest('base64');
  return read('history/archive.html').replaceAll('__ICON__',require('./build.cjs').icon)
    .replace('/*CSS*/', () => style)
    .replace('__BOSS__',()=>label(m))
    .replace('__PAYLOAD__', () => JSON.stringify({records,parameters,highlights,board,reference,season:m.id,boss:m.event.boss.name}).replaceAll('<', '\\u003c'))
    .replace("script-src 'unsafe-inline'", () => "script-src 'sha256-" + sha + "'")
    .replace('<!--ARCHIVE_CODE-->', () => theoryData(theory)+'<script>' + code + '</script>')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->');
}
function* buildFailures({m,theory,failures,board}) {
  const code = [...require('./build.cjs').core,'history/finish.js','history/sheet.js','history/theory.js','history/failures.js'].map(name=>offlineCode(name,m)).join('\n;\n');
  if (/<\/script\b/i.test(code)) throw Error('Unexpected closing tag in source');
  const html=read('history/failures.html').replaceAll('__ICON__',require('./build.cjs').icon);
  const best=board.current;
  const stats=path.join(dataRoot,'seasons/current/stats.html');
  const template=html.replace('<body>',()=>'<body data-season="'+m.id+'">').replace('<!--STATS-->',()=>fs.existsSync(stats)?read(stats).trim():'')
    .replace(/<p>這裡收錄完整執行.*?<\/p>/,s=>m.engine==='fixed-v1'?
      '<p>固定劇本 · T'+m.target+' 我方回合結束前擊殺'+(m.benchmark.ref==='kill'?'':'並超過 '+m.benchmark.total+' 傷害')+'。末輪不計敵方回合末傷害。</p>':s)
    .replace(/<p>純輔助的魔獸裝.*?<\/p>/,s=>m.engine==='fixed-v1'?'<p>各軸依實際配裝重播，依部位與隊員槽分組比較。</p>':
      m.refinement==='single24'?'<p>主輸出武器、毒蛇之手及手部 24 分，其餘一般裝備 23 分，純輔助魔獸裝另計。</p>':
      '<p>新搜尋按提供的 24 分武器、毒蛇之手與手部件數分配，未指定的一般裝備為 23 分。純輔助的魔獸裝維持固定分數。既有排軸依原配裝重播。</p>')
    .replace(/<p>技能以 \+5 模擬.*?<\/p>/,s=>m.engine==='fixed-v1'?'':s)
    .replace('__BOSS__',()=>label(m))
    .replace('__BASELINE__',()=>best?.groups?'最快 T'+best.turn+'，分 '+best.groups+' 組比較。':best?'目前最快 T'+best.turn+'，溢傷 '+best.over.toLocaleString('zh-TW')+'。':'本期尚未擊殺。')
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n' + read('LICENSE') + '-->')
    .replace('/*CSS*/', () => read('history/archive.css'))
    .replace("'__HASH__'", () => "'sha256-"+createHash('sha256').update(code).digest('base64')+"'" )
    .replace('/*JS*/', () => code);
  const parts=template.split('__DATA__');
  if(parts.length!==2)throw Error('Expected one failure log placeholder');
  const {scope,blocks,initial}=require('./ai/failure-window.cjs').windowFor(failures);
  const [head,tail]=parts[0].split('<!--WINDOW-->');
  if(tail===undefined)throw Error('Expected failure log window');
  yield head+theoryData(theory)+'<script id="scope" type="application/json">'+JSON.stringify(scope).replaceAll('<','\\u003c')+'</script>';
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
function pages(check,automatic=false){
  const ctx=open(undefined,true),{db}=ctx,files=[];
  try{
    engine(ctx);
    // Two CLIs may finish in the opposite order. Never let a slower builder
    // overwrite an already published, newer pair of pages.
    const ticket=check?null:publication.issue(db);
    const view=library.snapshot(ctx,{stream:true}),result={};
    for(const [file,chunks] of [['solver-history.html',[buildHistory(view)]],['solver-failures.html',buildFailures(view)]]){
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
    if(!check){
      const deferred=publication.publish(db,ticket,files);
      if(deferred){
        if(!automatic)throw Error(deferred.code+' '+deferred.file+' 發布延後，解除占用後執行 node tools/history.cjs build');
        return {deferred};
      }
    }
    return result;
  }finally{
    db.close();
    for(const {tmp} of files){
      try{fs.rmSync(tmp,{force:true})}
      catch(e){
        if(!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;
        console.warn('暫存檔仍被占用 '+path.basename(tmp));
      }
    }
  }
}
module.exports = { pages, buildHistory, enginesForNode, readDeck };
if (require.main === module) {
  const cmd=process.argv[2];
  const draft=require('./ai/catalog.cjs').pendingStatus();
  if(draft&&!process.argv.includes('--season')&&!process.argv.includes('--id')&&['verify','success','failures'].includes(cmd)){
    console.log(JSON.stringify({...draft,verified:false,count:0}));
  }else try { console.log(JSON.stringify(['build','check','publish'].includes(cmd) ? pages(cmd==='check',cmd==='publish') : require('./ai/archive.cjs').main(process.argv.slice(2)))); }
  catch (e) { console.error(JSON.stringify({error:e.message})); process.exitCode=1; }
}

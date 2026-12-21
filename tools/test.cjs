'use strict';
// A new season checkout intentionally has no local copy of older history.
const {spawnSync}=require('node:child_process');
const {id}=require('../seasons/current/season.json');
function node(...args) {
  const r=spawnSync(process.execPath,args,{stdio:'inherit',windowsHide:true});
  if(r.error)throw r.error;
  if(r.status!==0)process.exit(r.status??1);
}
if(id==='water-001'){
  node('--test','test/*.test.cjs');
}else{
  console.log('驗證當期 '+id+' 與通用引擎。water-001 專用測試隨該期執行。');
  node('tools/tide.cjs','status');
  node('tools/history.cjs','verify');
  node('--test','test/core.test.cjs','test/research.test.cjs');
}

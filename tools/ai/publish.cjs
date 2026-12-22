'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {transaction}=require('./catalog.cjs');

function issue(db){
  db.exec('CREATE TABLE IF NOT EXISTS page_generation(id INTEGER PRIMARY KEY,issued INTEGER,published INTEGER);'+
    'CREATE TABLE IF NOT EXISTS page_retry(id INTEGER PRIMARY KEY,ticket INTEGER,code TEXT,file TEXT,due INTEGER)');
  return db.prepare('INSERT INTO page_generation VALUES(1,1,0) ON CONFLICT(id) DO UPDATE SET issued=issued+1 RETURNING issued').get().issued;
}
function pending(db){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='page_retry'").get())return null;
  return db.prepare('SELECT ticket,code,file,due FROM page_retry WHERE id=1').get()??null;
}
// Windows readers can deny deletion while opening an offline page. Keep the
// old file on disk and release SQLite before waiting. A newer snapshot wins.
function publish(db,ticket,files){
  const waits=[40,100,250,500,1000];
  const wait=new Int32Array(new SharedArrayBuffer(4));
  const current=db.prepare('SELECT published FROM page_generation WHERE id=1');
  const defer=db.prepare('INSERT OR REPLACE INTO page_retry VALUES(1,?,?,?,unixepoch()+30)');
  // The large failure page is the more likely one to be open.
  const remaining=files.slice().reverse();
  for(let attempt=0;;attempt++){
    const locked=transaction(db,()=>{
      if(current.get().published>=ticket||pending(db)?.ticket>ticket)return null;
      while(remaining.length){
        const {tmp,dest}=remaining[0];
        try{fs.renameSync(tmp,dest)}
        catch(e){
          if(!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;
          defer.run(ticket,e.code,path.basename(dest));
          return pending(db);
        }
        remaining.shift();
      }
      db.prepare('UPDATE page_generation SET published=? WHERE id=1').run(ticket);
      db.prepare('DELETE FROM page_retry WHERE id=1 AND ticket<=?').run(ticket);
      return null;
    });
    if(!locked||attempt===waits.length)return locked;
    Atomics.wait(wait,0,0,waits[attempt]);
  }
}
module.exports={issue,pending,publish};

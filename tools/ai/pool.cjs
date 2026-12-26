'use strict';
const {Worker}=require('node:worker_threads');

// One pool per controller/season. Only immutable catalogue and engine code
// survive a lane. Replies, RNGs, caches, leases and plans belong to one job.
function createPool(mode='system'){
  let pinning,affinity={bound:0};
  function schedule(){
    if(mode==='system'||mode==='full'||pinning)return;
    // Start the helper once the first wave of workers has been created.
    pinning=new Promise(resolve=>setImmediate(resolve))
      .then(()=>require('./cpu.cjs').bind(mode)).then(result=>{affinity=result})
      .finally(()=>{pinning=undefined});
  }
  const idle=[],all=new Set();
  function discard(w){
    all.delete(w);
    const i=idle.indexOf(w);
    if(i>=0)idle.splice(i,1);
  }
  function acquire(){
    if(idle.length)return idle.pop();
    const w=new Worker(require.resolve('./solve.cjs'),{name:'KazranSim',workerData:{solver:true}});
    all.add(w);
    schedule();
    w.on('error',()=>discard(w));
    w.on('exit',()=>discard(w));
    return w;
  }
  async function execute(data,write){
    const w=acquire();
    try{
      return await new Promise((resolve,reject)=>{
        const exit=code=>fail(Error('worker exit '+code));
        function cleanup(){
          w.off('exit',exit).off('error',fail).off('message',receive);
        }
        function fail(error){
          cleanup();
          reject(error);
        }
        async function receive(message){
          if(message.done){
            cleanup();
            if(message.error)reject(Error(data.ref+' '+message.error));
            else {idle.push(w);resolve(message.value)}
            return;
          }
          try{w.postMessage(await write(message))}
          catch(error){fail(error)}
        }
        w.once('error',fail).once('exit',exit).on('message',receive);
        w.postMessage(data);
      });
    }catch(error){
      discard(w);
      await w.terminate();
      throw error;
    }
  }
  async function close(){
    await pinning;
    const workers=[...all];
    all.clear();idle.length=0;
    await Promise.all(workers.map(w=>w.terminate()));
  }
  return {execute,close,get affinity(){return affinity}};
}
module.exports={createPool};

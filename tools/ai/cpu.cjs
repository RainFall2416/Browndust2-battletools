'use strict';
const os=require('node:os');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');

async function bind(mode){
  if(process.platform!=='win32'||process.arch!=='x64'||os.cpus().length>64||
    !['auto','cache','background'].includes(mode))return {bound:0};
  try{
    const {stdout}=await promisify(execFile)('powershell.exe',[
      '-NoProfile','-NonInteractive','-File',require.resolve('./affinity.ps1'),String(process.pid),mode
    ],{windowsHide:true,timeout:8000});
    if(stdout.trim())return JSON.parse(stdout);
  }catch{return {bound:0,fallback:true}}
  return {bound:0};
}
function sample(){
  const cores=os.cpus();
  let total=0,idle=0;
  for(const {times} of cores){
    idle+=times.idle;
    total+=Object.values(times).reduce((a,b)=>a+b,0);
  }
  return {total,idle,cores:cores.length||1};
}
function next({mode,cap,current,busy,wait}){
  if(mode==='system'||mode==='cache')return cap;
  // Hysteresis prevents oscillation when the foreground load fluctuates.
  if(busy>0.90||wait>0.55)return Math.max(1,current-1);
  if(busy<0.76&&wait<0.40)return Math.min(cap,current+1);
  return current;
}
function scheduler(mode,limit){
  if(!['auto','cache','background','full','system'].includes(mode))throw Error('cpu 請用 auto、cache、background、full 或 system');
  const dynamic=!['system','cache'].includes(mode);
  const cap=dynamic?Math.min(limit,os.availableParallelism(),mode==='background'?6:mode==='auto'?8:24):limit;
  let current=mode==='full'?Math.min(cap,12):cap;
  return {mode,cap,get workers(){return current},adjust(before,db){
    const end=sample(),busy=1-(end.idle-before.idle)/Math.max(1,end.total-before.total);
    const t=db.workerMs,sum=Object.values(t).reduce((a,b)=>a+b,0);
    const wait=(t.admit+t.commit)/Math.max(1,sum);
    current=next({mode,cap,current,busy,wait});
    return {systemPct:Math.round(100*busy),waitPct:Math.round(100*wait),nextWorkers:current};
  }};
}
module.exports={bind,sample,next,scheduler};

'use strict';
// Desktop control for the existing seasonal loop. The controller still owns
// leases, worker limits, inventory checks, stop requests and record decisions.
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {parseArgs}=require('node:util');
const {setTimeout:delay}=require('node:timers/promises');
const {root,state,check}=require('./ai/catalog.cjs');
const {open}=require('./ai/store.cjs');
const competition=require('./ai/competition.cjs');
const {list,control}=require('./ai/loop.cjs');
const log=console.log;
function describe(plan){
  if(!plan?.objective)return;
  log('  模擬 '+plan.source+'　'+(plan.kill?'T'+plan.kill+' 擊殺':'未擊殺')+'　'+
    (plan.aim?'下一步測試 T'+plan.aim+' 或更早擊殺':'已在首輪擊殺'));
}

function display(r){
  const status=r.running?(r.stopping?'等待本批完成':'執行中'):'已停止';
  log(`T${r.target}  ${status}  ${r.state}  ${r.workers} workers  已完成 ${r.batches} 批  已計算 ${(r.computed??0).toLocaleString()} 組`);
  describe(r);
  if(r.next?.objective){log('  已完成本劇本，請重新啟動以切換劇本。');describe(r.next)}
  if(r.loadout){
    const {limits,used,actors,review,primary,main,secondary,slot7,slot8}=r.loadout;
    const names=actors?.map(([name,s])=>name+' '+s).join('　')||
      (primary?primary+' '+main+'　次輸出 '+secondary:'第 7 格 '+slot7+'　第 8 格 '+slot8);
    log('  武器／毒蛇／手部　'+(limits?'上限 '+limits.join('/')+'　':'')+(used?'實用 '+used.join('/')+'　':'')+r.gear);
    if(actors?.length||!actors)log('  '+names);
    if(review)log('  '+review);
  }
  if(r.last?.best)log('  最近一批 '+r.last.best);
  if(r.error)log('  '+r.error);
}
function parse(cmd,args){
  const keys=cmd==='start'?'target season cpu workers budget batches intervene gear group weapon24 ring24 gloves24':'target season';
  const options=Object.fromEntries(keys.split(' ').map(k=>[k,{type:'string'}]));
  if(cmd==='stop')options.all={type:'boolean'};
  if(cmd==='start')options.continuous={type:'boolean'};
  const {values,tokens}=parseArgs({args,options,tokens:true});
  check(new Set(tokens.map(t=>t.name)).size===tokens.length,'參數不可重複');
  check(!values.all||!values.target,'--all 不可與 --target 並用');
  check(!values.continuous||values.batches===undefined,'--continuous 不可與 --batches 並用');
  return values;
}
async function choose(ctx,cmd,stage,plan){
  const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
  const ask=async (text,def='')=>(await rl.question(text+' ')).trim()||def;
  try{
    if(cmd==='stop'){
      const active=list(ctx.db).filter(r=>r.running);
      active.forEach((r,i)=>log((i+1)+'. '+r.workers+' workers　劇本 T'+r.target+'　已完成 '+r.batches+' 批'));
      const n=await ask('輸入要停止的序號，A 全部停止，直接 Enter 取消');
      if(!n)return;
      if(n.toUpperCase()==='A')return {all:true};
      check(active[n-1],'請輸入執行中的工作序號');
      return {target:active[n-1].target};
    }
    const o={};
    if(plan.gear==='locked')log('沿用 '+plan.source+' 原裝與同級組。');
    else{
      const counts=await ask('24 分件數，依序輸入武器 毒蛇 手部，預設 0 0 0','0 0 0');
      check(/^[0-7](\s+[0-7]){2}$/.test(counts),'請輸入三個 0～7 的數字，以空格分開');
      const [w,r,g]=counts.split(/\s+/);
      if(+w||+r||+g)Object.assign(o,{weapon24:w,ring24:r,gloves24:g});
    }
    const preview=stage==='preview',workers=preview?2:8;
    const budget=preview?128:400000;
    o.workers=await ask(`worker 數量 1～24，預設 ${workers}`,String(workers));
    if(!preview&&+o.workers<=8)o.cpu='auto';
    o.budget=await ask(`每批提案數，預設 ${budget}`,String(budget));
    const batches=await ask('批數，0 表示持續搜尋，預設 '+(preview?'1':'0'),preview?'1':'0');
    if(batches!=='0')o.batches=batches;
    else o.continuous=true;
    log(`${o.workers} workers ／ 每批 ${o.budget} ／ ${o.batches?o.batches+' 批':'持續搜尋'}`);
    if((await ask('輸入 Y 啟動，其他鍵取消')).toUpperCase()==='Y')return o;
  }finally{rl.close()}
}
async function start(ctx,o,target){
  const {db,m}=ctx;
  if(competition.state(db).stage==='preview'){
    o.workers??='2';
    o.budget??='128';
    if(o.batches===undefined&&!o.continuous)o.batches='1';
  }
  delete o.continuous;
  check(['preview','formal'].includes(competition.state(db).stage),'預演正在準備轉正，無法啟動');
  check(!list(db).some(r=>r.target===target&&r.running),'該目標已在執行，未重複啟動');
  const dir=path.join(state,'solver-logs',m.id);
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,`T${target}-${Date.now()}-${process.pid}.log`);
  const fd=fs.openSync(file,'wx');
  let child;
  try{
    const args=Object.entries({...o,season:m.id}).flatMap(([k,v])=>['--'+k,v]);
    child=spawn(process.execPath,[require.resolve('./solver.cjs'),'loop',...args],
      {cwd:root,detached:true,windowsHide:true,stdio:['ignore',fd,fd]});
  }finally{fs.closeSync(fd)}
  await require('node:events').once(child,'spawn');
  child.unref();
  log('執行紀錄 '+file);
  // Check our own PID. A competing launcher can win the SQLite claim.
  const until=Date.now()+90000;
  for(;;){
    await delay(400);
    const row=list(db).find(r=>r.pid===child.pid);
    if(child.exitCode!==null||child.signalCode){
      const output=fs.readFileSync(file,'utf8').trim();
      check(child.exitCode===0,output.slice(-500)||'求解器意外結束');
      const result=JSON.parse(output);
      display({...result,running:false});
      return;
    }
    if(row?.pid===child.pid&&row.running&&(row.loadout||Date.now()>=until)){
      display(row);
      if(!row.loadout)log('仍在準備，請稍後以 node tools/solver.cjs monitor 核對實際配裝。');
      return;
    }
    check(Date.now()<until,'尚未確認啟動，請先查詢狀態及執行紀錄，勿重複啟動');
  }
}
async function stop(ctx,o){
  const active=list(ctx.db).filter(r=>r.running&&(o.all||r.target===+o.target));
  if(!active.length)return log('沒有符合的執行中搜尋。');
  for(const {target} of active)await control(ctx,'loop-stop',{target});
  log('已送出停止要求，等待目前批次完成寫入。關閉此視窗不會取消停止要求。');
  let next=Date.now()+15000;
  for(;;){
    const waiting=list(ctx.db).filter(r=>r.running&&active.some(a=>a.target===r.target&&a.pid===r.pid));
    if(!waiting.length)break;
    if(Date.now()>=next){
      waiting.forEach(display);
      next=Date.now()+15000;
    }
    await delay(1000);
  }
  for(const r of list(ctx.db).filter(r=>active.some(a=>a.target===r.target)))display(r);
}
async function main([cmd,...args]){
  check(['start','stop','monitor'].includes(cmd),'請用 start、stop 或 monitor');
  const pending=require('./ai/catalog.cjs').pendingStatus();
  if(pending){
    const msg='首領暫定，求解器尚未啟用。'+pending.next;
    check(cmd!=='start',msg);
    return log(msg);
  }
  const ctx=open();
  try{
    const {db,m}=ctx,stage=competition.state(db).stage;
    log(`${m.event.boss.name}  ${m.id}  ${stage}`);
    const rows=list(db);
    rows.forEach(display);
    if(cmd==='monitor'||cmd==='stop'&&!args.length&&!rows.some(r=>r.running)){
      if(!rows.some(r=>r.running))log('目前沒有執行中的搜尋。');
      return;
    }
    const options=args.length?parse(cmd,args):null;
    check(!options?.season||options.season===m.id,'只支援目前啟用的期別 '+m.id);
    const plan=cmd==='start'&&options?.target===undefined?require('./ai/objective.cjs').automatic(ctx,options?.group):null;
    describe(plan);
    if(plan?.objective==='minimum')return;
    const o=options??await choose(ctx,cmd,stage,plan);
    if(!o)return log('已取消。');
    if(o.target!==undefined)require('./ai/store.cjs').goal(m,+o.target);
    if(cmd==='start')await start(ctx,o,plan?.target??+o.target);
    else{
      if(!o.all&&o.target===undefined){
        const running=rows.filter(r=>r.running);
        check(running.length<=1,'多個搜尋執行中，請指定要停止的工作或 --all');
        o.target=running[0]?.target;
      }
      await stop(ctx,o);
    }
  }finally{ctx.db.close()}
}
module.exports={main};

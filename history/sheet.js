'use strict';
// One offline PNG. The live battle and the archived models supply separate
// action ledgers so that legacy skill codes never become planner skill IDs.
const SolverSheet=(()=>{
  const num=n=>n.toLocaleString('zh-TW',{maximumFractionDigits:2});
  function gear(B,units){
    const stat=x=>(B.labels[x.key]||x.key)+' +'+num(x.value)+x.unit;
    return units.map(u=>({name:u.name,panel:u.panel,items:u.equipment.map(e=>{
      const w=B.items.get(e.id),ref=w.fixedRef??e.override??e.ref??u.ref;
      const primary=['main1','main2'].map(slot=>{
        const key=e[slot],x=w[slot].find(v=>v.key===key),scale=x.unit==='%'?100:1;
        const amount=w.refine.find(v=>v.key===key).value*(6+ref);
        return stat({...x,value:x.value+B.floor(amount*scale)/scale});
      });
      return [w.name,String(ref),...primary,...e.subs.map(k=>stat(w.sub.find(x=>x.key===k))),
        w.extra.map(stat).join('、')||'—'];
    })}));
  }
  function live(T,c,p,v){
    const turns=v.turns.map((t,j)=>{
      const r=p.rounds[j];
      return {t:t.t,hero:T.heroes[r.hero],sp:t.spent,start:t.start,actions:t.rows.map(a=>[
        p.units[a.i].name,a.s.name,a.b||0,T.nameAt(p,r.pos[a.i]),r.pos[a.i]])};
    });
    return {id:c.id,title:c.title,boss:p.enemy,total:c.total,kill:c.kill,invalid:c.invalid,turns,
      note:'重播配裝   /   詞條已含強化值，副詞條按原順序列出。',units:gear(T.battle,v.turns[0].gearLog)};
  }
  function legacy(H,r,id,roles,rows,reference,boss){
    const turns=rows.map(t=>({t:t.t,hero:H.hero[t.g],sp:t.spend,start:t.start,actions:H.actors(t).map(a=>
      [roles[a.a],a.k===14?'魔法增幅':H.names[a.k],a.b||0,H.pos(a.pos),a.pos])}));
    const names=new Set(turns.flatMap(t=>t.actions.map(a=>a[0])));
    const units=roles.flatMap((name,i)=>{
      if(!names.has(name))return [];
      const o=r.o,key=i===6?'n':'f',aux=o.aux?.[i];
      const panel=i===6||i===7?{atk:o[key+'a'],rate:o[key+'c'],crit:o[key+'d'],hp:o[key+'h']}:
        aux&&{atk:aux.stat,rate:aux.cr,crit:aux.cd,hp:aux.hp};
      return [{name,panel,items:reference?.find(u=>u.name===name)?.items||[]}];
    });
    return {id,title:r.title,boss,total:r.total,kill:r.kill,invalid:r.invalid,turns,units,
      note:reference?'F32 參考配裝   /   R16 僅保存面板。下列詞條來自對照軸，部分輔助面板不同。':
        '歷史面板   /   原紀錄未保存逐件裝備與詞條，僅列出可核對的數值。'};
  }
  function draw(s){
    const w=1600,pad=48,card=742,step=484;
    const equipmentHeight=s.units.reduce((n,u)=>n+46+34*u.items.length,0);
    const turnsY=336+equipmentHeight;
    const canvas=document.createElement('canvas');
    canvas.width=w;
    canvas.height=turnsY+step*Math.ceil(s.turns.length/2)+54;
    const ctx=canvas.getContext('2d');
    const ink='#112739',sub='#46637a',teal='#006e65',mint='#70efcf',white='#ffffff';
    function box(x,y,width,height,fill,r=0){
      ctx.fillStyle=fill;ctx.beginPath();ctx.roundRect(x,y,width,height,r);ctx.fill();
    }
    function text(value,x,y,size,color,max,weight=500,align='left'){
      ctx.font=weight+' '+size+'px "Microsoft JhengHei","PingFang TC",sans-serif';
      ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(String(value),x,y,max);
    }
    box(0,0,w,canvas.height,'#eef4f7');
    box(0,0,w,165,ink);
    box(pad,32,8,98,mint,4);
    text('潮 汐    /    '+s.id+'    ·    '+s.boss,pad+30,61,25,mint,920,700);
    text(s.title,pad+30,119,42,white,940,800);
    text(s.invalid?'已失效':s.kill?'T'+s.kill+' 擊殺':'未擊殺',w-pad,61,25,s.invalid?'#ffb0a3':mint,410,700,'right');
    text('結算   '+num(s.total),w-pad,117,34,white,490,700,'right');
    text('01    角色與裝備',pad,214,30,ink,340,800);
    text(s.note,374,212,23,sub,1175,600);
    const columns=[16,259,340,530,720,910,1100,1290,1490];
    let y=233;
    const line=(arr,header)=>arr.forEach((v,i)=>text(v,pad+columns[i],y+25,21,
      header?white:i===0?ink:sub,columns[i+1]-columns[i]-10,header||i===0?700:500));
    box(pad,y,w-2*pad,36,teal,5);
    line(['裝備','分數','主屬性一','主屬性二','副詞條一','副詞條二','副詞條三','額外屬性'],true);
    y+=36;
    for(const u of s.units){
      box(pad,y,w-2*pad,46,'#dbe9ee');
      text(u.name,pad+16,y+32,24,teal,242,800);
      const stats=[['hp','生命'],['atk','攻擊／魔法力'],['rate','致命率'],['crit','致命傷害']]
        .filter(([k])=>Number.isFinite(u.panel?.[k])).map(([k,label])=>label+' '+num(u.panel[k])+(['rate','crit'].includes(k)?'%':''));
      text(stats.join('      '),pad+285,y+31,21,ink,895,600);
      if(!u.items.length)text(u.name.startsWith('ET')?'召喚物':'未記錄裝備',w-pad-18,y+31,20,sub,240,600,'right');
      y+=46;
      u.items.forEach((item,i)=>{
        box(pad,y,w-2*pad,34,i%2?'#f7fafc':white);
        line(item,false);y+=34;
      });
    }
    text('02    逐輪出手與站位',pad,turnsY-20,30,ink,600,800);
    text('上方 A 排，左 5 → 右 1     /     格內數字為出手順序',w-pad,turnsY-20,22,sub,850,600,'right');
    for(const [k,t] of s.turns.entries()){
      const x=pad+(k%2)*(card+20),top=turnsY+Math.floor(k/2)*step;
      box(x,top,card,step-20,white,16);
      box(x,top,card,60,ink,12);
      text('T'+t.t,x+20,top+41,32,mint,80,800);
      text(t.hero||'我方行動',x+115,top+39,24,white,320,700);
      text('SP   '+t.sp+' / '+t.start,x+card-20,top+39,23,white,230,700,'right');
      for(let j=0;j<25;j++){
        const ix=t.actions.findIndex(a=>a[4]===j);
        const gx=x+487+(4-j%5)*47,gy=top+127+Math.floor(j/5)*47;
        box(gx,gy,43,43,ix<0?'#eaf0f4':teal,7);
        text(ix<0?'ABCDE'[Math.floor(j/5)]+(j%5+1):ix+1,gx+21,gy+30,ix<0?16:24,ix<0?sub:white,40,700,'center');
      }
      for(const [i,title] of ['#','角色','技能／爆發','位置'].entries())
        text(title,x+[20,62,224,408][i],top+94,20,sub,146,700);
      for(const [i,[name,action,b,pos]] of t.actions.entries()){
        const sy=top+105+i*38;
        box(x+12,sy,452,36,i%2?white:'#eff7f7',4);
        text(i+1,x+20,sy+26,22,teal,36,800);
        text(name,x+62,sy+26,21,ink,151,600);
        text(action+(b?' L'+b:''),x+224,sy+26,21,teal,174,600);
        text(pos,x+408,sy+26,21,ink,52,700);
      }
    }
    text('Kazran    /    '+s.id+'    ·    模擬重播    ·    SP 為預付／開場可用',pad,canvas.height-21,21,sub,1450,600);
    return canvas;
  }
  function download(s){
    draw(s).toBlob(blob=>{
      if(!blob){window.alert('圖片建立失敗');return}
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download='solver-'+s.id+'-裝備與出手順序.png';
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    },'image/png');
  }
  return {gear,legacy,live,draw,download};
})();
if(typeof module!=='undefined')module.exports=SolverSheet;

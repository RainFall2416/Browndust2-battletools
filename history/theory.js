'use strict';
// Parse only the selected series when the reader expands it.
function showTheory(container,c){
  container.querySelector('.theory')?.remove();
  if(!c.theory)return;
  const details=document.createElement('details'),label=document.createElement('summary');
  details.className='theory';
  label.textContent='23／24 理論配裝 · '+(c.theory.reason||((c.theory.done??0)+'／'+(c.theory.size??'待算')));
  details.append(label);
  container.append(details);
  details.ontoggle=()=>{
    if(!details.open||details.children.length>1||!c.theory.done)return;
    const [parts,rows]=JSON.parse(document.getElementById('theory-'+c.theory.index).textContent);
    const controls=document.createElement('div'),output=document.createElement('p');
    const names={Weapon:'武器',Jewelry:'毒蛇',Gloves:'手部'};
    const draw=()=>{
      const mask=inputs.reduce((n,x,i)=>n+(x.checked?2**i:0),0);
      const r=rows[mask];
      output.textContent=!r?'待計算':r[2]||((r[0]?'T'+r[0]+' 擊殺':'未擊殺')+' · 傷害 '+r[1].toLocaleString('zh-TW')+
        ' · '+(r[0]?'溢傷 ':'差距 ')+Math.abs(r[1]-c.p.hp).toLocaleString('zh-TW'));
    };
    const inputs=parts.map(([slot,part,i])=>{
      const u=c.p.units[slot],label=document.createElement('label'),x=document.createElement('input');
      x.type='checkbox';x.checked=u.equipment[i].ref===24;x.onchange=draw;
      label.append(x,u.name+' '+names[part]+' 24　');
      controls.append(label);
      return x;
    });
    details.append('勾選為 24，未勾為 23。僅供試算，不會改變原軸或授權件數。',controls,output);
    draw();
  };
}

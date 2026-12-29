'use strict';
const html=x=>String(x??'').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[v]);
const uiText=(id,text)=>{if($(id))$(id).textContent=text};
const choice=(values,current)=>values.map(([v,n])=>`<option value="${html(v)}" ${String(v)===String(current)?'selected':''}>${html(n)}</option>`).join('');
const editField=(id,label,value,type='text',max=48)=>`<label class="entry">${html(label)}<input id="${id}" type="${type}" value="${html(value)}" maxlength="${max}" ${type==='number'?'min="0" max="9999" required':''}></label>`;
function download(data,name){
 const el=document.createElement('a');el.href=URL.createObjectURL(data);el.download=name;el.click();setTimeout(()=>URL.revokeObjectURL(el.href),18000)
}
function errorText(e){toast(e.message||String(e))}
let db=null,books=new Map(),saving,swapping=false,timerStart=0,timerBase=0,refreshPending;
function saveTimeText(){
 const d=new Date();
 return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
}
function ensureCards(p){
 if(!p)return;
 if(!Array.isArray(p.cards)||!p.cards.length){p.cards=[snapshotCard(p)];p.cardIdx=0}
 if(!Number.isInteger(p.cardIdx)||p.cardIdx<0||p.cardIdx>=p.cards.length)p.cardIdx=0;
 if(!p.templateSettings||typeof p.templateSettings!=='object'||Array.isArray(p.templateSettings))p.templateSettings={};
}
function syncCurrentCard(){
 if(typeof project==='undefined'||!project)return;
 ensureCards(project);
 const prev=project.cards[project.cardIdx];
 const snap=snapshotCard(project);
 if(prev&&prev._customLabel&&typeof prev.label==='string'&&prev.label){
  snap.label=prev.label;
  snap._customLabel=true;
 }
 project.cards[project.cardIdx]=snap;
}
function listAllStored(){
 return new Promise(resolve=>{
  const out={};
  for(const [k,v] of books.entries()){
   if(k!=='recent'&&Object.hasOwn(catalog,k)&&v)out[k]=v;
  }
  if(typeof project!=='undefined'&&project&&Object.hasOwn(catalog,project.sport)){
   syncCurrentCard();
   out[project.sport]=project;
  }
  if(!db){resolve(out);return}
  try{
   const tx=db.transaction('programs','readonly'),store=tx.objectStore('programs');
   const keysReq=store.getAllKeys(),valsReq=store.getAll();
   tx.oncomplete=()=>{
    const keys=keysReq.result||[],vals=valsReq.result||[];
    for(let i=0;i<keys.length;i++){
     const k=keys[i],v=vals[i];
     if(k!=='recent'&&Object.hasOwn(catalog,k)&&v&&!out[k])out[k]=v;
    }
    resolve(out);
   };
   tx.onerror=tx.onabort=()=>resolve(out);
  }catch{resolve(out)}
 });
}
function putStored(key,val){
 books.set(key,val);
 if(!db)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  try{
   const tx=db.transaction('programs','readwrite');
   tx.objectStore('programs').put(val,key);
   tx.oncomplete=()=>resolve();
   tx.onerror=tx.onabort=()=>reject(tx.error||Error('Falha ao gravar no navegador.'));
  }catch(err){reject(err)}
 });
}
const opener=()=>new Promise((res,rej)=>{
 const r=indexedDB.open('Flue-Sports-2',1);r.onupgradeneeded=()=>r.result.createObjectStore('programs');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)
});
async function retrieve(id){
 if(books.has(id))return books.get(id);
 if(!db)return null;
 return new Promise(resolve=>{let r=db.transaction('programs').objectStore('programs').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>resolve(null)})
}
function persist(){
 clearTimeout(saving);
 if(typeof project==='undefined'||!project)return;
 syncCurrentCard();
 books.set(project.sport,project);
 if(!db){uiText('saved','Exporte o projeto');return}
 try{
  let current=project,tx=db.transaction('programs','readwrite');tx.objectStore('programs').put(project,project.sport);tx.objectStore('programs').put(project.sport,'recent');
  tx.oncomplete=()=>{if(current===project)uiText('saved','Salvo '+saveTimeText())};tx.onabort=tx.onerror=()=>uiText('saved','Exporte o projeto')
 }catch{uiText('saved','Exporte o projeto')}
}
function saveSoon(){clearTimeout(saving);syncCurrentCard();uiText('saved','Salvando…');saving=setTimeout(persist,350)}
window.addEventListener('pagehide',persist);
document.addEventListener('visibilitychange',()=>{if(document.hidden)persist()});
function invalidate(logo=false){
 if(logo){emblems=[0,1,2,3].map(emblem);showMarks()}
 rebuild();saveSoon();clearTimeout(refreshPending);refreshPending=setTimeout(thumbs,290)
}
async function warmImages(data){
 const imgs=[...data.marks,...data.sides.flatMap(t=>t.list.map(a=>a.image))].filter(Boolean);
 await Promise.all(imgs.map(u=>cached(u).decode()));
 const keep=new Set(imgs);for(let old of picCache.keys())if(!keep.has(old))picCache.delete(old)
}
function tabTo(id){
 setActive('#sideTabs button',b=>b.dataset.tab===id);
 all('.tabpanel').forEach(el=>el.hidden=el.id!==id);
 $('swatches').parentElement.hidden=false
}
function initButtons(){
 let group;
 for(const v of Object.values(catalog)){
  if(group?.label!==v.group){group=document.createElement('optgroup');group.label=v.group;$('sport').append(group)}
  group.append(new Option(v.label,v.id))
 }
 $('sport').onchange=async e=>{
  if(swapping)return;swapping=true;let next=e.target.value;$('sport').disabled=true;stopClock();persist();
  try{let p=await retrieve(next);await activate(p?validProject(p):preset(next))}
  catch(e){errorText(e);$('sport').value=project.sport}finally{$('sport').disabled=false;swapping=false}
 };
 all('#sideTabs button').forEach(b=>b.onclick=()=>tabTo(b.dataset.tab));
 $('eventEdit').onclick=editEvent;$('project').onclick=projectManager;
 $('png').onclick=()=>{const snap=makeCanvas(),ctx=snap.getContext('2d'),is2d=view.renderMode==='2d',attached=!is2d&&attachPlane();drawScene(attached?baseInk:ctx,artKind,artCache,t,{...view,x:view.x+(is2d?0:offset[0]),y:view.y+(is2d?0:offset[1])},2,1,0);if(attached){drawWarp(ctx,warpMatrix());applyGrass(ctx)}snap.toBlob(blob=>{if(blob)download(blob,'Flue-'+project.sport+'-'+artKind+'.png')})};
 $('showLogo').onclick=()=>{if(!powered)$('air').click();change(vers().findIndex(a=>a[0]==='logo'))};
 for(const [key,label,min,max,suffix] of [['depth','Espessura',0,80,''],['angle','Ângulo',-65,65,'°'],['logoSize','Tamanho',45,130,'%']]){
  $('logoRanges').insertAdjacentHTML('beforeend',`<div class="range"><label for="${key}">${label}</label><input id="${key}" type="range" min="${min}" max="${max}"><output></output></div>`);
  const r=$(key);r.oninput=()=>{project[key]=+r.value;updateSlider(r);r.nextSibling.textContent=r.value+suffix};r.onchange=()=>invalidate()
 }
 for(let key of ['motion','bug'])$(key).onchange=e=>{project[key]=e.target.checked;invalidate()};
 $('back').addEventListener('change',()=>setTimeout(thumbs,50));
 $('bgpick').addEventListener('change',()=>setTimeout(thumbs,700));
}
function showTiles(){
 const liveIds=new Set(['live','board','versus','faceoff','round','pitchCrest','logo','lower']);
 $('scenes').innerHTML=vers().map(([id,title],j)=>{
  const grp=id.startsWith('custom:')?'custom':liveIds.has(id)?'live':'card';
  return `<button class="tile" data-key="${id}" data-group="${grp}" title="${html(title)}" aria-label="${html(title)}"><canvas width="352" height="198"></canvas><span class="caption"><span class="num">${(j+1)%10}</span><span class="cap-txt">${html(title)}</span></span></button>`;
 }).join('');
 all('.tile').forEach((el,j)=>el.onclick=()=>change(j));uiText('total',vers().length)
}
async function activate(p){
 await warmImages(p);timerStart=0;project=p;which=p.scene;Object.assign(view,project.placement);
 for(let key of Object.keys(zero)){$(key).value=view[key];$(key).oninput()}
 for(let key of ['depth','angle','logoSize']){$(key).value=p[key];$(key).oninput()}
 for(let key of ['motion','bug'])$(key).checked=p[key];
 $('sport').value=p.sport;
 uiText('sportSummary',catalog[p.sport]?.label||p.sport);
 if(source==='demo'){
  back=isFight()?'cage':['futebol','rugby','fut7','nfl'].includes(p.sport)?'stadium':'studio';$('back').value=back;sourceUI();setMode(mode)
 }
 showTiles();colorize(p.color,false);showMarks();renderOperation();change(which);tabTo('match')
}
async function initSports(){
 studio=makeStudio();initButtons();let p=null;
 try{
  db=await opener();
  const seeded=localStorage.getItem('castar.defaultFutebol')==='1';
  if(!seeded){
   localStorage.setItem('castar.defaultFutebol','1');
   p=preset('futebol');
  }else{
   const key=await retrieve('recent');
   if(key&&Object.hasOwn(catalog,key))p=validProject(await retrieve(key));
  }
 }catch{}
 try{await activate(p||preset('futebol'))}catch{await activate(preset('futebol'));toast('Não foi possível reabrir a configuração anterior.')}
}
function renderOperation(){
 ensureCards(project);
 uiText('evName',project.event);uiText('subName',project.subtitle);showCards();showCast();showControls()
}
function showCards(){
 const bar=$('cardsBar');
 if(!bar)return;
 const p=project,d=def(),t=cardTermFor(d);
 ensureCards(p);
 const addWord=t.singular==='Luta'||t.singular==='Bateria'||t.singular==='Corrida'||t.singular==='Etapa'||t.singular==='Série'?'Nova '+t.singular.toLowerCase():'Novo '+t.singular.toLowerCase();
 bar.innerHTML=`<div class="cards-strip" role="tablist" aria-label="${html(t.plural)}">`+
  p.cards.map((c,i)=>`<button type="button" role="tab" aria-selected="${i===p.cardIdx}" class="cd-card-chip${i===p.cardIdx?' active':''}" data-card-idx="${i}" title="${html((i+1)+' · '+(c.label||t.singular))}${c.subtitle?' — '+html(c.subtitle):''}"><span class="cc-idx">${i+1}</span><span class="cc-label">${html(c.label||t.singular+' '+(i+1))}</span></button>`).join('')+
  `</div><div class="cards-actions">`+
  `<button type="button" class="cc-add" id="cardAddBtn" title="${html(addWord)}">+ <span class="cc-add-txt">${html(addWord)}</span></button>`+
  `<button type="button" class="cc-dup" id="cardDupBtn" title="Duplicar ${html(t.singular.toLowerCase())} atual" aria-label="Duplicar ${html(t.singular.toLowerCase())} atual">⧉</button>`+
  `</div>`;
 bar.querySelectorAll('.cd-card-chip').forEach(el=>{
  el.onclick=()=>cardOps.switchTo(+el.dataset.cardIdx);
 });
 if($('cardAddBtn'))$('cardAddBtn').onclick=()=>cardOps.add();
 if($('cardDupBtn'))$('cardDupBtn').onclick=()=>cardOps.duplicate(p.cardIdx);
 const act=bar.querySelector('.cd-card-chip.active');
 if(act)act.scrollIntoView({block:'nearest',inline:'nearest'});
}
const modalDlg=$('modal');
function askConfirm(message,{ok='Confirmar',cancel='Cancelar',danger=true}={}){
 return new Promise(resolve=>{
  const d=document.createElement('dialog');
  d.className='ar-cfm';
  d.style.cssText='max-width:420px;width:min(92vw,420px);padding:18px;border:1px solid #3c4868;border-radius:12px;background:#111625;color:#eef2ff;box-shadow:0 24px 64px rgba(0,0,0,.65);font:500 13.5px/1.45 system-ui,sans-serif';
  const p=document.createElement('p');
  p.style.cssText='margin:0 0 16px;white-space:pre-line';
  p.textContent=String(message||'');
  const bar=document.createElement('div');
  bar.style.cssText='display:flex;justify-content:flex-end;gap:8px';
  const bCancel=document.createElement('button');
  bCancel.type='button';bCancel.textContent=cancel;bCancel.className='quiet';
  bCancel.style.cssText='height:34px;padding:0 14px;border-radius:8px;border:1px solid #36415c;background:#1a2135;color:#dce3f5;cursor:pointer';
  const bOk=document.createElement('button');
  bOk.type='button';bOk.textContent=ok;
  bOk.style.cssText=`height:34px;padding:0 14px;border-radius:8px;border:0;background:${danger?'#dc2626':'#7c5cff'};color:#fff;font-weight:700;cursor:pointer`;
  let done=false;
  const finish=v=>{if(done)return;done=true;try{d.close()}catch{}d.remove();resolve(!!v)};
  bCancel.onclick=()=>finish(false);
  bOk.onclick=()=>finish(true);
  d.oncancel=e=>{e.preventDefault();finish(false)};
  d.onclick=e=>{if(e.target===d)finish(false)};
  bar.append(bCancel,bOk);d.append(p,bar);document.body.appendChild(d);
  try{d.showModal();bOk.focus()}catch{finish(false)}
 });
}
const cardOps={
 term(){return cardTermFor(def())},
 list(){
  ensureCards(project);
  syncCurrentCard();
  return project.cards.map((c,i)=>({
   index:i,
   label:c.label||cardTermFor(def()).singular+' '+(i+1),
   subtitle:c.subtitle||'',
   active:i===project.cardIdx,
   score0:c.sides?.[0]?.score??0,
   score1:c.sides?.[1]?.score??0
  }));
 },
 async switchTo(i){
  ensureCards(project);
  if(!Number.isInteger(i)||i<0||i>=project.cards.length)return false;
  if(i===project.cardIdx)return true;
  stopClock();
  syncCurrentCard();
  project.cardIdx=i;
  applyCard(project,project.cards[i]);
  await warmImages(project);
  renderOperation();
  invalidate(true);
  return true;
 },
 async add(){
  ensureCards(project);
  if(project.cards.length>=100){toast('Limite de 100 itens atingido.');return false}
  stopClock();
  syncCurrentCard();
  const base=preset(project.sport),t=cardTermFor(def()),n=project.cards.length+1;
  const fresh=snapshotCard(base);
  fresh.label=isRank()?t.singular+' '+n:(base.sides[0].short+' × '+base.sides[1].short+' '+n);
  fresh.subtitle=project.subtitle||'';
  fresh._customLabel=true;
  project.cards.push(fresh);
  project.cardIdx=project.cards.length-1;
  applyCard(project,fresh);
  await warmImages(project);
  renderOperation();
  invalidate(true);
  toast(t.singular+' '+n+' '+(t.singular==='Jogo'?'criado':'criada')+'.');
  return true;
 },
 async duplicate(i=project.cardIdx){
  ensureCards(project);
  if(project.cards.length>=100){toast('Limite de 100 itens atingido.');return false}
  if(!Number.isInteger(i)||i<0||i>=project.cards.length)i=project.cardIdx;
  stopClock();
  syncCurrentCard();
  const clone=v=>typeof structuredClone==='function'?structuredClone(v):JSON.parse(JSON.stringify(v));
  const copy=clone(project.cards[i]);
  copy.label=((copy.label||cardTermFor(def()).singular+' '+(i+1))+' (cópia)').slice(0,120);
  copy._customLabel=true;
  project.cards.splice(i+1,0,copy);
  project.cardIdx=i+1;
  applyCard(project,copy);
  await warmImages(project);
  renderOperation();
  invalidate(true);
  toast(cardTermFor(def()).singular+' duplicada.');
  return true;
 },
 rename(i=project.cardIdx){
  ensureCards(project);
  if(!Number.isInteger(i)||i<0||i>=project.cards.length)i=project.cardIdx;
  syncCurrentCard();
  const c=project.cards[i],t=cardTermFor(def()),fight=isFight(),rank=isRank();
  let h=`<div class="fields">${editField('cardLabel','Nome na barra',c.label||t.singular+' '+(i+1),'text',80)}${editField('cardSub',fight?'Categoria / peso':'Rodada / descrição',c.subtitle||'','text',80)}</div>`;
  for(const k of rank?[0]:[0,1]){
   const s=c.sides[k];
   h+=`<h3>${fight?k?'Canto azul':'Canto vermelho':k?'Visitante':'Mandante'}</h3><div class="teamEdit">${editField('ctn'+k,'Nome',s.name,'text',48)}${editField('cts'+k,'Sigla',s.short,'text',7)}${editField('ctc'+k,'Cor',s.color,'color')}</div>`;
  }
  formModal('Editar '+t.singular.toLowerCase()+' #'+(i+1),h,()=>{
   const lbl=val('cardLabel');
   if(!lbl)throw Error('Informe um nome para '+t.singular.toLowerCase()+'.');
   c.label=lbl;
   c._customLabel=true;
   c.subtitle=val('cardSub');
   for(const k of rank?[0]:[0,1]){
    c.sides[k].name=val('ctn'+k)||c.sides[k].name;
    c.sides[k].short=val('cts'+k)||c.sides[k].short;
    c.sides[k].color=val('ctc'+k)||c.sides[k].color;
   }
   if(i===project.cardIdx){
    applyCard(project,c);
    renderOperation();
    invalidate(true);
   }else{
    showCards();
    saveSoon();
   }
  });
 },
 move(i,dir){
  ensureCards(project);
  const target=i+dir;
  if(!Number.isInteger(i)||i<0||i>=project.cards.length||target<0||target>=project.cards.length)return false;
  syncCurrentCard();
  const [item]=project.cards.splice(i,1);
  project.cards.splice(target,0,item);
  if(project.cardIdx===i)project.cardIdx=target;
  else if(project.cardIdx===target)project.cardIdx=i;
  showCards();
  saveSoon();
  return true;
 },
 async remove(i=project.cardIdx){
  ensureCards(project);
  const t=cardTermFor(def());
  if(project.cards.length<=1){toast('É necessário manter ao menos 1 '+t.singular.toLowerCase()+'.');return false}
  if(!Number.isInteger(i)||i<0||i>=project.cards.length)return false;
  syncCurrentCard();
  const lbl=project.cards[i].label||(t.singular+' '+(i+1));
  if(!(await askConfirm('Remover '+t.singular.toLowerCase()+' "'+lbl+'"?',{ok:'Remover',danger:true})))return false;
  stopClock();
  project.cards.splice(i,1);
  if(project.cardIdx>=project.cards.length)project.cardIdx=project.cards.length-1;
  else if(i<project.cardIdx)project.cardIdx--;
  applyCard(project,project.cards[project.cardIdx]);
  await warmImages(project);
  renderOperation();
  invalidate(true);
  return true;
 }
};
window.__castArCardOps=cardOps;
function showCast(){
 const p=project,fight=isFight(),rank=isRank();
 let h='<div class="cast-top"><h2>'+(fight?'Lutadores':rank?'Competidores':'Elencos')+'</h2><button class="quiet" id="manage">'+icon('pen')+'Atletas</button></div>';
 h+='<div class="starter-grid'+(rank?' single':'')+'">';
 for(let k of rank?[0]:[0,1]){
  const s=team(k),a=athlete(k);
  h+=`<div class="starter"><button id="focus${k}" title="Clique na foto para definir destaque" aria-label="Destacar ${html(a.name)}" aria-pressed="${p.side===k}" class="avatar ${p.side===k?'chosen':''}" style="--corner:${s.color}"><canvas width="88" height="100"></canvas></button><label><span style="color:${s.color}">${html(fight?k?'AZUL':'VERMELHO':rank?'ATLETA':s.short||s.name.toUpperCase())}</span><select aria-label="Selecionar atleta ${k+1}" id="active${k}">${choice(s.list.map((a,j)=>[j,(fight?'':a.n+' ')+a.name]),s.active)}</select></label></div>`
 }
 h+='</div>';
 if(fight){
  const aligned=team(0).active===team(1).active,pairs=team(0).list.slice(0,team(1).list.length);
  h+='<label class="line">Luta do card<select id="pair">'+choice([['','Personalizada'],...pairs.map((a,j)=>[j,(j+1)+' · '+a.name+' × '+team(1).list[j].name])],aligned?team(0).active:'')+'</select></label>'
 }
 if(isSoccer(p.sport)){
  const list=team(p.side).list,subs=list.map((a,j)=>[j,a.n+' '+a.name]).filter(([j])=>j!==team(p.side).active);
  if(!subs.some(([j])=>j===p.subIn))p.subIn=subs[0]?.[0]??0;
  if(!subs.length&&p.incident===4)p.incident=0;
  h+=`<div class="pitch-box">
   <div class="pitch-seg" role="group" aria-label="Exibir escudo de">
    <button type="button" data-pmode="both" class="${(p.pitchMode||'both')==='both'?'active':''}">Ambos</button>
    <button type="button" data-pmode="home" class="${p.pitchMode==='home'?'active':''}">${html(team(0).short)}</button>
    <button type="button" data-pmode="away" class="${p.pitchMode==='away'?'active':''}">${html(team(1).short)}</button>
   </div>
   <label class="pitch-chk" title="Mostrar gols no gramado"><input type="checkbox" id="pitchGoals" ${p.pitchGoals!==false?'checked':''}>Gols</label>
   <button type="button" id="showPitchCrest" class="primary" title="Exibir escudo no gramado">Gramado</button>
  </div>`;
  h+=`<div class="soccer-row">`;
  if(p.sport==='futebol')h+=`<select id="scheme" aria-label="Formação" title="Formação">${choice(formations.map(v=>[v,v]),p.formation)}</select>`;
  h+=`<select id="incident" aria-label="Lance">${choice(incidents.map((v,i)=>[i,v]).filter(([i])=>i!==4||subs.length),p.incident)}</select>`;
  h+=`<button id="takeLower" title="Exibir ${html(incidents[p.incident])}">▶ ${html(incidents[p.incident])}</button></div>`;
  if(p.incident===4)h+='<label class="line">Entra<select id="subIn">'+choice(subs,p.subIn)+'</select></label>';
 }
 $('cast').innerHTML=h;
 if($('pair'))$('pair').onchange=e=>{if(e.target.value===''){showCast();return}team(0).active=team(1).active=Number(e.target.value);showCast();invalidate()};
 if($('scheme'))$('scheme').onchange=e=>{p.formation=e.target.value;invalidate()};
 if($('pitchGoals'))$('pitchGoals').onchange=e=>{p.pitchGoals=e.target.checked;invalidate()};
 all('[data-pmode]').forEach(b=>b.onclick=()=>{p.pitchMode=b.dataset.pmode;showCast();invalidate()});
 if($('showPitchCrest'))$('showPitchCrest').onclick=()=>{if(!powered)$('air').click();const idx=vers().findIndex(e=>e[0]==='pitchCrest');if(idx>=0)change(idx)};
 if($('incident'))$('incident').onchange=e=>{p.incident=+e.target.value;showCast();invalidate()};
 if($('subIn'))$('subIn').onchange=e=>{p.subIn=+e.target.value;invalidate()};
 if($('takeLower'))$('takeLower').onclick=()=>{if(!powered)$('air').click();change(vers().findIndex(e=>e[0]==='lower'))};

 $('manage').onclick=()=>rosterEditor(p.side);
 for(let k of rank?[0]:[0,1]){
  drawPhoto($('focus'+k).firstChild.getContext('2d'),athlete(k),0,0,88,100);
  $('active'+k).onchange=e=>{team(k).active=+e.target.value;p.side=k;showCast();invalidate()};
  $('focus'+k).onclick=()=>{p.side=k;showCast();invalidate()}
 }
}
function stopClock(){if(timerStart)tickClock();timerStart=0;saveSoon()}
function updateClockUI(){
 uiText('matchTime',clockText(project.clock));if($('runTime')){$('runTime').innerHTML=icon(timerStart?'pause':'play');$('runTime').classList.toggle('is-running',!!timerStart);$('runTime').setAttribute('aria-label',timerStart?'Pausar cronômetro':'Iniciar cronômetro')}
}
function tickClock(){
 if(!timerStart)return;
 const p=project,sec=Math.floor((performance.now()-timerStart)/1000);
 const current=clamp(timerBase+(p.countDown?-sec:sec),0,359999);
 if(current===p.clock)return;
 p.clock=current;if(!current||current===359999)timerStart=0;
 updateClockUI();if(['board','live','round'].includes(artKind))rebuild();if(!timerStart||current%10===0)saveSoon()
}
function stepper(key,value,label,small=false){
 return `<div class="stepper ${small?'mini':''}"><button aria-label="Diminuir ${html(label)}" data-delta="-1" data-field="${key}">−</button><b>${html(value)}</b><button aria-label="Aumentar ${html(label)}" data-delta="1" data-field="${key}">+</button></div>`
}
function showControls(){
 const p=project,d=def(),f=isFight(),rank=isRank(),net=['sets','tennis'].includes(d.type);
 let h=`<div class="cast-top"><h2>${f?'Controle da luta':rank?'Controle da prova':'Placar e tempo'}</h2><button id="clockEdit" aria-label="Editar tempo e placar" title="Editar tempo e placar" class="icon">${icon('sliders')}</button></div>
 <div class="timer"><button id="runTime" title="Iniciar ou pausar cronômetro"></button><button id="matchTime" title="Editar tempo" aria-label="Editar tempo"></button><button id="rewind" class="icon" aria-label="Repor tempo" title="Repor tempo">${icon('reset')}</button><div class="spacer"></div><div class="periodCtl"><span>${html(d.period)} · ${p.periods}</span>${stepper('period',p.period,d.period,true)}</div></div>`;
 if(!rank){
  h+='<div class="scoreRow">'+[0,1].map(k=>`<div class="pointBox"><div class="teamLabel"><i style="background:${team(k).color}"></i>${html(f?(k?'Azul':'Vermelho'):team(k).short)}</div>${stepper('score'+k,points(k),'pontos '+team(k).short)}
  ${d.steps.length>1?'<div class="fast">'+d.steps.slice(1).map(v=>`<button data-delta="${v}" data-field="score${k}">+${v}</button>`).join('')+'</div>':''}
  ${net?'<span>Sets</span>'+stepper('sets'+k,team(k).sets,'sets '+team(k).short,true):''}
  ${d.type==='tennis'?'<span>Games</span>'+stepper('games'+k,team(k).games,'games '+team(k).short,true):''}</div>`).join('')+'</div>'
 }
 if(net||d.type==='baseball'){
  h+=`<label class="line">${net?'Saque':'Entrada'}<select id="serve">${choice([0,1].map(k=>[k,net?teamName(k,true):k?'Baixa':'Alta']),p.serve)}</select></label>`
 }
 if(d.type==='tennis')h+=`<label class="line">Tie-break<input type="checkbox" id="tie" ${p.tie?'checked':''}></label>`;
 if(d.type==='baseball'){
  h+=`<div class="bases">${p.bases.map((b,i)=>`<label>Base ${i+1}<input type="checkbox" class="base" ${b?'checked':''}></label>`).join('')}</div>`
 }
 for(let key of d.type==='baseball'?['balls','strikes','outs']:d.type==='gridiron'?['down','yards']:[])h+=`<div class="line">${({down:'Descida',yards:'Jardas'})[key]||cap(key)}${stepper(key,p[key],key,true)}</div>`;
 h+='<div class="endCtrl"><button id="winButton">Resultado</button><button id="resetScore" class="quiet danger-subtle">Zerar placar</button></div>';
 $('controls').innerHTML=h;updateClockUI();
 $('runTime').onclick=()=>{if(timerStart)stopClock();else{if(p.clock===0&&p.countDown){p.clock=p.roundTime||d.seconds||60;rebuild()}timerStart=performance.now();timerBase=p.clock}updateClockUI()};
 $('rewind').onclick=()=>{stopClock();p.clock=p.countDown?p.roundTime:0;updateClockUI();invalidate()};
 $('matchTime').onclick=$('clockEdit').onclick=()=>timeEditor();
 $('winButton').onclick=()=>timeEditor(true);
 $('resetScore').onclick=async()=>{if(!(await askConfirm('Zerar os pontos e os parciais desta modalidade?',{ok:'Zerar',danger:true})))return;for(let s of p.sides)s.score=s.sets=s.games=0;p.balls=p.strikes=p.outs=0;p.bases.fill(false);p.down=1;p.yards=10;p.serve=0;showControls();invalidate()};
 if($('serve'))$('serve').onchange=e=>{p.serve=+e.target.value;invalidate()};
 if($('tie'))$('tie').onchange=e=>{p.tie=e.target.checked;for(let s of p.sides)s.score=0;showControls();invalidate()};
 all('.base').forEach((b,j)=>b.onchange=()=>{p.bases[j]=b.checked;invalidate()});
 all('[data-delta]').forEach(el=>el.onclick=()=>{
  const field=el.dataset.field,delta=+el.dataset.delta,match=field.match(/^(score|games|sets)([01])$/);
  if(match){
   let key=match[1],k=+match[2],s=team(k),other=team(1-k);
   if(key==='score'&&d.type==='tennis'&&!p.tie){
    if(delta<0)s.score=Math.max(0,s.score-1);
    else if(s.score<3)s.score++;
    else if(other.score===4)other.score=3;
    else if(s.score===3&&other.score===3)s.score=4;
    else{s.games=Math.min(9999,s.games+1);s.score=other.score=0;p.serve=1-p.serve}
   }else s[key]=clamp(s[key]+delta,0,9999)
  }else{
   p[field]=clamp(p[field]+delta,['period','down'].includes(field)?1:0,({period:p.periods,down:4,balls:4,strikes:3,outs:3})[field]||9999)
  }
  showControls();invalidate()
 })
}
function formModal(title,contents,apply,cta='Aplicar'){
 dialog(title,`<form id="entryForm">${contents}<div class="formbottom"><button type="button" id="discard">Cancelar</button><button class="primary" type="submit">${cta}</button></div><p role="alert" id="formError"></p></form>`);
 $('discard').onclick=()=>$('modal').close();
 $('entryForm').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('[type=submit]');button.disabled=true;try{await apply();$('modal').close()}catch(error){uiText('formError',error.message)}finally{button.disabled=false}}
}
function timeEditor(result=false){
 const p=project,d=def();let rank=isRank();
 let h=`<div class="fields">${editField('editClock','Tempo (min:seg)',clockText(p.clock))}<label class="entry">Contagem<select id="direction">${choice([[0,'Crescente'],[1,'Regressiva']],+p.countDown)}</select></label>
 ${editField('roundTime','Tempo de reposição (min:seg)',clockText(p.roundTime))}${editField('period',d.period,p.period,'number')}${editField('periods','Total de períodos',p.periods,'number')}`;
 if(!rank){
  h+=[0,1].map(k=>editField('score'+k,'Pontos · '+teamName(k,true)+(d.type==='tennis'&&!p.tie?' (0 a 4)':''),team(k).score,'number')).join('');
  if(isFight()||d.n===1)h+=`<label class="entry">Vencedor<select id="winner">${choice([0,1].map(k=>[k,teamName(k)]),p.winner)}</select></label>`;
  h+=editField('result','Texto do resultado',p.result)
 }else h+='<p>O primeiro da lista vence. Reordene os competidores em Atletas.</p>';
 h+='</div>';let opened=p.clock;
 formModal(result?'Resultado da disputa':'Tempo e pontuação',h,()=>{
  const clock=$('editClock').value.trim();if(!/^\d{1,4}:[0-5]\d$/.test(clock)||parseInt(clock)>5999)throw Error('Use minutos e segundos, por exemplo 05:00.');
  const reset=val('roundTime');if(!/^\d{1,4}:[0-5]\d$/.test(reset)||parseInt(reset)>5999)throw Error('Verifique o tempo de reposição.');
  if(+val('period')<1||+val('period')>+val('periods'))throw Error('Verifique o período e o total.');
  if(!rank&&d.type==='tennis'&&!p.tie&&[0,1].some(k=>+val('score'+k)>4))throw Error('Use 0 a 4 para 0, 15, 30, 40 e vantagem.');
  if(result||clock!==clockText(opened)||p.countDown!==Boolean(+val('direction'))){stopClock();if(clock!==clockText(opened))p.clock=parseInt(clock)*60+(+clock.split(':')[1])}
  p.roundTime=parseInt(reset)*60+(+reset.split(':')[1]);p.countDown=Boolean(+val('direction'));p.period=+val('period');p.periods=+val('periods');
  if(!rank){p.result=val('result');if($('winner'))p.winner=+val('winner');for(let k of [0,1])team(k).score=+val('score'+k)}
  showControls();invalidate();if(result)change(vers().findIndex(e=>e[0]==='result'))
 },result?'Aplicar e exibir':'Aplicar')
}
function val(id){return $(id).value.trim()}
function editEvent(){
 const p=project;
 let h=`<div class="fields">${editField('eName','Nome do evento',p.event)}${editField('eSub',isFight()?'Categoria e peso':'Rodada ou fase',p.subtitle)}${editField('eSponsor','Patrocinador',p.sponsor)}</div>`;
 for(let k of isRank()?[0]:[0,1]){
  h+=`<h3>${isFight()?k?'Canto azul':'Canto vermelho':k?'Visitante':'Mandante'}</h3><div class="teamEdit">${editField('tn'+k,'Nome',team(k).name)}${editField('ts'+k,'Sigla',team(k).short,'text',7)}${editField('tc'+k,'Cor',team(k).color,'color')}</div>`
 }
 formModal('Identidade do evento',h,()=>{
  if(!val('eName'))throw Error('Dê um nome ao evento.');
  p.event=val('eName');p.subtitle=val('eSub');p.sponsor=val('eSponsor');
  for(let k of isRank()?[0]:[0,1]){team(k).name=val('tn'+k)||team(k).name;team(k).short=val('ts'+k)||team(k).short;team(k).color=val('tc'+k)}
  renderOperation();invalidate(true)
 })
}

async function readAsset(file,logo=false){
 if(!file||file.size>16e6||!/^image\/(jpeg|webp|png)$/i.test(file.type))throw Error('Escolha PNG, WebP ou JPG de até 16 MB.');
 const url=URL.createObjectURL(file),img=new Image();img.src=url;
 try{await img.decode();const f=Math.min(1,(logo?900:720)/Math.max(img.width,img.height));
 const a=makeCanvas(Math.max(2,Math.round(f*img.width)),Math.max(2,Math.round(f*img.height)));
 a.getContext('2d').drawImage(img,0,0,a.width,a.height);
 const data=logo?a.toDataURL():a.toDataURL('image/webp',.91);await cached(data).decode();return data
 }catch{throw Error('Não foi possível ler a imagem.')}finally{URL.revokeObjectURL(url)}
}
function showMarks(){
 let p=project,names=['Evento',isFight()?'Canto vermelho':'Mandante',isFight()?'Canto azul':'Visitante','Patrocínio'];
 $('brandsList').innerHTML=names.map((n,i)=>`<div class="markRow"><button class="markSelect ${p.logo===i?'chosen':''}" data-i="${i}"><canvas width="60" height="60"></canvas><span>${n}</span></button><label class="btn" title="Enviar logo">Enviar<input type="file" class="logoInput" aria-label="Logo ${n}" accept="image/png,image/webp,image/jpeg" hidden></label><button class="icon removeMark" aria-label="Remover logo ${n}" ${p.marks[i]?'':'disabled'}>${icon('close')}</button></div>`).join('');
 all('.markSelect').forEach((el,i)=>{
  fit(el.firstChild.getContext('2d'),emblems[i].art,0,0,60,60);
  el.onclick=()=>{p.logo=i;showMarks();invalidate()}
 });
 all('.logoInput').forEach((el,i)=>el.onchange=async()=>{
  if(!el.files[0])return;try{
   let data=await readAsset(el.files[0],true);if(project!==p)return;
   p.marks[i]=data;p.logo=i;invalidate(true);toast('Logo carregada. Use Exibir logo em 3D para colocar no ar.')
  }catch(e){errorText(e)}
 });
 all('.removeMark').forEach((el,i)=>el.onclick=()=>{p.marks[i]='';invalidate(true)})
}
function csvTemplate(s){
 const fields=['numero','nome','posicao','pais','idade','altura','peso','alcance','cartel','dado1','dado2','dado3'];
 const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
 const data=s.list.map(a=>[a.n,a.name,a.role,a.country,a.age,a.height,a.weight,a.reach,a.record,...a.stats]);
 const content=[fields,...data].map(r=>r.map(cell).join(';')).join('\r\n');
 download(new Blob(['\ufeff',content],{type:'text/csv;charset=utf-8'}),'Atletas-'+project.sport+'-'+slug(s.short)+'.csv')
}
function rosterEditor(whichSide){
 const draft=structuredClone(project.sides),d=def(),fight=isFight(),rank=isRank();
 let side=rank?0:whichSide,index=draft[side].active,drag=null,locked=false;
 const roster=()=>draft[side].list;
 const athleteNow=()=>roster()[index];
 const note=m=>uiText('importNote',m);
 const lock=b=>{locked=b;$('rosterMain').inert=b;$('applyRoster').disabled=b};
 dialog('Atletas · '+d.label,`<div id="rosterMain">
 <div class="tabs" id="rosterSides">${(rank?[0]:[0,1]).map(k=>`<button data-k="${k}">${html(fight?k?'Canto azul':'Canto vermelho':draft[k].name)}</button>`).join('')}</div>
 <div class="assets"><button id="addPerson">+ Atleta</button><button id="csvSample">Modelo CSV</button>
 <label class="btn">Importar CSV<input hidden id="csvIn" type="file" accept=".csv,.tsv,text/csv"></label>
 <label class="btn">Fotos em lote<input hidden id="photoBatch" type="file" accept="image/png,image/webp,image/jpeg" multiple></label>
 <button id="clearAllRosters" type="button" title="Remove todos os atletas e fotos de exemplo desta modalidade">Limpar elencos padrão</button></div>
 <p class="small" id="importNote">O CSV substitui esta lista ao aplicar. Use fotos como 10.png ou Davi Costa.jpg. Arraste para ordenar.</p>
 <div class="rosterLayout"><div id="people"></div><div id="person"></div></div></div>
 <div class="formbottom"><button id="rosterCancel">Cancelar</button><button class="primary" id="applyRoster">Aplicar elenco</button></div>`);
 $('modal').classList.add('rosterDialog');$('modal').addEventListener('close',()=>$('modal').classList.remove('rosterDialog'),{once:true});
 if($('clearAllRosters'))$('clearAllRosters').onclick=()=>{
  if(clearAllRosters()) {$('modal').close();}
 };
 function switchRow(j){index=j;showList();detail()}
 function move(a,b){
  if(a===b||b<0||b>=roster().length)return;
  const list=roster(),active=list[draft[side].active];
  list.splice(b,0,list.splice(a,1)[0]);draft[side].active=list.indexOf(active);switchRow(b)
 }
 function showList(){
  setActive('#rosterSides button',el=>+el.dataset.k===side);
  $('people').innerHTML=roster().map((a,j)=>`<button draggable="true" class="member ${j===index?'selected':''}"><span class="drag">⠿</span><span class="nmbr">${html(fight||rank?j+1:a.n)}</span><span>${html(a.name||'Sem nome')}</span></button>`).join('');
  all('.member').forEach((b,j)=>{
   b.onclick=()=>switchRow(j);b.ondragstart=e=>{drag=j;e.dataTransfer.setData('text/plain',String(j))};b.ondragover=e=>e.preventDefault();b.ondrop=e=>{e.preventDefault();if(drag!==null)move(drag,j);drag=null};b.ondragend=()=>drag=null
  });
  let b=all('.member')[index];if(b)b.scrollIntoView({block:'nearest'})
 }
 function detail(){
  const a=athleteNow();
  $('person').innerHTML=`<div class="identity"><label class="photoEdit"><canvas width="152" height="180"></canvas><span>Trocar foto</span><input hidden type="file" accept="image/png,image/webp,image/jpeg" id="onePhoto"></label>
  <div class="nameplate">${editField('personName','Nome no ar',a.name,'text',36)}<div class="split">${editField('n','Nº',a.n,'text',5)}${editField('country','País',a.country,'text',14)}</div></div></div>
  <div class="fields personFields">${editField('role',fight?'Academia':rank?'Equipe':'Posição',a.role)}
  ${fight?[['record','Cartel (V-D-E)'],['age','Idade'],['height','Altura (cm)'],['weight','Peso (kg)'],['reach','Alcance (cm)']].map(([key,label])=>editField(key,label,a[key],'text',14)).join(''):!rank&&d.n<=2?[['age','Idade'],['height','Altura (cm)'],['weight','Peso (kg)']].map(([key,label])=>editField(key,label,a[key],'text',14)).join(''):''}
  ${d.stats.map((label,j)=>editField('stat'+j,label,a.stats[j],'text',18)).join('')}</div>
  <div class="reorder"><button id="up" aria-label="Subir" ${index?'':'disabled'}>↑</button><button id="down" aria-label="Descer" ${index<roster().length-1?'':'disabled'}>↓</button><button id="discardPic">Sem foto</button><button id="deletePerson" ${roster().length>1?'':'disabled'}>Remover</button></div>`;
  drawPhoto($('onePhoto').parentElement.firstChild.getContext('2d'),a,0,0,152,180);
  $('onePhoto').onchange=async e=>{
   if(!e.target.files[0])return;lock(true);
   try{a.image=await readAsset(e.target.files[0]);a.pic=-1;if($('person'))detail()}catch(err){note(err.message)}finally{if($('person'))lock(false)}
  };
  all('#person input:not([type=file])').forEach(inp=>inp.oninput=()=>{
   let key=inp.id==='personName'?'name':inp.id;
   if(key.startsWith('stat'))a.stats[+key.at(-1)]=inp.value;else a[key]=inp.value;
   if(['name','n'].includes(key))showList()
  });
  $('up').onclick=()=>move(index,index-1);$('down').onclick=()=>move(index,index+1);
  $('discardPic').onclick=()=>{a.image='';a.pic=-1;detail()};
  $('deletePerson').onclick=()=>{
   let current=roster()[draft[side].active];roster().splice(index,1);draft[side].active=Math.max(0,roster().indexOf(current));switchRow(Math.min(index,roster().length-1))
  }
 }
 all('#rosterSides button').forEach(b=>b.onclick=()=>{side=+b.dataset.k;switchRow(draft[side].active)});
 $('addPerson').onclick=()=>{
  if(roster().length>=60)return note('Limite de 60 atletas por lista.');
  const a=newPlayer(d,side,roster().length);Object.assign(a,{role:fight?'':a.role,name:'Novo atleta',image:'',pic:-1,country:'',record:'0-0-0',age:'',weight:'',reach:'',height:'',stats:['—','—','—']});
  roster().push(a);switchRow(roster().length-1);$('personName').select()
 };
 $('csvSample').onclick=()=>csvTemplate(draft[side]);
 $('csvIn').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;e.target.value='';lock(true);
  try{if(f.size>2e6)throw Error('CSV muito grande. Use até 60 linhas por lista.');
   const next=importRoster(await f.text(),d,side);draft[side].list=next;draft[side].active=0;switchRow(0);
   note(next.length+' atletas lidos. Confira a ordem e adicione as fotos antes de aplicar.')
  }catch(err){note(err.message)}finally{if($('people'))lock(false)}
 };
 $('photoBatch').onchange=async e=>{
  const files=[...e.target.files];e.target.value='';if(!files.length)return;
  if(files.length>60)return note('Selecione até 60 fotos por vez.');
  lock(true);let matched=0,bad=[],seen=new Set();
  try{
   for(const f of files){
    if(!$('people'))return;
    const name=f.name.replace(/\.[^.]+$/,''),n=/^\d+$/.test(name);
    let targets=roster().filter(a=>n?(/^\d+$/.test(a.n)&&Number(a.n)===Number(name)):slug(a.name)===slug(name));
    if(targets.length!==1||seen.has(targets[0])){bad.push(f.name);continue}
    try{const a=targets[0];a.image=await readAsset(f);a.pic=-1;matched++;seen.add(a)}catch{bad.push(f.name)}
    note('Processando '+(matched+bad.length)+' de '+files.length+' fotos…')
   }
   if($('people')){detail();note(matched+' de '+files.length+' fotos associadas.'+(bad.length?' Confira nomes e duplicatas em '+bad.slice(0,5).join(', '):''))}
  }finally{if($('people'))lock(false)}
 };
 $('rosterCancel').onclick=()=>$('modal').close();
 $('applyRoster').onclick=async()=>{
  if(locked)return;
  if(draft.some(s=>s.list.some(a=>!a.name.trim())))return note('Todo atleta precisa de um nome.');
  for(let s of draft)for(let a of s.list)a.name=a.name.trim();
  draft[side].active=index;project.sides=draft;project.side=side;if(fight){let other=draft[1-side];if(index<other.list.length)other.active=index}renderOperation();invalidate();$('modal').close()
 };
 switchRow(index)
}
async function clearAllRosters({confirmDialog=true}={}){
 if(confirmDialog&&!(await askConfirm('Limpar todos os elencos padrão e fotos de exemplo desta modalidade?',{ok:'Limpar',danger:true})))return false;
 const d=def();
 for(const s of project.sides){
  const empty=newPlayer(d,0,0);
  empty.n='01';empty.name='';empty.role='';empty.pic=-1;empty.image='';empty.stats=['','',''];
  s.list=[empty];s.active=0;s.score=0;s.sets=0;s.games=0;
 }
 syncCurrentCard();renderOperation();invalidate(true);
 toast('Elencos padrão limpos. Pronto para cadastrar seus times.');
 return true;
}
window.__castArClearRosters=clearAllRosters;
window.__castArFillMatch=function(patch={}){
 if(!patch||typeof patch!=='object')return false;
 if(typeof patch.event==='string')project.event=patch.event.slice(0,120);
 if(typeof patch.subtitle==='string')project.subtitle=patch.subtitle.slice(0,120);
 if(typeof patch.sponsor==='string')project.sponsor=patch.sponsor.slice(0,120);
 if(typeof patch.result==='string')project.result=patch.result.slice(0,120);
 if(Number.isInteger(patch.clock)&&patch.clock>=0)project.clock=patch.clock;
 if(Number.isInteger(patch.period)&&patch.period>=1)project.period=patch.period;
 if(Number.isInteger(patch.periods)&&patch.periods>=1)project.periods=patch.periods;
 if(typeof patch.pitchGoals==='boolean')project.pitchGoals=patch.pitchGoals;
 if(['both','home','away'].includes(patch.pitchMode))project.pitchMode=patch.pitchMode;
 if(Array.isArray(patch.sides)&&patch.sides.length===2){
  for(const k of [0,1]){
   const src=patch.sides[k],dst=project.sides[k];if(!src||!dst)continue;
   if(typeof src.name==='string')dst.name=src.name.slice(0,120);
   if(typeof src.short==='string')dst.short=src.short.slice(0,20);
   if(typeof src.color==='string'&&/^#[a-f0-9]{6}$/i.test(src.color))dst.color=src.color;
   if(Number.isInteger(src.score)&&src.score>=0)dst.score=src.score;
   if(Array.isArray(src.list)&&src.list.length){
    dst.list=src.list.slice(0,60).map((pl,i)=>({
     ...newPlayer(def(),k,i),...pl,pic:Number.isInteger(pl.pic)?pl.pic:-1,image:typeof pl.image==='string'?pl.image:'',
     stats:Array.isArray(pl.stats)&&pl.stats.length===3?pl.stats.map(String):['','','']
    }));
    dst.active=0;
   }
  }
 }
 syncCurrentCard();renderOperation();invalidate(true);
 return true;
};
function projectManager(){
 const setInfo=(msg,isErr=false)=>{const el=$('projectInfo');if(!el)return;el.textContent=msg;el.classList.toggle('is-error',isErr)};
 dialog('Projeto · '+def().label,`<p>O estúdio salva cada modalidade neste navegador. Exporte um arquivo para guardar ${(cardTermFor(def()).plural==='Jogos'?'todos os':'todas as')} ${html(cardTermFor(def()).plural.toLowerCase())}, fotos, logos, placar e ajustes por template.</p>
 <div class="projectButtons">
  <button class="primary" id="saveNow">Salvar agora</button>
  <button id="backup">Exportar modalidade atual (JSON)</button>
  <button id="backupAll">Exportar backup completo</button>
  <label class="btn">Importar projeto ou backup<input id="import" hidden type="file" accept=".json,application/json"></label>
  <label class="btn">Importar template JSON (IA)<input id="importTpl" hidden type="file" accept=".json,application/json"></label>
  <a class="btn" href="./TEMPLATE-SCHEMA.json" download="CastAR-TEMPLATE-SCHEMA.json">Schema JSON (IA)</a>
  <button id="clearRostersProj" type="button">Limpar elencos padrão</button>
  <button id="resetSport">Restaurar exemplo</button>
  <button id="toggleDemoBtn" class="quiet">${source==='demo'?'Voltar para sinal ao vivo':'Modo demonstração (teste)'}</button>
 </div>
 <p class="small">O arquivo não inclui vídeos de entrada, fundos importados, câmera nem chave do DSK. A contagem volta pausada. Guarde o JSON com o mesmo cuidado das fotos originais.</p>
 <p id="projectInfo"></p>`);
 $('saveNow').onclick=()=>{
  persist();
  setInfo('Projeto salvo localmente às '+saveTimeText()+'.');
 };
 $('backup').onclick=()=>{
  persist();
  const fname='CastAR-'+project.sport+'-'+(slug(project.event)||'evento')+'.json';
  download(new Blob([JSON.stringify(project)],{type:'application/json'}),fname);
  setInfo('Modalidade exportada: '+fname+' ('+project.cards.length+' '+(project.cards.length===1?cardTermFor(def()).singular:cardTermFor(def()).plural).toLowerCase()+').');
 };
 $('backupAll').onclick=async()=>{
  try{
   persist();
   const allSports=await listAllStored();
   const validSports={};
   let count=0;
   for(const [k,v] of Object.entries(allSports)){
    if(!Object.hasOwn(catalog,k)||!v)continue;
    validSports[k]=v;count++;
   }
   const now=new Date(),day=now.toISOString().slice(0,10);
   const bundle={schema:'castar-bundle-1',exportedAt:now.toISOString(),sports:validSports};
   const fname='CastAR-Backup-'+day+'.json';
   download(new Blob([JSON.stringify(bundle)],{type:'application/json'}),fname);
   setInfo('Backup completo exportado: '+fname+' ('+count+' modalidade'+(count===1?'':'s')+').');
  }catch(err){setInfo(err.message,true)}
 };
 $('import').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;e.target.value='';
  try{
   if(f.size>150e6)throw Error('O arquivo deve ter menos de 150 MB.');
   const raw=JSON.parse(await f.text());
   if(raw&&raw.schema==='castar-bundle-1'&&raw.sports&&typeof raw.sports==='object'){
    const entries=[];
    for(const [k,v] of Object.entries(raw.sports)){
     if(!Object.hasOwn(catalog,k))continue;
     entries.push([k,validProject(v)]);
    }
    if(!entries.length)throw Error('Backup vazio ou sem modalidades compatíveis.');
    const summary=entries.map(([k,v])=>catalog[k].label+' ('+v.cards.length+')').join(', ');
    if(!(await askConfirm('Importar backup com '+entries.length+' modalidade(s)?\n'+summary+'\nOs dados atuais dessas modalidades serão substituídos.',{ok:'Importar',danger:true})))return;
    stopClock();
    for(const [k,v] of entries)await putStored(k,v);
    const currentMatch=entries.find(([k])=>k===project.sport)||entries[0];
    await activate(currentMatch[1]);
    persist();
    setInfo('Backup importado: '+entries.length+' modalidade(s).');
    toast('Backup importado ('+entries.length+' modalidades).');
    $('modal').close();
    return;
   }
   const incoming=validProject(raw);
   const term=cardTermFor(catalog[incoming.sport]);
   const n=incoming.cards.length;
   const desc=catalog[incoming.sport].label+' — '+incoming.event+' ('+n+' '+(n===1?term.singular:term.plural).toLowerCase()+')';
   if(!(await askConfirm('Substituir a configuração atual por:\n'+desc+'?',{ok:'Substituir',danger:true})))return;
   stopClock();persist();await activate(incoming);persist();$('modal').close();
   toast('Projeto importado: '+catalog[incoming.sport].label);
  }catch(err){setInfo(err.message,true)}
 };
 $('clearRostersProj').onclick=async()=>{if(await clearAllRosters())$('modal').close()};
 $('importTpl').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;e.target.value='';
  try{
   const raw=JSON.parse(await f.text());
   const list=raw?.schema==='castar-templates-1'&&Array.isArray(raw.templates)?raw.templates:raw?.id&&raw?.layers?[raw]:null;
   if(!list?.length)throw Error('JSON de template inválido. Use TEMPLATE-SCHEMA.json.');
   for(const tpl of list)window.__castArStudio?.upsertCustomTemplate?.(tpl);
   setInfo(list.length+' template(s) JSON importado(s).');
   toast(list.length+' template(s) JSON adicionado(s)!');
  }catch(err){setInfo(err.message,true)}
 };
 $('resetSport').onclick=async()=>{if(await askConfirm('Restaurar somente '+def().label+'? Os dados atuais desta modalidade serão substituídos.',{ok:'Restaurar',danger:true})){await activate(preset(project.sport));persist();$('modal').close()}}
 if($('toggleDemoBtn'))$('toggleDemoBtn').onclick=()=>{
  if(source==='demo'){
   const sel=$('cd-dock-src');
   if(sel&&sel.options.length){sel.dispatchEvent(new Event('change'));$('modal').close();return}
  }
  gen++;swap('demo');toast('Modo demonstração ativado (fora do sinal ao vivo).');$('modal').close()
 };
}


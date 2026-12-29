'use strict';
const $=id=>document.getElementById(id),all=s=>Array.from(document.querySelectorAll(s));
const paths={
 download:'M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4.2 2.7q-1.2.6-1.2 2 M12 17h.01',
 monitor:'M3 4h18q1 0 1 1v11q0 1-1 1H3q-1 0-1-1V5q0-1 1-1 M12 17v4 M8 21h8',
 radio:'M9.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M7.4 7.4a6.5 6.5 0 0 0 0 9.2 M16.6 7.4a6.5 6.5 0 0 1 0 9.2 M4.5 4.5a10.6 10.6 0 0 0 0 15 M19.5 4.5a10.6 10.6 0 0 1 0 15',
 full:'M3 9V4h5 M16 4h5v5 M21 15v5h-5 M8 20H3v-5',pause:'M8 5v14 M16 5v14',play:'M6 4v16l14-8Z',
 repeat:'M3 12a9 9 0 1 1 2 6 M3 4v8h8 M11 9v6l4-3Z',eye:'M2 12Q12-3 22 12Q12 27 2 12Z M9 12a3 3 0 1 1 6 0 3 3 0 1 1-6 0',layers:'M2 7l10-5 10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
 pen:'M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Z M14 6l4 4',video:'M4 5h11q1 0 1 1v12q0 1-1 1H4q-2 0-2-2V7q0-2 2-2Z M16 10l6-4v12l-6-4',mountain:'M3 19 9 7l4 8 3-5 6 9H3Z M16 4h.1',
 cam:'M4 6h3l2-3h6l2 3h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2Z M8 13a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
 folder:'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2Z M2 10h20',
 track:'M3 9V4h5 M16 4h5v5 M21 15v5h-5 M8 20H3v-5 M8 12a4 4 0 1 1 8 0 4 4 0 1 1-8 0',
 sliders:'M3 6h4 M11 6h10 M3 12h11 M18 12h3 M3 18h6 M13 18h8 M7 6a2 2 0 1 1 4 0 2 2 0 1 1-4 0 M14 12a2 2 0 1 1 4 0 2 2 0 1 1-4 0 M9 18a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
 reset:'M3 10a9 9 0 1 1 2 8 M3 4v6h6',drop:'M12 2Q9 7 6 11a7 7 0 1 0 12 0Q15 7 12 2Z M8 15q0 2 2 3',
 close:'M6 6l12 12 M6 18 18 6'
};
function icon(name){return '<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="'+(name==='pause'?3:1.8)+'" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="'+paths[name]+'"/></svg>'}
all('[data-i]').forEach(el=>el.innerHTML=icon(el.dataset.i));
let toastTimer;
function toast(msg){$('toast').hidden=false;$('toast').textContent=msg;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4300)}
const out=$('out'),paint=out.getContext('2d',{alpha:false}),layer=makeCanvas(),lc=layer.getContext('2d'),bg=makeCanvas(),bc=bg.getContext('2d',{alpha:false}),raw=makeCanvas(),rc=raw.getContext('2d',{willReadFrequently:true});
const tb=makeCanvas(320,180).getContext('2d',{willReadFrequently:true});
const zero={size:100,x:0,y:0,yaw:0,tilt:0},view={...zero,anchor:'auto',ax:640,ay:360,renderMode:'2d',fxEntry:'slam',fxAura:'shine'};
let powered=true,which=0,mode='fixed',source='demo',back='stadium',running=true,t=0,loop=null,dsksend=null,media=null,mediaURL='',pt=new PointTracker(),pending=false,offset=[0,0],init=0,opacity=1,trackDelay=0,pointFade=1;
let gen=0,lastVideo=-1;
const colorList=['#7c5cff','#00d1ff','#17be80','#f8a51b','#ef3946','#ff6fae','#f9fbff'];
const setActive=(selector,fn)=>all(selector).forEach(b=>{let on=fn(b);b.classList.toggle('active',on);b.setAttribute('aria-pressed',on)});
// Ajustes independentes por template (project.templateSettings[key])
function curTemplateKey(){try{return vers()?.[which]?.[0]||''}catch{return ''}}
function ensureTemplateSettings(){
 if(typeof project!=='object'||!project)return null;
 if(!project.templateSettings||typeof project.templateSettings!=='object'||Array.isArray(project.templateSettings))project.templateSettings={};
 return project.templateSettings
}
function hasCustomTemplateSettings(key){
 const k=key??curTemplateKey();if(!k)return false;
 const s=project?.templateSettings?.[k];
 return !!(s&&typeof s==='object'&&Object.keys(s).length>0)
}
function getTemplateSettings(key){
 const k=key??curTemplateKey();
 const base={
  size:project?.placement?.size??zero.size,
  x:project?.placement?.x??zero.x,
  y:project?.placement?.y??zero.y,
  yaw:project?.placement?.yaw??zero.yaw,
  tilt:project?.placement?.tilt??zero.tilt,
  anchor:'auto',
  ax:640,
  ay:360,
  renderMode:typeof defaultDimFor==='function'?defaultDimFor(k):'2d',
  fxEntry:'slam',
  fxAura:'shine',
  color:project?.color||'#7c5cff',
  mode:mode||'fixed'
 };
 const custom=(k&&project?.templateSettings?.[k])||{};
 return {
  size:Number.isFinite(+custom.size)?+custom.size:base.size,
  x:Number.isFinite(+custom.x)?+custom.x:base.x,
  y:Number.isFinite(+custom.y)?+custom.y:base.y,
  yaw:Number.isFinite(+custom.yaw)?+custom.yaw:base.yaw,
  tilt:Number.isFinite(+custom.tilt)?+custom.tilt:base.tilt,
  anchor:typeof custom.anchor==='string'&&custom.anchor?custom.anchor:base.anchor,
  ax:Number.isFinite(+custom.ax)?+custom.ax:base.ax,
  ay:Number.isFinite(+custom.ay)?+custom.ay:base.ay,
  renderMode:(custom.renderMode==='2d'||custom.renderMode==='3d')?custom.renderMode:base.renderMode,
  fxEntry:typeof custom.fxEntry==='string'&&custom.fxEntry?custom.fxEntry:base.fxEntry,
  fxAura:typeof custom.fxAura==='string'&&custom.fxAura?custom.fxAura:base.fxAura,
  color:typeof custom.color==='string'&&/^#[a-f0-9]{6}$/i.test(custom.color)?custom.color:base.color,
  mode:['fixed','plane','point','auto'].includes(custom.mode)?custom.mode:base.mode
 }
}
function markTemplateTiles(){
 all('.tile').forEach(el=>el.classList.toggle('has-custom',hasCustomTemplateSettings(el.dataset.key)))
}
function saveCurrentTemplateSetting(patch,key){
 const store=ensureTemplateSettings();const k=key??curTemplateKey();if(!store||!k)return;
 const next={...getTemplateSettings(k),...(patch||{})};
 store[k]={
  size:next.size,x:next.x,y:next.y,yaw:next.yaw,tilt:next.tilt??0,
  anchor:next.anchor||'auto',ax:next.ax??640,ay:next.ay??360,
  renderMode:(next.renderMode==='2d'||next.renderMode==='3d')?next.renderMode:(typeof defaultDimFor==='function'?defaultDimFor(k):'2d'),
  fxEntry:next.fxEntry||'slam',fxAura:next.fxAura||'shine',
  color:next.color,mode:next.mode
 };
 if(k===curTemplateKey()){
  view.anchor=store[k].anchor;view.ax=store[k].ax;view.ay=store[k].ay;
  view.renderMode=store[k].renderMode;view.fxEntry=store[k].fxEntry;view.fxAura=store[k].fxAura;
  if(typeof syncTurfVisibility==='function')syncTurfVisibility();
 }
 markTemplateTiles();saveSoon()
}
function applyTemplateSettingsToUI(key){
 const s=getTemplateSettings(key);
 for(const id of Object.keys(zero)){
  const r=$(id);if(!r)continue;
  r.value=s[id];r.oninput()
 }
 view.anchor=s.anchor;view.ax=s.ax;view.ay=s.ay;
 view.renderMode=s.renderMode;view.fxEntry=s.fxEntry;view.fxAura=s.fxAura;
 window.SportsFX?.applyTemplateSettings?.(s,key);
 colorize(s.color,false);
 if(project?.templateSettings?.[key]?.mode&&s.mode!==mode)setMode(s.mode,false)
}
function copyTemplateSettings(fromKey,toKey){
 const store=ensureTemplateSettings();if(!store||!fromKey||!toKey)return false;
 const s=getTemplateSettings(fromKey);
 store[toKey]={size:s.size,x:s.x,y:s.y,yaw:s.yaw,tilt:s.tilt??0,anchor:s.anchor,ax:s.ax,ay:s.ay,renderMode:s.renderMode,fxEntry:s.fxEntry,fxAura:s.fxAura,color:s.color,mode:s.mode};
 if(toKey===curTemplateKey())applyTemplateSettingsToUI(toKey);
 markTemplateTiles();saveSoon();return true
}
function applyTemplateSettingsAll(fromKey){
 const store=ensureTemplateSettings();if(!store)return 0;
 const k=fromKey??curTemplateKey();if(!k)return 0;
 const s=getTemplateSettings(k);let n=0;
 for(const [key] of vers()){
  store[key]={size:s.size,x:s.x,y:s.y,yaw:s.yaw,tilt:s.tilt??0,anchor:s.anchor,ax:s.ax,ay:s.ay,renderMode:s.renderMode,fxEntry:s.fxEntry,fxAura:s.fxAura,color:s.color,mode:s.mode};n++
 }
 applyTemplateSettingsToUI(curTemplateKey());
 markTemplateTiles();saveSoon();return n
}
function resetTemplateSettings(key){
 const store=ensureTemplateSettings();const k=key??curTemplateKey();if(!k)return false;
 const had=!!(store&&store[k]);
 if(store)delete store[k];
 if(k===curTemplateKey()){
  applyTemplateSettingsToUI(k);
  offset=[0,0];
  if(mode==='point')setMode('point',false)
 }
 markTemplateTiles();window.__cdRenderSmartPanel?.();saveSoon();return had
}
function getCardInfo(){
 try{
  const ops=window.__castArCardOps;
  const info=ops?.list?.();
  if(!info)return {cardLabel:'',cardIndex:-1,cardCount:0,list:[]};
  if(Array.isArray(info)){
   const idx=typeof ops?.getActive==='function'?ops.getActive():0;
   const item=info[idx];
   const label=typeof item==='string'?item:(item?.label||item?.name||'');
   return {cardLabel:label,cardIndex:idx,cardCount:info.length,list:info}
  }
  const list=Array.isArray(info.list)?info.list:Array.isArray(info.cards)?info.cards:[];
  const cardIndex=Number.isInteger(info.active)?info.active:Number.isInteger(info.index)?info.index:Number.isInteger(info.cardIndex)?info.cardIndex:-1;
  const activeItem=list[cardIndex];
  const cardLabel=info.label||info.cardLabel||(typeof activeItem==='string'?activeItem:activeItem?.label||activeItem?.name||'');
  const cardCount=Number.isInteger(info.count)?info.count:Number.isInteger(info.cardCount)?info.cardCount:list.length;
  return {cardLabel,cardIndex,cardCount,list}
 }catch{return {cardLabel:'',cardIndex:-1,cardCount:0,list:[]}}
}
function updateSlider(el){el.style.setProperty('--p',100*(el.value-el.min)/(el.max-el.min)+'%')}
for(const [id,label,min,max,suffix] of [['size','Escala',35,160,'%'],['x','Posição X',-600,600,''],['y','Posição Y',-340,340,''],['yaw','Rotação',-180,180,'°'],['tilt','Inclinação',-55,55,'°']]){
 const row=document.createElement('div');row.className='range';
 row.innerHTML='<label for="'+id+'">'+label+'</label><input id="'+id+'" type="range" min="'+min+'" max="'+max+'"><output for="'+id+'"></output>';$('ranges').append(row);
 const r=$(id);r.value=view[id];r.oninput=()=>{view[id]=+r.value;r.nextSibling.textContent=r.value+suffix;updateSlider(r);if((id==='yaw'||id==='tilt')&&window.SportsFX)window.SportsFX.state[id]=+r.value};r.oninput();r.onchange=()=>{saveCurrentTemplateSetting({[id]:+r.value})}
}
$('tol').oninput=()=>updateSlider($('tol'));$('tol').oninput();
$('reset').onclick=()=>{resetTemplateSettings(curTemplateKey())};
for(let color of colorList){let b=document.createElement('button');b.className='swatch';b.style.background=color;b.dataset.color=color;b.setAttribute('aria-label','Cor '+color);b.onclick=()=>colorize(color);$('swatches').append(b)}
$('swatches').insertAdjacentHTML('beforeend','<label title="Cor personalizada" id="custom">+<input aria-label="Cor personalizada" type="color" id="color" value="#7c5cff"></label>');
$('color').onchange=e=>colorize(e.target.value);
function colorize(s,save=true){
 accent=s;if(save&&!curTemplateKey())project.color=s;$('color').value=s;setActive('.swatch',b=>b.dataset.color===s);$('custom').classList.toggle('active',!colorList.includes(s));$('custom').style.background=colorList.includes(s)?'':s;
 repaint(true);if(save)saveCurrentTemplateSetting({color:s})
}
function change(i){
 if(!vers()[i])return;
 project.scene=which=i;init=performance.now();
 applyTemplateSettingsToUI(vers()[i][0]);
 rebuild();$('sceneLabel').textContent=vers()[i][1];all('.tile').forEach((a,n)=>{a.classList.toggle('selected',n===i);a.setAttribute('aria-pressed',n===i)});markTemplateTiles();if(typeof syncTurfVisibility==='function')syncTurfVisibility();window.__cdRenderSmartPanel?.();saveSoon()
}
$('air').onclick=()=>{powered=!powered;$('air').querySelector('span').textContent=powered?'Ocultar grafismo':'Exibir grafismo';$('air').classList.toggle('primary',!powered);$('scenes')?.classList.toggle('scenes-offair',!powered);if(powered)change(which)};
$('replay').onclick=()=>{if(!powered)$('air').click();else change(which)};
function playPause(){
 running=!running;$('pause').innerHTML=icon(running?'pause':'play');$('pause').title=running?'Pausar animação':'Retomar animação';$('pause').setAttribute('aria-label',$('pause').title);
 if(source==='file'&&media instanceof HTMLVideoElement){if(running)media.play().catch(()=>toast('Não foi possível retomar o vídeo.'));else media.pause()}
}
$('pause').onclick=playPause;
window.onkeydown=e=>{
 if(window.CastArVirtualSet?.isActive?.())return;
 if($('modal').open||$('cd-tpl-dlg')?.open||$('cd-wheel-dlg')?.open||$('flueDesigner')?.open)return;
 if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||e.target.isContentEditable||e.ctrlKey||e.altKey||e.metaKey)return;
 if(e.code==='Space'&&e.target.tagName==='BUTTON'&&e.target.matches(':focus-visible'))return;
 if(e.code==='Space'){e.preventDefault();$('air').click()}if(/^[0-9]$/.test(e.key))change((+e.key||10)-1)
};
function cover(ctx,src,w,h,zoom=1,x=0,y=0){
 let W=src.videoWidth||src.width,H=src.videoHeight||src.height;if(!W||!H)return;
 let f=Math.max(w/W,h/H)*zoom;ctx.drawImage(src,(w-W*f)/2+x,(h-H*f)/2+y,W*f,H*f)
}
function background(){return back==='cage'?cage:back==='stadium'?arena:back==='studio'?studio:customBG||arena}
function status(s,warning=false){if($('status').textContent!==s)$('status').textContent=s;$('status').classList.toggle('warn',warning)}
function setMode(next,save=false){
 mode=next;setActive('#modes button',el=>el.dataset.mode===next);
 pt=new PointTracker();pending=false;offset=[0,0];trackDelay=0;pointFade=1;
 $('stage').classList.toggle('pick',next==='point');$('marker').hidden=true;
 $('hint').hidden=next!=='point';$('hint').textContent='Clique em um detalhe do fundo com bom contraste';
 clearPlane();selection('');if(save&&curTemplateKey())saveCurrentTemplateSetting({mode:next});
 if(next==='point')promptTrack('Clique em um detalhe do fundo com bom contraste');
 if(next==='plane'){$('trackhelp').textContent='Marque linhas fixas e evite jogadores. Para projetar a arte, clique nos quatro cantos em sentido horário, a partir do alto à esquerda. Fixar quadro reinicia o vínculo.';return}
 status(next==='auto'?'Simulado':next==='point'?'Marque um ponto':'Fixo');
 $('trackhelp').textContent=next==='auto'?'A câmera virtual se move em torno do grafismo.':next==='point'?'Acompanha o deslocamento em X e Y. Clique de novo para trocar a referência.':'O grafismo fica na posição definida pelos controles.'
}
all('#modes button').forEach(b=>b.onclick=()=>setMode(b.dataset.mode,true));
out.onclick=e=>{
 if(mode!=='point'||document.fullscreenElement)return;
 const r=out.getBoundingClientRect();pending=[(e.clientX-r.left)*320/r.width,(e.clientY-r.top)*180/r.height]
};
function tracking(now,base){
 if(mode==='plane'){
  try{planeTick(now,base)}catch(e){
   console.error(e);tracker=null;relock=false;planeData=null;pointFade=0;paintGuides();status('Sem referência',true);
   $('planeReadout').textContent='Use Fixar quadro para tentar de novo.';$('confidence').style.width='0%';
   promptTrack('Falha na leitura. Fixe o quadro novamente.')
  }
  return
 }
 if(mode!=='point'||(!pending&&now-trackDelay<28))return;trackDelay=now;
 tb.drawImage(base,0,0,320,180);let gray=pt.gray(tb.getImageData(0,0,320,180).data);
 if(pending){
  let ok=pt.lock(gray,...pending);pending=false;$('hint').hidden=ok;$('marker').hidden=!ok;offset=[0,0];pointFade=1;
  if(!ok){$('hint').textContent='Pouco contraste. Tente uma quina ou uma linha.';status('Sem contraste',true);return}
 }
 if(!pt.model)return;
 let m=pt.match(gray);$('marker').classList.toggle('lost',!m);
 if(m){
  $('marker').style.left=pt.x/3.2+'%';$('marker').style.top=pt.y/1.8+'%';$('marker').hidden=false;
  offset=[m.dx*4,m.dy*4];status('Rastreando');pointFade=Math.min(1,pointFade+.24);$('hint').hidden=true
 }else{
  status('Perdido',true);if(pt.lost>3)pointFade=Math.max(0,pointFade-.21);
  $('hint').hidden=false;$('hint').textContent='Referência perdida. Marque outro ponto.'
 }
}
function release(o,url){if(o instanceof HTMLVideoElement){o.pause();o.srcObject?.getTracks().forEach(tr=>tr.stop());o.srcObject=null;o.removeAttribute('src');o.load()}if(url)URL.revokeObjectURL(url)}
function sourceUI(){
 setActive('#src button',b=>b.dataset.src===source);
 $('cameras').hidden=source!=='cam';$('chroma').hidden=source==='demo';$('bgline').hidden=source!=='demo'&&!$('key').checked;$('tolrow').hidden=!$('key').checked;
 $('bgname').textContent=source==='demo'?'Cenário':'Fundo';
 if(source==='demo')$('sourceLabel').textContent=$('back').selectedOptions[0].textContent;
 window.__castArOnSourceUI?.(source)
}
function swap(src,obj=null,url='',title=''){
 release(media,mediaURL);media=obj;mediaURL=url;source=src;lastVideo=-1;
 if(obj instanceof HTMLVideoElement&&obj.requestVideoFrameCallback){
  const receive=now=>{
   if(obj!==media)return;
   obj.requestVideoFrameCallback(receive);
   lastVideo=now;
   if(now-last>4)frame(now,true)
  };obj.requestVideoFrameCallback(receive)
 }$('sourceLabel').textContent=title;
 $('key').checked=false;sourceUI();setMode('fixed');if(!running)playPause()
}
async function camera(id){
 const n=++gen;let v=document.createElement('video');v.muted=true;v.playsInline=true;
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('A câmera exige HTTPS ou localhost.');
  let stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30},...(id?{deviceId:{exact:id}}:{})},audio:false});
  v.srcObject=stream;await v.play();if(n!==gen){release(v);return}
  const track=stream.getVideoTracks()[0];swap('cam',v,'',track.label||'Câmera');
  track.onended=()=>{if(media===v){swap('demo');toast('Câmera desconectada. Demo restaurada.')}};
  const list=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);$('camlist').replaceChildren();
  for(let d of list.filter(d=>d.kind==='videoinput'))$('camlist').add(new Option(d.label||'Câmera',d.deviceId,false,d.deviceId===track.getSettings().deviceId))
 }catch(e){release(v);toast(e.name==='NotAllowedError'?'Permita a câmera no navegador ou use Arquivo.':e.name==='NotFoundError'?'Nenhuma câmera encontrada. Tente Arquivo.':'Falha ao abrir a câmera. Confira as permissões e se ela está em uso.')}
}
$('camlist').onchange=e=>camera(e.target.value);
all('#src button').forEach(b=>b.onclick=()=>{if(b.dataset.src==='demo'){gen++;swap('demo')}else if(b.dataset.src==='cam')camera();else $('pick').click()});
$('pick').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;e.target.value='';const n=++gen;
 const url=URL.createObjectURL(f),isImage=f.type.startsWith('image/'),obj=isImage?new Image():document.createElement('video');
 try{
  if(isImage){obj.src=url;await obj.decode()}else{obj.muted=true;obj.loop=true;obj.playsInline=true;obj.src=url;await obj.play()}
  if(n!==gen){release(obj,url);return}swap('file',obj,url,f.name)
 }catch{release(obj,url);toast('Formato incompatível. Tente WebM, MP4, PNG ou JPEG.')}
};
$('back').onchange=e=>{
 if(e.target.value==='upload'){$('back').value=back;$('bgpick').click();return}
 back=e.target.value;sourceUI();if(source==='demo')setMode(mode)
};
$('bgpick').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;e.target.value='';let im=new Image();im.src=URL.createObjectURL(f);
 try{await im.decode();customBG=im;if(!$('back').querySelector('[value=custom]'))$('back').add(new Option('Minha imagem','custom'),2);$('back').value=back='custom';sourceUI();if(source==='demo')setMode(mode)}
 catch{toast('Não consegui abrir essa imagem.')}finally{URL.revokeObjectURL(im.src)}
};
$('key').onchange=sourceUI;
let lastChromaAt=0,lastChromaTol=-1,lastChromaVt=-1,lastChromaSrc=null;
function chroma(srcEl=null){
 const threshold=+$('tol').value;
 const now=performance.now();
 const vt=(srcEl instanceof HTMLVideoElement)?srcEl.currentTime:-1;
 if(srcEl&&srcEl===lastChromaSrc&&threshold===lastChromaTol&&((vt>=0&&Math.abs(vt-lastChromaVt)<0.004)||(vt<0&&now-lastChromaAt<32)))return;
 lastChromaSrc=srcEl;lastChromaTol=threshold;lastChromaVt=vt;lastChromaAt=now;
 const fr=rc.getImageData(0,0,1280,720),d=fr.data;
 for(let i=0;i<d.length;i+=4){
  let peak=Math.max(d[i],d[i+2]),diff=d[i+1]-peak;
  let a=clamp((diff-threshold+14)/31,0,1);d[i+3]=255*(1-a);d[i+1]-=Math.max(0,diff)*a
 }
 rc.putImageData(fr,0,0);cover(bc,background(),1280,720);bc.drawImage(raw,0,0)
}
let last=0,report=0,count=0,mirror=null,mirrorStream=null;
// Static overlays reuse the same transparent surface until content, tracking or pose changes.
let wasGrass=false,prevPlane=null,prevPose='',prevDemo=null,prevX=null,prevY=null,scaledDemo=null;
function drawBackground(pan,dy){
 if(source!=='demo'){prevDemo=null;return true}
 const src=background();
 const x=Math.round(pan),y=Math.round(dy);
 if(mode!=='plane'&&prevDemo===src&&prevX===x&&prevY===y)return false;
 if(prevDemo!==src){
  scaledDemo=makeCanvas(1370,770);
  cover(scaledDemo.getContext('2d',{alpha:false}),src,1370,770);
  prevDemo=src
 }
 if(mode==='plane'){moveDemo();prevX=prevY=null;return true}
 bc.drawImage(scaledDemo,x-45,y-25);prevX=x;prevY=y;return true
}
let trace=[],budget='Coletando tempos…',sportsRafId=0;
function scheduleSportsRaf(){
 if(sportsRafId||window.__cdModePending||window.CastArVirtualSet?.isActive?.())return;
 sportsRafId=requestAnimationFrame(frame);
}
function frame(now,fromVideo=false){
 if(!fromVideo)sportsRafId=0;
 if(window.__cdModePending||window.CastArVirtualSet?.isActive?.()){last=now;return}
 const beginDraw=performance.now();
 if(!fromVideo){
  scheduleSportsRaf();
  if(lastVideo>0&&now-lastVideo<55)return
 }
 let dt=clamp((now-last)/1000,0,.5);last=now;
 if(running)t+=dt;count++;
 if(now-report>=1000){$('fps').textContent=Math.round(count*1000/(now-report))+' FPS';count=0;report=now}
 const clock=[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(n=>String(n).padStart(2,'0')).join(':');
 if(clock!==$('clock').textContent)$('clock').textContent=clock;
 const pan=source==='demo'&&mode!=='fixed'?sin(t*.53)*38:0,dy=source==='demo'&&mode!=='fixed'?sin(t*.85)*7:0;
 const bgDirty=drawBackground(pan,dy);
 if(source==='demo'){tracking(now,bg)}
 else if(source==='castdeck'){
  const ext=window.__castDeckGetInput?.();
  if(ext){
   if($('key').checked){cover(rc,ext,1280,720);tracking(now,raw);chroma(ext)}
   else{cover(bc,ext,1280,720);tracking(now,bg)}
  }
 }
 else if(media&&(!(media instanceof HTMLVideoElement)||media.readyState>=2)){
  if($('key').checked){cover(rc,media,1280,720);tracking(now,raw);chroma(media)}
  else{cover(bc,media,1280,720);tracking(now,bg)}
 }
 opacity=clamp(opacity+(powered?1:-1)*dt*6,0,1);
 tickClock();
 if(typeof stepPoseSmooth==='function')stepPoseSmooth(now);
 window.SportsFX?.step?.(now);
 const is2d=view.renderMode==='2d';
 if(is2d&&mode!=='fixed')status('2D fixo');
 else if(!is2d&&$('status').textContent==='2D fixo')status(mode==='auto'?'Simulado':mode==='point'?(pt.model?'Rastreando':'Marque um ponto'):(planeData?'Rastreando':'Pronto'));
 const attached=!is2d&&attachPlane(),matrix=attached?warpMatrix():null;
 const entry=(now-init)/1000,fade=opacity*(is2d?1:((mode==='plane'&&!attached?1:pointFade)*(mode==='point'&&!pt.model?0.46:1))),turn=!is2d&&mode==='auto'?sin(t*.53)*.068:0;
 const vx=view.x+(is2d?0:(mode==='auto'?pan:offset[0])),vy=view.y+(is2d?0:(mode==='auto'?dy:offset[1]));
 const fxAnim=!!window.SportsFX?.isAnimating?.(now,entry);
 const fxYaw=is2d?0:(window.SportsFX?window.SportsFX.state.yaw:view.yaw);
 const fxTilt=is2d?0:(window.SportsFX?window.SportsFX.state.tilt:view.tilt);
 const animated=fxAnim||artKind==='gallery'||artKind==='leaders'||project.motion&&(project.bug||['logo','versus','lower','board','result'].includes(artKind)||artKind==='faceoff'&&project.marks[0]);
 const fxSig=window.SportsFX?[Math.round(fxYaw*4),Math.round(fxTilt*4),view.renderMode,view.anchor,view.ax,view.ay,window.SportsFX.state.entry,window.SportsFX.state.aura].join(','):'';
 const pose=[matrix,vx,vy,fxYaw,fxTilt,view.size,fade,turn,project.angle,project.depth,project.logoSize,Math.min(entry,1.2),fxSig,animated&&fade>0?t:0].join('/');
 const changed=prevPlane!==artCache||pose!==prevPose||grassMode()||wasGrass!==grassMode();wasGrass=grassMode();
 if(changed){
  render3D(attached?baseInk:lc,which,t,{...view,x:vx,y:vy,yaw:fxYaw,tilt:fxTilt},entry,fade,turn);
  if(attached){drawWarp(lc,matrix);applyGrass(lc)}
  prevPlane=artCache;prevPose=pose
 }
 const wheelLive=!!window.CastArSponsorWheel?.isLive?.();
 const tplLive=!!window.CastArTemplates?.isLive?.();
 if(!window.CastArVirtualSet?.isActive?.()&&(changed||bgDirty||mirror||wheelLive||tplLive)){
  paint.drawImage(bg,0,0);paint.drawImage(layer,0,0);
  if(tplLive)window.CastArTemplates.draw(paint,now);
  if(wheelLive)window.CastArSponsorWheel.draw(paint,now);
  if(editMode&&typeof resolveAnchor==='function'){
   const [ax,ay]=resolveAnchor(artKind,artCache,view.anchor,view.ax,view.ay);
   const cx=ax+vx,cy=ay+vy;
   paint.save();
   paint.strokeStyle='#00d1ff';paint.lineWidth=2;
   paint.beginPath();paint.arc(cx,cy,9,0,PI*2);paint.moveTo(cx-16,cy);paint.lineTo(cx+16,cy);paint.moveTo(cx,cy-16);paint.lineTo(cx,cy+16);paint.stroke();
   paint.restore();
  }
 }
 loop?.tick();dsksend?.tick();
 trace.push(performance.now()-beginDraw);
 if(trace.length>120)trace.shift();
 if(count===0){
  const a=[...trace].sort((a,b)=>a-b);
  budget='Desenho · '+$('fps').textContent+' · JS p50 '+a[Math.floor(a.length*.5)].toFixed(1)+' ms · p95 '+a[Math.ceil(a.length*.95)-1].toFixed(1)+' ms';
  if($('budget'))$('budget').textContent=budget
 }
 if(mirror?.closed){mirrorStream?.getTracks().forEach(t=>t.stop());mirror=null}
}
$('fullscreen').onclick=()=>{if(out.requestFullscreen)out.requestFullscreen().catch(()=>toast('Tela cheia indisponível. Use a saída limpa.'));else $('clean').click()};
$('clean').onclick=()=>{
 if(mirror&&!mirror.closed){mirror.focus();return}
 const w=window.open('','_blank','popup,width=1024,height=576');
 if(!w){toast('Permita pop-ups para abrir a saída limpa.');return}
 mirror=w;w.document.title='Flue AR • Programa';w.document.body.style.cssText='background:black;margin:0;overflow:hidden';
 let v=w.document.createElement('video');v.muted=true;v.autoplay=true;v.playsInline=true;v.style.cssText='display:block;width:100vw;height:100vh;object-fit:contain';
 w.document.body.append(v);mirrorStream=out.captureStream(60);v.srcObject=mirrorStream;v.ondblclick=()=>v.requestFullscreen?.()
};
function dialog(title,markup){
 $('dialogtitle').textContent=title;$('body').innerHTML=markup;$('modal').showModal()
}
$('close').onclick=()=>$('modal').close();
$('modal').onclose=()=>{loop?.close();loop=null;$('body').replaceChildren()};
$('guide').onclick=()=>dialog('Guia rápido',`
<p><b>1. Escolha a imagem.</b> Use a arena de demonstração, uma câmera USB ou um arquivo local. Vídeos rodam em loop e sem áudio. A imagem é recortada ao centro em 16:9. Para trocar o fundo de uma câmera, use uma tela verde e ligue o chroma key.</p>
<p><b>2. Teste o tracking.</b> Em Vídeo e 3D, use Área para acompanhar referências visuais da cena. A demo movimenta a imagem. Marque uma região rica em detalhes fixos. Use 4 cantos para projetar o grafismo em um piso ou placa. Os pontos e a leitura de confiança só aparecem no monitor. Fixo mantém a posição na tela. Ponto acompanha um detalhe em X e Y. Órbita simula o movimento da câmera.</p>
<p><b>3. Opere a cena.</b> Use as teclas 1 a 9 e 0 e Espaço para exibir ou ocultar. Em Atletas, adicione pessoas e fotos ou importe um CSV por equipe. Arraste pela alça para reordenar. Em Marcas, carregue a arte com transparência. Em Projeto, exporte um backup com os dados e as fotos da modalidade. Pausar congela a animação e o arquivo, mantendo a câmera ao vivo.</p>
<p><b>4. Escolha a saída.</b> Saída limpa abre o vídeo composto em outra janela para captura. Clique duas vezes nela para tela cheia. WebRTC Alpha testa só o grafismo em dois pares locais nesta página. Para conectar o DSK em outro processo use a versão com servidor local.</p>
<p>FPS indica a cadência do laço de prévia. As camadas estáticas são reutilizadas até mudarem. O tempo JS inclui o processamento e a submissão dos comandos, sem medir a conclusão na GPU. O tempo de retorno exclui câmera, captura do DSK e playout. Mantenha o painel visível durante a operação.</p><div class="metrics" id="budget">${budget}</div>`);
$('rtc').onclick=async()=>{
 dialog('WebRTC Alpha · retorno local',`<div class="tabs" id="rtabs"><button data-view="alpha" class="active">Transparência</button><button data-view="over">Sobre vídeo</button><button data-view="wire">Cor + máscara</button></div>
 <canvas id="return" width="960" height="540"></canvas><div id="metrics" class="metrics">Conectando o emissor ao receptor…</div>
 <p id="explain">Só o grafismo passa pelo WebRTC. O quadriculado mostra a transparência na recepção. Fechar interrompe o teste.</p>
 <p class="small">Retorno mede da montagem do quadro até a leitura no receptor desta página. A câmera, o DSK e a exibição final ficam fora da medida.</p>`);
 const label=$('metrics'),probe=ageProbe();let diagnostic="";let tx,rx,prev=0,times=[],count=0,begin=performance.now(),fps=0,lastRx=0,timer,info='';
 let bench=null,selected='alpha',why='',opened=performance.now();
 const session={tick:()=>bench?bench.tick():tx?.tick(),close(){clearInterval(timer);tx?.close();rx?.close();bench?.close()}};loop=session;
 function fallback(reason){
  if(bench||loop!==session||lastRx)return;
  clearInterval(timer);tx?.close();rx?.close();tx=null;rx=null;
  why=reason;
  $('dialogtitle').textContent='Alpha · teste sem rede';
  bench=localBench(layer,$('return'),(description)=>{label.textContent=why+' • '+description});
  bench.mode(selected,bg);
  $('explain').textContent='O WebRTC não retornou vídeo. O teste local permite conferir a cor e a máscara sem transmissão. Feche e reabra para tentar novamente.'
 }
 all('#rtabs button').forEach(b=>b.onclick=()=>{
  setActive('#rtabs button',x=>x===b);selected=b.dataset.view;(bench||rx)?.mode(selected,bg);
  $('explain').textContent={alpha:'O quadriculado revela a transparência. A câmera fica fora do sinal.',over:'O receptor recompõe o grafismo sobre o fundo atual. O vídeo de fundo permanece local e pode estar adiantado.',wire:'Esquerda, cor sobre preto. Direita, opacidade em cinza. A faixa inferior contém o relógio de teste e é removida no receptor.'}[selected]
 });
 try{
  tx=sender(layer);rx=receiver($('return'),(v,kind)=>{
   let now=performance.now();lastRx=now;count++;
   if(now-begin>=1000){fps=Math.round(count*1000/(now-begin));begin=now;count=0}
   if(now-prev<140)return;prev=now;const ms=probe(v);
   if(ms!==null){times.push(ms);if(times.length>90)times.shift()}
   const sorted=[...times].sort((a,b)=>a-b);
   label.textContent=v.videoWidth+'×'+v.videoHeight+' · '+kind+' · '+(fps||'…')+' fps · '+(times.length?'retorno p50 '+sorted[Math.floor((sorted.length-1)*.5)]+' ms / p95 '+sorted[Math.ceil(.95*sorted.length)-1]+' ms':'lendo relógio…')+info
  });
  timer=setInterval(async()=>{
   if(!lastRx&&performance.now()-opened>10500){fallback('Sem retorno · '+diagnostic);return}
   if(lastRx&&performance.now()-lastRx>900)label.textContent='Recepção interrompida. Feche e reabra o teste.';
   try{const stats=await rx.pc.getStats();let incoming=0,decoded=0;stats.forEach(r=>{if(r.type==='inbound-rtp'){incoming=r.packetsReceived;decoded=r.framesDecoded}
if(r.type==='inbound-rtp'&&r.kind==='video'){const type=stats.get(r.codecId)?.mimeType?.split('/')[1];if(type)info=' · '+type}});
    const nc=pc=>(pc.localDescription?.sdp?.match(/a=candidate:/g)||[]).length;
    if(!lastRx)label.textContent='Conectando · '+diagnostic;diagnostic='ICE '+tx.pc.iceConnectionState+'/'+rx.pc.iceConnectionState+' · rotas '+nc(tx.pc)+'/'+nc(rx.pc)+' · pacotes '+incoming+' · quadros '+decoded;
   }catch{}
  },1200);
  const offer=await tx.offer();if(loop!==session||bench)return;
  const answer=await rx.accept(offer);if(loop!==session||bench)return;await tx.answer(answer);
  if(!offer.sdp.includes('a=candidate:')&&!answer.sdp.includes('a=candidate:'))fallback('WebRTC sem rotas ICE')
 }catch(e){if(loop===session)fallback('WebRTC indisponível · '+e.name)}
};
let sid=location.hash.slice(1),localActive=false,dskPoll=0;
if(location.hostname==='127.0.0.1'&&/^[0-9a-f]{48}$/.test(sid))$('localBox').hidden=false;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function signal(op,body){
 const r=await fetch('/signal/'+op,{headers:{Authorization:'Bearer '+sid,'Content-Type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,cache:'no-store'});
 if(!r.ok)throw Error('Sinalização '+r.status);return await r.json()
}
async function serveDSK(mark){
 let lastRequest='',count=0;
 while(mark===dskPoll&&localActive){
  try{
   const d=await signal('request');if(mark!==dskPoll)break;
   if(d.id&&lastRequest!==d.id){
    dsksend?.close();dsksend=sender(layer);const offer=await dsksend.offer();if(mark!==dskPoll)break;
    await signal('offer',{id:d.id,sdp:offer});lastRequest=d.id;count=0
   }
   if(dsksend&&dsksend.pc.signalingState==='have-local-offer'){
    let answer=await signal('answer');
    if(answer.id===lastRequest&&answer.sdp)await dsksend.answer(answer.sdp)
   }
   if(mark!==dskPoll)break;
   let state=dsksend?.pc.connectionState;
   $('dskStatus').textContent=state==='connected'?'WebRTC conectado ao receptor local.':dsksend?.pc.localDescription&&!dsksend.pc.localDescription.sdp.includes('a=candidate:')?'Sem rotas ICE locais. Verifique o WebRTC nos dois navegadores.':'Aguardando o receptor do DSK…';
   if(state==='failed'||(state!=='connected'&&++count>25)){lastRequest='';count=0}
  }catch{$('dskStatus').textContent='Verifique se o servidor local está aberto.'}
  await delay(500)
 }
}
$('dsk').onclick=()=>{
 const address=location.origin+'/dsk.html#'+sid;
 dialog('Cast Deck · DSK web','<p>Adicione o endereço abaixo em <b>DSK → Endereço web</b>. Deixe <b>Página opaca</b> desmarcada e mantenha o estúdio aberto. Um receptor por vez. O link contém a chave temporária desta sessão.</p><div id="address" class="urlbox"></div><div class="formbottom"><button id="disconnect">Desligar</button><button id="copy" class="primary">Copiar endereço</button></div>');
 $('address').textContent=address;
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(address);$('copy').textContent='Copiado'}catch{$('copy').textContent='Selecione o link acima'}};
 $('disconnect').onclick=()=>{localActive=false;dskPoll++;dsksend?.close();dsksend=null;$('dskStatus').textContent='Desligado';$('modal').close()};
 if(!localActive){localActive=true;serveDSK(++dskPoll)}
};
window.addEventListener('pagehide',()=>{gen++;dskPoll++;dsksend?.close();loop?.close();release(media,mediaURL);mirrorStream?.getTracks().forEach(t=>t.stop());mirror?.close()});
// Editor direto clicando/arrastando na tela (WYSIWYG): move (X/Y), Shift+arrasta (inclinação/rotação), roda (escala).
let editMode=false,editDrag=null;
function setEditMode(on){
 editMode=!!on;
 const btn=$('editCanvas');
 if(btn){btn.classList.toggle('active',editMode);btn.setAttribute('aria-pressed',String(editMode));btn.textContent=editMode?'✓ Editando':'Editar na tela'}
 $('stage')?.classList.toggle('cd-editing',editMode);
 if(editMode){
  window.SportsFX?.setMouse3D?.(false);
  if(typeof selection==='function')selection('');
  toast('Arraste para mover · Shift+arrastar inclina/gira · Roda escala · Duplo clique centraliza.');
 }
}
function applyTransform(patch,save=true){
 for(const k of ['size','x','y','yaw','tilt']){
  if(!(k in (patch||{})))continue;
  const r=$(k);if(!r)continue;
  const v=clamp(Math.round(+patch[k]),+r.min,+r.max);
  r.value=v;r.oninput();
 }
 for(const k of ['anchor','ax','ay','renderMode','fxEntry','fxAura']){
  if(k in (patch||{}))view[k]=patch[k];
 }
 if(save)saveCurrentTemplateSetting({size:view.size,x:view.x,y:view.y,yaw:view.yaw,tilt:view.tilt,anchor:view.anchor,ax:view.ax,ay:view.ay,renderMode:view.renderMode,fxEntry:view.fxEntry,fxAura:view.fxAura});
 window.__cdRenderSmartPanel?.();
}
if($('editCanvas'))$('editCanvas').onclick=()=>setEditMode(!editMode);
out.addEventListener('pointerdown',e=>{
 if(!editMode||document.fullscreenElement)return;
 if(typeof task!=='undefined'&&task)return;
 e.preventDefault();e.stopPropagation();
 editDrag={sx:e.clientX,sy:e.clientY,vx:view.x,vy:view.y,yaw:view.yaw,tilt:view.tilt,shift:e.shiftKey};
 try{out.setPointerCapture(e.pointerId)}catch{}
});
out.addEventListener('pointermove',e=>{
 if(!editDrag)return;
 const r=out.getBoundingClientRect();
 const dx=(e.clientX-editDrag.sx)*(1280/Math.max(1,r.width));
 const dy=(e.clientY-editDrag.sy)*(720/Math.max(1,r.height));
 if((e.shiftKey||editDrag.shift)&&view.renderMode!=='2d'){
  applyTransform({yaw:editDrag.yaw+dx*0.18,tilt:editDrag.tilt+dy*0.18},false);
 }else{
  let nx=editDrag.vx+dx,ny=editDrag.vy+dy;
  if(Math.abs(nx)<10)nx=0;
  if(Math.abs(ny)<10)ny=0;
  applyTransform({x:nx,y:ny},false);
 }
});
out.addEventListener('pointerup',()=>{
 if(!editDrag)return;
 editDrag=null;
 saveCurrentTemplateSetting({size:view.size,x:view.x,y:view.y,yaw:view.yaw,tilt:view.tilt});
});
out.addEventListener('pointercancel',()=>{editDrag=null});
out.addEventListener('dblclick',()=>{
 if(!editMode)return;
 applyTransform({x:0,y:0,yaw:0,tilt:0},true);
 toast('Posição e inclinação centralizadas neste template.');
});
out.addEventListener('wheel',e=>{
 if(!editMode)return;
 e.preventDefault();
 applyTransform({size:view.size+(e.deltaY<0?4:-4)},true);
},{passive:false});

const __cdExport={
 apiVersion:'2.0',
 get out(){return out},
 get layer(){return layer},
 get project(){return project},
 get powered(){return powered},
 get back(){return back},
 get source(){return source},
 get which(){return which},
 get running(){return running},
 get mode(){return mode},
 get status(){return $('status')?.textContent||''},
 setPowered(on){if(!!on!==powered)$('air').click()},
 setScene(i){change(i)},
 setBack(b){if(b&&$('back').querySelector(`[value="${b}"]`)){back=b;$('back').value=b;sourceUI();if(source==='demo')setMode(mode);setTimeout(()=>thumbs(),60)}},
 setColor(hex){colorize(hex)},
 setMode(m,save=false){setMode(m,save)},
 setSource(s){if(s==='demo'){gen++;swap('demo')}else if(s==='castdeck'){gen++;release(media,mediaURL);media=null;mediaURL='';lastVideo=-1;source='castdeck';$('sourceLabel').textContent='CastDeck (ao vivo)';sourceUI();setMode(mode)}},
 async setSport(id){if(!catalog[id]||swapping)return;const sel=$('sport');sel.value=id;sel.dispatchEvent(new Event('change'))},
 getScenes(){return vers().map(([key,label],idx)=>({idx,key,label}))},
 getSports(){return Object.values(catalog).map(c=>({id:c.id,label:c.label,group:c.group}))},
 getDef(){return def()},
 renderBackgroundTick(now){frame(now||performance.now(),true)},
 getTemplateSettings(key){return getTemplateSettings(key)},
 setTilt(deg){applyTransform({tilt:deg},true);return view.tilt},
 setTransform(patch){applyTransform(patch,true);return {...view}},
 toggleEditMode(on){setEditMode(on===undefined?!editMode:!!on);return editMode},
 isEditMode(){return editMode},
 clearAllRosters(opts){return window.__castArClearRosters?.(opts)},
 fillMatchData(patch){return window.__castArFillMatch?.(patch)},
 listCustomTemplates(){return Array.isArray(project.customTemplates)?structuredClone(project.customTemplates):[]},
 upsertCustomTemplate(tpl){
  if(!tpl||!tpl.id||!tpl.label||!Array.isArray(tpl.layers)||!tpl.layers.length)throw Error('Template inválido (exige id, label e layers).');
  if(!Array.isArray(project.customTemplates))project.customTemplates=[];
  const clean={id:String(tpl.id).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40),label:String(tpl.label).slice(0,40),sports:Array.isArray(tpl.sports)?tpl.sports:[],defaults:tpl.defaults||null,layers:tpl.layers.slice(0,40)};
  const ix=project.customTemplates.findIndex(x=>x.id===clean.id);
  if(ix>=0)project.customTemplates[ix]=clean;else project.customTemplates.push(clean);
  if(clean.defaults){ensureTemplateSettings()['custom:'+clean.id]={size:100,x:0,y:0,yaw:0,tilt:0,color:project.color||'#7c5cff',mode:'fixed',...clean.defaults}}
  if(typeof showTiles==='function')showTiles();
  invalidate();
  const idx=vers().findIndex(v=>v[0]==='custom:'+clean.id);
  if(idx>=0)change(idx);
  return clean;
 },
 removeCustomTemplate(id){
  if(!Array.isArray(project.customTemplates))return false;
  const before=project.customTemplates.length;
  project.customTemplates=project.customTemplates.filter(x=>x.id!==id);
  if(project.customTemplates.length===before)return false;
  if(which>=vers().length)which=0;
  if(typeof showTiles==='function')showTiles();
  change(which);invalidate();return true;
 },
 exportTemplatePack(){return {schema:'castar-templates-1',templates:Array.isArray(project.customTemplates)?structuredClone(project.customTemplates):[]}},
 getTemplateSchemaUrl(){return './TEMPLATE-SCHEMA.json'},
 getAiGuideUrl(){return './AI-TEMPLATES.md'},
 copyTemplateSettings(fromKey,toKey){return copyTemplateSettings(fromKey,toKey)},
 applyTemplateSettingsAll(fromKey){return applyTemplateSettingsAll(fromKey)},
 resetTemplateSettings(key){return resetTemplateSettings(key)},
 hasCustomTemplateSettings(key){return hasCustomTemplateSettings(key)},
 saveTemplateSetting(patch,key){return saveCurrentTemplateSetting(patch,key)},
 renderAnchor(key){return typeof resolveAnchor==='function'?resolveAnchor(key||artKind,artCache,view.anchor,view.ax,view.ay):[640,360]},
 getCardInfo(){return getCardInfo()},
 applyCsv(text,sideIdx=0){
  const list=importRoster(text,def(),sideIdx);
  project.sides[sideIdx].list=list;
  project.sides[sideIdx].active=0;
  invalidate();renderOperation();
  return list.length;
 },
};
window.__castArStudio=__cdExport;
let sportsBooted=false,sportsBooting=false;
async function bootSportsIfNeeded(){
 if(sportsBooted){window.__castArResumeSports?.();return}
 if(sportsBooting)return;
 sportsBooting=true;
 try{
  $('loading').hidden=false;
  await Promise.all([atlas.decode(),arena.decode(),cage.decode(),athletes.decode(),fighters.decode(),document.fonts.load('60px Esporte'),document.fonts.load('bold 20px Inter')]);
  await initSports();$('loading').hidden=true;sportsBooted=true;last=report=performance.now();window.__castArStudioReady?.();
  scheduleSportsRaf()
 }catch(e){$('loading').textContent='Falha ao iniciar o estúdio. Recarregue a página. '+e.message;console.error(e)}
 finally{sportsBooting=false}
}
window.__castArStartSports=bootSportsIfNeeded;
window.__castArResumeSports=()=>{if(sportsBooted&&!window.__cdModePending&&!window.CastArVirtualSet?.isActive?.()){last=performance.now();scheduleSportsRaf()}};
window.addEventListener('DOMContentLoaded',()=>{
 if(window.__cdModePending){$('loading').hidden=true;window.__castArStudioReady?.();return}
 bootSportsIfNeeded();
});

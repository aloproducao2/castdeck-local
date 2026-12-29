'use strict';
// Only the operator sees this canvas. Source analysis always precedes compositing.
const scope=$('scope'),pen=scope.getContext('2d'),TRACK_W=448,TRACK_H=252,TRACK_SCALE=1280/TRACK_W;
const sampler=makeCanvas(TRACK_W,TRACK_H).getContext('2d',{willReadFrequently:true});
const frustum=[0,0,1280,720],bounds=Motion.boxCorners(frustum);
const baseArt=makeCanvas(),baseInk=baseArt.getContext('2d');
let tracker=null,planeData=null,region=[0,0,TRACK_W,TRACK_H],task='',dragFrom=null,dragTo=null,points4=[],mount=Motion.I(),mounted=false;
let relock=false,holdPose=false,lossSince=0,lastHUD=0,pose2D=Motion.I(),targetPose2D=Motion.I(),lastPoseLerpAt=0,planePhase=0;
// Reuso de buffer e controle adaptativo de CPU: impede o tracking de derrubar o FPS do Cast AR para 13-22 fps!
const grayBuf=new Uint8Array(TRACK_W*TRACK_H);
let lastTrackAt=0,lastTrackMs=0,lastTrackSrc=null,lastTrackVidTime=-1,guidesCleared=false;
// Interpolação contínua 60fps+ em espaço de cantos: acompanha suavemente a pose já filtrada pelo One-Euro
// sem distorcer m[6]/m[7] nem provocar duplo overshoot entre frames do tracker.
const _lerpCorners=Motion.boxCorners([0,0,1280,720]);
function stepPoseSmooth(now){
 if(mode!=='plane'||holdPose||!tracker?.key){lastPoseLerpAt=now;return}
 const dt=lastPoseLerpAt?Math.min(48,Math.max(4,now-lastPoseLerpAt)):16;
 lastPoseLerpAt=now;
 const sm=Math.max(0,Math.min(0.95,(+$('damping').value||58)/100));
 const tau=sm<=0.02?6:(10+sm*26);
 const k=1-Math.exp(-dt/tau);
 let moved=false;
 const nextC=_lerpCorners.map(([x,y])=>{
  const a=Motion.map(pose2D,x,y),b=Motion.map(targetPose2D,x,y);
  const dx=b[0]-a[0],dy=b[1]-a[1];
  if(Math.hypot(dx,dy)>0.04)moved=true;
  return [a[0]+dx*k,a[1]+dy*k];
 });
 if(moved){
  const h=Motion.homography(_lerpCorners.map((q,i)=>[q[0],q[1],nextC[i][0],nextC[i][1]]));
  if(h&&h.every(Number.isFinite)){pose2D=h;paintGuides()}
 }
}
const fov=(m,x,y)=>Motion.map(m,x,y);
const pins=()=>bounds.map(q=>Motion.map(Motion.mul(pose2D,mount),...q));
function syncTurfVisibility(){
 const lbl=$('turfLabel')||$('turf')?.closest('label');
 if(lbl)lbl.hidden=typeof artKind==='undefined'||artKind!=='logo';
 if($('turfCtl'))$('turfCtl').hidden=!$('turf')?.checked||typeof artKind==='undefined'||artKind!=='logo';
}
function clearPlane(){
 tracker=null;planeData=null;region=[0,0,TRACK_W,TRACK_H];task='';dragFrom=dragTo=null;points4=[];relock=false;holdPose=false;lossSince=0;pose2D=Motion.I();targetPose2D=Motion.I();lastPoseLerpAt=0;mount=Motion.I();mounted=false;lastHUD=0;
 pen.clearRect(0,0,1280,720);$('planeTools').hidden=mode!=='plane';syncTurfVisibility();
 $('freezePose').textContent='Congelar';$('freezePose').disabled=mode!=='plane';
 const ro=$('planeReadout');if(ro){ro.textContent=mode==='plane'?'Aguardando referência':'Pronto';ro.title=mode==='plane'?'Aguardando referência':'Clique em Fixar quadro para ativar'}
 $('confidence').style.width='0%';
 if(mode==='plane'){relock=true;pointFade=0;planePhase=t;status('Analisando');$('hint').hidden=true}
}
if($('cd-td-more')){
 $('cd-td-more').onclick=()=>{
  const dock=document.querySelector('.tracking-dock');
  if(!dock)return;
  const open=dock.classList.toggle('is-collapsed')===false;
  $('cd-td-more').setAttribute('aria-expanded',String(open));
  $('cd-td-more').textContent=open?'Ajustes ▴':'Ajustes ▾';
 };
}
function promptTrack(message=''){
 $('hint').textContent=message;$('hint').hidden=!message
}
function selection(action){
 task=action;dragFrom=dragTo=null;points4=[];
 if(task==='quad')promptTrack('1 / 4 · Clique no canto superior esquerdo da arte');
 else if(task==='box')promptTrack('Arraste sobre linhas e detalhes fixos do cenário');
 else promptTrack();
 $('stage').classList.toggle('pick',!!task||mode==='point');
 for(let name of ['box','quad'])$(name).classList.toggle('selectedTool',action===name);
 $('stopPick').hidden=!action;paintGuides();
 if(action&&out.getBoundingClientRect().top<0)$('stage').scrollIntoView({block:'center',behavior:'instant'})
}
function lockRegion(box){
 selection('');region=box;mount=Motion.I();mounted=false;pose2D=Motion.I();targetPose2D=Motion.I();lastPoseLerpAt=0;
 relock=true;holdPose=false;lossSince=0;pointFade=0;lastHUD=0;$('freezePose').textContent='Congelar';status('Analisando')
}
function pointer(e){
 const r=out.getBoundingClientRect();
 return [clamp((e.clientX-r.left)*1280/r.width,0,1279),clamp((e.clientY-r.top)*720/r.height,0,719)]
}
out.addEventListener('pointerdown',e=>{
 if(mode!=='plane'||!task||document.fullscreenElement)return;
 if(task==='box'){dragFrom=dragTo=pointer(e);out.setPointerCapture(e.pointerId);paintGuides();return}
 if(!tracker?.key||tracker.lost){promptTrack('Aguarde uma referência estável ou escolha outra área.');return}
 points4.push(Motion.map(Motion.inv(pose2D),...pointer(e)));
 if(points4.length<4){
  promptTrack((points4.length+1)+' / 4 · Clique no canto '+['','superior direito','inferior direito','inferior esquerdo'][points4.length]);paintGuides();return
 }
 const area=points4.map(([x,y],i)=>{
  const [a,b]=points4[(i+1)%4],[c,d]=points4[(i+2)%4];return (a-x)*(d-b)-(b-y)*(c-a)
 });
 const m=Motion.homography(bounds.map((q,i)=>[...q,...points4[i]]));
 if(!m||Math.min(...area)<2300||!m.every(Number.isFinite)){
  points4=[];promptTrack('Repita em sentido horário, começando no alto à esquerda.');paintGuides();return
 }
 mount=m;mounted=true;selection('');toast('Arte projetada no plano selecionado.')
});
out.addEventListener('pointermove',e=>{if(task==='box'&&dragFrom){dragTo=pointer(e);paintGuides()}});
out.addEventListener('pointercancel',()=>{if(task)selection('')});
out.addEventListener('pointerup',e=>{
 if(task!=='box'||!dragFrom)return;
 const [x,y]=dragFrom,[u,v]=pointer(e);
 if(Math.abs(x-u)<135||Math.abs(y-v)<76){dragFrom=dragTo=null;promptTrack('Escolha uma área maior, com linhas e quinas.');paintGuides();return}
 lockRegion([Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)].map(a=>a/TRACK_SCALE))
});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&task)selection('')});
$('box').onclick=()=>{if(mode!=='plane')setMode('plane');selection(task==='box'?'':'box')};
$('quad').onclick=()=>{if(mode!=='plane')setMode('plane');selection(task==='quad'?'':'quad')};
$('stopPick').onclick=()=>selection('');
$('allPlane').onclick=()=>{if(mode!=='plane')setMode('plane');lockRegion([0,0,TRACK_W,TRACK_H])};
$('unpin').onclick=()=>{mount=Motion.I();mounted=false;selection('')};
$('freezePose').onclick=()=>{
 holdPose=!holdPose;$('freezePose').textContent=holdPose?'Retomar':'Congelar';$('freezePose').classList.toggle('frozen',holdPose);
 if(holdPose){status('Congelado');promptTrack();paintGuides()}else{lossSince=0;lastHUD=0;status('Analisando')}
};
$('viz').onchange=paintGuides;
$('damping').oninput=e=>{updateSlider(e.target);$('dampingValue').textContent=e.target.value+'%'};
$('damping').oninput({target:$('damping')});
function paintGuides(){
 if(mode!=='plane'||(!attachPlane()&&!task&&!dragFrom)){
  if(!guidesCleared){pen.clearRect(0,0,1280,720);guidesCleared=true}
  return;
 }
 guidesCleared=false;
 pen.clearRect(0,0,1280,720);
 const lime=tracker?.lost?'#ff6b76':'#00d1ff';
 const stroke=(points,color,closed=true)=>{
  pen.beginPath();for(const pt of points)pen.lineTo(...pt);if(closed)pen.closePath();
  pen.lineWidth=4;pen.strokeStyle='#04131ac0';pen.stroke();pen.lineWidth=2;pen.strokeStyle=color;pen.stroke()
 };
 const dot=(q,r,color)=>{pen.beginPath();pen.arc(q[0],q[1],r,0,Math.PI*2);pen.fillStyle=color;pen.fill();pen.strokeStyle='#14272f';pen.lineWidth=1.5;pen.stroke()};
 if(dragFrom){
  const b=[...dragFrom,...dragTo];pen.fillStyle='#7c5cff28';pen.fillRect(b[0],b[1],b[2]-b[0],b[3]-b[1]);stroke(Motion.boxCorners(b),lime);return
 }
 if(task==='quad'){
  const q=points4.map(p=>Motion.map(pose2D,...p));if(q.length>1)stroke(q,lime,false);
  for(const x of q)dot(x,8,lime);return
 }
 if(!$('viz').checked||!planeData)return;
 if(!tracker.lost)for(const pt of planeData.pts)dot([pt[2]*TRACK_SCALE,pt[3]*TRACK_SCALE],3.9,lime);
 const box=Motion.boxCorners(region.map(a=>a*TRACK_SCALE)).map(q=>Motion.map(pose2D,...q));
 stroke(box,lime);if(mounted){const pp=pins();stroke(pp,'#52edff');for(const q of pp)dot(q,5,'#52edff')}
}
const turfCanvas=makeCanvas(TRACK_W,TRACK_H),turfCtx=turfCanvas.getContext('2d');
const grassCut=turfCtx.createImageData(TRACK_W,TRACK_H);
const grassMode=()=>view?.renderMode!=='2d'&&mode==='plane'&&artKind==='logo'&&$('turf').checked;
$('turf').onchange=e=>{$('turfCtl').hidden=!e.target.checked;if(e.target.checked&&artKind!=='logo')toast('Escolha Logo 3D para visualizar o recorte do gramado.')};
$('grassLevel').oninput=e=>{updateSlider(e.target);$('grassValue').textContent=e.target.value};
$('grassLevel').oninput({target:$('grassLevel')});
function grassKey(a){
 const threshold=+$('grassLevel').value,data=grassCut.data;
 for(let i=0;i<a.length;i+=4){
  const d=a[i+1]-Math.max(a[i],a[i+2]);
  data[i+3]=Math.min(1,Math.max(0,(d-threshold+9)/18))*(148+Math.min(88,a[i+1]*.52))
 }
 turfCtx.putImageData(grassCut,0,0)
}
function applyGrass(c){
 if(!grassMode())return;
 c.save();c.globalCompositeOperation='destination-in';c.drawImage(turfCanvas,0,0,1280,720);c.restore()
}
function planeTick(now,base){
 if((holdPose&&!grassMode())||(!relock&&!tracker?.key))return;
 // Se o grafismo atual está em modo HUD fixo (não usa a matriz de perspectiva) e o usuário
 // não está desenhando área/4 cantos, não queima 30-70ms de CPU por quadro à toa!
 if(!relock&&!attachPlane()&&!grassMode()&&!task){
  paintGuides();
  if(!lastHUD||now-lastHUD>500){
   lastHUD=now;
   $('planeReadout').textContent='HUD fixo · tracking em espera (0 ms)';
  }
  return;
 }
 // Throttling adaptativo: no máx. ~30 Hz; se a CPU estiver pesada, espaça para manter a saída fluida em 50-60 fps.
 if(!relock&&!grassMode()){
  const minGap=Math.min(120,Math.max(33,lastTrackMs*1.6));
  if(now-lastTrackAt<minGap)return;
  const vt=(base instanceof HTMLVideoElement)?base.currentTime:-1;
  if(vt>=0&&base===lastTrackSrc&&Math.abs(vt-lastTrackVidTime)<0.004)return;
  lastTrackSrc=base;lastTrackVidTime=vt;
 }
 lastTrackAt=now;
 const start=performance.now();
 sampler.drawImage(base,0,0,TRACK_W,TRACK_H);
 const rgba=sampler.getImageData(0,0,TRACK_W,TRACK_H).data;
 if(grassMode())grassKey(rgba);if(holdPose)return;
 const gray=grayBuf;
 for(let i=0,j=0;i<gray.length;i++,j+=4)gray[i]=(rgba[j]*77+rgba[j+1]*150+rgba[j+2]*29)>>8;

 let match;
 if(relock){
  tracker=new Motion.Plane(TRACK_W,TRACK_H);match=tracker.lock(gray,region);relock=false;
  $('freezePose').disabled=!match;
  if(!match){planeData=null;pointFade=0;status('Pouca textura',true);promptTrack('Escolha uma área maior com detalhes fixos.');$('planeReadout').textContent='Referências insuficientes';$('confidence').style.width='0%';paintGuides();return}
 }else if(tracker?.key){
  tracker.perspective=$('persp').checked;tracker.smooth=+$('damping').value/100;
  match=tracker.update(gray)
 }else return;
 const ms=performance.now()-start;
 lastTrackMs=lastTrackMs?lastTrackMs*0.65+ms*0.35:ms;
 if(match){
  planeData=match;
  const nextM=Motion.resized(match.m,TRACK_SCALE);
  if(match.recovered||match.method==='lock'){pose2D=nextM;targetPose2D=[...nextM]}
  else{targetPose2D=nextM}
  if(lossSince&&!task)promptTrack();lossSince=0;pointFade=Math.min(1,pointFade+.28);
  if(!task)promptTrack();
  status(match.confidence<.55?'Instável':'Rastreando',match.confidence<.55);
 }else{
  lossSince=lossSince||now;const elapsed=now-lossSince;
  if($('safeHide').checked)pointFade=clamp(1-(elapsed-120)/130,0,1);
  status('Perdido',true);
  if(!task)promptTrack('Buscando a referência. Se houve corte, fixe outro quadro.')
 }
 if(!lastHUD||now-lastHUD>130){
  lastHUD=now;const pc=match?Math.round(match.confidence*100):0;
  $('confidence').style.width=pc+'%';$('confidence').style.background=pc<55?'#ffb66e':'var(--lime)';
  const ro=$('planeReadout');
  if(ro){
   ro.textContent=match?pc+'% · '+(match.confidence<.55?'Instável':'Estável'):'Sem consenso';
   ro.title=match?
    pc+'% · '+match.pts.length+'/'+match.total+' pts · '+(match.method||'v3')+' · '+ms.toFixed(1)+' ms · '+(match.zoom*100).toFixed(0)+'% · '+match.angle.toFixed(1)+'° · RMS '+(match.rms*TRACK_SCALE).toFixed(1)+' px':
    'Sem consenso · '+ms.toFixed(1)+' ms · '+(pointFade===0?'Arte ocultada':'Última posição válida');
  }
 }
 paintGuides()
}
function attachPlane(){
 // No modo 2D o grafismo não segue o tracking (fica reto, sem inclinação/perspectiva)
 if(view?.renderMode==='2d')return false;
 return mode==='plane'&&(!$('keepHUD').checked||!['live','lower'].includes(artKind))
}
// Project the exact RGBA plane with a GPU inverse warp. Affine poses go directly through Canvas 2D.
let glWarp=null;
function startWarp(){
 try{
  const el=makeCanvas(),gl=el.getContext('webgl2',{alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:true,antialias:false});
  if(!gl)return false;
  const program=gl.createProgram();
  function shader(stage,src){
   const s=gl.createShader(stage);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('shader');
   gl.attachShader(program,s)
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
  void main(){ vec2 v = vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(2.*v-1.,0.,1.);}`);
  shader(gl.FRAGMENT_SHADER,`#version 300 es
  precision highp float;
  uniform mat3 invH;uniform sampler2D imageTex;out vec4 outColor;
  void main(){
   vec2 res=vec2(1280.,720.);
   vec3 q=invH*vec3(gl_FragCoord.x,720.-gl_FragCoord.y,1.);
   vec2 uv=q.xy/(q.z*res);
   if(q.z<0.00001||min(uv.x,uv.y)<0.||max(uv.x,uv.y)>1.){outColor=vec4(0.);return;}
   outColor=texture(imageTex,uv);
  }`);
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return false;
  gl.useProgram(program);
  const invH=gl.getUniformLocation(program,'invH');
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  for(let a of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,a,gl.LINEAR);
  for(let a of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,a,gl.CLAMP_TO_EDGE);
  return (c,m)=>{
   if(gl.isContextLost())return false;
   const k=Motion.inv(m);
   gl.uniformMatrix3fv(invH,false,[k[0],k[3],k[6],k[1],k[4],k[7],k[2],k[5],k[8]]);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,baseArt);gl.drawArrays(gl.TRIANGLES,0,3);
   c.drawImage(el,0,0);return true
  }
 }catch{return false}
}
function drawWarp(c,m){
 c.clearRect(0,0,1280,720);
 if(Math.abs(m[6])+Math.abs(m[7])<1e-8){
  c.save();c.setTransform(m[0],m[3],m[1],m[4],m[2],m[5]);c.drawImage(baseArt,0,0);c.restore();return
 }
 if(glWarp===null)glWarp=startWarp();
 if(glWarp&&glWarp(c,m))return;
 // Software fallback for machines with WebGL disabled.
 for(let y=0;y<720;y+=60)for(let x=0;x<1280;x+=80)for(let s of [1,-1]){
  const u=x+(s===1?0:80),v=y+(s===1?0:60);
  const A=fov(m,u,v),B=fov(m,u+80*s,v),C=fov(m,u,v+60*s);
  c.save();c.transform((B[0]-A[0])/(80*s),(B[1]-A[1])/(80*s),(C[0]-A[0])/(60*s),(C[1]-A[1])/(60*s),...A);
  c.beginPath();c.moveTo(-s,-s);c.lineTo(82*s,-s);c.lineTo(-s,62*s);c.closePath();c.clip();
  c.drawImage(baseArt,x-2,y-2,84,64,x-u-2,y-v-2,84,64);c.restore()
 }
}
function warpMatrix(){
 let result=Motion.mul(pose2D,mount);
 if(grassMode()&&mounted){
  const {crop}=emblems[project.logo];
  const scale=Math.min(1200/crop.w,660/crop.h);
  result=Motion.mul(result,[scale,0,640-scale*(640+crop.x),0,scale,360-scale*(360+crop.y),0,0,1])
 }
 return result
}
function moveDemo(){
 const a=t-planePhase,zoom=1.06+.047*sin(a*.61),roll=sin(a*.59)*.038;
 bc.save();bc.translate(640+sin(a*.56)*30,360+sin(a*.82)*8);bc.rotate(roll);bc.scale(zoom,zoom);bc.drawImage(scaledDemo,-685,-385);bc.restore()
}


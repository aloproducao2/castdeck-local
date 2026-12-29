'use strict';
const makeCanvas=(w=1280,h=720)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const PI=Math.PI, sin=Math.sin, cos=Math.cos;
let project=preset('futebol'),accent=project.color,cards=[],studio,customBG;
const imgAsset=name=>Object.assign(new Image(),{src:name+'.png'});
const atlas=imgAsset('elenco'),arena=imgAsset('arena'),cage=imgAsset('cage'),athletes=imgAsset('athletes'),fighters=imgAsset('fighters');
const def=()=>catalog[project.sport],isFight=()=>def().type==='fight',isRank=()=>def().type==='rank';
const team=k=>project.sides[k],athlete=k=>team(k).list[team(k).active];
const selected=()=>athlete(project.side), vers=()=>scenesFor(def(),project?.customTemplates);
const picCache=new Map();
const cached=data=>{if(!data)return null;let img=picCache.get(data);if(!img){img=new Image();img.src=data;picCache.set(data,img)}return img};
const drawPhoto=(c,a,x,y,w,h)=>{
 let im=cached(a.image),col=1,row=1,index=0;
 if(!im&&a.pic>=0){
  if(a.pic<5){im=atlas;col=5;index=a.pic}
  else if(a.pic<13){im=athletes;col=4;row=2;index=a.pic-5}
  else{im=fighters;col=2;index=a.pic-13}
 }
 if(!im?.naturalWidth){
  c.fillStyle='#192840';c.fillRect(x,y,w,h);
  text2(c,a.name.split(' ').filter(Boolean).slice(0,2).map(v=>v[0]).join('').toUpperCase(),x+w/2,y+h*.41,Math.min(w,h)*.46,'#afc3dd');return
 }
 const W=im.naturalWidth/col,H=im.naturalHeight/row,sw=Math.min(W-2,H*w/h),sh=sw*h/w;
 c.drawImage(im,index%col*W+(W-sw)/2,Math.floor(index/col)*H+(H-sh)*(a.image?.35:.15),sw,sh,x,y,w,h)
};
function face(c,i,x,y,w,h){drawPhoto(c,players[i],x,y,w,h)}
let players=[];
const ink='#071326',snow='#f9fbff';
function text2(c,msg,x,y,size,style=snow,align='center',max=1000,face='Esporte'){
 c.fillStyle=style;c.font=(face==='Inter'?'bold ':'')+size+'px '+face;c.textAlign=align;c.textBaseline='middle';c.fillText(String(msg),x,y,max)
}
function poly(c,points,fill,stroke,w=1){
 c.beginPath();points.forEach(([x,y])=>c.lineTo(x,y));c.closePath();
 if(fill){c.fillStyle=fill;c.fill()}if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke()}
}
function grad(c,y,h,colors){
 let g=c.createLinearGradient(0,y,0,y+h);colors.forEach(([a,b])=>g.addColorStop(a,b));return g
}
function cardTexture(i){
 let ca=makeCanvas(448,696),c=ca.getContext('2d',{willReadFrequently:true}),p=players[i];
 const cut=[[0,33],[33,0],[445,0],[445,663],[412,696],[0,696]];
 poly(c,cut,grad(c,0,696,[[0,'#17233f'],[1,'#060b18']]));c.save();c.clip();face(c,i,0,0,448,643);
 c.fillStyle=grad(c,0,696,[[0,'rgba(12,24,54,.18)'],[.42,'rgba(0,0,0,0)'],[.66,'rgba(6,16,36,.52)'],[.82,'rgba(6,12,26,.96)'],[1,'#040814']]);c.fillRect(0,0,448,696);
 // Reflexo diagonal de vidro no canto superior
 const gl=c.createLinearGradient(0,0,340,260);gl.addColorStop(0,'rgba(255,255,255,.16)');gl.addColorStop(1,'rgba(255,255,255,0)');
 c.fillStyle=gl;c.fillRect(0,0,448,260);
 for(let k=0;k<3;k++)poly(c,[[392+k*16,16],[403+k*16,16],[391+k*16,42],[380+k*16,42]],accent);
 poly(c,[[0,0],[126,0],[102,96],[0,96]],grad(c,0,96,[[0,accent],[1,'#4d34b8']]));text2(c,p.n,54,47,64,snow,'center',84);
 text2(c,p.name.toUpperCase(),224,542,88,snow,'center',400);
 c.letterSpacing='4px';text2(c,p.role.toUpperCase(),224,620,25,accent,'center',386,'Inter');c.letterSpacing='0px';
 poly(c,[[0,676],[449,676],[449,700],[0,700]],accent);c.restore();poly(c,cut,null,'rgba(210,232,255,.55)',3.5);
 return ca
}
function makeStudio(){
 let a=makeCanvas(1500,844),c=a.getContext('2d',{willReadFrequently:true});c.fillStyle=grad(c,0,844,[[0,'#000716'],[.34,'#052358'],[.62,'#1780e9'],[.625,'#020c1e'],[1,'#0e3353']]);c.fillRect(0,0,1500,844);
 for(let i=0;i<=36;i++){
   let x=i*42;c.fillStyle='#030d27';c.fillRect(x,0,5,527);c.fillStyle='#5abfff55';c.fillRect(x+5,0,2,527);
   poly(c,[[750+(x-750)*.37,530],[750+(x-750)*2.2,845]],null,'#1d4976')
 }
 for(let n=0;n<21;n++)c.fillRect(0,530+n*n,1500,1);
 for(let k of [0,1]){c.shadowColor='#4afaff';c.shadowBlur=24;c.strokeStyle='#a1efff';c.lineWidth=6;c.beginPath();c.ellipse(750,-90,970,260-k*32,0,0,PI);c.stroke();c.fillStyle='#9de9ff';c.fillRect(0,525-k*14,1500,4)}
 return a
}
// Perspective camera, positive Z towards the lens. Each texture strip follows the projected vertical edges.
function renderGallery(c,s,t,view,entry=2,outFade=1,turn=0){
 c.clearRect(0,0,c.canvas.width,c.canvas.height);if(outFade<=0)return;
 c.save();c.scale(c.canvas.width/1280,c.canvas.height/720);c.globalAlpha=outFade;
 const is3d=view?.renderMode!=='2d';
 const a=is3d?(view.yaw*PI/180+turn):0,tilt=is3d?((view.tilt||0)*PI/180):0,k=view.size/100;
 const ax=view.ax??640,ay=view.ay??360;
 const ca=cos(a),sa=sin(a),ct=cos(tilt),st=sin(tilt);
 function pt(x,y,z){
   if(!is3d)return [ax+view.x+k*(x-(ax-640)),ay+view.y+k*((268-(y-(360-ay))+(360-ay))-57)];
   let px=x-(ax-640),py=y-(360-ay);
   let X=px*ca+z*sa,Z1=z*ca-px*sa;
   let Y0=py-170;
   let Y=Y0*ct-Z1*st+170,Z=Y0*st+Z1*ct;
   let f=1490/(1490-clamp(Z,-1200,980));
   return [ax+view.x+k*X*f,ay+view.y+k*((268-Y+(360-ay))*f-57)]
 }
 const surfaces=[];
 // pré-assa textura traseira metálica leve p/ cards girando além de ±90°
 let cardBack=null;
 function ensureCardBack(){
  if(cardBack)return cardBack;
  const cb=makeCanvas(224,348),bk=cb.getContext('2d');
  poly(bk,[[0,16],[16,0],[222,0],[222,331],[206,348],[0,348]],grad(bk,0,348,[[0,'#1c2742'],[.5,'#0e1526'],[1,'#070b15']]),'rgba(180,210,255,.35)',2);
  bk.fillStyle='rgba(255,255,255,.04)';for(let y=12;y<336;y+=10)bk.fillRect(10,y,204,2);
  poly(bk,[[112,110],[162,174],[112,238],[62,174]],'rgba(124,92,255,.22)','rgba(0,209,255,.45)',2);
  text2(bk,'AR',112,176,42,'rgba(255,255,255,.55)','center',120,'Esporte');
  return cardBack=cb;
 }
 function add(tex,x,y,z,w,h,yaw,id=0,depthNorm=1){
   let u=clamp((entry-id*.075)/.55,0,1);if(!u)return;
   let ease=1-(1-u)**3,alpha=clamp(u*3,0,1);yaw+=(1-ease)*1.45;y-=120*(1-ease);
   const dx=cos(yaw)*w/2,dz=-sin(yaw)*w/2;
   let p=[pt(x-dx,y+h,z-dz),pt(x+dx,y+h,z+dz),pt(x+dx,y,z+dz),pt(x-dx,y,z-dz)];
   let q=[pt(x-dx,y+h,z-dz-24),pt(x+dx,y+h,z+dz-24),pt(x+dx,y,z+dz-24),pt(x-dx,y,z-dz-24)];
   const relYaw=a+yaw;
   const faceFront=cos(relYaw)>=0;
   const shadeTex=faceFront?tex:ensureCardBack();
   // Atmospheric depth contrast (cards atrás ficam sutilmente mais suaves que o destaque central)
   const depthDim=clamp(.78+.22*depthNorm,0.72,1);
   surfaces.push({depth:z*cos(a)-x*sin(a),draw(){
    c.save();c.globalAlpha*=alpha*depthDim;
    // Paredes laterais com sombreamento normal (realismo metálico)
    for(let j=0;j<4;j++){let n=(j+1)%4;poly(c,[p[j],p[n],q[n],q[j]],['#6c88a8','#24354f','#0d1a30','#344f78'][j],'rgba(200,224,255,.15)',.7)}
    let N=c.canvas.width<500?10:Math.max(14,Math.ceil(Math.abs(p[0][1]-p[1][1])*1.15));
    const edge=r=>pt(x+dx*r,y+h,z+dz*r),foot=r=>pt(x+dx*r,y,z+dz*r);
    for(let i=0;i<N;i++){
     let r=2*i/N-1,A=edge(r),B=edge(r+2/N),D=foot(r);
     let width=(B[0]-A[0]); if(Math.abs(width)<.01)continue;
     c.save();c.transform(width+Math.sign(width)*.78*1280/c.canvas.width,B[1]-A[1],0,D[1]-A[1],A[0],A[1]);
     const uSrc=faceFront?(i/N):((N-1-i)/N);
     c.drawImage(shadeTex,uSrc*shadeTex.width,0,shadeTex.width/N,shadeTex.height,0,0,1,1);c.restore()
    }
    // Specular glaze dinâmico reativo ao ângulo do mouse!
    const glareAmt=clamp(.06+.22*Math.abs(sin(relYaw*.9-.3)),0,.28);
    if(glareAmt>.05){
     c.save();c.globalAlpha*=glareAmt;
     poly(c,[p[0],p[1],p[2],p[3]],'rgba(210,238,255,1)',null);
     c.restore();
    }
    poly(c,[p[3],p[2],[p[2][0],p[2][1]+3*k],[p[3][0],p[3][1]+3*k]],accent);
    c.strokeStyle=accent;c.lineWidth=2.8*k;c.beginPath();c.moveTo(...p[3]);c.lineTo(...p[2]);c.stroke()
    c.restore()
   }})
 }
 function base(x,z,R,speed){
  const p=pt(x,0,z),radius=Math.abs(pt(x+R,0,z)[0]-p[0]);c.save();c.globalAlpha*=clamp(entry*3,0,1);
  // 1) Feixe volumétrico holográfico leve sob o card (1 degradê único)
  const topP=pt(x,78,z);
  const bg=c.createLinearGradient(0,topP[1],0,p[1]);
  bg.addColorStop(0,'rgba(0,0,0,0)');bg.addColorStop(1,accent+'38');
  poly(c,[[topP[0]-radius*.76,topP[1]],[topP[0]+radius*.76,topP[1]],[p[0]+radius*.94,p[1]],[p[0]-radius*.94,p[1]]],bg,null);
  // 2) Sombra de contato + anel luminoso
  c.save();c.translate(p[0],p[1]);c.scale(1,.19);let sh=c.createRadialGradient(0,0,0,0,0,Math.max(.01,radius*1.45));sh.addColorStop(0,'#000e');sh.addColorStop(.55,'#031229ad');sh.addColorStop(1,'#01091800');c.fillStyle=sh;c.fillRect(-2*radius,-2*radius,radius*4,radius*4);c.restore();
  function arc(r,start,span,color,w,fill){
   c.beginPath();let n=Math.max(3,Math.ceil(span*21));
   for(let i=0;i<=n;i++){let b=start+span*i/n;c.lineTo(...pt(x+R*r*cos(b),2,z+R*r*sin(b)))}
   if(fill){c.fillStyle=fill;c.fill()}c.lineWidth=w*k;c.strokeStyle=color;c.stroke()
  }
  arc(.92,0,PI*2,accent+'aa',1.5,'#050e1d73');
  arc(.81,0,PI*2,accent+"40",10);arc(.81,0,PI*2,accent,3.2);
  c.shadowBlur=0;for(let i=0;i<3;i++)arc(1.03,i*PI*2/3+t*speed,1.28,accent,2.6);
  arc(.67,0,PI*2,'#ffffff80',1);c.restore()
 }
 let bob=3*sin(t*1.6);
 const count=cards.length;
 for(let j=0;j<count;j++){
   let d=j-(count-1)*.5,l=Math.abs(d),z=90-l*128,x=d*(count<=3?334:276),w=count<=3?260:230-l*12;
   if(s==='leaders'){z=l===0?120:-30;x=d*302}
   const depthNorm=clamp(1-l*0.22,0.4,1);
   base(x,z,w*.55,l===1?-.55:.48);add(cards[j],x,60+(s==='leaders'&&l===0?45:0)+3*sin(t*1.45+j*.72),z,w,w*1.60,is3d?(-d*.245):0,l,depthNorm)
 }
 surfaces.sort((a,b)=>a.depth-b.depth).forEach(s=>s.draw());c.restore()
}

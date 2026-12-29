'use strict';
const black='#0b101a',steel='#9aaabc',white='#fff',gold='#ffd676';
function fit(c,im,x,y,w,h){
 if(!im?.width)return;
 const f=Math.min(w/im.width,h/im.height);c.drawImage(im,x+(w-im.width*f)*.5,y+(h-im.height*f)*.5,im.width*f,im.height*f)
}
function fill(c,x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
function cap(x){return String(x??'').toUpperCase()}
function txt(c,s,x,y,size=24,color=white,max=1080,align='center'){text2(c,cap(s),x,y,size,color,align,max,'Inter')}
function big(c,s,x,y,size=68,color=white,max=1000,align='center'){text2(c,cap(s),x,y,size,color,align,max)}
function panel(c,x,y,w,h,color=black,d=15){
 const pts=[[x+d,y],[x+w,y],[x+w,y+h-d],[x+w-d,y+h],[x,y+h],[x,y+d]];
 c.save();
 c.shadowColor='rgba(2,6,18,.58)';c.shadowBlur=22;c.shadowOffsetY=9;
 const fillStyle=color===black||/^#0[6-9a]/i.test(String(color))
  ? grad(c,y,h,[[0,'rgba(22,30,52,.94)'],[.52,'rgba(11,16,30,.95)'],[1,'rgba(6,9,18,.97)']])
  : color;
 poly(c,pts,fillStyle,null);
 c.shadowBlur=0;c.shadowOffsetY=0;
 // Brilho superior tipo vidro broadcast + contorno fino
 c.save();
 c.beginPath();pts.forEach(([px,py])=>c.lineTo(px,py));c.closePath();c.clip();
 const topG=c.createLinearGradient(0,y,0,y+Math.min(44,h*.45));
 topG.addColorStop(0,'rgba(255,255,255,.11)');topG.addColorStop(1,'rgba(255,255,255,0)');
 c.fillStyle=topG;c.fillRect(x,y,w,Math.min(44,h*.45));
 c.restore();
 poly(c,pts,null,'rgba(186,208,255,.22)',1.35);
 c.restore()
}
function teamName(k,short=false){
 const d=def();return (isFight()||d.n===1)?(short?athlete(k).name.split(' ').at(-1):athlete(k).name):(short?team(k).short:team(k).name)
}
function phase(){
 const p=project;
 let tag=cap(def().period)+' '+p.period+(p.periods>1?' / '+p.periods:'');
 if(def().type==='baseball')tag+='   '+(p.serve?'BAIXA':'ALTA');
 return tag
}
const nameOfMark=i=>[project.event,team(0).name,team(1).name,project.sponsor][i];
// Leitura segura de textos editáveis por template (project.sceneTexts[kind][field])
function stxt(kind,field,fallback){
 const v=project?.sceneTexts?.[kind]?.[field];
 return (typeof v==='string'&&v.trim())?v:fallback
}
// Extrude the silhouette on a regular grid. Opposite faces share a texture, silhouette edges define the side walls.
let emblems=[];
function emblem(i){
 const N=224,art=makeCanvas(N,N),c=art.getContext('2d',{willReadFrequently:true}),im=cached(project.marks[i]);
 let col=i===1||i===2?team(i-1).color:accent;
 if(im?.naturalWidth)fit(c,im,3,3,N-6,N-6);
 else{
  const tag=i===1||i===2?team(i-1).short:i===3?project.sponsor:project.event.trim().split(/\s+/).map(s=>/^\d+$/.test(s)?s:s[0]).join('').slice(0,5);
  if(i===1||i===2){
   poly(c,[[12,28],[112,7],[212,28],[199,143],[179,175],[112,216],[45,175],[25,143]],col);
   poly(c,[[25,38],[112,20],[199,38],[186,140],[166,167],[112,199],[58,167],[38,140]],grad(c,20,180,[[0,'#1c2a44'],[.55,'#0d1527'],[1,'#060a14']]),'rgba(255,255,255,.22)',1.5);
   poly(c,[[112,21],[198,39],[186,140],[165,167],[112,198]],'rgba(255,255,255,.07)');
   poly(c,[[28,39],[112,21],[196,39],[190,82],[34,82]],'rgba(255,255,255,.06)');
   big(c,tag,111,103,80,white,142);fill(c,78,153,68,6,col)
  }else{
   poly(c,[[7,57],[203,57],[217,76],[197,160],[15,160],[3,145]],grad(c,57,103,[[0,col],[1,'#4d34b8']]),'rgba(255,255,255,.28)',1.5);
   poly(c,[[14,62],[200,62],[208,74],[198,108],[12,108]],'rgba(255,255,255,.14)');
   big(c,tag||'AR',111,106,96,white,176);fill(c,40,170,143,7,col)
  }
 }
 const pix=c.getImageData(0,0,N,N).data;
 const on=(x,y)=>x>=0&&y>=0&&x<N&&y<N&&pix[4*(y*N+x)+3]>95;
 let edges=[[],[],[],[]];
 for(let u=0;u<=N;u++){
  let mark=[-1,-1,-1,-1];
  for(let v=0;v<=N;v++){
   let left=on(u-1,v),right=on(u,v),top=on(v,u-1),bottom=on(v,u);
   let active=[left&&!right,!left&&right,top&&!bottom,!top&&bottom];
   for(let j=0;j<4;j++){
    if(active[j]&&mark[j]<0)mark[j]=v;
    if(!active[j]&&mark[j]>=0){
     const m=mark[j];edges[j].push(j<2?[u,m,u,v]:[m,u,v,u]);mark[j]=-1
    }
   }
  }
 }
 const rear=makeCanvas(N,N),b=rear.getContext('2d');
 // Pré-assamento metálico da face traseira (Brushed Titanium Backplate + relevo sutil): custo zero por quadro!
 b.drawImage(art,0,0);b.globalCompositeOperation='source-in';
 const rg=b.createLinearGradient(0,0,N,N);
 rg.addColorStop(0,'#526480');rg.addColorStop(.32,'#263246');rg.addColorStop(.68,'#3a4a66');rg.addColorStop(1,'#182234');
 b.fillStyle=rg;b.fillRect(0,0,N,N);
 // Textura escovada leve horizontal (só no bake inicial)
 b.globalCompositeOperation='source-atop';
 b.fillStyle='rgba(255,255,255,.045)';
 for(let y=2;y<N;y+=4)b.fillRect(0,y,N,1);
 b.globalAlpha=.22;b.drawImage(art,0,0);b.globalAlpha=1;
 // Pré-assa um mapa especular metálico para varredura rápida durante rotação 3D
 const sheen=makeCanvas(N,N),sh=sheen.getContext('2d');
 sh.drawImage(art,0,0);sh.globalCompositeOperation='source-in';
 const sg=sh.createLinearGradient(0,0,N,N);
 sg.addColorStop(0,'rgba(255,255,255,0)');sg.addColorStop(.38,'rgba(255,255,255,.02)');
 sg.addColorStop(.5,'rgba(255,255,255,.55)');sg.addColorStop(.62,'rgba(255,255,255,.02)');sg.addColorStop(1,'rgba(255,255,255,0)');
 sh.fillStyle=sg;sh.fillRect(0,0,N,N);
 let minX=N,minY=N,maxX=0,maxY=0;
 for(let row=0;row<N;row++)for(let col=0;col<N;col++)if(on(col,row)){
  minX=Math.min(minX,col);maxX=Math.max(maxX,col+1);minY=Math.min(minY,row);maxY=Math.max(maxY,row+1)
 }
 const scale=440/N,crop={x:scale*((minX+maxX-N)/2),y:scale*((minY+maxY-N)/2),w:scale*Math.max(4,maxX-minX),h:scale*Math.max(4,maxY-minY)};
 return {art,rear,sheen,edges,col,N,crop}
}
function relief(c,i,x,y,size,degrees,depth,tiltDeg=0){
 const {art,rear,sheen,edges,N,col}=emblems[i];
 // Suporte real a giro 360° contínuo + iluminação PBR leve (key + rim light + chanfro frontal):
 let deg=((degrees%360)+540)%360-180;
 const backSide=Math.abs(deg)>90;
 if(backSide)deg=deg>0?deg-180:deg+180;
 const angle=deg*PI/180,beta=-.105+clamp(tiltDeg,-55,55)*PI/180*.42,sx=cos(angle),sy=sin(angle)*sin(beta),cy=cos(beta);
 const dz=depth*N/440,dx=-dz*sin(angle),dy=dz*cos(angle)*-sin(beta);
 const keyDot=clamp(.58+.42*cos(angle-.42),0.2,1); // Direcionalidade de luz de estúdio
 c.save();c.translate(x,y);c.scale(size/N,size/N);
 const projectPoint=(u,v)=>[(u-N/2)*sx,(v-N/2)*cy+(u-N/2)*sy];
 const [l,top]=projectPoint(0,0);
 const frontImg=backSide?rear:art,backImg=backSide?art:rear;
 // Sombra de oclusão traseira projetada
 c.save();c.transform(sx,sy,0,cy,l+dx,top+dy);c.drawImage(backImg,0,0);c.restore();
 if(depth>0){
  // Intensidade dinâmica da borda conforme o ângulo em relação à luz de estádio
  const rimLit=Math.abs(sin(angle));
  for(const j of [dx>0?0:1,dy>0?2:3]){
   c.beginPath();
   for(const [u,v,a,b] of edges[j]){
    const [x1,y1]=projectPoint(u,v),[x2,y2]=projectPoint(a,b);
    c.moveTo(x1,y1);c.lineTo(x2,y2);c.lineTo(x2+dx,y2+dy);c.lineTo(x1+dx,y1+dy);c.closePath()
   }
   c.fillStyle=j<2
    ? grad(c,-110,220,[[0,'#b8d0ec'],[.18,steel],[.42,'#283447'],[.72,col],[1,'#141c2b']])
    : '#53627a';
   c.fill();
   // Borda chanfrada iluminada (bevel spec highlight) no canto frontal
   if(j<2&&rimLit>.08){
    c.strokeStyle=`rgba(235,246,255,${(.22+.45*rimLit).toFixed(2)})`;
    c.lineWidth=1.1;c.stroke()
   }
  }
 }
 c.transform(sx,sy,0,cy,l,top);
 c.drawImage(frontImg,0,0);
 // Specular sheen dinâmico que desliza conforme o objeto gira (zero custo extra de GPU!)
 if(sheen){
  const spec=clamp(.08+.48*Math.pow(Math.max(0,cos(angle*1.4-.35)),3),0,.55);
  if(spec>.03){
   c.globalAlpha*=spec*(backSide?.7:1);
   c.globalCompositeOperation='lighter';
   c.drawImage(sheen,0,0);
  }
 }
 // Escurecimento sutil em ângulo rasante (Fresnel/Lambert realista)
 if(keyDot<.94){
  c.globalCompositeOperation='source-atop';
  c.globalAlpha=clamp((1-keyDot)*.42,0,.35);
  c.fillStyle='#040814';
  c.fillRect(0,0,N,N);
 }
 c.restore()
}
function header(c,title,sub,compact=false){
 let w=compact?490:760,x=(1280-w)/2;
 panel(c,x,40,w,76,'#09111bf2',14);
 c.save();c.shadowColor=accent;c.shadowBlur=14;fill(c,x+28,40,w-56,4,accent);c.restore();
 if(sub){big(c,title,640,67,39,white,w-54);txt(c,sub,640,98,14,accent,w-66)}
 else big(c,title,640,78,43,white,w-46)
}
function band(c,line,label){
 panel(c,325,574,630,88,'#08101aee',14);
 c.save();c.shadowColor=accent;c.shadowBlur=12;fill(c,355,658,570,4,accent);c.restore();
 big(c,line,640,602,43,white,560);txt(c,label,640,641,16,accent,560)
}
function photoPanel(c,a,k,x,y,w,h,small=false){
 let shape=[[x+24,y],[x+w,y],[x+w,y+h-25],[x+w-25,y+h],[x,y+h],[x,y+24]],col=team(k).color;
 c.save();poly(c,shape,'#0b1421');c.clip();drawPhoto(c,a,x,y,w,h);
 fill(c,x,y,w,h,grad(c,y,h,[[0,'#0207100a'],[.51,'#02071000'],[.83,'#060a12eb'],[1,'#080d18']]));
 fill(c,x,y,w,6,col);fill(c,x,y+h-9,w,9,col);
 big(c,a.name,x+w/2,y+h-87,small?48:64,white,w-35);
 txt(c,[a.country,isFight()?a.record:a.role].filter(Boolean).join('    /    '),x+w/2,y+h-40,18,col,w-30);
 c.restore();poly(c,shape,null,'#ffffff55',1.7)
}
function record(c,k,x){
 const a=athlete(k);big(c,a.name,x,490,52,white,320);txt(c,a.country,x,535,21,team(k).color,245)
}
function analysisPanel(c,isStats){
 const p=project,A=athlete(0),B=athlete(1),fight=isFight();
 const kind=isStats?'tapeStats':'tape';
 header(c,stxt(kind,'title',fight?'Frente a frente':p.event),stxt(kind,'sub',p.subtitle));
 photoPanel(c,A,0,53,152,306,409,true);photoPanel(c,B,1,921,152,306,409,true);
 const rows=fight||!isStats?[['Idade',A.age,B.age],['Altura · cm',A.height,B.height],['Peso · kg',A.weight,B.weight],...(fight?[['Alcance · cm',A.reach,B.reach],['Cartel',A.record,B.record]]:[['País',A.country,B.country],['Posição',A.role,B.role]])]:
 def().stats.map((v,j)=>[v,A.stats[j],B.stats[j]]);
 panel(c,376,168,528,382,'#080e19ed');
 let step=340/rows.length;
 rows.forEach(([label,a,b],j)=>{let cy=188+step*(j+.5);
  if(j)fill(c,403,cy-step/2,472,1,'#ffffff33');
  big(c,a||'—',459,cy,46,white,117);txt(c,label,640,cy,18,accent,206);big(c,b||'—',821,cy,46,white,117)
 });
 txt(c,stxt(kind,'footer',fight?p.event:[teamName(0),teamName(1)].join('    ×    ')),640,606,20,white,980)
}
function listPanel(c,type){
 const p=project,k=p.side,s=team(k),fight=type==='card',rank=type==='rank',rows=fight?Math.max(team(0).list.length,team(1).list.length):s.list.length;
 const count=fight?5:rank?8:Math.min(def().n,15),begin=fight||rank?Math.floor(s.active/count)*count:0;
 const defTitle=fight?'Card de lutas':rank?p.event:s.name;
 const defSub=fight?p.event:rank?phase():(def().label+'   /   '+(def().id==='futebol'?p.formation:'Titulares'));
 header(c,stxt(type,'title',defTitle),stxt(type,'sub',defSub));
 let end=Math.min(rows,begin+count);
 if(fight){
  for(let ix=begin;ix<end;ix++){
   const a=team(0).list[ix],b=team(1).list[ix],y=143+(ix-begin)*97;
   panel(c,144,y,992,84,'#080e19ee');fill(c,144,y+13,5,71,team(0).color);fill(c,1131,y,5,71,team(1).color);
   if(a)drawPhoto(c,a,154,y+3,71,78);if(b)drawPhoto(c,b,1054,y+3,71,78);
   big(c,a?.name||'A definir',405,y+39,42,white,326);big(c,b?.name||'A definir',875,y+39,42,white,326);
   big(c,'VS',640,y+39,41,accent)
  }
 }else if(rank){
  panel(c,133,135,1014,510,'#080e19ef');
  ['Pos.','Atleta',...def().stats].forEach((v,j)=>txt(c,v,[196,411,680,858,1040][j],165,17,accent,155));
  for(let i=begin;i<end;i++){
   const a=s.list[i],y=213+(i-begin)*55;
   if(i===s.active)fill(c,145,y-24,982,49,accent+'2b');
   big(c,i+1,196,y-1,33,accent);drawPhoto(c,a,247,y-22,40,44);big(c,a.name,307,y-1,31,white,270,'left');
   a.stats.forEach((v,j)=>txt(c,v,[680,858,1040][j],y,19,white,162))
  }
 }else{
  const n=end,formation=def().id==='futebol'?[1,...p.formation.split('-').map(Number)]:n===15?[5,5,5]:n===11?[5,3,3]:n===9?[3,3,3]:n===8?[4,4]:n===10?[5,5]:n>11?[5,5,n-10]:n===7?[1,3,3]:n===6?[3,3]:n===5?[1,2,2]:n===3?[3]:[n];
  poly(c,[[213,143],[1067,143],[1212,655],[68,655]],'#07192deb','#a6bedaaa',2);
  poly(c,[[153,352],[1126,352]],null,'#ffffff40',2);
  c.beginPath();c.ellipse(640,352,104,45,0,0,Math.PI*2);c.strokeStyle='#ffffff44';c.stroke();
  let idx=0;const dense=formation.length>=5;
  formation.forEach((num,line)=>{
   const y=595-line*(398/Math.max(1,formation.length-1)),Y=formation.length===1?370:y;
   let width=Math.min(1070-(595-Y)*.41,num*222);
   for(let j=0;j<num&&idx<end;j++){
    const a=s.list[idx++],x=640+((j+.5)/num-.5)*width,ww=Math.min(210,width/num-9);
    c.save();if(dense){c.translate(x,Y);c.scale(.85,.85);c.translate(-x,-Y)}c.beginPath();c.arc(x,Y-21,37,0,2*PI);c.clip();fill(c,x-37,Y-58,74,74,black);drawPhoto(c,a,x-37,Y-58,74,82);c.strokeStyle=s.color;c.lineWidth=4;c.stroke();c.restore();
    panel(c,x-ww/2,Y+11,ww,39,black,6);
    big(c,a.n+'  '+a.name,x,Y+29,26,white,ww-10)
   }
  })
 }
}
function points(k){
 const p=project,a=team(k).score;
 if(def().type==='tennis'&&!p.tie)return ['0','15','30','40','AD'][a]??a;
 return a
}
function secondary(k){
 const p=project,s=team(k);
 switch(def().type){
 case 'sets':return s.sets+' SETS'+(k===p.serve?'   • SAQUE':'');
 case 'tennis':return s.sets+' SETS   '+s.games+' GAMES'+(k===p.serve?'  •':'');
 case 'baseball':return k===p.serve?'REBATE':'DEFENDE';
 case 'fight':return athlete(k).record;
 default:return s.short
 }
}
function boardTemplate(c,live){
 const p=project,d=def(),isBall=d.type==='baseball',fight=isFight(),rank=isRank();
 const kind=live?'live':'board';
 let extra=isBall?('B '+p.balls+'    S '+p.strikes+'    O '+p.outs+'     '+p.bases.map((b,i)=>b?String(i+1):'–').join('  ')):d.type==='gridiron'?(p.down+'ª DESCIDA   /   '+p.yards+' JARDAS'):p.subtitle;
 const stageTag=stxt(kind,'phase',phase());
 const extraTxt=stxt(kind,'sub',extra);
 if(live){
  if(rank){
   panel(c,52,51,370,258,'#090e1bf5');fill(c,52,51,370,4,accent);
   big(c,stageTag,74,81,29,accent,180,'left');big(c,clockText(p.clock),343,81,34,white,116);
   team(0).list.slice(0,4).forEach((a,j)=>{const y=132+46*j;big(c,j+1,80,y,28,accent);txt(c,a.name,106,y,17,white,157,'left');txt(c,a.stats[0],399,y,16,white,121,'right')});return
  }
  const y=fight?524:46,x=fight?262:48,w=fight?756:620;
  panel(c,x,y,w,118,'#090e19f5',12);
  for(let k=0;k<2;k++){
   const a=x+(k?w*.5:0),b=w*.5;
   c.save();c.shadowColor=team(k).color;c.shadowBlur=10;fill(c,a+(k?0:12),y,b-12,5,team(k).color);c.restore();
   fill(c,a+(k?b-6:0),y+10,6,68,team(k).color);
   // Célula de placar destacada
   fill(c,a+b-78,y+14,66,54,'rgba(255,255,255,.07)');
   big(c,teamName(k,true),a+22,y+37,35,white,b-114,'left');
   big(c,points(k),a+b-45,y+41,44,white,62);
   txt(c,secondary(k),a+22,y+67,13,team(k).color,b-110,'left')
  }
  fill(c,x+w*.5-1,y+14,2,62,'rgba(255,255,255,.14)');
  fill(c,x+1,y+82,w-2,35,'rgba(7,12,24,.94)');
  fill(c,x+1,y+82,w-2,1,'rgba(255,255,255,.12)');
  big(c,stageTag,x+18,y+99,22,accent,152,'left');
  txt(c,extraTxt,x+w/2+10,y+100,14,'#cbd5e1',w-316);
  big(c,clockText(p.clock),x+w-18,y+99,26,white,118,'right')
 }else{
  header(c,stxt('board','title',p.event),extraTxt);panel(c,76,198,1128,312,'#08101bed',22);
  [0,1].forEach(k=>{
   const gx=k?650:96;
   const wash=c.createLinearGradient(gx,200,gx+(k?530:0),500);
   wash.addColorStop(0,k?'rgba(0,0,0,0)':team(k).color+'22');
   wash.addColorStop(1,k?team(k).color+'22':'rgba(0,0,0,0)');
   fill(c,gx,202,530,304,wash);
   c.save();c.shadowColor=team(k).color;c.shadowBlur=12;fill(c,98+k*555,198,529,5,team(k).color);c.restore();
   let x=k?980:300;
   big(c,teamName(k),x,356,58,white,358);txt(c,secondary(k),x,419,20,team(k).color,365)
  });
  panel(c,474,260,332,170,grad(c,260,170,[[0,accent],[1,'#4c33b8']]),14);
  big(c,points(0)+'  ×  '+points(1),640,342,96,white,298);
  band(c,stageTag,stxt('board','bandSub',clockText(p.clock)))
 }
}
function paintTemplate(c,kind){
 const p=project,k=p.side,a=selected(),d=def(),fight=isFight();
 switch(kind){
 case 'faceoff':{
  // Opposite color lanes, two independently editable fighter panels and a central title.
  for(let i of [0,1]){
   const x=i?751:89,col=team(i).color;
   c.save();c.shadowColor=col+'88';c.shadowBlur=35;
   poly(c,[[x+22,120],[x+444,120],[x+444,563],[x+421,586],[x,586],[x,142]],'#070e19');c.restore();
   photoPanel(c,athlete(i),i,x,120,440,467);
   for(let j=0;j<3;j++){const u=x+(i?357:19)+j*20;poly(c,[[u,143],[u+12,143],[u+5,162],[u-7,162]],col)}
  }
  panel(c,387,45,506,67,black,14);big(c,stxt('faceoff','title',p.event),640,74,43,accent,472);
  poly(c,[[640,211],[724,270],[708,399],[640,444],[572,399],[556,270]],'#111927eb',accent,2);
  big(c,stxt('faceoff','vs','VS'),637,316,102,white,130);txt(c,stxt('faceoff','tag',d.label),640,382,18,accent,106);
  panel(c,290,590,700,67,black);txt(c,stxt('faceoff','sub',p.subtitle),640,622,23,accent,648);
  break
 }
 case 'tape':case 'tapeStats':analysisPanel(c,kind==='tapeStats');break;
 case 'card':case 'rank':case 'lineup':listPanel(c,kind);break;
 case 'round':
  header(c,stxt('round','title',p.event),stxt('round','sub',p.subtitle));panel(c,369,173,542,351,'#060c16f2',28);
  txt(c,stxt('round','periodLbl',d.period),640,227,34,accent);big(c,p.period,640,347,190,white,409);txt(c,stxt('round','ofLbl','DE  '+p.periods),640,474,24,steel);band(c,clockText(p.clock),stxt('round','bandSub',d.label));break;
 case 'lower':{
  panel(c,140,504,868,128,'#080e1af5',16);
  c.save();c.shadowColor=team(k).color;c.shadowBlur=12;fill(c,166,504,818,5,team(k).color);c.restore();
  fill(c,140,520,7,96,team(k).color);
  const incident=isSoccer(p.sport)?p.incident:0,col=incident===3?'#ef3946':incident===2?'#f8c92e':accent;
  const next=team(k).list[p.subIn];
  const badge=stxt('lower','badge',incident?incidents[incident]:'');
  if(badge){
   panel(c,243,450,334,52,col,10);big(c,badge,263,475,34,incident===2?black:white,294,'left')
  }
  c.save();c.shadowColor='rgba(0,0,0,.6)';c.shadowBlur=18;drawPhoto(c,a,74,456,150,180);c.restore();
  c.strokeStyle=team(k).color;c.lineWidth=3;c.strokeRect(74,456,150,180);
  const defMain=(fight?'':incident===4?'SAI    '+a.n+'   ':a.n+'   ')+a.name;
  big(c,stxt('lower','title',defMain),253,548,52,white,612,'left');
  const defLow=incident===4&&next&&next!==a?'ENTRA    '+next.n+'   '+next.name:[fight?a.record:a.role,a.country,fight?a.role:team(k).name].filter(Boolean).join('   •   ');
  txt(c,stxt('lower','sub',defLow),253,600,17,accent,624,'left');break
 }
 case 'profile':case 'single':{
  photoPanel(c,a,k,128,122,377,480);
  panel(c,514,196,655,332,'#07101df5',22);fill(c,540,196,608,4,accent);
  txt(c,stxt(kind,'title',kind==='profile'?'Cartel profissional':p.event),555,241,22,accent,565,'left');
  big(c,stxt(kind,'name',a.name),551,315,77,white,566,'left');fill(c,553,375,572,1,'#ffffff66');
  let labels=kind==='profile'?['Vitórias','Derrotas','Empates']:d.stats,nums=kind==='profile'?a.record.split(/[-/–]/):a.stats;
  labels.forEach((v,j)=>{big(c,nums[j]||'—',646+193*j,423,50,white,173);txt(c,v,646+193*j,483,16,accent,176)});
  break
 }
 case 'result':{
  const win=isRank()?0:p.winner,W=isRank()?team(0).list[0]:athlete(win);
  if(fight||isRank()||d.n===1){
   photoPanel(c,W,win,135,110,377,482);
   panel(c,519,200,638,340,'#0a0e15f7',21);fill(c,540,200,602,5,gold);txt(c,stxt('result','badge','Vencedor'),831,260,32,gold);
   big(c,W.name,832,354,85,white,558);txt(c,isRank()?W.stats[0]:p.result,832,452,24,accent,549);
  }else{
   header(c,stxt('result','title',p.event),stxt('result','sub',p.result));panel(c,90,183,1100,351,'#080e18ef');
   let sets=['sets','tennis'].includes(d.type);
   big(c,team(0).name,310,372,56,white,365);big(c,team(1).name,970,372,56,white,365);
   big(c,team(0)[sets?'sets':'score']+' × '+team(1)[sets?'sets':'score'],640,363,102,accent,245);txt(c,stxt('result','footer',sets?'SETS':d.label),640,465,18,steel,400)
  }break
 }
 case 'versus':{
  header(c,stxt('versus','title',p.event),stxt('versus','sub',p.subtitle));
  // Medalhão central VS com brilho radial broadcast
  c.save();
  const vg=c.createRadialGradient(640,340,12,640,340,94);
  vg.addColorStop(0,accent+'55');vg.addColorStop(1,'rgba(0,0,0,0)');
  c.fillStyle=vg;c.beginPath();c.arc(640,340,94,0,PI*2);c.fill();
  poly(c,[[640,276],[702,312],[702,374],[640,410],[578,374],[578,312]],'rgba(10,15,28,.92)',accent,2.5);
  big(c,stxt('versus','vs','VS'),640,344,74,white,96);
  c.restore();
  for(let i=0;i<2;i++){
   const x=i?936:344,col=team(i).color;
   panel(c,x-216,474,432,104,'#070e19ed',16);
   c.save();c.shadowColor=col;c.shadowBlur=14;fill(c,x-194,474,388,5,col);c.restore();
   fill(c,i?x+209:x-216,492,7,68,col);
   big(c,teamName(i),x,522,52,white,378);
   txt(c,team(i).short,x,558,13,col,240)
  }
  break
 }
 case 'board':case 'live':boardTemplate(c,kind==='live');break;
 case 'pitchCrest':case 'logo':break
 }
}
// Projeção em perspectiva deitada no gramado: escudo(s) 3D com sombra suave, anel de giz e placar opcional.
function drawPitchCrest(c,t,entry,mini,v){
 const p=project,mode=p.pitchMode||'both',showGoals=p.pitchGoals!==false;
 const is3d=v?.renderMode!=='2d';
 const u=clamp(entry/.55,0,1),ease=1-(1-u)**3;
 const tilt=is3d?clamp((mini?.47:.45)+((v?.tilt||0)*0.0085),0.2,0.95):1,cy=mini?410:(is3d?438:385);
 const drawOne=(k,cx,sc,tiltX)=>{
  const s=team(k),emb=emblems[k+1];if(!emb)return;
  const col=s.color||accent,sz=250*sc*(.88+.12*ease)*(is3d?1:.88);
  const tX=is3d?tiltX:0;
  c.save();
  c.translate(cx,cy+(1-ease)*36);
  // Sombra difusa assentada na grama (ou suave no plano 2D)
  if(is3d){
   c.save();c.scale(1.18,tilt*.92);
   const sh=c.createRadialGradient(0,18,sz*.1,0,18,sz*.78);
   sh.addColorStop(0,'rgba(0,0,0,.68)');sh.addColorStop(.55,'rgba(0,0,0,.32)');sh.addColorStop(1,'rgba(0,0,0,0)');
   c.fillStyle=sh;c.beginPath();c.arc(0,18,sz*.78,0,PI*2);c.fill();
   c.restore();
  }
  // Anel tático (perspectiva no 3D ou reto no 2D)
  c.save();c.scale(is3d?1.06:1,is3d?tilt*.88:1);
  c.beginPath();c.arc(0,0,sz*.64,0,PI*2);
  c.fillStyle='rgba(6,12,24,.34)';c.fill();
  c.lineWidth=4;c.strokeStyle=col+'bb';c.stroke();
  c.beginPath();c.arc(0,0,sz*.72,t*.6+k*PI,t*.6+k*PI+PI*1.15);
  c.lineWidth=2.5;c.strokeStyle='#ffffffaa';c.stroke();
  c.restore();
  // Escudo (deitado no gramado em 3D ou reto frontal em 2D)
  c.save();
  if(is3d){
   c.transform(1,tX*.12,tX*-.32,tilt,0,0);
   for(let layer=6;layer>=1;layer--){
    c.save();c.translate(0,layer*3.2);c.globalAlpha=.26;c.drawImage(emb.rear,-sz/2,-sz/2,sz,sz);c.restore();
   }
  }
  c.drawImage(emb.art,-sz/2,-sz/2,sz,sz);
  // Reflexo especular animado
  if(p.motion&&!mini){
   const gx=((t*0.35+k*0.4)%1.8-.4)*sz;
   c.save();c.beginPath();c.rect(-sz/2,-sz/2,sz,sz);c.clip();
   const sp=c.createLinearGradient(gx-48,-sz/2,gx+48,sz/2);
   sp.addColorStop(0,'rgba(255,255,255,0)');sp.addColorStop(.5,'rgba(255,255,255,.26)');sp.addColorStop(1,'rgba(255,255,255,0)');
   c.fillStyle=sp;c.fillRect(-sz/2,-sz/2,sz,sz);c.restore();
  }
  c.restore();
  // Faixa de nome (e número de gols opcional)
  const badgeY=is3d?(sz*tilt*.68+22):(sz*.64+24);
  c.save();
  c.transform(1,0,is3d?(tX*-.18):0,is3d?.78:1,0,badgeY);
  const label=showGoals?String(s.name).toUpperCase():String(s.name).toUpperCase();
  const bw=Math.max(170,Math.min(300,label.length*16+54));
  poly(c,[[-bw/2+10,-22],[bw/2,-22],[bw/2-10,22],[-bw/2,22]],'rgba(7,12,22,.88)',col,2.5);
  big(c,label,0,1,28,white,bw-28);
  c.restore();
  if(showGoals){
   const gx=mode==='both'?(k===0?sz*.56:-sz*.56):sz*.62;
   c.save();
   c.translate(gx,-14);
   if(is3d)c.transform(1,tX*.08,tX*-.22,.66,0,0);
   c.shadowColor='rgba(0,0,0,.85)';c.shadowBlur=18;c.shadowOffsetY=6;
   big(c,String(points(k)),0,0,mode==='both'?142:176,white,180);
   c.shadowBlur=0;c.shadowOffsetY=0;
   c.lineWidth=4;c.strokeStyle=col;c.font='142px Esporte';
   if(mode!=='both')c.font='176px Esporte';
   c.textAlign='center';c.textBaseline='middle';
   c.strokeText(String(points(k)),0,0);
   c.restore();
  }
  c.restore();
 };
 if(mode==='home')drawOne(0,640,1.24,0);
 else if(mode==='away')drawOne(1,640,1.24,0);
 else{
  drawOne(0,395,.96,-.22);
  drawOne(1,885,.96,.22);
  // Linha central de giz / VS
  c.save();
  c.translate(640,cy);
  c.transform(1,0,0,is3d?tilt*.92:1,0,0);
  c.fillStyle='rgba(255,255,255,.32)';c.fillRect(-2,-145,4,290);
  c.beginPath();c.arc(0,0,showGoals?34:40,0,PI*2);
  c.fillStyle='rgba(8,14,26,.88)';c.fill();c.lineWidth=3;c.strokeStyle=accent;c.stroke();
  big(c,showGoals?'×':'VS',0,2,showGoals?46:34,white,70);
  c.restore();
 }
}
let stack,artKind,artCache;
function cardPlayers(kind){
 const s=team(project.side),total=s.list.length;
 if(kind==='leaders')return [1,0,2].filter(i=>i<total).map(i=>({...s.list[i],n:String(i+1),role:s.list[i].stats[0]}));
 const i=Math.floor(s.active/5)*5;
 return s.list.slice(i,i+5)
}
// Renderizador declarativo para templates JSON criados por IAs ou operadores (TEMPLATE-SCHEMA.json).
function resolveToken(val){
 if(val==='$accent')return accent;
 if(val==='$team0')return team(0).color||accent;
 if(val==='$team1')return team(1).color||accent;
 if(val==='$white')return white;
 if(val==='$black')return black;
 return val||accent
}
function bindText(str){
 const p=project,pl=selected()||{};
 const map={
  'event':p.event,'subtitle':p.subtitle,'sponsor':p.sponsor,'result':p.result,
  'clock':clockText(p.clock),'period':p.period,'periods':p.periods,
  'team0.name':team(0).name,'team0.short':team(0).short,'team0.score':points(0),
  'team1.name':team(1).name,'team1.short':team(1).short,'team1.score':points(1),
  'player.name':pl.name||'','player.n':pl.n||'','player.role':pl.role||'','player.country':pl.country||'',
  'player.stats.0':pl.stats?.[0]||'','player.stats.1':pl.stats?.[1]||'','player.stats.2':pl.stats?.[2]||''
 };
 return String(str??'').replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g,(_,k)=>map[k]??'')
}
function drawCustomTemplate(c,tpl){
 if(!tpl||!Array.isArray(tpl.layers))return;
 for(const ly of tpl.layers){
  if(!ly||typeof ly!=='object')continue;
  c.save();
  if(Number.isFinite(+ly.alpha))c.globalAlpha=clamp(+ly.alpha,0,1);
  if(ly.tilt){c.translate(ly.x,ly.y);c.transform(1,0,0,Math.max(.2,Math.cos(+ly.tilt*PI/180)),0,0);c.translate(-ly.x,-ly.y)}
  const f=ly.fill?resolveToken(ly.fill):null,st=ly.stroke?resolveToken(ly.stroke):null;
  if(ly.type==='rect'){
   if(f){c.fillStyle=f;c.fillRect(ly.x,ly.y,ly.w||100,ly.h||10)}
   if(st){c.strokeStyle=st;c.lineWidth=+ly.lineWidth||2;c.strokeRect(ly.x,ly.y,ly.w||100,ly.h||10)}
  }else if(ly.type==='panel'){
   panel(c,ly.x,ly.y,ly.w||300,ly.h||90,f||black,Number.isFinite(+ly.cut)?+ly.cut:14);
   if(st){poly(c,[[ly.x+(ly.cut??14),ly.y],[ly.x+(ly.w||300),ly.y],[ly.x+(ly.w||300),ly.y+(ly.h||90)-(ly.cut??14)],[ly.x+(ly.w||300)-(ly.cut??14),ly.y+(ly.h||90)],[ly.x,ly.y+(ly.h||90)],[ly.x,ly.y+(ly.cut??14)]],null,st,+ly.lineWidth||2)}
  }else if(ly.type==='text'){
   const msg=bindText(ly.text),fs=+ly.fontSize||36,face=ly.font==='Inter'?'Inter':'Esporte',al=ly.align||'center',mw=+ly.maxWidth||1000;
   if(ly.shadow){c.shadowColor='rgba(0,0,0,.75)';c.shadowBlur=12;c.shadowOffsetY=4}
   text2(c,ly.uppercase===false?msg:cap(msg),ly.x,ly.y,fs,f||white,al,mw,face)
  }else if(ly.type==='crest'){
   const emb=emblems[(+ly.side===1?1:0)+1];
   if(emb){const sz=+ly.size||120;if(ly.shadow){c.shadowColor='rgba(0,0,0,.65)';c.shadowBlur=14;c.shadowOffsetY=5}fit(c,emb.art,ly.x-sz/2,ly.y-sz/2,sz,sz)}
  }else if(ly.type==='photo'){
   const a=athlete(ly.side===1?1:ly.side===0?0:project.side);
   if(a){drawPhoto(c,a,ly.x,ly.y,ly.w||140,ly.h||170)}
  }
  c.restore()
 }
}
// Pontos âncora exatos e modo padrão (2D para placares/GCs/tabelas; 3D para escudos, cards e palco)
const DIM_3D_KINDS=new Set(['logo','gallery','leaders','versus','faceoff','pitchCrest']);
const ANCHOR_PRESETS={
 auto:null,cc:[640,360],
 tl:[240,120],tc:[640,120],tr:[1040,120],
 cl:[240,360],cr:[1040,360],
 bl:[240,600],bc:[640,600],br:[1040,600]
};
function defaultDimFor(kind){
 const k=String(kind||'');
 if(DIM_3D_KINDS.has(k))return '3d';
 if(k.startsWith('custom:')){
  const id=k.slice(7),tpl=(typeof project!=='undefined'&&project?.customTemplates||[]).find(x=>x&&x.id===id);
  if(tpl?.layers?.some(l=>l&&((Number(l.tilt)||0)!==0||l.type==='crest'||l.type==='logo')))return '3d';
 }
 return '2d';
}
function computeAlphaBounds(canvas){
 if(!canvas?.width||!canvas?.height)return {x:160,y:120,w:960,h:480,cx:640,cy:360};
 try{
  const w=canvas.width,h=canvas.height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const d=ctx.getImageData(0,0,w,h).data;
  let minX=w,minY=h,maxX=0,maxY=0,hit=false;
  for(let y=0;y<h;y+=6)for(let x=0;x<w;x+=6){
   if(d[(y*w+x)*4+3]>24){
    if(x<minX)minX=x;if(x>maxX)maxX=x;
    if(y<minY)minY=y;if(y>maxY)maxY=y;
    hit=true;
   }
  }
  if(!hit)return {x:160,y:120,w:960,h:480,cx:640,cy:360};
  return {x:minX,y:minY,w:Math.max(40,maxX-minX),h:Math.max(30,maxY-minY),cx:Math.round((minX+maxX)/2),cy:Math.round((minY+maxY)/2)};
 }catch{return {x:160,y:120,w:960,h:480,cx:640,cy:360}}
}
function getArtBounds(kind,cache){
 if(kind==='logo'){
  const sz=440*(project?.logoSize||100)/100;
  return {x:640-sz/2,y:342-sz/2,w:sz,h:sz};
 }
 if(kind==='pitchCrest'){
  const m=project?.pitchMode||'both';
  if(m==='home'||m==='away')return {x:450,y:240,w:380,h:340};
  return {x:230,y:240,w:820,h:340};
 }
 if(kind==='gallery'||kind==='leaders'){
  const n=Math.max(1,(cache?.list?.length)||5);
  const w=Math.min(1160,n*276+60);
  return {x:640-w/2,y:145,w,h:425};
 }
 const b=cache?.bounds;
 if(kind==='versus'&&b){
  const x0=Math.min(b.x,203),y0=Math.min(b.y,161),x1=Math.max(b.x+b.w,1077),y1=Math.max(b.y+b.h,443);
  return {x:x0,y:y0,w:x1-x0,h:y1-y0};
 }
 return b?{x:b.x,y:b.y,w:b.w,h:b.h}:{x:160,y:120,w:960,h:480};
}
function resolveAnchor(kind,cache,preset='auto',customAx=640,customAy=360){
 if(preset==='custom'&&Number.isFinite(+customAx)&&Number.isFinite(+customAy))return [+customAx,+customAy];
 if(preset&&preset!=='auto'&&ANCHOR_PRESETS[preset])return ANCHOR_PRESETS[preset];
 if(kind==='live'){
  if(isRank())return [237,180];
  if(isFight())return [640,583];
  return [351,105];
 }
 if(kind==='lower')return [506,544];
 if(kind==='board')return [640,355];
 if(kind==='versus')return [640,340];
 if(kind==='faceoff')return [640,352];
 if(kind==='pitchCrest')return [640,438];
 if(kind==='logo')return [640,342];
 if(kind==='gallery'||kind==='leaders')return [640,360];
 return cache?.autoAnchor||[640,360];
}
function cacheFor(kind){
 let plane=makeCanvas(),c=plane.getContext('2d'),list=[];
 if(['gallery','leaders'].includes(kind)){
  players=cardPlayers(kind);list=players.map((a,i)=>cardTexture(i))
 }else if(String(kind).startsWith('custom:')){
  const id=String(kind).slice(7);
  const tpl=(project.customTemplates||[]).find(x=>x&&x.id===id);
  drawCustomTemplate(c,tpl)
 }else paintTemplate(c,kind);
 const bounds=computeAlphaBounds(plane);
 const autoAnchor=(['gallery','leaders','logo','pitchCrest'].includes(kind))?[640,360]:[bounds.cx,bounds.cy];
 return {plane,list,autoAnchor,bounds}
}
function rebuild(){
 artKind=vers()[which][0];artCache=cacheFor(artKind);cards=artCache.list
}
function drawScene(c,kind,cache,t,v,entry=2,fade=1,turn=0,mini=false){
 const gallery=['gallery','leaders'].includes(kind),p=project;
 const renderMode=(v?.renderMode==='2d'||v?.renderMode==='3d')?v.renderMode:defaultDimFor(kind);
 const is3d=renderMode==='3d';
 const [ax,ay]=resolveAnchor(kind,cache,v?.anchor||'auto',v?.ax,v?.ay);
 const artB=getArtBounds(kind,cache);
 const baseSf=Math.max(0.25,(v?.size||100)/100);
 const baseBox={
  x:ax+(v?.x||0)+(artB.x-ax)*baseSf,
  y:ay+(v?.y||0)+(artB.y-ay)*baseSf,
  w:Math.max(60,artB.w*baseSf),
  h:Math.max(36,artB.h*baseSf),
 };
 const sfx=!mini&&typeof window!=='undefined'?window.SportsFX:null;
 const nowMs=typeof performance!=='undefined'?performance.now():0;
 const et=sfx?sfx.entryTransform(entry,kind,nowMs,is3d,baseBox):{dx:0,dy:(1-(1-(1-clamp(entry/.48,0,1))**3))*Math.min(72,Math.max(22,baseBox.h*.24)),scale:.90+.10*(1-(1-clamp(entry/.48,0,1))**3),addYaw:0,addTilt:0,alpha:clamp(entry/.48*2,0,1),clipTop:0,glitchAmt:0};
 const liveYaw=is3d?((v.yaw||0)+et.addYaw):0;
 const liveTilt=is3d?((v.tilt||0)+et.addTilt):0;
 const v3={...v,ax,ay,renderMode,yaw:liveYaw,tilt:liveTilt,x:(v.x||0)+et.dx,y:(v.y||0)+et.dy,size:(v.size||100)*et.scale};
 const liveSf=Math.max(0.25,v3.size/100);
 const yawScale=is3d?Math.max(0.25,Math.abs(cos(liveYaw*PI/180+turn))):1;
 const bx=ax+v3.x+(artB.x-ax)*liveSf*yawScale,by=ay+v3.y+(artB.y-ay)*liveSf;
 const bw=Math.max(60,artB.w*liveSf*yawScale),bh=Math.max(36,artB.h*liveSf);
 const fxBox={x:bx,y:by,w:bw,h:bh,cx:bx+bw/2,cy:by+bh/2};

 c.clearRect(0,0,c.canvas.width,c.canvas.height);
 if(fade<=0)return;
 const u=clamp(entry/.48,0,1),ease=1-(1-u)**3;

 c.save();
 c.scale(c.canvas.width/1280,c.canvas.height/720);
 if(sfx)sfx.drawBack(c,t,entry,fade*et.alpha,accent,nowMs,fxBox);
 c.restore();

 if(gallery){
  c.save();
  if(et.clipTop>0.002){
   const kW=c.canvas.width/1280,kH=c.canvas.height/720;
   const rY=(fxBox.y-16+et.clipTop*(fxBox.h+32))*kH;
   c.beginPath();c.rect(Math.max(0,(fxBox.x-48)*kW),rY,(fxBox.w+96)*kW,c.canvas.height-rY+40);c.clip();
  }
  const prev=cards;cards=cache.list;renderGallery(c,kind,t,v3,entry,fade*et.alpha,is3d?turn:0);cards=prev;
  c.restore();
 }

 c.save();c.scale(c.canvas.width/1280,c.canvas.height/720);c.globalAlpha=fade*et.alpha;
 if(et.clipTop>0.002){
  const rY=fxBox.y-16+et.clipTop*(fxBox.h+32);
  c.beginPath();c.rect(Math.max(0,fxBox.x-48),rY,fxBox.w+96,720-rY+40);c.clip();
 }

 if(kind==='logo'&&!mini){
  const sf=v3.size/100;
  c.translate(ax+v3.x,ay+v3.y);
  c.scale(sf,sf);
  c.translate(-ax,-ay);
  if(typeof grassMode==='function'&&grassMode()){
   const size=440*p.logoSize/100;
   c.drawImage(emblems[p.logo].art,ax-size/2,ay-size/2,size,size)
  }else if(!is3d){
   relief(c,p.logo,ax,ay,440*p.logoSize/100,0,0,0);
  }else{
   // Iluminação de estúdio no piso (sombra de contato suave + brilho colorido proporcional ao logo, sem espelho invertido)
   const bob=(p.motion?sin(t*1.9)*6:0);
   const angle360=p.angle+(p.motion?sin(t*1.06)*23:0)+liveYaw+(1-ease)*-40;
   const szLogo=440*p.logoSize/100;
   const floorY=ay+szLogo*.54+16;
   const bounceCol=emblems[p.logo]?.col||accent;
   const shScale=1-clamp(bob/85,-.08,.12);
   c.save();c.translate(ax,floorY);c.scale(1,.14);
   const glowR=szLogo*.64*shScale;
   const ag=c.createRadialGradient(0,0,glowR*.08,0,0,glowR);
   ag.addColorStop(0,bounceCol+'38');ag.addColorStop(.52,bounceCol+'12');ag.addColorStop(1,'rgba(0,0,0,0)');
   fill(c,-glowR,-glowR,glowR*2,glowR*2,ag);
   const aoR=szLogo*.44*shScale;
   const g=c.createRadialGradient(0,0,0,0,0,aoR);
   g.addColorStop(0,'rgba(0,0,0,.66)');g.addColorStop(.55,'rgba(0,0,0,.26)');g.addColorStop(1,'rgba(0,0,0,0)');
   fill(c,-aoR,-aoR,aoR*2,aoR*2,g);
   c.restore();
   relief(c,p.logo,ax,ay+bob,szLogo,angle360,p.depth,liveTilt)
  }
 }else{
  c.translate(ax+v3.x,ay+v3.y);
  const sf=v3.size/100;
  if(is3d){
   const yawRad=liveYaw*PI/180+turn;
   const tiltRad=kind==='pitchCrest'?0:(clamp(liveTilt,-60,60)*PI/180);
   const cy=cos(yawRad),sx=Math.abs(cy)<.06?(cy<0?-.06:.06):cy;
   c.transform(sf*sx,sin(yawRad)*.13*sf,sin(tiltRad)*.24*sf,sf*Math.max(.34,cos(tiltRad)),0,0);
  }else{
   c.scale(sf,sf);
  }
  c.translate(-ax,-ay);
  if(!gallery){
   if(et.glitchAmt>0.06){
    const gOff=Math.max(5,Math.min(16,artB.w*.022))*et.glitchAmt;
    c.save();c.globalAlpha*=0.55;
    c.drawImage(cache.plane,-gOff,0);
    c.drawImage(cache.plane,gOff,3*et.glitchAmt);
    c.restore();
   }
   c.drawImage(cache.plane,0,0);
  }
  const angle=is3d?(p.angle+(p.motion?sin(t*1.06)*23:0)+liveYaw*.55+(1-ease)*-40):0;
  const depth=is3d?p.depth:0;
  const mark=(i,x,y,s,extra=0)=>relief(c,i,x,y,s,is3d?(angle+extra):0,depth,is3d?liveTilt:0);
  if(kind==='pitchCrest'){
   drawPitchCrest(c,t,entry,mini,v3)
  }else if(kind==='logo'){
   const bob=(is3d&&p.motion?sin(t*1.9)*6:0);
   if(is3d){
    c.save();c.translate(640,596);c.scale(1,.12);
    const g=c.createRadialGradient(0,0,0,0,0,287);g.addColorStop(0,'#000000b0');g.addColorStop(1,'#00000000');fill(c,-300,-300,600,600,g);c.restore();
   }
   mark(p.logo,640,344+bob,440*p.logoSize/100)
  }
  if(kind==='versus'){mark(1,344,302,282,is3d?11:0);mark(2,936,302,282,is3d?-9:0)}
  if(kind==='faceoff'&&p.marks[0])mark(0,640,505,121);
  if(kind==='lower')mark(p.side+1,927,566,90);
  if(kind==='board'||(kind==='result'&&def().n>1&&!isRank())){
   mark(1,301,kind==='board'?258:268,95);mark(2,979,kind==='board'?258:268,95)
  }
  if(p.bug&&kind!=='logo')mark(p.logo,1174,78,111);
 }
 c.restore();

 if(sfx){
  c.save();c.scale(c.canvas.width/1280,c.canvas.height/720);
  sfx.drawFront(c,t,entry,fade*et.alpha,accent,nowMs,fxBox);
  c.restore();
 }
}
function render3D(c,s,t,view,entry,fade,turn){if(artCache)drawScene(c,artKind,artCache,t,view,entry,fade,turn)}
function thumbs(){
 let items=vers();
 all('.tile canvas').forEach((el,j)=>{
  const kind=items[j][0],ctx=el.getContext('2d'),a=makeCanvas(352,198),tmp=cacheFor(kind);
  drawScene(a.getContext('2d'),kind,tmp,0,zero,2,1,0,true);
  ctx.drawImage(background(),0,0,el.width,el.height);fill(ctx,0,0,el.width,el.height,'#03071645');
  ctx.drawImage(a,0,0,el.width,el.height)
 })
}
function repaint(logos=false){
 if(logos||!emblems.length)emblems=[0,1,2,3].map(emblem);
 rebuild();thumbs()
}


'use strict';
// Homographies map pixel coordinates of the reference frame to those of the current frame.
const Motion=(()=>{
 const I=()=>[1,0,0,0,1,0,0,0,1];
 const map=(m,x,y)=>{const w=m[6]*x+m[7]*y+m[8];return [(m[0]*x+m[1]*y+m[2])/w,(m[3]*x+m[4]*y+m[5])/w]};
 function mul(a,b){
  const c=I();for(let r=0;r<9;r+=3)for(let j=0;j<3;j++)c[r+j]=a[r]*b[j]+a[r+1]*b[j+3]+a[r+2]*b[j+6];
  return c.map(v=>v/c[8])
 }
 function inv(m){
  const [a,b,c,d,e,f,g,h,i]=m;
  const q=[e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d];
  return q.map(t=>t/q[8])
 }
 const scale=s=>[s,0,0,0,s,0,0,0,1];
 const resized=(m,s)=>mul(scale(s),mul(m,scale(1/s)));
 function solve(A){
  const n=A.length;
  for(let j=0;j<n;j++){
   let k=j;for(let i=j+1;i<n;i++)if(Math.abs(A[i][j])>Math.abs(A[k][j]))k=i;
   if(Math.abs(A[k][j])<1e-9)return null;
   [A[k],A[j]]=[A[j],A[k]];
   const f=A[j][j];for(let t=j;t<=n;t++)A[j][t]/=f;
   for(let i=0;i<n;i++)if(i!==j){
    const g=A[i][j];for(let t=j;t<=n;t++)A[i][t]-=g*A[j][t]
   }
  }
  return A.map(row=>row[n])
 }
 // Hartley Isotropic Normalization (Hartley & Zisserman, MVG §4.4.4) + optional IRLS weights.
 // Garante bom condicionamento numérico mesmo em áreas pequenas (ROI) e reduz ruído em m[6]/m[7].
 function normTransform(pts,ox,oy){
  const n=pts.length;let cx=0,cy=0;
  for(const p of pts){cx+=p[ox];cy+=p[oy]}
  cx/=n;cy/=n;
  let dist=0;for(const p of pts)dist+=Math.hypot(p[ox]-cx,p[oy]-cy);
  dist/=n;
  if(dist<1e-6)return null;
  const s=Math.SQRT2/dist;
  return {T:[s,0,-s*cx,0,s,-s*cy,0,0,1],Ti:[1/s,0,cx,0,1/s,cy,0,0,1],cx,cy,s}
 }
 function homography(pairs,weights=null){
  if(pairs.length<4)return null;
  const ns=normTransform(pairs,0,1),nd=normTransform(pairs,2,3);
  if(!ns||!nd)return null;
  const A=Array.from({length:8},()=>new Float64Array(9));
  const add=(r,wt)=>{for(let i=0;i<8;i++)if(r[i]){const wr=wt*r[i];for(let j=0;j<9;j++)A[i][j]+=wr*r[j]}};
  for(let k=0;k<pairs.length;k++){
   const p=pairs[k];
   const x=(p[0]-ns.cx)*ns.s,y=(p[1]-ns.cy)*ns.s;
   const u=(p[2]-nd.cx)*nd.s,v=(p[3]-nd.cy)*nd.s;
   const wt=weights?weights[k]:1;
   if(wt<=0)continue;
   add([x,y,1,0,0,0,-x*u,-y*u,u],wt);
   add([0,0,0,x,y,1,-x*v,-y*v,v],wt)
  }
  const s=solve(A);
  if(!s)return null;
  return mul(nd.Ti,mul(s.concat(1),ns.T))
 }
 function similarity(pairs,weights=null){
  let wsum=0,x=0,y=0,u=0,v=0,N=pairs.length;
  for(let k=0;k<N;k++){
   const wt=weights?weights[k]:1;if(wt<=0)continue;
   const p=pairs[k];wsum+=wt;x+=wt*p[0];y+=wt*p[1];u+=wt*p[2];v+=wt*p[3]
  }
  if(wsum<1e-6)return null;
  x/=wsum;y/=wsum;u/=wsum;v/=wsum;
  let c=0,s=0,q=0;
  for(let k=0;k<N;k++){
   const wt=weights?weights[k]:1;if(wt<=0)continue;
   const p=pairs[k],a=p[0]-x,b=p[1]-y,f=p[2]-u,g=p[3]-v;
   c+=wt*(a*f+b*g);s+=wt*(a*g-b*f);q+=wt*(a*a+b*b)
  }
  if(q<1e-5)return null;c/=q;s/=q;return [c,-s,u-c*x+s*y,s,c,v-s*x-c*y,0,0,1]
 }
 function fit(pairs,w,h,perspective,coarse=false){
  const len=pairs.length;if(len<6)return null;
  let rnd=117,rand=()=>((rnd=Math.imul(rnd,1664525)+1013904223>>>0)/4294967296*len)|0;
  function score(m,tol){
   if(!m||!m.every(Number.isFinite))return null;
   let pts=[],sum=0,cost=0;
   const t2=tol*tol;
   for(let p of pairs){
    const [u,v]=map(m,p[0],p[1]),d=(u-p[2])**2+(v-p[3])**2;
    if(d<t2){pts.push(p);sum+=d;cost+=1-d/t2}
   }
   return {m,pts,cost,rms:Math.sqrt(sum/(pts.length||1))}
  }
  // Iteratively Reweighted Least Squares (Tukey/Cauchy): pontos com erro subpixel e alta NCC dominam a matriz.
  function refineIrls(model,best,radius,passes=2){
   let cur=best;
   for(let pass=0;pass<passes;pass++){
    if(!cur||cur.pts.length<6)return null;
    const weights=cur.pts.map(p=>{
     const [u,v]=map(cur.m,p[0],p[1]);
     const r2=(u-p[2])**2+(v-p[3])**2;
     const q=p[4]||1;
     return (q*q)/(1+r2/0.72)
    });
    const m=model(cur.pts,weights);
    const next=score(m,radius);
    if(!next||next.pts.length<6)break;
    cur=next
   }
   return cur
  }
  function estimate(useH,tries){
   let best=null,model=useH?homography:similarity;
   for(let t=0;t<tries;t++){
    const p=useH?[pairs[rand()],pairs[rand()],pairs[rand()],pairs[rand()]]:[pairs[rand()],pairs[rand()]];
    const r=score(model(p),coarse?6:1.8);
    if(r&&(!best||r.cost>best.cost))best=r;
    if(best?.cost>.972*len)break
   }
   for(const radius of coarse?[5.2,4.7]:[1.65,1.25]){
    if(!best||best.pts.length<6)return null;
    best=score(model(best.pts),radius)
   }
   if(!coarse&&best)best=refineIrls(model,best,1.2,2);
   return best
  }
  let best=estimate(false,42);
  // Histerese contra alternância quadro-a-quadro entre Similarity (4 DOF) e Perspective (8 DOF):
  // exige vantagem clara para entrar em perspectiva completa (elimina "bombeamento" no Logo 3D).
  const prevPersp=!!perspective;
  if(prevPersp&&len>=18&&(!best||best.rms>.44||best.pts.length<.84*len)){
   const alt=estimate(true,60);
   if(alt&&alt.pts.length>=18&&(!best||alt.cost>best.cost*1.22+2.2)){
    const a=alt.pts;
    const spread=[0,1].map(j=>Math.max(...a.map(p=>p[j]))-Math.min(...a.map(p=>p[j])));
    if(spread[0]>w*.36&&spread[1]>h*.28&&Math.abs(alt.m[6]*w)+Math.abs(alt.m[7]*h)<.32)best=alt
   }
  }
  if(!best||best.pts.length<Math.max(6,(coarse ? .20 : .40)*len))return null;
  const [a,b,c,d,e]=best.m,det=a*e-b*d;
  if(det<.25||det>4.5)return null;
  return best
 }
 function pyramid(gray,w,h){
  const levels=[{a:gray,w,h}];
  for(let l=1;l<=2;l++){
   const p=levels[l-1],W=p.w;w>>=1;h>>=1;
   const a=new Uint8Array(w*h);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(2*y)*W+2*x;a[y*w+x]=(p.a[i]+p.a[i+1]+p.a[i+W]+p.a[i+W+1]+2)>>2
   }
   levels.push({a,w,h})
  }return levels
 }
 function corners(level,box){
  const {a,w,h}=level,[x0,y0,x1,y1]=box;
  if(!(x1-x0>12&&y1-y0>12))return [];
  const bins=Array.from({length:60},()=>[]);
  const startX=Math.max(9,Math.ceil(x0)),startY=Math.max(9,Math.ceil(y0));
  for(let y=startY;y<Math.min(h-9,y1);y+=2)for(let x=startX;x<Math.min(w-9,x1);x+=2){
   let xx=0,yy=0,xy=0;
   for(let r=-2;r<=2;r++)for(let j=-2;j<=2;j++){
    const i=(y+r)*w+x+j,dx=a[i+1]-a[i-1],dy=a[i+w]-a[i-w];xx+=dx*dx;yy+=dy*dy;xy+=dx*dy
   }
   const q=xx+yy-Math.sqrt((xx-yy)**2+4*xy*xy);
   if(q<1850)continue;
   const col=Math.min(9,Math.floor(10*(x-x0)/(x1-x0))),row=Math.min(5,Math.floor(6*(y-y0)/(y1-y0)));
   const bin=bins[row*10+col];if(bin.length>=5&&bin[4].q>=q)continue;
   bin.push({x,y,q});bin.sort((i,j)=>j.q-i.q);if(bin.length>5)bin.pop()
  }
  const pts=[];
  for(let k=0;k<5;k++)for(const b of bins){
   if(!b[k])continue;const p=b[k];
   if(pts.length<84&&!pts.some(v=>(v.x-p.x)**2+(v.y-p.y)**2<81))pts.push(p)
  }return pts
 }
 const N=81;
 // A coarse patch search is a *seed*, never a pose on its own. Search only
 // the best spatially separated templates, then refine across all levels.
 // Choose landmarks inside the observed region, even for a small operator ROI.
 // The last accepted image provides the appearance at the current zoom and roll.
 // For recent frames keep only level 2. A rejected frame never replaces it.
 function landmarks(level,pts){
  const {a,w,h}=level,bins=new Array(32);
  let left=w,top=h,right=0,bottom=0;
  const samples=[];
  for(const pt of pts){
   const x=Math.round((pt[2]-1.5)/4),y=Math.round((pt[3]-1.5)/4);
   if(x<4||x>w-5||y<4||y>h-5)continue;
   left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
   samples.push([x,y])
  }
  for(const [x,y] of samples){
   const f=new Float32Array(25);let i=0,sum=0,ss=0;
   for(let j=-4;j<=4;j+=2)for(let k=-4;k<=4;k+=2)sum+=f[i++]=a[(y+j)*w+x+k];
   for(let k=0;k<25;k++){f[k]-=sum/25;ss+=f[k]*f[k]}
   if(ss<25*72)continue;
   const col=Math.floor(8*(x-left)/(right-left+1)),row=Math.floor(4*(y-top)/(bottom-top+1));
   const b=row*8+col;
   if(!bins[b]||ss>bins[b].ss)bins[b]={x,y,f,ss}
  }
  return bins.filter(Boolean)
 }
 // All templates use the same sampled stencil. Cache its inverse variance
 // once per target pixel, and reuse it across both searches after a cut.
 function patchWeights({a,w,h}){
  const weights=new Float32Array(w*h);
  for(let y=4;y<h-4;y++)for(let x=4;x<w-4;x++){
   let sum=0,sq=0;
   for(let j=(y-4)*w+x-4,r=0;r<5;r++,j+=2*w){
    for(let k=0;k<9;k+=2){const v=a[j+k];sum+=v;sq+=v*v}
   }
   const variance=sq-sum*sum/25;
   if(variance>=25*36)weights[y*w+x]=1/variance
  }
  return weights
 }
 function relocate(source,pyr,w,h,wide){
  const guides=source.guides??=landmarks(source.level,source.pts);
  if(guides.length<6)return null;
  const {a,w:W,h:H}=pyr[2],pairs=[],rx=wide?38:26,ry=wide?23:16;
  const weights=pyr[2].weights??=patchWeights(pyr[2]);
  for(const {x,y,f,ss} of guides){
   const x0=Math.max(4,x-rx),x1=Math.min(W-5,x+rx),y0=Math.max(4,y-ry),y1=Math.min(H-5,y+ry);
   let best=.77*.77,second=0,bx=-1,by=-1;
   for(let v=y0;v<=y1;v++)for(let u=x0;u<=x1;u++){
    const weight=weights[v*W+u];if(!weight)continue;
    let dot=0,k=0,j=(v-4)*W+u-4;
    for(let r=0;r<5;r++,j+=2*W){
     dot+=f[k]*a[j]+f[k+1]*a[j+2]+f[k+2]*a[j+4]+f[k+3]*a[j+6]+f[k+4]*a[j+8];k+=5
    }
    if(dot<=0)continue;
    const score=dot*dot*weight/ss;
    if(score>best){
     if(Math.abs(u-bx)>1||Math.abs(v-by)>1)second=best;
     best=score;bx=u;by=v
    }else if((Math.abs(u-bx)>1||Math.abs(v-by)>1)&&score>second)second=score
   }
   // Discard ambiguous matches on repetitive signage or pitch markings.
   if(bx>=0&&best-second>.012)pairs.push([x*4+1.5,y*4+1.5,bx*4+1.5,by*4+1.5,Math.sqrt(best)])
  }
  const rough=fit(pairs,w,h,false,true);
  return rough&&rough.pts.length>=6?rough.m:null
 }
 function descriptor(level,x,y){
  const {a,w,h}=level;
  x=Math.round(x);y=Math.round(y);if(x<6||y<6||x>w-7||y>h-7)return null;
  let v=new Float32Array(N),dx=new Float32Array(N),dy=new Float32Array(N),j=0,s=0,b=0,c=0;
  for(let r=-4;r<=4;r++)for(let col=-4;col<=4;col++){
   let i=(y+r)*w+x+col;s+=v[j]=a[i];b+=dx[j]=(a[i+1]-a[i-1])*.5;c+=dy[j]=(a[i+w]-a[i-w])*.5;j++
  }
  let xx=0,xy=0,yy=0,ss=0;
  for(let k=0;k<N;k++){
   v[k]-=s/N;dx[k]-=b/N;dy[k]-=c/N;ss+=v[k]*v[k];
   xx+=dx[k]*dx[k];xy+=dx[k]*dy[k];yy+=dy[k]*dy[k]
  }
  const det=xx*yy-xy*xy;
  if(ss<550||det<40*(xx+yy))return null;
  return {v,dx,dy,xx:xx/det,xy:xy/det,yy:yy/det,ss,x,y}
 }
 function keyframe(pyr,box,inside=()=>true){
  const pts=corners(pyr[0],box).filter(inside).map(p=>({...p,l:pyr.map((a,i)=>descriptor(a,p.x/(1<<i),p.y/(1<<i)))})).filter(p=>p.l[0]);
  return {pts,box,frame0:{a:new Uint8Array(pyr[0].a),w:pyr[0].w,h:pyr[0].h}}
 }
 // Zero-mean gain-invariant Inverse-Compositional Lucas-Kanade (Baker & Matthews 2004)
 // + validação Forward-Backward leve (Kalal, Mikolajczyk & Matas 2010) contra deslize em grama repetitiva e oclusões.
 const patchVals=new Float32Array(N);
 function sampleMeanGainErr(a,w,h,x,y,aa,bb,cc,dd,d){
  let sum=0,sq=0,dot=0,k=0;
  for(let r=-4;r<=4;r++){
   let X=x+r*bb-4*aa,Y=y+r*dd-4*cc;
   for(let j=-4;j<=4;j++,X+=aa,Y+=cc,k++){
    const ix=X|0,iy=Y|0,fx=X-ix,fy=Y-iy,i=iy*w+ix;
    const val=(a[i]*(1-fx)+a[i+1]*fx)*(1-fy)+(a[i+w]*(1-fx)+a[i+w+1]*fx)*fy;
    patchVals[k]=val;sum+=val;sq+=val*val;dot+=val*d.v[k]
   }
  }
  const mean=sum/N,variance=sq-sum*mean;
  if(variance<160)return null;
  const ncc=dot/Math.sqrt(d.ss*variance);
  const scale=Math.sqrt(d.ss/variance);
  let gx=0,gy=0;
  for(k=0;k<N;k++){
   const err=d.v[k]-(patchVals[k]-mean)*scale;
   gx+=d.dx[k]*err;gy+=d.dy[k]*err
  }
  return {ncc,gx,gy}
 }
 // Rejeita pontos que não voltam para a origem ao projetar o quadro atual de volta (Forward-Backward check).
 function fbValid(keyLevel,curFrame,curW,curH,ptX,ptY,dstX,dstY,aa,bb,cc,dd,margin){
  if(!keyLevel||dstX<margin||dstX>=curW-margin||dstY<margin||dstY>=curH-margin)return true;
  const det=aa*dd-bb*cc;if(Math.abs(det)<1e-4)return true;
  // Passo único IC-LK reverso no patch de referência para medir drift real
  const ia=dd/det,ib=-bb/det,ic=-cc/det,id=aa/det;
  let bx=ptX,by=ptY;
  const {a,w,h}=keyLevel;
  // Extrai gradiente da janela atual em (dstX, dstY) e compara simetricamente em ±0.5px
  let sumC=0,sqC=0,sumR=0,sqR=0,dot=0,gx=0,gy=0;
  for(let r=-3;r<=3;r++){
   for(let j=-3;j<=3;j++){
    const cx=dstX+j,cy=dstY+r;
    const cix=cx|0,ciy=cy|0,cfx=cx-cix,cfy=cy-ciy,ci=ciy*curW+cix;
    const cv=(curFrame[ci]*(1-cfx)+curFrame[ci+1]*cfx)*(1-cfy)+(curFrame[ci+curW]*(1-cfx)+curFrame[ci+curW+1]*cfx)*cfy;
    const rx=ptX+j*ia+r*ib,ry=ptY+j*ic+r*id;
    if(rx<1||rx>=w-2||ry<1||ry>=h-2)return false;
    const rix=rx|0,riy=ry|0,rfx=rx-rix,rfy=ry-riy,ri=riy*w+rix;
    const rv=(a[ri]*(1-rfx)+a[ri+1]*rfx)*(1-rfy)+(a[ri+w]*(1-rfx)+a[ri+w+1]*rfx)*rfy;
    sumC+=cv;sqC+=cv*cv;sumR+=rv;sqR+=rv*rv;dot+=cv*rv;
    const rxp=(a[ri+1]-a[ri-1])*0.5,ryp=(a[ri+w]-a[ri-w])*0.5;
    gx+=rxp*(rv-cv);gy+=ryp*(rv-cv)
   }
  }
  const n=49,vc=sqC-sumC*sumC/n,vr=sqR-sumR*sumR/n;
  if(vc<120||vr<120)return false;
  const zncc=(dot-sumC*sumR/n)/Math.sqrt(vc*vr);
  return zncc>0.72
 }
 function flow(key,pyr,m){
  const pairs=[];
  const kFrame=key.frame0||null;
  for(const pt of key.pts){
   let [px,py]=map(m,pt.x,pt.y),z=m[6]*pt.x+m[7]*pt.y+1;
   const aa=(m[0]-px*m[6])/z,bb=(m[1]-px*m[7])/z,cc=(m[3]-py*m[6])/z,dd=(m[4]-py*m[7])/z;
   let du=0,dv=0,quality=0;
   for(let l=2;l>=0;l--){
    const d=pt.l[l];if(!d)continue;
    const {w,h,a}=pyr[l],s=1<<l;
    // The 2x2 box filter centers level l at (2^l-1)/2 full-resolution pixels.
    const offset=(s-1)*.5;
    let [x,y]=map(m,d.x*s+offset,d.y*s+offset);x=(x+du-offset)/s;y=(y+dv-offset)/s;
    const startX=x,startY=y,margin=Math.ceil(4*Math.max(Math.abs(aa)+Math.abs(bb),Math.abs(cc)+Math.abs(dd)))+1;
    let valid=true;
    for(let iter=0;iter<8;iter++){
     if(x<margin||x>=w-margin||y<margin||y>=h-margin){valid=false;break}
     const res=sampleMeanGainErr(a,w,h,x,y,aa,bb,cc,dd,d);
     if(!res){valid=false;break}
     const {ncc,gx,gy}=res;
     if(!l)quality=ncc;
     let u=d.yy*gx-d.xy*gy,v=d.xx*gy-d.xy*gx;
     if(ncc>.99985||u*u+v*v<.00055)break;
     const mag=Math.max(1,Math.hypot(u,v)/1.65);u/=mag;v/=mag;
     x+=aa*u+bb*v;y+=cc*u+dd*v;
     if(Math.abs(x-startX)>8||Math.abs(y-startY)>8){valid=false;break}
    }
    if(valid){du+=(x-startX)*s;dv+=(y-startY)*s}
    else if(!l)quality=0
   }
   const fx=px+du,fy=py+dv;
   if(quality>.80&&(!kFrame||fbValid(kFrame,pyr[0].a,pyr[0].w,pyr[0].h,pt.x,pt.y,fx,fy,aa,bb,cc,dd,5))){
    pairs.push([pt.x,pt.y,fx,fy,quality])
   }
  }
  return pairs
 }
 function boxCorners([l,t,r,b]){return [[l,t],[r,t],[r,b],[l,b]]}
 // Reject new corners on a foreground object by comparing the projected
 // neighborhood to the original image. Run only when replacing a keyframe.
 function agrees(anchor,frame,back,x,y){
  const {a,w,h}=anchor;
  let u=0,v=0,uu=0,uv=0,vv=0;
  for(let r=-3;r<=3;r++)for(let j=-3;j<=3;j++){
   const [X,Y]=map(back,x+j,y+r);
   if(X<0||X>=w-1||Y<0||Y>=h-1)return false;
   const xi=X|0,yi=Y|0,i=yi*w+xi,fx=X-xi,fy=Y-yi;
   const src=(a[i]*(1-fx)+a[i+1]*fx)*(1-fy)+(a[i+w]*(1-fx)+a[i+w+1]*fx)*fy;
   const dst=frame[(y+r)*w+x+j];
   u+=src;v+=dst;uu+=src*src;uv+=src*dst;vv+=dst*dst
  }
  const s=uu-u*u/49,t=vv-v*v/49;
  return s>400&&t>400&&uv-u*v/49>.84*Math.sqrt(s*t)
 }
 function refresh(p,anchor,box,result){
  const {w,h}=p[0];
  const back=inv(result.m),corners=boxCorners(box).map(q=>map(result.m,...q));
  const xs=corners.map(q=>q[0]),ys=corners.map(q=>q[1]);
  const bounds=[Math.max(0,Math.min(...xs)),Math.max(0,Math.min(...ys)),Math.min(w,Math.max(...xs)),Math.min(h,Math.max(...ys))];
  const fresh=keyframe(p,bounds,pt=>{
   const [x,y]=map(back,pt.x,pt.y);
   return x>=box[0]&&y>=box[1]&&x<=box[2]&&y<=box[3]&&agrees(anchor,p[0].a,back,pt.x,pt.y)
  });
  return fresh.pts.length>=24?fresh:null
 }
 // One-Euro Filter (Casiez, Roussel & Vogel, CHI 2012) calibrado em pixels reais (~30 Hz):
 // baixa frequência de corte (minCut) e beta conservador impedem que ruído subpixel vire tremor,
 // mantendo resposta rápida em pans de estádio.
 class OneEuroCorner{
  constructor(){this.x=null;this.dx=0}
  reset(val){this.x=val;this.dx=0;return val}
  step(val,dt,minCut,beta){
   if(this.x===null||dt<=0){return this.reset(val)}
   const safeDt=Math.max(0.016,Math.min(0.08,dt));
   const alpha=(fc)=>{const r=2*Math.PI*fc*safeDt;return r/(r+1)};
   const diff=val-this.x;
   // Micro-deadzone sutil só para ruído subpixel com câmera parada (sem atrasar pans)
   const effDiff=Math.abs(diff)<0.14?diff*0.35:diff;
   const rawD=effDiff/safeDt;
   const ad=alpha(0.8);
   this.dx=this.dx+ad*(rawD-this.dx);
   const fc=minCut+beta*Math.abs(this.dx);
   const a=alpha(fc);
   this.x=this.x+a*effDiff;
   return this.x
  }
 }
 class Plane{
  constructor(w=448,h=252){
   this.w=w;this.h=h;this.pose=I();this.display=I();this.lost=0;this.frame=0;this.smooth=.58;this.perspective=true;
   this._vel=0;this._lastT=0;
   this._filters=Array.from({length:8},()=>new OneEuroCorner());
  }
  lock(gray,box=[0,0,this.w,this.h]){
   const p=pyramid(gray,this.w,this.h);this.key=keyframe(p,box);
   this.anchor=this.key;this.box=box;this.base=I();this.pose=I();this.display=I();this.lost=this.frame=0;this.velocity=null;this.recent=this.home=null;this._vel=0;this._lastT=0;
   const c0=boxCorners([0,0,this.w,this.h]);
   for(let i=0;i<4;i++){this._filters[i*2].reset(c0[i][0]);this._filters[i*2+1].reset(c0[i][1])}
   if(this.key.pts.length<9){this.key=null;return null}
   const pts=this.key.pts.map(p=>[p.x,p.y,p.x,p.y,1]);
   this.recent=this.home={level:p[2],pts,original:{a:new Uint8Array(gray),w:this.w,h:this.h}};
   return {m:I(),pts,total:pts.length,confidence:1,rms:0,zoom:1,angle:0,recovered:false,method:'lock'}
  }
  update(gray){
   if(!this.key)return null;
   this.frame++;
   // Skip both searches during a flat fade to black or signal dropout.
   let i=1;
   while(i<gray.length&&Math.abs(gray[i]-gray[0])<4)i++;
   if(i>=gray.length){this.lost++;this.velocity=null;return null}
   const {w,h}=this,p=pyramid(gray,w,h);
   const evaluate=(key,pred,base)=>{
    const pairs=flow(key,p,pred);
    if(pairs.length<Math.max(7,.23*key.pts.length))return null;
    const f=fit(pairs,w,h,this.perspective);
    if(!f||f.pts.length<Math.max(7,.23*key.pts.length))return null;
    let m=mul(f.m,base);
    const X=map(m,w*.5,h*.5),Y=map(m,w*.5+1,h*.5),Z=map(m,w*.5,h*.5+1);
    const zoom=Math.hypot(Y[0]-X[0],Y[1]-X[1]),angle=Math.atan2(Y[1]-X[1],Y[0]-X[0])*180/Math.PI;
    const ratio=Math.hypot(Z[0]-X[0],Z[1]-X[1])/zoom;
    if(!m.every(Number.isFinite)||!Number.isFinite(zoom)||!Number.isFinite(ratio)||zoom<.35||zoom>3.2||ratio<.62||ratio>1.62||Math.abs(m[6])*w+Math.abs(m[7])*h>.62)return null;
    const last=map(this.pose,w/2,h/2);
    if(!this.lost&&Math.hypot(last[0]-X[0],last[1]-X[1])>w*.26)return null;
    const share=f.pts.length/key.pts.length,quality=f.pts.reduce((t,v)=>t+v[4],0)/f.pts.length;
    const confidence=Math.min(1,Math.sqrt(share)*quality*Math.exp(-.28*f.rms));
    if(confidence<.38)return null;
    return {...f,m,total:key.pts.length,zoom,angle,confidence,share}
   };
   const current=mul(this.pose,inv(this.base));
   const canPredict=this.velocity&&this.lost===0;
   const pred=canPredict?mul(this.velocity,current):current;
   let result=evaluate(this.key,pred,this.base),method=canPredict?'predict':'direct';
   if(canPredict&&(!result||result.confidence<.53)){
    const stable=evaluate(this.key,current,this.base);
    if(stable&&(!result||stable.confidence>result.confidence)){result=stable;method='direct'}
   }
   if(this.key!==this.anchor&&(!result||this.frame%15===0)){
    const original=evaluate(this.anchor,result?.m||this.pose,I());
    if(original&&(!result||original.confidence>=result.confidence*.85)){
     result=original;this.key=this.anchor;this.base=I();method='anchor'
    }
   }
   if(!result){
    // Recovery seeds are measured from two immutable snapshots. Validate against
    // the full-resolution key, never integrate unverified inter-frame motion.
    const step=relocate(this.recent,p,w,h,this.lost>0);
    if(step){
     const found=evaluate(this.key,mul(step,current),this.base);
     if(found&&found.confidence>.46){result=found;method='search'}
    }
    if(!result&&this.recent!==this.home&&this.lost>0){
     const seed=relocate(this.home,p,w,h,true);
     const found=evaluate(this.anchor,seed||I(),I());
     if(found&&found.confidence>.46){result=found;this.key=this.anchor;this.base=I();method='anchor'}
    }
   }
   if(!result){this.lost++;this.velocity=null;return null}
   const recovered=this.lost>0;
   const nowT=typeof performance!=='undefined'?performance.now():Date.now();
   const dt=this._lastT?Math.max(0.012,Math.min(0.12,(nowT-this._lastT)/1000)):(1/30);
   this._lastT=nowT;
   const srcCorners=boxCorners([0,0,w,h]);
   const dstCorners=srcCorners.map(q=>map(result.m,...q));
   const dist=Math.max(...srcCorners.map((q,i)=>{
    const a=map(this.display,...q),b=dstCorners[i];return Math.hypot(a[0]-b[0],a[1]-b[1])
   }));
   // One-Euro Filter nos 4 cantos + reconstrução projetiva exata (Casiez et al. 2012 + Hartley-Zisserman).
   // Elimina tremor de alta frequência em áreas de grama e evita distorção geométrica durante rotações/zoom.
   const sm=Math.max(0,Math.min(0.95,this.smooth));
   if(recovered||sm<=0.01){
    for(let i=0;i<4;i++){
     this._filters[i*2].reset(dstCorners[i][0]);
     this._filters[i*2+1].reset(dstCorners[i][1]);
    }
    this.display=result.m.slice();
   }else{
    // Equilíbrio broadcast (Casiez et al. 2012): minCut baixo segura tremor com câmera parada,
    // beta responsivo cola no pan real sem efeito "elástico" ou atraso no logo 3D.
    const minCut=0.75+(1-sm)*3.8;
    const beta=0.05+(1-sm)*0.14;
    const filtCorners=[];
    for(let i=0;i<4;i++){
     const fx=this._filters[i*2].step(dstCorners[i][0],dt,minCut,beta);
     const fy=this._filters[i*2+1].step(dstCorners[i][1],dt,minCut,beta);
     filtCorners.push([fx,fy]);
    }
    const hPairs=srcCorners.map((q,i)=>[q[0],q[1],filtCorners[i][0],filtCorners[i][1]]);
    const filtH=homography(hPairs);
    if(filtH&&filtH.every(Number.isFinite)){
     this.display=filtH;
    }else{
     this.display=this.display.map((v,k)=>v+(result.m[k]-v)*0.22);
    }
   }
   this._vel=this._vel*0.6+dist*0.4;
   const step=mul(result.m,inv(this.pose));
   // Predição de velocidade só durante pan coerente (nunca durante micro-tremor de câmera na mão)
   this.velocity=!recovered&&result.confidence>.56&&dist>2.4&&dist<w*.128?step:null;
   this.lost=0;this.pose=result.m;this.recent={level:p[2],pts:result.pts};
   if(result.share<.48&&result.confidence>.5&&this.frame%10===0){
    const fresh=refresh(p,this.home.original,this.box,result);
    if(fresh){this.key=fresh;this.base=result.m}
   }
   return {...result,m:this.display,method,recovered}
  }
 }
 return {Plane,map,homography,mul,inv,resized,I,fit,boxCorners}
})();
if(typeof module!=='undefined')module.exports=Motion;

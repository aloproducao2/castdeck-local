// SPDX-License-Identifier: AGPL-3.0-or-later
// Teste E2E local do áudio por bus (modo Avançado): dois destinos RTMP + gravação em buses diferentes.
// Dois destinos RTMP (Bus A/B) + gravação (Bus A), tons 330/660 Hz, persistência e desligar o Avançado.
﻿import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import WebSocket from 'ws';
const PORT=4700, CDP=9620, BASE=`http://127.0.0.1:${PORT}`;
const DATA=path.join(os.tmpdir(),'cd-audio-bus-stream-'+crypto.randomBytes(3).toString('hex')); const REC=path.join(DATA,'recordings'); fs.mkdirSync(REC,{recursive:true});
const OUT=path.join(DATA,'out'); fs.mkdirSync(OUT,{recursive:true}); const P1=19351, P2=19352;
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const srv=spawn(process.execPath,[path.join('D:/REA','server','index.js')],{cwd:'D:/REA',env:{...process.env,PORT:String(PORT),HTTPS_PORT:String(PORT+1),CD_RTMP_PORT:'11940',CD_SRT_PORT:'18895',CD_MTX_API_PORT:'29999',CASTDECK_DATA:DATA,CASTDECK_RECORDINGS:REC,NO_OPEN:'1',CASTDECK_PLUGIN_CATALOG:'http://127.0.0.1:9/i.json'},stdio:['ignore','ignore','pipe'],windowsHide:true});
srv.stderr.on('data',d=>{const t=String(d);if(/Error|error|exception/i.test(t))console.log('[srv]',t.slice(0,300));});
const perfil=path.join(os.tmpdir(),'cd-audio-stream-edge-'+crypto.randomBytes(3).toString('hex'));
const edge=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[`--remote-debugging-port=${CDP}`,`--user-data-dir=${perfil}`,'--no-first-run','--headless=new','--window-size=1440,1000','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','about:blank'],{stdio:'ignore',windowsHide:true});
const listeners=[];
function listen(port,out){const p=spawn('ffmpeg',['-hide_banner','-loglevel','error','-listen','1','-i',`rtmp://127.0.0.1:${port}/live/test`,'-c','copy','-f','flv','-y',out],{stdio:'ignore',windowsHide:true});listeners.push(p);return p;}
let seq=500,pending=new Map(),ws; const ev=(p)=>new Promise((res,rej)=>{const id=++seq;const t=setTimeout(()=>{pending.delete(id);rej(new Error('timeout '+(p.slice(0,70))));},60000);pending.set(id,(x)=>{clearTimeout(t);if(x.result?.exceptionDetails)rej(new Error(String(x.result.exceptionDetails.exception?.description||'').slice(0,600)));else res(x.result?.result?.value);});ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression:p,returnByValue:true,awaitPromise:true,userGesture:true}}));});
let fails=0; const ok=(n,c,i='')=>{console.log((c?'OK   ':'FALHA ')+n+(c?'':' :: '+String(i).slice(0,400)));if(!c)fails++;};
function tone(file,freqs){const raw=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-i',file,'-vn','-ac','1','-ar','48000','-f','f32le','pipe:1'],{maxBuffer:200*1024*1024}).stdout;const n=raw.length/4;const out={};for(const f of freqs){let re=0,im=0;const w=2*Math.PI*f/48000;for(let i=0;i<n;i++){const x=raw.readFloatLE(i*4);re+=x*Math.cos(w*i);im+=x*Math.sin(w*i);}out[f]=Math.round(Math.sqrt(re*re+im*im)/Math.max(1,n)*1e6)/1e6;}return {samples:n,out};}
try{
 let ready=false;for(let i=0;i<120;i++){try{ready=(await fetch(BASE+'/')).ok;if(ready)break;}catch{}await sleep(300);}if(!ready)throw new Error('server not ready');
 const studio=await fetch(BASE+'/api/studios',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Audio Stream'})}).then(r=>r.json());const sid=studio.id||studio.studio?.id;
 const mkDest=async(name,port)=>{const r=await fetch(BASE+'/api/destinations',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,platform:'custom',format:'h',url:`rtmp://127.0.0.1:${port}/live/test`,key:'',enabled:true})}); if(!r.ok) throw new Error('dest '+r.status); return r.json();};
 await mkDest('Destino A',P1); await mkDest('Destino B',P2);
 listen(P1,path.join(OUT,'a.flv')); listen(P2,path.join(OUT,'b.flv'));
 let list=[];for(let i=0;i<40;i++){try{list=await fetch(`http://127.0.0.1:${CDP}/json/list`).then(r=>r.json());if(list.some(t=>t.type==='page'))break;}catch{}await sleep(300);}
 ws=new WebSocket(list.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.on('open',r));ws.on('message',(m)=>{const x=JSON.parse(String(m));if(x.method==='Runtime.exceptionThrown')console.log('PAGEERR',String(x.params?.exceptionDetails?.exception?.description||'').slice(0,700));if(x.id&&pending.has(x.id)){const f=pending.get(x.id);pending.delete(x.id);f(x);}});
 for(const method of ['Runtime.enable','Page.enable']){await new Promise(r=>{const id=++seq;pending.set(id,()=>r());ws.send(JSON.stringify({id,method}));});}
 await new Promise(r=>ws.send(JSON.stringify({id:++seq,method:'Emulation.setDeviceMetricsOverride',params:{width:1440,height:1000,deviceScaleFactor:1,mobile:false}}),r));
 ws.send(JSON.stringify({id:++seq,method:'Page.navigate',params:{url:`${BASE}/studio/${sid}?lang=pt`}}));
 for(let i=0;i<80;i++){if(await ev(`!!document.querySelector('#lb-go')`))break;await sleep(300);}await ev(`document.querySelector('#lb-go')?.click()`);
 for(let i=0;i<80;i++){if(await ev(`!!window.__castdeck?.mixer`))break;await sleep(500);}ok('estúdio abriu',await ev(`!!window.__castdeck?.mixer`)); await sleep(800);
 await ev(`(async()=>{const a=window.__castdeck,m=a.mixer;await m.resume();const mk=(id,f,bus)=>{const o=m.ctx.createOscillator();o.frequency.value=f;const g=m.ctx.createGain();g.gain.value=0.25;o.connect(g);o.start();m.addNode(id,g,{ownerId:'host',stageKey:id,monitor:false});m.setSend(id,bus,true);};mk('toneA',330,'A');mk('toneB',660,'B');return true;})()`);
 await ev(`document.querySelector('#btn-live')?.click()`); await sleep(900);
 ok('modal Transmitir aberto com destinos',await ev(`document.querySelectorAll('.gl-dest').length===2`));
 ok('modo normal: sem seletor de áudio visível',await ev(`[...document.querySelectorAll('.gl-audio-pick')].every(l=>l.hidden) && document.querySelector('#gl-adv-toggle')?.checked===false`));
 // liga avançado e seleciona A/B
 await ev(`document.querySelector('#gl-adv > summary')?.click()`); await sleep(80);
 await ev(`(()=>{const t=document.querySelector('#gl-adv-toggle');t.checked=true;t.dispatchEvent(new Event('change',{bubbles:true}));const ids=[...document.querySelectorAll('.gl-dest-audio')].map(s=>s.dataset.glAudio);const sel=id=>document.querySelector('.gl-dest-audio[data-gl-audio="'+id+'"]');sel(ids[0]).value='A';sel(ids[0]).dispatchEvent(new Event('change',{bubbles:true}));sel(ids[1]).value='B';sel(ids[1]).dispatchEvent(new Event('change',{bubbles:true}));const r=document.querySelector('#gl-rec');r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}));const rh=document.querySelector('#gl-rec-audio-h');rh.value='A';rh.dispatchEvent(new Event('change',{bubbles:true}));const c=document.querySelector('#gl-count');if(c.checked){c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}));}return true;})()`);
 await sleep(350);
 console.log('adv summary',await ev(`document.querySelector('#gl-adv-summary')?.textContent`));
 await ev(`document.querySelector('#gl-go')?.click()`);
 let started=false;for(let i=0;i<80;i++){if(await ev(`!!window.__castdeck?.S?.streaming`)){started=true;break;}await sleep(300);}ok('transmissão multi-bus iniciou',started,await ev(`JSON.stringify({s:window.__castdeck?.S?.streaming,r:window.__castdeck?.S?.recording,status:window.__castdeck?.S?.status})`));
 if(started){
   const st=await ev(`(()=>{const S=window.__castdeck.S;return {streaming:!!S.streaming,recording:!!S.recording,dests:S.streaming?.destinationIds,recBus:S.recording?.audioBus,outputs:S.status?.outputs?.map(o=>({id:o.id,kind:o.kind,name:o.name,state:o.state,file:o.file}))};})()`); console.log('state',JSON.stringify(st));
   ok('dois grupos no servidor', (await fetch(BASE+'/api/system').then(r=>r.json())).broadcasts.filter(b=>b.studioId===sid).length===2, JSON.stringify((await fetch(BASE+'/api/system').then(r=>r.json())).broadcasts.map(b=>({bus:b.audioBus,v:b.vertical}))));
   await sleep(9000);
   const sys=await fetch(BASE+'/api/system').then(r=>r.json()); console.log('broadcasts',JSON.stringify(sys.broadcasts.filter(b=>b.studioId===sid).map(b=>({bus:b.audioBus,outs:b.outputs.map(o=>({kind:o.kind,state:o.state,id:o.id}))}))));
   await ev(`document.querySelector('#btn-live')?.click()`); await sleep(300); await ev(`document.querySelector('.modal-back [data-ok], .modal [data-ok]')?.click()`);
   let liveOff=false;for(let i=0;i<60;i++){if(await ev(`!window.__castdeck?.S?.streaming`)){liveOff=true;break;}await sleep(300);}ok('transmissão parou; gravação segue',liveOff && await ev(`!!window.__castdeck?.S?.recording`),await ev(`JSON.stringify({s:!!window.__castdeck?.S?.streaming,r:!!window.__castdeck?.S?.recording})`));
   await sleep(1200);
   await ev(`document.querySelector('#btn-record')?.click()`); await sleep(300); await ev(`document.querySelector('.modal-back [data-ok], .modal [data-ok]')?.click()`);
   let recOff=false;for(let i=0;i<60;i++){if(await ev(`!window.__castdeck?.S?.recording`)){recOff=true;break;}await sleep(300);}ok('gravação parou',recOff);
   let files=[];for(let k=0;k<80;k++){files=fs.existsSync(REC)?fs.readdirSync(REC).filter(f=>/\.mp4$/i.test(f)):[];if(files.length&&!fs.readdirSync(REC).some(f=>/finalizando/.test(f)))break;await sleep(500);}console.log('files',files);
   // espera os listeners gravarem/terminarem
   await sleep(2500);
   for(const [name,file,freq,other] of [['Destino A',path.join(OUT,'a.flv'),330,660],['Destino B',path.join(OUT,'b.flv'),660,330]]){
     if(!fs.existsSync(file)){ok('arquivo do '+name,false,'não existe');continue;}
     const r=tone(file,[330,660,440]);console.log(name,fs.statSync(file).size,JSON.stringify(r));ok(name+' recebeu '+freq+' Hz (e não '+other+' Hz)',r.out[freq]>r.out[other]*8,JSON.stringify(r.out));
   }
   const rec=files.find(f=>/_audio-A\.mp4$/i.test(f)); ok('gravação do Bus A',!!rec,files.join(','));
   const saved=await fetch(BASE+'/api/destinations').then(r=>r.json()); console.log('saved destinations',saved.map(d=>({name:d.name,bus:d.audioBus}))); ok('áudio dos destinos persistiu no servidor',saved.find(d=>d.name==='Destino A')?.audioBus==='A' && saved.find(d=>d.name==='Destino B')?.audioBus==='B', JSON.stringify(saved.map(d=>[d.name,d.audioBus])));
   await ev(`document.querySelector('#btn-live')?.click()`); await sleep(800);
   ok('reabriu com Avançado ligado e seleção salva',await ev(`document.querySelector('#gl-adv-toggle')?.checked===true && document.querySelector('.gl-dest-audio[data-gl-audio="'+document.querySelector('#gl-adv')?.closest('.modal').querySelector('.gl-dest-audio')?.dataset.glAudio+'"]')?.value==='A'`));
   await ev(`(()=>{const t=document.querySelector('#gl-adv-toggle');t.checked=false;t.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`); await sleep(500);
   await ev(`document.querySelector('.modal-back [data-ok], .modal [data-ok]')?.click()`); await sleep(500);
   const off=await ev(`({adv:window.__castdeck.S.brand.audioAdvanced,wraps:[...document.querySelectorAll('.gl-audio-pick')].map(x=>x.hidden),toggle:document.querySelector('#gl-adv-toggle')?.checked,bodyHidden:document.querySelector('#gl-adv-body')?.hidden})`); console.log('after toggle off',off); ok('desligar Avançado com bus salvo: volta ao Programa e preserva seleções',off.adv===false && off.toggle===false && off.wraps.every(Boolean), JSON.stringify(off));
   const saved2=await fetch(BASE+'/api/destinations').then(r=>r.json()); ok('seleções de destino preservadas depois de desligar',saved2.find(d=>d.name==='Destino A')?.audioBus==='A' && saved2.find(d=>d.name==='Destino B')?.audioBus==='B');
   await ev(`document.querySelector('.modal [data-close], .modal .modal-x')?.click()`);
   if(rec){const r=tone(path.join(REC,rec),[330,660]);console.log('rec',JSON.stringify(r));ok('gravação recebeu 330 Hz (Bus A)',r.out[330]>r.out[660]*8,JSON.stringify(r.out));}
 }
}catch(e){console.error('ERR',e.stack||e.message);fails++;}finally{for(const p of listeners){try{p.kill('SIGKILL')}catch{}}edge.kill('SIGKILL');srv.kill('SIGKILL');try{fs.rmSync(DATA,{recursive:true,force:true});}catch{}}
console.log(fails?'AUDIO_BUS_STREAM_FAIL':'AUDIO_BUS_STREAM_OK');process.exit(fails?1:0);

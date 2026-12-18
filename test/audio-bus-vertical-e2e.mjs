// SPDX-License-Identifier: AGPL-3.0-or-later
// Teste E2E local do áudio por bus (modo Avançado): dois destinos RTMP + gravação em buses diferentes.
// Gravação H (Bus A) + V (Bus B) simultâneas; confere arquivos e tons separados.
﻿import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import WebSocket from 'ws';
const PORT=4700, CDP=9620, BASE=`http://127.0.0.1:${PORT}`;
const DATA=path.join(os.tmpdir(),'cd-audio-bus-vrec-'+crypto.randomBytes(3).toString('hex')); const REC=path.join(DATA,'recordings'); fs.mkdirSync(REC,{recursive:true});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const srv=spawn(process.execPath,[path.join('D:/REA','server','index.js')],{cwd:'D:/REA',env:{...process.env,PORT:String(PORT),HTTPS_PORT:String(PORT+1),CD_RTMP_PORT:'11940',CD_SRT_PORT:'18895',CD_MTX_API_PORT:'29999',CASTDECK_DATA:DATA,CASTDECK_RECORDINGS:REC,NO_OPEN:'1',CASTDECK_PLUGIN_CATALOG:'http://127.0.0.1:9/i.json'},stdio:['ignore','ignore','pipe'],windowsHide:true});
srv.stderr.on('data',d=>{const t=String(d);if(/Error|error|exception/i.test(t))console.log('[srv]',t.slice(0,300));});
const perfil=path.join(os.tmpdir(),'cd-vrec-edge-'+crypto.randomBytes(3).toString('hex'));
const edge=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[`--remote-debugging-port=${CDP}`,`--user-data-dir=${perfil}`,'--no-first-run','--headless=new','--window-size=1440,1000','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','about:blank'],{stdio:'ignore',windowsHide:true});
let seq=600,pending=new Map(),ws; const ev=(p)=>new Promise((res,rej)=>{const id=++seq;const t=setTimeout(()=>{pending.delete(id);rej(new Error('timeout '+p.slice(0,70)));},60000);pending.set(id,(x)=>{clearTimeout(t);if(x.result?.exceptionDetails)rej(new Error(String(x.result.exceptionDetails.exception?.description||'').slice(0,600)));else res(x.result?.result?.value);});ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression:p,returnByValue:true,awaitPromise:true,userGesture:true}}));});
let fails=0;const ok=(n,c,i='')=>{console.log((c?'OK   ':'FALHA ')+n+(c?'':' :: '+String(i).slice(0,400)));if(!c)fails++;};
function tone(file,freqs){const raw=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-i',file,'-vn','-ac','1','-ar','48000','-f','f32le','pipe:1'],{maxBuffer:200*1024*1024}).stdout;const n=raw.length/4;const out={};for(const f of freqs){let re=0,im=0;const w=2*Math.PI*f/48000;for(let i=0;i<n;i++){const x=raw.readFloatLE(i*4);re+=x*Math.cos(w*i);im+=x*Math.sin(w*i);}out[f]=Math.round(Math.sqrt(re*re+im*im)/Math.max(1,n)*1e6)/1e6;}return {samples:n,out};}
try{
 let ready=false;for(let i=0;i<120;i++){try{ready=(await fetch(BASE+'/')).ok;if(ready)break;}catch{}await sleep(300);}if(!ready)throw new Error('server not ready');
 const studio=await fetch(BASE+'/api/studios',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Audio VRec'})}).then(r=>r.json());const sid=studio.id||studio.studio?.id;
 let list=[];for(let i=0;i<40;i++){try{list=await fetch(`http://127.0.0.1:${CDP}/json/list`).then(r=>r.json());if(list.some(t=>t.type==='page'))break;}catch{}await sleep(300);}
 ws=new WebSocket(list.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.on('open',r));ws.on('message',(m)=>{const x=JSON.parse(String(m));if(x.method==='Runtime.exceptionThrown')console.log('PAGEERR',String(x.params?.exceptionDetails?.exception?.description||'').slice(0,700));if(x.id&&pending.has(x.id)){const f=pending.get(x.id);pending.delete(x.id);f(x);}});
 for(const method of ['Runtime.enable','Page.enable']){await new Promise(r=>{const id=++seq;pending.set(id,()=>r());ws.send(JSON.stringify({id,method}));});}
 await new Promise(r=>ws.send(JSON.stringify({id:++seq,method:'Emulation.setDeviceMetricsOverride',params:{width:1440,height:1000,deviceScaleFactor:1,mobile:false}}),r));
 ws.send(JSON.stringify({id:++seq,method:'Page.navigate',params:{url:`${BASE}/studio/${sid}?lang=pt`}}));
 for(let i=0;i<80;i++){if(await ev(`!!document.querySelector('#lb-go')`))break;await sleep(300);}await ev(`document.querySelector('#lb-go')?.click()`);
 for(let i=0;i<80;i++){if(await ev(`!!window.__castdeck?.mixer`))break;await sleep(500);}ok('estúdio abriu',await ev(`!!window.__castdeck?.mixer`));await sleep(800);
 await ev(`(async()=>{const a=window.__castdeck,m=a.mixer;await m.resume();const mk=(id,f,bus)=>{const o=m.ctx.createOscillator();o.frequency.value=f;const g=m.ctx.createGain();g.gain.value=0.25;o.connect(g);o.start();m.addNode(id,g,{ownerId:'host',stageKey:id,monitor:false});m.setSend(id,bus,true);};mk('toneA',330,'A');mk('toneB',660,'B');return true;})()`);
 await ev(`document.querySelector('#btn-record')?.click()`);await sleep(800);
 await ev(`(()=>{const r=document.querySelector('input[name=glv][value=hv]');r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}));const t=document.querySelector('#gl-adv-toggle');t.checked=true;t.dispatchEvent(new Event('change',{bubbles:true}));const h=document.querySelector('#gl-rec-audio-h');h.value='A';h.dispatchEvent(new Event('change',{bubbles:true}));const v=document.querySelector('#gl-rec-audio-v');v.value='B';v.dispatchEvent(new Event('change',{bubbles:true}));return {vw:document.querySelector('#gl-rec-audio-v-wrap')?.hidden,h:h.value,v:v.value};})()`);
 await sleep(350); console.log('adv',await ev(`({sum:document.querySelector('#gl-adv-summary')?.textContent,vw:document.querySelector('#gl-rec-audio-v-wrap')?.hidden})`));
 await ev(`document.querySelector('#gl-go')?.click()`);
 let started=false;for(let i=0;i<80;i++){if(await ev(`!!window.__castdeck?.S?.recording`)){started=true;break;}await sleep(300);}ok('gravação H+V iniciou',started,await ev(`JSON.stringify({rec:window.__castdeck?.S?.recording,v:window.__castdeck?.S?.vlive,status:window.__castdeck?.S?.status})`));
 await sleep(5500);
 console.log('state',await ev(`(()=>{const S=window.__castdeck.S;return {rec:!!S.recording,v:!!S.vlive,vl:S.vlive,recBus:S.recording?.audioBus,outputs:S.status?.outputs?.map(o=>({name:o.name,file:o.file,state:o.state})),voutputs:S.vstatus?.outputs?.map(o=>({name:o.name,file:o.file,state:o.state}))};})()`));
 await ev(`document.querySelector('#btn-record')?.click()`);await sleep(350);await ev(`document.querySelector('.modal-back [data-ok], .modal [data-ok]')?.click()`);
 let off=false;for(let i=0;i<70;i++){const st=await ev(`({r:!!window.__castdeck?.S?.recording,v:!!window.__castdeck?.S?.vlive})`);if(!st.r&&!st.v){off=true;break;}await sleep(300);}ok('H+V pararam',off);
 let files=[];for(let k=0;k<80;k++){files=fs.existsSync(REC)?fs.readdirSync(REC).filter(f=>/\.mp4$/i.test(f)):[];if(files.length>=2&&!fs.readdirSync(REC).some(f=>/finalizando/.test(f))&&files.every(f=>{try{return fs.statSync(path.join(REC,f)).size>5000}catch{return false}}))break;await sleep(500);}console.log('files',files);
 const h=files.find(f=>/_audio-A\.mp4$/i.test(f)&&!/_vertical_/.test(f));const v=files.find(f=>/_vertical_audio-B\.mp4$/i.test(f));ok('arquivo horizontal Bus A',!!h,files.join(','));ok('arquivo vertical Bus B',!!v,files.join(','));
 for(const [name,f,freq,other] of [['H Bus A',h,330,660],['V Bus B',v,660,330]]){if(!f)continue;const r=tone(path.join(REC,f),[330,660]);console.log(name,JSON.stringify(r));ok(name+' tem '+freq+' Hz',r.out[freq]>r.out[other]*8,JSON.stringify(r.out));}
}catch(e){console.error('ERR',e.stack||e.message);fails++;}finally{edge.kill('SIGKILL');srv.kill('SIGKILL');try{fs.rmSync(DATA,{recursive:true,force:true});}catch{}}
console.log(fails?'AUDIO_BUS_VREC_FAIL':'AUDIO_BUS_VREC_OK');process.exit(fails?1:0);

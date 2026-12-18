// Multi-Rec: várias gravações usam "Programa (Master)" + Gravar local ativo.
// Verifica tracks de áudio/vídeo independentes por MediaRecorder, duração alinhada,
// PGM sem congelar e áudio real (tom de 440 Hz) em TODOS os arquivos.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 4710, CDP = 9622, BASE = `http://127.0.0.1:${PORT}`;
const DATA = path.join(os.tmpdir(), 'cd-multirec-' + crypto.randomBytes(3).toString('hex'));
const REC = path.join(DATA, 'recordings');
fs.mkdirSync(REC, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], {
  cwd: 'D:/REA',
  env: { ...process.env, PORT: String(PORT), HTTPS_PORT: String(PORT + 1), CD_RTMP_PORT: '11940', CD_SRT_PORT: '18895', CD_MTX_API_PORT: '29999', CASTDECK_DATA: DATA, CASTDECK_RECORDINGS: REC, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' },
  stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
});
srv.stderr.on('data', (d) => { const t = String(d); if (/Error|exception/i.test(t)) console.log('[srv]', t.slice(0, 300)); });
const profile = path.join(os.tmpdir(), 'cd-multirec-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, '--no-first-run', '--headless=new', '--window-size=1440,1000', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });

let seq = 0, pending = new Map(), ws;
const ev = (p, ms = 60000) => new Promise((res, rej) => {
  const id = ++seq; const t = setTimeout(() => { pending.delete(id); rej(new Error('timeout ' + p.slice(0, 90))); }, ms);
  pending.set(id, (x) => { clearTimeout(t); if (x.result?.exceptionDetails) rej(new Error(String(x.result.exceptionDetails.exception?.description || '').slice(0, 700))); else res(x.result?.result?.value); });
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: p, returnByValue: true, awaitPromise: true, userGesture: true } }));
});
let fails = 0;
const ok = (name, cond, info = '') => { console.log((cond ? 'OK   ' : 'FALHA ') + name + (cond ? '' : ' :: ' + String(info).slice(0, 600))); if (!cond) fails++; };
function probe(file) { const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name', '-of', 'json', file], { encoding: 'utf8' }); try { return JSON.parse(r.stdout || '{}'); } catch { return {}; } }
function audioCheck(file) {
  const raw = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'], { maxBuffer: 120 * 1024 * 1024 }).stdout || Buffer.alloc(0);
  let sum = 0, re = 0, im = 0; const n = raw.length / 4;
  for (let i = 0; i < n; i++) { const x = raw.readFloatLE(i * 4); sum += x * x; re += x * Math.cos(2 * Math.PI * 440 / 16000 * i); im += x * Math.sin(2 * Math.PI * 440 / 16000 * i); }
  return { rms: Math.sqrt(sum / Math.max(1, n)), tone: Math.sqrt(re * re + im * im) / Math.max(1, n) };
}

try {
  let ready = false;
  for (let i = 0; i < 160; i++) { try { ready = (await fetch(BASE + '/')).ok; if (ready) break; } catch {} await sleep(300); }
  if (!ready) throw new Error('servidor não subiu');
  const st = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'MR Test' }) }).then((r) => r.json());
  const sid = st.id || st.studio?.id;
  let list = [];
  for (let i = 0; i < 40; i++) { try { list = await fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json()); if (list.some((t) => t.type === 'page')) break; } catch {} await sleep(300); }
  ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  ws.on('message', (m) => { const x = JSON.parse(String(m)); if (x.method === 'Runtime.exceptionThrown') console.log('PAGEERR', String(x.params?.exceptionDetails?.exception?.description || '').slice(0, 700)); if (x.id && pending.has(x.id)) { const f = pending.get(x.id); pending.delete(x.id); f(x); } });
  for (const method of ['Runtime.enable', 'Page.enable']) await new Promise((r) => { const id = ++seq; pending.set(id, () => r()); ws.send(JSON.stringify({ id, method })); });
  await new Promise((r) => ws.send(JSON.stringify({ id: ++seq, method: 'Emulation.setDeviceMetricsOverride', params: { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false } }), r));
  ws.send(JSON.stringify({ id: ++seq, method: 'Page.navigate', params: { url: `${BASE}/studio/${sid}?lang=pt` } }));
  for (let i = 0; i < 100; i++) { if (await ev(`!!document.querySelector('#lb-go')`)) break; await sleep(300); }
  await ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 100; i++) { if (await ev(`!!window.__castdeck?.mixer`)) break; await sleep(500); }
  await sleep(1000);

  // 3 fontes de vídeo (sem áudio embutido) + Programa.
  await ev(`(async()=>{const blob=await fetch('/sounds/pad/contagem-regressiva-30s.mp4').then(r=>r.blob());const dt=new DataTransfer();for(let i=0;i<3;i++)dt.items.add(new File([blob],'fonte'+(i+1)+'.mp4',{type:'video/mp4'}));const inp=document.querySelector('#media-file');inp.files=dt.files;inp.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`, 30000);
  for (let i = 0; i < 100; i++) { if (await ev(`[...window.__castdeck.S.sources.values()].filter(s=>s.kind==='media'&&/fonte/.test(s.label||'')).length>=3`)) break; await sleep(300); }
  await ev(`(async()=>{const a=window.__castdeck;for(const s of a.S.sources.values()){if(s.kind==='media'&&/fonte/.test(s.label||'')){s.el.loop=true;try{await s.el.play();}catch(e){}}}const m=a.mixer;await m.resume();const o=m.ctx.createOscillator();o.frequency.value=440;const g=m.ctx.createGain();g.gain.value=0.2;o.connect(g);o.start();m.addNode('toneP',g,{ownerId:'host',stageKey:'toneP',monitor:false});m.setProgram('toneP',true);return true;})()`);
  await sleep(1200);

  // Instrumenta MediaRecorder para registrar as tracks de cada gravação.
  await ev(`(()=>{const Orig=window.MediaRecorder;window.__mrInfo=[];window.MediaRecorder=class extends Orig{constructor(stream,opts){super(stream,opts);window.__mrInfo.push({audio:stream.getAudioTracks().map(t=>t.id),video:stream.getVideoTracks().map(t=>t.id)});}};return true;})()`);
  // Gravar local (principal) ativo: o Multi-Rec não pode disputar video/áudio com ele.
  await ev(`document.querySelector('#btn-record')?.click()`); await sleep(800);
  await ev(`(()=>{const c=document.querySelector('#gl-count');if(c?.checked){c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}));}return true;})()`);
  await ev(`document.querySelector('#gl-go')?.click()`);
  for (let i = 0; i < 80; i++) { if (await ev(`!!window.__castdeck?.S?.recording`)) break; await sleep(300); }
  ok('Gravar local (principal) ativo', await ev(`!!window.__castdeck?.S?.recording`));
  await sleep(300);
  const mainCount = await ev(`window.__mrInfo.length`);
  ok('gravação principal usa MediaRecorder', mainCount >= 1, mainCount);

  await ev(`document.querySelector('#btn-multirec')?.click()`);
  for (let i = 0; i < 30; i++) { if (await ev(`!!document.querySelector('#mr-start')`)) break; await sleep(200); }
  await ev(`(()=>{for(const b of document.querySelectorAll('input[data-mr-key]')){b.checked=true;b.dispatchEvent(new Event('change',{bubbles:true}));}for(const s of document.querySelectorAll('select[data-audio-key]')){s.value='program';s.dispatchEvent(new Event('change',{bubbles:true}));}return true;})()`);
  await ev(`document.querySelector('#mr-start')?.click()`);
  let active = false; for (let i = 0; i < 60; i++) { if (await ev(`!!window.__castdeck?.multiRec?.isActive?.()`)) { active = true; break; } await sleep(300); }
  ok('Multi-Rec iniciou', active);
  await sleep(12000);
  const state = await ev(`({active:!!window.__castdeck?.multiRec?.isActive?.(),fps:window.__castdeck?.renderFps,main:!!window.__castdeck?.S?.recording})`);
  ok('PGM não congelou durante a gravação (fps >= 24)', state.active && state.fps >= 24, JSON.stringify(state));
  ok('Gravar principal continua ativo', state.main, JSON.stringify(state));
  const info = await ev(`window.__mrInfo`);
  const newInfo = (info || []).slice(mainCount);
  ok('4 gravadores Multi-Rec criados', newInfo.length === 4, JSON.stringify(newInfo));
  const audioIds = newInfo.map((x) => x.audio[0]).filter(Boolean);
  const videoIds = newInfo.map((x) => x.video[0]).filter(Boolean);
  ok('cada gravação tem track de áudio própria (4 IDs únicos)', audioIds.length === 4 && new Set(audioIds).size === 4, JSON.stringify(newInfo));
  const mainAudio = (info || []).slice(0, mainCount).flatMap((x) => x.audio);
  const mainVideo = (info || []).slice(0, mainCount).flatMap((x) => x.video);
  ok('tracks de áudio do Multi-Rec não são as do Gravar principal', audioIds.every((id) => !mainAudio.includes(id)), JSON.stringify({ audioIds, mainAudio }));
  ok('cada gravação tem track de vídeo própria (4 IDs únicos)', videoIds.length === 4 && new Set(videoIds).size === 4, JSON.stringify(newInfo));
  ok('vídeo do Multi-Rec não é a track do Gravar principal', videoIds.every((id) => !mainVideo.includes(id)), JSON.stringify({ videoIds, mainVideo }));

  await ev(`document.querySelector('#mr-stop-side')?.click()`);
  for (let i = 0; i < 80; i++) { if (await ev(`!window.__castdeck?.multiRec?.isActive?.()`)) break; await sleep(300); }
  await sleep(2200);
  await ev(`document.querySelector('#btn-record')?.click()`); await sleep(350);
  await ev(`document.querySelector('.modal-back [data-ok], .modal [data-ok]')?.click()`);
  for (let i = 0; i < 80; i++) { if (await ev(`!window.__castdeck?.S?.recording`)) break; await sleep(300); }
  await sleep(1500);

  const root = path.join(REC, 'multirec');
  const dirs = fs.existsSync(root) ? fs.readdirSync(root) : [];
  const files = dirs.length ? fs.readdirSync(path.join(root, dirs[0])).filter((f) => /\.webm$/i.test(f)).sort() : [];
  ok('4 arquivos WebM gerados', files.length === 4, JSON.stringify({ dirs, files }));
  const durations = [];
  for (const f of files) {
    const fp = path.join(root, dirs[0], f);
    const j = probe(fp);
    const streams = (j.streams || []).map((x) => x.codec_type);
    const a = audioCheck(fp);
    const dur = parseFloat(j.format?.duration || 0);
    durations.push(dur);
    ok(`${f}: vídeo+áudio, tom 440 Hz audível (${Math.round((j.format?.size || 0) / 1024)} KB, ${dur.toFixed(2)} s)`, streams.includes('video') && streams.includes('audio') && a.rms > 0.05 && a.tone > 0.08, JSON.stringify({ streams, ...a, dur }));
  }
  if (durations.length === 4) {
    const srcDur = durations.slice(1);
    ok('fontes de mídia alinhadas entre si (diferença <= 0,35 s)', Math.max(...srcDur) - Math.min(...srcDur) <= 0.35, JSON.stringify(durations));
    ok('durações próximas (diferença <= 1,5 s)', Math.max(...durations) - Math.min(...durations) <= 1.5, JSON.stringify(durations));
  }
  const mainFiles = fs.readdirSync(REC).filter((f) => /\.mp4$/i.test(f));
  ok('Gravar principal gerou arquivo', mainFiles.length >= 1 && mainFiles.some((f) => fs.statSync(path.join(REC, f)).size > 2000), JSON.stringify(mainFiles));
} catch (e) {
  console.error('ERR', e.stack || e.message); fails++;
} finally {
  try { edge.kill('SIGKILL'); } catch {}
  try { srv.kill('SIGKILL'); } catch {}
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch {}
}
console.log(fails ? 'MULTIREC_FAIL' : 'MULTIREC_OK');
process.exit(fails ? 1 : 0);

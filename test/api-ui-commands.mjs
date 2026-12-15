// Teste ponta a ponta da API v1 com o estúdio real no Edge: os comandos do catálogo
// precisam chegar à UI, alterar o estado e refletir no snapshot publicado.
// Uso: node test/api-ui-commands.mjs
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4460;
const CDP = 9492;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-api-ui-' + crypto.randomBytes(4).toString('hex'));
let falhas = 0;
const ok = (n, c, i = '') => {
  if (!c) falhas++;
  console.log((c ? 'OK   ' : 'FALHA') + ' ' + n + (c ? '' : ' :: ' + String(i).slice(0, 400)));
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join(process.cwd(), 'server', 'index.js')], {
  env: { ...process.env, PORT: String(PORTA), CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' },
  stdio: 'ignore',
  windowsHide: true,
});
const perfil = path.join(os.tmpdir(), 'cd-api-ui-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--headless=new',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

const req = async (rota, opt = {}) => {
  const r = await fetch(BASE + '/api/v1' + rota, {
    method: opt.method || 'GET',
    headers: { 'content-type': 'application/json', ...(opt.headers || {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch {}
  return { status: r.status, json: j, texto: t };
};

try {
  let pronto = false;
  for (let i = 0; i < 200 && !pronto; i++) {
    await esperar(400);
    try { pronto = (await fetch(BASE + '/')).ok; } catch {}
  }
  ok('servidor subiu', pronto);
  if (!pronto) throw new Error('servidor não subiu');
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'API UI' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  ok('estúdio criado', !!sid, JSON.stringify(est).slice(0, 120));

  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) {
    await esperar(400);
    try { alvo = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  ok('Edge CDP disponível', !!alvo);
  if (!alvo) throw new Error('sem Edge CDP');
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0; const pend = new Map(); const erros = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || 'erro');
  });
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; pend.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => {
    const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 300));
    return r.result?.result?.value;
  };
  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cmd('Page.navigate', { url: `${BASE}/studio/${sid}` });
  let abriu = false;
  for (let i = 0; i < 40 && !abriu; i++) {
    await esperar(500);
    abriu = await ev(`!!window.__castdeck?.S`);
  }
  if (!abriu) {
    await ev(`document.querySelector('#lb-go')?.click()`);
    for (let i = 0; i < 40 && !abriu; i++) { await esperar(500); abriu = await ev(`!!window.__castdeck?.S`); }
  }
  ok('estúdio abriu no Edge', abriu);
  if (!abriu) throw new Error('estúdio não abriu');

  const estado = async () => (await req('/studios/' + sid + '/state')).json?.estado || {};
  let st = {};
  for (let i = 0; i < 40; i++) {
    st = await estado();
    if (st.fontes?.length && st.audio) break;
    await esperar(500);
  }
  ok('snapshot traz fontes e áudio', Array.isArray(st.fontes) && st.fontes.length > 0 && !!st.audio, JSON.stringify(st).slice(0, 300));
  const fonte = st.fontes?.[0]?.id;
  const canal = st.audio?.channels?.[0]?.id || fonte;
  ok('fonte/canal identificados', !!fonte && !!canal, JSON.stringify({ fonte, canal }));

  // 1) corte de fonte via comando
  await req('/studios/' + sid + '/command', { method: 'POST', body: { tipo: 'source.cut', fonte } });
  let okCut = false;
  for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if (st.take === fonte) { okCut = true; break; } }
  ok('source.cut altera o PGM', okCut, JSON.stringify({ take: st.take, fonte }));

  // 2) palco e layout
  await req('/studios/' + sid + '/command', { method: 'POST', body: { tipo: 'stage.add', fonte } });
  let okStage = false;
  for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if ((st.palco || []).includes(fonte)) { okStage = true; break; } }
  ok('stage.add coloca no palco', okStage, JSON.stringify(st.palco));
  await req('/studios/' + sid + '/layout', { method: 'POST', body: { layout: 'solo' } });
  let okLayout = false;
  for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if (st.layout === 'solo') { okLayout = true; break; } }
  ok('layout.set muda o layout', okLayout, String(st.layout));

  // 3) áudio: volume, mute, master
  await req('/studios/' + sid + '/audio/' + encodeURIComponent(canal) + '/volume', { method: 'POST', body: { volume: 0.42 } });
  let okVol = false;
  for (let i = 0; i < 20; i++) {
    await esperar(250); st = await estado();
    const ch = (st.audio?.channels || []).find((c) => c.id === canal);
    if (ch && Math.abs(Number(ch.volume) - 0.42) < 0.03) { okVol = true; break; }
  }
  ok('volume do canal aplicado', okVol, JSON.stringify((st.audio?.channels || []).find((c) => c.id === canal)));
  await req('/studios/' + sid + '/audio/' + encodeURIComponent(canal) + '/mute', { method: 'POST', body: { on: true } });
  let okMute = false;
  for (let i = 0; i < 20; i++) {
    await esperar(250); st = await estado();
    const ch = (st.audio?.channels || []).find((c) => c.id === canal);
    if (ch?.muted === true) { okMute = true; break; }
  }
  ok('mute do canal aplicado', okMute, JSON.stringify((st.audio?.channels || []).find((c) => c.id === canal)));
  await req('/studios/' + sid + '/audio/master', { method: 'POST', body: { volume: 0.7 } });
  let okMaster = false;
  for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if (Math.abs(Number(st.audio?.master) - 0.7) < 0.05) { okMaster = true; break; } }
  ok('master aplicado', okMaster, String(st.audio?.master));

  // 3b) Pad de efeitos: volume, mute, busca e (se houver sample) play/stop
  let pad = (await estado()).pad;
  ok('estado traz Pad', !!pad && Array.isArray(pad.samples), JSON.stringify(pad).slice(0, 200));
  await req('/studios/' + sid + '/pad/volume', { method: 'POST', body: { volume: 0.36 } });
  let okPadVol = false;
  for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if (Math.abs(Number(st.pad?.volume) - 0.36) < 0.04) { okPadVol = true; break; } }
  ok('Pad: volume aplicado', okPadVol, String(st.pad?.volume));
  await req('/studios/' + sid + '/pad/mute', { method: 'POST', body: { on: true } });
  let okPadMute = false;
  for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if (st.pad?.muted === true) { okPadMute = true; break; } }
  ok('Pad: mute aplicado', okPadMute, JSON.stringify(st.pad));
  await req('/studios/' + sid + '/pad/mute', { method: 'POST', body: { on: false } });
  await req('/studios/' + sid + '/pad/search', { method: 'POST', body: { termo: 'aplausos' } });
  let okPadSearch = false;
  for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if (st.pad?.search === 'aplausos') { okPadSearch = true; break; } }
  ok('Pad: busca aplicada', okPadSearch, String(st.pad?.search));
  await req('/studios/' + sid + '/pad/search', { method: 'POST', body: { termo: '' } });
  pad = (await estado()).pad;
  const amostra = pad?.samples?.[0]?.id;
  if (amostra) {
    await req('/studios/' + sid + '/pad/play', { method: 'POST', body: { amostra } });
    let okPadPlay = false;
    for (let i = 0; i < 24; i++) { await esperar(250); st = await estado(); if (st.pad?.lastSampleId === amostra || st.pad?.playingCount > 0) { okPadPlay = true; break; } }
    ok('Pad: play do sample', okPadPlay, JSON.stringify({ amostra, pad: st.pad }).slice(0, 300));
    await req('/studios/' + sid + '/pad/stopAll', { method: 'POST', body: {} });
    let okPadStop = false;
    for (let i = 0; i < 20; i++) { await esperar(250); st = await estado(); if (st.pad?.playingCount === 0) { okPadStop = true; break; } }
    ok('Pad: stopAll', okPadStop, JSON.stringify(st.pad).slice(0, 200));
  } else {
    console.log('AVISO sem samples do Pad para testar play/stop');
  }

  // 3c) Câmera em retrato (CastLink): não pode ser recortada como se fosse 16:9.
  await ev(`(() => {
    const c = document.createElement('canvas'); c.width = 360; c.height = 640;
    const x = c.getContext('2d');
    x.fillStyle = '#00ff00'; x.fillRect(0, 0, 360, 100);
    x.fillStyle = '#ff0000'; x.fillRect(0, 100, 360, 440);
    x.fillStyle = '#0000ff'; x.fillRect(0, 540, 360, 100);
    const st = c.captureStream(10);
    window.__castdeck.addVideoSource('test:portrait', st, { kind: 'camera', label: 'Portrait Test', ownerId: 'host' });
    return true;
  })()`);
  let portraitOk = false;
  for (let i = 0; i < 30; i++) {
    await esperar(300);
    st = await estado();
    const f = (st.fontes || []).find((x) => x.id === 'test:portrait');
    if (f?.portrait === true && f.width === 360 && f.height === 640) { portraitOk = true; break; }
  }
  ok('fonte retrato detectada no estado', portraitOk, JSON.stringify((st.fontes || []).find((x) => x.id === 'test:portrait')));
  await req('/studios/' + sid + '/sources/test%3Aportrait/cut', { method: 'POST', body: {} });
  let portraitAir = false;
  for (let i = 0; i < 24; i++) { await esperar(250); st = await estado(); if (st.take === 'test:portrait') { portraitAir = true; break; } }
  ok('câmera retrato vai ao ar', portraitAir, String(st.take));
  await esperar(1200);
  const px = await ev(`(() => {
    const cv = window.__castdeck.comp.canvas;
    const ctx = cv.getContext('2d');
    const at = (y) => [...ctx.getImageData(Math.round(cv.width / 2), y, 1, 1).data.slice(0, 3)];
    return { w: cv.width, h: cv.height, top: at(Math.round(cv.height * 0.06)), bottom: at(Math.round(cv.height * 0.94)) };
  })()`);
  const green = px.top[1] > 150 && px.top[0] < 90 && px.top[2] < 90;
  const blue = px.bottom[2] > 150 && px.bottom[0] < 90 && px.bottom[1] < 90;
  ok('palco horizontal preserva o retrato inteiro (topo verde, base azul)', green && blue, JSON.stringify(px));
  await ev(`(() => { try { window.__castdeck.removeSource('test:portrait'); } catch {} return true; })()`);

  // 4) overlay e chat
  const ov = await req('/studios/' + sid + '/overlay', { method: 'POST', body: { titulo: 'API', texto: 'teste UI', segundos: 2 } });
  ok('overlay aceito', ov.status === 200, ov.texto);
  await esperar(500);
  ok('overlay aparece no compositor', await ev(`!!window.__castdeck?.comp?.pluginOverlay`));
  const chat = await req('/studios/' + sid + '/command', { method: 'POST', body: { tipo: 'chat.send', texto: 'chat api ui' } });
  ok('chat aceito', chat.status === 200, chat.texto);

  // 5) estado enriquecido
  ok('estado traz legenda/replay/vertical/destinos', !!st.legenda && !!st.replay && !!st.vertical && Array.isArray(st.destinos), JSON.stringify({ legenda: st.legenda, replay: st.replay, vertical: st.vertical }));
  ok('sem exceções JS no estúdio', erros.length === 0, erros.join(' | ').slice(0, 300));

  ws.close();
} catch (e) {
  falhas++;
  console.log('FALHA exceção:', e.message);
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
}
console.log(falhas ? `\nAPI_UI_FAIL (${falhas})` : '\nAPI_UI_OK');
process.exit(falhas ? 1 : 0);

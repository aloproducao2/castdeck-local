// Verifica layout e funcionalidade do redesenho da barra #gcbar no Estúdio (1440x900 e 1280x800).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4599, CDP = 9609;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-gcbar-' + crypto.randomBytes(4).toString('hex'));
const ART_DIR = 'C:/Users/migue/.gemini/antigravity/brain/1be6e379-07e0-4992-a9f5-e0fcc89695bb';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let falhou = false;
const ok = (nome, cond, info = '') => {
  if (!cond) falhou = true;
  console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 400)));
};

const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], {
  cwd: 'D:/REA',
  env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CASTDECK_DATA: DADOS, CASTDECK_RECORDINGS: path.join(DADOS, 'recordings'), NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' },
  stdio: 'ignore',
  windowsHide: true,
});

const perfil = path.join(os.tmpdir(), 'cd-gcbar-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${perfil}`,
  '--no-first-run',
  '--headless=new',
  '--window-size=1440,900',
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
  'about:blank',
], { stdio: 'ignore', windowsHide: true });

async function conectar(alvo) {
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0;
  const pend = new Map();
  const pageErrs = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.method === 'Runtime.exceptionThrown') {
      const det = m.params?.exceptionDetails;
      pageErrs.push(det?.exception?.description || det?.text || 'err');
    }
    if (m.id && pend.has(m.id)) {
      pend.get(m.id)(m);
      pend.delete(m.id);
    }
  });
  const cmd = (method, params = {}) => new Promise((res) => {
    const id = ++seq;
    const t = setTimeout(() => { pend.delete(id); res({ result: { exceptionDetails: { exception: { description: 'timeout' } } } }); }, 60000);
    pend.set(id, (m) => { clearTimeout(t); res(m); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (e) => {
    const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 500));
    return r.result?.result?.value;
  };
  await cmd('Runtime.enable');
  await cmd('Page.enable');
  return { ws, cmd, ev, pageErrs };
}

try {
  let pronto = false;
  for (let i = 0; i < 60 && !pronto; i++) {
    await esperar(500);
    try { pronto = (await fetch(BASE + '/')).ok; } catch {}
  }
  ok('servidor subiu', pronto);

  const est = await fetch(BASE + '/api/studios', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'GcBarTest' }),
  }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  ok('estudio criado', !!sid);

  // Semeia 3 GCs identicos aos da captura do usuario
  await fetch(BASE + `/api/studios/${sid}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      banners: [
        { id: 'b1', title: 'MILICIANO', subtitle: 'FLAVIO MENTI...', style: 'news', color: '#7c5cff' },
        { id: 'b2', title: 'Maria Silva', subtitle: 'Repórter ao vivo', style: 'news', color: '#7c5cff' },
        { id: 'b3', title: 'Maria Silva2', subtitle: 'Comentarista', style: 'default', color: '#7c5cff' },
      ],
    }),
  });

  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) {
    await esperar(400);
    try { alvo = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  const page = await conectar(alvo);
  await page.cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  for (let i = 0; i < 40; i++) {
    if (await page.ev(`!!document.querySelector('#lb-go') || !!document.querySelector('#gcbar')`)) break;
    await esperar(250);
  }
  await page.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 60; i++) {
    if (await page.ev(`!!document.querySelector('#gcbar .deck-row-2')`)) break;
    await esperar(300);
  }
  for (let i = 0; i < 18; i++) {
    if (await page.ev(`!!document.querySelector('#studio-tour:not([hidden])')`)) {
      await page.ev(`document.querySelector('#studio-tour-skip')?.click()`);
      await esperar(250);
      break;
    }
    await esperar(200);
  }
  await page.ev(`document.querySelectorAll('.toast').forEach((t) => t.remove())`);
  await esperar(400);

  const g1440 = await page.ev(`(() => {
    const bar = document.querySelector('#gcbar');
    const r1 = bar.querySelector('.deck-row-1');
    const r2 = bar.querySelector('.deck-row-2');
    const br = bar.getBoundingClientRect();
    const b1 = r1.getBoundingClientRect();
    const b2 = r2.getBoundingClientRect();
    const gc = bar.querySelector('.deck-gc').getBoundingClientRect();
    const dsk = bar.querySelector('#deck-dsk').getBoundingClientRect();
    const clr = bar.querySelector('#deck-clear').getBoundingClientRect();
    const med = bar.querySelector('#deck-media').getBoundingClientRect();
    const wg = bar.querySelector('#deck-wg').getBoundingClientRect();
    const dir = bar.querySelector('#deck-dir').getBoundingClientRect();
    return {
      barH: Math.round(br.height),
      barTop: Math.max(0, Math.round(br.top) - 16),
      barLeft: Math.max(0, Math.round(br.left) - 16),
      barW: Math.round(br.width) + 32,
      row1Aligned: Math.abs(gc.top - dsk.top) <= 1 && Math.abs(dsk.top - clr.top) <= 1 && Math.round(b1.height) <= 38,
      row2Aligned: Math.abs(med.top - wg.top) <= 1 && Math.abs(wg.top - dir.top) <= 1 && Math.round(b2.height) <= 38,
      noOverflow: bar.scrollWidth <= bar.clientWidth + 1 && r1.scrollWidth <= r1.clientWidth + 1 && r2.scrollWidth <= r2.clientWidth + 1,
      pills: document.querySelectorAll('#gcbar .gc-pill').length,
      hasCoreIds: !!document.querySelector('#gcbar #gc-off') && !!document.querySelector('#gc-quick') && !!document.querySelector('#deck-media') && !!document.querySelector('#deck-clear') && !!document.querySelector('#dm-add'),
      clearEmojiGone: !bar.innerText.includes('⏹') && !bar.innerText.includes('🕒') && !bar.innerText.includes('⚙'),
    };
  })()`);

  ok('1440: IDs originais preservados', g1440.hasCoreIds);
  ok('1440: barra compacta em 2 faixas (sem 3a linha)', g1440.barH > 55 && g1440.barH < 85, JSON.stringify(g1440));
  ok('1440: linha 1 e linha 2 alinhadas sem quebra', g1440.row1Aligned && g1440.row2Aligned, JSON.stringify(g1440));
  ok('1440: zero overflow horizontal e sem emojis', g1440.noOverflow && g1440.clearEmojiGone, JSON.stringify(g1440));
  ok('1440: 3 pilulas de GC visiveis', g1440.pills === 3, g1440.pills);

  // Testa colocar GC e widget no ar + Limpar Tela
  await page.ev(`document.querySelector('#gc-go')?.click(); document.querySelector('[data-wg-toggle="clock"]')?.click();`);
  await esperar(300);
  const onAirState = await page.ev(`({ onAir: document.querySelector('#gcbar')?.classList.contains('on-air'), clkOn: document.querySelector('[data-wg-toggle="clock"]')?.classList.contains('primary') })`);
  ok('GC e Widget ligam pela barra', onAirState.onAir && onAirState.clkOn, JSON.stringify(onAirState));

  const ssFull = await page.cmd('Page.captureScreenshot', { format: 'png' });
  if (ssFull.result?.data) fs.writeFileSync(path.join(ART_DIR, 'gcbar_redesign_1440.png'), Buffer.from(ssFull.result.data, 'base64'));
  const ssCrop = await page.cmd('Page.captureScreenshot', {
    format: 'png',
    clip: { x: g1440.barLeft, y: g1440.barTop, width: g1440.barW, height: g1440.barH + 32, scale: 2 },
  });
  if (ssCrop.result?.data) fs.writeFileSync(path.join(ART_DIR, 'gcbar_redesign_bar.png'), Buffer.from(ssCrop.result.data, 'base64'));

  // Desliga com Limpar Tela
  await page.ev(`document.querySelector('#deck-clear')?.click()`);
  await esperar(250);
  ok('Limpar Tela tira GC e widget do ar', await page.ev(`!document.querySelector('#gcbar')?.classList.contains('on-air') && !document.querySelector('[data-wg-toggle="clock"]')?.classList.contains('primary')`));

  // Testa viewport 1280x800 (notebook com painel lateral aberto)
  await page.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await esperar(500);
  const g1280 = await page.ev(`(() => {
    const bar = document.querySelector('#gcbar');
    const br = bar.getBoundingClientRect();
    const r1 = bar.querySelector('.deck-row-1');
    const r2 = bar.querySelector('.deck-row-2');
    return {
      barH: Math.round(br.height),
      noOverflow: bar.scrollWidth <= bar.clientWidth + 1 && r1.scrollWidth <= r1.clientWidth + 1 && r2.scrollWidth <= r2.clientWidth + 1,
    };
  })()`);
  ok('1280x800: barra cabe sem overflow horizontal', g1280.barH > 55 && g1280.barH <= 115 && g1280.noOverflow, JSON.stringify(g1280));
  const ss1280 = await page.cmd('Page.captureScreenshot', { format: 'png' });
  if (ss1280.result?.data) fs.writeFileSync(path.join(ART_DIR, 'gcbar_redesign_1280.png'), Buffer.from(ss1280.result.data, 'base64'));

  ok('sem erros JS no console', page.pageErrs.length === 0, JSON.stringify(page.pageErrs));
  await page.ws.close();
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  await esperar(400);
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {}
}

console.log(falhou ? 'GCBAR_REDESIGN_FALHOU' : 'GCBAR_REDESIGN_OK');
process.exit(falhou ? 1 : 0);

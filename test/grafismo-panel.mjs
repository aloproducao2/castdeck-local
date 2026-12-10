// E2E + screenshots do painel Grafismo (hub de GC): operador ao vivo, fita, letreiro.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4618, CDP = 9628;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-gf-' + crypto.randomBytes(4).toString('hex'));
const ART_DIR = 'C:/Users/migue/.gemini/antigravity/brain/1be6e379-07e0-4992-a9f5-e0fcc89695bb';
const TAG = process.argv[2] || 'after';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], { cwd: 'D:/REA', env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CD_RTMP_PORT: '11937', CD_SRT_PORT: '18892', CD_MTX_API_PORT: '29990', CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' }, stdio: 'ignore', windowsHide: true });
const perfil = path.join(os.tmpdir(), 'cd-gf-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--headless=new', '--window-size=1440,900', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });

async function conectar(alvo) {
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0; const pend = new Map(); const pageErrs = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.method === 'Runtime.exceptionThrown') pageErrs.push(m.params?.exceptionDetails?.exception?.description || 'err');
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; const t = setTimeout(() => { pend.delete(id); res({}); }, 60000); pend.set(id, (m) => { clearTimeout(t); res(m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 700)); return r.result?.result?.value; };
  await cmd('Runtime.enable'); await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  return { ws, cmd, ev, pageErrs };
}
let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 600))); };
const shot = async (s, name) => { const r = await s.cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync(path.join(ART_DIR, name), Buffer.from(r.result.data, 'base64')); };

let studio;
try {
  let pronto = false;
  for (let i = 0; i < 120 && !pronto; i++) { await esperar(500); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  ok('servidor subiu', pronto);
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Grafismo' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  let alvo = null;
  for (let i = 0; i < 40 && !alvo; i++) { await esperar(300); try { alvo = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {} }
  studio = await conectar(alvo);
  await studio.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!document.querySelector('#lb-go')`)) break; await esperar(250); }
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!window.__castdeck?.mixer`)) break; await esperar(300); }
  for (let i = 0; i < 15; i++) { if (await studio.ev(`!!document.querySelector('#studio-tour:not([hidden])')`)) { await studio.ev(`document.querySelector('#studio-tour-skip')?.click()`); break; } await esperar(200); }

  await studio.ev(`(async () => {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    if (document.querySelector('.studio.side-mini')) document.querySelector('#btn-side-mini')?.click();
    document.querySelector('[data-tab="banners"]')?.click();
    await new Promise((r) => setTimeout(r, 500));
  })()`);
  await esperar(600);
  const info = await studio.ev(`(() => {
    const p = document.querySelector('#panel-banners');
    return {
      ok: !!p && p.offsetWidth > 0,
      w: p?.offsetWidth || 0,
      overflowX: p ? p.scrollWidth > p.clientWidth + 1 : null,
      tpls: p?.querySelectorAll('[data-gct]').length || 0,
      hasAir: !!p?.querySelector('#gc-air'),
      hasPrev: !!p?.querySelector('#gc-prev'),
    };
  })()`);
  ok('painel Grafismo abre', info.ok, JSON.stringify(info));
  ok('painel sem overflow horizontal', info.overflowX === false, JSON.stringify(info));
  ok('biblioteca e botão Colocar no ar presentes', info.tpls > 0 && info.hasAir && info.hasPrev, JSON.stringify(info));
  await shot(studio, `grafismo_${TAG}_titles.png`);

  // Fluxo principal: escolher título, preencher nome e colocar no ar
  const air = await studio.ev(`(async () => {
    const p = document.querySelector('#panel-banners');
    const first = p.querySelector('[data-gct]');
    first?.click();
    await new Promise((r) => setTimeout(r, 200));
    const name = p.querySelector('#gc-name') || p.querySelector('[data-gt-field]') || p.querySelector('#gc-headline');
    if (name) { name.value = 'Maria Silva'; name.dispatchEvent(new Event('input', { bubbles: true })); }
    const role = p.querySelector('#gc-role');
    if (role) { role.value = 'Repórter'; role.dispatchEvent(new Event('input', { bubbles: true })); }
    p.querySelector('#gc-air')?.click();
    await new Promise((r) => setTimeout(r, 400));
    const a = window.__castdeck?.S;
    return { active: a?.activeBanner || null, airline: document.querySelector('#gc-airline')?.classList.contains('on') };
  })()`);
  ok('Colocar no ar ativa o GC', !!air.active, JSON.stringify(air));
  await esperar(300);
  await shot(studio, `grafismo_${TAG}_onair.png`);

  // Cadastrar na fita e trocar para a aba Fita
  const bar = await studio.ev(`(async () => {
    const p = document.querySelector('#panel-banners');
    p.querySelector('#gc-save-banner')?.click();
    await new Promise((r) => setTimeout(r, 300));
    p.querySelector('[data-gf-view="bar"]')?.click();
    await new Promise((r) => setTimeout(r, 250));
    return { items: document.querySelectorAll('#panel-banners .banner-item').length };
  })()`);
  ok('GC cadastrado aparece na fita', bar.items >= 1, JSON.stringify(bar));
  await shot(studio, `grafismo_${TAG}_bar.png`);

  await studio.ev(`(async () => { document.querySelector('#panel-banners [data-gf-view="ticker"]')?.click(); await new Promise((r) => setTimeout(r, 250)); })()`);
  await shot(studio, `grafismo_${TAG}_ticker.png`);
  ok('sem erros JS no console', studio.pageErrs.length === 0, JSON.stringify(studio.pageErrs));
  studio.ws.close();
} catch (e) {
  falhou = true;
  console.log('ERRO:', e.message);
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  await esperar(300);
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {}
}
console.log(falhou ? '\nGRAFISMO_FAIL' : '\nGRAFISMO_OK');
process.exit(falhou ? 1 : 0);

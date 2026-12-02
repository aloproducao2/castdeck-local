// E2E: + Fontes → Adicionar mídia → Da biblioteca (separando Baixados de Gravações).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4609, CDP = 9619;
const BASE = `http://127.0.0.1:${PORTA}`;
const VIDEO = 'D:/REA/scratch/yt/replay-test.mp4';
const DADOS = path.join(os.tmpdir(), 'cd-lib-' + crypto.randomBytes(4).toString('hex'));
const RECS = path.join(os.tmpdir(), 'cd-lib-recs-' + crypto.randomBytes(4).toString('hex'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(RECS, { recursive: true });
fs.copyFileSync(VIDEO, path.join(RECS, 'Gravado teste.mp4'));
fs.copyFileSync(VIDEO, path.join(RECS, 'Baixado [YouTube].mp4'));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], { cwd: 'D:/REA', env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CASTDECK_DATA: DADOS, CASTDECK_RECORDINGS: RECS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' }, stdio: 'ignore', windowsHide: true });
const perfil = path.join(os.tmpdir(), 'cd-lib-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--headless=new', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });
async function conectar(alvo) {
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0; const pend = new Map();
  ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; const t = setTimeout(() => { pend.delete(id); res({ result: { exceptionDetails: { exception: { description: 'timeout' } } } }); }, 90000); pend.set(id, (m) => { clearTimeout(t); res(m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 700)); return r.result?.result?.value; };
  await cmd('Runtime.enable'); await cmd('Page.enable');
  return { ws, cmd, ev };
}
const listar = async () => (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json());
let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 600))); };

try {
  let pronto = false;
  for (let i = 0; i < 200 && !pronto; i++) { await esperar(600); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Biblioteca' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) { await esperar(500); try { alvo = (await listar()).find((t) => t.type === 'page' && !t.url.includes('/join/')); } catch {} }
  const studio = await conectar(alvo);
  await studio.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  await esperar(3000);
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!document.querySelector('#program-canvas')`)) break; await esperar(500); }
  await esperar(800);

  await studio.ev(`document.querySelector('#add-cam-tile')?.click()`);
  for (let i = 0; i < 20; i++) { if (await studio.ev(`!!document.querySelector('[data-pick="media"]')`)) break; await esperar(300); }
  await studio.ev(`document.querySelector('[data-pick="media"]')?.click()`);
  let addModal = null;
  for (let i = 0; i < 20; i++) {
    addModal = await studio.ev(`(() => ({ title: document.querySelector('.modal h3')?.textContent || '', library: !!document.querySelector('[data-media-src="library"]') }))()`);
    if (addModal?.library) break;
    await esperar(250);
  }
  ok('Adicionar mídia oferece computador ou biblioteca', /Adicionar mídia/i.test(addModal?.title || '') && addModal?.library === true, JSON.stringify(addModal));
  await studio.ev(`document.querySelector('[data-media-src="library"]')?.click()`);
  let lib = null;
  for (let i = 0; i < 30; i++) {
    lib = await studio.ev(`(() => ({
      tabs: [...document.querySelectorAll('#lib-tabs .lib-tab')].map((b) => b.textContent.replace(/\\s+/g, ' ').trim()),
      down: document.querySelectorAll('#lib-tabs [data-lib-tab="down"]').length,
      rec: document.querySelectorAll('#lib-tabs [data-lib-tab="rec"]').length,
      rows: document.querySelectorAll('#lib-list .lib-row').length,
    }))()`);
    if (lib?.down && lib?.rec) break;
    await esperar(400);
  }
  ok('biblioteca separa Baixados e Gravações', lib?.down === 1 && lib?.rec === 1 && lib.tabs.some((x) => /Baixados/i.test(x)) && lib.tabs.some((x) => /Gravações/i.test(x)), JSON.stringify(lib));
  const libShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (libShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/media-library.png', Buffer.from(libShot.result.data, 'base64'));
  const downCount = await studio.ev(`document.querySelector('#lib-n-down')?.textContent`);
  const recCount = await studio.ev(`document.querySelector('#lib-n-rec')?.textContent`);
  ok('contagens de baixados e gravações', downCount === '1' && recCount === '1', JSON.stringify({ downCount, recCount }));

  // abre Gravações e importa o arquivo gravado
  await studio.ev(`document.querySelector('#lib-tabs [data-lib-tab="rec"]')?.click()`);
  await esperar(300);
  const recName = await studio.ev(`document.querySelector('#lib-list .lib-row')?.dataset.libName || ''`);
  ok('lista de gravações mostra o arquivo', recName === 'Gravado teste.mp4', recName);
  await studio.ev(`document.querySelector('#lib-list .lib-row')?.click()`);
  let imported = null;
  for (let i = 0; i < 40; i++) {
    imported = await studio.ev(`(() => { const s = [...window.__castdeck.S.sources.values()].find((x) => x.recordingName === 'Gravado teste.mp4'); return s ? { id: s.id, kind: s.kind, label: s.label } : null; })()`);
    if (imported) break;
    await esperar(500);
  }
  ok('importa gravação da biblioteca sem recopiar arquivo', !!imported && imported.kind === 'media', JSON.stringify(imported));
  studio.ws.close();
} catch (e) {
  falhou = true;
  console.log('ERRO:', e.message);
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(RECS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {}
}
console.log(falhou ? '\nMEDIA_LIBRARY_FAIL' : '\nMEDIA_LIBRARY_OK');
process.exit(falhou ? 1 : 0);

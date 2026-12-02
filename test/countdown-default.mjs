// UI: contagem 3-2-1 vem LIGADA por padrão no diálogo Transmitir e a escolha fica salva.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4599, CDP = 9609;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-cnt-' + crypto.randomBytes(4).toString('hex'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], { cwd: 'D:/REA', env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' }, stdio: 'ignore', windowsHide: true });
const perfil = path.join(os.tmpdir(), 'cd-cnt-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--headless=new', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });
async function conectar(alvo) {
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0; const pend = new Map();
  ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; const t = setTimeout(() => { pend.delete(id); res({ result: { exceptionDetails: { exception: { description: 'timeout' } } } }); }, 90000); pend.set(id, (m) => { clearTimeout(t); res(m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 500)); return r.result?.result?.value; };
  await cmd('Runtime.enable'); await cmd('Page.enable');
  return { ws, cmd, ev };
}
const listar = async () => (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json());
let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 300))); };

try {
  let pronto = false;
  for (let i = 0; i < 200 && !pronto; i++) { await esperar(600); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Countdown' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) { await esperar(500); try { alvo = (await listar()).find((t) => t.type === 'page' && !t.url.includes('/join/')); } catch {} }
  const studio = await conectar(alvo);
  await studio.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  await esperar(4000);
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!document.querySelector('#program-canvas')`)) break; await esperar(500); }

  await studio.ev(`document.querySelector('#btn-live')?.click()`);
  let box = null;
  for (let i = 0; i < 20; i++) { box = await studio.ev(`(() => { const b = document.querySelector('#gl-count'); return b ? { checked: b.checked } : null; })()`); if (box) break; await esperar(300); }
  ok('diálogo Transmitir abriu com a contagem', !!box);
  ok('contagem 3-2-1 LIGADA por padrão', box?.checked === true, JSON.stringify(box));

  // desativa → fica salvo e o próximo diálogo abre desmarcado
  const off = await studio.ev(`(() => { const b = document.querySelector('#gl-count'); b.checked = false; b.dispatchEvent(new Event('change', { bubbles: true })); return window.__castdeck.S.brand.liveCountdown; })()`);
  ok('desativar salva a preferência', off === false, off);
  await studio.ev(`document.querySelector('.modal [data-close]')?.click()`);
  await esperar(400);
  await studio.ev(`document.querySelector('#btn-live')?.click()`);
  let box2 = null;
  for (let i = 0; i < 20; i++) { box2 = await studio.ev(`(() => { const b = document.querySelector('#gl-count'); return b ? b.checked : null; })()`); if (box2 !== null) break; await esperar(300); }
  ok('reabre DESMARCADA depois de desativar', box2 === false, box2);

  // liga de novo → salva e reabre marcada
  const on = await studio.ev(`(() => { const b = document.querySelector('#gl-count'); b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); return window.__castdeck.S.brand.liveCountdown; })()`);
  ok('religar salva a preferência', on === true, on);
  await studio.ev(`document.querySelector('.modal [data-close]')?.click()`);
  await esperar(400);
  await studio.ev(`document.querySelector('#btn-live')?.click()`);
  let box3 = null;
  for (let i = 0; i < 20; i++) { box3 = await studio.ev(`(() => { const b = document.querySelector('#gl-count'); return b ? b.checked : null; })()`); if (box3 !== null) break; await esperar(300); }
  ok('reabre MARCADA depois de religar', box3 === true, box3);
  studio.ws.close();
} catch (e) {
  falhou = true;
  console.log('ERRO:', e.message);
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {}
}
console.log(falhou ? '\nCOUNTDOWN_DEFAULT_FAIL' : '\nCOUNTDOWN_DEFAULT_OK');
process.exit(falhou ? 1 : 0);

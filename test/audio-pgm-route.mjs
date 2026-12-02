// E2E: recuperação do master em 0 e rota do áudio do PIP (ex.: browser) para o PGM.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4608, CDP = 9618;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-au-' + crypto.randomBytes(4).toString('hex'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], { cwd: 'D:/REA', env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' }, stdio: 'ignore', windowsHide: true });
const perfil = path.join(os.tmpdir(), 'cd-au-edge-' + crypto.randomBytes(3).toString('hex'));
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
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 500))); };
let studio;
async function entrar(alvoUrl) {
  const alvo = (await listar()).find((t) => t.type === 'page');
  studio = await conectar(alvo);
  await studio.cmd('Page.navigate', { url: alvoUrl });
  await esperar(3000);
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!window.__castdeck?.mixer`)) break; await esperar(500); }
}
try {
  let pronto = false;
  for (let i = 0; i < 200 && !pronto; i++) { await esperar(600); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Áudio' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  const url = `${BASE}/studio/${sid}?lang=pt`;
  await entrar(url);
  ok('mixer criado', !!(await studio.ev('!!window.__castdeck?.mixer')));

  // 1) master salvo em 0 não pode deixar o PGM mudo após reiniciar
  await studio.ev(`(() => {
    const d = JSON.parse(localStorage.getItem('castdeck.devices') || '{}');
    d.mixer = { ...(d.mixer || {}), master: 0 };
    localStorage.setItem('castdeck.devices', JSON.stringify(d));
  })()`);
  await studio.cmd('Page.reload');
  await esperar(3000);
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!window.__castdeck?.mixer`)) break; await esperar(500); }
  const master = await studio.ev('window.__castdeck.mixer.master');
  ok('master em 0 é restaurado para audível', master > 0.01, JSON.stringify({ master }));
  const savedMaster = await studio.ev(`JSON.parse(localStorage.getItem('castdeck.devices') || '{}').mixer?.master`);
  ok('preferência de master 0 é corrigida', savedMaster > 0.01, JSON.stringify({ savedMaster }));

  // 2) fonte usada no PIP (browser) precisa ir ao PGM mesmo fora do palco
  const route = await studio.ev(`(async () => {
    const a = window.__castdeck, m = a.mixer;
    const ctx = m.ctx;
    await ctx.resume().catch(() => {});
    const dest = ctx.createMediaStreamDestination();
    const osc = ctx.createOscillator();
    osc.connect(dest); osc.start();
    const el = document.createElement('video');
    a.S.sources.set('fake-browser', { id: 'fake-browser', kind: 'browser', label: 'Browser teste', el, ownerId: 'host', camOff: false });
    m.addStream('fake-browser:audio', dest.stream, { ownerId: 'host', stageKey: 'fake-browser', monitor: true });
    a.S.brand.pip = { ...(a.S.brand.pip || {}), enabled: false, id: 'fake-browser', volume: 100, muted: false };
    a.setStage([]);
    document.querySelector('#btn-pip')?.click();
    await new Promise((r) => setTimeout(r, 350));
    const ch = m.sources.get('fake-browser:audio');
    return { routeProgram: ch?.route?.program ?? null, gain: ch?.toProgram?.gain?.value ?? null, pip: !!a.S.brand.pip?.enabled };
  })()`);
  ok('PIP liga e rota áudio para o PGM', route?.pip === true && route?.routeProgram === true && route?.gain > 0.5, JSON.stringify(route));

  // desligar o PIP devolve a rota ao estágio normal
  const off = await studio.ev(`(async () => {
    const a = window.__castdeck, m = a.mixer;
    a.S.brand.pip = { ...(a.S.brand.pip || {}), enabled: true };
    document.querySelector('#btn-pip')?.click();
    await new Promise((r) => setTimeout(r, 350));
    const ch = m.sources.get('fake-browser:audio');
    return { routeProgram: ch?.route?.program ?? null, gain: ch?.toProgram?.gain?.value ?? null, pip: !!a.S.brand.pip?.enabled };
  })()`);
  ok('desligar PIP mantém o browser no PGM por padrão', off?.pip === false && off?.routeProgram === true && off?.gain > 0.5, JSON.stringify(off));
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
console.log(falhou ? '\nAUDIO_PGM_FAIL' : '\nAUDIO_PGM_OK');
process.exit(falhou ? 1 : 0);

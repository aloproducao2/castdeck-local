// E2E: duplicar uma mídia (vídeo), remover uma das cópias e depois a original sem perder nem apagar o arquivo.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4607, CDP = 9617;
const BASE = `http://127.0.0.1:${PORTA}`;
const VIDEO = 'D:/REA/scratch/yt/replay-test.mp4';
const DADOS = path.join(os.tmpdir(), 'cd-md-' + crypto.randomBytes(4).toString('hex'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], { cwd: 'D:/REA', env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' }, stdio: 'ignore', windowsHide: true });
const perfil = path.join(os.tmpdir(), 'cd-md-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--headless=new', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });
async function conectar(alvo) {
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0; const pend = new Map();
  ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; const t = setTimeout(() => { pend.delete(id); res({ result: { exceptionDetails: { exception: { description: 'timeout' } } } }); }, 90000); pend.set(id, (m) => { clearTimeout(t); res(m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 700)); return r.result?.result?.value; };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('DOM.enable');
  return { ws, cmd, ev };
}
const listar = async () => (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json());
let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 500))); };

try {
  let pronto = false;
  for (let i = 0; i < 200 && !pronto; i++) { await esperar(600); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Mídia dup' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) { await esperar(500); try { alvo = (await listar()).find((t) => t.type === 'page' && !t.url.includes('/join/')); } catch {} }
  const studio = await conectar(alvo);
  await studio.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }).catch(() => {});
  await studio.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  await esperar(3000);
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!document.querySelector('#program-canvas')`)) break; await esperar(500); }
  await studio.ev(`window.__castdeck.renderTab('media')`);
  await esperar(700);
  const doc = await studio.cmd('DOM.getDocument', { depth: -1 });
  const q = await studio.cmd('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#media-file' });
  ok('campo de mídia existe', !!q.result?.nodeId);
  await studio.cmd('DOM.setFileInputFiles', { files: [VIDEO], nodeId: q.result.nodeId });
  let mediaId = null;
  for (let i = 0; i < 40 && !mediaId; i++) {
    mediaId = await studio.ev(`([...window.__castdeck.S.sources.values()].find((s) => s.kind === 'media') || {}).id || null`);
    if (!mediaId) await esperar(400);
  }
  ok('vídeo entrou como fonte', !!mediaId, mediaId);
  const fileBefore = await studio.ev(`(() => { const s = [...window.__castdeck.S.sources.values()].find((x) => x.kind === 'media'); return s ? { el: !!s.el, paused: s.el.paused, src: s.el.currentSrc || s.el.src } : null; })()`);
  ok('fonte de vídeo pronta', !!fileBefore && !!fileBefore.el, JSON.stringify(fileBefore));
  const actionTitle = await studio.ev(`[...document.querySelectorAll('[data-src-id="${mediaId}"] .acts button')].map((b) => b.title).join(' | ')`);

  const dup = await studio.ev(`(() => {
    const a = window.__castdeck;
    const orig = a.S.sources.get('${mediaId}');
    const d = a.duplicateSource('${mediaId}', { crop: { l: 0, r: 0.5, t: 0, b: 0 }, name: 'Mídia recorte' });
    return { id: d.id, derived: d.derivedFrom, sameEl: d.el === orig.el, defs: (a.S.brand.derivedSources || []).length };
  })()`);
  ok('duplicou a mídia compartilhando o vídeo', dup?.derived === mediaId && dup?.sameEl === true && dup?.defs === 1, JSON.stringify(dup));
  ok('card de mídia oferece remover sem apagar arquivo', /Remover fonte/i.test(actionTitle), actionTitle);

  await studio.ev(`window.__castdeck.setStage(['${mediaId}'])`);
  await esperar(400);
  const route = await studio.ev(`(() => {
    const a = window.__castdeck;
    const ch = a.mixer.sources.get('${mediaId}');
    return { stage: a.S.stage.includes('${mediaId}'), toProgram: ch?.toProgram?.gain?.value, bus: a.mixer.programBus.gain.value, master: a.mixer.master };
  })()`);
  ok('mídia no palco roteia áudio para o PGM', route?.toProgram > 0.5 && route?.bus > 0.01, JSON.stringify(route));
  const afterDupRemove = await studio.ev(`(() => {
    const a = window.__castdeck;
    a.removeSource('${dup.id}');
    const orig = a.S.sources.get('${mediaId}');
    return { dupGone: !a.S.sources.has('${dup.id}'), orig: !!orig, defs: (a.S.brand.derivedSources || []).length, paused: orig?.el?.paused ?? null };
  })()`);
  ok('remover a duplicata mantém a original e o arquivo', afterDupRemove?.dupGone && afterDupRemove?.orig && afterDupRemove.defs === 0, JSON.stringify(afterDupRemove));
  ok('arquivo continua no disco', fs.existsSync(VIDEO), VIDEO);

  const afterOrigRemove = await studio.ev(`(() => {
    const a = window.__castdeck;
    a.removeSource('${mediaId}');
    return { gone: !a.S.sources.has('${mediaId}') };
  })()`);
  ok('remove a fonte original sem tentar apagar o arquivo', afterOrigRemove?.gone === true, JSON.stringify(afterOrigRemove));
  ok('arquivo preservado após remover a fonte', fs.existsSync(VIDEO), VIDEO);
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
console.log(falhou ? '\nMEDIA_DUP_FAIL' : '\nMEDIA_DUP_OK');
process.exit(falhou ? 1 : 0);

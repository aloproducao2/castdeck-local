// Rodapé permanente (CastDeck + versão + link) e analytics embutido em todas as páginas do app.
// Uso: node test/footer-analytics-e2e.mjs
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4462;
const CDP = 9494;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-footer-' + crypto.randomBytes(4).toString('hex'));
let falhas = 0;
const ok = (n, c, i = '') => { if (!c) falhas++; console.log((c ? 'OK   ' : 'FALHA') + ' ' + n + (c ? '' : ' :: ' + String(i).slice(0, 350))); };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join(process.cwd(), 'server', 'index.js')], {
  env: { ...process.env, PORT: String(PORTA), CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' },
  stdio: 'ignore', windowsHide: true,
});
const perfil = path.join(os.tmpdir(), 'cd-footer-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--headless=new',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

try {
  let pronto = false;
  for (let i = 0; i < 160 && !pronto; i++) { await esperar(400); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  ok('servidor subiu', pronto);
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Footer' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  const health = await fetch(BASE + '/api/health').then((r) => r.json());
  const versao = String(health.version || '');
  ok('health informa versão', /^\d+\.\d+\.\d+$/.test(versao), JSON.stringify(health).slice(0, 120));

  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) { await esperar(400); try { alvo = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {} }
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
  await cmd('Runtime.enable'); await cmd('Page.enable');

  // Páginas representativas: painel, estúdio, convidado, câmera, chat, voto, projetor e saída.
  const paginas = [
    ['painel', '/'],
    ['estúdio', `/studio/${sid}`],
    ['convidado', '/join.html'],
    ['câmera', '/cam.html'],
    ['chat', '/msg.html'],
    ['voto', '/vote.html'],
    ['projetor', '/projector.html'],
    ['saída', '/out.html'],
    ['companion', '/companion.html'],
  ];
  for (const [nome, rota] of paginas) {
    erros.length = 0;
    await cmd('Page.navigate', { url: BASE + rota });
    let f = null;
    for (let i = 0; i < 40 && !f; i++) {
      await esperar(300);
      try { f = await ev(`(() => { const a = document.getElementById('castdeck-footer'); if (!a || !a.dataset.version) return null; const s = getComputedStyle(a); return { text: a.innerText.replace(/\\s+/g, ' ').trim(), href: a.href, target: a.target, version: a.dataset.version, position: s.position, pointer: s.pointerEvents, z: s.zIndex, h: Math.round(a.getBoundingClientRect().height), w: Math.round(a.getBoundingClientRect().width) }; })()`); } catch {}
    }
    ok(`${nome}: rodapé com CastDeck e versão`, !!f && /CastDeck/.test(f.text) && f.version === versao && f.text.includes('v' + versao), JSON.stringify(f));
    ok(`${nome}: link para cast.flue.live em nova aba`, f?.href === 'https://cast.flue.live/' && f?.target === '_blank' && f?.position === 'fixed' && f?.pointer === 'auto' && f?.h <= 24 && f?.w <= 150, JSON.stringify(f));
    const an = await ev(`({ gtag: typeof window.gtag === 'function', id: window.CastDeckAnalytics?.id || '', loader: document.querySelectorAll('script[data-castdeck-ga]').length, gaScripts: document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]').length, layer: Array.isArray(window.dataLayer) ? window.dataLayer.length : 0 })`);
    ok(`${nome}: analytics GA embutido (1 loader, ID fixo)`, an.gtag && an.id === 'G-6B798YQVS1' && an.loader === 1 && an.gaScripts <= 1 && an.layer > 0, JSON.stringify(an));
    ok(`${nome}: sem exceções JS`, erros.length === 0, erros.join(' | ').slice(0, 300));
  }
  ws.close();
} catch (e) {
  falhas++; console.log('FALHA exceção:', e.message);
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
}
console.log(falhas ? `\nFOOTER_ANALYTICS_FAIL (${falhas})` : '\nFOOTER_ANALYTICS_OK');
process.exit(falhas ? 1 : 0);

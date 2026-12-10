// Teste E2E Replay Pro: perfis por jogo com pastas próprias, até 99 categorias com cor viva,
// coluna Cor 1-clique, aba Todos sem categoria + deduplicação, altura de linhas -/+ e layout tablet remoto.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4596, CDP = 9606;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-rpro-' + crypto.randomBytes(4).toString('hex'));
const PROF_DIR = path.join(DADOS, 'jogo-custom-dir');
const ART_DIR = 'C:/Users/migue/.gemini/antigravity/brain/1be6e379-07e0-4992-a9f5-e0fcc89695bb';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], {
  cwd: 'D:/REA',
  env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CASTDECK_DATA: DADOS, CASTDECK_RECORDINGS: path.join(DADOS, 'recordings'), NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' },
  stdio: 'ignore',
  windowsHide: true,
});
const perfil = path.join(os.tmpdir(), 'cd-rpro-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${perfil}`,
  '--no-first-run',
  '--headless=new',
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
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.id && pend.has(m.id)) {
      pend.get(m.id)(m);
      pend.delete(m.id);
    }
  });
  const cmd = (method, params = {}) => new Promise((res) => {
    const id = ++seq;
    const t = setTimeout(() => { pend.delete(id); res({ result: { exceptionDetails: { exception: { description: 'timeout' } } } }); }, 90000);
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
  return { ws, cmd, ev };
}

const listar = async () => (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json());
let falhou = false;
const ok = (nome, cond, info = '') => {
  if (!cond) falhou = true;
  console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 400)));
};

try {
  let pronto = false;
  for (let i = 0; i < 200 && !pronto; i++) {
    await esperar(500);
    try { pronto = (await fetch(BASE + '/')).ok; } catch {}
  }
  const est = await fetch(BASE + '/api/studios', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'ReplayPro' }),
  }).then((r) => r.json());
  const sid = est.id || est.studio?.id;

  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) {
    await esperar(400);
    try { alvo = (await listar()).find((t) => t.type === 'page' && !t.url.includes('replay.html')); } catch {}
  }
  const studio = await conectar(alvo);
  await studio.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  await esperar(3500);
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) {
    if (await studio.ev(`!!document.querySelector('#program-canvas')`)) break;
    await esperar(400);
  }

  await studio.ev(`window.open('/replay.html','CastDeckReplayConsole','width=1440,height=900')`);
  let cAlvo = null;
  for (let i = 0; i < 40 && !cAlvo; i++) {
    await esperar(400);
    try { cAlvo = (await listar()).find((t) => t.url.includes('replay.html')); } catch {}
  }
  const replay = await conectar(cAlvo);
  await replay.cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await replay.cmd('Page.navigate', { url: `${BASE}/replay.html` });
  await esperar(2500);

  let dur = 0;
  for (let i = 0; i < 40 && dur < 5; i++) {
    await esperar(400);
    dur = await replay.ev(`window.opener.__castdeck.replayEngine.getStats?.().duration || 0`).catch(() => 0);
  }
  ok('buffer inicializado', dur >= 4, String(dur));

  // 1) Criar novo perfil por jogo com pasta própria
  await replay.ev(`document.querySelector('#rp-btn-profile-mgr')?.click()`);
  await esperar(300);
  await replay.ev(`(() => {
    document.querySelector('#rp-prof-new-name').value = 'Final Copa 2026';
    document.querySelector('#rp-prof-new-dir').value = ${JSON.stringify(PROF_DIR)};
    document.querySelector('#rp-prof-create-btn').click();
  })()`);
  await esperar(1200);
  await replay.ev(`document.querySelector('#rp-prof-done')?.click()`);
  await esperar(400);

  const profFile = fs.existsSync(path.join(PROF_DIR, 'profile.json'));
  const activeProfName = await replay.ev(`document.querySelector('#rp-profile-select')?.selectedOptions?.[0]?.textContent || ''`);
  ok('perfil por jogo criado com profile.json em pasta própria', profFile && activeProfName.includes('Final Copa 2026'), `${profFile} / ${activeProfName}`);

  // 2) Testar limite de até 99 categorias na API e restaurar conjunto enxuto + customizado
  const cats99 = Array.from({ length: 105 }, (_, i) => ({
    id: `cat-${i + 1}`,
    name: `Cat ${i + 1}`,
    color: i % 2 === 0 ? '#22c55e' : '#38bdf8',
  }));
  const capRes = await fetch(BASE + '/api/replay/categories', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ categories: cats99 }),
  }).then((r) => r.json());
  ok('API aceita até 99 categorias e limita excedente', Array.isArray(capRes.categories) && capRes.categories.length === 99, String(capRes.categories?.length));

  // Restaura categorias limpas para testes visuais + adiciona categoria nova "ESCANTEIO"
  const cleanCats = [
    { id: 'gol', name: 'GOL', color: '#22c55e' },
    { id: 'falta', name: 'FALTA', color: '#f59e0b' },
    { id: 'var', name: 'VAR', color: '#38bdf8' },
    { id: 'defesa', name: 'DEFESA', color: '#14b8a6' },
    { id: 'escanteio', name: 'ESCANTEIO', color: '#a855f7' },
  ];
  await fetch(BASE + '/api/replay/categories', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ categories: cleanCats }),
  });
  await replay.cmd('Page.reload');
  await esperar(2500);

  // 3) Criar evento na aba Todos -> nasce SEM categoria; criar na aba GOL -> nasce COM categoria 'gol'
  await replay.ev(`document.querySelector('[data-cat-tab="__all__"]')?.click()`);
  await esperar(200);
  await replay.ev(`(async () => {
    const eng = window.opener.__castdeck.replayEngine;
    const clip = await eng.createClip(3);
    window.__tmpClip = clip;
    return !!clip;
  })()`);
  await replay.ev(`document.querySelector('#rp-btn-save-clip')?.click()`);
  await esperar(1200);
  const evTodosCats = await replay.ev(`document.querySelector('.bc-clip-card')?.dataset?.catIds || ''`);
  ok('evento criado na aba Todos nasce sem categoria', evTodosCats === '', JSON.stringify(evTodosCats));

  await replay.ev(`document.querySelector('[data-cat-tab="gol"]')?.click()`);
  await esperar(200);
  await replay.ev(`document.querySelector('#rp-btn-save-clip')?.click()`);
  await esperar(1200);
  const evGolCats = await replay.ev(`document.querySelector('.bc-clip-card')?.dataset?.catIds || ''`);
  ok('evento criado na aba GOL recebe categoria gol', evGolCats.includes('gol'), JSON.stringify(evGolCats));

  // Voltar à aba Todos e testar clique único na coluna Cor (abrir picker e atribuir Escanteio ao primeiro sem categoria)
  await replay.ev(`document.querySelector('[data-cat-tab="__all__"]')?.click()`);
  await esperar(300);
  await replay.ev(`(() => {
    const cards = [...document.querySelectorAll('.bc-clip-card')];
    const target = cards.find((c) => !c.dataset.catIds);
    target?.querySelector('.rp-col-color')?.click();
  })()`);
  await esperar(250);
  await replay.ev(`document.querySelector('#rp-cat-picker [data-pick-cat="escanteio"]')?.click()`);
  await esperar(700);
  const afterPick = await replay.ev(`[...document.querySelectorAll('.bc-clip-card')].some((c) => (c.dataset.catIds || '').includes('escanteio'))`);
  ok('coluna Cor atribui categoria com 1 clique no picker', afterPick === true);

  // Clique direto na aba Escanteio e clicar na coluna Cor remove em 1 clique e reatribui em 1 clique
  await replay.ev(`document.querySelector('[data-cat-tab="escanteio"]')?.click()`);
  await esperar(250);
  await replay.ev(`document.querySelector('.bc-clip-card .rp-col-color')?.click()`);
  await esperar(600);
  const removedOnTab = await replay.ev(`document.querySelectorAll('.bc-clip-card').length`);
  ok('clique na coluna Cor dentro de aba remove categoria em 1 clique', removedOnTab === 0, String(removedOnTab));

  // Reatribuir 'gol' via Todos no segundo card e testar cor viva mudando '#22c55e' -> '#ec4899' tanto em antigos quanto em novos
  await replay.ev(`document.querySelector('[data-cat-tab="__all__"]')?.click()`);
  await esperar(250);
  await replay.ev(`document.querySelector('#rp-btn-manage-cats')?.click()`);
  await esperar(300);
  await replay.ev(`(() => {
    const colorInp = document.querySelector('[data-cat-row="gol"] input[type="color"]');
    colorInp.value = '#ec4899';
    colorInp.dispatchEvent(new Event('input', { bubbles: true }));
    colorInp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await esperar(400);
  await replay.ev(`document.querySelector('#rp-cats-done')?.click()`);
  await esperar(500);

  // Criar mais um evento na aba GOL depois da troca de cor e checar que AMBOS (antigo e novo) usam #ec4899
  await replay.ev(`document.querySelector('[data-cat-tab="gol"]')?.click()`);
  await esperar(200);
  await replay.ev(`document.querySelector('#rp-btn-save-clip')?.click()`);
  await esperar(1200);
  const liveColors = await replay.ev(`(() => {
    const tabDot = document.querySelector('[data-cat-tab="gol"] .rp-cat-dot')?.style.backgroundColor || '';
    const swatches = [...document.querySelectorAll('.bc-clip-card .rp-color-swatch')].map((s) => getComputedStyle(s).backgroundColor);
    return { tabDot, swatches };
  })()`);
  ok('cor da aba vale ao vivo para eventos antigos e novos', liveColors.swatches.length >= 2 && liveColors.swatches.every((c) => c === liveColors.tabDot), JSON.stringify(liveColors));

  // 4) Isolamento entre perfis + volta para Final Copa 2026
  const defSel = await fetch(`${BASE}/api/replay/profiles/default/select`, { method: 'POST' }).then((r) => r.json());
  ok('perfil default isolado do perfil novo', Array.isArray(defSel.clips) && defSel.clips.length === 0, String(defSel.clips?.length));
  await fetch(`${BASE}/api/replay/profiles/final-copa-2026/select`, { method: 'POST' });

  // 5) Deduplicação na aba Todos
  await replay.ev(`(async () => {
    const eng = window.opener.__castdeck.replayEngine;
    const clip = await eng.createClip(3);
    if (clip) {
      await eng.saveClipToDisk(clip, { title: 'Duplicado 1', tag: '', categoryIds: [], markIn: 0.5, markOut: 2.5, speed: 0.5 });
      await eng.saveClipToDisk(clip, { title: 'Duplicado 2', tag: '', categoryIds: [], markIn: 0.5, markOut: 2.5, speed: 0.5 });
    }
    return true;
  })()`);
  await replay.cmd('Page.reload');
  await esperar(2500);
  await replay.ev(`document.querySelector('[data-cat-tab="__all__"]')?.click()`);
  await esperar(300);
  const beforeDedupe = await replay.ev(`document.querySelectorAll('.bc-clip-card').length`);
  await replay.ev(`document.querySelector('#rp-btn-dedupe')?.click()`);
  await esperar(1200);
  const afterDedupe = await replay.ev(`document.querySelectorAll('.bc-clip-card').length`);
  ok('deduplicação na aba Todos remove evento duplicado', afterDedupe < beforeDedupe, `${beforeDedupe} -> ${afterDedupe}`);

  // 6) Controle de altura de linhas - / +
  const hInit = await replay.ev(`Math.round(document.querySelector('.bc-clip-card').getBoundingClientRect().height)`);
  await replay.ev(`document.querySelector('#rp-row-plus')?.click()`);
  await replay.ev(`document.querySelector('#rp-row-plus')?.click()`);
  await esperar(200);
  const hPlus = await replay.ev(`Math.round(document.querySelector('.bc-clip-card').getBoundingClientRect().height)`);
  await replay.ev(`document.querySelector('#rp-row-minus')?.click()`);
  await replay.ev(`document.querySelector('#rp-row-minus')?.click()`);
  await replay.ev(`document.querySelector('#rp-row-minus')?.click()`);
  await esperar(200);
  const hMinus = await replay.ev(`Math.round(document.querySelector('.bc-clip-card').getBoundingClientRect().height)`);
  ok('botões - / + ajustam altura real das linhas', hPlus > hInit && hMinus < hPlus, `${hInit} -> +:${hPlus} -> -:${hMinus}`);

  // Ajusta de volta para altura confortável 42px e captura screenshot 1440x900
  await replay.ev(`document.querySelector('#rp-row-plus')?.click()`);
  await esperar(500);
  const shotDesktop = await replay.cmd('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(ART_DIR, 'replay_pro_desktop_1440.png'), Buffer.from(shotDesktop.result.data, 'base64'));
  ok('screenshot desktop 1440x900 capturado', fs.existsSync(path.join(ART_DIR, 'replay_pro_desktop_1440.png')));

  // 7) Controle Remoto Tablet 1024x700 (aba Replay)
  const key = await studio.ev(`window.__castdeck.S.outKey || ''`);
  const rt = await studio.cmd('Target.createTarget', { url: `${BASE}/remote/${sid}?k=${encodeURIComponent(key)}&tab=replay` });
  const rTid = rt.result?.targetId;
  let rInfo = null;
  for (let i = 0; i < 60; i++) {
    rInfo = (await listar()).find((t) => t.id === rTid) || (await listar()).find((t) => t.url.includes('/remote/'));
    if (rInfo?.webSocketDebuggerUrl) break;
    await esperar(250);
  }
  const remote = await conectar(rInfo);
  await remote.cmd('Emulation.setDeviceMetricsOverride', { width: 1024, height: 700, deviceScaleFactor: 1, mobile: false });
  await esperar(2500);
  const tabUi = await remote.ev(`(() => ({
    jog: !!document.querySelector('#rp-touch-jog'),
    events: document.querySelectorAll('.rp-ev-row').length,
    tabs: document.querySelectorAll('.rp-ev-tab').length,
    triggers: document.querySelectorAll('[data-act="replay-trigger"]').length
  }))()`);
  ok('controle remoto tablet exibe jog touch, 4 triggers e lista de eventos/categorias', tabUi.jog && tabUi.triggers === 4 && tabUi.events >= 1 && tabUi.tabs >= 2, JSON.stringify(tabUi));

  const shotTablet = await remote.cmd('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(ART_DIR, 'replay_pro_tablet_1024.png'), Buffer.from(shotTablet.result.data, 'base64'));
  ok('screenshot tablet 1024x700 capturado', fs.existsSync(path.join(ART_DIR, 'replay_pro_tablet_1024.png')));

  remote.ws.close();
  replay.ws.close();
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
console.log(falhou ? '\nREPLAY_PRO_FAIL' : '\nREPLAY_PRO_OK');
process.exit(falhou ? 1 : 0);

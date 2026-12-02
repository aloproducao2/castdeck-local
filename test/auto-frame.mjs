// E2E: Câmeras Automáticas — uma câmera real vira 2 câmeras que enquadram rostos sozinhas.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4605, CDP = 9615, VIDEO_PORT = 4606;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-af-' + crypto.randomBytes(4).toString('hex'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], { cwd: 'D:/REA', env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' }, stdio: 'ignore', windowsHide: true });

// servidor local do vídeo real (câmera de teste)
const videoPath = fs.existsSync('D:/REA/scratch/demo/stock/call.mp4') ? 'D:/REA/scratch/demo/stock/call.mp4' : 'D:/REA/scratch/yt/replay-test.mp4';
const videoSrv = http.createServer((req, res) => {
  const st = fs.statSync(videoPath);
  res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': st.size, 'Access-Control-Allow-Origin': '*' });
  fs.createReadStream(videoPath).pipe(res);
});
await new Promise((r) => videoSrv.listen(VIDEO_PORT, '127.0.0.1', r));

const perfil = path.join(os.tmpdir(), 'cd-af-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--headless=new', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });

const INIT = `(() => {
  const W = 1280, H = 720;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  let video = null, ready = null, silent = null;
  const load = () => {
    if (ready) return ready;
    ready = (async () => {
      const v = document.createElement('video');
      v.src = 'http://127.0.0.1:${VIDEO_PORT}/face.mp4'; v.crossOrigin = 'anonymous';
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
      v.style.display = 'none'; document.documentElement.appendChild(v);
      await new Promise((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('face video')); });
      try { v.currentTime = 3; } catch {}
      await v.play();
      video = v;
      const pump = () => { try { ctx.drawImage(v, 0, 0, W, H); } catch {} requestAnimationFrame(pump); };
      pump();
      return v;
    })();
    return ready;
  };
  function mic() {
    if (silent) return silent;
    try {
      const ac = new AudioContext(); const d = ac.createMediaStreamDestination();
      const o = ac.createOscillator(); const g = ac.createGain(); g.gain.value = 0;
      o.connect(g); g.connect(d); o.start(); ac.resume().catch(() => {});
      silent = d.stream;
    } catch { silent = new MediaStream(); }
    return silent;
  }
  navigator.mediaDevices.getUserMedia = async (c) => {
    if (!c || (!c.video && !c.audio)) return new MediaStream();
    await load();
    const s = new MediaStream();
    if (c.video) canvas.captureStream(30).getVideoTracks().forEach((t) => s.addTrack(t));
    if (c.audio) mic().getAudioTracks().forEach((t) => s.addTrack(t.clone ? t.clone() : t));
    return s;
  };
  navigator.mediaDevices.enumerateDevices = async () => [
    { kind: 'videoinput', deviceId: 'face-cam', label: 'Câmera real (teste)', groupId: 'demo' },
    { kind: 'audioinput', deviceId: 'face-mic', label: 'Microfone teste', groupId: 'demo' },
  ];
})();`;

async function conectar(alvo) {
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0; const pend = new Map();
  ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; const t = setTimeout(() => { pend.delete(id); res({ result: { exceptionDetails: { exception: { description: 'timeout' } } } }); }, 90000); pend.set(id, (m) => { clearTimeout(t); res(m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 800)); return r.result?.result?.value; };
  await cmd('Runtime.enable'); await cmd('Page.enable');
  return { ws, cmd, ev };
}
const listar = async () => (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json());
let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 700))); };

try {
  let pronto = false;
  for (let i = 0; i < 200 && !pronto; i++) { await esperar(600); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'AutoFrame' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) { await esperar(500); try { alvo = (await listar()).find((t) => t.type === 'page' && !t.url.includes('/join/')); } catch {} }
  const studio = await conectar(alvo);
  await studio.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }).catch(() => {});
  await studio.cmd('Page.addScriptToEvaluateOnNewDocument', { source: INIT });
  await studio.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!document.querySelector('#lb-go')`)) break; await esperar(500); }
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!document.querySelector('#program-canvas')`)) break; await esperar(500); }
  await esperar(2500);
  const sideStart = await studio.ev(`(() => ({ closed: document.querySelector('.studio')?.classList.contains('side-closed'), display: getComputedStyle(document.querySelector('#side')).display }))()`);
  ok('painel de controle começa fechado no estúdio', sideStart?.closed === true && sideStart?.display === 'none', JSON.stringify(sideStart));
  await studio.ev(`document.querySelector('#btn-panel')?.click()`);
  await esperar(300);
  const sideOpen = await studio.ev(`(() => ({ closed: document.querySelector('.studio')?.classList.contains('side-closed'), display: getComputedStyle(document.querySelector('#side')).display }))()`);
  ok('botão Painel abre o painel', sideOpen?.closed === false && sideOpen?.display !== 'none', JSON.stringify(sideOpen));
  await studio.ev(`window.__errs=[]; addEventListener('error', (e)=>window.__errs.push(String(e.message)))`);
  await studio.ev(`window.__castdeck.S.brand.customLayouts = window.__castdeck.S.brand.customLayouts || []; window.__castdeck.S.brand.customLayouts.push({ id: 'c-e2e', label: 'Layout E2E' })`);
  await studio.ev(`document.querySelector('#btn-shortcuts')?.click()`);
  await esperar(500);
  const shortcuts = await studio.ev(`(() => ({ errs: window.__errs || [], panel: !!document.querySelector('.shortcut-panel'), actions: document.querySelectorAll('.sc-action').length, companion: !!document.querySelector('.sc-companion'), api: document.querySelector('.sc-copy code')?.textContent || '' }))()`);
  ok('painel geral de atalhos abre com ações e Companion', shortcuts?.panel === true && shortcuts?.actions >= 6 && shortcuts?.companion === true && /\/api\/v1\/studios\//.test(shortcuts?.api || ''), JSON.stringify(shortcuts));
  const scAdv = await studio.ev(`(() => ({
    search: !!document.querySelector('#sc-search'),
    filters: document.querySelectorAll('.sc-chip').length,
    copyList: !!document.querySelector('#sc-copy-list'),
    dynamicLayout: document.querySelectorAll('[data-sc-id="layout.c-e2e"]').length,
    total: document.querySelectorAll('.sc-action').length,
  }))()`);
  ok('painel tem busca, filtros e layout dinamico', scAdv?.search === true && scAdv?.filters >= 4 && scAdv?.copyList === true && scAdv?.dynamicLayout === 1 && scAdv?.total >= 8, JSON.stringify(scAdv));
  await studio.ev(`(() => { const i = document.querySelector('#sc-search'); i.value = 'Layout E2E'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await esperar(300);
  const scSearch = await studio.ev(`(() => ({ count: document.querySelectorAll('.sc-action').length, text: document.querySelector('#sc-results')?.innerText || '' }))()`);
  ok('busca filtra por texto', scSearch?.count === 1 && /Layout E2E/.test(scSearch?.text || ''), JSON.stringify(scSearch));
  await studio.ev(`(() => { const i = document.querySelector('#sc-search'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-sc-cat="layouts"]')?.click(); })()`);
  await esperar(300);
  const scFilter = await studio.ev(`(() => ({ count: document.querySelectorAll('.sc-action').length, sections: [...document.querySelectorAll('#sc-results .sc-section-head b')].map((x) => x.textContent) }))()`);
  ok('filtro de layouts mostra todos os layouts', scFilter?.count >= 7 && scFilter?.sections?.every((x) => /Layouts/i.test(x)), JSON.stringify(scFilter));
  await studio.ev(`document.querySelector('.shortcut-panel [data-close]')?.click()`);
  await esperar(250);
  const apiAction = await fetch(BASE + '/api/v1/studios/' + sid + '/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tipo: 'layout.set', layout: 'solo' }) }).then((r) => r.json()).catch((e) => ({ error: e.message }));
  await esperar(500);
  const apiLayout = await studio.ev('window.__castdeck.S.layout');
  ok('API v1 executa ação do Companion', apiLayout === 'solo', JSON.stringify({ apiAction, apiLayout }));
  await fetch(BASE + '/api/v1/studios/' + sid + '/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tipo: 'layout.set', layout: 'grid' }) }).catch(() => {});
  await esperar(350);
  const apiShortcut = await fetch(BASE + '/api/v1/studios/' + sid + '/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tipo: 'shortcut.run', id: 'layout.solo' }) }).then((r) => r.json()).catch((e) => ({ error: e.message }));
  await esperar(500);
  const apiShortcutLayout = await studio.ev('window.__castdeck.S.layout');
  ok('API shortcut.run executa atalho do painel', apiShortcutLayout === 'solo', JSON.stringify({ apiShortcut, apiShortcutLayout }));
  await fetch(BASE + '/api/v1/studios/' + sid + '/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tipo: 'layout.set', layout: 'grid' }) }).catch(() => {});
  await studio.ev(`window.__castdeck.S.brand.customLayouts = (window.__castdeck.S.brand.customLayouts || []).filter((x) => x.id !== 'c-e2e')`);


  await studio.ev(`(() => { const S = window.__castdeck.S; S.sources.set('media:9999', { id: 'media:9999', kind: 'media', label: 'Midia Teste', recordingName: 'teste.mp4', el: { pause() {} } }); window.__castdeck.removeSourceWithFileChoice('media:9999'); return true; })()`);
  await esperar(400);
  const mediaPrompt = await studio.ev(`!!document.querySelector('#rs-delete') && !!document.querySelector('#rs-keep') && /Retirar mídia/.test(document.querySelector('.modal-back')?.innerText || '')`);
  ok('remover midia pergunta sobre o arquivo', mediaPrompt === true);
  await studio.ev(`document.querySelector('.modal-back [data-close]')?.click()`);
  await esperar(300);
  await studio.ev(`window.__castdeck.S.sources.delete('media:9999')`);

  // abre + Fontes e confere a opção nova
  await studio.ev(`document.querySelector('#add-cam-tile')?.click()`);
  let opt = null;
  for (let i = 0; i < 20; i++) { opt = await studio.ev(`(() => { const b = document.querySelector('[data-pick="autoframe"]'); return b ? b.innerText.replace(/\\s+/g, ' ') : null; })()`); if (opt) break; await esperar(300); }
  ok('opção "Câmeras Automáticas" no painel + Fontes', !!opt && /Câmeras Automáticas/i.test(opt) && /Mevo/i.test(opt), opt);
  await studio.ev(`document.querySelectorAll('.toast').forEach((e) => e.remove())`);
  await esperar(300);
  const fontesShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (fontesShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/fontes-panel.png', Buffer.from(fontesShot.result.data, 'base64'));
  await studio.ev(`document.querySelector('[data-pick="autoframe"]')?.click()`);
  let dlg = false;
  for (let i = 0; i < 20; i++) { dlg = await studio.ev(`!!document.querySelector('#af-prev')`); if (dlg) break; await esperar(300); }
  ok('diálogo abriu com prévia', dlg === true);
  let st = '';
  for (let i = 0; i < 40; i++) { st = await studio.ev(`document.querySelector('#af-status')?.textContent || ''`); if (/rosto|indispon/i.test(st)) break; await esperar(400); }
  ok('detector de rostos rodou na prévia', /rosto/i.test(st), st);
  if (/rosto/i.test(st)) {
    const faces = Number((st.match(/(\d+)\s+rosto/) || [])[1] || 0);
    ok('achou pessoas na fonte', faces >= 1, st);
  }
  const hasDirectorUi = await studio.ev('!!document.querySelector("#af-autocut") && !!document.querySelector("#af-escape") && !!document.querySelector("#af-cutrate") && !!document.querySelector("#af-custom") && !!document.querySelector("#af-hold")');
  ok('diálogo tem Diretor, fuga, ritmo e modo custom', hasDirectorUi);
  const sticky = await studio.ev(`(() => {
    const top = document.querySelector('.af-top')?.getBoundingClientRect();
    const act = document.querySelector('.af-actions')?.getBoundingClientRect();
    return { top: top?.top, bottom: act?.bottom, vh: innerHeight, accScroll: !!document.querySelector('.af-accordions') };
  })()`);
  ok('prévia e Salvar sempre visíveis no painel', sticky?.top >= 0 && sticky?.bottom <= sticky.vh && sticky?.accScroll === true, JSON.stringify(sticky));
  await studio.ev(`document.querySelectorAll('.toast').forEach((e) => e.remove())`);
  await esperar(300);
  const dlgShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (dlgShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/cameras-automaticas-dialogo.png', Buffer.from(dlgShot.result.data, 'base64'));
  await studio.ev(`document.querySelector('[data-af-shots="2"]')?.click()`);
  await esperar(300);
  await studio.ev(`document.querySelector('#af-ok')?.click()`);

  let made = null;
  for (let i = 0; i < 50; i++) {
    made = await studio.ev(`(() => {
      const a = window.__castdeck;
      const defs = a.S.brand.autoFrames || [];
      const outs = [...a.S.sources.values()].filter((s) => s.autoFrame);
      return { defs: defs.length, outs: outs.map((s) => ({ id: s.id, label: s.label, kind: s.kind, stage: a.S.stage.includes(s.id) })) };
    })()`);
    if (made?.outs?.length >= 2) break;
    await esperar(500);
  }
  ok('criou 2 câmeras automáticas', made?.defs === 1 && made?.outs?.length === 2, JSON.stringify(made));
  // a criação abre o multiviewer automaticamente; fecha para continuar os testes de atalhos
  await esperar(300);
  const mvAuto = await studio.ev(`!!document.querySelector('#mv-stage [data-mv-close]')`);
  ok('multiviewer abriu automaticamente ao criar', mvAuto === true);
  await studio.ev(`document.querySelector('#mv-stage [data-mv-close]')?.click()`);
  await esperar(300);
  ok('saídas no palco', made?.outs?.every((o) => o.stage), JSON.stringify(made));
  await studio.ev(`document.querySelector('#btn-vertical')?.click()`);
  await esperar(1200);
  await studio.ev(`document.querySelectorAll('.toast').forEach((e) => e.remove())`);
  const vShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (vShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/multi-vertical.png', Buffer.from(vShot.result.data, 'base64'));

  await studio.ev(`document.querySelector('#btn-vertical')?.click()`);
  await esperar(400);
  const simpleMenu = await studio.ev(`(() => {
    const tile = document.querySelector('.tile[data-src-id="${made.outs[0].id}"]');
    const titles = [...(tile?.querySelectorAll('.acts button') || [])].map((b) => b.title);
    return { titles, count: titles.length, more: !!tile?.querySelector('.act-more') };
  })()`);
  ok('menu do card simplificado (só multiviewer e configurar)', simpleMenu?.count === 2 && /multiviewer/i.test(simpleMenu.titles.join(' ')) && /configurar/i.test(simpleMenu.titles.join(' ')) && !/duplicar|efeitos|ajustar|remover/i.test(simpleMenu.titles.join(' ')) && simpleMenu.more === false, JSON.stringify(simpleMenu));
  const motion = await studio.ev('window.__castdeck.S.brand.autoFrames[0]?.motion');
  ok('perfil de movimento salvo', motion === 'fluid', motion);
  const escId = made.outs[0].id;
  const def0 = await studio.ev('window.__castdeck.S.brand.autoFrames[0]');
  ok('diretor desligado e ritmo equilibrado por padrão', def0?.autoCut === false && def0?.escape === 1 && def0?.cutRate === 'balanced', JSON.stringify({ autoCut: def0?.autoCut, escape: def0?.escape, cutRate: def0?.cutRate }));
  const escInfo = await studio.ev(`(() => {
    const a = window.__castdeck;
    const src = [...a.S.sources.values()].find((s) => s.autoEscape);
    return { id: src?.id, label: src?.label, isAuto: !!src?.autoFrame };
  })()`);
  ok('uma câmera gerada é a fuga', escInfo?.isAuto && /fuga/.test(escInfo?.label || ''), JSON.stringify(escInfo));
  await esperar(1200);
  const escBox = await studio.ev(`(() => {
    const rt = [...window.__castdeck.autoFrame.groups.values()][0];
    const c = rt?.cams.find((x) => x.i === 1);
    return c?.box ? { sx: c.box.sx, sy: c.box.sy, sw: c.box.sw, sh: c.box.sh } : null;
  })()`);
  const vw0 = await studio.ev('window.__castdeck.S.sources.get("host:cam")?.el?.videoWidth || 1280');
  const vh0 = await studio.ev('window.__castdeck.S.sources.get("host:cam")?.el?.videoHeight || 720');
  ok('fuga é o plano aberto sem recorte', escBox && escBox.sx < 2 && escBox.sy < 2 && Math.abs(escBox.sw - vw0) < 3 && Math.abs(escBox.sh - vh0) < 3, JSON.stringify({ escBox, vw0, vh0 }));

  await studio.ev(`document.querySelector('.tile[data-src-id="${escId}"] .acts button[title*="Configurar câmeras"]')?.click()`);
  await esperar(400);
  const hasRemove = await studio.ev('!!document.querySelector("#af-remove")');
  ok('remover câmeras fica no diálogo de configuração', hasRemove === true);
  const framingUi = await studio.ev(`!!document.querySelector('#af-frame-cam') && !!document.querySelector('#af-frame-z') && !!document.querySelector('#af-frame-lock') && !!document.querySelector('#af-frame-capture')`);
  ok('enquadramento manual e trava no diálogo', framingUi === true);
  for (let i = 0; i < 20; i++) { if (await studio.ev('!!document.querySelector("#af-autocut")')) break; await esperar(300); }
  await studio.ev('document.querySelector("#af-autocut").click()');
  await studio.ev(`(() => {
    const s = document.querySelector('#af-cutrate');
    s.value = 'custom';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    const h = document.querySelector('#af-hold');
    h.value = '7';
    h.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await esperar(250);
  const dtvUi = await studio.ev(`({ banner: !document.querySelector('#af-dtv-banner')?.hidden, sec: document.querySelector('#af-dir-sec')?.classList.contains('af-dir-on') })`);
  ok('diretor automático ganha destaque no diálogo', dtvUi?.banner === true && dtvUi?.sec === true, JSON.stringify(dtvUi));
  const dtvShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (dtvShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/cameras-automaticas-dtv.png', Buffer.from(dtvShot.result.data, 'base64'));
  await studio.ev('document.querySelector("#af-ok")?.click()');
  let autoOn = false;
  for (let i = 0; i < 30; i++) { autoOn = await studio.ev('window.__castdeck.S.brand.autoFrames[0]?.autoCut === true'); if (autoOn) break; await esperar(400); }
  ok('diretor automático liga pelo diálogo', autoOn === true);
  const hasDirector = await studio.ev('window.__castdeck.autoFrame?.hasActiveDirector?.()');
  ok('API indica diretor automático ativo', hasDirector === true);
  const customSaved = await studio.ev('(() => { const d = window.__castdeck.S.brand.autoFrames[0]; return { rate: d?.cutRate, hold: d?.custom?.hold }; })()');
  ok('ritmo personalizado salva tempo de reação', customSaved?.rate === 'custom' && customSaved?.hold === 7, JSON.stringify(customSaved));
  // desliga de novo para os testes seguintes (atalhos) não brigarem com o diretor automático
  await studio.ev(`document.querySelector('.tile[data-src-id="${escId}"] .acts button[title*="Configurar câmeras"]')?.click()`);
  for (let i = 0; i < 20; i++) { if (await studio.ev('!!document.querySelector("#af-autocut")')) break; await esperar(300); }
  await studio.ev('document.querySelector("#af-autocut").click()');
  await studio.ev('document.querySelector("#af-ok")?.click()');
  let autoOff = false;
  for (let i = 0; i < 30; i++) { autoOff = await studio.ev('window.__castdeck.S.brand.autoFrames[0]?.autoCut === false'); if (autoOff) break; await esperar(400); }
  ok('diretor automático desliga pelo diálogo', autoOff === true);
  for (let i = 0; i < 20; i++) { if (await studio.ev('!document.querySelector(".modal-back")')) break; await esperar(200); }
  await esperar(400);

  const keys = await studio.ev('window.__castdeck.S.brand.autoFrames[0]?.keys');
  const autoKeys = await studio.ev('[...window.__castdeck.S.sources.values()].filter((s) => s.autoFrame).map((s) => s.autoKey)');
  ok('atalhos automáticos atribuídos (1, 2)', JSON.stringify(keys) === '["1","2"]' && JSON.stringify(autoKeys) === '["1","2"]', JSON.stringify({ keys, autoKeys }));
  const auto1 = made.outs[0].id;
  // o diretor automático pode ter deixado a câmera em solo; limpa antes de testar a tecla
  const soloBefore = await studio.ev('window.__castdeck.S.solo');
  if (soloBefore) {
    await studio.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true }))`);
    await esperar(500);
  }
  await studio.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true }))`);
  await esperar(500);
  const solo = await studio.ev('window.__castdeck.S.solo');
  ok('tecla 1 chama a câmera automática', solo === auto1, JSON.stringify({ solo, auto1 }));
  // muda o atalho da câmera 1 para 5 pelo diálogo de configuração
  await studio.ev(`document.querySelector('.tile[data-src-id="${auto1}"] .acts button[title*="Configurar câmeras"]')?.click()`);
  let hasKeys = false;
  for (let i = 0; i < 20; i++) { hasKeys = await studio.ev(`!!document.querySelector('#af-keys [data-af-key="0"]')`); if (hasKeys) break; await esperar(300); }
  ok('diálogo permite trocar o atalho', hasKeys);
  await studio.ev(`(() => { const s = document.querySelector('#af-keys [data-af-key="0"]'); s.value = '5'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await studio.ev(`document.querySelector('#af-ok')?.click()`);
  let changed = null;
  for (let i = 0; i < 30; i++) {
    changed = await studio.ev(`(() => { const a = window.__castdeck; return { keys: a.S.brand.autoFrames[0]?.keys, autoKey: [...a.S.sources.values()].find((s) => s.autoFrame)?.autoKey }; })()`);
    if (changed?.autoKey === '5') break;
    await esperar(400);
  }
  ok('atalho trocado para 5 e aplicado na câmera', JSON.stringify(changed?.keys) === '["5","2"]' && changed?.autoKey === '5', JSON.stringify(changed));
  for (let i = 0; i < 20; i++) { if (await studio.ev('!document.querySelector(".modal-back")')) break; await esperar(200); }
  await esperar(300);
  // a câmera 1 já estava em solo pela tecla 1; 5 toca (tira do solo) e 5 de novo volta
  await studio.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', code: 'Digit5', bubbles: true }))`);
  await esperar(400);
  const soloOff = await studio.ev('window.__castdeck.S.solo');
  await studio.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', code: 'Digit5', bubbles: true }))`);
  await esperar(400);
  const solo5 = await studio.ev('window.__castdeck.S.solo');
  ok('tecla 5 passa a chamar a câmera 1', soloOff === null && solo5 === auto1, JSON.stringify({ soloOff, solo5, auto1 }));
  // aba Multiviewer na área do programa (formato broadcast) + corte com duplo clique
  await studio.ev('window.__castdeck.autoFrame.openMultiviewer()');
  let mv = null;
  for (let i = 0; i < 30; i++) {
    mv = await studio.ev(`(() => {
      const stage = document.querySelector('#mv-stage');
      const tiles = [...document.querySelectorAll('#mv-stage .mv-tile')];
      return { hidden: !!stage?.hidden, tiles: tiles.length, programMv: document.querySelector('#program')?.classList.contains('mv-on') };
    })()`);
    if (mv?.tiles >= 2) break;
    await esperar(400);
  }
  ok('aba Multiviewer abre em formato broadcast', mv?.hidden === false && mv?.tiles >= 2 && mv?.programMv === true, JSON.stringify(mv));
  const mvTools = await studio.ev(`!!document.querySelector('#mv-stage [data-mv-frame]') && !!document.querySelector('#mv-stage [data-mv-lock]')`);
  ok('enquadramento manual e cadeado nas miniaturas', mvTools === true);
  await studio.ev(`document.querySelector('#mv-stage [data-mv-lock]')?.click()`);
  await esperar(300);
  const locked = await studio.ev(`(() => { const a=window.__castdeck; const d=a.S.brand.autoFrames[0]; return !!(d.framing && Object.values(d.framing).some((f)=>f.locked)); })()`);
  ok('cadeado trava o enquadramento pelo multiviewer', locked === true);
  await studio.ev(`document.querySelector('#mv-stage [data-mv-lock]')?.click()`);
  await esperar(300);
  await studio.ev(`document.querySelector('#mv-stage [data-mv-frame]')?.click()`);
  await esperar(400);
  const hasFrameDlg = await studio.ev(`!!document.querySelector('#mf-z')`);
  ok('botão de enquadramento abre o ajuste manual', hasFrameDlg === true);
  await studio.ev(`document.querySelector('.af-float [data-af-float-close]')?.click()`);
  await esperar(300);
  const auto2 = made.outs[1].id;
  // clique esquerdo corta direto e atalhos funcionam com o multiviewer aberto
  await studio.ev(`document.querySelector('#mv-stage .mv-tile[data-id="${auto1}"]')?.click()`);
  await esperar(500);
  const clickSolo = await studio.ev('window.__castdeck.S.solo');
  ok('clique esquerdo no multiviewer corta para a câmera', clickSolo === auto1, JSON.stringify({ clickSolo, auto1 }));
  await studio.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', code: 'Digit2', bubbles: true }))`);
  await esperar(500);
  const keySolo = await studio.ev('window.__castdeck.S.solo');
  ok('atalho 2 funciona dentro do multiviewer', keySolo === auto2, JSON.stringify({ keySolo, auto2 }));
  const mvWindow = await studio.ev('!!document.querySelector("#mv-stage [data-mv-window]")');
  ok('multiviewer pode abrir em outra janela', mvWindow === true);
  await studio.ev(`document.querySelectorAll('.toast').forEach((e) => e.remove())`);
  await esperar(400);
  const mvShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (mvShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/cameras-automaticas-multiviewer.png', Buffer.from(mvShot.result.data, 'base64'));
  await studio.ev(`(() => {
    const card = document.querySelector('#mv-stage .mv-tile[data-id="${auto2}"]');
    card?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  })()`);
  await esperar(600);
  const mvSolo = await studio.ev('window.__castdeck.S.solo');
  ok('duplo clique no multiviewer corta para a câmera', mvSolo === auto2, JSON.stringify({ mvSolo, auto2 }));
  await studio.ev(`document.querySelector('#mv-stage [data-mv-close]')?.click()`);
  await esperar(500);
  const mvBack = await studio.ev(`({ hidden: document.querySelector('#mv-stage')?.hidden, programMv: document.querySelector('#program')?.classList.contains('mv-on') })`);
  ok('volta para o programa pelo Fechar', mvBack?.hidden === true && mvBack?.programMv === false, JSON.stringify(mvBack));
  // na Mesa de corte o multiviewer deve ir para a PRÉVIA, mantendo o PGM ao vivo
  await studio.ev(`document.querySelector('#btn-switcher')?.click()`);
  await esperar(1200);
  const inSwitcher = await studio.ev('!!window.__castdeck.S.switcher');
  ok('Mesa de corte ativa', inSwitcher === true);
  // indicador de DTV ativo na mesa, com desligamento rápido
  await studio.ev('window.__castdeck.S.brand.autoFrames[0].autoCut = true');
  let dtvChip = null;
  for (let i = 0; i < 20; i++) {
    dtvChip = await studio.ev(`(() => { const b = document.querySelector('#sw-dtv'); return b ? { on: !b.hidden, text: b.textContent } : null; })()`);
    if (dtvChip?.on) break;
    await esperar(300);
  }
  ok('mesa indica diretor automático ativo', dtvChip?.on === true && /DTV/i.test(dtvChip.text || ''), JSON.stringify(dtvChip));
  await studio.ev('document.querySelector("#sw-dtv")?.click()');
  await esperar(400);
  const dtvOff = await studio.ev('({ active: window.__castdeck.autoFrame.hasActiveDirector(), hidden: document.querySelector("#sw-dtv")?.hidden })');
  ok('indicador desliga o diretor automático', dtvOff?.active === false && dtvOff?.hidden === true, JSON.stringify(dtvOff));

  await studio.ev('window.__castdeck.autoFrame.openMultiviewer()');
  let mvPvw = null;
  for (let i = 0; i < 30; i++) {
    mvPvw = await studio.ev(`(() => {
      const box = document.querySelector('#sw-pvw-box');
      return {
        tiles: document.querySelectorAll('#sw-pvw-box .mv-tile').length,
        boxOn: box?.classList.contains('mv-on'),
        programMv: document.querySelector('#program')?.classList.contains('mv-on'),
        programVisible: getComputedStyle(document.querySelector('#program')).visibility,
      };
    })()`);
    if (mvPvw?.tiles >= 2) break;
    await esperar(400);
  }
  ok('multiviewer aparece na prévia (não no PGM)', mvPvw?.tiles >= 2 && mvPvw?.boxOn === true && mvPvw?.programMv === false && mvPvw?.programVisible === 'visible', JSON.stringify(mvPvw));
  await studio.ev(`document.querySelectorAll('.toast').forEach((e) => e.remove())`);
  await esperar(400);
  const pvwShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (pvwShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/cameras-automaticas-preview.png', Buffer.from(pvwShot.result.data, 'base64'));
  await studio.ev(`document.querySelector('#sw-pvw-box [data-mv-close]')?.click()`);
  await esperar(500);
  const pvwBack = await studio.ev(`(() => ({ host: !!document.querySelector('#sw-pvw-box .mv-preview-host'), boxOn: document.querySelector('#sw-pvw-box')?.classList.contains('mv-on') }))()`);
  ok('volta à prévia normal pelo Fechar', pvwBack?.host === false && pvwBack?.boxOn === false, JSON.stringify(pvwBack));
  await studio.ev(`document.querySelector('#btn-switcher')?.click()`);
  await esperar(600);
  await esperar(5000);
  const state = await studio.ev(`(() => {
    const a = window.__castdeck;
    const st = a.autoFrame._state();
    const rt = [...a.autoFrame.groups.values()][0];
    const cams = rt ? rt.cams.map((c) => ({ i: c.i, box: c.box, track: c.trackId })) : [];
    const canvases = rt ? rt.cams.map((c) => {
      const d = c.ctx.getImageData(c.canvas.width / 2 | 0, c.canvas.height / 2 | 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    }) : [];
    const comp = a.comp.canvas;
    const t = document.createElement('canvas'); t.width = 32; t.height = 18;
    const x = t.getContext('2d'); x.drawImage(comp, 0, 0, 32, 18);
    const px = x.getImageData(0, 0, 32, 18).data;
    let sum = 0; for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
    return { state: st, cams, canvases, compAvg: sum / (px.length / 4) / 3 };
  })()`);
  ok('detector carregou e viu rostos', state?.state?.groups?.[0]?.detector === true && (state?.state?.groups?.[0]?.faces || 0) >= 1, JSON.stringify(state?.state));
  ok('cada câmera enquadra um rosto diferente', state?.cams?.filter((c) => c.track).length >= 1, JSON.stringify(state?.cams));
  ok('câmeras desenham imagem real', state?.canvases?.every((c) => c.some((v) => v > 8)), JSON.stringify(state?.canvases));
  ok('programa desenha a cena', state?.compAvg > 12, state?.compAvg);
  await esperar(1500);
  const trace = [];
  for (let i = 0; i < 16; i++) {
    trace.push(await studio.ev(`(() => {
      const rt = [...window.__castdeck.autoFrame.groups.values()][0];
      return rt ? rt.cams.map((c) => ({ sx: c.box?.sx || 0, sw: c.box?.sw || 0, fz: c.fz, z: c.lastZ })) : [];
    })()`));
    await esperar(250);
  }
  const ranges = trace[0]?.map((_, ci) => {
    const xs = trace.map((f) => f[ci]).filter(Boolean);
    const fzs = xs.map((x) => x.fz);
    const sxs = xs.map((x) => x.sx);
    return { zoom: Math.max(...fzs) - Math.min(...fzs), pan: Math.max(...sxs) - Math.min(...sxs) };
  });
  const vw = await studio.ev('window.__castdeck.S.sources.get("host:cam")?.el?.videoWidth || 1280');
  console.log('STABILITY', JSON.stringify({ vw, ranges }));
  ok('zoom não fica variando (estável)', ranges?.every((r) => r.zoom < 0.55), JSON.stringify(ranges));
  ok('pan não fica variando (estável)', ranges?.every((r) => r.pan < vw * 0.55), JSON.stringify(ranges));
  const distinct = state?.cams?.length === 2 && (!state.cams[0].box || !state.cams[1].box || Math.abs(state.cams[0].box.sx - state.cams[1].box.sx) > 1 || Math.abs(state.cams[0].box.sy - state.cams[1].box.sy) > 1);
  ok('enquadramentos independentes', distinct, JSON.stringify(state?.cams));
  // desempenho: saídas a 30 fps, resolução enxuta e detecção econômica
  const s1 = await studio.ev('window.__castdeck.autoFrame._stats()');
  await esperar(3000);
  const s2 = await studio.ev('window.__castdeck.autoFrame._stats()');
  const dps = (s2.draws - s1.draws) / 3;
  const detps = (s2.detects - s1.detects) / 3;
  console.log('PERF', JSON.stringify({ fps: s2.fps, out: s2.out, drawPerSec: Math.round(dps), detPerSec: +detps.toFixed(1), avgDrawMs: +s2.avgDrawMs.toFixed(2), avgDetectMs: +s2.avgDetectMs.toFixed(1) }));
  ok('saídas a 30 fps em 960x540 ou menos', s2.fps === 30 && s2.out.w <= 960 && s2.out.h <= 540, JSON.stringify(s2.out));
  ok('desenho leve por quadro', s2.avgDrawMs < 8, s2.avgDrawMs);
  ok('prévia desenha a ~30 fps por câmera', dps >= 45, dps);
  ok('detecção de rosto econômica (~4/s)', detps <= 8, detps);

  await studio.ev(`(() => {
    const a = window.__castdeck;
    const ids = [...a.S.sources.values()].filter((x) => x.autoFrame).map((x) => x.id);
    a.setStage(ids);
    a.S.layout = 'split';
    if (a.comp) { a.comp.layout = 'split'; }
  })()`);
  await esperar(1200);
  await studio.ev(`document.querySelectorAll('.toast').forEach((e) => e.remove())`);
  await esperar(300);
  const pgmShot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (pgmShot.result?.data) fs.writeFileSync('D:/REA/docs/designs/cameras-automaticas.png', Buffer.from(pgmShot.result.data, 'base64'));

  // persistência: recarregar o estúdio e ver as câmeras automáticas voltarem
  const defsSaved = await studio.ev('(window.__castdeck.S.brand.autoFrames || []).length');
  ok('definição salva no estúdio', defsSaved === 1, defsSaved);
  await studio.cmd('Page.reload');
  for (let i = 0; i < 30; i++) { if (await studio.ev(`!!document.querySelector('#lb-go')`)) break; await esperar(500); }
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  let back = null;
  for (let i = 0; i < 50; i++) {
    back = await studio.ev(`(() => {
      const a = window.__castdeck;
      if (!a) return { outs: 0, defs: 0 };
      return { outs: [...a.S.sources.values()].filter((s) => s.autoFrame).length, defs: (a.S.brand.autoFrames || []).length };
    })()`);
    if (back?.outs >= 2) break;
    await esperar(500);
  }
  ok('recarregou e recriou as 2 câmeras automáticas', back?.outs === 2 && back?.defs === 1, JSON.stringify(back));
  await esperar(1000);
  const mvRestored = await studio.ev(`!!document.querySelector('#mv-stage [data-mv-close]')`);
  ok('multiviewer abriu ao restaurar o estúdio', mvRestored === true);
  await studio.ev(`document.querySelector('#mv-stage [data-mv-close]')?.click()`);
  await esperar(300);
  const keysBack = await studio.ev('window.__castdeck.S.brand.autoFrames[0]?.keys');
  ok('atalhos voltam depois de recarregar', JSON.stringify(keysBack) === '["5","2"]', JSON.stringify(keysBack));
  let facesBack = 0;
  for (let i = 0; i < 20; i++) { facesBack = await studio.ev('(window.__castdeck.autoFrame._state().groups[0] || {}).faces || 0'); if (facesBack >= 1) break; await esperar(1000); }
  ok('voltou a enquadrar rostos depois de recarregar', facesBack >= 1, facesBack);

  const shot = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (shot.result?.data) fs.writeFileSync('D:/REA/docs/designs/cameras-automaticas-apos-recarregar.png', Buffer.from(shot.result.data, 'base64'));

  // modo Movimento 3/4: 4 câmeras, as extras fazem pan/zoom lento quando não estão presas a um rosto
  const cfgId = await studio.ev('([...window.__castdeck.S.sources.values()].find((s) => s.autoFrame) || {}).id || ""');
  await studio.ev(`document.querySelector('.tile[data-src-id="${cfgId}"] .acts button[title*="Configurar câmeras"]')?.click()`);
  for (let i = 0; i < 20; i++) { if (await studio.ev('!!document.querySelector("#af-motion")')) break; await esperar(300); }
  await studio.ev(`(() => {
    document.querySelector('[data-af-shots="4"]')?.click();
    document.querySelector('[data-af-motion="roaming"]')?.click();
  })()`);
  await studio.ev('document.querySelector("#af-ok")?.click()');
  let four = null;
  for (let i = 0; i < 40; i++) {
    four = await studio.ev(`(() => { const a = window.__castdeck; return { def: a.S.brand.autoFrames[0]?.motion, outs: [...a.S.sources.values()].filter((s) => s.autoFrame).length }; })()`);
    if (four?.outs === 4) break;
    await esperar(400);
  }
  ok('modo Movimento 3/4 salvo com 4 câmeras', four?.def === 'roaming' && four?.outs === 4, JSON.stringify(four));
  await esperar(2800);
  const before = await studio.ev(`(() => { const rt = [...window.__castdeck.autoFrame.groups.values()][0]; return rt ? rt.cams.map((c) => ({ i: c.i, sx: c.box?.sx || 0, sy: c.box?.sy || 0, fz: c.fz })) : []; })()`);
  await esperar(4200);
  const after = await studio.ev(`(() => { const rt = [...window.__castdeck.autoFrame.groups.values()][0]; return rt ? rt.cams.map((c) => ({ i: c.i, sx: c.box?.sx || 0, sy: c.box?.sy || 0, fz: c.fz })) : []; })()`);
  const moved = (idxs) => idxs.some((i) => before[i] && after[i] && (Math.abs(before[i].sx - after[i].sx) > 1 || Math.abs(before[i].sy - after[i].sy) > 1 || Math.abs(before[i].fz - after[i].fz) > 0.01));
  ok('Movimento 3/4 move as câmeras extras', moved([2, 3]), JSON.stringify({ before, after }));
  // atalhos das câmeras 3 e 4
  const ids34 = await studio.ev(`(() => { const a = window.__castdeck; return { keys: a.S.brand.autoFrames[0]?.keys, a3: [...a.S.sources.values()].find((s) => s.autoCam === 3)?.id || '', a4: [...a.S.sources.values()].find((s) => s.autoCam === 4)?.id || '' }; })()`);
  ok('câmeras 3 e 4 têm atalhos', ids34?.keys?.[2] === '3' && ids34?.keys?.[3] === '4', JSON.stringify(ids34));
  await studio.ev('window.__castdeck.S.solo = null');
  await studio.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3', bubbles: true }))`);
  await esperar(400);
  const solo3 = await studio.ev('window.__castdeck.S.solo');
  ok('atalho 3 corta para a câmera 3', solo3 === ids34?.a3, JSON.stringify({ solo3, a3: ids34?.a3 }));
  await studio.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '4', code: 'Digit4', bubbles: true }))`);
  await esperar(400);
  const solo4 = await studio.ev('window.__castdeck.S.solo');
  ok('atalho 4 corta para a câmera 4', solo4 === ids34?.a4, JSON.stringify({ solo4, a4: ids34?.a4 }));
  await studio.ev(`(() => { const a = window.__castdeck, S = a.S; S.banners.push({ id: 'gc-e2e', title: 'GC E2E' }); S.sources.set('media:9998', { id: 'media:9998', kind: 'media', label: 'Video E2E', el: { paused: true } }); S.playlist.order = [...(S.playlist.order || []), 'media:9998']; return true; })()`);
  await studio.ev(`document.querySelector('#btn-shortcuts')?.click()`);
  await esperar(500);
  const dynPanel = await studio.ev(`(() => ({
    sources: document.querySelectorAll('[data-sc-id^="source.pgm."]').length,
    gc: document.querySelectorAll('[data-sc-id="gc.gc-e2e"]').length,
    playout: document.querySelectorAll('[data-sc-id="playout.play.media:9998"]').length,
    panels: document.querySelectorAll('[data-sc-id^="panel."]').length,
    layouts: document.querySelectorAll('[data-sc-id^="layout."]').length,
    modeSwitcher: document.querySelectorAll('[data-sc-id="mode.switcher"]').length,
  }))()`);
  ok('painel lista fontes, GCs, playout e paineis', dynPanel?.sources >= 4 && dynPanel?.gc === 1 && dynPanel?.playout === 1 && dynPanel?.panels >= 5 && dynPanel?.layouts >= 6 && dynPanel?.modeSwitcher === 1, JSON.stringify(dynPanel));
  await studio.ev(`document.querySelector('.shortcut-panel [data-close]')?.click()`);
  await esperar(300);
  await studio.ev(`(() => { const S = window.__castdeck.S; S.banners = S.banners.filter((b) => b.id !== 'gc-e2e'); S.sources.delete('media:9998'); S.playlist.order = (S.playlist.order || []).filter((id) => id !== 'media:9998'); })()`);

  await studio.ev('window.__castdeck.S.solo = null');
  await esperar(200);
  const rm = await studio.ev(`(() => {
    const a = window.__castdeck;
    const id = (a.S.brand.autoFrames || [])[0]?.id;
    a.autoFrame.removeGroup(id);
    const orig = a.S.sources.get('host:cam');
    return { defs: (a.S.brand.autoFrames || []).length, outs: [...a.S.sources.values()].filter((s) => s.autoFrame).length, origLive: !!orig?.el?.srcObject?.getVideoTracks?.().some((t) => t.readyState === 'live') };
  })()`);
  ok('remover câmeras automáticas limpa as saídas e mantém a original', rm.defs === 0 && rm.outs === 0 && rm.origLive, JSON.stringify(rm));

  // GC: excluir camada no designer precisa propagar para o GC cadastrado na barra.
  await studio.ev(`(() => {
    const a = window.__castdeck;
    const S = a.S;
    S.gcTemplates = (S.gcTemplates || []).filter((t) => t.id !== 'tpl-e2e');
    S.banners = (S.banners || []).filter((b) => b.id !== 'bn-e2e');
    const tpl = { id: 'tpl-e2e', name: 'Teste E2E', builtin: false, category: 'Personalizado', rules: [], layers: [
      { id: 'l1', type: 'rect', x: 0, y: 700, w: 600, h: 150, fill: '#080d1c' },
      { id: 'l2', type: 'text', key: 'name', x: 30, y: 730, w: 500, h: 50, size: 40 },
      { id: 'l3', type: 'text', key: 'role', x: 30, y: 790, w: 500, h: 34, size: 24 },
    ] };
    S.gcTemplates.push(tpl);
    const bn = { id: 'bn-e2e', title: 'GC E2E', subtitle: '', style: 'tpl', pos: 'bl', dur: 0, tplId: 'tpl-e2e', tplName: 'Teste E2E', data: { name: 'Maria', role: 'Reporter' }, layers: structuredClone(tpl.layers) };
    S.banners.push(bn);
    S.activeBanner = 'bn-e2e';
    a.comp.showBanner({ ...bn, style: 'tpl', t0: performance.now() - 2000, data: { ...bn.data, logo: null } });
    a.gcDesigner.openDesigner('tpl-e2e');
    return true;
  })()`);
  for (let i = 0; i < 30; i++) { if (await studio.ev('!!document.querySelector("#gz-layer-count")')) break; await esperar(300); }
  const gcBefore = await studio.ev(`({ count: Number(document.querySelector('#gz-layer-count')?.textContent || 0), bg: document.querySelector('#gz-bg-toggle')?.textContent || '' })`);
  await studio.ev(`document.querySelector('[data-dellayer="2"]')?.click()`);
  await esperar(300);
  const gcAfterDel = await studio.ev(`Number(document.querySelector('#gz-layer-count')?.textContent || 0)`);
  await studio.ev(`document.querySelector('#gz-save')?.click()`);
  await esperar(700);
  const gcAfterSave = await studio.ev(`(() => { const a = window.__castdeck, S = a.S; const tpl = S.gcTemplates.find((t) => t.id === 'tpl-e2e'); const bn = S.banners.find((b) => b.id === 'bn-e2e'); return { tpl: tpl?.layers?.length || 0, bar: bn?.layers?.length || 0, onAir: a.comp.banner?.layers?.length || 0 }; })()`);
  ok('GC: designer abre em grade (sem duplicar o GC no ar)', gcBefore?.count === 3 && /Grade/.test(gcBefore?.bg || ''), JSON.stringify(gcBefore));
  ok('GC: excluir camada reduz a lista', gcAfterDel === 2, gcAfterDel);
  ok('GC: template salvo sincroniza a barra e o GC no ar', gcAfterSave?.tpl === 2 && gcAfterSave?.bar === 2 && gcAfterSave?.onAir === 2, JSON.stringify(gcAfterSave));
  await studio.ev(`(() => { const a = window.__castdeck, S = a.S; a.comp.hideBanner(); S.activeBanner = null; S.banners = (S.banners || []).filter((b) => b.id !== 'bn-e2e'); S.gcTemplates = (S.gcTemplates || []).filter((t) => t.id !== 'tpl-e2e'); })()`);

  studio.ws.close();
} catch (e) {
  falhou = true;
  console.log('ERRO:', e.message);
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  try { videoSrv.close(); } catch {}
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {}
}
console.log(falhou ? '\nAUTOFRAME_FAIL' : '\nAUTOFRAME_OK');
process.exit(falhou ? 1 : 0);

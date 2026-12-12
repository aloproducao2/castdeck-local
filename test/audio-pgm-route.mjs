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
const ART_DIR = 'C:/Users/migue/.gemini/antigravity/brain/1be6e379-07e0-4992-a9f5-e0fcc89695bb';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], { cwd: 'D:/REA', env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CD_RTMP_PORT: '11936', CD_SRT_PORT: '18891', CD_MTX_API_PORT: '29998', CASTDECK_DATA: DADOS, NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' }, stdio: 'ignore', windowsHide: true });
const perfil = path.join(os.tmpdir(), 'cd-au-edge-' + crypto.randomBytes(3).toString('hex'));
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
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; const t = setTimeout(() => { pend.delete(id); res({ result: { exceptionDetails: { exception: { description: 'timeout' } } } }); }, 90000); pend.set(id, (m) => { clearTimeout(t); res(m); }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 700)); return r.result?.result?.value; };
  await cmd('Runtime.enable'); await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  return { ws, cmd, ev, pageErrs };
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

  // 2b) legenda continua entrando quando o canal tem rota explícita de PGM (PIP/take/mídia)
  const cc = await studio.ev(`(() => {
    const a = window.__castdeck, m = a.mixer;
    const id = 'fake-browser:audio';
    m.setCaptionOn(true);
    m.setCc(id, true);
    m.setProgram(id, true, { save: false });
    const s = m.sources.get(id);
    return { pgm: m.isInProgram(id), cc: m.ccOf(id), captionOn: m.captionOn, toCaption: s?.toCaption?.gain?.value ?? null, route: s?.route };
  })()`);
  ok('CC funciona com rota PGM explícita', cc?.pgm === true && cc?.cc === true && cc?.captionOn === true && cc?.toCaption > 0.5, JSON.stringify(cc));

  // 3) Todos os canais no Mixer (host:mic, Miracast, AirPlay, Browser) têm PGM e MON independentes,
  // e Miracast entra com MON desligado por padrão.
  const mixerSetup = await studio.ev(`(async () => {
    for (let i = 0; i < 15; i++) {
      if (document.querySelector('#studio-tour:not([hidden])')) {
        document.querySelector('#studio-tour-skip')?.click();
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    if (document.querySelector('.studio.side-mini')) document.querySelector('#btn-side-mini')?.click();
    const a = window.__castdeck, m = a.mixer;
    await m.ctx.resume().catch(() => {});
    const mkTone = () => {
      const dest = m.ctx.createMediaStreamDestination();
      const osc = m.ctx.createOscillator();
      osc.connect(dest); osc.start();
      return dest.stream;
    };
    if (!m.sources.has('host:mic')) {
      m.addStream('host:mic', mkTone(), { ownerId: 'host', stageKey: 'host:cam', monitor: false });
    }
    a.setStage(['host:cam']);
    a.S.sources.set('ingest:cam-mc', { id: 'ingest:cam-mc', kind: 'camera', label: 'Android Miracast', ownerId: 'host', ingest: true, ingestKey: 'cam-mc', ingestKind: 'miracast', camOff: false });
    m.addStream('ingest:cam-mc:audio', mkTone(), { ownerId: 'host', stageKey: 'ingest:cam-mc', monitor: false });
    a.S.sources.set('ingest:cam-ap', { id: 'ingest:cam-ap', kind: 'camera', label: 'iPhone AirPlay', ownerId: 'host', ingest: true, ingestKey: 'cam-ap', ingestKind: 'airplay', camOff: false });
    m.addStream('ingest:cam-ap:audio', mkTone(), { ownerId: 'host', stageKey: 'ingest:cam-ap', monitor: true });

    document.querySelector('[data-tab="audio"]')?.click();
    await new Promise((r) => setTimeout(r, 250));
    const accBtn = document.querySelector('#panel-audio [data-acc="channels"]');
    if (accBtn && accBtn.getAttribute('aria-expanded') === 'false') accBtn.click();
    await new Promise((r) => setTimeout(r, 150));

    const cards = [...document.querySelectorAll('#panel-audio [data-ch]')].map((ch) => ({
      id: ch.dataset.ch,
      tag: ch.querySelector('.ch-tag')?.textContent || '',
      hasPgm: !!ch.querySelector('[data-pgm]'),
      hasMon: !!ch.querySelector('[data-mon]'),
      pgmPressed: ch.querySelector('[data-pgm]')?.getAttribute('aria-pressed'),
      monPressed: ch.querySelector('[data-mon]')?.getAttribute('aria-pressed'),
    }));
    const mcCh = m.sources.get('ingest:cam-mc:audio');
    const apCh = m.sources.get('ingest:cam-ap:audio');
    return {
      cards,
      mcMonDefault: m.isMonitored('ingest:cam-mc:audio'),
      mcToMon: mcCh?.toMonitor?.gain?.value,
      apMonDefault: m.isMonitored('ingest:cam-ap:audio'),
      apToMon: apCh?.toMonitor?.gain?.value,
    };
  })()`);
  ok('todos os canais exibem PGM e MON', mixerSetup.cards.length >= 4 && mixerSetup.cards.every((c) => c.hasPgm && c.hasMon), JSON.stringify(mixerSetup.cards));
  ok('Miracast entra com monitoramento desligado por padrao e AirPlay ligado',
    mixerSetup.mcMonDefault === false && mixerSetup.mcToMon === 0
    && mixerSetup.apMonDefault === true && mixerSetup.apToMon === 1
    && mixerSetup.cards.find((c) => c.id === 'ingest:cam-mc:audio')?.monPressed === 'false'
    && mixerSetup.cards.find((c) => c.id === 'ingest:cam-ap:audio')?.monPressed === 'true',
    JSON.stringify(mixerSetup));

  const toggleCheck = await studio.ev(`(async () => {
    const m = window.__castdeck.mixer;
    const chHost = document.querySelector('#panel-audio [data-ch="host:mic"]');
    const hostPgm0 = m.isInProgram('host:mic');
    const hostMon0 = m.isMonitored('host:mic');
    chHost.querySelector('[data-pgm]').click();
    await new Promise((r) => setTimeout(r, 80));
    const hostAfterPgmOff = {
      inPgm: m.isInProgram('host:mic'),
      toPgm: m.sources.get('host:mic')?.toProgram?.gain?.value,
      inMon: m.isMonitored('host:mic'),
      toMon: m.sources.get('host:mic')?.toMonitor?.gain?.value,
      btnOn: chHost.querySelector('[data-pgm]').classList.contains('on'),
    };
    chHost.querySelector('[data-mon]').click();
    await new Promise((r) => setTimeout(r, 80));
    const hostAfterMonOn = {
      inPgm: m.isInProgram('host:mic'),
      toPgm: m.sources.get('host:mic')?.toProgram?.gain?.value,
      inMon: m.isMonitored('host:mic'),
      toMon: m.sources.get('host:mic')?.toMonitor?.gain?.value,
      btnOn: chHost.querySelector('[data-mon]').classList.contains('on'),
    };
    chHost.querySelector('[data-pgm]').click();
    await new Promise((r) => setTimeout(r, 80));

    const chMc = document.querySelector('#panel-audio [data-ch="ingest:cam-mc:audio"]');
    chMc.querySelector('[data-pgm]').click();
    await new Promise((r) => setTimeout(r, 80));
    const mcAfterPgmOn = {
      inPgm: m.isInProgram('ingest:cam-mc:audio'),
      toPgm: m.sources.get('ingest:cam-mc:audio')?.toProgram?.gain?.value,
      inMon: m.isMonitored('ingest:cam-mc:audio'),
      toMon: m.sources.get('ingest:cam-mc:audio')?.toMonitor?.gain?.value,
    };
    chMc.querySelector('[data-mon]').click();
    await new Promise((r) => setTimeout(r, 80));
    const mcAfterMonOn = {
      inPgm: m.isInProgram('ingest:cam-mc:audio'),
      toPgm: m.sources.get('ingest:cam-mc:audio')?.toProgram?.gain?.value,
      inMon: m.isMonitored('ingest:cam-mc:audio'),
      toMon: m.sources.get('ingest:cam-mc:audio')?.toMonitor?.gain?.value,
    };
    chMc.querySelector('[data-mon]').click();
    await new Promise((r) => setTimeout(r, 80));

    return { hostPgm0, hostMon0, hostAfterPgmOff, hostAfterMonOn, mcAfterPgmOn, mcAfterMonOn };
  })()`);
  ok('PGM e MON alternam de forma independente em host e Miracast',
    toggleCheck.hostPgm0 === true && toggleCheck.hostMon0 === false
    && toggleCheck.hostAfterPgmOff.inPgm === false && toggleCheck.hostAfterPgmOff.toPgm === 0 && toggleCheck.hostAfterPgmOff.inMon === false && !toggleCheck.hostAfterPgmOff.btnOn
    && toggleCheck.hostAfterMonOn.inMon === true && toggleCheck.hostAfterMonOn.toMon === 1 && toggleCheck.hostAfterMonOn.btnOn
    && toggleCheck.mcAfterPgmOn.inPgm === true && toggleCheck.mcAfterPgmOn.toPgm === 1 && toggleCheck.mcAfterPgmOn.inMon === false && toggleCheck.mcAfterPgmOn.toMon === 0
    && toggleCheck.mcAfterMonOn.inPgm === true && toggleCheck.mcAfterMonOn.inMon === true && toggleCheck.mcAfterMonOn.toMon === 1,
    JSON.stringify(toggleCheck));

  await studio.ev(`(() => {
    document.querySelector('#studio-tour-skip')?.click();
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    if (document.querySelector('.studio.side-mini')) document.querySelector('#btn-side-mini')?.click();
    document.querySelector('#panel-audio [data-ch="host:mic"]')?.scrollIntoView({ block: 'nearest' });
  })()`);
  await esperar(150);
  const ssSide = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (ssSide.result?.data) fs.writeFileSync(path.join(ART_DIR, 'audio_mixer_pgm_mon_side.png'), Buffer.from(ssSide.result.data, 'base64'));

  await studio.ev(`(() => {
    const b = document.querySelector('#panel-audio #ax-btn-view');
    if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    const sc = document.querySelector('#panel-audio');
    if (sc) sc.scrollTop = 0;
  })()`);
  await esperar(220);
  const vertGeom = await studio.ev(`(() => {
    const ax = document.querySelector('#panel-audio .ax-vertical');
    const secCh = ax?.querySelector('[data-sec="channels"]');
    const secM = ax?.querySelector('[data-sec="master"]');
    const cards = [...(ax?.querySelectorAll('.ax-channels .ch') || [])];
    const overflow = cards.filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => ({ id: c.dataset.ch, sw: c.scrollWidth, cw: c.clientWidth }));
    const first = cards[0];
    const pgmR = first?.querySelector('.ch-pgm')?.getBoundingClientRect();
    const soloR = first?.querySelector('.ch-solo')?.getBoundingClientRect();
    const ticks = first?.querySelectorAll('.fader-ticks span').length || 0;
    const ticksDisp = first ? getComputedStyle(first.querySelector('.fader-ticks')).display : '';
    return {
      okLayout: !!ax && secCh.getBoundingClientRect().top < secM.getBoundingClientRect().top,
      twoRowMatrix: !!pgmR && !!soloR && soloR.top >= pgmR.bottom - 1,
      ticks,
      ticksDisp,
      overflow,
    };
  })()`);
  ok('mesa vertical exibe matriz 2 linhas, escala dB, Canais no topo e zero overflow',
    vertGeom.okLayout && vertGeom.twoRowMatrix && vertGeom.ticks === 6 && vertGeom.ticksDisp === 'flex' && vertGeom.overflow.length === 0,
    JSON.stringify(vertGeom));
  const ssVert = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (ssVert.result?.data) fs.writeFileSync(path.join(ART_DIR, 'audio_mixer_pgm_mon_vertical.png'), Buffer.from(ssVert.result.data, 'base64'));

  // Simula largura de janela destacada (880 px) para validar @container axdesk (min-width: 620px) em 2 colunas
  const wideGeom = await studio.ev(`(() => {
    const p = document.querySelector('#panel-audio');
    p.style.cssText = 'position:fixed;right:24px;top:56px;width:880px;max-height:800px;overflow:auto;z-index:9999;background:#0b0e15;border-radius:12px;box-shadow:0 24px 60px rgba(0,0,0,.8)';
    const ax = p.querySelector('.ax-vertical');
    const secCh = ax?.querySelector('[data-sec="channels"]')?.getBoundingClientRect();
    const secM = ax?.querySelector('[data-sec="master"]')?.getBoundingClientRect();
    return {
      gridCols: ax ? getComputedStyle(ax).gridTemplateColumns : '',
      sideBySide: !!secCh && !!secM && secCh.right <= secM.left + 12 && Math.abs(secCh.top - secM.top) < 12,
    };
  })()`);
  await esperar(180);
  ok('mesa vertical destacada (880 px) exibe Canais ao lado do Master em 2 colunas',
    wideGeom.sideBySide, JSON.stringify(wideGeom));
  const ssWide = await studio.cmd('Page.captureScreenshot', { format: 'png' });
  if (ssWide.result?.data) fs.writeFileSync(path.join(ART_DIR, 'audio_mixer_vertical_wide.png'), Buffer.from(ssWide.result.data, 'base64'));
  ok('sem erros JS no console ao operar PGM/MON', studio.pageErrs.length === 0, JSON.stringify(studio.pageErrs));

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

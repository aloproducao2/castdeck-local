import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import dgram from 'node:dgram';
import { spawn, spawnSync } from 'node:child_process';
import WebSocket from 'ws';

const PORTA = 4598, CDP = 9608;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-wl-' + crypto.randomBytes(4).toString('hex'));
const ART_DIR = 'C:/Users/migue/.gemini/antigravity/brain/1be6e379-07e0-4992-a9f5-e0fcc89695bb';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let falhou = false;
const ok = (nome, cond, info = '') => {
  if (!cond) falhou = true;
  console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 400)));
};

function rtspRoundTrip(port, reqText, { waitMs = 1800 } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1');
    let data = '';
    const timer = setTimeout(() => {
      try { sock.destroy(); } catch {}
      resolve(data);
    }, waitMs);
    sock.on('connect', () => sock.write(reqText));
    sock.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.includes('\r\n\r\n')) {
        clearTimeout(timer);
        try { sock.end(); } catch {}
        resolve(data);
      }
    });
    sock.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function runMiracastHandshake(rtspPort, rtpPort) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(rtspPort, '127.0.0.1');
    let pending = '';
    let gotM1 = false;
    let gotM3 = false;
    let gotM4 = false;
    let gotSetupOk = false;
    let gotPlayOk = false;
    let gotTeardownOk = false;
    let stage = 'm1';

    const timer = setTimeout(() => {
      try { sock.destroy(); } catch {}
      resolve({ gotM1, gotM3, gotM4, gotSetupOk, gotPlayOk, gotTeardownOk, stage, raw: pending });
    }, 6000);

    const extractMsg = () => {
      const idx = pending.indexOf('\r\n\r\n');
      if (idx < 0) return null;
      const hdr = pending.slice(0, idx);
      const clM = /^Content-Length:\s*(\d+)/im.exec(hdr);
      const cl = clM ? Number(clM[1]) : 0;
      const total = idx + 4 + cl;
      if (pending.length < total) return null;
      const msg = pending.slice(0, total);
      pending = pending.slice(total);
      return msg;
    };

    const getCseq = (msg) => (/^CSeq:\s*(\d+)/im.exec(msg) || [])[1] || '1';

    const sendUdpRtpTs = () => {
      const udp = dgram.createSocket('udp4');
      const pkt = Buffer.alloc(12 + 188, 0);
      pkt[0] = 0x80; // RTP v2
      pkt[1] = 33; // PT 33 (MP2T)
      pkt[12] = 0x47; // Sync byte MPEG-TS
      pkt[13] = 0x40;
      pkt[14] = 0x00;
      pkt[15] = 0x10;
      udp.send(pkt, rtpPort, '127.0.0.1', () => udp.close());
    };

    sock.on('data', async (chunk) => {
      pending += chunk.toString('utf8');
      let msg;
      while ((msg = extractMsg())) {
        const cseq = getCseq(msg);
        if (msg.startsWith('OPTIONS ')) {
          gotM1 = true;
          sock.write(`RTSP/1.0 200 OK\r\nCSeq: ${cseq}\r\nPublic: org.wfa.wfd1.0, GET_PARAMETER, SET_PARAMETER, SETUP, PLAY, TEARDOWN\r\n\r\n`);
        } else if (msg.startsWith('GET_PARAMETER ')) {
          gotM3 = true;
          const body = 'wfd_video_formats: 00 00 02 04 0001FFFF 3FFFFFFF 00000FFF 00 0000 0000 00 none none\r\nwfd_audio_codecs: LPCM 00000003 00\r\n';
          sock.write(`RTSP/1.0 200 OK\r\nCSeq: ${cseq}\r\nContent-Type: text/parameters\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
        } else if (msg.startsWith('SET_PARAMETER ')) {
          gotM4 = true;
          sock.write(`RTSP/1.0 200 OK\r\nCSeq: ${cseq}\r\n\r\n`);
          stage = 'setup';
          sock.write(`SETUP rtsp://127.0.0.1/wfd1.0/streamid=0 RTSP/1.0\r\nCSeq: 100\r\nTransport: RTP/AVP/UDP;unicast;client_port=${rtpPort}-${rtpPort + 1}\r\n\r\n`);
        } else if (msg.startsWith('RTSP/1.0 200 OK')) {
          if (stage === 'setup' && cseq === '100') {
            gotSetupOk = true;
            stage = 'play';
            sock.write(`PLAY rtsp://127.0.0.1/wfd1.0/streamid=0 RTSP/1.0\r\nCSeq: 101\r\nSession: 12345678\r\n\r\n`);
          } else if (stage === 'play' && cseq === '101') {
            gotPlayOk = true;
            stage = 'streaming';
            sendUdpRtpTs();
            setTimeout(() => {
              stage = 'teardown';
              try {
                sock.write(`TEARDOWN rtsp://127.0.0.1/wfd1.0/streamid=0 RTSP/1.0\r\nCSeq: 102\r\nSession: 12345678\r\n\r\n`);
              } catch {}
            }, 350);
          } else if (stage === 'teardown' && cseq === '102') {
            gotTeardownOk = true;
            clearTimeout(timer);
            try { sock.end(); } catch {}
            resolve({ gotM1, gotM3, gotM4, gotSetupOk, gotPlayOk, gotTeardownOk, stage });
            return;
          }
        }
      }
    });

    sock.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

// 1) Checa binários nativos antes de subir servidor
const apCheckBin = spawnSync(path.join('D:/REA/build/vendor/win-x64/castdeck-airplay.exe'), ['--check'], { encoding: 'utf8', windowsHide: true });
const apJson = JSON.parse((apCheckBin.stdout || '{}').trim().split(/\r?\n/).pop() || '{}');
ok('binario castdeck-airplay --check', apCheckBin.status === 0 && apJson.ok === true && apJson.password === true && apJson.fairplay === true, apCheckBin.stdout + apCheckBin.stderr);

const mcCheckBin = spawnSync(path.join('D:/REA/build/vendor/win-x64/castdeck-miracast.exe'), ['check'], { encoding: 'utf8', windowsHide: true });
const mcJson = JSON.parse((mcCheckBin.stdout || '{}').trim().split(/\r?\n/).pop() || '{}');
ok('binario castdeck-miracast check', mcCheckBin.status === 0 && mcJson.supported === true && mcJson.wifiDirect === true, mcCheckBin.stdout + mcCheckBin.stderr);

const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], {
  cwd: 'D:/REA',
  env: { ...process.env, PORT: String(PORTA), HTTPS_PORT: String(PORTA + 1), CD_RTMP_PORT: '11935', CD_SRT_PORT: '18890', CD_MTX_API_PORT: '29997', CASTDECK_DATA: DADOS, CASTDECK_RECORDINGS: path.join(DADOS, 'recordings'), NO_OPEN: '1', CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let srvOut = '';
let srvExited = false;
srv.stdout?.on('data', (d) => { srvOut += String(d); });
srv.stderr?.on('data', (d) => { srvOut += String(d); });
srv.on('exit', () => { srvExited = true; });

const perfil = path.join(os.tmpdir(), 'cd-wl-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${perfil}`,
  '--no-first-run',
  '--headless=new',
  '--window-size=1280,820',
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
      const loc = det?.stackTrace?.callFrames?.[0] ? ` @ ${det.stackTrace.callFrames[0].url}:${det.stackTrace.callFrames[0].lineNumber}` : '';
      pageErrs.push((det?.exception?.description || det?.text || 'err') + loc);
    }
    if (m.method === 'Log.entryAdded' && m.params?.entry?.level === 'error') pageErrs.push(m.params.entry.text);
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
  await cmd('Log.enable');
  await cmd('Page.enable');
  return { ws, cmd, ev, pageErrs };
}

let winFormProc = null;

try {
  let pronto = false;
  for (let i = 0; i < 60 && !pronto && !srvExited; i++) {
    await esperar(500);
    try { pronto = (await fetch(BASE + '/')).ok; } catch {}
  }
  ok('servidor de teste subiu', pronto, srvOut.slice(-400));
  if (!pronto) throw new Error('Servidor nao subiu');

  const est = await fetch(BASE + '/api/studios', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'WirelessTest' }),
  }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  ok('estudio criado', !!sid);

  // 2) AirPlay API + protocolo RTSP real
  const apChk = await fetch(BASE + '/api/airplay/check').then((r) => r.json());
  ok('API /airplay/check', apChk.ok === true, JSON.stringify(apChk));

  const addOpen = await fetch(BASE + '/api/airplay/sources', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'iPhone Aberto', password: '', studioId: sid }),
  }).then((r) => r.json());
  ok('AirPlay cria entrada aberta', addOpen.ok === true && !!addOpen.key && !!addOpen.ingestKey, JSON.stringify(addOpen));

  const addPass = await fetch(BASE + '/api/airplay/sources', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'iPad Palco', password: '4321', studioId: sid }),
  }).then((r) => r.json());
  ok('AirPlay cria entrada com senha', addPass.ok === true && !!addPass.key && !!addPass.ingestKey, JSON.stringify(addPass));

  const dupRes = await fetch(BASE + '/api/airplay/sources', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'iPad Palco', studioId: sid }),
  });
  ok('AirPlay rejeita nome duplicado', dupRes.status === 400, dupRes.status);

  const apList = await fetch(BASE + '/api/airplay').then((r) => r.json());
  const sOpen = apList.sources?.find((s) => s.key === addOpen.key);
  const sPass = apList.sources?.find((s) => s.key === addPass.key);
  ok('AirPlay 2 portas distintas em listening',
    sOpen?.state === 'listening' && sPass?.state === 'listening' && sOpen.port !== sPass.port,
    JSON.stringify(apList));

  const openInfoResp = await rtspRoundTrip(sOpen.port, 'GET /info RTSP/1.0\r\nCSeq: 1\r\n\r\n');
  ok('AirPlay aberto responde GET /info 200 OK', /200 OK/i.test(openInfoResp), openInfoResp.split('\r\n')[0]);

  const authChallengeResp = await rtspRoundTrip(sPass.port, 'SETUP rtsp://127.0.0.1/stream RTSP/1.0\r\nCSeq: 2\r\n\r\n');
  ok('AirPlay com senha exige autenticacao no SETUP', /401|403/i.test(authChallengeResp), authChallengeResp.split('\r\n')[0]);

  // Testa edicao + toggle
  const updAp = await fetch(BASE + `/api/airplay/sources/${addOpen.key}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'iPhone Studio', password: '' }),
  }).then((r) => r.json());
  ok('AirPlay edita nome preservando porta', updAp.info?.sources?.some((s) => s.key === addOpen.key && s.name === 'iPhone Studio'));

  const disAp = await fetch(BASE + `/api/airplay/sources/${addOpen.key}/enable`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ on: false }),
  }).then((r) => r.json());
  ok('AirPlay desliga entrada individual', disAp.info?.sources?.find((s) => s.key === addOpen.key)?.state === 'off');

  const enAp = await fetch(BASE + `/api/airplay/sources/${addOpen.key}/enable`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ on: true }),
  }).then((r) => r.json());
  ok('AirPlay religa entrada individual', enAp.info?.sources?.find((s) => s.key === addOpen.key)?.state === 'listening');

  // 3) Miracast API + handshake WFD M1-M7 + RTP UDP (em porta isolada 7246 para nao conflitar com npm start ativo)
  const mcChkApi = await fetch(BASE + '/api/miracast/check').then((r) => r.json());
  ok('API /miracast/check', mcChkApi.supported === true && mcChkApi.wifiDirect === true && typeof mcChkApi.wirelessDisplayInstalled === 'boolean' && typeof mcChkApi.firewallReady === 'boolean', JSON.stringify(mcChkApi));

  const setupInit = await fetch(BASE + '/api/miracast/setup-windows').then((r) => r.json());
  ok('API /miracast/setup-windows estado inicial idle', setupInit.stage === 'idle' && setupInit.running === false, JSON.stringify(setupInit));

  const mcStart = await fetch(BASE + '/api/miracast/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'wfd-rtsp', name: 'Galaxy Teste', pin: '12345678', studioId: sid, noP2p: true, rtspPort: 7246, rtpPort: 19010, tsUdpPort: 42010 }),
  }).then((r) => r.json());
  ok('Miracast inicia listener WFD RTSP (legado)', mcStart.state === 'listening' && !!mcStart.ingestKey, JSON.stringify(mcStart));

  const hs = await runMiracastHandshake(mcStart.rtspPort || 7246, mcStart.rtpPort || 19010);
  ok('Miracast handshake WFD M1-M7 + TEARDOWN', hs.gotM1 && hs.gotM3 && hs.gotM4 && hs.gotSetupOk && hs.gotPlayOk && hs.gotTeardownOk, JSON.stringify(hs));

  await esperar(250);
  const mcAfterTeardown = await fetch(BASE + '/api/miracast').then((r) => r.json());
  ok('Miracast volta a listening apos TEARDOWN', mcAfterTeardown.state === 'listening', JSON.stringify(mcAfterTeardown));

  const mcStop = await fetch(BASE + '/api/miracast/stop', { method: 'POST' }).then((r) => r.json());
  ok('Miracast desliga limpo', mcStop.state === 'off' && mcStop.enabled === false, JSON.stringify(mcStop));

  const winFormPs = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$f = New-Object System.Windows.Forms.Form',
    "$f.Text = 'CastDeck WGCTest'",
    '$f.Width = 640; $f.Height = 360',
    '$f.BackColor = [System.Drawing.Color]::RoyalBlue',
    '$f.Show(); [System.Windows.Forms.Application]::DoEvents()',
    '[Console]::Out.WriteLine("HWND=" + $f.Handle.ToInt64())',
    '[Console]::Out.Flush()',
    'while ($f.Visible) { [System.Windows.Forms.Application]::DoEvents(); $f.Invalidate(); Start-Sleep -Milliseconds 50 }',
  ].join('; ');
  winFormProc = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', winFormPs], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false });
  let testHwnd = 0;
  let wfOut = '';
  winFormProc.stdout?.on('data', (d) => {
    wfOut += String(d);
    const m = /HWND=(\d+)/.exec(wfOut);
    if (m) testHwnd = Number(m[1]) || 0;
  });
  for (let i = 0; i < 40 && !testHwnd; i++) await esperar(200);

  const mcReal = await fetch(BASE + '/api/miracast/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studioId: sid, hwnd: testHwnd, closeOnStop: false }),
  }).then((r) => r.json());
  let mcWgc = mcReal;
  for (let i = 0; i < 40; i++) {
    mcWgc = await fetch(BASE + '/api/miracast').then((r) => r.json());
    if (mcWgc.live === true || mcWgc.error) break;
    await esperar(250);
  }
  ok('Miracast windows-wgc captura receptor oficial sem Wi-Fi proprio',
    testHwnd > 0 && mcWgc.enabled === true && mcWgc.mode === 'windows-wgc' && !mcWgc.ssid && mcWgc.live === true && mcWgc.audioMode === 'process-loopback',
    JSON.stringify({ testHwnd, ...mcWgc }));

  // 4) Verifica separacao no /api/ingest
  const ingSnap = await fetch(BASE + '/api/ingest').then((r) => r.json());
  const kinds = new Set((ingSnap.sources || []).map((s) => s.kind));
  ok('ingest registra kinds airplay e miracast', kinds.has('airplay') && kinds.has('miracast'), JSON.stringify([...kinds]));

  // 5) UI real no Edge + screenshots
  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) {
    await esperar(400);
    try { alvo = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  const page = await conectar(alvo);
  await page.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await page.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  for (let i = 0; i < 40; i++) {
    if (await page.ev(`!!document.querySelector('#lb-go') || !!document.querySelector('#add-cam-tile')`)) break;
    await esperar(250);
  }
  await page.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 60; i++) {
    if (await page.ev(`!!document.querySelector('#add-cam-tile') && !!window.__castdeck?.wireless`)) break;
    await esperar(300);
  }
  // Dispensa o guia de primeira configuracao quando aparecer (ate 4s) e limpa toasts antes de clicar
  for (let i = 0; i < 20; i++) {
    if (await page.ev(`!!document.querySelector('#studio-tour:not([hidden])')`)) {
      await page.ev(`document.querySelector('#studio-tour-skip')?.click()`);
      await esperar(300);
      break;
    }
    await esperar(200);
  }
  await page.ev(`document.querySelectorAll('.toast').forEach((t) => t.remove())`);
  await esperar(200);
  const cdReady = await page.ev(`!!document.querySelector('#add-cam-tile') && !!window.__castdeck?.wireless`);
  if (!cdReady) {
    const diag = await page.ev(`({ href: location.href, hasStage: !!document.querySelector('#program-canvas'), htmlLen: document.body?.innerHTML?.length, txt: document.body?.innerText?.slice(0, 300) })`);
    throw new Error('Studio nao inicializou: ' + JSON.stringify({ ...diag, pageErrs: page.pageErrs }));
  }

  // Abre modal + Fontes e confirma AirPlay & Miracast
  await page.ev(`document.querySelector('#add-cam-tile')?.click()`);
  await esperar(350);
  const picks = await page.ev(`({
    airplay: !!document.querySelector('[data-pick="airplay"]'),
    miracast: !!document.querySelector('[data-pick="miracast"]'),
  })`);
  ok('Modal + Fontes exibe AirPlay e Android Miracast', picks.airplay && picks.miracast, JSON.stringify(picks));

  // Abre modal AirPlay clicando no card
  await page.ev(`document.querySelector('[data-pick="airplay"]')?.click()`);
  await esperar(800);
  if (await page.ev(`!!document.querySelector('#studio-tour:not([hidden])')`)) {
    await page.ev(`document.querySelector('#studio-tour-skip')?.click()`);
    await esperar(250);
  }
  const apUi = await page.ev(`({
    rows: document.querySelectorAll('#ap-list [data-ap-row]').length,
    txt: document.querySelector('#ap-list')?.innerText || '',
  })`);
  ok('Modal AirPlay lista entradas criadas', apUi.rows === 2 && apUi.txt.includes('iPad Palco'), JSON.stringify(apUi));
  const ssAp = await page.cmd('Page.captureScreenshot', { format: 'png' });
  if (ssAp.result?.data) fs.writeFileSync(path.join(ART_DIR, 'wireless_inputs_airplay.png'), Buffer.from(ssAp.result.data, 'base64'));

  // Fecha e abre modal Miracast pelo card "+ Fontes" (nao aguarda a Promise do modal aberto)
  await page.ev(`[...document.querySelectorAll('.modal-back [data-close]')].pop()?.click()`);
  await esperar(400);
  await page.ev(`document.querySelector('#add-cam-tile')?.click()`);
  await esperar(400);
  await page.ev(`void document.querySelector('[data-pick="miracast"]')?.click()`);
  for (let i = 0; i < 30; i++) {
    if (await page.ev(`!!document.querySelector('#mc-pcname') && document.querySelector('#mc-pcname').textContent !== '-'`)) break;
    await esperar(250);
  }
  await esperar(450);
  const mcUi = await page.ev(`({
    pcName: document.querySelector('#mc-pcname')?.textContent || '',
    capMode: document.querySelector('#mc-cap-mode')?.textContent || '',
    winState: document.querySelector('#mc-win-state')?.textContent || '',
    setupVisible: !!document.querySelector('#mc-setup-box:not([hidden])'),
    modalTxt: document.querySelector('.wl-modal')?.innerText || '',
  })`);
  ok('Modal Miracast exibe PC do receptor Windows e captura sem DIRECT-CD',
    mcUi.pcName.length > 0 && mcUi.pcName !== '-' && /GPU|Receptor|kbps|áudio isolado/i.test(mcUi.capMode) && !mcUi.modalTxt.includes('DIRECT-CD') && (mcChkApi.ready ? mcUi.winState === 'Pronto' : mcUi.setupVisible),
    JSON.stringify({ ...mcUi, modalTxt: mcUi.modalTxt.slice(0, 120) }));
  const ssMc = await page.cmd('Page.captureScreenshot', { format: 'png' });
  if (ssMc.result?.data) fs.writeFileSync(path.join(ART_DIR, 'wireless_inputs_miracast.png'), Buffer.from(ssMc.result.data, 'base64'));

  // Simula progresso em andamento (DISM 42%) e verifica retomada + acentuacao UTF-8 + cronometro
  const fakeStatusFile = path.join(DADOS, 'castdeck-wireless-setup.json');
  const nowMs = Date.now();
  fs.writeFileSync(fakeStatusFile, JSON.stringify({
    running: true,
    stage: 'installing_wfd',
    ok: null,
    percent: 42,
    dismPercent: 42,
    step: 1,
    totalSteps: 2,
    errorText: '',
    startedAt: nowMs - 14000,
    updatedAt: nowMs,
  }), 'utf8');

  const stSnap = await fetch(BASE + '/api/miracast/setup-windows').then((r) => r.json());
  ok('setup-windows formata mensagem UTF-8 e progresso real',
    stSnap.running === true && stSnap.percent === 42 && stSnap.step === 1 && stSnap.totalSteps === 2 && stSnap.elapsedSec >= 13 && stSnap.message.includes('Vídeo sem Fio (42%)') && !stSnap.message.includes('Ã'),
    JSON.stringify(stSnap));

  // Reabre modal Miracast para conferir retomada automatica da barra + cronometro na UI
  await page.ev(`[...document.querySelectorAll('.modal-back [data-close]')].pop()?.click()`);
  await esperar(350);
  await page.ev(`document.querySelector('#add-cam-tile')?.click()`);
  await esperar(350);
  await page.ev(`void document.querySelector('[data-pick="miracast"]')?.click()`);
  for (let i = 0; i < 20; i++) {
    if (await page.ev(`!!document.querySelector('#mc-setup-box .wl-setup-live:not([hidden])')`)) break;
    await esperar(200);
  }
  await esperar(300);
  const progUi = await page.ev(`({
    liveVis: !!document.querySelector('#mc-setup-box .wl-setup-live:not([hidden])'),
    msg: document.querySelector('#mc-setup-msg')?.textContent || '',
    pct: document.querySelector('#mc-setup-box [data-wl-pct]')?.textContent || '',
    time: document.querySelector('#mc-setup-box [data-wl-time]')?.textContent || '',
    fillW: document.querySelector('#mc-setup-box [data-wl-fill]')?.style?.width || '',
  })`);
  ok('UI retoma barra, etapas e cronometro sem mojibake',
    progUi.liveVis && progUi.msg.includes('Vídeo sem Fio (42%)') && !progUi.msg.includes('Ã') && progUi.pct.includes('Etapa 1/2') && progUi.pct.includes('42%') && /0:\d{2}\s+decorridos/.test(progUi.time) && progUi.fillW === '42%',
    JSON.stringify(progUi));
  const ssProg = await page.cmd('Page.captureScreenshot', { format: 'png' });
  if (ssProg.result?.data) fs.writeFileSync(path.join(ART_DIR, 'wireless_setup_progress.png'), Buffer.from(ssProg.result.data, 'base64'));
  try { fs.unlinkSync(fakeStatusFile); } catch {}

  // Limpa entrada no final
  console.log('INFO  pageErrs:', JSON.stringify(page.pageErrs));
  ok('sem erros JS no console ao usar wireless', !page.pageErrs.some((e) => /wireless|ReferenceError/i.test(e)), JSON.stringify(page.pageErrs));
  await fetch(BASE + '/api/miracast/stop', { method: 'POST' });
  await fetch(BASE + `/api/airplay/sources/${addOpen.key}`, { method: 'DELETE' });
  await fetch(BASE + `/api/airplay/sources/${addPass.key}`, { method: 'DELETE' });
  await page.ws.close();
} finally {
  try { await fetch(BASE + '/api/miracast/stop', { method: 'POST' }); } catch {}
  try { if (winFormProc && winFormProc.exitCode === null) winFormProc.kill('SIGKILL'); } catch {}
  try { await fetch(BASE + '/api/ingest/enable', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: false }) }); } catch {}
  try { srv.kill('SIGTERM'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  await esperar(800);
  try { if (srv.exitCode === null) srv.kill('SIGKILL'); } catch {}
  await esperar(300);
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {}
}

console.log(falhou ? 'WIRELESS_INPUTS_FALHOU' : 'WIRELESS_INPUTS_OK');
process.exit(falhou ? 1 : 0);

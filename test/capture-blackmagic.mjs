// Validação local da captura DirectShow (placas Blackmagic/DeckLink/WDM) e ponte /capture-ws.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { CaptureServer, fpsToDshowRational, parseModeString } from '../server/capture.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = path.resolve('.');
const FFMPEG = path.join(ROOT, 'build', 'vendor', 'win-x64', 'ffmpeg.exe');

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

// 1. Testes de unidade do CaptureServer
assert.equal(fpsToDshowRational(59.94), '10000000/166833');
assert.equal(fpsToDshowRational(29.97), '10000000/333667');
assert.equal(fpsToDshowRational(23.976), '10000000/417083');
assert.equal(fpsToDshowRational(60), '60');
assert.equal(fpsToDshowRational(30), '30');
assert.equal(fpsToDshowRational(24), '24');
assert.equal(parseModeString('auto'), null);
assert.deepEqual(parseModeString('1080p59.94'), {
  mode: '1080p59.94',
  label: '1080p 59.94 fps',
  width: 1920,
  height: 1080,
  fps: 59.94,
});

const cap = new CaptureServer({ ffmpegPath: FFMPEG });
const devs = cap.listDevices({ refresh: true });
assert.ok(Array.isArray(devs.devices), 'lista de vídeo DirectShow');
assert.ok(Array.isArray(devs.audioDevices), 'lista de áudio DirectShow');
const cleaned = cap.candidateDevices('Blackmagic WDM Capture (1edb:bd3b)');
assert.equal(cleaned[0], 'Blackmagic WDM Capture');

// Verifica prioridade DeckLink > WDM e modos somente HD em detecção automática Blackmagic
const capBm = new CaptureServer({ ffmpegPath: FFMPEG });
capBm._devCache = {
  devices: [
    { rawName: 'DeckLink Video Capture', name: 'DeckLink Video Capture', deviceNumber: 0, altName: '', isBlackmagic: true },
    { rawName: 'DeckLink Video Capture', name: 'DeckLink Video Capture (2)', deviceNumber: 1, altName: '@dev2', isBlackmagic: true },
    { rawName: 'Blackmagic WDM Capture', name: 'Blackmagic WDM Capture', deviceNumber: 0, altName: '', isBlackmagic: true },
    { rawName: 'Blackmagic WDM Capture (2)', name: 'Blackmagic WDM Capture (2)', deviceNumber: 0, altName: '', isBlackmagic: true },
  ],
  audioDevices: [],
  at: Date.now(),
};
const order2 = capBm.candidateDevices('Blackmagic WDM Capture (2)');
assert.deepEqual(order2, [
  'DeckLink Video Capture (2)',
  'Blackmagic WDM Capture (2)',
  'DeckLink Video Capture',
  'Blackmagic WDM Capture',
]);
capBm._modesCache.set('@dev2', {
  modes: [
    { width: 720, height: 486, fps: 29.97, pixelFormat: 'uyvy422', vcodec: '' },
    { width: 1920, height: 1080, fps: 59.94, pixelFormat: '', vcodec: 'rawvideo' },
  ],
  at: Date.now(),
});
const bmCands = capBm.buildCandidates(capBm.candidateDeviceObjects('Blackmagic WDM Capture (2)')[0], 'auto', '1080');
assert.ok(bmCands.length >= 1 && bmCands.every((c) => c.width >= 1280 && !c.vcodec && !c.pixelFormat));
console.log('PASS unit CaptureServer', { video: devs.devices.map((d) => d.name), audio: devs.audioDevices.length, bmOrder: order2 });

// Escolhe um dispositivo DirectShow ativo neste PC para testar o stream real /capture-ws -> <canvas> MediaStream
const preferred = ['OBS Virtual Camera', 'ACER HD User Facing', 'Camera (NVIDIA Broadcast)'];
const picked = devs.devices.find((d) => preferred.includes(d.name)) || devs.devices[0];
assert.ok(picked, 'ao menos 1 dispositivo DirectShow no Windows para teste');

// 2. Servidor isolado em porta temporária
const port = await freePort();
const httpsPort = await freePort();
const rtmpPort = await freePort();
const srtPort = await freePort();
const mtxApiPort = await freePort();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-cap-'));
const recDir = path.join(dataDir, 'rec');
fs.mkdirSync(recDir, { recursive: true });

const srv = spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    NO_OPEN: '1',
    PORT: String(port),
    HTTPS_PORT: String(httpsPort),
    CD_RTMP_PORT: String(rtmpPort),
    CD_SRT_PORT: String(srtPort),
    CD_MTX_API_PORT: String(mtxApiPort),
    CASTDECK_DATA: dataDir,
    CASTDECK_RECORDINGS: recDir,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const base = `http://127.0.0.1:${port}`;
let cdpEdge = null;
let edgeDir = null;

try {
  // Aguarda API subir
  let healthy = false;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/api/system`);
      if (r.ok) { healthy = true; break; }
    } catch {}
    await sleep(250);
  }
  assert.ok(healthy, 'servidor de teste responde /api/system');

  const apiDevsRes = await fetch(`${base}/api/capture/devices?device=${encodeURIComponent(picked.name)}`);
  assert.equal(apiDevsRes.status, 200);
  const apiDevs = await apiDevsRes.json();
  assert.ok(Array.isArray(apiDevs.devices) && apiDevs.devices.some((d) => d.name === picked.name), '/api/capture/devices lista o dispositivo');
  console.log('PASS /api/capture/devices', { picked: picked.name, modes: apiDevs.modes?.length || 0 });

  // 3. WebSocket /capture-ws entrega meta + quadros JPEG reais
  const modeForPicked = apiDevs.modes?.[0]
    ? `${apiDevs.modes[0].width}x${apiDevs.modes[0].height}@${apiDevs.modes[0].fps}`
    : 'auto';
  const wsRes = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/capture-ws?device=${encodeURIComponent(picked.name)}&quality=720&mode=${encodeURIComponent(modeForPicked)}`);
    ws.binaryType = 'arraybuffer';
    let meta = null;
    let frames = 0;
    let firstSize = 0;
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error(`Timeout aguardando quadros JPEG em /capture-ws (meta=${!!meta}, frames=${frames})`));
    }, 12000);
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'meta') meta = msg;
        else if (msg.type === 'error') {
          clearTimeout(timer);
          try { ws.close(); } catch {}
          reject(new Error(msg.message));
        }
        return;
      }
      const b = new Uint8Array(ev.data);
      assert.equal(b[0], 0xff, 'SOI byte 0');
      assert.equal(b[1], 0xd8, 'SOI byte 1');
      assert.equal(b[b.length - 2], 0xff, 'EOI byte -2');
      assert.equal(b[b.length - 1], 0xd9, 'EOI byte -1');
      if (!firstSize) firstSize = b.length;
      frames++;
      if (frames >= 3 && meta) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        resolve({ meta, frames, firstSize });
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Erro WebSocket /capture-ws'));
    };
  });
  console.log('PASS /capture-ws MJPEG stream', wsRes);

  // 4. Navegador real (Edge headless) usando getCamera('dshow:...') + listDevices()
  const edgePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  const browserBin = edgePaths.find((p) => fs.existsSync(p));
  if (browserBin) {
    const cdpPort = await freePort();
    edgeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-edge-cap-'));
    cdpEdge = spawn(browserBin, [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${edgeDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      base,
    ], { stdio: 'ignore', windowsHide: true });

    let pageWsUrl = '';
    for (let i = 0; i < 40; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
        const t = list.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
        if (t) { pageWsUrl = t.webSocketDebuggerUrl; break; }
      } catch {}
      await sleep(200);
    }
    assert.ok(pageWsUrl, 'Edge headless abriu página via CDP');

    const pws = new WebSocket(pageWsUrl);
    await new Promise((r) => (pws.onopen = r));
    let cid = 0;
    const pend = new Map();
    pws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pend.has(m.id)) {
        pend.get(m.id)(m);
        pend.delete(m.id);
      }
    };
    const send = (method, params = {}) => new Promise((r) => {
      const id = ++cid;
      pend.set(id, r);
      pws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');

    const evalJs = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text || 'JS error');
      }
      return r.result?.result?.value;
    };

    const browserCheck = await evalJs(`(async () => {
      const m = await import('/js/media.js');
      const devs = await m.listDevices();
      const s = await m.getCamera(${JSON.stringify('dshow:' + picked.name)}, '720', { label: ${JSON.stringify(picked.name)}, mode: ${JSON.stringify(modeForPicked)} });
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = s;
      await v.play().catch(() => {});
      const t0 = Date.now();
      while (Date.now() - t0 < 5000 && (!v.videoWidth || v.readyState < 2)) {
        await new Promise((r) => setTimeout(r, 100));
      }
      const track = s.getVideoTracks()[0];
      const settings = track?.getSettings?.() || {};
      const out = {
        dshowCount: devs.dshowDevices?.length || 0,
        bmDetect: m.isDirectShowCaptureCard('Blackmagic WDM Capture (1edb:bd3b)'),
        decklinkDetect: m.isDirectShowCaptureCard('DeckLink Video Capture'),
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        settings,
      };
      s.getTracks().forEach((t) => t.stop());
      return out;
    })()`);
    try { pws.close(); } catch {}
    assert.equal(browserCheck.bmDetect, true);
    assert.equal(browserCheck.decklinkDetect, true);
    assert.ok(browserCheck.dshowCount >= 1, 'browser recebeu lista DirectShow');
    assert.ok(browserCheck.videoWidth > 0 && browserCheck.videoHeight > 0, 'MediaStream no navegador entregou vídeo > 0x0');
    console.log('PASS browser getCamera(dshow:...)', browserCheck);
  } else {
    console.log('SKIP browser CDP check (Edge/Chrome não encontrados)');
  }

  console.log('CAPTURE_BLACKMAGIC_OK');
} finally {
  try { cdpEdge?.kill(); } catch {}
  try { srv.kill(); } catch {}
  await sleep(300);
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  try { if (edgeDir) fs.rmSync(edgeDir, { recursive: true, force: true }); } catch {}
}

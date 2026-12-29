// E2E do ASIO contra um servidor já rodando (precisa de um driver ASIO utilizável):
//   PORT=3123 node server/index.js
//   BASE=http://127.0.0.1:3123 node test/asio-e2e.mjs
//   BASE=http://127.0.0.1:3123 CASTDECK_ASIO_TEST_DRIVER="X-USB ASIO Driver" node test/asio-e2e.mjs
// Sem CASTDECK_ASIO_TEST_DRIVER, tenta "Realtek ASIO". Sem driver, termina com SKIP.
import WebSocket from 'ws';

const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const WS = BASE.replace(/^http/, 'ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`);
  if (!ok) fails++;
};
const api = async (p, opts = {}) => {
  const res = await fetch(BASE + p, { headers: { 'content-type': 'application/json' }, ...opts });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
};

const st = await api('/api/asio/status');
check('status ASIO disponível', st.available === true, st.bridge || '');
const list = await api('/api/asio/drivers');
check('lista de drivers ASIO', Array.isArray(list.drivers) && list.drivers.length > 0, `${list.drivers?.length || 0} drivers`);

// Escolhe um driver vivo: CASTDECK_ASIO_TEST_DRIVER (padrão: "Realtek ASIO").
let key = '';
let info = null;
const candidates = [process.env.CASTDECK_ASIO_TEST_DRIVER, 'Realtek ASIO'].filter(Boolean);
for (const cand of candidates) {
  const probe = await api(`/api/asio/driver?driver=${encodeURIComponent(cand)}`);
  if (probe.ok && probe.channels?.inputs > 0 && probe.channels?.outputs > 0) {
    key = probe.clsid;
    info = probe;
    break;
  }
  console.log(`     driver indisponível: ${cand} — ${String(probe.error || '').slice(0, 110)}`);
}
if (!key) {
  console.log('SKIP nenhum driver ASIO abriu com entrada e saída (defina CASTDECK_ASIO_TEST_DRIVER).');
  process.exit(0);
}
console.log(`     driver do teste: ${info.driverName} (${info.channels.inputs} in / ${info.channels.outputs} out)`);
const inChs = info.channels.inputs >= 2 ? [0, 1] : [0];
const outChs = info.channels.outputs >= 2 ? [0, 1] : [0];

function connect(url) {
  const ws = new WebSocket(url);
  const s = { ws, json: [], pcmFrames: 0, pcmBytes: 0, closed: null };
  ws.on('message', (d, bin) => {
    if (bin) {
      s.pcmBytes += d.length;
      if (s.ch) s.pcmFrames += d.length / 4 / s.ch;
    } else {
      try { s.json.push(JSON.parse(d.toString())); } catch { }
    }
  });
  ws.on('error', () => { });
  ws.on('close', (code, reason) => { s.closed = { code, reason: String(reason) }; });
  return s;
}

const cap = connect(`${WS}/asio/capture?driver=${encodeURIComponent(key)}&channels=${inChs.join(',')}&label=e2e-in`);
const play = connect(`${WS}/asio/playback?driver=${encodeURIComponent(key)}&channels=${outChs.join(',')}&label=e2e-out`);
for (let i = 0; i < 40 && !(cap.json.some((m) => m.type === 'hello') && play.json.some((m) => m.type === 'hello')); i++) await sleep(50);
const helloCap = cap.json.find((m) => m.type === 'hello');
const helloPlay = play.json.find((m) => m.type === 'hello');
check('WS captura recebe hello', !!helloCap && helloCap.sampleRate === 48000, JSON.stringify(cap.json[0] || {}).slice(0, 140));
check('WS saída recebe hello', !!helloPlay && helloPlay.sampleRate === 48000, JSON.stringify(play.json[0] || {}).slice(0, 140));
if (!helloCap || !helloPlay) {
  console.log('FALHA sem hello; encerrando.');
  cap.ws.close(); play.ws.close();
  process.exit(1);
}
cap.ch = helloCap.channels.length;

// Envia uma senoide de 330 Hz em tempo real para a saída ASIO.
let phase = 0;
const nOut = outChs.length;
const block = 256;
const timer = setInterval(() => {
  if (play.ws.readyState !== 1) return;
  const f = new Float32Array(block * nOut);
  for (let i = 0; i < block; i++) {
    const v = Math.sin(phase) * 0.2;
    phase += (2 * Math.PI * 330) / 48000;
    for (let c = 0; c < nOut; c++) f[i * nOut + c] = v;
  }
  play.ws.send(Buffer.from(f.buffer));
}, 5);
await sleep(1400);
const tone = await api('/api/asio/test-tone', { method: 'POST', body: JSON.stringify({ driver: key, channels: outChs, hz: 440, seconds: 0.4, level: 0.05 }) });
check('POST /api/asio/test-tone', tone.ok === true);
await sleep(600);
clearInterval(timer);

const st2 = await api('/api/asio/status');
const eng = st2.engines.find((e) => e.clsid === key);
check('captura contínua ≥ 1 s de quadros PCM', cap.pcmFrames >= 48000, `${Math.round(cap.pcmFrames)} quadros`);
check('saída recebeu PCM', (st2.sessions.playback.find((s) => s.label === 'e2e-out')?.receivedFrames || 0) > 48000 * 0.5);
check('motor rodando com callbacks e sem overload', !!eng?.info && eng.stats.callbacks > 20 && (eng.stats.overloads || 0) === 0, JSON.stringify(eng?.stats || {}));

// Conflito: segundo destino nos mesmos canais é recusado com erro claro.
const clash = connect(`${WS}/asio/playback?driver=${encodeURIComponent(key)}&channels=${outChs.join(',')}&label=e2e-clash`);
for (let i = 0; i < 20 && !clash.json.some((m) => m.type === 'error'); i++) await sleep(50);
check('canal ocupado por outra saída é recusado', clash.json.some((m) => m.type === 'error' && /já estão em uso/.test(m.message || '')), JSON.stringify(clash.json));
clash.ws.close();

cap.ws.close();
play.ws.close();
await sleep(400);
const st3 = await api('/api/asio/status');
check('sessões removidas ao fechar os WebSockets', st3.sessions.capture.length === 0 && st3.sessions.playback.length === 0);
const stop = await api('/api/asio/engine/stop', { method: 'POST', body: '{}' });
check('POST /api/asio/engine/stop para o motor', stop.ok === true);
const st4 = await api('/api/asio/status');
check('motor parado após /engine/stop', st4.engines.length === 0);

// ---------------------------------------------------------------------------
// Tela estilo REAPER: config do dispositivo (faixas, taxa, bloco) + reconfiguração ao vivo
// ---------------------------------------------------------------------------
const inMax = info.channels.inputs;
const outMax = info.channels.outputs;
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return true; } catch { }
    await sleep(100);
  }
  return false;
};
const putCfg = (config) => api('/api/asio/config', { method: 'PUT', body: JSON.stringify({ driver: key, config }) });
const getCfg = () => api(`/api/asio/config?driver=${encodeURIComponent(key)}`);

const c0 = await getCfg();
check(
  'GET /api/asio/config normaliza pelo driver',
  c0.ok === true && c0.config.inputs.first === 0 && c0.config.inputs.last === inMax - 1 && c0.config.outputs.last === outMax - 1 && c0.config.requestRate.enabled === false && c0.config.requestBuffer.enabled === false,
  JSON.stringify(c0.config),
);

// Faixa estreita: 1 entrada (canal 1) e 1 saída (canal 1); pede taxa de 48 kHz e bloco de 256.
const narrow = await putCfg({
  inputs: { enabled: true, first: 0, last: 0 },
  outputs: { first: 0, last: 0 },
  requestRate: { enabled: true, value: 48000 },
  requestBuffer: { enabled: true, value: 256 },
});
check(
  'PUT /api/asio/config salva faixas/taxa/bloco',
  narrow.ok === true && narrow.config.inputs.last === 0 && narrow.config.outputs.last === 0 && narrow.config.requestRate.enabled === true && narrow.config.requestRate.value === 48000 && narrow.config.requestBuffer.enabled === true && narrow.config.requestBuffer.value === 256,
  JSON.stringify(narrow),
);
let badCode = 0;
let badBody = '';
try {
  await putCfg({ inputs: { first: 1, last: 0 } });
} catch (e) {
  badCode = e.status || 400;
  badBody = e.message || '';
}
check('PUT /api/asio/config rejeita faixa invertida (400)', badCode === 400 && /maior ou igual/.test(badBody), `${badCode} ${badBody}`);

// Sessão com 2 canais é recusada quando só 1 está aberto; canais dentro da faixa funcionam.
const capBad2 = connect(`${WS}/asio/capture?driver=${encodeURIComponent(key)}&channels=0,1&label=fora-da-faixa`);
await waitFor(() => capBad2.json.some((m) => m.type === 'error') || !!capBad2.closed, 4000);
check('captura fora da faixa habilitada é recusada', capBad2.json.some((m) => m.type === 'error' && /não existe no driver/.test(m.message || '')), JSON.stringify(capBad2.json));

const cap1 = connect(`${WS}/asio/capture?driver=${encodeURIComponent(key)}&channels=0&label=cap-1ch`);
const play1 = connect(`${WS}/asio/playback?driver=${encodeURIComponent(key)}&channels=0&label=play-1ch`);
await waitFor(() => cap1.json.some((m) => m.type === 'hello') && play1.json.some((m) => m.type === 'hello'), 8000);
const h1 = cap1.json.find((m) => m.type === 'hello');
const hp1 = play1.json.find((m) => m.type === 'hello');
check('sessões mono abrem dentro da faixa', !!h1 && !!hp1 && h1.channels.length === 1 && hp1.channels.length === 1, JSON.stringify({ c: cap1.json[0], p: play1.json[0] }).slice(0, 220));
cap1.ch = 1;
const mono = setInterval(() => {
  if (play1.ws.readyState === 1) play1.ws.send(Buffer.from(new Float32Array(256).fill(0.05).buffer));
}, 5);
const narrowReady = await waitFor(async () => {
  const s = await api('/api/asio/status');
  const e = s.engines.find((x) => x.clsid === key);
  return e?.info?.openedInputs?.join(',') === '0' && e?.info?.openedOutputs?.join(',') === '0' && e.stats.callbacks > 10;
});
const stN = narrowReady ? await api('/api/asio/status') : null;
check('motor abre exatamente as faixas habilitadas (1 in / 1 out)', !!stN && stN.engines[0].info.inputChannels.length === 1 && stN.engines[0].info.outputChannels.length === 1, JSON.stringify(stN?.engines?.[0]?.info?.openedInputs));
await sleep(900);
check('captura mono recebe quadros', cap1.pcmFrames > 20000, `${Math.round(cap1.pcmFrames)} quadros`);
const playRec = (await api('/api/asio/status')).sessions.playback.find((s) => s.label === 'play-1ch')?.receivedFrames || 0;
check('saída mono recebe PCM', playRec > 10000, `${playRec} quadros`);

// Reconfiguração ao vivo: move a saída para o canal 2 (índice 1) e mantém a entrada no canal 1.
const capFramesBefore = cap1.pcmFrames;
const rc = await putCfg({ inputs: { enabled: true, first: 0, last: 0 }, outputs: { first: 1, last: 1 } });
check('PUT /api/asio/config com motor rodando reinicia o motor', rc.ok === true && rc.restarted === true && rc.config.outputs.first === 1 && rc.config.outputs.last === 1, JSON.stringify(rc));
const resumedCap = await waitFor(() => cap1.json.some((m) => m.type === 'resumed'), 9000);
check('captura válida recebe "resumed" após reconfigurar', resumedCap, JSON.stringify(cap1.json.map((m) => m.type)));
const playErr = await waitFor(() => play1.json.some((m) => m.type === 'error') && !!play1.closed, 9000);
check('saída fora da nova faixa recebe erro e fecha', playErr && play1.json.some((m) => m.type === 'error' && /reconfigurado/.test(m.message || '')), JSON.stringify({ j: play1.json.map((m) => m.type + ':' + (m.message || '')), c: play1.closed }));
clearInterval(mono);
const stR = await waitFor(async () => {
  const s = await api('/api/asio/status');
  const e = s.engines.find((x) => x.clsid === key);
  return e?.info?.openedOutputs?.join(',') === '1' && e?.info?.openedInputs?.join(',') === '0' && s.sessions.playback.length === 0;
});
check('motor reiniciado com a nova faixa de saída (canal 2)', stR);
const capAfter = await waitFor(() => cap1.pcmFrames > capFramesBefore + 6000, 7000);
check('captura continua fluindo após a reconfiguração', capAfter, `${Math.round(cap1.pcmFrames - capFramesBefore)} quadros`);
cap1.ws.close();
await sleep(300);

// Restaura a faixa completa e confere o endpoint do painel do driver (caminho de erro).
const full = await putCfg({
  inputs: { enabled: true, first: 0, last: inMax - 1 },
  outputs: { first: 0, last: outMax - 1 },
  requestRate: { enabled: false },
  requestBuffer: { enabled: false },
});
check('config restaurada para a faixa completa', full.ok === true && full.config.inputs.last === inMax - 1 && full.config.outputs.last === outMax - 1 && full.config.requestRate.enabled === false && full.config.requestBuffer.enabled === false, JSON.stringify(full.config));
let cpCode = 0;
let cpErr = '';
try {
  await api('/api/asio/control-panel', { method: 'POST', body: JSON.stringify({ driver: 'driver-que-nao-existe-xyz' }) });
} catch (e) {
  cpCode = e.status || 400;
  cpErr = e.message || '';
}
check('POST /api/asio/control-panel valida o driver', cpCode === 400 && /não encontrado/i.test(cpErr), `${cpCode} ${cpErr}`);
const stF = await api('/api/asio/status');
if (stF.engines.length) await api('/api/asio/engine/stop', { method: 'POST', body: '{}' });
const stEnd = await api('/api/asio/status');
check('motor parado ao final do teste de config', stEnd.engines.length === 0, JSON.stringify(stEnd.engines.map((e) => e.state)));

console.log(fails ? `\n${fails} falha(s)` : '\nASIO_E2E_OK');
process.exit(fails ? 1 : 0);

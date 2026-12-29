// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// ASIO no estúdio (qualquer driver ASIO x64 instalado no Windows):
//  - Entradas: canais ASIO viram fontes de áudio do mixer
//    (WebSocket local /asio/capture → AudioWorklet asio-capture-worklet.js).
//  - Saídas: Programa ou buses A–G vão para pares de canais ASIO
//    (AudioWorklet asio-playback-worklet.js → WebSocket local /asio/playback).
//  - Painel "ASIO": tela de configuração do dispositivo no estilo do REAPER
//    ("Audio device settings"), seleção de canais, tom de teste e status do driver.
//    O bridge nativo é o castdeck-asio (Rust, Windows).
//
// O bridge mantém UMA sessão ASIO por driver (muitos drivers, como o Dante Virtual
// Soundcard, só aceitam um host por vez) e reamostra 44,1/96 kHz para 48 kHz; aqui
// tudo trafega em f32le 48 kHz.

const SOURCES = [
  ['program', 'Programa (Master)'],
  ['A', 'Bus A'],
  ['B', 'Bus B'],
  ['C', 'Bus C'],
  ['D', 'Bus D'],
  ['E', 'Bus E'],
  ['F', 'Bus F'],
  ['G', 'Bus G'],
  ['monitor', 'Retorno / Fone (monitor)'],
];
const SOURCE_LABEL = Object.fromEntries(SOURCES);
const CHANNEL_LABEL = { 1: 'Canal', 2: 'Canais' };
const INFOS_TTL_OK = 20000;
const INFOS_TTL_ERR = 5000;
const DRIVERS_TTL = 20000;
const STATUS_TTL = 1500;

const MAX_ASIO_CH = 64;
const RATE_MIN = 8000;
const RATE_MAX = 384000;
const BLOCK_MIN = 16;
const BLOCK_MAX = 16384;
const RATE_SUGGESTIONS = [44100, 48000, 88200, 96000, 176400, 192000];
const BLOCK_SUGGESTIONS = [64, 128, 256, 512, 1024, 2048, 4096];

const normKey = (v) => {
  const s = String(v || '').trim();
  if (/^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i.test(s)) {
    return `{${s.replace(/[{}]/g, '').toUpperCase()}}`;
  }
  return s;
};

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

/** Espelho de normalizeDeviceConfig (server/asio.js): faixas de canais + taxa/bloco solicitados. */
function normalizeCfg(raw = {}, totals = {}) {
  const maxIn = Math.max(1, Math.min(MAX_ASIO_CH, Number(totals.inputs) || MAX_ASIO_CH));
  const maxOut = Math.max(1, Math.min(MAX_ASIO_CH, Number(totals.outputs) || MAX_ASIO_CH));
  const ri = raw && typeof raw.inputs === 'object' && raw.inputs ? raw.inputs : {};
  const ro = raw && typeof raw.outputs === 'object' && raw.outputs ? raw.outputs : {};
  const rr = raw && typeof raw.requestRate === 'object' && raw.requestRate ? raw.requestRate : {};
  const rb = raw && typeof raw.requestBuffer === 'object' && raw.requestBuffer ? raw.requestBuffer : {};
  const inFirst = clampInt(ri.first, 0, maxIn - 1, 0);
  const inLast = Math.max(inFirst, clampInt(ri.last, 0, maxIn - 1, maxIn - 1));
  const outFirst = clampInt(ro.first, 0, maxOut - 1, 0);
  const outLast = Math.max(outFirst, clampInt(ro.last, 0, maxOut - 1, maxOut - 1));
  return {
    inputs: { enabled: ri.enabled !== false, first: inFirst, last: inLast },
    outputs: { first: outFirst, last: outLast },
    requestRate: { enabled: rr.enabled === true, value: clampInt(rr.value, RATE_MIN, RATE_MAX, 48000) },
    requestBuffer: { enabled: rb.enabled === true, value: clampInt(rb.value, BLOCK_MIN, BLOCK_MAX, 256) },
  };
}

const fmtInt = (n) => {
  const v = Number(n) || 0;
  try {
    return v.toLocaleString('pt-BR');
  } catch {
    return String(v);
  }
};

const chRangeLabel = (channels) => {
  if (!Array.isArray(channels) || !channels.length) return '';
  if (channels.length === 1) return `${CHANNEL_LABEL[1]} ${channels[0] + 1}`;
  if (channels.length === 2 && channels[1] === channels[0] + 1) return `${CHANNEL_LABEL[2]} ${channels[0] + 1}–${channels[1] + 1}`;
  return `${CHANNEL_LABEL[2]} ${channels.map((c) => c + 1).join(', ')}`;
};

const statePill = (status, kind = 'in') => {
  switch (status) {
    case 'live':
      return { cls: 'ok', label: kind === 'out' ? 'Enviando' : 'Recebendo' };
    case 'connecting':
      return { cls: 'warn', label: 'Conectando…' };
    case 'waiting':
      return { cls: 'warn', label: 'Aguardando motor…' };
    case 'reconnecting':
      return { cls: 'warn', label: 'Reconectando…' };
    case 'error':
      return { cls: 'err', label: 'Erro' };
    default:
      return { cls: '', label: 'Desligado' };
  }
};

export function createAsio({
  api,
  mixer,
  S,
  $,
  esc,
  icons = {},
  toast,
  modal,
  studioId = '',
  registerInput,
  removeInput,
  onOpenAudioPanel,
  openAsioPanel,
  onOptionsChanged,
} = {}) {
  const panelEl = () => {
    try {
      return $('#panel-asio') || document.getElementById('panel-asio');
    } catch {
      return document.getElementById('panel-asio');
    }
  };
  const inputs = new Map(); // id -> sessão de captura
  const outputs = new Map(); // id -> sessão de reprodução
  const infos = new Map(); // CLSID -> { at, data } (sonda do driver)
  const configs = new Map(); // CLSID -> config do dispositivo (faixas/taxa/bloco), vinda do servidor
  let applyTimer = null;
  let applySeq = 0;
  let probePromise = null;
  let seq = 0;
  let workletsPromise = null;
  let initialized = false;
  let lastToastAt = 0;

  const ui = {
    drivers: null,
    driversAt: 0,
    driversLoading: false,
    driverKey: '',
    probingKey: '',
    status: null,
    statusAt: 0,
    statusLoading: false,
    inPair: '',
    outSource: 'program',
    outPair: '',
    note: '',
    applyState: '', // '' | 'pending' | 'applying' | 'applied' | 'error'
  };

  const storageKey = () => `castdeck.asio.v1.${studioId || 'local'}`;
  const wsProto = () => (location.protocol === 'https:' ? 'wss' : 'ws');

  function warnOnce(msg) {
    const now = Date.now();
    if (now - lastToastAt < 2500) return;
    lastToastAt = now;
    try {
      toast?.(msg, 'warn');
    } catch {}
  }

  // ---------------------------------------------------------------------
  // Worklets (carregados uma vez por AudioContext)
  // ---------------------------------------------------------------------
  function ensureWorklets() {
    if (workletsPromise) return workletsPromise;
    const ctx = mixer?.ctx;
    if (!ctx?.audioWorklet) return Promise.reject(new Error('Este navegador não suporta AudioWorklet (necessário para ASIO).'));
    workletsPromise = Promise.all([
      ctx.audioWorklet.addModule('/js/studio/asio-capture-worklet.js'),
      ctx.audioWorklet.addModule('/js/studio/asio-playback-worklet.js'),
    ]).catch((e) => {
      workletsPromise = null;
      throw new Error('Falha ao carregar os worklets de ASIO: ' + (e?.message || e));
    });
    return workletsPromise;
  }

  function makeCaptureNode(s) {
    const nIn = s.channels.length;
    const node = new AudioWorkletNode(mixer.ctx, 'asio-capture', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      processorOptions: { inChannels: nIn, outL: 0, outR: nIn > 1 ? 1 : 0 },
    });
    return node;
  }

  function makePlaybackChain(s) {
    const ctx = mixer.ctx;
    const node = new AudioWorkletNode(ctx, 'asio-playback', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      processorOptions: { outChannels: s.channels.length },
    });
    // A saída do nó é silenciosa; o sink em ganho 0 garante que o grafo processe o nó.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    node.connect(sink);
    sink.connect(ctx.destination);
    const src = outputSourceNode(s.source);
    if (!src) {
      try {
        node.disconnect();
        sink.disconnect();
      } catch {}
      throw new Error('Barramento de saída não encontrado no mixer.');
    }
    src.connect(node);
    s.node = node;
    s.sink = sink;
    s.srcNode = src;
  }

  function outputSourceNode(source) {
    if (source === 'program') return mixer?.limiter || mixer?.programBus || null;
    if (source === 'monitor') return mixer?.monitorMix || null;
    const bus = mixer?.buses?.get?.(source);
    return bus ? bus.gate || bus.gain : null;
  }

  // ---------------------------------------------------------------------
  // Seletores de dispositivo do Mixer/Intercom: valores "asio:<CLSID>:<canais>"
  // ---------------------------------------------------------------------
  function asioOptionValue(driver, channels) {
    return `asio:${normKey(driver)}:${channels.join(',')}`;
  }

  function parseAsioOptionValue(value) {
    const m = /^asio:(\{[0-9A-F-]{36}\}):([\d,]+)$/i.exec(String(value || ''));
    if (!m) return null;
    const channels = m[2]
      .split(',')
      .filter((x) => x !== '')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0);
    return channels.length ? { driver: normKey(m[1]), channels } : null;
  }

  /** Avisa a UI (Mixer/Intercom/popout) que as opções de ASIO ou as saídas mudaram. */
  function notifyOptionsChanged() {
    try {
      onOptionsChanged?.();
    } catch {}
  }

  /** Se existe uma saída ASIO para "monitor" (Retorno/Fone), muta a saída física padrão. */
  function syncMonitorHardware() {
    const hasAsioMonitor = [...outputs.values()].some((s) => s.source === 'monitor');
    try {
      mixer?.setMonitorOutputEnabled?.(!hasAsioMonitor);
    } catch {}
  }

  /** Opções de entrada/saída ASIO conhecidas (drivers já sondados, dentro da faixa habilitada). */
  function knownDriverOptions(kind) {
    const list = [];
    for (const [key, entry] of infos.entries()) {
      const info = entry?.data;
      if (!info?.ok) continue;
      const cfg = effectiveConfig(info, key);
      const opts = pairOptions(info, kind, cfg);
      if (!opts.length) continue;
      const drvLabel = info.driverName || info.keyName || 'ASIO';
      for (const o of opts) {
        const channels = o.value.split(',').map(Number);
        list.push({ value: asioOptionValue(key, channels), label: `ASIO · ${drvLabel} · ${o.label}`, driver: key, channels, driverLabel: drvLabel });
      }
    }
    return list;
  }

  /** Saídas ASIO disponíveis para os seletores de dispositivo (Programa, buses A–G, monitor). */
  function outputOptions() {
    return knownDriverOptions('out');
  }

  /** Entradas ASIO disponíveis para o seletor "Adicionar fonte" do Mixer. */
  function inputOptions() {
    return knownDriverOptions('in');
  }

  /** Valor atual (asio:<clsid>:<canais>) de uma saída ASIO para o barramento/fonte, ou ''. */
  function outputValueFor(source) {
    const s = [...outputs.values()].find((x) => x.source === source);
    return s ? asioOptionValue(s.driver, s.channels) : '';
  }

  /** Cria/substitui/remove a saída ASIO de um barramento/fonte a partir do valor do seletor. */
  async function setOutputFor(source, value) {
    if (!SOURCE_LABEL[source]) throw new Error('Barramento inválido.');
    const existing = [...outputs.values()].find((x) => x.source === source);
    const parsed = parseAsioOptionValue(value);
    if (!parsed) {
      if (existing) {
        removeOutput(existing.id);
        notifyOptionsChanged();
      }
      return true;
    }
    if (existing && existing.driver === parsed.driver && existing.channels.join(',') === parsed.channels.join(',')) return true;
    if (existing) removeOutput(existing.id);
    await addOutput({ driver: parsed.driver, source, channels: parsed.channels });
    notifyOptionsChanged();
    return true;
  }

  /** Adiciona uma fonte ASIO a partir do valor "asio:<clsid>:<canais>" escolhido no Mixer. */
  async function addInputFromValue(value) {
    const parsed = parseAsioOptionValue(value);
    if (!parsed) throw new Error('Escolha um driver ASIO e canais válidos.');
    const s = await addInput({ driver: parsed.driver, channels: parsed.channels });
    notifyOptionsChanged();
    return s;
  }

  function disposePlaybackChain(s) {
    try {
      s.srcNode?.disconnect(s.node);
    } catch {}
    try {
      s.node?.disconnect();
    } catch {}
    try {
      s.sink?.disconnect();
    } catch {}
    s.node = null;
    s.sink = null;
    s.srcNode = null;
  }

  // ---------------------------------------------------------------------
  // Sondas / listas (frontend)
  // ---------------------------------------------------------------------
  async function fetchDriverInfo(driver, { force = false, timeoutMs = 9000 } = {}) {
    const key = normKey(driver);
    if (!key) return { ok: false, error: 'Driver ASIO não informado.' };
    const cached = infos.get(key);
    const ttl = cached?.data?.ok ? INFOS_TTL_OK : INFOS_TTL_ERR;
    if (!force && cached && Date.now() - cached.at < ttl) return cached.data;
    try {
      const q = `/asio/driver?driver=${encodeURIComponent(key)}${force ? '&refresh=1' : ''}`;
      const data = await api(q);
      if (data?.clsid && data.config) configs.set(normKey(data.clsid), data.config);
      infos.set(key, { at: Date.now(), data });
      return data;
    } catch (e) {
      const data = { ok: false, clsid: key, error: e?.message || 'Falha ao sondar o driver ASIO.' };
      infos.set(key, { at: Date.now(), data });
      return data;
    }
  }

  function pickDefaultDriver() {
    const d = ui.drivers;
    if (!d?.drivers?.length) return '';
    const cur = normKey(ui.driverKey);
    if (cur && d.drivers.some((x) => normKey(x.clsid) === cur)) return cur;
    // Lembra o último driver escolhido; senão usa o primeiro utilizável (ordem alfabética).
    let saved = '';
    try {
      saved = normKey(localStorage.getItem('castdeck.asio.driver') || '');
    } catch {}
    if (saved && d.drivers.some((x) => normKey(x.clsid) === saved)) return saved;
    const ok = d.drivers.find((x) => x.loadable);
    return normKey((ok || d.drivers[0]).clsid);
  }

  async function refreshDrivers({ force = false } = {}) {
    if (ui.driversLoading) return;
    if (!force && ui.drivers && Date.now() - ui.driversAt < DRIVERS_TTL) return;
    ui.driversLoading = true;
    try {
      const data = await api('/asio/drivers' + (force ? '?refresh=1' : ''));
      ui.drivers = data;
      ui.driversAt = Date.now();
      for (const [k, v] of Object.entries(data.configs || {})) configs.set(normKey(k), v);
      if (force) infos.clear();
      ui.driverKey = pickDefaultDriver();
    } catch (e) {
      ui.drivers = { available: false, drivers: [], error: e?.message || 'Falha ao consultar o servidor.' };
      ui.driversAt = Date.now();
    } finally {
      ui.driversLoading = false;
    }
    if (ui.driverKey) probeSelected();
    schedulePaint();
    notifyOptionsChanged();
  }

  async function probeSelected({ force = false } = {}) {
    const key = normKey(ui.driverKey);
    if (!key) return;
    const cached = infos.get(key);
    const ttl = cached?.data?.ok ? INFOS_TTL_OK : INFOS_TTL_ERR;
    if (!force && probePromise && probePromise.key === key) return probePromise.promise;
    if (!force && cached && Date.now() - cached.at < ttl) return;
    ui.probingKey = key;
    const run = (async () => {
      try {
        const data = await api(`/asio/driver?driver=${encodeURIComponent(key)}${force ? '&refresh=1' : ''}`);
        if (data?.clsid && data.config) configs.set(normKey(data.clsid), data.config);
        infos.set(key, { at: Date.now(), data });
      } catch (e) {
        infos.set(key, { at: Date.now(), data: { ok: false, clsid: key, error: e?.message || 'Falha ao sondar o driver ASIO.' } });
      } finally {
        if (ui.probingKey === key) ui.probingKey = '';
      }
    })();
    probePromise = { key, promise: run };
    try {
      await run;
    } finally {
      if (probePromise && probePromise.promise === run) probePromise = null;
    }
    schedulePaint();
    notifyOptionsChanged();
  }

  async function refreshStatus({ force = false } = {}) {
    if (ui.statusLoading) return;
    if (!force && ui.status && Date.now() - ui.statusAt < STATUS_TTL) return;
    ui.statusLoading = true;
    try {
      ui.status = await api('/asio/status');
    } catch {
      // mantém o último status conhecido
    } finally {
      ui.statusLoading = false;
      ui.statusAt = Date.now();
    }
    if (isPanelActive()) paintLive();
  }

  function isPanelActive() {
    const el = panelEl();
    return !!el && el.classList.contains('active');
  }

  function schedulePaint() {
    // render() decide sozinho se redesenha (painel ativo) ou espera a próxima abertura da aba.
    render();
  }

  // ---------------------------------------------------------------------
  // Sessões de captura (entradas)
  // ---------------------------------------------------------------------
  function openCaptureSocket(s) {
    const url = `${wsProto()}://${location.host}/asio/capture?driver=${encodeURIComponent(s.driver)}&channels=${encodeURIComponent(s.channels.join(','))}&label=${encodeURIComponent(s.label || '')}`;
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      s.status = 'error';
      s.error = 'Não foi possível abrir o WebSocket local de captura ASIO.';
      scheduleReconnect(s, openCaptureSocket);
      return;
    }
    ws.binaryType = 'arraybuffer';
    s.ws = ws;
    if (s.status !== 'reconnecting') s.status = 'connecting';
    ws.onopen = () => {
      if (s.ws !== ws) return;
      if (s.status === 'connecting') s.status = 'waiting';
      paintLive();
    };
    ws.onmessage = (ev) => {
      if (s.ws !== ws) return;
      if (typeof ev.data === 'string') {
        let m;
        try {
          m = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (m.type === 'hello') {
          s.status = 'live';
          s.error = '';
          s.retryDelay = 1500;
          s.everLive = true;
          s.sampleRate = m.sampleRate || 48000;
          s.deviceRate = m.deviceRate || 48000;
          s.bufferSize = m.bufferSize || 0;
          ui.note = '';
          try {
            s.node?.port.postMessage({ type: 'reset' });
          } catch {}
          paintLive();
        } else if (m.type === 'reconnecting') {
          s.status = 'reconnecting';
          s.note = m.message || '';
          paintLive();
        } else if (m.type === 'resumed') {
          s.status = 'live';
          s.note = '';
          s.deviceRate = m.deviceRate || s.deviceRate;
          s.bufferSize = m.bufferSize || s.bufferSize;
          paintLive();
        } else if (m.type === 'error') {
          s.error = m.message || 'Erro no ASIO.';
          s.status = 'error';
          warnOnce('ASIO (entrada): ' + s.error);
          paintLive();
        }
        return;
      }
      if (!(ev.data instanceof ArrayBuffer) || !s.node) return;
      const f32 = new Float32Array(ev.data);
      const frames = Math.floor(f32.length / s.channels.length);
      s.frames += frames;
      try {
        s.node.port.postMessage(f32, [ev.data]);
      } catch {}
    };
    ws.onclose = () => {
      if (s.ws !== ws) return;
      s.ws = null;
      if (!s.wanted) {
        s.status = 'stopped';
        return;
      }
      if (s.status === 'error') {
        // Erro do driver (ex.: em uso/sem dispositivo): não martela o servidor; tenta mais devagar.
        s.retryDelay = Math.min(15000, Math.max(4000, (s.retryDelay || 1500) * 1.8));
      } else {
        s.status = 'reconnecting';
        s.retryDelay = 1500;
      }
      paintLive();
      scheduleReconnect(s, openCaptureSocket);
    };
    ws.onerror = () => {};
  }

  function scheduleReconnect(s, opener) {
    if (!s.wanted || s.retryTimer) return;
    const delay = s.retryDelay || 1500;
    s.retryTimer = setTimeout(() => {
      s.retryTimer = null;
      if (!s.wanted) return;
      opener(s);
    }, delay);
  }

  async function addInput({ driver, channels, label = '', tag = '' } = {}) {
    const key = normKey(driver);
    if (!key) throw new Error('Escolha um driver ASIO.');
    const chs = (Array.isArray(channels) ? channels : String(channels || '').split(',')).map((c) => Number(c)).filter((n) => Number.isInteger(n) && n >= 0);
    if (!chs.length) throw new Error('Escolha os canais de entrada.');
    if (chs.length > 2) throw new Error('Selecione no máximo 2 canais por entrada.');
    const dup = [...inputs.values()].find((x) => x.driver === key && x.channels.length === chs.length && x.channels.every((c, i) => c === chs[i]));
    if (dup) throw new Error('Esses canais já estão em uma entrada ASIO ativa.');
    const info = await fetchDriverInfo(key);
    const cfg = effectiveConfig(info, key);
    if (info?.ok && info.channels && info.channels.inputs === 0) throw new Error('Este driver não tem entradas ASIO.');
    if (!cfg.inputs.enabled) throw new Error('As entradas ASIO estão desabilitadas nas configurações do dispositivo.');
    if (info?.ok && info.channels && chs.some((c) => c >= info.channels.inputs)) {
      throw new Error(`Canal de entrada fora do intervalo do driver (0–${info.channels.inputs - 1}).`);
    }
    if (chs.some((c) => c < cfg.inputs.first || c > cfg.inputs.last)) {
      throw new Error(`Canal de entrada fora da faixa habilitada (${cfg.inputs.first + 1}–${cfg.inputs.last + 1}).`);
    }
    if (!ui.driverKey) ui.driverKey = key;
    await ensureWorklets();
    const short = driverShort(info);
    const name = String(label || '').trim() || (chs.length === 2 && chs[1] === chs[0] + 1 ? `${short} ${chs[0] + 1}–${chs[1] + 1}` : `${short} ${chs.map((c) => c + 1).join(' + ')}`);
    const id = `asio:in:${++seq}`;
    const s = {
      id,
      driver: key,
      channels: chs,
      label: name,
      name,
      tag: 'ASIO',
      node: null,
      ws: null,
      status: 'connecting',
      error: '',
      note: '',
      wanted: true,
      retryTimer: null,
      retryDelay: 1500,
      frames: 0,
      everLive: false,
      startedAt: Date.now(),
    };
    s.node = makeCaptureNode(s);
    inputs.set(id, s);
    const okReg = registerInput?.({ id, name, tag: s.tag, node: s.node, release: () => releaseInput(id), meta: { driver: key, channels: chs, label: name } });
    if (okReg === false) {
      inputs.delete(id);
      throw new Error('Não foi possível adicionar a entrada ao mixer.');
    }
    openCaptureSocket(s);
    persist();
    render();
    return s;
  }

  function teardownInput(s) {
    s.wanted = false;
    if (s.retryTimer) {
      clearTimeout(s.retryTimer);
      s.retryTimer = null;
    }
    const ws = s.ws;
    s.ws = null;
    try {
      if (ws && ws.readyState <= 1) ws.close(1000, 'asio-removed');
    } catch {}
    try {
      s.node?.port.postMessage({ type: 'reset' });
      s.node?.disconnect();
    } catch {}
    s.node = null;
    s.status = 'stopped';
  }

  /** Chamado pelo estúdio quando a fonte auxiliar é removida (botão do mixer ou do painel). */
  function releaseInput(id) {
    const s = inputs.get(id);
    if (!s) return;
    teardownInput(s);
    inputs.delete(id);
    persist();
    render();
  }

  /** Remoção pedida pelo painel ASIO: passa pelo estúdio para sumir do mixer também. */
  function removeInputById(id) {
    if (!inputs.has(id)) return;
    if (typeof removeInput === 'function') removeInput(id); // estúdio remove → release() via item.release
    else releaseInput(id);
  }

  // ---------------------------------------------------------------------
  // Sessões de reprodução (saídas)
  // ---------------------------------------------------------------------
  function openPlaybackSocket(s) {
    const url = `${wsProto()}://${location.host}/asio/playback?driver=${encodeURIComponent(s.driver)}&channels=${encodeURIComponent(s.channels.join(','))}&label=${encodeURIComponent(s.label || '')}`;
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      s.status = 'error';
      s.error = 'Não foi possível abrir o WebSocket local de saída ASIO.';
      scheduleReconnect(s, openPlaybackSocket);
      return;
    }
    ws.binaryType = 'arraybuffer';
    s.ws = ws;
    if (s.status !== 'reconnecting') s.status = 'connecting';
    ws.onopen = () => {
      if (s.ws !== ws) return;
      if (s.status === 'connecting') s.status = 'waiting';
      paintLive();
    };
    ws.onmessage = (ev) => {
      if (s.ws !== ws || typeof ev.data !== 'string') return;
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m.type === 'hello') {
        s.status = 'live';
        s.error = '';
        s.retryDelay = 1500;
        s.everLive = true;
        s.sampleRate = m.sampleRate || 48000;
        s.deviceRate = m.deviceRate || 48000;
        s.bufferSize = m.bufferSize || 0;
        ui.note = '';
        paintLive();
      } else if (m.type === 'reconnecting') {
        s.status = 'reconnecting';
        s.note = m.message || '';
        paintLive();
      } else if (m.type === 'resumed') {
        s.status = 'live';
        s.note = '';
        s.deviceRate = m.deviceRate || s.deviceRate;
        s.bufferSize = m.bufferSize || s.bufferSize;
        paintLive();
      } else if (m.type === 'error') {
        s.error = m.message || 'Erro no ASIO.';
        s.status = 'error';
        warnOnce('ASIO (saída): ' + s.error);
        paintLive();
      }
    };
    ws.onclose = () => {
      if (s.ws !== ws) return;
      s.ws = null;
      if (!s.wanted) {
        s.status = 'stopped';
        return;
      }
      if (s.status === 'error') {
        s.retryDelay = Math.min(15000, Math.max(4000, (s.retryDelay || 1500) * 1.8));
      } else {
        s.status = 'reconnecting';
        s.retryDelay = 1500;
      }
      paintLive();
      scheduleReconnect(s, openPlaybackSocket);
    };
    ws.onerror = () => {};
  }

  function bindPlaybackPump(s) {
    s.node.port.onmessage = (ev) => {
      const f32 = ev.data;
      if (!(f32 instanceof Float32Array) || !f32.length) return;
      const nCh = Math.max(1, s.channels.length);
      const frames = Math.floor(f32.length / nCh);
      const ws = s.ws;
      if (ws && ws.readyState === 1 && s.status === 'live') {
        // Socket local atrasado: descarta o quadro inteiro em vez de acumular latência.
        if (ws.bufferedAmount > 64 * 1024) {
          s.droppedFrames += frames;
          return;
        }
        try {
          ws.send(f32.buffer);
          s.frames += frames;
        } catch {
          s.droppedFrames += frames;
        }
      } else {
        s.droppedFrames += frames;
      }
    };
  }

  async function addOutput({ driver, source = 'program', channels, label = '', silent = false } = {}) {
    const key = normKey(driver);
    if (!key) throw new Error('Escolha um driver ASIO.');
    const src = SOURCE_LABEL[source] ? source : '';
    if (!src) throw new Error('Escolha o barramento de saída (Programa ou bus A–G).');
    const chs = (Array.isArray(channels) ? channels : String(channels || '').split(',')).map((c) => Number(c)).filter((n) => Number.isInteger(n) && n >= 0);
    if (!chs.length) throw new Error('Escolha os canais de saída.');
    if (chs.length > 2) throw new Error('Selecione no máximo 2 canais por saída.');
    if ([...outputs.values()].some((x) => x.source === src)) throw new Error(`${SOURCE_LABEL[src]} já tem uma saída ASIO. Remova-a antes de criar outra.`);
    const clash = [...outputs.values()].find((x) => x.driver === key && x.channels.some((c) => chs.includes(c)));
    if (clash) throw new Error(`Canal(ais) ${clash.channels.filter((c) => chs.includes(c)).map((c) => c + 1).join(', ')} já usados em outra saída ASIO.`);
    const info = await fetchDriverInfo(key);
    const cfg = effectiveConfig(info, key);
    if (info?.ok && info.channels && info.channels.outputs === 0) throw new Error('Este driver não tem saídas ASIO.');
    if (info?.ok && info.channels && chs.some((c) => c >= info.channels.outputs)) {
      throw new Error(`Canal de saída fora do intervalo do driver (0–${info.channels.outputs - 1}).`);
    }
    if (chs.some((c) => c < cfg.outputs.first || c > cfg.outputs.last)) {
      throw new Error(`Canal de saída fora da faixa habilitada (${cfg.outputs.first + 1}–${cfg.outputs.last + 1}).`);
    }
    if (!ui.driverKey) ui.driverKey = key;
    await ensureWorklets();
    const short = driverShort(info);
    const chLabel = chs.length === 2 && chs[1] === chs[0] + 1 ? `${short} ${chs[0] + 1}–${chs[1] + 1}` : `${short} ${chs.map((c) => c + 1).join(' + ')}`;
    const id = `asio:out:${++seq}`;
    const s = {
      id,
      driver: key,
      source: src,
      channels: chs,
      label: String(label || '').trim() || `${SOURCE_LABEL[src]} → ${chLabel}`,
      node: null,
      sink: null,
      srcNode: null,
      ws: null,
      status: 'connecting',
      error: '',
      note: '',
      wanted: true,
      retryTimer: null,
      retryDelay: 1500,
      frames: 0,
      droppedFrames: 0,
      everLive: false,
      startedAt: Date.now(),
    };
    makePlaybackChain(s); // pode lançar erro antes de registrar
    bindPlaybackPump(s);
    outputs.set(id, s);
    openPlaybackSocket(s);
    persist();
    render();
    notifyOptionsChanged();
    return s;
  }

  function teardownOutput(s) {
    s.wanted = false;
    if (s.retryTimer) {
      clearTimeout(s.retryTimer);
      s.retryTimer = null;
    }
    const ws = s.ws;
    s.ws = null;
    try {
      if (ws && ws.readyState <= 1) ws.close(1000, 'asio-removed');
    } catch {}
    try {
      if (s.node) s.node.port.onmessage = null;
    } catch {}
    disposePlaybackChain(s);
    s.status = 'stopped';
  }

  function removeOutput(id) {
    const s = outputs.get(id);
    if (!s) return;
    teardownOutput(s);
    outputs.delete(id);
    persist();
    render();
    notifyOptionsChanged();
  }

  async function testToneFor({ driver, channels, seconds = 2.5, hz = 440 } = {}) {
    const key = normKey(driver) || normKey(ui.driverKey);
    const out = await api('/asio/test-tone', { method: 'POST', body: { driver: key, channels, hz, seconds } });
    return out;
  }

  // ---------------------------------------------------------------------
  // Persistência
  // ---------------------------------------------------------------------
  function persist() {
    // Mantém a saída física do retorno coerente com a existência (ou não) de uma saída ASIO "monitor".
    syncMonitorHardware();
    try {
      const data = {
        v: 1,
        inputs: [...inputs.values()].map((s) => ({ driver: s.driver, channels: s.channels, label: s.label, tag: s.tag })),
        outputs: [...outputs.values()].map((s) => ({ driver: s.driver, source: s.source, channels: s.channels, label: s.label })),
      };
      localStorage.setItem(storageKey(), JSON.stringify(data));
    } catch {}
  }

  function loadSaved() {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey()) || 'null');
      if (!raw || typeof raw !== 'object') return null;
      return raw;
    } catch {
      return null;
    }
  }

  async function restore() {
    syncMonitorHardware();
    const saved = loadSaved();
    if (!saved) return;
    let errs = 0;
    let firstErr = '';
    for (const o of Array.isArray(saved.outputs) ? saved.outputs : []) {
      if (!o || !o.driver || !Array.isArray(o.channels) || !o.channels.length) continue;
      try {
        await addOutput({ driver: o.driver, source: o.source, channels: o.channels, label: o.label || '' });
      } catch (e) {
        errs += 1;
        firstErr ||= e?.message || '';
      }
    }
    for (const i of Array.isArray(saved.inputs) ? saved.inputs : []) {
      if (!i || !i.driver || !Array.isArray(i.channels) || !i.channels.length) continue;
      try {
        await addInput({ driver: i.driver, channels: i.channels, label: i.label || '', tag: i.tag || '' });
      } catch (e) {
        errs += 1;
        firstErr ||= e?.message || '';
      }
    }
    if (errs) warnOnce(`ASIO: não foi possível restaurar ${errs} conexão(ões) salva(s). ${firstErr}`);
    schedulePaint();
  }

  // ---------------------------------------------------------------------
  // Painel "ASIO"
  // ---------------------------------------------------------------------
  /** Nome curto do driver para rótulos: "Realtek ASIO" → "Realtek", "X-USB ASIO Driver" → "X-USB Driver". */
  function driverShort(info) {
    if (!info) return 'ASIO';
    const raw = String(info.driverName || info.keyName || 'ASIO')
      .replace(/\(x64\)/gi, '')
      .replace(/\bASIO\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return raw || 'ASIO';
  }

  /** Config efetiva do driver: a salva no servidor normalizada pelos totais de canais da sonda. */
  function effectiveConfig(info, key) {
    const k = normKey(key);
    const totals = info?.ok && info.channels ? { inputs: info.channels.inputs || 0, outputs: info.channels.outputs || 0 } : {};
    return normalizeCfg(configs.get(k) || {}, totals);
  }

  /** Pares (ou canal único no fim de faixa ímpar) disponíveis DENTRO da faixa habilitada. */
  function pairOptions(info, kind, cfg) {
    const list = [];
    if (!info?.ok) return list;
    const total = kind === 'in' ? info.channels?.inputs || 0 : info.channels?.outputs || 0;
    if (total <= 0) return list;
    const range = kind === 'in' ? cfg?.inputs : cfg?.outputs;
    if (!range) return list;
    if (kind === 'in' && range.enabled === false) return list;
    const first = Math.max(0, Math.min(total - 1, range.first));
    const last = Math.max(first, Math.min(total - 1, range.last));
    const names = (kind === 'in' ? info.channelsInfo?.inputs : info.channelsInfo?.outputs) || [];
    for (let c = first; c <= last; c += 2) {
      const chs = c + 1 <= last ? [c, c + 1] : [c];
      const nm = chs.map((i) => names.find((n) => Number(n.index) === i)?.name || '').filter(Boolean).join(', ');
      list.push({ value: chs.join(','), label: `${chRangeLabel(chs)}${nm ? ` · ${nm}` : ''}` });
    }
    return list;
  }

  function ensureSelections(info, cfg) {
    const inOpts = pairOptions(info, 'in', cfg);
    if (!inOpts.some((o) => o.value === ui.inPair)) ui.inPair = inOpts[0]?.value || '';
    const outOpts = pairOptions(info, 'out', cfg);
    if (!outOpts.some((o) => o.value === ui.outPair)) ui.outPair = outOpts[0]?.value || '';
    if (!SOURCE_LABEL[ui.outSource]) ui.outSource = 'program';
  }

  // ---------------------------------------------------------------------
  // Aplicação da configuração do dispositivo (estilo REAPER)
  // ---------------------------------------------------------------------
  function applyStateText() {
    switch (ui.applyState) {
      case 'pending':
        return 'Alterações pendentes…';
      case 'applying':
        return 'Aplicando…';
      case 'applied':
        return 'Configurações aplicadas.';
      case 'error':
        return 'Falha ao aplicar as configurações.';
      default:
        return '';
    }
  }

  function paintApplyState() {
    const el = panelEl();
    const span = el?.querySelector('#asio-apply-state');
    if (span) span.textContent = applyStateText();
  }

  /** Remove sessões do driver que ficaram fora da faixa habilitada (após aplicar a config). */
  function pruneOutOfRange(key, cfg) {
    const k = normKey(key);
    const inR = (c, r) => c >= r.first && c <= r.last;
    let n = 0;
    const badIn = [...inputs.values()]
      .filter((s) => s.driver === k && (!cfg.inputs.enabled || s.channels.some((c) => !inR(c, cfg.inputs))))
      .map((s) => s.id);
    for (const id of badIn) {
      removeInputById(id);
      n += 1;
    }
    const badOut = [...outputs.values()].filter((s) => s.driver === k && s.channels.some((c) => !inR(c, cfg.outputs))).map((s) => s.id);
    for (const id of badOut) {
      removeOutput(id);
      n += 1;
    }
    return n;
  }

  /** Salva a config no servidor (com debounce) e reinicia o motor em uso para aplicá-la. */
  function queueApplyConfig(key, cfg) {
    const k = normKey(key);
    configs.set(k, cfg);
    ui.applyState = 'pending';
    paintApplyState();
    if (applyTimer) clearTimeout(applyTimer);
    applyTimer = setTimeout(async () => {
      applyTimer = null;
      const mySeq = ++applySeq;
      ui.applyState = 'applying';
      paintApplyState();
      try {
        const res = await api('/asio/config', { method: 'PUT', body: { driver: k, config: cfg } });
        if (mySeq !== applySeq) return;
        if (res?.config) configs.set(k, res.config);
        ui.applyState = 'applied';
        const pruned = pruneOutOfRange(k, res?.config || cfg);
        if (pruned) toast?.(`ASIO: ${pruned} conexão(ões) removida(s) por ficarem fora da faixa habilitada.`, 'warn');
        render();
        paintApplyState();
        syncMonitorHardware();
        notifyOptionsChanged();
      } catch (e) {
        if (mySeq !== applySeq) return;
        ui.applyState = 'error';
        const msg = e?.message || String(e);
        ui.note = 'Não foi possível aplicar as configurações do ASIO: ' + msg;
        toast?.('ASIO: ' + msg, 'err');
        // Reverte para a última config confirmada pelo servidor.
        try {
          const fresh = await api(`/asio/driver?driver=${encodeURIComponent(k)}&refresh=1`);
          if (fresh?.config) configs.set(k, fresh.config);
          infos.set(k, { at: Date.now(), data: fresh });
        } catch {}
        render();
      }
    }, 350);
  }

  async function openDriverControlPanel() {
    const key = normKey(ui.driverKey);
    if (!key) return;
    const btn = panelEl()?.querySelector('#asio-open-panel');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Abrindo…';
    }
    try {
      const res = await api('/asio/control-panel', { method: 'POST', body: { driver: key } });
      toast?.(res?.via === 'engine' ? 'Painel de configuração do driver aberto.' : 'Abrindo o painel de configuração do driver ASIO…', 'ok');
    } catch (e) {
      toast?.('ASIO Configuration: ' + (e?.message || e), 'err');
    }
    render();
  }

  function sessionSubtitle(s, kind) {
    const info = infos.get(normKey(s.driver))?.data;
    const names = (kind === 'in' ? info?.channelsInfo?.inputs : info?.channelsInfo?.outputs) || [];
    const chNames = (s.channels || [])
      .map((c) => names.find((n) => Number(n.index) === c)?.name || '')
      .filter(Boolean)
      .join(', ');
    const drv = driverShort(info);
    const parts = [`${drv} · ${chRangeLabel(s.channels)}`];
    if (chNames) parts.push(chNames);
    if (kind === 'out') parts.unshift(SOURCE_LABEL[s.source] || s.source);
    if (s.status === 'live') {
      const nFrames = s.frames || 0;
      const secs = Math.max(0.001, (Date.now() - s.startedAt) / 1000);
      const rate = Math.round(nFrames / secs);
      if (kind === 'in') parts.push(`${fmtInt(rate)} quadros/s`);
      else parts.push(`${fmtInt(s.frames)} quadros enviados${s.droppedFrames ? ` · ${fmtInt(s.droppedFrames)} descartados` : ''}`);
    }
    return parts.join(' · ');
  }

  function rowHtml(s, kind) {
    const pill = statePill(s.status, kind);
    const errText = s.error || (s.status === 'reconnecting' ? s.note : '') || '';
    const attr = kind === 'in' ? 'data-asio-in' : 'data-asio-out';
    const rmAttr = kind === 'in' ? 'data-asio-remove-in' : 'data-asio-remove-out';
    return `<div class="dest-row asio-row" ${attr}="${esc(s.id)}">
      <div class="meta">
        <strong>${esc(s.name || s.label)}</strong>
        <span data-asio-sub>${esc(sessionSubtitle(s, kind))}</span>
        ${errText ? `<span class="asio-row-err" data-asio-err>${esc(errText)}</span>` : ''}
      </div>
      <span class="pill ${pill.cls}" data-asio-state>${pill.label}</span>
      <div class="row asio-row-actions">
        ${kind === 'out' ? `<button type="button" class="btn sm ghost" data-asio-tone="${esc(s.id)}" title="Envia um tom de 440 Hz por 2 s nestes canais (confira no destino)">Tom 440 Hz</button>` : ''}
        <button type="button" class="btn sm ghost" ${rmAttr}="${esc(s.id)}" title="Remover esta ${kind === 'in' ? 'entrada' : 'saída'} ASIO">Remover</button>
      </div>
    </div>`;
  }

  function render() {
    const el = panelEl();
    if (!el) return;
    if (el.classList.contains('active') === false && el.firstElementChild && el.dataset.asioRendered === '1') {
      // Painel inativo: não redesenha; o próximo switchTab chama render() de novo.
      return;
    }
    const D = ui.drivers;
    const status = ui.status;
    const available = !!(D ? D.available : status?.available);
    const head = `<div class="dm-head"><h4>ASIO</h4><span class="row"><span class="pill ${available ? 'ok' : 'err'}">${available ? 'Disponível' : 'Indisponível'}</span><button type="button" class="btn sm ghost icon" id="asio-refresh" title="Atualizar drivers e status ASIO" aria-label="Atualizar">${icons.refresh || '↻'}</button></span></div>`;

    if (D && D.available === false) {
      el.innerHTML = `<div class="asio-panel">${head}
        <p class="hint err">${esc(D.error || 'ASIO indisponível.')}</p>
        <p class="hint">O ASIO é um recurso nativo do <b>Windows</b> para interfaces de áudio profissionais. Para habilitar no modo desenvolvedor, compile o bridge: <code>cargo build --release --manifest-path native/asio-bridge/Cargo.toml</code> (no app instalado ele já vem incluído).</p>
      </div>`;
      bindPanel(el);
      el.dataset.asioRendered = '1';
      return;
    }

    if (!D) {
      el.innerHTML = `<div class="asio-panel">${head}<p class="hint asio-loading"><span class="spinner"></span> Consultando drivers ASIO…</p></div>`;
      bindPanel(el);
      el.dataset.asioRendered = '1';
      refreshDrivers();
      refreshStatus({ force: true });
      return;
    }

    const dKey = normKey(ui.driverKey);
    const dInfo = infos.get(dKey)?.data || null;
    const dLoading = ui.probingKey === dKey || (!dInfo && !!dKey);
    const cfg = effectiveConfig(dInfo, dKey);
    const totalsKnown = !!dInfo?.ok;
    const totalIn = totalsKnown ? Number(dInfo.channels?.inputs) || 0 : 0;
    const totalOut = totalsKnown ? Number(dInfo.channels?.outputs) || 0 : 0;
    const drvTitle = dInfo?.keyName || dInfo?.description || 'Driver ASIO';

    // ---- Status do driver selecionado ----
    let statusCard = '';
    if (!dKey) {
      statusCard = `<p class="hint err">Nenhum driver ASIO registrado neste PC.</p>`;
    } else if (dLoading) {
      statusCard = `<div class="asio-card"><div class="asio-card-head"><b>${esc(drvTitle)}</b><span class="pill">Sondando…</span></div><p class="hint"><span class="spinner"></span> Consultando canais, taxa e buffer…</p></div>`;
    } else if (!dInfo?.ok) {
      const err = dInfo?.error || 'O driver selecionado não respondeu.';
      statusCard = `<div class="asio-card err">
        <div class="asio-card-head"><b>${esc(drvTitle)}</b><span class="pill err">Indisponível</span></div>
        <p class="asio-card-err">${esc(err)}</p>
        <ul class="asio-card-tips hint">
          <li>Confira se o dispositivo está conectado e ligado.</li>
          <li>Feche outros programas que possam estar usando o driver (DAWs, players, OBS…): muitos drivers ASIO aceitam um único aplicativo por vez.</li>
          <li>Abra o painel do próprio driver em <b>ASIO Configuration…</b> para conferir canais, clock e licença/ativação, se houver.</li>
        </ul>
      </div>`;
    } else {
      const rate = Number(dInfo.sampleRate) || 0;
      const buf = dInfo.bufferSize;
      const lat = dInfo.latency;
      const latMs = lat && rate ? Math.max(lat.input || 0, lat.output || 0) / rate * 1000 : 0;
      const semCanais = totalIn === 0 || totalOut === 0;
      statusCard = `<div class="asio-card ${semCanais ? 'err' : 'ok'}">
        <div class="asio-card-head"><b>${esc(dInfo.driverName || dInfo.keyName || drvTitle)}</b><span class="pill ${semCanais ? 'warn' : 'ok'}">${semCanais ? 'Sem canais' : 'Pronto'}</span></div>
        <p class="asio-card-line">${esc(dInfo.driverName || dInfo.keyName || '')}${dInfo.version != null ? ` · v${esc(String(dInfo.version))}` : ''} · <b>${fmtInt(totalIn)}</b> entradas / <b>${fmtInt(totalOut)}</b> saídas</p>
        <p class="asio-card-line">Clock atual: ${rate ? `${fmtInt(rate)} Hz` : 'não informado'}${buf?.preferred ? ` · buffer preferido ${fmtInt(buf.preferred)} quadros` : ''}${latMs ? ` · latência ≈ ${latMs.toFixed(1)} ms` : ''}${dInfo.running ? ' · em uso por este estúdio' : ''}</p>
        ${semCanais ? `<p class="asio-card-err">O driver abriu, mas está com 0 canais. Abra o painel do driver em <b>ASIO Configuration…</b>, configure os canais e clique em ↻.</p>` : ''}
      </div>`;
    }

    // ---- Tela de configuração do dispositivo, no estilo do "Audio device settings" do REAPER ----
    const opts = (D.drivers || [])
      .map((d) => `<option value="${esc(normKey(d.clsid))}" ${normKey(d.clsid) === dKey ? 'selected' : ''}>${esc(d.keyName || d.description || d.clsid)}${d.loadable ? '' : ' — indisponível'}</option>`)
      .join('');
    const rangeDisabled = !totalsKnown || (totalIn <= 0 && totalOut <= 0);
    const inRangeDis = rangeDisabled || totalIn <= 0 || !cfg.inputs.enabled;
    const outRangeDis = rangeDisabled || totalOut <= 0;
    const chOptions = (count, selected) => Array.from({ length: count }, (_, i) => `<option value="${i}" ${i === selected ? 'selected' : ''}>${i + 1}</option>`).join('');
    const inFirstOpts = inRangeDis ? `<option value="${cfg.inputs.first}">${cfg.inputs.first + 1}</option>` : chOptions(totalIn, cfg.inputs.first);
    const inLastOpts = inRangeDis ? `<option value="${cfg.inputs.last}">${cfg.inputs.last + 1}</option>` : chOptions(totalIn, cfg.inputs.last);
    const outFirstOpts = outRangeDis ? `<option value="${cfg.outputs.first}">${cfg.outputs.first + 1}</option>` : chOptions(totalOut, cfg.outputs.first);
    const outLastOpts = outRangeDis ? `<option value="${cfg.outputs.last}">${cfg.outputs.last + 1}</option>` : chOptions(totalOut, cfg.outputs.last);
    let deviceBlock;
    if (!D.drivers || !(D.drivers || []).length) {
      deviceBlock = `<div class="asio-device" id="asio-device">
        <div class="asio-device-title">Configurações do dispositivo de áudio</div>
        <p class="hint err">Nenhum driver ASIO registrado no Windows. Instale o driver ASIO x64 do seu dispositivo e clique em ↻.</p>
      </div>`;
    } else {
      deviceBlock = `<div class="asio-device" id="asio-device">
        <div class="asio-device-title">Configurações do dispositivo de áudio</div>
        <div class="asio-form-row">
          <label class="asio-form-label" for="asio-system">Sistema de áudio:</label>
          <select class="input" id="asio-system" disabled aria-label="Sistema de áudio"><option value="asio">ASIO</option></select>
        </div>
        <div class="asio-form-row">
          <label class="asio-form-label" for="asio-driver">Driver ASIO:</label>
          <select class="input" id="asio-driver" title="Todos os drivers ASIO instalados neste Windows">${opts || '<option value="">Nenhum driver ASIO encontrado</option>'}</select>
        </div>
        ${statusCard}
        <div class="asio-form-row asio-check-row">
          <label class="asio-check" title="Ativar os canais de entrada do driver selecionado"><input type="checkbox" id="asio-in-enabled" ${cfg.inputs.enabled ? 'checked' : ''} ${rangeDisabled || totalIn <= 0 ? 'disabled' : ''}><span>Habilitar entradas:</span></label>
        </div>
        <div class="asio-range-row">
          <label class="asio-range-field"><span>Primeiro</span><select class="input" id="asio-in-first" ${inRangeDis ? 'disabled' : ''} title="Primeiro canal de entrada habilitado">${inFirstOpts}</select></label>
          <label class="asio-range-field"><span>Último</span><select class="input" id="asio-in-last" ${inRangeDis ? 'disabled' : ''} title="Último canal de entrada habilitado">${inLastOpts}</select></label>
        </div>
        <div class="asio-range-title">Faixa de saída:</div>
        <div class="asio-range-row">
          <label class="asio-range-field"><span>Primeiro</span><select class="input" id="asio-out-first" ${outRangeDis ? 'disabled' : ''} title="Primeiro canal de saída habilitado">${outFirstOpts}</select></label>
          <label class="asio-range-field"><span>Último</span><select class="input" id="asio-out-last" ${outRangeDis ? 'disabled' : ''} title="Último canal de saída habilitado">${outLastOpts}</select></label>
        </div>
        <div class="asio-opt-row">
          <div class="asio-opt">
            <label class="asio-check" title="Pede ao driver a taxa de amostragem escolhida ao abrir o dispositivo"><input type="checkbox" id="asio-req-rate" ${cfg.requestRate.enabled ? 'checked' : ''}><span>Solicitar taxa de amostragem:</span></label>
            <input class="input asio-num" id="asio-rate-val" type="number" inputmode="numeric" min="${RATE_MIN}" max="${RATE_MAX}" step="1" list="asio-rate-list" value="${cfg.requestRate.value}" ${cfg.requestRate.enabled ? '' : 'disabled'} title="Taxa em Hz (ex.: 44100, 48000, 96000)" aria-label="Taxa de amostragem solicitada (Hz)">
          </div>
          <div class="asio-opt">
            <label class="asio-check" title="Pede ao driver o tamanho de bloco escolhido (se suportado)"><input type="checkbox" id="asio-req-buf" ${cfg.requestBuffer.enabled ? 'checked' : ''}><span>Solicitar tamanho de bloco:</span></label>
            <input class="input asio-num" id="asio-buf-val" type="number" inputmode="numeric" min="${BLOCK_MIN}" max="${BLOCK_MAX}" step="1" list="asio-buf-list" value="${cfg.requestBuffer.value}" ${cfg.requestBuffer.enabled ? '' : 'disabled'} title="Tamanho do bloco em quadros (ex.: 128, 256, 512)" aria-label="Tamanho de bloco solicitado (quadros)">
          </div>
          <datalist id="asio-rate-list">${RATE_SUGGESTIONS.map((v) => `<option value="${v}"></option>`).join('')}</datalist>
          <datalist id="asio-buf-list">${BLOCK_SUGGESTIONS.map((v) => `<option value="${v}"></option>`).join('')}</datalist>
        </div>
        <div class="asio-device-actions">
          <button type="button" class="btn sm" id="asio-open-panel" ${dKey && totalsKnown ? '' : 'disabled'} title="Abrir o painel de configuração do próprio driver (ASIO Configuration)">ASIO Configuration…</button>
          <span class="hint asio-apply-state" id="asio-apply-state">${esc(applyStateText())}</span>
        </div>
        <p class="hint">As faixas definem quais canais ficam ativos no motor ASIO (como no REAPER). Sem “Solicitar taxa”, o CastDeck usa o relógio atual do driver e converte para 48 kHz se preciso; sem “Solicitar tamanho de bloco”, usa o buffer preferido do driver.</p>
      </div>`;
    }

    ensureSelections(dInfo, cfg);
    const inOpts = pairOptions(dInfo, 'in', cfg);
    const outOpts = pairOptions(dInfo, 'out', cfg);
    const canIn = !!(dInfo?.ok && cfg.inputs.enabled && inOpts.length);
    const canOut = !!(dInfo?.ok && outOpts.length);
    const inPlaceholder = !dInfo?.ok ? (dLoading ? 'Sondando…' : 'Driver indisponível') : !cfg.inputs.enabled ? 'Entradas desabilitadas' : 'Sem entradas na faixa';
    const outPlaceholder = !dInfo?.ok ? (dLoading ? 'Sondando…' : 'Driver indisponível') : 'Sem saídas na faixa';

    // ---- Listas de sessões ativas ----
    const inList = [...inputs.values()];
    const outList = [...outputs.values()];
    const inRows = inList.length
      ? inList.map((s) => rowHtml(s, 'in')).join('')
      : `<p class="hint">Nenhuma entrada ASIO ativa. Adicione um par de canais para trazê-lo ao mixer como fonte.</p>`;
    const outRows = outList.length
      ? outList.map((s) => rowHtml(s, 'out')).join('')
      : `<p class="hint">Nenhuma saída ASIO ativa. Envie o Programa ou um bus A–G para um par de canais do driver.</p>`;

    const activeEngine = (status?.engines || []).find((e) => normKey(e.clsid) === dKey) || status?.engines?.[0];
    const engineLine = activeEngine?.info
      ? `<p class="hint" id="asio-engine-line">Motor ASIO: ${esc(activeEngine.info.driverName || '')} · ${activeEngine.info.inputChannels?.length || 0} in / ${activeEngine.info.outputChannels?.length || 0} out · buffer ${fmtInt(activeEngine.info.bufferSize)} · ${fmtInt(activeEngine.info.deviceRate)} Hz${activeEngine.info.resampled ? ' (reamostrado p/ 48 kHz)' : ''}${activeEngine.stats?.callbacks ? ` · ${fmtInt(activeEngine.stats.callbacks)} callbacks` : ''}</p>`
      : `<p class="hint" id="asio-engine-line">Motor ASIO parado — ele inicia sozinho ao adicionar uma entrada ou saída, e para após 15 s sem uso.</p>`;

    el.innerHTML = `<div class="asio-panel">
      ${head}
      ${D.error ? `<p class="hint err">${esc(D.error)}</p>` : ''}
      <div class="asio-note" id="asio-note" ${ui.note ? '' : 'hidden'}>${esc(ui.note)}</div>
      ${deviceBlock}
      ${engineLine}

      <div class="dm-head"><h4>Entradas (ASIO → CastDeck)</h4><span class="hint">viram canais do mixer</span></div>
      <div class="asio-add-row">
        <label class="field"><span>Canais de entrada</span>
          <select class="input" id="asio-in-pair" ${canIn ? '' : 'disabled'}>${canIn ? inOpts.map((o) => `<option value="${esc(o.value)}" ${o.value === ui.inPair ? 'selected' : ''}>${esc(o.label)}</option>`).join('') : `<option value="">${esc(inPlaceholder)}</option>`}</select>
        </label>
        <button type="button" class="btn sm primary" id="asio-in-add" ${canIn ? '' : 'disabled'} title="Adicionar estes canais como fonte de áudio no mixer">+ Adicionar entrada</button>
      </div>
      <div class="dest-status asio-list" id="asio-in-list">${inRows}</div>

      <div class="dm-head"><h4>Saídas (CastDeck → ASIO)</h4><span class="hint">Programa e buses A–G</span></div>
      <div class="asio-add-row">
        <label class="field"><span>Barramento</span>
          <select class="input" id="asio-out-source">${SOURCES.map(([v, l]) => `<option value="${v}" ${v === ui.outSource ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        </label>
        <label class="field"><span>Canais de saída</span>
          <select class="input" id="asio-out-pair" ${canOut ? '' : 'disabled'}>${canOut ? outOpts.map((o) => `<option value="${esc(o.value)}" ${o.value === ui.outPair ? 'selected' : ''}>${esc(o.label)}</option>`).join('') : `<option value="">${esc(outPlaceholder)}</option>`}</select>
        </label>
        <button type="button" class="btn sm primary" id="asio-out-add" ${canOut ? '' : 'disabled'} title="Enviar este barramento para os canais escolhidos">+ Adicionar saída</button>
      </div>
      <div class="dest-status asio-list" id="asio-out-list">${outRows}</div>
      <p class="hint">Sem áudio tocando no barramento, a saída envia silêncio. Dois destinos não podem usar os mesmos canais ao mesmo tempo.</p>

      <details class="asio-guide">
        <summary><b>Dica: entradas, saídas e faixas de canais</b></summary>
        <ol>
          <li>As <b>faixas</b> em Configurações do dispositivo definem quais canais o motor ASIO abre; só os canais dentro delas aparecem em “Entradas” e “Saídas”.</li>
          <li><b>Entradas</b> viram fontes do mixer (tag <b>ASIO</b>) e vão ao ar pelo Programa ou pelos buses como qualquer microfone ou mesa.</li>
          <li><b>Saídas</b> enviam o Programa (Master) ou um bus A–G para um par de canais do driver — para monitoração, PA, gravador ou outro aplicativo.</li>
          <li>Use <b>Tom 440 Hz</b> em cada saída para conferir o sinal no destino antes de ir ao ar.</li>
          <li>Sem “Solicitar taxa de amostragem”, o CastDeck usa o relógio atual do driver e converte para 48 kHz se preciso; sem “Solicitar tamanho de bloco”, usa o buffer preferido do driver.</li>
        </ol>
      </details>
    </div>`;
    bindPanel(el);
    el.dataset.asioRendered = '1';
  }

  function bindPanel(el) {
    const $id = (id) => el.querySelector('#' + id);
    const refresh = $id('asio-refresh');
    if (refresh) {
      refresh.onclick = async () => {
        ui.driversAt = 0;
        infos.clear();
        ui.statusAt = 0;
        refreshDrivers({ force: true });
        refreshStatus({ force: true });
      };
    }
    const driverSel = $id('asio-driver');
    if (driverSel) {
      driverSel.onchange = () => {
        ui.driverKey = normKey(driverSel.value);
        ui.inPair = '';
        ui.outPair = '';
        ui.applyState = '';
        try {
          if (ui.driverKey) localStorage.setItem('castdeck.asio.driver', ui.driverKey);
        } catch {}
        if (ui.driverKey) probeSelected();
        render();
      };
    }
    // ---- Configurações do dispositivo (estilo REAPER): faixas de canais, taxa e bloco ----
    const curInfo = () => infos.get(normKey(ui.driverKey))?.data || null;
    const commitCfg = (patchFn) => {
      const key = normKey(ui.driverKey);
      if (!key) return;
      const info = curInfo();
      const next = JSON.parse(JSON.stringify(effectiveConfig(info, key)));
      patchFn(next, info);
      queueApplyConfig(key, next);
      render();
    };
    const inEnabled = $id('asio-in-enabled');
    if (inEnabled) {
      inEnabled.onchange = () => commitCfg((c) => {
        c.inputs.enabled = !!inEnabled.checked;
      });
    }
    const inFirst = $id('asio-in-first');
    if (inFirst) {
      inFirst.onchange = () => {
        const v = Math.max(0, Math.round(Number(inFirst.value) || 0));
        commitCfg((c, info) => {
          const max = Math.max(0, (Number(info?.channels?.inputs) || 1) - 1);
          c.inputs.first = Math.max(0, Math.min(max, v));
          if (c.inputs.last < c.inputs.first) c.inputs.last = c.inputs.first;
        });
      };
    }
    const inLast = $id('asio-in-last');
    if (inLast) {
      inLast.onchange = () => {
        const v = Math.max(0, Math.round(Number(inLast.value) || 0));
        commitCfg((c, info) => {
          const max = Math.max(0, (Number(info?.channels?.inputs) || 1) - 1);
          c.inputs.last = Math.max(0, Math.min(max, v));
          if (c.inputs.first > c.inputs.last) c.inputs.first = c.inputs.last;
        });
      };
    }
    const outFirst = $id('asio-out-first');
    if (outFirst) {
      outFirst.onchange = () => {
        const v = Math.max(0, Math.round(Number(outFirst.value) || 0));
        commitCfg((c, info) => {
          const max = Math.max(0, (Number(info?.channels?.outputs) || 1) - 1);
          c.outputs.first = Math.max(0, Math.min(max, v));
          if (c.outputs.last < c.outputs.first) c.outputs.last = c.outputs.first;
        });
      };
    }
    const outLast = $id('asio-out-last');
    if (outLast) {
      outLast.onchange = () => {
        const v = Math.max(0, Math.round(Number(outLast.value) || 0));
        commitCfg((c, info) => {
          const max = Math.max(0, (Number(info?.channels?.outputs) || 1) - 1);
          c.outputs.last = Math.max(0, Math.min(max, v));
          if (c.outputs.first > c.outputs.last) c.outputs.first = c.outputs.last;
        });
      };
    }
    const reqRate = $id('asio-req-rate');
    if (reqRate) {
      reqRate.onchange = () => {
        const val = $id('asio-rate-val');
        commitCfg((c) => {
          c.requestRate.enabled = !!reqRate.checked;
          const n = Math.round(Number(val?.value));
          if (Number.isFinite(n) && n >= RATE_MIN && n <= RATE_MAX) c.requestRate.value = n;
        });
      };
    }
    const rateVal = $id('asio-rate-val');
    if (rateVal) {
      rateVal.onchange = () => {
        const n = Math.round(Number(rateVal.value));
        if (!Number.isFinite(n) || n < RATE_MIN || n > RATE_MAX) {
          toast?.(`Taxa de amostragem inválida: use um valor entre ${RATE_MIN} e ${RATE_MAX} Hz.`, 'err');
          render();
          return;
        }
        commitCfg((c) => {
          c.requestRate.value = n;
        });
      };
    }
    const reqBuf = $id('asio-req-buf');
    if (reqBuf) {
      reqBuf.onchange = () => {
        const val = $id('asio-buf-val');
        commitCfg((c) => {
          c.requestBuffer.enabled = !!reqBuf.checked;
          const n = Math.round(Number(val?.value));
          if (Number.isFinite(n) && n >= BLOCK_MIN && n <= BLOCK_MAX) c.requestBuffer.value = n;
        });
      };
    }
    const bufVal = $id('asio-buf-val');
    if (bufVal) {
      bufVal.onchange = () => {
        const n = Math.round(Number(bufVal.value));
        if (!Number.isFinite(n) || n < BLOCK_MIN || n > BLOCK_MAX) {
          toast?.(`Tamanho de bloco inválido: use um valor entre ${BLOCK_MIN} e ${BLOCK_MAX} quadros.`, 'err');
          render();
          return;
        }
        commitCfg((c) => {
          c.requestBuffer.value = n;
        });
      };
    }
    const openPanelBtn = $id('asio-open-panel');
    if (openPanelBtn) openPanelBtn.onclick = () => openDriverControlPanel();

    const inPair = $id('asio-in-pair');
    if (inPair) inPair.onchange = () => { ui.inPair = inPair.value; };
    const outSource = $id('asio-out-source');
    if (outSource) outSource.onchange = () => { ui.outSource = outSource.value; };
    const outPair = $id('asio-out-pair');
    if (outPair) outPair.onchange = () => { ui.outPair = outPair.value; };

    const inAdd = $id('asio-in-add');
    if (inAdd) {
      inAdd.onclick = async () => {
        if (inAdd.disabled) return;
        const chs = (ui.inPair || inPair?.value || '').split(',').filter((x) => x !== '').map(Number);
        if (!ui.driverKey || !chs.length) return;
        inAdd.disabled = true;
        try {
          const s = await addInput({ driver: ui.driverKey, channels: chs });
          toast?.(`Entrada ASIO “${s.name}” adicionada ao mixer.`, 'ok');
        } catch (e) {
          toast?.('ASIO: ' + (e?.message || e), 'err');
        }
        render();
      };
    }
    const outAdd = $id('asio-out-add');
    if (outAdd) {
      outAdd.onclick = async () => {
        if (outAdd.disabled) return;
        const chs = (ui.outPair || outPair?.value || '').split(',').filter((x) => x !== '').map(Number);
        if (!ui.driverKey || !chs.length) return;
        outAdd.disabled = true;
        try {
          const s = await addOutput({ driver: ui.driverKey, source: ui.outSource, channels: chs });
          toast?.(`Saída ASIO criada: ${s.label}.`, 'ok');
        } catch (e) {
          toast?.('ASIO: ' + (e?.message || e), 'err');
        }
        render();
      };
    }
    for (const b of el.querySelectorAll('[data-asio-remove-in]')) {
      b.onclick = () => removeInputById(b.dataset.asioRemoveIn);
    }
    for (const b of el.querySelectorAll('[data-asio-remove-out]')) {
      b.onclick = () => removeOutput(b.dataset.asioRemoveOut);
    }
    for (const b of el.querySelectorAll('[data-asio-tone]')) {
      b.onclick = async () => {
        const s = outputs.get(b.dataset.asioTone);
        if (!s) return;
        const old = b.textContent;
        b.disabled = true;
        b.textContent = 'Enviando…';
        try {
          await testToneFor({ driver: s.driver, channels: s.channels, seconds: 2.5, hz: 440 });
          toast?.(`Tom de 440 Hz enviado por 2,5 s em ${chRangeLabel(s.channels)} (${driverShort(infos.get(normKey(s.driver))?.data)}).`, 'ok');
        } catch (e) {
          toast?.('Tom ASIO: ' + (e?.message || e), 'err');
        }
        b.disabled = false;
        b.textContent = old || 'Tom 440 Hz';
      };
    }
  }

  /** Atualiza apenas os indicadores vivos (pills, subtítulos) sem redesenhar o painel inteiro. */
  function paintLive() {
    const el = panelEl();
    if (!el) return;
    const noteEl = el.querySelector('#asio-note');
    if (noteEl) {
      noteEl.hidden = !ui.note;
      if (ui.note) noteEl.textContent = ui.note;
    }
    const paintRow = (s, kind) => {
      const row = el.querySelector(`[${kind === 'in' ? 'data-asio-in' : 'data-asio-out'}="${s.id}"]`);
      if (!row) return false;
      const pill = statePill(s.status, kind);
      const p = row.querySelector('[data-asio-state]');
      if (p) {
        p.className = 'pill ' + pill.cls;
        p.textContent = pill.label;
      }
      const sub = row.querySelector('[data-asio-sub]');
      if (sub) sub.textContent = sessionSubtitle(s, kind);
      let errEl = row.querySelector('[data-asio-err]');
      const errText = s.error || (s.status === 'reconnecting' ? s.note : '') || '';
      if (errText) {
        if (!errEl) {
          const meta = row.querySelector('.meta');
          if (meta) {
            errEl = document.createElement('span');
            errEl.className = 'asio-row-err';
            errEl.setAttribute('data-asio-err', '');
            meta.appendChild(errEl);
          }
        }
        if (errEl) errEl.textContent = errText;
      } else if (errEl) {
        errEl.remove();
      }
      return true;
    };
    let missing = false;
    for (const s of inputs.values()) if (!paintRow(s, 'in')) missing = true;
    for (const s of outputs.values()) if (!paintRow(s, 'out')) missing = true;
    const dKeyNow = normKey(ui.driverKey);
    const eng = (ui.status?.engines || []).find((e) => normKey(e.clsid) === dKeyNow) || ui.status?.engines?.[0];
    const engLine = el.querySelector('#asio-engine-line');
    if (engLine) {
      const text = eng?.info
        ? `Motor ASIO: ${eng.info.driverName || ''} · ${eng.info.inputChannels?.length || 0} in / ${eng.info.outputChannels?.length || 0} out · buffer ${fmtInt(eng.info.bufferSize)} · ${fmtInt(eng.info.deviceRate)} Hz${eng.info.resampled ? ' (reamostrado p/ 48 kHz)' : ''}${eng.stats?.callbacks ? ` · ${fmtInt(eng.stats.callbacks)} callbacks` : ''}${eng.stats?.playbackUnderrunFrames ? ` · ${fmtInt(eng.stats.playbackUnderrunFrames)} quadros de silêncio na saída` : ''}`
        : 'Motor ASIO parado — ele inicia sozinho ao adicionar uma entrada ou saída, e para alguns segundos após a última ser removida.';
      if (engLine.textContent !== text) engLine.textContent = text;
    }
    if (missing) render();
  }

  function tick() {
    if (!isPanelActive()) return;
    refreshStatus();
  }

  // ---------------------------------------------------------------------
  // Ciclo de vida
  // ---------------------------------------------------------------------
  async function init() {
    if (initialized) return;
    initialized = true;
    try {
      if (mixer?.ctx?.audioWorklet) await ensureWorklets();
    } catch (e) {
      console.warn('[asio] worklets indisponíveis:', e?.message || e);
    }
    // Sonda o driver padrão (último escolhido ou primeiro utilizável) para os seletores de
    // dispositivo do Mixer/Intercom já oferecerem as opções ASIO.
    try {
      await refreshDrivers();
      if (ui.driverKey) await probeSelected();
    } catch (e) {
      console.warn('[asio] drivers:', e?.message || e);
    }
    try {
      await restore();
    } catch (e) {
      console.warn('[asio] restore:', e?.message || e);
    }
    syncMonitorHardware();
    notifyOptionsChanged();
  }

  function openAudioPanel() {
    try {
      onOpenAudioPanel?.();
    } catch {}
  }

  // ---------------------------------------------------------------------
  // "＋ Fontes → Fonte ASIO": escolhe driver + par de canais e adiciona ao mixer
  // ---------------------------------------------------------------------
  async function openSourceDialog() {
    if (typeof modal !== 'function') return;
    let list;
    try {
      list = await api('/asio/drivers');
      ui.drivers = list;
      ui.driversAt = Date.now();
      for (const [k, v] of Object.entries(list.configs || {})) configs.set(normKey(k), v);
    } catch (e) {
      toast?.('ASIO: ' + (e?.message || e), 'err');
      return;
    }
    if (!list?.available) {
      toast?.('ASIO indisponível: ' + (list?.error || 'recurso exclusivo do Windows.'), 'warn');
      return;
    }
    const drivers = list.drivers || [];
    if (!drivers.length) {
      toast?.('Nenhum driver ASIO x64 instalado neste Windows.', 'warn');
      return;
    }
    const startKey = pickDefaultDriver() || normKey(drivers[0].clsid);
    ui.driverKey = ui.driverKey || startKey;
    const driverOpts = drivers
      .map((d) => `<option value="${esc(normKey(d.clsid))}" ${normKey(d.clsid) === startKey ? 'selected' : ''}>${esc(d.keyName || d.description || d.clsid)}${d.loadable ? '' : ' — indisponível'}</option>`)
      .join('');
    let adding = false;
    const result = await modal(
      `<h3>Fonte ASIO</h3>
       <p class="sub">Escolha um driver ASIO instalado e os canais de entrada que entram no mixer como fonte.</p>
       <label class="field"><span>Driver ASIO</span><select class="input" id="as-driver">${driverOpts}</select></label>
       <div class="asio-card" id="as-status"><p class="hint"><span class="spinner"></span> Sondando o driver…</p></div>
       <label class="field"><span>Canais de entrada</span><select class="input" id="as-pair" disabled><option value="">—</option></select></label>
       <p class="hint err" id="as-err" hidden></p>
       <p class="hint">A fonte entra no mixer com fader, mute, solo, PGM e envios para os buses. Para mudar a faixa de canais, taxa ou abrir o painel do driver, use Painel → Áudio → ASIO.</p>
       <div class="modal-actions">
         <button type="button" class="btn ghost" id="as-open-settings">Abrir configurações ASIO</button>
         <span class="grow"></span>
         <button type="button" class="btn" data-close>Cancelar</button>
         <button type="button" class="btn primary" id="as-add" disabled>Adicionar fonte</button>
       </div>`,
      {
        onMount(m, close) {
          const $m = (sel) => m.querySelector(sel);
          const selDrv = $m('#as-driver');
          const selPair = $m('#as-pair');
          const statusEl = $m('#as-status');
          const errEl = $m('#as-err');
          const addBtn = $m('#as-add');
          const showErr = (msg) => {
            errEl.hidden = !msg;
            errEl.textContent = msg || '';
          };
          let curKey = startKey;
          const loadDriver = async (key) => {
            curKey = key;
            showErr('');
            addBtn.disabled = true;
            selPair.disabled = true;
            selPair.innerHTML = '<option value="">Carregando…</option>';
            statusEl.className = 'asio-card';
            statusEl.innerHTML = '<p class="hint"><span class="spinner"></span> Sondando o driver…</p>';
            const info = await fetchDriverInfo(key);
            if (curKey !== key) return;
            const cfg = effectiveConfig(info, key);
            const title = info?.driverName || info?.keyName || 'Driver ASIO';
            if (!info?.ok) {
              statusEl.className = 'asio-card err';
              statusEl.innerHTML = `<div class="asio-card-head"><b>${esc(info?.keyName || title)}</b><span class="pill err">Indisponível</span></div><p class="asio-card-err">${esc(info?.error || 'O driver não respondeu.')}</p>`;
              selPair.innerHTML = '<option value="">Driver indisponível</option>';
              return;
            }
            const inN = Number(info.channels?.inputs) || 0;
            const outN = Number(info.channels?.outputs) || 0;
            const rate = Number(info.sampleRate) || 0;
            statusEl.className = 'asio-card ok';
            statusEl.innerHTML = `<div class="asio-card-head"><b>${esc(title)}</b><span class="pill ok">Pronto</span></div><p class="asio-card-line">${fmtInt(inN)} entradas · ${fmtInt(outN)} saídas${rate ? ` · ${fmtInt(rate)} Hz` : ''}</p>`;
            if (!cfg.inputs.enabled) {
              selPair.innerHTML = '<option value="">Entradas desabilitadas</option>';
              showErr('As entradas deste driver estão desabilitadas em Painel → Áudio → ASIO (Habilitar entradas).');
              return;
            }
            const opts = pairOptions(info, 'in', cfg);
            if (!opts.length) {
              selPair.innerHTML = '<option value="">Sem entradas na faixa habilitada</option>';
              showErr('Nenhum canal de entrada dentro da faixa habilitada. Ajuste em Painel → Áudio → ASIO.');
              return;
            }
            selPair.innerHTML = opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
            selPair.disabled = false;
            addBtn.disabled = false;
          };
          selDrv.onchange = () => {
            const k = normKey(selDrv.value);
            ui.driverKey = k;
            try {
              localStorage.setItem('castdeck.asio.driver', k);
            } catch {}
            loadDriver(k);
          };
          selPair.onchange = () => showErr('');
          addBtn.onclick = async () => {
            if (adding || addBtn.disabled) return;
            const chs = (selPair.value || '')
              .split(',')
              .filter((x) => x !== '')
              .map(Number);
            if (!curKey || !chs.length) return;
            adding = true;
            addBtn.disabled = true;
            const old = addBtn.textContent;
            addBtn.textContent = 'Adicionando…';
            showErr('');
            try {
              const s = await addInput({ driver: curKey, channels: chs });
              close({ added: true, name: s.name });
            } catch (e) {
              showErr(e?.message || String(e));
              adding = false;
              addBtn.disabled = false;
              addBtn.textContent = old;
            }
          };
          $m('#as-open-settings').onclick = () => close({ settings: true });
          loadDriver(startKey);
        },
      },
    );
    if (!result) return;
    if (result.settings) {
      try {
        openAsioPanel?.();
      } catch {}
      return;
    }
    if (result.added) {
      toast?.(`Fonte ASIO “${result.name}” adicionada ao mixer.`, 'ok');
      if (isPanelActive()) render();
    }
  }

  return {
    init,
    render,
    tick,
    openSourceDialog,
    addInput,
    addInputFromValue,
    removeInput: removeInputById,
    releaseInput,
    addOutput,
    removeOutput,
    setOutputFor,
    outputValueFor,
    outputOptions,
    inputOptions,
    asioOptionValue,
    parseAsioOptionValue,
    syncMonitorHardware,
    testToneFor,
    refreshDrivers,
    refreshStatus,
    ensureWorklets,
    get inputs() {
      return inputs;
    },
    get outputs() {
      return outputs;
    },
    get state() {
      return ui;
    },
    openAudioPanel,
  };
}

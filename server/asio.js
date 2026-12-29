// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// ASIO nativo (qualquer driver ASIO x64 instalado no Windows). O bridge Rust
// `castdeck-asio` mantém UMA sessão ASIO full-duplex por driver (muitos drivers,
// como o Dante Virtual Soundcard, só aceitam um host por vez);
// este módulo conversa com ele por frames binários e expõe:
//   - WebSocket /asio/capture  : PCM f32le 48 kHz dos canais de entrada escolhidos
//   - WebSocket /asio/playback : recebe PCM f32le 48 kHz e entrega aos canais de saída
//   - tom de teste, status, lista/sonda de drivers ASIO registrados no Windows
// A taxa do relógio do driver pode ser 44,1/48/96 kHz: o bridge reamostra para 48 kHz.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { trackChild } from './child-procs.js';

export const ASIO_PROTOCOL = 1;
export const ASIO_RATE = 48000;
export const ASIO_FRAME_JSON = 1;
export const ASIO_FRAME_PCM = 2;
const MAX_CHANNELS = 64;
const RATE_MIN = 8000;
const RATE_MAX = 384000;
const BLOCK_MIN = 16;
const BLOCK_MAX = 16384;
const PLAYBACK_BACKLOG_MAX_FRAMES = 48000; // 1 s de folga; acima disso descarta o mais antigo
const WS_CAPTURE_MAX_BUFFERED = 1024 * 1024; // 1 MB: acima disso a captura do cliente é descartada
const IDLE_STOP_MS = 15000;
const INFO_TTL_MS = 30000;
const INFO_FAIL_TTL_MS = 5000;
const LIST_TTL_MS = 20000;

function targetKey() {
  const osName = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'macos' : 'linux';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `${osName}-${arch}`;
}

export function bridgeBinName(platform = process.platform) {
  return platform === 'win32' ? 'castdeck-asio.exe' : 'castdeck-asio';
}

/** Localiza o bridge ASIO (env, ao lado do executável, target do Cargo, vendor, bin). */
export function findAsioBridge(root, env = process.env, runtimeDir = '') {
  if (process.platform !== 'win32') return '';
  const binName = bridgeBinName();
  const target = targetKey();
  const candidates = [
    env.ASIO_BRIDGE_PATH,
    path.join(path.dirname(process.execPath), binName),
    path.join(root, 'native', 'asio-bridge', 'target', 'release', binName),
    path.join(root, 'native', 'asio-bridge', 'target', 'debug', binName),
    path.join(root, 'build', 'vendor', target, binName),
    path.join(root, 'vendor', target, binName),
    path.join(root, 'bin', binName),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (!fs.statSync(p).isFile()) continue;
      // pkg não executa binário de dentro do snapshot: copia para uma pasta real.
      if (runtimeDir && (/[\\/]snapshot[\\/]/i.test(p) || /app\.asar/i.test(p))) {
        fs.mkdirSync(runtimeDir, { recursive: true });
        const dest = path.join(runtimeDir, binName);
        if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(p).size) fs.copyFileSync(p, dest);
        return dest;
      }
      return p;
    } catch {}
  }
  return '';
}

/** Lista de canais (array ou "0,1") validada contra 0..max-1. */
export function normalizeChannelList(value, max = MAX_CHANNELS) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(',');
  const out = [];
  for (const item of raw) {
    const s = String(item ?? '').trim();
    if (s === '') continue;
    if (!/^\d+$/.test(s)) return { channels: [], error: `Canal inválido: ${s}` };
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < 0 || n >= max) return { channels: [], error: `Canal fora do intervalo 0–${max - 1}: ${s}` };
    if (!out.includes(n)) out.push(n);
  }
  if (!out.length) return { channels: [], error: 'Nenhum canal informado.' };
  return { channels: out, error: '' };
}

export function normalizeClsid(value) {
  const s = String(value || '').trim();
  if (!/^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i.test(s)) return '';
  const core = s.replace(/[{}]/g, '').toUpperCase();
  return `{${core}}`;
}

/** Traduz erros crus do driver ASIO em orientação útil (mensagens de "em uso" etc.). */
export function describeAsioError(message) {
  const raw = String(message || '').trim();
  const low = raw.toLowerCase();
  if (/in use|busy|already|exclusive|being used/i.test(low)) {
    return `O driver ASIO já está sendo usado por outro programa (muitos drivers aceitam um único aplicativo por vez). Feche o outro app de áudio e tente novamente. Detalhe do driver: ${raw}`;
  }
  return raw || 'Falha desconhecida no ASIO.';
}

// ---------------------------------------------------------------------------
// Configuração do dispositivo ASIO (tela estilo REAPER): faixa de entradas,
// faixa de saídas, "Request sample rate" e "Request block size". Fica por CLSID.
// ---------------------------------------------------------------------------

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

/** Normaliza uma config ASIO bruta para os totais de canais do driver (não lança erro). */
export function normalizeDeviceConfig(raw = {}, totals = {}) {
  const maxIn = Math.max(1, Math.min(MAX_CHANNELS, Number(totals.inputs) || MAX_CHANNELS));
  const maxOut = Math.max(1, Math.min(MAX_CHANNELS, Number(totals.outputs) || MAX_CHANNELS));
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

/** Valida (sem arredondar nem silenciar erros) um patch sobre a config atual. */
export function coerceDeviceConfig(raw, base = null) {
  const b = base || normalizeDeviceConfig({}, { inputs: MAX_CHANNELS, outputs: MAX_CHANNELS });
  const p = raw && typeof raw === 'object' ? raw : {};
  const pi = p.inputs && typeof p.inputs === 'object' ? p.inputs : {};
  const po = p.outputs && typeof p.outputs === 'object' ? p.outputs : {};
  const pr = p.requestRate && typeof p.requestRate === 'object' ? p.requestRate : {};
  const pb = p.requestBuffer && typeof p.requestBuffer === 'object' ? p.requestBuffer : {};
  const intField = (v, fallback, name, min, max) => {
    if (v === undefined || v === null || v === '') return fallback;
    const n = Number(v);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
      throw new Error(`${name}: use um número inteiro entre ${min} e ${max}.`);
    }
    return n;
  };
  const boolField = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
  const inputs = {
    enabled: boolField(pi.enabled, b.inputs.enabled),
    first: intField(pi.first, b.inputs.first, 'Primeiro canal de entrada', 0, MAX_CHANNELS - 1),
    last: intField(pi.last, b.inputs.last, 'Último canal de entrada', 0, MAX_CHANNELS - 1),
  };
  if (inputs.last < inputs.first) throw new Error('O último canal de entrada deve ser maior ou igual ao primeiro.');
  const outputs = {
    first: intField(po.first, b.outputs.first, 'Primeiro canal de saída', 0, MAX_CHANNELS - 1),
    last: intField(po.last, b.outputs.last, 'Último canal de saída', 0, MAX_CHANNELS - 1),
  };
  if (outputs.last < outputs.first) throw new Error('O último canal de saída deve ser maior ou igual ao primeiro.');
  const requestRate = {
    enabled: boolField(pr.enabled, b.requestRate.enabled),
    value: intField(pr.value, b.requestRate.value, 'Taxa de amostragem', RATE_MIN, RATE_MAX),
  };
  const requestBuffer = {
    enabled: boolField(pb.enabled, b.requestBuffer.enabled),
    value: intField(pb.value, b.requestBuffer.value, 'Tamanho de bloco', BLOCK_MIN, BLOCK_MAX),
  };
  return { inputs, outputs, requestRate, requestBuffer };
}

/** Converte uma faixa { first, last, enabled? } no argumento do bridge ("0-3" ou "none"). */
export function rangeToEngineArg(range) {
  if (!range || range.enabled === false) return 'none';
  const first = clampInt(range.first, 0, MAX_CHANNELS - 1, 0);
  const last = Math.max(first, clampInt(range.last, 0, MAX_CHANNELS - 1, first));
  return `${first}-${last}`;
}

export function encodeAsioFrame(kind, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const frame = Buffer.allocUnsafe(5 + body.length);
  frame[0] = kind;
  frame.writeUInt32LE(body.length, 1);
  body.copy(frame, 5);
  return frame;
}

/** Decodifica frames [u8 tipo][u32le tamanho][payload] que chegam do bridge. */
export class AsioFrameParser {
  constructor(onFrame) {
    this.onFrame = onFrame;
    this.buf = Buffer.alloc(0);
  }
  push(chunk) {
    if (!chunk || !chunk.length) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    while (this.buf.length >= 5) {
      const kind = this.buf[0];
      const len = this.buf.readUInt32LE(1);
      if (len > 64 * 1024 * 1024) {
        this.buf = Buffer.alloc(0);
        return;
      }
      if (this.buf.length < 5 + len) break;
      const payload = this.buf.subarray(5, 5 + len);
      this.buf = this.buf.subarray(5 + len);
      this.onFrame(kind, payload);
    }
  }
}

/** Copia bytes f32le para um Float32Array alinhado. */
export function pcmFromPayload(payload) {
  const len = payload.length - (payload.length % 4);
  const ab = new ArrayBuffer(len);
  new Uint8Array(ab).set(payload.subarray(0, len));
  return new Float32Array(ab);
}

function emptyStats() {
  return {
    uptimeMs: 0,
    callbacks: 0,
    overloads: 0,
    resyncs: 0,
    captureDropped: 0,
    playbackUnderrunFrames: 0,
    ringFrames: 0,
    ringTarget: 0,
    callbackAvgUs: 0,
    callbackMaxUs: 0,
    deviceRate: 0,
  };
}

/** Um processo `castdeck-asio engine`: sessão ASIO full-duplex. */
export class AsioEngine extends EventEmitter {
  constructor({ clsid, bridgePath, bufferSize = 0, rate = ASIO_RATE, config = null, logger = console }) {
    super();
    this.clsid = normalizeClsid(clsid) || String(clsid || '').toUpperCase();
    this.bridgePath = bridgePath;
    this.bufferSize = Number(bufferSize) || 0;
    this.rate = Number(rate) || ASIO_RATE;
    // Configuração estilo REAPER (faixas de canais, taxa/bloco solicitados). Se ausente,
    // mantém o comportamento antigo: todos os canais, sem pedir taxa/bloco ao driver.
    this.config = config;
    this.reconfiguring = false;
    this.logger = logger;
    this.proc = null;
    this.state = 'stopped';
    this.info = null;
    this.error = '';
    this.errorCode = '';
    this.stats = emptyStats();
    this.stopping = false;
    this.startCount = 0;
    this.startedAt = 0;
    this.outputWanted = false;
    this.outRoutes = [];
    this.routeSessions = [];
    this.tone = null;
    this.toneTimer = null;
    this._startPromise = null;
    this._resolveStart = null;
    this._rejectStart = null;
    this._stopPromise = null;
    this._stopResolve = null;
    this._parser = new AsioFrameParser((kind, payload) => this._onFrame(kind, payload));
  }

  start() {
    if (this.state === 'ready' && this.info) return Promise.resolve(this.info);
    if (this._startPromise) return this._startPromise;
    this._startPromise = new Promise((resolve, reject) => {
      this._resolveStart = resolve;
      this._rejectStart = reject;
      this._spawn();
    });
    return this._startPromise;
  }

  /** Argumentos do bridge conforme a configuração do dispositivo (estilo REAPER). */
  _args() {
    const args = ['engine', '--clsid', this.clsid];
    const c = this.config;
    if (c) {
      // "Request sample rate": marcado → pede a taxa ao driver; desmarcado → usa o relógio atual (0).
      const rate = c.requestRate?.enabled ? Number(c.requestRate.value) || 0 : 0;
      args.push('--rate', String(rate));
      // "Request block size": marcado → pede o bloco; desmarcado → preferido do driver.
      if (c.requestBuffer?.enabled) args.push('--buffer', String(clampInt(c.requestBuffer.value, BLOCK_MIN, BLOCK_MAX, 256)));
      args.push('--inputs', rangeToEngineArg(c.inputs));
      args.push('--outputs', rangeToEngineArg(c.outputs));
      return args;
    }
    args.push('--rate', String(this.rate));
    if (this.bufferSize > 0) args.push('--buffer', String(this.bufferSize));
    return args;
  }

  _spawn() {
    const args = this._args();
    let proc;
    try {
      proc = spawn(this.bridgePath, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      this._failStart('spawn-failed', `Não foi possível iniciar o bridge ASIO: ${e.message}`);
      return;
    }
    trackChild(proc);
    this.proc = proc;
    this.state = 'starting';
    this.stopping = false;
    this.error = '';
    this.errorCode = '';
    this.stats = emptyStats();
    this.startCount += 1;
    this._stopPromise = null;
    this._parser = new AsioFrameParser((kind, payload) => {
      if (this.proc === proc) this._onFrame(kind, payload);
    });
    proc.stdin.on('error', () => {});
    proc.stdout.on('data', (d) => {
      if (this.proc === proc) this._parser.push(d);
    });
    proc.stderr.on('data', (d) => {
      const s = String(d).trim();
      if (s) this.logger.warn?.('[asio] ' + s.slice(-400));
    });
    proc.on('error', (e) => {
      if (this.proc !== proc) return;
      if (!this.error) {
        this.error = e.message;
        this.errorCode = 'spawn-failed';
      }
    });
    proc.on('close', (code, signal) => {
      if (this.proc !== proc) return;
      this.proc = null;
      this._onClose(proc, code, signal);
    });
  }

  _failStart(code, message) {
    if (!this.error) {
      this.error = message;
      this.errorCode = code;
    }
    const reject = this._rejectStart;
    this._resolveStart = null;
    this._rejectStart = null;
    this._startPromise = null;
    if (reject) {
      const err = Object.assign(new Error(message), { code });
      reject(err);
    }
  }

  _onFrame(kind, payload) {
    if (kind === ASIO_FRAME_JSON) {
      let msg;
      try {
        msg = JSON.parse(payload.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ready') {
        this.info = msg;
        this.state = 'ready';
        this.startedAt = Date.now();
        this.stats = emptyStats();
        this.stats.deviceRate = msg.deviceRate;
        const resolve = this._resolveStart;
        this._resolveStart = null;
        this._rejectStart = null;
        this._startPromise = null;
        this.emit('ready', msg);
        resolve?.(msg);
      } else if (msg.type === 'stats') {
        this.stats = { ...this.stats, ...msg };
        this.emit('stats', msg);
      } else if (msg.type === 'pull') {
        const frames = Number(msg.frames) || 0;
        if (frames > 0 && frames <= 48000 * 4) this.emit('pull', frames);
      } else if (msg.type === 'notice') {
        this.emit('notice', msg);
      } else if (msg.type === 'error') {
        this.error = String(msg.message || 'Erro no ASIO');
        this.errorCode = String(msg.code || 'engine-error');
        this.emit('engine-error', msg);
        if (this.state !== 'ready') {
          this._failStart(this.errorCode, this.error);
        }
      } else if (msg.type === 'stopped') {
        this.emit('stopped', msg);
      } else if (msg.type === 'pong') {
        this.emit('pong');
      }
      return;
    }
    if (kind === ASIO_FRAME_PCM && this.state === 'ready' && this.info) {
      const nIn = this.info.inputChannels?.length || 0;
      if (!nIn) return;
      const total = Math.floor(payload.length / 4);
      const frames = Math.floor(total / nIn);
      if (frames <= 0) return;
      const data = pcmFromPayload(payload.subarray(0, frames * nIn * 4));
      this.emit('capture', { data, frames });
    }
  }

  sendJson(obj) {
    if (!this.proc?.stdin?.writable) return false;
    try {
      this.proc.stdin.write(encodeAsioFrame(ASIO_FRAME_JSON, Buffer.from(JSON.stringify(obj))));
      return true;
    } catch {
      return false;
    }
  }

  /** Envia PCM f32le entrelaçado (todos os canais de saída abertos, 48 kHz). */
  writePcm(f32) {
    if (!this.proc?.stdin?.writable || !f32?.length) return false;
    try {
      const payload = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
      const hdr = Buffer.allocUnsafe(5);
      hdr[0] = ASIO_FRAME_PCM;
      hdr.writeUInt32LE(payload.length, 1);
      this.proc.stdin.write(hdr);
      this.proc.stdin.write(payload);
      return true;
    } catch {
      return false;
    }
  }

  _onClose(_proc, code, signal) {
    const wasReady = this.state === 'ready';
    this.state = 'stopped';
    this.outputWanted = false;
    if (this.toneTimer) {
      clearTimeout(this.toneTimer);
      this.toneTimer = null;
    }
    this.tone = null;
    const errMsg = this.error || `O bridge ASIO encerrou (código ${code ?? '?'}).`;
    if (this._rejectStart) {
      const reject = this._rejectStart;
      this._resolveStart = null;
      this._rejectStart = null;
      this._startPromise = null;
      reject(Object.assign(new Error(errMsg), { code: this.errorCode || 'engine-closed' }));
    }
    if (this._stopResolve) {
      const r = this._stopResolve;
      this._stopResolve = null;
      this._stopPromise = null;
      r({ code, signal });
    }
    this.emit('close', {
      code,
      signal,
      expected: this.stopping,
      wasReady,
      info: this.info,
      error: this.error,
      errorCode: this.errorCode,
    });
    this.info = null;
  }

  stop(timeoutMs = 1500) {
    if (!this.proc) return Promise.resolve({ code: 0, signal: null });
    if (this._stopPromise) return this._stopPromise;
    this.stopping = true;
    this.state = 'stopping';
    this._stopPromise = new Promise((resolve) => {
      this._stopResolve = resolve;
      const proc = this.proc;
      this.sendJson({ cmd: 'stop' });
      const t = setTimeout(() => {
        try {
          if (this.proc === proc) proc.kill('SIGKILL');
        } catch {}
      }, timeoutMs);
      t.unref?.();
    });
    return this._stopPromise;
  }

  kill() {
    this.stopping = true;
    try {
      this.proc?.kill('SIGKILL');
    } catch {}
  }

  status() {
    const info = this.info;
    return {
      clsid: this.clsid,
      state: this.state,
      error: this.error || '',
      errorCode: this.errorCode || '',
      bufferSize: this.bufferSize,
      startedAt: this.startedAt,
      outputWanted: !!this.outputWanted,
      stats: this.stats,
      info: info
        ? {
            keyName: info.keyName,
            driverName: info.driverName,
            driverVersion: info.driverVersion,
            totalChannels: info.totalChannels,
            openedInputs: info.openedInputs,
            openedOutputs: info.openedOutputs,
            inputChannels: info.inputChannels,
            outputChannels: info.outputChannels,
            bufferSize: info.bufferSize,
            deviceRate: info.deviceRate,
            resampled: !!info.resampled,
            latencyMs: info.latencyMs,
            outputReady: !!info.outputReady,
          }
        : null,
    };
  }
}

function peekSessionSample(session, chIdx) {
  const head = session.queue[0];
  if (!head) return 0;
  const v = head.data[head.offset * session.channels.length + chIdx];
  return Number.isFinite(v) ? v : 0;
}

function consumeSessionFrame(session) {
  const head = session.queue[0];
  if (!head) return;
  head.offset += 1;
  session.queuedFrames = Math.max(0, session.queuedFrames - 1);
  if (head.offset >= head.frames) session.queue.shift();
}

function dropOldestPlayback(session, framesToDrop) {
  let left = framesToDrop;
  while (left > 0 && session.queue.length) {
    const head = session.queue[0];
    const avail = head.frames - head.offset;
    const take = Math.min(avail, left);
    head.offset += take;
    session.queuedFrames = Math.max(0, session.queuedFrames - take);
    session.droppedFrames += take;
    left -= take;
    if (head.offset >= head.frames) session.queue.shift();
  }
}

function appendPlayback(session, f32, frames) {
  const nCh = session.channels.length;
  if (!frames || nCh <= 0) return;
  session.queue.push({ data: f32, frames, offset: 0 });
  session.queuedFrames += frames;
  session.receivedFrames += frames;
  if (session.queuedFrames > PLAYBACK_BACKLOG_MAX_FRAMES) {
    dropOldestPlayback(session, session.queuedFrames - PLAYBACK_BACKLOG_MAX_FRAMES);
  }
}

/** Serviço ASIO do servidor: drivers, motores, sessões de captura/reprodução e tom de teste. */
export class AsioService extends EventEmitter {
  constructor({ root, binDir = '', logger = console, hostName = os.hostname(), bufferSize = 0, store = null } = {}) {
    super();
    this.root = root || process.cwd();
    this.logger = logger;
    this.hostName = String(hostName || 'PC');
    this.bufferSize = Number(bufferSize) || 0;
    this.store = store || null; // Store do app: persiste a config do dispositivo em settings.asio.devices
    this.memoryConfigs = {}; // fallback sem store (testes/CLI)
    this.bridgePath = findAsioBridge(this.root, process.env, binDir);
    this.engines = new Map(); // CLSID -> AsioEngine (motor atual)
    this.captureSessions = new Map(); // id -> sessão
    this.playbackSessions = new Map();
    this.seq = 0;
    this.idleTimers = new Map();
    this.idleMs = IDLE_STOP_MS;
    this.listCache = { at: 0, data: null, error: '' };
    this.infoCache = new Map(); // CLSID -> { at, data }
    this.restartTimers = new Map();
    this.closed = false;
  }

  available() {
    return process.platform === 'win32' && !!this.bridgePath;
  }

  // ---------- configuração do dispositivo (estilo REAPER) ----------

  _savedConfigs() {
    const raw = this.store?.getSettings?.().asio?.devices;
    if (raw && typeof raw === 'object') return raw;
    return this.memoryConfigs || {};
  }

  _saveConfigs(devices) {
    if (this.store?.updateSettings) {
      const s = this.store.getSettings();
      this.store.updateSettings({ asio: { ...(s.asio && typeof s.asio === 'object' ? s.asio : {}), devices } });
    } else {
      this.memoryConfigs = devices;
    }
  }

  _totalsFor(key) {
    const engine = this.engines.get(key);
    if (engine?.info?.totalChannels) return engine.info.totalChannels;
    const cached = this.infoCache.get(key)?.data;
    if (cached?.ok && cached.channels) return cached.channels;
    return { inputs: MAX_CHANNELS, outputs: MAX_CHANNELS };
  }

  /** Config normalizada do dispositivo (CLSID) com os totais de canais conhecidos do driver. */
  getDeviceConfig(driver, totals = null) {
    const key = normalizeClsid(driver) || String(driver || '').toUpperCase();
    const saved = this._savedConfigs()[key] || {};
    return normalizeDeviceConfig(saved, totals || this._totalsFor(key));
  }

  allDeviceConfigs() {
    const out = {};
    for (const [k, v] of Object.entries(this._savedConfigs())) {
      const key = normalizeClsid(k);
      if (key) out[key] = normalizeDeviceConfig(v, this._totalsFor(key));
    }
    return out;
  }

  /** Valida e persiste a config do dispositivo; NÃO reinicia o motor (use reconfigure depois). */
  setDeviceConfig(driver, patch) {
    const key = normalizeClsid(driver);
    if (!key) throw new Error('Driver ASIO inválido (use o CLSID do driver).');
    const cur = this.getDeviceConfig(key);
    const next = coerceDeviceConfig(patch, cur);
    const devices = { ...this._savedConfigs(), [key]: next };
    this._saveConfigs(devices);
    return this.getDeviceConfig(key);
  }

  /** Reinicia o motor em uso para aplicar a configuração nova, mantendo as sessões (revalidadas). */
  async reconfigure(driver) {
    const k = normalizeClsid(driver) || (await this.resolveKey(driver));
    if (!k) return { restarted: false };
    let engine = this.engines.get(k);
    if (!engine) return { restarted: false };
    if (engine.state === 'starting') {
      try {
        await engine.start();
      } catch {
        return { restarted: false };
      }
      engine = this.engines.get(k);
      if (!engine) return { restarted: false };
    }
    if (engine.state !== 'ready') return { restarted: false };
    engine.reconfiguring = true;
    for (const s of this._sessionsOf(k)) {
      this._sendSessionJson(s, { type: 'reconnecting', message: 'Aplicando as configurações do dispositivo ASIO…' });
    }
    await engine.stop(1500);
    return { restarted: true };
  }

  /** Abre o painel de configuração do próprio driver ("ASIO Configuration…"). */
  async openControlPanel(driver) {
    if (!this.available()) throw new Error('ASIO disponível apenas no Windows com o bridge castdeck-asio.exe.');
    const key = await this.resolveKey(driver || this.defaultDriverKey());
    if (!key) throw new Error('Driver ASIO não encontrado.');
    let engine = this.engines.get(key);
    if (engine && engine.state === 'starting') {
      try {
        await engine.start();
      } catch {}
      engine = this.engines.get(key);
    }
    if (engine && engine.state === 'ready') {
      // Com o motor rodando, o painel abre no próprio processo que segura o driver (drivers com host exclusivo).
      engine.sendJson({ cmd: 'open-panel' });
      return { ok: true, via: 'engine', driver: key };
    }
    // Sem motor: processo dedicado que inicializa o driver, abre o painel e bombeia mensagens.
    let proc;
    try {
      proc = spawn(this.bridgePath, ['panel', '--clsid', key], { stdio: 'ignore', windowsHide: true });
    } catch (e) {
      throw new Error('Não foi possível abrir o painel do driver ASIO: ' + e.message);
    }
    trackChild(proc);
    proc.on('error', () => {});
    proc.unref?.();
    return { ok: true, via: 'bridge', driver: key };
  }

  _bridgeVersion() {
    if (this._ver && Date.now() - this._ver.at < 60000) return this._ver.data;
    try {
      const r = spawnSync(this.bridgePath, ['version'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
      const data = JSON.parse(String(r.stdout || '').trim().split(/\r?\n/).pop() || '{}');
      this._ver = { at: Date.now(), data };
      return data;
    } catch {
      return null;
    }
  }

  _sessionsOf(key) {
    return [...this.captureSessions.values(), ...this.playbackSessions.values()].filter((s) => s.key === key);
  }

  _captureOf(key) {
    return [...this.captureSessions.values()].filter((s) => s.key === key);
  }

  _playbackOf(key) {
    return [...this.playbackSessions.values()].filter((s) => s.key === key);
  }

  // ---------- descoberta / sonda ----------

  listDrivers({ refresh = false } = {}) {
    if (!this.available()) {
      return {
        platform: process.platform,
        available: false,
        bridge: this.bridgePath ? path.basename(this.bridgePath) : '',
        drivers: [],
        hostName: this.hostName,
        error: process.platform !== 'win32' ? 'ASIO disponível apenas no Windows.' : 'Bridge ASIO (castdeck-asio.exe) não encontrado. Compile native/asio-bridge.',
      };
    }
    const now = Date.now();
    if (!refresh && this.listCache.data && now - this.listCache.at < LIST_TTL_MS) return this.listCache.data;
    let data;
    try {
      const r = spawnSync(this.bridgePath, ['list', '--json'], { encoding: 'utf8', timeout: 6000, windowsHide: true });
      if (r.error?.code === 'ETIMEDOUT') throw new Error('O bridge ASIO não respondeu à listagem (tempo esgotado).');
      const out = String(r.stdout || '').trim().split(/\r?\n/).pop() || '';
      const parsed = JSON.parse(out);
      const drivers = Array.isArray(parsed.drivers) ? parsed.drivers : [];
      data = {
        platform: parsed.platform || process.platform,
        available: true,
        bridge: path.basename(this.bridgePath),
        version: this._bridgeVersion(),
        drivers,
        hostName: this.hostName,
        error: '',
      };
    } catch (e) {
      data = {
        platform: process.platform,
        available: true,
        bridge: path.basename(this.bridgePath),
        drivers: [],
        hostName: this.hostName,
        error: `Falha ao listar drivers ASIO: ${e.message}`,
      };
    }
    this.listCache = { at: now, data, error: data.error };
    return data;
  }

  _infoFromEngine(engine) {
    const info = engine.info;
    return {
      ok: true,
      running: true,
      clsid: engine.clsid,
      keyName: info.keyName,
      description: info.keyName,
      driverName: info.driverName,
      version: info.driverVersion,
      channels: info.totalChannels,
      sampleRate: info.deviceRate,
      canSampleRates: {},
      bufferSize: { min: info.bufferSize, max: info.bufferSize, preferred: info.bufferSize, granularity: 0 },
      latency: info.latency || null,
      latencyMs: info.latencyMs || null,
      clockSources: info.clockSources || [],
      channelsInfo: { inputs: info.inputChannels || [], outputs: info.outputChannels || [] },
      outputReady: !!info.outputReady,
      error: '',
    };
  }

  async probeDriver(driver, { refresh = false, timeoutMs = 8000 } = {}) {
    let key = normalizeClsid(driver);
    if (!key) key = await this.resolveKey(driver);
    if (!key) return { ok: false, clsid: String(driver || ''), error: `Driver ASIO não encontrado: ${String(driver || '').trim() || '(vazio)'}` };
    const engine = this.engines.get(key);
    if (engine) {
      try {
        await engine.start();
        if (engine.info) return this._infoFromEngine(engine);
      } catch (e) {
        // cai para a sonda direta abaixo (o motor será removido ao fechar)
        if (engine.proc) {
          return { ok: false, clsid: key, error: describeAsioError(e.message) };
        }
      }
    }
    const cached = this.infoCache.get(key);
    const now = Date.now();
    if (!refresh && cached && now - cached.at < (cached.data?.ok ? INFO_TTL_MS : INFO_FAIL_TTL_MS)) return cached.data;
    if (!this.available()) {
      return { ok: false, clsid: key, error: 'ASIO disponível apenas no Windows com o bridge castdeck-asio.exe.' };
    }
    let data;
    try {
      const r = spawnSync(this.bridgePath, ['info', key, '--json'], { encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
      if (r.error?.code === 'ETIMEDOUT') throw new Error('O driver ASIO não respondeu (tempo esgotado). Pode estar travado ou aguardando outro programa.');
      const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
      if (!line) throw new Error(String(r.stderr || '').trim() || 'O bridge ASIO não retornou informações do driver.');
      data = JSON.parse(line);
      if (data && typeof data === 'object') {
        if (data.dll && data.arch && data.arch !== 'x64' && data.arch !== 'missing') {
          data.error = `${data.error || 'Driver não é x64.'} (DLL ${data.arch})`;
          data.ok = false;
        }
        if (!data.ok) data.error = describeAsioError(data.error);
      }
    } catch (e) {
      data = { ok: false, clsid: key, error: `Falha ao sondar o driver ASIO: ${e.message}` };
    }
    this.infoCache.set(key, { at: now, data });
    return data;
  }

  async resolveKey(driver) {
    const key = normalizeClsid(driver);
    const list = this.listDrivers();
    const drivers = list.drivers || [];
    if (key) {
      // CLSID precisa estar registrado em HKLM\SOFTWARE\ASIO (evita erro críptico de COM).
      if (!drivers.length || drivers.some((d) => normalizeClsid(d.clsid) === key)) return key;
      return '';
    }
    const q = String(driver || '').trim().toLowerCase();
    if (!q) return '';
    const candidates = drivers.filter((d) => String(d.keyName || '').toLowerCase().includes(q) || String(d.description || '').toLowerCase().includes(q));
    if (!candidates.length) return '';
    candidates.sort((a, b) => Number(!!b.loadable) - Number(!!a.loadable));
    return normalizeClsid(candidates[0].clsid) || '';
  }

  status() {
    const engines = [...this.engines.values()].map((e) => e.status());
    const sessions = {
      capture: [...this.captureSessions.values()].map((s) => ({
        id: s.id,
        driver: s.key,
        channels: s.channels,
        label: s.label,
        sentFrames: s.sentFrames,
        droppedFrames: s.droppedFrames,
      })),
      playback: [...this.playbackSessions.values()].map((s) => ({
        id: s.id,
        driver: s.key,
        channels: s.channels,
        label: s.label,
        queuedFrames: s.queuedFrames,
        receivedFrames: s.receivedFrames,
        droppedFrames: s.droppedFrames,
      })),
    };
    if (!this.listCache.data) {
      try {
        this.listDrivers();
      } catch {}
    }
    return {
      platform: process.platform,
      available: this.available(),
      bridge: this.bridgePath ? path.basename(this.bridgePath) : '',
      bridgePath: this.bridgePath || '',
      hostName: this.hostName,
      bufferSize: this.bufferSize,
      engines,
      sessions,
      captureSessions: sessions.capture.length,
      playbackSessions: sessions.playback.length,
    };
  }

  /** Primeiro driver ASIO utilizável da lista (ordem alfabética), para quando nenhum foi escolhido. */
  defaultDriverKey() {
    const drivers = this.listDrivers().drivers || [];
    const d = drivers.find((x) => x.loadable) || drivers[0];
    return d ? normalizeClsid(d.clsid) : '';
  }

  // ---------- motores ----------

  _clearIdle(key) {
    const t = this.idleTimers.get(key);
    if (t) {
      clearTimeout(t);
      this.idleTimers.delete(key);
    }
  }

  _scheduleIdle(key) {
    if (this.closed) return;
    this._clearIdle(key);
    if (this._sessionsOf(key).length > 0) return;
    const t = setTimeout(() => {
      this.idleTimers.delete(key);
      if (this._sessionsOf(key).length === 0 && this.engines.get(key)) {
        this.stopEngine(key).catch(() => {});
      }
    }, this.idleMs);
    t.unref?.();
    this.idleTimers.set(key, t);
  }

  _createEngine(key) {
    const engine = new AsioEngine({ clsid: key, bridgePath: this.bridgePath, config: this.getDeviceConfig(key), logger: this.logger });
    engine.on('pull', (frames) => {
      try {
        this._composeOutput(engine, frames);
      } catch (e) {
        this.logger.warn?.('[asio] falha ao compor saída: ' + e.message);
      }
    });
    engine.on('capture', (ev) => {
      try {
        this._dispatchCapture(engine, ev);
      } catch (e) {
        this.logger.warn?.('[asio] falha ao distribuir captura: ' + e.message);
      }
    });
    engine.on('notice', (n) => {
      if (n?.kind === 'reset-request' || n?.kind === 'sample-rate-changed') {
        this.logger.warn?.(`[asio] ${n.kind}: ${n.message || ''}`);
      }
    });
    engine.on('close', (ev) => this._onEngineClose(engine, ev));
    return engine;
  }

  async ensureEngine(key) {
    if (this.closed) throw new Error('Serviço ASIO encerrado.');
    if (process.platform !== 'win32') throw new Error('ASIO disponível apenas no Windows.');
    if (!this.bridgePath) throw new Error('Bridge ASIO (castdeck-asio.exe) não encontrado. Compile native/asio-bridge ou reinstale o app.');
    const k = normalizeClsid(key) || String(key || '').toUpperCase();
    this._clearIdle(k);
    let engine = this.engines.get(k);
    if (engine && engine.state === 'stopping') {
      // Motor em desligamento (ociosidade): esquece e sobe um novo para a sessão que chegou.
      this.engines.delete(k);
      engine = null;
    }
    if (engine) return engine.start();
    engine = this._createEngine(k);
    this.engines.set(k, engine);
    try {
      const info = await engine.start();
      this.logger.log?.(`[asio] motor pronto: ${info.driverName} · ${info.inputChannels.length} in / ${info.outputChannels.length} out · ${info.bufferSize} quadros @ ${info.deviceRate} Hz${info.resampled ? ' (reamostrando p/ 48 kHz)' : ''}`);
      return info;
    } catch (e) {
      // Se este motor ainda é o atual e não subiu, esquece ele (o close handler também limpa).
      if (this.engines.get(k) === engine && !engine.proc) this.engines.delete(k);
      throw e;
    }
  }

  async stopEngine(key) {
    const k = normalizeClsid(key) || String(key || '').toUpperCase();
    this._clearIdle(k);
    const engine = this.engines.get(k);
    if (!engine) return false;
    await engine.stop(1500);
    return true;
  }

  _onEngineClose(engine, ev) {
    const key = engine.clsid;
    if (this.engines.get(key) === engine) this.engines.delete(key);
    const sessions = this._sessionsOf(key);
    if (this.closed || sessions.length === 0) return;
    // Reinício automático: reconfiguração pedida pelo usuário, reset do driver (código 3)
    // ou queda depois de pronto. Em todos os casos as sessões são revalidadas ao voltar.
    const reconfig = !!engine.reconfiguring;
    const shouldRestart = reconfig || (!ev.expected && ev.wasReady && ev.code !== 0);
    if (!shouldRestart) {
      if (ev.wasReady || ev.error) this._failSessions(key, ev.error || 'O motor ASIO encerrou inesperadamente.');
      return;
    }
    const hasPlayback = this._playbackOf(key).length > 0;
    if (!reconfig) {
      for (const s of sessions) this._sendSessionJson(s, { type: 'reconnecting', message: ev.code === 3 ? 'Reiniciando o motor ASIO para aplicar a nova configuração do driver…' : 'Reconectando ao motor ASIO…' });
    }
    const delay = reconfig ? 120 : ev.code === 3 ? 350 : Math.max(600, hasPlayback ? 600 : 800);
    this.logger.log?.(`[asio] motor encerrado (${reconfig ? 'reconfiguração' : 'código ' + ev.code}); reiniciando em ${delay} ms para ${sessions.length} sessão(ões)`);
    this._scheduleRestart(key, 1, delay);
  }

  _scheduleRestart(key, attempt, delay) {
    if (this.closed) return;
    const old = this.restartTimers.get(key);
    if (old) clearTimeout(old);
    const t = setTimeout(async () => {
      this.restartTimers.delete(key);
      if (this.closed || this._sessionsOf(key).length === 0) return;
      if (this.engines.get(key)) return;
      const engine = this._createEngine(key);
      this.engines.set(key, engine);
      try {
        await engine.start();
        this._onEngineResumed(key, engine);
      } catch (e) {
        if (this.engines.get(key) === engine) this.engines.delete(key);
        if (this._sessionsOf(key).length === 0) return;
        if (attempt < 3) {
          this._scheduleRestart(key, attempt + 1, 700 * attempt);
        } else {
          this._failSessions(key, e.message || 'Não foi possível reiniciar o motor ASIO.');
        }
      }
    }, delay);
    t.unref?.();
    this.restartTimers.set(key, t);
  }

  _onEngineResumed(key, engine) {
    const info = engine.info;
    if (!info) return;
    // Sessões de captura: os canais pedidos ainda existem?
    for (const s of this._captureOf(key)) {
      const map = this._inPosMap(info);
      if (s.channels.some((c) => !map.has(c))) {
        this._sendSessionJson(s, { type: 'error', message: 'O driver ASIO foi reconfigurado e não tem mais os canais desta entrada (confira a faixa habilitada em Configurações do dispositivo).' });
        try {
          s.ws.close(1011, 'asio-channels-changed');
        } catch {}
        continue;
      }
      this._sendSessionJson(s, {
        type: 'resumed',
        sampleRate: ASIO_RATE,
        deviceRate: info.deviceRate,
        bufferSize: info.bufferSize,
        blockFrames48k: info.blockFrames48k,
      });
    }
    for (const s of this._playbackOf(key)) {
      const map = this._outPosMap(info);
      if (s.channels.some((c) => !map.has(c))) {
        this._sendSessionJson(s, { type: 'error', message: 'O driver ASIO foi reconfigurado e não tem mais os canais desta saída (confira a faixa de saída em Configurações do dispositivo).' });
        try {
          s.ws.close(1011, 'asio-channels-changed');
        } catch {}
        continue;
      }
      s.queue = [];
      s.queuedFrames = 0;
      this._sendSessionJson(s, {
        type: 'resumed',
        sampleRate: ASIO_RATE,
        deviceRate: info.deviceRate,
        bufferSize: info.bufferSize,
        blockFrames48k: info.blockFrames48k,
      });
    }
    this._rebuildRoutes(engine);
    engine.outputWanted = false;
    this._syncOutputDemand(engine);
  }

  _failSessions(key, message) {
    const text = describeAsioError(message);
    for (const s of this._sessionsOf(key)) {
      this._sendSessionJson(s, { type: 'error', message: text });
      const ws = s.ws;
      setTimeout(() => {
        try {
          if (ws.readyState === 1) ws.close(1011, 'asio-error');
        } catch {}
      }, 150).unref?.();
    }
  }

  _sendSessionJson(session, obj) {
    try {
      if (session.ws?.readyState === 1) session.ws.send(JSON.stringify(obj));
    } catch {}
  }

  _inPosMap(info) {
    const map = new Map();
    (info.openedInputs || []).forEach((ch, pos) => map.set(Number(ch), pos));
    return map;
  }

  _outPosMap(info) {
    const map = new Map();
    (info.openedOutputs || []).forEach((ch, pos) => map.set(Number(ch), pos));
    return map;
  }

  // ---------- captura (ASIO -> navegador) ----------

  _dispatchCapture(engine, { data, frames }) {
    const sessions = this._captureOf(engine.clsid);
    if (!sessions.length) return;
    const info = engine.info;
    const nInOpened = info?.inputChannels?.length || 0;
    if (!nInOpened) return;
    const inPos = this._inPosMap(info);
    for (const s of sessions) {
      const ws = s.ws;
      if (ws.readyState !== 1 || ws.bufferedAmount > WS_CAPTURE_MAX_BUFFERED) {
        s.droppedFrames += frames;
        continue;
      }
      const nCh = s.channels.length;
      const pos = s.channels.map((c) => inPos.get(c));
      const out = new Float32Array(frames * nCh);
      if (nCh === 2) {
        const [p0, p1] = pos;
        for (let f = 0, base = 0; f < frames; f++, base += nInOpened) {
          out[f * 2] = data[base + p0];
          out[f * 2 + 1] = data[base + p1];
        }
      } else {
        for (let f = 0; f < frames; f++) {
          const base = f * nInOpened;
          const o = f * nCh;
          for (let k = 0; k < nCh; k++) out[o + k] = data[base + pos[k]];
        }
      }
      try {
        ws.send(Buffer.from(out.buffer));
        s.sentFrames += frames;
      } catch {
        s.droppedFrames += frames;
      }
    }
  }

  async attachCapture(ws, query = {}) {
    const send = (o) => {
      try {
        if (ws.readyState === 1) ws.send(JSON.stringify(o));
      } catch {}
    };
    const fail = (message, code = 1008) => {
      send({ type: 'error', message });
      try {
        ws.close(code, 'asio-error');
      } catch {}
    };
    ws.on('error', () => {});
    if (!this.available()) {
      return fail(process.platform !== 'win32' ? 'ASIO disponível apenas no Windows.' : 'Bridge ASIO (castdeck-asio.exe) não encontrado. Compile native/asio-bridge ou reinstale o app.');
    }
    const key = await this.resolveKey(query.driver);
    if (!key) return fail('Driver ASIO não encontrado. Atualize a lista de drivers no painel ASIO.');
    const parsed = normalizeChannelList(query.channels, MAX_CHANNELS);
    if (parsed.error) return fail(parsed.error);
    if (parsed.channels.length > 8) return fail('Uma entrada ASIO pode ter no máximo 8 canais.');
    let info;
    try {
      info = await this.ensureEngine(key);
    } catch (e) {
      return fail(describeAsioError(e.message));
    }
    if (ws.readyState !== 1) {
      this._scheduleIdle(key);
      return;
    }
    const inPos = this._inPosMap(info);
    const bad = parsed.channels.filter((c) => !inPos.has(c));
    if (bad.length) return fail(`Canal de entrada ${bad.join(', ')} não existe no driver (disponíveis: 0–${(info.totalChannels?.inputs || 1) - 1}).`);
    const id = `cap-${++this.seq}`;
    const session = {
      id,
      key,
      ws,
      channels: parsed.channels,
      label: String(query.label || '').slice(0, 80),
      sentFrames: 0,
      droppedFrames: 0,
      startedAt: Date.now(),
    };
    this.captureSessions.set(id, session);
    this._clearIdle(key);
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      try {
        const m = JSON.parse(String(data));
        if (m?.type === 'ping') send({ type: 'pong' });
      } catch {}
    });
    ws.on('close', () => {
      this.captureSessions.delete(id);
      this._scheduleIdle(key);
    });
    const chInfo = (info.inputChannels || []).filter((c) => parsed.channels.includes(Number(c.index)));
    send({
      type: 'hello',
      session: id,
      driver: { clsid: key, keyName: info.keyName, driverName: info.driverName },
      channels: parsed.channels,
      channelsInfo: chInfo,
      sampleRate: ASIO_RATE,
      deviceRate: info.deviceRate,
      resampled: !!info.resampled,
      bufferSize: info.bufferSize,
      blockFrames48k: info.blockFrames48k,
      latencyMs: info.latencyMs || null,
    });
  }

  // ---------- reprodução (navegador -> ASIO) ----------

  _syncOutputDemand(engine) {
    if (!engine || engine.state !== 'ready') return;
    const playback = this._playbackOf(engine.clsid).length > 0;
    const now = Date.now();
    const toneOn = !!engine.tone && now < engine.tone.until;
    const want = playback || toneOn;
    if (want !== !!engine.outputWanted) {
      engine.outputWanted = want;
      engine.sendJson({ cmd: want ? 'out-start' : 'out-stop' });
    }
  }

  _rebuildRoutes(engine) {
    const info = engine.info;
    const openedOut = info?.openedOutputs || [];
    const routes = openedOut.map(() => null);
    for (const s of this._playbackOf(engine.clsid)) {
      s.channels.forEach((ch, chIdx) => {
        const pos = openedOut.indexOf(ch);
        if (pos >= 0) routes[pos] = { session: s, chIdx };
      });
    }
    engine.outRoutes = routes;
    engine.routeSessions = [...new Set(routes.filter(Boolean).map((r) => r.session))];
  }

  _composeOutput(engine, frames) {
    const info = engine.info;
    if (!info) return;
    const nOut = info.outputChannels?.length || 0;
    if (!nOut || frames <= 0) return;
    const out = new Float32Array(frames * nOut);
    const routes = engine.outRoutes || [];
    const routeSessions = engine.routeSessions || [];
    const now = Date.now();
    let tone = engine.tone;
    if (tone && now >= tone.until) {
      engine.tone = null;
      tone = null;
      this._syncOutputDemand(engine);
      if (this._sessionsOf(engine.clsid).length === 0) this._scheduleIdle(engine.clsid);
    }
    const toneStep = tone ? (2 * Math.PI * tone.hz) / ASIO_RATE : 0;
    const toneCh = tone?.channels;
    const toneLevel = tone?.level || 0;
    let phase = tone?.phase || 0;
    for (let f = 0; f < frames; f++) {
      const base = f * nOut;
      let tv = 0;
      if (tone) {
        tv = Math.sin(phase) * toneLevel;
        phase += toneStep;
        if (phase > Math.PI * 2) phase -= Math.PI * 2;
      }
      for (let pos = 0; pos < nOut; pos++) {
        const r = routes[pos];
        let v = r ? peekSessionSample(r.session, r.chIdx) : 0;
        if (toneCh && toneCh.has(pos)) v += tv;
        out[base + pos] = v;
      }
      for (const s of routeSessions) consumeSessionFrame(s);
    }
    if (tone) tone.phase = phase;
    engine.writePcm(out);
  }

  async attachPlayback(ws, query = {}) {
    const send = (o) => {
      try {
        if (ws.readyState === 1) ws.send(JSON.stringify(o));
      } catch {}
    };
    const fail = (message, code = 1008) => {
      send({ type: 'error', message });
      try {
        ws.close(code, 'asio-error');
      } catch {}
    };
    ws.on('error', () => {});
    if (!this.available()) {
      return fail(process.platform !== 'win32' ? 'ASIO disponível apenas no Windows.' : 'Bridge ASIO (castdeck-asio.exe) não encontrado. Compile native/asio-bridge ou reinstale o app.');
    }
    const key = await this.resolveKey(query.driver);
    if (!key) return fail('Driver ASIO não encontrado. Atualize a lista de drivers no painel ASIO.');
    const parsed = normalizeChannelList(query.channels, MAX_CHANNELS);
    if (parsed.error) return fail(parsed.error);
    if (parsed.channels.length > 8) return fail('Uma saída ASIO pode ter no máximo 8 canais.');
    let info;
    try {
      info = await this.ensureEngine(key);
    } catch (e) {
      return fail(describeAsioError(e.message));
    }
    if (ws.readyState !== 1) {
      this._scheduleIdle(key);
      return;
    }
    const outPos = this._outPosMap(info);
    const bad = parsed.channels.filter((c) => !outPos.has(c));
    if (bad.length) return fail(`Canal de saída ${bad.join(', ')} não existe no driver (disponíveis: 0–${(info.totalChannels?.outputs || 1) - 1}).`);
    // Dois destinos no mesmo canal físico se atropelam: recusa com mensagem clara.
    for (const other of this._playbackOf(key)) {
      const overlap = parsed.channels.filter((c) => other.channels.includes(c));
      if (overlap.length) return fail(`Os canais ${overlap.join(', ')} já estão em uso por outra saída ASIO (${other.label || other.id}).`);
    }
    const id = `out-${++this.seq}`;
    const session = {
      id,
      key,
      ws,
      channels: parsed.channels,
      label: String(query.label || '').slice(0, 80),
      queue: [],
      queuedFrames: 0,
      receivedFrames: 0,
      droppedFrames: 0,
      startedAt: Date.now(),
    };
    const engine = this.engines.get(key);
    if (!engine || engine.state !== 'ready') return fail('Motor ASIO indisponível no momento. Tente novamente.');
    this.playbackSessions.set(id, session);
    this._clearIdle(key);
    this._rebuildRoutes(engine);
    this._syncOutputDemand(engine);
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        const nCh = session.channels.length;
        const len = buf.length - (buf.length % (4 * nCh));
        if (len <= 0) return;
        const frames = len / (4 * nCh);
        const ab = new ArrayBuffer(len);
        new Uint8Array(ab).set(buf.subarray(0, len));
        appendPlayback(session, new Float32Array(ab), frames);
        return;
      }
      try {
        const m = JSON.parse(String(data));
        if (m?.type === 'ping') send({ type: 'pong', queuedFrames: session.queuedFrames, receivedFrames: session.receivedFrames });
      } catch {}
    });
    ws.on('close', () => {
      this.playbackSessions.delete(id);
      const e = this.engines.get(key);
      if (e) {
        this._rebuildRoutes(e);
        this._syncOutputDemand(e);
      }
      this._scheduleIdle(key);
    });
    const chInfo = (info.outputChannels || []).filter((c) => parsed.channels.includes(Number(c.index)));
    send({
      type: 'hello',
      session: id,
      driver: { clsid: key, keyName: info.keyName, driverName: info.driverName },
      channels: parsed.channels,
      channelsInfo: chInfo,
      sampleRate: ASIO_RATE,
      deviceRate: info.deviceRate,
      resampled: !!info.resampled,
      bufferSize: info.bufferSize,
      blockFrames48k: info.blockFrames48k,
      latencyMs: info.latencyMs || null,
      ringTargetFrames: info.ringTargetFrames || 0,
    });
  }

  // ---------- tom de teste ----------

  async testTone({ driver = '', channels, hz = 440, seconds = 3, level = 0.2 } = {}) {
    if (!this.available()) throw new Error('ASIO disponível apenas no Windows com o bridge castdeck-asio.exe.');
    const key = await this.resolveKey(driver || this.defaultDriverKey());
    if (!key) throw new Error('Driver ASIO não encontrado.');
    const parsed = normalizeChannelList(channels, MAX_CHANNELS);
    if (parsed.error) throw new Error(parsed.error);
    let info;
    try {
      info = await this.ensureEngine(key);
    } catch (e) {
      throw new Error(describeAsioError(e.message));
    }
    const outPos = this._outPosMap(info);
    const bad = parsed.channels.filter((c) => !outPos.has(c));
    if (bad.length) throw new Error(`Canal de saída ${bad.join(', ')} não existe no driver (disponíveis: 0–${(info.totalChannels?.outputs || 1) - 1}).`);
    const engine = this.engines.get(key);
    if (!engine) throw new Error('Motor ASIO indisponível.');
    const secs = Math.max(0.2, Math.min(30, Number(seconds) || 3));
    const freq = Math.max(20, Math.min(20000, Number(hz) || 440));
    const lvl = Math.max(0.01, Math.min(0.95, Number(level) || 0.2));
    if (engine.toneTimer) clearTimeout(engine.toneTimer);
    const tone = { channels: new Set(parsed.channels.map((c) => outPos.get(c))), hz: freq, level: lvl, until: Date.now() + secs * 1000, phase: 0 };
    engine.tone = tone;
    engine.toneTimer = setTimeout(() => {
      if (engine.tone === tone) engine.tone = null;
      engine.toneTimer = null;
      this._syncOutputDemand(engine);
      if (this._sessionsOf(key).length === 0) this._scheduleIdle(key);
    }, secs * 1000 + 30);
    engine.toneTimer.unref?.();
    this._syncOutputDemand(engine);
    return { ok: true, driver: key, keyName: info.keyName, channels: parsed.channels, hz: freq, level: lvl, seconds: secs, until: tone.until };
  }

  // ---------- encerramento ----------

  async stopAll() {
    this.closed = true;
    for (const t of this.idleTimers.values()) clearTimeout(t);
    this.idleTimers.clear();
    for (const t of this.restartTimers.values()) clearTimeout(t);
    this.restartTimers.clear();
    for (const s of [...this.captureSessions.values(), ...this.playbackSessions.values()]) {
      try {
        if (s.ws?.readyState === 1) s.ws.close(1001, 'server-shutdown');
      } catch {}
    }
    this.captureSessions.clear();
    this.playbackSessions.clear();
    const engines = [...this.engines.values()];
    this.engines.clear();
    await Promise.allSettled(engines.map((e) => e.stop(1000)));
    for (const e of engines) {
      if (e.proc) e.kill();
    }
  }
}

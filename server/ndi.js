// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// NDI Output: WebM do estúdio -> FFmpeg (UYVY + f32le) -> bridge Rust -> NDI.
//
// O navegador envia o programStream por um WebSocket local. O FFmpeg deste
// processo decodifica uma vez e entrega dois fluxos crus; o bridge NDI não
// recodifica nada, só envia os quadros ao SDK.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { videoEncoderArgs } from './ffmpeg.js';

// Grandiose: NDI SDK in-process para a entrada. Se não carregar (addon ausente no
// executável empacotado ou plataforma sem build), a entrada cai para o bridge Rust.
let grandioseModule = null;
let grandioseFailed = false;
let grandioseNode = null;

function findGrandioseNode(root, binDir = '') {
  const target = targetKey();
  const candidates = [
    path.join(binDir, 'grandiose.node'),
    path.join(root, 'build', 'vendor', target, 'grandiose.node'),
    path.join(root, 'vendor', target, 'grandiose.node'),
    path.join(path.dirname(process.execPath), 'grandiose.node'),
    path.join(root, 'node_modules', 'grandiose', 'build', 'Release', 'grandiose.node'),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (!fs.statSync(p).isFile()) continue;
      // pkg não carrega .node de dentro do snapshot: extrai o addon e o DLL para uma pasta real.
      if (/[\\/]snapshot[\\/]/i.test(p) && binDir) {
        fs.mkdirSync(binDir, { recursive: true });
        const dest = path.join(binDir, 'grandiose.node');
        if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(p).size) fs.copyFileSync(p, dest);
        const dll = path.join(path.dirname(p), 'Processing.NDI.Lib.x64.dll');
        const dllDest = path.join(binDir, 'Processing.NDI.Lib.x64.dll');
        try {
          if (fs.existsSync(dll) && (!fs.existsSync(dllDest) || fs.statSync(dllDest).size !== fs.statSync(dll).size)) fs.copyFileSync(dll, dllDest);
        } catch {}
        return dest;
      }
      return p;
    } catch {}
  }
  return '';
}

function loadGrandioseFromVendor(root, binDir = '') {
  const nodePath = findGrandioseNode(root, binDir);
  if (!nodePath) return null;
  try {
    // O NDI DLL fica ao lado do .node; o Windows carrega a partir do diretório do addon.
    if (process.platform === 'win32') {
      process.env.PATH = path.dirname(nodePath) + ';' + process.env.PATH;
    }
    const m = { exports: {} };
    process.dlopen(m, nodePath);
    const addon = m.exports;
    if (!addon?.receive) return null;
    return {
      version: addon.version,
      receive: addon.receive,
      GrandioseFinder: addon.GrandioseFinder,
      isSupportedCPU: addon.isSupportedCPU,
      COLOR_FORMAT_BGRX_BGRA: 0,
      COLOR_FORMAT_UYVY_BGRA: 1,
      COLOR_FORMAT_RGBX_RGBA: 2,
      COLOR_FORMAT_UYVY_RGBA: 3,
      BANDWIDTH_HIGHEST: 100,
      AUDIO_FORMAT_FLOAT_32_SEPARATE: 0,
      AUDIO_FORMAT_FLOAT_32_INTERLEAVED: 1,
      AUDIO_FORMAT_INT_16_INTERLEAVED: 2,
    };
  } catch (e) {
    console.warn('[ndi] falha ao carregar grandiose vendado:', e?.message || e);
    return null;
  }
}

async function loadGrandiose(root = '', binDir = '') {
  if (grandioseModule) return grandioseModule;
  if (grandioseFailed) return null;
  // Prioriza o addon vendado para garantir que o diretório com Processing.NDI.Lib.x64.dll 6.3+
  // entre no PATH antes de o Node carregar qualquer módulo nativo.
  grandioseModule = loadGrandioseFromVendor(root, binDir);
  if (grandioseModule) return grandioseModule;
  try {
    const mod = await import('grandiose');
    grandioseModule = mod?.default || mod;
    return grandioseModule;
  } catch (e) {
    console.warn('[ndi] Grandiose npm indisponível:', e?.message || e);
  }
  if (!grandioseModule) {
    grandioseFailed = true;
    console.warn('[ndi] Grandiose indisponível, usando bridge.');
  }
  return grandioseModule;
}

// Mapeia o FourCC little-endian do quadro NDI para pix_fmt do FFmpeg e bytes por pixel.
export function ndiFourccInfo(fourcc) {
  switch (fourcc) {
    case 1095911234: // 'BGRA'
    case 1481787202: // 'BGRX'
      return { pixFmt: 'bgra', bpp: 4 };
    case 1094862674: // 'RGBA'
    case 1480738642: // 'RGBX'
      return { pixFmt: 'rgba', bpp: 4 };
    case 1498831189: // 'UYVY'
    case 1096178005: // 'UYVA' (UYVY seguido de plano alfa; os primeiros w*h*2 bytes são UYVY)
    default:
      return { pixFmt: 'uyvy422', bpp: 2 };
  }
}

// Converte áudio planar (FLOAT_32_SEPARATE) do Grandiose para f32le 48 kHz estéreo intercalado,
// evitando o over-read do addon em FLOAT_32_INTERLEAVED e normalizando canais/taxa para o FFmpeg.
export function normalizeGrandioseAudio(f) {
  const data = f?.data;
  const samples = Math.max(0, f?.samples | 0);
  const channels = Math.max(1, f?.channels | 0);
  const sr = Number(f?.sampleRate) || 48000;
  if (!data?.length || !samples) return null;
  const strideBytes = Math.max(samples * 4, f?.channelStrideInBytes | 0);
  const strideFloats = Math.floor(strideBytes / 4);
  const aligned = (data.byteOffset % 4) === 0;
  const f32 = aligned ? new Float32Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 4)) : null;
  const sampleAt = (ch, i) => {
    const chIdx = ch < channels ? ch : 0;
    const bytePos = chIdx * strideBytes + i * 4;
    if (bytePos + 4 > data.byteLength) return 0;
    return f32 ? f32[chIdx * strideFloats + i] : data.readFloatLE(bytePos);
  };
  if (sr === 48000) {
    const outF = new Float32Array(samples * 2);
    if (channels === 1) {
      for (let i = 0; i < samples; i++) {
        const v = sampleAt(0, i);
        outF[i * 2] = v;
        outF[i * 2 + 1] = v;
      }
    } else {
      for (let i = 0; i < samples; i++) {
        outF[i * 2] = sampleAt(0, i);
        outF[i * 2 + 1] = sampleAt(1, i);
      }
    }
    return Buffer.from(outF.buffer);
  }
  const outSamples = Math.max(1, Math.round((samples * 48000) / sr));
  const outF = new Float32Array(outSamples * 2);
  const ratio = samples / outSamples;
  const maxIn = samples - 1;
  for (let i = 0; i < outSamples; i++) {
    const pos = i * ratio;
    const i0 = Math.min(maxIn, Math.floor(pos));
    const i1 = Math.min(maxIn, i0 + 1);
    const frac = pos - i0;
    const l = sampleAt(0, i0) * (1 - frac) + sampleAt(0, i1) * frac;
    const r = channels === 1
      ? l
      : (sampleAt(1, i0) * (1 - frac) + sampleAt(1, i1) * frac);
    outF[i * 2] = l;
    outF[i * 2 + 1] = r;
  }
  return Buffer.from(outF.buffer);
}

const MAX_W = 3840;
const MAX_H = 2160;

// Perfis de entrada: trocam custo de CPU/largura de banda por qualidade.
// O perfil é aplicado no bridge (FPS máximo), no filtro do FFmpeg (resolução) e no encoder.
export const NDI_INPUT_PROFILES = {
  performance: { id: 'performance', label: 'Performance', fps: 30, kbps: 3000, maxW: 1280, maxH: 720 },
  balanced: { id: 'balanced', label: 'Equilibrado', fps: 30, kbps: 6000, maxW: 1920, maxH: 1080 },
  quality: { id: 'quality', label: 'Qualidade', fps: 60, kbps: 10000, maxW: 1920, maxH: 1080 },
};

export function normalizeNdiProfile(value) {
  const id = String(value || '').trim().toLowerCase();
  return NDI_INPUT_PROFILES[id] || NDI_INPUT_PROFILES.balanced;
}


function clamp(v, min, max, fallback) {
  const n = Math.round(+v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function targetKey() {
  const os = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'macos' : 'linux';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `${os}-${arch}`;
}

export function findNdiBridge(root, env = process.env, runtimeDir = '') {
  const binName = process.platform === 'win32' ? 'castdeck-ndi.exe' : 'castdeck-ndi';
  const target = targetKey();
  const candidates = [
    env.NDI_BRIDGE_PATH,
    // No app empacotado, o binário ao lado do executável ou dentro do snapshot do pkg.
    path.join(path.dirname(process.execPath), binName),
    path.join(root, 'native', 'ndi-bridge', 'target', 'release', binName),
    path.join(root, 'native', 'ndi-bridge', 'target', 'debug', binName),
    path.join(root, 'build', 'vendor', target, binName),
    path.join(root, 'build', 'vendor', 'ndi-bridge', target, binName),
    path.join(root, 'vendor', target, binName),
    path.join(root, 'bin', binName),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (!fs.statSync(p).isFile()) continue;
      // O pkg não executa binário de dentro do snapshot: extrai para uma pasta real e executa de lá.
      if (runtimeDir && (/[\\\/]snapshot[\\\/]/i.test(p) || /app\.asar/i.test(p))) {
        fs.mkdirSync(runtimeDir, { recursive: true });
        const dest = path.join(runtimeDir, binName);
        if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(p).size) fs.copyFileSync(p, dest);
        if (process.platform !== 'win32') try { fs.chmodSync(dest, 0o755); } catch {}
        return dest;
      }
      return p;
    } catch {}
  }
  return '';
}

export class NdiOutputServer {
  constructor({ root, ffmpegPath, logger = console, binDir = '' } = {}) {
    this.root = root;
    this.ffmpegPath = ffmpegPath || 'ffmpeg';
    this.bridgePath = findNdiBridge(root, process.env, binDir);
    this.logger = logger;
    this.sessions = new Set();
  }

  status() {
    return {
      available: !!this.bridgePath,
      bridge: this.bridgePath,
      outputs: this.sessions.size,
      sessions: [...this.sessions].map((s) => ({
        name: s.name,
        width: s.width,
        height: s.height,
        fps: s.fps,
        frames: s.frames || 0,
        startedAt: s.startedAt || 0,
        lastVideoAt: s.lastVideoAt || 0,
      })),
    };
  }

  stopAll() {
    for (const s of [...this.sessions]) {
      try { s.ws?.close(); } catch {}
      try { s.bridge?.stdin?.end(); } catch {}
      try { s.ff?.stdin?.end(); } catch {}
      try { s.bridge?.kill(); } catch {}
      try { s.ff?.kill('SIGKILL'); } catch {}
    }
    this.sessions.clear();
  }

  attach(ws) {
    let session = null;
    let stopping = false;

    const send = (obj) => {
      if (ws.readyState === 1) ws.send(JSON.stringify(obj));
    };
    const fail = (message) => {
      send({ type: 'error', message });
      try { ws.close(); } catch {}
    };

    const stop = (reason = '') => {
      if (stopping) return;
      stopping = true;
      if (session) {
        this.sessions.delete(session);
        if (session.watchdog) { clearInterval(session.watchdog); session.watchdog = null; }
        if (session.startTimer) { clearTimeout(session.startTimer); session.startTimer = null; }
        try { session.bridge?.stdin?.end(); } catch {}
        try { session.ff?.stdin?.end(); } catch {}
        setTimeout(() => {
          try { session.bridge?.kill(); } catch {}
          try { session.ff?.kill('SIGKILL'); } catch {}
        }, 500);
      }
      if (reason) this.logger.warn?.(`[ndi-output] ${reason}`);
    };

    const start = (msg) => {
      if (session) return fail('Saída NDI já iniciada');
      if (!this.bridgePath) return fail('Bridge NDI não encontrado. Compile native/ndi-bridge.');
      const width = clamp(msg.width, 64, MAX_W, 1280);
      const height = clamp(msg.height, 64, MAX_H, 720);
      const fps = clamp(msg.fps, 1, 120, 30);
      const name = String(msg.name || 'CastDeck Local').slice(0, 100);
      // FFmpeg decodifica o WebM (pipe:0) e entrega vídeo cru em stdout e áudio em fd 3.
      const ffArgs = [
        '-hide_banner', '-loglevel', 'error', '-nostats',
        '-i', 'pipe:0',
        '-map', '0:v:0', '-f', 'rawvideo', '-pix_fmt', 'uyvy422', '-s', `${width}x${height}`, 'pipe:1',
        '-map', '0:a:0', '-f', 'f32le', '-ar', '48000', '-ac', '2', 'pipe:3',
      ];
      const ff = spawn(this.ffmpegPath, ffArgs, { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
      const bridge = spawn(this.bridgePath, ['send-raw', name, String(width), String(height), String(fps)], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      for (const st of [ff.stdin, ff.stdout, ff.stdio[3], bridge.stdin, bridge.stdout, bridge.stderr]) st?.on('error', () => {});
      session = { ws, ff, bridge, width, height, fps, name, videoBuf: Buffer.alloc(0), frameBytes: width * height * 2, started: false, firstFrame: false, startedAt: 0 };
      this.sessions.add(session);

      ff.on('error', (e) => { send({ type: 'error', message: 'FFmpeg: ' + e.message }); stop(); });
      bridge.on('error', (e) => { send({ type: 'error', message: 'Bridge NDI: ' + e.message }); stop(); });
      ff.stderr.on('data', (d) => { const s = String(d).trim(); if (s) this.logger.warn?.('[ndi-ffmpeg] ' + s.slice(-300)); });
      bridge.stderr.on('data', (d) => {
        const s = String(d).trim();
        if (!s) return;
        session.bridgeErr = (session.bridgeErr + ' ' + s).slice(-500);
        this.logger.warn?.('[ndi-bridge] ' + s.slice(-300));
      });
      bridge.stdout.on('data', (d) => {
        const s = String(d);
        if (!session.started && s.includes('NDI_READY')) {
          session.started = true;
          session.startedAt = Date.now();
          session.lastVideoAt = Date.now();
          if (session.startTimer) { clearTimeout(session.startTimer); session.startTimer = null; }
          send({ type: 'started', name, width, height, fps });
          // O NDI pode ficar "vivo" no papel e parar de receber quadros. Sem watchdog a
          // saída congelava até o operador fechar/abrir. O primeiro quadro ganha uma janela
          // maior (o FFmpeg precisa analisar o WebM); depois, 4 s sem vídeo reinicia.
          session.watchdog = setInterval(() => {
            if (stopping || !session?.started) return;
            if (!session.firstFrame) {
              if (Date.now() - (session.startedAt || Date.now()) > 12000) {
                send({ type: 'error', message: 'NDI não entregou o primeiro quadro em 12 s. Reiniciando a saída.' });
                stop('start watchdog');
                try { ws.close(); } catch {}
              }
              return;
            }
            if (Date.now() - (session.lastVideoAt || 0) > 4000) {
              send({ type: 'error', message: 'NDI parou de receber quadros. Reiniciando a saída.' });
              stop('watchdog');
              try { ws.close(); } catch {}
            }
          }, 1500);
        }
      });
      session.startTimer = setTimeout(() => {
        if (!session?.started && !stopping) {
          send({ type: 'error', message: 'NDI não abriu o sender em 8 s. Verifique o NDI Runtime e o nome da fonte.' });
          stop('start timeout');
          try { ws.close(); } catch {}
        }
      }, 8000);
      ff.on('exit', (code) => {
        if (session && !stopping) send({ type: 'error', message: `FFmpeg encerrou (${code})` });
        stop('ffmpeg exit');
        try { ws.close(); } catch {}
      });
      bridge.on('exit', (code) => {
        if (session && !stopping) {
          const detail = session.bridgeErr ? ' — ' + session.bridgeErr.trim().slice(-240) : '';
          send({ type: 'error', message: `Bridge NDI encerrou (${code})${detail}` });
        }
        stop('bridge exit');
        try { ws.close(); } catch {}
      });

      // stdin do bridge: [V][len u32][UYVY] / [A][len u32][f32le]
      const frame = (type, data) => {
        if (stopping || !session || session.bp) return;
        const out = Buffer.allocUnsafe(5 + data.length);
        out[0] = type;
        out.writeUInt32LE(data.length, 1);
        data.copy(out, 5);
        try {
          if (!bridge.stdin.write(out)) {
            session.bp = true;
            bridge.stdin.once('drain', () => { if (!stopping && session) session.bp = false; });
          }
        } catch {}
      };

      ff.stdio[3].on('data', (d) => {
        if (!session || stopping) return;
        frame(0x41, d);
      });
      ff.stdout.on('data', (d) => {
        if (!session || stopping) return;
        session.firstFrame = true;
        session.lastVideoAt = Date.now();
        const { frameBytes } = session;
        session.videoBuf = session.videoBuf.length ? Buffer.concat([session.videoBuf, d]) : d;
        while (session.videoBuf.length >= frameBytes) {
          frame(0x56, session.videoBuf.subarray(0, frameBytes));
          session.frames = (session.frames || 0) + 1;
          session.videoBuf = session.videoBuf.subarray(frameBytes);
        }
        if (session.videoBuf.length > frameBytes * 4) session.videoBuf = Buffer.alloc(0);
      });
    };

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        if (!session || !session.ff.stdin.writable) return;
        try {
          if (!session.ff.stdin.write(data) && session.ff.stdin.writableLength > 24 * 1024 * 1024) {
            send({ type: 'error', message: 'NDI: decoder não acompanha o vídeo. Reiniciando.' });
            stop('ffmpeg backpressure');
            try { ws.close(); } catch {}
          }
        } catch {}
        return;
      }
      let msg;
      try { msg = JSON.parse(String(data)); } catch { return; }
      if (msg?.type === 'start') start(msg);
      else if (msg?.type === 'stop') stop('client stop');
    });
    ws.on('close', () => stop('ws close'));
    ws.on('error', () => stop('ws error'));
  }
}

// Fonte NDI de teste: vídeo animado + tom de áudio gerados pelo próprio bridge.
// Serve para validar a entrada NDI (descoberta, vídeo, áudio e WHEP) sem depender de
// NDI Tools/Test Patterns ou de outro computador.
export class NdiTestSender {
  constructor({ root, logger = console, binDir = '' } = {}) {
    this.root = root;
    this.logger = logger;
    this.bridgePath = findNdiBridge(root, process.env, binDir);
    this.proc = null;
    this.name = '';
    this.startedAt = 0;
    this.seconds = 0;
    this.timer = null;
    this.err = '';
  }

  status() {
    return {
      available: !!this.bridgePath,
      running: !!this.proc,
      name: this.name,
      seconds: this.seconds,
      startedAt: this.startedAt,
      error: this.err || '',
    };
  }

  start({ name = 'CastDeck Teste NDI', seconds = 120 } = {}) {
    if (!this.bridgePath) throw new Error('Bridge NDI não encontrado.');
    if (this.proc) return this.status();
    const n = String(name || 'CastDeck Teste NDI').slice(0, 80);
    const secs = Math.max(10, Math.min(600, Number(seconds) || 120));
    const proc = spawn(this.bridgePath, ['send-test', n, String(secs)], { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = proc;
    this.name = n;
    this.startedAt = Date.now();
    this.seconds = secs;
    this.err = '';
    proc.stdout.on('data', (d) => { if (String(d).includes('READY')) this.logger.log?.('[ndi-test] fonte', n, 'no ar'); });
    proc.stderr.on('data', (d) => {
      const s = String(d).trim();
      if (s) { this.err = s.slice(-300); this.logger.warn?.('[ndi-test] ' + this.err); }
    });
    proc.on('error', (e) => { this.err = e.message; });
    proc.on('exit', (code) => {
      if (this.proc === proc) {
        this.proc = null;
        if (code && !this.err) this.err = 'Sender de teste encerrou (' + code + ')';
      }
    });
    // O bridge já encerra sozinho no tempo pedido; o timer é só uma trava de segurança.
    this.timer = setTimeout(() => this.stop(), (secs + 5) * 1000);
    this.timer.unref?.();
    return this.status();
  }

  stop() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const p = this.proc;
    this.proc = null;
    this.name = '';
    if (p) { try { p.kill(); } catch {} }
    return this.status();
  }
}

// NDI Source: bridge Rust -> quadros UYVY/BGRA + f32le -> FFmpeg -> MediaMTX/WHEP.
export class NdiSourceServer {
  constructor({ root, ffmpegPath, ingest, logger = console, binDir = '' } = {}) {
    this.root = root;
    this.ffmpegPath = ffmpegPath || 'ffmpeg';
    this.ingest = ingest;
    this.logger = logger;
    this.bridgePath = findNdiBridge(root, process.env, binDir);
    this.binDir = binDir || '';
    this.lastStartError = '';
    this.sessions = new Map();
    this._gFinder = null;
  }

  async ensureFinder() {
    if (this._gFinder) return this._gFinder;
    const g = await loadGrandiose(this.root, this.binDir);
    if (!g?.GrandioseFinder) return null;
    try {
      const finder = new g.GrandioseFinder({ showLocalSources: true });
      this._gFinder = { finder, createdAt: Date.now() };
      return this._gFinder;
    } catch (e) {
      this.logger.warn?.('[ndi] GrandioseFinder falhou, usando bridge:', e?.message || e);
      return null;
    }
  }

  disposeFinder() {
    if (!this._gFinder) return;
    try { this._gFinder.finder?.dispose?.(); } catch {}
    this._gFinder = null;
  }

  status() {
    return { available: !!(this.bridgePath || grandioseModule), active: this.sessions.size, error: this.lastListError || '', startError: this.lastStartError || '' };
  }

  active() {
    return [...this.sessions.values()].map((s) => ({ key: s.key, ndiName: s.ndiName, profile: s.profile, profileLabel: s.profileLabel, fps: s.fps || 0, frames: s.videoFrames || 0, videoDropped: s.videoDropped || 0, audioFrames: s.audioFrames || 0, audioDropped: s.audioDropped || 0, audioQueue: s.audioQueueBytes || 0, startedAt: s.startedAt || 0, lastVideoAt: s.lastVideoAt || 0, ptz: !!s.ptzSupported, receiving: !!s.meta, live: !!s.meta && !!(this.ingest?.paths?.get(s.key)?.ready) }));
  }

  // Entradas NDI órfãs (de uma sessão anterior que fechou sem limpar) apareciam como
  // "Sem sinal" e travavam novas adições. Remove as que não têm processo ativo.
  pruneStale() {
    if (!this.ingest) return;
    const activeKeys = new Set(this.sessions.keys());
    for (const s of this.ingest.info().sources || []) {
      if (/^NDI\b/i.test(s.name || '') && !activeKeys.has(s.key)) {
        try { this.ingest.removeSource(s.key, { force: true }); } catch {}
      }
    }
  }

  // Consulta em processo via GrandioseFinder (quase instantâneo); só cai para o bridge Rust se não disponível.
  async listSources() {
    this.lastListError = '';
    const gf = await this.ensureFinder();
    if (gf) {
      try {
        let raw = gf.finder.getCurrentSources() || [];
        if (!raw.length) {
          // Na primeira abertura do finder, o anúncio mDNS local pode levar ~300–900 ms.
          const budget = gf.initialPollDone ? 1 : 6;
          gf.initialPollDone = true;
          for (let i = 0; i < budget && !raw.length; i++) {
            await new Promise((r) => setTimeout(r, 150));
            raw = gf.finder.getCurrentSources() || [];
          }
        } else {
          gf.initialPollDone = true;
        }
        return raw
          .filter((s) => s?.name)
          .map((s) => ({ name: s.name, url: s.urlAddress || s.ipAddress || '' }));
      } catch (e) {
        this.logger.warn?.('[ndi] GrandioseFinder.getCurrentSources erro:', e?.message || e);
        this.disposeFinder();
      }
    }
    return new Promise(async (resolve) => {
      if (!this.bridgePath) { this.lastListError = 'Bridge NDI não encontrado.'; return resolve([]); }
      for (let attempt = 0; attempt < 3; attempt++) {
        const sources = await new Promise((res) => {
          const p = spawn(this.bridgePath, ['list'], { stdio: ['ignore', 'pipe', 'pipe'] });
          let out = '';
          let err = '';
          const timer = setTimeout(() => { try { p.kill(); } catch {} res([]); }, 5000);
          p.stdout.on('data', (d) => { out += String(d); });
          p.stderr.on('data', (d) => { err += String(d); });
          p.on('close', () => {
            clearTimeout(timer);
            try {
              const line = out.trim().split('\n').filter(Boolean).pop() || '{}';
              const data = JSON.parse(line);
              res(Array.isArray(data.sources) ? data.sources : []);
            } catch {
              if (err) {
                this.lastListError = err.trim().slice(-300);
                this.logger.warn?.('[ndi] list: ' + this.lastListError);
              }
              res([]);
            }
          });
          p.on('error', (e) => { clearTimeout(timer); this.lastListError = e.message; res([]); });
        });
        if (sources.length) return resolve(sources);
        if (attempt < 2) await new Promise((r) => setTimeout(r, 450));
      }
      resolve([]);
    });
  }
  async start(name, url = '', profile = 'balanced') {
    const prof = normalizeNdiProfile(profile);
    const useGrandiose = process.env.CASTDECK_NDI_GRANDIOSE === '1' && process.env.CASTDECK_NDI_NO_GRANDIOSE !== '1';
    const grandiose = useGrandiose ? await loadGrandiose(this.root, this.binDir) : null;
    if (!grandiose && !this.bridgePath) throw new Error('Bridge NDI não encontrado. Compile native/ndi-bridge.');
    if (!this.ingest) throw new Error('MediaMTX não está disponível.');
    if ([...this.sessions.values()].some((s) => s.ndiName === name)) throw new Error('Esta fonte NDI já está adicionada.');
    await this.ingest.setEnabled(true);
    // setEnabled inicia o MediaMTX em background; a API sobe alguns ms depois. Espera
    // ficar "on" antes de publicar NDI por SRT, senão o publisher é recusado.
    for (let i = 0; i < 60 && this.ingest.status === 'starting'; i++) await new Promise((r) => setTimeout(r, 100));
    if (this.ingest.status !== 'on') {
      throw new Error('MediaMTX não iniciou' + (this.ingest.error ? ': ' + this.ingest.error : ' (portas ocupadas?)'));
    }
    this.pruneStale();
    const src = this.ingest.addSource('NDI · ' + String(name).slice(0, 60), { api: false, kind: 'ndi' });
    const key = src.key;
    // Confirma o caminho via API e espera ele existir de fato no MediaMTX. Sem isso o
    // FFmpeg tenta publicar SRT num caminho que ainda não foi criado e a entrada fica muda.
    await this.ingest.apiPath?.('add', key);
    for (let i = 0; i < 50; i++) {
      try { await this.ingest.poll?.(); } catch {}
      if (this.ingest.paths?.has(key)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!this.ingest.paths?.has(key)) throw new Error('O MediaMTX não registrou o caminho da fonte NDI.');
    await new Promise((r) => setTimeout(r, 120));
    // Publica direto em SRT (H.264 + Opus): o MediaMTX não precisa criar o caminho
    // _web, então o vídeo entra no WHEP sem a conversão de áudio e sem outro FFmpeg.
    // A latência do SRT é configurável para laboratório (60–80 ms em LAN estável).
    const srtLatencyMs = clamp(process.env.CASTDECK_NDI_SRT_LATENCY_MS || 100, 20, 500, 100);
    const srt = `srt://127.0.0.1:${this.ingest.info().ports.srt || 8890}?streamid=publish:${key}&latency=${srtLatencyMs * 1000}&pkt_size=1316`;
    // URL descoberta acelera, mas pode ficar velha quando a fonte muda de IP. Na primeira
    // falha, o bridge volta a procurar a fonte pelo nome.
    const bridgeArgs = ['extract', name];
    if (url) bridgeArgs.push(url);
    bridgeArgs.push(String(prof.fps));
    let useUrl = !!url;
    const session = { key, ndiName: name, ndiUrl: url || '', profile: prof.id, profileLabel: prof.label, bridge: null, ff: null, stopped: false, frameBytes: 0, meta: null, retries: 0, pacer: null, latest: null, bridgeTimer: null, bridgeErr: '', ptz: null, ptzBuf: '', ptzSupported: false, ptzState: 'starting', ptzTimer: null, startedAt: Date.now(), videoFrames: 0, audioFrames: 0, audioQueue: [], audioQueueBytes: 0, audioDropped: 0 };
    this.sessions.set(key, session);
    let buf = Buffer.alloc(0);
    let metaPromise;
    const waitMeta = new Promise((resolve, reject) => {
      metaPromise = { resolve, reject };
      setTimeout(() => reject(new Error('A fonte NDI não entregou vídeo em 18 s.')), 18000).unref?.();
    });

    // Dreno único de áudio: o listener de 'drain' é permanente e o pump é chamado
    // também a cada chegada. Evita o race de instalar 'once(drain)' depois que o
    // stream já drenou — que deixava a fila cheia e o áudio picotando.
    function pumpAudio() {
      const ff = session.ff;
      if (!ff || session.stopped || session.aBp || !session.audioQueue?.length) return;
      while (session.audioQueue.length) {
        const next = session.audioQueue.shift();
        session.audioQueueBytes -= next.length;
        if (!ff.stdio[3].write(next)) {
          session.aBp = true;
          return;
        }
      }
    }

    const spawnFfmpeg = (meta) => {
      const [w, h, n, d, fourcc] = meta;
      const { pixFmt: fmt, bpp } = ndiFourccInfo(fourcc);
      // Alguns NDI (ex.: Test Patterns em 1 fps) anunciam 30 fps mas entregam bem menos.
      // O FFmpeg recebe um fluxo CFR de até o FPS do perfil com repetição de segurança quando a fonte para/pausa.
      // Alguns NDI entregam larguras que não são múltiplas de 16 (ex.: 1774×886 do
      // Test Patterns redimensionado). O decoder H.264 do WebRTC pode mostrar
      // tearing/ruído nessas dimensões. Em vez de escalar todo mundo para 1080p
      // (caro), só completa até múltiplo de 4 — o suficiente para 4:2:0.
      const padW = w + ((4 - (w % 4)) % 4);
      const padH = h + ((4 - (h % 4)) % 4);
      const needScale = w > prof.maxW || h > prof.maxH;
      const scale = needScale
        ? `scale=min(${prof.maxW},iw):min(${prof.maxH},ih):force_original_aspect_ratio=decrease:force_divisible_by=2`
        : '';
      const filter = [scale, (padW !== w || padH !== h) ? `pad=${padW}:${padH}:${Math.floor((padW - w) / 2)}:${Math.floor((padH - h) / 2)}:black` : ''].filter(Boolean).join(',');
      // Se o encoder de hardware falhar por falta de memória (NVENC/AMF), cai para libx264
      // e mantém o software para as próximas tentativas desta fonte.
      const encoder = session.forceSw ? 'libx264' : (this.ingest.encoder?.().id || 'libx264');
      const fps = Math.min(prof.fps, Math.max(5, Math.round(fpsOf(n, d)) || 30));
      session.frameBytes = w * h * bpp;
      session.fps = fps;
      session.profileFps = prof.fps;
      session.minFrameMs = Math.max(12, Math.floor(650 / fps));
      session.gen = (session.gen || 0) + 1;
      const gen = session.gen;
      if (session.ff) {
        const old = session.ff;
        session.ff = null;
        try { old.removeAllListeners('exit'); } catch {}
        try { old.stdin?.end(); } catch {}
        try { old.kill('SIGKILL'); } catch {}
      }
      if (session.pacer) clearInterval(session.pacer);
      session.vBp = false;
      session.aBp = false;
      session.audioQueue = [];
      session.audioQueueBytes = 0;
      session.aBp = false;
      session.lastVideoWriteAt = 0;
      const vaapi = encoder === 'h264_vaapi';
      const vargs = videoEncoderArgs(encoder, session.forceSw ? Math.max(2500, Math.round(prof.kbps * 0.7)) : prof.kbps, fps, 1);
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostats',
        ...(vaapi ? ['-vaapi_device', '/dev/dri/renderD128'] : []),
        '-fflags', 'nobuffer', '-flags', 'low_delay',
        '-f', 'rawvideo', '-pix_fmt', fmt, '-video_size', `${w}x${h}`, '-framerate', `${fps}/1`, '-i', 'pipe:0',
        '-thread_queue_size', '4096',
        '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'pipe:3',
      ];
      const filters = [filter, vaapi ? 'format=nv12,hwupload' : ''].filter(Boolean).join(',');
      if (filters) args.push('-vf', filters);
      args.push(
        ...vargs,
        ...(vaapi ? [] : ['-pix_fmt', 'yuv420p']),
        '-af', 'aresample=async=1',
        '-c:a', 'libopus', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-f', 'mpegts', '-flush_packets', '1', srt,
      );
      const ff = spawn(this.ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe', 'pipe'] });
      session.ff = ff;
      session.latest = null;
      const writeVideoFrame = (data) => {
        if (session.stopped || session.ff !== ff || ff.stdin.destroyed || session.vBp) return;
        try {
          session.lastVideoWriteAt = Date.now();
          if (!ff.stdin.write(data)) {
            session.vBp = true;
            ff.stdin.once('drain', () => { if (!session.stopped && session.ff === ff) session.vBp = false; });
          }
        } catch {}
      };
      session.writeVideoFrame = writeVideoFrame;
      ff.stdio[3].on('drain', () => {
        if (session.stopped || session.ff !== ff) return;
        session.aBp = false;
        pumpAudio();
      });
      // Fallback CFR apenas se nenhum quadro vivo tiver sido escrito dentro de ~1,4× o período (ex.: fonte estática/pausada).
      const staleAfterMs = Math.max(45, Math.round(1400 / fps));
      session.pacer = setInterval(() => {
        if (session.stopped || session.ff !== ff || !session.latest || session.vBp) return;
        if (Date.now() - (session.lastVideoWriteAt || 0) < staleAfterMs) return;
        writeVideoFrame(session.latest);
      }, Math.max(25, Math.round(1000 / fps)));
      // Acelera a conversão _web do MediaMTX sem esperar o próximo poll de 1,5 s.
      const kickPoll = () => { if (!session.stopped) Promise.resolve(this.ingest.poll?.()).catch(() => {}); };
      const kickTimer = setInterval(kickPoll, 250);
      setTimeout(() => clearInterval(kickTimer), 5000);
      for (const s of [ff.stdin, ff.stderr, ff.stdio[3]]) s?.on('error', () => {});
      let oom = false;
      ff.stderr.on('data', (x) => {
        const s = String(x).trim();
        if (!s) return;
        if (/InitializeEncoder failed|Cannot allocate memory|out of memory|get_encode_buffer\(\) failed/i.test(s)) {
          oom = true;
          if (!session.forceSw) {
            session.forceSw = true;
            this.logger.warn?.('[ndi-source] encoder de hardware sem memória; usando libx264 key ' + key);
          }
        }
        this.logger.warn?.('[ndi-source-ffmpeg] ' + s.slice(-300));
      });
      ff.on('error', (e) => {
        if (session.stopped || gen !== session.gen) return;
        this.logger.warn?.('[ndi-source] ffmpeg: ' + e.message);
        session.retries++;
        const delay = session.retries <= 3 ? 1200 : 5000;
        setTimeout(() => { if (!session.stopped && gen === session.gen) spawnFfmpeg(meta); }, delay);
      });
      ff.on('exit', (code) => {
        if (session.stopped || gen !== session.gen) return;
        if (!session.forceSw && (oom || code === -12 || code === 4294967284)) {
          session.forceSw = true;
          session.retries = 0;
          this.logger.warn?.('[ndi-source] encoder de hardware falhou (OOM); usando libx264 key ' + key);
        }
        session.retries++;
        const delay = session.forceSw ? 500 : (session.retries <= 3 ? 1200 : 5000);
        this.logger.warn?.(`[ndi-source] ffmpeg saiu (${code}); reconectando em ${delay} ms`);
        session.ff = null;
        session.vBp = false;
        session.aBp = false;
        session.audioQueue = [];
        session.audioQueueBytes = 0;
        setTimeout(() => { if (!session.stopped && gen === session.gen) spawnFfmpeg(meta); }, delay);
      });
    };

    const feed = (type, data) => {
      const ff = session.ff;
      if (!ff || session.stopped) return;
      try {
        if (type === 'V') {
          const now = Date.now();
          session.videoFrames = (session.videoFrames || 0) + 1;
          session.latest = data;
          session.lastVideoAt = now;
          if (!session.vBp && (now - (session.lastVideoWriteAt || 0) >= (session.minFrameMs || 20))) {
            session.writeVideoFrame?.(data);
          }
        } else if (!ff.stdio[3].destroyed) {
          session.audioFrames = (session.audioFrames || 0) + 1;
          session.audioQueue.push(data);
          session.audioQueueBytes += data.length;
          const maxBytes = 4 * 1024 * 1024; // ~10 s de f32le 48k estéreo; absorve o startup e jitter do MediaMTX
          while (session.audioQueueBytes > maxBytes && session.audioQueue.length) {
            const old = session.audioQueue.shift();
            session.audioQueueBytes -= old.length;
            session.audioDropped = (session.audioDropped || 0) + 1;
          }
          pumpAudio();
        }
      } catch {}
    };

    const onBridgeData = (d) => {
      if (session.stopped) return;
      // Fila de chunks: NÃO usar Buffer.concat a cada chunk (O(n²) em frames de 1,8 MB).
      // Só concatena quando o payload de um registro realmente precisa ficar contíguo.
      const q = session._q || (session._q = []);
      const qPush = (b) => { if (b.length) { q.push(b); session._qLen = (session._qLen || 0) + b.length; } };
      const qTake = (n) => {
        const len = session._qLen || 0;
        if (len < n) return null;
        let out;
        if (q[0].length >= n) {
          out = q[0].subarray(0, n);
          if (q[0].length === n) q.shift(); else q[0] = q[0].subarray(n);
        } else {
          const all = Buffer.concat(q, len);
          out = all.subarray(0, n);
          const rest = all.subarray(n);
          q.length = 0;
          if (rest.length) q.push(rest);
          session._qLen = rest.length;
          return out;
        }
        session._qLen = len - n;
        return out;
      };
      if (!session.meta) {
        session._metaBuf = session._metaBuf?.length ? Buffer.concat([session._metaBuf, d]) : d;
        const nl = session._metaBuf.indexOf(10);
        if (nl < 0) return;
        const line = session._metaBuf.subarray(0, nl).toString();
        const rest = session._metaBuf.subarray(nl + 1);
        session._metaBuf = null;
        const parts = line.trim().split(/\s+/);
        if (parts[0] !== 'META' || parts.length < 6) { metaPromise.reject(new Error('metadados NDI inválidos')); return; }
        session.meta = parts.slice(1, 6).map(Number);
        useUrl = false; // primeira conexão OK: futuras reconexões usam o nome atual
        this.logger.log?.('[ndi-source] meta', session.meta, 'key', key);
        spawnFfmpeg(session.meta);
        metaPromise.resolve(session.meta);
        qPush(rest);
      } else {
        qPush(d);
      }
      while ((session._qLen || 0) >= 5) {
        let head;
        if (q[0].length >= 5) head = q[0];
        else {
          const all = Buffer.concat(q, session._qLen);
          q.length = 0;
          q.push(all);
          head = all;
        }
        const code = head[0];
        const type = code === 0x56 ? 'V' : code === 0x41 ? 'A' : code === 0x4d ? 'M' : '';
        if (!type) { q.length = 0; session._qLen = 0; return; }
        const len = head.readUInt32LE(1);
        if ((session._qLen || 0) < 5 + len) return;
        qTake(5);
        const payload = qTake(len);
        if (!payload) return;
        if (type === 'M') {
          const parts = payload.toString().trim().split(/\s+/).map(Number);
          if (parts.length >= 5 && parts.every(Number.isFinite)) {
            session.meta = parts.slice(0, 5);
            session.retries = 0;
            this.logger.log?.('[ndi-source] resolução mudou', session.meta, 'key', key);
            spawnFfmpeg(session.meta);
          }
        } else {
          if (type === 'V') session.lastVideoAt = Date.now();
          feed(type, payload);
        }
      }
    };

    const scheduleBridge = () => {
      if (session.stopped || session.bridgeTimer) return;
      session.bridgeTimer = setTimeout(() => {
        session.bridgeTimer = null;
        if (!session.stopped) spawnBridge();
      }, 1500);
    };

    const spawnBridge = () => {
      if (session.stopped) return;
      buf = Buffer.alloc(0);
      session.meta = null;
      session.latest = null;
      const args = useUrl ? bridgeArgs : ['extract', name, String(prof.fps)];
      const b = spawn(this.bridgePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      session.bridge = b;
      for (const s of [b.stdout, b.stderr]) s?.on('error', () => {});
      b.stdout.on('data', onBridgeData);
      // O bridge manda áudio f32le cru em stderr, em fluxo separado do vídeo.
      // Assim o vídeo pode dar backpressure sem engasgar o áudio.
      b.stderr.on('data', (d) => {
        if (d.length) feed('A', d);
      });
      b.on('error', (e) => {
        if (session.stopped || session.bridge !== b) return;
        this.logger.warn?.('[ndi-source] bridge: ' + e.message);
        scheduleBridge();
      });
      b.on('exit', (code) => {
        if (session.stopped || session.bridge !== b) return;
        this.logger.warn?.(`[ndi-source] bridge saiu (${code}); reconectando`);
        if (!session.meta) {
          if (useUrl) useUrl = false; // tenta de novo pelo nome (URL pode ter expirado)
          else if (session.bridgeErr) {
            try { metaPromise.reject(new Error('Falha no NDI: ' + session.bridgeErr.trim().slice(-300))); } catch {}
          }
        }
        if (!session.meta && useUrl) useUrl = false; // nome é mais confiável que uma URL antiga
        scheduleBridge();
      });
    };

    const startGrandiose = async (g) => {
      try {
        const recv = await g.receive({
          source: { name, urlAddress: url || '' },
          colorFormat: g.COLOR_FORMAT_UYVY_BGRA,
          bandwidth: g.BANDWIDTH_HIGHEST,
          allowVideoFields: false,
        });
        session.grecv = recv;
        session.gLoop = true;
        let lastAcceptedVideoMs = 0;
        const audioFmt = g.AUDIO_FORMAT_FLOAT_32_SEPARATE ?? 0;
        const frameLoop = async () => {
          while (session.gLoop && !session.stopped) {
            try {
              // Usa data() (captura combinada) com FLOAT_32_SEPARATE: evita disputa entre
              // video()/audio() e o over-read de stride do addon em FLOAT_32_INTERLEAVED.
              const f = await recv.data({ audioFormat: audioFmt, referenceLevel: 0 }, 800);
              if (!session.gLoop || session.stopped) return;
              if (!f) continue;
              if (f.type === 'video') {
                const now = Date.now();
                session.lastVideoAt = now;
                session.gFrames = (session.gFrames || 0) + 1;
                if (session.gFrames % 120 === 0) this.logger.log?.('[ndi-grandiose] frames', session.gFrames, 'key', key);
                const w = f.xres, h = f.yres, fourcc = f.fourCC;
                const firstMeta = !session.meta;
                if (firstMeta || session.meta[0] !== w || session.meta[1] !== h || session.meta[4] !== fourcc) {
                  session.meta = [w, h, f.frameRateN, f.frameRateD, fourcc];
                  session.retries = 0;
                  this.logger.log?.('[ndi-grandiose] meta', session.meta, 'key', key);
                  spawnFfmpeg(session.meta);
                  metaPromise.resolve(session.meta);
                } else if (fpsOf(f.frameRateN, f.frameRateD) > 35 && (now - lastAcceptedVideoMs) < 26) {
                  // Decima 50/60 fps antes de copiar/converter linhas para economizar CPU e GC.
                  continue;
                }
                lastAcceptedVideoMs = now;
                const { bpp } = ndiFourccInfo(fourcc);
                const row = w * bpp;
                const stride = f.lineStrideBytes || row;
                let data = f.data;
                if (!data?.length || data.length < row) continue;
                if (stride !== row || stride < 0) {
                  const abs = Math.abs(stride) || row;
                  const out = Buffer.allocUnsafe(row * h);
                  for (let y = 0; y < h; y++) {
                    const srcY = stride < 0 ? (h - 1 - y) : y;
                    data.copy(out, y * row, srcY * abs, srcY * abs + row);
                  }
                  data = out;
                } else if (data.length > row * h) {
                  // Ex.: UYVA inclui plano alfa após w*h*2 bytes; envia só o plano UYVY.
                  data = data.subarray(0, row * h);
                }
                feed('V', data);
              } else if (f.type === 'audio' && f.data?.length) {
                const pcm = normalizeGrandioseAudio(f);
                if (pcm) feed('A', pcm);
              }
            } catch (e) {
              if (!session.gLoop || session.stopped) return;
              await new Promise((r) => setTimeout(r, 300));
            }
          }
        };
        frameLoop();
        return true;
      } catch (e) {
        this.logger.warn?.('[ndi-grandiose] não iniciou, caindo no bridge: ' + (e?.message || e));
        session.gLoop = false;
        session.grecv = null;
        return false;
      }
    };

    // Entrada NDI padrão = bridge nativo (Rust). O Grandiose fica opt-in porque em
    // algumas máquinas ele estoura memória do FFmpeg/NVENC ao abrir vídeo junto com a saída.
    if (!useGrandiose || !grandiose || !(await startGrandiose(grandiose))) {
      spawnBridge();
    }
    session.watchdog = setInterval(() => {
      if (session.stopped || !session.meta) return;
      if (Date.now() - (session.lastVideoAt || 0) > 6000) {
        session.lastVideoAt = Date.now();
        this.logger.warn?.('[ndi-source] sem quadros de vídeo; reabrindo receiver NDI', 'key', key, 'gRestarts', session.gRestarts || 0);
        if (session.bridge) {
          try { session.bridge.kill(); } catch {}
        } else if (session.grecv && grandiose) {
          session.gRestarts = (session.gRestarts || 0) + 1;
          session.gLoop = false;
          session.grecv = null;
          if (session.gRestarts >= 3) {
            this.logger.warn?.('[ndi-source] Grandiose não está entregando quadros desta fonte; usando bridge', 'key', key);
            spawnBridge();
          } else {
            startGrandiose(grandiose).catch(() => {});
          }
        }
      }
    }, 2000);
    // PTZ é iniciado sob demanda (ptzStatus/ptzCommand) para não abrir um receiver extra
    // em toda fonte que nunca usa PTZ.

    try {
      await waitMeta;
    } catch (e) {
      this.stop(key);
      throw e;
    }
    return { key, name: src.name, ndiName: name, live: !!session.meta, profile: prof.id };
  }


  // PTZ é opcional: só abre o receiver dedicado quando o operador realmente usa o HUD/controle.
  ensurePtz(session) {
    if (!session || session.stopped || !this.bridgePath) return false;
    if (process.env.CASTDECK_NDI_PTZ === '0') return false;
    if (session.ptz) return true;
    if (session.ptzState === 'error' && Date.now() - (session.ptzLastAttempt || 0) < 5000) return false;
    this.spawnPtz(session);
    return true;
  }

  // PTZ roda em um receiver NDI separado, sem tocar no pipe de mídia do extract.
  spawnPtz(session) {
    if (!this.bridgePath || session.stopped) return;
    if (session.ptz) { try { session.ptz.kill(); } catch {} session.ptz = null; }
    if (session.ptzTimer) { clearTimeout(session.ptzTimer); session.ptzTimer = null; }
    session.ptzLastAttempt = Date.now();
    const args = ['ptz', session.ndiName];
    if (session.ndiUrl) args.push(session.ndiUrl);
    const p = spawn(this.bridgePath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    session.ptz = p;
    session.ptzSupported = false;
    session.ptzState = 'starting';
    session.ptzBuf = '';
    for (const st of [p.stdin, p.stdout, p.stderr]) st?.on('error', () => {});
    p.stdout.on('data', (d) => {
      if (session.stopped || session.ptz !== p) return;
      session.ptzBuf += String(d);
      let nl;
      while ((nl = session.ptzBuf.indexOf('\n')) >= 0) {
        const line = session.ptzBuf.slice(0, nl).trim();
        session.ptzBuf = session.ptzBuf.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.type === 'ptz' && typeof msg.supported === 'boolean') {
            session.ptzSupported = msg.supported;
            session.ptzState = msg.supported ? 'ready' : 'unsupported';
          }
        } catch {}
      }
    });
    p.stderr.on('data', (d) => {
      const t = String(d).trim();
      if (t) this.logger.warn?.('[ndi-ptz] ' + t.slice(-250));
    });
    p.on('error', (e) => {
      if (session.stopped || session.ptz !== p) return;
      session.ptzState = 'error';
      this.logger.warn?.('[ndi-ptz] ' + e.message);
    });
    p.on('exit', (code) => {
      if (session.stopped || session.ptz !== p) return;
      session.ptz = null;
      session.ptzSupported = false;
      session.ptzState = 'error';
      this.logger.warn?.('[ndi-ptz] saiu (' + code + '); nova tentativa em 5 s');
      session.ptzTimer = setTimeout(() => {
        session.ptzTimer = null;
        if (!session.stopped) this.spawnPtz(session);
      }, 5000);
      session.ptzTimer.unref?.();
    });
  }

  ptzStatus(key) {
    const s = this.sessions.get(key);
    if (!s) return null;
    this.ensurePtz(s);
    return { key, ndiName: s.ndiName, supported: !!s.ptzSupported, state: s.ptz ? (s.ptzState || 'starting') : 'off' };
  }

  ptzCommand(key, body = {}) {
    const s = this.sessions.get(key);
    if (!s) { const e = new Error('Fonte NDI não encontrada.'); e.status = 404; throw e; }
    this.ensurePtz(s);
    if (!s.ptzSupported || !s.ptz) { const e = new Error('Controle PTZ iniciando ou fonte sem suporte. Aguarde e tente de novo.'); e.status = 409; throw e; }
    if (!s.ptz.stdin || s.ptz.stdin.destroyed) { const e = new Error('Controle PTZ NDI não está disponível.'); e.status = 503; throw e; }
    const action = String(body.action || '').trim();
    const num = (v, a, b, d) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return d;
      return Math.max(a, Math.min(b, n));
    };
    const preset = Math.round(num(body.preset, 1, 99, 1));
    let lines = [];
    if (action === 'stop') lines = ['stop'];
    else if (action === 'home') lines = ['pan_tilt 0 0', 'zoom 0.5'];
    else if (action === 'pan_tilt') lines = ['pan_tilt ' + num(body.pan, -1, 1, 0).toFixed(4) + ' ' + num(body.tilt, -1, 1, 0).toFixed(4)];
    else if (action === 'zoom') lines = ['zoom ' + num(body.value, 0, 1, 0.5).toFixed(4)];
    else if (action === 'pan_tilt_speed') lines = ['pan_tilt_speed ' + num(body.pan, -1, 1, 0).toFixed(4) + ' ' + num(body.tilt, -1, 1, 0).toFixed(4)];
    else if (action === 'zoom_speed') lines = ['zoom_speed ' + num(body.value, -1, 1, 0).toFixed(4)];
    else if (action === 'preset_store') lines = ['preset_store ' + preset];
    else if (action === 'preset_recall') lines = ['preset_recall ' + preset + ' ' + num(body.speed, 0, 1, 0.4).toFixed(3)];
    else { const e = new Error('Comando PTZ NDI inválido.'); e.status = 400; throw e; }
    try {
      s.ptz.stdin.write(lines.join('\n') + '\n');
    } catch (e) {
      const err = new Error('Falha ao enviar comando PTZ: ' + e.message);
      err.status = 503;
      throw err;
    }
    return { ok: true, supported: true, action };
  }

  async stop(key) {
    const s = this.sessions.get(key);
    if (!s) {
      // Entrada órfã de uma sessão anterior: limpa o cfg e força a remoção no MediaMTX.
      try { await this.ingest?.removeSource(key, { force: true }); } catch {}
      return false;
    }
    if (s.stopped) return false;
    s.stopped = true;
    s.gLoop = false;
    s.grecv = null;
    this.sessions.delete(key);
    if (s.bridgeTimer) clearTimeout(s.bridgeTimer);
    if (s.watchdog) { clearInterval(s.watchdog); s.watchdog = null; }
    if (s.ptzTimer) clearTimeout(s.ptzTimer);
    if (s.pacer) clearInterval(s.pacer);
    try { s.ptz?.stdin?.end(); } catch {}
    setTimeout(() => { try { s.ptz?.kill(); } catch {} }, 200);
    try { s.bridge?.stdin?.end(); } catch {}
    setTimeout(() => { try { s.bridge?.kill(); } catch {} }, 200);
    try { s.ff?.stdin?.end(); } catch {}
    setTimeout(() => { try { s.ff?.kill('SIGKILL'); } catch {} }, 500);
    try { await this.ingest?.removeSource(key, { force: true }); } catch {}
    return true;
  }

  stopAll() {
    for (const key of [...this.sessions.keys()]) this.stop(key);
    this.pruneStale();
    this.disposeFinder();
  }
}

function fpsOf(n, d) {
  return d ? n / d : 30;
}


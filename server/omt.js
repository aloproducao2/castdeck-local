// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// OMT Source (Open Media Transport): bridge Rust (libomt + libvmx) -> FFmpeg -> MediaMTX/WHEP.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { videoEncoderArgs } from './ffmpeg.js';

export const OMT_INPUT_PROFILES = {
  performance: { id: 'performance', label: 'Performance', fps: 30, kbps: 3000, maxW: 1280, maxH: 720 },
  balanced: { id: 'balanced', label: 'Equilibrado', fps: 30, kbps: 6000, maxW: 1920, maxH: 1080 },
  quality: { id: 'quality', label: 'Qualidade', fps: 60, kbps: 10000, maxW: 1920, maxH: 1080 },
};

export function normalizeOmtProfile(value) {
  const id = String(value || '').trim().toLowerCase();
  return OMT_INPUT_PROFILES[id] || OMT_INPUT_PROFILES.balanced;
}

function targetKey() {
  const os = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'macos' : 'linux';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `${os}-${arch}`;
}

function clamp(v, min, max, fallback) {
  const n = Math.round(+v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function fpsOf(n, d) {
  return d ? n / d : 30;
}

export function omtFourccInfo(fourcc) {
  switch (fourcc) {
    case 1095911234: // 'BGRA'
    case 1481787202: // 'BGRX'
      return { pixFmt: 'bgra', bpp: 4 };
    case 1094862674: // 'RGBA'
    case 1480738642: // 'RGBX'
      return { pixFmt: 'rgba', bpp: 4 };
    case 1498831189: // 'UYVY'
    case 1096178005: // 'UYVA'
    default:
      return { pixFmt: 'uyvy422', bpp: 2 };
  }
}

export function findOmtBridge(root, env = process.env, runtimeDir = '') {
  const binName = process.platform === 'win32' ? 'castdeck-omt.exe' : 'castdeck-omt';
  const target = targetKey();
  const candidates = [
    env.OMT_BRIDGE_PATH,
    path.join(path.dirname(process.execPath), binName),
    path.join(root, 'native', 'omt-bridge', 'target', 'release', binName),
    path.join(root, 'native', 'omt-bridge', 'target', 'debug', binName),
    path.join(root, 'build', 'vendor', target, binName),
    path.join(root, 'vendor', target, binName),
    path.join(root, 'bin', binName),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (!fs.statSync(p).isFile()) continue;
      if (runtimeDir && (/[\\/]snapshot[\\/]/i.test(p) || /app\.asar/i.test(p))) {
        fs.mkdirSync(runtimeDir, { recursive: true });
        const dest = path.join(runtimeDir, binName);
        if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(p).size) fs.copyFileSync(p, dest);
        for (const extra of ['libomt.dll', 'libvmx.dll', 'libomt.so', 'libvmx.so', 'libomt.dylib', 'libvmx.dylib']) {
          const srcExtra = path.join(path.dirname(p), extra);
          const dstExtra = path.join(runtimeDir, extra);
          try {
            if (fs.existsSync(srcExtra) && (!fs.existsSync(dstExtra) || fs.statSync(dstExtra).size !== fs.statSync(srcExtra).size)) {
              fs.copyFileSync(srcExtra, dstExtra);
            }
          } catch {}
        }
        if (process.platform !== 'win32') try { fs.chmodSync(dest, 0o755); } catch {}
        return dest;
      }
      return p;
    } catch {}
  }
  return '';
}

export class OmtTestSender {
  constructor({ root, logger = console, binDir = '' } = {}) {
    this.root = root;
    this.logger = logger;
    this.bridgePath = findOmtBridge(root, process.env, binDir);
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

  start({ name = 'CastDeck Teste OMT', seconds = 120 } = {}) {
    if (!this.bridgePath) throw new Error('Bridge OMT não encontrado.');
    if (this.proc) return this.status();
    const n = String(name || 'CastDeck Teste OMT').trim().slice(0, 80) || 'CastDeck Teste OMT';
    const secs = Math.max(10, Math.min(600, Number(seconds) || 120));
    const proc = spawn(this.bridgePath, ['test-source', n, String(secs)], { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = proc;
    this.name = n;
    this.startedAt = Date.now();
    this.seconds = secs;
    this.err = '';
    proc.stderr.on('data', (d) => {
      const s = String(d).trim();
      if (s) {
        this.err = s.slice(-300);
        this.logger.warn?.('[omt-test] ' + this.err);
      }
    });
    proc.on('error', (e) => { this.err = e.message; });
    proc.on('exit', (code) => {
      if (this.proc === proc) {
        this.proc = null;
        if (code && !this.err) this.err = 'Sender OMT de teste encerrou (' + code + ')';
      }
    });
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

export class OmtSourceServer {
  constructor({ root, ffmpegPath, ingest, logger = console, binDir = '' } = {}) {
    this.root = root;
    this.ffmpegPath = ffmpegPath || 'ffmpeg';
    this.ingest = ingest;
    this.logger = logger;
    this.bridgePath = findOmtBridge(root, process.env, binDir);
    this.binDir = binDir || '';
    this.lastListError = '';
    this.lastStartError = '';
    this.sessions = new Map();
    this._listCache = null;
    this._listCacheAt = 0;
    this._listPending = null;
  }

  status() {
    return {
      available: !!this.bridgePath,
      bridge: this.bridgePath,
      active: this.sessions.size,
      error: this.lastListError || '',
      startError: this.lastStartError || '',
    };
  }

  active() {
    return [...this.sessions.values()].map((s) => ({
      key: s.key,
      omtAddress: s.omtAddress,
      omtName: s.omtName,
      profile: s.profile,
      profileLabel: s.profileLabel,
      fps: s.fps || 0,
      frames: s.videoFrames || 0,
      audioFrames: s.audioFrames || 0,
      audioDropped: s.audioDropped || 0,
      audioQueue: s.audioQueueBytes || 0,
      startedAt: s.startedAt || 0,
      lastVideoAt: s.lastVideoAt || 0,
      receiving: !!s.meta,
      live: !!s.meta && !!(this.ingest?.paths?.get(s.key)?.ready),
    }));
  }

  pruneStale() {
    if (!this.ingest) return;
    const activeKeys = new Set(this.sessions.keys());
    for (const s of this.ingest.info().sources || []) {
      if ((s.kind === 'omt' || /^OMT\b/i.test(s.name || '')) && !activeKeys.has(s.key)) {
        try { this.ingest.removeSource(s.key, { force: true }); } catch {}
      }
    }
  }

  async listSources() {
    // O modal consulta a lista a cada 3 s; o discovery do libomt é caro e não pode
    // abrir um processo novo por polling. Cache curto + uma única descoberta em voo.
    const now = Date.now();
    if (this._listCache && now - this._listCacheAt < 2500) return this._listCache;
    if (this._listPending) return this._listPending;
    this._listPending = this._listSourcesOnce()
      .then((sources) => {
        this._listCache = sources;
        this._listCacheAt = Date.now();
        return sources;
      })
      .finally(() => { this._listPending = null; });
    return this._listPending;
  }

  async _listSourcesOnce() {
    this.lastListError = '';
    if (!this.bridgePath) {
      this.lastListError = 'Bridge OMT não encontrado.';
      return [];
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const sources = await new Promise((res) => {
        const p = spawn(this.bridgePath, ['list', '1800'], { stdio: ['ignore', 'pipe', 'pipe'] });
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
              this.logger.warn?.('[omt] list: ' + this.lastListError);
            }
            res([]);
          }
        });
        p.on('error', (e) => { clearTimeout(timer); this.lastListError = e.message; res([]); });
      });
      if (sources.length) return sources;
      if (attempt < 1) await new Promise((r) => setTimeout(r, 400));
    }
    return [];
  }

  async start(address, { name = '', profile = 'balanced' } = {}) {
    const addr = String(address || name || '').trim();
    if (!addr) throw new Error('Nome ou URL OMT ausente.');
    const label = String(name || addr).trim();
    const prof = normalizeOmtProfile(profile);
    if (!this.bridgePath) throw new Error('Bridge OMT não encontrado. Compile native/omt-bridge.');
    if (!this.ingest) throw new Error('MediaMTX não está disponível.');
    if ([...this.sessions.values()].some((s) => s.omtAddress === addr)) {
      throw new Error('Esta fonte OMT já está adicionada.');
    }

    await this.ingest.setEnabled(true);
    for (let i = 0; i < 60 && this.ingest.status === 'starting'; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (this.ingest.status !== 'on') {
      throw new Error('MediaMTX não iniciou' + (this.ingest.error ? ': ' + this.ingest.error : ' (portas ocupadas?)'));
    }

    this.pruneStale();
    const src = this.ingest.addSource('OMT · ' + label.slice(0, 60), { api: false, kind: 'omt' });
    const key = src.key;
    try {
      await this.ingest.apiPath?.('add', key);
    } catch (e) {
      try { await this.ingest.removeSource(key, { force: true }); } catch {}
      throw e;
    }
    for (let i = 0; i < 50; i++) {
      try { await this.ingest.poll?.(); } catch {}
      if (this.ingest.paths?.has(key)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!this.ingest.paths?.has(key)) {
      try { await this.ingest.removeSource(key, { force: true }); } catch {}
      throw new Error('O MediaMTX não registrou o caminho da fonte OMT.');
    }
    await new Promise((r) => setTimeout(r, 120));

    const srtLatencyMs = clamp(process.env.CASTDECK_OMT_SRT_LATENCY_MS || 80, 20, 500, 80);
    const srt = `srt://127.0.0.1:${this.ingest.info().ports.srt || 8890}?streamid=publish:${key}&latency=${srtLatencyMs * 1000}&pkt_size=1316`;

    const session = {
      key,
      omtAddress: addr,
      omtName: label,
      profile: prof.id,
      profileLabel: prof.label,
      bridge: null,
      ff: null,
      stopped: false,
      frameBytes: 0,
      meta: null,
      retries: 0,
      pacer: null,
      latest: null,
      bridgeTimer: null,
      bridgeErr: '',
      startedAt: Date.now(),
      videoFrames: 0,
      audioFrames: 0,
      audioQueue: [],
      audioQueueBytes: 0,
      audioDropped: 0,
    };
    this.sessions.set(key, session);

    let metaPromise;
    let settled = false;
    const waitMeta = new Promise((resolve, reject) => {
      metaPromise = {
        resolve: (v) => { if (!settled) { settled = true; resolve(v); } },
        reject: (e) => { if (!settled) { settled = true; reject(e); } },
      };
      setTimeout(() => metaPromise.reject(new Error('A fonte OMT não entregou vídeo em 18 s.')), 18000).unref?.();
    });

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
      const { pixFmt: fmt, bpp } = omtFourccInfo(fourcc);
      const padW = w + ((4 - (w % 4)) % 4);
      const padH = h + ((4 - (h % 4)) % 4);
      const needScale = w > prof.maxW || h > prof.maxH;
      const scale = needScale
        ? `scale=min(${prof.maxW},iw):min(${prof.maxH},ih):force_original_aspect_ratio=decrease:force_divisible_by=2`
        : '';
      const filter = [
        scale,
        (padW !== w || padH !== h) ? `pad=${padW}:${padH}:${Math.floor((padW - w) / 2)}:${Math.floor((padH - h) / 2)}:black` : '',
      ].filter(Boolean).join(',');

      // OMT é uma entrada ao vivo: CPU/x264 é o padrão estável. Hardware só com
      // CASTDECK_OMT_ENCODER=auto (ou um encoder explícito, ex.: h264_nvenc).
      const omtEncoder = process.env.CASTDECK_OMT_ENCODER || 'libx264';
      const encoder = session.forceSw
        ? 'libx264'
        : (omtEncoder === 'auto' ? (this.ingest.encoder?.().id || 'libx264') : omtEncoder);
      const fps = Math.min(prof.fps, Math.max(5, Math.round(fpsOf(n, d)) || 30));
      session.frameBytes = w * h * bpp;
      session.fps = fps;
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

      const staleAfterMs = Math.max(45, Math.round(1400 / fps));
      session.pacer = setInterval(() => {
        if (session.stopped || session.ff !== ff || !session.latest || session.vBp) return;
        if (Date.now() - (session.lastVideoWriteAt || 0) < staleAfterMs) return;
        writeVideoFrame(session.latest);
      }, Math.max(25, Math.round(1000 / fps)));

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
            this.logger.warn?.('[omt-source] encoder de hardware sem memória; usando libx264 key ' + key);
          }
        }
        this.logger.warn?.('[omt-source-ffmpeg] ' + s.slice(-300));
      });
      ff.on('error', (e) => {
        if (session.stopped || gen !== session.gen) return;
        this.logger.warn?.('[omt-source] ffmpeg: ' + e.message);
        session.retries++;
        const delay = session.retries <= 3 ? 1200 : 5000;
        setTimeout(() => { if (!session.stopped && gen === session.gen) spawnFfmpeg(meta); }, delay);
      });
      ff.on('exit', (code) => {
        if (session.stopped || gen !== session.gen) return;
        if (!session.forceSw && (oom || code === -12 || code === 4294967284)) {
          session.forceSw = true;
          session.retries = 0;
        }
        session.retries++;
        const delay = session.forceSw ? 500 : (session.retries <= 3 ? 1200 : 5000);
        this.logger.warn?.(`[omt-source] ffmpeg saiu (${code}); reconectando em ${delay} ms`);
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
          const maxBytes = 4 * 1024 * 1024;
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
        if (parts[0] !== 'META' || parts.length < 6) {
          metaPromise.reject(new Error('metadados OMT inválidos'));
          return;
        }
        session.meta = parts.slice(1, 6).map(Number);
        this.logger.log?.('[omt-source] meta', session.meta, 'key', key);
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
            this.logger.log?.('[omt-source] resolução mudou', session.meta, 'key', key);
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
      session.meta = null;
      session.latest = null;
      session._q = [];
      session._qLen = 0;
      session._metaBuf = null;
      session.bridgeErr = '';
      const b = spawn(this.bridgePath, ['extract', addr, String(prof.fps)], { stdio: ['ignore', 'pipe', 'pipe'] });
      session.bridge = b;
      for (const s of [b.stdout, b.stderr]) s?.on('error', () => {});
      b.stdout.on('data', onBridgeData);
      b.stderr.on('data', (d) => {
        if (!d.length) return;
        if (!session.meta) {
          session.bridgeErr += String(d);
        } else {
          feed('A', d);
        }
      });
      b.on('error', (e) => {
        if (session.stopped || session.bridge !== b) return;
        this.logger.warn?.('[omt-source] bridge: ' + e.message);
        scheduleBridge();
      });
      b.on('exit', (code) => {
        if (session.stopped || session.bridge !== b) return;
        this.logger.warn?.(`[omt-source] bridge saiu (${code}); reconectando`);
        if (!session.meta && session.bridgeErr.trim()) {
          metaPromise.reject(new Error('Falha no OMT: ' + session.bridgeErr.trim().slice(-300)));
          return;
        }
        scheduleBridge();
      });
    };

    spawnBridge();
    session.watchdog = setInterval(() => {
      if (session.stopped || !session.meta) return;
      if (Date.now() - (session.lastVideoAt || 0) > 6000) {
        session.lastVideoAt = Date.now();
        this.logger.warn?.('[omt-source] sem quadros de vídeo; reabrindo receiver OMT', 'key', key);
        if (session.bridge) {
          try { session.bridge.kill(); } catch {}
        }
      }
    }, 2000);

    try {
      await waitMeta;
    } catch (e) {
      await this.stop(key);
      throw e;
    }

    return { key, name: src.name, omtAddress: addr, omtName: label, live: !!session.meta, profile: prof.id };
  }

  async stop(key) {
    const s = this.sessions.get(key);
    if (!s) {
      try { await this.ingest?.removeSource(key, { force: true }); } catch {}
      return false;
    }
    if (s.stopped) return false;
    s.stopped = true;
    this.sessions.delete(key);
    if (s.bridgeTimer) clearTimeout(s.bridgeTimer);
    if (s.watchdog) { clearInterval(s.watchdog); s.watchdog = null; }
    if (s.pacer) clearInterval(s.pacer);
    setTimeout(() => { try { s.bridge?.kill(); } catch {} }, 150);
    try { s.ff?.stdin?.end(); } catch {}
    setTimeout(() => { try { s.ff?.kill('SIGKILL'); } catch {} }, 500);
    try { await this.ingest?.removeSource(key, { force: true }); } catch {}
    return true;
  }

  stopAll() {
    for (const key of [...this.sessions.keys()]) this.stop(key);
    this.pruneStale();
  }
}

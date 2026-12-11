// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Gerenciador de entradas AirPlay nativas (iPhone, iPad, Mac) usando castdeck-airplay.exe + MediaMTX.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { TARGET } from './platform.js';
import { SRT_PORT } from './ingest.js';

const MAX_AIRPLAY_SOURCES = 6;
const BASE_RTSP_PORT = 7100;
const BASE_MEDIA_UDP_PORT = 41100;

function findAirplayBinary(root, binDir) {
  const sfx = process.platform === 'win32' ? '.exe' : '';
  const name = `castdeck-airplay${sfx}`;
  const candidates = [
    binDir && path.join(binDir, name),
    root && path.join(root, 'build', 'vendor', TARGET, name),
    root && path.join(root, 'native', 'airplay-bridge', 'target', 'release', name),
    path.join(path.dirname(process.execPath), name),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {}
  }
  return null;
}

function makeDeviceMac() {
  const b = crypto.randomBytes(4);
  return `02:CD:${b[0].toString(16).padStart(2, '0').toUpperCase()}:${b[1].toString(16).padStart(2, '0').toUpperCase()}:${b[2].toString(16).padStart(2, '0').toUpperCase()}:${b[3].toString(16).padStart(2, '0').toUpperCase()}`;
}

export class AirPlayManager {
  constructor({ ingest, store, ffmpegInfo, root, binDir, logger = console } = {}) {
    this.ingest = ingest;
    this.store = store;
    this.ffmpegInfo = ffmpegInfo;
    this.root = root;
    this.binDir = binDir;
    this.logger = logger;
    this.binaryPath = findAirplayBinary(root, binDir);
    this.runtimes = new Map(); // ingestKey -> runtime
  }

  get ffmpegPath() {
    return this.ffmpegInfo?.path || 'ffmpeg';
  }

  check() {
    if (!this.binaryPath) this.binaryPath = findAirplayBinary(this.root, this.binDir);
    if (!this.binaryPath) return { ok: false, error: 'Binário castdeck-airplay não encontrado.' };
    try {
      const r = spawnSync(this.binaryPath, ['--check'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
      if (r.status === 0 && r.stdout) {
        const parsed = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
        return { ok: !!parsed.ok, binaryPath: this.binaryPath, ...parsed };
      }
      return { ok: false, binaryPath: this.binaryPath, error: r.stderr || 'Falha ao validar bridge AirPlay.' };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  cfg() {
    const s = this.store.getSettings();
    const ap = s.airplay && typeof s.airplay === 'object' ? s.airplay : {};
    const list = Array.isArray(ap.sources) ? ap.sources : [];
    return {
      sources: list.filter((x) => x && typeof x.key === 'string' && x.name),
    };
  }

  saveCfg(sources) {
    const s = this.store.getSettings();
    s.airplay = { sources };
    this.store.save();
  }

  nextFreeSlotIndex(sources) {
    const used = new Set(sources.map((s) => Number(s.slot)).filter(Number.isInteger));
    let slot = 0;
    while (used.has(slot)) slot++;
    return slot;
  }

  ensureIngestEntry(src) {
    if (!this.ingest) return null;
    const ingCfg = this.ingest.cfg();
    const existing = ingCfg.sources.find((x) => x.key === src.ingestKey);
    if (existing) {
      if (existing.name !== src.name) {
        this.ingest.renameSource(src.ingestKey, src.name);
      }
      return existing;
    }
    const added = this.ingest.addSource(src.name, { api: true, kind: 'airplay', studioId: src.studioId || '' });
    src.ingestKey = added.key;
    return added;
  }

  info() {
    if (!this.binaryPath) this.binaryPath = findAirplayBinary(this.root, this.binDir);
    const { sources } = this.cfg();
    const ingInfo = this.ingest?.info?.();
    const ingMap = new Map((ingInfo?.sources || []).map((s) => [s.key, s]));

    return {
      available: !!this.binaryPath && !!this.ingest?.available?.(),
      binaryPath: this.binaryPath,
      maxSources: MAX_AIRPLAY_SOURCES,
      sources: sources.map((src) => {
        const rt = this.runtimes.get(src.key);
        const ing = src.ingestKey ? ingMap.get(src.ingestKey) : null;
        return {
          key: src.key,
          ingestKey: src.ingestKey || null,
          name: src.name,
          hasPassword: !!src.password,
          password: src.password || '',
          deviceId: src.deviceId,
          port: BASE_RTSP_PORT + (Number(src.slot) || 0) * 10,
          enabled: !!rt && !rt.stopping,
          state: rt ? rt.state : 'off',
          error: rt?.error || null,
          live: !!ing?.live,
          play: ing?.play || null,
          kbps: ing?.kbps || 0,
        };
      }),
    };
  }

  async addSource({ name, password = '', studioId = '', autoStart = true } = {}) {
    const { sources } = this.cfg();
    if (sources.length >= MAX_AIRPLAY_SOURCES) {
      throw new Error(`Limite de ${MAX_AIRPLAY_SOURCES} entradas AirPlay simultâneas atingido.`);
    }
    const cleanName = String(name || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 40)
      || `CastDeck AirPlay ${sources.length + 1}`;
    if (sources.some((s) => s.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`Já existe uma entrada AirPlay com o nome "${cleanName}".`);
    }
    const slot = this.nextFreeSlotIndex(sources);
    const key = 'ap-' + crypto.randomBytes(3).toString('hex');
    const src = {
      key,
      name: cleanName,
      password: String(password || '').trim().slice(0, 32),
      deviceId: makeDeviceMac(),
      slot,
      studioId: String(studioId || ''),
      ingestKey: null,
      enabled: !!autoStart,
    };
    const ing = this.ensureIngestEntry(src);
    if (ing) src.ingestKey = ing.key;
    const next = [...sources, src];
    this.saveCfg(next);
    if (autoStart) {
      await this.startSource(src.key).catch((err) => {
        this.logger.warn?.('[airplay] falha ao iniciar entrada:', err.message);
      });
    }
    return { ok: true, key: src.key, ingestKey: src.ingestKey, info: this.info() };
  }

  async updateSource(key, { name, password } = {}) {
    const { sources } = this.cfg();
    const idx = sources.findIndex((s) => s.key === key);
    if (idx < 0) return null;
    const cur = { ...sources[idx] };
    if (typeof name === 'string' && name.trim()) {
      const cleanName = name.trim().slice(0, 40);
      if (sources.some((s, i) => i !== idx && s.name.toLowerCase() === cleanName.toLowerCase())) {
        throw new Error(`Já existe outra entrada AirPlay com o nome "${cleanName}".`);
      }
      cur.name = cleanName;
      if (cur.ingestKey && this.ingest) this.ingest.renameSource(cur.ingestKey, cleanName);
    }
    if (password !== undefined) {
      cur.password = String(password || '').trim().slice(0, 32);
    }
    sources[idx] = cur;
    this.saveCfg(sources);
    if (this.runtimes.has(key)) {
      await this.stopSource(key);
      await this.startSource(key);
    }
    return { ok: true, info: this.info() };
  }

  async removeSource(key) {
    await this.stopSource(key);
    const { sources } = this.cfg();
    const target = sources.find((s) => s.key === key);
    if (!target) return false;
    this.saveCfg(sources.filter((s) => s.key !== key));
    if (target.ingestKey && this.ingest) {
      await this.ingest.removeSource(target.ingestKey, { force: true }).catch(() => {});
    }
    return true;
  }

  async startSource(key) {
    if (!this.binaryPath) this.binaryPath = findAirplayBinary(this.root, this.binDir);
    if (!this.binaryPath) throw new Error('Bridge nativo AirPlay (castdeck-airplay) não encontrado.');
    if (!this.ingest) throw new Error('Receptor interno (MediaMTX) não está disponível.');

    const { sources } = this.cfg();
    const idx = sources.findIndex((s) => s.key === key);
    if (idx < 0) throw new Error('Entrada AirPlay não encontrada.');
    const src = { ...sources[idx] };

    if (this.runtimes.has(key)) {
      if (this.runtimes.get(key)?.state === 'error') {
        await this.stopSource(key);
      } else {
        return this.info();
      }
    }

    await this.ingest.setEnabled(true);
    const ing = this.ensureIngestEntry(src);
    if (ing) src.ingestKey = ing.key;
    src.enabled = true;
    sources[idx] = src;
    this.saveCfg(sources);

    const slot = Number(src.slot) || idx;
    const rtspPort = BASE_RTSP_PORT + slot * 10;
    const videoPort = BASE_MEDIA_UDP_PORT + slot * 10;
    const audioPort = BASE_MEDIA_UDP_PORT + slot * 10 + 2;
    const sdpPath = path.join(os.tmpdir(), `castdeck-ap-${key}.sdp`);
    const sdpText = [
      'v=0',
      'o=- 0 0 IN IP4 127.0.0.1',
      `s=${src.name}`,
      'c=IN IP4 127.0.0.1',
      't=0 0',
      `m=audio ${audioPort} RTP/AVP 96`,
      'a=rtpmap:96 mpeg4-generic/44100/2',
      'a=fmtp:96 streamtype=5;profile-level-id=1;mode=AAC-hbr;sizelength=13;indexlength=3;indexdeltalength=3;constantDuration=480;config=F8E85000',
      '',
    ].join('\r\n');
    fs.writeFileSync(sdpPath, sdpText, 'utf8');

    const rt = {
      key,
      ingestKey: src.ingestKey,
      rtspPort,
      videoPort,
      audioPort,
      sdpPath,
      proc: null,
      ff: null,
      state: 'starting',
      error: null,
      hasAudio: false,
      stopping: false,
      spawnTimer: null,
    };
    this.runtimes.set(key, rt);

    const spawnFfmpeg = () => {
      if (rt.stopping || !this.runtimes.has(key)) return;
      if (rt.ff) {
        const old = rt.ff;
        rt.ff = null;
        try { old.kill('SIGKILL'); } catch {}
      }
      const srtOut = `srt://127.0.0.1:${SRT_PORT}?streamid=publish:${src.ingestKey}`;
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostats',
        '-fflags', '+nobuffer+genpts', '-flags', 'low_delay',
        '-f', 'h264', '-framerate', '30',
        '-i', `udp://127.0.0.1:${videoPort}?overrun_nonfatal=1&fifo_size=5000000`,
      ];
      if (rt.hasAudio) {
        args.push(
          '-protocol_whitelist', 'file,rtp,udp',
          '-f', 'sdp', '-i', sdpPath,
        );
      } else {
        args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
      }
      args.push(
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2',
        '-f', 'mpegts', '-flush_packets', '1',
        srtOut,
      );
      const ff = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      rt.ff = ff;
      ff.stderr?.on('data', (d) => {
        const s = String(d).trim();
        if (s) this.logger.warn?.(`[airplay-ffmpeg ${src.name}] ` + s.slice(-240));
      });
      ff.on('exit', () => {
        if (rt.ff === ff) rt.ff = null;
      });
    };

    const bridgeArgs = [
      '--name', src.name,
      '--port', String(rtspPort),
      '--device-id', src.deviceId,
      '--video-udp', `127.0.0.1:${videoPort}`,
      '--audio-udp', `127.0.0.1:${audioPort}`,
    ];
    if (src.password) bridgeArgs.push('--password', src.password);

    const proc = spawn(this.binaryPath, bridgeArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    rt.proc = proc;

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      let ev;
      try { ev = JSON.parse(line); } catch { return; }
      if (ev.event === 'listening') {
        rt.state = 'listening';
        rt.error = null;
      } else if (ev.event === 'connected' || ev.event === 'video_open') {
        rt.state = 'connected';
        if (!rt.ff && !rt.spawnTimer) {
          rt.spawnTimer = setTimeout(() => {
            rt.spawnTimer = null;
            spawnFfmpeg();
          }, 260);
        }
      } else if (ev.event === 'audio_open') {
        const hadAudio = rt.hasAudio;
        rt.hasAudio = ev.codec === 'aac-eld';
        if (rt.hasAudio && !hadAudio && rt.ff) {
          spawnFfmpeg();
        }
      } else if (ev.event === 'video_close') {
        rt.state = 'listening';
        rt.hasAudio = false;
        if (rt.spawnTimer) { clearTimeout(rt.spawnTimer); rt.spawnTimer = null; }
        if (rt.ff) {
          const old = rt.ff;
          rt.ff = null;
          try { old.kill('SIGKILL'); } catch {}
        }
      } else if (ev.event === 'error') {
        rt.state = 'error';
        rt.error = ev.message || 'Erro no bridge AirPlay';
      }
    });

    proc.stderr?.on('data', (d) => {
      const s = String(d).trim();
      if (s) this.logger.warn?.(`[airplay ${src.name}] ` + s.slice(-240));
    });

    proc.on('exit', (code) => {
      try { rl.close(); } catch {}
      if (rt.spawnTimer) { clearTimeout(rt.spawnTimer); rt.spawnTimer = null; }
      if (rt.ff) {
        try { rt.ff.kill('SIGKILL'); } catch {}
        rt.ff = null;
      }
      if (!rt.stopping && code !== 0 && !rt.error) {
        rt.state = 'error';
        rt.error = `Bridge AirPlay encerrou (${code}).`;
      }
      if (rt.stopping) this.runtimes.delete(key);
    });

    // Aguarda breve instante pelo evento listening (ou erro imediato de porta)
    await new Promise((resolve) => {
      const start = Date.now();
      const poll = () => {
        if (rt.state === 'listening' || rt.state === 'connected' || rt.state === 'error' || Date.now() - start > 1500) {
          return resolve();
        }
        setTimeout(poll, 50);
      };
      poll();
    });

    return this.info();
  }

  async stopSource(key) {
    const rt = this.runtimes.get(key);
    if (!rt) return;
    rt.stopping = true;
    if (rt.spawnTimer) { clearTimeout(rt.spawnTimer); rt.spawnTimer = null; }
    if (rt.ff) {
      try { rt.ff.kill('SIGKILL'); } catch {}
      rt.ff = null;
    }
    if (rt.proc) {
      try { rt.proc.stdin?.write('quit\n'); } catch {}
      await new Promise((r) => setTimeout(r, 120));
      try { rt.proc.kill('SIGKILL'); } catch {}
      rt.proc = null;
    }
    try { fs.unlinkSync(rt.sdpPath); } catch {}
    this.runtimes.delete(key);

    const { sources } = this.cfg();
    const idx = sources.findIndex((s) => s.key === key);
    if (idx >= 0) {
      sources[idx] = { ...sources[idx], enabled: false };
      this.saveCfg(sources);
    }
  }

  async stopAll() {
    for (const key of [...this.runtimes.keys()]) {
      await this.stopSource(key).catch(() => {});
    }
  }
}

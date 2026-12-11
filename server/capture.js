// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Captura DirectShow no servidor para placas SDI/HDMI (Blackmagic DeckLink, UltraStudio,
// Intensity e similares). O Chromium/Media Foundation esconde filtros DeckLink e força
// "Blackmagic WDM Capture" em 720x486 (por não reconhecer MEDIASUBTYPE_HDYC), gerando tela preta.
// Este módulo abre o dispositivo direto via FFmpeg DirectShow, detecta o modo com sinal e
// envia os quadros JPEG pelo WebSocket local `/capture-ws`.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { probeDeckLinkDevices, statusForDevice, reorderCandidatesForMode, describeDeckLinkStatus, decklinkFps } from './decklink.js';

export const BLACKMAGIC_RE = /blackmagic|decklink|ultrastudio|intensity|wdm capture|wm capture/i;
const JPEG_SOI = Buffer.from([0xff, 0xd8]);
const JPEG_EOI = Buffer.from([0xff, 0xd9]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function killTree(child) {
  if (!child?.pid) return;
  try { child.kill('SIGKILL'); } catch {}
  try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 1500 }); } catch {}
}

const STANDARD_HD_MODES = [
  { mode: '1080p59.94', label: '1080p 59.94 fps',   width: 1920, height: 1080, fps: 59.94 },
  { mode: '1080p29.97', label: '1080p/i 29.97 fps', width: 1920, height: 1080, fps: 29.97 },
  { mode: '1080p60',    label: '1080p 60 fps',      width: 1920, height: 1080, fps: 60 },
  { mode: '1080p30',    label: '1080p 30 fps',      width: 1920, height: 1080, fps: 30 },
  { mode: '720p59.94',  label: '720p 59.94 fps',    width: 1280, height: 720,  fps: 59.94 },
  { mode: '720p60',     label: '720p 60 fps',       width: 1280, height: 720,  fps: 60 },
  { mode: '1080p50',    label: '1080p 50 fps',      width: 1920, height: 1080, fps: 50 },
  { mode: '1080p25',    label: '1080p/i 25 fps',    width: 1920, height: 1080, fps: 25 },
  { mode: '1080p23.98', label: '1080p 23.98 fps',   width: 1920, height: 1080, fps: 23.976 },
  { mode: '1080p24',    label: '1080p 24 fps',      width: 1920, height: 1080, fps: 24 },
  { mode: '720p50',     label: '720p 50 fps',       width: 1280, height: 720,  fps: 50 },
];

const STANDARD_MODES = [
  ...STANDARD_HD_MODES,
  { mode: '486i29.97', label: 'NTSC 720×486', width: 720, height: 486, fps: 29.97 },
  { mode: '576i25',    label: 'PAL 720×576',  width: 720, height: 576, fps: 25 },
];

export function fpsToDshowRational(fps) {
  const n = Number(fps);
  if (!Number.isFinite(n) || n <= 0) return '30';
  if (Math.abs(n - 60) < 0.02) return '60';
  if (Math.abs(n - 59.94) <= 0.04) return '10000000/166833';
  if (Math.abs(n - 50) < 0.05) return '50';
  if (Math.abs(n - 30) < 0.01) return '30';
  if (Math.abs(n - 29.97) <= 0.02) return '10000000/333667';
  if (Math.abs(n - 25) < 0.05) return '25';
  if (Math.abs(n - 24) < 0.01) return '24';
  if (Math.abs(n - 23.976) <= 0.015) return '10000000/417083';
  return String(Math.round(n * 100) / 100);
}

export function parseModeString(modeStr, fallbackQuality = '1080') {
  const s = String(modeStr || '').trim();
  if (!s || s === 'auto') return null;
  const std = STANDARD_MODES.find((m) => m.mode.toLowerCase() === s.toLowerCase());
  if (std) return { ...std };
  const m = /^(\d{3,4})[x×](\d{3,4})(?:@([\d.]+))?$/i.exec(s);
  if (m) {
    return {
      mode: s,
      width: Number(m[1]),
      height: Number(m[2]),
      fps: Number(m[3]) || 30,
    };
  }
  if (/^\d+p[\d.]+$/i.test(s)) {
    const [, hp, fp] = /^(\d+)p([\d.]+)$/i.exec(s);
    const height = Number(hp);
    const width = height === 1080 ? 1920 : height === 720 ? 1280 : height === 480 ? 854 : 1920;
    return { mode: s, width, height, fps: Number(fp) || 30 };
  }
  if (fallbackQuality === '480') return { mode: '480p30', width: 854, height: 480, fps: 30 };
  if (fallbackQuality === '720') return { mode: '720p30', width: 1280, height: 720, fps: 30 };
  return { mode: '1080p30', width: 1920, height: 1080, fps: 30 };
}

function normalizeAudioName(name = '') {
  return String(name)
    .toLowerCase()
    .replace(/video/g, 'audio')
    .replace(/\s+/g, ' ')
    .trim();
}

function pairAudioDevice(videoName, audioDevices) {
  if (!audioDevices.length) return '';
  const target = normalizeAudioName(videoName);
  const exact = audioDevices.find((a) => normalizeAudioName(a.name) === target);
  if (exact) return exact.name;
  const num = /\((\d+)\)\s*$/.exec(videoName)?.[1] || '';
  if (num) {
    const byNum = audioDevices.find((a) => BLACKMAGIC_RE.test(a.name) && a.name.includes(`(${num})`));
    if (byNum) return byNum.name;
  }
  if (BLACKMAGIC_RE.test(videoName)) {
    const bm = audioDevices.find((a) => BLACKMAGIC_RE.test(a.name));
    if (bm) return bm.name;
  }
  return '';
}

function analyzeUyvySignal(buf) {
  if (!buf || buf.length < 32) return { ok: false, hasSignal: false };
  const totalPixels = Math.floor(buf.length / 4);
  const step = Math.max(1, Math.floor(totalPixels / 512)) * 4;
  let minY = 255;
  let maxY = 0;
  let maxChromaDev = 0;
  for (let i = 0; i + 3 < buf.length; i += step) {
    const u = buf[i];
    const y0 = buf[i + 1];
    const v = buf[i + 2];
    const y1 = buf[i + 3];
    if (y0 < minY) minY = y0;
    if (y1 < minY) minY = y1;
    if (y0 > maxY) maxY = y0;
    if (y1 > maxY) maxY = y1;
    const devU = Math.abs(u - 128);
    const devV = Math.abs(v - 128);
    if (devU > maxChromaDev) maxChromaDev = devU;
    if (devV > maxChromaDev) maxChromaDev = devV;
  }
  const hasSignal = (maxY - minY > 8) || maxY > 24 || maxChromaDev > 6;
  return { ok: true, hasSignal, minY, maxY, maxChromaDev };
}

function dshowInputArgs(devObj) {
  const rawName = typeof devObj === 'string' ? devObj : (devObj?.rawName || devObj?.name || '');
  const deviceNumber = typeof devObj === 'object' ? (devObj?.deviceNumber | 0) : 0;
  const altName = typeof devObj === 'object' ? (devObj?.altName || '') : '';
  if (deviceNumber > 0 && altName) return ['-i', `video=${altName}`];
  if (deviceNumber > 0) return ['-video_device_number', String(deviceNumber), '-i', `video=${rawName}`];
  return ['-i', `video=${rawName}`];
}

function isFatalDshowError(text = '') {
  return /could not find|error opening input|could not run graph|i\/o error|device not found|cannot open|failed to set/i.test(text);
}

export class CaptureServer {
  constructor({ ffmpegPath = 'ffmpeg', logger = console, probePath = '' } = {}) {
    this._getFfmpegPath = typeof ffmpegPath === 'function' ? ffmpegPath : () => ffmpegPath || 'ffmpeg';
    this._getProbePath = typeof probePath === 'function' ? probePath : () => probePath || '';
    this._decklinkCache = { at: 0, devices: [] };
    this.logger = logger;
    this._devCache = { devices: [], audioDevices: [], at: 0 };
    this._modesCache = new Map(); // deviceKey -> { modes, at }
    this._detectedCache = new Map(); // deviceKey -> { deviceObj, width, height, fps, mode, pixelFormat, vcodec, at }
    this._resolving = new Map(); // requestedDevice|mode|quality -> Promise
    this.sessions = new Map(); // sessionKey -> session
  }

  get ffmpegPath() {
    return this._getFfmpegPath() || 'ffmpeg';
  }

  get probePath() {
    return this._getProbePath() || '';
  }

  get capturePath() {
    const p = this.probePath;
    return p ? p.replace(/castdeck-decklink-probe\.exe$/i, 'castdeck-decklink-capture.exe') : '';
  }

  nativeDeckLinkDevices({ refresh = false } = {}) {
    return probeDeckLinkDevices({ probePath: this.probePath, logger: this.logger, refresh })
      .map((d, i) => ({
        name: `${d.display || d.model || 'DeckLink'} ${i + 1}`,
        rawName: `${d.display || d.model || 'DeckLink'} ${i + 1}`,
        deviceNumber: i,
        altName: '',
        isBlackmagic: true,
        native: true,
        nativeIndex: i,
        pairedAudio: '',
      }));
  }

  nativeDeviceFor(requestedDevice) {
    const req = String(requestedDevice || '').trim().toLowerCase();
    if (!req) return null;
    const m = /^decklink:(\d+)$/i.exec(req);
    if (m) {
      const list = this.nativeDeckLinkDevices({ refresh: true });
      return list[Number(m[1])] || null;
    }
    return this.nativeDeckLinkDevices().find((d) => d.name.toLowerCase() === req || d.rawName.toLowerCase() === req) || null;
  }

  listDevices({ refresh = false } = {}) {
    if (process.platform !== 'win32') return { devices: [], audioDevices: [] };
    if (!refresh && this._devCache.at && Date.now() - this._devCache.at < 8000) {
      return { devices: this._devCache.devices, audioDevices: this._devCache.audioDevices };
    }
    const r = spawnSync(this.ffmpegPath, ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'], {
      encoding: 'utf8',
      timeout: 6000,
      windowsHide: true,
    });
    const text = String(r.stderr || '') + '\n' + String(r.stdout || '');
    const rawVideos = [];
    const rawAudios = [];
    let lastEntry = null;
    for (const rawLine of text.split(/\r?\n/)) {
      const altMatch = /Alternative name\s+"([^"]+)"/i.exec(rawLine);
      if (altMatch && lastEntry) {
        lastEntry.altName = altMatch[1];
        lastEntry = null;
        continue;
      }
      const devMatch = /"([^"]+)"\s+\((video|audio)\)\s*$/i.exec(rawLine.trim());
      if (!devMatch) continue;
      const entry = {
        rawName: devMatch[1],
        name: devMatch[1],
        kind: devMatch[2].toLowerCase(),
        altName: '',
        deviceNumber: 0,
        isBlackmagic: BLACKMAGIC_RE.test(devMatch[1]),
      };
      if (entry.kind === 'video') rawVideos.push(entry);
      else rawAudios.push(entry);
      lastEntry = entry;
    }

    const vCounts = new Map();
    for (const v of rawVideos) {
      const k = v.rawName.toLowerCase();
      const idx = vCounts.get(k) || 0;
      vCounts.set(k, idx + 1);
      v.deviceNumber = idx;
      if (idx > 0 && !/\(\d+\)\s*$/.test(v.rawName)) {
        v.name = `${v.rawName} (${idx + 1})`;
      }
    }

    const aCounts = new Map();
    for (const a of rawAudios) {
      const k = a.rawName.toLowerCase();
      const idx = aCounts.get(k) || 0;
      aCounts.set(k, idx + 1);
      a.deviceNumber = idx;
      if (idx > 0 && !/\(\d+\)\s*$/.test(a.rawName)) {
        a.name = `${a.rawName} (${idx + 1})`;
      }
    }

    for (const v of rawVideos) {
      v.pairedAudio = pairAudioDevice(v.name, rawAudios);
    }
    const bmAudio = rawAudios.filter((a) => BLACKMAGIC_RE.test(a.name || ''));
    const nativeDevices = this.nativeDeckLinkDevices();
    nativeDevices.forEach((d, i) => {
      d.pairedAudio = bmAudio[i]?.name || bmAudio[0]?.name || '';
    });
    for (const d of nativeDevices) {
      if (!rawVideos.some((v) => v.name.toLowerCase() === d.name.toLowerCase())) rawVideos.push(d);
    }
    this._devCache = { devices: rawVideos, audioDevices: rawAudios, at: Date.now() };
    return { devices: rawVideos, audioDevices: rawAudios };
  }

  listModes(deviceOrName, { refresh = false } = {}) {
    if (process.platform !== 'win32' || !deviceOrName) return [];
    const devObj = typeof deviceOrName === 'string'
      ? (this.candidateDeviceObjects(deviceOrName).find((d) => d.name === deviceOrName || d.rawName === deviceOrName)
        || { name: deviceOrName, rawName: deviceOrName, deviceNumber: 0, altName: '', isBlackmagic: BLACKMAGIC_RE.test(deviceOrName) })
      : deviceOrName;
    const cacheKey = devObj.altName || `${devObj.rawName}#${devObj.deviceNumber | 0}`;
    const cached = this._modesCache.get(cacheKey);
    if (!refresh && cached && Date.now() - cached.at < 30000) return cached.modes;
    const r = spawnSync(
      this.ffmpegPath,
      ['-hide_banner', '-list_options', 'true', '-f', 'dshow', ...dshowInputArgs(devObj)],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
    );
    const text = String(r.stderr || '') + '\n' + String(r.stdout || '');
    const out = [];
    const seen = new Set();
    const re = /(?:pixel_format=([a-z0-9_]+)|vcodec=([a-z0-9_]+)|unknown compression type \([^)]+\))\s+min s=(\d+)x(\d+)\s+fps=([\d.]+)\s+max s=(\d+)x(\d+)\s+fps=([\d.]+)/gi;
    let m;
    while ((m = re.exec(text))) {
      let pixelFormat = m[1] ? m[1].toLowerCase() : '';
      let vcodec = m[2] ? m[2].toLowerCase() : '';
      // Nunca forçar -vcodec rawvideo/v210/r210 nem -pixel_format em placas Blackmagic:
      // nos modos HD o FFmpeg DirectShow precisa negociar MEDIASUBTYPE_HDYC nativamente.
      if (devObj.isBlackmagic || /^(rawvideo|v210|r210|hdyc)$/i.test(vcodec)) {
        pixelFormat = '';
        vcodec = '';
      }
      const maxW = Number(m[6]);
      const maxH = Number(m[7]);
      const minFps = Number(m[5]);
      const maxFps = Number(m[8]);
      const fps = Number.isFinite(maxFps) ? maxFps : minFps;
      const key = `${maxW}x${maxH}@${fps}|${pixelFormat}|${vcodec}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ width: maxW, height: maxH, fps, minFps, pixelFormat, vcodec });
    }
    this._modesCache.set(cacheKey, { modes: out, at: Date.now() });
    return out;
  }

  candidateDeviceObjects(requestedDevice) {
    const clean = String(requestedDevice || '')
      .replace(/^dshow:/i, '')
      .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '')
      .trim();
    if (!clean) return [];
    const { devices } = this.listDevices();
    const lower = clean.toLowerCase();
    const matched = devices.find((d) => d.name.toLowerCase() === lower)
      || devices.find((d) => d.rawName.toLowerCase() === lower)
      || devices.find((d) => lower.startsWith(d.name.toLowerCase()) || d.name.toLowerCase().startsWith(lower));
    const idxMatch = /\((\d+)\)\s*$/.exec(matched?.name || clean);
    const reqNum = idxMatch ? idxMatch[1] : '';
    const isBmReq = BLACKMAGIC_RE.test(clean) || !!matched?.isBlackmagic;

    const out = [];
    const seenKeys = new Set();
    const pushDev = (d) => {
      if (!d) return;
      const k = d.altName || `${(d.rawName || d.name).toLowerCase()}#${d.deviceNumber | 0}`;
      if (seenKeys.has(k)) return;
      seenKeys.add(k);
      out.push(d);
    };

    if (isBmReq) {
      // 1) Prioriza "DeckLink Video Capture" (filtro DirectShow 64-bit nativo, sem pin WDM preso ao Media Foundation).
      if (/blackmagic wdm capture/i.test(matched?.name || clean)) {
        const pairedDeck = reqNum
          ? (devices.find((d) => new RegExp(`^DeckLink Video Capture \\(${reqNum}\\)$`, 'i').test(d.name))
            || devices.find((d) => /decklink video capture/i.test(d.name) && (d.deviceNumber | 0) === Number(reqNum) - 1))
          : (devices.find((d) => /^DeckLink Video Capture$/i.test(d.name))
            || devices.find((d) => /^DeckLink Video Capture \(1\)$/i.test(d.name)));
        pushDev(pairedDeck);
      }
      // 2) O próprio dispositivo selecionado pelo usuário.
      pushDev(matched || {
        name: clean,
        rawName: clean.replace(/\s+\(\d+\)\s*$/, ''),
        deviceNumber: reqNum ? Math.max(0, Number(reqNum) - 1) : 0,
        altName: '',
        isBlackmagic: true,
      });
      // 3) Demais filtros DeckLink e Blackmagic na máquina (caso a porta selecionada não corresponda ao índice físico).
      for (const d of devices) {
        if (/decklink video capture/i.test(d.name)) pushDev(d);
      }
      for (const d of devices) {
        if (d.isBlackmagic) pushDev(d);
      }
      return out;
    }

    pushDev(matched || { name: clean, rawName: clean, deviceNumber: 0, altName: '', isBlackmagic: false });
    return out;
  }

  // Compatibilidade com testes unitários: retorna lista de nomes candidatos na ordem de prioridade.
  candidateDevices(requestedDevice) {
    return this.candidateDeviceObjects(requestedDevice).map((d) => d.name);
  }

  async probeCandidate(devObj, cand, timeoutMs = 800) {
    return new Promise((resolve) => {
      const w = cand.width;
      const h = cand.height;
      const rational = fpsToDshowRational(cand.fps);
      const expected = w * h * 2;
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostats',
        '-f', 'dshow', '-rtbufsize', '64M',
        '-video_size', `${w}x${h}`,
        '-framerate', rational,
        ...(cand.pixelFormat && !devObj.isBlackmagic ? ['-pixel_format', cand.pixelFormat] : []),
        ...(cand.vcodec && !devObj.isBlackmagic && !/^(rawvideo|v210|r210)$/i.test(cand.vcodec) ? ['-vcodec', cand.vcodec] : []),
        ...dshowInputArgs(devObj),
        '-frames:v', '2',
        '-vf', 'format=uyvy422',
        '-f', 'rawvideo', '-pix_fmt', 'uyvy422',
        'pipe:1',
      ];
      const p = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      const chunks = [];
      let bytes = 0;
      let errText = '';
      let resultReady = null;
      let resolved = false;
      let killTimer = null;

      const finalize = async (res) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timeoutTimer);
        if (killTimer) clearTimeout(killTimer);
        // Pausa curta após encerramento real do ffmpeg para o driver DirectShow liberar o lock no kernel.
        await sleep(120);
        resolve(res);
      };

      const stopChild = (res) => {
        if (resultReady) return;
        resultReady = res;
        clearTimeout(timeoutTimer);
        killTree(p);
        killTimer = setTimeout(() => finalize(resultReady), 400);
      };

      const timeoutTimer = setTimeout(() => {
        stopChild({ ok: false, hasSignal: false, fatalOpen: isFatalDshowError(errText), error: errText.trim() || 'timeout' });
      }, timeoutMs);

      p.stdout.on('data', (d) => {
        if (resultReady) return;
        chunks.push(d);
        bytes += d.length;
        if (bytes >= expected) {
          const all = Buffer.concat(chunks);
          const frame = all.length >= expected * 2 ? all.subarray(expected, expected * 2) : all.subarray(0, expected);
          const stats = analyzeUyvySignal(frame);
          stopChild({ ok: true, ...stats });
        }
      });

      p.stderr.on('data', (d) => {
        const s = String(d);
        errText = errText.length < 300 ? errText + s : errText.slice(0, 200) + '\n' + (errText.slice(200) + s).slice(-250);
      });

      p.on('error', (e) => stopChild({ ok: false, hasSignal: false, fatalOpen: true, error: e.message }));

      p.on('close', () => {
        if (resultReady) {
          finalize(resultReady);
          return;
        }
        if (bytes >= expected) {
          const all = Buffer.concat(chunks);
          const stats = analyzeUyvySignal(all.subarray(0, expected));
          finalize({ ok: true, ...stats });
        } else {
          finalize({
            ok: false,
            hasSignal: false,
            fatalOpen: isFatalDshowError(errText),
            error: errText.trim() || 'no-frames',
          });
        }
      });
    });
  }

  buildCandidates(devObj, requestedMode = 'auto', quality = '1080') {
    const parsed = parseModeString(requestedMode, quality);
    const exposed = this.listModes(devObj);
    const matchFormat = (w, h, fps) => {
      if (devObj.isBlackmagic) return { pixelFormat: '', vcodec: '' };
      const m = exposed.find((x) => x.width === w && x.height === h && Math.abs(x.fps - fps) < 0.2);
      if (m) return { pixelFormat: m.pixelFormat, vcodec: m.vcodec };
      const byRes = exposed.find((x) => x.width === w && x.height === h && !x.vcodec);
      return byRes ? { pixelFormat: byRes.pixelFormat, vcodec: byRes.vcodec } : { pixelFormat: '', vcodec: '' };
    };
    if (parsed) {
      const fmt = matchFormat(parsed.width, parsed.height, parsed.fps);
      return [{ ...parsed, ...fmt }];
    }
    const order = [];
    const seen = new Set();
    const push = (m) => {
      const k = `${m.width}x${m.height}@${Math.round(m.fps * 100)}`;
      if (seen.has(k)) return;
      seen.add(k);
      const fmt = matchFormat(m.width, m.height, m.fps);
      order.push({
        mode: m.mode || `${m.height}p${m.fps}`,
        width: m.width,
        height: m.height,
        fps: m.fps,
        pixelFormat: fmt.pixelFormat || '',
        vcodec: fmt.vcodec || '',
      });
    };
    const prefer720 = quality === '720';
    // Em detecção automática, testa somente modos HD (nunca derruba para 720x486 NTSC SD preto).
    const baseList = prefer720
      ? [...STANDARD_HD_MODES.filter((m) => m.height === 720), ...STANDARD_HD_MODES.filter((m) => m.height !== 720)]
      : STANDARD_HD_MODES;
    if (exposed.length) {
      for (const m of baseList) {
        const hit = exposed.find((e) => e.width === m.width && e.height === m.height && Math.abs(e.fps - m.fps) < 0.25);
        if (hit) push({ ...m });
      }
      for (const e of exposed) {
        if (e.width >= 1280) push(e);
      }
      if (!order.length) {
        for (const m of baseList) push(m);
      }
    } else {
      for (const m of baseList) push(m);
    }
    return order.slice(0, 10);
  }

  async resolveActiveMode(requestedDevice, requestedMode = 'auto', quality = '1080', { forceProbe = false } = {}) {
    const nativeDev = this.nativeDeviceFor(requestedDevice);
    if (nativeDev) {
      const native = { device: nativeDev.name, deviceObj: nativeDev, devCandidates: [nativeDev], width: 1920, height: 1080, fps: 30, mode: '1080p30', pixelFormat: '', vcodec: '', hasSignal: true, native: true, nativeIndex: nativeDev.nativeIndex };
      this.logger.log?.('[capture] nativo DeckLink: ' + nativeDev.name + ' (índice ' + nativeDev.nativeIndex + ')');
      return native;
    }
    const devCandidates = this.candidateDeviceObjects(requestedDevice);
    if (!devCandidates.length) throw new Error('Dispositivo de captura não informado.');
    const isBlackmagicDevice = devCandidates.some((d) => d.isBlackmagic) || BLACKMAGIC_RE.test(String(requestedDevice || ''));
    const probeDevices = isBlackmagicDevice ? probeDeckLinkDevices({ probePath: this.probePath, logger: this.logger }) : [];
    let decklinkStatus = isBlackmagicDevice ? statusForDevice(probeDevices, requestedDevice || devCandidates[0]?.name) : null;
    // Nesta DeckLink Duo 1a geracao o visl read-only fica falso com a placa ociosa.
    // Abre a entrada pelo SDK nativo (sem DirectShow) por ~1s e so aceita se chegar imagem real.
    if (decklinkStatus && !decklinkStatus.visl && Number(decklinkStatus.busy) === 0) {
      const detected = probeDeckLinkDevices({ probePath: this.probePath, logger: this.logger, refresh: true, detectFrames: true });
      const detectedStatus = statusForDevice(detected, requestedDevice || devCandidates[0]?.name);
      if (detectedStatus && (Number(detectedStatus.nonBlack) > 0 || Number(detectedStatus.formatChanges) > 0)) {
        this.logger.log?.('[capture] DeckLink sinal detectado por frames (' + Number(detectedStatus.nonBlack) + ' nonBlack, ' + Number(detectedStatus.formatChanges) + ' formatChanges)');
        decklinkStatus = { ...detectedStatus, visl: true, dvim: Number(detectedStatus.detectedDvim) || Number(detectedStatus.dvim) || 0, cvim: Number(detectedStatus.detectedCvim) || Number(detectedStatus.cvim) || 0 };
      } else {
        this.logger.warn?.('[capture] DeckLink abriu a entrada mas nao recebeu imagem (frames pretos)');
      }
    }
    if (decklinkStatus) {
      this.logger.log?.('[capture] DeckLink ' + describeDeckLinkStatus(decklinkStatus));
      if (Number(decklinkStatus.busy) !== 0) {
        throw new Error('DeckLink ocupado (BusyFlags 0x' + Number(decklinkStatus.busy).toString(16) + '). Feche outros apps de captura ou reinicie a placa.');
      }
      if (!decklinkStatus.visl) {
        throw new Error('DeckLink sem sinal na entrada selecionada. Verifique o cabo SDI/HDMI e o modo da fonte.');
      }
    }
    const explicit = parseModeString(requestedMode, quality);
    if (explicit) {
      const primary = devCandidates[0];
      const list = this.buildCandidates(primary, requestedMode, quality);
      return { device: primary.name, deviceObj: primary, devCandidates, ...list[0], hasSignal: true, decklinkStatus };
    }
    if (!forceProbe) {
      for (const dev of devCandidates) {
        const cacheKey = dev.altName || `${dev.rawName}#${dev.deviceNumber | 0}`;
        const cached = this._detectedCache.get(cacheKey);
        if (cached && Date.now() - cached.at < 20000) return { ...cached, devCandidates };
      }
    }

    const deadline = Date.now() + 8000;
    let firstFrameFallback = null;
    for (const dev of devCandidates) {
      if (Date.now() >= deadline) break;
      let candidates = reorderCandidatesForMode(this.buildCandidates(dev, 'auto', quality), decklinkStatus);
      const statusFps = decklinkFps(decklinkStatus);
      if (statusFps) {
        const exact = candidates.filter((m) => Math.abs(Number(m.fps) - statusFps) < 0.01);
        candidates = exact.length ? exact : candidates.slice(0, 1);
      }
      let fatalOpens = 0;
      for (const cand of candidates) {
        if (Date.now() >= deadline) break;
        const res = await this.probeCandidate(dev, cand, 750);
        if (res.ok && res.hasSignal) {
          const cacheKey = dev.altName || `${dev.rawName}#${dev.deviceNumber | 0}`;
          const hit = { device: dev.name, deviceObj: dev, devCandidates, ...cand, hasSignal: true, decklinkStatus, at: Date.now() };
          this._detectedCache.set(cacheKey, hit);
          this.logger.log?.(`[capture] sinal detectado em "${dev.name}": ${cand.width}x${cand.height}@${cand.fps}fps`);
          return hit;
        }
        if (res.ok && !firstFrameFallback) {
          firstFrameFallback = { device: dev.name, deviceObj: dev, devCandidates, ...cand, hasSignal: false, at: Date.now() };
        }
        if (res.fatalOpen) {
          fatalOpens++;
          if (fatalOpens >= 2) {
            this.logger.warn?.(`[capture] "${dev.name}" falhou ao abrir (${res.error}); tentando próximo dispositivo`);
            break;
          }
        }
      }
    }
    if (firstFrameFallback) {
      const cacheKey = firstFrameFallback.deviceObj.altName || `${firstFrameFallback.deviceObj.rawName}#${firstFrameFallback.deviceObj.deviceNumber | 0}`;
      this._detectedCache.set(cacheKey, firstFrameFallback);
      return firstFrameFallback;
    }
    const primary = devCandidates[0];
    const list = this.buildCandidates(primary, 'auto', quality);
    const def = list[0] || { mode: '1080p59.94', width: 1920, height: 1080, fps: 59.94, pixelFormat: '', vcodec: '' };
    return { device: primary.name, deviceObj: primary, devCandidates, ...def, hasSignal: false };
  }

  async startSession({ device, mode = 'auto', quality = '1080' }) {
    const clean = String(device || '').replace(/^dshow:/i, '').trim();
    const resolveKey = `${clean}|${mode}|${quality}`;
    let pending = this._resolving.get(resolveKey);
    if (!pending) {
      pending = this.resolveActiveMode(clean, mode, quality).finally(() => this._resolving.delete(resolveKey));
      this._resolving.set(resolveKey, pending);
    }
    const resolved = await pending;
    const key = `${resolved.device}|${resolved.width}x${resolved.height}@${resolved.fps}`;
    const existing = this.sessions.get(key);
    if (existing && !existing.stopped) {
      if (existing.closeTimer) {
        clearTimeout(existing.closeTimer);
        existing.closeTimer = null;
      }
      return existing;
    }

    const session = {
      key,
      requestedDevice: clean,
      device: resolved.device,
      deviceObj: resolved.deviceObj,
      devCandidates: Array.isArray(resolved.devCandidates) && resolved.devCandidates.length
        ? resolved.devCandidates
        : [resolved.deviceObj],
      devIndex: Array.isArray(resolved.devCandidates) && resolved.devCandidates.includes(resolved.deviceObj)
        ? resolved.devCandidates.indexOf(resolved.deviceObj)
        : 0,
      width: resolved.width,
      height: resolved.height,
      fps: resolved.fps,
      mode: resolved.mode,
      pixelFormat: resolved.pixelFormat || '',
      vcodec: resolved.vcodec || '',
      native: !!resolved.native,
      nativeIndex: resolved.nativeIndex | 0,
      audioSock: null,
      clients: new Set(),
      ff: null,
      stopped: false,
      closeTimer: null,
      retryTimer: null,
      lastFrame: null,
      frames: 0,
      triedBare: false,
      errHead: '',
      errTail: '',
    };
    this.sessions.set(key, session);

    const broadcastMeta = (ws) => {
      if (!ws || ws.readyState !== 1) return;
      try {
        ws.send(JSON.stringify({
          type: 'meta',
          device: session.device,
          width: session.width,
          height: session.height,
          fps: session.fps,
          mode: session.mode,
        }));
      } catch {}
    };

    const broadcastError = (msg) => {
      for (const ws of session.clients) {
        if (ws.readyState !== 1) continue;
        try { ws.send(JSON.stringify({ type: 'error', message: msg })); } catch {}
      }
    };

    const errSummary = () => {
      const a = session.errHead.trim();
      const b = session.errTail.trim();
      if (!a) return '';
      if (!b || a === b) return a;
      return `${a}\n${b}`;
    };

    const spawnStream = (useFormatOptions = true) => {
      if (session.stopped) return;
      if (session.native) {
        const helper = this.capturePath;
        if (!helper || !fs.existsSync(helper)) {
          broadcastError('Captura nativa DeckLink indisponível.');
          return;
        }
        const child = spawn(helper, ['--capture', '--device-index', String(session.nativeIndex), '--mode', 'hp30'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
        session.ff = child;
        let nbuf = Buffer.alloc(0);
        let nscan = 0;
        child.stdout.on('data', (chunk) => {
          if (session.stopped || session.ff !== child) return;
          nbuf = nbuf.length ? Buffer.concat([nbuf, chunk]) : chunk;
          while (true) {
            const soi = nbuf.indexOf(JPEG_SOI, 0);
            if (soi < 0) { nbuf = nbuf.length && nbuf[nbuf.length - 1] === 0xff ? nbuf.subarray(nbuf.length - 1) : Buffer.alloc(0); nscan = 0; break; }
            if (soi > 0) { nbuf = nbuf.subarray(soi); nscan = 0; }
            const eoi = nbuf.indexOf(JPEG_EOI, Math.max(2, nscan));
            if (eoi < 0) { nscan = Math.max(2, nbuf.length - 1); break; }
            const frame = nbuf.subarray(0, eoi + 2);
            nbuf = nbuf.subarray(eoi + 2);
            nscan = 0;
            session.lastFrame = frame;
            session.frames++;
            for (const ws of session.clients) {
              if (ws.readyState !== 1) continue;
              if (ws.bufferedAmount > 4 * 1024 * 1024) continue;
              try { ws.send(frame, { binary: true }); } catch {}
            }
          }
        });
        let audioLinked = false;
        child.stderr.on('data', (d) => {
          const s = String(d);
          if (session.errHead.length < 260) session.errHead = (session.errHead + s).slice(0, 260);
          else session.errTail = (session.errTail + s).slice(-260);
          const trimmed = s.trim();
          if (trimmed) this.logger.warn?.('[capture native "' + session.device + '"] ' + trimmed.slice(0, 350));
          const ap = /audio-port (\d+)/.exec(s);
          if (ap && !audioLinked) {
            audioLinked = true;
            const sock = net.connect(Number(ap[1]), '127.0.0.1');
            session.audioSock = sock;
            let abuf = Buffer.alloc(0);
            sock.on('data', (chunk) => {
              if (session.stopped || session.ff !== child) return;
              abuf = abuf.length ? Buffer.concat([abuf, chunk]) : chunk;
              while (abuf.length >= 4) {
                const n = abuf.readUInt32LE(0);
                if (abuf.length < 4 + n) break;
                const pcm = abuf.subarray(4, 4 + n);
                abuf = abuf.subarray(4 + n);
                const hdr = Buffer.allocUnsafe(8);
                hdr.write('CDAU', 0, 'ascii');
                hdr.writeUInt32LE(pcm.length, 4);
                const frame = Buffer.concat([hdr, pcm]);
                for (const ws of session.clients) {
                  if (ws.readyState !== 1 || ws.bufferedAmount > 4 * 1024 * 1024) continue;
                  try { ws.send(frame, { binary: true }); } catch {}
                }
              }
            });
            sock.on('error', () => {});
          }
        });
        child.on('error', (e) => { if (session.ff === child) broadcastError(e.message); });
        child.on('exit', (code) => {
          if (session.stopped || session.ff !== child) return;
          session.ff = null;
          if (!session.frames) broadcastError('Captura nativa DeckLink falhou (código ' + code + ')');
        });
        return;
      }
      const devObj = session.deviceObj;
      session.errHead = '';
      session.errTail = '';
      const args = [
        '-hide_banner', '-loglevel', 'error', '-nostats',
        '-f', 'dshow', '-rtbufsize', '128M',
      ];
      if (useFormatOptions) {
        if (session.width && session.height) args.push('-video_size', `${session.width}x${session.height}`);
        if (session.fps) args.push('-framerate', fpsToDshowRational(session.fps));
        if (session.pixelFormat && !devObj.isBlackmagic) args.push('-pixel_format', session.pixelFormat);
        else if (session.vcodec && !devObj.isBlackmagic && !/^(rawvideo|v210|r210)$/i.test(session.vcodec)) {
          args.push('-vcodec', session.vcodec);
        }
      }
      args.push(
        ...dshowInputArgs(devObj),
        '-vf', 'fps=30,format=yuvj420p',
        '-strict', 'unofficial',
        '-c:v', 'mjpeg', '-q:v', '3',
        '-f', 'image2pipe',
        'pipe:1',
      );
      const ff = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      session.ff = ff;
      let buf = Buffer.alloc(0);
      let scanFrom = 0;

      ff.stdout.on('data', (chunk) => {
        if (session.stopped || session.ff !== ff) return;
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        while (true) {
          const soi = buf.indexOf(JPEG_SOI, 0);
          if (soi < 0) {
            buf = buf.length && buf[buf.length - 1] === 0xff ? buf.subarray(buf.length - 1) : Buffer.alloc(0);
            scanFrom = 0;
            break;
          }
          if (soi > 0) {
            buf = buf.subarray(soi);
            scanFrom = 0;
          }
          const startAt = Math.max(2, scanFrom);
          const eoi = buf.indexOf(JPEG_EOI, startAt);
          if (eoi < 0) {
            scanFrom = Math.max(2, buf.length - 1);
            break;
          }
          const frame = buf.subarray(0, eoi + 2);
          buf = buf.subarray(eoi + 2);
          scanFrom = 0;
          session.lastFrame = frame;
          session.frames++;
          for (const ws of session.clients) {
            if (ws.readyState !== 1) continue;
            if (ws.bufferedAmount > 4 * 1024 * 1024) continue;
            try { ws.send(frame, { binary: true }); } catch {}
          }
        }
      });

      ff.stderr.on('data', (d) => {
        const s = String(d);
        if (session.errHead.length < 260) {
          session.errHead = (session.errHead + s).slice(0, 260);
        } else {
          session.errTail = (session.errTail + s).slice(-260);
        }
        const trimmed = s.trim();
        if (trimmed) this.logger.warn?.(`[capture "${session.device}"] ${trimmed.slice(0, 350)}`);
      });

      ff.on('error', (e) => {
        if (session.stopped || session.ff !== ff) return;
        session.errTail = e.message;
        broadcastError(e.message);
      });

      ff.on('exit', (code) => {
        if (session.stopped || session.ff !== ff) return;
        session.ff = null;
        if (session.frames === 0) {
          if (useFormatOptions && !session.triedBare) {
            session.triedBare = true;
            this.logger.warn?.(`[capture "${session.device}"] falhou com formato explícito (código ${code}); tentando modo padrão do driver`);
            session.retryTimer = setTimeout(() => {
              session.retryTimer = null;
              if (!session.stopped) spawnStream(false);
            }, 500);
            return;
          }
          if (session.devIndex + 1 < session.devCandidates.length && session.devIndex < 2) {
            session.devIndex++;
            const nextDev = session.devCandidates[session.devIndex];
            session.deviceObj = nextDev;
            session.device = nextDev.name;
            session.triedBare = false;
            this.logger.warn?.(`[capture] alternando dispositivo de captura para "${nextDev.name}" após falha em "${devObj.name}"`);
            for (const ws of session.clients) broadcastMeta(ws);
            session.retryTimer = setTimeout(() => {
              session.retryTimer = null;
              if (!session.stopped) spawnStream(true);
            }, 500);
            return;
          }
        }
        const msg = errSummary() || `Dispositivo DirectShow encerrou (código ${code}).`;
        this.logger.warn?.(`[capture "${session.device}"] encerrado: ${msg}`);
        this.sessions.delete(session.key);
        session.stopped = true;
        broadcastError(msg);
        for (const ws of session.clients) {
          try { ws.close(); } catch {}
        }
        session.clients.clear();
      });
    };

    session.broadcastMeta = broadcastMeta;
    session.emptySince = Date.now();
    session.idleTimer = setInterval(() => {
      if (session.stopped) return;
      if (session.clients.size > 0) { session.emptySince = 0; return; }
      if (!session.emptySince) session.emptySince = Date.now();
      if (Date.now() - session.emptySince > 4000) this.stopSession(session.key);
    }, 1000);
    session.idleTimer.unref?.();
    spawnStream(true);
    return session;
  }

  async attach(ws, { device = '', mode = 'auto', quality = '1080' } = {}) {
    if (process.platform !== 'win32') {
      try { ws.send(JSON.stringify({ type: 'error', message: 'Captura DirectShow disponível apenas no Windows.' })); } catch {}
      try { ws.close(); } catch {}
      return;
    }
    let session = null;
    let closedEarly = false;
    ws.once('close', () => {
      closedEarly = true;
      if (!session) return;
      session.clients.delete(ws);
      if (session.clients.size === 0 && !session.stopped) {
        session.closeTimer = setTimeout(() => {
          if (session.clients.size === 0) this.stopSession(session.key);
        }, 1500);
        session.closeTimer.unref?.();
      }
    });
    ws.on('error', () => {});
    try {
      session = await this.startSession({ device, mode, quality });
      if (closedEarly || ws.readyState !== 1) {
        if (session.clients.size === 0 && !session.stopped) {
          session.closeTimer = setTimeout(() => {
            if (session.clients.size === 0) this.stopSession(session.key);
          }, 1500);
          session.closeTimer.unref?.();
        }
        return;
      }
      session.clients.add(ws);
      session.broadcastMeta(ws);
      if (session.lastFrame) {
        try { ws.send(session.lastFrame, { binary: true }); } catch {}
      }
    } catch (e) {
      try { ws.send(JSON.stringify({ type: 'error', message: e?.message || 'Falha ao abrir placa de captura.' })); } catch {}
      try { ws.close(); } catch {}
    }
  }

  stopSession(key) {
    const s = this.sessions.get(key);
    if (!s || s.stopped) return;
    s.stopped = true;
    this.sessions.delete(key);
    if (s.closeTimer) { clearTimeout(s.closeTimer); s.closeTimer = null; }
    if (s.idleTimer) { clearInterval(s.idleTimer); s.idleTimer = null; }
    if (s.retryTimer) { clearTimeout(s.retryTimer); s.retryTimer = null; }
    for (const ws of s.clients) {
      try { ws.close(); } catch {}
    }
    s.clients.clear();
    try { s.audioSock?.destroy(); } catch {}
    try { s.ff?.stdin?.end(); } catch {}
    try { s.ff?.kill('SIGKILL'); } catch {}
    if (s.ff?.pid) { try { spawnSync('taskkill', ['/PID', String(s.ff.pid), '/T', '/F'], { windowsHide: true, timeout: 1500 }); } catch {} }
    s.ff = null;
  }

  stopAll() {
    for (const key of [...this.sessions.keys()]) this.stopSession(key);
  }
}

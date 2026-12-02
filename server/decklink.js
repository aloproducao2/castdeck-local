// Probe read-only dos dispositivos Blackmagic DeckLink via COM (castdeck-decklink-probe.exe).
// Não abre DirectShow; só informa modo detectado, sinal e BusyFlags.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let cache = { at: 0, devices: [] };

export function decklinkProbePath(hint = '') {
  const candidates = [
    hint,
    process.env.CASTDECK_DECKLINK_PROBE || '',
    path.resolve('build', 'vendor', 'win-x64', 'castdeck-decklink-probe.exe'),
    path.resolve('dist', 'castdeck-decklink-probe.exe'),
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch {}
  }
  return '';
}

export function probeDeckLinkDevices({ probePath = '', refresh = false, detectFrames = false, logger = console } = {}) {
  if (process.platform !== 'win32') return [];
  if (!refresh && cache.at && Date.now() - cache.at < 4000) return cache.devices;
  const exe = decklinkProbePath(probePath);
  if (!exe) return [];
  try {
    const args = ['--json'];
    if (detectFrames) args.push('--detect-frames');
    const r = spawnSync(exe, args, { encoding: 'utf8', timeout: detectFrames ? 7000 : 4500, windowsHide: true });
    const text = String(r.stdout || '').replace(/^\uFEFF/, '').trim();
    const line = text.split(/\r?\n/).filter((x) => x.trim().startsWith('{')).pop();
    if (!line) return [];
    const parsed = JSON.parse(line);
    const devices = Array.isArray(parsed.devices) ? parsed.devices : [];
    if (!detectFrames) cache = { at: Date.now(), devices };
    return devices;
  } catch (e) {
    logger.warn?.('[decklink] probe falhou: ' + (e.message || e));
    return [];
  }
}

const FOURCC = (v) => {
  const n = Number(v) || 0;
  return String.fromCharCode((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
};

// Reordena os candidatos de captura para começar pelo FPS detectado.
// A resolução não é confiável no FourCC (Hp60 vale para 1080p60 e 720p60),
// então preserva a ordem de resolução e só agrupa o FPS exato primeiro.
export function reorderCandidatesForMode(candidates, deviceStatus) {
  if (!deviceStatus) return candidates;
  const code = FOURCC(deviceStatus.cvim || deviceStatus.dvim);
  const fpsMap = {
    Hp30: 30,
    Hp29: 29.97,
    Hp25: 25,
    Hp24: 24,
    Hp23: 23.976,
    Hp50: 50,
    Hp59: 59.94,
    Hp60: 60,
    Hi59: 29.97,
    Hi60: 30,
    Hi50: 25,
  };
  const want = fpsMap[code];
  if (!want) return candidates;
  const near = (f) => Math.abs(Number(f) - want) < 0.01;
  return [...candidates].sort((a, b) => {
    const aa = near(a.fps) ? 0 : 1;
    const bb = near(b.fps) ? 0 : 1;
    return aa - bb;
  });
}

export function decklinkFps(status) {
  if (!status) return 0;
  const code = FOURCC(status.cvim || status.dvim);
  const map = { Hp30: 30, Hp29: 29.97, Hp25: 25, Hp24: 24, Hp23: 23.976, Hp50: 50, Hp59: 59.94, Hp60: 60, Hi59: 29.97, Hi60: 30, Hi50: 25 };
  return map[code] || 0;
}

export function statusForDevice(devices, deviceName) {
  if (!Array.isArray(devices) || !devices.length) return null;
  const num = /\(\s*(\d+)\s*\)\s*$/.exec(String(deviceName || ''))?.[1];
  if (num) {
    const idx = Math.max(0, Number(num) - 1);
    if (devices[idx]) return devices[idx];
    const byName = devices.find((d) => {
      const dn = String(d.display || '');
      const m = /\(\s*(\d+)\s*\)\s*$/.exec(dn);
      return m && m[1] === num;
    });
    if (byName) return byName;
  }
  return devices[0];
}

export function describeDeckLinkStatus(s = {}) {
  if (!s) return '';
  const code = FOURCC(s.cvim || s.dvim);
  return `${code || '—'} · ${s.visl ? 'sinal' : 'sem sinal'} · busy 0x${(Number(s.busy) || 0).toString(16)}`;
}

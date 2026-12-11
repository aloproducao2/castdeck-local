// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Atualizador semiautomático do plugin CastDeck para OBS.
// Consulta a última release em github.com/aloproducao2/castdeck-obs, baixa o
// instalador e abre com elevação. O usuário só confirma o UAC.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const REPO = 'aloproducao2/castdeck-obs';
const CACHE_MS = 10 * 60_000;

let cache = { at: 0, data: null };
let state = { phase: 'idle', progress: 0, error: '', version: '', file: '' };
let running = false;

function installDir() {
  const pf = process.env.ProgramFiles || process.env.ProgramW6432 || 'C:\\Program Files';
  return path.join(pf, 'CastCall');
}

function installedVersion() {
  for (const name of ['version.txt', 'VERSION']) {
    try {
      const v = fs.readFileSync(path.join(installDir(), name), 'utf8').trim();
      if (v) return v;
    } catch {}
  }
  return '';
}

const parse = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/).map((n) => parseInt(n, 10) || 0);

function isNewer(latest, current) {
  if (!current) return true;
  const a = parse(latest);
  const b = parse(current);
  for (let i = 0; i < Math.max(a.length, b.length, 3); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function fetchLatest() {
  if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data;
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { 'User-Agent': 'CastDeck-OBS-Updater', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`GitHub respondeu ${res.status}`);
  const rel = await res.json();
  const asset = (rel.assets || []).find((a) => /Setup.*\.exe$/i.test(a.name)) || (rel.assets || [])[0];
  if (!asset) throw new Error('Release sem instalador anexado');
  const data = {
    latest: String(rel.tag_name || '').replace(/^v/i, ''),
    tag: rel.tag_name,
    url: asset.browser_download_url,
    size: asset.size,
    name: asset.name,
    digest: asset.digest || '',
    notes: rel.body || '',
    publishedAt: rel.published_at,
  };
  cache = { at: Date.now(), data };
  return data;
}

async function hashFile(file) {
  return new Promise((res, rej) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', (d) => h.update(d));
    s.on('end', () => res(h.digest('hex')));
    s.on('error', rej);
  });
}

async function download(url, size, name, digest) {
  const dir = path.join(os.tmpdir(), 'castdeck-obs-update');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name || 'CastDeck-for-OBS-Setup.exe');
  const res = await fetch(url, {
    headers: { 'User-Agent': 'CastDeck-OBS-Updater' },
    signal: AbortSignal.timeout(30 * 60_000),
  });
  if (!res.ok || !res.body) throw new Error(`Download falhou (${res.status})`);
  const total = Number(res.headers.get('content-length')) || size || 0;
  let done = 0;
  const out = fs.createWriteStream(file);
  const reader = res.body.getReader();
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    done += value.length;
    out.write(Buffer.from(value));
    state.progress = total ? Math.min(99, Math.round((done / total) * 100)) : 0;
  }
  await new Promise((r) => out.end(r));
  const got = fs.statSync(file).size;
  if (total && got !== total) throw new Error(`Tamanho inválido (${got} de ${total})`);
  const expected = String(digest || '').replace(/^sha256:/i, '').trim().toLowerCase();
  if (expected) {
    const gotHash = await hashFile(file);
    if (gotHash !== expected) throw new Error('SHA-256 do instalador não confere (download corrompido)');
  }
  state.progress = 100;
  return file;
}

function launchElevated(file) {
  const args = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS', '/FORCECLOSEAPPLICATIONS'];
  const list = args.map((a) => `'${a}'`).join(',');
  const cmd = `Start-Process -FilePath '${String(file).replace(/'/g, "''")}' -ArgumentList ${list} -Verb RunAs`;
  const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  ps.unref();
}

async function runUpdate(info) {
  running = true;
  state = { phase: 'downloading', progress: 0, error: '', version: info.latest, file: '' };
  try {
    let file = '';
    let lastErr = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        file = await download(info.url, info.size, info.name, info.digest);
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        state.error = e.message;
      }
    }
    if (lastErr) throw lastErr;
    state.file = file;
    state.phase = 'launching';
    launchElevated(file);
    state.phase = 'ready';
  } catch (e) {
    state.phase = 'error';
    state.error = e.message || String(e);
  } finally {
    running = false;
  }
}

export function mountObsUpdate(api) {
  api.get('/obs/update', async (req, res) => {
    const current = installedVersion();
    let latest = null;
    let error = '';
    try {
      latest = await fetchLatest();
    } catch (e) {
      error = e.message;
    }
    res.json({
      ok: !error,
      error,
      current,
      latest: latest?.latest || '',
      tag: latest?.tag || '',
      url: latest?.url || '',
      size: latest?.size || 0,
      publishedAt: latest?.publishedAt || '',
      available: !!latest && isNewer(latest.latest, current),
      state,
    });
  });

  api.post('/obs/update', async (req, res) => {
    if (running) return res.status(409).json({ error: 'Atualização já em andamento', state });
    let info;
    try {
      info = await fetchLatest();
    } catch (e) {
      return res.status(502).json({ error: e.message });
    }
    if (!isNewer(info.latest, installedVersion()) && !req.body?.force) {
      return res.json({ ok: true, upToDate: true, latest: info.latest, current: installedVersion() });
    }
    runUpdate(info);
    res.json({ ok: true, started: true, latest: info.latest, state });
  });
}

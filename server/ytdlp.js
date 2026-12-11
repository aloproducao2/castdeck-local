// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Baixa um vídeo do YouTube com yt-dlp + FFmpeg, juntando vídeo e áudio em MP4.
// O arquivo fica no cache local; o estúdio busca e adiciona à playlist (IndexedDB).
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const MAX_JOBS = 3;
const MAX_AGE_MS = 60 * 60 * 1000;
const MAX_BYTES = 600 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);

function safeUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!ALLOWED_HOSTS.has(u.hostname.toLowerCase())) return null;
  if (u.href.length > 2048) return null;
  return u.href;
}

const fileKind = (file) => {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.mp3') return { mime: 'audio/mpeg', audio: true };
  if (ext === '.m4a') return { mime: 'audio/mp4', audio: true };
  if (ext === '.ogg' || ext === '.opus') return { mime: 'audio/ogg', audio: true };
  if (ext === '.webm') return { mime: 'video/webm', audio: false };
  if (ext === '.mkv') return { mime: 'video/x-matroska', audio: false };
  return { mime: 'video/mp4', audio: false };
};

export class Ytdlp {
  constructor({ deps, ffmpegInfo, dataDir, recordingsDir }) {
    this.deps = deps;
    this.ffmpegInfo = ffmpegInfo;
    this._recordingsDir = typeof recordingsDir === 'function' ? recordingsDir : () => recordingsDir;
    this.root = path.join(dataDir, 'ytdl');
    this.jobs = new Map();
    this.cleanupTimer = setInterval(() => this.cleanup(), 10 * 60 * 1000);
    this.cleanupTimer.unref?.();
  }

  cleanup() {
    const now = Date.now();
    for (const [id, job] of this.jobs) {
      if (now - job.createdAt < MAX_AGE_MS) continue;
      if (job.proc) continue;
      this.jobs.delete(id);
      fs.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  public(job) {
    if (!job) return null;
    return {
      id: job.id,
      status: job.status,
      progress: Math.round(job.progress || 0),
      title: job.title || '',
      filename: job.filename || '',
      duration: job.duration || 0,
      size: job.size || 0,
      mime: job.mime || 'video/mp4',
      speed: job.speed || '',
      eta: job.eta || '',
      totalText: job.totalText || '',
      stage: job.stage || '',
      recordingName: job.recordingName || '',
      audioOnly: !!job.audioOnly,
      error: job.error || null,
    };
  }

  async start(rawUrl) {
    const url = safeUrl(rawUrl);
    if (!url) throw Object.assign(new Error('Use um link do YouTube (youtube.com ou youtu.be).'), { status: 400 });
    if ([...this.jobs.values()].filter((j) => j.proc).length >= MAX_JOBS) {
      throw Object.assign(new Error('Já existem downloads em andamento. Aguarde um terminar.'), { status: 429 });
    }
    const id = crypto.randomUUID().slice(0, 12);
    const dir = path.join(this.root, id);
    const job = { id, url, dir, status: 'starting', progress: 0, createdAt: Date.now(), title: '', filename: '', recordingName: '', duration: 0, size: 0, mime: 'video/mp4', speed: '', eta: '', totalText: '', stage: '', audioOnly: false, error: null, proc: null };
    this.jobs.set(id, job);
    this.run(job).catch((e) => {
      job.status = 'error';
      job.error = e.message || String(e);
    });
    return this.public(job);
  }

  // Roda o yt-dlp uma vez. Devolve { code, err }. O yt-dlp empacotado com PyInstaller às vezes falha na
  // auto-extração ("Failed to extract ...") por antivírus/temp — por isso o run() refaz a chamada nesses casos.
  _spawnOnce(bin, args, job) {
    return new Promise((resolve) => {
      const proc = spawn(bin, args, { cwd: job.dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      job.proc = proc;
      let err = '';
      const consume = (chunk) => {
        const text = chunk.toString();
        for (const line of text.split(/\r?\n/)) {
          if (!line) continue;
          if (/\[Merger\]|Merging formats/i.test(line)) {
            job.stage = 'merging';
            job.progress = 100;
            continue;
          }
          if (/\[Video(?:Convertor|Remuxer)\]/i.test(line)) {
            job.stage = 'processing';
            job.progress = 100;
            continue;
          }
          const meta = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+~?\s*([^\s]+)(?:\s+at\s+([^\s]+))?(?:\s+ETA\s+([\d:]+))?/);
          if (meta) {
            job.progress = Math.max(job.progress, Number(meta[1]));
            job.totalText = meta[2] || job.totalText;
            job.speed = meta[3] || job.speed;
            job.eta = meta[4] || job.eta;
            job.stage = 'downloading';
            continue;
          }
          const pct = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
          if (pct) job.progress = Math.max(job.progress, Number(pct[1]));
          if (/^\[download\]\s+Destination:/.test(line)) job.stage = 'downloading';
        }
      };
      proc.stdout.on('data', consume);
      proc.stderr.on('data', (d) => {
        consume(d);
        err = (err + d.toString()).slice(-2500);
      });
      proc.on('error', (e) => resolve({ code: -1, err: e.message }));
      proc.on('close', (code) => {
        job.proc = null;
        resolve({ code, err });
      });
    });
  }

  async _finalize(job) {
    const entries = await fs.readdir(job.dir);
    const media = entries.filter((f) => !/\.(info\.json|part|ytdl)$/i.test(f) && /\.(mp4|mkv|webm|m4a|mp3|ogg|opus)$/i.test(f));
    if (!media.length) throw new Error('O download terminou sem um arquivo de vídeo.');
    const withSize = await Promise.all(media.map(async (f) => ({ f, size: (await fs.stat(path.join(job.dir, f))).size })));
    withSize.sort((a, b) => b.size - a.size);
    const chosen = withSize[0];
    if (chosen.size > MAX_BYTES) throw new Error('O vídeo ficou maior que o limite de 600 MB.');
    job.size = chosen.size;
    job.filename = chosen.f;
    const kind = fileKind(chosen.f);
    job.mime = kind.mime;
    job.audioOnly = !!job.audioOnly || !!kind.audio;
    try {
      const infoFile = entries.find((f) => f.endsWith('.info.json'));
      if (infoFile) {
        const info = JSON.parse(await fs.readFile(path.join(job.dir, infoFile), 'utf8'));
        job.title = String(info.title || '').slice(0, 160);
        job.duration = Math.max(0, Number(info.duration) || 0);
      }
    } catch {}
    // Todo vídeo baixado também entra na pasta de Gravações, com nome legível e único.
    const recDir = path.resolve(this._recordingsDir());
    await fs.mkdir(recDir, { recursive: true });
    const ext = path.extname(chosen.f) || '.mp4';
    const base = String(job.title || path.basename(chosen.f, ext)).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 90) || 'video';
    let recName = `${base} [YouTube]${ext}`;
    for (let n = 2; ; n++) {
      try {
        await fs.access(path.join(recDir, recName));
        recName = `${base} [YouTube] (${n})${ext}`;
      } catch {
        break;
      }
    }
    const srcFile = path.join(job.dir, chosen.f);
    const dstFile = path.join(recDir, recName);
    try {
      await fs.rename(srcFile, dstFile);
    } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      await fs.copyFile(srcFile, dstFile);
      await fs.unlink(srcFile).catch(() => {});
    }
    job.recordingName = recName;
    job.filePath = dstFile;
    job.filename = recName;
    job.progress = 100;
    job.status = 'done';
  }

  async run(job) {
    await fs.mkdir(job.dir, { recursive: true });
    if (!this.ffmpegInfo.available) {
      job.status = 'error';
      job.error = 'FFmpeg indisponível; ele é necessário para juntar vídeo e áudio.';
      return;
    }
    job.status = 'preparing';
    job.stage = 'preparing';
    const bin = await this.deps.ensure('yt-dlp');
    job.status = 'downloading';
    job.stage = 'downloading';
    const common = [
      '--no-playlist',
      '--newline',
      '--no-colors',
      '--no-warnings',
      '--restrict-filenames',
      '--write-info-json',
      '--max-filesize', '512M',
      '--match-filter', 'duration <= 7200',
      '--socket-timeout', '20',
      '--ffmpeg-location', this.ffmpegInfo.path,
      '-o', path.join(job.dir, 'media.%(ext)s'),
      '--', job.url,
    ];
    // Fase 1: exige uma faixa de vídeo. "b" sozinho pode resolver para áudio em alguns vídeos;
    // por isso o fallback perigoso foi removido. "bv*" garante vídeo mesmo sem áudio.
    const videoArgs = [
      ...common.slice(0, -2),
      // MP4 quando os codecs permitem; WebM (VP9/Opus) como alternativa nativa, sem recodificar.
      '--merge-output-format', 'mp4/webm',
      // 720p primeiro: evita o formato 1080p Premium em m3u8 (1,2 GB) e arquivos acima do limite,
      // mantendo vídeo de verdade. Se o site não tiver 720p, aceita o melhor vídeo disponível.
      '-f', 'bv*[height<=720][protocol^=https][vcodec^=avc1]+ba[protocol^=https][acodec^=mp4a]/bv*[height<=720][protocol^=https][vcodec^=vp9]+ba[protocol^=https][acodec^=opus]/bv*[height<=720][protocol^=https]+ba[protocol^=https]/bv*[height<=720]+ba/bv*+ba/bv*',
      ...common.slice(-2),
    ];
    // Fase 2: só depois de o YouTube confirmar que não existe vídeo disponível. Áudio vira .m4a
    // e o cliente o trata como áudio (animação no palco), nunca como vídeo preto.
    const audioArgs = [
      ...common.slice(0, -2),
      '-x', '--audio-format', 'm4a', '--audio-quality', '0',
      '-f', 'ba/b',
      ...common.slice(-2),
    ];
    const attempt = async (args, audioOnly) => {
      for (let n = 0; n < 3; n++) {
        if (n > 0) {
          job.stage = 'downloading';
          job.progress = Math.max(0, job.progress - 1);
          await new Promise((r) => setTimeout(r, 1200 * n));
        }
        const { code, err } = await this._spawnOnce(bin, args, job);
        if (job.status === 'cancelled') return { ok: false, cancelled: true, err: '' };
        if (code === 0) {
          if (audioOnly) job.audioOnly = true;
          return { ok: true, err: '' };
        }
        // Falha de extração do PyInstaller (antivírus/temp) ou crash: tenta de novo antes de desistir.
        const crashy = (typeof code === 'number' && code < 0) || /Failed to extract|decompression resulted|Cannot extract|PYI-/i.test(err || '');
        if (crashy && n < 2) continue;
        return { ok: false, err: err || `yt-dlp saiu com código ${code}` };
      }
      return { ok: false, err: 'Falha ao executar o yt-dlp.' };
    };
    const video = await attempt(videoArgs, false);
    if (video.cancelled) return;
    if (!video.ok) {
      const last = (video.err || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || 'vídeo indisponível';
      const noVideo = /requested format is not available|no video formats|only images|video.*not available|format.*not available/i.test(video.err || '');
      if (!noVideo) {
        job.status = 'error';
        job.error = last.slice(0, 500);
        return;
      }
      // O link realmente não tem faixa de vídeo: entrega áudio, marcado como áudio.
      job.audioOnly = true;
      const audio = await attempt(audioArgs, true);
      if (audio.cancelled) return;
      if (!audio.ok) {
        job.status = 'error';
        job.error = ((audio.err || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || 'áudio indisponível').slice(0, 500);
        return;
      }
    }
    try {
      await this._finalize(job);
    } catch (e) {
      job.status = 'error';
      job.error = e.message || 'Falha ao preparar o arquivo.';
    }
  }

  get(id) {
    return this.public(this.jobs.get(String(id || '')));
  }

  file(id) {
    const job = this.jobs.get(String(id || ''));
    if (!job || job.status !== 'done' || !job.filePath) return null;
    const file = path.resolve(job.filePath);
    return { file, mime: job.mime, filename: job.filename };
  }

  cancel(id) {
    const job = this.jobs.get(String(id || ''));
    if (!job) return null;
    if (job.proc) {
      job.status = 'cancelled';
      try {
        job.proc.kill();
      } catch {}
    }
    return this.public(job);
  }

  async remove(id) {
    const job = this.jobs.get(String(id || ''));
    if (!job) return false;
    this.cancel(id);
    this.jobs.delete(job.id);
    await fs.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    return true;
  }

  info() {
    return {
      available: !!this.ffmpegInfo.available,
      active: [...this.jobs.values()].filter((j) => !!j.proc).length,
      jobs: [...this.jobs.values()].slice(-10).map((j) => this.public(j)),
    };
  }
}

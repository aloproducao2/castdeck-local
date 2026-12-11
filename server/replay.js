// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Core de Gerenciamento e Armazenamento dos Clipes de Replay no Servidor Local.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Mesmo limite do cliente (setBufferDuration): 10 a 180 s. Antes o servidor aceitava qualquer
// valor > 0, então um config antigo podia pedir 5 s ou 1000 s e o console mostrava outra coisa.
const clampBufferSecs = (v) => Math.max(10, Math.min(180, Math.round(Number(v) || 45)));

export const MAX_REPLAY_CATEGORIES = 99;
export const DEFAULT_REPLAY_CATEGORIES = [
  { id: 'gol', name: 'GOL', color: '#22c55e' },
  { id: 'falta', name: 'FALTA', color: '#f59e0b' },
  { id: 'cartao', name: 'CARTÃO', color: '#eab308' },
  { id: 'vermelho', name: 'VERMELHO', color: '#ef4444' },
  { id: 'penalti', name: 'PÊNALTI', color: '#a855f7' },
  { id: 'var', name: 'VAR', color: '#38bdf8' },
  { id: 'defesa', name: 'DEFESA', color: '#14b8a6' },
  { id: 'trave', name: 'TRAVE', color: '#f97316' },
];

const CATEGORY_PALETTE = [
  '#22c55e', '#38bdf8', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#f97316', '#eab308',
  '#3b82f6', '#ec4899', '#84cc16', '#06b6d4', '#f43f5e', '#8b5cf6', '#10b981', '#fb923c',
];

function sanitizeId(raw, fallback = 'item') {
  const clean = String(raw || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return clean || fallback;
}

function normalizeColor(c, idx = 0) {
  const s = String(c || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length];
}

function normalizeCategories(list) {
  if (!Array.isArray(list)) return DEFAULT_REPLAY_CATEGORIES.map((c) => ({ ...c }));
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length && out.length < MAX_REPLAY_CATEGORIES; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name || '').trim().slice(0, 40);
    if (!name) continue;
    let id = sanitizeId(raw.id || name, `cat-${i + 1}`);
    if (seen.has(id)) id = `${id}-${out.length + 1}`;
    seen.add(id);
    out.push({ id, name, color: normalizeColor(raw.color, i) });
  }
  return out;
}

function normalizeLists(list) {
  if (!Array.isArray(list) || !list.length) return [{ id: 'main', name: 'Lista Principal' }];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length && out.length < 32; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name || '').trim().slice(0, 40);
    if (!name) continue;
    let id = sanitizeId(raw.id || name, `lista-${i + 1}`);
    if (seen.has(id)) id = `${id}-${out.length + 1}`;
    seen.add(id);
    out.push({ id, name });
  }
  return out.length ? out : [{ id: 'main', name: 'Lista Principal' }];
}

export class ReplayStore {
  constructor({ recordingsDir, ffmpegInfo, dataDir }) {
    this._getRecordingsDir = typeof recordingsDir === 'function' ? recordingsDir : () => recordingsDir;
    this._dataDir = dataDir || path.join(process.cwd(), 'data');
    this._ffmpegInfo = ffmpegInfo;
    this.maxDiskMb = 2048; // Limite padrão de 2 GB (0 = sem limite, até encher o disco)
    this.maxBufferSecs = 45; // Buffer padrão de 45 segundos
    this.customReplayDir = null; // Diretório base escolhido pelo usuário
    this.activeProfileId = 'default';
    this.profiles = [{ id: 'default', name: 'Jogo Padrão', customDir: null, createdAt: Date.now() }];
    this.activeMatchSession = null; // Sessão de gravação contínua de jogo de futebol
    this.loadConfig();
  }

  get configPath() {
    try {
      if (!fs.existsSync(this._dataDir)) fs.mkdirSync(this._dataDir, { recursive: true });
    } catch {}
    return path.join(this._dataDir, 'replay-config.json');
  }

  ensureProfilesValid() {
    if (!Array.isArray(this.profiles)) this.profiles = [];
    const byId = new Map();
    for (const p of this.profiles) {
      if (!p || typeof p !== 'object') continue;
      const id = sanitizeId(p.id || p.name, '');
      if (!id || byId.has(id)) continue;
      byId.set(id, {
        id,
        name: String(p.name || 'Jogo').trim().slice(0, 60) || 'Jogo',
        customDir: typeof p.customDir === 'string' && p.customDir.trim() ? path.resolve(p.customDir.trim()) : null,
        createdAt: Number(p.createdAt) || Date.now(),
      });
    }
    if (!byId.has('default')) {
      byId.set('default', { id: 'default', name: 'Jogo Padrão', customDir: null, createdAt: Date.now() });
    }
    this.profiles = [...byId.values()];
    if (!byId.has(this.activeProfileId)) this.activeProfileId = 'default';
  }

  loadConfig() {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, 'utf-8');
        const cfg = JSON.parse(raw);
        if (typeof cfg.maxDiskMb === 'number' && cfg.maxDiskMb >= 0) this.maxDiskMb = cfg.maxDiskMb;
        if (typeof cfg.maxBufferSecs === 'number' && cfg.maxBufferSecs > 0) this.maxBufferSecs = clampBufferSecs(cfg.maxBufferSecs);
        if (typeof cfg.customReplayDir === 'string') this.customReplayDir = cfg.customReplayDir.trim() || null;
        if (Array.isArray(cfg.profiles)) this.profiles = cfg.profiles;
        if (typeof cfg.activeProfileId === 'string' && cfg.activeProfileId.trim()) this.activeProfileId = cfg.activeProfileId.trim();
      }
    } catch {}
    this.ensureProfilesValid();
  }

  async writeConfigFile() {
    this.ensureProfilesValid();
    try {
      await fsp.writeFile(this.configPath, JSON.stringify({
        maxDiskMb: this.maxDiskMb,
        maxBufferSecs: this.maxBufferSecs,
        customReplayDir: this.customReplayDir,
        activeProfileId: this.activeProfileId,
        profiles: this.profiles,
        updatedAt: Date.now(),
      }, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[replay] Falha ao persistir configuração:', err.message);
    }
  }

  async saveConfig(cfg = {}) {
    if (typeof cfg.maxDiskMb === 'number' && cfg.maxDiskMb >= 0) this.maxDiskMb = cfg.maxDiskMb;
    if (typeof cfg.maxBufferSecs === 'number' && cfg.maxBufferSecs > 0) this.maxBufferSecs = clampBufferSecs(cfg.maxBufferSecs);
    if (typeof cfg.customReplayDir === 'string') {
      const trimmed = cfg.customReplayDir.trim();
      this.customReplayDir = trimmed ? path.resolve(trimmed) : null;
    } else if (cfg.customReplayDir === null) {
      this.customReplayDir = null;
    }
    await this.writeConfigFile();
    // Garante que o diretório configurado existe
    try {
      if (!fs.existsSync(this.dir)) fs.mkdirSync(this.dir, { recursive: true });
    } catch {}

    await this.pruneDiskStorage();
    return this.getStorageUsage();
  }

  get defaultDir() {
    return path.join(this._getRecordingsDir(), 'replays');
  }

  get baseDir() {
    return this.customReplayDir ? path.resolve(this.customReplayDir) : this.defaultDir;
  }

  getActiveProfileMeta() {
    this.ensureProfilesValid();
    return this.profiles.find((p) => p.id === this.activeProfileId) || this.profiles[0];
  }

  resolveProfileDir(profileMeta) {
    if (!profileMeta || profileMeta.id === 'default') {
      return profileMeta?.customDir ? path.resolve(profileMeta.customDir) : this.baseDir;
    }
    return profileMeta.customDir
      ? path.resolve(profileMeta.customDir)
      : path.join(this.baseDir, 'profiles', profileMeta.id);
  }

  get dir() {
    const d = this.resolveProfileDir(this.getActiveProfileMeta());
    try {
      if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
    } catch {}
    return d;
  }

  getProfileDataFile(profileId = this.activeProfileId) {
    const meta = this.profiles.find((p) => p.id === profileId) || this.getActiveProfileMeta();
    return path.join(this.resolveProfileDir(meta), 'profile.json');
  }

  async loadProfileData(profileId = this.activeProfileId) {
    const meta = this.profiles.find((p) => p.id === profileId) || this.getActiveProfileMeta();
    const pDir = this.resolveProfileDir(meta);
    try {
      if (!fs.existsSync(pDir)) fs.mkdirSync(pDir, { recursive: true });
    } catch {}
    const fp = path.join(pDir, 'profile.json');
    try {
      if (fs.existsSync(fp)) {
        const parsed = JSON.parse(await fsp.readFile(fp, 'utf-8'));
        const lists = normalizeLists(parsed.lists);
        const activeListId = lists.some((l) => l.id === parsed.activeListId) ? parsed.activeListId : lists[0].id;
        return {
          id: meta.id,
          name: meta.name,
          dir: pDir,
          categories: normalizeCategories(parsed.categories),
          lists,
          activeListId,
          updatedAt: Number(parsed.updatedAt) || Date.now(),
        };
      }
    } catch {}
    const fresh = {
      id: meta.id,
      name: meta.name,
      dir: pDir,
      categories: DEFAULT_REPLAY_CATEGORIES.map((c) => ({ ...c })),
      lists: [{ id: 'main', name: 'Lista Principal' }],
      activeListId: 'main',
      updatedAt: Date.now(),
    };
    await fsp.writeFile(fp, JSON.stringify({
      id: fresh.id,
      name: fresh.name,
      categories: fresh.categories,
      lists: fresh.lists,
      activeListId: fresh.activeListId,
      updatedAt: fresh.updatedAt,
    }, null, 2), 'utf-8').catch(() => {});
    return fresh;
  }

  async saveProfileData(patch = {}, profileId = this.activeProfileId) {
    const current = await this.loadProfileData(profileId);
    const categories = patch.categories !== undefined ? normalizeCategories(patch.categories) : current.categories;
    const lists = patch.lists !== undefined ? normalizeLists(patch.lists) : current.lists;
    const activeListId = lists.some((l) => l.id === (patch.activeListId ?? current.activeListId))
      ? (patch.activeListId ?? current.activeListId)
      : lists[0].id;
    const next = {
      id: current.id,
      name: patch.name ? String(patch.name).trim().slice(0, 60) : current.name,
      categories,
      lists,
      activeListId,
      updatedAt: Date.now(),
    };
    const fp = this.getProfileDataFile(current.id);
    await fsp.mkdir(path.dirname(fp), { recursive: true }).catch(() => {});
    await fsp.writeFile(fp, JSON.stringify(next, null, 2), 'utf-8');
    return { ...next, dir: path.dirname(fp) };
  }

  async listProfiles() {
    this.ensureProfilesValid();
    const out = [];
    for (const p of this.profiles) {
      const pDir = this.resolveProfileDir(p);
      let clipCount = 0;
      let catCount = DEFAULT_REPLAY_CATEGORIES.length;
      try {
        const files = await fsp.readdir(pDir).catch(() => []);
        clipCount = files.filter((f) => f.endsWith('.json') && f !== 'replay-config.json' && f !== 'profile.json').length;
        if (files.includes('profile.json')) {
          const pd = JSON.parse(await fsp.readFile(path.join(pDir, 'profile.json'), 'utf-8'));
          if (Array.isArray(pd.categories)) catCount = Math.min(MAX_REPLAY_CATEGORIES, pd.categories.length);
        }
      } catch {}
      out.push({
        id: p.id,
        name: p.name,
        customDir: p.customDir,
        dir: pDir,
        createdAt: p.createdAt,
        active: p.id === this.activeProfileId,
        clipCount,
        categoryCount: catCount,
      });
    }
    return { activeProfileId: this.activeProfileId, profiles: out };
  }

  async createProfile({ name, customDir = null, copyCategoriesFrom = null } = {}) {
    this.ensureProfilesValid();
    const cleanName = String(name || '').trim().slice(0, 60) || `Jogo ${this.profiles.length + 1}`;
    const baseSlug = sanitizeId(cleanName, 'jogo');
    let id = baseSlug;
    let n = 2;
    while (this.profiles.some((p) => p.id === id)) id = `${baseSlug}-${n++}`;
    const resolvedCustom = typeof customDir === 'string' && customDir.trim() ? path.resolve(customDir.trim()) : null;
    const entry = { id, name: cleanName, customDir: resolvedCustom, createdAt: Date.now() };
    let seedCats = DEFAULT_REPLAY_CATEGORIES.map((c) => ({ ...c }));
    if (copyCategoriesFrom) {
      try {
        const src = await this.loadProfileData(copyCategoriesFrom);
        if (Array.isArray(src.categories) && src.categories.length) seedCats = src.categories;
      } catch {}
    }
    this.profiles.push(entry);
    this.activeProfileId = id;
    await this.writeConfigFile();
    const data = await this.saveProfileData({ name: cleanName, categories: seedCats, lists: [{ id: 'main', name: 'Lista Principal' }], activeListId: 'main' }, id);
    return { ok: true, profile: { ...entry, dir: data.dir, active: true }, data };
  }

  async selectProfile(id) {
    if (this.activeMatchSession) {
      throw new Error('Encerre a gravação de partida antes de trocar de perfil de jogo.');
    }
    this.ensureProfilesValid();
    const target = this.profiles.find((p) => p.id === id);
    if (!target) return null;
    this.activeProfileId = target.id;
    await this.writeConfigFile();
    const data = await this.loadProfileData(target.id);
    const clips = await this.listClips();
    const storage = await this.getStorageUsage();
    return { ok: true, activeProfileId: target.id, profile: { ...target, dir: data.dir, active: true }, data, clips, storage };
  }

  async updateProfile(id, { name, customDir } = {}) {
    this.ensureProfilesValid();
    const target = this.profiles.find((p) => p.id === id);
    if (!target) return null;
    if (typeof name === 'string' && name.trim()) {
      target.name = name.trim().slice(0, 60);
    }
    if (customDir !== undefined) {
      if (this.activeMatchSession && target.id === this.activeProfileId) {
        throw new Error('Encerre a gravação de partida antes de alterar a pasta do perfil.');
      }
      target.customDir = typeof customDir === 'string' && customDir.trim() ? path.resolve(customDir.trim()) : null;
    }
    await this.writeConfigFile();
    const data = await this.saveProfileData({ name: target.name }, target.id);
    return { ok: true, profile: { ...target, dir: data.dir, active: target.id === this.activeProfileId }, data };
  }

  async deleteProfile(id) {
    if (id === 'default') return { ok: false, error: 'O perfil padrão não pode ser excluído.' };
    if (this.activeMatchSession && id === this.activeProfileId) {
      return { ok: false, error: 'Encerre a gravação de partida antes de excluir este perfil.' };
    }
    this.ensureProfilesValid();
    const idx = this.profiles.findIndex((p) => p.id === id);
    if (idx < 0) return { ok: false, error: 'Perfil não encontrado.' };
    this.profiles.splice(idx, 1);
    if (this.activeProfileId === id) this.activeProfileId = 'default';
    await this.writeConfigFile();
    return { ok: true, activeProfileId: this.activeProfileId };
  }

  async saveCategories(categories) {
    const updated = await this.saveProfileData({ categories }, this.activeProfileId);
    return { ok: true, categories: updated.categories, maxCategories: MAX_REPLAY_CATEGORIES };
  }

  get ffmpegPath() {
    return this._ffmpegInfo?.path || 'ffmpeg';
  }

  // Duração real do arquivo (o MediaRecorder grava sem duração e o relógio de parede mente
  // quando algum pedaço se perde). `ffmpeg -i` só lê o cabeçalho e imprime "Duration:" no stderr.
  probeDuration(file) {
    if (!this._ffmpegInfo?.available) return Promise.resolve(null);
    return new Promise((resolve) => {
      let err = '';
      let p;
      try {
        p = spawn(this.ffmpegPath, ['-hide_banner', '-i', file], { windowsHide: true });
      } catch {
        return resolve(null);
      }
      p.on('error', () => resolve(null));
      p.stderr.on('data', (d) => { err += d.toString(); if (err.length > 65536) err = err.slice(-65536); });
      p.on('close', () => {
        const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
        resolve(m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : null);
      });
    });
  }

  async getStorageUsage() {
    const files = await fsp.readdir(this.dir).catch(() => []);
    let usedBytes = 0;
    let clipCount = 0;

    // Só arquivos de clipe entram na conta: configuração, perfil e temporários de remux não são mídia.
    const isClipJson = (f) => f.endsWith('.json') && f !== 'replay-config.json' && f !== 'profile.json';
    const isClipMedia = (f) => /\.(webm|mp4)$/i.test(f) && !f.endsWith('.remux.webm');
    for (const f of files) {
      if (isClipJson(f)) clipCount++;
      if (!isClipJson(f) && !isClipMedia(f)) continue;
      try {
        const stat = await fsp.stat(path.join(this.dir, f));
        usedBytes += stat.size;
      } catch {}
    }

    const usedMb = +(usedBytes / (1024 * 1024)).toFixed(1);

    // Consulta espaço livre real na partição / disco selecionado via statfs nativo
    let freeDiskBytes = 0;
    try {
      if (typeof fsp.statfs === 'function') {
        const st = await fsp.statfs(this.dir);
        freeDiskBytes = Number(st.bavail || st.bfree || 0) * Number(st.bsize || 4096);
      }
    } catch {}
    const freeDiskMb = +(freeDiskBytes / (1024 * 1024)).toFixed(1);

    const maxDiskBytes = this.maxDiskMb * 1024 * 1024;
    let usagePercent = 0;
    if (this.maxDiskMb > 0) {
      usagePercent = Math.min(100, Math.round((usedBytes / maxDiskBytes) * 100));
    } else if (freeDiskBytes > 0) {
      // Modo sem limite (até encher o disco): calcula uso em relação ao espaço total do drive
      const totalDriveBytes = usedBytes + freeDiskBytes;
      usagePercent = totalDriveBytes > 0 ? Math.min(100, Math.round((usedBytes / totalDriveBytes) * 100)) : 0;
    }

    return {
      usedBytes,
      usedMb,
      freeDiskBytes,
      freeDiskMb,
      maxDiskMb: this.maxDiskMb,
      maxDiskBytes,
      usagePercent,
      clipCount,
      maxBufferSecs: this.maxBufferSecs,
      replayDir: this.dir,
      defaultDir: this.defaultDir,
      activeProfileId: this.activeProfileId,
      isCustomDir: Boolean((this.getActiveProfileMeta()?.customDir || this.customReplayDir) && path.resolve(this.dir) !== path.resolve(this.defaultDir)),
    };
  }

  // Auto-prune inteligente: se o limite de cota for excedido (ou disco estiver com < 500 MB livre)
  async pruneDiskStorage() {
    // A partida que está sendo gravada NUNCA entra no descarte: o JSON dela tem startedAt e não createdAt,
    // então ordenava como a "mais antiga" e era apagada no meio do jogo quando a cota enchia.
    const activeId = this.activeMatchSession?.id;
    // Protege só a partida realmente ativa. JSON `inProgress` órfão (crash) precisa poder ser podado,
    // senão a cota enche e o prune nunca consegue liberar espaço.
    const clips = (await this.listClips()).filter((c) => c.id !== activeId);
    clips.sort((a, b) => (a.createdAt || a.startedAt || 0) - (b.createdAt || b.startedAt || 0));

    let stats = await this.getStorageUsage();
    let prunedCount = 0;

    // Se houver limite configurado em MB
    if (this.maxDiskMb > 0) {
      const maxBytes = this.maxDiskMb * 1024 * 1024;
      while (stats.usedBytes > maxBytes && clips.length > 0) {
        const oldest = clips.shift();
        if (!oldest?.id) break;
        await this.deleteClip(oldest.id);
        prunedCount++;
        stats = await this.getStorageUsage();
      }
    } else if (stats.freeDiskBytes > 0 && stats.freeDiskBytes < 500 * 1024 * 1024) {
      // Proteção de disco cheio: se restar menos de 500 MB no HD, descarta o clipe mais antigo
      while (stats.freeDiskBytes < 500 * 1024 * 1024 && clips.length > 0) {
        const oldest = clips.shift();
        if (!oldest?.id) break;
        await this.deleteClip(oldest.id);
        prunedCount++;
        stats = await this.getStorageUsage();
      }
    }

    if (prunedCount > 0) {
      console.log(`[replay] Auto-prune de disco executado: ${prunedCount} clipe(s) removido(s) para proteger armazenamento.`);
    }
  }

  // Limpa SOMENTE clipes de replay/partida. Nunca apaga a partida em andamento, a configuração
  // nem arquivos que o operador tenha na pasta (antes o botão dava unlink em tudo).
  async clearAllClips() {
    const activeId = this.activeMatchSession?.id;
    const clips = await this.listClips();
    const known = new Set();
    let freedBytes = 0;
    let removed = 0;
    let skipped = 0;

    const sizeOf = async (fp) => {
      try { return (await fsp.stat(fp)).size; } catch { return 0; }
    };

    for (const c of clips) {
      if (!c?.id) continue;
      known.add(c.id);
      if (c.id === activeId || c.inProgress) { skipped++; continue; }
      const files = [`${c.id}.webm`, `${c.id}.mp4`, `${c.id}.json`].map((f) => path.join(this.dir, f));
      for (const fp of files) freedBytes += await sizeOf(fp);
      try {
        await this.deleteClip(c.id);
        removed++;
      } catch {}
    }

    // Mídia órfã (sem JSON) só se tiver o prefixo dos clipes desta ferramenta; nunca a partida ativa.
    const files = await fsp.readdir(this.dir).catch(() => []);
    for (const f of files) {
      if (!/^(replay-|jogo-|clip_).+\.(webm|mp4|jpg)$/i.test(f)) continue;
      if (f.endsWith('.remux.webm')) continue;
      const id = f.replace(/\.(webm|mp4|jpg)$/i, '');
      if (id === activeId || known.has(id)) continue;
      const fp = path.join(this.dir, f);
      freedBytes += await sizeOf(fp);
      try { await fsp.unlink(fp); removed++; } catch {}
    }

    console.log(`[replay] Limpeza de armazenamento: ${removed} clipe(s), ${skipped} preservado(s) (ativo/config).`);
    return { ok: true, freedBytes, freedMb: +(freedBytes / (1024 * 1024)).toFixed(1), removed, skipped };
  }

  async saveClip(buffer, metadata = {}) {
    const id = metadata.id || `replay-${Date.now()}`;
    const webmFile = path.join(this.dir, `${id}.webm`);
    const mp4File = path.join(this.dir, `${id}.mp4`);
    const jsonFile = path.join(this.dir, `${id}.json`);

    await fsp.writeFile(webmFile, buffer);

    // Salva metadados do clipe (duração, velocidade, categorias, ângulo)
    const categoryIds = Array.isArray(metadata.categoryIds)
      ? [...new Set(metadata.categoryIds.map((x) => String(x || '').trim()).filter(Boolean))]
      : [];
    const meta = {
      id,
      title: metadata.title || 'Lance Gravado',
      tag: metadata.tag !== undefined ? String(metadata.tag || '') : (categoryIds.length ? '' : 'LANCE'),
      categoryIds,
      listId: metadata.listId ? String(metadata.listId) : 'main',
      duration: metadata.duration || 10,
      speed: metadata.speed || 0.5,
      sourceId: metadata.sourceId || 'pgm',
      markIn: Number.isFinite(metadata.markIn) ? metadata.markIn : null,
      markOut: Number.isFinite(metadata.markOut) ? metadata.markOut : null,
      createdAt: Date.now(),
      webmUrl: `/api/replay/file/${encodeURIComponent(path.basename(webmFile))}`,
      mp4Url: null,
    };

    // Remux rápido (sem recodificar) para gravar duração e índice de busca (Cues) no WebM do MediaRecorder
    if (await this.remuxSeekable(webmFile)) meta.seekable = true;
    // Duração real do arquivo (o cliente manda uma estimativa; o cabeçalho é a fonte da verdade)
    const realDuration = await this.probeDuration(webmFile);
    if (realDuration && realDuration > 0) meta.duration = +realDuration.toFixed(2);

    await fsp.writeFile(jsonFile, JSON.stringify(meta, null, 2), 'utf-8');

    // Executa auto-prune para nunca exceder a cota configurada pelo operador
    await this.pruneDiskStorage();

    return meta;
  }

  // Versão "suavizada" do lance: o console gera um WebM 2× quadros (interpolação por mescla) e
  // manda por aqui. O arquivo original (RAW) continua intacto; o VAR deve usar sempre o RAW.
  async saveSmoothClip(id, buffer, info = {}) {
    const safeId = String(id || '').replace(/[^\w.-]/g, '');
    if (!safeId || !buffer || !buffer.length) return null;
    const jsonFile = path.join(this.dir, `${safeId}.json`);
    let meta;
    try {
      meta = JSON.parse(await fsp.readFile(jsonFile, 'utf-8'));
    } catch {
      return null;
    }
    const smoothFile = path.join(this.dir, `${safeId}-smooth.webm`);
    await fsp.writeFile(smoothFile, buffer);
    // Remux sem recodificar (ffmpeg): grava duração e índice de busca (Cues) e deixa os Clusters com
    // tamanho conhecido — sem isso o arquivo do MediaRecorder não busca direito no player e o
    // demuxer WebCodecs precisa adivinhar o próximo cluster.
    const seekable = await this.remuxSeekable(smoothFile);
    const dur = await this.probeDuration(smoothFile);
    meta.smoothUrl = `/api/replay/file/${encodeURIComponent(path.basename(smoothFile))}`;
    meta.smoothFps = Math.max(1, Math.round(Number(info.fps) || 60));
    meta.smoothDuration = dur && dur > 0 ? +dur.toFixed(2) : meta.duration;
    meta.interpolated = true;
    meta.smoothFactor = Math.max(2, Math.min(4, Math.round(Number(info.factor) || 2)));
    meta.smoothSeekable = !!seekable;
    meta.smoothAt = Date.now();
    await fsp.writeFile(jsonFile, JSON.stringify(meta, null, 2), 'utf-8');
    return meta;
  }

  // Versão suavizada gerada offline pelo WebCodecs (só vídeo, 2x quadros, 60 fps exatos).
  // Junta o áudio do clipe RAW via FFmpeg (copy) e remuxa para ficar com índice de busca.
  async saveSmoothVideo(id, buffer, info = {}) {
    const safeId = String(id || '').replace(/[^\w.-]/g, '');
    if (!safeId || !buffer || !buffer.length) return null;
    const jsonFile = path.join(this.dir, `${safeId}.json`);
    let meta;
    try {
      meta = JSON.parse(await fsp.readFile(jsonFile, 'utf-8'));
    } catch {
      return null;
    }
    const rawFile = path.join(this.dir, `${safeId}.webm`);
    const tmpVideo = path.join(this.dir, `${safeId}-smooth-video.webm`);
    const smoothFile = path.join(this.dir, `${safeId}-smooth.webm`);
    await fsp.writeFile(tmpVideo, buffer);
    let merged = false;
    if (this._ffmpegInfo?.available && fs.existsSync(rawFile)) {
      merged = await new Promise((resolve) => {
        let p;
        try {
          p = spawn(this.ffmpegPath, [
            '-hide_banner', '-loglevel', 'error', '-y',
            '-i', tmpVideo, '-i', rawFile,
            '-map', '0:v:0', '-map', '1:a:0?',
            '-c', 'copy', '-shortest', smoothFile,
          ], { windowsHide: true });
        } catch {
          return resolve(false);
        }
        p.on('error', () => resolve(false));
        p.on('close', (code) => resolve(code === 0));
      });
      merged = merged && fs.existsSync(smoothFile) && fs.statSync(smoothFile).size > 0;
    }
    if (!merged) await fsp.copyFile(tmpVideo, smoothFile);
    await fsp.unlink(tmpVideo).catch(() => {});
    const seekable = await this.remuxSeekable(smoothFile);
    const dur = await this.probeDuration(smoothFile);
    meta.smoothUrl = `/api/replay/file/${encodeURIComponent(path.basename(smoothFile))}`;
    meta.smoothFps = 60;
    meta.smoothDuration = dur && dur > 0 ? +dur.toFixed(2) : meta.duration;
    meta.interpolated = true;
    meta.smoothFactor = Math.max(2, Math.min(4, Math.round(Number(info.factor) || 2)));
    meta.smoothSeekable = !!seekable;
    meta.smoothAt = Date.now();
    await fsp.writeFile(jsonFile, JSON.stringify(meta, null, 2), 'utf-8');
    return meta;
  }

  // Miniatura JPEG do lance (gerada no console). Fica ao lado do vídeo para a lista abrir instantânea
  // depois de reiniciar — sem precisar recarregar 1 quadro de cada vídeo.
  async saveThumb(id, buffer) {
    const safeId = String(id || '').replace(/[^\w.-]/g, '');
    if (!safeId || !Buffer.isBuffer(buffer) || buffer.length < 4) return null;
    if (buffer.length > 400 * 1024) return null;
    // Assinatura JPEG (FF D8): recusa qualquer outra coisa em vez de gravar lixo no diretório.
    if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
    const file = path.join(this.dir, `${safeId}.jpg`);
    try {
      await fsp.writeFile(file, buffer);
      return `/api/replay/thumb/${encodeURIComponent(safeId)}`;
    } catch (err) {
      console.warn('[replay] Falha ao salvar miniatura:', err.message);
      return null;
    }
  }

  // -------------------------------------------------------------
  // GRAVAÇÃO CONTÍNUA DE JOGO DE FUTEBOL / PARTIDA DIRETO NO DISCO
  // -------------------------------------------------------------
  async startMatchRecording({ sourceId = 'pgm', title = 'Partida Contínua' } = {}) {
    if (this.activeMatchSession) {
      // Sessão sem heartbeat/pedaço há 15 s = cliente morreu (janela fechada/crash). Finaliza
      // a partida antiga e deixa começar outra, em vez de bloquear o REC para sempre.
      if (this.isMatchStale()) {
        console.warn('[replay] Sessão de partida sem heartbeat — finalizando antes de iniciar outra.');
        await this.stopMatchRecording().catch(() => {});
      } else {
        return { ok: true, session: this.getMatchStatus().session, alreadyActive: true };
      }
    }

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const id = `jogo-${dateStr}`;

    const webmFile = path.join(this.dir, `${id}.webm`);
    const jsonFile = path.join(this.dir, `${id}.json`);

    this.activeMatchSession = {
      id,
      title: title || `Partida ${dateStr}`,
      filePath: webmFile,
      jsonPath: jsonFile,
      sourceId,
      startedAt: Date.now(),
      lastChunkAt: Date.now(),
      bytesWritten: 0,
      chunkCount: 0,
    };

    // Cria arquivo vazio
    await fsp.writeFile(webmFile, Buffer.alloc(0));

    // Salva metadados iniciais
    await fsp.writeFile(jsonFile, JSON.stringify({
      id,
      title: this.activeMatchSession.title,
      tag: 'PARTIDA',
      isContinuousMatch: true,
      inProgress: true,
      sourceId,
      startedAt: this.activeMatchSession.startedAt,
      duration: 0,
      bytes: 0,
      webmUrl: `/api/replay/file/${encodeURIComponent(path.basename(webmFile))}`,
      mp4Url: null,
    }, null, 2), 'utf-8');

    console.log(`[replay] Gravação contínua de partida iniciada: ${webmFile}`);
    return { ok: true, session: this.getMatchStatus().session };
  }

  // O WebM do MediaRecorder não tem duração nem Cues (player mostra "Infinity" e a busca fica lenta/errada).
  // `-c copy` para outro WebM reescreve o contêiner com os dois, sem recodificar (segundos mesmo para 90 min).
  // MP4 com `-c:v copy` não funciona: VP8 não é aceito em MP4 e a conversão antiga sempre falhava.
  async remuxSeekable(webmFile) {
    if (!this._ffmpegInfo?.available) return false;
    const tmp = `${webmFile}.remux.webm`;
    const ok = await new Promise((resolve) => {
      const p = spawn(this.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-fflags', '+genpts', '-i', webmFile, '-c', 'copy', '-y', tmp], { windowsHide: true });
      p.on('error', () => resolve(false));
      p.on('close', (code) => resolve(code === 0));
    });
    try {
      if (ok && fs.existsSync(tmp) && fs.statSync(tmp).size > 0) {
        await fsp.rename(tmp, webmFile);
        return true;
      }
    } catch (err) {
      console.warn('[replay] Falha ao substituir arquivo remuxado:', err.message);
    }
    await fsp.unlink(tmp).catch(() => {});
    return false;
  }

  // Remuxa um clipe RAW recebido em memória (MediaRecorder) para um WebM com tamanhos conhecidos e
  // Cues: o demuxer do playout WebCodecs consegue então abrir, buscar e fazer reverse.
  async remuxBuffer(buffer) {
    if (!this._ffmpegInfo?.available) return null;
    const base = path.join(os.tmpdir(), 'castdeck-remux-' + Date.now() + '-' + Math.random().toString(16).slice(2, 8));
    const inFile = base + '.webm';
    const outFile = base + '.out.webm';
    try {
      await fsp.writeFile(inFile, buffer);
      const ok = await new Promise((resolve) => {
        const p = spawn(this.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-fflags', '+genpts', '-i', inFile, '-c', 'copy', '-y', outFile], { windowsHide: true });
        p.on('error', () => resolve(false));
        p.on('close', (code) => resolve(code === 0));
      });
      if (!ok || !fs.existsSync(outFile)) return null;
      const out = await fsp.readFile(outFile);
      return out.length ? out : null;
    } catch (e) {
      console.warn('[replay] remuxBuffer:', e.message);
      return null;
    } finally {
      await fsp.unlink(inFile).catch(() => {});
      await fsp.unlink(outFile).catch(() => {});
    }
  }

  async appendMatchChunk(buffer) {
    // Sem sessão = pedaço atrasado de uma partida já encerrada. Antes isso criava uma sessão nova só com esse
    // pedaço (arquivo sem cabeçalho, impossível de tocar, que nunca era fechado).
    const session = this.activeMatchSession;
    if (!session?.filePath) return { ok: false, error: 'Sem sessão ativa' };

    // Escrita serializada: dois POSTs simultâneos não podem intercalar bytes no arquivo.
    // O catch antes do then é essencial: sem ele, UMA falha de disco deixava a cadeia rejeitada
    // e todos os pedaços seguintes falhavam em cascata (arquivo truncado sem aviso).
    session.lastChunkAt = Date.now();
    session.writeChain = (session.writeChain || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        await fsp.appendFile(session.filePath, buffer);
        session.bytesWritten += buffer.length;
        session.chunkCount++;
      });
    await session.writeChain;

    // Verifica espaço em disco a cada ~10 chunks
    if (session.chunkCount % 10 === 0) {
      await this.pruneDiskStorage();
    }

    return {
      ok: true,
      bytesWritten: session.bytesWritten,
      duration: Math.round((Date.now() - session.startedAt) / 1000),
    };
  }

  async stopMatchRecording() {
    if (!this.activeMatchSession) {
      return { ok: false, error: 'Nenhuma gravação de partida em andamento' };
    }

    const session = this.activeMatchSession;
    this.activeMatchSession = null;
    await session.writeChain?.catch(() => {});

    const duration = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));

    const meta = {
      id: session.id,
      title: session.title,
      tag: 'PARTIDA',
      isContinuousMatch: true,
      inProgress: false,
      sourceId: session.sourceId,
      createdAt: session.startedAt,
      duration,
      bytes: session.bytesWritten,
      webmUrl: `/api/replay/file/${encodeURIComponent(path.basename(session.filePath))}`,
      mp4Url: null,
    };

    await fsp.writeFile(session.jsonPath, JSON.stringify(meta, null, 2), 'utf-8');
    console.log(`[replay] Gravação contínua de partida encerrada: ${session.id} (${duration}s, ${(session.bytesWritten / (1024 * 1024)).toFixed(1)} MB)`);

    // Remux em segundo plano (pode levar alguns segundos num jogo inteiro): o arquivo já toca antes disso
    if (session.bytesWritten > 0) {
      this.remuxSeekable(session.filePath).then(async (ok) => {
        if (!ok) return;
        const real = await this.probeDuration(session.filePath);
        if (real && real > 0) meta.duration = +real.toFixed(2);
        meta.seekable = true;
        await fsp.writeFile(session.jsonPath, JSON.stringify(meta, null, 2), 'utf-8').catch(() => {});
        console.log(`[replay] Partida finalizada com duração e índice de busca: ${session.filePath}`);
      });
    }

    return { ok: true, clip: meta };
  }

  // Sessão sem pedaço/heartbeat há 15 s: cliente morreu (janela fechada/crash).
  isMatchStale(ms = 15000) {
    const s = this.activeMatchSession;
    if (!s) return false;
    return Date.now() - (s.lastChunkAt || s.startedAt || 0) > ms;
  }

  // Heartbeat do cliente: mantém a sessão viva sem gravar pedaço (janela aberta e gravando).
  touchMatchSession() {
    if (!this.activeMatchSession) return { ok: false, error: 'Sem sessão ativa' };
    this.activeMatchSession.lastChunkAt = Date.now();
    return { ok: true, duration: Math.round((Date.now() - this.activeMatchSession.startedAt) / 1000) };
  }

  // No boot: partidas que ficaram `inProgress` (app fechado/crash) são finalizadas para não
  // bloquearem a cota do prune nem mentirem duração para sempre. A duração vem do mtime do
  // arquivo (quando o último byte foi escrito), não do relógio de parede até agora.
  async recoverInterruptedSessions() {
    const clips = await this.listClips();
    let recovered = 0;
    for (const meta of clips) {
      if (!meta?.inProgress || !meta.id) continue;
      if (meta.id === this.activeMatchSession?.id) continue;
      const webmFile = path.join(this.dir, `${meta.id}.webm`);
      let stat = null;
      try { stat = await fsp.stat(webmFile); } catch {}
      const startedAt = Number(meta.startedAt) || (stat ? stat.birthtimeMs : Date.now());
      const endedAt = stat ? stat.mtimeMs : Date.now();
      const duration = Math.max(1, Math.round((endedAt - startedAt) / 1000));
      const jsonFile = path.join(this.dir, `${meta.id}.json`);
      const fixed = {
        ...meta,
        inProgress: false,
        interrupted: true,
        endedAt,
        duration,
        bytes: stat ? stat.size : (meta.bytes || 0),
        webmUrl: `/api/replay/file/${encodeURIComponent(path.basename(webmFile))}`,
        mp4Url: null,
      };
      try {
        await fsp.writeFile(jsonFile, JSON.stringify(fixed, null, 2), 'utf-8');
        recovered++;
      } catch (err) {
        console.warn('[replay] Falha ao recuperar partida interrompida:', meta.id, err.message);
        continue;
      }
      // Remux em background (arquivo grande): o JSON já está consistente antes.
      if (stat && stat.size > 0) {
        this.remuxSeekable(webmFile).then(async (ok) => {
          if (!ok) return;
          fixed.seekable = true;
          await fsp.writeFile(jsonFile, JSON.stringify(fixed, null, 2), 'utf-8').catch(() => {});
        });
      }
    }
    if (recovered > 0) console.log(`[replay] ${recovered} partida(s) interrompida(s) recuperada(s) no boot.`);
    return recovered;
  }

  getMatchStatus() {
    if (!this.activeMatchSession) {
      return { active: false, session: null };
    }
    return {
      active: true,
      session: {
        id: this.activeMatchSession.id,
        title: this.activeMatchSession.title,
        startedAt: this.activeMatchSession.startedAt,
        duration: Math.round((Date.now() - this.activeMatchSession.startedAt) / 1000),
        bytesWritten: this.activeMatchSession.bytesWritten,
        bytesMb: +(this.activeMatchSession.bytesWritten / (1024 * 1024)).toFixed(1),
      },
    };
  }

  async listClips() {
    const files = await fsp.readdir(this.dir).catch(() => []);
    const jsonFiles = files.filter((f) => f.endsWith('.json') && f !== 'replay-config.json' && f !== 'profile.json');
    const list = [];
    let catsByName = null;
    if (files.includes('profile.json')) {
      try {
        const pd = JSON.parse(await fsp.readFile(path.join(this.dir, 'profile.json'), 'utf-8'));
        if (Array.isArray(pd.categories)) {
          catsByName = new Map(pd.categories.map((c) => [String(c.name || '').toUpperCase(), c.id]));
        }
      } catch {}
    }
    if (!catsByName) {
      catsByName = new Map(DEFAULT_REPLAY_CATEGORIES.map((c) => [c.name.toUpperCase(), c.id]));
    }

    for (const jf of jsonFiles) {
      try {
        const content = await fsp.readFile(path.join(this.dir, jf), 'utf-8');
        const meta = JSON.parse(content);
        if (!meta?.id) continue; // configuração/arquivo estranho não é clipe
        if (!Array.isArray(meta.categoryIds)) {
          const guess = meta.tag ? catsByName.get(String(meta.tag).trim().toUpperCase()) : null;
          meta.categoryIds = guess ? [guess] : [];
        }
        try {
          if (files.includes(`${meta.id}.jpg`)) meta.thumbUrl = `/api/replay/thumb/${encodeURIComponent(meta.id)}`;
        } catch {}
        list.push(meta);
      } catch {}
    }

    // Ordena do mais recente para o mais antigo
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return list;
  }

  // Atualiza metadados editáveis do clipe (título, categorias, velocidade, lista, marcas). Não mexe no arquivo de vídeo.
  async updateClip(id, patch = {}) {
    const safeId = String(id || '').replace(/[^\w.-]/g, '');
    if (!safeId) return null;
    const jsonFile = path.join(this.dir, `${safeId}.json`);
    try {
      const meta = JSON.parse(await fsp.readFile(jsonFile, 'utf-8'));
      if (typeof patch.title === 'string' && patch.title.trim()) meta.title = patch.title.trim().slice(0, 120);
      if (typeof patch.tag === 'string') meta.tag = patch.tag.trim().slice(0, 40);
      if (Array.isArray(patch.categoryIds)) {
        meta.categoryIds = [...new Set(patch.categoryIds.map((x) => String(x || '').trim()).filter(Boolean))];
      }
      if (typeof patch.speed === 'number' && Number.isFinite(patch.speed)) {
        meta.speed = Math.max(0.05, Math.min(2.0, patch.speed));
      }
      if (typeof patch.listId === 'string' && patch.listId.trim()) meta.listId = patch.listId.trim().slice(0, 48);
      if (patch.markIn === null || (typeof patch.markIn === 'number' && Number.isFinite(patch.markIn))) meta.markIn = patch.markIn;
      if (patch.markOut === null || (typeof patch.markOut === 'number' && Number.isFinite(patch.markOut))) meta.markOut = patch.markOut;
      await fsp.writeFile(jsonFile, JSON.stringify(meta, null, 2), 'utf-8');
      return meta;
    } catch {
      return null;
    }
  }

  // Remove clipes duplicados na pasta do perfil ativo (preserva o mais antigo e mescla categorias).
  async dedupeClips() {
    const clips = await this.listClips();
    const asc = [...clips].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const sizeOf = async (id) => {
      try { return (await fsp.stat(path.join(this.dir, `${id}.webm`))).size; } catch { return 0; }
    };
    const sizes = new Map();
    for (const c of asc) sizes.set(c.id, await sizeOf(c.id));

    const kept = [];
    const removedIds = [];
    for (const c of asc) {
      if (c.isContinuousMatch || c.inProgress) { kept.push(c); continue; }
      const cSize = sizes.get(c.id) || 0;
      const cIn = Number.isFinite(c.markIn) ? c.markIn : 0;
      const cOut = Number.isFinite(c.markOut) ? c.markOut : (c.duration || 0);
      const match = kept.find((k) => {
        if (k.isContinuousMatch || k.inProgress) return false;
        if ((k.sourceId || 'pgm') !== (c.sourceId || 'pgm')) return false;
        const kIn = Number.isFinite(k.markIn) ? k.markIn : 0;
        const kOut = Number.isFinite(k.markOut) ? k.markOut : (k.duration || 0);
        const sameDur = Math.abs((k.duration || 0) - (c.duration || 0)) <= 0.6;
        const sameMarks = Math.abs(kIn - cIn) <= 0.6 && Math.abs(kOut - cOut) <= 0.6;
        const closeTime = Math.abs((k.createdAt || 0) - (c.createdAt || 0)) <= 4500;
        const kSize = sizes.get(k.id) || 0;
        const sameBytes = cSize > 0 && kSize === cSize && sameDur;
        return sameBytes || (sameDur && sameMarks && closeTime);
      });
      if (match) {
        const mergedCats = [...new Set([...(match.categoryIds || []), ...(c.categoryIds || [])])];
        if (mergedCats.length !== (match.categoryIds || []).length) {
          match.categoryIds = mergedCats;
          await this.updateClip(match.id, { categoryIds: mergedCats });
        }
        await this.deleteClip(c.id);
        removedIds.push(c.id);
      } else {
        kept.push(c);
      }
    }
    return { ok: true, removed: removedIds.length, kept: kept.length, removedIds };
  }

  async deleteClip(id) {
    const safeId = String(id || '').replace(/[^\w.-]/g, '');
    if (!safeId) return false;

    const webm = path.join(this.dir, `${safeId}.webm`);
    const mp4 = path.join(this.dir, `${safeId}.mp4`);
    const json = path.join(this.dir, `${safeId}.json`);
    const jpg = path.join(this.dir, `${safeId}.jpg`);
    const smooth = path.join(this.dir, `${safeId}-smooth.webm`);

    await fsp.unlink(webm).catch(() => {});
    await fsp.unlink(mp4).catch(() => {});
    await fsp.unlink(json).catch(() => {});
    await fsp.unlink(jpg).catch(() => {});
    await fsp.unlink(smooth).catch(() => {});
    return true;
  }
}

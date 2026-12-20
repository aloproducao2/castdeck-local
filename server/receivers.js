// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Gestão de Receptores (CastLink Receiver): tokens, PIN opcional, permissões de sinais,
// telemetria ao vivo, tickets curtos e detecção local de saídas DeckLink/SDI.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { probeDeckLinkDevices, decklinkProbePath } from './decklink.js';

const QUALITIES = new Set(['ultra', 'alta', 'media']);
const TOKEN_BYTES = 18; // 24 chars base64url

function safeText(v, max = 80) {
  return String(v || '').trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max);
}

function makeToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString('base64url');
}

function hashPin(pin) {
  const clean = String(pin || '').trim();
  if (!clean) return null;
  const salt = crypto.randomBytes(12).toString('hex');
  const dk = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `scrypt:${salt}:${dk}`;
}

function verifyPinHash(pin, stored) {
  if (!stored) return true;
  const parts = String(stored).split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const dk = crypto.scryptSync(String(pin || '').trim(), parts[1], 32);
  const expected = Buffer.from(parts[2], 'hex');
  if (dk.length !== expected.length) return false;
  return crypto.timingSafeEqual(dk, expected);
}

function normalizeSignals(list) {
  if (!Array.isArray(list) || !list.length) return ['*'];
  const cleaned = [...new Set(list.map((x) => safeText(x, 120)).filter(Boolean))].slice(0, 64);
  if (!cleaned.length || cleaned.includes('*')) return ['*'];
  return cleaned;
}

export class ReceiverStore {
  constructor({ dataDir, getStudio = () => null, rootDir = process.cwd() } = {}) {
    this.dataDir = dataDir;
    this.rootDir = rootDir;
    this.getStudio = getStudio;
    this.file = path.join(dataDir, 'receivers.json');
    this.items = new Map(); // id -> receiver record
    this.byToken = new Map(); // token -> id
    this.tickets = new Map(); // ticket -> { rxId, expiresAt }
    this.live = new Map(); // clientId -> { rxId, studioId, ip, mode, userAgent, connectedAt, streams, stats, ifbTalking, outputs }
    this.pinAttempts = new Map(); // ip:token -> { count, resetAt }
    this._saveTimer = null;
    this._load();
    // Higiene 24/7: limpa tickets e rate-limits expirados a cada 10 min (zero crescimento de memória)
    setInterval(() => {
      this._purgeTickets();
      const now = Date.now();
      for (const [k, v] of this.pinAttempts.entries()) {
        if (!v || v.resetAt < now) this.pinAttempts.delete(k);
      }
      if (this.pinAttempts.size > 4096) this.pinAttempts.clear();
    }, 10 * 60_000).unref?.();
  }

  _scheduleSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this._save();
    }, 15_000);
    this._saveTimer.unref?.();
  }

  _load() {
    try {
      if (!fs.existsSync(this.file)) return;
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const list = Array.isArray(raw?.receivers) ? raw.receivers : [];
      for (const r of list) {
        if (!r?.id || !r?.token || !r?.studioId) continue;
        this.items.set(r.id, r);
        this.byToken.set(r.token, r.id);
      }
    } catch (e) {
      console.warn('[receivers] erro ao ler receivers.json:', e.message);
    }
  }

  _save() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      const payload = JSON.stringify({ version: 1, receivers: [...this.items.values()] }, null, 2);
      fs.writeFileSync(tmp, payload, 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.warn('[receivers] erro ao salvar receivers.json:', e.message);
    }
  }

  _purgeTickets() {
    const now = Date.now();
    for (const [k, v] of this.tickets.entries()) {
      if (!v || v.expiresAt < now) this.tickets.delete(k);
    }
  }

  _checkPinRate(rateKey) {
    const now = Date.now();
    const cur = this.pinAttempts.get(rateKey);
    if (!cur || cur.resetAt < now) {
      this.pinAttempts.set(rateKey, { count: 0, resetAt: now + 60_000 });
      return true;
    }
    return cur.count < 8;
  }

  _bumpPinFail(rateKey) {
    const now = Date.now();
    const cur = this.pinAttempts.get(rateKey);
    if (!cur || cur.resetAt < now) {
      this.pinAttempts.set(rateKey, { count: 1, resetAt: now + 60_000 });
    } else {
      cur.count += 1;
    }
  }

  publicDto(r, includeLive = false) {
    if (!r) return null;
    const st = this.getStudio(r.studioId);
    const conns = [];
    if (includeLive) {
      for (const [clientId, info] of this.live.entries()) {
        if (info.rxId === r.id) conns.push({ clientId, ...info });
      }
    }
    return {
      id: r.id,
      studioId: r.studioId,
      studioName: st?.name || 'Estúdio',
      brandColor: st?.brand?.color || null,
      name: r.name,
      token: includeLive ? r.token : undefined,
      pinRequired: !!r.pinHash,
      allowedSignals: Array.isArray(r.allowedSignals) ? r.allowedSignals : ['*'],
      defaultQuality: r.defaultQuality || 'alta',
      ifbEnabled: r.ifbEnabled !== false,
      allowTalkback: r.allowTalkback !== false,
      revoked: !!r.revoked,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      lastSeenAt: r.lastSeenAt || null,
      onlineCount: includeLive ? conns.length : undefined,
      connections: includeLive ? conns : undefined,
    };
  }

  listForStudio(studioId) {
    return [...this.items.values()]
      .filter((r) => r.studioId === studioId)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .map((r) => this.publicDto(r, true));
  }

  getById(id) {
    return this.items.get(id) || null;
  }

  getByToken(token) {
    const id = this.byToken.get(String(token || '').trim());
    return id ? this.items.get(id) || null : null;
  }

  create(studioId, input = {}) {
    if (!studioId || !this.getStudio(studioId)) {
      throw Object.assign(new Error('Estúdio não encontrado.'), { status: 404 });
    }
    const id = `rx_${crypto.randomBytes(5).toString('hex')}`;
    const token = makeToken();
    const now = Date.now();
    const pin = String(input.pin || '').trim();
    if (pin && (pin.length < 4 || pin.length > 16)) {
      throw Object.assign(new Error('PIN deve ter entre 4 e 16 caracteres.'), { status: 400 });
    }
    const rec = {
      id,
      studioId,
      name: safeText(input.name, 80) || 'Receptor',
      token,
      pinHash: pin ? hashPin(pin) : null,
      allowedSignals: normalizeSignals(input.allowedSignals),
      defaultQuality: QUALITIES.has(input.defaultQuality) ? input.defaultQuality : 'alta',
      ifbEnabled: input.ifbEnabled !== false,
      allowTalkback: input.allowTalkback !== false,
      revoked: false,
      createdAt: now,
      updatedAt: now,
      lastSeenAt: null,
    };
    this.items.set(id, rec);
    this.byToken.set(token, id);
    this._save();
    return this.publicDto(rec, true);
  }

  update(studioId, id, patch = {}) {
    const rec = this.items.get(id);
    if (!rec || rec.studioId !== studioId) {
      throw Object.assign(new Error('Receptor não encontrado.'), { status: 404 });
    }
    if (patch.name !== undefined) rec.name = safeText(patch.name, 80) || rec.name;
    if (patch.allowedSignals !== undefined) rec.allowedSignals = normalizeSignals(patch.allowedSignals);
    if (patch.defaultQuality !== undefined && QUALITIES.has(patch.defaultQuality)) rec.defaultQuality = patch.defaultQuality;
    if (patch.ifbEnabled !== undefined) rec.ifbEnabled = !!patch.ifbEnabled;
    if (patch.allowTalkback !== undefined) rec.allowTalkback = !!patch.allowTalkback;
    if (patch.revoked !== undefined) rec.revoked = !!patch.revoked;
    if (patch.clearPin) {
      rec.pinHash = null;
    } else if (patch.pin !== undefined && String(patch.pin).trim() !== '') {
      const pin = String(patch.pin).trim();
      if (pin.length < 4 || pin.length > 16) {
        throw Object.assign(new Error('PIN deve ter entre 4 e 16 caracteres.'), { status: 400 });
      }
      rec.pinHash = hashPin(pin);
    }
    rec.updatedAt = Date.now();
    this._save();
    return this.publicDto(rec, true);
  }

  revoke(studioId, id, revoked = true) {
    return this.update(studioId, id, { revoked: !!revoked });
  }

  rotateToken(studioId, id) {
    const rec = this.items.get(id);
    if (!rec || rec.studioId !== studioId) {
      throw Object.assign(new Error('Receptor não encontrado.'), { status: 404 });
    }
    this.byToken.delete(rec.token);
    rec.token = makeToken();
    rec.revoked = false;
    rec.updatedAt = Date.now();
    this.byToken.set(rec.token, rec.id);
    for (const [k, v] of this.tickets.entries()) {
      if (v.rxId === rec.id) this.tickets.delete(k);
    }
    this._save();
    return this.publicDto(rec, true);
  }

  remove(studioId, id) {
    const rec = this.items.get(id);
    if (!rec || rec.studioId !== studioId) {
      throw Object.assign(new Error('Receptor não encontrado.'), { status: 404 });
    }
    this.byToken.delete(rec.token);
    this.items.delete(id);
    for (const [k, v] of this.tickets.entries()) {
      if (v.rxId === id) this.tickets.delete(k);
    }
    for (const [cid, info] of this.live.entries()) {
      if (info.rxId === id) this.live.delete(cid);
    }
    this._save();
    return { ok: true, id };
  }

  issueTicket(rxId) {
    this._purgeTickets();
    const ticket = crypto.randomBytes(20).toString('base64url');
    this.tickets.set(ticket, { rxId, expiresAt: Date.now() + 12 * 3600_000 });
    return ticket;
  }

  verifyPin(token, pin, ip = 'unknown') {
    const rec = this.getByToken(token);
    if (!rec) return { ok: false, code: 'not-found', message: 'Receptor não encontrado.' };
    if (rec.revoked) return { ok: false, code: 'revoked', message: 'Este link de receptor foi revogado pelo estúdio.' };
    if (!rec.pinHash) return { ok: true, ticket: this.issueTicket(rec.id), receiver: this.publicDto(rec, false) };
    const rateKey = `${ip}:${rec.id}`;
    if (!this._checkPinRate(rateKey)) {
      return { ok: false, code: 'rate-limit', message: 'Muitas tentativas de PIN. Aguarde 1 minuto.' };
    }
    if (!verifyPinHash(pin, rec.pinHash)) {
      this._bumpPinFail(rateKey);
      return { ok: false, code: 'bad-pin', message: 'PIN incorreto.' };
    }
    this.pinAttempts.delete(rateKey);
    return { ok: true, ticket: this.issueTicket(rec.id), receiver: this.publicDto(rec, false) };
  }

  verifyJoin({ token, pin, ticket, ip = 'unknown' } = {}) {
    const rec = this.getByToken(token);
    if (!rec) return { ok: false, code: 'bad-token', message: 'Link do CastLink Receiver inválido ou expirado.' };
    if (rec.revoked) return { ok: false, code: 'rx-revoked', message: 'Acesso revogado pelo estúdio.' };
    if (!this.getStudio(rec.studioId)) return { ok: false, code: 'no-studio', message: 'Estúdio não encontrado.' };
    if (rec.pinHash) {
      this._purgeTickets();
      const tk = ticket ? this.tickets.get(String(ticket)) : null;
      const validTicket = tk && tk.rxId === rec.id && tk.expiresAt >= Date.now();
      if (!validTicket) {
        if (!pin) return { ok: false, code: 'pin-required', message: 'Este receptor exige PIN.' };
        const res = this.verifyPin(token, pin, ip);
        if (!res.ok) return res;
      }
    }
    rec.lastSeenAt = Date.now();
    this._scheduleSave(); // debounce de disco para evitar stall em reconexões 24/7
    return { ok: true, receiver: rec, info: this.publicDto(rec, false) };
  }

  // ---------- Telemetria viva ----------
  onJoined({ clientId, rxId, studioId, ip, mode, userAgent }) {
    this.live.set(clientId, {
      rxId,
      studioId,
      ip: safeText(ip, 64),
      mode: safeText(mode, 24) || 'web',
      userAgent: safeText(userAgent, 120),
      connectedAt: Date.now(),
      streams: [],
      stats: null,
      ifbTalking: false,
      outputs: [],
    });
  }

  onLeft({ clientId }) {
    this.live.delete(clientId);
  }

  onStats({ clientId, stats, streams }) {
    const info = this.live.get(clientId);
    if (!info) return;
    if (Array.isArray(streams)) info.streams = streams.slice(0, 24).map((x) => safeText(x, 120));
    if (stats && typeof stats === 'object') {
      info.stats = {
        at: Date.now(),
        rttMs: Number.isFinite(Number(stats.rttMs)) ? Math.round(Number(stats.rttMs)) : null,
        fps: Number.isFinite(Number(stats.fps)) ? Math.round(Number(stats.fps)) : null,
        mbps: Number.isFinite(Number(stats.mbps)) ? Number(Number(stats.mbps).toFixed(2)) : null,
        lossPct: Number.isFinite(Number(stats.lossPct)) ? Number(Number(stats.lossPct).toFixed(2)) : null,
        width: Number.isFinite(Number(stats.width)) ? Math.round(Number(stats.width)) : null,
        height: Number.isFinite(Number(stats.height)) ? Math.round(Number(stats.height)) : null,
        activeStreams: Number.isFinite(Number(stats.activeStreams)) ? Math.round(Number(stats.activeStreams)) : info.streams.length,
        iceState: safeText(stats.iceState, 24),
        usingTurn: !!stats.usingTurn,
      };
    }
  }

  onIfbTalk({ clientId, on }) {
    const info = this.live.get(clientId);
    if (info) info.ifbTalking = !!on;
  }

  onOutputs({ clientId, outputs }) {
    const info = this.live.get(clientId);
    if (info && Array.isArray(outputs)) info.outputs = outputs.slice(0, 16);
  }

  decklinkOutputPath() {
    const candidates = [
      process.env.CASTDECK_DECKLINK_OUTPUT || '',
      path.join(this.rootDir, 'build', 'vendor', 'win-x64', 'castdeck-decklink-output.exe'),
      path.join(this.rootDir, 'native', 'decklink-output', 'castdeck-decklink-output.exe'),
      path.join(this.rootDir, 'dist', 'castdeck-decklink-output.exe'),
    ].filter(Boolean);
    for (const p of candidates) {
      try { if (fs.existsSync(p)) return p; } catch {}
    }
    return '';
  }

  probeLocalOutputs({ refresh = false } = {}) {
    const decklink = probeDeckLinkDevices({ refresh });
    const outputHelper = this.decklinkOutputPath();
    const probeHelper = decklinkProbePath();
    return {
      platform: process.platform,
      arch: process.arch,
      decklink: {
        probeAvailable: !!probeHelper,
        outputHelperAvailable: !!outputHelper,
        outputHelperPath: outputHelper ? path.basename(outputHelper) : null,
        devices: decklink.map((d) => ({
          index: d.index,
          name: d.displayName || d.modelName || `DeckLink ${d.index}`,
          model: d.modelName || '',
          busyFlags: d.busyFlags ?? 0,
          hasSignal: !!d.hasSignal,
          canOutput: true,
        })),
      },
      protocols: {
        webrtc: true,
        hdmiMultiScreen: true,
        ndi: fs.existsSync(path.join(this.rootDir, 'native', 'ndi-bridge')),
        omt: fs.existsSync(path.join(this.rootDir, 'native', 'omt-bridge')),
      },
    };
  }
}

export function signalAllowed(allowedSignals, src) {
  if (!src) return false;
  if (!Array.isArray(allowedSignals) || !allowedSignals.length || allowedSignals.includes('*')) return true;
  if (allowedSignals.includes(src)) return true;
  if (src.startsWith('guest:') && allowedSignals.includes('guest:*')) return true;
  if (src.startsWith('gscreen:') && allowedSignals.includes('gscreen:*')) return true;
  return false;
}

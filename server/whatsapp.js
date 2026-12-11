// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Bridge local do WhatsApp (experimental): conecta como WhatsApp Web via Baileys, sem API oficial e sem
// enviar mensagens automaticamente. O host lê o QR, escolhe o que vai à fila e nada entra no ar sozinho.
// Isolado do resto do estúdio: se o WhatsApp cair, a live continua.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import pino from 'pino';

const MAX_MESSAGES = 300;
const MAX_TEXT = 1000;
const MAX_NAME = 80;
const AUTH_DIR = 'whatsapp-auth';
const MAX_AUDIO = 20 * 1024 * 1024;
const MAX_IMAGE = 20 * 1024 * 1024;
const MAX_VIDEO = 64 * 1024 * 1024;
const MAX_STICKER = 8 * 1024 * 1024;
const DEFAULT_SETTINGS = { audio: true, image: true, video: true, sticker: true };
const LOG = pino({ level: process.env.CASTDECK_WA_LOG || 'silent' });

const now = () => Date.now();
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

// O JID/pushName de um contato sem nome pode ser o próprio telefone (ou um LID
// numérico). Isso não deve vazar para a tela/transmissão.
function safeDisplayName(raw) {
  const s = clean(raw, MAX_NAME);
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 8 && /^[+\d\s().-]+$/.test(s)) return '';
  if (/^\d{8,}$/.test(s)) return '';
  return s;
}

// Extensões e MIME que o navegador consegue exibir de forma nativa. Qualquer
// coisa fora disso ainda entra como mensagem, mas sem mídia.
const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const AUDIO_MIME = new Set(['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/webm', 'audio/aac', 'audio/m4a']);

function extForMedia(kind, mime) {
  if (kind === 'sticker') {
    if (mime === 'image/gif') return 'gif';
    if (mime === 'image/apng') return 'apng';
    if (mime === 'video/webm') return 'webm';
    if (mime === 'video/mp4') return 'mp4';
    return 'webp';
  }
  if (kind === 'image') {
    if (mime === 'image/png') return 'png';
    if (mime === 'image/webp') return 'webp';
    if (mime === 'image/gif') return 'gif';
    return 'jpg';
  }
  if (kind === 'video') {
    if (mime === 'video/webm') return 'webm';
    if (mime === 'video/quicktime') return 'mov';
    return 'mp4';
  }
  if (mime === 'audio/mpeg') return 'mp3';
  if (mime === 'audio/mp4' || mime === 'audio/m4a') return 'm4a';
  if (mime === 'audio/wav') return 'wav';
  if (mime === 'audio/webm') return 'webm';
  if (mime === 'audio/aac') return 'aac';
  return 'ogg';
}

function mediaLimitFor(kind) {
  return kind === 'video' ? MAX_VIDEO : kind === 'image' ? MAX_IMAGE : kind === 'sticker' ? MAX_STICKER : MAX_AUDIO;
}

// Alguns stickers animados chegam com MIME genérico (ou WebM/MP4 com áudio);
// o conteúdo real decide como o navegador deve exibi-los.
function sniffVisualMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.slice(0, 6).toString('ascii') === 'GIF87a' || buf.slice(0, 6).toString('ascii') === 'GIF89a') return 'image/gif';
  if (buf[0] === 0x89 && buf.slice(1, 4).toString('ascii') === 'PNG') return 'image/png';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') return 'video/mp4';
  return null;
}


function unwrap(m) {
  let x = m?.message;
  for (let i = 0; i < 4 && x; i++) {
    x = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message || x.documentWithCaptionMessage?.message || x;
    if (!x?.ephemeralMessage && !x?.viewOnceMessage && !x?.viewOnceMessageV2 && !x?.documentWithCaptionMessage) break;
  }
  return x || {};
}

function contentOf(m) {
  const x = unwrap(m);
  if (x.conversation) return { kind: 'text', text: x.conversation };
  if (x.extendedTextMessage?.text) return { kind: 'text', text: x.extendedTextMessage.text };
  if (x.imageMessage) return { kind: 'image', text: x.imageMessage.caption || '' };
  if (x.videoMessage) return { kind: 'video', text: x.videoMessage.caption || '' };
  if (x.audioMessage) return { kind: 'audio', text: '' };
  if (x.documentMessage) return { kind: 'document', text: x.documentMessage.fileName || x.documentMessage.caption || '' };
  if (x.stickerMessage) return { kind: 'sticker', text: '' };
  return { kind: 'unsupported', text: '' };
}

function isGroup(jid) {
  return typeof jid === 'string' && jid.endsWith('@g.us');
}

export class WhatsAppService {
  constructor({ dataDir }) {
    this.dataDir = path.join(dataDir, 'whatsapp');
    this.authDir = path.join(this.dataDir, AUTH_DIR);
    this.mediaDir = path.join(this.dataDir, 'media');
    this.file = path.join(this.dataDir, 'messages.jsonl');
    this.settingsFile = path.join(this.dataDir, 'settings.json');
    this.settings = { ...DEFAULT_SETTINGS };
    this.status = 'off';
    this.qr = null;
    this.error = null;
    this.account = null;
    this.messages = [];
    this.seen = new Set();
    this.chats = new Map();
    this.sock = null;
    this.userClosed = false;
    this.reconnectTimer = null;
    this.startedAt = null;
    this.retries = 0;
    this.hadQr = false;
    this.everOpened = false;
    this.sockToken = 0;
    this.starting = null;
    this.closing = null;
    this.loggedOutResets = 0;
  }

  async resetAuth() {
    // Sessão encerrada/inválida: apaga as credenciais locais para o próximo
    // connect gerar um QR novo, em vez de reutilizar uma sessão fantasma.
    await fs.rm(this.authDir, { recursive: true, force: true }).catch(() => {});
    await fs.mkdir(this.authDir, { recursive: true }).catch(() => {});
    this.qr = null;
  }

  async closeSock() {
    if (this.closing) return this.closing;
    const sock = this.sock;
    this.sock = null;
    if (!sock) return;
    this.closing = (async () => {
      try { await sock.end?.(new Error('CastDeck: conexão substituída')); } catch {}
      try { sock.ws?.close?.(); } catch {}
    })().finally(() => { this.closing = null; });
    return this.closing;
  }

  async init() {
    await fs.mkdir(this.dataDir, { recursive: true }).catch(() => {});
    await fs.mkdir(this.mediaDir, { recursive: true }).catch(() => {});
    try {
      const raw = JSON.parse(await fs.readFile(this.settingsFile, 'utf8'));
      this.settings = this.normalizeSettings(raw);
    } catch {}
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      for (const line of raw.split('\n').filter(Boolean).slice(-MAX_MESSAGES)) {
        try {
          const m = JSON.parse(line);
          if (m?.id) {
            this.messages.push(m);
            this.seen.add(m.id);
          }
        } catch {}
      }
      this.messages.sort((a, b) => b.at - a.at);
    } catch {}
  }

  normalizeSettings(raw) {
    const s = (raw && typeof raw === 'object') ? raw : {};
    return {
      audio: s.audio !== false,
      image: s.image !== false,
      video: s.video !== false,
      sticker: s.sticker !== false,
    };
  }

  async setSettings(patch) {
    this.settings = this.normalizeSettings({ ...this.settings, ...(patch || {}) });
    await fs.writeFile(this.settingsFile, JSON.stringify(this.settings, null, 2), 'utf8').catch(() => {});
    return this.settings;
  }

  info() {
    return {
      status: this.status,
      qr: this.qr,
      error: this.error,
      account: this.account,
      chats: [...this.chats.values()],
      messages: this.messages.map(({ mediaFile, ...m }) => ({
        ...m,
        mediaUrl: mediaFile ? `/api/whatsapp/media/${encodeURIComponent(m.id)}` : undefined,
      })),
      startedAt: this.startedAt,
      experimental: true,
      settings: { ...this.settings },
    };
  }

  media(id) {
    const m = this.messages.find((x) => x.id === id);
    if (!m?.mediaFile) return null;
    const file = path.resolve(this.mediaDir, m.mediaFile);
    if (!file.startsWith(path.resolve(this.mediaDir) + path.sep)) return null;
    return { file, mime: m.mediaMime || 'application/octet-stream' };
  }

  async append(m) {
    try {
      await fs.appendFile(this.file, JSON.stringify(m) + '\n', 'utf8');
    } catch {}
  }

  add(msg) {
    if (!msg?.id || this.seen.has(msg.id)) return;
    this.seen.add(msg.id);
    this.messages.unshift(msg);
    if (this.messages.length > MAX_MESSAGES) {
      for (const old of this.messages.splice(MAX_MESSAGES)) this.seen.delete(old.id);
    }
    const c = this.chats.get(msg.chatId) || { id: msg.chatId, name: safeDisplayName(msg.chatName) || safeDisplayName(msg.name), group: msg.group, at: 0, unread: 0 };
    c.name = safeDisplayName(msg.chatName) || safeDisplayName(c.name) || safeDisplayName(msg.name);
    c.group = msg.group;
    c.at = msg.at;
    c.unread = (c.unread || 0) + 1;
    this.chats.set(msg.chatId, c);
    this.append(msg);
    return msg;
  }

  setStatus(s, error = null) {
    this.status = s;
    if (error !== undefined) this.error = error;
    if (s !== 'qr') this.qr = null;
  }

  async ingestMessage(m) {
    if (!m?.message || m.key?.fromMe) return;
    const jid = m.key?.remoteJid;
    if (!jid || jid === 'status@broadcast') return;
    const content = contentOf(m);
    if (!content.text && content.kind === 'unsupported') return;
    if (content.kind !== 'text' && this.settings[content.kind] === false) return;
    const group = isGroup(jid);
    const chat = this.chats.get(jid);
    const chatName = group
      ? (safeDisplayName(m.chatName) || safeDisplayName(chat?.name))
      : (safeDisplayName(m.pushName) || safeDisplayName(chat?.name));
    let mediaFile = null;
    let mediaMime = null;
    let mediaW = 0;
    let mediaH = 0;
    let dur = 0;
    if (content.kind === 'audio' || content.kind === 'image' || content.kind === 'video' || content.kind === 'sticker') {
      const raw = unwrap(m);
      const spec = content.kind === 'audio' ? raw.audioMessage : content.kind === 'image' ? raw.imageMessage : content.kind === 'video' ? raw.videoMessage : raw.stickerMessage;
      const fallback = content.kind === 'audio' ? 'audio/ogg' : content.kind === 'image' ? 'image/jpeg' : content.kind === 'video' ? 'video/mp4' : 'image/webp';
      const declared = String(spec?.mimetype || fallback).split(';')[0].toLowerCase();
      const allowed = content.kind === 'audio' ? AUDIO_MIME : content.kind === 'image' ? IMAGE_MIME : content.kind === 'video' ? VIDEO_MIME : new Set(['image/webp', 'image/gif', 'image/apng', 'video/webm', 'video/mp4']);
      mediaMime = allowed.has(declared) ? declared : fallback;
      mediaW = Math.max(0, Math.min(4096, Number(spec?.width) || 0));
      mediaH = Math.max(0, Math.min(4096, Number(spec?.height) || 0));
      dur = content.kind === 'audio' ? Number(spec?.seconds || 0) : content.kind === 'video' ? Number(spec?.seconds || 0) : 0;
      const limit = mediaLimitFor(content.kind);
      const declaredSize = Number(spec?.fileLength || 0);
      // O WhatsApp às vezes não informa fileLength; tenta baixar e confere o
      // tamanho real antes de gravar. Assim uma imagem/vídeo gigante não fica
      // na memória do servidor nem entra no disco sem limite.
      if ((!declaredSize || declaredSize <= limit) && this.downloadMedia) {
        try {
          const buf = await this.downloadMedia(m, 'buffer', {}, { logger: LOG, reuploadRequest: this.sock?.updateMediaMessage });
          if (buf?.length && buf.length <= limit) {
            const sniffed = sniffVisualMime(buf);
            if (sniffed && (content.kind === 'sticker' || content.kind === 'image' || content.kind === 'video')) mediaMime = sniffed;
            mediaFile = `${crypto.randomUUID()}.${extForMedia(content.kind, mediaMime)}`;
            await fs.writeFile(path.join(this.mediaDir, mediaFile), buf);
          } else if (buf?.length) {
            LOG.debug?.(`${content.kind} ignorado: ${buf.length} bytes > ${limit}`);
          }
        } catch (e) {
          LOG.debug?.(`${content.kind} download: ` + (e?.message || e));
        }
      }
    }
    this.add({
      id: String(m.key.id || '').slice(0, 120),
      chatId: jid,
      chatName,
      name: safeDisplayName(m.pushName) || chatName,
      group,
      kind: content.kind,
      text: clean(content.text, MAX_TEXT),
      at: (Number(m.messageTimestamp) || now() / 1000) * 1000,
      audio: content.kind === 'audio',
      dur: Math.max(0, Math.min(600, dur)),
      ...(mediaW ? { mediaW, mediaH } : {}),
      ...(mediaFile ? { mediaFile, mediaMime } : {}),
    });
  }

  scheduleReconnect() {
    if (this.userClosed || this.status === 'logged-out' || this.status === 'error') return;
    clearTimeout(this.reconnectTimer);
    if (this.retries >= 5) {
      this.setStatus('error', 'Não foi possível conectar. Use “Limpar sessão” e tente novamente.');
      return;
    }
    const delay = Math.min(8000, 1200 * Math.min(5, 2 ** this.retries));
    this.retries += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.startSocket().catch(() => {});
    }, delay);
  }

  async startSocket() {
    if (this.starting) return this.starting;
    this.starting = this._startSocket().finally(() => { this.starting = null; });
    return this.starting;
  }

  async _startSocket() {
    const token = ++this.sockToken;
    await this.closeSock();
    this.sock = null;
    this.hadQr = false;
    this.setStatus('connecting', null);
    this.startedAt ||= now();
    try {
      const mod = await import('@whiskeysockets/baileys');
      const { makeWASocket, useMultiFileAuthState, Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion } = mod;
      this.downloadMedia = downloadMediaMessage;
      // A versão do WhatsApp Web muda com frequência. Fixar a versão embutida no
      // Baileys causa falha 405 ("registration") e o usuário fica preso em
      // "Conectando"/"Sessão encerrada" gerando sockets fantasma.
      let waVersion;
      try {
        const latest = await fetchLatestBaileysVersion();
        if (latest?.version?.length === 3) waVersion = latest.version;
      } catch (e) {
        LOG.debug?.('fetchLatestBaileysVersion: ' + (e?.message || e));
      }
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      const sock = makeWASocket({
        auth: state,
        ...(waVersion ? { version: waVersion } : {}),
        logger: LOG,
        printQRInTerminal: false,
        browser: Browsers.ubuntu('CastDeck Local'),
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });
      this.sock = sock;
      this.DisconnectReason = DisconnectReason;
      if (this.sockToken !== token) {
        try { await sock.end?.(new Error('CastDeck: conexão antiga')); } catch {}
        return this.info();
      }

      const current = () => this.sockToken === token && this.sock === sock;
      sock.ev.on('creds.update', (creds) => {
        if (current()) saveCreds(creds).catch(() => {});
      });
      sock.ev.on('connection.update', (u) => {
        if (!current()) return;
        if (u.qr) {
          this.hadQr = true;
          this.qr = u.qr;
          this.setStatus('qr', null);
        }
        if (u.connection === 'open') {
          this.everOpened = true;
          this.retries = 0;
          this.loggedOutResets = 0;
          this.setStatus('connected', null);
          this.account = {
            name: clean(sock.user?.name || sock.user?.verifiedName || '', MAX_NAME),
            phone: clean(String(sock.user?.id || '').split(':')[0].split('@')[0], 30),
          };
        }
        if (u.connection === 'close') {
          const code = u.lastDisconnect?.error?.output?.statusCode;
          const loggedOut = code === DisconnectReason?.loggedOut;
          this.sock = null;
          this.account = null;
          if (this.userClosed) {
            this.setStatus('off', null);
          } else if (loggedOut) {
            this.handleLoggedOut(token).catch((e) => LOG.debug?.('loggedOut: ' + (e?.message || e)));
          } else {
            // Antes de ver QR/conectar, um "close" é só o baileys tentando outra rota: reconecta em silêncio.
            this.setStatus('connecting', this.everOpened || this.hadQr ? 'Conexão caiu; tentando reconectar…' : null);
            this.scheduleReconnect();
          }
        }
      });

      sock.ev.on('messages.upsert', ({ messages }) => {
        if (!current()) return;
        for (const m of messages || []) {
          this.ingestMessage(m).catch((e) => LOG.debug?.('ingest: ' + (e?.message || e)));
        }
      });

      sock.ev.on('contacts.upsert', (contacts) => {
        if (!current()) return;
        for (const c of contacts || []) {
          const jid = c.id;
          if (!jid) continue;
          const cur = this.chats.get(jid) || { id: jid, name: safeDisplayName(c.notify) || safeDisplayName(c.name), group: false, at: 0, unread: 0 };
          cur.name = safeDisplayName(c.name) || safeDisplayName(c.notify) || safeDisplayName(cur.name);
          this.chats.set(jid, cur);
        }
      });
      sock.ev.on('chats.upsert', (chats) => {
        if (!current()) return;
        for (const c of chats || []) {
          if (!c.id) continue;
          const cur = this.chats.get(c.id) || { id: c.id, name: safeDisplayName(c.name), group: isGroup(c.id), at: 0, unread: 0 };
          cur.name = safeDisplayName(c.name) || safeDisplayName(cur.name);
          cur.group = isGroup(c.id);
          this.chats.set(c.id, cur);
        }
      });
    } catch (e) {
      if (this.sockToken === token) {
        this.sock = null;
        this.setStatus('error', 'Falha ao iniciar o bridge: ' + (e.message || e.name));
        if (!this.userClosed) this.scheduleReconnect();
      }
      throw e;
    }
    return this.info();
  }

  async handleLoggedOut(token) {
    if (this.userClosed) {
      this.setStatus('off', null);
      return;
    }
    if (this.sockToken !== token) return;
    this.retries = 0;
    if (this.loggedOutResets >= 2) {
      this.setStatus('error', 'Sessão anterior encerrada e sem QR novo. Use “Limpar sessão” e conecte de novo.');
      return;
    }
    this.loggedOutResets += 1;
    this.qr = null;
    this.setStatus('connecting', 'Sessão anterior encerrada; preparando um novo QR…');
    await this.closeSock();
    await this.resetAuth();
    if (this.userClosed) {
      this.setStatus('off', null);
      return;
    }
    // Se o close chegou durante a inicialização, espera o start atual terminar
    // para não devolver o mesmo promise e acabar sem socket/QR algum.
    if (this.starting) await this.starting.catch(() => {});
    // Uma única tentativa automática com credenciais limpas: o próximo estado é QR.
    await this.startSocket().catch((e) => {
      this.setStatus('error', 'Falha ao gerar novo QR: ' + (e.message || e.name));
    });
  }

  async connect() {
    if (this.starting) return this.starting;
    if (this.sock || this.status === 'connecting' || this.status === 'qr') return this.info();
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.retries = 0;
    this.loggedOutResets = 0;
    this.userClosed = false;
    // Sessão encerrada/erro: limpa credenciais antigas antes de abrir o socket.
    if (this.status === 'logged-out' || this.status === 'error') await this.resetAuth();
    return this.startSocket();
  }

  async disconnect() {
    this.userClosed = true;
    this.sockToken += 1;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.retries = 0;
    this.loggedOutResets = 0;
    await this.closeSock();
    this.account = null;
    this.setStatus('off', null);
    return this.info();
  }

  async logout() {
    this.userClosed = true;
    this.sockToken += 1;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.retries = 0;
    this.loggedOutResets = 0;
    const sock = this.sock;
    this.sock = null;
    try {
      await sock?.logout();
    } catch {}
    try { await sock?.end?.(new Error('CastDeck: sessão removida')); } catch {}
    await this.resetAuth();
    this.account = null;
    this.setStatus('off', 'Sessão removida. Gere um novo QR Code para conectar outro número.');
    return this.info();
  }

  async clear() {
    this.messages = [];
    this.seen.clear();
    this.chats.clear();
    await fs.rm(this.file, { force: true }).catch(() => {});
    await fs.rm(this.mediaDir, { recursive: true, force: true }).catch(() => {});
    await fs.mkdir(this.mediaDir, { recursive: true }).catch(() => {});
    return this.info();
  }
}

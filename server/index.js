// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// CastDeck Local – servidor principal.
//  http://localhost:3000        -> painel + estúdio (somente neste PC)
//  https://<ip-lan>:3443        -> convidados na mesma rede
//  https://xxxx.trycloudflare.com -> convidados em qualquer lugar (túnel Cloudflare automático)
import express from 'express';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import fsSync from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { WebSocketServer } from 'ws';
import { killAllChildrenSync, trackChild } from './child-procs.js';
import { Store } from './store.js';
import { lanIps } from './net.js';
import { getCertificate } from './certs.js';
import { SignalingHub } from './signaling.js';
import { BroadcastManager, PRESETS } from './broadcast.js';
import { probeFfmpeg, resolveFfmpeg } from './ffmpeg.js';
import { HardwareVideo } from './hwvideo.js';
import { describeSoc } from './soc.js';
import { Deps } from './deps.js';
import { Tunnel } from './tunnel.js';
import { Ingest } from './ingest.js';
import { IfbHub } from './ifb.js';
import { WhatsAppCalls } from './wa-call.js';
import { TARGET, dataDir, recordingsDir, openFolder, revealFile, openFile, openBrowser, openAppWindow, pickFolder, setWindowTopmost } from './platform.js';
import { isFinalizing, cleanupTemp, isFragmented, finalizeRecording, needsCompatibility } from './recordings.js';
import { parseFeed } from './feeds.js';
import { PollHub } from './polls.js';
import { MsgHub } from './messages.js';
import { RaffleHub } from './raffles.js';
import { Updater } from './updater.js';
import { mountObsBridge } from './obs-bridge.js';
import { mountObsUpdate } from './obs-update.js';
import { WhatsAppService } from './whatsapp.js';
import { Ytdlp } from './ytdlp.js';
import { DskHost } from './dsk.js';
import { CefBrowserHost } from './cef.js';
import { CaptureServer } from './capture.js';
import { NdiOutputServer, NdiSourceServer, NdiTestSender } from './ndi.js';
import { OmtSourceServer, OmtTestSender } from './omt.js';
import { AsioService, normalizeClsid } from './asio.js';
import { AirPlayManager } from './airplay.js';
import { MiracastManager } from './miracast.js';
import { onvifProbe, onvifCommand, onvifDiscover } from './onvif.js';
import { viscaProbe, viscaCommand } from './ptz-visca.js';
import { MultiRecorder } from './multirec.js';
import { SocialScraper } from './social-scraper.js';
import { ReplayStore } from './replay.js';
import { CaptionService } from './caption.js';
import { Secrets } from './secrets.js';
import { Connections } from './connections.js';
import { PluginManager } from './plugins.js';
import { criarApiV1 } from './api-v1.js';
import { Author, documentacao } from './plugin-author.js';
import { ReceiverStore } from './receivers.js';
import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';

async function main() {
  // Mantém o servidor vivo e registra a causa em vez de o app fechar silenciosamente
  // quando um pipeline de mídia (NDI/FFmpeg) lança uma exceção assíncrona.
  process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e?.stack || e));
  process.on('uncaughtException', (e) => console.error('[uncaughtException]', e?.stack || e));


  const packaged = !!process.pkg;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.resolve(__dirname, '..');
  const PUBLIC = path.join(ROOT, 'public'); // dentro do .exe fica no snapshot
  // CASTDECK_DATA/CASTDECK_RECORDINGS (só no modo dev): servidor com dados limpos, ex.: gravar o tutorial sem os estúdios dos testes
  const DATA = packaged ? dataDir() : path.resolve(process.env.CASTDECK_DATA || path.join(ROOT, 'data'));
  const DEFAULT_RECORDINGS = packaged ? recordingsDir() : path.resolve(process.env.CASTDECK_RECORDINGS || path.join(ROOT, 'recordings'));
  const BIN = path.join(DATA, 'bin');
  let HTTP_PORT = Number(process.env.PORT) || 3000;
  let HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
  // versão única (package.json): embutida pelo build-exe; em desenvolvimento, lida do arquivo
  // eslint-disable-next-line no-undef
  // rodando do código-fonte, CASTDECK_VERSION=1.0.0 simula uma versão antiga (teste do aviso de atualização)
  const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : process.env.CASTDECK_VERSION || await fs.readFile(path.join(ROOT, 'package.json'), 'utf8').then((t) => JSON.parse(t).version).catch(() => 'dev');

  const isLoopback = (addr = '') => addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';

  // "Local" = veio de fato deste PC. O cloudflared conecta via loopback, então o IP sozinho NÃO basta:
  // tráfego do túnel traz cabeçalhos cf-*/x-forwarded-* e o Host é o domínio público.
  // Checar o Host também bloqueia ataques de DNS rebinding contra o painel.
  function isLocalReq(req) {
    const h = req.headers;
    if (!isLoopback(req.socket.remoteAddress)) return false;
    if (h['cf-connecting-ip'] || h['cf-ray'] || h['x-forwarded-for'] || h['x-forwarded-host']) return false;
    return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(h.host || '');
  }

  // ---------- bootstrap ----------
  const store = new Store(DATA);
  const ndiEnabled = () => store.getSettings().ndiEnabled === true;
  // pasta das gravações: escolhida pelo usuário (Sistema → Pasta das gravações) ou a padrão
  const recDir = () => store.getSettings().recordingsDir || DEFAULT_RECORDINGS;
  await store.load();
  cleanupTemp(recDir());
  // FFmpeg e cloudflared vêm embutidos no executável (build/vendor/<sistema-arquitetura>/)
  const deps = new Deps(BIN, path.join(ROOT, 'build', 'vendor', TARGET));
  await deps.installBundled();
  const tunnel = new Tunnel(deps, () => store.getSettings().tunnelProvider || 'cloudflare');

  const ffmpegInfo = { path: 'ffmpeg', available: false, version: null, encoders: [], installing: false };
  // aceleração por SoC (Rockchip MPP): instala o FFmpeg certo em data/bin e expõe em /api/hw
  const hwVideo = new HardwareVideo({ dataBin: BIN });
  const ytdlp = new Ytdlp({ deps, ffmpegInfo, dataDir: DATA, recordingsDir: recDir });
  async function detectFfmpeg() {
    // o SoC decide a ordem dos candidatos (ex.: data/bin/ffmpeg-rockchip antes do genérico embutido)
    const info = await resolveFfmpeg({
      dataBin: BIN,
      embedded: deps.exists('ffmpeg') ? deps.localPath('ffmpeg') : '',
      probeFile: path.join(DATA, 'ffmpeg-probe.json'),
    });
    if (info.available) {
      Object.assign(ffmpegInfo, info, { installing: false });
      if (!ffmpegInfo.encoders.some((e) => e.id === 'libx264')) ffmpegInfo.encoders.unshift({ id: 'libx264', label: 'CPU (x264)', hw: false });
      console.log(
        `[boot] FFmpeg ${info.version} (${describeSoc(info.soc)}) | encoder: ${info.escolhido} | encoders: ${ffmpegInfo.encoders.map((e) => e.id).join(', ')}`,
      );
      return true;
    }
    return false;
  }
  console.log('[boot] verificando FFmpeg e encoders de hardware…');
  if (!(await detectFfmpeg())) {
    console.warn('[boot] FFmpeg não encontrado – baixando automaticamente…');
    ffmpegInfo.installing = true;
    ffmpegInfo.error = 'Baixando o FFmpeg…';
    deps
      .ensure('ffmpeg')
      .then(detectFfmpeg)
      .catch((e) => {
        ffmpegInfo.installing = false;
        ffmpegInfo.error = 'Falha ao baixar o FFmpeg: ' + e.message;
        console.warn('[boot] ' + ffmpegInfo.error);
      });
  }

  const receivers = new ReceiverStore({
    dataDir: DATA,
    getStudio: (id) => store.getStudio(id),
    rootDir: ROOT,
  });

  const hub = new SignalingHub({
    studioExists: (id) => !!store.getStudio(id),
    outKey: (id) => store.studioOutKey(id),
    remoteKey: (id) => store.studioRemoteKey(id),
    intercomKey: (id) => store.studioIntercomKey(id),
    verifyReceiver: (args) => receivers.verifyJoin(args),
    onReceiverEvent: (event, payload) => {
      if (event === 'joined') receivers.onJoined(payload);
      else if (event === 'left') receivers.onLeft(payload);
      else if (event === 'stats') receivers.onStats(payload);
      else if (event === 'ifb-talk') receivers.onIfbTalk(payload);
      else if (event === 'outputs') receivers.onOutputs(payload);
    },
    // chat interno do estúdio (host + convidados) também alimenta os plugins e a API v1
    // snapshot publicado pelo host também vai para o SSE da API (Companion/automação)
    onState: (id, estado) => {
      try {
        apiV1?.publicar({ tipo: 'state', estudio: id, estado, em: new Date().toISOString() });
      } catch { }
    },
    onChat: (msg) => {
      try {
        plugins?.emitirEvento("chat", {
          usuario: msg?.name || msg?.role || "convidado",
          texto: msg?.text || "",
          rede: "estudio",
          args: String(msg?.text || "").trim().split(/\s+/).slice(1),
        }).catch(() => { });
      } catch { }
      try {
        apiV1?.publicar({ tipo: 'chat', usuario: msg?.name || '', texto: msg?.text || '', rede: 'estudio', em: new Date().toISOString() });
      } catch { }
    },
  });
  // entradas e saídas RTMP/SRT/WebRTC (MediaMTX embutido)
  const ingest = new Ingest({ deps, store, ffmpegInfo, dataDir: DATA, lanIps });
  const broadcasts = new BroadcastManager({ ffmpegInfo, recordingsDir: recDir, store, ingest });
  const ifb = new IfbHub({ store, ingest });
  const waCalls = new WhatsAppCalls({ root: ROOT, dataDir: DATA, log: console.log });
  // início/fim de live -> eventos de plugin
  broadcasts.on?.('started', (b) => {
    plugins.emitirEvento('live', { acao: 'iniciou', studioId: b?.studioId || b?.studio?.id || '' }).catch(() => { });
    try {
      apiV1.publicar({ tipo: 'live', acao: 'iniciou', estudio: b?.studioId || b?.studio?.id || '', em: new Date().toISOString() });
    } catch { }
  });
  broadcasts.on?.('ended', (b) => {
    plugins.emitirEvento('live', { acao: 'encerrou', studioId: b?.studioId || b?.studio?.id || '' }).catch(() => { });
    try {
      apiV1.publicar({ tipo: 'live', acao: 'encerrou', estudio: b?.studioId || b?.studio?.id || '', em: new Date().toISOString() });
    } catch { }
  });

  const multirec = new MultiRecorder({ recordingsDir: recDir, ffmpegPath: () => ffmpegInfo.path, encoders: () => ffmpegInfo.encoders, soc: () => ffmpegInfo.soc || null });
  const ndiOutput = new NdiOutputServer({ root: ROOT, ffmpegPath: ffmpegInfo.path, binDir: BIN });
  const pollHub = new PollHub();
  const msgHub = new MsgHub();
  const raffleHub = new RaffleHub();
  const ndiSource = new NdiSourceServer({ root: ROOT, ffmpegPath: ffmpegInfo.path, ingest, binDir: BIN });
  const ndiTest = new NdiTestSender({ root: ROOT, binDir: BIN });
  const omtSource = new OmtSourceServer({ root: ROOT, ffmpegPath: ffmpegInfo.path, ingest, binDir: BIN });
  const omtTest = new OmtTestSender({ root: ROOT, binDir: BIN });
  // ASIO nativo (drivers ASIO x64 do Windows): bridge Rust castdeck-asio + WebSockets locais
  const asio = new AsioService({ root: ROOT, binDir: BIN, logger: console, store });
  const airplay = new AirPlayManager({ ingest, store, ffmpegInfo, root: ROOT, binDir: BIN });
  const miracast = new MiracastManager({ ingest, store, ffmpegInfo, root: ROOT, binDir: BIN, dataDir: DATA });
  const whatsapp = new WhatsAppService({ dataDir: DATA });
  await whatsapp.init();
  // Conexões OAuth (tudo local): cofre cifrado em data/secrets.enc + adaptadores das plataformas.
  // Nenhum token sai do PC; a única conversa externa é com a própria plataforma ao autorizar/criar a live.
  const secrets = new Secrets(DATA);
  const connections = new Connections({ secrets, store, openBrowser });
  // autorizações em andamento (device flow/loopback) e o último erro por plataforma, para a UI consultar
  const pendingConnections = new Map();
  const pendingError = new Map();
  // nome da plataforma no releases.json do site (verificação/instalação de atualizações).
  // O app empacotado em CastDeck.app (DMG universal) usa 'macos-dmg' e se atualiza pelo
  // GitHub; os binários brutos macos-arm64 / macos-x64 continuam no fluxo antigo do site.
  const MAC_APP_BUNDLE = process.platform === 'darwin' && /\.app\/Contents\//.test(process.execPath || '');
  const UPDATE_TARGET = MAC_APP_BUNDLE ? 'macos-dmg' : TARGET.replace(/^win-/, 'windows-') + (process.env.APPIMAGE ? '-appimage' : '');
  const updater = new Updater({ dataDir: DATA, target: UPDATE_TARGET, version: APP_VERSION, packaged });

  // ---------- HTTP app ----------
  const app = express();
  app.disable('x-powered-by');
  // headers básicos: o painel não deve ser embutido por terceiros e respostas não devem ser "adivinhadas"
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });
  // 2 MB cobre o áudio de recado (~1,2 MB em base64) sem deixar o parser global aceitar 25 MB do túnel.
  app.use(express.json({ limit: '2mb' }));

  const localOnly = (req, res, next) => {
    if (isLocalReq(req)) return next();
    res.status(403).json({ error: 'Disponível apenas no PC do estúdio (localhost).' });
  };

  // CSRF: loopback + Host não impedem uma página externa de fazer POST em localhost. Exige que a
  // origem do navegador seja o próprio painel. Requisições de processos locais (sem Origin) continuam válidas.
  function apiOriginGuard(req, res, next) {
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'same-site' && site !== 'none') {
      return res.status(403).json({ error: 'Origem não permitida.' });
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        const u = new URL(origin);
        if (!/^https?:$/.test(u.protocol) || u.host.toLowerCase() !== String(req.headers.host || '').toLowerCase()) {
          return res.status(403).json({ error: 'Origem não permitida.' });
        }
      } catch {
        return res.status(403).json({ error: 'Origem não permitida.' });
      }
    }
    next();
  }

  // Limite de escrita administrativa: evita que uma página/aba em loop ou um script local sature o servidor.
  const apiRate = new Map();
  function apiWriteLimit(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const key = req.socket.remoteAddress || 'local';
    const now = Date.now();
    const b = apiRate.get(key);
    if (!b || now - b.start > 60_000) apiRate.set(key, { start: now, n: 1 });
    else if (++b.n > 600) return res.status(429).json({ error: 'Muitas alterações em pouco tempo. Aguarde.' });
    next();
  }

  // Painel e estúdio: só no próprio PC. Convidados só acessam /join.
  app.get(['/', '/index.html'], localOnly, (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));
  app.get('/studio/:id', localOnly, (req, res) => res.sendFile(path.join(PUBLIC, 'studio.html')));
  // Dock do OBS: abre o estúdio do CastDeck (cria o primeiro se não existir).
  app.get('/obs-studio', localOnly, (req, res) => {
    let s = (store.listStudios() || [])[0];
    if (!s) s = store.createStudio('OBS');
    res.redirect(`/studio/${s.id}?obs=1`);
  });
  app.get(['/replay', '/replay.html'], localOnly, (req, res) => res.sendFile(path.join(PUBLIC, 'replay.html')));
  app.get(['/pad', '/pad.html'], localOnly, (req, res) => res.sendFile(path.join(PUBLIC, 'pad.html')));
  app.get('/join/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'join.html')));
  // câmera remota: celular/aparelho que só envia vídeo para o estúdio (link/QR em "＋ Câmera")
  app.get('/cam/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'cam.html')));
  // intercom de produção (câmeras/repórteres): página própria, áudio bidirecional
  app.get('/intercom/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'intercom.html')));
  // página pública de votação (QR Code da enquete)
  app.get('/vote/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'vote.html')));
  // página pública de mensagens do público (QR Code da caixa de mensagens: texto curto ou áudio)
  app.get('/msg/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'msg.html')));
  // página pública de sorteio ao vivo (QR Code)
  app.get('/raffle/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'raffle.html')));
  // saídas individuais para OBS/vMix (fonte de navegador); fora deste PC exigem a chave do link
  app.get('/out/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'out.html')));
  // CastLink Receiver (receptor dedicado: multiview, HDMI limpo, DeckLink/SDI e IFB isolado)
  app.get('/rx/:token', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(PUBLIC, 'rx.html')); });
  app.get('/receiver', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(PUBLIC, 'rx.html')); });
  // player WebRTC (WHEP) para reproduzir saídas ou entradas RTMP/SRT em navegador externo/LAN
  app.get('/player/:key', (req, res) => res.sendFile(path.join(PUBLIC, 'player.html')));
  app.get('/remote/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'remote.html')));
  app.get('/pad-remote/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'pad-remote.html')));
  app.get('/ar-remote/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'ar-remote.html')));
  app.get('/ar-out/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'ar-out.html')));

  // ---------- Cast AR Controle Remoto & Saída via Link (LAN/túnel, autenticado por chave do estúdio) ----------
  const arRemoteStore = new Map(); // studioId -> { state, frame, ts, viewerTs, outPgmBuf, outPgmMime, outPgmSeq, outPgmWaiters, outAlphaBuf, outAlphaMime, outAlphaSeq, outAlphaWaiters, outViewerTs, outAlphaViewerTs, cmds: [] }
  function arRemoteAuth(req, res) {
    const id = String(req.params.id || '').trim();
    const s = store.getStudio(id);
    if (!s) { res.status(404).json({ error: 'Estúdio não encontrado.' }); return null; }
    const expected = String(store.studioOutKey(s.id) || '');
    const provided = String(req.query.key || req.headers['x-ar-key'] || '');
    if (!expected || provided !== expected) { res.status(401).json({ error: 'Chave inválida.' }); return null; }
    if (!arRemoteStore.has(s.id)) {
      arRemoteStore.set(s.id, {
        state: null, frame: '', ts: 0, viewerTs: 0,
        outPgmBuf: null, outPgmMime: 'image/jpeg', outPgmSeq: 0, outPgmWaiters: new Set(),
        outAlphaBuf: null, outAlphaMime: 'image/webp', outAlphaSeq: 0, outAlphaWaiters: new Set(),
        outViewerTs: 0, outAlphaViewerTs: 0, cmds: [],
      });
    }
    return arRemoteStore.get(s.id);
  }
  function notifyArOut(rec, wantAlpha) {
    const waiters = wantAlpha ? rec.outAlphaWaiters : rec.outPgmWaiters;
    if (!waiters || !waiters.size) return;
    const list = [...waiters];
    waiters.clear();
    for (const wake of list) { try { wake(); } catch {} }
  }
  function parseDataImg(dataUrl, maxBytes = 1500000) {
    if (typeof dataUrl !== 'string') return null;
    const m = dataUrl.match(/^data:(image\/(?:jpeg|webp|png));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return null;
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > maxBytes) return null;
    return { mime: m[1], buf };
  }
  app.post('/api/ar-remote/:id/push', express.json({ limit: '4mb' }), (req, res) => {
    const rec = arRemoteAuth(req, res); if (!rec) return;
    const b = req.body || {};
    if (b.state && typeof b.state === 'object') rec.state = b.state;
    if (typeof b.frame === 'string' && b.frame.startsWith('data:image/jpeg;base64,') && b.frame.length < 700000) rec.frame = b.frame;
    if (b.outPgm) { const img = parseDataImg(b.outPgm, 1800000); if (img) { rec.outPgmBuf = img.buf; rec.outPgmMime = img.mime; rec.outPgmSeq = (rec.outPgmSeq || 0) + 1; notifyArOut(rec, false); } }
    if (b.outAlpha) { const img = parseDataImg(b.outAlpha, 2200000); if (img) { rec.outAlphaBuf = img.buf; rec.outAlphaMime = img.mime; rec.outAlphaSeq = (rec.outAlphaSeq || 0) + 1; notifyArOut(rec, true); } }
    rec.ts = Date.now();
    const cmds = rec.cmds.splice(0, rec.cmds.length);
    const now = Date.now();
    const hasViewer = (now - rec.viewerTs) < 6000;
    const hasOutViewer = (now - rec.outViewerTs) < 6000;
    const hasAlphaViewer = (now - rec.outAlphaViewerTs) < 6000;
    res.set('Cache-Control', 'no-store').json({ ok: true, hasViewer, hasOutViewer, hasAlphaViewer, cmds });
  });
  // Push binário de alta taxa (sem base64/JSON) para /ar-out/ em 30–60 FPS estáveis.
  app.post('/api/ar-out/:id/push', express.raw({ type: ['image/jpeg', 'image/webp', 'image/png', 'application/octet-stream'], limit: '6mb' }), (req, res) => {
    const rec = arRemoteAuth(req, res); if (!rec) return;
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || !buf.length) return res.status(400).json({ error: 'Quadro vazio.' });
    const mode = String(req.query.mode || 'pgm').toLowerCase();
    const wantAlpha = mode === 'alpha';
    const rawMime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const mime = /^image\/(jpeg|webp|png)$/.test(rawMime) ? rawMime : (wantAlpha ? 'image/webp' : 'image/jpeg');
    if (wantAlpha) {
      rec.outAlphaBuf = buf;
      rec.outAlphaMime = mime;
      rec.outAlphaSeq = (rec.outAlphaSeq || 0) + 1;
    } else {
      rec.outPgmBuf = buf;
      rec.outPgmMime = mime;
      rec.outPgmSeq = (rec.outPgmSeq || 0) + 1;
    }
    rec.ts = Date.now();
    notifyArOut(rec, wantAlpha);
    const hasViewer = wantAlpha ? (rec.ts - rec.outAlphaViewerTs) < 6000 : (rec.ts - rec.outViewerTs) < 6000;
    res.set('Cache-Control', 'no-store').json({ ok: true, hasViewer, seq: wantAlpha ? rec.outAlphaSeq : rec.outPgmSeq });
  });
  app.get('/api/ar-out/:id/frame', (req, res) => {
    const rec = arRemoteAuth(req, res); if (!rec) return;
    const mode = String(req.query.mode || 'pgm').toLowerCase();
    const wantAlpha = mode === 'alpha' || mode === 'chroma' || mode === 'chroma-blue';
    const markViewer = () => {
      if (wantAlpha) rec.outAlphaViewerTs = Date.now();
      else rec.outViewerTs = Date.now();
    };
    markViewer();
    const sendCurrent = () => {
      const online = (Date.now() - rec.ts) < 5000;
      const buf = wantAlpha ? rec.outAlphaBuf : rec.outPgmBuf;
      const mime = wantAlpha ? rec.outAlphaMime : rec.outPgmMime;
      const seq = wantAlpha ? (rec.outAlphaSeq || 0) : (rec.outPgmSeq || 0);
      if (!online || !buf) return res.status(204).set('Cache-Control', 'no-store').end();
      return res.set({ 'Cache-Control': 'no-store', 'Content-Type': mime, 'X-AR-Online': '1', 'X-AR-Seq': String(seq) }).end(buf);
    };
    const afterParam = req.query.after;
    if (afterParam === undefined || afterParam === '') return sendCurrent();
    const after = Number(afterParam);
    const curSeq = wantAlpha ? (rec.outAlphaSeq || 0) : (rec.outPgmSeq || 0);
    if (Number.isFinite(after) && curSeq !== after) return sendCurrent();
    const waiters = wantAlpha ? rec.outAlphaWaiters : rec.outPgmWaiters;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      waiters.delete(finish);
      markViewer();
      if (!res.headersSent) sendCurrent();
    };
    const t = setTimeout(finish, 1800);
    waiters.add(finish);
    req.on('close', () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      waiters.delete(finish);
    });
  });
  app.get('/api/ar-remote/:id/state', (req, res) => {
    const rec = arRemoteAuth(req, res); if (!rec) return;
    rec.viewerTs = Date.now();
    const online = (Date.now() - rec.ts) < 5000;
    res.set('Cache-Control', 'no-store').json({ online, ts: rec.ts, state: rec.state, frame: rec.frame || '' });
  });
  app.post('/api/ar-remote/:id/cmd', express.json({ limit: '64kb' }), (req, res) => {
    const rec = arRemoteAuth(req, res); if (!rec) return;
    const cmd = String(req.body?.cmd || '').slice(0, 48);
    if (!cmd) return res.status(400).json({ error: 'Comando vazio.' });
    const args = req.body?.args && typeof req.body.args === 'object' ? req.body.args : {};
    if (rec.cmds.length >= 40) rec.cmds.shift();
    rec.cmds.push({ cmd, args, ts: Date.now() });
    res.set('Cache-Control', 'no-store').json({ ok: true });
  });
  // as p\u00e1ginas do host tamb\u00e9m seriam servidas pelo static (/studio.html, /index.html): bloqueia para quem n\u00e3o \u00e9 local
  app.use((req, res, next) => (/^\/(index|studio|replay|pad)(\.html)?\/?$/i.test(req.path) ? localOnly(req, res, next) : next()));
  app.use(express.static(PUBLIC, { index: false, extensions: ['html'] }));

  // API pública mínima para convidados
  // ---------- CastLink Receiver (API pública + local) ----------
  app.get('/api/rx/local/outputs', localOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    res.json(receivers.probeLocalOutputs({ refresh }));
  });
  app.get('/api/rx/:token', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const rec = receivers.getByToken(req.params.token);
    if (!rec) return res.status(404).json({ error: 'Receptor não encontrado.' });
    res.json(receivers.publicDto(rec, false));
  });
  app.post('/api/rx/:token/verify-pin', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ip = (isLoopback(req.socket.remoteAddress) && req.headers['cf-connecting-ip']) || req.socket.remoteAddress || 'unknown';
    const result = receivers.verifyPin(req.params.token, req.body?.pin || '', String(ip));
    res.status(result.ok ? 200 : result.code === 'rate-limit' ? 429 : result.code === 'not-found' ? 404 : result.code === 'revoked' ? 403 : 401).json(result);
  });
  app.get('/api/studios/:id/receivers', localOnly, (req, res) => {
    if (!store.getStudio(req.params.id)) return res.status(404).json({ error: 'Estúdio não encontrado.' });
    res.set('Cache-Control', 'no-store').json({ receivers: receivers.listForStudio(req.params.id) });
  });
  app.post('/api/studios/:id/receivers', localOnly, apiOriginGuard, apiWriteLimit, (req, res) => {
    try {
      const created = receivers.create(req.params.id, req.body || {});
      res.status(201).json({ receiver: created });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message || 'Falha ao criar receptor.' });
    }
  });
  app.patch('/api/studios/:id/receivers/:rxId', localOnly, apiOriginGuard, apiWriteLimit, (req, res) => {
    try {
      const updated = receivers.update(req.params.id, req.params.rxId, req.body || {});
      if (updated.revoked) hub.disconnectReceiver(updated.id, 'revoked');
      res.json({ receiver: updated });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message || 'Falha ao atualizar receptor.' });
    }
  });
  app.post('/api/studios/:id/receivers/:rxId/revoke', localOnly, apiOriginGuard, apiWriteLimit, (req, res) => {
    try {
      const revoked = req.body?.revoked !== false;
      const updated = receivers.revoke(req.params.id, req.params.rxId, revoked);
      if (revoked) hub.disconnectReceiver(updated.id, 'revoked');
      res.json({ receiver: updated });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message || 'Falha ao revogar receptor.' });
    }
  });
  app.post('/api/studios/:id/receivers/:rxId/rotate-token', localOnly, apiOriginGuard, apiWriteLimit, (req, res) => {
    try {
      hub.disconnectReceiver(req.params.rxId, 'token-rotated');
      const updated = receivers.rotateToken(req.params.id, req.params.rxId);
      res.json({ receiver: updated });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message || 'Falha ao girar link.' });
    }
  });
  app.delete('/api/studios/:id/receivers/:rxId', localOnly, apiOriginGuard, apiWriteLimit, (req, res) => {
    try {
      hub.disconnectReceiver(req.params.rxId, 'deleted');
      res.json(receivers.remove(req.params.id, req.params.rxId));
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message || 'Falha ao remover receptor.' });
    }
  });

  // QR curto do app de câmera: resolve o perfil completo (publicação + IFB) em uma URL simples.
  app.get('/i/:camKey', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const camKey = String(req.params.camKey || '');
    const src = ingest.info().sources.find((x) => x.key === camKey);
    const studio = src?.studioId ? store.getStudio(src.studioId) : null;
    if (!src || !studio) return res.status(404).json({ error: 'Entrada não vinculada a um estúdio.' });
    const key = String(req.query.k || '');
    if (!key || key !== String(store.studioIfbKey(studio.id))) {
      return res.status(401).json({ error: 'Link IFB inválido ou revogado.' });
    }
    const host = String(req.get('host') || `${req.hostname || '127.0.0.1'}:${HTTP_PORT}`);
    const proto = req.secure ? 'wss' : 'ws';
    res.json({
      v: 2,
      studio: { id: studio.id, name: studio.name },
      publish: { rtmp: src.urls.rtmp, srt: src.urls.srt, server: src.urls.rtmpServer, key: src.key },
      ifb: { ws: `${proto}://${host}/ifb?studio=${encodeURIComponent(studio.id)}&cam=${encodeURIComponent(src.key)}&k=${encodeURIComponent(key)}` },
    });
  });
  app.get('/api/public/studios/:id', (req, res) => {
    const s = store.getStudio(req.params.id);
    if (!s) return res.status(404).json({ error: 'Estúdio não encontrado' });
    res.json({ id: s.id, name: s.name, color: s.brand?.color || null });
  });

  function hasPlayerAccess(req) {
    if (isLoopback(req.socket.remoteAddress) && !req.headers['cf-connecting-ip']) return true;
    const k = String(req.query.k || req.headers['x-castdeck-key'] || '').trim();
    if (!k) return false;
    return (store.listStudios() || []).some((s) => store.studioOutKey(s.id) === k);
  }

  app.get('/api/public/player-info/:key', (req, res) => {
    if (!hasPlayerAccess(req)) return res.status(403).json({ error: 'Chave de acesso inválida.' });
    const key = String(req.params.key || '');
    const info = ingest.info();
    const host = req.hostname || info.lan?.[0] || 'localhost';
    if (key === 'out-pgm' || key === 'out-vpgm') {
      const live = key === 'out-pgm' ? !!info.localOut?.live : !!ingest.paths?.get(key)?.ready;
      return res.json({
        key,
        label: key === 'out-vpgm' ? 'Programa Vertical (9:16)' : 'Programa CastDeck (PGM)',
        live,
        ports: info.ports,
        urls: {
          rtmp: `rtmp://${host}:${info.ports.rtmp}/${key}`,
          srt: `srt://${host}:${info.ports.srt}?streamid=read:${key}`,
          rtsp: `rtsp://${host}:${info.ports.rtsp}/${key}`,
        },
      });
    }
    const src = info.sources.find((s) => s.key === key);
    if (!src) return res.status(404).json({ error: 'Fluxo não encontrado.' });
    return res.json({
      key: src.key,
      label: src.name,
      live: !!src.live,
      ports: info.ports,
      urls: {
        rtmp: `rtmp://${host}:${info.ports.rtmp}/${src.key}`,
        srt: `srt://${host}:${info.ports.srt}?streamid=read:${src.key}`,
        rtsp: `rtsp://${host}:${info.ports.rtsp}/${src.key}`,
      },
    });
  });

  app.post('/api/public/whep/:key', express.text({ type: ['application/sdp', 'text/plain'], limit: '256kb' }), async (req, res) => {
    if (!hasPlayerAccess(req)) return res.status(403).type('text/plain').send('Chave de acesso inválida.');
    try {
      const r = await ingest.whep(req.params.key, String(req.body || ''));
      res.status(r.status).set('Content-Type', r.status < 300 ? 'application/sdp' : 'text/plain; charset=utf-8');
      if (r.play) res.set('X-Ingest-Path', r.play);
      res.send(r.body);
    } catch (e) {
      res.status(502).type('text/plain').send('MediaMTX não respondeu: ' + e.message);
    }
  });

  // votação do público pelo celular
  const clientIp = (req) => (isLoopback(req.socket.remoteAddress) && req.headers['cf-connecting-ip']) || req.socket.remoteAddress || '';
  app.get('/api/public/vote/:id', (req, res) => {
    const s = store.getStudio(req.params.id);
    if (!s) return res.status(404).json({ error: 'Estúdio não encontrado' });
    res.set('Cache-Control', 'no-store').json({ studio: { name: s.name, color: s.brand?.color || null, logo: null }, poll: pollHub.view(s.id, req.query.voter) });
  });
  app.post('/api/public/vote/:id', (req, res) => {
    if (!store.getStudio(req.params.id)) return res.status(404).json({ error: 'Estúdio não encontrado' });
    const { status, ...out } = pollHub.vote(req.params.id, req.body, clientIp(req));
    res.status(status).set('Cache-Control', 'no-store').json(out);
  });
  // mensagens do público pelo celular (texto curto ou áudio)
  app.get('/api/public/msg/:id', (req, res) => {
    const s = store.getStudio(req.params.id);
    if (!s) return res.status(404).json({ error: 'Estúdio não encontrado' });
    res.set('Cache-Control', 'no-store').json({ studio: { name: s.name, color: s.brand?.color || null }, box: msgHub.view(s.id) });
  });
  app.post('/api/public/msg/:id', (req, res) => {
    if (!store.getStudio(req.params.id)) return res.status(404).json({ error: 'Estúdio não encontrado' });
    const { status, ...out } = msgHub.send(req.params.id, req.body, clientIp(req));
    res.status(status).set('Cache-Control', 'no-store').json(out);
  });
  // sorteio ao vivo pelo celular
  app.get('/api/public/raffle/:id', (req, res) => {
    const s = store.getStudio(req.params.id);
    if (!s) return res.status(404).json({ error: 'Estúdio não encontrado' });
    res.set('Cache-Control', 'no-store').json({
      studio: { name: s.name, color: s.brand?.color || null },
      raffle: raffleHub.view(s.id, req.query.participant),
    });
  });
  app.post('/api/public/raffle/:id', (req, res) => {
    if (!store.getStudio(req.params.id)) return res.status(404).json({ error: 'Estúdio não encontrado' });
    const { status, ...out } = raffleHub.enter(req.params.id, req.body, clientIp(req));
    res.status(status).set('Cache-Control', 'no-store').json(out);
  });

  // Servidores ICE: STUN gratuito + TURN opcional configurado pelo usuário (para redes que bloqueiam P2P)
  // TURN oficial do CastDeck (turn.flue.live): credenciais temporárias, renovadas antes de expirar
  const OFFICIAL_TURN = 'https://cast.flue.live/api/turn';
  let officialTurn = { servers: null, until: 0, pending: null };
  async function getOfficialTurn() {
    if (officialTurn.servers && Date.now() < officialTurn.until) return officialTurn.servers;
    if (officialTurn.pending) return officialTurn.pending;
    const job = (async () => {
      try {
        const r = await fetch(OFFICIAL_TURN, { signal: AbortSignal.timeout(3000) });
        const j = await r.json();
        if (!r.ok || !Array.isArray(j.iceServers)) throw new Error('resposta inválida');
        officialTurn.servers = j.iceServers;
        officialTurn.until = Date.now() + Math.max(60, (j.ttl || 3600) / 2) * 1000;
        return j.iceServers;
      } catch {
        // fora do ar/sem internet: tenta de novo em 1 min (mantém as últimas credenciais se ainda valerem)
        officialTurn.until = officialTurn.servers ? officialTurn.until : Date.now() + 60_000;
        return officialTurn.servers || null;
      } finally {
        if (officialTurn.pending === job) officialTurn.pending = null;
      }
    })();
    officialTurn.pending = job;
    // Nunca deixa o endpoint pendurado: se a busca do TURN oficial travar, responde
    // com STUN + relays públicos de reserva e libera a próxima tentativa.
    return Promise.race([
      job,
      new Promise((resolve) => setTimeout(() => {
        if (officialTurn.pending === job) officialTurn.pending = null;
        resolve(officialTurn.servers || null);
      }, 3500)),
    ]);
  }

  app.get('/api/public/ice', async (req, res) => {
    const servers = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    const t = store.getSettings().turn;
    if (t?.urls) {
      servers.push({ urls: t.urls.split(/[\s,]+/).filter(Boolean), username: t.username || undefined, credential: t.credential || undefined });
    } else {
      // sem TURN próprio: relay oficial do CastDeck e, como reserva, relays públicos gratuitos (melhor esforço)
      const official = await getOfficialTurn().catch(() => null);
      if (official) servers.push(...official);
      servers.push({
        urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp', 'turn:openrelay.metered.ca:443?transport=tcp'],
        username: 'openrelayproject',
        credential: 'openrelayproject',
      });
    }
    res.set('Cache-Control', 'no-store').json({ iceServers: servers });
  });

  // ---------- legenda ao vivo ----------
  // worker Rust embutido (castdeck-caption) + modelo do Whisper baixado na 1ª vez; texto vai ao estúdio (PGM)
  // e ao link público /cc/<estúdio>?k=<chave> (só leitura, chave própria)
  const caption = new CaptionService({ deps, dataDir: DATA });
  app.get('/cc/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'cc.html')));
  app.get('/api/cc/:id/stream', (req, res) => {
    const id = String(req.params.id || '');
    const s = store.getStudio(id);
    if (!s) return res.status(404).json({ error: 'Estúdio não encontrado' });
    if (!isLocalReq(req) && String(req.query.k || '') !== store.studioCcKey(id)) return res.status(403).json({ error: 'Link da legenda inválido ou trocado pelo estúdio.' });
    caption.addViewer(req, res, id);
  });
  app.get('/api/cc/:id/info', (req, res) => {
    const id = String(req.params.id || '');
    const s = store.getStudio(id);
    if (!s) return res.status(404).json({ error: 'Estúdio não encontrado' });
    if (!isLocalReq(req) && String(req.query.k || '') !== store.studioCcKey(id)) return res.status(403).json({ error: 'Link da legenda inválido ou trocado pelo estúdio.' });
    const cc = s.brand?.cc || {};
    const style = {
      posH: cc.posH || { y: 'b', x: 'c' },
      size: cc.size || 'm',
      color: cc.color || '#ffffff',
      bgColor: cc.bgColor || '#000000',
      bg: typeof cc.bg === 'number' ? cc.bg : 0.72,
      lines: Math.max(1, Math.min(3, Number(cc.lines) || 2)),
      upper: !!cc.upper,
      style: cc.style || 'default',
      font: cc.font || 'inter',
      anim: cc.anim || 'none',
      accent: cc.accent || '#ffe14d',
      appear: cc.appear || 'word',
      delay: typeof cc.delay === 'number' ? cc.delay : 0.6,
      wordMs: typeof cc.wordMs === 'number' ? cc.wordMs : 170,
    };
    res.set('Cache-Control', 'no-store').json({ name: s.name, color: s.brand?.color || null, langs: caption.langList(id), style });
  });

  // API administrativa (somente localhost – contém chaves de transmissão)
  const api = express.Router();
  api.use(localOnly);
  api.use(apiOriginGuard);
  api.use(apiWriteLimit);

  // Ponte OBS (integração via plugin): cenas/fontes e PGM por obs-websocket.
  mountObsBridge(api);
  // Atualizador semiautomático do plugin (GitHub Releases).
  mountObsUpdate(api);

  // Pad de efeitos sonoros: lista os samples pré-instalados em public/sounds/pad/
  api.get('/pad-sounds', async (req, res) => {
    const padDir = path.join(PUBLIC, 'sounds', 'pad');
    try {
      let manifest = [];
      try {
        const raw = JSON.parse(await fs.readFile(path.join(padDir, 'manifest.json'), 'utf8'));
        if (Array.isArray(raw?.sounds)) manifest = raw.sounds;
      } catch { }
      const files = await fs.readdir(padDir).catch(() => []);
      const audioFiles = files.filter((f) => /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|weba|webm|mp4)$/i.test(f));
      const knownFiles = new Set(manifest.map((s) => s.file));
      const sounds = manifest
        .filter((s) => !s.file || audioFiles.includes(s.file))
        .map((s) => ({
          id: s.id || s.file,
          file: s.file,
          name: s.name || s.file.replace(/\.[^.]+$/, ''),
          category: s.category || 'brasil',
          color: s.color || 'blue',
          kind: s.kind === 'video' || /\.(webm|mp4)$/i.test(s.file || s.url || '') ? 'video' : 'audio',
          overlayMode: s.overlayMode || 'once',
          url: s.url || `/sounds/pad/${encodeURIComponent(s.file)}`,
        }));
      for (const f of audioFiles.sort((a, b) => a.localeCompare(b, 'pt-BR'))) {
        if (knownFiles.has(f)) continue;
        sounds.push({
          id: 'file:' + f,
          file: f,
          name: f.replace(/\.[^.]+$/, ''),
          category: 'brasil',
          color: 'blue',
          url: `/sounds/pad/${encodeURIComponent(f)}`,
        });
      }
      res.set('Cache-Control', 'no-store').json({ sounds });
    } catch (e) {
      res.status(500).json({ error: e.message || 'Falha ao listar sons do Pad.' });
    }
  });

  // Link + chave para o controle remoto do Pad no celular (QR Code em #panel-music e /pad.html)
  api.get('/pad-remote-link/:id', (req, res) => {
    const reqId = String(req.params.id || '').trim();
    const stats = hub.roomStats();
    let s = reqId && reqId !== 'local' ? store.getStudio(reqId) : null;
    if (!s) {
      const online = stats.find((r) => r.hostOnline);
      if (online) s = store.getStudio(online.id);
    }
    if (!s) s = (store.listStudios() || [])[0] || null;
    if (!s) return res.status(404).json({ error: 'Crie um estúdio primeiro para conectar o controle por QR Code.' });
    const key = store.studioOutKey(s.id);
    const hostOnline = !!stats.find((r) => r.id === s.id && r.hostOnline);
    res.set('Cache-Control', 'no-store').json({
      studioId: s.id,
      studioName: s.name || s.id,
      key,
      hostOnline,
      httpPort: HTTP_PORT,
      httpsPort: HTTPS_PORT,
      lan: lanIps(),
      tunnel: { url: tunnel.url || null, running: !!tunnel.proc, provider: store.getSettings().tunnelProvider || 'cloudflare' },
    });
  });

  // Link + chave para o controle remoto do Cast AR no celular (QR Code na janela do Cast AR)
  api.get('/ar-remote-link/:id', (req, res) => {
    const reqId = String(req.params.id || '').trim();
    const stats = hub.roomStats();
    let s = reqId && reqId !== 'local' ? store.getStudio(reqId) : null;
    if (!s) {
      const online = stats.find((r) => r.hostOnline);
      if (online) s = store.getStudio(online.id);
    }
    if (!s) s = (store.listStudios() || [])[0] || null;
    if (!s) return res.status(404).json({ error: 'Crie um estúdio primeiro para conectar o controle AR.' });
    const key = store.studioOutKey(s.id);
    const hostOnline = !!stats.find((r) => r.id === s.id && r.hostOnline);
    res.set('Cache-Control', 'no-store').json({
      studioId: s.id,
      studioName: s.name || s.id,
      key,
      hostOnline,
      httpPort: HTTP_PORT,
      httpsPort: HTTPS_PORT,
      lan: lanIps(),
      tunnel: { url: tunnel.url || null, running: !!tunnel.proc, provider: store.getSettings().tunnelProvider || 'cloudflare' },
    });
  });

  // legenda ao vivo (controle pelo estúdio)
  api.get('/caption', (req, res) => res.set('Cache-Control', 'no-store').json(caption.info(String(req.query.studio || ''))));
  api.post('/caption/model', (req, res) => {
    const id = String(req.body?.model || '');
    caption.downloadModel(id).catch(() => { });
    res.json(caption.info());
  });
  api.get('/caption/models', (req, res) => res.set('Cache-Control', 'no-store').json({ models: caption.modelsInfo() }));
  api.post('/caption/models/delete', (req, res) => {
    try {
      res.json({ models: caption.deleteModel(String(req.body?.id || '')) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/caption/start', async (req, res) => {
    try {
      res.json(await caption.start(req.body || {}));
    } catch (e) {
      res.status(400).json({ error: e.message, ...caption.info() });
    }
  });
  api.post('/caption/stop', (req, res) => {
    caption.stop();
    res.json(caption.info());
  });
  api.get('/caption/link/:id', (req, res) => {
    const id = String(req.params.id || '');
    if (!store.getStudio(id)) return res.status(404).json({ error: 'Estúdio não encontrado' });
    const k = store.studioCcKey(id, req.query.regen === '1');
    if (req.query.regen === '1') caption.dropViewers(id);
    const path_ = `/cc/${encodeURIComponent(id)}?k=${k}`;
    const lan = lanIps().map((i) => ({ label: `Rede local · ${i.name}`, url: `https://${i.address}:${HTTPS_PORT}${path_}` }));
    const pub = tunnel.url ? [{ label: 'Internet', url: `${tunnel.url}${path_}` }] : [];
    res.set('Cache-Control', 'no-store').json({ key: k, path: path_, local: `http://localhost:${HTTP_PORT}${path_}`, links: [...pub, ...lan], viewers: caption.info(id).viewers });
  });

  // DSK por endereço web: páginas renderizadas num navegador sem janela, quadros PNG pelo WS /dsk
  const dsk = new DskHost({ dataDir: DATA });
  const dskKey = (k) => String(k || '').replace(/[^\w.-]/g, '').slice(0, 80);
  const cef = new CefBrowserHost({ root: ROOT });
  api.get('/dsk', (req, res) => res.set('Cache-Control', 'no-store').json(dsk.info()));
  api.get('/cef/status', (req, res) => res.set('Cache-Control', 'no-store').json(cef.info()));
  api.put('/cef/:key', async (req, res) => {
    try {
      const b = req.body || {};
      res.json(await cef.set(dskKey(req.params.key), b));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
  api.delete('/cef/:key', async (req, res) => {
    await cef.stop(dskKey(req.params.key));
    res.json({ ok: true });
  });
  const ndiLocalOnly = (req, res, next) => (isLocalReq(req) ? next() : res.status(403).json({ error: 'NDI é exclusivo deste PC.' }));
  const captureLocalOnly = (req, res, next) => (isLocalReq(req) ? next() : res.status(403).json({ error: 'Captura local exclusiva deste PC.' }));
  const capture = new CaptureServer({ ffmpegPath: () => ffmpegInfo.path || 'ffmpeg', probePath: path.join(BIN, 'castdeck-decklink-probe.exe') });
  api.get('/capture/devices', captureLocalOnly, (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const info = capture.listDevices({ refresh });
      const dev = String(req.query.device || '').trim();
      const modes = dev ? capture.listModes(dev, { refresh }) : undefined;
      res.set('Cache-Control', 'no-store').json({ ...info, ...(modes ? { modes } : {}) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.post('/capture/probe', captureLocalOnly, async (req, res) => {
    try {
      const device = String(req.body?.device || '').trim();
      if (!device) return res.status(400).json({ error: 'Dispositivo ausente.' });
      const mode = String(req.body?.mode || 'auto').trim();
      const quality = String(req.body?.quality || '1080').trim();
      const out = await capture.resolveActiveMode(device, mode, quality, { forceProbe: true });
      res.json({ ok: true, ...out });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.get('/ndi/test-source', ndiLocalOnly, (req, res) => res.set('Cache-Control', 'no-store').json(ndiTest.status()));
  api.post('/ndi/test-source', ndiLocalOnly, (req, res) => {
    try { res.json(ndiTest.start({ name: req.body?.name, seconds: req.body?.seconds })); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });
  api.delete('/ndi/test-source', ndiLocalOnly, (req, res) => res.json(ndiTest.stop()));

  api.get('/ndi/status', ndiLocalOnly, (req, res) => {
    ndiOutput.ffmpegPath = ffmpegInfo.path || 'ffmpeg';
    res.set('Cache-Control', 'no-store').json({ enabled: ndiEnabled(), ...ndiOutput.status(), source: ndiSource.status() });
  });
  api.post('/ndi/enabled', ndiLocalOnly, (req, res) => {
    const on = req.body?.on === true;
    console.log(`[ndi] subsistema ${on ? 'ativado' : 'desativado'} por ${req.ip || 'local'}`);
    store.updateSettings({ ndiEnabled: on });
    if (!on) {
      try { ndiOutput.stopAll(); } catch { }
      try { ndiSource.stopAll(); } catch { }
    }
    res.json({ enabled: on, output: ndiOutput.status(), source: ndiSource.status() });
  });
  api.get('/ndi/sources', ndiLocalOnly, async (req, res) => {
    if (!ndiEnabled()) return res.set('Cache-Control', 'no-store').json({ enabled: false, sources: [], active: [] });
    try {
      ndiSource.ffmpegPath = ffmpegInfo.path || 'ffmpeg';
      const sources = await ndiSource.listSources();
      res.set('Cache-Control', 'no-store').json({ enabled: true, sources, active: ndiSource.active(), error: ndiSource.status().error || '', startError: ndiSource.status().startError || '' });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.post('/ndi/sources', ndiLocalOnly, async (req, res) => {
    if (!ndiEnabled()) return res.status(409).json({ error: 'Ative o NDI antes de adicionar fontes.' });
    try {
      const name = String(req.body?.name || '').trim();
      const url = String(req.body?.url || '').trim();
      const profile = String(req.body?.profile || 'balanced').trim();
      if (!name) return res.status(400).json({ error: 'Nome da fonte NDI ausente.' });
      ndiSource.ffmpegPath = ffmpegInfo.path || 'ffmpeg';
      ndiSource.lastStartError = '';
      const src = await ndiSource.start(name, url, profile);
      res.json(src);
    } catch (e) {
      ndiSource.lastStartError = e.message;
      res.status(500).json({ error: e.message, startError: e.message });
    }
  });
  api.delete('/ndi/sources/:key', ndiLocalOnly, async (req, res) => {
    const ok = await ndiSource.stop(req.params.key);
    res.status(ok ? 200 : 404).json({ ok });
  });

  // ---------- OMT (Open Media Transport) ----------
  const omtLocalOnly = (req, res, next) => (isLocalReq(req) ? next() : res.status(403).json({ error: 'OMT é exclusivo deste PC.' }));
  api.get('/omt/status', omtLocalOnly, (req, res) => {
    omtSource.ffmpegPath = ffmpegInfo.path || 'ffmpeg';
    res.set('Cache-Control', 'no-store').json({ ...omtSource.status(), test: omtTest.status() });
  });
  api.get('/omt/sources', omtLocalOnly, async (req, res) => {
    try {
      omtSource.ffmpegPath = ffmpegInfo.path || 'ffmpeg';
      const sources = await omtSource.listSources();
      res.set('Cache-Control', 'no-store').json({
        ...omtSource.status(),
        sources,
        active: omtSource.active(),
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.post('/omt/sources', omtLocalOnly, async (req, res) => {
    try {
      const address = String(req.body?.address || req.body?.name || '').trim();
      const name = String(req.body?.name || address).trim();
      const profile = String(req.body?.profile || 'balanced').trim();
      if (!address) return res.status(400).json({ error: 'Nome ou URL OMT ausente.' });
      omtSource.ffmpegPath = ffmpegInfo.path || 'ffmpeg';
      omtSource.lastStartError = '';
      const src = await omtSource.start(address, { name, profile });
      res.json(src);
    } catch (e) {
      omtSource.lastStartError = e.message;
      res.status(500).json({ error: e.message, startError: e.message });
    }
  });
  api.delete('/omt/sources/:key', omtLocalOnly, async (req, res) => {
    const ok = await omtSource.stop(req.params.key);
    res.status(ok ? 200 : 404).json({ ok });
  });
  api.get('/omt/test-source', omtLocalOnly, (req, res) => res.set('Cache-Control', 'no-store').json(omtTest.status()));
  api.post('/omt/test-source', omtLocalOnly, (req, res) => {
    try { res.json(omtTest.start({ name: req.body?.name, seconds: req.body?.seconds })); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });
  api.delete('/omt/test-source', omtLocalOnly, (req, res) => res.json(omtTest.stop()));

  // ---------- ASIO (drivers ASIO x64 instalados no Windows) ----------
  const asioLocalOnly = (req, res, next) => (isLocalReq(req) ? next() : res.status(403).json({ error: 'ASIO é exclusivo deste PC.' }));
  api.get('/asio/status', asioLocalOnly, (req, res) => res.set('Cache-Control', 'no-store').json(asio.status()));
  api.get('/asio/drivers', asioLocalOnly, (req, res) => {
    res.set('Cache-Control', 'no-store').json({ ...asio.listDrivers({ refresh: req.query.refresh === '1' }), configs: asio.allDeviceConfigs() });
  });
  api.get('/asio/driver', asioLocalOnly, async (req, res) => {
    try {
      const driver = String(req.query.driver || '') || asio.defaultDriverKey();
      const data = await asio.probeDriver(driver, { refresh: req.query.refresh === '1' });
      const clsid = data?.clsid ? String(data.clsid).toUpperCase() : '';
      const withCfg = clsid ? { ...data, config: asio.getDeviceConfig(clsid) } : data;
      res.set('Cache-Control', 'no-store').json(withCfg);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  // Configuração do dispositivo ASIO (tela estilo REAPER): faixas de entrada/saída, taxa e bloco.
  api.get('/asio/config', asioLocalOnly, async (req, res) => {
    try {
      const driver = String(req.query.driver || '');
      if (!driver) return res.json({ ok: true, configs: asio.allDeviceConfigs() });
      const key = normalizeClsid(driver) || (await asio.resolveKey(driver));
      if (!key) return res.status(404).json({ error: 'Driver ASIO não encontrado.' });
      res.set('Cache-Control', 'no-store').json({ ok: true, driver: key, config: asio.getDeviceConfig(key) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.put('/asio/config', asioLocalOnly, async (req, res) => {
    try {
      const b = req.body || {};
      const key = normalizeClsid(b.driver) || (await asio.resolveKey(b.driver));
      if (!key) return res.status(404).json({ error: 'Driver ASIO não encontrado.' });
      const config = asio.setDeviceConfig(key, b.config && typeof b.config === 'object' ? b.config : {});
      const rec = await asio.reconfigure(key);
      res.json({ ok: true, driver: key, config, restarted: !!rec.restarted });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/asio/control-panel', asioLocalOnly, async (req, res) => {
    try {
      const driver = String(req.body?.driver || '') || asio.defaultDriverKey();
      res.json(await asio.openControlPanel(driver));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/asio/test-tone', asioLocalOnly, async (req, res) => {
    try {
      const b = req.body || {};
      const driver = String(b.driver || '') || asio.defaultDriverKey();
      const out = await asio.testTone({ driver, channels: b.channels, hz: b.hz, seconds: b.seconds, level: b.level });
      res.json(out);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/asio/engine/stop', asioLocalOnly, async (req, res) => {
    try {
      const driver = String(req.body?.driver || '');
      if (driver) return res.json({ ok: await asio.stopEngine(driver) });
      const keys = [...asio.engines.keys()];
      const results = [];
      for (const k of keys) results.push(await asio.stopEngine(k));
      res.json({ ok: true, stopped: results.filter(Boolean).length });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ---------- Entradas sem fio (AirPlay & Android Miracast) ----------
  api.get('/airplay', localOnly, (req, res) => res.set('Cache-Control', 'no-store').json(airplay.info()));
  api.get('/airplay/check', localOnly, (req, res) => res.set('Cache-Control', 'no-store').json(airplay.check()));
  api.post('/airplay/sources', localOnly, async (req, res) => {
    try {
      res.json(await airplay.addSource(req.body || {}));
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao criar entrada AirPlay.' });
    }
  });
  api.put('/airplay/sources/:key', localOnly, async (req, res) => {
    try {
      const r = await airplay.updateSource(String(req.params.key || ''), req.body || {});
      if (!r) return res.status(404).json({ error: 'Entrada AirPlay não encontrada.' });
      res.json(r);
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao atualizar entrada AirPlay.' });
    }
  });
  api.post('/airplay/sources/:key/enable', localOnly, async (req, res) => {
    try {
      const key = String(req.params.key || '');
      if (req.body?.on === false) await airplay.stopSource(key);
      else await airplay.startSource(key);
      res.json({ ok: true, info: airplay.info() });
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao alternar entrada AirPlay.' });
    }
  });
  api.delete('/airplay/sources/:key', localOnly, async (req, res) => {
    const ok = await airplay.removeSource(String(req.params.key || ''));
    if (!ok) return res.status(404).json({ error: 'Entrada AirPlay não encontrada.' });
    res.json({ ok: true, info: airplay.info() });
  });

  api.get('/miracast', localOnly, (req, res) => res.set('Cache-Control', 'no-store').json(miracast.info()));
  api.get('/miracast/check', localOnly, (req, res) => res.set('Cache-Control', 'no-store').json(miracast.check()));
  api.post('/miracast/start', localOnly, async (req, res) => {
    try {
      res.json(await miracast.start(req.body || {}));
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao iniciar Miracast.' });
    }
  });
  api.put('/miracast/config', localOnly, async (req, res) => {
    try {
      res.json(await miracast.updateConfig(req.body || {}));
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao atualizar configuração Miracast.' });
    }
  });
  api.post('/miracast/stop', localOnly, async (req, res) => {
    res.json(await miracast.stop());
  });
  api.get('/miracast/setup-windows', localOnly, (req, res) => {
    res.set('Cache-Control', 'no-store').json(miracast.setupStatus());
  });
  api.post('/miracast/setup-windows', localOnly, (req, res) => {
    try {
      res.json(miracast.setupWindows({ airplayBinaryPath: airplay.binaryPath }));
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao iniciar configuração do Windows.' });
    }
  });
  api.post('/miracast/open-receiver', localOnly, (req, res) => {
    try {
      res.json(miracast.openWindowsReceiver());
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao abrir receptor Wireless Display.' });
    }
  });
  api.get('/ndi/ptz/:key', ndiLocalOnly, (req, res) => {
    const st = ndiSource.ptzStatus(req.params.key);
    if (!st) return res.status(404).json({ error: 'Fonte NDI não encontrada.' });
    res.set('Cache-Control', 'no-store').json(st);
  });
  api.post('/ndi/ptz/:key', ndiLocalOnly, (req, res) => {
    try {
      res.json(ndiSource.ptzCommand(req.params.key, req.body || {}));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
  api.post('/ptz/onvif/discover', ndiLocalOnly, async (req, res) => {
    try {
      res.json({ cameras: await onvifDiscover({ timeout: 2500 }) });
    } catch (e) {
      res.status(500).json({ error: e.message || 'Falha na descoberta ONVIF' });
    }
  });
  api.post('/ptz/visca/test', ndiLocalOnly, async (req, res) => {
    try {
      res.json(await viscaProbe(req.body || {}));
    } catch (e) {
      res.status(502).json({ error: e.message || 'Falha VISCA' });
    }
  });
  api.post('/ptz/visca/command', ndiLocalOnly, async (req, res) => {
    try {
      res.json(await viscaCommand(req.body || {}));
    } catch (e) {
      res.status(502).json({ error: e.message || 'Falha VISCA' });
    }
  });
  api.post('/ptz/onvif/test', ndiLocalOnly, async (req, res) => {
    try {
      res.json(await onvifProbe(req.body || {}));
    } catch (e) {
      res.status(502).json({ error: e.message || 'Falha ONVIF' });
    }
  });
  api.post('/ptz/onvif/command', ndiLocalOnly, async (req, res) => {
    try {
      res.json(await onvifCommand(req.body || {}));
    } catch (e) {
      res.status(502).json({ error: e.message || 'Falha ONVIF' });
    }
  });
  api.put('/dsk/:key', async (req, res) => {
    try {
      const b = req.body || {};
      res.json(await dsk.set(dskKey(req.params.key), {
        url: b.url,
        width: b.width,
        height: b.height,
        jpeg: !!b.jpeg,
        fps: b.fps,
        quality: b.quality,
        adblock: b.adblock !== false,
      }, { force: !!b.force }));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
  api.post('/dsk/:key/reload', async (req, res) => {
    try {
      res.json(await dsk.reload(dskKey(req.params.key)));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
  api.delete('/dsk/:key', async (req, res) => {
    await dsk.remove(dskKey(req.params.key)).catch(() => { });
    res.json({ ok: true });
  });
  // Imagens dos overlays (DSK): guardadas no DATA/dsk-assets, não no JSON do estúdio.
  // Aceita o corpo binário direto (Content-Type image/png, image/jpeg, image/webp ou image/gif).
  api.post('/dsk/assets', express.raw({ type: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/octet-stream'], limit: '25mb' }), (req, res) => {
    try {
      const meta = dsk.saveAsset(req.body, req.query.name || req.headers['x-file-name']);
      res.json({ ok: true, ...meta });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
  api.delete('/dsk/assets/:file', (req, res) => {
    res.json({ ok: dsk.removeAsset(req.params.file) });
  });
  api.use('/dsk/assets', express.static(dsk.assetsDir, { maxAge: '7d', immutable: true, fallthrough: true }));

  // Central de Redes Sociais: YouTube, Twitch e outras em simultâneo com zero cota
  const socialScraper = new SocialScraper(DATA);
  api.get('/social/sources', (req, res) => res.set('Cache-Control', 'no-store').json(socialScraper.listSources()));
  api.post('/social/sources', async (req, res) => {
    try {
      const { type, target } = req.body || {};
      res.json(await socialScraper.addSource({ type, target }));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.delete('/social/sources/:id', async (req, res) => {
    res.json({ ok: await socialScraper.removeSource(req.params.id) });
  });
  api.post('/social/sources/:id/reconnect', async (req, res) => {
    try {
      res.json(await socialScraper.reconnectSource(req.params.id));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // ---------- Plugins (API 1) ----------
  // Cada plugin roda fora do processo principal; aqui ficam o estado, os consentimentos, a auditoria e as
  // ações que o app executa em nome dele. Ver docs/designs/PLUGINS-MARKETPLACE-PLANO.md.
  const plugins = new PluginManager({
    dataDir: DATA,
    appVersion: APP_VERSION,
    catalogUrl: process.env.CASTDECK_PLUGIN_CATALOG || 'https://cast.flue.live/plugins/index.json',
    logger: console,
    // ação que precisa chegar na interface do estúdio (overlay/aviso, painel, som)
    acoesCliente: (msg) => {
      let enviado = 0;
      for (const sala of hub.rooms.values()) {
        if (sala.host) {
          hub.send(sala.host, { type: 'plugin', acao: msg.type, payload: msg.payload });
          enviado++;
        }
      }
      return enviado;
    },
  });
  await plugins.carregar();
  console.log('[plugins] api 1 · instalados:', Object.keys(plugins.state.plugins).length);
  // toda ação auditada vira evento na API (integrações e agentes acompanham em tempo real)
  plugins.on('audit', (e) => {
    try {
      apiV1.publicar({ tipo: 'plugin', ...e, em: new Date().toISOString() });
    } catch { }
  });

  // ---------- API pública v1 (integrações locais e de rede) ----------
  const apiV1 = criarApiV1({ store, hub, plugins, appVersion: APP_VERSION, dataDir: DATA, log: console.log });

  // chat das redes -> eventos de plugin (gatilhos declarativos e plugins de código)
  // resposta de plugin (ou da API v1) aparece no chat do estúdio
  plugins.on('chat-local', ({ pluginId, texto }) => {
    const msg = { type: 'chat', id: 'plugin-' + Date.now(), from: 'plugin', name: 'Plugin', role: 'host', text: String(texto).slice(0, 500), ts: Date.now(), pluginId };
    for (const sala of hub.rooms.values()) for (const c of sala.clients.values()) hub.send(c, msg);
  });

  socialScraper.on('message', (m) => {
    try {
      apiV1.publicar({ tipo: 'chat', usuario: m.chatname || m.name || '', texto: m.chatmessage || m.text || '', rede: m.type || m.source || '', em: new Date().toISOString() });
    } catch { }
    plugins
      .emitirEvento('chat', {
        usuario: m.chatname || m.name || '',
        texto: m.chatmessage || m.text || '',
        rede: m.type || m.source || '',
        doacao: m.donation || null,
        args: String(m.chatmessage || m.text || '').trim().split(/\s+/).slice(1),
      })
      .catch(() => { });
  });

  // ---------- Author (IA/agente): criar, validar e testar plugins sem a interface ----------
  const author = new Author({ workspace: path.join(DATA, 'plugins-workspace'), appVersion: APP_VERSION, dataDir: DATA, log: (l) => console.log(l) });
  api.get('/plugins/author/docs', (req, res) => {
    res.set('Cache-Control', 'no-store').json(documentacao());
  });
  api.get('/plugins/author/templates', (req, res) => {
    res.json({
      declarativo: {
        arquivos: { 'plugin.json': { id: 'com.voce.exemplo', name: 'Exemplo', version: '1.0.0', license: 'MIT', engines: { castdeck: '>=' + APP_VERSION, api: 1 }, tier: 'declarative', permissions: ['events:chat', 'chat:send', 'overlay:show'], rules: [{ on: 'chat.comando', comando: 'oi', cooldownSeg: 20, do: [{ type: 'chat.send', texto: 'Oi, {{usuario}}!' }] }] } },
      },
      codigo: {
        arquivos: { 'plugin.json': { id: 'com.voce.exemplo', name: 'Exemplo', version: '1.0.0', license: 'MIT', engines: { castdeck: '>=' + APP_VERSION, api: 1 }, tier: 'code', entry: 'src/index.js', permissions: ['events:chat', 'overlay:show'] }, 'src/index.js': "export default function activate(castdeck) { castdeck.events.on('chat', (m) => castdeck.overlay.show({ titulo: 'Oi', texto: m.usuario }, 5)); }" },
      },
    });
  });
  api.get('/plugins/author', async (req, res) => {
    const lista = [];
    try {
      for (const d of await fs.readdir(author.workspace)) {
        try {
          const m = JSON.parse(await fs.readFile(path.join(author.workspace, d, 'plugin.json'), 'utf8'));
          lista.push({ id: m.id, nome: m.name, versao: m.version, tier: m.tier });
        } catch { }
      }
    } catch { }
    res.json({ workspace: author.workspace, plugins: lista });
  });
  api.post('/plugins/author/scaffold', async (req, res) => {
    try {
      res.json(await author.scaffold(req.body || {}));
    } catch (e) {
      res.status(400).json({ error: e.message, codigo: e.code || 'ERRO' });
    }
  });
  api.post('/plugins/author/validate', async (req, res) => {
    try {
      res.json(await author.validar(req.body?.id));
    } catch (e) {
      res.status(400).json({ error: e.message, codigo: e.code || 'ERRO' });
    }
  });
  api.post('/plugins/author/simulate', async (req, res) => {
    try {
      res.json(await author.simular(req.body?.id, { eventos: req.body?.eventos, segundos: req.body?.segundos }));
    } catch (e) {
      res.status(400).json({ error: e.message, codigo: e.code || 'ERRO' });
    }
  });
  api.post('/plugins/author/install', async (req, res) => {
    try {
      const pasta = author.caminho(req.body?.id);
      const r = await plugins.instalar({ pastaOrigem: pasta, instaladoPor: 'autor' });
      res.json({ ok: true, ...r });
    } catch (e) {
      res.status(400).json({ error: e.message, codigo: e.code || 'ERRO' });
    }
  });
  api.get('/plugins/author/files/:id', (req, res) => {
    try {
      const pasta = author.caminho(req.params.id);
      const arquivos = [];
      const andar = (d, base = '') => {
        for (const e of fsSync.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, e.name);
          const rel = base ? base + '/' + e.name : e.name;
          if (e.isDirectory()) andar(full, rel);
          else arquivos.push({ arquivo: rel, conteudo: fsSync.readFileSync(full, 'utf8') });
        }
      };
      andar(pasta);
      res.json({ id: req.params.id, arquivos });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.put('/plugins/author/files/:id', (req, res) => {
    try {
      const pasta = author.caminho(req.params.id);
      const arquivos = Array.isArray(req.body?.arquivos) ? req.body.arquivos : [];
      let gravados = 0;
      for (const a of arquivos) {
        const rel = String(a.arquivo || a.nome || '');
        if (!rel || rel.includes('..') || rel.startsWith('/')) return res.status(400).json({ error: 'caminho inválido: ' + rel });
        const alvo = path.join(pasta, rel);
        if (!alvo.startsWith(pasta)) return res.status(400).json({ error: 'caminho inválido: ' + rel });
        fsSync.mkdirSync(path.dirname(alvo), { recursive: true });
        fsSync.writeFileSync(alvo, String(a.conteudo ?? ''), 'utf8');
        gravados++;
      }
      res.json({ ok: true, gravados });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  api.get('/plugins', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ ...plugins.info(), lista: plugins.listar() });
  });
  api.get('/plugins/catalog', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await plugins.catalogo({ forcar: req.query.forcar === '1' }));
  });

  api.get('/plugins/audit', (req, res) => {
    let linhas = [];
    try {
      linhas = fsSync.readFileSync(path.join(DATA, 'plugins', 'audit.log'), 'utf8').trim().split('\n').slice(-120);
    } catch { }
    res.json({ linhas });
  });
  // rota de teste (harness): injeta um evento como se viesse do chat/palco
  if (process.env.CASTDECK_PLUGIN_TEST === '1') {
    api.post('/plugins/_test/chat', (req, res) => {
      const { usuario = 'teste', texto = '', rede = 'teste', doacao = null } = req.body || {};
      plugins
        .emitirEvento('chat', { usuario, texto, rede, doacao, args: String(texto).trim().split(/\s+/).slice(1) })
        .then((exec) => res.json({ ok: true, executadas: exec }))
        .catch((e) => res.status(500).json({ error: e.message }));
    });
  }
  api.post('/plugins/event', (req, res) => {
    const { tipo, ...resto } = req.body || {};
    if (!['stage', 'scene', 'live', 'gravacao'].includes(tipo)) return res.status(400).json({ error: 'evento inválido' });
    plugins.emitirEvento(tipo, resto).catch(() => { });
    try {
      apiV1.publicar({ tipo, ...resto, em: new Date().toISOString() });
    } catch { }
    res.json({ ok: true });
  });
  api.post('/plugins/install', async (req, res) => {
    try {
      const { zipBase64, pasta, arquivos } = req.body || {};
      // pasta local escolhida no navegador (<input webkitdirectory>): lista de arquivos com caminho relativo
      if (Array.isArray(arquivos)) {
        const r = await plugins.instalarArquivos(arquivos, { instaladoPor: 'pasta-local' });
        return res.json({ ok: true, ...r });
      }
      if (pasta) {
        // caminho local de verdade (funciona no app empacotado): absoluto, ou relativo ao diretório atual
        let alvo = String(pasta);
        if (!path.isAbsolute(alvo)) alvo = path.resolve(process.cwd(), alvo);
        if (alvo.includes('..')) throw new Error('pasta inválida');
        if (!fsSync.existsSync(alvo)) throw new Error('pasta local não encontrada: ' + alvo);
        const r = await plugins.instalar({ pastaOrigem: alvo, instaladoPor: 'pasta-local' });
        return res.json({ ok: true, ...r });
      }
      if (!zipBase64) throw new Error('envie o arquivo .cdplug');
      const buf = Buffer.from(String(zipBase64), 'base64');
      if (buf.length > 20 * 1024 * 1024) throw new Error('arquivo maior que 20 MB');
      const r = await plugins.instalar({ zipBuffer: buf });
      res.json({ ok: true, ...r });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/plugins/catalog/install', async (req, res) => {
    try {
      const id = String(req.body?.id || '');
      const alvo = await plugins.catalogoPacote(id);
      const r = await fetch(alvo.url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('download falhou (HTTP ' + r.status + ')');
      const buf = Buffer.from(await r.arrayBuffer());
      if (alvo.sha256) {
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        if (sha !== alvo.sha256) throw new Error('o arquivo do catálogo não confere (sha256)');
      }
      const r2 = await plugins.instalar({ zipBuffer: buf, instaladoPor: 'catalogo' });
      res.json({ ok: true, ...r2, fonte: alvo.fonte, versao: alvo.versao.version });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/plugins/:id/enable', async (req, res) => {
    try {
      const permissoes = Array.isArray(req.body?.permissoes) ? req.body.permissoes : [];
      if (permissoes.length) await plugins.conceder(req.params.id, permissoes);
      await plugins.ativar(req.params.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/plugins/:id/disable', async (req, res) => {
    try {
      await plugins.desativar(req.params.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/plugins/:id/test', async (req, res) => {
    try {
      // sem defaults aqui: o PluginManager usa o exemplo do manifesto quando o corpo não manda nada
      const b = req.body || {};
      const r = await plugins.testar(req.params.id, {
        tipo: b.tipo === 'stage' ? 'stage' : b.tipo === 'chat' ? 'chat' : undefined,
        usuario: b.usuario !== undefined ? String(b.usuario) : undefined,
        texto: b.texto !== undefined ? String(b.texto) : undefined,
        fonteNome: b.fonteNome !== undefined ? String(b.fonteNome) : undefined,
      });
      res.json(r);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  // Diagnóstico do plugin: checklist com dicas (usado pelo botão "Diagnóstico" do painel)
  api.get('/plugins/:id/doctor', (req, res) => {
    try {
      res.json(plugins.diagnosticar(req.params.id));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  // Ações do painel do plugin (botões do painel do próprio plugin): chegam ao processo como evento "panel"
  api.post('/plugins/:id/panel', (req, res) => {
    try {
      res.json(plugins.painelAcao(req.params.id, req.body?.nome, req.body?.dados));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.get('/plugins/:id/rules', (req, res) => {
    try {
      res.json(plugins.regrasDe(req.params.id));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/plugins/:id/rules', async (req, res) => {
    try {
      res.json(await plugins.salvarRegras(req.params.id, req.body?.regras));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/plugins/:id/restart', async (req, res) => {
    try {
      const rt = plugins.runtimes.get(req.params.id);
      if (rt) await rt.reiniciar();
      else await plugins.ativar(req.params.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/plugins/disable-all', async (req, res) => {
    await plugins.desativarTodos();
    res.json({ ok: true });
  });
  api.delete('/plugins/:id', async (req, res) => {
    try {
      await plugins.remover(req.params.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  // settings do plugin (declarados no manifesto): lidos/gravados em data/plugins/<id>/settings.json
  // plugin-settings-route
  api.get('/plugins/:id/settings', (req, res) => {
    const id = req.params.id;
    const m = plugins.manifestoDe(id);
    if (!m) return res.status(404).json({ error: 'plugin não encontrado' });
    let salvo = {};
    try {
      salvo = JSON.parse(fsSync.readFileSync(path.join(DATA, 'plugins', id, 'settings.json'), 'utf8')) || {};
    } catch { }
    const chaves = new Set((m.settings || []).map((s) => s.key));
    const settings = {};
    for (const s of m.settings || []) settings[s.key] = salvo[s.key] ?? s.default ?? (s.type === 'checkbox' ? false : '');
    for (const k of Object.keys(salvo)) if (!chaves.has(k)) settings[k] = salvo[k];
    res.set('Cache-Control', 'no-store').json({ settings, campos: m.settings || [] });
  });
  api.post('/plugins/:id/settings', (req, res) => {
    const id = req.params.id;
    const m = plugins.manifestoDe(id);
    if (!m) return res.status(404).json({ error: 'plugin não encontrado' });
    const corpo = req.body || {};
    const settings = {};
    for (const campo of m.settings || []) {
      if (!(campo.key in corpo)) continue;
      const valor = corpo[campo.key];
      if (campo.type === 'number') settings[campo.key] = Number(valor) || 0;
      else if (campo.type === 'checkbox') settings[campo.key] = !!valor;
      else settings[campo.key] = String(valor ?? '').slice(0, 2000);
    }
    const arquivo = path.join(DATA, 'plugins', id, 'settings.json');
    try {
      fsSync.mkdirSync(path.dirname(arquivo), { recursive: true });
      fsSync.writeFileSync(arquivo, JSON.stringify(settings, null, 2), 'utf8');
      plugins.auditar({ tipo: 'settings', id, chaves: Object.keys(settings) });
      // plugin de código pega a configuração nova na próxima leitura (settings.get() é síncrono e lê o arquivo)
      const rt = plugins.runtimes.get(id);
      if (rt?.ativo) rt.enviarEvento('settings', settings);
      res.json({ settings });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.get('/plugins/:id/log', (req, res) => {
    res.type('text/plain').send(plugins.lerLog(req.params.id));
  });
  // painel do plugin (iframe): valida :id, decodeURIComponent e limite de diretório com path.sep
  const PLUGIN_ID_RE = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/i;
  api.use('/plugins/:id/ui', (req, res) => {
    const pid = String(req.params.id || '');
    if (!PLUGIN_ID_RE.test(pid)) return res.status(400).end();
    let rel;
    try {
      rel = decodeURIComponent(req.path).replace(/^\/+/, '');
    } catch {
      return res.status(400).end();
    }
    if (!rel || rel.includes('..') || rel.includes('\0')) return res.status(400).end();
    const base = path.resolve(DATA, 'plugins', pid);
    const alvo = path.resolve(base, rel);
    if (!alvo.startsWith(base + path.sep) || !fsSync.existsSync(alvo)) return res.status(404).end();
    res.sendFile(alvo);
  });

  // Stingers customizáveis entre cenas (WebM/MOV/MP4/PNG/GIF/WebP, máx. 50 MB)
  const STINGERS_DIR = path.join(DATA, 'stingers');
  const STINGER_RE = /^[a-z0-9._-]+\.(webm|mov|mp4|png|gif|webp)$/i;
  app.get('/stingers/:name', (req, res) => {
    const name = String(req.params.name || '');
    if (!STINGER_RE.test(name)) return res.status(400).end();
    const fp = path.resolve(STINGERS_DIR, name);
    if (!fp.startsWith(path.resolve(STINGERS_DIR) + path.sep) || !fsSync.existsSync(fp)) return res.status(404).end();
    res.sendFile(fp);
  });
  api.post('/stinger/upload', express.raw({ type: ['video/*', 'image/*', 'application/octet-stream'], limit: '50mb' }), async (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length < 32) return res.status(400).json({ error: 'Arquivo vazio ou inválido.' });
      const rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'stinger.webm'));
      const extMatch = rawName.toLowerCase().match(/\.(webm|mov|mp4|png|gif|webp)$/);
      const ext = extMatch ? extMatch[1] : 'webm';
      const safeName = `stinger-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
      await fs.mkdir(STINGERS_DIR, { recursive: true });
      await fs.writeFile(path.join(STINGERS_DIR, safeName), req.body);
      res.json({ ok: true, url: `/stingers/${safeName}`, name: safeName });
    } catch (e) {
      res.status(500).json({ error: e.message || 'Falha ao salvar stinger.' });
    }
  });

  api.post('/social/feature', (req, res) => {
    socialScraper.featureMessage(req.body?.message || null);
    res.json({ ok: true, featured: socialScraper.currentFeatured });
  });
  api.post('/social/hide', (req, res) => {
    socialScraper.hideMessage();
    res.json({ ok: true });
  });
  api.post('/social/clear-all', (req, res) => {
    socialScraper.clearAllMessages();
    res.json({ ok: true });
  });
  api.get('/social/queue', (req, res) => res.set('Cache-Control', 'no-store').json(socialScraper.queue));
  api.post('/social/queue', (req, res) => {
    socialScraper.addToQueue(req.body?.message);
    res.json({ ok: true, queue: socialScraper.queue });
  });
  api.delete('/social/queue/:id', (req, res) => {
    socialScraper.removeFromQueue(req.params.id);
    res.json({ ok: true, queue: socialScraper.queue });
  });
  api.post('/social/queue/clear', (req, res) => {
    socialScraper.clearQueue();
    res.json({ ok: true });
  });

  // Central de Replay & VAR: persistência, quotas de disco e exportação de clipes
  const replayStore = new ReplayStore({ recordingsDir: recDir, ffmpegInfo, dataDir: DATA });
  // Partidas que ficaram `inProgress` de uma execução anterior não podem bloquear cota/REC.
  await replayStore.recoverInterruptedSessions().catch((err) => console.warn('[replay] Recuperação falhou:', err.message));
  api.get('/replay/clips', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store').json(await replayStore.listClips());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.get('/replay/config', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store').json(await replayStore.getStorageUsage());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.post('/replay/config', async (req, res) => {
    try {
      const { maxDiskMb, maxBufferSecs, customReplayDir, replayDir } = req.body || {};
      const updated = await replayStore.saveConfig({
        maxDiskMb: typeof maxDiskMb === 'number' ? maxDiskMb : (maxDiskMb !== undefined ? Number(maxDiskMb) : undefined),
        maxBufferSecs: typeof maxBufferSecs === 'number' ? maxBufferSecs : (maxBufferSecs !== undefined ? Number(maxBufferSecs) : undefined),
        customReplayDir: customReplayDir !== undefined ? customReplayDir : replayDir,
      });
      res.json({ ok: true, config: updated });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.post('/replay/clear', async (req, res) => {
    try {
      res.json(await replayStore.clearAllClips());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Abre o diretório de replays ativo no gerenciador de arquivos do sistema operacional
  api.post('/replay/open-folder', async (req, res) => {
    try {
      const dir = replayStore.dir;
      await openFolder(dir);
      res.json({ ok: true, dir });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Diálogo nativo para escolher a pasta de gravação de replays
  api.post('/replay/pick-folder', async (req, res) => {
    try {
      const chosen = await pickFolder(replayStore.dir, 'Escolha a pasta para salvar replays e gravações de jogos');
      if (chosen) {
        const updated = await replayStore.saveConfig({ customReplayDir: chosen });
        return res.json({ ok: true, dir: chosen, config: updated });
      }
      res.json({ ok: false, canceled: true, dir: replayStore.dir });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Servidor de arquivos de replay e partidas contínuas com suporte HTTP 206 (Range requests para seek suave)
  api.get('/replay/file/:name', (req, res) => {
    try {
      const safeName = path.basename(req.params.name);
      const filePath = path.join(replayStore.dir, safeName);
      if (!existsSync(filePath)) {
        // Fallback para o diretório padrão se foi movido recentemente
        const fallbackPath = path.join(replayStore.defaultDir, safeName);
        if (existsSync(fallbackPath)) {
          return res.sendFile(fallbackPath, { acceptRanges: true });
        }
        return res.status(404).send('Arquivo não encontrado');
      }
      res.sendFile(filePath, { acceptRanges: true });
    } catch (err) {
      res.status(500).send(err.message);
    }
  });
  // Miniatura JPEG do lance (a lista carrega instantânea depois de reiniciar)
  api.get('/replay/thumb/:id', (req, res) => {
    try {
      const safeId = path.basename(String(req.params.id || '')).replace(/\.jpg$/i, '');
      const filePath = path.join(replayStore.dir, `${safeId}.jpg`);
      if (!existsSync(filePath)) return res.status(404).send('Miniatura não encontrada');
      res.sendFile(filePath, { headers: { 'Cache-Control': 'public, max-age=86400' } });
    } catch (err) {
      res.status(500).send(err.message);
    }
  });
  api.post('/replay/thumb/:id', express.raw({ type: 'image/jpeg', limit: '400kb' }), async (req, res) => {
    try {
      const url = await replayStore.saveThumb(req.params.id, req.body);
      if (!url) return res.status(400).json({ ok: false, error: 'Miniatura inválida' });
      res.json({ ok: true, thumbUrl: url });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Inicia gravação contínua de jogo/partida (estilo futebol 90min+ direto no disco)
  api.post('/replay/match/start', async (req, res) => {
    try {
      const { sourceId, title } = req.body || {};
      const result = await replayStore.startMatchRecording({ sourceId, title });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Recebe chunk contínuo do navegador e anexa atômico ao arquivo da partida
  api.post('/replay/match/chunk', express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '64mb' }), async (req, res) => {
    try {
      const result = await replayStore.appendMatchChunk(req.body);
      res.status(result?.ok === false ? 409 : 200).json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Encerra a gravação contínua de jogo/partida
  api.post('/replay/match/stop', async (req, res) => {
    try {
      const result = await replayStore.stopMatchRecording();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Consulta status da gravação contínua de jogo
  api.get('/replay/match/status', async (req, res) => {
    // Console aberto depois de crash: a sessão antiga está sem heartbeat — finaliza antes de responder.
    if (replayStore.isMatchStale()) {
      await replayStore.stopMatchRecording().catch(() => { });
    }
    res.json(replayStore.getMatchStatus());
  });
  // Heartbeat da janela do console: sessão viva sem novo pedaço (evita partida órfã ao fechar/cair).
  api.post('/replay/match/heartbeat', (req, res) => {
    res.json(replayStore.touchMatchSession());
  });
  api.post('/replay/save', express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '120mb' }), async (req, res) => {
    try {
      const metaHeader = req.headers['x-replay-meta'];
      let meta = {};
      if (metaHeader) {
        try { meta = JSON.parse(decodeURIComponent(metaHeader)); } catch { }
      }
      const saved = await replayStore.saveClip(req.body, meta);
      res.json({ ok: true, clip: saved });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Remux sob demanda (playout WebCodecs de clipes do buffer precisa de tamanhos conhecidos/Cues).
  api.post('/replay/remux', express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '200mb' }), async (req, res) => {
    try {
      const out = await replayStore.remuxBuffer(req.body);
      if (!out) return res.status(503).json({ ok: false, error: 'Remux indisponível' });
      res.set('Content-Type', 'video/webm').send(out);
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });
  // Versão suavizada do lance (interpolação 2× por mescla de quadros, gerada no console).
  api.post('/replay/clips/:id/smooth', express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '200mb' }), async (req, res) => {
    try {
      const fps = Number(req.headers['x-replay-smooth-fps']) || 60;
      const factor = Number(req.headers['x-replay-smooth-factor']) || 2;
      const meta = await replayStore.saveSmoothClip(req.params.id, req.body, { fps, factor });
      if (!meta) return res.status(404).json({ ok: false, error: 'Clipe não encontrado' });
      res.json({ ok: true, clip: meta });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // Versão suavizada gerada por WebCodecs (vídeo 60 fps) — o servidor junta o áudio do RAW.
  api.post('/replay/clips/:id/smooth-video', express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '400mb' }), async (req, res) => {
    try {
      const factor = Number(req.headers['x-replay-smooth-factor']) || 2;
      const meta = await replayStore.saveSmoothVideo(req.params.id, req.body, { factor });
      if (!meta) return res.status(404).json({ ok: false, error: 'Clipe não encontrado' });
      res.json({ ok: true, clip: meta });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.delete('/replay/clips/:id', async (req, res) => {
    try {
      const out = await replayStore.deleteClipDetailed(req.params.id);
      const status = out.ok ? 200 : (out.busy ? 409 : 400);
      res.status(status).json(out);
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });
  // Perfis de jogo (pastas, listas e até 99 categorias por jogo)
  api.get('/replay/profiles', async (req, res) => {
    try {
      const list = await replayStore.listProfiles();
      const activeData = await replayStore.loadProfileData();
      res.set('Cache-Control', 'no-store').json({ ...list, activeData });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.post('/replay/profiles', async (req, res) => {
    try {
      const { name, customDir, copyCategoriesFrom } = req.body || {};
      res.json(await replayStore.createProfile({ name, customDir, copyCategoriesFrom }));
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  api.post('/replay/profiles/:id/select', async (req, res) => {
    try {
      const out = await replayStore.selectProfile(req.params.id);
      if (!out) return res.status(404).json({ ok: false, error: 'Perfil não encontrado' });
      res.json(out);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  api.put('/replay/profiles/:id', async (req, res) => {
    try {
      const { name, customDir } = req.body || {};
      const out = await replayStore.updateProfile(req.params.id, { name, customDir });
      if (!out) return res.status(404).json({ ok: false, error: 'Perfil não encontrado' });
      res.json(out);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  api.delete('/replay/profiles/:id', async (req, res) => {
    try {
      const out = await replayStore.deleteProfile(req.params.id);
      res.status(out.ok ? 200 : 400).json(out);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.post('/replay/profiles/:id/pick-folder', async (req, res) => {
    try {
      const id = req.params.id;
      const startDir = replayStore.dir;
      const chosen = await pickFolder(startDir, 'Escolha a pasta própria para este perfil de jogo');
      if (!chosen) return res.json({ ok: false, canceled: true, dir: startDir });
      if (id === 'new') return res.json({ ok: true, dir: chosen });
      const out = await replayStore.updateProfile(id, { customDir: chosen });
      if (!out) return res.status(404).json({ ok: false, error: 'Perfil não encontrado' });
      res.json({ ok: true, dir: chosen, ...out });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.get('/replay/categories', async (req, res) => {
    try {
      const data = await replayStore.loadProfileData();
      res.set('Cache-Control', 'no-store').json({ categories: data.categories, lists: data.lists, activeListId: data.activeListId });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.put('/replay/categories', async (req, res) => {
    try {
      const out = await replayStore.saveCategories(req.body?.categories);
      res.json(out);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
  // Bancos de eventos (estilo vMix Replay List 1..8)
  api.get('/replay/lists', async (req, res) => {
    try {
      const data = await replayStore.loadProfileData();
      res.set('Cache-Control', 'no-store').json({ lists: data.lists, activeListId: data.activeListId });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });
  api.post('/replay/lists', async (req, res) => {
    try {
      const out = await replayStore.createList(req.body?.name);
      res.status(out.ok ? 200 : 400).json(out);
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  api.put('/replay/lists/:id', async (req, res) => {
    try {
      const out = await replayStore.renameList(req.params.id, req.body?.name);
      res.status(out.ok ? 200 : 400).json(out);
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  api.delete('/replay/lists/:id', async (req, res) => {
    try {
      const out = await replayStore.deleteList(req.params.id);
      res.status(out.ok ? 200 : 400).json(out);
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  api.post('/replay/lists/:id/select', async (req, res) => {
    try {
      const out = await replayStore.selectList(req.params.id);
      res.status(out.ok ? 200 : 404).json(out);
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  api.post('/replay/match/:id/clip', async (req, res) => {
    try {
      const out = await replayStore.extractMatchClip(req.params.id, req.body || {});
      res.status(out.ok ? 200 : 400).json(out);
    } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
  });
  api.post('/replay/dedupe', async (req, res) => {
    try {
      res.json(await replayStore.dedupeClips());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Renomear / categorizar lance na playlist (persistido no JSON do clipe)
  api.put('/replay/clips/:id', async (req, res) => {
    try {
      const { title, categoryIds, speed, tag, listId, markIn, markOut, notes, starred, angleSlot, camLabel } = req.body || {};
      const meta = await replayStore.updateClip(req.params.id, { title, categoryIds, speed, tag, listId, markIn, markOut, notes, starred, angleSlot, camLabel });
      if (!meta) return res.status(404).json({ ok: false, error: 'Clipe não encontrado' });
      res.json({ ok: true, clip: meta });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  api.post('/social/auto', (req, res) => {
    const { autoSequence, autoDur, autoSuperChat } = req.body || {};
    socialScraper.setAutoConfig({ autoSequence, autoDur, autoSuperChat });
    res.json({ ok: true, autoSequence: socialScraper.autoSequence, autoDur: socialScraper.autoDur, autoSuperChat: socialScraper.autoSuperChat });
  });

  // Compatibilidade com atalhos do YouTube
  api.get('/social/youtube', (req, res) => res.set('Cache-Control', 'no-store').json(socialScraper.info()));
  api.post('/social/youtube/start', async (req, res) => {
    try {
      const { url, videoId } = req.body || {};
      res.json(await socialScraper.start({ url, videoId }));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/social/youtube/stop', async (req, res) => {
    await socialScraper.stop();
    res.json({ ok: true });
  });

  // ---------- aceleração de vídeo por SoC (Rockchip MPP e afins) ----------
  api.get('/hw', async (req, res) => {
    try {
      res.json(await hwVideo.info(ffmpegInfo));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.post('/hw/rockchip', localOnly, async (req, res) => {
    try {
      if (!hwVideo.podeInstalarRockchip()) throw new Error('Esta máquina não é Linux ARM Rockchip.');
      if (hwVideo.instalado()) {
        await detectFfmpeg();
        return res.json({ ok: true, ja: true });
      }
      // devolve na hora e instala em segundo plano: 98 MB demora e o navegador não deve esperar
      res.status(202).json({ ok: true, iniciado: true });
      hwVideo
        .instalarRockchip((p) => {
          hwVideo.state.progresso = p;
        })
        .then(async () => {
          await detectFfmpeg();
          console.log('[hwvideo] encoder ativo agora:', ffmpegInfo.escolhido || ffmpegInfo.encoders?.[0]?.id || 'libx264');
        })
        .catch((e) => console.warn('[hwvideo] falha ao instalar:', e.message));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.delete('/hw/rockchip', localOnly, async (req, res) => {
    try {
      await hwVideo.removerRockchip();
      await detectFfmpeg();
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  api.get('/system', (req, res) => {
    const ips = lanIps();
    res.json({
      version: APP_VERSION,
      updateTarget: UPDATE_TARGET,
      ffmpeg: { ...ffmpegInfo, download: deps.state.ffmpeg },
      hw: { soc: hwVideo.soc, label: describeSoc(hwVideo.soc), encoder: ffmpegInfo.escolhido || null },
      ytdlp: { ...ytdlp.info(), download: deps.state['yt-dlp'] },
      presets: PRESETS,
      httpPort: HTTP_PORT,
      httpsPort: HTTPS_PORT,
      lan: ips.map((i) => ({ ...i, url: `https://${i.address}:${HTTPS_PORT}`, httpUrl: `http://${i.address}:${HTTP_PORT}` })),
      tunnel: tunnel.info(),
      settings: store.getSettings(),
      rooms: hub.roomStats(),
      broadcasts: broadcasts.list(),
      recordingsDir: recDir(),
      recordingsDefault: DEFAULT_RECORDINGS,
    });
  });

  // Lista monitores reais do SO (Windows) para diagnóstico do Projetor multi-tela.
  let screensCache = { at: 0, screens: [] };
  api.get('/system/screens', localOnly, async (req, res) => {
    if (process.platform !== 'win32') return res.json({ screens: [], platform: process.platform });
    if (Date.now() - screensCache.at < 2000 && screensCache.screens.length) {
      return res.json({ screens: screensCache.screens, platform: 'win32' });
    }
    try {
      const { execFile } = await import('node:child_process');
      const ps = "Add-Type -AssemblyName System.Windows.Forms; $i=0; [System.Windows.Forms.Screen]::AllScreens | ForEach-Object { [PSCustomObject]@{ index=$i++; label=($_.DeviceName -replace '\\\\\\\\\\.\\\\',''); primary=$_.Primary; x=$_.Bounds.X; y=$_.Bounds.Y; width=$_.Bounds.Width; height=$_.Bounds.Height; availX=$_.WorkingArea.X; availY=$_.WorkingArea.Y; availWidth=$_.WorkingArea.Width; availHeight=$_.WorkingArea.Height } } | ConvertTo-Json -Compress";
      const out = await new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 4000, windowsHide: true }, (err, stdout) => {
          if (err || !stdout) return resolve('');
          resolve(String(stdout).trim());
        });
      });
      if (!out) return res.json({ screens: [], platform: 'win32' });
      const parsed = JSON.parse(out);
      const screens = Array.isArray(parsed) ? parsed : [parsed];
      screensCache = { at: Date.now(), screens };
      res.json({ screens, platform: 'win32' });
    } catch {
      res.json({ screens: [], platform: 'win32' });
    }
  });

  // ---------- download de vídeo do YouTube (yt-dlp + FFmpeg) ----------
  api.post('/media/ytdl', localOnly, async (req, res) => {
    try {
      const job = await ytdlp.start(req.body?.url);
      res.status(202).json(job);
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message || 'Falha ao iniciar o download.' });
    }
  });
  api.get('/media/ytdl/:id', localOnly, (req, res) => {
    const job = ytdlp.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Download não encontrado.' });
    res.set('Cache-Control', 'no-store').json(job);
  });
  api.get('/media/ytdl/:id/file', localOnly, async (req, res) => {
    const f = ytdlp.file(req.params.id);
    if (!f) return res.status(404).json({ error: 'Arquivo ainda não está pronto.' });
    try {
      const st = await fs.stat(f.file);
      if (!st.isFile() || !st.size) return res.status(404).json({ error: 'Arquivo vazio ou ausente.' });
      // sendFile trata Range/abort/Content-Length corretamente. O stream manual derrubava a conexão no meio
      // (o navegador reportava "Failed to fetch") quando o arquivo era grande ou o cliente pedia pedaços.
      res.sendFile(path.resolve(f.file), { headers: { 'Content-Type': f.mime, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' } }, (err) => {
        if (!err) return;
        if (err.code === 'ECONNABORTED' || res.headersSent) return;
        console.warn('[ytdlp] falha ao servir arquivo:', err.message);
        if (!res.headersSent) res.status(404).json({ error: 'Arquivo não encontrado: ' + err.message });
      });
    } catch (e) {
      if (!res.headersSent) res.status(404).json({ error: 'Arquivo não encontrado: ' + e.message });
    }
  });
  api.delete('/media/ytdl/:id', localOnly, async (req, res) => {
    await ytdlp.remove(req.params.id);
    res.json({ ok: true });
  });

  api.get('/settings', (req, res) => res.json(store.getSettings()));
  // espaço livre na pasta das gravações (checagem antes de entrar ao vivo / gravar). Só leitura; o Android não tem
  // esta rota e o estúdio simplesmente pula o item quando ela falta.
  api.get('/disk', async (req, res) => {
    const dir = recDir();
    try {
      await fs.mkdir(dir, { recursive: true });
      const st = await fs.statfs(dir);
      res.json({ dir, free: st.bavail * st.bsize, total: st.blocks * st.bsize });
    } catch (e) {
      res.status(500).json({ error: e.message, dir });
    }
  });
  api.put('/settings', async (req, res) => {
    const body = { ...(req.body || {}) };
    // pasta das gravações: precisa ser um caminho absoluto onde dá para escrever ('' volta para a padrão)
    if (typeof body.recordingsDir === 'string') {
      const dir = body.recordingsDir.trim();
      if (dir) {
        if (!path.isAbsolute(dir)) return res.status(400).json({ error: 'Use o caminho completo da pasta (ex.: D:\\Gravações).' });
        try {
          await fs.mkdir(dir, { recursive: true });
          const probe = path.join(dir, '.castdeck-teste');
          await fs.writeFile(probe, 'ok');
          await fs.unlink(probe);
        } catch (e) {
          return res.status(400).json({ error: 'Não foi possível gravar nessa pasta: ' + e.message });
        }
        body.recordingsDir = path.resolve(dir);
      }
    }
    res.json(store.updateSettings(body));
  });
  // abre a janela nativa de "escolher pasta" do sistema (Windows/macOS/Linux) e devolve o caminho escolhido
  api.post('/pick-folder', async (req, res) => {
    try {
      const dir = await pickFolder(String(req.body?.start || recDir()), String(req.body?.title || 'Escolha a pasta'));
      res.json({ dir: dir || null });
    } catch (e) {
      res.status(501).json({ error: e.message });
    }
  });
  api.get('/tunnel', (req, res) => res.json(tunnel.info()));
  api.post('/tunnel/start', (req, res) => {
    tunnel.start(HTTP_PORT);
    res.json(tunnel.info());
  });
  api.post('/tunnel/restart', (req, res) => {
    tunnel.restart();
    res.json(tunnel.info());
  });
  api.post('/tunnel/stop', (req, res) => {
    tunnel.stop();
    res.json(tunnel.info());
  });

  // ---------- entradas RTMP/SRT (drones e câmeras) ----------
  api.get('/ingest', (req, res) => res.json(ingest.info()));
  api.post('/ingest/enable', async (req, res) => {
    try {
      res.json(await ingest.setEnabled(!!req.body?.on));
    } catch (e) {
      res.status(500).json({ error: e.message || 'Falha ao ligar as entradas.' });
    }
  });
  api.post('/ingest/sources', (req, res) => {
    try {
      const src = ingest.addSource(String(req.body?.name || ''), { studioId: String(req.body?.studioId || '') });
      res.json(src);
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao criar entrada.' });
    }
  });
  api.put('/ingest/sources/:key', (req, res) => {
    try {
      const src = ingest.renameSource(String(req.params.key || ''), String(req.body?.name || ''));
      if (!src) return res.status(404).json({ error: 'Entrada não encontrada.' });
      res.json(src);
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao renomear entrada.' });
    }
  });
  api.post('/ingest/sources/:key/studio', (req, res) => {
    try {
      const studioId = String(req.body?.studioId || '');
      if (!store.getStudio(studioId)) return res.status(404).json({ error: 'Estúdio não encontrado.' });
      const src = ingest.bindSource(String(req.params.key || ''), studioId);
      if (!src) return res.status(404).json({ error: 'Entrada não encontrada.' });
      res.json(src);
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao vincular entrada.' });
    }
  });
  api.delete('/ingest/sources/:key', async (req, res) => {
    try {
      const ok = await ingest.removeSource(String(req.params.key || ''));
      if (!ok) return res.status(404).json({ error: 'Entrada não encontrada.' });
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: e.message || 'Falha ao remover entrada.' });
    }
  });
  // chave do canal IFB do app nativo (separada de outKey/ccKey)
  api.get('/ifb/key/:id', (req, res) => {
    const id = String(req.params.id || '');
    if (!store.getStudio(id)) return res.status(404).json({ error: 'Estúdio não encontrado' });
    res.set('Cache-Control', 'no-store').json({ key: store.studioIfbKey(id), regen: false });
  });
  api.post('/ifb/key/:id/regen', (req, res) => {
    const id = String(req.params.id || '');
    if (!store.getStudio(id)) return res.status(404).json({ error: 'Estúdio não encontrado' });
    const key = store.studioIfbKey(id, true);
    ifb.resetStudio(id);
    res.json({ key, regen: true });
  });


  // Chamadas WhatsApp: status e abertura do navegador dedicado.
  api.get('/wa-call/status', (req, res) => res.set('Cache-Control', 'no-store').json(waCalls.info()));
  api.post('/wa-call/browser', (req, res) => {
    try { res.json(waCalls.openBrowser()); }
    catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });
  api.post('/ingest/whep/:key', express.text({ type: ['application/sdp', 'text/plain'], limit: '256kb' }), async (req, res) => {
    try {
      const r = await ingest.whep(req.params.key, String(req.body || ''));
      res.status(r.status).set('Content-Type', r.status < 300 ? 'application/sdp' : 'text/plain; charset=utf-8');
      if (r.play) res.set('X-Ingest-Path', r.play);
      res.send(r.body);
    } catch (e) {
      res.status(502).type('text/plain').send('MediaMTX não respondeu: ' + e.message);
    }
  });
  api.post('/open', (req, res) => {
    const mode = req.body?.mode === 'app' ? 'app' : 'browser';
    openApp(mode);
    res.json({ ok: true, mode, url: `http://localhost:${HTTP_PORT}` });
  });
  // abre no navegador padrão um endereço do site oficial (download de atualização)
  api.post('/open-url', (req, res) => {
    const url = String(req.body?.url || '');
    if (!/^https:\/\/cast\.flue\.live\/[A-Za-z0-9._\/-]*$/.test(url)) return res.status(400).json({ error: 'Endereço não permitido' });
    openBrowser(url);
    res.json({ ok: true });
  });
  // atualização dentro do app: baixa (com progresso), confere o SHA-256, troca o executável e reinicia
  api.get('/update/status', (req, res) => res.set('Cache-Control', 'no-store').json(updater.status()));
  api.post('/update/download', (req, res) => res.json(updater.download()));
  api.post('/update/install', async (req, res) => {
    if (broadcasts.list().length) return res.status(409).json({ error: 'Encerre a transmissão/gravação antes de atualizar.' });
    try {
      await updater.install();
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    res.json({ ok: true, ...updater.status() });
    setTimeout(() => shutdown(), 400);
  });
  // usados pelo CastDeck.exe (janela nativa/splash/bandeja)
  // exe: nome do executável extraído pelo lançador (castdeck-server-<versão>-<hash>.exe). O lançador compara com o
  // próprio build para não reaproveitar um servidor antigo que ficou aberto (senão a versão nova abre com o código velho)
  // `build` = identidade exata da build (o launcher passa CASTDECK_BUILD_ID): permite ao app novo
  // reconhecer um servidor órfão de outra build mesmo com a mesma versão (antes ele reaproveitava o antigo).
  api.get('/health', (req, res) =>
    res.json({
      ok: true,
      app: 'castdeck',
      product: 'castdeck-local',
      live: broadcasts.list?.().length || 0,
      exe: path.basename(process.execPath),
      version: APP_VERSION,
      build: process.env.CASTDECK_BUILD_ID || '',
      platform: process.platform,
    }),
  );
  // WhatsApp local (Baileys/WhatsApp Web, experimental): só neste PC; a live não depende dele.
  api.get('/whatsapp/status', (req, res) => res.set('Cache-Control', 'no-store').json(whatsapp.info()));
  api.get('/whatsapp/settings', (req, res) => res.set('Cache-Control', 'no-store').json(whatsapp.settings));
  api.put('/whatsapp/settings', async (req, res) => {
    try { res.json(await whatsapp.setSettings(req.body || {})); }
    catch (e) { res.status(400).json({ error: e.message || 'Falha ao salvar as preferências do WhatsApp.' }); }
  });
  api.get('/whatsapp/media/:id', async (req, res) => {
    const m = whatsapp.media(String(req.params.id || ''));
    if (!m) return res.status(404).json({ error: 'Mídia não encontrada' });
    try {
      const st = await fs.stat(m.file);
      const total = st.size;
      res.set('Cache-Control', 'no-store');
      res.set('Content-Type', m.mime || 'application/octet-stream');
      res.set('Accept-Ranges', 'bytes');
      const range = String(req.headers.range || '');
      const hit = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (hit) {
        let start = hit[1] === '' ? null : Number(hit[1]);
        let end = hit[2] === '' ? null : Number(hit[2]);
        if (start === null && end !== null) {
          start = Math.max(0, total - end);
          end = total - 1;
        } else {
          start = start === null ? 0 : Math.max(0, Math.min(total - 1, start));
          end = end === null ? total - 1 : Math.max(start, Math.min(total - 1, end));
        }
        if (start >= total) {
          res.status(416).set('Content-Range', `bytes */${total}`).end();
          return;
        }
        res.status(206);
        res.set('Content-Range', `bytes ${start}-${end}/${total}`);
        res.set('Content-Length', String(end - start + 1));
        if (req.method === 'HEAD') return res.end();
        fsSync.createReadStream(m.file, { start, end }).pipe(res);
        return;
      }
      res.set('Content-Length', String(total));
      if (req.method === 'HEAD') return res.end();
      fsSync.createReadStream(m.file).pipe(res);
    } catch {
      res.status(404).json({ error: 'Mídia não encontrada' });
    }
  });
  api.post('/whatsapp/connect', async (req, res) => {
    try {
      res.json(await whatsapp.connect());
    } catch (e) {
      res.status(500).json({ error: e.message || 'Falha ao conectar o WhatsApp.' });
    }
  });
  api.post('/whatsapp/disconnect', async (req, res) => res.json(await whatsapp.disconnect()));
  api.post('/whatsapp/logout', async (req, res) => res.json(await whatsapp.logout()));
  api.delete('/whatsapp/messages/:id', async (req, res) => {
    try {
      res.json(await whatsapp.remove(String(req.params.id || '')));
    } catch (e) {
      res.status(500).json({ error: e.message || 'Falha ao apagar a mensagem do WhatsApp.' });
    }
  });
  api.delete('/whatsapp/messages', async (req, res) => res.json(await whatsapp.clear()));
  // Diagnóstico para suporte: somente dados operacionais, sem chaves de transmissão nem credenciais TURN.
  api.get('/diagnostics', (req, res) => {
    const mem = process.memoryUsage();
    const s = store.getSettings();
    res.set('Cache-Control', 'no-store').json({
      generatedAt: new Date().toISOString(),
      app: {
        version: APP_VERSION,
        target: UPDATE_TARGET,
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        packaged,
        pid: process.pid,
        uptimeSec: Math.round(process.uptime()),
      },
      os: {
        platform: os.platform(),
        release: os.release(),
        arch: os.arch(),
        cpu: os.cpus()?.[0]?.model || '',
        cores: os.cpus()?.length || 0,
        totalMem: os.totalmem(),
        freeMem: os.freemem(),
        load: os.loadavg(),
      },
      memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal, external: mem.external },
      paths: { data: DATA, recordings: recDir(), public: PUBLIC },
      settings: {
        tunnelProvider: s.tunnelProvider,
        autoTunnel: s.autoTunnel,
        openMode: s.openMode,
        rawMic: !!s.rawMic,
        recordingsDir: s.recordingsDir || '',
        ingestEnabled: !!s.ingest?.enabled,
      },
      ffmpeg: { available: ffmpegInfo.available, version: ffmpegInfo.version, encoders: ffmpegInfo.encoders?.map((e) => e.id) || [], error: ffmpegInfo.error || null },
      tunnel: tunnel.info(),
      ingest: ingest.info(),
      dsk: dsk.info(),
      whatsapp: { status: whatsapp.status, experimental: true, messages: whatsapp.messages.length, chats: whatsapp.chats.size },
      updater: updater.status(),
      rooms: hub.roomStats(),
      broadcasts: broadcasts.list(),
      counts: { studios: store.listStudios().length, destinations: store.listDestinations().length },
    });
  });
  api.post('/quit', (req, res) => {
    res.json({ ok: true });
    setTimeout(() => shutdown(), 50);
  });

  api.get('/studios', (req, res) => res.json(store.listStudios()));
  api.post('/studios', (req, res) => res.status(201).json(store.createStudio(req.body?.name)));
  api.get('/studios/:id', (req, res) => {
    const s = store.getStudio(req.params.id);
    s ? res.json(s) : res.status(404).json({ error: 'not found' });
  });
  api.put('/studios/:id', (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'corpo inválido' });
    const rev = store.conflictFor(req.params.id, body);
    if (rev !== null) return res.status(409).json({ error: 'O estúdio foi alterado em outra janela', rev });
    const s = store.updateStudio(req.params.id, body);
    s ? res.json({ id: s.id, name: s.name, rev: s.rev || 0, updatedAt: s.updatedAt }) : res.status(404).json({ error: 'not found' });
  });
  api.delete('/studios/:id', (req, res) => res.json({ ok: store.deleteStudio(req.params.id) }));
  // o estúdio publica a enquete no ar e recebe os votos que chegaram pela página /vote
  api.post('/studios/:id/poll', (req, res) => res.json({ votes: pollHub.sync(req.params.id, req.body?.poll) }));
  // o estúdio publica a caixa de mensagens e recebe as que chegaram pela página /msg
  api.post('/studios/:id/msgs', (req, res) => res.json({ msgs: msgHub.sync(req.params.id, req.body?.box) }));
  // o estúdio publica o sorteio e recebe os participantes que entraram pela página /raffle
  api.post('/studios/:id/raffle', (req, res) => res.json({ entries: raffleHub.sync(req.params.id, req.body?.raffle) }));

  const maskKey = (d) => ({ ...d, key: d.key ? d.key.slice(0, 4) + '•'.repeat(Math.max(4, d.key.length - 4)) : '', hasKey: !!d.key });
  api.get('/destinations', (req, res) => res.json(store.listDestinations().map(maskKey)));
  api.post('/destinations', (req, res) => {
    const d = store.upsertDestination({ ...req.body, id: undefined });
    res.status(201).json(maskKey(d));
  });
  api.put('/destinations/:id', (req, res) => {
    const body = { ...req.body, id: req.params.id };
    const current = store.getDestination(req.params.id);
    if (!current) return res.status(404).json({ error: 'not found' });
    if (body.key === undefined || body.key === null || /•/.test(body.key)) body.key = current.key; // não sobrescreve chave mascarada
    res.json(maskKey(store.upsertDestination(body)));
  });
  api.delete('/destinations/:id', (req, res) => res.json({ ok: store.deleteDestination(req.params.id) }));

  // ---------- Conexões OAuth (tudo local) ----------
  // "Conectar conta" por plataforma: autoriza uma vez, cria/renova a live e preenche URL+chave sozinho.
  api.get('/connections', (req, res) => res.json({ providers: connections.providerInfo() }));
  api.post('/connections/:p/client', (req, res) => {
    try {
      res.json({ ok: true, client: connections.setClient(req.params.p, req.body || {}) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/connections/:p/authorize', async (req, res) => {
    try {
      const { device, done } = await connections.connect(req.params.p, { openBrowser: true });
      pendingConnections.set(req.params.p, done);
      done
        .then(() => {
          pendingConnections.delete(req.params.p);
          pendingError.delete(req.params.p);
        })
        .catch((e) => {
          pendingConnections.delete(req.params.p);
          pendingError.set(req.params.p, e.message || String(e));
          console.warn(`[connections] ${req.params.p}: ${e.message || e}`);
        });
      res.json({ ok: true, waiting: true, device: device || null });
    } catch (e) {
      res.status(400).json({ error: e.message || 'Falha ao iniciar a conexão.' });
    }
  });
  api.get('/connections/:p/authorize', (req, res) => {
    res.json({ error: pendingError.get(req.params.p) || '' });
  });
  api.delete('/connections/:p', async (req, res) => {
    try {
      res.json({ ok: await connections.disconnect(req.params.p) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  // Cria/renova a live do destino conectado (chamado no "Entrar ao vivo" e pelo botão "Renovar").
  api.post('/destinations/:id/prepare', async (req, res) => {
    const dest = store.getDestination(req.params.id);
    if (!dest) return res.status(404).json({ error: 'Destino não encontrado.' });
    try {
      const out = await connections.prepareLive(dest, {
        title: String(req.body?.title || '').slice(0, 120),
        studioName: store.getStudio(String(req.body?.studioId || ''))?.name || '',
      });
      if (!out) return res.status(400).json({ error: 'Este destino não usa conta conectada (chave manual).' });
      const saved = store.upsertDestination({
        ...dest,
        id: dest.id,
        url: out.url || dest.url,
        key: out.key || dest.key,
        ephemeral: !!out.ephemeral,
        liveRef: out.liveRef || dest.liveRef || '',
        connectionId: dest.platform,
        keyUpdatedAt: Date.now(),
      });
      let chat = null;
      if (out.chat) {
        const src = connections.chatSourceFor(dest.platform, out.chat);
        if (src) chat = src;
      }
      res.json({ ok: true, destination: maskKey(saved), chat });
    } catch (e) {
      res.status(400).json({ error: e.message || 'Não foi possível criar a live agora.' });
    }
  });

  api.get('/recordings', async (req, res) => {
    try {
      await fs.mkdir(recDir(), { recursive: true });
      const files = await fs.readdir(recDir());
      // arquivos sendo gravados agora (o player avisa que ainda está em andamento)
      const live = new Set(broadcasts.list().flatMap((b) => b.outputs.filter((o) => o.kind === 'record' && o.file && !['stopped', 'failed'].includes(o.state)).map((o) => o.file)));
      const list = await Promise.all(
        files.filter((f) => /\.(mp4|mkv|webm)$/i.test(f)).map(async (f) => {
          const st = await fs.stat(path.join(recDir(), f));
          return { name: f, size: st.size, mtime: st.mtimeMs, url: `/recordings/${encodeURIComponent(f)}`, recording: live.has(f), processing: isFinalizing(path.join(recDir(), f)) };
        }),
      );
      res.json(list.sort((a, b) => b.mtime - a.mtime));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  api.post('/recordings/open-folder', async (req, res) => {
    await fs.mkdir(recDir(), { recursive: true });
    openFolder(recDir());
    res.json({ ok: true });
  });
  // Multigravação: sessão independente; cada fonte chega por WebSocket e vira um WebM.
  api.post('/multirec/start', async (req, res) => {
    try {
      res.status(201).json(await multirec.start({ studioId: req.body?.studioId, sources: req.body?.sources, convertMp4: !!req.body?.convertMp4, videoKbps: req.body?.videoKbps }));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  api.post('/multirec/:id/convert', async (req, res) => {
    try {
      res.json(await multirec.convertSession(req.params.id));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });
  api.post('/multirec/:id/stop', async (req, res) => {
    try {
      res.json(await multirec.stop(req.params.id));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });
  api.get('/multirec/:id', (req, res) => {
    try {
      res.json(multirec.status(req.params.id));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });
  api.post('/multirec/:id/open-folder', (req, res) => {
    try {
      const s = multirec.status(req.params.id);
      openFolder(s.dir);
      res.json({ ok: true });
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });
  // só aceita um nome de arquivo de vídeo que exista na pasta das gravações (nada de caminhos)
  const recFile = async (name) => {
    const f = path.basename(String(name || ''));
    if (!/\.(mp4|mkv|webm)$/i.test(f)) return null;
    const full = path.join(recDir(), f);
    try { await fs.access(full); return full; } catch { return null; }
  };
  api.post('/recordings/reveal', async (req, res) => {
    const full = await recFile(req.body?.name);
    if (!full) return res.status(404).json({ error: 'Gravação não encontrada.' });
    revealFile(full);
    res.json({ ok: true });
  });
  api.post('/recordings/open', async (req, res) => {
    const full = await recFile(req.body?.name);
    if (!full) return res.status(404).json({ error: 'Gravação não encontrada.' });
    openFile(full);
    res.json({ ok: true });
  });
  // Fixa uma janela no topo (Always-on-Top / HWND_TOPMOST) do Windows pelo título
  api.post('/window/topmost', (req, res) => {
    const { title, top } = req.body || {};
    if (!title) return res.status(400).json({ error: 'title_required' });
    const ok = setWindowTopmost(title, top !== false);
    res.json({ ok, title, top: top !== false });
  });
  // antes de tocar no player: gravações antigas (MP4 fragmentado, sem índice) são finalizadas para ter duração e busca
  api.post('/recordings/prepare', async (req, res) => {
    const full = await recFile(req.body?.name);
    if (!full) return res.status(404).json({ error: 'Gravação não encontrada.' });
    const name = path.basename(full);
    const live = broadcasts.list().some((b) => b.outputs.some((o) => o.kind === 'record' && o.file === name && !['stopped', 'failed'].includes(o.state)));
    if (live) return res.json({ ok: true, recording: true });
    let finalized = false;
    if (isFinalizing(full)) {
      while (isFinalizing(full)) await new Promise((r) => setTimeout(r, 300));
    } else if ((await isFragmented(full)) || (await needsCompatibility(ffmpegInfo.path, full))) {
      finalized = await finalizeRecording(ffmpegInfo.path, full);
    }
    const st = await fs.stat(full).catch(() => null);
    res.json({ ok: true, finalized, size: st?.size || 0 });
  });
  api.delete('/recordings/:name', async (req, res) => {
    const name = path.basename(req.params.name);
    try {
      await fs.unlink(path.join(recDir(), name));
      res.json({ ok: true });
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });

  // ---------- Armazenamento e limpeza ----------
  // Gravações e cache de mídias convertidas. Arquivos mexidos nos últimos 2 min ficam (gravação em andamento).
  const CACHE_DIR = path.join(DATA, 'media-cache');
  const BUSY_MS = 2 * 60 * 1000;
  async function scanDir(dir, filter = () => true) {
    try {
      const names = await fs.readdir(dir);
      const out = [];
      for (const n of names) {
        if (!filter(n)) continue;
        try {
          const st = await fs.stat(path.join(dir, n));
          if (st.isFile()) out.push({ name: n, size: st.size, mtime: st.mtimeMs });
        } catch { }
      }
      return out;
    } catch {
      return [];
    }
  }
  const isRec = (n) => /\.(mp4|mkv|webm|flv|ts)$/i.test(n);
  const sum = (l) => l.reduce((a, f) => a + f.size, 0);
  api.get('/storage', async (req, res) => {
    const recs = await scanDir(recDir(), isRec);
    const cache = await scanDir(CACHE_DIR);
    const day = 86400000;
    const older = (d) => recs.filter((f) => Date.now() - f.mtime > d * day);
    res.json({
      recordings: { dir: recDir(), count: recs.length, bytes: sum(recs), older7: sum(older(7)), older30: sum(older(30)), older90: sum(older(90)), n7: older(7).length, n30: older(30).length, n90: older(90).length },
      cache: { count: cache.length, bytes: sum(cache) },
    });
  });
  api.post('/storage/clean', async (req, res) => {
    const { recordings, cache } = req.body || {};
    let freed = 0;
    let removed = 0;
    let skipped = 0;
    const kill = async (dir, list) => {
      for (const f of list) {
        if (Date.now() - f.mtime < BUSY_MS) {
          skipped++;
          continue;
        }
        try {
          await fs.unlink(path.join(dir, f.name));
          freed += f.size;
          removed++;
        } catch {
          skipped++;
        }
      }
    };
    // recordings: 'all' ou número de dias (apaga as mais antigas que isso)
    if (recordings === 'all' || Number(recordings) > 0) {
      const recs = await scanDir(recDir(), isRec);
      const days = recordings === 'all' ? 0 : Number(recordings);
      await kill(recDir(), recs.filter((f) => Date.now() - f.mtime >= days * 86400000));
    }
    if (cache) await kill(CACHE_DIR, await scanDir(CACHE_DIR));
    res.json({ ok: true, freed, removed, skipped });
  });

  // Proxy de imagens (avatares/emotes do chat de redes sociais). Mesma origem => o canvas do programa não fica "tainted".
  // Proteções: só http(s), bloqueia IPs privados/loopback (SSRF), só image/*, até 3 MB, no máximo 3 redirecionamentos.
  const isPrivateIp = (ip) => {
    if (net.isIPv6(ip)) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith('::ffff:127.') || ip.startsWith('::ffff:10.') || ip.startsWith('::ffff:192.168.');
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  };
  async function fetchPublic(raw, { maxBytes, okType, notOk }, hops = 0) {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol)) throw new Error('protocolo inválido');
    const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('endereço não permitido');
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Mozilla/5.0 CastDeck/1.0', Accept: '*/*' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      if (hops >= 3) throw new Error('redirecionamentos demais');
      return fetchPublic(new URL(r.headers.get('location'), u).href, { maxBytes, okType, notOk }, hops + 1);
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const type = r.headers.get('content-type') || '';
    if (okType && !okType.test(type)) throw new Error(notOk || 'tipo de conteúdo não permitido');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('conteúdo grande demais');
    return { type, buf, url: u.href };
  }
  const fetchPublicImage = (raw) => fetchPublic(raw, { maxBytes: 3 * 1024 * 1024, okType: /^image\//i, notOk: 'não é imagem' });
  const imgProxyCache = new Map(); // url -> { type, buf, at }
  api.get('/img-proxy', async (req, res) => {
    try {
      const rawUrl = String(req.query.u || '').trim();
      if (!rawUrl) return res.status(400).json({ error: 'url ausente' });
      let hit = imgProxyCache.get(rawUrl);
      if (!hit || Date.now() - hit.at > 86400000) {
        const data = await fetchPublicImage(rawUrl);
        hit = { type: data.type, buf: data.buf, at: Date.now() };
        imgProxyCache.set(rawUrl, hit);
        if (imgProxyCache.size > 800) imgProxyCache.delete(imgProxyCache.keys().next().value);
      }
      res.set({
        'Content-Type': hit.type,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox"
      }).send(hit.buf);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });


  // ---------- Notícias (RSS / Atom / RDF) para o letreiro ----------
  const feedCache = new Map(); // url -> { at, data }
  // Decodifica o corpo respeitando o charset (cabeçalho HTTP, declaração <?xml?> ou <meta>); sem declaração,
  // usa UTF-8 e cai para windows-1252 se houver bytes inválidos (feeds latin1 sem aviso).
  function decodeBody(buf, type = '') {
    const head = buf.subarray(0, 1024).toString('latin1');
    let enc = (type.match(/charset=([\w-]+)/i) || head.match(/^\s*<\?xml[^>]*encoding=["']([\w-]+)["']/i) || head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
    enc = enc?.toLowerCase();
    if (enc === 'iso-8859-1' || enc === 'latin1' || enc === 'iso-8859-15') enc = 'windows-1252';
    if (enc && !/^utf-?8$/.test(enc)) {
      try {
        return new TextDecoder(enc).decode(buf);
      } catch { }
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      return new TextDecoder('windows-1252').decode(buf);
    }
  }
  async function loadFeed(raw) {
    const hit = feedCache.get(raw);
    if (hit && Date.now() - hit.at < 60_000) return hit.data;
    const opts = { maxBytes: 3 * 1024 * 1024 };
    let r = await fetchPublic(raw, opts);
    let text = decodeBody(r.buf, r.type);
    // o usuário colou a página do site: tenta achar o feed declarado no <head>
    if (/<html[\s>]/i.test(text.slice(0, 3000)) && !/<(rss|feed|rdf:rdf)\b/i.test(text.slice(0, 3000))) {
      const link = text.match(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i)?.[0];
      const href = link?.match(/href=["']([^"']+)["']/i)?.[1];
      if (!href) throw new Error('nenhum feed RSS encontrado nessa página');
      r = await fetchPublic(new URL(href, r.url).href, opts);
      text = decodeBody(r.buf, r.type);
    }
    const data = { ...parseFeed(text), url: r.url };
    feedCache.set(raw, { at: Date.now(), data });
    return data;
  }
  api.get('/rss', localOnly, async (req, res) => {
    try {
      res.json(await loadFeed(String(req.query.u || '')));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.use('/api/v1', apiV1.router);
  app.use('/api', api);
  app.use('/recordings', localOnly, (req, res, next) => express.static(recDir())(req, res, next));

  // ---------- Conversão de mídia local ----------
  // O navegador não decodifica alguns contêineres/codecs comuns em clipes (MKV, AVI, TS, FLV, WebM no
  // Safari e no Chromium, AC3/E-AC3/DTS, HEVC antigo): o servidor converte para MP4 H.264 + AAC.
  //   ?mode=audio (padrão) -> só troca o áudio quando o vídeo já é H.264 (rápido)
  //   ?mode=media           -> entrega o arquivo inteiro tocável (H.264 + AAC, ≤1080p)
  const MEDIA_CACHE = path.join(DATA, 'media-cache');
  app.use('/media-cache', localOnly, express.static(MEDIA_CACHE));
  const MEDIA_CACHE_MAX_AGE = 24 * 3600 * 1000; // 1 dia
  async function cleanMediaCache() {
    try {
      const entradas = await fs.readdir(MEDIA_CACHE);
      const agora = Date.now();
      for (const nome of entradas) {
        const p = path.join(MEDIA_CACHE, nome);
        try {
          const st = await fs.stat(p);
          if (agora - st.mtimeMs > MEDIA_CACHE_MAX_AGE) await fs.unlink(p);
        } catch { }
      }
    } catch { }
  }
  setTimeout(cleanMediaCache, 20000).unref?.();

  app.post('/api/media/convert', localOnly, apiOriginGuard, apiWriteLimit, async (req, res) => {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const src = path.join(MEDIA_CACHE, `${id}.src`);
    const out = path.join(MEDIA_CACHE, `${id}.mp4`);
    const modo = String(req.query.mode || 'audio').toLowerCase() === 'media' ? 'media' : 'audio';
    let activeProc = null;
    let clientClosed = false;
    const onReqClose = () => {
      if (!res.writableEnded) {
        clientClosed = true;
        try { activeProc?.kill('SIGKILL'); } catch { }
      }
    };
    req.on('close', onReqClose);
    try {
      await fs.mkdir(MEDIA_CACHE, { recursive: true });
      if (typeof fs.statfs === 'function') {
        try {
          const st = await fs.statfs(MEDIA_CACHE);
          const free = Number(st.bavail || st.bfree || 0) * Number(st.bsize || 4096);
          if (free > 0 && free < 250 * 1024 * 1024) {
            return res.status(507).json({ error: 'Espaço insuficiente em disco para converter mídia (mínimo 250 MB livres).' });
          }
        } catch { }
      }
      const ff = ffmpegInfo.path || 'ffmpeg';
      const { createWriteStream } = await import('node:fs');
      const { pipeline } = await import('node:stream/promises');
      let recebido = 0;
      const limite = 6 * 1024 * 1024 * 1024; // 6 GB
      const contador = new (await import('node:stream')).Transform({
        transform(chunk, _enc, cb) {
          recebido += chunk.length;
          if (recebido > limite) return cb(new Error('Arquivo maior que 6 GB — converta fora do CastDeck ou use um clipe menor.'));
          cb(null, chunk);
        },
      });
      await pipeline(req, contador, createWriteStream(src));
      const runFf = (args) =>
        new Promise((resolve) => {
          const p = trackChild(spawn(ff, args, { windowsHide: true }));
          activeProc = p;
          let err = '';
          p.stderr.on('data', (d) => { if (err.length < 128 * 1024) err += d; });
          const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch { } }, 15 * 60 * 1000);
          timer.unref?.();
          p.on('error', (e) => { clearTimeout(timer); activeProc = null; resolve({ code: -1, err: e.message }); });
          p.on('close', (code) => { clearTimeout(timer); activeProc = null; resolve({ code, err }); });
        });
      const probe = (await runFf(['-hide_banner', '-i', src])).err;
      const hasAudio = /Stream #\d+:\d+.*: Audio:/.test(probe);
      const hasVideo = /Stream #\d+:\d+.*: Video:/.test(probe);
      const vcodec = (probe.match(/: Video: (\w+)/) || [])[1] || '';
      const acodec = (probe.match(/: Audio: (\w+)/) || [])[1] || '';
      if (!hasAudio && !hasVideo) {
        await fs.unlink(src).catch(() => { });
        return res.status(415).json({ error: 'O arquivo não tem vídeo nem áudio que o CastDeck consiga ler.' });
      }
      if (!hasAudio && modo === 'audio') {
        await fs.unlink(src).catch(() => { });
        return res.json({ silent: true });
      }
      const args = ['-hide_banner', '-v', 'error', '-y', '-i', src, '-map', '0:v:0?', '-map', '0:a:0?'];
      if (hasVideo) {
        // H.264 em MP4 já está bom; qualquer outro contêiner/codec é transcodificado
        if (vcodec === 'h264' && modo === 'audio') args.push('-c:v', 'copy');
        else
          args.push(
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
            // não passa de 1080p (clipe 4K numa máquina fraca não toca); altura par para o H.264
            '-vf', "scale='min(1920,iw)':-2",
          );
      }
      if (hasAudio) args.push('-c:a', 'aac', '-b:a', modo === 'media' ? '160k' : '192k', '-ac', '2');
      args.push('-movflags', '+faststart', out);
      const r = await runFf(args);
      await fs.unlink(src).catch(() => { });
      if (clientClosed) {
        await fs.unlink(out).catch(() => { });
        return;
      }
      if (r.code !== 0) {
        await fs.unlink(out).catch(() => { });
        throw new Error(r.err.trim().split('\n').slice(-2).join(' ') || 'falha no FFmpeg');
      }
      res.json({ url: `/media-cache/${id}.mp4`, vcodec, acodec, mode: modo });
    } catch (e) {
      await fs.unlink(src).catch(() => { });
      await fs.unlink(out).catch(() => { });
      if (!res.headersSent) res.status(500).json({ error: e.message });
    } finally {
      req.off?.('close', onReqClose);
    }
  });

  // ---------- WebSockets ----------
  const wssSignal = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  const wssIngest = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024, perMessageDeflate: false });
  // PNG já é comprimido: deflate só gastaria CPU
  const wssDsk = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  const wssCef = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  const wssSocial = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  // áudio da legenda: PCM 16 kHz mono em blocos pequenos (~100 ms = 3,2 KB); sem deflate
  const wssCaption = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: false });
  const wssIfb = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: false });
  const wssWaCall = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
  // link público da legenda: WebSocket atravessa melhor Cloudflare do que SSE
  const wssCcViewer = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const wssNdi = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024, perMessageDeflate: false });
  const wssCapture = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
  const wssMultiRec = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024, perMessageDeflate: false });
  // ASIO: PCM f32le 48 kHz por WebSocket local, sem compressão (perda de tempo em áudio cru)
  const wssAsio = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024, perMessageDeflate: false });

  function isWsOriginAllowed(req) {
    const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (site === 'cross-site') return false;
    const origin = req.headers.origin;
    if (!origin) return true; // clientes nativos/CLI/OBS sem Origin
    try {
      return new URL(origin).host.toLowerCase() === String(req.headers.host || '').toLowerCase();
    } catch {
      return false;
    }
  }

  function attachUpgrade(server) {
    server.on('upgrade', (req, socket, head) => {
      let u;
      try {
        u = new URL(req.url || '/', 'http://x');
      } catch {
        try { socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); } catch { }
        socket.destroy();
        return;
      }
      const { pathname } = u;
      const local = isLocalReq(req);
      // Bloqueia CSWSH em qualquer endpoint WebSocket local (ou /ccws local).
      if (local && pathname !== '/ws' && pathname !== '/ifb' && !isWsOriginAllowed(req)) {
        try { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); } catch { }
        socket.destroy();
        return;
      }
      if (pathname === '/ws') {
        if (local && !isWsOriginAllowed(req)) {
          try { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); } catch { }
          socket.destroy();
          return;
        }
        const ip = (isLoopback(req.socket.remoteAddress) && req.headers['cf-connecting-ip']) || req.socket.remoteAddress || '';
        wssSignal.handleUpgrade(req, socket, head, (ws) => hub.handle(ws, { isLocal: local, ip: String(ip) }));
      } else if (pathname === '/ingest' && local) {
        wssIngest.handleUpgrade(req, socket, head, (ws) => broadcasts.handleIngest(ws));
      } else if (pathname === '/dsk' && local) {
        wssDsk.handleUpgrade(req, socket, head, (ws) => dsk.handleClient(ws));
      } else if (pathname === '/cef' && local) {
        wssCef.handleUpgrade(req, socket, head, (ws) => cef.attach(ws));
      } else if (pathname === '/capture-ws' && local) {
        wssCapture.handleUpgrade(req, socket, head, (ws) =>
          capture.attach(ws, {
            device: u.searchParams.get('device') || '',
            mode: u.searchParams.get('mode') || 'auto',
            quality: u.searchParams.get('quality') || '1080',
          }),
        );
      } else if (pathname === '/social-stream' && local) {
        wssSocial.handleUpgrade(req, socket, head, (ws) => socialScraper.handleClient(ws));
      } else if (pathname === '/ifb-host' && local) {
        wssIfb.handleUpgrade(req, socket, head, (ws) => ifb.attachHost(ws, u.searchParams.get('studio') || '', u.searchParams.get('cam') || ''));
      } else if (pathname === '/wa-call' && local) {
        wssWaCall.handleUpgrade(req, socket, head, (ws) => waCalls.attach(ws, { role: u.searchParams.get('role') === 'extension' ? 'extension' : 'host' }));
      } else if (pathname === '/ifb') {
        wssIfb.handleUpgrade(req, socket, head, (ws) => ifb.attachDevice(ws, {
          studioId: u.searchParams.get('studio') || '',
          camKey: u.searchParams.get('cam') || '',
          key: u.searchParams.get('k') || '',
        }));
      } else if (pathname === '/ccws') {
        const id = String(u.searchParams.get('studio') || '');
        const s = store.getStudio(id);
        if (!s || (!local && String(u.searchParams.get('k') || '') !== String(store.studioCcKey(id)))) {
          try { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); } catch { }
          socket.destroy();
          return;
        }
        wssCcViewer.handleUpgrade(req, socket, head, (ws) => caption.addViewerSocket(ws, id));
      } else if (pathname === '/caption' && local) {
        wssCaption.handleUpgrade(req, socket, head, (ws) => caption.handleStudio(ws));
      } else if (pathname === '/multirec' && local) {
        wssMultiRec.handleUpgrade(req, socket, head, (ws) =>
          multirec.attach(ws, { session: u.searchParams.get('session'), key: u.searchParams.get('key') }),
        );
      } else if (pathname === '/ndi/output' && local) {
        ndiOutput.ffmpegPath = ffmpegInfo.path || 'ffmpeg';
        if (!ndiEnabled()) {
          socket.destroy();
          return;
        }
        wssNdi.handleUpgrade(req, socket, head, (ws) => ndiOutput.attach(ws));
      } else if ((pathname === '/asio/capture' || pathname === '/asio/playback') && local) {
        wssAsio.handleUpgrade(req, socket, head, (ws) => {
          const query = {
            driver: u.searchParams.get('driver') || '',
            channels: u.searchParams.get('channels') || '',
            label: u.searchParams.get('label') || '',
          };
          if (pathname === '/asio/capture') asio.attachCapture(ws, query);
          else asio.attachPlayback(ws, query);
        });
      } else {
        socket.destroy();
      }
    });
  }

  const canTcpConnect = (host, port, ms = 200) =>
    new Promise((resolve) => {
      const sock = net.createConnection({ host, port });
      let done = false;
      const fin = (ok) => {
        if (done) return;
        done = true;
        sock.destroy();
        resolve(ok);
      };
      sock.setTimeout(ms);
      sock.once('connect', () => fin(true));
      sock.once('timeout', () => fin(false));
      sock.once('error', () => fin(false));
    });

  async function probeHostHealth(host, port) {
    if (!(await canTcpConnect(host, port, 200))) return 'free';
    try {
      const hp = host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;
      const r = await fetch(`http://${hp}/api/health`, { signal: AbortSignal.timeout(450) });
      if (r.ok) {
        const j = await r.json().catch(() => null);
        if (j?.ok === true && j?.app === 'castdeck' && (j?.product === 'castdeck-local' || (typeof j?.live === 'number' && typeof j?.exe === 'string'))) {
          return 'castdeck-local';
        }
      }
    } catch { }
    return 'foreign';
  }

  async function probeCastDeckHealth(port) {
    const states = await Promise.all(['127.0.0.1', '::1'].map((h) => probeHostHealth(h, port)));
    if (states.includes('foreign')) return 'foreign';
    if (states.includes('castdeck-local')) return 'castdeck-local';
    return 'free';
  }

  async function isPortFree(port) {
    if (await canTcpConnect('127.0.0.1', port, 200)) return false;
    if (await canTcpConnect('::1', port, 200)) return false;
    return new Promise((resolve) => {
      const s = net.createServer();
      s.unref();
      s.once('error', () => resolve(false));
      s.listen(port, '0.0.0.0', () => s.close(() => resolve(true)));
    });
  }

  if (!process.env.PORT || process.env.CASTDECK_LAUNCHER === '1') {
    const preferredPort = HTTP_PORT;
    const candidates = [...new Set([preferredPort, 3480, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010])];
    for (const p of candidates) {
      const state = await probeCastDeckHealth(p);
      if (state === 'castdeck-local' && process.env.CASTDECK_LAUNCHER !== '1') {
        HTTP_PORT = p;
        console.log(`\n  🎬 CastDeck Local já está aberto em http://localhost:${HTTP_PORT} — abrindo janela…\n`);
        if ((packaged || process.argv.includes('--open')) && process.env.NO_OPEN !== '1') openApp();
        return;
      }
      if (state === 'free' && (await isPortFree(p))) {
        if (p !== preferredPort) {
          console.log(`\n  ℹ A porta ${preferredPort} está ocupada por outro programa — usando a porta livre ${p} (http://localhost:${p}).`);
        }
        HTTP_PORT = p;
        break;
      }
    }
  }

  if (!process.env.HTTPS_PORT && !(await isPortFree(HTTPS_PORT))) {
    for (const p of [3444, 3445, 3446, 3483, 3484]) {
      if (await isPortFree(p)) {
        HTTPS_PORT = p;
        break;
      }
    }
  }

  const httpServer = http.createServer(app);
  attachUpgrade(httpServer);
  // Importar vídeo do YouTube é uma leitura longa (arquivo grande): não deixa o timeout padrão do Node
  // derrubar a conexão no meio, o que o navegador reportava como "Failed to fetch".
  httpServer.requestTimeout = 0;
  httpServer.headersTimeout = 120000;
  httpServer.keepAliveTimeout = 65000;
  httpServer.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error(`\n  ✖ A porta ${HTTP_PORT} já está em uso. O CastDeck já está aberto?\n`);
    else console.error(e);
    process.exit(1);
  });
  httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`\n  🎬 CastDeck Local v${APP_VERSION} pronto`);
    console.log(`  Estúdio (este PC):   http://localhost:${HTTP_PORT}`);
    if (store.getSettings().autoTunnel) tunnel.start(HTTP_PORT);
    if (ingest.cfg().enabled) ingest.start();
    if ((packaged || process.argv.includes('--open')) && process.env.NO_OPEN !== '1') openApp();
  });

  try {
    const ips = lanIps();
    const tls = await getCertificate(path.join(DATA, 'certs'), ips.map((i) => i.address));
    const httpsServer = https.createServer(tls, app);
    attachUpgrade(httpsServer);
    httpsServer.on('error', () => { });
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      for (const i of ips) console.log(`  Convidados (LAN):    https://${i.address}:${HTTPS_PORT}   (${i.name})`);
      console.log('');
    });
  } catch (e) {
    console.warn('[https] não foi possível iniciar HTTPS para convidados:', e.message);
  }

  function openApp(mode = store.getSettings().openMode || 'app') {
    if (mode === 'none') return;
    const url = `http://localhost:${HTTP_PORT}`;
    if (mode === 'browser') return openBrowser(url);
    // janela sem abas num navegador Chromium (Edge/Chrome/...); cai para o navegador padrão
    openAppWindow(url);
  }

  const shutdown = () => {
    console.log('\n[shutdown] encerrando…');
    broadcasts.stopAll();
    tunnel.stop();
    try { ndiOutput.stopAll(); } catch { }
    try { ndiSource.stopAll(); } catch { }
    try { ndiTest.stop(); } catch { }
    try { omtSource.stopAll(); } catch { }
    try { omtTest.stop(); } catch { }
    try { asio.stopAll().catch(() => { }); } catch { }
    try { airplay.stopAll(); } catch { }
    try { miracast.stop(); } catch { }
    try { capture.stopAll(); } catch { }
    // MediaMTX e conversões rodam como processos filhos: sem isso ficariam órfãos segurando as portas 1935/8890
    try { ingest.stop(); } catch { }
    // o navegador sem janela do DSK também é filho: fecha junto
    try { dsk.stop(); } catch { }
    try { cef.closeAll(); } catch { }
    try { socialScraper.stop(); } catch { }
    try { caption.stop(); } catch { }
    try { whatsapp.disconnect(); } catch { }
    try { for (const rt of plugins.runtimes?.values?.() || []) rt?.parar?.(); } catch { }
    store.flush().finally(() => setTimeout(() => { killAllChildrenSync(); process.exit(0); }, 1500));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  // Windows: fechar a janela do console (SIGHUP) ou Ctrl+Break
  process.on('SIGHUP', shutdown);
  process.on('SIGBREAK', shutdown);
  // última linha de defesa: grava o que estiver pendente e encerra todos os FFmpegs filhos antes de sair
  process.on('exit', () => {
    store.flushSync();
    try { for (const rt of plugins.runtimes?.values?.() || []) rt?.parar?.(); } catch { }
    try { killAllChildrenSync(); } catch { }
    try { dsk.stop(); } catch { }
    try { capture.stopAll(); } catch { }
    try { socialScraper.stop(); } catch { }
    try { caption.kill(true); } catch { }
    try { airplay.stopAll(); } catch { }
    try { miracast.stop(); } catch { }
    try { omtSource.stopAll(); } catch { }
    try { omtTest.stop(); } catch { }
    try { ndiSource.stopAll(); } catch { }
    try { ndiTest.stop(); } catch { }
    try { ingest.stop(); } catch { }
  });
}

// Modo processo-de-plugin: o runtime sobe este mesmo executável com CASTDECK_PLUGIN_HOST apontando para a
// pasta do plugin. Nesse modo o processo vira o host do plugin (sem servidor HTTP, sem portas, sem firewall).
if (process.env.CASTDECK_PLUGIN_HOST) {
  import('./plugin-host.js').catch((e) => {
    console.error('[plugin-host] falhou:', e.message);
    process.exit(1);
  });
} else {
  main().catch((e) => {
    console.error('Falha ao iniciar:', e);
    process.exit(1);
  });
}

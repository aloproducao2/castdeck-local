// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// API pública do CastDeck (v1) para integrações locais e de rede (Stream Deck, Home Assistant, Node-RED,
// scripts e agentes de IA). É uma fachada estável sobre as rotas internas usadas pelo estúdio.
//
// Autenticação: requisições de localhost são aceitas sem chave (o app é local). De outro computador é preciso
// enviar a chave em `Authorization: Bearer <chave>` ou `X-CastDeck-Key`. A chave fica nos ajustes do app
// (settings.apiKey) e pode ser fixada por CASTDECK_API_KEY.
import express from 'express';
import crypto from 'node:crypto';
import { COMANDOS, TIPOS, CATEGORIAS, PLATAFORMA } from './api-commands.js';

export function criarApiV1({ store, hub, plugins, appVersion, dataDir, log = console.log }) {
  const r = express.Router();
  r.use(express.json({ limit: '1mb' }));

  // chave: env > settings > gerada na primeira vez e guardada em memória + data/settings.json
  let chaveCache = '';
  const chave = () => {
    if (process.env.CASTDECK_API_KEY) return process.env.CASTDECK_API_KEY;
    if (chaveCache) return chaveCache;
    const atual = store.getSettings().apiKey;
    if (atual) {
      chaveCache = atual;
      return chaveCache;
    }
    chaveCache = 'cdk_' + crypto.randomBytes(24).toString('base64url');
    store.updateSettings({ apiKey: chaveCache });
    log('[api] chave da API gerada (veja em GET /api/v1 ou no arquivo de ajustes)');
    return chaveCache;
  };

  const ehLocal = (req) => {
    const ip = req.socket.remoteAddress || '';
    const loop = /^(::1|::ffff:127\.|127\.)/.test(ip);
    const h = req.headers;
    const atravessaProxy = !!(h['cf-connecting-ip'] || h['cf-ray'] || h['x-forwarded-for'] || h['x-forwarded-host']);
    return loop && !atravessaProxy;
  };

  // Localhost sem chave só vale para processos locais ou para a própria página do app.
  // Sem isso, qualquer site aberto no navegador poderia fazer POST em localhost e controlar o estúdio.
  const origemSegura = (req) => {
    const origin = req.headers.origin;
    const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (site === 'cross-site') return false;
    if (!origin) return true;
    try {
      return new URL(origin).host.toLowerCase() === String(req.headers.host || '').toLowerCase();
    } catch {
      return false;
    }
  };

  const autenticado = (req) => {
    if (ehLocal(req) && origemSegura(req)) return true;
    const cab = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const alt = String(req.headers['x-castdeck-key'] || '').trim();
    const esperada = chave();
    const igual = (a) => a.length === esperada.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(esperada));
    return (cab && igual(cab)) || (alt && igual(alt));
  };

  // CORS: ferramentas de browser (painéis, PWA local) e CORS liberado apenas com chave
  r.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'content-type, authorization, x-castdeck-key');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.set('Vary', 'Origin');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (!autenticado(req)) {
      return res.status(401).json({ erro: 'chave da API ausente ou inválida', comoUsar: 'Authorization: Bearer <chave> — pegue em GET /api/v1 (no próprio PC)' });
    }
    next();
  });

  const studies = () => (store.listStudios ? store.listStudios() : []);
  const studioOuErro = (req, res) => {
    const id = String(req.params.id || '');
    if (!id || !store.getStudio(id)) {
      res.status(404).json({ erro: 'estúdio não encontrado', id });
      return null;
    }
    return id;
  };

  // envia uma ação para o estúdio aberto (a UI executa; o app é quem manda no palco)
  const mandarAcao = (id, acao) => {
    const sala = hub.rooms.get(id);
    if (!sala?.host) return 0;
    hub.send(sala.host, { type: 'api', acao });
    return 1;
  };

  // Rotas REST de conveniência (Companion/Home Assistant/scripts): todas viram um comando da UI.
  const rotasRest = [
    { metodo: 'GET', rota: '/studios/:id/commands', descricao: 'Catálogo de comandos + atalhos vivos do estúdio' },
    { metodo: 'POST', rota: '/studios/:id/command', descricao: 'Executa um comando { tipo, ...campos }' },
    { metodo: 'POST', rota: '/studios/:id/command/:tipo', descricao: 'Executa um comando pelo tipo; campos no corpo' },
    { metodo: 'GET', rota: '/studios/:id/sources', descricao: 'Fontes e estado de palco/PGM' },
    { metodo: 'POST', rota: '/studios/:id/sources/:fonte/cut', descricao: 'Corta a fonte para o PGM' },
    { metodo: 'POST', rota: '/studios/:id/sources/:fonte/preview', descricao: 'Coloca a fonte na prévia' },
    { metodo: 'POST', rota: '/studios/:id/sources/:fonte/stage', descricao: '{ on: true/false } põe/tira a fonte do palco' },
    { metodo: 'GET', rota: '/studios/:id/audio', descricao: 'Estado do mixer (canais, master, buses)' },
    { metodo: 'POST', rota: '/studios/:id/audio/:canal/volume', descricao: '{ volume: 0..1 }' },
    { metodo: 'POST', rota: '/studios/:id/audio/:canal/mute', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/audio/:canal/program', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/audio/:canal/monitor', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/audio/:canal/solo', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/audio/:canal/cc', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/audio/:canal/ifb', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/audio/master', descricao: '{ volume, mute, dim }' },
    { metodo: 'GET', rota: '/studios/:id/scenes', descricao: 'Cenas rápidas e layout atual' },
    { metodo: 'POST', rota: '/studios/:id/scenes/:n/cut', descricao: 'Corta a cena 1..6 no PGM' },
    { metodo: 'POST', rota: '/studios/:id/scenes/:n/preview', descricao: 'Coloca a cena 1..6 na prévia' },
    { metodo: 'POST', rota: '/studios/:id/layout', descricao: '{ layout }' },
    { metodo: 'GET', rota: '/studios/:id/gc', descricao: 'GCs e GC ativo' },
    { metodo: 'POST', rota: '/studios/:id/gc/:id', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/gc/hide', descricao: 'Esconde o GC ativo' },
    { metodo: 'GET', rota: '/studios/:id/media', descricao: 'Mídias e estado de reprodução' },
    { metodo: 'POST', rota: '/studios/:id/media/:fonte/play', descricao: 'Toca a mídia' },
    { metodo: 'POST', rota: '/studios/:id/media/:fonte/pause', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/media/:fonte/stop', descricao: 'Para a mídia' },
    { metodo: 'POST', rota: '/studios/:id/media/:fonte/seek', descricao: '{ segundos }' },
    { metodo: 'POST', rota: '/studios/:id/media/next', descricao: 'Próximo do playout' },
    { metodo: 'POST', rota: '/studios/:id/media/prev', descricao: 'Anterior do playout' },
    { metodo: 'POST', rota: '/studios/:id/switcher/cut', descricao: 'CORTE na mesa' },
    { metodo: 'POST', rota: '/studios/:id/switcher/auto', descricao: 'AUTO na mesa' },
    { metodo: 'POST', rota: '/studios/:id/switcher/ftb', descricao: '{ on: true/false }' },
    { metodo: 'GET', rota: '/studios/:id/pad', descricao: 'Estado do Pad: samples, tocando, volume, mute, grupos' },
    { metodo: 'POST', rota: '/studios/:id/pad/play', descricao: '{ amostra, offset } toca um sample' },
    { metodo: 'POST', rota: '/studios/:id/pad/stop', descricao: '{ amostra } para um sample; sem amostra para todos' },
    { metodo: 'POST', rota: '/studios/:id/pad/stopAll', descricao: 'Para todos os samples/overlays do Pad' },
    { metodo: 'POST', rota: '/studios/:id/pad/pause', descricao: '{ amostra } pausa/retoma' },
    { metodo: 'POST', rota: '/studios/:id/pad/seek', descricao: '{ amostra, segundos }' },
    { metodo: 'POST', rota: '/studios/:id/pad/volume', descricao: '{ volume: 0..1 }' },
    { metodo: 'POST', rota: '/studios/:id/pad/mute', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/pad/monitor', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/pad/overlap', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/pad/ducking', descricao: '{ on: true/false }' },
    { metodo: 'POST', rota: '/studios/:id/pad/category', descricao: '{ categoria }' },
    { metodo: 'POST', rota: '/studios/:id/pad/search', descricao: '{ termo }' },
    { metodo: 'POST', rota: '/studios/:id/pad/open', descricao: 'Abre o Pad no painel lateral' },
    { metodo: 'POST', rota: '/studios/:id/pad/openWindow', descricao: 'Abre o Pad em janela separada' },
    { metodo: 'POST', rota: '/studios/:id/pad/close', descricao: 'Fecha a janela do Pad' },
    { metodo: 'POST', rota: '/studios/:id/record/start', descricao: 'Inicia gravação local' },
    { metodo: 'POST', rota: '/studios/:id/record/stop', descricao: 'Para gravação local' },
    { metodo: 'POST', rota: '/studios/:id/live/start', descricao: 'Inicia live { destinos, record }' },
    { metodo: 'POST', rota: '/studios/:id/live/stop', descricao: 'Encerra live' },
    { metodo: 'POST', rota: '/studios/:id/captions/engine', descricao: '{ on }' },
    { metodo: 'POST', rota: '/studios/:id/captions/show', descricao: '{ on }' },
    { metodo: 'POST', rota: '/studios/:id/captions/toggle', descricao: 'Alterna legenda na tela' },
    { metodo: 'POST', rota: '/studios/:id/intercom/talk', descricao: '{ participantId, on }' },
    { metodo: 'POST', rota: '/studios/:id/ifb/talk', descricao: '{ camKey, on }' },
    { metodo: 'POST', rota: '/studios/:id/replay/open', descricao: 'Abre o console Replay & VAR' },
    { metodo: 'POST', rota: '/studios/:id/overlay', descricao: '{ titulo, texto, cor, segundos } / hide' },
  ];

  // Executa um comando e responde de forma padronizada (usado por /action, /command e rotas REST).
  const executar = (req, res, id, tipo, dados = {}) => {
    const acao = String(tipo || '');
    if (!TIPOS.has(acao)) {
      return res.status(400).json({ erro: 'comando desconhecido', tipo: acao, acoes: [...TIPOS], comandos: [...TIPOS] });
    }
    if (!hub.rooms.get(id)?.host) {
      return res.status(409).json({ erro: 'o estúdio não está aberto no navegador; comandos de palco exigem a janela do estúdio' });
    }
    if (acao === 'chat.send') {
      const texto = String(dados.texto || '').slice(0, 500);
      if (!texto) return res.status(400).json({ erro: 'texto vazio' });
      const msg = { type: 'chat', id: 'api-' + Date.now(), from: 'api', name: 'API', role: 'host', text: texto, ts: Date.now() };
      for (const sala of hub.rooms.values()) for (const c of sala.clients.values()) hub.send(c, msg);
      if (plugins?.auditar) plugins.auditar({ tipo: 'api', id, acao, por: ehLocal(req) ? 'local' : 'rede' });
      publicar({ tipo: 'chat', origem: 'api', estudo: id, texto, em: new Date().toISOString() });
      return res.json({ ok: true, acao, estudio: id });
    }
    const enviado = mandarAcao(id, { tipo: acao, ...dados });
    if (plugins?.auditar) plugins.auditar({ tipo: 'api', id, acao, por: ehLocal(req) ? 'local' : 'rede' });
    return res.json({ ok: enviado === 1, acao, estudio: id, dados });
  };

  // ---------- plataforma (hardware/serviços do PC do estúdio) ----------
  // Proxy com allowlist: o Companion/automação remoto usa a mesma chave da API v1.
  const escaparRegex = (x) => x.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const casarRota = (padrao, caminho) => {
    const nomes = [];
    const re = new RegExp('^' + escaparRegex(padrao).replace(/:([a-zA-Z0-9_]+)/g, (_, n) => { nomes.push(n); return '([^/]+)'; }) + '$');
    const m = caminho.match(re);
    if (!m) return null;
    const out = {};
    nomes.forEach((n, i) => { out[n] = decodeURIComponent(m[i + 1]); });
    return out;
  };
  r.use('/platform', async (req, res) => {
    const entrada = PLATAFORMA.find((x) => x.metodo === req.method && casarRota(x.alvo, req.path));
    if (!entrada) return res.status(404).json({ erro: 'rota de plataforma não permitida', metodo: req.method, caminho: '/platform' + req.path, rotas: PLATAFORMA });
    const params = casarRota(entrada.alvo, req.path) || {};
    const alvo = entrada.alvo.replace(/:([a-zA-Z0-9_]+)/g, (_, n) => encodeURIComponent(params[n] || ''));
    const baseLocal = 'http://127.0.0.1:' + (req.socket.localPort || process.env.PORT || 3000);
    try {
      const r = await fetch(baseLocal + '/api' + alvo, {
        method: req.method,
        headers: req.method === 'GET' || req.method === 'DELETE' ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
        body: req.method === 'GET' || req.method === 'DELETE' ? undefined : JSON.stringify(req.body || {}),
        signal: AbortSignal.timeout(20000),
      });
      const txt = await r.text();
      let dados = txt;
      try { dados = JSON.parse(txt); } catch {}
      return res.status(r.status).json(dados);
    } catch (e) {
      return res.status(502).json({ erro: 'falha ao chamar a rota interna da plataforma', detalhe: String(e.message || e).slice(0, 200) });
    }
  });

  r.get('/actions', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      api: 1,
      acoes: [...TIPOS],
      comandos: COMANDOS,
      categorias: CATEGORIAS,
      rotas: rotasRest,
      plataforma: PLATAFORMA,
      comandoGenerico: {
        tipo: 'shortcut.run',
        descricao: 'Executa qualquer botão do Painel de Atalhos do estúdio pelo id.',
        exemplos: ['layout.grid', 'scene.1', 'scene.cut.1', 'source.pgm.cam1', 'source.cut', 'mode.set', 'gc.meu-gc', 'playout.next', 'panel.media'],
        lista: 'Abra o Painel de Atalhos no estúdio e use “Lista Companion”.',
      },
    });
  });

  // Snapshot do estado atual do estúdio (palco, mesa, fontes, cenas, gravação/live).
  r.get('/studios/:id/state', (req, res) => {
    const id = studioOuErro(req, res);
    if (!id) return;
    const room = hub.rooms.get(id);
    const snap = room?.apiState;
    res.set('Cache-Control', 'no-store').json({
      api: 1,
      estudio: id,
      aberto: !!room?.host,
      atualizadoEm: snap?.atualizadoEm || null,
      estado: snap?.estado || null,
      aviso: snap ? null : 'Abra o estúdio no CastDeck e aguarde alguns segundos para o estado ser publicado.',
    });
  });

  // ---------- info + descoberta ----------
  r.get('/', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      nome: 'CastDeck Local API',
      api: 1,
      versao: appVersion,
      docs: '/api/v1/openapi.json',
      guia: 'https://cast.flue.live/api.html',
      autenticacao: ehLocal(req) ? 'sem chave (localhost)' : 'Authorization: Bearer <chave>',
      chave: ehLocal(req) ? chave() : '(somente local)',
      endpoints: [
        'GET /api/v1/status',
        'GET /api/v1/studios',
        'GET /api/v1/studios/:id',
        'POST /api/v1/studios/:id/action',
        'POST /api/v1/studios/:id/command',
        'GET /api/v1/studios/:id/commands',
        'GET /api/v1/studios/:id/actions',
        'GET /api/v1/studios/:id/state',
        'GET /api/v1/studios/:id/sources',
        'GET /api/v1/studios/:id/audio',
        'GET /api/v1/studios/:id/scenes',
        'GET /api/v1/studios/:id/media',
        'GET /api/v1/studios/:id/gc',
        'POST /api/v1/studios/:id/command/:tipo',
        'GET/POST/DELETE /api/v1/platform/* (NDI/AirPlay/Miracast/OMT/DSK/ingest)',
        'GET /api/v1/events (SSE)',
        'GET /api/v1/openapi.json',
        'GET /api/plugins (plugins instalados)',
        'POST /api/plugins/:id/test',
      ],
    });
  });

  r.get('/openapi.json', (req, res) => {
    res.set('Cache-Control', 'no-store').json(openapi(appVersion));
  });

  // ---------- estado ----------
  r.get('/status', (req, res) => {
    const lista = studies();
    const ativos = [];
    for (const [id, sala] of hub.rooms.entries()) if (sala.host) ativos.push(id);
    res.set('Cache-Control', 'no-store').json({
      nome: 'CastDeck Local',
      versao: appVersion,
      api: 1,
      hora: new Date().toISOString(),
      estudios: lista.length,
      estudiosAbertos: ativos,
      plugins: plugins ? { instalados: Object.keys(plugins.state.plugins).length, ativos: plugins.listar().filter((p) => p.ativo).length } : null,
      sistema: { plataforma: process.platform, arquitetura: process.arch, memoriaMB: Math.round(process.memoryUsage().rss / 1048576) },
    });
  });

  r.get('/studios', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      estudios: studies().map((s) => ({ id: s.id, nome: s.name || '', criadoEm: s.createdAt || null, aberto: !!hub.rooms.get(s.id)?.host })),
    });
  });

  r.get('/studios/:id', (req, res) => {
    const id = studioOuErro(req, res);
    if (!id) return;
    const s = store.getStudio(id);
    res.set('Cache-Control', 'no-store').json({
      id,
      nome: s.name || '',
      aberto: !!hub.rooms.get(id)?.host,
      fontes: (s.brand?.sources || []).length,
      banners: (s.banners || []).length,
      layout: s.brand?.layout || null,
    });
  });

  r.get('/studios/:id/actions', (req, res) => {
    const id = studioOuErro(req, res);
    if (!id) return;
    const room = hub.rooms.get(id);
    const snapshot = room?.apiActions;
    res.set('Cache-Control', 'no-store').json({
      api: 1,
      estudio: id,
      aberto: !!room?.host,
      atualizadoEm: snapshot?.atualizadoEm || null,
      acoes: snapshot?.itens || [],
      comoExecutar: { tipo: 'shortcut.run', metodo: 'POST', endpoint: `/api/v1/studios/${id}/action` },
      aviso: snapshot ? null : 'Abra o estúdio no CastDeck e aguarde alguns segundos para a lista de atalhos ser publicada.',
    });
  });

  const estadoDe = (id) => hub.rooms.get(id)?.apiState?.estado || null;

  r.get('/commands', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ api: 1, categorias: CATEGORIAS, comandos: COMANDOS, rotas: rotasRest, plataforma: PLATAFORMA });
  });

  r.get('/studios/:id/commands', (req, res) => {
    const id = studioOuErro(req, res);
    if (!id) return;
    const room = hub.rooms.get(id);
    res.set('Cache-Control', 'no-store').json({
      api: 1,
      estudio: id,
      aberto: !!room?.host,
      categorias: CATEGORIAS,
      comandos: COMANDOS,
      rotas: rotasRest,
      plataforma: PLATAFORMA,
      acoes: room?.apiActions?.itens || [],
      comoExecutar: { metodo: 'POST', endpoint: `/api/v1/studios/${id}/command`, body: '{ tipo, ...campos }' },
    });
  });

  r.post('/studios/:id/command', (req, res) => {
    const id = studioOuErro(req, res);
    if (!id) return;
    const { tipo, ...dados } = req.body || {};
    return executar(req, res, id, tipo, dados);
  });

  r.post('/studios/:id/command/:tipo', (req, res) => {
    const id = studioOuErro(req, res);
    if (!id) return;
    return executar(req, res, id, req.params.tipo, req.body || {});
  });

  r.get('/studios/:id/sources', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const e = estadoDe(id);
    res.set('Cache-Control', 'no-store').json({ api: 1, estudio: id, aberto: !!hub.rooms.get(id)?.host, fontes: e?.fontes || [], palco: e?.palco || [] });
  });
  r.post('/studios/:id/sources/:fonte/cut', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'source.cut', { fonte: req.params.fonte }); });
  r.post('/studios/:id/sources/:fonte/preview', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'source.preview', { fonte: req.params.fonte }); });
  r.post('/studios/:id/sources/:fonte/stage', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, req.body?.on === false ? 'stage.remove' : 'stage.add', { fonte: req.params.fonte }); });

  r.get('/studios/:id/audio', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const e = estadoDe(id);
    res.set('Cache-Control', 'no-store').json({ api: 1, estudio: id, aberto: !!hub.rooms.get(id)?.host, audio: e?.audio || null });
  });
  const audioCanal = (tipo, campo) => (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const dados = { fonte: req.params.canal };
    if (campo === 'volume') dados.volume = req.body?.volume;
    else dados.on = req.body?.on !== false;
    return executar(req, res, id, tipo, dados);
  };
  r.post('/studios/:id/audio/:canal/volume', audioCanal('mixer.setVolume', 'volume'));
  r.post('/studios/:id/audio/:canal/mute', audioCanal('mixer.mute', 'on'));
  r.post('/studios/:id/audio/:canal/program', audioCanal('mixer.setProgram', 'on'));
  r.post('/studios/:id/audio/:canal/monitor', audioCanal('mixer.setMonitor', 'on'));
  r.post('/studios/:id/audio/:canal/solo', audioCanal('mixer.setSolo', 'on'));
  r.post('/studios/:id/audio/:canal/cc', audioCanal('mixer.setCc', 'on'));
  r.post('/studios/:id/audio/:canal/ifb', audioCanal('mixer.setIfbSend', 'on'));
  r.post('/studios/:id/audio/master', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    if (!hub.rooms.get(id)?.host) return res.status(409).json({ erro: 'o estúdio não está aberto no navegador' });
    const b = req.body || {};
    if ('volume' in b) mandarAcao(id, { tipo: 'mixer.setMaster', volume: b.volume });
    if ('mute' in b) mandarAcao(id, { tipo: 'mixer.setMasterMuted', on: !!b.mute });
    if ('dim' in b) mandarAcao(id, { tipo: 'mixer.setDim', on: !!b.dim });
    res.json({ ok: true, estudio: id });
  });

  r.get('/studios/:id/scenes', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const e = estadoDe(id);
    res.set('Cache-Control', 'no-store').json({ api: 1, estudio: id, cenas: e?.cenas || [], layout: e?.layout || null, layouts: e?.layouts || [] });
  });
  r.post('/studios/:id/scenes/:n/cut', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'scene.cut', { numero: Number(req.params.n) }); });
  r.post('/studios/:id/scenes/:n/preview', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'scene.preview', { numero: Number(req.params.n) }); });
  r.post('/studios/:id/layout', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'layout.set', { layout: req.body?.layout }); });

  r.get('/studios/:id/gc', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const e = estadoDe(id);
    res.set('Cache-Control', 'no-store').json({ api: 1, estudio: id, gcAtivo: e?.gc || null, gcs: e?.gcs || [] });
  });
  r.post('/studios/:id/gc/hide', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'gc.hide', {}); });
  r.post('/studios/:id/gc/:id', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'gc.toggle', { id: req.params.id, on: req.body?.on !== false }); });

  r.get('/studios/:id/media', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const e = estadoDe(id);
    res.set('Cache-Control', 'no-store').json({ api: 1, estudio: id, midia: e?.midia || [], tocando: e?.tocando || null });
  });
  r.post('/studios/:id/media/next', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'media.next', {}); });
  r.post('/studios/:id/media/prev', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'media.prev', {}); });
  r.post('/studios/:id/media/:fonte/play', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'media.play', { fonte: req.params.fonte }); });
  r.post('/studios/:id/media/:fonte/pause', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'media.pause', { fonte: req.params.fonte, on: req.body?.on !== false }); });
  r.post('/studios/:id/media/:fonte/stop', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'media.stop', { fonte: req.params.fonte }); });
  r.post('/studios/:id/media/:fonte/seek', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'media.seek', { fonte: req.params.fonte, segundos: Number(req.body?.segundos || 0) }); });

  r.post('/studios/:id/switcher/cut', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'switcher.cut', {}); });
  r.post('/studios/:id/switcher/auto', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'switcher.auto', {}); });
  r.post('/studios/:id/switcher/ftb', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'switcher.ftb', { on: req.body?.on !== false }); });

  r.get('/studios/:id/pad', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const e = estadoDe(id);
    res.set('Cache-Control', 'no-store').json({ api: 1, estudio: id, aberto: !!hub.rooms.get(id)?.host, pad: e?.pad || null });
  });
  const padSample = (req) => req.body?.amostra || req.body?.sampleId || req.body?.id || '';
  r.post('/studios/:id/pad/play', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.play', { amostra: padSample(req), offset: Number(req.body?.offset || 0) }); });
  r.post('/studios/:id/pad/stop', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const amostra = padSample(req);
    return executar(req, res, id, amostra ? 'pad.stop' : 'pad.stopAll', amostra ? { amostra } : {});
  });
  r.post('/studios/:id/pad/stopAll', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.stopAll', {}); });
  r.post('/studios/:id/pad/pause', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.pause', { amostra: padSample(req) }); });
  r.post('/studios/:id/pad/seek', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.seek', { amostra: padSample(req), segundos: Number(req.body?.segundos || 0) }); });
  r.post('/studios/:id/pad/volume', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.volume', { volume: req.body?.volume }); });
  r.post('/studios/:id/pad/mute', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.mute', { on: req.body?.on !== false }); });
  r.post('/studios/:id/pad/monitor', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.monitor', { on: req.body?.on !== false }); });
  r.post('/studios/:id/pad/overlap', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.overlap', { on: req.body?.on !== false }); });
  r.post('/studios/:id/pad/ducking', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.ducking', { on: req.body?.on !== false }); });
  r.post('/studios/:id/pad/category', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.category', { categoria: req.body?.categoria || req.body?.category || '' }); });
  r.post('/studios/:id/pad/search', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.search', { termo: req.body?.termo || req.body?.q || '' }); });
  r.post('/studios/:id/pad/open', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.open', {}); });
  r.post('/studios/:id/pad/openWindow', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.openWindow', {}); });
  r.post('/studios/:id/pad/close', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'pad.close', {}); });

  r.post('/studios/:id/record/start', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'record.start', { vertical: !!req.body?.vertical }); });
  r.post('/studios/:id/record/stop', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'record.stop', {}); });
  r.post('/studios/:id/live/start', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'live.start', { destinos: req.body?.destinos || req.body?.destinationIds || [], record: !!req.body?.record, vertical: !!req.body?.vertical }); });
  r.post('/studios/:id/live/stop', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'live.stop', {}); });

  r.post('/studios/:id/captions/engine', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'captions.engine', { on: req.body?.on !== false }); });
  r.post('/studios/:id/captions/show', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'captions.show', { on: req.body?.on !== false }); });
  r.post('/studios/:id/captions/toggle', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'captions.toggle', {}); });
  r.post('/studios/:id/intercom/talk', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'intercom.talk', { participantId: req.body?.participantId, on: req.body?.on !== false }); });
  r.post('/studios/:id/ifb/talk', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'ifb.talk', { camKey: req.body?.camKey, on: req.body?.on !== false }); });
  r.post('/studios/:id/replay/open', (req, res) => { const id = studioOuErro(req, res); if (id) executar(req, res, id, 'replay.open', {}); });
  r.post('/studios/:id/overlay', (req, res) => {
    const id = studioOuErro(req, res); if (!id) return;
    const b = req.body || {};
    if (b.hide === true || b.acao === 'hide') return executar(req, res, id, 'overlay.hide', {});
    return executar(req, res, id, 'overlay.show', { titulo: b.titulo || '', texto: b.texto || '', cor: b.cor || '', segundos: b.segundos });
  });

  r.post('/studios/:id/action', (req, res) => {
    const id = studioOuErro(req, res);
    if (!id) return;
    const { tipo, ...dados } = req.body || {};
    return executar(req, res, id, tipo, dados);
  });

  // ---------- eventos ao vivo (SSE) ----------
  const assinantes = new Set();
  const publicar = (evento) => {
    for (const s of assinantes) {
      try {
        s.res.write(`event: ${evento.tipo || 'mensagem'}\ndata: ${JSON.stringify(evento)}\n\n`);
      } catch {}
    }
  };
  r.get('/events', (req, res) => {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'access-control-allow-origin': '*',
    });
    res.write(`event: pronto\ndata: ${JSON.stringify({ versao: appVersion, api: 1 })}\n\n`);
    const assinante = { res };
    assinantes.add(assinante);
    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {}
    }, 15000);
    req.on('close', () => {
      clearInterval(ping);
      assinantes.delete(assinante);
    });
  });

  return {
    router: r,
    publicar,
    chave,
    get assinantes() {
      return assinantes.size;
    },
  };
}

export function openapi(appVersion) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'CastDeck Local API',
      version: '1.0.0',
      description:
        'API local do CastDeck para integrar o estúdio com Stream Deck, Home Assistant, Node-RED, scripts e agentes de IA. Requisições de localhost não precisam de chave; de outro computador use Authorization: Bearer <chave> (veja em GET /api/v1). Ações de palco exigem o estúdio aberto no navegador.',
      license: { name: 'AGPL-3.0-or-later', url: 'https://www.gnu.org/licenses/agpl-3.0.txt' },
    },
    servers: [{ url: 'http://localhost:3000/api/v1', description: 'app local (a porta pode variar)' }],
    components: {
      securitySchemes: { chave: { type: 'http', scheme: 'bearer' } },
      schemas: {
        Acao: {
          type: 'object',
          required: ['tipo'],
          properties: {
            tipo: {
              type: 'string',
              enum: [...TIPOS],
            },
            titulo: { type: 'string', description: 'overlay.show' },
            texto: { type: 'string', description: 'overlay.show / chat.send' },
            cor: { type: 'string', description: 'overlay.show (#hex)' },
            segundos: { type: 'number', description: 'overlay.show (1..60)' },
            layout: { type: 'string', description: 'scene.set/layout.set (grid, solo, leader, sidebar, pip, split ou layout personalizado c-...)' },
            id: { type: 'string', description: 'shortcut.run / gc.toggle — id do atalho ou GC' },
            index: { type: 'integer', description: 'scene.apply/scene.cut/scene.preview — índice 0..5 da cena' },
            numero: { type: 'integer', description: 'scene.apply/scene.cut/scene.preview — cena 1..6 (alternativa ao index)' },
            mode: { type: 'string', enum: ['pgm', 'studio', 'mesa'], description: 'mode.set' },
            fonte: { type: 'string', description: 'mixer.* / media.* / stage.* (id da fonte)' },
            volume: { type: 'number', description: 'mixer.setVolume (0..1)' },
            on: { type: 'boolean', description: 'mute / stage / cc / ifb / show / toggle' },
            participantId: { type: 'string', description: 'intercom.talk' },
            camKey: { type: 'string', description: 'ifb.talk' },
            bus: { type: 'string', description: 'mixer.setSend (A..G)' },
            level: { type: 'number', description: 'ifb/intercom level (0..1)' },
            segundos: { type: 'number', description: 'media.seek / overlay.show' },
            destinos: { type: 'array', items: { type: 'string' }, description: 'live.start' },
            vertical: { type: 'boolean', description: 'record.start / live.start' },
          },
        },
      },
    },
    security: [{ chave: [] }],
    paths: {
      '/': { get: { summary: 'Informações e descoberta', security: [], responses: { 200: { description: 'Info', content: { 'application/json': { schema: { type: 'object' } } } } } } },
      '/openapi.json': { get: { summary: 'Este documento', security: [], responses: { 200: { description: 'OpenAPI' } } } },
      '/status': {
        get: {
          summary: 'Versão, estúdios abertos, plugins e sistema',
          responses: { 200: { description: 'Estado', content: { 'application/json': { schema: { type: 'object' } } } } },
        },
      },
      '/studios': { get: { summary: 'Lista de estúdios', responses: { 200: { description: 'Estúdios' } } } },
      '/studios/{id}': {
        get: {
          summary: 'Detalhe do estúdio',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Estúdio' }, 404: { description: 'Não encontrado' } },
        },
      },
      '/studios/{id}/action': {
        post: {
          summary: 'Executa uma ação no estúdio aberto',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Acao' } } } },
          responses: { 200: { description: 'Ação enviada' }, 400: { description: 'Ação inválida' }, 409: { description: 'Estúdio fechado' } },
        },
      },
      '/studios/{id}/state': {
        get: {
          summary: 'Snapshot do palco/mesa/fontes/cenas publicado pelo host',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Estado atual (pode estar vazio até o estúdio publicar)' }, 404: { description: 'Não encontrado' } },
        },
      },
      '/commands': { get: { summary: 'Catálogo completo de comandos e rotas', responses: { 200: { description: 'Comandos' } } } },
      '/studios/{id}/commands': { get: { summary: 'Comandos + atalhos vivos do estúdio', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Catálogo' }, 404: { description: 'Não encontrado' } } } },
      '/studios/{id}/command': { post: { summary: 'Executa um comando { tipo, ...campos }', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Acao' } } } }, responses: { 200: { description: 'Enviado' }, 400: { description: 'Comando inválido' }, 409: { description: 'Estúdio fechado' } } } },
      '/studios/{id}/command/{tipo}': { post: { summary: 'Executa um comando pelo tipo', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'tipo', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Enviado' }, 400: { description: 'Comando inválido' }, 409: { description: 'Estúdio fechado' } } } },
      '/studios/{id}/actions': {
        get: {
          summary: 'Lista viva de atalhos/ações publicada pelo estúdio aberto',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Lista de ações (pode estar vazia até o estúdio publicar)' }, 404: { description: 'Não encontrado' } },
        },
      },
      '/platform/{rota}': { get: { summary: 'Plataforma: NDI/AirPlay/Miracast/OMT/DSK/ingest (allowlist)', parameters: [{ name: 'rota', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Resposta da plataforma' }, 404: { description: 'Rota não permitida' } } }, post: { summary: 'Comando de plataforma', parameters: [{ name: 'rota', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Resposta da plataforma' } } }, delete: { summary: 'Remove fonte/entrada de plataforma', parameters: [{ name: 'rota', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Resposta da plataforma' } } } },
      '/studios/{id}/sources': { get: { summary: 'Fontes, palco e PGM', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Fontes' } } } },
      '/studios/{id}/audio': { get: { summary: 'Mixer: canais, master, buses, IFB', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Áudio' } } } },
      '/studios/{id}/media': { get: { summary: 'Mídias e reprodução', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Mídia' } } } },
      '/events': { get: { summary: 'Fluxo de eventos (SSE)', security: [], responses: { 200: { description: 'text/event-stream' } } } },
    },
  };
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Libras Automática: tradutor PT-BR -> Glosa apoiado no dicionário oficial do VLibras (22.498 sinais),
// proxy/cache local para o player 3D Unity WebGL (sem CORS e com alpha/preserveDrawingBuffer) e suporte
// opcional a token comercial HandTalk fornecido pelo operador.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const VLIBRAS_APP_BASE = 'https://vlibras.gov.br/app/';
const VLIBRAS_DIC_BASES = [
  'https://dicionario2.vlibras.gov.br/2018.3.1/WEBGL/',
  'https://dicionario2-dth.vlibras.gov.br/2018.3.1/WEBGL/',
];
const VLIBRAS_TREE_URL = 'https://dicionario2.vlibras.gov.br/static/TREES/2018.3.1.json';
const VLIBRAS_TRANSLATE_URL = 'https://traducao2.vlibras.gov.br/translate';

// Artigos e conectivos omitidos na gramática espacial da Libras (quando não fazem parte de expressão composta)
const DROP_WORDS = new Set([
  'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas',
  'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
  'ao', 'aos', 'à', 'às', 'pra', 'pro', 'para', 'pelo', 'pela', 'pelos', 'pelas',
  'num', 'numa', 'nuns', 'numas', 'dum', 'duma', 'deste', 'desta', 'desse', 'dessa', 'nesse', 'nessa',
  'que', 'é', 'era', 'foi', 'são', 'foram', 'será', 'seja', 'sejam', 'se',
]);

// Mapa direto de contrações, formas flexionadas e expressões comuns de transmissão ao vivo
const CORE_GLOSS_MAP = {
  'oi': 'OI', 'olá': 'OLÁ', 'ola': 'OLÁ',
  'bom dia': 'BOM_DIA', 'boa tarde': 'BOA_TARDE', 'boa noite': 'BOA_NOITE',
  'bem vindo': 'BEM_VINDO', 'bem vinda': 'BEM_VINDO', 'bem vindos': 'BEM_VINDO', 'bem vindas': 'BEM_VINDO', 'bem-vindo': 'BEM_VINDO', 'bem-vindos': 'BEM_VINDO',
  'ao vivo': 'AO_VIVO', 'por favor': 'POR_FAVOR', 'tudo bem': 'TUDO BEM',
  'obrigado': 'OBRIGADO', 'obrigada': 'OBRIGADO', 'valeu': 'OBRIGADO',
  'desculpa': 'DESCULPAR', 'desculpe': 'DESCULPAR', 'com licença': 'LICENÇA',
  'eu': 'EU', 'meu': 'MEU', 'minha': 'MEU', 'meus': 'MEU', 'minhas': 'MEU',
  'você': 'VOCÊ', 'voce': 'VOCÊ', 'vocês': 'VOCÊ', 'voces': 'VOCÊ', 'tu': 'VOCÊ', 'seu': 'SEU', 'sua': 'SEU',
  'ele': 'ELE', 'ela': 'ELA', 'eles': 'ELE', 'elas': 'ELA',
  'nós': 'NÓS', 'nos': 'NÓS', 'a gente': 'NÓS', 'nosso': 'NOSSO', 'nossa': 'NOSSO',
  'não': 'NÃO', 'nao': 'NÃO', 'sim': 'SIM', 'agora': 'AGORA', 'hoje': 'HOJE',
  'ontem': 'ONTEM', 'amanhã': 'AMANHÃ', 'amanha': 'AMANHÃ', 'sempre': 'SEMPRE', 'nunca': 'NUNCA',
  'aqui': 'AQUI', 'ali': 'ALI', 'lá': 'LÁ', 'la': 'LÁ', 'onde': 'ONDE', 'quando': 'QUANDO',
  'como': 'COMO', 'quem': 'QUEM', 'porque': 'PORQUE', 'por que': 'PORQUE', 'qual': 'QUAL',
  'muito': 'MUITO', 'muita': 'MUITO', 'muitos': 'MUITO', 'muitas': 'MUITO', 'pouco': 'POUCO',
  'grande': 'GRANDE', 'pequeno': 'PEQUENO', 'pequena': 'PEQUENO', 'novo': 'NOVO', 'nova': 'NOVO',
  'bom': 'BOM', 'boa': 'BOM', 'ótimo': 'ÓTIMO', 'otimo': 'ÓTIMO', 'melhor': 'MELHOR',
  'fui': 'IR', 'vai': 'IR', 'vão': 'IR', 'vamos': 'IR', 'vou': 'IR', 'indo': 'IR',
  'veio': 'VIR', 'vem': 'VIR', 'venho': 'VIR', 'vindo': 'VIR',
  'tenho': 'TER', 'tem': 'TER', 'têm': 'TER', 'tinha': 'TER', 'teve': 'TER', 'tendo': 'TER',
  'estou': 'ESTAR', 'está': 'ESTAR', 'esta': 'ESTAR', 'estão': 'ESTAR', 'estava': 'ESTAR',
  'faço': 'FAZER', 'faco': 'FAZER', 'faz': 'FAZER', 'fez': 'FAZER', 'fazendo': 'FAZER',
  'falo': 'FALAR', 'fala': 'FALAR', 'falou': 'FALAR', 'falando': 'FALAR',
  'ouço': 'OUVIR', 'ouve': 'OUVIR', 'ouviu': 'OUVIR', 'ouvindo': 'OUVIR',
  'vejo': 'VER', 'vê': 'VER', 'viu': 'VER', 'vendo': 'VER', 'olhar': 'OLHAR', 'olha': 'OLHAR',
  'quero': 'QUERER', 'quer': 'QUERER', 'quis': 'QUERER', 'querendo': 'QUERER',
  'posso': 'PODER', 'pode': 'PODER', 'podem': 'PODER', 'pude': 'PODER',
  'sei': 'SABER', 'sabe': 'SABER', 'sabia': 'SABER', 'gosto': 'GOSTAR', 'gosta': 'GOSTAR', 'gostou': 'GOSTAR',
  'preciso': 'PRECISAR', 'precisa': 'PRECISAR', 'precisamos': 'PRECISAR',
  'ajudo': 'AJUDAR', 'ajuda': 'AJUDAR', 'ajudou': 'AJUDAR',
  'começo': 'COMEÇAR', 'comeca': 'COMEÇAR', 'começa': 'COMEÇAR', 'começou': 'COMEÇAR', 'começar': 'COMEÇAR',
  'termino': 'TERMINAR', 'termina': 'TERMINAR', 'terminou': 'TERMINAR',
  'transmissão': 'TRANSMITIR', 'transmissao': 'TRANSMITIR', 'transmitir': 'TRANSMITIR', 'transmitindo': 'TRANSMITIR',
  'vídeo': 'VÍDEO', 'video': 'VÍDEO', 'vídeos': 'VÍDEO', 'áudio': 'ÁUDIO', 'audio': 'ÁUDIO',
  'câmera': 'CÂMERA', 'camera': 'CÂMERA', 'programa': 'PROGRAMA', 'notícia': 'NOTÍCIA', 'noticia': 'NOTÍCIA', 'notícias': 'NOTÍCIA',
  'esporte': 'ESPORTE', 'esportes': 'ESPORTE', 'jogo': 'JOGAR', 'jogar': 'JOGAR', 'futebol': 'FUTEBOL',
  'brasil': 'BRASIL', 'pessoal': 'PESSOAL', 'gente': 'PESSOAL', 'todos': 'TODOS', 'todas': 'TODOS', 'tudo': 'TUDO',
  'libras': 'LIBRAS', 'castdeck': 'CASTDECK', 'casa': 'CASA', 'trabalho': 'TRABALHAR', 'família': 'FAMÍLIA', 'familia': 'FAMÍLIA',
  'amigo': 'AMIGO', 'amiga': 'AMIGO', 'amigos': 'AMIGO', 'pessoa': 'PESSOA', 'pessoas': 'PESSOA',
  'dia': 'DIA', 'noite': 'NOITE', 'tarde': 'TARDE', 'manhã': 'MANHÃ', 'manha': 'MANHÃ',
  'ano': 'ANO', 'anos': 'ANO', 'hora': 'HORA', 'horas': 'HORA', 'minuto': 'MINUTO', 'minutos': 'MINUTO',
  'tempo': 'TEMPO', 'mundo': 'MUNDO', 'vida': 'VIDA', 'amor': 'AMOR', 'deus': 'DEUS', 'vitória': 'VITÓRIA', 'vitoria': 'VITÓRIA',
};

const CORE_SIGNS_FALLBACK = new Set([
  ...Object.values(CORE_GLOSS_MAP).flatMap((v) => v.split(/\s+/)),
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  ...'0123456789'.split(''),
]);

const stripAccents = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
};

function mimeFor(relPath) {
  const clean = String(relPath || '').split('?')[0].toLowerCase();
  const ext = path.extname(clean);
  if (clean.endsWith('.wasm.code.unityweb')) return 'application/octet-stream';
  if (clean.endsWith('.wasm.framework.unityweb')) return 'application/javascript; charset=utf-8';
  return MIME[ext] || 'application/octet-stream';
}

export class LibrasService {
  constructor({ dataDir }) {
    this.cacheDir = path.join(dataDir, 'libras-cache');
    this.treeFile = path.join(this.cacheDir, 'signs-2018.3.1.json');
    this.signs = new Set(CORE_SIGNS_FALLBACK);
    this.foldedIndex = new Map(); // SEM_ACENTO -> SIGN_EXATO na árvore
    this.dictReady = false;
    this.dictLoading = null;
    this.trCache = new Map(); // LRU simples (máx 500 frases)
    this.apiBlockedUntil = 0; // circuit-breaker quando servidor gov estiver 500/offline
    this.lastTranslateSource = 'local';
    this._indexSet(CORE_SIGNS_FALLBACK);
    this._loadDiskDictSync();
  }

  _indexSet(set) {
    for (const s of set) {
      const k = stripAccents(s).toUpperCase();
      if (!this.foldedIndex.has(k)) this.foldedIndex.set(k, s);
    }
  }

  _loadDiskDictSync() {
    try {
      if (!fs.existsSync(this.treeFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.treeFile, 'utf8'));
      const list = Array.isArray(raw) ? raw : [];
      if (list.length > 1000) {
        for (const s of list) this.signs.add(s);
        this._indexSet(this.signs);
        this.dictReady = true;
      }
    } catch {}
  }

  async warmDict() {
    if (this.dictReady) return { dictReady: true, signCount: this.signs.size };
    if (this.dictLoading) return this.dictLoading;
    this.dictLoading = (async () => {
      try {
        await fsp.mkdir(this.cacheDir, { recursive: true });
        const r = await fetch(VLIBRAS_TREE_URL, { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const trie = await r.json();
        const words = [];
        const stack = [[trie.root || trie, '']];
        while (stack.length) {
          const [node, prefix] = stack.pop();
          if (!node) continue;
          if (node.end && prefix) words.push(prefix);
          if (node.children) {
            for (const [ch, child] of Object.entries(node.children)) stack.push([child, prefix + ch]);
          }
        }
        if (words.length > 1000) {
          for (const w of words) this.signs.add(w);
          this._indexSet(this.signs);
          this.dictReady = true;
          await fsp.writeFile(this.treeFile, JSON.stringify(words));
        }
      } catch (e) {
        // Fallback silencioso: continua usando CORE_SIGNS_FALLBACK sem interromper o operador
        console.warn('[libras] falha ao aquecer dicionário:', e?.message || e);
      } finally {
        this.dictLoading = null;
      }
      return { dictReady: this.dictReady, signCount: this.signs.size };
    })();
    return this.dictLoading;
  }

  _lookupSign(rawCandidate) {
    if (!rawCandidate) return '';
    const up = String(rawCandidate).toUpperCase().replace(/\s+/g, '_');
    if (this.signs.has(up)) return up;
    const folded = stripAccents(up);
    if (this.foldedIndex.has(folded)) return this.foldedIndex.get(folded);
    return '';
  }

  _lemmatizeLookup(word) {
    const clean = String(word || '').toLowerCase().trim();
    if (!clean) return '';
    if (CORE_GLOSS_MAP[clean]) {
      const mapped = CORE_GLOSS_MAP[clean];
      if (!mapped.includes(' ')) {
        return this._lookupSign(mapped) || mapped;
      }
      return mapped;
    }

    const candidates = [clean];
    // Plurais comuns PT-BR
    if (clean.endsWith('ões')) candidates.push(clean.slice(0, -3) + 'ão');
    if (clean.endsWith('ães')) candidates.push(clean.slice(0, -3) + 'ão');
    if (clean.endsWith('ais') && clean.length > 4) candidates.push(clean.slice(0, -2) + 'l');
    if (clean.endsWith('eis') && clean.length > 4) candidates.push(clean.slice(0, -2) + 'l');
    if (clean.endsWith('is') && clean.length > 3) candidates.push(clean.slice(0, -1) + 'l');
    if (clean.endsWith('es') && clean.length > 4) candidates.push(clean.slice(0, -2));
    if (clean.endsWith('s') && clean.length > 2) candidates.push(clean.slice(0, -1));
    // Feminino -> masculino
    if (clean.endsWith('a') && clean.length > 3) candidates.push(clean.slice(0, -1) + 'o');
    if (clean.endsWith('eira')) candidates.push(clean.slice(0, -4) + 'eiro');
    if (clean.endsWith('osa')) candidates.push(clean.slice(0, -3) + 'oso');
    // Infinitivos e flexões verbais comuns
    for (const [suf, rep] of [
      ['ando', 'ar'], ['endo', 'er'], ['indo', 'ir'],
      ['ado', 'ar'], ['ada', 'ar'], ['ido', 'ir'], ['ida', 'ir'],
      ['aram', 'ar'], ['eram', 'er'], ['iram', 'ir'],
      ['ava', 'ar'], ['avam', 'ar'],
      ['amos', 'ar'], ['emos', 'er'], ['imos', 'ir'],
      ['ou', 'ar'], ['eu', 'er'], ['iu', 'ir'],
    ]) {
      if (clean.endsWith(suf) && clean.length > suf.length + 1) {
        candidates.push(clean.slice(0, -suf.length) + rep);
      }
    }
    if (clean.length > 3 && /[eo]$/i.test(clean)) {
      const stem = clean.slice(0, -1);
      candidates.push(stem + 'ar', stem + 'er', stem + 'ir');
    }

    for (const c of candidates) {
      const hit = this._lookupSign(c);
      if (hit) return hit;
    }
    return '';
  }

  // Converte português para Glosa (ex.: "Bom dia a todos" -> "BOM_DIA TODOS")
  ptToGloss(text) {
    const raw = String(text || '').trim();
    if (!raw) return { gloss: '', tokens: [] };

    // Remove prefixo de falante caso exista ("Host: Olá" -> mantém falante se curto? Aqui limpamos pontuação)
    const normalized = raw
      .replace(/[“”"'()\[\]{}!?.,;:\-—–|/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized) return { gloss: '', tokens: [] };

    const words = normalized.split(' ').filter(Boolean);
    const tokens = [];
    let i = 0;

    while (i < words.length) {
      const w0 = words[i].toLowerCase();
      const w1 = i + 1 < words.length ? words[i + 1].toLowerCase() : '';
      const w2 = i + 2 < words.length ? words[i + 2].toLowerCase() : '';

      // 1) Expressões compostas de 3 palavras
      if (w2) {
        const g3Map = CORE_GLOSS_MAP[`${w0} ${w1} ${w2}`];
        const g3Sign = g3Map || this._lookupSign(`${w0}_${w1}_${w2}`) || this._lookupSign(`${w0}&${w1}&${w2}`);
        if (g3Sign) {
          tokens.push(...g3Sign.split(/\s+/));
          i += 3;
          continue;
        }
      }

      // 2) Expressões compostas de 2 palavras (BOM_DIA, AO_VIVO, BEM_VINDO...)
      if (w1) {
        const g2Map = CORE_GLOSS_MAP[`${w0} ${w1}`];
        const g2Sign = g2Map || this._lookupSign(`${w0}_${w1}`) || this._lookupSign(`${w0}&${w1}`);
        if (g2Sign) {
          tokens.push(...g2Sign.split(/\s+/));
          i += 2;
          continue;
        }
      }

      // 3) Números diretos (quebrados dígito a dígito se >1 dígito e não houver sinal inteiro)
      if (/^\d+$/.test(w0)) {
        const whole = this._lookupSign(w0);
        if (whole) tokens.push(whole);
        else {
          for (const ch of w0) tokens.push(ch);
        }
        i += 1;
        continue;
      }

      // 4) Artigos e conectivos suprimidos em Libras
      if (DROP_WORDS.has(w0)) {
        i += 1;
        continue;
      }

      // 5) Busca lexical / lematizada no dicionário oficial de 22.498 sinais
      const lemma = this._lemmatizeLookup(w0);
      if (lemma) {
        tokens.push(...lemma.split(/\s+/));
        i += 1;
        continue;
      }

      // 6) Datilologia (soletração letra a letra) para nomes próprios / siglas / marcas desconhecidas
      const letters = stripAccents(w0).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (letters.length === 1) {
        tokens.push(letters);
      } else if (letters.length > 1 && letters.length <= 40) {
        for (const ch of letters) tokens.push(ch);
      }
      i += 1;
    }

    // Evita repetição imediata idêntica consecutiva (ex: fala gaguejada)
    const compact = [];
    for (const tok of tokens) {
      if (!tok) continue;
      if (compact.length && compact[compact.length - 1] === tok && tok.length > 1) continue;
      compact.push(tok);
    }

    return { gloss: compact.join(' '), tokens: compact };
  }

  async translate(text, { mode = 'auto' } = {}) {
    const clean = String(text || '').trim();
    if (!clean) return { gloss: '', source: 'empty', tokens: [] };

    const cacheKey = `${mode}:${clean.toLowerCase()}`;
    if (this.trCache.has(cacheKey)) {
      return this.trCache.get(cacheKey);
    }

    // Aquece o dicionário oficial em segundo plano na primeira tradução
    if (!this.dictReady && !this.dictLoading) {
      this.warmDict().catch(() => {});
    }

    let result = null;
    if (mode !== 'local' && Date.now() >= this.apiBlockedUntil) {
      try {
        const r = await fetch(VLIBRAS_TRANSLATE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean }),
          signal: AbortSignal.timeout(550),
        });
        if (r.ok) {
          const bodyTxt = await r.text();
          let gloss = bodyTxt.trim();
          try {
            const parsed = JSON.parse(bodyTxt);
            if (typeof parsed?.traducao === 'string') gloss = parsed.traducao.trim();
          } catch {}
          if (gloss && !/^{"error"/.test(gloss)) {
            result = { gloss, source: 'vlibras-api', tokens: gloss.split(/\s+/).filter(Boolean) };
            this.lastTranslateSource = 'vlibras-api';
          }
        } else if (r.status >= 500) {
          this.apiBlockedUntil = Date.now() + 90_000;
        }
      } catch {
        this.apiBlockedUntil = Date.now() + 45_000;
      }
    }

    if (!result) {
      const local = this.ptToGloss(clean);
      result = { gloss: local.gloss, source: this.dictReady ? 'local-vlibras-dict' : 'local-core', tokens: local.tokens };
      this.lastTranslateSource = result.source;
    }

    if (this.trCache.size >= 500) {
      const firstKey = this.trCache.keys().next().value;
      if (firstKey !== undefined) this.trCache.delete(firstKey);
    }
    this.trCache.set(cacheKey, result);
    return result;
  }

  // Proxy com cache em disco para servir Unity WebGL e dicionário 3D na mesma origem (127.0.0.1)
  async serveCachedAsset(kind, rawSubpath, reqUrlQuery, res) {
    const cleanRel = String(rawSubpath || '').replace(/^\/+/, '').replace(/\\/g, '/');
    if (!cleanRel || cleanRel.includes('..') || cleanRel.startsWith('/')) {
      return res.status(400).send('Invalid path');
    }

    const subDir = kind === 'dic' ? 'dic' : 'app';
    const localFile = path.join(this.cacheDir, subDir, ...cleanRel.split('/'));
    const cacheRoot = path.resolve(this.cacheDir, subDir);
    if (!path.resolve(localFile).startsWith(cacheRoot)) {
      return res.status(403).send('Forbidden');
    }

    const isPlayerJson = kind === 'app' && cleanRel === 'unity/playerweb.json';

    const sendBuf = (buf) => {
      let out = buf;
      if (isPlayerJson) {
        try {
          const j = JSON.parse(buf.toString('utf8'));
          j.webglContextAttributes = { ...(j.webglContextAttributes || {}), preserveDrawingBuffer: true, alpha: true };
          j.backgroundColor = 'transparent';
          j.splashScreenStyle = 'Dark';
          out = Buffer.from(JSON.stringify(j));
        } catch {}
      }
      res.set('Content-Type', mimeFor(cleanRel));
      res.set('Cache-Control', isPlayerJson ? 'no-cache' : 'public, max-age=86400');
      res.send(out);
    };

    try {
      const disk = await fsp.readFile(localFile);
      return sendBuf(disk);
    } catch {}

    const qs = reqUrlQuery ? `?${reqUrlQuery}` : '';
    const urls = kind === 'dic'
      ? VLIBRAS_DIC_BASES.map((b) => b + encodeURI(cleanRel).replace(/%2F/g, '/') + qs)
      : [VLIBRAS_APP_BASE + encodeURI(cleanRel).replace(/%2F/g, '/') + qs];

    for (const remote of urls) {
      try {
        const r = await fetch(remote, { signal: AbortSignal.timeout(25_000) });
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        await fsp.mkdir(path.dirname(localFile), { recursive: true });
        const tmp = `${localFile}.${process.pid}.${Date.now()}.tmp`;
        await fsp.writeFile(tmp, buf);
        await fsp.rename(tmp, localFile);
        return sendBuf(buf);
      } catch {}
    }
    return res.status(404).send('Asset not found');
  }

  status() {
    const unityDataCached = fs.existsSync(path.join(this.cacheDir, 'app', 'unity', 'playerweb.data.unityweb'));
    return {
      dictReady: this.dictReady,
      signCount: this.signs.size,
      unityCached: unityDataCached,
      apiCircuitOpen: Date.now() < this.apiBlockedUntil,
      lastTranslateSource: this.lastTranslateSource,
    };
  }
}

export function registerLibrasRoutes({ app, api, localOnly, libras, publicDir }) {
  app.get('/libras/player', localOnly, (_req, res) => res.sendFile(path.join(publicDir, 'libras-player.html')));
  app.get('/libras/handtalk', localOnly, (_req, res) => res.sendFile(path.join(publicDir, 'libras-handtalk.html')));

  app.use('/libras/app', localOnly, (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
    const q = req.url.includes('?') ? req.url.split('?')[1] : '';
    libras.serveCachedAsset('app', req.path, q, res).catch(() => !res.headersSent && res.status(502).end());
  });
  app.use('/libras/dic', localOnly, (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
    const q = req.url.includes('?') ? req.url.split('?')[1] : '';
    libras.serveCachedAsset('dic', req.path, q, res).catch(() => !res.headersSent && res.status(502).end());
  });

  api.get('/libras/status', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ ok: true, ...libras.status() });
  });

  api.post('/libras/dict/warm', async (_req, res) => {
    const info = await libras.warmDict();
    res.json({ ok: true, ...info });
  });

  api.post('/libras/translate', async (req, res) => {
    const text = String(req.body?.text || '').slice(0, 600);
    const mode = String(req.body?.mode || 'auto');
    if (!text.trim()) return res.json({ ok: true, gloss: '', tokens: [], source: 'empty', ...libras.status() });
    const out = await libras.translate(text, { mode });
    res.json({ ok: true, ...out, dictReady: libras.dictReady, signCount: libras.signs.size });
  });
}

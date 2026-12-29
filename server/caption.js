// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Legenda ao vivo: gerencia o worker Rust (castdeck-caption, embutido no executável como o FFmpeg),
// baixa o modelo do Whisper na primeira vez, recebe o áudio do estúdio (PCM 16 kHz mono) e distribui
// o texto para o estúdio (desenha no PGM) e para o link público /cc/<estúdio> (página só com a legenda).
//
// O worker roda em processo separado e com prioridade baixa: se travar, só a legenda cai (é reiniciado)
// e, quando a CPU aperta, o encoder e o WebRTC têm preferência.
import { spawn } from 'node:child_process';
import { trackChild } from './child-procs.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import WebSocket from 'ws';
import { franc } from 'franc';
import { renameRetry } from './binaries.js';

// Modelos GGUF do whisper.cpp (Hugging Face, licença MIT). Tamanhos aproximados.
// Medido (Windows, CPU de 6 núcleos, frase de ~8 s com ruído): small q8_0 ~0,9 s por frase; com busca em feixe ~1,6 s;
// base ~0,35 s. Só a família "small" teve precisão boa em português no uso real; o "básico" fica para PC fraco.
// O large-v3-turbo acertou tudo mas levou ~9 s por frase de 8 s na CPU (atrasa a live): fica para quando houver
// aceleração por GPU no worker. O q8_0 saiu mais rápido que o q5_1 nesta CPU (menos trabalho para desempacotar).
//   beam: busca em feixe nas frases finais · ctxMin: janela mínima do codificador · partials: parciais ao falar
const NEMO_MODEL_URL = 'https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b/resolve/main/nemotron-3.5-asr-streaming-0.6b.q8_0.gguf';
export const CAPTION_MODELS = {
  equilibrado: { file: 'ggml-small-q8_0.bin', mb: 252, label: 'Equilibrado (leve/rápido)', beam: 1, ctxMin: 512, partials: true },
  preciso: { file: 'ggml-medium-q8_0.bin', mb: 1420, label: 'Preciso (modelo médio, mais lento)', beam: 5, ctxMin: 1024, partials: true },
  leve: { file: 'ggml-base-q5_1.bin', mb: 57, label: 'Básico (PC fraco, menos preciso)', beam: 1, ctxMin: 512, partials: true },
  parakeet: { file: 'parakeet-ptbr', mb: 890, label: 'Parakeet pt-BR (alta precisão)', beam: 1, ctxMin: 512, partials: true },
  nemotron: { file: 'nemotron-3.5-q8_0.gguf', mb: 708, label: 'Nemotron 3.5 ASR (NVIDIA · CPU)', beam: 1, ctxMin: 512, partials: true, engine: 'nemo', url: NEMO_MODEL_URL, sha256: '3fc991d3badad7277c11030a7519832cddaf2057aafed6d4b25147e953a070b1' },
};
// configurações antigas salvas no estúdio
const MODEL_ALIAS = { qualidade: 'preciso', maximo: 'preciso' };
const MODEL_URL = (file) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${file}`;
// NeMo-Speech.cpp (Apache-2.0): runtime oficial da NVIDIA para o Nemotron 3.5 ASR.
// O runtime (CPU, ~8,7 MB) e o GGUF (~708 MB) são baixados sob demanda, como o Whisper.
const NEMO_RUNTIME = {
  version: '0.3.0',
  url: 'https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.3.0/nemo-speech-0.3.0-windows-x86_64-cpu.zip',
  sha256: '4ed9740e361e4653f56c3dce7d1e81883a1c8b831c1bd7d01567fff1130b5b05',
};
const HISTORY = 60; // linhas finais guardadas para quem abre o link atrasado
const MAX_VIEWERS = 300;
// franc devolve ISO 639-3; normalizamos para o código de idioma usado na legenda/link.
const FRANC_TO_LANG = {
  por: 'pt', glg: 'pt', eng: 'en', spa: 'es', fra: 'fr', deu: 'de', ita: 'it', nld: 'nl',
  tur: 'tr', rus: 'ru', ara: 'ar', hin: 'hi', jpn: 'ja', kor: 'ko', vie: 'vi', ukr: 'uk',
  pol: 'pl', swe: 'sv', ces: 'cs', nob: 'nb', dan: 'da', bul: 'bg', fin: 'fi', hrv: 'hr',
  slk: 'sk', zho: 'zh', hun: 'hu', ron: 'ro', est: 'et', ell: 'el', lit: 'lt', lav: 'lv',
  mlt: 'mt', slv: 'sl', heb: 'he', tha: 'th', ind: 'id',
};
const TARGET_RE = /^(auto|[a-z]{2,3}(?:-[A-Za-z]{2,4})?)$/;
const normalizeTarget = (v) => {
  const s = String(v || '').trim();
  return TARGET_RE.test(s) ? s : '';
};

// Dicionário embutido: vai como initial_prompt do Whisper para acertar grafia de termos comuns de live
// (nomes, marcas, clubes, tech). Quanto mais curto e relevante, melhor o efeito; o operador ainda adiciona
// as "Palavras do programa" no painel, que são anexadas.
const DICTIONARIES = {
  // sem frases de chamada ("inscreva-se", "obrigado por assistir"): o Whisper as repetia em música/ruído.
  pt: 'CastDeck YouTube Instagram TikTok Twitch Facebook WhatsApp Flamengo Corinthians Palmeiras São Paulo Vasco Grêmio Internacional Cruzeiro Atlético Mineiro Botafogo Fluminense Santos Bahia Fortaleza Ceará brasileirão campeonato gol pênalti impedimento VAR replay',
  en: 'CastDeck YouTube Instagram TikTok Twitch Facebook WhatsApp replay goal penalty offside VAR highlight',
  es: 'CastDeck YouTube Instagram TikTok Twitch Facebook WhatsApp gol penalti fuera de juego VAR repetición',
};

export class CaptionService {
  constructor({ deps, dataDir }) {
    this.deps = deps;
    this.dir = path.join(dataDir, 'models');
    this.proc = null;
    this.gen = 0; // geração do worker; eventos de worker antigo são ignorados
    this.nemo = null;
    this.nemoText = '';
    this.cfg = null; // { studioId, model, lang, mode, prompt }
    this.wanted = false; // o estúdio pediu a legenda ligada (reinicia sozinho se o worker cair)
    this.state = { status: 'off', error: null, download: null, ready: false };
    this.history = []; // { id, text, lang, t }
    this.partial = null;
    this.lastFinalText = ''; // para remover palavras repetidas entre segmentos consecutivos
    this.detectedLangs = new Set(); // idiomas detectados no modo automático (link/legenda)
    this.translatedLangs = new Set(); // destinos efetivamente traduzidos
    this.lastLang = ''; // continuidade para frases curtas ambíguas (PT/ES)
    this.trCache = new Map(); // traduções curtas já feitas
    this.trQueue = Promise.resolve(); // mantém a ordem das traduções (não perde/embaralha frases)
    this.partialTr = { text: '', shownText: '', timer: null, seq: 0, busy: false };
    this.lastFinalAt = 0;
    this.speaker = null; // { id, name, at } — dica de quem fala, enviada pelo estúdio (opcional)
    this.studios = new Set(); // WebSockets dos estúdios (recebem o texto)
    this.viewers = new Set(); // SSE do link público: { res, studioId, lang }
    this.restarts = 0;
    this.dl = null;
    this.buf = '';
    this.stats = { bytesIn: 0, lastMs: 0 };
  }

  available() {
    return this.deps.hasBundled('castdeck-caption') || this.deps.exists('castdeck-caption');
  }

  modelPath(id) {
    const m = Object.hasOwn(CAPTION_MODELS, id) ? CAPTION_MODELS[id] : CAPTION_MODELS.nemotron;
    return path.join(this.dir, m.file);
  }

  hasModel(id) {
    try {
      return fs.statSync(this.modelPath(id)).size > 1e6;
    } catch {
      return false;
    }
  }

  parakeetDir() {
    return path.join(this.dir, 'parakeet-ptbr');
  }

  // ---------- gerenciamento de modelos (liberar espaço) ----------
  modelDiskSize(id) {
    const dirSize = (p) => {
      let total = 0;
      try {
        for (const e of fs.readdirSync(p, { withFileTypes: true })) {
          const q = path.join(p, e.name);
          total += e.isDirectory() ? dirSize(q) : fs.statSync(q).size;
        }
      } catch {}
      return total;
    };
    if (id === 'parakeet') return dirSize(this.parakeetDir());
    try {
      return fs.statSync(this.modelPath(id)).size;
    } catch {
      return 0;
    }
  }

  modelsInfo() {
    return Object.entries(CAPTION_MODELS).map(([id, m]) => ({
      id,
      label: m.label,
      expectedMb: m.mb,
      size: this.modelDiskSize(id),
      ready: id === 'parakeet' ? this.hasParakeetModel() : this.hasModel(id),
    }));
  }

  deleteModel(id) {
    if (!Object.hasOwn(CAPTION_MODELS, id)) throw new Error('Modelo desconhecido');
    if (this.wanted && this.cfg?.model === id) throw new Error('Desligue a legenda antes de apagar este modelo.');
    const target = id === 'parakeet' ? this.parakeetDir() : this.modelPath(id);
    const base = path.resolve(this.dir);
    if (!path.resolve(target).startsWith(base + path.sep)) throw new Error('Caminho inválido');
    fs.rmSync(target, { recursive: true, force: true });
    this.push({ type: 'status', ...this.info() });
    return this.modelsInfo();
  }

  hasParakeetModel() {
    try {
      return fs.statSync(path.join(this.parakeetDir(), 'encoder-model.int8.onnx')).size > 1e6;
    } catch {
      return false;
    }
  }

  info(studioId = null) {
    const models = Object.fromEntries(Object.entries(CAPTION_MODELS).map(([id, m]) => [id, { ...m, ready: id === 'parakeet' ? this.hasParakeetModel() : this.hasModel(id) }]));
    return {
      available: this.available(),
      ...this.state,
      cfg: this.cfg,
      models,
      viewers: [...this.viewers].filter((v) => !studioId || v.studioId === studioId).length,
      history: studioId && this.cfg?.studioId === studioId ? this.history.slice(-8) : [],
      lastMs: this.stats.lastMs,
    };
  }

  // ---------- modelo ----------
  async downloadModel(id) {
    if (!CAPTION_MODELS[id]) throw new Error('Modelo desconhecido');
    if (this.hasModel(id)) return this.modelPath(id);
    // dois níveis podem usar o mesmo arquivo (equilibrado/preciso): o download é por arquivo
    if (this.dl?.file === CAPTION_MODELS[id].file) return this.dl.promise;
    if (this.dl) throw new Error('Já existe um download de modelo em andamento');
    const dest = this.modelPath(id);
    const meta = CAPTION_MODELS[id];
    const st = (this.state.download = { id, progress: 0, error: null });
    const promise = (async () => {
      await fsp.mkdir(this.dir, { recursive: true });
      const tmp = dest + '.part';
      try {
        const res = await fetch(meta.url || MODEL_URL(meta.file), { redirect: 'follow' });
        if (!res.ok || !res.body) throw new Error(`download falhou (${res.status})`);
        const total = Number(res.headers.get('content-length')) || meta.mb * 1048576;
        let got = 0;
        const src = Readable.fromWeb(res.body);
        src.on('data', (c) => {
          got += c.length;
          st.progress = Math.min(99, Math.round((got / total) * 100));
        });
        await pipeline(src, fs.createWriteStream(tmp));
        if (meta.sha256) {
          const hash = crypto.createHash('sha256');
          await pipeline(fs.createReadStream(tmp), hash);
          if (hash.digest('hex').toLowerCase() !== meta.sha256.toLowerCase()) throw new Error('checksum do modelo não confere');
        }
        await renameRetry(tmp, dest);
        st.progress = 100;
        this.state.download = null;
        this.push({ type: 'status', ...this.info() });
        return dest;
      } catch (e) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        st.error = e.message;
        throw e;
      } finally {
        this.dl = null;
      }
    })();
    this.dl = { id, file: CAPTION_MODELS[id].file, promise };
    promise.catch(() => {});
    return promise;
  }

  // Runtime oficial NeMo-Speech.cpp (Windows x64 CPU) para o Nemotron.
  // Baixado sob demanda para não engordar o instalador; fica em data/bin/nemo.
  nemoRuntimeDir() {
    return path.join(this.deps.binDir, 'nemo');
  }

  nemoExe() {
    return path.join(this.nemoRuntimeDir(), 'nemo-speech.exe');
  }

  async downloadToFile(url, dest, onProgress) {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`download falhou (${res.status})`);
    const total = Number(res.headers.get('content-length')) || 0;
    let got = 0;
    const src = Readable.fromWeb(res.body);
    src.on('data', (c) => {
      got += c.length;
      if (total) onProgress?.(Math.min(99, Math.round((got / total) * 100)));
    });
    await pipeline(src, fs.createWriteStream(dest));
  }

  async ensureNemoRuntime() {
    if (fs.existsSync(this.nemoExe())) return this.nemoExe();
    if (this.nemoRuntimeP) return this.nemoRuntimeP;
    const st = (this.state.download = { id: 'nemo-runtime', progress: 0, error: null });
    this.push({ type: 'status', ...this.info() });
    this.nemoRuntimeP = (async () => {
      const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'castdeck-nemo-'));
      const zip = path.join(tmp, 'nemo.zip');
      try {
        await this.downloadToFile(NEMO_RUNTIME.url, zip, (p) => (st.progress = p));
        const hash = crypto.createHash('sha256');
        await pipeline(fs.createReadStream(zip), hash);
        if (hash.digest('hex').toLowerCase() !== NEMO_RUNTIME.sha256) throw new Error('checksum do runtime NeMo não confere');
        const x = path.join(tmp, 'x');
        await fsp.mkdir(x, { recursive: true });
        await new Promise((resolve, reject) => {
          const p = spawn('tar', ['-xf', zip, '-C', x], { windowsHide: true, stdio: 'ignore' });
          p.on('error', reject);
          p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`tar saiu com ${code}`))));
        });
        const findExe = async (dir) => {
          for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) {
              const r = await findExe(p);
              if (r) return r;
            } else if (e.name.toLowerCase() === 'nemo-speech.exe') return p;
          }
          return null;
        };
        const exe = await findExe(x);
        if (!exe) throw new Error('nemo-speech.exe não encontrado no pacote');
        const bin = path.dirname(exe);
        await fsp.mkdir(this.nemoRuntimeDir(), { recursive: true });
        await fsp.cp(bin, this.nemoRuntimeDir(), { recursive: true, force: true });
        st.progress = 100;
        this.state.download = null;
        this.push({ type: 'status', ...this.info() });
        return this.nemoExe();
      } catch (e) {
        st.error = e.message;
        throw e;
      } finally {
        await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
        this.nemoRuntimeP = null;
      }
    })();
    return this.nemoRuntimeP;
  }

  // Porta local livre para o servidor NeMo (ele não aceita --port 0).
  freePort() {
    return new Promise((resolve, reject) => {
      const s = net.createServer();
      s.unref();
      s.on('error', reject);
      s.listen(0, '127.0.0.1', () => {
        const port = s.address().port;
        s.close(() => resolve(port));
      });
    });
  }


  async downloadParakeetModel() {
    if (this.hasParakeetModel()) return this.parakeetDir();
    const dest = this.parakeetDir();
    const base = 'https://huggingface.co/calneymgp/parakeet-tdt-0.6b-v3-ptBR-TAGARELA-onnx-int8/resolve/main';
    const files = ['config.json', 'decoder_joint-model.int8.onnx', 'encoder-model.int8.onnx', 'nemo128.onnx', 'vocab.txt'];
    const st = (this.state.download = { id: 'parakeet', progress: 0, error: null });
    try {
      await fsp.mkdir(dest, { recursive: true });
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const res = await fetch(`${base}/${f}`, { redirect: 'follow' });
        if (!res.ok || !res.body) throw new Error(`download ${f} falhou (${res.status})`);
        const tmp = path.join(dest, f + '.part');
        await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
        await renameRetry(tmp, path.join(dest, f));
        st.progress = Math.round(((i + 1) / files.length) * 100);
      }
      this.state.download = null;
      this.push({ type: 'status', ...this.info() });
      return dest;
    } catch (e) {
      st.error = e.message;
      throw e;
    } finally {
      this.state.download = null;
    }
  }

  // ---------- worker ----------
  async start(cfg) {
    const next = {
      studioId: String(cfg.studioId || ''),
      model: CAPTION_MODELS[MODEL_ALIAS[cfg.model] || cfg.model] ? MODEL_ALIAS[cfg.model] || cfg.model : 'nemotron',
      lang: /^(auto|[a-z]{2}(?:-[A-Za-z]{2,4})?)$/.test(cfg.lang || '') ? cfg.lang : 'auto',
      mode: ['orig', 'en', 'both'].includes(cfg.mode) ? cfg.mode : 'orig',
      target: normalizeTarget(cfg.target),
      prompt: '',
    };
    if (next.target && next.mode === 'orig') next.mode = 'both';
    if (!next.target && next.mode !== 'orig') next.mode = 'orig';
    const trDelay = Number(cfg.translationDelay);
    next.translationDelayMs = Math.max(0, Math.min(1500, Number.isFinite(trDelay) ? Math.round(trDelay * 1000) : 80));
    const dict = DICTIONARIES[next.lang === 'auto' ? 'pt' : next.lang] || DICTIONARIES.pt;
    next.prompt = [dict, String(cfg.prompt || '').slice(0, 300)].filter(Boolean).join(' ').trim().slice(0, 420);
    if (!this.available()) throw new Error('A legenda ao vivo ainda não está disponível neste sistema (só Windows x64 nesta versão).');
    const wasWanted = this.wanted;
    this.wanted = true;
    // Se a legenda tinha sido desligada, um processo antigo pode estar em fase de
    // encerramento. Nesse caso NÃO reaproveita: mata e sobe de novo, senão o
    // reconhecedor volta a "ligado" mas fica sem worker (bug do liga/desliga).
    const same = wasWanted && this.proc && this.cfg && JSON.stringify(this.cfg) === JSON.stringify(next);
    if (same) return this.info(next.studioId);
    const prev = this.cfg;
    if (!prev || prev.studioId !== next.studioId || prev.model !== next.model || prev.lang !== next.lang || prev.mode !== next.mode || prev.target !== next.target) {
      this.history = [];
      this.partial = null;
      this.lastFinalText = '';
      this.detectedLangs.clear();
      this.translatedLangs.clear();
      this.trCache.clear();
      this.trQueue = Promise.resolve();
      this.cancelPartialTranslation();
      this.lastFinalAt = 0;
      this.push({ type: 'clear' });
    }
    this.cfg = next;
    this.speaker = null;
    this.nemoText = '';
    this.kill(true);
    if (next.model !== 'parakeet' && !this.hasModel(next.model)) {
      this.state.status = 'downloading';
      this.push({ type: 'status', ...this.info() });
      try {
        await this.downloadModel(next.model);
      } catch (e) {
        this.state.status = 'error';
        this.state.error = 'Não foi possível baixar o modelo: ' + e.message;
        this.push({ type: 'status', ...this.info() });
        throw new Error(this.state.error);
      }
      if (!this.wanted || this.cfg !== next) return this.info(next.studioId);
    }
    if (next.model === 'parakeet' && !this.hasParakeetModel()) {
      this.state.status = 'downloading';
      this.push({ type: 'status', ...this.info() });
      try {
        await this.downloadParakeetModel();
      } catch (e) {
        this.state.status = 'error';
        this.state.error = 'Não foi possível baixar o modelo Parakeet: ' + e.message;
        this.push({ type: 'status', ...this.info() });
        throw new Error(this.state.error);
      }
      if (!this.wanted || this.cfg !== next) return this.info(next.studioId);
    }
    await this.spawnWorker();
    return this.info(next.studioId);
  }

  // ---------- idioma e tradução ----------
  detectLang(text) {
    try {
      const clean = String(text || '').replace(/\s+/g, ' ').trim();
      if (!clean) return '';
      const lower = clean.toLowerCase();
      // Marcas fortes: português usa ã/õ/ç/ê/ô/â; espanhol usa ñ/¿/¡.
      if (/[ãõçêôâà]/i.test(clean)) return 'pt';
      if (/[ñ¿¡]/i.test(clean)) return 'es';
      const pt = ['não', 'uma', 'com', 'para', 'você', 'são', 'também', 'mais', 'isso', 'aqui', 'ao', 'da', 'do', 'das', 'dos', 'na', 'no', 'é', 'está', 'estão', 'muito', 'obrigado', 'olá', 'legenda', 'teste', 'funcionando'];
      const es = ['el', 'los', 'las', 'una', 'con', 'por', 'que', 'está', 'este', 'esta', 'esto', 'es', 'son', 'más', 'pero', 'cuando', 'dónde', 'quién', 'cómo', 'todo', 'nada', 'sí', 'gracias', 'hola', 'muy', 'buen', 'días', 'noche', 'entonces'];
      const words = lower.replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
      const ptHits = words.filter((w) => pt.includes(w)).length;
      const esHits = words.filter((w) => es.includes(w)).length;
      if (ptHits > esHits) return 'pt';
      if (esHits > ptHits) return 'es';
      const code = franc(clean.slice(0, 500), { minLength: 8 });
      const mapped = FRANC_TO_LANG[code] || (code && code !== 'und' ? code.slice(0, 2) : '');
      // "está/funcionando/no..." é ambíguo entre PT e ES: mantém o idioma da frase anterior.
      if (mapped === 'es' && this.lastLang === 'pt') return 'pt';
      if (mapped === 'glg') return 'pt';
      return mapped;
    } catch {
      return '';
    }
  }

  targetFor(source) {
    const t = normalizeTarget(this.cfg?.target);
    if (!t) return '';
    if (t !== 'auto') return t;
    // "automático" = o outro lado do par EN/PT; demais idiomas vão para português.
    if (source === 'pt' || source?.startsWith('pt-')) return 'en';
    if (source === 'en' || source?.startsWith('en-')) return 'pt';
    return 'pt';
  }

  async translateText(text, source, target, quiet = false) {
    const clean = String(text || '').trim();
    if (!clean || !target || target === source) return '';
    const sl = source && source !== 'auto' ? source.split('-')[0] : 'auto';
    const tl = target.split('-')[0];
    if (sl === tl) return '';
    const key = `${sl}|${tl}|${clean}`;
    if (this.trCache.has(key)) return this.trCache.get(key);
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(clean)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const out = Array.isArray(data?.[0]) ? data[0].map((p) => p?.[0] || '').join('').trim() : '';
      if (!out) throw new Error('resposta vazia');
      if (this.trCache.size > 300) this.trCache.clear();
      this.trCache.set(key, out);
      return out;
    } catch (e) {
      if (!quiet) {
        this.state.error = 'Tradução online indisponível: ' + e.message;
        this.push({ type: 'status', ...this.info() });
      }
      return '';
    }
  }

  emitTranslation(ev, source) {
    const task = this.trQueue.then(() => this.translateEvent(ev, source));
    this.trQueue = task.catch(() => false);
    return task;
  }

  async translateEvent(ev, source) {
    const c = this.cfg;
    if (!c?.target) return false;
    const src = source || this.detectLang(ev.text) || 'auto';
    const target = this.targetFor(src);
    if (!target || target === src) return false;
    if (c.translationDelayMs) await new Promise((r) => setTimeout(r, c.translationDelayMs));
    if (!this.cfg || this.cfg.studioId !== c.studioId || !this.wanted) return false;
    const text = await this.translateText(ev.text, src, target);
    if (!text || !this.cfg?.target || this.cfg.studioId !== c.studioId) return false;
    this.detectedLangs.add(src);
    if (target && target !== 'auto') this.detectedLangs.add(target);
    this.translatedLangs.add(target);
    this.onEvent({ type: 'final', id: ev.id, text, lang: target, translated: true, sourceLang: src });
    return true;
  }

  cancelPartialTranslation() {
    const s = this.partialTr;
    s.seq++;
    s.text = '';
    s.shownText = '';
    clearTimeout(s.timer);
    s.timer = null;
  }

  schedulePartialTranslation(text) {
    const c = this.cfg;
    if (!c || !c.target || c.mode !== 'en') return;
    const clean = String(text || '').trim();
    if (clean.length < 2) return;
    const s = this.partialTr;
    s.text = clean;
    // cadência fixa: não reinicia o timer a cada parcial, senão a tradução só
    // apareceria quando a pessoa parasse de falar.
    if (s.busy || s.timer) return;
    s.timer = setTimeout(() => {
      s.timer = null;
      this.translatePartial().catch(() => {});
    }, 180);
  }

  async translatePartial() {
    const c = this.cfg;
    const s = this.partialTr;
    if (!c || !c.target || c.mode !== 'en' || !s.text || s.busy) return;
    const text = s.text;
    if (text === s.shownText) return;
    const src = c.lang === 'auto' ? (this.detectLang(text) || 'auto') : c.lang;
    const target = this.targetFor(src);
    if (!target || target === src) return;
    const seq = s.seq;
    const started = Date.now();
    s.busy = true;
    try {
      const out = await this.translateText(text, src, target, true);
      if (!out || seq !== s.seq || s.text !== text || this.lastFinalAt > started || !this.wanted) return;
      s.shownText = text;
      this.detectedLangs.add(src);
      this.translatedLangs.add(target);
      const msg = { type: 'partial', id: 'tr-partial', text: out, lang: target, translated: true, sourceLang: src, t: Date.now() };
      this.partial = msg;
      this.push(msg);
    } finally {
      s.busy = false;
      if (s.text && s.text !== s.shownText) this.schedulePartialTranslation(s.text);
    }
  }

  langList(studioId) {
    const c = this.cfg;
    if (!c || c.studioId !== studioId) return [];
    // Modo "só tradução": o link/legenda só tem o idioma de destino.
    if (c.mode === 'en' && c.target) {
      if (c.target !== 'auto') return [c.target];
      return [...this.translatedLangs].filter(Boolean);
    }
    const langs = [];
    const src = c.lang === 'auto' ? [...this.detectedLangs] : [c.lang];
    for (const l of src) if (l && l !== 'auto' && !langs.includes(l)) langs.push(l);
    if (c.target && c.target !== 'auto' && !langs.includes(c.target)) langs.push(c.target);
    if (!langs.length) langs.push(c.lang === 'auto' ? 'pt' : c.lang);
    return langs;
  }

  async spawnParakeetWorker() {
    const c = this.cfg;
    const gen = this.gen;
    const exe = await this.deps.ensure('castdeck-parakeet');
    const args = ['--model', this.parakeetDir(), '--lang', c.lang];
    this.state.status = 'starting';
    this.state.error = null;
    this.state.ready = false;
    this.push({ type: 'status', ...this.info() });
    const binDir = path.dirname(exe);
    const ortName = process.platform === 'win32'
      ? 'onnxruntime.dll'
      : process.platform === 'darwin'
        ? 'libonnxruntime.dylib'
        : 'libonnxruntime.so';
    const ortPath = path.join(binDir, ortName);
    const env = { ...process.env };
    if (fs.existsSync(ortPath)) env.ORT_DYLIB_PATH = ortPath;
    if (process.platform === 'linux') {
      env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `${binDir}:${env.LD_LIBRARY_PATH}` : binDir;
    } else if (process.platform === 'darwin') {
      env.DYLD_LIBRARY_PATH = env.DYLD_LIBRARY_PATH ? `${binDir}:${env.DYLD_LIBRARY_PATH}` : binDir;
    }
    let p;
    try {
      p = spawn(exe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: binDir, env });
    } catch (e) {
      this.state.status = 'error';
      this.state.error = 'Falha ao iniciar o motor Parakeet: ' + e.message;
      this.push({ type: 'status', ...this.info() });
      return;
    }
    this.proc = p;
    this.buf = '';
    let errTail = '';
    p.stderr.on('data', (d) => (errTail = (errTail + d).slice(-2000)));
    p.stdin.on('error', () => {});
    p.stdout.on('data', (d) => { if (gen === this.gen) this.onData(d); });
    p.on('error', (e) => {
      this.state.status = 'error';
      this.state.error = e.message;
      this.push({ type: 'status', ...this.info() });
    });
    p.on('close', (code) => {
      if (this.proc !== p) return;
      this.proc = null;
      this.state.ready = false;
      if (!this.wanted) {
        this.state.status = 'off';
        this.push({ type: 'status', ...this.info() });
        return;
      }
      this.restarts++;
      this.state.status = this.restarts > 5 ? 'error' : 'starting';
      if (!this.state.error) this.state.error = `o reconhecedor Parakeet parou (código ${code})${errTail ? ': ' + errTail.trim().split('\n').pop() : ''}`;
      this.push({ type: 'status', ...this.info() });
      if (this.restarts <= 5) setTimeout(() => this.wanted && !this.proc && this.spawnWorker().catch(() => {}), Math.min(10000, 1000 * this.restarts));
    });
  }

  async spawnNemoWorker() {
    const c = this.cfg;
    const gen = this.gen;
    this.state.status = 'starting';
    this.state.error = null;
    this.state.ready = false;
    this.push({ type: 'status', ...this.info() });
    let exe;
    try {
      exe = await this.ensureNemoRuntime();
    } catch (e) {
      this.state.status = 'error';
      this.state.error = 'Não foi possível preparar o runtime Nemotron: ' + e.message;
      this.push({ type: 'status', ...this.info() });
      return;
    }
    if (gen !== this.gen || !this.wanted) return;
    const port = await this.freePort();
    const args = [
      'serve', '--asr-model', this.modelPath(c.model), '--host', '127.0.0.1', '--port', String(port),
      // Modo enxuto: o padrão do NeMo reserva arena para até 16 streams em batch
      // e faz warmup. Em PCs com pouca RAM isso estoura o ctx->mem_buffer antes
      // de abrir o /ready. O CastDeck usa UM stream ao vivo, então desligar o
      // batching e usar 1 slot reduz o pico sem perder o reconhecimento.
      '--threads', '2',
      '--asr.batching.enabled=false',
      '--asr.batching.state_arena_slots=1',
      '--no-warmup',
      '--no-ui',
      '--asr.endpointing.enable=true',
      '--asr.endpointing.stop_history_eou_ms=650',
      '--quiet',
    ];
    const binDir = path.dirname(exe);
    let p;
    try {
      p = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], cwd: binDir, env: { ...process.env } });
      trackChild(p);
    } catch (e) {
      this.state.status = 'error';
      this.state.error = 'Falha ao iniciar o Nemotron: ' + e.message;
      this.push({ type: 'status', ...this.info() });
      return;
    }
    this.proc = p;
    let errTail = '';
    p.stderr.on('data', (d) => (errTail = (errTail + d).slice(-3000)));
    p.on('error', (e) => {
      this.state.status = 'error';
      this.state.error = e.message;
      this.push({ type: 'status', ...this.info() });
    });
    p.on('close', (code) => {
      if (this.proc !== p) return;
      this.proc = null;
      this.state.ready = false;
      this.closeNemoSocket();
      if (!this.wanted) {
        this.state.status = 'off';
        this.push({ type: 'status', ...this.info() });
        return;
      }
      this.restarts++;
      const isOom = /mem_buffer|out of memory|GGML_ASSERT/i.test(errTail || '') || code === 3221226505;
      if (isOom) {
        const fb = ['equilibrado', 'leve'].find((id) => this.hasModel(id));
        if (fb && this.available()) {
          this.restarts = 0;
          this.cfg = { ...this.cfg, model: fb };
          this.state.error = null;
          this.state.status = 'starting';
          this.push({ type: 'status', ...this.info() });
          this.spawnWorker().catch(() => {});
          return;
        }
        // Em falta de memória no Nemotron, falha logo com orientação clara em vez de
        // reiniciar 5× preso em "Iniciando o reconhecedor…".
        this.restarts = 99;
        this.state.status = 'error';
        this.state.error = 'O Nemotron precisa de mais memória livre neste PC. Feche abas/apps pesados e ligue a legenda de novo, ou use o modelo Equilibrado.';
        this.push({ type: 'status', ...this.info() });
        return;
      }
      if (this.state.status === 'error' && this.restarts >= 99) {
        this.push({ type: 'status', ...this.info() });
        return;
      }
      this.state.status = this.restarts > 5 ? 'error' : 'starting';
      if (!this.state.error) this.state.error = `o motor Nemotron parou (código ${code})${errTail ? ': ' + errTail.trim().split('\n').pop() : ''}`;
      this.push({ type: 'status', ...this.info() });
      if (this.restarts <= 5) setTimeout(() => this.wanted && !this.proc && this.spawnWorker().catch(() => {}), Math.min(10000, 1000 * this.restarts));
    });

    // Não bloqueia POST /caption/start esperando o modelo carregar (10-40 s):
    // acompanha /ready em segundo plano e notifica 'running' ou 'error' por WS/GET.
    (async () => {
      const deadline = Date.now() + 90000;
      let ready = false;
      while (Date.now() < deadline && this.proc === p && gen === this.gen && this.wanted) {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/ready`, { signal: AbortSignal.timeout(2000) });
          if (r.ok) {
            const body = await r.json().catch(() => ({}));
            if (body.ready !== false) { ready = true; break; }
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 400));
      }
      if (this.proc !== p || gen !== this.gen || !this.wanted) return;
      if (!ready) {
        const tail = errTail ? errTail.trim().split('\n').pop() : '';
        this.restarts = 99;
        this.state.status = 'error';
        this.state.error = /mem_buffer|out of memory|GGML_ASSERT/i.test(errTail || '')
          ? 'O Nemotron precisa de mais memória livre neste PC. Feche abas/apps pesados e ligue a legenda de novo, ou use o modelo Equilibrado.'
          : ('O motor Nemotron não ficou pronto a tempo.' + (tail ? ' ' + tail : ''));
        this.push({ type: 'status', ...this.info() });
        try { p.kill(); } catch {}
        return;
      }
      this.openNemoSocket(port, gen);
    })().catch(() => {});
  }

  openNemoSocket(port, gen = this.gen, retry = 0) {
    this.closeNemoSocket();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/audio/transcriptions/realtime`, { perMessageDeflate: false });
    this.nemo = { ws, port };
    ws.on('open', () => {
      if (gen !== this.gen) return;
      ws.send(JSON.stringify({
        type: 'session.update',
        session: {
          sample_rate: 16000,
          language: this.cfg.lang === 'auto' ? 'auto' : this.cfg.lang,
          automatic_punctuation: true,
          word_timestamps: false,
        },
      }));
      this.state.status = 'running';
      this.state.ready = true;
      this.state.error = null;
      this.restarts = 0;
      this.push({ type: 'status', ...this.info() });
    });
    ws.on('message', (raw) => {
      if (gen !== this.gen) return;
      let ev;
      try { ev = JSON.parse(String(raw)); } catch { return; }
      if (ev.type === 'error' || ev.type === 'session.error') {
        this.state.error = ev.error?.message || ev.message || 'erro do Nemotron';
        this.push({ type: 'status', ...this.info() });
        return;
      }
      if (ev.type === 'conversation.item.input_audio_transcription.delta') {
        const piece = String(ev.delta ?? '');
        if (!piece) return;
        this.nemoText = (this.nemoText + piece).trim();
        if (this.nemoText) this.onEvent({ type: 'partial', id: ev.item_id || 1, text: this.nemoText });
        return;
      }
      if (ev.type === 'conversation.item.input_audio_transcription.completed') {
        const text = String(ev.transcript ?? ev.text ?? '').trim();
        this.nemoText = '';
        if (text) this.onEvent({ type: 'final', id: ev.item_id || 1, text });
      }
    });
    ws.on('close', () => {
      if (gen !== this.gen || this.nemo?.ws !== ws) return;
      this.nemo = null;
      this.state.ready = false;
      if (!this.wanted) return;
      this.state.status = 'starting';
      this.push({ type: 'status', ...this.info() });
      // Se o processo Nemotron continua vivo, reconecta o WS local em vez de travar em 'starting'.
      if (this.proc && !this.proc.killed && retry < 5) {
        setTimeout(() => {
          if (gen === this.gen && this.wanted && this.proc && !this.proc.killed && !this.nemo) {
            this.openNemoSocket(port, gen, retry + 1);
          }
        }, 400);
      }
    });
    ws.on('error', (e) => {
      if (gen !== this.gen || this.nemo?.ws !== ws) return;
      this.state.error = 'Conexão com o Nemotron falhou: ' + e.message;
      this.push({ type: 'status', ...this.info() });
    });
  }

  closeNemoSocket() {
    const ws = this.nemo?.ws;
    this.nemo = null;
    this.nemoText = '';
    if (!ws) return;
    try { ws.close(); } catch {}
  }

  async spawnWorker() {
    const c = this.cfg;
    const gen = this.gen;
    if (c.model === 'parakeet') return this.spawnParakeetWorker();
    if (CAPTION_MODELS[c.model]?.engine === 'nemo') return this.spawnNemoWorker();
    const exe = await this.deps.ensure('castdeck-caption');
    const m = CAPTION_MODELS[c.model];
    const threads = Math.max(2, Math.min(m.file.includes('large') || m.file.includes('medium') ? 8 : 6, Math.floor(os.cpus().length / 2)));
    const localTranslate = !c.target;
    const args = ['--model', this.modelPath(c.model), '--lang', c.lang, '--translate', localTranslate && c.mode === 'en' ? '1' : '0', '--dual', localTranslate && c.mode === 'both' ? '1' : '0', '--threads', String(threads), '--partials', m.partials ? '1' : '0', '--beam', String(m.beam), '--ctx-min', String(m.ctxMin)];
    if (c.prompt) args.push('--prompt', c.prompt);
    this.state.status = 'starting';
    this.state.error = null;
    this.state.ready = false;
    this.push({ type: 'status', ...this.info() });
    const p = spawn(exe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = p;
    this.buf = '';
    try {
      os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {}
    let errTail = '';
    p.stderr.on('data', (d) => {
      errTail = (errTail + d).slice(-2000);
    });
    p.stdin.on('error', () => {});
    p.stdout.on('data', (d) => { if (gen === this.gen) this.onData(d); });
    p.on('error', (e) => {
      this.state.status = 'error';
      this.state.error = e.message;
      this.push({ type: 'status', ...this.info() });
    });
    p.on('close', (code) => {
      if (this.proc !== p) return;
      this.proc = null;
      this.state.ready = false;
      if (!this.wanted) {
        this.state.status = 'off';
        this.push({ type: 'status', ...this.info() });
        return;
      }
      // caiu sozinho: reinicia com espera crescente (não fica num laço se o modelo estiver corrompido)
      this.restarts++;
      this.state.status = this.restarts > 5 ? 'error' : 'starting';
      if (!this.state.error) this.state.error = `o reconhecedor parou (código ${code})${errTail ? ': ' + errTail.trim().split('\n').pop() : ''}`;
      this.push({ type: 'status', ...this.info() });
      if (this.restarts <= 5) setTimeout(() => this.wanted && !this.proc && this.spawnWorker().catch(() => {}), Math.min(10000, 1000 * this.restarts));
    });
  }

  onData(d) {
    this.buf += d;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      this.onEvent(ev);
    }
  }

  // Whisper inventa frases de chamada quando o áudio é música/ruído (o dicionário antigo até induzia isso).
  // Descarta apenas quando o texto é composto por essas frases — fala real com outras palavras passa.
  isHallucination(text) {
    const norm = (s) =>
      String(s || '')
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const t = norm(text);
    if (!t || t.length > 90) return false;
    const CTA = new Set([
      'inscreva se no canal', 'se inscreva no canal', 'inscrevase no canal', 'inscreva no canal',
      'obrigado por assistir', 'obrigada por assistir', 'curta e compartilhe', 'deixe seu like',
      'ative o sininho', 'legendas pela comunidade', 'subtitles by', 'amara org',
      'thank you for watching', 'like and subscribe', 'subscribe to my channel',
      'gracias por ver', 'suscribete al canal', 'dale like y comparte',
    ]);
    if (CTA.has(t)) return true;
    const words = t.split(' ');
    if (words.length > 8) return false;
    const FILLER = new Set(['o', 'a', 'os', 'as', 'no', 'na', 'do', 'da', 'de', 'e', 'se', 'por', 'para', 'em', 'the', 'to', 'my', 'and', 'y', 'el', 'al']);
    const CTAW = new Set([
      'inscreva', 'inscrevase', 'canal', 'obrigado', 'obrigada', 'assistir', 'compartilhe', 'curta',
      'like', 'sininho', 'legendas', 'comunidade', 'subtitles', 'amara', 'subscribe', 'watching',
      'gracias', 'suscribete', 'dale', 'comparte', 'deixe', 'ative',
    ]);
    return words.some((w) => CTAW.has(w)) && words.every((w) => CTAW.has(w) || FILLER.has(w));
  }

  async onEvent(ev) {
    const c = this.cfg || {};
    const translatedMode = c.mode === 'en' && !!c.target;
    const primary = translatedMode && ev.type === 'final' ? c.target : c.lang === 'auto' ? 'auto' : c.lang;
    if (ev.type === 'ready') {
      this.state.status = 'running';
      this.state.ready = true;
      this.state.error = null;
      this.restarts = 0;
      this.push({ type: 'status', ...this.info() });
      return;
    }
    if (ev.type === 'error') {
      this.state.error = ev.error;
      this.push({ type: 'status', ...this.info() });
      return;
    }
    if (ev.type === 'vad') return this.push({ type: 'vad', speech: !!ev.speech });
    if (ev.type !== 'partial' && ev.type !== 'final') return;
    if (ev.text && this.isHallucination(ev.text)) {
      if (ev.type === 'final') this.partial = null;
      return;
    }

    // Evento final já traduzido: entra no histórico/link com o idioma de destino.
    if (ev.type === 'final' && ev.translated) {
      const msg = { type: 'final', id: ev.id, text: String(ev.text || ''), lang: ev.lang || c.target, translated: true, sourceLang: ev.sourceLang || '', t: Date.now() };
      const spk = this.freshSpeaker();
      if (spk) msg.speaker = spk;
      if (msg.text) {
        this.partial = null;
        if (c.mode === 'en') this.lastFinalText = msg.text;
        this.history.push(msg);
        if (this.history.length > HISTORY * 2) this.history.splice(0, this.history.length - HISTORY * 2);
      }
      // No modo "both" a tradução é só do link/overlay; o PGM continua no original.
      this.push(msg, { studios: c.mode === 'en' });
      return;
    }

    const isFinal = ev.type === 'final';
    // Modo "só tradução": traduz o parcial em andamento (ritmo da fala), sem
    // mostrar o original. O final substitui o parcial quando chegar.
    if (!isFinal && c.mode === 'en' && c.target) {
      this.schedulePartialTranslation(ev.text);
      return;
    }
    // Idioma de ORIGEM do evento (o idioma de destino nunca pode ser usado como
    // fonte, senão a tradução acha que pt==en e não traduz).
    const sourceLang = ev.lang || (c.lang === 'auto' && isFinal ? this.detectLang(ev.text) : c.lang === 'auto' ? 'auto' : c.lang);
    let lang = translatedMode && isFinal ? c.target : sourceLang;
    if (!lang) lang = 'auto';
    if (isFinal && sourceLang && sourceLang !== 'auto') {
      this.detectedLangs.add(sourceLang);
      this.lastLang = sourceLang;
    }

    // Modo "só tradução": não publica o original; espera a tradução e publica no idioma de destino.
    if (isFinal && c.target && c.mode === 'en') {
      this.lastFinalAt = Date.now();
      this.cancelPartialTranslation();
      const ok = await this.emitTranslation(ev, sourceLang);
      if (ok) return;
      // Modo “só tradução”: nunca exibe o original; avisa que a tradução falhou.
      this.state.error = this.state.error || 'Tradução indisponível; verifique a internet.';
      this.push({ type: 'status', ...this.info() });
      return;
    }

    if (ev.ms) this.stats.lastMs = ev.ms;
    const msg = { type: ev.type, id: ev.id, text: String(ev.text || ''), lang, t: Date.now() };
    const spk = this.freshSpeaker();
    if (spk) msg.speaker = spk;
    if (isFinal) {
      if (lang === primary) this.partial = null;
      // remove palavras repetidas na emenda entre dois segmentos (o corte pode repetir a última sílaba/palavra)
      if (msg.text && (lang === primary || primary === 'auto')) {
        const prev = this.lastFinalText.split(/\s+/).filter(Boolean);
        const cur = msg.text.split(/\s+/).filter(Boolean);
        let k = 0;
        while (k < 3 && k < prev.length && k < cur.length && prev[prev.length - 1 - k].toLowerCase() === cur[k].toLowerCase()) k++;
        if (k > 0) msg.text = cur.slice(k).join(' ');
      }
      if (msg.text) {
        if (lang === primary || primary === 'auto') this.lastFinalText = msg.text;
        this.history.push(msg);
        if (this.history.length > HISTORY * 2) this.history.splice(0, this.history.length - HISTORY * 2);
        // Na tela fica o original; o link recebe a tradução ao lado (modo "both").
        if (c.target && c.mode === 'both') this.emitTranslation(ev, lang).catch(() => {});
      }
    } else this.partial = msg;
    this.push(msg);
  }

  // áudio do estúdio (PCM s16le 16 kHz mono). Se o worker estiver atrasado, descarta em vez de acumular.
  feed(buf) {
    const nw = this.nemo?.ws;
    if (nw) {
      if (nw.readyState !== 1 || !this.state.ready) return;
      if (nw.bufferedAmount > 512 * 1024) return;
      this.stats.bytesIn += buf.length;
      nw.send(buf, { binary: true });
      return;
    }
    const p = this.proc;
    if (!p || !this.state.ready || !p.stdin.writable) return;
    if (p.stdin.writableLength > 256 * 1024) return;
    this.stats.bytesIn += buf.length;
    p.stdin.write(buf);
  }

  stop() {
    this.wanted = false;
    this.speaker = null;
    this.lastFinalAt = 0;
    this.cancelPartialTranslation();
    const nw = this.nemo?.ws;
    if (nw && nw.readyState === 1) {
      try { nw.send(JSON.stringify({ type: 'input_audio_buffer.commit' })); } catch {}
    }
    // Encerra já: deixar o processo antigo vivo por 800 ms fazia o próximo
    // ligar reutilizar um worker que estava morrendo e ficar mudo.
    this.kill(true);
    this.state.status = 'off';
    this.state.ready = false;
    this.partial = null;
    this.push({ type: 'status', ...this.info() });
    this.push({ type: 'clear' });
  }

  kill(now = false) {
    this.gen++;
    this.closeNemoSocket();
    const p = this.proc;
    this.proc = null;
    if (!p) return;
    try {
      p.stdin.end();
    } catch {}
    if (now) {
      try {
        if (process.platform === 'win32' && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
        else p.kill();
      } catch {}
      return;
    }
    setTimeout(() => {
      try {
        if (process.platform === 'win32' && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
        else p.kill();
      } catch {}
    }, 1500);
  }

  // ---------- distribuição ----------
  push(msg, opts = {}) {
    const s = JSON.stringify(msg);
    if (opts.studios !== false) {
      for (const ws of this.studios) {
        if (ws.readyState === 1) ws.send(s);
      }
    }
    if (msg.type === 'status' || msg.type === 'vad') return;
    const sid = this.cfg?.studioId;
    for (const v of this.viewers) {
      if (v.studioId !== sid) continue;
      try {
        if (v.ws) {
          if (v.ws.readyState === 1) v.ws.send(s);
        } else {
          v.res.write(`data: ${s}\n\n`);
        }
      } catch {}
    }
  }

  // dica de quem fala: vale por 1,2 s (o estúdio só manda quando a opção está ligada)
  freshSpeaker() {
    const s = this.speaker;
    if (!s || !s.name) return null;
    if (Date.now() - s.at > 1200) return null;
    return { id: s.id || '', name: String(s.name).slice(0, 24) };
  }

  // WebSocket do estúdio: manda áudio (binário) e dicas de falante (texto JSON); recebe o texto
  handleStudio(ws) {
    this.studios.add(ws);
    ws.send(JSON.stringify({ type: 'status', ...this.info(this.cfg?.studioId) }));
    ws.on('message', (data, isBinary) => {
      if (isBinary) return this.feed(Buffer.isBuffer(data) ? data : Buffer.from(data));
      try {
        const m = JSON.parse(String(data));
        if (m?.type === 'speaker' && this.cfg && typeof m.name === 'string' && m.name.trim()) {
          this.speaker = { id: String(m.id || ''), name: m.name.trim().slice(0, 24), at: Date.now() };
        }
      } catch {}
    });
    ws.on('close', () => this.studios.delete(ws));
    ws.on('error', () => {});
  }

  // WebSocket do link público: mesma mensagem do SSE, mas atravessa melhor os túneis
  // (Cloudflare às vezes segura o corpo do SSE até fechar a conexão).
  addViewerSocket(ws, studioId) {
    if (this.viewers.size >= MAX_VIEWERS) {
      try { ws.close(1013, 'Muitas pessoas vendo a legenda'); } catch {}
      return;
    }
    const v = { ws, studioId };
    this.viewers.add(v);
    const live = this.cfg?.studioId === studioId && this.wanted;
    const hello = { type: 'hello', live, history: live ? this.history.slice(-HISTORY) : [], partial: live ? this.partial : null };
    try { ws.send(JSON.stringify(hello)); } catch {}
    const ping = setInterval(() => {
      try { if (ws.readyState === 1) ws.ping(); } catch {}
    }, 20000);
    ws.on('close', () => {
      clearInterval(ping);
      this.viewers.delete(v);
    });
    ws.on('error', () => {
      clearInterval(ping);
      this.viewers.delete(v);
    });
  }

  // SSE do link público (/api/cc/:id/stream)
  addViewer(req, res, studioId) {
    if (this.viewers.size >= MAX_VIEWERS) return res.status(503).json({ error: 'Muitas pessoas vendo a legenda agora. Tente de novo em instantes.' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const v = { res, studioId };
    this.viewers.add(v);
    const live = this.cfg?.studioId === studioId && this.wanted;
    res.write(`data: ${JSON.stringify({ type: 'hello', live, history: live ? this.history.slice(-HISTORY) : [], partial: live ? this.partial : null })}\n\n`);
    // mantém a conexão viva atravessando proxies/túnel
    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {}
    }, 20000);
    req.on('close', () => {
      clearInterval(ping);
      this.viewers.delete(v);
    });
  }

  // derruba quem estava vendo pelo link antigo (ao gerar um link novo)
  dropViewers(studioId) {
    for (const v of [...this.viewers]) {
      if (v.studioId !== studioId) continue;
      try {
        if (v.ws) {
          v.ws.send(JSON.stringify({ type: 'revoked' }));
          v.ws.close();
        } else {
          v.res.write(`data: ${JSON.stringify({ type: 'revoked' })}\n\n`);
          v.res.end();
        }
      } catch {}
      this.viewers.delete(v);
    }
  }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Legenda ao vivo no estúdio (aba lateral "Legendas").
//  - liga o reconhecimento (worker Rust no servidor) e manda o áudio do captionBus do mixer (16 kHz mono)
//  - duas saídas independentes: ① na tela (camada no PGM/vertical/retorno, ver compositor.drawCaptions)
//    e ② link ao vivo (/cc/<estúdio>?k=…, página só com a legenda, para o público ou para o OBS)
//  - CC por canal no painel de Áudio decide quem vai para a legenda (padrão: as pessoas)
// As escolhas ficam em S.brand.cc (salvas com o estúdio).

const DEFAULTS = {
  engine: false, // reconhecimento ligado
  show: true, // ① na tela (PGM)
  link: false, // ② link ao vivo
  lang: 'auto',
  langPinned: false, // false = ainda usa o padrão automático; vira true quando o operador escolhe um idioma
  target: '', // '' = desligado; 'auto' = EN↔PT; senão código de destino
  translationDelay: 0.08, // segundos de espera antes de traduzir (modo tradução)
  mode: 'orig', // orig | both | en (com target: link, ou só tradução na tela)
  model: 'nemotron',
  modelPinned: false, // false = ainda usa o padrão; vira true quando o operador escolhe outro modelo
  size: 'm',
  posH: { y: 'b', x: 'c' }, // posição no programa 16:9 (em cima/meio/embaixo × esquerda/centro/direita)
  posV: { y: 'b', x: 'c' }, // posição na saída vertical 9:16
  color: '#ffffff',
  bgColor: '#000000',
  lines: 2,
  bg: 0.72,
  appear: 'live', // live | word | line — como o texto entra na tela (padrão: parcial ao vivo)
  delay: 0.6, // segundos de consolidação antes de mostrar (evita pegar texto ainda mudando)
  wordMs: 170, // ms por palavra no modo word (leitura confortável)
  live: false, // legado: antigo "mostrar parcial ao vivo"
  upper: false, // tudo em MAIÚSCULAS (comum em legenda de TV; lê melhor de longe)
  style: 'default', // preset visual (CC_STYLES); default mantém o visual atual
  font: 'inter', // fonte do preset/ajuste fino
  anim: 'none', // animação do preset/ajuste fino
  accent: '#ffe14d', // cor de destaque (karaokê, pop, TikTok)
  prompt: '',
  who: 'off', // off (padrão) | auto | always — mostrar o nome de quem fala
  whoWhen: 'both', // both | final | partial — em que momento rotular
};
const TEXT_COLORS = ['#ffffff', '#ffe14d', '#7ee8ff', '#9dff8a', '#ffb3c7'];
const BG_COLORS = ['#000000', '#101a3a', '#3a0d14', '#0f2e1d', '#ffffff'];
// Nome legível para o leitor de tela (o title continua mostrando o hex para quem vê).
const CC_COLOR_NAME = { '#ffffff': 'Branco', '#ffe14d': 'Amarelo', '#7ee8ff': 'Azul-claro', '#9dff8a': 'Verde-claro', '#ffb3c7': 'Rosa', '#000000': 'Preto', '#101a3a': 'Azul-escuro', '#3a0d14': 'Vinho', '#0f2e1d': 'Verde-escuro' };
const ccColorName = (k) => CC_COLOR_NAME[k] || k;
const LANGUAGE_NAMES = {
  'pt-BR': 'Português (Brasil)', 'pt-PT': 'Português (Portugal)', 'en-US': 'Inglês (EUA)', 'en-GB': 'Inglês (Reino Unido)',
  'es-ES': 'Espanhol (Espanha)', 'es-US': 'Espanhol (EUA)', 'fr-FR': 'Francês', 'fr-CA': 'Francês (Canadá)',
  'de-DE': 'Alemão', 'it-IT': 'Italiano', 'nl-NL': 'Holandês', 'tr-TR': 'Turco', 'ru-RU': 'Russo',
  'ar-AR': 'Árabe', 'hi-IN': 'Hindi', 'ja-JP': 'Japonês', 'ko-KR': 'Coreano', 'vi-VN': 'Vietnamita',
  'uk-UA': 'Ucraniano', 'pl-PL': 'Polonês', 'sv-SE': 'Sueco', 'cs-CZ': 'Tcheco', 'nb-NO': 'Norueguês',
  'da-DK': 'Dinamarquês', 'bg-BG': 'Búlgaro', 'fi-FI': 'Finlandês', 'hr-HR': 'Croata', 'sk-SK': 'Eslovaco',
  'zh-CN': 'Chinês (Mandarim)', 'hu-HU': 'Húngaro', 'ro-RO': 'Romeno', 'et-EE': 'Estoniano',
  'el-GR': 'Grego', 'lt-LT': 'Lituano', 'lv-LV': 'Letão', 'mt-MT': 'Maltês', 'sl-SI': 'Esloveno',
  'he-IL': 'Hebraico', 'th-TH': 'Tailandês', 'id-ID': 'Indonésio',
};
const LANGS = [['auto', 'Detectar automaticamente'], ...Object.entries(LANGUAGE_NAMES)];
const TARGETS = [
  ['', 'Desligado'],
  ['auto', 'Automático (EN ↔ PT)'],
  ...Object.entries(LANGUAGE_NAMES),
];
const MODES = [
  ['orig', 'Sem tradução'],
  ['both', 'Original na tela + tradução no link'],
  ['en', 'Só tradução (no lugar do original)'],
];
const targetLabel = (code) => (code === 'auto' ? 'PT/EN' : LANGUAGE_NAMES[code] || code.toUpperCase());

const CC_FONTS = {
  inter: { label: 'Inter', css: 'Inter, "Segoe UI", sans-serif' },
  outfit: { label: 'Outfit (display)', css: 'Outfit, Inter, sans-serif' },
  impact: { label: 'Impact', css: 'Impact, "Arial Black", sans-serif' },
  arial: { label: 'Arial Black', css: '"Arial Black", Arial, sans-serif' },
  georgia: { label: 'Georgia', css: 'Georgia, "Times New Roman", serif' },
  mono: { label: 'Mono', css: '"Courier New", Consolas, monospace' },
  trebuchet: { label: 'Trebuchet', css: '"Trebuchet MS", Arial, sans-serif' },
};
const CC_ANIMS = [
  ['none', 'Sem animação (padrão)'],
  ['karaoke', 'Karaokê (destaque)'],
];
// Presets inspirados nos estilos de legenda de editores tipo OpusClip.
// O primeiro é o visual atual do CastDeck e permanece o padrão.
const CC_STYLES = {
  default: { label: 'CastDeck', hint: 'Atual', font: 'inter', anim: 'none', accent: '#ffe14d' },
  karaoke: { label: 'Karaokê', hint: 'Destaque', font: 'inter', anim: 'karaoke', size: 'm', color: '#ffffff', bgColor: '#000000', bg: 0.72, upper: false, accent: '#ffe14d' },
};

export function createCaptions({ S, comp, getMixer, $, esc, toast, icons, api, studioId, copyText, saveStudio, qrSvg, onAudioUi, onPartial, onSentence, libras }) {
  let translationStartedOff = false; // por sessão: tradução sempre começa desligada
  const cfg = () => {
    const saved = S.brand.cc || {};
    const c = (S.brand.cc = { ...DEFAULTS, ...saved });
    // Tradução nunca é restaurada ao abrir o estúdio: o operador liga conscientemente.
    // A escolha feita nesta sessão é preservada; na próxima sessão volta a desligada.
    if (!translationStartedOff) {
      translationStartedOff = true;
      c.target = '';
      c.mode = 'orig';
    }
    // versão anterior guardava só "pos: top|bottom" (vale para as duas saídas)
    if (c.pos) {
      const y = c.pos === 'top' ? 't' : 'b';
      c.posH = { ...c.posH, y };
      c.posV = { ...c.posV, y };
      delete c.pos;
    }
    if (c.model === 'qualidade' || c.model === 'maximo') c.model = 'preciso'; // nome antigo do nível mais preciso
    // Tradutor desligado = sem target; nunca deixa um modo de tradução órfão.
    if (!c.target && c.mode !== 'orig') c.mode = 'orig';
    if (c.style !== 'default' || c.anim !== 'none') { c.style = 'default'; c.anim = 'none'; c.font = 'inter'; }
    // Padrão novo: Nemotron. Configurações antigas que nunca escolheram um modelo explicitamente
    // (ficaram no antigo padrão "equilibrado") migram uma vez; escolhas explícitas são preservadas.
    if (!saved.modelPinned && (!saved.model || saved.model === 'equilibrado')) c.model = 'nemotron';
    // Idioma automático é o novo padrão; quem já escolheu um idioma explicitamente continua nele.
    if (!saved.langPinned && (!saved.lang || saved.lang === 'pt')) c.lang = 'auto';
    // legado: quem tinha "live" ligado passa para o modo ao vivo; quem nunca configurou fica no padrão palavra a palavra
    if (!('appear' in saved) && saved.live === true) c.appear = 'live';
    return c;
  };
  // estado compartilhado com o compositor (e com as visões derivadas: vertical, retorno e prévia)
  // items: frases finais recentes (o compositor quebra cada uma em linhas uma vez e faz a rolagem)
  const view = { show: false, text: '', items: [], partial: '', t: 0, style: {} };
  comp.cc = view;
  let ws = null;
  let wsRetry = 0;
  let engineQueue = Promise.resolve();
  const enqueueEngine = (fn) => { const p = engineQueue.then(fn, fn); engineQueue = p.catch(() => {}); return p; };
  let lastSpeechAt = 0;
  let engineStartedAt = 0;
  let statusTick = 0;
  let node = null; // AudioWorkletNode da captura
  let sink = null;
  let status = { status: 'off', available: true, models: {} };
  let finals = []; // frases finais recentes (idioma principal)
  let linkInfo = null;
  let linkRetryT = null;
  let linkRetryN = 0;
  let lastFinal = { pt: '', en: '', enLang: '' };
  let speaking = false;
  let pollT = null;
  let reveal = null; // { words, shown, t, delay, wordMs, id, text } revelação palavra a palavra
  const revealTimer = setInterval(tickReveal, 120);
  // revelação suave do parcial no modo "ao vivo": cada palavra aparece como legenda de TV
  let partialWords = [];
  let partialShown = 0;
  let partialWho = '';
  let partialWordMs = 110;
  let lastPartialTick = 0;
  const partialTimer = setInterval(tickPartial, 110);

  function applyView() {
    const c = cfg();
    view.show = !!(c.engine && c.show);
    view.style = { size: c.size, posH: c.posH, posV: c.posV, color: c.color, bgColor: c.bgColor, lines: c.lines, bg: c.bg, live: c.appear === 'word' || c.appear === 'live', upper: c.upper, style: c.style, font: c.font, fontCss: ccFontCss(c.font), anim: c.anim, accent: c.accent };
  }

  const defaultTarget = () => (/^en/i.test(cfg().lang || '') ? 'pt' : 'en');
  function clearCaptionView() {
    reveal = null;
    partialWords = [];
    partialShown = 0;
    partialWho = '';
    finals = [];
    lastFinal = { pt: '', en: '', enLang: '' };
    view.text = '';
    view.items = [];
    view.partial = '';
    view.t = performance.now();
    paintLast();
  }
  const ccFontCss = (id) => (CC_FONTS[id] || CC_FONTS.inter).css;
  function applyCaptionStyle(id) {
    const preset = CC_STYLES[id];
    if (!preset) return;
    const c = cfg();
    c.style = id;
    for (const k of ['font', 'anim', 'accent', 'size', 'color', 'bgColor', 'bg', 'upper']) {
      if (preset[k] !== undefined) c[k] = preset[k];
    }
    saveStudio?.();
  }
  function markCaptionCustom() {
    const c = cfg();
    c.style = 'custom';
    saveStudio?.();
  }

  // padrão do CC por tipo de canal do mixer: microfone do host, convidados e câmeras com áudio = sim;
  // mídia, tela/aba, DSK e entradas RTMP/SRT = não (o operador pode inverter pelo botão CC)
  function ccDefault(id) {
    if (id === 'host:mic') return true;
    if (id.startsWith('dsk:')) return false;
    const src = S.sources.get(id.endsWith(':audio') ? id.slice(0, -6) : id);
    if (!src) return false;
    if (src.isPlaylist) return true;
    if (src.kind === 'camera') return !src.ingest;
    return false;
  }

  // ---------- quem está falando (opcional; desligado por padrão) ----------
  let speaker = { id: '', name: '', at: 0 };
  let pendingSpk = { id: '', since: 0 };

  function sourceName(src) {
    if (!src) return '';
    if (src.id === 'host:mic') return 'Host';
    const g = src.ownerId && S.guests?.get?.(src.ownerId);
    if (g?.name) return g.name;
    const base = String(src.id || '').endsWith(':audio') ? src.id.slice(0, -6) : src.id;
    const meta = S.sources?.get?.(base);
    if (meta?.label) return meta.label;
    if (src.kind === 'media') return 'Mídia';
    if (src.kind === 'camera') return 'Câmera';
    return 'Microfone';
  }

  function tickSpeaker() {
    // sai cedo sem materializar cfg() a cada 250 ms quando o recurso está desligado (padrão)
    if ((S.brand?.cc?.who ?? 'off') === 'off' || !S.brand?.cc?.engine) return;
    const c = cfg();
    const mixer = getMixer?.();
    if (!mixer || !c.engine || c.who === 'off' || !ws || ws.readyState !== 1) return;
    const cands = [];
    for (const s of mixer.sources.values()) {
      if (!mixer.ccOf(s.id) || s.muted) continue;
      const { rms } = mixer._db(s.analyser);
      if (rms > -45) cands.push({ s, rms, name: sourceName(s) });
    }
    // auto só rotula quando há mais de uma fonte com CC; always aceita uma
    if (cands.length < (c.who === 'always' ? 1 : 2)) return;
    cands.sort((a, b) => b.rms - a.rms);
    const top = cands[0];
    const second = cands[1];
    if (second && top.rms - second.rms < 3.5) return; // ~1,5× em dB: empate, não chuta
    const now = Date.now();
    if (top.s.id !== speaker.id) {
      if (pendingSpk.id !== top.s.id) {
        pendingSpk = { id: top.s.id, since: now };
        return;
      }
      if (now - pendingSpk.since < 600) return; // histerese: espera 600 ms
      speaker = { id: top.s.id, name: top.name, at: now };
    } else {
      speaker.at = now;
    }
    try {
      ws.send(JSON.stringify({ type: 'speaker', id: speaker.id, name: speaker.name, level: Math.round(top.rms) }));
    } catch {}
  }
  const speakerTimer = setInterval(tickSpeaker, 250);

  // nome para exibir o rótulo (quando a opção permite) no parcial/final
  function whoFor(m, when) {
    const c = cfg();
    if (c.who === 'off') return '';
    if (c.whoWhen !== 'both' && c.whoWhen !== when) return '';
    return String(m.speaker?.name || speaker.name || '').trim();
  }

  // ---------- conexão com o servidor ----------
  function connect() {
    if (ws && ws.readyState <= 1) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/caption`);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => (wsRetry = 0);
    ws.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      onMessage(m);
    };
    ws.onclose = () => {
      ws = null;
      if (cfg().engine) setTimeout(connect, Math.min(8000, 500 * 2 ** wsRetry++));
    };
  }

  function onMessage(m) {
    const c = cfg();
    if (m.type === 'status') {
      const was = status.status;
      status = m;
      if (was !== m.status || $('#panel-captions')?.offsetParent) paintStatus();
      return;
    }
    if (m.type === 'vad') {
      speaking = m.speech;
      if (speaking) lastSpeechAt = Date.now();
      $('#cc-vad')?.classList.toggle('on', speaking);
      return;
    }
    if (m.type === 'clear') {
      finals = [];
      lastFinal = { pt: '', en: '', enLang: '' };
      view.text = '';
      view.items = [];
      view.partial = '';
      reveal = null;
      partialWords = [];
      partialShown = 0;
      partialWho = '';
      return;
    }
    // no modo "both" o servidor manda, depois da frase final, a tradução (lang de destino): vai ao link
    const isExtra = c.mode === 'both' && (m.translated || m.lang === 'en');
    if (m.type === 'partial' && !isExtra) {
      if (c.appear === 'live') feedPartial(m.text, whoFor(m, 'partial'));
      // Envia parciais imediatamente ao intérprete de Libras (sem esperar o fim da frase)
      if (m.text) {
        try { onPartial?.(m.text, { id: m.id, who: whoFor(m, 'partial') }); } catch {}
      }
      return;
    }
    if (m.type === 'final') {
      if (isExtra) {
        lastFinal.en = m.text;
        lastFinal.enLang = m.lang || c.target || 'en';
        paintLast();
        return;
      }
      if (!m.text) return;
      const who = whoFor(m, 'final');
      // Dispara a Libras assim que a frase final chega, mesmo antes da animação palavra-a-palavra da legenda
      try { onSentence?.(m.text, { id: m.id, who, immediate: true }); } catch {}
      // Mesmo comportamento da legenda sem tradução: "ao vivo" entra direto;
      // palavra/frase inteira usa a revelação normal.
      if (c.appear === 'word' || c.appear === 'line') {
        const words = m.text.split(/\s+/).filter(Boolean);
        if (!words.length) return;
        partialWords = [];
        partialShown = 0;
        reveal = {
          words,
          shown: 0,
          t: performance.now(),
          delay: Math.max(0, Number(c.delay) || 0) * 1000,
          wordMs: c.appear === 'word' ? Math.max(60, Number(c.wordMs) || 170) : 10,
          id: m.id,
          text: m.text,
          who,
          librasSent: true,
        };
        view.partial = '';
        return;
      }
      commitFinal(m.id, m.text, who, true);
    }
  }

  function feedPartial(text, who = '', wordMs = 110) {
    partialWho = String(who || '').trim();
    partialWords = String(text || '').split(/\s+/).filter(Boolean);
    partialWordMs = Math.max(80, Number(wordMs) || 110);
    // se o texto encolheu (correção), não volta atrás na exibição além do que já foi mostrado
    partialShown = Math.min(partialShown, partialWords.length);
    tickPartial();
  }

  function tickPartial() {
    const now = performance.now();
    if (now - lastPartialTick < partialWordMs) return;
    lastPartialTick = now;
    if (partialShown < partialWords.length) {
      partialShown++;
      const body = partialWords.slice(0, partialShown).join(' ');
      view.partial = partialWho ? `${partialWho}: ${body}` : body;
      view.t = performance.now();
      lastSpeechAt = Date.now();
      paintLast();
    }
  }

  function commitFinal(id, text, who = '', skipLibras = false) {
    reveal = null;
    partialWords = [];
    partialShown = 0;
    partialWho = '';
    view.partial = '';
    const shown = who ? `${who}: ${text}` : text;
    lastFinal.pt = shown;
    lastFinal.en = '';
    lastFinal.enLang = '';
    finals.push(shown);
    if (finals.length > 4) finals.shift();
    view.text = finals.slice(-2).join(' ');
    view.items = [...view.items, { id, text: shown }].slice(-6);
    view.t = performance.now();
    lastSpeechAt = Date.now();
    paintLast();
    if (!skipLibras) {
      try { onSentence?.(text, { id, who }); } catch {}
    }
  }

  function tickReveal() {
    if (!reveal) return;
    const now = performance.now();
    const dt = now - reveal.t;
    if (dt < reveal.delay) return;
    const n = Math.min(reveal.words.length, 1 + Math.floor((dt - reveal.delay) / reveal.wordMs));
    if (n !== reveal.shown) {
      reveal.shown = n;
      view.partial = reveal.words.slice(0, n).join(' ');
      view.t = now;
      paintLast();
    }
    if (n >= reveal.words.length) commitFinal(reveal.id, reveal.text, reveal.who, !!reveal.librasSent);
  }

  // ---------- áudio ----------
  async function startAudio() {
    const mixer = getMixer();
    if (!mixer) throw new Error('O mixer de áudio ainda não está pronto. Abra o estúdio/áudio e tente de novo.');
    if (node) return;
    const ctx = mixer.ctx;
    if (ctx.state === 'suspended') await ctx.resume();
    await ctx.audioWorklet.addModule('/js/studio/caption-worklet.js');
    node = new AudioWorkletNode(ctx, 'castdeck-caption-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = (e) => {
      if (ws && ws.readyState === 1 && ws.bufferedAmount < 256 * 1024) ws.send(e.data);
    };
    // o nó precisa estar ligado a um destino para o navegador processar (ganho 0: não sai som)
    sink = ctx.createGain();
    sink.gain.value = 0;
    mixer.captionBus.connect(node).connect(sink).connect(ctx.destination);
    mixer.setCaptionOn(true);
  }

  function stopAudio() {
    const mixer = getMixer();
    mixer?.setCaptionOn(false);
    try {
      mixer?.captionBus.disconnect(node);
    } catch {}
    try {
      node?.disconnect();
      sink?.disconnect();
    } catch {}
    node = null;
    sink = null;
  }

  // ---------- ligar / desligar ----------
  async function startEngine() {
    const c = cfg();
    // Espera as fontes carregarem para a quebra de linha não mudar entre o primeiro
    // start e os seguintes (o canvas mede com a fonte de fallback até carregar).
    try { await document.fonts?.ready; } catch {}
    comp._ccWrapKey = '';
    comp._ccWrap?.clear?.();
    if (c.mode === 'en' && !c.target) c.mode = 'orig';
    connect();
    try {
      await startAudio();
    } catch (e) {
      stopAudio();
      toast('Não foi possível capturar o áudio para a legenda: ' + e.message, 'err');
      return false;
    }
    try {
      const nextSt = await api('/caption/start', { method: 'POST', body: { studioId, model: c.model, lang: c.lang, mode: c.mode, target: c.target, translationDelay: c.translationDelay, prompt: c.prompt } });
      // Não sobrescreve status mais novo ('running'/'error') já recebido via WebSocket durante a requisição
      if (!['running', 'error'].includes(status.status) || ['running', 'error'].includes(nextSt?.status)) {
        status = nextSt;
      }
    } catch (e) {
      stopAudio();
      toast(e.message, 'err');
      status = { ...status, status: 'error', error: e.message };
      paintStatus();
      return false;
    }
    engineStartedAt = Date.now();
    lastSpeechAt = 0;
    paintStatus();
    return true;
  }

  async function stopEngine() {
    stopAudio();
    clearInterval(pollT);
    pollT = null;
    if (ws) {
      const old = ws;
      ws = null;
      try { old.close(); } catch {}
    }
    reveal = null;
    partialWords = [];
    partialShown = 0;
    partialWho = '';
    speaker = { id: '', name: '', at: 0 };
    pendingSpk = { id: '', since: 0 };
    finals = [];
    view.text = '';
    view.items = [];
    view.partial = '';
    engineStartedAt = 0;
    lastSpeechAt = 0;
    try {
      status = await api('/caption/stop', { method: 'POST' });
    } catch {}
    paintStatus();
  }

  async function setCfg(patch, { restart = false } = {}) {
    Object.assign(cfg(), patch);
    applyView();
    saveStudio();
    if (restart) {
      clearCaptionView();
      if (cfg().engine) await startEngine();
    }
    onAudioUi?.();
  }

  // ---------- painel ----------
  function statusText() {
    const c = cfg();
    if (status.available === false) return ['err', 'Indisponível neste sistema (por enquanto só Windows 64 bits).'];
    if (!c.engine) return ['', 'Desligada'];
    const st = status.status;
    if (st === 'downloading') return ['wait', `Baixando o modelo… ${status.download?.progress ?? 0}%`];
    if (st === 'starting') return ['wait', 'Iniciando o reconhecedor…'];
    if (st === 'running') {
      const since = lastSpeechAt || engineStartedAt;
      if (since && Date.now() - since > 20000) return ['wait', 'Ouvindo — nenhuma fala detectada. Confira o microfone/CC.'];
      return ['ok', `Ouvindo${status.lastMs ? ` · ${status.lastMs} ms por frase` : ''}`];
    }
    if (st === 'error') return ['err', status.error || 'Erro no reconhecedor'];
    return ['wait', 'Conectando…'];
  }

  function paintStatus() {
    const el = $('#cc-status');
    if (!el) return;
    const [cls, txt] = statusText();
    el.className = 'cc-status ' + cls;
    el.querySelector('span').textContent = txt;
    const m = $('#cc-model-note');
    if (m) {
      const mm = status.models?.[cfg().model];
      m.textContent = mm ? (mm.ready ? 'Modelo baixado neste PC.' : `Será baixado na primeira vez (~${mm.mb} MB).`) : '';
    }
    const v = $('#cc-viewers');
    if (v) v.textContent = String(status.viewers ?? 0);
    const sw = $('#cc-engine');
    if (sw && sw.checked !== cfg().engine) sw.checked = cfg().engine;
    const retry = $('#cc-retry');
    if (retry) retry.hidden = !(cfg().engine && (status.status === 'error' || status.status === 'off'));
    const fb = $('#cc-fallback-whisper');
    if (fb) fb.hidden = !(cfg().engine && status.status === 'error' && cfg().model === 'nemotron');
    clearInterval(pollT);
    if (cfg().engine && ['off', 'downloading', 'starting'].includes(status.status)) {
      pollT = setInterval(async () => {
        try {
          status = await api(`/caption?studio=${encodeURIComponent(studioId)}`);
          paintStatus();
        } catch {}
      }, 1000);
    }
  }

  function paintLast() {
    const el = $('#cc-last');
    if (!el) return;
    const c = cfg();
    const parts = [];
    if (view.partial) parts.push(`<div class="cc-line partial">${esc(view.partial)}</div>`);
    if (lastFinal.pt) parts.push(`<div class="cc-line">${esc(lastFinal.pt)}</div>`);
    if (c.mode === 'both' && lastFinal.en) parts.push(`<div class="cc-line en"><b>${esc(targetLabel(lastFinal.enLang || c.target))}</b> ${esc(lastFinal.en)}</div>`);
    el.innerHTML = parts.join('') || '<div class="cc-empty">A última frase reconhecida aparece aqui.</div>';
  }

  async function loadLink(regen = false) {
    clearTimeout(linkRetryT);
    linkRetryT = null;
    if (regen) linkRetryN = 0;
    try {
      linkInfo = await api(`/caption/link/${encodeURIComponent(studioId)}${regen ? '?regen=1' : ''}`);
    } catch (e) {
      linkInfo = null;
      toast(e.message, 'err');
    }
    // O túnel de Internet pode ficar pronto alguns segundos depois do servidor.
    // Enquanto o link público não existe, atualiza sozinho para o OBS já nascer com Internet + local.
    const hasInternet = !!linkInfo?.links?.some((l) => /internet/i.test(l.label));
    if (linkInfo && cfg().link && !hasInternet && linkRetryN < 20) {
      linkRetryN++;
      linkRetryT = setTimeout(() => loadLink(false), 2000);
    } else if (hasInternet) {
      linkRetryN = 0;
    }
    paintLink();
  }

  function paintLink() {
    const box = $('#cc-links');
    if (!box) return;
    if (!cfg().link) {
      clearTimeout(linkRetryT);
      linkRetryT = null;
      box.innerHTML = '<p class="hint">Ligue o link para gerar o endereço e o QR Code.</p>';
      return;
    }
    if (!linkInfo) {
      box.innerHTML = '<p class="hint">Gerando link…</p>';
      return;
    }
    const all = [...linkInfo.links];
    const main = all[0];
    const internet = all.find((l) => /internet/i.test(l.label));
    const obs = (u) => `${u}${u.includes('?') ? '&' : '?'}view=overlay&bg=transparent${cfg().upper ? '&upper=1' : ''}`;
    const obsRows = [
      internet ? { label: 'Internet', url: obs(internet.url) } : null,
      linkInfo.local ? { label: 'Local (este PC)', url: obs(linkInfo.local) } : null,
    ].filter(Boolean);
    box.innerHTML = `
      <div class="cc-obs">
        <div class="cc-obs-head"><strong>OBS / vMix</strong><span>fundo transparente · o mais importante</span></div>
        ${internet ? '' : '<p class="hint">Gerando o link de Internet… o local abaixo já funciona.</p>'}
        ${obsRows.map((l) => `<div class="cc-link"><div class="meta"><strong>${esc(l.label)}</strong><code>${esc(l.url)}</code></div><button class="btn sm" data-copy="${esc(l.url)}">${icons.copy} Copiar</button></div>`).join('') || '<p class="hint">Link de Internet indisponível; use o link local.</p>'}
      </div>
      ${main ? `<div class="cc-qr">${qrSvg(main.url)}</div>` : ''}
      ${all.map((l) => `<div class="cc-link"><div class="meta"><strong>${esc(l.label)}</strong><code>${esc(l.url)}</code></div><button class="btn sm" data-copy="${esc(l.url)}">${icons.copy} Copiar</button></div>`).join('') || '<p class="hint">Sem rede local nem link de Internet. Ligue o link externo em Convidar.</p>'}
      <p class="hint">O link de Internet muda quando o CastDeck reinicia. Quem abrir vê só a legenda (sem áudio, vídeo ou controles).</p>`;
    box.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => copyText(b.dataset.copy)));
  }

  // seções em sanfona: o estado aberto/fechado fica salvo neste PC (Saídas aberta na primeira vez)
  const openSecs = (() => {
    try {
      return JSON.parse(localStorage.getItem('cd.cc.open.v2') || '["out"]');
    } catch {
      return ['out'];
    }
  })();
  const sec = (id, title, html) => `<details class="cc-card cc-acc" data-sec="${id}" ${openSecs.includes(id) ? 'open' : ''}><summary><h4>${title}</h4></summary><div class="cc-acc-body">${html}</div></details>`;
  // grade 3×3 de posição desenhada no formato da saída (16:9 ou 9:16)
  const POS_Y = [['t', 'em cima'], ['m', 'no meio'], ['b', 'embaixo']];
  const POS_X = [['l', 'à esquerda'], ['c', 'no centro'], ['r', 'à direita']];
  const posGrid = (key, cur, ar) =>
    `<div class="cc-posgrid" data-pos="${key}" style="aspect-ratio:${ar}">${POS_Y.map(([y, yl]) => POS_X.map(([x, xl]) => `<button class="${cur?.y === y && cur?.x === x ? 'on' : ''}" data-y="${y}" data-x="${x}" title="Legenda ${yl}, ${xl}" aria-label="Legenda ${yl}, ${xl}"><i></i></button>`).join('')).join('')}</div>`;

  function paintPreview() {
    const el = $('#cc-preview span');
    if (!el) return;
    const c = cfg();
    const h = c.bgColor.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
    el.style.color = c.color;
    el.style.fontFamily = ccFontCss(c.font);
    el.style.textTransform = c.upper ? 'uppercase' : 'none';
    el.style.background = `rgba(${r},${g},${b},${c.bg})`;
    el.style.setProperty('--cc-accent', c.accent || '#ffe14d');
    el.dataset.ccAnim = c.anim || 'none';
  }

  function render() {
    const p = $('#panel-captions');
    if (!p) return;
    const c = cfg();
    const opt = (list, v) => list.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
    const styleCards = Object.entries(CC_STYLES).map(([id, st]) => {
      const sampleBg = (st.bgColor || c.bgColor || '#000000');
      const sampleA = st.bg === undefined ? c.bg : st.bg;
      const h = sampleBg.replace('#', '');
      const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
      const font = ccFontCss(st.font || c.font);
      return '<button type="button" class="cc-style ' + (c.style === id ? 'on' : '') + '" data-ccstyle="' + id + '" style="--sf:' + esc(font) + ';--sc:' + (st.color || c.color) + ';--sa:' + (st.accent || c.accent) + ';--sbg:rgba(' + rgb.join(',') + ',' + sampleA + ');"><span>Aa</span><b>' + esc(st.label) + '</b><small>' + esc(st.hint || '') + '</small></button>';
    }).join('');
    const models = status.models && Object.keys(status.models).length ? status.models : {
      nemotron: { label: 'Nemotron 3.5 ASR (NVIDIA · CPU)' },
      parakeet: { label: 'Parakeet pt-BR (alta precisão)' },
      equilibrado: { label: 'Equilibrado (leve/rápido)' },
      preciso: { label: 'Preciso (modelo médio, mais lento)' },
      leve: { label: 'Básico (PC fraco, menos preciso)' },
    };
    p.innerHTML = `
      <div class="cc-panel">
        <section class="cc-card cc-main">
          <label class="check cc-master"><span><strong>Legenda ao vivo</strong><small>Reconhece a fala no próprio PC (sem internet)</small></span><span class="switch"><input type="checkbox" id="cc-engine" ${c.engine ? 'checked' : ''}><span></span></span></label>
          <div class="cc-status" id="cc-status"><i id="cc-vad" title="Acende quando alguém está falando"></i><span></span></div>
          <div class="row">
            <button class="btn sm ghost" id="cc-retry" hidden>Reiniciar legenda</button>
            <button class="btn sm primary" id="cc-fallback-whisper" hidden>Usar Equilibrado (mais leve)</button>
          </div>
          <div class="cc-last" id="cc-last"></div>
        </section>

        ${sec('out', 'Saídas', `
          <label class="check"><span>① Mostrar na tela (PGM, vertical e retorno)</span><span class="switch"><input type="checkbox" id="cc-show" ${c.show ? 'checked' : ''}><span></span></span></label>
          <label class="check"><span>② Link ao vivo (página só com a legenda)</span><span class="switch"><input type="checkbox" id="cc-link" ${c.link ? 'checked' : ''}><span></span></span></label>
          <div id="cc-links" class="cc-links"></div>
          ${c.link ? `<div class="row cc-link-actions"><span class="hint">Vendo agora: <b id="cc-viewers">0</b></span><button class="btn sm ghost" id="cc-regen" title="Troca a chave: quem estava com o link antigo perde o acesso">Gerar novo link</button></div>` : ''}`)}

        <div id="cc-libras-mount"></div>

        ${sec('look', 'Aparência', `
          <div class="cc-grid">
            <label class="field"><span>Tamanho</span><select class="input" id="cc-size">${opt([['s', 'Pequeno'], ['m', 'Médio'], ['l', 'Grande']], c.size)}</select></label>
            <label class="field"><span>Linhas</span><select class="input" id="cc-lines">${opt([['1', '1 linha'], ['2', '2 linhas'], ['3', '3 linhas']], String(c.lines))}</select></label>
          </div>
          <div class="cc-colors">
            <span class="cc-lbl">Cor do texto</span>
            <div class="cc-swatches" data-swatch="color">${TEXT_COLORS.map((k) => `<button class="cc-sw ${k === c.color ? 'on' : ''}" data-v="${k}" style="--c:${k}" title="${k}" aria-label="${ccColorName(k)}"></button>`).join('')}<input type="color" id="cc-color" value="${esc(c.color)}" title="Outra cor"></div>
          </div>
          <div class="cc-colors">
            <span class="cc-lbl">Cor do fundo</span>
            <div class="cc-swatches" data-swatch="bgColor">${BG_COLORS.map((k) => `<button class="cc-sw ${k === c.bgColor ? 'on' : ''}" data-v="${k}" style="--c:${k}" title="${k}" aria-label="${ccColorName(k)}"></button>`).join('')}<input type="color" id="cc-bgcolor" value="${esc(c.bgColor)}" title="Outra cor"></div>
          </div>
          <label class="field"><span>Transparência do fundo</span><select class="input" id="cc-bg">${opt([['0', 'Sem fundo (só texto)'], ['0.5', 'Leve'], ['0.72', 'Médio'], ['0.9', 'Forte'], ['1', 'Sólido']], String(c.bg))}</select></label>
          <div class="cc-preview" id="cc-preview"><span>Assim fica a legenda no ar</span></div>
          <label class="field"><span>Aparecimento</span><select class="input" id="cc-appear">${opt([['live', 'Ao vivo (padrão, texto parcial)'], ['word', 'Palavra por palavra'], ['line', 'Frase inteira']], c.appear)}</select></label>
          <label class="field cc-delay-row"><span>Delay de consolidação</span><input type="range" id="cc-delay" min="0" max="2" step="0.1" value="${c.delay}"><b id="cc-delay-v">${c.delay}s</b></label>
          <label class="field cc-delay-row ${c.appear === 'word' ? '' : 'disabled'}"><span>Velocidade das palavras</span><input type="range" id="cc-wordms" min="90" max="320" step="10" value="${c.wordMs}"><b id="cc-wordms-v">${c.wordMs} ms</b></label>
          <label class="check"><span>TUDO EM MAIÚSCULAS</span><span class="switch"><input type="checkbox" id="cc-upper" ${c.upper ? 'checked' : ''}><span></span></span></label>`)}

        ${sec('pos', 'Posição na tela', `
          <div class="cc-pos-row">
            <div class="cc-pos-col"><span class="cc-lbl">Programa 16:9</span>${posGrid('posH', c.posH, '16 / 9')}</div>
            <div class="cc-pos-col"><span class="cc-lbl">Vertical 9:16</span>${posGrid('posV', c.posV, '9 / 16')}</div>
          </div>
          <p class="hint">Clique no ponto da tela onde a legenda deve ficar. Embaixo e em cima ela desvia sozinha do GC e do letreiro.</p>`)}

        ${sec('lang', 'Idioma e tradução', `
          <label class="field"><span>Idioma da fala</span><select class="input" id="cc-lang">${opt(LANGS, c.lang)}</select></label>
          <label class="field"><span>Traduzir para</span><select class="input" id="cc-target">${opt(TARGETS, c.target)}</select></label>
          <label class="field"><span>Modo da tradução</span><select class="input" id="cc-mode" ${c.target ? '' : 'disabled'}>${opt(MODES, c.mode)}</select></label>
          <label class="field cc-delay-row"><span>Delay da tradução</span><input type="range" id="cc-trdelay" min="0" max="1.5" step="0.05" value="${c.translationDelay}"><b id="cc-trdelay-v">${Number(c.translationDelay).toFixed(1)}s</b></label>
          <p class="hint">Tradução desligada por padrão. Quando ativada (Google Translate), o texto final é enviado para o serviço de tradução. Sem internet, a legenda original continua funcionando.</p>
          <label class="field"><span>Palavras do programa <small>(nomes, marcas, termos — ajuda a acertar a grafia)</small></span><input class="input" id="cc-prompt" maxlength="300" placeholder="Ex.: CastDeck, Miguel Kallemback, Flamengo" value="${esc(c.prompt)}"></label>`)}

        ${sec('rec', 'Reconhecimento', `
          <label class="field"><span>Modelo</span><select class="input" id="cc-model">${Object.entries(models).map(([k, m]) => `<option value="${k}" ${k === c.model ? 'selected' : ''}>${esc(m.label)}${m.ready ? ' ✓' : m.mb ? ` · ${m.mb} MB` : ''}</option>`).join('')}</select></label>
          <label class="field"><span>Mostrar quem fala</span><select class="input" id="cc-who">${opt([['off', 'Desligado (padrão)'], ['auto', 'Automático (2+ fontes)'], ['always', 'Sempre']], c.who)}</select></label>
          <label class="field" id="cc-whowhen-wrap"${c.who === 'off' ? ' hidden' : ''}><span>Quando rotular</span><select class="input" id="cc-whowhen">${opt([['both', 'Parcial e final'], ['final', 'Só no final'], ['partial', 'Só no parcial']], c.whoWhen)}</select></label>
          <p class="hint" id="cc-model-note"></p>
          <p class="hint">Apague modelos baixados em <b>Ajustes → Modelos</b>.</p>
          <p class="hint">Quem vai para a legenda: botão <b class="cc-chip">CC</b> em cada canal do painel <b>Áudio</b>. Por padrão, só as pessoas (microfones e convidados); mídias e tela ficam de fora para música não virar texto.</p>`)}
      </div>`;
    bind(p);
    libras?.mount?.(p.querySelector('#cc-libras-mount'));
    paintStatus();
    paintLast();
    paintLink();
    paintPreview();
    if (c.link) loadLink();
  }

  function bind(p) {
    const on = (id, ev, fn) => {
      const el = p.querySelector(id);
      if (el) el[ev] = fn;
    };
    on('#cc-engine', 'onchange', (e) => {
      const checked = e.target.checked;
      e.target.disabled = true;
      // Serializa ligar/desligar: o reconhecedor não pode receber start/stop
      // concorrentes quando o operador clica várias vezes rápido.
      enqueueEngine(async () => {
        await setCfg({ engine: checked });
        if (checked) {
          const ok = await startEngine();
          if (!ok) {
            await setCfg({ engine: false });
            e.target.checked = false;
          }
        } else {
          await stopEngine();
        }
      }).finally(() => {
        e.target.disabled = false;
        onAudioUi?.();
        paintStatus();
      });
    });
    on('#cc-retry', 'onclick', () => enqueueEngine(async () => { if (!cfg().engine) await setCfg({ engine: true }); await startEngine(); }).finally(paintStatus));
    on('#cc-fallback-whisper', 'onclick', () => enqueueEngine(async () => {
      await setCfg({ engine: true, model: 'equilibrado', modelPinned: true });
      const sel = $('#cc-model');
      if (sel) sel.value = 'equilibrado';
      await startEngine();
    }).finally(paintStatus));
    on('#cc-show', 'onchange', (e) => setCfg({ show: e.target.checked }));
    on('#cc-link', 'onchange', async (e) => {
      if (e.target.checked) linkRetryN = 0;
      await setCfg({ link: e.target.checked });
      render();
    });
    on('#cc-regen', 'onclick', () => loadLink(true).then(() => toast('Link novo gerado. O anterior parou de funcionar.', 'ok')));
    on('#cc-lang', 'onchange', (e) => setCfg({ lang: e.target.value, langPinned: true }, { restart: true }));
    on('#cc-target', 'onchange', (e) => {
      const target = e.target.value;
      const mode = target ? (cfg().mode === 'orig' ? 'both' : cfg().mode) : 'orig';
      setCfg({ target, mode }, { restart: true }).then(() => render());
    });
    on('#cc-mode', 'onchange', (e) => {
      const mode = cfg().target ? e.target.value : 'orig';
      setCfg({ mode }, { restart: true }).then(render);
    });
    on('#cc-model', 'onchange', (e) => setCfg({ model: e.target.value, modelPinned: true }, { restart: true }).then(paintStatus));
    on('#cc-who', 'onchange', (e) => { const w = e.target.value; cfg().who = w; $('#cc-whowhen-wrap')?.toggleAttribute('hidden', w === 'off'); saveStudio?.(); });
    on('#cc-whowhen', 'onchange', (e) => { cfg().whoWhen = e.target.value; saveStudio?.(); });
    on('#cc-trdelay', 'oninput', (e) => {
      const v = (+e.target.value).toFixed(1);
      const b = p.querySelector('#cc-trdelay-v');
      if (b) b.textContent = v + 's';
    });
    on('#cc-trdelay', 'onchange', (e) => setCfg({ translationDelay: +e.target.value }, { restart: true }));
    on('#cc-prompt', 'onchange', (e) => setCfg({ prompt: e.target.value.trim() }, { restart: true }));
    on('#cc-size', 'onchange', (e) => { setCfg({ size: e.target.value }); markCaptionCustom(); });
    on('#cc-lines', 'onchange', (e) => setCfg({ lines: +e.target.value }));
    on('#cc-bg', 'onchange', (e) => setCfg({ bg: +e.target.value }));
    on('#cc-appear', 'onchange', (e) => { setCfg({ appear: e.target.value }); render(); });
    on('#cc-delay', 'oninput', (e) => {
      const v = (+e.target.value).toFixed(1);
      const b = p.querySelector('#cc-delay-v');
      if (b) b.textContent = v + 's';
      setCfg({ delay: +e.target.value });
    });

    p.querySelectorAll('details.cc-acc').forEach((d) =>
      d.addEventListener('toggle', () => {
        const ids = [...p.querySelectorAll('details.cc-acc[open]')].map((x) => x.dataset.sec);
        try {
          localStorage.setItem('cd.cc.open.v2', JSON.stringify(ids));
        } catch {}
        openSecs.splice(0, openSecs.length, ...ids);
      })
    );
    p.querySelectorAll('.cc-posgrid').forEach((g) =>
      g.querySelectorAll('button').forEach((b) =>
        (b.onclick = () => {
          setCfg({ [g.dataset.pos]: { y: b.dataset.y, x: b.dataset.x } });
          g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        })
      )
    );
    p.querySelectorAll('[data-swatch]').forEach((box) => {
      const key = box.dataset.swatch;
      const pick = (v) => {
        setCfg({ [key]: v });
        markCaptionCustom();
        box.querySelectorAll('.cc-sw').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
        const inp = box.querySelector('input[type=color]');
        if (inp) inp.value = v;
        paintPreview();
      };
      box.querySelectorAll('.cc-sw').forEach((b) => (b.onclick = () => pick(b.dataset.v)));
      const inp = box.querySelector('input[type=color]');
      if (inp) inp.oninput = () => pick(inp.value);
    });
    on('#cc-wordms', 'oninput', (e) => {
      const v = e.target.value;
      const b = p.querySelector('#cc-wordms-v');
      if (b) b.textContent = v + ' ms';
      setCfg({ wordMs: +v });
    });
    on('#cc-upper', 'onchange', (e) => { setCfg({ upper: e.target.checked }); markCaptionCustom(); paintPreview(); });
  }

  // ---------- modelos baixados ----------
  async function renderModels(root = $('#panel-models')) {
    if (!root) return;
    const fmt = (n) => (!n ? 'não baixado' : n >= 1048576 ? `${(n / 1048576).toFixed(0)} MB` : `${(n / 1024).toFixed(0)} KB`);
    root.innerHTML = `<div class="cc-panel"><section class="cc-card"><h4>Modelos de legenda</h4><p class="hint">Os modelos ficam neste PC. Apague os que não usa para liberar espaço; a legenda baixa de novo quando precisar.</p><div class="row" style="justify-content:flex-end"><button class="btn sm ghost" id="cc-models-refresh">${icons.refresh || ''} Atualizar</button></div><div class="cc-models-list" id="cc-models-list"><p class="hint">Carregando…</p></div></section></div>`;
    const list = root.querySelector('#cc-models-list');
    const load = async () => {
      try {
        const r = await api('/caption/models');
        const models = r.models || [];
        list.innerHTML = models.map((m) => `<div class="cc-model-row" data-model-row="${esc(m.id)}"><div><strong>${esc(m.label)}</strong><small>${m.ready ? 'Baixado' : 'Não baixado'} · ${fmt(m.size)}${m.expectedMb ? ` de ~${m.expectedMb} MB` : ''}</small></div>${m.ready ? `<button class="btn sm danger" data-del-model="${esc(m.id)}" ${['running', 'starting', 'downloading'].includes(status.status) && status.cfg?.model === m.id ? 'disabled title="Desligue a legenda antes de apagar"' : ''}>${icons.trash || ''} Apagar</button>` : '<span class="badge">—</span>'}</div>`).join('') || '<p class="hint">Nenhum modelo encontrado.</p>';
        for (const b of list.querySelectorAll('[data-del-model]')) {
          b.onclick = async () => {
            const id = b.dataset.delModel;
            const m = models.find((x) => x.id === id);
            if (!m) return;
            const ok = window.__castdeckDialog?.confirm
              ? await window.__castdeckDialog.confirm(`Apagar o modelo “${m.label}”?\n\nEle será baixado de novo quando você ligar a legenda.`, { ok: 'Apagar', danger: true })
              : confirm(`Apagar o modelo “${m.label}”?\n\nEle será baixado de novo quando você ligar a legenda.`);
            if (!ok) return;
            b.disabled = true;
            try {
              await api('/caption/models/delete', { method: 'POST', body: { id } });
              toast('Modelo apagado.');
              await load();
            } catch (e) {
              toast(e.message, 'err');
              b.disabled = false;
            }
          };
        }
      } catch (e) {
        list.innerHTML = `<p class="hint">Não foi possível listar os modelos: ${esc(e.message)}</p>`;
      }
    };
    root.querySelector('#cc-models-refresh').onclick = load;
    load();
  }

  // ---------- início ----------
  async function init() {
    const mixer = getMixer();
    if (mixer) mixer.ccDefault = ccDefault;
    applyView();
    try {
      status = await api(`/caption?studio=${encodeURIComponent(studioId)}`);
    } catch {}
    // Legenda nunca inicia sozinha ao abrir o estúdio: o reconhecedor pode consumir CPU/RAM.
    // Mesmo que a última sessão tenha ficado ligada, exige uma ação explícita do operador.
    if (cfg().engine) {
      cfg().engine = false;
      saveStudio?.();
    }
    clearInterval(statusTick);
    statusTick = setInterval(async () => {
      if (!cfg().engine) return;
      if (status.status !== 'running') {
        try { status = await api(`/caption?studio=${encodeURIComponent(studioId)}`); } catch {}
      }
      paintStatus();
    }, 3000);
  }

  // atalho: mostrar/esconder a legenda na tela durante a live
  function toggleShow() {
    const c = cfg();
    if (!c.engine) return toast('Ligue a legenda na aba Legendas.', 'info');
    setCfg({ show: !c.show });
    toast(c.show ? 'Legenda na tela: visível' : 'Legenda na tela: escondida');
    const sw = $('#cc-show');
    if (sw) sw.checked = c.show;
  }

  async function setEngine(on) {
    const en = !!on;
    if (en === !!cfg().engine) return true;
    await setCfg({ engine: en });
    if (en) await startEngine();
    else await stopEngine();
    return true;
  }

  function setShow(on) {
    const show = !!on;
    setCfg({ show });
    const sw = $('#cc-show');
    if (sw) sw.checked = show;
    return true;
  }

  return { init, render, renderModels, toggleShow, setEngine, setShow, isOn: () => cfg().engine, isShow: () => !!(cfg().engine && cfg().show) };
}

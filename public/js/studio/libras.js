// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Libras Automática: consome as frases da Legenda ao vivo (ou teste manual), converte
// para Glosa PT-BR via /api/libras/translate (VLibras oficial + dicionário local 22.498 sinais)
// e dirige o personagem 3D (Ícaro / Hosana / Guga) direto no Compositor (PGM / 9:16 / Gravação / Saída).

const DEFAULTS = {
  on: false,
  showOverlay: true,
  showVertical: true,
  provider: 'vlibras', // 'vlibras' | 'handtalk'
  handtalkToken: '',
  avatar: 'icaro', // 'icaro' | 'hosana' | 'guga'
  speed: 1.85,
  speedPinned: false,
  pos: 'br', // legado ('br' | 'bl' | 'tr' | 'tl')
  posX: 100, // 0..100% horizontal (16:9)
  posY: 100, // 0..100% vertical (16:9)
  size: 24, // % da largura no 16:9 (12..48)
  posVX: 100, // 0..100% horizontal (9:16)
  posVY: 88, // 0..100% vertical (9:16)
  sizeV: 32, // % da largura no 9:16 (14..60)
  bgMode: 'card', // 'card' | 'chroma'
  bgColor: '#0e172b',
  translateMode: 'auto', // 'auto' | 'local'
};

const AVATARS = [
  ['icaro', 'Ícaro'],
  ['hosana', 'Hosana'],
  ['guga', 'Guga'],
];

const POS_ANCHORS = [
  [0, 0, 'em cima, à esquerda'], [50, 0, 'em cima, no centro'], [100, 0, 'em cima, à direita'],
  [0, 50, 'no meio, à esquerda'], [50, 50, 'no meio, no centro'], [100, 50, 'no meio, à direita'],
  [0, 100, 'embaixo, à esquerda'], [50, 100, 'embaixo, no centro'], [100, 100, 'embaixo, à direita'],
];

export function createLibras({ S, comp, $, esc, toast, api, saveStudio }) {
  const cfg = () => {
    const saved = S.brand?.libras || {};
    const c = (S.brand.libras = { ...DEFAULTS, ...saved });
    if (!saved.speedPinned && saved.speed === 1.25) c.speed = DEFAULTS.speed;
    if (!('posX' in saved) && saved.pos) {
      c.posX = saved.pos.endsWith('l') ? 0 : 100;
      c.posY = saved.pos.startsWith('t') ? 0 : 100;
    }
    return c;
  };

  const view = {
    active: false,
    ready: false,
    loaded: false,
    progress: 0,
    error: '',
    sourceCanvas: null,
    pos: 'br',
    posX: 100,
    posY: 100,
    size: 24,
    showVertical: true,
    posVX: 100,
    posVY: 88,
    sizeV: 32,
    bgMode: 'card',
    bgColor: '#0e172b',
    avatar: 'icaro',
    gloss: '',
    lastText: '',
    source: '',
    stateText: 'Desligada',
  };
  comp.libras = view;

  let hostBox = null;
  let frameEl = null;
  let previewCanvas = null;
  let previewTimer = null;
  let mountEl = null;
  let lastSentenceFed = '';
  let handtalkWin = null;
  let msgBound = false;
  let editTarget = '16:9'; // '16:9' | '9:16'
  let streamSentCount = 0;
  let streamLastWords = [];
  let streamTailTimer = null;
  let streamGen = 0;
  let feedQueue = Promise.resolve();
  const COMPOUND_HEADS = new Set(['bom', 'boa', 'bem', 'ao', 'por', 'em', 'tudo', 'com', 'muito', 'ate', 'sem', 'cada', 'sao', 'ou']);
  const normTok = (w) => {
    const clean = String(w || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return clean || String(w || '').toLowerCase();
  };

  function syncView() {
    const c = cfg();
    const clamp = (v, min, max, d) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
    };
    view.pos = c.pos || 'br';
    view.posX = clamp(c.posX, -25, 125, 100);
    view.posY = clamp(c.posY, -25, 125, 100);
    view.size = clamp(c.size, 12, 48, 24);
    view.showVertical = c.showVertical !== false;
    view.posVX = clamp(c.posVX, -25, 125, 100);
    view.posVY = clamp(c.posVY, -25, 125, 92);
    view.sizeV = clamp(c.sizeV, 14, 60, 32);
    view.bgMode = c.bgMode === 'chroma' ? 'chroma' : 'card';
    view.bgColor = c.bgColor || '#0e172b';
    view.avatar = c.avatar || 'icaro';
    view.active = !!(c.on && c.showOverlay && c.provider === 'vlibras');
    try {
      view.sourceCanvas = frameEl?.contentWindow?.__librasPlayer?.getCanvas?.() || null;
    } catch {
      view.sourceCanvas = null;
    }
    paintStatus();
  }

  function ensureMsgListener() {
    if (msgBound) return;
    msgBound = true;
    window.addEventListener('message', (ev) => {
      if (ev.origin !== location.origin || ev.data?.type !== 'castdeck_libras') return;
      const { event, data } = ev.data;
      if (event === 'progress') {
        view.progress = data?.progress ?? view.progress;
        view.stateText = `Carregando intérprete 3D… ${view.progress}%`;
      } else if (event === 'loaded') {
        view.loaded = true;
        view.stateText = 'Preparando avatar…';
      } else if (event === 'ready') {
        view.loaded = true;
        view.ready = true;
        view.error = '';
        view.progress = 100;
        view.stateText = `Pronto · ${AVATARS.find((a) => a[0] === cfg().avatar)?.[1] || 'Ícaro'}`;
      } else if (event === 'playing') {
        view.stateText = `Sinalizando: ${data?.gloss || view.gloss || '…'}`;
      } else if (event === 'idle') {
        view.stateText = `Pronto · ${AVATARS.find((a) => a[0] === cfg().avatar)?.[1] || 'Ícaro'}`;
      } else if (event === 'error') {
        view.error = data?.message || 'Erro no player 3D';
        view.stateText = view.error;
      }
      syncView();
    });
  }

  function mountPlayer() {
    const c = cfg();
    if (!c.on || c.provider !== 'vlibras') {
      unmountPlayer();
      return;
    }
    ensureMsgListener();
    // Aquece o dicionário oficial (22.498 sinais) no servidor ao ligar
    api('/libras/dict/warm', { method: 'POST' }).catch(() => {});

    if (frameEl) {
      syncView();
      return;
    }
    hostBox = document.createElement('div');
    hostBox.id = 'cd-libras-host';
    // Mantém dimensões reais e opacity mínima p/ Chrome renderizar o WebGL sem congelar o loop
    hostBox.style.cssText = 'position:fixed;right:2px;bottom:2px;width:270px;height:360px;opacity:0.002;pointer-events:none;z-index:-1;overflow:hidden;';
    frameEl = document.createElement('iframe');
    frameEl.src = `/libras/player?avatar=${encodeURIComponent(c.avatar)}&speed=${encodeURIComponent(c.speed)}`;
    frameEl.title = 'Intérprete Libras 3D';
    frameEl.style.cssText = 'width:100%;height:100%;border:0;background:transparent;';
    hostBox.appendChild(frameEl);
    document.body.appendChild(hostBox);
    view.stateText = 'Iniciando motor 3D do VLibras…';
    syncView();

    clearInterval(previewTimer);
    previewTimer = setInterval(tickPreview, 50);
  }

  function unmountPlayer() {
    clearInterval(previewTimer);
    previewTimer = null;
    try { frameEl?.contentWindow?.__librasPlayer?.stop?.(); } catch {}
    if (hostBox) {
      hostBox.remove();
      hostBox = null;
    }
    frameEl = null;
    view.ready = false;
    view.loaded = false;
    view.progress = 0;
    view.sourceCanvas = null;
    view.active = false;
    view.stateText = cfg().on ? 'Modo HandTalk ativo' : 'Desligada';
    paintStatus();
  }

  function tickPreview() {
    const c = cfg();
    if (!c.on) return;
    try {
      const cvs = frameEl?.contentWindow?.__librasPlayer?.getCanvas?.();
      if (cvs && cvs !== view.sourceCanvas) {
        view.sourceCanvas = cvs;
        view.active = !!(c.on && c.showOverlay && c.provider === 'vlibras');
      }
      if (previewCanvas && cvs && cvs.width > 0 && cvs.height > 0) {
        const pctx = previewCanvas.getContext('2d');
        pctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
        if (c.bgMode === 'card') {
          pctx.fillStyle = c.bgColor || '#0e172b';
          pctx.fillRect(0, 0, previewCanvas.width, previewCanvas.height);
        }
        const drawSrc = comp?._librasKeyCvs || cvs;
        pctx.drawImage(drawSrc, 0, 0, previewCanvas.width, previewCanvas.height);
      }
    } catch {}
  }

  function sendPlayerCmd(cmd, payload) {
    try {
      frameEl?.contentWindow?.postMessage({ type: 'castdeck_libras_cmd', cmd, payload }, location.origin);
    } catch {}
  }

  function dispatchGloss(gloss, displayText, source) {
    view.gloss = gloss;
    view.source = source || 'local';
    if (displayText) view.lastText = displayText;
    paintGloss();
    if (frameEl) {
      const apiPlayer = frameEl.contentWindow?.__librasPlayer;
      if (apiPlayer?.playGloss) apiPlayer.playGloss(gloss);
      else sendPlayerCmd('play', { gloss });
    }
  }

  function enqueueChunk(chunkText, { mode = 'local', displayText = '' } = {}) {
    const c = cfg();
    const clean = String(chunkText || '').trim();
    if (!c.on || !clean) return Promise.resolve(null);
    if (c.provider === 'handtalk') {
      view.lastText = displayText || clean;
      try {
        handtalkWin?.postMessage({ type: 'castdeck_handtalk_text', text: clean }, location.origin);
      } catch {}
      paintGloss();
      return Promise.resolve(null);
    }
    const task = feedQueue.then(async () => {
      try {
        const res = await api('/libras/translate', {
          method: 'POST',
          body: { text: clean, mode },
        });
        if (res?.gloss) {
          dispatchGloss(res.gloss, displayText || clean, res.source);
          return res;
        }
      } catch (e) {
        console.warn('[libras] tradução falhou:', e?.message || e);
      }
      return null;
    });
    feedQueue = task.catch(() => null);
    return task;
  }

  function feedPartial(text, _meta = {}) {
    const c = cfg();
    const clean = String(text || '').trim();
    if (!c.on || !clean) return;
    clearTimeout(streamTailTimer);
    streamTailTimer = null;
    const gen = ++streamGen;
    const words = clean.split(/\s+/).filter(Boolean);
    if (!words.length) return;
    view.lastText = clean;
    paintGloss();

    // Alinha cursor pelo maior prefixo comum para não perder nem pular palavras se o ASR revisar o meio da frase
    if (streamSentCount > words.length) {
      streamSentCount = 0;
    } else if (streamSentCount > 0) {
      let match = 0;
      while (
        match < streamSentCount &&
        match < words.length &&
        streamLastWords[match] &&
        normTok(words[match]) === normTok(streamLastWords[match])
      ) {
        match += 1;
      }
      streamSentCount = match;
    }

    const lastWord = words[words.length - 1] || '';
    const endsPunct = /[.,!?;:]$/.test(lastWord);
    // Mantém a última palavra em aberto caso ainda esteja sendo formada, salvo pontuação ou pausa
    let stableEnd = endsPunct ? words.length : Math.max(streamSentCount, words.length - 1);
    // Evita partir expressões compostas na fronteira do bloco (ex.: "ao | vivo", "bom | dia", "bem | vindo")
    if (!endsPunct && stableEnd > streamSentCount) {
      const boundaryWord = normTok(words[stableEnd - 1]);
      if (COMPOUND_HEADS.has(boundaryWord)) {
        stableEnd -= 1;
      }
    }
    const pendingCount = stableEnd - streamSentCount;
    let p = null;
    if (pendingCount >= 2 || (endsPunct && pendingCount >= 1)) {
      const chunk = words.slice(streamSentCount, stableEnd).join(' ');
      streamSentCount = stableEnd;
      streamLastWords = words;
      p = enqueueChunk(chunk, { mode: 'local', displayText: clean });
    } else {
      streamLastWords = words;
    }

    // Se houver uma micro-pausa (>240 ms após o último bloco) sem novas palavras, despacha a palavra final
    const armTailTimer = () => {
      if (gen !== streamGen || !cfg().on || streamSentCount >= streamLastWords.length) return;
      clearTimeout(streamTailTimer);
      streamTailTimer = setTimeout(() => {
        streamTailTimer = null;
        if (gen !== streamGen || !cfg().on || streamSentCount >= streamLastWords.length) return;
        const tail = streamLastWords.slice(streamSentCount).join(' ');
        streamSentCount = streamLastWords.length;
        if (tail) enqueueChunk(tail, { mode: 'local', displayText: streamLastWords.join(' ') });
      }, 240);
    };
    if (streamSentCount < words.length) {
      if (p) p.finally(armTailTimer);
      else armTailTimer();
    }
    return p;
  }

  async function feed(text, meta = {}) {
    const c = cfg();
    const clean = String(text || '').trim();
    if (!c.on || !clean) return null;
    clearTimeout(streamTailTimer);
    streamTailTimer = null;
    streamGen += 1;
    if (!meta.test && !meta.force && clean === lastSentenceFed && streamSentCount === 0) return null;
    lastSentenceFed = clean;
    view.lastText = clean;

    const finalWords = clean.split(/\s+/).filter(Boolean);
    let skip = 0;
    if (!meta.test && streamSentCount > 0 && streamLastWords.length) {
      while (skip < streamSentCount && skip < finalWords.length && normTok(finalWords[skip]) === normTok(streamLastWords[skip])) {
        skip++;
      }
    }
    const rest = finalWords.slice(skip).join(' ').trim();
    streamSentCount = 0;
    streamLastWords = [];

    if (!rest) {
      // Todo o texto da frase já foi sinalizado ao vivo via parciais; aguarda último bloco na fila
      await feedQueue;
      paintGloss();
      return { gloss: view.gloss, source: 'stream-partial', skipped: true };
    }
    return enqueueChunk(rest, { mode: skip > 0 ? 'local' : (c.translateMode || 'auto'), displayText: clean });
  }

  async function setCfg(patch) {
    const prev = { ...cfg() };
    const next = Object.assign(cfg(), patch);
    saveStudio?.();

    if ('on' in patch || 'provider' in patch) {
      if (next.on && next.provider === 'vlibras') mountPlayer();
      else if (!next.on || next.provider !== 'vlibras') unmountPlayer();
    }
    if ('avatar' in patch && prev.avatar !== next.avatar) sendPlayerCmd('avatar', { avatar: next.avatar });
    if ('speed' in patch) sendPlayerCmd('speed', { speed: Number(next.speed) || 1.85 });
    syncView();
  }

  async function toggle(on) {
    const next = on === undefined ? !cfg().on : !!on;
    await setCfg({ on: next });
    render();
    toast?.(next ? 'Libras Automática ligada.' : 'Libras Automática desligada.');
    return next;
  }

  function paintStatus() {
    if (!mountEl) return;
    const st = mountEl.querySelector('#lb-status');
    if (st) {
      const c = cfg();
      const cls = !c.on ? '' : view.error ? 'err' : view.ready ? 'ok' : 'wait';
      st.className = 'cc-status ' + cls;
      const span = st.querySelector('span');
      if (span) span.textContent = c.on ? view.stateText : 'Desligada (0 MB usados)';
    }
    const sw = mountEl.querySelector('#lb-on');
    if (sw && sw.checked !== cfg().on) sw.checked = cfg().on;
  }

  function paintGloss() {
    if (!mountEl) return;
    const gEl = mountEl.querySelector('#lb-gloss');
    if (!gEl) return;
    if (!view.lastText && !view.gloss) {
      gEl.innerHTML = '<div class="cc-empty">As frases da legenda aparecerão traduzidas em Glosa aqui.</div>';
      return;
    }
    gEl.innerHTML = `
      <div class="cc-line">${esc(view.lastText)}</div>
      <div class="cc-line lb-gl"><b>GLOSA</b> ${esc(view.gloss || '…')}</div>
    `;
  }

  function openHandTalkWindow() {
    const tok = String(cfg().handtalkToken || '').trim();
    if (!tok) return toast?.('Informe seu token comercial HandTalk primeiro.', 'err');
    handtalkWin = window.open(`/libras/handtalk?token=${encodeURIComponent(tok)}`, 'castdeck-handtalk', 'width=480,height=640');
  }

  function mount(container) {
    mountEl = container;
    if (container) render();
  }

  function render() {
    const box = mountEl;
    if (!box) return;
    const c = cfg();
    const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const posGrid = (target, cx, cy, ar) =>
      `<div class="cc-posgrid lb-posgrid" data-lb-grid="${target}" style="aspect-ratio:${ar}">${POS_ANCHORS.map(([ax, ay, lbl]) => {
        const on = Math.abs(cx - ax) <= 15 && Math.abs(cy - ay) <= 15;
        return `<button type="button" class="${on ? 'on' : ''}" data-x="${ax}" data-y="${ay}" title="Libras ${lbl}" aria-label="Libras ${lbl}"><i></i></button>`;
      }).join('')}</div>`;
    const isVert = editTarget === '9:16';
    const curSize = isVert ? (c.sizeV ?? 32) : (c.size ?? 24);
    const curX = isVert ? (c.posVX ?? 100) : (c.posX ?? 100);
    const curY = isVert ? (c.posVY ?? 88) : (c.posY ?? 100);
    const minSz = isVert ? 14 : 12;
    const maxSz = isVert ? 60 : 48;

    box.innerHTML = `
      <details class="cc-card cc-acc lb-card" data-sec="libras" ${c.on ? 'open' : ''}>
        <summary>
          <h4>Libras Automática</h4>
          <span class="lb-pill ${c.on ? 'on' : ''}">${c.on ? 'ATIVA' : 'OPCIONAL'}</span>
        </summary>
        <div class="cc-acc-body">
          <label class="check cc-master">
            <span><strong>Intérprete de Libras na tela</strong><small>Traduz a legenda ao vivo para Língua Brasileira de Sinais</small></span>
            <span class="switch"><input type="checkbox" id="lb-on" ${c.on ? 'checked' : ''}><span></span></span>
          </label>
          <div class="cc-status" id="lb-status"><i></i><span></span></div>
          <label class="check">
            <span>Mostrar intérprete no programa (PGM e 9:16)</span>
            <span class="switch"><input type="checkbox" id="lb-overlay" ${c.showOverlay ? 'checked' : ''}><span></span></span>
          </label>
          <label class="check">
            <span>Mostrar também na saída Vertical 9:16</span>
            <span class="switch"><input type="checkbox" id="lb-vertical" ${c.showVertical !== false ? 'checked' : ''}><span></span></span>
          </label>

          <div class="lb-test-row">
            <input class="input" id="lb-test-inp" maxlength="240" placeholder="Testar uma frase em Libras…">
            <button type="button" class="btn sm primary" id="lb-test-btn">Sinalizar</button>
          </div>

          <div class="lb-preview-wrap" ${c.on && c.provider === 'vlibras' ? '' : 'hidden'}>
            <canvas id="lb-mini-cvs" width="135" height="180"></canvas>
            <div class="lb-gloss" id="lb-gloss"></div>
          </div>

          <label class="field"><span>Motor de Libras</span>
            <select class="input" id="lb-provider">
              ${opt([['vlibras', 'VLibras (Gratuito · Gov.BR / Sem token)'], ['handtalk', 'HandTalk (Requer token comercial)']], c.provider)}
            </select>
          </label>

          <div id="lb-ht-box" ${c.provider === 'handtalk' ? '' : 'hidden'} class="lb-ht-box">
            <label class="field"><span>Token HandTalk</span>
              <input class="input" id="lb-ht-token" type="password" placeholder="Cole seu token HandTalk" value="${esc(c.handtalkToken || '')}">
            </label>
            <button type="button" class="btn sm" id="lb-ht-open">Abrir janela HandTalk</button>
          </div>

          <div id="lb-vl-opts" ${c.provider === 'vlibras' ? '' : 'hidden'}>
            <div class="lb-avatars" role="group" aria-label="Personagem de Libras">
              ${AVATARS.map(([id, label]) => `<button type="button" class="btn sm ${c.avatar === id ? 'primary' : ''}" data-lb-avatar="${id}">${label}</button>`).join('')}
            </div>
            <div class="cc-grid">
              <label class="field"><span>Estilo</span><select class="input" id="lb-bgmode">${opt([['card', 'Janela acessível (moldura)'], ['chroma', 'Recorte transparente']], c.bgMode)}</select></label>
              <label class="field"><span>Tradução</span><select class="input" id="lb-trmode">${opt([['auto', 'Automática (VLibras + Local)'], ['local', '100% Local (Instantânea)']], c.translateMode)}</select></label>
            </div>

            <div class="lb-pos-box">
              <div class="lb-target-tabs" role="group" aria-label="Saída para ajustar">
                <button type="button" class="btn sm ${!isVert ? 'primary' : ''}" data-lb-target="16:9">Programa 16:9</button>
                <button type="button" class="btn sm ${isVert ? 'primary' : ''}" data-lb-target="9:16">Vertical 9:16</button>
              </div>
              <div class="cc-pos-row">
                <div class="cc-pos-col"><span class="cc-lbl">Programa 16:9</span>${posGrid('16:9', c.posX ?? 100, c.posY ?? 100, '16 / 9')}</div>
                <div class="cc-pos-col"><span class="cc-lbl">Vertical 9:16</span>${posGrid('9:16', c.posVX ?? 100, c.posVY ?? 88, '9 / 16')}</div>
              </div>
              <div class="lb-sliders">
                <label class="field lb-sl-field"><span class="lb-sl-head"><span>Tamanho (${isVert ? '9:16' : '16:9'})</span><b id="lb-size-v">${Math.round(curSize)}%</b></span><input type="range" id="lb-size-rng" min="${minSz}" max="${maxSz}" step="1" value="${curSize}"></label>
                <label class="field lb-sl-field"><span class="lb-sl-head"><span>Posição horizontal (X)</span><b id="lb-posx-v">${Math.round(curX)}%</b></span><input type="range" id="lb-posx" min="-25" max="125" step="1" value="${curX}"></label>
                <label class="field lb-sl-field"><span class="lb-sl-head"><span>Posição vertical (Y)</span><b id="lb-posy-v">${Math.round(curY)}%</b></span><input type="range" id="lb-posy" min="-25" max="125" step="1" value="${curY}"></label>
              </div>
            </div>

            <label class="field lb-sl-field"><span class="lb-sl-head"><span>Velocidade dos sinais</span><b id="lb-speed-v">${Number(c.speed).toFixed(2)}×</b></span><input type="range" id="lb-speed" min="0.9" max="2.5" step="0.05" value="${c.speed}"></label>
          </div>
        </div>
      </details>
    `;

    previewCanvas = box.querySelector('#lb-mini-cvs');
    paintStatus();
    paintGloss();

    const onEl = (sel, ev, fn) => { const el = box.querySelector(sel); if (el) el[ev] = fn; };
    onEl('#lb-on', 'onchange', (e) => setCfg({ on: e.target.checked }).then(() => render()));
    onEl('#lb-overlay', 'onchange', (e) => setCfg({ showOverlay: e.target.checked }));
    onEl('#lb-vertical', 'onchange', (e) => setCfg({ showVertical: e.target.checked }));
    onEl('#lb-provider', 'onchange', (e) => setCfg({ provider: e.target.value }).then(() => render()));
    onEl('#lb-ht-token', 'onchange', (e) => setCfg({ handtalkToken: e.target.value.trim() }));
    onEl('#lb-ht-open', 'onclick', openHandTalkWindow);
    onEl('#lb-bgmode', 'onchange', (e) => setCfg({ bgMode: e.target.value }));
    onEl('#lb-trmode', 'onchange', (e) => setCfg({ translateMode: e.target.value }));

    const refreshGridSelection = (gridEl, gx, gy) => {
      gridEl?.querySelectorAll('button').forEach((b) => {
        const bx = Number(b.dataset.x), by = Number(b.dataset.y);
        b.classList.toggle('on', Math.abs(gx - bx) <= 15 && Math.abs(gy - by) <= 15);
      });
    };

    box.querySelectorAll('[data-lb-target]').forEach((b) => {
      b.onclick = () => {
        editTarget = b.dataset.lbTarget === '9:16' ? '9:16' : '16:9';
        render();
      };
    });

    box.querySelectorAll('[data-lb-grid]').forEach((g) => {
      const target = g.dataset.lbGrid;
      g.querySelectorAll('button').forEach((b) => {
        b.onclick = () => {
          const nx = Number(b.dataset.x), ny = Number(b.dataset.y);
          editTarget = target;
          if (target === '9:16') {
            setCfg({ posVX: nx, posVY: ny });
          } else {
            const legacy = (ny < 50 ? 't' : 'b') + (nx < 50 ? 'l' : 'r');
            setCfg({ posX: nx, posY: ny, pos: legacy });
          }
          render();
        };
      });
    });

    onEl('#lb-size-rng', 'oninput', (e) => {
      const v = Number(e.target.value);
      const lbl = box.querySelector('#lb-size-v');
      if (lbl) lbl.textContent = Math.round(v) + '%';
      setCfg(editTarget === '9:16' ? { sizeV: v } : { size: v });
    });
    onEl('#lb-posx', 'oninput', (e) => {
      const v = Number(e.target.value);
      const lbl = box.querySelector('#lb-posx-v');
      if (lbl) lbl.textContent = Math.round(v) + '%';
      const curCfg = cfg();
      if (editTarget === '9:16') {
        setCfg({ posVX: v });
        refreshGridSelection(box.querySelector('[data-lb-grid="9:16"]'), v, curCfg.posVY ?? 88);
      } else {
        const legacy = ((curCfg.posY ?? 100) < 50 ? 't' : 'b') + (v < 50 ? 'l' : 'r');
        setCfg({ posX: v, pos: legacy });
        refreshGridSelection(box.querySelector('[data-lb-grid="16:9"]'), v, curCfg.posY ?? 100);
      }
    });
    onEl('#lb-posy', 'oninput', (e) => {
      const v = Number(e.target.value);
      const lbl = box.querySelector('#lb-posy-v');
      if (lbl) lbl.textContent = Math.round(v) + '%';
      const curCfg = cfg();
      if (editTarget === '9:16') {
        setCfg({ posVY: v });
        refreshGridSelection(box.querySelector('[data-lb-grid="9:16"]'), curCfg.posVX ?? 100, v);
      } else {
        const legacy = (v < 50 ? 't' : 'b') + ((curCfg.posX ?? 100) < 50 ? 'l' : 'r');
        setCfg({ posY: v, pos: legacy });
        refreshGridSelection(box.querySelector('[data-lb-grid="16:9"]'), curCfg.posX ?? 100, v);
      }
    });

    onEl('#lb-speed', 'oninput', (e) => {
      const v = Number(e.target.value);
      const b = box.querySelector('#lb-speed-v');
      if (b) b.textContent = v.toFixed(2) + '×';
      setCfg({ speed: v, speedPinned: true });
    });
    box.querySelectorAll('[data-lb-avatar]').forEach((b) => {
      b.onclick = () => {
        setCfg({ avatar: b.dataset.lbAvatar });
        box.querySelectorAll('[data-lb-avatar]').forEach((x) => x.classList.toggle('primary', x === b));
      };
    });

    const runTest = async () => {
      const inp = box.querySelector('#lb-test-inp');
      const phrase = (inp?.value || '').trim() || 'Olá, bem-vindos à transmissão ao vivo!';
      if (inp && !inp.value.trim()) inp.value = phrase;
      if (!cfg().on) {
        await setCfg({ on: true });
        render();
      }
      lastSentenceFed = '';
      await feed(phrase, { test: true });
    };
    onEl('#lb-test-btn', 'onclick', runTest);
    const tInp = box.querySelector('#lb-test-inp');
    if (tInp) tInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); runTest(); } };
  }

  function init() {
    syncView();
    if (cfg().on && cfg().provider === 'vlibras') mountPlayer();
  }

  return {
    init,
    mount,
    render,
    feed,
    feedPartial,
    toggle,
    setCfg,
    isOn: () => !!cfg().on,
    isActive: () => !!(cfg().on && cfg().showOverlay),
    state: () => view,
  };
}

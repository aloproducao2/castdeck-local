// SPDX-License-Identifier: AGPL-3.0-or-later
// Modo Cenário Virtual 3D — Interface intuitiva em 3 passos:
//   1) Cenário (4 miniaturas reais + upload de fundo + baixar modelo PNG 1672×941 / JSON)
//   2) Apresentador (Exemplo / Webcam / CastDeck + recorte IA Longpipe 1-clique + Chroma Verde)
//   3) Telão e Marca (Arte / Img/Vídeo / CastDeck + título, nome e logo na bancada)
'use strict';

(function () {
  const LP_SDK = '/vendor/longpipe/dist/index.js';
  const LP_WEIGHTS = '/vendor/longpipe/models/v0.0.5/';

  let setsMod = null;
  let hostImg = null;
  let arenaImg = null;
  let loadingPromise = null;
  let active = false;
  let panelEl = null;
  let activeStep = 1;

  // Mídia local do usuário (playlist do telão, playlist da janela atrás do cenário PNG / screenQuad, fundo completo, logo na bancada, webcam)
  let screenMedia = null;
  let screenPlaylist = []; // [{ id, name, el, url, isVid }]
  let playlistSeq = 1;
  let playlistIdx = -1;
  let playlistTimer = 0;
  let windowBgMedia = null, windowBgUrl = '';
  let windowPlaylist = []; // [{ id, name, el, url, isVid }]
  let winPlaylistSeq = 1;
  let winPlaylistIdx = -1;
  let winPlaylistTimer = 0;
  let customBgMedia = null, customBgUrl = '';
  let customSpec = null; // coordenadas importadas via Guia JSON (screenQuad, windowQuad, deskCurveY, deskLogo, hostCenterX)
  let brandImg = null, brandUrl = '';
  let webcamStream = null, webcamVideo = null;

  // Motor Longpipe IA HD (alpha nativo transparente, sem chroma intermediário → recorte de cabelo impecável!)
  let lpMod = null, lpPip = null, lpCanvas = null, lpClonedStream = null, lpActiveKey = '', lpStarting = false, lpStatus = 'idle', lpBackend = '';

  const state = {
    theme: 4, // 4=sport, 5=central, 6=rio, 7=loft
    camIdx: 0, // 0=Geral, 1=Aberta, 2=Apresentador, 3=Telão
    curCam: null,
    anim: null,
    driftOn: true,
    orbit: 0,
    zoomPct: 100,
    camPanX: 0,
    camPanY: 0,
    transDur: 900,
    brand: 'CAST',
    line: '',
    title: '',
    subtitle: '',
    color: '#7c5cff',
    hostSource: 'sample', // sample | webcam | castdeck
    hostId: '',
    cutout: 'longpipe', // longpipe | chroma | none
    chromaTol: 52,
    hostX: 0,
    hostY: 0,
    hostScale: 100,
    hostMirror: false,
    showHost: true,
    screenSource: 'slate', // slate | upload | castdeck
    screenId: 'pgm',
    deskOn: true,
    drawArOnTop: false,
    screenFullscreen: false, // Corta o vídeo/imagem do telão direto para tela cheia 1280×720
    screenFit: 'cover', // cover | contain | stretch
    screenMuted: true,
    screenVol: 80,
    screenLoop: true,
    playlistAuto: true,
    playlistLoop: true,
    playlistImgSec: 8,
    winQuadMode: 'window', // window (janela vazada do cenário) | full | screenQuad | windowQuad
    winFit: 'cover', // cover | contain | stretch
    winMuted: true,
    winVol: 80,
    winLoop: true,
    winAuto: true,
    winPlLoop: true,
    winImgSec: 8,
  };

  let hostCv = null, hostCtx = null;
  let slateCv = null, slateCtx = null, slateKey = '';
  let screenCv = null, screenCtx = null;
  let winCv = null, winCtx = null;
  let prevSourceLabel = '';
  let vsCanvas = null, vsCtx = null; // Canvas dedicado 1280×720 opaco da fonte "ar:virtual" (zero tracking!)
  let rafId = 0;
  let lastTimeUiAt = 0;

  async function ensureLoaded() {
    if (setsMod && hostImg?.naturalWidth) return;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      setsMod = await import('/ar-studio/virtual/sets.js');
      await setsMod.loadSets();
      hostImg = new Image();
      hostImg.src = '/ar-studio/virtual/host.png';
      await hostImg.decode();
      arenaImg = new Image();
      arenaImg.src = '/ar-studio/arena.png';
      await arenaImg.decode().catch(() => {});
      state.curCam = setsMod.shot(state.theme, state.camIdx);
      state.curCamNorm = setsMod.shotNorm ? setsMod.shotNorm(state.theme, state.camIdx) : { zoom: 1.098, cx: 0.529, cy: 0.457, theme: state.theme };
    })();
    return loadingPromise;
  }

  function getHostWin() {
    try { if (window.opener && !window.opener.closed && window.opener.__castdeck?.castAr) return window.opener; } catch {}
    try { if (window.parent && window.parent !== window && window.parent.__castdeck?.castAr) return window.parent; } catch {}
    return null;
  }
  const getCastDeckDrawable = (id) => getHostWin()?.__castdeck?.castAr?.getDrawableForId?.(id) || null;
  const getCastDeckInputs = () => (getHostWin()?.__castdeck?.castAr?.listInputs?.() || []).filter((o) => o.id !== 'demo');

  function releaseMedia(obj, url) {
    if (obj && obj.tagName === 'VIDEO') { try { obj.pause(); obj.srcObject?.getTracks?.().forEach((t) => t.stop()); obj.srcObject = null; obj.removeAttribute('src'); obj.load(); } catch {} }
    if (url) try { URL.revokeObjectURL(url); } catch {}
  }

  async function loadLocalMedia(file) {
    const url = URL.createObjectURL(file);
    const isVid = /^video\//i.test(file.type);
    const el = isVid ? document.createElement('video') : new Image();
    try {
      if (isVid) { el.muted = true; el.loop = true; el.playsInline = true; el.src = url; await el.play(); }
      else { el.src = url; await el.decode(); }
      return { el, url, isVid };
    } catch (e) { releaseMedia(el, url); throw e; }
  }

  // ---------- Remoção de fundo IA com Longpipe (100% offline via /vendor/longpipe/) ----------
  function setLpStatus(status, text) {
    lpStatus = status;
    const el = panelEl?.querySelector('#vs-cut-status');
    if (el) { el.textContent = text; el.dataset.state = status; }
  }

  function stopLongpipe() {
    try { lpPip?.destroy?.(); } catch {}
    lpPip = null;
    if (lpClonedStream) { try { lpClonedStream.getTracks().forEach((t) => t.stop()); } catch {} lpClonedStream = null; }
    lpCanvas = null;
    lpActiveKey = '';
    lpStarting = false;
    lpBackend = '';
  }

  function resolveCastDeckStream(id) {
    const hw = getHostWin();
    const s = hw?.__castdeck?.S?.sources?.get?.(id);
    const el = getCastDeckDrawable(id);
    const ms = (s?.stream instanceof MediaStream && s.stream.getVideoTracks().length ? s.stream : null)
      || (s?.el?.srcObject instanceof MediaStream && s.el.srcObject.getVideoTracks().length ? s.el.srcObject : null)
      || (el?.srcObject instanceof MediaStream && el.srcObject.getVideoTracks().length ? el.srcObject : null);
    if (ms) return { stream: ms.clone(), el };
    if (el && typeof el.captureStream === 'function') {
      try {
        const cap = el.captureStream(30);
        if (cap?.getVideoTracks?.().length) return { stream: cap, el };
      } catch {}
    }
    return { stream: null, el };
  }

  async function ensureLongpipe(sourceKey, sourceEl) {
    if (state.cutout !== 'longpipe' || state.hostSource === 'sample') return null;
    if (lpActiveKey === sourceKey && (lpCanvas || lpStarting)) return lpCanvas;

    stopLongpipe();
    lpActiveKey = sourceKey;
    lpStarting = true;

    let stream = null;
    if (sourceKey.startsWith('castdeck:')) {
      const id = sourceKey.slice(9);
      const r = resolveCastDeckStream(id);
      stream = r.stream;
    } else if (sourceEl?.srcObject instanceof MediaStream && sourceEl.srcObject.getVideoTracks().length) {
      stream = sourceEl.srcObject.clone();
    } else if (sourceEl && typeof sourceEl.captureStream === 'function') {
      try { stream = sourceEl.captureStream(30); } catch {}
    }

    if (!stream) {
      lpStarting = false;
      setLpStatus('warn', 'Fonte sem vídeo ao vivo — usando imagem normal.');
      return null;
    }
    lpClonedStream = stream;
    setLpStatus('loading', 'Carregando IA Longpipe HD (cabelo fino)…');
    try {
      if (!lpMod) lpMod = await import(LP_SDK);
      if (lpActiveKey !== sourceKey) { stream.getTracks().forEach((t) => t.stop()); return null; }
      const pip = new lpMod.EffectsPipeline(stream, {
        preset: 'small',
        model: 'longpipe',
        backend: 'auto',
        adaptive: false,
        audio: 'drop',
        outputResolution: { w: 1280, h: 720 },
        // Longpipe só aceita 'none', 'blur', { color }, { image } ou { video }.
        // Usamos verde digital puro #00ff00 (uniforme, sem sombra) + chroma HD fino p/ recorte de cabelo sem 404.
        background: { color: '#00ff00' },
        touchup: false,
        reframe: false,
        weightsBaseUrl: LP_WEIGHTS,
        onError: (e) => {
          if (lpPip !== pip) return;
          setLpStatus('err', `Longpipe: ${e?.message || e?.type || 'erro'}`);
        },
      });
      lpPip = pip;
      const info = await Promise.race([
        pip.ready,
        new Promise((_, rej) => setTimeout(() => rej(Error('Tempo esgotado.')), 25000)),
      ]);
      if (lpPip !== pip) return null;
      lpBackend = info?.backend || 'none';
      if (lpBackend === 'none') {
        setLpStatus('err', 'Sem WebGPU/WebGL2 neste PC. Use Chroma Verde.');
        stopLongpipe();
        return null;
      }
      const cv = document.createElement('canvas');
      cv.width = 1280; cv.height = 720;
      if (typeof pip.attachPreview === 'function') {
        await pip.attachPreview(cv);
        if (typeof pip.setPreview === 'function') await pip.setPreview({ background: { color: '#00ff00' }, fps: 30 });
        lpCanvas = cv;
      } else {
        // Fallback raro se a versão do SDK não tiver attachPreview
        const vid = document.createElement('video');
        vid.muted = true; vid.playsInline = true; vid.autoplay = true; vid.srcObject = pip.stream;
        await vid.play().catch(() => {});
        lpCanvas = vid;
      }
      lpStarting = false;
      setLpStatus('ok', `Recorte IA HD ativo (${lpBackend.toUpperCase()})`);
      return lpCanvas;
    } catch (err) {
      if (lpActiveKey === sourceKey) {
        setLpStatus('err', `IA indisponível: ${err?.message || err}`);
        stopLongpipe();
      }
    }
    return null;
  }

  async function startWebcam() {
    if (webcamStream && webcamVideo?.readyState >= 2) return webcamVideo;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Webcam exige HTTPS ou localhost.');
      const st = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.autoplay = true; v.srcObject = st;
      await v.play();
      webcamStream = st; webcamVideo = v;
      return v;
    } catch (e) {
      setLpStatus('err', 'Não foi possível abrir a webcam: ' + (e.message || e.name));
      return null;
    }
  }

  function stopWebcam() {
    if (webcamStream) { webcamStream.getTracks().forEach((t) => t.stop()); webcamStream = null; }
    if (webcamVideo) { try { webcamVideo.pause(); webcamVideo.srcObject = null; } catch {} webcamVideo = null; }
  }

  // Recorte rápido para chroma verde (também usado para remover o fundo #00ff00 limpo do Longpipe!)
  // Cache inteligente: só reprocessa pixels quando o quadro de vídeo muda (ou a cada ~33ms),
  // mantendo o movimento de câmera virtual em 60 fps suaves sem travamentos!
  let lastKeyAt = 0, lastKeyTime = -1, lastKeySrc = null, lastKeyW = 0, lastKeyTol = -1;
  function keyGreenToAlpha(srcEl, w, h, tol, tight = false) {
    if (!hostCv) { hostCv = document.createElement('canvas'); hostCtx = hostCv.getContext('2d', { willReadFrequently: true }); }
    const sw = srcEl.videoWidth || srcEl.naturalWidth || srcEl.width || 0;
    const sh = srcEl.videoHeight || srcEl.naturalHeight || srcEl.height || 0;
    if (!sw || !sh) return null;
    const now = performance.now();
    const vt = srcEl instanceof HTMLVideoElement ? srcEl.currentTime : -1;
    const sameVid = srcEl === lastKeySrc && vt >= 0 && Math.abs(vt - lastKeyTime) < 0.004 && lastKeyW === w && lastKeyTol === tol;
    const tooSoon = srcEl === lastKeySrc && vt < 0 && now - lastKeyAt < 32 && lastKeyW === w && lastKeyTol === tol;
    if ((sameVid || tooSoon) && hostCv.width === w && hostCv.height === h) return hostCv;
    lastKeyAt = now; lastKeyTime = vt; lastKeySrc = srcEl; lastKeyW = w; lastKeyTol = tol;
    if (hostCv.width !== w || hostCv.height !== h) { hostCv.width = w; hostCv.height = h; }
    hostCtx.clearRect(0, 0, w, h);
    hostCtx.drawImage(srcEl, 0, 0, w, h);
    const fr = hostCtx.getImageData(0, 0, w, h);
    const d = fr.data;
    const softness = tight ? 18 : 26;
    const cutoff = tight ? 68 : tol;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const peak = r > b ? r : b;
      const diff = g - peak;
      if (diff > cutoff) {
        const a = Math.min(1, (diff - cutoff) / softness);
        d[i + 3] = 255 * (1 - a);
        d[i + 1] = g - diff * a * 0.92;
      } else if (diff > cutoff - 14) {
        // Despill suave nas bordas do cabelo/ombro
        d[i + 1] = Math.min(g, peak + (g - peak) * 0.35);
      }
    }
    hostCtx.putImageData(fr, 0, 0);
    return hostCv;
  }

  function drawFitCover(ctx, src, w, h, fit = 'cover', fillBg = true) {
    const sw = src.videoWidth || src.naturalWidth || src.width || 0;
    const sh = src.videoHeight || src.naturalHeight || src.height || 0;
    if (!sw || !sh) return false;
    const mode = fit === true ? 'cover' : fit === false ? 'contain' : (fit === 'stretch' || fit === 'contain' ? fit : 'cover');
    if (fillBg) {
      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, w, h);
    }
    if (mode === 'stretch') {
      ctx.drawImage(src, 0, 0, w, h);
      return true;
    }
    const f = mode === 'cover' ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
    ctx.drawImage(src, (w - sw * f) / 2, (h - sh * f) / 2, sw * f, sh * f);
    return true;
  }

  function fmtMmSs(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const s = Math.floor(sec);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function syncMediaTimeUi(now) {
    if (now - lastTimeUiAt < 250) return;
    lastTimeUiAt = now;
    const stEl = panelEl?.querySelector('#vs-vid-time');
    if (stEl) {
      stEl.textContent = (screenMedia instanceof HTMLVideoElement)
        ? `${fmtMmSs(screenMedia.currentTime)} / ${fmtMmSs(screenMedia.duration)}`
        : '--:--';
    }
    const spBtn = panelEl?.querySelector('#vs-vid-play');
    if (spBtn && screenMedia instanceof HTMLVideoElement) {
      const lbl = screenMedia.paused ? '▶ Reproduzir' : '⏸ Pausar';
      if (spBtn.textContent !== lbl) spBtn.textContent = lbl;
    }
    const wtEl = panelEl?.querySelector('#vs-win-time');
    if (wtEl) {
      wtEl.textContent = (windowBgMedia instanceof HTMLVideoElement)
        ? `${fmtMmSs(windowBgMedia.currentTime)} / ${fmtMmSs(windowBgMedia.duration)}`
        : '--:--';
    }
    const wpBtn = panelEl?.querySelector('#vs-win-play');
    if (wpBtn && windowBgMedia instanceof HTMLVideoElement) {
      const lbl = windowBgMedia.paused ? '▶ Reproduzir' : '⏸ Pausar';
      if (wpBtn.textContent !== lbl) wpBtn.textContent = lbl;
    }
  }

  // ---------- Playlist da janela transparente / screenQuad (independente do telão) ----------
  function clearWinPlaylistTimer() {
    if (winPlaylistTimer) { clearTimeout(winPlaylistTimer); winPlaylistTimer = 0; }
  }

  function scheduleWinPlaylistImage() {
    clearWinPlaylistTimer();
    const cur = windowPlaylist[winPlaylistIdx];
    if (!cur || cur.isVid || !state.winAuto || windowPlaylist.length <= 1) return;
    winPlaylistTimer = setTimeout(() => advanceWinPlaylist(1), Math.max(2, state.winImgSec) * 1000);
  }

  function syncWinVideoLoop() {
    const cur = windowPlaylist[winPlaylistIdx];
    if (!cur || !cur.isVid) return;
    cur.el.loop = state.winLoop && (!state.winAuto || windowPlaylist.length <= 1);
  }

  function renderWinPlaylist() {
    const box = panelEl?.querySelector('#vs-win-pl-list');
    const clearBtn = panelEl?.querySelector('#vs-win-clear');
    const countEl = panelEl?.querySelector('#vs-win-pl-count');
    if (clearBtn) clearBtn.hidden = windowPlaylist.length === 0;
    if (countEl) countEl.textContent = windowPlaylist.length ? `${winPlaylistIdx + 1}/${windowPlaylist.length}` : '0/0';
    if (!box) return;
    if (!windowPlaylist.length) {
      box.innerHTML = '<div class="vs-pl-empty">Nenhum arquivo na janela.</div>';
      return;
    }
    box.innerHTML = windowPlaylist.map((it, i) => `
      <div class="vs-pl-item${i === winPlaylistIdx ? ' active' : ''}" data-wpl-play="${i}">
        <span class="vs-pl-ico">${it.isVid ? '🎬' : '🖼️'}</span>
        <span class="vs-pl-name" title="${String(it.name).replace(/"/g, '&quot;')}">${String(it.name).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</span>
        <button type="button" data-wpl-up="${i}" title="Subir"${i === 0 ? ' disabled' : ''}>↑</button>
        <button type="button" data-wpl-dn="${i}" title="Descer"${i === windowPlaylist.length - 1 ? ' disabled' : ''}>↓</button>
        <button type="button" data-wpl-rm="${i}" title="Remover">✕</button>
      </div>
    `).join('');
    box.querySelectorAll('[data-wpl-play]').forEach((row) => {
      row.onclick = (e) => { if (e.target.closest('button')) return; playWinPlaylistIndex(Number(row.dataset.wplPlay)); };
    });
    box.querySelectorAll('[data-wpl-up]').forEach((btn) => { btn.onclick = () => moveWinPlaylistItem(Number(btn.dataset.wplUp), -1); });
    box.querySelectorAll('[data-wpl-dn]').forEach((btn) => { btn.onclick = () => moveWinPlaylistItem(Number(btn.dataset.wplDn), 1); });
    box.querySelectorAll('[data-wpl-rm]').forEach((btn) => { btn.onclick = () => removeWinPlaylistItem(Number(btn.dataset.wplRm)); });
  }

  function playWinPlaylistIndex(idx) {
    clearWinPlaylistTimer();
    if (!windowPlaylist.length) {
      windowBgMedia = null; windowBgUrl = ''; winPlaylistIdx = -1;
      renderWinPlaylist();
      return;
    }
    const target = ((idx % windowPlaylist.length) + windowPlaylist.length) % windowPlaylist.length;
    const prev = windowPlaylist[winPlaylistIdx];
    if (prev && prev.isVid && prev !== windowPlaylist[target]) { try { prev.el.pause(); } catch {} }
    winPlaylistIdx = target;
    const item = windowPlaylist[winPlaylistIdx];
    windowBgMedia = item.el;
    windowBgUrl = '';
    if (item.isVid) {
      item.el.muted = !!state.winMuted;
      item.el.volume = Math.max(0, Math.min(1, state.winVol / 100));
      syncWinVideoLoop();
      item.el.onended = () => { if (state.winAuto && windowPlaylist.length > 1) advanceWinPlaylist(1); };
      try { item.el.currentTime = 0; } catch {}
      item.el.play().catch(() => {});
    } else {
      scheduleWinPlaylistImage();
    }
    renderWinPlaylist();
  }

  function advanceWinPlaylist(step = 1) {
    if (!windowPlaylist.length) return;
    let next = winPlaylistIdx + step;
    if (next >= windowPlaylist.length) { if (!state.winPlLoop) return; next = 0; }
    else if (next < 0) next = state.winPlLoop ? windowPlaylist.length - 1 : 0;
    playWinPlaylistIndex(next);
  }

  function moveWinPlaylistItem(idx, dir) {
    const to = idx + dir;
    if (to < 0 || to >= windowPlaylist.length) return;
    const [item] = windowPlaylist.splice(idx, 1);
    windowPlaylist.splice(to, 0, item);
    if (winPlaylistIdx === idx) winPlaylistIdx = to;
    else if (winPlaylistIdx === to) winPlaylistIdx = idx;
    renderWinPlaylist();
  }

  function removeWinPlaylistItem(idx) {
    const [item] = windowPlaylist.splice(idx, 1);
    if (item) {
      if (item.el === windowBgMedia) windowBgMedia = null;
      if (!item.shared) releaseMedia(item.el, item.url);
    }
    if (!windowPlaylist.length) { clearWinPlaylistTimer(); winPlaylistIdx = -1; windowBgMedia = null; renderWinPlaylist(); return; }
    if (idx === winPlaylistIdx) playWinPlaylistIndex(Math.min(idx, windowPlaylist.length - 1));
    else { if (idx < winPlaylistIdx) winPlaylistIdx -= 1; syncWinVideoLoop(); renderWinPlaylist(); }
  }

  function clearWinPlaylist() {
    clearWinPlaylistTimer();
    windowPlaylist.forEach((it) => { if (!it.shared) releaseMedia(it.el, it.url); });
    windowPlaylist = [];
    windowBgMedia = null; windowBgUrl = ''; winPlaylistIdx = -1;
    renderWinPlaylist();
  }

  async function addWindowPlaylistFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => /^(image|video)\//i.test(f.type));
    if (!files.length) return 0;
    let added = 0;
    const wasEmpty = windowPlaylist.length === 0;
    for (const f of files) {
      try {
        const res = await loadLocalMedia(f);
        if (res.isVid) {
          res.el.pause();
          res.el.muted = !!state.winMuted;
          res.el.volume = Math.max(0, Math.min(1, state.winVol / 100));
        }
        windowPlaylist.push({ id: winPlaylistSeq++, name: f.name || (res.isVid ? 'Vídeo' : 'Imagem'), el: res.el, url: res.url, isVid: res.isVid, shared: false });
        added++;
      } catch {}
    }
    if (added > 0) {
      if (wasEmpty) playWinPlaylistIndex(0);
      else {
        syncWinVideoLoop();
        if (!windowPlaylist[winPlaylistIdx]?.isVid) scheduleWinPlaylistImage();
        renderWinPlaylist();
      }
      window.toast?.(added === 1 ? 'Arquivo adicionado à janela!' : `${added} arquivos adicionados à janela!`);
      setTimeout(renderShotThumbs, 80);
    }
    return added;
  }

  function copyScreenPlaylistToWindow() {
    if (!screenPlaylist.length) { window.toast?.('Adicione arquivos na playlist do Telão (aba Playout) primeiro.'); return 0; }
    clearWinPlaylist();
    for (const it of screenPlaylist) {
      windowPlaylist.push({ id: winPlaylistSeq++, name: it.name, el: it.el, url: it.url, isVid: it.isVid, shared: true });
    }
    playWinPlaylistIndex(Math.max(0, playlistIdx));
    window.toast?.('Lista do telão vinculada à janela!');
    return windowPlaylist.length;
  }

  function validQuad(q) {
    return Array.isArray(q) && q.length === 4 && q.every((pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])));
  }

  function applyCustomSpec(raw) {
    if (!raw || typeof raw !== 'object') return false;
    const spec = {};
    if (validQuad(raw.screenQuad)) spec.screenQuad = raw.screenQuad.map(([x, y]) => [Number(x), Number(y)]);
    if (validQuad(raw.windowQuad)) spec.windowQuad = raw.windowQuad.map(([x, y]) => [Number(x), Number(y)]);
    if (Array.isArray(raw.deskCurveY) && raw.deskCurveY.length === 4) spec.deskCurveY = raw.deskCurveY.map(Number);
    if (Array.isArray(raw.deskLogo) && raw.deskLogo.length === 3) spec.deskLogo = raw.deskLogo.map(Number);
    if (Number.isFinite(Number(raw.hostCenterX))) spec.hostCenterX = Number(raw.hostCenterX);
    if (raw.brand) { state.brand = String(raw.brand).slice(0, 16); const b = panelEl?.querySelector('#vs-brand'); if (b) b.value = state.brand; }
    if (raw.title) { state.title = String(raw.title).slice(0, 22); const t = panelEl?.querySelector('#vs-title'); if (t) t.value = state.title; }
    if (raw.subtitle) { state.subtitle = String(raw.subtitle).slice(0, 22); const st = panelEl?.querySelector('#vs-sub'); if (st) st.value = state.subtitle; }
    if (typeof raw.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(raw.color)) state.color = raw.color;
    customSpec = Object.keys(spec).length ? spec : null;
    if (customSpec?.windowQuad) state.winQuadMode = 'windowQuad';
    else if (customSpec?.screenQuad && state.winQuadMode === 'full') state.winQuadMode = 'screenQuad';
    const wm = panelEl?.querySelector('#vs-win-quad-mode');
    if (wm) wm.value = state.winQuadMode;
    setTimeout(renderShotThumbs, 60);
    return !!customSpec;
  }

  function effectiveSet(baseSet) {
    if (!customSpec) return baseSet;
    return {
      ...baseSet,
      quad: customSpec.screenQuad || baseSet.quad,
      windowQuad: customSpec.windowQuad || baseSet.windowQuad || null,
      desk: customSpec.deskCurveY || baseSet.desk,
      logo: customSpec.deskLogo || baseSet.logo,
      host: customSpec.hostCenterX ?? baseSet.host,
    };
  }

  function activeWindowQuad(s) {
    if (state.winQuadMode === 'windowQuad') return s.windowQuad || s.quad;
    if (state.winQuadMode === 'screenQuad') return s.quad;
    return null;
  }

  // ---------- Playlist do telão (vídeos e imagens com avanço automático) ----------
  function clearPlaylistTimer() {
    if (playlistTimer) { clearTimeout(playlistTimer); playlistTimer = 0; }
  }

  function schedulePlaylistImage() {
    clearPlaylistTimer();
    const cur = screenPlaylist[playlistIdx];
    if (!cur || cur.isVid || !state.playlistAuto || screenPlaylist.length <= 1) return;
    playlistTimer = setTimeout(() => advancePlaylist(1), Math.max(2, state.playlistImgSec) * 1000);
  }

  function syncVideoLoop() {
    const cur = screenPlaylist[playlistIdx];
    if (!cur || !cur.isVid) return;
    // Se a playlist tem mais de 1 item e auto-avanço está ligado, deixa o vídeo disparar `ended`
    cur.el.loop = state.screenLoop && (!state.playlistAuto || screenPlaylist.length <= 1);
  }

  function renderPlaylist() {
    const box = panelEl?.querySelector('#vs-pl-list');
    const clearBtn = panelEl?.querySelector('#vs-scr-clear');
    const countEl = panelEl?.querySelector('#vs-pl-count');
    if (clearBtn) clearBtn.hidden = screenPlaylist.length === 0;
    if (countEl) countEl.textContent = screenPlaylist.length ? `${playlistIdx + 1}/${screenPlaylist.length}` : '0/0';
    syncSummaryUi();
    if (!box) return;
    if (!screenPlaylist.length) {
      box.innerHTML = '<div class="vs-pl-empty">Nenhum arquivo na playlist.</div>';
      return;
    }
    box.innerHTML = screenPlaylist.map((it, i) => `
      <div class="vs-pl-item${i === playlistIdx ? ' active' : ''}" data-pl-play="${i}">
        <span class="vs-pl-ico">${it.isVid ? '🎬' : '🖼️'}</span>
        <span class="vs-pl-name" title="${String(it.name).replace(/"/g, '&quot;')}">${String(it.name).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</span>
        <button type="button" data-pl-up="${i}" title="Subir"${i === 0 ? ' disabled' : ''}>↑</button>
        <button type="button" data-pl-dn="${i}" title="Descer"${i === screenPlaylist.length - 1 ? ' disabled' : ''}>↓</button>
        <button type="button" data-pl-rm="${i}" title="Remover">✕</button>
      </div>
    `).join('');
    box.querySelectorAll('[data-pl-play]').forEach((row) => {
      row.onclick = (e) => { if (e.target.closest('button')) return; playPlaylistIndex(Number(row.dataset.plPlay)); };
    });
    box.querySelectorAll('[data-pl-up]').forEach((btn) => {
      btn.onclick = () => movePlaylistItem(Number(btn.dataset.plUp), -1);
    });
    box.querySelectorAll('[data-pl-dn]').forEach((btn) => {
      btn.onclick = () => movePlaylistItem(Number(btn.dataset.plDn), 1);
    });
    box.querySelectorAll('[data-pl-rm]').forEach((btn) => {
      btn.onclick = () => removePlaylistItem(Number(btn.dataset.plRm));
    });
  }

  function playPlaylistIndex(idx) {
    clearPlaylistTimer();
    if (!screenPlaylist.length) {
      screenMedia = null;
      playlistIdx = -1;
      renderPlaylist();
      return;
    }
    const target = ((idx % screenPlaylist.length) + screenPlaylist.length) % screenPlaylist.length;
    const prev = screenPlaylist[playlistIdx];
    if (prev && prev.isVid && prev !== screenPlaylist[target]) {
      try { prev.el.pause(); } catch {}
    }
    playlistIdx = target;
    const item = screenPlaylist[playlistIdx];
    screenMedia = item.el;
    if (item.isVid) {
      item.el.muted = !!state.screenMuted;
      item.el.volume = Math.max(0, Math.min(1, state.screenVol / 100));
      syncVideoLoop();
      item.el.onended = () => { if (state.playlistAuto && screenPlaylist.length > 1) advancePlaylist(1); };
      try { item.el.currentTime = 0; } catch {}
      item.el.play().catch(() => {});
      const playBtn = panelEl?.querySelector('#vs-vid-play');
      if (playBtn) playBtn.textContent = '⏸ Pausar';
    } else {
      schedulePlaylistImage();
    }
    renderPlaylist();
  }

  function advancePlaylist(step = 1) {
    if (!screenPlaylist.length) return;
    let next = playlistIdx + step;
    if (next >= screenPlaylist.length) {
      if (!state.playlistLoop) return;
      next = 0;
    } else if (next < 0) {
      next = state.playlistLoop ? screenPlaylist.length - 1 : 0;
    }
    playPlaylistIndex(next);
  }

  function movePlaylistItem(idx, dir) {
    const to = idx + dir;
    if (to < 0 || to >= screenPlaylist.length) return;
    const [item] = screenPlaylist.splice(idx, 1);
    screenPlaylist.splice(to, 0, item);
    if (playlistIdx === idx) playlistIdx = to;
    else if (playlistIdx === to) playlistIdx = idx;
    renderPlaylist();
  }

  function removePlaylistItem(idx) {
    const [item] = screenPlaylist.splice(idx, 1);
    if (item) {
      if (item.el === screenMedia) screenMedia = null;
      const usedInWin = windowPlaylist.some((w) => w.el === item.el);
      if (usedInWin) {
        windowPlaylist = windowPlaylist.filter((w) => w.el !== item.el);
        if (windowBgMedia === item.el) { windowBgMedia = null; winPlaylistIdx = Math.min(winPlaylistIdx, windowPlaylist.length - 1); }
        renderWinPlaylist();
      }
      releaseMedia(item.el, item.url);
    }
    if (!screenPlaylist.length) {
      clearPlaylistTimer();
      playlistIdx = -1;
      screenMedia = null;
      renderPlaylist();
      return;
    }
    if (idx === playlistIdx) playPlaylistIndex(Math.min(idx, screenPlaylist.length - 1));
    else {
      if (idx < playlistIdx) playlistIdx -= 1;
      syncVideoLoop();
      renderPlaylist();
    }
  }

  function clearPlaylist() {
    clearPlaylistTimer();
    const sharedEls = new Set(windowPlaylist.filter((w) => w.shared).map((w) => w.el));
    if (sharedEls.size) {
      windowPlaylist = windowPlaylist.filter((w) => !w.shared);
      if (sharedEls.has(windowBgMedia)) { windowBgMedia = null; winPlaylistIdx = windowPlaylist.length ? 0 : -1; }
      renderWinPlaylist();
    }
    screenPlaylist.forEach((it) => releaseMedia(it.el, it.url));
    screenPlaylist = [];
    screenMedia = null;
    playlistIdx = -1;
    renderPlaylist();
  }

  async function addPlaylistFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => /^(image|video)\//i.test(f.type));
    if (!files.length) return 0;
    let added = 0;
    const wasEmpty = screenPlaylist.length === 0;
    for (const f of files) {
      try {
        const res = await loadLocalMedia(f);
        if (res.isVid) {
          res.el.pause();
          res.el.muted = !!state.screenMuted;
          res.el.volume = Math.max(0, Math.min(1, state.screenVol / 100));
        }
        screenPlaylist.push({ id: playlistSeq++, name: f.name || (res.isVid ? 'Vídeo' : 'Imagem'), el: res.el, url: res.url, isVid: res.isVid });
        added++;
      } catch {}
    }
    if (added > 0) {
      if (wasEmpty) playPlaylistIndex(0);
      else {
        syncVideoLoop();
        if (!screenPlaylist[playlistIdx]?.isVid) schedulePlaylistImage();
        renderPlaylist();
      }
      window.toast?.(added === 1 ? 'Arquivo adicionado à playlist do telão!' : `${added} arquivos adicionados à playlist do telão!`);
    }
    return added;
  }

  function getSlateCanvas(s) {
    const key = [s.id, state.brand, state.line, state.title, state.subtitle, state.color].join('|');
    if (slateCv && key === slateKey) return slateCv;
    if (!slateCv) { slateCv = document.createElement('canvas'); slateCv.width = 1080; slateCv.height = 620; slateCtx = slateCv.getContext('2d'); }
    slateKey = key;
    setsMod.slate(slateCtx, { brand: state.brand, line: state.line, title: state.title, subtitle: state.subtitle, color: state.color }, s, { arena: arenaImg || s.im });
    return slateCv;
  }

  // ---------- Template PNG 1672×941 para baixar e criar seu próprio cenário ----------
  function downloadStudioTemplate() {
    const W = 1672, H = 941;
    const s = setsMod?.sets?.[state.theme - 4] || setsMod?.sets?.[0];
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    // Fundo escuro com grade guia
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0f172a'); g.addColorStop(1, '#090d16');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,.06)'; c.lineWidth = 1;
    for (let x = 0; x < W; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    for (let y = 0; y < H; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    // Área do telão
    const q = s?.quad || [[934, 241], [1582, 232], [1581, 561], [934, 556]];
    c.save();
    c.beginPath(); q.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
    c.fillStyle = 'rgba(0,209,255,.16)'; c.fill();
    c.setLineDash([12, 8]); c.lineWidth = 4; c.strokeStyle = '#00d1ff'; c.stroke();
    c.restore();
    c.fillStyle = '#e0faff'; c.font = 'bold 34px Inter,Arial,sans-serif'; c.textAlign = 'center';
    c.fillText('ÁREA DO TELÃO (16:9)', (q[0][0] + q[1][0]) / 2, (q[0][1] + q[3][1]) / 2 - 12);
    c.font = '20px Inter,Arial,sans-serif'; c.fillStyle = '#7de8ff';
    c.fillText('A mídia enviada ou sinal ao vivo encaixa aqui', (q[0][0] + q[1][0]) / 2, (q[0][1] + q[3][1]) / 2 + 24);
    // Área do apresentador
    const hx = s?.host || 439;
    c.save();
    c.strokeStyle = '#7c5cff'; c.lineWidth = 4; c.setLineDash([10, 8]);
    c.beginPath(); c.ellipse(hx, 300, 120, 155, 0, 0, Math.PI * 2); c.stroke();
    c.fillStyle = 'rgba(124,92,255,.16)'; c.fill();
    c.restore();
    c.fillStyle = '#e4ddff'; c.font = 'bold 28px Inter,Arial,sans-serif';
    c.fillText('APRESENTADOR', hx, 290);
    c.font = '18px Inter,Arial,sans-serif'; c.fillStyle = '#c4b5fd';
    c.fillText('Câmera com IA Longpipe', hx, 322);
    // Curva da bancada
    const dk = s?.desk || [586, 553, 552, 582];
    c.save();
    c.beginPath(); c.moveTo(0, dk[0]); c.bezierCurveTo(83, dk[1], 825, dk[2], 953, dk[3]); c.lineTo(W, dk[3] + 20); c.lineTo(W, H); c.lineTo(0, H); c.closePath();
    c.fillStyle = 'rgba(23,190,128,.18)'; c.fill();
    c.lineWidth = 4; c.strokeStyle = '#17be80'; c.stroke();
    c.restore();
    c.fillStyle = '#bbf7d0'; c.font = 'bold 30px Inter,Arial,sans-serif';
    c.fillText('BANCADA (FRENTE DO APRESENTADOR)', 480, 670);
    // Local da logo
    const lg = s?.logo || [438, 737, -0.02];
    c.save(); c.translate(lg[0], lg[1]); c.rotate(lg[2]);
    c.strokeStyle = '#fbbf24'; c.lineWidth = 3; c.strokeRect(-210, -42, 420, 84);
    c.fillStyle = '#fde68a'; c.font = 'bold 24px Inter,Arial,sans-serif'; c.fillText('LOGO DA BANCADA (420×84)', 0, 8);
    c.restore();
    // Cabeçalho
    c.fillStyle = '#fff'; c.font = 'bold 32px Inter,Arial,sans-serif'; c.textAlign = 'left';
    c.fillText('CastDeck · Modelo de Cenário Virtual (1672 × 941 px)', 44, 58);
    c.fillStyle = '#94a3b8'; c.font = '20px Inter,Arial,sans-serif';
    c.fillText('Edite no Photoshop, Canva ou IA mantendo estas posições. Exporte em PNG/JPG e envie em "Enviar meu cenário".', 44, 92);

    cv.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'CastDeck-Modelo-Cenario-Virtual-1672x941.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      window.toast?.('Modelo PNG 1672×941 baixado!');
    }, 'image/png');
  }

  function downloadStudioJson() {
    const s = setsMod?.sets?.[state.theme - 4] || setsMod?.sets?.[0];
    const spec = {
      schema: 'castdeck-virtual-set-1',
      resolution: { width: 1672, height: 941 },
      id: 'meu-cenario',
      label: 'Meu Cenário',
      brand: state.brand,
      title: state.title || s?.name || 'MEU PROGRAMA',
      subtitle: state.subtitle || s?.suffix || 'AO VIVO',
      color: state.color,
      screenQuad: customSpec?.screenQuad || s?.quad || [[934, 241], [1582, 232], [1581, 561], [934, 556]],
      windowQuad: customSpec?.windowQuad || s?.windowQuad || null,
      deskCurveY: customSpec?.deskCurveY || s?.desk || [586, 553, 552, 582],
      deskLogo: customSpec?.deskLogo || s?.logo || [438, 737, -0.02],
      hostCenterX: customSpec?.hostCenterX ?? s?.host ?? 439,
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' }));
    a.download = 'CastDeck-Cenario-Virtual-Config.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- Motor de câmera suave (interpolação perceptual log-zoom + quintic smootherstep + drift real) ----------
  const smootherstep = (u) => u * u * u * (u * (u * 6 - 15) + 10);
  const clampNormCam = (n) => {
    const z = Math.max(1, Math.min(3.8, n.zoom || 1));
    const b = 0.5 / z;
    return { zoom: z, cx: Math.max(b, Math.min(1 - b, n.cx)), cy: Math.max(b, Math.min(1 - b, n.cy)), theme: n.theme };
  };

  const CAM_NAMES = ['Geral', 'Aberta', 'Apresentador', 'Telão'];
  const CUSTOM_SHOTS_KEY = 'castar.vs.customShots.v1';
  let customShots = {};
  try { customShots = JSON.parse(localStorage.getItem(CUSTOM_SHOTS_KEY) || '{}') || {}; } catch { customShots = {}; }
  let dragMode = false;
  let dragInfo = null;

  function shotKey(theme = state.theme, camIdx = state.camIdx) {
    return `${theme}:${camIdx}`;
  }
  function saveCustomShots() {
    try { localStorage.setItem(CUSTOM_SHOTS_KEY, JSON.stringify(customShots)); } catch {}
  }
  function loadCamOffsets(theme = state.theme, camIdx = state.camIdx) {
    const saved = customShots[shotKey(theme, camIdx)];
    if (saved && typeof saved === 'object') {
      state.zoomPct = Math.max(80, Math.min(180, Number(saved.zoomPct) || 100));
      state.camPanX = Math.max(-45, Math.min(45, Number(saved.panX) || 0));
      state.camPanY = Math.max(-35, Math.min(35, Number(saved.panY) || 0));
    } else {
      state.zoomPct = 100;
      state.camPanX = 0;
      state.camPanY = 0;
    }
  }
  function syncCamSlidersUi() {
    if (!panelEl) return;
    const z = panelEl.querySelector('#vs-zoom'), zo = panelEl.querySelector('#vs-zoom-o');
    const px = panelEl.querySelector('#vs-panx'), pxo = panelEl.querySelector('#vs-panx-o');
    const py = panelEl.querySelector('#vs-pany'), pyo = panelEl.querySelector('#vs-pany-o');
    const lbl = panelEl.querySelector('#vs-cam-active-lbl');
    if (z) z.value = String(Math.round(state.zoomPct));
    if (zo) zo.textContent = `${Math.round(state.zoomPct)}%`;
    if (px) px.value = String(Math.round(state.camPanX));
    if (pxo) pxo.textContent = String(Math.round(state.camPanX));
    if (py) py.value = String(Math.round(state.camPanY));
    if (pyo) pyo.textContent = String(Math.round(state.camPanY));
    if (lbl) lbl.textContent = `Câmera ${state.camIdx + 1} · ${CAM_NAMES[state.camIdx] || 'Plano'}${customShots[shotKey()] ? ' (editada)' : ''}`;
  }
  function syncSummaryUi() {
    if (!panelEl) return;
    const sDesk = panelEl.querySelector('#vs-sum-desk');
    const sScr = panelEl.querySelector('#vs-sum-scr');
    const sCut = panelEl.querySelector('#vs-sum-cut');
    if (sDesk) sDesk.textContent = state.deskOn ? 'Bancada ON' : 'Bancada OFF';
    if (sScr) sScr.textContent = state.screenSource === 'upload' ? `Playlist (${screenPlaylist.length})` : state.screenSource === 'castdeck' ? 'CastDeck' : 'Arte';
    if (sCut) sCut.textContent = state.cutout === 'longpipe' ? 'IA Longpipe' : state.cutout === 'chroma' ? 'Chroma' : 'Original';
    // Toggle visibility of contextual Telão sections
    const slateSec = panelEl.querySelector('#vs-slate-sec');
    const upSec = panelEl.querySelector('#vs-scr-up-row');
    const idRow = panelEl.querySelector('#vs-scr-id-row');
    const audBox = panelEl.querySelector('#vs-audio-box');
    if (slateSec) slateSec.hidden = state.screenSource !== 'slate';
    if (upSec) upSec.hidden = state.screenSource !== 'upload';
    if (idRow) idRow.hidden = state.screenSource !== 'castdeck';
    if (audBox) audBox.hidden = state.screenSource !== 'upload';
  }
  function setDragMode(on) {
    dragMode = !!on;
    document.getElementById('stage')?.classList.toggle('cd-editing', dragMode);
    const b1 = panelEl?.querySelector('#vs-drag-toggle');
    const b2 = panelEl?.querySelector('#vs-drag-toggle-cam');
    for (const b of [b1, b2]) {
      if (!b) continue;
      b.classList.toggle('active', dragMode);
      b.textContent = dragMode ? '✓ Arrastando na tela' : 'Arrastar na tela';
    }
    if (dragMode) window.toast?.('Arraste para mover a pessoa · Shift+arrastar move a câmera · Roda escala/zoom · Duplo clique centraliza.');
  }

  function computeTargetCamNorm(now = 0, theme = state.theme, camIdx = state.camIdx, useCurrentOffsets = true) {
    const base = setsMod.shotNorm
      ? setsMod.shotNorm(theme, camIdx)
      : { zoom: 1, cx: 0.5, cy: 0.5, theme };
    const saved = customShots[shotKey(theme, camIdx)];
    const zPct = useCurrentOffsets ? state.zoomPct : (saved?.zoomPct ?? 100);
    const pX = useCurrentOffsets ? state.camPanX : (saved?.panX ?? 0);
    const pY = useCurrentOffsets ? state.camPanY : (saved?.panY ?? 0);
    let zoom = base.zoom * Math.max(0.8, zPct / 100);
    let cx = base.cx + pX / 200;
    let cy = base.cy + pY / 200;
    // Movimento sutil contínuo de estúdio (Ken Burns bem suave; atenua durante corte/transição)
    if (useCurrentOffsets && state.driftOn && !state.anim && now > 0) {
      const t = now * 0.00022;
      const amt = Math.min(1, (zoom - 1) * 2 + 0.15);
      zoom *= 1 + Math.sin(t * 0.73) * 0.012 * amt;
      cx += Math.sin(t * 1.07) * 0.007 * amt;
      cy += Math.cos(t * 0.89) * 0.004 * amt;
    }
    return clampNormCam({ zoom, cx, cy, theme });
  }

  function startCamAnim(nextTheme, nextCam) {
    const from = (state.curCamNorm && state.curCamNorm.theme === nextTheme)
      ? { ...state.curCamNorm }
      : computeTargetCamNorm(0);
    const changedSet = nextTheme !== state.theme;
    state.theme = nextTheme;
    state.camIdx = nextCam;
    loadCamOffsets(nextTheme, nextCam);
    syncCamSlidersUi();
    const to = computeTargetCamNorm(0);
    if (changedSet || state.transDur <= 0) {
      state.curCamNorm = { ...to };
      state.anim = null;
    } else {
      state.anim = { from, to, start: performance.now(), dur: state.transDur };
    }
    if (changedSet) setTimeout(renderShotThumbs, 60);
  }

  function putTalent(c, P, img) {
    if (!img || !state.showHost) return;
    const sw = img.videoWidth || img.naturalWidth || img.width || 0;
    const sh = img.videoHeight || img.naturalHeight || img.height || 0;
    if (!sw || !sh) return;
    const x = -0.775 + state.hostX / 100;
    const top = 2.18 + state.hostY / 100;
    const scale = (state.hostScale / 100) * 0.94;
    const a = P(x, top, 0), b = P(x, top - 1.56 * scale, 0);
    const ratio = sw / sh;
    const height = (b[1] - a[1]) * (img === hostImg ? 1 : 1.05);
    const width = height * ratio;
    c.save();
    c.translate(a[0], a[1]);
    c.scale(state.hostMirror ? -1 : 1, 1);
    c.drawImage(img, -width * 0.5, 0, width, height);
    c.restore();
  }

  function renderOnce(now) {
    const st = window.__castArStudio;
    if (!setsMod || !st?.out) return;

    const target = computeTargetCamNorm(now);
    if (state.anim) {
      const u = Math.max(0, Math.min(1, (now - state.anim.start) / Math.max(1, state.anim.dur)));
      const e = smootherstep(u);
      const { from, to } = state.anim;
      const logZ = Math.log(Math.max(1, from.zoom)) + (Math.log(Math.max(1, to.zoom)) - Math.log(Math.max(1, from.zoom))) * e;
      state.curCamNorm = clampNormCam({
        zoom: Math.exp(logZ),
        cx: from.cx + (to.cx - from.cx) * e,
        cy: from.cy + (to.cy - from.cy) * e,
        theme: state.theme,
      });
      if (u >= 1) state.anim = null;
    } else {
      state.curCamNorm = target;
    }

    if (!vsCanvas) { vsCanvas = document.createElement('canvas'); vsCanvas.width = 1280; vsCanvas.height = 720; vsCtx = vsCanvas.getContext('2d', { alpha: false }); }
    const c = vsCtx;
    if (!c) return;
    const rawP = setsMod.lensPlateSmooth ? setsMod.lensPlateSmooth(state.curCamNorm) : setsMod.lensPlate(state.curCam);
    const P = customSpec ? Object.assign(rawP, { set: effectiveSet(rawP.set) }) : rawP;
    syncMediaTimeUi(now);

    // Modo Telão em tela cheia: usa o MESMO elemento <video> (zero corte/restart de áudio/vídeo!)
    if (state.screenFullscreen) {
      let fullScr = null;
      if (state.screenSource === 'upload' && screenMedia && (!(screenMedia instanceof HTMLVideoElement) || screenMedia.readyState >= 2)) {
        fullScr = screenMedia;
      } else if (state.screenSource === 'castdeck' && state.screenId) {
        fullScr = getCastDeckDrawable(state.screenId);
      }
      c.clearRect(0, 0, 1280, 720);
      if (fullScr) drawFitCover(c, fullScr, 1280, 720, state.screenFit, true);
      else c.drawImage(getSlateCanvas(P.set), 0, 0, 1280, 720);
      if (state.drawArOnTop && st.layer) c.drawImage(st.layer, 0, 0, 1280, 720);
      window.CastArTemplates?.draw?.(c, now);
      window.CastArSponsorWheel?.draw?.(c, now);
      const outCtx = st.out.getContext('2d');
      if (outCtx) outCtx.drawImage(vsCanvas, 0, 0, 1280, 720);
      return;
    }

    // 1. Cenário / fundo (+ janela vazada dentro dos vidros reais com montantes na frente, ou screenQuad/windowQuad/fundo inteiro)
    c.clearRect(0, 0, 1280, 720);
    const hasWinBg = windowBgMedia && (!(windowBgMedia instanceof HTMLVideoElement) || windowBgMedia.readyState >= 2);
    const isBuiltInWindow = hasWinBg && state.winQuadMode === 'window' && !!P.set.windowPanes?.length && !customBgMedia;
    const winQuad = (hasWinBg && !isBuiltInWindow && state.winQuadMode !== 'window') ? activeWindowQuad(P.set) : null;
    if (hasWinBg && !isBuiltInWindow && !winQuad) {
      drawFitCover(c, windowBgMedia, 1280, 720, state.winFit, true);
    }
    if (customBgMedia && (!(customBgMedia instanceof HTMLVideoElement) || customBgMedia.readyState >= 2)) {
      drawFitCover(c, customBgMedia, 1280, 720, 'cover', !(hasWinBg && !winQuad));
    } else {
      setsMod.coverPlate(c, P, false);
    }
    if (isBuiltInWindow && setsMod.windowPlate) {
      setsMod.windowPlate(c, P, windowBgMedia, state.winFit);
    } else if (hasWinBg && winQuad) {
      if (!winCv) { winCv = document.createElement('canvas'); winCv.width = 1080; winCv.height = 620; winCtx = winCv.getContext('2d'); }
      if (drawFitCover(winCtx, windowBgMedia, 1080, 620, state.winFit, true)) {
        setsMod.quadPlate(c, P, winQuad, winCv, false, false);
      }
    }

    // 2. Telão em perspectiva (preserva proporção via screenFit: cover | contain | stretch)
    let scr = null;
    if (state.screenSource === 'upload' && screenMedia && (!(screenMedia instanceof HTMLVideoElement) || screenMedia.readyState >= 2)) {
      if (!screenCv) { screenCv = document.createElement('canvas'); screenCv.width = 1080; screenCv.height = 620; screenCtx = screenCv.getContext('2d'); }
      if (drawFitCover(screenCtx, screenMedia, 1080, 620, state.screenFit, true)) scr = screenCv;
    } else if (state.screenSource === 'castdeck' && state.screenId) {
      const ext = getCastDeckDrawable(state.screenId);
      if (ext) {
        if (!screenCv) { screenCv = document.createElement('canvas'); screenCv.width = 1080; screenCv.height = 620; screenCtx = screenCv.getContext('2d'); }
        if (drawFitCover(screenCtx, ext, 1080, 620, state.screenFit, true)) scr = screenCv;
      }
    }
    if (!scr) scr = getSlateCanvas(P.set);
    // Quando o usuário enviou cenário próprio com Guia JSON (screenQuad), projeta o telão nele também!
    if (!customBgMedia || customSpec?.screenQuad) setsMod.screenPlate(c, P, scr, false);

    // 3. Apresentador (Longpipe IA HD com verde digital puro #00ff00 → chroma fino sem HTTP 404)
    let presenter = null;
    if (state.hostSource === 'webcam' && webcamVideo?.readyState >= 2) {
      if (state.cutout === 'longpipe') {
        ensureLongpipe('webcam', webcamVideo);
        if (lpCanvas) presenter = keyGreenToAlpha(lpCanvas, 960, 540, 48, true);
      } else if (state.cutout === 'chroma') {
        presenter = keyGreenToAlpha(webcamVideo, 960, 540, state.chromaTol, false);
      } else {
        presenter = webcamVideo;
      }
    } else if (state.hostSource === 'castdeck' && state.hostId) {
      const rawHost = getCastDeckDrawable(state.hostId);
      if (state.cutout === 'longpipe') {
        ensureLongpipe('castdeck:' + state.hostId, rawHost);
        if (lpCanvas) presenter = keyGreenToAlpha(lpCanvas, 960, 540, 48, true);
      } else if (rawHost && state.cutout === 'chroma') {
        presenter = keyGreenToAlpha(rawHost, 960, 540, state.chromaTol, false);
      } else {
        presenter = rawHost;
      }
    }
    if (!presenter && hostImg?.naturalWidth && state.hostSource === 'sample') presenter = hostImg;
    putTalent(c, P, presenter);

    // 4. Bancada na frente + logo (oculta automaticamente em cenários sem bancada!)
    if (state.deskOn && !P.set.noDesk) {
      setsMod.decorate(c, P, { userBrand: !!brandImg, logo: brandImg }, { brand: state.brand || 'CAST', color: state.color });
    }
    if (state.drawArOnTop && st.layer) c.drawImage(st.layer, 0, 0, 1280, 720);
    window.CastArTemplates?.draw?.(c, now);
    window.CastArSponsorWheel?.draw?.(c, now);
    // Espelha o quadro limpo da fonte "ar:virtual" para a prévia no monitor da janela.
    const outCtx = st.out.getContext('2d');
    if (outCtx) outCtx.drawImage(vsCanvas, 0, 0, 1280, 720);
  }

  function renderFrame(now) {
    if (!active) { rafId = 0; return; }
    rafId = requestAnimationFrame(renderFrame);
    renderOnce(now);
  }

  // ---------- Estilos em virtual.css + miniaturas reais das 5 câmeras ----------
  function injectStyles() {
    // Os estilos vivem em /ar-studio/virtual.css (separado e na paleta CastDeck).
  }

  function renderShotThumbs() {
    const dock = document.getElementById('cd-vset-dock');
    if (!dock || !setsMod) return;
    const cvs = dock.querySelectorAll('.vs-shot-card canvas');
    if (!cvs.length) return;
    const tmp = document.createElement('canvas');
    tmp.width = 1280; tmp.height = 720;
    const tc = tmp.getContext('2d');
    const pImg = hostImg?.naturalWidth ? hostImg : null;
    for (let i = 0; i < 5; i++) {
      const cv = cvs[i];
      if (!cv) continue;
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, cv.width, cv.height);
      const camNorm = computeTargetCamNorm(0, state.theme, Math.min(3, i), false);
      const rawP = setsMod.lensPlateSmooth ? setsMod.lensPlateSmooth(camNorm) : setsMod.lensPlate(setsMod.shot(state.theme, Math.min(3, i)));
      const P = customSpec ? Object.assign(rawP, { set: effectiveSet(rawP.set) }) : rawP;
      const scr = (state.screenSource === 'upload' && screenMedia && (!(screenMedia instanceof HTMLVideoElement) || screenMedia.readyState >= 2))
        ? screenMedia
        : getSlateCanvas(P.set);
      if (i === 4) {
        if (scr) drawFitCover(ctx, scr, cv.width, cv.height, state.screenFit, true);
        else { ctx.fillStyle = '#0e1320'; ctx.fillRect(0, 0, cv.width, cv.height); }
        continue;
      }
      tc.clearRect(0, 0, 1280, 720);
      const hasWinBg = windowBgMedia && (!(windowBgMedia instanceof HTMLVideoElement) || windowBgMedia.readyState >= 2);
      const isBuiltInWindow = hasWinBg && state.winQuadMode === 'window' && !!P.set.windowPanes?.length && !customBgMedia;
      const winQuad = (hasWinBg && !isBuiltInWindow && state.winQuadMode !== 'window') ? activeWindowQuad(P.set) : null;
      if (hasWinBg && !isBuiltInWindow && !winQuad) drawFitCover(tc, windowBgMedia, 1280, 720, state.winFit, true);
      if (customBgMedia && (!(customBgMedia instanceof HTMLVideoElement) || customBgMedia.readyState >= 2)) {
        drawFitCover(tc, customBgMedia, 1280, 720, 'cover', !(hasWinBg && !winQuad));
      } else {
        setsMod.coverPlate(tc, P, false);
      }
      if (isBuiltInWindow && setsMod.windowPlate) {
        setsMod.windowPlate(tc, P, windowBgMedia, state.winFit);
      } else if (hasWinBg && winQuad) {
        if (!winCv) { winCv = document.createElement('canvas'); winCv.width = 1080; winCv.height = 620; winCtx = winCv.getContext('2d'); }
        if (drawFitCover(winCtx, windowBgMedia, 1080, 620, state.winFit, true)) setsMod.quadPlate(tc, P, winQuad, winCv, true, false);
      }
      if (!customBgMedia || customSpec?.screenQuad) setsMod.screenPlate(tc, P, scr, true);
      if (pImg) putTalent(tc, P, pImg);
      if (state.deskOn && !P.set.noDesk) {
        setsMod.decorate(tc, P, { userBrand: !!brandImg, logo: brandImg }, { brand: state.brand || 'CAST', color: state.color });
      }
      ctx.drawImage(tmp, 0, 0, cv.width, cv.height);
    }
  }

  function showStep(n) {
    activeStep = n;
    panelEl?.querySelectorAll('[data-step]').forEach((b) => b.classList.toggle('active', Number(b.dataset.step) === n));
    panelEl?.querySelectorAll('.vs-pane').forEach((p) => { p.hidden = Number(p.dataset.pane) !== n; });
  }

  function buildPanel() {
    if (panelEl) return panelEl;
    injectStyles();
    const aside = document.querySelector('aside.panel');
    const left = document.querySelector('main .left');
    if (!aside) return null;

    if (left && !document.getElementById('cd-vset-dock')) {
      const dock = document.createElement('section');
      dock.id = 'cd-vset-dock';
      dock.innerHTML = `
        <div class="vs-cam-head">
          <h2><i data-i="video"></i>Câmeras virtuais</h2>
          <div class="vs-cam-head-acts">
            <select id="vs-trans" aria-label="Transição de câmera">
              <option value="0">Corte direto</option>
              <option value="450">Rápido (0,45s)</option>
              <option value="900" selected>Suave (0,9s)</option>
              <option value="1600">Cinema (1,6s)</option>
              <option value="2500">Lento (2,5s)</option>
            </select>
            <button type="button" id="vs-scr-full-dock" title="Cortar para o vídeo do telão em tela cheia">Telão cheia</button>
            <button type="button" id="vs-pvw" style="border-color:#00d1ff;color:#b8f3ff">Prévia</button>
            <button type="button" id="vs-pgm" style="background:#ef3946;border-color:#ff6b76;color:#fff">PGM</button>
          </div>
        </div>
        <div class="vs-shot-grid" id="vs-shot-grid">
          <button type="button" class="vs-shot-card active" data-cam="0"><canvas width="256" height="144"></canvas><span class="cap"><kbd>1</kbd>Geral</span></button>
          <button type="button" class="vs-shot-card" data-cam="1"><canvas width="256" height="144"></canvas><span class="cap"><kbd>2</kbd>Aberta</span></button>
          <button type="button" class="vs-shot-card" data-cam="2"><canvas width="256" height="144"></canvas><span class="cap"><kbd>3</kbd>Apresentador</span></button>
          <button type="button" class="vs-shot-card" data-cam="3"><canvas width="256" height="144"></canvas><span class="cap"><kbd>4</kbd>Telão</span></button>
          <button type="button" class="vs-shot-card vs-cam-vt" id="vs-cam-full" title="Corta direto para o vídeo/imagem do telão em tela cheia (padrão jornalismo)"><canvas width="256" height="144"></canvas><span class="cap"><kbd>5</kbd>Telão cheia</span></button>
        </div>
      `;
      left.appendChild(dock);
      const syncScrFullUi = () => {
        const on = !!state.screenFullscreen;
        const b1 = document.getElementById('vs-scr-full-dock');
        const b2 = panelEl?.querySelector('#vs-scr-full');
        const b5 = document.getElementById('vs-cam-full');
        for (const b of [b1, b2]) {
          if (!b) continue;
          b.textContent = on ? 'Voltar ao estúdio' : 'Telão em tela cheia';
          b.classList.toggle('active', on);
          b.style.background = on ? '#7c5cff' : '';
          b.style.color = on ? '#fff' : '';
        }
        if (b5) b5.classList.toggle('active', on);
        dock.querySelectorAll('[data-cam]').forEach((x) => x.classList.toggle('active', !on && Number(x.dataset.cam) === state.camIdx));
      };
      dock.querySelectorAll('[data-cam]').forEach((b) => {
        b.onclick = () => {
          state.screenFullscreen = false;
          startCamAnim(state.theme, Number(b.dataset.cam));
          syncScrFullUi();
        };
      });
      dock.querySelector('#vs-cam-full').onclick = () => { state.screenFullscreen = true; syncScrFullUi(); };
      dock.querySelector('#vs-scr-full-dock').onclick = () => { state.screenFullscreen = !state.screenFullscreen; syncScrFullUi(); };
      dock.querySelector('#vs-trans').onchange = (e) => { state.transDur = Number(e.target.value) || 0; };
      window.__cdSyncScrFullUi = syncScrFullUi;
      dock.querySelector('#vs-pvw').onclick = () => getHostWin()?.__castdeck?.castAr?.previewVirtual?.();
      dock.querySelector('#vs-pgm').onclick = () => getHostWin()?.__castdeck?.castAr?.cutToVirtual?.({ auto: false });
      setTimeout(renderShotThumbs, 80);

      // Barra rápida de GC & Roda de Logos direto no Estúdio Virtual (sem sair da visão das câmeras!)
      if (!document.getElementById('vs-gc-bar')) {
        const gcBar = document.createElement('section');
        gcBar.id = 'vs-gc-bar';
        gcBar.innerHTML = `
          <div class="vs-gc-top">
            <span class="vs-gc-lbl">GC & Overlays</span>
            <div class="vs-gc-quick">
              <input type="text" id="vs-qgc-input" placeholder="Nome | Cargo (Enter sobe no ar)" maxlength="110">
              <button type="button" class="btn primary" id="vs-qgc-go">▶ Subir GC</button>
            </div>
            <div class="vs-gc-acts">
              <button type="button" class="vs-gc-pill spon" id="vs-gc-roda" title="Ligar/desligar Roda de Logos">Roda</button>
              <button type="button" id="vs-gc-new" title="Criar novo template visual">+ Novo GC</button>
              <button type="button" id="vs-gc-clear" title="Tirar GC e Roda do ar">■ Limpar</button>
            </div>
          </div>
          <div class="vs-gc-pills" id="vs-gc-pills"></div>
        `;
        left.appendChild(gcBar);
        const renderGcBar = () => {
          const tpls = window.CastArTemplates;
          const sw = window.CastArSponsorWheel;
          const q = tpls?.getQuickGc?.() || { show: false };
          const qBtn = document.getElementById('vs-qgc-go');
          if (qBtn) qBtn.textContent = q.show ? '■ Tirar GC' : '▶ Subir GC';
          const rodaBtn = document.getElementById('vs-gc-roda');
          if (rodaBtn) rodaBtn.classList.toggle('on', !!sw?.isLive?.());
          const pillsEl = document.getElementById('vs-gc-pills');
          if (!pillsEl || !tpls) return;
          const activeId = tpls.activeId?.();
          const saved = tpls.list?.() || [];
          const base = (tpls.allPresets?.() || []).slice(0, 4);
          const all = [...saved, ...base];
          pillsEl.innerHTML = '';
          for (const t of all) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'vs-gc-pill' + (activeId === t.id ? ' on' : '');
            b.textContent = t.name || 'GC';
            b.onclick = () => tpls.air?.(t);
            pillsEl.appendChild(b);
          }
        };
        const fireQuickGc = (toggleOff = false) => {
          const tpls = window.CastArTemplates;
          if (!tpls?.setQuickGc) return;
          const cur = tpls.getQuickGc?.() || {};
          if (toggleOff && cur.show) { tpls.setQuickGc({ show: false }); return; }
          const raw = (document.getElementById('vs-qgc-input')?.value || '').trim();
          if (!raw) return window.toast?.('Digite "Nome | Cargo" para subir o GC.');
          const parts = raw.split('|');
          tpls.setQuickGc({ title: parts[0]?.trim() || '', subtitle: parts.slice(1).join(' | ').trim(), show: true });
        };
        document.getElementById('vs-qgc-go').onclick = () => fireQuickGc(true);
        document.getElementById('vs-qgc-input').addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); fireQuickGc(false); }
        });
        document.getElementById('vs-gc-roda').onclick = () => {
          const sw = window.CastArSponsorWheel;
          if (!sw) return;
          if (sw.isLive?.()) sw.stop?.();
          else if (!sw.start?.()) sw.open?.();
        };
        document.getElementById('vs-gc-new').onclick = () => window.CastArTemplates?.openManager?.();
        document.getElementById('vs-gc-clear').onclick = () => {
          window.CastArTemplates?.clear?.();
          window.CastArSponsorWheel?.stop?.();
        };
        window.addEventListener('cd-ar-overlay-change', renderGcBar);
        renderGcBar();
        window.__cdRenderVsGcBar = renderGcBar;
      }
    }

    const inputs = getCastDeckInputs();
    const optsHtml = inputs.map((o) => `<option value="${String(o.id).replace(/"/g, '&quot;')}">${String(o.label)}</option>`).join('') || '<option value="pgm">Programa (PGM)</option>';

    const div = document.createElement('div');
    div.id = 'cd-vset-panel';
    div.hidden = true;
    div.innerHTML = `
      <div class="vs-steps" role="tablist" aria-label="Ajustes do Cenário Virtual">
        <button type="button" data-step="1" class="active">Estúdio</button>
        <button type="button" data-step="2">Pessoa</button>
        <button type="button" data-step="3">Telão</button>
        <button type="button" data-step="4">Câmera</button>
      </div>
      <div class="vs-summary" id="vs-summary">
        <span id="vs-sum-desk">Bancada ON</span>
        <span id="vs-sum-cut">IA Longpipe</span>
        <span id="vs-sum-scr">Arte</span>
      </div>

      <!-- ABA 1: ESTÚDIO E IDENTIDADE -->
      <div class="vs-pane" data-pane="1">
        <div class="vs-sec">
          <div class="vs-sec-head"><h4>Cenário</h4></div>
          <div class="vs-family" id="vs-fam">
            <button type="button" data-fam="desk" class="active">Com bancada</button>
            <button type="button" data-fam="open">Sem bancada</button>
          </div>
          <div class="vs-thumbs" id="vs-thumbs-desk">
            <button type="button" class="vs-thumb active" data-theme="4"><img src="/ar-studio/virtual/sport-set.png" alt="Arena VIP"><span>Arena VIP</span></button>
            <button type="button" class="vs-thumb" data-theme="5"><img src="/ar-studio/virtual/central-set.png" alt="São Paulo"><span>São Paulo</span></button>
            <button type="button" class="vs-thumb" data-theme="6"><img src="/ar-studio/virtual/rio-set.png" alt="Rio de Janeiro"><span>Rio de Janeiro</span></button>
            <button type="button" class="vs-thumb" data-theme="7"><img src="/ar-studio/virtual/loft-set.png" alt="Loft"><span>Loft</span></button>
          </div>
          <div class="vs-thumbs" id="vs-thumbs-open" hidden>
            <button type="button" class="vs-thumb" data-theme="8"><img src="/ar-studio/virtual/podcast-set.jpg" alt="Podcast"><span>Podcast</span></button>
            <button type="button" class="vs-thumb" data-theme="9"><img src="/ar-studio/virtual/sofa-set.jpg" alt="Talk Show"><span>Talk Show</span></button>
            <button type="button" class="vs-thumb" data-theme="10"><img src="/ar-studio/virtual/minimal-set.jpg" alt="Clean"><span>Estúdio Clean</span></button>
            <button type="button" class="vs-thumb" data-theme="11"><img src="/ar-studio/virtual/lounge-set.jpg" alt="Lounge"><span>Lounge Esportes</span></button>
          </div>
          <div class="vs-row">
            <label class="btn" style="flex:1">Usar meu cenário (img/vídeo)<input type="file" id="vs-bg-file" accept="image/*,video/*" hidden></label>
            <button type="button" id="vs-bg-clear" hidden>Padrão</button>
          </div>
        </div>
        <div class="vs-sec">
          <h4>Identidade & Cor</h4>
          <div class="vs-swatches" id="vs-colors" aria-label="Cor de destaque do estúdio">
            ${['#7c5cff', '#00d1ff', '#17be80', '#f8a51b', '#ef3946'].map((hex) => `<button type="button" class="vs-sw${hex === state.color ? ' active' : ''}" data-vs-col="${hex}" style="background:${hex}" aria-label="Cor ${hex}"></button>`).join('')}
            <label class="vs-sw-custom" title="Cor personalizada">+<input type="color" id="vs-color-pick" value="${state.color}"></label>
          </div>
          <div class="vs-row">
            <input type="text" id="vs-brand" value="CAST" maxlength="16" placeholder="Nome na bancada">
            <label class="btn">Logo<input type="file" id="vs-brand-file" accept="image/png,image/webp,image/jpeg" hidden></label>
            <button type="button" id="vs-brand-clear" hidden>✕</button>
          </div>
          <div class="vs-checks">
            <label><input type="checkbox" id="vs-desk" checked>Bancada na frente</label>
            <label><input type="checkbox" id="vs-ar-top">Grafismos AR por cima</label>
          </div>
          <details class="vs-fold">
            <summary>Modelo PNG & Guia JSON</summary>
            <div class="vs-fold-body">
              <div class="vs-row">
                <button type="button" id="vs-dl-tpl" style="flex:1">Modelo PNG</button>
                <button type="button" id="vs-dl-json">Guia JSON</button>
                <label class="btn" title="Importar coordenadas screenQuad/windowQuad via Guia JSON">Importar<input type="file" id="vs-json-file" accept=".json,application/json" hidden></label>
              </div>
              <p class="vs-hint">Baixe o modelo 1672×941, crie seu cenário e importe o JSON para alinhar telão e janela.</p>
            </div>
          </details>
        </div>
      </div>

      <!-- ABA 2: PESSOA + RECORTE IA LONGPIPE -->
      <div class="vs-pane" data-pane="2" hidden>
        <div class="vs-sec">
          <h4>Apresentador</h4>
          <div class="vs-seg3" id="vs-hsrc">
            <button type="button" data-hsrc="sample" class="active">Exemplo</button>
            <button type="button" data-hsrc="webcam">Webcam</button>
            <button type="button" data-hsrc="castdeck">CastDeck</button>
          </div>
          <div class="vs-row" id="vs-host-id-row" hidden><select id="vs-host-id">${optsHtml}</select></div>
          <div class="vs-seg3" id="vs-cutout">
            <button type="button" data-cut="longpipe" class="active">IA Longpipe</button>
            <button type="button" data-cut="chroma">Chroma Verde</button>
            <button type="button" data-cut="none">Original</button>
          </div>
          <div class="vs-status" id="vs-cut-status" data-state="idle">Escolha Webcam ou CastDeck para ativar a remoção de fundo IA.</div>
          <label class="vs-sl" id="vs-tol-row" hidden><span>Corte verde</span><input type="range" id="vs-tol" min="15" max="110" value="52"><output id="vs-tol-o">52</output></label>
        </div>
        <div class="vs-sec">
          <div class="vs-sec-head">
            <h4>Posição & Escala</h4>
            <button type="button" id="vs-center" class="quiet" style="height:26px;font-size:.75rem">Centralizar</button>
          </div>
          <button type="button" id="vs-drag-toggle" class="vs-drag-btn">Arrastar na tela</button>
          <div class="vs-checks">
            <label><input type="checkbox" id="vs-show-host" checked>Mostrar pessoa</label>
            <label><input type="checkbox" id="vs-mirror">Espelhar</label>
          </div>
          <label class="vs-sl"><span>Tamanho</span><input type="range" id="vs-hs" min="60" max="140" value="100"><output id="vs-hs-o">100%</output></label>
          <label class="vs-sl"><span>Pos. X</span><input type="range" id="vs-hx" min="-80" max="80" value="0"><output id="vs-hx-o">0</output></label>
          <label class="vs-sl"><span>Pos. Y</span><input type="range" id="vs-hy" min="-60" max="60" value="0"><output id="vs-hy-o">0</output></label>
        </div>
      </div>

      <!-- ABA 3: TELÃO & JANELA (TODA MÍDIA NUM LUGAR SÓ) -->
      <div class="vs-pane" data-pane="3" hidden>
        <div class="vs-sec">
          <div class="vs-sec-head">
            <h4>Sinal do Telão</h4>
            <button type="button" id="vs-scr-full" style="height:27px;padding:0 9px;border-color:#00d1ff;color:#b8f3ff;font-weight:700;font-size:.74rem">Telão cheia</button>
          </div>
          <div class="vs-seg3" id="vs-ssrc">
            <button type="button" data-ssrc="slate" class="active">Arte</button>
            <button type="button" data-ssrc="upload">Playlist</button>
            <button type="button" data-ssrc="castdeck">CastDeck</button>
          </div>
          <div class="vs-row" style="align-items:center">
            <span style="font-size:.76rem;color:#c7cbd6">Enquadramento</span>
            <select id="vs-scr-fit" style="margin-left:auto;min-width:130px">
              <option value="cover" selected>Preencher</option>
              <option value="contain">Enquadrar</option>
              <option value="stretch">Esticar</option>
            </select>
          </div>
          <div class="vs-row" id="vs-scr-id-row" hidden><select id="vs-scr-id">${optsHtml}</select></div>
        </div>
        <div class="vs-sec" id="vs-slate-sec">
          <h4>Textos da Arte</h4>
          <div class="vs-row"><input type="text" id="vs-line" maxlength="24" placeholder="Linha de cima (ex: ESPORTES)"></div>
          <div class="vs-row"><input type="text" id="vs-title" maxlength="22" placeholder="Título principal"></div>
          <div class="vs-row"><input type="text" id="vs-sub" maxlength="22" placeholder="Subtítulo"></div>
        </div>
        <div class="vs-sec" id="vs-scr-up-row" hidden>
          <div class="vs-row">
            <label class="btn primary" style="flex:1">+ Imagens / vídeos<input type="file" id="vs-scr-file" accept="image/*,video/*" multiple hidden></label>
            <button type="button" id="vs-scr-clear" hidden>Limpar</button>
          </div>
          <div class="vs-pl-bar">
            <button type="button" id="vs-pl-prev" title="Anterior">⏮</button>
            <button type="button" id="vs-pl-next" title="Próximo">⏭</button>
            <span id="vs-pl-count" style="font-family:Consolas,monospace;color:#fff">0/0</span>
            <label style="display:inline-flex;align-items:center;gap:3px;margin-left:auto" title="Segundos por imagem">Img(s)<input type="number" id="vs-pl-sec" min="2" max="120" value="8"></label>
            <label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" id="vs-pl-auto" checked>Auto</label>
            <label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" id="vs-pl-loop" checked>Loop</label>
          </div>
          <div class="vs-pl-list" id="vs-pl-list">
            <div class="vs-pl-empty">Nenhum arquivo na playlist.</div>
          </div>
        </div>
        <div class="vs-sec" id="vs-audio-box" hidden>
          <div class="vs-sec-head">
            <h4>Áudio do Telão</h4>
            <span id="vs-vid-time" style="font-family:Consolas,monospace;font-size:.72rem;color:#98a2bd">--:--</span>
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:.75rem;color:#c7cbd6;cursor:pointer"><input type="checkbox" id="vs-vid-loop" checked>Loop</label>
          </div>
          <div class="vs-row">
            <button type="button" id="vs-vid-play">⏸ Pausar</button>
            <button type="button" id="vs-vid-mute">🔇 Mutado</button>
            <span id="vs-vid-vol-o" style="font-family:Consolas,monospace;font-size:.74rem;margin-left:auto">80%</span>
          </div>
          <input type="range" id="vs-vid-vol" min="0" max="100" value="80" style="width:100%;accent-color:#00d1ff">
        </div>
        <div class="vs-sec">
          <details class="vs-fold" id="vs-win-fold">
            <summary>Janela atrás do cenário</summary>
            <div class="vs-fold-body">
              <div class="vs-row">
                <label class="btn" style="flex:1;border-color:#00d1ff;color:#b8f3ff">+ Janela<input type="file" id="vs-win-file" accept="image/*,video/*" multiple hidden></label>
                <button type="button" id="vs-win-sync" title="Usar a mesma lista de mídias do telão">Copiar telão</button>
                <button type="button" id="vs-win-clear" hidden>Limpar</button>
              </div>
              <div class="vs-row">
                <select id="vs-win-quad-mode" title="Onde projetar a mídia da janela" style="flex:1;min-width:0">
                  <option value="window" selected>Janela vazada</option>
                  <option value="full">Fundo inteiro</option>
                  <option value="screenQuad">No screenQuad</option>
                  <option value="windowQuad">No windowQuad</option>
                </select>
                <select id="vs-win-fit" title="Proporção da janela" style="width:108px">
                  <option value="cover" selected>Preencher</option>
                  <option value="contain">Enquadrar</option>
                  <option value="stretch">Esticar</option>
                </select>
              </div>
              <div class="vs-pl-bar">
                <button type="button" id="vs-win-prev" title="Anterior">⏮</button>
                <button type="button" id="vs-win-next" title="Próximo">⏭</button>
                <span id="vs-win-pl-count" style="font-family:Consolas,monospace;color:#fff">0/0</span>
                <label style="display:inline-flex;align-items:center;gap:3px;margin-left:auto" title="Segundos por imagem">Img(s)<input type="number" id="vs-win-sec" min="2" max="120" value="8"></label>
                <label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" id="vs-win-auto" checked>Auto</label>
                <label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" id="vs-win-pl-loop" checked>Loop</label>
              </div>
              <div class="vs-pl-list" id="vs-win-pl-list">
                <div class="vs-pl-empty">Nenhum arquivo na janela.</div>
              </div>
              <div id="vs-win-audio-box">
                <div class="vs-row">
                  <button type="button" id="vs-win-play">⏸ Pausar</button>
                  <button type="button" id="vs-win-mute">🔇 Mutado</button>
                  <label style="display:inline-flex;align-items:center;gap:3px;font-size:.74rem;color:#c7cbd6;cursor:pointer"><input type="checkbox" id="vs-win-loop" checked>Loop</label>
                  <span id="vs-win-time" style="font-family:Consolas,monospace;font-size:.72rem;color:#98a2bd;margin-left:auto">--:--</span>
                </div>
                <div class="vs-row" style="align-items:center;margin-top:4px">
                  <input type="range" id="vs-win-vol" min="0" max="100" value="80" style="flex:1;accent-color:#00d1ff">
                  <span id="vs-win-vol-o" style="font-family:Consolas,monospace;font-size:.74rem;width:36px;text-align:right">80%</span>
                </div>
              </div>
            </div>
          </details>
        </div>
      </div>

      <!-- ABA 4: CÂMERA VIRTUAL & ENQUADRAMENTO -->
      <div class="vs-pane" data-pane="4" hidden>
        <div class="vs-sec">
          <div class="vs-sec-head">
            <h4 id="vs-cam-active-lbl">Câmera 1 · Geral</h4>
            <button type="button" id="vs-cam-reset" class="quiet" style="height:26px;font-size:.74rem">Resetar</button>
          </div>
          <label class="vs-sl"><span>Zoom</span><input type="range" id="vs-zoom" min="80" max="180" value="100"><output id="vs-zoom-o">100%</output></label>
          <label class="vs-sl"><span>Pan X</span><input type="range" id="vs-panx" min="-45" max="45" value="0"><output id="vs-panx-o">0</output></label>
          <label class="vs-sl"><span>Pan Y</span><input type="range" id="vs-pany" min="-35" max="35" value="0"><output id="vs-pany-o">0</output></label>
          <div style="display:grid;gap:6px">
            <button type="button" id="vs-cam-save" class="primary" style="width:100%;height:34px">Salvar nesta câmera</button>
            <button type="button" id="vs-drag-toggle-cam" class="vs-drag-btn">Arrastar na tela</button>
          </div>
          <div class="vs-checks">
            <label><input type="checkbox" id="vs-drift" checked>Movimento sutil contínuo</label>
          </div>
          <p class="vs-hint">Segure <b>Shift</b> enquanto arrasta no monitor para mover a câmera. Teclas <b>1–4</b> alternam câmeras e <b>5</b> corta para o telão cheio.</p>
        </div>
      </div>
    `;
    aside.appendChild(div);
    panelEl = div;

    // Abas laterais
    div.querySelectorAll('[data-step]').forEach((b) => { b.onclick = () => showStep(Number(b.dataset.step)); });
    // Alternador Com bancada / Sem bancada
    div.querySelectorAll('#vs-fam button').forEach((b) => {
      b.onclick = () => {
        const fam = b.dataset.fam;
        div.querySelectorAll('#vs-fam button').forEach((x) => x.classList.toggle('active', x === b));
        div.querySelector('#vs-thumbs-desk').hidden = fam !== 'desk';
        div.querySelector('#vs-thumbs-open').hidden = fam !== 'open';
      };
    });
    // Botões rápidos na barra do monitor
    const snapBtn = document.getElementById('vs-snap');
    if (snapBtn) snapBtn.onclick = () => {
      const cv = vsCanvas || document.getElementById('out');
      if (!cv) return;
      const a = document.createElement('a');
      a.download = `cast-ar-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.png`;
      a.href = cv.toDataURL('image/png');
      a.click();
      window.toast?.('Snapshot PNG salvo!');
    };
    const qCamBtn = document.getElementById('vs-quick-cam');
    if (qCamBtn) qCamBtn.onclick = () => {
      showStep(2);
      div.querySelector('[data-hsrc="webcam"]')?.click();
    };
    // Cores do estúdio virtual
    const applyVsColor = (hex) => {
      state.color = hex;
      div.querySelectorAll('[data-vs-col]').forEach((x) => x.classList.toggle('active', x.dataset.vsCol.toLowerCase() === hex.toLowerCase()));
      const pk = div.querySelector('#vs-color-pick');
      if (pk) pk.value = hex;
      slateKey = '';
      setTimeout(renderShotThumbs, 60);
    };
    div.querySelectorAll('[data-vs-col]').forEach((b) => { b.onclick = () => applyVsColor(b.dataset.vsCol); });
    div.querySelector('#vs-color-pick')?.addEventListener('input', (e) => applyVsColor(e.target.value));

    // Zoom / Pan X / Pan Y / Salvar / Resetar câmera virtual
    const zInp = div.querySelector('#vs-zoom');
    if (zInp) zInp.oninput = (e) => { state.zoomPct = Number(e.target.value); syncCamSlidersUi(); };
    const pxInp = div.querySelector('#vs-panx');
    if (pxInp) pxInp.oninput = (e) => { state.camPanX = Number(e.target.value); syncCamSlidersUi(); };
    const pyInp = div.querySelector('#vs-pany');
    if (pyInp) pyInp.oninput = (e) => { state.camPanY = Number(e.target.value); syncCamSlidersUi(); };
    div.querySelector('#vs-cam-save')?.addEventListener('click', () => {
      customShots[shotKey()] = { zoomPct: Math.round(state.zoomPct), panX: Math.round(state.camPanX), panY: Math.round(state.camPanY) };
      saveCustomShots();
      syncCamSlidersUi();
      setTimeout(renderShotThumbs, 40);
      window.toast?.(`Enquadramento salvo na câmera ${state.camIdx + 1} (${CAM_NAMES[state.camIdx]})!`);
    });
    div.querySelector('#vs-cam-reset')?.addEventListener('click', () => {
      delete customShots[shotKey()];
      saveCustomShots();
      state.zoomPct = 100; state.camPanX = 0; state.camPanY = 0;
      syncCamSlidersUi();
      setTimeout(renderShotThumbs, 40);
      window.toast?.(`Câmera ${state.camIdx + 1} restaurada ao padrão.`);
    });
    div.querySelector('#vs-drag-toggle')?.addEventListener('click', () => setDragMode(!dragMode));
    div.querySelector('#vs-drag-toggle-cam')?.addEventListener('click', () => setDragMode(!dragMode));
    const drInp = div.querySelector('#vs-drift');
    if (drInp) drInp.onchange = (e) => { state.driftOn = e.target.checked; };

    // Interação direta (WYSIWYG) no monitor quando em modo Cenário Virtual + "Arrastar na tela"
    const outCanvas = document.getElementById('out');
    if (outCanvas && !window.__cdVsDragBound) {
      window.__cdVsDragBound = true;
      outCanvas.addEventListener('pointerdown', (e) => {
        if (!active || !dragMode || document.fullscreenElement) return;
        e.preventDefault(); e.stopPropagation();
        dragInfo = { sx: e.clientX, sy: e.clientY, hx: state.hostX, hy: state.hostY, px: state.camPanX, py: state.camPanY, shift: e.shiftKey };
        try { outCanvas.setPointerCapture(e.pointerId); } catch {}
      });
      outCanvas.addEventListener('pointermove', (e) => {
        if (!dragInfo) return;
        const r = outCanvas.getBoundingClientRect();
        const dx = (e.clientX - dragInfo.sx) / Math.max(1, r.width);
        const dy = (e.clientY - dragInfo.sy) / Math.max(1, r.height);
        if (e.shiftKey || dragInfo.shift) {
          state.camPanX = Math.max(-45, Math.min(45, Math.round(dragInfo.px - dx * 90)));
          state.camPanY = Math.max(-35, Math.min(35, Math.round(dragInfo.py - dy * 70)));
          syncCamSlidersUi();
        } else {
          state.hostX = Math.max(-80, Math.min(80, Math.round(dragInfo.hx + dx * 190)));
          state.hostY = Math.max(-60, Math.min(60, Math.round(dragInfo.hy - dy * 140)));
          if (panelEl) {
            panelEl.querySelector('#vs-hx').value = String(state.hostX);
            panelEl.querySelector('#vs-hx-o').textContent = String(state.hostX);
            panelEl.querySelector('#vs-hy').value = String(state.hostY);
            panelEl.querySelector('#vs-hy-o').textContent = String(state.hostY);
          }
        }
      });
      outCanvas.addEventListener('pointerup', () => { dragInfo = null; });
      outCanvas.addEventListener('pointercancel', () => { dragInfo = null; });
      outCanvas.addEventListener('wheel', (e) => {
        if (!active || !dragMode) return;
        e.preventDefault();
        if (e.shiftKey) {
          state.zoomPct = Math.max(80, Math.min(180, Math.round(state.zoomPct + (e.deltaY < 0 ? 5 : -5))));
          syncCamSlidersUi();
        } else {
          state.hostScale = Math.max(60, Math.min(140, Math.round(state.hostScale + (e.deltaY < 0 ? 4 : -4))));
          if (panelEl) {
            panelEl.querySelector('#vs-hs').value = String(state.hostScale);
            panelEl.querySelector('#vs-hs-o').textContent = `${state.hostScale}%`;
          }
        }
      }, { passive: false });
      outCanvas.addEventListener('dblclick', () => {
        if (!active || !dragMode) return;
        state.hostX = 0; state.hostY = 0; state.hostScale = 100;
        if (panelEl) {
          panelEl.querySelector('#vs-hx').value = '0'; panelEl.querySelector('#vs-hx-o').textContent = '0';
          panelEl.querySelector('#vs-hy').value = '0'; panelEl.querySelector('#vs-hy-o').textContent = '0';
          panelEl.querySelector('#vs-hs').value = '100'; panelEl.querySelector('#vs-hs-o').textContent = '100%';
        }
        window.toast?.('Apresentador centralizado!');
      });
    }
    syncCamSlidersUi();
    syncSummaryUi();

    // Passo 1
    div.querySelectorAll('[data-theme]').forEach((b) => {
      b.onclick = () => {
        if (customBgMedia) { releaseMedia(customBgMedia, customBgUrl); customBgMedia = null; customBgUrl = ''; div.querySelector('#vs-bg-clear').hidden = true; }
        startCamAnim(Number(b.dataset.theme), state.camIdx);
        div.querySelectorAll('[data-theme]').forEach((x) => x.classList.toggle('active', x === b));
      };
    });
    // Atalhos 1–5 para câmeras virtuais (fora de inputs)
    if (!window._cdVsKeysBound) {
      window._cdVsKeysBound = true;
      window.addEventListener('keydown', (e) => {
        if (!active || e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.getElementById('modal')?.open || document.getElementById('cd-tpl-dlg')?.open || document.getElementById('cd-wheel-dlg')?.open || document.getElementById('flueDesigner')?.open) return;
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
        if (/^[1-4]$/.test(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          state.screenFullscreen = false;
          startCamAnim(state.theme, Number(e.key) - 1);
          window.__cdSyncScrFullUi?.();
        } else if (e.key === '5') {
          e.preventDefault();
          e.stopPropagation();
          state.screenFullscreen = true;
          window.__cdSyncScrFullUi?.();
        }
      });
    }
    div.querySelector('#vs-bg-file').onchange = async (e) => {
      const f = e.target.files?.[0]; if (!f) return; e.target.value = '';
      try {
        const res = await loadLocalMedia(f);
        releaseMedia(customBgMedia, customBgUrl);
        customBgMedia = res.el; customBgUrl = res.url;
        div.querySelector('#vs-bg-clear').hidden = false;
        window.toast?.('Seu cenário foi carregado!');
      } catch { window.toast?.('Formato inválido.'); }
    };
    div.querySelector('#vs-bg-clear').onclick = () => { releaseMedia(customBgMedia, customBgUrl); customBgMedia = null; customBgUrl = ''; div.querySelector('#vs-bg-clear').hidden = true; };
    div.querySelector('#vs-win-file').onchange = async (e) => {
      const files = e.target.files;
      if (!files?.length) return;
      await addWindowPlaylistFiles(files);
      e.target.value = '';
    };
    div.querySelector('#vs-win-sync').onclick = copyScreenPlaylistToWindow;
    div.querySelector('#vs-win-clear').onclick = clearWinPlaylist;
    div.querySelector('#vs-win-prev').onclick = () => advanceWinPlaylist(-1);
    div.querySelector('#vs-win-next').onclick = () => advanceWinPlaylist(1);
    div.querySelector('#vs-win-sec').onchange = (e) => {
      state.winImgSec = Math.max(2, Math.min(120, Number(e.target.value) || 8));
      e.target.value = String(state.winImgSec);
      scheduleWinPlaylistImage();
    };
    div.querySelector('#vs-win-auto').onchange = (e) => {
      state.winAuto = e.target.checked;
      syncWinVideoLoop();
      if (state.winAuto) scheduleWinPlaylistImage();
      else clearWinPlaylistTimer();
    };
    div.querySelector('#vs-win-pl-loop').onchange = (e) => { state.winPlLoop = e.target.checked; };
    div.querySelector('#vs-win-quad-mode').onchange = (e) => { state.winQuadMode = e.target.value; setTimeout(renderShotThumbs, 60); };
    div.querySelector('#vs-win-fit').onchange = (e) => { state.winFit = e.target.value; setTimeout(renderShotThumbs, 60); };
    div.querySelector('#vs-win-loop').onchange = (e) => { state.winLoop = e.target.checked; syncWinVideoLoop(); };
    div.querySelector('#vs-win-play').onclick = (e) => {
      if (!(windowBgMedia instanceof HTMLVideoElement)) return;
      if (windowBgMedia.paused) { windowBgMedia.play().catch(() => {}); e.target.textContent = '⏸ Pausar'; }
      else { windowBgMedia.pause(); e.target.textContent = '▶ Reproduzir'; }
    };
    div.querySelector('#vs-win-mute').onclick = (e) => {
      state.winMuted = !state.winMuted;
      if (windowBgMedia instanceof HTMLVideoElement) windowBgMedia.muted = state.winMuted;
      e.target.textContent = state.winMuted ? '🔇 Mutado' : '🔊 Áudio ON';
      e.target.style.borderColor = state.winMuted ? '' : '#17be80';
    };
    div.querySelector('#vs-win-vol').oninput = (e) => {
      state.winVol = Number(e.target.value);
      div.querySelector('#vs-win-vol-o').textContent = state.winVol + '%';
      if (windowBgMedia instanceof HTMLVideoElement) windowBgMedia.volume = Math.max(0, Math.min(1, state.winVol / 100));
    };
    div.querySelector('#vs-json-file').onchange = async (e) => {
      const f = e.target.files?.[0]; if (!f) return; e.target.value = '';
      try {
        const parsed = JSON.parse(await f.text());
        if (applyCustomSpec(parsed)) window.toast?.('Coordenadas do Guia JSON aplicadas!');
        else window.toast?.('JSON sem coordenadas screenQuad/windowQuad válidas.');
      } catch { window.toast?.('Arquivo JSON inválido.'); }
    };
    div.querySelector('#vs-dl-tpl').onclick = downloadStudioTemplate;
    div.querySelector('#vs-dl-json').onclick = downloadStudioJson;

    // Passo 2
    div.querySelectorAll('[data-hsrc]').forEach((b) => {
      b.onclick = async () => {
        const src = b.dataset.hsrc;
        state.hostSource = src;
        div.querySelectorAll('[data-hsrc]').forEach((x) => x.classList.toggle('active', x === b));
        div.querySelector('#vs-host-id-row').hidden = src !== 'castdeck';
        stopLongpipe();
        if (src === 'sample') {
          stopWebcam();
          setLpStatus('idle', 'Usando apresentador de exemplo (recorte pronto).');
        } else if (src === 'webcam') {
          setLpStatus('loading', 'Abrindo webcam…');
          const v = await startWebcam();
          if (v && state.cutout === 'longpipe') ensureLongpipe('webcam', v);
        } else if (src === 'castdeck') {
          stopWebcam();
          if (!state.hostId) state.hostId = div.querySelector('#vs-host-id').value;
          const el = getCastDeckDrawable(state.hostId);
          if (state.cutout === 'longpipe') ensureLongpipe('castdeck:' + state.hostId, el);
          else setLpStatus('idle', 'Fonte selecionada — escolha IA Longpipe ou Chroma.');
        }
      };
    });
    div.querySelector('#vs-host-id').onchange = (e) => {
      state.hostId = e.target.value;
      stopLongpipe();
      const el = getCastDeckDrawable(state.hostId);
      if (state.cutout === 'longpipe') ensureLongpipe('castdeck:' + state.hostId, el);
    };
    div.querySelectorAll('[data-cut]').forEach((b) => {
      b.onclick = () => {
        state.cutout = b.dataset.cut;
        div.querySelectorAll('[data-cut]').forEach((x) => x.classList.toggle('active', x === b));
        div.querySelector('#vs-tol-row').hidden = state.cutout !== 'chroma';
        stopLongpipe();
        if (state.cutout === 'chroma') setLpStatus('ok', 'Chroma Verde ativo — ajuste "Corte verde" abaixo.');
        else if (state.cutout === 'none') setLpStatus('idle', 'Sem remoção de fundo.');
        else if (state.hostSource !== 'sample') setLpStatus('loading', 'Ativando IA Longpipe…');
        syncSummaryUi();
      };
    });
    div.querySelector('#vs-tol').oninput = (e) => { state.chromaTol = Number(e.target.value); div.querySelector('#vs-tol-o').textContent = e.target.value; };
    div.querySelector('#vs-show-host').onchange = (e) => { state.showHost = e.target.checked; };
    div.querySelector('#vs-mirror').onchange = (e) => { state.hostMirror = e.target.checked; };
    div.querySelector('#vs-center').onclick = () => {
      state.hostX = 0; state.hostY = 0; state.hostScale = 100;
      div.querySelector('#vs-hx').value = '0'; div.querySelector('#vs-hx-o').textContent = '0';
      div.querySelector('#vs-hy').value = '0'; div.querySelector('#vs-hy-o').textContent = '0';
      div.querySelector('#vs-hs').value = '100'; div.querySelector('#vs-hs-o').textContent = '100%';
    };
    div.querySelector('#vs-hs').oninput = (e) => { state.hostScale = Number(e.target.value); div.querySelector('#vs-hs-o').textContent = e.target.value + '%'; };
    div.querySelector('#vs-hx').oninput = (e) => { state.hostX = Number(e.target.value); div.querySelector('#vs-hx-o').textContent = e.target.value; };
    div.querySelector('#vs-hy').oninput = (e) => { state.hostY = Number(e.target.value); div.querySelector('#vs-hy-o').textContent = e.target.value; };

    // Passo 3
    div.querySelectorAll('[data-ssrc]').forEach((b) => {
      b.onclick = () => {
        state.screenSource = b.dataset.ssrc;
        div.querySelectorAll('[data-ssrc]').forEach((x) => x.classList.toggle('active', x === b));
        syncSummaryUi();
        if (state.screenSource === 'castdeck' && !state.screenId) state.screenId = div.querySelector('#vs-scr-id').value;
      };
    });
    div.querySelector('#vs-scr-file').onchange = async (e) => {
      const files = e.target.files;
      if (!files?.length) return;
      await addPlaylistFiles(files);
      e.target.value = '';
    };
    div.querySelector('#vs-scr-clear').onclick = clearPlaylist;
    div.querySelector('#vs-pl-prev').onclick = () => advancePlaylist(-1);
    div.querySelector('#vs-pl-next').onclick = () => advancePlaylist(1);
    div.querySelector('#vs-pl-sec').onchange = (e) => {
      state.playlistImgSec = Math.max(2, Math.min(120, Number(e.target.value) || 8));
      e.target.value = String(state.playlistImgSec);
      schedulePlaylistImage();
    };
    div.querySelector('#vs-pl-auto').onchange = (e) => {
      state.playlistAuto = e.target.checked;
      syncVideoLoop();
      if (state.playlistAuto) schedulePlaylistImage();
      else clearPlaylistTimer();
    };
    div.querySelector('#vs-pl-loop').onchange = (e) => { state.playlistLoop = e.target.checked; };
    div.querySelector('#vs-scr-fit').onchange = (e) => { state.screenFit = e.target.value; };
    div.querySelector('#vs-scr-id').onchange = (e) => { state.screenId = e.target.value; };
    div.querySelector('#vs-scr-full').onclick = () => {
      state.screenFullscreen = !state.screenFullscreen;
      window.__cdSyncScrFullUi?.();
    };
    div.querySelector('#vs-vid-loop').onchange = (e) => {
      state.screenLoop = e.target.checked;
      syncVideoLoop();
    };
    div.querySelector('#vs-vid-play').onclick = (e) => {
      if (!(screenMedia instanceof HTMLVideoElement)) return;
      if (screenMedia.paused) { screenMedia.play().catch(() => {}); e.target.textContent = '⏸ Pausar'; }
      else { screenMedia.pause(); e.target.textContent = '▶ Reproduzir'; }
    };
    div.querySelector('#vs-vid-mute').onclick = (e) => {
      state.screenMuted = !state.screenMuted;
      if (screenMedia instanceof HTMLVideoElement) screenMedia.muted = state.screenMuted;
      e.target.textContent = state.screenMuted ? '🔇 Mutado' : '🔊 Áudio ON';
      e.target.style.borderColor = state.screenMuted ? '' : '#17be80';
    };
    div.querySelector('#vs-vid-vol').oninput = (e) => {
      state.screenVol = Number(e.target.value);
      div.querySelector('#vs-vid-vol-o').textContent = state.screenVol + '%';
      if (screenMedia instanceof HTMLVideoElement) screenMedia.volume = Math.max(0, Math.min(1, state.screenVol / 100));
    };
    div.querySelector('#vs-line').oninput = (e) => { state.line = e.target.value; };
    div.querySelector('#vs-title').oninput = (e) => { state.title = e.target.value; };
    div.querySelector('#vs-sub').oninput = (e) => { state.subtitle = e.target.value; };
    div.querySelector('#vs-brand').oninput = (e) => { state.brand = e.target.value || 'CAST'; };
    div.querySelector('#vs-brand-file').onchange = async (e) => {
      const f = e.target.files?.[0]; if (!f) return; e.target.value = '';
      try { const res = await loadLocalMedia(f); releaseMedia(brandImg, brandUrl); brandImg = res.el; brandUrl = res.url; div.querySelector('#vs-brand-clear').hidden = false; } catch { window.toast?.('Logo inválida.'); }
    };
    div.querySelector('#vs-brand-clear').onclick = () => { releaseMedia(brandImg, brandUrl); brandImg = null; brandUrl = ''; div.querySelector('#vs-brand-clear').hidden = true; };
    div.querySelector('#vs-desk').onchange = (e) => { state.deskOn = e.target.checked; syncSummaryUi(); };
    div.querySelector('#vs-ar-top').onchange = (e) => { state.drawArOnTop = e.target.checked; };
    return div;
  }

  async function toggle(force) {
    const next = force === undefined ? !active : !!force;
    if (next) {
      await ensureLoaded();
      active = true;
      document.body.classList.add('cd-virtual-mode');
      const p = buildPanel();
      if (p) p.hidden = false;
      document.getElementById('cd-nav-sports')?.classList.remove('active');
      document.getElementById('cd-nav-virtual')?.classList.add('active');
      const sc = document.getElementById('scope');
      if (sc) sc.style.opacity = '0';
      const hnt = document.getElementById('hint');
      if (hnt) { hnt.hidden = true; hnt.textContent = ''; }
      const lbl = document.getElementById('sourceLabel');
      if (lbl) {
        if (lbl.textContent && lbl.textContent !== 'Cenário Virtual 3D') prevSourceLabel = lbl.textContent;
        lbl.textContent = 'Cenário Virtual 3D';
      }
      if (!vsCanvas) { vsCanvas = document.createElement('canvas'); vsCanvas.width = 1280; vsCanvas.height = 720; vsCtx = vsCanvas.getContext('2d', { alpha: false }); }
      getHostWin()?.__castdeck?.castAr?.setVirtualSource?.(true, vsCanvas);
      setTimeout(renderShotThumbs, 80);
      if (!rafId) rafId = requestAnimationFrame(renderFrame);
    } else {
      active = false;
      document.body.classList.remove('cd-virtual-mode');
      if (panelEl) panelEl.hidden = true;
      getHostWin()?.__castdeck?.castAr?.setVirtualSource?.(false);
      stopLongpipe();
      stopWebcam();
      setDragMode(false);
      document.getElementById('cd-nav-virtual')?.classList.remove('active');
      document.getElementById('cd-nav-sports')?.classList.add('active');
      const lbl = document.getElementById('sourceLabel');
      if (lbl && lbl.textContent === 'Cenário Virtual 3D') lbl.textContent = prevSourceLabel || 'CastDeck (ao vivo)';
      const sc = document.getElementById('scope');
      if (sc) sc.style.opacity = '';
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      window.__castArStartSports?.();
    }
    return active;
  }

  window.CastArVirtualSet = {
    toggle,
    showStep,
    isActive: () => active,
    downloadTemplate: downloadStudioTemplate,
    setTheme: (t) => startCamAnim(Number(t) || 4, state.camIdx),
    setCam: (i) => startCamAnim(state.theme, Math.max(0, Math.min(3, Number(i) || 0))),
    toggleScreenFullscreen: (on) => { state.screenFullscreen = on === undefined ? !state.screenFullscreen : !!on; return state.screenFullscreen; },
    addPlaylistFiles,
    addWindowPlaylistFiles,
    copyScreenPlaylistToWindow,
    applyCustomSpec,
    nextScreen: () => advancePlaylist(1),
    prevScreen: () => advancePlaylist(-1),
    nextWindow: () => advanceWinPlaylist(1),
    prevWindow: () => advanceWinPlaylist(-1),
    renderBackgroundTick: (now) => { if (active) renderOnce(now || performance.now()); },
    getState: () => ({
      active,
      step: activeStep,
      theme: state.theme,
      camIdx: state.camIdx,
      hostSource: state.hostSource,
      cutout: state.cutout,
      screenFullscreen: state.screenFullscreen,
      screenFit: state.screenFit,
      screenMuted: state.screenMuted,
      screenVol: state.screenVol,
      screenTime: screenMedia instanceof HTMLVideoElement ? screenMedia.currentTime : 0,
      playlistCount: screenPlaylist.length,
      playlistIdx,
      winQuadMode: state.winQuadMode,
      winFit: state.winFit,
      winMuted: state.winMuted,
      winVol: state.winVol,
      winPlaylistCount: windowPlaylist.length,
      winPlaylistIdx,
      hasCustomSpec: !!customSpec,
      hasWindowBg: !!windowBgMedia,
      lpStatus,
      lpBackend,
    }),
  };
})();

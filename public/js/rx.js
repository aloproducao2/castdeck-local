// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// CastLink Receiver — Monitor de Referência Broadcast (multi-sinal WebRTC, VU estéreo dBFS GPU,
// gráficos Canvas 2D 60s, Safe Areas SMPTE, saída limpa HDMI/SDI e IFB isolado).
import { Signaling, Peer, loadIce } from './rtc.js';
import { t, getLang, setLang, applyDomI18n } from './rx-i18n.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const RECENT_KEY = 'castlink.rx.recent.v1';
const PREFS_KEY = 'castlink.rx.prefs.v1';
const HIST_LEN = 60;

const qs = new URLSearchParams(location.search);
// Suporta tanto /rx/<token> (local/LAN) quanto /b/<bridge>/rx/<token> (Ponte VPS externa)
const BRIDGE_PREFIX = (/^(\/b\/[^/]+)/.exec(location.pathname)?.[1]) || '';
const pathMatch = /(?:^|\/)rx\/([^/?#]+)/.exec(location.pathname);
const TOKEN = pathMatch ? decodeURIComponent(pathMatch[1]) : (qs.get('token') || '');
const IS_LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname);
const apiUrl = (p) => `${BRIDGE_PREFIX}${p}`;
const CLEAN_MODE = qs.get('clean') === '1' || qs.get('clean') === 'true';
const CLEAN_OUT = qs.get('out') || 'pgm';
const CLIENT_MODE = qs.get('mode') === 'pc' ? 'pc' : 'web';

let prefs = {
  pgmSinkId: '', ifbSinkId: '', tbMicId: '',
  pgmVol: 0.85, ifbVol: 1, pgmMute: false,
  safe: false, grid3: false, hud: false, fill: false, hideUmd: false, hideUi: false,
  sigVol: {}, sigSink: {}, sigMute: {}, sigFill: {}, cleanPin: false,
};
let activeCleanOut = CLEAN_OUT;
let audioOutputsCache = [];
let wakeLock = null;
let reconnectTimer = null;
let reconnectBackoffMs = 2000;
let lastVideoTime = -1;
let lastVideoMoveAt = Date.now();
let disconnectedSince = 0;
let cleanHudTimer = null;
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch {}
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} };

let sig = null;
let peer = null;
let rxInfo = null;
let catalog = [];
let subscribed = new Set();
let streamsBySrc = new Map();
let rxMap = [];
let pendingTracks = [];
let tally = { pgm: 'pgm', pvw: '', live: false, rec: false };
let soloSrc = null;
let activeTab = 'multiview';
let activeAudioSrc = 'pgm';
let cueHistory = [];
let cueTimer = null;
let localOutputs = null;
let statsTimer = null;
let splashDone = false;
let audioUnlocked = false;
let lastDiag = null;
let toneCtx = null;
let toneOsc = null;

// Histórico leve para sparklines (60 amostras @ 1 Hz)
const histMbps = new Float32Array(HIST_LEN);
const histFps = new Float32Array(HIST_LEN);
const histRtt = new Float32Array(HIST_LEN);
let histPtr = 0;
let peakMbps = 0;

// VU Estéreo real via Web Audio Analyser (zero re-roteamento, zero latência)
let vuCtx = null;
const vuNodes = new Map(); // src -> { source, splitter, aL, aR, bufL, bufR, trackId }
let pkHoldL = 0;
let pkHoldR = 0;
let pkDropL = 0;
let pkDropR = 0;
let clipLatched = false;
let lastVuTick = 0;

// IFB isolado
let ifbCtx = null;
let ifbGain = null;
let ifbAudioDest = null;
let ifbAudioEl = null;
let ifbNextAt = 0;
let tbTalking = false;
let tbStream = null;
let tbCtx = null;
let tbProc = null;
let tbLevel = 0;

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function pcmToBase64(float32) {
  const i16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const v = Math.max(-1, Math.min(1, float32[i]));
    i16[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  const bytes = new Uint8Array(i16.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToFloat32(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const i16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const f32 = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 0x8000;
  return f32;
}

// ===================== PREFERÊNCIAS DE MONITOR =====================
function formatDb(linear) {
  if (linear <= 0.001) return '-∞ dB';
  return `${(20 * Math.log10(linear)).toFixed(1)} dB`;
}

function applyVolumeReadouts() {
  const pct = `${Math.round(prefs.pgmVol * 100)}%`;
  const vDeck = $('#rx-deck-vol');
  const vVu = $('#rx-vu-vol');
  const vPgm = $('#rx-pgm-vol');
  if (vDeck) vDeck.value = String(prefs.pgmVol);
  if (vVu) vVu.value = String(prefs.pgmVol);
  if (vPgm) vPgm.value = String(prefs.pgmVol);
  const deckVal = $('#rx-deck-vol-val');
  if (deckVal) deckVal.textContent = prefs.pgmMute ? 'MUTE' : pct;
  const vuVal = $('#rx-vu-vol-pct');
  if (vuVal) vuVal.textContent = prefs.pgmMute ? 'MUTE' : pct;
  const pgmVal = $('#rx-pgm-vol-pct');
  if (pgmVal) pgmVal.textContent = prefs.pgmMute ? 'MUTE' : `${pct} · ${formatDb(prefs.pgmVol)}`;
  const ifbVal = $('#rx-ifb-vol-pct');
  if (ifbVal) ifbVal.textContent = `${Math.round(prefs.ifbVol * 100)}%`;
  const ico = $('#rx-ico-vol');
  if (ico) {
    ico.innerHTML = prefs.pgmMute || prefs.pgmVol <= 0.005
      ? `<path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>`
      : `<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>`;
  }
}

function applyMonitorPrefs() {
  document.body.classList.toggle('show-safe', !!prefs.safe);
  document.body.classList.toggle('show-grid', !!prefs.grid3);
  document.body.classList.toggle('fit-cover', !!prefs.fill);
  document.body.classList.toggle('hide-umd', !!prefs.hideUmd);
  document.body.classList.toggle('hide-ui', !!prefs.hideUi);
  const restoreBtn = $('#rx-restore-ui');
  if (restoreBtn) restoreBtn.hidden = !prefs.hideUi;
  $('#rx-tool-safe')?.classList.toggle('active', !!prefs.safe);
  $('#rx-tool-grid')?.classList.toggle('active', !!prefs.grid3);
  $('#rx-tool-hud')?.classList.toggle('active', !!prefs.hud);
  $('#rx-tool-fit')?.classList.toggle('active', !!prefs.fill);
  const fitLbl = $('#rx-tool-fit-lbl');
  if (fitLbl) fitLbl.textContent = t(prefs.fill ? 'Fill' : 'Fit');
  $('#rx-tool-umd')?.classList.toggle('active', !prefs.hideUmd);
  const hud = $('#rx-hud');
  if (hud) hud.hidden = !prefs.hud;
  if (prefs.hud && lastDiag) updateTelemetryDom(lastDiag);
  const muteChk = $('#rx-pgm-mute');
  if (muteChk) muteChk.checked = !!prefs.pgmMute;
  $('#rx-deck-mute')?.classList.toggle('muted', !!prefs.pgmMute);
  applyVolumeReadouts();
}

function toggleTestTone() {
  const btn = $('#rx-btn-tone');
  if (toneOsc) {
    try { toneOsc.stop(); } catch {}
    try { toneCtx?.close(); } catch {}
    toneOsc = null; toneCtx = null;
    btn?.classList.remove('primary');
    return;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    toneCtx = new AC();
    toneOsc = toneCtx.createOscillator();
    const g = toneCtx.createGain();
    toneOsc.frequency.value = 1000;
    g.gain.value = Math.pow(10, -18 / 20) * Math.max(0.05, prefs.pgmVol); // -18 dBFS EBU
    toneOsc.connect(g);
    g.connect(toneCtx.destination);
    toneOsc.start();
    btn?.classList.add('primary');
  } catch {}
}

function saveQcSnapshot() {
  const src = soloSrc || activeAudioSrc || 'pgm';
  const vid = document.querySelector(`.rx-tile[data-src="${CSS.escape(src)}"] video`) || document.querySelector('.rx-tile video');
  if (!vid || !vid.videoWidth) return;
  try {
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height);
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `castlink-qc-${src}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    a.click();
  } catch {}
}

// ===================== SPLASH ANIMATION =====================
function runSplash() {
  const splash = $('#rx-splash');
  if (!splash) return;
  if (CLEAN_MODE) { splash.remove(); splashDone = true; return; }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phaseEl = $('#rx-splash-phase');
  const finish = () => {
    if (splashDone) return;
    splashDone = true;
    splash.classList.add('leaving');
    setTimeout(() => splash.remove(), 400);
  };
  splash.addEventListener('click', finish, { once: true });
  if (reduced) return setTimeout(finish, 160);
  setTimeout(() => { if (phaseEl) phaseEl.textContent = 'LOCKED'; }, 640);
  setTimeout(() => { if (phaseEl) phaseEl.textContent = 'READY'; }, 1200);
  setTimeout(finish, 1720);
}

// ===================== TIMECODE =====================
function startTimecode() {
  const el = $('#rx-tc');
  if (!el) return;
  const pad = (n) => String(n).padStart(2, '0');
  setInterval(() => {
    const d = new Date();
    const f = Math.floor((d.getMilliseconds() / 1000) * 30);
    el.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}:${pad(f)}`;
  }, 100);
}

// ===================== VU ESTÉREO dBFS (GPU transform-only, ~30 Hz) =====================
function ensureVuNode(src, stream) {
  if (CLEAN_MODE) return null;
  const track = stream?.getAudioTracks?.()[0];
  if (!track) return null;
  const cur = vuNodes.get(src);
  if (cur && cur.trackId === track.id) return cur;
  try {
    if (!vuCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      vuCtx = new AC();
    }
    if (vuCtx.state === 'suspended' && audioUnlocked) vuCtx.resume().catch(() => {});
    const ms = new MediaStream([track]);
    const source = vuCtx.createMediaStreamSource(ms);
    const splitter = vuCtx.createChannelSplitter(2);
    const aL = vuCtx.createAnalyser();
    const aR = vuCtx.createAnalyser();
    aL.fftSize = 256; aR.fftSize = 256;
    aL.smoothingTimeConstant = 0.25; aR.smoothingTimeConstant = 0.25;
    source.connect(splitter);
    splitter.connect(aL, 0);
    splitter.connect(aR, 1);
    const node = { source, splitter, aL, aR, bufL: new Uint8Array(aL.fftSize), bufR: new Uint8Array(aR.fftSize), trackId: track.id };
    vuNodes.set(src, node);
    return node;
  } catch {
    return null;
  }
}

function measureRmsAndPeak(analyser, buf) {
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    const a = v < 0 ? -v : v;
    sum += v * v;
    if (a > peak) peak = a;
  }
  return { rms: Math.sqrt(sum / buf.length), peak };
}

function ampToNormDb(amp) {
  if (amp <= 0.0008) return 0;
  const db = 20 * Math.log10(amp);
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

function vuLoop(ts) {
  if (!CLEAN_MODE && !document.hidden && streamsBySrc.size > 0 && ts - lastVuTick >= 33) { // ~30 fps GPU leve, zero trabalho em aba oculta
    lastVuTick = ts;
    const elL = $('#rx-vu-l');
    const elR = $('#rx-vu-r');
    const pkElL = $('#rx-pk-l');
    const pkElR = $('#rx-pk-r');
    const dbEl = $('#rx-vu-db');
    const clipEl = $('#rx-vu-clip');
    const vuH = elL?.parentElement?.clientHeight || 120;

    let masterL = 0;
    let masterR = 0;
    let masterPeak = 0;

    for (const [src, slot] of streamsBySrc.entries()) {
      const node = ensureVuNode(src, slot.stream);
      let l = 0;
      let r = 0;
      if (node) {
        const mL = measureRmsAndPeak(node.aL, node.bufL);
        const mR = measureRmsAndPeak(node.aR, node.bufR);
        l = ampToNormDb(mL.rms * 1.414);
        r = ampToNormDb(mR.rms * 1.414);
        if (src === activeAudioSrc || (!streamsBySrc.has(activeAudioSrc) && src === 'pgm')) {
          masterL = l;
          masterR = r;
          masterPeak = Math.max(mL.peak, mR.peak);
        }
      }
      const miniL = document.querySelector(`[data-vu-l="${CSS.escape(src)}"]`);
      const miniR = document.querySelector(`[data-vu-r="${CSS.escape(src)}"]`);
      if (miniL) miniL.style.transform = `scaleX(${l.toFixed(3)})`;
      if (miniR) miniR.style.transform = `scaleX(${r.toFixed(3)})`;
    }

    if (elL) elL.style.transform = `scaleY(${masterL.toFixed(3)})`;
    if (elR) elR.style.transform = `scaleY(${masterR.toFixed(3)})`;

    if (masterL >= pkHoldL) { pkHoldL = masterL; pkDropL = ts + 900; }
    else if (ts > pkDropL) pkHoldL = Math.max(0, pkHoldL - 0.025);
    if (masterR >= pkHoldR) { pkHoldR = masterR; pkDropR = ts + 900; }
    else if (ts > pkDropR) pkHoldR = Math.max(0, pkHoldR - 0.025);

    if (pkElL) { pkElL.style.opacity = pkHoldL > 0.02 ? '1' : '0'; pkElL.style.transform = `translateY(${-(pkHoldL * vuH).toFixed(1)}px)`; }
    if (pkElR) { pkElR.style.opacity = pkHoldR > 0.02 ? '1' : '0'; pkElR.style.transform = `translateY(${-(pkHoldR * vuH).toFixed(1)}px)`; }

    if (masterPeak >= 0.99 && !clipLatched) {
      clipLatched = true;
      clipEl?.classList.add('hot');
    }
    if (dbEl) {
      const db = masterPeak > 0.001 ? 20 * Math.log10(masterPeak) : -Infinity;
      dbEl.textContent = Number.isFinite(db) ? `${db.toFixed(1)}` : '-∞';
      dbEl.style.color = db > -3 ? '#fca5a5' : db > -12 ? '#fde68a' : '#8b9bb0';
    }
    // Talkback bar
    if (tbTalking) {
      const tbEl = $('#rx-tb-vu');
      if (tbEl) tbEl.style.transform = `scaleX(${Math.min(1, tbLevel).toFixed(3)})`;
    }
  }
  requestAnimationFrame(vuLoop);
}

// ===================== SPARKLINE CHARTS (Canvas 2D, 1 Hz) =====================
function pushSample(mbps, fps, rtt) {
  histMbps[histPtr] = mbps || 0;
  histFps[histPtr] = fps || 0;
  histRtt[histPtr] = rtt || 0;
  histPtr = (histPtr + 1) % HIST_LEN;
  if ((mbps || 0) > peakMbps) peakMbps = mbps;
}

function drawSparkline(canvas, data, { max, color, fill, gridLines = 2, target = null }) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // hairlines
  ctx.strokeStyle = 'rgba(139, 155, 176, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= gridLines; i++) {
    const y = Math.round((h * i) / (gridLines + 1)) + 0.5;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  if (target != null && max > 0) {
    const yt = h - Math.max(0, Math.min(1, target / max)) * (h - 6) - 3;
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(0, yt); ctx.lineTo(w, yt); ctx.stroke();
    ctx.setLineDash([]);
  }

  const step = w / (HIST_LEN - 1);
  ctx.beginPath();
  for (let i = 0; i < HIST_LEN; i++) {
    const val = data[(histPtr + i) % HIST_LEN];
    const x = i * step;
    const y = h - Math.max(0, Math.min(1, val / max)) * (h - 6) - 3;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // area fill
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function updateTelemetryDom(statsObj) {
  if (!statsObj) return;
  if (prefs.hud) {
    $('#rx-hud-mbps').textContent = `${statsObj.mbps.toFixed(1)} Mbps`;
    $('#rx-hud-fps').textContent = `${statsObj.fps ?? 0} fps`;
    $('#rx-hud-rtt').textContent = `RTT ${statsObj.rttMs != null ? statsObj.rttMs + 'ms' : '—'}`;
    $('#rx-hud-loss').textContent = `LOSS ${statsObj.lossPct.toFixed(1)}%`;
    $('#rx-hud-drop').textContent = `DROP ${statsObj.dropped}`;
  }
  if (activeTab === 'diag') {
    $('#rx-kpi-mbps').textContent = statsObj.mbps.toFixed(1);
    $('#rx-kpi-fps').textContent = String(statsObj.fps ?? 0);
    $('#rx-kpi-rtt').textContent = statsObj.rttMs != null ? String(statsObj.rttMs) : '—';
    $('#rx-kpi-loss').textContent = statsObj.lossPct.toFixed(1);
    $('#rx-peak-mbps').textContent = `pico ${peakMbps.toFixed(1)} Mbps`;
    $('#rx-peak-rtt').textContent = `jitter ${statsObj.jitterMs != null ? statsObj.jitterMs + ' ms' : '—'}`;
    const dg = $('#rx-diag-grid');
    if (dg) {
      dg.innerHTML = [
        ['ICE', statsObj.iceState],
        [t('Transporte'), statsObj.usingTurn ? 'TURN Relay' : t('Direto (P2P)')],
        [t('Codec'), statsObj.codec || '—'],
        [t('Decoder'), statsObj.decoder || 'Hardware/WebRTC'],
        [t('Resolução'), statsObj.width ? `${statsObj.width}×${statsObj.height} @ ${statsObj.fps ?? '—'} fps` : '—'],
        [t('Drops'), String(statsObj.dropped)],
        [t('Jitter'), statsObj.jitterMs != null ? `${statsObj.jitterMs} ms` : '—'],
        [t('Modo'), t(CLIENT_MODE === 'pc' ? 'App Desktop' : 'Navegador')],
      ].map(([k, v]) => `<div class="rx-diag-row"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join('');
    }
  }
}

function renderCharts() {
  const mMax = Math.max(8, Math.ceil(peakMbps * 1.25));
  const optsM = { max: mMax, color: '#22d3ee', fill: 'rgba(34, 211, 238, 0.14)' };
  const optsF = { max: 70, color: '#22c55e', fill: 'rgba(34, 197, 94, 0.12)', target: 60 };
  const optsR = { max: Math.max(40, Math.ceil(Math.max(...histRtt) * 1.3)), color: '#f59e0b', fill: 'rgba(245, 158, 11, 0.14)' };
  if (activeTab === 'diag') {
    drawSparkline($('#rx-cv-mbps'), histMbps, optsM);
    drawSparkline($('#rx-cv-fps'), histFps, optsF);
    drawSparkline($('#rx-cv-rtt'), histRtt, optsR);
  }
  if (prefs.hud) {
    drawSparkline($('#rx-cv-mbps-hud'), histMbps, optsM);
    drawSparkline($('#rx-cv-fps-hud'), histFps, optsF);
  }
}

// ===================== RECENTES / ENTRY =====================
function saveRecent(info) {
  if (!TOKEN || !info) return;
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((x) => x.token !== TOKEN);
    arr.unshift({ token: TOKEN, name: info.name, studioName: info.studioName, ts: Date.now() });
    localStorage.setItem(RECENT_KEY, JSON.stringify(arr.slice(0, 6)));
  } catch {}
}

async function showEntry() {
  $('#rx-entry').hidden = false;
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (arr.length) {
      $('#rx-entry-recent').hidden = false;
      $('#rx-entry-recent-list').innerHTML = arr.map((r) => `
        <a class="rx-recent-item" href="${BRIDGE_PREFIX}/rx/${encodeURIComponent(r.token)}">
          <strong>${escapeHtml(r.name || 'Receptor')}</strong>
          <span>${escapeHtml(r.studioName || '')} →</span>
        </a>
      `).join('');
    }
  } catch {}
  if (IS_LOCAL_HOST) {
    try {
      const r = await fetch(apiUrl('/api/rx/local/outputs'), { cache: 'no-store' });
      if (r.ok) {
        const hw = await r.json();
        const dl = hw.decklink?.devices?.length || 0;
        $('#rx-entry-hw').textContent = dl
          ? `${dl} placa(s) Blackmagic DeckLink detectada(s) neste PC`
          : 'HDMI / Multi-monitor pronto · Nenhuma DeckLink detectada';
      }
    } catch {}
  }
  $('#rx-entry-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = ($('#rx-entry-input')?.value || '').trim();
    if (!raw) return;
    if (/^https?:\/\//i.test(raw)) { location.href = raw; return; }
    location.href = `${BRIDGE_PREFIX}/rx/${encodeURIComponent(raw)}`;
  });
}

// ===================== HARDWARE / AUDIO DEVICES =====================
async function probeLocalOutputs(refresh = false) {
  if (!IS_LOCAL_HOST) { localOutputs = null; renderRouting(); return; }
  try {
    const r = await fetch(apiUrl(`/api/rx/local/outputs${refresh ? '?refresh=1' : ''}`), { cache: 'no-store' });
    if (r.ok) {
      localOutputs = await r.json();
      sig?.send({ type: 'rx-outputs', outputs: localOutputs.decklink?.devices || [] });
      renderRouting();
    }
  } catch { localOutputs = null; }
}

async function refreshAudioDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    const setFallback = (sel, lbl) => { if (sel) sel.innerHTML = `<option value="">${lbl}</option>`; };
    setFallback($('#rx-ifb-sink'), 'Saída padrão (Fone IFB)');
    setFallback($('#rx-pgm-sink'), 'Saída padrão (Monitor PGM)');
    setFallback($('#rx-tb-mic'), 'Microfone padrão');
    return;
  }
  let list = [];
  try { list = await navigator.mediaDevices.enumerateDevices(); } catch {}
  const outs = list.filter((d) => d.kind === 'audiooutput');
  const ins = list.filter((d) => d.kind === 'audioinput');
  audioOutputsCache = outs;
  const fill = (sel, items, cur, fallback) => {
    if (!sel) return;
    sel.innerHTML = `<option value="">${escapeHtml(fallback)}</option>` + items.map((d) =>
      `<option value="${escapeHtml(d.deviceId)}" ${d.deviceId === cur ? 'selected' : ''}>${escapeHtml(d.label || 'Dispositivo')}</option>`
    ).join('');
  };
  fill($('#rx-ifb-sink'), outs, prefs.ifbSinkId, t('Saída padrão (Fone IFB)'));
  fill($('#rx-pgm-sink'), outs, prefs.pgmSinkId, t('Saída padrão (Monitor PGM)'));
  fill($('#rx-tb-mic'), ins, prefs.tbMicId, t('Microfone padrão'));
  fill($('#rx-ch-sink'), outs, prefs.sigSink?.[activeCleanOut] || '', t('Saída padrão do sistema'));
  if (!CLEAN_MODE && activeTab === 'audio') renderAudioSoloList();
  checkAudioIsolationWarning();
}

function checkAudioIsolationWarning() {
  const warn = $('#rx-audio-warn');
  if (!warn) return;
  warn.hidden = !(prefs.ifbSinkId && prefs.pgmSinkId && prefs.ifbSinkId === prefs.pgmSinkId);
}

// ===================== IFB ENGINE (ESTRITAMENTE ISOLADO) =====================
function ensureIfbAudio() {
  if (!ifbCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ifbCtx = new AC({ sampleRate: 16000 });
    ifbGain = ifbCtx.createGain();
    ifbGain.gain.value = prefs.ifbVol;
    if (ifbCtx.createMediaStreamDestination) {
      ifbAudioDest = ifbCtx.createMediaStreamDestination();
      ifbGain.connect(ifbAudioDest);
      ifbAudioEl = new Audio();
      ifbAudioEl.autoplay = true;
      ifbAudioEl.srcObject = ifbAudioDest.stream;
      if (prefs.ifbSinkId && ifbAudioEl.setSinkId) ifbAudioEl.setSinkId(prefs.ifbSinkId).catch(() => {});
      ifbAudioEl.play().catch(() => {});
    } else {
      ifbGain.connect(ifbCtx.destination);
    }
  }
  if (ifbCtx.state === 'suspended') ifbCtx.resume().catch(() => {});
  return ifbCtx;
}

function playIfbChunk(b64, sr = 16000) {
  if (CLEAN_MODE || document.hidden) return;
  try {
    const ctx = ensureIfbAudio();
    if (!ctx || !ifbGain) return;
    const samples = base64ToFloat32(b64);
    if (!samples.length) return;
    const buf = ctx.createBuffer(1, samples.length, sr);
    buf.copyToChannel(samples, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ifbGain);
    src.onended = () => { try { src.disconnect(); } catch {} };
    const now = ctx.currentTime;
    if (ifbNextAt < now || ifbNextAt > now + 0.6) ifbNextAt = now + 0.04;
    src.start(ifbNextAt);
    ifbNextAt += buf.duration;
  } catch {}
}

async function startTalkback() {
  if (CLEAN_MODE || tbTalking || !rxInfo?.allowTalkback) return;
  try {
    tbStream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: prefs.tbMicId ? { exact: prefs.tbMicId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const AC = window.AudioContext || window.webkitAudioContext;
    tbCtx = new AC({ sampleRate: 16000 });
    const src = tbCtx.createMediaStreamSource(tbStream);
    tbProc = tbCtx.createScriptProcessor(1024, 1, 1);
    tbTalking = true;
    sig?.send({ type: 'rx-ifb-talk', on: true });
    $('#rx-btn-ptt')?.classList.add('active');
    tbProc.onaudioprocess = (ev) => {
      if (!tbTalking) return;
      const ch = ev.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
      tbLevel = Math.sqrt(sum / ch.length) * 4.2;
      sig?.send({ type: 'rx-ifb-audio', data: pcmToBase64(ch), sr: tbCtx?.sampleRate || 16000 });
    };
    src.connect(tbProc);
    tbProc.connect(tbCtx.destination);
    refreshAudioDevices();
  } catch { stopTalkback(); }
}

function stopTalkback() {
  if (!tbTalking && !tbStream) return;
  tbTalking = false; tbLevel = 0;
  sig?.send({ type: 'rx-ifb-talk', on: false });
  $('#rx-btn-ptt')?.classList.remove('active');
  const tbEl = $('#rx-tb-vu');
  if (tbEl) tbEl.style.transform = 'scaleX(0)';
  try { tbProc?.disconnect(); } catch {}
  try { tbCtx?.close(); } catch {}
  try { tbStream?.getTracks().forEach((t) => t.stop()); } catch {}
  tbProc = null; tbCtx = null; tbStream = null;
}

// ===================== DEIXAS / CUES =====================
function showCue(msg) {
  if (CLEAN_MODE) return;
  const text = String(msg?.text || '').trim();
  if (!text) return;
  const level = msg.level || 'info';
  cueHistory.unshift({ text, level, ts: Date.now() });
  cueHistory = cueHistory.slice(0, 20);
  renderCueHistory();
  const banner = $('#rx-cue-banner');
  if (!banner) return;
  banner.className = `rx-cue-banner level-${level}`;
  $('#rx-cue-tag').textContent = level === 'cue' ? 'NO AR' : level === 'warn' ? 'ATENÇÃO' : 'ESTÚDIO';
  $('#rx-cue-text').textContent = text;
  banner.hidden = false;
  clearTimeout(cueTimer);
  const dur = Number(msg.durationMs) || 8000;
  if (dur > 0) cueTimer = setTimeout(() => { banner.hidden = true; }, dur);
}

function renderCueHistory() {
  const el = $('#rx-cue-history');
  if (!el) return;
  if (!cueHistory.length) { el.innerHTML = `<span class="rx-hint">${escapeHtml(t('Nenhuma deixa recebida ainda.'))}</span>`; return; }
  el.innerHTML = cueHistory.map((c) => `
    <div class="rx-cue-item level-${escapeHtml(c.level)}">${escapeHtml(c.text)}<time class="mono">${new Date(c.ts).toLocaleTimeString()}</time></div>
  `).join('');
}

// ===================== SINALIZAÇÃO & WEBRTC =====================
function setLock(state, label) {
  const pill = $('#rx-lock-pill');
  const txt = $('#rx-lock-label');
  if (pill) pill.className = `rx-lock-pill ${state}`;
  if (txt) txt.textContent = label;
}

function showFatal(title, msg) {
  $('#rx-fatal-title').textContent = title;
  $('#rx-fatal-msg').textContent = msg;
  $('#rx-fatal').hidden = false;
  $('#rx-app').hidden = true;
}

function disposeVuNode(src) {
  const n = vuNodes.get(src);
  if (!n) return;
  try { n.source?.disconnect(); } catch {}
  try { n.splitter?.disconnect(); } catch {}
  vuNodes.delete(src);
}

function disposeAllVuNodes() {
  for (const src of [...vuNodes.keys()]) disposeVuNode(src);
}

function disposePeerStatsCache(p) {
  if (!p) return;
  for (const k of Object.keys(p)) {
    if (k.startsWith('_prev_')) delete p[k];
  }
}

async function requestWakeLock() {
  try {
    if (!('wakeLock' in navigator) || wakeLock) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { wakeLock = null; }
}

function scheduleReconnect(reason = 'watchdog') {
  if (sig?.closedByUser || reconnectTimer) return;
  const delay = Math.min(30_000, reconnectBackoffMs);
  reconnectBackoffMs = Math.min(30_000, Math.round(reconnectBackoffMs * 1.8));
  console.warn(`[rx-24/7] reconectando em ${delay}ms (${reason})`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (sig?.closedByUser) return;
    hardResetMediaState();
    connectWs(sessionStorage.getItem(`rx.ticket.${TOKEN}`) || '');
  }, delay);
}

function hardResetMediaState() {
  disposeAllVuNodes();
  for (const slot of streamsBySrc.values()) {
    try { slot.stream?.getTracks?.().forEach((tr) => slot.stream.removeTrack(tr)); } catch {}
  }
  streamsBySrc.clear();
  pendingTracks = [];
  if (CLEAN_MODE) {
    const cv = $('#rx-clean-video');
    if (cv) cv.srcObject = null;
  } else {
    $$('.rx-tile video').forEach((v) => { v.srcObject = null; });
  }
  disposePeerStatsCache(peer);
}

function runPeriodicGc() {
  const now = Date.now();
  // descarta tracks pendentes velhos (>15s) ou acima de 32
  pendingTracks = pendingTracks.filter((pt) => !pt.at || now - pt.at < 15_000).slice(-32);
  // descarta VU nodes e streams que não estão mais assinados
  for (const src of [...vuNodes.keys()]) {
    if (!subscribed.has(src)) disposeVuNode(src);
  }
  for (const [src, slot] of [...streamsBySrc.entries()]) {
    if (!subscribed.has(src)) {
      try { slot.stream?.getTracks?.().forEach((tr) => slot.stream.removeTrack(tr)); } catch {}
      streamsBySrc.delete(src);
    }
  }
  // descarta chaves _prev_* antigas de SSRCs removidos
  if (peer?.pc) {
    peer.pc.getStats().then((rep) => {
      const activeIds = new Set();
      rep.forEach((s) => { if (s.type === 'inbound-rtp') activeIds.add(`_prev_${s.id}`); });
      for (const k of Object.keys(peer)) {
        if (k.startsWith('_prev_') && !activeIds.has(k)) delete peer[k];
      }
    }).catch(() => {});
  }
  if (cueHistory.length > 20) cueHistory = cueHistory.slice(0, 20);
}

let watchdogStarted = false;
function startWatchdog24x7() {
  if (watchdogStarted) return;
  watchdogStarted = true;
  setInterval(() => {
    if (sig?.closedByUser) return;
    const vid = CLEAN_MODE
      ? $('#rx-clean-video')
      : (document.querySelector(`.rx-tile[data-src="${CSS.escape(soloSrc || activeAudioSrc || 'pgm')}"] video`) || document.querySelector('.rx-tile video'));
    const st = peer?.pc?.iceConnectionState || '';
    if (st === 'connected' || st === 'completed') {
      disconnectedSince = 0;
      reconnectBackoffMs = 2000;
    } else if (st === 'failed' || st === 'disconnected' || st === 'closed') {
      if (!disconnectedSince) disconnectedSince = Date.now();
      else if (Date.now() - disconnectedSince > 12_000) {
        disconnectedSince = Date.now();
        scheduleReconnect(`ice:${st}`);
        return;
      }
    }
    if (vid && vid.srcObject) {
      const hasLive = vid.srcObject.getVideoTracks().some((t) => t.readyState === 'live');
      if (hasLive && vid.paused && vid.readyState >= 2) {
        safePlayVideo(vid, CLEAN_MODE ? !prefs.sigMute?.[activeCleanOut] : false);
      }
      if (hasLive && !vid.paused) {
        if (vid.currentTime !== lastVideoTime) {
          lastVideoTime = vid.currentTime;
          lastVideoMoveAt = Date.now();
        } else if (Date.now() - lastVideoMoveAt > 25_000) {
          lastVideoMoveAt = Date.now();
          scheduleReconnect('video-frozen');
        }
      }
    }
    // limpa pendingTracks expirados a cada ciclo
    const now = Date.now();
    if (pendingTracks.length) pendingTracks = pendingTracks.filter((pt) => !pt.at || now - pt.at < 15_000).slice(-32);
  }, 10_000);
  // GC leve de cache/memória a cada 30 min para operação 24/7
  setInterval(runPeriodicGc, 30 * 60_000);
  // Mantém tela/HDMI acordada 24/7
  requestWakeLock();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) requestWakeLock();
  });
}

function applyCleanPrefs() {
  const root = $('#rx-clean-root');
  const vid = $('#rx-clean-video');
  if (!root || !vid) return;
  const fill = !!prefs.sigFill?.[activeCleanOut];
  root.classList.toggle('fit-cover', fill);
  root.classList.toggle('hud-pinned', !!prefs.cleanPin);
  const fitLbl = $('#rx-ch-fit-lbl');
  if (fitLbl) fitLbl.textContent = t(fill ? 'Fill' : 'Fit');
  $('#rx-ch-pin')?.classList.toggle('active', !!prefs.cleanPin);
  const muted = !!prefs.sigMute?.[activeCleanOut];
  const vol = prefs.sigVol?.[activeCleanOut] ?? 1;
  vid.volume = Math.max(0, Math.min(1, vol));
  const vInp = $('#rx-ch-vol');
  if (vInp) vInp.value = String(vol);
  const vVal = $('#rx-ch-vol-val');
  if (vVal) vVal.textContent = muted ? 'MUTE' : `${Math.round(vol * 100)}%`;
  $('#rx-ch-mute')?.classList.toggle('muted', muted);
  const sinkId = prefs.sigSink?.[activeCleanOut] || prefs.pgmSinkId || '';
  if (vid.setSinkId && sinkId !== vid._lastSink) {
    vid._lastSink = sinkId;
    vid.setSinkId(sinkId).catch(() => {});
  }
  const cName = $('#rx-ch-name');
  if (cName) {
    const info = catalog.find((c) => c.src === activeCleanOut);
    cName.textContent = info?.label || activeCleanOut.toUpperCase();
  }
  const selSink = $('#rx-ch-sink');
  if (selSink) {
    if (!selSink.options.length) {
      selSink.innerHTML = `<option value="">${escapeHtml(t('Saída padrão do sistema'))}</option>` + audioOutputsCache.map((d) =>
        `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || 'Dispositivo')}</option>`
      ).join('');
    }
    selSink.value = prefs.sigSink?.[activeCleanOut] || '';
  }
  const selSrc = $('#rx-ch-src');
  if (selSrc) {
    const items = catalog.length ? catalog : [{ src: activeCleanOut, label: activeCleanOut.toUpperCase() }];
    selSrc.innerHTML = items.map((s) => `<option value="${escapeHtml(s.src)}" ${s.src === activeCleanOut ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('');
  }
  if (muted) vid.muted = true;
  else if (vid.srcObject) safePlayVideo(vid, true);
}

function showCleanHudBriefly() {
  const root = $('#rx-clean-root');
  if (!root) return;
  root.classList.add('hud-open');
  document.body.classList.remove('rx-clean-cursor-hide');
  clearTimeout(cleanHudTimer);
  if (!prefs.cleanPin) {
    cleanHudTimer = setTimeout(() => {
      root.classList.remove('hud-open');
      document.body.classList.add('rx-clean-cursor-hide');
    }, 2400);
  }
}

function bindCleanHud() {
  const root = $('#rx-clean-root');
  if (!root) return;
  document.addEventListener('mousemove', showCleanHudBriefly, { passive: true });
  document.addEventListener('touchstart', showCleanHudBriefly, { passive: true });
  $('#rx-clean-video')?.addEventListener('dblclick', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  $('#rx-ch-unmute')?.addEventListener('click', () => {
    audioUnlocked = false;
    unlockAudio();
    $('#rx-ch-unmute').hidden = true;
  });
  $('#rx-ch-mute')?.addEventListener('click', () => {
    unlockAudio();
    if (!prefs.sigMute) prefs.sigMute = {};
    prefs.sigMute[activeCleanOut] = !prefs.sigMute[activeCleanOut];
    savePrefs();
    applyCleanPrefs();
  });
  $('#rx-ch-vol')?.addEventListener('input', (e) => {
    unlockAudio();
    if (!prefs.sigVol) prefs.sigVol = {};
    const v = Math.max(0, Math.min(1, Number(e.target.value)));
    prefs.sigVol[activeCleanOut] = v;
    if (v > 0 && prefs.sigMute?.[activeCleanOut]) prefs.sigMute[activeCleanOut] = false;
    savePrefs();
    applyCleanPrefs();
  });
  $('#rx-ch-sink')?.addEventListener('change', (e) => {
    if (!prefs.sigSink) prefs.sigSink = {};
    prefs.sigSink[activeCleanOut] = e.target.value;
    savePrefs();
    applyCleanPrefs();
  });
  $('#rx-ch-src')?.addEventListener('change', (e) => {
    const next = e.target.value;
    if (!next || next === activeCleanOut) return;
    activeCleanOut = next;
    subscribed = new Set([activeCleanOut]);
    const u = new URL(location.href);
    u.searchParams.set('out', next);
    history.replaceState(null, '', u.toString());
    const cv = $('#rx-clean-video');
    if (cv) cv.srcObject = null;
    sig?.send({ type: 'rx-subscribe', signals: [activeCleanOut] });
    applyCleanPrefs();
  });
  $('#rx-ch-fit')?.addEventListener('click', () => {
    if (!prefs.sigFill) prefs.sigFill = {};
    prefs.sigFill[activeCleanOut] = !prefs.sigFill[activeCleanOut];
    savePrefs();
    applyCleanPrefs();
  });
  $('#rx-ch-pin')?.addEventListener('click', () => {
    prefs.cleanPin = !prefs.cleanPin;
    savePrefs();
    applyCleanPrefs();
    showCleanHudBriefly();
  });
  $('#rx-ch-recon')?.addEventListener('click', () => {
    hardResetMediaState();
    connectWs(sessionStorage.getItem(`rx.ticket.${TOKEN}`) || '');
  });
  $('#rx-ch-fs')?.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
}

function showAudioUnlockBanner(show) {
  const btn = $('#rx-btn-unlock-audio');
  if (btn) btn.hidden = !show;
  if (CLEAN_MODE) {
    const cu = $('#rx-ch-unmute');
    if (cu) cu.hidden = !show;
  }
}

async function safePlayVideo(vid, wantAudio = false) {
  if (!vid) return;
  if (!wantAudio || !audioUnlocked) {
    vid.muted = true;
    try { await vid.play(); } catch {}
    if (wantAudio && !audioUnlocked) {
      vid.muted = false;
      try { await vid.play(); audioUnlocked = true; showAudioUnlockBanner(false); }
      catch { vid.muted = true; vid.play().catch(() => {}); showAudioUnlockBanner(true); }
    }
    return;
  }
  vid.muted = false;
  try { await vid.play(); showAudioUnlockBanner(false); }
  catch { audioUnlocked = false; vid.muted = true; vid.play().catch(() => {}); showAudioUnlockBanner(true); }
}

function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  showAudioUnlockBanner(false);
  try { vuCtx?.resume?.().catch(() => {}); } catch {}
  try { ifbCtx?.resume?.().catch(() => {}); } catch {}
  if (CLEAN_MODE) safePlayVideo($('#rx-clean-video'), true);
  else syncAudioElements();
}

function matchEntryForTrack(track, streams, transceiver) {
  const mid = transceiver?.mid || null;
  const sid = streams?.[0]?.id || null;
  const tid = track?.id || null;
  return rxMap.find((e) =>
    (mid && (e.vMid === mid || e.aMid === mid)) ||
    (tid && (e.vTrackId === tid || e.aTrackId === tid)) ||
    (sid && e.streamId === sid)
  ) || null;
}

function attachTrack(track, streams, transceiver) {
  // Otimização de fluidez e baixa latência no Chromium
  try { if (track.kind === 'video') track.contentHint = 'motion'; } catch {}
  try { if (transceiver?.receiver && 'playoutDelayHint' in transceiver.receiver) transceiver.receiver.playoutDelayHint = 0.03; } catch {}
  const entry = matchEntryForTrack(track, streams, transceiver);
  if (!entry) {
    pendingTracks.push({ track, streams, transceiver, at: Date.now() });
    if (pendingTracks.length > 32) pendingTracks.splice(0, pendingTracks.length - 32);
    return;
  }
  if (CLEAN_MODE) {
    if (entry.src !== activeCleanOut) return;
    const vid = $('#rx-clean-video');
    if (vid) {
      const ms = vid.srcObject instanceof MediaStream ? vid.srcObject : new MediaStream();
      // Higiene 24/7: remove tracks antigas/encerradas do mesmo tipo antes de adicionar a nova
      for (const old of [...ms.getTracks()]) {
        if (old.kind === track.kind && (old.id !== track.id || old.readyState === 'ended')) ms.removeTrack(old);
      }
      if (!ms.getTracks().some((t) => t.id === track.id)) ms.addTrack(track);
      vid.srcObject = ms;
      applyCleanPrefs();
      if (!prefs.sigMute?.[activeCleanOut]) safePlayVideo(vid, true);
      else safePlayVideo(vid, false);
    }
    return;
  }
  let slot = streamsBySrc.get(entry.src);
  if (!slot) {
    slot = { src: entry.src, label: entry.label || entry.src, kind: entry.kind || 'iso', stream: new MediaStream() };
    streamsBySrc.set(entry.src, slot);
  }
  // Higiene 24/7: evita acúmulo de tracks antigas no MediaStream
  for (const old of [...slot.stream.getTracks()]) {
    if (old.kind === track.kind && (old.id !== track.id || old.readyState === 'ended')) slot.stream.removeTrack(old);
  }
  if (!slot.stream.getTracks().some((t) => t.id === track.id)) slot.stream.addTrack(track);
  ensureVuNode(entry.src, slot.stream);
  renderGrid();
  syncAudioElements();
}

function applyRxMap(entries) {
  rxMap = Array.isArray(entries) ? entries : [];
  const still = [];
  for (const pt of pendingTracks) {
    if (matchEntryForTrack(pt.track, pt.streams, pt.transceiver)) attachTrack(pt.track, pt.streams, pt.transceiver);
    else still.push(pt);
  }
  pendingTracks = still;
  renderGrid();
}

function createPeer(hostId) {
  try { peer?.close(); } catch {}
  pendingTracks = [];
  peer = new Peer({ id: hostId, polite: true, signal: (data) => sig?.send({ type: 'signal', to: hostId, data }) });
  peer.pc.addEventListener('track', (ev) => attachTrack(ev.track, ev.streams, ev.transceiver));
  peer.addEventListener('state', (e) => {
    const st = e.detail;
    if (st === 'connected') setLock('ok', 'LOCKED');
    else if (st === 'failed' || st === 'disconnected') setLock('err', st.toUpperCase());
    else setLock('', st.toUpperCase());
  });
}

function connectWs(ticket = '', pin = '') {
  if (sig) { try { sig.close(); } catch {} }
  sig = new Signaling();
  setLock('', 'CONECTANDO');
  sig.on('welcome', (m) => {
    rxInfo = m.receiver || rxInfo;
    saveRecent(rxInfo);
    if (!CLEAN_MODE) {
      $('#rx-app').hidden = false;
      $('#rx-pin-gate').hidden = true;
      $('#rx-fatal').hidden = true;
      $('#rx-top-name').textContent = rxInfo?.name || 'CastLink Receiver';
      $('#rx-top-studio').textContent = rxInfo?.studioName || 'Estúdio conectado';
      $('#rx-talkback-box').hidden = !rxInfo?.allowTalkback;
    } else {
      $('#rx-clean-root').hidden = false;
      $('#rx-pin-gate').hidden = true;
    }
    if (m.hostId) createPeer(m.hostId);
    if (CLEAN_MODE) { subscribed = new Set([activeCleanOut]); applyCleanPrefs(); }
    else if (!subscribed.size) subscribed = new Set(['pgm']);
    sig.send({ type: 'rx-subscribe', signals: [...subscribed] });
    probeLocalOutputs(false);
    refreshAudioDevices();
    startStatsLoop();
  });
  sig.on('host-online', (m) => {
    if (m.hostId) createPeer(m.hostId);
    if (subscribed.size) sig.send({ type: 'rx-subscribe', signals: [...subscribed] });
  });
  sig.on('host-offline', () => setLock('err', 'ESTÚDIO OFFLINE'));
  sig.on('signal', (m) => {
    if (m.data?.rxMap) { applyRxMap(m.data.rxMap); return; }
    peer?.handle(m.data);
  });
  sig.on('rx-catalog', (m) => {
    catalog = Array.isArray(m.signals) ? m.signals : [];
    if (CLEAN_MODE) applyCleanPrefs();
    renderSignalChips();
    renderGrid();
    renderRouting();
  });
  sig.on('rx-tally', (m) => {
    tally = { pgm: m.pgm || 'pgm', pvw: m.pvw || '', live: !!m.live, rec: !!m.rec };
    $('#rx-onair-pill').hidden = !tally.live;
    $('#rx-rec-pill').hidden = !tally.rec;
    updateTallyClasses();
  });
  sig.on('rx-prompt', (m) => showCue(m));
  sig.on('rx-ifb-state', (m) => {
    $('#rx-ifb-incoming')?.classList.toggle('talking', !!m.hostTalking);
    const txt = $('#rx-ifb-status-txt');
    if (txt) txt.textContent = m.hostTalking ? 'ESTÚDIO FALANDO NO IFB' : 'Estúdio em silêncio';
    const dot = $('#rx-ifb-nav-dot');
    if (dot) dot.hidden = !m.hostTalking;
  });
  sig.on('rx-ifb-audio', (m) => playIfbChunk(m.data, m.sr || 16000));
  sig.on('rx-revoked', () => {
    sig.closedByUser = true;
    try { peer?.close(); } catch {}
    showFatal('Acesso revogado', 'Este link do CastLink Receiver foi revogado pelo estúdio.');
  });
  sig.on('error', (m) => {
    if (['rx-revoked', 'bad-token', 'no-studio'].includes(m.code)) {
      sig.closedByUser = true;
      showFatal('Acesso negado', m.message || 'Link inválido.');
    }
  });
  sig.connect({ type: 'join', role: 'receiver', token: TOKEN, ticket, pin, mode: CLIENT_MODE, ua: navigator.userAgent.slice(0, 100) });
}

// ===================== RENDERIZAÇÃO =====================
function updateTallyClasses() {
  $$('.rx-tile').forEach((tile) => {
    const src = tile.dataset.src;
    tile.classList.toggle('tally-pgm', src === 'pgm' || src === tally.pgm);
    tile.classList.toggle('tally-pvw', src === 'pvw' || (tally.pvw && src === tally.pvw));
  });
}

function renderSignalChips() {
  const host = $('#rx-sigbar-chips');
  if (!host) return;
  const list = catalog.length ? catalog : [{ src: 'pgm', label: 'PGM' }];
  host.innerHTML = list.map((s) => `
    <button type="button" class="rx-sigchip ${subscribed.has(s.src) ? 'on' : ''}" data-sig-toggle="${escapeHtml(s.src)}">${escapeHtml(s.label)}</button>
  `).join('');
  host.querySelectorAll('[data-sig-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const src = btn.dataset.sigToggle;
      if (subscribed.has(src)) {
        if (subscribed.size === 1) return;
        subscribed.delete(src);
        streamsBySrc.delete(src);
        disposeVuNode(src);
        if (soloSrc === src) soloSrc = null;
      } else {
        subscribed.add(src);
      }
      sig?.send({ type: 'rx-subscribe', signals: [...subscribed] });
      renderSignalChips();
      renderGrid();
      renderRouting();
    });
  });
}

function gridColsClass(n) {
  if (soloSrc || n <= 1) return 'cols-1';
  if (n <= 4) return 'cols-2';
  if (n <= 6) return 'cols-3';
  return 'cols-4';
}

function renderGrid() {
  if (CLEAN_MODE) return;
  const grid = $('#rx-grid');
  if (!grid) return;
  const srcs = soloSrc && subscribed.has(soloSrc) ? [soloSrc] : [...subscribed];
  grid.className = `rx-grid ${gridColsClass(srcs.length)}`;
  const catMap = new Map(catalog.map((x) => [x.src, x]));

  $$('.rx-tile', grid).forEach((t) => { if (!srcs.includes(t.dataset.src)) t.remove(); });

  for (const src of srcs) {
    let tile = grid.querySelector(`.rx-tile[data-src="${CSS.escape(src)}"]`);
    const info = catMap.get(src) || { label: src.toUpperCase() };
    const slot = streamsBySrc.get(src);
    if (!tile) {
      tile = document.createElement('div');
      tile.className = 'rx-tile';
      tile.dataset.src = src;
      tile.innerHTML = `
        <video autoplay playsinline muted></video>
        <div class="rx-overlay-safe"><div class="rx-safe-action"></div><div class="rx-safe-title"></div><div class="rx-safe-cross"></div></div>
        <div class="rx-overlay-grid"></div>
        <div class="rx-tile-wait">${escapeHtml(t('AGUARDANDO SINAL'))}</div>
        <div class="rx-tile-top">
          <button type="button" class="rx-tbtn" data-act="solo">${escapeHtml(t('Solo'))}</button>
          <button type="button" class="rx-tbtn" data-act="audio">${escapeHtml(t('Áudio'))}</button>
          <button type="button" class="rx-tbtn" data-act="clean" title="${escapeHtml(t('HDMI / Telas (Saída Limpa)'))}">${escapeHtml(t('HDMI'))}</button>
        </div>
        <div class="rx-umd">
          <div class="rx-umd-left">
            <span class="rx-tally-chip">${src === 'pgm' ? 'PGM' : src === 'pvw' ? 'PVW' : 'ISO'}</span>
            <strong class="rx-umd-name">${escapeHtml(info.label)}</strong>
          </div>
          <div class="rx-umd-right">
            <span class="rx-umd-stats mono" data-stats-for="${escapeHtml(src)}">—</span>
            <div class="rx-mini-vu-pair">
              <div class="rx-mini-vu"><i data-vu-l="${escapeHtml(src)}"></i></div>
              <div class="rx-mini-vu"><i data-vu-r="${escapeHtml(src)}"></i></div>
            </div>
          </div>
        </div>
      `;
      tile.querySelector('[data-act="solo"]').addEventListener('click', () => { soloSrc = soloSrc === src ? null : src; renderGrid(); });
      tile.querySelector('[data-act="audio"]').addEventListener('click', () => { unlockAudio(); activeAudioSrc = src; syncAudioElements(); renderGrid(); });
      tile.querySelector('[data-act="clean"]').addEventListener('click', () => openCleanPopup(src));
      tile.addEventListener('dblclick', () => { soloSrc = soloSrc === src ? null : src; renderGrid(); });
      grid.appendChild(tile);
    }
    tile.classList.toggle('solo', soloSrc === src);
    tile.querySelector('[data-act="solo"]').classList.toggle('active', soloSrc === src);
    tile.querySelector('[data-act="audio"]').classList.toggle('active', activeAudioSrc === src && !prefs.pgmMute);
    const vid = tile.querySelector('video');
    const wait = tile.querySelector('.rx-tile-wait');
    if (slot?.stream && slot.stream.getVideoTracks().length) {
      const wantAudio = src === activeAudioSrc && !prefs.pgmMute;
      if (vid.srcObject !== slot.stream || vid.paused) {
        if (vid.srcObject !== slot.stream) vid.srcObject = slot.stream;
        safePlayVideo(vid, wantAudio);
      }
      wait.hidden = true;
    } else {
      wait.hidden = false;
    }
  }
  updateTallyClasses();
}

function syncAudioElements() {
  if (CLEAN_MODE) { applyCleanPrefs(); return; }
  for (const [src] of streamsBySrc.entries()) {
    const vid = document.querySelector(`.rx-tile[data-src="${CSS.escape(src)}"] video`);
    if (!vid) continue;
    const active = src === activeAudioSrc && !prefs.pgmMute && !prefs.sigMute?.[src];
    const trim = prefs.sigVol?.[src] ?? 1;
    vid.volume = Math.max(0, Math.min(1, prefs.pgmVol * trim));
    const sinkId = prefs.sigSink?.[src] || prefs.pgmSinkId || '';
    if (vid.setSinkId && sinkId !== vid._lastSink) {
      vid._lastSink = sinkId;
      vid.setSinkId(sinkId).catch(() => {});
    }
    if (active) safePlayVideo(vid, true);
    else { vid.muted = true; if (vid.paused && vid.srcObject) vid.play().catch(() => {}); }
  }
  renderAudioSoloList();
}

function renderAudioSoloList() {
  const el = $('#rx-audio-solo-list');
  if (!el) return;
  const sinkOpts = (cur) => `<option value="">${escapeHtml(t('Saída padrão do sistema'))}</option>` + audioOutputsCache.map((d) =>
    `<option value="${escapeHtml(d.deviceId)}" ${d.deviceId === cur ? 'selected' : ''}>${escapeHtml(d.label || 'Dispositivo')}</option>`
  ).join('');
  el.innerHTML = [...subscribed].map((src) => {
    const trim = prefs.sigVol?.[src] ?? 1;
    const curSink = prefs.sigSink?.[src] || '';
    return `
      <div class="rx-route-row col">
        <div class="rx-route-row-top">
          <strong>${escapeHtml((catalog.find((c) => c.src === src)?.label) || src)}</strong>
          <button type="button" class="rx-btn xs ${activeAudioSrc === src ? 'primary' : ''}" data-aud-sel="${escapeHtml(src)}">${escapeHtml(t(activeAudioSrc === src ? 'Ouvindo' : 'Ouvir'))}</button>
        </div>
        <div class="rx-sig-vol-row">
          <input type="range" min="0" max="1" step="0.01" value="${trim}" data-sig-vol="${escapeHtml(src)}" aria-label="${escapeHtml(src)}">
          <span class="mono">${Math.round(trim * 100)}%</span>
        </div>
        <select class="rx-sig-sink-sel" data-sig-sink="${escapeHtml(src)}" title="${escapeHtml(t('Saída de áudio'))}">${sinkOpts(curSink)}</select>
      </div>
    `;
  }).join('');
  el.querySelectorAll('[data-aud-sel]').forEach((b) => b.addEventListener('click', () => {
    unlockAudio(); activeAudioSrc = b.dataset.audSel; syncAudioElements(); renderGrid();
  }));
  el.querySelectorAll('[data-sig-vol]').forEach((inp) => inp.addEventListener('input', (e) => {
    const s = e.target.dataset.sigVol;
    const v = Number(e.target.value);
    if (!prefs.sigVol) prefs.sigVol = {};
    prefs.sigVol[s] = v;
    savePrefs();
    const lbl = e.target.nextElementSibling;
    if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
    const vid = document.querySelector(`.rx-tile[data-src="${CSS.escape(s)}"] video`);
    if (vid) vid.volume = Math.max(0, Math.min(1, prefs.pgmVol * v));
  }));
  el.querySelectorAll('[data-sig-sink]').forEach((sel) => sel.addEventListener('change', (e) => {
    const s = e.target.dataset.sigSink;
    if (!prefs.sigSink) prefs.sigSink = {};
    prefs.sigSink[s] = e.target.value;
    savePrefs();
    const vid = document.querySelector(`.rx-tile[data-src="${CSS.escape(s)}"] video`);
    if (vid?.setSinkId) {
      vid._lastSink = e.target.value || prefs.pgmSinkId || '';
      vid.setSinkId(vid._lastSink).catch(() => {});
    }
  }));
}

function openCleanPopup(src) {
  const url = `${location.origin}${BRIDGE_PREFIX}/rx/${encodeURIComponent(TOKEN)}?out=${encodeURIComponent(src)}&clean=1`;
  window.open(url, `castlink_clean_${src}`, 'popup=yes,width=1280,height=720,menubar=no,toolbar=no,location=no,status=no');
}

function renderRouting() {
  const hdmi = $('#rx-route-hdmi-list');
  if (hdmi) {
    const srcs = catalog.length ? catalog : [{ src: 'pgm', label: 'PGM — Programa' }];
    hdmi.innerHTML = srcs.map((s) => `
      <div class="rx-route-row">
        <div><strong>${escapeHtml(s.label)}</strong><small>${escapeHtml(s.sub || s.src)}</small></div>
        <button type="button" class="rx-btn xs primary" data-open-hdmi="${escapeHtml(s.src)}">${escapeHtml(t('Abrir limpa'))}</button>
      </div>
    `).join('');
    hdmi.querySelectorAll('[data-open-hdmi]').forEach((b) => b.addEventListener('click', () => openCleanPopup(b.dataset.openHdmi)));
  }
  const sdi = $('#rx-route-sdi-list');
  if (sdi) {
    const devs = localOutputs?.decklink?.devices || [];
    if (!devs.length) {
      sdi.innerHTML = `<p class="rx-hint">${escapeHtml(t('Nenhuma placa Blackmagic DeckLink detectada neste PC. Execute o CastLink Receiver na máquina com a placa instalada.'))}</p>`;
    } else {
      const ok = !!localOutputs?.decklink?.outputHelperAvailable;
      sdi.innerHTML = devs.map((d) => `
        <div class="rx-route-row">
          <div><strong>${escapeHtml(d.name)}</strong><small>${ok ? 'Helper IDeckLinkOutput pronto' : 'Helper não encontrado'}</small></div>
          <span class="mono" style="font-size:10px;color:#67e8f9">SDI #${d.index}</span>
        </div>
      `).join('');
    }
  }
}

// ===================== TELEMETRIA WEBRTC (1 Hz leve) =====================
function startStatsLoop() {
  clearInterval(statsTimer);
  statsTimer = setInterval(async () => {
    if (!peer?.pc) return;
    try {
      const rep = await peer.pc.getStats();
      let rttMs = null;
      let usingTurn = false;
      let totalMbps = 0;
      let bestW = null;
      let bestH = null;
      let bestFps = null;
      let dropped = 0;
      let jitterMs = null;
      let codecName = '';
      let decoder = '';
      let lost = 0;
      let recvd = 0;

      const codecs = new Map();
      rep.forEach((s) => { if (s.type === 'codec') codecs.set(s.id, s.mimeType || ''); });

      const perSrc = new Map();
      const midToSrc = new Map();
      const trackToSrc = new Map();
      for (const e of rxMap) {
        if (e.vMid) midToSrc.set(e.vMid, e.src);
        if (e.vTrackId) trackToSrc.set(e.vTrackId, e.src);
      }

      rep.forEach((s) => {
        if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.currentRoundTripTime != null) {
          rttMs = Math.round(s.currentRoundTripTime * 1000);
        }
        if (s.type === 'local-candidate' && s.candidateType === 'relay') usingTurn = true;
        if (s.type === 'inbound-rtp' && s.kind === 'video') {
          const now = s.timestamp || Date.now();
          const key = `_prev_${s.id}`;
          const prev = peer[key];
          let mbps = 0;
          if (prev && now > prev.t) {
            const bps = ((s.bytesReceived - prev.b) * 8) / ((now - prev.t) / 1000);
            if (bps >= 0) mbps = bps / 1_000_000;
          }
          peer[key] = { b: s.bytesReceived || 0, t: now };
          totalMbps += mbps;
          const w = s.frameWidth || null;
          const h = s.frameHeight || null;
          const fps = s.framesPerSecond ? Math.round(s.framesPerSecond) : null;
          if (w) bestW = w;
          if (h) bestH = h;
          if (fps != null) bestFps = fps;
          dropped += Number(s.framesDropped || 0);
          if (s.jitter != null) jitterMs = Number((s.jitter * 1000).toFixed(1));
          if (s.decoderImplementation) decoder = s.decoderImplementation;
          const mime = codecs.get(s.codecId) || '';
          if (mime) codecName = mime.replace(/^video\//i, '').toUpperCase();
          lost += Number(s.packetsLost || 0);
          recvd += Number(s.packetsReceived || 0);
          const matchedSrc = (s.mid && midToSrc.get(s.mid)) || (s.trackIdentifier && trackToSrc.get(s.trackIdentifier)) || null;
          if (matchedSrc) perSrc.set(matchedSrc, { w, h, fps, mbps });
        }
      });

      const lossPct = lost + recvd > 0 ? (lost / (lost + recvd)) * 100 : 0;
      const statsObj = {
        rttMs, fps: bestFps, mbps: Number(totalMbps.toFixed(2)),
        lossPct: Number(lossPct.toFixed(2)), width: bestW, height: bestH,
        dropped, jitterMs, codec: codecName, decoder,
        activeStreams: subscribed.size, iceState: peer.pc.iceConnectionState, usingTurn,
      };
      lastDiag = statsObj;
      pushSample(totalMbps, bestFps || 0, rttMs || 0);

      if (rttMs != null && peer.pc.connectionState === 'connected') setLock('ok', `LOCKED · ${rttMs} ms`);
      if (CLEAN_MODE) {
        const dot = $('#rx-ch-dot');
        if (dot) dot.className = `rx-ch-dot ${peer.pc.connectionState === 'connected' ? 'ok' : 'err'}`;
        const cs = $('#rx-ch-stats');
        if (cs) cs.textContent = `${bestW ? `${bestW}×${bestH}` : '—'} · ${bestFps ?? '—'}fps · ${totalMbps.toFixed(1)}Mbps · ${rttMs != null ? rttMs + 'ms' : '—'}`;
      }
      const bars = $('#rx-sig-bars');
      if (bars) {
        const q = peer.pc.connectionState !== 'connected' ? 0 : (lossPct > 4 || (rttMs ?? 0) > 250) ? 1 : (lossPct > 1.5 || (rttMs ?? 0) > 120) ? 2 : ((rttMs ?? 0) > 40) ? 3 : 4;
        bars.className = `rx-sig-bars q-${q}`;
      }
      const cb = $('#rx-codec-badge');
      if (cb && codecName) { cb.textContent = codecName; cb.hidden = false; }
      const rb = $('#rx-res-badge');
      if (rb && bestW) { rb.textContent = `${bestW}×${bestH}@${bestFps ?? '—'}`; rb.hidden = false; }

      sig?.send({ type: 'rx-stats', stats: statsObj, streams: [...subscribed] });

      // UMD individual por sinal
      for (const src of subscribed) {
        const el = document.querySelector(`[data-stats-for="${CSS.escape(src)}"]`);
        if (!el) continue;
        const ps = perSrc.get(src);
        if (ps && ps.w) el.textContent = `${ps.w}×${ps.h} · ${ps.fps ?? '—'}fps · ${ps.mbps.toFixed(1)}Mbps`;
        else if (ps) el.textContent = `${ps.fps ?? '—'}fps · ${ps.mbps.toFixed(1)}Mbps`;
        else el.textContent = 'Aguardando…';
      }

      updateTelemetryDom(statsObj);
      renderCharts();
    } catch {}
  }, 1000);
}

// ===================== NAVEGAÇÃO / EVENTOS =====================
function switchTab(tab) {
  activeTab = tab;
  $$('.rx-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.rxTab === tab));
  const rail = $('#rx-rail');
  if (tab === 'multiview') { rail.hidden = true; return; }
  rail.hidden = false;
  $$('.rx-pane', rail).forEach((p) => { p.hidden = p.dataset.rxPane !== tab; });
  if (tab === 'routing') renderRouting();
  if (tab === 'audio') { refreshAudioDevices(); renderAudioSoloList(); }
  if (tab === 'ifb') refreshAudioDevices();
  if (tab === 'diag') { updateTelemetryDom(lastDiag); renderCharts(); }
}

function bindUi() {
  $$('.rx-nav-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.rxTab)));
  $('#rx-btn-fs')?.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  $('#rx-btn-reconnect')?.addEventListener('click', () => { hardResetMediaState(); connectWs(sessionStorage.getItem(`rx.ticket.${TOKEN}`) || ''); });
  $('#rx-btn-force-ice')?.addEventListener('click', () => { hardResetMediaState(); connectWs(sessionStorage.getItem(`rx.ticket.${TOKEN}`) || ''); });
  $('#rx-btn-probe')?.addEventListener('click', () => probeLocalOutputs(true));
  $('#rx-cue-close')?.addEventListener('click', () => { $('#rx-cue-banner').hidden = true; });
  $('#rx-fatal-retry')?.addEventListener('click', () => location.reload());
  $('#rx-vu-clip')?.addEventListener('click', () => { clipLatched = false; $('#rx-vu-clip')?.classList.remove('hot'); });
  $('#rx-hud-close')?.addEventListener('click', () => { prefs.hud = false; savePrefs(); applyMonitorPrefs(); });

  $('#rx-tool-safe')?.addEventListener('click', () => { prefs.safe = !prefs.safe; savePrefs(); applyMonitorPrefs(); });
  $('#rx-tool-grid')?.addEventListener('click', () => { prefs.grid3 = !prefs.grid3; savePrefs(); applyMonitorPrefs(); });
  $('#rx-tool-hud')?.addEventListener('click', () => { prefs.hud = !prefs.hud; savePrefs(); applyMonitorPrefs(); renderCharts(); });
  $('#rx-tool-fit')?.addEventListener('click', () => { prefs.fill = !prefs.fill; savePrefs(); applyMonitorPrefs(); });
  $('#rx-tool-umd')?.addEventListener('click', () => { prefs.hideUmd = !prefs.hideUmd; savePrefs(); applyMonitorPrefs(); });

  $('#rx-deck-mute')?.addEventListener('click', () => { unlockAudio(); prefs.pgmMute = !prefs.pgmMute; savePrefs(); applyMonitorPrefs(); syncAudioElements(); renderGrid(); });
  const onVol = (v) => { unlockAudio(); prefs.pgmVol = Math.max(0, Math.min(1, Number(v))); if (prefs.pgmVol > 0 && prefs.pgmMute) prefs.pgmMute = false; savePrefs(); applyMonitorPrefs(); syncAudioElements(); };
  $('#rx-deck-vol')?.addEventListener('input', (e) => onVol(e.target.value));
  $('#rx-vu-vol')?.addEventListener('input', (e) => onVol(e.target.value));
  $('#rx-pgm-vol')?.addEventListener('input', (e) => onVol(e.target.value));
  $('#rx-master-vu')?.addEventListener('wheel', (e) => {
    e.preventDefault();
    onVol(prefs.pgmVol + (e.deltaY < 0 ? 0.04 : -0.04));
  }, { passive: false });
  $('#rx-pgm-mute')?.addEventListener('change', (e) => { unlockAudio(); prefs.pgmMute = e.target.checked; savePrefs(); applyMonitorPrefs(); syncAudioElements(); renderGrid(); });
  $('#rx-btn-tone')?.addEventListener('click', () => { unlockAudio(); toggleTestTone(); });
  $('#rx-tool-snap')?.addEventListener('click', () => saveQcSnapshot());
  $('#rx-btn-hide-ui')?.addEventListener('click', () => { prefs.hideUi = true; savePrefs(); applyMonitorPrefs(); });
  $('#rx-restore-ui')?.addEventListener('click', () => { prefs.hideUi = false; savePrefs(); applyMonitorPrefs(); });
  const langSel = $('#rx-lang-sel');
  if (langSel) {
    langSel.value = getLang();
    langSel.addEventListener('change', (e) => {
      setLang(e.target.value);
      applyMonitorPrefs();
      if (lastDiag?.rttMs != null && peer?.pc?.connectionState === 'connected') setLock('ok', `LOCKED · ${lastDiag.rttMs} ms`);
      else if (peer?.pc?.connectionState !== 'connected') setLock('', t('CONECTANDO'));
      renderRouting();
      renderAudioSoloList();
      renderCueHistory();
      refreshAudioDevices();
      updateTelemetryDom(lastDiag);
      $$('.rx-tile-wait').forEach((el) => { el.textContent = t('AGUARDANDO SINAL'); });
    });
  }

  $('#rx-ifb-sink')?.addEventListener('change', (e) => { prefs.ifbSinkId = e.target.value; savePrefs(); if (ifbAudioEl?.setSinkId) ifbAudioEl.setSinkId(prefs.ifbSinkId).catch(() => {}); checkAudioIsolationWarning(); });
  $('#rx-pgm-sink')?.addEventListener('change', (e) => { prefs.pgmSinkId = e.target.value; savePrefs(); syncAudioElements(); checkAudioIsolationWarning(); });
  $('#rx-tb-mic')?.addEventListener('change', (e) => { prefs.tbMicId = e.target.value; savePrefs(); });
  $('#rx-ifb-vol')?.addEventListener('input', (e) => { prefs.ifbVol = Number(e.target.value); savePrefs(); applyVolumeReadouts(); if (ifbGain) ifbGain.gain.value = prefs.ifbVol; });
  $('#rx-btn-ptt')?.addEventListener('click', () => { unlockAudio(); if (tbTalking) stopTalkback(); else startTalkback(); });
  $('#rx-btn-unlock-audio')?.addEventListener('click', () => unlockAudio());
  $('#rx-btn-copy-diag')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(JSON.stringify({ rx: rxInfo?.name, subscribed: [...subscribed], tally, stats: lastDiag }, null, 2));
  });

  document.addEventListener('pointerdown', () => { if (!audioUnlocked) unlockAudio(); }, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (!audioUnlocked) unlockAudio();
    if (e.target.matches('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'f') $('#rx-btn-fs')?.click();
    else if (k === 's') $('#rx-tool-safe')?.click();
    else if (k === 'g') $('#rx-tool-hud')?.click();
    else if (k === 'i') $('#rx-tool-umd')?.click();
    else if (k === 'm') {
      if (CLEAN_MODE) $('#rx-ch-mute')?.click();
      else $('#rx-deck-mute')?.click();
    }
    else if (k === 'l' && CLEAN_MODE) $('#rx-ch-pin')?.click();
    else if (k === 'p') saveQcSnapshot();
    else if (k === 'h') { prefs.hideUi = !prefs.hideUi; savePrefs(); applyMonitorPrefs(); }
    else if (e.code === 'Space' && !e.repeat && rxInfo?.allowTalkback && !CLEAN_MODE) { e.preventDefault(); startTalkback(); }
  });
  document.addEventListener('keyup', (e) => { if (e.code === 'Space' && tbTalking) stopTalkback(); });

  if (CLEAN_MODE) {
    bindCleanHud();
    applyCleanPrefs();
  }
  startWatchdog24x7();
}

// ===================== BOOT =====================
async function boot() {
  applyDomI18n();
  applyMonitorPrefs();
  runSplash();
  startTimecode();
  bindUi();
  if (!CLEAN_MODE) requestAnimationFrame(vuLoop);
  if (!TOKEN) return showEntry();
  await loadIce();
  let meta = null;
  try {
    const r = await fetch(apiUrl(`/api/rx/${encodeURIComponent(TOKEN)}`), { cache: 'no-store' });
    if (!r.ok) return showFatal('Link inválido', 'Este link de CastLink Receiver não foi encontrado.');
    meta = await r.json();
  } catch { return showFatal('Sem conexão', 'Não foi possível falar com o servidor do estúdio.'); }
  rxInfo = meta;
  if (meta.revoked) return showFatal('Acesso revogado', 'Este link do CastLink Receiver foi revogado pelo estúdio.');
  const savedTicket = sessionStorage.getItem(`rx.ticket.${TOKEN}`) || '';
  if (meta.pinRequired && !savedTicket) {
    $('#rx-pin-gate').hidden = false;
    $('#rx-pin-desc').textContent = `${meta.studioName || 'Estúdio'} · ${meta.name || 'Receptor'} exige PIN.`;
    $('#rx-pin-input')?.focus();
    $('#rx-pin-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = ($('#rx-pin-input').value || '').trim();
      const errEl = $('#rx-pin-error');
      errEl.hidden = true;
      try {
        const res = await fetch(apiUrl(`/api/rx/${encodeURIComponent(TOKEN)}/verify-pin`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
        const j = await res.json();
        if (!res.ok || !j.ok) { errEl.textContent = j.message || 'PIN incorreto.'; errEl.hidden = false; return; }
        sessionStorage.setItem(`rx.ticket.${TOKEN}`, j.ticket || '');
        connectWs(j.ticket || '', pin);
      } catch { errEl.textContent = 'Erro de rede ao validar PIN.'; errEl.hidden = false; }
    });
    return;
  }
  connectWs(savedTicket);
}

boot();

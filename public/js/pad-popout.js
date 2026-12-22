// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Controlador da janela dedicada "Pad" (/pad.html): funciona integrada ao mixer do estúdio
// (via window.opener.__castdeck.music) ou em modo local se aberta diretamente.
import { esc, icons, toast } from './ui.js';
import { Signaling } from './rtc.js';
import { mountPadQrView } from './pad-qr.js';
import { toggleFull, isFull, onFullChange } from './fullscreen.js';
import {
  createMusic,
  DEFAULT_PAD_GROUPS,
  PAD_COLORS,
  PAD_HOTKEYS,
  fmtDur,
  fmtPadClock,
} from './studio/music.js';
import { createPadMidi } from './studio/pad-midi.js';

const $ = (s, p = document) => p.querySelector(s);
const params = new URLSearchParams(window.location.search);
const studioId = params.get('studio') || 'local';

const KEYS_PREF = `castdeck.pad.hotkeys.${studioId}`;
const rootEl = $('#pad-win-root');
const q = (s) => (rootEl || document).querySelector(s);
const qAll = (s) => (rootEl || document).querySelectorAll(s);
let hotkeysOn = localStorage.getItem(KEYS_PREF) !== '0';
let reorderOn = false;
let midiMode = false;
let midiOverwrite = false;
let isLinkedStudio = false;
const padMidi = createPadMidi({
  onTrigger: (id) => ctrl?.playPad?.(id),
  toast,
  shouldTrigger: () => !isLinkedStudio,
  getSampleName: (id) => currentSnap?.samples?.find((x) => x.id === id)?.name || id,
});
padMidi.autoStart();
padMidi.subscribe(() => {
  renderMidiBar();
  if (currentSnap) { lastGridKey = ''; renderGrid(currentSnap); }
});
let ctrl = null;
let unsubscribe = null;
let standaloneFallback = null;
let bridgeSnap = null;
let bridgeStudio = '';
let bridgeStudioName = '';
let bridgeCtrl = null;
const bridgeSubs = new Set();
const bridgeBc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('castdeck.pad.bridge') : null;
let standaloneSig = null;
let standaloneSigRoom = '';
let standaloneSigTimer = 0;
let dragPadId = '';
let dragGroupId = '';
let editingId = '';
let selectedColor = 'blue';
let editingGroupId = '';
let selectedGroupColor = 'blue';
let bulkFiles = [];
let currentSnap = null;
let lastGridKey = '';
let lastCatsKey = '';
let lastTracklistKey = '';
const TRACKLIST_PREF = `castdeck.pad.tracklist.${studioId}`;
let tracklistOpen = localStorage.getItem(TRACKLIST_PREF) === '1';

function ensureBridgeController() {
  if (bridgeCtrl) return bridgeCtrl;
  const sendCmd = (op, ...args) => {
    try {
      bridgeBc?.postMessage({ type: 'cmd', targetStudioId: bridgeStudio || studioId, op, args });
    } catch {}
  };
  const notifyLocal = (meta = {}) => {
    if (!bridgeSnap) return;
    for (const fn of bridgeSubs) {
      try { fn(bridgeSnap, meta); } catch {}
    }
  };
  bridgeCtrl = {
    restorePad: async () => bridgeBc?.postMessage({ type: 'hello', targetStudioId: studioId }),
    playPad: (id) => sendCmd('playPad', id),
    seekPad: (id, seconds) => sendCmd('seekPad', id, seconds),
    seekPadPct: (id, pct) => sendCmd('seekPadPct', id, pct),
    replayLastPad: () => sendCmd('replayLastPad'),
    stopAllPads: () => sendCmd('stopAllPads'),
    stopPadSample: (id) => sendCmd('stopPadSample', id),
    play: () => sendCmd('play'),
    pause: () => sendCmd('pause'),
    stop: () => sendCmd('stop'),
    toggle: () => sendCmd('toggle'),
    step: (dir) => sendCmd('step', dir),
    setVolume: (v) => sendCmd('setVolume', v),
    setMuted: (on) => sendCmd('setMuted', on),
    setMode: (m) => sendCmd('setMode', m),
    selectTrack: (id) => sendCmd('selectTrack', id),
    playTrack: (id) => sendCmd('playTrack', id),
    moveTrackBy: (id, delta) => sendCmd('moveTrackBy', id, delta),
    seekTrack: (seconds) => sendCmd('seekTrack', seconds),
    addPadFiles: async (files, opts = {}) => {
      const list = [...(files || [])];
      if (!list.length) return 0;
      sendCmd('addPadFiles', list, { category: opts.category, color: opts.color });
      opts.onProgress?.({ done: list.length, total: list.length, added: list.length, name: list[list.length - 1]?.name || '' });
      return list.length;
    },
    updatePadMeta: (id, patch) => sendCmd('updatePadMeta', id, patch),
    removePadSample: (id) => sendCmd('removePadSample', id),
    clearAllPads: (opts) => sendCmd('clearAllPads', opts),
    restorePresetPads: () => sendCmd('restorePresetPads'),
    movePad: (fromId, targetId, opts) => sendCmd('movePad', fromId, targetId, opts),
    movePadBy: (id, delta, opts) => sendCmd('movePadBy', id, delta, opts),
    movePadToGroup: (sampleId, groupId) => sendCmd('movePadToGroup', sampleId, groupId),
    addPadGroup: (g) => { sendCmd('addPadGroup', g); return g; },
    updatePadGroup: (id, patch) => sendCmd('updatePadGroup', id, patch),
    removePadGroup: (id) => sendCmd('removePadGroup', id),
    movePadGroup: (fromId, targetId, opts) => sendCmd('movePadGroup', fromId, targetId, opts),
    movePadGroupBy: (id, delta) => sendCmd('movePadGroupBy', id, delta),
    togglePadGroupCollapse: (id) => sendCmd('togglePadGroupCollapse', id),
    setPadGrouped: (on) => {
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, grouped: !!on }; notifyLocal(); }
      sendCmd('setPadGrouped', on);
    },
    setPadVolume: (v) => {
      const nv = Math.max(0, Math.min(1, Number(v) || 0));
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, volume: nv }; notifyLocal(); }
      sendCmd('setPadVolume', nv);
    },
    setPadMuted: (on) => {
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, muted: !!on }; notifyLocal(); }
      sendCmd('setPadMuted', !!on);
    },
    setPadMonitor: (on) => {
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, monitor: !!on }; notifyLocal(); }
      sendCmd('setPadMonitor', !!on);
    },
    setPadOverlap: (on) => {
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, overlap: !!on }; notifyLocal(); }
      sendCmd('setPadOverlap', !!on);
    },
    setPadDucking: (on) => {
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, ducking: !!on }; notifyLocal(); }
      sendCmd('setPadDucking', !!on);
    },
    setPadCategory: (cat) => {
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, category: cat }; notifyLocal(); }
      sendCmd('setPadCategory', cat);
    },
    setPadSearch: (s) => {
      if (bridgeSnap) { bridgeSnap = { ...bridgeSnap, search: String(s || '') }; notifyLocal(); }
      sendCmd('setPadSearch', s);
    },
    getPadSnapshot: () => bridgeSnap,
    subscribePad: (fn) => {
      if (typeof fn !== 'function') return () => {};
      bridgeSubs.add(fn);
      if (bridgeSnap) {
        try { fn(bridgeSnap, {}); } catch {}
      }
      return () => bridgeSubs.delete(fn);
    },
  };
  return bridgeCtrl;
}

if (bridgeBc) {
  bridgeBc.onmessage = (ev) => {
    const d = ev?.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'state' && d.snap) {
      bridgeStudio = d.studioId || 'local';
      bridgeStudioName = d.studioName || '';
      bridgeSnap = d.snap;
      const openerMusic = window.opener && !window.opener.closed ? window.opener.__castdeck?.music : null;
      if (!openerMusic) {
        if (ctrl !== ensureBridgeController()) attach();
        else {
          for (const fn of bridgeSubs) {
            try { fn(bridgeSnap, {}); } catch {}
          }
        }
      }
    } else if (d.type === 'tick' && d.studioId === bridgeStudio && bridgeSnap) {
      bridgeSnap = {
        ...bridgeSnap,
        nowPlaying: d.nowPlaying,
        activeSamples: d.activeSamples,
        playingCount: d.playingCount,
        ambient: d.ambient || bridgeSnap.ambient,
      };
      if (ctrl === bridgeCtrl) {
        for (const fn of bridgeSubs) {
          try { fn(bridgeSnap, { tick: true }); } catch {}
        }
      }
    }
  };
}

function stopStandaloneSignaling() {
  clearInterval(standaloneSigTimer);
  standaloneSigTimer = 0;
  standaloneSigRoom = '';
  if (standaloneSig) {
    try {
      standaloneSig.closedByUser = true;
      standaloneSig.ws?.close();
    } catch {}
    standaloneSig = null;
  }
}

function startStandaloneSignaling(info) {
  if (!info?.studioId || standaloneSigRoom === info.studioId) return;
  stopStandaloneSignaling();
  standaloneSigRoom = info.studioId;
  const sig = new Signaling();
  standaloneSig = sig;
  const pushState = () => {
    const pad = standaloneFallback?.getPadSnapshot?.() || null;
    sig.send({
      type: 'remote-state',
      state: { name: info.studioName || 'Pad Local', switcher: false, items: [], stage: [], banners: [], medias: [], pad },
    });
  };
  sig.on('welcome', pushState);
  sig.on('remote-count', pushState);
  sig.on('remote-cmd', ({ cmd: c }) => {
    if (!c || !standaloneFallback) return;
    switch (c.op) {
      case 'pad-play': standaloneFallback.playPad(c.id); break;
      case 'pad-seek':
        if (c.id && Number.isFinite(c.pct)) standaloneFallback.seekPadPct(c.id, c.pct);
        else if (c.id && Number.isFinite(c.time)) standaloneFallback.seekPad(c.id, c.time);
        break;
      case 'pad-replay': standaloneFallback.replayLastPad(); break;
      case 'pad-stop': if (c.id) standaloneFallback.stopPadSample(c.id); else standaloneFallback.stopAllPads(); break;
      case 'pad-vol': if (Number.isFinite(c.vol)) standaloneFallback.setPadVolume(c.vol); break;
      case 'pad-mute': standaloneFallback.setPadMuted(!!c.on); break;
      case 'pad-overlap': standaloneFallback.setPadOverlap(!!c.on); break;
      case 'pad-duck': standaloneFallback.setPadDucking(!!c.on); break;
      case 'pad-fav': if (c.id) standaloneFallback.updatePadMeta(c.id, { fav: !!c.on }); break;
      case 'pad-move-by': if (c.id) standaloneFallback.movePadBy(c.id, c.dir || 1, { sameGroup: c.sameGroup !== false }); break;
      case 'pad-move': if (c.id && c.targetId) standaloneFallback.movePad(c.id, c.targetId, { after: !!c.after, category: c.category || '' }); break;
      case 'pad-set-cat': if (c.id && c.category) standaloneFallback.movePadToGroup(c.id, c.category); break;
      case 'pad-group-move': if (c.id) standaloneFallback.movePadGroupBy(c.id, c.dir || 1); break;
      case 'music-toggle': standaloneFallback.toggle(); break;
      case 'music-stop': standaloneFallback.stop(); break;
      case 'music-step': standaloneFallback.step(c.dir || 1); break;
      case 'music-seek': standaloneFallback.seekTo?.(c.value); break;
      case 'music-vol': if (Number.isFinite(c.vol)) standaloneFallback.setVolume(c.vol); break;
      case 'music-mute': standaloneFallback.setMuted(!!c.on); break;
    }
    setTimeout(pushState, 40);
  });
  sig.connect({ type: 'join', room: info.studioId, role: 'host', name: 'Pad Local' });
  standaloneSigTimer = setInterval(pushState, 250);
}

function resolveController() {
  const openerMusic = window.opener && !window.opener.closed ? window.opener.__castdeck?.music : null;
  const openerName = window.opener && !window.opener.closed ? window.opener.__castdeck?.S?.studio?.name : '';
  if (openerMusic) {
    stopStandaloneSignaling();
    return { music: openerMusic, linked: true, studioName: openerName || 'Estúdio Conectado' };
  }
  if (bridgeSnap) {
    stopStandaloneSignaling();
    return { music: ensureBridgeController(), linked: true, studioName: bridgeStudioName || 'Estúdio Conectado' };
  }
  if (!standaloneFallback) {
    standaloneFallback = createMusic({ studioId, enableMidi: false });
    standaloneFallback.restorePad();
  }
  return { music: standaloneFallback, linked: false, studioName: 'Modo Local (sem estúdio aberto)' };
}

function updateConnUi(linked, studioName) {
  isLinkedStudio = !!linked;
  const badge = q('#pad-conn-status');
  const titleSub = q('#pad-studio-name');
  if (titleSub) titleSub.textContent = studioName || 'CastDeck Local';
  if (badge) {
    badge.className = linked ? 'pill sm ok' : 'pill sm warn';
    badge.textContent = linked ? 'No Ar no Estúdio' : 'Modo Local';
    badge.title = linked
      ? 'Os efeitos passam pelo Mixer do Estúdio (PGM, gravação e retorno).'
      : 'Abra pela aba Trilha & Pad no Estúdio para enviar ao PGM da live.';
  }
}

function groupsOf(snap) {
  return snap.groups?.length ? snap.groups : DEFAULT_PAD_GROUPS;
}

function groupMap(snap) {
  return new Map(groupsOf(snap).map((g) => [g.id, g]));
}

function filteredSamples(snap) {
  const q = (snap.search || '').trim().toLowerCase();
  const cat = snap.category || 'all';
  return (snap.samples || []).filter((s) => {
    if (cat === 'fav' && !s.fav) return false;
    if (cat !== 'all' && cat !== 'fav' && s.category !== cat) return false;
    if (q && !s.name.toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderCategories(snap) {
  const box = q('#pad-win-cats');
  if (!box) return;
  const groups = groupsOf(snap);
  const counts = new Map();
  let favCount = 0;
  for (const s of snap.samples || []) {
    counts.set(s.category, (counts.get(s.category) || 0) + 1);
    if (s.fav) favCount++;
  }
  const key = [
    snap.category,
    snap.samples.length,
    favCount,
    groups.map((g) => `${g.id}:${g.name}:${g.icon}:${counts.get(g.id) || 0}`).join('|'),
  ].join('::');
  const active = (id) => id === snap.category;
  if (key === lastCatsKey) {
    // O snapshot chega varias vezes por segundo; nao recria os botoes.
    box.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('on', active(b.dataset.cat)));
    const sel = box.querySelector('#pad-win-cat-select');
    if (sel) sel.value = snap.category === 'all' || snap.category === 'fav' ? '' : snap.category;
    const sum = box.querySelector('.pad-cat-sum');
    if (sum) sum.textContent = snap.category === 'all' ? 'Todos os grupos' : snap.category === 'fav' ? 'Favoritos' : (groups.find((g) => g.id === snap.category)?.name || '');
    return;
  }
  lastCatsKey = key;
  box.innerHTML = `
    <button type="button" class="pad-cat ${active('all') ? 'on' : ''}" data-cat="all">🎛️ Todos <small>${snap.samples.length}</small></button>
    <button type="button" class="pad-cat ${active('fav') ? 'on' : ''}" data-cat="fav">★ <small>${favCount}</small></button>
    <select class="input sm pad-cat-select" id="pad-win-cat-select" aria-label="Escolher grupo do Pad">
      <option value="">Grupos…</option>
      ${groups.map((g) => `<option value="${esc(g.id)}" ${active(g.id) ? 'selected' : ''}>${esc(g.icon ? g.icon + ' ' : '')}${esc(g.name)} (${counts.get(g.id) || 0})</option>`).join('')}
    </select>
    <span class="pad-cat-sum">${snap.category === 'all' ? 'Todos os grupos' : snap.category === 'fav' ? 'Favoritos' : (groups.find((g) => g.id === snap.category)?.name || '')}</span>`;
  box.querySelectorAll('[data-cat]').forEach((b) => {
    b.onclick = () => ctrl?.setPadCategory(b.dataset.cat);
  });
  const sel = box.querySelector('#pad-win-cat-select');
  if (sel) sel.onchange = () => { if (sel.value) ctrl?.setPadCategory(sel.value); };
}

function paintClocksAndToolbar(snap) {
  const nowBox = q('#pad-now-box');
  const nowName = q('#pad-now-name');
  const nowCount = q('#pad-now-count');
  const prog = q('#pad-clock-prog');
  const rem = q('#pad-clock-rem');
  const dur = q('#pad-clock-dur');
  const bar = q('#pad-clock-bar');
  const stopBtn = q('#pad-stop-all');
  const clearBtn = q('#pad-win-clear');
  const grpBtn = q('#pad-win-grouped');

  if (snap.nowPlaying) {
    if (nowName) nowName.textContent = snap.nowPlaying.name;
    if (nowCount) nowCount.textContent = snap.playingCount > 1 ? `${snap.playingCount} ativos` : 'TOCANDO';
    if (prog) prog.textContent = fmtPadClock(snap.nowPlaying.elapsed);
    if (rem) {
      rem.textContent = `-${fmtPadClock(snap.nowPlaying.remaining)}`;
      rem.classList.toggle('ending', snap.nowPlaying.duration > 0 && snap.nowPlaying.remaining < 1.5);
    }
    if (dur) dur.textContent = fmtPadClock(snap.nowPlaying.duration);
    if (bar) bar.style.width = `${Math.round((snap.nowPlaying.pct || 0) * 100)}%`;
    nowBox?.classList.add('active');
  } else {
    if (nowName) nowName.textContent = snap.playingCount ? 'Tocando…' : 'Pronto para disparar';
    if (nowCount) nowCount.textContent = snap.playingCount ? `${snap.playingCount} ativo` : 'Parado';
    if (prog) prog.textContent = '00:00.0';
    if (rem) {
      rem.textContent = '-00:00.0';
      rem.classList.remove('ending');
    }
    if (dur) dur.textContent = '00:00.0';
    if (bar) bar.style.width = '0%';
    nowBox?.classList.remove('active');
  }

  if (stopBtn) {
    stopBtn.disabled = false;
    stopBtn.classList.toggle('is-playing', snap.playingCount > 0);
  }
  const inlineStop = q('#pad-player-stop');
  if (inlineStop) {
    inlineStop.disabled = false;
    inlineStop.classList.toggle('is-playing', snap.playingCount > 0);
  }
  const inlinePlay = q('#pad-player-play');
  if (inlinePlay) {
    inlinePlay.title = snap.lastSampleName ? `Tocar: ${snap.lastSampleName}` : 'Tocar efeito selecionado';
  }
  if (clearBtn) clearBtn.disabled = !snap.samples?.length;
  if (grpBtn) {
    const grouped = snap.grouped !== false;
    grpBtn.classList.toggle('active', grouped);
    grpBtn.setAttribute('aria-pressed', String(grouped));
    grpBtn.textContent = grouped ? '🗂️ Em Grupos' : '🎛️ Grade Única';
  }
  const reBtn = q('#pad-win-reorder');
  if (reBtn) {
    reBtn.classList.toggle('active', reorderOn);
    reBtn.setAttribute('aria-pressed', String(reorderOn));
  }
  rootEl?.classList.toggle('reordering', reorderOn);

  const activeEl = rootEl?.ownerDocument?.activeElement || document.activeElement;
  const searchInp = q('#pad-win-search');
  if (searchInp && activeEl !== searchInp && searchInp.value !== snap.search) {
    searchInp.value = snap.search || '';
  }
  const clrBtn = q('#pad-search-clear');
  if (clrBtn) clrBtn.hidden = !snap.search;

  const ov = q('#pad-win-overlap');
  if (ov) ov.checked = !!snap.overlap;
  const dk = q('#pad-win-duck');
  if (dk) dk.checked = !!snap.ducking;
  const mon = q('#pad-win-mon');
  if (mon) mon.checked = snap.monitor !== false;
  const hk = q('#pad-win-keys');
  if (hk) hk.checked = hotkeysOn;

  const vol = q('#pad-win-vol');
  if (vol && activeEl !== vol) vol.value = String(Math.round((snap.volume ?? 0.85) * 100));
  const volVal = q('#pad-win-vol-val');
  if (volVal) volVal.textContent = `${Math.round((snap.volume ?? 0.85) * 100)}%`;
  const muteBtn = q('#pad-win-mute');
  if (muteBtn) {
    const muted = !!snap.muted;
    muteBtn.classList.toggle('on', muted);
    muteBtn.classList.toggle('danger', muted);
    muteBtn.innerHTML = muted ? icons.volumeOff : icons.volume;
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.title = muted ? 'Reativar som do Pad' : 'Silenciar Pad';
  }

  // Barra de controles do Player da Trilha Sonora
  const amb = snap.ambient || {
    playing: !!snap.ambientPlaying,
    name: snap.ambientName || '',
    trackCount: 0,
    currentTime: 0,
    duration: 0,
    volume: 0.4,
    muted: false,
  };
  const ambName = q('#pad-amb-name');
  if (ambName) ambName.textContent = amb.name || (amb.trackCount ? 'Trilha parada' : 'Sem faixas na Trilha');
  const ambTime = q('#pad-amb-time');
  if (ambTime) ambTime.textContent = `${fmtDur(amb.currentTime)} / ${fmtDur(amb.duration)}`;
  const ambPlay = q('#pad-amb-play');
  if (ambPlay) {
    ambPlay.textContent = amb.playing ? '⏸' : '▶';
    ambPlay.title = amb.playing ? 'Pausar trilha' : 'Tocar trilha';
  }
  const ambMute = q('#pad-amb-mute');
  if (ambMute) {
    ambMute.classList.toggle('on', !!amb.muted);
    ambMute.classList.toggle('danger', !!amb.muted);
    ambMute.innerHTML = amb.muted ? icons.volumeOff : icons.volume;
    ambMute.setAttribute('aria-pressed', String(!!amb.muted));
  }
  const ambVol = q('#pad-amb-vol');
  if (ambVol && activeEl !== ambVol) ambVol.value = String(Math.round((amb.volume ?? 0.4) * 100));
  const ambVolVal = q('#pad-amb-vol-val');
  if (ambVolVal) ambVolVal.textContent = `${Math.round((amb.volume ?? 0.4) * 100)}%`;

  // Atualiza so os cards ativos. Antes, cada tick varria todos os ~190 cards
  // e escrevia classes/estilos, mesmo com o Pad parado.
  const activeIds = new Set(Object.keys(snap.activeSamples || {}));
  const sampleById = new Map((snap.samples || []).map((s) => [s.id, s]));
  qAll('.pad-card.playing').forEach((card) => {
    if (activeIds.has(card.dataset.padId)) return;
    card.classList.remove('playing');
    const fill = card.querySelector('.pad-card-fill');
    if (fill) fill.style.width = '0%';
    const durEl = card.querySelector('.pad-card-dur');
    if (durEl) {
      const s = sampleById.get(card.dataset.padId);
      durEl.textContent = s?.duration ? fmtDur(s.duration) : 'MP3';
    }
  });
  const escSel = (id) => (window.CSS?.escape ? CSS.escape(id) : String(id).replace(/["\\]/g, '\\$&'));
  for (const id of activeIds) {
    const st = snap.activeSamples[id];
    const card = q(`.pad-card[data-pad-id="${escSel(id)}"]`);
    if (!card) continue;
    card.classList.add('playing');
    const fill = card.querySelector('.pad-card-fill');
    if (fill) fill.style.width = `${Math.round((st.pct || 0) * 100)}%`;
    const durEl = card.querySelector('.pad-card-dur');
    if (durEl) {
      if (st.duration > 0) durEl.textContent = `${fmtPadClock(st.elapsed)} / -${fmtPadClock(st.remaining)}`;
      else {
        const s = sampleById.get(id);
        durEl.textContent = s?.duration ? fmtDur(s.duration) : 'MP3';
      }
    }
  }
}

function renderMidiBar() {
  const bar = q('#pad-win-midi-bar');
  const btn = q('#pad-win-midi');
  const st = padMidi.status();
  if (btn) {
    btn.classList.toggle('active', midiMode);
    btn.setAttribute('aria-pressed', String(midiMode));
    btn.textContent = st.mappedCount ? `MIDI ${st.mappedCount}` : 'MIDI';
  }
  if (!bar) return;
  bar.hidden = !midiMode;
  if (!midiMode) return;

  if (st.auto) {
    const curName = currentSnap?.samples?.find((x) => x.id === st.auto.currentId)?.name || st.auto.currentId;
    bar.innerHTML = `<div class="pad-midi-run">
      <span class="pad-midi-step">${st.auto.idx + 1}/${st.auto.total}</span>
      <b class="grow">${esc(curName)}</b>
      <span class="pad-midi-cue">Aperte um botão/pad no controlador…</span>
      <button type="button" class="btn sm ghost" id="pwm-prev" ${st.auto.idx === 0 ? 'disabled' : ''}>← Voltar</button>
      <button type="button" class="btn sm ghost" id="pwm-skip">Pular →</button>
      <button type="button" class="btn sm" id="pwm-done">Concluir</button>
    </div>`;
    bar.querySelector('#pwm-prev').onclick = () => padMidi.stepAutoFill(-1);
    bar.querySelector('#pwm-skip').onclick = () => padMidi.stepAutoFill(1);
    bar.querySelector('#pwm-done').onclick = () => padMidi.stopAutoFill();
    return;
  }

  const vis = currentSnap ? filteredSamples(currentSnap) : [];
  bar.innerHTML = `<div class="pad-midi-row">
    <button type="button" class="btn sm ${st.active && st.inputs.length ? 'pad-midi-ok' : 'primary'}" id="pwm-conn">${st.active ? (st.inputs.length ? `● MIDI (${st.inputs.length})` : 'Sem USB') : 'Ativar MIDI'}</button>
    <button type="button" class="btn sm" id="pwm-auto" ${vis.length ? '' : 'disabled'}>Auto-mapear visíveis (${vis.length})</button>
    <button type="button" class="btn sm ghost" id="pwm-ch1" ${vis.length ? '' : 'disabled'}>Preencher CH 1 (36+)</button>
    <button type="button" class="btn sm ghost" id="pwm-clear" ${st.mappedCount ? '' : 'disabled'}>Limpar visíveis</button>
    <label class="pad-midi-chk"><input type="checkbox" id="pwm-over" ${midiOverwrite ? 'checked' : ''}><span>Substituir</span></label>
    <span class="grow pad-midi-hint-inline">${st.learnId ? 'Aperte um pad/botão…' : 'Clique em qualquer áudio para aprender (sem tocar no ar)'}</span>
    ${st.lastSignal ? `<small class="pad-midi-last">${esc(st.lastSignal)}</small>` : ''}
  </div>`;
  bar.querySelector('#pwm-conn').onclick = () => padMidi.enable();
  bar.querySelector('#pwm-over').onchange = (e) => { midiOverwrite = !!e.target.checked; };
  bar.querySelector('#pwm-auto').onclick = () => padMidi.startAutoFill(vis.map((x) => x.id), { overwrite: midiOverwrite });
  bar.querySelector('#pwm-ch1').onclick = () => padMidi.fillSequentialCh1(vis.map((x) => x.id), { overwrite: midiOverwrite });
  bar.querySelector('#pwm-clear').onclick = () => padMidi.clearMany(vis.map((x) => x.id));
}

function renderCardHtml(s, hotkey, snap, gmap) {
  const st = snap.activeSamples?.[s.id];
  const grp = gmap.get(s.category);
  const catLbl = grp ? grp.name : s.category;
  const groups = groupsOf(snap);
  const mm = padMidi.getMapping(s.id);
  const mSt = padMidi.status();
  const isLearning = midiMode && mSt.learnId === s.id;
  const mLabel = mm ? padMidi.describeShort(mm) : '';
  return `<article class="pad-card pad-c-${esc(s.color || 'blue')} ${st ? 'playing' : ''} ${isLearning ? 'is-learning' : ''}" data-pad-id="${esc(s.id)}" data-pad-group="${esc(s.category)}" draggable="${midiMode ? 'false' : 'true'}">
    <div class="pad-card-top">
      <span class="pad-drag-handle" title="Arraste para reordenar ou mover de grupo">⠿</span>
      ${hotkey ? `<kbd class="pad-hotkey" title="Tecla de atalho: ${esc(hotkey)}">${esc(hotkey)}</kbd>` : ''}
      ${isLearning ? `<span class="pad-midi-badge learning">Aguardando…</span>` : mLabel ? `<span class="pad-midi-badge" ${midiMode ? `data-pad-midi-clr="${esc(s.id)}" title="Clique para desvincular MIDI"` : `title="MIDI: ${esc(padMidi.describe(mm))}"`}>${esc(mLabel)}${midiMode ? ' ×' : ''}</span>` : (midiMode ? `<span class="pad-midi-badge empty">+MIDI</span>` : '')}
      <span class="pad-card-cat">${esc(catLbl)}</span>
      <div class="spacer"></div>
      <button type="button" class="pad-card-icon ${s.fav ? 'fav' : ''}" data-pad-fav="${esc(s.id)}" title="${s.fav ? 'Remover dos favoritos' : 'Favoritar'}">★</button>
      <button type="button" class="pad-card-icon" data-pad-edit="${esc(s.id)}" title="Editar nome, cor, grupo ou excluir">⋯</button>
    </div>
    <div class="pad-card-rebar" title="Reorganizar ordem ou mover para outro grupo">
      <button type="button" class="pad-mv-btn" data-pad-mv="${esc(s.id)}" data-dir="-1" title="Mover antes (◀)">◀</button>
      <select class="pad-cat-sel" data-pad-cat-sel="${esc(s.id)}" aria-label="Grupo de ${esc(s.name)}">
        ${groups.map((g) => `<option value="${esc(g.id)}" ${g.id === s.category ? 'selected' : ''}>${esc(g.icon ? g.icon + ' ' : '')}${esc(g.name)}</option>`).join('')}
      </select>
      <button type="button" class="pad-mv-btn" data-pad-mv="${esc(s.id)}" data-dir="1" title="Mover depois (▶)">▶</button>
    </div>
    <button type="button" class="pad-card-hit" data-pad-hit="${esc(s.id)}" title="${esc(s.name)} — Clique para ${s.kind === 'video' ? 'disparar overlay' : 'disparar'}">
      ${s.kind === 'video'
        ? `<span class="pad-card-ring pad-card-thumb" aria-hidden="true">${s.thumb ? `<img src="${esc(s.thumb)}" alt="">` : '🎞️'}</span>`
        : `<span class="pad-card-ring" aria-hidden="true">${icons.volume}</span>`}
      <strong class="pad-card-name">${s.kind === 'video' ? '🎞️ ' : ''}${esc(s.name)}</strong>
      <small class="pad-card-dur">${st && st.duration > 0 ? `${fmtPadClock(st.elapsed)} / -${fmtPadClock(st.remaining)}` : s.duration ? fmtDur(s.duration) : s.kind === 'video' ? 'VID' : 'MP3'}</small>
    </button>
    <i class="pad-card-fill" style="width:${st ? Math.round(st.pct * 100) : 0}%"></i>
    <span class="pad-card-seek" data-pad-seek="${esc(s.id)}" draggable="false" title="Clique ou arraste para ir a um ponto do material (${s.kind === 'video' ? 'o vídeo acompanha no PGM' : 'áudio'})"></span>
  </article>`;
}

function renderGrid(snap) {
  const container = q('#pad-grid');
  if (!container) return;
  const groups = groupsOf(snap);
  const gmap = groupMap(snap);
  const list = filteredSamples(snap);
  const grouped = snap.grouped !== false && snap.category !== 'fav';

  const mSt = padMidi.status();
  const gridKey = [
    hotkeysOn ? 1 : 0,
    midiMode ? 1 : 0,
    mSt.learnId || '',
    mSt.mappedCount,
    grouped ? 1 : 0,
    (snap.collapsed || []).join(','),
    groups.map((g) => `${g.id}:${g.name}:${g.icon}:${g.color}`).join('|'),
    snap.category,
    snap.search,
    list.map((s) => `${s.id}:${s.name}:${s.color}:${s.category}:${s.fav ? 1 : 0}:${Math.round((s.duration || 0) * 10)}`).join('|'),
  ].join('::');

  if (gridKey === lastGridKey) {
    paintClocksAndToolbar(snap);
    return;
  }
  lastGridKey = gridKey;

  if (!snap.samples.length) {
    container.className = 'pad-grid';
    container.innerHTML = `<div class="pad-empty pad-empty-state">
      <span class="pad-empty-ico">🎛️</span>
      <b>Nenhum sample no Pad</b>
      <p>Cadastre seus áudios/vídeos ou restaure os sons padrão para começar.</p>
      <div class="pad-empty-acts">
        <button type="button" class="btn primary" id="pad-empty-bulk">+ Cadastrar em Massa</button>
        <button type="button" class="btn ghost" id="pad-empty-restore">↺ Restaurar Padrões</button>
      </div>
    </div>`;
    container.querySelector('#pad-empty-bulk')?.addEventListener('click', () => q('#pad-win-bulk')?.click());
    container.querySelector('#pad-empty-restore')?.addEventListener('click', () => q('#pad-win-restore')?.click());
    paintClocksAndToolbar(snap);
    return;
  }

  let hotkeyIdx = 0;
  const nextHotkey = () => (hotkeysOn && hotkeyIdx < PAD_HOTKEYS.length ? PAD_HOTKEYS[hotkeyIdx++] : '');

  if (!grouped) {
    container.className = 'pad-grid';
    if (!list.length) {
      container.innerHTML = `<div class="pad-empty">
        <b>Nenhum sample nesta busca</b>
        <p>Tente outro filtro/busca ou cadastre novos áudios em massa.</p>
      </div>`;
    } else {
      container.innerHTML = list.map((s) => renderCardHtml(s, nextHotkey(), snap, gmap)).join('');
    }
  } else {
    container.className = 'pad-groups-wrap';
    const collapsed = new Set(snap.collapsed || []);
    const q = (snap.search || '').trim();
    const targetGroups = snap.category !== 'all'
      ? groups.filter((g) => g.id === snap.category)
      : groups;

    const sections = [];
    for (let gi = 0; gi < targetGroups.length; gi++) {
      const g = targetGroups[gi];
      const items = list.filter((s) => s.category === g.id);
      if (q && !items.length) continue;
      const isCol = !q && collapsed.has(g.id);
      const cardsHtml = items.length
        ? items.map((s) => renderCardHtml(s, nextHotkey(), snap, gmap)).join('')
        : '<div class="pad-group-empty">Sem samples neste grupo. Arraste um botão ou clique em <b>+ Samples</b>.</div>';
      const canMove = snap.category === 'all' && !q;
      sections.push(`<section class="pad-group pad-c-${esc(g.color || 'blue')} ${isCol ? 'collapsed' : ''} ${items.length ? '' : 'is-empty'}" data-group-sec="${esc(g.id)}">
        <header class="pad-group-head" draggable="${canMove ? 'true' : 'false'}" data-group-drag="${esc(g.id)}">
          ${canMove ? '<span class="pad-group-handle" title="Arraste para reordenar o grupo">⠿</span>' : ''}
          <button type="button" class="pad-group-toggle" data-group-toggle="${esc(g.id)}" title="${isCol ? 'Expandir grupo' : 'Recolher grupo'}">
            <span class="pad-group-chev">${isCol ? '▸' : '▾'}</span>
            <span class="pad-group-ico">${esc(g.icon || '🎵')}</span>
            <strong class="pad-group-title" title="${esc(g.name)}">${esc(g.name)}</strong>
            <span class="pad-group-count">${items.length}</span>
          </button>
          <div class="spacer"></div>
          <button type="button" class="btn sm ghost pad-group-add" data-group-add="${esc(g.id)}" title="Cadastrar samples em massa neste grupo">+ Samples</button>
          <button type="button" class="btn sm ghost icon pad-group-edit" data-group-edit="${esc(g.id)}" title="Editar nome, ícone ou cor do grupo">✎</button>
          ${canMove ? `<div class="pad-group-moves">
            <button type="button" class="btn sm ghost icon" data-group-mv="${esc(g.id)}" data-dir="-1" ${gi === 0 ? 'disabled' : ''} title="Subir grupo">↑</button>
            <button type="button" class="btn sm ghost icon" data-group-mv="${esc(g.id)}" data-dir="1" ${gi === targetGroups.length - 1 ? 'disabled' : ''} title="Descer grupo">↓</button>
          </div>` : ''}
        </header>
        <div class="pad-grid pad-group-grid" data-group-drop="${esc(g.id)}">${cardsHtml}</div>
      </section>`);
    }
    container.innerHTML = sections.length
      ? sections.join('')
      : `<div class="pad-empty"><b>Nenhum sample encontrado</b><p>Limpe a busca ou clique em <b>+ Cadastrar em Massa</b> / <b>↺ Padrões</b>.</p></div>`;
  }

  bindGridHandlers(container, grouped);
  paintClocksAndToolbar(snap);
}

function bindCardSeek(el, id) {
  if (!el || !id) return;
  const seekTo = (ev) => {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const pct = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    if (ctrl?.seekPadPct) ctrl.seekPadPct(id, pct);
    // feedback imediato da linha enquanto arrasta (o estado real volta pelo snapshot)
    const fill = el.parentElement?.querySelector('.pad-card-fill');
    if (fill) fill.style.width = `${Math.round(pct * 100)}%`;
  };
  el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    try { el.setPointerCapture(ev.pointerId); } catch {}
    seekTo(ev);
    const move = (e2) => { e2.preventDefault(); seekTo(e2); };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
  el.addEventListener('click', (ev) => ev.stopPropagation());
}

function bindGridHandlers(container, grouped) {
  container.querySelectorAll('[data-pad-midi-clr]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      padMidi.clearSample(btn.dataset.padMidiClr);
    };
  });
  container.querySelectorAll('[data-pad-hit]').forEach((btn) => {
    btn.onclick = () => {
      if (midiMode) {
        void padMidi.startLearn(btn.dataset.padHit);
        return;
      }
      ctrl?.playPad(btn.dataset.padHit);
    };
  });
  if (midiMode && padMidi.status().learnId) {
    const lid = padMidi.status().learnId;
    const escSel = (id) => (globalThis.CSS?.escape ? CSS.escape(id) : String(id).replace(/["\\]/g, '\\$&'));
    container.querySelector(`[data-pad-id="${escSel(lid)}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }
  // barra de seek do card: clique/arraste vai para o ponto (padrão parado começa dali)
  container.querySelectorAll('[data-pad-seek]').forEach((el) => bindCardSeek(el, el.dataset.padSeek));
  container.querySelectorAll('[data-pad-fav]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const s = currentSnap?.samples?.find((x) => x.id === btn.dataset.padFav);
      if (s) ctrl?.updatePadMeta(s.id, { fav: !s.fav });
    };
  });
  container.querySelectorAll('[data-pad-edit]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      openEditModal(btn.dataset.padEdit);
    };
  });
  container.querySelectorAll('[data-pad-mv]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      ctrl?.movePadBy?.(btn.dataset.padMv, Number(btn.dataset.dir) || 1, { sameGroup: grouped });
    };
  });
  container.querySelectorAll('[data-pad-cat-sel]').forEach((sel) => {
    sel.onchange = (e) => {
      e.stopPropagation();
      ctrl?.movePadToGroup?.(sel.dataset.padCatSel, sel.value);
    };
  });

  // Eventos dos botões nos cards
  container.querySelectorAll('.pad-card[data-pad-id]').forEach((card) => {
    const id = card.dataset.padId;
    const grpId = card.dataset.padGroup || '';
    card.oncontextmenu = (e) => {
      e.preventDefault();
      openEditModal(id);
    };
    card.ondragstart = (e) => {
      if (e.target.closest('button, input, select')) return e.preventDefault();
      e.stopPropagation();
      dragPadId = id;
      dragGroupId = '';
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/x-castdeck-pad', id);
    };
    card.ondragend = () => {
      dragPadId = '';
      container.querySelectorAll('.pad-card, .pad-group').forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop-over', 'dragging'));
    };
    card.ondragover = (e) => {
      if (!dragPadId || dragPadId === id) return;
      e.preventDefault();
      e.stopPropagation();
      const r = card.getBoundingClientRect();
      const after = e.clientX > r.left + r.width / 2;
      card.classList.toggle('drop-before', !after);
      card.classList.toggle('drop-after', after);
    };
    card.ondragleave = () => card.classList.remove('drop-before', 'drop-after');
    card.ondrop = (e) => {
      const from = dragPadId || e.dataTransfer.getData('text/x-castdeck-pad');
      if (!from || from === id) return;
      e.preventDefault();
      e.stopPropagation();
      const r = card.getBoundingClientRect();
      const after = e.clientX > r.left + r.width / 2;
      card.classList.remove('drop-before', 'drop-after');
      ctrl?.movePad(from, id, { after, category: grouped ? grpId : '' });
    };
  });

  if (!grouped) return;

  container.querySelectorAll('[data-group-toggle]').forEach((btn) => {
    btn.onclick = () => ctrl?.togglePadGroupCollapse(btn.dataset.groupToggle);
  });
  container.querySelectorAll('[data-group-add]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      openBulkModal(btn.dataset.groupAdd);
    };
  });
  container.querySelectorAll('[data-group-edit]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      openGroupModal(btn.dataset.groupEdit);
    };
  });
  container.querySelectorAll('[data-group-mv]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      ctrl?.movePadGroupBy(btn.dataset.groupMv, Number(btn.dataset.dir) || 0);
    };
  });

  // Drag & drop para reordenar grupos OU mover card/arquivos para dentro de um grupo
  container.querySelectorAll('.pad-group[data-group-sec]').forEach((sec) => {
    const gid = sec.dataset.groupSec;
    const head = sec.querySelector('.pad-group-head');
    if (head && head.draggable) {
      head.ondragstart = (e) => {
        if (e.target.closest('button, input')) return e.preventDefault();
        dragGroupId = gid;
        dragPadId = '';
        sec.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/x-castdeck-pad-group', gid);
      };
      head.ondragend = () => {
        dragGroupId = '';
        container.querySelectorAll('.pad-group').forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop-over', 'dragging'));
      };
    }

    sec.ondragover = (e) => {
      if (dragGroupId && dragGroupId !== gid) {
        e.preventDefault();
        const r = sec.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        sec.classList.toggle('drop-before', !after);
        sec.classList.toggle('drop-after', after);
      } else if (dragPadId || [...(e.dataTransfer?.types || [])].includes('Files')) {
        e.preventDefault();
        sec.classList.add('drop-over');
      }
    };
    sec.ondragleave = (e) => {
      if (!sec.contains(e.relatedTarget)) {
        sec.classList.remove('drop-before', 'drop-after', 'drop-over');
      }
    };
    sec.ondrop = (e) => {
      sec.classList.remove('drop-before', 'drop-after', 'drop-over');
      if (dragGroupId && dragGroupId !== gid) {
        e.preventDefault();
        e.stopPropagation();
        const r = sec.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        ctrl?.movePadGroup(dragGroupId, gid, { after });
        return;
      }
      if (dragPadId) {
        e.preventDefault();
        e.stopPropagation();
        ctrl?.movePadToGroup(dragPadId, gid);
        return;
      }
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
        e.stopPropagation();
        ctrl?.addPadFiles(e.dataTransfer.files, { category: gid });
      }
    };
  });
}

function renderTracklist(snap) {
  const aside = q('#pad-win-tracklist');
  if (!aside) return;
  const tracks = Array.isArray(snap.tracks) ? snap.tracks : [];
  const amb = snap.ambient || {};
  const currentId = amb.currentId || snap.currentId || '';
  const playing = !!amb.playing;

  const count = q('#pad-tl-count');
  if (count) count.textContent = String(tracks.length);
  const nameEl = q('#pad-tl-now-name');
  if (nameEl) {
    const cur = tracks.find((t) => t.id === currentId);
    nameEl.textContent = cur?.name || (tracks.length ? 'Selecione uma faixa' : 'Sem faixas na trilha');
  }
  const timeEl = q('#pad-tl-now-time');
  if (timeEl) timeEl.textContent = `${fmtDur(amb.currentTime || 0)} / ${fmtDur(amb.duration || 0)}`;
  const playBtn = q('#pad-tl-play');
  if (playBtn) {
    playBtn.textContent = playing ? '⏸' : '▶';
    playBtn.title = playing ? 'Pausar trilha' : 'Tocar trilha';
  }

  const key = `${tracks.map((t) => `${t.id}:${t.name}:${Math.round(t.duration || 0)}`).join('|')}::${currentId}::${playing ? 1 : 0}`;
  const list = q('#pad-tl-list');
  if (list && key !== lastTracklistKey) {
    lastTracklistKey = key;
    list.innerHTML = tracks.length
      ? tracks.map((t, i) => {
        const on = t.id === currentId;
        return `<div class="pad-tl-row ${on ? 'active' : ''} ${on && playing ? 'playing' : ''}" data-tl-id="${esc(t.id)}">
          <button type="button" class="pad-tl-play" data-tl-play="${esc(t.id)}" title="${on && playing ? 'Pausar' : 'Tocar'} ${esc(t.name)}">${on && playing ? '⏸' : '▶'}</button>
          <span class="pad-tl-num">${String(i + 1).padStart(2, '0')}</span>
          <span class="pad-tl-meta-row"><strong title="${esc(t.name)}">${esc(t.name)}</strong><small>${fmtDur(t.duration || 0)}</small></span>
          <span class="pad-tl-moves">
            <button type="button" data-tl-move="${esc(t.id)}" data-dir="-1" title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" data-tl-move="${esc(t.id)}" data-dir="1" title="Descer" ${i === tracks.length - 1 ? 'disabled' : ''}>↓</button>
          </span>
        </div>`;
      }).join('')
      : '<div class="pad-tl-empty">Nenhuma faixa. Adicione músicas na aba Trilha do estúdio.</div>';

    list.querySelectorAll('[data-tl-play]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.tlPlay;
        if (id === currentId && playing) ctrl?.pause?.();
        else ctrl?.playTrack?.(id);
      };
    });
    list.querySelectorAll('[data-tl-move]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        ctrl?.moveTrackBy?.(btn.dataset.tlMove, Number(btn.dataset.dir) || 1);
      };
    });
    list.querySelectorAll('.pad-tl-row').forEach((row) => {
      row.onclick = () => ctrl?.playTrack?.(row.dataset.tlId);
    });
  } else if (list) {
    list.querySelectorAll('[data-tl-play]').forEach((btn) => {
      const id = btn.dataset.tlPlay;
      const on = id === currentId;
      btn.textContent = on && playing ? '⏸' : '▶';
    });
    list.querySelectorAll('.pad-tl-row').forEach((row) => {
      const on = row.dataset.tlId === currentId;
      row.classList.toggle('active', on);
      row.classList.toggle('playing', on && playing);
    });
  }
}

function applyTracklistOpen(open, persist = true) {
  tracklistOpen = !!open;
  const aside = q('#pad-win-tracklist');
  const btn = q('#pad-amb-list');
  rootEl?.classList.toggle('tracklist-open', tracklistOpen);
  if (aside) aside.hidden = !tracklistOpen;
  if (btn) {
    btn.classList.toggle('active', tracklistOpen);
    btn.setAttribute('aria-pressed', String(tracklistOpen));
  }
  if (persist) {
    try { localStorage.setItem(TRACKLIST_PREF, tracklistOpen ? '1' : '0'); } catch {}
  }
}

function bindTracklistControls() {
  const toggle = q('#pad-amb-list');
  if (toggle) toggle.onclick = () => applyTracklistOpen(!tracklistOpen);
  q('#pad-tl-close')?.addEventListener('click', () => applyTracklistOpen(false));
  q('#pad-tl-prev')?.addEventListener('click', () => ctrl?.step?.(-1));
  q('#pad-tl-next')?.addEventListener('click', () => ctrl?.step?.(1));
  q('#pad-tl-play')?.addEventListener('click', () => ctrl?.toggle?.());
  q('#pad-tl-stop')?.addEventListener('click', () => ctrl?.stop?.());
}

function render(snap) {
  currentSnap = snap;
  renderCategories(snap);
  renderMidiBar();
  renderGrid(snap);
  renderTracklist(snap);
}

// ---------- Modal editar sample individual ----------
function openEditModal(id) {
  const s = currentSnap?.samples?.find((x) => x.id === id);
  if (!s) return;
  editingId = id;
  selectedColor = s.color || 'blue';
  $('#pad-edit-title').textContent = `Editar: ${s.name}`;
  $('#pad-edit-name').value = s.name;
  $('#pad-edit-fav').checked = !!s.fav;

  const catSel = $('#pad-edit-cat');
  catSel.innerHTML = groupsOf(currentSnap)
    .map((g) => `<option value="${esc(g.id)}" ${g.id === s.category ? 'selected' : ''}>${esc(g.icon ? g.icon + ' ' : '')}${esc(g.name)}</option>`)
    .join('');

  const swatchBox = $('#pad-edit-colors');
  swatchBox.innerHTML = PAD_COLORS.map(([cid, label]) =>
    `<button type="button" class="pad-swatch pad-c-${cid} ${selectedColor === cid ? 'on' : ''}" data-swatch="${cid}" title="${esc(label)}" aria-label="${esc(label)}"></button>`
  ).join('');
  swatchBox.querySelectorAll('[data-swatch]').forEach((b) => {
    b.onclick = () => {
      selectedColor = b.dataset.swatch;
      swatchBox.querySelectorAll('.pad-swatch').forEach((n) => n.classList.toggle('on', n === b));
    };
  });

  const delBtn = $('#pad-edit-delete');
  if (delBtn) delBtn.textContent = s.builtin ? 'Ocultar som padrão' : 'Excluir sample';

  $('#pad-edit-modal').hidden = false;
  setTimeout(() => $('#pad-edit-name')?.focus(), 20);
}

function closeEditModal() {
  editingId = '';
  $('#pad-edit-modal').hidden = true;
}

// ---------- Modal cadastro em massa ----------
function refreshBulkGroupSelect(preferId = '') {
  const sel = $('#pad-bulk-group');
  if (!sel) return;
  const groups = groupsOf(currentSnap || { groups: DEFAULT_PAD_GROUPS });
  const target = preferId || sel.value || (currentSnap?.category !== 'all' && currentSnap?.category !== 'fav' ? currentSnap?.category : 'custom');
  sel.innerHTML = groups.map((g) => `<option value="${esc(g.id)}">${esc(g.icon ? g.icon + ' ' : '')}${esc(g.name)}</option>`).join('');
  if (groups.some((g) => g.id === target)) sel.value = target;
}

function updateBulkQueueUi() {
  const qEl = $('#pad-bulk-queue');
  const subBtn = $('#pad-bulk-submit');
  if (!qEl || !subBtn) return;
  if (!bulkFiles.length) {
    qEl.textContent = 'Nenhum arquivo selecionado ainda.';
    subBtn.disabled = true;
    subBtn.textContent = 'Cadastrar tudo';
    return;
  }
  const preview = bulkFiles.slice(0, 8).map((f) => f.name).join(', ');
  const rest = bulkFiles.length > 8 ? ` e mais ${bulkFiles.length - 8}` : '';
  qEl.innerHTML = `<b>${bulkFiles.length} arquivo${bulkFiles.length === 1 ? '' : 's'} pronto${bulkFiles.length === 1 ? '' : 's'}:</b> ${esc(preview)}${esc(rest)}`;
  subBtn.disabled = false;
  subBtn.textContent = `Cadastrar ${bulkFiles.length} sample${bulkFiles.length === 1 ? '' : 's'}`;
}

function openBulkModal(defaultGroupId = '') {
  bulkFiles = [];
  refreshBulkGroupSelect(defaultGroupId);
  const colSel = $('#pad-bulk-color');
  if (colSel) {
    colSel.innerHTML = [
      '<option value="auto">Cores variadas (auto)</option>',
      ...PAD_COLORS.map(([id, label]) => `<option value="${id}">${esc(label)}</option>`),
    ].join('');
  }
  const prog = $('#pad-bulk-progress');
  if (prog) {
    prog.hidden = true;
    prog.textContent = '';
  }
  updateBulkQueueUi();
  $('#pad-bulk-modal').hidden = false;
}

function closeBulkModal() {
  bulkFiles = [];
  $('#pad-bulk-modal').hidden = true;
}

// ---------- Modal criar / editar grupo ----------
function openGroupModal(groupId = '') {
  editingGroupId = groupId || '';
  const existing = groupId ? groupsOf(currentSnap).find((g) => g.id === groupId) : null;
  selectedGroupColor = existing?.color || 'blue';
  $('#pad-group-title').textContent = existing ? `Editar grupo: ${existing.name}` : 'Criar Novo Grupo';
  $('#pad-group-icon').value = existing?.icon || '🎵';
  $('#pad-group-name').value = existing?.name || '';
  const delBtn = $('#pad-group-delete');
  if (delBtn) delBtn.hidden = !existing || groupsOf(currentSnap).length <= 1;

  const box = $('#pad-group-colors');
  box.innerHTML = PAD_COLORS.map(([cid, label]) =>
    `<button type="button" class="pad-swatch pad-c-${cid} ${selectedGroupColor === cid ? 'on' : ''}" data-gswatch="${cid}" title="${esc(label)}"></button>`
  ).join('');
  box.querySelectorAll('[data-gswatch]').forEach((b) => {
    b.onclick = () => {
      selectedGroupColor = b.dataset.gswatch;
      box.querySelectorAll('.pad-swatch').forEach((n) => n.classList.toggle('on', n === b));
    };
  });
  $('#pad-group-modal').hidden = false;
  setTimeout(() => $('#pad-group-name')?.focus(), 20);
}

function closeGroupModal() {
  editingGroupId = '';
  $('#pad-group-modal').hidden = true;
}

// ---------- Fixar no topo via Document Picture-in-Picture ----------
function bindPinButton() {
  const pinBtn = $('#pad-pin');
  if (!pinBtn) return;
  let pipWin = null;
  const updatePinUi = (on) => {
    pinBtn.classList.toggle('active', on);
    pinBtn.setAttribute('aria-pressed', String(on));
    const lbl = $('#pad-pin-lbl');
    if (lbl) lbl.textContent = on ? 'Fixado no topo 📌' : 'Fixar no topo';
  };

  pinBtn.onclick = async () => {
    if (pipWin) {
      pipWin.close();
      pipWin = null;
      updatePinUi(false);
      return;
    }
    if (!('documentPictureInPicture' in window)) {
      toast('Seu navegador não suporta Picture-in-Picture de janela.', 'info');
      return;
    }
    try {
      pipWin = await window.documentPictureInPicture.requestWindow({
        width: Math.min(window.outerWidth || 900, 1080),
        height: Math.min(window.outerHeight || 700, 920),
      });
      for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
        pipWin.document.head.appendChild(node.cloneNode(true));
      }
      pipWin.document.title = 'Pad de Efeitos (No Topo) — CastDeck';
      // Copia o tema/tokens do <html> além do <body>; sem isso o Pad no PiP
      // perde variáveis de cor/escala e fica com aparência quebrada.
      pipWin.document.documentElement.className = document.documentElement.className;
      pipWin.document.documentElement.style.cssText = document.documentElement.style.cssText;
      pipWin.document.body.className = document.body.className;

      const root = $('#pad-win-root');
      const ph = document.createElement('div');
      ph.className = 'pad-pip-ph';
      ph.innerHTML = '<b>Pad fixado sempre no topo 📌</b><p>Os efeitos estão visíveis acima de todos os aplicativos.</p><button type="button" class="btn sm ghost" id="pad-return-pip">↩ Trazer de volta</button>';
      try {
        root.parentNode.insertBefore(ph, root);
        pipWin.document.body.appendChild(root);
      } catch (e) {
        ph.remove();
        pipWin.close();
        pipWin = null;
        throw e;
      }
      updatePinUi(true);

      const restore = () => {
        if (!pipWin) return;
        try {
          if (ph.parentNode) ph.parentNode.insertBefore(root, ph);
          ph.remove();
        } catch {}
        pipWin = null;
        updatePinUi(false);
      };
      pipWin.addEventListener('pagehide', restore);
      ph.querySelector('#pad-return-pip')?.addEventListener('click', () => pipWin?.close());
    } catch (e) {
      console.warn('[pad] PiP:', e);
    }
  };
}

function bindEvents() {
  $('#pad-stop-all')?.addEventListener('click', () => ctrl?.stopAllPads());
  $('#pad-player-stop')?.addEventListener('click', () => ctrl?.stopAllPads());
  $('#pad-player-play')?.addEventListener('click', () => ctrl?.replayLastPad?.());
  $('#pad-amb-prev')?.addEventListener('click', () => ctrl?.step?.(-1));
  $('#pad-amb-play')?.addEventListener('click', () => ctrl?.toggle?.());
  $('#pad-amb-stop')?.addEventListener('click', () => ctrl?.stop?.());
  $('#pad-amb-next')?.addEventListener('click', () => ctrl?.step?.(1));
  $('#pad-amb-mute')?.addEventListener('click', () => ctrl?.setMuted?.(!currentSnap?.ambient?.muted));
  $('#pad-amb-vol')?.addEventListener('input', (e) => ctrl?.setVolume?.(Number(e.target.value) / 100));

  const fsBtn = $('#pad-fs-btn');
  const syncFsUi = () => {
    const on = isFull(document.documentElement);
    if (fsBtn) {
      fsBtn.classList.toggle('active', on);
      fsBtn.setAttribute('aria-pressed', String(on));
    }
    const lbl = $('#pad-fs-lbl');
    if (lbl) lbl.textContent = on ? 'Sair tela cheia' : 'Tela cheia';
  };
  fsBtn?.addEventListener('click', () => toggleFull(document.documentElement));
  onFullChange(syncFsUi);
  syncFsUi();

  $('#pad-win-search')?.addEventListener('input', (e) => ctrl?.setPadSearch(e.target.value));
  $('#pad-search-clear')?.addEventListener('click', () => {
    const inp = $('#pad-win-search');
    if (inp) inp.value = '';
    ctrl?.setPadSearch('');
  });
  $('#pad-win-grouped')?.addEventListener('click', () => ctrl?.setPadGrouped(!(currentSnap?.grouped !== false)));
  $('#pad-win-reorder')?.addEventListener('click', () => {
    reorderOn = !reorderOn;
    if (currentSnap) paintClocksAndToolbar(currentSnap);
  });
  $('#pad-win-midi')?.addEventListener('click', () => {
    midiMode = !midiMode;
    if (!midiMode) padMidi.stopLearn();
    else if (!padMidi.status().active) void padMidi.enable({ silent: true });
    renderMidiBar();
    if (currentSnap) { lastGridKey = ''; renderGrid(currentSnap); }
  });
  $('#pad-win-new-group')?.addEventListener('click', () => openGroupModal(''));
  $('#pad-win-overlap')?.addEventListener('change', (e) => ctrl?.setPadOverlap(e.target.checked));
  $('#pad-win-duck')?.addEventListener('change', (e) => ctrl?.setPadDucking(e.target.checked));
  $('#pad-win-mon')?.addEventListener('change', (e) => ctrl?.setPadMonitor(e.target.checked));
  $('#pad-win-keys')?.addEventListener('change', (e) => {
    hotkeysOn = !!e.target.checked;
    try { localStorage.setItem(KEYS_PREF, hotkeysOn ? '1' : '0'); } catch {}
    if (currentSnap) renderGrid(currentSnap);
  });
  $('#pad-win-mute')?.addEventListener('click', () => ctrl?.setPadMuted?.(!currentSnap?.muted));
  $('#pad-win-vol')?.addEventListener('input', (e) => ctrl?.setPadVolume(Number(e.target.value) / 100));

  $('#pad-qr-btn')?.addEventListener('click', () => {
    const modalEl = $('#pad-qr-modal');
    const bodyEl = $('#pad-qr-body');
    if (!modalEl || !bodyEl) return;
    modalEl.hidden = false;
    mountPadQrView(bodyEl, {
      studioId,
      onInfo: (info) => {
        if (!info.hostOnline && ctrl === standaloneFallback) {
          startStandaloneSignaling(info);
        }
      },
    });
  });
  $('#pad-qr-close')?.addEventListener('click', () => { $('#pad-qr-modal').hidden = true; });
  $('#pad-qr-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) $('#pad-qr-modal').hidden = true;
  });

  // O Safari não suporta webkitdirectory: ao clicar em "pasta", avisa e abre o seletor de arquivos.
function pickPadFolder(input, fallbackInput) {
  if (!input) return;
  if (!('webkitdirectory' in input)) {
    fallbackInput?.click();
    return;
  }
  try { input.value = ''; } catch { }
  input.click();
}
$('#pad-win-bulk')?.addEventListener('click', () => openBulkModal(''));
  $('#pad-win-folder-btn')?.addEventListener('click', () => pickPadFolder($('#pad-win-folder'), $('#pad-win-folder')));
  $('#pad-win-folder')?.addEventListener('change', (e) => {
    const destCat = currentSnap?.category !== 'all' && currentSnap?.category !== 'fav' ? currentSnap?.category : 'custom';
    ctrl?.addPadFiles(e.target.files, { category: destCat });
    e.target.value = '';
  });
  $('#pad-win-restore')?.addEventListener('click', () => ctrl?.restorePresetPads());

  // Confirmar Apagar Tudo
  $('#pad-win-clear')?.addEventListener('click', () => {
    const n = currentSnap?.samples?.length || 0;
    $('#pad-confirm-msg').textContent = `Isso remove todos os ${n} samples atuais (uploads e padrões ocultados) para começar do zero. Você pode restaurar os padrões a qualquer momento em “↺ Padrões”.`;
    $('#pad-confirm-modal').hidden = false;
  });
  $('#pad-confirm-close')?.addEventListener('click', () => { $('#pad-confirm-modal').hidden = true; });
  $('#pad-confirm-no')?.addEventListener('click', () => { $('#pad-confirm-modal').hidden = true; });
  $('#pad-confirm-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) $('#pad-confirm-modal').hidden = true;
  });
  $('#pad-confirm-yes')?.addEventListener('click', async () => {
    $('#pad-confirm-modal').hidden = true;
    await ctrl?.clearAllPads({ force: true });
  });

  // Modal editar sample
  $('#pad-edit-close')?.addEventListener('click', closeEditModal);
  $('#pad-edit-cancel')?.addEventListener('click', closeEditModal);
  $('#pad-edit-modal')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeEditModal(); });
  $('#pad-edit-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editingId) return;
    ctrl?.updatePadMeta(editingId, {
      name: $('#pad-edit-name').value,
      category: $('#pad-edit-cat').value,
      color: selectedColor,
      fav: $('#pad-edit-fav').checked,
    });
    closeEditModal();
  });
  $('#pad-edit-delete')?.addEventListener('click', async () => {
    if (!editingId) return;
    const id = editingId;
    closeEditModal();
    await ctrl?.removePadSample(id);
  });

  // Modal cadastro em massa
  $('#pad-bulk-close')?.addEventListener('click', closeBulkModal);
  $('#pad-bulk-cancel')?.addEventListener('click', closeBulkModal);
  $('#pad-bulk-modal')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeBulkModal(); });
  $('#pad-bulk-pick-files')?.addEventListener('click', () => { const i = $('#pad-bulk-files'); if (i) { try { i.value = ''; } catch { } i.click(); } });
  $('#pad-bulk-pick-folder')?.addEventListener('click', () => pickPadFolder($('#pad-bulk-folder'), $('#pad-bulk-files')));
  $('#pad-bulk-files')?.addEventListener('change', (e) => {
    bulkFiles = [...bulkFiles, ...(e.target.files || [])];
    e.target.value = '';
    updateBulkQueueUi();
  });
  $('#pad-bulk-folder')?.addEventListener('change', (e) => {
    bulkFiles = [...bulkFiles, ...(e.target.files || [])];
    e.target.value = '';
    updateBulkQueueUi();
  });
  $('#pad-bulk-newgrp-btn')?.addEventListener('click', () => {
    const inp = $('#pad-bulk-newgrp-name');
    const g = ctrl?.addPadGroup({ name: inp?.value || '', icon: '🎵', color: $('#pad-bulk-color')?.value === 'auto' ? 'blue' : $('#pad-bulk-color')?.value });
    if (g) {
      if (inp) inp.value = '';
      refreshBulkGroupSelect(g.id);
    }
  });
  const bulkDrop = $('#pad-bulk-drop');
  if (bulkDrop) {
    bulkDrop.addEventListener('dragover', (e) => {
      if ([...(e.dataTransfer?.types || [])].includes('Files')) {
        e.preventDefault();
        bulkDrop.classList.add('over');
      }
    });
    bulkDrop.addEventListener('dragleave', () => bulkDrop.classList.remove('over'));
    bulkDrop.addEventListener('drop', (e) => {
      e.preventDefault();
      bulkDrop.classList.remove('over');
      if (e.dataTransfer?.files?.length) {
        bulkFiles = [...bulkFiles, ...e.dataTransfer.files];
        updateBulkQueueUi();
      }
    });
  }
  $('#pad-bulk-submit')?.addEventListener('click', async () => {
    if (!bulkFiles.length) return;
    const subBtn = $('#pad-bulk-submit');
    const prog = $('#pad-bulk-progress');
    if (subBtn) subBtn.disabled = true;
    if (prog) {
      prog.hidden = false;
      prog.textContent = `Cadastrando 0/${bulkFiles.length}…`;
    }
    const groupId = $('#pad-bulk-group')?.value || 'custom';
    const color = $('#pad-bulk-color')?.value || 'auto';
    await ctrl?.addPadFiles(bulkFiles, {
      category: groupId,
      color,
      onProgress: ({ done, total, name }) => {
        if (prog) prog.textContent = `Cadastrando ${done}/${total}: ${name}`;
      },
    });
    closeBulkModal();
  });

  // Modal grupo
  $('#pad-group-close')?.addEventListener('click', closeGroupModal);
  $('#pad-group-cancel')?.addEventListener('click', closeGroupModal);
  $('#pad-group-modal')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeGroupModal(); });
  $('#pad-group-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#pad-group-name').value.trim();
    const icon = $('#pad-group-icon').value.trim() || '🎵';
    if (!name) return;
    if (editingGroupId) ctrl?.updatePadGroup(editingGroupId, { name, icon, color: selectedGroupColor });
    else ctrl?.addPadGroup({ name, icon, color: selectedGroupColor });
    closeGroupModal();
  });
  $('#pad-group-delete')?.addEventListener('click', () => {
    if (!editingGroupId) return;
    const gid = editingGroupId;
    closeGroupModal();
    ctrl?.removePadGroup(gid);
  });

  // Drag & drop global de arquivos
  const main = $('#pad-win-main');
  if (main) {
    main.addEventListener('dragover', (e) => {
      if (!dragPadId && !dragGroupId && [...(e.dataTransfer?.types || [])].includes('Files')) {
        e.preventDefault();
        main.classList.add('music-drop');
      }
    });
    main.addEventListener('dragleave', () => main.classList.remove('music-drop'));
    main.addEventListener('drop', (e) => {
      if (dragPadId || dragGroupId) return;
      e.preventDefault();
      main.classList.remove('music-drop');
      if (e.dataTransfer?.files?.length) {
        const destCat = currentSnap?.category !== 'all' && currentSnap?.category !== 'fav' ? currentSnap?.category : 'custom';
        ctrl?.addPadFiles(e.dataTransfer.files, { category: destCat });
      }
    });
  }

  // Atalhos do teclado: Esc para tudo ou fecha modal, / ou ↓ busca, 1–0 / Q–P disparam pads visíveis
  window.addEventListener('keydown', (e) => {
    const anyModal = !$('#pad-edit-modal').hidden || !$('#pad-bulk-modal').hidden || !$('#pad-group-modal').hidden || !$('#pad-confirm-modal').hidden || !$('#pad-qr-modal').hidden;
    if (e.key === 'Escape') {
      if (!$('#pad-edit-modal').hidden) return closeEditModal();
      if (!$('#pad-bulk-modal').hidden) return closeBulkModal();
      if (!$('#pad-group-modal').hidden) return closeGroupModal();
      if (!$('#pad-confirm-modal').hidden) { $('#pad-confirm-modal').hidden = true; return; }
      if (!$('#pad-qr-modal').hidden) { $('#pad-qr-modal').hidden = true; return; }
      ctrl?.stopAllPads();
      return;
    }
    const inInput = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.key === 'ArrowDown' || e.key === '/') && !inInput && !anyModal) {
      e.preventDefault();
      $('#pad-win-search')?.focus();
      return;
    }
    if (!hotkeysOn || inInput || anyModal || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const k = e.key.toUpperCase();
    const pos = PAD_HOTKEYS.indexOf(k);
    if (pos < 0 || !currentSnap) return;
    const list = filteredSamples(currentSnap);
    if (list[pos]) {
      e.preventDefault();
      ctrl?.playPad(list[pos].id);
    }
  });

  bindPinButton();
}

// Barra "agora tocando": clique/arraste busca no material que está no ar (útil como playout).
function bindNowBarSeek() {
  const bar = q('.pad-now-bar');
  if (!bar || bar.dataset.seekBound) return;
  bar.dataset.seekBound = '1';
  bar.classList.add('pad-now-bar-seek');
  bar.title = 'Clique ou arraste para ir a um ponto do material que está tocando';
  const seekTo = (ev) => {
    const id = currentSnap?.nowPlaying?.sampleId;
    if (!id || !ctrl?.seekPadPct) return;
    const r = bar.getBoundingClientRect();
    if (!(r.width > 0)) return;
    ctrl.seekPadPct(id, Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)));
  };
  bar.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    try { bar.setPointerCapture(ev.pointerId); } catch {}
    seekTo(ev);
    const move = (e2) => { e2.preventDefault(); seekTo(e2); };
    const up = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
}

function attach() {
  const { music, linked, studioName } = resolveController();
  updateConnUi(linked, studioName);
  bindNowBarSeek();
  if (ctrl === music && unsubscribe) return;
  unsubscribe?.();
  ctrl = music;
  unsubscribe = ctrl.subscribePad(render);
}

bindEvents();
bindTracklistControls();
applyTracklistOpen(tracklistOpen, false);
attach();
try { bridgeBc?.postMessage({ type: 'hello', targetStudioId: studioId }); } catch {}

const openerPoll = setInterval(() => {
  const openerMusic = window.opener && !window.opener.closed ? window.opener.__castdeck?.music : null;
  if (openerMusic && ctrl !== openerMusic) attach();
  else if (!openerMusic) {
    if (!bridgeSnap) {
      try { bridgeBc?.postMessage({ type: 'hello', targetStudioId: studioId }); } catch {}
    }
    if (!bridgeSnap && ctrl !== standaloneFallback) attach();
  }
}, 1500);

window.addEventListener('beforeunload', () => {
  clearInterval(openerPoll);
  stopStandaloneSignaling();
  unsubscribe?.();
});

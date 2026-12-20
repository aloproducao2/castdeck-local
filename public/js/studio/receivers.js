// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// CastLink Receiver (Receptor) — módulo de estúdio isolado de outputs.js (/out) e convidados.
// Envia múltiplos sinais WebRTC em paralelo para cada receptor autenticado por token/PIN,
// mantém tally + catálogo ao vivo, envia deixas/teleprompter e opera IFB bidirecional
// totalmente isolado do áudio de programa (PGM/SDI).
import { Peer } from '../rtc.js';
import { qrSvg } from './qr.js';

const QUALITY_CFG = {
  ultra: { label: 'Broadcast Máxima (50 Mbps)', pgm: 50_000_000, iso: 25_000_000, audio: 320_000, degradation: 'maintain-resolution' },
  alta: { label: 'Alta (LAN/Fibra · 24 Mbps)', pgm: 24_000_000, iso: 12_000_000, audio: 256_000, degradation: 'maintain-resolution' },
  media: { label: 'Moderada (Internet · 8 Mbps)', pgm: 8_000_000, iso: 4_000_000, audio: 192_000, degradation: 'balanced' },
};

function matchesAllowed(allowed, src) {
  if (!Array.isArray(allowed) || !allowed.length || allowed.includes('*')) return true;
  if (allowed.includes(src)) return true;
  if (src.startsWith('guest:') && allowed.includes('guest:*')) return true;
  if (src.startsWith('gscreen:') && allowed.includes('gscreen:*')) return true;
  return false;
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

export function createReceivers({
  S,
  studioId,
  getSig,
  getMixer,
  getStreams,
  $,
  $$,
  esc,
  icons,
  copyText,
  api,
  toast,
  modal,
  getPreviewStream = () => null,
}) {
  const clients = new Map(); // clientId -> { id, rxId, name, allowedSignals, defaultQuality, ifbEnabled, allowTalkback, peer, slots: Map<src, slot>, stats, ifbTalking, mode }
  const known = new Set();
  let list = []; // persistido em server/receivers.js
  let activeSubTab = 'outputs'; // 'outputs' | 'receiver'
  let net = 'lan'; // 'local' | 'lan:<ip>' | 'net'
  let editingId = null; // null = oculto, 'new' = novo, '<rxId>' = editar
  let lastCatalogSig = '';
  let lastTallySig = '';
  let talkingTo = null; // null | 'all' | clientId
  let talkStream = null;
  let talkCtx = null;
  let talkProc = null;
  let playCtx = null;
  let playNextAt = 0;
  let playGain = null;
  let ifbVolume = 1;
  let mountHost = null;
  let pollTimer = null;
  let cachedPvwStream = null;

  const httpPort = () => S.system?.httpPort || Number(location.port) || 3000;

  function linkBases() {
    const out = [{ id: 'local', label: 'Este PC (localhost)', url: `http://localhost:${httpPort()}` }];
    for (const l of S.system?.lan || []) {
      out.push({ id: 'lan:' + l.address, label: `Rede local · ${l.address}`, url: `http://${l.address}:${httpPort()}` });
    }
    if (S.system?.tunnel?.url) {
      out.push({ id: 'net', label: 'Internet (túnel público)', url: String(S.system.tunnel.url).replace(/\/+$/, '') });
    }
    return out;
  }

  function currentBase() {
    const bs = linkBases();
    if (net === 'lan') {
      const firstLan = bs.find((x) => x.id.startsWith('lan:'));
      return firstLan || bs[0];
    }
    return bs.find((x) => x.id === net) || bs[0];
  }

  function linkForToken(token) {
    return `${currentBase().url}/rx/${encodeURIComponent(token)}`;
  }

  function appProtocolUrl(token) {
    return `castlinkrx://open?url=${encodeURIComponent(linkForToken(token))}`;
  }

  // ---------- Catálogo de sinais ----------
  function guestSlots() {
    const map = new Map();
    const guests = [...S.guests.values()].filter((g) => !g.removed);
    guests.forEach((g, idx) => map.set(idx + 1, g));
    return map;
  }

  function catalog() {
    const p = S.system?.presets?.[S.preset] || { width: 1280, height: 720, fps: 30 };
    const vp = Object.values(S.system?.presets || {}).find((x) => x.vertical) || { width: 720, height: 1280 };
    const items = [
      { src: 'pgm', label: 'PGM — Programa', sub: `16:9 · ${p.width}×${p.height}`, kind: 'pgm' },
      { src: 'pvw', label: 'PVW — Prévia', sub: '16:9 · Monitor de prévia', kind: 'pvw' },
      { src: 'vpgm', label: 'Vertical 9:16', sub: `${vp.width}×${vp.height} · Saída vertical`, kind: 'vpgm' },
    ];
    const slotOf = new Map([...guestSlots()].map(([n, g]) => [g.id, n]));
    for (const s of S.sources.values()) {
      if (s.kind === 'image') continue;
      const gslot = s.ownerId && s.ownerId !== 'host' ? slotOf.get(s.ownerId) : null;
      const src = gslot ? `${s.kind === 'screen' ? 'gscreen' : 'guest'}:${gslot}` : s.id;
      const sub = s.kind === 'screen' ? 'Tela' : s.kind === 'media' ? 'Mídia' : s.extraCam ? 'Câmera extra' : s.ownerId === 'host' ? 'Câmera do host' : `Convidado ${gslot || ''}`;
      items.push({ src, label: s.label || s.id, sub: sub.trim(), kind: s.kind });
    }
    return items;
  }

  function sourceIdOf(src) {
    const m = /^(guest|gscreen):(\d+)$/.exec(src || '');
    if (!m) return src;
    const g = guestSlots().get(Number(m[2]));
    return g ? `${g.id}:${m[1] === 'guest' ? 'cam' : 'screen'}` : null;
  }

  function tracksFor(src) {
    const mixer = getMixer();
    const { programStream, vStream } = getStreams();
    if (src === 'pgm') {
      return { v: programStream?.getVideoTracks()[0] || null, a: mixer?.programTrack || null, ok: true };
    }
    if (src === 'vpgm') {
      return { v: vStream?.getVideoTracks()[0] || null, a: mixer?.programTrack || null, ok: true };
    }
    if (src === 'pvw') {
      if (!cachedPvwStream || !cachedPvwStream.getVideoTracks().some((t) => t.readyState === 'live')) {
        try { cachedPvwStream = getPreviewStream?.() || null; } catch { cachedPvwStream = null; }
      }
      return { v: cachedPvwStream?.getVideoTracks?.()[0] || null, a: null, ok: !!cachedPvwStream };
    }
    const id = sourceIdOf(src);
    const s = id && S.sources.get(id);
    if (!s || s.kind === 'image') return { v: null, a: null, ok: false };
    let v = null;
    if (s.kind === 'media') {
      try {
        if (!s._cap || !s._cap.getVideoTracks().some((t) => t.readyState === 'live')) s._cap = s.el?.captureStream?.() || null;
      } catch {}
      v = s._cap?.getVideoTracks?.().find((t) => t.readyState === 'live') || null;
    } else {
      v = s.stream?.getVideoTracks?.().find((t) => t.readyState === 'live') || null;
    }
    return { v, a: mixer?.isoTrack?.(id) || null, ok: !!v || s.kind === 'media' };
  }

  // ---------- Peer WebRTC multi-sinal ----------
  function sendMap(c) {
    const sig = getSig();
    if (!sig) return;
    const entries = [];
    for (const [src, slot] of c.slots.entries()) {
      entries.push({
        src,
        streamId: slot.streamId,
        vMid: slot.vt?.mid || null,
        aMid: slot.at?.mid || null,
        vTrackId: slot.v?.id || null,
        aTrackId: slot.a?.id || null,
        label: slot.label || src,
        kind: slot.kind || 'iso',
        ok: !!slot.ok,
      });
    }
    sig.send({ type: 'signal', to: c.id, data: { rxMap: entries } });
  }

  function applyBitrate(c, slot) {
    const q = QUALITY_CFG[c.defaultQuality] || QUALITY_CFG.alta;
    const isPgm = slot.src === 'pgm' || slot.src === 'vpgm';
    const fps = S.system?.presets?.[S.preset]?.fps || 30;
    try {
      if (slot.at?.sender) c.peer.setMaxBitrate(slot.at.sender, q.audio);
    } catch {}
    try {
      const sender = slot.vt?.sender;
      if (!sender) return;
      const p = sender.getParameters();
      if (!p.encodings?.length) p.encodings = [{}];
      p.encodings[0].maxBitrate = isPgm ? q.pgm : q.iso;
      p.encodings[0].maxFramerate = isPgm ? Math.max(60, fps) : Math.max(30, fps);
      p.encodings[0].scaleResolutionDownBy = 1;
      p.encodings[0].priority = 'high';
      p.encodings[0].networkPriority = 'high';
      p.degradationPreference = q.degradation;
      sender.setParameters(p).catch(() => {});
    } catch {}
  }

  function syncClientTracks(c) {
    let changed = false;
    for (const slot of c.slots.values()) {
      const t = tracksFor(slot.src);
      let slotChanged = false;
      if (t.v && t.v !== slot.v) {
        try { t.v.contentHint = 'detail'; } catch {}
        slot.v = t.v;
        slot.vt?.sender?.replaceTrack(t.v).catch(() => {});
        slotChanged = true;
      }
      if (t.a !== slot.a) {
        if (t.a) { try { t.a.contentHint = 'music'; } catch {} }
        slot.a = t.a || null;
        slot.at?.sender?.replaceTrack(t.a || null).catch(() => {});
        slotChanged = true;
      }
      if (slot.ok !== t.ok) {
        slot.ok = t.ok;
        slotChanged = true;
      }
      if (slotChanged || !slot._bitrateApplied) {
        applyBitrate(c, slot);
        slot._bitrateApplied = true;
      }
      if (slotChanged) changed = true;
    }
    const mapSig = [...c.slots.values()].map((s) => `${s.src}:${s.vt?.mid || ''}:${s.at?.mid || ''}:${s.v?.id || ''}:${s.a?.id || ''}:${s.ok ? 1 : 0}`).join('|');
    if (changed || mapSig !== c._lastMapSig) {
      c._lastMapSig = mapSig;
      sendMap(c);
    }
  }

  function subscribeClient(clientId, requested) {
    const c = clients.get(clientId);
    if (!c) return;
    const catMap = new Map(catalog().map((x) => [x.src, x]));
    const allowed = (requested || []).filter((src) => matchesAllowed(c.allowedSignals, src));
    const unique = [...new Set(allowed)].slice(0, 12);
    // remove assinaturas que saíram
    for (const [src, slot] of [...c.slots.entries()]) {
      if (!unique.includes(src)) {
        try { slot.vt?.sender?.replaceTrack(null).catch(() => {}); } catch {}
        try { slot.at?.sender?.replaceTrack(null).catch(() => {}); } catch {}
        try { if (slot.vt) slot.vt.direction = 'inactive'; } catch {}
        try { if (slot.at) slot.at.direction = 'inactive'; } catch {}
        c.slots.delete(src);
      }
    }
    // adiciona novas assinaturas
    for (const src of unique) {
      if (c.slots.has(src)) continue;
      const t = tracksFor(src);
      const ms = new MediaStream();
      if (t.v) { try { t.v.contentHint = 'detail'; } catch {} }
      if (t.a) { try { t.a.contentHint = 'music'; } catch {} }
      const vt = c.peer.pc.addTransceiver(t.v || 'video', { direction: 'sendonly', streams: [ms] });
      const at = c.peer.pc.addTransceiver(t.a || 'audio', { direction: 'sendonly', streams: [ms] });
      const info = catMap.get(src) || { label: src, kind: 'iso' };
      const slot = {
        src,
        streamId: ms.id,
        vt,
        at,
        v: t.v,
        a: t.a,
        label: info.label,
        kind: info.kind,
        ok: t.ok,
      };
      c.slots.set(src, slot);
      applyBitrate(c, slot);
    }
    sendMap(c);
    setTimeout(() => { if (clients.has(clientId)) sendMap(c); }, 350);
  }

  function addClient(info) {
    if (!info?.id) return;
    removeClient(info.id);
    known.add(info.id);
    const sig = getSig();
    const peer = new Peer({ id: info.id, polite: false, signal: (data) => sig?.send({ type: 'signal', to: info.id, data }) });
    const c = {
      id: info.id,
      rxId: info.rxId || '',
      name: info.name || 'Receptor',
      mode: info.mode || 'web',
      allowedSignals: Array.isArray(info.allowedSignals) ? info.allowedSignals : ['*'],
      defaultQuality: info.defaultQuality || 'alta',
      ifbEnabled: info.ifbEnabled !== false,
      allowTalkback: info.allowTalkback !== false,
      peer,
      slots: new Map(),
      stats: null,
      ifbTalking: false,
    };
    peer.addEventListener('state', (e) => {
      if (e.detail === 'connected') {
        syncClientTracks(c);
        clearTimeout(c._mapTimer);
        c._mapTimer = setTimeout(() => { if (clients.has(c.id)) sendMap(c); }, 400);
      }
      renderIfVisible();
    });
    peer.addEventListener('stuck', () => removeClient(info.id));
    clients.set(info.id, c);
    // Higiene 24/7: mantém known limitado
    if (known.size > 512) {
      for (const k of [...known]) { if (!clients.has(k)) known.delete(k); }
    }
    // envia catálogo + tally inicial imediatamente
    sig?.send({ type: 'rx-catalog', to: c.id, signals: catalog().filter((x) => matchesAllowed(c.allowedSignals, x.src)) });
    sig?.send({ type: 'rx-tally', to: c.id, ...currentTally() });
    refreshList();
  }

  function removeClient(id) {
    const c = clients.get(id);
    if (!c) { known.delete(id); return; }
    if (talkingTo === id) stopTalkback();
    clearTimeout(c._mapTimer);
    for (const slot of c.slots.values()) {
      try { slot.vt?.sender?.replaceTrack(null).catch(() => {}); } catch {}
      try { slot.at?.sender?.replaceTrack(null).catch(() => {}); } catch {}
      slot.v = null; slot.a = null; slot.vt = null; slot.at = null;
    }
    c.slots.clear();
    try { c.peer.close(); } catch {}
    clients.delete(id);
    setTimeout(() => { if (!clients.has(id)) known.delete(id); }, 10_000);
    renderIfVisible();
    refreshList();
  }

  function reset(arr = []) {
    for (const id of [...clients.keys()]) removeClient(id);
    for (const r of arr) addClient(r);
  }

  function currentTally() {
    return {
      pgm: S.solo || S.programSceneId || 'pgm',
      pvw: S.previewSceneId || '',
      live: !!S.live,
      rec: !!S.live?.record,
    };
  }

  function pushCatalogAndTally() {
    const sig = getSig();
    if (!sig || !clients.size) return;
    const cat = catalog();
    const catSig = cat.map((x) => `${x.src}:${x.label}`).join('|');
    if (catSig !== lastCatalogSig) {
      lastCatalogSig = catSig;
      for (const c of clients.values()) {
        sig.send({ type: 'rx-catalog', to: c.id, signals: cat.filter((x) => matchesAllowed(c.allowedSignals, x.src)) });
      }
    }
    const tally = currentTally();
    const tSig = `${tally.pgm}|${tally.pvw}|${tally.live ? 1 : 0}|${tally.rec ? 1 : 0}`;
    if (tSig !== lastTallySig) {
      lastTallySig = tSig;
      sig.send({ type: 'rx-tally', ...tally });
    }
  }

  // ---------- IFB (Estúdio -> Receptor e Talkback -> Estúdio) ----------
  function ensurePlayCtx() {
    if (!playCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      playCtx = new AC({ sampleRate: 16000 });
      playGain = playCtx.createGain();
      playGain.gain.value = ifbVolume;
      playGain.connect(playCtx.destination);
    }
    if (playCtx.state === 'suspended') playCtx.resume().catch(() => {});
    return playCtx;
  }

  function playIncomingIfb(b64, sr = 16000) {
    try {
      const ctx = ensurePlayCtx();
      if (!ctx || !playGain) return;
      const samples = base64ToFloat32(b64);
      if (!samples.length) return;
      const buf = ctx.createBuffer(1, samples.length, sr);
      buf.copyToChannel(samples, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(playGain);
      src.onended = () => { try { src.disconnect(); } catch {} };
      const now = ctx.currentTime;
      if (playNextAt < now || playNextAt > now + 0.5) playNextAt = now + 0.04;
      src.start(playNextAt);
      playNextAt += buf.duration;
    } catch {}
  }

  async function startTalkback(target = 'all') {
    if (talkingTo === target) return stopTalkback();
    stopTalkback();
    try {
      talkStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const AC = window.AudioContext || window.webkitAudioContext;
      talkCtx = new AC({ sampleRate: 16000 });
      const src = talkCtx.createMediaStreamSource(talkStream);
      talkProc = talkCtx.createScriptProcessor(1024, 1, 1);
      talkingTo = target;
      const sig = getSig();
      sig?.send({ type: 'rx-ifb-state', to: target === 'all' ? undefined : target, hostTalking: true });
      talkProc.onaudioprocess = (ev) => {
        if (!talkingTo) return;
        const ch = ev.inputBuffer.getChannelData(0);
        const data = pcmToBase64(ch);
        sig?.send({ type: 'rx-ifb-audio', to: talkingTo === 'all' ? undefined : talkingTo, data, sr: talkCtx?.sampleRate || 16000 });
      };
      src.connect(talkProc);
      talkProc.connect(talkCtx.destination);
      renderIfVisible();
    } catch (e) {
      toast?.('Não foi possível abrir o microfone para IFB: ' + (e.message || e), 'err');
      stopTalkback();
    }
  }

  function stopTalkback() {
    const prev = talkingTo;
    talkingTo = null;
    if (prev) getSig()?.send({ type: 'rx-ifb-state', to: prev === 'all' ? undefined : prev, hostTalking: false });
    try { talkProc?.disconnect(); } catch {}
    try { talkCtx?.close(); } catch {}
    try { talkStream?.getTracks().forEach((t) => t.stop()); } catch {}
    talkProc = null;
    talkCtx = null;
    talkStream = null;
    renderIfVisible();
  }

  function sendPrompt(toClientId, text, level = 'cue', durationMs = 10000) {
    const clean = String(text || '').trim();
    if (!clean) return;
    getSig()?.send({ type: 'rx-prompt', to: toClientId || undefined, text: clean, level, durationMs });
    toast?.('Mensagem enviada ao CastLink Receiver', 'ok');
  }

  // ---------- Handlers de sinalização ----------
  function handleSignal(m) {
    const c = clients.get(m.from);
    if (c) {
      c.peer.handle(m.data);
      return true;
    }
    return known.has(m.from);
  }

  function handleMessage(type, m) {
    if (type === 'receiver-joined') addClient(m.receiver);
    else if (type === 'receiver-left') removeClient(m.id);
    else if (type === 'rx-subscribe') subscribeClient(m.from, m.signals);
    else if (type === 'rx-unsubscribe') {
      const c = clients.get(m.from);
      if (c) {
        const drop = new Set(m.signals || []);
        const keep = [...c.slots.keys()].filter((k) => !drop.has(k));
        subscribeClient(m.from, keep);
      }
    } else if (type === 'rx-stats') {
      const c = clients.get(m.from);
      if (c) {
        c.stats = m.stats || null;
        renderIfVisible(true);
      }
    } else if (type === 'rx-ifb-talk') {
      const c = clients.get(m.from);
      if (c) {
        c.ifbTalking = !!m.on;
        renderIfVisible(true);
      }
    } else if (type === 'rx-ifb-audio') {
      playIncomingIfb(m.data, m.sr || 16000);
    }
  }

  // ---------- API REST ----------
  async function refreshList() {
    try {
      const r = await api(`/studios/${studioId}/receivers`);
      if (Array.isArray(r?.receivers)) list = r.receivers;
      updateTabBadge();
      renderIfVisible();
    } catch {}
  }

  function estimatedUploadMbps() {
    let total = 0;
    for (const c of clients.values()) {
      const q = QUALITY_CFG[c.defaultQuality] || QUALITY_CFG.alta;
      for (const s of c.slots.values()) {
        total += (s.src === 'pgm' || s.src === 'vpgm' ? q.pgm : q.iso) / 1_000_000;
      }
    }
    return total;
  }

  // ---------- UI nativa no painel #panel-receiver (Sinais → Receptor) ----------
  function ensureMountHost() {
    mountHost = $('#panel-receiver');
    if (mountHost) mountHost.classList.add('rx-panel-host');
    return mountHost;
  }

  function updateTabBadge() {
    const tabBtn = document.querySelector('[data-tab="receiver"]');
    if (!tabBtn) return;
    let badge = tabBtn.querySelector('.rx-otab-badge');
    const online = clients.size;
    if (!badge && online > 0) {
      badge = document.createElement('span');
      badge.className = 'rx-otab-badge';
      tabBtn.appendChild(badge);
    }
    if (badge) {
      badge.textContent = String(online);
      badge.hidden = online === 0;
      badge.classList.toggle('on', online > 0);
    }
  }

  function switchSubTab() {
    ensureMountHost();
    refreshList();
    render();
  }

  function renderIfVisible(statsOnly = false) {
    updateTabBadge();
    ensureMountHost();
    if (!mountHost || !mountHost.classList.contains('active')) return;
    if (statsOnly) {
      // atualização leve sem destruir foco de formulário
      for (const c of clients.values()) {
        const el = mountHost.querySelector(`[data-rx-stats="${c.rxId}"]`);
        if (el && c.stats) {
          const res = c.stats.width && c.stats.height ? `${c.stats.width}×${c.stats.height}` : '—';
          el.textContent = `${res} · ${c.stats.fps ?? '—'} fps · ${c.stats.mbps ?? '—'} Mbps · ${c.stats.rttMs ?? '—'} ms · ${c.stats.lossPct ?? 0}% perda`;
        }
        const talkEl = mountHost.querySelector(`[data-rx-talk="${c.rxId}"]`);
        if (talkEl) talkEl.hidden = !c.ifbTalking;
      }
      return;
    }
    render();
  }

  function renderForm() {
    if (!editingId) return '';
    const existing = editingId === 'new' ? null : list.find((x) => x.id === editingId);
    const cat = catalog();
    const curAllowed = existing?.allowedSignals || ['*'];
    const allSelected = curAllowed.includes('*');
    return `
      <form class="rx-form" id="rx-form">
        <div class="rx-form-head">
          <strong>${existing ? 'Editar receptor' : 'Novo CastLink Receiver'}</strong>
          <button type="button" class="btn sm ghost" id="rx-form-cancel">Cancelar</button>
        </div>
        <label class="field">
          <span>Nome do receptor</span>
          <input class="input" name="name" required maxlength="80" placeholder="Ex.: Unidade Móvel — DeckLink 1" value="${esc(existing?.name || '')}">
        </label>
        <div class="rx-form-row">
          <label class="field">
            <span>Qualidade padrão</span>
            <select class="input" name="defaultQuality">
              ${Object.entries(QUALITY_CFG).map(([k, q]) => `<option value="${k}" ${(existing?.defaultQuality || 'alta') === k ? 'selected' : ''}>${esc(q.label)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>PIN opcional (4–16)</span>
            <input class="input" name="pin" type="password" minlength="4" maxlength="16" placeholder="${existing?.pinRequired ? 'Manter atual' : 'Sem PIN'}">
          </label>
        </div>
        ${existing?.pinRequired ? `<label class="rx-check"><input type="checkbox" name="clearPin"> <span>Remover PIN existente</span></label>` : ''}
        <div class="rx-form-toggles">
          <label class="rx-check"><input type="checkbox" name="ifbEnabled" ${existing?.ifbEnabled !== false ? 'checked' : ''}> <span>IFB (fone de retorno do operador)</span></label>
          <label class="rx-check"><input type="checkbox" name="allowTalkback" ${existing?.allowTalkback !== false ? 'checked' : ''}> <span>Talkback (operador fala com o estúdio)</span></label>
        </div>
        <div class="field">
          <span>Sinais autorizados</span>
          <div class="rx-sig-chips">
            <label class="rx-chip"><input type="checkbox" name="sigAll" ${allSelected ? 'checked' : ''}> <span>Todos os sinais</span></label>
            ${cat.slice(0, 12).map((s) => `<label class="rx-chip"><input type="checkbox" name="sig" value="${esc(s.src)}" ${allSelected || curAllowed.includes(s.src) ? 'checked' : ''}> <span>${esc(s.label)}</span></label>`).join('')}
          </div>
        </div>
        <div class="rx-form-foot">
          <button type="submit" class="btn sm primary">${existing ? 'Salvar alterações' : 'Criar receptor'}</button>
        </div>
      </form>
    `;
  }

  function render() {
    if (!mountHost) return;
    const bs = linkBases();
    const selVal = net === 'lan' ? (bs.find((b) => b.id.startsWith('lan:'))?.id || bs[0].id) : net;
    const onlineTotal = clients.size;
    const estMbps = estimatedUploadMbps();

    mountHost.innerHTML = `
      <div class="rx-head">
        <div class="rx-brand">
          <img src="/icons/castlink-receiver.svg" width="34" height="34" alt="CastLink Receiver">
          <div>
            <h4>CastLink Receiver</h4>
            <p class="hint">Recepção profissional multi-sinal, HDMI/SDI limpo e IFB isolado.</p>
          </div>
        </div>
        <button type="button" class="btn sm primary" id="rx-btn-new">＋ Novo</button>
      </div>

      <div class="rx-toolbar">
        <select class="input rx-net-sel" id="rx-net-sel" aria-label="Endereço do link">
          ${bs.map((b) => `<option value="${esc(b.id)}" ${b.id === selVal ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}
        </select>
        <div class="rx-metrics-pill" title="Estimativa de upload total para receptores ativos">
          <span class="dot ${onlineTotal ? 'on' : ''}"></span>
          <span>${onlineTotal} online</span>
          ${estMbps > 0 ? `<span class="mono">· ${estMbps.toFixed(1)} Mbps</span>` : ''}
        </div>
      </div>

      ${onlineTotal ? `
        <div class="rx-global-ifb">
          <button type="button" class="btn sm ${talkingTo === 'all' ? 'danger' : ''}" id="rx-talk-all">
            ${talkingTo === 'all' ? '● Encerrar IFB Geral' : '🎙 IFB Geral (Todos)'}
          </button>
          <label class="rx-vol">
            <span>Vol</span>
            <input type="range" id="rx-ifb-vol" min="0" max="1" step="0.05" value="${ifbVolume}">
          </label>
        </div>
      ` : ''}

      ${renderForm()}

      <div class="rx-list">
        ${list.length ? list.map((r) => {
          const conns = [...clients.values()].filter((c) => c.rxId === r.id);
          const isOnline = conns.length > 0;
          const primaryConn = conns[0] || null;
          const url = linkForToken(r.token || '');
          const st = primaryConn?.stats || null;
          const res = st?.width && st?.height ? `${st.width}×${st.height}` : '—';
          return `
            <article class="rx-card ${r.revoked ? 'revoked' : isOnline ? 'online' : ''}" data-rx-id="${esc(r.id)}">
              <div class="rx-card-top">
                <div class="rx-card-title">
                  <span class="rx-dot ${r.revoked ? 'rev' : isOnline ? 'on' : ''}"></span>
                  <strong>${esc(r.name)}</strong>
                  ${r.pinRequired ? `<span class="rx-lock" title="Protegido por PIN">🔒</span>` : ''}
                </div>
                <span class="rx-pill ${r.revoked ? 'rev' : isOnline ? 'on' : ''}">${r.revoked ? 'Revogado' : isOnline ? `Online (${conns.length})` : 'Offline'}</span>
              </div>
              <div class="rx-card-meta">
                <span class="rx-tag">${esc(QUALITY_CFG[r.defaultQuality]?.label || r.defaultQuality)}</span>
                <span class="rx-tag">${r.allowedSignals?.includes('*') ? 'Todos os sinais' : `${r.allowedSignals?.length || 0} sinal(is)`}</span>
                ${r.ifbEnabled ? `<span class="rx-tag">IFB</span>` : ''}
                <span class="rx-talk-badge" data-rx-talk="${esc(r.id)}" ${primaryConn?.ifbTalking ? '' : 'hidden'}>● FALANDO</span>
              </div>
              <div class="rx-stats mono" data-rx-stats="${esc(r.id)}" ${isOnline ? '' : 'hidden'}>
                ${st ? `${res} · ${st.fps ?? '—'} fps · ${st.mbps ?? '—'} Mbps · ${st.rttMs ?? '—'} ms · ${st.lossPct ?? 0}% perda` : 'Conectado — aguardando telemetria…'}
              </div>
              ${r.token ? `
                <div class="rx-link-row">
                  <code title="${esc(url)}">${esc(url)}</code>
                  <button type="button" class="btn sm ghost" data-rx-copy="${esc(url)}" title="Copiar link">${icons?.copy || '📋'}</button>
                  <button type="button" class="btn sm ghost" data-rx-qr="${esc(r.id)}" title="QR Code">QR</button>
                </div>
                <div class="rx-actions">
                  <a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener">Abrir no navegador</a>
                  <button type="button" class="btn sm ghost" data-rx-edit="${esc(r.id)}">Editar</button>
                  <button type="button" class="btn sm ghost" data-rx-revoke="${esc(r.id)}" data-rev="${r.revoked ? '0' : '1'}">${r.revoked ? 'Reativar' : 'Revogar'}</button>
                  <button type="button" class="btn sm ghost danger" data-rx-del="${esc(r.id)}" title="Excluir receptor">✕</button>
                </div>
              ` : ''}
              ${isOnline && primaryConn ? `
                <div class="rx-live-ctl">
                  ${r.ifbEnabled ? `
                    <button type="button" class="btn sm ${talkingTo === primaryConn.id ? 'danger' : ''}" data-rx-ifb="${esc(primaryConn.id)}">
                      ${talkingTo === primaryConn.id ? '● Parar IFB' : '🎙 Falar IFB'}
                    </button>
                  ` : ''}
                  <input class="input rx-cue-input" data-rx-cue-in="${esc(primaryConn.id)}" placeholder="Mensagem / deixa para o operador (não vai ao ar)" maxlength="240">
                  <button type="button" class="btn sm" data-rx-cue-send="${esc(primaryConn.id)}">Enviar</button>
                </div>
                <div class="rx-cue-presets">
                  <button type="button" class="rx-preset" data-rx-preset="NO AR" data-rx-level="cue" data-rx-to="${esc(primaryConn.id)}">NO AR</button>
                  <button type="button" class="rx-preset" data-rx-preset="VOLTA EM 30s" data-rx-level="warn" data-rx-to="${esc(primaryConn.id)}">30s</button>
                  <button type="button" class="rx-preset" data-rx-preset="CHECAR ÁUDIO" data-rx-level="warn" data-rx-to="${esc(primaryConn.id)}">Áudio</button>
                  <button type="button" class="rx-preset" data-rx-preset="AGUARDE DEIXA" data-rx-level="info" data-rx-to="${esc(primaryConn.id)}">Aguarde</button>
                </div>
              ` : ''}
            </article>
          `;
        }).join('') : `
          <div class="rx-empty">
            <img src="/icons/castlink-receiver.svg" width="52" height="52" alt="">
            <strong>Nenhum receptor criado ainda</strong>
            <p class="hint">Crie um link dedicado para abrir no navegador ou no software CastLink Receiver com saída HDMI/SDI e IFB isolado.</p>
            <button type="button" class="btn sm primary" id="rx-empty-new">＋ Criar primeiro receptor</button>
          </div>
        `}
      </div>
    `;

    // Bind events
    mountHost.querySelector('#rx-btn-new')?.addEventListener('click', () => { editingId = 'new'; render(); });
    mountHost.querySelector('#rx-empty-new')?.addEventListener('click', () => { editingId = 'new'; render(); });
    mountHost.querySelector('#rx-net-sel')?.addEventListener('change', (e) => { net = e.target.value; render(); });
    mountHost.querySelector('#rx-talk-all')?.addEventListener('click', () => startTalkback('all'));
    mountHost.querySelector('#rx-ifb-vol')?.addEventListener('input', (e) => {
      ifbVolume = Number(e.target.value);
      if (playGain) playGain.gain.value = ifbVolume;
    });
    mountHost.querySelector('#rx-form-cancel')?.addEventListener('click', () => { editingId = null; render(); });
    const form = mountHost.querySelector('#rx-form');
    if (form) {
      const sigAll = form.querySelector('[name="sigAll"]');
      const sigs = [...form.querySelectorAll('[name="sig"]')];
      sigAll?.addEventListener('change', () => sigs.forEach((cb) => { cb.checked = sigAll.checked; }));
      sigs.forEach((cb) => cb.addEventListener('change', () => { if (!cb.checked && sigAll) sigAll.checked = false; }));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const allowedSignals = form.querySelector('[name="sigAll"]')?.checked
          ? ['*']
          : [...form.querySelectorAll('[name="sig"]:checked')].map((x) => x.value);
        const body = {
          name: String(fd.get('name') || '').trim(),
          defaultQuality: String(fd.get('defaultQuality') || 'alta'),
          ifbEnabled: !!form.querySelector('[name="ifbEnabled"]')?.checked,
          allowTalkback: !!form.querySelector('[name="allowTalkback"]')?.checked,
          allowedSignals: allowedSignals.length ? allowedSignals : ['pgm'],
        };
        const pin = String(fd.get('pin') || '').trim();
        if (pin) body.pin = pin;
        if (form.querySelector('[name="clearPin"]')?.checked) body.clearPin = true;
        try {
          if (editingId === 'new') {
            await api(`/studios/${studioId}/receivers`, { method: 'POST', body });
            toast?.('CastLink Receiver criado', 'ok');
          } else {
            await api(`/studios/${studioId}/receivers/${editingId}`, { method: 'PATCH', body });
            toast?.('Receptor atualizado', 'ok');
          }
          editingId = null;
          await refreshList();
        } catch (err) {
          toast?.(err.message || 'Erro ao salvar receptor', 'err');
        }
      });
    }

    mountHost.querySelectorAll('[data-rx-copy]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.rxCopy)));
    mountHost.querySelectorAll('[data-rx-qr]').forEach((b) => b.addEventListener('click', () => {
      const r = list.find((x) => x.id === b.dataset.rxQr);
      if (!r?.token) return;
      const url = linkForToken(r.token);
      if (modal) {
        modal({
          title: `QR — ${r.name}`,
          body: `<div class="rx-qr-modal"><div class="rx-qr-box">${qrSvg(url, 220)}</div><code>${esc(url)}</code></div>`,
        });
      } else {
        copyText(url);
      }
    }));
    mountHost.querySelectorAll('[data-rx-edit]').forEach((b) => b.addEventListener('click', () => { editingId = b.dataset.rxEdit; render(); }));
    mountHost.querySelectorAll('[data-rx-revoke]').forEach((b) => b.addEventListener('click', async () => {
      const revoked = b.dataset.rev === '1';
      await api(`/studios/${studioId}/receivers/${b.dataset.rxRevoke}/revoke`, { method: 'POST', body: { revoked } });
      toast?.(revoked ? 'Receptor revogado' : 'Receptor reativado', 'ok');
      await refreshList();
    }));
    mountHost.querySelectorAll('[data-rx-del]').forEach((b) => b.addEventListener('click', async () => {
      await api(`/studios/${studioId}/receivers/${b.dataset.rxDel}`, { method: 'DELETE' });
      toast?.('Receptor excluído', 'ok');
      await refreshList();
    }));
    mountHost.querySelectorAll('[data-rx-ifb]').forEach((b) => b.addEventListener('click', () => startTalkback(b.dataset.rxIfb)));
    mountHost.querySelectorAll('[data-rx-cue-send]').forEach((b) => b.addEventListener('click', () => {
      const to = b.dataset.rxCueSend;
      const inp = mountHost.querySelector(`[data-rx-cue-in="${to}"]`);
      if (!inp) return;
      sendPrompt(to, inp.value, 'cue', 10000);
      inp.value = '';
    }));
    mountHost.querySelectorAll('[data-rx-preset]').forEach((b) => b.addEventListener('click', () => {
      sendPrompt(b.dataset.rxTo, b.dataset.rxPreset, b.dataset.rxLevel || 'cue', 9000);
    }));
  }

  function open() {
    ensureMountHost();
    refreshList();
    render();
  }

  if (!pollTimer) {
    pollTimer = setInterval(() => {
      if (!clients.size) return;
      for (const c of clients.values()) syncClientTracks(c);
      pushCatalogAndTally();
    }, 1500);
  }

  return {
    open,
    reset,
    handleSignal,
    handleMessage,
    switchSubTab,
    getActiveTab: () => activeSubTab,
    onlineCount: () => clients.size,
  };
}

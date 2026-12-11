// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Aba Interação → Mensagens: o público escaneia um QR Code no vídeo e manda um texto curto ou um áudio pelo
// celular (página /msg/<estúdio>). Mesmo esquema da votação (widgets.js): o estúdio publica a "caixa" no
// servidor a cada 1,5 s e leva as mensagens novas. Nada vai ao ar sozinho (a não ser com "automático"):
// o host vê a lista chegando e escolhe o que mostrar. Áudios tocam no programa pelo mixer.
import { renderQr, paintWidgetPreview } from './widgets-draw.js';

const POS = [
  ['bl', 'Embaixo à esquerda'],
  ['br', 'Embaixo à direita'],
  ['tl', 'Em cima à esquerda'],
  ['tr', 'Em cima à direita'],
  ['ml', 'Meio à esquerda'],
  ['mr', 'Meio à direita'],
];
const DURS = [[0, 'Manual'], [8, '8 s'], [12, '12 s'], [20, '20 s'], [30, '30 s']];
const FILTERS = [['all', 'Todas'], ['new', 'Não exibidas'], ['text', 'Texto'], ['audio', 'Áudio'], ['media', 'Mídia']];
const MAX_LIST = 200;
const MEDIA_KINDS = new Set(['image', 'video', 'sticker']);
const hasMedia = (m) => MEDIA_KINDS.has(m?.kind) && !!m?.src;
// Figurinhas animadas do WhatsApp podem chegar como WebP animado (imagem) ou
// como vídeo WebM/MP4 com áudio. O tipo real decide entre <img> e <video>.
const isVideoLike = (m) => m?.kind === 'video' || /^video\//i.test(String(m?.mediaMime || '')) || /\.(mp4|webm|mov)(?:[?#]|$)/i.test(String(m?.src || ''));
const uid = () => Math.random().toString(36).slice(2, 10);
// WhatsApp pode mandar pushName/chatName vazio e o JID vira telefone/LID numérico.
// Nome numérico não entra no cartão nem no PGM: usa um rótulo neutro.
const safePersonName = (name, fallback = 'Espectador') => {
  const s = String(name ?? '').trim();
  if (!s) return fallback;
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 8 && /^[+\d\s().-]+$/.test(s)) return fallback;
  return s;
};
const posOpts = (v) => POS.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
const hhmm = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmtDur = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, '0')}`;

// data URL → blob: URL (não guarda strings enormes no DOM nem na memória da lista)
function dataToBlobUrl(d) {
  const i = d.indexOf(',');
  const mime = d.slice(5, i).split(';')[0] || 'audio/webm';
  const bin = atob(d.slice(i + 1));
  const u8 = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
  return URL.createObjectURL(new Blob([u8], { type: mime }));
}

import { confirmDialog } from '../ui.js';

export function createMessages({ S, comp, $, $$, esc, toast, icons, modal, saveStudio, api, studioId, copyText, getMixer, onAir = () => {}, onUnread = () => {} }) {
  const cfg = () => (S.brand.msgBox ||= { title: 'Mande sua mensagem', audio: true, auto: false, pos: 'bl', qrPos: 'br', qrSize: 100, qrOffsetX: 0, qrOffsetY: 0, dur: 12, mediaPos: 'mr', mediaSound: true, mediaSoundV: 2 });
  // A primeira versão da mídia nascia muda. Ao atualizar, leva uma vez o som do
  // vídeo para o PGM mesmo em estúdios que já tinham o objeto msgBox salvo.
  if (S.brand.msgBox && S.brand.msgBox.mediaSoundV !== 2) {
    S.brand.msgBox.mediaSound = true;
    S.brand.msgBox.mediaSoundV = 2;
    try { saveStudio?.(); } catch {}
  }
  const list = []; // mais nova primeiro
  const blocked = new Set(); // aparelhos bloqueados nesta sessão
  const listeners = new Set(); // outras abas (WhatsApp) que mostram os mesmos cartões
  let emitT = 0;
  function emit() {
    clearTimeout(emitT);
    emitT = setTimeout(() => {
      for (const fn of listeners) {
        try {
          fn();
        } catch {}
      }
    }, 25);
  }
  const session = uid(); // a página do público usa para saber se a caixa mudou
  let open = false; // recebendo mensagens
  let airQr = false;
  let externalQr = null; // { url, title } quando o QR vem do WhatsApp
  let airMsg = null; // id da mensagem no ar
  let unread = 0;
  let filter = 'all';
  let hideT = 0;
  let player = null; // { id, el, stop }
  let synced = false;
  let syncing = false;
  let base = '';
  let localOnly = false;
  let baseAt = 0;

  const brandColor = () => comp.brand?.color || S.brand.color || '#7c5cff';
  const msgUrl = () => {
    const b = base || S.system?.tunnel?.url || S.system?.lan?.[0]?.url || location.origin;
    return b && studioId ? `${String(b).replace(/\/+$/, '')}/msg/${encodeURIComponent(studioId)}` : '';
  };

  async function refreshBase(force) {
    if (!api || (!force && Date.now() - baseAt < 15000)) return;
    baseAt = Date.now();
    try {
      const sys = await api('/system');
      const t = sys.tunnel?.url || '';
      const b = t || sys.lan?.[0]?.url || location.origin;
      if (b !== base || !t !== localOnly) {
        base = b;
        localOnly = !t;
        paintWarn();
      }
    } catch {}
  }

  // ---------------- sincronização com o servidor ----------------
  setInterval(async () => {
    if (!api || !studioId || syncing) return;
    const active = open || airQr; // QR no ar com recebimento pausado: a página mostra "pausado"
    if (!active && !synced) return;
    syncing = true;
    if (active) refreshBase();
    try {
      const box = active ? { session, open, title: cfg().title, audio: cfg().audio !== false } : null;
      const r = await api(`/studios/${encodeURIComponent(studioId)}/msgs`, { method: 'POST', body: { box } });
      synced = active;
      if (r?.msgs?.length) receive(r.msgs);
    } catch {
    } finally {
      syncing = false;
    }
  }, 1500);

  function receive(msgs) {
    const fresh = [];
    for (const raw of msgs) {
      if (blocked.has(raw.sender) || list.some((x) => x.id === raw.id)) continue;
      const m = { id: raw.id, sender: raw.sender, name: safePersonName(raw.name, 'Espectador'), text: raw.text || '', dur: raw.dur || 0, at: raw.at || Date.now(), audio: false, src: '', shown: false, read: false };
      if (raw.audio) {
        try {
          m.src = dataToBlobUrl(raw.audio);
          m.audio = true;
          m.kind = 'audio';
        } catch {
          if (!m.text) continue;
        }
      }
      if (raw.mediaUrl) {
        m.src = raw.mediaUrl;
        m.kind = raw.kind || 'image';
        m.mediaW = Number(raw.mediaW) || 0;
        m.mediaH = Number(raw.mediaH) || 0;
      }
      list.unshift(m);
      fresh.push(m);
    }
    if (!fresh.length) return;
    // limite da lista: descarta as mais antigas (menos a que está no ar)
    while (list.length > MAX_LIST) {
      const i = list.findLastIndex((x) => x.id !== airMsg);
      const [gone] = list.splice(i, 1);
      if (gone?.src) URL.revokeObjectURL(gone.src);
    }
    const viewing = S.tab === 'messages' && !document.hidden && $('#mb-list');
    if (viewing) fresh.forEach((m) => (m.read = true));
    else {
      unread += fresh.length;
      onUnread(unread);
    }
    const last = fresh[fresh.length - 1];
    toast(fresh.length > 1 ? `💬 ${fresh.length} mensagens novas do público` : `💬 ${last.audio ? 'Áudio' : 'Mensagem'} de ${safePersonName(last.name, 'Espectador')}`);
    if (cfg().auto && !airMsg) showMsg(fresh[fresh.length - 1]);
    if ($('#mb-list')) {
      // novas entram no topo sem redesenhar a lista (não interrompe um áudio que o host está ouvindo)
      const box = $('#mb-list');
      if (!box.querySelector('.msg-item')) paintList();
      else for (const m of fresh) if (matches(m)) box.prepend(itemEl(m, true));
      paintCount();
    }
    emit();
  }

  function markRead() {
    if (!unread && !list.some((m) => !m.read)) return;
    list.forEach((m) => (m.read = true));
    unread = 0;
    onUnread(0);
  }
  // janela minimizada/escondida com a aba aberta: ao voltar, o que chegou conta como lido
  document.addEventListener('visibilitychange', () => !document.hidden && S.tab === 'messages' && $('#mb-list') && markRead());

  // ---------------- no ar ----------------
  let mediaPlayer = null;
  function stopMediaPlayer() {
    const mp = mediaPlayer;
    mediaPlayer = null;
    if (!mp) return;
    try { mp.el.pause(); } catch {}
    try { mp.el.removeAttribute('src'); mp.el.load(); } catch {}
    try { mp.el.remove(); } catch {}
    try { mp.stop?.(); } catch {}
  }
  function stopPlayer() {
    if (player) {
      try { player.el.pause(); } catch {}
      player.stop?.();
      player = null;
    }
    stopMediaPlayer();
  }

  // Figurinha WebP animada: <img> anima no HTML, mas o canvas do PGM recebe
  // sempre o primeiro quadro. O ImageDecoder (Chromium) entrega os quadros e
  // desenhamos o quadro atual num canvas usado pelo overlay.
  function makeStickerCanvas(m) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Number(m.mediaW) || 256);
    canvas.height = Math.max(1, Number(m.mediaH) || 256);
    const mp = { kind: 'sticker', el: canvas, ready: false, w: canvas.width, h: canvas.height, video: false, animated: false };
    const fallback = () => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        mp.el = img;
        mp.ready = true;
        mp.w = img.naturalWidth || mp.w;
        mp.h = img.naturalHeight || mp.h;
      };
      img.src = m.src;
    };
    if (typeof window.ImageDecoder !== 'function') { fallback(); return mp; }
    let stopped = false;
    let timer = null;
    let decoder = null;
    (async () => {
      try {
        const res = await fetch(m.src, { cache: 'no-store' });
        if (!res.ok) throw new Error('fetch');
        const buf = await res.arrayBuffer();
        decoder = new ImageDecoder({ data: buf, type: m.mediaMime || 'image/webp' });
        await decoder.tracks.ready;
        const track = decoder.tracks.selectedTrack;
        const count = Math.max(1, track?.frameCount || 1);
        mp.animated = count > 1;
        let index = 0;
        const drawFrame = async () => {
          if (stopped) return;
          try {
            const { image } = await decoder.decode({ frameIndex: index });
            if (stopped) { try { image.close(); } catch {} return; }
            if (canvas.width !== image.displayWidth || canvas.height !== image.displayHeight) {
              canvas.width = image.displayWidth;
              canvas.height = image.displayHeight;
            }
            canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
            canvas.getContext('2d').drawImage(image, 0, 0);
            mp.ready = true;
            mp.w = canvas.width;
            mp.h = canvas.height;
            const delay = Math.max(40, Math.min(1500, (Number(image.duration) || 100000) / 1000));
            try { image.close(); } catch {}
            index = (index + 1) % count;
            timer = setTimeout(drawFrame, delay);
          } catch {
            fallback();
          }
        };
        mp.stop = () => {
          stopped = true;
          clearTimeout(timer);
          try { decoder?.close(); } catch {}
        };
        await drawFrame();
      } catch {
        fallback();
      }
    })();
    return mp;
  }

  function makeMediaPlayer(m, onEnded) {
    const sound = cfg().mediaSound !== false;
    const videoLike = isVideoLike(m);
    if (!videoLike && m.kind === 'sticker') return makeStickerCanvas(m);
    if (!videoLike) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { mediaPlayer && mediaPlayer.el === img && Object.assign(mediaPlayer, { ready: true, w: img.naturalWidth, h: img.naturalHeight }); };
      img.src = m.src;
      return { kind: m.kind, el: img, ready: false, w: m.mediaW || 0, h: m.mediaH || 0, video: false };
    }
    const video = document.createElement('video');
    video.src = m.src;
    video.playsInline = true;
    video.preload = 'auto';
    video.loop = m.kind === 'sticker';
    video.muted = !sound;
    video.setAttribute('playsinline', '');
    video.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;bottom:-10px;opacity:.001;pointer-events:none;';
    document.body.appendChild(video);
    let stop = null;
    const mixer = getMixer?.();
    if (sound && mixer) {
      try { stop = mixer.playOnProgram(video); } catch { video.muted = true; }
    }
    const mp = { kind: m.kind, el: video, ready: false, w: m.mediaW || 0, h: m.mediaH || 0, video: true, stop };
    video.addEventListener('loadedmetadata', () => {
      mp.ready = video.readyState >= 1;
      mp.w = video.videoWidth || mp.w;
      mp.h = video.videoHeight || mp.h;
      mp.dur = Number.isFinite(video.duration) ? video.duration : 0;
    }, { once: true });
    video.addEventListener('canplay', () => { mp.ready = true; });
    video.addEventListener('ended', () => {
      try { stop?.(); } catch {}
      onEnded?.();
    });
    video.play().catch(() => {});
    return mp;
  }

  function showMsg(m) {
    if (!m) return;
    clearTimeout(hideT);
    stopPlayer();
    const prev = airMsg;
    airMsg = m.id;
    m.shown = true;
    m.read = true;
    const isMedia = hasMedia(m);
    if (isMedia) {
      mediaPlayer = makeMediaPlayer(m, () => {
        if (airMsg !== m.id) return;
        hideT = setTimeout(() => airMsg === m.id && hideMsg(), 1200);
        refreshItem(m.id);
      });
    }
    const data = {
      id: m.id,
      name: safePersonName(m.name, 'Espectador'),
      text: m.text,
      kind: m.kind || (m.audio ? 'audio' : 'text'),
      audio: m.audio,
      dur: m.dur,
      media: mediaPlayer,
      playing: () => (m.audio ? !!player && player.id === m.id && !player.el.paused : !!mediaPlayer?.el && !mediaPlayer.el.paused),
      progress: () => {
        if (m.audio) {
          if (!player || player.id !== m.id) return 0;
          const d = Number.isFinite(player.el.duration) && player.el.duration > 0 ? player.el.duration : m.dur || 1;
          return player.el.currentTime / d;
        }
        if (mediaPlayer?.kind === 'video' && Number.isFinite(mediaPlayer.el.duration) && mediaPlayer.el.duration > 0) {
          return mediaPlayer.el.currentTime / mediaPlayer.el.duration;
        }
        return 0;
      },
    };
    // Mídia usa uma posição própria: no horizontal, lateral (evita GC/letreiro);
    // no vertical, centro, porque a faixa de baixo é da interface do celular.
    const pos = isMedia ? (cfg().mediaPos || 'mr') : (cfg().pos || 'bl');
    comp.wg.show('msg', 'msg', () => data, pos, 'both', isMedia ? 'mc' : null);
    const dur = cfg().dur || 0;
    if (m.audio && m.src) {
      const el = new Audio();
      el.src = m.src;
      const mixer = getMixer?.();
      let stop = null;
      try {
        stop = mixer ? mixer.playOnProgram(el) : null;
      } catch {}
      player = { id: m.id, el, stop };
      el.onended = () => {
        if (player?.el !== el) return;
        stopPlayer();
        // terminou de tocar: sai do ar sozinho (a não ser no modo manual)
        if (dur > 0) hideT = setTimeout(() => airMsg === m.id && hideMsg(), 2000);
        refreshItem(m.id);
      };
      el.play().catch(() => toast('Não foi possível tocar o áudio', 'err'));
    } else if (isMedia) {
      // imagem: usa o tempo configurado. Vídeo: sai quando termina (o player
      // avisa em onEnded), para não cortar um vídeo longo no meio.
      if (m.kind !== 'video' && dur > 0) hideT = setTimeout(() => airMsg === m.id && hideMsg(), dur * 1000);
    } else if (dur > 0) hideT = setTimeout(() => airMsg === m.id && hideMsg(), dur * 1000);
    onAir();
    if (prev) refreshItem(prev);
    refreshItem(m.id);
    emit();
  }

  function hideMsg() {
    clearTimeout(hideT);
    stopPlayer();
    const prev = airMsg;
    comp.wg.hide('msg');
    airMsg = null;
    onAir();
    if (prev) refreshItem(prev);
    emit();
  }

  function qrPayload() {
    const c = cfg();
    return {
      url: externalQr ? externalQr.url : msgUrl(),
      title: externalQr ? externalQr.title : c.title,
      audio: externalQr ? true : c.audio !== false,
      size: c.qrSize ?? 100,
      offsetX: c.qrOffsetX || 0,
      offsetY: c.qrOffsetY || 0,
    };
  }

  function setQrLayout(patch = {}) {
    const c = cfg();
    if (patch.pos !== undefined) c.qrPos = String(patch.pos);
    if (patch.size !== undefined) c.qrSize = Math.max(55, Math.min(180, Number(patch.size) || 100));
    if (patch.offsetX !== undefined) c.qrOffsetX = Math.max(-40, Math.min(40, Number(patch.offsetX) || 0));
    if (patch.offsetY !== undefined) c.qrOffsetY = Math.max(-40, Math.min(40, Number(patch.offsetY) || 0));
    saveStudio();
    if (airQr) comp.wg.show('msgqr', 'msgqr', qrPayload, c.qrPos || 'br');
    return { ...c };
  }
  function qrLayout() {
    const c = cfg();
    return { pos: c.qrPos || 'br', size: c.qrSize ?? 100, offsetX: c.qrOffsetX || 0, offsetY: c.qrOffsetY || 0 };
  }

  function showQr() {
    if (!open) {
      open = true;
      toast('Recebimento de mensagens aberto', 'ok');
    }
    refreshBase(true);
    externalQr = null;
    comp.wg.show('msgqr', 'msgqr', qrPayload, cfg().qrPos || 'br');
    airQr = true;
    onAir();
    paintHead();
  }
  function hideQr() {
    comp.wg.hide('msgqr');
    airQr = false;
    onAir();
    paintHead();
  }

  // QR externo (WhatsApp): o público lê e cai direto na conversa do número conectado.
  function showExternalQr(url, title = 'Mande sua mensagem') {
    const u = String(url || '').trim();
    if (!u) return;
    externalQr = { url: u, title };
    comp.wg.show('msgqr', 'msgqr', qrPayload, cfg().qrPos || 'br');
    airQr = true;
    onAir();
    paintHead();
  }

  function setOpen(on) {
    open = on;
    if (on) refreshBase(true);
    toast(on ? 'Recebendo mensagens — mostre o QR Code ou mande o link para o público' : 'Recebimento pausado', on ? 'ok' : undefined);
    paintHead();
  }

  async function openLink() {
    await refreshBase(true);
    const url = msgUrl();
    await modal(
      `<h3>Mensagens pelo celular</h3>
       <p class="sub">O público abre este link (ou escaneia o QR Code) e manda um texto curto ou um áudio. Você também pode colar o link no chat das redes.</p>
       ${localOnly ? '<div class="status-banner" style="margin-bottom:12px">O túnel público está desligado: este link só funciona para quem está na mesma rede Wi-Fi (e mostra aviso de certificado). Ligue o túnel em Painel → Conexão para receber de qualquer lugar.</div>' : ''}
       <div class="qm-preview"><canvas id="ml-cv" width="300" height="300"></canvas></div>
       <div class="list-item card" style="box-shadow:none;padding:10px 14px"><div class="meta" style="min-width:0"><strong>${esc(cfg().title)}</strong><span style="overflow-wrap:anywhere">${esc(url || 'Link indisponível')}</span></div>
         <button class="btn sm primary" id="ml-copy" ${url ? '' : 'disabled'}>${icons.copy || ''} Copiar</button></div>
       <div class="modal-actions"><button class="btn primary" data-close>Pronto</button></div>`,
      {
        onMount: (m) => {
          const cv = $('#ml-cv', m);
          const src = url ? renderQr({ url, useBrand: true }, (u) => comp.image(u), brandColor()) : null;
          if (src) cv.getContext('2d').drawImage(src, 5, 5, 290, (290 * src.height) / src.width);
          $('#ml-copy', m).onclick = () => copyText?.(url);
        },
      },
    );
  }

  // ---------------- painel ----------------
  const matches = (m) => filter === 'all' || (filter === 'new' && !m.shown) || (filter === 'text' && !m.audio && !hasMedia(m)) || (filter === 'audio' && m.audio) || (filter === 'media' && hasMedia(m));

  function itemEl(m, fresh = false) {
    const on = airMsg === m.id;
    const el = document.createElement('div');
    el.className = `wg-item msg-item ${on ? 'showing' : ''} ${fresh ? 'fresh' : ''}`;
    el.dataset.id = m.id;
    const shownName = safePersonName(m.name, m.source === 'whatsapp' ? 'Contato do WhatsApp' : 'Espectador');
    const initial = shownName.trim().charAt(0).toUpperCase() || '?';
    el.innerHTML = `
      <div class="msg-row">
        <span class="msg-av" aria-hidden="true">${esc(initial)}</span>
        <div class="msg-main">
          <div class="msg-top"><strong class="msg-name" translate="no">${esc(shownName)}</strong>${m.source === 'whatsapp' ? '<span class="pill wa-src">WhatsApp</span>' : ''}${hasMedia(m) ? `<span class="pill msg-kind">${m.kind === 'video' ? 'VÍDEO' : m.kind === 'sticker' ? 'FIGURINHA' : 'IMAGEM'}</span>` : ''}${m.audio ? `<span class="pill">🎤 ${fmtDur(m.dur)}</span>` : ''}<span class="hint">${hhmm(m.at)}</span>
            ${on ? '<span class="pill ok">NO AR</span>' : m.shown ? '<span class="pill">EXIBIDA</span>' : ''}</div>
          ${m.text ? `<p class="msg-tx" translate="no">${esc(m.text)}</p>` : ''}
          ${hasMedia(m) ? `<div class="msg-media-wrap">${isVideoLike(m)
            ? `<video class="msg-media msg-video" controls muted playsinline ${m.kind === 'sticker' ? 'loop' : ''} preload="metadata" src="${esc(m.src)}" title="${m.kind === 'sticker' ? 'Prévia da figurinha' : 'Ver este vídeo antes de levar ao ar'}"></video>`
            : `<img class="msg-media${m.kind === 'sticker' ? ' msg-sticker' : ''}" src="${esc(m.src)}" loading="lazy" alt="Imagem recebida de ${esc(shownName)}">`}</div>` : ''}
          ${m.audio ? `<audio class="msg-au" controls preload="metadata" src="${m.src}" title="Ouvir só para você (não vai ao ar)"></audio>` : ''}
        </div>
      </div>
      <div class="wg-acts">
        <button class="btn sm ${on ? 'danger' : 'primary'}" data-act="${on ? 'hide' : 'show'}">${on ? '✕ Tirar do ar' : hasMedia(m) ? (m.kind === 'video' ? '▶ Mostrar vídeo' : m.kind === 'sticker' ? '▶ Mostrar figurinha' : '▶ Mostrar imagem') : m.audio ? '▶ Mostrar e tocar' : '▶ Mostrar no ar'}</button>
        ${on && m.audio ? '<button class="btn sm" data-act="replay" title="Tocar o áudio de novo no programa">↺ Tocar de novo</button>' : ''}
        <span class="grow"></span>
        <button class="btn ghost sm icon" data-act="block" title="${m.source === 'whatsapp' ? 'Bloquear esta conversa no WhatsApp' : 'Bloquear este aparelho (até fechar o estúdio)'}">🚫</button>
        <button class="btn ghost sm icon" data-act="del" title="Apagar mensagem">${icons.trash}</button>
      </div>`;
    el.onclick = async (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'show' || act === 'replay') showMsg(m);
      else if (act === 'hide') hideMsg();
      else if (act === 'del') removeMsg(m);
      else if (act === 'block') {
        const wa = m.source === 'whatsapp';
        if (!(await confirmDialog(wa ? 'Bloquear esta conversa do WhatsApp?\n\nAs mensagens desta conversa somem da lista nesta sessão.' : 'Bloquear este aparelho?\n\nAs mensagens dele somem da lista e as próximas serão ignoradas.', { ok: 'Bloquear', danger: true }))) return;
        blocked.add(m.sender);
        for (const x of list.filter((y) => y.sender === m.sender)) removeMsg(x, false);
        paintList();
        toast(wa ? 'Conversa bloqueada nesta sessão' : 'Aparelho bloqueado', 'ok');
      }
    };
    return el;
  }

  function removeMsg(m, repaint = true) {
    if (airMsg === m.id) hideMsg();
    const i = list.indexOf(m);
    if (i >= 0) list.splice(i, 1);
    if (m.src) URL.revokeObjectURL(m.src);
    if (repaint) {
      for (const el of $$(`.msg-item[data-id="${m.id}"]`)) el.remove();
      if (!list.some(matches)) paintList();
      paintCount();
    }
    emit();
  }

  function refreshItem(id) {
    const m = list.find((x) => x.id === id);
    if (!m) return;
    for (const old of $$(`.msg-item[data-id="${id}"]`)) old.replaceWith(itemEl(m));
  }

  function paintCount() {
    const c = $('#mb-count');
    if (c) c.textContent = list.length ? `(${list.length})` : '';
  }

  function paintList() {
    const box = $('#mb-list');
    if (!box) return;
    const items = list.filter(matches);
    box.replaceChildren(...items.map((m) => itemEl(m)));
    if (!items.length)
      box.innerHTML = `<div class="empty">${list.length ? 'Nenhuma mensagem neste filtro.' : open ? 'Aguardando mensagens… mostre o QR Code no ar ou mande o link.' : 'Abra o recebimento para o público começar a mandar mensagens.'}</div>`;
    paintCount();
  }

  function paintWarn() {
    const w = $('#mb-warn');
    if (w) w.innerHTML = localOnly && (open || airQr) ? '<p class="hint" style="color:#f5b942;margin:8px 0 0">Túnel público desligado: o QR só funciona na mesma rede Wi-Fi. Ligue em Painel → Conexão.</p>' : '';
  }

  function paintHead() {
    const st = $('#mb-status');
    if (!st) return;
    st.classList.toggle('on', open);
    st.innerHTML = `<span class="dot"></span><div class="grow"><b>${open ? 'Recebendo mensagens' : 'Recebimento fechado'}</b><div class="hint">${open ? 'O público já pode mandar pelo QR Code ou pelo link.' : 'Ninguém consegue mandar mensagens agora.'}</div></div>
      <button class="btn sm ${open ? 'danger' : 'primary'}" id="mb-open">${open ? '■ Pausar' : '▶ Abrir'}</button>`;
    $('#mb-open', st).onclick = () => setOpen(!open);
    const q = $('#mb-qr');
    if (q) {
      q.className = `btn sm ${airQr ? 'danger' : 'primary'}`;
      q.textContent = airQr ? '✕ Tirar QR do ar' : '▦ Mostrar QR no ar';
    }
    paintWarn();
    if (!list.length) paintList();
  }

  function render() {
    const p = $('#panel-messages');
    if (!p) return;
    const c = cfg();
    p.innerHTML = `
      <h4>Recebimento</h4>
      <p class="hint" style="margin:0 0 10px">O público escaneia o QR Code e manda um texto curto (até 200 caracteres)${c.audio !== false ? ' ou um áudio de até 30 s' : ''}. As mensagens chegam na lista abaixo e você escolhe o que vai ao ar.</p>
      <div class="msg-status" id="mb-status"></div>
      <div class="field"><label for="mb-title">Chamada (aparece no QR do vídeo e na página)</label><input class="input" id="mb-title" maxlength="80" value="${esc(c.title || '')}" placeholder="Ex.: Mande sua pergunta para o programa"></div>
      <label class="check qm-sw"><span>Aceitar áudio <small class="hint">(até 30 s)</small></span><span class="switch"><input type="checkbox" id="mb-audio" ${c.audio !== false ? 'checked' : ''}><span></span></span></label>
      <label class="check qm-sw"><span>Mostrar no ar automaticamente <small class="hint">(cada mensagem nova, sem moderação)</small></span><span class="switch"><input type="checkbox" id="mb-auto" ${c.auto ? 'checked' : ''}><span></span></span></label>
      <div class="wg-acts" style="margin-top:0"><button class="btn sm primary" id="mb-qr"></button><button class="btn sm ghost" id="mb-link" title="Link e QR Code para mandar no chat">▦ Link</button></div>
      <div id="mb-warn"></div>
      <h4>Aparência no vídeo</h4>
      <div class="row" style="gap:10px">
        <div class="field grow"><label for="mb-pos">Mensagem</label><select class="input" id="mb-pos">${posOpts(c.pos || 'bl')}</select></div>
        <div class="field grow"><label for="mb-qrpos">QR Code</label><select class="input" id="mb-qrpos">${posOpts(c.qrPos || 'br')}</select></div>
      </div>
      <div class="field"><label for="mb-qrsize">Tamanho do QR <b id="mb-qrsize-v">${Number(c.qrSize) || 100}%</b></label><input type="range" id="mb-qrsize" min="55" max="180" step="5" value="${Number(c.qrSize) || 100}"></div>
      <div class="row" style="gap:10px">
        <div class="field grow"><label for="mb-qrx">Ajuste horizontal <b id="mb-qrx-v">${Number(c.qrOffsetX) || 0}%</b></label><input type="range" id="mb-qrx" min="-40" max="40" step="1" value="${Number(c.qrOffsetX) || 0}"></div>
        <div class="field grow"><label for="mb-qry">Ajuste vertical <b id="mb-qry-v">${Number(c.qrOffsetY) || 0}%</b></label><input type="range" id="mb-qry" min="-40" max="40" step="1" value="${Number(c.qrOffsetY) || 0}"></div>
      </div>
      <div class="mb-qr-pgm"><span>Prévia no PGM</span><canvas id="mb-qr-pgm" width="400" height="225"></canvas></div>
      <div class="row" style="gap:10px">
        <div class="field grow"><label for="mb-media-pos">Imagem/vídeo</label><select class="input" id="mb-media-pos">${posOpts(c.mediaPos || 'mr')}</select></div>
        <div class="field grow" style="justify-content:flex-end"><label class="check qm-sw" style="margin:0"><span>Som do vídeo no PGM <small class="hint">(vai para o programa)</small></span><span class="switch"><input type="checkbox" id="mb-media-sound" ${c.mediaSound !== false ? 'checked' : ''}><span></span></span></label></div>
      </div>
      <div class="field"><label>Tempo da mensagem no ar</label><div class="pm-durs" id="mb-durs">${DURS.map(([s, l]) => `<button type="button" class="pm-chip ${(c.dur ?? 12) === s ? 'on' : ''}" data-s="${s}">${l}</button>`).join('')}</div>
        <small class="hint">Imagens usam este tempo. Vídeos saem quando terminam. Áudios ficam no ar enquanto tocam e saem 2 s depois. No vertical, imagens/vídeos aparecem centralizados com fundo desfocado.</small></div>
      <h4>Mensagens <span class="hint" id="mb-count"></span></h4>
      <div class="msg-tools"><div class="seg" id="mb-filter">${FILTERS.map(([v, l]) => `<button data-v="${v}" class="${filter === v ? 'active' : ''}">${l}</button>`).join('')}</div>
        <button class="btn ghost sm" id="mb-clear" title="Apagar todas as mensagens da lista">Limpar</button></div>
      <div id="mb-list"></div>`;
    paintHead();
    paintList();
    markRead();
    const title = $('#mb-title', p);
    let saveT;
    title.oninput = () => {
      cfg().title = title.value.trim() || 'Mande sua mensagem';
      clearTimeout(saveT);
      saveT = setTimeout(saveStudio, 800);
    };
    $('#mb-audio', p).onchange = (e) => {
      cfg().audio = e.target.checked;
      saveStudio();
    };
    $('#mb-auto', p).onchange = (e) => {
      cfg().auto = e.target.checked;
      saveStudio();
      if (e.target.checked) toast('Cada mensagem nova vai direto para o ar (quando não houver outra no ar)');
    };
    $('#mb-qr', p).onclick = () => (airQr ? hideQr() : showQr());
    $('#mb-link', p).onclick = openLink;
    $('#mb-pos', p).onchange = (e) => {
      cfg().pos = e.target.value;
      saveStudio();
      const m = list.find((x) => x.id === airMsg);
      if (m) comp.wg.show('msg', 'msg', comp.wg.items.get('msg')?.get || (() => null), cfg().pos);
    };
    const paintQrPgm = () => {
      const cv = $('#mb-qr-pgm', p);
      if (cv) paintWidgetPreview(cv, comp, 'msgqr', qrPayload(), cfg().qrPos || 'br');
    };
    $('#mb-qrpos', p).onchange = (e) => {
      cfg().qrPos = e.target.value;
      saveStudio();
      if (airQr) comp.wg.show('msgqr', 'msgqr', qrPayload, cfg().qrPos);
      paintQrPgm();
    };
    const qrLayout = () => {
      const c = cfg();
      c.qrSize = +$('#mb-qrsize', p).value || 100;
      c.qrOffsetX = +$('#mb-qrx', p).value || 0;
      c.qrOffsetY = +$('#mb-qry', p).value || 0;
      const sv = $('#mb-qrsize-v', p), xv = $('#mb-qrx-v', p), yv = $('#mb-qry-v', p);
      if (sv) sv.textContent = c.qrSize + '%';
      if (xv) xv.textContent = c.qrOffsetX + '%';
      if (yv) yv.textContent = c.qrOffsetY + '%';
      saveStudio();
      if (airQr) comp.wg.show('msgqr', 'msgqr', qrPayload, c.qrPos || 'br');
      paintQrPgm();
    };
    for (const id of ['mb-qrsize', 'mb-qrx', 'mb-qry']) {
      const el = $('#' + id, p);
      if (el) el.oninput = qrLayout;
    }
    paintQrPgm();
    $('#mb-media-pos', p).onchange = (e) => {
      cfg().mediaPos = e.target.value;
      saveStudio();
      const m = list.find((x) => x.id === airMsg);
      if (m && hasMedia(m)) comp.wg.show('msg', 'msg', comp.wg.items.get('msg')?.get || (() => null), cfg().mediaPos, 'both', 'mc');
    };
    $('#mb-media-sound', p).onchange = (e) => {
      cfg().mediaSound = e.target.checked;
      saveStudio();
    };
    $$('#mb-durs .pm-chip', p).forEach(
      (b) =>
        (b.onclick = () => {
          cfg().dur = +b.dataset.s;
          saveStudio();
          $$('#mb-durs .pm-chip', p).forEach((x) => x.classList.toggle('on', x === b));
        }),
    );
    $$('#mb-filter button', p).forEach(
      (b) =>
        (b.onclick = () => {
          filter = b.dataset.v;
          $$('#mb-filter button', p).forEach((x) => x.classList.toggle('active', x === b));
          paintList();
        }),
    );
    $('#mb-clear', p).onclick = async () => {
      if (!list.length || !(await confirmDialog('Apagar todas as mensagens da lista?', { ok: 'Apagar', danger: true }))) return;
      if (airMsg) hideMsg();
      for (const m of list.splice(0)) if (m.src) URL.revokeObjectURL(m.src);
      paintList();
    };
  }

  // limpa a tela (botão "Limpar" da barra): tira mensagem e QR do ar
  function clearAir() {
    if (airMsg) hideMsg();
    if (airQr) hideQr();
  }

  // Entrada de outra fonte de interatividade (WhatsApp): entra na mesma lista/fila e usa o mesmo overlay.
  // Não passa pelo polling da caixa pública nem dispara áudio.
  function external(raw) {
    const id = String(raw?.id || '').slice(0, 140);
    if (!id) return '';
    if (list.some((x) => x.id === id)) return id;
    const m = {
      id,
      sender: String(raw.chatId || raw.sender || 'whatsapp').slice(0, 100),
      name: safePersonName(raw.name || raw.chatName, 'Contato do WhatsApp').slice(0, 80),
      text: String(raw.text || '').slice(0, 1000),
      dur: Math.max(0, Math.min(600, Number(raw.dur) || 0)),
      at: Number(raw.at) || Date.now(),
      audio: !!raw.audio,
      kind: String(raw.kind || (raw.audio ? 'audio' : 'text')),
      src: String(raw.src || ''),
      mediaMime: String(raw.mediaMime || ''),
      mediaW: Math.max(0, Number(raw.mediaW) || 0),
      mediaH: Math.max(0, Number(raw.mediaH) || 0),
      source: String(raw.source || 'whatsapp'),
      shown: false,
      read: true,
      external: true,
    };
    list.unshift(m);
    while (list.length > MAX_LIST) {
      const i = list.findLastIndex((x) => x.id !== airMsg);
      if (i < 0) break;
      const [gone] = list.splice(i, 1);
      if (gone?.src) URL.revokeObjectURL(gone.src);
    }
    if ($('#mb-list')) {
      paintList();
      paintCount();
    }
    emit();
    return id;
  }

  // Itens/cartões compartilhados com a aba WhatsApp. A mesma instância mantém os controles
  // (No ar, Tirar do ar, repetir áudio, bloquear e apagar) idênticos aos da aba Mensagens.
  function items({ source } = {}) {
    return source ? list.filter((m) => m.source === source) : list.slice();
  }

  function makeItem(m) {
    return itemEl(m);
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function showExternal(id) {
    const m = list.find((x) => x.id === id);
    if (m) showMsg(m);
  }

  function toggleExternal(id) {
    const m = list.find((x) => x.id === id);
    if (!m) return false;
    if (airMsg === id) hideMsg();
    else showMsg(m);
    return true;
  }

  // Remove da fila/lista todas as entradas de uma fonte externa (ex.: limpar recebidas do WhatsApp).
  function clearSource(source) {
    let n = 0;
    for (const m of [...list]) {
      if (m.source !== source) continue;
      if (airMsg === m.id) hideMsg();
      const i = list.indexOf(m);
      if (i >= 0) list.splice(i, 1);
      if (m.src) URL.revokeObjectURL(m.src);
      n++;
    }
    if (n) {
      paintList();
      paintCount();
      emit();
    }
    return n;
  }

  return { render, clearAir, markRead, external, showExternal, toggleExternal, showExternalQr, hideQr, clearSource, items, makeItem, subscribe, qrLayout, setQrLayout, get unread() { return unread; }, get airId() { return airMsg; } };
}

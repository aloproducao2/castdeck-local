// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Cenas de produção no estilo OBS Studio / vMix.
//
// Recursos:
//   - Sincronizadas com o PGM/PVW da mesa de corte (PRÉVIA verde, CORTE/Espaço, AUTO/T, T-bar).
//   - Cenas aninhadas: uma cena pode ser adicionada dentro de outra (com detecção de ciclo).
//   - Fontes duplicadas: a mesma fonte (ou cena) pode aparecer mais de uma vez com posição/tamanho próprios.
//   - Redimensionamento direto na tela: arraste o corpo p/ mover e os cantos p/ redimensionar no monitor.
import { PRESETS, MAX_SLOTS, placeCopy } from './layout-editor.js';
import { PreviewView } from './compositor.js';
import { esc } from '../ui.js';

const genId = () => 'sc-' + Math.random().toString(36).slice(2, 10);
const genUid = () => 'u-' + Math.random().toString(36).slice(2, 9);
const t = (s) => window.CDi18n?.t(s) ?? s;
const clamp01 = (v, a, b) => Math.min(b, Math.max(a, v));
const KIND = { camera: 'Câmera', screen: 'Tela', media: 'Mídia', browser: 'Navegador', ndi: 'NDI', ingest: 'Rede', guest: 'Convidado', image: 'Imagem', audio: 'Áudio', music: 'Música', scene: 'Cena' };
const kindLabel = (k) => KIND[k] || 'Fonte';

const ICO_EYE_ON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const ICO_EYE_OFF = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.4 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.9 10.9 0 0 1 12 4c6.4 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
const ICO_LAYOUT = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="11" y1="10" x2="11" y2="21"/></svg>';
const ICO_EDIT = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICO_DUP = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICO_DUP_SM = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICO_DEL = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
const ICO_REM_SM = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const ICO_BG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';

export function createProductionScenes({ S, comp, $, toast, modal, promptDialog, confirmDialog, saveStudio, setStage, setLayout, setSolo, toggleBanner, setTakeNull, renderTiles, renderStagebar, renderLayouts, syncTally, getSwitcher, openAddSourcePanel, getBackgroundOptions, uploadSceneBg, onChange, onSelectChange }) {
  const list = () => (S.brand.scenes ||= []);
  let renderTimer = 0;
  let applying = false; // evita que syncActive() sobrescreva a cena durante troca/edição
  let selectedSlot = { sceneId: null, idx: -1 }; // instância selecionada p/ redimensionamento direto na tela
  const thumbViews = new Map(); // sceneId -> { canvas, view, sig } miniaturas ao vivo do dock OBS

  const layoutLabel = (id) => {
    const L = { solo: 'Solo', grid: 'Grade', leader: 'Destaque', sidebar: 'Lateral', pip: 'PiP', split: 'Lado a lado', four: '4 colunas' };
    return L[id] || 'Livre';
  };

  function isSceneRef(item) {
    return !!(item && (item.kind === 'scene' || item.sceneId || String(item.id || '').startsWith('scene:')));
  }

  function refSceneId(item) {
    if (!item) return null;
    if (item.sceneId) return item.sceneId;
    const id = String(item.id || '');
    return id.startsWith('scene:') ? id.slice(6) : null;
  }

  function findById(id) {
    return id ? list().find((x) => x.id === id) || null : null;
  }

  function ensureUids(scene) {
    if (!scene || !Array.isArray(scene.stage)) return;
    const seen = new Set();
    for (const item of scene.stage) {
      if (!item) continue;
      if (!item.uid || seen.has(item.uid)) item.uid = genUid();
      seen.add(item.uid);
    }
  }

  // Impede ciclos diretos ou indiretos (ex.: Cena A dentro de Cena B dentro de Cena A).
  function wouldCycle(candidateSceneId, hostSceneId, visited = new Set()) {
    if (!candidateSceneId || !hostSceneId) return false;
    if (candidateSceneId === hostSceneId) return true;
    if (visited.has(candidateSceneId)) return false;
    visited.add(candidateSceneId);
    const sc = findById(candidateSceneId);
    if (!sc) return false;
    for (const item of (sc.stage || [])) {
      const childId = refSceneId(item);
      if (childId && wouldCycle(childId, hostSceneId, visited)) return true;
    }
    return false;
  }

  function defaultSlots(n) {
    if (n <= 0) return [];
    if (n <= 2) return PRESETS[0].slots.slice(0, Math.max(1, n)).map((s) => ({ ...s }));
    const out = [{ x: 0.03, y: 0.10, w: 0.455, h: 0.60 }, { x: 0.515, y: 0.10, w: 0.455, h: 0.60 }];
    const rest = n - 2;
    for (let i = 0; i < rest; i++) {
      const w = Math.max(0.08, (0.94 - (rest - 1) * 0.02) / rest);
      out.push({ x: 0.03 + i * (w + 0.02), y: 0.74, w, h: 0.22 });
    }
    return out;
  }

  function newFreeSlot(existingCount) {
    const step = (existingCount % 5) * 0.04;
    return {
      x: clamp01(0.22 + step, 0.02, 0.55),
      y: clamp01(0.20 + step, 0.02, 0.50),
      w: 0.42,
      h: 0.42,
    };
  }

  function ensureFreeSlots(scene) {
    if (!scene || scene.layout !== 'free') return;
    ensureUids(scene);
    const n = (scene.stage || []).length;
    if (!Array.isArray(scene.slots)) scene.slots = [];
    if (scene.slots.length < n) {
      const fallbacks = defaultSlots(n);
      while (scene.slots.length < n) {
        const i = scene.slots.length;
        scene.slots.push(i < fallbacks.length ? fallbacks[i] : newFreeSlot(i));
      }
    } else if (scene.slots.length > n) {
      scene.slots.length = n;
    }
  }

  function capture(name) {
    const custom = (S.brand.customLayouts || []).find((x) => x.id === S.layout);
    const free = S.layout === 'free' || !!custom;
    const stage = (S.stage || []).map((id) => {
      const s = S.sources.get(id);
      return { uid: genUid(), id, label: s?.label || '', kind: s?.kind || '' };
    });
    return {
      id: genId(),
      name,
      layout: free ? 'free' : S.layout,
      slots: free ? (custom ? custom.slots.slice(0, stage.length).map((s) => ({ x: s.x, y: s.y, w: s.w, h: s.h })) : defaultSlots(stage.length)) : [],
      stage,
      solo: S.solo || null,
      banner: S.activeBanner || null,
    };
  }

  // Resolve instâncias (incluindo fontes duplicadas e cenas aninhadas).
  // `stageIds` fica deduplicado com fontes reais para manter áudio/palco seguros.
  function resolveIdsWithSlots(scene, visited = new Set()) {
    ensureUids(scene);
    const ids = [];
    const keys = [];
    const slots = [];
    const stageSet = new Set();
    const stage = scene?.stage || [];
    const free = scene?.layout === 'free';
    const rawSlots = free ? (scene.slots || defaultSlots(stage.length)) : [];
    const hostId = scene?.id;
    const nextVisited = new Set(visited);
    if (hostId) nextVisited.add(hostId);

    for (let i = 0; i < stage.length; i++) {
      const item = stage[i];
      if (!item || item.hidden) continue; // olho desligado: continua na lista da cena, mas não desenha
      if (isSceneRef(item)) {
        const targetId = refSceneId(item);
        if (!targetId || nextVisited.has(targetId) || !findById(targetId)) continue;
        const synthId = `scene:${targetId}`;
        ids.push(synthId);
        keys.push(item.uid || `${synthId}#${i}`);
        if (free) {
          const sl = rawSlots[i] || newFreeSlot(slots.length);
          slots.push({ x: +sl.x || 0, y: +sl.y || 0, w: +sl.w || 1, h: +sl.h || 1 });
        }
        continue;
      }
      let matched = null;
      if (S.sources.has(item.id)) matched = item.id;
      else {
        for (const s of S.sources.values()) {
          if (s.label && s.label === item.label && s.kind === item.kind) { matched = s.id; break; }
        }
      }
      if (matched) {
        ids.push(matched);
        keys.push(item.uid || `${matched}#${i}`);
        stageSet.add(matched);
        if (free) {
          const sl = rawSlots[i] || newFreeSlot(slots.length);
          slots.push({ x: +sl.x || 0, y: +sl.y || 0, w: +sl.w || 1, h: +sl.h || 1 });
        }
      }
    }
    return { ids, keys, slots, stageIds: [...stageSet] };
  }

  function resolveIds(scene) {
    return resolveIdsWithSlots(scene).stageIds;
  }

  function itemLabel(item) {
    if (!item) return '';
    if (isSceneRef(item)) {
      const sc = findById(refSceneId(item));
      return sc?.name || item.label || t('Cena removida');
    }
    return S.sources.get(item.id)?.label || item.label || item.id;
  }

  function sceneSoloId(scene, stageIds) {
    if (!scene?.solo || scene.layout === 'free') return null;
    const item = (scene.stage || []).find((x) => x.id === scene.solo);
    if (S.sources.has(scene.solo) && stageIds.includes(scene.solo)) return scene.solo;
    if (item && !isSceneRef(item)) {
      const match = [...S.sources.values()].find((s) => stageIds.includes(s.id) && s.label === item.label && s.kind === item.kind);
      return match?.id || null;
    }
    return null;
  }

  function scenePayload(scene) {
    if (!scene) return null;
    const { ids, keys, slots, stageIds } = resolveIdsWithSlots(scene);
    const hasNested = ids.some((id) => String(id).startsWith('scene:'));
    const hasDup = new Set(ids).size !== ids.length;
    const free = scene.layout === 'free' || hasNested || hasDup;
    const effSlots = free ? (slots.length === ids.length ? slots : defaultSlots(ids.length)) : [];
    return {
      id: scene.id,
      name: scene.name,
      stage: stageIds,
      layout: free ? 'free' : (scene.layout || 'grid'),
      solo: free ? null : sceneSoloId(scene, stageIds),
      freeScene: free,
      sceneSlots: effSlots,
      sceneIds: free ? ids : [],
      sceneKeys: free ? keys : [],
      sceneBg: scene.bg && scene.bg.type ? { ...scene.bg } : null,
    };
  }

  function nameOf(id) {
    return findById(id)?.name || '—';
  }

  function selectedScene() {
    const arr = list();
    return arr.find((x) => x.id === S.previewSceneId) || arr.find((x) => x.id === S.programSceneId) || arr[0] || null;
  }

  function setSelectedSlot(sceneId, idx) {
    selectedSlot = { sceneId: sceneId || null, idx: Number.isInteger(idx) ? idx : -1 };
    onSelectChange?.(selectedSlot);
    scheduleRender();
  }

  function getSelectedSlot() {
    return { ...selectedSlot };
  }

  function getEditableScene(target = 'pvw') {
    if (target === 'pvw') {
      if (!S.switcher || S.pvwMode !== 'scene') return null;
      return findById(S.previewSceneId) || selectedScene();
    }
    if (S.take !== null || S.solo) return null;
    return findById(S.programSceneId);
  }

  // Converte um layout automático para 'free' usando exatamente os retângulos atuais do compositor (sem salto).
  function snapshotSlotsFromView(scene, view) {
    ensureUids(scene);
    const stage = scene.stage || [];
    const n = stage.length;
    const fallback = defaultSlots(n);
    const W = view?.W || 1280;
    const H = view?.H || 720;
    const out = [];
    for (let i = 0; i < n; i++) {
      const item = stage[i];
      const key = item.uid;
      const a = view?.anim?.get(key) || view?.anim?.get(item.id);
      if (a && a.w > 4 && a.h > 4) {
        out.push({
          x: clamp01(a.x / W, 0, 0.96),
          y: clamp01(a.y / H, 0, 0.96),
          w: clamp01(a.w / W, 0.04, 1),
          h: clamp01(a.h / H, 0.04, 1),
        });
      } else {
        out.push({ ...fallback[i] });
      }
    }
    return out;
  }

  function ensureFreeForDirectEdit(scene, view) {
    if (!scene) return [];
    ensureUids(scene);
    if (scene.layout !== 'free' || !Array.isArray(scene.slots) || scene.slots.length !== (scene.stage || []).length) {
      scene.slots = snapshotSlotsFromView(scene, view);
      scene.layout = 'free';
    }
    return scene.slots;
  }

  // Atualiza um slot em tempo real durante o arrasto/redimensionamento direto na tela.
  function updateSlotLive(scene, idx, slot, { commit = false } = {}) {
    if (!scene || !scene.stage?.[idx]) return;
    ensureFreeSlots(scene);
    const s = {
      x: clamp01(+slot.x || 0, 0, 0.96),
      y: clamp01(+slot.y || 0, 0, 0.96),
      w: clamp01(+slot.w || 0.2, 0.04, 1),
      h: clamp01(+slot.h || 0.2, 0.04, 1),
    };
    s.w = clamp01(s.w, 0.04, 1 - s.x);
    s.h = clamp01(s.h, 0.04, 1 - s.y);
    scene.slots[idx] = s;
    const payload = scenePayload(scene);
    if (scene.id === S.programSceneId && S.take === null) {
      comp.setSceneFree(payload.sceneSlots, payload.sceneIds, { kind: 'cut', ms: 0, keys: payload.sceneKeys });
    }
    if (scene.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      getSwitcher?.()?.refreshScenePreview?.(payload);
    }
    const tv = thumbViews.get(scene.id);
    if (tv) {
      tv.sig = '';
      tv.view.set({ take: null, stage: payload.stage, layout: payload.layout, solo: payload.solo, freeScene: payload.freeScene, sceneSlots: payload.sceneSlots, sceneIds: payload.sceneIds, sceneKeys: payload.sceneKeys });
    }
    if (commit) {
      saveStudio();
      render();
      onChange?.();
    }
  }

  function syncBanner(scene) {
    const want = scene?.banner || null;
    if ((S.activeBanner || null) === want) return;
    if (S.activeBanner) toggleBanner(S.activeBanner);
    if (want && (S.banners || []).some((b) => b.id === want)) toggleBanner(want);
  }

  function applyScene(scene, { preview = false, cut = false, kind, ms = 500, keepTake = false, animate = false } = {}) {
    if (!scene) return;
    if (preview) {
      S.previewSceneId = scene.id;
      const sw = getSwitcher?.();
      if (S.switcher && sw?.setPreviewScene) sw.setPreviewScene(scenePayload(scene));
      if (selectedSlot.sceneId !== scene.id) selectedSlot = { sceneId: scene.id, idx: -1 };
      onSelectChange?.(selectedSlot);
      render();
      onChange?.();
      return;
    }
    const transKind = kind || (cut ? 'cut' : 'mix');
    const transMs = transKind === 'cut' ? 0 : (transKind === 'manual' ? 0 : (ms ?? S.transMs ?? 500));
    const payload = scenePayload(scene);
    applying = true;
    try {
      if (!keepTake) setTakeNull?.();
      S.programSceneId = scene.id;
      S.brand.activeSceneId = scene.id;
      comp.sceneBg = payload.sceneBg ? { ...payload.sceneBg } : null;
      if (payload.freeScene) {
        if (scene.layout === 'free') ensureFreeSlots(scene);
        const slots = payload.sceneSlots.length ? payload.sceneSlots : defaultSlots(payload.sceneIds.length);
        comp.setSceneFree(slots, payload.sceneIds, { kind: S.ftb ? 'cut' : transKind, ms: S.ftb ? 0 : transMs, keys: payload.sceneKeys, animate: animate && !S.ftb });
        setStage(payload.stage);
        if (S.solo) setSolo(null);
      } else {
        comp.clearScene();
        comp.sceneBg = payload.sceneBg ? { ...payload.sceneBg } : null;
        if (!S.ftb && !animate) comp.transition(transKind, transMs);
        setLayout(scene.layout);
        setStage(payload.stage);
        setSolo(payload.solo);
      }
      syncBanner(scene);
    } finally {
      applying = false;
    }
    syncTally?.();
    saveStudio();
    render();
    onChange?.();
  }

  function takePreviewScene(kind = 'cut', ms = 0, { prevTake = null } = {}) {
    const pvwScene = findById(S.previewSceneId) || selectedScene();
    if (!pvwScene) return false;
    const prevSceneId = S.programSceneId;
    applyScene(pvwScene, { kind, ms, keepTake: true });
    if (prevTake === null && prevSceneId && prevSceneId !== pvwScene.id) {
      S.previewSceneId = prevSceneId;
    }
    selectedSlot = { sceneId: S.previewSceneId, idx: -1 };
    onSelectChange?.(selectedSlot);
    render();
    return { prevSceneId, nextSceneId: pvwScene.id };
  }

  function revertScene(snap) {
    if (!snap) return;
    const prevSc = findById(snap.programSceneId);
    if (prevSc) applyScene(prevSc, { kind: 'cut', ms: 0, keepTake: true });
    if (snap.previewSceneId) S.previewSceneId = snap.previewSceneId;
    render();
  }

  function cutScene(scene) {
    if (!scene) return;
    const sw = getSwitcher?.();
    if (S.switcher && sw?.take) {
      S.previewSceneId = scene.id;
      sw.setPreviewScene(scenePayload(scene));
      sw.take('cut');
      render();
      return;
    }
    const prev = S.programSceneId;
    applyScene(scene, { cut: true });
    if (prev && prev !== scene.id) S.previewSceneId = prev;
    render();
  }

  function autoScene(scene) {
    if (!scene) return;
    const sw = getSwitcher?.();
    if (S.switcher && sw?.take) {
      S.previewSceneId = scene.id;
      sw.setPreviewScene(scenePayload(scene));
      sw.take('mix');
      render();
      return;
    }
    const prev = S.programSceneId;
    applyScene(scene, { cut: false, ms: S.transMs || 500 });
    if (prev && prev !== scene.id) S.previewSceneId = prev;
    render();
  }

  function cut(i) { cutScene(list()[i]); }
  function preview(i) { const sc = list()[i]; if (sc) applyScene(sc, { preview: true }); }

  function afterSceneEdit(scene, { animate = false } = {}) {
    saveStudio();
    if (scene.id === S.programSceneId && S.take === null) {
      applyScene(scene, { cut: !animate, ms: 0, keepTake: true, animate });
    }
    // Se esta cena está aninhada dentro da cena no ar ou na prévia, atualiza também
    const sw = getSwitcher?.();
    if (scene.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      sw?.refreshScenePreview?.(scenePayload(scene));
    } else if (S.switcher && S.pvwMode === 'scene') {
      const pvwSc = findById(S.previewSceneId);
      if (pvwSc) sw?.refreshScenePreview?.(scenePayload(pvwSc));
    }
    // Atualiza também a miniatura ao vivo desta cena no dock OBS
    const tv = thumbViews.get(scene.id);
    if (tv) tv.sig = '';
    render();
    onChange?.();
  }

  function setSceneBg(scene, bg) {
    if (!scene) return;
    scene.bg = bg && bg.type ? { type: bg.type, value: bg.value || '' } : null;
    afterSceneEdit(scene, { animate: true });
  }

  function openSceneBgPicker(scene) {
    if (!scene) return;
    const opts = typeof getBackgroundOptions === 'function' ? getBackgroundOptions() : [];
    const cur = scene.bg || null;
    const isSame = (o) => cur && cur.type === o.type && String(cur.value || '') === String(o.value || '');
    const SOLID_COLORS = ['#0b0d13', '#111827', '#0f172a', '#1e1b4b', '#064e3b', '#7f1d1d', '#1c1917'];
    const imgCards = opts.map((o, i) => `
      <button type="button" class="sbg-card ${isSame(o) ? 'active' : ''}" data-sbg-idx="${i}" title="${esc(o.label || 'Fundo')}">
        <span class="sbg-thumb" style="${o.type === 'image' ? `background-image:url('${esc(o.value)}')` : o.type === 'color' ? `background:${esc(o.value)}` : 'background:linear-gradient(135deg,#7c5cff,#0b0b12)'}"></span>
        <span class="sbg-lbl">${esc(o.label || (o.custom ? 'Enviada' : 'Modelo'))}</span>
      </button>`).join('');
    const colorDots = SOLID_COLORS.map((c) => `
      <button type="button" class="sbg-dot ${cur?.type === 'color' && cur.value === c ? 'active' : ''}" data-sbg-color="${c}" style="background:${c}" title="${c}" aria-label="${c}"></button>`).join('');
    modal(`<div class="sbg-modal">
      <h3>${t('Fundo da cena')} — ${esc(scene.name)}</h3>
      <p class="sub">${t('Escolha uma imagem já cadastrada, envie uma nova ou use o fundo padrão do estúdio.')}</p>
      <div class="sbg-top-acts">
        <button type="button" class="btn sm ${!cur ? 'primary' : ''}" data-sbg-default>${t('Padrão do estúdio')}</button>
        <button type="button" class="btn sm primary" id="sbg-upload">＋ ${t('Enviar imagem')}</button>
        <input type="file" id="sbg-file" accept="image/*" hidden>
      </div>
      ${opts.length ? `<div class="sbg-grid">${imgCards}</div>` : `<div class="osc-empty">${t('Nenhuma imagem cadastrada ainda.')}</div>`}
      <div class="sbg-colors">
        <span class="hint">${t('Cor sólida')}:</span>
        ${colorDots}
        <input type="color" id="sbg-custom-color" value="${cur?.type === 'color' ? esc(cur.value) : '#0b0d13'}" title="${t('Cor personalizada')}" aria-label="${t('Cor personalizada')}">
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>${t('Fechar')}</button>
      </div>
    </div>`, {
      onMount(m, close) {
        m.querySelector('[data-sbg-default]').onclick = () => {
          setSceneBg(scene, null);
          toast(`${t('Fundo da cena')} "${scene.name}": ${t('padrão do estúdio')}`, 'ok');
          close();
        };
        m.querySelectorAll('[data-sbg-idx]').forEach((b) => {
          b.onclick = () => {
            const o = opts[+b.dataset.sbgIdx];
            if (!o) return;
            setSceneBg(scene, { type: o.type, value: o.value });
            toast(`${t('Fundo aplicado à cena')} "${scene.name}"`, 'ok');
            close();
          };
        });
        m.querySelectorAll('[data-sbg-color]').forEach((b) => {
          b.onclick = () => {
            setSceneBg(scene, { type: 'color', value: b.dataset.sbgColor });
            toast(`${t('Cor de fundo aplicada à cena')} "${scene.name}"`, 'ok');
            close();
          };
        });
        m.querySelector('#sbg-custom-color').onchange = (e) => {
          setSceneBg(scene, { type: 'color', value: e.target.value });
        };
        const fileInp = m.querySelector('#sbg-file');
        m.querySelector('#sbg-upload').onclick = () => fileInp.click();
        fileInp.onchange = async () => {
          const file = fileInp.files?.[0];
          if (!file) return;
          if (!uploadSceneBg) return toast(t('Envio de imagem indisponível.'), 'err');
          const bgObj = await uploadSceneBg(file);
          if (bgObj?.value) {
            setSceneBg(scene, bgObj);
            toast(`${t('Imagem enviada e aplicada à cena')} "${scene.name}"`, 'ok');
            close();
          }
        };
      },
    });
  }

  async function saveNew() {
    const name = await promptDialog(t('Nome da cena'), t('Cena') + ' ' + (list().length + 1), { ok: t('Salvar'), maxLength: 28 });
    if (name == null) return;
    const sc = capture(name.trim() || t('Cena'));
    list().push(sc);
    S.previewSceneId = sc.id;
    const sw = getSwitcher?.();
    if (S.switcher && sw?.setPreviewScene) sw.setPreviewScene(scenePayload(sc));
    saveStudio();
    render();
    onChange?.();
    toast(`${t('Cena salva')}: ${sc.name}`, 'ok');
  }

  async function rename(sc) {
    const name = await promptDialog(t('Nome da cena'), sc.name, { ok: t('Salvar'), maxLength: 28 });
    if (name == null) return;
    sc.name = name.trim() || sc.name;
    saveStudio();
    getSwitcher?.()?.refresh?.();
    render();
    onChange?.();
  }

  function duplicate(sc) {
    ensureUids(sc);
    const copy = {
      ...sc,
      id: genId(),
      name: `${sc.name} (cópia)`,
      stage: (sc.stage || []).map((x) => ({ ...x, uid: genUid() })),
      slots: (sc.slots || []).map((s) => ({ ...s })),
    };
    list().splice(list().indexOf(sc) + 1, 0, copy);
    S.previewSceneId = copy.id;
    const sw = getSwitcher?.();
    if (S.switcher && sw?.setPreviewScene) sw.setPreviewScene(scenePayload(copy));
    saveStudio();
    render();
    onChange?.();
    toast(`${t('Cena duplicada')}: ${copy.name}`, 'ok');
  }

  async function remove(sc) {
    const arr = list();
    if (sc.isStage) {
      toast(t('A cena "Palco" é fixa (sincronizada com o modo Estúdio) e não pode ser apagada.'), 'warn');
      return;
    }
    if (!(await confirmDialog(`${t('Apagar a cena')} "${sc.name}"?`, { ok: t('Apagar'), danger: true }))) return;
    arr.splice(arr.indexOf(sc), 1);
    if (!arr.length) arr.push(capture(t('Programa')));
    // Remove referências aninhadas para a cena apagada.
    for (const other of arr) {
      if (!Array.isArray(other.stage)) continue;
      for (let i = other.stage.length - 1; i >= 0; i--) {
        if (refSceneId(other.stage[i]) === sc.id) {
          other.stage.splice(i, 1);
          if (other.layout === 'free' && Array.isArray(other.slots) && i < other.slots.length) other.slots.splice(i, 1);
        }
      }
    }
    if (S.brand.activeSceneId === sc.id) S.brand.activeSceneId = arr[0].id;
    if (S.programSceneId === sc.id) applyScene(arr[0], { cut: true, ms: 0 });
    if (S.previewSceneId === sc.id) {
      S.previewSceneId = arr[0].id;
      const sw = getSwitcher?.();
      if (S.switcher && sw?.refreshScenePreview) sw.refreshScenePreview(scenePayload(arr[0]));
    }
    saveStudio();
    getSwitcher?.()?.refresh?.();
    render();
    onChange?.();
  }

  // Duplo clique numa fonte na tela (PRÉVIA ou PROGRAMA) alterna tela cheia (100% da cena), igual ao Palco.
  // Salva slot + camada anteriores para restaurar exatamente onde estava no próximo duplo clique.
  function toggleFullscreenItem(scene, idx, view) {
    if (!scene || idx < 0 || !scene.stage?.[idx]) return false;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, view || currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const item = scene.stage[idx];
    const slot = scene.slots[idx];
    const isFull = slot && slot.x <= 0.005 && slot.y <= 0.005 && slot.w >= 0.99 && slot.h >= 0.99;

    if (isFull && item._fullPrev?.slot) {
      const prev = item._fullPrev;
      delete item._fullPrev;
      scene.slots[idx] = { x: prev.slot.x, y: prev.slot.y, w: prev.slot.w, h: prev.slot.h };
      const targetIdx = clamp01(prev.idx, 0, scene.stage.length - 1);
      if (targetIdx !== idx) {
        const [movedItem] = scene.stage.splice(idx, 1);
        const [movedSlot] = scene.slots.splice(idx, 1);
        scene.stage.splice(targetIdx, 0, movedItem);
        scene.slots.splice(targetIdx, 0, movedSlot);
        selectedSlot = { sceneId: scene.id, idx: targetIdx };
      } else {
        selectedSlot = { sceneId: scene.id, idx };
      }
      onSelectChange?.(selectedSlot);
      afterSceneEdit(scene, { animate: true });
      toast(`${itemLabel(item)} voltou ao tamanho anterior`, 'ok');
      return false;
    }

    // Entra em tela cheia: salva slot/índice anterior e eleva ao topo da pilha.
    item._fullPrev = { slot: { ...slot }, idx };
    scene.slots[idx] = { x: 0, y: 0, w: 1, h: 1 };
    const topIdx = scene.stage.length - 1;
    if (idx !== topIdx) {
      const [movedItem] = scene.stage.splice(idx, 1);
      const [movedSlot] = scene.slots.splice(idx, 1);
      scene.stage.push(movedItem);
      scene.slots.push(movedSlot);
      selectedSlot = { sceneId: scene.id, idx: topIdx };
    } else {
      selectedSlot = { sceneId: scene.id, idx };
    }
    onSelectChange?.(selectedSlot);
    afterSceneEdit(scene, { animate: true });
    toast(`${itemLabel(item)} em tela cheia (duplo clique para voltar)`, 'ok');
    return true;
  }

  // Construtor completo de layout/composição da cena — espelha todos os recursos do layout-editor.js
  // (modelos, ajuste fino X/Y/L/A, ímã 1%, igualar tamanho, 16:9, centralizar, distribuir, empilhar,
  // duplicar, remover, desfazer Ctrl+Z, ordem das camadas e atalhos de teclado).
  async function editComposition(sc) {
    if (!sc) return;
    ensureUids(sc);
    const stageCopy = (sc.stage || []).map((x) => ({ ...x }));
    const hasValidSlots = sc.layout === 'free' && Array.isArray(sc.slots) && sc.slots.length === stageCopy.length;
    const baseSlots = hasValidSlots ? sc.slots : defaultSlots(stageCopy.length);
    const state = {
      slots: baseSlots.map((s) => ({ x: +s.x || 0, y: +s.y || 0, w: +s.w || 1, h: +s.h || 1 })),
      stage: stageCopy,
      sel: stageCopy.length ? 0 : -1,
      snap: true,
    };
    const res = await modal(editorHtml(sc, state), { onMount: (m, close) => bindEditor(m, close, sc, state) });
    if (res === 'save') {
      sc.layout = 'free';
      sc.slots = state.slots;
      sc.stage = state.stage;
      afterSceneEdit(sc);
      toast(`${t('Composição de')} "${sc.name}" ${t('salva')}`, 'ok');
    }
  }

  function editorHtml(sc, state) {
    const MIN = 0.04;
    return `
      <div class="se se-full">
        <h3>${t('Construtor de layout')} — ${esc(sc.name)}</h3>
        <p class="sub">${t('Arraste as fontes, puxe o canto para redimensionar ou use as ferramentas abaixo. O maior número fica por cima.')}</p>
        <div class="le-tools" role="toolbar" aria-label="${t('Ferramentas do layout')}">
          <div class="le-grp">
            <button type="button" class="btn sm" id="se-add" title="${t('Adicionar fonte ou cena à composição')}">＋ ${t('Fonte')}</button>
            <button type="button" class="btn sm primary" id="se-dup" title="${t('Duplicar a fonte selecionada (Ctrl+D)')}">⧉ ${t('Duplicar')}</button>
            <button type="button" class="btn sm danger" id="se-rem" title="${t('Remover a fonte selecionada (Delete)')}">${t('Remover')}</button>
          </div>
          <div class="le-grp">
            <button type="button" class="btn sm" id="se-same" title="${t('Deixa todos os espaços do mesmo tamanho do selecionado')}">⇔ ${t('Igualar')}</button>
            <button type="button" class="btn sm" id="se-169" title="${t('Ajusta para proporção 16:9 (sem bordas pretas)')}">16:9</button>
            <button type="button" class="btn sm" id="se-full" title="${t('Colocar selecionado em tela cheia (100%)')}">⛶ ${t('Cheia')}</button>
            <button type="button" class="btn sm icon" id="se-ch" title="${t('Centralizar na horizontal')}">⇹</button>
            <button type="button" class="btn sm icon" id="se-cv" title="${t('Centralizar na vertical')}">⇳</button>
            <button type="button" class="btn sm" id="se-dh" title="${t('Distribuir todos lado a lado com espaçamento igual')}">⫴ ${t('Distribuir')}</button>
            <button type="button" class="btn sm" id="se-dv" title="${t('Empilhar todos com espaçamento igual')}">☰ ${t('Empilhar')}</button>
          </div>
          <div class="le-grp">
            <button type="button" class="btn sm icon" id="se-down" title="${t('Enviar para trás (por baixo)')}">◀</button>
            <button type="button" class="btn sm icon" id="se-up" title="${t('Trazer para frente (por cima)')}">▶</button>
            <button type="button" class="btn sm icon" id="se-undo" title="${t('Desfazer (Ctrl+Z)')}">↶</button>
          </div>
        </div>
        <div class="le-canvas" id="se-canvas" tabindex="0" aria-label="${t('Área da cena: setas movem, Alt+setas redimensionam, Shift = passo maior')}"></div>
        <div class="le-fine" id="se-fine">
          <strong class="le-fine-ttl" id="se-fine-ttl">—</strong>
          <label><span>X</span><input type="number" class="input" id="se-x" step="0.5" min="0" max="100"></label>
          <label><span>Y</span><input type="number" class="input" id="se-y" step="0.5" min="0" max="100"></label>
          <label><span>${t('Largura')}</span><input type="number" class="input" id="se-w" step="0.5" min="${MIN * 100}" max="100"></label>
          <label><span>${t('Altura')}</span><input type="number" class="input" id="se-h" step="0.5" min="${MIN * 100}" max="100"></label>
          <span class="hint le-unit">% ${t('da tela')}</span>
          <label class="check le-snap"><input type="checkbox" id="se-snap" checked> ${t('Ímã 1%')}</label>
        </div>
        <p class="hint le-keys">${t('Setas movem · Alt+setas redimensionam · Shift = passo de 5% · Ctrl+D duplica · Ctrl+Z desfaz · Delete remove · Alt ao arrastar = sem ímã')}</p>
        <div class="le-presets"><span class="hint">${t('Modelos')}:</span>
          ${PRESETS.map((p, i) => `<button type="button" class="btn sm ghost" data-preset="${i}">${esc(p.name)}</button>`).join('')}
        </div>
        <div class="modal-actions">
          <button type="button" class="btn" data-close>${t('Cancelar')}</button>
          <button type="button" class="btn primary" id="se-save">${t('Salvar composição')}</button>
        </div>
      </div>`;
  }

  function bindEditor(m, close, sc, state) {
    const MIN = 0.04;
    const GAP = 0.02;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const pct = (v) => r3(v * 100);
    const dims = (s) => `${Math.round(s.w * 1000) / 10}×${Math.round(s.h * 1000) / 10}%`;
    const fit = (s) => {
      s.w = r3(clamp01(s.w, MIN, 1));
      s.h = r3(clamp01(s.h, MIN, 1));
      s.x = r3(clamp01(s.x, 0, 1 - s.w));
      s.y = r3(clamp01(s.y, 0, 1 - s.h));
      return s;
    };
    const cv = m.querySelector('#se-canvas');
    const q = (s) => m.querySelector(s);
    const hist = [];
    const cur = () => (state.sel >= 0 ? state.slots[state.sel] : null);
    const curItem = () => (state.sel >= 0 ? state.stage[state.sel] : null);
    const push = () => {
      hist.push(JSON.stringify({ slots: state.slots, stage: state.stage, sel: state.sel }));
      if (hist.length > 60) hist.shift();
    };
    const styleOf = (s, i) => `left:${s.x * 100}%;top:${s.y * 100}%;width:${s.w * 100}%;height:${s.h * 100}%;z-index:${i + 1}`;
    const syncFine = () => {
      const s = cur();
      const it = curItem();
      const has = !!s && !!it;
      q('#se-fine-ttl').textContent = has ? `#${state.sel + 1} · ${itemLabel(it)}` : '—';
      for (const k of ['x', 'y', 'w', 'h']) {
        const inp = q('#se-' + k);
        inp.disabled = !has;
        if (has && document.activeElement !== inp) inp.value = pct(s[k]);
        else if (!has) inp.value = '';
      }
      q('#se-down').disabled = !has || state.sel === 0;
      q('#se-up').disabled = !has || state.sel >= state.slots.length - 1;
      q('#se-dup').disabled = !has || state.slots.length >= MAX_SLOTS;
      q('#se-rem').disabled = !has;
      q('#se-same').disabled = !has;
      q('#se-169').disabled = !has;
      q('#se-full').disabled = !has;
      q('#se-ch').disabled = !has;
      q('#se-cv').disabled = !has;
      q('#se-undo').disabled = !hist.length;
    };
    const updateEl = (i) => {
      const el = cv.children[i];
      if (!el || !state.slots[i]) return;
      el.style.cssText = styleOf(state.slots[i], i);
      const em = el.querySelector('em');
      if (em) em.textContent = dims(state.slots[i]);
    };
    const draw = () => {
      cv.innerHTML = '';
      state.slots.forEach((s, i) => {
        const it = state.stage[i];
        const nested = isSceneRef(it);
        const el = document.createElement('div');
        el.className = 'le-slot se-slot' + (i === state.sel ? ' sel' : '') + (nested ? ' nested' : '');
        el.style.cssText = styleOf(s, i);
        el.innerHTML = `<span class="se-z">#${i + 1}</span><strong class="se-slot-nm">${esc(itemLabel(it))}</strong><em>${dims(s)}</em><i class="le-handle"></i>`;
        el.onpointerdown = (e) => {
          e.preventDefault();
          cv.focus({ preventScroll: true });
          state.sel = i;
          const resize = e.target.classList.contains('le-handle');
          const box = cv.getBoundingClientRect();
          const start = { px: e.clientX, py: e.clientY, ...s };
          let moved = false;
          try { el.setPointerCapture(e.pointerId); } catch {}
          cv.querySelectorAll('.le-slot').forEach((n, k) => n.classList.toggle('sel', k === i));
          syncFine();
          el.onpointermove = (ev) => {
            if (!moved) push();
            moved = true;
            const g = state.snap !== ev.altKey ? 100 : 1000;
            const rnd = (v) => Math.round(v * g) / g;
            const dx = (ev.clientX - start.px) / box.width;
            const dy = (ev.clientY - start.py) / box.height;
            if (resize) {
              s.w = r3(Math.min(1 - s.x, Math.max(MIN, rnd(start.w + dx))));
              s.h = r3(Math.min(1 - s.y, Math.max(MIN, ev.shiftKey ? s.w : rnd(start.h + dy))));
            } else {
              s.x = r3(Math.min(1 - s.w, Math.max(0, rnd(start.x + dx))));
              s.y = r3(Math.min(1 - s.h, Math.max(0, rnd(start.y + dy))));
            }
            updateEl(i);
            syncFine();
          };
          el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
        };
        cv.append(el);
      });
      syncFine();
    };
    const act = (fn) => () => { if (!cur()) return; push(); fn(); draw(); };
    draw();

    // Ajuste fino numérico
    for (const k of ['x', 'y', 'w', 'h']) {
      const inp = q('#se-' + k);
      inp.onfocus = () => { if (cur()) push(); };
      inp.oninput = () => {
        const v = parseFloat(inp.value);
        const s = cur();
        if (!s || !Number.isFinite(v)) return;
        s[k] = v / 100;
        fit(s);
        updateEl(state.sel);
      };
      inp.onchange = () => syncFine();
    }
    q('#se-snap').onchange = (e) => (state.snap = e.target.checked);

    // Adicionar fonte ou cena aninhada direto do construtor
    q('#se-add').onclick = () => {
      if (state.slots.length >= MAX_SLOTS) return toast(`No máximo ${MAX_SLOTS} camadas`, 'err');
      const srcs = [...S.sources.values()].filter((s) => !s.derivedFrom);
      const nestedOpts = list().filter((other) => other.id !== sc.id && !wouldCycle(other.id, sc.id));
      if (!srcs.length && !nestedOpts.length) return toast(t('Nenhuma fonte ou cena disponível.'), 'warn');
      modal(`<div class="osc-picker">
        <h4>${t('Adicionar na composição')}</h4>
        ${srcs.length ? `<div class="osc-picker-sec">${t('Fontes')}</div>${srcs.map((s) => `<button class="btn osc-pick" data-src="${esc(s.id)}"><span class="osc-kind">${esc(kindLabel(s.kind))}</span><span class="osc-pick-lbl">${esc(s.label || s.id)}</span></button>`).join('')}` : ''}
        ${nestedOpts.length ? `<div class="osc-picker-sec">${t('Cenas (aninhadas)')}</div>${nestedOpts.map((other) => `<button class="btn osc-pick osc-pick-scene" data-nscene="${esc(other.id)}"><span class="osc-kind scene">${t('Cena')}</span><span class="osc-pick-lbl">${esc(other.name)}</span></button>`).join('')}` : ''}
      </div>`, {
        onMount(pm, pclose) {
          pm.querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => pclose({ type: 'src', id: b.dataset.src })));
          pm.querySelectorAll('[data-nscene]').forEach((b) => (b.onclick = () => pclose({ type: 'scene', id: b.dataset.nscene })));
        },
      }).then((pick) => {
        if (!pick) return;
        push();
        if (pick.type === 'scene') {
          const target = findById(pick.id);
          if (!target) return;
          state.stage.push({ uid: genUid(), id: `scene:${target.id}`, sceneId: target.id, label: target.name, kind: 'scene' });
        } else {
          const s = S.sources.get(pick.id);
          if (!s) return;
          state.stage.push({ uid: genUid(), id: s.id, label: s.label || '', kind: s.kind || '' });
        }
        state.slots.push(state.slots.length ? placeCopy(state.slots[state.slots.length - 1], state.slots) : { x: 0.1, y: 0.1, w: 0.45, h: 0.45 });
        state.sel = state.slots.length - 1;
        draw();
      });
    };

    const dup = () => {
      if (!cur() || !curItem()) return;
      if (state.slots.length >= MAX_SLOTS) return toast(`No máximo ${MAX_SLOTS} camadas`, 'err');
      push();
      state.stage.push({ ...curItem(), uid: genUid() });
      state.slots.push(placeCopy(cur(), state.slots));
      state.sel = state.slots.length - 1;
      draw();
    };
    q('#se-dup').onclick = dup;

    const rem = () => {
      if (state.sel < 0 || !state.slots.length) return;
      push();
      state.stage.splice(state.sel, 1);
      state.slots.splice(state.sel, 1);
      state.sel = Math.min(state.sel, state.slots.length - 1);
      draw();
    };
    q('#se-rem').onclick = rem;

    q('#se-same').onclick = act(() => {
      const { w, h } = cur();
      state.slots.forEach((s) => fit(Object.assign(s, { w, h })));
      toast(`Todos com ${dims(cur())}`);
    });
    q('#se-169').onclick = act(() => {
      const s = cur();
      const side = Math.min(s.w, 1 - s.y);
      s.h = side;
      s.w = side;
      fit(s);
    });
    q('#se-full').onclick = act(() => {
      const s = cur();
      s.x = 0; s.y = 0; s.w = 1; s.h = 1;
    });
    q('#se-ch').onclick = act(() => fit(Object.assign(cur(), { x: (1 - cur().w) / 2 })));
    q('#se-cv').onclick = act(() => fit(Object.assign(cur(), { y: (1 - cur().h) / 2 })));

    const distribute = (axis) => {
      const [p, d] = axis === 'x' ? ['x', 'w'] : ['y', 'h'];
      const arr = state.slots.map((s, idx) => ({ s, idx })).sort((a, b) => a.s[p] - b.s[p]);
      const total = arr.reduce((sum, x) => sum + x.s[d], 0);
      if (total > 1) {
        const k = (1 - GAP * (arr.length + 1)) / total;
        arr.forEach((x) => (x.s[d] *= k));
      }
      const used = arr.reduce((sum, x) => sum + x.s[d], 0);
      const gap = (1 - used) / (arr.length + 1);
      let pos = gap;
      for (const x of arr) {
        x.s[p] = pos;
        pos += x.s[d] + gap;
        fit(x.s);
      }
    };
    q('#se-dh').onclick = () => { if (state.slots.length) { push(); distribute('x'); draw(); } };
    q('#se-dv').onclick = () => { if (state.slots.length) { push(); distribute('y'); draw(); } };

    const reorder = (dir) => {
      const j = state.sel + dir;
      if (state.sel < 0 || j < 0 || j >= state.slots.length) return;
      push();
      [state.stage[state.sel], state.stage[j]] = [state.stage[j], state.stage[state.sel]];
      [state.slots[state.sel], state.slots[j]] = [state.slots[j], state.slots[state.sel]];
      state.sel = j;
      draw();
    };
    q('#se-down').onclick = () => reorder(-1);
    q('#se-up').onclick = () => reorder(1);

    const undo = () => {
      const h = hist.pop();
      if (!h) return;
      const o = JSON.parse(h);
      state.slots = o.slots;
      state.stage = o.stage;
      state.sel = Math.min(o.sel, o.slots.length - 1);
      draw();
    };
    q('#se-undo').onclick = undo;

    m.addEventListener('keydown', (e) => {
      if (e.target.matches('input, textarea, select')) return;
      const k = e.key;
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'd') return e.preventDefault(), dup();
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') return e.preventDefault(), undo();
      if ((k === 'Delete' || k === 'Backspace') && e.target === cv) return e.preventDefault(), rem();
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!dirs[k] || e.target.closest('button')) return;
      const s = cur();
      if (!s) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.05 : 0.005;
      const [dx, dy] = dirs[k];
      if (!e.repeat) push();
      if (e.altKey) { s.w += dx * step; s.h += dy * step; }
      else { s.x += dx * step; s.y += dy * step; }
      fit(s);
      updateEl(state.sel);
      syncFine();
    });

    m.querySelectorAll('[data-preset]').forEach((b) => {
      b.onclick = () => {
        push();
        const presetSlots = PRESETS[+b.dataset.preset].slots;
        state.slots = state.stage.map((_, i) => ({ ...(presetSlots[i % presetSlots.length] || { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }) }));
        state.sel = state.slots.length ? 0 : -1;
        draw();
      };
    });
    q('#se-save').onclick = () => close('save');
  }

  function currentViewFor(scene) {
    if (S.switcher && S.pvwMode === 'scene' && scene.id === S.previewSceneId) return getSwitcher?.()?.getPreviewView?.() || comp;
    if (scene.id === S.programSceneId && S.take === null) return comp;
    return null;
  }

  function appendSource(scene, id) {
    ensureUids(scene);
    const s = S.sources.get(id);
    if (!s) return -1;
    const alreadyIn = (scene.stage || []).some((x) => x.id === id);
    if (alreadyIn && scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    scene.stage = [...(scene.stage || []), { uid: genUid(), id, label: s?.label || '', kind: s?.kind || '' }];
    if (scene.layout === 'free') {
      ensureFreeSlots({ ...scene, stage: scene.stage.slice(0, -1) });
      scene.slots = [...(scene.slots || []), newFreeSlot((scene.slots || []).length)];
    }
    return scene.stage.length - 1;
  }

  function appendNestedScene(scene, targetSceneId) {
    if (!scene || !targetSceneId) return -1;
    if (wouldCycle(targetSceneId, scene.id)) {
      toast(t('Não é possível aninhar esta cena: criaria um ciclo.'), 'err');
      return -1;
    }
    const target = findById(targetSceneId);
    if (!target) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    scene.stage = [...(scene.stage || []), { uid: genUid(), id: `scene:${target.id}`, sceneId: target.id, label: target.name, kind: 'scene' }];
    ensureFreeSlots({ ...scene, stage: scene.stage.slice(0, -1) });
    scene.slots = [...(scene.slots || []), { x: 0.08, y: 0.08, w: 0.45, h: 0.45 }];
    return scene.stage.length - 1;
  }

  function duplicateSource(scene, idx) {
    if (!scene || !scene.stage?.[idx]) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const orig = scene.stage[idx];
    const origSlot = scene.slots[idx] || newFreeSlot(scene.slots.length);
    const copyItem = { ...orig, uid: genUid() };
    const copySlot = {
      x: clamp01(origSlot.x + 0.04, 0, Math.max(0, 1 - origSlot.w)),
      y: clamp01(origSlot.y + 0.04, 0, Math.max(0, 1 - origSlot.h)),
      w: origSlot.w,
      h: origSlot.h,
    };
    scene.stage.push(copyItem);
    scene.slots.push(copySlot);
    const newIdx = scene.stage.length - 1;
    selectedSlot = { sceneId: scene.id, idx: newIdx };
    onSelectChange?.(selectedSlot);
    afterSceneEdit(scene);
    return newIdx;
  }

  function pickExistingSource(scene) {
    if (!scene) return;
    const inIds = new Set((scene.stage || []).map((x) => x.id));
    const srcs = [...S.sources.values()].filter((s) => !s.derivedFrom);
    const nestedOpts = list().filter((sc) => sc.id !== scene.id && !wouldCycle(sc.id, scene.id));
    if (!srcs.length && !nestedOpts.length) return toast(t('Nenhuma fonte ou cena disponível para adicionar.'), 'warn');
    const srcHtml = srcs.map((s) => {
      const dup = inIds.has(s.id);
      return `<button class="btn osc-pick" data-src="${esc(s.id)}">
        <span class="osc-kind">${esc(kindLabel(s.kind))}</span>
        <span class="osc-pick-lbl">${esc(s.label || s.id)}</span>
        ${dup ? `<span class="osc-pick-tag">${t('duplicar')}</span>` : ''}
      </button>`;
    }).join('');
    const sceneHtml = nestedOpts.map((sc) => {
      const dup = inIds.has(`scene:${sc.id}`);
      return `<button class="btn osc-pick osc-pick-scene" data-nscene="${esc(sc.id)}">
        <span class="osc-kind scene">${t('Cena')}</span>
        <span class="osc-pick-lbl">${esc(sc.name)}</span>
        ${dup ? `<span class="osc-pick-tag">${t('duplicar')}</span>` : ''}
      </button>`;
    }).join('');
    modal(`<div class="osc-picker">
      <h4>${t('Adicionar fonte ou cena')}</h4>
      <p class="hint">${t('Escolha uma fonte (mesmo repetida) ou uma cena aninhada para')} "${esc(scene.name)}".</p>
      ${srcs.length ? `<div class="osc-picker-sec">${t('Fontes')}</div>${srcHtml}` : ''}
      ${nestedOpts.length ? `<div class="osc-picker-sec">${t('Cenas (aninhadas)')}</div>${sceneHtml}` : ''}
    </div>`, {
      onMount(m, close) {
        m.querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => close({ type: 'src', id: b.dataset.src })));
        m.querySelectorAll('[data-nscene]').forEach((b) => (b.onclick = () => close({ type: 'scene', id: b.dataset.nscene })));
      },
    }).then((pick) => {
      if (!pick) return;
      const newIdx = pick.type === 'scene' ? appendNestedScene(scene, pick.id) : appendSource(scene, pick.id);
      if (newIdx >= 0) {
        selectedSlot = { sceneId: scene.id, idx: newIdx };
        onSelectChange?.(selectedSlot);
        afterSceneEdit(scene);
      }
    });
  }

  function addSource(scene) {
    if (!scene) return;
    const hasExisting = [...S.sources.values()].some((s) => !s.derivedFrom)
      || list().some((sc) => sc.id !== scene.id && !wouldCycle(sc.id, scene.id));
    modal(`<div class="osc-choice">
      <h4>${t('Adicionar em')} "${esc(scene.name)}"</h4>
      <p class="hint">${t('Deseja reutilizar uma fonte já cadastrada ou cadastrar uma nova fonte no painel Fontes?')}</p>
      <div class="osc-choice-list">
        <button type="button" class="btn osc-choice-btn" data-add-mode="existing" ${hasExisting ? '' : 'disabled'}>
          <span class="osc-choice-ico existing" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
          </span>
          <span class="osc-choice-txt">
            <strong>${t('Usar fonte já cadastrada')}</strong>
            <small>${t('Reutilizar ou duplicar câmera, tela, mídia ou cena aninhada')}</small>
          </span>
        </button>
        <button type="button" class="btn osc-choice-btn primary-opt" data-add-mode="new">
          <span class="osc-choice-ico new" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
          </span>
          <span class="osc-choice-txt">
            <strong>${t('Usar uma fonte nova')}</strong>
            <small>${t('Abrir o painel Fontes (câmera, celular, tela, NDI, mídia, browser...)')}</small>
          </span>
        </button>
      </div>
    </div>`, {
      onMount(m, close) {
        m.querySelectorAll('[data-add-mode]').forEach((b) => (b.onclick = () => close(b.dataset.addMode)));
      },
    }).then((mode) => {
      if (mode === 'existing') pickExistingSource(scene);
      else if (mode === 'new') {
        if (openAddSourcePanel) openAddSourcePanel(scene);
        else {
          const sw = getSwitcher?.();
          if (sw?.setDockMode) sw.setDockMode('cams');
          $('#add-cam-tile')?.click();
        }
      }
    });
  }

  function removeSourceAt(scene, idx) {
    if (!scene || idx < 0 || idx >= (scene.stage || []).length) return;
    const removed = scene.stage[idx];
    scene.stage.splice(idx, 1);
    if (scene.layout === 'free' && Array.isArray(scene.slots) && idx < scene.slots.length) {
      scene.slots.splice(idx, 1);
    }
    if (scene.solo === removed?.id) scene.solo = null;
    if (selectedSlot.sceneId === scene.id) {
      if (selectedSlot.idx === idx) selectedSlot = { sceneId: scene.id, idx: -1 };
      else if (selectedSlot.idx > idx) selectedSlot.idx--;
      onSelectChange?.(selectedSlot);
    }
    afterSceneEdit(scene);
  }

  function toggleSource(scene, id, idx = -1) {
    if (!scene) return;
    if (idx >= 0 && idx < (scene.stage || []).length) {
      removeSourceAt(scene, idx);
      return;
    }
    const found = (scene.stage || []).findIndex((x) => x.id === id);
    if (found >= 0) removeSourceAt(scene, found);
    else {
      const newIdx = appendSource(scene, id);
      if (newIdx >= 0) afterSceneEdit(scene);
    }
  }

  function toggleItemHidden(scene, idx) {
    if (!scene || !scene.stage?.[idx]) return;
    scene.stage[idx].hidden = !scene.stage[idx].hidden;
    afterSceneEdit(scene);
  }

  function replaceSlotSource(scene, idx, srcOrSceneId) {
    if (!scene || !srcOrSceneId) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const isScene = String(srcOrSceneId).startsWith('scene:');
    let newItem = null;
    if (isScene) {
      const tid = String(srcOrSceneId).slice(6);
      if (wouldCycle(tid, scene.id)) {
        toast(t('Não é possível aninhar esta cena: criaria um ciclo.'), 'err');
        return -1;
      }
      const target = findById(tid);
      if (!target) return -1;
      newItem = { uid: genUid(), id: `scene:${tid}`, sceneId: tid, label: target.name, kind: 'scene', hidden: false };
    } else {
      const s = S.sources.get(srcOrSceneId);
      if (!s) return -1;
      newItem = { uid: genUid(), id: s.id, label: s.label || '', kind: s.kind || '', hidden: false };
    }
    if (idx >= 0 && idx < scene.stage.length) {
      scene.stage[idx] = newItem;
      selectedSlot = { sceneId: scene.id, idx };
      onSelectChange?.(selectedSlot);
      afterSceneEdit(scene);
      return idx;
    }
    return -1;
  }

  function placeSourceAtPoint(scene, srcOrSceneId, nx = 0.5, ny = 0.5) {
    if (!scene || !srcOrSceneId) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const isScene = String(srcOrSceneId).startsWith('scene:');
    let newItem = null;
    if (isScene) {
      const tid = String(srcOrSceneId).slice(6);
      if (wouldCycle(tid, scene.id)) {
        toast(t('Não é possível aninhar esta cena: criaria um ciclo.'), 'err');
        return -1;
      }
      const target = findById(tid);
      if (!target) return -1;
      newItem = { uid: genUid(), id: `scene:${tid}`, sceneId: tid, label: target.name, kind: 'scene', hidden: false };
    } else {
      const s = S.sources.get(srcOrSceneId);
      if (!s) return -1;
      newItem = { uid: genUid(), id: s.id, label: s.label || '', kind: s.kind || '', hidden: false };
    }
    const w = 0.36;
    const h = 0.36;
    const x = clamp01(nx - w / 2, 0, 1 - w);
    const y = clamp01(ny - h / 2, 0, 1 - h);
    scene.stage.push(newItem);
    scene.slots.push({ x, y, w, h });
    const newIdx = scene.stage.length - 1;
    selectedSlot = { sceneId: scene.id, idx: newIdx };
    onSelectChange?.(selectedSlot);
    afterSceneEdit(scene);
    return newIdx;
  }

  function swapSlotPositions(scene, idxA, idxB) {
    if (!scene || idxA === idxB || !scene.stage?.[idxA] || !scene.stage?.[idxB]) return;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    [scene.slots[idxA], scene.slots[idxB]] = [scene.slots[idxB], scene.slots[idxA]];
    afterSceneEdit(scene, { animate: true });
  }

  function reorderSource(scene, fromIdx, toIdx) {
    if (!scene || fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    const n = (scene.stage || []).length;
    if (fromIdx >= n || toIdx >= n) return;
    ensureUids(scene);
    const move = (arr) => { const [x] = arr.splice(fromIdx, 1); arr.splice(toIdx, 0, x); };
    move(scene.stage);
    if (scene.layout === 'free') {
      ensureFreeSlots(scene);
      move(scene.slots);
    }
    if (selectedSlot.sceneId === scene.id) {
      selectedSlot.idx = toIdx;
      onSelectChange?.(selectedSlot);
    }
    afterSceneEdit(scene);
  }

  function moveSource(scene, idx, dir) {
    if (!scene) return;
    const j = idx + dir;
    if (j < 0 || j >= (scene.stage || []).length) return;
    ensureUids(scene);
    const st = scene.stage;
    [st[idx], st[j]] = [st[j], st[idx]];
    if (scene.layout === 'free') {
      ensureFreeSlots(scene);
      const sl = scene.slots;
      [sl[idx], sl[j]] = [sl[j], sl[idx]];
    }
    if (selectedSlot.sceneId === scene.id) {
      if (selectedSlot.idx === idx) selectedSlot.idx = j;
      else if (selectedSlot.idx === j) selectedSlot.idx = idx;
      onSelectChange?.(selectedSlot);
    }
    afterSceneEdit(scene);
  }

  // No modo Cena, Fontes lista EXCLUSIVAMENTE as fontes cadastradas nesta cena (como no OBS).
  // Olho = mostrar/ocultar (mantém na lista); ⧉ = duplicar; ▲▼ ou arrastar = ordem; ✕ = remover da cena.
  function sourcesHtml(scene) {
    ensureUids(scene);
    const stage = (scene?.stage || []).map((item, i) => ({ ...item, i }));
    const idCounts = new Map();
    for (const x of stage) idCounts.set(x.id, (idCounts.get(x.id) || 0) + 1);
    const n = stage.length;
    if (!stage.length) {
      return `<div class="osc-empty">
        <span>${t('Nenhuma fonte nesta cena.')}</span>
        <button type="button" class="btn sm primary osc-empty-add" data-act="addsrc">+ ${t('Adicionar fonte ou cena')}</button>
      </div>`;
    }
    const row = (item, stageIdx) => {
      const nested = isSceneRef(item);
      const vis = !item.hidden;
      const lbl = itemLabel(item);
      const isSel = selectedSlot.sceneId === scene?.id && selectedSlot.idx === stageIdx;
      const dupBadge = idCounts.get(item.id) > 1 ? `<span class="osc-dup-num">#${stageIdx + 1}</span>` : '';
      return `
      <div class="osc-src ${vis ? 'on' : 'hidden-src'} ${nested ? 'nested' : ''} ${isSel ? 'sel' : ''}" draggable="true" data-src="${esc(item.id)}" data-idx="${stageIdx}">
        <button class="osc-eye ${vis ? '' : 'off'}" data-act="eye" title="${vis ? t('Ocultar nesta cena') : t('Mostrar nesta cena')}" aria-label="${vis ? t('Ocultar nesta cena') : t('Mostrar nesta cena')}">${vis ? ICO_EYE_ON : ICO_EYE_OFF}</button>
        <span class="osc-src-name" title="${esc(lbl)}">${esc(lbl)}${dupBadge}</span>
        <span class="osc-src-kind ${nested ? 'scene' : ''}">${esc(nested ? t('Cena') : kindLabel(item.kind))}</span>
        <span class="osc-src-actions">
          <button data-act="dupsrc" title="${t('Duplicar na cena')}" aria-label="${t('Duplicar na cena')}">${ICO_DUP_SM}</button>
          <button data-act="up" ${stageIdx >= n - 1 ? 'disabled' : ''} title="${t('Para frente (por cima)')}">▲</button>
          <button data-act="down" ${stageIdx <= 0 ? 'disabled' : ''} title="${t('Para trás (por baixo)')}">▼</button>
          <button data-act="remsrc" class="danger" title="${t('Remover da cena')}" aria-label="${t('Remover da cena')}">${ICO_REM_SM}</button>
        </span>
      </div>`;
    };
    return stage.slice().reverse().map((x) => row(x, x.i)).join('');
  }

  function render() {
    const box = $('#panel-scenes');
    if (!box) return;
    const arr = list();
    const active = S.programSceneId;
    const pvw = S.previewSceneId;
    const sel = selectedScene();
    const sw = getSwitcher?.();
    const swOn = !!S.switcher;
    const ready = swOn && (sw?.canTake ? sw.canTake() : (S.take !== null || pvw !== active));

    const pgmLabel = S.take
      ? (S.sources.get(S.take)?.label || t('Fonte'))
      : nameOf(active);
    const pvwLabel = swOn && S.pvwMode === 'source' && S.pvw
      ? (S.sources.get(S.pvw)?.label || t('Fonte'))
      : nameOf(pvw);

    const scenesHtml = arr.map((sc, i) => {
      const isPgm = sc.id === active && (!swOn || S.take === null);
      const isPvw = sc.id === pvw && (!swOn || S.pvwMode === 'scene');
      const badges = [
        isPgm ? '<span class="osc-badge pgm">PGM</span>' : '',
        isPvw && !isPgm ? '<span class="osc-badge pvw">PVW</span>' : '',
      ].join('');
      const meta = sc.isStage
        ? `${t('Palco')} · ${layoutLabel(sc.layout)}`
        : sc.layout === 'free'
          ? `${sc.stage?.length || 0} ${t('camadas')}`
          : layoutLabel(sc.layout);
      return `
      <div class="osc-scene ${sc.isStage ? 'is-stage' : ''} ${isPgm ? 'on' : ''} ${isPvw ? 'pvw' : ''}" data-i="${i}" data-id="${esc(sc.id)}" title="${sc.isStage ? t('Cena Palco (sincronizada com o modo Estúdio) · clique = prévia · duplo clique = no ar') : t('Clique = prévia · duplo clique = no ar')}">
        <span class="osc-dot" aria-hidden="true"></span>
        <span class="osc-name">${esc(sc.name)}</span>
        ${badges || `<span class="osc-meta">${esc(meta)}</span>`}
      </div>`;
    }).join('');

    const headHtml = swOn ? `
      <div class="osc-trans">
        <button class="btn danger osc-cut-btn" data-act="cut" ${ready ? '' : 'disabled'} title="${t('Corte seco: a prévia entra no ar na hora (Espaço)')}">CORTE<small>Espaço</small></button>
        <button class="btn primary osc-auto-btn" data-act="auto" ${ready ? '' : 'disabled'} title="${t('Dissolve suave da prévia para o programa (T)')}">AUTO<small>T</small></button>
      </div>` : `
      <button class="btn primary osc-enable-sw" data-act="enable-sw" title="${t('Ativar monitores PRÉVIA + PROGRAMA lado a lado (como no OBS Studio Mode)')}">${t('Ativar modo PGM (Prévia + Corte)')}</button>`;

    box.innerHTML = `
      <div class="osc-shell">
        <div class="osc-top">
          ${headHtml}
          <div class="osc-mon">
            <span class="osc-mon-item pgm"><b>PGM</b><span title="${esc(pgmLabel)}">${esc(pgmLabel)}</span></span>
            <span class="osc-mon-item pvw"><b>${swOn ? 'PVW' : t('Edit.')}</b><span title="${esc(pvwLabel)}">${esc(pvwLabel)}</span></span>
          </div>
        </div>
        <div class="osc-cols">
          <div class="osc-col">
            <div class="osc-col-head">
              <b>${t('Cenas')}</b>
              <div class="osc-scene-tools">
                <button data-act="new" class="osc-add-btn" title="${t('Nova cena')}" aria-label="${t('Nova cena')}">+</button>
                <button data-act="bg" title="${t('Fundo da cena (imagem ou cor)')}" aria-label="${t('Fundo da cena')}">${ICO_BG}</button>
                <button data-act="layout" title="${t('Compor camadas (posição livre)')}" aria-label="${t('Compor camadas')}">${ICO_LAYOUT}</button>
                <button data-act="rename" title="${t('Renomear cena')}" aria-label="${t('Renomear cena')}">${ICO_EDIT}</button>
                <button data-act="dup" title="${t('Duplicar cena')}" aria-label="${t('Duplicar cena')}">${ICO_DUP}</button>
                <button data-act="del" class="danger" title="${t('Apagar cena')}" aria-label="${t('Apagar cena')}">${ICO_DEL}</button>
              </div>
            </div>
            <div class="osc-list">${scenesHtml}</div>
          </div>
          <div class="osc-col">
            <div class="osc-col-head">
              <b>${t('Fontes')}${sel ? ` · <span class="osc-col-sub">${esc(sel.name)}</span>` : ''}</b>
              <button class="osc-add-btn" data-act="addsrc" title="${t('Adicionar fonte ou cena aninhada')}" aria-label="${t('Adicionar fonte ou cena aninhada')}">+</button>
            </div>
            <div class="osc-list">${sourcesHtml(sel)}</div>
          </div>
        </div>
        <p class="hint osc-hint">${t('Arraste na tela p/ mover/redimensionar · + adiciona fonte ou cena · ⧉ duplica · olho mostra/oculta')}</p>
      </div>`;
    bind(box);
    renderDock();
  }

  function ensureThumb(sc) {
    let entry = thumbViews.get(sc.id);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = 288;
      canvas.height = 162;
      const view = new PreviewView(comp, canvas, { width: 288, height: 162, fps: 5 });
      entry = { canvas, view, sig: '' };
      thumbViews.set(sc.id, entry);
    }
    const payload = scenePayload(sc);
    const sig = JSON.stringify({
      l: payload.layout,
      f: payload.freeScene,
      st: payload.stage,
      ids: payload.sceneIds,
      sl: payload.sceneSlots.map((s) => [+s.x.toFixed(3), +s.y.toFixed(3), +s.w.toFixed(3), +s.h.toFixed(3)]),
      k: payload.sceneKeys,
      so: payload.solo,
      bg: payload.sceneBg || null,
    });
    if (sig !== entry.sig) {
      entry.sig = sig;
      entry.view.set({
        take: null,
        stage: payload.stage,
        layout: payload.layout,
        solo: payload.solo,
        freeScene: payload.freeScene,
        sceneSlots: payload.sceneSlots,
        sceneIds: payload.sceneIds,
        sceneKeys: payload.sceneKeys,
        sceneBg: payload.sceneBg,
      });
    }
    return entry;
  }

  function pruneThumbs() {
    const valid = new Set(list().map((s) => s.id));
    for (const id of thumbViews.keys()) {
      if (!valid.has(id)) thumbViews.delete(id);
    }
  }

  function renderDock() {
    const dock = $('#sw-obs-dock');
    if (!dock) return;
    if (!S.switcher) {
      dock.hidden = true;
      return;
    }
    pruneThumbs();
    const arr = list();
    const active = S.programSceneId;
    const pvw = S.previewSceneId;
    const sel = selectedScene();
    const swOn = !!S.switcher;

    const cardsHtml = arr.map((sc, i) => {
      const isPgm = sc.id === active && (!swOn || S.take === null);
      const isPvw = sc.id === pvw && (!swOn || S.pvwMode === 'scene');
      const hasNested = (sc.stage || []).some((x) => isSceneRef(x));
      const meta = sc.isStage
        ? `${t('Estúdio')} · ${layoutLabel(sc.layout)}`
        : sc.layout === 'free'
          ? `${sc.stage?.length || 0} ${t('camadas')}${hasNested ? ' · ' + t('aninhada') : ''}`
          : layoutLabel(sc.layout);
      const badge = isPgm
        ? '<span class="sw-sc-badge pgm">NO AR</span>'
        : isPvw
          ? '<span class="sw-sc-badge pvw">PRÉVIA</span>'
          : sc.isStage
            ? '<span class="sw-sc-badge stage">PALCO</span>'
            : '';
      return `
        <div class="sw-sc-card osc-scene ${sc.isStage ? 'is-stage' : ''} ${isPgm ? 'on' : ''} ${isPvw ? 'pvw' : ''}" data-i="${i}" data-id="${esc(sc.id)}" title="${sc.isStage ? t('Cena Palco (espelho do Estúdio) · clique = Prévia · duplo clique = no ar') : t('Clique = enviar para Prévia · duplo clique = cortar para o ar')}">
          <div class="sw-sc-cv-wrap" data-thumb-id="${esc(sc.id)}">${badge}</div>
          <div class="sw-sc-cap">
            <span class="sw-sc-nm">${esc(sc.name)}</span>
            <span class="sw-sc-meta">${esc(meta)}</span>
          </div>
        </div>`;
    }).join('');

    dock.innerHTML = `
      <div class="sw-obs-pane sw-obs-scenes">
        <div class="sw-obs-head">
          <div class="sw-obs-title"><b>${t('Cenas')}</b><span class="sw-obs-cnt">${arr.length}</span></div>
          <div class="osc-scene-tools">
            <button data-act="new" class="osc-add-btn" title="${t('Nova cena')}" aria-label="${t('Nova cena')}">+</button>
            <button data-act="bg" title="${t('Fundo da cena (imagem ou cor)')}" aria-label="${t('Fundo da cena')}">${ICO_BG}</button>
            <button data-act="layout" title="${t('Compor camadas (editor amplo)')}" aria-label="${t('Compor camadas')}">${ICO_LAYOUT}</button>
            <button data-act="rename" title="${t('Renomear cena selecionada')}" aria-label="${t('Renomear cena')}">${ICO_EDIT}</button>
            <button data-act="dup" title="${t('Duplicar cena selecionada')}" aria-label="${t('Duplicar cena')}">${ICO_DUP}</button>
            <button data-act="del" class="danger" title="${t('Apagar cena selecionada')}" aria-label="${t('Apagar cena')}">${ICO_DEL}</button>
          </div>
        </div>
        <div class="sw-sc-grid">
          ${cardsHtml}
          <button type="button" class="sw-sc-add" data-act="new" title="${t('Criar nova cena a partir do palco atual')}">
            <span class="sw-sc-add-ico">+</span>
            <span>${t('Nova cena')}</span>
          </button>
        </div>
      </div>
      <div class="sw-obs-pane sw-obs-sources">
        <div class="sw-obs-head">
          <div class="sw-obs-title"><b>${t('Fontes')}</b>${sel ? `<span class="osc-col-sub">${esc(sel.name)}</span>` : ''}</div>
          <div class="osc-scene-tools">
            <button class="osc-add-btn" data-act="addsrc" title="${t('Adicionar fonte ou cena aninhada')}" aria-label="${t('Adicionar fonte ou cena aninhada')}">+</button>
            <button data-act="layout" title="${t('Compor camadas')}" aria-label="${t('Compor camadas')}">${ICO_LAYOUT}</button>
          </div>
        </div>
        <div class="sw-obs-src-list">${sourcesHtml(sel)}</div>
      </div>`;

    // Reanexa os canvas existentes (sem flicker ao trocar seleção ou fonte)
    for (const sc of arr) {
      const wrap = dock.querySelector(`.sw-sc-cv-wrap[data-thumb-id="${CSS.escape(sc.id)}"]`);
      if (!wrap) continue;
      const entry = ensureThumb(sc);
      wrap.prepend(entry.canvas);
    }
    bind(dock);
  }

  function renderThumbs() {
    if (!S.switcher) return;
    const dock = $('#sw-obs-dock');
    if (!dock || dock.hidden) return;
    for (const entry of thumbViews.values()) {
      if (entry.canvas.isConnected) entry.view.render();
    }
  }

  function bind(box) {
    box.onclick = (e) => {
      const b = e.target.closest('[data-act]');
      const sel = selectedScene();
      if (b) {
        const act = b.dataset.act;
        if (act === 'enable-sw') {
          const sw = getSwitcher?.();
          if (sw?.setMode) sw.setMode(true);
          else $('#btn-switcher')?.click();
          return;
        }
        if (act === 'cut') {
          const sw = getSwitcher?.();
          if (S.switcher && sw?.take) sw.take('cut');
          else cutScene(findById(S.previewSceneId) || sel);
        } else if (act === 'auto') {
          const sw = getSwitcher?.();
          if (S.switcher && sw?.take) sw.take('mix');
          else autoScene(findById(S.previewSceneId) || sel);
        } else if (act === 'new') saveNew();
        else if (act === 'addsrc') addSource(sel);
        else if (act === 'eye') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) toggleItemHidden(sel, +row.dataset.idx);
        } else if (act === 'remsrc') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) removeSourceAt(sel, +row.dataset.idx);
        } else if (act === 'dupsrc') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) duplicateSource(sel, +row.dataset.idx);
        } else if (act === 'up' || act === 'down') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) moveSource(sel, +row.dataset.idx, act === 'up' ? 1 : -1);
        } else if (sel) {
          if (act === 'rename') rename(sel);
          else if (act === 'bg') openSceneBgPicker(sel);
          else if (act === 'dup') duplicate(sel);
          else if (act === 'del') remove(sel);
          else if (act === 'layout') editComposition(sel);
        }
        return;
      }
      const srcRow = e.target.closest('.osc-src');
      if (srcRow && sel && +srcRow.dataset.idx >= 0) {
        setSelectedSlot(sel.id, +srcRow.dataset.idx);
        return;
      }
      const scRow = e.target.closest('.osc-scene');
      if (scRow) preview(+scRow.dataset.i);
    };
    box.ondblclick = (e) => {
      const scRow = e.target.closest('.osc-scene');
      if (!scRow || e.target.closest('[data-act]')) return;
      cut(+scRow.dataset.i);
    };
    // Arrastar fontes da lista: soltar em outra linha reordena z-order; soltar no monitor PRÉVIA coloca no slot.
    let dragFromIdx = -1;
    box.ondragstart = (e) => {
      const row = e.target.closest('.osc-src');
      if (!row || +row.dataset.idx < 0 || e.target.closest('button')) return;
      const sel = selectedScene();
      if (!sel) return;
      dragFromIdx = +row.dataset.idx;
      const srcId = row.dataset.src;
      row.classList.add('dragging');
      window.__cdDragPayload = { type: 'scene-src', srcId, fromIdx: dragFromIdx, sceneId: sel.id };
      try {
        e.dataTransfer.setData('application/x-castdeck-src', srcId);
        e.dataTransfer.setData('application/x-castdeck-src-idx', String(dragFromIdx));
        e.dataTransfer.effectAllowed = 'move';
      } catch {}
    };
    box.ondragend = () => {
      dragFromIdx = -1;
      window.__cdDragPayload = null;
      box.querySelectorAll('.osc-src.dragging,.osc-src.drag-over').forEach((el) => el.classList.remove('dragging', 'drag-over'));
    };
    box.ondragover = (e) => {
      if (dragFromIdx < 0) return;
      const row = e.target.closest('.osc-src');
      if (!row || +row.dataset.idx < 0 || +row.dataset.idx === dragFromIdx) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      box.querySelectorAll('.osc-src.drag-over').forEach((el) => { if (el !== row) el.classList.remove('drag-over'); });
      row.classList.add('drag-over');
    };
    box.ondragleave = (e) => {
      const row = e.target.closest('.osc-src');
      if (row) row.classList.remove('drag-over');
    };
    box.ondrop = (e) => {
      const row = e.target.closest('.osc-src');
      if (!row || dragFromIdx < 0 || +row.dataset.idx < 0) return;
      e.preventDefault();
      const sel = selectedScene();
      const toIdx = +row.dataset.idx;
      const from = dragFromIdx;
      dragFromIdx = -1;
      window.__cdDragPayload = null;
      box.querySelectorAll('.osc-src.dragging,.osc-src.drag-over').forEach((el) => el.classList.remove('dragging', 'drag-over'));
      if (sel && from !== toIdx) reorderSource(sel, from, toIdx);
    };
  }

  function syncActive() {
    if (applying) return;
    if (S.take !== null) return;
    const sc = list().find((x) => x.id === S.brand.activeSceneId);
    if (!sc) return;
    ensureUids(sc);
    const hasNestedOrDup = (sc.stage || []).some((x) => isSceneRef(x)) || new Set((sc.stage || []).map((x) => x.id)).size !== (sc.stage || []).length;
    if (hasNestedOrDup) {
      if (S.layout && sc.layout !== 'free' && !String(S.layout).startsWith('c-')) sc.layout = S.layout;
      sc.banner = S.activeBanner || null;
      const tv = thumbViews.get(sc.id);
      if (tv) tv.sig = '';
      saveStudio();
      scheduleRender();
      return;
    }
    const oldSlots = new Map();
    if (sc.layout === 'free' && Array.isArray(sc.slots)) {
      (sc.stage || []).forEach((item, i) => {
        if (sc.slots[i]) oldSlots.set(item.id, { ...sc.slots[i] });
      });
    }
    const newStage = (S.stage || []).map((id) => {
      const s = S.sources.get(id);
      return { uid: genUid(), id, label: s?.label || '', kind: s?.kind || '' };
    });
    sc.stage = newStage;
    if (sc.layout === 'free') {
      sc.slots = newStage.map((item, i) => oldSlots.get(item.id) || newFreeSlot(i));
      const payload = scenePayload(sc);
      comp.setSceneFree(payload.sceneSlots, payload.sceneIds, { kind: 'cut', ms: 0, keys: payload.sceneKeys });
    } else if (S.layout && !String(S.layout).startsWith('c-')) {
      sc.layout = S.layout;
    }
    sc.solo = S.solo || null;
    sc.banner = S.activeBanner || null;
    const tv = thumbViews.get(sc.id);
    if (tv) tv.sig = '';
    if (sc.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      getSwitcher?.()?.refreshScenePreview?.(scenePayload(sc));
    }
    saveStudio();
    scheduleRender();
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 120);
  }

  function ensureStageScene() {
    const arr = list();
    let palco = arr.find((s) => s.isStage);
    if (!palco) {
      palco = arr.find((s) => String(s.name || '').trim().toLowerCase() === 'palco');
      if (palco) palco.isStage = true;
    }
    if (!palco) {
      palco = { ...capture(t('Palco')), id: 'sc-palco', isStage: true };
      arr.unshift(palco);
    }
    return palco;
  }

  function ensure() {
    const arr = list();
    if (!arr.length) {
      arr.push({ ...capture(t('Palco')), id: 'sc-palco', isStage: true });
      for (const q of (S.brand.quickScenes || [])) {
        if (!q) continue;
        const custom = (S.brand.customLayouts || []).find((x) => x.id === q.layout);
        arr.push({
          id: genId(),
          name: q.name,
          layout: custom ? 'free' : q.layout,
          slots: custom ? custom.slots.map((s) => ({ x: s.x, y: s.y, w: s.w, h: s.h })) : [],
          stage: (q.stage || []).map((x) => ({ uid: genUid(), id: x.id, label: x.label || '', kind: x.kind || '' })),
          solo: q.solo || null,
          banner: q.banner || null,
        });
      }
    } else {
      ensureStageScene();
    }
    arr.forEach(ensureUids);
    if (!S.brand.activeSceneId || !arr.some((s) => s.id === S.brand.activeSceneId)) S.brand.activeSceneId = arr[0].id;
    S.programSceneId = S.brand.activeSceneId;
    if (!S.previewSceneId || !arr.some((s) => s.id === S.previewSceneId)) S.previewSceneId = arr[0].id;
    comp.getNestedScene = (sceneId) => scenePayload(findById(sceneId));
    const activeSc = findById(S.programSceneId);
    if (activeSc) {
      const payload = scenePayload(activeSc);
      if (payload.freeScene && payload.sceneSlots.length) {
        comp.setSceneFree(payload.sceneSlots, payload.sceneIds, { kind: 'cut', ms: 0, keys: payload.sceneKeys });
      }
    }
    saveStudio();
  }

  function mount() {
    ensure();
    render();
    const sw = getSwitcher?.();
    if (S.switcher && sw?.refresh) {
      const pvwSc = findById(S.previewSceneId);
      if (pvwSc && pvwSc.id !== S.programSceneId && S.take === null) sw.setPreviewScene(scenePayload(pvwSc));
      else sw.refresh();
    }
    window.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat && !e.target.closest?.('input, textarea, select, [contenteditable]') && !document.querySelector('.modal-back')) {
        const n = +e.key;
        if (n >= 1 && n <= 9) {
          const sc = list()[n - 1];
          if (!sc) return;
          e.preventDefault();
          if (e.shiftKey) cut(n - 1);
          else preview(n - 1);
        }
      }
    });
  }

  return {
    mount,
    render: () => render(),
    renderDock,
    renderThumbs,
    ensure,
    apply: applyScene,
    cut,
    preview,
    saveNew,
    capture,
    list,
    resolveIds,
    syncActive,
    toggleSource,
    moveSource,
    addSource,
    appendNestedScene,
    duplicateSource,
    removeSourceAt,
    toggleItemHidden,
    replaceSlotSource,
    placeSourceAtPoint,
    swapSlotPositions,
    reorderSource,
    toggleFullscreenItem,
    setSceneBg,
    openSceneBgPicker,
    ensureStageScene,
    wouldCycle,
    selectedScene,
    cutScene,
    autoScene,
    getPreviewPayload: () => scenePayload(findById(S.previewSceneId) || selectedScene()),
    getProgramPayload: () => scenePayload(findById(S.programSceneId)),
    getProgramName: () => nameOf(S.programSceneId),
    getEditableScene,
    ensureFreeForDirectEdit,
    updateSlotLive,
    getSelectedSlot,
    setSelectedSlot,
    itemLabel,
    takePreviewScene,
    revertScene,
  };
}

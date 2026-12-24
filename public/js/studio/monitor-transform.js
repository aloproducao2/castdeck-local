// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Caixa de seleção e redimensionamento direto sobre o monitor (PRÉVIA na mesa PGM, PROGRAMA no modo Estúdio).
// Permite clicar numa fonte/cena aninhada na tela, arrastar para mover e puxar os cantos para redimensionar livremente
// (Shift mantém a proporção; Alt corta a imagem como no OBS Studio; pode escalar maior que a tela; encaixa nas bordas e centro).

import { MIN_DIM, MAX_DIM, clamp, normShape, normCrop, hasCrop, cloneSlot } from './layout-editor.js';

const SNAP_EPS = 0.014;

export function createMonitorTransformOverlay({ container, cv, target, getView, getScenes, isEnabled, isSwitcherOn, onFallbackDragStart, onContextMenu }) {
  if (!container || !cv) return null;

  const layer = document.createElement('div');
  layer.className = `cd-xf-layer ${target === 'pvw' ? 'is-pvw' : 'is-pgm'}`;
  layer.hidden = true;
  layer.innerHTML = `
    <div class="cd-xf-guide vx" hidden></div>
    <div class="cd-xf-guide hy" hidden></div>
    <div class="cd-xf-box" hidden>
      <span class="cd-xf-label"></span>
      <span class="cd-xf-h nw" data-h="nw" title="Redimensionar (Shift = proporção · Alt = cortar)"></span>
      <span class="cd-xf-h ne" data-h="ne" title="Redimensionar (Shift = proporção · Alt = cortar)"></span>
      <span class="cd-xf-h sw" data-h="sw" title="Redimensionar (Shift = proporção · Alt = cortar)"></span>
      <span class="cd-xf-h se" data-h="se" title="Redimensionar (Shift = proporção · Alt = cortar)"></span>
    </div>`;
  container.appendChild(layer);

  const box = layer.querySelector('.cd-xf-box');
  const lbl = layer.querySelector('.cd-xf-label');
  const gx = layer.querySelector('.cd-xf-guide.vx');
  const gy = layer.querySelector('.cd-xf-guide.hy');

  let drag = null;
  let lastBoxKey = '';

  const hideGuides = () => { gx.hidden = true; gy.hidden = true; };

  const toCanvas = (e) => {
    const view = getView?.();
    if (!view || !view.W || !view.H) return [0, 0];
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) * view.W) / r.width, ((e.clientY - r.top) * view.H) / r.height];
  };

  function findSlotIndex(scene, entry) {
    if (!scene || !entry || !Array.isArray(scene.stage)) return -1;
    const byUid = scene.stage.findIndex((x) => x.uid && x.uid === entry.key);
    if (byUid >= 0) return byUid;
    if (Number.isInteger(entry.slotIdx) && scene.stage[entry.slotIdx]?.id === entry.srcId) return entry.slotIdx;
    return scene.stage.findIndex((x) => x.id === entry.srcId);
  }

  function rectOf(scene, idx, view) {
    if (!scene || idx < 0 || !scene.stage?.[idx]) return null;
    if (scene.layout === 'free' && Array.isArray(scene.slots) && scene.slots[idx]) {
      return cloneSlot(scene.slots[idx], { allowOverflow: true });
    }
    const item = scene.stage[idx];
    const a = view?.anim?.get(item.uid) || view?.anim?.get(item.id);
    if (a && view?.W && view?.H && a.w > 2 && a.h > 2) {
      const w = clamp(a.w / view.W, MIN_DIM, MAX_DIM);
      const h = clamp(a.h / view.H, MIN_DIM, MAX_DIM);
      const prev = scene.slots?.[idx];
      return cloneSlot({
        x: a.x / view.W,
        y: a.y / view.H,
        w,
        h,
        crop: a.crop || prev?.crop || null,
        shape: a.shape || prev?.shape || 'rect',
        shadow: prev?.shadow === false ? false : undefined,
      }, { allowOverflow: true });
    }
    return null;
  }

  function paintBox(slot, labelText, activeDrag = false, cropping = false, locked = false) {
    if (!slot) {
      box.hidden = true;
      lastBoxKey = '';
      return;
    }
    const key = `${slot.x.toFixed(4)}:${slot.y.toFixed(4)}:${slot.w.toFixed(4)}:${slot.h.toFixed(4)}:${labelText}:${activeDrag}:${cropping}:${locked}`;
    if (key === lastBoxKey && !box.hidden) return;
    lastBoxKey = key;
    box.style.left = `${(slot.x * 100).toFixed(3)}%`;
    box.style.top = `${(slot.y * 100).toFixed(3)}%`;
    box.style.width = `${(slot.w * 100).toFixed(3)}%`;
    box.style.height = `${(slot.h * 100).toFixed(3)}%`;
    box.classList.toggle('dragging', activeDrag);
    box.classList.toggle('cropping', cropping);
    box.classList.toggle('locked', locked);
    lbl.textContent = locked ? `${labelText} · Travada` : (cropping ? `${labelText} · Corte` : labelText);
    box.hidden = false;
  }

  let lastFsPseudoAt = 0;
  let lastFsPseudo = false;
  function activeContext() {
    if (!isEnabled?.()) return null;
    const scenes = getScenes?.();
    if (!scenes) return null;
    if (document.fullscreenElement) return null;
    const now = performance.now();
    if (now - lastFsPseudoAt >= 250) {
      lastFsPseudoAt = now;
      lastFsPseudo = !!document.querySelector('.fs-pseudo');
    }
    if (lastFsPseudo) return null;
    const scene = scenes.getEditableScene?.(target);
    if (!scene) return null;
    const view = getView?.();
    if (!view) return null;
    return { scenes, scene, view };
  }

  function snapMove(nx, ny, w, h) {
    let sx = nx, sy = ny;
    let showVx = null, showHy = null;
    const cxTargets = [
      { v: 0, g: 0 },
      { v: (1 - w) / 2, g: 0.5 },
      { v: 1 - w, g: 1 },
    ];
    for (const tg of cxTargets) {
      if (Math.abs(nx - tg.v) < SNAP_EPS) { sx = tg.v; showVx = tg.g; break; }
    }
    const cyTargets = [
      { v: 0, g: 0 },
      { v: (1 - h) / 2, g: 0.5 },
      { v: 1 - h, g: 1 },
    ];
    for (const tg of cyTargets) {
      if (Math.abs(ny - tg.v) < SNAP_EPS) { sy = tg.v; showHy = tg.g; break; }
    }
    if (showVx !== null) { gx.style.left = `${showVx * 100}%`; gx.hidden = false; } else gx.hidden = true;
    if (showHy !== null) { gy.style.top = `${showHy * 100}%`; gy.hidden = false; } else gy.hidden = true;
    return { x: sx, y: sy };
  }

  function startDrag(e, scene, idx, mode, handle = '') {
    const ctx = activeContext();
    if (!ctx) return;
    if (scene?.stage?.[idx]?.locked) return; // fonte travada pelo cadeado
    const rect0 = rectOf(scene, idx, ctx.view);
    if (!rect0) return;
    const R = layer.getBoundingClientRect();
    if (!R.width || !R.height) return;
    const crop0 = normCrop(rect0.crop);
    const shape0 = normShape(rect0.shape);
    const shadow0 = rect0.shadow === false ? false : undefined;
    drag = {
      scenes: ctx.scenes,
      scene,
      idx,
      mode, // 'move' | 'resize'
      handle,
      sx: e.clientX,
      sy: e.clientY,
      R,
      r0: { x: rect0.x, y: rect0.y, w: rect0.w, h: rect0.h },
      crop0,
      shape0,
      shadow0,
      aspect: rect0.w / Math.max(0.01, rect0.h),
      moved: false,
      lastSlot: cloneSlot(rect0, { allowOverflow: true }),
    };
    try { (e.currentTarget || layer).setPointerCapture?.(e.pointerId); } catch {}
    e.preventDefault();
    e.stopPropagation();
  }

  function onMove(e) {
    if (!drag) return;
    const ctx = activeContext();
    if (!ctx) return endDrag();
    const dx = (e.clientX - drag.sx) / drag.R.width;
    const dy = (e.clientY - drag.sy) / drag.R.height;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      ctx.scenes.pushUndo?.(drag.scene);
      ctx.scenes.ensureFreeForDirectEdit(drag.scene, ctx.view);
      const cur = drag.scene.slots[drag.idx];
      if (cur) {
        drag.r0 = { x: +cur.x || 0, y: +cur.y || 0, w: +cur.w || 0.2, h: +cur.h || 0.2 };
        drag.crop0 = normCrop(cur.crop);
        drag.shape0 = normShape(cur.shape);
        drag.shadow0 = cur.shadow === false ? false : undefined;
      }
      drag.aspect = drag.r0.w / Math.max(0.01, drag.r0.h);
    }

    const r0 = drag.r0;
    const c0 = drag.crop0;
    let x = r0.x, y = r0.y, w = r0.w, h = r0.h;
    let crop = hasCrop(c0) ? { ...c0 } : null;
    let cropping = false;

    if (drag.mode === 'move') {
      // Permite mover parcialmente fora da tela (estilo OBS), mantendo um pedaço alcançável.
      const snapped = snapMove(
        clamp(r0.x + dx, -w + MIN_DIM, 1 - MIN_DIM),
        clamp(r0.y + dy, -h + MIN_DIM, 1 - MIN_DIM),
        w,
        h,
      );
      x = clamp(snapped.x, -w + MIN_DIM, 1 - MIN_DIM);
      y = clamp(snapped.y, -h + MIN_DIM, 1 - MIN_DIM);
    } else if (e.altKey) {
      // Corte estilo OBS: segurar Alt enquanto arrasta um canto corta mantendo escala e lado oposto fixo.
      hideGuides();
      cropping = true;
      const hd = drag.handle;
      const visW0 = Math.max(0.04, 1 - c0.l - c0.r);
      const visH0 = Math.max(0.04, 1 - c0.t - c0.b);
      const fullW = r0.w / visW0;
      const fullH = r0.h / visH0;
      let nl = c0.l, nr = c0.r, nt = c0.t, nb = c0.b;
      if (hd.includes('w')) nl = clamp(c0.l + dx / fullW, 0, Math.min(0.95, 0.96 - c0.r));
      if (hd.includes('e')) nr = clamp(c0.r - dx / fullW, 0, Math.min(0.95, 0.96 - nl));
      if (hd.includes('n')) nt = clamp(c0.t + dy / fullH, 0, Math.min(0.95, 0.96 - c0.b));
      if (hd.includes('s')) nb = clamp(c0.b - dy / fullH, 0, Math.min(0.95, 0.96 - nt));
      x = r0.x + (nl - c0.l) * fullW;
      y = r0.y + (nt - c0.t) * fullH;
      w = Math.max(MIN_DIM, fullW * (1 - nl - nr));
      h = Math.max(MIN_DIM, fullH * (1 - nt - nb));
      const nextCrop = { l: nl, r: nr, t: nt, b: nb };
      crop = hasCrop(nextCrop) ? nextCrop : null;
    } else {
      // Redimensionar livremente — pode ultrapassar 100% da tela (até 400%, estilo OBS).
      hideGuides();
      const hd = drag.handle;
      let left = r0.x, top = r0.y, right = r0.x + r0.w, bottom = r0.y + r0.h;
      if (hd.includes('e')) right = clamp(right + dx, left + MIN_DIM, left + MAX_DIM);
      if (hd.includes('w')) left = clamp(left + dx, right - MAX_DIM, right - MIN_DIM);
      if (hd.includes('s')) bottom = clamp(bottom + dy, top + MIN_DIM, top + MAX_DIM);
      if (hd.includes('n')) top = clamp(top + dy, bottom - MAX_DIM, bottom - MIN_DIM);
      w = right - left;
      h = bottom - top;
      if (e.shiftKey && drag.aspect > 0) {
        const targetH = clamp(w / drag.aspect, MIN_DIM, MAX_DIM);
        if (hd.includes('n')) top = bottom - targetH;
        else bottom = top + targetH;
        h = bottom - top;
      }
      x = left;
      y = top;
    }

    const nextSlot = { x, y, w, h };
    if (crop) nextSlot.crop = crop;
    if (drag.shape0 && drag.shape0 !== 'rect') nextSlot.shape = drag.shape0;
    if (drag.shadow0 === false) nextSlot.shadow = false;
    drag.lastSlot = nextSlot;
    ctx.scenes.updateSlotLive(drag.scene, drag.idx, drag.lastSlot, { commit: false, target });
    const item = drag.scene.stage[drag.idx];
    paintBox(drag.lastSlot, `${ctx.scenes.itemLabel(item)} · #${drag.idx + 1}`, true, cropping, false);
  }

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    hideGuides();
    if (d.moved && d.scenes && d.scene) {
      d.scenes.updateSlotLive(d.scene, d.idx, d.lastSlot, { commit: true, target });
    }
    sync();
  }

  // Arrastar o corpo ou cantos da caixa de seleção
  box.addEventListener('pointerdown', (e) => {
    const ctx = activeContext();
    if (!ctx || e.button !== 0) return;
    const sel = ctx.scenes.getSelectedSlot();
    if (sel.sceneId !== ctx.scene.id || sel.idx < 0) return;
    const hEl = e.target.closest('.cd-xf-h');
    if (hEl) startDrag(e, ctx.scene, sel.idx, 'resize', hEl.dataset.h);
    else startDrag(e, ctx.scene, sel.idx, 'move');
  });
  box.addEventListener('pointermove', onMove);
  box.addEventListener('pointerup', endDrag);
  box.addEventListener('pointercancel', endDrag);

  // Botão direito sobre a caixa ou sobre o canvas abre menu de contexto da fonte/cena.
  const openCtx = (e, forcedIdx = -1) => {
    if (!onContextMenu) return;
    const ctx = activeContext();
    if (!ctx) return;
    let idx = forcedIdx;
    if (idx < 0) {
      const entry = ctx.view.hitEntry?.(...toCanvas(e));
      idx = entry ? findSlotIndex(ctx.scene, entry) : -1;
    }
    e.preventDefault();
    e.stopPropagation();
    if (idx >= 0) {
      ctx.scenes.setSelectedSlot(ctx.scene.id, idx, target);
      sync();
    }
    onContextMenu(e, { scene: ctx.scene, idx, view: ctx.view, target });
  };
  box.addEventListener('contextmenu', (e) => {
    const ctx = activeContext();
    if (!ctx) return;
    const sel = ctx.scenes.getSelectedSlot();
    openCtx(e, sel.sceneId === ctx.scene.id ? sel.idx : -1);
  });
  cv.addEventListener('contextmenu', (e) => openCtx(e), true);

  // Duplo clique na fonte (na caixa selecionada ou direto no canvas) alterna tela cheia na cena, igual ao Palco.
  box.addEventListener('dblclick', (e) => {
    if (e.target.closest('.cd-xf-h')) return;
    const ctx = activeContext();
    if (!ctx) return;
    const sel = ctx.scenes.getSelectedSlot();
    if (sel.sceneId !== ctx.scene.id || sel.idx < 0) return;
    e.preventDefault();
    e.stopPropagation();
    ctx.scenes.toggleFullscreenItem?.(ctx.scene, sel.idx, ctx.view);
    sync();
  });

  cv.addEventListener('dblclick', (e) => {
    const ctx = activeContext();
    if (!ctx) return;
    const entry = ctx.view.hitEntry?.(...toCanvas(e));
    if (!entry) return;
    const idx = findSlotIndex(ctx.scene, entry);
    if (idx < 0) return;
    e.preventDefault();
    e.stopPropagation();
    ctx.scenes.toggleFullscreenItem?.(ctx.scene, idx, ctx.view);
    sync();
  }, true);

  // Clicar diretamente sobre uma fonte no canvas seleciona (e já permite arrastar!)
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const ctx = activeContext();
    if (!ctx) return;
    const entry = ctx.view.hitEntry?.(...toCanvas(e));
    if (!entry) {
      ctx.scenes.setSelectedSlot(ctx.scene.id, -1, target);
      sync();
      return;
    }
    const idx = findSlotIndex(ctx.scene, entry);
    if (idx < 0) {
      onFallbackDragStart?.(e);
      return;
    }
    ctx.scenes.setSelectedSlot(ctx.scene.id, idx, target);
    sync();
    startDrag(e, ctx.scene, idx, 'move');
  }, true);

  window.addEventListener('pointermove', (e) => { if (drag) onMove(e); });
  window.addEventListener('pointerup', () => { if (drag) endDrag(); });
  window.addEventListener('pointercancel', () => { if (drag) endDrag(); });

  // Durante arrastar-e-soltar (HTML5 drag de uma fonte/arquivo), deixa os eventos atravessarem a caixa de seleção
  // até o canvas abaixo, mesmo quando uma fonte já está selecionada para redimensionar.
  const enablePassThrough = () => layer.classList.add('pass-through');
  const disablePassThrough = () => layer.classList.remove('pass-through');
  const isSourceOrFileDrag = (e) => {
    if (window.__cdDragPayload) return true;
    const types = [...(e?.dataTransfer?.types || [])];
    return types.includes('application/x-castdeck-src') || types.includes('Files') || types.includes('text/plain');
  };
  window.addEventListener('dragstart', (e) => { if (isSourceOrFileDrag(e)) enablePassThrough(); }, false);
  window.addEventListener('dragenter', (e) => { if (isSourceOrFileDrag(e)) enablePassThrough(); }, true);
  window.addEventListener('dragover', (e) => { if (isSourceOrFileDrag(e)) enablePassThrough(); }, true);
  window.addEventListener('dragend', disablePassThrough, true);
  window.addEventListener('drop', disablePassThrough, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt' && drag) {
      e.preventDefault();
      return;
    }
    if (e.key !== 'Escape') return;
    const ctx = activeContext();
    if (!ctx) return;
    const sel = ctx.scenes.getSelectedSlot();
    if (sel.idx >= 0) {
      ctx.scenes.setSelectedSlot(ctx.scene.id, -1, target);
      sync();
    }
  });

  function sync() {
    if (drag) return;
    const hideBox = () => { box.hidden = true; lastBoxKey = ''; };
    const ctx = activeContext();
    if (!ctx) {
      layer.hidden = true;
      hideBox();
      hideGuides();
      return;
    }
    layer.hidden = false;
    const sel = ctx.scenes.getSelectedSlot();
    if (sel.sceneId !== ctx.scene.id || sel.idx < 0 || !ctx.scene.stage?.[sel.idx]) {
      hideBox();
      return;
    }
    const item = ctx.scene.stage[sel.idx];
    if (item.hidden) {
      hideBox();
      return;
    }
    // No modo Mesa de corte, não espelha a caixa de resize da PRÉVIA sobre o PGM (e vice-versa).
    if (isSwitcherOn?.()) {
      const selTarget = sel.target === 'pgm' ? 'pgm' : 'pvw';
      if (target === 'pgm' && selTarget !== 'pgm') {
        hideBox();
        return;
      }
      if (target === 'pvw' && selTarget === 'pgm') {
        hideBox();
        return;
      }
    }
    // Segurança extra no PGM: só mostra a caixa se a cena e a fonte realmente estiverem no ar.
    if (target === 'pgm') {
      if (ctx.view.take != null || ctx.view.solo) { hideBox(); return; }
      if (ctx.scene.layout === 'free' && !ctx.view.freeScene) { hideBox(); return; }
      if (ctx.view.anim && ctx.view.anim.size > 0 && !ctx.view.anim.has(item.uid) && !ctx.view.anim.has(item.id)) {
        hideBox();
        return;
      }
    }
    const slot = rectOf(ctx.scene, sel.idx, ctx.view);
    paintBox(slot, `${ctx.scenes.itemLabel(item)} · #${sel.idx + 1}`, false, false, !!item.locked);
  }

  return { sync, layer };
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Caixa de seleção e redimensionamento direto sobre o monitor (PRÉVIA na mesa PGM, PROGRAMA no modo Estúdio).
// Permite clicar numa fonte/cena aninhada na tela, arrastar para mover e puxar os cantos para redimensionar livremente
// (Shift mantém a proporção; encaixa suavemente nas bordas e no centro).

const clamp01 = (v, a, b) => Math.min(b, Math.max(a, v));
const SNAP_EPS = 0.014;

export function createMonitorTransformOverlay({ container, cv, target, getView, getScenes, isEnabled, onFallbackDragStart }) {
  if (!container || !cv) return null;

  const layer = document.createElement('div');
  layer.className = `cd-xf-layer ${target === 'pvw' ? 'is-pvw' : 'is-pgm'}`;
  layer.hidden = true;
  layer.innerHTML = `
    <div class="cd-xf-guide vx" hidden></div>
    <div class="cd-xf-guide hy" hidden></div>
    <div class="cd-xf-box" hidden>
      <span class="cd-xf-label"></span>
      <span class="cd-xf-h nw" data-h="nw" title="Redimensionar"></span>
      <span class="cd-xf-h ne" data-h="ne" title="Redimensionar"></span>
      <span class="cd-xf-h sw" data-h="sw" title="Redimensionar"></span>
      <span class="cd-xf-h se" data-h="se" title="Redimensionar (Shift = proporção)"></span>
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
      return { ...scene.slots[idx] };
    }
    const item = scene.stage[idx];
    const a = view?.anim?.get(item.uid) || view?.anim?.get(item.id);
    if (a && view?.W && view?.H && a.w > 2 && a.h > 2) {
      return {
        x: clamp01(a.x / view.W, 0, 1),
        y: clamp01(a.y / view.H, 0, 1),
        w: clamp01(a.w / view.W, 0.04, 1),
        h: clamp01(a.h / view.H, 0.04, 1),
      };
    }
    return null;
  }

  function paintBox(slot, labelText, activeDrag = false) {
    if (!slot) {
      box.hidden = true;
      lastBoxKey = '';
      return;
    }
    const key = `${slot.x.toFixed(4)}:${slot.y.toFixed(4)}:${slot.w.toFixed(4)}:${slot.h.toFixed(4)}:${labelText}:${activeDrag}`;
    if (key === lastBoxKey && !box.hidden) return;
    lastBoxKey = key;
    box.style.left = `${(slot.x * 100).toFixed(3)}%`;
    box.style.top = `${(slot.y * 100).toFixed(3)}%`;
    box.style.width = `${(slot.w * 100).toFixed(3)}%`;
    box.style.height = `${(slot.h * 100).toFixed(3)}%`;
    box.classList.toggle('dragging', activeDrag);
    lbl.textContent = labelText;
    box.hidden = false;
  }

  function activeContext() {
    if (!isEnabled?.()) return null;
    const scenes = getScenes?.();
    if (!scenes) return null;
    if (document.fullscreenElement || document.querySelector('.fs-pseudo')) return null;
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
    const rect0 = rectOf(scene, idx, ctx.view);
    if (!rect0) return;
    const R = layer.getBoundingClientRect();
    if (!R.width || !R.height) return;
    drag = {
      scene,
      idx,
      mode, // 'move' | 'resize'
      handle,
      sx: e.clientX,
      sy: e.clientY,
      R,
      r0: { ...rect0 },
      aspect: rect0.w / Math.max(0.01, rect0.h),
      moved: false,
      lastSlot: { ...rect0 },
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
      ctx.scenes.ensureFreeForDirectEdit(drag.scene, ctx.view);
      drag.r0 = { ...(drag.scene.slots[drag.idx] || drag.r0) };
      drag.aspect = drag.r0.w / Math.max(0.01, drag.r0.h);
    }

    const r0 = drag.r0;
    let x = r0.x, y = r0.y, w = r0.w, h = r0.h;
    if (drag.mode === 'move') {
      const snapped = snapMove(clamp01(r0.x + dx, 0, 1 - w), clamp01(r0.y + dy, 0, 1 - h), w, h);
      x = clamp01(snapped.x, 0, 1 - w);
      y = clamp01(snapped.y, 0, 1 - h);
    } else {
      hideGuides();
      const hd = drag.handle;
      let left = r0.x, top = r0.y, right = r0.x + r0.w, bottom = r0.y + r0.h;
      if (hd.includes('e')) right = clamp01(right + dx, left + 0.05, 1);
      if (hd.includes('w')) left = clamp01(left + dx, 0, right - 0.05);
      if (hd.includes('s')) bottom = clamp01(bottom + dy, top + 0.05, 1);
      if (hd.includes('n')) top = clamp01(top + dy, 0, bottom - 0.05);
      w = right - left;
      h = bottom - top;
      if (e.shiftKey && drag.aspect > 0) {
        const targetH = w / drag.aspect;
        if (hd.includes('n')) top = clamp01(bottom - targetH, 0, bottom - 0.05);
        else bottom = clamp01(top + targetH, top + 0.05, 1);
        h = bottom - top;
      }
      x = left;
      y = top;
    }

    drag.lastSlot = { x, y, w, h };
    ctx.scenes.updateSlotLive(drag.scene, drag.idx, drag.lastSlot, { commit: false });
    const item = drag.scene.stage[drag.idx];
    paintBox(drag.lastSlot, `${ctx.scenes.itemLabel(item)} · #${drag.idx + 1}`, true);
  }

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    hideGuides();
    const ctx = activeContext();
    if (d.moved && ctx) {
      ctx.scenes.updateSlotLive(d.scene, d.idx, d.lastSlot, { commit: true });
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
      ctx.scenes.setSelectedSlot(ctx.scene.id, -1);
      sync();
      return;
    }
    const idx = findSlotIndex(ctx.scene, entry);
    if (idx < 0) {
      onFallbackDragStart?.(e);
      return;
    }
    ctx.scenes.setSelectedSlot(ctx.scene.id, idx);
    sync();
    startDrag(e, ctx.scene, idx, 'move');
  }, true);

  window.addEventListener('pointermove', (e) => { if (drag) onMove(e); });
  window.addEventListener('pointerup', () => { if (drag) endDrag(); });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const ctx = activeContext();
    if (!ctx) return;
    const sel = ctx.scenes.getSelectedSlot();
    if (sel.idx >= 0) {
      ctx.scenes.setSelectedSlot(ctx.scene.id, -1);
      sync();
    }
  });

  function sync() {
    if (drag) return;
    const ctx = activeContext();
    if (!ctx) {
      layer.hidden = true;
      box.hidden = true;
      lastBoxKey = '';
      hideGuides();
      return;
    }
    layer.hidden = false;
    const sel = ctx.scenes.getSelectedSlot();
    if (sel.sceneId !== ctx.scene.id || sel.idx < 0 || !ctx.scene.stage?.[sel.idx]) {
      box.hidden = true;
      lastBoxKey = '';
      return;
    }
    const slot = rectOf(ctx.scene, sel.idx, ctx.view);
    const item = ctx.scene.stage[sel.idx];
    paintBox(slot, `${ctx.scenes.itemLabel(item)} · #${sel.idx + 1}`, false);
  }

  return { sync, layer };
}

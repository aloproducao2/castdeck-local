// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Motor universal de edição de layouts e composições de cenas (canvas 16:9).
// Uma única implementação para Construtor de layout (Fontes) e Composição (Cenas):
// modelos, ajuste fino X/Y/L/A, formatos retângulo/circular/oval, 16:9, 1:1, tela cheia,
// ímã 1%, igualar, centralizar, distribuir, empilhar, duplicar, ordem, desfazer e atalhos.
import { modal, esc, toast, confirmDialog } from '../ui.js';

export const MAX_SLOTS = 8;
export const MIN_DIM = 0.04;
export const MAX_DIM = 4.0;
const GAP = 0.02; // espaço entre cópias / distribuição

export const r3 = (v) => Math.round(v * 1000) / 1000;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const normShape = (v) => (v === 'circle' || v === 'oval' ? v : 'rect');

export function normCrop(c) {
  let l = clamp(+(c?.l) || 0, 0, 0.95);
  let r = clamp(+(c?.r) || 0, 0, 0.95);
  let t = clamp(+(c?.t) || 0, 0, 0.95);
  let b = clamp(+(c?.b) || 0, 0, 0.95);
  if (l + r > 0.96) { const k = 0.96 / (l + r); l *= k; r *= k; }
  if (t + b > 0.96) { const k = 0.96 / (t + b); t *= k; b *= k; }
  return { l: r3(l), r: r3(r), t: r3(t), b: r3(b) };
}

export const hasCrop = (c) => !!(c && (c.l > 0.001 || c.r > 0.001 || c.t > 0.001 || c.b > 0.001));

// Mantém o espaço dentro dos limites (estrito 0..1 para layouts, overflow permitido para cenas).
export function fitSlot(s, { allowOverflow = false } = {}) {
  if (!s) return s;
  const maxD = allowOverflow ? MAX_DIM : 1;
  s.w = r3(clamp(+s.w || 0.2, MIN_DIM, maxD));
  s.h = r3(clamp(+s.h || 0.2, MIN_DIM, maxD));
  if (allowOverflow) {
    s.x = r3(clamp(+s.x || 0, -s.w + MIN_DIM, 1 - MIN_DIM));
    s.y = r3(clamp(+s.y || 0, -s.h + MIN_DIM, 1 - MIN_DIM));
  } else {
    s.x = r3(clamp(+s.x || 0, 0, 1 - s.w));
    s.y = r3(clamp(+s.y || 0, 0, 1 - s.h));
  }
  return s;
}

// Clona um slot preservando formato, corte e sombra.
export function cloneSlot(sl, { allowOverflow = true } = {}) {
  const out = {
    x: +(sl?.x ?? 0),
    y: +(sl?.y ?? 0),
    w: +(sl?.w ?? 0.2),
    h: +(sl?.h ?? 0.2),
  };
  fitSlot(out, { allowOverflow });
  if (hasCrop(sl?.crop)) out.crop = normCrop(sl.crop);
  if (sl?.shadow === false) out.shadow = false;
  const sh = normShape(sl?.shape);
  if (sh !== 'rect') out.shape = sh;
  return out;
}

// Ajusta um espaço para proporção 16:9 no canvas 16:9 (frações iguais).
export function aspectSlot169(s, opts = {}) {
  if (!s) return s;
  const side = Math.min(s.w, opts.allowOverflow ? MAX_DIM : 1 - s.y);
  s.w = side;
  s.h = side;
  return fitSlot(s, opts);
}

// Ajusta um espaço para quadrado 1:1 em pixels no canvas 16:9 (ideal para círculo perfeito).
export function squareSlot11(s, opts = {}) {
  if (!s) return s;
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const availH = opts.allowOverflow ? Math.min(1, Math.max(MIN_DIM, s.h)) : (1 - s.y);
  const w = Math.min(s.w, availH * (9 / 16), 9 / 16);
  s.w = r3(Math.max(MIN_DIM, w));
  s.h = r3(Math.min(1, s.w * (16 / 9)));
  if (opts.center || opts.allowOverflow) {
    s.x = cx - s.w / 2;
    s.y = cy - s.h / 2;
  }
  return fitSlot(s, opts);
}

// Aplica formato (retângulo, circular ou oval); no circular centraliza um quadrado 1:1.
export function applyShapeToSlot(s, shape, opts = {}) {
  if (!s) return s;
  const next = normShape(shape);
  if (next === 'rect') delete s.shape;
  else s.shape = next;
  if (next === 'circle') {
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    const sidePx = Math.min(s.w * 16, s.h * 9);
    s.w = r3(Math.max(MIN_DIM, sidePx / 16));
    s.h = r3(Math.max(MIN_DIM, sidePx / 9));
    s.x = cx - s.w / 2;
    s.y = cy - s.h / 2;
    fitSlot(s, opts);
  }
  return s;
}

// Atualiza o anel interno do preview circular para sempre refletir o círculo inscrito real.
export function syncCircleRing(el, s) {
  const ring = el?.querySelector?.('.le-circ-ring');
  if (!ring || !s) return;
  const bw = Math.max(0.001, s.w * 16);
  const bh = Math.max(0.001, s.h * 9);
  const d = Math.min(bw, bh);
  ring.style.width = `${((d / bw) * 100).toFixed(2)}%`;
  ring.style.height = `${((d / bh) * 100).toFixed(2)}%`;
}

// Distribui espaços no eixo horizontal ('x') ou vertical ('y') com espaçamento igual.
export function distributeSlots(slots, axis = 'x', opts = {}) {
  if (!Array.isArray(slots) || !slots.length) return slots;
  const [p, d] = axis === 'x' ? ['x', 'w'] : ['y', 'h'];
  const ordered = [...slots].sort((a, b) => a[p] - b[p]);
  const total = ordered.reduce((sum, s) => sum + s[d], 0);
  if (total > 1) {
    const k = (1 - GAP * (ordered.length + 1)) / total;
    ordered.forEach((s) => { s[d] *= k; });
  }
  const used = ordered.reduce((sum, s) => sum + s[d], 0);
  const gap = (1 - used) / (ordered.length + 1);
  let pos = gap;
  for (const s of ordered) {
    s[p] = pos;
    pos += s[d] + gap;
    fitSlot(s, opts);
  }
  return slots;
}

export const PRESETS = [
  { name: '2 colunas', slots: [{ x: 0.03, y: 0.12, w: 0.455, h: 0.76 }, { x: 0.515, y: 0.12, w: 0.455, h: 0.76 }] },
  { name: 'Destaque + 3', slots: [{ x: 0.03, y: 0.04, w: 0.94, h: 0.66 }, { x: 0.03, y: 0.74, w: 0.3, h: 0.22 }, { x: 0.35, y: 0.74, w: 0.3, h: 0.22 }, { x: 0.67, y: 0.74, w: 0.3, h: 0.22 }] },
  { name: 'Tela + câmera', slots: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.72, y: 0.68, w: 0.25, h: 0.28 }] },
  { name: 'Bolinhas', slots: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.03, y: 0.56, w: 0.21, h: 0.37, shape: 'circle' }, { x: 0.76, y: 0.56, w: 0.21, h: 0.37, shape: 'circle' }] },
  { name: '2 círculos', slots: [{ x: 0.12, y: 0.18, w: 0.34, h: 0.60, shape: 'circle' }, { x: 0.54, y: 0.18, w: 0.34, h: 0.60, shape: 'circle' }] },
  { name: 'Notícias', slots: [{ x: 0.03, y: 0.05, w: 0.64, h: 0.7 }, { x: 0.7, y: 0.05, w: 0.27, h: 0.34 }, { x: 0.7, y: 0.41, w: 0.27, h: 0.34 }] },
  { name: 'Quadrantes', slots: [{ x: 0.03, y: 0.04, w: 0.46, h: 0.44 }, { x: 0.51, y: 0.04, w: 0.46, h: 0.44 }, { x: 0.03, y: 0.52, w: 0.46, h: 0.44 }, { x: 0.51, y: 0.52, w: 0.46, h: 0.44 }] },
];

// miniatura SVG (viewBox 48x28) usada nos botões de layout
export const slotsIcon = (slots = []) =>
  slots.map((s) => {
    const x = 2 + s.x * 44;
    const y = 2 + s.y * 24;
    const w = Math.max(2, s.w * 44);
    const h = Math.max(2, s.h * 24);
    if (s.shape === 'circle') {
      const r = Math.min(w, h) / 2;
      return `<circle cx="${(x + w / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" r="${r.toFixed(1)}"/>`;
    }
    if (s.shape === 'oval') {
      return `<ellipse cx="${(x + w / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}"/>`;
    }
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5"/>`;
  }).join('');

export const newLayoutId = () => 'c-' + Math.random().toString(36).slice(2, 8);

// procura um lugar livre do mesmo tamanho: à direita, abaixo, à esquerda, acima; senão desloca um pouco
export function placeCopy(src, slots, opts = {}) {
  const overlaps = (a) => slots.some((b) => a.x < b.x + b.w - 0.001 && a.x + a.w > b.x + 0.001 && a.y < b.y + b.h - 0.001 && a.y + a.h > b.y + 0.001);
  const tries = [
    { x: src.x + src.w + GAP, y: src.y },
    { x: src.x, y: src.y + src.h + GAP },
    { x: src.x - src.w - GAP, y: src.y },
    { x: src.x, y: src.y - src.h - GAP },
  ];
  const extra = {};
  const sh = normShape(src?.shape);
  if (sh !== 'rect') extra.shape = sh;
  if (src?.shadow === false) extra.shadow = false;
  if (hasCrop(src?.crop)) extra.crop = normCrop(src.crop);
  const fitOpts = { allowOverflow: !!opts.allowOverflow };
  for (const t of tries) {
    const c = { x: t.x, y: t.y, w: src.w, h: src.h, ...extra };
    if (c.x >= -0.0005 && c.y >= -0.0005 && c.x + c.w <= 1.0005 && c.y + c.h <= 1.0005 && !overlaps(c)) return fitSlot(c, fitOpts);
  }
  for (const t of tries) {
    const c = { x: t.x, y: t.y, w: src.w, h: src.h, ...extra };
    if (c.x >= -0.0005 && c.y >= -0.0005 && c.x + c.w <= 1.0005 && c.y + c.h <= 1.0005) return fitSlot(c, fitOpts);
  }
  return fitSlot({ x: src.x + 0.03, y: src.y + 0.03, w: src.w, h: src.h, ...extra }, fitOpts);
}

// Editor universal de espaços/camadas (usado tanto por Layouts personalizados quanto por Cenas).
// Retorna { action: 'save', slots, items, label } | { action: 'delete' } | null.
export function openUniversalSlotEditor(opts = {}) {
  const tr = opts.t || ((s) => window.CDi18n?.t(s) ?? s);
  const allowOverflow = !!opts.allowOverflow;
  const fitOpts = { allowOverflow };
  const minSlots = Number.isInteger(opts.minSlots) ? opts.minSlots : 1;
  const hasItems = Array.isArray(opts.items);
  const state = {
    label: opts.label || '',
    slots: (opts.slots || []).map((s) => cloneSlot(s, fitOpts)),
    items: hasItems ? opts.items.map((x) => ({ ...x })) : null,
    sel: (opts.slots || []).length ? 0 : -1,
    snap: true,
  };
  const hist = [];
  const pct = (v) => r3(v * 100);
  const dims = (s) => `${Math.round(s.w * 1000) / 10}×${Math.round(s.h * 1000) / 10}%`;
  const minCoord = allowOverflow ? -300 : 0;
  const maxCoord = allowOverflow ? 96 : 100;
  const maxSize = allowOverflow ? 400 : 100;
  const isEmptyAt = (i) => (state.items && typeof opts.isEmpty === 'function' ? !!opts.isEmpty(state.items[i]) : false);
  const isNestedAt = (i) => (state.items && typeof opts.isNested === 'function' ? !!opts.isNested(state.items[i]) : false);
  const labelAt = (i) => {
    if (state.items && typeof opts.labelOf === 'function') return opts.labelOf(state.items[i], i);
    return `${tr('Espaço')} ${i + 1}`;
  };
  const saveLabel = opts.saveLabel || tr('Salvar e usar');
  const cancelLabel = opts.cancelLabel || tr('Cancelar');

  return modal(
    `<div class="le-shell ${hasItems ? 'is-scene' : 'is-layout'}">
      <h3>${esc(opts.title || tr('Construtor de layout'))}</h3>
      <p class="sub">${opts.subtitle || tr('Arraste os espaços, puxe o canto para redimensionar ou use as ferramentas abaixo.')}</p>
      <div class="le-tools" role="toolbar" aria-label="${esc(tr('Ferramentas do layout'))}">
        <div class="le-grp">
          ${opts.onPickSource ? `<button type="button" class="btn sm" id="le-add-src" title="${esc(tr('Adicionar fonte ou cena à composição'))}">＋ ${esc(tr('Fonte'))}</button>` : ''}
          <button type="button" class="btn sm" id="le-add" title="${esc(tr('Adicionar novo slot ao layout'))}">＋ ${esc(tr('Slot'))}</button>
          <button type="button" class="btn sm primary" id="le-dup" title="${esc(tr('Copiar o espaço selecionado com o mesmo tamanho (Ctrl+D)'))}">⧉ ${esc(tr('Duplicar'))}</button>
          <button type="button" class="btn sm danger" id="le-rem" title="${esc(tr('Remover o espaço selecionado (Delete)'))}">${esc(tr('Remover'))}</button>
        </div>
        <div class="le-grp">
          <button type="button" class="btn sm" id="le-same" title="${esc(tr('Deixa todos os espaços do mesmo tamanho do selecionado'))}">⇔ ${esc(tr('Igualar'))}</button>
          <button type="button" class="btn sm" id="le-169" title="${esc(tr('Ajusta para proporção 16:9 (sem bordas pretas)'))}">16:9</button>
          <button type="button" class="btn sm" id="le-11" title="${esc(tr('Deixa o espaço quadrado (1:1 — ideal para círculo perfeito)'))}">1:1</button>
          <button type="button" class="btn sm" id="le-full" title="${esc(tr('Colocar selecionado em tela cheia (100%)'))}">⛶ ${esc(tr('Cheia'))}</button>
          <button type="button" class="btn sm icon" id="le-ch" title="${esc(tr('Centralizar na horizontal'))}">⇹</button>
          <button type="button" class="btn sm icon" id="le-cv" title="${esc(tr('Centralizar na vertical'))}">⇳</button>
          <button type="button" class="btn sm" id="le-dh" title="${esc(tr('Distribuir todos lado a lado com espaçamento igual'))}">⫴ ${esc(tr('Distribuir'))}</button>
          <button type="button" class="btn sm" id="le-dv" title="${esc(tr('Empilhar todos com espaçamento igual'))}">☰ ${esc(tr('Empilhar'))}</button>
        </div>
        <div class="le-grp">
          <button type="button" class="btn sm icon" id="le-down" title="${esc(hasItems ? tr('Enviar para trás (por baixo)') : tr('Diminuir o número do espaço (ordem no palco)'))}">◀</button>
          <button type="button" class="btn sm icon" id="le-up" title="${esc(hasItems ? tr('Trazer para frente (por cima)') : tr('Aumentar o número do espaço (ordem no palco)'))}">▶</button>
          <button type="button" class="btn sm icon" id="le-undo" title="${esc(tr('Desfazer (Ctrl+Z)'))}">↶</button>
        </div>
      </div>
      <div class="le-canvas" id="le-canvas" tabindex="0" aria-label="${esc(tr('Área do layout: setas movem, Alt+setas redimensionam, Shift = passo maior'))}"></div>
      <div class="le-fine" id="le-fine">
        <strong class="le-fine-ttl" id="le-fine-ttl">—</strong>
        <label><span>X</span><input type="number" class="input" id="le-x" step="0.5" min="${minCoord}" max="${maxCoord}"></label>
        <label><span>Y</span><input type="number" class="input" id="le-y" step="0.5" min="${minCoord}" max="${maxCoord}"></label>
        <label><span>${esc(tr('Largura'))}</span><input type="number" class="input" id="le-w" step="0.5" min="${MIN_DIM * 100}" max="${maxSize}"></label>
        <label><span>${esc(tr('Altura'))}</span><input type="number" class="input" id="le-h" step="0.5" min="${MIN_DIM * 100}" max="${maxSize}"></label>
        <div class="le-shapes" role="group" aria-label="${esc(tr('Formato do espaço'))}">
          <button type="button" class="btn sm le-shape-btn" data-shape="rect" title="${esc(tr('Retângulo'))}">▭</button>
          <button type="button" class="btn sm le-shape-btn" data-shape="circle" title="${esc(tr('Circular'))}">●</button>
          <button type="button" class="btn sm le-shape-btn" data-shape="oval" title="${esc(tr('Oval / elipse'))}">⬭</button>
        </div>
        <span class="hint le-unit">% ${esc(tr('da tela'))}</span>
        <label class="check le-snap"><input type="checkbox" id="le-snap" checked> ${esc(tr('Ímã 1%'))}</label>
      </div>
      <p class="hint le-keys">${esc(tr('Setas movem · Alt+setas redimensionam · Shift = passo de 5% · Ctrl+D duplica · Ctrl+Z desfaz · Delete remove · Alt ao arrastar = sem ímã'))}</p>
      <div class="le-presets"><span class="hint">${esc(tr('Modelos'))}:</span>
        ${PRESETS.map((p, i) => `<button type="button" class="btn sm ghost" data-preset="${i}">${esc(p.name)}</button>`).join('')}
      </div>
      ${opts.showNameField ? `<label class="field"><span>${esc(tr('Nome do layout'))}</span><input class="input" id="le-name" maxlength="24" placeholder="${esc(tr('Ex.: Entrevista'))}" value="${esc(state.label)}"></label>` : ''}
      <div class="modal-actions">
        ${opts.canDelete ? `<button type="button" class="btn danger" id="le-del" style="margin-right:auto">${esc(tr('Excluir'))}</button>` : ''}
        <button type="button" class="btn" data-close>${esc(cancelLabel)}</button>
        <button type="button" class="btn primary" id="le-save" data-save>${esc(saveLabel)}</button>
      </div>
    </div>`,
    {
      onMount(m, close) {
        const cv = m.querySelector('#le-canvas');
        const q = (s) => m.querySelector(s);
        const cur = () => (state.sel >= 0 ? state.slots[state.sel] : null);
        const curItem = () => (state.items && state.sel >= 0 ? state.items[state.sel] : null);
        const push = () => {
          hist.push(JSON.stringify({ slots: state.slots, items: state.items, sel: state.sel }));
          if (hist.length > 60) hist.shift();
        };
        const styleOf = (s, i) => `left:${s.x * 100}%;top:${s.y * 100}%;width:${s.w * 100}%;height:${s.h * 100}%;z-index:${i + 1}`;
        const syncFine = () => {
          const s = cur();
          const has = !!s && (!state.items || !!curItem());
          q('#le-fine-ttl').textContent = has
            ? (state.items ? `#${state.sel + 1} · ${labelAt(state.sel)}` : `${tr('Espaço')} ${state.sel + 1}`)
            : '—';
          for (const k of ['x', 'y', 'w', 'h']) {
            const inp = q('#le-' + k);
            inp.disabled = !has;
            if (has && document.activeElement !== inp) inp.value = pct(s[k]);
            else if (!has) inp.value = '';
          }
          q('#le-down').disabled = !has || state.sel === 0;
          q('#le-up').disabled = !has || state.sel >= state.slots.length - 1;
          q('#le-dup').disabled = !has || state.slots.length >= MAX_SLOTS;
          q('#le-rem').disabled = !has || state.slots.length <= minSlots;
          q('#le-add').disabled = state.slots.length >= MAX_SLOTS;
          const addSrc = q('#le-add-src');
          if (addSrc) addSrc.disabled = state.slots.length >= MAX_SLOTS;
          q('#le-same').disabled = !has;
          q('#le-169').disabled = !has;
          q('#le-11').disabled = !has;
          q('#le-full').disabled = !has;
          q('#le-ch').disabled = !has;
          q('#le-cv').disabled = !has;
          q('#le-dh').disabled = state.slots.length < 2;
          q('#le-dv').disabled = state.slots.length < 2;
          q('#le-undo').disabled = !hist.length;
          const sh = has ? normShape(s.shape) : 'rect';
          m.querySelectorAll('.le-shape-btn').forEach((b) => {
            b.disabled = !has;
            const on = has && b.dataset.shape === sh;
            b.classList.toggle('primary', on);
            b.setAttribute('aria-pressed', String(on));
          });
        };
        const updateEl = (i) => {
          const el = cv.children[i];
          const s = state.slots[i];
          if (!el || !s) return;
          el.style.cssText = styleOf(s, i);
          const em = el.querySelector('em');
          if (em && !isEmptyAt(i)) em.textContent = dims(s);
          syncCircleRing(el, s);
        };
        const draw = () => {
          cv.innerHTML = '';
          state.slots.forEach((s, i) => {
            const sh = normShape(s.shape);
            const nested = isNestedAt(i);
            const empty = isEmptyAt(i);
            const el = document.createElement('div');
            el.className = 'le-slot'
              + (state.items ? ' se-slot' : '')
              + (i === state.sel ? ' sel' : '')
              + (sh !== 'rect' ? ' is-' + sh : '')
              + (nested ? ' nested' : '')
              + (empty ? ' empty' : '');
            el.style.cssText = styleOf(s, i);
            const ringHtml = sh === 'circle' ? '<b class="le-circ-ring" aria-hidden="true"></b>' : '';
            if (state.items) {
              el.innerHTML = `${ringHtml}<span class="se-z">#${i + 1}</span><strong class="se-slot-nm">${esc(empty ? `${tr('Slot')} ${i + 1}` : labelAt(i))}</strong><em>${empty ? esc(tr('duplo clique p/ fonte')) : dims(s)}</em><i class="le-handle"></i>`;
            } else {
              el.innerHTML = `${ringHtml}<span>${i + 1}</span><em>${dims(s)}</em><i class="le-handle"></i>`;
            }
            syncCircleRing(el, s);
            if (opts.onPickSource) {
              el.ondblclick = async (e) => {
                if (e.target.classList.contains('le-handle')) return;
                e.preventDefault();
                e.stopPropagation();
                const newItem = await opts.onPickSource(i, state);
                if (!newItem || !state.items) return;
                push();
                state.items[i] = newItem;
                state.sel = i;
                draw();
              };
            }
            el.onpointerdown = (e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              cv.focus({ preventScroll: true });
              state.sel = i;
              const resize = e.target.classList.contains('le-handle');
              const box = cv.getBoundingClientRect();
              if (!box.width || !box.height) return;
              const start = { px: e.clientX, py: e.clientY, ...s };
              let moved = false;
              const pid = e.pointerId;
              try { el.setPointerCapture(pid); } catch {}
              cv.querySelectorAll('.le-slot').forEach((n, k) => n.classList.toggle('sel', k === i));
              syncFine();
              const onMove = (ev) => {
                if (ev.pointerId !== pid) return;
                if (!moved) push();
                moved = true;
                const g = state.snap !== ev.altKey ? 100 : 1000;
                const rnd = (v) => Math.round(v * g) / g;
                const dx = (ev.clientX - start.px) / box.width;
                const dy = (ev.clientY - start.py) / box.height;
                if (resize) {
                  s.w = r3(clamp(rnd(start.w + dx), MIN_DIM, allowOverflow ? MAX_DIM : 1 - s.x));
                  s.h = r3(clamp(ev.shiftKey ? s.w : rnd(start.h + dy), MIN_DIM, allowOverflow ? MAX_DIM : 1 - s.y));
                } else {
                  s.x = r3(clamp(rnd(start.x + dx), allowOverflow ? -s.w + MIN_DIM : 0, allowOverflow ? 1 - MIN_DIM : 1 - s.w));
                  s.y = r3(clamp(rnd(start.y + dy), allowOverflow ? -s.h + MIN_DIM : 0, allowOverflow ? 1 - MIN_DIM : 1 - s.h));
                }
                updateEl(i);
                syncFine();
              };
              const stop = (ev) => {
                if (ev && ev.pointerId !== undefined && ev.pointerId !== pid) return;
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', stop);
                window.removeEventListener('pointercancel', stop);
                el.removeEventListener('lostpointercapture', stop);
                try { if (el.hasPointerCapture?.(pid)) el.releasePointerCapture(pid); } catch {}
              };
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', stop);
              window.addEventListener('pointercancel', stop);
              el.addEventListener('lostpointercapture', stop);
            };
            cv.append(el);
          });
          syncFine();
        };
        const act = (fn) => () => { if (!cur()) return; push(); fn(); draw(); };

        if (typeof opts.onBindSync === 'function') {
          opts.onBindSync({
            removeById(id) {
              if (!state.items) return;
              let changed = false;
              for (let i = state.items.length - 1; i >= 0; i--) {
                if (state.items[i]?.id === id) {
                  state.items.splice(i, 1);
                  if (i < state.slots.length) state.slots.splice(i, 1);
                  changed = true;
                }
              }
              if (state.slots.length > state.items.length) { state.slots.length = state.items.length; changed = true; }
              if (changed) { state.sel = Math.min(state.sel, state.items.length - 1); draw(); }
            },
            removeByUid(uid, fallbackIdx) {
              if (!state.items) return;
              let idx = uid ? state.items.findIndex((x) => x?.uid === uid) : -1;
              if (idx < 0 && fallbackIdx >= 0 && fallbackIdx < state.items.length) idx = fallbackIdx;
              if (idx >= 0) {
                state.items.splice(idx, 1);
                if (idx < state.slots.length) state.slots.splice(idx, 1);
                state.sel = Math.min(state.sel, state.items.length - 1);
                draw();
              }
            },
            pruneMissing(isOrphanFn) {
              if (!state.items || typeof isOrphanFn !== 'function') return;
              let changed = false;
              for (let i = state.items.length - 1; i >= 0; i--) {
                if (isOrphanFn(state.items[i])) {
                  state.items.splice(i, 1);
                  if (i < state.slots.length) state.slots.splice(i, 1);
                  changed = true;
                }
              }
              if (state.slots.length > state.items.length) { state.slots.length = state.items.length; changed = true; }
              if (changed) { state.sel = Math.min(state.sel, state.items.length - 1); draw(); }
            },
            redraw: draw,
          });
        }
        draw();

        // Ajuste fino numérico
        for (const k of ['x', 'y', 'w', 'h']) {
          const inp = q('#le-' + k);
          inp.onfocus = () => { if (cur()) push(); };
          inp.oninput = () => {
            const v = parseFloat(inp.value);
            const s = cur();
            if (!s || !Number.isFinite(v)) return;
            s[k] = v / 100;
            fitSlot(s, fitOpts);
            updateEl(state.sel);
          };
          inp.onchange = () => syncFine();
        }
        q('#le-snap').onchange = (e) => (state.snap = e.target.checked);

        // Adicionar fonte / cena aninhada (quando suportado)
        const addSrcBtn = q('#le-add-src');
        if (addSrcBtn && opts.onPickSource) {
          addSrcBtn.onclick = async () => {
            if (state.slots.length >= MAX_SLOTS) return toast(`${tr('No máximo')} ${MAX_SLOTS} ${tr('espaços')}`, 'err');
            const newItem = await opts.onPickSource(-1, state);
            if (!newItem || !state.items) return;
            push();
            state.items.push(newItem);
            state.slots.push(state.slots.length ? placeCopy(state.slots[state.slots.length - 1], state.slots, fitOpts) : { x: 0.1, y: 0.1, w: 0.45, h: 0.45 });
            state.sel = state.slots.length - 1;
            draw();
          };
        }

        // Adicionar slot vazio
        q('#le-add').onclick = () => {
          if (state.slots.length >= MAX_SLOTS) return toast(`${tr('No máximo')} ${MAX_SLOTS} ${tr('espaços')}`, 'err');
          push();
          if (state.items && typeof opts.onAddEmptySlot === 'function') {
            state.items.push(opts.onAddEmptySlot(state));
          }
          state.slots.push(state.slots.length ? placeCopy(state.slots[state.slots.length - 1], state.slots, fitOpts) : { x: 0.3, y: 0.3, w: 0.3, h: 0.3 });
          state.sel = state.slots.length - 1;
          draw();
        };

        const dup = () => {
          if (!cur() || (state.items && !curItem())) return;
          if (state.slots.length >= MAX_SLOTS) return toast(`${tr('No máximo')} ${MAX_SLOTS} ${tr('espaços')}`, 'err');
          push();
          if (state.items) {
            const copy = typeof opts.onDuplicateItem === 'function' ? opts.onDuplicateItem(curItem()) : { ...curItem() };
            state.items.push(copy);
          }
          state.slots.push(placeCopy(cur(), state.slots, fitOpts));
          state.sel = state.slots.length - 1;
          draw();
        };
        q('#le-dup').onclick = dup;

        const rem = () => {
          if (state.sel < 0 || state.slots.length <= minSlots) {
            if (minSlots > 0) toast(tr('O layout precisa de ao menos 1 espaço'), 'err');
            return;
          }
          push();
          state.slots.splice(state.sel, 1);
          if (state.items) state.items.splice(state.sel, 1);
          state.sel = Math.min(state.sel, state.slots.length - 1);
          draw();
        };
        q('#le-rem').onclick = rem;

        q('#le-same').onclick = act(() => {
          const { w, h } = cur();
          state.slots.forEach((s) => fitSlot(Object.assign(s, { w, h }), fitOpts));
          toast(`${tr('Todos com')} ${dims(cur())}`);
        });
        q('#le-169').onclick = act(() => aspectSlot169(cur(), fitOpts));
        q('#le-11').onclick = act(() => squareSlot11(cur(), fitOpts));
        q('#le-full').onclick = act(() => {
          const s = cur();
          s.x = 0; s.y = 0; s.w = 1; s.h = 1;
        });
        m.querySelectorAll('.le-shape-btn').forEach((b) => {
          b.onclick = act(() => applyShapeToSlot(cur(), b.dataset.shape, fitOpts));
        });
        q('#le-ch').onclick = act(() => fitSlot(Object.assign(cur(), { x: (1 - cur().w) / 2 }), fitOpts));
        q('#le-cv').onclick = act(() => fitSlot(Object.assign(cur(), { y: (1 - cur().h) / 2 }), fitOpts));
        q('#le-dh').onclick = () => { if (state.slots.length >= 2) { push(); distributeSlots(state.slots, 'x', fitOpts); draw(); } };
        q('#le-dv').onclick = () => { if (state.slots.length >= 2) { push(); distributeSlots(state.slots, 'y', fitOpts); draw(); } };

        const reorder = (dir) => {
          const j = state.sel + dir;
          if (state.sel < 0 || j < 0 || j >= state.slots.length) return;
          push();
          [state.slots[state.sel], state.slots[j]] = [state.slots[j], state.slots[state.sel]];
          if (state.items) [state.items[state.sel], state.items[j]] = [state.items[j], state.items[state.sel]];
          state.sel = j;
          draw();
        };
        q('#le-down').onclick = () => reorder(-1);
        q('#le-up').onclick = () => reorder(1);

        const undo = () => {
          const h = hist.pop();
          if (!h) return;
          const o = JSON.parse(h);
          state.slots = o.slots;
          if (state.items && Array.isArray(o.items)) state.items = o.items;
          state.sel = Math.min(o.sel, state.slots.length - 1);
          draw();
        };
        q('#le-undo').onclick = undo;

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
          const st = e.shiftKey ? 0.05 : 0.005;
          const [dx, dy] = dirs[k];
          if (!e.repeat) push();
          if (e.altKey) { s.w += dx * st; s.h += dy * st; }
          else { s.x += dx * st; s.y += dy * st; }
          fitSlot(s, fitOpts);
          updateEl(state.sel);
          syncFine();
        });

        m.querySelectorAll('[data-preset]').forEach((b) => {
          b.onclick = () => {
            push();
            const presetSlots = PRESETS[+b.dataset.preset].slots;
            if (state.items) {
              state.slots = state.items.map((_, i) => {
                const base = presetSlots[i % presetSlots.length] || { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
                const prev = state.slots[i];
                const next = cloneSlot(base, fitOpts);
                if (prev?.shadow === false) next.shadow = false;
                if (hasCrop(prev?.crop)) next.crop = normCrop(prev.crop);
                return next;
              });
              state.sel = state.slots.length ? 0 : -1;
            } else {
              state.slots = presetSlots.map((s) => cloneSlot(s, fitOpts));
              state.sel = 0;
            }
            draw();
          };
        });

        q('#le-del')?.addEventListener('click', async () => {
          const ok = await confirmDialog(opts.deleteConfirm || tr('Excluir este layout?'), { ok: tr('Excluir'), danger: true });
          if (ok) close({ action: 'delete' });
        });
        q('#le-save').onclick = () => {
          const label = opts.showNameField ? (q('#le-name')?.value?.trim() || tr('Personalizado')) : state.label;
          close({
            action: 'save',
            label,
            slots: state.slots.map((s) => cloneSlot(s, fitOpts)),
            items: state.items ? state.items.map((x) => ({ ...x })) : null,
          });
        };
      },
    },
  ).finally(() => {
    try { opts.onClose?.(); } catch {}
  });
}

// Editor de layouts personalizados (usa o motor universal com slots genéricos 1..N).
export function openLayoutEditor(layout) {
  const edit = !!layout;
  const id = layout?.id || newLayoutId();
  return openUniversalSlotEditor({
    title: edit ? 'Editar layout' : 'Novo layout personalizado',
    subtitle: 'Arraste os espaços e puxe o canto para redimensionar. O espaço <b>1</b> recebe o 1º item do palco, o <b>2</b> o 2º, e assim por diante.',
    label: layout?.label || '',
    slots: layout?.slots || PRESETS[0].slots,
    allowOverflow: false,
    minSlots: 1,
    showNameField: true,
    canDelete: edit,
    saveLabel: 'Salvar e usar',
  }).then((res) => {
    if (!res) return null;
    if (res.action === 'delete') return { action: 'delete' };
    return {
      action: 'save',
      layout: {
        id,
        label: res.label || 'Personalizado',
        slots: res.slots.map((s) => {
          const o = { x: r3(s.x), y: r3(s.y), w: r3(s.w), h: r3(s.h) };
          const sh = normShape(s.shape);
          if (sh !== 'rect') o.shape = sh;
          return o;
        }),
      },
    };
  });
}

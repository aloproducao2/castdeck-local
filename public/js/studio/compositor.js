// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live â€” CastDeck
// Compositor de cena em canvas â€“ o "programa" que vai ao ar.
// Layouts animados, tarjas de nome, banners (lower thirds), letreiro (ticker), logo, overlay e fundo.

import { hexToRgb, rgb, mix, luminance, roundRectPath } from './gfx.js';
import { drawBanner as drawBannerFx, drawSocial } from './overlays.js';
import { drawGt, gtImage } from './gt-title.js';
import { WidgetLayer } from './widgets-draw.js';
import { ajustarOverlay } from './overlay-fit.js';
import { sourceContain, isAutoPortrait } from './source-orientation.js';
export const LAYOUTS = [
  { id: 'solo', label: 'Solo', icon: '<rect x="2" y="2" width="44" height="24" rx="2"/>' },
  { id: 'grid', label: 'Grade', icon: '<rect x="2" y="2" width="21" height="11" rx="2"/><rect x="25" y="2" width="21" height="11" rx="2"/><rect x="2" y="15" width="21" height="11" rx="2"/><rect x="25" y="15" width="21" height="11" rx="2"/>' },
  { id: 'leader', label: 'Destaque', icon: '<rect x="8" y="2" width="32" height="17" rx="2"/><rect x="10" y="21" width="8" height="5" rx="1"/><rect x="20" y="21" width="8" height="5" rx="1"/><rect x="30" y="21" width="8" height="5" rx="1"/>' },
  { id: 'sidebar', label: 'Lateral', icon: '<rect x="2" y="4" width="33" height="20" rx="2"/><rect x="37" y="4" width="9" height="6" rx="1"/><rect x="37" y="11" width="9" height="6" rx="1"/><rect x="37" y="18" width="9" height="6" rx="1"/>' },
  { id: 'pip', label: 'PiP', icon: '<rect x="2" y="2" width="44" height="24" rx="2" opacity=".55"/><rect x="32" y="16" width="12" height="8" rx="1.5"/>' },
  { id: 'split', label: 'Lado a lado', icon: '<rect x="2" y="5" width="21" height="18" rx="2"/><rect x="25" y="5" width="21" height="18" rx="2"/>' },
  // Painel de notícias com quatro convidados em colunas verticais (estilo TV/jornal).
  { id: 'four', label: '4 colunas', icon: '<rect x="2" y="2" width="10" height="24" rx="1.5"/><rect x="14" y="2" width="10" height="24" rx="1.5"/><rect x="26" y="2" width="10" height="24" rx="1.5"/><rect x="38" y="2" width="8" height="24" rx="1.5"/>' },
];

export const DEFAULT_BRAND = {
  color: '#7c5cff',
  background: { type: 'image', value: '/assets/backgrounds/aurora.jpg' },
  logo: null, // dataURL
  overlay: null, // legado: dataURL Ãºnico (PNG transparente 16:9)
  overlays: [], // vÃ¡rios PNGs/WebPs empilhados, na ordem
  showNames: true,
  // Auto play de vÃ­deos ao entrar no PGM (Mesa) ou ao colocar no palco (EstÃºdio).
  autoPlayMedia: true,
  nameStyle: 'bubble', // bubble | block | minimal
  corner: 14,
  padding: 'normal', // tight | normal | wide
  // Camadas de overlays em relaÃ§Ã£o ao DSK: global, escolhido pelo operador.
  // false = comentÃ¡rios/enquetes/banner atrÃ¡s do DSK; true = acima do DSK 1/2.
  overlayLayers: { aboveDsk: false },
  // PIP (picture-in-picture) no canto: pensado para o intÃ©rprete de Libras. enabled + id = fonte mostrada.
  pip: { enabled: false, id: '', pos: 'br', size: 30, aspect: '3:4', border: true, borderWidth: 3, borderColor: '#ffffff', shadow: true, muted: false, volume: 100 },
};

const num = (v, min, max, fallback) => (Number.isFinite(+v) ? Math.max(min, Math.min(max, +v)) : fallback);
// Ajuste de enquadramento por fonte: fit cover/contain, zoom, pan e corte nas quatro bordas.
// O objeto fica em s.adjust e Ã© salvo em brand.sourceAdjust pelo estÃºdio.
export function normalizeAdjust(a = {}) {
  const crop = a.crop || {};
  let l = num(crop.l, 0, 0.95, 0), r = num(crop.r, 0, 0.95, 0);
  let t = num(crop.t, 0, 0.95, 0), b = num(crop.b, 0, 0.95, 0);
  // nunca deixa o corte atravessar a fonte inteira
  if (l + r > 0.96) { const k = 0.96 / (l + r); l *= k; r *= k; }
  if (t + b > 0.96) { const k = 0.96 / (t + b); t *= k; b *= k; }
  return {
    fit: a.fit === 'contain' ? 'contain' : 'cover',
    zoom: num(a.zoom, 0.1, 3, 1),
    x: num(a.x, -1, 1, 0),
    y: num(a.y, -1, 1, 0),
    crop: { l, r, t, b },
  };
}

// Desenha uma fonte jÃ¡ recortada/posicionada dentro de um tile. Compartilhado com o modal de ajustes.
export function drawFramed(ctx, img, x, y, w, h, sw, sh, adjust) {
  if (!sw || !sh || !w || !h) return;
  const a = normalizeAdjust(adjust);
  const sx = sw * a.crop.l;
  const sy = sh * a.crop.t;
  const cw = Math.max(1, sw * (1 - a.crop.l - a.crop.r));
  const ch = Math.max(1, sh * (1 - a.crop.t - a.crop.b));
  const contain = a.fit === 'contain';
  const base = contain ? Math.min(w / cw, h / ch) : Math.max(w / cw, h / ch);
  const sc = base * a.zoom;
  const dw = cw * sc;
  const dh = ch * sc;
  if (contain) {
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, w, h);
  }
  const dx = x + (w - dw) / 2 + a.x * (w / 2);
  const dy = y + (h - dh) / 2 + a.y * (h / 2);
  ctx.drawImage(img, sx, sy, cw, ch, dx, dy, dw, dh);
}


// No vertical (720 px de largura) a interface Ã© desenhada numa faixa 16:9 virtual ampliada, para GC e textos ficarem legÃ­veis no celular
const VERT_UI = 1.85;

// ---------- algoritmos de layout ----------
function fitGrid(n, W, H, gap, aspect) {
  let best = { cols: 1, rows: n, tw: 0, th: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let tw = (W - gap * (cols - 1)) / cols;
    let th = tw / aspect;
    if (th * rows + gap * (rows - 1) > H) {
      th = (H - gap * (rows - 1)) / rows;
      tw = th * aspect;
    }
    if (tw > best.tw) best = { cols, rows, tw, th };
  }
  return best;
}

function gridRects(ids, area, gap, aspect = 16 / 9) {
  const out = new Map();
  const n = ids.length;
  if (!n) return out;
  const { cols, rows, tw, th } = fitGrid(n, area.w, area.h, gap, aspect);
  const totalH = rows * th + (rows - 1) * gap;
  let y = area.y + (area.h - totalH) / 2;
  for (let r = 0; r < rows; r++) {
    const rowIds = ids.slice(r * cols, r * cols + cols);
    const rowW = rowIds.length * tw + (rowIds.length - 1) * gap;
    let x = area.x + (area.w - rowW) / 2;
    for (const id of rowIds) {
      out.set(id, { x, y, w: tw, h: th });
      x += tw + gap;
    }
    y += th + gap;
  }
  return out;
}

function fitAspect(area, aspect = 16 / 9) {
  let w = area.w;
  let h = w / aspect;
  if (h > area.h) {
    h = area.h;
    w = h * aspect;
  }
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

export function computeLayout(layout, items, W, H, opts = {}) {
  const pad = { tight: 0.02, normal: 0.045, wide: 0.08 }[opts.padding || 'normal'];
  const m = H * pad;
  const g = H * 0.018;
  const bottom = opts.reserveBottom || 0;
  // banner no ar: distÃ¢ncia do rodapÃ© atÃ© o topo do banner (bannerBottom) ou do topo atÃ© a base dele (bannerTop).
  // As imagens sÃ£o reposicionadas para nÃ£o ficarem embaixo dele.
  const bb = opts.bannerBottom || 0;
  const bt = opts.bannerTop || 0;
  // enquete/QR no ar na lateral: coluna reservada (as imagens ficam do outro lado, sem ficar embaixo do widget)
  const rl = opts.reserveLeft ? opts.reserveLeft + g : 0;
  const rr = opts.reserveRight ? opts.reserveRight + g : 0;
  const resB = Math.max(bottom, bb ? bb - m + g : 0);
  const resT = bt ? Math.max(0, bt - m + g) : 0;
  const ax = Math.max(m, rl);
  const area = { x: ax, y: m + resT, w: Math.max(W * 0.3, W - ax - Math.max(m, rr)), h: Math.max(H * 0.3, H - 2 * m - resB - resT) };
  // faixa livre para os layouts de tela cheia com vÃ¡rias pessoas (empilhado/destaque do vertical)
  const band = { y: bt ? bt + g * 0.5 : 0, y1: bb ? H - bb - g * 0.5 : H - bottom };
  if (band.y1 - band.y < H * 0.4) Object.assign(band, { y: 0, y1: H - bottom });
  const rects = new Map();
  const ids = items.map((i) => i.id);
  if (!ids.length) return rects;

  // o primeiro do palco Ã© o item principal (a ordem Ã© definida pelo usuÃ¡rio arrastando)
  const mainId = ids[0];
  const others = ids.filter((id) => id !== mainId);
  const full = { x: rl, y: 0, w: Math.max(W * 0.4, W - rl - rr), h: H - bottom, full: true };

  // layout personalizado: o espaÃ§o n recebe o n-Ã©simo item do palco (excedentes ficam ocultos)
  const custom = String(layout).startsWith('c-') ? (opts.custom || []).find((c) => c.id === layout) : null;
  if (custom) {
    const H2 = H - bottom;
    ids.slice(0, custom.slots.length).forEach((id, i) => {
      const s = custom.slots[i];
      const shape = s.shape === 'circle' || s.shape === 'oval' ? s.shape : null;
      const covers = !shape && s.x <= 0.005 && s.y <= 0.005 && s.w >= 0.99 && s.h >= 0.99;
      rects.set(id, covers ? full : { x: s.x * W, y: s.y * H2, w: s.w * W, h: s.h * H2, pip: s.w * s.h < 0.2 && s.w < 0.5, shape });
    });
    return rects;
  }

  switch (layout) {
    // ---- modo vertical (9:16) ----
    case 'auto':
    case 'vfill':
      if (layout === 'auto' && ids.length > 1) return computeLayout(ids.length === 2 ? 'vstack' : 'vlead', items, W, H, opts);
      rects.set(mainId, full);
      break;
    case 'vstack': {
      const list = ids.slice(0, 4);
      const gg = H * 0.004;
      const hh = (band.y1 - band.y - gg * (list.length - 1)) / list.length;
      list.forEach((id, i) => rects.set(id, { x: 0, y: band.y + i * (hh + gg), w: W, h: hh, full: true }));
      break;
    }
    case 'vlead': {
      if (!others.length) {
        rects.set(mainId, full);
        break;
      }
      const mh = Math.min(H * 0.6, (band.y1 - band.y) * 0.64);
      rects.set(mainId, { x: 0, y: band.y, w: W, h: mh, full: true });
      const rest = others.slice(0, 3);
      const gg = W * 0.02;
      const tw = (W - gg * (rest.length + 1)) / rest.length;
      const free = band.y1 - band.y - mh - gg * 2;
      const th = Math.min(tw * 1.1, free);
      rest.forEach((id, i) => rects.set(id, { x: gg + i * (tw + gg), y: band.y + mh + gg + (free - th) / 2, w: tw, h: th }));
      break;
    }
    case 'vfit':
      return gridRects(ids, area, g);
    case 'solo':
      rects.set(mainId, full);
      break;
    case 'grid':
      return gridRects(ids, area, g);
    case 'split': {
      const two = [mainId, ...others].slice(0, 2);
      if (two.length === 1) return gridRects(two, area, g);
      const half = { ...area, w: (area.w - g) / 2 };
      rects.set(two[0], { ...half });
      rects.set(two[1], { ...half, x: area.x + half.w + g });
      // demais ficam ocultos
      break;
    }
    case 'leader': {
      if (!others.length) return gridRects([mainId], area, g);
      const mainH = (area.h - g) * 0.76;
      rects.set(mainId, fitAspect({ x: area.x, y: area.y, w: area.w, h: mainH }));
      const strip = { x: area.x, y: area.y + mainH + g, w: area.w, h: area.h - mainH - g };
      const tw = Math.min(strip.h * (16 / 9), (strip.w - g * (others.length - 1)) / others.length);
      const th = tw / (16 / 9);
      const rowW = others.length * tw + (others.length - 1) * g;
      let x = strip.x + (strip.w - rowW) / 2;
      for (const id of others) {
        rects.set(id, { x, y: strip.y + (strip.h - th) / 2, w: tw, h: th });
        x += tw + g;
      }
      break;
    }
    case 'sidebar': {
      if (!others.length) return gridRects([mainId], area, g);
      const colW = Math.min(area.w * 0.24, ((area.h - g * (others.length - 1)) / others.length) * (16 / 9));
      const mainArea = { x: area.x, y: area.y, w: area.w - colW - g, h: area.h };
      const mainRect = fitAspect(mainArea);
      rects.set(mainId, mainRect);
      const th = colW / (16 / 9);
      const colH = others.length * th + (others.length - 1) * g;
      let y = area.y + (area.h - colH) / 2;
      const x = mainRect.x + mainRect.w + g;
      for (const id of others) {
        rects.set(id, { x, y, w: colW, h: th });
        y += th + g;
      }
      break;
    }
    case 'four': {
      // Quatro colunas ocupam toda a área útil; o vídeo é recortado em "cover"
      // dentro de cada coluna, como um painel de jornal com quatro entrevistados.
      const list = ids.slice(0, 4);
      const gg = H * 0.007;
      const cw = (area.w - gg * Math.max(0, list.length - 1)) / list.length;
      list.forEach((id, i) => rects.set(id, { x: area.x + i * (cw + gg), y: area.y, w: cw, h: area.h }));
      break;
    }
    case 'pip': {
      rects.set(mainId, full);
      const tw = W * 0.22;
      const th = tw / (16 / 9);
      let x = W - Math.max(m, rr) - tw;
      const py = (bb ? H - bb - g : H - bottom - m) - th; // miniaturas sobem para cima do banner
      for (const id of others.slice(0, 3)) {
        rects.set(id, { x, y: py, w: tw, h: th, pip: true });
        x -= tw + g;
      }
      break;
    }
    default:
      return gridRects(ids, area, g);
  }
  return rects;
}

// ---------- Compositor ----------
const mkCanvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
export class Compositor {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.sources = new Map(); // id -> { id, kind, label, el, camOff }
    // Ãšltimo quadro bom por fonte de mÃ­dia: durante um seek o <video> fica sem `readyState`,
    // e o desenho de iniciais piscava. Guardamos um frame recente para segurar a imagem.
    this._frameCache = new Map(); // id -> canvas
    this._frameCacheAt = new Map(); // id -> performance.now()
    this._blurCache = new Map(); // low-res blurred background cache
    this._textCache = new Map(); // truncated text cache
    this._textWidthCache = new Map(); // measured text width cache
    this._tagSpriteCache = new Map(); // rendered name tag sprite cache
    this._bgCache = null; // static background image cached at output size
    this.liteRender = false; // adaptive: drop cosmetic shadows when frame is over budget
    this._slowFrames = 0;
    this._fastFrames = 0;
    this.stage = []; // ids
    // Cenas livres (estilo OBS/vMix): slots desenhados por cena, no lugar do layout automático.
    this.freeScene = false;
    this.sceneSlots = []; // { x, y, w, h } normalizados (0..1)
    this.sceneIds = []; // ids na ordem dos slots (fontes ou 'scene:<id>')
    this.sceneKeys = []; // chave única por instância (permite duplicar fontes na mesma cena)
    this.sceneBg = null; // fundo próprio da cena ({ type: 'image'|'color'|'gradient', value })
    this.noShadowIds = new Set(); // fontes com sombra desligada na cena atual
    this.getNestedScene = null; // (sceneId) => payload de cena aninhada
    this.isNested = false;
    this._nestedCache = null;
    this._ancestors = null;
    this._depth = 0;
    this._renderId = 0;
    this.layout = 'grid';
    this.brand = { ...DEFAULT_BRAND };
    this.images = new Map(); // url -> HTMLImageElement
    this.bgGifs = new Map(); // url -> player de GIF animado (ImageDecoder)
    this.bgVideos = new Map(); // sourceId -> HTMLVideoElement dedicado (mudo/loop) para fundo em vÃ­deo
    this.anim = new Map(); // id -> { x,y,w,h,a }
    this.banner = null; // { title, subtitle, t0, hiding, t1 }
    this.ticker = null; // { text, offset }
    this.solo = null; // id exibido sozinho em tela cheia
    // Mesa de corte: fonte no ar em tela cheia, acima do palco/solo (nÃ£o precisa estar no palco)
    this.take = null;
    this.snap = false; // prÃ³ximo quadro vai direto Ã s posiÃ§Ãµes finais (corte seco, sem animaÃ§Ã£o)
    this.cutSeq = 0; // muda a cada transiÃ§Ã£o: as visÃµes derivadas (retorno, vertical) tambÃ©m cortam seco
    this.fade = null; // { from: Compositor da cena anterior, t0, ms, manual, p } dissolve em andamento
    this.keepLayer = false; // guarda a camada de imagens de cada quadro (usado pela cena anterior durante o dissolve)
    this.ftb = null; // { on, t0, ms } fade to black (FTB) da mesa de corte
    this.safe = false; // cena segura: cobre o programa com a marca (emergÃªncia, nÃ£o altera o take)
    this.replayWipe = null; // { t0, ms, kind } transiÃ§Ã£o de replay desenhada no PGM (nÃ£o sÃ³ no console)
    this._stingerSlots = {
      scene: { cfg: null, el: null, matteEl: null, ready: false, gen: 0, waitTimer: 0 },
      replay: { cfg: null, el: null, matteEl: null, ready: false, gen: 0, waitTimer: 0 },
      preview: { cfg: null, el: null, matteEl: null, ready: false, gen: 0, waitTimer: 0 },
    };
    this.activeStingers = { scene: null, replay: null, preview: null };
    this._lumaMasks = new Map();
    this.libras = null; // intérprete virtual de Libras Automática { active, ready, sourceCanvas, pos, size, bgMode }
    this._librasKeyCvs = null;
    this._librasKeyAt = 0;
    this.varOverlay = null; // { on, lines, stamp } linhas/carimbo do VAR no PGM
    this.cc = null; // legenda ao vivo { show, text, partial, t, style } (objeto compartilhado com o estÃºdio)
    this.pip = null; // picture-in-picture (ex.: intÃ©rprete de Libras) { id, pos, size, aspect, border }
    this.hover = null; // id destacado durante o arrasto
    this.social = { featured: null, feed: [], opts: { pos: 'bottom', feedOn: false, feedMax: 5, feedTtl: 20, avatars: true } }; // chat de redes sociais no ar
    this.socialImgs = new Map();
    this._socialH = 0; // altura do social no quadro anterior (usada quando ele Ã© desenhado acima do DSK)
    this.wg = new WidgetLayer(); // widgets no ar: QR, enquete, placar
    this.widgetTarget = 'pgm'; // pgm | pvw: permite tela cheia sÃ³ na prÃ©via ou sÃ³ no programa
    this._order = [];
    this.last = performance.now();
    // celulares e webviews mÃ³veis nÃ£o suportam Gaussian blur pesado (shadowBlur em 1080p a 30fps)
    this.lowPower = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile|Silk|CastDeckAndroid/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));
    this.setSize(1280, 720);
  }

  setSize(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.W = w;
    this.H = h;
    this._bgCache = null;
  }

  image(url) {
    if (!url) return null;
    let img = this.images.get(url);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      img.src = url;
      this.images.set(url, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  // Static background: cover is calculated once per output size and then only
  // one drawImage(canvas) happens per frame.
  staticBackground(img) {
    const key = img.currentSrc || img.src;
    if (this._bgCache?.key === key && this._bgCache.canvas.width === this.W && this._bgCache.canvas.height === this.H) {
      return this._bgCache.canvas;
    }
    const c = mkCanvas(this.W, this.H);
    const g = c.getContext('2d', { alpha: false });
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (sw > 0 && sh > 0) {
      const sc = Math.max(this.W / sw, this.H / sh);
      const cw = Math.min(sw, this.W / sc);
      const ch = Math.min(sh, this.H / sc);
      g.drawImage(img, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, this.W, this.H);
    }
    this._bgCache = { key, canvas: c };
    return c;
  }

  setBrand(brand) {
    this.brand = {
      ...DEFAULT_BRAND,
      ...brand,
      overlayLayers: { ...DEFAULT_BRAND.overlayLayers, ...(brand?.overlayLayers || {}) },
    };
    const bgUrl = this.brand.background?.type === 'image' ? this.brand.background.value : '';
    for (const [url, g] of this.bgGifs) {
      if (url === bgUrl) continue;
      for (const frame of g.frames) { try { frame.close(); } catch { } }
      this.bgGifs.delete(url);
    }
  }

  // GIF animado: o Chromium nÃ£o avanÃ§a o quadro ao desenhar um <img> de GIF em canvas.
  // Decodificamos os quadros com ImageDecoder e desenhamos o quadro atual pelo relÃ³gio.
  bgGif(url) {
    if (!url) return null;
    if (!/\.gif(?:[?#]|$)/i.test(url) && !/^data:image\/gif/i.test(url)) return null;
    let g = this.bgGifs.get(url);
    if (!g) {
      g = { url, frames: [], times: [], total: 0, started: 0, ready: false, failed: false };
      this.bgGifs.set(url, g);
      this._loadBgGif(g);
    }
    return g.ready ? g : null;
  }

  async _loadBgGif(g) {
    if (typeof ImageDecoder === 'undefined') {
      g.failed = true;
      return;
    }
    let dec;
    try {
      const blob = await (await fetch(g.url)).blob();
      dec = new ImageDecoder({ data: blob.stream(), type: blob.type || 'image/gif' });
      await dec.completed;
      const count = Math.min(Number(dec.tracks.selectedTrack?.frameCount) || 0, 180);
      let pixels = 0;
      for (let i = 0; i < count; i++) {
        const { image } = await dec.decode({ frameIndex: i, completeFramesOnly: true });
        const w = image.displayWidth || image.codedWidth;
        const h = image.displayHeight || image.codedHeight;
        pixels += w * h;
        if (i > 0 && pixels > 30_000_000) {
          image.close();
          break;
        }
        const bitmap = await createImageBitmap(image);
        const duration = Number(image.duration);
        image.close();
        g.frames.push(bitmap);
        g.times.push((g.times[g.times.length - 1] || 0) + Math.max(20, duration > 0 ? duration / 1000 : 100));
      }
      if (!g.frames.length) throw new Error('GIF sem quadros');
      g.total = g.times[g.times.length - 1];
      g.started = performance.now();
      g.ready = true;
    } catch (e) {
      g.failed = true;
      console.warn('[compositor] GIF de fundo nÃ£o pÃ´de ser animado:', e?.message || e);
    } finally {
      try { dec?.close(); } catch { }
    }
  }

  gifFrame(g) {
    if (!g?.ready || !g.total) return null;
    const t = (performance.now() - g.started) % g.total;
    let i = 0;
    while (i < g.times.length - 1 && t >= g.times[i]) i++;
    return g.frames[i] || null;
  }

  // O vÃ­deo de fundo usa um elemento prÃ³prio, mudo e em loop, para nÃ£o interferir no player da playlist.
  bgVideo(id) {
    const s = this.sources.get(id);
    const src = s?.url || s?.el?.currentSrc || s?.el?.src;
    if (!src) return null;
    let v = this.bgVideos.get(id);
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.preload = 'auto';
      if (!/^blob:/i.test(src)) v.crossOrigin = 'anonymous';
      v.src = src;
      v.play().catch(() => { });
      this.bgVideos.set(id, v);
    } else if (v.paused) {
      v.play().catch(() => { });
    }
    return v.readyState >= 2 && v.videoWidth ? v : null;
  }

  upsertSource(id, patch) {
    const s = this.sources.get(id) || { id, kind: 'camera', label: '', el: null, camOff: false };
    const prevEl = s.el;
    Object.assign(s, patch);
    // Trocou o elemento (outro vÃ­deo na mesma fonte): o cache antigo nÃ£o pode aparecer no seek.
    if (patch.el && patch.el !== prevEl) {
      this._frameCache.delete(id);
      this._frameCacheAt.delete(id);
    }
    this.sources.set(id, s);
  }

  removeSource(id) {
    const v = this.bgVideos.get(id);
    if (v) {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch { }
      this.bgVideos.delete(id);
    }
    this.sources.delete(id);
    this.stage = this.stage.filter((x) => x !== id);
    this._frameCache.delete(id);
    this._frameCacheAt.delete(id);
    for (const key of [...this._blurCache.keys()]) {
      if (key.startsWith(`${id}|`) || key.startsWith(`pip:${id}|`) || key.startsWith(`v:${id}|`) || key.startsWith(`vcache:${id}|`)) this._blurCache.delete(key);
    }
  }

  setStage(ids) {
    this.stage = ids.filter((id) => this.sources.has(id));
  }

  // Aplica uma cena livre (composição de slots). Chama ANTES de trocar o stage: congela o
  // quadro atual e funde na nova composição (como o vMix).
  // animate = true: usa o mesmo movimento suave exponencial do Palco (sem cortar/resetar snap).
  setSceneFree(slots, ids, { kind = 'cut', ms = 500, keys = [], animate = false } = {}) {
    if (!animate) this.transition(kind, ms);
    this.freeScene = true;
    const rawSlots = slots || [];
    const rawIds = ids || [];
    const outSlots = [];
    const outIds = [];
    const outKeys = [];
    for (let i = 0; i < rawIds.length; i++) {
      const id = rawIds[i];
      if (!id) continue;
      if (!this.sources.has(id) && !String(id).startsWith('scene:')) continue;
      const s = rawSlots[i] || { x: 0, y: 0, w: 1, h: 1 };
      const slotObj = { x: +s.x || 0, y: +s.y || 0, w: +s.w || 1, h: +s.h || 1 };
      if (s.shadow === false) slotObj.shadow = false;
      if (s.shape === 'circle' || s.shape === 'oval') slotObj.shape = s.shape;
      if (s.crop && (s.crop.l || s.crop.r || s.crop.t || s.crop.b)) {
        slotObj.crop = { l: +s.crop.l || 0, r: +s.crop.r || 0, t: +s.crop.t || 0, b: +s.crop.b || 0 };
      }
      outSlots.push(slotObj);
      outIds.push(id);
      outKeys.push(keys[i] || `${id}#${i}`);
    }
    this.sceneSlots = outSlots;
    this.sceneIds = outIds;
    this.sceneKeys = outKeys;
  }
  setNoShadowIds(list) {
    this.noShadowIds = new Set(Array.isArray(list) ? list.filter(Boolean) : []);
  }
  clearScene() {
    this.freeScene = false;
    this.sceneSlots = [];
    this.sceneIds = [];
    this.sceneKeys = [];
    this.sceneBg = null;
    this.noShadowIds.clear();
  }

  hasRenderSource(id) {
    if (!id) return false;
    if (String(id).startsWith('scene:')) return !!this.getNestedScene?.(String(id).slice(6));
    return this.sources.has(id);
  }

  getRenderSource(id, ancestors = null, depth = 0) {
    if (!id) return null;
    const str = String(id);
    if (!str.startsWith('scene:')) return this.sources.get(id) || null;
    const sceneId = str.slice(6);
    if (depth >= 6 || !this.getNestedScene) return null;
    if (ancestors && ancestors.has(sceneId)) return null;
    const sc = this.getNestedScene(sceneId);
    if (!sc) return null;
    const cache = this._nestedCache || (this._nestedCache = new Map());
    let entry = cache.get(sceneId);
    if (!entry) {
      const canvas = document.createElement('canvas');
      const nc = new Compositor(canvas);
      nc.isNested = true;
      nc.setSize(this.W || 1280, this.H || 720);
      entry = { canvas, comp: nc, lastFrame: -1 };
      cache.set(sceneId, entry);
    }
    if (entry.lastFrame !== this._renderId) {
      entry.lastFrame = this._renderId;
      const nc = entry.comp;
      // No vertical 9:16, renderiza a cena aninhada em 16:9 para não esticar os slots internos.
      const nw = this.vertical ? Math.max(640, this.W) : this.W;
      const nh = this.vertical ? Math.round((nw * 9) / 16) : this.H;
      if (nc.W !== nw || nc.H !== nh) nc.setSize(nw, nh);
      nc.vertical = false;
      nc.sources = this.sources;
      nc.images = this.images;
      nc.socialImgs = this.socialImgs;
      nc.brand = this.brand;
      nc.vfx = this.vfx;
      nc.getNestedScene = this.getNestedScene;
      nc.layout = sc.layout || 'grid';
      nc.stage = Array.isArray(sc.stage) ? sc.stage : [];
      nc.solo = sc.solo || null;
      nc.take = null;
      nc.freeScene = !!sc.freeScene;
      nc.sceneSlots = sc.freeScene ? (sc.sceneSlots || []) : [];
      nc.sceneIds = sc.freeScene ? (sc.sceneIds || []) : [];
      nc.sceneKeys = sc.freeScene ? (sc.sceneKeys || []) : [];
      nc.sceneBg = sc.sceneBg && sc.sceneBg.type ? { ...sc.sceneBg } : null;
      nc.noShadowIds = new Set(sc.noShadowIds || []);
      nc.snap = true;
      const nextAnc = new Set(ancestors || []);
      nextAnc.add(sceneId);
      nc._ancestors = nextAnc;
      nc._depth = depth + 1;
      nc.render();
    }
    return { id: str, kind: 'scene', label: sc.name || 'Cena', el: entry.canvas, camOff: false, nestedSceneId: sceneId };
  }

  // Troca de cena da mesa de corte. 'cut' = seco; 'mix' = dissolve de `ms`; 'manual' = dissolve guiado pela T-bar
  // (setMix). Chame ANTES de trocar take/stage: a cena atual Ã© copiada para um segundo compositor que continua
  // Stinger customizável entre cenas (vídeo WebM/MOV com transparência ou PNG/GIF animado)
  // cfg: { url, cutMs, volume, kind: 'video'|'image', durationMs }
  get _stingerEl() { return this._stingerSlots?.scene?.el || null; }
  set _stingerEl(v) { if (this._stingerSlots?.scene) this._stingerSlots.scene.el = v; }
  get _stingerCfg() { return this._stingerSlots?.scene?.cfg || null; }
  set _stingerCfg(v) { if (this._stingerSlots?.scene) this._stingerSlots.scene.cfg = v; }
  get customStinger() { return this.activeStingers?.scene || null; }
  set customStinger(v) { if (this.activeStingers) this.activeStingers.scene = v; }

  _normStingerCfg(cfg) {
    if (!cfg?.url) return null;
    const matteIn = cfg.matte && typeof cfg.matte === 'object' ? cfg.matte : {};
    const matteMode = ['none', 'side_by_side', 'stacked', 'separate'].includes(matteIn.mode) ? matteIn.mode : 'none';
    const matteType = matteIn.type === 'luma' ? 'luma' : 'alpha';
    const cutMode = cfg.cutMode === 'frame' ? 'frame' : 'time';
    const fps = Math.max(1, Math.min(120, Number(cfg.fps) || Number(cfg.meta?.fps) || 30));
    const cutFrame = Math.max(0, Math.round(Number(cfg.cutFrame) || 0));
    const rawCutMs = cutMode === 'frame'
      ? Math.round((cutFrame / fps) * 1000)
      : (Number(cfg.cutMs) || 350);
    const cutMs = Math.max(0, Math.min(8000, rawCutMs));
    const durationMs = Math.max(cutMs + 100, Math.min(10000, Number(cfg.durationMs) || 900));
    return {
      url: String(cfg.url),
      name: String(cfg.name || ''),
      kind: cfg.kind === 'image' ? 'image' : 'video',
      enabled: cfg.enabled !== false,
      cutMode,
      cutMs,
      cutFrame,
      fps,
      durationMs,
      volume: Math.max(0, Math.min(1, Number(cfg.volume ?? 0.8))),
      audioFadeStyle: ['cut', 'fade_out_in', 'crossfade'].includes(cfg.audioFadeStyle) ? cfg.audioFadeStyle : 'fade_out_in',
      matte: {
        mode: matteMode,
        type: matteType,
        url: matteMode === 'separate' ? String(matteIn.url || '') : '',
        name: matteMode === 'separate' ? String(matteIn.name || '') : '',
        invert: !!matteIn.invert,
      },
      matteTransition: !!cfg.matteTransition,
      meta: cfg.meta && typeof cfg.meta === 'object' ? { ...cfg.meta } : null,
    };
  }

  _disposeMediaEl(el) {
    if (!el) return;
    if (el.pause) {
      try {
        el.pause();
        el.removeAttribute?.('src');
        el.load?.();
      } catch { }
    }
  }

  _makeStingerEl(url, kind, { muted = false, volume = 0.8 } = {}) {
    if (kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = url;
      return img;
    }
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.playsInline = true;
    v.preload = 'auto';
    v.muted = !!muted;
    v.volume = Math.max(0, Math.min(1, volume));
    v.src = url;
    try { v.load?.(); } catch { }
    return v;
  }

  _ensureSlot(slot = 'scene') {
    const key = slot === 'replay' || slot === 'preview' ? slot : 'scene';
    this._stingerSlots ||= {
      scene: { cfg: null, el: null, matteEl: null, ready: false, gen: 0, waitTimer: 0 },
      replay: { cfg: null, el: null, matteEl: null, ready: false, gen: 0, waitTimer: 0 },
      preview: { cfg: null, el: null, matteEl: null, ready: false, gen: 0, waitTimer: 0 },
    };
    this.activeStingers ||= { scene: null, replay: null, preview: null };
    return { key, slotObj: this._stingerSlots[key] };
  }

  setCustomStinger(cfg, slot = 'scene') {
    const { key, slotObj } = this._ensureSlot(slot);
    if (!cfg?.url) {
      this.cancelStinger(key);
      this._disposeMediaEl(slotObj.el);
      this._disposeMediaEl(slotObj.matteEl);
      slotObj.cfg = null;
      slotObj.el = null;
      slotObj.matteEl = null;
      slotObj.ready = false;
      return;
    }
    const nextCfg = this._normStingerCfg(cfg);
    if (!nextCfg) return;
    const reuseMain = slotObj.el && slotObj.cfg?.url === nextCfg.url && slotObj.cfg?.kind === nextCfg.kind;
    if (reuseMain) {
      if (slotObj.el.tagName === 'VIDEO') slotObj.el.volume = nextCfg.volume;
    } else {
      this._disposeMediaEl(slotObj.el);
      const el = this._makeStingerEl(nextCfg.url, nextCfg.kind, { muted: false, volume: nextCfg.volume });
      slotObj.ready = false;
      const markReady = () => { slotObj.ready = true; };
      if (el.tagName === 'VIDEO') {
        el.addEventListener('canplay', markReady, { once: true });
        el.addEventListener('loadeddata', markReady, { once: true });
      } else {
        el.addEventListener('load', markReady, { once: true });
        if (el.complete && el.naturalWidth > 0) slotObj.ready = true;
      }
      slotObj.el = el;
    }

    const wantMatte = nextCfg.matte.mode === 'separate' && !!nextCfg.matte.url;
    const matteKind = /\.(png|gif|webp)(\?|$)/i.test(nextCfg.matte.url) ? 'image' : 'video';
    if (!wantMatte) {
      this._disposeMediaEl(slotObj.matteEl);
      slotObj.matteEl = null;
    } else if (!slotObj.matteEl || slotObj._matteUrl !== nextCfg.matte.url || slotObj._matteKind !== matteKind) {
      this._disposeMediaEl(slotObj.matteEl);
      slotObj.matteEl = this._makeStingerEl(nextCfg.matte.url, matteKind, { muted: true, volume: 0 });
      slotObj._matteUrl = nextCfg.matte.url;
      slotObj._matteKind = matteKind;
    }
    slotObj.cfg = nextCfg;
  }

  cancelStinger(slot = 'scene') {
    const { key, slotObj } = this._ensureSlot(slot);
    slotObj.gen++;
    if (slotObj.waitTimer) { clearTimeout(slotObj.waitTimer); slotObj.waitTimer = 0; }
    const active = this.activeStingers[key];
    if (active?.el?.tagName === 'VIDEO') try { active.el.pause(); } catch { }
    if (active?.matteEl?.tagName === 'VIDEO') try { active.matteEl.pause(); } catch { }
    this.activeStingers[key] = null;
  }

  triggerCustomStinger(onCut, overrideCfg = null, options = {}) {
    const { key, slotObj } = this._ensureSlot(options.slot || 'scene');
    // Política de duplo trigger: conclui o corte pendente antes de iniciar o próximo
    const prev = this.activeStingers[key];
    if (prev) {
      if (!prev.cutDone) {
        prev.cutDone = true;
        try { prev.onCut?.(); } catch { }
      }
      if (prev.el?.tagName === 'VIDEO') try { prev.el.pause(); } catch { }
      if (prev.matteEl?.tagName === 'VIDEO') try { prev.matteEl.pause(); } catch { }
      this.activeStingers[key] = null;
    }
    if (slotObj.waitTimer) { clearTimeout(slotObj.waitTimer); slotObj.waitTimer = 0; }

    const cfg = overrideCfg?.url ? this._normStingerCfg(overrideCfg) : slotObj.cfg;
    if (!cfg?.url) { onCut?.(); return false; }
    if (overrideCfg?.url) {
      const changed = !slotObj.cfg
        || slotObj.cfg.url !== cfg.url
        || slotObj.cfg.kind !== cfg.kind
        || slotObj.cfg.matte?.url !== cfg.matte?.url
        || slotObj.cfg.matte?.mode !== cfg.matte?.mode;
      if (changed) this.setCustomStinger(cfg, key);
    }

    const el = slotObj.el;
    const matteEl = slotObj.matteEl;
    const gen = ++slotObj.gen;
    const isVideo = el && el.tagName === 'VIDEO';
    const isReady = () => (isVideo ? el.readyState >= 2 : (el && el.complete && el.naturalWidth > 0));

    const startPlayback = () => {
      if (gen !== slotObj.gen) return;
      const state = {
        slot: key,
        gen,
        t0: performance.now(),
        cutMs: cfg.cutMs,
        durMs: cfg.durationMs,
        cutDone: false,
        onCut,
        onEnd: options.onEnd || null,
        el,
        matteEl,
        kind: cfg.kind,
        matte: cfg.matte,
        audioFadeStyle: cfg.audioFadeStyle,
      };
      this.activeStingers[key] = state;
      options.onState?.('start', state);
      if (isVideo) {
        try {
          el.currentTime = 0;
          el.volume = cfg.volume;
          el.play().catch(() => { });
        } catch { }
      }
      if (matteEl && matteEl.tagName === 'VIDEO') {
        try {
          matteEl.muted = true;
          matteEl.currentTime = 0;
          matteEl.play().catch(() => { });
        } catch { }
      }
    };

    if (isVideo && !isReady()) {
      let settled = false;
      const onReady = () => {
        if (settled) return;
        settled = true;
        if (slotObj.waitTimer) { clearTimeout(slotObj.waitTimer); slotObj.waitTimer = 0; }
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('loadeddata', onReady);
        startPlayback();
      };
      el.addEventListener('canplay', onReady, { once: true });
      el.addEventListener('loadeddata', onReady, { once: true });
      slotObj.waitTimer = setTimeout(() => {
        if (settled || gen !== slotObj.gen) return;
        settled = true;
        slotObj.waitTimer = 0;
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('loadeddata', onReady);
        if (typeof options.onFallback === 'function') {
          options.onFallback(onCut);
        } else {
          try { onCut?.(); } catch { }
        }
      }, 400);
      return { cancel: () => this.cancelStinger(key) };
    }

    startPlayback();
    return { cancel: () => this.cancelStinger(key) };
  }

  _drawStingerFrame(ctx, s, now, { readOnly = false } = {}) {
    const el = s?.el;
    if (!el) return;
    const W = this.W;
    const H = this.H;
    const isVideo = el.tagName === 'VIDEO';
    const ready = isVideo ? el.readyState >= 2 : (el.complete && el.naturalWidth > 0);
    const wallElapsed = now - s.t0;
    const vidElapsed = (isVideo && !el.paused && ready && Number.isFinite(el.currentTime) && el.currentTime > 0)
      ? el.currentTime * 1000
      : null;
    const elapsed = vidElapsed !== null ? vidElapsed : wallElapsed;

    if (!readOnly) {
      if (!s.cutDone && elapsed >= s.cutMs) {
        if (ready || wallElapsed >= s.cutMs + 250) {
          s.cutDone = true;
          try { s.onCut?.(); } catch { }
        }
      }
      if (elapsed >= s.durMs || wallElapsed >= s.durMs + 1500) {
        if (!s.cutDone) {
          s.cutDone = true;
          try { s.onCut?.(); } catch { }
        }
        if (isVideo) try { el.pause(); } catch { }
        if (s.matteEl?.tagName === 'VIDEO') try { s.matteEl.pause(); } catch { }
        this.activeStingers[s.slot] = null;
        try { s.onEnd?.(); } catch { }
        return;
      }
      if (isVideo && s.matteEl?.tagName === 'VIDEO' && !s.matteEl.paused) {
        try {
          if (Math.abs((s.matteEl.currentTime || 0) - (el.currentTime || 0)) > 0.04) {
            s.matteEl.currentTime = el.currentTime;
          }
        } catch { }
      }
    }

    if (!ready) return;
    const sw = isVideo ? el.videoWidth : el.naturalWidth;
    const sh = isVideo ? el.videoHeight : el.naturalHeight;
    if (!(sw > 0 && sh > 0)) return;

    const matte = s.matte || { mode: 'none' };
    ctx.save();
    if (s.kind === 'image') {
      const p = elapsed < s.cutMs
        ? elapsed / Math.max(1, s.cutMs)
        : 1 - (elapsed - s.cutMs) / Math.max(1, s.durMs - s.cutMs);
      ctx.globalAlpha = Math.max(0, Math.min(1, p * 1.4));
    }

    if (matte.mode === 'none' || (matte.mode === 'separate' && !s.matteEl)) {
      try { ctx.drawImage(el, 0, 0, W, H); } catch { }
      ctx.restore();
      return;
    }

    let fx = 0, fy = 0, fw = sw, fh = sh;
    let mx = 0, my = 0, mw = sw, mh = sh;
    let mEl = el;
    if (matte.mode === 'side_by_side') {
      fw = Math.floor(sw / 2); mx = fw; mw = sw - fw;
    } else if (matte.mode === 'stacked') {
      fh = Math.floor(sh / 2); my = fh; mh = sh - fh;
    } else if (matte.mode === 'separate') {
      mEl = s.matteEl;
      const mIsVid = mEl.tagName === 'VIDEO';
      const mReady = mIsVid ? mEl.readyState >= 2 : (mEl.complete && mEl.naturalWidth > 0);
      if (!mReady) {
        try { ctx.drawImage(el, 0, 0, W, H); } catch { }
        ctx.restore();
        return;
      }
      mw = mIsVid ? mEl.videoWidth : mEl.naturalWidth;
      mh = mIsVid ? mEl.videoHeight : mEl.naturalHeight;
    }

    const tmp = this._stgTmp || (this._stgTmp = document.createElement('canvas'));
    if (tmp.width !== W || tmp.height !== H) { tmp.width = W; tmp.height = H; }
    const tctx = tmp.getContext('2d');
    tctx.clearRect(0, 0, W, H);
    tctx.globalCompositeOperation = 'source-over';
    try { tctx.drawImage(el, fx, fy, fw, fh, 0, 0, W, H); } catch { }

    if (matte.type === 'luma') {
      const cap = this.lowPower ? 480 : 640;
      const sc = Math.min(1, cap / Math.max(W, H));
      const lw = Math.max(16, Math.round(W * sc));
      const lh = Math.max(16, Math.round(H * sc));
      if (!this._matteWork || this._matteWork.width !== lw || this._matteWork.height !== lh) {
        this._matteWork = document.createElement('canvas');
        this._matteWork.width = lw;
        this._matteWork.height = lh;
        this._matteCtx = this._matteWork.getContext('2d', { willReadFrequently: true });
      }
      const mctx = this._matteCtx;
      mctx.clearRect(0, 0, lw, lh);
      try { mctx.drawImage(mEl, mx, my, mw, mh, 0, 0, lw, lh); } catch { }
      const img = mctx.getImageData(0, 0, lw, lh);
      const d = img.data;
      const inv = !!matte.invert;
      for (let i = 0; i < d.length; i += 4) {
        const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
        d[i + 3] = inv ? 255 - lum : lum;
      }
      mctx.putImageData(img, 0, 0);
      tctx.globalCompositeOperation = 'destination-in';
      tctx.drawImage(this._matteWork, 0, 0, W, H);
    } else {
      tctx.globalCompositeOperation = matte.invert ? 'destination-out' : 'destination-in';
      try { tctx.drawImage(mEl, mx, my, mw, mh, 0, 0, W, H); } catch { }
    }
    tctx.globalCompositeOperation = 'source-over';
    try { ctx.drawImage(tmp, 0, 0, W, H); } catch { }
    ctx.restore();
  }

  drawCustomStinger(now, slot = null) {
    if (slot) {
      const s = this.activeStingers?.[slot];
      if (s) this._drawStingerFrame(this.ctx, s, now);
      return;
    }
    for (const key of ['scene', 'replay', 'preview']) {
      const s = this.activeStingers?.[key];
      if (s) this._drawStingerFrame(this.ctx, s, now);
    }
  }

  _getLumaMask(name, mw, mh) {
    const key = name + ':' + mw + 'x' + mh;
    const hit = this._lumaMasks.get(key);
    if (hit) return hit;
    const data = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) {
      const ny = (y / Math.max(1, mh - 1)) * 2 - 1;
      for (let x = 0; x < mw; x++) {
        const nx = (x / Math.max(1, mw - 1)) * 2 - 1;
        let v = 0;
        if (name === 'circle') v = Math.min(1, Math.hypot(nx, ny) / Math.SQRT2);
        else if (name === 'iris') v = Math.min(1, Math.max(Math.abs(nx), Math.abs(ny)));
        else if (name === 'bars-h') v = x / Math.max(1, mw - 1);
        else if (name === 'bars-v') v = y / Math.max(1, mh - 1);
        else if (name === 'diagonal') v = (x / Math.max(1, mw - 1) + y / Math.max(1, mh - 1)) * 0.5;
        else if (name === 'blinds') v = ((x / Math.max(1, mw - 1)) * 8) % 1;
        else if (name === 'clock') v = ((Math.atan2(ny, nx) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
        else v = Math.min(1, Math.hypot(nx, ny) / Math.SQRT2);
        data[y * mw + x] = Math.max(0, Math.min(255, Math.round(v * 255)));
      }
    }
    this._lumaMasks.set(key, data);
    if (this._lumaMasks.size > 16) this._lumaMasks.delete(this._lumaMasks.keys().next().value);
    return data;
  }

  _drawTransition(f, e) {
    const { ctx, W, H } = this;
    const fv = f.from;
    const kind = f.kind || 'mix';
    const opts = f.opts || {};

    if (kind === 'swipe') {
      const bCv = this._transB || (this._transB = document.createElement('canvas'));
      if (bCv.width !== W || bCv.height !== H) { bCv.width = W; bCv.height = H; }
      bCv.getContext('2d').drawImage(this.canvas, 0, 0);
      ctx.drawImage(fv._layer, 0, 0, W, H);
      const dir = opts.dir || 'left';
      const dx = dir === 'left' ? W * (1 - e) : dir === 'right' ? -W * (1 - e) : 0;
      const dy = dir === 'up' ? H * (1 - e) : dir === 'down' ? -H * (1 - e) : 0;
      ctx.drawImage(bCv, dx, dy, W, H);
      return;
    }

    if (kind === 'slide') {
      const bCv = this._transB || (this._transB = document.createElement('canvas'));
      if (bCv.width !== W || bCv.height !== H) { bCv.width = W; bCv.height = H; }
      bCv.getContext('2d').drawImage(this.canvas, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const dir = opts.dir || 'left';
      const bx = dir === 'left' ? W * (1 - e) : dir === 'right' ? -W * (1 - e) : 0;
      const by = dir === 'up' ? H * (1 - e) : dir === 'down' ? -H * (1 - e) : 0;
      const ax = dir === 'left' ? -W * e : dir === 'right' ? W * e : 0;
      const ay = dir === 'up' ? -H * e : dir === 'down' ? H * e : 0;
      ctx.drawImage(fv._layer, ax, ay, W, H);
      ctx.drawImage(bCv, bx, by, W, H);
      return;
    }

    if (kind === 'color') {
      const col = /^#[0-9a-f]{3,8}$/i.test(String(opts.color || '')) ? opts.color : '#000000';
      if (e < 0.5) {
        ctx.drawImage(fv._layer, 0, 0, W, H);
        ctx.globalAlpha = Math.max(0, Math.min(1, e * 2));
      } else {
        ctx.globalAlpha = Math.max(0, Math.min(1, (1 - e) * 2));
      }
      ctx.fillStyle = col;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      return;
    }

    if (kind === 'luma') {
      const sc = Math.min(1, (this.lowPower ? 480 : 640) / Math.max(W, H));
      const mw = Math.max(16, Math.round(W * sc));
      const mh = Math.max(16, Math.round(H * sc));
      const mask = this._getLumaMask(opts.mask || 'circle', mw, mh);
      if (!this._lumaWorkCv || this._lumaWorkCv.width !== mw || this._lumaWorkCv.height !== mh) {
        this._lumaWorkCv = document.createElement('canvas');
        this._lumaWorkCv.width = mw;
        this._lumaWorkCv.height = mh;
        this._lumaWorkCtx = this._lumaWorkCv.getContext('2d');
        this._lumaImgData = this._lumaWorkCtx.createImageData(mw, mh);
      }
      const img = this._lumaImgData;
      const d = img.data;
      const soft = Math.max(0.01, Math.min(0.5, Number(opts.softness ?? 0.12)));
      const inv = !!opts.invert;
      const thr = e * (1 + soft);
      for (let i = 0; i < mask.length; i++) {
        const l = inv ? 1 - mask[i] / 255 : mask[i] / 255;
        const a = Math.max(0, Math.min(1, (thr - l) / soft));
        d[i * 4 + 3] = (a * 255) | 0;
      }
      this._lumaWorkCtx.putImageData(img, 0, 0);
      const tmp = this._transTmp || (this._transTmp = document.createElement('canvas'));
      if (tmp.width !== W || tmp.height !== H) { tmp.width = W; tmp.height = H; }
      const tctx = tmp.getContext('2d');
      tctx.clearRect(0, 0, W, H);
      tctx.globalCompositeOperation = 'source-over';
      tctx.drawImage(fv._layer, 0, 0, W, H);
      tctx.globalCompositeOperation = 'destination-out';
      tctx.drawImage(this._lumaWorkCv, 0, 0, W, H);
      tctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(tmp, 0, 0, W, H);
      return;
    }

    ctx.globalAlpha = 1 - e;
    ctx.drawImage(fv._layer, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  // renderizando ao vivo durante a transiÃ§Ã£o (como no vMix: as duas fontes se movem, nada fica congelado).
  // Logo, overlay, banners e widgets sÃ£o desenhados depois, entÃ£o nÃ£o piscam (como as camadas DSK do vMix).
  transition(kind = 'cut', ms = 500, opts = null) {
    this.snap = true;
    this.cutSeq++;
    const allowed = ['cut', 'mix', 'manual', 'swipe', 'slide', 'luma', 'color'];
    const k = allowed.includes(kind) ? kind : 'mix';
    if (k === 'manual' || (k !== 'cut' && ms > 0)) {
      this.fade = {
        from: this.fromView(),
        t0: performance.now(),
        ms: ms || 500,
        manual: k === 'manual',
        linear: false,
        p: 0,
        kind: k === 'manual' ? 'mix' : k,
        opts: opts && typeof opts === 'object' ? { ...opts } : null,
      };
    } else this.fade = null;
  }
  // T-bar: posiÃ§Ã£o 0..1 do dissolve manual
  setMix(p) {
    if (this.fade) this.fade.p = Math.max(0, Math.min(1, p));
  }
  // T-bar solta no meio do caminho: termina sozinho a partir de onde parou
  resumeMix(ms) {
    const f = this.fade;
    if (!f || !f.manual) return;
    f.manual = false;
    f.linear = true;
    f.ms = ms;
    f.t0 = performance.now() - f.p * ms;
  }
  endMix() {
    this.fade = null;
  }
  // 0..1 do dissolve em andamento (null = nenhum), para a T-bar acompanhar o AUTO
  mixProgress(now = performance.now()) {
    const f = this.fade;
    if (!f) return null;
    return f.manual ? f.p : Math.min(1, (now - f.t0) / f.ms);
  }
  // cÃ³pia da cena atual que segue viva durante o dissolve (sÃ³ a camada de imagens dela Ã© usada)
  fromView() {
    const fv = this._fv || (this._fv = new Compositor(document.createElement('canvas')));
    if (fv.W !== this.W || fv.H !== this.H) fv.setSize(this.W, this.H);
    fv.sources = this.sources;
    fv.images = this.images;
    fv.socialImgs = this.socialImgs;
    fv.keepLayer = true;
    fv._layerOnly = true;
    fv.layout = this.layout;
    fv.stage = [...this.stage];
    fv.solo = this.solo;
    fv.take = this.take;
    fv.fade = null;
    fv.ftb = null;
    fv.vertical = this.vertical;
    fv.freeScene = this.freeScene;
    fv.sceneSlots = this.sceneSlots.map((s) => ({ ...s }));
    fv.sceneIds = [...this.sceneIds];
    fv.sceneKeys = [...this.sceneKeys];
    fv.sceneBg = this.sceneBg ? { ...this.sceneBg } : null;
    fv.noShadowIds = new Set(this.noShadowIds);
    fv.getNestedScene = this.getNestedScene;
    // mesmas posiÃ§Ãµes e Ã¡reas reservadas: o 1Âº quadro do dissolve Ã© idÃªntico ao programa (sem salto)
    fv.anim = new Map([...this.anim].map(([k, a]) => [k, { ...a }]));
    fv._bz = this._bz;
    fv._wz = this._wz;
    fv.last = this.last;
    return fv;
  }
  // FTB: escurece o programa inteiro (grÃ¡ficos inclusive) e volta
  setBlack(on, ms = 700) {
    const cur = this.blackLevel();
    this.ftb = { on: !!on, ms, t0: performance.now() - (on ? cur : 1 - cur) * ms };
  }
  blackLevel(now = performance.now()) {
    const f = this.ftb;
    if (!f) return 0;
    const p = Math.min(1, (now - f.t0) / f.ms);
    return f.on ? p : 1 - p;
  }

  showBanner(b) {
    if (!b) return this.hideBanner();
    if (b.style === 'gt' && (b.document || b.gt)) return this.showGt({ ...b, document: b.document || b.gt });
    // Banner comum e GT Title ocupam o mesmo slot de GC (não sobrepor os dois!)
    this.gt = null;
    this.banner = { ...b, t0: performance.now(), hiding: false };
  }
  showGt(g) {
    if (!g?.document) return this.hideGt();
    this.gt = { ...g, t0: performance.now(), hiding: false };
    // GT e banner nativo ocupam o mesmo slot de GC.
    this.banner = null;
  }
  hideGt() {
    if (this.gt && !this.gt.hiding) {
      this.gt.hiding = true;
      this.gt.t1 = performance.now();
    }
  }
  hideBanner() {
    if (this.banner && !this.banner.hiding) {
      this.banner.hiding = true;
      this.banner.t1 = performance.now();
    }
    this.hideGt();
  }
  // ---- chat de redes sociais (Social Stream Ninja) ----
  setSocialOpts(o) {
    Object.assign(this.social.opts, o);
  }
  showFeatured(msg) {
    this.social.featured = msg ? { msg, t0: performance.now(), hiding: false } : null;
  }
  hideFeatured() {
    const f = this.social.featured;
    if (f && !f.hiding) {
      f.hiding = true;
      f.t1 = performance.now();
    }
  }
  pushFeed(msg) {
    const feed = this.social.feed;
    feed.push({ msg, t0: performance.now() });
    while (feed.length > 12) feed.shift();
  }
  clearFeed() {
    this.social.feed = [];
  }
  // imagens externas passam pelo proxy local (mesma origem) para nÃ£o "contaminar" o canvas
  socialImage(url) {
    if (!url) return null;
    const src = /^(data:|blob:|\/)/.test(url) ? url : `/api/img-proxy?u=${encodeURIComponent(url)}`;
    let e = this.socialImgs.get(src);
    if (!e) {
      const img = new Image();
      e = { img, ok: false, failed: false };
      img.onload = () => (e.ok = true);
      img.onerror = () => (e.failed = true);
      img.src = src;
      this.socialImgs.set(src, e);
      if (this.socialImgs.size > 400) this.socialImgs.delete(this.socialImgs.keys().next().value);
    }
    return e.ok ? e.img : null;
  }
  setTicker(text, opts = {}) {
    if (!text) this.ticker = null;
    else if (!this.ticker) this.ticker = { text, offset: 0, label: opts.label || '', speed: opts.speed || 0.09 };
    else Object.assign(this.ticker, { text, label: opts.label || '', speed: opts.speed || 0.09 }); // mantÃ©m a posiÃ§Ã£o da rolagem
  }

  // PIP (picture-in-picture) no canto: pensado para o intÃ©rprete de Libras. Fica acima da cena, GCs,
  // widgets, DSK e replay (abaixo apenas de Cena Segura/FTB), em qualquer canto, sem mexer na cena.
  setPip(spec) {
    if (!spec || !spec.id) { this.pip = null; return; }
    const rawColor = String(spec.borderColor || '').trim();
    const borderColor = /^#[0-9a-f]{3,8}$/i.test(rawColor) ? rawColor : '#ffffff';
    const normPos = (raw) => (raw && Number.isFinite(Number(raw.x)) && Number.isFinite(Number(raw.y)))
      ? { x: Math.max(0, Math.min(100, Number(raw.x))), y: Math.max(0, Math.min(100, Number(raw.y))), free: !!raw.free }
      : null;
    const baseSize = num(spec.size, 8, 60, 30);
    this.pip = {
      id: String(spec.id),
      pos: ['tl', 'tr', 'bl', 'br'].includes(spec.pos) ? spec.pos : 'br',
      posH: normPos(spec.posH),
      posV: normPos(spec.posV),
      size: baseSize,
      sizeH: spec.sizeH != null ? num(spec.sizeH, 8, 60, baseSize) : baseSize,
      sizeV: spec.sizeV != null ? num(spec.sizeV, 8, 60, baseSize) : baseSize,
      aspect: ['16:9', '4:3', '1:1', '3:4', 'circle'].includes(spec.aspect) ? spec.aspect : '3:4',
      border: spec.border !== false,
      borderWidth: num(spec.borderWidth, 1, 14, 3),
      borderColor,
      shadow: spec.shadow !== false,
    };
  }

  drawPip() {
    const p = this.pip;
    if (!p) return;
    const s = this.sources.get(p.id);
    if (!s || !s.el) return;
    const useAlphaCanvas = (s.kind === 'browser' || s.kind === 'ar') && !!s.transparent && s.canvasEl instanceof HTMLCanvasElement;
    const el = useAlphaCanvas ? s.canvasEl : s.el;
    const isImg = el instanceof HTMLImageElement;
    const isCanvas = el instanceof HTMLCanvasElement;
    const alphaSrc = s.kind === 'image' || s.kind === 'scene' || ((s.kind === 'browser' || s.kind === 'ar') && !!s.transparent);
    const vw = isImg ? el.naturalWidth : (isCanvas ? el.width : el.videoWidth);
    const vh = isImg ? el.naturalHeight : (isCanvas ? el.height : el.videoHeight);
    const { ctx, W, H } = this;
    const m = Math.round(Math.min(W, H) * 0.025);
    const isCircle = p.aspect === 'circle';
    const ar = p.aspect === '16:9' ? 16 / 9 : p.aspect === '4:3' ? 4 / 3 : p.aspect === '1:1' || isCircle ? 1 : 3 / 4;
    // Posição independente para horizontal (16:9) e vertical (9:16), como na legenda.
    // Fallback para projetos antigos que tinham apenas p.pos ('tl' | 'tr' | 'bl' | 'br').
    const legacyPos = typeof p.pos === 'string' ? p.pos : 'br';
    const legacyMap = { tl: [0, 0], tc: [50, 0], tr: [100, 0], ml: [0, 50], mc: [50, 50], mr: [100, 50], bl: [0, 100], bc: [50, 100], br: [100, 100] };
    const [lx, ly] = legacyMap[legacyPos] || [100, 100];
    const orientCfg = (this.vertical ? p.posV : p.posH) || null;
    const pxPct = Number.isFinite(Number(orientCfg?.x)) ? Math.max(0, Math.min(100, Number(orientCfg.x))) : lx;
    const pyPct = Number.isFinite(Number(orientCfg?.y)) ? Math.max(0, Math.min(100, Number(orientCfg.y))) : ly;
    const freePos = !!orientCfg?.free;
    // no 9:16 evita a faixa de interface dos apps (embaixo), a coluna de botões (direita) e o letreiro
    let uiBottom = this.vertical && !freePos ? Math.round(H * 0.09) : 0;
    if (this.vertical && !freePos && this.ticker) uiBottom += Math.round(this.uh() * 0.062);
    if (this.vertical && !freePos && this._bz && !this._bz.top) uiBottom = Math.max(uiBottom, Math.round(H - this._bz.y0 + m));
    const uiRight = this.vertical && !freePos ? Math.round(W * 0.10) : 0;
    // No modo livre (sliders X/Y), o PIP pode ir de borda a borda do canvas (0..100%).
    const edgePad = freePos ? 0 : m;
    const useBottomSafe = !freePos && pyPct >= 75 ? uiBottom : 0;
    const useRightSafe = !freePos && pxPct >= 75 ? uiRight : 0;
    // O PIP precisa caber inteiro na área útil, inclusive quando é 16:9 no 9:16.
    const availW = Math.max(40, W - 2 * edgePad - useRightSafe);
    const availH = Math.max(40, H - 2 * edgePad - useBottomSafe);
    const curSize = this.vertical ? (p.sizeV ?? p.size) : (p.sizeH ?? p.size);
    let h = Math.round((H * curSize) / 100);
    let w = Math.round(h * ar);
    if (w > availW) { w = availW; h = Math.round(w / ar); }
    if (h > availH) { h = availH; w = Math.round(h * ar); }
    if (isCircle) { const d = Math.min(w, h); w = d; h = d; }
    if (h < 1 || w < 1) return;
    const minX = edgePad;
    const maxX = Math.max(minX, W - edgePad - w - useRightSafe);
    const minY = edgePad;
    const maxY = Math.max(minY, H - edgePad - h - useBottomSafe);
    const x = Math.round(minX + (maxX - minX) * (pxPct / 100));
    const y = Math.round(minY + (maxY - minY) * (pyPct / 100));
    const r = Math.round(Math.min(W, H) * 0.018);
    const pipPath = (px, py, pw, ph, pr) => {
      if (isCircle) {
        const rad = Math.max(0, Math.min(pw, ph) / 2);
        ctx.beginPath();
        ctx.arc(px + pw / 2, py + ph / 2, rad, 0, Math.PI * 2);
        ctx.closePath();
      } else {
        roundRectPath(ctx, px, py, pw, ph, pr);
      }
    };
    if (!(vw > 0 && vh > 0)) {
      // A fonte pode ainda estar carregando (ex.: mÃ­dia fora do palco). Mostra o PIP marcado
      // em vez de sumir com ele; o quadro entra assim que o vÃ­deo tiver dimensÃµes.
      ctx.save();
      ctx.globalAlpha = 1;
      pipPath(x, y, w, h, r);
      ctx.fillStyle = 'rgba(8,8,14,.92)';
      ctx.fill();
      if (p.border) {
        ctx.strokeStyle = p.borderColor || '#ffffff';
        ctx.lineWidth = Math.max(1, Math.round(num(p.borderWidth, 1, 14, 3) * (H / 720)));
        pipPath(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth, r);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,.72)';
      ctx.font = `600 ${Math.max(11, Math.round(Math.min(W, H) * 0.024))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PIP', x + w / 2, y + h / 2);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.globalAlpha = 1;
    if (!alphaSrc && this.brand.shadows !== false && p.shadow !== false && !this.lowPower && !this.liteRender) {
      ctx.shadowColor = 'rgba(0,0,0,.55)';
      ctx.shadowBlur = H * 0.03;
      ctx.shadowOffsetY = H * 0.006;
    }
    pipPath(x, y, w, h, r);
    if (!alphaSrc) {
      ctx.fillStyle = '#000';
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.clip();
    // enquadramento da fonte também vale no PIP: ajuste manual (zoom/posição/corte/fit) e enquadramento
    // automático (efeitos de vídeo) são respeitados, igual ao desenho do palco.
    const adjust = s.adjust ? normalizeAdjust(s.adjust) : null;
    // conteúdo wide (browser, tela, mídia) ou retrato (vídeo/playlist vertical) aparece inteiro no PIP, com fundo desfocado.
    const wideContent = ['browser', 'screen', 'media', 'image'].includes(s.kind) && vw / vh > w / h * 1.05;
    const mediaAspectDiff = s.kind === 'media' && !s.camOff && !isImg && vw > 0 && vh > 0 && w > 0 && h > 0
      && Math.abs((vw / vh) / (w / h) - 1) > 0.12;
    const autoPortrait = isAutoPortrait({ source: s, vw, vh, vertical: this.vertical, adjust });
    const contain = sourceContain({ source: s, vw, vh, vertical: this.vertical, adjust, baseContain: wideContent || mediaAspectDiff });
    const fx = !contain && this.vfx && s.kind === 'camera' && !isImg && !isCanvas ? this.vfx.frame(s.id, el) : null;
    const gFocus = !contain && s.kind === 'camera' ? this.vfx?.globalFocus?.(s.id, el, { vertical: this.vertical }) || null : null;
    const focus = gFocus || fx?.focus || null;
    if (contain && !alphaSrc) {
      if (wideContent || autoPortrait || mediaAspectDiff) {
        this.blurredCover(el, x, y, w, h, vw, vh, `pip:${s.id}`);
      } else {
        ctx.fillStyle = '#000';
        ctx.fillRect(x, y, w, h);
      }
    }
    if (fx) this.drawCover(fx.img, x, y, w, h, fx.w, fx.h, false, focus, focus ? null : adjust);
    else this.drawCover(el, x, y, w, h, vw, vh, contain, focus, adjust);
    ctx.restore();
    if (p.border) {
      ctx.save();
      ctx.strokeStyle = p.borderColor || '#ffffff';
      ctx.lineWidth = Math.max(1, Math.round(num(p.borderWidth, 1, 14, 3) * (H / 720)));
      pipPath(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth, r);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Cena segura: suporta PNG transparente/cartela em disco, fundo prÃ³prio (projeto, gradiente ou cor sÃ³lida),
  // encaixe (cover, contain, center), etiqueta (badge) e posiÃ§Ã£o/cor dos textos.
  drawSafe() {
    const { ctx, W, H } = this;
    const brand = this.brand || {};
    const safe = brand.safe || {};
    const img = safe.image ? this.image(safe.image) : null;
    const defaults = this.safeDefaults || {};
    const title = safe.title !== undefined ? safe.title : (defaults.title || 'Voltamos em instantes');
    const subtitle = safe.subtitle !== undefined ? safe.subtitle : (defaults.subtitle || 'Estamos ajustando o sinal.');
    const showText = img ? safe.showText === true : safe.showText !== false;
    const bgMode = safe.bgMode || 'project';
    const bg = brand.background || {};
    const bgVideo = bgMode === 'project' && bg.type === 'video' ? this.bgVideo(bg.value) : null;
    const bgGif = bgMode === 'project' && bg.type === 'image' ? this.bgGif(bg.value) : null;
    const bgGifFrame = this.gifFrame(bgGif);
    const bgImg = bgMode === 'project' && bg.type === 'image' ? this.image(bg.value) : null;
    const gradient = (c1hex, c2hex) => {
      const k = `${W}x${H}|${c1hex || brand.color || '#7c5cff'}|${c2hex || ''}`;
      if (this._safeGradKey === k && this._safeGrad) return this._safeGrad;
      const c1 = hexToRgb(c1hex || brand.color || '#7c5cff');
      const g = ctx.createLinearGradient(0, 0, W, H);
      if (c2hex) {
        g.addColorStop(0, rgb(c1));
        g.addColorStop(1, rgb(hexToRgb(c2hex)));
      } else {
        g.addColorStop(0, rgb(mix(c1, [8, 8, 16], 0.72)));
        g.addColorStop(1, rgb(mix(c1, [4, 4, 10], 0.92)));
      }
      this._safeGradKey = k;
      this._safeGrad = g;
      return g;
    };
    const paintBackground = () => {
      if (bgMode === 'solid') {
        ctx.fillStyle = safe.bgColor || '#0b0f1e';
        ctx.fillRect(0, 0, W, H);
      } else if (bgMode === 'gradient') {
        ctx.fillStyle = gradient(safe.bgColor || brand.color || '#7c5cff', safe.bgColor2 || '#090d1a');
        ctx.fillRect(0, 0, W, H);
      } else if (bgVideo) {
        this.drawCover(bgVideo, 0, 0, W, H, bgVideo.videoWidth, bgVideo.videoHeight);
      } else if (bgGifFrame) {
        this.drawCover(bgGifFrame, 0, 0, W, H, bgGifFrame.width, bgGifFrame.height);
      } else if (bgImg) {
        this.drawCover(bgImg, 0, 0, W, H, bgImg.naturalWidth, bgImg.naturalHeight);
      } else if (bg.type === 'color') {
        ctx.fillStyle = bg.value || '#111';
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = gradient();
        ctx.fillRect(0, 0, W, H);
      }
    };
    const drawText = () => {
      if (!showText) return;
      const badge = String(safe.badge || '').trim();
      const textCol = safe.textColor || '#ffffff';
      const baseRgb = hexToRgb(textCol);
      const pos = safe.textPos || (img && safe.fit === 'center' ? 'bottom' : 'center');
      const titleY = pos === 'bottom' ? H * 0.78 : pos === 'top' ? H * 0.24 : H * 0.5;
      const uH = Math.min(H, W * 0.75);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const noGlobalShadow = brand.shadows === false || this.lowPower || this.liteRender;
      if (badge) {
        const bfs = Math.max(12, Math.round(uH * 0.023));
        ctx.font = `800 ${bfs}px Inter, sans-serif`;
        const dotR = Math.max(3, bfs * 0.22);
        const tw = ctx.measureText(badge.toUpperCase()).width;
        const bw = tw + bfs * 1.9 + dotR * 2;
        const bh = bfs * 1.95;
        const bx = (W - bw) / 2;
        const by = titleY - Math.round(uH * 0.068) - bh;
        ctx.fillStyle = safe.accentColor || brand.color || '#7c5cff';
        if (!noGlobalShadow) {
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = Math.round(uH * 0.018);
        }
        roundRectPath(ctx, bx, by, bw, bh, bh / 2);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        const pulse = 0.6 + 0.4 * Math.abs(Math.sin(performance.now() / 420));
        ctx.fillStyle = `rgba(255,255,255,${pulse})`;
        ctx.beginPath();
        ctx.arc(bx + bfs * 0.75 + dotR, by + bh / 2, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(badge.toUpperCase(), W / 2 + dotR * 0.85, by + bh / 2 + bfs * 0.04);
      }
      if (title) {
        if (!noGlobalShadow) {
          ctx.shadowColor = 'rgba(4,4,10,.72)';
          ctx.shadowBlur = Math.round(uH * 0.024);
        }
        ctx.fillStyle = textCol;
        ctx.font = `800 ${Math.round(uH * 0.052)}px Outfit, Inter, sans-serif`;
        ctx.lineWidth = Math.max(1, Math.round(uH * 0.006));
        ctx.strokeStyle = 'rgba(4,4,10,.42)';
        ctx.strokeText(title, W / 2, titleY);
        ctx.fillText(title, W / 2, titleY);
      }
      if (subtitle) {
        if (!noGlobalShadow) {
          ctx.shadowColor = 'rgba(4,4,10,.72)';
          ctx.shadowBlur = Math.round(uH * 0.016);
        }
        ctx.fillStyle = rgb(baseRgb, 0.85);
        ctx.font = `500 ${Math.round(uH * 0.025)}px Inter, sans-serif`;
        ctx.lineWidth = Math.max(1, Math.round(uH * 0.0035));
        ctx.strokeStyle = 'rgba(4,4,10,.32)';
        const subY = titleY + Math.round(uH * 0.068);
        ctx.strokeText(subtitle, W / 2, subY);
        ctx.fillText(subtitle, W / 2, subY);
      }
      ctx.restore();
    };

    ctx.save();
    // Pinta sempre o fundo antes para suportar PNG transparente em qualquer encaixe.
    paintBackground();
    if (img) {
      if (safe.fit === 'contain') {
        const sc = Math.min((W * 0.92) / img.naturalWidth, (H * 0.92) / img.naturalHeight);
        const iw = img.naturalWidth * sc;
        const ih = img.naturalHeight * sc;
        ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih);
      } else if (safe.fit === 'center') {
        const sc = Math.min((W * 0.58) / img.naturalWidth, (H * 0.44) / img.naturalHeight);
        const iw = img.naturalWidth * sc;
        const ih = img.naturalHeight * sc;
        const cy = showText ? H * 0.36 : H * 0.5;
        ctx.drawImage(img, (W - iw) / 2, cy - ih / 2, iw, ih);
      } else {
        this.drawCover(img, 0, 0, W, H, img.naturalWidth, img.naturalHeight);
      }
    }
    if ((!img && safe.showLogo !== false) || (img && safe.showLogo === true)) {
      const logo = this.image(brand.logo);
      if (logo) {
        const cy = showText && (safe.textPos || 'center') === 'top' ? H * 0.72 : H * 0.27;
        const maxH = H * 0.14;
        const maxW = W * 0.36;
        const sc = Math.min(maxH / logo.naturalHeight, maxW / logo.naturalWidth);
        const lw = logo.naturalWidth * sc;
        const lh = logo.naturalHeight * sc;
        ctx.drawImage(logo, (W - lw) / 2, cy - lh / 2, lw, lh);
      }
    }
    drawText();
  }

  // ---------- render ----------
  render() {
    const renderT0 = performance.now();
    const now = renderT0;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this._renderId = (this._renderId || 0) + 1;
    this._drewArSource = false;
    const { ctx, W, H } = this;
    const brand = this.brand;
    const color = hexToRgb(brand.color);
    const uH = this.uh(); // unidade de interface: em 9:16 usa a escala do 16:9
    const tickerH = this._layerOnly ? (this._reserveTickerH || 0) : (this.isNested ? 0 : (this.ticker ? Math.round(uH * 0.062) : 0));

    // fundo (cena aninhada sem fundo próprio usa transparência para sobrepor outras fontes como no OBS;
    // se a cena tiver fundo próprio `sceneBg`, desenha esse fundo dentro da fonte da cena!)
    if (this.isNested && !(this.sceneBg && this.sceneBg.type)) {
      ctx.clearRect(0, 0, W, H);
    } else {
      const bg = this.sceneBg && this.sceneBg.type ? this.sceneBg : (brand.background || {});
      const bgVideo = bg.type === 'video' ? this.bgVideo(bg.value) : null;
      const bgGif = bg.type === 'image' ? this.bgGif(bg.value) : null;
      const bgGifFrame = this.gifFrame(bgGif);
      const bgImg = bg.type === 'image' ? this.image(bg.value) : null;
      if (bgVideo) {
        this.drawCover(bgVideo, 0, 0, W, H, bgVideo.videoWidth, bgVideo.videoHeight);
      } else if (bgGifFrame) {
        this.drawCover(bgGifFrame, 0, 0, W, H, bgGifFrame.width, bgGifFrame.height);
      } else if (bgImg) {
        ctx.drawImage(this.staticBackground(bgImg), 0, 0);
      } else if (bg.type === 'color') {
        ctx.fillStyle = bg.value || '#111';
        ctx.fillRect(0, 0, W, H);
      } else {
        if (!this._bgGrad || this._bgW !== W || this._bgH !== H || this._bgColor !== brand.color) {
          this._bgW = W;
          this._bgH = H;
          this._bgColor = brand.color;
          const gr = ctx.createLinearGradient(0, 0, W, H);
          gr.addColorStop(0, rgb(mix(color, [8, 8, 16], 0.78)));
          gr.addColorStop(1, rgb(mix(color, [4, 4, 10], 0.9)));
          this._bgGrad = gr;
        }
        ctx.fillStyle = this._bgGrad;
        ctx.fillRect(0, 0, W, H);
      }
    }

    // layout + animaÃ§Ã£o (interpolaÃ§Ã£o exponencial suave)
    const takeItem = this.take ? this.getRenderSource(this.take, this._ancestors, this._depth) : null;
    const soloItem = takeItem || (this.solo && this.stage.includes(this.solo) ? this.getRenderSource(this.solo, this._ancestors, this._depth) : null);
    const items = soloItem ? [soloItem] : this.stage.map((id) => this.getRenderSource(id, this._ancestors, this._depth)).filter(Boolean);
    // Ã¡rea do banner medida no quadro anterior (some assim que ele comeÃ§a a sair, e as imagens voltam ao tamanho cheio)
    const bz = this.banner && !this.banner.hiding ? this._bz : null;
    let bannerBottom = bz && !bz.top ? H - bz.y0 : 0;
    // no vertical o letreiro fica acima da zona de interface dos apps: tambÃ©m nÃ£o deve cobrir quem estÃ¡ empilhado
    if (this.vertical && tickerH) bannerBottom = Math.max(bannerBottom, H - (Math.round(H - uH - H * 0.17) + uH - tickerH));
    let bannerTop = bz && bz.top ? bz.y1 : 0;
    // enquete/QR no ar (Ã¡rea medida no quadro anterior). Centro/vertical reservam faixa em cima/embaixo.
    // Na lateral hÃ¡ duas opÃ§Ãµes â€” coluna ao lado ou faixa â€” e fica a que deixa as imagens maiores sem cobri-las.
    const wz = this._wz || [];
    const col = { reserveLeft: 0, reserveRight: 0, bannerTop, bannerBottom };
    const band = { reserveLeft: 0, reserveRight: 0, bannerTop, bannerBottom };
    for (const z of wz) {
      const asBand = this.vertical || z.side === 'c';
      for (const o of asBand ? [col, band] : [band]) {
        if (z.v === 't') o.bannerTop = Math.max(o.bannerTop, z.y + z.h);
        else if (z.v === 'b') o.bannerBottom = Math.max(o.bannerBottom, H - z.y);
      }
      if (!asBand) {
        if (z.side === 'l') col.reserveLeft = Math.max(col.reserveLeft, z.x + z.w);
        else col.reserveRight = Math.max(col.reserveRight, W - z.x);
        if (z.v === 'm') band[z.side === 'l' ? 'reserveLeft' : 'reserveRight'] = Math.max(band[z.side === 'l' ? 'reserveLeft' : 'reserveRight'], z.side === 'l' ? z.x + z.w : W - z.x);
      }
    }
    let targets;
    if (this.freeScene && !takeItem) {
      // Cena livre: cada slot define a posição/tamanho do item correspondente (ordem = z).
      // Chave única (sceneKeys) permite duplicar a mesma fonte ou cena aninhada várias vezes.
      targets = new Map();
      const H2 = H - (this.vertical ? 0 : tickerH);
      const valid = [];
      for (let i = 0; i < this.sceneIds.length; i++) {
        const id = this.sceneIds[i];
        if (!this.hasRenderSource(id)) continue;
        const key = this.sceneKeys[i] || `${id}#${i}`;
        const s = this.sceneSlots[i] || { x: 0, y: 0, w: 1, h: 1 };
        valid.push({ key, id, s, i });
      }
      if (this.vertical && valid.length) {
        // Adaptação inteligente 9:16 para cenas livres: respeita o modo vertical (Auto, Cheia, Pilha, Destaque, 16:9)
        // sem esticar slots 16:9 horizontalmente em tiras verticais finas.
        const pad = Math.round(W * 0.03);
        const top = Math.max(bannerTop || 0, Math.round(H * 0.04));
        const bot = Math.max(bannerBottom || 0, tickerH ? Math.round(H * 0.08 + tickerH) : Math.round(H * 0.05));
        const bandY = top;
        const bandH = Math.max(120, H - top - bot);
        const mode = this.layout || 'auto';
        const areaOf = (it) => Math.max(0, it.s.w) * Math.max(0, it.s.h);
        const byDominance = [...valid].sort((a, b) => areaOf(b) - areaOf(a));
        const main = byDominance[0];
        const rest = valid.filter((x) => x.key !== main.key);

        if (valid.length === 1) {
          const it = valid[0];
          const sh = it.s.shadow !== false;
          if (mode === 'vfit') {
            const h169 = Math.round((W * 9) / 16);
            targets.set(it.key, { x: 0, y: Math.round(bandY + (bandH - h169) / 2), w: W, h: h169, full: false, pip: false, z: 0, srcId: it.id, slotIdx: it.i, shadow: sh });
          } else {
            targets.set(it.key, { x: 0, y: 0, w: W, h: H, full: true, pip: false, z: 0, srcId: it.id, slotIdx: it.i, shadow: sh });
          }
        } else if (mode === 'vfill') {
          // Cheia: item principal cobre o 9:16 inteiro e PiPs ficam proporcionais (16:9) no canto inferior.
          targets.set(main.key, { x: 0, y: 0, w: W, h: H, full: true, pip: false, z: 0, srcId: main.id, slotIdx: main.i, shadow: main.s.shadow !== false });
          const pw = Math.round(W * 0.44);
          const ph = Math.round((pw * 9) / 16);
          rest.slice(0, 3).forEach((it, idx) => {
            targets.set(it.key, {
              x: W - pw - pad,
              y: H - bot - ph - pad - idx * (ph + Math.round(pad * 0.6)),
              w: pw,
              h: ph,
              full: false,
              pip: true,
              z: idx + 1,
              srcId: it.id,
              slotIdx: it.i,
              shadow: it.s.shadow !== false,
            });
          });
        } else if (mode === 'vfit') {
          // 16:9: encaixa todas as camadas em grade 16:9 legível dentro da faixa segura vertical.
          const g = Math.round(W * 0.025);
          const vKeys = valid.map((it) => it.key);
          const gr = gridRects(vKeys, { x: pad, y: bandY, w: W - pad * 2, h: bandH }, g, 16 / 9);
          valid.forEach((it, idx) => {
            const r = gr.get(it.key) || { x: 0, y: bandY, w: W, h: Math.round((W * 9) / 16) };
            targets.set(it.key, { x: r.x, y: r.y, w: r.w, h: r.h, full: false, pip: false, z: idx, srcId: it.id, slotIdx: it.i, shadow: it.s.shadow !== false });
          });
        } else if (mode === 'vlead' || (mode === 'auto' && valid.length >= 3)) {
          // Destaque: item principal em cima (largura total), demais em faixa proporcional abaixo.
          const g = Math.round(W * 0.02);
          const mh = Math.round(bandH * 0.56);
          targets.set(main.key, { x: 0, y: bandY, w: W, h: mh, full: true, pip: false, z: 0, srcId: main.id, slotIdx: main.i, shadow: main.s.shadow !== false });
          const sub = rest.slice(0, 3);
          const tw = (W - g * (sub.length + 1)) / sub.length;
          const free = bandH - mh - g * 2;
          const th = Math.min(Math.round(tw * 1.15), free);
          sub.forEach((it, idx) => {
            targets.set(it.key, {
              x: g + idx * (tw + g),
              y: bandY + mh + g + Math.round((free - th) / 2),
              w: tw,
              h: th,
              full: false,
              pip: false,
              z: idx + 1,
              srcId: it.id,
              slotIdx: it.i,
              shadow: it.s.shadow !== false,
            });
          });
        } else {
          // Pilha (ou Auto com 2 itens, ex.: Slides + Câmera): empilha na vertical com largura total e sem distorção.
          const list = valid.slice(0, 4);
          const g = Math.round(H * 0.008);
          const hh = (bandH - g * (list.length - 1)) / list.length;
          list.forEach((it, idx) => {
            targets.set(it.key, {
              x: 0,
              y: bandY + idx * (hh + g),
              w: W,
              h: hh,
              full: true,
              pip: false,
              z: idx,
              srcId: it.id,
              slotIdx: it.i,
              shadow: it.s.shadow !== false,
            });
          });
        }
      } else {
        for (const it of valid) {
          const s = it.s;
          const shape = s.shape === 'circle' || s.shape === 'oval' ? s.shape : null;
          const covers = !shape && s.x <= 0.005 && s.y <= 0.005 && (s.x + s.w) >= 0.995 && (s.y + s.h) >= 0.995;
          const crop = s.crop && (s.crop.l || s.crop.r || s.crop.t || s.crop.b)
            ? { l: +s.crop.l || 0, r: +s.crop.r || 0, t: +s.crop.t || 0, b: +s.crop.b || 0 }
            : null;
          targets.set(it.key, { x: s.x * W, y: s.y * H2, w: s.w * W, h: s.h * H2, full: covers, pip: s.w * s.h < 0.2 && s.w < 0.5, z: it.i, srcId: it.id, slotIdx: it.i, crop, shadow: s.shadow !== false, shape });
        }
      }
    } else {
      const lay = (o) => computeLayout(soloItem ? 'solo' : this.layout, items, W, H, { padding: brand.padding, reserveBottom: this.vertical ? 0 : tickerH, ...o, custom: brand.customLayouts });
      targets = lay(col);
      if (wz.some((z) => !this.vertical && z.side !== 'c')) {
        const score = (rects) => {
          let s = 0;
          for (const r of rects.values()) {
            s += r.w * r.h;
            for (const z of wz) s -= 4 * Math.max(0, Math.min(r.x + r.w, z.x + z.w) - Math.max(r.x, z.x)) * Math.max(0, Math.min(r.y + r.h, z.y + z.h) - Math.max(r.y, z.y));
          }
          return s;
        };
        const alt = lay(band);
        if (score(alt) > score(targets) * 1.04) targets = alt;
      }
    }
    const snap = this.snap;
    this.snap = false;
    const k = snap ? 1 : 1 - Math.exp(-dt * 11);
    for (const [id, t] of targets) {
      let a = this.anim.get(id);
      if (!a) {
        a = snap ? { ...t, a: 1 } : { x: t.x + t.w * 0.05, y: t.y + t.h * 0.05, w: t.w * 0.9, h: t.h * 0.9, a: 0 };
        this.anim.set(id, a);
      }
      a.x += (t.x - a.x) * k;
      a.y += (t.y - a.y) * k;
      a.w += (t.w - a.w) * k;
      a.h += (t.h - a.h) * k;
      a.a += (1 - a.a) * k;
      a.full = t.full;
      a.pip = t.pip;
      a.z = t.z;
      a.srcId = t.srcId || id;
      a.slotIdx = t.slotIdx;
      a.crop = t.crop || null;
      a.shadow = t.shadow !== false;
      a.shape = t.shape || null;
    }
    for (const [id, a] of this.anim) {
      if (!targets.has(id)) {
        a.a += (0 - a.a) * k * 1.4;
        if (snap || a.a < 0.02 || !this.hasRenderSource(a.srcId || id)) this.anim.delete(id);
      }
    }

    // ordem de desenho: tiles cheios primeiro, PiP por cima
    const order = [...this.anim.entries()].sort((x, y) => (this.freeScene && !takeItem)
      ? ((x[1].z ?? 0) - (y[1].z ?? 0))
      : ((x[1].full ? 0 : x[1].pip ? 2 : 1) - (y[1].full ? 0 : y[1].pip ? 2 : 1)));
    this._order = order.map(([id]) => id);
    for (const [id, a] of order) {
      const s = this.getRenderSource(a.srcId || id, this._ancestors, this._depth);
      if (s) this.drawTile(s, a, color);
    }

    if (this.isNested) return;

    // dissolve da mesa de corte: a cena anterior (renderizada ao vivo) some por cima da cena nova
    if (this.fade) {
      const f = this.fade;
      const p = f.manual ? f.p : (now - f.t0) / f.ms;
      if (!f.manual && p >= 1) this.fade = null;
      else {
        const fv = f.from;
        fv.brand = brand;
        fv.vfx = this.vfx;
        fv._reserveTickerH = tickerH;
        fv.render();
        const e = f.manual || f.linear ? p : p * p * (3 - 2 * p); // AUTO suaviza início e fim; T-bar segue a mão
        this._drawTransition(f, e);
      }
    }
    if (this.keepLayer) {
      const L = this._layer || (this._layer = document.createElement('canvas'));
      if (L.width !== W || L.height !== H) {
        L.width = W;
        L.height = H;
      }
      L.getContext('2d').drawImage(this.canvas, 0, 0);
    }
    if (this._layerOnly) return;

    // Captura quadro limpo pré-AR quando o tracking usa o próprio PGM (zero feedback loop)
    if (!this.isNested && this.arOverlay?.wantClean?.()) {
      const ac = this._arCleanCanvas || (this._arCleanCanvas = document.createElement('canvas'));
      if (ac.width !== W || ac.height !== H) {
        ac.width = W;
        ac.height = H;
      }
      ac.getContext('2d').drawImage(this.canvas, 0, 0);
    }

    // Cast AR direto no PGM (quando NO AR e nenhuma fonte ar:* já foi desenhada nesta cena)
    if (!this.isNested && this.arOverlay?.active && !this._drewArSource && this.arOverlay.canvas) {
      const arCv = this.arOverlay.canvas;
      if (arCv.width > 0 && arCv.height > 0) {
        const r = this.vertical ? ajustarOverlay(arCv.width, arCv.height, W, H, false) : { x: 0, y: 0, w: W, h: H };
        try {
          ctx.drawImage(arCv, r.x, r.y, r.w, r.h);
        } catch { }
      }
    }

    // overlays de vÃ­deo disparados pelo Pad (WebM com alpha ou MP4): acima do palco/transiÃ§Ã£o, abaixo de artes da tela e GCs
    const padOvs = typeof this.getPadOverlays === 'function' ? this.getPadOverlays() : [];
    for (const ov of padOvs) {
      const vel = ov?.el;
      if (!vel || vel.readyState < 2 || !(vel.videoWidth > 0 && vel.videoHeight > 0)) continue;
      // No vertical (9:16), overlay horizontal usa fundo desfocado (cover) + vÃ­deo inteiro (contain),
      // igual ao layout "Cheia": sem tarjas pretas e sem cortar o quadro do vÃ­deo.
      if (this.vertical) {
        const bg = ajustarOverlay(vel.videoWidth, vel.videoHeight, W, H, true);
        if (!bg.cheio) {
          this.blurredCover(vel, 0, 0, W, H, vel.videoWidth, vel.videoHeight, `pad:${ov.playId || ov.sampleId || ov.name || 'ov'}`, 0.55);
        }
      }
      const r = ajustarOverlay(vel.videoWidth, vel.videoHeight, W, H, false);
      try {
        ctx.drawImage(vel, r.x, r.y, r.w, r.h);
      } catch { }
    }

    // overlays da marca: vÃ¡rios PNGs/WebPs empilhados, na ordem; mantÃ©m o campo antigo por compatibilidade
    const ovs = [...(Array.isArray(brand.overlays) ? brand.overlays : [])];
    if (brand.overlay && !ovs.includes(brand.overlay)) ovs.unshift(brand.overlay);
    for (const src of ovs) {
      if (typeof src !== 'string' || !src) continue;
      const ov = this.image(src);
      if (!ov) continue;
      const r = ajustarOverlay(ov.naturalWidth || ov.width, ov.naturalHeight || ov.height, W, H);
      ctx.drawImage(ov, r.x, r.y, r.w, r.h);
    }

    // logo (posiÃ§Ã£o e tamanho configurÃ¡veis)
    const logo = this.image(brand.logo);
    if (logo) this.scoped((brand.logoPos || 'tr').startsWith('t'), () => {
      const H = this.H;
      const m = H * 0.035;
      const maxH = H * ((brand.logoSize || 11) / 100);
      const maxW = W * Math.min(0.5, ((brand.logoSize || 11) / 100) * 1.64);
      const sc = Math.min(maxH / logo.naturalHeight, maxW / logo.naturalWidth);
      const lw = logo.naturalWidth * sc;
      const lh = logo.naturalHeight * sc;
      const pos = brand.logoPos || 'tr';
      const lx = pos.endsWith('l') ? m : W - m - lw;
      const ly = pos.startsWith('t') ? m : H - m - lh;
      ctx.drawImage(logo, lx, ly, lw, lh);
    });

    const front = !!brand.overlayLayers?.aboveDsk;
    const drawWidgets = () => {
      if (!this.wg.active) return;
      if (this.vertical && !this.wg.fullActive(this.widgetTarget || 'pgm')) {
        // No 9:16, widgets comuns usam a faixa 16:9 virtual; a mÃ­dia do pÃºblico
        // (posV) Ã© desenhada depois, no canvas inteiro, centralizada e grande.
        const mediaItem = (key, it) => it.posV && !it.hiding;
        this.scoped(true, () => this.wg.draw(this, color, now, (v) => v !== 'b', this.widgetTarget || 'pgm', (key, it) => !mediaItem(key, it)));
        this.scoped(false, () => this.wg.draw(this, color, now, (v) => v === 'b', this.widgetTarget || 'pgm', (key, it) => !mediaItem(key, it)));
        this.wg.draw(this, color, now, null, this.widgetTarget || 'pgm', (key, it) => mediaItem(key, it));
      } else this.wg.draw(this, color, now, null, this.widgetTarget || 'pgm');
    };
    const drawSocialAndBanner = () => {
      const socialH = this.scoped(this.social.opts.pos === 'top', () => drawSocial(this, color, now, tickerH)) || 0;
      const b = this.banner;
      const fullVertical = this.vertical && b?.style === 'custom' && Array.isArray(b.verticalLayers) && b.verticalLayers.length;
      // Templates com variante 9:16 ocupam a tela vertical inteira; os GCs antigos
      // continuam na faixa 16:9 segura do compositor.
      if (fullVertical) this.drawBanner(color, now, tickerH, socialH);
      else this.scoped(((b && b.pos) || 'bl')[0] === 't', () => this.drawBanner(color, now, tickerH, socialH));
      // Título GT importado ocupa o mesmo slot de GC, mas é desenhado no canvas inteiro.
      if (this.gt) {
        const g = this.gt;
        const elapsed = g.hiding ? Math.max(0, now - (g.t1 || now)) : Math.max(0, now - g.t0);
        const out = g.hiding ? Math.min(1, elapsed / 500) : 0;
        try {
          drawGt(this.ctx, g.document, g.values || {}, {
            W, H, vertical: this.vertical, elapsed, phase: g.hiding ? 'out' : 'in',
            page: Number.isInteger(g.page) ? g.page : -1, outProgress: out, now,
          });
        } catch (e) {
          console.warn('[gt]', e);
        }
        if (g.hiding && out >= 1) this.gt = null;
      }
      return socialH;
    };
    const drawCaptionsNow = (socialH) => {
      // Legenda ao vivo: acima do GC/letreiro (desvia deles) e abaixo do DSK/FTB. PosiÃ§Ã£o prÃ³pria no 16:9 e no 9:16
      // (grade 3Ã—3: em cima/meio/embaixo Ã— esquerda/centro/direita)
      if (!this.cc?.show) return;
      const st = this.cc.style || {};
      const pp = (this.vertical ? st.posV : st.posH) || {};
      const pos = { y: pp.y || (st.pos === 'top' ? 't' : 'b'), x: pp.x || 'c' };
      // No vertical a legenda fica ancorada no rodapé seguro do 9:16 e NÃO sobe para desviar de GC/letreiro.
      if (this.vertical && pos.y !== 'm') this.drawCaptions(now, tickerH, socialH, pos, { verticalFull: true });
      else if (pos.y === 'm') this.drawCaptions(now, tickerH, socialH, pos);
      else this.scoped(pos.y === 't', () => this.drawCaptions(now, tickerH, socialH, pos));
    };

    this._wz = [];
    if (!front) {
      this._socialH = drawSocialAndBanner();
      this.scoped(false, () => this.drawTicker(color, dt, tickerH));
      drawCaptionsNow(this._socialH);
    } else {
      // Acima do DSK: comentÃ¡rios e banner vÃ£o para depois das camadas DSK.
      // O letreiro/legenda continuam atrÃ¡s do DSK; usam a altura do social do quadro anterior.
      this.scoped(false, () => this.drawTicker(color, dt, tickerH));
      drawCaptionsNow(this._socialH || 0);
    }

    // DSK 1 e 2 (downstream keyers): por cima de tudo que a cena desenha, independentes do corte/dissolve
    // (a cena anterior do dissolve nÃ£o tem dsk, entÃ£o a camada nÃ£o "pisca" durante a transiÃ§Ã£o)
    if (this.dsk) {
      try {
        this.dsk.draw(this, now);
      } catch (e) {
        console.warn('[dsk]', e);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    if (front) {
      // Grupo acima do DSK: social â†’ banner.
      this._socialH = drawSocialAndBanner();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // GrÃ¡ficos de Interatividade (Enquetes, QR Codes, Sorteio, Mensagens e Placar): sempre acima de imagens, GCs, grafismo e DSK
    drawWidgets();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // Linhas/carimbo do VAR tambÃ©m no PGM (o console envia coordenadas normalizadas)
    if (this.varOverlay?.on) this.drawVarOverlayPgm(now);

    // Tag visual de transmissÃ£o "ðŸ”´ REPLAY" quando o replay estÃ¡ no ar (via take, solo ou playout)
    if (this.solo === 'replay:out' || this.take === 'replay:out' || this.replayBug) {
      this.drawReplayBug(now);
    }

    // Stinger de entrada/saÃ­da desenhado no prÃ³prio programa (antes era sÃ³ CSS no console)
    if (this.replayWipe) this.drawReplayWipe(now);
    if (this.activeStingers?.scene || this.activeStingers?.replay || this.activeStingers?.preview) {
      this.drawCustomStinger(now);
    }

    // PIP (intÃ©rprete de Libras): acima de cena/GC/DSK/widgets/replay, abaixo de Cena Segura/FTB
    if (this.pip) this.drawPip();
    if (this.libras?.active) this.drawLibras(now, tickerH);

    // Cena segura por cima de tudo, inclusive DSK, GC e replay; o FTB continua por cima.
    if (this.safe) this.drawSafe();

    // Aviso de plugin (chat-commands, luzâ€¦): acima de tudo menos FTB
    if (this.pluginOverlay?.ate > now) this.drawPluginOverlay(now);

    // FTB por cima de tudo (no ar some atÃ© o letreiro, como no vMix/ATEM)
    const bl = this.blackLevel(now);
    if (bl > 0) {
      ctx.globalAlpha = bl;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    } else if (this.ftb && !this.ftb.on) this.ftb = null;

    // Adaptive light mode: if drawing stays over budget, drop cosmetic shadows.
    const cost = performance.now() - renderT0;
    if (cost > 28) {
      this._slowFrames++;
      this._fastFrames = 0;
    } else if (cost < 16) {
      this._fastFrames++;
      this._slowFrames = 0;
    }
    if (!this.liteRender && this._slowFrames >= 30) this.liteRender = true;
    else if (this.liteRender && this._fastFrames >= 180) this.liteRender = false;
  }

  // altura da faixa de interface (a do prÃ³prio canvas, ou a faixa 16:9 ampliada no vertical)
  uh() {
    return this.vertical ? Math.round(((this.W * 9) / 16) * VERT_UI) : this.H;
  }

  // Aviso de plugin: caixa com tÃ­tulo e texto no rodapÃ© da Ã¡rea segura. Desenhado no canvas, entÃ£o aparece na
  // transmissÃ£o e na gravaÃ§Ã£o (um iframe/dhtml nÃ£o entraria no stream).
  setPluginOverlay(spec = {}, segundos = 6) {
    const s = Math.max(1, Math.min(60, Number(segundos) || 6));
    const persistente = !!spec.persistente; // fica na tela atÃ© o plugin mandar esconder (ex.: cronÃ´metro)
    this.pluginOverlay = {
      titulo: String(spec.titulo || '').slice(0, 80),
      texto: String(spec.texto || '').slice(0, 240),
      cor: /^#[0-9a-f]{3,8}$/i.test(String(spec.cor || '')) ? String(spec.cor) : '#7c5cff',
      // 'caixa' (padrÃ£o, aviso central) ou 'banner' (lower third com nome e subtÃ­tulo)
      estilo: spec.estilo === 'banner' ? 'banner' : 'caixa',
      persistente,
      ate: persistente ? Number.POSITIVE_INFINITY : performance.now() + s * 1000,
    };
  }

  clearPluginOverlay() {
    this.pluginOverlay = null;
  }

  drawPluginOverlay(now) {
    const o = this.pluginOverlay;
    if (!o) return;
    if (o.estilo === 'banner') return this.drawPluginBanner(now);
    const { ctx, W, H } = this;
    const rem = Math.max(0, o.ate - now) / 1000;
    const alpha = Math.min(1, rem / 0.35); // fadinho no fim
    ctx.save();
    ctx.globalAlpha = alpha;
    const margem = Math.round(Math.min(W, H) * 0.045);
    const largura = Math.round(W * 0.62);
    const pad = Math.round(H * 0.022);
    ctx.font = `600 ${Math.round(H * 0.032)}px Inter, system-ui, sans-serif`;
    const linhas = [];
    let atual = '';
    const maxTexto = largura - pad * 2;
    for (const palavra of o.texto.split(/\s+/)) {
      const tent = atual ? `${atual} ${palavra}` : palavra;
      if (ctx.measureText(tent).width > maxTexto && atual) {
        linhas.push(atual);
        atual = palavra;
      } else atual = tent;
    }
    if (atual) linhas.push(atual);
    const alturaTitulo = o.titulo ? Math.round(H * 0.05) : 0;
    const alturaLinha = Math.round(H * 0.042);
    const altura = pad * 2 + alturaTitulo + linhas.length * alturaLinha;
    const x = Math.round((W - largura) / 2);
    const y = H - margem - altura;
    ctx.fillStyle = 'rgba(8,10,18,.88)';
    ctx.strokeStyle = o.cor;
    ctx.lineWidth = Math.max(2, Math.round(H * 0.004));
    const raio = Math.round(H * 0.018);
    ctx.beginPath();
    ctx.moveTo(x + raio, y);
    ctx.arcTo(x + largura, y, x + largura, y + altura, raio);
    ctx.arcTo(x + largura, y + altura, x, y + altura, raio);
    ctx.arcTo(x, y + altura, x, y, raio);
    ctx.arcTo(x, y, x + largura, y, raio);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    let cy = y + pad;
    if (o.titulo) {
      ctx.fillStyle = o.cor;
      ctx.font = `700 ${Math.round(H * 0.03)}px Inter, system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(this.fit(o.titulo, maxTexto), x + pad, cy);
      cy += alturaTitulo;
    }
    ctx.fillStyle = '#f4f4fa';
    ctx.font = `600 ${Math.round(H * 0.032)}px Inter, system-ui, sans-serif`;
    for (const linha of linhas) {
      ctx.fillText(linha, x + pad, cy);
      cy += alturaLinha;
    }
    ctx.restore();
  }

  // Banner de plugin (lower third): nome em destaque + mensagem como subtÃ­tulo, alinhado Ã  esquerda.
  // Usado por plugins de chat (ex.: "Banner do chat") sem tocar no sistema de banners do estÃºdio.
  drawPluginBanner(now) {
    const o = this.pluginOverlay;
    if (!o) return;
    const { ctx, W, H } = this;
    const rem = Math.max(0, o.ate - now) / 1000;
    const alpha = Math.min(1, rem / 0.35);
    ctx.save();
    ctx.globalAlpha = alpha;
    const margem = Math.round(Math.min(W, H) * 0.05);
    const largura = Math.min(Math.round(W * 0.56), Math.round(H * 1.05));
    const padX = Math.round(H * 0.035);
    const padY = Math.round(H * 0.026);
    const barra = Math.max(5, Math.round(W * 0.006));
    const fonteTitulo = Math.round(H * 0.036);
    const fonteTexto = Math.round(H * 0.028);
    const maxTexto = largura - padX * 2 - barra;
    // quebra o subtÃ­tulo em atÃ© 2 linhas
    ctx.font = `600 ${fonteTexto}px Inter, system-ui, sans-serif`;
    const linhas = [];
    let atual = '';
    for (const palavra of String(o.texto || '').split(/\s+/).filter(Boolean)) {
      const tent = atual ? atual + ' ' + palavra : palavra;
      if (ctx.measureText(tent).width > maxTexto && atual) {
        linhas.push(atual);
        atual = palavra;
        if (linhas.length >= 2) break;
      } else atual = tent;
    }
    if (atual && linhas.length < 2) linhas.push(atual);
    const alturaLinha = Math.round(fonteTexto * 1.35);
    const altura = padY * 2 + fonteTitulo + (linhas.length ? Math.round(fonteTexto * 0.45) + linhas.length * alturaLinha : 0);
    const x = margem;
    const y = H - margem - altura;
    ctx.fillStyle = 'rgba(6,8,14,.9)';
    const raio = Math.round(H * 0.012);
    ctx.beginPath();
    ctx.moveTo(x + raio, y);
    ctx.arcTo(x + largura, y, x + largura, y + altura, raio);
    ctx.arcTo(x + largura, y + altura, x, y + altura, raio);
    ctx.arcTo(x, y + altura, x, y, raio);
    ctx.arcTo(x, y, x + largura, y, raio);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = o.cor;
    ctx.fillRect(x, y, barra, altura);
    let cy = y + padY;
    ctx.textBaseline = 'top';
    if (o.titulo) {
      ctx.fillStyle = o.cor;
      ctx.font = `800 ${fonteTitulo}px Outfit, Inter, system-ui, sans-serif`;
      ctx.fillText(this.fit(o.titulo, maxTexto), x + barra + padX, cy);
      cy += fonteTitulo + Math.round(fonteTexto * 0.35);
    }
    ctx.fillStyle = '#f4f4fa';
    ctx.font = `500 ${fonteTexto}px Inter, system-ui, sans-serif`;
    for (const linha of linhas) {
      ctx.fillText(linha, x + barra + padX, cy);
      cy += alturaLinha;
    }
    ctx.restore();
  }

  // Legenda ao vivo no vÃ­deo, no estilo "roll-up" da TV: cada frase Ã© quebrada em linhas UMA vez e as linhas novas
  // entram por baixo empurrando as antigas para cima. Antes o texto inteiro era requebrado a cada frase nova e todas
  // as linhas mudavam de lugar (difÃ­cil de acompanhar). Sem fade: aparece e some de uma vez, como legenda de TV.
  // Fundo por linha (cada linha com sua faixa), que nÃ£o "pula" de largura como uma caixa Ãºnica.
  drawCaptions(now, tickerH, socialH, pos = { y: 'b', x: 'c' }, opts = {}) {
    const cc = this.cc;
    const st = cc.style || {};
    const items = [...(cc.items || (cc.text ? [{ id: 0, text: cc.text }] : []))];
    if (st.live && cc.partial) items.push({ id: 'p', text: cc.partial, partial: true });
    if (!items.length) return;
    // tempo na tela: o suficiente para ler a Ãºltima frase (mÃ­n. 4 s, ~70 ms por letra, mÃ¡x. 10 s)
    const last = items[items.length - 1];
    const hold = Math.min(10000, Math.max(4000, (last.text || '').length * 70));
    if (now - (cc.t || 0) > hold) return;
    const { ctx, W } = this;
    const H = this.H;
    const top = pos.y === 't';
    // tamanho pela faixa de interface (no 9:16 Ã© a faixa 16:9 ampliada, igual ao GC), mesmo quando fica no meio
    const fs = Math.round(this.uh() * ({ s: 0.042, m: 0.052, l: 0.066 }[st.size] || 0.052));
    const mx = W * 0.04;
    let maxW = W * (pos.x === 'c' ? 0.84 : 0.62);
    let customAnchorX = null;
    const lbBox = this._librasBox(tickerH);
    if (lbBox && pos.y !== 'm' && ((top && lbBox.y < H * 0.45) || (!top && lbBox.y + lbBox.h > H * 0.55))) {
      const gap = Math.round(W * 0.02);
      if (lbBox.x + lbBox.w / 2 >= W / 2) {
        const rightLimit = lbBox.x - gap;
        maxW = Math.min(maxW, Math.max(W * 0.34, rightLimit - mx));
        customAnchorX = pos.x === 'r' ? Math.max(mx, rightLimit - maxW) : mx;
      } else {
        const leftLimit = lbBox.x + lbBox.w + gap;
        maxW = Math.min(maxW, Math.max(W * 0.34, (W - mx) - leftLimit));
        customAnchorX = pos.x === 'r' ? W - mx - maxW : leftLimit;
      }
    }
    const maxLines = Math.max(1, Math.min(3, st.lines || 2));
    const upper = !!st.upper;
    const anim = st.anim || 'none';
    const fontCss = st.fontCss || 'Inter, "Segoe UI", sans-serif';
    const weight = anim === 'tiktok' || anim === 'pop' || st.font === 'impact' || st.font === 'arial' ? 900 : upper ? 800 : 700;
    ctx.save();
    ctx.font = `${weight} ${fs}px ${fontCss}`;
    // quebra de linha por frase, guardada em cache (cada visÃ£o tem tamanho prÃ³prio: PGM, vertical, retorno)
    const wrapKey = `${fs}|${maxW}|${upper}|${fontCss}`;
    if (this._ccWrapKey !== wrapKey) {
      this._ccWrapKey = wrapKey;
      this._ccWrap = new Map();
    }
    const wrap = (raw) => {
      const text = upper ? raw.toLocaleUpperCase('pt-BR') : raw;
      let got = this._ccWrap.get(text);
      if (got) return got;
      const lines = [];
      let cur = '';
      for (const w of text.split(/\s+/).filter(Boolean)) {
        const tryL = cur ? cur + ' ' + w : w;
        if (ctx.measureText(tryL).width <= maxW - fs || !cur) cur = tryL;
        else {
          lines.push(cur);
          cur = w;
        }
      }
      if (cur) lines.push(cur);
      got = lines.map((l) => ({ l, w: ctx.measureText(l).width }));
      if (this._ccWrap.size > 60) this._ccWrap.clear();
      this._ccWrap.set(text, got);
      return got;
    };
    const all = [];
    for (const it of items) for (const ln of wrap(it.text || '')) all.push({ ...ln, partial: it.partial });
    const lines = all.slice(-maxLines);
    if (!lines.length) {
      ctx.restore();
      return;
    }
    const lh = Math.round(fs * 1.42);
    const padX = Math.round(fs * 0.4);
    const blockH = lines.length * lh;
    const blockW = Math.min(maxW, Math.max(...lines.map((x) => x.w)) + padX * 2);
    const m = H * 0.045;
    // _bz (Ã¡rea do GC) vem em coordenadas absolutas do canvas; o vertical desenha numa faixa deslocada
    const ty = ctx.getTransform().f;
    const bz = this.banner && !this.banner.hiding ? this._bz : null;
    let y;
    if (pos.y === 'm') {
      y = (H - blockH) / 2;
    } else if (opts.verticalFull) {
      // 9:16: posição fixa no rodapé seguro; GC/letreiro não empurram a legenda para cima.
      y = top ? Math.round(H * 0.07) : Math.round(H - H * 0.17 - m - blockH);
    } else if (top) {
      y = m + (bz && bz.top ? Math.max(0, bz.y1 - ty) : 0) + (this.social?.opts?.pos === 'top' ? socialH : 0);
    } else {
      let bottom = H - m - (this.vertical ? 0 : tickerH) - (this.social?.opts?.pos !== 'top' ? socialH : 0);
      if (bz && !bz.top) bottom = Math.min(bottom, bz.y0 - ty - m * 0.4);
      y = bottom - blockH;
    }
    // Caixa de legenda com âncora fixa: o texto cresce sempre para a direita, sem recentralizar
    // cada linha. No estilo fechado (closed caption), a primeira palavra não pode "andar" a cada parcial.
    const anchorX = customAnchorX !== null ? customAnchorX : (pos.x === 'l' ? mx : pos.x === 'r' ? W - mx - maxW : (W - maxW) / 2);
    const bgc = hexToRgb(/^#[0-9a-f]{6}$/i.test(st.bgColor || '') ? st.bgColor : '#000000');
    const bgA = st.bg ?? 0.72;
    const r = Math.round(fs * 0.18);
    if (anim !== 'none') {
      try {
        this.drawCaptionStyled(ctx, { st, lines, x: anchorX, y, lh, fs, maxW, padX, r, bgc, bgA, now, t0: cc.t, blockH });
        ctx.restore();
        return;
      } catch (e) {
        // Um estilo novo nunca pode derrubar o programa: volta ao desenho padrão.
        console.warn('[legenda] estilo animado falhou; usando padrão:', e?.message || e);
        ctx.restore();
        ctx.save();
        ctx.font = `${upper ? 800 : 700} ${fs}px ${fontCss}`;
      }
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((ln, i) => {
      const w = Math.min(maxW, ln.w + padX * 2);
      const lx = anchorX;
      const ly = y + i * lh;
      if (bgA > 0) {
        ctx.fillStyle = `rgba(${bgc[0]},${bgc[1]},${bgc[2]},${bgA})`;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(lx, ly, w, lh, r);
        else ctx.rect(lx, ly, w, lh);
        ctx.fill();
      }
      // sem fundo, a sombra/contorno garante a leitura sobre qualquer imagem
      if (bgA < 0.5 && !this.lowPower) {
        if (this.brand?.shadows !== false && !this.liteRender) {
          ctx.shadowColor = 'rgba(0,0,0,.85)';
          ctx.shadowBlur = fs * 0.18;
        }
        ctx.lineWidth = Math.max(2, fs * 0.08);
        ctx.strokeStyle = 'rgba(0,0,0,.8)';
        ctx.strokeText(ln.l, lx + padX, ly + lh / 2);
      }
      ctx.fillStyle = st.color || '#fff';
      ctx.globalAlpha = ln.partial ? 0.85 : 1;
      ctx.fillText(ln.l, lx + padX, ly + lh / 2);
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    });
    ctx.restore();
  }

  // Estilos animados de legenda (presets estilo OpusClip). O caminho padrão continua
  // sendo o desenho de linha acima; este método só entra quando há animação escolhida.
  drawCaptionStyled(ctx, { st, lines, x, y, lh, fs, maxW, padX, r, bgc, bgA, now, t0, blockH }) {
    const easeOut = (v) => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3);
    const anim = st.anim || 'none';
    const age = Math.max(0, now - (t0 || now));
    const enter = Math.min(1, age / 240);
    const accent = st.accent || '#ffe14d';
    const color = st.color || '#fff';
    const total = lines.reduce((n, ln) => n + (ln.l ? ln.l.split(/\s+/).filter(Boolean).length : 0), 0) || 1;
    const karaoke = Math.min(total, Math.ceil((age / Math.max(400, total * Math.max(80, Number(st.wordMs) || 170))) * total));
    let scale = 1;
    let alpha = 1;
    if (anim === 'pop') {
      scale = 0.88 + 0.12 * easeOut(enter);
      alpha = 0.35 + 0.65 * enter;
    }
    if (anim === 'slide') alpha = 0.35 + 0.65 * enter;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (anim === 'pop') {
      const cx = x + maxW / 2;
      const cy = y + blockH / 2;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
    }
    ctx.globalAlpha = alpha;
    let seen = 0;
    lines.forEach((ln, i) => {
      const words = String(ln.l || '').split(/\s+/).filter(Boolean);
      const count = words.length;
      const lineOffset = anim === 'slide' ? (1 - easeOut(enter)) * fs * 0.45 : 0;
      const bounce = anim === 'bounce' ? Math.sin(Math.min(1, enter) * Math.PI * 2) * fs * 0.08 : 0;
      const ly = y + i * lh + lineOffset + bounce;
      const w = Math.min(maxW, ln.w + padX * 2);
      if (anim !== 'tiktok' && bgA > 0) {
        ctx.save();
        ctx.globalAlpha = alpha * (ln.partial ? 0.85 : 1);
        ctx.fillStyle = `rgba(${bgc[0]},${bgc[1]},${bgc[2]},${bgA})`;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, ly, w, lh, r);
        else ctx.rect(x, ly, w, lh);
        ctx.fill();
        ctx.restore();
      }
      let wx = x + padX;
      const space = ctx.measureText(' ').width;
      words.forEach((word, wi) => {
        const ww = Math.max(1, ctx.measureText(word).width);
        const globalIndex = seen + wi;
        let wordColor = color;
        if (anim === 'karaoke' && globalIndex < karaoke) wordColor = accent;
        if (anim === 'tiktok' && globalIndex < karaoke) wordColor = accent;
        ctx.save();
        if (anim === 'tiktok') {
          const pillW = ww + fs * 0.34;
          const pillH = fs * 1.06;
          const py = ly + (lh - pillH) / 2;
          ctx.fillStyle = 'rgba(5,8,16,.9)';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(wx - fs * 0.08, py, pillW, pillH, fs * 0.12);
          else ctx.rect(wx - fs * 0.08, py, pillW, pillH);
          ctx.fill();
          ctx.strokeStyle = accent;
          ctx.globalAlpha = alpha * 0.7;
          ctx.lineWidth = Math.max(1, fs * 0.04);
          ctx.stroke();
          ctx.globalAlpha = alpha;
        }
        const wordAge = Math.max(0, age - globalIndex * 45);
        const wordEnter = Math.min(1, wordAge / 180);
        if (anim === 'pop' || anim === 'tiktok') {
          const sc = 0.82 + 0.18 * easeOut(wordEnter);
          ctx.translate(wx + ww / 2, ly + lh / 2);
          ctx.scale(sc, sc);
          ctx.translate(-(wx + ww / 2), -(ly + lh / 2));
          ctx.globalAlpha = alpha * (0.35 + 0.65 * easeOut(wordEnter));
        }
        if (anim === 'bounce') ctx.translate(0, Math.sin(age * 0.008 + wi * 0.7) * fs * 0.025 * (1 - enter));
        if (anim === 'neon' && this.brand?.shadows !== false && !this.lowPower && !this.liteRender) {
          ctx.shadowColor = accent;
          ctx.shadowBlur = fs * (0.25 + 0.12 * Math.sin(now / 220));
        }
        ctx.fillStyle = wordColor;
        ctx.fillText(word, wx, ly + lh / 2 + fs * 0.04);
        ctx.restore();
        wx += ww + space;
      });
      seen += count;
    });
    ctx.restore();
  }

  // No modo vertical, textos/GC/letreiro sÃ£o desenhados numa faixa 16:9 virtual (largura total),
  // na parte de cima ou acima da zona de interface do TikTok/Instagram (embaixo).
  scoped(top, fn) {
    if (!this.vertical) return fn();
    const { ctx, W, H } = this;
    const U = this.uh();
    ctx.save();
    ctx.translate(0, top ? Math.round(H * 0.07) : Math.round(H - U - H * 0.17));
    this.H = U;
    try {
      return fn();
    } finally {
      this.H = H;
      ctx.restore();
    }
  }

  // item mais acima na posiÃ§Ã£o (x, y) em pixels do canvas (para arrastar/redimensionar no programa ou prévia)
  hitEntry(x, y) {
    for (let i = this._order.length - 1; i >= 0; i--) {
      const key = this._order[i];
      const a = this.anim.get(key);
      if (!a || a.a <= 0.3) continue;
      const srcId = a.srcId || key;
      const valid = this.freeScene ? this.hasRenderSource(srcId) : (this.stage.includes(srcId) || this.hasRenderSource(srcId));
      if (valid && x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h) {
        return { key, srcId, slotIdx: a.slotIdx ?? i, rect: { x: a.x, y: a.y, w: a.w, h: a.h } };
      }
    }
    return null;
  }

  hit(x, y) {
    return this.hitEntry(x, y)?.srcId || null;
  }

  drawCover(img, x, y, w, h, sw, sh, contain = false, focus = null, adjust = null) {
    if (!sw || !sh) return;
    const { ctx } = this;
    if (adjust) {
      drawFramed(ctx, img, x, y, w, h, sw, sh, adjust);
      return;
    }
    if (contain) {
      const sc = Math.min(w / sw, h / sh);
      const dw = sw * sc;
      const dh = sh * sc;
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      return;
    }
    // O crop precisa manter a proporÃ§Ã£o do destino. Um fator extra no vertical (ex.: 0.9)
    // fazia cw/ch divergirem de w/h e esticava a imagem 16:9 dentro do 9:16.
    const sc = Math.max(w / sw, h / sh) * (focus?.z || 1);
    const cw = Math.min(sw, w / sc);
    const ch = Math.min(sh, h / sc);
    // foco (enquadramento automÃ¡tico): centraliza o recorte no ponto pedido, sem sair da imagem
    const fx = focus ? focus.x * sw : sw / 2;
    const fy = focus ? focus.y * sh : sh / 2;
    const sx = Math.max(0, Math.min(sw - cw, fx - cw / 2));
    const sy = Math.max(0, Math.min(sh - ch, fy - ch / 2));
    ctx.drawImage(img, sx, sy, cw, ch, x, y, w, h);
  }

  // Blur background cache: apply the expensive filter once, at low resolution,
  // and reuse it for a few frames instead of filtering the full canvas every frame.
  blurredCover(el, x, y, w, h, sw, sh, key = '', brightness = 0.42) {
    if (!el || !(sw > 0 && sh > 0) || !(w > 0 && h > 0)) return;
    const maxDim = 640;
    const k = Math.min(1, maxDim / Math.max(w, h));
    const q = 8;
    const cw = Math.max(q, Math.round((w * k) / q) * q);
    const ch = Math.max(q, Math.round((h * k) / q) * q);
    const cacheKey = `${key}|${cw}x${ch}`;
    let c = this._blurCache.get(cacheKey);
    const now = performance.now();
    if (!c || c.canvas.width !== cw || c.canvas.height !== ch || c.el !== el) {
      c = { canvas: mkCanvas(cw, ch), el, at: -Infinity };
      this._blurCache.set(cacheKey, c);
    }
    if (now - c.at > 120) {
      const b = c.canvas.getContext('2d', { alpha: false });
      b.globalAlpha = 1;
      b.fillStyle = '#000';
      b.fillRect(0, 0, cw, ch);
      const sc = Math.max(cw / sw, ch / sh);
      const cropW = cw / sc;
      const cropH = ch / sc;
      const sx = Math.max(0, (sw - cropW) / 2);
      const sy = Math.max(0, (sh - cropH) / 2);
      b.filter = `blur(${Math.max(2, 26 * k)}px) brightness(${brightness}) saturate(.9)`;
      try { b.drawImage(el, sx, sy, cropW, cropH, 0, 0, cw, ch); } catch { }
      b.filter = 'none';
      c.at = now;
    }
    this.ctx.drawImage(c.canvas, x, y, w, h);
  }

  fitText(text, maxW, font) {
    const raw = String(text || '');
    const key = `${font}|${Math.max(1, Math.round(maxW / 4))}|${raw}`;
    let out = this._textCache.get(key);
    if (out !== undefined) return out;
    const ctx = this.ctx;
    const prevFont = ctx.font;
    ctx.font = font;
    out = raw;
    let guard = 0;
    while (ctx.measureText(out + '...').width > maxW && out.length > 3 && guard++ < 80) out = out.slice(0, -2) + '...';
    ctx.font = prevFont;
    if (this._textCache.size > 600) this._textCache.delete(this._textCache.keys().next().value);
    this._textCache.set(key, out);
    return out;
  }

  textWidth(text, font) {
    const key = `${font}|${text}`;
    let w = this._textWidthCache.get(key);
    if (w !== undefined) return w;
    const ctx = this.ctx;
    const prevFont = ctx.font;
    ctx.font = font;
    w = ctx.measureText(text).width || 1;
    ctx.font = prevFont;
    if (this._textWidthCache.size > 600) this._textWidthCache.delete(this._textWidthCache.keys().next().value);
    this._textWidthCache.set(key, w);
    return w;
  }

  // Name tag bitmap: draw text/rounded background once and reuse the sprite.
  nameTagSprite(text, fs, style, color, lite) {
    const fg = luminance(color) > 0.6 ? '#111' : '#fff';
    const key = `${style}|${Math.round(fs * 10)}|${text}|${color}|${lite ? 1 : 0}`;
    let s = this._tagSpriteCache.get(key);
    if (s) return s;
    const padX = fs * 0.7;
    const padY = fs * 0.42;
    const bh = fs + padY * 2;
    const measure = Math.max(1, this.textWidth(text, `600 ${fs}px Inter, sans-serif`));
    const bw = style === 'minimal' ? measure : measure + padX * 2;
    const scale = 2;
    const canvas = mkCanvas(Math.max(2, Math.ceil(bw * scale)), Math.max(2, Math.ceil(bh * scale)));
    const g = canvas.getContext('2d');
    g.scale(scale, scale);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = `600 ${fs}px Inter, sans-serif`;
    if (style === 'minimal') {
      if (!lite) {
        g.shadowColor = 'rgba(0,0,0,.8)';
        g.shadowBlur = fs * 0.5;
      }
      g.fillStyle = '#fff';
      g.fillText(text, 0, bh / 2);
    } else {
      roundRectPath(g, 0, 0, bw, bh, style === 'block' ? fs * 0.12 : bh / 2);
      g.fillStyle = rgb(color, 0.92);
      g.fill();
      g.fillStyle = fg;
      g.fillText(text, padX, bh / 2 + fs * 0.03);
    }
    s = { canvas, bw, bh };
    if (this._tagSpriteCache.size > 400) this._tagSpriteCache.delete(this._tagSpriteCache.keys().next().value);
    this._tagSpriteCache.set(key, s);
    return s;
  }

  // Guarda o Ãºltimo quadro bom de uma mÃ­dia (vÃ­deo/replay) para segurar a imagem durante seeks.
  cacheFrame(id, el, vw, vh) {
    const now = performance.now();
    // Paused video does not change; the last good frame is enough for seeks.
    if (el.paused && this._frameCache.has(id)) return;
    // Update the fallback frame slowly during playback; it is only needed if a
    // seek empties the surface. Re-rendering it every 120 ms competed with video.
    if (now - (this._frameCacheAt.get(id) || 0) < 400) return;
    const scale = Math.min(1, 960 / vw, 540 / vh);
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));
    let c = this._frameCache.get(id);
    if (!c) {
      c = document.createElement('canvas');
      this._frameCache.set(id, c);
    }
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    try {
      c.getContext('2d').drawImage(el, 0, 0, w, h);
      this._frameCacheAt.set(id, now);
    } catch { }
  }

  drawTile(s, a, color) {
    const { ctx, H } = this;
    const brand = this.brand;
    const r = a.full ? 0 : (brand.corner ?? 14) * (H / 720);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, a.a)) * (a.opacity ?? 1);
    if (a.rotation) {
      const cx = a.x + a.w / 2;
      const cy = a.y + a.h / 2;
      ctx.translate(cx, cy);
      ctx.rotate((a.rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }
    const isNested = s.kind === 'scene';
    if (s.kind === 'ar' && !this.isNested) this._drewArSource = true;
    const shape = a.shape === 'circle' || a.shape === 'oval' ? a.shape : null;
    const useAlphaCanvas = (s.kind === 'browser' || s.kind === 'ar') && !!s.transparent && s.canvasEl instanceof HTMLCanvasElement;
    const alphaSrc = s.kind === 'image' || s.kind === 'scene' || ((s.kind === 'browser' || s.kind === 'ar') && !!s.transparent);
    const shadowOff = alphaSrc || brand.shadows === false || (this.freeScene ? a.shadow === false : (a.shadow === false || this.noShadowIds?.has(a.srcId || s.id)));
    if (!shadowOff && !a.full && !isNested && !this.lowPower && !this.liteRender) {
      ctx.shadowColor = 'rgba(0,0,0,.45)';
      ctx.shadowBlur = H * 0.03;
      ctx.shadowOffsetY = H * 0.008;
    }
    const circD = shape === 'circle' ? Math.max(2, Math.min(a.w, a.h)) : 0;
    const drawX = shape === 'circle' ? a.x + (a.w - circD) / 2 : a.x;
    const drawY = shape === 'circle' ? a.y + (a.h - circD) / 2 : a.y;
    const drawW = shape === 'circle' ? circD : a.w;
    const drawH = shape === 'circle' ? circD : a.h;
    if (shape === 'circle') {
      ctx.beginPath();
      ctx.arc(drawX + circD / 2, drawY + circD / 2, circD / 2, 0, Math.PI * 2);
      ctx.closePath();
    } else if (shape === 'oval') {
      ctx.beginPath();
      ctx.ellipse(a.x + a.w / 2, a.y + a.h / 2, Math.max(1, a.w / 2), Math.max(1, a.h / 2), 0, 0, Math.PI * 2);
      ctx.closePath();
    } else {
      roundRectPath(ctx, a.x, a.y, a.w, a.h, isNested || alphaSrc ? 0 : r);
    }
    if (!isNested && !alphaSrc) {
      ctx.fillStyle = '#0d0d14';
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.clip();

    const el = useAlphaCanvas ? s.canvasEl : s.el;
    const isImg = el instanceof HTMLImageElement;
    const isCanvas = el instanceof HTMLCanvasElement;
    const vw = isImg ? el?.naturalWidth : (isCanvas ? el?.width : el?.videoWidth);
    const vh = isImg ? el?.naturalHeight : (isCanvas ? el?.height : el?.videoHeight);
    const ready = el && vw > 0 && (isImg || isCanvas || el.readyState >= 2);
    const seeking = !isImg && !isCanvas && !!el?.seeking;
    const fillVerticalFit = this.vertical && this.layout === 'vfill';
    const baseContain = isNested || fillVerticalFit || s.remoteScreen || s.kind === 'screen' || s.kind === 'media' || s.kind === 'image' || s.kind === 'browser' || s.kind === 'ar';
    const baseAdjust = a.adjust != null ? normalizeAdjust(a.adjust) : (s.adjust ? normalizeAdjust(s.adjust) : null);
    const hasSlotCrop = !!(a.crop && (a.crop.l || a.crop.r || a.crop.t || a.crop.b));
    let adjust = baseAdjust;
    if (hasSlotCrop && !isNested) {
      const base = baseAdjust || normalizeAdjust({ fit: baseContain ? 'contain' : 'cover' });
      const c = base.crop;
      // Combina o corte por slot (Alt + arrastar canto, estilo OBS) sobre o corte base da fonte,
      // preservando o modo contain/cover original para não dar zoom/salto ao cortar.
      adjust = normalizeAdjust({
        ...base,
        fit: baseAdjust ? baseAdjust.fit : (baseContain ? 'contain' : 'cover'),
        crop: {
          l: c.l + (1 - c.l - c.r) * (+a.crop.l || 0),
          r: c.r + (1 - c.l - c.r) * (+a.crop.r || 0),
          t: c.t + (1 - c.t - c.b) * (+a.crop.t || 0),
          b: c.b + (1 - c.t - c.b) * (+a.crop.b || 0),
        },
      });
    }
    // No vertical "Tela cheia", encaixa o quadro inteiro (com fundo desfocado) em vez de cortar
    // as laterais de um vÃ­deo 16:9. Ajuste manual de corte continua mandando quando existe.
    const autoPortrait = !isNested && !shape && isAutoPortrait({ source: s, vw, vh, vertical: this.vertical, adjust });
    const contain = isNested ? true : (shape && !((s.kind === 'browser' || s.kind === 'ar') && s.transparent) ? false : sourceContain({ source: s, vw, vh, vertical: this.vertical, adjust, baseContain }));
    const hasCache = s.kind === 'media' && !s.camOff && this._frameCache.has(s.id);
    // Durante o seek, segura o Ãºltimo quadro bom mesmo que o readyState ainda esteja 2 (superfÃ­cie pode estar vazia).
    if (ready && !s.camOff && !(seeking && hasCache)) {
      // Guarda o quadro bom continuamente (a 120 ms) para o seek nÃ£o cair no avatar de iniciais.
      if (s.kind === 'media' && !isImg && !isCanvas) this.cacheFrame(s.id, el, vw, vh);
      if (isNested) {
        if (hasSlotCrop) {
          const cl = Math.max(0, Math.min(0.95, +a.crop.l || 0));
          const cr = Math.max(0, Math.min(0.95, +a.crop.r || 0));
          const ct = Math.max(0, Math.min(0.95, +a.crop.t || 0));
          const cb = Math.max(0, Math.min(0.95, +a.crop.b || 0));
          const cw = Math.max(1, vw * Math.max(0.04, 1 - cl - cr));
          const ch = Math.max(1, vh * Math.max(0.04, 1 - ct - cb));
          ctx.drawImage(el, vw * cl, vh * ct, cw, ch, drawX, drawY, drawW, drawH);
        } else {
          ctx.drawImage(el, drawX, drawY, drawW, drawH);
        }
      } else {
        if (contain && !alphaSrc) {
          const mediaAspectDiff = s.kind === 'media' && !s.camOff && !isImg && vw > 0 && vh > 0 && drawW > 0 && drawH > 0
            && Math.abs((vw / vh) / (drawW / drawH) - 1) > 0.12;
          if (autoPortrait || mediaAspectDiff || (this.vertical && !isImg && vw / vh > a.w / a.h * 1.05)) {
            // Retrato no palco horizontal (ou 16:9 dentro de 9:16, ou vídeo/playlist vertical): preenche com o
            // próprio quadro desfocado e mostra o vídeo inteiro, sem barras pretas.
            this.blurredCover(el, drawX, drawY, drawW, drawH, vw, vh, `v:${s.id}`);
          } else {
            ctx.fillStyle = '#000';
            ctx.fillRect(drawX, drawY, drawW, drawH);
          }
        }
        const fx = !contain && this.vfx && s.kind === 'camera' && !isImg && !isCanvas ? this.vfx.frame(s.id, el) : null;
        const gFocus = !contain && s.kind === 'camera' ? this.vfx?.globalFocus?.(s.id, el, { vertical: this.vertical }) || null : null;
        const focus = gFocus || fx?.focus || null;
        // Com enquadramento automÃ¡tico ativo, o foco/zoom assume o corte; sem foco, mantÃ©m o ajuste manual.
        if (fx) this.drawCover(fx.img, drawX, drawY, drawW, drawH, fx.w, fx.h, false, focus, focus ? null : adjust);
        else this.drawCover(el, drawX, drawY, drawW, drawH, vw, vh, contain, focus, adjust);
      }
    } else if (hasCache) {
      // Seek/rebuffer: mostra o Ãºltimo quadro bom em vez do desenho de iniciais.
      const c = this._frameCache.get(s.id);
      if (contain) {
        const cacheAspectDiff = s.kind === 'media' && !s.camOff && c.width > 0 && c.height > 0 && a.w > 0 && a.h > 0
          && Math.abs((c.width / c.height) / (a.w / a.h) - 1) > 0.12;
        if (autoPortrait || cacheAspectDiff || (this.vertical && c.width / c.height > a.w / a.h * 1.05)) {
          this.blurredCover(c, a.x, a.y, a.w, a.h, c.width, c.height, `vcache:${s.id}`);
        } else {
          ctx.fillStyle = '#000';
          ctx.fillRect(a.x, a.y, a.w, a.h);
        }
      }
      this.drawCover(c, a.x, a.y, a.w, a.h, c.width, c.height, contain, null, adjust);
    } else if (s.kind === 'media' && s.camOff && el) {
      this.drawAudioViz(s, a, color);
    } else {
      // avatar com iniciais
      const g = ctx.createLinearGradient(a.x, a.y, a.x + a.w, a.y + a.h);
      g.addColorStop(0, rgb(mix(color, [20, 20, 30], 0.75)));
      g.addColorStop(1, rgb(mix(color, [10, 10, 16], 0.88)));
      ctx.fillStyle = g;
      ctx.fillRect(a.x, a.y, a.w, a.h);
      const rad = Math.min(a.w, a.h) * 0.2;
      ctx.beginPath();
      ctx.arc(a.x + a.w / 2, a.y + a.h / 2, rad, 0, Math.PI * 2);
      ctx.fillStyle = rgb(color);
      ctx.fill();
      ctx.fillStyle = luminance(color) > 0.6 ? '#111' : '#fff';
      ctx.font = `700 ${rad * 0.8}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const ini = s.kind === 'uvc' ? 'UVC' : String(s.label || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
      ctx.fillText(ini || '?', a.x + a.w / 2, a.y + a.h / 2 + rad * 0.04);
    }
    ctx.restore();

    const nameOn = isNested ? false : (s.kind === 'media' ? brand.showMediaNames !== false : brand.showNames);
    if (nameOn && s.label && s.kind !== 'image' && a.a > 0.3) {
      const na = shape === 'circle' ? { ...a, x: drawX, y: drawY, w: drawW, h: drawH } : a;
      this.drawNameTag(s.label, na, color);
    }
  }

  // MÃ­dia sÃ³ de Ã¡udio: barras animadas + tÃ­tulo + progresso (leve, sem analisador; pulsa sÃ³ enquanto toca).
  drawAudioViz(s, a, color) {
    const { ctx } = this;
    const el = s.el;
    const playing = !el.paused && !el.ended;
    const g = ctx.createLinearGradient(a.x, a.y, a.x + a.w, a.y + a.h);
    g.addColorStop(0, rgb(mix(color, [40, 20, 80], 0.6)));
    g.addColorStop(1, rgb(mix(color, [8, 8, 18], 0.9)));
    ctx.fillStyle = g;
    ctx.fillRect(a.x, a.y, a.w, a.h);
    const n = 28;
    const bw = a.w * 0.6 / n;
    const baseY = a.y + a.h * 0.58;
    const maxH = a.h * 0.36;
    const t = performance.now() / 1000;
    for (let i = 0; i < n; i++) {
      const env = 0.35 + 0.65 * Math.sin((i / (n - 1)) * Math.PI); // mais alto no centro
      const wave = 0.5 + 0.5 * Math.sin(t * 5.2 + i * 0.9) * Math.sin(t * 2.3 + i * 0.37);
      const v = playing ? 0.12 + 0.88 * Math.abs(wave) * env : 0.06;
      const h = Math.max(3, maxH * v);
      const x = a.x + a.w * 0.2 + i * bw;
      ctx.fillStyle = `hsla(${265 + i * 3},90%,${62 + v * 16}%,${playing ? 0.95 : 0.4})`;
      roundRectPath(ctx, x + bw * 0.15, baseY - h, bw * 0.7, h * 2, bw * 0.35);
      ctx.fill();
    }
    const fs = Math.max(10, Math.min(a.h * 0.075, a.w * 0.05));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.font = `700 ${fs}px Inter, sans-serif`;
    let title = String(s.label || '').replace(/^[^\p{L}\p{N}]+/u, '');
    while (ctx.measureText(title).width > a.w * 0.85 && title.length > 3) title = title.slice(0, -2) + '…';
    ctx.fillText('♪ ' + title, a.x + a.w / 2, a.y + a.h * 0.2);
    if (el.duration > 0) {
      const px = a.x + a.w * 0.2, pw = a.w * 0.6, py = a.y + a.h * 0.88;
      ctx.fillStyle = 'rgba(255,255,255,.2)';
      ctx.fillRect(px, py, pw, Math.max(2, a.h * 0.008));
      ctx.fillStyle = 'hsl(268 90% 70%)';
      ctx.fillRect(px, py, pw * Math.min(1, el.currentTime / el.duration), Math.max(2, a.h * 0.008));
    }
  }

  drawNameTag(label, a, color) {
    const { ctx, H } = this;
    const style = this.brand.nameStyle;
    const scale = Math.max(0.55, Math.min(1, a.h / (H * 0.45)));
    const fs = (this.vertical ? this.uh() * 0.034 : H * 0.026) * scale;
    const padX = fs * 0.7;
    const padY = fs * 0.42;
    ctx.save();
    ctx.globalAlpha = Math.min(1, a.a);
    const font = `600 ${fs}px Inter, sans-serif`;
    const maxW = a.w * 0.8;
    const text = this.fitText(label, maxW, font);
    const tw = this.textWidth(text, font);
    const bw = tw + padX * 2;
    const bh = fs + padY * 2;
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const off = fs * 0.6;
    const x = a.x + off;
    const lowTile = this.vertical && a.y + a.h >= H - 2; // em 9:16 o nome de quem ocupa o rodapÃ© vai para o topo (embaixo ficam GC e a interface do app)
    let y = lowTile ? a.y + H * 0.075 : a.y + a.h - off - bh;
    // a tarja nÃ£o fica embaixo do banner: sobe para cima dele (ou vai para o topo da imagem)
    const bz = this.banner && !this.banner.hiding ? this._bz : null;
    const hitsBanner = (yy) => bz && x < bz.x1 && x + bw > bz.x0 && yy < bz.y1 + off * 0.5 && yy + bh > bz.y0 - off * 0.5;
    if (hitsBanner(y)) {
      const cands = bz.top ? [bz.y1 + off, a.y + a.h - off - bh] : [bz.y0 - off - bh, a.y + off];
      y = cands.find((yy) => yy >= a.y && yy + bh <= a.y + a.h && !hitsBanner(yy)) ?? y;
    }
    const sprite = this.nameTagSprite(text, fs, style, color, this.lowPower || this.liteRender || this.brand?.shadows === false);
    ctx.drawImage(sprite.canvas, x, y, sprite.bw, sprite.bh);
    ctx.restore();
  }

  drawReplayBug(now) {
    const ctx = this.ctx;
    const text = String(this.replayBugText || 'REPLAY').slice(0, 32);

    ctx.save();
    const vertical = !!this.vertical;
    const totalH = vertical ? 28 : 34;
    const padX = vertical ? 8 : 10;
    const icon = vertical ? 16 : 20;
    ctx.font = `900 ${vertical ? 13 : 15}px "Inter", -apple-system, sans-serif`;
    const textW = ctx.measureText(text).width;
    const totalW = Math.round(padX * 2 + icon + 8 + textW);

    const x = vertical ? 14 : 18;
    const y = vertical ? 24 : 14;

    // Selo vermelho de replay, grande o bastante para ser lido no PGM/stream.
    if (this.brand?.shadows !== false && !this.lowPower && !this.liteRender) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
    }
    const bgGrad = ctx.createLinearGradient(x, y, x + totalW, y + totalH);
    bgGrad.addColorStop(0, '#ef4444');
    bgGrad.addColorStop(1, '#b91c1c');
    ctx.fillStyle = bgGrad;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, x, y, totalW, totalH, 6);
    ctx.fill();
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;

    // Ãcone: seta circular de replay + triÃ¢ngulo de play, em branco.
    const cx = x + padX + icon / 2;
    const cy = y + totalH / 2;
    const r = icon / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = Math.max(2, r * 0.22);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.66, -0.25 * Math.PI, 1.25 * Math.PI);
    ctx.stroke();
    const ax = Math.cos(1.25 * Math.PI) * r * 0.66;
    const ay = Math.sin(1.25 * Math.PI) * r * 0.66;
    ctx.beginPath();
    ctx.moveTo(ax + 1, ay - 4);
    ctx.lineTo(ax + 4.5, ay + 1.5);
    ctx.lineTo(ax - 2.5, ay + 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.3);
    ctx.lineTo(r * 0.36, 0);
    ctx.lineTo(-r * 0.2, r * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${vertical ? 13 : 15}px "Inter", -apple-system, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, x + padX + icon + 8, cy + 0.5);
    ctx.restore();
  }

  // Stinger de replay no PGM: painÃ©is entram/saem cobrindo a tela, com o selo no centro.
  triggerReplayWipe(kind = 'in', ms = 520) {
    this.replayWipe = { t0: performance.now(), ms: Math.max(120, Math.min(5000, Number(ms) || 520)), kind };
  }

  drawReplayWipe(now) {
    const w = this.replayWipe;
    if (!w) return;
    const p = (now - w.t0) / w.ms;
    if (p >= 1) {
      this.replayWipe = null;
      return;
    }
    const ctx = this.ctx;
    const W = this.W;
    const H = this.H;
    // 0 â†’ cobre â†’ 0 (fecha no primeiro meio, abre no segundo)
    const cover = p < 0.5 ? p * 2 : (1 - p) * 2;
    const eased = cover * cover * (3 - 2 * cover);
    const panelH = (H / 2) * eased;

    ctx.save();
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(8, 6, 14, 0.98)');
    grad.addColorStop(0.5, 'rgba(20, 12, 32, 0.98)');
    grad.addColorStop(1, 'rgba(8, 6, 14, 0.98)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, panelH);
    ctx.fillRect(0, H - panelH, W, panelH);

    // Faixa vermelha fina na borda dos painÃ©is
    ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
    ctx.fillRect(0, panelH - Math.max(1, H * 0.003), W, Math.max(1, H * 0.003));
    ctx.fillRect(0, H - panelH, W, Math.max(1, H * 0.003));

    const alpha = Math.min(1, eased * 1.4);
    if (alpha > 0.02) {
      ctx.globalAlpha = alpha;
      const isOut = w.kind === 'out';
      const text = isOut ? 'AO VIVO' : (this.replayBugText || 'REPLAY');
      const size = Math.round(H * 0.085);
      ctx.font = `900 ${size}px "Inter", -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      if (this.brand?.shadows !== false && !this.lowPower && !this.liteRender) {
        ctx.shadowColor = 'rgba(239, 68, 68, 0.65)';
        ctx.shadowBlur = size * 0.35;
      }
      ctx.fillText(text, W / 2, H / 2);
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.font = `700 ${Math.round(size * 0.22)}px "Inter", -apple-system, sans-serif`;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
      ctx.fillText(isOut ? (window.CDi18n?.t?.('RETORNANDO PARA O SINAL AO VIVO') || 'RETORNANDO PARA O SINAL AO VIVO') : 'INSTANT REPLAY', W / 2, H / 2 + size * 0.78);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // Recebe do console o estado do VAR (linhas/carimbo) em coordenadas 0..1.
  setVarOverlay(data) {
    this.varOverlay = data ? {
      on: data.on !== false,
      lines: data.lines || [],
      stamp: data.stamp || null,
      status: data.status || null,
      lens: data.lens || null,
    } : null;
  }

  drawVarOverlayPgm() {
    const v = this.varOverlay;
    if (!v?.on) return;
    const ctx = this.ctx;
    const W = this.W;
    const H = this.H;
    // Lupa: copia a regiÃ£o do prÃ³prio canvas (antes de desenhar as linhas) e amplia em cÃ­rculo.
    if (v.lens) {
      const lx = Math.max(0, Math.min(1, Number(v.lens.x) || 0.5)) * W;
      const ly = Math.max(0, Math.min(1, Number(v.lens.y) || 0.5)) * H;
      const r = Math.max(24, Math.min(W, H) * Math.max(0.03, Math.min(0.3, Number(v.lens.r) || 0.12)));
      const z = Math.max(1.2, Math.min(8, Number(v.lens.zoom) || 4));
      const src = (r * 2) / z;
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.clip();
      try {
        ctx.drawImage(ctx.canvas, lx - src / 2, ly - src / 2, src, src, lx - r, ly - r, r * 2, r * 2);
      } catch { }
      ctx.restore();
      ctx.strokeStyle = '#d9a036';
      ctx.lineWidth = Math.max(2, W * 0.002);
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.save();
    for (const line of v.lines || []) {
      let x1;
      let y1;
      let x2;
      let y2;
      if (Number.isFinite(Number(line.x1))) {
        x1 = Number(line.x1) * W;
        y1 = Number(line.y1) * H;
        x2 = Number(line.x2) * W;
        y2 = Number(line.y2) * H;
      } else {
        x1 = x2 = Math.max(0, Math.min(1, Number(line.x) || 0)) * W;
        y1 = 0;
        y2 = H;
      }
      ctx.strokeStyle = line.color || '#00d2ff';
      ctx.lineWidth = Math.max(2, W * 0.0018);
      ctx.setLineDash([W * 0.008, W * 0.005]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (line.label) {
        const fs = Math.round(H * 0.024);
        ctx.font = '900 ' + fs + 'px "Inter", -apple-system, sans-serif';
        const tw = ctx.measureText(line.label).width + fs;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        ctx.fillStyle = line.color || '#00d2ff';
        ctx.fillRect(mx - tw / 2, my - fs * 0.75, tw, fs * 1.5);
        ctx.fillStyle = '#000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(line.label, mx, my);
      }
    }
    if (v.status?.text) {
      const fs = Math.round(H * 0.03);
      ctx.font = '900 ' + fs + 'px "Inter", -apple-system, sans-serif';
      const tw = ctx.measureText(v.status.text).width + fs * 2;
      const bx = (W - tw) / 2;
      const by = H - fs * 2.7;
      ctx.fillStyle = v.status.offside ? 'rgba(224, 82, 74, 0.96)' : 'rgba(63, 163, 77, 0.96)';
      ctx.fillRect(bx, by, tw, fs * 1.7);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(v.status.text, W / 2, by + fs * 0.85);
    }
    if (v.stamp?.text) {
      const fs = Math.round(H * 0.028);
      ctx.font = '900 ' + fs + 'px "Inter", -apple-system, sans-serif';
      const tw = Math.min(W * 0.7, ctx.measureText(v.stamp.text).width + fs * 2);
      const x = Math.max(0, Math.min(1, Number(v.stamp.x) || 0.5)) * W;
      const y = Math.max(0, Math.min(1, Number(v.stamp.y) || 0.5)) * H;
      ctx.fillStyle = 'rgba(12, 13, 15, 0.92)';
      ctx.fillRect(x - tw / 2, y - fs * 0.9, tw, fs * 1.8);
      ctx.strokeStyle = '#d9a036';
      ctx.lineWidth = Math.max(1, W * 0.0012);
      ctx.strokeRect(x - tw / 2, y - fs * 0.9, tw, fs * 1.8);
      ctx.fillStyle = '#e6bd72';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(v.stamp.text, x, y);
    }
    ctx.restore();
  }

  _librasBox(tickerH = 0) {
    const lb = this.libras;
    const src = lb?.sourceCanvas;
    if (!lb?.active || !lb.ready || !src || !(src.width > 0) || !(src.height > 0)) return null;
    if (this.vertical && lb.showVertical === false) return null;
    const { W, H } = this;
    const clampPct = (v, min, max, d) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
    };
    const pct = this.vertical ? clampPct(lb.sizeV, 14, 60, 32) : clampPct(lb.size, 12, 48, 24);
    const px = this.vertical ? clampPct(lb.posVX, -25, 125, 100) : clampPct(lb.posX, -25, 125, lb.pos?.endsWith('l') ? 0 : 100);
    const py = this.vertical ? clampPct(lb.posVY, -25, 125, 92) : clampPct(lb.posY, -25, 125, lb.pos?.startsWith('t') ? 0 : 100);
    let w = Math.round(W * (pct / 100));
    let h = Math.round(w * (4 / 3));
    const safeBot = py >= 65 && py <= 100 ? tickerH : 0;
    const maxH = Math.max(90, H - safeBot);
    if (h > maxH) {
      h = maxH;
      w = Math.round(h * 0.75);
    }
    // Permite ir de -25% a 125% para encostar ou passar levemente da borda (útil no recorte sem fundo)
    const x = Math.round((W - w) * (px / 100));
    const y = Math.round((H - safeBot - h) * (py / 100));
    const r = Math.round(Math.min(w, h) * 0.075);
    return { lb, src, x, y, w, h, r, m: 0 };
  }

  drawLibras(now, tickerH = 0) {
    const box = this._librasBox(tickerH);
    if (!box) return;
    const { lb, src, x, y, w, h, r } = box;
    const { ctx, W, H } = this;

    ctx.save();
    // Compartilha o mesmo canvas recortado entre PGM, Vertical 9:16 e Prévia para não duplicar CPU.
    if (!lb._keyCvs) {
      lb._keyCvs = document.createElement('canvas');
      lb._keyCvs.width = 210;
      lb._keyCvs.height = 280;
    }
    const kc = (this._librasKeyCvs = lb._keyCvs);
    if (!lb._keyAt || now - lb._keyAt >= 40) {
      lb._keyAt = now;
      try {
        const kw = kc.width, kh = kc.height;
        const kctx = kc.getContext('2d', { willReadFrequently: true });
        kctx.clearRect(0, 0, kw, kh);
        kctx.drawImage(src, 0, 0, kw, kh);
        const img = kctx.getImageData(0, 0, kw, kh);
        const d = img.data;
        // Amostra inset de 4px (evita eventual 1px escuro de borda WebGL) nos cantos superiores
        const sample = (sx, sy) => { const p = (sy * kw + sx) * 4; return [d[p], d[p + 1], d[p + 2], d[p + 3]]; };
        const sL = sample(4, 4), sR = sample(kw - 5, 4);
        const bg = (sL[0] + sL[1] + sL[2]) >= (sR[0] + sR[1] + sR[2]) ? sL : sR;
        const [r0, g0, b0, a0] = bg;
        if (a0 > 20) {
          const total = kw * kh;
          if (!this._librasVis || this._librasVis.length !== total) {
            this._librasVis = new Uint8Array(total);
            this._librasQ = new Int32Array(total);
          }
          const vis = this._librasVis;
          const q = this._librasQ;
          vis.fill(0);
          let head = 0, tail = 0;
          const push = (idx) => {
            if (vis[idx]) return;
            const p = idx * 4;
            const dist = Math.abs(d[p] - r0) + Math.abs(d[p + 1] - g0) + Math.abs(d[p + 2] - b0);
            if (dist <= 115) {
              vis[idx] = 1;
              q[tail++] = idx;
            }
          };
          for (let gx = 0; gx < kw; gx++) { push(gx); push(4 * kw + gx); push((kh - 1) * kw + gx); push((kh - 5) * kw + gx); }
          for (let gy = 1; gy < kh - 1; gy++) { push(gy * kw); push(gy * kw + 4); push(gy * kw + (kw - 1)); push(gy * kw + (kw - 5)); }
          while (head < tail) {
            const cur = q[head++];
            const p = cur * 4;
            const dist = Math.abs(d[p] - r0) + Math.abs(d[p + 1] - g0) + Math.abs(d[p + 2] - b0);
            if (dist < 76) {
              d[p] = 0;
              d[p + 1] = 0;
              d[p + 2] = 0;
              d[p + 3] = 0;
            } else {
              d[p + 3] = Math.round(((dist - 76) / 39) * d[p + 3]);
            }
            const cx = cur % kw, cy = (cur - cx) / kw;
            if (cx > 0) push(cur - 1);
            if (cx + 1 < kw) push(cur + 1);
            if (cy > 0) push(cur - kw);
            if (cy + 1 < kh) push(cur + kw);
          }
          kctx.putImageData(img, 0, 0);
        } else {
          // Unity WebGL limpa com alpha=0, mas pode deixar RGB branco residual: limpa RGB onde A~0
          for (let p = 0; p < d.length; p += 4) {
            if (d[p + 3] < 8) {
              d[p] = 0;
              d[p + 1] = 0;
              d[p + 2] = 0;
              d[p + 3] = 0;
            }
          }
          kctx.putImageData(img, 0, 0);
        }
      } catch { }
    }

    if (lb.bgMode === 'chroma') {
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = Math.max(6, Math.round(W * 0.008));
      ctx.drawImage(kc, x, y, w, h);
    } else {
      // Janela Acessível (moldura ABNT com fundo sólido sutil e etiqueta LIBRAS)
      ctx.shadowColor = 'rgba(0,0,0,0.48)';
      ctx.shadowBlur = Math.max(8, Math.round(W * 0.01));
      ctx.shadowOffsetY = Math.round(H * 0.006);
      roundRectPath(ctx, x, y, w, h, r);
      ctx.fillStyle = lb.bgColor || '#0e172b';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.clip();
      const grad = ctx.createRadialGradient(x + w * 0.5, y + h * 0.38, w * 0.08, x + w * 0.5, y + h * 0.45, h * 0.72);
      grad.addColorStop(0, 'rgba(56,189,248,0.16)');
      grad.addColorStop(1, 'rgba(9,13,24,0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);
      ctx.drawImage(kc, x, y, w, h);
      const tagH = Math.max(18, Math.round(h * 0.085));
      ctx.fillStyle = 'rgba(9,13,24,0.86)';
      ctx.fillRect(x, y + h - tagH, w, tagH);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = `800 ${Math.max(10, Math.round(tagH * 0.56))}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LIBRAS', x + w / 2, y + h - tagH / 2);
      ctx.restore();
      roundRectPath(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(2, r - 1));
      ctx.strokeStyle = 'rgba(56,189,248,0.65)';
      ctx.lineWidth = Math.max(1.5, Math.round(H * 0.003));
      ctx.stroke();
    }
    ctx.restore();
  }

  drawBanner(color, now, tickerH, lift = 0) {
    drawBannerFx(this, color, now, tickerH, lift);
  }

  fit(text, maxW) {
    const { ctx } = this;
    if (ctx.measureText(text).width <= maxW) return text;
    while (text.length > 3 && ctx.measureText(text + 'â€¦').width > maxW) text = text.slice(0, -1);
    return text + 'â€¦';
  }

  drawTicker(color, dt, th) {
    const t = this.ticker;
    if (!t || !th) return;
    const { ctx, W, H } = this;
    const y = H - th;
    ctx.save();
    ctx.fillStyle = rgb(mix(color, [10, 10, 16], 0.35));
    ctx.fillRect(0, y, W, th);
    ctx.fillStyle = rgb(mix(color, [255, 255, 255], 0.3));
    ctx.fillRect(0, y, W, Math.max(2, th * 0.06));
    const fs = th * 0.48;
    const tickerFont = `600 ${fs}px Inter, sans-serif`;
    ctx.font = tickerFont;
    ctx.fillStyle = luminance(color) > 0.6 ? '#111' : '#fff';
    ctx.textBaseline = 'middle';
    const unit = t.text + '      •      ';
    const uw = this.textWidth(unit, tickerFont) || 1;
    t.offset = (t.offset + dt * W * (t.speed || 0.09)) % uw;
    for (let x = -t.offset; x < W; x += uw) ctx.fillText(unit, x, y + th / 2 + fs * 0.05);
    // selo fixo à esquerda (ex.: NOTÍCIAS)
    if (t.label) {
      const lab = t.label.toUpperCase();
      const labelFont = `800 ${fs * 0.82}px Inter, sans-serif`;
      ctx.font = labelFont;
      const lw = this.textWidth(lab, labelFont) + th * 0.9;
      ctx.fillStyle = rgb(mix(color, [0, 0, 0], 0.55));
      ctx.fillRect(0, y, lw, th);
      ctx.fillStyle = '#fff';
      ctx.fillText(lab, th * 0.45, y + th / 2 + fs * 0.05);
    }
    ctx.restore();
  }
}

// MantÃ©m o dissolve nas saÃ­das derivadas (retorno do convidado e vertical). Elas tÃªm tamanho
// prÃ³prio, entÃ£o cada uma copia a cena anterior para o seu `fromView()` e sincroniza o progresso
// com o fade do PGM. Sem isso, o PGM dissolve mas a saÃ­da derivada corta seco.
function syncDerivedTransition(v, main, owner) {
  const mf = main.fade;
  if (owner.cutSeq !== main.cutSeq) {
    owner.cutSeq = main.cutSeq;
    if (mf) {
      v.transition(mf.manual ? 'manual' : (mf.kind || 'mix'), mf.ms || 1, mf.opts || null);
    } else {
      v.endMix();
      v.snap = true;
    }
  }
  if (mf) {
    if (!v.fade) v.transition(mf.manual ? 'manual' : (mf.kind || 'mix'), mf.ms || 1, mf.opts || null);
    if (v.fade) {
      v.fade.t0 = mf.t0;
      v.fade.ms = mf.ms;
      v.fade.manual = !!mf.manual;
      v.fade.linear = !!mf.linear;
      v.fade.p = mf.p;
      v.fade.kind = mf.kind || 'mix';
      v.fade.opts = mf.opts || null;
    }
  } else if (v.fade) {
    v.endMix();
  }
}

// Retorno de vÃ­deo por convidado: espelha o quadro final do PGM, jÃ¡ composto.
// Antes cada convidado tinha um Compositor completo e recompunha a cena inteira a 30 fps.
// Agora o retorno Ã© um drawImage do canvas do programa para 960Ã—540: mesmo conteÃºdo (DSK,
// GC, banner, transiÃ§Ã£o), muito menos CPU e pronto para acompanhar 30 ou 60 fps do preset.
export class GuestView {
  constructor(main, guestId, { width = 960, height = 540, fps = 60 } = {}) {
    this.main = main;
    this.guestId = guestId;
    this.width = width;
    this.height = height;
    this.fps = Math.max(30, Number(fps) || 30);
    // O ticker pode entregar 60 fps; uma folga pequena evita perder o quadro por oscilaÃ§Ã£o do timer.
    this.minGap = 1000 / this.fps - 4;
    this.lastT = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    // captureStream(60) permite subir para 60 quando o preset mudar, sem recriar o track.
    this.stream = this.canvas.captureStream(60);
  }

  get track() {
    return this.stream.getVideoTracks()[0];
  }

  setFps(fps) {
    this.fps = Math.max(30, Number(fps) || 30);
    this.minGap = 1000 / this.fps - 4;
  }

  render() {
    const now = performance.now();
    if (now - this.lastT < this.minGap) return;
    this.lastT = now;
    const src = this.main?.canvas;
    if (!src?.width) return;
    this.ctx.drawImage(src, 0, 0, this.width, this.height);
  }

  close() {
    this.track?.stop();
  }
}

// SaÃ­da vertical 9:16 (Instagram, TikTok, Reels, Shorts): segunda cena com layout prÃ³prio,
// renderizada em paralelo ao programa horizontal, com as mesmas fontes, marca, GC e letreiro.
export const VERTICAL_LAYOUTS = [
  ['auto', 'Automático'],
  ['vfill', 'Tela cheia'],
  ['vstack', 'Empilhado'],
  ['vlead', 'Destaque'],
  ['vfit', 'Encaixado 16:9'],
];
export class VerticalView {
  constructor(main, preset = { width: 720, height: 1280 }) {
    this.main = main;
    this.layout = 'auto';
    this.tickOffset = 0;
    this.view = new Compositor(document.createElement('canvas'));
    this.view.vertical = true;
    this.view.setSize(preset.width, preset.height);
    this.view.sources = main.sources;
    this.view.images = main.images;
    this.view.socialImgs = main.socialImgs;
    this.view.getNestedScene = main.getNestedScene;
    this.stream = this.view.canvas.captureStream();
  }

  get canvas() {
    return this.view.canvas;
  }

  get track() {
    return this.stream.getVideoTracks()[0];
  }

  setPreset(p) {
    this.view.setSize(p.width, p.height);
    this.view.anim.clear();
  }

  render() {
    const { main: m, view: v } = this;
    syncDerivedTransition(v, m, this);
    v.brand = m.brand;
    v.vfx = m.vfx;
    v.layout = this.layout;
    v.banner = m.banner;
    v.social = m.social;
    v.wg = m.wg;
    v.solo = m.solo;
    v.take = m.take;
    v.freeScene = !!m.freeScene;
    v.sceneSlots = m.freeScene ? (m.sceneSlots || []) : [];
    v.sceneIds = m.freeScene ? (m.sceneIds || []) : [];
    v.sceneKeys = m.freeScene ? (m.sceneKeys || []) : [];
    v.sceneBg = m.sceneBg || null;
    v.noShadowIds = m.noShadowIds || null;
    v.getNestedScene = m.getNestedScene;
    v.ftb = m.ftb; // FTB vale para as duas saÃ­das (horizontal e vertical)
    v.safe = m.safe; // cena segura tambÃ©m cobre a saÃ­da vertical
    v.safeDefaults = m.safeDefaults;
    v.dsk = m.dsk; // DSKs marcados "tambÃ©m no vertical" (com posiÃ§Ã£o/corte prÃ³prios, ver dsk.js)
    v.cc = m.cc; // legenda ao vivo: mesma camada no retorno, no vertical e na prÃ©via
    v.pip = m.pip; // PIP (Libras) tambÃ©m na saÃ­da vertical, com o mesmo canto/config
    v.libras = m.libras; // Libras Automática (3D) também no 9:16 com posição/tamanho próprios
    v.stage = m.stage;
    // vÃ­deos disparados no Pad tambÃ©m vÃ£o para o vertical (salvo itens marcados para nÃ£o ir)
    if (this._padMain !== m.getPadOverlays) {
      this._padMain = m.getPadOverlays;
      this._padVert = typeof m.getPadOverlays === 'function' ? () => m.getPadOverlays().filter((o) => o && o.vertical !== false) : null;
    }
    v.getPadOverlays = this._padVert;
    if (m.ticker) {
      this._tickerObj ||= {};
      Object.assign(this._tickerObj, m.ticker);
      this._tickerObj.offset = this.tickOffset;
      v.ticker = this._tickerObj;
    } else v.ticker = null;
    v.render();
    const nowV = performance.now();
    if (m.replayWipe) {
      v.replayWipe = m.replayWipe;
      v.drawReplayWipe(nowV);
      v.replayWipe = null;
    }
    if (m.activeStingers) {
      for (const sk of ['scene', 'replay', 'preview']) {
        const s = m.activeStingers[sk];
        if (s) v._drawStingerFrame(v.ctx, s, nowV, { readOnly: true });
      }
    }
    if (v.ticker) this.tickOffset = v.ticker.offset;
  }

  close() {
    this.track?.stop();
  }
}

// Monitor de PRÃ‰VIA da mesa de corte: mesma marca/GC do programa, com a cena escolhida para entrar no ar.
// A prÃ©via acompanha o fps do PGM (30/60) â€” nÃ£o Ã© mais um monitor de 15 fps.
export class PreviewView {
  constructor(main, canvas, { width = 640, height = 360, fps = 60 } = {}) {
    this.main = main;
    this.fps = Math.max(1, Number(fps) || 30);
    this.minGap = 1000 / this.fps - 4;
    this.lastT = 0;
    this.tickOffset = 0;
    this.scene = { take: null, stage: null, layout: null, solo: undefined, freeScene: false, sceneSlots: [], sceneIds: [], sceneKeys: [], sceneBg: undefined }; // take = fonte em tela cheia; senÃ£o o palco ou cena livre
    this.view = new Compositor(canvas);
    this.view.widgetTarget = 'pvw';
    this.view.setSize(width, height);
    this.view.sources = main.sources;
    this.view.images = main.images;
    this.view.socialImgs = main.socialImgs;
    this.view.getNestedScene = main.getNestedScene;
  }

  setFps(fps) {
    this.fps = Math.max(1, Number(fps) || 30);
    this.minGap = 1000 / this.fps - 4;
  }

  set(scene, { animate = false } = {}) {
    this.scene = { take: null, stage: null, layout: null, solo: undefined, freeScene: false, sceneSlots: [], sceneIds: [], sceneKeys: [], sceneBg: undefined, ...scene };
    this.view.snap = !animate;
  }

  render() {
    const now = performance.now();
    if (now - this.lastT < this.minGap) return;
    this.lastT = now;
    const { main: m, view: v, scene } = this;
    v.brand = m.brand;
    v.vfx = m.vfx;
    v.getNestedScene = m.getNestedScene;
    v.layout = scene.layout || m.layout;
    v.banner = m.banner;
    v.social = m.social;
    v.wg = m.wg;
    const hasTake = !!scene.take;
    v.solo = hasTake ? null : (scene.solo !== undefined ? scene.solo : m.solo);
    v.take = scene.take;
    v.freeScene = hasTake ? false : !!scene.freeScene;
    v.sceneSlots = v.freeScene ? (scene.sceneSlots || []) : [];
    v.sceneIds = v.freeScene ? (scene.sceneIds || []) : [];
    v.sceneKeys = v.freeScene ? (scene.sceneKeys || []) : [];
    v.sceneBg = hasTake ? null : (scene.sceneBg !== undefined ? scene.sceneBg : m.sceneBg);
    const srcNoSh = hasTake ? null : (scene.noShadowIds !== undefined ? scene.noShadowIds : m.noShadowIds);
    const ns = v.noShadowIds;
    if (!ns || !(ns instanceof Set)) v.noShadowIds = new Set(srcNoSh || []);
    else {
      let same = false;
      const sz = srcNoSh ? (srcNoSh instanceof Set ? srcNoSh.size : srcNoSh.length) : 0;
      if (sz === ns.size) {
        same = true;
        if (srcNoSh) for (const id of srcNoSh) if (!ns.has(id)) { same = false; break; }
      }
      if (!same) {
        ns.clear();
        if (srcNoSh) for (const id of srcNoSh) ns.add(id);
      }
    }
    v.stage = scene.stage || m.stage;
    v.dsk = m.dsk; // como no ATEM: DSK no ar aparece tambÃ©m na prÃ©via
    v.cc = m.cc; // legenda ao vivo: mesma camada no retorno, no vertical e na prÃ©via
    v.libras = m.libras; // Libras Automática visível também no monitor de prévia
    if (m.ticker) {
      if (!this._tickerObj) this._tickerObj = {};
      Object.assign(this._tickerObj, m.ticker);
      this._tickerObj.offset = this.tickOffset;
      v.ticker = this._tickerObj;
    } else {
      v.ticker = null;
    }
    v.render();
    if (v.ticker) this.tickOffset = v.ticker.offset;
  }
}

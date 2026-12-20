// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Widgets desenhados no programa: código QR, enquete e placar de jogo.
// Tudo vai para o canvas (e portanto para a transmissão); o estado "no ar" vive aqui, os dados vêm de funções get().
import { hexToRgb, rgb, mix, luminance, roundRectPath } from './gfx.js';
import { makeQR } from './qr.js';
import { weatherIconImage } from './weather-icons.js';

const T = (s) => window.CDi18n?.t?.(s) ?? s;
const ease = (p) => 1 - Math.pow(1 - p, 3);
const fit = (ctx, text, maxW) => {
  text = String(text ?? '');
  if (ctx.measureText(text).width <= maxW) return text;
  while (text.length > 2 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
  return text + '…';
};
function wrap(ctx, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const rest = lines.slice(maxLines - 1).join(' ');
    lines.length = maxLines - 1;
    lines.push(fit(ctx, rest, maxW));
  }
  return lines.length ? lines : [''];
}

// ---------------------------------------------------------------------
// QR: renderiza o cartão (placa colorida, módulos arredondados, logo no centro, título) num canvas com cache
// ---------------------------------------------------------------------
const qrCache = new Map();
export const normalizeUrl = (u) => {
  u = String(u || '').trim();
  if (!u) return '';
  return /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u;
};
const LOGO_FRAC = { H: 0.27, Q: 0.22, M: 0.15, L: 0 };

export function qrValid(url) {
  try {
    makeQR(normalizeUrl(url), 'L');
    return !!normalizeUrl(url);
  } catch {
    return false;
  }
}

export function renderQr(item, imageOf, fallbackColor = '#7c5cff') {
  const url = normalizeUrl(item.url);
  if (!url) return null;
  const color = item.useBrand ? fallbackColor : item.color || fallbackColor;
  const decoUrl = item.deco || '';
  const logo = decoUrl ? imageOf(decoUrl) : null;
  const title = item.showTitle && item.title ? item.title : '';
  const key = [url, color, decoUrl, logo ? 1 : 0, title].join('|');
  let cv = qrCache.get(key);
  if (cv) return cv;
  let qr;
  try {
    qr = makeQR(url, decoUrl ? 'H' : 'M');
  } catch {
    return null;
  }
  const S = 560;
  const border = S * 0.055;
  const quiet = S * 0.045;
  const titleH = title ? S * 0.2 : 0;
  cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S + titleH;
  const g = cv.getContext('2d');
  const base = hexToRgb(color);
  const modCol = luminance(base) > 0.78 ? '#15151f' : color;
  g.fillStyle = color;
  roundRectPath(g, 0, 0, S, S + titleH, S * 0.075);
  g.fill();
  g.fillStyle = '#fff';
  roundRectPath(g, border, border, S - border * 2, S - border * 2 + titleH, S * 0.045);
  g.fill();
  const inner = S - (border + quiet) * 2;
  const cell = inner / qr.size;
  const ox = border + quiet;
  const oy = border + quiet;
  const frac = logo ? LOGO_FRAC[qr.ecl] || 0 : 0;
  const lg = frac ? qr.size * frac : 0;
  const mid = qr.size / 2;
  const inLogo = (x, y) => lg && Math.abs(x + 0.5 - mid) < lg / 2 + 0.6 && Math.abs(y + 0.5 - mid) < lg / 2 + 0.6;
  const inFinder = (x, y) => (x < 8 && y < 8) || (x >= qr.size - 8 && y < 8) || (x < 8 && y >= qr.size - 8);
  g.fillStyle = modCol;
  for (let y = 0; y < qr.size; y++)
    for (let x = 0; x < qr.size; x++) {
      if (!qr.modules[y][x] || inFinder(x, y) || inLogo(x, y)) continue;
      g.beginPath();
      g.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, cell * 0.47, 0, 7);
      g.fill();
    }
  const eye = (cx, cy) => {
    const x = ox + cx * cell;
    const y = oy + cy * cell;
    g.fillStyle = modCol;
    roundRectPath(g, x, y, cell * 7, cell * 7, cell * 2);
    g.fill();
    g.fillStyle = '#fff';
    roundRectPath(g, x + cell, y + cell, cell * 5, cell * 5, cell * 1.4);
    g.fill();
    g.fillStyle = modCol;
    roundRectPath(g, x + cell * 2, y + cell * 2, cell * 3, cell * 3, cell * 0.9);
    g.fill();
  };
  eye(0, 0);
  eye(qr.size - 7, 0);
  eye(0, qr.size - 7);
  if (frac && logo) {
    const box = lg * cell;
    const cx = ox + mid * cell;
    const cy = oy + mid * cell;
    g.fillStyle = '#fff';
    roundRectPath(g, cx - box / 2, cy - box / 2, box, box, box * 0.28);
    g.fill();
    const pad = box * 0.12;
    const sc = Math.min((box - pad * 2) / logo.naturalWidth, (box - pad * 2) / logo.naturalHeight);
    g.drawImage(logo, cx - (logo.naturalWidth * sc) / 2, cy - (logo.naturalHeight * sc) / 2, logo.naturalWidth * sc, logo.naturalHeight * sc);
  }
  if (title) {
    g.fillStyle = '#15151f';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let fs = S * 0.085;
    g.font = `800 ${fs}px Outfit, Inter, sans-serif`;
    while (g.measureText(title).width > S - border * 3 && fs > 14) {
      fs -= 2;
      g.font = `800 ${fs}px Outfit, Inter, sans-serif`;
    }
    g.fillText(title, S / 2, S - border * 0.6 + titleH / 2 - border * 0.2);
  }
  qrCache.set(key, cv);
  if (qrCache.size > 40) qrCache.delete(qrCache.keys().next().value);
  return cv;
}

export function drawWeatherIcon(ctx, key, cx, cy, size, emoji = '☀️', badge = true, shadow = true) {
  ctx.save();
  if (badge) {
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.58, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.96)';
    if (shadow) {
      ctx.shadowColor = 'rgba(20,60,100,.22)';
      ctx.shadowBlur = size * 0.14;
    }
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(31,111,178,.16)';
    ctx.lineWidth = Math.max(1, size * 0.025);
    ctx.stroke();
  }
  const im = weatherIconImage(key);
  if (im) {
    ctx.drawImage(im, cx - size / 2, cy - size / 2, size, size);
  } else {
    ctx.fillStyle = '#163a5a';
    ctx.font = `${Math.round(size * 0.9)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji || '☀️', cx, cy);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------
// Camada de widgets
// ---------------------------------------------------------------------
export class WidgetLayer {
  constructor() {
    this.items = new Map();
  }
  show(key, kind, get, pos = 'br', target = 'both', posV = null) {
    const it = this.items.get(key);
    if (it && !it.hiding) {
      it.kind = kind;
      it.get = get;
      it.pos = pos;
      it.target = target;
      it.posV = posV;
      return;
    }
    this.items.set(key, { key, kind, get, pos, target, posV, t0: performance.now(), hiding: false, disp: null });
  }
  hide(key) {
    const it = this.items.get(key);
    if (it && !it.hiding) {
      it.hiding = true;
      it.t1 = performance.now();
    }
  }
  has(key) {
    const it = this.items.get(key);
    return !!it && !it.hiding;
  }
  get active() {
    return this.items.size > 0;
  }
  fullActive(target = 'both') {
    for (const it of this.items.values()) {
      if (it.hiding || it.pos !== 'full') continue;
      if (it.target && it.target !== 'both' && it.target !== target) continue;
      return true;
    }
    return false;
  }

  draw(c, color, now, only = null, target = 'both', filter = null) {
    if (!this.items.size) return;
    const { ctx, W, H } = c;
    const brand = c.brand || {};
    const m = H * 0.035;
    const gap = H * 0.022;
    const tickerH = c.ticker ? Math.round((c.uh ? c.uh() : H) * 0.062) : 0;
    const used = {};
    const logoPos = brand.logoPos || 'tr';
    const logoH = brand.logo ? H * ((brand.logoSize || 11) / 100) + m * 0.4 : 0;
    const DUR = 380;
    for (const [key, it] of [...this.items]) {
      if (filter && !filter(key, it)) continue;
      if (it.target && it.target !== 'both' && it.target !== target) continue;
      // posV: posição própria do vertical (a mídia do público usa o centro no 9:16
      // e a lateral no 16:9, mesmo sendo o mesmo widget compartilhado).
      const pos = (c.vertical && it.posV) ? it.posV : (it.pos || 'br');
      if (only && !only(pos[0])) continue;
      let p = Math.min(1, (now - it.t0) / DUR);
      if (it.hiding) {
        p = 1 - Math.min(1, (now - it.t1) / DUR);
        if (p <= 0) {
          this.items.delete(key);
          continue;
        }
      }
      const e = ease(p);
      const data = it.get();
      if (!data) continue;
      if (pos === 'full') {
        const measFull = { clockFull: this.mClockFull, weatherFull: this.mWeatherFull, forecastFull: this.mForecastFull }[it.kind] || null;
        if (!measFull) continue;
        let df = null;
        try { df = measFull.call(this, c, data, color, it, now); } catch (err) { console.warn('[wg-full]', it.kind, err); }
        if (!df) continue;
        ctx.save();
        ctx.globalAlpha = e;
        // entrada suave: leve zoom/fade da tela cheia
        const z = 0.965 + 0.035 * e;
        ctx.translate(c.W / 2, c.H / 2);
        ctx.scale(z, z);
        ctx.translate(-c.W / 2, -c.H / 2);
        try { df.draw(0, 0); } catch (err) { console.warn('[wg-full]', it.kind, err); }
        ctx.restore();
        continue;
      }
      const meas = { qr: this.mQr, poll: this.mPoll, msg: this.mMsg, msgqr: this.mMsgQr, raffle: this.mRaffle, clock: this.mClock, weather: this.mWeather, forecast: this.mForecast, clockFull: this.mClockFull, weatherFull: this.mWeatherFull, forecastFull: this.mForecastFull }[it.kind] || this.mScore;
      let d = null;
      try {
        d = meas.call(this, c, data, color, it, now);
      } catch (err) {
        console.warn('[wg]', it.kind, err);
      }
      if (!d) continue;
      const v = pos[0]; // t | b | m
      const side = pos[1]; // l | r | c
      let x = side === 'l' ? m : side === 'r' ? W - m - d.w : (W - d.w) / 2;
      let y;
      if (v === 'm') y = (H - d.h) / 2;
      else {
        const k = pos;
        let start = v === 't' ? m : H - tickerH - m;
        if (v === 't' && brand.logo && logoPos[0] === 't' && (logoPos[1] === side || (side === 'c' && false))) start += logoH;
        if (v === 'b' && brand.logo && logoPos[0] === 'b' && logoPos[1] === side) start -= logoH;
        const off = used[k] || 0;
        y = v === 't' ? start + off : start - off - d.h;
        used[k] = off + d.h + gap;
      }
      // Ajuste fino do QR (e de qualquer widget que declare offsetX/offsetY):
      // percentual da tela, somado à âncora escolhida. Permite posição livre
      // sem precisar criar uma posição fixa para cada caso.
      const offX = Math.max(-50, Math.min(50, Number(data.offsetX) || 0));
      const offY = Math.max(-50, Math.min(50, Number(data.offsetY) || 0));
      if (offX) x += (offX / 100) * W;
      if (offY) y += (offY / 100) * H;
      x = Math.max(0, Math.min(W - d.w, x));
      y = Math.max(0, Math.min(H - d.h, y));
      // área ocupada (coordenadas reais do canvas): o compositor afasta as imagens dela no próximo quadro
      if (!it.hiding && it.kind !== 'score' && c._wz) {
        const tf = ctx.getTransform();
        c._wz.push({ x: x + tf.e, y: y + tf.f, w: d.w, h: d.h, v, side });
      }
      ctx.save();
      ctx.globalAlpha = e;
      const slide = (1 - e) * H * 0.05;
      ctx.translate(side === 'l' ? -slide : side === 'r' ? slide : 0, side === 'c' ? (v === 't' ? -slide : slide) : 0);
      if (brand.shadows !== false && !c.lowPower && !c.liteRender) {
        ctx.shadowColor = 'rgba(0,0,0,.45)';
        ctx.shadowBlur = H * 0.03;
        ctx.shadowOffsetY = H * 0.006;
      }
      try {
        d.draw(x, y);
      } catch (err) {
        console.warn('[wg]', it.kind, err);
      }
      ctx.restore();
    }
  }

  // ---------- QR ----------
  mQr(c, data) {
    const cv = renderQr(data, (u) => c.image(u), c.brand?.color || '#7c5cff');
    if (!cv) return null;
    // size em % da altura do programa (padrão 30%). O usuário pode ir de 12% a 70%.
    const pct = Math.max(12, Math.min(70, Number(data?.size) || 30));
    const w = Math.min(c.H * (pct / 100), c.W * 0.9);
    const h = (w * cv.height) / cv.width;
    return { w, h, draw: (x, y) => c.ctx.drawImage(cv, x, y, w, h) };
  }

  // ---------- QR da caixa de mensagens ("Mande sua mensagem") ----------
  mMsgQr(c, data) {
    const { ctx, W, H } = c;
    const u = H / 720;
    const qrCv = data.url ? renderQr({ url: data.url, useBrand: true }, (s) => c.image(s), c.brand?.color || '#7c5cff') : null;
    if (!qrCv) return null;
    const pad = 14 * u;
    // size = 100% no tamanho padrão; a caixa cresce junto.
    const qrFactor = Math.max(0.55, Math.min(1.8, (Number(data.size) || 100) / 100));
    const qrS = Math.min(118 * u * qrFactor, W * 0.35);
    const tw = Math.min(W * 0.3, 230 * u);
    const w = pad + qrS + pad + tw + pad;
    ctx.save();
    ctx.font = `800 ${21 * u}px Outfit, Inter, sans-serif`;
    const lines = wrap(ctx, data.title || T('Mande sua mensagem'), tw, 3);
    ctx.restore();
    const h = Math.max(qrS + pad * 2, pad + 24 * u + lines.length * 25 * u + 40 * u);
    return {
      w,
      h,
      draw: (x, y) => {
        const bc = c.brand?.color ? hexToRgb(c.brand.color) : [124, 92, 255];
        ctx.fillStyle = 'rgba(14,14,26,.93)';
        roundRectPath(ctx, x, y, w, h, 14 * u);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = rgb(bc);
        roundRectPath(ctx, x, y, w, 5 * u, 3 * u);
        ctx.fill();
        ctx.drawImage(qrCv, x + pad, y + (h - qrS) / 2, qrS, (qrS * qrCv.height) / qrCv.width);
        const tx = x + pad + qrS + pad;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `800 ${11 * u}px Inter, sans-serif`;
        const tag = data.audio ? T('TEXTO OU ÁUDIO') : T('MENSAGENS');
        const tagW = ctx.measureText(tag).width + 18 * u;
        let ty = y + (h - (24 * u + lines.length * 25 * u + 34 * u)) / 2;
        ctx.fillStyle = rgb(bc);
        roundRectPath(ctx, tx, ty, tagW, 20 * u, 10 * u);
        ctx.fill();
        ctx.fillStyle = luminance(bc) > 0.6 ? '#111' : '#fff';
        ctx.fillText(tag, tx + 9 * u, ty + 10.5 * u);
        ty += 24 * u + 12 * u;
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${21 * u}px Outfit, Inter, sans-serif`;
        for (const l of lines) {
          ctx.fillText(l, tx, ty);
          ty += 25 * u;
        }
        ctx.fillStyle = 'rgba(255,255,255,.62)';
        ctx.font = `600 ${12 * u}px Inter, sans-serif`;
        ctx.fillText(fit(ctx, T('Aponte a câmera do celular'), tw), tx, ty + 4 * u);
      },
    };
  }

  // ---------- Mídia do público no ar (imagem/vídeo do WhatsApp) ----------
  // Não usa a mesma caixa do texto: o conteúdo manda no tamanho. No 16:9 fica
  // na lateral (fora do rodapé/GC); no 9:16 fica centralizado, com fundo
  // desfocado para não criar tarjas e sem invadir a faixa inferior dos apps.
  mMsgMedia(c, m, color, it, now) {
    const { ctx, W, H } = c;
    const u = H / 720;
    const vertical = !!c.vertical;
    const pad = 16 * u;
    const media = m.media || {};
    const el = media.el;
    let vw = Number(media.w) || 0;
    let vh = Number(media.h) || 0;
    try {
      vw = (el?.videoWidth || el?.naturalWidth || vw) || 0;
      vh = (el?.videoHeight || el?.naturalHeight || vh) || 0;
    } catch {}
    if (!(vw > 0 && vh > 0)) { vw = 16; vh = 9; }
    const ar = vw / vh;
    const cardW = vertical ? Math.min(W * 0.86, 620 * u) : Math.min(W * 0.46, 560 * u);
    const innerW = Math.max(80 * u, cardW - pad * 2);
    const maxMediaH = vertical ? H * 0.4 : H * 0.48;
    let mediaW = innerW;
    let mediaH = mediaW / ar;
    if (mediaH > maxMediaH) { mediaH = maxMediaH; mediaW = mediaH * ar; }
    if (mediaW > innerW) { mediaW = innerW; mediaH = mediaW / ar; }
    const headH = 22 * u;
    const nameH = 28 * u;
    const lineH = 22 * u;
    ctx.save();
    ctx.font = `600 ${17 * u}px Inter, sans-serif`;
    const lines = m.text ? wrap(ctx, m.text, innerW, 2) : [];
    const capH = lines.length ? 10 * u + lines.length * lineH : 0;
    const progressH = media.kind === 'video' ? 26 * u : 0;
    const h = pad + headH + 6 * u + nameH + 8 * u + mediaH + capH + progressH + pad;
    ctx.restore();
    return {
      w: cardW,
      h,
      draw: (x, y) => {
        const bc = c.brand?.color ? hexToRgb(c.brand.color) : color;
        const accent = rgb(bc);
        ctx.save();
        ctx.fillStyle = 'rgba(12,12,22,.96)';
        roundRectPath(ctx, x, y, cardW, h, 16 * u);
        ctx.fill();
        // barra de identidade
        ctx.fillStyle = accent;
        roundRectPath(ctx, x, y, 5 * u, h, 3 * u);
        ctx.fill();
        // etiqueta
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `800 ${11 * u}px Inter, sans-serif`;
        const tag = media.kind === 'video' ? T('VÍDEO DO PÚBLICO') : media.kind === 'sticker' ? T('FIGURINHA DO PÚBLICO') : T('IMAGEM DO PÚBLICO');
        const tw = ctx.measureText(tag).width + 18 * u;
        ctx.fillStyle = accent;
        roundRectPath(ctx, x + pad, y + pad, tw, 20 * u, 10 * u);
        ctx.fill();
        ctx.fillStyle = luminance(bc) > 0.6 ? '#111' : '#fff';
        ctx.fillText(tag, x + pad + 9 * u, y + pad + 10 * u);
        // nome
        let ty = y + pad + headH + 6 * u + nameH / 2;
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${22 * u}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, m.name || T('Espectador'), innerW), x + pad, ty);
        // mídia
        const mx = x + pad + (innerW - mediaW) / 2;
        const my = y + pad + headH + 6 * u + nameH + 8 * u;
        ctx.save();
        roundRectPath(ctx, mx, my, mediaW, mediaH, 11 * u);
        ctx.clip();
        ctx.fillStyle = '#050508';
        ctx.fillRect(mx, my, mediaW, mediaH);
        if (media.ready && el) {
          try {
            // fundo desfocado quando a proporção da mídia não é a da caixa
            if (Math.abs(ar - mediaW / mediaH) > 0.02) {
              ctx.filter = 'blur(22px) brightness(.42) saturate(.9)';
              c.drawCover(el, mx, my, mediaW, mediaH, vw, vh, false);
              ctx.filter = 'none';
            }
            c.drawCover(el, mx, my, mediaW, mediaH, vw, vh, true);
          } catch {}
        } else {
          ctx.fillStyle = 'rgba(255,255,255,.12)';
          ctx.beginPath();
          ctx.arc(mx + mediaW / 2, my + mediaH / 2 - 8 * u, Math.min(mediaW, mediaH) * 0.08, 0, 7);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.7)';
          ctx.font = `700 ${13 * u}px Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(media.kind === 'video' ? T('Carregando vídeo…') : T('Carregando imagem…'), mx + mediaW / 2, my + mediaH / 2 + 22 * u);
          ctx.textAlign = 'left';
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,.22)';
        ctx.lineWidth = Math.max(1, u);
        roundRectPath(ctx, mx, my, mediaW, mediaH, 11 * u);
        ctx.stroke();
        // legenda / nome do arquivo
        let cy = my + mediaH + 8 * u;
        if (lines.length) {
          ctx.fillStyle = 'rgba(255,255,255,.86)';
          ctx.font = `600 ${17 * u}px Inter, sans-serif`;
          ctx.textAlign = 'left';
          for (const l of lines) { cy += lineH / 2; ctx.fillText(l, x + pad, cy); cy += lineH / 2; }
        }
        // progresso do vídeo
        if (media.kind === 'video') {
          const py = y + h - pad - 17 * u;
          const prog = Math.max(0, Math.min(1, m.progress?.() || 0));
          ctx.fillStyle = 'rgba(255,255,255,.14)';
          roundRectPath(ctx, x + pad, py, innerW, 4 * u, 2 * u);
          ctx.fill();
          ctx.fillStyle = accent;
          roundRectPath(ctx, x + pad, py, Math.max(2 * u, innerW * prog), 4 * u, 2 * u);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.6)';
          ctx.font = `700 ${11 * u}px Inter, sans-serif`;
          ctx.fillText(m.playing?.() ? T('VÍDEO NO AR') : T('VÍDEO'), x + pad, py + 15 * u);
        }
        ctx.restore();
      },
    };
  }

  // ---------- Mensagem do público no ar ----------
  mMsg(c, m, color, it, now) {
    if (m.media && (m.media.kind === 'image' || m.media.kind === 'video' || m.media.kind === 'sticker')) return this.mMsgMedia(c, m, color, it, now);
    const { ctx, W, H } = c;
    const u = H / 720;
    const w = Math.min(W * 0.46, 440 * u);
    const pad = 16 * u;
    const text = m.text || '';
    const isAudio = !!m.audio;
    ctx.save();
    ctx.font = `600 ${19 * u}px Inter, sans-serif`;
    const lines = text ? wrap(ctx, text, w - pad * 2, 5) : [];
    ctx.restore();
    const headH = 24 * u;
    const nameH = 30 * u;
    const lineH = 25 * u;
    const audioH = isAudio ? 40 * u : 0;
    const h = pad + headH + 8 * u + nameH + lines.length * lineH + (lines.length && isAudio ? 8 * u : 0) + audioH + pad;
    return {
      w,
      h,
      draw: (x, y) => {
        const bc = c.brand?.color ? hexToRgb(c.brand.color) : color;
        const accent = rgb(bc);
        ctx.fillStyle = 'rgba(14,14,26,.94)';
        roundRectPath(ctx, x, y, w, h, 14 * u);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = accent;
        roundRectPath(ctx, x, y, 5 * u, h, 3 * u);
        ctx.fill();
        // etiqueta
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `800 ${11 * u}px Inter, sans-serif`;
        const tag = isAudio ? T('ÁUDIO DO PÚBLICO') : T('MENSAGEM DO PÚBLICO');
        const tw = ctx.measureText(tag).width + 18 * u;
        ctx.fillStyle = accent;
        roundRectPath(ctx, x + pad, y + pad, tw, 21 * u, 11 * u);
        ctx.fill();
        ctx.fillStyle = luminance(bc) > 0.6 ? '#111' : '#fff';
        ctx.fillText(tag, x + pad + 9 * u, y + pad + 11 * u);
        // nome
        let ty = y + pad + headH + 8 * u + nameH / 2;
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${22 * u}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, m.name || T('Espectador'), w - pad * 2), x + pad, ty);
        ty += nameH / 2 + lineH / 2;
        // texto
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.font = `600 ${19 * u}px Inter, sans-serif`;
        for (const l of lines) {
          ctx.fillText(l, x + pad, ty);
          ty += lineH;
        }
        // áudio: barras animadas enquanto toca + progresso
        if (isAudio) {
          const ay = y + h - pad - audioH;
          const playing = !!m.playing?.();
          const prog = Math.max(0, Math.min(1, m.progress?.() || 0));
          ctx.fillStyle = 'rgba(255,255,255,.08)';
          roundRectPath(ctx, x + pad, ay, w - pad * 2, audioH, 10 * u);
          ctx.fill();
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(x + pad + 20 * u, ay + audioH / 2, 13 * u, 0, 7);
          ctx.fill();
          ctx.fillStyle = luminance(bc) > 0.6 ? '#111' : '#fff';
          // ícone de microfone simplificado
          roundRectPath(ctx, x + pad + 16.5 * u, ay + audioH / 2 - 8 * u, 7 * u, 11 * u, 3.5 * u);
          ctx.fill();
          ctx.fillRect(x + pad + 19.3 * u, ay + audioH / 2 + 4 * u, 1.6 * u, 4 * u);
          const bx = x + pad + 44 * u;
          const bw = w - pad * 2 - 44 * u - 54 * u;
          const n = Math.max(8, Math.floor(bw / (6 * u)));
          for (let i = 0; i < n; i++) {
            const seed = Math.sin(i * 12.9898 + (m.id || '').length * 3.1) * 43758.5453;
            const base = 0.25 + (seed - Math.floor(seed)) * 0.6;
            const amp = playing ? base * (0.55 + 0.45 * Math.sin(now / 110 + i * 0.9)) : base * 0.6;
            const bh = Math.max(3 * u, amp * (audioH - 14 * u));
            ctx.fillStyle = i / n <= prog ? accent : 'rgba(255,255,255,.35)';
            roundRectPath(ctx, bx + i * 6 * u, ay + (audioH - bh) / 2, 3 * u, bh, 1.5 * u);
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(255,255,255,.75)';
          ctx.font = `700 ${13 * u}px Inter, sans-serif`;
          ctx.textAlign = 'right';
          const d = Math.round(m.dur || 0);
          ctx.fillText(`${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`, x + w - pad - 10 * u, ay + audioH / 2);
          ctx.textAlign = 'left';
        }
      },
    };
  }

  // ---------- Enquete ----------
  mPoll(c, poll, color, it, now) {
    const { ctx, W, H } = c;
    const u = H / 720;
    const w = Math.min(W * 0.4, 360 * u);
    const pad = 16 * u;
    const q = poll.question || '';
    const opts = poll.options || [];
    const total = opts.reduce((a, o) => a + (o.votes || 0), 0);
    const closed = poll.state === 'closed';
    ctx.save();
    ctx.font = `800 ${21 * u}px Outfit, Inter, sans-serif`;
    const lines = wrap(ctx, q, w - pad * 2, 3);
    ctx.restore();
    const headH = 26 * u;
    const qH = lines.length * 26 * u;
    const rowH = 38 * u;
    const rowGap = 8 * u;
    const footH = 26 * u;
    let h = pad + headH + qH + 8 * u + opts.length * (rowH + rowGap) + footH + pad * 0.4;
    if (!it.disp || it.disp.length !== opts.length) it.disp = opts.map(() => 0);
    const maxV = Math.max(...opts.map((o) => o.votes || 0), 0);
    // votação pelo celular: coluna com o QR Code à direita
    const qrCv = poll.voteUrl && !closed ? renderQr({ url: poll.voteUrl, useBrand: true }, (s) => c.image(s), c.brand?.color || '#7c5cff') : null;
    let qrS = qrCv ? 112 * u : 0;
    if (qrCv && w + qrS + pad > W * 0.92) qrS = Math.max(70 * u, W * 0.92 - w - pad);
    const qrCol = qrCv ? qrS + pad : 0;
    const capH = 34 * u;
    if (qrCv) h = Math.max(h, pad + qrS + capH + pad * 0.6);
    const cw = w + qrCol;
    return {
      w: cw,
      h,
      draw: (x, y) => {
        const bc = c.brand?.color ? hexToRgb(c.brand.color) : color;
        const accent = rgb(bc);
        ctx.fillStyle = 'rgba(14,14,26,.93)';
        roundRectPath(ctx, x, y, cw, h, 14 * u);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = accent;
        roundRectPath(ctx, x, y, cw, 5 * u, 3 * u);
        ctx.fill();
        if (qrCv) {
          const qx = x + w;
          const qy = y + pad;
          ctx.drawImage(qrCv, qx, qy, qrS, (qrS * qrCv.height) / qrCv.width);
          ctx.fillStyle = 'rgba(255,255,255,.85)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `700 ${11 * u}px Inter, sans-serif`;
          ctx.fillText(fit(ctx, T('Aponte a câmera'), qrS + pad * 0.6), qx + qrS / 2, qy + qrS + 11 * u);
          ctx.fillStyle = 'rgba(255,255,255,.6)';
          ctx.font = `600 ${10.5 * u}px Inter, sans-serif`;
          ctx.fillText(fit(ctx, T('e vote pelo celular'), qrS + pad * 0.6), qx + qrS / 2, qy + qrS + 25 * u);
          ctx.textAlign = 'left';
        }
        // cabeçalho
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `800 ${11.5 * u}px Inter, sans-serif`;
        const tag = closed ? T('RESULTADO') : T('ENQUETE');
        const tw = ctx.measureText(tag).width + 18 * u;
        ctx.fillStyle = closed ? 'rgba(255,255,255,.14)' : accent;
        roundRectPath(ctx, x + pad, y + pad, tw, 21 * u, 11 * u);
        ctx.fill();
        ctx.fillStyle = luminance(bc) > 0.6 && !closed ? '#111' : '#fff';
        ctx.fillText(tag, x + pad + 9 * u, y + pad + 11.5 * u);
        if (!closed) {
          const pulse = 0.5 + 0.5 * Math.sin(now / 280);
          ctx.fillStyle = `rgba(52,211,153,${0.4 + pulse * 0.6})`;
          ctx.beginPath();
          ctx.arc(x + pad + tw + 12 * u, y + pad + 11.5 * u, 4 * u, 0, 7);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.7)';
          ctx.font = `600 ${11 * u}px Inter, sans-serif`;
          let label = T('votação aberta');
          if (poll.endsAt) {
            const left = Math.max(0, Math.ceil((poll.endsAt - Date.now()) / 1000));
            label = T(`encerra em ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
          }
          ctx.fillText(label, x + pad + tw + 22 * u, y + pad + 11.5 * u);
        }
        // pergunta
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${21 * u}px Outfit, Inter, sans-serif`;
        let ty = y + pad + headH + 12 * u;
        for (const l of lines) {
          ctx.fillText(l, x + pad, ty);
          ty += 26 * u;
        }
        // opções
        let oy = y + pad + headH + qH + 8 * u;
        const rw = w - pad * 2;
        opts.forEach((o, i) => {
          const pct = total ? (o.votes || 0) / total : 0;
          it.disp[i] += (pct - it.disp[i]) * 0.14;
          const win = closed && maxV > 0 && (o.votes || 0) === maxV;
          ctx.fillStyle = 'rgba(255,255,255,.08)';
          roundRectPath(ctx, x + pad, oy, rw, rowH, 9 * u);
          ctx.fill();
          if (it.disp[i] > 0.002) {
            ctx.save();
            roundRectPath(ctx, x + pad, oy, rw, rowH, 9 * u);
            ctx.clip();
            ctx.fillStyle = win || !closed ? rgb(bc, win ? 1 : 0.85) : rgb(mix(bc, [90, 90, 110], 0.6), 0.6);
            ctx.fillRect(x + pad, oy, rw * it.disp[i], rowH);
            ctx.restore();
          }
          ctx.fillStyle = 'rgba(0,0,0,.35)';
          ctx.beginPath();
          ctx.arc(x + pad + 17 * u, oy + rowH / 2, 11 * u, 0, 7);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.textAlign = 'center';
          ctx.font = `800 ${12.5 * u}px Inter, sans-serif`;
          ctx.fillText(String(i + 1), x + pad + 17 * u, oy + rowH / 2 + 0.5 * u);
          ctx.textAlign = 'left';
          const pctTxt = `${Math.round(pct * 100)}%`;
          ctx.font = `800 ${15 * u}px Outfit, Inter, sans-serif`;
          const pw = ctx.measureText(pctTxt).width;
          ctx.font = `600 ${15 * u}px Inter, sans-serif`;
          ctx.fillStyle = '#fff';
          if (c.brand?.shadows !== false && !c.lowPower && !c.liteRender) {
            ctx.shadowColor = 'rgba(0,0,0,.5)';
            ctx.shadowBlur = 4 * u;
          }
          ctx.fillText(fit(ctx, o.text || T(`Opção ${i + 1}`), rw - 46 * u - pw - 14 * u), x + pad + 36 * u, oy + rowH / 2 + 0.5 * u);
          ctx.textAlign = 'right';
          ctx.font = `800 ${15 * u}px Outfit, Inter, sans-serif`;
          ctx.fillText(pctTxt, x + pad + rw - 10 * u, oy + rowH / 2 + 0.5 * u);
          ctx.textAlign = 'left';
          ctx.shadowColor = 'transparent';
          oy += rowH + rowGap;
        });
        // rodapé
        ctx.fillStyle = 'rgba(255,255,255,.62)';
        ctx.font = `600 ${12 * u}px Inter, sans-serif`;
        const rangeTxt = opts.length > 1 ? T(`1 a ${opts.length}`) : '1';
        const foot = closed
          ? T(`Votação encerrada · ${total} ${total === 1 ? 'voto' : 'votos'}`)
          : qrCv
            ? T(`QR Code ou chat (${rangeTxt}) · ${total} ${total === 1 ? 'voto' : 'votos'}`)
            : T(`Vote no chat digitando ${rangeTxt} · ${total} ${total === 1 ? 'voto' : 'votos'}`);
        ctx.fillText(fit(ctx, foot, rw), x + pad, oy + footH / 2 - 3 * u);
      },
    };
  }

  // ---------- Sorteio (QR Code, Roleta 60 fps e Ganhador com Confetes) ----------
  mRaffle(c, rf, color, _it, now = performance.now()) {
    if (!rf) return null;
    const { ctx, W, H } = c;
    const uh = c.uh ? c.uh() : H;
    const u = uh / 720;
    const pad = 16 * u;
    const isWin = rf.state === 'winner';
    const isSpin = rf.state === 'spinning';
    const showQr = !!rf.showQr && !!rf.raffleUrl && !isSpin && !isWin;
    const qrCv = showQr ? renderQr({ url: rf.raffleUrl, useBrand: true }, (s) => c.image(s), c.brand?.color || '#7c5cff') : null;
    const w = Math.min(W * 0.44, 360 * u);

    ctx.save();
    ctx.font = `800 ${20 * u}px Outfit, Inter, sans-serif`;
    const titleLines = wrap(ctx, rf.title || T('Sorteio ao vivo'), w - pad * 2, 2);
    ctx.restore();

    const badgeH = 22 * u;
    const titleH = titleLines.length * 25 * u;
    const boxH = isSpin ? 86 * u : isWin ? 68 * u : 0;
    const footH = 24 * u;
    let h = pad + badgeH + 8 * u + titleH + (boxH ? boxH + 12 * u : 8 * u) + footH + pad * 0.6;

    let qrS = qrCv ? 116 * u : 0;
    if (qrCv && w + qrS + pad > W * 0.92) qrS = Math.max(76 * u, W * 0.92 - w - pad);
    const qrCol = qrCv ? qrS + pad : 0;
    const capH = 34 * u;
    if (qrCv) h = Math.max(h, pad + qrS + capH + pad * 0.6);
    const cw = w + qrCol;

    return {
      w: cw,
      h,
      draw: (x, y) => {
        const bc = c.brand?.color ? hexToRgb(c.brand.color) : color;
        const accent = rgb(bc);
        ctx.fillStyle = 'rgba(14,14,26,.94)';
        roundRectPath(ctx, x, y, cw, h, 14 * u);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = isWin ? '#f59e0b' : accent;
        roundRectPath(ctx, x, y, cw, 5 * u, 3 * u);
        ctx.fill();

        if (qrCv) {
          const qx = x + w;
          const qy = y + pad;
          ctx.drawImage(qrCv, qx, qy, qrS, (qrS * qrCv.height) / qrCv.width);
          ctx.fillStyle = 'rgba(255,255,255,.88)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `700 ${11 * u}px Inter, sans-serif`;
          ctx.fillText(fit(ctx, T('Aponte a câmera'), qrS + pad * 0.6), qx + qrS / 2, qy + qrS + 11 * u);
          ctx.fillStyle = 'rgba(255,255,255,.65)';
          ctx.font = `600 ${10.5 * u}px Inter, sans-serif`;
          ctx.fillText(fit(ctx, T('para participar'), qrS + pad * 0.6), qx + qrS / 2, qy + qrS + 25 * u);
          ctx.textAlign = 'left';
        }

        let cy = y + pad;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        const tag = isWin ? T('🏆 GANHADOR!') : isSpin ? T('🎲 SORTEANDO…') : T('🎁 SORTEIO');
        ctx.font = `800 ${11.5 * u}px Inter, sans-serif`;
        const tw = ctx.measureText(tag).width + 18 * u;
        ctx.fillStyle = isWin ? '#f59e0b' : accent;
        roundRectPath(ctx, x + pad, cy, tw, badgeH, 11 * u);
        ctx.fill();
        ctx.fillStyle = isWin ? '#111' : luminance(bc) > 0.6 ? '#111' : '#fff';
        ctx.fillText(tag, x + pad + 9 * u, cy + badgeH / 2 + 0.5 * u);
        cy += badgeH + 10 * u;

        ctx.fillStyle = '#fff';
        ctx.font = `800 ${20 * u}px Outfit, Inter, sans-serif`;
        titleLines.forEach((ln) => {
          ctx.fillText(ln, x + pad, cy + 10 * u);
          cy += 25 * u;
        });

        if (isSpin) {
          cy += 6 * u;
          const bx = x + pad;
          const bw = cw - pad * 2;
          const dur = Number(rf.spinDuration) > 0 ? Number(rf.spinDuration) : 3600;
          const t = Math.max(0, Math.min(1, (now - (Number(rf.spinStart) || now)) / dur));
          const eased = 1 - Math.pow(1 - t, 4);
          const reel = Array.isArray(rf.spinReel) && rf.spinReel.length ? rf.spinReel : [rf.spinName || '…'];
          const fPos = eased * (reel.length - 1);
          const idx = Math.floor(fPos);
          const frac = fPos - idx;
          const rowStep = 28 * u;

          ctx.save();
          roundRectPath(ctx, bx, cy, bw, boxH, 10 * u);
          ctx.clip();

          // Fundo da janela da roleta
          ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
          ctx.fillRect(bx, cy, bw, boxH);

          // Faixa central de destaque
          const bandH = 30 * u;
          const midY = cy + boxH / 2;
          ctx.fillStyle = rgb(bc, 0.24);
          ctx.fillRect(bx, midY - bandH / 2, bw, bandH);
          ctx.fillStyle = rgb(bc, 0.55);
          ctx.fillRect(bx, midY - bandH / 2, bw, 1.2 * u);
          ctx.fillRect(bx, midY + bandH / 2 - 1.2 * u, bw, 1.2 * u);

          // Nomes rolando verticalmente (slot reel)
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (let off = -1; off <= 2; off++) {
            const rIdx = idx + off;
            if (rIdx < 0 || rIdx >= reel.length) continue;
            const itemY = midY + (off - frac) * rowStep;
            const dist = Math.abs(off - frac);
            const alpha = Math.max(0.18, 1 - dist * 0.62);
            const fSize = Math.round((21 - Math.min(1.2, dist) * 5.5) * u);
            ctx.font = `${dist < 0.45 ? 800 : 600} ${fSize}px Outfit, Inter, sans-serif`;
            ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
            ctx.fillText(fit(ctx, reel[rIdx], bw - 48 * u), bx + bw / 2, itemY);
          }

          // Setas indicadoras ▶ ◀ na linha central
          ctx.fillStyle = '#f59e0b';
          ctx.font = `800 ${12 * u}px Inter, sans-serif`;
          ctx.textAlign = 'left';
          ctx.fillText('▶', bx + 8 * u, midY + 0.5 * u);
          ctx.textAlign = 'right';
          ctx.fillText('◀', bx + bw - 8 * u, midY + 0.5 * u);
          ctx.textAlign = 'left';

          // Barra de progresso luminosa na base
          ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
          ctx.fillRect(bx, cy + boxH - 3 * u, bw, 3 * u);
          ctx.fillStyle = rgb(bc, 0.95);
          ctx.fillRect(bx, cy + boxH - 3 * u, bw * t, 3 * u);
          ctx.restore();

          // Borda com pulso suave a cada passo da roleta
          roundRectPath(ctx, bx, cy, bw, boxH, 10 * u);
          ctx.strokeStyle = rgb(bc, 0.45 + 0.5 * (1 - frac));
          ctx.lineWidth = 2 * u;
          ctx.stroke();
        } else if (isWin) {
          cy += 6 * u;
          const bx = x + pad;
          const bw = cw - pad * 2;
          const winAge = rf.winAt ? Math.max(0, now - rf.winAt) : 9999;
          const pop = winAge < 350 ? 0.92 + 0.08 * ease(winAge / 350) : 1;

          ctx.save();
          if (pop < 1) {
            const cxBox = bx + bw / 2;
            const cyBox = cy + boxH / 2;
            ctx.translate(cxBox, cyBox);
            ctx.scale(pop, pop);
            ctx.translate(-cxBox, -cyBox);
          }
          ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
          roundRectPath(ctx, bx, cy, bw, boxH, 10 * u);
          ctx.fill();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2.2 * u;
          ctx.stroke();

          ctx.fillStyle = '#fff';
          ctx.font = `800 ${23 * u}px Outfit, Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(fit(ctx, rf.winner?.name || '—', bw - 20 * u), bx + bw / 2, cy + (rf.winner?.ticketNo ? boxH * 0.37 : boxH / 2));
          if (rf.winner?.ticketNo) {
            ctx.fillStyle = '#fcd34d';
            ctx.font = `700 ${12 * u}px Inter, sans-serif`;
            ctx.fillText(`${T(`Número #${rf.winner.ticketNo}`)} · ${rf.winner.source || 'QR'}`, bx + bw / 2, cy + boxH * 0.74);
          }
          ctx.textAlign = 'left';
          ctx.restore();

          // Confetes festivos clipados ao card nos primeiros 2.8 s
          if (winAge < 2800) {
            const p = winAge / 2800;
            const fade = p > 0.7 ? (1 - p) / 0.3 : 1;
            const confColors = ['#f59e0b', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#fde047'];
            ctx.save();
            roundRectPath(ctx, x, y, cw, h, 14 * u);
            ctx.clip();
            for (let i = 0; i < 24; i++) {
              const seedA = Math.sin(i * 19.37 + 1.1) * 43758.5453;
              const rx = seedA - Math.floor(seedA);
              const seedB = Math.sin(i * 41.23 + 2.7) * 24634.6345;
              const rSpd = 0.65 + (seedB - Math.floor(seedB)) * 0.75;
              const cx = x + (rx * cw) + Math.sin(p * 12 + i) * 14 * u;
              const cyC = y - 10 * u + p * (h + 36 * u) * rSpd;
              ctx.save();
              ctx.translate(cx, cyC);
              ctx.rotate(p * 10 + i * 0.9);
              ctx.globalAlpha = Math.max(0, Math.min(1, fade * 0.92));
              ctx.fillStyle = confColors[i % confColors.length];
              ctx.fillRect(-3.5 * u, -2 * u, 7 * u, 4 * u);
              ctx.restore();
            }
            ctx.restore();
          }
        }

        const countTxt = `${rf.count || 0} ${T((rf.count || 0) === 1 ? 'inscrito' : 'inscritos')}`;
        const foot = rf.keyword && !isWin && !isSpin
          ? `${T(`QR Code ou ${rf.keyword} no chat`)} · ${countTxt}`
          : qrCv
            ? `${T('Escaneie o QR Code')} · ${countTxt}`
            : countTxt;
        ctx.fillStyle = 'rgba(255,255,255,.7)';
        ctx.font = `600 ${12 * u}px Inter, sans-serif`;
        ctx.fillText(fit(ctx, foot, w - pad * 2), x + pad, y + h - pad * 0.9);
      },
    };
  }

  // ---------- Placar ----------
  fullBackdrop(ctx, W, H, bc) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(10,8,24,.88)');
    g.addColorStop(.55, 'rgba(8,8,18,.8)');
    g.addColorStop(1, 'rgba(14,10,32,.88)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.15, H * 0.1, 0, W * 0.15, H * 0.1, H * 0.9);
    glow.addColorStop(0, rgb(bc, 0.28));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = rgb(bc, 1);
    ctx.fillRect(0, 0, W * 0.012, H);
  }
  mClockFull(c, d) {
    const { ctx, W, H } = c;
    return { w: W, h: H, draw: () => {
      const bc = c.brand?.color ? hexToRgb(c.brand.color) : [124, 92, 255];
      this.fullBackdrop(ctx, W, H, bc);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,.62)'; ctx.font = `700 ${H * 0.035}px Outfit, Inter, sans-serif`;
      ctx.fillText((d.city || '').toUpperCase(), W / 2, H * 0.22);
      ctx.fillStyle = '#fff'; ctx.font = `800 ${H * 0.3}px Outfit, Inter, sans-serif`;
      ctx.fillText(d.time || '--:--', W / 2, H * 0.49);
      if (d.seconds) { ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = `700 ${H * 0.07}px Outfit, Inter, sans-serif`; ctx.fillText(d.seconds, W / 2, H * 0.64); }
      if (d.showDate !== false) { ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = `600 ${H * 0.045}px Outfit, Inter, sans-serif`; ctx.fillText(d.date || '', W / 2, H * 0.78); }
    } };
  }
  mWeatherFull(c, d) {
    const { ctx, W, H } = c;
    return { w: W, h: H, draw: () => {
      this.weatherSky(ctx, 0, 0, W, H, 0);
      const portrait = H > W * 1.15;
      if (portrait) {
        const pad = W * 0.09;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,.78)';
        ctx.font = `700 ${H * 0.024}px Outfit, Inter, sans-serif`;
        ctx.fillText('O TEMPO AGORA', pad, H * 0.085);
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${H * 0.056}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, d.city || '', W - pad * 2), pad, H * 0.15);
        // ícone grande no centro; temperatura e descrição embaixo
        const fl = Math.sin(performance.now() / 900) * H * 0.006;
        drawWeatherIcon(ctx, d.icon, W / 2, H * 0.30 + fl, H * 0.20, d.emoji, true, c.brand?.shadows !== false && !c.lowPower && !c.liteRender);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${H * 0.17}px Outfit, Inter, sans-serif`;
        ctx.fillText(d.temp || '--', W / 2, H * 0.47);
        ctx.fillStyle = 'rgba(255,255,255,.96)';
        ctx.font = `700 ${H * 0.045}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, d.desc || '', W - pad * 2), W / 2, H * 0.545);
        // faixa de mín/máx/chuva
        const barY = H * 0.62;
        const barH = H * 0.085;
        ctx.fillStyle = 'rgba(10,40,70,.30)';
        roundRectPath(ctx, pad, barY, W - pad * 2, barH, W * 0.03);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.96)';
        ctx.font = `700 ${H * 0.032}px Outfit, Inter, sans-serif`;
        ctx.fillText(`⤒ ${d.max || '--'}    ⤓ ${d.min || '--'}    ☔ ${d.rain || '0.0 mm'}`, W / 2, barY + barH * 0.52);
        ctx.textAlign = 'left';
        return;
      }
      const pad = W * 0.075;
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.font = `700 ${H * 0.028}px Outfit, Inter, sans-serif`;
      ctx.fillText('O TEMPO AGORA', pad, H * 0.14);
      ctx.fillStyle = '#fff'; ctx.font = `800 ${H * 0.062}px Outfit, Inter, sans-serif`;
      ctx.fillText(fit(ctx, d.city || '', W * 0.62), pad, H * 0.23);
      ctx.fillStyle = '#fff'; ctx.font = `800 ${H * 0.30}px Outfit, Inter, sans-serif`;
      ctx.fillText(d.temp || '--', pad, H * 0.47);
      ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.font = `700 ${H * 0.055}px Outfit, Inter, sans-serif`;
      ctx.fillText(d.desc || '', pad, H * 0.68);
      ctx.fillStyle = 'rgba(10,40,70,.28)'; ctx.fillRect(pad, H * 0.74, W * 0.46, H * 0.085);
      ctx.fillStyle = 'rgba(255,255,255,.96)'; ctx.font = `700 ${H * 0.032}px Outfit, Inter, sans-serif`;
      ctx.fillText(`⤒ ${d.max || '--'}    ⤓ ${d.min || '--'}    ☔ ${d.rain || '0.0 mm'}`, pad + W * 0.015, H * 0.785);
      const fl = Math.sin(performance.now() / 900) * H * 0.012;
      drawWeatherIcon(ctx, d.icon, W * 0.77, H * 0.44 + fl, H * 0.40, d.emoji, true, c.brand?.shadows !== false && !c.lowPower && !c.liteRender);
    } };
  }
  mForecastFull(c, d) {
    const { ctx, W, H } = c;
    const days = (d.days || []).slice(0, 3);
    return { w: W, h: H, draw: () => {
      this.weatherSky(ctx, 0, 0, W, H, 0);
      const portrait = H > W * 1.15;
      if (portrait) {
        const pad = W * 0.07;
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.font = `700 ${H * 0.024}px Outfit, Inter, sans-serif`;
        ctx.fillText('PREVISÃO DO TEMPO', pad, H * 0.075);
        ctx.fillStyle = '#fff'; ctx.font = `800 ${H * 0.058}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, d.city || '', W - pad * 2), pad, H * 0.14);
        if (d.range) {
          ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = `600 ${H * 0.03}px Outfit, Inter, sans-serif`;
          ctx.fillText(d.range, pad, H * 0.19);
        }
        const top = H * 0.25;
        const gap = H * 0.022;
        const rowH = H * 0.19;
        const rowW = W - pad * 2;
        days.forEach((day, i) => {
          const y = top + i * (rowH + gap);
          ctx.fillStyle = 'rgba(255,255,255,.95)';
          roundRectPath(ctx, pad, y, rowW, rowH, W * 0.028);
          ctx.fill();
          // aba do dia
          const tabW = rowW * 0.24;
          ctx.fillStyle = '#2f7fc2';
          roundRectPath(ctx, pad + rowW * 0.045, y - H * 0.008, tabW, H * 0.04, W * 0.012);
          ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = `800 ${H * 0.022}px Outfit, Inter, sans-serif`; ctx.textAlign = 'center';
          ctx.fillText(String(day.label || '').toUpperCase(), pad + rowW * 0.045 + tabW / 2, y + H * 0.012);
          const fl = Math.sin(performance.now() / 900 + i) * H * 0.004;
          drawWeatherIcon(ctx, day.icon, pad + rowW * 0.27, y + rowH * 0.54 + fl, H * 0.105, day.emoji, true, c.brand?.shadows !== false && !c.lowPower && !c.liteRender);
          ctx.textAlign = 'left';
          ctx.fillStyle = '#17324a'; ctx.font = `800 ${H * 0.055}px Outfit, Inter, sans-serif`;
          ctx.fillText(day.max || '--', pad + rowW * 0.48, y + rowH * 0.44);
          ctx.fillStyle = '#5a7a92'; ctx.font = `700 ${H * 0.036}px Outfit, Inter, sans-serif`;
          ctx.fillText(day.min || '--', pad + rowW * 0.48, y + rowH * 0.69);
          ctx.fillStyle = '#3d7fa8'; ctx.font = `700 ${H * 0.027}px Outfit, Inter, sans-serif`;
          ctx.textAlign = 'right';
          ctx.fillText('☔ ' + (day.rain || '0.0 mm'), pad + rowW * 0.95, y + rowH * 0.58);
        });
        ctx.textAlign = 'left';
        return;
      }
      const pad = W * 0.07;
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.font = `700 ${H * 0.03}px Outfit, Inter, sans-serif`;
      ctx.fillText('PREVISÃO DO TEMPO', pad, H * 0.13);
      ctx.fillStyle = '#fff'; ctx.font = `800 ${H * 0.078}px Outfit, Inter, sans-serif`;
      ctx.fillText(fit(ctx, d.city || '', W * 0.72), pad, H * 0.235);
      if (d.range) {
        ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = `600 ${H * 0.036}px Outfit, Inter, sans-serif`;
        ctx.fillText(d.range, pad, H * 0.3);
      }
      const gap = W * 0.025;
      const cardW = (W - pad * 2 - gap * 2) / 3;
      const cardY = H * 0.38;
      const cardH = H * 0.54;
      days.forEach((day, i) => {
        const cx = pad + i * (cardW + gap);
        ctx.fillStyle = 'rgba(255,255,255,.94)';
        roundRectPath(ctx, cx, cardY, cardW, cardH, W * 0.012);
        ctx.fill();
        const tabW = cardW * 0.6;
        ctx.fillStyle = '#2f7fc2';
        roundRectPath(ctx, cx + cardW * 0.06, cardY - H * 0.02, tabW, H * 0.05, W * 0.008);
        ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = `800 ${H * 0.025}px Outfit, Inter, sans-serif`; ctx.textAlign = 'center';
        ctx.fillText(String(day.label || '').toUpperCase(), cx + cardW * 0.06 + tabW / 2, cardY + H * 0.004);
        const fl = Math.sin(performance.now() / 900 + i) * H * 0.008;
        drawWeatherIcon(ctx, day.icon, cx + cardW / 2, cardY + cardH * 0.3 + fl, H * 0.2, day.emoji, true, c.brand?.shadows !== false && !c.lowPower && !c.liteRender);
        ctx.fillStyle = '#17324a'; ctx.font = `800 ${H * 0.085}px Outfit, Inter, sans-serif`;
        ctx.fillText(day.max || '--', cx + cardW / 2, cardY + cardH * 0.53);
        ctx.fillStyle = '#5a7a92'; ctx.font = `700 ${H * 0.052}px Outfit, Inter, sans-serif`;
        ctx.fillText(day.min || '--', cx + cardW / 2, cardY + cardH * 0.67);
        ctx.fillStyle = '#3d7fa8'; ctx.font = `700 ${H * 0.032}px Outfit, Inter, sans-serif`;
        ctx.fillText('☔ ' + (day.rain || '0.0 mm'), cx + cardW / 2, cardY + cardH * 0.84);
      });
    } };
  }

  // ---------- Relógio ----------
  mClock(c, d) {
    const { ctx, H } = c;
    const u = (H / 720) * (d.small ? 0.72 : 1);
    const w = 300 * u;
    const h = (d.showDate ? 112 : 86) * u;
    return {
      w, h,
      draw: (x, y) => {
        const bc = c.brand?.color ? hexToRgb(c.brand.color) : [124, 92, 255];
        ctx.save();
        roundRectPath(ctx, x, y, w, h, 16 * u);
        ctx.fillStyle = 'rgba(12,12,20,.86)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.14)';
        ctx.lineWidth = 1.5 * u;
        ctx.stroke();
        ctx.fillStyle = rgb(bc, 1);
        roundRectPath(ctx, x, y + 12 * u, 6 * u, h - 24 * u, 3 * u);
        ctx.fill();
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${48 * u}px Outfit, Inter, sans-serif`;
        const timeText = d.time || '--:--';
        const timeW = ctx.measureText(timeText).width;
        ctx.fillText(timeText, x + 24 * u, y + (d.showDate ? 46 * u : h / 2));
        if (d.seconds) {
          ctx.fillStyle = 'rgba(255,255,255,.62)';
          ctx.font = `700 ${20 * u}px Outfit, Inter, sans-serif`;
          ctx.fillText(d.seconds, x + 24 * u + timeW + 8 * u, y + (d.showDate ? 55 * u : h / 2 + 9 * u));
        }
        if (d.showDate) {
          ctx.fillStyle = 'rgba(255,255,255,.72)';
          ctx.font = `600 ${18 * u}px Outfit, Inter, sans-serif`;
          ctx.fillText(fit(ctx, d.date || '', w - 40 * u), x + 24 * u, y + 84 * u);
        }
        ctx.restore();
      },
    };
  }

  // Fundo de céu usado pelos widgets de clima (estilo TV).
  weatherSky(ctx, x, y, w, h, r) {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#2f7fc2');
    g.addColorStop(0.48, '#67b4e2');
    g.addColorStop(1, '#c9eaf9');
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    roundRectPath(ctx, x, y, w, h, r);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,.15)';
    const ph = performance.now() / 1000;
    const dx = Math.sin(ph * 0.45) * w * 0.02;
    ctx.beginPath();
    ctx.arc(x + w * 0.16 + dx, y + h * 0.18, h * 0.32, 0, 7);
    ctx.arc(x + w * 0.3 + dx * 0.6, y + h * 0.1, h * 0.24, 0, 7);
    ctx.arc(x + w * 0.86 - dx, y + h * 0.82, h * 0.3, 0, 7);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.lineWidth = Math.max(1, 1.2 * (h / 150));
    roundRectPath(ctx, x, y, w, h, r);
    ctx.stroke();
  }

  // ---------- Clima atual ----------
  mWeather(c, d) {
    const { ctx, H } = c;
    const u = (H / 720) * (d.small ? 0.72 : 1);
    const w = 430 * u;
    const h = 172 * u;
    return {
      w, h,
      draw: (x, y) => {
        this.weatherSky(ctx, x, y, w, h, 18 * u);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(255,255,255,.88)';
        ctx.font = `800 ${15 * u}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, (d.city || '').toUpperCase(), w - 150 * u), x + 22 * u, y + 24 * u);
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${54 * u}px Outfit, Inter, sans-serif`;
        ctx.fillText(d.temp || '--', x + 22 * u, y + 78 * u);
        ctx.fillStyle = 'rgba(255,255,255,.96)';
        ctx.font = `700 ${19 * u}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, d.desc || '', w - 110 * u), x + 23 * u, y + 120 * u);
        drawWeatherIcon(ctx, d.icon, x + w - 54 * u, y + 74 * u, 82 * u, d.emoji, true, c.brand?.shadows !== false && !c.lowPower && !c.liteRender);
        // faixa inferior: mín/máx e chuva
        ctx.fillStyle = 'rgba(10,40,70,.28)';
        roundRectPath(ctx, x + 10 * u, y + h - 37 * u, w - 20 * u, 27 * u, 8 * u);
        ctx.fill();
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.font = `700 ${14 * u}px Outfit, Inter, sans-serif`;
        const mm = d.min && d.max ? `⤒ ${d.max}  ⤓ ${d.min}` : (d.extra || '');
        ctx.fillText(mm, x + 22 * u, y + h - 22 * u);
        ctx.textAlign = 'right';
        ctx.fillText('☔ ' + (d.rain || '0.0 mm'), x + w - 22 * u, y + h - 22 * u);
      },
    };
  }

  // ---------- Previsão 3 dias (estilo TV) ----------
  mForecast(c, d) {
    const { ctx, H } = c;
    const u = (H / 720) * (d.small ? 0.72 : 1);
    const w = 650 * u;
    const h = 228 * u;
    const days = (d.days || []).slice(0, 3);
    return {
      w, h,
      draw: (x, y) => {
        this.weatherSky(ctx, x, y, w, h, 18 * u);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${17 * u}px Outfit, Inter, sans-serif`;
        ctx.fillText(fit(ctx, (d.city || '').toUpperCase(), w * 0.55), x + 22 * u, y + 24 * u);
        ctx.fillStyle = 'rgba(255,255,255,.82)';
        ctx.font = `700 ${12 * u}px Outfit, Inter, sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText('PREVISÃO 3 DIAS', x + w - 22 * u, y + 24 * u);
        const gap = 8 * u;
        const cardW = (w - 40 * u - gap * 2) / 3;
        const cardY = y + 58 * u;
        const cardH = h - 72 * u;
        days.forEach((day, i) => {
          const cx = x + 20 * u + i * (cardW + gap);
          ctx.fillStyle = 'rgba(255,255,255,.92)';
          roundRectPath(ctx, cx, cardY, cardW, cardH, 12 * u);
          ctx.fill();
          // aba do dia
          const tabW = Math.min(cardW * 0.62, 74 * u);
          ctx.fillStyle = '#2f7fc2';
          roundRectPath(ctx, cx + 8 * u, cardY - 8 * u, tabW, 18 * u, 8 * u);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = `800 ${11 * u}px Outfit, Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(String(day.label || '').toUpperCase(), cx + 8 * u + tabW / 2, cardY + 1 * u);
          drawWeatherIcon(ctx, day.icon, cx + cardW * 0.5, cardY + 50 * u, 52 * u, day.emoji, true, c.brand?.shadows !== false && !c.lowPower && !c.liteRender);
          ctx.fillStyle = '#17324a';
          ctx.font = `800 ${25 * u}px Outfit, Inter, sans-serif`;
          ctx.fillText(day.max || '--', cx + cardW * 0.5, cardY + 92 * u);
          ctx.fillStyle = '#5a7a92';
          ctx.font = `700 ${16 * u}px Outfit, Inter, sans-serif`;
          ctx.fillText(day.min || '--', cx + cardW * 0.5, cardY + 116 * u);
          ctx.fillStyle = '#3d7fa8';
          ctx.font = `700 ${11 * u}px Outfit, Inter, sans-serif`;
          ctx.fillText('☔ ' + (day.rain || '0.0 mm'), cx + cardW * 0.5, cardY + cardH - 14 * u);
        });
      },
    };
  }

  mScore(c, s, color) {
    const { ctx, H } = c;
    const u = H / 720;
    const bh = 46 * u;
    const chip = 8 * u;
    const logoS = 32 * u;
    const abbrW = (t) => {
      ctx.save();
      ctx.font = `800 ${22 * u}px Outfit, Inter, sans-serif`;
      const w = ctx.measureText(t).width;
      ctx.restore();
      return w;
    };
    const teamW = (t) => chip + 10 * u + (t.logo ? logoS + 8 * u : 0) + Math.max(abbrW(t.abbr || ''), 40 * u) + 12 * u;
    const scoreW = 44 * u;
    const clockW = 96 * u;
    const hw = teamW(s.home);
    const aw = teamW(s.away);
    const w = hw + scoreW + clockW + scoreW + aw;
    const tabH = s.tab ? 20 * u : 0;
    const h = bh + tabH;
    return {
      w,
      h,
      draw: (x, y) => {
        const bc = c.brand?.color ? hexToRgb(c.brand.color) : color;
        const team = (t, tx, away) => {
          ctx.fillStyle = '#12121e';
          ctx.fillRect(tx, y, away ? aw : hw, bh);
          ctx.fillStyle = t.color || '#888';
          ctx.fillRect(away ? tx + aw - chip : tx, y, chip, bh);
          let cx = away ? tx + 12 * u : tx + chip + 10 * u;
          const logo = t.logo ? c.image(t.logo) : null;
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#fff';
          ctx.font = `800 ${22 * u}px Outfit, Inter, sans-serif`;
          ctx.textAlign = 'left';
          if (away) {
            ctx.fillText(t.abbr || '', cx, y + bh / 2 + 1 * u);
            if (logo) drawContain(ctx, logo, cx + Math.max(abbrW(t.abbr || ''), 40 * u) + 8 * u, y + (bh - logoS) / 2, logoS, logoS);
          } else {
            if (logo) {
              drawContain(ctx, logo, cx, y + (bh - logoS) / 2, logoS, logoS);
              cx += logoS + 8 * u;
            }
            ctx.fillText(t.abbr || '', cx, y + bh / 2 + 1 * u);
          }
        };
        const scoreBox = (v, sx) => {
          ctx.fillStyle = '#fff';
          ctx.fillRect(sx, y, scoreW, bh);
          ctx.fillStyle = '#111';
          ctx.font = `800 ${28 * u}px Outfit, Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(v), sx + scoreW / 2, y + bh / 2 + 1.5 * u);
          ctx.textAlign = 'left';
        };
        ctx.save();
        roundRectPath(ctx, x, y, w, bh, 8 * u);
        ctx.clip();
        team(s.home, x, false);
        scoreBox(s.home.score, x + hw);
        ctx.fillStyle = '#1d1d30';
        ctx.fillRect(x + hw + scoreW, y, clockW, bh);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${22 * u}px Outfit, Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.clock, x + hw + scoreW + clockW / 2, y + bh / 2 + 1 * u);
        scoreBox(s.away.score, x + hw + scoreW + clockW);
        team(s.away, x + hw + scoreW + clockW + scoreW, true);
        ctx.restore();
        if (s.tab) {
          ctx.shadowColor = 'transparent';
          ctx.font = `800 ${11.5 * u}px Inter, sans-serif`;
          const tw = Math.min(w, ctx.measureText(s.tab).width + 26 * u);
          const tx = x + hw + scoreW + clockW / 2 - tw / 2;
          ctx.fillStyle = rgb(bc);
          ctx.beginPath();
          ctx.moveTo(tx, y + bh);
          ctx.lineTo(tx + tw, y + bh);
          ctx.lineTo(tx + tw - 6 * u, y + bh + tabH);
          ctx.lineTo(tx + 6 * u, y + bh + tabH);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = luminance(bc) > 0.6 ? '#111' : '#fff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(s.tab, tx + tw / 2, y + bh + tabH / 2 + 0.5 * u);
          ctx.textAlign = 'left';
        }
      },
    };
  }
}

function drawContain(ctx, img, x, y, w, h) {
  const sc = Math.min(w / img.naturalWidth, h / img.naturalHeight);
  const iw = img.naturalWidth * sc;
  const ih = img.naturalHeight * sc;
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}
// Prévia de posicionamento: desenha o PGM atual e o widget por cima, usando as
// mesmas âncoras/tamanhos/offsets do compositor. Serve para posicionar o QR
// olhando o enquadramento real, em vez de um QR isolado no modal.
export function paintWidgetPreview(cv, comp, kind, data, pos = 'br') {
  if (!cv || !comp) return;
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  ctx.clearRect(0, 0, W, H);
  const pgm = comp.canvas;
  if (pgm && pgm.width && pgm.height) {
    const sc = Math.max(W / pgm.width, H / pgm.height);
    const dw = pgm.width * sc;
    const dh = pgm.height * sc;
    try { ctx.drawImage(pgm, (W - dw) / 2, (H - dh) / 2, dw, dh); } catch {}
    ctx.fillStyle = 'rgba(0,0,0,.12)';
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#161a2b');
    g.addColorStop(1, '#080910');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  const layer = new WidgetLayer();
  const c = { ctx, W, H, brand: comp.brand || {}, image: (u) => comp.image?.(u) };
  const meas = { qr: layer.mQr, msgqr: layer.mMsgQr }[kind];
  const d = meas?.call(layer, c, data);
  if (!d) return;
  const m = H * 0.035;
  const v = pos[0];
  const side = pos[1];
  let x = side === 'l' ? m : side === 'r' ? W - m - d.w : (W - d.w) / 2;
  let y = v === 'm' ? (H - d.h) / 2 : v === 't' ? m : H - m - d.h;
  x += ((Number(data.offsetX) || 0) / 100) * W;
  y += ((Number(data.offsetY) || 0) / 100) * H;
  x = Math.max(0, Math.min(W - d.w, x));
  y = Math.max(0, Math.min(H - d.h, y));
  ctx.save();
  d.draw(x, y);
  ctx.restore();
}

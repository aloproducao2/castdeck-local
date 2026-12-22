// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// CÂMERAS AUTOMÁTICAS: uma fonte do CastDeck vira várias "câmeras" que enquadram as pessoas sozinhas.
// A detecção usa o MediaPipe Face Detector (mesmo modelo dos efeitos de câmera) e cada saída é um
// canvas com captura própria, então pode ir ao palco, layout, gravação, vertical etc. como qualquer câmera.
// O áudio continua vindo da fonte original (as câmeras automáticas são só vídeo, para não duplicar som).

const BASE = '/vendor/mediapipe';
const STYLE = { close: 0.5, medium: 0.3, wide: 0.18 };
// Movimento: One Euro adaptativo — parado fica firme, em movimento acompanha sem atrasar.
// pos/zoom = [frequência mínima, ganho de velocidade]; measure = suavização do rosto; lead = antecipação.
export const PACING = {
  calm: { hold: 8000, confirm: 1600, margin: 1.5, minScore: 0.05, maxCuts: 5, variance: 0.25 },
  // padrão recomendado: tempo curto + variação alta, para um DTV vivo e não metronômico
  balanced: { hold: 3000, confirm: 850, margin: 1.15, minScore: 0.045, maxCuts: 10, variance: 0.7 },
  lively: { hold: 2200, confirm: 600, margin: 1.1, minScore: 0.035, maxCuts: 14, variance: 0.8 },
  custom: { hold: 3, confirm: 1, margin: 1.15, minScore: 0.08, maxCuts: 10, variance: 0.7 },
};
const CUSTOM_DEF = { hold: 3, confirm: 1, margin: 1.15, maxCuts: 10, variance: 70 };
const clampN = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
export function normalizeCustom(raw) {
  const s = (typeof raw === 'object' && raw) || {};
  return {
    hold: clampN(s.hold, 2, 20, CUSTOM_DEF.hold),
    confirm: clampN(s.confirm, 0.3, 4, CUSTOM_DEF.confirm),
    margin: clampN(s.margin, 1.05, 2.5, CUSTOM_DEF.margin),
    maxCuts: Math.round(clampN(s.maxCuts, 2, 20, CUSTOM_DEF.maxCuts)),
    variance: clampN(s.variance, 0, 80, CUSTOM_DEF.variance),
  };
}
export function normalizePacing(def) {
  if (def.cutRate === 'custom') {
    const c = normalizeCustom(def.custom);
    return { ...c, variance: c.variance / 100, minScore: 0.06 };
  }
  return PACING[def.cutRate] || PACING.balanced;
}
function jitter(sec, variance) {
  const v = Math.max(0, Math.min(0.8, Number(variance) || 0));
  const raw = sec * (1 + (Math.random() * 2 - 1) * v);
  // nunca deixa o tempo cair abaixo de 55% do alvo: cortes espaçados, sem "rajada"
  return Math.max(sec * 0.55, Math.min(sec * 1.8, raw));
}

export const MOTION = {
  // deadPos = zona morta de posição (% do quadro); deadZoom = histerese relativa do zoom;
  // maxPos/maxZoom = velocidade máxima de pan/zoom por segundo (evita "pulo" de enquadramento).
  fluid: { pos: [0.75, 0.01], zoom: [0.4, 0.005], measure: [1.9, 0.02], lead: 0.03, deadPos: 0.07, deadZoom: 0.15, maxPos: 0.45, maxZoom: 0.3, hits: 2 },
  cinema: { pos: [0.5, 0.006], zoom: [0.28, 0.003], measure: [1.3, 0.012], lead: 0.022, deadPos: 0.09, deadZoom: 0.2, maxPos: 0.3, maxZoom: 0.2, hits: 3 },
  dynamic: { pos: [0.9, 0.02], zoom: [0.35, 0.006], measure: [2.4, 0.035], lead: 0.05, deadPos: 0.06, deadZoom: 0.16, maxPos: 0.55, maxZoom: 0.3, hits: 2 },
  // Movimento 3/4: câmeras 1 e 2 seguem o rosto; câmeras extras fazem pan/tilt/zoom lento
  // quando não há fala/atividade, com espera depois que o rosto se mexe.
  roaming: {
    pos: [0.55, 0.007], zoom: [0.32, 0.0035], measure: [1.5, 0.015], lead: 0.025,
    deadPos: 0.08, deadZoom: 0.18, maxPos: 0.32, maxZoom: 0.22, hits: 2,
    roam: { quiet: 0.2, settle: 4200, every: [14000, 24000], z: [1.05, 1.4], edge: 0.06, maxPos: 0.045, maxZoom: 0.05 },
  },
};
// Decide para onde o diretor automático corta. Na dúvida (silêncio, vários rostos ativos,
// nenhum candidato confiável) fica na câmera de fuga.
export function autoDirectorTarget({ escapeId, current, currentScore = 0, candidates = [], now = 0, lastCut = 0, hold = 9000, minScore = 0.1, margin = 1.6, audioActive = true }) {
  if (!audioActive) return escapeId;
  const list = (candidates || []).filter((c) => c && c.id).sort((a, b) => (b.score - a.score) || ((b.pref || 0) - (a.pref || 0)));
  if (!list.length) return escapeId;
  const best = list[0];
  const second = list[1];
  const lead = second ? best.score - second.score : Infinity;
  const confident = best.score >= minScore && (!second || best.score >= second.score * margin || second.score < minScore || lead >= 0.06);
  const target = confident ? best.id : escapeId;
  // tempo mínimo no ar também vale para a fuga (evita ping-pong fuga ↔ close)
  if (current && now - lastCut < hold) return current;
  // se já estamos num close, só troca por um candidato claramente melhor
  if (current && current !== escapeId && target !== escapeId) {
    const gain = best.score - currentScore;
    if (gain < 0.05 && best.score < currentScore * margin) return current;
  }
  return target;
}

export function newEuro() { return { x: null, dx: 0 }; }
export function euroStep(f, v, dt, minCut, beta) {
  if (f.x === null) { f.x = v; return v; }
  dt = Math.max(0.001, Math.min(0.2, dt));
  const raw = (v - f.x) / dt;
  const aD = 1 / (1 + 1 / (2 * Math.PI * 1.4 * dt));
  f.dx += aD * (raw - f.dx);
  const cut = minCut + beta * Math.abs(f.dx);
  const a = 1 / (1 + 1 / (2 * Math.PI * cut * dt));
  f.x += a * (v - f.x);
  return f.x;
}
const TICK = 1000 / 30;
const OUT_FPS = 30; // a prévia das câmeras automáticas nunca fica abaixo de 30 fps
const DETECT_MS = 260; // rostos ~4x/s, em miniatura
const DETECT_IDLE_MS = 900;
const DETECT_W = 448; // miniatura maior que 384, sem exagerar no tremor do detector
const OUT_CAP = 960; // saída 960x540 em fonte 1080p: metade dos pixels, sobe no compositor
const TRACK_LOST_MS = 2400;

const $ = (sel, root = document) => root.querySelector(sel);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export function createAutoFrame({ S, comp, mixer, addVideoSource, setStage, saveStudio, renderTiles, modal, esc, toast, confirmDialog, onShortcut, onAutoCut, onOpenMultiviewer }) {
  const groups = new Map(); // id -> runtime
  let detectorP = null;
  let detector = null;
  let detectorError = '';
  let raf = 0;
  let tid = 0;
  let lastTick = 0;
  let mvMounts = 0;

  const list = () => (Array.isArray(S.brand.autoFrames) ? S.brand.autoFrames : (S.brand.autoFrames = []));
  const groupOf = (id) => list().find((g) => g.id === id) || null;
  const runtime = (id) => groups.get(id) || null;

  const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  function usedKeys(exceptId = '') {
    const used = new Set();
    for (const def of list()) {
      if (def.id === exceptId) continue;
      for (const k of def.keys || []) if (k) used.add(k);
    }
    return used;
  }
  function allocKeys(n, existing = [], exceptId = '') {
    const used = usedKeys(exceptId);
    const out = [];
    for (let i = 0; i < n; i++) {
      let k = String(existing[i] || '');
      if (!DIGITS.includes(k) || used.has(k) || out.includes(k)) k = '';
      if (!k) {
        // prefere o número da própria câmera (câmera 3 = tecla 3, câmera 4 = tecla 4)
        const pref = DIGITS[i] || '';
        if (pref && !used.has(pref) && !out.includes(pref)) k = pref;
      }
      if (!k) k = DIGITS.find((d) => !used.has(d) && !out.includes(d)) || '';
      out.push(k);
      if (k) used.add(k);
    }
    return out;
  }
  function applyKeys(def) {
    def.keys = allocKeys(def.shots, def.keys || [], def.id);
    for (let i = 1; i <= def.shots; i++) {
      const src = S.sources.get(outputId(def.id, i));
      if (!src) continue;
      src.autoKey = def.keys[i - 1] || '';
      src.autoEscape = def.escape === i;
      src.label = `${def.name} ${i}${src.autoEscape ? ' · fuga' : ''}`;
    }
    try { renderTiles?.(); } catch {}
  }
  function keyTarget(key) {
    for (const def of list()) {
      const idx = (def.keys || []).indexOf(key);
      if (idx < 0) continue;
      const id = outputId(def.id, idx + 1);
      if (S.sources.has(id)) return id;
    }
    return null;
  }
  function onDigit(e) {
    if (e.defaultPrevented || mvMounts > 0 || S.switcher) return; // no modo Mesa, 1–9 pertencem à prévia/corte da mesa
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
    if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.modal-back')) return;
    const k = /^[1-9]$/.test(e.key) ? e.key : (/^Numpad([1-9])$/.exec(e.code || '') || [])[1];
    if (!k) return;
    const id = keyTarget(k);
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    onShortcut?.(id);
  }
  window.addEventListener('keydown', onDigit);

  function outSize() {
    const cw = Number(comp?.canvas?.width) || 1280;
    const ch = Number(comp?.canvas?.height) || 720;
    const w = Math.max(480, Math.min(OUT_CAP, cw));
    return { w: w % 2 ? w - 1 : w, h: Math.round(((w % 2 ? w - 1 : w) * ch) / cw / 2) * 2 };
  }

  async function loadDetector() {
    if (detector) return detector;
    if (detectorP) return detectorP;
    detectorP = (async () => {
      const mod = await import(`${BASE}/vision_bundle.mjs`);
      const fileset = { wasmLoaderPath: `${BASE}/vision_wasm_internal.js`, wasmBinaryPath: `${BASE}/vision_wasm_internal.wasm` };
      let last;
      for (const delegate of ['GPU', 'CPU']) {
        try {
          detector = await mod.FaceDetector.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: `${BASE}/blaze_face_short_range.tflite`, delegate },
            runningMode: 'IMAGE',
            minDetectionConfidence: 0.32,
          });
          return detector;
        } catch (e) { last = e; }
      }
      throw last;
    })();
    detectorP.catch((e) => { detectorError = e?.message || String(e); detectorP = null; });
    return detectorP;
  }

  function inputs() {
    return [...S.sources.values()].filter((s) => s.el && !s.autoFrame && ['camera', 'uvc', 'ingest', 'screen', 'browser', 'media'].includes(s.kind));
  }

  // ---------- rastreamento de rostos ----------
  function detectFaces(rt, now) {
    if (!detector) return;
    const gap = rt.detectGap || DETECT_MS;
    if (now - (rt.faceAt || 0) < gap) return;
    const el = rt.inputEl;
    const vw = el.videoWidth || el.naturalWidth;
    const vh = el.videoHeight || el.naturalHeight;
    if (!vw || !vh) return;
    // Miniatura para o detector: o custo cai muito e a precisão é suficiente para enquadrar.
    const dw = Math.max(160, Math.min(DETECT_W, vw));
    const dh = Math.max(90, Math.round((dw * vh) / vw / 2) * 2);
    if (!rt.detCanvas || rt.detCanvas.width !== dw || rt.detCanvas.height !== dh) {
      rt.detCanvas = mk(dw, dh);
      rt.detCtx = rt.detCanvas.getContext('2d', { alpha: false });
      rt.detCtx.imageSmoothingQuality = 'low';
    }
    const t0 = performance.now();
    let res;
    try {
      rt.detCtx.drawImage(el, 0, 0, dw, dh);
      res = detector.detect(rt.detCanvas);
    } catch (e) { return; }
    rt.faceAt = now;
    const faces = [];
    for (const d of res.detections || []) {
      const b = d.boundingBox;
      if (!b) continue;
      const kp = d.keypoints && d.keypoints[3];
      faces.push({
        x: (b.originX + b.width / 2) / dw,
        y: (b.originY + b.height / 2) / dh,
        fh: b.height / dh,
        area: (b.width / dw) * (b.height / dh),
        mouthY: kp ? kp.y / dh : undefined,
      });
    }
    for (let i = faces.length - 1; i >= 0; i--) if (faces[i].fh < 0.035) faces.splice(i, 1);
    faces.sort((a, b) => b.area - a.area);
    const tracks = rt.tracks;
    const used = new Set();
    for (const f of faces) {
      let best = null;
      let bestD = 0.16;
      for (const tr of tracks) {
        if (used.has(tr.id) || now - tr.seen > TRACK_LOST_MS) continue;
        const d = Math.hypot(tr.x - f.x, tr.y - f.y);
        if (d < bestD) { bestD = d; best = tr; }
      }
      if (best) {
        used.add(best.id);
        const M = MOTION[rt.def.motion] || MOTION.fluid;
        const dtF = Math.max(0.05, Math.min(0.6, (now - best.seen) / 1000));
        best.px = best.sx;
        best.py = best.sy;
        best.sx = euroStep(best.mx, f.x, dtF, M.measure[0], M.measure[1]);
        best.sy = euroStep(best.my, f.y, dtF, M.measure[0], M.measure[1]);
        best.hits = (best.hits || 1) + 1;
        if (Number.isFinite(f.mouthY)) {
          if (Number.isFinite(best.mouthY)) {
            const dm = Math.abs(f.mouthY - best.mouthY);
            best.mouthMotion = (best.mouthMotion || 0) * 0.65 + Math.min(0.08, dm) * 0.35;
          }
          best.mouthY = f.mouthY;
        }
        best.fhHist = best.fhHist || [f.fh];
        best.fhHist.push(f.fh);
        if (best.fhHist.length > 5) best.fhHist.shift();
        const sortedFh = [...best.fhHist].sort((a, b) => a - b);
        best.fhMed = sortedFh[Math.floor(sortedFh.length / 2)];
        best.sfh = euroStep(best.mf, best.fhMed, dtF, 0.55, 0.008);
        best.vx = (best.sx - best.px) / dtF;
        best.vy = (best.sy - best.py) / dtF;
        best.x = best.sx;
        best.y = best.sy;
        best.fh = best.sfh;
        best.area = best.area * 0.5 + f.area * 0.5;
        const rawAct = (best.mouthMotion || 0) * 6 + Math.hypot(best.vx || 0, best.vy || 0) * 1.2 + (best.area || 0) * 0.2;
        best.activity = best.activity === undefined ? rawAct : best.activity * 0.72 + rawAct * 0.28;
        best.seen = now;
      } else {
        const tr = {
          id: ++tid, x: f.x, y: f.y, fh: f.fh, area: f.area, seen: now,
          mx: newEuro(), my: newEuro(), mf: newEuro(),
          sx: f.x, sy: f.y, sfh: f.fh, px: f.x, py: f.y, vx: 0, vy: 0,
          hits: 1, fhHist: [f.fh], fhMed: f.fh, mouthY: f.mouthY, mouthMotion: 0, activity: 0,
        };
        tracks.push(tr);
        used.add(tr.id);
      }
    }
    rt.tracks = tracks.filter((tr) => now - tr.seen < TRACK_LOST_MS + 400);
    rt.faceCount = faces.length;
    rt.stats.detectMs += performance.now() - t0;
    rt.stats.detects++;
  }

  function rankedTracks(rt) {
    return [...rt.tracks].sort((a, b) => b.area - a.area);
  }

  function bindCams(rt, now) {
    const M = MOTION[rt.def.motion] || MOTION.fluid;
    const alive = rt.tracks.filter((tr) => now - tr.seen < TRACK_LOST_MS);
    const used = new Set();
    for (const cam of rt.cams) {
      // a câmera de fuga é um plano aberto fixo: não "gasta" um rosto
      if (cam.manual) { cam.trackId = 0; continue; }
      if (rt.def.escape === cam.i) { cam.trackId = 0; cam.lostAt = 0; continue; }
      let tr = cam.trackId ? alive.find((x) => x.id === cam.trackId) : null;
      if (tr) {
        used.add(tr.id);
        cam.lostAt = 0;
        continue;
      }
      if (cam.trackId) {
        // Câmera de close fica presa à mesma pessoa: segura por muito mais tempo antes de trocar.
        if (!cam.lostAt) {
          cam.lostAt = now;
          cam.lostX = cam.lastTx ?? 0.5;
          cam.lostY = cam.lastTy ?? 0.5;
        }
        if (now - cam.lostAt < 10000) continue;
        cam.trackId = 0;
      }
      const cands = alive.filter((x) => !used.has(x.id) && x.hits >= M.hits && now - x.seen < 300 && (x.fhMed || x.fh) > 0.035);
      if (!cands.length) continue;
      // Depois de perder o rosto, só reocupa a vaga se alguém aparecer perto de onde a pessoa estava.
      let pool = cands;
      if (cam.lostX != null) {
        const perto = cands.filter((x) => Math.hypot((x.sx ?? x.x) - cam.lostX, (x.sy ?? x.y) - cam.lostY) < 0.30);
        if (perto.length) pool = perto;
        else continue;
      }
      // Com duas pessoas, a ordem dos closes é a ordem no quadro: câmera 2 = esquerda, câmera 3 = direita (e mantém).
      pool.sort((a, b) => (a.sx ?? a.x) - (b.sx ?? b.x));
      cam.trackId = pool[0].id;
      cam.lostAt = 0;
      cam.lostX = null;
      cam.lostY = null;
      used.add(pool[0].id);
    }
    rt.focusAt = now;
  }

  function drawCam(rt, cam, now, interval) {
    if (now - (cam.lastDraw || 0) < interval) return;
    const el = rt.inputEl;
    const vw = el.videoWidth || el.naturalWidth;
    const vh = el.videoHeight || el.naturalHeight;
    if (!vw || !vh) return;
    const ft = el.currentTime;
    if (cam.drew && ft === cam.frameTime) return;
    const tr = cam.trackId ? rt.tracks.find((x) => x.id === cam.trackId) : null;
    const F = STYLE[rt.def.style] || STYLE.medium;
    const M = MOTION[rt.def.motion] || MOTION.fluid;
    const dtCam = cam.lastDraw ? Math.min(0.1, (now - cam.lastDraw) / 1000) : 0.033;
    const lastX = cam.lastTx ?? 0.5;
    const lastY = cam.lastTy ?? 0.5;
    const lastZ = cam.lastZ ?? (rt.def.style === 'wide' ? 1 : 1.12);
    const isEscape = rt.def.escape === cam.i;
    let tx = lastX;
    let ty = lastY;
    let z = lastZ;
    // Modo Movimento 3/4: câmeras extras exploram o quadro devagar quando o rosto não está ativo.
    const roamCfg = M.roam;
    const roamCam = !cam.manual && !!roamCfg && cam.i >= 3 && !isEscape && (rt.faceCount || 0) < 2 && !(S.solo === cam.id || S.take === cam.id);
    const faceActive = !!tr && (tr.activity || 0) >= (roamCfg?.quiet ?? Infinity);
    let roaming = false;
    if (roamCam) {
      if (faceActive) cam.roamReadyAt = now + roamCfg.settle;
      else if (!cam.roamReadyAt) cam.roamReadyAt = now + roamCfg.settle;
      if (!faceActive && now >= cam.roamReadyAt) {
        if (cam.roamTx == null || now >= cam.roamNext) {
          const zt = roamCfg.z[0] + Math.random() * (roamCfg.z[1] - roamCfg.z[0]);
          const margin = 0.5 / zt + roamCfg.edge;
          cam.roamTz = zt;
          cam.roamTx = clamp(margin + Math.random() * Math.max(0.01, 1 - margin * 2), margin, 1 - margin);
          cam.roamTy = clamp(margin + Math.random() * Math.max(0.01, 1 - margin * 2), margin, 1 - margin);
          cam.roamNext = now + roamCfg.every[0] + Math.random() * (roamCfg.every[1] - roamCfg.every[0]);
        }
        tx = cam.roamTx;
        ty = cam.roamTy;
        z = cam.roamTz;
        roaming = true;
      }
    }

    if (isEscape) {
      // câmera de fuga = plano aberto, sem recorte (o quadro inteiro da fonte)
      tx = 0.5;
      ty = 0.5;
      z = 1;
    } else if (tr && !roaming) {
      const fh = tr.fhMed || tr.sfh || tr.fh;
      const maxZoom = (rt.def.style === 'close' ? 3.2 : rt.def.style === 'medium' ? 2.6 : 2.35) * (rt.def.motion === 'dynamic' ? 0.82 : 1);
      const wantZ = clamp(rt.def.style === 'wide' ? 1 : F / Math.max(0.05, fh), 1, maxZoom);
      // Zoom só muda quando o rosto mudou de tamanho o suficiente (histerese).
      if (Math.abs(wantZ - lastZ) > Math.max(0.04, lastZ * M.deadZoom)) z = wantZ;
      const wantX = (tr.sx ?? tr.x) + clamp((tr.vx || 0) * M.lead, -0.035, 0.035);
      const wantY = (tr.sy ?? tr.y) + clamp((tr.vy || 0) * M.lead, -0.035, 0.035) + 0.08 / z;
      // Zona morta: o rosto pode se mexer um pouco dentro do quadro sem a câmera ir atrás.
      if (Math.hypot(wantX - lastX, wantY - lastY) > M.deadPos) { tx = wantX; ty = wantY; }
    }
    if (cam.manual) { tx = cam.manual.x; ty = cam.manual.y; z = cam.manual.z; }
    // Limita a velocidade do movimento para não dar "pulo" de enquadramento.
    const maxPos = (roaming ? roamCfg.maxPos : M.maxPos) * dtCam;
    tx = clamp(tx, lastX - maxPos, lastX + maxPos);
    ty = clamp(ty, lastY - maxPos, lastY + maxPos);
    const maxZ = lastZ * (roaming ? roamCfg.maxZoom : M.maxZoom) * dtCam;
    z = clamp(z, lastZ - maxZ, lastZ + maxZ);
    const half = 0.5 / z;
    tx = clamp(tx, half, 1 - half);
    ty = clamp(ty, half, 1 - half);
    cam.lastTx = tx;
    cam.lastTy = ty;
    cam.lastZ = z;
    cam.fx = euroStep(cam.fxEuro, tx, dtCam, M.pos[0], M.pos[1]);
    cam.fy = euroStep(cam.fyEuro, ty, dtCam, M.pos[0], M.pos[1]);
    cam.fz = euroStep(cam.fzEuro, z, dtCam, M.zoom[0], M.zoom[1]);
    const sw = vw / cam.fz;
    const sh = vh / cam.fz;
    const sx = clamp(cam.fx * vw - sw / 2, 0, vw - sw);
    const sy = clamp(cam.fy * vh - sh / 2, 0, vh - sh);
    const { w, h } = outSize();
    if (cam.canvas.width !== w || cam.canvas.height !== h) { cam.canvas.width = w; cam.canvas.height = h; }
    const t0 = performance.now();
    cam.ctx.imageSmoothingEnabled = true;
    cam.ctx.imageSmoothingQuality = 'low';
    cam.ctx.drawImage(el, sx, sy, sw, sh, 0, 0, w, h);
    cam.box = { sx, sy, sw, sh };
    cam.frameTime = ft;
    cam.lastDraw = now;
    cam.drew = true;
    rt.stats.drawMs += performance.now() - t0;
    rt.stats.draws++;
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (document.hidden) return;
    if (now - lastTick < TICK - 4) return;
    lastTick = now;
    const visible = !document.hidden;
    for (const rt of groups.values()) {
      const input = S.sources.get(rt.def.from);
      if (!input?.el) continue;
      if (input.el !== rt.inputEl) { rt.inputEl = input.el; rt.tracks = []; for (const c of rt.cams) { c.trackId = 0; c.drew = false; } }
      if (!rt.inputEl.videoWidth && !rt.inputEl.naturalWidth) continue;
      rt.detectGap = visible ? DETECT_MS : DETECT_IDLE_MS;
      if (detector) {
        try { detectFaces(rt, now); } catch {}
        bindCams(rt, now);
      }
      if (rt.def.autoCut) { try { autoDirector(rt, now); } catch {} }
      for (const cam of rt.cams) { try { drawCam(rt, cam, now, 1000 / OUT_FPS - 6); } catch {} }
    }
  }

  function escapeId(rt) {
    return rt.def.escape === 'source' ? rt.def.from : outputId(rt.def.id, Number(rt.def.escape) || 1);
  }

  function audioActive(from) {
    try {
      const ch = mixer?.sources?.get(from + ':audio') || mixer?.sources?.get(from);
      if (!ch) return true; // sem canal de áudio: decide pela imagem
      const rms = mixer.levelDb?.(ch.id)?.rms;
      return !Number.isFinite(rms) || rms > -48;
    } catch { return true; }
  }

  function autoDirector(rt, now, force = false) {
    const d = rt.director;
    if (!force && now < d.manualUntil) return;
    const pacing = normalizePacing(rt.def);
    const pacingKey = `${pacing.hold}|${pacing.confirm}|${pacing.margin}|${pacing.variance}`;
    if (d.pacingKey !== pacingKey || !d.holdNow) {
      d.pacingKey = pacingKey;
      d.holdNow = jitter(pacing.hold, pacing.variance);
      d.confirmNow = jitter(pacing.confirm, pacing.variance * 0.6);
    }
    const esc = escapeId(rt);
    d.cuts = (d.cuts || []).filter((x) => now - x < 60000);
    if (!force && now < (d.overflowUntil || 0)) return;
    const cands = rt.cams.map((cam) => {
      if (rt.def.escape === cam.i) return null;
      const tr = cam.trackId ? rt.tracks.find((x) => x.id === cam.trackId) : null;
      if (!tr || now - tr.seen > 700 || (tr.hits || 0) < 3) return null;
      return { id: outputId(rt.def.id, cam.i), score: tr.activity || 0, trackId: tr.id, pref: (tr.hits || 0) * 10 - cam.i };
    }).filter(Boolean);
    const curCam = rt.cams.find((cam) => outputId(rt.def.id, cam.i) === d.current);
    const curTrack = curCam?.trackId ? rt.tracks.find((x) => x.id === curCam.trackId) : null;
    const target = autoDirectorTarget({
      escapeId: esc,
      current: d.current,
      currentScore: curTrack?.activity || 0,
      candidates: cands,
      now,
      lastCut: d.lastCut,
      hold: d.holdNow * 1000,
      minScore: pacing.minScore,
      margin: pacing.margin,
      audioActive: audioActive(rt.def.from),
    });
    if (force) {
      d.current = target;
      d.lastCut = now;
      d.cand = null;
      onAutoCut?.(target);
      return;
    }
    if (target === d.current) { d.cand = null; return; }
    // estabilidade: o alvo precisa permanecer o mesmo por um tempo antes do corte
    if (d.cand !== target) { d.cand = target; d.candAt = now; return; }
    if (now - d.candAt < d.confirmNow * 1000) return;
    if (d.current && now - d.lastCut < d.holdNow * 1000) return;
    // limite de cortes por minuto: se excedeu, respira na fuga
    if (d.cuts.length >= pacing.maxCuts && target !== esc) {
      d.overflowUntil = now + 12000;
      d.cand = esc;
      d.candAt = now;
      return;
    }
    d.current = target;
    d.lastCut = now;
    d.cand = null;
    d.cuts.push(now);
    d.holdNow = jitter(pacing.hold, pacing.variance);
    d.confirmNow = jitter(pacing.confirm, pacing.variance * 0.6);
    onAutoCut?.(target);
  }

  function markCurrent(id) {
    const now = performance.now();
    for (const rt of groups.values()) {
      const ids = [...rt.cams.map((c) => outputId(rt.def.id, c.i)), rt.def.from];
      if (ids.includes(id)) {
        rt.director.current = id;
        rt.director.lastCut = now;
        rt.director.cand = null;
      }
    }
  }

  function noteManual(id) {
    const now = performance.now();
    for (const rt of groups.values()) {
      const ids = [...rt.cams.map((c) => outputId(rt.def.id, c.i)), rt.def.from];
      if (ids.includes(id)) rt.director.manualUntil = now + 9000;
    }
  }

  function startLoop() { if (!raf) { lastTick = 0; raf = requestAnimationFrame(tick); } }
  function stopLoopIfIdle() { if (!groups.size && raf) { cancelAnimationFrame(raf); raf = 0; } }

  // ---------- ciclo de vida das saídas ----------
  function disposeRuntime(rt) {
    for (const cam of rt.cams) {
      try { cam.stream?.getTracks?.().forEach((t) => t.stop()); } catch {}
      try { cam.ctx?.clearRect?.(0, 0, cam.canvas.width, cam.canvas.height); } catch {}
    }
    rt.cams = [];
  }

  function outputId(groupId, i) { return `auto:${groupId}:${i}`; }

  function buildCam(rt, i) {
    const { w, h } = outSize();
    const canvas = mk(w, h);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    const stream = canvas.captureStream(OUT_FPS);
    const id = outputId(rt.def.id, i);
    let src = S.sources.get(id);
    if (!src) src = addVideoSource(id, stream, {
      kind: 'camera',
      label: `${rt.def.name} ${i}${rt.def.escape === i ? ' · fuga' : ''}`,
      ownerId: 'host',
      camOff: false,
    });
    else if (src.el && src.el.srcObject !== stream) src.el.srcObject = stream;
    if (src) {
      src.autoFrame = rt.def.id;
      src.autoCam = i;
      src.autoKey = (rt.def.keys || [])[i - 1] || '';
      src.autoEscape = rt.def.escape === i;
      src.camOff = false;
      src.afStream = stream;
    }
    return {
      i, id, canvas, ctx, stream, fx: 0.5, fy: 0.5, fz: 1, trackId: 0, box: null, lastDraw: 0, drew: false, frameTime: -1,
      fxEuro: newEuro(), fyEuro: newEuro(), fzEuro: newEuro(), lastTx: 0.5, lastTy: 0.5, lastZ: 1, lostAt: 0,
      roamReadyAt: 0, roamNext: 0, roamTx: null, roamTy: null, roamTz: null,
      manual: rt.def.framing?.[i] ? { x: rt.def.framing[i].x, y: rt.def.framing[i].y, z: rt.def.framing[i].z } : null,
      locked: !!rt.def.framing?.[i]?.locked,
    };
  }

  function ensureRuntime(def, { stage = false } = {}) {
    const input = S.sources.get(def.from);
    if (!input?.el) return null;
    let rt = groups.get(def.id);
    if (rt && rt.inputEl === input.el && rt.cams.length === def.shots) {
      rt.def = def;
      return rt;
    }
    if (rt) disposeRuntime(rt);
    def.keys = allocKeys(def.shots, def.keys || [], def.id);
    if (def.escape !== 'source') def.escape = Math.max(1, Math.min(def.shots, Number(def.escape) || 1));
    if (!PACING[def.cutRate]) def.cutRate = 'balanced';
    def.custom = normalizeCustom(def.custom);
    rt = { def, inputEl: input.el, cams: [], tracks: [], faceAt: 0, faceCount: 0, building: true, detCanvas: null, detCtx: null, stats: { draws: 0, drawMs: 0, detects: 0, detectMs: 0 }, director: { current: null, cand: null, candAt: 0, lastCut: 0, manualUntil: 0 } };
    groups.set(def.id, rt);
    for (let i = 1; i <= def.shots; i++) rt.cams.push(buildCam(rt, i));
    rt.building = false;
    startLoop();
    if (def.autoCut) setTimeout(() => { try { autoDirector(rt, performance.now(), true); } catch {} }, 900);
    loadDetector().catch((e) => { detectorError = e?.message || String(e); toast?.(`Detecção de rostos indisponível: ${detectorError}`, 'warn'); });
    if (stage) {
      const ids = rt.cams.map((c) => outputId(def.id, c.i)).filter((id) => S.sources.has(id));
      if (ids.length) {
        setStage(ids);
        if (ids.length === 2 && S.layout !== 'c-') S.layout = 'split';
        else if (ids.length >= 3 && S.layout !== 'c-') S.layout = 'grid';
      }
    }
    try { renderTiles?.(); } catch {}
    return rt;
  }

  function rebuildGroup(def) {
    const rt = groups.get(def.id);
    if (rt) disposeRuntime(rt);
    groups.delete(def.id);
    loadDetector().catch((e) => toast?.(`Detecção de rostos indisponível: ${e?.message || e}`, 'warn'));
    return ensureRuntime(def);
  }

  function removeOutputs(def) {
    for (let i = 1; i <= 8; i++) {
      const id = outputId(def.id, i);
      if (!S.sources.has(id)) continue;
      try { S.sources.get(id)?.afStream?.getTracks?.().forEach((t) => t.stop()); } catch {}
      try { window.__castdeck?.removeSource?.(id); } catch {}
    }
  }

  function removeGroup(id, { silent = false } = {}) {
    const idx = list().findIndex((g) => g.id === id);
    if (idx < 0) return;
    const def = list()[idx];
    list().splice(idx, 1);
    const rt = groups.get(id);
    if (rt) { disposeRuntime(rt); groups.delete(id); }
    removeOutputs(def);
    saveStudio?.();
    try { renderTiles?.(); } catch {}
    stopLoopIfIdle();
    if (!silent) toast?.('Câmeras automáticas removidas.', 'ok');
  }

  function removeGroupsFor(sourceId) {
    for (const def of [...list()]) if (def.from === sourceId) removeGroup(def.id, { silent: true });
  }

  let restoreMvOpened = false;
  function restore(opts = {}) {
    if (!list().length) return;
    let changed = false;
    for (const def of [...list()]) {
      if (!S.sources.has(def.from)) continue;
      const rt = groups.get(def.id);
      if (rt?.building) continue;
      if (rt && rt.cams.length === def.shots) continue;
      ensureRuntime(def);
      changed = true;
    }
    if (changed) { try { renderTiles?.(); } catch {} }
    // Estúdio salvo com câmeras automáticas: já abre o multiviewer para o operador.
    const temCameras = [...groups.values()].some((g) => g.cams?.length > 0);
    if (opts.openMv && temCameras && !restoreMvOpened && !S.switcher) {
      restoreMvOpened = true;
      setTimeout(() => { try { openMultiviewer(); } catch {} }, 650);
    }
  }

  // ---------- prévia do diálogo ----------
  function previewFaces(def) {
    const input = S.sources.get(def.from);
    const el = input?.el;
    if (!el || !(el.videoWidth || el.naturalWidth)) return { faces: [], el: null };
    if (!detector) { loadDetector().catch(() => {}); return { faces: [], el }; }
    let faces = [];
    try {
      const res = detector.detect(el);
      const vw = el.videoWidth || el.naturalWidth;
      const vh = el.videoHeight || el.naturalHeight;
      faces = (res.detections || []).map((d) => {
        const b = d.boundingBox;
        return { x: b.originX / vw, y: b.originY / vh, w: b.width / vw, h: b.height / vh, area: (b.width * b.height) / (vw * vh) };
      });
    } catch {}
    return { faces, el };
  }

  async function openDialog(existingId = '') {
    const def = existingId ? groupOf(existingId) : null;
    const sources = inputs();
    if (!sources.length) return toast?.('Adicione uma câmera, tela, mídia ou Browser antes de usar as Câmeras Automáticas.', 'warn');
    const from0 = def?.from && sources.some((s) => s.id === def.from) ? def.from : (sources.find((s) => s.id === 'host:cam')?.id || sources[0].id);
    const shots0 = def?.shots || 2;
    const style0 = def?.style || 'close';
      const opts = sources.map((s) => `<option value="${esc(s.id)}" ${s.id === from0 ? 'selected' : ''}>${esc(s.label || s.id)}</option>`).join('');
    const res = await modal(
      `<div class="af-dialog">
        <h3>Câmeras Automáticas</h3>
        <p class="sub">Uma fonte vira várias câmeras que encontram as pessoas e enquadram sozinhas — estilo Mevo. O som continua vindo da fonte original.</p>
              <div class="modal-actions af-actions af-actions-top"><button class="btn" id="af-multi">Multiviewer</button>${def ? '<button class="btn danger" id="af-remove">Remover</button>' : ''}<span class="grow"></span><button class="btn" data-close>Cancelar</button><button class="btn primary" id="af-ok">${def ? 'Salvar' : 'Criar câmeras'}</button></div>
              <div class="af-dtv-banner" id="af-dtv-banner" hidden>
          <span class="af-dtv-dot"></span>
          <div class="af-dtv-txt"><b>Diretor automático ativo</b><span>Ele está cortando sozinho — isso pode atrapalhar a operação manual.</span></div>
          <button type="button" class="btn sm" id="af-dtv-off">Desligar</button>
        </div>
        <div class="af-top">
        <div class="af-top-hd"><b>Prévia ao vivo</b><span class="af-acc-hint" id="af-status-top">analisando…</span></div>
        <div class="af-prev-wrap"><canvas id="af-prev" width="640" height="360"></canvas><span class="af-prev-tag" id="af-status">analisando…</span></div>
        <label class="field"><span>Nome</span><input class="input" id="af-name" maxlength="60" value="${esc(def?.name || 'Câmeras Automáticas')}"></label>
      </div>
      <div class="af-accordions">
      <details class="af-acc" open>
        <summary><span>Entrada e câmeras</span><span class="af-acc-hint" id="af-sum-cams">…</span></summary>
        <div class="af-acc-body"><label class="field"><span>Fonte de entrada</span><select class="input" id="af-from">${opts}</select></label>
        <div class="field"><span>Quantidade de câmeras</span>
          <div class="af-seg" id="af-shots">${[1, 2, 3, 4].map((n) => `<button type="button" class="btn sm ${n === shots0 ? 'active' : ''}" data-af-shots="${n}">${n}</button>`).join('')}</div>
        </div>
        <label class="field"><span>Câmera de fuga (sem recorte)</span><select class="input" id="af-escape"></select></label>
        </div>
      </details>
      <details class="af-acc" id="af-dir-sec">
        <summary><span>Diretor automático (DTV)</span><span class="af-acc-hint" id="af-sum-dir">desligado</span></summary>
        <div class="af-acc-body"><label class="check af-row"><input type="checkbox" id="af-autocut"> <span>Diretor automático (DTV) — corta para quem se mexe e, na dúvida, fica na fuga</span></label>
        <label class="field"><span>Ritmo dos cortes</span><select class="input" id="af-cutrate">
          <option value="calm">Calmo — mais espaçado</option>
          <option value="balanced">Equilibrado — padrão</option>
          <option value="lively">Agitado — cortes mais frequentes</option>
          <option value="custom">Personalizado — você define o tempo e a variação</option>
        </select></label>
        <div id="af-custom" class="af-custom" hidden>
          <div class="af-custom-hd"><b>Tempo de reação personalizado</b><span>cada corte varia um pouco para não ficar metronômico</span></div>
          <label class="af-range"><span>Tempo mínimo por câmera <b id="af-hold-v">5,0 s</b></span><input type="range" id="af-hold" min="2" max="20" step="0.5"></label>
          <label class="af-range"><span>Confirmação antes de cortar <b id="af-confirm-v">1,0 s</b></span><input type="range" id="af-confirm" min="0.3" max="4" step="0.1"></label>
          <label class="af-range"><span>Diferença para trocar de câmera <b id="af-margin-v">1,3×</b></span><input type="range" id="af-margin" min="1.05" max="2.5" step="0.05"></label>
          <label class="af-range"><span>Máximo de cortes por minuto <b id="af-maxcuts-v">8</b></span><input type="range" id="af-maxcuts" min="2" max="20" step="1"></label>
          <label class="af-range"><span>Variação do ritmo <b id="af-variance-v">35%</b></span><input type="range" id="af-variance" min="0" max="80" step="5"></label>
        </div>
        <p class="hint" id="af-dir-hint">Na dúvida (silêncio, rostos parecidos, ninguém confiável) o diretor fica na câmera de fuga. A escolha manual pausa o diretor por 9 s.</p></div>
      </details>
      <details class="af-acc">
        <summary><span>Movimento e enquadramento</span><span class="af-acc-hint" id="af-sum-motion">…</span></summary>
        <div class="af-acc-body"><div class="field"><span>Movimento da câmera</span>
          <div class="af-seg" id="af-motion">${[['fluid', 'Fluido'], ['cinema', 'Cinema'], ['dynamic', 'Dinâmico'], ['roaming', 'Movimento 3/4']].map(([k, l]) => `<button type="button" class="btn sm ${k === (def?.motion || 'fluid') ? 'active' : ''}" data-af-motion="${k}">${l}</button>`).join('')}</div>
        </div>
        <div class="field"><span>Enquadramento</span>
          <div class="af-seg" id="af-style">${[['close', 'Close (rosto)'], ['medium', 'Médio'], ['wide', 'Aberto']].map(([k, l]) => `<button type="button" class="btn sm ${k === style0 ? 'active' : ''}" data-af-style="${k}">${l}</button>`).join('')}</div>
        </div>
        </div>
      </details>
      <details class="af-acc">
        <summary><span>Atalhos das câmeras</span><span class="af-acc-hint">1–9</span></summary>
        <div class="af-acc-body"><div class="field"><span>Atalhos (cada câmera)</span>
          <div class="af-keys" id="af-keys"></div>
        </div>
        </div>
      </details>
      <details class="af-acc">
        <summary><span>Enquadramento manual e trava</span><span class="af-acc-hint" id="af-frame-sum">automático</span></summary>
        <div class="af-acc-body">
          <label class="field"><span>Câmera</span><select class="input" id="af-frame-cam"></select></label>
          <div class="row" style="gap:10px;flex-wrap:wrap">
            <label class="field grow" style="min-width:120px"><span>Zoom <b id="af-frame-zv"></b></span><input type="range" id="af-frame-z" min="1" max="4" step="0.01"></label>
            <label class="field grow" style="min-width:120px"><span>Horizontal <b id="af-frame-xv"></b></span><input type="range" id="af-frame-x" min="0" max="1" step="0.005"></label>
            <label class="field grow" style="min-width:120px"><span>Vertical <b id="af-frame-yv"></b></span><input type="range" id="af-frame-y" min="0" max="1" step="0.005"></label>
          </div>
          <label class="check af-row"><input type="checkbox" id="af-frame-lock"> <span>🔒 Travar o enquadramento desta câmera (não segue o rosto e não faz roam)</span></label>
          <div class="row" style="margin-top:8px">
            <button type="button" class="btn sm" id="af-frame-capture">Usar enquadramento atual</button>
            <button type="button" class="btn sm ghost" id="af-frame-clear">Voltar ao automático</button>
          </div>
          <p class="hint" style="margin:8px 0 0">O enquadramento manual desliga o seguimento de rosto só desta câmera. O cadeado mantém o quadro parado.</p>
        </div>
      </details>

      </div>

      </div>`,
      {
        onMount(m, close) {
          let shots = shots0;
          let style = style0;
          let motion = def?.motion || 'fluid';
          let keys = allocKeys(shots0, def?.keys || [], def?.id || '');
          let framing = JSON.parse(JSON.stringify(def?.framing || {}));
          let custom = normalizeCustom(def?.custom);
          let autoCut = !!def?.autoCut;
          let escape = def?.escape || 1;
          let cutRate = def?.cutRate || 'balanced';
          const cutRateSel = $('#af-cutrate', m);
          cutRateSel.value = cutRate;
          const fmtS = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s';
          const renderCustom = () => {
            $('#af-custom', m).hidden = cutRate !== 'custom';
            const set = (id, v) => { const el = $('#af-' + id, m); if (el) el.value = v; };
            set('hold', custom.hold); set('confirm', custom.confirm); set('margin', custom.margin); set('maxcuts', custom.maxCuts); set('variance', custom.variance);
            const txt = () => {
              $('#af-hold-v', m).textContent = fmtS(custom.hold);
              $('#af-confirm-v', m).textContent = fmtS(custom.confirm);
              $('#af-margin-v', m).textContent = Number(custom.margin).toFixed(2).replace('.', ',') + '×';
              $('#af-maxcuts-v', m).textContent = String(custom.maxCuts);
              $('#af-variance-v', m).textContent = Math.round(custom.variance) + '%';
            };
            txt();
            const bind = (id, key, fmt) => {
              const el = $('#af-' + id, m);
              if (!el) return;
              el.oninput = () => { custom[key] = Number(el.value); txt(); };
            };
            bind('hold', 'hold'); bind('confirm', 'confirm'); bind('margin', 'margin'); bind('maxcuts', 'maxCuts'); bind('variance', 'variance');
          };
          cutRateSel.onchange = () => { cutRate = cutRateSel.value; renderCustom(); updateSum(); };
          $('#af-autocut', m).checked = autoCut;
          const escapeSel = $('#af-escape', m);
          const renderEscape = () => {
            if (escape !== 'source' && Number(escape) > shots) escape = 1;
            escapeSel.innerHTML = Array.from({ length: shots }, (_, i) => i + 1).map((n) => `<option value="${n}">Auto ${n}${n === 1 ? ' (padrão)' : ''}</option>`).join('') + '<option value="source">Fonte original (a que gerou as câmeras)</option>';
            escapeSel.value = String(escape);
          };
          renderEscape();
          escapeSel.onchange = () => { escape = escapeSel.value === 'source' ? 'source' : Number(escapeSel.value); };
          const from = $('#af-from', m);
          const cv = $('#af-prev', m);
          const ctx = cv.getContext('2d');
          const status = $('#af-status', m);
          let alive = true;
          const frameCam = $('#af-frame-cam', m);
          const frameZ = $('#af-frame-z', m), frameX = $('#af-frame-x', m), frameY = $('#af-frame-y', m), frameLock = $('#af-frame-lock', m);
          const frameSum = $('#af-frame-sum', m);
          const frameCams = () => Array.from({ length: shots }, (_, i) => {
            const c = groups.get(def?.id)?.cams.find((x) => x.i === i + 1);
            return { i: i + 1, label: 'Auto ' + (i + 1) + (c?.manual ? (c.locked ? ' 🔒' : ' ✎') : '') };
          });
          const renderFrameCams = () => {
            const cur = Number(frameCam.value) || 1;
            frameCam.innerHTML = frameCams().map((c) => `<option value="${c.i}"${c.i === cur ? ' selected' : ''}>${c.label}</option>`).join('');
          };
          const loadFrame = () => {
            const i = Number(frameCam.value) || 1;
            const f = framing[i] || {};
            const cam = groups.get(def?.id)?.cams.find((x) => x.i === i);
            const x = f.x ?? cam?.lastTx ?? 0.5;
            const y = f.y ?? cam?.lastTy ?? 0.5;
            const z = f.z ?? cam?.lastZ ?? 1.1;
            frameX.value = String(x); frameY.value = String(y); frameZ.value = String(z);
            frameLock.checked = !!f.locked;
            $('#af-frame-xv', m).textContent = Math.round(x * 100) + '%';
            $('#af-frame-yv', m).textContent = Math.round(y * 100) + '%';
            $('#af-frame-zv', m).textContent = Number(z).toFixed(2) + '×';
            frameSum.textContent = f.x == null && f.z == null ? 'automático' : f.locked ? '🔒 travado' : 'manual';
          };
          const saveFrame = () => {
            const i = Number(frameCam.value) || 1;
            const f = { x: Number(frameX.value), y: Number(frameY.value), z: Number(frameZ.value), locked: !!frameLock.checked };
            framing[i] = f;
            const cam = groups.get(def?.id)?.cams.find((x) => x.i === i);
            if (cam) { cam.manual = { x: f.x, y: f.y, z: f.z }; cam.locked = f.locked; cam.trackId = 0; cam.lostAt = 0; }
            renderFrameCams(); loadFrame();
          };
          const clearFrame = () => {
            const i = Number(frameCam.value) || 1;
            delete framing[i];
            const cam = groups.get(def?.id)?.cams.find((x) => x.i === i);
            if (cam) { cam.manual = null; cam.locked = false; cam.trackId = 0; cam.lostAt = 0; }
            renderFrameCams(); loadFrame();
          };
          frameCam.onchange = loadFrame;
          frameLock.onchange = saveFrame;
          frameX.oninput = frameY.oninput = frameZ.oninput = saveFrame;
          $('#af-frame-capture', m).onclick = () => {
            const i = Number(frameCam.value) || 1;
            const cam = groups.get(def?.id)?.cams.find((x) => x.i === i);
            if (!cam) return;
            frameX.value = String(cam.lastTx ?? 0.5); frameY.value = String(cam.lastTy ?? 0.5); frameZ.value = String(cam.lastZ ?? 1.1); saveFrame();
          };
          $('#af-frame-clear', m).onclick = clearFrame;
          renderFrameCams(); loadFrame();
          const keysBox = $('#af-keys', m);
          const renderKeys = () => {
            keys = allocKeys(shots, keys, def?.id || '');
            renderEscape();
            keysBox.innerHTML = keys.map((k, i) => `<label class="af-key"><span>Câmera ${i + 1}</span><select class="input sm" data-af-key="${i}">${['', ...DIGITS].map((d) => `<option value="${d}"${d === k ? ' selected' : ''}>${d || '—'}</option>`).join('')}</select></label>`).join('');
            keysBox.querySelectorAll('[data-af-key]').forEach((sel) => (sel.onchange = () => { keys[Number(sel.dataset.afKey)] = sel.value; }));
          };
          renderKeys();
          const pickShots = () => { m.querySelectorAll('[data-af-shots]').forEach((b) => b.classList.toggle('active', Number(b.dataset.afShots) === shots)); renderKeys(); renderFrameCams(); loadFrame(); updateSum(); };
          const pickStyle = () => { m.querySelectorAll('[data-af-style]').forEach((b) => b.classList.toggle('active', b.dataset.afStyle === style)); updateSum(); };
          const pickMotion = () => { m.querySelectorAll('[data-af-motion]').forEach((b) => b.classList.toggle('active', b.dataset.afMotion === motion)); updateSum(); };
          const updateSum = () => {
            const rateLabel = { calm: 'calmo', balanced: 'equilibrado', lively: 'agitado', custom: 'personalizado' }[cutRate] || cutRate;
            $('#af-sum-cams', m).textContent = shots + (shots === 1 ? ' câmera' : ' câmeras') + ' · fuga ' + (escape === 'source' ? 'fonte original' : 'Auto ' + escape);
            $('#af-sum-dir', m).textContent = autoCut ? 'ligado · ' + rateLabel : 'desligado';
          $('#af-dir-sec', m)?.classList.toggle('af-dir-on', autoCut);
          const dtvBanner = $('#af-dtv-banner', m);
          if (dtvBanner) dtvBanner.hidden = !autoCut;
            $('#af-sum-motion', m).textContent = ({ fluid: 'fluido', cinema: 'cinema', dynamic: 'dinâmico', roaming: 'movimento 3/4' }[motion] || motion) + ' · ' + ({ close: 'close', medium: 'médio', wide: 'aberto' }[style] || style);
          };
          m.querySelectorAll('[data-af-shots]').forEach((b) => (b.onclick = () => { shots = Number(b.dataset.afShots); pickShots(); }));
          $('#af-autocut', m).onchange = () => { autoCut = $('#af-autocut', m).checked; updateSum(); };
          $('#af-dtv-off', m).onclick = () => {
            autoCut = false;
            $('#af-autocut', m).checked = false;
            updateSum();
          };
          m.querySelectorAll('[data-af-style]').forEach((b) => (b.onclick = () => { style = b.dataset.afStyle; pickStyle(); }));
          m.querySelectorAll('[data-af-motion]').forEach((b) => (b.onclick = () => { motion = b.dataset.afMotion; pickMotion(); }));
          renderCustom();
          updateSum();
          let faces = [];
          let faceAt = 0;
          let lastEl = null;
          let lastPaint = 0;
          const paint = (frameAt = performance.now()) => {
            if (!alive || !document.body.contains(cv)) { alive = false; return; }
            requestAnimationFrame(paint);
            if (frameAt - lastPaint < 30) return; // prévia a 30 fps
            lastPaint = frameAt;
            const d = { from: from.value, style };
            // detecção só ~4x/s; o vídeo é redesenhado a 30 fps com as caixas em cache
            if (frameAt - faceAt >= 250 || lastEl !== (S.sources.get(from.value)?.el || null)) {
              faceAt = frameAt;
              const r = previewFaces(d);
              faces = r.faces;
              lastEl = r.el;
              status.textContent = detectorError
                ? 'detecção indisponível'
                : !detector
                  ? 'carregando detector…'
                  : `${faces.length} rosto${faces.length === 1 ? '' : 's'} na fonte`;
              const top = $('#af-status-top', m);
              if (top) top.textContent = status.textContent;
            }
            const el = S.sources.get(from.value)?.el || null;
            ctx.fillStyle = '#0b0b12';
            ctx.fillRect(0, 0, cv.width, cv.height);
            if (!el || !(el.videoWidth || el.naturalWidth)) {
              ctx.fillStyle = '#64748b';
              ctx.font = '600 16px system-ui';
              ctx.textAlign = 'center';
              ctx.fillText('Fonte sem imagem no momento', cv.width / 2, cv.height / 2);
              return;
            }
            const vw = el.videoWidth || el.naturalWidth;
            const vh = el.videoHeight || el.naturalHeight;
            const sc = Math.min(cv.width / vw, cv.height / vh);
            const dw = vw * sc;
            const dh = vh * sc;
            const ox = (cv.width - dw) / 2;
            const oy = (cv.height - dh) / 2;
            try { ctx.drawImage(el, ox, oy, dw, dh); } catch {}
            for (let i = faces.length - 1; i >= 0; i--) if (faces[i].fh < 0.035) faces.splice(i, 1);
    faces.sort((a, b) => b.area - a.area);
            faces.forEach((f, i) => {
              const bx = ox + f.x * dw;
              const by = oy + f.y * dh;
              const bw = f.w * dw;
              const bh = f.h * dh;
              ctx.strokeStyle = ['#22d3ee', '#a78bfa', '#34d399', '#f59e0b'][i % 4];
              ctx.lineWidth = 2.5;
              ctx.strokeRect(bx, by, bw, bh);
              ctx.fillStyle = ctx.strokeStyle;
              ctx.font = '700 13px system-ui';
              ctx.textAlign = 'left';
              ctx.fillText(`Auto ${i + 1}`, bx + 6, Math.max(16, by - 6));
            });
          };
          loadDetector().catch((e) => { detectorError = e?.message || String(e); });
          requestAnimationFrame(paint);
          close && (m.querySelector('[data-close]').onclick = () => { alive = false; close(null); });
          $('#af-multi', m).onclick = () => { close(null); setTimeout(() => openMultiviewer(), 80); };
          if (def) {
            $('#af-remove', m).onclick = async () => {
              const ok = await (confirmDialog
                ? confirmDialog(`Remover todas as câmeras automáticas de “${def.name}”?`, { ok: 'Remover', danger: true })
                : Promise.resolve(true));
              if (!ok) return;
              alive = false;
              close(null);
              setTimeout(() => removeGroup(def.id), 120);
            };
          }
          $('#af-ok', m).onclick = () => {
            alive = false;
            const input = S.sources.get(from.value);
            if (!input?.el) return toast?.('Escolha uma fonte com imagem.', 'warn');
            close({ from: from.value, shots, style, motion, keys, autoCut, escape, cutRate, custom, framing, name: $('#af-name', m).value.trim() || 'Câmeras Automáticas' });
          };
        },
      },
    );
    if (!res) return null;
    if (def) {
      Object.assign(def, res);
      def.keys = allocKeys(def.shots, def.keys || [], def.id);
      applyKeys(def);
      // remove saídas que sobraram de uma quantidade maior
      for (let i = res.shots + 1; i <= 8; i++) {
        const id = outputId(def.id, i);
        if (S.sources.has(id)) { try { window.__castdeck.removeSource(id); } catch {} }
      }
      saveStudio?.();
      rebuildGroup(def);
      toast?.('Câmeras automáticas atualizadas.', 'ok');
      return def;
    }
    const nd = { id: 'af' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ...res };
    nd.keys = allocKeys(nd.shots, nd.keys || []);
    list().push(nd);
    saveStudio?.();
    loadDetector().catch((e) => toast?.(`Detecção de rostos indisponível: ${e?.message || e}`, 'warn'));
    ensureRuntime(nd, { stage: true });
    try { renderTiles?.(); } catch {}
    setTimeout(() => openMultiviewer(), 120);
    setTimeout(() => toast?.('Câmeras automáticas criadas. Edite ou remova pelo card de cada câmera.', 'ok'), 300);
    return nd;
  }

  // ---------- multiviewer broadcast (aba no estúdio, modal e janela) ----------
  function multiviewTiles() {
    const out = [];
    for (const def of list()) {
      for (let i = 1; i <= def.shots; i++) {
        const id = outputId(def.id, i);
        const src = S.sources.get(id);
        if (!src) continue;
        out.push({ id, key: (def.keys || [])[i - 1] || '', fuga: def.escape === i, label: src.label || `${def.name} ${i}`, defId: def.id, cam: i });
      }
      if (def.escape === 'source') {
        const src = S.sources.get(def.from);
        if (src) out.push({ id: def.from, key: '', fuga: true, label: `${src.label || def.name} · fuga` });
      }
    }
    return out;
  }

  function mountMultiviewer(container, opts = {}) {
    const tiles = multiviewTiles();
    if (!tiles.length) { toast?.('Crie Câmeras Automáticas para abrir o multiviewer.', 'warn'); return null; }
    let alive = true;
    let raf = 0;
    let last = 0;
    let selected = '';
    const wrap = document.createElement('div');
    wrap.className = 'mv-wrap' + (opts.popout ? ' mv-popout' : '');
    wrap.innerHTML = `<div class="mv-head">
      <span class="mv-live"><i></i>MULTIVIEWER</span>
      <span class="mv-count">${tiles.length} câmeras</span>
      <span class="mv-hint">clique corta · duplo clique também · atalhos 1–9</span>
      <span class="mv-clock"></span>
      <span class="mv-grow"></span>
      ${opts.popout ? '' : '<button type="button" class="btn sm" data-mv-window>⧉ Janela</button>'}
      ${opts.onClose ? '<button type="button" class="btn sm" data-mv-close>Fechar</button>' : ''}
    </div>
    <div class="mv-grid"></div>`;
    container.innerHTML = '';
    container.appendChild(wrap);
    const grid = wrap.querySelector('.mv-grid');
    const clock = wrap.querySelector('.mv-clock');
    const nTiles = tiles.length;
    grid.style.gridTemplateColumns = nTiles <= 1 ? '1fr' : nTiles <= 2 ? 'repeat(2,minmax(0,1fr))' : nTiles === 3 ? 'repeat(3,minmax(0,1fr))' : nTiles === 4 ? 'repeat(2,minmax(0,1fr))' : 'repeat(3,minmax(0,1fr))';
    grid.style.gridTemplateRows = nTiles <= 3 ? '1fr' : nTiles === 4 ? 'repeat(2,minmax(0,1fr))' : `repeat(${Math.ceil(nTiles / 3)},minmax(0,1fr))`;
    const mountedSig = tiles.map((x) => x.id + ':' + x.key).join('|');
    const cut = (id) => {
      markCurrent(id);
      opts.onCut ? opts.onCut(id) : onAutoCut?.(id);
    };
    for (const tile of tiles) {
      const card = document.createElement('div');
      card.className = 'mv-tile';
      card.dataset.id = tile.id;
      card.innerHTML = `<div class="mv-tally"><span class="mv-pgm">PGM</span><span class="mv-pvw">PVW</span></div>
        <canvas width="480" height="270"></canvas>
        <div class="mv-top"><span class="mv-fuga">${tile.fuga ? 'FUGA' : ''}</span></div>
        <div class="mv-label"><b>${esc(tile.label)}</b><span>${tile.key ? 'atalho ' + esc(tile.key) : 'sem atalho'}</span></div>
        <div class="mv-frame-actions">${tile.defId ? `<button type="button" class="btn sm" data-mv-frame title="Enquadramento manual">⚙</button><button type="button" class="btn sm ${groupOf(tile.defId)?.framing?.[tile.cam]?.locked ? 'on' : ''}" data-mv-lock title="Travar/liberar enquadramento">${groupOf(tile.defId)?.framing?.[tile.cam]?.locked ? '🔒' : '🔓'}</button>` : ''}</div>
        <div class="mv-actions"><button type="button" class="btn sm primary" data-cut>Entrar</button><button type="button" class="btn sm" data-stage>${S.stage.includes(tile.id) ? 'No palco' : 'Palco'}</button></div>`;
      const cv = card.querySelector('canvas');
      tile.canvas = cv;
      tile.ctx = cv.getContext('2d');
      tile.el = card;
      tile.stageBtn = card.querySelector('[data-stage]');
      card.querySelector('[data-cut]').onclick = (e) => { e.stopPropagation(); cut(tile.id); };
      const frameBtn = card.querySelector('[data-mv-frame]');
      const lockBtn = card.querySelector('[data-mv-lock]');
      tile.lockBtn = lockBtn;
      if (frameBtn) frameBtn.onclick = (e) => { e.stopPropagation(); openFraming(tile.defId, tile.cam, card.ownerDocument || document); };
      if (lockBtn) lockBtn.onclick = (e) => {
        e.stopPropagation();
        const on = toggleFramingLock(tile.defId, tile.cam);
        lockBtn.textContent = on ? '🔒' : '🔓';
        lockBtn.classList.toggle('on', on);
      };
      tile.stageBtn.onclick = (e) => {
        e.stopPropagation();
        const on = S.stage.includes(tile.id);
        setStage(on ? S.stage.filter((x) => x !== tile.id) : [...S.stage, tile.id]);
      };
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        selected = tile.id;
        cut(tile.id);
      });
      card.addEventListener('dblclick', (e) => {
        if (e.target.closest('button')) return;
        cut(tile.id);
      });
      grid.appendChild(card);
    }
    const keyWin = container.ownerDocument?.defaultView || window;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const k = /^[1-9]$/.test(e.key) ? e.key : (/^Numpad([1-9])$/.exec(e.code || '') || [])[1];
      const tile = k ? tiles.find((x) => x.key === k) : null;
      if (!tile) return;
      e.preventDefault();
      cut(tile.id);
    };
    keyWin.addEventListener('keydown', onKey);
    mvMounts++;
    const draw = (now) => {
      if (!alive || !container.isConnected) { alive = false; return; }
      raf = requestAnimationFrame(draw);
      if (now - last < 80) return;
      last = now;
      const sigNow = multiviewTiles().map((x) => x.id + ':' + x.key).join('|');
      if (sigNow !== mountedSig) {
        stop();
        setTimeout(() => mountMultiviewer(container, opts), 0);
        return;
      }
      if (clock) clock.textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const onAir = (id) => S.solo === id || S.take === id;
      for (const tile of tiles) {
        const el = S.sources.get(tile.id)?.el;
        const ctx = tile.ctx;
        if (el && (el.videoWidth || el.naturalWidth)) {
          const vw = el.videoWidth || el.naturalWidth;
          const vh = el.videoHeight || el.naturalHeight;
          const sc = Math.max(tile.canvas.width / vw, tile.canvas.height / vh);
          try { ctx.drawImage(el, (tile.canvas.width - vw * sc) / 2, (tile.canvas.height - vh * sc) / 2, vw * sc, vh * sc); } catch {}
        } else {
          ctx.fillStyle = '#05060a';
          ctx.fillRect(0, 0, tile.canvas.width, tile.canvas.height);
        }
        const air = onAir(tile.id);
        tile.el.classList.toggle('onair', air);
        tile.el.classList.toggle('selected', selected === tile.id);
        tile.el.classList.toggle('onstage', S.stage.includes(tile.id));
        tile.stageBtn.textContent = S.stage.includes(tile.id) ? 'No palco' : 'Palco';
        if (tile.lockBtn) {
          const lk = !!groupOf(tile.defId)?.framing?.[tile.cam]?.locked;
          tile.lockBtn.textContent = lk ? '🔒' : '🔓';
          tile.lockBtn.classList.toggle('on', lk);
        }
      }
    };
    wrap.querySelector('[data-mv-close]')?.addEventListener('click', () => { stop(); opts.onClose?.(); });
    wrap.querySelector('[data-mv-window]')?.addEventListener('click', () => openMultiviewerWindow());
    raf = requestAnimationFrame(draw);
    function stop() {
      if (!alive) return;
      alive = false;
      cancelAnimationFrame(raf);
      keyWin.removeEventListener('keydown', onKey);
      mvMounts = Math.max(0, mvMounts - 1);
    }
    return { stop, openWindow: openMultiviewerWindow, tiles };
  }

  function applyFramingCam(def, camI, f) {
    const cam = groups.get(def.id)?.cams.find((x) => x.i === camI);
    if (!cam) return;
    cam.manual = f ? { x: Number(f.x), y: Number(f.y), z: Number(f.z) } : null;
    cam.locked = !!(f && f.locked);
    cam.trackId = 0;
    cam.lostAt = 0;
  }

  function toggleFramingLock(defId, camI) {
    const def = groupOf(defId);
    if (!def) return false;
    const cam = groups.get(def.id)?.cams.find((x) => x.i === camI);
    def.framing = def.framing || {};
    const cur = def.framing[camI];
    if (cur?.locked) {
      delete def.framing[camI];
      applyFramingCam(def, camI, null);
      saveStudio?.();
      return false;
    }
    const f = { x: cam?.lastTx ?? 0.5, y: cam?.lastTy ?? 0.5, z: cam?.lastZ ?? 1.1, locked: true };
    def.framing[camI] = f;
    applyFramingCam(def, camI, f);
    saveStudio?.();
    try { renderTiles?.(); } catch {}
    return true;
  }

  function openFraming(defId, camI, doc = document) {
    const win = doc.defaultView || window;
    const def = groupOf(defId);
    if (!def) return;
    const cam = groups.get(def.id)?.cams.find((x) => x.i === camI);
    const before = def.framing?.[camI] ? { ...def.framing[camI] } : null;
    def.framing = def.framing || {};
    const start = before || { x: cam?.lastTx ?? 0.5, y: cam?.lastTy ?? 0.5, z: cam?.lastZ ?? 1.1, locked: !!cam?.locked };
    doc.querySelectorAll('.af-float').forEach((el) => el.remove());
    const el = doc.createElement('div');
    el.className = 'af-float';
    el.innerHTML = `<div class="af-float-head"><b>Enquadramento · Auto ${camI}</b><span class="hint">arraste</span><button type="button" class="af-float-x" data-af-float-close>✕</button></div>
      <div class="af-float-body">
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <label class="field grow" style="min-width:130px"><span>Zoom <b id="mf-zv">${Number(start.z).toFixed(2)}×</b></span><input type="range" id="mf-z" min="1" max="4" step="0.01" value="${start.z}"></label>
          <label class="field grow" style="min-width:130px"><span>Horizontal <b id="mf-xv">${Math.round(start.x * 100)}%</b></span><input type="range" id="mf-x" min="0" max="1" step="0.005" value="${start.x}"></label>
          <label class="field grow" style="min-width:130px"><span>Vertical <b id="mf-yv">${Math.round(start.y * 100)}%</b></span><input type="range" id="mf-y" min="0" max="1" step="0.005" value="${start.y}"></label>
        </div>
        <label class="check af-row"><input type="checkbox" id="mf-lock" ${start.locked ? 'checked' : ''}> <span>🔒 Travar enquadramento</span></label>
        <div class="row" style="margin-top:8px"><button type="button" class="btn sm" id="mf-capture">Usar atual</button><button type="button" class="btn sm ghost" id="mf-clear">Automático</button></div>
        <div class="row" style="margin-top:10px"><button type="button" class="btn ghost grow" data-af-float-cancel>Cancelar</button><button type="button" class="btn primary grow" id="mf-ok">Aplicar</button></div>
      </div>`;
    doc.body.append(el);
    try {
      const pos = JSON.parse(localStorage.getItem('castdeck.af.float.pos') || 'null');
      if (pos) { el.style.left = Math.max(0, Math.min(win.innerWidth - 330, pos.l)) + 'px'; el.style.top = Math.max(0, Math.min(win.innerHeight - 80, pos.t)) + 'px'; }
      else { el.style.left = Math.max(8, win.innerWidth - 350) + 'px'; el.style.top = '70px'; }
    } catch {}
    const x = $('#mf-x', el), y = $('#mf-y', el), z = $('#mf-z', el), lock = $('#mf-lock', el);
    const apply = () => {
      const f = { x: Number(x.value), y: Number(y.value), z: Number(z.value), locked: !!lock.checked };
      def.framing[camI] = f;
      applyFramingCam(def, camI, f);
      $('#mf-xv', el).textContent = Math.round(f.x * 100) + '%';
      $('#mf-yv', el).textContent = Math.round(f.y * 100) + '%';
      $('#mf-zv', el).textContent = f.z.toFixed(2) + '×';
    };
    const close = (save) => {
      if (save) { saveStudio?.(); try { renderTiles?.(); } catch {} }
      else if (before) { def.framing[camI] = before; applyFramingCam(def, camI, before); }
      else { delete def.framing[camI]; applyFramingCam(def, camI, null); }
      el.remove();
      doc.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    x.oninput = y.oninput = z.oninput = lock.onchange = apply;
    $('#mf-capture', el).onclick = () => {
      const c = groups.get(def.id)?.cams.find((q) => q.i === camI);
      x.value = String(c?.lastTx ?? 0.5); y.value = String(c?.lastTy ?? 0.5); z.value = String(c?.lastZ ?? 1.1); apply();
    };
    $('#mf-clear', el).onclick = () => { delete def.framing[camI]; applyFramingCam(def, camI, null); saveStudio?.(); el.remove(); doc.removeEventListener('keydown', onKey); };
    $('#mf-ok', el).onclick = () => close(true);
    el.querySelector('[data-af-float-close]').onclick = () => close(false);
    el.querySelector('[data-af-float-cancel]').onclick = () => close(false);
    doc.addEventListener('keydown', onKey);
    // arrastar a janela sem escurecer/blur na tela
    const head = el.querySelector('.af-float-head');
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const l = Math.max(0, Math.min(win.innerWidth - el.offsetWidth, ev.clientX - dx));
        const t = Math.max(0, Math.min(win.innerHeight - el.offsetHeight, ev.clientY - dy));
        el.style.left = l + 'px'; el.style.top = t + 'px';
      };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); try { localStorage.setItem('castdeck.af.float.pos', JSON.stringify({ l: parseFloat(el.style.left), t: parseFloat(el.style.top) })); } catch {} };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
    apply();
  }

  function openMultiviewer() {
    if (onOpenMultiviewer) return onOpenMultiviewer();
    toast?.('Use o botão Multiviewer na barra do programa.', 'info');
    return null;
  }

  function openMultiviewerWindow() {
    if (!multiviewTiles().length) return toast?.('Nenhuma câmera automática para abrir.', 'warn');
    const w = Math.min(1280, Math.max(960, (window.screen.availWidth || 1280) - 100));
    const h = Math.min(820, Math.max(600, (window.screen.availHeight || 900) - 110));
    const left = Math.max(10, (window.screenLeft || 0) + 60);
    const top = Math.max(10, (window.screenTop || 0) + 60);
    const win = window.open('', 'CastDeckMultiviewer', `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes`);
    if (!win) return toast?.('O navegador bloqueou a janela. Libere pop-ups para abrir o multiviewer.', 'warn');
    win.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Multiviewer — CastDeck</title><link rel="stylesheet" href="/css/app.css"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#05060a;color:#e2e8f0;font-family:Inter,system-ui,sans-serif}#mv-root{width:100%;height:100%}</style></head><body><div id="mv-root"></div></body></html>');
    win.document.close();
    setTimeout(() => {
      const root = win.document.getElementById('mv-root');
      if (!root) return;
      const handle = mountMultiviewer(root, { popout: true, onCut: (id) => onAutoCut?.(id) });
      win.addEventListener('beforeunload', () => handle?.stop());
    }, 250);
    return win;
  }

  function hasActiveDirector() {
    return list().some((d) => !!d.autoCut);
  }

  function disableDirectors() {
    let n = 0;
    for (const d of list()) {
      if (d.autoCut) { d.autoCut = false; n++; }
    }
    if (n) {
      for (const rt of groups.values()) if (rt.def) rt.def.autoCut = false;
      saveStudio?.();
      try { renderTiles?.(); } catch {}
      toast?.('Diretor automático desligado.', 'ok');
    }
    return n;
  }

  function openFor(sourceId) {
    const s = S.sources.get(sourceId);
    if (s?.autoFrame) openDialog(s.autoFrame);
  }

  return {
    openDialog,
    openFor,
    hasActiveDirector,
    disableDirectors,
    markCurrent,
    openMultiviewer,
    openMultiviewerWindow,
    openFraming,
    toggleFramingLock,
    mountMultiviewer,
    noteManual,
    restore,
    removeGroup,
    removeGroupsFor,
    list,
    groups,
    isAuto: (src) => !!src?.autoFrame,
    // exposto para testes/diagnóstico
    _state: () => ({
      fps: OUT_FPS,
      out: outSize(),
      groups: [...groups.values()].map((rt) => ({ id: rt.def.id, shots: rt.cams.length, faces: rt.faceCount, detector: !!detector, error: detectorError, keys: rt.def.keys, stats: { ...rt.stats } })),
      defs: list(),
    }),
    keys: () => list().map((def) => ({ id: def.id, keys: def.keys })),
    _stats: () => {
      const out = outSize();
      const g = [...groups.values()];
      const sum = (k) => g.reduce((n, rt) => n + (rt.stats?.[k] || 0), 0);
      const draws = sum('draws');
      const detects = sum('detects');
      return {
        fps: OUT_FPS,
        out: out,
        groups: g.length,
        draws,
        drawMs: sum('drawMs'),
        avgDrawMs: draws ? sum('drawMs') / draws : 0,
        detects,
        detectMs: sum('detectMs'),
        avgDetectMs: detects ? sum('detectMs') / detects : 0,
      };
    },
  };
}

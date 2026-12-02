// GT Title (vMix) import + Canvas renderer for CastDeck.
// - .gtzip: ZIP with document.xml, resources.xml and assets.
// Sem dependências externas: ZIP/deflate via DecompressionStream do navegador.
// Compatibilidade progressiva: geometria/texto/imagem/retângulo + animações simples.

const MAX_ZIP = 80 * 1024 * 1024;
const MAX_ENTRY = 40 * 1024 * 1024;
const MAX_ENTRIES = 300;

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function findEocd(b) {
  const min = Math.max(0, b.length - 65557);
  for (let i = b.length - 22; i >= min; i--) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) return i;
  return -1;
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') throw new Error('Este navegador não suporta descompactar GTZIP.');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buffer) {
  const b = new Uint8Array(buffer);
  if (b.length > MAX_ZIP) throw new Error('GTZIP muito grande (limite de 80 MB).');
  const eocd = findEocd(b);
  if (eocd < 0) throw new Error('Arquivo não parece um GTZIP/ZIP válido.');
  const count = u16(b, eocd + 10);
  const cdSize = u32(b, eocd + 12);
  const cdOff = u32(b, eocd + 16);
  if (!count || count > MAX_ENTRIES) throw new Error('ZIP com quantidade de arquivos inválida.');
  if (cdOff + cdSize > b.length) throw new Error('ZIP corrompido.');
  const entries = new Map();
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('Diretório central do ZIP inválido.');
    const method = u16(b, p + 10);
    const compSize = u32(b, p + 20);
    const rawSize = u32(b, p + 24);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const localOff = u32(b, p + 42);
    const name = new TextDecoder('utf-8').decode(b.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith('/')) continue;
    if (rawSize > MAX_ENTRY || compSize > MAX_ENTRY) throw new Error(`Asset grande demais no GTZIP: ${name}`);
    if (method !== 0 && method !== 8) throw new Error(`Compressão não suportada: ${name}`);
    if (localOff + 30 > b.length || u32(b, localOff) !== 0x04034b50) throw new Error(`Entrada ZIP inválida: ${name}`);
    const ln = u16(b, localOff + 26);
    const le = u16(b, localOff + 28);
    const start = localOff + 30 + ln + le;
    const comp = b.subarray(start, start + compSize);
    const data = method === 0 ? new Uint8Array(comp) : await inflateRaw(comp);
    if (data.length > MAX_ENTRY) throw new Error(`Asset grande demais: ${name}`);
    entries.set(name, data);
  }
  return entries;
}

function decodeXml(bytes) {
  let enc = 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) enc = 'utf-16le';
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) enc = 'utf-16be';
  else if (bytes[0] === 0x3c && bytes[1] === 0) enc = 'utf-16le';
  else if (bytes[0] === 0 && bytes[1] === 0x3c) enc = 'utf-16be';
  return new TextDecoder(enc).decode(bytes);
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML do título inválido.');
  return doc;
}

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const attr = (el, k, d = '') => (el?.getAttribute?.(k) ?? d);
const parseDims = (s) => String(s || '').split(',').map((x) => num(x));
const parseLoc = (s) => String(s || '').split(',').map((x) => num(x));
const local = (el) => el?.localName || el?.tagName || '';

function colorOf(v, opacity = 1) {
  const s = String(v || '').trim();
  if (!s) return { color: '#ffffff', alpha: 1 };
  let m = s.match(/^#([0-9a-f]{8})$/i);
  if (m) {
    const a = parseInt(m[1].slice(0, 2), 16) / 255;
    return { color: `#${m[1].slice(2)}`, alpha: a * opacity };
  }
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return { color: s, alpha: opacity };
  return { color: s, alpha: opacity };
}

function brushOf(fillEl) {
  const brush = [...(fillEl?.children || [])].find((x) => local(x) === 'Brush');
  if (!brush) return null;
  const type = attr(brush, 'Type', 'Solid');
  const base = colorOf(attr(brush, 'Color', '#FFFFFFFF'));
  if (/gradient/i.test(type)) {
    const stops = [...brush.querySelectorAll('GradientStop')].map((s, i, arr) => ({
      pos: num(attr(s, 'Position'), arr.length <= 1 ? 0 : i / (arr.length - 1)),
      ...colorOf(attr(s, 'Color', '#FFFFFFFF')),
    }));
    const a = parseDims(attr(brush, 'StartPoint', '0,0'));
    const z = parseDims(attr(brush, 'EndPoint', '1,0'));
    return { type: 'gradient', stops, x0: a[0] || 0, y0: a[1] || 0, x1: z[0] ?? 1, y1: z[1] ?? 0 };
  }
  return { type: 'solid', ...base };
}

function parseObject(el, warnings) {
  const tag = local(el);
  const name = attr(el, 'Name');
  const loc = parseLoc(attr(el, 'Location', '0,0,0'));
  const dim = parseDims(attr(el, 'Dimensions', '0,0,0'));
  const hidden = /hidden/i.test(attr(el, 'DataFlags'));
  if (!['Rectangle', 'TextBlock', 'Image', 'Ellipse', 'Path'].includes(tag)) {
    warnings.push(`Objeto ${tag || '?'} não suportado`);
    return null;
  }
  const o = { type: tag.toLowerCase(), name, x: loc[0] || 0, y: loc[1] || 0, w: dim[0] || 0, h: dim[1] || 0, hidden };
  if (tag === 'Rectangle' || tag === 'Ellipse') {
    o.fill = brushOf([...el.children].find((x) => local(x) === `${tag}.Fill`));
    o.stroke = brushOf([...el.children].find((x) => local(x) === `${tag}.Stroke`));
  } else if (tag === 'TextBlock') {
    o.text = attr(el, 'Text');
    o.font = attr(el, 'FontFamily', 'Inter');
    o.size = num(attr(el, 'FontSize'), 48);
    o.weight = attr(el, 'FontWeight', 'Normal');
    o.italic = /italic/i.test(attr(el, 'FontStyle'));
    o.align = attr(el, 'TextAlignment', 'Left');
    o.valign = attr(el, 'VerticalAlign', 'Top');
    o.wrap = !/nowrap/i.test(attr(el, 'TextWordWrapping', 'NoWrap'));
    o.fill = brushOf([...el.children].find((x) => local(x) === 'TextBlock.Fill'));
    o.stroke = brushOf([...el.children].find((x) => local(x) === 'TextBlock.Stroke'));
  } else if (tag === 'Image') {
    const bm = el.querySelector('Bitmap');
    o.src = attr(bm, 'Source');
    o.fill = brushOf([...el.children].find((x) => local(x) === 'Image.Fill'));
  }
  return o;
}

function parseAnimations(root) {
  const out = { enter: [], out: [], continuous: [], pages: [] };
  for (const sb of [...root.children].filter((x) => local(x) === 'Storyboard')) {
    const type = attr(sb, 'Type', '');
    const box = [...sb.children].find((x) => local(x) === 'Storyboard.Animations');
    const list = [...(box?.children || [])].map((a) => ({
      kind: local(a),
      target: attr(a, 'Object'),
      delay: num(attr(a, 'Delay'), 0),
      duration: num(attr(a, 'Duration'), 0.6),
      direction: attr(a, 'Direction', ''),
      speed: num(attr(a, 'Speed'), 0.5),
      interpolation: attr(a, 'Interpolation', ''),
    }));
    if (!type) out.enter.push(...list);
    else if (/^transitionout$/i.test(type)) out.out.push(...list);
    else if (/^continuous$/i.test(type)) out.continuous.push(...list);
    else if (/^page\d+$/i.test(type)) out.pages.push({ type, anims: list });
  }
  return out;
}

function imageMime(name, bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  if (/\.svg$/i.test(name)) return 'image/svg+xml';
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return 'image/webp';
  return 'application/octet-stream';
}

function toDataUrl(name, bytes) {
  const mime = imageMime(name, bytes);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return `data:${mime};base64,${btoa(bin)}`;
}

// Mantém o estúdio abaixo do limite de 2 MB: imagens grandes são reduzidas para o tamanho
// necessário no vídeo. PNG/WebP com transparência continuam com transparência.
async function shrinkDataUrl(url, max = 1400) {
  if (!url || url.length < 180000) return url;
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const w = im.naturalWidth || 0;
    const h = im.naturalHeight || 0;
    if (!w || !h || (w <= max && h <= max)) return url;
    const sc = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * sc));
    c.height = Math.max(1, Math.round(h * sc));
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(im, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/webp', 0.86);
    return out.length < url.length ? out : url;
  } catch {
    return url;
  }
}

async function resolveAsset(entries, resources, src) {
  const s = String(src || '').replace(/\\/g, '/');
  if (!s) return '';
  const base = s.split('/').pop();
  const candidates = [s, base];
  const res = resources.get(s) || [...resources.values()].find((r) => r.filename === s || r.filename.endsWith('/' + base));
  if (res) candidates.unshift(res.guid, res.filename);
  for (const c of candidates) {
    if (!c) continue;
    const nc = String(c).replace(/\\/g, '/');
    const hitName = entries.has(nc) ? nc : [...entries.keys()].find((k) => k.split('/').pop() === nc.split('/').pop());
    if (hitName) return toDataUrl(hitName, entries.get(hitName));
  }
  return '';
}

function parseComposition(compEl, warnings, resources, entries, base = { x: 0, y: 0 }) {
  const layers = [];
  for (const layerEl of [...compEl.children].filter((x) => local(x) === 'Layer')) {
    const l = parseLoc(attr(layerEl, 'Location', '0,0,0'));
    const inner = layerEl.querySelector(':scope > Layer.Composition > Composition') || layerEl.querySelector('Composition');
    if (!inner) continue;
    const objects = [];
    for (const el of [...inner.children]) {
      const tag = local(el);
      if (tag === 'Composition') {
        const nested = parseComposition(el, warnings, resources, entries);
        objects.push(...nested.layers.flatMap((x) => x.objects));
      } else {
        const o = parseObject(el, warnings);
        if (o) objects.push(o);
      }
    }
    layers.push({ name: attr(layerEl, 'Name'), x: base.x + (l[0] || 0), y: base.y + (l[1] || 0), objects });
  }
  return { layers };
}

function collectFields(layers) {
  const out = [];
  const seen = new Set();
  const walk = (obj) => {
    if (obj.name) {
      if (obj.type === 'textblock') {
        const id = `text:${obj.name}`;
        if (!seen.has(id)) {
          seen.add(id);
          out.push({ id, path: `${obj.name}.Text`, label: obj.name, type: 'text', value: obj.text || '', from: obj });
        }
      } else if (obj.type === 'image') {
        const id = `image:${obj.name}`;
        if (!seen.has(id)) {
          seen.add(id);
          out.push({ id, path: `${obj.name}.Source`, label: obj.name, type: 'image', value: obj.dataUrl || obj.src || '', from: obj });
        }
      }
    }
  };
  for (const layer of layers) for (const o of layer.objects) walk(o);
  return out;
}

export async function parseGtZip(buffer, fileName = 'título.gtzip') {  const entries = await unzip(buffer);
  const docBytes = entries.get('document.xml');
  if (!docBytes) throw new Error('document.xml não encontrado dentro do GTZIP.');
  const root = parseXml(decodeXml(docBytes)).documentElement;
  if (local(root) !== 'Composition') throw new Error('Documento GT sem <Composition>.');
  const resources = new Map();
  const resBytes = entries.get('resources.xml');
  if (resBytes) {
    const rdoc = parseXml(decodeXml(resBytes));
    for (const r of rdoc.querySelectorAll('resource')) {
      const filename = r.getAttribute('filename') || '';
      const norm = filename.replace(/\\/g, '/');
      const src = r.querySelector('source');
      const guid = src?.getAttribute('guid') || '';
      for (const k of [filename, norm, guid]) if (k) resources.set(k, { filename: norm, guid });
    }
  }
  const warnings = [];
  const parsed = parseComposition(root, warnings, resources, entries);
  const layers = parsed.layers;
  // assets referenciados por Image/Bitmap
  for (const layer of layers) {
    for (const o of layer.objects) {
      if (o.type === 'image' && o.src) {
        o.dataUrl = await shrinkDataUrl(await resolveAsset(entries, resources, o.src));
        if (!o.dataUrl) warnings.push(`Imagem não encontrada: ${o.name || o.src}`);
      }
    }
  }
  const fields = collectFields(layers);
  const animations = parseAnimations(root);
  const knownAnim = new Set(['None', 'Fade', 'Expand', 'Reveal', 'Wipe', 'Zoom', 'Blink', 'Hidden']);
  for (const a of [...animations.enter, ...animations.out, ...animations.continuous, ...animations.pages.flatMap((p) => p.anims)]) {
    if (a.kind && !knownAnim.has(a.kind)) warnings.push(`Animação aproximada/ignorada: ${a.kind}`);
  }
  const width = num(attr(root, 'Width'), 1920);
  const height = num(attr(root, 'Height'), 1080);
  const hasText = fields.some((f) => f.type === 'text');
  const hasImage = fields.some((f) => f.type === 'image');
  const level = warnings.length || !hasText ? (warnings.length > 4 ? 'C' : 'B') : 'A';
  const thumbBytes = entries.get('thumbnail.png');
  return {
    version: 1,
    name: String(fileName).replace(/\.(gtzip|zip|gtxml)$/i, ''),
    width, height, layers, fields, animations,
    compatibility: { level, warnings, hasText, hasImage },
    thumbnail: thumbBytes ? toDataUrl('thumbnail.png', thumbBytes) : '',
    createdAt: Date.now(),
  };
}

export function parseGtXml(text, fileName = 'título.gtxml') {
  const root = parseXml(text).documentElement;
  if (local(root) !== 'Composition') throw new Error('Documento GT sem <Composition>.');
  const warnings = ['GTXML usa imagens externas; imagens que não estiverem acessíveis ficarão vazias'];
  const parsed = parseComposition(root, warnings, new Map(), new Map());
  const layers = parsed.layers;
  const fields = collectFields(layers);
  const animations = parseAnimations(root);
  return {
    version: 1,
    name: String(fileName).replace(/\.gtxml$/i, ''),
    width: num(attr(root, 'Width'), 1920),
    height: num(attr(root, 'Height'), 1080),
    layers, fields, animations,
    compatibility: { level: fields.some((f) => f.type === 'text') ? 'B' : 'C', warnings, hasText: fields.some((f) => f.type === 'text'), hasImage: fields.some((f) => f.type === 'image') },
    createdAt: Date.now(),
  };
}

export function gtPages(doc) {
  return (doc?.animations?.pages || []).map((p, i) => ({ index: i, label: p.type.replace(/^Page/i, 'Página ') }));
}

function animsFor(doc, phase, page, hiddenSet) {
  const list = [];
  const add = (arr) => list.push(...(arr || []));
  add(doc.animations.enter);
  add(doc.animations.continuous);
  if (phase === 'out') add(doc.animations.out);
  if (page >= 0 && doc.animations.pages?.[page]) add(doc.animations.pages[page].anims);
  return list;
}

function ease(t, kind) {
  t = Math.max(0, Math.min(1, t));
  if (/out/i.test(kind)) return 1 - (1 - t) * (1 - t);
  return t * t * (3 - 2 * t);
}

function textLines(ctx, text, maxW, wrap) {
  const raw = String(text || '').replace(/\r/g, '');
  const out = [];
  for (const para of raw.split('\n')) {
    if (!wrap || !maxW) {
      out.push(para);
      continue;
    }
    let cur = '';
    for (const word of para.split(/\s+/)) {
      const test = cur ? cur + ' ' + word : word;
      if (cur && ctx.measureText(test).width > maxW) {
        out.push(cur);
        cur = word;
      } else cur = test;
    }
    out.push(cur);
  }
  return out;
}

function paintBrush(ctx, brush, x, y, w, h) {
  if (!brush) return null;
  if (brush.type === 'gradient' && brush.stops?.length) {
    const g = ctx.createLinearGradient(x + w * (brush.x0 || 0), y + h * (brush.y0 || 0), x + w * (brush.x1 ?? 1), y + h * (brush.y1 ?? 0));
    for (const s of brush.stops) g.addColorStop(Math.max(0, Math.min(1, s.pos)), s.color);
    return g;
  }
  return brush.color || '#ffffff';
}

function objectState(obj, anims, elapsed, initialHidden, page, now, phase) {
  let hidden = !!obj.hidden || !!initialHidden.has(obj.name);
  let alpha = 1;
  let scale = 1;
  let clip = 1;
  let blink = 1;
  let dir = '';
  for (const a of anims) {
    if (a.target !== obj.name) continue;
    const t = (elapsed - a.delay * 1000) / Math.max(120, a.duration * 1000);
    if (a.kind === 'Hidden') {
      if (t >= 0 && page < 0) hidden = true;
      if (t >= 0 && page >= 0) hidden = false;
      continue;
    }
    if (a.kind === 'None' || a.kind === 'Blink') {
      if (a.kind === 'Blink') {
        const speed = Math.max(0.05, a.speed || 0.5);
        blink = 0.5 + 0.5 * Math.sin(now / 1000 * Math.PI * 2 * speed);
      }
      continue;
    }
    const out = phase === 'out';
    // Antes do delay: no "in" o objeto ainda não apareceu; no "out" ele continua visível.
    if (t < 0) {
      if (!out) {
        if (a.kind === 'Fade') alpha = 0;
        else if (a.kind === 'Expand' || a.kind === 'Reveal' || a.kind === 'Wipe') clip = 0;
        else if (a.kind === 'Zoom') scale = 0.8;
      }
      continue;
    }
    const p = ease(t, a.interpolation);
    if (a.kind === 'Fade') alpha *= out ? 1 - p : p;
    else if (a.kind === 'Expand' || a.kind === 'Reveal' || a.kind === 'Wipe') {
      clip *= out ? 1 - p : p;
      dir = a.direction || dir;
    } else if (a.kind === 'Zoom') scale *= out ? 1.2 - 0.2 * p : 0.8 + 0.2 * p;
  }
  return { hidden, alpha: Math.max(0, Math.min(1, alpha * blink)), scale, clip, dir };
}

function initialHiddenNames(doc) {
  const set = new Set();
  for (const a of doc.animations.enter || []) if (a.kind === 'Hidden') set.add(a.target);
  return set;
}

export function gtImage(src) {
  if (!src) return null;
  let im = gtImage.cache.get(src);
  if (!im) {
    im = new Image();
    im.decoding = 'async';
    im.src = src;
    gtImage.cache.set(src, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}
gtImage.cache = new Map();

export function drawGt(ctx, doc, values = {}, opts = {}) {
  if (!doc?.layers?.length) return;
  const W = opts.W || ctx.canvas.width;
  const H = opts.H || ctx.canvas.height;
  const vertical = !!opts.vertical;
  const scale = vertical ? W / doc.width : Math.min(W / doc.width, H / doc.height);
  const ox = (W - doc.width * scale) / 2;
  const oy = (H - doc.height * scale) / 2;
  const elapsed = Math.max(0, Number(opts.elapsed) || 0);
  const phase = opts.phase || 'in';
  const page = Number.isInteger(opts.page) ? opts.page : -1;
  const anims = animsFor(doc, phase, page, new Set());
  const hidden = initialHiddenNames(doc);
  const now = opts.now ?? performance.now();
  const valFor = (obj) => {
    if (obj.type === 'textblock') return values[`text:${obj.name}`] ?? obj.text ?? '';
    if (obj.type === 'image') return values[`image:${obj.name}`] ?? obj.dataUrl ?? '';
    return '';
  };
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  const out = opts.outProgress != null ? Math.max(0, Math.min(1, opts.outProgress)) : 0;
  for (const layer of doc.layers) {
    for (const obj of layer.objects) {
      const st = objectState(obj, anims, elapsed, hidden, page, now, phase);
      if (st.hidden || st.alpha <= 0) continue;
      const alpha = st.alpha * (1 - out);
      if (alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha *= alpha;
      const x = layer.x + obj.x;
      const y = layer.y + obj.y;
      if (st.scale !== 1) {
        ctx.translate(x + obj.w / 2, y + obj.h / 2);
        ctx.scale(st.scale, st.scale);
        ctx.translate(-(x + obj.w / 2), -(y + obj.h / 2));
      }
      if (obj.type === 'rectangle' || obj.type === 'ellipse') {
        const fill = paintBrush(ctx, obj.fill, x, y, obj.w, obj.h);
        if (fill) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          if (obj.type === 'ellipse') ctx.ellipse(x + obj.w / 2, y + obj.h / 2, Math.abs(obj.w / 2), Math.abs(obj.h / 2), 0, 0, Math.PI * 2);
          else ctx.rect(x, y, obj.w, obj.h);
          if (st.clip < 1) {
            ctx.save();
            ctx.beginPath();
            if (st.dir === 'Right') ctx.rect(x, y, obj.w * st.clip, obj.h);
            else if (st.dir === 'Left') ctx.rect(x + obj.w * (1 - st.clip), y, obj.w * st.clip, obj.h);
            else ctx.rect(x, y, obj.w, obj.h * st.clip);
            ctx.clip();
            ctx.fill();
            ctx.restore();
          } else ctx.fill();
        }
        const stroke = paintBrush(ctx, obj.stroke, x, y, obj.w, obj.h);
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      } else if (obj.type === 'image') {
        const src = valFor(obj);
        if (src) {
          const im = opts.images?.get(src) || gtImage(src);
          if (im) {
            const s = Math.min(obj.w / (im.naturalWidth || 1), obj.h / (im.naturalHeight || 1));
            const dw = (im.naturalWidth || 1) * s;
            const dh = (im.naturalHeight || 1) * s;
            ctx.drawImage(im, x + (obj.w - dw) / 2, y + (obj.h - dh) / 2, dw, dh);
          }
        }
      } else if (obj.type === 'textblock') {
        const size = Math.max(6, obj.size || 48);
        const weight = /bold/i.test(obj.weight) ? 800 : /light/i.test(obj.weight) ? 300 : 600;
        ctx.font = `${obj.italic ? 'italic ' : ''}${weight} ${size}px "${obj.font}", Inter, "Segoe UI", sans-serif`;
        ctx.textBaseline = 'top';
        ctx.textAlign = obj.align === 'Center' ? 'center' : obj.align === 'Right' ? 'right' : 'left';
        const fill = paintBrush(ctx, obj.fill, x, y, obj.w, obj.h);
        if (fill) ctx.fillStyle = fill;
        const stroke = paintBrush(ctx, obj.stroke, x, y, obj.w, obj.h);
        const lines = textLines(ctx, valFor(obj), obj.w, obj.wrap);
        const lh = size * 1.15;
        const total = lines.length * lh;
        const ty = obj.valign === 'Center' ? y + (obj.h - total) / 2 : obj.valign === 'Bottom' ? y + obj.h - total : y;
        const tx = ctx.textAlign === 'center' ? x + obj.w / 2 : ctx.textAlign === 'right' ? x + obj.w : x;
        for (let i = 0; i < lines.length; i++) {
          const ly = ty + i * lh;
          if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = Math.max(0.5, size * 0.02);
            ctx.strokeText(lines[i], tx, ly);
          }
          ctx.fillText(lines[i], tx, ly);
        }
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

export function gtFieldSchema(doc) {
  return (doc?.fields || []).map((f) => ({ id: f.id, label: f.label, type: f.type, path: f.path, value: f.value }));
}

export function gtCompatibilityLabel(doc) {
  const l = doc?.compatibility?.level || 'C';
  return `GT ${l}`;
}

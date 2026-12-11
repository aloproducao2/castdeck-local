// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Aba Widgets: enquetes (votação pelo chat e pelo celular via QR Code) e códigos QR no ar.
import { renderQr, normalizeUrl, qrValid, paintWidgetPreview } from './widgets-draw.js';
import { weatherIconKey, weatherEmoji } from './weather-icons.js';
import { cityCoords } from '../weather-data.js';

const LOCALE = () => window.CD_LOCALE || navigator.language || 'pt-BR';
const tr = (s) => window.CDi18n?.t?.(s) ?? s;

const POS = [
  ['bl', 'Embaixo à esquerda'],
  ['br', 'Embaixo à direita'],
  ['tl', 'Em cima à esquerda'],
  ['tr', 'Em cima à direita'],
  ['ml', 'Meio à esquerda'],
  ['mr', 'Meio à direita'],
];
const uid = () => Math.random().toString(36).slice(2, 9);
const posOpts = (v) => POS.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');

// "1", "2", "a", "b", "voto 2", "#3" → índice da opção
export function parseVote(text, n) {
  const t = String(text || '').trim().toLowerCase().replace(/[\s.!)]+$/g, '');
  const m = /^(?:voto\s*)?[#!]?([1-9]|[a-f])$/.exec(t);
  if (!m) return -1;
  const idx = /\d/.test(m[1]) ? +m[1] - 1 : m[1].charCodeAt(0) - 97;
  return idx >= 0 && idx < n ? idx : -1;
}

import { confirmDialog } from '../ui.js';

export function createWidgets({ S, comp, $, $$, esc, h, toast, icons, modal, saveStudio, readImage, pickFile, api, studioId, copyText, onAir = () => {} }) {
  const polls = () => (S.brand.polls ||= []);
  const qrs = () => (S.brand.qrs ||= []);
  const decos = () => (S.brand.qrDecos ||= []);
  const voters = new Map(); // pollId -> Set(chave do votante)
  let airQr = null;
  let airPoll = null;
  let saveT;

  // enquetes que estavam abertas numa sessão anterior ficam encerradas
  polls().forEach((p) => {
    if (p.state === 'open') p.state = 'closed';
    delete p.endsAt;
  });

  // tempo limite: encerra sozinha e atualiza a contagem no painel
  setInterval(() => {
    const p = polls().find((x) => x.state === 'open' && x.endsAt);
    if (!p) return;
    const left = Math.max(0, Math.ceil((p.endsAt - Date.now()) / 1000));
    const el = document.querySelector(`.wg-item[data-id="${p.id}"] [data-left]`);
    if (el) el.textContent = fmtLeft(left);
    if (left <= 0) {
      closePoll(p);
      toast('Tempo da enquete esgotado — votação encerrada', 'ok');
      paintPolls();
    }
  }, 500);

  const lazySave = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => saveStudio(), 1500);
  };
  const brandColor = () => comp.brand?.color || S.brand.color || '#7c5cff';
  const total = (p) => p.options.reduce((a, o) => a + (o.votes || 0), 0);

  // ---------------- enquetes ----------------
  const webOn = (p) => p.web !== false;
  function showPoll(p) {
    comp.wg.show(
      'poll',
      'poll',
      () => {
        const x = polls().find((y) => y.id === p.id);
        return x && { ...x, voteUrl: webOn(x) && x.state === 'open' ? voteUrl() : '' };
      },
      p.pos || 'bl',
    );
    airPoll = p.id;
    onAir();
  }
  function hidePoll() {
    comp.wg.hide('poll');
    airPoll = null;
    onAir();
  }
  function startPoll(p) {
    polls().forEach((o) => o !== p && o.state === 'open' && (o.state = 'closed'));
    p.state = 'open';
    if (p.duration > 0) p.endsAt = Date.now() + p.duration * 1000;
    else delete p.endsAt;
    if (!voters.has(p.id)) voters.set(p.id, new Set());
    showPoll(p);
    saveStudio();
    refreshBase(true);
    toast(webOn(p) ? 'Enquete no ar — o público vota pelo QR Code ou digitando o número no chat' : 'Enquete no ar — o público vota digitando o número da opção no chat', 'ok');
  }
  function closePoll(p) {
    p.state = 'closed';
    delete p.endsAt;
    saveStudio();
    onAir();
  }
  function resetPoll(p) {
    p.options.forEach((o) => (o.votes = 0));
    p.state = 'ready';
    delete p.endsAt;
    p.round = (p.round || 0) + 1; // nova rodada: a página de votação libera todo mundo de novo
    voters.delete(p.id);
    if (airPoll === p.id) hidePoll();
    saveStudio();
  }
  function deletePoll(p) {
    if (airPoll === p.id) hidePoll();
    S.brand.polls = polls().filter((x) => x.id !== p.id);
    voters.delete(p.id);
    saveStudio();
    onAir();
  }

  // soma um voto (chat ou celular), um por pessoa
  function addVote(p, key, idx) {
    if (!p || p.state !== 'open' || idx < 0 || idx >= p.options.length) return false;
    let set = voters.get(p.id);
    if (!set) voters.set(p.id, (set = new Set()));
    const k = String(key || '').toLowerCase();
    if (!k || set.has(k)) return false;
    set.add(k);
    p.options[idx].votes = (p.options[idx].votes || 0) + 1;
    return true;
  }

  // chamado por cada mensagem de chat (estúdio ou redes). Retorna true se virou voto.
  function onChatMessage({ key, text }) {
    const p = polls().find((x) => x.state === 'open');
    if (!p) return false;
    const idx = parseVote(text, p.options.length);
    if (idx < 0 || !addVote(p, key, idx)) return false;
    paintPolls();
    lazySave();
    return true;
  }

  // ---------------- votação pelo celular (QR Code → /vote/<estúdio>) ----------------
  let voteBase = '';
  let voteLocalOnly = false; // sem túnel: o link só abre na mesma rede Wi-Fi
  let baseAt = 0;
  let synced = false;
  let syncing = false;
  const voteUrl = () => {
    const b = voteBase || S.system?.tunnel?.url || S.system?.lan?.[0]?.url || location.origin;
    return b && studioId ? `${String(b).replace(/\/+$/, '')}/vote/${encodeURIComponent(studioId)}` : '';
  };
  async function refreshBase(force) {
    if (!api || (!force && Date.now() - baseAt < 15000)) return;
    baseAt = Date.now();
    try {
      const sys = await api('/system');
      const t = sys.tunnel?.url || '';
      const base = t || sys.lan?.[0]?.url || location.origin;
      const local = !t;
      if (base !== voteBase || local !== voteLocalOnly) {
        voteBase = base;
        voteLocalOnly = local;
        paintPolls();
      }
    } catch {}
  }
  // enquete que o público deve ver na página: a aberta ou a que está no ar (resultado)
  const livePoll = () => polls().find((x) => x.state === 'open' && webOn(x)) || polls().find((x) => x.id === airPoll && webOn(x)) || null;
  setInterval(async () => {
    if (!api || !studioId || syncing) return;
    const p = livePoll();
    if (!p && !synced) return;
    syncing = true;
    if (p) refreshBase();
    try {
      const snap = p && { id: p.id, round: p.round || 0, question: p.question, options: p.options.map((o) => ({ text: o.text, votes: o.votes || 0 })), state: p.state, endsAt: p.endsAt || 0 };
      const r = await api(`/studios/${encodeURIComponent(studioId)}/poll`, { method: 'POST', body: { poll: snap } });
      synced = !!p;
      let n = 0;
      for (const v of r?.votes || []) if (addVote(p, v.key, +v.opt)) n++;
      if (n) {
        paintPolls();
        lazySave();
      }
    } catch {
    } finally {
      syncing = false;
    }
  }, 1000);
  if (polls().length) refreshBase(true);

  async function openVoteLink(p) {
    await refreshBase(true);
    const url = voteUrl();
    await modal(
      `<h3>Votar pelo celular</h3>
       <p class="sub">Enquanto a enquete estiver aberta, o QR Code aparece junto dela no vídeo. Você também pode mandar este link no chat ou nas redes.</p>
       ${voteLocalOnly ? '<div class="status-banner" style="margin-bottom:12px">O túnel público está desligado: este link só funciona para quem está na mesma rede Wi-Fi (e mostra aviso de certificado). Ligue o túnel em Painel → Conexão para o público votar de qualquer lugar.</div>' : ''}
       <div class="qm-preview"><canvas id="vl-cv" width="300" height="300"></canvas></div>
       <div class="list-item card" style="box-shadow:none;padding:10px 14px"><div class="meta" style="min-width:0"><strong>${esc(p.question)}</strong><span style="overflow-wrap:anywhere">${esc(url || 'Link indisponível')}</span></div>
         <button class="btn sm primary" id="vl-copy" ${url ? '' : 'disabled'}>${icons.copy || ''} Copiar</button></div>
       <div class="modal-actions"><button class="btn primary" data-close>Pronto</button></div>`,
      {
        onMount: (m) => {
          if (url) drawQrTo($('#vl-cv', m), { url, useBrand: true }, 290);
          $('#vl-copy', m).onclick = () => copyText?.(url);
        },
      },
    );
  }

  // ---------------- QR ----------------
  function showQr(q) {
    comp.wg.show('qr', 'qr', () => qrs().find((x) => x.id === q.id), q.pos || 'br');
    airQr = q.id;
    onAir();
  }
  function hideQr() {
    comp.wg.hide('qr');
    airQr = null;
    onAir();
  }

  function drawQrTo(cv, item, max) {
    const g = cv.getContext('2d');
    const src = renderQr(item, (u) => comp.image(u), brandColor());
    g.clearRect(0, 0, cv.width, cv.height);
    if (!src) {
      g.strokeStyle = 'rgba(255,255,255,.25)';
      g.setLineDash([6, 6]);
      g.strokeRect(8, 8, cv.width - 16, cv.height - 16);
      g.fillStyle = 'rgba(255,255,255,.55)';
      g.font = '600 13px Inter, sans-serif';
      g.textAlign = 'center';
      g.fillText(window.CDi18n?.t?.('Digite um link') || 'Digite um link', cv.width / 2, cv.height / 2);
      return;
    }
    const sc = Math.min(max / src.width, max / src.height);
    g.drawImage(src, (cv.width - src.width * sc) / 2, (cv.height - src.height * sc) / 2, src.width * sc, src.height * sc);
  }

  async function openQrModal(existing) {
    const item = existing ? { ...existing } : { id: uid(), title: '', url: '', showTitle: false, deco: '', color: '#7c5cff', useBrand: !!S.brand.color, pos: 'br', size: 30, offsetX: 0, offsetY: 0 };
    if (!existing && S.brand.logo) item.deco = '';
    const res = await modal(
      `<h3>${existing ? 'Editar código QR' : 'Novo código QR'}</h3>
       <div class="qm-preview"><canvas id="qm-cv" width="320" height="340"></canvas></div>
       <div class="qm-pgm-preview"><span>Prévia no PGM</span><canvas id="qm-pgm" width="400" height="225"></canvas></div>
       <div class="field"><span>Informações</span>
         <input class="input" id="qm-title" maxlength="40" placeholder="Título (ex.: Siga o canal)" value="${esc(item.title)}">
         <input class="input" id="qm-url" maxlength="200" placeholder="https://www.example.com" value="${esc(item.url)}" inputmode="url" autocomplete="off" style="margin-top:8px">
         <div class="hint" id="qm-err" style="min-height:16px;margin-top:4px"></div></div>
       <label class="check qm-sw"><span>Mostrar título abaixo do QR</span><span class="switch"><input type="checkbox" id="qm-show" ${item.showTitle ? 'checked' : ''}><span></span></span></label>
       <div class="field"><span>Decoração (logo no centro)</span><div class="qm-decos" id="qm-decos"></div></div>
       <div class="field"><span>Cor</span>
         <div class="row" style="gap:8px"><input type="color" id="qm-color" class="qm-color" value="${item.color || '#7c5cff'}"><div class="qm-hex"><i>#</i><input class="input" id="qm-hex" maxlength="6" value="${(item.color || '#7c5cff').slice(1)}"></div></div>
         <label class="check qm-sw" style="margin-top:8px"><span>Usar cor da marca</span><span class="switch"><input type="checkbox" id="qm-brand" ${item.useBrand ? 'checked' : ''}><span></span></span></label></div>
       <label class="field"><span>Posição no vídeo</span><select class="input" id="qm-pos">${posOpts(item.pos || 'br')}</select></label>
       <div class="field"><span>Tamanho do QR <b id="qm-size-v">${Number(item.size) || 30}%</b></span><input type="range" id="qm-size" min="12" max="70" step="1" value="${Number(item.size) || 30}"></div>
       <div class="row" style="gap:10px">
         <div class="field grow"><span>Ajuste horizontal <b id="qm-x-v">${Number(item.offsetX) || 0}%</b></span><input type="range" id="qm-x" min="-40" max="40" step="1" value="${Number(item.offsetX) || 0}"></div>
         <div class="field grow"><span>Ajuste vertical <b id="qm-y-v">${Number(item.offsetY) || 0}%</b></span><input type="range" id="qm-y" min="-40" max="40" step="1" value="${Number(item.offsetY) || 0}"></div>
       </div>
       <div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="qm-ok" ${existing ? 'data-save' : ''} disabled>${existing ? 'Salvar' : 'Criar'}</button></div>`,
      {
        onMount: (m, close) => {
          const cv = $('#qm-cv', m);
          const ok = $('#qm-ok', m);
          const paint = () => {
            const valid = qrValid(item.url);
            ok.disabled = !valid;
            cv.height = item.showTitle && item.title ? 340 : 320;
            drawQrTo(cv, { ...item, url: valid ? item.url : '' }, 300);
            const pgmCv = $('#qm-pgm', m);
            if (pgmCv) paintWidgetPreview(pgmCv, comp, 'qr', { ...item, url: valid ? item.url : '' }, item.pos || 'br');
          };
          const err = (t) => ($('#qm-err', m).textContent = t);
          const sync = () => {
            item.title = $('#qm-title', m).value.trim();
            item.url = $('#qm-url', m).value.trim();
            item.showTitle = $('#qm-show', m).checked;
            item.useBrand = $('#qm-brand', m).checked;
            item.pos = $('#qm-pos', m).value;
            item.size = +$('#qm-size', m).value || 30;
            item.offsetX = +$('#qm-x', m).value || 0;
            item.offsetY = +$('#qm-y', m).value || 0;
            const label = (id, v) => { const el = $(id, m); if (el) el.textContent = v + '%'; };
            label('#qm-size-v', item.size);
            label('#qm-x-v', item.offsetX);
            label('#qm-y-v', item.offsetY);
            const u = item.url;
            err(u && !qrValid(u) ? 'Link muito longo ou inválido.' : '');
            paint();
          };
          const paintDecos = () => {
            const box = $('#qm-decos', m);
            const sel = (v) => (item.deco === v ? 'sel' : '');
            box.innerHTML = `
              <button type="button" class="qm-deco ${sel('')}" data-d="" title="Sem decoração">${icons.x}</button>
              ${S.brand.logo ? `<button type="button" class="qm-deco ${sel(S.brand.logo)}" data-d="__brand" title="Logo da marca"><img src="${esc(S.brand.logo)}" alt=""></button>` : ''}
              ${decos().map((d, i) => `<button type="button" class="qm-deco ${sel(d)}" data-d="${i}" title="Imagem"><img src="${esc(d)}" alt=""><i class="qm-del" data-del="${i}" title="Remover imagem">×</i></button>`).join('')}
              <button type="button" class="qm-deco add" id="qm-add" title="Adicionar imagem">${icons.plus}</button>`;
            $$('.qm-deco[data-d]', box).forEach((b) => {
              b.onclick = (e) => {
                const del = e.target.closest('[data-del]');
                if (del) {
                  const i = +del.dataset.del;
                  const [gone] = decos().splice(i, 1);
                  if (item.deco === gone) item.deco = '';
                  saveStudio();
                  paintDecos();
                  return paint();
                }
                const d = b.dataset.d;
                item.deco = d === '' ? '' : d === '__brand' ? S.brand.logo : decos()[+d];
                paintDecos();
                paint();
              };
            });
            $('#qm-add', box).onclick = async () => {
              const f = await pickFile('image/*');
              if (!f) return;
              try {
                const url = await readImage(f, 256, 'image/png');
                decos().push(url);
                item.deco = url;
                saveStudio();
                paintDecos();
                paint();
              } catch (e) {
                toast('Imagem inválida: ' + e.message, 'err');
              }
            };
          };
          const setColor = (hex) => {
            if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
            item.color = hex.toLowerCase();
            item.useBrand = false;
            $('#qm-color', m).value = item.color;
            $('#qm-brand', m).checked = false;
            paint();
          };
          $$('#qm-title,#qm-url,#qm-show,#qm-brand,#qm-pos,#qm-size,#qm-x,#qm-y', m).forEach((el) => {
            el.oninput = sync;
            el.onchange = sync;
          });
          $('#qm-color', m).oninput = (e) => {
            $('#qm-hex', m).value = e.target.value.slice(1);
            setColor(e.target.value);
          };
          $('#qm-hex', m).oninput = (e) => setColor('#' + e.target.value.replace(/[^0-9a-f]/gi, '').slice(0, 6));
          const submit = () => {
            sync();
            if (!ok.disabled) close({ ...item, url: normalizeUrl(item.url) });
          };
          $('#qm-url', m).onkeydown = (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          };
          ok.onclick = submit;
          const timer = setInterval(paint, 500); // imagens carregam de forma assíncrona
          const stop = new MutationObserver(() => {
            if (!document.body.contains(m)) {
              clearInterval(timer);
              stop.disconnect();
            }
          });
          stop.observe(document.body, { childList: true });
          paintDecos();
          sync();
          $('#qm-title', m).focus();
        },
      },
    );
    if (!res) return;
    const list = qrs();
    const i = list.findIndex((x) => x.id === res.id);
    if (i >= 0) list[i] = res;
    else list.push(res);
    saveStudio();
    onAir();
    if (airQr === res.id) showQr(res);
    toast(existing ? 'Código QR atualizado' : 'Código QR criado — clique em Mostrar para colocar no ar', 'ok');
    render();
  }

  // ---------------- janela de criar/editar enquete ----------------
  const DURS = [[0, 'Sem limite'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [600, '10 min']];
  async function openPollModal(existing, copy = false) {
    const f = existing
      ? { q: existing.question, opts: existing.options.map((o) => o.text), pos: existing.pos || 'bl', duration: existing.duration || 0, web: webOn(existing) }
      : { q: '', opts: ['', ''], pos: 'bl', duration: 0, web: true };
    const editing = existing && !copy;
    const hasVotes = editing && total(existing) > 0;
    const res = await modal(
      `<h3>${editing ? 'Editar enquete' : copy ? 'Duplicar enquete' : 'Nova enquete'}</h3>
       <p class="sub">O público vota pelo celular (QR Code no vídeo) ou digitando o número da opção no chat do estúdio ou das redes.</p>
       <label class="field"><span>Pergunta</span><textarea class="input" id="pm-q" rows="2" maxlength="140" placeholder="Ex.: Quem vence o jogo de hoje?">${esc(f.q)}</textarea><small class="hint pm-count" id="pm-qc"></small></label>
       <div class="field"><span>Opções <small class="hint">(2 a 6)</small></span><div id="pm-opts" class="pm-opts"></div>
         <button type="button" class="btn sm" id="pm-add" style="margin-top:6px">${icons.plus} Adicionar opção</button></div>
       <div class="field"><span>Tempo de votação</span><div class="pm-durs" id="pm-durs">${DURS.map(([s, l]) => `<button type="button" class="pm-chip ${f.duration === s ? 'on' : ''}" data-s="${s}">${l}</button>`).join('')}</div>
         <small class="hint">Com limite, a enquete encerra sozinha e mostra a contagem regressiva no vídeo.</small></div>
       <label class="field"><span>Posição no vídeo</span><select class="input" id="pm-pos">${posOpts(f.pos)}</select></label>
       <label class="check qm-sw"><span>Votar pelo celular <small class="hint">(mostra um QR Code com página de votação)</small></span><span class="switch"><input type="checkbox" id="pm-web" ${f.web ? 'checked' : ''}><span></span></span></label>
       ${hasVotes ? '<p class="hint" style="color:#f5b942">Esta enquete já tem votos. Opções removidas perdem seus votos; as demais continuam.</p>' : ''}
       <div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="pm-ok" ${editing ? 'data-save' : ''} disabled>${editing ? 'Salvar' : 'Criar enquete'}</button></div>`,
      {
        onMount: (m, close) => {
          const ok = $('#pm-ok', m);
          const q = $('#pm-q', m);
          const valid = () => f.q.trim() && f.opts.filter((o) => o.trim()).length >= 2;
          const check = () => {
            f.q = q.value;
            $('#pm-qc', m).textContent = `${f.q.length}/140`;
            ok.disabled = !valid();
            $('#pm-add', m).disabled = f.opts.length >= 6;
          };
          const paintOpts = (focusLast) => {
            const box = $('#pm-opts', m);
            box.innerHTML = f.opts
              .map(
                (o, i) => `<div class="pm-opt"><span class="n">${i + 1}</span><input class="input grow" data-i="${i}" maxlength="60" placeholder="Opção ${i + 1}" value="${esc(o)}"><button type="button" class="btn ghost sm icon" data-rm="${i}" title="Remover opção" ${f.opts.length <= 2 ? 'disabled' : ''}>${icons.trash}</button></div>`,
              )
              .join('');
            $$('input', box).forEach((el) => {
              el.oninput = () => {
                f.opts[+el.dataset.i] = el.value;
                check();
              };
              el.onkeydown = (e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const i = +el.dataset.i;
                if (i === f.opts.length - 1 && f.opts.length < 6 && el.value.trim()) {
                  f.opts.push('');
                  paintOpts(true);
                } else if (i < f.opts.length - 1) $(`input[data-i="${i + 1}"]`, box).focus();
                else if (valid()) submit();
              };
            });
            $$('[data-rm]', box).forEach((b) => (b.onclick = () => (f.opts.splice(+b.dataset.rm, 1), paintOpts())));
            if (focusLast) $$('input', box).at(-1)?.focus();
            check();
          };
          const submit = () => valid() && close({ ...f, pos: $('#pm-pos', m).value, web: $('#pm-web', m).checked });
          q.oninput = check;
          q.onkeydown = (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              $('#pm-opts input', m)?.focus();
            }
          };
          $('#pm-add', m).onclick = () => {
            if (f.opts.length < 6) f.opts.push('');
            paintOpts(true);
          };
          $$('#pm-durs .pm-chip', m).forEach(
            (b) =>
              (b.onclick = () => {
                f.duration = +b.dataset.s;
                $$('#pm-durs .pm-chip', m).forEach((x) => x.classList.toggle('on', x === b));
              }),
          );
          ok.onclick = submit;
          paintOpts();
          setTimeout(() => q.focus(), 30);
        },
        sticky: true,
      },
    );
    if (!res) return;
    const texts = res.opts.map((o) => o.trim()).filter(Boolean);
    if (editing) {
      const old = existing.options;
      existing.question = res.q.trim();
      // mantém os votos das opções que continuam (pelo texto ou pela posição)
      existing.options = texts.map((text, i) => ({ text, votes: (old.find((o) => o.text === text) || old[i])?.votes || 0 }));
      existing.pos = res.pos;
      existing.duration = res.duration;
      existing.web = res.web;
      if (existing.state === 'open' && res.duration > 0 && !existing.endsAt) existing.endsAt = Date.now() + res.duration * 1000;
      if (existing.state === 'open' && !res.duration) delete existing.endsAt;
      if (airPoll === existing.id) showPoll(existing);
      toast('Enquete atualizada', 'ok');
    } else {
      polls().unshift({ id: uid(), question: res.q.trim(), options: texts.map((text) => ({ text, votes: 0 })), state: 'ready', pos: res.pos, duration: res.duration, web: res.web });
      toast('Enquete criada — clique em “Iniciar enquete” para ir ao ar', 'ok');
    }
    saveStudio();
    onAir();
    render();
  }
  const fmtLeft = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  // ---------------- painel ----------------
  function pollHtml(p) {
    const t = total(p);
    const onAir = airPoll === p.id;
    const pill = p.state === 'open' ? '<span class="pill live">VOTANDO</span>' : p.state === 'closed' ? '<span class="pill">ENCERRADA</span>' : '';
    const max = Math.max(...p.options.map((o) => o.votes || 0), 0);
    return `<div class="wg-item ${onAir ? 'showing' : ''}" data-id="${p.id}">
      <div class="row" style="gap:6px;align-items:flex-start"><strong class="grow wg-q">${esc(p.question)}</strong>${onAir ? '<span class="pill ok">NO AR</span>' : ''}${pill}</div>
      <div class="wg-opts">${p.options
        .map((o, i) => {
          const pct = t ? Math.round(((o.votes || 0) / t) * 100) : 0;
          return `<div class="wg-opt ${p.state === 'closed' && max && o.votes === max ? 'win' : ''}"><span class="n">${i + 1}</span><span class="tx" title="${esc(o.text)}">${esc(o.text)}</span><div class="bar"><i style="width:${pct}%"></i></div><span class="v">${o.votes || 0} · ${pct}%</span><button class="btn ghost sm icon" data-plus="${i}" title="Somar 1 voto manualmente" aria-label="Somar voto">＋</button></div>`;
        })
        .join('')}</div>
      <div class="hint">${t} ${t === 1 ? 'voto' : 'votos'}${p.state === 'open' ? (p.endsAt ? ` · encerra em <b data-left>${fmtLeft(Math.max(0, Math.ceil((p.endsAt - Date.now()) / 1000)))}</b>` : webOn(p) ? ' · aberta: QR Code ou chat' : ' · aberta: o chat vota digitando o número') : p.duration ? ` · tempo: ${DURS.find((d) => d[0] === p.duration)?.[1] || p.duration + ' s'}` : ''}${webOn(p) && p.state === 'open' && voteLocalOnly ? ' · <span style="color:#f5b942" title="Ligue o túnel público em Painel → Conexão">QR só na mesma rede</span>' : ''}</div>
      <div class="wg-acts">
        ${p.state === 'open' ? '<button class="btn danger sm" data-act="close">■ Encerrar votação</button>' : p.state === 'closed' ? `<button class="btn primary sm" data-act="${onAir ? 'hide' : 'show'}">${onAir ? '✕ Tirar do ar' : '▶ Mostrar resultado'}</button>` : '<button class="btn primary sm" data-act="start">▶ Iniciar enquete</button>'}
        ${p.state === 'open' || (p.state === 'ready' && onAir) ? `<button class="btn sm" data-act="${onAir ? 'hide' : 'show'}">${onAir ? '✕ Tirar do ar' : '▶ Mostrar'}</button>` : ''}
        ${webOn(p) ? '<button class="btn ghost sm" data-act="link" title="QR Code e link da página de votação pelo celular">▦ Link</button>' : ''}
        <button class="btn ghost sm icon" data-act="edit" title="Editar pergunta e opções">✎</button>
        <button class="btn ghost sm icon" data-act="dup" title="Duplicar enquete">⧉</button>
        <button class="btn ghost sm" data-act="reset" title="Zerar votos e voltar ao início">↺ Zerar</button>
        <button class="btn ghost sm icon" data-act="del" title="Excluir enquete">${icons.trash}</button>
      </div></div>`;
  }

  function paintPolls() {
    const box = $('#wg-polls');
    if (!box) return;
    box.innerHTML = polls().length ? polls().map(pollHtml).join('') : '<div class="empty">Nenhuma enquete criada ainda.</div>';
    bindPolls(box);
  }
  function bindPolls(box) {
    $$('.wg-item', box).forEach((el) => {
      const p = polls().find((x) => x.id === el.dataset.id);
      if (!p) return;
      el.onclick = async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.plus !== undefined) {
          p.options[+b.dataset.plus].votes = (p.options[+b.dataset.plus].votes || 0) + 1;
          lazySave();
          return paintPolls();
        }
        const act = b.dataset.act;
        if (act === 'start') startPoll(p);
        else if (act === 'close') closePoll(p);
        else if (act === 'show') showPoll(p);
        else if (act === 'hide') hidePoll();
        else if (act === 'edit') return openPollModal(p);
        else if (act === 'link') return openVoteLink(p);
        else if (act === 'dup') return openPollModal(p, true);
        else if (act === 'reset') {
          if (total(p) && !(await confirmDialog('Zerar os votos desta enquete?', { ok: 'Zerar', danger: true }))) return;
          resetPoll(p);
        }
        else if (act === 'del') {
          if (!(await confirmDialog('Excluir esta enquete?', { ok: 'Excluir', danger: true }))) return;
          deletePoll(p);
        }
        paintPolls();
      };
    });
  }

  // ---------------- relógio / clima / previsão ----------------
  const liveCfg = () => {
    const b = S.brand || (S.brand = {});
    if (!b.liveWidgets) b.liveWidgets = {};
    const lw = b.liveWidgets;
    lw.clock ||= { pos: 'tr', hour12: false, showDate: true, small: false, open: false };
    lw.weather ||= { pos: 'bl', city: 'São Paulo', units: 'celsius', small: false, open: false };
    lw.forecast ||= { pos: 'br', city: 'São Paulo', units: 'celsius', small: false, open: false };
    return lw;
  };
  const isOn = (key) => !!comp.wg?.has?.(key);
  const showClockW = () => {
    const cfg = liveCfg().clock;
    comp.wg.show('clock', 'clock', () => {
      const now = new Date();
      const time = now.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit', hour12: !!cfg.hour12 });
      const secs = now.toLocaleTimeString(LOCALE(), { second: '2-digit' }).replace(/\D/g, '').padStart(2, '0');
      return {
        time,
        seconds: cfg.showDate ? secs : '',
        date: now.toLocaleDateString(LOCALE(), { weekday: 'short', day: '2-digit', month: 'short' }).replace(/\./g, ''),
        showDate: cfg.showDate !== false,
        small: !!cfg.small,
      };
    }, cfg.pos || 'tr');
    onAir();
    paintLive();
  };
  const hideClockW = () => { comp.wg.hide('clock'); paintLive(); };
  const WX_TTL = 10 * 60 * 1000;
  const WMO = {
    0: ['Céu limpo', '☀️'], 1: ['Predomínio de sol', '🌤️'], 2: ['Parcialmente nublado', '⛅'], 3: ['Nublado', '☁️'],
    45: ['Neblina', '🌫️'], 48: ['Neblina com geada', '🌫️'], 51: ['Garoa leve', '🌦️'], 53: ['Garoa', '🌦️'], 55: ['Garoa forte', '🌧️'],
    61: ['Chuva leve', '🌦️'], 63: ['Chuva', '🌧️'], 65: ['Chuva forte', '🌧️'], 66: ['Chuva gelada', '🌧️'], 67: ['Chuva gelada forte', '🌧️'],
    71: ['Neve leve', '🌨️'], 73: ['Neve', '🌨️'], 75: ['Neve forte', '❄️'], 77: ['Grãos de neve', '🌨️'],
    80: ['Pancadas leves', '🌦️'], 81: ['Pancadas', '🌧️'], 82: ['Pancadas fortes', '⛈️'],
    85: ['Pancadas de neve', '🌨️'], 86: ['Pancadas de neve forte', '❄️'],
    95: ['Trovoada', '⛈️'], 96: ['Trovoada com granizo', '⛈️'], 99: ['Trovoada forte com granizo', '⛈️'],
  };
  const wxInfo = (code) => WMO[code] || ['Tempo estável', '🌤️'];
  const wxCacheKey = () => 'castdeck.wx.' + (liveCfg().weather.city || 'sp').toLowerCase();
  let wxData = null;
  let wxErr = '';
  let wxBusy = false;
  const wxPlaceholder = () => ({ city: liveCfg().weather.city || 'Clima', temp: '--', desc: 'Carregando…', icon: 'cloudy-fill', emoji: '⛅', extra: '', min: '--', max: '--', rain: '--', days: [] });
  async function geocodeCity(city) {
    const local = cityCoords(city);
    if (local) return { at: Date.now(), lat: local.lat, lon: local.lon, label: city };
    const key = 'castdeck.geo.' + city.toLowerCase();
    try {
      const cached = JSON.parse(localStorage.getItem(key) || 'null');
      if (cached && Date.now() - cached.at < 7 * 864e5) return cached;
    } catch {}
    const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&format=json&name=' + encodeURIComponent(city));
    if (!r.ok) throw new Error('Geocoding HTTP ' + r.status);
    const j = await r.json();
    const h = j.results?.[0];
    if (!h) throw new Error('Cidade não encontrada: ' + city);
    const parts = [h.name, h.admin1, h.country_code].filter(Boolean)
      .filter((v, i, a) => i === 0 || String(v).toLowerCase() !== String(a[0]).toLowerCase());
    const out = { at: Date.now(), lat: h.latitude, lon: h.longitude, label: parts.join(', ') };
    try { localStorage.setItem(key, JSON.stringify(out)); } catch {}
    return out;
  }
  async function refreshWeather(force = false) {
    const cfg = liveCfg().weather;
    if (wxBusy) return;
    if (!force) {
      try {
        const c = JSON.parse(localStorage.getItem(wxCacheKey()) || 'null');
        if (c && Date.now() - c.at < WX_TTL) { wxData = c.data; window.__castdeckWx = wxData; wxErr = ''; paintWeatherStatus(); return; }
      } catch {}
    }
    wxBusy = true;
    wxErr = '';
    try {
      const geo = cfg.lat && cfg.lon ? { lat: cfg.lat, lon: cfg.lon, label: cfg.city } : await geocodeCity(cfg.city || 'São Paulo');
      cfg.lat = geo.lat; cfg.lon = geo.lon;
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + geo.lat + '&longitude=' + geo.lon +
        '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto&forecast_days=3' +
        (cfg.units === 'fahrenheit' ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '');
      const r = await fetch(url);
      if (!r.ok) throw new Error('Clima HTTP ' + r.status);
      const j = await r.json();
      const cur = j.current || {};
      const [desc, emoji] = wxInfo(cur.weather_code);
      const icon = weatherIconKey(cur.weather_code, cur.is_day !== 0);
      const daily = j.daily || {};
      const days = (daily.time || []).slice(0, 3).map((dt, i) => {
        const [d2, emoji2] = wxInfo(daily.weather_code?.[i]);
        const i2 = weatherIconKey(daily.weather_code?.[i], true);
        const date = new Date(dt + 'T12:00:00');
        return {
          label: date.toLocaleDateString(LOCALE(), { weekday: 'short' }).replace(/\./g, ''),
          icon: i2,
          emoji: emoji2,
          desc: tr(d2),
          max: Math.round(daily.temperature_2m_max?.[i]) + '°',
          min: Math.round(daily.temperature_2m_min?.[i]) + '°',
          rain: Math.max(0, Number(daily.precipitation_sum?.[i]) || 0).toFixed(1) + ' mm',
          prob: Math.round(Number(daily.precipitation_probability_max?.[i]) || 0),
        };
      });
      const unit = cfg.units === 'fahrenheit' ? '°F' : '°C';
      wxData = {
        city: geo.label || cfg.city,
        temp: Math.round(cur.temperature_2m) + unit,
        desc: tr(desc),
        icon,
        emoji,
        extra: '💧 ' + Math.round(cur.relative_humidity_2m ?? 0) + '% · 💨 ' + Math.round(cur.wind_speed_10m ?? 0) + (cfg.units === 'fahrenheit' ? ' mph' : ' km/h'),
        min: Math.round(daily.temperature_2m_min?.[0]) + '°',
        max: Math.round(daily.temperature_2m_max?.[0]) + '°',
        rain: Math.max(0, Number(daily.precipitation_sum?.[0]) || 0).toFixed(1) + ' mm',
        prob: Math.round(Number(daily.precipitation_probability_max?.[0]) || 0),
        feels: Math.round(cur.apparent_temperature ?? cur.temperature_2m) + unit,
        isDay: cur.is_day !== 0,
        updatedAt: Date.now(),
        days,
      };
      window.__castdeckWx = wxData;
      try { localStorage.setItem(wxCacheKey(), JSON.stringify({ at: Date.now(), data: wxData })); } catch {}
    } catch (e) {
      wxErr = e.message || String(e);
    } finally {
      wxBusy = false;
      paintWeatherStatus();
    }
  }
  const showWeatherW = () => {
    const cfg = liveCfg().weather;
    comp.wg.show('weather', 'weather', () => ({ ...(wxData || wxPlaceholder()), small: !!cfg.small }), cfg.pos || 'bl');
    onAir();
    refreshWeather();
    paintLive();
  };
  const hideWeatherW = () => { comp.wg.hide('weather'); paintLive(); };
  const showForecastW = () => {
    const cfg = liveCfg().forecast;
    comp.wg.show('forecast', 'forecast', () => (wxData ? { city: wxData.city, days: wxData.days, range: forecastRange(wxData.days), small: !!cfg.small } : { city: cfg.city, days: [], small: !!cfg.small }), cfg.pos || 'br');
    onAir();
    refreshWeather();
    paintLive();
  };
  const hideForecastW = () => { comp.wg.hide('forecast'); paintLive(); };
  // Tela cheia: uma camada 'full' cobre o PGM com a versão grande do widget ativo.
  let fullKey = null;
  let fullTarget = 'pgm';
  let fullTimer = null;
  const fullGet = (k) => {
    if (k === 'clock') {
      const cfg = liveCfg().clock;
      return () => {
        const now = new Date();
        return {
          time: now.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit', hour12: !!cfg.hour12 }),
          seconds: now.toLocaleTimeString(LOCALE(), { second: '2-digit' }).replace(/\D/g, '').padStart(2, '0'),
          date: now.toLocaleDateString(LOCALE(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }),
          city: liveCfg().weather.city || '',
          showDate: cfg.showDate !== false,
        };
      };
    }
    if (k === 'weather') return () => ({ ...(wxData || wxPlaceholder()), full: true });
    return () => (wxData ? { city: wxData.city, days: wxData.days, range: forecastRange(wxData.days) } : { city: cfgCity(), days: [] });
  };
  const cfgCity = () => liveCfg().weather.city || 'Clima';
  const forecastRange = (days = []) => (days.length >= 2 ? days[0].label + ' — ' + days[days.length - 1].label : '');
  function hideFull() {
    if (fullTimer) { clearTimeout(fullTimer); fullTimer = null; }
    comp.wg.hide('full');
    fullKey = null;
    fullTarget = 'pgm';
    paintLive();
  }
  function showFull(k, target = 'pgm') {
    if (fullKey === k && fullTarget === target) { hideFull(); return; }
    if (fullTimer) { clearTimeout(fullTimer); fullTimer = null; }
    const cfg = liveCfg()[k];
    comp.wg.hide('full');
    comp.wg.show('full', k + 'Full', fullGet(k), 'full', target);
    fullKey = k;
    fullTarget = target;
    onAir();
    const secs = Number(cfg.timer) || 0;
    if (secs > 0) {
      fullTimer = setTimeout(() => {
        fullTimer = null;
        comp.wg.hide('full');
        fullKey = null;
        fullTarget = 'pgm';
        paintLive();
        toast('Tela cheia encerrada pelo timer', 'ok');
      }, secs * 1000);
    }
    if (k !== 'clock') refreshWeather();
    paintLive();
  }
  setInterval(() => {
    if (isOn('weather') || isOn('forecast')) refreshWeather();
  }, WX_TTL);

  function pageUrl() {
    const cfg = liveCfg().weather;
    const q = new URLSearchParams({ cidade: cfg.city || 'São Paulo', unidades: cfg.units || 'celsius', clock: '1', weather: '1', forecast: '1' });
    if (cfg.lat && cfg.lon) { q.set('lat', cfg.lat); q.set('lon', cfg.lon); }
    return location.origin + '/widgets.html?' + q.toString();
  }
  // ---------------- seletor pesquisável de cidade ----------------
  const CITY_PRESETS = [
    ['São Paulo', 'SP · Brasil'], ['Rio de Janeiro', 'RJ · Brasil'], ['Brasília', 'DF · Brasil'],
    ['Belo Horizonte', 'MG · Brasil'], ['Salvador', 'BA · Brasil'], ['Fortaleza', 'CE · Brasil'],
    ['Recife', 'PE · Brasil'], ['Porto Alegre', 'RS · Brasil'], ['Curitiba', 'PR · Brasil'],
    ['Manaus', 'AM · Brasil'], ['Belém', 'PA · Brasil'], ['Goiânia', 'GO · Brasil'],
    ['Campinas', 'SP · Brasil'], ['Florianópolis', 'SC · Brasil'], ['Vitória', 'ES · Brasil'],
    ['Natal', 'RN · Brasil'], ['João Pessoa', 'PB · Brasil'], ['Maceió', 'AL · Brasil'],
    ['Aracaju', 'SE · Brasil'], ['Teresina', 'PI · Brasil'], ['São Luís', 'MA · Brasil'],
    ['Cuiabá', 'MT · Brasil'], ['Campo Grande', 'MS · Brasil'], ['Porto Velho', 'RO · Brasil'],
    ['Rio Branco', 'AC · Brasil'], ['Macapá', 'AP · Brasil'], ['Boa Vista', 'RR · Brasil'],
    ['Palmas', 'TO · Brasil'], ['Santos', 'SP · Brasil'], ['Ribeirão Preto', 'SP · Brasil'],
    ['Lisboa', 'Portugal'], ['Porto', 'Portugal'], ['Madri', 'Espanha'], ['Barcelona', 'Espanha'],
    ['Paris', 'França'], ['Londres', 'Reino Unido'], ['Nova York', 'EUA'], ['Miami', 'EUA'],
    ['Los Angeles', 'EUA'], ['Buenos Aires', 'Argentina'], ['Santiago', 'Chile'],
    ['Montevidéu', 'Uruguai'], ['Cidade do México', 'México'], ['Tóquio', 'Japão'],
    ['Roma', 'Itália'], ['Berlim', 'Alemanha'], ['Toronto', 'Canadá'], ['Sydney', 'Austrália'],
  ];
  let cityCleanup = null;
  let cityDebounce = 0;
  let cityAbort = null;
  const cityNorm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function setupCityPicker(root) {
    const combo = $('#wg-city-combo', root);
    const input = $('#wg-city-search', root);
    const menu = $('#wg-city-menu', root);
    if (!combo || !input || !menu) return;
    let items = [];
    let active = -1;
    const close = () => { menu.hidden = true; combo.classList.remove('open'); input.setAttribute('aria-expanded', 'false'); active = -1; };
    const open = (list, note = '') => {
      items = list;
      active = -1;
      menu.hidden = false;
      const r = combo.getBoundingClientRect();
      menu.style.position = 'fixed';
      menu.style.left = r.left + 'px';
      menu.style.top = (r.bottom + 4) + 'px';
      menu.style.width = r.width + 'px';
      combo.classList.add('open');
      input.setAttribute('aria-expanded', 'true');
      menu.innerHTML = note
        ? `<div class="wg-city-note">${esc(note)}</div>`
        : list.length
          ? list.map((it, i) => `<button type="button" class="wg-city-item" data-city="${i}"><b>${esc(it.name)}</b><span>${esc(it.region || '')}</span></button>`).join('')
          : '<div class="wg-city-note">Nenhuma cidade encontrada.</div>';
      menu.querySelectorAll('[data-city]').forEach((b) => { b.onmousedown = (e) => { e.preventDefault(); select(items[Number(b.dataset.city)]); }; });
    };
    const apply = async (hit) => {
      const lw = liveCfg();
      const name = String(hit?.name || input.value || '').trim();
      if (!name) return;
      lw.weather.city = name;
      lw.weather.lat = Number.isFinite(hit?.lat) ? hit.lat : null;
      lw.weather.lon = Number.isFinite(hit?.lon) ? hit.lon : null;
      lw.forecast.city = name;
      lw.forecast.lat = lw.weather.lat;
      lw.forecast.lon = lw.weather.lon;
      input.value = name;
      saveStudio();
      close();
      await refreshWeather(true);
      paintLive();
    };
    const select = (hit) => { if (hit) apply(hit); };
    const local = (q) => CITY_PRESETS.filter(([n, r]) => cityNorm(n).includes(q) || cityNorm(r).includes(q)).slice(0, 12)
      .map(([name, region]) => ({ name, region }));
    const remote = async (q) => {
      if (cityAbort) cityAbort.abort();
      cityAbort = new AbortController();
      const lang = (window.CD_LANG === 'pt' ? 'pt' : window.CD_LANG) || 'pt';
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=8&format=json&language=' + encodeURIComponent(lang) + '&name=' + encodeURIComponent(q), { signal: cityAbort.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      return (j.results || []).map((h) => ({
        name: h.name,
        region: [h.admin1, h.country_code].filter(Boolean).join(' · '),
        lat: h.latitude,
        lon: h.longitude,
      }));
    };
    const search = () => {
      const q = cityNorm(input.value.trim());
      if (cityDebounce) { clearTimeout(cityDebounce); cityDebounce = 0; }
      if (!q || q.length < 2) { open(q ? local(q) : CITY_PRESETS.map(([name, region]) => ({ name, region }))); return; }
      const loc = local(q);
      open(loc);
      cityDebounce = setTimeout(async () => {
        try {
          const res = await remote(input.value.trim());
          const seen = new Set();
          const merged = [...loc, ...res].filter((it) => { const k = cityNorm(it.name + it.region); if (seen.has(k)) return false; seen.add(k); return true; });
          if (document.activeElement === input) open(merged);
        } catch (e) { if (e?.name !== 'AbortError') open(loc); }
      }, 320);
    };
    input.addEventListener('focus', () => { input.select(); search(); });
    input.addEventListener('click', () => { if (menu.hidden) search(); });
    input.addEventListener('input', search);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); input.blur(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (menu.hidden) { search(); return; }
        const n = menu.querySelectorAll('[data-city]').length;
        if (!n) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        menu.querySelectorAll('[data-city]').forEach((b, i) => b.classList.toggle('active', i === active));
        menu.querySelectorAll('[data-city]')[active]?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (active >= 0 && items[active]) apply(items[active]);
        else if (items[0]) apply(items[0]);
        else apply({ name: input.value.trim() });
      }
    });
    input.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== input) close(); }, 160); });
    combo.querySelector('#wg-city-toggle')?.addEventListener('click', () => { if (menu.hidden) { input.focus(); search(); } else close(); });
    combo.querySelector('#wg-city-refresh')?.addEventListener('click', () => { apply({ name: liveCfg().weather.city || input.value }); });
    const outside = (e) => { if (!combo.contains(e.target) && !menu.contains(e.target)) close(); };
    document.addEventListener('pointerdown', outside);
    const onScroll = () => close();
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    cityCleanup = () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll); };
  }

  function paintWeatherStatus() {
    const st = $('#wg-wx-status');
    if (!st) return;
    st.textContent = wxBusy ? 'Atualizando clima…' : wxErr ? 'Clima: ' + wxErr : wxData ? 'Atualizado · ' + wxData.city : 'Escolha a cidade acima.';
  }
  function paintLive() {
    const box = $('#wg-live');
    if (!box) return;
    const cfg = liveCfg();
    const cityField = () => '';
    const row = (key, label, on, posKey, icon) => `<details class="wg-acc" data-wg="${posKey}" ${cfg[posKey].open ? 'open' : ''}>
      <summary>
        <span class="wg-live-ico">${icon}</span>
        <strong>${esc(label)}</strong>
        <span class="wg-wx-state ${on ? 'on' : ''}">${on ? '● No ar' : 'Fora do ar'}</span>
      </summary>
      <div class="wg-live-body">
        ${cityField(posKey)}
        <div class="wg-live-acts">
          <select class="input wg-live-size" data-size="${posKey}" title="Tamanho da tag"><option value="normal" ${!cfg[posKey].small ? 'selected' : ''}>Normal</option><option value="small" ${cfg[posKey].small ? 'selected' : ''}>Pequeno</option></select>
          <select class="input wg-live-pos" data-pos="${posKey}" title="Posição na tela">${posOpts(cfg[posKey].pos || 'br')}</select>
          <select class="input wg-live-timer" data-timer="${posKey}" title="Timer da tela cheia">
            ${[[0, 'Sem timer'], [10, '10 s'], [30, '30 s'], [60, '1 min'], [300, '5 min']].map(([v, l]) => `<option value="${v}" ${(Number(cfg[posKey].timer) || 0) === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <button class="btn ${fullKey === key && fullTarget === 'pgm' ? 'danger' : 'ghost'} sm" data-full="${key}" data-target="pgm" title="Tela cheia no PGM">${fullKey === key && fullTarget === 'pgm' ? '✕ PGM' : '⛶ PGM'}</button>
          <button class="btn ${fullKey === key && fullTarget === 'pvw' ? 'danger' : 'ghost'} sm" data-full="${key}" data-target="pvw" title="Tela cheia na prévia">${fullKey === key && fullTarget === 'pvw' ? '✕ PVW' : '⛶ PVW'}</button>
          <button class="btn ${on ? 'danger' : 'primary'} sm" data-live="${key}">${on ? '✕ Tirar do PGM' : '▶ Mostrar no PGM'}</button>
        </div>
      </div>
    </details>`;
    box.innerHTML = row('clock', 'Relógio', isOn('clock'), 'clock', '🕒') +
      row('weather', 'Clima agora', isOn('weather'), 'weather', '🌤️') +
      row('forecast', 'Previsão 3 dias', isOn('forecast'), 'forecast', '📅');
    box.querySelectorAll('details.wg-acc').forEach((det) => {
      det.ontoggle = () => { const k = det.dataset.wg; if (k) liveCfg()[k].open = det.open; };
    });
    const picker = $('#wg-city-search');
    if (picker && document.activeElement !== picker) picker.value = cfg.weather.city || '';
    const st = $('#wg-wx-status');
    if (st) st.textContent = wxBusy ? 'Atualizando clima…' : wxErr ? 'Clima: ' + wxErr : wxData ? 'Atualizado · ' + wxData.city : 'Escolha a cidade acima.';
    box.querySelectorAll('[data-live]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.live;
        if (k === 'clock') isOn('clock') ? hideClockW() : showClockW();
        else if (k === 'weather') isOn('weather') ? hideWeatherW() : showWeatherW();
        else if (k === 'forecast') isOn('forecast') ? hideForecastW() : showForecastW();
      };
    });
    box.querySelectorAll('[data-size]').forEach((sel) => {
      sel.onchange = () => {
        const k = sel.dataset.size;
        liveCfg()[k].small = sel.value === 'small';
        saveStudio();
        if (isOn(k)) {
          const c0 = liveCfg()[k];
          const get = k === 'clock' ? (() => {
            const now = new Date();
            return { time: now.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit', hour12: !!c0.hour12 }), date: now.toLocaleDateString(LOCALE(), { weekday: 'short', day: '2-digit', month: 'short' }).replace(/\./g, ''), showDate: c0.showDate !== false, small: !!c0.small };
          }) : k === 'weather' ? (() => ({ ...(wxData || wxPlaceholder()), small: !!c0.small })) : (() => (wxData ? { city: wxData.city, days: wxData.days, range: forecastRange(wxData.days), small: !!c0.small } : { city: c0.city, days: [], small: !!c0.small }));
          comp.wg.show(k, k, get, c0.pos || 'br');
        }
        paintLive();
      };
    });
    box.querySelectorAll('[data-timer]').forEach((sel) => {
      sel.onchange = () => {
        const k = sel.dataset.timer;
        liveCfg()[k].timer = Number(sel.value) || 0;
        saveStudio();
        if (fullKey === k) {
          if (fullTimer) { clearTimeout(fullTimer); fullTimer = null; }
          const secs = Number(sel.value) || 0;
          if (secs > 0) fullTimer = setTimeout(() => { fullTimer = null; comp.wg.hide('full'); fullKey = null; fullTarget = 'pgm'; paintLive(); }, secs * 1000);
        }
      };
    });
    box.querySelectorAll('[data-full]').forEach((b) => {
      b.onclick = () => showFull(b.dataset.full, b.dataset.target || 'pgm');
    });
    box.querySelectorAll('[data-pos]').forEach((sel) => {
      sel.onchange = () => {
        const k = sel.dataset.pos;
        liveCfg()[k].pos = sel.value;
        saveStudio();
        if (isOn(k)) {
          const c0 = liveCfg()[k];
          const get = k === 'clock' ? (() => {
            const now = new Date();
            return { time: now.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit', hour12: !!c0.hour12 }), date: now.toLocaleDateString(LOCALE(), { weekday: 'short', day: '2-digit', month: 'short' }).replace(/\./g, ''), showDate: c0.showDate !== false, small: !!c0.small };
          }) : k === 'weather' ? (() => ({ ...(wxData || wxPlaceholder()), small: !!c0.small })) : (() => (wxData ? { city: wxData.city, days: wxData.days, range: forecastRange(wxData.days), small: !!c0.small } : { city: c0.city, days: [], small: !!c0.small }));
          comp.wg.show(k, k, get, sel.value);
        }
        paintLive();
      };
    });
    const pageOpen = $('#wg-page-open');
    if (pageOpen) pageOpen.onclick = () => window.open(pageUrl(), 'castdeck-widgets', 'width=1280,height=720');
    const pageCopy = $('#wg-page-copy');
    if (pageCopy) pageCopy.onclick = () => copyText(pageUrl()).then(() => toast('Link da página copiado', 'ok')).catch(() => {});
  }

  function render() {
    const p = $('#panel-widgets');
    if (!p) return;
    p.innerHTML = `
      <h4>Relógio, clima e previsão</h4>
      <p class="hint" style="margin:0 0 10px">Tags desenhadas no vídeo e uma página pronta para tela cheia (monitor, TV ou navegador de fonte). O clima usa Open-Meteo, sem chave de API.</p>
      <div class="wg-city-hero">
        <div class="wg-city-kicker">Cidade do clima</div>
        <div class="wg-city-combo" id="wg-city-combo">
          <span class="wg-city-pin">📍</span>
          <input id="wg-city-search" class="wg-city-input" placeholder="Pesquisar cidade…" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" value="${esc(liveCfg().weather.city || '')}">
          <button class="wg-city-btn" id="wg-city-refresh" type="button" title="Atualizar clima">↻</button>
          <button class="wg-city-btn" id="wg-city-toggle" type="button" title="Abrir lista de cidades" aria-label="Abrir lista de cidades">▾</button>
        </div>
        <div class="wg-city-menu" id="wg-city-menu" hidden></div>
        <div class="wg-city-status hint" id="wg-wx-status"></div>
      </div>
      <div id="wg-live"></div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
        <button class="btn sm primary" id="wg-page-open" type="button">⛶ Abrir página em tela cheia</button>
        <button class="btn sm ghost" id="wg-page-copy" type="button">Copiar link</button>
      </div>
      <h4>Enquetes</h4>
      <p class="hint" style="margin:0 0 10px">Crie uma pergunta e o público vota pelo celular (QR Code que aparece junto da enquete) ou digitando o número da opção no chat (estúdio ou redes). O resultado aparece ao vivo no vídeo.</p>
      <button class="btn" id="pl-new" style="width:100%">${icons.plus} Nova enquete</button>
      <div id="wg-polls" style="margin-top:10px"></div>
      <h4>Código QR</h4>
      <p class="hint" style="margin:0 0 10px">Mostre um QR Code clicável no vídeo para levar o público ao seu site, loja, grupo ou PIX.</p>
      <button class="btn" id="qr-new" style="width:100%">${icons.plus} Novo código QR</button>
      <div id="wg-qrs" style="margin-top:10px"></div>`;
    paintPolls();
    paintQrs();
    paintLive();
    cityCleanup?.();
    setupCityPicker(p);
    refreshWeather().catch(() => {});
    $('#pl-new', p).onclick = () => openPollModal();
    $('#qr-new', p).onclick = () => openQrModal();
  }

  function paintQrs() {
    const box = $('#wg-qrs');
    if (!box) return;
    const list = qrs();
    box.innerHTML = list.length
      ? list
          .map(
            (q) => `<div class="wg-item wg-qr ${airQr === q.id ? 'showing' : ''}" data-id="${q.id}">
        <canvas width="64" height="72" data-thumb="${q.id}"></canvas>
        <div class="grow" style="min-width:0"><strong class="wg-q">${esc(q.title || 'Código QR')}</strong><div class="hint wg-url" title="${esc(q.url)}">${esc(q.url)}</div>
          <div class="wg-acts" style="margin-top:6px"><button class="btn ${airQr === q.id ? 'danger' : 'primary'} sm" data-act="${airQr === q.id ? 'hide' : 'show'}">${airQr === q.id ? '✕ Tirar do ar' : '▶ Mostrar'}</button>
          <button class="btn ghost sm icon" data-act="edit" title="Editar">✎</button><button class="btn ghost sm icon" data-act="del" title="Excluir">${icons.trash}</button></div></div></div>`,
          )
          .join('')
      : '<div class="empty">Nenhum código QR criado ainda.</div>';
    $$('canvas[data-thumb]', box).forEach((cv) => {
      const q = list.find((x) => x.id === cv.dataset.thumb);
      drawQrTo(cv, { ...q, showTitle: false }, 64);
    });
    $$('.wg-item', box).forEach((el) => {
      const q = list.find((x) => x.id === el.dataset.id);
      el.onclick = async (e) => {
        const b = e.target.closest('button');
        if (!b || !q) return;
        const act = b.dataset.act;
        if (act === 'show') showQr(q);
        else if (act === 'hide') hideQr();
        else if (act === 'edit') return openQrModal(q);
        else if (act === 'del') {
          if (!(await confirmDialog('Excluir este código QR?', { ok: 'Excluir', danger: true }))) return;
          if (airQr === q.id) hideQr();
          S.brand.qrs = qrs().filter((x) => x.id !== q.id);
          saveStudio();
          onAir();
        }
        paintQrs();
      };
    });
  }

  // limpa a tela (botão "Limpar" da barra): tira enquete e QR do ar
  function clearAir() {
    if (airPoll) hidePoll();
    if (airQr) hideQr();
    hideClockW();
    hideWeatherW();
    hideForecastW();
    hideFull();
    if ($('#wg-polls')) {
      paintPolls();
      paintQrs();
    }
  }

  // itens da seção "Tela" da barra de controle
  function deckItems() {
    const st = { ready: '', open: ' · votando', closed: ' · resultado' };
    return [
      { id: 'clock', label: '🕒 Relógio', on: isOn('clock') },
      { id: 'weather', label: '🌤️ Clima agora', on: isOn('weather') },
      { id: 'forecast', label: '📅 Previsão 3 dias', on: isOn('forecast') },
      ...polls().map((p) => ({ id: 'poll:' + p.id, label: `📊 ${p.question.slice(0, 40)}${st[p.state] || ''}`, on: airPoll === p.id })),
      ...qrs().map((q) => ({ id: 'qr:' + q.id, label: `▦ QR ${(q.title || q.url.replace(/^https?:\/\//, '')).slice(0, 40)}`, on: airQr === q.id })),
    ];
  }
  function deckToggle(id) {
    const [kind, key] = id.split(':');
    if (kind === 'clock') isOn('clock') ? hideClockW() : showClockW();
    else if (kind === 'weather') isOn('weather') ? hideWeatherW() : showWeatherW();
    else if (kind === 'forecast') isOn('forecast') ? hideForecastW() : showForecastW();
    else if (kind === 'qr') {
      const q = qrs().find((x) => x.id === key);
      if (!q) return;
      if (airQr === q.id) hideQr();
      else showQr(q);
    } else if (kind === 'poll') {
      const p = polls().find((x) => x.id === key);
      if (!p) return;
      if (airPoll === p.id) hidePoll();
      else if (p.state === 'ready') startPoll(p); // primeira vez: abre a votação
      else showPoll(p);
    }
    if ($('#wg-polls')) {
      paintPolls();
      paintQrs();
    }
    paintLive();
  }

  return { render, onChatMessage, clearAir, deckItems, deckToggle };
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Notícias (RSS / Atom / XML) no letreiro: vários feeds cadastrados, atualização periódica e rolagem contínua.
// Os feeds ficam em S.brand.rssFeeds e são salvos junto com a marca do estúdio.
import { $, $$, esc, icons, toast, api } from '../ui.js';

const SEP = '      •      ';
const PRESETS = [
  ['G1', 'https://g1.globo.com/rss/g1/'],
  ['BBC Brasil', 'https://feeds.bbci.co.uk/portuguese/rss.xml'],
  ['UOL', 'https://rss.uol.com.br/feed/noticias.xml'],
];

export function speedLabel(v) {
  const n = Number(v) || 9;
  if (n <= 5) return 'Bem lento';
  if (n <= 8) return 'Lento';
  if (n <= 12) return 'Normal';
  if (n <= 16) return 'Rápido';
  return 'Muito rápido';
}

export function createNews({ S, comp, save, onHeadline, onChange }) {
  const cache = new Map(); // feedId -> { items, at, error, title }
  let timer = null;

  const feeds = () => (S.brand.rssFeeds ||= []);
  const uid = () => Math.random().toString(36).slice(2, 9);
  const hostOf = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./, '');
    } catch {
      return u;
    }
  };

  // Calcula o estado atual do letreiro (texto manual + manchetes dos feeds ligados).
  function buildState() {
    const manual = S.brand.tickerOn && S.brand.tickerText ? String(S.brand.tickerText).trim() : '';
    const on = feeds().filter((f) => f.on);
    const multi = on.length > 1;
    const news = [];
    let hasError = false;
    for (const f of on) {
      const c = cache.get(f.id);
      if (c?.error) hasError = true;
      const items = c?.items || [];
      for (const it of items.slice(0, f.count || 10)) news.push(multi ? `${f.name} ▸ ${it.title}` : it.title);
    }
    const text = [manual, ...news].filter(Boolean).join(SEP);
    const label = !manual && news.length && S.brand.rssLabel !== false ? (on.length === 1 ? on[0].name : 'Notícias') : '';
    return { text, manual, news, activeFeeds: on.length, totalItems: news.length, hasError, label };
  }

  // Monta o texto do letreiro e envia ao compositor.
  function apply() {
    const st = buildState();
    S.tickerOn = !!st.text;
    comp.setTicker(st.text || null, { label: st.label, speed: S.brand.tickerSpeed || 0.09 });
    onChange?.(st);
    return st;
  }

  // Desliga todos os feeds RSS ativos (usado ao limpar o letreiro / tudo do ar).
  function pauseAll() {
    const active = feeds().filter((f) => f.on);
    if (!active.length) return 0;
    for (const f of active) f.on = false;
    save();
    apply();
    paintStatus();
    return active.length;
  }

  async function refresh(f, force = false) {
    const c = cache.get(f.id);
    if (!force && c && Date.now() - c.at < 30_000) return c;
    try {
      const d = await api(`/rss?u=${encodeURIComponent(f.url)}`);
      const entry = { items: d.items || [], at: Date.now(), title: d.title, error: null };
      if (!entry.items.length) entry.error = 'o feed não tem manchetes';
      cache.set(f.id, entry);
    } catch (e) {
      const prev = cache.get(f.id);
      cache.set(f.id, { items: prev?.items || [], at: Date.now(), title: prev?.title, error: e.message });
    }
    return cache.get(f.id);
  }

  // manchete mais recente dos feeds ligados (para o preenchimento automático de GC)
  function latestHeadline() {
    for (const f of feeds()) {
      if (!f.on) continue;
      const it = cache.get(f.id)?.items?.[0];
      if (it?.title) return it.title;
    }
    return '';
  }

  async function refreshAll(force = false) {
    await Promise.all(feeds().filter((f) => f.on).map((f) => refresh(f, force)));
    apply();
    onHeadline?.(latestHeadline());
    if (S.tab === 'journal' || S.tab === 'banners') paintStatus();
  }

  function schedule() {
    clearInterval(timer);
    timer = setInterval(() => {
      const every = (S.brand.rssRefresh || 10) * 60_000;
      const due = feeds().some((f) => f.on && Date.now() - (cache.get(f.id)?.at || 0) >= every);
      if (due) refreshAll(true);
    }, 30_000);
  }

  const fmtAge = (at) => new Date(at).toLocaleTimeString(window.CD_LOCALE || 'pt-BR', { hour: '2-digit', minute: '2-digit' });
  function badgeState(f) {
    const c = cache.get(f.id);
    if (!f.on) return { cls: 'off', dot: 'off', text: 'Desligado' };
    if (!c) return { cls: 'load', dot: 'load', text: 'Carregando…' };
    if (c.error) {
      return {
        cls: c.items.length ? 'warn' : 'err',
        dot: 'err',
        text: c.items.length ? `Erro · usando ${c.items.length} antigas` : c.error,
      };
    }
    return { cls: 'ok', dot: 'ok', text: `${c.items.length} manchetes · ${fmtAge(c.at)}` };
  }
  function statusOf(f) {
    const b = badgeState(f);
    return `<span class="rss-badge ${b.cls}">${esc(b.text)}</span>`;
  }
  function headlinesHtml(f) {
    const items = cache.get(f.id)?.items || [];
    if (!items.length) return '';
    const sample = items.slice(0, 3);
    return `<details class="rss-headlines">
      <summary>Ver últimas manchetes (${items.length})</summary>
      <ul>${sample.map((it) => `<li>${esc(it.title)}</li>`).join('')}</ul>
    </details>`;
  }
  function summaryText() {
    const st = buildState();
    if (!feeds().length) return 'Sem feeds';
    if (!st.activeFeeds) return `${feeds().length} cadastrado(s) · desligados`;
    return `${st.activeFeeds} ativo(s) · ${st.totalItems} manchetes`;
  }
  function paintStatus(root) {
    const ctx = root || document;
    const sum = $('#rss-summary', ctx);
    if (sum) {
      const st = buildState();
      sum.textContent = summaryText();
      sum.classList.toggle('is-on', st.activeFeeds > 0 && st.totalItems > 0);
      sum.classList.toggle('is-err', st.hasError);
    }
    for (const f of feeds()) {
      const row = $(`.rss-item[data-id="${f.id}"]`, ctx);
      if (!row) continue;
      const b = badgeState(f);
      const stEl = $('.rss-status', row);
      if (stEl) stEl.innerHTML = statusOf(f);
      const dot = $('.rss-dot', row);
      if (dot) dot.className = `rss-dot ${b.dot}`;
      const hlBox = $('.rss-hl-wrap', row);
      if (hlBox) {
        const wasOpen = !!$('details.rss-headlines', hlBox)?.open;
        hlBox.innerHTML = headlinesHtml(f);
        if (wasOpen && $('details.rss-headlines', hlBox)) $('details.rss-headlines', hlBox).open = true;
      }
      row.classList.toggle('is-on', !!f.on);
      const sw = $('.rss-on', row);
      if (sw && sw.checked !== !!f.on) sw.checked = !!f.on;
    }
  }

  function html() {
    const list = feeds();
    const st = buildState();
    const speedVal = Math.round((S.brand.tickerSpeed || 0.09) * 100);
    return `
    <div class="gf-box rss-box">
      <div class="gf-box-head">
        <div>
          <b>Notícias automáticas (RSS)</b>
          <span class="gf-state-pill ${st.activeFeeds > 0 && st.totalItems > 0 ? 'is-on' : ''} ${st.hasError ? 'is-err' : ''}" id="rss-summary">${esc(summaryText())}</span>
        </div>
        ${list.some((f) => f.on) ? '<button type="button" class="btn ghost sm" id="rss-ref-all" title="Atualizar todos os feeds ativos agora">↻ Atualizar todos</button>' : ''}
      </div>
      <p class="hint" style="margin:0 0 8px">As manchetes dos feeds ligados rolam sozinhas junto com o letreiro.</p>
      <div id="rss-list" class="rss-list">${
      list.length
        ? list
            .map((f) => {
              const b = badgeState(f);
              return `<div class="rss-item rss-card ${f.on ? 'is-on' : ''}" data-id="${f.id}">
        <div class="rss-head">
          <span class="rss-dot ${b.dot}" aria-hidden="true"></span>
          <input class="input rss-name grow" maxlength="40" value="${esc(f.name)}" title="Nome exibido">
          <label class="switch" title="Ativar feed no letreiro"><input type="checkbox" class="rss-on" ${f.on ? 'checked' : ''}><span></span></label>
          <button type="button" class="btn ghost sm icon rss-ref" title="Atualizar agora">↻</button>
          <button type="button" class="btn ghost sm icon rss-del" title="Excluir">${icons.trash}</button>
        </div>
        <div class="rss-url" title="${esc(f.url)}">${esc(hostOf(f.url))}</div>
        <div class="rss-meta">
          <span class="rss-status grow">${statusOf(f)}</span>
          <select class="input rss-count" title="Manchetes por feed">${[5, 10, 15, 20, 30].map((n) => `<option value="${n}" ${(f.count || 10) === n ? 'selected' : ''}>${n} itens</option>`).join('')}</select>
        </div>
        <div class="rss-hl-wrap">${headlinesHtml(f)}</div>
      </div>`;
            })
            .join('')
        : '<div class="empty">Nenhum feed cadastrado. Use um atalho abaixo ou cole um link RSS.</div>'
    }</div>
      <div class="rss-add-box">
        <div class="rss-add-title">Adicionar feed</div>
        <div class="rss-presets">${PRESETS.map(([n, u]) => `<button type="button" class="btn ghost sm" data-preset="${esc(u)}" data-pname="${esc(n)}">${esc(n)}</button>`).join('')}</div>
        <input class="input" id="rss-url" placeholder="https://site.com/rss.xml" autocomplete="off" aria-label="Endereço do feed RSS">
        <div class="row" style="gap:6px">
          <input class="input grow" id="rss-name" maxlength="40" placeholder="Nome (opcional)" aria-label="Nome do feed">
          <button type="button" class="btn primary sm" id="rss-add">${icons.plus} Adicionar</button>
        </div>
        <div class="hint" id="rss-msg" style="min-height:14px"></div>
      </div>
      <div class="rss-settings">
        <div class="rss-add-title">Ajustes da rolagem</div>
        <div class="mixer-row">
          <span class="nm">Velocidade</span>
          <input type="range" id="rss-speed" min="3" max="20" value="${speedVal}">
          <span class="hint rss-speed-val" id="rss-speed-lbl">${esc(speedLabel(speedVal))}</span>
        </div>
        <label class="mixer-row">
          <span class="nm">Atualizar a cada</span>
          <select class="input" id="rss-every">${[5, 10, 30, 60].map((n) => `<option value="${n}" ${(S.brand.rssRefresh || 10) === n ? 'selected' : ''}>${n} min</option>`).join('')}</select>
        </label>
        <label class="check" style="justify-content:space-between;margin-top:4px">
          <span>Mostrar selo com o nome da fonte</span>
          <span class="switch"><input type="checkbox" id="rss-label" ${S.brand.rssLabel !== false ? 'checked' : ''}><span></span></span>
        </label>
      </div>
    </div>`;
  }

  function bind(p, rerender) {
    const changed = () => {
      save();
      apply();
    };
    const refAll = $('#rss-ref-all', p);
    if (refAll) {
      refAll.onclick = async () => {
        refAll.disabled = true;
        refAll.textContent = '↻ Atualizando…';
        try {
          await refreshAll(true);
          paintStatus(p);
          toast('Feeds RSS atualizados.', 'ok');
        } finally {
          refAll.disabled = false;
          refAll.textContent = '↻ Atualizar todos';
        }
      };
    }
    $$('.rss-item', p).forEach((row) => {
      const f = feeds().find((x) => x.id === row.dataset.id);
      if (!f) return;
      $('.rss-name', row).onchange = (e) => {
        f.name = e.target.value.trim().slice(0, 40) || hostOf(f.url);
        changed();
      };
      $('.rss-on', row).onchange = async (e) => {
        f.on = e.target.checked;
        row.classList.toggle('is-on', !!f.on);
        if (f.on) {
          $('.rss-status', row).innerHTML = '<span class="rss-badge load">Carregando…</span>';
          await refresh(f, true);
        }
        changed();
        paintStatus(p);
      };
      $('.rss-count', row).onchange = (e) => {
        f.count = +e.target.value;
        changed();
        paintStatus(p);
      };
      $('.rss-ref', row).onclick = async () => {
        $('.rss-status', row).innerHTML = '<span class="rss-badge load">Atualizando…</span>';
        await refresh(f, true);
        apply();
        paintStatus(p);
      };
      $('.rss-del', row).onclick = () => {
        S.brand.rssFeeds = feeds().filter((x) => x.id !== f.id);
        cache.delete(f.id);
        changed();
        rerender();
      };
    });
    $$('[data-preset]', p).forEach((b) => (b.onclick = () => {
      $('#rss-url', p).value = b.dataset.preset;
      $('#rss-name', p).value = b.dataset.pname;
      $('#rss-url', p).focus();
    }));
    const msg = (t, err) => {
      const m = $('#rss-msg', p);
      if (!m) return;
      m.textContent = t;
      m.style.color = err ? 'hsl(354 90% 72%)' : '';
    };
    const add = async () => {
      let url = $('#rss-url', p).value.trim();
      if (!url) return $('#rss-url', p).focus();
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      if (feeds().some((f) => f.url === url)) return msg('Esse feed já está cadastrado.', true);
      msg('Verificando o feed…');
      $('#rss-add', p).disabled = true;
      try {
        const d = await api(`/rss?u=${encodeURIComponent(url)}`);
        const f = { id: uid(), name: $('#rss-name', p).value.trim() || d.title?.slice(0, 40) || hostOf(url), url: d.url || url, on: true, count: 10 };
        feeds().push(f);
        cache.set(f.id, { items: d.items, at: Date.now(), title: d.title, error: d.items.length ? null : 'o feed não tem manchetes' });
        changed();
        rerender();
        toast(`Feed “${f.name}” adicionado (${d.items.length} manchetes)`, 'ok');
      } catch (e) {
        msg('Não foi possível ler o feed: ' + e.message, true);
        $('#rss-add', p).disabled = false;
      }
    };
    if ($('#rss-add', p)) $('#rss-add', p).onclick = add;
    if ($('#rss-url', p)) $('#rss-url', p).onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        add();
      }
    };
    if ($('#rss-speed', p)) $('#rss-speed', p).oninput = (e) => {
      const val = +e.target.value;
      S.brand.tickerSpeed = val / 100;
      const lbl = $('#rss-speed-lbl', p);
      if (lbl) lbl.textContent = speedLabel(val);
      changed();
    };
    if ($('#rss-every', p)) $('#rss-every', p).onchange = (e) => {
      S.brand.rssRefresh = +e.target.value;
      save();
    };
    if ($('#rss-label', p)) $('#rss-label', p).onchange = (e) => {
      S.brand.rssLabel = e.target.checked;
      changed();
    };
  }

  return { html, bind, apply, refreshAll, schedule, cache, latestHeadline, summary: buildState, pauseAll, paintStatus };
}

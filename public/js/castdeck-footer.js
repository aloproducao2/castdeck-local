// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Rodapé permanente e discreto em todos os apps: nome, versão atual e link para o site.
// Não ocupa layout e não bloqueia toques/cliques fora do próprio link.
(function () {
  'use strict';
  if (typeof document === 'undefined' || document.getElementById('castdeck-footer')) return;
  // Nunca mostrar o selo em telas limpas de saída/sinal/projetor/overlay.
  const p = String(location.pathname || '').toLowerCase();
  if (/^\/(projector|out|player|cc|widgets)(\/|$|\.html$)/.test(p)) return;
  const SITE = 'https://cast.flue.live/';
  const style = document.createElement('style');
  style.dataset.castdeckFooter = '1';
  style.textContent = `
    #castdeck-footer {
      position: fixed;
      right: max(8px, env(safe-area-inset-right));
      bottom: max(6px, env(safe-area-inset-bottom));
      z-index: 2147483000;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      max-width: calc(100vw - 16px);
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid rgba(124, 92, 255, .24);
      background: rgba(8, 8, 15, .72);
      color: rgba(238, 238, 250, .8);
      font: 600 10px/1.25 Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
      letter-spacing: .01em;
      text-decoration: none;
      white-space: nowrap;
      opacity: .72;
      box-shadow: 0 2px 10px rgba(0, 0, 0, .22);
      transition: opacity .15s ease, color .15s ease, border-color .15s ease;
      -webkit-tap-highlight-color: transparent;
    }
    #castdeck-footer:hover, #castdeck-footer:focus-visible {
      opacity: 1;
      color: #fff;
      border-color: rgba(124, 92, 255, .62);
      outline: none;
    }
    #castdeck-footer:focus-visible { box-shadow: 0 0 0 2px rgba(124, 92, 255, .55); }
    #castdeck-footer strong { font-weight: 800; letter-spacing: -.01em; }
    #castdeck-footer span { color: rgba(185, 166, 255, .92); font-weight: 600; }
    @media (max-width: 480px) { #castdeck-footer { font-size: 9.5px; padding: 3px 7px; } }
    body:has(.fs-pseudo) #castdeck-footer,
    body:has(.studio.fs-wall) #castdeck-footer,
    :fullscreen #castdeck-footer { display: none !important; }
    @media print { #castdeck-footer { display: none !important; } }
  `;
  (document.head || document.documentElement).appendChild(style);

  const a = document.createElement('a');
  a.id = 'castdeck-footer';
  a.href = SITE;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.title = 'CastDeck — abrir cast.flue.live';
  a.setAttribute('aria-label', 'CastDeck — abrir o site cast.flue.live');
  const name = document.createElement('strong');
  name.textContent = 'CastDeck';
  const ver = document.createElement('span');
  ver.textContent = '';
  a.append(name, ver);

  const setVersion = (v) => {
    const clean = String(v || '').trim();
    if (clean) {
      ver.textContent = clean.startsWith('v') ? clean : 'v' + clean;
      a.dataset.version = clean.replace(/^v/, '');
    }
  };

  a.addEventListener('click', (e) => {
    // O link é externo: não deixa o clique virar comando da UI que estiver embaixo/ao redor.
    e.stopPropagation();
    try { window.CastDeckAnalytics?.track?.('castdeck_footer_click', { app_version: a.dataset.version || '' }); } catch {}
  });

  (document.body || document.documentElement).appendChild(a);
  const syncFs = () => { a.style.display = document.fullscreenElement ? 'none' : ''; };
  document.addEventListener('fullscreenchange', syncFs);
  syncFs();

  // Versão atual vem do próprio servidor local; fallback para valor embutido, se existir.
  if (window.__CASTDECK_VERSION__) setVersion(window.__CASTDECK_VERSION__);
  if (!a.dataset.version && location.protocol !== 'file:') {
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => { if (h?.version) setVersion(h.version); })
      .catch(() => {});
  }
})();

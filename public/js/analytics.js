// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Analytics do CastDeck: identificador e carregamento presos no código (não dependem de
// configuração do usuário). Carregado em todas as páginas do app antes do restante da UI.
(function () {
  'use strict';
  const GA_ID = 'G-6B798YQVS1';
  try {
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
      window.gtag = function () { window.dataLayer.push(arguments); };
    }
    if (!document.querySelector('script[data-castdeck-ga]')) {
      const s = document.createElement('script');
      s.async = true;
      s.dataset.castdeckGa = '1';
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
      document.head.appendChild(s);
    }
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
    // API curta para telemetria/eventos internos; o ID continua fixo no código.
    window.CastDeckAnalytics = {
      id: GA_ID,
      track(name, params) {
        try {
          if (typeof window.gtag === 'function') window.gtag('event', String(name || 'event'), params && typeof params === 'object' ? params : {});
        } catch {}
      },
    };
  } catch {}
})();

// SPDX-License-Identifier: AGPL-3.0-or-later
// Ponte nativa Cast AR (FlueAR-Esportes) <-> CastDeck Local.
// Mantém 100% do layout, fontes, previews fotorrealistas e 13 exemplos CSV originais,
// adicionando entrada ao vivo do CastDeck, botões PRÉVIA/CORTE/AUTO e saída direta para ar:pgm/ar:overlay.
'use strict';

(function () {
  const EXAMPLES = [
    ['futebol-A.csv', 'Futebol · Time A', 'futebol', 0],
    ['futebol-B.csv', 'Futebol · Time B', 'futebol', 1],
    ['basquete-A.csv', 'Basquete · Time A', 'basquete', 0],
    ['basquete-B.csv', 'Basquete · Time B', 'basquete', 1],
    ['beisebol-A.csv', 'Beisebol · Time A', 'beisebol', 0],
    ['beisebol-B.csv', 'Beisebol · Time B', 'beisebol', 1],
    ['mma-A.csv', 'MMA · Lutador A', 'mma', 0],
    ['mma-B.csv', 'MMA · Lutador B', 'mma', 1],
    ['volei-A.csv', 'Vôlei · Time A', 'volei', 0],
    ['volei-B.csv', 'Vôlei · Time B', 'volei', 1],
    ['tenis-A.csv', 'Tênis · Atleta A', 'tenis', 0],
    ['tenis-B.csv', 'Tênis · Atleta B', 'tenis', 1],
    ['auto-A.csv', 'Automobilismo · Grid', 'auto', 0],
  ];

  function getHostWin() {
    try {
      if (window.opener && !window.opener.closed && window.opener.__castdeck?.castAr) return window.opener;
    } catch {}
    try {
      if (window.parent && window.parent !== window && window.parent.__castdeck?.castAr) return window.parent;
    } catch {}
    return null;
  }

  let hostWin = getHostWin();
  let cdAr = hostWin?.__castdeck?.castAr || null;
  let cdInputId = 'pgm';
  let bridgeAttached = false;
  let modeChosen = false;
  let bridgeInitialized = false;
  let dockSrcInjected = false;

  const styles = document.createElement('style');
  styles.textContent = `
    .cd-bridge-bar{display:inline-flex;align-items:center;gap:4px;padding:3px 5px;border-radius:9px;border:1px solid #2f354a;background:#111420;margin-right:2px;flex-shrink:0}
    .cd-bridge-bar button{height:30px;padding:0 9px;font-size:.76rem;font-weight:700;border-radius:6px;letter-spacing:.025em}
    .cd-bridge-cut{background:#ef3946!important;border-color:#ff6b76!important;color:#fff!important}
    .cd-bridge-cut:hover{background:#ff4b58!important}
    .cd-bridge-auto{background:#12382a!important;border-color:#17be80!important;color:#a7f3d0!important}
    .cd-bridge-auto:hover{background:#16523d!important}
    .cd-bridge-pvw{background:#171d2c!important;border-color:#00d1ff!important;color:#b8f3ff!important}
    .cd-bridge-ov{background:#1b1f2d!important;border-color:#3c4460!important;color:#c7cbd6!important;min-width:84px;justify-content:center}
    .cd-bridge-ov.on{background:#0e5c78!important;border-color:#00d1ff!important;color:#ecfeff!important}
    .cd-bridge-exit{background:#1b1f2d!important;border-color:#3c4460!important;color:#c7cbd6!important}
    .cd-bridge-exit:not(:disabled){background:#3a1218!important;border-color:#ef3946!important;color:#ffd5d9!important}
    .cd-bridge-bar kbd{font-size:.6rem;padding:0 3px;margin-left:4px;opacity:.72;background:transparent;border-color:currentColor;color:inherit}
    .cd-tally{display:inline-flex;align-items:center;gap:5px;height:30px;width:116px;flex:0 0 116px;padding:0 8px;border-radius:6px;font-size:.7rem;font-weight:800;letter-spacing:.05em;background:#1b1f2d;border:1px solid #3c4460;color:#959cae;white-space:nowrap;justify-content:center;overflow:hidden;text-overflow:ellipsis}
    .cd-tally i{width:7px;height:7px;border-radius:50%;background:currentColor}
    .cd-tally.air{background:#ef3946;border-color:#ff6b76;color:#fff;animation:cdPulse 1.4s ease-in-out infinite}
    .cd-tally.pvw{background:#0f3a2a;border-color:#17be80;color:#a7f3d0}
    .cd-tally.off{color:#f8a51b;border-color:#5a4316}
    @keyframes cdPulse{50%{box-shadow:0 0 0 4px rgba(239,57,70,.28)}}
    .monitor.cd-onair{border-color:#ef3946;box-shadow:0 0 0 2px rgba(239,57,70,.55),0 12px 32px -18px rgba(2,4,12,.85)}
    .monitor.cd-onpvw{border-color:#17be80;box-shadow:0 0 0 2px rgba(23,190,128,.45)}
    .monitor.cd-onair .pgm{color:#fff}.monitor.cd-onpvw .pgm{color:#a7f3d0}.monitor.cd-onpvw .pgm i{background:#17be80;box-shadow:0 0 9px rgba(23,190,128,.6)}
    .monitor.cd-idle .pgm{color:#959cae}.monitor.cd-idle .pgm i{background:#5c6580;box-shadow:none}
    .td-src{display:inline-flex;align-items:center;gap:5px;flex:0 0 136px;width:136px;min-width:136px;max-width:136px}
    .td-src label{font-size:.74rem;color:#98a2bd;white-space:nowrap;flex:none}
    .td-src select{height:28px;font-size:.76rem;font-weight:600;padding:0 22px 0 8px;width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis}
    .cd-keys{font-size:.72rem;color:#7d859c;margin-top:6px;line-height:1.5}
    .cd-keys kbd{font-size:.66rem;padding:1px 4px;margin:0 2px}
    header .brand{white-space:nowrap;flex-shrink:0}
    .cd-src-wrap{margin-top:10px;display:flex;gap:6px;align-items:center}
    .cd-src-wrap[hidden]{display:none!important}
    .cd-src-wrap select{flex:1}
    .cd-examples-box{padding:12px 16px;border-top:1px solid var(--line)}
    .cd-examples-box details>summary{font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px;user-select:none;padding:2px 0}
    .cd-examples-box details>summary::-webkit-details-marker{display:none}
    .cd-examples-box details>summary::after{content:'▸';font-size:.78rem;transition:transform .16s ease;opacity:.8}
    .cd-examples-box details[open]>summary::after{transform:rotate(90deg)}
    .cd-examples-box details[open]>summary{color:#e6e8f0;margin-bottom:8px}
    .cd-examples-row{display:flex;gap:6px;align-items:center}
    .cd-examples-row button{height:34px;padding:0 12px;font-size:.78rem;flex:none}
    #toast{top:68px!important;right:18px!important;left:auto!important;bottom:auto!important;transform:none!important;max-width:min(420px,calc(100vw - 36px))}
    .cd-lang-wrap{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-top:1px solid #282e44;margin-top:4px}
    .cd-lang-wrap select{height:30px;padding:0 24px 0 8px;font-size:.76rem;font-weight:600;border-radius:6px;flex:1}
    .cd-menu-item-on{background:rgba(0,209,255,.16)!important;color:#b8f3ff!important;border-color:rgba(0,209,255,.4)!important}
    @media(max-width:1380px){.cd-bridge-bar kbd{display:none}.cd-bridge-bar button{padding:0 7px}}
    @media(max-width:1160px){.cd-bridge-bar{gap:3px;padding:2px 4px}.cd-bridge-bar button{padding:0 6px;font-size:.71rem}.cd-bridge-ov{min-width:68px}.cd-tally{width:92px;flex:0 0 92px;font-size:.66rem;padding:0 5px}}
    @media(max-width:960px){.cd-bridge-bar .cd-hide-sm{display:none}.cd-tally span{display:none}.cd-tally{width:28px;flex:0 0 28px;padding:0 6px}}
  `;
  document.head.appendChild(styles);

  // Entrada de vídeo ao vivo do CastDeck (câmeras, cenas, convidados ou PGM limpo sem feedback loop)
  window.__castDeckGetInput = function () {
    const h = getHostWin();
    const ar = h?.__castdeck?.castAr;
    if (!ar || typeof ar.getDrawableForId !== 'function') return null;
    return ar.getDrawableForId(cdInputId);
  };

  function closeHeaderMenus() {
    document.querySelectorAll('details.cd-hdr-menu[open]').forEach((d) => { d.open = false; });
  }

  function injectHeaderControls() {
    const bar = document.querySelector('header .bar');
    if (!bar) return;
    const outputsBody = document.getElementById('cd-menu-outputs-body');
    const moreBody = document.getElementById('cd-menu-more-body');
    if (!window.__cdHdrMenuBound) {
      window.__cdHdrMenuBound = true;
      document.addEventListener('click', (e) => {
        if (!e.target.closest('details.cd-hdr-menu')) closeHeaderMenus();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeHeaderMenus();
      });
      document.querySelectorAll('details.cd-hdr-menu').forEach((d) => {
        d.addEventListener('toggle', () => {
          if (!d.open) return;
          document.querySelectorAll('details.cd-hdr-menu[open]').forEach((o) => { if (o !== d) o.open = false; });
        });
      });
      document.querySelectorAll('.cd-hdr-pop button').forEach((b) => {
        b.addEventListener('click', () => closeHeaderMenus());
      });
    }
    if (!document.getElementById('cd-lang-wrap') && typeof window.CDi18n?.selectHTML === 'function') {
      const langHtml = window.CDi18n.selectHTML({ short: true });
      if (langHtml) {
        const langWrap = document.createElement('div');
        langWrap.id = 'cd-lang-wrap';
        langWrap.className = 'cd-lang-wrap';
        langWrap.innerHTML = `<span style="font-size:.76rem;color:#98a2bd">Idioma</span>${langHtml}`;
        if (moreBody) moreBody.appendChild(langWrap);
        else bar.appendChild(langWrap);
        const langSel = langWrap.querySelector('select');
        if (langSel && typeof window.CDi18n.setLocale === 'function') {
          langSel.onchange = (e) => {
            try { window.CDi18n.setLocale(e.target.value); } catch {}
          };
        }
      }
    }
    if (document.getElementById('cd-bridge-bar')) return;
    const anchor = document.getElementById('cd-menu-outputs') || document.getElementById('clean') || document.getElementById('rtc');
    const wrap = document.createElement('div');
    wrap.id = 'cd-bridge-bar';
    wrap.className = 'cd-bridge-bar';
    wrap.title = 'Controle direto da Mesa de Corte do CastDeck';
    wrap.innerHTML = `
      <span class="cd-tally" id="cd-tally" title="Estado do Cast AR na Mesa de Corte do CastDeck"><i></i><span>FORA</span></span>
      <button type="button" class="cd-bridge-pvw" id="cd-btn-pvw" title="Enviar Cast AR para a PRÉVIA da Mesa de Corte (P)">PRÉVIA<kbd>P</kbd></button>
      <button type="button" class="cd-bridge-cut" id="cd-btn-cut" title="Cortar PGM do CastDeck direto para Cast AR (Enter)">CORTE<kbd>↵</kbd></button>
      <button type="button" class="cd-bridge-auto cd-hide-sm" id="cd-btn-auto" title="Transição suave (AUTO) para Cast AR no CastDeck (T)">AUTO<kbd>T</kbd></button>
      <button type="button" class="cd-bridge-exit" id="cd-btn-exit" title="Tirar o Cast AR do ar e voltar o PGM para a fonte anterior (Backspace)" disabled>SAIR<kbd>⌫</kbd></button>
      <button type="button" class="cd-bridge-ov" id="cd-btn-ov" title="Sobrepor gráficos transparentes direto no PGM do CastDeck">PGM α OFF</button>
    `;
    bar.insertBefore(wrap, anchor || null);

    // Utilitários de saída (link externo e controle remoto) ficam organizados dentro do menu "Saídas ▾"
    if (outputsBody && !document.getElementById('cd-btn-outlink')) {
      const outLink = document.createElement('button');
      outLink.type = 'button';
      outLink.id = 'cd-btn-outlink';
      outLink.className = 'cd-hdr-item';
      outLink.title = 'Link da saída de vídeo do Cast AR (rede local e online / OBS / vMix)';
      outLink.textContent = 'Link de saída (OBS / vMix)';
      const qr = document.createElement('button');
      qr.type = 'button';
      qr.id = 'cd-btn-qr';
      qr.className = 'cd-hdr-item';
      qr.title = 'Abrir QR Code do controle remoto no celular (com retorno da tela)';
      qr.textContent = 'QR Controle remoto';
      outputsBody.insertBefore(qr, outputsBody.firstChild);
      outputsBody.insertBefore(outLink, outputsBody.firstChild);
      for (const b of [outLink, qr]) b.addEventListener('click', () => closeHeaderMenus());
    }

    const syncOvBtn = () => {
      const btn = document.getElementById('cd-btn-ov');
      if (!btn || !cdAr) return;
      const on = !!cdAr.state?.config?.directPgm;
      btn.classList.toggle('on', on);
      btn.textContent = on ? 'PGM α ON' : 'PGM α OFF';
    };

    // Tally ao vivo: pill no cabeçalho, borda do monitor, rótulo PROGRAMA e título da janela.
    const BASE_TITLE = document.title;
    let lastTally = '';
    const syncTally = () => {
      hostWin = getHostWin();
      cdAr = hostWin?.__castdeck?.castAr || null;
      const t = cdAr?.getTally?.();
      const key = !cdAr ? 'off' : t?.onAir ? 'air' : t?.preview ? 'pvw' : 'idle';
      const exitBtn = document.getElementById('cd-btn-exit');
      if (exitBtn) exitBtn.disabled = key !== 'air';
      for (const id of ['cd-btn-pvw', 'cd-btn-cut', 'cd-btn-auto', 'cd-btn-ov']) {
        const b = document.getElementById(id);
        if (b) b.disabled = !cdAr;
      }
      if (key === lastTally) return;
      lastTally = key;
      const pill = document.getElementById('cd-tally');
      const label = { air: t?.overlay && !t?.program ? 'NO AR · α' : 'NO AR', pvw: 'PRÉVIA', idle: 'FORA DO AR', off: 'DESCONECTADO' }[key];
      if (pill) {
        pill.className = `cd-tally ${key}`;
        pill.querySelector('span').textContent = label;
        pill.title = key === 'off' ? 'Abra o Cast AR pelo CastDeck (aba AR ou Fontes) para controlar a Mesa de Corte.' : 'Estado do Cast AR na Mesa de Corte do CastDeck';
      }
      const mon = document.querySelector('.monitor');
      if (mon) {
        mon.classList.toggle('cd-onair', key === 'air');
        mon.classList.toggle('cd-onpvw', key === 'pvw');
        mon.classList.toggle('cd-idle', key === 'idle' || key === 'off');
      }
      const pgm = document.querySelector('.monitor .pgm');
      const nextPgmTxt = key === 'air' ? 'NO AR' : key === 'pvw' ? 'NA PRÉVIA' : 'MONITOR';
      if (pgm && pgm.dataset.state !== key) {
        pgm.dataset.state = key;
        pgm.innerHTML = `<i></i>${nextPgmTxt}`;
      }
      const nextTitle = key === 'air' ? `● NO AR · ${BASE_TITLE}` : key === 'pvw' ? `PRÉVIA · ${BASE_TITLE}` : BASE_TITLE;
      if (document.title !== nextTitle) document.title = nextTitle;
    };

    const need = () => {
      hostWin = getHostWin();
      cdAr = hostWin?.__castdeck?.castAr || null;
      if (!cdAr) toast?.('Conecte abrindo o Cast AR pelo CastDeck.');
      return cdAr;
    };
    const warnIfLost = () => {
      const st = String(window.__castArStudio?.status || '');
      if (/perdido|pouca textura|sem refer/i.test(st)) toast?.(`Atenção: tracking "${st}". Clique em Fixar quadro antes de cortar.`);
    };
    const actions = {
      pvw() {
        if (!need()) return;
        if (window.CastArVirtualSet?.isActive?.()) cdAr.previewVirtual?.();
        else cdAr.previewAr?.('composite');
        syncTally();
      },
      cut() {
        if (!need()) return;
        if (window.CastArVirtualSet?.isActive?.()) { cdAr.cutToVirtual?.({ auto: false }); syncTally(); return; }
        warnIfLost();
        window.__castArStudio?.setPowered?.(true);
        cdAr.cutToAr?.('composite', { auto: false });
        syncTally();
      },
      auto() {
        if (!need()) return;
        if (window.CastArVirtualSet?.isActive?.()) { cdAr.cutToVirtual?.({ auto: true }); syncTally(); return; }
        warnIfLost();
        window.__castArStudio?.setPowered?.(true);
        cdAr.cutToAr?.('composite', { auto: true });
        syncTally();
      },
      exit() { if (!need()) return; cdAr.exitAr?.(); syncOvBtn(); syncTally(); },
    };
    window.__castArActions = actions;

    document.getElementById('cd-btn-pvw').onclick = actions.pvw;
    document.getElementById('cd-btn-cut').onclick = actions.cut;
    document.getElementById('cd-btn-auto').onclick = actions.auto;
    document.getElementById('cd-btn-exit').onclick = actions.exit;
    document.getElementById('cd-btn-ov')?.addEventListener('click', () => {
      if (!need()) return;
      const next = !cdAr.state?.config?.directPgm;
      cdAr.setConfig?.({ directPgm: next });
      syncOvBtn();
      syncTally();
      toast?.(next ? 'Overlay transparente enviado direto ao PGM.' : 'Overlay direto no PGM desligado.');
    });
    document.getElementById('cd-btn-qr')?.addEventListener('click', openRemoteQrModal);
    document.getElementById('cd-btn-outlink')?.addEventListener('click', openOutputLinkModal);
    const navSp = document.getElementById('cd-nav-sports');
    const navVs = document.getElementById('cd-nav-virtual');
    const navTpl = document.getElementById('cd-nav-templates');
    const navSpon = document.getElementById('cd-nav-sponsors');
    if (navSp) navSp.onclick = () => { if (window.CastArVirtualSet?.isActive?.()) window.CastArVirtualSet.toggle(false); };
    if (navVs) navVs.onclick = () => { if (!window.CastArVirtualSet?.isActive?.()) window.CastArVirtualSet.toggle(true); };
    if (navTpl) navTpl.onclick = () => {
      if (window.CastArTemplates?.openManager) window.CastArTemplates.openManager();
      else if (window.Designer?.open) window.Designer.open();
      else window.toast?.('Editor de templates indisponível.');
    };
    if (navSpon) navSpon.onclick = () => window.CastArSponsorWheel?.open?.();
    syncOvBtn();
    syncTally();
    setInterval(syncOvBtn, 1000);
    setInterval(syncTally, 250);
    startBgWorker();
    startRemoteSync();
  }

  // ---------- Ticker em Web Worker (imune ao throttle de janela minimizada/oculta no Chromium/Edge) ----------
  let bgWorker = null;
  let remoteLastBgPush = 0;
  function startBgWorker() {
    if (bgWorker || typeof Worker !== 'function' || typeof Blob !== 'function') return;
    try {
      const code = `let t=0;onmessage=e=>{if(e.data==='on'){if(!t)t=setInterval(()=>postMessage(0),33)}else if(e.data==='off'){if(t){clearInterval(t);t=0}}};`;
      const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      bgWorker = new Worker(url);
      bgWorker.onmessage = () => {
        if (!document.hidden) return;
        const now = performance.now();
        try {
          if (window.CastArVirtualSet?.isActive?.()) window.CastArVirtualSet.renderBackgroundTick?.(now);
          else window.__castArStudio?.renderBackgroundTick?.(now);
        } catch {}
        if (now - remoteLastBgPush >= 250) {
          remoteLastBgPush = now;
          try { window.__castArRemoteTick?.(); } catch {}
        }
      };
      const syncVis = () => {
        try { bgWorker.postMessage(document.hidden ? 'on' : 'off'); } catch {}
      };
      document.addEventListener('visibilitychange', syncVis);
      window.addEventListener('pagehide', () => { try { bgWorker?.terminate(); } catch {} bgWorker = null; });
      syncVis();
    } catch {}
  }

  // ---------- Controle remoto por QR Code & Saída via Link (rede local e online) ----------
  let remoteInfo = null, remoteSyncTimer = 0, remoteHasViewer = false, outHasViewer = false, alphaHasViewer = false;
  let frameCv = null, frameCtx = null, hdCv = null, hdCtx = null, alphaCv = null, alphaCtx = null;
  let outPgmPushing = false, outAlphaPushing = false;

  function resolveStudioId() {
    hostWin = getHostWin();
    const sid = hostWin?.__castdeck?.S?.studioId || hostWin?.location?.pathname?.split('/').filter(Boolean).pop();
    return sid && sid !== 'studio' ? sid : 'local';
  }

  async function fetchRemoteInfo() {
    const sid = resolveStudioId();
    const r = await fetch(`/api/ar-remote-link/${encodeURIComponent(sid)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    remoteInfo = await r.json();
    return remoteInfo;
  }

  async function openRemoteQrModal() {
    try {
      const info = await fetchRemoteInfo();
      const urls = [];
      for (const entry of (info.lan || [])) {
        const ip = typeof entry === 'string' ? entry : entry?.address;
        if (!ip) continue;
        const label = typeof entry === 'object' && entry?.name ? `${entry.name} (${ip})` : `Wi-Fi local (${ip})`;
        urls.push({ label, url: `http://${ip}:${info.httpPort}/ar-remote/${encodeURIComponent(info.studioId)}?key=${encodeURIComponent(info.key)}` });
      }
      if (info.tunnel?.url) {
        urls.push({ label: 'Link externo (túnel)', url: `${info.tunnel.url.replace(/\/$/, '')}/ar-remote/${encodeURIComponent(info.studioId)}?key=${encodeURIComponent(info.key)}` });
      }
      urls.push({ label: 'Este computador (localhost)', url: `${location.origin}/ar-remote/${encodeURIComponent(info.studioId)}?key=${encodeURIComponent(info.key)}` });

      const { qrSvg } = await import('/js/studio/qr.js');
      if (typeof dialog !== 'function') return;
      dialog('Controle remoto · Cast AR (QR Code)', `
        <div style="display:grid;grid-template-columns:220px 1fr;gap:18px;align-items:center">
          <div id="cd-qr-box" style="background:#fff;padding:12px;border-radius:12px;width:220px;height:220px;display:flex;align-items:center;justify-content:center"></div>
          <div style="display:grid;gap:10px;min-width:0">
            <p style="margin:0;font-size:.88rem;color:#c7cbd6">Aponte a câmera do celular para controlar placar, templates, tracking, inclinação e corte ao vivo com retorno da tela.</p>
            <label style="display:grid;gap:5px;font-size:.8rem;color:#959cae">Rede / Endereço
              <select id="cd-qr-net">${urls.map((u, i) => `<option value="${i}">${u.label}</option>`).join('')}</select>
            </label>
            <div id="cd-qr-url" class="urlbox" style="font-size:.76rem"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="primary" id="cd-qr-copy">Copiar link</button>
              <a class="btn" id="cd-qr-open" target="_blank" rel="noopener">Abrir</a>
              <span id="cd-qr-status" class="chip">${remoteHasViewer ? 'Celular conectado' : 'Aguardando celular'}</span>
            </div>
          </div>
        </div>
      `);
      const renderQr = (idx) => {
        const u = urls[idx]?.url || urls[0].url;
        const box = document.getElementById('cd-qr-box');
        if (box) box.innerHTML = qrSvg(u);
        const svg = box?.querySelector('svg');
        if (svg) { svg.style.width = '100%'; svg.style.height = '100%'; }
        const urlEl = document.getElementById('cd-qr-url');
        if (urlEl) urlEl.textContent = u;
        const openEl = document.getElementById('cd-qr-open');
        if (openEl) openEl.href = u;
      };
      renderQr(0);
      document.getElementById('cd-qr-net').onchange = (e) => renderQr(Number(e.target.value));
      document.getElementById('cd-qr-copy').onclick = async () => {
        const u = document.getElementById('cd-qr-url')?.textContent || '';
        try { await navigator.clipboard.writeText(u); document.getElementById('cd-qr-copy').textContent = 'Copiado!'; } catch {}
      };
    } catch (e) {
      toast?.(`Não foi possível gerar o QR Code: ${e.message || e}`);
    }
  }

  async function openOutputLinkModal() {
    try {
      const info = await fetchRemoteInfo();
      const bases = [];
      for (const entry of (info.lan || [])) {
        const ip = typeof entry === 'string' ? entry : entry?.address;
        if (!ip) continue;
        const label = typeof entry === 'object' && entry?.name ? `Rede local · ${entry.name} (${ip})` : `Rede local (${ip})`;
        bases.push({ label, origin: `http://${ip}:${info.httpPort}` });
      }
      if (info.tunnel?.url) {
        bases.push({ label: 'Online (túnel público)', origin: info.tunnel.url.replace(/\/$/, '') });
      }
      bases.push({ label: 'Este computador (localhost)', origin: location.origin });

      const modes = [
        ['pgm', 'Composto (PGM completo)'],
        ['alpha', 'Transparente (OBS / vMix)'],
        ['chroma', 'Chroma Verde (#00b140)'],
        ['chroma-blue', 'Chroma Azul (#0047bb)'],
      ];
      const { qrSvg } = await import('/js/studio/qr.js');
      if (typeof dialog !== 'function') return;
      dialog('Saída de sinal · Link (Rede + Online)', `
        <div style="display:grid;grid-template-columns:200px 1fr;gap:18px;align-items:center">
          <div id="cd-out-qr" style="background:#fff;padding:10px;border-radius:12px;width:200px;height:200px;display:flex;align-items:center;justify-content:center"></div>
          <div style="display:grid;gap:10px;min-width:0">
            <p style="margin:0;font-size:.86rem;color:#c7cbd6">Use em OBS Browser Source, vMix, TVs ou navegadores dentro da rede ou pela internet (com túnel ativo no CastDeck). Duplo clique na página abre tela cheia.</p>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label style="display:grid;gap:4px;font-size:.78rem;color:#959cae">Rede / Alcance
                <select id="cd-out-net">${bases.map((b, i) => `<option value="${i}">${b.label}</option>`).join('')}</select>
              </label>
              <label style="display:grid;gap:4px;font-size:.78rem;color:#959cae">Formato da saída
                <select id="cd-out-mode">${modes.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
              </label>
            </div>
            ${!info.tunnel?.url ? '<p class="small" style="margin:0;color:#fbbf24">Para usar fora da rede (online), ative o túnel/link externo no CastDeck e reabra este modal.</p>' : ''}
            <div id="cd-out-url" class="urlbox" style="font-size:.75rem"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="primary" id="cd-out-copy">Copiar link</button>
              <a class="btn" id="cd-out-open" target="_blank" rel="noopener">Abrir</a>
              <span id="cd-out-status" class="chip">${outHasViewer || alphaHasViewer ? 'Receptor conectado' : 'Aguardando receptor'}</span>
            </div>
          </div>
        </div>
      `);
      const renderOut = () => {
        const bi = Number(document.getElementById('cd-out-net')?.value || 0);
        const md = document.getElementById('cd-out-mode')?.value || 'pgm';
        const u = `${bases[bi]?.origin || bases[0].origin}/ar-out/${encodeURIComponent(info.studioId)}?key=${encodeURIComponent(info.key)}&mode=${encodeURIComponent(md)}`;
        const box = document.getElementById('cd-out-qr');
        if (box) box.innerHTML = qrSvg(u);
        const svg = box?.querySelector('svg');
        if (svg) { svg.style.width = '100%'; svg.style.height = '100%'; }
        const urlEl = document.getElementById('cd-out-url');
        if (urlEl) urlEl.textContent = u;
        const openEl = document.getElementById('cd-out-open');
        if (openEl) openEl.href = u;
      };
      renderOut();
      document.getElementById('cd-out-net').onchange = renderOut;
      document.getElementById('cd-out-mode').onchange = renderOut;
      document.getElementById('cd-out-copy').onclick = async () => {
        const u = document.getElementById('cd-out-url')?.textContent || '';
        try { await navigator.clipboard.writeText(u); document.getElementById('cd-out-copy').textContent = 'Copiado!'; } catch {}
      };
    } catch (e) {
      toast?.(`Não foi possível gerar o link de saída: ${e.message || e}`);
    }
  }

  function buildRemoteSnapshot() {
    const st = window.__castArStudio;
    if (!st) return null;
    const p = st.project;
    const cards = (window.__castArCardOps?.list?.() || []).map((c, idx) => ({ idx, label: c.label }));
    const cur = cards[p?.cardIdx || 0];
    return {
      powered: !!st.powered,
      sport: p?.sport || 'futebol',
      sportLabel: st.getDef?.()?.label || '',
      isSoccer: ['futebol', 'futsal', 'fut7', 'areia'].includes(p?.sport),
      scene: st.which || 0,
      scenes: st.getScenes?.() || [],
      mode: st.mode || 'fixed',
      status: st.status || '',
      directPgm: !!cdAr?.state?.config?.directPgm,
      tally: cdAr?.getTally?.() || { onAir: false, preview: false },
      clock: p?.clock || 0,
      clockRunning: !!(document.getElementById('runTime')?.getAttribute('aria-label') || '').includes('Pausar'),
      period: p?.period || 1,
      periods: p?.periods || 1,
      pitchGoals: p?.pitchGoals !== false,
      pitchMode: p?.pitchMode || 'both',
      cardIdx: p?.cardIdx || 0,
      cardLabel: cur?.label || '',
      cards,
      teams: (p?.sides || []).map((s) => ({ name: s.name, short: s.short, color: s.color, score: s.score })),
      view: st.getTemplateSettings?.() || { size: 100, x: 0, y: 0, yaw: 0, tilt: 0 },
    };
  }

  function execRemoteCmd(msg) {
    const st = window.__castArStudio;
    const a = window.__castArActions;
    const c = msg?.cmd, args = msg?.args || {};
    if (c === 'pvw') a?.pvw?.();
    else if (c === 'cut') a?.cut?.();
    else if (c === 'auto') a?.auto?.();
    else if (c === 'exit') a?.exit?.();
    else if (c === 'toggleAir') st?.setPowered?.(!st.powered);
    else if (c === 'toggleOv') document.getElementById('cd-btn-ov')?.click();
    else if (c === 'setScene') st?.setScene?.(Number(args.idx));
    else if (c === 'switchCard') window.__castArCardOps?.switchTo?.(Number(args.idx));
    else if (c === 'setMode') st?.setMode?.(String(args.mode || 'fixed'), true);
    else if (c === 'lockFrame') document.getElementById('allPlane')?.click();
    else if (c === 'freeze') { const b = document.getElementById('freezePose'); if (b && !b.disabled) b.click(); }
    else if (c === 'toggleClock') document.getElementById('runTime')?.click();
    else if (c === 'resetClock') document.getElementById('rewind')?.click();
    else if (c === 'score') {
      const btn = document.querySelector(`[data-field="score${args.side}"][data-delta="${args.delta > 0 ? 1 : -1}"]`);
      btn?.click();
    } else if (c === 'period') {
      const btn = document.querySelector(`[data-field="period"][data-delta="${args.delta > 0 ? 1 : -1}"]`);
      btn?.click();
    } else if (c === 'setPitchGoals') {
      const chk = document.getElementById('pitchGoals');
      if (chk) { chk.checked = !!args.on; chk.dispatchEvent(new Event('change')); }
    } else if (c === 'setPitchMode') {
      document.querySelector(`[data-pmode="${args.mode}"]`)?.click();
    } else if (c === 'showPitchCrest') {
      document.getElementById('showPitchCrest')?.click();
    } else if (c === 'setTransform') {
      st?.setTransform?.(args);
    } else if (c === 'resetTransform') {
      st?.resetTemplateSettings?.();
    }
  }

  function encodeFastBinary(canvas, mime, quality) {
    // Em Chromium/Edge, canvas.toBlob() pode sofrer atraso de ~1s na fila do compositor/aba em segundo plano.
    // toDataURL() em canvas com willReadFrequently:true codifica em ~20ms (40x+ mais rápido) e envia binário puro.
    try {
      const dataUrl = canvas.toDataURL(mime, quality);
      const comma = dataUrl.indexOf(',');
      if (comma < 0) return null;
      const bin = atob(dataUrl.slice(comma + 1));
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }

  // Loop de push binário HD independente (sem JSON/base64 no wire, zero bloqueio com estado/comandos).
  async function pushBinaryOutput(mode) {
    const isAlpha = mode === 'alpha';
    if (isAlpha ? outAlphaPushing : outPgmPushing) return;
    if (!remoteInfo) return;
    const st = window.__castArStudio;
    if (!st) return;
    const src = isAlpha ? st.layer : st.out;
    if (!src) return;
    if (isAlpha) outAlphaPushing = true;
    else outPgmPushing = true;
    try {
      while (isAlpha ? alphaHasViewer : outHasViewer) {
        const curSt = window.__castArStudio;
        const curSrc = isAlpha ? curSt?.layer : curSt?.out;
        if (!remoteInfo || !curSrc) break;
        const t0 = performance.now();
        let bytes = null;
        if (isAlpha) {
          if (!alphaCv) { alphaCv = document.createElement('canvas'); alphaCv.width = 1280; alphaCv.height = 720; alphaCtx = alphaCv.getContext('2d', { alpha: true, willReadFrequently: true }); }
          alphaCtx.clearRect(0, 0, 1280, 720);
          alphaCtx.drawImage(curSrc, 0, 0, 1280, 720);
          bytes = encodeFastBinary(alphaCv, 'image/webp', 0.85);
        } else {
          if (!hdCv) { hdCv = document.createElement('canvas'); hdCv.width = 1280; hdCv.height = 720; hdCtx = hdCv.getContext('2d', { alpha: false, willReadFrequently: true }); }
          hdCtx.drawImage(curSrc, 0, 0, 1280, 720);
          bytes = encodeFastBinary(hdCv, 'image/jpeg', 0.88);
        }
        if (!bytes || !bytes.length) break;
        const r = await fetch(`/api/ar-out/${encodeURIComponent(remoteInfo.studioId)}/push?key=${encodeURIComponent(remoteInfo.key)}&mode=${mode}`, {
          method: 'POST',
          headers: { 'Content-Type': isAlpha ? 'image/webp' : 'image/jpeg' },
          body: bytes,
        });
        if (r.ok) {
          const d = await r.json();
          if (isAlpha) alphaHasViewer = !!d.hasViewer;
          else outHasViewer = !!d.hasViewer;
        } else {
          break;
        }
        // Pacing suave: em aba visível limita a ~60 FPS; em segundo plano não usa setTimeout
        // para não cair no throttle de 1 FPS do navegador.
        const dt = performance.now() - t0;
        const waitMs = Math.max(0, 16 - dt);
        if (!document.hidden && waitMs > 2) await new Promise((res) => setTimeout(res, waitMs));
      }
    } catch {} finally {
      if (isAlpha) outAlphaPushing = false;
      else outPgmPushing = false;
    }
  }

  function startRemoteSync() {
    if (remoteSyncTimer) return;
    fetchRemoteInfo().catch(() => {});
    const tick = async () => {
      try {
        if (!remoteInfo) await fetchRemoteInfo();
        const st = window.__castArStudio;
        if (!remoteInfo || !st) return;
        let frame = '';
        if (remoteHasViewer && st.out) {
          if (!frameCv) { frameCv = document.createElement('canvas'); frameCv.width = 640; frameCv.height = 360; frameCtx = frameCv.getContext('2d', { alpha: false }); }
          frameCtx.drawImage(st.out, 0, 0, 640, 360);
          frame = frameCv.toDataURL('image/jpeg', 0.78);
        }
        const r = await fetch(`/api/ar-remote/${encodeURIComponent(remoteInfo.studioId)}/push?key=${encodeURIComponent(remoteInfo.key)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: buildRemoteSnapshot(), frame }),
        });
        if (r.ok) {
          const d = await r.json();
          remoteHasViewer = !!d.hasViewer;
          outHasViewer = !!d.hasOutViewer;
          alphaHasViewer = !!d.hasAlphaViewer;
          if (outHasViewer) pushBinaryOutput('pgm');
          if (alphaHasViewer) pushBinaryOutput('alpha');
          const badge = document.getElementById('cd-qr-status');
          if (badge) badge.textContent = remoteHasViewer ? 'Celular conectado' : 'Aguardando celular';
          const obadge = document.getElementById('cd-out-status');
          if (obadge) obadge.textContent = (outHasViewer || alphaHasViewer) ? 'Receptor conectado (HD)' : 'Aguardando receptor';
          if (Array.isArray(d.cmds)) for (const cmd of d.cmds) execRemoteCmd(cmd);
        }
      } catch {}
      const fast = remoteHasViewer;
      remoteSyncTimer = setTimeout(wrappedTick, fast ? 200 : 700);
    };
    let remoteInFlight = false;
    const origTick = tick;
    const wrappedTick = async (fromWorker = false) => {
      if (remoteInFlight) return;
      remoteInFlight = true;
      if (fromWorker && remoteSyncTimer) { clearTimeout(remoteSyncTimer); remoteSyncTimer = 0; }
      try { await origTick(); } finally { remoteInFlight = false; }
    };
    window.__castArRemoteTick = () => wrappedTick(true);
    wrappedTick();
  }

  // Atalhos do operador (mesma lógica do CastDeck: T = AUTO). Espaço e 1–0 continuam no estúdio original.
  function bindShortcuts() {
    if (window.__cdKeysBound) return;
    window.__cdKeysBound = true;
    window.addEventListener('keydown', (e) => {
      if (document.getElementById('modal')?.open || document.getElementById('cd-tpl-dlg')?.open || document.getElementById('cd-wheel-dlg')?.open || document.getElementById('flueDesigner')?.open) return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable) return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const a = window.__castArActions;
      const k = e.key.toLowerCase();
      const inVirtual = !!window.CastArVirtualSet?.isActive?.();
      let hit = true;
      if (e.key === 'Enter') { if (e.target.tagName === 'BUTTON') return; a?.cut(); }
      else if (k === 't') a?.auto();
      else if (k === 'p') a?.pvw();
      else if (e.key === 'Backspace') a?.exit();
      else if (k === 'f' && !inVirtual) document.getElementById('allPlane')?.click();
      else if (k === 'c' && !inVirtual) { const b = document.getElementById('freezePose'); if (b && !b.disabled) b.click(); }
      else hit = false;
      if (hit) e.preventDefault();
    });
  }

  // Seletor de sinal sempre visível no dock de tracking: Demo ou qualquer câmera/cena/PGM do CastDeck em 1 clique.
  const LAST_INPUT_KEY = 'castar.lastInput';
  function injectDockSource() {
    if (dockSrcInjected) return;
    const tdTop = document.querySelector('.tracking-dock .td-top');
    const tdActs = document.querySelector('.tracking-dock .td-acts');
    if (!tdTop || document.getElementById('cd-dock-src')) return;
    dockSrcInjected = true;
    const box = document.createElement('div');
    box.className = 'td-src';
    box.innerHTML = `<label for="cd-dock-src">Sinal</label><select id="cd-dock-src" aria-label="Sinal de vídeo do Cast AR"></select>`;
    tdTop.insertBefore(box, tdActs || null);
    const keysSlot = document.getElementById('cd-keys-slot');
    const keys = document.createElement('p');
    keys.className = 'cd-keys';
    keys.innerHTML = 'Atalhos: <kbd>F</kbd> fixar quadro · <kbd>C</kbd> congelar · <kbd>Espaço</kbd> mostrar/ocultar · <kbd>1</kbd>–<kbd>0</kbd> cenas AR · <kbd>P</kbd> prévia · <kbd>↵</kbd> corte · <kbd>T</kbd> auto · <kbd>⌫</kbd> sair do ar';
    if (keysSlot) keysSlot.appendChild(keys);
    else document.querySelector('.tracking-dock')?.appendChild(keys);

    const sel = document.getElementById('cd-dock-src');
    const fill = () => {
      hostWin = getHostWin();
      cdAr = hostWin?.__castdeck?.castAr || null;
      const list = (cdAr?.listInputs?.() || []).filter((o) => o.id !== 'demo');
      const studio = window.__castArStudio;
      const cur = studio?.source === 'castdeck' ? cdInputId : 'demo';
      const groups = new Map();
      for (const o of list) {
        const g = o.group || 'CastDeck';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(o);
      }
      const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      if (list.length) {
        sel.innerHTML = [...groups.entries()].map(([g, items]) => `<optgroup label="${esc(g)}">${items.map((o) => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('')}</optgroup>`).join('');
        sel.value = [...sel.options].some((o) => o.value === cur) ? cur : (list[0]?.id || 'pgm');
      } else {
        sel.innerHTML = `<option value="demo">Demo offline (sem CastDeck)</option>`;
      }
      // Quando conectado ao CastDeck, oculta Órbita (simulação) e evita seletor duplicado na aba Vídeo.
      const orbitBtn = document.querySelector('#modes [data-mode="auto"]');
      if (orbitBtn) orbitBtn.hidden = !!cdAr;
      const dupWrap = document.getElementById('cd-src-wrap');
      if (dupWrap && cdAr) dupWrap.hidden = true;
    };
    const apply = (id, { save = true } = {}) => {
      const studio = window.__castArStudio;
      if (!studio) return;
      if (id === 'demo') {
        studio.setSource?.('demo');
      } else {
        cdInputId = id;
        studio.setSource?.('castdeck');
        cdAr?.setConfig?.({ inputId: id });
        const inner = document.getElementById('cd-src-sel');
        if (inner) inner.value = id;
        const lbl = document.getElementById('sourceLabel');
        const optText = [...sel.options].find((o) => o.value === id)?.textContent;
        if (lbl && optText) lbl.textContent = `CastDeck · ${optText}`;
      }
      if (save) { try { localStorage.setItem(LAST_INPUT_KEY, id); } catch {} }
    };
    sel.onchange = () => apply(sel.value);
    sel.onfocus = fill; // atualiza a lista quando o operador abre o seletor (câmeras novas aparecem)
    fill();
    // Padrão em operação real: puxar o PGM do CastDeck em modo Área (tracking planar já travado no quadro).
    // Se o operador escolheu outro sinal antes e ele ainda existe, restaura esse sinal.
    let saved = '';
    try { saved = localStorage.getItem(LAST_INPUT_KEY) || ''; } catch {}
    const has = (id) => [...sel.options].some((o) => o.value === id);
    const start = saved && saved !== 'demo' && has(saved) ? saved : has('pgm') ? 'pgm' : '';
    if (start) {
      sel.value = start;
      apply(start, { save: false });
      window.__castArStudio?.setMode?.('plane');
    }
    // Em operação real conectada ao CastDeck, tira o botão "Teste (Demo)" do fluxo principal da aba Vídeo e 3D.
    const demoTabBtn = document.querySelector('#src [data-src="demo"]');
    if (demoTabBtn && cdAr) demoTabBtn.hidden = true;
    window.__castArDockSrcFill = fill;
  }

  function injectCastDeckSource() {
    const srcTabs = document.getElementById('src');
    if (!srcTabs || srcTabs.querySelector('[data-src="castdeck"]')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.src = 'castdeck';
    btn.textContent = 'CastDeck';
    btn.title = 'Usar qualquer câmera, cena ou PGM do CastDeck como entrada de vídeo';
    srcTabs.appendChild(btn);

    const wrap = document.createElement('div');
    wrap.id = 'cd-src-wrap';
    wrap.className = 'cd-src-wrap';
    wrap.hidden = true;
    wrap.innerHTML = `<select id="cd-src-sel" aria-label="Fonte do CastDeck"></select><button type="button" id="cd-src-ref" title="Atualizar sinais do CastDeck" style="height:36px;padding:0 10px">↻</button>`;
    const camerasEl = document.getElementById('cameras');
    camerasEl?.parentNode?.insertBefore(wrap, camerasEl.nextSibling);

    const fillList = () => {
      const sel = document.getElementById('cd-src-sel');
      if (!sel) return;
      hostWin = getHostWin();
      cdAr = hostWin?.__castdeck?.castAr || null;
      const list = cdAr?.listInputs?.().filter((o) => o.id !== 'demo') || [{ id: 'pgm', label: 'Programa (PGM sem loop)' }];
      sel.innerHTML = list.map((o) => `<option value="${String(o.id).replace(/"/g, '&quot;')}"${o.id === cdInputId ? ' selected' : ''}>${String(o.label)}</option>`).join('');
      if (!list.some((o) => o.id === cdInputId)) cdInputId = list[0]?.id || 'pgm';
    };

    btn.onclick = () => {
      fillList();
      window.__castArStudio?.setSource?.('castdeck');
      wrap.hidden = false;
      cdAr?.setConfig?.({ inputId: cdInputId });
    };
    document.getElementById('cd-src-sel').onchange = (e) => {
      cdInputId = e.target.value;
      cdAr?.setConfig?.({ inputId: cdInputId });
      try { localStorage.setItem('castar.lastInput', cdInputId); } catch {}
      window.__castArDockSrcFill?.();
    };
    document.getElementById('cd-src-ref').onclick = () => {
      fillList();
      toast?.('Sinais do CastDeck atualizados.');
    };
    window.__castArOnSourceUI = (cur) => {
      wrap.hidden = cur !== 'castdeck' || !!(cdAr && document.getElementById('cd-dock-src'));
      if (cur === 'castdeck') fillList();
      window.__castArDockSrcFill?.();
    };
    fillList();
  }

  function injectExamplesLoader() {
    const aside = document.querySelector('aside.panel');
    if (!aside || document.getElementById('cd-examples-box')) return;
    const box = document.createElement('section');
    box.id = 'cd-examples-box';
    box.className = 'cd-examples-box';
    box.innerHTML = `
      <details>
        <summary>Exemplos CSV prontos (${EXAMPLES.length})</summary>
        <div class="cd-examples-row">
          <select id="cd-ex-sel" aria-label="Escolher exemplo CSV">
            ${EXAMPLES.map(([file, label]) => `<option value="${file}">${label}</option>`).join('')}
          </select>
          <button type="button" id="cd-ex-load" class="primary">Carregar</button>
        </div>
      </details>
    `;
    const videoPanel = document.getElementById('video');
    if (videoPanel) videoPanel.appendChild(box);
    else aside.appendChild(box);

    document.getElementById('cd-ex-load').onclick = async () => {
      const file = document.getElementById('cd-ex-sel')?.value;
      const meta = EXAMPLES.find((x) => x[0] === file);
      if (!meta) return;
      const st = window.__castArStudio;
      if (!st) return;
      try {
        const res = await fetch(`./exemplos/${file}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const csv = await res.text();
        if (st.project.sport !== meta[2]) {
          await st.setSport(meta[2]);
          await new Promise((r) => setTimeout(r, 250));
        }
        const n = st.applyCsv(csv, meta[3]);
        toast?.(`Exemplo "${meta[1]}" carregado (${n} atletas).`);
      } catch (e) {
        toast?.(`Falha ao carregar exemplo CSV: ${e.message || e}`);
      }
    };
  }

  function attachToHost() {
    hostWin = getHostWin();
    cdAr = hostWin?.__castdeck?.castAr || null;
    const studio = window.__castArStudio;
    if (!cdAr || !studio || typeof cdAr.attachExternalStudio !== 'function') return;
    if (bridgeAttached) return;
    bridgeAttached = true;
    cdAr.attachExternalStudio(window, {
      get outCanvas() { return studio.out; },
      get layerCanvas() { return studio.layer; },
      isAir: () => !!studio.powered,
      setAir: (on) => studio.setPowered(on),
      setScene: (i) => studio.setScene(i),
      setBack: (b) => studio.setBack(b),
      setColor: (hex) => studio.setColor(hex),
      setSport: (id) => studio.setSport(id),
      setMode: (m) => studio.setMode(m),
      getState: () => {
        const card = studio.getCardInfo?.() || (() => {
          try {
            const ops = window.__castArCardOps;
            const info = ops?.list?.();
            if (!info) return { cardLabel: '', cardIndex: -1, cardCount: 0 };
            if (Array.isArray(info)) {
              const idx = typeof ops?.getActive === 'function' ? ops.getActive() : 0;
              const item = info[idx];
              return {
                cardLabel: typeof item === 'string' ? item : (item?.label || item?.name || ''),
                cardIndex: idx,
                cardCount: info.length,
              };
            }
            const list = Array.isArray(info.list) ? info.list : Array.isArray(info.cards) ? info.cards : [];
            const cardIndex = Number.isInteger(info.active) ? info.active : Number.isInteger(info.index) ? info.index : -1;
            const activeItem = list[cardIndex];
            return {
              cardLabel: info.label || info.cardLabel || (typeof activeItem === 'string' ? activeItem : activeItem?.label || activeItem?.name || ''),
              cardIndex,
              cardCount: Number.isInteger(info.count) ? info.count : list.length,
            };
          } catch { return { cardLabel: '', cardIndex: -1, cardCount: 0 }; }
        })();
        return {
          air: !!studio.powered,
          sport: studio.project?.sport || 'futebol',
          scene: studio.which || 0,
          back: studio.back || 'stadium',
          source: studio.source || 'demo',
          mode: studio.mode || 'fixed',
          status: studio.status || 'LIVE',
          color: studio.project?.color || '#7c5cff',
          scenes: studio.getScenes(),
          sports: studio.getSports(),
          inputId: cdInputId,
          cardLabel: card.cardLabel || '',
          cardIndex: Number.isInteger(card.cardIndex) ? card.cardIndex : -1,
          cardCount: Number.isInteger(card.cardCount) ? card.cardCount : 0,
        };
      },
    });
    window.addEventListener('pagehide', () => {
      try { cdAr?.detachExternalStudio?.(window); } catch {}
    });
  }

  // Seletor visual inicial: ao abrir o Cast AR, nada pesado é carregado até o usuário escolher o modo.
  try {
    const _savedMode = localStorage.getItem('castar.startMode') || '';
    if (_savedMode !== 'sports') window.__cdModePending = true;
  } catch { window.__cdModePending = true; }

  function showModePickerOnce() {
    if (modeChosen || document.getElementById('cd-mode-picker')) return;
    let pref = '';
    try { pref = localStorage.getItem('castar.startMode') || ''; } catch {}
    if (pref === 'virtual') { modeChosen = true; window.__cdModePending = false; window.CastArVirtualSet?.toggle?.(true); return; }
    if (pref === 'sports') { modeChosen = true; window.__cdModePending = false; return; }
    window.__cdModePending = true;

    const ov = document.createElement('div');
    ov.id = 'cd-mode-picker';
    ov.style.cssText = 'position:fixed;inset:0;z-index:200;background:rgba(6,8,15,.84);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:24px';
    ov.innerHTML = `
      <div style="width:min(760px,96vw);background:#121521;border:1px solid #2f354a;border-radius:18px;padding:28px;box-shadow:0 28px 80px rgba(0,0,0,.65);display:grid;gap:20px">
        <div style="text-align:center">
          <h2 style="margin:0;font-size:1.5rem;color:#fff;justify-content:center">Escolha o modo do Cast <em style="color:#b8a3ff;font-style:normal">AR</em></h2>
          <p style="margin:6px 0 0;color:#959cae;font-size:.92rem">Você pode alternar entre os dois modos a qualquer momento pelo topo da janela.</p>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
          <button type="button" id="cd-pick-sports" style="height:auto;padding:20px;display:grid;gap:10px;text-align:left;border-radius:14px;border:1px solid rgba(0,209,255,.4);background:linear-gradient(155deg,#131b2c,#0d111d)">
            <img src="/ar-studio/arena.png" alt="" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:9px">
            <b style="font-size:1.05rem;color:#fff">AR · Esportes</b>
            <span style="font-size:.82rem;color:#9fb0c8;line-height:1.4;white-space:normal">Placar, escudo em perspectiva no gramado, 31 modalidades, multi-lutas e tracking planar.</span>
          </button>
          <button type="button" id="cd-pick-virtual" style="height:auto;padding:20px;display:grid;gap:10px;text-align:left;border-radius:14px;border:1px solid rgba(124,92,255,.5);background:linear-gradient(155deg,#1b1730,#0e0d18)">
            <img src="/ar-studio/virtual/sport-set.png" alt="" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:9px">
            <b style="font-size:1.05rem;color:#fff">Cenário Virtual 3D</b>
            <span style="font-size:.82rem;color:#b8b2d4;line-height:1.4;white-space:normal">8 estúdios prontos, recorte IA Longpipe sem tela verde, telão em tela cheia e fonte dedicada no PGM.</span>
          </button>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;font-size:.82rem;color:#959cae">
          <label style="display:inline-flex;align-items:center;gap:7px;cursor:pointer"><input type="checkbox" id="cd-pick-rem" style="width:16px;height:16px;accent-color:#7c5cff">Lembrar minha escolha</label>
          <span style="color:#6b7494">Dica: use as abas <b style="color:#c7cbd6">Esportes / Cenário Virtual</b> no topo para trocar.</span>
        </div>
      </div>
    `;
    document.body.appendChild(ov);
    const done = (mode) => {
      modeChosen = true;
      if (ov.querySelector('#cd-pick-rem')?.checked) {
        try { localStorage.setItem('castar.startMode', mode); } catch {}
      }
      ov.remove();
      window.__cdModePending = false;
      if (mode === 'virtual') window.CastArVirtualSet?.toggle?.(true);
      else window.__castArStartSports?.();
    };
    ov.querySelector('#cd-pick-sports').onclick = () => done('sports');
    ov.querySelector('#cd-pick-virtual').onclick = () => done('virtual');
  }

  window.__castArStudioReady = function () {
    if (!bridgeInitialized) {
      bridgeInitialized = true;
      injectHeaderControls();
      injectCastDeckSource();
      injectExamplesLoader();
      attachToHost();
      bindShortcuts();
      showModePickerOnce();
    } else {
      attachToHost();
    }
    if (!window.__cdModePending && !window.CastArVirtualSet?.isActive?.()) {
      injectDockSource();
    }
  };
  // Se o evento Ready já rodou ou falhar algum decode externo, injeta mesmo assim ao carregar o DOM.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      injectHeaderControls();
      injectCastDeckSource();
      injectExamplesLoader();
    });
  } else {
    injectHeaderControls();
    injectCastDeckSource();
    injectExamplesLoader();
  }
})();

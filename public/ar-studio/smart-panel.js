// SPDX-License-Identifier: AGPL-3.0-or-later
// Painel inteligente de conteúdo da cena/template ativo:
// carrega automaticamente só os controles necessários para o template selecionado
// (Cenas AR nativas, templates custom:* e overlays do Criador em CastArTemplates).
'use strict';

(function () {
  // Painel único completo por padrão: mantém TODOS os controles do jogo (Jogos, Placar e Tempo,
  // Elencos/Lances, Evento e Cor) sempre visíveis em Operação, somando os controles inteligentes
  // da cena/template selecionada no topo. "Foco na cena" é opcional.
  let showAllSections = true;
  let panelEl = null;
  let lastKey = '';

  // Mapa declarativo: quais seções de #match são relevantes para cada template
  const SECTION_MAP = {
    logo:       { cards: false, controls: false, cast: false, event: false, badge: '3D' },
    pitchCrest: { cards: false, controls: false, cast: false, event: false, badge: 'GRAMADO' },
    versus:     { cards: true,  controls: false, cast: false, event: true,  badge: 'CONFRONTO' },
    faceoff:    { cards: true,  controls: false, cast: true,  event: true,  badge: 'ENCARADA' },
    board:      { cards: true,  controls: true,  cast: false, event: true,  badge: 'PLACAR' },
    live:       { cards: true,  controls: true,  cast: false, event: false, badge: 'AO VIVO' },
    round:      { cards: true,  controls: true,  cast: false, event: true,  badge: 'TEMPO' },
    lower:      { cards: false, controls: false, cast: true,  event: false, badge: 'GC' },
    single:     { cards: false, controls: false, cast: true,  event: true,  badge: 'ATLETA' },
    profile:    { cards: false, controls: false, cast: true,  event: false, badge: 'CARTEL' },
    result:     { cards: true,  controls: true,  cast: false, event: true,  badge: 'FINAL' },
    gallery:    { cards: false, controls: false, cast: true,  event: true,  badge: 'ELENCO' },
    lineup:     { cards: false, controls: false, cast: true,  event: true,  badge: 'FORMAÇÃO' },
    tape:       { cards: true,  controls: false, cast: true,  event: true,  badge: 'DUELO' },
    tapeStats:  { cards: true,  controls: false, cast: true,  event: true,  badge: 'DADOS' },
    card:       { cards: true,  controls: false, cast: true,  event: true,  badge: 'CARD' },
    rank:       { cards: true,  controls: true,  cast: true,  event: true,  badge: 'RANKING' },
    leaders:    { cards: true,  controls: false, cast: true,  event: true,  badge: 'PÓDIO' },
  };

  function injectStyles() {
    if (document.getElementById('cd-smart-styles')) return;
    const st = document.createElement('style');
    st.id = 'cd-smart-styles';
    st.textContent = `
      #smartTplPanel{padding:7px 10px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,rgba(124,92,255,.08),rgba(10,12,19,.18));display:grid;gap:5px}
      #smartTplPanel[hidden]{display:none!important}
      .sp-head{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
      .sp-title-wrap{display:flex;align-items:center;gap:6px;min-width:0;flex:1}
      .sp-badge{font:800 9px/1 system-ui;letter-spacing:.06em;padding:3px 5px;border-radius:5px;background:rgba(0,209,255,.15);border:1px solid rgba(0,209,255,.35);color:#9eeeff;white-space:nowrap;flex:0 0 auto;min-width:54px;text-align:center}
      .sp-badge.ov{background:rgba(124,92,255,.22);border-color:rgba(124,92,255,.5);color:#e4ddff}
      .sp-title{font-size:.78rem;font-weight:700;color:#f5f6fa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
      .sp-more{height:22px;padding:0 7px;font-size:.67rem;font-weight:600;border-radius:5px;border:1px solid #303852;background:#141826;color:#aeb8d4;white-space:nowrap;flex:0 0 auto;min-width:78px;justify-content:center}
      .sp-more:hover{border-color:#00d1ff;color:#fff}
      .sp-more.on{border-color:#7c5cff;background:rgba(124,92,255,.22);color:#fff}
      .sp-body{display:grid;gap:5px}
      .sp-row{display:grid;grid-template-columns:1fr 1fr;gap:5px}
      .sp-fld{display:grid;gap:2px;font-size:.66rem;color:#98a2bd;min-width:0}
      .sp-fld input[type=text],.sp-fld select{height:26px;padding:0 7px;font-size:.74rem;border-radius:6px;border:1px solid #2f3854;background:#0a0d16;color:#fff;width:100%;min-width:0}
      .sp-fld input[type=text]:focus,.sp-fld select:focus{outline:none;border-color:#00d1ff}
      .sp-fld input[type=color]{height:26px;width:100%;border:1px solid #2f3854;border-radius:6px;background:#0a0d16;padding:2px;cursor:pointer}
      .sp-teams-pair{display:grid;grid-template-columns:1fr 1fr;gap:5px}
      .sp-team-grid{display:grid;grid-template-columns:minmax(0,1fr) 42px 26px;gap:3px;align-items:center}
      .sp-team-grid input[type=text]{height:25px;padding:0 5px;font-size:.72rem;border:1px solid #2f3854;background:#0a0d16;border-radius:5px;color:#fff;min-width:0}
      .sp-team-grid input[type=color]{height:25px;width:26px;border:1px solid #2f3854;border-radius:5px;background:#0a0d16;padding:1px;cursor:pointer}
      .sp-marks{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
      .sp-marks button{height:25px;padding:0 4px;font-size:.7rem;font-weight:700;border-radius:5px;border:1px solid #2e3752;background:#0b0f1a;color:#b8c2dc;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .sp-marks button.active{border-color:#00d1ff;background:rgba(0,209,255,.16);color:#fff}
      .sp-sl{display:grid;grid-template-columns:58px 1fr 38px;gap:6px;align-items:center;font-size:.7rem;color:#c7cbd6}
      .sp-sl output{font-family:Consolas,monospace;text-align:right;font-size:.69rem;color:#fff;min-width:34px}
      .sp-sl-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
      .sp-sl-mini{display:grid;gap:2px;min-width:0}
      .sp-sl-mini .sp-sl-top{display:flex;justify-content:space-between;align-items:center;font-size:.64rem;color:#98a2bd}
      .sp-sl-mini output{font-family:Consolas,monospace;font-size:.66rem;color:#fff}
      .sp-sl-mini input[type=range]{width:100%;height:14px;margin:0;accent-color:var(--lime)}
      .sp-logo-top{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:4px;align-items:end}
      .sp-logo-top button,.sp-logo-top label{height:26px;padding:0 8px;font-size:.7rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;border-radius:6px}
      @media(min-width:961px) and (max-height:780px){
        #smartTplPanel{padding:3px 9px;gap:2px}
        .sp-head{min-height:20px}
        .sp-body{gap:2px}
        .sp-fld{gap:1px;font-size:.6rem;line-height:1}
        .sp-fld input[type=text],.sp-fld select{height:21px;font-size:.69rem;padding:0 6px}
        .sp-fld input[type=color],.sp-team-grid input[type=text],.sp-team-grid input[type=color],.sp-marks button,.sp-act-row button,.sp-act-row label,.sp-logo-top button,.sp-logo-top label{height:20px;font-size:.67rem}
        .sp-sl-mini{gap:1px}
        .sp-sl-mini .sp-sl-top{font-size:.6rem;line-height:1}
        .sp-sl-mini input[type=range]{height:10px}
        .sp-chk-row{font-size:.66rem;gap:8px;line-height:1.1}
        .sp-xfm{padding-top:2px;gap:4px}
        .sp-xfm-dim button{height:19px;padding:0 6px;font-size:.65rem}
        .sp-xfm select,.sp-xfm-rst{height:21px!important;font-size:.66rem!important}
        .sp-more-txt>summary{padding:0;font-size:.65rem;line-height:1.15}
      }
      .sp-chk-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:.71rem;color:#c7cbd6}
      .sp-chk-row label{display:inline-flex;align-items:center;gap:4px;cursor:pointer}
      .sp-chk-row input{width:13px;height:13px;accent-color:var(--lime)}
      .sp-act-row{display:flex;gap:5px;flex-wrap:wrap}
      .sp-act-row button,.sp-act-row label{height:25px;padding:0 8px;font-size:.71rem;font-weight:700;flex:1;justify-content:center}
      .sp-sec-hidden{display:none!important}
      .sp-ov-box{padding:8px 9px;border-radius:8px;border:1px solid rgba(124,92,255,.42);background:rgba(124,92,255,.08);display:grid;gap:6px}
      .sp-ov-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:.72rem;font-weight:700;color:#e4ddff}
      .sp-ov-head button{height:22px;padding:0 7px;font-size:.69rem}
      .sp-token-row{display:flex;gap:4px;flex-wrap:wrap}
      .sp-token-chip{font:600 10px/1 system-ui;padding:3px 6px;border-radius:99px;background:rgba(0,209,255,.12);border:1px solid rgba(0,209,255,.28);color:#9eeeff}
      .sp-xfm{display:flex;align-items:center;gap:5px;padding-top:4px;border-top:1px solid rgba(48,56,82,.55);flex-wrap:nowrap}
      .sp-xfm-dim{display:inline-flex;background:#090c14;border:1px solid #2b334b;border-radius:5px;padding:2px;gap:2px;flex:none}
      .sp-xfm-dim button{height:21px;padding:0 7px;border:0;border-radius:4px;background:transparent;color:#98a2bd;font-size:.68rem;font-weight:800}
      .sp-xfm-dim [data-sp-dim="2d"].active{background:rgba(0,209,255,.22);color:#7eeeff;box-shadow:inset 0 0 0 1px rgba(0,209,255,.55)}
      .sp-xfm-dim [data-sp-dim="3d"].active{background:rgba(124,92,255,.32);color:#efe3ff;box-shadow:inset 0 0 0 1px rgba(167,139,250,.6)}
      .sp-xfm select{height:25px!important;font-size:.7rem!important;padding:0 18px 0 6px!important;flex:1 1 0;min-width:0}
      .sp-xfm-scale{font:700 .69rem/1 Consolas,monospace;color:#b8c2dc;white-space:nowrap;flex:none}
      .sp-xfm-rst{height:25px;padding:0 7px;font-size:.68rem;font-weight:600;border-radius:5px;flex:none;border-color:rgba(148,163,184,.35);background:rgba(148,163,184,.1);color:#e2e8f0}
      .sp-logo-top .btn{border-color:rgba(16,185,129,.55);background:rgba(16,185,129,.18);color:#a7f3d0}
      .sp-logo-top #sp-open-quad{border-color:rgba(0,209,255,.5);background:rgba(0,209,255,.14);color:#bae6fd}
      .sp-more-txt>summary{list-style:none;cursor:pointer;font-size:.7rem;font-weight:700;color:#8fa0c2;display:flex;align-items:center;justify-content:space-between;padding:2px 0;user-select:none}
      .sp-more-txt>summary::-webkit-details-marker{display:none}
      .sp-more-txt>summary::after{content:'▾';font-size:.7rem;opacity:.75;transition:transform .14s}
      .sp-more-txt[open]>summary::after{transform:rotate(180deg)}
      .sp-more-txt[open]>summary{color:#00d1ff;margin-bottom:4px}
      .sp-more-grid{display:grid;gap:5px}
    `;
    document.head.appendChild(st);
  }

  function ensurePanel() {
    if (panelEl) return panelEl;
    injectStyles();
    const match = document.getElementById('match');
    if (!match) return null;
    const el = document.createElement('section');
    el.id = 'smartTplPanel';
    const cardsBar = document.getElementById('cardsBar');
    match.insertBefore(el, cardsBar || match.firstChild);
    panelEl = el;
    return el;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function applySectionVisibility(kind) {
    const cfg = SECTION_MAP[kind] || { cards: true, controls: true, cast: true, event: true, badge: 'CENA' };
    const cardsBar = document.getElementById('cardsBar');
    const controls = document.getElementById('controls');
    const cast = document.getElementById('cast');
    const evInfo = document.querySelector('#match .eventInfo');
    if (cardsBar) cardsBar.classList.toggle('sp-sec-hidden', !showAllSections && !cfg.cards);
    if (controls) controls.classList.toggle('sp-sec-hidden', !showAllSections && !cfg.controls);
    if (cast) cast.classList.toggle('sp-sec-hidden', !showAllSections && !cfg.cast);
    if (evInfo) evInfo.classList.toggle('sp-sec-hidden', !showAllSections && !cfg.event);
    return cfg;
  }

  function getActiveOverlayTemplate() {
    const tpls = window.CastArTemplates;
    const id = tpls?.activeId?.();
    if (!id) return null;
    return tpls.list?.().find((x) => x.id === id) || tpls.allPresets?.().find((x) => x.id === id) || null;
  }

  function renderOverlayEditor(ov) {
    if (!ov || !Array.isArray(ov.layers)) return '';
    const textLayers = ov.layers.map((l, i) => ({ l, i })).filter(({ l }) => l.type === 'text' && !l.hidden);
    const hasPhoto = ov.layers.some((l) => l.type === 'photo' && !l.hidden);
    const hasLogo = ov.layers.some((l) => l.type === 'logo' && !l.hidden);
    const tokens = new Set();
    for (const { l } of textLayers) {
      const m = String(l.text || '').match(/\{\{\s*([A-Za-z0-9]+)\s*\}\}/g) || [];
      for (const tok of m) tokens.add(tok.replace(/[{}\s]/g, ''));
    }
    const q = (id) => esc(id);
    const rows = textLayers.slice(0, 6).map(({ l, i }) => {
      const isBound = /\{\{/.test(String(l.text || ''));
      if (isBound) return '';
      return `<label class="sp-fld">${esc(l.label || 'Texto')}<input type="text" data-ov-txt="${i}" value="${q(l.text)}" maxlength="120"></label>`;
    }).filter(Boolean).join('');

    const boundHints = [...tokens].map((t) => `<span class="sp-token-chip">${esc(t)}</span>`).join('');
    return `
      <div class="sp-ov-box">
        <div class="sp-ov-head">
          <span>Overlay no ar: ${esc(ov.name)}</span>
          <button type="button" class="danger-subtle" id="sp-ov-clear">■ Tirar</button>
        </div>
        ${rows || ''}
        ${boundHints ? `<div class="sp-token-row" title="Campos ligados automaticamente ao placar/atletas">${boundHints}</div>` : ''}
        <div class="sp-act-row">
          ${hasPhoto ? `<button type="button" id="sp-ov-ath">Trocar atleta</button>` : ''}
          ${hasLogo ? `<button type="button" id="sp-ov-logo">Trocar logo</button>` : ''}
          <button type="button" id="sp-ov-edit">Abrir no Criador</button>
        </div>
      </div>
    `;
  }

  function stxtVal(kind, field) {
    return (typeof project !== 'undefined' && project?.sceneTexts?.[kind]?.[field]) || '';
  }

  function renderNativeControls(kind, p) {
    const rank = typeof isRank === 'function' && isRank();
    const fight = typeof isFight === 'function' && isFight();
    const soccer = typeof isSoccer === 'function' && isSoccer(p.sport);
    const ath = typeof selected === 'function' ? selected() : p.sides?.[p.side || 0]?.list?.[0];
    const d = typeof def === 'function' ? def() : { label: '', period: 'Tempo', stats: [] };

    // Campos do campeonato (sempre editáveis no painel único!)
    const eventRow = `
      <div class="sp-row">
        <label class="sp-fld">Campeonato / Evento<input type="text" data-sp-ev="event" value="${esc(p.event)}" maxlength="48"></label>
        <label class="sp-fld">${fight ? 'Categoria / Peso' : 'Fase / Subtítulo'}<input type="text" data-sp-ev="subtitle" value="${esc(p.subtitle)}" maxlength="48"></label>
      </div>
    `;

    const teamsRow = !rank ? `<div class="sp-teams-pair">${[0, 1].map((k) => `
      <div class="sp-team-grid">
        <input type="text" data-sp-tname="${k}" value="${esc(p.sides[k].name)}" maxlength="40" aria-label="Nome time ${k + 1}">
        <input type="text" data-sp-tshort="${k}" value="${esc(p.sides[k].short)}" maxlength="7" aria-label="Sigla ${k + 1}" style="text-align:center">
        <input type="color" data-sp-tcol="${k}" value="${esc(p.sides[k].color)}" aria-label="Cor ${k + 1}">
      </div>
    `).join('')}</div>` : '';

    const moreWrap = (inner) => inner ? `
      <details class="sp-more-txt">
        <summary>Editar todos os textos deste template</summary>
        <div class="sp-more-grid">${inner}</div>
      </details>
    ` : '';

    if (kind === 'logo') {
      const names = ['Evento', fight ? 'Vermelho' : 'Mandante', fight ? 'Azul' : 'Visitante', 'Patrocínio'];
      return `
        ${eventRow}
        <div class="sp-logo-top">
          <label class="sp-fld">Patrocinador<input type="text" data-sp-ev="sponsor" value="${esc(p.sponsor)}" maxlength="36"></label>
          <label class="btn">Subir PNG<input type="file" id="sp-logo-up" accept="image/png,image/webp,image/jpeg" hidden></label>
          <button type="button" id="sp-open-quad">4 cantos</button>
        </div>
        <div class="sp-marks">
          ${names.map((n, i) => `<button type="button" data-sp-logo="${i}" class="${p.logo === i ? 'active' : ''}">${esc(n)}</button>`).join('')}
        </div>
        <div class="sp-sl-grid">
          <label class="sp-sl-mini"><span class="sp-sl-top"><span>Tamanho</span><output>${p.logoSize}%</output></span><input type="range" min="45" max="130" value="${p.logoSize}" data-sp-rng="logoSize"></label>
          <label class="sp-sl-mini"><span class="sp-sl-top"><span>Ângulo</span><output>${p.angle}°</output></span><input type="range" min="-65" max="65" value="${p.angle}" data-sp-rng="angle"></label>
          <label class="sp-sl-mini"><span class="sp-sl-top"><span>Espessura</span><output>${p.depth}</output></span><input type="range" min="0" max="80" value="${p.depth}" data-sp-rng="depth"></label>
        </div>
        <div class="sp-chk-row">
          <label><input type="checkbox" data-sp-chk="motion" ${p.motion ? 'checked' : ''}>Giro animado</label>
          <label><input type="checkbox" data-sp-chk="bug" ${p.bug ? 'checked' : ''}>Marca no canto</label>
        </div>
        ${moreWrap(teamsRow)}
      `;
    }

    if (kind === 'pitchCrest') {
      return `
        ${eventRow}
        ${teamsRow}
        <div class="sp-marks" style="grid-template-columns:repeat(3,1fr)">
          <button type="button" data-sp-pmode="both" class="${(p.pitchMode || 'both') === 'both' ? 'active' : ''}">Ambos</button>
          <button type="button" data-sp-pmode="home" class="${p.pitchMode === 'home' ? 'active' : ''}">${esc(p.sides[0]?.short || 'A')}</button>
          <button type="button" data-sp-pmode="away" class="${p.pitchMode === 'away' ? 'active' : ''}">${esc(p.sides[1]?.short || 'B')}</button>
        </div>
        <div class="sp-chk-row">
          <label><input type="checkbox" id="sp-pitch-goals" ${p.pitchGoals !== false ? 'checked' : ''}>Mostrar gols</label>
        </div>
      `;
    }

    if (kind === 'versus' || kind === 'faceoff') {
      return `
        ${eventRow}
        ${teamsRow}
        ${moreWrap(`
          <div class="sp-row">
            <label class="sp-fld">Título nesta cena<input type="text" data-sp-st="${kind}.title" value="${esc(stxtVal(kind, 'title'))}" placeholder="${esc(p.event)}" maxlength="48"></label>
            <label class="sp-fld">Subtítulo nesta cena<input type="text" data-sp-st="${kind}.sub" value="${esc(stxtVal(kind, 'sub'))}" placeholder="${esc(p.subtitle)}" maxlength="48"></label>
          </div>
          <div class="sp-row">
            <label class="sp-fld">Símbolo central<input type="text" data-sp-st="${kind}.vs" value="${esc(stxtVal(kind, 'vs'))}" placeholder="VS" maxlength="10"></label>
            ${kind === 'faceoff' ? `<label class="sp-fld">Etiqueta central<input type="text" data-sp-st="faceoff.tag" value="${esc(stxtVal('faceoff', 'tag'))}" placeholder="${esc(d.label)}" maxlength="28"></label>` : `<span></span>`}
          </div>
        `)}
      `;
    }

    if (kind === 'lower') {
      return `
        ${eventRow}
        <div class="sp-row">
          <label class="sp-fld">Nome no GC<input type="text" data-sp-ath="name" value="${esc(ath?.name || '')}" maxlength="36"></label>
          <label class="sp-fld">Selo / Etiqueta<input type="text" data-sp-st="lower.badge" value="${esc(stxtVal('lower', 'badge'))}" placeholder="Automático do lance" maxlength="28"></label>
        </div>
        ${moreWrap(`
          <div class="sp-row">
            <label class="sp-fld">Cargo / Posição<input type="text" data-sp-ath="role" value="${esc(ath?.role || '')}" maxlength="36"></label>
            <label class="sp-fld">Texto linha 1 (custom)<input type="text" data-sp-st="lower.title" value="${esc(stxtVal('lower', 'title'))}" placeholder="Automático" maxlength="48"></label>
          </div>
          <label class="sp-fld">Texto linha 2 (custom)<input type="text" data-sp-st="lower.sub" value="${esc(stxtVal('lower', 'sub'))}" placeholder="Automático" maxlength="64"></label>
        `)}
      `;
    }

    if (kind === 'single' || kind === 'profile') {
      const sLabels = kind === 'profile' ? ['Vitórias', 'Derrotas', 'Empates'] : (d.stats || ['Dado 1', 'Dado 2', 'Dado 3']);
      return `
        ${eventRow}
        <div class="sp-row">
          <label class="sp-fld">Nome do atleta<input type="text" data-sp-ath="name" value="${esc(ath?.name || '')}" maxlength="36"></label>
          <label class="sp-fld">Título da ficha<input type="text" data-sp-st="${kind}.title" value="${esc(stxtVal(kind, 'title'))}" placeholder="${kind === 'profile' ? 'Cartel profissional' : esc(p.event)}" maxlength="48"></label>
        </div>
        ${moreWrap(`
          <div class="sp-row" style="grid-template-columns:repeat(3,1fr)">
            ${sLabels.slice(0, 3).map((lb, idx) => `<label class="sp-fld">${esc(lb)}<input type="text" data-sp-ath="${kind === 'profile' ? 'record' : 'stat' + idx}" value="${esc(kind === 'profile' ? (idx === 0 ? ath?.record || '' : '') : (ath?.stats?.[idx] || ''))}" ${kind === 'profile' && idx > 0 ? 'disabled' : ''} maxlength="18"></label>`).join('')}
          </div>
        `)}
      `;
    }

    if (kind === 'result') {
      return `
        ${eventRow}
        <div class="sp-row">
          <label class="sp-fld">Texto do resultado<input type="text" data-sp-ev="result" value="${esc(p.result)}" maxlength="48"></label>
          ${!rank ? `<label class="sp-fld">Vencedor<select id="sp-winner"><option value="0" ${p.winner === 0 ? 'selected' : ''}>${esc(p.sides[0]?.name || 'A')}</option><option value="1" ${p.winner === 1 ? 'selected' : ''}>${esc(p.sides[1]?.name || 'B')}</option></select></label>` : ''}
        </div>
        ${moreWrap(`
          <div class="sp-row">
            <label class="sp-fld">Selo vencedor<input type="text" data-sp-st="result.badge" value="${esc(stxtVal('result', 'badge'))}" placeholder="Vencedor" maxlength="24"></label>
            <label class="sp-fld">Rodapé<input type="text" data-sp-st="result.footer" value="${esc(stxtVal('result', 'footer'))}" placeholder="${esc(d.label)}" maxlength="36"></label>
          </div>
        `)}
      `;
    }

    if (kind === 'board' || kind === 'live' || kind === 'round') {
      return `
        ${eventRow}
        ${moreWrap(`
          ${teamsRow}
          <div class="sp-row">
            <label class="sp-fld">Etapa / Período<input type="text" data-sp-st="${kind}.phase" value="${esc(stxtVal(kind, 'phase'))}" placeholder="Auto (ex: 1º Tempo)" maxlength="28"></label>
            <label class="sp-fld">${kind === 'board' ? 'Título nesta cena' : 'Subtítulo nesta cena'}<input type="text" data-sp-st="${kind}.${kind === 'board' ? 'title' : 'sub'}" value="${esc(stxtVal(kind, kind === 'board' ? 'title' : 'sub'))}" placeholder="${kind === 'board' ? esc(p.event) : esc(p.subtitle)}" maxlength="48"></label>
          </div>
          ${kind === 'round' ? `<div class="sp-row"><label class="sp-fld">Rótulo período<input type="text" data-sp-st="round.periodLbl" value="${esc(stxtVal('round', 'periodLbl'))}" placeholder="${esc(d.period)}" maxlength="24"></label><label class="sp-fld">Total<input type="text" data-sp-st="round.ofLbl" value="${esc(stxtVal('round', 'ofLbl'))}" placeholder="DE ${p.periods}" maxlength="24"></label></div>` : ''}
        `)}
      `;
    }

    if (kind === 'gallery' || kind === 'lineup' || kind === 'card' || kind === 'rank' || kind === 'leaders' || kind === 'tape' || kind === 'tapeStats') {
      const defT = kind === 'card' ? 'Card de lutas' : kind === 'tape' || kind === 'tapeStats' ? (fight ? 'Frente a frente' : p.event) : (p.sides?.[p.side]?.name || p.event);
      return `
        ${eventRow}
        ${moreWrap(`
          ${teamsRow}
          <div class="sp-row">
            <label class="sp-fld">Título do topo<input type="text" data-sp-st="${kind}.title" value="${esc(stxtVal(kind, 'title'))}" placeholder="${esc(defT)}" maxlength="48"></label>
            <label class="sp-fld">Subtítulo do topo<input type="text" data-sp-st="${kind}.sub" value="${esc(stxtVal(kind, 'sub'))}" placeholder="Auto" maxlength="48"></label>
          </div>
          ${(kind === 'tape' || kind === 'tapeStats') ? `<label class="sp-fld">Rodapé<input type="text" data-sp-st="${kind}.footer" value="${esc(stxtVal(kind, 'footer'))}" placeholder="Auto" maxlength="64"></label>` : ''}
        `)}
      `;
    }

    // custom:* ou fallback
    if (String(kind).startsWith('custom:')) {
      const cid = String(kind).slice(7);
      const tpl = (p.customTemplates || []).find((x) => x.id === cid);
      const txts = (tpl?.layers || []).filter((l) => l.type === 'text' && !/\{\{/.test(String(l.text || ''))).slice(0, 5);
      return `
        ${eventRow}
        ${txts.length
          ? txts.map((l, idx) => `<label class="sp-fld">${esc(l.label || `Texto ${idx + 1}`)}<input type="text" data-ctpl-id="${esc(cid)}" data-ctpl-txt="${idx}" value="${esc(l.text || '')}" maxlength="120"></label>`).join('')
          : ''}
      `;
    }

    return eventRow;
  }

  function render() {
    if (typeof project === 'undefined' || !project) return;
    const el = ensurePanel();
    if (!el) return;
    const kind = typeof artKind !== 'undefined' ? artKind : '';
    const sceneEntry = typeof vers === 'function' ? vers()?.[which] : null;
    const sceneTitle = sceneEntry?.[1] || 'Cena';
    const ov = getActiveOverlayTemplate();
    const cfg = applySectionVisibility(kind);

    const ts = window.__castArStudio?.getTemplateSettings?.(kind) || { size: 100, x: 0, y: 0, yaw: 0, tilt: 0, anchor: 'auto', renderMode: typeof defaultDimFor === 'function' ? defaultDimFor(kind) : '2d' };
    const isCustom = !!window.__castArStudio?.hasCustomTemplateSettings?.(kind);
    const sig = `${project.sport}|${kind}|${project.cardIdx}|${ov?.id || ''}|${showAllSections ? 1 : 0}|${ts.renderMode}|${ts.anchor}|${isCustom ? 1 : 0}`;
    const focused = el.contains(document.activeElement);
    if (focused && sig === lastKey) return;
    lastKey = sig;

    const nativeHtml = renderNativeControls(kind, project);
    const ovHtml = renderOverlayEditor(ov);
    const ANCHOR_OPTS = [['auto','Âncora: Auto'],['cc','Âncora: Centro'],['tl','Topo-Esq'],['tc','Topo'],['tr','Topo-Dir'],['bl','Base-Esq'],['bc','Base'],['br','Base-Dir']];
    const xfmBar = `
      <div class="sp-xfm" aria-label="Ajuste individual deste template">
        <div class="sp-xfm-dim" title="Modo 2D (reto, sem tracking) ou 3D (com profundidade e giro)">
          <button type="button" data-sp-dim="2d" class="${ts.renderMode === '2d' ? 'active' : ''}" title="Reto na tela (não segue o tracking e não inclina)">2D</button>
          <button type="button" data-sp-dim="3d" class="${ts.renderMode === '3d' ? 'active' : ''}" title="Em 3D (permite girar, inclinar e acompanhar o tracking)">3D</button>
        </div>
        <select id="sp-anchor" aria-label="Ponto âncora deste template" title="Ponto âncora de escala e rotação deste template">
          ${ANCHOR_OPTS.map(([v, l]) => `<option value="${v}"${ts.anchor === v ? ' selected' : ''}>${l}</option>`).join('')}
        </select>
        <span class="sp-xfm-scale" id="sp-xfm-info" title="Escala e posição salvas só neste template">${ts.size}%${isCustom ? ' •' : ''}</span>
        <button type="button" class="sp-xfm-rst quiet" id="sp-xfm-reset" title="Restaurar escala, posição, 2D/3D e rotação apenas deste template">↺ Padrão</button>
      </div>
    `;
    el.innerHTML = `
      <div class="sp-head">
        <div class="sp-title-wrap">
          <span class="sp-badge${ov ? ' ov' : ''}">${esc(ov ? 'OVERLAY' : cfg.badge)}</span>
          <span class="sp-title" title="${esc(sceneTitle)}">${esc(sceneTitle)}</span>
        </div>
        <button type="button" class="sp-more${!showAllSections ? ' on' : ''}" id="sp-toggle-all" title="Ocultar ou mostrar as outras seções do jogo">${showAllSections ? 'Foco na cena' : 'Painel completo'}</button>
      </div>
      ${(ovHtml || nativeHtml) ? `<div class="sp-body">${ovHtml}${nativeHtml}${xfmBar}</div>` : `<div class="sp-body">${xfmBar}</div>`}
    `;

    el.querySelectorAll('[data-sp-dim]').forEach((b) => {
      b.onclick = () => {
        window.SportsFX?.setRenderMode?.(b.dataset.spDim, true);
        lastKey = '';
        render();
      };
    });
    const ancSel = el.querySelector('#sp-anchor');
    if (ancSel) ancSel.onchange = (e) => {
      window.__castArStudio?.saveTemplateSetting?.({ anchor: e.target.value });
      if (typeof view === 'object' && view) view.anchor = e.target.value;
      lastKey = '';
      render();
    };
    el.querySelector('#sp-xfm-reset')?.addEventListener('click', () => {
      window.__castArStudio?.resetTemplateSettings?.(kind);
      window.toast?.(`Ajustes de "${sceneTitle}" restaurados.`);
    });

    el.querySelector('#sp-toggle-all').onclick = () => {
      showAllSections = !showAllSections;
      lastKey = '';
      render();
    };

    // Bind Logo 3D
    el.querySelectorAll('[data-sp-logo]').forEach((b) => {
      b.onclick = () => {
        project.logo = Number(b.dataset.spLogo);
        if (typeof showMarks === 'function') showMarks();
        invalidate();
        lastKey = '';
        render();
      };
    });
    el.querySelectorAll('[data-sp-rng]').forEach((r) => {
      r.oninput = () => {
        const k = r.dataset.spRng;
        project[k] = Number(r.value);
        const suf = k === 'angle' ? '°' : k === 'logoSize' ? '%' : '';
        const out = r.closest('.sp-sl-mini, .sp-sl')?.querySelector('output');
        if (out) out.textContent = r.value + suf;
        const orig = document.getElementById(k);
        if (orig) { orig.value = r.value; if (typeof updateSlider === 'function') updateSlider(orig); if (orig.nextSibling) orig.nextSibling.textContent = r.value + suf; }
        if (typeof rebuild === 'function') rebuild();
      };
      r.onchange = () => invalidate();
    });
    el.querySelectorAll('[data-sp-chk]').forEach((c) => {
      c.onchange = () => {
        const k = c.dataset.spChk;
        project[k] = c.checked;
        const orig = document.getElementById(k);
        if (orig) orig.checked = c.checked;
        invalidate();
      };
    });
    const up = el.querySelector('#sp-logo-up');
    if (up) up.onchange = async (e) => {
      const f = e.target.files?.[0]; if (!f) return; e.target.value = '';
      try {
        const data = await readAsset(f, true);
        project.marks[project.logo] = data;
        invalidate(true);
        window.toast?.('Logo atualizada!');
      } catch (err) { window.toast?.(err.message || 'Erro ao carregar logo.'); }
    };
    const q4 = el.querySelector('#sp-open-quad');
    if (q4) q4.onclick = () => {
      const dock = document.querySelector('.tracking-dock');
      if (dock?.classList.contains('is-collapsed')) document.getElementById('cd-td-more')?.click();
      document.getElementById('quad')?.click();
    };

    // Bind Escudo no gramado
    el.querySelectorAll('[data-sp-pmode]').forEach((b) => {
      b.onclick = () => { project.pitchMode = b.dataset.spPmode; lastKey = ''; render(); if (typeof showCast === 'function') showCast(); invalidate(); };
    });
    const pg = el.querySelector('#sp-pitch-goals');
    if (pg) pg.onchange = () => { project.pitchGoals = pg.checked; if (typeof showCast === 'function') showCast(); invalidate(); };

    // Bind Evento / Fase / Patrocínio / Resultado
    el.querySelectorAll('[data-sp-ev]').forEach((inp) => {
      inp.oninput = () => {
        const key = inp.dataset.spEv;
        project[key] = inp.value;
        if (key === 'event') uiText('evName', project.event);
        if (key === 'subtitle') uiText('subName', project.subtitle);
        invalidate(key === 'event' || key === 'sponsor');
      };
    });
    // Bind Scene-specific overrides (project.sceneTexts[kind][field])
    el.querySelectorAll('[data-sp-st]').forEach((inp) => {
      inp.oninput = () => {
        const [k, f] = String(inp.dataset.spSt || '').split('.');
        if (!k || !f) return;
        if (!project.sceneTexts || typeof project.sceneTexts !== 'object') project.sceneTexts = {};
        if (!project.sceneTexts[k] || typeof project.sceneTexts[k] !== 'object') project.sceneTexts[k] = {};
        project.sceneTexts[k][f] = inp.value;
        invalidate(false);
      };
    });
    // Bind Active Athlete inline fields (Nome / Cargo / Cartel / Stats)
    el.querySelectorAll('[data-sp-ath]').forEach((inp) => {
      inp.oninput = () => {
        const k = project.side || 0;
        const ath = project.sides?.[k]?.list?.[project.sides[k].active];
        if (!ath) return;
        const f = inp.dataset.spAth;
        if (f.startsWith('stat')) ath.stats[Number(f.slice(4))] = inp.value;
        else ath[f] = inp.value;
        if (typeof showCast === 'function') showCast();
        invalidate(false);
      };
    });
    el.querySelectorAll('[data-sp-tname]').forEach((inp) => {
      inp.oninput = () => {
        project.sides[Number(inp.dataset.spTname)].name = inp.value;
        if (typeof showCast === 'function') showCast();
        invalidate(false);
      };
    });
    el.querySelectorAll('[data-sp-tshort]').forEach((inp) => {
      inp.oninput = () => {
        project.sides[Number(inp.dataset.spTshort)].short = inp.value.toUpperCase();
        if (typeof showControls === 'function') showControls();
        if (typeof showCast === 'function') showCast();
        if (typeof showCards === 'function') showCards();
        invalidate(true);
      };
    });
    el.querySelectorAll('[data-sp-tcol]').forEach((inp) => {
      inp.oninput = () => {
        project.sides[Number(inp.dataset.spTcol)].color = inp.value;
        if (typeof showControls === 'function') showControls();
        if (typeof showCast === 'function') showCast();
        invalidate(true);
      };
    });

    const sideSel = el.querySelector('#sp-side-sel');
    if (sideSel) sideSel.onchange = () => { project.side = Number(sideSel.value); if (typeof showCast === 'function') showCast(); invalidate(); };
    const incSel = el.querySelector('#sp-incident');
    if (incSel) incSel.onchange = () => { project.incident = Number(incSel.value); if (typeof showCast === 'function') showCast(); invalidate(); };
    const winSel = el.querySelector('#sp-winner');
    if (winSel) winSel.onchange = () => { project.winner = Number(winSel.value); invalidate(); };
    const schSel = el.querySelector('#sp-scheme');
    if (schSel) schSel.onchange = () => { project.formation = schSel.value; if (typeof showCast === 'function') showCast(); invalidate(); };
    const edRos = el.querySelector('#sp-edit-roster');
    if (edRos) edRos.onclick = () => { if (typeof rosterEditor === 'function') rosterEditor(project.side); };

    // Bind Custom:* static text inputs
    el.querySelectorAll('[data-ctpl-id]').forEach((inp) => {
      inp.oninput = () => {
        const cid = inp.dataset.ctplId;
        const tpl = (project.customTemplates || []).find((x) => x.id === cid);
        if (!tpl) return;
        const statics = (tpl.layers || []).filter((l) => l.type === 'text' && !/\{\{/.test(String(l.text || '')));
        const target = statics[Number(inp.dataset.ctplTxt)];
        if (target) { target.text = inp.value; rebuild(); saveSoon(); }
      };
    });

    // Bind Overlay do Criador (CastArTemplates)
    const ovClr = el.querySelector('#sp-ov-clear');
    if (ovClr) ovClr.onclick = () => window.CastArTemplates?.clear?.();
    const ovEdit = el.querySelector('#sp-ov-edit');
    if (ovEdit && ov) ovEdit.onclick = () => {
      const copy = structuredClone(ov);
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(copy.id || '')) {
        copy.id = window.Designer?.starter?.()?.id || copy.id;
      }
      window.Designer?.open?.(copy);
    };
    const ovAth = el.querySelector('#sp-ov-ath');
    if (ovAth) ovAth.onclick = () => { if (typeof rosterEditor === 'function') rosterEditor(project.side); };
    const ovLogo = el.querySelector('#sp-ov-logo');
    if (ovLogo) ovLogo.onclick = () => { if (typeof tabTo === 'function') tabTo('brands'); };
    el.querySelectorAll('[data-ov-txt]').forEach((inp) => {
      inp.oninput = () => {
        if (!ov) return;
        const idx = Number(inp.dataset.ovTxt);
        if (ov.layers[idx]) ov.layers[idx].text = inp.value;
      };
      inp.onchange = () => {
        if (!ov || !String(ov.id || '').includes(':')) {
          if (ov && window.saveUserTemplate) window.saveUserTemplate(ov).catch(() => {});
        }
      };
    });
  }

  window.__cdRenderSmartPanel = render;
  window.addEventListener('cd-ar-overlay-change', () => { lastKey = ''; render(); });
  window.addEventListener('DOMContentLoaded', () => setTimeout(render, 250));
})();

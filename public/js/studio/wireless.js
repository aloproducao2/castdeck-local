// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Painéis de controle das entradas sem fio nativas: AirPlay (iPhone/iPad/Mac) e Android Miracast.

const POLL_MS = 1500;

const SVG_AIRPLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/><polygon points="12 15 17 21 7 21 12 15"/></svg>';
const SVG_MIRACAST = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 10a5 5 0 0 1 5-5"/><path d="M7 13a8 8 0 0 1 8-8"/></svg>';

function ensureStyles() {
  if (document.getElementById('cd-wireless-css')) return;
  const st = document.createElement('style');
  st.id = 'cd-wireless-css';
  st.textContent = `
    .modal:has(.wl-modal) { width: min(640px, calc(100vw - 24px)) !important; max-height: min(90dvh, 880px); overflow-y: auto; }
    .wl-modal { width: 100%; max-width: 100%; box-sizing: border-box; }
    .wl-head { display:flex; align-items:flex-start; gap:12px; margin-bottom:14px; }
    .wl-ico { width:38px; height:38px; border-radius:10px; display:grid; place-items:center; flex:none;
      background: var(--accent-soft, hsl(252 96% 67% / .16)); color: var(--accent-text, #c4b5fd);
      border: 1px solid var(--line); }
    .wl-head h3 { margin:0 0 2px; font-size:17px; }
    .wl-head .sub { margin:0; font-size:12.5px; color:var(--text-2); }
    .wl-card { background: var(--bg-2); border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin-bottom:12px; }
    .wl-form { display:grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) auto; gap:8px; align-items:end; }
    .wl-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
    .wl-field label { font-size:11px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:var(--text-2); }
    .wl-input-wrap { position:relative; display:flex; align-items:center; }
    .wl-input-wrap .input { width:100%; padding-right:54px; }
    .wl-eye { position:absolute; right:6px; height:24px; padding:0 8px; border:1px solid var(--line); border-radius:6px;
      background:var(--bg-3); color:var(--text-1); font-size:11px; font-weight:600; cursor:pointer; }
    .wl-eye:hover { background:var(--bg-4); color:var(--text-0); }
    .wl-list { display:flex; flex-direction:column; gap:8px; max-height:42vh; overflow:auto; margin-bottom:12px; }
    .wl-row { background:var(--bg-2); border:1px solid var(--line); border-radius:10px; padding:10px 12px;
      display:flex; flex-direction:column; gap:8px; }
    .wl-row.live { border-color: color-mix(in oklab, var(--ok) 55%, var(--line)); }
    .wl-row-top { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .wl-name { font-weight:700; font-size:13.5px; color:var(--text-0); flex:1; min-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .wl-meta { font-size:11.5px; color:var(--text-2); font-variant-numeric: tabular-nums; display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
    .wl-badge { display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:999px; font-size:10.5px; font-weight:700;
      border:1px solid var(--line); background:var(--bg-3); color:var(--text-1); font-variant-numeric: tabular-nums; }
    .wl-badge.ok { border-color: color-mix(in oklab, var(--ok) 50%, transparent); background: color-mix(in oklab, var(--ok) 15%, transparent); color: #6ee7b7; }
    .wl-badge.warn { border-color: color-mix(in oklab, var(--warn) 50%, transparent); background: color-mix(in oklab, var(--warn) 14%, transparent); color: #fcd34d; }
    .wl-badge.err { border-color: color-mix(in oklab, var(--live) 50%, transparent); background: var(--live-soft); color: #fda4af; }
    .wl-acts { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
    .wl-edit { display:grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) auto auto; gap:6px; padding-top:8px; border-top:1px solid var(--line); }
    .wl-diag { display:grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap:8px; margin-bottom:12px; }
    .wl-stat { background:var(--bg-2); border:1px solid var(--line); border-radius:10px; padding:8px 10px; min-width:0; }
    .wl-stat b { display:block; font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.05em; color:var(--text-2); margin-bottom:2px; }
    .wl-stat span { display:block; font-size:12px; font-weight:600; color:var(--text-0); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-variant-numeric: tabular-nums; }
    .wl-note { font-size:12px; color:var(--text-1); background:var(--bg-3); border:1px solid var(--line); border-radius:8px; padding:8px 10px; line-height:1.4; margin-bottom:10px; }
    .wl-note.warn { border-color: color-mix(in oklab, var(--warn) 45%, var(--line)); }
    .wl-setup { display:flex; flex-direction:column; gap:8px;
      background: var(--bg-2); border:1px solid color-mix(in oklab, var(--accent) 45%, var(--line));
      border-radius:10px; padding:10px 12px; margin-bottom:12px; }
    .wl-setup-top { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
    .wl-setup-txt { flex:1; min-width:200px; font-size:12px; color:var(--text-1); line-height:1.4; }
    .wl-setup-txt b { display:block; color:var(--text-0); font-size:12.5px; margin-bottom:2px; }
    .wl-setup-live { display:flex; flex-direction:column; gap:6px; padding-top:8px; border-top:1px solid var(--line); }
    .wl-setup-live[hidden] { display:none; }
    .wl-setup-meta { display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:11px; color:var(--text-1); font-variant-numeric: tabular-nums; }
    .wl-prog { position:relative; width:100%; height:6px; border-radius:999px; background:var(--bg-3); overflow:hidden; }
    .wl-prog-fill { height:100%; width:0%; border-radius:999px; background:var(--accent); transition:width .35s ease; }
    .wl-prog-fill.is-indet { position:relative; width:38% !important; animation: wl-indet 1.4s ease-in-out infinite; }
    @keyframes wl-indet { 0% { margin-left:-38%; } 100% { margin-left:100%; } }
    .wl-steps { display:flex; gap:12px; flex-wrap:wrap; font-size:11px; color:var(--text-2); font-variant-numeric: tabular-nums; }
    .wl-step { display:inline-flex; align-items:center; gap:5px; }
    .wl-step i { width:7px; height:7px; border-radius:50%; background:var(--line-strong); display:inline-block; }
    .wl-step.is-active { color:var(--text-0); font-weight:600; }
    .wl-step.is-active i { background:var(--accent); }
    .wl-step.is-done { color:#6ee7b7; }
    .wl-step.is-done i { background:var(--ok); }
    .wl-empty { text-align:center; padding:18px 12px; color:var(--text-2); font-size:12.5px; border:1px dashed var(--line); border-radius:10px; }
    @media (max-width: 580px) {
      .wl-form { grid-template-columns: 1fr; }
      .wl-edit { grid-template-columns: 1fr 1fr; }
      .wl-diag { grid-template-columns: 1fr; }
    }
  `;
  document.head.appendChild(st);
}

function fmtKbps(k) {
  const n = Number(k) || 0;
  if (n <= 0) return '0 kbps';
  return n >= 1000 ? `${(n / 1000).toFixed(1)} Mbps` : `${n} kbps`;
}

function airplayStatusBadge(s) {
  if (s.live) return '<span class="wl-badge ok">Ao vivo</span>';
  if (s.state === 'connected') return '<span class="wl-badge ok">Conectado</span>';
  if (s.state === 'listening') return '<span class="wl-badge warn">Aguardando aparelho</span>';
  if (s.state === 'starting') return '<span class="wl-badge warn">Ligando...</span>';
  if (s.state === 'error') return '<span class="wl-badge err">Erro</span>';
  return '<span class="wl-badge">Desligada</span>';
}

function miracastStatusBadge(info) {
  if (info?.live) return '<span class="wl-badge ok">Ao vivo nos bastidores</span>';
  if (info?.state === 'streaming') return '<span class="wl-badge ok">Capturando tela</span>';
  if (info?.state === 'connected') return '<span class="wl-badge ok">Conectado</span>';
  if (info?.state === 'listening') return '<span class="wl-badge warn">Receptor pronto</span>';
  if (info?.state === 'starting') return '<span class="wl-badge warn">Ligando...</span>';
  if (info?.state === 'error') return '<span class="wl-badge err">Erro</span>';
  return '<span class="wl-badge">Desligado</span>';
}

export function createWireless({ studioId, api, $, esc, toast, modal, ingest, confirmDialog, onCaptureWindow }) {
  ensureStyles();

  function fmtElapsed(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function wireWindowsSetup({ btn, msgEl, wrapEl, onDone }) {
    if (!btn || !wrapEl) return () => {};
    // Garante estrutura flex-column uniforme e bloco de progresso compartilhado sem duplicar HTML nos modais
    const liveEl = document.createElement('div');
    liveEl.className = 'wl-setup-live';
    liveEl.hidden = true;
    liveEl.innerHTML = `
      <div class="wl-setup-meta"><span data-wl-pct>Preparando…</span><span data-wl-time>0:00 decorridos</span></div>
      <div class="wl-prog"><div class="wl-prog-fill" data-wl-fill></div></div>
      <div class="wl-steps">
        <span class="wl-step" data-wl-step="1"><i></i>1. Vídeo sem Fio</span>
        <span class="wl-step" data-wl-step="2"><i></i>2. Firewall Wi-Fi</span>
      </div>`;
    wrapEl.appendChild(liveEl);

    const pctEl = liveEl.querySelector('[data-wl-pct]');
    const timeEl = liveEl.querySelector('[data-wl-time]');
    const fillEl = liveEl.querySelector('[data-wl-fill]');
    const step1El = liveEl.querySelector('[data-wl-step="1"]');
    const step2El = liveEl.querySelector('[data-wl-step="2"]');

    let setupPoll = null;
    let clockTimer = null;
    let lastStartedAt = 0;

    const stopTimers = () => {
      if (setupPoll) clearInterval(setupPoll);
      if (clockTimer) clearInterval(clockTimer);
      setupPoll = null;
      clockTimer = null;
    };

    const syncClock = () => {
      if (!lastStartedAt || !timeEl) return;
      const sec = Math.max(0, Math.floor((Date.now() - lastStartedAt) / 1000));
      timeEl.textContent = `${fmtElapsed(sec)} decorridos`;
    };

    const updateView = (st) => {
      if (!st) return;
      if (msgEl && st.message) msgEl.textContent = st.message;
      const isRun = !!st.running;
      wrapEl.dataset.running = isRun ? '1' : '0';
      btn.disabled = isRun;
      btn.textContent = isRun ? 'Configurando…' : 'Configurar Windows automaticamente';

      if (isRun) {
        wrapEl.hidden = false;
        liveEl.hidden = false;
        lastStartedAt = Number(st.startedAt) || (Date.now() - (Number(st.elapsedSec) || 0) * 1000);
        syncClock();
        if (!clockTimer) clockTimer = setInterval(syncClock, 1000);

        const step = Number(st.step) || 0;
        const total = Number(st.totalSteps) || 2;
        const pct = Math.max(0, Math.min(100, Number(st.percent) || 0));
        const dismPct = Number(st.dismPercent) || 0;
        const indet = st.stage === 'uac' || (st.stage === 'installing_wfd' && dismPct <= 0);

        if (pctEl) {
          pctEl.textContent = st.stage === 'uac'
            ? 'Aguardando confirmação (UAC)…'
            : `Etapa ${Math.max(1, step)}/${total} · ${pct}%`;
        }
        if (fillEl) {
          fillEl.classList.toggle('is-indet', indet);
          fillEl.style.width = indet ? '38%' : `${pct}%`;
        }
        if (step1El) {
          step1El.classList.toggle('is-active', st.stage === 'installing_wfd');
          step1El.classList.toggle('is-done', step >= 2 || st.stage === 'firewall' || st.stage === 'done');
        }
        if (step2El) {
          step2El.classList.toggle('is-active', st.stage === 'firewall');
          step2El.classList.toggle('is-done', st.stage === 'done');
        }
      } else {
        stopTimers();
        if (st.stage === 'done' && st.ok) {
          liveEl.hidden = true;
          toast('Windows configurado para AirPlay e Miracast.', 'ok');
          wrapEl.hidden = true;
          onDone?.(st);
        } else if (st.stage === 'error' || st.stage === 'cancelled') {
          liveEl.hidden = true;
          toast(st.message || 'Configuração não concluída.', 'warn');
        } else {
          liveEl.hidden = true;
        }
      }
    };

    const ensurePolling = () => {
      if (setupPoll) return;
      setupPoll = setInterval(async () => {
        if (!btn.isConnected) return stopTimers();
        try {
          const snap = await api('/miracast/setup-windows');
          updateView(snap);
        } catch {}
      }, 900);
    };

    // Se já houver configuração em andamento (modal foi fechado e reaberto), retoma o feedback ao vivo
    api('/miracast/setup-windows').then((snap) => {
      if (!btn.isConnected) return;
      if (snap?.running) {
        updateView(snap);
        ensurePolling();
      }
    }).catch(() => {});

    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Configurando…';
      try {
        const st = await api('/miracast/setup-windows', { method: 'POST' });
        updateView(st);
        if (st?.running) ensurePolling();
      } catch (e) {
        btn.disabled = false;
        btn.textContent = 'Configurar Windows automaticamente';
        toast(e.message || 'Erro ao iniciar configuração do Windows.', 'err');
      }
    };
    return stopTimers;
  }

  async function openAirPlayModal() {
    let info = null;
    let sysCheck = null;
    let editingKey = null;
    let pollTimer = null;
    let stopSetupPoll = null;
    let lastSig = '';
    let modalEl = null;

    const refresh = async (withCheck = false) => {
      try {
        info = await api('/airplay');
        if (withCheck) {
          sysCheck = await api('/miracast/check').catch(() => null);
        }
      } catch {
        info = null;
      }
      return info;
    };

    const renderList = (force = false) => {
      const m = modalEl;
      if (!m || !m.isConnected) return;
      const listEl = $('#ap-list', m);
      if (!listEl) return;

      const sources = Array.isArray(info?.sources) ? info.sources : [];
      const sig = JSON.stringify({
        editingKey,
        available: info?.available,
        sources: sources.map((s) => ({
          key: s.key,
          name: s.name,
          hasPassword: s.hasPassword,
          port: s.port,
          enabled: s.enabled,
          state: s.state,
          live: s.live,
          error: s.error,
          ingestKey: s.ingestKey,
        })),
      });

      if (!force && sig === lastSig) {
        for (const s of sources) {
          const kEl = listEl.querySelector(`[data-ap-row="${s.key}"] .wl-kbps`);
          if (kEl) kEl.textContent = s.live ? fmtKbps(s.kbps) : `RTSP ${s.port}`;
        }
        return;
      }
      lastSig = sig;

      const warnEl = $('#ap-unavail', m);
      if (warnEl) warnEl.hidden = !info || !!info.available;

      if (!sources.length) {
        listEl.innerHTML = '<div class="wl-empty">Nenhuma entrada AirPlay criada ainda. Crie uma acima com nome próprio e senha opcional.</div>';
        return;
      }

      listEl.innerHTML = sources.map((s) => {
        const isEditing = editingKey === s.key;
        return `<div class="wl-row ${s.live ? 'live' : ''}" data-ap-row="${esc(s.key)}">
          <div class="wl-row-top">
            ${airplayStatusBadge(s)}
            <span class="wl-name" title="${esc(s.name)}">${esc(s.name)}</span>
            <span class="wl-badge">${s.hasPassword ? 'Com senha' : 'Aberta'}</span>
            <span class="wl-badge wl-kbps">${s.live ? fmtKbps(s.kbps) : `RTSP ${Number(s.port) || 7100}`}</span>
          </div>
          ${s.error ? `<div class="wl-note warn">${esc(s.error)}</div>` : ''}
          <div class="wl-meta">
            <span>Dispositivo: <b>${esc(s.deviceId || '')}</b></span>
            ${s.ingestKey ? '<span>Pronta para bastidores</span>' : ''}
          </div>
          <div class="wl-acts">
            <button type="button" class="btn sm ${s.enabled ? '' : 'primary'}" data-ap-act="toggle" data-key="${esc(s.key)}">${s.enabled ? 'Desligar' : 'Ligar'}</button>
            <button type="button" class="btn sm ghost" data-ap-act="studio" data-key="${esc(s.key)}" ${s.ingestKey ? '' : 'disabled'}>+ Bastidores</button>
            <button type="button" class="btn sm ghost" data-ap-act="edit" data-key="${esc(s.key)}">${isEditing ? 'Fechar edicao' : 'Editar'}</button>
            <span class="grow"></span>
            <button type="button" class="btn sm danger" data-ap-act="del" data-key="${esc(s.key)}">Excluir</button>
          </div>
          ${isEditing ? `<form class="wl-edit" data-ap-edit-form="${esc(s.key)}">
            <input class="input" name="name" value="${esc(s.name)}" maxlength="40" placeholder="Nome no AirPlay" required>
            <input class="input" name="password" value="${esc(s.password || '')}" maxlength="32" placeholder="Senha (vazio = aberta)" autocomplete="off">
            <button type="submit" class="btn sm primary">Salvar</button>
            <button type="button" class="btn sm ghost" data-ap-act="cancel-edit">Cancelar</button>
          </form>` : ''}
        </div>`;
      }).join('');
    };

    await refresh(true);

    await modal(
      `<div class="wl-modal">
        <div class="wl-head">
          <div class="wl-ico">${SVG_AIRPLAY}</div>
          <div>
            <h3>Entradas AirPlay (iPhone, iPad, Mac)</h3>
            <p class="sub">Espelhe vídeo e áudio sem instalar aplicativo. Cada entrada aparece na mesma rede Wi-Fi do PC.</p>
          </div>
        </div>
        <div class="wl-note warn" id="ap-unavail" hidden>Bridge AirPlay (castdeck-airplay.exe) ou receptor interno MediaMTX indisponível nesta build.</div>
        <div class="wl-setup" id="ap-fw-box" ${sysCheck && sysCheck.firewallReady === false ? '' : 'hidden'}>
          <div class="wl-setup-top">
            <div class="wl-setup-txt">
              <b>Liberar AirPlay na rede Wi-Fi</b>
              <span id="ap-fw-msg">O Firewall do Windows ainda não tem regra automática para o receptor AirPlay.</span>
            </div>
            <button type="button" class="btn sm primary" id="ap-fw-btn">Configurar Windows automaticamente</button>
          </div>
        </div>
        <div class="wl-card">
          <form class="wl-form" id="ap-add-form">
            <div class="wl-field">
              <label for="ap-new-name">Nome da entrada</label>
              <input class="input" id="ap-new-name" name="name" maxlength="40" placeholder="Ex.: iPhone Palco" autocomplete="off">
            </div>
            <div class="wl-field">
              <label for="ap-new-pass">Senha opcional</label>
              <div class="wl-input-wrap">
                <input class="input" id="ap-new-pass" name="password" type="password" maxlength="32" placeholder="Vazio = aberta" autocomplete="new-password">
                <button type="button" class="wl-eye" id="ap-toggle-pass">Mostrar</button>
              </div>
            </div>
            <button type="submit" class="btn primary" id="ap-create-btn">Criar entrada</button>
          </form>
        </div>
        <div class="wl-list" id="ap-list"></div>
        <div class="wl-note">No iPhone, iPad ou Mac: conecte no mesmo Wi-Fi, abra <b>Central de Controle → Espelhamento de Tela</b> e escolha o nome da entrada criada acima.</div>
        <div class="modal-actions"><button class="btn" data-close>Fechar</button></div>
      </div>`,
      {
        onMount(m) {
          modalEl = m;
          renderList(true);

          stopSetupPoll = wireWindowsSetup({
            btn: $('#ap-fw-btn', m),
            msgEl: $('#ap-fw-msg', m),
            wrapEl: $('#ap-fw-box', m),
            onDone: (st) => {
              if (st?.check) sysCheck = st.check;
            },
          });

          pollTimer = setInterval(async () => {
            if (!m.isConnected) return;
            await refresh();
            renderList(false);
          }, POLL_MS);

          const passEl = $('#ap-new-pass', m);
          const eyeBtn = $('#ap-toggle-pass', m);
          if (eyeBtn && passEl) {
            eyeBtn.onclick = () => {
              const show = passEl.type === 'password';
              passEl.type = show ? 'text' : 'password';
              eyeBtn.textContent = show ? 'Ocultar' : 'Mostrar';
            };
          }

          $('#ap-add-form', m).onsubmit = async (ev) => {
            ev.preventDefault();
            const btn = $('#ap-create-btn', m);
            const nameInput = $('#ap-new-name', m);
            const passInput = $('#ap-new-pass', m);
            const name = nameInput.value.trim() || `CastDeck AirPlay ${(info?.sources?.length || 0) + 1}`;
            const password = passInput.value.trim();
            btn.disabled = true;
            try {
              const res = await api('/airplay/sources', {
                method: 'POST',
                body: { name, password, studioId, autoStart: true },
              });
              info = res.info || (await refresh());
              nameInput.value = '';
              passInput.value = '';
              if (res.ingestKey) {
                await ingest?.addToStudio?.(res.ingestKey, { silent: true });
                toast(`AirPlay "${name}" ligado e adicionado aos bastidores.`, 'ok');
              } else {
                toast(`Entrada AirPlay "${name}" criada.`, 'ok');
              }
              renderList(true);
            } catch (e) {
              toast(e.message || 'Falha ao criar entrada AirPlay.', 'err');
            } finally {
              btn.disabled = false;
            }
          };

          $('#ap-list', m).addEventListener('click', async (ev) => {
            const btn = ev.target.closest('[data-ap-act]');
            if (!btn) return;
            const act = btn.dataset.apAct;
            const key = btn.dataset.key;
            if (act === 'cancel-edit') {
              editingKey = null;
              renderList(true);
              return;
            }
            if (act === 'edit') {
              editingKey = editingKey === key ? null : key;
              renderList(true);
              return;
            }
            if (act === 'studio') {
              const s = info?.sources?.find((x) => x.key === key);
              if (s?.ingestKey) {
                const ok = await ingest?.addToStudio?.(s.ingestKey);
                if (!ok) toast('Não foi possível adicionar aos bastidores agora.', 'err');
              }
              return;
            }
            if (act === 'toggle') {
              const s = info?.sources?.find((x) => x.key === key);
              btn.disabled = true;
              try {
                const res = await api(`/airplay/sources/${encodeURIComponent(key)}/enable`, {
                  method: 'POST',
                  body: { on: !s?.enabled },
                });
                info = res.info || (await refresh());
                renderList(true);
              } catch (e) {
                toast(e.message || 'Erro ao alternar entrada AirPlay.', 'err');
                btn.disabled = false;
              }
              return;
            }
            if (act === 'del') {
              const s = info?.sources?.find((x) => x.key === key);
              if (confirmDialog) {
                const ok = await confirmDialog(`Excluir entrada AirPlay "${s?.name || key}"?`, { ok: 'Excluir', danger: true });
                if (!ok) return;
              }
              try {
                if (s?.ingestKey) ingest?.sourceRemoved?.(`ingest:${s.ingestKey}`);
                const res = await api(`/airplay/sources/${encodeURIComponent(key)}`, { method: 'DELETE' });
                info = res.info || (await refresh());
                if (editingKey === key) editingKey = null;
                renderList(true);
                toast('Entrada AirPlay removida.', 'ok');
              } catch (e) {
                toast(e.message || 'Erro ao remover entrada.', 'err');
              }
            }
          });

          $('#ap-list', m).addEventListener('submit', async (ev) => {
            const form = ev.target.closest('[data-ap-edit-form]');
            if (!form) return;
            ev.preventDefault();
            const key = form.dataset.apEditForm;
            const fd = new FormData(form);
            const name = String(fd.get('name') || '').trim();
            const password = String(fd.get('password') || '').trim();
            if (!name) return toast('Informe um nome válido.', 'warn');
            try {
              const res = await api(`/airplay/sources/${encodeURIComponent(key)}`, {
                method: 'PUT',
                body: { name, password },
              });
              info = res.info || (await refresh());
              editingKey = null;
              renderList(true);
              toast('Configuração AirPlay atualizada.', 'ok');
            } catch (e) {
              toast(e.message || 'Falha ao atualizar entrada.', 'err');
            }
          });
        },
      },
    );

    if (pollTimer) clearInterval(pollTimer);
    stopSetupPoll?.();
    modalEl = null;
  }

  async function openMiracastModal() {
    let info = null;
    let check = null;
    let pollTimer = null;
    let stopSetupPoll = null;
    let modalEl = null;

    const refresh = async (withCheck = false) => {
      try {
        info = await api('/miracast');
        if (withCheck || !info?.lastCheck) {
          check = await api('/miracast/check');
        } else {
          check = info.lastCheck;
        }
      } catch {
        // mantém estado anterior se uma sondagem falhar
      }
    };

    const paint = () => {
      const m = modalEl;
      if (!m || !m.isConnected) return;
      const stWrap = $('#mc-status-badge', m);
      if (stWrap) stWrap.innerHTML = miracastStatusBadge(info);

      const pcEl = $('#mc-pcname', m);
      if (pcEl) pcEl.textContent = info?.pcName || 'Este PC';

      const capEl = $('#mc-cap-mode', m);
      if (capEl) {
        if (info?.live) capEl.textContent = `${fmtKbps(info.kbps)} · ${info.audioMode === 'process-loopback' ? 'áudio isolado' : 'ativo'}`;
        else if (info?.enabled) capEl.textContent = info.audioMode === 'process-loopback' ? 'Vídeo GPU + áudio isolado' : 'Vídeo GPU ativo';
        else capEl.textContent = 'Vídeo GPU + áudio isolado';
      }

      const winEl = $('#mc-win-state', m);
      if (winEl) {
        if (check?.ready) winEl.textContent = 'Pronto';
        else if (check?.wirelessDisplayInstalled) winEl.textContent = 'Falta Firewall';
        else winEl.textContent = 'Precisa configurar';
      }

      const setupBox = $('#mc-setup-box', m);
      if (setupBox) {
        setupBox.hidden = !!check?.ready && setupBox.dataset.running !== '1';
      }

      const noteEl = $('#mc-err-note', m);
      if (noteEl) {
        const errTxt = info?.error || info?.p2pError || '';
        noteEl.hidden = !errTxt;
        if (errTxt) noteEl.textContent = errTxt;
      }

      const toggleBtn = $('#mc-toggle-btn', m);
      if (toggleBtn) {
        const on = !!info?.enabled;
        toggleBtn.textContent = on ? 'Desligar Miracast' : 'Ligar Miracast';
        toggleBtn.className = 'btn ' + (on ? '' : 'primary');
        toggleBtn.disabled = !info?.available;
      }

      const rxBtn = $('#mc-rx-btn', m);
      if (rxBtn) {
        rxBtn.disabled = !check?.wirelessDisplayInstalled;
      }

      const studioBtn = $('#mc-studio-btn', m);
      if (studioBtn) {
        studioBtn.disabled = !info?.ingestKey;
      }

      const hintPc = $('#mc-hint-pc', m);
      if (hintPc) hintPc.textContent = info?.pcName || 'este PC';
    };

    await refresh(true);

    await modal(
      `<div class="wl-modal">
        <div class="wl-head">
          <div class="wl-ico">${SVG_MIRACAST}</div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h3>Android via Miracast</h3>
              <span id="mc-status-badge"></span>
            </div>
            <p class="sub">Espelhe tela e áudio do Android direto para os bastidores em 1 clique — usa o receptor oficial do Windows por baixo dos panos sem exigir escolher janela.</p>
          </div>
        </div>
        <div class="wl-diag">
          <div class="wl-stat"><b>Nome no Android</b><span id="mc-pcname">-</span></div>
          <div class="wl-stat"><b>Captura</b><span id="mc-cap-mode">-</span></div>
          <div class="wl-stat"><b>Windows</b><span id="mc-win-state">-</span></div>
        </div>
        <div class="wl-setup" id="mc-setup-box" hidden>
          <div class="wl-setup-top">
            <div class="wl-setup-txt">
              <b>Configurar Windows automaticamente (1 clique)</b>
              <span id="mc-setup-msg">Instala o recurso Vídeo sem Fio do Windows e libera o Firewall para AirPlay e Miracast sem você mexer nas Configurações.</span>
            </div>
            <button type="button" class="btn sm primary" id="mc-setup-btn">Configurar Windows automaticamente</button>
          </div>
        </div>
        <div class="wl-note warn" id="mc-err-note" hidden></div>
        <div class="wl-acts" style="margin-bottom:12px">
          <button type="button" class="btn primary" id="mc-toggle-btn">Ligar Miracast</button>
          <button type="button" class="btn ghost" id="mc-studio-btn">+ Bastidores</button>
          <button type="button" class="btn" id="mc-rx-btn">Mostrar janela do Receptor</button>
        </div>
        <div class="wl-note"><b>1.</b> Clique em <b>Ligar Miracast</b> (a entrada entra automaticamente nos bastidores com áudio isolado).<br><b>2.</b> No Android, abra <b>Transmitir</b> / <b>Smart View</b> na mesma rede Wi-Fi e toque em <b id="mc-hint-pc">${esc(info?.pcName || 'este PC')}</b>.</div>
        <div class="modal-actions"><button class="btn" data-close>Fechar</button></div>
      </div>`,
      {
        onMount(m) {
          modalEl = m;
          paint();

          stopSetupPoll = wireWindowsSetup({
            btn: $('#mc-setup-btn', m),
            msgEl: $('#mc-setup-msg', m),
            wrapEl: $('#mc-setup-box', m),
            onDone: async () => {
              await refresh(true);
              paint();
            },
          });

          pollTimer = setInterval(async () => {
            if (!m.isConnected) return;
            await refresh(false);
            paint();
          }, POLL_MS);

          $('#mc-toggle-btn', m).onclick = async () => {
            const btn = $('#mc-toggle-btn', m);
            btn.disabled = true;
            try {
              if (info?.enabled) {
                info = await api('/miracast/stop', { method: 'POST' });
                toast('Receptor Miracast desligado.', 'ok');
              } else {
                info = await api('/miracast/start', { method: 'POST', body: { studioId } });
                if (info?.ingestKey) {
                  await ingest?.addToStudio?.(info.ingestKey, { silent: true });
                  toast('Miracast ligado e capturando para os bastidores.', 'ok');
                }
              }
              paint();
            } catch (e) {
              toast(e.message || 'Erro ao alternar Miracast.', 'err');
              btn.disabled = false;
            }
          };

          const rxBtn = $('#mc-rx-btn', m);
          if (rxBtn) {
            rxBtn.onclick = async () => {
              try {
                await api('/miracast/open-receiver', { method: 'POST' });
                toast('Janela do Receptor Vídeo sem Fio trazida à frente.', 'ok');
              } catch (e) {
                toast(e.message || 'Não foi possível abrir o Receptor do Windows.', 'warn');
              }
            };
          }

          $('#mc-studio-btn', m).onclick = async () => {
            if (!info?.ingestKey) return toast('Ligue o receptor Miracast primeiro.', 'warn');
            const ok = await ingest?.addToStudio?.(info.ingestKey);
            if (!ok) toast('Não foi possível adicionar aos bastidores agora.', 'err');
          };
        },
      },
    );

    if (pollTimer) clearInterval(pollTimer);
    stopSetupPoll?.();
    modalEl = null;
  }

  return { openAirPlayModal, openMiracastModal };
}

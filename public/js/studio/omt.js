// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Modal de entrada OMT (Open Media Transport — MIT, sem limite de tempo).

const SVG_OMT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>';

function ensureStyles() {
  if (document.getElementById('cd-omt-css') || document.getElementById('cd-wireless-css')) return;
  const st = document.createElement('style');
  st.id = 'cd-omt-css';
  st.textContent = `
    .modal:has(.wl-modal) { width: min(640px, calc(100vw - 24px)) !important; max-height: min(90dvh, 880px); overflow-y: auto; }
    .wl-modal { width: 100%; max-width: 100%; box-sizing: border-box; }
    .wl-head { display:flex; align-items:flex-start; gap:12px; margin-bottom:14px; }
    .wl-ico { width:38px; height:38px; border-radius:10px; display:grid; place-items:center; flex:none;
      background: var(--accent-soft, hsl(252 96% 67% / .16)); color: var(--accent-text, #c4b5fd); border: 1px solid var(--line); }
    .wl-head h3 { margin:0 0 2px; font-size:17px; }
    .wl-head .sub { margin:0; font-size:12.5px; color:var(--text-2); }
    .wl-card { background: var(--bg-2); border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin-bottom:12px; }
    .wl-form { display:grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) auto; gap:8px; align-items:end; }
    .wl-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
    .wl-field label { font-size:11px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:var(--text-2); }
    .wl-list { display:flex; flex-direction:column; gap:8px; max-height:38vh; overflow:auto; margin-bottom:12px; }
    .wl-row { background:var(--bg-2); border:1px solid var(--line); border-radius:10px; padding:10px 12px; display:flex; flex-direction:column; gap:8px; }
    .wl-row.live { border-color: color-mix(in oklab, var(--ok) 55%, var(--line)); }
    .wl-row-top { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .wl-name { font-weight:700; font-size:13.5px; color:var(--text-0); flex:1; min-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .wl-meta { font-size:11.5px; color:var(--text-2); display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
    .wl-badge { display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:999px; font-size:10.5px; font-weight:700;
      border:1px solid var(--line); background:var(--bg-3); color:var(--text-1); }
    .wl-badge.ok { border-color: color-mix(in oklab, var(--ok) 50%, transparent); background: color-mix(in oklab, var(--ok) 15%, transparent); color: #6ee7b7; }
    .wl-badge.warn { border-color: color-mix(in oklab, var(--warn) 50%, transparent); background: color-mix(in oklab, var(--warn) 14%, transparent); color: #fcd34d; }
    .wl-badge.err { border-color: color-mix(in oklab, var(--live) 50%, transparent); background: var(--live-soft); color: #fda4af; }
    .wl-acts { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
    .wl-note { font-size:12px; color:var(--text-1); background:var(--bg-3); border:1px solid var(--line); border-radius:8px; padding:8px 10px; line-height:1.4; margin-bottom:10px; }
    .wl-note.warn { border-color: color-mix(in oklab, var(--warn) 45%, var(--line)); }
    .wl-empty { text-align:center; padding:18px 12px; color:var(--text-2); font-size:12.5px; border:1px dashed var(--line); border-radius:10px; }
  `;
  document.head.appendChild(st);
}

export function createOmt({ api, $, esc, toast, modal, ingest, removeSource }) {
  ensureStyles();

  function getProfile() {
    try { return localStorage.getItem('omt.inputProfile') || 'balanced'; } catch { return 'balanced'; }
  }

  async function addOmtSource(address, name, profile) {
    const src = await api('/omt/sources', {
      method: 'POST',
      body: { address, name: name || address, profile: profile || getProfile() },
    });
    const added = await ingest?.addToStudio?.(src.key);
    if (!added) toast('Fonte OMT criada, mas não entrou nos bastidores agora.', 'err');
    else toast(`Fonte OMT "${name || address}" adicionada aos bastidores.`, 'ok');
    return src;
  }

  async function openModal() {
    let pollTimer = null;
    let loading = false;
    let firstAttempt = true;

    async function loadSources(m) {
      if (!m?.isConnected || loading) return;
      loading = true;
      const listEl = $('#omt-list', m);
      const unavailEl = $('#omt-unavail', m);
      const testStateEl = $('#omt-test-state', m);
      const stopBtn = $('#omt-test-stop', m);

      try {
        const [data, testSt] = await Promise.all([
          api('/omt/sources'),
          api('/omt/test-source').catch(() => null),
        ]);
        if (!m.isConnected) return;
        if (unavailEl) unavailEl.hidden = data.available !== false;
        if (testSt) {
          if (testStateEl) testStateEl.textContent = testSt.running ? `No ar · ${testSt.name}` : 'Desligado';
          if (stopBtn) stopBtn.disabled = !testSt.running;
        }

        const activeList = data.active || [];
        const activeByAddr = new Map(activeList.map((a) => [a.omtAddress, a]));
        const items = [...(data.sources || [])];
        for (const a of activeList) {
          if (!items.some((x) => x.name === a.omtAddress)) {
            items.unshift({ name: a.omtAddress, label: a.omtName, manual: true });
          }
        }

        if (!items.length) {
          listEl.innerHTML = `<div class="wl-empty">Nenhuma fonte OMT descoberta automaticamente agora.${data.error ? `<br><small>${esc(data.error)}</small>` : ''}</div>`;
          if (firstAttempt) {
            firstAttempt = false;
            setTimeout(() => loadSources(m), 1500);
          }
          return;
        }
        firstAttempt = false;

        listEl.innerHTML = items.map((s) => {
          const a = activeByAddr.get(s.name);
          const key = a?.key;
          const badge = key
            ? (a.live ? '<span class="wl-badge ok">Ao vivo</span>' : a.receiving ? '<span class="wl-badge warn">Recebendo OMT…</span>' : '<span class="wl-badge warn">Conectando…</span>')
            : (s.manual ? '<span class="wl-badge">Manual</span>' : '<span class="wl-badge">Descoberta mDNS</span>');
          return `<div class="wl-row${a?.live ? ' live' : ''}">
            <div class="wl-row-top">
              <div class="wl-name">${esc(s.label || s.name)}</div>
              ${badge}
              <div class="wl-acts">
                ${key
                  ? `<button type="button" class="btn sm ghost" data-omt-remove="${esc(key)}">Remover</button>`
                  : `<button type="button" class="btn sm primary" data-omt-add="${esc(s.name)}">＋ Adicionar</button>`}
              </div>
            </div>
            <div class="wl-meta">
              <span>${esc(s.name)}</span>
              ${a?.profileLabel ? `<span>${esc(a.profileLabel)}${a.fps ? ` · ${a.fps} fps` : ''}</span>` : ''}
            </div>
          </div>`;
        }).join('');
      } catch (e) {
        if (listEl) listEl.innerHTML = `<div class="wl-empty">Falha ao buscar OMT: ${esc(e.message || e)}</div>`;
      } finally {
        loading = false;
      }
    }

    await modal(
      `<div class="wl-modal">
        <div class="wl-head">
          <div class="wl-ico">${SVG_OMT}</div>
          <div style="flex:1;min-width:0">
            <h3>Fontes OMT (Open Media Transport)</h3>
            <p class="sub">Protocolo aberto MIT sem limite de tempo. Compatível com CastLink Android, OBS (omtplugin) e vMix 29+.</p>
          </div>
          <button type="button" class="btn sm ghost" id="omt-refresh" title="Atualizar lista">↻ Atualizar</button>
        </div>

        <div class="wl-note warn" id="omt-unavail" hidden>Bridge OMT (<code>castdeck-omt.exe</code>) ou DLLs <code>libomt.dll</code>/<code>libvmx.dll</code> indisponíveis nesta pasta.</div>

        <div class="wl-card">
          <div class="wl-field" style="margin-bottom:10px">
            <label for="omt-profile">Qualidade de entrada</label>
            <select class="input" id="omt-profile">
              <option value="performance" ${getProfile() === 'performance' ? 'selected' : ''}>Performance — até 720p30 (menos CPU)</option>
              <option value="balanced" ${getProfile() === 'balanced' ? 'selected' : ''}>Equilibrado — até 1080p30</option>
              <option value="quality" ${getProfile() === 'quality' ? 'selected' : ''}>Qualidade — até 1080p60</option>
            </select>
          </div>
          <form class="wl-form" id="omt-manual-form">
            <div class="wl-field">
              <label for="omt-addr">Endereço direto ou nome exato</label>
              <input class="input" id="omt-addr" placeholder="omt://192.168.7.2:6400 ou CASTLINK (SM-S711B)" autocomplete="off">
            </div>
            <div class="wl-field">
              <label for="omt-label">Nome no estúdio (opcional)</label>
              <input class="input" id="omt-label" maxlength="60" placeholder="Ex.: Celular Câmera 1" autocomplete="off">
            </div>
            <button type="submit" class="btn primary" id="omt-connect-btn">Conectar</button>
          </form>
        </div>

        <div class="wl-list" id="omt-list"><div class="wl-empty">Buscando fontes OMT na rede local…</div></div>

        <div class="wl-card" style="margin-bottom:10px">
          <div class="wl-row-top" style="justify-content:space-between">
            <div class="wl-meta"><b>Teste local OMT</b> <span id="omt-test-state">Desligado</span></div>
            <div class="wl-acts">
              <button type="button" class="btn sm" id="omt-test-start">▶ Gerar fonte de teste</button>
              <button type="button" class="btn sm ghost" id="omt-test-stop" disabled>Parar teste</button>
            </div>
          </div>
        </div>

        <div class="wl-note">Dica: se o mDNS estiver bloqueado pelo roteador/VPN, use o endereço exibido no app (ex.: <code>omt://192.168.7.2:6400</code>) no campo acima.</div>
        <div class="modal-actions"><button type="button" class="btn" data-close>Fechar</button></div>
      </div>`,
      {
        onMount(m) {
          loadSources(m);
          pollTimer = setInterval(() => {
            if (!m.isConnected) {
              clearInterval(pollTimer);
              pollTimer = null;
              return;
            }
            loadSources(m);
          }, 3000);

          $('#omt-refresh', m)?.addEventListener('click', () => loadSources(m));
          $('#omt-profile', m)?.addEventListener('change', (e) => {
            try { localStorage.setItem('omt.inputProfile', e.target.value); } catch {}
          });

          $('#omt-manual-form', m)?.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const addr = $('#omt-addr', m)?.value.trim();
            const label = $('#omt-label', m)?.value.trim();
            if (!addr) { toast('Informe o endereço OMT ou nome da fonte.', 'err'); return; }
            const btn = $('#omt-connect-btn', m);
            if (btn) { btn.disabled = true; btn.textContent = 'Conectando…'; }
            try {
              await addOmtSource(addr, label || addr, $('#omt-profile', m)?.value);
              $('#omt-addr', m).value = '';
              $('#omt-label', m).value = '';
              await loadSources(m);
            } catch (e) {
              toast('OMT: ' + (e.message || e), 'err');
            } finally {
              if (btn) { btn.disabled = false; btn.textContent = 'Conectar'; }
            }
          });

          $('#omt-list', m)?.addEventListener('click', async (ev) => {
            const addBtn = ev.target.closest('[data-omt-add]');
            if (addBtn) {
              const name = addBtn.dataset.omtAdd;
              addBtn.disabled = true;
              addBtn.textContent = 'Adicionando…';
              try {
                await addOmtSource(name, name, $('#omt-profile', m)?.value);
              } catch (e) {
                toast('OMT: ' + (e.message || e), 'err');
              }
              await loadSources(m);
              return;
            }
            const rmBtn = ev.target.closest('[data-omt-remove]');
            if (rmBtn) {
              const key = rmBtn.dataset.omtRemove;
              rmBtn.disabled = true;
              rmBtn.textContent = 'Removendo…';
              try { await api('/omt/sources/' + encodeURIComponent(key), { method: 'DELETE' }); } catch {}
              removeSource?.('ingest:' + key);
              await loadSources(m);
            }
          });

          $('#omt-test-start', m)?.addEventListener('click', async () => {
            try {
              await api('/omt/test-source', { method: 'POST', body: { name: 'CastDeck Teste OMT', seconds: 180 } });
              toast('Fonte OMT de teste iniciada. Aguarde a descoberta abaixo.', 'ok');
              setTimeout(() => loadSources(m), 1000);
            } catch (e) {
              toast('Teste OMT: ' + (e.message || e), 'err');
            }
          });

          $('#omt-test-stop', m)?.addEventListener('click', async () => {
            try { await api('/omt/test-source', { method: 'DELETE' }); } catch {}
            loadSources(m);
          });
        },
        onClose() {
          if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        },
      },
    );
  }

  return { openModal, addOmtSource };
}

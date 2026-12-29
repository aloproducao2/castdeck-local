// SPDX-License-Identifier: AGPL-3.0-or-later
// Biblioteca local de templates do Designer (Cast AR): busca, filtros, GC rápido,
// renomeação inline, exclusão segura, duplicar, importar/exportar JSON (individual ou pacote)
// com drag-and-drop e renderização ao vivo sobre Esportes e Cenário Virtual 3D.
'use strict';

(function () {
  const KEY = 'castdeck.ar.customTemplates.v1';
  const UUID_RE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  let library = load();
  let activeTpl = null;
  let activeStart = 0;
  let quickGc = { show: false, title: '', subtitle: '', startAt: 0 };
  let dlgEl = null;
  let filterMode = 'all'; // all | saved | base | live
  let searchQuery = '';
  let renamingId = null;
  let confirmDeleteId = null;

  function load() {
    try {
      const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(arr)) return [];
      const out = [];
      for (const it of arr) {
        try { out.push(window.Designer?.validate ? window.Designer.validate(it) : it); } catch {}
      }
      return out;
    } catch { return []; }
  }

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(library)); } catch {
      throw new Error('Sem espaço no navegador para salvar o template.');
    }
  }

  function freshUuid() {
    try {
      const id = window.Designer?.starter?.()?.id;
      if (id && UUID_RE.test(id)) return id;
    } catch {}
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
      const r = Math.floor(Math.random() * 16);
      return (ch === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }

  function toEditableTemplate(tpl) {
    const cloned = structuredClone(tpl);
    if (!cloned.id || !UUID_RE.test(cloned.id)) {
      cloned.id = freshUuid();
    }
    return cloned;
  }

  function syncHeaderDot() {
    document.getElementById('cd-nav-templates')?.classList.toggle('has-live', !!activeTpl || !!quickGc.show);
    try { window.dispatchEvent(new CustomEvent('cd-ar-overlay-change')); } catch {}
  }

  function injectStyles() {
    if (document.getElementById('cd-tpl-styles')) return;
    const st = document.createElement('style');
    st.id = 'cd-tpl-styles';
    st.textContent = `
      #cd-tpl-dlg{width:min(980px,96vw);max-height:92vh;padding:0;border-radius:15px;border:1px solid #2e3650;background:#0e121e;color:#eef2ff;box-shadow:0 30px 96px rgba(0,0,0,.78);font:14px/1.4 Inter,system-ui,sans-serif;overflow:hidden}
      #cd-tpl-dlg[open]{display:flex;flex-direction:column}
      #cd-tpl-dlg::backdrop{background:rgba(4,6,12,.76);backdrop-filter:blur(6px)}
      #cd-tpl-dlg.is-drop{border-color:#00d1ff;box-shadow:0 0 0 2px rgba(0,209,255,.45),0 30px 96px rgba(0,0,0,.78)}
      #cd-tpl-dlg .ct-head{display:flex;align-items:center;gap:10px;padding:13px 18px;background:#141928;border-bottom:1px solid #27304a;flex-wrap:wrap}
      #cd-tpl-dlg .ct-title{margin:0;font-size:17px;font-weight:800;letter-spacing:-.3px;display:flex;align-items:center;gap:8px}
      #cd-tpl-dlg .ct-title::before{content:'';width:7px;height:17px;border-radius:2px;background:linear-gradient(180deg,#00d1ff,#7c5cff);transform:skewX(-18deg)}
      #cd-tpl-dlg .ct-status{font-size:12px;color:#98a3c2;flex:1;min-width:120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #cd-tpl-dlg .ct-status.live{color:#7de8ff;font-weight:700}
      #cd-tpl-dlg .ct-head-acts{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      #cd-tpl-dlg .ct-qgc{display:flex;align-items:center;gap:8px;padding:10px 18px;background:#111625;border-bottom:1px solid #232b42;flex-wrap:wrap}
      #cd-tpl-dlg .ct-qgc-lbl{font:800 10.5px/1 system-ui;letter-spacing:.07em;text-transform:uppercase;color:#8fa0c2;white-space:nowrap}
      #cd-tpl-dlg .ct-qgc input{flex:1 1 240px;height:32px;padding:0 10px;border-radius:8px;border:1px solid #2f3854;background:#0a0d16;color:#fff;font-size:12.5px}
      #cd-tpl-dlg .ct-qgc input:focus{outline:none;border-color:#00d1ff}
      #cd-tpl-dlg #ct-qgc-go{min-width:96px;justify-content:center}
      #cd-tpl-dlg .ct-toolbar{display:flex;align-items:center;gap:10px;padding:11px 18px;background:#0f1320;border-bottom:1px solid #232b42;flex-wrap:wrap}
      #cd-tpl-dlg .ct-search{flex:1 1 210px;height:32px;padding:0 11px;border-radius:8px;border:1px solid #2f3854;background:#0a0d16;color:#fff;font-size:12.5px}
      #cd-tpl-dlg .ct-search:focus{outline:none;border-color:#7c5cff}
      #cd-tpl-dlg .ct-filters{display:inline-flex;gap:3px;padding:3px;border-radius:9px;background:#090c14;border:1px solid #262e45}
      #cd-tpl-dlg .ct-filters button{height:26px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:#98a3c2;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}
      #cd-tpl-dlg .ct-filters button:hover{color:#fff}
      #cd-tpl-dlg .ct-filters button.active{background:#232a42;color:#00d1ff}
      #cd-tpl-dlg .ct-drop-hint{font-size:11.5px;color:#7883a3;white-space:nowrap}
      #cd-tpl-dlg .ct-scroll{padding:16px 18px 20px;overflow-y:auto;display:grid;gap:18px;flex:1;min-height:0}
      #cd-tpl-dlg .ct-sec{display:grid;gap:10px}
      #cd-tpl-dlg .ct-sec-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      #cd-tpl-dlg .ct-sec-head h4{margin:0;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#9aa7c7;display:flex;align-items:center;gap:7px}
      #cd-tpl-dlg .ct-sec-head small{color:#7883a3;font-size:11.5px}
      #cd-tpl-dlg .ct-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(265px,1fr));gap:12px}
      #cd-tpl-dlg .ct-card{border-radius:11px;overflow:hidden;border:1px solid #29324b;background:#141928;display:flex;flex-direction:column;transition:border-color .14s,transform .12s,box-shadow .14s}
      #cd-tpl-dlg .ct-card:hover{border-color:#4d5c85}
      #cd-tpl-dlg .ct-card.live{border-color:#00d1ff;box-shadow:0 0 0 1px rgba(0,209,255,.38),0 10px 26px -14px rgba(0,209,255,.55)}
      #cd-tpl-dlg .ct-thumb{position:relative;aspect-ratio:16/9;background:#090c14;cursor:pointer;overflow:hidden}
      #cd-tpl-dlg .ct-thumb canvas{width:100%;height:100%;display:block}
      #cd-tpl-dlg .ct-badge{position:absolute;top:8px;left:8px;font:800 10px/1 system-ui;padding:4px 7px;border-radius:99px;letter-spacing:.04em;backdrop-filter:blur(6px)}
      #cd-tpl-dlg .ct-badge.saved{background:rgba(0,209,255,.2);border:1px solid rgba(0,209,255,.45);color:#b8f3ff}
      #cd-tpl-dlg .ct-badge.base{background:rgba(124,92,255,.22);border:1px solid rgba(124,92,255,.45);color:#e4ddff}
      #cd-tpl-dlg .ct-badge.live{left:auto;right:8px;background:#00d1ff;color:#05151e;border:0}
      #cd-tpl-dlg .ct-meta{padding:10px 11px;display:grid;gap:9px;flex:1}
      #cd-tpl-dlg .ct-name-row{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:24px}
      #cd-tpl-dlg .ct-name{font-size:13.5px;font-weight:700;color:#f5f6fa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
      #cd-tpl-dlg .ct-name.editable{cursor:text;border-radius:5px;padding:2px 4px;margin:-2px -4px}
      #cd-tpl-dlg .ct-name.editable:hover{background:rgba(255,255,255,.06)}
      #cd-tpl-dlg .ct-rename-input{flex:1;height:26px;padding:0 7px;border-radius:6px;border:1px solid #00d1ff;background:#0a0d16;color:#fff;font-size:13px;font-weight:700;min-width:0}
      #cd-tpl-dlg .ct-acts{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
      #cd-tpl-dlg .ct-acts .ct-air{flex:1 1 auto;min-width:74px}
      #cd-tpl-dlg .ct-empty{padding:18px;border:1px dashed #2e3752;border-radius:10px;background:#101524;color:#98a3c2;font-size:12.5px;text-align:center;line-height:1.5}
      #cd-tpl-dlg .ct-empty b{color:#eef2ff}
      #cd-tpl-dlg .ct-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:31px;padding:0 11px;border-radius:8px;border:1px solid #323b57;background:#1a2034;color:#eef2ff;font:700 12px/1 system-ui,sans-serif;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s}
      #cd-tpl-dlg .ct-btn:hover{background:#252d47;border-color:#53628e}
      #cd-tpl-dlg .ct-btn.sm{height:27px;padding:0 8px;font-size:11.5px}
      #cd-tpl-dlg .ct-btn.primary{border:0;background:linear-gradient(135deg,#7c5cff,#6240eb);color:#fff}
      #cd-tpl-dlg .ct-btn.primary:hover{filter:brightness(1.08)}
      #cd-tpl-dlg .ct-btn.cyan{border-color:#00d1ff;background:rgba(0,209,255,.16);color:#c8f7ff}
      #cd-tpl-dlg .ct-btn.danger{border-color:rgba(239,68,68,.55);background:rgba(239,68,68,.16);color:#fecaca}
      #cd-tpl-dlg .ct-btn.danger:hover{background:#dc2626;color:#fff;border-color:#ef4444}
      #cd-tpl-dlg .ct-btn.ghost{border-color:transparent;background:transparent;color:#9aa7c7;padding:0 6px}
      #cd-tpl-dlg .ct-btn.ghost:hover{background:rgba(255,255,255,.07);color:#fff}
      @media(max-width:680px){#cd-tpl-dlg .ct-drop-hint{display:none}#cd-tpl-dlg .ct-grid{grid-template-columns:1fr}}
    `;
    document.head.appendChild(st);
  }

  window.saveUserTemplate = async function saveUserTemplate(tpl) {
    if (!window.Designer?.validate) throw new Error('Designer indisponível.');
    const v = window.Designer.validate(tpl);
    await window.Designer.warm?.(v);
    const idx = library.findIndex((x) => x.id === v.id);
    if (idx >= 0) library[idx] = v;
    else library.unshift(v);
    persist();
    if (activeTpl?.id === v.id) activeTpl = v;
    syncHeaderDot();
    window.toast?.(`Template "${v.name}" salvo!`);
    if (dlgEl?.open) renderList();
    return v;
  };

  function air(tpl) {
    if (!tpl) { clear(); return; }
    if (activeTpl?.id === tpl.id) { clear(); return; }
    activeTpl = tpl;
    activeStart = performance.now();
    window.Designer?.warm?.(tpl).catch(() => {});
    syncHeaderDot();
    window.toast?.(`Template no ar: ${tpl.name}`);
    if (dlgEl?.open) renderList();
  }

  function setQuickGc({ title, subtitle, show } = {}) {
    if (title !== undefined) quickGc.title = String(title || '').trim().slice(0, 60);
    if (subtitle !== undefined) quickGc.subtitle = String(subtitle || '').trim().slice(0, 80);
    if (show !== undefined) {
      quickGc.show = !!show && !!(quickGc.title || quickGc.subtitle);
      if (quickGc.show) quickGc.startAt = performance.now();
    }
    syncHeaderDot();
    if (dlgEl?.open) syncQuickGcUi();
    return { ...quickGc };
  }

  function clear() {
    activeTpl = null;
    quickGc.show = false;
    syncHeaderDot();
    if (dlgEl?.open) renderList();
  }

  function rename(id, nextName) {
    const clean = String(nextName || '').trim().slice(0, 64);
    if (!clean) { window.toast?.('Digite um nome válido.'); return false; }
    const item = library.find((x) => x.id === id);
    if (!item) return false;
    item.name = clean;
    if (activeTpl?.id === id) activeTpl = item;
    persist();
    syncHeaderDot();
    window.toast?.(`Template renomeado para "${clean}".`);
    return true;
  }

  function remove(id) {
    const before = library.length;
    library = library.filter((x) => x.id !== id);
    if (library.length === before) return false;
    if (activeTpl?.id === id) activeTpl = null;
    confirmDeleteId = null;
    persist();
    syncHeaderDot();
    if (dlgEl?.open) renderList();
    window.toast?.('Template excluído.');
    return true;
  }

  function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportAll() {
    if (!library.length) { window.toast?.('Nenhum template salvo para exportar.'); return false; }
    downloadJson({ schema: 'castar-designer-pack-1', exportedAt: new Date().toISOString(), templates: library }, `castar-templates-${library.length}.json`);
    window.toast?.(`${library.length} template(s) exportado(s)!`);
    return true;
  }

  async function importJsonText(text) {
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.templates)
        ? parsed.templates
        : [parsed];
    let ok = 0;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const copy = { ...raw, id: freshUuid(), version: raw.version || 1 };
      await window.saveUserTemplate(copy);
      ok++;
    }
    if (!ok) throw new Error('Arquivo JSON sem templates válidos.');
    if (ok > 1) window.toast?.(`${ok} templates importados com sucesso!`);
    return ok;
  }

  function drawQuickGc(ctx, now) {
    if (!quickGc.show || (!quickGc.title && !quickGc.subtitle)) return false;
    const t = Math.max(0, (now - quickGc.startAt) / 1000);
    const e = Math.min(1, t / 0.42);
    const ease = 1 - Math.pow(1 - e, 3);
    const title = quickGc.title || quickGc.subtitle;
    const sub = quickGc.title ? quickGc.subtitle : '';

    ctx.save();
    ctx.globalAlpha = ease;
    const slideX = (1 - ease) * -36;
    const x = 62 + slideX;
    const y = sub ? 598 : 614;
    ctx.font = '800 32px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(title).width;
    ctx.font = '500 20px Inter, system-ui, sans-serif';
    const sw = sub ? ctx.measureText(sub).width : 0;
    const w = Math.max(240, Math.min(820, Math.max(tw, sw) + 58));
    const h = sub ? 86 : 56;

    ctx.shadowColor = 'rgba(0,0,0,.48)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = 'rgba(11, 14, 24, 0.90)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

    const barG = ctx.createLinearGradient(0, y, 0, y + h);
    barG.addColorStop(0, '#00d1ff');
    barG.addColorStop(1, '#7c5cff');
    ctx.fillStyle = barG;
    ctx.beginPath();
    ctx.roundRect(x, y, 8, h, [10, 0, 0, 10]);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 32px Inter, system-ui, sans-serif';
    ctx.fillText(title, x + 24, y + (sub ? 13 : 12), w - 42);
    if (sub) {
      ctx.fillStyle = '#9eeeff';
      ctx.font = '600 20px Inter, system-ui, sans-serif';
      ctx.fillText(sub, x + 24, y + 52, w - 42);
    }
    ctx.restore();
    return true;
  }

  function draw(ctx, now = performance.now()) {
    let drew = false;
    if (activeTpl && window.Designer?.render) {
      const elapsed = Math.max(0, (now - activeStart) / 1000);
      const p = typeof project !== 'undefined' ? project : { sides: [{ list: [{}], active: 0 }, { list: [{}], active: 0 }], side: 0, color: '#7c5cff' };
      try {
        ctx.save();
        window.Designer.render(ctx, activeTpl, now / 1000, elapsed, p);
        ctx.restore();
        drew = true;
      } catch {}
    }
    if (drawQuickGc(ctx, now)) drew = true;
    return drew;
  }

  function syncQuickGcUi() {
    if (!dlgEl) return;
    const goBtn = dlgEl.querySelector('#ct-qgc-go');
    const inp = dlgEl.querySelector('#ct-qgc-in');
    if (goBtn) {
      goBtn.textContent = quickGc.show ? '■ Tirar GC' : '▶ Subir GC';
      goBtn.classList.toggle('danger', !!quickGc.show);
      goBtn.classList.toggle('cyan', !quickGc.show);
    }
    if (inp && document.activeElement !== inp && (quickGc.title || quickGc.subtitle) && !inp.value) {
      inp.value = quickGc.subtitle ? `${quickGc.title} | ${quickGc.subtitle}` : quickGc.title;
    }
  }

  function ensureDialog() {
    if (dlgEl) return dlgEl;
    injectStyles();
    const d = document.createElement('dialog');
    d.id = 'cd-tpl-dlg';
    d.innerHTML = `
      <div class="ct-head">
        <h3 class="ct-title">Templates</h3>
        <span class="ct-status" id="ct-status">0 salvos</span>
        <div class="ct-head-acts">
          <button type="button" class="ct-btn danger" id="ct-clear" hidden>■ Tirar do ar</button>
          <button type="button" class="ct-btn sm" id="ct-exp-all" title="Baixar todos os seus templates salvos em um único arquivo JSON">Exportar todos</button>
          <label class="ct-btn sm" title="Importar 1 template ou pacote JSON">Importar JSON<input type="file" id="ct-imp" accept="application/json,.json" multiple hidden></label>
          <button type="button" class="ct-btn primary" id="ct-new">+ Novo template</button>
          <button type="button" class="ct-btn ghost" id="ct-close" aria-label="Fechar">✕</button>
        </div>
      </div>
      <div class="ct-qgc">
        <span class="ct-qgc-lbl">GC Rápido</span>
        <input type="text" id="ct-qgc-in" placeholder="Nome | Cargo (Enter sobe direto no ar)" maxlength="110">
        <button type="button" class="ct-btn sm cyan" id="ct-qgc-go">▶ Subir GC</button>
      </div>
      <div class="ct-toolbar">
        <input type="search" class="ct-search" id="ct-search" placeholder="Buscar template por nome…" aria-label="Buscar template">
        <div class="ct-filters" role="tablist" aria-label="Filtrar templates">
          <button type="button" data-filter="all" class="active">Todos</button>
          <button type="button" data-filter="saved">Salvos</button>
          <button type="button" data-filter="base">Base</button>
          <button type="button" data-filter="live">No ar</button>
        </div>
        <span class="ct-drop-hint">Arraste um .json para importar</span>
      </div>
      <div class="ct-scroll" id="ct-scroll"></div>
    `;
    document.body.appendChild(d);
    dlgEl = d;

    d.querySelector('#ct-close').onclick = () => d.close();
    d.onclick = (e) => { if (e.target === d) d.close(); };
    d.querySelector('#ct-clear').onclick = () => clear();
    d.querySelector('#ct-exp-all').onclick = () => exportAll();
    d.querySelector('#ct-new').onclick = () => {
      d.close();
      const want = window.CastArVirtualSet?.isActive?.() ? 'Apresentador' : 'Placar compacto';
      const base = window.Designer?.presets?.()?.find?.((p) => p.name === want) || window.Designer?.starter?.();
      window.Designer?.open?.(toEditableTemplate(base));
    };

    const fireQgc = (toggleOff) => {
      if (toggleOff && quickGc.show) { setQuickGc({ show: false }); return; }
      const raw = (d.querySelector('#ct-qgc-in')?.value || '').trim();
      if (!raw) { window.toast?.('Digite "Nome | Cargo" para subir o GC rápido.'); return; }
      const parts = raw.split('|');
      setQuickGc({ title: parts[0]?.trim() || '', subtitle: parts.slice(1).join(' | ').trim(), show: true });
    };
    d.querySelector('#ct-qgc-go').onclick = () => fireQgc(true);
    d.querySelector('#ct-qgc-in').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); fireQgc(false); }
    });

    d.querySelector('#ct-search').oninput = (e) => {
      searchQuery = String(e.target.value || '').trim().toLowerCase();
      renderList();
    };
    d.querySelectorAll('[data-filter]').forEach((b) => {
      b.onclick = () => {
        filterMode = b.dataset.filter;
        d.querySelectorAll('[data-filter]').forEach((x) => x.classList.toggle('active', x === b));
        renderList();
      };
    });

    const handleFiles = async (files) => {
      let total = 0;
      for (const f of files) {
        if (!f) continue;
        try { total += await importJsonText(await f.text()); }
        catch (err) { window.toast?.(err.message || `Falha ao importar ${f.name}.`); }
      }
      if (total > 0) renderList();
    };
    d.querySelector('#ct-imp').onchange = async (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = '';
      if (files.length) await handleFiles(files);
    };
    d.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); d.classList.add('is-drop'); }
    });
    d.addEventListener('dragleave', (e) => {
      if (e.target === d) d.classList.remove('is-drop');
    });
    d.addEventListener('drop', async (e) => {
      d.classList.remove('is-drop');
      const files = [...(e.dataTransfer?.files || [])].filter((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
      if (!files.length) return;
      e.preventDefault();
      await handleFiles(files);
    });
    d.addEventListener('cancel', (e) => {
      if (renamingId || confirmDeleteId) {
        e.preventDefault();
        renamingId = null;
        confirmDeleteId = null;
        renderList();
      }
    });
    d.addEventListener('close', () => {
      renamingId = null;
      confirmDeleteId = null;
      d.classList.remove('is-drop');
    });

    return d;
  }

  function makeCard(o, custom, bg, p) {
    const isLive = activeTpl?.id === o.id;
    const isRenaming = custom && renamingId === o.id;
    const isConfirmDel = custom && confirmDeleteId === o.id;
    const card = document.createElement('article');
    card.className = `ct-card${isLive ? ' live' : ''}`;
    const safeName = String(o.name || 'Template').replace(/[<&>"]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));

    card.innerHTML = `
      <div class="ct-thumb" title="Clique para ${isLive ? 'tirar do ar' : 'exibir no ar'}">
        <canvas width="384" height="216"></canvas>
        <span class="ct-badge ${custom ? 'saved' : 'base'}">${custom ? 'SALVO' : 'BASE'}</span>
        ${isLive ? '<span class="ct-badge live">NO AR</span>' : ''}
      </div>
      <div class="ct-meta">
        <div class="ct-name-row">
          ${isRenaming
            ? `<input type="text" class="ct-rename-input" value="${safeName}" maxlength="64" aria-label="Novo nome">`
            : `<strong class="ct-name${custom ? ' editable' : ''}" title="${custom ? 'Clique para renomear' : safeName}">${safeName}</strong>${custom ? `<button type="button" class="ct-btn ghost sm" data-act="rename" title="Renomear" aria-label="Renomear">✎</button>` : ''}`}
        </div>
        <div class="ct-acts">
          <button type="button" class="ct-btn sm ct-air ${isLive ? 'danger' : 'cyan'}" data-act="air">${isLive ? '■ Ocultar' : '▶ Exibir'}</button>
          <button type="button" class="ct-btn sm" data-act="edit" title="${custom ? 'Editar no Criador' : 'Criar uma versão editável a partir deste modelo'}">Editar</button>
          <button type="button" class="ct-btn sm" data-act="dup" title="Duplicar para Meus templates">Duplicar</button>
          ${custom ? `
            <button type="button" class="ct-btn sm ghost" data-act="exp" title="Exportar JSON">⬇</button>
            ${isConfirmDel
              ? `<button type="button" class="ct-btn sm danger" data-act="del-yes">Confirmar</button><button type="button" class="ct-btn sm" data-act="del-no">Não</button>`
              : `<button type="button" class="ct-btn sm ghost" data-act="del" title="Excluir template" aria-label="Excluir template">✕</button>`}
          ` : ''}
        </div>
      </div>
    `;

    const cv = card.querySelector('canvas');
    const c = cv.getContext('2d');
    if (bg && bg.width) c.drawImage(bg, 0, 0, cv.width, cv.height);
    window.Designer?.warm?.(o).then(() => {
      if (!card.isConnected) return;
      c.save();
      c.scale(cv.width / 1280, cv.height / 720);
      window.Designer.render(c, o, 0, 12, p);
      c.restore();
    }).catch(() => {});

    card.querySelector('.ct-thumb').onclick = () => air(o);
    card.querySelector('[data-act="air"]').onclick = () => air(o);
    card.querySelector('[data-act="edit"]').onclick = () => {
      dlgEl.close();
      const editable = custom ? structuredClone(o) : toEditableTemplate(o);
      if (!custom) editable.name = `${o.name || 'Template'} (meu)`.slice(0, 64);
      window.Designer?.open?.(editable);
    };
    card.querySelector('[data-act="dup"]').onclick = async () => {
      const cloned = toEditableTemplate(o);
      cloned.name = `${o.name || 'Template'} · cópia`.slice(0, 64);
      await window.saveUserTemplate(cloned);
    };

    if (custom) {
      if (isRenaming) {
        const inp = card.querySelector('.ct-rename-input');
        const commit = () => {
          const val = inp.value.trim();
          renamingId = null;
          if (val && val !== o.name) rename(o.id, val);
          renderList();
        };
        setTimeout(() => { inp.focus(); inp.select(); }, 0);
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renamingId = null; renderList(); }
        });
        inp.addEventListener('blur', commit);
      } else {
        const startRename = () => { renamingId = o.id; confirmDeleteId = null; renderList(); };
        card.querySelector('.ct-name')?.addEventListener('click', startRename);
        card.querySelector('[data-act="rename"]')?.addEventListener('click', startRename);
      }
      card.querySelector('[data-act="exp"]').onclick = () => {
        downloadJson(o, `${(o.name || 'template').replace(/[^a-z0-9_-]+/gi, '_')}.json`);
      };
      const delBtn = card.querySelector('[data-act="del"]');
      if (delBtn) delBtn.onclick = () => { confirmDeleteId = o.id; renamingId = null; renderList(); };
      const delYes = card.querySelector('[data-act="del-yes"]');
      if (delYes) delYes.onclick = () => remove(o.id);
      const delNo = card.querySelector('[data-act="del-no"]');
      if (delNo) delNo.onclick = () => { confirmDeleteId = null; renderList(); };
    }
    return card;
  }

  function renderList() {
    if (!dlgEl) return;
    const scroll = dlgEl.querySelector('#ct-scroll');
    const st = dlgEl.querySelector('#ct-status');
    const clr = dlgEl.querySelector('#ct-clear');
    const expAll = dlgEl.querySelector('#ct-exp-all');
    const presets = stablePresets();

    const liveLabel = activeTpl ? `No ar: ${activeTpl.name}` : (quickGc.show ? `GC no ar: ${quickGc.title || quickGc.subtitle}` : `${library.length} salvo(s) · ${presets.length} modelo(s) base`);
    st.textContent = liveLabel;
    st.classList.toggle('live', !!activeTpl || !!quickGc.show);
    clr.hidden = !activeTpl && !quickGc.show;
    expAll.disabled = library.length === 0;
    syncQuickGcUi();

    const match = (o) => {
      if (searchQuery && !String(o.name || '').toLowerCase().includes(searchQuery)) return false;
      if (filterMode === 'live') return activeTpl?.id === o.id;
      return true;
    };

    const showSaved = filterMode === 'all' || filterMode === 'saved' || filterMode === 'live';
    const showBase = filterMode === 'all' || filterMode === 'base' || filterMode === 'live';
    const savedItems = showSaved ? library.filter(match) : [];
    const baseItems = showBase ? presets.filter(match) : [];

    scroll.innerHTML = '';
    const bg = document.getElementById('out');
    const p = typeof project !== 'undefined' ? project : { sides: [{ list: [{}], active: 0 }, { list: [{}], active: 0 }], side: 0, color: '#7c5cff' };

    const addSection = (title, meta, items, isCustom, emptyMsg) => {
      const sec = document.createElement('section');
      sec.className = 'ct-sec';
      sec.innerHTML = `<div class="ct-sec-head"><h4>${title}</h4><small>${meta}</small></div>`;
      if (!items.length) {
        if (emptyMsg) sec.insertAdjacentHTML('beforeend', `<div class="ct-empty">${emptyMsg}</div>`);
        scroll.appendChild(sec);
        return;
      }
      const grid = document.createElement('div');
      grid.className = 'ct-grid';
      for (const o of items) grid.appendChild(makeCard(o, isCustom, bg, p));
      sec.appendChild(grid);
      scroll.appendChild(sec);
    };

    if (showSaved) {
      const empty = filterMode === 'live'
        ? ''
        : searchQuery
          ? 'Nenhum template salvo corresponde à busca.'
          : 'Nenhum template salvo ainda. Clique em <b>Editar</b> em qualquer modelo base abaixo ou em <b>+ Novo template</b> para criar o seu.';
      addSection('Meus templates', `${savedItems.length} item(ns)`, savedItems, true, empty);
    }
    if (showBase && !(filterMode === 'live' && !baseItems.length)) {
      addSection('Modelos prontos (base)', `${baseItems.length} item(ns)`, baseItems, false, searchQuery ? 'Nenhum modelo base corresponde à busca.' : '');
    }
    if (filterMode === 'live' && !savedItems.length && !baseItems.length) {
      scroll.innerHTML = `<div class="ct-empty">Nenhum template está no ar agora. Escolha um template na aba <b>Todos</b> ou use o <b>GC Rápido</b> acima.</div>`;
    }
  }

  function openManager() {
    const d = ensureDialog();
    renderList();
    if (!d.open) d.showModal();
  }

  function stablePresets() {
    const arr = (window.Designer?.presets?.() || []).filter((p) => p.layers?.length);
    return arr.map((p, i) => ({ ...p, id: `preset:${i}:${String(p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}` }));
  }

  window.CastArTemplates = {
    openManager,
    air,
    clear,
    draw,
    setQuickGc,
    getQuickGc: () => ({ ...quickGc }),
    activeId: () => activeTpl?.id || null,
    isLive: () => !!activeTpl || !!quickGc.show,
    list: () => [...library],
    allPresets: stablePresets,
    rename,
    remove,
    exportAll,
    importJsonText,
  };
})();

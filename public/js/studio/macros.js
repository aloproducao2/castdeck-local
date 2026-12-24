// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Macros / Sequências de 1 clique (Pacote B):
//  - Cada macro é uma lista visual de passos (sem código):
//      • scene_cut / scene_auto: corta ou dissolve para uma cena
//      • pad: dispara um som do Pad (por nome ou índice)
//      • wait: espera N ms
//      • bgm_vol / bgm_mute: ajusta trilha sonora
//      • gc_show / gc_off: sobe ou tira um GC do ar
//      • safe: ativa/desativa Cena Segura
//  - Persistidas em S.brand.macros (salvas junto com o estúdio).
//  - Acionáveis pelo botão de Macros, Ctrl+K, atalho de teclado, MIDI ou API (/action).

const T = (s) => window.CDi18n?.t(s) ?? s;

const STEP_TYPES = [
  ['scene_cut', 'Cortar para cena'],
  ['scene_auto', 'Dissolver (AUTO) p/ cena'],
  ['wait', 'Esperar (ms)'],
  ['gc_show', 'Subir GC'],
  ['gc_off', 'Tirar GC do ar'],
  ['pad', 'Tocar áudio do Pad'],
  ['bgm_vol', 'Volume da trilha (%)'],
  ['bgm_mute', 'Silenciar / ligar trilha'],
  ['safe', 'Cena Segura'],
];

export function createMacros({ S, $, esc, toast, modal, confirmDialog, saveStudio, getProductionScenes, toggleBanner, mixer, playPad, setSafeMode }) {
  let runningId = null;
  let abortCtrl = null;

  const list = () => {
    if (!Array.isArray(S.brand.macros)) S.brand.macros = [];
    return S.brand.macros;
  };

  function newId() {
    return 'mac_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function stepSummary(st) {
    const prod = getProductionScenes?.();
    const scList = prod?.list?.() || S.brand.scenes || [];
    if (st.type === 'scene_cut' || st.type === 'scene_auto') {
      const sc = scList.find((x) => x.id === st.target);
      return `${st.type === 'scene_cut' ? T('Cortar para') : T('Dissolver para')}: ${sc?.name || st.target || '?'}`;
    }
    if (st.type === 'wait') return `${T('Esperar')} ${Number(st.ms) || 1000} ms`;
    if (st.type === 'gc_show') {
      const bn = (S.banners || []).find((x) => x.id === st.target);
      return `${T('Subir GC')}: ${bn?.title || st.target || '?'}`;
    }
    if (st.type === 'gc_off') return T('Tirar GC do ar');
    if (st.type === 'pad') return `${T('Tocar Pad')}: #${(Number(st.index) || 0) + 1}${st.label ? ' ' + st.label : ''}`;
    if (st.type === 'bgm_vol') return `${T('Trilha')} → ${Math.round(Number(st.value) || 0)}%`;
    if (st.type === 'bgm_mute') return st.value ? T('Silenciar trilha') : T('Ligar trilha');
    if (st.type === 'safe') return st.value ? T('Ativar Cena Segura') : T('Sair da Cena Segura');
    return st.type;
  }

  const sleep = (ms, signal) => new Promise((resolve) => {
    const id = setTimeout(resolve, Math.max(0, Math.min(60000, Number(ms) || 0)));
    signal?.addEventListener('abort', () => { clearTimeout(id); resolve(); }, { once: true });
  });

  async function run(idOrObj) {
    const mac = typeof idOrObj === 'string' ? list().find((m) => m.id === idOrObj) : idOrObj;
    if (!mac) return false;
    if (runningId) {
      abortCtrl?.abort();
      runningId = null;
      abortCtrl = null;
    }
    const ctrl = new AbortController();
    runningId = mac.id;
    abortCtrl = ctrl;
    toast?.(`${T('Executando macro')}: ${mac.name}`, 'ok');
    const prod = getProductionScenes?.();
    for (const st of mac.steps || []) {
      if (ctrl.signal.aborted) break;
      try {
        if (st.type === 'scene_cut' || st.type === 'scene_auto') {
          if (st.target && prod?.activateById) {
            prod.activateById(st.target, { cut: st.type === 'scene_cut' });
          } else if (st.target) {
            const idx = (prod?.list?.() || S.brand.scenes || []).findIndex((x) => x.id === st.target);
            if (idx >= 0) prod?.preview?.(idx);
          }
        } else if (st.type === 'wait') {
          await sleep(st.ms ?? 1000, ctrl.signal);
        } else if (st.type === 'gc_show') {
          if (st.target) {
            if (S.activeBanner && S.activeBanner !== st.target) toggleBanner?.(S.activeBanner);
            if (S.activeBanner !== st.target) toggleBanner?.(st.target);
          }
        } else if (st.type === 'gc_off') {
          if (S.activeBanner) toggleBanner?.(S.activeBanner);
        } else if (st.type === 'pad') {
          playPad?.(Number(st.index) || 0, st.label || '');
        } else if (st.type === 'bgm_vol') {
          const v = Math.max(0, Math.min(1, (Number(st.value) || 0) / 100));
          mixer?.setVolume?.('music:ambient', v);
        } else if (st.type === 'bgm_mute') {
          mixer?.setMuted?.('music:ambient', !!st.value);
        } else if (st.type === 'safe') {
          setSafeMode?.(!!st.value);
        }
      } catch (e) {
        console.warn('[macro] erro no passo:', st, e);
      }
    }
    if (runningId === mac.id) {
      runningId = null;
      abortCtrl = null;
    }
    return true;
  }

  function stepValueHtml(st, idx) {
    const prod = getProductionScenes?.();
    const scList = prod?.list?.() || S.brand.scenes || [];
    const banners = S.banners || [];
    if (st.type === 'scene_cut' || st.type === 'scene_auto') {
      const opts = scList.map((sc) => `<option value="${esc(sc.id)}" ${sc.id === st.target ? 'selected' : ''}>${esc(sc.name)}</option>`).join('');
      return `<select class="input sm" data-ms-val="${idx}">${opts || `<option value="">${T('Sem cenas')}</option>`}</select>`;
    }
    if (st.type === 'wait') {
      return `<input class="input sm" type="number" min="50" max="60000" step="100" value="${Number(st.ms) || 1000}" data-ms-ms="${idx}" style="width:96px"> <small>ms</small>`;
    }
    if (st.type === 'gc_show') {
      const opts = banners.map((b) => `<option value="${esc(b.id)}" ${b.id === st.target ? 'selected' : ''}>${esc(b.title)}</option>`).join('');
      return `<select class="input sm" data-ms-val="${idx}">${opts || `<option value="">${T('Sem GCs')}</option>`}</select>`;
    }
    if (st.type === 'pad') {
      return `<input class="input sm" type="number" min="1" max="32" value="${(Number(st.index) || 0) + 1}" data-ms-pad="${idx}" style="width:72px" title="${T('Número do botão no Pad')}">`;
    }
    if (st.type === 'bgm_vol') {
      return `<input class="input sm" type="number" min="0" max="100" value="${Math.round(Number(st.value) ?? 20)}" data-ms-num="${idx}" style="width:76px"> <small>%</small>`;
    }
    if (st.type === 'bgm_mute') {
      return `<select class="input sm" data-ms-bool="${idx}"><option value="1" ${st.value ? 'selected' : ''}>${T('Silenciar')}</option><option value="0" ${!st.value ? 'selected' : ''}>${T('Ligar áudio')}</option></select>`;
    }
    if (st.type === 'safe') {
      return `<select class="input sm" data-ms-bool="${idx}"><option value="1" ${st.value ? 'selected' : ''}>${T('Ativar')}</option><option value="0" ${!st.value ? 'selected' : ''}>${T('Desativar')}</option></select>`;
    }
    return `<span class="hint">—</span>`;
  }

  function openEditor(macId = null) {
    const existing = macId ? list().find((m) => m.id === macId) : null;
    const draft = existing
      ? { id: existing.id, name: existing.name, color: existing.color || '#7c5cff', steps: (existing.steps || []).map((s) => ({ ...s })) }
      : { id: newId(), name: T('Abertura'), color: '#7c5cff', steps: [{ type: 'wait', ms: 1000 }] };

    modal(`<div class="mac-editor">
      <h3>${existing ? T('Editar Macro') : T('Nova Macro')}</h3>
      <div class="row" style="gap:8px;margin-bottom:10px">
        <input class="input" id="mac-name" value="${esc(draft.name)}" placeholder="${T('Nome da macro (ex.: Abertura)')}" maxlength="32" style="flex:1">
        <input type="color" id="mac-color" value="${esc(draft.color)}" title="${T('Cor do botão')}" style="width:40px;height:36px;padding:2px;border-radius:8px;border:1px solid var(--line-strong);background:transparent">
      </div>
      <div class="mac-steps" id="mac-steps"></div>
      <div class="row" style="gap:8px;margin-top:10px;justify-content:space-between;flex-wrap:wrap">
        <button type="button" class="btn sm" id="mac-add-step">+ ${T('Adicionar passo')}</button>
        <div class="row" style="gap:8px">
          <button type="button" class="btn sm ghost" id="mac-test">▶ ${T('Testar')}</button>
          <button type="button" class="btn sm primary" id="mac-save">${T('Salvar macro')}</button>
        </div>
      </div>
    </div>`, {
      onMount(m, close) {
        const stepsEl = $('#mac-steps', m);
        const syncDraft = () => {
          draft.name = $('#mac-name', m)?.value?.trim() || draft.name;
          draft.color = $('#mac-color', m)?.value || draft.color;
        };
        const paintSteps = () => {
          if (!draft.steps.length) {
            stepsEl.innerHTML = `<div class="hint" style="padding:10px 0">${T('Nenhum passo ainda. Clique em "+ Adicionar passo".')}</div>`;
            return;
          }
          stepsEl.innerHTML = draft.steps.map((st, i) => `
            <div class="mac-step-row" data-si="${i}">
              <span class="mac-step-n">${i + 1}</span>
              <select class="input sm" data-ms-type="${i}">${STEP_TYPES.map(([k, lbl]) => `<option value="${k}" ${st.type === k ? 'selected' : ''}>${esc(T(lbl))}</option>`).join('')}</select>
              <div class="mac-step-val">${stepValueHtml(st, i)}</div>
              <button type="button" class="btn sm ghost icon" data-ms-up="${i}" ${i === 0 ? 'disabled' : ''} title="${T('Subir')}">▲</button>
              <button type="button" class="btn sm ghost icon" data-ms-dn="${i}" ${i === draft.steps.length - 1 ? 'disabled' : ''} title="${T('Descer')}">▼</button>
              <button type="button" class="btn sm ghost icon" data-ms-del="${i}" title="${T('Remover')}">✕</button>
            </div>`).join('');
        };
        stepsEl.addEventListener('change', (e) => {
          const ty = e.target.closest('[data-ms-type]');
          if (ty) {
            const i = +ty.dataset.msType;
            const type = ty.value;
            const next = { type };
            if (type === 'wait') next.ms = 1000;
            if (type === 'bgm_vol') next.value = 15;
            if (type === 'bgm_mute' || type === 'safe') next.value = true;
            if (type === 'pad') next.index = 0;
            if (type === 'scene_cut' || type === 'scene_auto') {
              const first = (getProductionScenes?.()?.list?.() || S.brand.scenes || [])[0];
              next.target = first?.id || '';
            }
            if (type === 'gc_show') {
              next.target = (S.banners || [])[0]?.id || '';
            }
            draft.steps[i] = next;
            paintSteps();
            return;
          }
          const selVal = e.target.closest('[data-ms-val]');
          if (selVal) draft.steps[+selVal.dataset.msVal].target = selVal.value;
          const ms = e.target.closest('[data-ms-ms]');
          if (ms) draft.steps[+ms.dataset.msMs].ms = Math.max(50, Math.min(60000, +ms.value || 1000));
          const pad = e.target.closest('[data-ms-pad]');
          if (pad) draft.steps[+pad.dataset.msPad].index = Math.max(0, (+pad.value || 1) - 1);
          const num = e.target.closest('[data-ms-num]');
          if (num) draft.steps[+num.dataset.msNum].value = Math.max(0, Math.min(100, +num.value || 0));
          const bool = e.target.closest('[data-ms-bool]');
          if (bool) draft.steps[+bool.dataset.msBool].value = bool.value === '1';
        });
        stepsEl.addEventListener('click', (e) => {
          const up = e.target.closest('[data-ms-up]');
          if (up) {
            const i = +up.dataset.msUp;
            if (i > 0) [draft.steps[i - 1], draft.steps[i]] = [draft.steps[i], draft.steps[i - 1]];
            paintSteps();
            return;
          }
          const dn = e.target.closest('[data-ms-dn]');
          if (dn) {
            const i = +dn.dataset.msDn;
            if (i < draft.steps.length - 1) [draft.steps[i], draft.steps[i + 1]] = [draft.steps[i + 1], draft.steps[i]];
            paintSteps();
            return;
          }
          const del = e.target.closest('[data-ms-del]');
          if (del) {
            draft.steps.splice(+del.dataset.msDel, 1);
            paintSteps();
          }
        });
        $('#mac-add-step', m).onclick = () => {
          const first = (getProductionScenes?.()?.list?.() || S.brand.scenes || [])[0];
          draft.steps.push(first ? { type: 'scene_auto', target: first.id } : { type: 'wait', ms: 1000 });
          paintSteps();
        };
        $('#mac-test', m).onclick = () => { syncDraft(); run(draft); };
        $('#mac-save', m).onclick = () => {
          syncDraft();
          const arr = list();
          const idx = arr.findIndex((x) => x.id === draft.id);
          if (idx >= 0) arr[idx] = draft;
          else arr.push(draft);
          saveStudio?.();
          close();
          toast?.(`${T('Macro salva')}: ${draft.name}`, 'ok');
          openManager();
        };
        paintSteps();
      },
    });
  }

  function openManager() {
    modal(`<div class="mac-mgr">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">⚡ ${T('Macros & Sequências')}</h3>
        <button type="button" class="btn sm primary" id="mac-new">+ ${T('Nova Macro')}</button>
      </div>
      <p class="hint" style="margin:0 0 10px">${T('Automatize sequências de 1 clique (corte, espera, GC, trilha, Pad). Também disponíveis no Ctrl+K, atalhos e MIDI.')}</p>
      <div class="mac-list" id="mac-list"></div>
    </div>`, {
      onMount(m, close) {
        const listEl = $('#mac-list', m);
        const paint = () => {
          const arr = list();
          if (!arr.length) {
            listEl.innerHTML = `<div class="empty" style="padding:18px 10px">${T('Nenhuma macro criada ainda. Crie uma sequência como "Abertura" ou "Intervalo".')}</div>`;
            return;
          }
          listEl.innerHTML = arr.map((mac) => `
            <div class="mac-card">
              <i class="mac-dot" style="background:${esc(mac.color || '#7c5cff')}"></i>
              <div class="mac-copy">
                <strong>${esc(mac.name)}</strong>
                <small>${(mac.steps || []).length} ${T('passos')} · ${esc((mac.steps || []).slice(0, 2).map(stepSummary).join(' → '))}</small>
              </div>
              <div class="row" style="gap:6px">
                <button type="button" class="btn sm primary" data-mr="${esc(mac.id)}">▶ ${T('Rodar')}</button>
                <button type="button" class="btn sm ghost" data-me="${esc(mac.id)}">${T('Editar')}</button>
                <button type="button" class="btn sm ghost icon" data-md="${esc(mac.id)}" title="${T('Apagar')}">🗑</button>
              </div>
            </div>`).join('');
        };
        $('#mac-new', m).onclick = () => { close(); openEditor(null); };
        listEl.addEventListener('click', async (e) => {
          const r = e.target.closest('[data-mr]');
          if (r) { close(); run(r.dataset.mr); return; }
          const ed = e.target.closest('[data-me]');
          if (ed) { close(); openEditor(ed.dataset.me); return; }
          const del = e.target.closest('[data-md]');
          if (del) {
            const mac = list().find((x) => x.id === del.dataset.md);
            if (!mac) return;
            if (!(await confirmDialog(`${T('Apagar macro')} "${mac.name}"?`, { ok: T('Apagar'), danger: true }))) return;
            const i = list().indexOf(mac);
            if (i >= 0) list().splice(i, 1);
            saveStudio?.();
            paint();
          }
        });
        paint();
      },
    });
  }

  return { list, run, openManager, openEditor, stepSummary };
}

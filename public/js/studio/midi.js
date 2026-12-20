// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Controlador MIDI global com aprendizado (MIDI Learn) integrado ao catálogo unificado de ações
// (Cenas, Fontes, Transformação, PGM/Corte, Layouts, GCs, Playout, Painéis e Ações ao vivo).

const STORAGE_KEY = 'castdeck.midi.global.v1';

const loadState = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { deviceId: '', mappings: {} };
    const parsed = JSON.parse(raw);
    return {
      deviceId: typeof parsed?.deviceId === 'string' ? parsed.deviceId : '',
      mappings: parsed?.mappings && typeof parsed.mappings === 'object' ? parsed.mappings : {},
    };
  } catch {
    return { deviceId: '', mappings: {} };
  }
};

const CAT_LABELS = {
  pgm: 'PGM / Mesa',
  cenas: 'Cenas',
  fontes: 'Fontes',
  transform: 'Transformação',
  layouts: 'Layouts',
  gcs: 'GCs',
  playout: 'Playout',
  paineis: 'Painéis',
  acoes: 'Ações ao vivo',
  midi: 'MIDI',
};
const CAT_ORDER = ['pgm', 'cenas', 'fontes', 'transform', 'layouts', 'gcs', 'playout', 'paineis', 'acoes', 'midi'];

const msgKey = (m) => `${m.ch}:${m.type}:${m.num}`;
const describe = (m) => {
  if (!m) return '—';
  return `CH ${m.ch + 1} · ${m.type === 'cc' ? 'CC' : 'Nota'} ${m.num}`;
};

export function createMidiController({ getActions, runAction, modal, esc, toast }) {
  const state = loadState();
  let access = null;
  let learnActionId = null;
  let lastMsgText = 'Nenhum sinal MIDI recebido ainda';
  let activeModal = null;
  const ccLastHigh = new Map(); // evita disparo repetido enquanto um knob/fader está >= 64

  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  };

  const supported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

  function bindInputs() {
    if (!access) return;
    for (const input of access.inputs.values()) {
      input.onmidimessage = (ev) => onMidiMessage(input, ev);
    }
  }

  function onMidiMessage(input, ev) {
    const data = ev?.data;
    if (!data || data.length < 2) return;
    if (state.deviceId && input.id !== state.deviceId) return;
    const status = data[0] & 0xf0;
    const ch = data[0] & 0x0f;
    const num = data[1];
    const val = data[2] ?? 0;

    let type = null;
    let trigger = false;
    if (status === 0x90) { // Note On
      type = 'note';
      trigger = val > 0;
    } else if (status === 0x80) { // Note Off
      return;
    } else if (status === 0xb0) { // Control Change
      type = 'cc';
      const k = `${input.id}:${ch}:cc:${num}`;
      const wasHigh = !!ccLastHigh.get(k);
      const isHigh = val >= 64;
      ccLastHigh.set(k, isHigh);
      trigger = isHigh && !wasHigh;
    } else {
      return;
    }

    lastMsgText = `${input.name || 'MIDI'} · CH ${ch + 1} · ${type === 'cc' ? 'CC' : 'Nota'} ${num} = ${val}`;
    updateModalStatus();

    if (learnActionId && trigger) {
      const mapping = { ch, type, num };
      const kNew = msgKey(mapping);
      for (const [aid, m] of Object.entries(state.mappings)) {
        if (m && msgKey(m) === kNew) delete state.mappings[aid];
      }
      state.mappings[learnActionId] = mapping;
      const mappedId = learnActionId;
      learnActionId = null;
      save();
      renderModalList();
      const label = getActions().find((a) => a.id === mappedId)?.label || mappedId;
      toast?.(`MIDI mapeado: ${describe(mapping)} → ${label}`, 'ok');
      return;
    }

    if (!trigger) return;
    const k = msgKey({ ch, type, num });
    for (const [actionId, m] of Object.entries(state.mappings)) {
      if (m && msgKey(m) === k) {
        runAction(actionId, { source: 'midi', value: val, channel: ch + 1 });
        break;
      }
    }
  }

  async function enable({ silent = false } = {}) {
    if (!supported()) {
      if (!silent) toast?.('Web MIDI não está disponível neste navegador (use Chrome/Edge/Desktop).', 'warn');
      return false;
    }
    try {
      access = await navigator.requestMIDIAccess({ sysex: false });
      bindInputs();
      access.onstatechange = () => {
        bindInputs();
        updateModalStatus();
      };
      updateModalStatus();
      if (!silent) {
        const n = access.inputs.size;
        toast?.(n ? `MIDI ativo (${n} controlador${n > 1 ? 'es' : ''}).` : 'MIDI ativo — conecte um controlador USB.', 'ok');
      }
      return true;
    } catch (e) {
      if (!silent) toast?.('Permissão MIDI negada ou indisponível.', 'err');
      return false;
    }
  }

  function updateModalStatus() {
    if (!activeModal) return;
    const sel = activeModal.querySelector('#cd-midi-dev');
    const st = activeModal.querySelector('#cd-midi-status');
    const last = activeModal.querySelector('#cd-midi-last');
    const btn = activeModal.querySelector('#cd-midi-enable');
    const inputs = access ? [...access.inputs.values()] : [];
    if (sel) {
      const cur = state.deviceId || '';
      sel.innerHTML = `<option value="">Todos os controladores</option>${inputs.map((i) => `<option value="${esc(i.id)}" ${i.id === cur ? 'selected' : ''}>${esc(i.name || i.id)}</option>`).join('')}`;
    }
    if (st) st.textContent = access ? (inputs.length ? `Conectado (${inputs.length})` : 'Nenhum dispositivo') : 'Desligado';
    if (st) st.classList.toggle('on', !!access && inputs.length > 0);
    if (btn) btn.textContent = access ? 'Reconectar' : 'Ativar MIDI';
    if (last) last.textContent = lastMsgText;
  }

  function renderModalList() {
    if (!activeModal) return;
    const box = activeModal.querySelector('#cd-midi-list');
    if (!box) return;
    const q = (activeModal.querySelector('#cd-midi-q')?.value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const actions = (getActions?.() || []).filter((a) => a.id !== 'midi.open');
    const filtered = q
      ? actions.filter((a) => norm(`${a.label} ${a.hint || ''} ${a.cat} ${a.aliases || ''} ${a.id}`).includes(q))
      : actions;
    if (!filtered.length) {
      box.innerHTML = `<div class="empty" style="padding:18px 8px">Nenhuma ação encontrada para “${esc(activeModal.querySelector('#cd-midi-q')?.value || '')}”.</div>`;
      return;
    }
    const groups = CAT_ORDER.map((cat) => {
      const items = filtered.filter((a) => a.cat === cat);
      if (!items.length) return '';
      return `<div class="sc-hk-group"><b>${esc(CAT_LABELS[cat] || cat)}</b>${items.map((a) => {
        const m = state.mappings[a.id];
        const learning = learnActionId === a.id;
        return `<div class="sc-hk-row cd-midi-row">
          <span class="grow"><span>${esc(a.label)}</span><small>${esc(a.hint || a.id)}</small></span>
          <kbd>${esc(describe(m))}</kbd>
          <button type="button" class="btn sm ${learning ? 'primary' : 'ghost'}" data-ml="${esc(a.id)}">${learning ? 'Aguardando…' : (m ? 'Reaprender' : 'Aprender')}</button>
          <button type="button" class="btn sm ghost icon" data-mc="${esc(a.id)}" ${m ? '' : 'disabled'} title="Limpar mapeamento">✕</button>
        </div>`;
      }).join('')}</div>`;
    }).join('');
    box.innerHTML = groups;
    box.querySelectorAll('[data-ml]').forEach((b) => {
      b.onclick = async () => {
        if (!access && !(await enable())) return;
        learnActionId = learnActionId === b.dataset.ml ? null : b.dataset.ml;
        renderModalList();
      };
    });
    box.querySelectorAll('[data-mc]').forEach((b) => {
      b.onclick = () => {
        delete state.mappings[b.dataset.mc];
        save();
        renderModalList();
      };
    });
  }

  function open() {
    modal(`<div class="cd-midi-modal sc-hotkeys-editor">
      <h3>Controle MIDI</h3>
      <p class="sub">Mapeie pads, botões, knobs ou faders de qualquer controlador USB MIDI para cenas, corte, fontes, transformações, áudio, GCs e ações ao vivo.</p>
      <div class="cd-midi-top">
        <select class="input" id="cd-midi-dev" aria-label="Controlador MIDI"><option value="">Todos os controladores</option></select>
        <button type="button" class="btn sm primary" id="cd-midi-enable">Ativar MIDI</button>
        <span class="cd-midi-pill" id="cd-midi-status">Desligado</span>
      </div>
      <div class="cd-midi-bar">
        <input type="search" class="input" id="cd-midi-q" placeholder="Filtrar ações — ex.: corte, cena, travar, centralizar, gc, microfone…">
        <span class="cd-midi-last" id="cd-midi-last">${esc(lastMsgText)}</span>
      </div>
      <div id="cd-midi-list" class="cd-midi-list"></div>
      <div class="modal-actions">
        <button type="button" class="btn ghost danger" id="cd-midi-clearall">Limpar todos</button>
        <span class="grow"></span>
        <button type="button" class="btn" data-close>Fechar</button>
      </div>
    </div>`, {
      onMount(m) {
        activeModal = m;
        m.parentElement?.classList.add('modal-no-blur');
        m.querySelector('#cd-midi-dev').onchange = (e) => { state.deviceId = e.target.value; save(); };
        m.querySelector('#cd-midi-enable').onclick = () => enable();
        m.querySelector('#cd-midi-q').oninput = () => renderModalList();
        m.querySelector('#cd-midi-clearall').onclick = () => {
          state.mappings = {};
          learnActionId = null;
          save();
          renderModalList();
          toast?.('Mapeamentos MIDI limpos.', 'info');
        };
        if (supported() && !access) enable({ silent: true }).then(() => { updateModalStatus(); renderModalList(); });
        else { updateModalStatus(); renderModalList(); }
        return () => {
          learnActionId = null;
          activeModal = null;
        };
      },
    });
  }

  function autoStart() {
    if (supported() && Object.keys(state.mappings).length) enable({ silent: true });
  }

  function status() {
    return {
      supported: supported(),
      active: !!access,
      inputs: access ? [...access.inputs.values()].map((i) => ({ id: i.id, name: i.name || i.id })) : [],
      mappedCount: Object.keys(state.mappings).length,
      mappings: { ...state.mappings },
    };
  }

  return { open, enable, autoStart, status, getMappings: () => ({ ...state.mappings }) };
}

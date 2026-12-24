// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Controlador MIDI global com aprendizado (MIDI Learn) e assistente de auto-preenchimento
// (passo a passo no controlador real ou preenchimento automático CH 1) integrado ao catálogo
// unificado de ações (PGM/Corte, Áudio/Mixer com faders contínuos CC 0–127, Cenas, Fontes,
// Transformação, Layouts, GCs, Playout, Painéis e Ações ao vivo).

import {
  GLOBAL_MIDI_KEY,
  PAD_MIDI_KEY,
  GLOBAL_MIDI_BC,
  PAD_MIDI_BC,
  midiMsgKey as msgKey,
  readMidiStore,
  writeMidiStore,
  evictMidiFromStore,
  clearAllMidiStores,
  findCrossMidiConflicts,
  resolveCrossMidiConflicts,
  countAllMidiMappings,
  setMidiLearnOwner,
  isOtherMidiLearning,
} from './midi-shared.js';
import { confirmDialog } from '../ui.js';

const STORAGE_KEY = GLOBAL_MIDI_KEY;

const loadState = () => readMidiStore(STORAGE_KEY);

const CAT_LABELS = {
  pgm: 'PGM / Mesa',
  audio: 'Áudio / Mixer',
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
const CAT_ORDER = ['pgm', 'audio', 'cenas', 'fontes', 'transform', 'layouts', 'gcs', 'playout', 'paineis', 'acoes', 'midi'];

const pad2 = (n) => String(n).padStart(2, '0');
const escSel = (s) => (globalThis.CSS?.escape ? CSS.escape(String(s)) : String(s).replace(/["\\]/g, '\\$&'));
const describe = (m) => {
  if (!m) return '—';
  const base = `CH${m.ch + 1} · ${m.type === 'cc' ? 'CC' : 'N'}${pad2(m.num)}`;
  return m.inv ? `${base} ⇅` : base;
};
const normText = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function createMidiController({ getActions, runAction, modal, esc, toast }) {
  const t = (s) => window.CDi18n?.t(s) ?? s;
  let state = loadState();
  let access = null;
  let learnActionId = null;
  const setLearnId = (id) => {
    learnActionId = id || null;
    setMidiLearnOwner(learnActionId ? 'global' : (isOtherMidiLearning('global') ? globalThis.__cdMidiLearnOwner : null));
  };
  let selectedCat = 'all';
  let lastMsgText = t('Nenhum sinal MIDI recebido ainda');
  let activeModal = null;
  let ledTimer = 0;
  let inlineLearnCb = null;
  let inlineWiz = null; // { queue: { id, label, continuous }[], idx: number, mapped: number, lastKey: string, lastAt: number }
  const subs = new Set();
  const ccLastHigh = new Map(); // evita disparo repetido enquanto botão/knob CC está >= 64
  const lastNorm = new Map(); // actionId -> último valor 0..1 para barra ao vivo no modal
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(GLOBAL_MIDI_BC) : null;
  const padBc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(PAD_MIDI_BC) : null;

  const notify = () => {
    for (const fn of subs) {
      try { fn(status()); } catch {}
    }
  };
  const describeShort = (m) => (!m ? '' : `${m.type === 'cc' ? 'C' : 'N'}${pad2(m.num)}${m.inv ? '⇅' : ''}`);

  if (bc) {
    bc.onmessage = (ev) => {
      const d = ev?.data;
      if (d?.type !== 'sync' || !d.state) return;
      state = {
        deviceId: typeof d.state.deviceId === 'string' ? d.state.deviceId : '',
        mappings: d.state.mappings && typeof d.state.mappings === 'object' ? { ...d.state.mappings } : {},
      };
      updateModalStatus();
      renderModalList();
      notify();
    };
  }
  if (padBc) {
    padBc.onmessage = () => {
      updateModalStatus();
      notify();
    };
  }

  // Estado do modo Auto-preencher (setup ou assistente passo a passo)
  let autoPanelOpen = false;
  let autoPreset = 'essential';
  let autoOverwrite = false;
  let wiz = null; // { queue: action[], idx: number, mapped: number, lastKey: string, lastAt: number }

  const save = () => {
    writeMidiStore(STORAGE_KEY, state, GLOBAL_MIDI_BC);
    notify();
  };

  const supported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

  function bindInputs() {
    if (!access) return;
    for (const input of access.inputs.values()) {
      input.onmidimessage = (ev) => onMidiMessage(input, ev);
    }
  }

  function pulseLed(isCc) {
    if (!activeModal) return;
    const led = activeModal.querySelector('#cd-midi-led');
    if (!led) return;
    led.classList.remove('pulse-cc', 'pulse-note');
    void led.offsetWidth;
    led.classList.add(isCc ? 'pulse-cc' : 'pulse-note');
    clearTimeout(ledTimer);
    ledTimer = setTimeout(() => led.classList.remove('pulse-cc', 'pulse-note'), 180);
  }

  function updateLiveBar(actionId, norm) {
    if (!activeModal) return;
    const row = activeModal.querySelector(`[data-midi-row="${escSel(actionId)}"]`);
    if (!row) return;
    const pct = Math.round(Math.max(0, Math.min(1, norm)) * 100);
    const fill = row.querySelector('.cd-midi-fill');
    const lbl = row.querySelector('.cd-midi-val');
    if (fill) fill.style.width = `${pct}%`;
    if (lbl) lbl.textContent = `${pct}%`;
  }

  function getFilteredActions(actions) {
    const qRaw = (activeModal?.querySelector('#cd-midi-q')?.value || '').trim();
    const q = normText(qRaw);
    return actions.filter((a) => {
      if (selectedCat === 'mapped' && !state.mappings[a.id]) return false;
      if (selectedCat !== 'all' && selectedCat !== 'mapped' && a.cat !== selectedCat) return false;
      if (q && !normText(`${a.label} ${a.hint || ''} ${a.cat} ${a.aliases || ''} ${a.id}`).includes(q)) return false;
      return true;
    });
  }

  function buildAutoQueue(preset, actions) {
    const usable = actions.filter((a) => a.id !== 'midi.open' && !a.disabled);
    const byId = new Map(usable.map((a) => [a.id, a]));
    const picked = [];
    const seen = new Set();
    const push = (a) => { if (a && !seen.has(a.id)) { seen.add(a.id); picked.push(a); } };
    const pushId = (id) => push(byId.get(id));

    if (preset === 'audio') {
      pushId('audio.master.vol');
      pushId('audio.master.mute');
      pushId('audio.dim');
      pushId('audio.monitor.vol');
      pushId('audio.monitor.listen');
      pushId('audio.music.vol');
      pushId('audio.music.mute');
      pushId('audio.pad.vol');
      pushId('audio.pad.mute');
      usable.filter((a) => a.id.startsWith('audio.ch.vol.')).forEach(push);
      usable.filter((a) => a.id.startsWith('audio.ch.mute.')).forEach(push);
      usable.filter((a) => a.id.startsWith('audio.bus.vol.')).forEach(push);
      usable.filter((a) => a.id.startsWith('audio.bus.mute.')).forEach(push);
    } else if (preset === 'switcher') {
      pushId('pgm.cut');
      pushId('pgm.auto');
      pushId('pgm.ftb');
      pushId('mode.studio');
      pushId('mode.switcher');
      usable.filter((a) => a.id.startsWith('pscene.preview.')).slice(0, 8).forEach(push);
      usable.filter((a) => a.id.startsWith('pscene.cut.')).slice(0, 8).forEach(push);
      usable.filter((a) => /^scene\.[1-6]$/.test(a.id)).forEach(push);
      usable.filter((a) => a.id.startsWith('source.pgm.')).slice(0, 8).forEach(push);
    } else if (preset === 'filtered') {
      getFilteredActions(usable).forEach(push);
    } else {
      pushId('pgm.cut');
      pushId('pgm.auto');
      pushId('pgm.ftb');
      pushId('audio.master.vol');
      pushId('audio.master.mute');
      pushId('audio.monitor.vol');
      pushId('audio.music.vol');
      pushId('audio.music.mute');
      pushId('audio.pad.vol');
      pushId('audio.pad.mute');
      usable.filter((a) => a.id.startsWith('audio.ch.vol.')).slice(0, 4).forEach(push);
      usable.filter((a) => a.id.startsWith('audio.ch.mute.')).slice(0, 4).forEach(push);
      usable.filter((a) => a.id.startsWith('pscene.cut.')).slice(0, 4).forEach(push);
      usable.filter((a) => /^scene\.[1-6]$/.test(a.id)).slice(0, 4).forEach(push);
      pushId('live.mic');
      pushId('live.record');
    }

    return autoOverwrite ? picked : picked.filter((a) => !state.mappings[a.id]);
  }

  function assignMapping(actionId, mapping, isCont) {
    if (isCont && state.mappings[actionId]?.inv) mapping.inv = true;
    const kNew = msgKey(mapping);
    const evictedSelf = [];
    for (const [aid, m] of Object.entries(state.mappings)) {
      if (aid !== actionId && m && msgKey(m) === kNew) {
        delete state.mappings[aid];
        evictedSelf.push(aid);
      }
    }
    state.mappings[actionId] = mapping;
    // Previne conflito GLOBAL: remove o mesmo botão do Pad de Efeitos também!
    const evictedPad = evictMidiFromStore(PAD_MIDI_KEY, PAD_MIDI_BC, mapping);
    return { evictedSelf, evictedPad };
  }

  function autoAssignStandardCh1(preset) {
    const actions = (getActions?.() || []).filter((a) => a.id !== 'midi.open');
    const queue = buildAutoQueue(preset, actions);
    if (!queue.length) {
      toast?.(t('Todas as ações deste conjunto já estão mapeadas.'), 'info');
      return;
    }
    const usedCc = new Set();
    const usedNote = new Set();
    if (!autoOverwrite) {
      const padMap = readMidiStore(PAD_MIDI_KEY).mappings;
      for (const m of Object.values(state.mappings)) {
        if (!m || m.ch !== 0) continue;
        if (m.type === 'cc') usedCc.add(m.num);
        if (m.type === 'note') usedNote.add(m.num);
      }
      for (const m of Object.values(padMap)) {
        if (!m || m.ch !== 0) continue;
        if (m.type === 'cc') usedCc.add(m.num);
        if (m.type === 'note') usedNote.add(m.num);
      }
    }
    const ccPool = [7, 1, 2, 3, 4, 5, 6, ...Array.from({ length: 112 }, (_, i) => i + 16).filter((n) => n !== 32 && n !== 64)];
    const notePool = Array.from({ length: 92 }, (_, i) => i + 36);
    const nextFree = (pool, used) => pool.find((n) => !used.has(n));

    let count = 0;
    for (const a of queue) {
      if (a.continuous) {
        const num = nextFree(ccPool, usedCc);
        if (num == null) continue;
        usedCc.add(num);
        assignMapping(a.id, { ch: 0, type: 'cc', num }, true);
        count++;
      } else {
        const num = nextFree(notePool, usedNote);
        if (num == null) continue;
        usedNote.add(num);
        assignMapping(a.id, { ch: 0, type: 'note', num }, false);
        count++;
      }
    }
    save();
    wiz = null;
    learnActionId = null;
    updateModalStatus();
    renderAutoPanel();
    renderModalList();
    toast?.(`${count} ${t('controles MIDI preenchidos automaticamente (CH 1).')}`, 'ok');
  }

  async function startWizard(preset) {
    if (!access && !(await enable())) return;
    const actions = (getActions?.() || []).filter((a) => a.id !== 'midi.open');
    const queue = buildAutoQueue(preset, actions);
    if (!queue.length) {
      toast?.(t('Todas as ações deste conjunto já estão mapeadas.'), 'info');
      return;
    }
    autoPanelOpen = true;
    wiz = { queue, idx: 0, mapped: 0, lastKey: '', lastAt: 0 };
    learnActionId = queue[0].id;
    renderAutoPanel();
    renderModalList();
    scrollCurrentRowIntoView();
  }

  function stopWizard({ silent = false } = {}) {
    if (!wiz) return;
    const mapped = wiz.mapped;
    wiz = null;
    learnActionId = null;
    renderAutoPanel();
    renderModalList();
    if (!silent) toast?.(`${t('Assistente concluído')}: ${mapped} ${t('mapeado(s).')}`, mapped ? 'ok' : 'info');
  }

  function stepWizard(delta) {
    if (!wiz) return;
    const next = wiz.idx + delta;
    if (next < 0) return;
    if (next >= wiz.queue.length) {
      stopWizard();
      return;
    }
    wiz.idx = next;
    learnActionId = wiz.queue[next].id;
    renderAutoPanel();
    renderModalList();
    scrollCurrentRowIntoView();
  }

  function scrollCurrentRowIntoView() {
    if (!activeModal || !learnActionId) return;
    const row = activeModal.querySelector(`[data-midi-row="${escSel(learnActionId)}"]`);
    row?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }

  function renderAutoPanel() {
    if (!activeModal) return;
    const box = activeModal.querySelector('#cd-midi-wiz');
    const toggleBtn = activeModal.querySelector('#cd-midi-auto');
    if (toggleBtn) toggleBtn.classList.toggle('on', autoPanelOpen || !!wiz);
    if (!box) return;
    box.hidden = !autoPanelOpen && !wiz;
    if (box.hidden) return;

    if (wiz) {
      if (wiz.idx >= wiz.queue.length) { stopWizard(); return; }
      const cur = wiz.queue[wiz.idx];
      const total = wiz.queue.length;
      const pct = Math.round((wiz.idx / Math.max(1, total)) * 100);
      const isCont = !!cur?.continuous;
      box.innerHTML = `<div class="cd-midi-wiz-run">
        <div class="cd-midi-wiz-head">
          <span class="cd-midi-wiz-step">${esc(t('Passo'))} ${wiz.idx + 1}/${total}</span>
          <b class="grow">${esc(cur?.label || cur?.id || '')} ${isCont ? `<em class="cd-midi-tag">${esc(t('Fader'))}</em>` : ''}</b>
          <span class="cd-midi-wiz-cue">${esc(isCont ? t('Mova um fader ou knob (CC)…') : t('Pressione um botão ou pad…'))}</span>
        </div>
        <div class="cd-midi-wiz-bar"><i style="width:${pct}%"></i></div>
        <div class="cd-midi-wiz-actions">
          <button type="button" class="btn sm ghost" id="cd-mw-prev" ${wiz.idx === 0 ? 'disabled' : ''}>← ${esc(t('Voltar'))}</button>
          <button type="button" class="btn sm ghost" id="cd-mw-skip">${esc(t('Pular'))} →</button>
          <span class="grow"></span>
          <button type="button" class="btn sm" id="cd-mw-stop">${esc(t('Concluir'))}</button>
        </div>
      </div>`;
      box.querySelector('#cd-mw-prev').onclick = () => stepWizard(-1);
      box.querySelector('#cd-mw-skip').onclick = () => stepWizard(1);
      box.querySelector('#cd-mw-stop').onclick = () => stopWizard();
      return;
    }

    const actions = (getActions?.() || []).filter((a) => a.id !== 'midi.open');
    const pendingCount = buildAutoQueue(autoPreset, actions).length;
    box.innerHTML = `<div class="cd-midi-wiz-setup">
      <div class="cd-midi-wiz-row">
        <select class="input sm" id="cd-mw-preset" aria-label="${esc(t('Conjunto de controles'))}">
          <option value="essential" ${autoPreset === 'essential' ? 'selected' : ''}>${esc(t('Essencial (Mesa + Áudio)'))}</option>
          <option value="audio" ${autoPreset === 'audio' ? 'selected' : ''}>${esc(t('Só Áudio / Mixer'))}</option>
          <option value="switcher" ${autoPreset === 'switcher' ? 'selected' : ''}>${esc(t('Mesa & Cenas'))}</option>
          <option value="filtered" ${autoPreset === 'filtered' ? 'selected' : ''}>${esc(t('Lista filtrada atual'))}</option>
        </select>
        <button type="button" class="btn sm primary" id="cd-mw-start" ${pendingCount ? '' : 'disabled'}>${esc(t('Iniciar guia'))} (${pendingCount})</button>
        <button type="button" class="btn sm" id="cd-mw-quick" ${pendingCount ? '' : 'disabled'} title="${esc(t('Atribui CC/Nota sequenciais em CH 1 sem mover o controlador'))}">${esc(t('Preencher CH 1'))}</button>
      </div>
      <label class="cd-midi-wiz-opt">
        <input type="checkbox" id="cd-mw-over" ${autoOverwrite ? 'checked' : ''}>
        <span>${esc(t('Substituir mapeamentos já existentes'))}</span>
        <span class="grow"></span>
        <small>${esc(t('No guia, basta pressionar/mover cada controle em sequência — avança sozinho.'))}</small>
      </label>
    </div>`;
    box.querySelector('#cd-mw-preset').onchange = (e) => { autoPreset = e.target.value; renderAutoPanel(); };
    box.querySelector('#cd-mw-over').onchange = (e) => { autoOverwrite = !!e.target.checked; renderAutoPanel(); };
    box.querySelector('#cd-mw-start').onclick = () => startWizard(autoPreset);
    box.querySelector('#cd-mw-quick').onclick = () => autoAssignStandardCh1(autoPreset);
  }

  function onMidiMessage(input, ev) {
    const data = ev?.data;
    if (!data || data.length < 2) return;
    if (state.deviceId && input.id !== state.deviceId) return;
    const status = data[0] & 0xf0;
    const ch = data[0] & 0x0f;
    const num = data[1];
    const val = data.length >= 3 ? data[2] : 0;

    let type = null;
    let trigger = false;
    if (status === 0x90) { // Note On (val 0 equivale a Note Off no padrão MIDI)
      if (val === 0) return;
      type = 'note';
      trigger = true;
    } else if (status === 0x80) { // Note Off
      return;
    } else if (status === 0xb0) { // Control Change (faders, knobs, pedais e botões CC)
      type = 'cc';
      const k = `${input.id}:${ch}:cc:${num}`;
      const wasHigh = !!ccLastHigh.get(k);
      const isHigh = val >= 64;
      ccLastHigh.set(k, isHigh);
      trigger = isHigh && !wasHigh;
    } else {
      return;
    }

    lastMsgText = `${input.name || 'MIDI'} · CH${ch + 1} · ${type === 'cc' ? 'CC' : 'N'}${pad2(num)} = ${val}`;
    updateModalStatus();
    pulseLed(type === 'cc');
    if (!learnActionId) notify();

    const k = msgKey({ ch, type, num });

    if (learnActionId) {
      const actions = getActions?.() || [];
      const target = actions.find((a) => a.id === learnActionId);
      const isCont = !!target?.continuous;
      const now = performance.now();

      const activeWiz = wiz || inlineWiz;
      if (activeWiz && k === activeWiz.lastKey && (now - activeWiz.lastAt) < 1200) return;
      if (activeWiz && (now - activeWiz.lastAt) < 280) return;

      if (isCont) {
        if (type !== 'cc') {
          toast?.(t('Mova um fader ou knob (CC) para mapear este controle de volume.'), 'warn');
          return;
        }
      } else if (!trigger) {
        return;
      }

      const mapping = { ch, type, num };
      const { evictedSelf, evictedPad } = assignMapping(learnActionId, mapping, isCont);
      const mappedId = learnActionId;
      save();
      updateModalStatus();
      const conflictNote = evictedPad.length
        ? ` · ${t('removido do Pad')}`
        : evictedSelf.length
          ? ` · ${t('substituiu outro controle')}`
          : '';

      if (wiz) {
        wiz.lastKey = k;
        wiz.lastAt = now;
        wiz.mapped++;
        if (wiz.idx + 1 < wiz.queue.length) {
          wiz.idx++;
          setLearnId(wiz.queue[wiz.idx].id);
          renderAutoPanel();
          renderModalList();
          scrollCurrentRowIntoView();
          toast?.(`${t('MIDI mapeado')}: ${describe(mapping)} → ${target?.label || mappedId}${conflictNote}`, conflictNote ? 'warn' : 'ok');
        } else {
          stopWizard();
        }
      } else if (inlineWiz) {
        const curLbl = inlineWiz.queue[inlineWiz.idx]?.label || target?.label || mappedId;
        inlineWiz.lastKey = k;
        inlineWiz.lastAt = now;
        inlineWiz.mapped++;
        if (inlineWiz.idx + 1 < inlineWiz.queue.length) {
          inlineWiz.idx++;
          setLearnId(inlineWiz.queue[inlineWiz.idx].id);
          notify();
          toast?.(`${t('MIDI mapeado')}: ${describeShort(mapping)} → ${curLbl}${conflictNote}`, conflictNote ? 'warn' : 'ok');
        } else {
          stopInlineWizard();
        }
      } else {
        const cb = inlineLearnCb;
        inlineLearnCb = null;
        setLearnId(null);
        renderModalList();
        notify();
        try { cb?.({ actionId: mappedId, mapping, evictedPad, evictedSelf }); } catch {}
        toast?.(`${t('MIDI mapeado')}: ${describe(mapping)} → ${target?.label || mappedId}${conflictNote}`, conflictNote ? 'warn' : 'ok');
      }
      return;
    }

    // Não dispara ações globais enquanto o Pad MIDI estiver no modo aprendizado!
    if (isOtherMidiLearning('global')) return;

    // Fast path: só consulta catálogo se houver pelo menos 1 ação mapeada para essa tecla/CC
    const matchedIds = [];
    for (const [actionId, m] of Object.entries(state.mappings)) {
      if (m && msgKey(m) === k) matchedIds.push([actionId, m]);
    }
    if (!matchedIds.length) return;

    const actions = getActions?.() || [];
    const norm = Math.max(0, Math.min(1, val / 127));
    for (const [actionId, m] of matchedIds) {
      const action = actions.find((a) => a.id === actionId);
      if (action?.continuous) {
        if (type !== 'cc') continue;
        const eff = m.inv ? 1 - norm : norm;
        lastNorm.set(actionId, eff);
        runAction(actionId, { source: 'midi', type, num, value: val, norm: eff, channel: ch + 1, continuous: true });
        updateLiveBar(actionId, eff);
      } else if (trigger) {
        runAction(actionId, { source: 'midi', type, num, value: val, norm, channel: ch + 1, continuous: false });
      }
    }
  }

  async function enable({ silent = false } = {}) {
    if (!supported()) {
      if (!silent) toast?.(t('Web MIDI não está disponível neste navegador (use Chrome/Edge/Desktop).'), 'warn');
      return false;
    }
    try {
      access = await navigator.requestMIDIAccess({ sysex: false });
      bindInputs();
      access.onstatechange = () => {
        bindInputs();
        updateModalStatus();
        notify();
      };
      updateModalStatus();
      notify();
      if (!silent) {
        const n = access.inputs.size;
        toast?.(n ? `${t('MIDI ativo')} (${n}).` : t('MIDI ativo — conecte um controlador USB.'), 'ok');
      }
      return true;
    } catch {
      if (!silent) toast?.(t('Permissão MIDI negada ou indisponível.'), 'err');
      return false;
    }
  }

  function updateModalStatus() {
    if (!activeModal) return;
    const sel = activeModal.querySelector('#cd-midi-dev');
    const st = activeModal.querySelector('#cd-midi-status');
    const cnt = activeModal.querySelector('#cd-midi-count');
    const last = activeModal.querySelector('#cd-midi-last');
    const btn = activeModal.querySelector('#cd-midi-enable');
    const inputs = access ? [...access.inputs.values()] : [];
    const counts = countAllMidiMappings();
    const conflicts = findCrossMidiConflicts().length;
    if (sel) {
      const cur = state.deviceId || '';
      const opts = `<option value="">${esc(t('Todos os controladores'))}</option>${inputs.map((i) => `<option value="${esc(i.id)}" ${i.id === cur ? 'selected' : ''}>${esc(i.name || i.id)}</option>`).join('')}`;
      if (sel.dataset.sig !== opts) {
        sel.dataset.sig = opts;
        sel.innerHTML = opts;
      }
    }
    if (st) st.textContent = access ? (inputs.length ? `${t('Conectado')} (${inputs.length})` : t('Nenhum dispositivo')) : t('Desligado');
    if (st) st.classList.toggle('on', !!access && inputs.length > 0);
    if (cnt) {
      cnt.textContent = counts.pad > 0
        ? `${counts.global} ${t('globais')} · ${counts.pad} ${t('no Pad')}`
        : `${counts.global} ${t('mapeados')}`;
    }
    const confBtn = activeModal.querySelector('#cd-midi-fix-conflicts');
    if (confBtn) {
      confBtn.hidden = conflicts === 0;
      confBtn.textContent = `⚠ ${t('Resolver conflitos')} (${conflicts})`;
    }
    if (btn) btn.textContent = access ? t('Reconectar') : t('Ativar MIDI');
    if (last) last.textContent = lastMsgText;
  }

  function renderCatFilters(actions) {
    if (!activeModal) return;
    const box = activeModal.querySelector('#cd-midi-cats');
    if (!box) return;
    const counts = {};
    let mappedCount = 0;
    for (const a of actions) {
      counts[a.cat] = (counts[a.cat] || 0) + 1;
      if (state.mappings[a.id]) mappedCount++;
    }
    const chips = [
      `<button type="button" class="cd-midi-chip ${selectedCat === 'all' ? 'on' : ''}" data-mcat="all">${esc(t('Todos'))} <b>${actions.length}</b></button>`,
      `<button type="button" class="cd-midi-chip is-mapped ${selectedCat === 'mapped' ? 'on' : ''}" data-mcat="mapped">${esc(t('Só mapeados'))} <b>${mappedCount}</b></button>`,
      ...CAT_ORDER.filter((c) => counts[c]).map((c) => `<button type="button" class="cd-midi-chip ${selectedCat === c ? 'on' : ''}" data-mcat="${esc(c)}">${esc(t(CAT_LABELS[c] || c))} <b>${counts[c]}</b></button>`),
    ];
    box.innerHTML = chips.join('');
    box.querySelectorAll('[data-mcat]').forEach((b) => {
      b.onclick = () => {
        selectedCat = b.dataset.mcat;
        renderModalList();
        if (autoPanelOpen && !wiz) renderAutoPanel();
      };
    });
  }

  function renderModalList() {
    if (!activeModal) return;
    const box = activeModal.querySelector('#cd-midi-list');
    if (!box) return;
    const qRaw = (activeModal.querySelector('#cd-midi-q')?.value || '').trim();
    const actions = (getActions?.() || []).filter((a) => a.id !== 'midi.open');
    renderCatFilters(actions);
    const filtered = getFilteredActions(actions);
    if (!filtered.length) {
      const emptyMsg = selectedCat === 'mapped' && !qRaw
        ? t('Nenhum controle mapeado ainda. Clique em Aprender ou use Auto-preencher…')
        : `${t('Nenhuma ação encontrada para')} “${qRaw}”.`;
      box.innerHTML = `<div class="cd-midi-empty">${esc(emptyMsg)}</div>`;
      return;
    }
    const groups = CAT_ORDER.map((cat) => {
      const items = filtered.filter((a) => a.cat === cat);
      if (!items.length) return '';
      return `<div class="sc-hk-group cd-midi-group"><div class="cd-midi-ghead"><b>${esc(t(CAT_LABELS[cat] || cat))}</b><span>${items.length}</span></div>${items.map((a) => {
        const m = state.mappings[a.id];
        const learning = learnActionId === a.id;
        const isCont = !!a.continuous;
        const curNorm = isCont ? (typeof a.getValue === 'function' ? a.getValue() : (lastNorm.get(a.id) ?? 0)) : 0;
        const pct = Math.round(Math.max(0, Math.min(1, Number(curNorm) || 0)) * 100);
        return `<div class="sc-hk-row cd-midi-row ${isCont ? 'is-fader' : ''} ${m ? 'is-mapped' : ''} ${learning ? 'is-learning' : ''}" data-midi-row="${esc(a.id)}">
          <span class="grow">
            <span class="cd-midi-title">${esc(a.label)}${isCont ? ` <em class="cd-midi-tag">${esc(t('Fader'))}</em>` : ''}</span>
            <small>${esc(a.hint || a.id)}</small>
            ${isCont ? `<span class="cd-midi-meter"><i class="cd-midi-fill" style="width:${pct}%"></i></span>` : ''}
          </span>
          ${isCont ? `<span class="cd-midi-val">${pct}%</span>` : ''}
          <kbd class="${m ? 'has-map' : ''}">${esc(describe(m))}</kbd>
          ${isCont && m ? `<button type="button" class="btn sm ghost ${m.inv ? 'on' : ''}" data-mi="${esc(a.id)}" title="${esc(t('Inverter direção do fader'))}">⇅</button>` : ''}
          <button type="button" class="btn sm ${learning ? 'primary' : 'ghost'}" data-ml="${esc(a.id)}">${learning ? esc(isCont ? t('Mova o fader…') : t('Aguardando…')) : esc(m ? t('Reaprender') : t('Aprender'))}</button>
          <button type="button" class="btn sm ghost icon" data-mc="${esc(a.id)}" ${m ? '' : 'disabled'} title="${esc(t('Limpar mapeamento'))}">✕</button>
        </div>`;
      }).join('')}</div>`;
    }).join('');
    box.innerHTML = groups;
    box.querySelectorAll('[data-ml]').forEach((b) => {
      b.onclick = async () => {
        if (!access && !(await enable())) return;
        if (wiz) { wiz = null; renderAutoPanel(); }
        learnActionId = learnActionId === b.dataset.ml ? null : b.dataset.ml;
        renderModalList();
      };
    });
    box.querySelectorAll('[data-mi]').forEach((b) => {
      b.onclick = () => {
        const m = state.mappings[b.dataset.mi];
        if (!m) return;
        m.inv = !m.inv;
        save();
        renderModalList();
      };
    });
    box.querySelectorAll('[data-mc]').forEach((b) => {
      b.onclick = () => {
        delete state.mappings[b.dataset.mc];
        save();
        updateModalStatus();
        renderModalList();
        if (autoPanelOpen && !wiz) renderAutoPanel();
      };
    });
  }

  function open() {
    selectedCat = 'all';
    wiz = null;
    modal(`<div class="cd-midi-modal sc-hotkeys-editor">
      <div class="cd-midi-head">
        <div>
          <h3>${esc(t('Controle MIDI'))}</h3>
          <p class="sub">${esc(t('Mesa, faders de volume (CC 0–127), mudo, cenas, fontes e GCs. Para áudios individuais do Pad, use Áudio → Pad → MIDI.'))}</p>
        </div>
        <div class="cd-midi-meta">
          <span class="cd-midi-count" id="cd-midi-count">0 ${esc(t('mapeados'))}</span>
          <span class="cd-midi-pill" id="cd-midi-status">${esc(t('Desligado'))}</span>
        </div>
      </div>
      <div class="cd-midi-top">
        <select class="input sm" id="cd-midi-dev" aria-label="${esc(t('Controlador MIDI'))}"><option value="">${esc(t('Todos os controladores'))}</option></select>
        <button type="button" class="btn sm" id="cd-midi-auto">${esc(t('Auto-preencher…'))}</button>
        <button type="button" class="btn sm danger" id="cd-midi-fix-conflicts" hidden></button>
        <button type="button" class="btn sm primary" id="cd-midi-enable">${esc(t('Ativar MIDI'))}</button>
      </div>
      <div class="cd-midi-wiz" id="cd-midi-wiz" hidden></div>
      <div class="cd-midi-bar">
        <input type="search" class="input sm" id="cd-midi-q" placeholder="${esc(t('Filtrar ações — ex.: volume, master, mudo, corte, cena, gc…'))}">
        <div class="cd-midi-monitor" title="${esc(t('Último sinal MIDI recebido'))}">
          <i class="cd-midi-led" id="cd-midi-led" aria-hidden="true"></i>
          <span class="cd-midi-last" id="cd-midi-last">${esc(lastMsgText)}</span>
        </div>
      </div>
      <div class="cd-midi-cats" id="cd-midi-cats"></div>
      <div id="cd-midi-list" class="cd-midi-list"></div>
      <div class="modal-actions">
        <button type="button" class="btn ghost danger" id="cd-midi-clearall">${esc(t('Limpar todos os MIDI'))}</button>
        <span class="grow"></span>
        <button type="button" class="btn" data-close>${esc(t('Fechar'))}</button>
      </div>
    </div>`, {
      onMount(m) {
        activeModal = m;
        m.parentElement?.classList.add('modal-no-blur');
        m.querySelector('#cd-midi-dev').onchange = (e) => { state.deviceId = e.target.value; save(); };
        m.querySelector('#cd-midi-enable').onclick = () => enable();
        m.querySelector('#cd-midi-auto').onclick = () => {
          if (wiz) { stopWizard({ silent: true }); autoPanelOpen = false; }
          else autoPanelOpen = !autoPanelOpen;
          renderAutoPanel();
        };
        m.querySelector('#cd-midi-q').oninput = () => {
          renderModalList();
          if (autoPanelOpen && !wiz) renderAutoPanel();
        };
        m.querySelector('#cd-midi-fix-conflicts')?.addEventListener('click', () => {
          const n = resolveCrossMidiConflicts();
          updateModalStatus();
          renderModalList();
          notify();
          toast?.(`${n} ${t('conflito(s) MIDI resolvido(s) (mantidos os controles globais).')}`, 'ok');
        });
        m.querySelector('#cd-midi-clearall').onclick = async () => {
          const ok = await confirmDialog(t('Limpar TODOS os mapeamentos MIDI (Cenas, Fontes, GCs, Áudio, Mesa e Pad)?'), { ok: t('Limpar todos'), danger: true });
          if (!ok) return;
          clearAllGlobal();
        };
        if (supported() && !access) enable({ silent: true }).then(() => { updateModalStatus(); renderAutoPanel(); renderModalList(); });
        else { updateModalStatus(); renderAutoPanel(); renderModalList(); }
        return () => {
          clearTimeout(ledTimer);
          learnActionId = null;
          wiz = null;
          activeModal = null;
        };
      },
    });
  }

  function autoStart() {
    if (supported() && Object.keys(state.mappings).length) enable({ silent: true });
  }

  async function startInlineLearn(actionId, onDone) {
    if (!actionId) return false;
    if (!access && !(await enable())) return false;
    wiz = null;
    inlineWiz = null;
    if (learnActionId === actionId && !activeModal) {
      setLearnId(null);
      inlineLearnCb = null;
      notify();
      return false;
    }
    setLearnId(actionId);
    inlineLearnCb = typeof onDone === 'function' ? onDone : null;
    notify();
    return true;
  }

  function stopInlineLearn() {
    setLearnId(null);
    inlineLearnCb = null;
    inlineWiz = null;
    notify();
  }

  async function startInlineWizard(queue, { overwrite = false } = {}) {
    if (!access && !(await enable())) return false;
    const list = (queue || []).filter((q) => q && q.id && (overwrite || !state.mappings[q.id]));
    if (!list.length) {
      toast?.(t('Todos os controles visíveis já estão mapeados.'), 'info');
      return false;
    }
    wiz = null;
    inlineLearnCb = null;
    inlineWiz = { queue: list, idx: 0, mapped: 0, lastKey: '', lastAt: 0 };
    setLearnId(list[0].id);
    notify();
    return true;
  }

  function stepInlineWizard(delta) {
    if (!inlineWiz) return;
    const next = inlineWiz.idx + delta;
    if (next < 0) return;
    if (next >= inlineWiz.queue.length) {
      stopInlineWizard();
      return;
    }
    inlineWiz.idx = next;
    setLearnId(inlineWiz.queue[next].id);
    notify();
  }

  function stopInlineWizard({ silent = false } = {}) {
    if (!inlineWiz) return;
    const count = inlineWiz.mapped;
    inlineWiz = null;
    setLearnId(null);
    notify();
    if (!silent) toast?.(`${t('Assistente concluído')}: ${count} ${t('mapeado(s).')}`, count ? 'ok' : 'info');
  }

  function clearAllGlobal() {
    const res = clearAllMidiStores();
    state.mappings = {};
    setLearnId(null);
    wiz = null;
    inlineWiz = null;
    inlineLearnCb = null;
    updateModalStatus();
    renderAutoPanel();
    renderModalList();
    notify();
    toast?.(`${t('Todos os mapeamentos MIDI foram limpos')} (${res.total}).`, 'info');
    return res;
  }

  function clearMapping(actionId) {
    if (!actionId || !state.mappings[actionId]) return false;
    delete state.mappings[actionId];
    save();
    updateModalStatus();
    renderModalList();
    return true;
  }

  function setDeviceId(id) {
    state.deviceId = String(id || '');
    save();
    updateModalStatus();
  }

  function subscribe(fn) {
    subs.add(fn);
    return () => subs.delete(fn);
  }

  function status() {
    const counts = countAllMidiMappings();
    return {
      supported: supported(),
      active: !!access,
      inputs: access ? [...access.inputs.values()].map((i) => ({ id: i.id, name: i.name || i.id })) : [],
      deviceId: state.deviceId,
      mappedCount: counts.global,
      padMappedCount: counts.pad,
      totalMappedCount: counts.total,
      conflictsCount: findCrossMidiConflicts().length,
      learnId: learnActionId,
      lastSignal: lastMsgText,
      inlineWiz: inlineWiz
        ? { idx: inlineWiz.idx, total: inlineWiz.queue.length, current: inlineWiz.queue[inlineWiz.idx], mapped: inlineWiz.mapped }
        : null,
      mappings: { ...state.mappings },
    };
  }

  return {
    open,
    enable,
    autoStart,
    status,
    subscribe,
    getMapping: (id) => state.mappings[id] || null,
    getMappings: () => ({ ...state.mappings }),
    describe,
    describeShort,
    startInlineLearn,
    stopInlineLearn,
    startInlineWizard,
    stepInlineWizard,
    stopInlineWizard,
    clearMapping,
    clearAllGlobal,
    resolveConflicts: () => {
      const n = resolveCrossMidiConflicts();
      updateModalStatus();
      renderModalList();
      notify();
      return n;
    },
    setDeviceId,
  };
}

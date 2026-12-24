// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Controle MIDI integrado diretamente ao Pad de Efeitos (painel do Estúdio e janela externa /pad.html).
// - Cada áudio/overlay do Pad pode receber um botão/pad físico (Nota ou CC >= 64) clicando direto no cartão.
// - Inclui assistente passo a passo (aperta um pad e avança sozinho pro próximo áudio) e
//   preenchimento sequencial rápido em CH 1 (Notas 36, 37, 38…).
// - Sincronizado em tempo real entre o Estúdio e a janela externa via BroadcastChannel + localStorage.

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
  setMidiLearnOwner,
  isOtherMidiLearning,
} from './midi-shared.js';

const STORAGE_KEY = PAD_MIDI_KEY;
const CHANNEL_NAME = PAD_MIDI_BC;

const loadState = () => readMidiStore(STORAGE_KEY);

export function createPadMidi({ onTrigger, toast, shouldTrigger = () => true, getSampleName = (id) => id } = {}) {
  const t = (s) => window.CDi18n?.t(s) ?? s;
  let state = loadState();
  let access = null;
  let learnId = null;
  const setLearn = (id) => {
    learnId = id || null;
    setMidiLearnOwner(learnId ? 'pad' : (isOtherMidiLearning('pad') ? globalThis.__cdMidiLearnOwner : null));
  };
  let auto = null; // { ids: string[], idx: number, mapped: number, lastKey: string, lastAt: number }
  let lastSignal = '';
  const ccLastHigh = new Map();
  const subs = new Set();
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

  const notify = () => {
    for (const fn of subs) {
      try { fn(status()); } catch {}
    }
  };

  const save = () => {
    writeMidiStore(STORAGE_KEY, state, CHANNEL_NAME);
    notify();
  };

  if (bc) {
    bc.onmessage = (ev) => {
      const d = ev?.data;
      if (d?.type !== 'sync' || !d.state) return;
      state = {
        deviceId: typeof d.state.deviceId === 'string' ? d.state.deviceId : '',
        mappings: d.state.mappings && typeof d.state.mappings === 'object' ? { ...d.state.mappings } : {},
      };
      notify();
    };
  }

  const supported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

  const describeShort = (m) => {
    if (!m) return '';
    return `${m.type === 'cc' ? 'C' : 'N'}${m.num}`;
  };

  const describe = (m) => {
    if (!m) return '—';
    return `CH ${m.ch + 1} · ${m.type === 'cc' ? 'CC' : 'Nota'} ${m.num}`;
  };

  function bindInputs() {
    if (!access) return;
    for (const input of access.inputs.values()) {
      input.onmidimessage = (ev) => onMessage(input, ev);
    }
  }

  function assign(sampleId, mapping) {
    const kNew = msgKey(mapping);
    const evictedSelf = [];
    for (const [sid, m] of Object.entries(state.mappings)) {
      if (sid !== sampleId && m && msgKey(m) === kNew) {
        delete state.mappings[sid];
        evictedSelf.push(sid);
      }
    }
    state.mappings[sampleId] = mapping;
    // Previne conflito GLOBAL: remove o mesmo botão de Cenas/GCs/Áudio/Mesa também!
    const evictedGlobal = evictMidiFromStore(GLOBAL_MIDI_KEY, GLOBAL_MIDI_BC, mapping);
    return { evictedSelf, evictedGlobal };
  }

  function onMessage(input, ev) {
    const data = ev?.data;
    if (!data || data.length < 2) return;
    if (state.deviceId && input.id !== state.deviceId) return;
    const status = data[0] & 0xf0;
    const ch = data[0] & 0x0f;
    const num = data[1];
    const val = data.length >= 3 ? data[2] : 0;

    let type = null;
    let trigger = false;
    if (status === 0x90) {
      if (val === 0) return; // Note Off em velocity 0
      type = 'note';
      trigger = true;
    } else if (status === 0x80) {
      return;
    } else if (status === 0xb0) {
      type = 'cc';
      const k = `${input.id}:${ch}:cc:${num}`;
      const wasHigh = !!ccLastHigh.get(k);
      const isHigh = val >= 64;
      ccLastHigh.set(k, isHigh);
      trigger = isHigh && !wasHigh;
    } else {
      return;
    }

    lastSignal = `${type === 'cc' ? 'CC' : 'Nota'} ${num} (CH ${ch + 1})`;
    if (!trigger) { notify(); return; }

    // Modo aprendizado / auto-preenchimento: NÃO dispara áudio no ar enquanto cadastra!
    if (learnId) {
      const mapping = { ch, type, num };
      const incoming = msgKey(mapping);
      const now = performance.now();
      if (auto && incoming === auto.lastKey && (now - auto.lastAt) < 1100) return;
      if (auto && (now - auto.lastAt) < 240) return;

      const targetId = learnId;
      const { evictedGlobal, evictedSelf } = assign(targetId, mapping);
      const conflictNote = evictedGlobal.length
        ? ` · ${t('removido de outro controle global')}`
        : evictedSelf.length
          ? ` · ${t('substituiu outro áudio')}`
          : '';
      if (auto) {
        auto.lastKey = incoming;
        auto.lastAt = now;
        auto.mapped++;
        if (auto.idx + 1 < auto.ids.length) {
          auto.idx++;
          setLearn(auto.ids[auto.idx]);
          save();
          toast?.(`${t('MIDI mapeado')}: ${describeShort(mapping)} → ${getSampleName(targetId)}${conflictNote}`, conflictNote ? 'warn' : 'ok');
        } else {
          const count = auto.mapped;
          auto = null;
          setLearn(null);
          save();
          toast?.(`${t('Assistente concluído')}: ${count} ${t('áudio(s) mapeado(s).')}`, 'ok');
        }
      } else {
        setLearn(null);
        save();
        toast?.(`${t('MIDI mapeado')}: ${describeShort(mapping)} → ${getSampleName(targetId)}${conflictNote}`, conflictNote ? 'warn' : 'ok');
      }
      return;
    }

    // Não dispara áudio do Pad enquanto outro painel estiver aprendendo MIDI!
    if (isOtherMidiLearning('pad')) return;

    // Disparo normal ao vivo: somente a janela dona da reprodução toca o áudio (evita som duplicado!)
    if (!shouldTrigger()) { notify(); return; }
    const k = msgKey({ ch, type, num });
    for (const [sampleId, m] of Object.entries(state.mappings)) {
      if (m && msgKey(m) === k) {
        try {
          const res = onTrigger?.(sampleId, { ch: ch + 1, type, num, val });
          if (res && typeof res.catch === 'function') res.catch(() => {});
        } catch {}
        break;
      }
    }
    notify();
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
        notify();
      };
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

  function autoStart() {
    if (supported() && Object.keys(state.mappings).length) enable({ silent: true });
  }

  async function startLearn(sampleId) {
    if (!sampleId) return false;
    if (!access && !(await enable())) return false;
    auto = null;
    setLearn(learnId === sampleId ? null : sampleId);
    notify();
    return !!learnId;
  }

  function stopLearn() {
    setLearn(null);
    auto = null;
    notify();
  }

  async function startAutoFill(sampleIds, { overwrite = false } = {}) {
    if (!access && !(await enable())) return false;
    const queue = (sampleIds || []).filter((id) => overwrite || !state.mappings[id]);
    if (!queue.length) {
      toast?.(t('Todos os áudios visíveis já estão mapeados.'), 'info');
      return false;
    }
    auto = { ids: queue, idx: 0, mapped: 0, lastKey: '', lastAt: 0 };
    setLearn(queue[0]);
    notify();
    return true;
  }

  function stepAutoFill(delta) {
    if (!auto) return;
    const next = auto.idx + delta;
    if (next < 0) return;
    if (next >= auto.ids.length) {
      const count = auto.mapped;
      auto = null;
      setLearn(null);
      notify();
      toast?.(`${t('Assistente concluído')}: ${count} ${t('áudio(s) mapeado(s).')}`, count ? 'ok' : 'info');
      return;
    }
    auto.idx = next;
    setLearn(auto.ids[next]);
    notify();
  }

  function stopAutoFill({ silent = false } = {}) {
    if (!auto) {
      if (learnId) { setLearn(null); notify(); }
      return;
    }
    const count = auto.mapped;
    auto = null;
    setLearn(null);
    notify();
    if (!silent) toast?.(`${t('Assistente concluído')}: ${count} ${t('áudio(s) mapeado(s).')}`, count ? 'ok' : 'info');
  }

  function fillSequentialCh1(sampleIds, { overwrite = false, startNote = 36 } = {}) {
    const queue = (sampleIds || []).filter((id) => overwrite || !state.mappings[id]);
    if (!queue.length) {
      toast?.(t('Todos os áudios visíveis já estão mapeados.'), 'info');
      return 0;
    }
    const used = new Set();
    if (!overwrite) {
      const globalMap = readMidiStore(GLOBAL_MIDI_KEY).mappings;
      for (const m of Object.values(state.mappings)) {
        if (m && m.ch === 0 && m.type === 'note') used.add(m.num);
      }
      for (const m of Object.values(globalMap)) {
        if (m && m.ch === 0 && m.type === 'note') used.add(m.num);
      }
    }
    let note = Math.max(0, Math.min(127, startNote));
    let count = 0;
    for (const id of queue) {
      while (note <= 127 && used.has(note)) note++;
      if (note > 127) break;
      used.add(note);
      assign(id, { ch: 0, type: 'note', num: note });
      note++;
      count++;
    }
    auto = null;
    learnId = null;
    save();
    toast?.(`${count} ${t('áudio(s) preenchidos em CH 1 (Nota 36+).')}`, 'ok');
    return count;
  }

  function clearSample(sampleId) {
    if (!state.mappings[sampleId]) return;
    delete state.mappings[sampleId];
    save();
  }

  function clearMany(sampleIds) {
    let removed = 0;
    for (const id of sampleIds || []) {
      if (state.mappings[id]) { delete state.mappings[id]; removed++; }
    }
    if (removed) {
      save();
      toast?.(`${removed} ${t('mapeamento(s) MIDI removido(s).')}`, 'info');
    }
    return removed;
  }

  function clearAll() {
    state.mappings = {};
    setLearn(null);
    auto = null;
    save();
    toast?.(t('Mapeamentos MIDI do Pad limpos.'), 'info');
  }

  function clearAllGlobal() {
    const res = clearAllMidiStores();
    state.mappings = {};
    setLearn(null);
    auto = null;
    notify();
    toast?.(`${t('Todos os mapeamentos MIDI foram limpos')} (${res.total}).`, 'info');
    return res;
  }

  function status() {
    return {
      supported: supported(),
      active: !!access,
      inputs: access ? [...access.inputs.values()].map((i) => ({ id: i.id, name: i.name || i.id })) : [],
      deviceId: state.deviceId,
      mappedCount: Object.keys(state.mappings).length,
      learnId,
      auto: auto ? { idx: auto.idx, total: auto.ids.length, currentId: auto.ids[auto.idx], mapped: auto.mapped } : null,
      lastSignal,
    };
  }

  function setDeviceId(id) {
    state.deviceId = String(id || '');
    save();
  }

  function subscribe(fn) {
    subs.add(fn);
    return () => subs.delete(fn);
  }

  return {
    enable,
    autoStart,
    startLearn,
    stopLearn,
    startAutoFill,
    stepAutoFill,
    stopAutoFill,
    fillSequentialCh1,
    clearSample,
    clearMany,
    clearAll,
    clearAllGlobal,
    setDeviceId,
    getMapping: (id) => state.mappings[id] || null,
    allMappings: () => ({ ...state.mappings }),
    describeShort,
    describe,
    status,
    subscribe,
  };
}

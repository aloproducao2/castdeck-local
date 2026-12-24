// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Utilitário universal de sincronização e prevenção de conflitos MIDI entre o
// controlador global (Cenas, Fontes, GCs, Overlays, Áudio, Mesa) e o Pad de Efeitos (/pad.html).

export const GLOBAL_MIDI_KEY = 'castdeck.midi.global.v1';
export const PAD_MIDI_KEY = 'castdeck.midi.pad.v1';
export const GLOBAL_MIDI_BC = 'castdeck.midi.global';
export const PAD_MIDI_BC = 'castdeck.pad.midi';

export const midiMsgKey = (m) => `${m.ch}:${m.type}:${m.num}`;

export function readMidiStore(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '{}');
    return {
      deviceId: typeof raw?.deviceId === 'string' ? raw.deviceId : '',
      mappings: raw?.mappings && typeof raw.mappings === 'object' && !Array.isArray(raw.mappings) ? { ...raw.mappings } : {},
    };
  } catch {
    return { deviceId: '', mappings: {} };
  }
}

export function broadcastMidiSync(bcName, state) {
  if (typeof BroadcastChannel === 'undefined' || !bcName) return;
  try {
    const ch = new BroadcastChannel(bcName);
    ch.postMessage({ type: 'sync', state });
    ch.close();
  } catch {}
}

export function writeMidiStore(key, state, bcName) {
  const clean = {
    deviceId: typeof state?.deviceId === 'string' ? state.deviceId : '',
    mappings: state?.mappings && typeof state.mappings === 'object' && !Array.isArray(state.mappings) ? { ...state.mappings } : {},
  };
  try { localStorage.setItem(key, JSON.stringify(clean)); } catch {}
  broadcastMidiSync(bcName, clean);
  return clean;
}

// Remove qualquer mapeamento com o mesmo canal/tipo/número do OUTRO store MIDI
// para impedir que o mesmo botão dispare duas ações ao mesmo tempo (ex.: Pad + Corte de cena).
export function evictMidiFromStore(key, bcName, mapping) {
  if (!mapping) return [];
  const targetKey = midiMsgKey(mapping);
  const store = readMidiStore(key);
  const removed = [];
  for (const [id, m] of Object.entries(store.mappings)) {
    if (m && midiMsgKey(m) === targetKey) {
      delete store.mappings[id];
      removed.push(id);
    }
  }
  if (removed.length) writeMidiStore(key, store, bcName);
  return removed;
}

// Encontra conflitos já gravados entre MIDI global e MIDI do Pad.
export function findCrossMidiConflicts() {
  const g = readMidiStore(GLOBAL_MIDI_KEY).mappings;
  const p = readMidiStore(PAD_MIDI_KEY).mappings;
  const byKey = new Map();
  for (const [id, m] of Object.entries(g)) {
    if (!m) continue;
    const k = midiMsgKey(m);
    if (!byKey.has(k)) byKey.set(k, { key: k, mapping: m, globalIds: [], padIds: [] });
    byKey.get(k).globalIds.push(id);
  }
  for (const [id, m] of Object.entries(p)) {
    if (!m) continue;
    const k = midiMsgKey(m);
    if (!byKey.has(k)) byKey.set(k, { key: k, mapping: m, globalIds: [], padIds: [] });
    byKey.get(k).padIds.push(id);
  }
  return [...byKey.values()].filter((x) => x.globalIds.length > 0 && x.padIds.length > 0);
}

// Resolve conflitos antigos mantendo o mapeamento global e removendo o duplicado do Pad.
export function resolveCrossMidiConflicts() {
  const conflicts = findCrossMidiConflicts();
  if (!conflicts.length) return 0;
  const p = readMidiStore(PAD_MIDI_KEY);
  let removed = 0;
  for (const c of conflicts) {
    for (const pid of c.padIds) {
      if (p.mappings[pid]) { delete p.mappings[pid]; removed++; }
    }
  }
  if (removed) writeMidiStore(PAD_MIDI_KEY, p, PAD_MIDI_BC);
  return removed;
}

// Limpa TODOS os mapeamentos MIDI do sistema (global + Pad) e sincroniza todas as janelas abertas.
export function clearAllMidiStores() {
  const g = readMidiStore(GLOBAL_MIDI_KEY);
  const p = readMidiStore(PAD_MIDI_KEY);
  const globalRemoved = Object.keys(g.mappings).length;
  const padRemoved = Object.keys(p.mappings).length;
  writeMidiStore(GLOBAL_MIDI_KEY, { deviceId: g.deviceId, mappings: {} }, GLOBAL_MIDI_BC);
  writeMidiStore(PAD_MIDI_KEY, { deviceId: p.deviceId, mappings: {} }, PAD_MIDI_BC);
  return { globalRemoved, padRemoved, total: globalRemoved + padRemoved };
}

// Conta mapeamentos em ambos os stores.
export function countAllMidiMappings() {
  const g = Object.keys(readMidiStore(GLOBAL_MIDI_KEY).mappings).length;
  const p = Object.keys(readMidiStore(PAD_MIDI_KEY).mappings).length;
  return { global: g, pad: p, total: g + p };
}

// Coordena o modo aprendizado entre MIDI global e Pad MIDI para evitar disparo acidental durante cadastro.
// Mantém uma janela curta (250 ms) após o término do learn para que o outro listener que receber
// o MESMO evento físico de nota/CC não dispare a ação antiga que acabou de ser substituída.
export function setMidiLearnOwner(owner) {
  try {
    if (owner) {
      globalThis.__cdMidiLearnOwner = owner;
    } else if (globalThis.__cdMidiLearnOwner) {
      globalThis.__cdMidiLearnDoneAt = Date.now();
      globalThis.__cdMidiLearnDoneBy = globalThis.__cdMidiLearnOwner;
      delete globalThis.__cdMidiLearnOwner;
    }
  } catch {}
}

export function isOtherMidiLearning(selfOwner) {
  try {
    const cur = globalThis.__cdMidiLearnOwner;
    if (cur && cur !== selfOwner) return true;
    const doneAt = Number(globalThis.__cdMidiLearnDoneAt || 0);
    const doneBy = globalThis.__cdMidiLearnDoneBy;
    return !!doneBy && doneBy !== selfOwner && (Date.now() - doneAt) < 250;
  } catch { return false; }
}

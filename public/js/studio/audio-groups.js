// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// Roteamento avançado de áudio por bus (multi-idioma).
//
// Cada grupo é uma sessão completa de transmissão/gravação (um Broadcaster = um
// MediaRecorder = um /ingest), com o vídeo do programa e o áudio de UM bus
// (Programa/Master ou A–G). Assim cada saída mantém a sincronia A/V do caminho
// atual e o servidor só precisa distinguir sessões por (estúdio, vertical, bus).
//
// Este módulo só é acionado quando o modo Avançado está ligado. Com ele
// desligado, o studio continua usando o caminho de um único Broadcaster.
import { Broadcaster } from './broadcaster.js';

export const AUDIO_BUS_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const PROGRAM_BUS = 'program';

export function normalizeAudioBus(value) {
  const v = String(value || PROGRAM_BUS).trim();
  if (v === PROGRAM_BUS) return PROGRAM_BUS;
  const up = v.toUpperCase();
  return AUDIO_BUS_IDS.includes(up) ? up : PROGRAM_BUS;
}

export function audioBusLabel(bus) {
  const b = normalizeAudioBus(bus);
  return b === PROGRAM_BUS ? 'Programa (Master)' : `Bus ${b}`;
}

// Agrupa destinos por bus e indica em qual grupo entra a gravação.
// Função pura para facilitar os testes unitários.
export function groupAudioSinks({ destinations = [], recordBus = null } = {}) {
  const groups = new Map();
  const ensure = (bus) => {
    const id = normalizeAudioBus(bus);
    if (!groups.has(id)) groups.set(id, { audioBus: id, destinationIds: [], record: false, localOut: false });
    return groups.get(id);
  };
  for (const d of destinations) {
    if (!d?.id) continue;
    ensure(d.audioBus).destinationIds.push(String(d.id));
  }
  if (recordBus) ensure(recordBus).record = true;
  return groups;
}

export function createAudioGroups({
  studioId,
  getVideoTrack,
  getAudioTrack,
  getBusLabel = (bus) => audioBusLabel(bus),
  onUpdate = () => {},
  onError = () => {},
  createBroadcaster = () => new Broadcaster(),
} = {}) {
  // key = `${vertical ? 'v' : 'h'}:${audioBus}`
  const groups = new Map();
  let stopping = false;

  const keyOf = (vertical, bus) => `${vertical ? 'v' : 'h'}:${normalizeAudioBus(bus)}`;
  const listFor = (vertical) => [...groups.values()].filter((g) => g.vertical === !!vertical);
  const hasOrientation = (vertical) => listFor(vertical).length > 0;
  const notify = (vertical) => {
    try {
      onUpdate(!!vertical);
    } catch (e) {
      console.warn('[audio-groups] onUpdate', e);
    }
  };

  function streamFor(vertical, bus) {
    const video = getVideoTrack?.(!!vertical);
    const audio = getAudioTrack?.(!!vertical, normalizeAudioBus(bus));
    if (!video || video.readyState !== 'live') {
      throw new Error(vertical ? 'Vídeo vertical indisponível para o áudio por bus.' : 'Vídeo do programa indisponível para o áudio por bus.');
    }
    if (!audio) throw new Error(`O ${audioBusLabel(bus)} não tem trilha de áudio disponível.`);
    const stream = new MediaStream([video, audio]);
    return stream;
  }

  function decorateOutput(o, g) {
    const bus = g.audioBus;
    const label = getBusLabel(bus) || audioBusLabel(bus);
    const base = { ...o, audioBus: bus, audioBusLabel: label, groupKey: g.key };
    if (bus !== PROGRAM_BUS && o.kind !== 'record' && !String(o.name || '').includes(label)) {
      base.name = `${o.name || (o.kind === 'local' ? 'Saída local' : 'Destino')} · ${label}`;
    }
    return base;
  }

  function snapshot(vertical) {
    const gs = listFor(vertical);
    if (!gs.length) return null;
    const outputs = [];
    for (const g of gs) {
      const st = g.lastStatus;
      for (const o of st?.outputs || []) {
        if (o.state === 'stopped') continue;
        // Enquanto o servidor confirma a parada, mostra só o que ainda está pedido neste grupo.
        if (o.kind === 'rtmp' && !g.destinationIds.includes(o.id)) continue;
        if (o.kind === 'record' && !g.record) continue;
        if (o.kind === 'local' && !g.localOut) continue;
        outputs.push(decorateOutput(o, g));
      }
    }
    const destinationIds = gs.flatMap((g) => g.destinationIds);
    const record = gs.some((g) => g.record);
    const first = gs.find((g) => g.lastStatus)?.lastStatus || {};
    const startedAt = Math.min(...gs.map((g) => g.startedAt || Date.now()));
    const status = {
      type: 'status',
      vertical: !!vertical,
      uptime: Date.now() - startedAt,
      preset: first.preset,
      encoder: first.encoder,
      fps: Number(first.fps) || 0,
      bitrate: first.bitrate || null,
      speed: first.speed || null,
      dropFrames: gs.reduce((n, g) => n + (Number(g.lastStatus?.dropFrames) || 0), 0),
      backlog: Math.max(0, ...gs.map((g) => Number(g.lastStatus?.backlog) || 0)),
      isRecording: record,
      isStreaming: destinationIds.length > 0,
      isLocalOutput: gs.some((g) => g.localOut),
      outputs,
      groups: gs.map((g) => ({
        key: g.key,
        audioBus: g.audioBus,
        audioBusLabel: getBusLabel(g.audioBus),
        vertical: g.vertical,
        destinationIds: [...g.destinationIds],
        record: g.record,
        localOut: g.localOut,
        startedAt: g.startedAt,
      })),
    };
    return {
      active: true,
      vertical: !!vertical,
      startedAt,
      destinationIds,
      record,
      localOut: gs.some((g) => g.localOut),
      buses: [...new Set(gs.map((g) => g.audioBus))],
      status,
      groups: status.groups,
    };
  }

  function attach(group, bc) {
    bc.on('status', (st) => {
      group.lastStatus = st;
      if (!group.startedAt) group.startedAt = Date.now();
      notify(group.vertical);
    });
    bc.on('ended', () => {
      if (groups.get(group.key) !== group) return;
      groups.delete(group.key);
      notify(group.vertical);
    });
    bc.on('error', (msg) => {
      if (stopping) return;
      try {
        onError(msg, group.vertical, group.audioBus);
      } catch {}
    });
  }

  async function startGroup({ vertical, audioBus, destinationIds = [], record = false, localOut = false, preset, presetInfo, encoder, videoKbps, keyframeSec = 2 }) {
    const bus = normalizeAudioBus(audioBus);
    const key = keyOf(vertical, bus);
    const existing = groups.get(key);
    if (existing) {
      const addIds = destinationIds.filter((id) => !existing.destinationIds.includes(id));
      if (addIds.length) {
        existing.destinationIds.push(...addIds);
        existing.broadcaster.startDestinations(addIds);
      }
      if (record && !existing.record) {
        existing.record = true;
        existing.broadcaster.startRecord();
      }
      if (localOut && !existing.localOut) {
        existing.localOut = true;
        existing.broadcaster.startLocal();
      }
      notify(vertical);
      return existing;
    }

    const bc = createBroadcaster();
    const group = { key, vertical: !!vertical, audioBus: bus, broadcaster: bc, destinationIds: [...destinationIds], record: !!record, localOut: !!localOut, startedAt: Date.now(), lastStatus: null };
    attach(group, bc);
    groups.set(key, group);

    try {
      const stream = streamFor(vertical, bus);
      const st = await bc.start({
        studioId,
        stream,
        destinationIds: group.destinationIds,
        record: group.record,
        localOut: group.localOut,
        preset,
        presetInfo,
        encoder,
        vertical: !!vertical,
        videoKbps,
        keyframeSec,
        audioBus: bus,
      });
      group.lastStatus = st;
      group.startedAt = Date.now();
      notify(vertical);
      return group;
    } catch (e) {
      if (groups.get(key) === group) groups.delete(key);
      try {
        bc.stop();
      } catch {}
      notify(vertical);
      throw e;
    }
  }

  // Inicia (ou completa) transmissão e gravação de uma orientação.
  async function start({ vertical = false, destinations = [], recordBus = null, localOut = false, preset, presetInfo, encoder, videoKbps, keyframeSec = 2 }) {
    stopping = false;
    const plan = groupAudioSinks({ destinations, recordBus });
    if (localOut) {
      const p = plan.get(PROGRAM_BUS) || { audioBus: PROGRAM_BUS, destinationIds: [], record: false, localOut: false };
      p.localOut = true;
      plan.set(PROGRAM_BUS, p);
    }
    if (!plan.size) return null;
    const errors = [];
    // Ordem estável: Programa primeiro, depois A–G.
    const order = [PROGRAM_BUS, ...AUDIO_BUS_IDS];
    const specs = [...plan.values()].sort((a, b) => order.indexOf(a.audioBus) - order.indexOf(b.audioBus));
    for (const spec of specs) {
      try {
        await startGroup({
          vertical,
          audioBus: spec.audioBus,
          destinationIds: spec.destinationIds,
          record: spec.record,
          localOut: spec.localOut,
          preset,
          presetInfo,
          encoder,
          videoKbps,
          keyframeSec,
        });
      } catch (e) {
        errors.push(`${audioBusLabel(spec.audioBus)}: ${e.message || e}`);
      }
    }
    if (errors.length) {
      // Não derruba os grupos que já subiram: o operador vê o erro e o estado real.
      try {
        onError(errors.join(' · '), !!vertical, 'mixed');
      } catch {}
    }
    notify(vertical);
    return snapshot(vertical);
  }

  async function startRecord({ vertical = false, audioBus = PROGRAM_BUS, preset, presetInfo, encoder, videoKbps, keyframeSec = 2 } = {}) {
    const bus = normalizeAudioBus(audioBus);
    return startGroup({ vertical, audioBus: bus, destinationIds: [], record: true, preset, presetInfo, encoder, videoKbps, keyframeSec });
  }

  function stopRecord(vertical = false) {
    for (const g of listFor(vertical)) {
      if (!g.record) continue;
      g.record = false;
      if (g.destinationIds.length || g.localOut) {
        g.broadcaster.stopRecord();
      } else {
        // Só gravava: encerra a sessão inteira para não deixar encoder/WS órfãos.
        groups.delete(g.key);
        try {
          g.broadcaster.stop();
        } catch {}
      }
    }
    notify(!!vertical);
  }

  function stopDestinations(vertical = false) {
    for (const g of listFor(vertical)) {
      if (!g.destinationIds.length) continue;
      g.destinationIds = [];
      if (g.record || g.localOut) {
        g.broadcaster.stopDestinations();
      } else {
        groups.delete(g.key);
        try {
          g.broadcaster.stop();
        } catch {}
      }
    }
    notify(!!vertical);
  }

  function stopDestination(id) {
    const destId = String(id || '');
    for (const g of [...groups.values()]) {
      if (!g.destinationIds.includes(destId)) continue;
      g.destinationIds = g.destinationIds.filter((x) => x !== destId);
      g.broadcaster.stopDest(destId);
      if (!g.destinationIds.length && !g.record && !g.localOut) {
        groups.delete(g.key);
        try {
          g.broadcaster.stop();
        } catch {}
      }
      notify(g.vertical);
      return true;
    }
    return false;
  }

  function reconnectDestination(id) {
    for (const g of groups.values()) {
      if (!g.destinationIds.includes(String(id || ''))) continue;
      g.broadcaster.reconnectDest(String(id));
      return true;
    }
    return false;
  }

  function hasDestination(id) {
    const destId = String(id || '');
    return [...groups.values()].some((g) => g.destinationIds.includes(destId));
  }

  function stopOrientation(vertical = false) {
    const gs = listFor(vertical);
    for (const g of gs) {
      groups.delete(g.key);
      try {
        g.broadcaster.stop();
      } catch {}
    }
    if (gs.length) notify(!!vertical);
  }

  function stopAll() {
    stopping = true;
    const gs = [...groups.values()];
    groups.clear();
    for (const g of gs) {
      try {
        g.broadcaster.stop();
      } catch {}
    }
    if (gs.length) {
      notify(false);
      if (gs.some((g) => g.vertical)) notify(true);
    }
  }

  return {
    start,
    startRecord,
    stopRecord,
    stopDestinations,
    stopDestination,
    reconnectDestination,
    hasDestination,
    stopOrientation,
    stopAll,
    snapshot,
    hasVertical: () => hasOrientation(true),
    hasHorizontal: () => hasOrientation(false),
    active: () => groups.size > 0,
    groups: () => [...groups.values()],
  };
}

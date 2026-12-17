// SPDX-License-Identifier: AGPL-3.0-or-later
// Testes unitários do áudio por bus: normalização, agrupamento, nomes de gravação e persistência.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Broadcast, normalizeAudioBus, audioBusLabel } from '../server/broadcast.js';
import { Store } from '../server/store.js';
import { groupAudioSinks, normalizeAudioBus as normalizeClientBus, AUDIO_BUS_IDS } from '../public/js/studio/audio-groups.js';

let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info).slice(0, 500))); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-audio-bus-unit-'));
try {
  // Normalização e rótulos (servidor e cliente)
  for (const [inp, exp] of [['program', 'program'], ['', 'program'], [undefined, 'program'], ['A', 'A'], ['b', 'B'], ['g', 'G'], ['H', 'program'], ['bus:B', 'program']]) {
    ok(`servidor normaliza ${JSON.stringify(inp)} -> ${exp}`, normalizeAudioBus(inp) === exp, normalizeAudioBus(inp));
    ok(`cliente normaliza ${JSON.stringify(inp)} -> ${exp}`, normalizeClientBus(inp) === exp, normalizeClientBus(inp));
  }
  ok('rótulo Programa', audioBusLabel('program') === 'Programa');
  ok('rótulo Bus B', audioBusLabel('b') === 'Bus B');
  ok('A–G são 7 buses', AUDIO_BUS_IDS.length === 7 && AUDIO_BUS_IDS.join('') === 'ABCDEFG');

  // Agrupamento de saídas: destinos do mesmo bus compartilham grupo; gravação entra no seu bus.
  const plan = groupAudioSinks({
    destinations: [
      { id: 'd1', audioBus: 'A' },
      { id: 'd2', audioBus: 'program' },
      { id: 'd3', audioBus: 'a' },
      { id: 'd4' },
    ],
    recordBus: 'B',
  });
  ok('agrupa A com 2 destinos', plan.get('A')?.destinationIds.join(',') === 'd1,d3', JSON.stringify([...plan]));
  ok('agrupa Programa com 2 destinos', plan.get('program')?.destinationIds.join(',') === 'd2,d4', JSON.stringify([...plan]));
  ok('gravação no Bus B', plan.get('B')?.record === true && plan.get('B')?.destinationIds.length === 0, JSON.stringify([...plan]));
  ok('bus sem uso não existe', !plan.has('C'));

  // Nomes de gravação e status
  const base = { ffmpegPath: 'ffmpeg', recordingsDir: () => dir, studio: { id: 's1', name: 'Teste' }, destinations: [], record: true, presetId: '720p30', encoder: 'libx264', vertical: false };
  const pgm = new Broadcast({ ...base });
  ok('PGM mantém nome sem sufixo', /^Teste_\d{4}.*\.mp4$/.test(pgm.status().outputs.find((o) => o.kind === 'record').file), JSON.stringify(pgm.status().outputs));
  ok('PGM status audioBus=program', pgm.status().audioBus === 'program' && pgm.status().isRecording === false);
  const busB = new Broadcast({ ...base, audioBus: 'B' });
  const fileB = busB.status().outputs.find((o) => o.kind === 'record').file;
  ok('Bus B usa sufixo _audio-B', /_audio-B\.mp4$/.test(fileB), fileB);
  ok('Bus B nome do output inclui Bus B', /Bus B/.test(busB.status().outputs.find((o) => o.kind === 'record').name));
  ok('Bus B status audioBus=B', busB.status().audioBus === 'B');
  const vB = new Broadcast({ ...base, audioBus: 'B', vertical: true });
  const fileVB = vB.status().outputs.find((o) => o.kind === 'record').file;
  ok('Vertical + Bus B combina _vertical_audio-B', /_vertical_audio-B\.mp4$/.test(fileVB), fileVB);
  const addBus = new Broadcast({ ...base, record: false, destinations: [{ id: 'x', name: 'X', url: 'rtmp://127.0.0.1:1/live/x', key: '' }], audioBus: 'C' });
  ok('addRecordOutput mantém sufixo do bus', (() => { const o = addBus.addRecordOutput(); return !!o && /_audio-C\.mp4$/.test(o.file); })());

  // Persistência: audioBus salvo não some ao editar nome/chave; ausente/inválido cai em Programa.
  const store = new Store(dir);
  await store.load();
  const d = store.upsertDestination({ name: 'Destino', platform: 'custom', url: 'rtmp://x/y', key: 'k' });
  ok('novo destino nasce em Programa', d.audioBus === 'program', d.audioBus);
  const d2 = store.upsertDestination({ id: d.id, name: 'Destino', url: 'rtmp://x/y', audioBus: 'b' });
  ok('salva audioBus=B', d2.audioBus === 'B', d2.audioBus);
  const d3 = store.upsertDestination({ id: d.id, name: 'Destino renomeado', url: 'rtmp://x/y' });
  ok('editar sem audioBus preserva B', d3.audioBus === 'B', d3.audioBus);
  const d4 = store.upsertDestination({ id: d.id, name: 'Destino renomeado', url: 'rtmp://x/y', audioBus: 'zzz' });
  ok('audioBus inválido cai em Programa', d4.audioBus === 'program', d4.audioBus);

  // BroadcastManager: chave distinta por bus (teste sem subir FFmpeg; só a coleção/método de status).
  const { BroadcastManager } = await import('../server/broadcast.js');
  const mgr = new BroadcastManager({ ffmpegInfo: { available: false }, recordingsDir: () => dir, store, ingest: null });
  ok('BroadcastManager começa vazio', mgr.list().length === 0);
  ok('stopAll não quebra sem sessões', (() => { mgr.stopAll(); return true; })());
} catch (e) {
  falhou = true;
  console.error('ERRO:', e.stack || e.message);
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
console.log(falhou ? '\nAUDIO_BUS_UNIT_FAIL' : '\nAUDIO_BUS_UNIT_OK');
process.exit(falhou ? 1 : 0);

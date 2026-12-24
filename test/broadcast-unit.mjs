// Regressão do bug que derrubava o "Entrar ao vivo": a Broadcast recebia videoKbps mas o
// construtor usava um parâmetro truncado (deoKbps) e estourava "videoKbps is not defined".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Broadcast, normalizeKeyframeSec } from '../server/broadcast.js';
import { videoEncoderArgs } from '../server/ffmpeg.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-bc-'));
const base = {
  ffmpegPath: 'ffmpeg',
  recordingsDir: () => dir,
  studio: { id: 's1', name: 'Teste' },
  destinations: [],
  record: true,
  presetId: '1080p30',
  encoder: 'libx264',
  inputMime: 'video/webm',
  vertical: false,
};
let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info))); };

try {
  const bc = new Broadcast({ ...base, videoKbps: 5000 });
  ok('constrói com videoKbps customizado', bc.preset.videoKbps === 5000, bc.preset.videoKbps);
  ok('preset 1080p30 aplicado', bc.preset.width === 1920 && bc.preset.height === 1080, JSON.stringify(bc.preset));
  const bc2 = new Broadcast({ ...base });
  ok('sem videoKbps usa o padrão do preset', bc2.preset.videoKbps === 6000, bc2.preset.videoKbps);
  const bc3 = new Broadcast({ ...base, videoKbps: 10 });
  ok('bitrate inválido cai no padrão', bc3.preset.videoKbps === 6000, bc3.preset.videoKbps);
  const bc4 = new Broadcast({ ...base, videoKbps: 9000, presetId: '720p60' });
  ok('preset 720p60 com bitrate customizado', bc4.preset.videoKbps === 9000, bc4.preset.videoKbps);
  // O status inicial é idle: só conta REC/LIVE quando a saída está de fato em `live`.
  ok('status inicial', bc.status().isRecording === false && bc.status().isStreaming === false, JSON.stringify(bc.status()));
  ok('keyframeSec padrão é 2', bc.keyframeSec === 2 && bc.status().keyframeSec === 2, bc.keyframeSec);
  const bcKf = new Broadcast({ ...base, keyframeSec: 4 });
  ok('keyframeSec customizado aceito (4s)', bcKf.keyframeSec === 4, bcKf.keyframeSec);
  ok('normalizeKeyframeSec cai em 2 para inválido', normalizeKeyframeSec(99) === 2 && normalizeKeyframeSec(1) === 1);

  const nvenc = videoEncoderArgs('h264_nvenc', 6000, 30, 2, { strictGop: true });
  ok('nvenc trava scenecut e força IDR em 2s', nvenc.includes('-no-scenecut') && nvenc.includes('-forced-idr') && nvenc.includes('-strict_gop') && nvenc.includes('60') && nvenc.includes('-force_key_frames'), nvenc.join(' '));
  const qsv = videoEncoderArgs('h264_qsv', 6000, 60, 2, { strictGop: true });
  ok('qsv força IDR e GOP 120 em 60fps', qsv.includes('-forced_idr') && qsv.includes('-idr_interval') && qsv.includes('120') && qsv.includes('-force_key_frames'), qsv.join(' '));
  const amf = videoEncoderArgs('h264_amf', 6000, 30, 2, { strictGop: true });
  ok('amf força IDR em 2s', amf.includes('-forced_idr') && amf.includes('60') && amf.includes('-force_key_frames'), amf.join(' '));
  const vaapi = videoEncoderArgs('h264_vaapi', 6000, 30, 2, { strictGop: true });
  ok('vaapi define idr_interval 0 e force_key_frames', vaapi.includes('-idr_interval') && vaapi.includes('-force_key_frames'), vaapi.join(' '));
  const vt = videoEncoderArgs('h264_videotoolbox', 6000, 30, 2, { strictGop: true });
  ok('videotoolbox recebe force_key_frames 2s', vt.includes('-force_key_frames') && vt.includes('expr:gte(t,n_forced*2)'), vt.join(' '));
  const x264 = videoEncoderArgs('libx264', 6000, 30, 2, { strictGop: true });
  ok('libx264 mantém keyint_min + sc_threshold 0 + force_key_frames', x264.includes('-keyint_min') && x264.includes('-sc_threshold') && x264.includes('-force_key_frames'), x264.join(' '));
} catch (e) {
  falhou = true;
  console.log('ERRO:', e.message);
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
console.log(falhou ? '\nBROADCAST_UNIT_FAIL' : '\nBROADCAST_UNIT_OK');
process.exit(falhou ? 1 : 0);

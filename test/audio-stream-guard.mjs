// Regressão do áudio "fritando" em live no YouTube (2026-12-08).
// O MediaRecorder NÃO pode ser pausado para backpressure e o FFmpeg precisa manter
// o resample async + limiter com headroom. Este teste é estático de propósito:
// falha rápido no CI antes de gerar um build de áudio ruim.
import fs from 'node:fs';

const bc = fs.readFileSync('public/js/studio/broadcaster.js', 'utf8');
const srv = fs.readFileSync('server/broadcast.js', 'utf8');
const mix = fs.readFileSync('public/js/studio/mixer.js', 'utf8');
const ff = fs.readFileSync('server/ffmpeg.js', 'utf8');
const studio = fs.readFileSync('public/js/studio/studio.js', 'utf8');
let falhou = false;
const ok = (nome, cond, info = '') => {
  if (!cond) falhou = true;
  console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info)));
};

ok('MediaRecorder não chama pause()', !/\.pause\s*\(/.test(bc.replace(/\/\/.*$/gm, '')), 'pause reintroduzido');
ok('sem _pauseRecorder', !/_pauseRecorder/.test(bc), '_pauseRecorder reintroduzido');
const m = bc.match(/MAX_WS_BUFFER\s*=\s*([0-9]+)\s*\*\s*1024\s*\*\s*1024/);
ok('buffer de transporte >= 96 MB', !!m && Number(m[1]) >= 96, m?.[1]);
ok('Opus de transporte em 192 kbps', /audioBitsPerSecond:\s*192_000/.test(bc), 'bitrate de transporte alterado');
ok('FFmpeg fixa 48 kHz no resample', /aresample=48000:async=1:first_pts=0:min_hard_comp=0\.100/.test(srv), 'resample removido/alterado');
ok('FFmpeg mantém limiter em -1 dBFS', /alimiter=limit=0\.89:level=false:attack=1:release=50/.test(srv), 'alimiter removido/alterado');
ok('FFmpeg mantém fila de muxing 8192', /'\-max_muxing_queue_size',\s*'8192'/.test(srv), 'fila removida/alterada');
ok('não voltou aresample async=0', !/aresample=async=0/.test(srv), 'async=0 reintroduzido');
ok('NVENC disponível no catálogo', /h264_nvenc:\s*\{/.test(ff), 'NVENC sumiu');
ok('NVENC usa args clássicos (sem forçar timebase)', /case 'h264_nvenc':/.test(ff) && /'-tune', 'll'/.test(ff) && !/'-enc_time_base'/.test(ff) && !/'-fps_mode', 'cfr'/.test(ff), 'NVENC voltou a forçar FPS/timebase');
ok('bestEncoder começa em libx264', /const ordem = \['libx264'/.test(ff), 'preferência de hardware voltou');
ok('encoder padrão é CPU', /S\.encoder = encs\.some\([^\n]+\) \? S\.brand\.encoder : 'libx264'/.test(studio), 'fallback não é CPU');
ok('saída FLV direta (sem MPEG-TS intermediário)', /'-f', 'flv'/.test(srv) && /'-f', 'flv', '-i', 'pipe:0'/.test(srv) && !/'-f', 'mpegts', 'pipe:1'/.test(srv), 'voltou a remuxar MPEG-TS');
ok('mixer limita em -6 dB / 20:1 / 1 ms', /limiter\.threshold\.value = -6;/.test(mix) && /limiter\.ratio\.value = 20;/.test(mix) && /limiter\.attack\.value = 0\.001;/.test(mix), 'limiter do programa afrouxado');

console.log(falhou ? '\nAUDIO_STREAM_GUARD_FAIL' : '\nAUDIO_STREAM_GUARD_OK');
process.exit(falhou ? 1 : 0);

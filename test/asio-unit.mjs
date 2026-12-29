// Testes do ASIO nativo (qualquer driver ASIO x64): estático + unidade + bridge real.
// Rode com `npm run test:asio`. Em máquinas sem driver ASIO utilizável, o teste ao vivo é SKIP.
// Com um servidor rodando (BASE=http://127.0.0.1:3123), valida também as rotas e os WebSockets.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import {
  findAsioBridge,
  normalizeChannelList,
  normalizeClsid,
  describeAsioError,
  encodeAsioFrame,
  AsioFrameParser,
  pcmFromPayload,
  AsioService,
  AsioEngine,
  bridgeBinName,
  normalizeDeviceConfig,
  coerceDeviceConfig,
  rangeToEngineArg,
  ASIO_FRAME_JSON,
  ASIO_FRAME_PCM,
} from '../server/asio.js';

let falhou = false;
const ok = (nome, cond, info = '') => {
  if (!cond) falhou = true;
  console.log(`${cond ? 'OK   ' : 'FALHA'} ${nome}${cond ? '' : ' :: ' + String(info)}`);
};
const read = (p) => fs.readFileSync(p, 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isWin = process.platform === 'win32';

// ---------------------------------------------------------------------------
// 1) Estático: integração no app, rotas, build e instalador
// ---------------------------------------------------------------------------
const studio = read('public/js/studio/studio.js');
const index = read('server/index.js');
const asioServer = read('server/asio.js');
const build = read('build/build-exe.mjs');
const iss = read('build/installer/CastDeck.iss');
const pkg = JSON.parse(read('package.json'));

ok('estúdio importa createAsio', /import \{ createAsio \} from '\.\/asio\.js'/.test(studio));
ok('estúdio instancia createAsio', /asio = createAsio\(\{/.test(studio) && /registerInput: \(\{ id, name, tag, node, release \}\) => registerAuxAudioNode\(/.test(studio));
ok('aba ASIO no grupo Áudio', /\['asio', 'ASIO', 'signal'/.test(studio));
ok('painel #panel-asio existe', /id="panel-asio"/.test(studio) && /asio: \(\) => asio\?\.render\(\)/.test(studio));
ok('tick do painel ASIO no render loop', /if \(tabOpen\('asio'\)\) asio\?\.tick\?\.\(\);/.test(studio));
ok('fonte ASIO remove liberando o WebSocket', /function registerAuxAudioNode/.test(studio) && /item\?\.release\?\.\(\)/.test(studio));
ok('worklets de captura e saída existem', fs.existsSync('public/js/studio/asio-capture-worklet.js') && fs.existsSync('public/js/studio/asio-playback-worklet.js'));
ok('worklet de captura registra asio-capture', /registerProcessor\('asio-capture'/.test(read('public/js/studio/asio-capture-worklet.js')));
ok('worklet de saída registra asio-playback', /registerProcessor\('asio-playback'/.test(read('public/js/studio/asio-playback-worklet.js')));
ok('servidor importa AsioService', /import \{ AsioService[^}]*\} from '\.\/asio\.js'/.test(index));
ok('rotas ASIO local-only', /const asioLocalOnly = /.test(index) && /api\.get\('\/asio\/status', asioLocalOnly/.test(index) && /api\.get\('\/asio\/drivers', asioLocalOnly/.test(index) && /api\.get\('\/asio\/driver', asioLocalOnly/.test(index) && /api\.post\('\/asio\/test-tone', asioLocalOnly/.test(index));
ok('WebSockets /asio/capture e /asio/playback', /pathname === '\/asio\/capture' \|\| pathname === '\/asio\/playback'/.test(index) && /asio\.attachCapture\(ws, query\)/.test(index) && /asio\.attachPlayback\(ws, query\)/.test(index));
ok('shutdown encerra o ASIO', /asio\.stopAll\(\)/.test(index));
ok('build compila/copia o bridge ASIO', /function buildAsioBridge/.test(build) && /castdeck-asio\.exe/.test(build));
ok('instalador inclui castdeck-asio.exe', /castdeck-asio\.exe/.test(iss));
ok('script test:asio no package.json', pkg.scripts?.['test:asio'] === 'node test/asio-unit.mjs' && /test\/asio-unit\.mjs/.test(pkg.scripts?.['test:unit'] || ''));
ok('bridge não linka SDK da Steinberg (Cargo sem dependências)', !/\[dependencies\]/.test(read('native/asio-bridge/Cargo.toml')) && !fs.existsSync('native/asio-bridge/asio'));
ok('servidor descreve erro de driver ocupado em PT-BR', /function describeAsioError/.test(asioServer) && /único aplicativo por vez/.test(asioServer));
// Tela de configuração do dispositivo no estilo REAPER
const asioUi = read('public/js/studio/asio.js');
ok('UI tem tela "Configurações do dispositivo de áudio"', /Configurações do dispositivo de áudio/.test(asioUi) && /id="asio-device"/.test(asioUi));
ok('UI tem Sistema de áudio ASIO + picker de driver ASIO', /id="asio-system"/.test(asioUi) && /<option value="asio">ASIO<\/option>/.test(asioUi) && /id="asio-driver"/.test(asioUi));
ok('UI tem Habilitar entradas + Primeiro/Último', /id="asio-in-enabled"/.test(asioUi) && /id="asio-in-first"/.test(asioUi) && /id="asio-in-last"/.test(asioUi));
ok('UI tem Faixa de saída (Primeiro/Último)', /Faixa de saída:/.test(asioUi) && /id="asio-out-first"/.test(asioUi) && /id="asio-out-last"/.test(asioUi));
ok('UI tem Solicitar taxa de amostragem e tamanho de bloco', /Solicitar taxa de amostragem:/.test(asioUi) && /id="asio-req-rate"/.test(asioUi) && /id="asio-rate-val"/.test(asioUi) && /Solicitar tamanho de bloco:/.test(asioUi) && /id="asio-req-buf"/.test(asioUi) && /id="asio-buf-val"/.test(asioUi));
ok('UI tem botão ASIO Configuration…', /ASIO Configuration…/.test(asioUi) && /id="asio-open-panel"/.test(asioUi) && /\/asio\/control-panel/.test(asioUi));
ok('UI aplica config via PUT /asio/config', /\/asio\/config', \{ method: 'PUT'/.test(asioUi) && /queueApplyConfig/.test(asioUi));
ok('catálogo + Fontes tem a opção "Fonte ASIO"', /data-pick="asio"/.test(studio) && /Fonte ASIO/.test(studio) && /data-cat="audio"/.test(studio));
ok('"Fonte ASIO" abre o seletor de driver/canais (openSourceDialog)', /async function openSourceDialog/.test(asioUi) && /id="as-driver"/.test(asioUi) && /id="as-pair"/.test(asioUi) && /id="as-add"/.test(asioUi) && /p === 'asio'.*openSourceDialog/.test(studio));
ok('seletor de Fonte ASIO permite abrir as configurações ASIO', /id="as-open-settings"/.test(asioUi) && /openAsioPanel: \(\) => openSideTab\('asio'\)/.test(studio));
ok('Mixer oferece botão + ASIO para adicionar fonte', /id="ax-add-asio"/.test(read('public/js/studio/audio-ui.js')) && /onAddAsio: \(\) => asio\?\.openSourceDialog\?\.\(\)/.test(studio));
ok('paleta de comandos tem "Adicionar Fonte ASIO"', /act:asio-source/.test(studio) && /Adicionar Fonte ASIO/.test(studio));
// Outros locais do app com entrada/saída de áudio que também oferecem ASIO
const audioUiSrc = read('public/js/studio/audio-ui.js');
const mixerSrc = read('public/js/studio/mixer.js');
const popoutSrc = read('public/js/audio-popout.js');
ok('Mixer: seletor "Adicionar fonte" lista entradas ASIO', /asioOptGroup\(getAsioInputs\)/.test(audioUiSrc) && /onAsioInputAdd/.test(audioUiSrc) && /getAsioInputs: \(\) => asio\?\.inputOptions/.test(studio));
ok('Mixer: Master, buses A–G e Retorno têm opções ASIO', /asioOptGroup\(getAsioOutputs\)/.test(audioUiSrc) && /getAsioOutputFor\?\.\(b\)/.test(audioUiSrc) && /getAsioOutputFor\?\.\('program'\)/.test(audioUiSrc) && /getAsioOutputFor\?\.\('monitor'\)/.test(audioUiSrc));
ok('mixer.js tem soma do retorno (monitorMix) e mute da saída padrão', /this\.monitorMix = /.test(mixerSrc) && /this\.monitorOut = /.test(mixerSrc) && /setMonitorOutputEnabled\(/.test(mixerSrc));
ok('ASIO tem fonte "monitor" (Retorno / Fone) nas saídas', /\['monitor', 'Retorno \/ Fone \(monitor\)'\]/.test(asioUi) && /source === 'monitor'/.test(asioUi) && /setOutputFor/.test(asioUi));
ok('Intercom recebe opções ASIO na saída de áudio', /asio\?\.outputOptions\?\.\(\) \|\| \[\]/.test(studio) && /asio\?\.setOutputFor\?\.\('monitor'/.test(studio));
ok('popout da mesa recebe os seletores ASIO e o botão + ASIO', /onAddAsio: \(\) => studio\.openAsioSourceDialog/.test(popoutSrc) && /getAsioOutputs: \(\) => studio\.getAsioOutputs/.test(popoutSrc) && /getAsioInputs: \(\) => studio\.getAsioInputs/.test(popoutSrc));
ok('estúdio expõe helpers ASIO para o popout', /openAsioSourceDialog: \(\) =>/.test(studio) && /getAsioOutputs: \(\) => asio\?\.outputOptions/.test(studio) && /onAsioOutputChange: \(source, value\) => asio\?\.setOutputFor/.test(studio));
ok('diálogo "Entrada de áudio" oferece "Escolher fonte ASIO…"', /id="ai-asio"/.test(studio) && /Escolher fonte ASIO…/.test(studio) && /choice === '__asio__'/.test(studio));
ok('servidor expõe GET/PUT /asio/config e POST /asio/control-panel', /api\.get\('\/asio\/config', asioLocalOnly/.test(index) && /api\.put\('\/asio\/config', asioLocalOnly/.test(index) && /api\.post\('\/asio\/control-panel', asioLocalOnly/.test(index));
ok('bridge tem comando panel e control_panel()', /fn run_panel/.test(read('native/asio-bridge/src/main.rs')) && /fn control_panel/.test(read('native/asio-bridge/src/asio_ffi.rs')) && /fn pump_until_no_panels/.test(read('native/asio-bridge/src/win.rs')));
ok('engine aceita faixas/none e taxa 0', /parse_channel_list/.test(read('native/asio-bridge/src/engine.rs')) && /"none"/.test(read('native/asio-bridge/src/engine.rs')) && /open-panel/.test(read('native/asio-bridge/src/engine.rs')));

// ---------------------------------------------------------------------------
// 2) Unidade: utilitários puros
// ---------------------------------------------------------------------------
ok('normalizeChannelList("0,1")', JSON.stringify(normalizeChannelList('0,1').channels) === '[0,1]');
ok('normalizeChannelList deduplica e ignora espaços', JSON.stringify(normalizeChannelList(' 2, 1, 2 ').channels) === '[2,1]');
ok('normalizeChannelList rejeita texto', !!normalizeChannelList('a,b').error);
ok('normalizeChannelList rejeita canal fora do limite e vazio', !!normalizeChannelList('64').error && !!normalizeChannelList('-1').error && !!normalizeChannelList('').error);
ok('normalizeChannelList aceita array', JSON.stringify(normalizeChannelList([3, 4]).channels) === '[3,4]');
ok('normalizeClsid normaliza para maiúsculas com chaves', normalizeClsid('a80362ff-ce76-4dd9-874a-704c57bf0d6a') === '{A80362FF-CE76-4DD9-874A-704C57BF0D6A}');
ok('normalizeClsid rejeita lixo', normalizeClsid('dante') === '' && normalizeClsid('{123}') === '');
ok('describeAsioError traduz driver ocupado (qualquer driver)', /único aplicativo por vez/.test(describeAsioError('Device in use by another application')));
ok('describeAsioError mantém a mensagem do driver', describeAsioError('Sem dispositivo') === 'Sem dispositivo');
ok('describeAsioError usa fallback quando vazio', /Falha desconhecida no ASIO/.test(describeAsioError('')));
ok('bridgeBinName é castdeck-asio.exe no Windows', bridgeBinName('win32') === 'castdeck-asio.exe');

// ---------------------------------------------------------------------------
// 2b) Configuração do dispositivo ASIO (estilo REAPER)
// ---------------------------------------------------------------------------
{
  const def = normalizeDeviceConfig({}, { inputs: 16, outputs: 8 });
  ok('config padrão usa todos os canais do driver', def.inputs.enabled === true && def.inputs.first === 0 && def.inputs.last === 15 && def.outputs.first === 0 && def.outputs.last === 7);
  ok('config padrão não pede taxa nem bloco', def.requestRate.enabled === false && def.requestRate.value === 48000 && def.requestBuffer.enabled === false && def.requestBuffer.value === 256);
  const c2 = normalizeDeviceConfig(
    { inputs: { enabled: false, first: 3, last: 5 }, outputs: { first: 2, last: 40 }, requestRate: { enabled: true, value: 96000 }, requestBuffer: { enabled: true, value: 512 } },
    { inputs: 8, outputs: 4 },
  );
  ok('config limita a faixa aos canais do driver', c2.inputs.enabled === false && c2.inputs.first === 3 && c2.inputs.last === 5 && c2.outputs.first === 2 && c2.outputs.last === 3);
  ok('config guarda taxa/bloco solicitados', c2.requestRate.enabled === true && c2.requestRate.value === 96000 && c2.requestBuffer.enabled === true && c2.requestBuffer.value === 512);
  const c3 = normalizeDeviceConfig({ inputs: { first: 9, last: 2 } }, { inputs: 8, outputs: 8 });
  ok('config normaliza first/last fora de ordem', c3.inputs.first === 7 && c3.inputs.last === 7);
  let threw = '';
  try { coerceDeviceConfig({ inputs: { first: 4, last: 2 } }); } catch (e) { threw = e.message; }
  ok('coerce rejeita último < primeiro (entrada)', /maior ou igual/.test(threw));
  threw = '';
  try { coerceDeviceConfig({ outputs: { first: 3, last: 1 } }); } catch (e) { threw = e.message; }
  ok('coerce rejeita último < primeiro (saída)', /maior ou igual/.test(threw));
  threw = '';
  try { coerceDeviceConfig({ requestRate: { enabled: true, value: 1000 } }); } catch (e) { threw = e.message; }
  ok('coerce rejeita taxa fora do intervalo', /Taxa de amostragem/.test(threw), threw);
  threw = '';
  try { coerceDeviceConfig({ requestBuffer: { enabled: true, value: 4 } }); } catch (e) { threw = e.message; }
  ok('coerce rejeita bloco fora do intervalo', /Tamanho de bloco/.test(threw), threw);
  const merged = coerceDeviceConfig({ requestRate: { enabled: true, value: 44100 } }, normalizeDeviceConfig({ inputs: { first: 1, last: 3 } }, { inputs: 8, outputs: 8 }));
  ok('coerce preserva campos não enviados', merged.inputs.first === 1 && merged.inputs.last === 3 && merged.requestRate.enabled === true && merged.requestRate.value === 44100);
  ok('rangeToEngineArg converte faixa/desabilitado', rangeToEngineArg({ first: 0, last: 3 }) === '0-3' && rangeToEngineArg({ enabled: false, first: 0, last: 1 }) === 'none' && rangeToEngineArg(null) === 'none');
  // Argumentos do motor conforme a tela (o que realmente vai para o castdeck-asio.exe)
  const cfgOn = normalizeDeviceConfig({ inputs: { enabled: true, first: 0, last: 1 }, outputs: { first: 2, last: 5 }, requestRate: { enabled: true, value: 48000 }, requestBuffer: { enabled: true, value: 256 } }, { inputs: 16, outputs: 16 });
  const engOn = new AsioEngine({ clsid: 'a80362ff-ce76-4dd9-874a-704c57bf0d6a', bridgePath: 'x', config: cfgOn, logger: { log() { }, warn() { } } });
  const argsOn = engOn._args().join(' ');
  ok('motor recebe --rate/--buffer/--inputs/--outputs da config', argsOn.includes('--rate 48000') && argsOn.includes('--buffer 256') && argsOn.includes('--inputs 0-1') && argsOn.includes('--outputs 2-5'), argsOn);
  const cfgOff = normalizeDeviceConfig({ inputs: { enabled: false }, outputs: { first: 0, last: 1 } }, { inputs: 16, outputs: 16 });
  const engOff = new AsioEngine({ clsid: '{A80362FF-CE76-4DD9-874A-704C57BF0D6A}', bridgePath: 'x', config: cfgOff, logger: { log() { }, warn() { } } });
  const argsOff = engOff._args().join(' ');
  ok('sem solicitar taxa/bloco: --rate 0, sem --buffer, entradas none', argsOff.includes('--rate 0') && !argsOff.includes('--buffer') && argsOff.includes('--inputs none') && argsOff.includes('--outputs 0-1'), argsOff);
}

// ---------------------------------------------------------------------------
// 3) Protocolo de frames (JSON + PCM) com quebras arbitrárias
// ---------------------------------------------------------------------------
{
  const got = [];
  const parser = new AsioFrameParser((kind, payload) => got.push({ kind, payload: Buffer.from(payload) }));
  const json = Buffer.from(JSON.stringify({ type: 'ready', driverName: 'Realtek ASIO' }));
  const pcm = new Float32Array([0.25, -0.5, 0.75, -1]);
  const pcmBuf = Buffer.from(pcm.buffer);
  const wire = Buffer.concat([encodeAsioFrame(ASIO_FRAME_JSON, json), encodeAsioFrame(ASIO_FRAME_PCM, pcmBuf)]);
  // alimenta byte a byte em alguns pontos e em blocos quebrados
  for (let i = 0; i < wire.length; i += 3) parser.push(wire.subarray(i, i + 3));
  ok('parser remonta 2 frames com quebras', got.length === 2 && got[0].kind === ASIO_FRAME_JSON && got[1].kind === ASIO_FRAME_PCM);
  ok('payload JSON íntegro', JSON.parse(got[0].payload.toString()).driverName === 'Realtek ASIO');
  const back = pcmFromPayload(got[1].payload);
  ok('payload PCM f32le íntegro', back.length === 4 && back[0] === 0.25 && back[1] === -0.5 && back[2] === 0.75 && back[3] === -1);
  let seen = 0;
  const p3 = new AsioFrameParser((kind) => {
    if (kind === ASIO_FRAME_JSON) seen++;
  });
  p3.push(Buffer.from([9, 0xff, 0xff, 0xff, 0x7f])); // tamanho absurdo → limpa o buffer
  p3.push(encodeAsioFrame(ASIO_FRAME_JSON, Buffer.from('{"type":"pong"}')));
  ok('tamanho absurdo descarta o lote e o próximo frame válido é lido', seen === 1);
}

// ---------------------------------------------------------------------------
// 4) Localização do bridge (env, runtimeDir fora do snapshot)
// ---------------------------------------------------------------------------
{
  const tmp = path.join(os.tmpdir(), 'castdeck-asio-test-' + Date.now());
  const snap = path.join(tmp, 'snapshot', 'build', 'vendor', 'win-x64');
  const runtime = path.join(tmp, 'runtime');
  fs.mkdirSync(snap, { recursive: true });
  fs.writeFileSync(path.join(snap, 'castdeck-asio.exe'), 'fake-bridge');
  const found = findAsioBridge(process.cwd(), { ASIO_BRIDGE_PATH: path.join(snap, 'castdeck-asio.exe') }, runtime);
  if (isWin) {
    ok('findAsioBridge extrai do snapshot para runtimeDir', found === path.join(runtime, 'castdeck-asio.exe') && fs.existsSync(found) && fs.readFileSync(found, 'utf8') === 'fake-bridge');
  } else {
    ok('findAsioBridge indisponível fora do Windows', found === '');
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

const bridgeRel = path.join('native', 'asio-bridge', 'target', 'release', bridgeBinName());
const bridge = findAsioBridge(process.cwd(), {});
ok('bridge compilado encontrado', !isWin || (fs.existsSync(bridgeRel) && bridge === path.resolve(bridgeRel)), bridge || bridgeRel);

// ---------------------------------------------------------------------------
// 5) Bridge real: version / list / info
// ---------------------------------------------------------------------------
if (isWin && fs.existsSync(bridgeRel)) {
  const ver = spawnSync(bridgeRel, ['version'], { encoding: 'utf8', timeout: 5000 });
  let vj = {};
  try { vj = JSON.parse(ver.stdout.trim()); } catch { }
  ok('bridge responde version (protocolo 1, x64)', ver.status === 0 && vj.name === 'castdeck-asio' && vj.protocol === 1 && vj.arch === 'x64', ver.stdout || ver.stderr);

  const ls = spawnSync(bridgeRel, ['list', '--json'], { encoding: 'utf8', timeout: 8000 });
  let lj = {};
  try { lj = JSON.parse((ls.stdout || '').trim().split(/\r?\n/).pop()); } catch { }
  ok('bridge lista drivers ASIO registrados', ls.status === 0 && Array.isArray(lj.drivers), ls.stderr || ls.stdout);
  // Todos os drivers por igual: lista em ordem alfabética (sem prioridade para nenhum driver).
  const nomes = (lj.drivers || []).map((d) => String(d.keyName || '').toLowerCase());
  const ordenado = nomes.every((n, i) => i === 0 || nomes[i - 1] <= n);
  ok('lista de drivers em ordem alfabética (sem driver privilegiado)', lj.drivers?.length > 0 && ordenado, nomes.slice(0, 4).join(' | '));
  const alvo = (lj.drivers || []).find((d) => d.dllExists && d.arch === 'x64') || null;
  if (alvo) {
    const inf = spawnSync(bridgeRel, ['info', alvo.clsid, '--json'], { encoding: 'utf8', timeout: 10000 });
    let ij = {};
    try { ij = JSON.parse((inf.stdout || '').trim().split(/\r?\n/).pop()); } catch { }
    ok('sonda de driver devolve JSON com ok booleano', typeof ij.ok === 'boolean' && ij.clsid === alvo.clsid, inf.stdout || inf.stderr);
    if (ij.ok) ok('driver sondado respondeu com canais e taxa', ij.channels?.inputs >= 0 && ij.channels?.outputs >= 0 && ij.sampleRate > 0, JSON.stringify(ij.channels));
    else ok('erro do driver é preservado/mensagem presente', typeof ij.error === 'string' && ij.error.length > 0, ij.error);
  } else {
    console.log('SKIP nenhum driver ASIO x64 instalado nesta máquina');
  }
} else {
  console.log('SKIP bridge real ausente (compile native/asio-bridge)');
}

// ---------------------------------------------------------------------------
// 6) AsioService ao vivo com um driver ASIO utilizável (env CASTDECK_ASIO_TEST_DRIVER ou Realtek ASIO)
// ---------------------------------------------------------------------------
class FakeWs extends EventEmitter {
  constructor(name) {
    super();
    this.name = name;
    this.readyState = 1;
    this.bufferedAmount = 0;
    this.json = [];
    this.pcmFrames = 0;
    this.closed = null;
  }
  send(d) {
    if (this.readyState !== 1) return;
    if (Buffer.isBuffer(d)) this.pcmFrames += d.length; // bytes
    else {
      try { this.json.push(JSON.parse(String(d))); } catch { this.json.push(String(d)); }
    }
  }
  close(code, reason) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.closed = { code, reason };
    this.emit('close', code, reason);
  }
}

async function liveTest() {
  const svc = new AsioService({ root: process.cwd(), logger: { log() { }, warn() { }, error() { } } });
  svc.idleMs = 60000;
  const list = svc.listDrivers();
  ok('serviço lista drivers ASIO', list.available && (list.drivers || []).length > 0, list.error);
  ok('status do serviço não privilegia nenhum driver', svc.status().dante === undefined && typeof svc.defaultDriverKey() === 'string');

  // Escolhe um driver para o teste ao vivo: env CASTDECK_ASIO_TEST_DRIVER ou Realtek ASIO.
  const candidates = [process.env.CASTDECK_ASIO_TEST_DRIVER, 'Realtek ASIO'].filter(Boolean);
  let liveKey = '';
  let liveInfo = null;
  for (const cand of candidates) {
    const info = await svc.probeDriver(cand);
    if (info?.ok && (info.channels?.inputs || 0) > 0 && (info.channels?.outputs || 0) > 0) {
      liveKey = normalizeClsid(info.clsid) || info.clsid;
      liveInfo = info;
      break;
    }
  }
  if (!liveKey) {
    console.log('SKIP teste ao vivo: nenhum driver ASIO abriu com entrada e saída (defina CASTDECK_ASIO_TEST_DRIVER)');
    await svc.stopAll();
    return;
  }
  console.log(`     usando driver ao vivo: ${liveInfo.driverName} (${liveInfo.channels.inputs} in / ${liveInfo.channels.outputs} out)`);
  const inCh = liveInfo.channels.inputs >= 2 ? [0, 1] : [0];
  const outCh = liveInfo.channels.outputs >= 2 ? [0, 1] : [0];
  const cap = new FakeWs('cap');
  await svc.attachCapture(cap, { driver: liveKey, channels: inCh.join(','), label: 'teste in' });
  const helloCap = cap.json.find((m) => m.type === 'hello');
  ok('captura: hello com PCM 48 kHz', !!helloCap && helloCap.sampleRate === 48000 && helloCap.channels.length === inCh.length, JSON.stringify(cap.json[0]));

  const play = new FakeWs('play');
  await svc.attachPlayback(play, { driver: liveKey, channels: outCh.join(','), label: 'teste out' });
  const helloPlay = play.json.find((m) => m.type === 'hello');
  ok('saída: hello com PCM 48 kHz', !!helloPlay && helloPlay.sampleRate === 48000 && helloPlay.channels.length === outCh.length, JSON.stringify(play.json[0]));

  // Alimenta a saída com uma senoide de 330 Hz em tempo real (blocos de 256 quadros a cada 5,33 ms).
  const block = 256;
  const nOut = outCh.length;
  let phase = 0;
  const timer = setInterval(() => {
    const out = new Float32Array(block * nOut);
    for (let f = 0; f < block; f++) {
      const v = Math.sin(phase) * 0.2;
      phase += (2 * Math.PI * 330) / 48000;
      for (let c = 0; c < nOut; c++) out[f * nOut + c] = v;
    }
    play.emit('message', Buffer.from(out.buffer), true);
  }, 5);
  await sleep(1400);
  const tone = await svc.testTone({ driver: liveKey, channels: outCh, hz: 440, seconds: 0.3, level: 0.04 });
  ok('tom de teste aceito', tone.ok === true && tone.channels.length === outCh.length);
  await sleep(600);
  clearInterval(timer);

  const st = svc.status();
  const capFrames = cap.pcmFrames / 4 / inCh.length;
  ok('captura entregou PCM contínuo (≥ 1 s)', capFrames >= 48000, `${capFrames} quadros`);
  const pS = st.sessions.playback[0];
  ok('saída recebeu PCM do cliente', (pS?.receivedFrames || 0) > 48000 * 0.6, JSON.stringify(pS));
  const eng = st.engines.find((e) => e.clsid === liveKey);
  ok('motor ASIO rodando com callbacks', !!eng?.info && eng.stats.callbacks > 20, JSON.stringify(eng?.stats));
  ok('motor sem sobrecarga (overloads=0)', (eng?.stats.overloads || 0) === 0);
  ok('motor reamostra para 48 kHz quando o relógio difere', eng?.info?.deviceRate === 48000 ? eng.info.resampled === false : true);

  // Conflito de canais: segundo destino nos mesmos canais é recusado com mensagem clara.
  const clash = new FakeWs('clash');
  await svc.attachPlayback(clash, { driver: liveKey, channels: String(outCh[0]), label: 'conflito' });
  ok('canal já usado por outra saída é recusado', clash.json.some((m) => m.type === 'error' && /já estão em uso/.test(m.message || '')), JSON.stringify(clash.json));
  const capBad = new FakeWs('capBad');
  await svc.attachCapture(capBad, { driver: liveKey, channels: '60', label: 'canal inválido' });
  ok('canal de entrada inexistente é recusado', capBad.json.some((m) => m.type === 'error' && /não existe/.test(m.message || '')), JSON.stringify(capBad.json));

  // Remover a saída libera a demanda de pull e o motor para por ociosidade/pedido.
  cap.close(1000, 'fim');
  play.close(1000, 'fim');
  clash.close(1000, 'fim');
  capBad.close(1000, 'fim');
  await sleep(120);
  const stopped = await svc.stopEngine(liveKey);
  ok('motor ASIO para ao ser solicitado', stopped === true && svc.engines.size === 0);
  await svc.stopAll();

  // Tom de teste sem nenhuma sessão: sobe o motor, toca e o motor para sozinho após a ociosidade.
  const svc2 = new AsioService({ root: process.cwd(), logger: { log() { }, warn() { }, error() { } } });
  svc2.idleMs = 700;
  try {
    const t2 = await svc2.testTone({ driver: liveKey, channels: outCh, hz: 440, seconds: 0.25, level: 0.02 });
    ok('tom de teste sem sessões sobe o motor', t2.ok === true && svc2.engines.size === 1);
    await sleep(400);
    const eng2 = svc2.engines.get(liveKey);
    ok('demanda de saída desliga quando o tom termina', !eng2 || eng2.outputWanted === false, JSON.stringify({ want: eng2?.outputWanted }));
    const end = Date.now() + 3000;
    while (Date.now() < end && svc2.engines.size > 0) await sleep(100);
    ok('motor para sozinho após ociosidade (tom sem sessões)', svc2.engines.size === 0, `engines=${svc2.engines.size}`);
  } finally {
    await svc2.stopAll();
  }
}

if (isWin && fs.existsSync(bridgeRel)) {
  await liveTest();
} else {
  console.log('SKIP teste ao vivo (sem bridge/Windows)');
}

// ---------------------------------------------------------------------------
// 7) Opcional: servidor real rodando (BASE=http://127.0.0.1:3123)
// ---------------------------------------------------------------------------
const BASE = process.env.BASE || '';
if (BASE) {
  try {
    const st = await fetch(`${BASE}/api/asio/status`).then((r) => r.json());
    ok('GET /api/asio/status', st.available === true && typeof st.hostName === 'string', JSON.stringify(st).slice(0, 120));
    const dr = await fetch(`${BASE}/api/asio/drivers`).then((r) => r.json());
    ok('GET /api/asio/drivers', dr.available === true && Array.isArray(dr.drivers) && dr.drivers.length > 0, dr.error);
    const info = await fetch(`${BASE}/api/asio/driver`).then((r) => r.json());
    ok('GET /api/asio/driver (driver padrão = primeiro da lista)', typeof info.ok === 'boolean' && !!info.clsid && !!info.config, JSON.stringify(info).slice(0, 140));
    const { default: WebSocket } = await import('ws');
    const wsBase = BASE.replace(/^http/, 'ws');
    const wsErr = await new Promise((resolve) => {
      const ws = new WebSocket(`${wsBase}/asio/capture?driver={00000000-0000-0000-0000-000000000000}&channels=0,1`);
      let msg = null;
      ws.on('message', (d, bin) => { if (!bin && !msg) { try { msg = JSON.parse(d.toString()); } catch { } if (msg?.type === 'error') { resolve(msg.message || 'erro'); try { ws.close(); } catch { } } } });
      ws.on('close', () => resolve(msg?.message || 'fechou sem erro'));
      ws.on('error', () => resolve('erro de conexão'));
    });
    ok('WS /asio/capture recusa driver inexistente com mensagem', /não encontrado/i.test(wsErr || ''), wsErr);
  } catch (e) {
    ok('e2e HTTP/WS contra BASE', false, e.message);
  }
}

console.log(falhou ? '\nASIO_TEST_FAIL' : '\nASIO_TEST_OK');
process.exit(falhou ? 1 : 0);

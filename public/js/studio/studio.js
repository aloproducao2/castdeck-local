// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Estúdio do host: palco, backstage, convidados WebRTC, marca, banners, chat, mixer e transmissão.
import { $, $$, h, esc, icons, toast, modal, confirmDialog, promptDialog, api, copyText, fmtTime, fmtBytes, initials, PLATFORMS, destFormat, fmtBadge } from '../ui.js';
import { Signaling, Peer, loadIce } from '../rtc.js';
import { lobby, getCamera, getMic, getScreen, getTab, cursorOn, cursorSupported, setCursor, listDevices, savePrefs, loadPrefs } from '../media.js';
import { Compositor, GuestView, VerticalView, PreviewView, VERTICAL_LAYOUTS, LAYOUTS, DEFAULT_BRAND, normalizeAdjust, drawFramed } from './compositor.js';
import { isPortraitVideo } from './source-orientation.js';
import { openLayoutEditor, slotsIcon } from './layout-editor.js';
import { createJournal, newsPayload } from './journal.js';
import { createGcDesigner } from './gc-designer.js';
import { AudioMixer } from './mixer.js';
import { createAudioPanel } from './audio-ui.js';
import { createMusic } from './music.js';
import { createNdiOutput } from './ndi.js';
import { createAsio } from './asio.js';
import { createBrowserSources } from './browser-source.js';
import { createAutoFrame } from './auto-frame.js';
import { VideoFx, FX_BACKGROUNDS } from './vfx.js';
import { LongpipeFx, LP_DEFAULT } from './longpipe-fx.js';
import { Broadcaster } from './broadcaster.js';
import { createAudioGroups, audioBusLabel as audioBusName, normalizeAudioBus, AUDIO_BUS_IDS, PROGRAM_BUS } from './audio-groups.js';
import { createOnAir } from './onair.js';
import { createLiveSafety } from './live-safety.js';
import { createMacros } from './macros.js';
import { openTemplatesModal } from './studio-templates.js';
import { createTeleprompter } from './teleprompter.js';
import { createStinger } from './stinger.js';
import { createPlugins } from './plugins.js';
import { createSocial } from './social-ui.js';
import { createNews } from './news.js';
import { initResizers } from './resize.js';
import { createExtras } from './extras.js';
import { createIngest } from './ingest.js';
import { createWireless } from './wireless.js';
import { createOmt } from './omt.js';
import { createWidgets } from './widgets.js';
import { createRaffle } from './raffle.js';
import { createMessages } from './messages.js';
import { createSports } from './sports.js';
import { createCastAr } from './cast-ar.js';
import { createCastArPanel } from './cast-ar-panel.js';

const ICO_AR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 20.5 7.2v9.6L12 21.5 3.5 16.8V7.2L12 2.5Z"/><path d="M12 12 20.5 7.2M12 12v9.5M12 12 3.5 7.2"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>';
const ICO_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const ICO_AIRPLAY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/><polygon points="12 15 17 21 7 21 12 15"/></svg>';
const ICO_MIRACAST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 10a5 5 0 0 1 5-5"/><path d="M7 13a8 8 0 0 1 8-8"/></svg>';
import { chooseRecordingsDir } from '../recdir.js';
import { inspectFile, describeFormat } from '../media-support.js';
import { mountHardwareSection } from './hwvideo-ui.js';
import { editDestination, deleteDestination, toggleDestination, showKeyHelp, prepareDestination, destState, destEncodingBadge, CONNECTABLE } from '../destinations.js';
import { createOutputs } from './outputs.js';
import { createReceivers } from './receivers.js';
import { CALL_QUALITY_PROFILES, normalizeCallQuality, callQualitySettings, callQualityLabel, codecLabel, hostReturnProfile, preferCodec } from './codec-policy.js';
import { createProjectors } from './projector.js';
import { createSwitcher } from './switcher.js';
import { createStudioTour } from './studio-tour.js';
import { createAutoVoice } from './autoswitch.js';
import { createRemote } from './remote.js';
import { createFloatWins } from './floatwin.js';
import { createMeters } from './meters.js';
import { createBreaks } from './breaks.js';
import { createScenes } from './scenes.js';
import { createProductionScenes } from './production-scenes.js';
import { createScenePlaylists } from './scene-playlist.js';
import { createMonitorTransformOverlay } from './monitor-transform.js';
import { createMidiController } from './midi.js';
import { createDsk } from './dsk.js';
import { createCameraPanel } from './camera-panel.js';
import { createPtzHud } from './ptz-hud.js';
import { createWhatsApp } from './whatsapp.js';
import { qrSvg } from './qr.js';
import { toggleFull, exitFull, isFull, onFullChange } from '../fullscreen.js';
import { createReplayEngine } from './replay-engine.js';
import { createCaptions } from './captions.js';
import { createIfb } from './ifb.js';
import { createWhatsAppCalls } from './wa-call.js';
import { createMultiRecorder } from './multirec.js';

// celular/tablet e o app Android (WebView): não existe captura de tela/aba nem cursor de mouse
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile|Silk|CastDeckAndroid/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const CAN_SHARE_SCREEN = !IS_MOBILE && !!navigator.mediaDevices?.getDisplayMedia;
// mesmas faixas do CSS "Estúdio no celular" (em pé até 700px; deitado com altura até 640px)
const MOBILE_MQ = matchMedia('(max-width: 700px), (orientation: landscape) and (max-height: 640px) and (max-width: 1100px)');

const studioId = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
// O botão "Enviar ao OBS" só pertence ao dock do plugin CastCall for OBS (?obs=1).
const inObsDock = new URLSearchParams(location.search).has('obs');
const app = $('#app');
// idioma escolhido no estúdio também vale para o painel, o launcher e a notificação do Android
window.CD_I18N_ONSET = (l) => api('/settings', { method: 'PUT', body: { lang: l } }).catch(() => { });

const safeCopy = () => ({
  title: window.CDi18n?.t?.('Voltamos em instantes') || 'Voltamos em instantes',
  subtitle: window.CDi18n?.t?.('Estamos ajustando o sinal.') || 'Estamos ajustando o sinal.',
});

const COLORS = ['#7c5cff', '#e2336b', '#ff6b3d', '#f5b400', '#18b47b', '#1fa2ff', '#3d5afe', '#111827', '#f1f1f1'];
const BUILTIN_BG = [
  { type: 'image', value: '/assets/backgrounds/aurora.jpg' },
  { type: 'image', value: '/assets/backgrounds/waves.jpg' },
  { type: 'gradient', value: 'theme' },
  { type: 'color', value: '#0b0b12' },
];

const REMOTE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="6" y="6" width="1" height="1" fill="currentColor"/><rect x="17" y="6" width="1" height="1" fill="currentColor"/><rect x="6" y="17" width="1" height="1" fill="currentColor"/><path d="M14 14h2v2h-2z" fill="currentColor"/><path d="M19 14h2M14 19h2M19 19v2"/></svg>';
const S = {
  studio: null,
  system: null,
  destinations: [],
  sources: new Map(), // id -> { id, kind, label, ownerId, el, stream, camOff, micOn }
  stage: [],
  guests: new Map(),
  layout: 'grid',
  brand: { ...DEFAULT_BRAND },
  bsMin: (() => { try { return localStorage.getItem('cd.bs.min') === '1'; } catch { return false; } })(),
  bsOrder: (() => { try { return JSON.parse(localStorage.getItem('cd.bs.order') || '[]'); } catch { return []; } })(),
  bsGroup: (() => { try { return localStorage.getItem('cd.bs.group') === 'type' ? 'type' : 'free'; } catch { return 'free'; } })(),
  bsGroupsCollapsed: (() => { try { return JSON.parse(localStorage.getItem('cd.bs.collapsed') || '[]'); } catch { return []; } })(),
  bsBlocks: (() => { try { return localStorage.getItem('cd.bs.blocks') === '1'; } catch { return false; } })(),
  bsGroupOrder: (() => { try { const v = JSON.parse(localStorage.getItem('cd.bs.groupOrder') || '[]'); const d = ['scene', 'camera', 'guest', 'ingest', 'screen', 'playlist', 'media', 'browser', 'ar', 'image', 'other']; return Array.isArray(v) && v.length ? [...new Set([...v, ...d])] : d; } catch { return ['scene', 'camera', 'guest', 'ingest', 'screen', 'playlist', 'media', 'browser', 'ar', 'image', 'other']; } })(),
  banners: [],
  gcTemplates: [],
  activeBanner: null,
  tickerOn: false,
  chat: [],
  unread: 0,
  tab: 'brand',
  preset: '720p30',
  live: null, // mantido em sincronia por compatibilidade
  streaming: null, // { startedAt, destinationIds, vertical }
  recording: null, // { startedAt, vertical }
  status: null,
  local: { cam: null, mic: null, camOn: true, micOn: true, screen: null, name: 'Host' },
  mediaCount: 0,
  playlist: { on: false, loop: false, follow: true, endAction: 'pause', order: [], itemLoops: [], marks: {} },
  outKey: '',
  remoteKey: '',
  intercomKey: '',
  intercom: { talk: {}, listen: {}, ifb: true, ifbLevel: 0.18, ptt: false, latch: false, solo: null, names: {}, groups: null, groupOf: {} },
};

let comp, mixer, sig, programStream, broadcaster, ticker, social, news, gcDesigner, audioPanel, vfx, lp, multiRec, plugins, stingerMod;
let audioGroups; // roteamento avançado por bus (multi-idioma): um Broadcaster por bus/orientação
let verticalLinked = false; // vertical iniciada pelos modais Transmitir/Gravar (avançado)
const autoTakePgmRoutes = new Set(); // canais cujo PGM foi ligado automaticamente pelo take
// FPS real do render do programa (janela de 1 s). Serve de medidor do custo dos 4 ISOs no replay.
let renderFps = 0;
let renderFrames = 0;
let renderWindowStart = 0;
let vview, vStream, vBroadcaster; // saída vertical 9:16 (simultânea à horizontal)
let liveSafety, macrosMod, prompterMod;
window.__castdeckErrors = window.__castdeckErrors || [];
const _pushDiagErr = (msg) => { const clean = String(msg || '').replace(/\?[^\s)]+/g, '').slice(0, 220); if (!clean) return; window.__castdeckErrors.push(clean); if (window.__castdeckErrors.length > 50) window.__castdeckErrors.shift(); };
window.addEventListener('error', (e) => _pushDiagErr(e?.message || e?.error?.message));
window.addEventListener('unhandledrejection', (e) => _pushDiagErr(e?.reason?.message || e?.reason));
const onAir = createOnAir({
  getDiagnostics: () => ({
    encoder: S.status?.encoder || S.system?.encoder || '',
    memMb: performance?.memory?.usedJSHeapSize ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    recentErrors: window.__castdeckErrors || [],
  }),
  openRecordings: () => { try { api('/recordings/open-folder', { method: 'POST' }).catch(() => {}); } catch {} },
  S,
  // chips de saúde: Reconectar/Parar UM destino, sem derrubar os outros
  onDestAction: (action, id) => {
    if (!id) return;
    if (audioGroups?.hasDestination(id)) {
      if (action === 'reconnect') audioGroups.reconnectDestination(id);
      else if (action === 'stop') audioGroups.stopDestination(id);
      return;
    }
    if (!broadcaster) return;
    if (action === 'reconnect') broadcaster.reconnectDest?.(id);
    else if (action === 'stop') broadcaster.stopDest?.(id);
  },
}); // botões REC/LIVE, saúde dos destinos e contagem 3-2-1
let extras; // câmeras extras, sessão automática e limpeza
let ingest; // drones e câmeras por RTMP/SRT (MediaMTX embutido no servidor)
let wireless; // entradas sem fio nativas (AirPlay e Android Miracast)
let omt; // entradas OMT (Open Media Transport)
let outputs; // sinais separados para OBS/vMix (páginas /out)
let receivers; // CastLink Receiver (receptores dedicados multi-sinal + IFB)
let projectors; // projetor em outra tela/HDMI (janela /projector.html, sem codificar de novo)
let switcher; // mesa de corte (modo OBS/vMix: prévia + programa)
let floatWins; // janelas flutuantes (painéis destacados)
let remote; // controle remoto por celular (QR, papel 'remote' na sinalização)
let autoVoice; // AUTO-VOZ: corte automático por quem está falando (só com a mesa de corte)
let meters; // medidores de áudio à vista (programa + miniaturas)
let scenes; // cenas rápidas F1–F6
let productionScenes; // cenas de produção estilo OBS/vMix (composição + corte entre cenas)
let midiCtrl; // controlador MIDI global com aprendizado (Web MIDI)
let pendingAddScene = null; // { sceneId, at } quando o usuário escolheu "Usar uma fonte nova" numa cena
let raffle; // sorteio ao vivo (QR Code + chat)
let breaks; // blocos de Break Comercial
let dsk; // DSK 1 e 2 (camadas por cima do programa)
let browserSources; // fonte Browser (página URL em navegador headless)
let autoFrame; // câmeras automáticas (uma fonte vira várias, com enquadramento por rosto)
let mvHandle = null; // multiviewer aberto
let mvHost = null; // container do multiviewer na prévia
let mvWhere = ""; // "pvw" ou "pgm"
let sideBootstrapped = false; // painel já aplicou o estado inicial nesta sessão?
let cameras; // painel "Câmeras": preview e ajustes das câmeras locais/remotas
let ptz; // HUD PTZ: UVC, presets, teclado e MIDI
let whatsapp; // ponte local WhatsApp (desktop)
let ytJob = null; // download yt-dlp em andamento
let ytTimer = null;
let ytLastUrl = '';
let ytCollapsed = true; // downloader do YouTube recolhido por padrão (a dobra mostra importar + biblioteca)
try {
  const ytv = localStorage.getItem('castdeck.ytdl.collapsed');
  if (ytv === '0') ytCollapsed = false;
  else if (ytv === '1') ytCollapsed = true;
} catch { }
let replayEngine; // motor sob demanda de Replay & VAR (buffer circular em RAM e playout)
let captions; // legenda ao vivo (aba Legendas): na tela (PGM) e por link /cc
let ifb; // canal IFB nativo do app de câmera (host → /ifb)
let whatsappCalls; // fonte separada de chamadas do WhatsApp Web
let music; // trilha sonora ambiente (aba Trilha), independente do Playout
let ndiOut; // saída NDI do programa (aba NDI)
let asio; // drivers ASIO nativos (aba ASIO)
let ndiEnabled = false; // liga/desliga o subsistema NDI (economiza recursos)
let ndiState = 'off';
let ndiDetail = '';
const tileEls = new Map();
let sceneTile = null; // card "Cena (palco)" na mesa de corte
let sceneTileView = null;

// A miniatura da Cena é a referência do layout: atualiza junto com o palco e o layout.
let pvwTransform = null;
let pgmTransform = null;
const syncTransforms = () => { pvwTransform?.sync(); pgmTransform?.sync(); };

function palcoSceneId() {
  const palco = (S.brand?.scenes || []).find((sc) => sc && sc.isStage);
  return palco?.id || 'sc-palco';
}
function syncSceneTile() {
  if (!sceneTileView) return;
  const pid = palcoSceneId();
  const palcoSc = comp?.getNestedScene?.(pid) || null;
  const liveBg = S.brand?.background?.type ? { ...S.brand.background } : null;
  if (palcoSc) {
    sceneTileView.set({ take: null, stage: palcoSc.stage || S.stage, layout: palcoSc.layout || S.layout, solo: palcoSc.solo ?? null, freeScene: !!palcoSc.freeScene, sceneSlots: palcoSc.sceneSlots || [], sceneIds: palcoSc.sceneIds || [], sceneKeys: palcoSc.sceneKeys || [], sceneBg: liveBg });
  } else {
    sceneTileView.set({ take: null, stage: S.stage, layout: S.layout, freeScene: false, sceneSlots: [], sceneIds: [], sceneKeys: [], sceneBg: liveBg });
  }
}

// Menu do painel lateral: grupos em ordem de uso durante a live (o que vai para a tela → visual → público → som → ajustes).
// Cada item: [id do painel, rótulo, ícone, dica]. Os ids são os mesmos dos painéis (#panel-<id>).
// Eram 7 grupos em 3 linhas; viraram 5 numa linha só (Interação entrou em Público, Exibição em Visual, Sinais em Ajustes).
// Os ids de grupo 'audience' e 'audio' foram mantidos (testes e preferências salvas usam esses nomes).
const TAB_GROUPS = [
  {
    id: 'content',
    label: 'Conteúdo',
    icon: 'film',
    hint: 'O que aparece na tela: mídias, Playout, GCs, jornal e esportes',
    tabs: [
      ['media', 'Mídia', 'film', 'Vídeos, áudios e imagens'],
      ['replay', 'Replay', 'play', 'Replay instantâneo: buffer, gatilhos e lance no PGM'],
      ['playout', 'Playout', 'play', 'Fila, mini player e o que está no ar'],
      ['banners', 'Grafismo', 'banner', 'Grafismo: GC ao vivo, templates, dados e saídas'],
      ['journal', 'Jornal', 'news', 'GC de jornalismo, logo e etiquetas'],
      ['sports', 'Esportes', 'ball', 'Placar, cronômetro e GCs de futebol'],
      ['ar', 'AR', 'ar', 'Realidade aumentada: tracking, gráficos 3D e envio ao ar'],
    ],
  },
  {
    id: 'brand',
    label: 'Visual',
    icon: 'brand',
    hint: 'Identidade visual (cores, fundo, logo, overlay) e como as pessoas aparecem no vídeo',
    tabs: [
      ['brand', 'Marca', 'brand', 'Cores, fundo, logo e overlay'],
      ['display', 'Exibição', 'display', 'Nomes na tela, espaçamento e cantos dos vídeos'],
      ['pip', 'PIP / Libras', 'pip', 'Intérprete de Libras (ou outra fonte) num canto, sobre tudo, com áudio'],
    ],
  },
  {
    id: 'interaction',
    label: 'Interatividade',
    // Rótulo curto dos chips: "Interatividade" não cabe no chip de 3 colunas nem no trilho de 68 px
    // e quebrava no meio da palavra ("Interativida de").
    short: 'Interação',
    icon: 'spark',
    hint: 'WhatsApp, mensagens do público, sorteio e widgets/QR',
    tabs: [
      ['whatsapp', 'WhatsApp', 'whatsapp', 'Bridge local: receba mensagens e áudios do WhatsApp e escolha o que vai ao ar'],
      ['messages', 'Mensagens', 'inbox', 'O público manda texto curto ou áudio pelo QR Code; você escolhe o que vai ao ar'],
      ['raffle', 'Sorteio', 'spark', 'Sorteio ao vivo com QR Code na tela e captura pelo chat'],
      ['widgets', 'Widgets & QR', 'widgets', 'Enquetes (votação pelo celular ou chat) e códigos QR no ar'],
    ],
  },
  {
    id: 'audience',
    label: 'Pessoas',
    icon: 'chat',
    hint: 'Chat privado com convidados e comentários das redes sociais',
    tabs: [
      ['chat', 'Chat', 'chat', 'Chat do estúdio com os convidados'],
      ['social', 'Redes', 'social', 'Comentários do YouTube, Twitch e outras redes'],
    ],
  },
  { id: 'director', label: 'Diretor', icon: 'auto', hint: 'Diretor automático: corta ou destaca quem fala e abaixa a música quando alguém fala', tabs: [['director', 'Diretor automático', 'auto', 'Corte automático e áudio inteligente']] },
  { id: 'scenes', label: 'Cenas', icon: 'multiview', hint: 'Cenas estilo OBS: monte composições de fontes e corte entre elas no PGM', tabs: [['scenes', 'Cenas', 'multiview', 'Cenas e composições: programa, prévia, corte e dissolve']] },
  { id: 'audio', label: 'Áudio', icon: 'mixer', hint: 'Mixer, ASIO, trilha sonora, Pad de efeitos e intercom', tabs: [['audio', 'Mixer', 'mixer', 'Volume de cada fonte'], ['asio', 'ASIO', 'signal', 'Drivers ASIO: entradas e saídas de áudio'], ['music', 'Trilha & Pad', 'music', 'Trilha sonora reordenável e Pad de efeitos sonoros (samples)'], ['intercom', 'Intercom', 'mic', 'Intercom do diretor com câmeras e repórteres']] },
  { id: 'captions', label: 'Legendas', icon: 'cc', hint: 'Legenda ao vivo da fala: na tela (PGM) e por link, com tradução opcional', tabs: [['captions', 'Legenda ao vivo', 'cc', 'Legenda ao vivo: na tela e por link']] },
  { id: 'outputs', label: 'Sinais', icon: 'signal', hint: 'Sinais para OBS/vMix, saída NDI e gravação Multi-Rec', tabs: [['outputs', 'OBS/vMix', 'signal', 'Sinais separados para OBS e vMix: programa horizontal, vertical e cada pessoa'], ['receiver', 'Receptor', 'signal', 'CastLink Receiver: multiview multi-sinal, HDMI/SDI limpo e IFB isolado'], ...(IS_MOBILE ? [] : [['ndi', 'NDI', 'signal', 'Saída NDI do programa']]), ['multirec', 'Multi-Rec', 'record', 'Multi-Rec: grave cada câmera, convidado ou fonte em arquivo separado (ISO)']] },
  {
    id: 'setup',
    label: 'Ajustes',
    icon: 'settings',
    hint: 'Destinos e qualidade, câmera e microfone, plugins',
    tabs: [
      ['output', 'Destinos', 'broadcast', 'Destinos da transmissão, qualidade e gravação'],
      ['devices', 'Dispositivos', 'cam', 'Seu nome, câmera, microfone, câmeras extras e pasta das gravações'],
      ['models', 'Modelos', 'folder', 'Apague os modelos de legenda baixados e libere espaço em disco'],
      ['plugins', 'Plugins', 'spark', 'Plugins gratuitos: comandos de chat, luz, planilha, agenda e mais'],
    ],
  },
];
const KEYFRAME_OPTS = [[1, '1s'], [2, '2s (padrão)'], [3, '3s'], [4, '4s']];
const BITRATE_OPTS = [
  [0, 'Automático (padrão do perfil)'],
  [1000, '1.0 Mbps (1000 kbps · link limitado)'],
  [1500, '1.5 Mbps (1500 kbps · servidor próprio)'],
  [1800, '1.8 Mbps (1800 kbps · até 1.9 Mbps)'],
  [2000, '2.0 Mbps (2000 kbps · 480p)'],
  [2500, '2.5 Mbps (Conexão modesta)'],
  [4500, '4.5 Mbps (HD padrão · YouTube/Twitch)'],
  [6000, '6.0 Mbps (Full HD recomendado)'],
  [8000, '8.0 Mbps (Alta qualidade · 60 fps)'],
  [10000, '10.0 Mbps (Muito alta · estúdio)'],
  [12000, '12.0 Mbps (Qualidade broadcast)'],
  [15000, '15.0 Mbps (Qualidade máxima)'],
  [20000, '20.0 Mbps (Gravação master)'],
  [25000, '25 Mbps (4K30)'],
  [35000, '35 Mbps (4K30 alta)'],
  [50000, '50 Mbps (4K60)'],
  ['custom', 'Personalizado (kbps)'],
];
const AUDIO_BITRATE_OPTS = [
  [0, 'Automático (padrão do perfil)'],
  [64, '64 kbps (econômico)'],
  [96, '96 kbps (baixo)'],
  [128, '128 kbps (padrão)'],
  [160, '160 kbps (recomendado)'],
  [192, '192 kbps (alta)'],
  [256, '256 kbps (muito alta)'],
  [320, '320 kbps (máxima)'],
];
const RATE_CONTROL_OPTS = [
  ['cbr', 'CBR (taxa constante)'],
  ['vbr', 'VBR (taxa variável)'],
];
const knownBitrateOpt = (v) => BITRATE_OPTS.some(([k]) => typeof k === 'number' && k === (Number(v) || 0));
function bitrateComboHtml({ selectId, inputId, value = 0, disabled = false } = {}) {
  const num = Number(value) || 0;
  const selVal = num > 0 && !knownBitrateOpt(num) ? 'custom' : num;
  const dis = disabled ? 'disabled' : '';
  return `<div class="bitrate-combo">
    <select class="input" id="${selectId}" ${dis}>
      ${BITRATE_OPTS.map(([v, l]) => `<option value="${v}" ${String(v) === String(selVal) ? 'selected' : ''}>${esc(l)}</option>`).join('')}
    </select>
    <span class="bitrate-num-wrap" title="Digite o bitrate de vídeo em kbps (ex.: 1500 ou 1920)">
      <input class="input" id="${inputId}" type="number" min="300" max="60000" step="10" value="${num > 0 ? num : ''}" placeholder="kbps" ${dis}>
      <span class="bitrate-unit">kbps</span>
    </span>
  </div>`;
}
function wireBitrateCombo(root, { selectId, inputId, audioSelectId, rcSelectId, totalId, getPreset, onChange } = {}) {
  const sel = $('#' + selectId, root);
  const inp = $('#' + inputId, root);
  const asel = audioSelectId ? $('#' + audioSelectId, root) : null;
  const rsel = rcSelectId ? $('#' + rcSelectId, root) : null;
  const tot = totalId ? $('#' + totalId, root) : null;
  if (!sel || !inp) return { read: () => 0, updateTotal: () => {} };
  const read = () => {
    const raw = Math.round(Number(inp.value) || 0);
    if (raw >= 300 && raw <= 60000) return raw;
    const sv = sel.value;
    if (sv === 'custom') return raw > 0 ? raw : 0;
    return Number(sv) || 0;
  };
  const updateTotal = () => {
    if (!tot) return;
    const pr = getPreset?.() || S.system?.presets?.[S.preset] || { videoKbps: 4500, audioKbps: 160 };
    const vk = read() || pr.videoKbps || 4500;
    const ak = (Number(asel?.value) || 0) || pr.audioKbps || 128;
    const rc = (rsel?.value || S.rateControl || 'cbr').toUpperCase();
    tot.textContent = `Total aprox.: ${(vk + ak).toLocaleString()} kbps (${vk} vídeo + ${ak} áudio · ${rc})`;
  };
  sel.onchange = () => {
    if (sel.value === 'custom') {
      if (!inp.value) inp.value = '1500';
      inp.focus();
    } else {
      const v = Number(sel.value) || 0;
      inp.value = v > 0 ? String(v) : '';
    }
    updateTotal();
    onChange?.(read());
  };
  inp.oninput = () => {
    const raw = Math.round(Number(inp.value) || 0);
    if (!raw) sel.value = '0';
    else if (knownBitrateOpt(raw)) sel.value = String(raw);
    else sel.value = 'custom';
    updateTotal();
    onChange?.(read());
  };
  if (asel) asel.addEventListener('change', updateTotal);
  if (rsel) rsel.addEventListener('change', updateTotal);
  updateTotal();
  return { read, updateTotal };
}
function broadcastAudioParams(presetId = S.preset) {
  const pr = S.system?.presets?.[presetId] || {};
  const explicit = Number(S.audioBitrate) || 0;
  return {
    audioKbps: explicit >= 32 ? explicit : (pr.audioKbps || 128),
    allowLowAudio: explicit >= 32 && explicit < 128,
    rateControl: S.rateControl === 'vbr' ? 'vbr' : 'cbr',
  };
}
const lastTabOf = {}; // última sub-aba aberta em cada grupo

installErrorToasts();
boot();

// Erros que antes só apareciam no console do navegador passam a virar toast (com deduplicação):
// numa live, uma promessa rejeitada em silêncio (câmera/arquivo/salvamento) é pior que um aviso.
function installErrorToasts() {
  let last = 0;
  let count = 0;
  const report = (msg) => {
    const text = String(msg || '').trim();
    if (!text) return;
    const now = Date.now();
    if (now - last > 20000) count = 0;
    last = now;
    if (count++ >= 3) return; // evita enxurrada de toasts iguais
    toast(`Falha inesperada: ${text}`, 'err');
  };
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    const msg = r?.message || (typeof r === 'string' ? r : '');
    // AbortError/play()/NotAllowedError são ruídos comuns de troca de câmera e autoplay.
    if (/AbortError|NotAllowedError|play\(\)|interrupted by a call to pause|cancelled/i.test(msg)) return;
    console.error('[unhandledrejection]', r);
    report(msg || 'promessa rejeitada');
  });
  window.addEventListener('error', (e) => {
    const msg = e.message || '';
    if (!msg || /ResizeObserver|Script error/i.test(msg)) return;
    console.error('[window.error]', e.error || msg);
    report(msg);
  });
}

// =====================================================================
// Boot
// =====================================================================
async function boot() {
  try {
    [S.studio, S.system, S.destinations] = await Promise.all([api(`/studios/${studioId}`), api('/system'), api('/destinations')]);
  } catch (e) {
    app.innerHTML = `<div class="lobby"><div class="card modal"><h3>Estúdio indisponível</h3><p class="sub">${esc(e.message)}</p><a class="btn" href="/">Voltar ao painel</a></div></div>`;
    return;
  }
  document.title = `${S.studio.name} — Estúdio · CastDeck Local`;
  saver.rev = typeof S.studio.rev === 'number' ? S.studio.rev : 0;
  await loadIce();
  S.brand = { ...DEFAULT_BRAND, ...(S.studio.brand || {}) };
  // Limpa fundos inválidos de versões anteriores (o bug antigo salvava "data:,").
  {
    const validBg = (v) => typeof v === 'string' && v !== 'data:,' && (v.startsWith('/') || /^https?:\/\//i.test(v) || v.length > 32);
    let changed = false;
    if (Array.isArray(S.brand.customBackgrounds)) {
      const clean = S.brand.customBackgrounds.filter(validBg);
      if (clean.length !== S.brand.customBackgrounds.length) {
        S.brand.customBackgrounds = clean;
        changed = true;
      }
    }
    if (S.brand.background?.type === 'image' && !validBg(S.brand.background.value)) {
      S.brand.background = { type: 'gradient', value: '' };
      changed = true;
    }
    if (changed) setTimeout(() => { try { saveStudio(); } catch { } }, 600);
  }
  // Perfil da chamada: "auto" mantém exatamente a negociação antiga do navegador.
  S.brand.callQuality = normalizeCallQuality(S.brand.callQuality);
  // Camada global dos overlays em relação ao DSK (estúdios antigos assumem "atrás").
  S.brand.overlayLayers = { ...DEFAULT_BRAND.overlayLayers, ...(S.brand.overlayLayers || {}) };
  S.brand.overlayLayers.aboveDsk = !!S.brand.overlayLayers.aboveDsk;
  // Ligado por padrão para preservar o comportamento anterior; pode ser desligado no topo.
  S.brand.autoPlayMedia = S.brand.autoPlayMedia !== false;
  // Restaura preferências e marcas IN/OUT do Playout salvas no estúdio.
  if (S.brand.mediaPlaylist && typeof S.brand.mediaPlaylist === 'object') {
    const mp = S.brand.mediaPlaylist;
    S.playlist.loop = !!mp.loop;
    S.playlist.follow = mp.follow !== false;
    S.playlist.endAction = ['pause', 'scene', 'next', 'loop'].includes(mp.endAction) ? mp.endAction : 'pause';
    if (Array.isArray(mp.itemLoops)) S.playlist.itemLoops = [...mp.itemLoops];
    if (mp.marks && typeof mp.marks === 'object') S.playlist.marks = { ...mp.marks };
    if (Array.isArray(mp.order)) S.playlist.order = [...mp.order];
  }
  S.banners = S.studio.banners || [];
  S.gcTemplates = S.studio.gcTemplates || [];
  S.gcPacks = S.studio.gcPacks || [];
  S.layout = S.brand.layout || 'grid';
  if (S.layout.startsWith('c-') && !(S.brand.customLayouts || []).some((c) => c.id === S.layout)) S.layout = 'grid';
  S.preset = S.system.presets[S.brand.preset] ? S.brand.preset : '720p30';
  const encs = S.system.ffmpeg.encoders;
  // NVENC foi retirado (quebrava o clock do áudio). O padrão é CPU; AMF continua disponível.
  S.encoder = encs.some((e) => e.id === S.brand.encoder) ? S.brand.encoder : 'libx264';
  S.bitrate = Number(S.brand.bitrate) || 0;
  S.audioBitrate = Number(S.brand.audioBitrate) || 0;
  S.rateControl = S.brand.rateControl === 'vbr' ? 'vbr' : 'cbr';

  const res = await lobby({
    mount: app,
    title: S.studio.name,
    subtitle: 'Ajuste câmera e microfone. Você poderá trocar depois em Configurações.',
    defaultName: 'Host',
    cta: 'Entrar no estúdio',
    models: true,
  });
  Object.assign(S.local, { cam: res.camStream, mic: res.micStream, camOn: res.camOn, micOn: res.micOn, name: res.name, media: res.media || null });
  await Promise.allSettled([document.fonts.load('600 20px Inter'), document.fonts.load('800 20px Outfit'), document.fonts.load('500 20px Inter')]);
  await buildStudio();

  // Guia do painel principal: abre uma vez ao entrar e pode ser reaberto pelo ?.
  const studioTour = createStudioTour({
    mount: app,
    auto: !inObsDock,
    steps: [
      {
        title: 'Boas-vindas ao CastDeck',
        body: 'Bem-vindo! Este é o painel principal do seu estúdio. Vamos conhecer as áreas essenciais sem precisar decorar todos os botões.',
        target: '',
      },
      {
        title: 'O programa (PGM)',
        body: 'Esta é a tela que vai ao ar e para a gravação. Tudo que estiver nela aparece para o público.',
        target: '#program',
      },
      {
        title: 'Cenas rápidas F1–F6',
        body: 'Salve até seis combinações de palco, layout e GC. Um clique ou F1–F6 muda a cena inteira.',
        target: '#qscenes',
      },
      {
        title: 'Bastidores e fontes',
        body: 'Aqui ficam câmeras, telas, convidados e mídias. Clique ou arraste uma fonte para o palco.',
        target: '#backstage',
      },
      {
        title: 'Áudio de vídeo no PGM',
        body: 'Ao colocar um vídeo no palco ou no PGM, o áudio entra no programa automaticamente. Para desligar, abra Áudio e desmarque “Áudio automático de vídeo no PGM”.',
        target: '#btn-audio',
        enter: () => { openSideTab('audio'); },
      },
      {
        title: 'Mesa de corte',
        body: 'Para operar como OBS/vMix: prévia, programa, CORTE, AUTO e FTB. Ative quando precisar de troca rápida de câmeras e do Modo Cenas.',
        target: '#btn-switcher',
        enter: () => {
          const was = !!S.switcher;
          if (!was) $('#btn-switcher')?.click();
          return () => { if (!was && S.switcher) $('#btn-switcher')?.click(); };
        },
      },
      {
        title: 'Modo Cenas (estilo OBS)',
        body: 'Miniaturas 16:9 ao vivo com a cena Palco fixa. Um clique envia para a PRÉVIA, duplo clique corta direto ao ar (ou use Alt+1..9 / Alt+Shift+1..9). Clique com botão direito em qualquer cena para fundo, layout, duplicar, reordenar e limpar.',
        target: '#sw-obs-dock',
        enter: () => {
          const wasSw = !!S.switcher;
          const wasDock = switcher?.getDockMode?.() || 'cams';
          if (!wasSw) switcher?.setMode?.(true, { silent: true });
          switcher?.setDockMode?.('scenes');
          return () => {
            if (wasDock !== 'scenes') switcher?.setDockMode?.(wasDock);
            if (!wasSw && S.switcher) switcher?.setMode?.(false, { silent: true });
          };
        },
      },
      {
        title: 'Prévia segura, corte e redimensionamento',
        body: 'Arraste fontes na PRÉVIA para mover, puxe os cantos para redimensionar (até 400%), segure Alt para cortar a imagem e dê duplo clique para tela cheia. Ctrl+Z desfaz e alterações na Prévia não mexem no ar até você clicar em CORTE (Espaço) ou AUTO (T).',
        target: '.sw-pvw-box',
        enter: () => {
          const wasSw = !!S.switcher;
          const wasDock = switcher?.getDockMode?.() || 'cams';
          if (!wasSw) switcher?.setMode?.(true, { silent: true });
          switcher?.setDockMode?.('scenes');
          return () => {
            if (wasDock !== 'scenes') switcher?.setDockMode?.(wasDock);
            if (!wasSw && S.switcher) switcher?.setMode?.(false, { silent: true });
          };
        },
      },
      {
        title: 'Fontes da cena, cadeado e cenas aninhadas',
        body: 'O botão + deixa reutilizar uma fonte já cadastrada (ou uma cena aninhada) ou cadastrar uma fonte nova, que entra direto na cena. Use o olho para ocultar, o cadeado para travar posição, arraste para reordenar e clique com botão direito em Transformar ou Ordem.',
        target: '.sw-obs-sources',
        enter: () => {
          const wasSw = !!S.switcher;
          const wasDock = switcher?.getDockMode?.() || 'cams';
          if (!wasSw) switcher?.setMode?.(true, { silent: true });
          switcher?.setDockMode?.('scenes');
          return () => {
            if (wasDock !== 'scenes') switcher?.setDockMode?.(wasDock);
            if (!wasSw && S.switcher) switcher?.setMode?.(false, { silent: true });
          };
        },
      },
      {
        title: 'Painel de controle',
        body: 'Mídia, grafismo, GCs, redes, áudio e ajustes ficam neste painel lateral, sem poluir o programa.',
        target: '#btn-panel',
        enter: () => {
          const st = $('.studio');
          const wasClosed = !!st?.classList.contains('side-closed');
          if (wasClosed) $('#btn-panel')?.click();
          return () => { if (wasClosed && $('.studio')?.classList.contains('side-closed') === false) $('#btn-panel')?.click(); };
        },
      },
      {
        title: 'Busca rápida, atalhos e MIDI',
        body: 'Encontre qualquer painel, cena, fonte, transformação, atalho ou o Controle MIDI pelo nome. Use Ctrl+K a qualquer momento.',
        target: '#btn-cmd',
        enter: () => {
          $('#btn-cmd')?.click();
          return () => document.querySelector('.modal-back .modal-x')?.click();
        },
      },
      {
        title: 'Pad de efeitos',
        body: 'Abra o Pad para tocar vinhetas e efeitos; arraste para organizar e use o celular como controle.',
        target: '#sq-open-pad',
        enter: () => { $('#sq-open-pad')?.click(); },
      },
      {
        title: 'Gravar e transmitir',
        body: 'Grave em MP4 e transmita ao vivo separadamente. O botão ? reabre este guia quando quiser.',
        target: '#btn-record',
      },
      {
        title: 'Guia sempre à mão',
        body: 'Pronto! Explore no seu ritmo. Clique no ? no topo para rever esta introdução a qualquer momento.',
        target: '#btn-tour-help',
      },
    ],
  });
  $('#btn-tour-help')?.addEventListener('click', () => studioTour.start());
  $('#btn-github-star')?.addEventListener('click', () => {
    window.open('https://github.com/aloproducao2/castdeck-local', '_blank', 'noopener');
    toast('Obrigado por apoiar o CastDeck!', 'ok');
  });
  window.__castdeck.studioTour = studioTour;

  window.CastDeckTelemetry?.bindState?.(() => ({
    onAir: !!S.streaming || !!S.vlive?.destinationIds?.length,
    recording: !!S.recording || !!S.vlive?.record,
    guestCount: S.guests?.size || 0,
    sourceCount: S.sources?.size || 0,
    outputCount: (S.destinations?.length || 0) + (S.vlive?.destinationIds?.length || 0),
    appVersion: S.system?.version || '',
  }));
}

// =====================================================================
// Layout da página
// =====================================================================
let restoreStatusTimer = 0;
function showRestoreStatus(detail = 'Reabrindo câmeras e mídias salvas.', count = '') {
  const el = $('#restore-banner');
  if (!el) return;
  clearTimeout(restoreStatusTimer);
  el.hidden = false;
  el.dataset.state = 'loading';
  const t = $('#restore-title');
  if (t) t.textContent = 'Restaurando sessão…';
  const d = $('#restore-detail');
  if (d) d.textContent = detail;
  const c = $('#restore-count');
  if (c) c.textContent = count;
}

function updateRestoreStatus(p) {
  if (!p?.total) return;
  showRestoreStatus(p.label || 'Restaurando câmeras e mídias…', `${p.done || 0}/${p.total}`);
}

function finishRestoreStatus(ok = true, detail = '') {
  const el = $('#restore-banner');
  if (!el || el.hidden) return;
  clearTimeout(restoreStatusTimer);
  el.dataset.state = ok ? 'done' : 'error';
  const t = $('#restore-title');
  if (t) t.textContent = ok ? 'Sessão restaurada' : 'Restauração incompleta';
  const d = $('#restore-detail');
  if (d) d.textContent = detail || (ok ? 'Câmeras, mídias e palco estão prontos.' : 'Alguns itens não puderam ser restaurados.');
  const c = $('#restore-count');
  if (c) c.textContent = ok ? 'OK' : '!';
  restoreStatusTimer = setTimeout(() => {
    el.hidden = true;
  }, ok ? 1800 : 5000);
}

async function buildStudio() {
  if (IS_MOBILE || S.system.platform === 'android') {
    document.body.classList.add('is-mobile');
    if (S.system.platform === 'android') document.body.classList.add('platform-android');
  }
  if (S.system.platform === 'android') startUvcOfferPolling();
  app.innerHTML = `
  <div class="studio ${IS_MOBILE || S.system.platform === 'android' ? 'is-mobile' : ''} ${S.system.platform === 'android' ? 'platform-android' : ''}">
    <div class="restore-banner" id="restore-banner" role="status" aria-live="polite" hidden>
      <span class="restore-spinner" aria-hidden="true"></span>
      <div class="restore-copy"><b id="restore-title">Restaurando sessão…</b><small id="restore-detail">Reabrindo câmeras e mídias salvas.</small></div>
      <span class="restore-count" id="restore-count"></span>
    </div>
    <header class="topbar">
      <div class="brand"><span class="brand-mark">${icons.logo}</span><span class="brand-txt">CastDeck <small>Local</small></span></div>
      <div>
        <div class="title" translate="no">${esc(S.studio.name)}</div>
        <div class="hint"><span id="guest-count">Nenhum convidado</span> <span class="mode-hint" id="mode-hint" aria-live="polite"></span> <span class="save-state" id="save-state" data-state="saved" title="Todas as alterações foram salvas">Salvo</span></div>
      </div>
      <div class="live-stats" id="live-stats"></div>
      <div class="spacer"></div>
      <div class="topbar-modes" role="group" aria-label="Modos de operação">
        <button class="btn mode-pill active" id="btn-mode-studio" type="button" title="Modo Estúdio: palco principal, cenas e bastidores">Estúdio</button>
        <button class="btn mode-pill" id="btn-switcher" title="Mesa de corte (como OBS/vMix): prévia + programa, corte entre câmeras com CORTE/AUTO e atalhos de teclado" aria-pressed="false">${SW_ICON}<span>Mesa de corte</span></button>
        ${IS_MOBILE || S.system.platform === 'android' ? '' : `<button class="btn" id="btn-replay" title="Abrir Console de Replay & VAR em janela separada (Shift+R)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="margin-right:2px"><circle cx="12" cy="12" r="10"></circle><polygon points="10 8 16 12 10 16 10 8" fill="currentColor"></polygon></svg><span>Replay & VAR</span></button>`}
      </div>
      <button class="btn mode-pill vertical-top" id="btn-vertical" title="Painel de vídeo vertical 9:16 (Instagram, TikTok, Reels, Shorts) ao lado do preview" aria-pressed="false">${VERT_ICON}<span>9:16 Vertical</span></button>
      <button class="btn mode-pill pip-top" id="btn-pip" title="PIP: intérprete de Libras num canto da tela (clique para ativar/desativar)" aria-pressed="false">${PIP_ICON}<span>PIP</span></button>
      <button class="btn autoplay" id="btn-autoplay" type="button" aria-pressed="true" title="Auto play de vídeos ao entrar no PGM ou ao colocar no palco">${icons.play}<span class="auto-dot"></span><span class="lbl">Auto play</span><span class="auto-state">ON</span></button>
      ${S.system.platform === 'android' ? '' : `<button class="btn ready-chip" id="btn-ready" type="button" title="Ver o que está pronto para ir ao vivo" aria-haspopup="dialog"><span class="ready-dot" aria-hidden="true"></span><span class="ready-lbl">Pronto</span><b id="ready-score">—</b></button>`}
      <div class="safe-top-grp">
        <button class="btn safe-btn" id="btn-safe" type="button" title="Cena segura: cobre o programa e silencia o áudio do PGM em uma emergência." aria-pressed="false"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg><span class="lbl">Seguro</span></button>
        <button class="btn safe-cfg-btn" id="btn-safe-cfg" type="button" title="Personalizar cartela Seguro (enviar PNG, cores e textos)" aria-label="Personalizar cartela Seguro">⚙</button>
      </div>
      ${IS_MOBILE || S.system.platform === 'android' ? '' : `<button class="btn ndi-top" id="btn-ndi" type="button" title="NDI: clique para ativar/desativar e abrir o painel" aria-label="NDI" aria-pressed="false"><span class="ndi-top-ico">${icons.ndi}</span><span class="ndi-top-lbl">NDI</span><span class="ndi-top-dot" aria-hidden="true"></span></button>`}
      <div class="spacer"></div>
      ${window.CDi18n ? window.CDi18n.selectHTML({ className: 'btn', short: true, id: 'studio-lang' }) : ''}
      ${S.system.platform === 'android' ? '' : `<button class="btn icon" id="btn-whatsapp" title="WhatsApp local: QR, caixa de entrada e fila do programa" aria-label="WhatsApp">${icons.whatsapp}</button>`}
      <button class="btn icon" id="btn-cameras" title="Painel de câmeras: preview e ajustes de zoom, foco, ISO, exposição e lanterna" aria-label="Câmeras">${icons.cam}</button>
      <button class="btn icon" id="btn-audio" title="Abrir mesa de áudio" aria-label="Mesa de áudio"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4v10M6 18v2M12 4v3M12 11v9M18 4v9M18 17v3"/><circle cx="6" cy="16" r="2"/><circle cx="12" cy="9" r="2"/><circle cx="18" cy="15" r="2"/></svg></button>
      <button class="btn ptz-top" id="btn-ptz" type="button" title="PTZ experimental: pan, tilt, zoom, presets, atalhos e MIDI" aria-label="Controle PTZ">PTZ</button>
      <button class="btn icon" id="btn-intercom-mini" title="Mini intercom: PTT e corte de câmeras juntos" aria-label="Mini intercom" aria-pressed="false">${icons.mic}</button>
      <button class="btn icon" id="btn-remote" title="Controle remoto no celular: leia o QR e comande a mesa de corte" aria-label="Controle remoto">${REMOTE_ICON}</button>
      <button class="btn icon" data-fs="studio" data-tip="Tela cheia do estúdio" title="Tela cheia do estúdio" aria-label="Tela cheia do estúdio">${icons.expand}</button>
      <button class="btn tools-toggle" id="btn-tools" title="Painel de recursos: NDI, WhatsApp, Multi-Rec, Câmeras, PTZ, Intercom e Controle Remoto" aria-label="Recursos" aria-expanded="false"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg><span class="tools-lbl">Recursos</span><span class="tools-chev" aria-hidden="true">▾</span></button>
      <button class="btn send-obs-top" id="btn-send-obs" type="button" title="Enviar o programa (PGM) para o OBS como fonte Browser" aria-label="Enviar PGM ao OBS" ${inObsDock ? '' : 'hidden'}>${icons.broadcast}<span class="send-obs-lbl">OBS</span></button>
      <button class="btn update-obs" id="btn-update-obs" type="button" title="Atualizar o plugin CastDeck para OBS" hidden>Atualizar</button>
      <button class="btn icon github-star" id="btn-github-star" type="button" title="Deixar uma estrela no GitHub" aria-label="Deixar uma estrela no GitHub"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2.8 2.9 5.9 6.5.9-4.7 4.6 1.1 6.4-5.8-3-5.8 3 1.1-6.4L2.6 9.6l6.5-.9Z"/></svg></button>
      <button class="btn icon tour-help" id="btn-tour-help" type="button" title="Abrir o guia do estúdio" aria-label="Abrir o guia do estúdio">?</button>
      <button class="btn" id="btn-panel" title="Abrir painel de controle (mídia, banners, jornal...)" aria-expanded="false">Painel</button>
      <button class="btn oa-multi" id="btn-multirec" type="button" title="Multi-Rec: grave cada câmera ou fonte em um arquivo separado (ISO), sem alterar Gravar/Transmitir" aria-pressed="false">${icons.record}<span class="mr-lbl">Multi-Rec</span></button>
      <button class="btn oa-rec" id="btn-record" title="Gravar o programa localmente em MP4 (independente da transmissão)" aria-pressed="false"><span class="oa-dot"></span><span class="lbl">Gravar</span></button>
      <button class="btn primary oa-live" id="btn-live" title="Transmitir ao vivo (independente da gravação)" aria-pressed="false">${icons.broadcast}<span class="lbl">Transmitir</span></button>
    </header>
    <div class="tools-menu" id="tools-menu" role="dialog" aria-label="Painel de recursos" tabindex="-1" hidden>
      <div class="tools-head"><div class="tools-head-t"><strong>Painel de Recursos</strong><small>NDI · WhatsApp · Multi-Rec · Câmeras</small></div><button class="btn sm ghost icon" id="tools-close" title="Fechar (Esc)" aria-label="Fechar">✕</button></div>
      <div class="tools-body" id="tools-body"></div>
      <button class="tool-row tool-help" id="tools-ar" type="button"><span class="tool-ico">◈</span><span>Cast AR (gráficos &amp; tracking)</span></button>
      <button class="tool-row tool-help" id="tools-panel" type="button"><span class="tool-ico">▤</span><span>Abrir Painel de Controle</span></button>
      <button class="tool-row tool-help" id="tools-safe" type="button"><span class="tool-ico">◈</span><span>Configurar cena segura</span></button>
      <button class="tool-row tool-help" id="tools-help" type="button"><span class="tool-ico">?</span><span>Atalhos e ajuda</span></button>
    </div>

    <section class="stage-wrap" data-deck-tab="sources">
      <div class="stage-row" id="stage-row">
        <div class="sw-pvw-box" id="sw-pvw-box" hidden></div>
        <div class="sw-tcol" id="sw-tcol" hidden aria-label="Transição"></div>
        <div class="program-box">
          <div class="mv-stage" id="mv-stage" hidden></div>
          <div class="program" id="program">
            <canvas id="program-canvas"></canvas>
            <div class="dropmark" id="dropmark" hidden></div>
            <div class="onair" id="onair"></div>
            <span class="sw-tag pgm sw-pgm-tag">● PGM - AO VIVO</span>
            <span class="sw-mon-name sw-pgm-name" id="sw-pgm-name"></span>
            <button class="mon-fs" data-fs="program" title="Tela cheia do programa (F)" aria-label="Tela cheia do programa">${icons.expand}</button>
            ${CAN_SHARE_SCREEN ? `<button class="mon-fs mon-proj" id="btn-projector" title="Projetor: programa em outra tela, TV ou HDMI (Shift+P)" aria-label="Projetor">${icons.display}</button>` : ''}
          </div>
        </div>
        <div class="rz rz-v" id="rz-v" role="separator" aria-orientation="vertical" title="Arraste para redimensionar o painel vertical (duplo clique restaura)"></div>
        <aside class="vdock" id="vdock" hidden aria-label="Saída vertical 9:16"></aside>
      </div>
      <div class="rz rz-h" id="rz-stage" role="separator" aria-orientation="horizontal" title="Arraste para mudar a altura do preview (duplo clique restaura)"></div>
      <div class="deck-toggle-row">
        <div class="qscenes" id="qscenes" role="toolbar" aria-label="Atalhos de cena (F1–F6)"></div>
        <button class="deck-chip" id="btn-deck" type="button" aria-expanded="true" title="Recolher o deck de cenas e fontes para dar mais altura ao programa"><span class="deck-chev" aria-hidden="true">▾</span><span>Recolher deck</span></button>
      </div>
      <div class="deck-tabs" id="deck-tabs" role="tablist" aria-label="Deck do celular">
        <button class="deck-tab active" type="button" role="tab" aria-selected="true" data-deck-tab="sources">Fontes</button>
        <button class="deck-tab" type="button" role="tab" aria-selected="false" data-deck-tab="scenes">Cenas</button>
        <button class="deck-tab" type="button" role="tab" aria-selected="false" data-deck-tab="layouts">Layout</button>
        <button class="deck-tab" type="button" role="tab" aria-selected="false" data-deck-tab="gc">GC</button>
      </div>
      <div class="gcbar deck" id="gcbar"></div>
      <div class="switcher" id="switcher" hidden></div>
      <div class="sw-obs-dock" id="sw-obs-dock" hidden></div>
      <div class="layouts" id="layouts"></div>
      <div class="backstage" id="backstage"></div>
    </section>

    <footer class="bottombar">
      <button class="ctrl" id="c-mic"><span class="ctrl-ico"></span><span>Microfone</span></button>
      <button class="ctrl" id="c-cam"><span class="ctrl-ico"></span><span>Câmera</span></button>
      <button class="ctrl cam-recover" id="c-cam-recover" hidden title="A câmera parou. Clique para tentar reabrir sem perder o áudio."><span class="ctrl-ico">${icons.camOff}</span><span>Reabrir câmera</span></button>
      <button class="ctrl" id="c-invite" title="Chamar convidados para o estúdio"><span class="ctrl-ico">${icons.invite}</span><span>Convidar</span></button>
      <button class="ctrl" id="c-intercom" title="Intercom rápido: PTT, grupos e convidados"><span class="ctrl-ico">${icons.mic}</span><span>Intercom</span></button>
      <i class="ctrl-sep"></i>
      <button class="ctrl" id="c-media" title="Vídeos, áudios e imagens"><span class="ctrl-ico">${icons.film}</span><span>Mídia</span></button>
      <button class="ctrl" id="c-screen" ${CAN_SHARE_SCREEN ? '' : 'hidden'}><span class="ctrl-ico">${icons.screen}</span><span>Tela</span></button>
      <button class="ctrl" id="c-tab" ${CAN_SHARE_SCREEN ? '' : 'hidden'}><span class="ctrl-ico">${icons.tab}</span><span>Aba</span></button>
      <i class="ctrl-sep"></i>
      <span class="ctrl-group"><button class="ctrl" id="c-names" title="Mostrar/ocultar TODOS os nomes na tela (pessoas e vídeos)" aria-pressed="true"><span class="ctrl-ico ctrl-aa">Aa</span><span>Nomes</span></button><button class="ctrl ctrl-opt" id="c-names-opt" title="Exibição: nomes das pessoas, nomes dos vídeos e cursor do mouse" aria-label="Opções de exibição">▾</button></span>
      <button class="ctrl ctrl-hidden" id="c-cursor" ${CAN_SHARE_SCREEN ? '' : 'hidden'} title="Mostrar/ocultar o cursor do mouse ao compartilhar tela ou aba"><span class="ctrl-ico">${icons.cursor}</span><span>Cursor</span></button>
      <i class="ctrl-sep"></i>
      <button class="ctrl" id="c-settings" title="Dispositivos: nome, câmera, microfone e gravações"><span class="ctrl-ico">${icons.settings}</span><span>Dispositivos</span></button>
      <button class="ctrl" id="c-leave"><span class="ctrl-ico">${icons.leave}</span><span>Sair</span></button>
      <input type="file" id="media-file" class="file-input-offscreen" accept="video/*,image/*,audio/*" multiple>
    </footer>

    <aside class="side" id="side">
      <div class="rz rz-side" id="rz-side" role="separator" aria-orientation="vertical" title="Arraste para redimensionar o painel (duplo clique restaura)"></div>
      <button type="button" class="side-drawer-close" id="side-drawer-close" title="Fechar o painel" aria-label="Fechar o painel">✕</button>
      <div class="side-head">
        <span class="side-title"><span class="side-title-ico" aria-hidden="true">▤</span> Painel de Controle</span>
        <span class="side-cur-badge" id="side-cur-tab">Mídia</span>
        <button class="side-mini-btn" id="btn-cmd" title="Busca rápida de painéis e ações (Ctrl+K)" aria-label="Busca rápida (Ctrl+K)">🔍</button>
        <button class="side-mini-btn" id="btn-detach" aria-pressed="false" title="Destacar este painel em uma janela flutuante (também: duplo clique na aba)">⧉</button>
        <button class="side-mini-btn" id="btn-side-mini" aria-pressed="false" title="Recolher o painel em ícones (economiza espaço)">${SIDE_ICON}</button>
      </div>
      <div class="side-quick-strip" aria-label="Atalhos rápidos do painel">
        <button type="button" class="sq-pill" data-goto-tab="social" title="Abrir Redes (comentários do YouTube, Twitch e Social Stream Ninja)">Redes</button>
        <button type="button" class="sq-pill" data-goto-tab="banners" title="Abrir Grafismo e GCs">Grafismo</button>
        <button type="button" class="sq-pill" id="sq-open-pad" title="Abrir Pad de efeitos sonoros (duplo clique abre janela separada)">🎛️ Pad</button>
        <button type="button" class="sq-pill" id="sq-open-macros" title="Macros e sequências de 1 clique">⚡ Macros</button>
        <button type="button" class="sq-pill" id="sq-open-templates" title="Templates prontos de estúdio">✨ Templates</button>
        <button type="button" class="sq-pill" id="sq-open-prompter" title="Teleprompter / Pauta do apresentador">📜 Pauta</button>
        <button type="button" class="sq-pill" id="sq-open-stinger" title="Stinger customizável entre cenas (WebM/MOV/PNG/GIF)">🎬 Stinger</button>
      </div>
      <nav class="grp-tabs" aria-label="Seções do painel">${TAB_GROUPS.map((g) => `<button class="grp" data-group="${g.id}" title="${esc(g.label)} — ${esc(g.hint)}">${icons[g.icon]}<span>${esc(g.short || g.label)}</span>${g.id === 'audience' ? '<i class="count chat-count" hidden></i>' : g.id === 'interaction' ? '<i class="count msg-count" hidden></i>' : g.id === 'content' ? '<i class="count gf-live-count" hidden></i>' : ''}</button>`).join('')}</nav>
      <div class="side-body" id="side-body">
      <div class="side-fly-head">
        <strong id="side-fly-title"></strong>
        <button class="btn sm ghost" id="side-pin" title="Deixar o painel aberto ao lado (sair do modo ícones)">Fixar</button>
        <button class="btn sm ghost icon" id="side-fly-close" title="Fechar (Esc)" aria-label="Fechar">✕</button>
      </div>
      <nav class="tabs subtabs" aria-label="Itens da seção">${TAB_GROUPS.map((g) => g.tabs.map(([id, label, icon, hint]) => `<button class="tab" data-tab="${id}" data-group="${g.id}" title="${hint}" hidden>${icons[icon]}<span>${label}</span>${id === 'chat' ? '<i class="count chat-count" hidden></i>' : id === 'messages' ? '<i class="count msg-count" hidden></i>' : id === 'banners' ? '<i class="count gf-live-count" hidden></i>' : ''}</button>`).join('')).join('')}</nav>
      <div class="panel" id="panel-media"></div>
      <div class="panel" id="panel-replay"></div>
      <div class="panel" id="panel-playout"></div>
      <div class="panel" id="panel-banners"></div>
        <div class="panel" id="panel-journal"></div>
      <div class="panel" id="panel-sports"></div>
      <div class="panel" id="panel-ar"></div>
      <div class="panel" id="panel-widgets"></div>
      <div class="panel" id="panel-raffle"></div>
      <div class="panel" id="panel-messages"></div>
      <div class="panel" id="panel-whatsapp"></div>
      <div class="panel" id="panel-brand"></div>
      <div class="panel" id="panel-pip"></div>
      <div class="panel" id="panel-chat"></div>
      <div class="panel" id="panel-social"></div>
      <div class="panel" id="panel-audio"></div>
      <div class="panel" id="panel-asio"></div>
      <div class="panel" id="panel-music"></div>
      <div class="panel" id="panel-intercom"></div>
      <div class="panel" id="panel-captions"></div>
<div class="panel" id="panel-models"></div>
      <div class="panel" id="panel-director"></div>
      <div class="panel" id="panel-scenes"></div>
      <div class="panel" id="panel-output"></div>
      <div class="panel" id="panel-display"></div>
      <div class="panel" id="panel-devices"></div>
      <div class="panel" id="panel-plugins"></div>
      <div class="panel" id="panel-outputs"></div>
<div class="panel" id="panel-receiver"></div>
      <div class="panel" id="panel-ndi"></div>
      <div class="panel" id="panel-multirec"></div>
      </div>
    </aside>
  </div>`;

  // Botões só de ícone (rótulos somem no celular/tablet) precisam de nome acessível:
  // o title já existe; copia para aria-label quando o HTML não trouxe um.
  document.querySelectorAll('.studio button[title]:not([aria-label])').forEach((b) => {
    b.setAttribute('aria-label', b.title);
  });

  comp = new Compositor($('#program-canvas'));
  plugins = createPlugins({
    S, $, toast, modal, confirmDialog, comp,
    // ações de plugin que precisam do estúdio (tocar mídia) e a lista de mídias para o editor de regras
    onMedia: (id) => { try { playMedia(id); } catch (e) { console.warn('[plugin] mídia', e); } },
    medias: () => (typeof mediaList === 'function' ? mediaList().map((m) => ({ id: m.id, nome: m.name || m.file || m.id })) : []),
  });
  comp.safeDefaults = safeCopy();
  window.CDi18n?.onChange?.(() => { comp.safeDefaults = safeCopy(); });
  // efeitos de câmera (fundo virtual, enquadramento automático): motores só carregam quando usados
  vfx = new VideoFx();
  comp.vfx = vfx;
  // efeitos avançados (Longpipe): outro motor, escolhido por fonte no diálogo de efeitos
  lp = new LongpipeFx();
  {
    const fxPrefs = loadPrefs().fx || {};
    for (const [id, c] of Object.entries(fxPrefs)) {
      if (!id.startsWith('host:')) continue;
      if (c?.engine === 'longpipe') continue; // restaurado quando a câmera subir (addVideoSource)
      vfx.set(id, S.brand.fxFollow ? { ...c, track: false } : c).catch(() => { });
    }
    vfx.setGlobalReframe(!!S.brand.fxFollow, S.brand.fxFraming || 'medium').catch(() => { });
  }
  applyPreset();
  // celular: a barra de baixo rola de lado; o degradê na borda direita avisa que há mais botões
  {
    const bar = $('.studio .bottombar');
    if (bar) {
      const more = () => bar.classList.toggle('more', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 4);
      bar.addEventListener('scroll', more, { passive: true });
      addEventListener('resize', more);
      setTimeout(more, 300);
    }
  }
  comp.setBrand(S.brand);
  comp.layout = S.layout;
  // letreiro: texto manual + manchetes dos feeds RSS ligados
  news = createNews({ S, comp, save: saveStudio, onHeadline: (t) => gcDesigner?.onHeadline?.(t), onChange: () => { renderGcAirList(); updateTickerLiveUi(); } });
  journal = createJournal({ S, h, esc, $, $$, toast, icons, saveStudio, toggleBanner, renderGcBar, readImage, pickFile, news });
  gcDesigner = createGcDesigner({
    S,
    comp,
    modal,
    esc,
    icons,
    toast,
    saveStudio,
    brandColor: () => S.brand.color || '#7c5cff',
    render: () => renderBannersPanel(),
    onAir: () => renderGcBar(),
    onSaveBanner: (item) => {
      S.banners.push(item);
      gcSel = item.id;
      // Confirma visualmente: abre a Fita para o operador ver o GC recém-cadastrado.
      S.brand.gcPanelView = 'bar';
      saveStudio();
      renderBannersPanel();
      const same = S.banners.filter((b) => String(b.title || '') === String(item.title || '')).length;
      toast(`GC “${item.title}” cadastrado na fita${same > 1 ? ` (${same}º com esse nome)` : ''}!`, 'ok');
    },
    getGuest: () => [...S.guests.values()][0] || null,
    getHeadline: () => news.latestHeadline?.() || '',
    allowPopout: !IS_MOBILE && S.system?.platform !== 'android',
  });
  widgets = createWidgets({ S, comp, $, $$, esc, h, toast, icons, modal, saveStudio, readImage, pickFile, api, studioId, copyText, onAir: () => renderGcBar() });
  raffle = createRaffle({ S, comp, $, $$, esc, toast, icons, saveStudio, api, studioId, onAir: () => renderGcBar() });
  // mensagens do público (texto/áudio pelo QR Code); o mixer é criado logo abaixo, por isso o getter
  messages = createMessages({
    S,
    comp,
    $,
    $$,
    esc,
    toast,
    icons,
    modal,
    saveStudio,
    api,
    studioId,
    copyText,
    getMixer: () => mixer,
    onAir: () => renderGcBar(),
    onUnread: (n) =>
      $$('.msg-count').forEach((c) => {
        c.hidden = !n;
        c.textContent = n;
      }),
  });
  whatsapp = S.system.platform === 'android' ? null : createWhatsApp({ S, comp, api, modal, messages });
  sports = createSports({ S, comp, $, $$, esc, toast, icons, modal, saveStudio, toggleBanner, readImage, pickFile, onAir: () => renderGcBar() });
  castAr = createCastAr({
    S,
    comp,
    $,
    $$,
    esc,
    toast,
    icons,
    modal,
    saveStudio,
    readImage,
    pickFile,
    addArSource: (id, canvas, meta = {}) => {
      const label = meta.label || (meta.transparent ? 'Cast AR · Overlay Alpha' : 'Cast AR · Composto');
      const s = { id, kind: 'ar', label, ownerId: 'host', el: canvas, canvasEl: canvas, transparent: !!meta.transparent, camOff: false };
      applySourceAdjust(s);
      S.sources.set(id, s);
      comp.upsertSource(id, { kind: 'ar', label, el: canvas, canvasEl: canvas, transparent: !!meta.transparent, camOff: false, adjust: s.adjust || null });
      if (!meta.auto) autoAddNewSourceToScene(id, s);
      renderTiles();
      productionScenes?.render?.();
      return s;
    },
    removeSource: (id) => removeSource(id),
    switcherPreview: (id) => {
      if (!switcher) return;
      if (!S.switcher) switcher.setMode?.(true);
      switcher.setPreview?.(id);
    },
    switcherCut: (id) => {
      if (!switcher) return;
      if (!S.switcher) switcher.setMode?.(true);
      switcher.cutTo?.(id);
    },
    switcherAuto: (id) => {
      if (!switcher) return;
      if (!S.switcher) switcher.setMode?.(true);
      switcher.setPreview?.(id);
      switcher.take?.();
    },
    onChange: () => {
      renderGcBar();
      renderTiles();
      castArPanel?.sync?.();
      productionScenes?.refreshGfx?.();
    },
  });
  castArPanel = createCastArPanel({ castAr, $, esc, toast });
  news.apply();
  if ((S.brand.rssFeeds || []).some((f) => f.on)) news.refreshAll(true);
  news.schedule();

  mixer = new AudioMixer();
  // ajustes dos canais do host (volume, redução de ruído) e master ficam salvos entre sessões
  const mp = loadPrefs().mixer || {};
  const prefOk = (k) => k.startsWith('host:') || k === 'pad:sfx' || k === 'music:ambient';
  for (const [k, v] of Object.entries(mp.ch || {})) if (prefOk(k)) mixer.prefs.set(k, v);
  let masterWasZero = false;
  if (mp.master != null) {
    const mv = Number(mp.master);
    if (Number.isFinite(mv) && mv > 0.01) mixer.setMaster(mv);
    else {
      masterWasZero = true;
      savePrefs({ mixer: { ...(loadPrefs().mixer || {}), master: 1 } }); // evita PGM mudo preso
    }
  }
  if (masterWasZero) setTimeout(() => toast('O master estava em 0 ao abrir; restaurei o áudio do PGM. Abra o Mixer se quiser ajustar.', 'warn'), 1200);
  mixer.onPrefs = (id, p) => {
    if (!id.startsWith('host:') && id !== 'pad:sfx' && id !== 'music:ambient') return;
    const cur = loadPrefs().mixer || {};
    savePrefs({ mixer: { ...cur, ch: { ...(cur.ch || {}), [id]: { volume: p.volume, muted: !!p.muted, nrOn: p.nrOn, nrAmount: p.nrAmount, voiceLevel: !!p.voiceLevel, ifb: !!p.ifb, ifbMuted: !!p.ifbMuted, cc: p.cc, sends: p.sends, route: p.route ? { ...p.route } : null } } } });
  };
  // Mute do host tem UMA fonte de verdade (o mixer): botão do estúdio, painel e celular seguem o mesmo estado.
  mixer.onMute = (id, muted) => {
    if (id !== 'host:mic') return;
    if (S.local.micOn === !muted) return;
    S.local.micOn = !muted;
    renderControls();
  };
  audioPanel = createAudioPanel({
    mixer,
    S,
    $,
    $$,
    esc,
    icons,
    toast,
    listDevices,
    loadPrefs,
    savePrefs,
    toggleHostMic: () => $('#c-mic').onclick(),
    onSpeakerMode: (safe) => applySpeakerMode(safe),
    captureScreenAudioLoopback: () => captureScreenAudioLoopback(),
    attachDeviceAudioToScreen: (id) => attachDeviceAudioToScreen(id),
    detachScreenAudio: () => detachScreenAudio(),
    startScreen: (mode) => startScreen(mode),
    addAudioInput: (id) => addAudioInput(id),
    capturePcAudio: () => capturePcAudio(),
    removeAudioSource: (id) => removeAudioSource(id),
    onAddAsio: () => asio?.openSourceDialog?.(),
    getAsioInputs: () => asio?.inputOptions?.() || [],
    getAsioOutputs: () => asio?.outputOptions?.() || [],
    getAsioOutputFor: (source) => asio?.outputValueFor?.(source) || '',
    onAsioOutputChange: (source, value) => asio?.setOutputFor?.(source, value),
    onAsioInputAdd: (value) => asio?.addInputFromValue?.(value),
    getMediaAudioAuto: () => S.brand.mediaAudioAuto !== false,
    setMediaAudioAuto: (on) => {
      S.brand.mediaAudioAuto = !!on;
      saveStudio?.();
      syncMediaProgramRoutes();
      syncTakeProgramRoutes();
    },
  });
  // Atualiza os seletores de dispositivo (Mixer, Intercom e popout da mesa) quando as opções
  // ASIO ou as saídas mudam (sonda do driver, faixas aplicadas, saída criada/removida).
  const onAsioOptionsChanged = () => {
    try {
      if (tabOpen('audio')) renderAudioPanel();
      if (tabOpen('intercom')) renderIntercomPanel();
      window._audioPopout?.renderAudio?.();
    } catch { }
  };
  // ASIO: entradas viram fontes do mixer e Programa/buses saem pelo driver ASIO.
  asio = createAsio({
    api,
    mixer,
    S,
    $,
    esc,
    icons,
    toast,
    modal,
    studioId,
    registerInput: ({ id, name, tag, node, release }) => registerAuxAudioNode(id, name, tag, node, release),
    removeInput: (id) => removeAudioSource(id),
    onOpenAudioPanel: () => openSideTab('audio'),
    openAsioPanel: () => openSideTab('asio'),
    onOptionsChanged: onAsioOptionsChanged,
  });
  asio.init().catch((e) => console.warn('[asio]', e));
  await mixer.resume();
  music = createMusic({ studioId, mixer, getStudioName: () => S.studio?.name || '' });
  comp.getPadOverlays = () => music?.getActiveVideoOverlays?.() || [];
  music.restore().catch((e) => console.warn('[trilha]', e));
  // Se o volume/mudo for alterado no Mixer ou no Pad, ambos + remoto acompanham em tempo real.
  mixer.onChange = (id, kind) => {
    if (kind === 'ifb') {
      if (id) audioPanel?.syncChannel?.(id);
    } else audioPanel?.syncChannel?.(id);
    try {
      if (window._audioPopout && !window._audioPopout.closed) {
        if (id) window._audioPopout.syncAudioChannel?.(id);
        else if (kind === 'ifb') window._audioPopout.renderAudio?.();
      }
    } catch { }
    if (id === 'music:ambient') music?.syncFromMixer?.();
    else if (id === 'pad:sfx') music?.syncPadFromMixer?.();
    remote?.sync?.();
  };
  // legenda ao vivo: precisa do mixer (captionBus) e do compositor (camada no PGM); desktop apenas
  if (S.system.platform !== 'android') {
    captions = createCaptions({ S, comp, getMixer: () => mixer, $, esc, toast, icons, api, studioId, copyText, saveStudio, qrSvg, onAudioUi: () => tabOpen('audio') && renderAudioPanel() });
    captions.init().catch((e) => console.warn('[legenda]', e));
  }
  ifb = createIfb({ S, studioId, api, getMixer: () => mixer, toast });
  whatsappCalls = createWhatsAppCalls({ S, api, mixer, addVideoSource, removeSource, modal, toggleStage });
  // navegadores suspendem o áudio até haver interação: retoma em qualquer clique/tecla
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => mixer.resume(), { passive: true });
  const spk = loadPrefs().speakerId;
  if (spk) mixer.setSpeaker(spk).catch(() => { });
  startRenderLoop();
  // Sem watchdog automático: a câmera nunca é parada sozinha. Se o track terminar/mutar,
  // o usuário recebe o botão "Reabrir câmera" e o áudio continua.
  programStream = new MediaStream([comp.canvas.captureStream().getVideoTracks()[0], mixer.programTrack]);
  multiRec = createMultiRecorder({
    S, $, $$, esc, toast, modal, api, studioId,
    getProgramStream: () => programStream,
    // O Multi-Rec grava o programa em uma captura própria do canvas: não disputa a track
    // de vídeo com Gravar/Transmitir, que continua usando programStream.
    getProgramCapture: () => comp.canvas.captureStream(30),
    getMixer: () => mixer,
    openSideTab: (t) => openSideTab(t),
  });
  vview = new VerticalView(comp, S.system.presets[vPresetId()]);
  vview.layout = S.brand.vlayout || 'auto';
  // O áudio do programa é compartilhado com o horizontal; clone evita que os dois
  // MediaRecorders disputem a mesma track e um deles saia sem pacotes de áudio.
  vStream = new MediaStream([vview.track, mixer.programTrackAlt]);
  // Avançado (multi-idioma): um grupo completo (vídeo + áudio do bus) por bus usado.
  // Só é acionado com S.brand.audioAdvanced ligado; sem isso, o caminho de um único Broadcaster continua igual.
  audioGroups = createAudioGroups({
    studioId,
    getVideoTrack: (vertical) => (vertical ? vStream : programStream)?.getVideoTracks?.()[0] || null,
    getAudioTrack: (vertical, bus) => {
      if (bus === PROGRAM_BUS) return vertical ? mixer.programTrackAlt : mixer.programTrack;
      return vertical ? mixer.busTrackAlt?.(bus) : mixer.busTrack?.(bus);
    },
    getBusLabel: (bus) => busDisplayName(bus),
    onUpdate: () => syncAudioGroupsState(),
    onError: (msg, vertical, bus) => toast(`${vertical ? 'Vertical' : 'Horizontal'}${bus && bus !== 'mixed' ? ` (${busDisplayName(bus)})` : ''}: ${msg}`, 'err'),
  });
  outputs = createOutputs({
    S,
    studioId,
    getSig: () => sig,
    getMixer: () => mixer,
    getStreams: () => ({ programStream, vStream }),
    $,
    $$,
    esc,
    icons,
    copyText,
    api,
    toast,
    vNeeded: () => !!projectors?.active('vpgm'),
    startLocalOutput,
    stopLocalOutput,
    isLocalOutputActive: () => !!broadcaster?.active && !!S.status?.isLocalOutput,
  });
  receivers = createReceivers({
    S,
    studioId,
    getSig: () => sig,
    getMixer: () => mixer,
    getStreams: () => ({ programStream, vStream }),
    $,
    $$,
    esc,
    icons,
    copyText,
    api,
    toast,
    modal,
    getPreviewStream: () => {
      const c = $('#sw-pvw-canvas');
      return c?.captureStream ? c.captureStream(30) : null;
    },
  });
  projectors = createProjectors({ S, getStreams: () => ({ programStream, vStream }), getMixer: () => mixer, getVfx: () => vfx, getComp: () => comp, getProductionScenes: () => productionScenes, $, esc, toast, modal, icons });
  ndiOut = createNdiOutput({
    onStatus: ({ state, detail }) => {
      ndiState = state;
      ndiDetail = detail || '';
      syncNdiButton();
      if (S.tab === 'ndi') renderNdiPanel();
    },
  });
  $('#btn-projector')?.addEventListener('click', () => projectors.openDialog('pgm'));
  // Shift+P abre o projetor (fora de campos de texto), como atalho de operação ao vivo
  if (CAN_SHARE_SCREEN)
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.repeat || e.key !== 'P' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.modal-back')) return;
      e.preventDefault();
      projectors.openDialog('pgm');
    });
  // Replay & VAR é exclusivo do desktop: no app Android e no celular o motor nem é criado
  const REPLAY_ALLOWED = !(IS_MOBILE || S.system?.platform === 'android');
  replayEngine = REPLAY_ALLOWED ? createReplayEngine({
    S,
    comp,
    mixer,
    getProgramStream: () => programStream || (comp?.canvas?.captureStream ? comp.canvas.captureStream(30) : null),
    toast,
  }) : null;

  function openReplayConsole() {
    if (IS_MOBILE || S.system?.platform === 'android') return;
    const w = Math.min(1140, Math.max(800, (window.screen.availWidth || 1280) - 80));
    const h = Math.min(720, Math.max(500, (window.screen.availHeight || 900) - 90));
    const left = Math.max(10, window.screenLeft + 40);
    const top = Math.max(10, window.screenTop + 40);
    const win = window.open(
      '/replay.html',
      'CastDeckReplayConsole',
      `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes`
    );
    if (win) {
      win.focus();
      toast('Console de Replay & VAR aberto em janela dedicada.');
    }
  }

  $('#btn-replay')?.addEventListener('click', openReplayConsole);

  document.addEventListener('keydown', (e) => {
    if (IS_MOBILE || S.system?.platform === 'android') return;
    if (e.defaultPrevented || e.repeat) return;
    if (e.key === 'R' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, select, [contenteditable]') && !document.querySelector('.modal-back')) {
      e.preventDefault();
      openReplayConsole();
    }
  });

  window.__castdeck = {
    S,
    comp,
    mixer,
    ifb,
    whatsappCalls,
    vfx,
    longpipe: lp,
    openFx,
    multiRec,
    music,
    // fonte única dos rótulos de aba (popout.html usa para o título da janela destacada)
    tabLabels: Object.fromEntries(TAB_GROUPS.flatMap((g) => g.tabs.map(([id, label]) => [id, label]))),
    get ndi() { return ndiOut; },
    get asio() { return asio; },
    get sports() { return sports; },
    applySpeakerMode: (safe) => applySpeakerMode(safe),
    setCallQuality: (profile) => setCallQuality(profile),
    get callQuality() { return callQualityId(); },
    social,
    vview,
    replayEngine,
    whatsapp,
    messages,
    get programStream() { return programStream; },
    // FPS real do render do programa (medido no ticker). O console usa para mostrar o custo do ISO 4 CAM.
    get renderFps() { return renderFps; },
    get renderTargetFps() { return S?.system?.presets?.[S.preset]?.fps || 30; },
    openReplayConsole,
    duplicateSource: (id, opts) => duplicateSource(S.sources.get(id), opts),
    addVideoSource,
    removeSource,
    removeSourceWithFileChoice,
    shortcuts: { list: shortcutList, run: runShortcut },
    shortcutList,
    runShortcut,
    cutScenePgm,
    previewScene,
    cutSourcePgm,
    previewSource,
    setStudioMode,
    setGc,
    apiState,
    setStage,
    renderTiles,
    toast,
    createAudioPanel,
    renderAudioPanel,
    audioPanel,
    addAudioInput,
    capturePcAudio,
    removeAudioSource,
    // ASIO nos seletores de dispositivo (Mixer/Intercom/popout da mesa)
    getAsioInputs: () => asio?.inputOptions?.() || [],
    getAsioOutputs: () => asio?.outputOptions?.() || [],
    getAsioOutputFor: (source) => asio?.outputValueFor?.(source) || '',
    onAsioOutputChange: (source, value) => asio?.setOutputFor?.(source, value),
    onAsioInputAdd: (value) => asio?.addInputFromValue?.(value),
    openAsioSourceDialog: () => {
      try {
        window.focus();
      } catch { }
      return asio?.openSourceDialog?.();
    },
    renderTab: (tab) => renderTabContent(tab),
    renderTabContent: (tab) => renderTabContent(tab),
    popouts: new Map(),
    registerPopout: (tab, win, panel) => { window.__castdeck.popouts.set(tab, { win, panel }); },
    unregisterPopout: (tab) => { window.__castdeck.popouts.delete(tab); },
    findInPopout: (sel) => {
      for (const { win, panel } of window.__castdeck.popouts.values()) {
        if (win && !win.closed && panel) {
          if (panel.matches?.(sel)) return panel;
          const el = panel.querySelector?.(sel);
          if (el) return el;
        }
      }
      return null;
    },
    findAllInPopouts: (sel) => {
      const res = [];
      for (const { win, panel } of window.__castdeck.popouts.values()) {
        if (win && !win.closed && panel) {
          if (panel.matches?.(sel)) res.push(panel);
          res.push(...(panel.querySelectorAll?.(sel) || []));
        }
      }
      return res;
    },
    toggleHostMic: () => $('#c-mic').onclick(),
    captureScreenAudioLoopback: () => captureScreenAudioLoopback(),
    attachDeviceAudioToScreen: (id) => attachDeviceAudioToScreen(id),
    detachScreenAudio: () => detachScreenAudio(),
    startScreen: (mode) => startScreen(mode),
    listDevices,
    loadPrefs,
    savePrefs,
    icons,
    esc,
  };
  switcher = createSwitcher({
    S,
    comp,
    $,
    esc,
    toast,
    sendControl: (to, action, data) => sig?.send({ type: 'control', to, action, data }),
    onIngestTally: (camKey, pgm, pvw) => ifb?.sendTally(camKey, pgm, pvw),
    onAir: (prev) => { applyAir(prev); productionScenes?.render?.(); syncTransforms(); },
    onPreview: () => { renderTiles(); productionScenes?.render?.(); syncTransforms(); },
    getScenePreview: () => productionScenes?.getPreviewPayload?.(),
    getProgramScenePreview: () => productionScenes?.getProgramPayload?.(),
    getProgramSceneName: () => productionScenes?.getProgramName?.(),
    hasPreviewDirty: (sceneId) => productionScenes?.hasPreviewDirty?.(sceneId),
    onTakeScene: (kind, ms, opts) => productionScenes?.takePreviewScene?.(kind, ms, opts),
    onRevertScene: (snap) => productionScenes?.revertScene?.(snap),
    onPreviewSceneId: (scId) => productionScenes?.previewById?.(scId),
    onCutSceneId: (scId) => productionScenes?.activateById?.(scId, { cut: true }),
    openFx: (id) => openFx(id),
    fxActive: (id) => !!vfx?.active(id),
    toggleCohost: (ownerId) => toggleCohost(ownerId),
    isCohost: (ownerId) => !!S.guests.get(ownerId)?.cohost,
    toggleStage,
    addCamera: () => openAddCamera(),
    onMode: (on) => {
      if (!on && comp.freeScene) {
        comp.clearScene();
        comp.layout = S.layout;
        comp.setStage(S.stage);
      }
      applySideForMode(on);
      updateModeHint(on);
      autoVoice?.onMode(on);
      renderLayouts();
      renderTiles();
      productionScenes?.render?.();
      syncTransforms();
    },
    onDockChange: () => {
      productionScenes?.renderDock?.();
      syncTransforms();
    },
    isRebound: (id) => isShortcutRebound(id),
  });
  switcher.mount();
  // Cast AR só entra em Fontes quando o usuário abrir/ativar a janela do Cast AR.
  applySideForMode(!!S.switcher);
  $('#sw-dtv')?.addEventListener('click', () => {
    const n = autoFrame?.disableDirectors?.() || 0;
    if (n) refreshDtvIndicator();
    else toast('Nenhum diretor automático estava ligado.', 'info');
  });
  window.__castdeck.switcher = switcher;
  window.__castdeck.gcDesigner = gcDesigner;
  window.__castdeck.castAr = castAr;
  bindPreviewDrag();
  autoVoice = createAutoVoice({ S, comp, mixer, switcher, $, toast, setSolo, openTab: (t) => openSideTab(t), ritmoApi: { setStage: (ids) => setStage(ids), setLayout: softLayout } });
  autoVoice.mount();
  window.__castdeck.autoVoice = autoVoice;
  remote = createRemote({
    S,
    comp,
    mixer,
    getSig: () => sig,
    studioId,
    getSwitcher: () => switcher,
    getAuto: () => autoVoice,
    getReplay: () => replayEngine,
    getLayouts: () => [...LAYOUTS.map((l) => ({ id: l.id, label: l.label, icon: l.icon })), ...(S.brand.customLayouts || []).map((c) => ({ id: c.id, label: c.label, icon: slotsIcon(c.slots) }))],
    getScenes: () => scenes,
    applyEdit: (m) => runCohostCmd({ ...m, remote: true }),
    mediaApi: {
      getDeckSel: () => deckSel,
      setDeckSel: (id) => { deckSel = id; tickDeck(); },
      play: (id) => {
        const target = id || deckSel;
        if (target) {
          deckSel = target;
          playMedia(target);
          tickDeck();
        }
      },
      pause: (id) => {
        const target = id || deckSel;
        const s = S.sources.get(target);
        if (s?.el) s.el.pause();
        tickDeck();
      },
      step: (dir) => {
        const l = mediaList();
        if (!l.length) return;
        const s = S.sources.get(deckSel) || l[0];
        const wasPlaying = s && !s.el.paused;
        let n = l.findIndex((x) => x.id === s.id) + (dir || 1);
        if (n < 0 || n >= l.length) {
          if (!S.playlist.loop) {
            toast?.(dir > 0 ? 'Fim da fila' : 'Início da fila', 'info');
            return;
          }
          n = (n + l.length) % l.length;
        }
        if (wasPlaying && s) {
          s.el.pause();
          safeSeek(l[n].el, mediaMarkOf(l[n].id)?.inSec || 0);
          playMedia(l[n].id);
        }
        deckSel = l[n].id;
        deckPickT = Date.now();
        tickDeck();
      },
      seek: (id, time) => {
        const s = S.sources.get(id || deckSel);
        if (s?.el && Number.isFinite(time) && safeSeek(s.el, time)) {
          s.el.currentTime = time;
        }
      },
      list: () => mediaList(),
    },
    getChat: () => S.chat || [],
    getMessages: () => messages,
    getMusic: () => music,
    api,
    $,
    esc,
    toast,
    qrSvg,
    copyText,
    modal,
  });
  window.__castdeck.remote = remote;
  music.subscribePad((_snap, meta) => {
    if (!meta?.tick) remote?.sync?.();
  });
  // API curta usada pelo painel Câmeras e por integrações locais.
  window.__castdeck.intercom = {
    talk: (id, on) => intercomSetTalk([id], on),
    listen: (id, on) => {
      S.intercom.listen[id] = !!on;
      mixer.setIntercomListen(`${id}:cam:audio`, !!on);
    },
    isListening: (id) => S.intercom.listen[id] !== false,
    isTalking: (id) => !!S.intercom.talk[id],
    link: () => showIntercomLink(),
    open: () => switchTab('intercom'),
  };
  // O painel do Diretor é remontado ao trocar de idioma; o bloco de controle remoto
  // também usa t() e precisa ser recolocado depois da remontagem.
  window.CDi18n?.onChange?.(() => {
    if (S.tab === 'director') remote?.mountPanel();
  });
  $('#btn-whatsapp')?.addEventListener('click', () => whatsapp?.open());
  $('#btn-cameras').onclick = () => cameras.open();
  $('#btn-audio').onclick = () => openSideTab('audio');
  $('#btn-ptz').onclick = () => ptz?.open();
  if ($('#btn-ndi')) {
    $('#btn-ndi').onclick = async () => {
      const next = !ndiEnabled;
      if (!next) ndiOut?.stop();
      try {
        await api('/ndi/enabled', { method: 'POST', body: { on: next } });
        ndiEnabled = next;
        syncNdiButton();
      } catch (e) {
        toast('NDI: ' + e.message, 'error');
      }
      openSideTab('ndi');
      renderNdiPanel();
    };
    api('/ndi/status').then((st) => { ndiEnabled = !!st.enabled; syncNdiButton(); }).catch(() => { });
    // Reconcilia o botão com o servidor sem deixar uma falha passageira desligar o NDI.
    setInterval(async () => {
      try {
        const st = await api('/ndi/status');
        if (typeof st?.enabled === 'boolean' && st.enabled !== ndiEnabled) {
          ndiEnabled = st.enabled;
          syncNdiButton();
        }
      } catch { }
    }, 8000);
  }
  $('#btn-intercom-mini').onclick = () => toggleIntercomMini();
  $('#btn-remote').onclick = () => remote.openModal();

  // ---------- Ferramentas, prontidão, cena segura e deck ----------
  // A topbar fica com as decisões da live; ferramentas de nicho entram neste menu.
  function setupObsUpdate() {
    const btn = $('#btn-update-obs');
    if (!btn) return;
    // Só aparece no dock do OBS (?obs=1), não no estúdio normal do navegador.
    if (!new URLSearchParams(location.search).has('obs')) return;
    let info = null;
    const check = async () => {
      try {
        info = await api('/obs/update');
        if (info?.available) {
          btn.hidden = false;
          btn.textContent = `Atualizar v${info.latest}`;
          btn.title = `Atualizar o CastDeck para OBS de ${info.current || 'versão atual'} para ${info.latest}`;
        } else {
          btn.hidden = true;
        }
      } catch {
        btn.hidden = true;
      }
    };
    check();
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      const old = btn.textContent;
      try {
        await api('/obs/update', { method: 'POST', body: {} });
        btn.textContent = 'Baixando…';
        for (; ;) {
          await new Promise((r) => setTimeout(r, 1500));
          const u = await api('/obs/update');
          const st = u.state || {};
          if (st.phase === 'downloading') {
            btn.textContent = `Baixando ${st.progress || 0}%`;
            continue;
          }
          if (st.phase === 'launching') {
            btn.textContent = 'Abrindo instalador…';
            toast('Instalador aberto. Aceite o UAC; o OBS será fechado para concluir a atualização.', 'ok');
            continue;
          }
          if (st.phase === 'ready') {
            btn.textContent = 'Instalador aberto';
            toast('Siga o instalador. Depois abra o OBS pelo atalho "OBS Studio (CastDeck)".', 'ok');
            break;
          }
          if (st.phase === 'error') {
            toast('Falha ao atualizar: ' + (st.error || 'erro desconhecido'), 'err');
            btn.textContent = old;
            btn.disabled = false;
            return;
          }
          if (u.upToDate) {
            toast('Você já está na versão mais recente.', 'ok');
            btn.textContent = old;
            break;
          }
          break;
        }
      } catch (e) {
        toast('Falha ao atualizar: ' + e.message, 'err');
        btn.textContent = old;
      }
      setTimeout(() => { btn.disabled = false; }, 4000);
    };
  }

  function setupSendObs() {
    const btn = $('#btn-send-obs');
    if (!btn) return;
    const lbl = btn.querySelector('.send-obs-lbl');
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      const old = lbl ? lbl.textContent : 'OBS';
      if (lbl) lbl.textContent = '...';
      try {
        const pre = S.system?.presets?.[S.preset] || {};
        const r = await api('/obs/send', { method: 'POST', body: { studio: studioId, src: 'pgm', width: comp?.W || 1920, height: comp?.H || 1080, fps: pre.fps || 30 } });
        toast(r.created ? 'Fonte CastDeck criada no OBS.' : 'Fonte CastDeck atualizada no OBS.', 'ok');
        if (lbl) lbl.textContent = 'OBS ✓';
      } catch (e) {
        toast('Não foi possível enviar ao OBS: ' + e.message, 'err');
        if (lbl) lbl.textContent = old;
        setTimeout(() => { btn.disabled = false; }, 1500);
        return;
      }
      setTimeout(() => {
        btn.disabled = false;
        if (lbl) lbl.textContent = 'OBS';
      }, 1800);
    };
  }

  function setupToolsMenu() {
    const labels = {
      'btn-replay': 'Replay & VAR',
      'btn-ndi': 'NDI',
      'btn-whatsapp': 'WhatsApp',
      'btn-multirec': 'Multi-Rec (gravação ISO)',
      'btn-cameras': 'Câmeras',
      'btn-ptz': 'PTZ',
      'btn-intercom-mini': 'Intercom',
      'btn-remote': 'Controle remoto',
    };
    const body = $('#tools-body');
    if (!body) return;
    const sepAfter = new Set(['btn-multirec', 'btn-remote']);
    for (const [id, label] of Object.entries(labels)) {
      const btn = document.getElementById(id);
      if (!btn) continue;
      const row = document.createElement('div');
      row.className = 'tool-row';
      btn.classList.add('tool-btn');
      // PTZ é só texto no topbar; no menu ganha um ícone para alinhar com os demais.
      if (id === 'btn-ptz' && !btn.querySelector('svg')) btn.insertAdjacentHTML('afterbegin', icons.sliders);
      const hasText = !!btn.textContent.trim();
      if (!hasText) {
        const span = document.createElement('span');
        span.className = 'tool-name';
        span.textContent = label;
        btn.appendChild(span);
      }
      row.appendChild(btn);
      body.appendChild(row);
      if (sepAfter.has(id)) {
        const sep = document.createElement('div');
        sep.className = 'tools-sep';
        body.appendChild(sep);
      }
    }
    // Auto play e idioma são preferências: saem da topbar e continuam acessíveis aqui.
    const auto = document.getElementById('btn-autoplay');
    if (auto) {
      const row = document.createElement('div');
      row.className = 'tool-row';
      auto.classList.add('tool-btn');
      row.appendChild(auto);
      body.appendChild(row);
    }
    const lang = document.getElementById('studio-lang');
    if (lang) {
      const row = document.createElement('div');
      row.className = 'tool-row tool-lang';
      const span = document.createElement('span');
      span.className = 'tool-name';
      span.textContent = 'Idioma';
      row.append(span, lang);
      body.appendChild(row);
    }
    const menu = $('#tools-menu');
    const toggle = $('#btn-tools');
    if (!menu || !toggle) return;
    const place = () => {
      const r = toggle.getBoundingClientRect();
      const mw = menu.offsetWidth || 300;
      const mh = menu.offsetHeight || 0;
      let left = Math.round(r.left);
      if (left + mw > innerWidth - 8) left = innerWidth - mw - 8;
      if (left < 8) left = 8;
      let top = Math.round(r.bottom + 8);
      if (mh && top + mh > innerHeight - 8) top = Math.max(8, innerHeight - mh - 8);
      menu.style.left = left + 'px';
      menu.style.right = 'auto';
      menu.style.top = top + 'px';
    };
    const set = (on) => {
      menu.hidden = !on;
      toggle.setAttribute('aria-expanded', String(on));
      if (on) {
        place();
        // Foca o menu, não o primeiro item: evita parecer que a primeira ferramenta está selecionada.
        menu.focus?.({ preventScroll: true });
      }
    };
    toggle.onclick = (e) => {
      e.stopPropagation();
      set(menu.hidden);
    };
    $('#tools-close').onclick = () => set(false);
    window.addEventListener('resize', () => {
      if (!menu.hidden) place();
    });
    $('#tools-help').onclick = () => {
      set(false);
      openShortcuts();
    };
    $('#btn-shortcuts')?.addEventListener('click', () => openShortcuts());
    $('#tools-ar')?.addEventListener('click', () => {
      set(false);
      castAr?.open?.();
    });
    $('#tools-panel').onclick = () => {
      set(false);
      const st = $('.studio');
      if (st?.classList.contains('side-closed')) setSideClosed(false);
      if (st?.classList.contains('side-mini')) setSideMini(false);
      else $('.studio')?.classList.add('panel-open');
      syncPanelState?.();
    };
    $('#tools-safe').onclick = () => {
      set(false);
      openSafeConfig();
    };
    body.addEventListener('click', (e) => {
      if (e.target.closest('button')) set(false);
    });
    document.addEventListener('pointerdown', (e) => {
      if (menu.hidden) return;
      if (!menu.contains(e.target) && !toggle.contains(e.target)) set(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden) set(false);
    });
  }

  function guestOnline(g) {
    if (!g) return false;
    if (g.peer?.pc?.connectionState === 'connected') return true;
    for (const stream of g.streams?.values?.() || []) {
      if (stream.getTracks?.().some((t) => t.readyState === 'live')) return true;
    }
    return false;
  }

  function readinessChecks() {
    const guests = [...(S.guests?.values?.() || [])];
    const online = guests.filter(guestOnline).length;
    const dests = (S.destinations || []).filter((d) => d.enabled !== false);
    const camOk = !!S.local?.camOn && !!S.local?.cam?.getVideoTracks?.().some((t) => t.readyState === 'live');
    const micOk = !!S.local?.micOn && !!S.local?.mic?.getAudioTracks?.().some((t) => t.readyState === 'live');
    const audioOk = !!mixer && !mixer.masterMuted && (mixer.master ?? 1) > 0.01;
    const stageOk = !!(S.stage?.length || S.take);
    const tunnelOn = S.system?.tunnel?.status === 'on';
    const ffmpegOk = S.system?.ffmpeg?.available !== false;
    return [
      { id: 'cam', ok: camOk, level: 'warn', label: 'Câmera do host', detail: camOk ? 'Imagem chegando.' : 'Abra a câmera antes de entrar no ar.', action: 'cam', actionLabel: camOk ? '' : 'Abrir câmeras' },
      { id: 'mic', ok: micOk, level: 'warn', label: 'Microfone do host', detail: micOk ? 'Microfone aberto.' : 'O microfone está fechado ou sem sinal.', action: 'audio', actionLabel: micOk ? '' : 'Abrir áudio' },
      { id: 'audio', ok: audioOk, level: 'warn', label: 'Mixer / master', detail: audioOk ? 'Master audível.' : 'O master está mudo ou no zero.', action: 'audio', actionLabel: audioOk ? '' : 'Abrir mixer' },
      { id: 'guests', ok: online > 0 || guests.length === 0, level: 'warn', label: 'Convidados', detail: guests.length ? `${online}/${guests.length} conectado(s).` : 'Nenhum convidado — tudo bem para uma live solo.', action: 'invite', actionLabel: guests.length ? '' : 'Convidar' },
      { id: 'dest', ok: dests.length > 0, level: 'warn', label: 'Destinos', detail: dests.length ? `${dests.length} destino(s) ligado(s).` : 'Sem destino: a live seria só gravação local.', action: 'dest', actionLabel: dests.length ? '' : 'Configurar' },
      { id: 'net', ok: tunnelOn || guests.length === 0, level: 'warn', label: 'Conexão dos convidados', detail: tunnelOn ? 'Túnel público ativo.' : guests.length ? 'Túnel desligado; convidados só pela rede local.' : 'Sem convidados; não é necessário agora.', action: 'net', actionLabel: tunnelOn || guests.length === 0 ? '' : 'Ver conexão' },
      { id: 'stage', ok: stageOk, level: 'warn', label: 'Cena / palco', detail: stageOk ? 'Há conteúdo no programa.' : 'O palco está vazio; coloque alguém ou uma mídia.', action: 'stage', actionLabel: stageOk ? '' : 'Abrir mídia' },
      { id: 'ffmpeg', ok: ffmpegOk, level: 'bad', label: 'Motor de transmissão', detail: ffmpegOk ? 'FFmpeg disponível.' : 'FFmpeg não foi encontrado; a transmissão não vai iniciar.', action: 'system', actionLabel: ffmpegOk ? '' : 'Ver ajustes' },
    ];
  }

  function readinessSummary() {
    const checks = readinessChecks();
    return { checks, ok: checks.filter((c) => c.ok).length, total: checks.length, bad: checks.find((c) => !c.ok && c.level === 'bad') };
  }

  let readyOpen = false;

  function updateReadyChip() {
    const btn = $('#btn-ready');
    const score = $('#ready-score');
    if (!btn || !score) return;
    const s = readinessSummary();
    // O chip é um convite, não um alerta. O detalhe fica no painel do canto.
    score.textContent = '';
    const lbl = btn.querySelector('.ready-lbl');
    if (lbl) lbl.textContent = s.bad ? 'Revisar' : 'Pronto';
    btn.classList.toggle('warn', !s.bad && s.ok < s.total);
    btn.classList.toggle('bad', !!s.bad);
    const pending = s.checks.filter((c) => !c.ok);
    btn.title = pending.length ? `Prontidão: ${pending.map((c) => c.label).join(' · ')}` : 'Tudo pronto para ir ao vivo';
    btn.setAttribute('aria-label', `Prontidão ${s.ok} de ${s.total}. ${pending.length ? pending.map((c) => c.label).join(', ') : 'Tudo pronto'}`);
  }

  function readinessAction(act) {
    const actions = {
      cam: () => $('#btn-cameras')?.click(),
      audio: () => openSideTab('audio'),
      invite: () => $('#c-invite')?.click(),
      dest: () => openSideTab('output'),
      net: () => toast('Abra Painel → Conexão para conferir o túnel e o TURN.', 'info'),
      stage: () => openSideTab('media'),
      system: () => openSideTab('devices'),
    };
    actions[act]?.();
  }

  function ensureReadyPop() {
    let pop = $('#ready-pop');
    if (pop) return pop;
    pop = document.createElement('div');
    pop.id = 'ready-pop';
    pop.className = 'ready-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Prontidão para ir ao vivo');
    pop.tabIndex = -1;
    pop.hidden = true;
    document.body.append(pop);
    pop.addEventListener('click', (e) => {
      if (e.target.closest('[data-ready-close]')) return setReadyPop(false);
      const act = e.target.closest('[data-ready-act]');
      if (act) {
        const id = act.dataset.readyAct;
        setReadyPop(false);
        setTimeout(() => readinessAction(id), 0);
      }
      if (e.target.closest('#ready-go')) {
        setReadyPop(false);
        setTimeout(() => $('#btn-live')?.click(), 0);
      }
      if (e.target.closest('#ready-more')) {
        pop.classList.toggle('ready-all');
        const btn = $('#ready-more');
        if (btn) btn.textContent = pop.classList.contains('ready-all') ? 'Mostrar só pendências' : 'Ver todos os checks';
      }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!readyOpen) return;
      if (!pop.contains(e.target) && !e.target.closest('#btn-ready')) setReadyPop(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && readyOpen) setReadyPop(false);
    });
    addEventListener('resize', () => readyOpen && placeReadyPop());
    return pop;
  }

  function placeReadyPop() {
    const pop = $('#ready-pop');
    if (!pop) return;
    // Canto superior direito, não no meio do programa.
    pop.style.top = '64px';
    pop.style.right = innerWidth <= 480 ? '6px' : '12px';
  }

  function setReadyPop(on) {
    const pop = ensureReadyPop();
    readyOpen = !!on;
    pop.hidden = !readyOpen;
    $('#btn-ready')?.setAttribute('aria-expanded', String(readyOpen));
    if (readyOpen) {
      placeReadyPop();
      pop.focus?.({ preventScroll: true });
    }
  }

  function openReadiness() {
    const s = readinessSummary();
    const pending = s.checks.filter((c) => !c.ok);
    const state = s.bad ? 'bad' : pending.length ? 'warn' : 'ok';
    const title = s.bad ? 'Corrija antes de transmitir' : pending.length ? 'Tudo certo para começar' : 'Tudo pronto';
    const sub = s.bad
      ? 'Há um bloqueio que impede a transmissão.'
      : pending.length
        ? `${pending.length} ${pending.length === 1 ? 'ajuste opcional' : 'ajustes opcionais'} — nada impede gravar ou testar.`
        : 'Nenhum bloqueio encontrado nos checks.';
    const row = (c) => `<div class="ready-row ${c.ok ? 'ok' : c.level === 'bad' ? 'bad' : 'warn'}">
      <span class="ready-ico">${c.ok ? '✓' : c.level === 'bad' ? '!' : '•'}</span>
      <div class="ready-copy"><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></div>
      ${c.actionLabel ? `<button class="btn sm ghost" data-ready-act="${esc(c.action)}">${esc(c.actionLabel)}</button>` : ''}
    </div>`;
    const pendingRows = pending.length ? pending.map(row).join('') : `<div class="ready-clear">Tudo certo — pode ir ao vivo quando quiser.</div>`;
    const allRows = s.checks.filter((c) => c.ok).map(row).join('');
    const pop = ensureReadyPop();
    pop.innerHTML = `
      <div class="ready-pop-head">
        <div><span class="ready-pop-kicker">PRONTIDÃO</span><strong>${title}</strong><small>${sub}</small></div>
        <button class="ready-pop-x" type="button" data-ready-close aria-label="Fechar">✕</button>
      </div>
      <div class="ready-pop-status ${state}"><span class="ready-pop-dot"></span><b>${s.ok}/${s.total}</b><small>${pending.length ? 'checks ok' : 'tudo certo'}</small></div>
      <div class="ready-pop-list">${pendingRows}</div>
      ${allRows ? `<div class="ready-pop-list ready-ok-list">${allRows}</div><button class="ready-pop-more" id="ready-more" type="button">Ver todos os checks</button>` : ''}
      <div class="ready-pop-foot"><button class="btn sm" type="button" data-ready-close>Fechar</button>${S.streaming ? '' : '<button class="btn sm primary" type="button" id="ready-go">Transmitir</button>'}</div>`;
    pop.classList.remove('ready-all');
    setReadyPop(true);
  }

  // Registro único de ações do Painel de Atalhos. Também é a API usada pelo Companion:
  // qualquer ação listada aqui pode ser chamada por POST /api/v1/studios/:id/action
  // com {"tipo":"shortcut.run","id":"layout.grid"}.
  let shortcutCache = null;
  let shortcutCacheAt = 0;
  function shortcutActions() {
    const now = performance.now();
    if (shortcutCache && now - shortcutCacheAt < 700) return shortcutCache;
    const out = [];
    const add = (id, cat, label, hint, run, opts = {}) => out.push({
      id, cat, label, hint,
      key: opts.key || '',
      aliases: opts.aliases || '',
      active: !!opts.active,
      disabled: !!opts.disabled,
      continuous: !!opts.continuous,
      getValue: typeof opts.getValue === 'function' ? opts.getValue : null,
      run,
    });
    const customLayouts = (S.brand.customLayouts || []).map((c) => ({ id: c.id, label: c.label, custom: true }));
    const layouts = [...LAYOUTS.map((l) => ({ id: l.id, label: l.label })), ...customLayouts];

    add('mode.studio', 'pgm', 'Modo Estúdio', 'palco principal + cenas', () => {
      if (!switcher) return;
      switcher.setMode(false);
    }, { active: !S.switcher, aliases: 'studio palco' });
    add('mode.switcher', 'pgm', 'Modo Mesa (PGM)', 'prévia + programa (OBS/vMix)', () => {
      if (!switcher) return toast?.('Mesa de corte indisponível neste dispositivo.', 'warn');
      switcher.setMode(true);
    }, { active: !!S.switcher, aliases: 'switcher mesa corte pgm programa' });
    if (switcher) {
      add('pgm.cut', 'pgm', 'CORTE', S.switcher ? 'manda a prévia para o programa' : 'ative o Modo Mesa para usar', () => switcher.take('cut'), { key: 'Space', disabled: !S.switcher, aliases: 'cut corte seco pgm programa' });
      add('pgm.auto', 'pgm', 'AUTO', S.switcher ? 'transição suave da prévia para o programa' : 'ative o Modo Mesa para usar', () => switcher.take('mix'), { key: 'T', disabled: !S.switcher, aliases: 'auto dissolver transicao pgm' });
      add('pgm.ftb', 'pgm', S.ftb ? 'Voltar do FTB' : 'Fade to black', S.switcher ? 'escurece ou volta o programa' : 'ative o Modo Mesa para usar', () => switcher.setBlack(!S.ftb), { active: !!S.ftb, disabled: !S.switcher, aliases: 'ftb black preto tela pgm' });
    }

    const _prodScenes = Array.isArray(S.brand.scenes) && S.brand.scenes.length ? S.brand.scenes : null;
    for (let i = 0; i < 6; i++) {
      const sc = _prodScenes ? _prodScenes[i] : (S.brand.quickScenes || [])[i];
      add('scene.' + (i + 1), 'cenas', sc?.name || 'Cena ' + (i + 1), sc ? 'aplicar cena' : 'cena vazia', () => {
        if (!sc) return toast?.('Essa cena está vazia. Salve na barra de cenas.', 'warn');
        if (_prodScenes) productionScenes?.activateById?.(sc.id);
        else scenes?.apply(i);
      }, { key: 'F' + (i + 1), disabled: !sc, aliases: 'cena f' + (i + 1) });
    }
    for (let i = 0; i < 6; i++) {
      const sc = _prodScenes ? _prodScenes[i] : (S.brand.quickScenes || [])[i];
      add('scene.cut.' + (i + 1), 'cenas', 'CORTE · ' + (sc?.name || 'Cena ' + (i + 1)), 'aplicar esta cena direto no PGM', () => cutScenePgm(i), {
        disabled: !sc, aliases: 'corte cut cena pgm programa f' + (i + 1) + ' ' + (sc?.name || ''),
      });
      add('scene.preview.' + (i + 1), 'cenas', 'PVW · ' + (sc?.name || 'Cena ' + (i + 1)), 'montar esta cena na prévia', () => previewScene(i), {
        disabled: !sc, aliases: 'previa preview pvw cena ' + (i + 1) + ' ' + (sc?.name || ''),
      });
    }

    for (const l of layouts) {
      add('layout.' + l.id, 'layouts', l.label, l.custom ? 'layout personalizado' : 'layout do programa', () => setLayout(l.id), {
        active: S.layout === l.id,
        aliases: 'layout ' + l.id + (l.custom ? ' personalizado custom' : ''),
      });
    }

    const sources = [...S.sources.values()].filter((s) => s.id !== 'replay:out' && !s.derivedFrom);
    for (const s of sources) {
      const isAuto = !!s.autoFrame;
      add('source.pgm.' + s.id, 'fontes', s.label || s.id, isAuto ? 'cortar câmera automática' : 'ir direto ao programa', () => {
        if (isAuto) cutAutoSource(s.id);
        else if (S.switcher) switcher?.cutTo(s.id);
        else if (S.solo !== s.id) setSolo(s.id);
      }, { key: s.autoKey || '', active: S.solo === s.id || S.take === s.id, aliases: (s.label || '') + ' fonte camera pgm direto ' + (s.kind || '') });
      if (S.switcher) {
        add('source.preview.' + s.id, 'fontes', 'PVW · ' + (s.label || s.id), 'colocar na prévia da mesa', () => switcher.setPreview(s.id), { aliases: (s.label || '') + ' preview pvw previa ' + (s.kind || '') });
      }
    }

    for (const b of (S.banners || [])) {
      add('gc.' + b.id, 'gcs', b.title || b.id, S.activeBanner === b.id ? 'esconder GC' : 'colocar GC no ar', () => toggleBanner(b.id), {
        active: S.activeBanner === b.id,
        aliases: (b.title || '') + ' ' + (b.subtitle || '') + ' gc grafismo banner',
      });
    }
    add('gc.hideall', 'gcs', 'Esconder GC', 'tira o GC do ar', () => { if (S.activeBanner) toggleBanner(S.activeBanner); }, { active: !!S.activeBanner, aliases: 'gc grafismo esconder limpar' });

    const queue = (S.playlist.order || []).map((id) => S.sources.get(id)).filter((s) => s && s.kind === 'media');
    for (const s of queue) {
      add('playout.play.' + s.id, 'playout', s.label || s.id, 'tocar este vídeo no playout', () => playMedia(s.id), {
        active: !s.el?.paused,
        aliases: (s.label || '') + ' video playout tocar playlist',
      });
    }
    if (queue.length) {
      add('playout.start', 'playout', 'Iniciar playout', 'toca a fila do começo/selecionado', () => playlistStart(), { aliases: 'playout fila iniciar play' });
      add('playout.next', 'playout', 'Próximo do playout', 'avança a fila', () => playlistStep(playoutCurrent(), 1), { aliases: 'playout proximo next' });
      add('playout.prev', 'playout', 'Anterior do playout', 'volta a fila', () => playlistStep(playoutCurrent(), -1), { aliases: 'playout anterior prev' });
      add('playout.stop', 'playout', 'Parar mídias', 'pausa tudo que estiver tocando', () => {
        for (const s of S.sources.values()) if (s.kind === 'media') { try { s.el?.pause(); } catch { } }
        toast?.('Mídias paradas.', 'info');
      }, { aliases: 'playout parar stop pausar' });
    }
    if (music) {
      add('pad.stopAll', 'audio', 'Pad: Parar tudo', 'para todos os efeitos e overlays do Pad', () => music.stopAllPads?.(), { aliases: 'pad parar stop tudo sfx vinheta' });
      add('pad.pause', 'audio', 'Pad: Pausar / retomar', 'pausa ou retoma o efeito atual do Pad', () => music.togglePadPause?.(), { aliases: 'pad pausar retomar pause sfx' });
      add('pad.replay', 'audio', 'Pad: Repetir último', 'toca novamente o último efeito disparado', () => music.replayLastPad?.(), { aliases: 'pad repetir ultimo replay sfx' });
    }

    for (const g of TAB_GROUPS) {
      for (const [tab, label] of g.tabs) {
        if (tab === 'replay') continue; // replay tem console próprio
        add('panel.' + tab, 'paineis', 'Abrir ' + label, g.label, () => openSideTab(tab), { aliases: label + ' painel aba ' + tab });
      }
    }
    add('fullscreen.program', 'paineis', 'Tela cheia do programa', 'expande o PGM', () => document.querySelector('[data-fs="program"]')?.click(), { key: 'F', aliases: 'fullscreen tela cheia programa pgm f' });
    add('fullscreen.studio', 'paineis', 'Tela cheia do estúdio', 'expande a mesa inteira', () => document.querySelector('[data-fs="studio"]')?.click(), { key: 'Shift+F', aliases: 'fullscreen tela cheia estudio mesa' });
    add('panel.fullscreen', 'paineis', 'Painel em tela cheia', 'expande o painel lateral de mídia/GCs', () => {
      const side = $('#side');
      if (!side) return;
      const st = $('.studio');
      if (st?.classList.contains('side-closed')) $('#btn-panel')?.click();
      toggleFull(side);
    }, { aliases: 'painel tela cheia fullscreen lateral' });
    add('fullscreen.exit', 'paineis', 'Sair da tela cheia', 'volta ao painel normal', () => (document.fullscreenElement ? document.exitFullscreen?.() : document.querySelector('[data-fs="program"]')?.click()), { aliases: 'fullscreen sair exit' });

    add('live.mic', 'acoes', S.local.micOn ? 'Microfone ligado' : 'Microfone mudo', 'alternar microfone do host', () => $('#c-mic')?.click(), { active: !!S.local.micOn, aliases: 'mic microfone mudo mute audio' });
    add('live.record', 'acoes', S.recording ? 'Parar gravação' : 'Gravar programa', 'gravação local em MP4', () => { if (S.recording) stopRecord(); else openRecordModal(); }, { active: !!S.recording, aliases: 'gravar gravacao record mp4' });
    // ---- Cenas de produção (OBS): prévia, corte, dissolve, ordem, desfazer, fundo e layout ----
    add('pscene.prev', 'cenas', 'Cena anterior (Prévia)', 'seleciona a cena anterior na Prévia', () => productionScenes?.stepSceneBy?.(-1, { cut: false }), { aliases: 'cena anterior previa pvw voltar prev' });
    add('pscene.next', 'cenas', 'Próxima cena (Prévia)', 'seleciona a próxima cena na Prévia', () => productionScenes?.stepSceneBy?.(1, { cut: false }), { aliases: 'cena proxima previa pvw avancar next' });
    add('pscene.cut.prev', 'cenas', 'Cortar cena anterior', 'coloca a cena anterior direto no ar (PGM)', () => productionScenes?.stepSceneBy?.(-1, { cut: true }), { aliases: 'cena cortar anterior pgm prev' });
    add('pscene.cut.next', 'cenas', 'Cortar próxima cena', 'coloca a próxima cena direto no ar (PGM)', () => productionScenes?.stepSceneBy?.(1, { cut: true }), { aliases: 'cena cortar proxima pgm next' });
    add('pscene.undo', 'cenas', 'Desfazer edição da cena', 'reverte o último ajuste da cena selecionada', () => { const sc = productionScenes?.selectedScene?.(); if (sc) productionScenes?.undoScene?.(sc); }, { aliases: 'cena desfazer undo reverter' });
    add('pscene.duplicate', 'cenas', 'Duplicar cena atual', 'cria uma cópia da cena selecionada', () => { const sc = productionScenes?.selectedScene?.(); if (sc) productionScenes?.duplicate?.(sc); }, { aliases: 'cena duplicar copiar clone' });
    const prodPls = window.__castdeck?.scenePlaylists?.listPlaylists?.() || [];
    for (const pl of prodPls) {
      const spl = window.__castdeck?.scenePlaylists;
      add('playlist.toggle.' + pl.id, 'playout', pl.label + ' · Tocar/Pausar', 'inicia ou pausa a playlist', () => spl?.togglePlay?.(pl.id), { active: !pl.el?.paused, aliases: 'playlist tocar pausar play pause ' + pl.label });
      add('playlist.prev.' + pl.id, 'playout', pl.label + ' · Vídeo anterior', 'volta ao vídeo anterior da playlist', () => spl?.step?.(pl.id, -1), { aliases: 'playlist anterior prev voltar ' + pl.label });
      add('playlist.next.' + pl.id, 'playout', pl.label + ' · Próximo vídeo', 'avança para o próximo vídeo da playlist', () => spl?.step?.(pl.id, 1), { aliases: 'playlist proximo next avancar ' + pl.label });
      add('playlist.restart.' + pl.id, 'playout', pl.label + ' · Reiniciar', 'volta ao primeiro vídeo da playlist', () => spl?.restart?.(pl.id), { aliases: 'playlist reiniciar restart inicio ' + pl.label });
      add('playlist.open.' + pl.id, 'playout', pl.label + ' · Abrir painel', 'abre o painel flutuante da playlist', () => spl?.openManager?.(pl.id), { aliases: 'playlist abrir painel lista ' + pl.label });
    }
    const prodScenes = productionScenes?.list?.() || [];
    prodScenes.forEach((sc, i) => {
      const n = i + 1;
      add('pscene.preview.' + sc.id, 'cenas', 'Prévia · ' + sc.name, 'enviar cena para Prévia', () => productionScenes?.apply?.(sc, { preview: true }), {
        key: n <= 9 ? 'Alt+' + n : '',
        active: S.previewSceneId === sc.id && S.pvwMode === 'scene',
        aliases: 'cena previa preview pvw ' + sc.name,
      });
      add('pscene.cut.' + sc.id, 'cenas', 'Cortar · ' + sc.name, 'colocar cena no ar (PGM)', () => productionScenes?.cutScene?.(sc), {
        key: n <= 9 ? 'Alt+Shift+' + n : '',
        active: S.programSceneId === sc.id && S.take === null,
        aliases: 'cena cortar cut pgm programa no ar ' + sc.name,
      });
      add('pscene.auto.' + sc.id, 'cenas', 'AUTO · ' + sc.name, 'dissolve suave para esta cena', () => productionScenes?.autoScene?.(sc), {
        aliases: 'cena auto dissolver transicao ' + sc.name,
      });
      add('pscene.mute.' + sc.id, 'cenas', 'Mudo · ' + sc.name, 'mutar/desmutar áudio desta cena', () => productionScenes?.toggleSceneMute?.(sc), {
        active: !!sc.muted,
        aliases: 'cena mudo mute audio silencio ' + sc.name,
      });
      for (let li = 0; li < (sc.stage || []).length; li++) {
        const it = sc.stage[li];
        if (!it?.uid) continue;
        const lbl = productionScenes?.itemLabel?.(it) || it.label || it.id;
        add('pscene.layer.eye.' + sc.id + '.' + it.uid, 'fontes', 'Olho · ' + sc.name + ' / ' + lbl, 'mostrar/ocultar esta camada na cena', () => {
          const curIdx = (sc.stage || []).findIndex((x) => x?.uid === it.uid);
          if (curIdx >= 0) productionScenes?.toggleItemHidden?.(sc, curIdx);
        }, {
          active: !it.hidden,
          aliases: 'camada olho mostrar ocultar esconder ' + sc.name + ' ' + lbl,
        });
      }
    });
    // ---- Overlays rápidos (widgets, DSK, legenda, limpar ar) ----
    if (widgets) {
      for (const [wid, wlbl] of [['clock', 'Relógio'], ['weather', 'Clima'], ['forecast', '3 dias']]) {
        add('overlay.wg.' + wid, 'gcs', 'Widget · ' + wlbl, 'mostrar/esconder no PGM', () => { widgets.deckToggle?.(wid); productionScenes?.refreshGfx?.(); }, {
          aliases: 'widget overlay ' + wlbl + ' ' + wid,
        });
      }
    }
    if (dsk) {
      for (const di of [0, 1]) {
        add('overlay.dsk.' + di, 'gcs', 'DSK ' + (di + 1), 'alternar camada DSK ' + (di + 1), () => { dsk.toggle?.(di); productionScenes?.refreshGfx?.(); }, {
          active: !!dsk.isOn?.(di),
          aliases: 'dsk ' + (di + 1) + ' overlay camada',
        });
      }
    }
    if (captions) {
      add('overlay.cc', 'gcs', 'Legenda na tela', 'mostrar/esconder legenda no PGM', () => { captions.toggleShow?.(); productionScenes?.refreshGfx?.(); }, {
        active: !!captions.isShow?.(),
        aliases: 'legenda caption cc overlay',
      });
    }
    if (castAr) {
      add('ar.open', 'gcs', 'Cast AR (Janela separada)', 'abrir estúdio AR em janela separada', () => castAr.open?.(), { aliases: 'ar cast ar janela realidade aumentada tracking esportes 3d logo gramado placar' });
      add('ar.tab', 'paineis', 'Abrir aba AR (Realidade Aumentada)', 'painel lateral de controle rápido AR', () => openSideTab('ar'), { aliases: 'aba ar painel realidade aumentada' });
      add('ar.air', 'gcs', 'Cast AR · Mostrar / Ocultar', 'colocar ou tirar gráficos AR do ar', () => { castAr.toggleAir?.(); productionScenes?.refreshGfx?.(); }, {
        active: !!castAr.isAir?.(),
        aliases: 'ar mostrar ocultar ar no ar',
      });
      add('ar.src.comp', 'fontes', 'Cast AR · Fonte Composta', 'adicionar saída AR composta às fontes', () => castAr.addOutputSource?.('composite'), { aliases: 'ar fonte composta pgm' });
      add('ar.src.alpha', 'fontes', 'Cast AR · Overlay Alpha', 'adicionar overlay AR transparente às fontes', () => castAr.addOutputSource?.('overlay'), { aliases: 'ar overlay alpha transparente' });
    }
    add('overlay.clear', 'gcs', 'Limpar ar (overlays)', 'tira todos os GCs, letreiro, DSK e widgets do ar (sem pausar vídeos)', () => {
      clearAllGcsAndOverlays();
    }, { aliases: 'limpar ar overlays gc widgets tela' });
    const selSc = productionScenes?.selectedScene?.();
    if (selSc) {
      add('pscene.undo', 'cenas', 'Desfazer alteração na cena', 'volta posição/corte/camadas', () => productionScenes?.undoScene?.(selSc), { key: 'Ctrl+Z', aliases: 'desfazer undo voltar cena' });
      add('pscene.move.prev', 'cenas', 'Mover cena para cima/esquerda', 'reordenar cena selecionada', () => productionScenes?.moveScene?.(selSc, -1), { aliases: 'mover reordenar cena cima esquerda' });
      add('pscene.move.next', 'cenas', 'Mover cena para baixo/direita', 'reordenar cena selecionada', () => productionScenes?.moveScene?.(selSc, 1), { aliases: 'mover reordenar cena baixo direita' });
      add('pscene.bg', 'cenas', 'Fundo da cena', 'escolher imagem ou cor de fundo', () => productionScenes?.openSceneBgPicker?.(selSc), { aliases: 'fundo background imagem cor cena' });
      add('pscene.layout', 'cenas', 'Construtor de layout da cena', 'editor amplo de camadas', () => productionScenes?.editComposition?.(selSc), { aliases: 'layout compositor camadas editar cena' });
      add('pscene.dup', 'cenas', 'Duplicar cena selecionada', 'cria uma cópia da cena', () => productionScenes?.duplicate?.(selSc), { aliases: 'duplicar copiar cena' });
      add('pscene.clear', 'cenas', 'Limpar fontes da cena', 'remove todas as camadas da cena', () => productionScenes?.clearSceneSources?.(selSc), { aliases: 'limpar esvaziar remover fontes cena' });
    }

    // ---- Transformação e camadas da fonte selecionada na cena ----
    const selSlot = productionScenes?.getSelectedSlot?.() || { sceneId: null, idx: -1 };
    const slotSc = selSlot.sceneId ? prodScenes.find((x) => x.id === selSlot.sceneId) : selSc;
    const slotIdx = selSlot.idx >= 0 && slotSc?.stage?.[selSlot.idx] ? selSlot.idx : -1;
    const hasSlot = !!(slotSc && slotIdx >= 0);
    const xfRun = (op) => () => { if (hasSlot) productionScenes?.transformItem?.(slotSc, slotIdx, op); };
    add('xf.fit', 'transform', 'Ajustar fonte à tela', 'escala para caber no canvas', xfRun('fit'), { disabled: !hasSlot, aliases: 'transformar ajustar fit tela' });
    add('xf.fill', 'transform', 'Preencher tela (100%)', 'cobre o canvas inteiro', xfRun('fill'), { disabled: !hasSlot, aliases: 'transformar preencher fill cheia 100' });
    add('xf.center', 'transform', 'Centralizar fonte na tela', 'alinha centro H e V', xfRun('center'), { disabled: !hasSlot, aliases: 'transformar centralizar centro alinhar' });
    add('xf.centerH', 'transform', 'Centralizar horizontal', 'alinha no meio na horizontal', xfRun('centerH'), { disabled: !hasSlot, aliases: 'transformar centralizar horizontal' });
    add('xf.centerV', 'transform', 'Centralizar vertical', 'alinha no meio na vertical', xfRun('centerV'), { disabled: !hasSlot, aliases: 'transformar centralizar vertical' });
    add('xf.clearCrop', 'transform', 'Limpar corte (Alt)', 'remove o recorte da fonte selecionada', xfRun('clearCrop'), { disabled: !hasSlot, aliases: 'transformar limpar corte crop alt reset' });
    add('xf.reset', 'transform', 'Redefinir transformação', 'volta posição, tamanho e corte', xfRun('reset'), { disabled: !hasSlot, aliases: 'transformar reset redefinir padrao' });
    add('xf.copy', 'transform', 'Copiar transformação', 'copia posição/tamanho/corte', xfRun('copy'), { disabled: !hasSlot, aliases: 'transformar copiar copy' });
    add('xf.paste', 'transform', 'Colar transformação', 'aplica transformação copiada', xfRun('paste'), { disabled: !hasSlot, aliases: 'transformar colar paste' });
    add('xf.lock', 'transform', 'Travar / destravar fonte', 'cadeado contra arrasto acidental', () => { if (hasSlot) productionScenes?.toggleItemLocked?.(slotSc, slotIdx); }, { disabled: !hasSlot, aliases: 'travar destravar cadeado lock fonte' });
    add('xf.eye', 'transform', 'Mostrar / ocultar fonte', 'alterna olho da camada na cena', () => { if (hasSlot) productionScenes?.toggleItemHidden?.(slotSc, slotIdx); }, { disabled: !hasSlot, aliases: 'mostrar ocultar olho esconder visivel fonte' });
    add('xf.front', 'transform', 'Trazer fonte para o topo', 'maior prioridade de camada', () => { if (hasSlot) productionScenes?.moveSourceExtreme?.(slotSc, slotIdx, true); }, { disabled: !hasSlot, aliases: 'ordem camada topo frente cima' });
    add('xf.back', 'transform', 'Enviar fonte para o fundo', 'menor prioridade de camada', () => { if (hasSlot) productionScenes?.moveSourceExtreme?.(slotSc, slotIdx, false); }, { disabled: !hasSlot, aliases: 'ordem camada fundo tras baixo' });
    add('xf.up', 'transform', 'Subir 1 camada', 'trazer fonte para frente', () => { if (hasSlot) { productionScenes?.pushUndo?.(slotSc); productionScenes?.moveSource?.(slotSc, slotIdx, 1); } }, { disabled: !hasSlot, aliases: 'ordem camada subir frente' });
    add('xf.down', 'transform', 'Descer 1 camada', 'enviar fonte para trás', () => { if (hasSlot) { productionScenes?.pushUndo?.(slotSc); productionScenes?.moveSource?.(slotSc, slotIdx, -1); } }, { disabled: !hasSlot, aliases: 'ordem camada descer tras' });
    add('xf.fullscreen', 'transform', 'Tela cheia da fonte (cena)', 'alterna tela cheia da camada', () => { if (hasSlot) productionScenes?.toggleFullscreenItem?.(slotSc, slotIdx); }, { disabled: !hasSlot, key: '2× clique', aliases: 'tela cheia fullscreen fonte camada' });
    add('xf.dup', 'transform', 'Duplicar fonte na cena', 'cria cópia independente na cena', () => { if (hasSlot) { productionScenes?.pushUndo?.(slotSc); productionScenes?.duplicateSource?.(slotSc, slotIdx); } }, { disabled: !hasSlot, aliases: 'duplicar copiar fonte camada cena' });
    add('xf.remove', 'transform', 'Remover fonte da cena', 'tira a camada selecionada da cena', () => { if (hasSlot) { productionScenes?.pushUndo?.(slotSc); productionScenes?.removeSourceAt?.(slotSc, slotIdx); } }, { disabled: !hasSlot, aliases: 'remover apagar excluir fonte camada cena' });

    // ---- Áudio / Mixer (faders contínuos MIDI CC 0–127 + botões de mudo/PGM/monitor/solo) ----
    const audioLabelFor = (id) => {
      if (id === 'host:mic') return S.local?.name || 'Microfone (Host)';
      if (id === 'music:ambient') return 'Trilha sonora';
      if (id === 'pad:sfx') return 'Pad / Efeitos';
      const aux = (S.local?.audioSources || []).find((a) => a.id === id);
      if (aux?.name) return aux.name;
      if (id === 'dsk:1') return 'DSK 1 (página)';
      if (id === 'dsk:2') return 'DSK 2 (página)';
      const srcId = id.endsWith(':audio') ? id.slice(0, -6) : id;
      const src = S.sources.get(srcId);
      return src?.label || src?.name || id;
    };
    const normVol = (meta) => Math.max(0, Math.min(1, Number(meta?.norm ?? meta?.value ?? 0)));
    if (mixer) {
      add('audio.master.vol', 'audio', 'Volume Master', 'fader contínuo do programa (CC 0–127)', (meta) => {
        if (meta && meta.continuous) mixer.setMaster(normVol(meta));
      }, { continuous: true, getValue: () => Math.max(0, Math.min(1, Number(mixer.master ?? 1))), aliases: 'audio volume master fader programa som' });
      add('audio.master.mute', 'audio', mixer.masterMuted ? 'Desmutar Master' : 'Mutar Master', 'liga/desliga o áudio do programa', () => mixer.setMasterMuted(!mixer.masterMuted), {
        active: !!mixer.masterMuted, aliases: 'audio mudo mute master programa silencio',
      });
      add('audio.dim', 'audio', mixer.dim ? 'Desativar DIM' : 'DIM (abaixar áudio)', 'reduz temporariamente o volume do master', () => mixer.setDim(!mixer.dim), {
        active: !!mixer.dim, aliases: 'audio dim abaixar reduzir volume master',
      });
      add('audio.monitor.vol', 'audio', 'Volume Monitor / Fone', 'fader contínuo do fone do operador (CC 0–127)', (meta) => {
        if (meta && meta.continuous) mixer.setMonitorVolume(normVol(meta));
      }, { continuous: true, getValue: () => Math.max(0, Math.min(1, Number(mixer.monitorVol ?? 1))), aliases: 'audio volume monitor fone retorno headphone' });
      add('audio.monitor.listen', 'audio', mixer.listenProgram ? 'Ouvir Retorno' : 'Ouvir PGM no fone', 'alterna monitoração entre PGM e retorno', () => mixer.setListenProgram(!mixer.listenProgram), {
        active: !!mixer.listenProgram, aliases: 'audio monitor fone pgm retorno',
      });
      if (music) {
        add('audio.music.vol', 'audio', 'Volume · Trilha sonora', 'fader contínuo da trilha (CC 0–127)', (meta) => {
          if (meta && meta.continuous) music.setVolume?.(normVol(meta));
        }, { continuous: true, getValue: () => Math.max(0, Math.min(1, Number(music.volume ?? 0.5))), aliases: 'audio volume trilha musica bgm fader' });
        add('audio.music.mute', 'audio', music.muted ? 'Desmutar Trilha' : 'Mutar Trilha', 'liga/desliga o áudio da trilha sonora', () => music.setMuted?.(!music.muted), {
          active: !!music.muted, aliases: 'audio mudo mute trilha musica bgm',
        });
        const padSnap = music.getPadSnapshot?.();
        add('audio.pad.vol', 'audio', 'Volume · Pad de efeitos', 'fader contínuo do pad/vinhetas (CC 0–127)', (meta) => {
          if (meta && meta.continuous) music.setPadVolume?.(normVol(meta));
        }, { continuous: true, getValue: () => Math.max(0, Math.min(1, Number(padSnap?.volume ?? 1))), aliases: 'audio volume pad sfx vinheta efeitos fader' });
        add('audio.pad.mute', 'audio', padSnap?.muted ? 'Desmutar Pad' : 'Mutar Pad', 'liga/desliga o áudio do pad de efeitos', () => music.setPadMuted?.(!padSnap?.muted), {
          active: !!padSnap?.muted, aliases: 'audio mudo mute pad sfx vinheta',
        });
      }
      for (const [id, ch] of mixer.sources) {
        const lbl = audioLabelFor(id);
        if (id !== 'music:ambient' && id !== 'pad:sfx') {
          add('audio.ch.vol.' + id, 'audio', 'Volume · ' + lbl, 'fader contínuo do canal (CC 0–127)', (meta) => {
            if (meta && meta.continuous) mixer.setVolume(id, normVol(meta));
          }, { continuous: true, getValue: () => Math.max(0, Math.min(1, Number(mixer.sources.get(id)?.volume ?? 1))), aliases: 'audio volume fader canal ' + lbl + ' ' + id });
          add('audio.ch.mute.' + id, 'audio', 'Mudo · ' + lbl, ch.muted ? 'canal mutado — clique/pressione para abrir' : 'mutar canal no mixer', () => {
            const cur = mixer.sources.get(id);
            if (cur) mixer.setMuted(id, !cur.muted);
          }, { active: !!ch.muted, aliases: 'audio mudo mute canal ' + lbl + ' ' + id });
        }
        add('audio.ch.pgm.' + id, 'audio', 'PGM · ' + lbl, 'enviar/tirar canal do programa', () => {
          const cur = mixer.sources.get(id);
          if (!cur) return;
          const on = (cur.pgmGain?.gain?.value ?? 0) > 0.01;
          mixer.setProgram(id, !on, { save: true });
        }, { active: (ch.pgmGain?.gain?.value ?? 0) > 0.01, aliases: 'audio pgm programa canal ' + lbl + ' ' + id });
        add('audio.ch.mon.' + id, 'audio', 'Monitor · ' + lbl, 'enviar/tirar canal do fone', () => {
          const cur = mixer.sources.get(id);
          if (!cur) return;
          const on = (cur.monGain?.gain?.value ?? 0) > 0.01;
          mixer.setMonitor(id, !on, { save: true });
        }, { active: (ch.monGain?.gain?.value ?? 0) > 0.01, aliases: 'audio monitor fone canal ' + lbl + ' ' + id });
        add('audio.ch.solo.' + id, 'audio', 'Solo (PFL) · ' + lbl, 'ouvir somente este canal no fone', () => mixer.toggleSolo(id), {
          active: !!ch.solo, aliases: 'audio solo pfl fone canal ' + lbl + ' ' + id,
        });
        if (id !== 'music:ambient' && id !== 'pad:sfx' && typeof mixer.ccOf === 'function') {
          add('audio.ch.cc.' + id, 'audio', 'Legenda (CC) · ' + lbl, 'enviar/tirar canal da legenda', () => mixer.setCc?.(id, !mixer.ccOf(id)), {
            active: !!mixer.ccOf(id), aliases: 'audio cc legenda canal ' + lbl + ' ' + id,
          });
        }
        if (typeof mixer.ifbState === 'function') {
          add('audio.ch.ifb.' + id, 'audio', 'IFB · ' + lbl, 'enviar/mutar canal no IFB', () => {
            const st = mixer.ifbState(id);
            if (!st?.available) { toast?.('IFB sem destino ativo. Ligue o IFB no Intercom e conecte uma câmera.', 'warn'); return; }
            if (st.active) { if (st.manual) mixer.setIfbSend?.(id, false); else mixer.setIfbMute?.(id, true); }
            else { mixer.setIfbMute?.(id, false); mixer.setIfbSend?.(id, !st.inProgram); }
          }, { active: !!mixer.ifbState(id)?.active, aliases: 'audio ifb intercom canal ' + lbl + ' ' + id });
        }
        if (Array.isArray(AUDIO_BUS_IDS)) {
          for (const b of AUDIO_BUS_IDS) {
            add('audio.ch.send.' + id + '.' + b, 'audio', 'Bus ' + b + ' · ' + lbl, 'enviar/tirar canal do bus ' + b, () => {
              if (!mixer.sources.get(id)) return;
              mixer.setSend?.(id, b, !mixer.getSend?.(id, b));
            }, { active: !!mixer.getSend?.(id, b), aliases: 'audio bus send ' + b + ' ' + lbl + ' ' + id });
          }
        }
      }
      if (S.brand?.audioAdvanced && Array.isArray(AUDIO_BUS_IDS)) {
        for (const b of AUDIO_BUS_IDS) {
          const bus = mixer.getBus?.(b);
          if (!bus) continue;
          add('audio.bus.vol.' + b, 'audio', 'Volume · Bus ' + b, 'fader contínuo do bus auxiliar (CC 0–127)', (meta) => {
            if (meta && meta.continuous) mixer.setBusLevel(b, normVol(meta));
          }, { continuous: true, getValue: () => Math.max(0, Math.min(1, Number(mixer.getBus?.(b)?.level ?? 1))), aliases: 'audio volume bus auxiliar ' + b });
          add('audio.bus.mute.' + b, 'audio', 'Mudo · Bus ' + b, 'mutar/desmutar bus auxiliar', () => {
            const cur = mixer.getBus?.(b);
            if (cur) mixer.setBusMute(b, !cur.mute);
          }, { active: !!bus.mute, aliases: 'audio mudo mute bus auxiliar ' + b });
        }
      }
    }

    // ---- MIDI global ----
    add('midi.open', 'midi', 'Configurar controle MIDI', 'mapear pads, botões e faders MIDI', () => midiCtrl?.open?.(), { aliases: 'midi controlador usb pad botao fader knob aprender learn' });

    add('live.stream', 'acoes', S.streaming ? 'Parar transmissão' : 'Transmitir ao vivo', 'abre destinos se necessário', () => { if (S.streaming) stopLive(); else openGoLive(); }, { active: !!S.streaming, aliases: 'live transmissao stream ao vivo' });
    shortcutCache = out;
    shortcutCacheAt = now;
    return out;
  }

  function runShortcut(id, meta) {
    const acao = shortcutActions().find((a) => a.id === String(id));
    if (!acao) { if (!meta?.continuous) toast?.('Atalho não encontrado: ' + id, 'warn'); return false; }
    if (acao.disabled) { if (!meta?.continuous) toast?.('Atalho indisponível agora.', 'warn'); return false; }
    try { acao.run(meta); if (!meta?.continuous) shortcutCacheAt = 0; return true; } catch (e) { console.warn('[shortcut]', e); if (!meta?.continuous) toast?.('Falha ao executar atalho: ' + (e?.message || e), 'err'); return false; }
  }

  // Ações determinísticas usadas pela API: garantem o modo PGM antes de cortar.
  function ensurePgmMode() {
    if (!switcher) return false;
    if (!S.switcher) switcher.setMode(true);
    return !!S.switcher;
  }

  function cutScenePgm(index) {
    const i = Number(index);
    const prod = Array.isArray(S.brand.scenes) && S.brand.scenes.length ? S.brand.scenes : null;
    const sc = prod ? prod[i] : (S.brand.quickScenes || [])[i];
    if (!sc || !Number.isInteger(i)) { toast?.('Cena não encontrada.', 'warn'); return false; }
    if (!ensurePgmMode()) { toast?.('Mesa de corte indisponível neste dispositivo.', 'warn'); return false; }
    if (prod) productionScenes?.activateById?.(sc.id, { cut: true });
    else scenes?.apply(i, { cut: true });
    return true;
  }

  function previewScene(index) {
    const i = Number(index);
    const prod = Array.isArray(S.brand.scenes) && S.brand.scenes.length ? S.brand.scenes : null;
    const sc = prod ? prod[i] : (S.brand.quickScenes || [])[i];
    if (!sc || !Number.isInteger(i)) { toast?.('Cena não encontrada.', 'warn'); return false; }
    if (switcher && !S.switcher) switcher.setMode(true);
    if (prod) productionScenes?.apply?.(sc, { preview: true });
    else scenes?.apply(i);
    return true;
  }

  function cutSourcePgm(id) {
    const key = String(id || '');
    if (!key || !S.sources.has(key)) { toast?.('Fonte não encontrada.', 'warn'); return false; }
    if (!ensurePgmMode()) { toast?.('Mesa de corte indisponível neste dispositivo.', 'warn'); return false; }
    switcher?.cutTo(key);
    return true;
  }

  function previewSource(id) {
    const key = String(id || '');
    if (!key || !S.sources.has(key)) { toast?.('Fonte não encontrada.', 'warn'); return false; }
    if (switcher && !S.switcher) switcher.setMode(true);
    switcher?.setPreview(key);
    return true;
  }

  function setStudioMode(mode) {
    if (!switcher) return false;
    const pgm = ['pgm', 'mesa', 'switcher', 'programa'].includes(String(mode || '').toLowerCase());
    switcher.setMode(pgm);
    return true;
  }

  function setGc(id, on) {
    const key = String(id || '');
    const b = (S.banners || []).find((x) => x.id === key);
    if (!b) return false;
    if (!!on === (S.activeBanner === key)) return true;
    toggleBanner(key);
    return true;
  }

  function apiState() {
    const sources = [...S.sources.values()].filter((x) => !x.derivedFrom).map((x) => {
      const ifb = mixer?.ifbState?.(x.id) || null;
      const vw = Number(x.el?.videoWidth || x.el?.naturalWidth || 0);
      const vh = Number(x.el?.videoHeight || x.el?.naturalHeight || 0);
      return {
        id: x.id,
        label: x.label || x.id,
        kind: x.kind || '',
        width: vw || null,
        height: vh || null,
        portrait: x.kind === 'camera' && isPortraitVideo(vw, vh),
        onStage: (S.stage || []).includes(x.id),
        onAir: S.take === x.id || S.solo === x.id,
        audio: {
          volume: x.id && mixer?.sources?.has(x.id) ? Number(mixer.sources.get(x.id).volume) : null,
          muted: x.id && mixer?.sources?.has(x.id) ? !!mixer.sources.get(x.id).muted : null,
          program: mixer?.isInProgram ? !!mixer.isInProgram(x.id) : null,
          monitor: mixer?.isMonitored ? !!mixer.isMonitored(x.id) : null,
          solo: !!mixer?.sources?.get?.(x.id)?.solo,
          cc: mixer?.ccOf ? !!mixer.ccOf(x.id) : null,
          ifb,
        },
      };
    });
    const channels = [...(mixer?.sources?.values?.() || [])].map((s) => ({
      id: s.id,
      label: s.id,
      kind: s.kind || '',
      volume: Number(s.volume ?? 1),
      muted: !!s.muted,
      program: mixer?.isInProgram ? !!mixer.isInProgram(s.id) : false,
      monitor: mixer?.isMonitored ? !!mixer.isMonitored(s.id) : false,
      solo: !!s.solo,
      cc: mixer?.ccOf ? !!mixer.ccOf(s.id) : false,
      ifb: mixer?.ifbState?.(s.id) || null,
    }));
    const media = [...S.sources.values()].filter((x) => x.kind === 'media').map((x) => {
      const el = x.el;
      return {
        id: x.id,
        label: x.label || x.id,
        isPlaylist: !!x.isPlaylist,
        onStage: (S.stage || []).includes(x.id),
        onAir: S.take === x.id || S.solo === x.id,
        playing: !!el && !el.paused && !el.ended,
        paused: !!el?.paused,
        currentTime: Number(el?.currentTime) || 0,
        duration: Number.isFinite(el?.duration) ? Number(el.duration) : 0,
        loop: !!el?.loop,
      };
    });
    const tocando = media.find((m) => m.playing || m.onAir)?.id || null;
    const audio = {
      master: Number(mixer?.master ?? 1),
      masterMuted: !!mixer?.masterMuted,
      dim: !!mixer?.dim,
      safeMuted: !!mixer?.safeMuted,
      captionOn: !!mixer?.captionOn,
      monitorVolume: Number(mixer?.monitorVolume ?? 1),
      buses: (mixer?.busList?.() || []).map((b) => ({ id: b.id, level: Number(b.level ?? 1), mute: !!b.mute })),
      ifb: mixer?.ifbSummary?.() || { destinations: 0, level: 0, manual: 0, available: false },
      channels,
    };
    const padSnap = music?.getPadSnapshot?.();
    const pad = padSnap ? {
      volume: Number(padSnap.volume ?? 1),
      muted: !!padSnap.muted,
      monitor: !!padSnap.monitor,
      overlap: !!padSnap.overlap,
      ducking: !!padSnap.ducking,
      grouped: !!padSnap.grouped,
      category: padSnap.category || 'all',
      search: padSnap.search || '',
      playingCount: Number(padSnap.playingCount || 0),
      nowPlaying: padSnap.nowPlaying || null,
      lastSampleId: padSnap.lastSampleId || '',
      lastSampleName: padSnap.lastSampleName || '',
      activeSamples: Object.keys(padSnap.activeSamples || {}),
      groups: (padSnap.groups || []).map((g) => ({ id: g.id, name: g.name, icon: g.icon, color: g.color })),
      samples: (padSnap.samples || []).map((s) => ({ id: s.id, name: s.name, category: s.category, color: s.color, fav: !!s.fav, builtin: !!s.builtin, duration: Number(s.duration) || 0, kind: s.kind || 'audio', overlayMode: s.overlayMode || 'once' })),
      ambient: padSnap.ambient || null,
    } : null;
    return {
      atualizadoEm: new Date().toISOString(),
      modo: S.switcher ? 'pgm' : 'estudio',
      switcher: !!S.switcher,
      take: S.take || null,
      preview: S.pvw || null,
      solo: S.solo || null,
      layout: S.layout || null,
      palco: [...(S.stage || [])],
      ftb: !!S.ftb,
      gc: S.activeBanner || null,
      gcs: (S.banners || []).map((b) => ({ id: b.id, label: b.label || b.name || b.id, active: S.activeBanner === b.id })),
      gravando: !!S.recording,
      transmitindo: !!S.streaming,
      microfone: !!S.local?.micOn,
      cenas: ((Array.isArray(S.brand.scenes) && S.brand.scenes.length ? S.brand.scenes : (S.brand.quickScenes || []))).map((sc, i) => sc ? { index: i + 1, id: 'scene.' + (i + 1), sceneId: sc.id || null, nome: sc.name, layout: sc.layout } : null).filter(Boolean),
      layouts: [...LAYOUTS.map((l) => ({ id: l.id, nome: l.label })), ...((S.brand.customLayouts || []).map((l) => ({ id: l.id, nome: l.label, custom: true })))],
      fontes: sources,
      audio,
      midia: media,
      tocando,
      legenda: {
        engine: !!S.brand.cc?.engine,
        show: S.brand.cc?.show !== false,
        ccOn: !!mixer?.captionOn,
      },
      ifb: mixer?.ifbSummary?.() || { destinations: 0, level: 0, manual: 0, available: false },
      pad,
      intercom: { talk: [...(mixer?.intercomOutputs?.keys?.() || [])] },
      replay: { buffer: !!replayEngine?.isBufferActive?.(), onAir: !!replayEngine?.isPlayoutOnAir?.() },
      vertical: { ativo: !!S.vlive, gravando: !!S.vlive?.record, destinos: S.vlive?.destinationIds || [] },
      status: S.status ? { isStreaming: !!S.status.isStreaming, isRecording: !!S.status.isRecording, outputs: S.status.outputs || [] } : null,
      destinos: (S.destinations || []).map((d) => ({ id: d.id, name: d.name || d.label || d.id, audioBus: normalizeAudioBus(d.audioBus) })),
      audioAvancado: !!S.brand.audioAdvanced,
      gravacaoAudioBus: normalizeAudioBus(S.brand.recordAudioBus || S.brand.recordAudioBusV),
    };
  }

  // ---------- teclas personalizadas (estilo OBS/vMix) ----------
  const HOTKEY_STORE = 'castdeck.hotkeys.v1';
  let hotkeyCapture = false;
  let apiActionsSig = '';
  let apiActionsAt = 0;
  let hotkeyMap = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(HOTKEY_STORE) || '{}');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
      // Remove tokens duplicados herdados de versões antigas (ex.: duas ações na mesma tecla)
      const seen = new Set();
      const clean = {};
      for (const [k, v] of Object.entries(raw)) {
        const tok = String(v || '').trim();
        if (!tok || seen.has(tok)) continue;
        seen.add(tok);
        clean[k] = tok;
      }
      return clean;
    } catch { return {}; }
  })();
  const isShortcutRebound = (id) => Boolean(hotkeyMap[id]);
  const saveHotkeys = () => { try { localStorage.setItem(HOTKEY_STORE, JSON.stringify(hotkeyMap)); } catch { } };
  let inlineHkCleanup = null;
  const stopInlineHotkeyLearn = () => {
    if (inlineHkCleanup) { const fn = inlineHkCleanup; inlineHkCleanup = null; fn(); }
  };
  const startInlineHotkeyLearn = (id, onDone) => {
    stopInlineHotkeyLearn();
    if (!id) return false;
    hotkeyCapture = true;
    const finish = (token, cancelled = false) => {
      window.removeEventListener('keydown', onKey, true);
      inlineHkCleanup = null;
      hotkeyCapture = false;
      if (!cancelled && token) {
        const actions = shortcutActions().filter((a) => !a.disabled && !a.continuous);
        const conflicts = findHotkeyConflicts(token, id, actions);
        for (const k of Object.keys(hotkeyMap)) if (hotkeyMap[k] === token) delete hotkeyMap[k];
        hotkeyMap[id] = token;
        saveHotkeys();
        publishApiActions(true);
        const lbl = actions.find((a) => a.id === id)?.label || id;
        if (conflicts.length) toast(`Tecla ${hotkeyPretty(token)} definida para ${lbl} (atenção: pode conflitar com ${conflicts[0]}).`, 'warn');
        else toast(`Tecla ${hotkeyPretty(token)} definida para ${lbl}.`, 'ok');
      }
      try { onDone?.(cancelled ? null : token); } catch {}
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); finish('', true); return; }
      const token = hotkeyToken(ev);
      if (!token) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      finish(token, false);
    };
    inlineHkCleanup = () => { window.removeEventListener('keydown', onKey, true); hotkeyCapture = false; };
    window.addEventListener('keydown', onKey, true);
    return true;
  };
  const hotkeyPretty = (token) => String(token || '')
    .replace(/^Space$/, 'Espaço')
    .replace(/\+Space$/g, '+Espaço')
    .replace(/\+/g, ' + ')
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^Numpad/, 'Num ');
  const FIXED_SYSTEM_KEYS = {
    'Enter': 'CORTE (mesa)',
    'Ctrl+K': 'Busca rápida',
    'Shift+P': 'Projetor',
    'Shift+R': 'Replay & VAR',
    'F8': 'Replay 5s',
    'F9': 'Replay 10s',
    'F10': 'Replay 15s',
    'Shift+F10': 'Replay 30s',
    'Ctrl+Alt+S': 'Salvar lance (Replay)',
    'Esc': 'Fechar/Desselecionar',
  };
  const findHotkeyConflicts = (token, selfId, actions) => {
    if (!token) return [];
    const hits = [];
    if (FIXED_SYSTEM_KEYS[token]) hits.push(FIXED_SYSTEM_KEYS[token]);
    for (const [aid, tok] of Object.entries(hotkeyMap)) {
      if (aid === selfId || tok !== token) continue;
      const act = actions.find((x) => x.id === aid);
      hits.push(act?.label || aid);
    }
    // Conflito com atalhos padrão não remapeados
    for (const a of actions) {
      if (a.id === selfId || a.disabled || hotkeyMap[a.id]) continue;
      if (a.key && a.key === token) hits.push(a.label);
    }
    // Dígitos 1–9: mesa de corte (Prévia) vs Câmera automática
    if (/^[1-9]$/.test(token)) hits.push('Prévia (mesa) / Câmera automática');
    if (/^Shift\+[1-9]$/.test(token)) hits.push('Corte direto (mesa)');
    if (/^Alt\+[1-9]$/.test(token) && !actions.some((a) => a.id !== selfId && a.key === token && !hotkeyMap[a.id])) hits.push('Prévia de cena');
    if (/^Alt\+Shift\+[1-9]$/.test(token) && !actions.some((a) => a.id !== selfId && a.key === token && !hotkeyMap[a.id])) hits.push('Corte de cena');
    return [...new Set(hits)];
  };
  const hotkeyToken = (e) => {
    const code = String(e.code || '');
    if (!code || /^(Shift|Control|Alt|Meta)(Left|Right)?$/.test(code)) return '';
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Meta');
    let key = code;
    if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
    else if (/^Digit\d$/.test(code)) key = code.slice(5);
    else if (/^Numpad\d$/.test(code)) key = 'Num' + code.slice(6);
    else if (code === 'Space') key = 'Space';
    else if (code === 'Enter' || code === 'NumpadEnter') key = 'Enter';
    else if (code === 'Escape') key = 'Esc';
    else if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') key = code.replace('Arrow', '');
    return [...mods, key].join('+');
  };
  const actionKey = (a) => hotkeyMap[a.id] || a.key || '';
  const publishApiActions = (force = false) => {
    try {
      if (!sig?.send) return;
      const list = shortcutList().map((a) => ({ id: a.id, cat: a.cat, label: a.label, hint: a.hint, key: a.key, active: a.active, disabled: a.disabled }));
      const payload = { type: 'api-actions', actions: list };
      const signature = JSON.stringify(payload);
      if (!force && signature === apiActionsSig && Date.now() - apiActionsAt < 30000) return;
      apiActionsSig = signature;
      apiActionsAt = Date.now();
      sig.send(payload);
    } catch { }
  };
  function applyHotkeyProfile(name) {
    if (name === 'castdeck') hotkeyMap = {};
    else {
      const actions = shortcutActions();
      const map = {
        'pgm.cut': 'Space', 'pgm.auto': 'T',
        'fullscreen.program': 'F', 'fullscreen.studio': 'Shift+F',
        'live.record': 'Shift+F7', 'live.stream': 'Shift+F8',
      };
      const scenes = actions.filter((a) => /^scene\.\d$/.test(a.id)).slice(0, 6);
      scenes.forEach((a, i) => (map[a.id] = 'F' + (i + 1)));
      const sources = actions.filter((a) => /^source\.pgm\./.test(a.id)).slice(0, 9);
      sources.forEach((a, i) => (map[a.id] = (name === 'vmix' ? '' : 'Shift+') + (i + 1)));
      hotkeyMap = map;
    }
    saveHotkeys();
    publishApiActions(true);
    toast(name === 'castdeck' ? 'Atalhos do CastDeck restaurados.' : `Perfil ${name === 'vmix' ? 'vMix' : 'OBS'} aplicado às teclas.`, 'ok');
    return hotkeyMap;
  }
  function openHotkeyEditor() {
    const CAT = { pgm: 'PGM / Mesa', audio: 'Áudio / Mixer', cenas: 'Cenas', fontes: 'Fontes', transform: 'Transformação', layouts: 'Layouts', gcs: 'GCs', playout: 'Playout', paineis: 'Painéis', acoes: 'Ações ao vivo', midi: 'MIDI' };
    const ORDER = ['pgm', 'audio', 'cenas', 'fontes', 'transform', 'layouts', 'gcs', 'playout', 'paineis', 'acoes', 'midi'];
    let hkFilter = '';
    const draw = () => {
      const q = hkFilter.trim().toLowerCase();
      const allActions = shortcutActions().filter((a) => !a.disabled && !a.continuous);
      const actions = q ? allActions.filter((a) => `${a.label} ${a.hint || ''} ${a.id} ${a.aliases || ''} ${actionKey(a)}`.toLowerCase().includes(q)) : allActions;
      const html = ORDER.map((cat) => {
        const list = actions.filter((a) => a.cat === cat);
        if (!list.length) return '';
        return `<div class="sc-hk-group"><b>${esc(CAT[cat] || cat)}</b>${list.map((a) => {
          const tok = actionKey(a);
          const conflicts = hotkeyMap[a.id] ? findHotkeyConflicts(hotkeyMap[a.id], a.id, allActions) : [];
          return `<div class="sc-hk-row ${conflicts.length ? 'has-conflict' : ''}"><span class="grow"><span>${esc(a.label)}${conflicts.length ? ` <em class="sc-hk-warn" title="${esc('Conflito: ' + conflicts.join(', '))}">⚠ ${esc(conflicts[0])}</em>` : ''}</span><small>${esc(a.hint || a.id)}</small></span><kbd>${esc(hotkeyPretty(tok) || '—')}</kbd><button type="button" class="btn sm ghost" data-hk-set="${esc(a.id)}">Definir</button><button type="button" class="btn sm ghost icon" data-hk-clr="${esc(a.id)}" ${hotkeyMap[a.id] ? '' : 'disabled'} title="Remover tecla personalizada">✕</button></div>`;
        }).join('')}</div>`;
      }).join('');
      return html || '<div class="empty">Nenhum atalho encontrado.</div>';
    };
    modal(`<div class="sc-hotkeys-editor"><h3>Teclas e atalhos</h3>
      <p class="sub">Personalize como no OBS/vMix. As teclas definidas aqui substituem os atalhos fixos e valem fora de campos de texto. Para volumes/faders contínuos, use <b>MIDI…</b></p>
      <div class="sc-profile-row"><span class="hint grow">Perfis rápidos:</span><button type="button" class="btn sm" data-hk-profile="castdeck">CastDeck</button><button type="button" class="btn sm" data-hk-profile="obs">OBS</button><button type="button" class="btn sm" data-hk-profile="vmix">vMix</button><button type="button" class="btn sm primary" id="sc-hk-midi">MIDI…</button></div>
      <input type="search" class="input sm" id="sc-hk-search" placeholder="Filtrar atalhos por nome, tecla ou ação…" style="margin:6px 0 8px;width:100%">
      <div id="sc-hk-list">${draw()}</div>
      <p class="hint" style="margin:8px 0 0">Dica: clique em Definir e pressione a tecla. Esc cancela. Evite combinar com Ctrl+K, F8–F10 (Replay) e atalhos do navegador.</p>
      <div class="modal-actions"><button class="btn" data-close>Fechar</button></div></div>`, {
      onMount(m) {
        m.parentElement?.classList.add('modal-no-blur');
        const bind = () => {
          m.querySelectorAll('[data-hk-set]').forEach((b) => b.addEventListener('click', () => {
            const id = b.dataset.hkSet;
            hotkeyCapture = true;
            b.textContent = 'Pressione…';
            const done = (token) => {
              window.removeEventListener('keydown', onKey, true);
              hotkeyCapture = false;
              if (token) {
                const actions = shortcutActions().filter((a) => !a.disabled && !a.continuous);
                const conflicts = findHotkeyConflicts(token, id, actions);
                for (const k of Object.keys(hotkeyMap)) if (hotkeyMap[k] === token) delete hotkeyMap[k];
                hotkeyMap[id] = token;
                saveHotkeys();
                publishApiActions(true);
                const lbl = actions.find((a) => a.id === id)?.label || id;
                if (conflicts.length) toast(`Tecla ${hotkeyPretty(token)} definida para ${lbl} (atenção: pode conflitar com ${conflicts[0]}).`, 'warn');
                else toast(`Tecla ${hotkeyPretty(token)} definida para ${lbl}.`, 'ok');
              }
              const list = m.querySelector('#sc-hk-list');
              if (list) list.innerHTML = draw();
              bind();
            };
            const onKey = (ev) => {
              if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); done(''); return; }
              const token = hotkeyToken(ev);
              if (!token) return;
              ev.preventDefault();
              ev.stopImmediatePropagation();
              done(token);
            };
            window.addEventListener('keydown', onKey, true);
          }));
          m.querySelectorAll('[data-hk-clr]').forEach((b) => b.addEventListener('click', () => {
            delete hotkeyMap[b.dataset.hkClr];
            saveHotkeys();
            publishApiActions(true);
            const list = m.querySelector('#sc-hk-list');
            if (list) list.innerHTML = draw();
            bind();
          }));
        };
        m.querySelector('#sc-hk-search')?.addEventListener('input', (e) => {
          hkFilter = e.target.value || '';
          const list = m.querySelector('#sc-hk-list');
          if (list) list.innerHTML = draw();
          bind();
        });
        m.querySelector('#sc-hk-midi')?.addEventListener('click', () => midiCtrl?.open?.());
        m.querySelectorAll('[data-hk-profile]').forEach((b) => b.addEventListener('click', () => {
          applyHotkeyProfile(b.dataset.hkProfile);
          const list = m.querySelector('#sc-hk-list');
          if (list) list.innerHTML = draw();
          bind();
        }));
        bind();
      },
    });
  }
  function initHotkeys() {
    window.addEventListener('keydown', (e) => {
      if (hotkeyCapture || e.repeat || e.isComposing) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.modal-back')) return;
      const token = hotkeyToken(e);
      if (!token) return;
      if ((token === 'Space' || token === 'Enter') && e.target?.closest?.('[role="menuitem"], .menu, .pop, .ctx-menu')) return;
      const id = Object.keys(hotkeyMap).find((k) => hotkeyMap[k] === token);
      if (!id) return;
      const acao = shortcutActions().find((a) => a.id === id);
      if (!acao || acao.disabled) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      runShortcut(id);
    }, true);
    let apiStateSig = '';
    let apiStateAt = 0;
    const publishApiState = (force = false) => {
      try {
        if (!sig?.send) return;
        const estado = apiState();
        const signature = JSON.stringify(estado);
        if (!force && signature === apiStateSig && Date.now() - apiStateAt < 5000) return;
        apiStateSig = signature;
        apiStateAt = Date.now();
        sig.send({ type: 'api-state', estado });
      } catch { }
    };
    publishApiActions(true);
    publishApiState(true);
    setInterval(() => publishApiActions(false), 10000);
    setInterval(() => publishApiState(false), 1000);
  }

  function shortcutList() {
    return shortcutActions().map((a) => ({ id: a.id, cat: a.cat, label: a.label, hint: a.hint, key: actionKey(a), active: a.active, disabled: a.disabled }));
  }


  function openShortcuts() { openShortcutDeck(); }

  function openShortcutDeck() {
    const apiBase = `${location.origin}/api/v1`;
    const CAT = { pgm: 'PGM / Mesa', audio: 'Áudio / Mixer', cenas: 'Cenas rápidas', fontes: 'Fontes diretas (PGM)', layouts: 'Layouts', gcs: 'GCs / Grafismo', playout: 'Playout', paineis: 'Painéis e telas', acoes: 'Ações ao vivo', midi: 'MIDI' };
    const ORDER = ['pgm', 'audio', 'cenas', 'fontes', 'layouts', 'gcs', 'playout', 'paineis', 'acoes', 'midi'];
    const html = `<div class="shortcut-panel">
      <div class="sc-title-row"><h3>Painel de atalhos</h3><span class="sc-count" id="sc-count"></span></div>
      <p class="sub">Clique para executar agora. Replay fica no console separado. Os atalhos de teclado seguem valendo fora de campos de texto.</p>
      <div class="sc-toolbar">
        <input class="input sc-search" id="sc-search" type="search" placeholder="Pesquisar atalho, fonte, GC, layout, vídeo…" autocomplete="off">
        <button type="button" class="btn sm" id="sc-copy-list" title="Lista de IDs para usar no Bitfocus Companion">⧉ Lista Companion</button>
      </div>
      <div class="sc-row" style="margin:0 0 8px"><button type="button" class="btn sm" id="sc-hotkeys">Personalizar teclas</button><button type="button" class="btn sm ghost" id="sc-companion-page">Abrir página do Companion</button></div>
      <div class="sc-filters" id="sc-filters"></div>
      <div class="sc-results" id="sc-results"></div>
      <details class="sc-kb"><summary>Atalhos de teclado ao vivo</summary>
        <div class="shortcut-grid">
          <span><kbd>Espaço</kbd>/<kbd>Enter</kbd> corte seco (mesa)</span><span><kbd>T</kbd> transição AUTO</span>
          <span><kbd>1</kbd>–<kbd>9</kbd> prévia (mesa) / câmera auto</span><span><kbd>Shift</kbd>+<kbd>1</kbd>–<kbd>9</kbd> corte direto</span>
          <span><kbd>Alt</kbd>+<kbd>1</kbd>–<kbd>9</kbd> prévia de cena</span><span><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>1</kbd>–<kbd>9</kbd> corte de cena</span>
          <span><kbd>F1</kbd>–<kbd>F6</kbd> cenas rápidas (<kbd>Shift</kbd> corta)</span><span><kbd>F8</kbd>–<kbd>F10</kbd> replay (5/10/15s)</span>
          <span><kbd>F</kbd> tela cheia do programa</span><span><kbd>Shift</kbd>+<kbd>F</kbd> tela cheia da mesa</span>
          <span><kbd>Shift</kbd>+<kbd>P</kbd> projetor · <kbd>Shift</kbd>+<kbd>R</kbd> replay</span><span><kbd>Ctrl</kbd>+<kbd>K</kbd> busca rápida · <kbd>Ctrl</kbd>+<kbd>Z</kbd> desfazer</span>
        </div>
      </details>
      <div class="sc-section sc-companion">
        <div class="sc-section-head"><b>Bitfocus Companion / Stream Deck</b><span class="hint">HTTP API v1</span></div>
        <p class="hint">Use o módulo <b>Generic HTTP</b>. Qualquer botão deste painel também pode ser chamado por <code>shortcut.run</code>.</p>
        <div class="sc-copy"><code>${esc(apiBase)}/studios/${esc(studioId)}/action</code><button type="button" class="btn sm" data-copy="api">Copiar URL</button></div>
        <div class="sc-row" style="margin-top:7px">
          <button type="button" class="btn sm" data-copy="curl">Copiar exemplo cURL</button>
          <button type="button" class="btn sm ghost" id="sc-actions-ref">Ver ações da API</button>
        </div>
        <p class="hint" style="margin:8px 0 0">Exemplo: <code>{"tipo":"shortcut.run","id":"layout.grid"}</code> ou <code>{"tipo":"shortcut.run","id":"source.pgm.auto:..."}</code>. De localhost não precisa de chave.</p>
      </div>
      <div class="modal-actions"><button class="btn primary" data-close>Fechar</button></div>
    </div>`;
    modal(html, {
      onMount(m) {
        m.parentElement?.classList.add('modal-no-blur');
        const results = m.querySelector('#sc-results');
        const search = m.querySelector('#sc-search');
        const filters = m.querySelector('#sc-filters');
        const count = m.querySelector('#sc-count');
        let cat = 'all';
        let q = '';
        const normalize = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const renderFilters = () => {
          const all = shortcutActions();
          const counts = {};
          for (const a of all) counts[a.cat] = (counts[a.cat] || 0) + 1;
          const chips = [['all', 'Todos', all.length], ...ORDER.filter((c) => counts[c]).map((c) => [c, CAT[c] || c, counts[c]])];
          filters.innerHTML = chips.map(([id, label, n]) => `<button type="button" class="sc-chip ${cat === id ? 'active' : ''}" data-sc-cat="${id}">${esc(label)} <b>${n}</b></button>`).join('');
          filters.querySelectorAll('[data-sc-cat]').forEach((b) => (b.onclick = () => { cat = b.dataset.scCat; renderFilters(); render(); }));
        };
        const render = () => {
          const all = shortcutActions();
          const list = all.filter((a) => cat === 'all' || a.cat === cat);
          results.dataset.total = String(all.length);
          if (!list.length) {
            results.innerHTML = '<div class="sc-empty">Nenhum atalho encontrado. Tente outro filtro.</div>';
            count.textContent = '0 de ' + all.length + ' atalhos';
            return;
          }
          const groups = ORDER.map((c) => [c, list.filter((a) => a.cat === c)]).filter(([, items]) => items.length);
          results.innerHTML = groups.map(([c, items]) => `<div class="sc-section" data-sc-section><div class="sc-section-head"><b>${esc(CAT[c] || c)}</b><span class="hint">${items.length}</span></div>
            <div class="sc-row">${items.map((a) => `<button type="button" class="sc-action ${a.active ? 'active' : ''}" data-sc-id="${esc(a.id)}" data-sc-hay="${encodeURIComponent(normalize([a.label, a.hint, a.key, a.aliases, a.id].join(' ')).trim())}" ${a.disabled ? 'disabled' : ''}>${a.key ? '<kbd>' + esc(a.key) + '</kbd>' : ''}<b>${esc(a.label)}</b><small>${esc(a.hint)}</small></button>`).join('')}</div></div>`).join('');
          results.querySelectorAll('[data-sc-id]').forEach((b) => (b.onclick = () => { if (runShortcut(b.dataset.scId)) { renderFilters(); render(); } }));
          applySearch();
        };
        function applySearch() {
          const term = normalize(q).trim();
          let visible = 0;
          for (const card of results.querySelectorAll('[data-sc-id]')) {
            let hay = '';
            try { hay = decodeURIComponent(card.dataset.scHay || ''); } catch { hay = ''; }
            const ok = !term || hay.includes(term);
            card.hidden = !ok;
            if (ok) visible++;
          }
          for (const sec of results.querySelectorAll('[data-sc-section]')) {
            sec.hidden = !sec.querySelector('[data-sc-id]:not([hidden])');
          }
          count.textContent = visible + ' de ' + (results.dataset.total || '0') + ' atalhos';
        }
        let searchTimer = 0;
        search.oninput = () => {
          q = search.value;
          clearTimeout(searchTimer);
          searchTimer = setTimeout(applySearch, 50);
        };
        m.querySelector('#sc-copy-list').onclick = async () => {
          const list = shortcutList().map((a) => ({ id: a.id, categoria: a.cat, nome: a.label, dica: a.hint, tecla: a.key || undefined, ativo: a.active || undefined })).filter((a) => !a.disabled);
          const txt = JSON.stringify({ castdeck: apiBase + '/studios/' + studioId + '/action', acao: { tipo: 'shortcut.run', id: 'COLE_O_ID_AQUI' }, atalhos: list }, null, 2);
          try { await navigator.clipboard.writeText(txt); toast('Lista de atalhos copiada para o Companion.', 'ok'); } catch { window.prompt('Lista de atalhos:', txt); }
        };
        m.querySelector('#sc-hotkeys')?.addEventListener('click', openHotkeyEditor);
        m.querySelector('#sc-companion-page')?.addEventListener('click', () => window.open('/companion?studio=' + encodeURIComponent(studioId), '_blank', 'noopener'));
        const copy = async (txt) => { try { await navigator.clipboard.writeText(txt); toast('Copiado.', 'ok'); } catch { window.prompt('Copie:', txt); } };
        m.querySelector('[data-copy="api"]').onclick = () => copy(`${apiBase}/studios/${studioId}/action`);
        m.querySelector('[data-copy="curl"]').onclick = () => copy(`curl -X POST "${apiBase}/studios/${studioId}/action" -H "Content-Type: application/json" -d '{"tipo":"shortcut.run","id":"layout.grid"}'`);
        m.querySelector('#sc-actions-ref').onclick = () => modal(`<h3>Ações da API para Companion</h3>
          <p class="hint">O jeito mais simples é chamar qualquer atalho do painel por ID:</p>
          <div class="shortcut-grid"><span><code>shortcut.run</code> + <code>id</code> — qualquer botão deste painel</span><span><code>cut</code> + <code>fonte</code></span><span><code>scene.apply</code> + <code>index</code></span><span><code>layout.set</code> + <code>layout</code></span><span><code>mic.toggle</code></span><span><code>record.toggle</code></span><span><code>live.toggle</code></span><span><code>ftb.toggle</code></span></div>
          <p class="hint">Use “Lista Companion” para copiar todos os IDs. A URL está no painel. De outro PC use <code>Authorization: Bearer &lt;chave&gt;</code>.</p>
          <div class="modal-actions"><button class="btn primary" data-close>Fechar</button></div>`);
        renderFilters(); render();
      },
    });
  }

  const CMD_TAB_KEYWORDS = {
    media: 'video audio imagem youtube download biblioteca arquivo importar upload subir foto musica clip videos imagens',
    replay: 'replay var clipe slow motion camera lenta lance gol gravar buffer shift r',
    playout: 'fila programacao agenda mini player break intervalo comercial play tocar playlist webtv',
    banners: 'gc grafismo banner tarja template dados lower third nome subtitulo gtzip vmix cast ar tracking',
    journal: 'jornal logo noticia rss manchete letreiro telejornal ticker',
    sports: 'esporte futebol placar cronometro time gol mma basquete volei cast ar',
    ar: 'ar cast ar realidade aumentada tracking planar logo 3d gramado placar esportes overlay alpha janela',
    brand: 'marca cor fundo logo overlay tema visual identidade borda sombra',
    display: 'exibicao nomes cantos espacamento layout arredondado circulo',
    pip: 'pip libras interprete canto redondo borda sombra posicao tamanho',
    widgets: 'enquete votacao qr code poll pesquisa relogio clima 3 dias',
    raffle: 'sorteio roleta premio numero qr',
    messages: 'mensagem publico caixa entrada qr moderacao',
    whatsapp: 'whatsapp celular mensagem audio bridge zap chamada qrcode',
    chat: 'chat convidado estudio interno mensagem privado',
    social: 'redes comentarios youtube twitch instagram tiktok facebook social stream ninja ssn moderacao super chat',
    director: 'diretor corte automatico auto voz ducking rosto camera',
    audio: 'audio mixer som volume ganho bus fader mudo solo micro dbfs pfl',
    music: 'trilha sonora musica pad efeitos sample jingle vinheta midi',
    intercom: 'intercom camera reporter ptt diretor ifb retorno',
    captions: 'legenda transcricao whisper traducao cc closed caption',
    outputs: 'sinais obs vmix browser source iso saida projetor hdmi',
    ndi: 'ndi rede saida sinal obs',
    multirec: 'multirec multi-rec gravacao iso cameras',
    output: 'destinos rtmp youtube facebook twitch instagram tiktok chave transmissao bitrate live ao vivo stream qualidade resolucao fps encoder ir ao ar keyframe',
    devices: 'dispositivos camera microfone pasta gravacoes webcam mic nome perfil idioma',
  };

  // ---------- busca rápida: MRU + ranqueamento ----------
  const CMD_MRU_KEY = 'castdeck.cmd.mru.v1';
  function cmdMru() {
    try {
      const l = JSON.parse(localStorage.getItem(CMD_MRU_KEY) || '[]');
      return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, 12) : [];
    } catch { return []; }
  }
  function cmdTocar(id) {
    try {
      const l = cmdMru().filter((x) => x !== id);
      l.unshift(id);
      localStorage.setItem(CMD_MRU_KEY, JSON.stringify(l.slice(0, 12)));
    } catch { }
  }
  const cmdNorm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const cmdWordStart = (s, i) => i === 0 || /[\s\-·/()]/.test(s[i - 1] || '');
  function cmdRank(it, terms) {
    const title = cmdNorm(it.title);
    const hint = cmdNorm(it.hint);
    const kw = cmdNorm(it.kw || '');
    let pts = 0;
    for (const t of terms) {
      const ti = title.indexOf(t);
      const ki = kw.indexOf(t);
      const hi = hint.indexOf(t);
      if (ti < 0 && ki < 0 && hi < 0) return -1;
      if (ti === 0) pts += 120;
      else if (ti > 0) pts += 70 + (cmdWordStart(title, ti) ? 20 : 0);
      else if (ki === 0 || (ki > 0 && cmdWordStart(kw, ki))) pts += 50; // palavra-chave curta começa com o termo
      else if (ki > 0) pts += 40;
      else if (hi === 0 || (hi > 0 && cmdWordStart(hint, hi))) pts += 25;
      else if (hi > 0) pts += 15;
    }
    pts -= Math.round(title.length / 30);
    return pts;
  }
  function cmdHl(text, terms) {
    const raw = String(text ?? '');
    const uniq = [...new Set((terms || []).map((t) => String(t || '').trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!uniq.length) return esc(raw);
    try {
      const re = new RegExp('(' + uniq.join('|') + ')', 'gi');
      let out = '';
      let last = 0;
      for (const m of raw.matchAll(re)) {
        const i = m.index ?? 0;
        out += esc(raw.slice(last, i)) + '<mark>' + esc(m[0]) + '</mark>';
        last = i + m[0].length;
      }
      return out + esc(raw.slice(last));
    } catch {
      return esc(raw);
    }
  }

  function openCommandPalette() {
    if (document.querySelector('#cmd-input')) {
      document.querySelector('#cmd-input').focus();
      return;
    }
    const CMD_CATS = [
      { id: 'all', label: 'Tudo' },
      { id: 'ar', label: 'Cast AR' },
      { id: 'fontes', label: 'Fontes' },
      { id: 'acoes', label: 'Ações' },
      { id: 'cenas', label: 'Cenas' },
      { id: 'gcs', label: 'GCs' },
      { id: 'paineis', label: 'Painéis' },
      { id: 'audio', label: 'Áudio' },
      { id: 'atalhos', label: 'Atalhos' },
    ];
    const cmdAcoes = [
      { id: 'act:cast-ar', cat: 'ar', grupo: 'Cast AR', title: 'Cast AR (Janela separada)', hint: 'Estúdio 3D · tracking planar, gramado e 31 esportes', kw: 'cast ar janela separada tracking realidade aumentada logo 3d gramado placar esportes overlay alpha grafico', run: () => castAr?.open?.(), featured: true },
      { id: 'act:cast-ar-tab', cat: 'ar', grupo: 'Cast AR', title: 'Abrir aba AR no painel', hint: 'Realidade aumentada · controle rápido lateral', kw: 'aba ar painel lateral realidade aumentada cast ar', run: () => openSideTab('ar'), featured: true },
      { id: 'act:cast-ar-comp', cat: 'ar', grupo: 'Cast AR', title: 'Adicionar fonte Cast AR (Composto)', hint: 'Fonte ao vivo · vídeo + gráficos AR', kw: 'cast ar adicionar fonte composto video ar pgm', run: () => { castAr?.addOutputSource?.('composite'); castAr?.open?.(); } },
      { id: 'act:cast-ar-alpha', cat: 'ar', grupo: 'Cast AR', title: 'Adicionar fonte Cast AR (Overlay α)', hint: 'Fonte transparente · apenas gráficos AR', kw: 'cast ar adicionar fonte overlay alpha transparente dsk', run: () => { castAr?.addOutputSource?.('overlay'); castAr?.open?.(); } },
      { id: 'act:cast-ar-air', cat: 'ar', grupo: 'Cast AR', title: castAr?.isAir?.() ? 'Cast AR · Tirar do ar' : 'Cast AR · Colocar no ar', hint: 'Alternar gráficos AR direto no PGM', kw: 'cast ar no ar ligar desligar ocultar mostrar toggle pgm', run: () => { castAr?.toggleAir?.(); productionScenes?.refreshGfx?.(); } },
      { id: 'act:add-source', cat: 'fontes', grupo: 'Fontes', title: 'Adicionar Fonte (Câmera, AR, Tela, NDI, Mídia…)', hint: 'Abrir catálogo completo de fontes', kw: 'adicionar fonte nova fonte camera tela midia video imagem browser ndi omt airplay miracast whatsapp castlink ar', run: () => openAddCamera(), featured: true },
      { id: 'act:add-media', cat: 'fontes', grupo: 'Fontes', title: 'Adicionar Mídia (arquivo ou biblioteca)', hint: 'Vídeos, áudios e imagens locais', kw: 'adicionar midia video audio imagem foto arquivo biblioteca upload', run: () => openMediaAdd() },
      { id: 'act:add-browser', cat: 'fontes', grupo: 'Fontes', title: 'Adicionar Página Web (Browser)', hint: 'Site, placar ou overlay transparente', kw: 'browser pagina web url site transparente html overlay', run: () => browserSources?.openDialog?.() },
      { id: 'act:add-ndi', cat: 'fontes', grupo: 'Fontes', title: 'Adicionar Fonte NDI', hint: 'Receber vídeo/áudio NDI pela rede', kw: 'ndi rede fonte entrada camera obs vmix', run: () => { openSideTab('ndi'); renderNdiPanel(); } },
      ...(S.system.platform === 'win32' || S.system.hw?.soc?.platform === 'win32'
        ? [{ id: 'act:add-omt', cat: 'fontes', grupo: 'Fontes', title: 'Adicionar Fonte OMT', hint: 'Open Media Transport na rede local', kw: 'omt open media transport rede fonte', run: () => omt?.openModal?.() }]
        : []),
      ...(S.system.platform === 'android' ? [] : [
        { id: 'act:add-airplay', cat: 'fontes', grupo: 'Fontes', title: 'AirPlay (iPhone, iPad, Mac)', hint: 'Espelhamento com áudio sem fio', kw: 'airplay iphone ipad mac espelhar sem fio apple', run: () => wireless?.openAirPlayModal?.() },
        { id: 'act:add-miracast', cat: 'fontes', grupo: 'Fontes', title: 'Android (Miracast)', hint: 'Espelhar tela e áudio sem app', kw: 'miracast android espelhar tela sem fio', run: () => wireless?.openMiracastModal?.() },
        { id: 'act:wa-call', cat: 'fontes', grupo: 'Fontes', title: 'Chamadas WhatsApp (fonte)', hint: 'Vídeo e áudio do WhatsApp Web', kw: 'whatsapp chamada video call fonte zap', run: () => whatsappCalls?.open?.() },
        { id: 'act:pc-audio', cat: 'audio', grupo: 'Áudio', title: 'Capturar Áudio do PC', hint: 'Loopback da saída do computador', kw: 'audio pc loopback captura som sistema computador', run: () => capturePcAudio() },
      ]),
      { id: 'act:audio-in', cat: 'audio', grupo: 'Áudio', title: 'Adicionar Entrada de Áudio', hint: 'Microfone, mesa ou interface externa', kw: 'entrada audio microfone placa som mesa interface cabo virtual', run: () => openAudioInputDialog() },
      { id: 'act:asio-source', cat: 'audio', grupo: 'Áudio', title: 'Adicionar Fonte ASIO', hint: 'Canais de um driver ASIO x64 no mixer', kw: 'asio driver fonte adicionar entrada interface placa mixer', run: () => asio?.openSourceDialog?.() },
      { id: 'act:asio', cat: 'audio', grupo: 'Áudio', title: 'Abrir ASIO (configurações do dispositivo)', hint: 'Drivers ASIO: entradas e saídas de áudio', kw: 'asio driver audio interface entrada saida canal dante dvs rme focusrite behringer', run: () => openSideTab('asio') },
      { id: 'act:remote-cam', cat: 'fontes', grupo: 'Fontes', title: 'Celular como câmera (QR Code)', hint: 'LAN ou internet via navegador', kw: 'celular camera qr code rede lan smartphone', run: () => showRemoteCam() },
      { id: 'act:castlink', cat: 'fontes', grupo: 'Fontes', title: 'CastLink CastDeck (app câmera)', hint: 'WebRTC com IFB e câmera UVC', kw: 'castlink app camera webrtc uvc ifb apk celular', run: () => showRemoteCam({ mochi: true }) },
      { id: 'act:ingest', cat: 'fontes', grupo: 'Fontes', title: 'Entrada RTMP / SRT (Drone / Encoder)', hint: 'Receber stream direto no estúdio', kw: 'ingest rtmp srt drone encoder obs stream entrada', run: () => ingest?.openPanel?.() },
      { id: 'act:autoframe', cat: 'fontes', grupo: 'Fontes', title: 'Câmeras Automáticas (enquadramento IA)', hint: 'Uma câmera vira vários cortes', kw: 'camera automatica autoframe mevo rosto corte', run: () => autoFrame?.openDialog?.() },
      { id: 'act:social-connect', cat: 'acoes', grupo: 'Ações', title: 'Conectar chat (YouTube / Twitch / Social Ninja)', hint: 'Redes · comentários ao vivo', kw: 'conectar youtube twitch instagram tiktok facebook social stream ninja ssn comentarios chat', run: () => { openSideTab('social'); setTimeout(() => social?.openConnect?.(), 60); } },
      { id: 'act:invite', cat: 'acoes', grupo: 'Ações', title: 'Convidar participantes (link / QR)', hint: 'Pessoas · WebRTC P2P', kw: 'convidar convidado link qr co-host', run: () => $('#c-invite')?.click() },
      { id: 'act:intercom', cat: 'acoes', grupo: 'Ações', title: 'Abrir Intercom / Mini PTT', hint: 'Comunicação da equipe e IFB', kw: 'intercom ptt diretor camera reporter ifb', run: () => $('#c-intercom')?.click() },
      { id: 'act:pad', cat: 'audio', grupo: 'Áudio', title: 'Abrir Pad de efeitos sonoros', hint: 'Soundboard · vinhetas e MIDI', kw: 'pad soundboard efeitos vinheta audio midi', run: () => { music?.setViewMode?.('pad'); openSideTab('music'); } },
      { id: 'act:cameras', cat: 'fontes', grupo: 'Fontes', title: 'Gerenciar Câmeras', hint: 'Zoom, foco, exposição e UVC', kw: 'camera zoom exposicao lanterna uvc gerenciar', run: () => cameras?.open?.() },
      { id: 'act:ptz', cat: 'fontes', grupo: 'Fontes', title: 'Controle PTZ (VISCA)', hint: 'Joystick, presets e zoom IP', kw: 'ptz visca tcp ip joystick preset camera', run: () => $('#btn-ptz')?.click() },
      { id: 'act:switcher', cat: 'acoes', grupo: 'Ações', title: S.switcher ? 'Voltar para o Modo Estúdio' : 'Abrir Mesa de Corte (PRÉVIA / PGM)', hint: 'Cenas · corte, AUTO e T-bar', kw: 'mesa corte switcher previa pgm cenas', run: () => switcher?.setMode(!S.switcher), featured: true },
      { id: 'act:vertical', cat: 'acoes', grupo: 'Ações', title: S.brand?.vOn ? 'Fechar saída Vertical 9:16' : 'Ativar saída Vertical 9:16', hint: 'Live simultânea horizontal + vertical', kw: 'vertical 9 16 reels shorts tiktok simultaneo', run: () => $('#btn-vertical')?.click() },
      { id: 'act:multirec', cat: 'acoes', grupo: 'Ações', title: 'Multi-Rec (gravação ISO)', hint: 'Gravar câmeras separadamente', kw: 'multirec iso gravacao separada cameras', run: () => $('#btn-multirec')?.click() },
      { id: 'act:projector', cat: 'acoes', grupo: 'Ações', title: 'Projetor (saída HDMI / TV)', hint: 'Programa limpo em outra tela', kw: 'projetor hdmi tv monitor segunda tela shift p', run: () => $('#btn-projector')?.click() },
      { id: 'act:safe', cat: 'acoes', grupo: 'Ações', title: safeOn ? 'Desativar Cena Segura' : 'Ativar Cena Segura', hint: 'Emergência · cobre vídeo e muta PGM', kw: 'cena segura emergencia mudo cartela', run: () => setSafeMode(!safeOn) },
      { id: 'act:ready', cat: 'acoes', grupo: 'Ações', title: 'Checar Prontidão para o ar', hint: 'Diagnóstico rápido antes da live', kw: 'pronto prontidao diagnostico checagem', run: () => openReadiness() },
      { id: 'act:live', cat: 'acoes', grupo: 'Ações', title: S.streaming ? 'Encerrar transmissão ao vivo' : 'Transmitir ao vivo', hint: 'Live · destinos RTMP/SRT', kw: 'transmitir live rtmp stream entrar ao vivo ir ao ar', run: () => $('#btn-live')?.click() },
      { id: 'act:rec', cat: 'acoes', grupo: 'Ações', title: S.recording ? 'Parar gravação MP4' : 'Gravar localmente (MP4)', hint: 'Gravação independente da live', kw: 'gravar gravacao mp4 disco', run: () => $('#btn-record')?.click() },
      { id: 'act:replay', cat: 'acoes', grupo: 'Ações', title: 'Abrir Replay & VAR', hint: 'Console · slow motion e lances', kw: 'replay var clipe console shift r slow motion', run: () => $('#btn-replay')?.click(), featured: true },
      { id: 'act:remote', cat: 'acoes', grupo: 'Ações', title: 'Controle remoto no celular', hint: 'QR Code · operar pela rede', kw: 'remoto celular qr telefone controle', run: () => $('#btn-remote')?.click() },
      { id: 'act:clear', cat: 'acoes', grupo: 'Ações', title: 'Limpar tela (tirar tudo do ar)', hint: 'GCs · remove todos os GCs e overlays (sem pausar vídeos)', kw: 'limpar tela tirar tudo ar limpar programa', run: () => $('#deck-clear')?.click() },
      { id: 'act:midi', cat: 'audio', grupo: 'Áudio', title: 'Controle MIDI (mapear pads/botões/faders)', hint: 'Controlador USB · learn e auto-fill', kw: 'midi controlador usb aprender learn pad knob fader', run: () => midiCtrl?.open?.() },
      { id: 'act:hotkeys', cat: 'atalhos', grupo: 'Atalhos', title: 'Editar atalhos de teclado', hint: 'Personalizar teclas (OBS/vMix)', kw: 'atalhos teclas personalizar obs vmix hotkey', run: () => openHotkeyEditor() },
      { id: 'act:shortcuts', cat: 'atalhos', grupo: 'Atalhos', title: 'Ver atalhos de teclado (?)', hint: 'Referência completa', kw: 'atalhos teclado ajuda guia', run: () => openShortcuts() },
      { id: 'act:tour', cat: 'acoes', grupo: 'Ações', title: 'Abrir guia / tutorial do estúdio', hint: 'Tour rápido pela interface', kw: 'guia tutorial tour ajuda manual', run: () => $('#btn-tour-help')?.click() },
      { id: 'act:macros', cat: 'acoes', grupo: 'Ações', title: 'Macros & Sequências de 1 clique', hint: 'Automação de abertura/intervalo', kw: 'macro sequencia automacao abertura intervalo', run: () => macrosMod?.openManager?.() },
      { id: 'act:templates', cat: 'acoes', grupo: 'Ações', title: 'Templates de Estúdio (Podcast, Jornal, Igreja, Game)', hint: 'Estrutura pronta de cenas e marca', kw: 'template modelo pronto podcast jornal igreja game esporte', run: () => openTemplatesModal({ S, $, esc, toast, modal, confirmDialog, saveStudio, onApplied: () => { productionScenes?.render?.(); }, openVertical: () => { if (!S.brand?.vOn) $('#btn-vertical')?.click(); } }) },
      { id: 'act:prompter', cat: 'acoes', grupo: 'Ações', title: 'Abrir Teleprompter / Pauta', hint: 'Roteiro para o apresentador', kw: 'teleprompter pauta roteiro texto apresentador', run: () => prompterMod?.open?.() },
      { id: 'act:stinger', cat: 'cenas', grupo: 'Cenas', title: 'Configurar Stinger de transição', hint: 'Vinheta WebM/MOV alpha na troca', kw: 'stinger vinheta transicao webm mov alpha gif png', run: () => stingerMod?.openModal?.() },
      { id: 'act:reset-dock', cat: 'cenas', grupo: 'Cenas', title: 'Resetar tamanho dos painéis', hint: 'Restaurar Cenas / Fontes / GC / Mixer', kw: 'resetar restaurar tamanho paineis dock cenas fontes mixer', run: () => productionScenes?.resetDockSizes?.() },
      { id: 'act:diag', cat: 'acoes', grupo: 'Ações', title: 'Exportar Diagnóstico (.txt)', hint: 'Suporte · logs e status do sistema', kw: 'diagnostico log suporte txt erros', run: () => onAir.exportDiagnosticTxt?.() },
    ];

    const cmdPaineis = TAB_GROUPS.flatMap((g) => g.tabs.map(([id, label, _icon, hint]) => ({
      id: 'tab:' + id,
      cat: id === 'ar' ? 'ar' : 'paineis',
      grupo: 'Painéis',
      title: id === 'ar' ? 'Aba AR (Realidade Aumentada)' : label,
      hint: `${g.label} · ${hint}`,
      kw: `${label} ${g.label} ${CMD_TAB_KEYWORDS[id] || ''}`,
      run: () => openSideTab(id),
    })));

    const KIND_SEARCH_LBL = { camera: 'Câmera', screen: 'Tela', media: 'Mídia', image: 'Imagem', uvc: 'USB', browser: 'Web', ar: 'Cast AR' };
    const cmdFontesAtivas = [...S.sources.values()]
      .filter((s) => !isBackgroundVideo(s.id))
      .map((s) => {
        const kLbl = s.ingest ? (s.ingestKind === 'omt' ? 'OMT' : s.ingestNdi ? 'NDI' : 'RTMP/SRT') : (KIND_SEARCH_LBL[s.kind] || 'Fonte');
        const on = S.stage.includes(s.id);
        return {
          id: 'src:' + s.id,
          cat: s.kind === 'ar' ? 'ar' : 'fontes',
          grupo: 'Fontes ativas',
          title: s.label || s.id,
          hint: s.kind === 'ar' ? `${kLbl} · Enter abre janela Cast AR` : `${kLbl} · ${on ? 'No palco (Enter tira)' : 'Enter coloca no palco'}`,
          kw: `fonte ativa ${kLbl} ${s.label || ''} ${s.id} ${s.kind === 'ar' ? 'cast ar tracking' : ''}`,
          run: () => {
            if (s.kind === 'ar') castAr?.open?.();
            else if (S.switcher) switcher?.setPreview?.(s.id);
            else toggleStage(s.id);
          },
        };
      });

    const CMD_CAT_LABEL = { pgm: 'PGM / Mesa', audio: 'Áudio', cenas: 'Cenas', fontes: 'Fontes', transform: 'Transformação', layouts: 'Layouts', gcs: 'GCs', playout: 'Playout', paineis: 'Painéis', acoes: 'Ações', midi: 'MIDI' };
    const seenCmd = new Set([...cmdAcoes, ...cmdPaineis, ...cmdFontesAtivas].map((x) => cmdNorm(x.title)));
    const skipScIds = new Set(['ar.open', 'ar.tab', 'ar.air', 'ar.src.comp', 'ar.src.alpha']);
    const cmdAtalhos = shortcutActions()
      .filter((a) => !a.disabled && !a.continuous && a.cat !== 'paineis' && !skipScIds.has(a.id) && !seenCmd.has(cmdNorm(a.label)))
      .map((a) => ({
        id: 'sc:' + a.id,
        cat: a.cat === 'audio' ? 'audio' : a.cat === 'cenas' ? 'cenas' : a.cat === 'gcs' ? (a.id.startsWith('ar.') ? 'ar' : 'gcs') : a.cat === 'fontes' ? 'fontes' : 'atalhos',
        grupo: CMD_CAT_LABEL[a.cat] || 'Atalhos',
        title: a.label,
        hint: a.hint || CMD_CAT_LABEL[a.cat] || a.cat,
        kbd: hotkeyPretty(actionKey(a)) || '',
        kw: `${a.label} ${a.hint || ''} ${a.aliases || ''} ${CMD_CAT_LABEL[a.cat] || ''} ${a.id}`,
        run: () => runShortcut(a.id),
      }));
    const cmdCenas = (productionScenes?.list?.() || S.brand.scenes || []).map((sc) => ({
      id: 'psc:' + sc.id,
      cat: 'cenas',
      grupo: 'Cenas',
      title: sc.name,
      hint: 'Cena · Enter ativa no estúdio',
      kw: 'cena ' + sc.name,
      run: () => productionScenes?.activateById ? productionScenes.activateById(sc.id, { cut: false }) : null,
    }));
    const cmdGcs = (S.banners || []).map((bn) => ({
      id: 'gc:' + bn.id,
      cat: 'gcs',
      grupo: 'GCs',
      title: bn.title,
      hint: (S.activeBanner === bn.id ? 'NO AR · ' : '') + (bn.subtitle || 'GC / Banner'),
      kw: 'gc banner ' + bn.title + ' ' + (bn.subtitle || ''),
      run: () => {
        if (S.activeBanner === bn.id) toggleBanner(bn.id);
        else { if (S.activeBanner) toggleBanner(S.activeBanner); toggleBanner(bn.id); }
      },
    }));
    const cmdMacros = (macrosMod?.list?.() || []).map((mac) => ({
      id: 'mac:' + mac.id,
      cat: 'acoes',
      grupo: 'Macros',
      title: mac.name,
      hint: 'Macro · ' + (mac.steps?.length || 0) + ' passos',
      kw: 'macro sequencia ' + mac.name,
      run: () => macrosMod?.run?.(mac.id),
    }));
    const cmdItens = [...cmdAcoes, ...cmdFontesAtivas, ...cmdMacros, ...cmdCenas, ...cmdGcs, ...cmdPaineis, ...cmdAtalhos];
    const cmdPorId = new Map(cmdItens.map((it) => [it.id, it]));
    const mruList = cmdMru();
    const mruSet = new Set(mruList);
    const cmdRecentes = mruList.map((id) => cmdPorId.get(id)).filter(Boolean).slice(0, 6);
    const cmdDestaques = cmdAcoes.filter((it) => it.featured);
    const suggestions = ['Cast AR', 'Fontes', 'Replay', 'Playout', 'MIDI', 'NDI', 'YouTube', 'Áudio'];

    modal(`<div class="cmd-palette">
      <div class="cmd-head">
        <span class="cmd-ico" aria-hidden="true">${ICO_SEARCH}</span>
        <input class="input cmd-input" id="cmd-input" placeholder="Buscar Cast AR, fonte, cena, GC, painel, MIDI ou ação…" autocomplete="off">
        <button type="button" class="cmd-clear" id="cmd-clear" title="Limpar busca" aria-label="Limpar busca" hidden>✕</button>
        <kbd>Esc</kbd>
      </div>
      <div class="cmd-filters" id="cmd-filters" role="tablist" aria-label="Filtrar resultados"></div>
      <div class="cmd-list" id="cmd-list" role="listbox"></div>
      <div class="cmd-footer" id="cmd-footer"></div>
    </div>`, {
      onMount(m, close) {
        const inp = $('#cmd-input', m);
        const clr = $('#cmd-clear', m);
        const filtersEl = $('#cmd-filters', m);
        const listEl = $('#cmd-list', m);
        const footEl = $('#cmd-footer', m);
        let ranked = [];
        let selIdx = 0;
        let activeCat = 'all';

        const runItem = (it) => {
          cmdTocar(it.id);
          close();
          it.run?.();
        };
        const matchesCat = (it) => activeCat === 'all' || it.cat === activeCat;

        const paintFilters = (baseList) => {
          const counts = new Map();
          for (const it of baseList) counts.set(it.cat, (counts.get(it.cat) || 0) + 1);
          filtersEl.innerHTML = CMD_CATS.map((c) => {
            const n = c.id === 'all' ? baseList.length : (counts.get(c.id) || 0);
            if (c.id !== 'all' && !n && activeCat !== c.id) return '';
            return `<button type="button" class="cmd-chip ${activeCat === c.id ? 'active' : ''}" data-cmd-cat="${c.id}" role="tab" aria-selected="${activeCat === c.id}">${esc(c.label)} <b>${n}</b></button>`;
          }).join('');
          $$('[data-cmd-cat]', filtersEl).forEach((b) => {
            b.onclick = () => {
              activeCat = b.dataset.cmdCat;
              selIdx = 0;
              paint();
              inp.focus();
            };
          });
        };

        const paint = () => {
          const raw = inp.value;
          clr.hidden = !raw;
          const q = cmdNorm(raw).trim();
          const terms = q ? q.split(/\s+/).filter(Boolean) : [];
          if (terms.length) {
            const matchedAll = cmdItens
              .map((it) => {
                let pts = cmdRank(it, terms);
                if (pts >= 0 && mruSet.has(it.id)) pts += 12;
                if (pts >= 0 && it.featured) pts += 8;
                return { it, pts, grupo: it.grupo };
              })
              .filter((x) => x.pts >= 0)
              .sort((a, b) => b.pts - a.pts || a.it.title.length - b.it.title.length);
            paintFilters(matchedAll.map((x) => x.it));
            ranked = matchedAll.filter((x) => matchesCat(x.it));
          } else {
            paintFilters(cmdItens);
            if (activeCat === 'all') {
              ranked = [
                ...cmdRecentes.map((it) => ({ it, pts: 0, grupo: 'Recentes' })),
                ...cmdDestaques.map((it) => ({ it, pts: 0, grupo: 'Em destaque' })),
                ...cmdFontesAtivas.slice(0, 6).map((it) => ({ it, pts: 0, grupo: 'Fontes ativas' })),
                ...cmdAcoes.filter((it) => !it.featured).slice(0, 12).map((it) => ({ it, pts: 0, grupo: 'Ações rápidas' })),
                ...cmdPaineis.map((it) => ({ it, pts: 0, grupo: 'Painéis' })),
              ];
            } else {
              ranked = cmdItens
                .filter((it) => matchesCat(it))
                .map((it) => ({ it, pts: 0, grupo: it.grupo }));
            }
          }
          if (!ranked.length) {
            listEl.innerHTML = `<div class="cmd-empty">
              <div>Nenhum resultado para “${esc(raw)}”. Experimente uma sugestão:</div>
              <div class="cmd-suggest">${suggestions.map((sg) => `<button type="button" data-cmd-sug="${esc(sg)}">${esc(sg)}</button>`).join('')}</div>
            </div>`;
            $$('[data-cmd-sug]', listEl).forEach((b) => {
              b.onclick = () => { activeCat = 'all'; inp.value = b.dataset.cmdSug; selIdx = 0; paint(); inp.focus(); };
            });
            footEl.innerHTML = '<span>↑↓ navegar · Enter abrir · Esc fechar</span><span>0 itens</span>';
            return;
          }
          if (selIdx >= ranked.length) selIdx = 0;
          let html = '';
          let lastG = null;
          const showGroups = !terms.length;
          ranked.forEach(({ it, grupo }, idx) => {
            if (showGroups && grupo && grupo !== lastG) {
              html += `<div class="cmd-group" role="presentation">${esc(grupo)}</div>`;
              lastG = grupo;
            }
            const title = terms.length ? cmdHl(it.title, terms) : esc(it.title);
            const hint = terms.length ? cmdHl(it.hint, terms) : esc(it.hint);
            html += `<button type="button" class="cmd-item ${idx === selIdx ? 'sel' : ''}" data-cat="${esc(it.cat || '')}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === selIdx}">
              <i class="cmd-dot" aria-hidden="true"></i>
              <div class="cmd-item-body"><strong>${title}</strong><small>${hint}</small></div>
              <div class="cmd-item-meta">${terms.length && grupo ? `<span class="cmd-tag">${esc(grupo)}</span>` : ''}${it.kbd ? `<kbd>${esc(it.kbd)}</kbd>` : ''}</div>
            </button>`;
          });
          listEl.innerHTML = html;
          footEl.innerHTML = `<span>↑↓ navegar · Enter abrir · Esc fechar</span><span>${ranked.length} ${ranked.length === 1 ? 'item' : 'itens'}</span>`;
          $$('[data-cmd-idx]', listEl).forEach((b) => {
            b.onclick = () => runItem(ranked[Number(b.dataset.cmdIdx)].it);
          });
          listEl.querySelector('.cmd-item.sel')?.scrollIntoView({ block: 'nearest' });
        };

        clr.onclick = () => { inp.value = ''; selIdx = 0; paint(); inp.focus(); };
        inp.oninput = () => { selIdx = 0; paint(); };
        inp.onkeydown = (e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (ranked.length) { selIdx = (selIdx + 1) % ranked.length; paint(); }
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (ranked.length) { selIdx = (selIdx - 1 + ranked.length) % ranked.length; paint(); }
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const chosen = ranked[selIdx];
            if (chosen) runItem(chosen.it);
          }
        };
        paint();
        setTimeout(() => inp.focus(), 10);
      },
    });
  }

  function applyDeckState() {
    const wrap = $('.stage-wrap');
    const btn = $('#btn-deck');
    if (!wrap || !btn) return;
    let collapsed = false;
    try { collapsed = localStorage.getItem('castdeck.deckCollapsed') === '1'; } catch { }
    wrap.classList.toggle('deck-collapsed', collapsed);
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.querySelector('span:last-child').textContent = collapsed ? 'Abrir deck' : 'Recolher deck';
    btn.querySelector('.deck-chev').textContent = collapsed ? '▸' : '▾';
  }

  let safeOn = false;
  function setSafeMode(next, { silent = false } = {}) {
    safeOn = !!next;
    comp.safe = safeOn;
    mixer.setSafeMuted(safeOn);
    $('#btn-safe')?.classList.toggle('on', safeOn);
    $('#btn-safe')?.setAttribute('aria-pressed', String(safeOn));
    if (!silent) {
      toast(safeOn ? 'Cena segura ativada: o programa e o áudio do PGM estão cobertos.' : 'Cena segura desativada: áudio do PGM restaurado.', safeOn ? 'warn' : 'ok');
    }
  }

  function openSafeConfig() {
    const fallback = safeCopy();
    const deleteAsset = (url) => {
      if (/^\/api\/dsk\/assets\//.test(String(url || ''))) {
        fetch(url, { method: 'DELETE' }).catch(() => { });
      }
    };
    const apply = (patch) => {
      const next = { ...(S.brand.safe || {}), ...patch };
      setBrand({ safe: next });
      saveStudio();
      if (tabOpen('brand')) renderBrandPanel();
    };
    const previewHTML = () => {
      const s = S.brand.safe || {};
      const title = s.title !== undefined ? s.title : fallback.title;
      const sub = s.subtitle !== undefined ? s.subtitle : fallback.subtitle;
      const badge = String(s.badge || '').trim();
      const showText = s.image ? s.showText === true : s.showText !== false;
      const showLogo = (!s.image && s.showLogo !== false) || (s.image && s.showLogo === true);
      const bgMode = s.bgMode || 'project';
      const bg = S.brand.background || {};
      let style = '';
      if (bgMode === 'solid') style = `background:${s.bgColor || '#0b0f1e'};`;
      else if (bgMode === 'gradient') style = `background:linear-gradient(135deg, ${s.bgColor || S.brand.color || '#7c5cff'}, ${s.bgColor2 || '#090d1a'});`;
      else if (bg.type === 'image') style = `background-image:url('${bg.value}');background-size:cover;background-position:center;`;
      else if (bg.type === 'color') style = `background:${bg.value};`;
      const fit = s.fit || 'cover';
      const fitCls = fit === 'contain' ? 'fit-contain' : fit === 'center' ? 'fit-center' : 'fit-cover';
      const pos = s.textPos || (s.image && fit === 'center' ? 'bottom' : 'center');
      const posCls = pos === 'top' ? 'pos-top' : pos === 'bottom' ? 'pos-bottom' : 'pos-center';
      const txtCol = s.textColor || '#ffffff';
      const accentCol = s.accentColor || S.brand.color || '#7c5cff';
      const logo = showLogo && S.brand.logo ? `<img class="safe-prev-logo" src="${S.brand.logo}" alt="">` : '';
      const imgHtml = s.image ? `<img class="safe-prev-img ${fitCls}" src="${s.image}" alt="">` : '';
      const txtHtml = showText
        ? `<div class="safe-prev-txt ${posCls}" style="color:${esc(txtCol)}">
             ${badge ? `<span class="safe-prev-badge" style="background:${esc(accentCol)}"><i></i>${esc(badge)}</span>` : ''}
             ${title ? `<b>${esc(title)}</b>` : ''}
             ${sub ? `<small style="color:${esc(txtCol)}">${esc(sub)}</small>` : ''}
           </div>`
        : '';
      return `<div class="safe-prev ${s.image ? 'has-img' : ''}" style="${style}">${imgHtml}${logo}${txtHtml}</div>`;
    };
    modal(`<div class="safe-config">
      <div class="safe-config-head">
        <div>
          <h3>Cartela Seguro</h3>
          <p class="sub">Personalize textos, cores ou envie um PNG (inclusive transparente) que cobre o programa em emergências e pausas.</p>
        </div>
      </div>
      <div class="safe-config-grid">
        <div class="safe-prev-wrap">
          <span class="safe-prev-lbl">Prévia ao vivo <small>(arraste um PNG aqui)</small></span>
          <div id="safe-prev" class="safe-prev-drop">${previewHTML()}</div>
        </div>
        <div class="safe-config-fields">
          <div class="safe-actions-row">
            <button class="btn sm primary" type="button" id="safe-upload">${icons.film}<span>Enviar PNG / Imagem</span></button>
            ${S.brand.logo ? `<button class="btn sm" type="button" id="safe-brand-logo">${icons.brand}<span>Usar logo</span></button>` : ''}
            <button class="btn sm ghost" type="button" id="safe-remove" ${S.brand.safe?.image ? '' : 'hidden'}>Remover imagem</button>
          </div>
          <div class="safe-row">
            <label class="field grow"><span>Fundo da cartela</span>
              <select class="input" id="safe-bgmode">
                <option value="project" ${(S.brand.safe?.bgMode || 'project') === 'project' ? 'selected' : ''}>Fundo do estúdio</option>
                <option value="gradient" ${S.brand.safe?.bgMode === 'gradient' ? 'selected' : ''}>Gradiente próprio</option>
                <option value="solid" ${S.brand.safe?.bgMode === 'solid' ? 'selected' : ''}>Cor sólida</option>
              </select>
            </label>
            <label class="field safe-fit"><span>Encaixe do PNG</span>
              <select class="input" id="safe-fit">
                <option value="cover" ${(S.brand.safe?.fit || 'cover') === 'cover' ? 'selected' : ''}>Preencher 16:9</option>
                <option value="contain" ${S.brand.safe?.fit === 'contain' ? 'selected' : ''}>Ajustar inteiro (PNG transp.)</option>
                <option value="center" ${S.brand.safe?.fit === 'center' ? 'selected' : ''}>Destaque central</option>
              </select>
            </label>
          </div>
          <div class="safe-colors-row" id="safe-colors-row" ${(S.brand.safe?.bgMode || 'project') === 'project' ? 'hidden' : ''}>
            <label class="field"><span>Cor 1</span><input class="safe-col-in" type="color" id="safe-bgcolor" value="${esc(S.brand.safe?.bgColor || S.brand.color || '#7c5cff')}"></label>
            <label class="field" id="safe-bg2-wrap" ${S.brand.safe?.bgMode === 'solid' ? 'hidden' : ''}><span>Cor 2</span><input class="safe-col-in" type="color" id="safe-bgcolor2" value="${esc(S.brand.safe?.bgColor2 || '#090d1a')}"></label>
            <label class="field"><span>Texto</span><input class="safe-col-in" type="color" id="safe-textcolor" value="${esc(S.brand.safe?.textColor || '#ffffff')}"></label>
            <label class="field"><span>Selo</span><input class="safe-col-in" type="color" id="safe-accent" value="${esc(S.brand.safe?.accentColor || S.brand.color || '#7c5cff')}"></label>
          </div>
          <div class="safe-row">
            <label class="check"><input type="checkbox" id="safe-showtext" ${(S.brand.safe?.image ? S.brand.safe?.showText === true : S.brand.safe?.showText !== false) ? 'checked' : ''}> <span>Mostrar textos</span></label>
            ${S.brand.logo ? `<label class="check"><input type="checkbox" id="safe-showlogo" ${(S.brand.safe?.image ? S.brand.safe?.showLogo === true : S.brand.safe?.showLogo !== false) ? 'checked' : ''}> <span>Mostrar logo</span></label>` : ''}
          </div>
          <div id="safe-text-fields">
            <div class="safe-row">
              <label class="field grow"><span>Etiqueta / selo (opcional)</span><input class="input" id="safe-badge" maxlength="28" value="${esc(S.brand.safe?.badge || '')}" placeholder="Ex.: VOLTAMOS JÁ"></label>
              <label class="field safe-fit"><span>Posição do texto</span>
                <select class="input" id="safe-textpos">
                  <option value="center" ${(S.brand.safe?.textPos || 'center') === 'center' ? 'selected' : ''}>Centro</option>
                  <option value="bottom" ${S.brand.safe?.textPos === 'bottom' ? 'selected' : ''}>Embaixo</option>
                  <option value="top" ${S.brand.safe?.textPos === 'top' ? 'selected' : ''}>Em cima</option>
                </select>
              </label>
            </div>
            <label class="field"><span>Título principal</span><input class="input" id="safe-title" maxlength="80" value="${esc(S.brand.safe?.title !== undefined ? S.brand.safe.title : fallback.title)}" placeholder="${esc(fallback.title)}"></label>
            <label class="field"><span>Subtítulo / mensagem</span><input class="input" id="safe-sub" maxlength="120" value="${esc(S.brand.safe?.subtitle !== undefined ? S.brand.safe.subtitle : fallback.subtitle)}" placeholder="${esc(fallback.subtitle)}"></label>
          </div>
          <p class="hint">Aceita PNG com fundo transparente, JPEG ou WebP. Quando ativo no botão Seguro, cobre o programa e silencia o áudio.</p>
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn ${safeOn ? 'danger' : ''}" type="button" id="safe-toggle-live">${safeOn ? '⏹ Tirar do PGM' : '▶ Testar no PGM'}</button>
        <span class="grow"></span>
        <button class="btn primary" type="button" data-close>Fechar</button>
      </div>
    </div>`, {
      onMount(m) {
        const repaint = () => {
          $('#safe-prev', m).innerHTML = previewHTML();
          $('#safe-remove', m).hidden = !S.brand.safe?.image;
          const mode = S.brand.safe?.bgMode || 'project';
          $('#safe-colors-row', m).hidden = mode === 'project';
          $('#safe-bg2-wrap', m).hidden = mode === 'solid';
        };
        const update = (patch) => { apply(patch); repaint(); };
        const uploadFile = async (file) => {
          if (!file) return;
          if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(file.name)) {
            return toast('Escolha um arquivo de imagem (PNG, JPEG, WebP ou GIF)', 'err');
          }
          try {
            const prevUrl = S.brand.safe?.image;
            const url = await readSafeImage(file);
            if (!url) return;
            const isPngLike = /png|webp|svg|gif/i.test(file.type) || /\.(png|webp|svg|gif)$/i.test(file.name);
            update({
              image: url,
              fit: S.brand.safe?.fit || (isPngLike ? 'contain' : 'cover'),
              showText: !!$('#safe-showtext', m)?.checked,
            });
            if (prevUrl && prevUrl !== url) deleteAsset(prevUrl);
            toast('Imagem da cartela Seguro atualizada!', 'ok');
          } catch (e) {
            toast('Não foi possível usar esta imagem: ' + e.message, 'err');
          }
        };
        $('#safe-upload', m).onclick = async () => uploadFile(await pickFile('image/*'));
        const dropZone = $('#safe-prev', m);
        dropZone.addEventListener('dragover', (e) => {
          if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
          e.preventDefault();
          dropZone.classList.add('drop-over');
        });
        dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drop-over'));
        dropZone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropZone.classList.remove('drop-over');
          const f = [...(e.dataTransfer?.files || [])].find((x) => /^image\//.test(x.type) || /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(x.name));
          if (f) uploadFile(f);
          else toast('Solte um arquivo de imagem PNG, JPEG ou WebP', 'err');
        });
        const brandLogo = $('#safe-brand-logo', m);
        if (brandLogo) {
          brandLogo.onclick = () => {
            deleteAsset(S.brand.safe?.image);
            update({ image: S.brand.logo, fit: 'contain', showText: true });
            $('#safe-showtext', m).checked = true;
            $('#safe-fit', m).value = 'contain';
          };
        }
        $('#safe-remove', m).onclick = () => {
          deleteAsset(S.brand.safe?.image);
          update({ image: null, showText: true });
          $('#safe-showtext', m).checked = true;
        };
        $('#safe-bgmode', m).onchange = (e) => update({ bgMode: e.target.value });
        $('#safe-fit', m).onchange = (e) => update({ fit: e.target.value });
        $('#safe-bgcolor', m).oninput = (e) => update({ bgColor: e.target.value });
        $('#safe-bgcolor2', m).oninput = (e) => update({ bgColor2: e.target.value });
        $('#safe-textcolor', m).oninput = (e) => update({ textColor: e.target.value });
        $('#safe-accent', m).oninput = (e) => update({ accentColor: e.target.value });
        $('#safe-showtext', m).onchange = (e) => update({ showText: e.target.checked });
        $('#safe-showlogo', m)?.addEventListener('change', (e) => update({ showLogo: e.target.checked }));
        $('#safe-textpos', m).onchange = (e) => update({ textPos: e.target.value });
        $('#safe-badge', m).oninput = (e) => update({ badge: e.target.value });
        $('#safe-title', m).oninput = (e) => update({ title: e.target.value });
        $('#safe-sub', m).oninput = (e) => update({ subtitle: e.target.value });
        const liveBtn = $('#safe-toggle-live', m);
        liveBtn.onclick = () => {
          setSafeMode(!safeOn);
          liveBtn.textContent = safeOn ? '⏹ Tirar do PGM' : '▶ Testar no PGM';
          liveBtn.classList.toggle('danger', safeOn);
        };
        repaint();
      },
    });
  }

  function bindToolsAndLayout() {
    setupToolsMenu();
    setupSendObs();
    setupObsUpdate();
    $('#btn-ready')?.addEventListener('click', openReadiness);
    $('#btn-deck')?.addEventListener('click', () => {
      const wrap = $('.stage-wrap');
      const next = !wrap.classList.contains('deck-collapsed');
      try { localStorage.setItem('castdeck.deckCollapsed', next ? '1' : '0'); } catch { }
      applyDeckState();
    });

    // No celular deitado o deck vira abas: uma faixa de cada vez, com alvos
    // grandes, em vez de cinco linhas espremidas cortadas pela barra inferior.
    $('#deck-tabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-deck-tab]');
      if (!btn) return;
      const wrap = $('.stage-wrap');
      const tab = btn.dataset.deckTab;
      if (!wrap || !tab) return;
      wrap.dataset.deckTab = tab;
      $$('#deck-tabs [data-deck-tab]').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', String(on));
      });
    });
    $('#btn-safe-cfg')?.addEventListener('click', openSafeConfig);
    $('#btn-safe')?.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openSafeConfig();
    });
    $('#btn-safe')?.addEventListener('click', (e) => {
      if (e.shiftKey) {
        openSafeConfig();
        return;
      }
      setSafeMode(!safeOn);
    });
    $('#btn-cmd')?.addEventListener('click', openCommandPalette);
    liveSafety = createLiveSafety({ S, mixer, $, esc, toast, toggleHostMic: () => $('#c-mic')?.click(), setSafeMode, isSafeOn: () => safeOn, openAudioTab: () => openSideTab('audio') });
    liveSafety.mount();
    macrosMod = createMacros({
      S, $, esc, toast, modal, confirmDialog, saveStudio,
      getProductionScenes: () => productionScenes, toggleBanner, mixer, setSafeMode,
      playPad: async (idx, _lbl, targetId) => {
        try {
          if (!music) return;
          if (!music.padSamples?.length) await music.restorePad?.();
          const sample = targetId ? music.padSamples?.find((s) => s.id === targetId) : music.padSamples?.[idx];
          if (sample?.id) music.playPad?.(sample.id);
        } catch {}
      },
      setBgmVolume: (v) => (music?.setVolume ? music.setVolume(v) : mixer?.setVolume?.('music:ambient', v)),
      setBgmMuted: (on) => (music?.setMuted ? music.setMuted(on) : mixer?.setMuted?.('music:ambient', on)),
    });
    prompterMod = createTeleprompter({ S, $, esc, toast, modal, saveStudio });
    stingerMod = createStinger({ S, comp, mixer, $, esc, toast, modal, saveStudio, api });
    const _openTemplates = () => openTemplatesModal({
      S, $, esc, toast, modal, confirmDialog, saveStudio,
      onApplied: () => { productionScenes?.render?.(); if (tabOpen('banners')) renderBannersPanel(); if (tabOpen('brand')) renderBrandPanel(); },
      openVertical: () => { if (!S.brand?.vOn) $('#btn-vertical')?.click(); },
    });
    $('#sq-open-macros')?.addEventListener('click', () => macrosMod?.openManager?.());
    $('#sq-open-templates')?.addEventListener('click', _openTemplates);
    $('#sq-open-prompter')?.addEventListener('click', () => prompterMod?.open?.());
    $('#sq-open-stinger')?.addEventListener('click', () => stingerMod?.openModal?.());
    window.addEventListener('pagehide', () => liveSafety?.destroy?.());
    window.__castdeck = Object.assign(window.__castdeck || {}, { openMacros: () => macrosMod?.openManager?.(), openTemplates: _openTemplates, openTeleprompter: () => prompterMod?.open?.(), openStinger: () => stingerMod?.openModal?.(), triggerStinger: (cb) => stingerMod?.trigger?.(cb), stinger: stingerMod, liveSafety });
    document.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCommandPalette();
        return;
      }
      if (e.defaultPrevented || e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.modal-back')) return;
      e.preventDefault();
      openShortcuts();
    });
    applyDeckState();
    updateReadyChip();
    setInterval(() => { if (!document.hidden) updateReadyChip(); }, 2500);
  }

  bindToolsAndLayout();
  floatWins = createFloatWins({
    $,
    $$,
    tabs: TAB_GROUPS.flatMap((g) => g.tabs),
    renderTab: (tab) => renderTabContent(tab),
    onDock: (tab) => switchTab(tab),
    onOpen: () => markFloating(),
    toast,
  });
  window.__castdeck.floatWins = floatWins;
  window.__castdeck.switchTab = switchTab;
  $('#btn-detach').onclick = () => (floatWins.has(S.tab) ? floatWins.close(S.tab) : detachCurrent());
  $$('.subtabs .tab').forEach((b) => b.addEventListener('dblclick', () => detachCurrent(b.dataset.tab)));
  $$('.grp').forEach((g) => {
    g.addEventListener('dblclick', () => {
      const gid = g.dataset.group;
      const tab = lastTabOf[gid] || TAB_GROUPS.find((x) => x.id === gid)?.tabs[0]?.[0];
      if (tab) detachCurrent(tab);
    });
  });
  // medidores à vista (VU do programa + nível/mudo em cada miniatura), estilo painel de hardware
  meters = createMeters({ S, mixer, $, icons, getTiles: () => tileEls });
  meters.mount();
  window.__castdeck.meters = meters;
  // cenas rápidas F1–F6: guardam layout + palco + banner num toque
  scenes = createScenes({ S, comp, $, esc, toast, modal, promptDialog, confirmDialog, saveStudio, setStage, setSolo, setLayout, toggleBanner, getSwitcher: () => switcher, isRebound: (id) => isShortcutRebound(id), onChange: () => { shortcutCacheAt = 0; publishApiActions(true); } });
  scenes.mount();
  window.__castdeck.scenes = scenes;
  // Cenas de produção (OBS/vMix): composição por cena + programa/prévia + corte/dissolve.
  productionScenes = createProductionScenes({
    S,
    comp,
    $,
    toast,
    modal,
    promptDialog,
    confirmDialog,
    saveStudio,
    setStage,
    setLayout,
    setSolo,
    toggleBanner,
    setTakeNull: () => {
      if (S.take === null) return;
      const prev = S.take;
      S.take = null;
      comp.take = null;
      S.pvw = null;
      applyAir(prev);
    },
    renderTiles,
    renderStagebar,
    renderLayouts,
    syncTally: () => switcher?.syncTally(),
    getSwitcher: () => switcher,
    getMixer: () => mixer,
    openAudioTab: () => openSideTab('audio'),
    openProjector: (src) => projectors?.openDialog?.(src),
    toggleHostMic: () => $('#c-mic')?.onclick?.(),
    isRebound: (id) => isShortcutRebound(id),
    controls: {
      getMidi: () => midiCtrl,
      getHotkey: (id) => (hotkeyMap[id] ? hotkeyPretty(hotkeyMap[id]) : ''),
      getDefaultHotkey: (id) => {
        const a = shortcutActions().find((x) => x.id === id);
        return a?.key ? hotkeyPretty(a.key) : '';
      },
      isCustomHotkey: (id) => Boolean(hotkeyMap[id]),
      startHotkeyLearn: (id, onDone) => startInlineHotkeyLearn(id, onDone),
      stopHotkeyLearn: () => stopInlineHotkeyLearn(),
      clearHotkey: (id) => {
        if (!hotkeyMap[id]) return false;
        delete hotkeyMap[id];
        saveHotkeys();
        publishApiActions(true);
        return true;
      },
      openMidi: () => midiCtrl?.open?.(),
      openHotkeys: () => openHotkeyEditor(),
    },
    openAddSourcePanel: (scene) => { pendingAddScene = scene?.id ? { sceneId: scene.id, at: Date.now() } : null; openAddCamera(); },
    getBackgroundOptions: () => {
      const nice = (v) => String(v || '').split('/').pop().replace(/\.[^.]+$/, '') || 'Imagem';
      const built = BUILTIN_BG.filter((x) => x.type === 'image').map((x) => ({ type: 'image', value: x.value, label: nice(x.value), custom: false }));
      const custom = (S.brand.customBackgrounds || []).map((v, i) => ({ type: 'image', value: v, label: `Enviada ${i + 1}`, custom: true }));
      return [...built, ...custom];
    },
    uploadSceneBg: async (file) => {
      try {
        const d = await readBackground(file);
        if (!d || d === 'data:,') { toast('Não foi possível carregar a imagem.', 'err'); return null; }
        let list = [...(S.brand.customBackgrounds || []), d].slice(-8);
        const budget = 1_250_000;
        let total = list.reduce((n, x) => n + String(x).length, 0);
        while (list.length > 1 && total > budget) total -= String(list.shift()).length;
        setBrand({ customBackgrounds: list });
        return { type: 'image', value: d };
      } catch (err) {
        toast('Erro ao ler imagem de fundo.', 'err');
        return null;
      }
    },
    gfx: {
      quickBanner: () => gcQuick(),
      editBanner: (id) => editBanner(id),
      duplicateBanner: (id) => {
        const src = S.banners.find((x) => x.id === id);
        if (!src) return;
        S.banners.splice(S.banners.indexOf(src) + 1, 0, { ...src, id: Math.random().toString(36).slice(2, 9), title: src.title + ' (cópia)' });
        saveStudio();
        renderGcBar();
        if (tabOpen('banners')) renderBannersPanel();
      },
      deleteBanner: (id) => deleteBannerById(id),
      restoreDeletedBanner: () => restoreLastDeletedBanner(),
      deletedBannerCount: () => deletedBanners.length,
      renderGcBar: () => renderGcBar(),
      openGraphicsTab: () => openSideTab('banners'),
      getWidgets: () => widgets,
      getDsk: () => dsk,
      getCaptions: () => captions,
      clearOverlays: () => clearAllGcsAndOverlays(),
    },
    onSelectChange: () => syncTransforms(),
    onChange: () => {
      shortcutCacheAt = 0;
      publishApiActions(true);
    },
  });
  productionScenes.mount();
  pvwTransform = createMonitorTransformOverlay({
    container: $('.sw-pvw'),
    cv: $('#sw-pvw-canvas'),
    target: 'pvw',
    getView: () => switcher?.getPreviewView?.(),
    getScenes: () => productionScenes,
    isEnabled: () => !!S.switcher && S.pvwMode === 'scene' && !comp.fade && !S.ftb,
    isSwitcherOn: () => !!S.switcher,
    onContextMenu: (e, info) => productionScenes?.openMonitorContextMenu?.(e, info),
  });
  pgmTransform = createMonitorTransformOverlay({
    container: $('#program'),
    cv: $('#program-canvas'),
    target: 'pgm',
    getView: () => comp,
    getScenes: () => productionScenes,
    // Habilitado também no modo PGM (quando uma cena está no ar) para duplo clique = tela cheia igual ao Palco.
    isEnabled: () => S.take === null && comp.take == null && !S.solo && !comp.solo && !comp.fade && !S.ftb,
    isSwitcherOn: () => !!S.switcher,
    onContextMenu: (e, info) => productionScenes?.openMonitorContextMenu?.(e, info),
  });
  midiCtrl = createMidiController({
    getActions: () => shortcutActions(),
    runAction: (id, meta) => runShortcut(id, meta),
    modal,
    esc,
    toast,
  });
  midiCtrl.autoStart();
  syncTransforms();
  window.__castdeck.productionScenes = productionScenes;
  const scenePlaylists = createScenePlaylists({
    S, comp, mixer, $, esc, toast, modal, api, saveStudio, setAutoplay: (on) => setBrand({ autoPlayMedia: !!on }), renderTiles, studioId,
    onSceneCut: (scId) => productionScenes?.activateById?.(scId, { cut: false }),
    addNewSourceToScene: (scId, srcId) => productionScenes?.ensureSourceInScene?.(scId, srcId),
    removeSource: (id) => removeSource(id),
    onAudioChange: () => {
      try { deckSig = null; tickDeck(); } catch { }
      try { renderAudioPanel(); } catch { }
    },
    onRestored: () => {
      try { productionScenes?.syncActive?.(); } catch { }
      try { syncMediaProgramRoutes(); } catch { }
      try { productionScenes?.render?.(); } catch { }
      try { renderTiles(); } catch { }
      try { deckSig = null; tickDeck(); } catch { }
      try { renderAudioPanel(); } catch { }
    },
  });
  window.__castdeck.scenePlaylists = scenePlaylists;
  window.__castdeck._plRestored = false;
  Promise.resolve(scenePlaylists.restore(S.brand.scenePlaylists || []))
    .catch((e) => console.warn('[scenePlaylists] falha ao restaurar:', e))
    .finally(() => { window.__castdeck._plRestored = true; });
  window.__castdeck.clearAllGcsAndOverlays = clearAllGcsAndOverlays;
  window.__castdeck.markMediaIn = markMediaIn;
  window.__castdeck.markMediaOut = markMediaOut;
  window.__castdeck.clearMediaTrim = clearMediaTrim;
  window.__castdeck.flushStudio = flushStudio;
  window.__castdeck.setBrand = setBrand;
  window.__castdeck.midi = midiCtrl;
  window.__castdeck.transforms = { sync: syncTransforms, get pvw() { return pvwTransform; }, get pgm() { return pgmTransform; } };
  window.__castdeck.raffle = raffle;
  // DSK 1 e 2: camadas por cima do programa, iguais no modo Estúdio e na mesa de corte
  dsk = createDsk({ S, comp, mixer, $, $$, esc, toast, modal, api, studioId, saveStudio, onChange: applyDskAir });
  window.__castdeck.dsk = dsk;
  breaks = createBreaks({
    S, $, $$, esc, toast, setBrand, mediaList, playMedia,
    setStage, setSolo, setLayout, renderTiles, renderLayouts, switcher,
    toggleMic: () => $('#c-mic')?.onclick?.(),
    toggleSafe: (v) => setSafeMode(v),
    fmtClock,
    onStateChange: () => {
      if (tabOpen('playout')) breaks.renderPlayoutSection($('#pl-breaks'));
    },
  });
  window.__castdeck.breaks = breaks;
  cameras = createCameraPanel({
    S,
    getSig: () => sig,
    modal,
    getDevices: () => listDevices({ cached: true }),
    getInterface: (id) => getCameraInterface(id),
    onVideoDevice: (id, deviceId) => setCameraVideoInterface(id, deviceId),
    onAudioDevice: (id, deviceId) => setCameraAudioInterface(id, deviceId),
    onAddCamera: () => openAddCamera(),
  });
  window.__castdeck.cameras = cameras;
  ptz = createPtzHud({
    S,
    getSig: () => sig,
    applyAdjust: (id, adjust) => {
      const src = S.sources.get(id);
      if (!src) return;
      setSourceAdjust(src, normalizeAdjust(adjust));
      S.brand.sourceAdjust = { ...(S.brand.sourceAdjust || {}), [id]: src.adjust };
      saveStudio();
    },
  });
  ptz.mount();
  window.__castdeck.ptz = ptz;

  // fontes locais
  addVideoSource('host:cam', S.local.cam, { kind: 'camera', label: S.local.name, ownerId: 'host', camOff: !S.local.camOn || !S.local.cam });
  if (S.local.mic) {
    mixer.addStream('host:mic', S.local.mic, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
    mixer.setMuted('host:mic', !S.local.micOn, { save: false });
  }
  setStage(['host:cam']);
  // Se o host entrou antes de a câmera abrir no lobby, aproveita a mesma promessa (não abre outra getUserMedia,
  // que conflitaria com a permissão pendente).
  if ((!S.local.cam || !S.local.mic) && S.local.media) {
    S.local.media
      .then(({ camStream, micStream }) => {
        if (camStream && !S.local.cam) {
          S.local.cam = camStream;
          camStream.getVideoTracks().forEach((t) => (t.enabled = S.local.camOn));
          addVideoSource('host:cam', camStream, { kind: 'camera', label: S.local.name, ownerId: 'host', camOff: !S.local.camOn });
          renderControls();
        }
        if (micStream && !S.local.mic) {
          S.local.mic = micStream;
          mixer.addStream('host:mic', micStream, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
          mixer.setMuted('host:mic', !S.local.micOn, { save: false });
          renderControls();
        }
      })
      .catch(() => { });
  }

  initAccordions();
  social = createSocial({ getComp: () => comp, toast, h, esc, $, $$, onVote: (m) => { widgets.onChatMessage(m); raffle?.onChatMessage?.(m); } });
  window.__castdeck.social = social;
  social.boot();
  applyBannerRotation();
  bindUI();
  initHotkeys();
  bindProgramDrag();
  installStageFileDrop();
  renderStagebar();
  renderControls();
  renderLayouts();
  renderGcBar();
  initResizers($('.studio'));
  setInterval(tickDeck, 300);
  initVerticalDock();
  switchTab('media');
  extras = createExtras({
    S, studioId, api, $, $$, esc, toast, modal, fmtBytes, listDevices, getCamera, getMic,
    mixer: () => mixer, addVideoSource, removeSource, setStage, setSolo, addMediaFile, applyName,
    toggleBanner, stopScreen, renderMediaPanel, renderAudioPanel,
    onRestoreProgress: (p) => updateRestoreStatus(p),
  });
  window.__castdeck.extras = extras;
  ingest = createIngest({
    S, studioId, api, $, esc, toast, modal, copyText, qrSvg,
    mixer: () => mixer, addVideoSource, removeSource, renderAudioPanel,
    getIfb: () => ifb, confirmDialog,
  });
  window.__castdeck.ingest = ingest;
  wireless = createWireless({
    studioId, api, $, esc, toast, modal, ingest, confirmDialog,
    onCaptureWindow: () => startScreen('screen'),
  });
  window.__castdeck.wireless = wireless;
  omt = createOmt({ api, $, esc, toast, modal, ingest, removeSource });
  window.__castdeck.omt = omt;
  browserSources = createBrowserSources({
    S, comp, api, mixer, addVideoSource, removeSource, modal, esc, studioId, toast, saveStudio,
  });
  window.__castdeck.browserSources = browserSources;
  autoFrame = createAutoFrame({
    S, comp, mixer, addVideoSource, setStage, saveStudio, renderTiles, modal, esc, toast, confirmDialog,
    onShortcut: (id) => cutAutoSource(id),
    onAutoCut: (id) => showAutoSource(id),
    onOpenMultiviewer: () => setStageView('multi'),
  });
  $('#btn-switcher')?.addEventListener('click', () => setTimeout(() => { if (mvHandle) setStageView('multi'); }, 120));
  window.__castdeck.autoFrame = autoFrame;
  connectSignaling();
  setInterval(uiTick, 100);
  extras.restore()
    .then((n) => {
      finishRestoreStatus(true, n ? `${n} ${n === 1 ? 'item restaurado' : 'itens restaurados'}.` : '');
      ytResume();
    })
    .catch((e) => {
      finishRestoreStatus(false, e.message);
      toast('Não foi possível restaurar a sessão: ' + e.message, 'err');
    });
  ingest.restore().catch(() => { });
  browserSources.restore().catch(() => { });
  autoFrame.restore({ openMv: true });
  applyPip();

  window.addEventListener('beforeunload', (e) => {
    multiRec?.shutdown();
    if (S.live || S.vlive) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => music?.closePadWindow?.());
}

const VERT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/></svg>';
// PIP (picture-in-picture): quadro menor no canto de um quadro maior
const PIP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2.5"/><rect x="12" y="11" width="8" height="7" rx="1.5" fill="currentColor" stroke="none"/></svg>';
// mesa de corte: dois monitores e um T-bar
const SW_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="9" height="7" rx="1.5"/><rect x="13" y="4" width="9" height="7" rx="1.5"/><path d="M5 15h14M12 15v6M9 21h6"/></svg>';
// painel lateral: moldura com a coluna da direita + seta (gira 180° no modo ícones via CSS)
const SIDE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/><path class="chev" d="M8 9l3 3-3 3"/></svg>';

// ---------- Painel lateral recolhível (trilho de ícones) ----------
// Como os docks do OBS/vMix: no modo ícones o painel vira um trilho estreito e cada ícone abre a seção
// por cima do palco, sem roubar largura dos monitores. A preferência é salva separada por modo: a mesa
// de corte começa recolhida (precisa de largura para PRÉVIA + PROGRAMA) e o modo Estúdio começa aberto.
const SIDE_KEY = 'castdeck.sideMini';
function sidePrefs() {
  try {
    return JSON.parse(localStorage.getItem(SIDE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function setSideMini(on, { save = true } = {}) {
  const st = $('.studio');
  if (!st) return;
  st.classList.toggle('side-mini', !!on);
  st.classList.remove('side-fly');
  const b = $('#btn-side-mini');
  if (b) {
    b.setAttribute('aria-pressed', String(!!on));
    b.title = on ? 'Expandir o painel ao lado' : 'Recolher o painel em ícones (economiza espaço)';
  }
  if (save) {
    const p = sidePrefs();
    p[S.switcher ? 'switcher' : 'studio'] = !!on;
    try {
      localStorage.setItem(SIDE_KEY, JSON.stringify(p));
    } catch { }
  }
  // o palco muda de largura: compositor/monitores recalculam
  window.dispatchEvent(new Event('resize'));
}
function setSideClosed(on, { save = false } = {}) {
  const st = $('.studio');
  if (!st) return;
  st.classList.toggle('side-closed', !!on);
  if (on) st.classList.remove('side-fly');
  const b = $('#btn-side-mini');
  if (b && on) b.setAttribute('aria-pressed', 'false');
  syncPanelState();
  window.dispatchEvent(new Event('resize'));
}

function syncPanelState() {
  const st = $('.studio');
  const open = st?.classList.contains('panel-open');
  const closed = st?.classList.contains('side-closed');
  const side = $('#side');
  const b = $('#btn-panel');
  if (b) {
    b.setAttribute('aria-expanded', String(!closed));
    b.title = closed ? 'Abrir painel de controle (mídia, banners, jornal...)' : 'Fechar o painel de controle';
  }
  // Semântica de diálogo + gestão de foco apenas na GAVETA (position:fixed), não no painel fixo do desktop.
  if (side) {
    const isDrawer = getComputedStyle(side).position === 'fixed';
    if (isDrawer) {
      side.setAttribute('role', 'dialog');
      side.setAttribute('aria-modal', open ? 'true' : 'false');
      side.setAttribute('aria-label', 'Painel de Controle');
      if (!side.hasAttribute('tabindex')) side.setAttribute('tabindex', '-1');
    } else {
      side.removeAttribute('role');
      side.removeAttribute('aria-modal');
    }
    if (open && isDrawer) {
      requestAnimationFrame(() => {
        const alvo = side.querySelector('.subtabs .tab:not([hidden]), .side-quick-strip button, .side-body');
        (alvo || side).focus?.();
      });
    } else if (!open && side.contains(document.activeElement)) {
      b?.focus?.();
    }
  }
}
function applySideForMode(sw) {
  const v = sidePrefs()[sw ? 'switcher' : 'studio'];
  setSideMini(v ?? !!sw, { save: false });
  // O painel começa recolhido na trilha de ícones (como antes), mas nunca
  // totalmente escondido: basta clicar para expandir e ver as abas.
  if (!sideBootstrapped) {
    setSideClosed(false, { save: false });
    if (v == null) setSideMini(true, { save: true });
    sideBootstrapped = true;
  } else if (sw) {
    setSideClosed(false, { save: false });
  }
  syncPanelState();
}
function updateModeHint(on) {
  const hint = $('#mode-hint');
  if (hint) {
    hint.textContent = on ? 'Mesa PGM · take/Cena · prévia' : 'Estúdio · palco/Solo';
    hint.title = on
      ? 'Mesa de corte: o PGM é o take; sem take, é a Cena (palco/Solo); a prévia é independente.'
      : 'Modo Estúdio: o PGM é o palco/layout; tela cheia é o Solo; não existe take.';
    hint.classList.toggle('on', !!on);
  }
  const studioBtn = $('#btn-mode-studio');
  const swBtn = $('#btn-switcher');
  studioBtn?.classList.toggle('active', !on);
  swBtn?.classList.toggle('active', !!on);
  studioBtn?.setAttribute('aria-pressed', String(!on));
  swBtn?.setAttribute('aria-pressed', String(!!on));
  // Se o painel de mídia estiver aberto, o rótulo do follow acompanha o modo sem re-renderizar tudo.
  const follow = $('#pl-follow');
  const followLabel = follow?.closest('label')?.querySelector('span');
  if (followLabel) followLabel.textContent = on ? 'Seguir no PGM' : 'Seguir no palco';
  if (follow?.closest('label')) {
    follow.closest('label').title = on
      ? 'Mesa: o próximo vídeo assume o take do PGM quando o atual termina'
      : 'Estúdio: o próximo vídeo assume o Solo ou o slot do palco quando o atual termina';
  }
}
// abre uma seção no painel flutuante (modo ícones), na gaveta mobile, ou só troca a aba (painel fixo)
function openSideTab(tab) {
  try {
    // MRU da busca rápida (local, sem dependência de helper externo)
    const k = 'castdeck.cmd.mru.v1';
    const id = 'tab:' + tab;
    const l = JSON.parse(localStorage.getItem(k) || '[]').filter((x) => typeof x === 'string' && x !== id);
    l.unshift(id);
    localStorage.setItem(k, JSON.stringify(l.slice(0, 12)));
  } catch { }
  const st = $('.studio');
  const side = $('#side');
  if (side && getComputedStyle(side).position !== 'fixed' && st?.classList.contains('side-closed')) {
    setSideMini(false, { save: false });
    setSideClosed(false, { save: false });
  }
  const isDrawer = !!(side && getComputedStyle(side).position === 'fixed');
  const alreadyAudio = isDrawer && st?.classList.contains('panel-open') && $(`#side .tab.active[data-tab="${tab}"]`);
  if (alreadyAudio) {
    // Segundo toque no mesmo atalho fecha a gaveta no mobile
    st.classList.remove('panel-open');
    syncPanelState();
    return;
  }
  switchTab(tab);
  if (st?.classList.contains('side-mini')) {
    st.classList.add('side-fly');
    const grp = TAB_GROUPS.find((g) => g.tabs.some(([id]) => id === tab));
    $('#side-fly-title').textContent = grp?.short || grp?.label || '';
  } else if (isDrawer) {
    // No mobile o painel vira gaveta fixa; abrir a aba precisa revelar a gaveta
    st?.classList.add('panel-open');
    syncPanelState();
  }
}
function closeSideFly() {
  $('.studio')?.classList.remove('side-fly');
}
// No celular/tablet o painel é uma gaveta por cima do palco: além de tocar fora, agora há um ✕ explícito
// (antes só dava para fechar tocando no fundo, o que não é descobrível).
function closePanelDrawer() {
  const st = $('.studio');
  if (!st?.classList.contains('panel-open')) return;
  st.classList.remove('panel-open');
  syncPanelState();
}
// foco no vertical: expandir / recolher
const FOCUS_ICONS = [
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>',
];

function applyPreset() {
  const p = S.system.presets[S.preset];
  // O sinal para o OBS/vMix/gravação é composto em pelo menos 1080p no horizontal,
  // independente do preset de transmissão (720p/1080p). O bitrate do WebRTC para o
  // OBS é altíssimo (ver outputs.js), então a imagem chega sem artefatos de compressão.
  const compW = p.vertical ? p.width : Math.max(p.width, 1920);
  const compH = p.vertical ? p.height : Math.max(p.height, 1080);
  comp.setSize(compW, compH);
  browserSources?.applyPreset?.(p);
  if (ticker) ticker.postMessage(1000 / p.fps);
  // A prévia da mesa acompanha o mesmo fps do PGM (30/60), não fica em 15.
  switcher?.setPreviewFps(p.fps);
  // O retorno acompanha o preset da mesa (mínimo 30) sem recriar track/peer.
  for (const g of S.guests.values()) {
    g.view?.setFps(p.fps);
    if (g.videoSender) {
      const target = guestReturnTarget(g.quality?.quality ?? 3);
      if (target !== g.returnBps) {
        g.returnBps = target;
        const profile = hostReturnProfile(callQualityId());
        if (profile) g.peer.setMaxBitrate(g.videoSender, target, { degradationPreference: profile.degradation, maxFramerate: guestReturnFps() }).catch(() => { });
        else g.peer.setMaxBitrate(g.videoSender, target).catch(() => { });
      }
    }
  }
}

let speakerModeBusy = false;
async function applySpeakerMode(safe) {
  if (speakerModeBusy) return;
  speakerModeBusy = true;
  try {
    if (safe) mixer.setListenProgram(false);
    if (S.local.mic) {
      const mic = await getMic(loadPrefs().micId, { echoSafe: !!safe });
      const old = S.local.mic;
      S.local.mic = mic;
      mixer.addStream('host:mic', mic, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
      mixer.setMuted('host:mic', !S.local.micOn, { save: false });
      old?.getTracks?.().forEach((t) => t.stop());
    }
    toast(safe
      ? 'Modo caixa de som: AEC forçado e “Ouvir programa” desligado.'
      : 'Modo caixa desligado. O microfone volta à configuração normal.', 'ok');
  } catch (e) {
    toast('Não foi possível aplicar o modo caixa: ' + e.message, 'err');
  } finally {
    speakerModeBusy = false;
  }
}

function startRenderLoop() {
  // Timer em Worker: não é estrangulado quando a janela perde o foco (rAF seria).
  // O próximo quadro só é agendado depois do ACK do anterior: se o render atrasar,
  // a fila não cresce e o app não acumula frames para "explodir" depois.
  const src = `let t=null,ms=33,waiting=false;
    const arm=()=>{clearTimeout(t);t=setTimeout(()=>{waiting=true;postMessage(0)},ms)};
    onmessage=e=>{const d=e.data;if(d==='ack'){waiting=false;arm()}else{ms=Math.max(1,Number(d)||33);if(!waiting)arm()}};`;
  ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  ticker.onmessage = () => {
    try {
      // Isola cada subsistema: um erro no DSK/convidado/vertical não impede o PGM de desenhar.
      const safe = (label, fn) => {
        try {
          fn();
        } catch (e) {
          console.warn('[render]', label, e);
        }
      };
      safe('pgm', () => comp.render());
      if (vview && (S.brand.vOn || S.vlive || S.vstarting || S.vOut)) safe('vertical', () => vview.render());
      for (const g of S.guests.values()) safe(`guest:${g.id}`, () => g.view?.render());
      safe('switcher', () => switcher?.render());
      safe('xf', () => syncTransforms());
      if (S.switcher) {
        safe('scene-tile', () => sceneTileView?.render());
        safe('scene-thumbs', () => productionScenes?.renderThumbs?.());
      }
      safe('auto', () => autoVoice?.tick());
      renderFrames++;
      const now = performance.now();
      if (!renderWindowStart) renderWindowStart = now;
      if (now - renderWindowStart >= 1000) {
        renderFps = Math.round((renderFrames * 1000) / (now - renderWindowStart));
        renderFrames = 0;
        renderWindowStart = now;
      }
    } finally {
      // Mesmo se o PGM falhar, libera o próximo quadro; o erro fica no log e a UI não congela.
      ticker.postMessage('ack');
    }
  };
  ticker.postMessage(1000 / S.system.presets[S.preset].fps);
  setInterval(() => plugins?.publicarEventos?.(), 2000);
}

// Recuperação não destrutiva da câmera do host: nada de parar o track sozinho.
// Se o track terminar ou mutar, mostra "Reabrir câmera"; o áudio continua no ar.
let camWatchCleanup = null;
let camWatchTimer = null;
function setCamRecovery(on) {
  const btn = $('#c-cam-recover');
  if (!btn) return;
  const wasHidden = btn.hidden;
  btn.hidden = !on;
  $('#c-cam')?.classList.toggle('cam-warning', !!on);
  if (on && wasHidden) toast('A câmera parou de enviar imagem. O áudio continua; use "Reabrir câmera" quando quiser.', 'err');
}
function watchHostCamera() {
  camWatchCleanup?.();
  const tracks = S.local.cam?.getVideoTracks?.() || [];
  const refresh = () => {
    const t = tracks[0];
    const bad = !!S.local.camOn && (!t || t.readyState === 'ended' || t.muted);
    setCamRecovery(bad);
  };
  const onChange = () => refresh();
  for (const t of tracks) {
    t.addEventListener('ended', onChange);
    t.addEventListener('mute', onChange);
    t.addEventListener('unmute', onChange);
  }
  camWatchCleanup = () => {
    clearInterval(camWatchTimer);
    camWatchTimer = null;
    for (const t of tracks) {
      t.removeEventListener('ended', onChange);
      t.removeEventListener('mute', onChange);
      t.removeEventListener('unmute', onChange);
    }
  };
  // track.stop() não dispara "ended" em todos os navegadores; polling leve só para
  // mostrar o aviso, sem tocar no stream. Nunca reinicia a câmera sozinho.
  clearInterval(camWatchTimer);
  camWatchTimer = setInterval(refresh, 1500);
  refresh();
}
async function reopenHostCamera() {
  const btn = $('#c-cam-recover');
  if (btn) btn.disabled = true;
  const old = S.local.cam;
  try {
    let cam;
    try {
      cam = await getCamera(loadPrefs().camId, loadPrefs().quality);
    } catch (first) {
      // Se o track antigo está morto/mudo, libera e tenta uma vez; se ainda está vivo, não o derruba.
      const oldLive = old?.getVideoTracks?.().some((t) => t.readyState === 'live' && !t.muted);
      if (oldLive) throw first;
      old?.getTracks?.().forEach((t) => t.stop());
      S.local.cam = null;
      cam = await getCamera(loadPrefs().camId, loadPrefs().quality);
    }
    S.local.camOn = true;
    S.local.cam = cam;
    cam.getVideoTracks().forEach((t) => (t.enabled = true));
    addVideoSource('host:cam', cam, { kind: 'camera', label: S.local.name, ownerId: 'host', camOff: false });
    old?.getTracks?.().forEach((t) => t.stop());
    savePrefs({ camOn: true });
    renderControls();
    toast('Câmera reaberta.', 'ok');
  } catch (e) {
    setCamRecovery(true);
    toast('Não foi possível reabrir a câmera: ' + e.message, 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// =====================================================================
// Fontes e palco
// =====================================================================
function applySourceAdjust(s) {
  const a = S.brand?.sourceAdjust?.[s.id];
  if (a && !s.adjust) s.adjust = normalizeAdjust(a);
  return s;
}

// O compositor mantém um objeto de fonte próprio; o ajuste precisa ser copiado para ele,
// senão o preview do modal muda mas o programa continua no enquadramento antigo.
function setSourceAdjust(s, adjust) {
  s.adjust = adjust || null;
  if (!comp) return;
  comp.upsertSource(s.id, { adjust: s.adjust || null });
}

// ---------- Fontes derivadas: duplicar uma fonte recortando uma parte ----------
// Cada duplicata compartilha o mesmo stream/elemento da origem (zero captura extra) e guarda o
// próprio ajuste (crop l/r/t/b), então serve para montar 4 quadrantes de uma câmera, detalhes etc.
const DUP_PRESETS = [
  { id: 'full', label: 'Inteira', crop: { l: 0, r: 0, t: 0, b: 0 } },
  { id: 'left', label: 'Esquerda', crop: { l: 0, r: 0.5, t: 0, b: 0 } },
  { id: 'right', label: 'Direita', crop: { l: 0.5, r: 0, t: 0, b: 0 } },
  { id: 'top', label: 'Topo', crop: { l: 0, r: 0, t: 0, b: 0.5 } },
  { id: 'bottom', label: 'Base', crop: { l: 0, r: 0, t: 0.5, b: 0 } },
  { id: 'tl', label: 'Q1', crop: { l: 0, r: 0.5, t: 0, b: 0.5 } },
  { id: 'tr', label: 'Q2', crop: { l: 0.5, r: 0, t: 0, b: 0.5 } },
  { id: 'bl', label: 'Q3', crop: { l: 0, r: 0.5, t: 0.5, b: 0 } },
  { id: 'br', label: 'Q4', crop: { l: 0.5, r: 0, t: 0.5, b: 0 } },
];
let restoringDerived = false;

function canDuplicateSource(s) {
  return !!s?.el && !s.derivedFrom && ['camera', 'screen', 'uvc', 'ingest', 'media', 'image', 'browser'].includes(s.kind);
}

function duplicateSource(orig, { crop, name, onStage = false, silent = false } = {}) {
  if (!orig?.el) return null;
  const adjust = normalizeAdjust({ crop });
  const defs = (S.brand.derivedSources ||= []);
  let n = defs.filter((d) => d.from === orig.id).length + 1;
  let id = 'dup:' + orig.id + ':' + n;
  while (S.sources.has(id)) id = 'dup:' + orig.id + ':' + ++n;
  const meta = { kind: orig.kind, label: name || (orig.label || 'Fonte') + ' · recorte ' + n, ownerId: 'host', camOff: false, derivedFrom: orig.id };
  let s;
  if (orig.stream && ['camera', 'screen', 'uvc', 'ingest'].includes(orig.kind)) s = addVideoSource(id, orig.stream, meta);
  else {
    s = { id, el: orig.el, stream: orig.stream || null, ...meta };
    S.sources.set(id, s);
  }
  s.adjust = adjust;
  comp.upsertSource(id, { kind: s.kind, label: s.label, el: s.el, camOff: false, adjust });
  defs.push({ id, from: orig.id, label: s.label, crop: adjust.crop, onStage: !!onStage });
  if (onStage && !S.stage.includes(id)) setStage([...S.stage, id]);
  renderTiles();
  saveStudio();
  if (!silent) toast('Fonte duplicada. Dê duplo clique na miniatura para colocar no palco.', 'ok');
  return s;
}

async function openDuplicateSource(orig) {
  if (!canDuplicateSource(orig)) return toast('Esta fonte não pode ser duplicada.', 'warn');
  const crop = { l: 0, r: 0, t: 0, b: 0 };
  const presetBtns = DUP_PRESETS.map((p) => '<button type="button" class="btn sm ghost dup-preset" data-dup="' + p.id + '">' + p.label + '</button>').join('');
  const range = (k) => '<label class="field dup-range"><span>Cortar da ' + ({ l: 'esquerda', r: 'direita', t: 'topo', b: 'base' }[k]) + ': <b id="dup-v-' + k + '">0</b>%</span><input type="range" id="dup-' + k + '" min="0" max="50" step="1" value="0"></label>';
  const res = await modal(
    '<h3>Duplicar fonte</h3>' +
    '<p class="sub">A cópia usa a mesma captura de “' + esc(orig.label || 'fonte') + '” (sem capturar de novo e sem duplicar áudio). Escolha cópia inteira ou um recorte; depois dê <b>duplo clique na miniatura</b> para colocar no palco.</p>' +
    '<div class="dup-mode" id="dup-mode" role="tablist">' +
    '<button type="button" class="dup-mode-btn active" data-mode="full">Cópia inteira</button>' +
    '<button type="button" class="dup-mode-btn" data-mode="crop">Recortar região</button>' +
    '</div>' +
    '<div class="dup-prev-wrap"><canvas id="dup-prev" width="320" height="180"></canvas><span class="dup-prev-tag" id="dup-prev-tag">CÓPIA INTEIRA</span></div>' +
    '<div id="dup-crop-controls" hidden>' +
    '<div class="dup-presets">' + presetBtns + '</div>' +
    range('l') + range('r') + range('t') + range('b') +
    '</div>' +
    '<label class="field"><span>Nome da nova fonte</span><input class="input" id="dup-name" maxlength="60" value="' + esc((orig.label || 'Fonte') + ' · cópia') + '"></label>' +
    '<div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="dup-ok">Duplicar</button></div>',
    {
      onMount(m, close) {
        const cv = $('#dup-prev', m);
        const ctx = cv.getContext('2d');
        let mode = 'full';
        let nameTouched = false;
        const controls = $('#dup-crop-controls', m);
        const setCrop = (c) => {
          Object.assign(crop, normalizeAdjust({ crop: c }).crop);
          for (const k of ['l', 'r', 't', 'b']) {
            $('#dup-' + k, m).value = Math.round(crop[k] * 100);
            $('#dup-v-' + k, m).textContent = Math.round(crop[k] * 100);
          }
        };
        const setMode = (next) => {
          mode = next;
          m.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
          controls.hidden = mode !== 'crop';
          $('#dup-prev-tag', m).textContent = mode === 'crop' ? 'PRÉVIA DO RECORTE' : 'CÓPIA INTEIRA';
          if (!nameTouched) $('#dup-name', m).value = (orig.label || 'Fonte') + (mode === 'crop' ? ' · recorte' : ' · cópia');
        };
        m.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
        m.querySelectorAll('[data-dup]').forEach((b) => (b.onclick = () => {
          m.querySelectorAll('[data-dup]').forEach((x) => x.classList.toggle('active', x === b));
          setCrop(DUP_PRESETS.find((p) => p.id === b.dataset.dup).crop);
        }));
        m.querySelectorAll('input[type="range"]').forEach((r) => (r.oninput = () => {
          const k = r.id.slice(4);
          crop[k] = Math.max(0, Math.min(50, Number(r.value) || 0)) / 100;
          $('#dup-v-' + k, m).textContent = r.value;
        }));
        $('#dup-name', m).oninput = () => (nameTouched = true);
        const paint = () => {
          if (!document.body.contains(cv)) return;
          const el = orig.el;
          const vw = el instanceof HTMLImageElement ? el.naturalWidth : el.videoWidth;
          const vh = el instanceof HTMLImageElement ? el.naturalHeight : el.videoHeight;
          const applied = mode === 'crop' ? crop : { l: 0, r: 0, t: 0, b: 0 };
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, cv.width, cv.height);
          if (vw > 0 && vh > 0) {
            try { drawFramed(ctx, el, 0, 0, cv.width, cv.height, vw, vh, normalizeAdjust({ crop: applied })); } catch { }
          } else {
            ctx.fillStyle = '#64748b';
            ctx.font = '600 13px system-ui';
            ctx.textAlign = 'center';
            ctx.fillText('Sem imagem da fonte no momento', cv.width / 2, cv.height / 2);
          }
          requestAnimationFrame(paint);
        };
        paint();
        $('#dup-ok', m).onclick = () => close({
          crop: mode === 'crop' ? { ...crop } : { l: 0, r: 0, t: 0, b: 0 },
          name: $('#dup-name', m).value.trim() || (orig.label || 'Fonte') + ' · cópia',
          onStage: false,
        });
      },
    },
  );
  if (!res) return null;
  return duplicateSource(orig, res);
}

// Recria as duplicatas salvas quando a fonte de origem aparece (troca de câmera, reabrir estúdio etc.).
function restoreDerivedSources() {
  if (restoringDerived) return;
  const defs = S.brand?.derivedSources || [];
  if (!defs.length) return;
  const pending = defs.filter((d) => !S.sources.has(d.id) && S.sources.has(d.from) && !isBackgroundVideo(d.id));
  if (!pending.length) return;
  restoringDerived = true;
  const toStage = [];
  try {
    for (const d of pending) {
      const orig = S.sources.get(d.from);
      if (!orig?.el) continue;
      const meta = { kind: orig.kind, label: d.label || orig.label, ownerId: 'host', camOff: false, derivedFrom: orig.id };
      let s;
      if (orig.stream && ['camera', 'screen', 'uvc', 'ingest'].includes(orig.kind)) s = addVideoSource(d.id, orig.stream, meta);
      else {
        s = { id: d.id, el: orig.el, stream: orig.stream || null, ...meta };
        S.sources.set(d.id, s);
      }
      s.adjust = normalizeAdjust({ crop: d.crop });
      comp.upsertSource(d.id, { kind: s.kind, label: s.label, el: s.el, camOff: false, adjust: s.adjust });
      if (d.onStage && !S.stage.includes(d.id)) toStage.push(d.id);
    }
  } finally {
    restoringDerived = false;
  }
  if (toStage.length) setStage([...new Set([...S.stage, ...toStage])]);
  else renderTiles();
}

function autoAddNewSourceToScene(id, s) {
  if (!productionScenes || !id || !s) return;
  if (isBackgroundVideo(id) || s.derivedFrom) return;
  if (id === 'host:cam' && !pendingAddScene) return;
  if (String(id).startsWith('guest:') && !pendingAddScene) return;
  const inScenesMode = !!(S.switcher && S.pvwMode === 'scene');
  const freshPending = pendingAddScene && (Date.now() - pendingAddScene.at < 180_000);
  if (!freshPending && !inScenesMode) return;
  const targetId = freshPending ? pendingAddScene.sceneId : productionScenes.selectedScene?.()?.id;
  if (!targetId) return;
  const idx = productionScenes.ensureSourceInScene?.(targetId, id);
  if (freshPending && idx >= 0) pendingAddScene = null;
}

function addVideoSource(id, stream, meta) {
  const isNewSource = !S.sources.has(id);
  let s = S.sources.get(id);
  if (!s) {
    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.autoplay = true;
    el.onloadedmetadata = () => el.play().catch(() => { });
    el.onpause = () => {
      if (!el.ended && el.srcObject && s.kind !== 'media' && s.kind !== 'image') el.play().catch(() => { });
    };
    el.onstalled = () => {
      if (!el.ended && el.srcObject && s.kind !== 'media' && s.kind !== 'image') el.play().catch(() => { });
    };
    s = { id, el, stream: null };
    S.sources.set(id, s);
  }
  applySourceAdjust(s);
  Object.assign(s, meta);
  if (s.custom) s.label = s.custom; // nome definido pelo host tem prioridade
  if (stream !== undefined && s.kind !== 'media' && s.kind !== 'image') {
    if (s.stream !== stream) {
      s.stream = stream;
      s.el.srcObject = stream;
      if (stream) s.el.play().catch(() => { });
      // Efeitos avançados (Longpipe): recria no stream novo (troca de câmera) ou restaura da sessão
      if (lp) {
        const saved = id.startsWith('host:') ? loadPrefs().fx?.[id] : null;
        if (lp.active(id)) lp.rebind(id, s, comp).catch(() => { });
        else if (saved?.engine === 'longpipe') lp.enable(id, s, comp, saved).catch(() => { });
      }
    } else if (stream) {
      if (s.el.srcObject !== stream) s.el.srcObject = stream;
      if (s.el.paused) s.el.play().catch(() => { });
    }
  }
  comp.upsertSource(id, { kind: s.kind, label: s.label, el: s.el, camOff: s.camOff, adjust: s.adjust || null });
  if (isNewSource) autoAddNewSourceToScene(id, s);
  if (id === 'host:cam') watchHostCamera();
  renderTiles();
  renderControls();
  cameras?.refresh();
  if (typeof applyPip === 'function') applyPip();
  return s;
}

function getCameraInterface(id) {
  if (id === 'host:cam') {
    const p = loadPrefs();
    return {
      videoId: S.local.cam?.getVideoTracks?.()[0]?.getSettings?.().deviceId || p.camId || '',
      audioId: S.local.mic?.getAudioTracks?.()[0]?.getSettings?.().deviceId || p.micId || '',
    };
  }
  const c = extras?.cams?.get(id);
  return c ? { videoId: c.videoId || '', audioId: c.audioId || '' } : null;
}

async function setCameraVideoInterface(id, deviceId) {
  const src = S.sources.get(id);
  if (src?.remoteCam || (src?.ownerId && src.ownerId !== 'host')) {
    const g = S.guests.get(src.ownerId);
    if (!g || !sig) throw new Error('Câmera remota desconectada');
    sig.send({ type: 'control', to: g.id, action: 'camera-device', data: { kind: 'video', deviceId: deviceId || '' } });
    g.state.camVideoId = deviceId || '';
    return;
  }
  if (id === 'host:cam') {
    const p = loadPrefs();
    const old = S.local.cam;
    const prevCamId = old?.getVideoTracks?.()[0]?.getSettings?.().deviceId || p.camId || '';
    const quality = p.quality || '720';
    old?.getTracks().forEach((t) => t.stop());
    let stream;
    try {
      stream = await getCamera(deviceId || '', quality, { strict: !!deviceId });
    } catch (err) {
      const rec = await getCamera(prevCamId || undefined, quality).catch(() => getCamera(undefined, '720').catch(() => null));
      if (rec) {
        S.local.cam = rec;
        rec.getVideoTracks().forEach((t) => (t.enabled = S.local.camOn));
        addVideoSource('host:cam', rec, { kind: 'camera', label: S.local.name, ownerId: 'host', camOff: !S.local.camOn });
      } else {
        S.local.cam = null;
      }
      throw err;
    }
    const actualId = stream.getVideoTracks?.()[0]?.getSettings?.().deviceId || deviceId || '';
    S.local.cam = stream;
    stream.getVideoTracks().forEach((t) => (t.enabled = S.local.camOn));
    savePrefs({ camId: actualId });
    addVideoSource('host:cam', stream, { kind: 'camera', label: S.local.name, ownerId: 'host', camOff: !S.local.camOn });
    if (S.sources.has('host:screen')) addVideoSource('host:screen', undefined, { label: `Tela de ${S.local.name}` });
    return;
  }
  if (extras?.cams?.has(id)) return extras.updateCam(id, { videoId: deviceId || '' });
  throw new Error('Câmera não encontrada');
}

async function setCameraAudioInterface(id, deviceId) {
  const src = S.sources.get(id);
  if (src?.remoteCam || (src?.ownerId && src.ownerId !== 'host')) {
    const g = S.guests.get(src.ownerId);
    if (!g || !sig) throw new Error('Câmera remota desconectada');
    sig.send({ type: 'control', to: g.id, action: 'camera-device', data: { kind: 'audio', deviceId: deviceId || '' } });
    g.state.camAudioId = deviceId || '';
    return;
  }
  if (id === 'host:cam') {
    const p = loadPrefs();
    const old = S.local.mic;
    const prevMicId = old?.getAudioTracks?.()[0]?.getSettings?.().deviceId || p.micId || '';
    old?.getTracks().forEach((t) => t.stop());
    let mic;
    try {
      mic = await getMic(deviceId || '');
    } catch (err) {
      const rec = await getMic(prevMicId || undefined).catch(() => null);
      if (rec) {
        S.local.mic = rec;
        mixer.addStream('host:mic', rec, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
        mixer.setMuted('host:mic', !S.local.micOn, { save: false });
      }
      throw err;
    }
    const actualMicId = mic.getAudioTracks?.()[0]?.getSettings?.().deviceId || deviceId || '';
    S.local.mic = mic;
    savePrefs({ micId: actualMicId });
    mixer.addStream('host:mic', mic, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
    mixer.setMuted('host:mic', !S.local.micOn, { save: false });
    return;
  }
  if (extras?.cams?.has(id)) return extras.updateCam(id, { audioId: deviceId || '' });
  throw new Error('Câmera não encontrada');
}

function removeSource(id) {
  {
    const _s = S.sources.get(id);
    if (_s && !_s.autoFrame) autoFrame?.removeGroupsFor(id);
  }

  const s = S.sources.get(id);
  if (!s) return;
  if (s.derivedFrom) {
    comp.removeSource(id);
    S.sources.delete(id);
    productionScenes?.pruneSource?.(id);
    S.brand.derivedSources = (S.brand.derivedSources || []).filter((d) => d.id !== id);
    if (S.stage.includes(id)) setStage(S.stage.filter((x) => x !== id));
    renderTiles();
    saveStudio();
    return;
  }
  for (const [did, ds] of [...S.sources]) if (ds.derivedFrom === id) removeSource(did);
  browserSources?.stop?.(id, { remove: false });
  if (String(id).startsWith('ar:')) castAr?.onSourceRemoved?.(id);
  try { lp?.forget(id); } catch { }
  if (s.kind === 'uvc') {
    stopUvcVideo(s);
    stopUvcAudio(s);
    fetch('/uvc/close', { method: 'POST' }).catch(() => { });
    try { s.el.src = ''; } catch { }
  }
  comp.removeSource(id);
  mixer.remove(id + ':audio');
  if (s.kind === 'media') {
    mixer.remove(id);
    s.el.pause();
    if (s.url) URL.revokeObjectURL(s.url);
  }
  S.sources.delete(id);
  productionScenes?.pruneSource?.(id);
  if (s.kind === 'media') {
    if (s.isPlaylist) {
      try { window.__castdeck?.scenePlaylists?.cleanupSourceBlobs?.(id, s); } catch { }
      setTimeout(() => { try { saveStudio(); } catch { } }, 0);
    }
    if (Array.isArray(S.playlist.itemLoops)) S.playlist.itemLoops = S.playlist.itemLoops.filter((x) => x !== id);
    if (S.playlist.marks && typeof S.playlist.marks === 'object') delete S.playlist.marks[id];
    if (Array.isArray(S.brand.breaks)) {
      for (const b of S.brand.breaks) {
        if (Array.isArray(b.items)) b.items = b.items.filter((it) => it.sourceId !== id && it.id !== id);
      }
    }
    if (cueMediaId === id) stopCueMedia();
    normalizeQueue();
    if (deckSel === id) deckSel = null;
  }
  if (S.brand.background?.type === 'video' && S.brand.background.value === id) {
    S.brand.background = { type: 'gradient', value: '' };
    comp.setBrand(S.brand);
    saveStudio();
    if (tabOpen('brand')) renderBrandPanel();
  }
  extras?.sourceRemoved(id);
  ingest?.sourceRemoved(id);
  switcher?.sourceGone(id);
  if (S.stage.includes(id)) setStage(S.stage.filter((x) => x !== id));
  renderTiles();
  cameras?.refresh();
  if (tabOpen('playout')) renderPlayoutPanel();
  if (typeof applyPip === 'function') applyPip();
}

// aplica um nome personalizado (usado ao restaurar a sessão)
function applyName(id, name) {
  const s = S.sources.get(id);
  if (!s || !name) return;
  s.custom = name;
  s.label = name;
  comp.upsertSource(id, { kind: s.kind, label: s.label, el: s.el, camOff: s.camOff });
  renderTiles();
  renderStagebar();
}

// o host pode renomear qualquer pessoa ou item (o nome vale no programa, backstage e listas)
async function renameSource(id) {
  const s = S.sources.get(id);
  if (!s) return;
  const name = await modal(
    `<h3>Renomear</h3><label class="field"><span>Nome exibido na tela</span><input class="input" id="rn-in" maxlength="40" value="${esc(s.label)}"></label>
     <div class="row" style="justify-content:flex-end;margin-top:14px;gap:8px"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="rn-ok" data-save>Salvar</button></div>`,
    {
      onMount: (m, close) => {
        const i = $('#rn-in', m);
        i.focus();
        i.select();
        const ok = () => close(i.value.trim());
        $('#rn-ok', m).onclick = ok;
        i.onkeydown = (e) => {
          if (e.key === 'Enter') ok();
        };
      },
    },
  );
  if (!name) return;
  s.custom = name;
  s.label = name;
  comp.upsertSource(id, { kind: s.kind, label: s.label, el: s.el, camOff: s.camOff });
  renderTiles();
  renderStagebar();
  if (tabOpen('media')) renderMediaPanel();
}

function setStage(ids) {
  const prev = S.stage;
  S.stage = ids.filter((id) => S.sources.has(id));
  // vídeo tirado do palco pausa; ao voltar, continua do mesmo ponto (o que a mesa de corte pôs no ar continua tocando)
  for (const id of prev) {
    const m = S.sources.get(id);
    if (m?.kind === 'media' && !m.camOff && !S.stage.includes(id) && id !== S.take && !dsk?.uses(id) && !m.el.paused) {
      m.resume = !m.el.ended;
      m.el.pause();
    }
  }
  for (const id of S.stage) {
    const m = S.sources.get(id);
    if (m?.kind === 'media' && !m.camOff && !prev.includes(id)) {
      // Colocar no palco é entrada no ar no modo Estúdio (ou na Cena sem take na Mesa).
      // Um vídeo por vez evita duas reproduções e mistura de áudio.
      const stageIsPgm = !S.switcher || S.take === null;
      const shouldPlay = autoPlayMediaEnabled() && stageIsPgm;
      m.resume = false;
      if (shouldPlay) {
        if (m.el.ended) m.el.currentTime = 0;
        pauseOtherVideos(id);
        m.el.play().catch(() => { });
      }
    }
  }
  if (S.solo && !S.stage.includes(S.solo)) S.solo = null;
  if (!S.switcher && !productionScenes?.isApplying?.() && comp.freeScene) {
    comp.clearScene();
    comp.layout = S.layout;
  }
  comp.solo = S.solo;
  comp.setStage(S.stage);
  mixer.setStage(airKeys());
  syncMediaProgramRoutes();
  syncTakeProgramRoutes();
  renderTiles();
  renderStagebar();
  pushStudioState();
  productionScenes?.syncActive();
  switcher?.syncTally();
}

// áudio no ar = somente quem está no palco/no ar no PGM (convidado fora do palco vai só para o retorno do host)
// + fontes que estão no ar como DSK (vídeo em loop num DSK toca com som, como no vMix)
function airKeys() {
  if (S.solo) {
    const keys = [S.solo];
    for (const id of dsk?.airIds() || []) if (!keys.includes(id)) keys.push(id);
    return keys;
  }
  const keys = S.take
    ? [S.take, ...S.stage.filter((id) => id !== S.take && id.startsWith('host:'))]
    : [...S.stage];
  for (const id of dsk?.airIds() || []) if (!keys.includes(id)) keys.push(id);
  return keys;
}

// Mídia no palco ou em take tem áudio no PGM por padrão. Sem esta rota explícita,
// um vídeo colocado no palco enquanto o elemento carrega podia ficar mudo.
function syncMediaProgramRoutes() {
  for (const m of S.sources.values()) {
    if (m.kind !== 'media') continue;
    // Se o operador escolheu PGM manualmente no canal, a automação nunca sobrescreve.
    if (mixer.hasManualProgram?.(m.id)) continue;
    if (S.brand.pip?.enabled && S.brand.pip?.muted && S.brand.pip?.id === m.id) continue;
    const auto = S.brand.mediaAudioAuto !== false;
    const onAirMedia = (S.switcher && S.take !== null ? S.take === m.id : S.stage.includes(m.id)) || !!(dsk?.airIds?.() || []).includes(m.id);
    // Auto ligado: força PGM. Auto desligado: bloqueia o áudio automático dessas
    // mídias; o operador libera manualmente pelo botão PGM do canal.
    if (m.isPlaylist) {
      const savedRoute = mixer.prefs?.get?.(m.id)?.route;
      const patch = {};
      if (typeof savedRoute?.program !== 'boolean') patch.program = auto ? true : !!onAirMedia;
      if (typeof savedRoute?.monitor !== 'boolean') patch.monitor = true;
      if (Object.keys(patch).length) {
        try { mixer.setRoute(m.id, patch, { save: false }); } catch { }
      }
      continue;
    }
    const desired = auto ? (onAirMedia ? true : null) : (onAirMedia ? false : null);
    try { mixer.setProgram(m.id, desired, { save: false }); } catch { }
  }
}

// Ao cortar uma fonte para o PGM, o canal de áudio dela acompanha a automação.
// Nunca sobrescreve rota PGM manual salva pelo operador nem reabre microfone (host:mic)
// quando "Áudio automático de vídeo no PGM" está desligado.
function syncTakeProgramRoutes() {
  const auto = S.brand.mediaAudioAuto !== false;
  if (!S.take) {
    for (const id of autoTakePgmRoutes) {
      if (mixer.hasManualProgram?.(id)) continue;
      if (S.brand.pip?.enabled && S.brand.pip?.muted && S.brand.pip?.id === id) continue;
      if (id === 'host:mic' && !auto) continue;
      try { mixer.setProgram(id, null, { save: false }); } catch { }
    }
    autoTakePgmRoutes.clear();
    return;
  }
  for (const [id, s] of mixer.sources) {
    // Escolha manual do operador no botão PGM sempre vence a automação.
    if (mixer.hasManualProgram?.(id)) {
      autoTakePgmRoutes.delete(id);
      continue;
    }
    const inTake = id === S.take || s.stageKey === S.take;
    if (inTake) {
      // Com a automação desligada, não reabre microfone nem força áudio do take no PGM.
      if (!auto && id === 'host:mic') continue;
      try { mixer.setProgram(id, auto, { save: false }); } catch { }
      autoTakePgmRoutes.add(id);
    } else if (autoTakePgmRoutes.has(id)) {
      if (!(id === 'host:mic' && !auto)) {
        try { mixer.setProgram(id, null, { save: false }); } catch { }
      }
      autoTakePgmRoutes.delete(id);
    }
  }
}

// chamado pela mesa de corte a cada corte: áudio, vídeo que entra/sai do ar e selos dos bastidores
function applyAir(prevTake) {
  mixer.setStage(airKeys());
  syncMediaProgramRoutes();
  syncTakeProgramRoutes();
  const now = S.take ? S.sources.get(S.take) : null;
  if (now?.kind === 'media' && !now.camOff && now.el.paused && autoPlayMediaEnabled()) {
    if (now.el.ended) now.el.currentTime = 0;
    pauseOtherVideos(S.take);
    now.el.play().catch(() => { });
  }
  const old = prevTake && prevTake !== S.take ? S.sources.get(prevTake) : null;
  if (old?.kind === 'media' && !S.stage.includes(prevTake) && !dsk?.uses(prevTake) && !old.el.paused) old.el.pause();
  renderTiles();
}

// DSK entrou/saiu do ar (ou trocou de fonte): áudio e play/pause do vídeo usado nele
function applyDskAir({ on, sourceId, prev, ms = 0 } = {}) {
  mixer.setStage(airKeys());
  const m = sourceId ? S.sources.get(sourceId) : null;
  if (on && m?.kind === 'media' && !m.camOff && m.el.paused && !m.el.ended) {
    pauseOtherVideos(sourceId);
    m.el.play().catch(() => { });
  }
  // ao sair, pausa depois do fade (se a fonte não estiver no palco/no ar por outro caminho)
  const idle = (id) => {
    const x = id ? S.sources.get(id) : null;
    if (x?.kind === 'media' && !x.el.paused && !S.stage.includes(id) && id !== S.take && !dsk?.uses(id)) x.el.pause();
  };
  if (prev && prev !== sourceId) idle(prev);
  if (!on && sourceId) setTimeout(() => idle(sourceId), ms + 60);
  productionScenes?.refreshGfx?.();
  renderTiles();
}

// Solo: o item ocupa a tela cheia sozinho; clicar de novo volta ao layout
function setSolo(id) {
  S.solo = id && S.stage.includes(id) && S.solo !== id ? id : null;
  comp.solo = S.solo;
  mixer.setStage(airKeys());
  renderStagebar();
  renderTiles();
  productionScenes?.syncActive();
  switcher?.syncTally();
}

// troca a posição de dois itens do palco (a ordem define o item principal e as posições)
function swapStage(a, b) {
  const arr = [...S.stage];
  const i = arr.indexOf(a);
  const j = arr.indexOf(b);
  if (i < 0 || j < 0 || i === j) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  setStage(arr);
}

function renderStagebar() {
  const bar = $('#stagebar');
  if (!bar) return;
  if (!S.stage.length) {
    bar.innerHTML = '<span class="hint">Palco vazio — adicione pessoas ou itens do backstage.</span>';
    return;
  }
  bar.innerHTML =
    '<span class="hint" style="margin-right:4px">No palco · arraste para trocar:</span>' +
    S.stage
      .map((id, i) => {
        const s = S.sources.get(id);
        return `<div class="chip ${S.solo === id ? 'solo' : ''}" draggable="true" data-sid="${esc(id)}">
          <span class="pos">${i + 1}</span><span class="nm">${esc(s?.label || id)}</span>
          <button class="chip-btn" data-rename="${esc(id)}" title="Renomear">✎</button>
          <button class="chip-btn" data-solo="${esc(id)}" title="${S.solo === id ? 'Sair do modo solo' : 'Solo: tela cheia só com este item'}">⛶</button>
          <button class="chip-btn" data-unstage="${esc(id)}" title="Tirar do palco">✕</button>
        </div>`;
      })
      .join('');
  $$('.chip', bar).forEach((c) => {
    c.ondragstart = (e) => {
      startDragSrc(e, c.dataset.sid);
      c.classList.add('dragging');
    };
    c.ondragend = () => {
      dragSrc = null;
      c.classList.remove('dragging');
    };
    c.ondragover = (e) => {
      e.preventDefault();
      c.classList.add('over');
    };
    c.ondragleave = () => c.classList.remove('over');
    c.ondrop = (e) => {
      e.preventDefault();
      c.classList.remove('over');
      swapStage(e.dataTransfer.getData('text/plain'), c.dataset.sid);
    };
  });
  $$('[data-rename]', bar).forEach((b) => (b.onclick = () => renameSource(b.dataset.rename)));
  $$('[data-solo]', bar).forEach((b) => (b.onclick = () => setSolo(b.dataset.solo)));
  $$('[data-unstage]', bar).forEach((b) => (b.onclick = () => toggleStage(b.dataset.unstage)));
}

// Arrastar direto no palco (PGM ou Prévia): solte um item sobre outro para trocar de lugar; duplo clique = solo
function bindStageCanvasDrag({ cv, mark, getView, canEditScene, onDropOutsideScene, sceneTarget = null }) {
  if (!cv || !mark) return;
  const toCanvas = (e) => {
    const view = getView();
    if (!view || !view.W || !view.H) return [0, 0];
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) * view.W) / r.width, ((e.clientY - r.top) * view.H) / r.height];
  };
  let drag = null;
  const hideMark = () => (mark.hidden = true);
  cv.style.touchAction = 'none';
  cv.onpointerdown = (e) => {
    if (e.button !== 0 || !canEditScene()) return;
    // Arraste normal = trocar de lugar com outro slot; Shift + arrastar fica reservado para reposicionar.
    if (e.shiftKey) return;
    const view = getView();
    const id = view?.hit(...toCanvas(e));
    if (!id) return;
    drag = { id, sx: e.clientX, sy: e.clientY, moved: false, target: null };
    try { cv.setPointerCapture(e.pointerId); } catch { }
  };
  cv.onpointermove = (e) => {
    const view = getView();
    if (!view) return;
    if (!drag) {
      cv.style.cursor = canEditScene() && view.hit(...toCanvas(e)) ? 'grab' : '';
      return;
    }
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return;
    drag.moved = true;
    cv.style.cursor = 'grabbing';
    const t = view.hit(...toCanvas(e));
    drag.target = t && t !== drag.id ? t : null;
    const a = drag.target && view.anim.get(drag.target);
    if (a) {
      Object.assign(mark.style, { left: `${(a.x / view.W) * 100}%`, top: `${(a.y / view.H) * 100}%`, width: `${(a.w / view.W) * 100}%`, height: `${(a.h / view.H) * 100}%` });
      mark.hidden = false;
    } else hideMark();
  };
  const end = () => {
    if (drag?.moved && drag.target) swapStage(drag.id, drag.target);
    drag = null;
    cv.style.cursor = '';
    hideMark();
  };
  cv.onpointerup = end;
  cv.onpointercancel = end;
  cv.ondblclick = (e) => {
    if (!canEditScene() && !S.solo) return;
    const view = getView();
    const id = view?.hit(...toCanvas(e));
    if (id) setSolo(id);
    else if (S.solo) setSolo(null);
  };

  // soltar uma miniatura (backstage, chip do palco ou imagem da aba Mídia) direto num slot
  const customDef = () => (S.layout.startsWith('c-') ? (S.brand.customLayouts || []).find((c) => c.id === S.layout) : null);
  const slotAt = (e) => {
    const view = getView();
    if (!view) return null;
    const [x, y] = toCanvas(e);
    const def = customDef();
    if (def && !S.solo) {
      let best = null;
      def.slots.forEach((s, i) => {
        if (x >= s.x * view.W && x <= (s.x + s.w) * view.W && y >= s.y * view.H && y <= (s.y + s.h) * view.H && (!best || s.w * s.h < best.s.w * best.s.h)) best = { s, i };
      });
      if (!best) return null;
      const occ = S.stage[best.i] || null;
      const a = occ && view.anim.get(occ);
      const r = a ? { x: a.x / view.W, y: a.y / view.H, w: a.w / view.W, h: a.h / view.H } : best.s;
      return { index: best.i, id: occ, rect: r };
    }
    const t = view.hit(x, y);
    const a = t && view.anim.get(t);
    if (!a) return { index: S.stage.length, id: null, rect: null }; // área vazia: entra no fim
    return { index: S.stage.indexOf(t), id: t, rect: { x: a.x / view.W, y: a.y / view.H, w: a.w / view.W, h: a.h / view.H } };
  };
  const showMark = (r) => {
    if (!r) return hideMark();
    Object.assign(mark.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
    mark.hidden = false;
  };
  const dropId = (e) => {
    const id = dragSrc || e.dataTransfer.getData('application/x-castdeck-src') || e.dataTransfer.getData('text/plain');
    return S.sources.has(id) ? id : null;
  };
  const findSceneSlotIdx = (scene, entry) => {
    if (!scene || !entry || !Array.isArray(scene.stage)) return -1;
    const byUid = scene.stage.findIndex((x) => x.uid && x.uid === entry.key);
    if (byUid >= 0) return byUid;
    if (Number.isInteger(entry.slotIdx) && scene.stage[entry.slotIdx]?.id === entry.srcId) return entry.slotIdx;
    return scene.stage.findIndex((x) => x.id === entry.srcId);
  };
  cv.ondragover = (e) => {
    const dp = window.__cdDragPayload;
    const hasSrc = !!dragSrc || dp?.type === 'scene-src' || [...(e.dataTransfer?.types || [])].includes('application/x-castdeck-src');
    if (!hasSrc) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!canEditScene() && !S.solo) {
      showMark(onDropOutsideScene ? { x: 0.02, y: 0.02, w: 0.96, h: 0.96 } : null);
      return;
    }
    const view = getView();
    const edScene = sceneTarget ? productionScenes?.getEditableScene?.(sceneTarget) : null;
    if (edScene && view) {
      const [cx, cy] = toCanvas(e);
      const entry = view.hitEntry?.(cx, cy);
      if (entry) {
        showMark({ x: entry.rect.x / view.W, y: entry.rect.y / view.H, w: entry.rect.w / view.W, h: entry.rect.h / view.H });
      } else {
        const nx = Math.max(0, Math.min(1, cx / view.W));
        const ny = Math.max(0, Math.min(1, cy / view.H));
        showMark({ x: Math.max(0, Math.min(0.64, nx - 0.18)), y: Math.max(0, Math.min(0.64, ny - 0.18)), w: 0.36, h: 0.36 });
      }
      return;
    }
    const sl = slotAt(e);
    showMark(sl?.rect);
  };
  cv.ondragleave = hideMark;
  cv.ondrop = (e) => {
    e.preventDefault();
    hideMark();
    const dp = window.__cdDragPayload;
    const view = getView();
    const edScene = sceneTarget ? productionScenes?.getEditableScene?.(sceneTarget) : null;
    if (edScene && view) {
      const [cx, cy] = toCanvas(e);
      const entry = view.hitEntry?.(cx, cy);
      const hitIdx = entry ? findSceneSlotIdx(edScene, entry) : -1;
      if (dp?.type === 'scene-src' && dp.sceneId === edScene.id) {
        window.__cdDragPayload = null;
        if (hitIdx >= 0 && hitIdx !== dp.fromIdx) productionScenes.swapSlotPositions(edScene, dp.fromIdx, hitIdx);
        else if (hitIdx < 0) {
          productionScenes.ensureFreeForDirectEdit(edScene, view);
          const cur = edScene.slots[dp.fromIdx] || { x: 0.3, y: 0.3, w: 0.36, h: 0.36 };
          const nx = Math.max(-cur.w + 0.04, Math.min(0.96, cx / view.W - cur.w / 2));
          const ny = Math.max(-cur.h + 0.04, Math.min(0.96, cy / view.H - cur.h / 2));
          productionScenes.updateSlotLive(edScene, dp.fromIdx, { ...cur, x: nx, y: ny }, { commit: true });
        }
        return;
      }
      const id = dropId(e) || dp?.srcId;
      dragSrc = null;
      window.__cdDragPayload = null;
      if (!id) return;
      if (hitIdx >= 0) productionScenes.replaceSlotSource(edScene, hitIdx, id);
      else productionScenes.placeSourceAtPoint(edScene, id, cx / view.W, cy / view.H);
      return;
    }
    const id = dropId(e);
    dragSrc = null;
    window.__cdDragPayload = null;
    if (!id) return;
    if (!canEditScene() && !S.solo) {
      onDropOutsideScene?.(id);
      return;
    }
    placeInSlot(id, slotAt(e));
  };
}

function installStageFileDrop() {
  const stage = $('.stage-wrap') || $('#program');
  if (!stage) return;
  const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  stage.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    stage.classList.add('file-drop-ready');
  });
  stage.addEventListener('dragleave', (e) => {
    if (e.target === stage || !stage.contains(e.relatedTarget)) stage.classList.remove('file-drop-ready');
  });
  stage.addEventListener('drop', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    stage.classList.remove('file-drop-ready');
    const files = [...(e.dataTransfer?.files || [])].filter((f) => /^(video|audio|image)\//.test(f.type) || /\.(mp4|webm|mov|m4v|mkv|mp3|wav|m4a|ogg|png|jpe?g|webp|gif|avif)$/i.test(f.name));
    if (!files.length) return;
    const file = files[0];
    // Deixa o navegador pintar o estado de drop antes de criar/decodificar o vídeo.
    setTimeout(() => {
      const antes = S.stage.slice();
      const fonte = addMediaFile(file, { silent: true, addToScene: true });
      if (!fonte) return;
      setStage([...new Set([...antes, fonte.id])]);
      toast(`“${fonte.label}” entrou no palco. Aperte Tocar para iniciar.`, 'ok');
    });
  });
}

function bindProgramDrag() {
  bindStageCanvasDrag({
    cv: $('#program-canvas'),
    mark: $('#dropmark'),
    getView: () => comp,
    sceneTarget: 'pgm',
    canEditScene: () => !S.solo && !(S.switcher && S.take),
  });
}

function bindPreviewDrag() {
  bindStageCanvasDrag({
    cv: $('#sw-pvw-canvas'),
    mark: $('#sw-pvw-dropmark'),
    getView: () => switcher?.getPreviewView?.(),
    sceneTarget: 'pvw',
    canEditScene: () => !S.solo && !(S.switcher && S.pvw),
    onDropOutsideScene: (id) => switcher?.setPreview?.(id),
  });
}

let dragSrc = null; // id da miniatura sendo arrastada
function startDragSrc(e, id) {
  dragSrc = id;
  window.__cdDragPayload = { type: 'src', srcId: id };
  e.dataTransfer.setData('application/x-castdeck-src', id);
  e.dataTransfer.setData('text/plain', id);
  e.dataTransfer.effectAllowed = 'move';
}

// coloca o item no slot: troca com o ocupante se já estiver no palco; senão substitui o ocupante (que volta ao backstage)
function placeInSlot(id, sl) {
  if (!sl) return;
  if (S.solo) setSolo(null);
  const arr = [...S.stage];
  const from = arr.indexOf(id);
  if (sl.index >= arr.length || !sl.id) {
    if (from < 0 && arr.length >= 10) return toast('Máximo de 10 itens no palco.', 'err');
    if (from >= 0) arr.splice(from, 1);
    arr.push(id);
  } else if (sl.id === id) {
    return;
  } else if (from >= 0) {
    [arr[from], arr[sl.index]] = [arr[sl.index], arr[from]];
  } else {
    arr[sl.index] = id;
  }
  setStage(arr);
  toast(`${S.sources.get(id)?.label || 'Item'} → espaço ${arr.indexOf(id) + 1}`, 'ok');
}

function toggleStage(id) {
  const before = [...S.stage];
  const beforeSolo = S.solo;
  if (S.stage.includes(id)) {
    setStage(S.stage.filter((x) => x !== id));
    showUndoToast(`${S.sources.get(id)?.label || 'Item'} saiu do palco.`, () => {
      setStage(before);
      if (beforeSolo) setSolo(beforeSolo);
    });
  } else {
    if (S.stage.length >= 10) return toast('Máximo de 10 itens no palco.', 'err');
    const s = S.sources.get(id);
    // tela/mídia entram como item principal (primeiro); pessoas entram no fim
    setStage(s && (s.kind === 'screen' || s.kind === 'media') ? [id, ...S.stage] : [...S.stage, id]);
  }
}

// Ação destrutiva reversível: um toast com botão, em vez de confirmar tudo.
function showUndoToast(text, action) {
  let box = document.getElementById('toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    document.body.append(box);
  }
  const el = document.createElement('div');
  el.className = 'toast undo';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  const span = document.createElement('span');
  span.textContent = text;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn sm ghost';
  btn.textContent = 'Desfazer';
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 160);
  };
  btn.onclick = () => {
    if (done) return;
    action();
    close();
  };
  el.append(span, btn);
  box.append(el);
  setTimeout(close, 8000);
}

function pushStudioState() {
  if (!sig) return;
  const expandIds = (raw, seen = new Set()) => {
    const out = [];
    for (const it of raw || []) {
      const id = typeof it === 'string' ? it : it?.id;
      if (!id) continue;
      if (String(id).startsWith('scene:')) {
        const scId = String(id).slice(6);
        if (seen.has(scId)) continue;
        seen.add(scId);
        const sub = (S.brand?.scenes || []).find((x) => x.id === scId);
        if (sub) out.push(...expandIds(sub.stage, seen));
      } else out.push(id);
    }
    return out;
  };
  const stageIds = expandIds(S.take ? [S.take] : S.stage);
  const onStage = [...new Set(stageIds.map((id) => S.sources.get(id)?.ownerId).filter((o) => o && o !== 'host'))];
  const pvwSc = S.previewSceneId ? (S.brand?.scenes || []).find((x) => x.id === S.previewSceneId) : null;
  const pvwRaw = pvwSc ? (pvwSc.stage || []) : (S.pvw ? [S.pvw] : []);
  const preview = [...new Set(expandIds(pvwRaw).map((id) => S.sources.get(id)?.ownerId).filter((o) => o && o !== 'host' && !onStage.includes(o)))];
  sig.send({ type: 'studio-state', state: { live: !!S.live, recording: !!S.live?.record, onStage, preview } });
}

// =====================================================================
// Backstage (tiles)
// =====================================================================
function saveBsOrder() {
  try { localStorage.setItem('cd.bs.order', JSON.stringify(S.bsOrder || [])); } catch { }
}
function moveBsOrder(from, before) {
  if (!from || from === before) return;
  const arr = [...(S.bsOrder || [])].filter((id) => S.sources.has(id));
  const i = arr.indexOf(from);
  if (i >= 0) arr.splice(i, 1);
  const j = arr.indexOf(before);
  arr.splice(j < 0 ? arr.length : j, 0, from);
  S.bsOrder = arr;
  saveBsOrder();
  renderTiles();
}
function toggleBsMin() {
  S.bsMin = !S.bsMin;
  try { localStorage.setItem('cd.bs.min', S.bsMin ? '1' : '0'); } catch { }
  const box = $('#backstage');
  box?.classList.toggle('bs-min', S.bsMin);
  toast(S.bsMin ? 'Miniaturas minimizadas' : 'Miniaturas expandidas');
  renderTiles();
}

function openTileActions(actions, source = null) {
  const safe = actions.filter((a) => !/\bdanger\b/.test(a.cls || ''));
  const danger = actions.filter((a) => /\bdanger\b/.test(a.cls || ''));
  const renderBtn = (a) => {
    const i = actions.indexOf(a);
    return `<button class="btn tile-action ${a.cls}" data-tile-act="${i}"><span class="tm-ico">${a.icon}</span><span>${esc(a.title)}</span></button>`;
  };
  const safeHtml = safe.map(renderBtn).join('');
  const dangerHtml = danger.length ? `<hr class="sep"><div class="tile-actions-danger">${danger.map(renderBtn).join('')}</div>` : '';
  const heading = source?.label ? `Ações — ${esc(source.label)}` : 'Ações da fonte';
  modal(
    `<h3>${heading}</h3>
     <p class="sub">Escolha o que fazer com esta fonte.</p>
     <div class="tile-actions-list">${safeHtml}${dangerHtml}</div>
     <div class="modal-actions"><button class="btn" data-close>Fechar</button></div>`,
    {
      onMount(m) {
        m.querySelectorAll('[data-tile-act]').forEach((b) => {
          b.onclick = () => {
            const a = actions[Number(b.dataset.tileAct)];
            m.querySelector('[data-close]')?.click();
            a?.fn?.();
          };
        });
      },
    },
  );
}

const BS_GROUPS = [
  { key: 'scene', label: 'Cenas', ico: '◫' },
  { key: 'camera', label: 'Câmeras', ico: '◉' },
  { key: 'guest', label: 'Convidados', ico: '◌' },
  { key: 'ingest', label: 'Entradas', ico: '⇄' },
  { key: 'screen', label: 'Telas', ico: '▣' },
  { key: 'playlist', label: 'Playlists', ico: '☰' },
  { key: 'media', label: 'Mídias', ico: '▶' },
  { key: 'browser', label: 'Browser', ico: '⌘' },
  { key: 'ar', label: 'Cast AR', ico: '◈' },
  { key: 'image', label: 'Imagens', ico: '▧' },
  { key: 'other', label: 'Outros', ico: '•' },
];

function bsGroupOf(s) {
  if (s.kind === 'scene' || s.isSceneSource || String(s.id || '').startsWith('scene:')) return 'scene';
  if (s.ingest) return 'ingest';
  if (s.kind === 'camera') return s.ownerId === 'host' ? 'camera' : 'guest';
  if (s.kind === 'screen') return 'screen';
  if (s.isPlaylist) return 'playlist';
  if (s.kind === 'media') return 'media';
  if (s.kind === 'browser') return 'browser';
  if (s.kind === 'ar') return 'ar';
  if (s.kind === 'image') return 'image';
  return 'other';
}

function saveBsGroupPrefs() {
  try {
    localStorage.setItem('cd.bs.group', S.bsGroup);
    localStorage.setItem('cd.bs.collapsed', JSON.stringify(S.bsGroupsCollapsed || []));
    localStorage.setItem('cd.bs.groupOrder', JSON.stringify(S.bsGroupOrder || []));
    localStorage.setItem('cd.bs.blocks', S.bsBlocks ? '1' : '0');
  } catch { }
}
function toggleBsBlocks() {
  S.bsBlocks = !S.bsBlocks;
  saveBsGroupPrefs();
  renderTiles();
}

function orderedBsGroups() {
  const order = Array.isArray(S.bsGroupOrder) && S.bsGroupOrder.length
    ? S.bsGroupOrder
    : BS_GROUPS.map((x) => x.key);
  const rank = new Map(order.map((k, i) => [k, i]));
  return [...BS_GROUPS].sort((a, b) => (rank.get(a.key) ?? 999) - (rank.get(b.key) ?? 999));
}

function moveBsGroupBy(key, dir) {
  const keys = orderedBsGroups().map((x) => x.key);
  const i = keys.indexOf(key);
  if (i < 0) return;
  // Move apenas em relação aos grupos visíveis; grupos vazios não bloqueiam a troca.
  const visible = new Set([...document.querySelectorAll('#backstage .bs-group')].map((g) => g.dataset.group));
  visible.add(key);
  let target = -1;
  if (dir > 0) {
    for (let j = i + 1; j < keys.length; j++) if (visible.has(keys[j])) { target = j; break; }
  } else {
    for (let j = i - 1; j >= 0; j--) if (visible.has(keys[j])) { target = j; break; }
  }
  if (target < 0) return;
  keys.splice(i, 1);
  const at = target > i ? target - 1 : target;
  keys.splice(dir > 0 ? at + 1 : at, 0, key);
  S.bsGroupOrder = keys;
  saveBsGroupPrefs();
  renderTiles();
}

function moveBsGroup(from, before) {
  if (!from || from === before) return;
  const order = orderedBsGroups().map((x) => x.key).filter((k) => k !== from);
  const i = before ? order.indexOf(before) : -1;
  order.splice(i < 0 ? order.length : i, 0, from);
  S.bsGroupOrder = order;
  saveBsGroupPrefs();
  renderTiles();
}

function toggleBsGroupMode() {
  S.bsGroup = S.bsGroup === 'type' ? 'free' : 'type';
  saveBsGroupPrefs();
  renderTiles();
  toast(S.bsGroup === 'type' ? 'Miniaturas agrupadas por tipo' : 'Miniaturas em ordem livre');
}

function toggleBsGroup(key) {
  const set = new Set(Array.isArray(S.bsGroupsCollapsed) ? S.bsGroupsCollapsed : []);
  if (set.has(key)) set.delete(key); else set.add(key);
  S.bsGroupsCollapsed = [...set];
  saveBsGroupPrefs();
  renderTiles();
}

function ensureBsGroup(box, key) {
  let sec = box.querySelector(`.bs-group[data-group="${key}"]`);
  if (sec) return sec;
  const meta = BS_GROUPS.find((x) => x.key === key) || BS_GROUPS[BS_GROUPS.length - 1];
  sec = h(`<section class="bs-group" data-group="${key}">
    <div class="bs-group-head" role="button" tabindex="0" title="Mostrar ou ocultar grupo" draggable="true">
      <span class="bs-group-handle" title="Arraste para reordenar o grupo">⠿</span><span class="bs-group-ico">${meta.ico}</span><span class="bs-group-name">${meta.label}</span>
      <span class="bs-group-count"></span><button class="bs-group-move" type="button" data-dir="-1" title="Mover grupo para a esquerda" aria-label="Mover grupo para a esquerda">‹</button><button class="bs-group-move" type="button" data-dir="1" title="Mover grupo para a direita" aria-label="Mover grupo para a direita">›</button><span class="bs-group-chev">▾</span>
    </div>
    <div class="bs-group-body"></div>
  </section>`);
  const head = sec.querySelector('.bs-group-head');
  let wasDragged = false;
  head.onclick = () => { if (wasDragged) { wasDragged = false; return; } toggleBsGroup(key); };
  head.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleBsGroup(key); } };
  head.querySelectorAll('.bs-group-move').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); moveBsGroupBy(key, Number(b.dataset.dir) || 0); }; });
  head.ondragstart = (e) => {
    wasDragged = true;
    e.dataTransfer.setData('text/x-castdeck-bs-group', key);
    e.dataTransfer.effectAllowed = 'move';
    sec.classList.add('dragging');
  };
  head.ondragend = () => { sec.classList.remove('dragging'); setTimeout(() => { wasDragged = false; }, 80); };
  sec.ondragover = (e) => {
    if (![...(e.dataTransfer.types || [])].includes('text/x-castdeck-bs-group')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    sec.classList.add('drop-before');
  };
  sec.ondragleave = () => sec.classList.remove('drop-before');
  sec.ondrop = (e) => {
    const from = e.dataTransfer.getData('text/x-castdeck-bs-group');
    if (!from) return;
    e.preventDefault();
    sec.classList.remove('drop-before');
    moveBsGroup(from, key);
  };
  box.append(sec);
  return sec;
}

function cutAutoSource(id) {
  const s = S.sources.get(id);
  if (!s) return;
  autoFrame?.noteManual(id); // operador mandou: segura o diretor automático por alguns segundos
  if (S.switcher) {
    switcher?.cutTo(id);
    return;
  }
  if (!S.stage.includes(id)) setStage([...S.stage, id]);
  if (S.solo === id) setSolo(null);
  else setSolo(id);
}

// Corte do diretor automático (sempre entra, sem alternar)
function clearStageMultiview() {
  try { mvHandle?.stop(); } catch { }
  mvHandle = null;
  mvHost?.remove?.();
  mvHost = null;
  $('#sw-pvw-box')?.classList.remove('mv-on');
  const stage = $('#mv-stage');
  if (stage) {
    stage.hidden = true;
    stage.innerHTML = '';
  }
  $('#program')?.classList.remove('mv-on');
  mvWhere = '';
}

function setStageView(view) {
  const multi = view === 'multi';
  if (!multi) {
    clearStageMultiview();
    return;
  }
  // na Mesa de corte o multiviewer vai para a PRÉVIA; no estúdio (sem preview) para a área do programa
  const box = $('#sw-pvw-box');
  const usePvw = !!(S.switcher && box && !box.hidden);
  const where = usePvw ? 'pvw' : 'pgm';
  if (mvHandle && mvWhere !== where) clearStageMultiview();
  if (usePvw) {
    box.classList.add('mv-on');
    if (!mvHost || !mvHost.isConnected) {
      mvHost = document.createElement('div');
      mvHost.className = 'mv-preview-host';
      box.append(mvHost);
    }
    if (!mvHandle) {
      mvHandle = autoFrame?.mountMultiviewer(mvHost, {
        onClose: () => setStageView('pgm'),
        onCut: (id) => showAutoSource(id),
        onPreview: (id) => switcher?.setPreview(id),
      });
    }
    mvWhere = 'pvw';
    $('#mv-stage').hidden = true;
    $('#program')?.classList.remove('mv-on');
  } else {
    const stage = $('#mv-stage');
    if (!stage) return;
    if (!mvHandle) {
      mvHandle = autoFrame?.mountMultiviewer(stage, {
        onClose: () => setStageView('pgm'),
        onCut: (id) => showAutoSource(id),
        onPreview: (id) => { if (S.switcher) switcher?.setPreview(id); },
      });
    }
    mvWhere = 'pgm';
    stage.hidden = false;
    $('#program')?.classList.add('mv-on');
  }
}

function showAutoSource(id) {
  const s = S.sources.get(id);
  if (!s) return;
  if (S.switcher) {
    switcher?.cutTo(id);
    return;
  }
  if (!S.stage.includes(id)) setStage([...S.stage, id]);
  if (S.solo !== id) setSolo(id);
}

function renderTiles() {
  const box = $('#backstage');
  if (!box) return;
  restoreDerivedSources();
  autoFrame?.restore();
  for (const [id, el] of tileEls) {
    if (!S.sources.has(id)) {
      el.remove();
      tileEls.delete(id);
    }
  }
  for (const s of S.sources.values()) {
    // O vídeo de fundo não é uma fonte de cena: não entra no backstage nem nas miniaturas.
    // No modo Estúdio, cenas virtuais (scene:<id>) ficam fora do Backstage para evitar conflito/auto-referência.
    if (isBackgroundVideo(s.id) || (s.kind === 'ar' && !castAr?.isWindowOpen?.()) || (s.kind === 'scene' && s.isSceneSource && (!S.switcher || s.sceneId === 'sc-palco' || (S.brand?.scenes || []).some((sc) => sc.id === s.sceneId && sc.isStage)))) {
      const old = tileEls.get(s.id);
      if (old) {
        old.remove();
        tileEls.delete(s.id);
      }
      continue;
    }
    let el = tileEls.get(s.id);
    if (!el) {
      el = h(`
        <div class="tile">
          <div class="tv"><canvas width="320" height="180" style="width:100%;height:100%;display:block"></canvas>
            <span class="pill badge"></span><div class="icons"></div>
            <div class="speak"></div>
          </div>
          <div class="tbar">
            <div class="tbar-head">
              <span class="stage-pos" hidden></span>
              <span class="nm" title="Duplo clique para renomear"></span>
            </div>
            <div class="tbar-controls">
              <div class="stage-btn"><button class="btn sm primary" type="button"></button></div>
              <span class="acts row"></span>
            </div>
          </div>
        </div>`);
      el.dataset.srcId = s.id;
      el.addEventListener('click', (e) => {
        if (e.target.closest('button, .tile-menu') || el.classList.contains('dragging')) return;
        // Operação segura: no Estúdio o clique simples NÃO muda o palco (evita toque acidental).
        if (S.switcher) switcher?.setPreview(s.id);
      });
      el.addEventListener('dblclick', (e) => {
        if (e.target.closest('button, .tile-menu') || el.classList.contains('dragging')) return;
        if (S.switcher) {
          switcher?.cutTo(s.id);
          return;
        }
        if (e.target.closest('.tv')) toggleStage(s.id);
        else if (e.target.closest('.tbar-head') && s.kind !== 'browser') renameSource(s.id);
      });
      el.querySelector('.stage-btn button').onclick = (e) => {
        e.stopPropagation();
        toggleStage(s.id);
      };
      el.draggable = true;
      el.title = 'Duplo clique na imagem para colocar/tirar do palco · arraste para um espaço do programa';
      el.ondragstart = (e) => {
        if (e.target.closest?.('button')) return e.preventDefault();
        startDragSrc(e, s.id);
        el.classList.add('dragging');
        const cvs = el.querySelector('canvas');
        if (cvs) e.dataTransfer.setDragImage(cvs, cvs.width / 4, cvs.height / 4);
      };
      el.ondragend = () => {
        dragSrc = null;
        if (window.__cdDragPayload?.type === 'src') window.__cdDragPayload = null;
        el.classList.remove('dragging');
      };
      el.addEventListener('dragover', (e) => {
        if (dragSrc && dragSrc !== s.id) {
          e.preventDefault();
          el.classList.add('drop-before');
        }
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop-before'));
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        el.classList.remove('drop-before');
        if (dragSrc && dragSrc !== s.id) moveBsOrder(dragSrc, s.id);
      });
      tileEls.set(s.id, el);
      box.append(el);
    }
    const on = S.stage.includes(s.id);
    const stageIdx = S.stage.indexOf(s.id);
    const air = S.take === s.id; // mesa de corte: esta fonte está no ar em tela cheia
    const pvw = !!S.switcher && S.pvw === s.id;
    const solo = !S.switcher && S.solo === s.id;
    el.classList.toggle('on-stage', on || air);
    el.classList.toggle('pgm', air);
    el.classList.toggle('pvw', pvw && !air);
    el.classList.toggle('solo', solo);
    el.dataset.kind = s.isPlaylist ? 'playlist' : (s.kind === 'camera' && s.ingest ? 'ingest' : (s.kind === 'camera' && s.ownerId !== 'host' ? 'guest' : s.kind));
    el.querySelector('.tv')?.classList.toggle('is-alpha', !!s.transparent);
    const posEl = el.querySelector('.stage-pos');
    if (posEl) {
      posEl.hidden = stageIdx < 0;
      if (stageIdx >= 0) {
        posEl.textContent = String(stageIdx + 1);
        posEl.title = `Posição ${stageIdx + 1} no palco`;
      }
    }
    const stgBtn = el.querySelector('.stage-btn button');
    if (stgBtn) {
      stgBtn.textContent = on ? '✓ No palco' : '+ Palco';
      stgBtn.title = on ? 'Tirar do palco' : 'Pôr no palco';
      stgBtn.className = 'btn sm ' + (on ? 'stage-on' : 'primary');
    }
    const nmEl = el.querySelector('.nm');
    nmEl.textContent = s.label || '';
    nmEl.title = s.kind === 'browser' ? (s.label || '') : `${s.label || ''} (duplo clique para renomear)`;
    if (s.autoFrame && s.autoKey) {
      nmEl.innerHTML = `${esc(s.label || '')} <kbd class="src-key" title="Atalho da câmera automática">${esc(s.autoKey)}</kbd>`;
    }
    el.title = s.autoFrame ? `${s.label || ''}${s.autoKey ? ' · atalho ' + s.autoKey : ''}` : (s.label || '');
    const badge = { camera: s.ingest ? (s.ingestKind === 'omt' ? 'OMT' : s.ingestNdi ? 'NDI' : (s.ingestLive ? 'Drone/RTMP' : 'Sem sinal')) : s.autoFrame ? 'AUTO' + (s.autoKey ? ' ' + s.autoKey : '') : s.extraCam ? 'Câmera' : s.remoteCam ? 'Câmera remota' : s.ownerId === 'host' ? 'Você' : S.guests.get(s.ownerId)?.cohost ? 'Co-host' : 'Convidado', screen: 'Tela', media: s.isPlaylist ? (`PLAYLIST${window.__castdeck?.scenePlaylists?.getBadgeText?.(s) ? ' · ' + window.__castdeck.scenePlaylists.getBadgeText(s) : ''}`) : 'Mídia', image: 'Imagem', uvc: 'USB', browser: 'Web', ar: s.transparent ? 'AR α' : 'Cast AR' }[s.kind] || 'Fonte';
    const b = el.querySelector('.badge');
    b.innerHTML = `<i class="b-dot" aria-hidden="true"></i><span>${esc(air ? 'NO AR' : pvw ? 'PRÉVIA' : on ? 'NO PALCO' : badge)}</span>`;
    b.className = 'pill badge' + (air ? ' live' : pvw ? ' pvw' : on ? ' live' : '');
    const q = s.kind === 'camera' && s.ownerId !== 'host' ? S.guests.get(s.ownerId)?.quality : null;
    el.querySelector('.icons').innerHTML =
      (s.kind === 'camera' && s.micOn === false ? `<i>${icons.micOff}</i>` : '') +
      (s.kind === 'camera' && s.ownerId !== 'host'
        ? `<i class="qdot q${q ? q.quality : 3}" data-qdot="${s.ownerId}" title="${q ? `${Math.round(q.rtt ?? 0)} ms · perda ${q.lossPct.toFixed(1)}%` : 'conectando…'}"></i>`
        : '');
    const acts = el.querySelector('.acts');
    acts.innerHTML = '';
    const isBrowser = s.kind === 'browser';
    // Ações operacionais ficam visíveis no card; ações destrutivas ('danger') vão apenas para o menu ⋯.
    const primaryActions = [];
    const dangerActions = [];
    const add = (icon, title, fn, cls = '') => {
      if (/\bdanger\b/.test(cls)) dangerActions.push({ icon, title, fn, cls });
      else primaryActions.push({ icon, title, fn, cls });
    };
    if (canDuplicateSource(s) && !s.autoFrame) add(icons.copy, 'Duplicar fonte (cópia inteira ou recorte — ex.: 4 quadrantes)', () => openDuplicateSource(s));
    if (s.autoFrame) {
      add('▦', 'Ver todas as câmeras (multiviewer)', () => autoFrame?.openMultiviewer());
      add('⚙', 'Configurar câmeras automáticas', () => autoFrame?.openFor(s.id));
    }
    if (s.kind === 'media') {
      if (s.isPlaylist) {
        add('☰', 'Abrir painel da Playlist', () => window.__castdeck?.scenePlaylists?.openManager?.(s.id), 'primary');
      }
      add(s.el.paused ? icons.play : icons.pause, s.el.paused ? 'Reproduzir' : 'Pausar', () => {
        if (s.el.paused) {
          pauseOtherVideos(s.id);
          s.el.play().catch(() => { });
        } else s.el.pause();
        renderTiles();
      });
      if (s.isPlaylist) {
        add('⏮', 'Vídeo anterior da Playlist', () => window.__castdeck?.scenePlaylists?.step?.(s.id, -1));
        add('⏭', 'Próximo vídeo da Playlist', () => window.__castdeck?.scenePlaylists?.step?.(s.id, 1));
        add('↺', 'Recomeçar Playlist', () => window.__castdeck?.scenePlaylists?.restart?.(s.id));
        add('＋', 'Adicionar vídeos à Playlist', async () => {
          const files = await window.__castdeck?.scenePlaylists?.pickFiles?.('video/*', true);
          if (files?.length) window.__castdeck?.scenePlaylists?.addItemsToSource?.(s.id, files);
        });
      }
    }
    if (s.kind === 'camera' && s.ownerId !== 'host' && s.remoteCam) {
      // câmera remota: só silenciar (o microfone é ligado no próprio aparelho) e remover
      if (s.micOn !== false) add(icons.mic, 'Silenciar o microfone desta câmera', () => sig.send({ type: 'control', to: s.ownerId, action: 'mute' }));
      add(icons.kick, 'Remover câmera', () => kickGuest(s.ownerId), 'danger');
    } else if (s.kind === 'camera' && s.ownerId !== 'host' && !s.ingest) {
      const ch = S.guests.get(s.ownerId)?.cohost;
      add(s.micOn === false ? icons.micOff : icons.mic, s.micOn === false ? 'Pedir para ativar microfone' : 'Silenciar convidado', () =>
        sig.send({ type: 'control', to: s.ownerId, action: s.micOn === false ? 'unmute-request' : 'mute' }),
      );
      add(ch ? '★' : '☆', ch ? 'Remover co-host' : 'Tornar co-host (pode editar a live)', () => toggleCohost(s.ownerId), ch ? 'cohost-btn on' : 'cohost-btn');
    }
    if (s.extraCam) {
      add('⚙', 'Trocar câmera, qualidade ou áudio', () => extras.camDialog(s.id));
      add(icons.trash, 'Remover câmera', () => extras.removeCam(s.id), 'danger');
    }
    if (s.kind === 'uvc') {
      add(icons.sliders, 'Resolução e FPS da câmera USB', () => openUvcSettings(s));
      add(icons.mic, 'Escolher a fonte de áudio da câmera USB', () => openUvcAudioDialog(s));
      add(icons.trash, 'Remover câmera USB', () => removeSource(s.id), 'danger');
    }
    if (isBrowser) {
      add(icons.display, 'Interagir com a página (clicar, digitar, navegar)', () => browserSources?.openInteract(s.id));
      add(icons.trash, 'Excluir Browser', () => removeSource(s.id), 'danger');
    }
    if (s.kind === 'ar') {
      const arOn = !!castAr?.isAir?.();
      add(ICO_AR, 'Abrir janela separada do Cast AR', () => castAr?.open?.(), 'primary');
      add(arOn ? icons.stop : icons.play, arOn ? 'Tirar gráficos AR do ar' : 'Colocar gráficos AR no ar', () => castAr?.toggleAir?.(), arOn ? 'primary' : '');
      add(icons.trash, 'Remover fonte Cast AR', () => removeSource(s.id), 'danger');
    }
    if (s.ingest) {
      if (s.ingestKind === 'omt') {
        add(icons.trash, 'Tirar dos bastidores (a fonte OMT continua no ar)', () => removeSource(s.id), 'danger');
        add(icons.trash, 'Excluir fonte OMT (para a entrada e limpa o MediaMTX)', async () => {
          try {
            await api('/omt/sources/' + encodeURIComponent(s.ingestKey), { method: 'DELETE' });
            removeSource(s.id);
            toast('Fonte OMT removida.', 'ok');
          } catch (e) { toast('OMT: ' + e.message, 'err'); }
        }, 'danger');
      } else if (s.ingestNdi) {
        add(icons.trash, 'Tirar dos bastidores (a fonte NDI continua no ar)', () => removeSource(s.id), 'danger');
        add(icons.trash, 'Excluir fonte NDI (para a entrada e limpa o MediaMTX)', async () => {
          try {
            await api('/ndi/sources/' + encodeURIComponent(s.ingestKey), { method: 'DELETE' });
            removeSource(s.id);
            toast('Fonte NDI removida.', 'ok');
          } catch (e) { toast('NDI: ' + e.message, 'err'); }
        }, 'danger');
      } else {
        add('⚙', 'Endereços e status das entradas RTMP/SRT', () => ingest.openPanel());
        add(icons.trash, 'Tirar dos bastidores (a entrada continua cadastrada)', () => removeSource(s.id), 'danger');
      }
    }
    if (s.kind === 'camera' && !s.ingest && !s.autoFrame) {
      const fxOn = !!(vfx?.active(s.id) || lp?.active(s.id));
      add('✦', fxOn ? 'Efeitos de vídeo (ligados)' : 'Efeitos de vídeo: fundo virtual, beleza e enquadramento automático', () => openFx(s.id), fxOn ? 'primary' : '');
    }
    if (!s.autoFrame) add(icons.crop, 'Ajustar posição, zoom e corte desta fonte', () => openSourceAdjust(s.id), s.adjust ? 'primary' : '');
    // PIP (Libras): usa esta fonte num canto da tela, mesmo que ela não esteja no palco
    const pipavel = s.el && (s.el instanceof HTMLVideoElement || s.el instanceof HTMLImageElement);
    if (pipavel && !s.autoFrame) {
      add('🖼️', pipAtivo(s.id) ? 'Tirar do PIP (Libras)' : 'Usar como PIP (Libras) — canto da tela', () => usarComoPip(s.id), pipAtivo(s.id) ? 'primary' : '');
    }
    if (!s.autoFrame) add('⛶', solo ? 'Sair do modo solo' : 'Colocar em tela cheia (Solo)', () => {
      if (!S.stage.includes(s.id)) toggleStage(s.id);
      setSolo(s.id);
    }, solo ? 'primary' : '');
    if (!isBrowser && !s.autoFrame) add('✎', 'Renomear', () => renameSource(s.id));
    if (CAN_SHARE_SCREEN && projectors && !s.autoFrame) add(icons.display, 'Projetar esta fonte em outra tela / janela (como no PGM)', () => projectors.openDialog('src:' + s.id), projectors.active('src:' + s.id) ? 'primary' : '');
    if (s.kind === 'camera' && s.ownerId !== 'host' && !s.ingest && !s.remoteCam) {
      add(icons.kick, 'Remover do estúdio', () => kickGuest(s.ownerId), 'danger');
    }
    if (s.id === 'host:screen') add(icons.stop, 'Parar compartilhamento', stopScreen, 'danger');
    if (s.kind === 'media' || s.kind === 'image') add(icons.trash, 'Remover fonte (pergunta se apaga o arquivo)', () => removeSourceWithFileChoice(s.id), 'danger');

    const actions = [...primaryActions, ...dangerActions];
    // Exibe no máximo 2 ações rápidas fixas + botão "⋯" para evitar poluição visual e pulos no hover.
    const MAX_ACT = 2;
    const makeActBtn = (a) => {
      const b = h(`<button type="button" class="btn ghost sm icon ${a.cls}" title="${esc(a.title)}">${a.icon}</button>`);
      b.onclick = (e) => { e.stopPropagation(); a.fn(); };
      return b;
    };
    acts.replaceChildren(...primaryActions.slice(0, MAX_ACT).map(makeActBtn));
    const hiddenActions = [...primaryActions.slice(MAX_ACT), ...dangerActions];
    if (hiddenActions.length) {
      const more = h(`<button type="button" class="btn ghost sm icon act-more" title="Mais ações" aria-label="Mais ações">⋯</button>`);
      more.onclick = (e) => {
        e.stopPropagation();
        openTileActions(actions, s);
      };
      acts.append(more);
      const hiddenBox = h(`<div class="tile-menu" hidden></div>`);
      hiddenBox.replaceChildren(...hiddenActions.map(makeActBtn));
      acts.append(hiddenBox);
    }
    el._tileActions = actions;
    el._tileSource = s;
    if (!el._ctxMenuBound) {
      el._ctxMenuBound = true;
      el.addEventListener('contextmenu', (e) => {
        if (e.target.closest?.('button')) return;
        e.preventDefault();
        openTileActions(el._tileActions || [], el._tileSource);
      });
    }
  }

  // Card fixo e único da cena "Palco" (espelho do modo Estúdio) — nunca some ao cortar para outra cena e nunca duplica.
  if (S.switcher) {
    const pid = palcoSceneId();
    if (!sceneTile) {
      sceneTile = h(`<div class="tile scene-tile" id="bs-scene-tile">
        <div class="tv"><canvas width="320" height="180" style="width:100%;height:100%;display:block"></canvas><span class="pill badge">PALCO</span></div>
        <div class="tbar">
          <div class="tbar-head"><span class="nm">Cena: Palco</span></div>
          <div class="tbar-controls"><div class="stage-btn"><button class="btn sm ghost scene-pvw-btn" type="button" title="Enviar cena Palco para a Prévia">Ver na prévia</button></div></div>
        </div>
      </div>`);
      const cvs = sceneTile.querySelector('canvas');
      sceneTileView = new PreviewView(comp, cvs, { width: 320, height: 180, fps: 30 });
      sceneTileView.set({ take: null, stage: S.stage, layout: S.layout });
      sceneTile.onclick = (e) => { if (S.switcher && !e.target.closest('button')) switcher?.setPreview('scene:' + palcoSceneId()); };
      sceneTile.ondblclick = (e) => { if (S.switcher && !e.target.closest('button')) switcher?.cutTo('scene:' + palcoSceneId()); };
      sceneTile.querySelector('.scene-pvw-btn').onclick = (e) => { e.stopPropagation(); switcher?.setPreview('scene:' + palcoSceneId()); };
    }
    box.prepend(sceneTile);
    syncSceneTile();
    const palcoObj = (S.brand?.scenes || []).find((sc) => sc && sc.id === pid);
    const txt = `Cena: ${palcoObj?.name || 'Palco'}`;
    const nmEl = sceneTile.querySelector('.nm');
    if (nmEl) nmEl.textContent = txt;
    sceneTile.title = `${txt} (espelho do Estúdio): clique para a prévia, duplo clique para cortar`;
    const pgm = S.take === null && S.programSceneId === pid;
    const pvw = S.pvwMode === 'scene' && S.previewSceneId === pid;
    sceneTile.classList.toggle('pgm', pgm);
    sceneTile.classList.toggle('pvw', pvw && !pgm);
    const b = sceneTile.querySelector('.badge');
    if (b) { b.textContent = pgm ? 'PALCO · NO AR' : pvw ? 'PALCO · PRÉVIA' : 'PALCO'; b.className = 'pill badge' + (pgm ? ' live' : pvw ? ' pvw' : ''); }
    const sb = sceneTile.querySelector('.scene-pvw-btn');
    if (sb) {
      sb.textContent = pgm ? 'No ar agora' : pvw ? 'Na prévia' : 'Ver na prévia';
      sb.disabled = pgm || pvw;
    }
  } else if (sceneTile) {
    sceneTile.remove();
    sceneTile = null;
    sceneTileView = null;
  }

  // Miniaturas: botão de compactar fica na barra de layouts acima do backstage + ordem persistente (arrastar reordena, como no vMix).
  let minBtn = $('#bs-min');
  if (!minBtn) {
    minBtn = h(`<button class="bs-min-btn bs-tool-btn" id="bs-min" type="button"></button>`);
    minBtn.onclick = toggleBsMin;
  }
  minBtn.innerHTML = S.bsMin ? '<span>▢</span><small>Expandir</small>' : '<span>▤</span><small>Compacto</small>';
  minBtn.title = S.bsMin ? 'Expandir miniaturas com botões e ações' : 'Compactar miniaturas para economizar espaço';
  minBtn.setAttribute('aria-pressed', S.bsMin ? 'true' : 'false');
  box.classList.toggle('bs-min', S.bsMin);
  const layBox = $('#layouts');
  if (layBox && minBtn.parentElement !== layBox) layBox.append(minBtn);
  let groupBtn = $('#bs-group');
  if (!groupBtn) {
    groupBtn = h(`<button class="bs-min-btn bs-group-btn bs-tool-btn" id="bs-group" type="button"></button>`);
    groupBtn.onclick = toggleBsGroupMode;
  }
  const groupedNow = S.bsGroup === 'type';
  const groupLabel = groupedNow ? 'Agrupado por tipo' : 'Ordem livre';
  groupBtn.innerHTML = groupedNow ? '<span>▦</span><small>Agrupado</small>' : '<span>☰</span><small>Livre</small>';
  groupBtn.title = groupedNow ? `${groupLabel} — clique para ordem livre` : `${groupLabel} — clique para agrupar por tipo`;
  groupBtn.setAttribute('aria-label', groupBtn.title);
  groupBtn.classList.toggle('on', groupedNow);
  groupBtn.setAttribute('aria-pressed', groupedNow ? 'true' : 'false');
  if (layBox && groupBtn.parentElement !== layBox) layBox.append(groupBtn);
  let blocksBtn = $('#bs-blocks');
  if (!blocksBtn) {
    blocksBtn = h(`<button class="bs-min-btn bs-blocks-btn bs-tool-btn" id="bs-blocks" type="button"></button>`);
    blocksBtn.onclick = toggleBsBlocks;
  }
  blocksBtn.innerHTML = S.bsBlocks ? '<span>⊞</span><small>Blocos</small>' : '<span>━</span><small>Faixa</small>';
  blocksBtn.title = S.bsBlocks ? 'Visualização em blocos (grade) — clique para voltar à faixa horizontal' : 'Visualização em faixa horizontal — clique para ver miniaturas em blocos';
  blocksBtn.setAttribute('aria-label', blocksBtn.title);
  blocksBtn.classList.toggle('on', !!S.bsBlocks);
  blocksBtn.setAttribute('aria-pressed', S.bsBlocks ? 'true' : 'false');
  box.classList.toggle('bs-blocks', !!S.bsBlocks);
  if (layBox && blocksBtn.parentElement !== layBox) layBox.append(blocksBtn);

  const ids = [...S.sources.keys()];
  const known = (Array.isArray(S.bsOrder) ? S.bsOrder : []).filter((id) => S.sources.has(id));
  for (const id of ids) if (!known.includes(id)) known.push(id);
  S.bsOrder = known;
  saveBsOrder();
  const grouped = S.bsGroup === 'type';
  box.classList.toggle('grouped', grouped);
  if (!grouped) {
    for (const g of [...box.querySelectorAll('.bs-group')]) g.remove();
  }
  const usedGroups = new Set();
  if (grouped && sceneTile) {
    const sSec = ensureBsGroup(box, 'scene');
    const sBody = sSec.querySelector('.bs-group-body');
    if (sBody) sBody.prepend(sceneTile);
    usedGroups.add('scene');
  }
  for (const id of known) {
    const el = tileEls.get(id);
    if (!el) continue;
    if (grouped) {
      const key = bsGroupOf(S.sources.get(id));
      const sec = ensureBsGroup(box, key);
      const body = sec.querySelector('.bs-group-body');
      if (body) body.append(el);
      usedGroups.add(key);
    } else {
      box.append(el);
    }
  }
  if (grouped) {
    const ordered = [];
    for (const meta of orderedBsGroups()) {
      if (!usedGroups.has(meta.key)) continue;
      const sec = ensureBsGroup(box, meta.key);
      const body = sec.querySelector('.bs-group-body');
      const count = body ? body.querySelectorAll('.tile').length : 0;
      if (!count) continue;
      const c = sec.querySelector('.bs-group-count');
      if (c) c.textContent = count;
      const collapsed = (S.bsGroupsCollapsed || []).includes(meta.key);
      sec.classList.toggle('collapsed', collapsed);
      const chev = sec.querySelector('.bs-group-chev');
      if (chev) chev.textContent = collapsed ? '▸' : '▾';
      box.append(sec);
      ordered.push(sec);
    }
    for (const g of [...box.querySelectorAll('.bs-group')]) if (!ordered.includes(g)) g.remove();
  }

  // Compartilhar tela fica junto de Fontes no deck de bastidores (não só na barra inferior).
  let screenTile = $('#add-screen-tile');
  if (!screenTile && CAN_SHARE_SCREEN) {
    screenTile = h(`<button class="add-tile add-screen" id="add-screen-tile" title="Compartilhar uma tela ou janela no estúdio"><span class="add-ico">${icons.screen}</span><span>Compartilhar tela</span></button>`);
    screenTile.onclick = () => (S.local.screen ? stopScreen() : startScreen('screen'));
  }
  if (screenTile) {
    screenTile.classList.toggle('sharing', !!S.local.screen);
    const lbl = screenTile.querySelector('span:last-child');
    if (lbl) lbl.textContent = S.local.screen ? 'Parar tela' : 'Compartilhar tela';
    box.append(screenTile);
  }
  // CastLink: entrada dedicada para o app de câmera via WebRTC/internet.
  let mochiTile = $('#add-mochi-tile');
  if (!mochiTile) {
    mochiTile = h(`<button class="add-tile add-mochi" id="add-mochi-tile" title="CastLink CastDeck: câmera do app por WebRTC, inclusive pela internet"><span class="add-ico">${icons.remote}</span><span>CastLink</span></button>`);
    mochiTile.onclick = () => showRemoteCam({ mochi: true });
  }
  box.append(mochiTile);
  // Cast AR: acesso direto no deck de fontes para janela separada de AR/tracking.
  let arTile = $('#add-ar-tile');
  if (!arTile) {
    arTile = h(`<button class="add-tile add-ar" id="add-ar-tile" title="Cast AR: abrir janela separada de realidade aumentada, tracking planar e 31 esportes"><span class="add-ico">${ICO_AR}</span><span>Cast AR</span></button>`);
    arTile.onclick = () => castAr?.open?.();
  }
  arTile.classList.toggle('is-air', !!castAr?.isAir?.());
  box.append(arTile);
  // "＋ Câmera" sempre no fim dos bastidores
  let addTile = $('#add-cam-tile');
  if (!addTile) {
    addTile = h(`<button class="add-tile" id="add-cam-tile" title="Fontes: câmera USB, celular, drone, browser, NDI, mídia local e Câmeras Automáticas"><span class="add-ico">＋</span><span>Fontes</span></button>`);
    addTile.onclick = () => openAddCamera();
  }
  box.append(addTile);
  const all = [...S.guests.values()];
  const n = all.filter((g) => !g.cam).length;
  const nc = all.length - n;
  const gc = $('#guest-count');
  if (gc) gc.textContent = (n ? `${n} convidado${n > 1 ? 's' : ''} no estúdio` : 'Nenhum convidado') + (nc ? ` · ${nc} câmera${nc > 1 ? 's' : ''} remota${nc > 1 ? 's' : ''}` : '');
  switcher?.refresh();
}

// Atualizações frequentes: miniaturas, indicador de fala, medidores
let lastBsThumbT = 0;
let dtvIndicatorOn = false;
function refreshDtvIndicator() {
  const on = !!autoFrame?.hasActiveDirector?.();
  if (on === dtvIndicatorOn) return;
  dtvIndicatorOn = on;
  const btn = $('#sw-dtv');
  if (btn) {
    btn.hidden = !on;
    btn.classList.toggle('on', on);
    btn.title = on ? 'Diretor automático ativo — clique para desligar' : '';
  }
}

const tileCanvasCache = new WeakMap();
const tileSpeakCache = new WeakMap();
function uiTick() {
  if (document.hidden) return;
  try { refreshDtvIndicator(); } catch { }
  const inSwitcher = !!S.switcher;
  const backstageEl = document.getElementById('backstage');
  const showBackstage = !!backstageEl && backstageEl.offsetParent !== null;
  const now = performance.now();
  // Miniaturas são monitoração, não programa: ~6-8 fps e só quando o bastidor está visível.
  const thumbGap = inSwitcher ? 135 : 160;
  const canDrawThumb = showBackstage && now - lastBsThumbT >= thumbGap;
  if (canDrawThumb) lastBsThumbT = now;

  for (const [id, el] of tileEls) {
    const s = S.sources.get(id);
    if (!s) continue;
    // Só renderiza o canvas se o bastidor estiver visível e no intervalo de tempo
    if (showBackstage && el.offsetParent !== null && canDrawThumb) {
      let cv = tileCanvasCache.get(el);
      if (cv === undefined || (cv && !cv.isConnected)) { cv = el.querySelector('canvas'); tileCanvasCache.set(el, cv); }
      if (cv) {
        const ctx = cv.getContext('2d');
        const v = (s.kind === 'ar' || s.kind === 'browser') && s.transparent && s.canvasEl instanceof HTMLCanvasElement ? s.canvasEl : s.el;
        const isImg = v instanceof HTMLImageElement;
        const isCanvas = v instanceof HTMLCanvasElement;
        const vw = isImg ? v.naturalWidth : (isCanvas ? v.width : v.videoWidth);
        const vh = isImg ? v.naturalHeight : (isCanvas ? v.height : v.videoHeight);
        if (!s.camOff && vw && (isImg || isCanvas || v.readyState >= 2)) {
          const contain = s.kind !== 'camera' || isPortraitVideo(vw, vh);
          if (s.transparent) ctx.clearRect(0, 0, 320, 180);
          else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 320, 180); }
          const fx = !contain && !isImg && !isCanvas ? vfx?.frame(id, v) : null;
          if (s.adjust) {
            const srcEl = fx?.img || v;
            const sw = fx?.w || vw;
            const sh = fx?.h || vh;
            drawFramed(ctx, srcEl, 0, 0, 320, 180, sw, sh, s.adjust);
          } else if (fx) drawFxThumb(ctx, fx);
          else {
            const sc = contain ? Math.min(320 / vw, 180 / vh) : Math.max(320 / vw, 180 / vh);
            const dw = vw * sc;
            const dh = vh * sc;
            ctx.drawImage(v, (320 - dw) / 2, (180 - dh) / 2, dw, dh);
          }
        } else {
          ctx.fillStyle = '#151520';
          ctx.fillRect(0, 0, 320, 180);
          ctx.beginPath();
          ctx.arc(160, 90, 34, 0, Math.PI * 2);
          ctx.fillStyle = S.brand.color || '#7c3aed';
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = '700 26px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(s.kind === 'uvc' ? 'UVC' : initials(s.label), 160, 92);
        }
      }
    }
    const audioId = id === 'host:cam' ? 'host:mic' : s.kind === 'media' ? id : id + ':audio';
    const isSpk = mixer.level(audioId) > 0.12;
    if (tileSpeakCache.get(el) !== isSpk) { tileSpeakCache.set(el, isSpk); el.classList.toggle('speaking', isSpk); }
  }
  meters?.tick();
  scenes?.render();
  if (tabOpen('audio')) audioPanel?.tick();
  if (tabOpen('asio')) asio?.tick?.();
}

// desenha o quadro processado pelos efeitos (cover + foco/zoom do enquadramento automático)
function drawFxThumb(ctx, { img, w, h, focus }, W = 320, H = 180) {
  const sc = Math.max(W / w, H / h) * (focus?.z || 1);
  const cw = Math.min(w, W / sc);
  const ch = Math.min(h, H / sc);
  const sx = Math.max(0, Math.min(w - cw, (focus ? focus.x * w : w / 2) - cw / 2));
  const sy = Math.max(0, Math.min(h - ch, (focus ? focus.y * h : h / 2) - ch / 2));
  ctx.drawImage(img, sx, sy, cw, ch, 0, 0, W, H);
}

// =====================================================================
// Efeitos de vídeo por câmera (fundo virtual + enquadramento automático)
// =====================================================================
async function openFx(id) {
  const s = S.sources.get(id);
  if (!s) return;
  const isCam = s.kind === 'camera' || s.kind === 'uvc';
  const persist = () => {
    if (!id.startsWith('host:')) return;
    const all = { ...(loadPrefs().fx || {}) };
    if (vfx.active(id)) all[id] = vfx.get(id);
    else delete all[id];
    savePrefs({ fx: all });
  };
  const bgBtns = [
    ['off', 'Nenhum'],
    ['blur', 'Desfocar'],
    ['image', 'Imagem'],
    ['color', 'Cor'],
  ];
  const fr = [
    ['wide', 'Aberto'],
    ['medium', 'Médio'],
    ['close', 'Fechado'],
  ];
  // motor desta fonte: "rápido" (MediaPipe, o de sempre) ou "avançado" (Longpipe)
  let engine = lp.active(id) ? 'longpipe' : 'mediapipe';
  const cur = () => (engine === 'longpipe' ? (lp.get(id) || LP_DEFAULT) : vfx.get(id));
  await modal(
    `<h3>✦ Efeitos de vídeo — ${esc(s.label || 'Câmera')}</h3>
     <div class="fx-prev"><canvas id="fx-cv" width="480" height="270"></canvas><span class="fx-st" id="fx-st"></span></div>
     ${isCam ? `<div class="fx-sec">
       <div class="fx-lbl">Motor de efeitos</div>
       <div class="seg" id="fx-engine">
         <button type="button" data-k="mediapipe">Rápido (padrão)</button>
         <button type="button" data-k="longpipe">Avançado (Longpipe)</button>
       </div>
       <p class="fx-hint" id="fx-engine-hint">O avançado usa WebGPU/WebGL2 para um recorte mais estável e a suavização de pele; o rápido funciona em qualquer PC. Os dois rodam neste computador, sem internet.</p>
     </div>` : ''}
     <div class="fx-sec"><div class="fx-lbl">Fundo</div>
       <div class="seg" id="fx-bg">${bgBtns.map(([k, l]) => `<button data-k="${k}">${l}</button>`).join('')}</div>
       <div class="fx-opt" data-for="blur"><label class="fx-range"><span>Intensidade do desfoque</span><input type="range" id="fx-blur" min="0" max="100"><b id="fx-blur-v"></b></label></div>
       <div class="fx-opt" data-for="image"><div class="fx-gal" id="fx-gal"></div></div>
       <div class="fx-opt" data-for="color"><label class="fx-range"><span>Cor do fundo</span><input type="color" id="fx-color"></label></div>
     </div>
           <div class="fx-sec" id="fx-follow-sec">
        <div class="fx-lbl">🎯 Seguir rosto</div>
        <label class="check" style="justify-content:space-between"><span>Ativar enquadramento automático</span><span class="switch"><input type="checkbox" id="fx-follow-on"><span></span></span></label>
        <div class="fx-lbl" style="margin:10px 0 5px">Aplicar em</div>
        <div class="seg" id="fx-follow-scope">
          <button type="button" data-scope="global">Todas as câmeras</button>
          <button type="button" data-scope="source">Somente esta fonte</button>
        </div>
        <div class="seg" id="fx-follow-fr" style="margin-top:7px">${fr.map(([k, l]) => `<button type="button" data-k="${k}">${l}</button>`).join('')}</div>
        <p class="fx-hint" id="fx-follow-hint"></p>
      </div>
<div class="fx-sec" id="fx-enhance-sec">
       <label class="check" style="justify-content:space-between"><span>Melhorar imagem <small class="hint">(luz, cor e nitidez)</small></span><span class="switch"><input type="checkbox" id="fx-enhance"><span></span></span></label>
       <label class="fx-range" id="fx-enhance-row"><span>Intensidade da melhoria</span><input type="range" id="fx-enhance-str" min="0" max="100"><b id="fx-enhance-v"></b></label>
       <p class="fx-hint">Realce suave de contraste/cor, redução de ruído e nitidez. Indicado para câmeras com imagem “lavada” ou com pouca luz.</p>
     </div>
     <div class="fx-sec" id="fx-touch-sec" hidden>
       <label class="check" style="justify-content:space-between"><span>Suavizar pele (beleza)</span><span class="switch"><input type="checkbox" id="fx-touch"><span></span></span></label>
       <label class="fx-range" id="fx-touch-row"><span>Intensidade da suavização</span><input type="range" id="fx-touch-str" min="0" max="100"><b id="fx-touch-v"></b></label>
     </div>
     <p class="fx-hint">Tudo roda neste computador, sem internet. Para manter o estúdio leve, use efeitos em até 2–3 câmeras ao mesmo tempo.</p>
     <div class="row" style="justify-content:space-between;margin-top:12px;gap:8px"><button class="btn ghost" id="fx-reset">Desligar efeitos</button><button class="btn primary" data-close>Pronto</button></div>`,
    {
      onMount: (m) => {
        const cv = $('#fx-cv', m);
        const cx = cv.getContext('2d');
        const st = $('#fx-st', m);
        const apply = async (patch) => {
          // O reenquadramento por fonte foi substituído pelo global (compositor):
          // o motor não deve aplicar um segundo crop, que é o que quebrava o vertical.
          // Com o global ligado ele manda no enquadramento e evita duplo crop.
          // Com o global desligado, a fonte pode ter o próprio "seguir rosto".
          const globalOn = !!S.brand.fxFollow;
          patch = { ...patch, ...(globalOn ? (engine === 'longpipe' ? { reframe: false } : { track: false }) : {}) };
          if (engine === 'longpipe') {
            if (!lp.active(id)) {
              try {
                await lp.enable(id, s, comp, { ...LP_DEFAULT, ...(lp.get(id) || {}), ...patch });
              } catch (e) {
                toast('Efeitos avançados: ' + (e?.message || 'não foi possível iniciar'), 'err');
                return;
              }
            } else {
              await lp.update(id, patch);
            }
          } else {
            try {
              await vfx.set(id, patch);
            } catch (e) {
              toast('Efeitos: ' + (e?.message || 'falha ao carregar o motor'), 'err');
              return;
            }
          }
          persist();
          sync();
          renderTiles();
        };
        let followScope = S.brand.fxFollow ? 'global' : (S.brand.fxFollowScope === 'source' ? 'source' : 'global');
        const sync = () => {
          const c = cur();
          $$('#fx-bg button', m).forEach((b) => b.classList.toggle('active', b.dataset.k === c.bg));
          $$('.fx-opt', m).forEach((o) => (o.hidden = o.dataset.for !== c.bg));
          $('#fx-blur', m).value = c.blur ?? 55;
          $('#fx-blur-v', m).textContent = (c.blur ?? 55) + '%';
          $('#fx-color', m).value = c.color || '#141a33';
          $$('#fx-gal .fx-img', m).forEach((t) => t.classList.toggle('active', t.dataset.url === c.image));
          $$('#fx-engine button', m).forEach((b) => b.classList.toggle('active', b.dataset.k === engine));
          const gOn = !!S.brand.fxFollow;
          const localOn = engine === 'longpipe' ? !!c.reframe : !!c.track;
          if (gOn) followScope = 'global';
          else if (localOn) followScope = 'source';
          const followOn = gOn || localOn;
          const framing = gOn ? (S.brand.fxFraming || 'medium') : (c.framing || 'medium');
          $('#fx-follow-on', m).checked = followOn;
          $$('#fx-follow-scope button', m).forEach((b) => b.classList.toggle('active', b.dataset.scope === followScope));
          $$('#fx-follow-fr button', m).forEach((b) => {
            b.classList.toggle('active', b.dataset.k === framing);
            b.disabled = !followOn;
          });
          $('#fx-follow-hint', m).textContent = followScope === 'global'
            ? 'Reenquadra todas as câmeras do estúdio, inclusive o vertical 9:16.'
            : 'Vale apenas para esta fonte; o restante do estúdio fica no enquadramento normal.';
          $('#fx-enhance-sec', m).hidden = engine === 'longpipe';
          $('#fx-enhance', m).checked = !!c.enhance;
          $('#fx-enhance-str', m).value = c.enhanceStrength ?? 35;
          $('#fx-enhance-v', m).textContent = (c.enhanceStrength ?? 35) + '%';
          $('#fx-enhance-row', m).style.opacity = c.enhance ? '1' : '.5';
          $('#fx-touch-sec', m).hidden = engine !== 'longpipe';
          $('#fx-touch', m).checked = !!c.touchup;
          $('#fx-touch-str', m).value = c.touchupStrength ?? 60;
          $('#fx-touch-v', m).textContent = (c.touchupStrength ?? 60) + '%';
          $('#fx-touch-row', m).style.opacity = c.touchup ? '1' : '.5';
        };
        const applyGlobalReframe = async (on, framing = S.brand.fxFraming || 'medium') => {
          S.brand.fxFollow = !!on;
          S.brand.fxFraming = framing;
          saveStudio();
          await vfx.setGlobalReframe(!!on, framing).catch(() => { });
          if (on) {
            // O rastreio do motor (rápido ou Longpipe) sai de cena: o global aplica
            // um único crop no compositor, inclusive no vertical.
            for (const src of S.sources.values()) {
              if (src.kind !== 'camera') continue;
              try { await vfx.set(src.id, { track: false }); } catch { }
              if (lp.active(src.id)) {
                try { await lp.update(src.id, { reframe: false }); } catch { }
              }
            }
          }
          sync();
          renderTiles();
        };
        const followCurrent = () => !!S.brand.fxFollow || (engine === 'longpipe' ? !!cur().reframe : !!cur().track);
        const followFraming = () => (S.brand.fxFollow ? (S.brand.fxFraming || 'medium') : (cur().framing || 'medium'));
        const setFollowScope = async (scope) => {
          const wasOn = followCurrent();
          const framing = followFraming();
          followScope = scope === 'source' ? 'source' : 'global';
          S.brand.fxFollowScope = followScope;
          saveStudio();
          if (!wasOn) { sync(); return; }
          if (followScope === 'global') {
            await apply(engine === 'longpipe' ? { reframe: false } : { track: false });
            await applyGlobalReframe(true, framing);
          } else {
            if (S.brand.fxFollow) await applyGlobalReframe(false, S.brand.fxFraming || 'medium');
            await apply(engine === 'longpipe' ? { reframe: true, framing } : { track: true, framing });
          }
          sync();
        };
        const setEngine = async (next) => {
          if (!isCam || next === engine) return;
          const bg = cur();
          if (next === 'longpipe') {
            vfx.forget(id);
            try {
              await lp.enable(id, s, comp, { ...LP_DEFAULT, bg: bg.bg, blur: bg.blur, image: bg.image, color: bg.color, touchup: false, touchupStrength: 60, reframe: false });
              engine = 'longpipe';
            } catch (e) {
              engine = 'mediapipe';
              toast('Efeitos avançados: ' + (e?.message || 'não foi possível iniciar'), 'err');
              await vfx.set(id, { bg: bg.bg, blur: bg.blur, image: bg.image, color: bg.color, track: false }).catch(() => { });
            }
          } else {
            const c = lp.get(id) || bg;
            lp.disable(id);
            engine = 'mediapipe';
            await vfx.set(id, { bg: c.bg, blur: c.blur, image: c.image, color: c.color, track: false }).catch(() => { });
          }
          persist();
          sync();
          renderTiles();
        };
        const gallery = () => {
          const c = cur();
          const list = [...FX_BACKGROUNDS];
          if (c.image && !list.some((b) => b.url === c.image)) list.push({ url: c.image, label: 'Sua imagem' });
          $('#fx-gal', m).innerHTML =
            list.map((b) => `<button class="fx-img" data-url="${esc(b.url)}" title="${esc(b.label)}" style="background-image:url('${esc(b.url)}')"></button>`).join('') +
            `<button class="fx-img add" id="fx-up" title="Enviar imagem do computador">${icons.plus}</button>`;
          $$('#fx-gal .fx-img[data-url]', m).forEach((t) => (t.onclick = () => apply({ image: t.dataset.url })));
          $('#fx-up', m).onclick = async () => {
            const f = await pickFile('image/*');
            if (!f) return;
            try {
              const url = await readImage(f, 1280, 'image/jpeg');
              apply({ image: url });
              gallery();
              sync();
            } catch {
              toast('Não foi possível abrir a imagem', 'err');
            }
          };
        };
        gallery();
        $$('#fx-engine button', m).forEach((b) => (b.onclick = () => setEngine(b.dataset.k)));
        $$('#fx-bg button', m).forEach((b) => (b.onclick = () => apply({ bg: b.dataset.k })));
        $('#fx-blur', m).oninput = (e) => apply({ blur: +e.target.value });
        $('#fx-color', m).oninput = (e) => apply({ color: e.target.value });
        $('#fx-enhance', m).onchange = (e) => apply({ enhance: e.target.checked });
        $('#fx-enhance-str', m).oninput = (e) => apply({ enhanceStrength: +e.target.value });
        $('#fx-touch', m).onchange = (e) => apply({ touchup: e.target.checked });
        $('#fx-touch-str', m).oninput = (e) => apply({ touchupStrength: +e.target.value });
        $('#fx-follow-on', m).onchange = async (e) => {
          const on = e.target.checked;
          const framing = followFraming();
          S.brand.fxFollowScope = followScope;
          saveStudio();
          if (followScope === 'global') await applyGlobalReframe(on, framing);
          else await apply(engine === 'longpipe' ? { reframe: on, framing } : { track: on, framing });
        };
        $$('#fx-follow-scope button', m).forEach((b) => (b.onclick = () => setFollowScope(b.dataset.scope)));
        $$('#fx-follow-fr button', m).forEach((b) => (b.onclick = async () => {
          if (followScope === 'global') await applyGlobalReframe(!!S.brand.fxFollow, b.dataset.k);
          else await apply({ framing: b.dataset.k });
        }));
        $('#fx-reset', m).onclick = () => apply(engine === 'longpipe' ? { bg: 'off', touchup: false } : { bg: 'off', track: false, enhance: false });
        sync();
        // prévia ao vivo (para sozinha quando o modal fecha)
        const loop = () => {
          if (!cv.isConnected) return;
          const src = S.sources.get(id);
          const v = src?.el;
          cx.fillStyle = '#000';
          cx.fillRect(0, 0, 480, 270);
          if (!src?.camOff && v && v.videoWidth && v.readyState >= 2) {
            const fx = engine === 'longpipe' ? null : vfx.frame(id, v);
            const thumb = fx || { img: v, w: v.videoWidth, h: v.videoHeight, focus: null };
            const gf = vfx.globalFocus?.(id, v) || null;
            if (gf) thumb.focus = gf;
            drawFxThumb(cx, thumb, 480, 270);
          } else {
            cx.fillStyle = '#8a8aa0';
            cx.font = '600 15px Inter, sans-serif';
            cx.textAlign = 'center';
            cx.fillText(window.CDi18n?.t?.('Câmera desligada — ligue para ver a prévia') || 'Câmera desligada — ligue para ver a prévia', 240, 140);
          }
          if (engine === 'longpipe') {
            const b = lp.backend(id);
            st.textContent = lp.error(id) || (b === null ? 'Carregando efeitos avançados…' : b === 'none' ? 'Sem WebGPU/WebGL2 neste aparelho — use o modo rápido' : 'Efeitos avançados (' + (b === 'webgpu' ? 'WebGPU' : 'WebGL2') + ')');
          } else {
            st.textContent = vfx.status === 'loading' ? 'Carregando motor de efeitos…' : vfx.status === 'error' ? 'Erro: ' + vfx.error : '';
          }
          st.hidden = !st.textContent;
          requestAnimationFrame(loop);
        };
        loop();
      },
    },
  );
  renderTiles();
}

// Modal de enquadramento por fonte: vale para câmera, tela, mídia, imagem e entradas.
// O programa atualiza ao vivo; ao cancelar, o ajuste anterior volta.
async function openSourceAdjust(id) {
  const s = S.sources.get(id);
  if (!s) return;
  const fallbackFit = ['screen', 'media', 'image'].includes(s.kind) ? 'contain' : 'cover';
  const old = s.adjust ? normalizeAdjust(s.adjust) : null;
  const draft = old ? structuredClone(old) : normalizeAdjust({ fit: fallbackFit });
  const fmtPct = (v) => `${Math.round(Number(v) * 100)}%`;
  const fmtPan = (v) => `${Number(v) > 0 ? '+' : ''}${Math.round(Number(v) * 100)}%`;
  const applyDraft = () => setSourceAdjust(s, normalizeAdjust(draft));
  let saved = false;
  await modal(
    `<div class="srcadj">
      <header class="srcadj-head">
        <span class="srcadj-ico">${icons.crop}</span>
        <div class="srcadj-heading">
          <span class="srcadj-eyebrow">ENQUADRAMENTO DA FONTE</span>
          <h3>${esc(s.label || 'Fonte')}</h3>
          <p>Posição, zoom e corte dentro do espaço do layout.</p>
        </div>
        <span class="srcadj-live"><i></i>PRÉVIA AO VIVO</span>
      </header>
      <div class="srcadj-layout">
        <section class="srcadj-preview">
          <div class="srcadj-monitor">
            <canvas id="sa-cv" width="640" height="360"></canvas>
            <div class="srcadj-guides" aria-hidden="true"></div>
            <div class="srcadj-hud"><span>PREVIEW</span><b>${esc(s.label || 'Fonte')}</b><em>16:9</em></div>
            <span class="srcadj-nosignal" id="sa-st" hidden></span>
          </div>
          <p class="srcadj-tip"><b>Dica:</b> o corte é aplicado antes do enquadramento. O programa atualiza enquanto você ajusta.</p>
          <div class="srcadj-presets">
            <span>Atalhos</span>
            <button type="button" data-preset="fill">Preencher</button>
            <button type="button" data-preset="contain">Conter</button>
            <button type="button" data-preset="center">Centralizar</button>
          </div>
        </section>
        <section class="srcadj-panel">
          <div class="srcadj-group">
            <div class="srcadj-group-head"><span>01</span><div><b>Enquadramento</b><small>Como a fonte ocupa o espaço</small></div></div>
            <div class="srcadj-seg" id="sa-fit">
              <button type="button" data-v="cover" title="Preenche o espaço (pode cortar as bordas)">Preencher</button>
              <button type="button" data-v="contain" title="Mostra a fonte inteira (pode deixar tarjas)">Conter</button>
            </div>
            <p class="hint">Câmera enviada em retrato (ex.: CastLink na vertical) aparece inteira com fundo desfocado; “Preencher” força o corte em 16:9.</p>
          </div>
          <div class="srcadj-group">
            <div class="srcadj-group-head"><span>02</span><div><b>Movimento</b><small>Zoom e posição da imagem</small></div></div>
            <div class="srcadj-grid">
              <label class="srcadj-range"><span>Zoom <b id="sa-zoom-v"></b></span><input type="range" id="sa-zoom" min="10" max="300" step="1"></label>
              <label class="srcadj-range"><span>Posição X <b id="sa-x-v"></b></span><input type="range" id="sa-x" min="-100" max="100" step="1"></label>
              <label class="srcadj-range"><span>Posição Y <b id="sa-y-v"></b></span><input type="range" id="sa-y" min="-100" max="100" step="1"></label>
            </div>
          </div>
          <div class="srcadj-group">
            <div class="srcadj-group-head"><span>03</span><div><b>Corte da fonte</b><small>Recorte as quatro bordas</small></div></div>
            <div class="srcadj-grid srcadj-grid-2">
              <label class="srcadj-range"><span>Topo <b id="sa-ct-v"></b></span><input type="range" id="sa-ct" min="0" max="50" step="1"></label>
              <label class="srcadj-range"><span>Direita <b id="sa-cr-v"></b></span><input type="range" id="sa-cr" min="0" max="50" step="1"></label>
              <label class="srcadj-range"><span>Baixo <b id="sa-cb-v"></b></span><input type="range" id="sa-cb" min="0" max="50" step="1"></label>
              <label class="srcadj-range"><span>Esquerda <b id="sa-cl-v"></b></span><input type="range" id="sa-cl" min="0" max="50" step="1"></label>
            </div>
          </div>
        </section>
      </div>
      <footer class="srcadj-foot">
        <button class="btn ghost" id="sa-reset">Restaurar</button>
        <span class="srcadj-foot-hint">Salvo por fonte · alterações no programa em tempo real</span>
        <button class="btn" data-close>Cancelar</button>
        <button class="btn primary" id="sa-apply" data-save>Aplicar ajuste</button>
      </footer>
    </div>`,
    {
      onMount: (m, close) => {
        const q = (x) => m.querySelector(x);
        const cv = q('#sa-cv');
        const cx = cv.getContext('2d');
        const sync = () => {
          const a = draft;
          for (const b of m.querySelectorAll('#sa-fit button')) b.classList.toggle('active', b.dataset.v === a.fit);
          q('#sa-zoom').value = Math.round(a.zoom * 100);
          q('#sa-x').value = Math.round(a.x * 100);
          q('#sa-y').value = Math.round(a.y * 100);
          q('#sa-ct').value = Math.round(a.crop.t * 100);
          q('#sa-cr').value = Math.round(a.crop.r * 100);
          q('#sa-cb').value = Math.round(a.crop.b * 100);
          q('#sa-cl').value = Math.round(a.crop.l * 100);
          q('#sa-zoom-v').textContent = fmtPct(a.zoom);
          q('#sa-x-v').textContent = fmtPan(a.x);
          q('#sa-y-v').textContent = fmtPan(a.y);
          q('#sa-ct-v').textContent = fmtPct(a.crop.t);
          q('#sa-cr-v').textContent = fmtPct(a.crop.r);
          q('#sa-cb-v').textContent = fmtPct(a.crop.b);
          q('#sa-cl-v').textContent = fmtPct(a.crop.l);
        };
        const set = (k, v) => { draft[k] = v; applyDraft(); };
        const setCrop = (k, v) => { draft.crop[k] = v; applyDraft(); };
        for (const b of m.querySelectorAll('#sa-fit button')) {
          b.onclick = () => { draft.fit = b.dataset.v; applyDraft(); sync(); };
        }
        for (const b of m.querySelectorAll('[data-preset]')) {
          b.onclick = () => {
            if (b.dataset.preset === 'center') {
              draft.x = 0;
              draft.y = 0;
            } else {
              draft.fit = b.dataset.preset;
              draft.zoom = 1;
              draft.x = 0;
              draft.y = 0;
            }
            applyDraft();
            sync();
          };
        }
        q('#sa-zoom').oninput = (e) => { set('zoom', +e.target.value / 100); q('#sa-zoom-v').textContent = fmtPct(draft.zoom); };
        q('#sa-x').oninput = (e) => { set('x', +e.target.value / 100); q('#sa-x-v').textContent = fmtPan(draft.x); };
        q('#sa-y').oninput = (e) => { set('y', +e.target.value / 100); q('#sa-y-v').textContent = fmtPan(draft.y); };
        for (const [k, el, out] of [['t', '#sa-ct', '#sa-ct-v'], ['r', '#sa-cr', '#sa-cr-v'], ['b', '#sa-cb', '#sa-cb-v'], ['l', '#sa-cl', '#sa-cl-v']]) {
          q(el).oninput = (e) => { setCrop(k, +e.target.value / 100); q(out).textContent = fmtPct(draft.crop[k]); };
        }
        q('#sa-reset').onclick = () => {
          Object.assign(draft, normalizeAdjust({ fit: fallbackFit }));
          draft.crop = { l: 0, r: 0, t: 0, b: 0 };
          applyDraft();
          sync();
        };
        q('#sa-apply').onclick = () => {
          const map = { ...(S.brand.sourceAdjust || {}), [id]: normalizeAdjust(draft) };
          S.brand.sourceAdjust = map;
          saveStudio();
          saved = true;
          close(true);
        };
        sync();
        applyDraft();
        const loop = () => {
          if (!cv.isConnected) return;
          const src = S.sources.get(id);
          const el = src?.el;
          const vw = el instanceof HTMLImageElement ? el.naturalWidth : el?.videoWidth;
          const vh = el instanceof HTMLImageElement ? el.naturalHeight : el?.videoHeight;
          cx.fillStyle = '#05050a';
          cx.fillRect(0, 0, cv.width, cv.height);
          if (el && vw > 0 && (el instanceof HTMLImageElement || el.readyState >= 2)) {
            drawFramed(cx, el, 0, 0, cv.width, cv.height, vw, vh, src.adjust);
            q('#sa-st').textContent = '';
            q('#sa-st').hidden = true;
          } else {
            cx.fillStyle = '#8a8aa0';
            cx.font = '600 16px Inter, sans-serif';
            cx.textAlign = 'center';
            cx.textBaseline = 'middle';
            cx.fillText(window.CDi18n?.t?.(src?.kind === 'media' && src.camOff ? 'Fonte somente de áudio' : 'Sem sinal — a prévia aparece quando a fonte carregar') || (src?.kind === 'media' && src.camOff ? 'Fonte somente de áudio' : 'Sem sinal — a prévia aparece quando a fonte carregar'), cv.width / 2, cv.height / 2);
            q('#sa-st').textContent = '';
            q('#sa-st').hidden = true;
          }
          requestAnimationFrame(loop);
        };
        loop();
      },
    },
  );
  if (!saved) setSourceAdjust(s, old);
}

// =====================================================================
// Controles locais
// =====================================================================
function renderControls() {
  const mic = $('#c-mic');
  if (!mic) return; // controles ainda não montados (addVideoSource roda antes do DOM em alguns fluxos)
  mic.classList.toggle('off', !S.local.micOn);
  mic.querySelector('.ctrl-ico').innerHTML = S.local.micOn ? icons.mic : icons.micOff;
  const cam = $('#c-cam');
  cam.classList.toggle('off', !S.local.camOn);
  cam.querySelector('.ctrl-ico').innerHTML = S.local.camOn ? icons.cam : icons.camOff;
  $('#c-screen').classList.toggle('active', !!S.local.screen && S.local.screenMode !== 'tab');
  $('#c-tab').classList.toggle('active', !!S.local.screen && S.local.screenMode === 'tab');
  // cursor/nomes desligados são uma preferência, não um alerta: estilo neutro (vermelho é só para mic/câmera e REC/AO VIVO)
  const ccSup = cursorSupported();
  $('#c-cursor').classList.toggle('opt-off', ccSup && !cursorOn());
  $('#c-cursor').querySelector('span:last-child').textContent = ccSup ? (cursorOn() ? 'Cursor' : 'Sem cursor') : 'Cursor*';
  $('#c-cursor').title = ccSup
    ? 'Mostrar/ocultar o cursor do mouse ao compartilhar tela ou aba'
    : 'Este navegador não permite ocultar o cursor da captura de tela; compartilhe uma aba/janela ou use o OBS';
  const names = $('#c-names');
  if (names) {
    const p = !!S.brand.showNames;
    const v = S.brand.showMediaNames !== false;
    names.classList.toggle('opt-off', !p && !v);
    names.setAttribute('aria-pressed', String(p || v));
    names.querySelector('span:last-child').textContent = p && v ? 'Nomes' : p ? 'Só pessoas' : v ? 'Só vídeos' : 'Sem nomes';
  }
}

// Tela cheia: PROGRAMA, PRÉVIA ou a mesa inteira (PRÉVIA | transição | PROGRAMA + fontes, como o multiview do vMix).
// Os botões têm data-fs; F = programa, Shift+F = mesa inteira (no modo Estúdio vira o programa).
const FS_TARGETS = { program: () => $('#program'), pvw: () => $('.sw-pvw'), wall: () => $('.stage-wrap'), studio: () => $('.studio') };
async function fsToggle(kind) {
  const el = FS_TARGETS[kind]?.();
  if (!el) return;
  const entering = !isFull(el);
  await toggleFull(el);
  // na tela cheia nativa o próprio navegador avisa "Esc para sair" (e o toast ficaria atrás do elemento)
  if (entering && isFull(el) && !document.fullscreenElement) toast('Tela cheia: toque no botão do canto ou em Voltar para sair');
}
function bindFullscreen() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-fs]');
    if (!b || !b.closest('.studio')) return;
    e.stopPropagation();
    fsToggle(b.dataset.fs);
  });
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.repeat) return;
    if (e.code !== 'KeyF' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.modal-back')) return;
    const aid = e.shiftKey ? 'fullscreen.studio' : 'fullscreen.program';
    if (isShortcutRebound(aid)) return;
    e.preventDefault();
    fsToggle(e.shiftKey && S.switcher ? 'wall' : 'program');
  });
  // o ícone de cada botão mostra se aquele alvo está em tela cheia; a mesa em tela cheia ganha .fs-wall no estúdio
  onFullChange((el) => {
    document.querySelectorAll('.studio [data-fs]').forEach((b) => {
      const on = !!el && FS_TARGETS[b.dataset.fs]?.() === el;
      b.classList.toggle('on', on);
      b.innerHTML = (on ? icons.shrink : icons.expand) + (b.dataset.label ? `<span>${esc(on ? 'Sair' : b.dataset.label)}</span>` : '');
      b.title = on ? 'Sair da tela cheia (Esc)' : b.dataset.tip || b.title;
    });
    $('.studio')?.classList.toggle('fs-wall', !!el && el === FS_TARGETS.wall());
  });
  document.querySelectorAll('.studio [data-fs]').forEach((b) => (b.dataset.tip = b.title));
}

function bindUI() {
  $('#c-mic').onclick = () => {
    S.local.micOn = !S.local.micOn;
    mixer.setMuted('host:mic', !S.local.micOn, { save: false });
    savePrefs({ micOn: S.local.micOn });
    renderControls();
  };
  $('#c-cam').onclick = async () => {
    S.local.camOn = !S.local.camOn;
    if (S.local.camOn && !S.local.cam) {
      try {
        // Se o lobby ainda está abrindo a câmera, aproveita a mesma promessa em vez de abrir outra
        // getUserMedia (a segunda chamada pode conflitar com a permissão pendente).
        if (S.local.media) {
          const m = await S.local.media.catch(() => null);
          if (m?.camStream) S.local.cam = m.camStream;
        }
        if (!S.local.cam) S.local.cam = await getCamera(loadPrefs().camId, loadPrefs().quality);
      } catch (e) {
        S.local.camOn = false;
        toast('Câmera indisponível: ' + e.message, 'err');
      }
    }
    S.local.cam?.getVideoTracks().forEach((t) => (t.enabled = S.local.camOn));
    addVideoSource('host:cam', S.local.cam, { camOff: !S.local.camOn });
    savePrefs({ camOn: S.local.camOn });
    renderControls();
  };
  $('#c-cam-recover').onclick = () => reopenHostCamera();
  // Atalhos globais de Replay & VAR: funcionam com o foco no estúdio e mandam o comando para o console.
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.repeat) return;
    if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.modal-back')) return;
    const isF = e.code === 'F8' || e.code === 'F9' || e.code === 'F10';
    const isSave = e.code === 'KeyS' && (e.ctrlKey || e.metaKey) && e.altKey;
    if (!isF && !isSave) return;
    e.preventDefault();
    if (!replayEngine) return;
    if (isSave) {
      if (!replayEngine.sendCommand({ action: 'save' })) toast('Abra o console Replay & VAR para salvar o lance', 'info');
      return;
    }
    const secs = e.code === 'F8' ? 5 : e.code === 'F9' ? 10 : e.shiftKey ? 30 : 15;
    if (!replayEngine.sendCommand({ action: 'replay', seconds: secs })) toast('Abra o console Replay & VAR para usar F8/F9/F10', 'info');
  });
  $('#c-screen').onclick = () => (S.local.screen ? stopScreen() : startScreen('screen'));
  $('#c-tab').onclick = () => (S.local.screen ? stopScreen() : startScreen('tab'));
  $('#c-cursor').onclick = async () => {
    if (!cursorSupported()) {
      toast('Este navegador não permite esconder o cursor na captura de tela. Compartilhe uma aba/janela ou capture pelo OBS.', 'info');
      return;
    }
    const on = !cursorOn();
    const live = await setCursor(on, S.local.screen);
    renderControls();
    toast(on ? 'Cursor do mouse visível' : 'Cursor do mouse oculto', live || !S.local.screen ? 'ok' : undefined);
    if (!live) toast('Para aplicar nesta captura, pare e compartilhe novamente.');
  };
  // clique = liga/desliga TODOS os nomes (pessoas e vídeos juntos); a setinha escolhe só um dos grupos
  $('#c-names').onclick = () => {
    const any = !!S.brand.showNames || S.brand.showMediaNames !== false;
    setBrand({ showNames: !any, showMediaNames: !any });
    toast(any ? 'Nomes ocultos (pessoas e vídeos)' : 'Nomes na tela (pessoas e vídeos)');
  };
  $('#c-names-opt').onclick = (e) => {
    e.stopPropagation();
    $('#names-menu')?.remove();
    const r = e.currentTarget.getBoundingClientRect();
    const m = h(`<div id="names-menu" class="names-menu" style="left:${Math.max(8, r.left - 60)}px;bottom:${innerHeight - r.top + 8}px">
      <label class="check"><input type="checkbox" id="nm-p" ${S.brand.showNames ? 'checked' : ''}><span>Nomes das pessoas</span></label>
      <label class="check"><input type="checkbox" id="nm-v" ${S.brand.showMediaNames !== false ? 'checked' : ''}><span>Nomes dos vídeos</span></label>${CAN_SHARE_SCREEN ? `<label class="check"><input type="checkbox" id="nm-c" ${cursorOn() ? 'checked' : ''}><span>Cursor do mouse (ao compartilhar tela)</span></label>` : ''}</div>`);
    document.body.append(m);
    $('#nm-p', m).onchange = (ev) => setBrand({ showNames: ev.target.checked });
    $('#nm-v', m).onchange = (ev) => setBrand({ showMediaNames: ev.target.checked });
    const nc = $('#nm-c', m);
    if (nc) nc.onchange = () => $('#c-cursor').onclick();
    const close = (ev) => {
      if (m.contains(ev.target)) return;
      m.remove();
      document.removeEventListener('pointerdown', close, true);
    };
    setTimeout(() => document.addEventListener('pointerdown', close, true), 0);
  };
  $('#c-media').onclick = () => {
    openSideTab('media'); // no mobile também revela a gaveta (consistente com "Dispositivos")
    openFilePicker($('#media-file'));
  };
  $('#media-file').onchange = (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    addMediaEntries(files);
  };
  $('#c-invite').onclick = showInvite;
  $('#c-intercom').onclick = () => toggleIntercomMini();
  $('#c-settings').onclick = showSettings;
  $('#c-leave').onclick = async () => {
    // `S.live` também fica true quando só está gravando (compat); a mensagem precisa ser honesta.
    const onAir = !!(S.streaming || S.vlive);
    const recording = !!S.recording;
    if ((onAir || recording) && !(await confirmDialog(
      `Você está ${onAir ? 'ao vivo' : 'gravando'}.\n\nEncerrar e sair do estúdio?`,
      { ok: onAir ? 'Encerrar e sair' : 'Parar e sair', danger: true },
    ))) return;
    if (S.live) broadcaster?.stop();
    if (S.vlive) vBroadcaster?.stop();
    if (audioGroups?.active()) audioGroups.stopAll();
    sig?.close();
    setTimeout(() => (location.href = '/'), S.live || S.vlive ? 1500 : 0);
  };
  $('#btn-panel').onclick = () => {
    const st = $('.studio');
    const side = $('#side');
    if (side && getComputedStyle(side).position === 'fixed') st.classList.toggle('panel-open');
    else if (st.classList.contains('side-closed')) { setSideMini(false, { save: false }); setSideClosed(false); }
    else setSideClosed(true);
    // Ao abrir a gaveta no celular, pinta a aba ativa; sem isso o corpo da gaveta
    // aparecia vazio até o usuário tocar em um grupo.
    if (st.classList.contains('panel-open')) {
      const tab = $('#side .tab.active')?.dataset.tab || S.tab || 'media';
      try { switchTab(tab); } catch { }
    }
    syncPanelState();
  };
  const btnModeStudio = $('#btn-mode-studio');
  if (btnModeStudio) btnModeStudio.onclick = () => { if (S.switcher) switcher.toggle(); };
  $('#btn-switcher').onclick = () => switcher.toggle();
  const btnAutoPlay = $('#btn-autoplay');
  if (btnAutoPlay) {
    btnAutoPlay.onclick = () => {
      const next = !autoPlayMediaEnabled();
      setBrand({ autoPlayMedia: next });
      toast(next
        ? 'Auto play ligado — vídeos começam ao entrar no PGM/palco (um por vez).'
        : 'Auto play desligado — use Tocar manualmente.', 'info');
    };
    renderAutoPlayBtn();
  }
  bindFullscreen();
  $('.studio').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) { ev.currentTarget.classList.remove('panel-open'); syncPanelState(); }
  });
  $('#btn-live').onclick = () => (S.streaming ? stopLive() : openGoLive());
  $('#btn-record').onclick = () => (S.recording ? stopRecord() : openRecordModal());
  $('#btn-multirec')?.addEventListener('click', () => multiRec?.open());
  $$('.sq-pill[data-goto-tab]').forEach((b) => (b.onclick = () => openSideTab(b.dataset.gotoTab)));
  $('#sq-open-pad')?.addEventListener('click', () => {
    music?.setViewMode?.('pad');
    openSideTab('music');
  });
  $('#sq-open-pad')?.addEventListener('dblclick', () => music?.openPadWindow?.());
  $$('.tab[data-tab]').forEach((t) => (t.onclick = () => switchTab(t.dataset.tab)));
  $$('.grp[data-group]').forEach(
    (g) =>
    (g.onclick = () => {
      const st = $('.studio');
      // modo ícones: clicar no ícone da seção já aberta fecha o painel flutuante
      if (st.classList.contains('side-fly') && g.classList.contains('active')) return closeSideFly();
      openSideTab(lastTabOf[g.dataset.group] || TAB_GROUPS.find((x) => x.id === g.dataset.group).tabs[0][0]);
    }),
  );
  $('#btn-side-mini').onclick = () => setSideMini(!$('.studio').classList.contains('side-mini'));
  $('#side-pin').onclick = () => setSideMini(false);
  $('#side-fly-close').onclick = closeSideFly;
  $('#side-drawer-close').onclick = closePanelDrawer;
  // painel flutuante fecha com Esc ou clicando fora dele (como um menu)
  document.addEventListener('pointerdown', (e) => {
    if (!$('.studio')?.classList.contains('side-fly')) return;
    if (e.target.closest?.('.side, .modal-back, .toast, .menu, .pop')) return;
    closeSideFly();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('.modal-back')) return;
    if ($('.studio')?.classList.contains('side-fly')) closeSideFly();
    else closePanelDrawer();
  });
  $('#layouts').onclick = (e) => {
    const act = e.target.closest('[data-act]');
    if (act) return editLayout(act.dataset.act === 'edit' ? S.layout : null);
    const b = e.target.closest('[data-layout]');
    if (!b) return;
    setLayout(b.dataset.layout);
  };
  $('#layouts').ondblclick = (e) => {
    const b = e.target.closest('[data-layout^="c-"]');
    if (b) editLayout(b.dataset.layout);
  };
}

async function editLayout(id) {
  const list = [...(S.brand.customLayouts || [])];
  const cur = id ? list.find((c) => c.id === id) : null;
  const res = await openLayoutEditor(cur);
  if (!res) return;
  if (res.action === 'delete') {
    setBrand({ customLayouts: list.filter((c) => c.id !== id) });
    if (S.layout === id) setLayout('grid');
    else renderLayouts();
    return;
  }
  const i = list.findIndex((c) => c.id === res.layout.id);
  if (i >= 0) list[i] = res.layout;
  else list.push(res.layout);
  setBrand({ customLayouts: list.slice(-12) });
  setLayout(res.layout.id);
  toast(`Layout "${res.layout.label}" salvo`, 'ok');
}

// troca de layout do modo Ritmo: não grava no estúdio (o Diretor restaura o layout original ao desligar)
function softLayout(l) {
  if (S.layout === l) return;
  if (!LAYOUTS.some((x) => x.id === l) && !(S.brand.customLayouts || []).some((c) => c.id === l)) return;
  if (!S.switcher && comp.freeScene) {
    comp.clearScene();
    comp.setStage(S.stage);
  }
  S.layout = l;
  comp.layout = l;
  renderLayouts();
}
function setLayout(l) {
  if (!LAYOUTS.some((x) => x.id === l) && !(S.brand.customLayouts || []).some((c) => c.id === l)) return;
  const manualLayout = !productionScenes?.isApplying?.();
  if (manualLayout && S.switcher && switcher?.getDockMode?.() === 'scenes' && productionScenes?.setPreviewSceneLayout?.(l)) {
    return;
  }
  if (manualLayout && comp.freeScene && (!S.switcher || switcher?.getDockMode?.() === 'cams')) {
    comp.clearScene();
    comp.setStage(S.stage);
    productionScenes?.onManualLayout?.();
  }
  S.layout = l;
  comp.layout = S.layout;
  S.brand.layout = S.layout;
  if (S.solo) setSolo(null);
  renderLayouts();
  saveStudio();
  productionScenes?.syncActive();
}

// ---- Co-host: convidados promovidos que editam a live em tempo real ----
function toggleCohost(id) {
  const g = S.guests.get(id);
  if (!g) return;
  g.cohost = !g.cohost;
  sig.send({ type: 'set-cohost', id, on: g.cohost });
  toast(g.cohost ? `${g.name} agora é co-host` : `${g.name} não é mais co-host`, 'ok');
  renderTiles();
}

function runCohostCmd(m) {
  // controle remoto (QR) já foi autenticado pela chave do link no servidor
  const g = m.remote ? { name: m.name || 'Controle', cohost: true } : S.guests.get(m.from);
  if (!g?.cohost) return; // autorização também no host
  const c = m.cmd || {};
  const src = (id) => S.sources.get(id)?.label || 'uma fonte';
  let what = '';
  switch (c.op) {
    case 'layout':
      setLayout(c.layout);
      what = 'trocou o layout';
      break;
    case 'scene': {
      const i = Number(c.index);
      if (Number.isInteger(i) && i >= 0 && i < 6) scenes?.apply(i);
      what = 'aplicou uma cena';
      break;
    }
    case 'stage':
      if (S.sources.has(c.id) && S.stage.includes(c.id) !== !!c.on) toggleStage(c.id);
      what = c.on ? `colocou ${src(c.id)} no palco` : `tirou ${src(c.id)} do palco`;
      break;
    case 'solo':
      if (c.id ? S.sources.has(c.id) && S.solo !== c.id : S.solo) setSolo(c.id);
      what = c.id ? 'ativou o solo' : 'desativou o solo';
      break;
    case 'banner':
      if (S.activeBanner !== c.id && S.banners.some((b) => b.id === c.id)) toggleBanner(c.id);
      else if (S.activeBanner === c.id) toggleBanner(c.id);
      what = 'trocou o banner';
      break;
    case 'hide-banner':
      if (S.activeBanner) toggleBanner(S.activeBanner);
      what = 'ocultou o banner';
      break;
    case 'quick-banner':
      if (S.activeBanner) toggleBanner(S.activeBanner);
      toggleBanner('cohost:quick', { title: c.title, subtitle: c.subtitle, style: 'bar', pos: 'bl', dur: 8 });
      what = 'enviou um banner';
      break;
    case 'message': {
      const was = messages?.airId === c.id;
      if (messages?.toggleExternal?.(c.id)) what = was ? 'tirou uma mensagem do ar' : 'colocou uma mensagem no ar';
      break;
    }
    case 'replay': {
      const sec = Math.max(1, Math.min(60, Number(c.sec) || 10));
      cohostReplay(sec);
      what = 'mandou um replay de ' + sec + 's';
      break;
    }
    case 'replay-play':
      replayEngine?.playPlayout?.();
      what = 'voltou a tocar o replay';
      break;
    case 'replay-pause':
      replayEngine?.pausePlayout?.();
      what = 'pausou o replay';
      break;
    case 'replay-live':
      replayEngine?.stopPlayout?.();
      what = 'voltou ao vivo';
      break;
    case 'replay-speed':
      if (Number.isFinite(Number(c.speed)) && replayEngine?.isPlayoutOnAir?.()) {
        replayEngine.setPlayoutSpeed?.(Number(c.speed));
        what = 'mudou a velocidade do replay';
      }
      break;
    case 'mic':
      if (S.guests.has(c.to)) sig.send({ type: 'control', to: c.to, action: c.action });
      what = c.action === 'mute' ? 'silenciou um microfone' : 'pediu para ativar um microfone';
      break;
    default:
      return;
  }
  toast(`${g.name} (co-host) ${what}`);
}

// Gatilho de replay do co-host: puxa o buffer e coloca direto no PGM (mesmo fluxo do controle remoto).
async function cohostReplay(sec) {
  const eng = replayEngine;
  if (!eng) return;
  if (!eng.isBufferActive?.()) eng.startBuffer?.();
  const clip = await eng.createClip(sec);
  if (!clip) {
    toast('Buffer ainda não tem ' + sec + 's. Aguarde um pouco.', 'err');
    return;
  }
  eng.playoutReplay?.({ url: clip.url, speed: 0.5, currentTime: 0, audioRoute: 'pgm', audioVolume: 0.8, wipe: true });
}

let lastCohostSnap = '';
function cohostSync() {
  if (!sig || ![...S.guests.values()].some((g) => g.cohost)) return;
  const snap = {
    layout: S.layout,
    // lista completa com ícones: o painel do co-host mostra miniaturas iguais às do estúdio
    allLayouts: true,
    layouts: [...LAYOUTS.map((l) => ({ id: l.id, label: l.label, icon: l.icon })), ...(S.brand.customLayouts || []).map((c) => ({ id: c.id, label: c.label, icon: slotsIcon(c.slots) }))],
    solo: S.solo || null,
    stage: [...S.stage],
    live: !!S.live,
    activeBanner: S.activeBanner || null,
    banners: S.banners.map((b) => ({ id: b.id, title: b.title, subtitle: b.subtitle })),
    messages: (messages?.items?.() || [])
      .filter((m) => m.text || m.audio)
      .slice(0, 6)
      .map((m) => ({ id: m.id, name: m.name || '', text: String(m.text || '').slice(0, 120), audio: !!m.audio, duration: m.dur || 0, source: m.source || 'public', air: messages.airId === m.id })),
    replay: (() => {
      try {
        const s = replayEngine?.getStats?.() || {};
        const ps = replayEngine?.getPlayoutState?.() || {};
        return {
          active: !!s.active,
          duration: Number(s.duration) || 0,
          max: Number(s.maxDuration) || 45,
          onAir: !!ps.onAir,
          paused: !!ps.paused,
          speed: Number(ps.speed) || 1,
          time: Number(ps.time) || 0,
        };
      } catch {
        return { active: false, duration: 0, max: 45, onAir: false, paused: false, speed: 1, time: 0 };
      }
    })(),
    items: [...S.sources.values()].map((s) => ({ id: s.id, label: s.label || '', kind: s.kind, ownerId: s.ownerId, micOn: s.micOn, camOff: !!s.camOff })),
  };
  const j = JSON.stringify(snap);
  if (j === lastCohostSnap) return;
  lastCohostSnap = j;
  sig.send({ type: 'cohost-state', state: snap });
}

function renderLayouts() {
  syncSceneTile();
  const box = $('#layouts');
  if (!box) return;
  const minBtn = $('#bs-min');
  const groupBtn = $('#bs-group');
  const blocksBtn = $('#bs-blocks');
  const custom = S.brand.customLayouts || [];
  const btn = (l) => `<button class="layout-btn" data-layout="${l.id}" title="${esc(l.label)}${l.id.startsWith('c-') ? ' (duplo clique para editar)' : ''}"><svg viewBox="0 0 48 28">${l.icon}</svg></button>`;
  box.innerHTML =
    '<span class="lay-lbl" aria-hidden="true">Layout</span>' +
    LAYOUTS.map(btn).join('') +
    (custom.length ? '<i class="lay-sep"></i>' : '') +
    custom.map((c) => btn({ id: c.id, label: c.label, icon: slotsIcon(c.slots) })).join('') +
    '<button class="layout-btn add" data-act="new" title="Criar layout personalizado">＋</button>' +
    (S.layout.startsWith('c-') ? '<button class="layout-btn add" data-act="edit" title="Editar o layout atual">✎</button>' : '');
  $$('.layout-btn[data-layout]').forEach((b) => b.classList.toggle('active', b.dataset.layout === S.layout));
  if (minBtn) box.append(minBtn);
  if (groupBtn) box.append(groupBtn);
  if (blocksBtn) box.append(blocksBtn);
}

async function startScreen(mode = 'screen') {
  try {
    await mixer.resume();
    const stream = mode === 'tab' ? await getTab() : await getScreen();
    S.local.screen = stream;
    S.local.screenMode = mode;
    const v = stream.getVideoTracks()[0];
    v.contentHint = mode === 'tab' ? 'motion' : 'detail';
    v.onended = stopScreen;
    const surface = v?.getSettings?.()?.displaySurface || (mode === 'tab' ? 'browser' : 'monitor');
    const isWindow = surface === 'window';
    let winLabel = isWindow
      ? (v.label ? v.label.replace(/^window:/i, '').trim() : 'Janela')
      : `${mode === 'tab' ? 'Aba' : 'Tela'} de ${S.local.name}`;
    addVideoSource('host:screen', stream, {
      kind: 'screen',
      surface,
      isWindow,
      label: winLabel,
      ownerId: 'host',
    });

    const attachScreenAudio = () => {
      const aTracks = stream.getAudioTracks();
      if (aTracks.length) {
        mixer.addStream('host:screen:audio', stream, { ownerId: 'host', stageKey: 'host:screen', monitor: false });
        const sa = mixer.sources.get('host:screen:audio');
        if (sa) {
          sa.ccRoute = true;
          mixer.setRoute('host:screen:audio', { program: true, monitor: false });
        }
        aTracks[0].onended = () => {
          if (!S.local.screenAudioAux) mixer.remove('host:screen:audio');
          renderAudioPanel();
        };
        aTracks[0].onunmute = () => {
          renderAudioPanel();
        };
      } else if (!S.local.screenAudioAux) {
        mixer.remove('host:screen:audio');
      }
      renderAudioPanel();
    };
    attachScreenAudio();
    stream.onaddtrack = attachScreenAudio;
    stream.onremovetrack = attachScreenAudio;

    setStage(['host:screen', ...S.stage]);
    if (S.layout === 'grid' || S.layout === 'split') {
      S.layout = 'sidebar';
      comp.layout = S.layout;
      renderLayouts();
    }
  } catch (e) {
    if (e.name !== 'NotAllowedError') toast('Falha ao compartilhar tela: ' + e.message, 'err');
  }
  renderControls();
}

// Entradas de áudio avulsas (placa/mesa/cabo virtual) e áudio de saída do PC.
// Ficam em canais próprios do mixer, independentes de câmera/tela.
let auxAudioSeq = 0;
function setAuxAudioSources(list) {
  S.local.audioSources = list;
}
function registerAuxAudioSource(id, name, tag, stream) {
  const list = (S.local.audioSources || []).filter((a) => a.id !== id);
  const item = { id, name, tag, stream };
  setAuxAudioSources([...list, item]);
  const src = mixer.addStream(id, stream, { ownerId: 'host', stageKey: id, monitor: false });
  if (src) {
    src.ccRoute = true;
    src.auxTag = tag;
    mixer.setCc(id, tag === 'ENTRADA', { save: false });
  }
  mixer.setRoute(id, { program: true, monitor: false });
  for (const t of stream.getAudioTracks()) t.onended = () => removeAudioSource(id);
  renderAudioPanel();
  return item;
}

// Fonte auxiliar a partir de um nó WebAudio (entradas ASIO). O `release` desliga
// o WebSocket e o worklet quando a fonte é removida pelo mixer ou pelo painel.
function registerAuxAudioNode(id, name, tag, node, release = null) {
  const list = (S.local.audioSources || []).filter((a) => a.id !== id);
  setAuxAudioSources([...list, { id, name, tag, node: null, release }]);
  const src = mixer.addNode(id, node, { ownerId: 'host', stageKey: id, monitor: false });
  if (!src) {
    setAuxAudioSources((S.local.audioSources || []).filter((a) => a.id !== id));
    try { release?.(); } catch { }
    return false;
  }
  src.ccRoute = true;
  src.auxTag = tag;
  if (typeof mixer.setCc === 'function') mixer.setCc(id, true, { save: false });
  mixer.setRoute(id, { program: true, monitor: false });
  renderAudioPanel();
  return true;
}

async function addAudioInput(deviceId = '') {
  try {
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    if (deviceId) audio.deviceId = { exact: deviceId };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    const track = stream.getAudioTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => t.stop());
      toast('Nenhuma entrada de áudio encontrada.', 'warn');
      return;
    }
    const id = `host:aux:${++auxAudioSeq}`;
    const name = String(track.label || 'Entrada de áudio').replace(/^(default|padrão|communications|comunicações)\s*[-–—]\s*/i, '').trim();
    registerAuxAudioSource(id, name || 'Entrada de áudio', 'ENTRADA', stream);
    toast(`Entrada “${name || 'Áudio'}” adicionada ao mixer.`, 'ok');
  } catch (e) {
    if (e.name !== 'NotAllowedError') toast('Não foi possível abrir a entrada de áudio: ' + e.message, 'err');
  }
}

async function capturePcAudio() {
  if (S.local.pcAudio) {
    removeAudioSource('host:pc:audio');
    return;
  }
  try {
    toast('Selecione "Tela inteira" e marque "Compartilhar áudio do sistema" para capturar a saída do PC.', 'info', 7000);
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: 320, height: 180, frameRate: 5 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, systemAudio: 'include' },
      systemAudio: 'include',
    });
    const tracks = stream.getAudioTracks();
    if (!tracks.length) {
      stream.getTracks().forEach((t) => t.stop());
      toast('Nenhum áudio detectado. Marque “Compartilhar áudio do sistema”.', 'warn', 5000);
      return;
    }
    // Mantém a trilha de vídeo viva (o Chromium pode encerrar o loopback se ela for parada),
    // mas desativada: nenhum vídeo entra no programa.
    stream.getVideoTracks().forEach((t) => (t.enabled = false));
    S.local.pcAudio = stream;
    registerAuxAudioSource('host:pc:audio', 'Áudio do PC', 'PC', stream);
    tracks[0].onended = () => {
      if (S.local.pcAudio === stream) removeAudioSource('host:pc:audio');
    };
    toast('Áudio de saída do PC adicionado ao mixer.', 'ok');
  } catch (e) {
    if (e.name !== 'NotAllowedError') toast('Não foi possível capturar o áudio do PC: ' + e.message, 'err');
  }
}

function removeAudioSource(id) {
  const item = (S.local.audioSources || []).find((a) => a.id === id);
  setAuxAudioSources((S.local.audioSources || []).filter((a) => a.id !== id));
  if (item?.stream) item.stream.getTracks().forEach((t) => t.stop());
  try { item?.release?.(); } catch { }
  if (id === 'host:pc:audio') S.local.pcAudio = null;
  mixer.remove(id);
  renderAudioPanel();
}

async function captureScreenAudioLoopback() {
  try {
    toast('Selecione "Tela inteira" e marque "Compartilhar áudio do sistema" para vincular o áudio do computador.', 'info', 7000);
    const audioStream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: 320, height: 180, frameRate: 5 },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        systemAudio: 'include',
      },
      systemAudio: 'include',
    });
    const aTracks = audioStream.getAudioTracks();
    if (!aTracks.length) {
      audioStream.getTracks().forEach((t) => t.stop());
      toast('Nenhum áudio detectado. Marque a caixinha "Compartilhar áudio do sistema".', 'warn', 5000);
      return false;
    }
    // Não para o vídeo auxiliar: no Chromium isso pode encerrar também a trilha de áudio do sistema.
    // Só o desativa (frames pretos a 5 fps custam quase nada).
    audioStream.getVideoTracks().forEach((t) => (t.enabled = false));

    if (S.local.screenAudioAux) {
      S.local.screenAudioAux.getTracks().forEach((t) => t.stop());
    }
    S.local.screenAudioAux = audioStream;

    await mixer.resume();
    // o mixer recebe um stream só com o áudio (evita o elemento de mídia segurar a trilha de vídeo)
    mixer.addStream('host:screen:audio', new MediaStream([aTracks[0]]), { ownerId: 'host', stageKey: 'host:screen', monitor: false });
    const screenAudioSrc = mixer.sources.get('host:screen:audio');
    if (screenAudioSrc) screenAudioSrc.ccRoute = true;
    // Captura só do áudio do PC não tem vídeo no palco: fica fixa no PGM para não depender de host:screen.
    mixer.setRoute('host:screen:audio', { program: true, monitor: false });
    aTracks[0].onended = () => {
      detachScreenAudio();
    };
    setTimeout(() => {
      if (S.local.screenAudioAux === audioStream && aTracks[0].readyState === 'ended') toast('A captura do áudio do computador foi encerrada. Tente de novo.', 'warn');
    }, 1500);
    renderAudioPanel();
    toast('Áudio do computador vinculado à janela com sucesso!', 'ok');
    return true;
  } catch (e) {
    if (e.name !== 'NotAllowedError') toast('Não foi possível capturar o áudio: ' + e.message, 'err');
    return false;
  }
}

async function attachDeviceAudioToScreen(deviceId) {
  if (!deviceId) return detachScreenAudio();
  try {
    const audioStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: deviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    if (S.local.screenAudioAux) {
      S.local.screenAudioAux.getTracks().forEach((t) => t.stop());
    }
    S.local.screenAudioAux = audioStream;
    mixer.addStream('host:screen:audio', audioStream, { ownerId: 'host', stageKey: 'host:screen', monitor: false });
    const sa = mixer.sources.get('host:screen:audio');
    if (sa) {
      sa.ccRoute = true;
      mixer.setRoute('host:screen:audio', { program: true, monitor: false });
    }
    audioStream.getAudioTracks()[0].onended = () => {
      detachScreenAudio();
    };
    renderAudioPanel();
    toast('Entrada de áudio vinculada à janela!', 'ok');
  } catch (e) {
    toast('Erro ao abrir entrada de áudio: ' + e.message, 'err');
  }
}

function detachScreenAudio() {
  if (S.local.screenAudioAux) {
    S.local.screenAudioAux.getTracks().forEach((t) => t.stop());
    S.local.screenAudioAux = null;
  }
  const s = S.local.screen;
  if (s && s.getAudioTracks().length) {
    mixer.addStream('host:screen:audio', s, { ownerId: 'host', stageKey: 'host:screen', monitor: false });
    const sa = mixer.sources.get('host:screen:audio');
    if (sa) {
      sa.ccRoute = true;
      mixer.setRoute('host:screen:audio', { program: true, monitor: false });
    }
  } else {
    mixer.remove('host:screen:audio');
  }
  renderAudioPanel();
  toast('Áudio desvinculado.', 'info');
}

function stopScreen() {
  S.local.screen?.getTracks().forEach((t) => t.stop());
  S.local.screen = null;
  if (S.local.screenAudioAux) {
    S.local.screenAudioAux.getTracks().forEach((t) => t.stop());
    S.local.screenAudioAux = null;
  }
  removeSource('host:screen');
  renderAudioPanel();
  renderControls();
}

// opts.id/opts.silent: usados ao restaurar a sessão (mantém o mesmo id e não mostra avisos nem troca de aba)
// Campos de arquivo fora da tela precisam existir com área clicável: no Safari (macOS) um input
// com `hidden`/`display:none` NÃO abre o seletor — era isso que quebrava o "＋ Adicionar" no Mac.
function openFilePicker(input) {
  if (!input) return;
  try { input.value = ''; } catch { }
  input.click();
}

// Adiciona arquivos escolhidos/soltos: confere o contêiner e, quando o navegador não toca (MKV, AVI,
// TS, FLV, OGG no Safari…), converte no servidor para MP4 H.264+AAC antes de entrar na mídia.
async function addMediaEntries(files) {
  const canVideo = (t) => document.createElement('video').canPlayType(t);
  for (const file of files) {
    if (!file) continue;
    let info = null;
    try {
      info = await inspectFile(file, canVideo);
    } catch { }
    if (info && info.veredito === 'no' && info.kind !== 'image') {
      await convertAndAddMedia(file, info);
      continue;
    }
    const s = addMediaFile(file);
    if (s && info) s.format = info;
  }
}

// Converte o clipe no FFmpeg local (?mode=media) e entra na mídia como MP4 tocável.
async function convertAndAddMedia(file, info) {
  const nome = file.name;
  const base = nome.replace(/\.[^.]+$/, '').slice(0, 40);
  const modo = info.kind === 'audio' ? 'audio' : 'media';
  toast(`Convertendo “${base}” (${info.label}) — isso pode levar alguns minutos…`);
  try {
    const r = await fetch(`/api/media/convert?mode=${modo}`, { method: 'POST', body: file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `falha na conversão (HTTP ${r.status})`);
    if (j.silent) return toast(`“${base}” não tem faixa de áudio para converter.`, 'err');
    const resp = await fetch(j.url);
    if (!resp.ok) throw new Error('não consegui baixar o arquivo convertido');
    const blob = await resp.blob();
    const convertido = new File([blob], `${base}.mp4`, { type: modo === 'audio' ? 'audio/mp4' : 'video/mp4' });
    const s = addMediaFile(convertido, { converted: true, label: `${base} (convertido)` });
    if (s) s.format = { container: 'mp4', label: 'MP4', kind: modo === 'audio' ? 'audio' : 'video', veredito: 'maybe' };
    toast(`“${base}” convertido para MP4 e pronto para o playout.`, 'ok');
    return s;
  } catch (e) {
    toast(`Não foi possível converter “${base}”: ${e.message}`, 'err');
    return null;
  }
}

function addMediaFile(file, opts = {}) {
  let id = opts.id;
  if (id) S.mediaCount = Math.max(S.mediaCount, Number(id.split(':')[1]) || 0);
  else id = `media:${++S.mediaCount}`;
  const url = opts.url || URL.createObjectURL(file);
  const label = (opts.label || file.name).replace(/\.[^.]+$/, '').slice(0, 40);
  if (file.type.startsWith('image/')) {
    const img = new Image();
    img.src = url;
    const s = { id, el: img, url, kind: 'image', label, ownerId: 'host', camOff: false, file, recordingName: opts.recordingName || '' };
    applySourceAdjust(s);
    S.sources.set(id, s);
    comp.upsertSource(id, { kind: 'image', label, el: img, url, camOff: false, adjust: s.adjust || null });
    if (!opts.silent || opts.addToScene) autoAddNewSourceToScene(id, s);
    renderTiles();
    extras?.mediaAdded(s, file);
    if (opts.silent) return s;
    if (tabOpen('media')) renderMediaPanel();
    else switchTab('media');
    toast('Imagem adicionada — coloque no palco ou use Tela cheia', 'ok');
    return s;
  }
  const el = document.createElement('video');
  el.src = url;
  el.loop = false;
  el.playsInline = true;
  // `crossOrigin` em URL blob: atrapalha o carregamento no Safari (o arquivo é local, não precisa de CORS)
  if (!/^blob:/i.test(url)) el.crossOrigin = 'anonymous';
  const isAudio = !!opts.audioOnly || file.type.startsWith('audio/');
  const s = {
    id, el, url,
    kind: 'media',
    label: (isAudio ? '♪ ' : '') + label,
    ownerId: 'host',
    camOff: isAudio,
    recordingName: opts.recordingName || '',
    converted: !!opts.converted,
  };
  applySourceAdjust(s);
  S.sources.set(id, s);
  normalizeQueue();
  comp.upsertSource(id, { kind: 'media', label: s.label, el, url, camOff: isAudio, adjust: s.adjust || null });
  if (!opts.silent || opts.addToScene) autoAddNewSourceToScene(id, s);
  mixer.addElement(id, el, { ownerId: 'host', stageKey: id, monitor: true });
  // Não pré-carrega a biblioteca inteira: só metadados até o operador dar play.
  el.preload = 'metadata';
  // arquivo que o navegador não decodifica: avisa em vez de ficar preto/sem som sem explicação
  el.onerror = () => {
    if (!S.sources.has(id)) return;
    toast(`“${label}” não abriu no navegador (${describeFormat(s.format || {})}). Use "Converter para MP4" no menu da mídia.`, 'err');
    if (breaks?.onMediaError?.(id)) return;
    if (S.playlist.on) playlistStep(id, 1, { auto: true });
  };
  let trimAdv = false;
  el.addEventListener('timeupdate', () => {
    if (s.isPlaylist || trimAdv || el.paused || el.ended) return;
    const mk = mediaMarkOf(id);
    if (!mk || !(mk.outSec > mk.inSec) || el.currentTime < mk.outSec - 0.04) return;
    trimAdv = true;
    try {
      const markedLoops = Array.isArray(S.playlist.itemLoops) ? S.playlist.itemLoops : [];
      if (markedLoops.includes(id) || el.loop) {
        safeSeek(el, mk.inSec || 0);
        el.play?.().catch?.(() => {});
      } else {
        el.pause();
        if (typeof el.onended === 'function') el.onended();
      }
    } finally {
      setTimeout(() => { trimAdv = false; }, 160);
    }
  });
  el.onplay = el.onpause = () => {
    if (!s.isPlaylist && !el.paused) {
      const mk = mediaMarkOf(id);
      if (mk?.inSec > 0 && el.currentTime < mk.inSec - 0.1) safeSeek(el, mk.inSec);
      else if (mk?.outSec > mk.inSec && el.currentTime >= mk.outSec - 0.05) safeSeek(el, mk.inSec || 0);
    }
    renderTiles();
    if (tabOpen('media')) updateMediaRows();
  };
  el.onended = () => {
    renderTiles();
    if (tabOpen('media')) updateMediaRows();
    if (breaks?.onMediaEnded(id)) return;
    const markedLoops = Array.isArray(S.playlist.itemLoops) ? S.playlist.itemLoops : [];
    if (markedLoops.includes(id)) {
      safeSeek(el, mediaMarkOf(id)?.inSec || 0);
      playMedia(id);
      renderTiles();
      if (tabOpen('playout')) renderPlayoutPanel();
      return;
    }
    const endAct = S.playlist.endAction || 'pause';
    if (S.playlist.on && !el.loop) {
      playlistStep(id, 1, { auto: true });
      return;
    }
    if (endAct === 'loop') {
      safeSeek(el, mediaMarkOf(id)?.inSec || 0);
      playMedia(id);
    } else if (endAct === 'next') {
      playlistStep(id, 1, { auto: true });
    } else if (endAct === 'scene') {
      endPlaylist(mediaAir || mediaAirContext(id));
    }
    renderTiles();
    if (tabOpen('playout')) renderPlayoutPanel();
  };
  renderTiles();
  // Rede de segurança: alguns links entregues pelo YouTube vêm em container de vídeo com apenas
  // áudio (ou codec de vídeo que o navegador não decodifica). Nesse caso vira visualizador de áudio
  // com animação; evita o palco preto/travado. Servidor já marca audioOnly, mas arquivos antigos também passam aqui.
  el.addEventListener('loadedmetadata', () => {
    if (s.audioOnly || el.videoWidth > 0) return;
    s.audioOnly = true;
    s.camOff = true;
    if (!s.label.startsWith('♪ ')) s.label = '♪ ' + s.label;
    comp.upsertSource(id, { kind: 'media', label: s.label, el, url, camOff: true, adjust: s.adjust || null });
    renderTiles();
    if (tabOpen('media')) renderMediaPanel();
  }, { once: true });
  // só carrega: não entra no palco nem reproduz sozinho. O host usa "Palco" ou Tocar (ou a playlist)
  el.load();
  s.file = file;
  el.addEventListener('play', () => { if (!s.checked && !s.converted) ensureMediaAudio(s, file); });
  extras?.mediaAdded(s, file);
  if (opts.silent) return s;
  if (tabOpen('media')) renderMediaPanel();
  else switchTab('media');
  if (tabOpen('playout')) renderPlayoutPanel();
  toast(isAudio ? 'Áudio carregado — aperte Tocar' : 'Vídeo carregado — coloque no palco e aperte Tocar', 'ok');
  return s;
}

// Remove da playlist e apaga o arquivo permanente (IndexedDB ou Gravações, no caso de vídeos do YouTube).
async function deleteMediaFile(s, { skipConfirm = false } = {}) {
  if (!s) return;
  const label = s.recordingName || s.label || 'este arquivo';
  // Outra fonte (duplicata recortada, mesma mídia reutilizada) ainda usa este arquivo?
  const sameFile = [...S.sources.values()].filter(
    (x) => x !== s && (
      (s.recordingName && x.recordingName === s.recordingName) ||
      (s.file && x.file && x.file === s.file) ||
      x.derivedFrom === s.id ||
      s.derivedFrom === x.id
    ),
  );
  // Duplicatas da própria fonte somem junto (removeSource em cascata); outras referências mantêm o arquivo.
  const independent = sameFile.filter((x) => x.derivedFrom !== s.id);
  if (independent.length) {
    removeSource(s.id);
    toast(`Fonte removida. O arquivo “${label}” foi mantido porque ainda é usado por outra fonte.`, 'warn');
    return;
  }
  if (!skipConfirm && !(await confirmDialog(`Apagar o arquivo “${label}” do disco?\n\nEle sai da playlist e não poderá ser restaurado.`, { ok: 'Apagar arquivo', danger: true }))) return;
  if (s.recordingName) {
    try {
      await api('/recordings/' + encodeURIComponent(s.recordingName), { method: 'DELETE' });
    } catch (e) {
      // Arquivo já não existe (ex.: apagado por fora) ou está em uso: remove a fonte mesmo assim.
      const msg = String(e?.message || e);
      const missing = /ENOENT|not\s+found|não\s+existe|404/i.test(msg);
      removeSource(s.id);
      toast(missing ? 'O arquivo já não existia; a fonte foi removida.' : 'Não foi possível apagar o arquivo, mas a fonte foi removida: ' + msg, 'warn');
      return;
    }
  }
  removeSource(s.id);
  toast(`Arquivo “${label}” apagado`, 'ok');
}

// Remoção de mídia pela lixeira: pergunta se o arquivo do disco também deve ser apagado.
async function removeSourceWithFileChoice(id) {
  const s = S.sources.get(id);
  if (!s) return;
  const deletable = !!(s.recordingName && (s.kind === 'media' || s.kind === 'image'));
  const label = s.recordingName || s.label || 'este arquivo';
  const choice = await modal(`<h3>Retirar mídia</h3>
    <p class="sub">“${esc(s.label || label)}” sai dos bastidores.</p>
    <p class="hint">${deletable ? 'O arquivo também pode ser apagado do disco. Se outra fonte ainda usar o mesmo arquivo, ele será mantido.' : 'Este arquivo veio do computador. O navegador não pode apagá-lo; se quiser, apague o original pelo Explorer depois.'}</p>
    <div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn ghost" id="rs-keep">Só retirar</button>${deletable ? '<button class="btn danger" id="rs-delete">Retirar e apagar arquivo</button>' : ''}</div>`, {
    onMount(m, close) {
      m.querySelector('#rs-keep').onclick = () => close('keep');
      m.querySelector('#rs-delete')?.addEventListener('click', () => close('delete'));
    },
  });
  if (!choice) return;
  if (choice === 'delete') await deleteMediaFile(s, { skipConfirm: true });
  else removeSource(id);
  if (tabOpen('media')) renderMediaPanel();
}

// ---- Playlist: toca os vídeos em sequência (ordem da lista), com repetição opcional da lista ----
// Fila canônica do Playout: somente vídeos/áudios, independente da ordem do Map.
// Imagens, câmeras, telas e vídeo de fundo ficam fora dela.
// O vídeo de fundo é um asset próprio: fica fora do backstage, da biblioteca e do Playout.
function isBackgroundVideo(id) {
  const bg = S.brand?.background;
  return bg?.type === 'video' && bg.value === id;
}

function normalizeQueue() {
  const bgVideoId = S.brand?.background?.type === 'video' ? S.brand.background.value : '';
  const ids = [...S.sources.values()].filter((x) => x.kind === 'media' && !x.isPlaylist && x.id !== bgVideoId).map((x) => x.id);
  const valid = new Set(ids);
  const seen = new Set();
  const out = [];
  for (const id of Array.isArray(S.playlist.order) ? S.playlist.order : []) {
    if (valid.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  S.playlist.order = out;
  return out;
}
const queueList = () => {
  normalizeQueue();
  return S.playlist.order.map((id) => S.sources.get(id)).filter(Boolean);
};
const mediaList = () => queueList();
// Auto play opcional: ligado por padrão. Desligado, entrar no PGM/palco não inicia vídeo.
function autoPlayMediaEnabled() {
  return S.brand?.autoPlayMedia !== false;
}
// Um vídeo por vez: ao iniciar/entrar no ar, pausa os outros vídeos (áudio-only fica livre).
function pauseOtherVideos(id = null) {
  for (const o of mediaList()) {
    if (o.id !== id && o.kind === 'media' && !o.camOff && !o.el.paused) o.el.pause();
  }
}
const queuePosition = (id) => normalizeQueue().indexOf(id) + 1;
function queueNext(id, dir = 1) {
  const ids = normalizeQueue();
  if (!ids.length) return null;
  let i = ids.indexOf(id);
  if (i < 0) i = 0;
  else i += dir;
  if (i < 0 || i >= ids.length) {
    if (!S.playlist.loop) return null;
    i = (i + ids.length) % ids.length;
  }
  return S.sources.get(ids[i]) || null;
}

// Contexto do vídeo que está no ar. Estúdio usa Solo/palco; Mesa usa take/Cena/prévia.
// A playlist só "segue" se este contexto ainda for o mesmo quando o vídeo termina.
let mediaAirSeq = 0;
let mediaAir = null;
function mediaAirContext(id, bump = false) {
  const mode = S.switcher ? 'mesa' : 'studio';
  let air = 'off';
  if (mode === 'studio') {
    if (S.solo === id && S.stage.includes(id)) air = 'solo';
    else if (S.stage.includes(id)) air = 'scene';
  } else {
    if (S.take === id) air = 'take';
    // Com take em câmera, o vídeo na prévia é só prévia, mesmo que também esteja no palco.
    else if (S.take !== null && S.pvw === id) air = 'preview';
    else if (S.take === null && S.solo === id && S.stage.includes(id)) air = 'soloScene';
    else if (S.take === null && S.stage.includes(id)) air = 'scene';
    else if (S.pvw === id) air = 'preview';
  }
  return { id, mode, air, take: S.take, solo: S.solo, stage: [...S.stage], seq: bump ? ++mediaAirSeq : mediaAirSeq };
}
function armMediaAir(id) {
  mediaAir = mediaAirContext(id, true);
}
function mediaContextMatches(ctx, id) {
  if (!ctx || ctx.id !== id) return false;
  const now = mediaAirContext(id);
  return (
    now.mode === ctx.mode &&
    now.air === ctx.air &&
    now.take === ctx.take &&
    now.solo === ctx.solo &&
    now.stage.join('|') === ctx.stage.join('|')
  );
}
function canFollowMedia(ctx, id) {
  return !!ctx && ctx.id === id && S.playlist.on && S.playlist.follow !== false && mediaContextMatches(ctx, id);
}
// Vídeo que está efetivamente no ar agora, para o "seguir" também valer quando
// o operador inicia o próximo vídeo manualmente (não só no fim automático).
function activeMediaOnAir(excludeId = null) {
  if (mediaAir && mediaAir.id !== excludeId && mediaContextMatches(mediaAir, mediaAir.id)) return mediaAir;
  const media = mediaList();
  const pick = (id) => id && id !== excludeId && S.sources.get(id)?.kind === 'media' && !S.sources.get(id)?.isPlaylist && !S.sources.get(id)?.camOff ? mediaAirContext(id) : null;
  if (!S.switcher) {
    const solo = pick(S.solo);
    if (solo) return solo;
    const inStage = S.stage.filter((x) => media.some((m) => m.id === x));
    return inStage.length === 1 ? pick(inStage[0]) : null;
  }
  const take = pick(S.take);
  if (take) return take;
  if (S.take === null) {
    const solo = pick(S.solo);
    if (solo) return solo;
    const inStage = S.stage.filter((x) => media.some((m) => m.id === x));
    if (inStage.length === 1) return pick(inStage[0]);
  }
  if (S.pvw && S.pvw !== excludeId) return pick(S.pvw);
  return null;
}
function followMedia(ctx, nextId) {
  const next = S.sources.get(nextId);
  if (!next || next.kind !== 'media' || nextId === ctx.id) return;
  // Um vídeo por vez: o anterior e os demais pausam.
  for (const o of mediaList()) if (o.id !== nextId && !o.el.paused) o.el.pause();
  // O próximo ocupa o mesmo slot de mídia do anterior, em qualquer modo.
  if (ctx.air !== 'preview') {
    const at = S.stage.indexOf(ctx.id);
    const arr = S.stage.filter((x) => x !== ctx.id);
    if (!arr.includes(nextId)) arr.splice(at >= 0 ? Math.min(at, arr.length) : 0, 0, nextId);
    setStage(arr);
  }
  if (ctx.mode === 'studio') {
    if (ctx.air === 'solo' && !next.camOff) setSolo(nextId);
    // scene: o palco já foi trocado acima; não força Solo.
    return;
  }
  if (!S.switcher) return;
  if (ctx.air === 'take' && !next.camOff) {
    const prevPvw = S.pvw;
    switcher?.cutTo(nextId);
    // cutTo usa a prévia para entrar; devolve a prévia que o operador tinha escolhido.
    if (prevPvw && prevPvw !== ctx.id && prevPvw !== nextId) switcher?.setPreview(prevPvw);
    else switcher?.setPreview(null);
  } else if (ctx.air === 'soloScene' && !next.camOff) {
    setSolo(nextId);
  } else if (ctx.air === 'preview') {
    switcher?.setPreview(nextId);
  }
  // scene: o palco já foi atualizado; o PGM continua Cena.
}
function endPlaylist(ctx) {
  if (!ctx) return;
  const mode = S.switcher ? 'mesa' : 'studio';
  if (mode !== ctx.mode) return;
  if (ctx.mode === 'studio' && ctx.air === 'solo' && S.solo === ctx.id) setSolo(null);
  else if (ctx.mode === 'mesa') {
    if (ctx.air === 'take' && S.take === ctx.id) {
      switcher?.cutTo(null);
      switcher?.setPreview(null);
    } else if (ctx.air === 'soloScene' && S.take === null && S.solo === ctx.id) setSolo(null);
  }
  toast('Playlist terminou; o PGM voltou para a Cena.', 'info');
}

function playMedia(id, { followOnPlay = true } = {}) {
  const s = S.sources.get(id);
  if (!s) return;
  if (s.kind === 'media') {
    deckSel = id;
    deckPickT = Date.now();
  }
  const prev = followOnPlay && !s.camOff ? activeMediaOnAir(id) : null;
  pauseOtherVideos(id);
  if (!s.camOff) {
    if (S.playlist.on) {
      // o próximo ocupa o lugar do anterior no palco
      const k = S.stage.findIndex((x) => x !== id && S.sources.get(x)?.kind === 'media');
      const arr = S.stage.filter((x) => x === id || S.sources.get(x)?.kind !== 'media');
      if (!arr.includes(id)) arr.splice(k >= 0 ? Math.min(k, arr.length) : 0, 0, id);
      setStage(arr);
    } else if (!S.stage.includes(id)) setStage([id, ...S.stage]);
  }
  const mk = mediaMarkOf(id);
  if (s.el.ended) safeSeek(s.el, mk?.inSec || 0);
  else if (mk?.inSec > 0 && s.el.currentTime < mk.inSec - 0.1) safeSeek(s.el, mk.inSec);
  if (s.el.preload !== 'auto') s.el.preload = 'auto';
  if (s.el.paused || s.el.ended) s.el.play().catch(() => { });
  // Qualquer mídia no palco ou no take vai ao PGM; só-áudio também fica monitorada.
  if (s.kind === 'media' && (S.stage.includes(id) || S.take === id) && !mixer.hasManualProgram?.(id) && !(S.brand.pip?.enabled && S.brand.pip?.muted && S.brand.pip?.id === id)) {
    try {
      if (S.brand.mediaAudioAuto !== false) mixer.setRoute(id, { program: true, monitor: true });
      else mixer.setProgram(id, false, { save: false });
    } catch { }
  }
  if (prev) followMedia(prev, id);
  armMediaAir(id);
}

function playlistStep(fromId, dir = 1, { auto = false } = {}) {
  const list = mediaList();
  if (!list.length) return;
  const ctx = mediaAir;
  const follow = auto && canFollowMedia(ctx, fromId);
  let n = list.findIndex((x) => x.id === fromId) + dir;
  if (n >= list.length || n < 0) {
    if (!S.playlist.loop) {
      if (auto) endPlaylist(ctx);
      else toast('Playlist terminou');
      return;
    }
    n = (n + list.length) % list.length;
  }
  const nextId = list[n].id;
  list[n].el.currentTime = 0;
  playMedia(nextId, { followOnPlay: false });
  if (follow) {
    followMedia(ctx, nextId);
    armMediaAir(nextId);
  }
}

function playlistStart() {
  const list = mediaList();
  if (!list.length) return toast('Adicione vídeos primeiro');
  S.playlist.on = true;
  const selected = deckSel && S.sources.get(deckSel)?.kind === 'media' ? S.sources.get(deckSel) : null;
  const first = selected || list[0];
  first.el.currentTime = 0;
  playMedia(first.id, { followOnPlay: false });
  renderMediaPanel();
  if (tabOpen('playout')) renderPlayoutPanel();
}

function moveMedia(id, dir) {
  const ids = normalizeQueue().slice();
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  S.playlist.order = ids;
  renderMediaPanel();
  if (tabOpen('playout')) renderPlayoutPanel();
}

// O Chromium/Edge não decodifica alguns áudios (AC3/E-AC3/DTS) nem HEVC: se o arquivo toca sem decodificar áudio,
// o servidor local converte para MP4 H.264+AAC e o player troca para a versão convertida.
async function ensureMediaAudio(s, file) {
  const el = s.el;
  await new Promise((r) => setTimeout(r, 1800));
  if (!S.sources.has(s.id) || el.paused || el.currentTime < 0.3) return;
  s.checked = true;
  if (typeof el.webkitAudioDecodedByteCount !== 'number' || el.webkitAudioDecodedByteCount > 0) return;
  const label = s.label;
  toast(`Convertendo o áudio de “${label}” (formato não suportado pelo navegador)…`);
  try {
    const r = await fetch('/api/media/convert', { method: 'POST', body: file });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'falha na conversão');
    if (j.silent) return toast(`“${label}” não tem faixa de áudio.`);
    if (!S.sources.has(s.id)) return;
    const t = el.currentTime;
    const wasPaused = el.paused;
    if (s.url && String(s.url).startsWith('blob:')) { try { URL.revokeObjectURL(s.url); } catch {} }
    s.url = j.url;
    s.converted = true;
    el.src = j.url;
    el.addEventListener(
      'loadedmetadata',
      () => {
        el.currentTime = Math.min(t, el.duration || t);
        if (!wasPaused) el.play().catch(() => { });
      },
      { once: true },
    );
    toast(`Áudio de “${label}” convertido (${(j.acodec || '').toUpperCase()} → AAC).`, 'ok');
  } catch (e) {
    toast('Não foi possível converter o áudio: ' + e.message, 'err');
  }
}

function fmtClock(sec) {
  if (!isFinite(sec)) return '0:00';
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

// ---- YouTube: yt-dlp baixa, FFmpeg junta áudio+vídeo e o arquivo entra na playlist ----
let ytNotice = '';
let ytNoticeKind = '';
const YT_JOB_KEY = 'castdeck.ytdl.job';

function ytSaveJob(job) {
  try {
    if (job?.id) localStorage.setItem(YT_JOB_KEY, JSON.stringify({ id: job.id, url: ytLastUrl || '' }));
  } catch { }
}
function ytClearJob() {
  try {
    localStorage.removeItem(YT_JOB_KEY);
  } catch { }
}

function ytInfo(j = ytJob) {
  if (!j) {
    return {
      text: ytNotice || 'Cole um link do YouTube para baixar e adicionar à playlist.',
      summary: ytNoticeKind === 'err' ? 'Erro no download' : 'Baixar e adicionar',
      kind: ytNoticeKind,
      pct: null,
    };
  }
  if (j.status === 'error') return { text: j.error || 'Falha no download.', summary: 'Erro no download', kind: 'err', pct: null };
  if (j.status === 'cancelled') return { text: 'Download cancelado.', summary: 'Cancelado', kind: '', pct: null };
  if (j.status === 'preparing' || j.status === 'starting') return { text: 'Preparando yt-dlp e FFmpeg…', summary: 'Preparando…', kind: 'busy', pct: 0 };
  if (j.status === 'done') return { text: ytNoticeKind === 'err' && ytNotice ? ytNotice : 'Baixado. Preparando para a playlist…', summary: ytNoticeKind === 'err' ? 'Falha ao importar' : 'Preparado', kind: ytNoticeKind === 'err' ? 'err' : 'busy', pct: 100 };
  if (j.stage === 'merging') return { text: 'Juntando áudio e vídeo com FFmpeg…', summary: 'Juntando áudio+vídeo…', kind: 'busy', pct: 100 };
  if (j.stage === 'processing') return { text: 'Preparando o vídeo para a playlist…', summary: 'Preparando o vídeo…', kind: 'busy', pct: 100 };
  const bits = [`Baixando ${Math.round(j.progress || 0)}%`];
  if (j.speed) bits.push(j.speed);
  if (j.eta) bits.push(`faltam ${j.eta}`);
  if (j.totalText) bits.push(j.totalText);
  return { text: bits.join(' · '), summary: `${Math.round(j.progress || 0)}% · baixando`, kind: 'busy', pct: j.progress || 0 };
}

function ytPaint() {
  const info = ytInfo();
  const status = $('#yt-status');
  if (status) {
    status.textContent = info.text;
    status.className = `ytdl-status ${info.kind}`;
  }
  const summary = $('#yt-summary');
  if (summary) summary.textContent = info.summary;
  for (const id of ['yt-bar', 'yt-mini']) {
    const bar = $('#' + id);
    if (bar) bar.style.width = `${info.pct ?? 0}%`;
  }
  const retry = $('#yt-retry');
  if (retry) {
    retry.hidden = !(ytJob && (ytJob.status === 'error' || ytJob.status === 'done'));
    retry.textContent = ytJob?.status === 'done' ? 'Importar de novo' : 'Tentar de novo';
  }
  const toggle = $('#yt-toggle');
  if (toggle) toggle.setAttribute('aria-expanded', String(!ytCollapsed));
  const box = $('#yt-box');
  if (box) box.classList.toggle('collapsed', ytCollapsed);
}

function ytRememberCollapsed() {
  try {
    localStorage.setItem('castdeck.ytdl.collapsed', ytCollapsed ? '1' : '0');
  } catch { }
}

function ytToggle() {
  ytCollapsed = !ytCollapsed;
  ytRememberCollapsed();
  ytPaint();
}

function ytStatus(text, kind = '') {
  const el = $('#yt-status');
  if (!el) return;
  el.className = `ytdl-status ${kind}`;
  el.textContent = text;
}

let ytImporting = false;

// Busca o arquivo do download. Se a conexão única cair ("Failed to fetch" em arquivos grandes),
// refaz em pedaços de 8 MB via Range (o servidor suporta Range no sendFile e no /recordings).
async function fetchMediaBlob(url, mimeHint = 'video/mp4') {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let firstErr = null;
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = await r.blob();
    if (b.size) return b;
    throw new Error('arquivo vazio');
  } catch (e) {
    firstErr = e;
  }
  const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
  if (!head.ok) throw firstErr;
  const total = Number(head.headers.get('content-length') || 0);
  if (!total) throw firstErr;
  const CH = 8 << 20;
  const parts = [];
  for (let start = 0; start < total; start += CH) {
    const end = Math.min(total - 1, start + CH - 1);
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, cache: 'no-store' });
        if (r.status !== 206) throw new Error(`HTTP ${r.status}`);
        parts.push(new Uint8Array(await r.arrayBuffer()));
        ok = true;
      } catch (e) {
        if (attempt === 2) throw e;
        await sleep(500 * (attempt + 1));
      }
    }
  }
  const b = new Blob(parts, { type: mimeHint });
  return b.size ? b : Promise.reject(firstErr);
}

async function ytImport(j) {
  if (!j?.id || ytImporting) return;
  ytImporting = true;
  ytJob = { ...j };
  ytSaveJob(j);
  ytStatus('Baixado. Importando para a playlist…', 'busy');
  try {
    // Se outro estúdio/janela já importou esta gravação, não duplica.
    if (j.recordingName && [...S.sources.values()].some((s) => s.recordingName === j.recordingName)) {
      ytJob = null;
      ytLastUrl = '';
      ytClearJob();
      ytNotice = 'Este vídeo já estava na playlist.';
      ytNoticeKind = 'ok';
      if (tabOpen('media')) renderMediaPanel();
      return;
    }
    // O arquivo do job ainda está em memória logo após concluir: usa a fonte autoritativa primeiro;
    // a gravação em disco é o fallback estável (outra janela pode ter apagado o job).
    const urls = [];
    urls.push('/api/media/ytdl/' + encodeURIComponent(j.id) + '/file');
    if (j.recordingName) urls.push('/recordings/' + encodeURIComponent(j.recordingName));
    let blob = null;
    let lastErr = null;
    for (const url of urls) {
      try {
        blob = await fetchMediaBlob(url, j.mime || 'video/mp4');
        if (blob) break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!blob) throw new Error(`falha ao buscar o arquivo (${lastErr?.message || 'rede'})`);
    const ext = (String(j.filename || '').match(/\.[a-z0-9]{2,5}$/i) || ['.mp4'])[0];
    const base = String(j.title || 'video').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'video';
    const name = `${base}${ext}`;
    // MIME pela extensão (confiável), com fallback ao que o servidor informou. Um fallback de
    // áudio do yt-dlp pode vir como .webm/.mp4; j.audioOnly manda o arquivo para o visualizador
    // de áudio (com animação), nunca para o caminho de vídeo preto que travava o palco.
    const MIME_BY_EXT = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.opus': 'audio/ogg' };
    const audioOnly = !!j.audioOnly || /^audio\//i.test(j.mime || '');
    const audioExt = ext.toLowerCase();
    const type = audioOnly
      ? (audioExt === '.webm' ? 'audio/webm' : audioExt === '.ogg' || audioExt === '.opus' ? 'audio/ogg' : audioExt === '.mp3' ? 'audio/mpeg' : 'audio/mp4')
      : (MIME_BY_EXT[ext.toLowerCase()] || j.mime || 'video/mp4');
    const file = new File([blob], name, { type });
    addMediaFile(file, { recordingName: j.recordingName || '', audioOnly });
    api('/media/ytdl/' + encodeURIComponent(j.id), { method: 'DELETE' }).catch(() => { });
    ytJob = null;
    ytLastUrl = '';
    ytClearJob();
    ytNotice = `“${j.title || name}” entrou na playlist.`;
    ytNoticeKind = 'ok';
    if (tabOpen('media')) renderMediaPanel();
    toast(j.audioOnly ? 'O YouTube não tinha vídeo; áudio adicionado à playlist' : 'Vídeo do YouTube adicionado à playlist', j.audioOnly ? 'warn' : 'ok');
  } catch (e) {
    ytNotice = 'Baixado, mas não consegui importar: ' + e.message;
    ytNoticeKind = 'err';
    // Mantém o job concluído para o botão "Importar de novo" (o arquivo já está em Gravações).
    ytJob = { ...j, status: 'done' };
    ytSaveJob(j);
    if (tabOpen('media')) renderMediaPanel();
    toast(ytNotice, 'err');
  } finally {
    ytImporting = false;
  }
}

function ytWatch() {
  clearInterval(ytTimer);
  if (!ytJob) return;
  ytTimer = setInterval(async () => {
    if (!ytJob?.id) return;
    try {
      const j = await api('/media/ytdl/' + encodeURIComponent(ytJob.id));
      ytJob = { ...ytJob, ...j };
      ytPaint();
      if (j.status === 'error') {
        clearInterval(ytTimer);
        ytTimer = null;
        ytClearJob();
        toast('Falha no download do YouTube: ' + (j.error || 'erro desconhecido'), 'err');
        return;
      }
      if (j.status === 'cancelled') {
        clearInterval(ytTimer);
        ytTimer = null;
        ytJob = null;
        ytClearJob();
        ytNotice = 'Download cancelado.';
        ytNoticeKind = '';
        ytPaint();
        return;
      }
      if (j.status === 'done') {
        clearInterval(ytTimer);
        ytTimer = null;
        ytPaint();
        ytImport(j);
        return;
      }
    } catch (e) {
      ytStatus('Falha ao consultar o download: ' + e.message, 'err');
    }
  }, 850);
}

async function ytImportRecordings() {
  try {
    const recs = await api('/recordings');
    const list = (recs || []).filter((r) => /\[YouTube\]/i.test(r.name) && ![...S.sources.values()].some((s) => s.recordingName === r.name));
    if (!list.length) return toast('Nenhum vídeo do YouTube pendente em Gravações.', 'info');
    if (!(await confirmDialog(`Importar ${list.length} vídeo(s) do YouTube das Gravações para a playlist?`, { ok: 'Importar' }))) return;
    for (const r of list) {
      const res = await fetch('/recordings/' + encodeURIComponent(r.name));
      if (!res.ok) throw new Error(`não foi possível ler ${r.name}`);
      const blob = await res.blob();
      const audioOnly = /\.(m4a|mp3|ogg|opus)$/i.test(r.name);
      const type = audioOnly ? (/\.mp3$/i.test(r.name) ? 'audio/mpeg' : /\.(ogg|opus)$/i.test(r.name) ? 'audio/ogg' : 'audio/mp4') : 'video/mp4';
      const file = new File([blob], r.name, { type });
      addMediaFile(file, { recordingName: r.name, silent: true, audioOnly });
    }
    if (tabOpen('media')) renderMediaPanel();
    toast(`${list.length} vídeo(s) importado(s) da pasta Gravações`, 'ok');
  } catch (e) {
    toast('Falha ao importar das Gravações: ' + e.message, 'err');
  }
}

async function ytResume() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(YT_JOB_KEY) || 'null');
  } catch { }
  if (!saved?.id) return;
  try {
    const j = await api('/media/ytdl/' + encodeURIComponent(saved.id));
    ytLastUrl = saved.url || '';
    ytJob = { ...saved, ...j };
    if (j.status === 'done') {
      if (tabOpen('media')) renderMediaPanel();
      ytImport(j);
    } else if (!['error', 'cancelled'].includes(j.status)) {
      if (tabOpen('media')) renderMediaPanel();
      ytWatch();
    } else {
      ytClearJob();
    }
  } catch {
    // O servidor foi reiniciado: o arquivo pode estar em Gravações; o botão Importar resolve.
    ytClearJob();
  }
}

async function ytStart(retryUrl) {
  if (ytJob && !['error', 'done'].includes(ytJob.status)) return;
  const input = $('#yt-url');
  const url = String(retryUrl || input?.value || '').trim();
  if (!url) {
    toast('Cole um link do YouTube primeiro.', 'warn');
    input?.focus();
    return;
  }
  ytLastUrl = url;
  ytNotice = '';
  ytNoticeKind = '';
  ytCollapsed = false;
  ytRememberCollapsed();
  try {
    ytJob = await api('/media/ytdl', { method: 'POST', body: { url } });
    ytSaveJob(ytJob);
    if (input) input.value = '';
    if (tabOpen('media')) renderMediaPanel();
    else switchTab('media');
    ytPaint();
    ytWatch();
  } catch (e) {
    ytJob = null;
    ytClearJob();
    ytNotice = e.message || 'Falha ao iniciar o download';
    ytNoticeKind = 'err';
    if (tabOpen('media')) renderMediaPanel();
    toast(ytNotice, 'err');
  }
}

async function ytCancel() {
  const id = ytJob?.id;
  clearInterval(ytTimer);
  ytTimer = null;
  ytJob = null;
  if (id) await api('/media/ytdl/' + encodeURIComponent(id), { method: 'DELETE' }).catch(() => { });
  ytClearJob();
  ytLastUrl = '';
  ytNotice = 'Download cancelado.';
  ytNoticeKind = '';
  ytPaint();
  if (tabOpen('media')) renderMediaPanel();
}

let mediaView = (() => {
  try {
    return localStorage.getItem('cd.media.view') === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
})();
let mediaQuery = '';
let mediaFilter = 'all';
let mediaDragId = null;

function renderMediaPanel() {
  const p = $('#panel-media');
  const items = mediaList();
  const imgs = [...S.sources.values()].filter((s) => s.kind === 'image');
  const yt = ytInfo();
  p.innerHTML = `
    <button class="btn primary" id="m-add">${icons.film} Adicionar vídeos, áudios ou imagens…</button>
    <p class="hint" style="margin:8px 0 12px">Você também pode arrastar arquivos para cá. Nada vai ao ar sozinho: vídeos e áudios só tocam quando você apertar Tocar.</p>
    ${S.system.platform === 'android' ? '' : `<div class="ytdl-box ${ytCollapsed ? 'collapsed' : ''}" id="yt-box">
      <button class="ytdl-head" id="yt-toggle" type="button" aria-expanded="${!ytCollapsed}" title="${ytCollapsed ? 'Expandir o downloader do YouTube' : 'Recolher o downloader do YouTube'}">
        <span class="ytdl-title">▶ YouTube <small>baixa e junta áudio + vídeo</small></span>
        <span class="ytdl-headmeta"><b id="yt-summary">${esc(yt.summary)}</b><i class="ytdl-chev"></i></span>
      </button>
      <div class="ytdl-mini"><i id="yt-mini" style="width:${yt.pct ?? 0}%"></i></div>
      <div class="ytdl-body" id="yt-body">
        <div class="ytdl-row"><input class="input" id="yt-url" type="url" placeholder="Cole o link do vídeo do YouTube" autocomplete="off" spellcheck="false"><button class="btn primary" id="yt-go">Baixar</button></div>
        <div class="ytdl-status ${yt.kind}" id="yt-status" aria-live="polite">${esc(yt.text)}</div>
        <div class="ytdl-bar"><i id="yt-bar" style="width:${yt.pct ?? 0}%"></i></div>
        <div class="ytdl-foot"><span>Use apenas conteúdo que você tem direito de baixar.</span><span class="ytdl-foot-acts"><button class="btn sm ghost" id="yt-recordings" title="Importar vídeos do YouTube que já estão na pasta Gravações">Importar baixados</button><button class="btn sm ghost" id="yt-retry" ${ytJob && (ytJob.status === 'error' || ytJob.status === 'done') ? '' : 'hidden'}>${ytJob?.status === 'done' ? 'Importar de novo' : 'Tentar de novo'}</button>${ytJob ? '<button class="btn sm ghost" id="yt-cancel">Cancelar</button>' : ''}</span></div>
      </div>
    </div>`}
    <h4>Imagens <span class="hint" style="text-transform:none;letter-spacing:0">(${imgs.length})</span></h4>
    <div id="i-list">${imgs.length
      ? imgs
        .map(
          (s) => `<div class="card img-row" data-iid="${s.id}" style="padding:8px;box-shadow:none;margin-bottom:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <img src="${s.url}" alt="" style="width:72px;height:41px;object-fit:cover;border-radius:6px;background:#000;flex:none">
          <strong class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:80px">${esc(s.label)}</strong>
          <div class="row" style="gap:4px;flex-wrap:wrap">
            <button class="btn sm i-stage"></button>
            <button class="btn sm i-full" title="Mostrar em tela cheia (solo)">Tela cheia</button>
            <button class="btn sm icon i-ren" title="Renomear">✎</button>
            <button class="btn sm danger icon i-del" title="Remover">${icons.trash}</button>
          </div></div>`,
        )
        .join('')
      : '<div class="empty">Nenhuma imagem. Adicione logos, fotos ou slides para exibir ao vivo.</div>'
    }</div>
    <h4>Vídeos e áudios</h4>
    <label class="check" style="justify-content:space-between;margin-bottom:8px"><span>Mostrar nomes dos vídeos</span><span class="switch"><input type="checkbox" id="m-names" ${S.brand.showMediaNames !== false ? 'checked' : ''}><span></span></span></label>
    <div class="m-toolbar">
      <span class="m-count"><b id="m-count">${items.length}</b> item${items.length === 1 ? '' : 's'} · <b id="m-stage-count">${items.filter((x) => S.stage.includes(x.id)).length}</b> no palco</span>
      <div class="seg m-view" id="m-view" role="group" aria-label="Visualização da mídia">
        <button data-mview="grid" class="${mediaView === 'grid' ? 'active' : ''}" title="Grade com miniaturas">▦</button>
        <button data-mview="list" class="${mediaView === 'list' ? 'active' : ''}" title="Lista compacta">☰</button>
      </div>
    </div>
    <div class="m-filters">
      <input class="input" id="m-search" type="search" placeholder="Buscar vídeo por nome…" autocomplete="off" value="${esc(mediaQuery)}">
      <select class="input" id="m-filter" aria-label="Filtrar mídia">
        <option value="all" ${mediaFilter === 'all' ? 'selected' : ''}>Todos</option>
        <option value="video" ${mediaFilter === 'video' ? 'selected' : ''}>Vídeo</option>
        <option value="audio" ${mediaFilter === 'audio' ? 'selected' : ''}>Áudio</option>
      </select>
    </div>
    <div class="m-section-head"><h4>Biblioteca</h4><span class="hint">ordem = fila do Playout</span></div>
    <div class="row" style="gap:8px;align-items:center;margin:0 0 10px"><button class="btn sm primary" id="pl-open">▶ Abrir Playout</button><span class="hint">Fila, mini player e automação ficam no Playout.</span></div>
    <div id="m-list" class="m-list ${mediaView}">${items.length
      ? items
        .map((s, n) => {
          const el = s.el;
          const onAir = S.take === s.id;
          const onStage = S.stage.includes(s.id);
          const playing = !el?.paused && !el?.ended;
          const ended = !!el?.ended;
          const name = String(s.label || 'Mídia').replace(/^[^\p{L}\p{N}]+/u, '');
          const badges = [
            onAir ? '<span class="m-badge live">NO AR</span>' : onStage ? '<span class="m-badge stage">NO PALCO</span>' : '',
            ended ? '<span class="m-badge ended">FIM</span>' : playing ? '<span class="m-badge playing">TOCANDO</span>' : '',
          ].join('');
          return `<div class="m-card ${s.camOff ? 'is-audio' : 'is-video'} ${onAir ? 'on-air' : onStage ? 'on-stage' : ''} ${playing ? 'playing' : ''} ${s.id === deckSel ? 'selected' : ''}" data-mid="${s.id}" data-name="${esc(name.toLocaleLowerCase('pt-BR'))}" data-kind="${s.camOff ? 'audio' : 'video'}" draggable="true">
                <div class="m-thumb">
                  <canvas width="320" height="180" data-mthumb></canvas>
                  <span class="m-num">${n + 1}</span>
                  <span class="m-dur">${fmtClock(el?.duration)}</span>
                  <button class="m-play" title="Tocar/Pausar">${ended ? '↻' : playing ? '⏸' : '▶'}</button>
                  <span class="m-badges">${badges}</span>
                </div>
                <div class="m-info">
                  <strong class="m-name" title="${esc(name)}">${esc(name)}</strong>
                  <div class="m-meta"><span>${s.camOff ? 'Áudio' : 'Vídeo'}</span><span class="m-time">0:00</span></div>
                  <input type="range" class="m-seek" min="0" max="1000" value="0" aria-label="Progresso de ${esc(name)}">
                  <div class="m-actions"><button class="btn sm m-stage"></button><button class="btn sm icon m-more" title="Mais ações" aria-label="Mais ações">⋯</button></div>
                </div>
              </div>`;
        })
        .join('')
      : '<div class="m-empty"><b>Nenhum arquivo ainda</b><span>Adicione vídeos, áudios ou importe do YouTube.</span></div>'
    }</div>
    <p class="hint" style="margin:8px 0 0">A biblioteca acima é a fila. Para operar, abra o Playout.</p>`;
  // vídeos primeiro: é a seção que o operador mais usa ao vivo
  moveMediaSectionFirst(p);
  $('#m-add', p).onclick = () => openMediaAdd();
  $('#yt-toggle', p)?.addEventListener('click', ytToggle);
  $('#yt-go', p)?.addEventListener('click', () => ytStart());
  $('#yt-url', p)?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      ytStart();
    }
  });
  $('#yt-cancel', p)?.addEventListener('click', ytCancel);
  $('#yt-retry', p)?.addEventListener('click', () => (ytJob?.status === 'done' ? ytImport(ytJob) : ytStart(ytLastUrl)));
  $('#yt-recordings', p)?.addEventListener('click', ytImportRecordings);
  if (ytJob?.progress) {
    const bar = $('#yt-bar', p);
    if (bar) bar.style.width = `${ytJob.progress}%`;
  }
  $$('.img-row', p).forEach((row) => {
    const s = S.sources.get(row.dataset.iid);
    if (!s) return;
    const on = S.stage.includes(s.id);
    const sb = $('.i-stage', row);
    sb.textContent = on ? 'Tirar do palco' : 'Pôr no palco';
    sb.classList.toggle('primary', !on);
    sb.onclick = () => (toggleStage(s.id), renderMediaPanel());
    const fb = $('.i-full', row);
    fb.classList.toggle('primary', S.solo === s.id);
    fb.onclick = () => {
      if (!S.stage.includes(s.id)) toggleStage(s.id);
      setSolo(s.id);
      renderMediaPanel();
    };
    row.draggable = true;
    row.ondragstart = (e) => startDragSrc(e, s.id);
    row.ondragend = () => (dragSrc = null);
    $('.i-ren', row).onclick = () => renameSource(s.id);
    $('.i-del', row).onclick = () => removeSourceWithFileChoice(s.id);
  });
  // arrastar e soltar arquivos sobre o painel
  p.ondragover = (e) => e.preventDefault();
  p.ondrop = (e) => {
    e.preventDefault();
    const files = [...(e.dataTransfer?.files || [])].filter((f) => /^(image|video|audio)\//.test(f.type) || LIB_MEDIA_RE.test(f.name || ''));
    if (files.length) addMediaEntries(files);
  };
  $('#m-names', p).onchange = (e) => setBrand({ showMediaNames: e.target.checked });
  $('#pl-open', p).onclick = () => openSideTab('playout');
  // visualização grade/lista
  $$('#m-view button', p).forEach((b) => {
    b.onclick = () => {
      mediaView = b.dataset.mview === 'list' ? 'list' : 'grid';
      try {
        localStorage.setItem('cd.media.view', mediaView);
      } catch { }
      $('#m-list', p)?.classList.toggle('list', mediaView === 'list');
      $('#m-list', p)?.classList.toggle('grid', mediaView === 'grid');
      $$('#m-view button', p).forEach((x) => x.classList.toggle('active', x === b));
    };
  });
  const filterCards = () => {
    const q = String($('#m-search', p)?.value || '').trim().toLocaleLowerCase('pt-BR');
    mediaQuery = q;
    mediaFilter = $('#m-filter', p)?.value || 'all';
    let shown = 0;
    const cards = $$('.m-card', p);
    cards.forEach((card) => {
      const okText = !q || (card.dataset.name || '').includes(q);
      const okKind = mediaFilter === 'all' || card.dataset.kind === mediaFilter;
      card.hidden = !(okText && okKind);
      if (!card.hidden) shown++;
    });
    const c = $('#m-count', p);
    if (c) c.textContent = String(shown);
    const listBox = $('#m-list', p);
    if (listBox) {
      let emptyFilt = $('#m-filter-empty', listBox);
      if (shown === 0 && cards.length > 0 && (q || mediaFilter !== 'all')) {
        if (!emptyFilt) {
          emptyFilt = h(`<div class="m-empty" id="m-filter-empty"><b>Nenhum item encontrado</b><span>Nenhum arquivo corresponde à busca ou ao filtro atual.</span><button type="button" class="btn sm ghost" id="m-filter-clear" style="margin-top:6px">✕ Limpar busca</button></div>`);
          $('#m-filter-clear', emptyFilt).onclick = () => {
            if ($('#m-search', p)) $('#m-search', p).value = '';
            if ($('#m-filter', p)) $('#m-filter', p).value = 'all';
            filterCards();
          };
          listBox.appendChild(emptyFilt);
        }
      } else if (emptyFilt) {
        emptyFilt.remove();
      }
    }
  };
  $('#m-search', p).oninput = filterCards;
  $('#m-filter', p).onchange = filterCards;
  filterCards();
  $$('.m-card', p).forEach((card) => {
    const s = S.sources.get(card.dataset.mid);
    if (!s) return;
    const el = s.el;
    $('.m-play', card).onclick = (e) => {
      e.stopPropagation();
      if (el.ended) {
        el.currentTime = 0;
        playMedia(s.id);
      } else if (el.paused) playMedia(s.id);
      else el.pause();
    };
    $('.m-stage', card).onclick = (e) => {
      e.stopPropagation();
      toggleStage(s.id);
      updateMediaRows();
    };
    $('.m-more', card).onclick = (e) => {
      e.stopPropagation();
      openMediaMenu(s);
    };
    const seek = $('.m-seek', card);
    seek.oninput = () => {
      seek.dataset.drag = '1';
      if (el.duration) el.currentTime = (seek.value / 1000) * el.duration;
    };
    seek.onchange = () => delete seek.dataset.drag;
    card.onclick = (e) => {
      if (e.target.closest('button,input')) return;
      deckSel = s.id;
      deckPickT = Date.now();
      updateMediaRows();
      tickDeck();
    };
    card.ondragstart = (e) => {
      if (e.target.closest?.('button,input')) return e.preventDefault();
      mediaDragId = s.id;
      startDragSrc(e, s.id);
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    };
    card.ondragend = () => {
      mediaDragId = null;
      $$('.m-card', p).forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop-after'));
    };
    card.ondragover = (e) => {
      if (!mediaDragId || mediaDragId === s.id) return;
      e.preventDefault();
      const r = card.getBoundingClientRect();
      card.classList.toggle('drop-before', e.clientY < r.top + r.height / 2);
      card.classList.toggle('drop-after', e.clientY >= r.top + r.height / 2);
    };
    card.ondragleave = () => card.classList.remove('drop-before', 'drop-after');
    card.ondrop = (e) => {
      e.preventDefault();
      const before = card.classList.contains('drop-before');
      card.classList.remove('drop-before', 'drop-after');
      if (mediaDragId && mediaDragId !== s.id) reorderMedia(mediaDragId, s.id, before);
    };
  });
  updateMediaRows();
}

// ---- Playout: fila canônica + mini player estável (painel separado de Mídia) ----
var playoutSig = null;
var playoutSubTab = 'queue';

function playoutCurrent() {
  const list = mediaList();
  if (deckSel && list.some((x) => x.id === deckSel)) return deckSel;
  const playing = list.find((x) => !x.el.paused && !x.el.ended);
  deckSel = playing?.id || list[0]?.id || null;
  return deckSel;
}

function paintPlayoutThumb(cv, s) {
  if (!cv || !s) return;
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  const el = s.el;
  if (!s.camOff && el?.videoWidth) {
    const sc = Math.max(W / el.videoWidth, H / el.videoHeight);
    const dw = el.videoWidth * sc;
    const dh = el.videoHeight * sc;
    ctx.drawImage(el, (W - dw) / 2, (H - dh) / 2, dw, dh);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#191a2b');
  g.addColorStop(1, '#0c0d16');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(160,150,255,.8)';
  ctx.font = '700 34px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♪', W / 2, H / 2 + 2);
}

let playoutSearch = '';
let cueMediaId = null;
let cuePrevRoute = null;

function safeSeek(el, sec) {
  if (!el) return false;
  const dur = Number(el.duration);
  const target = Math.max(0, Number(sec) || 0);
  const clamped = Number.isFinite(dur) && dur > 0 ? Math.min(target, Math.max(0, dur - 0.02)) : target;
  if (el.readyState === 0) return false;
  try {
    el.currentTime = clamped;
    return true;
  } catch {
    return false;
  }
}

function mediaMarkOf(id) {
  const m = S.playlist?.marks?.[id];
  if (!m || typeof m !== 'object') return null;
  const inSec = Math.max(0, Number(m.inSec) || 0);
  const outSec = Number(m.outSec) || 0;
  return (inSec > 0 || outSec > inSec) ? { inSec, outSec: outSec > inSec ? outSec : 0 } : null;
}

function markMediaIn(id) {
  const s = S.sources.get(id);
  if (!s?.el) return false;
  if (s.isPlaylist) return !!window.__castdeck?.scenePlaylists?.markIn?.(id);
  S.playlist.marks ||= {};
  const cur = S.playlist.marks[id] || {};
  const t = Math.max(0, Number(s.el.currentTime) || 0);
  S.playlist.marks[id] = { ...cur, inSec: t, outSec: cur.outSec > t ? cur.outSec : 0 };
  saveStudio?.();
  if (tabOpen('playout')) renderPlayoutPanel();
  toast?.(`IN ${fmtClock(t)}`, 'ok');
  return true;
}

function markMediaOut(id) {
  const s = S.sources.get(id);
  if (!s?.el) return false;
  if (s.isPlaylist) return !!window.__castdeck?.scenePlaylists?.markOut?.(id);
  S.playlist.marks ||= {};
  const cur = S.playlist.marks[id] || {};
  const t = Math.max(0, Number(s.el.currentTime) || 0);
  if (t <= (Number(cur.inSec) || 0)) { toast?.('OUT precisa ser depois do IN.', 'warn'); return false; }
  S.playlist.marks[id] = { ...cur, outSec: t };
  saveStudio?.();
  if (tabOpen('playout')) renderPlayoutPanel();
  toast?.(`OUT ${fmtClock(t)}`, 'ok');
  return true;
}

function clearMediaTrim(id) {
  const s = S.sources.get(id);
  if (s?.isPlaylist) return !!window.__castdeck?.scenePlaylists?.clearTrim?.(id);
  if (S.playlist.marks) delete S.playlist.marks[id];
  saveStudio?.();
  if (tabOpen('playout')) renderPlayoutPanel();
  toast?.('Corte IN/OUT removido.', 'info');
  return true;
}

function stopCueMedia() {
  if (!cueMediaId) return;
  const id = cueMediaId;
  const prev = cuePrevRoute;
  cueMediaId = null;
  cuePrevRoute = null;
  const s = S.sources.get(id);
  if (s?.el && S.take !== id && !S.stage.includes(id) && S.solo !== id) {
    try { s.el.pause(); } catch {}
  }
  if (prev && mixer?.sources?.has?.(id)) {
    try { mixer.setRoute(id, prev); } catch {}
  }
}

function toggleCueMedia(id) {
  const s = S.sources.get(id);
  if (!s) return;
  if (cueMediaId === id) {
    stopCueMedia();
    if (tabOpen('playout')) renderPlayoutPanel();
    return;
  }
  stopCueMedia();
  if (S.take === id || S.stage.includes(id) || S.solo === id) {
    toast?.('Este item já está no palco/ar.', 'info');
    return;
  }
  const ch = mixer?.sources?.get?.(id);
  cuePrevRoute = ch?.route ? { program: ch.route.program, monitor: ch.route.monitor } : { program: null, monitor: true };
  cueMediaId = id;
  try { mixer.setRoute(id, { program: false, monitor: true }); } catch {}
  const mk = mediaMarkOf(id);
  if (mk?.inSec > 0 && s.el.currentTime < mk.inSec) safeSeek(s.el, mk.inSec);
  s.el.preload = 'auto';
  s.el.play().catch(() => {});
  toast?.(`Pré-escuta (CUE): ${s.label || 'mídia'} apenas no fone.`, 'info');
  if (tabOpen('playout')) renderPlayoutPanel();
}

function preloadNextMedia(curId) {
  const nxt = queueNext(curId, 1);
  if (nxt?.el && nxt.el.preload !== 'auto') nxt.el.preload = 'auto';
}

function queueEtaSeconds(curId, list) {
  const idx = list.findIndex((x) => x.id === curId);
  if (idx < 0) return 0;
  let total = 0;
  for (let i = idx; i < list.length; i++) {
    const s = list[i];
    const d = Number(s.el?.duration);
    if (!Number.isFinite(d) || d <= 0) continue;
    const mk = mediaMarkOf(s.id);
    const end = mk?.outSec > 0 ? Math.min(d, mk.outSec) : d;
    if (i === idx) total += Math.max(0, end - (Number(s.el.currentTime) || 0));
    else total += Math.max(0, end - (mk?.inSec || 0));
  }
  return total;
}

function replayPlayoutItem(id) {
  const s = S.sources.get(id);
  if (!s) return;
  const loops = Array.isArray(S.playlist.itemLoops) ? S.playlist.itemLoops : [];
  const on = loops.includes(id);
  S.playlist.itemLoops = on ? loops.filter((x) => x !== id) : [...loops, id];
  // Fonte única da verdade para loop: mantém el.loop=false para que onended dispare
  if (s.el) s.el.loop = false;
  saveStudio?.();
  if (tabOpen('media')) updateMediaRows();
  if (tabOpen('playout')) renderPlayoutPanel();
  toast?.(on ? 'Loop desmarcado: ' + (s.label || 'item') : 'Loop marcado: ' + (s.label || 'item') + ' repete ao terminar', 'ok');
}

function playoutAdvance(dir = 1) {
  const list = mediaList();
  if (!list.length) return;
  const curId = playoutCurrent();
  const cur = S.sources.get(curId);
  if (!cur) return;
  const next = queueNext(curId, dir);
  if (!next) return toast(dir > 0 ? 'Fim da fila' : 'Início da fila');
  const wasPlaying = !cur.el.paused || cur.el.ended;
  next.el.currentTime = 0;
  deckSel = next.id;
  if (wasPlaying) playMedia(next.id);
  else {
    tickDeck();
    if (tabOpen('playout')) renderPlayoutPanel();
  }
}

function renderPlayoutPanel() {
  const p = $('#panel-playout');
  if (!p) return;
  const list = mediaList();
  const brkSt = breaks?.getState?.() || { active: false, list: [], selected: null };
  const brkList = brkSt.list || [];
  const brkSel = brkSt.selected;

  if (!list.length && playoutSubTab === 'queue') {
    playoutSig = '';
    p.innerHTML = `
      <div class="pl-subtabs" role="tablist" aria-label="Visões do Playout">
        <button type="button" class="pl-subtab active" data-pl-sub="queue">▶ Fila / Ao Vivo</button>
        <button type="button" class="pl-subtab ${brkSt.active ? 'live' : ''}" data-pl-sub="breaks">📺 Breaks (${brkList.length})</button>
      </div>
      <div class="pl-empty"><b>Nenhum vídeo ou áudio na fila</b><span>Adicione arquivos na aba Mídia ou use Breaks Comerciais.</span><div class="pl-empty-acts"><button class="btn primary" id="pl-open-media">Abrir Mídia</button><button class="btn sm ghost" id="pl-open-breaks">📺 Breaks</button><button class="btn sm ghost" id="pl-detach" title="Abrir o Playout em uma janela separada">⧉ Janela</button><button class="btn sm ghost" id="pl-qr" title="Abrir o Playout no celular (QR)">📱 QR</button></div></div>`;
    $('#pl-open-media', p).onclick = () => openSideTab('media');
    $('#pl-open-breaks', p)?.addEventListener('click', () => { playoutSubTab = 'breaks'; renderPlayoutPanel(); });
    $$('[data-pl-sub]', p).forEach((b) => { b.onclick = () => { playoutSubTab = b.dataset.plSub; renderPlayoutPanel(); }; });
    $('#pl-detach', p)?.addEventListener('click', () => {
      if (floatWins?.has?.('playout')) floatWins.close('playout');
      else detachCurrent('playout');
    });
    $('#pl-qr', p)?.addEventListener('click', () => remote?.openModal?.('playout'));
    return;
  }
  const curId = playoutCurrent();
  const cur = S.sources.get(curId);
  const next = queueNext(curId, 1);
  const sig = list.map((x) => x.id + '|' + x.label).join(',');
  playoutSig = sig;
  const duration = fmtClock(cur?.el?.duration);
  const pos = queuePosition(curId);
  const curOnAir = cur ? (S.take === cur.id || S.solo === cur.id || S.stage.includes(cur.id)) : false;

  p.innerHTML = `
    <div class="pl-title-row">
      <div><h3>${icons.play} Playout</h3><p class="hint">Controle de exibição e Breaks Comerciais.</p></div>
      <div class="pl-title-acts">
        ${!p.closest('.fw') ? `<button class="btn sm ghost" id="pl-detach" title="Abrir o Playout em uma janela separada">⧉ Janela</button>` : ''}
        ${remote ? `<button class="btn sm ghost" id="pl-qr" title="Abrir o Playout no celular (QR)">📱 QR</button>` : ''}
        <button class="btn sm" id="pl-open-media">＋ Mídia</button>
      </div>
    </div>
    <div class="pl-subtabs" role="tablist" aria-label="Visões do Playout">
      <button type="button" class="pl-subtab ${playoutSubTab === 'queue' ? 'active' : ''}" data-pl-sub="queue">▶ Fila / Ao Vivo</button>
      <button type="button" class="pl-subtab ${playoutSubTab === 'breaks' ? 'active' : ''} ${brkSt.active ? 'live' : ''}" data-pl-sub="breaks">📺 Breaks (${brkList.length})</button>
    </div>
    ${brkList.length ? `
      <div class="pl-brk-quick ${brkSt.active ? 'on' : ''}">
        <select class="input sm" id="pl-brk-qsel" ${brkSt.active ? 'disabled' : ''} aria-label="Bloco comercial rápido">
          ${brkList.map((b) => `<option value="${esc(b.id)}" ${b.id === brkSel?.id ? 'selected' : ''}>${esc(b.name)} (${fmtClock(breaks.totalDuration(b.id))})</option>`).join('')}
        </select>
        ${brkSt.active
        ? `<button class="btn sm danger" id="pl-brk-qstop">⏹ Voltar (${fmtClock(brkSt.remaining)})</button>`
        : `<button class="btn sm primary" id="pl-brk-qgo">▶ Soltar Break</button>`}
      </div>
    ` : ''}
    ${playoutSubTab === 'breaks' ? `
      <section class="pl-breaks" id="pl-breaks"></section>
    ` : `
      <section class="pl-now" id="pl-now">
        <div class="pl-now-thumb"><canvas id="pl-thumb" width="320" height="180"></canvas><span class="pl-now-badge" id="pl-now-badge"></span></div>
        <div class="pl-now-body">
          <div class="pl-now-head-line">
            <div class="pl-eyebrow">Agora · #${pos || 1}/${list.length}</div>
            <span class="pl-now-rem" id="pl-now-rem">-${duration}</span>
          </div>
          <b id="pl-now-title">${esc(cur?.label || '')}</b>
          <div class="pl-prog" id="pl-prog" role="slider" tabindex="0" aria-label="Posição da mídia" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" title="Clique ou arraste para buscar"><i></i></div>
          <div class="pl-now-row">
            <span id="pl-now-time">0:00 / ${duration}</span>
            <span class="grow"></span>
            <button class="btn sm icon" id="pl-prev" title="Anterior na fila">⏮</button>
            <button class="btn sm icon" id="pl-play" title="Tocar/Pausar no player">▶</button>
            <button class="btn sm icon" id="pl-next" title="Próximo na fila">⏭</button>
            <input type="range" class="pl-vol" id="pl-vol" min="0" max="2" step="0.01" title="Volume (0–200%)" aria-label="Volume">
          </div>
          <div class="pl-marks-row">
            <button type="button" class="btn sm ghost ${mediaMarkOf(curId)?.inSec > 0 ? 'on' : ''}" id="pl-mark-in" title="Marcar ponto de entrada (IN) na posição atual">IN${mediaMarkOf(curId)?.inSec > 0 ? ' ' + fmtClock(mediaMarkOf(curId).inSec) : ''}</button>
            <button type="button" class="btn sm ghost ${mediaMarkOf(curId)?.outSec > 0 ? 'on' : ''}" id="pl-mark-out" title="Marcar ponto de saída (OUT) na posição atual">OUT${mediaMarkOf(curId)?.outSec > 0 ? ' ' + fmtClock(mediaMarkOf(curId).outSec) : ''}</button>
            ${mediaMarkOf(curId) ? '<button type="button" class="btn sm ghost icon" id="pl-mark-clr" title="Limpar marcas IN/OUT">✕</button>' : ''}
            <span class="grow"></span>
            <button type="button" class="btn sm ${cueMediaId === curId ? 'onair' : 'ghost'}" id="pl-cue" title="Pré-escuta no fone (não entra no PGM)">${cueMediaId === curId ? '🎧 CUE' : 'CUE'}</button>
          </div>
          <div class="pl-loop-row">
            <span class="pl-loop-lbl">Ao terminar</span>
            <select class="input sm pl-end-sel" id="pl-end-action" aria-label="Ação ao terminar">
              <option value="pause" ${(S.playlist.endAction || 'pause') === 'pause' ? 'selected' : ''}>Pausar</option>
              <option value="scene" ${S.playlist.endAction === 'scene' ? 'selected' : ''}>Voltar p/ cena</option>
              <option value="next" ${S.playlist.endAction === 'next' ? 'selected' : ''}>Próximo</option>
              <option value="loop" ${S.playlist.endAction === 'loop' ? 'selected' : ''}>Loop</option>
            </select>
            <button class="btn sm ${S.playlist.loop ? 'onair' : 'ghost'} pl-loop-btn" id="pl-loop-quick" title="${S.playlist.loop ? 'A lista repete ao chegar no fim. Clique para tocar uma vez.' : 'Toca uma vez e para no fim. Clique para repetir a lista.'}">${S.playlist.loop ? '🔁 Loop' : '1×'}</button>
          </div>
          <div class="pl-now-air-row">
            <button class="btn ${curOnAir ? 'danger' : 'primary'} grow pl-air-btn" id="pl-air">${S.switcher ? (curOnAir ? '✕ Tirar do PGM' : '▶ Entrar no PGM') : (curOnAir ? '✕ Tirar do solo' : '▶ Solo')}</button>
            <button class="btn sm ghost" id="pl-stage" title="Apenas colocar/tirar do palco sem dar play">Palco</button>
          </div>
        </div>
      </section>
      <div class="pl-nextup"><span>Próximo a entrar</span><b id="pl-nextup-title">${next ? esc(next.label) : 'Fim da fila'}</b><span class="pl-eta" id="pl-eta" title="Tempo restante estimado da fila"></span></div>
      <section class="pl-queue">
        <div class="pl-queue-head"><b>Programação (${list.length})</b><span class="hint">arraste para ordenar</span></div>
        <input type="search" class="input sm pl-search" id="pl-search" value="${esc(playoutSearch)}" placeholder="Filtrar fila…" aria-label="Filtrar fila do Playout">
        <div class="pl-list" id="pl-list">${(playoutSearch.trim() ? list.filter((x) => (x.label || '').toLowerCase().includes(playoutSearch.trim().toLowerCase())) : list).map((s, i) => {
          const onAir = S.take === s.id || S.solo === s.id;
          const onStage = S.stage.includes(s.id);
          const playing = !s.el.paused && !s.el.ended;
          const loops = Array.isArray(S.playlist.itemLoops) ? S.playlist.itemLoops : [];
          const itemLoop = loops.includes(s.id);
          return `<div class="pl-item ${s.id === curId ? 'current' : ''} ${onAir ? 'on-air' : onStage ? 'on-stage' : ''} ${playing ? 'playing' : ''} ${itemLoop ? 'item-loop' : ''}" data-plid="${esc(s.id)}" draggable="true">
          <span class="pl-idx">${i + 1}</span>
          <canvas class="pl-item-thumb" width="128" height="72" data-plthumb></canvas>
          <div class="pl-item-info"><b>${esc(String(s.label).replace(/^[^\p{L}\p{N}]+/u, ''))}</b><small>${onAir ? '● No ar' : onStage ? 'No palco' : playing ? 'Tocando' : fmtClock(s.el.duration)}${itemLoop ? ' · LOOP' : ''}${mediaMarkOf(s.id) ? ' · IN/OUT' : ''}</small></div>
          <button class="btn sm icon pl-replay ${itemLoop ? 'on' : ''}" data-plreplay aria-pressed="${itemLoop}" title="${itemLoop ? 'Parar loop deste item' : 'Deixar este item em loop até desligar'}" aria-label="${itemLoop ? 'Parar loop' : 'Ativar loop'} de ${esc(String(s.label).replace(/^[^\p{L}\p{N}]+/u, ''))}">${itemLoop ? '🔁' : '↻'}</button>
          <button class="btn sm icon" data-plgo title="Entrar no ar agora">▶</button>
          <button class="btn sm icon" data-plmore title="Mais ações">⋯</button>
        </div>`;
        }).join('')}</div>
      </section>
      <details class="pl-auto-acc">
        <summary>Automação da fila</summary>
        <section class="pl-auto">
          <label class="check pl-opt"><span>Tocar um após o outro</span><span class="switch"><input type="checkbox" id="pl-on" ${S.playlist.on ? 'checked' : ''}><span></span></span></label>
          <label class="check pl-opt" title="${S.switcher ? 'Mesa: o próximo vídeo assume o take do PGM quando o atual termina' : 'Estúdio: o próximo vídeo assume o Solo ou o slot do palco quando o atual termina'}"><span>${S.switcher ? 'Seguir no PGM' : 'Seguir no palco'}</span><span class="switch"><input type="checkbox" id="pl-follow" ${S.playlist.follow !== false ? 'checked' : ''}><span></span></span></label>
          <label class="check pl-opt"><span>Repetir a lista</span><span class="switch"><input type="checkbox" id="pl-loop" ${S.playlist.loop ? 'checked' : ''}><span></span></span></label>
          <button class="btn sm primary" id="pl-start">▶ Tocar playlist</button>
        </section>
      </details>
    `}`;
  $('#pl-open-media', p).onclick = () => openSideTab('media');
  $('#pl-detach', p)?.addEventListener('click', () => {
    if (floatWins?.has?.('playout')) floatWins.close('playout');
    else detachCurrent('playout');
  });
  $('#pl-qr', p)?.addEventListener('click', () => remote?.openModal?.('playout'));
  $$('[data-pl-sub]', p).forEach((b) => {
    b.onclick = () => {
      playoutSubTab = b.dataset.plSub;
      renderPlayoutPanel();
    };
  });
  $('#pl-brk-qsel', p)?.addEventListener('change', (e) => breaks?.select(e.target.value));
  $('#pl-brk-qgo', p)?.addEventListener('click', () => {
    const id = $('#pl-brk-qsel', p)?.value || brkSel?.id;
    breaks?.start(id);
  });
  $('#pl-brk-qstop', p)?.addEventListener('click', () => breaks?.stop({ restore: true }));

  if (playoutSubTab === 'breaks') {
    breaks?.renderPlayoutSection($('#pl-breaks', p));
    return;
  }

  $('#pl-play', p).onclick = () => {
    const s = S.sources.get(playoutCurrent());
    if (!s) return;
    if (s.el.ended) {
      s.el.currentTime = 0;
      playMedia(s.id);
    } else if (s.el.paused) playMedia(s.id);
    else s.el.pause();
    renderPlayoutPanel();
  };
  $('#pl-air', p).onclick = () => {
    const s = S.sources.get(playoutCurrent());
    if (!s) return;
    const isOn = S.take === s.id || S.solo === s.id || S.stage.includes(s.id);
    if (isOn) {
      if (S.switcher && S.take === s.id) switcher.cutTo(null);
      if (S.solo === s.id) setSolo(null);
      if (S.stage.includes(s.id)) toggleStage(s.id);
      if (!s.el.paused) s.el.pause();
    } else {
      if (S.switcher) switcher.cutTo(s.id);
      else {
        if (!S.stage.includes(s.id)) setStage([...S.stage, s.id]);
        setSolo(s.id);
      }
      if (s.el.ended) s.el.currentTime = 0;
      if (s.el.paused) playMedia(s.id);
    }
    renderPlayoutPanel();
  };
  preloadNextMedia(curId);
  $('#pl-cue', p)?.addEventListener('click', () => {
    const s = S.sources.get(playoutCurrent());
    if (s) toggleCueMedia(s.id);
  });
  $('#pl-mark-in', p)?.addEventListener('click', () => {
    const id = playoutCurrent();
    const s = S.sources.get(id);
    if (!s?.el) return;
    S.playlist.marks ||= {};
    const cur = S.playlist.marks[id] || {};
    const t = Math.max(0, Number(s.el.currentTime) || 0);
    S.playlist.marks[id] = { ...cur, inSec: t, outSec: cur.outSec > t ? cur.outSec : 0 };
    saveStudio?.();
    renderPlayoutPanel();
  });
  $('#pl-mark-out', p)?.addEventListener('click', () => {
    const id = playoutCurrent();
    const s = S.sources.get(id);
    if (!s?.el) return;
    S.playlist.marks ||= {};
    const cur = S.playlist.marks[id] || {};
    const t = Math.max(0, Number(s.el.currentTime) || 0);
    if (t <= (cur.inSec || 0)) return toast?.('OUT precisa ser depois do IN.', 'warn');
    S.playlist.marks[id] = { ...cur, outSec: t };
    saveStudio?.();
    renderPlayoutPanel();
  });
  $('#pl-mark-clr', p)?.addEventListener('click', () => {
    const id = playoutCurrent();
    if (S.playlist.marks) delete S.playlist.marks[id];
    saveStudio?.();
    renderPlayoutPanel();
  });
  $('#pl-end-action', p)?.addEventListener('change', (e) => {
    S.playlist.endAction = e.target.value || 'pause';
    saveStudio?.();
  });
  $('#pl-search', p)?.addEventListener('input', (e) => {
    playoutSearch = e.target.value || '';
    const q = playoutSearch.trim().toLowerCase();
    p.querySelectorAll('#pl-list [data-plid]').forEach((row) => {
      const s = S.sources.get(row.dataset.plid);
      row.hidden = !!q && !String(s?.label || '').toLowerCase().includes(q);
    });
  });
  $('#pl-loop-quick', p).onclick = () => {
    S.playlist.loop = !S.playlist.loop;
    const chk = $('#pl-loop', p);
    if (chk) chk.checked = !!S.playlist.loop;
    saveStudio?.();
    tickDeck?.();
    toast?.(S.playlist.loop ? 'Lista em loop: repete ao chegar no fim' : 'Tocar uma vez: para no fim da lista', 'ok');
    renderPlayoutPanel();
  };
  $('#pl-prev', p).onclick = () => playoutAdvance(-1);
  $('#pl-next', p).onclick = () => playoutAdvance(1);
  $('#pl-stage', p).onclick = () => {
    const s = S.sources.get(playoutCurrent());
    if (s) toggleStage(s.id);
    renderPlayoutPanel();
  };
  $('#pl-vol', p).oninput = (e) => {
    const s = S.sources.get(playoutCurrent());
    if (s) mixer.setVolume(s.id, +e.target.value);
  };
  const progEl = $('#pl-prog', p);
  if (progEl) {
    const seekByEvent = (ev) => {
      const s = S.sources.get(playoutCurrent());
      if (!s?.el?.duration) return;
      const r = progEl.getBoundingClientRect();
      if (!(r.width > 0)) return;
      const pct = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      safeSeek(s.el, pct * s.el.duration);
      const bar = $('i', progEl);
      if (bar) bar.style.width = `${pct * 100}%`;
    };
    progEl.onpointerdown = (ev) => {
      ev.preventDefault();
      progEl.setPointerCapture?.(ev.pointerId);
      seekByEvent(ev);
      const mv = (e2) => seekByEvent(e2);
      const up = () => {
        progEl.removeEventListener('pointermove', mv);
        progEl.removeEventListener('pointerup', up);
        progEl.removeEventListener('pointercancel', up);
      };
      progEl.addEventListener('pointermove', mv);
      progEl.addEventListener('pointerup', up);
      progEl.addEventListener('pointercancel', up);
    };
    progEl.onkeydown = (ev) => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      const s = S.sources.get(playoutCurrent());
      if (!s?.el) return;
      ev.preventDefault();
      safeSeek(s.el, (Number(s.el.currentTime) || 0) + (ev.key === 'ArrowRight' ? 5 : -5));
    };
  }
  $('#pl-start', p).onclick = () => {
    playlistStart();
    renderPlayoutPanel();
  };
  for (const [id, key] of [['pl-on', 'on'], ['pl-follow', 'follow'], ['pl-loop', 'loop']]) {
    const el = $('#' + id, p);
    if (el) el.onchange = (e) => {
      S.playlist[key] = e.target.checked;
      if (key === 'loop') {
        const qb = $('#pl-loop-quick', p);
        if (qb) {
          qb.className = `btn sm ${S.playlist.loop ? 'onair' : 'ghost'} pl-loop-btn`;
          qb.textContent = S.playlist.loop ? '🔁 Loop' : '1×';
        }
      }
      saveStudio?.();
      tickDeck();
    };
  }
  p.querySelectorAll('[data-plid]').forEach((row) => {
    const s = S.sources.get(row.dataset.plid);
    if (!s) return;
    const plThumb = row.querySelector('canvas[data-plthumb]');
    if (plThumb) paintPlayoutThumb(plThumb, s);
    row.onclick = (e) => {
      if (e.target.closest('button[data-plmore], button[data-plgo], button[data-plreplay]')) return;
      deckSel = s.id;
      deckPickT = Date.now();
      tickDeck();
      renderPlayoutPanel();
    };
    $('[data-plreplay]', row).onclick = (e) => {
      e.stopPropagation();
      replayPlayoutItem(s.id);
    };
    $('[data-plgo]', row).onclick = (e) => {
      e.stopPropagation();
      deckSel = s.id;
      if (S.switcher) switcher.cutTo(s.id);
      else {
        if (!S.stage.includes(s.id)) setStage([...S.stage, s.id]);
        setSolo(s.id);
      }
      if (s.el.ended) s.el.currentTime = 0;
      playMedia(s.id);
      tickDeck();
      renderPlayoutPanel();
    };
    row.ondblclick = () => $('[data-plgo]', row).click();
    $('[data-plmore]', row).onclick = (e) => {
      e.stopPropagation();
      openMediaMenu(s).then(() => {
        if (tabOpen('playout')) renderPlayoutPanel();
      });
    };
    row.ondragstart = (e) => {
      if (e.target.closest('button')) return e.preventDefault();
      mediaDragId = s.id;
      row.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    };
    row.ondragend = () => {
      mediaDragId = null;
      p.querySelectorAll('.pl-item').forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop-after'));
    };
    row.ondragover = (e) => {
      if (!mediaDragId || mediaDragId === s.id) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      row.classList.toggle('drop-before', e.clientY < r.top + r.height / 2);
      row.classList.toggle('drop-after', e.clientY >= r.top + r.height / 2);
    };
    row.ondragleave = () => row.classList.remove('drop-before', 'drop-after');
    row.ondrop = (e) => {
      e.preventDefault();
      const before = row.classList.contains('drop-before');
      row.classList.remove('drop-before', 'drop-after');
      if (mediaDragId && mediaDragId !== s.id) reorderMedia(mediaDragId, s.id, before);
    };
  });
  updatePlayout();
}

function updatePlayout() {
  if (!tabOpen('playout')) return;
  const p = $('#panel-playout');
  if (!p || !$('#pl-now', p)) return;
  const list = mediaList();
  const curId = playoutCurrent();
  const cur = S.sources.get(curId);
  if (!cur) return renderPlayoutPanel();
  const sig = list.map((x) => x.id + '|' + x.label).join(',');
  if (sig !== playoutSig) return renderPlayoutPanel();
  const el = cur.el;
  const pos = queuePosition(curId);
  const cv = $('#pl-thumb', p);
  if (cv) paintPlayoutThumb(cv, cur);
  const curMk = mediaMarkOf(curId);
  if (curMk?.outSec > 0 && !el.paused && !el.ended && el.currentTime >= curMk.outSec) {
    el.pause();
    if (typeof el.onended === 'function') el.onended();
  }
  const remEl = $('#pl-now-rem', p);
  if (remEl) {
    const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    const end = curMk?.outSec > 0 && d ? Math.min(d, curMk.outSec) : d;
    const rem = end ? Math.max(0, end - el.currentTime) : 0;
    remEl.textContent = end ? `-${fmtClock(rem)}` : fmtClock(el.currentTime);
    remEl.classList.toggle('warn', end > 0 && rem <= 10 && rem > 5);
    remEl.classList.toggle('crit', end > 0 && rem <= 5);
  }
  const etaEl = $('#pl-eta', p);
  if (etaEl) {
    const eta = queueEtaSeconds(curId, list);
    etaEl.textContent = eta > 0 ? `Fila: ${fmtClock(eta)}` : '';
  }
  $('#pl-now-title', p).textContent = cur.label || '';
  $('#pl-now-time', p).textContent = `${fmtClock(el.currentTime)} / ${fmtClock(el.duration)}`;
  const isAir = S.take === cur.id || S.solo === cur.id || S.stage.includes(cur.id);
  $('#pl-now-badge', p).textContent = isAir ? '● NO AR' : cueMediaId === cur.id ? '🎧 CUE' : 'PRONTO';
  $('#pl-now-badge', p).className = 'pl-now-badge' + (isAir ? ' live' : cueMediaId === cur.id ? ' cue' : '');
  const airBtn = $('#pl-air', p);
  if (airBtn) {
    airBtn.textContent = S.switcher ? (isAir ? '✕ Tirar do PGM' : '▶ Entrar no PGM') : (isAir ? '✕ Tirar do solo' : '▶ Solo');
    airBtn.className = `btn ${isAir ? 'danger' : 'primary'} grow pl-air-btn`;
  }
  const brkStop = $('#pl-brk-qstop', p);
  if (brkStop && breaks?.isActive?.()) brkStop.textContent = `⏹ Voltar (${fmtClock(breaks.remainingSeconds())})`;
  const pct = el.duration ? Math.min(100, Math.max(0, (el.currentTime / el.duration) * 100)) : 0;
  const prog = $('#pl-prog i', p);
  if (prog) prog.style.width = `${pct}%`;
  const progWrap = $('#pl-prog', p);
  if (progWrap) progWrap.setAttribute('aria-valuenow', String(Math.round(pct)));
  const play = $('#pl-play', p);
  if (play) play.textContent = el.ended ? '↻' : el.paused ? '▶' : '⏸';
  const vol = $('#pl-vol', p);
  if (vol && document.activeElement !== vol) vol.value = mixer.sources.get(cur.id)?.volume ?? 1;
  const stage = $('#pl-stage', p);
  if (stage) stage.textContent = S.take === cur.id ? 'No ar' : S.stage.includes(cur.id) ? 'No palco' : 'Palco';
  const nxt = queueNext(curId, 1);
  if (nxt?.el && nxt.el.preload !== 'auto') nxt.el.preload = 'auto';
  $('#pl-nextup-title', p).textContent = nxt ? nxt.label : 'Fim da fila';
  const loops = Array.isArray(S.playlist.itemLoops) ? S.playlist.itemLoops : [];
  const rows = p.querySelectorAll('[data-plid]');
  rows.forEach((row) => {
    const s = S.sources.get(row.dataset.plid);
    if (!s) return;
    const onAir = S.take === s.id || S.solo === s.id;
    const onStage = S.stage.includes(s.id);
    const playing = !s.el.paused && !s.el.ended;
    const itemLoop = loops.includes(s.id);
    row.classList.toggle('current', s.id === curId);
    row.classList.toggle('on-air', onAir);
    row.classList.toggle('on-stage', onStage);
    row.classList.toggle('playing', playing);
    row.classList.toggle('item-loop', itemLoop);
    const st = $('small', row);
    if (st) st.textContent = `${onAir ? '● No ar' : onStage ? 'No palco' : playing ? 'Tocando' : fmtClock(s.el.duration)}${itemLoop ? ' · LOOP' : ''}${mediaMarkOf(s.id) ? ' · IN/OUT' : ''}`;
  });
}

function moveMediaSectionFirst(p) {
  const hs = [...p.children].filter((n) => n.tagName === 'H4');
  const v = hs.find((n) => n.textContent.includes('Vídeos e áudios'));
  const img = hs.find((n) => n.textContent.includes('Imagens'));
  if (!v || !img) return;
  if (!(img.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
  const r = document.createRange();
  r.setStartBefore(v);
  r.setEndBefore(img);
  const frag = r.extractContents();
  p.insertBefore(frag, p.querySelector('.ytdl-box') || img);
}

function reorderMedia(fromId, toId, before = true) {
  const ids = normalizeQueue().slice();
  const from = ids.indexOf(fromId);
  const to = ids.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return;
  ids.splice(from, 1);
  let at = ids.indexOf(toId);
  if (!before) at++;
  ids.splice(Math.max(0, at), 0, fromId);
  S.playlist.order = ids;
  // A ordem da fila mudou: o cursor continua no mesmo ID; as duas telas são leves.
  renderMediaPanel();
  if (tabOpen('playout')) renderPlayoutPanel();
  updateMediaRows();
}

async function openMediaMenu(s) {
  const el = s.el;
  const name = String(s.label || 'Mídia').replace(/^[^\p{L}\p{N}]+/u, '');
  const on = S.stage.includes(s.id);
  await modal(
    `<h3>${esc(name)}</h3>
     <p class="sub">${s.camOff ? 'Áudio' : 'Vídeo'}${el?.duration ? ` · ${fmtClock(el.duration)}` : ''}${S.take === s.id ? ' · NO AR' : on ? ' · NO PALCO' : ''}</p>
     <div class="m-menu-list">
       <button class="btn mm-restart">↺ Reiniciar</button>
       <button class="btn mm-loop">${(S.playlist.itemLoops || []).includes(s.id) ? '✓ ' : ''}Repetir este item</button>
       ${s.file && !s.converted ? '<button class="btn mm-convert">⚙ Converter para MP4 (compatível)</button>' : ''}
       <button class="btn mm-rename">✎ Renomear</button>
       <button class="btn mm-move">▲▼ Mover na playlist</button>
     </div>
     <label class="field" style="margin-top:12px"><span>Volume</span><input type="range" id="mm-vol" min="0" max="2" step="0.01" value="${mixer.sources.get(s.id)?.volume ?? 1}"></label>
     <div class="m-menu-list danger">
       <button class="btn danger mm-remove">Remover da playlist</button>
       <button class="btn danger mm-delete">Apagar arquivo do disco</button>
     </div>`,
    {
      onMount(m, close) {
        $('#mm-vol', m).oninput = (e) => mixer.setVolume(s.id, +e.target.value);
        $('.mm-restart', m).onclick = () => {
          el.currentTime = 0;
          pauseOtherVideos(s.id);
          el.play().catch(() => { });
          close();
        };
        $('.mm-loop', m).onclick = () => {
          replayPlayoutItem(s.id);
          close();
        };
        $('.mm-convert', m)?.addEventListener('click', async () => {
          close();
          if (!s.file) return;
          toast(`Convertendo “${name}” para MP4 (H.264/AAC)…`);
          try {
            const r = await fetch('/api/media/convert', { method: 'POST', body: s.file });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error || 'falha na conversão');
            if (!S.sources.has(s.id)) return;
            const t = Number(el.currentTime) || 0;
            const wasPaused = el.paused;
            if (s.url && String(s.url).startsWith('blob:')) { try { URL.revokeObjectURL(s.url); } catch {} }
            s.url = j.url;
            s.converted = true;
            el.src = j.url;
            el.addEventListener('loadedmetadata', () => {
              safeSeek(el, t);
              if (!wasPaused) el.play().catch(() => {});
            }, { once: true });
            toast(`“${name}” convertido para MP4.`, 'ok');
          } catch (e) {
            toast('Falha ao converter: ' + e.message, 'err');
          }
        });
        $('.mm-rename', m).onclick = () => {
          close();
          renameSource(s.id);
        };
        $('.mm-move', m).onclick = async () => {
          close();
          const dir = await modal(`<h3>Mover na playlist</h3><p class="sub">${esc(name)}</p><div class="m-menu-list"><button class="btn" data-dir="-1">▲ Subir</button><button class="btn" data-dir="1">▼ Descer</button></div>`, {
            onMount(mm, c) {
              $$('[data-dir]', mm).forEach((b) => (b.onclick = () => c(+b.dataset.dir)));
            },
          });
          if (dir) {
            moveMedia(s.id, dir);
            updateMediaRows();
          }
        };
        $('.mm-remove', m).onclick = async () => {
          close();
          removeSource(s.id);
          renderMediaPanel();
        };
        $('.mm-delete', m).onclick = async () => {
          close();
          await deleteMediaFile(s);
          renderMediaPanel();
        };
      },
    },
  );
}

function paintMediaThumb(card, s) {
  const cv = $('canvas[data-mthumb]', card);
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  const el = s.el;
  if (!s.camOff && el?.videoWidth) {
    const sc = Math.max(W / el.videoWidth, H / el.videoHeight);
    const dw = el.videoWidth * sc;
    const dh = el.videoHeight * sc;
    ctx.drawImage(el, (W - dw) / 2, (H - dh) / 2, dw, dh);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#191a2b');
  g.addColorStop(1, '#0c0d16');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(160,150,255,.75)';
  ctx.font = '700 54px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♪', W / 2, H / 2 + 2);
}

function updateMediaRows() {
  const cards = $$('#panel-media .m-card');
  if (!cards.length) return;
  const now = performance.now();
  const draw = now - (updateMediaRows._t || 0) > 250;
  if (draw) updateMediaRows._t = now;
  let staged = 0;
  for (const card of cards) {
    const s = S.sources.get(card.dataset.mid);
    if (!s) continue;
    const el = s.el;
    const onAir = S.take === s.id;
    const onStage = S.stage.includes(s.id);
    const playing = !el?.paused && !el?.ended;
    const ended = !!el?.ended;
    if (onStage) staged++;
    card.classList.toggle('on-air', onAir);
    card.classList.toggle('on-stage', onStage);
    card.classList.toggle('playing', playing);
    card.classList.toggle('selected', s.id === deckSel);
    const play = $('.m-play', card);
    const icon = ended ? '↻' : playing ? '⏸' : '▶';
    if (play.textContent !== icon) {
      play.textContent = icon;
      play.title = ended ? 'Repetir' : playing ? 'Pausar' : 'Tocar';
    }
    const seek = $('.m-seek', card);
    if (!seek.dataset.drag && el?.duration) seek.value = (el.currentTime / el.duration) * 1000;
    if (el?.duration) seek.style.setProperty('--p', `${Math.min(100, (el.currentTime / el.duration) * 100)}%`);
    const time = $('.m-time', card);
    const t = `${fmtClock(el?.currentTime)} / ${fmtClock(el?.duration)}`;
    if (time.textContent !== t) time.textContent = t;
    const dur = $('.m-dur', card);
    const d = fmtClock(el?.duration);
    if (dur.textContent !== d) dur.textContent = d;
    const stage = $('.m-stage', card);
    const label = onAir ? 'No ar' : onStage ? 'No palco' : 'Pôr no palco';
    if (stage.textContent !== label) stage.textContent = label;
    stage.classList.toggle('primary', !onStage);
    stage.classList.toggle('live', onAir);
    const badges = [
      onAir ? '<span class="m-badge live">NO AR</span>' : onStage ? '<span class="m-badge stage">NO PALCO</span>' : '',
      ended ? '<span class="m-badge ended">FIM</span>' : playing ? '<span class="m-badge playing">TOCANDO</span>' : '',
    ].join('');
    const bEl = $('.m-badges', card);
    if (bEl && bEl.dataset.b !== badges) {
      bEl.dataset.b = badges;
      bEl.innerHTML = badges;
    }
    if (draw && !card.hidden) {
      // Miniaturas de vídeo fora da área visível não precisam ser decodificadas.
      const r = card.getBoundingClientRect();
      if (r.bottom > 0 && r.top < (window.innerHeight || document.documentElement.clientHeight)) paintMediaThumb(card, s);
    }
  }
  const c = $('#m-stage-count');
  if (c) c.textContent = String(staged);
}
setInterval(() => tabOpen('media') && updateMediaRows(), 300);


// =====================================================================
// Convidados (WebRTC)
// =====================================================================
function connectSignaling() {
  sig = new Signaling();
  sig.on('welcome', (m) => {
    for (const id of [...S.guests.keys()]) removeGuest(id, true);
    for (const g of m.guests) addGuest(g);
    S.outKey = m.outKey || '';
    S.remoteKey = m.remoteKey || '';
    S.intercomKey = m.intercomKey || '';
    outputs.setKey(m.outKey);
    remote?.setKey(m.remoteKey || m.outKey);
    outputs.reset(m.outputs || []);
    receivers?.reset(m.receivers || []);
    pushStudioState();
  });
  sig.on('plugin', (m) => plugins?.tratarAcao({ ...m, type: 'plugin' }));
  // API v1: o app executa a ação pedida por integrações (Stream Deck, Home Assistant, agentes…)
  sig.on('api', (m) => {
    try {
      const a = m?.acao || {};
      switch (a.tipo) {
        case 'overlay.show':
          comp?.setPluginOverlay?.({ titulo: a.titulo || '', texto: a.texto || '', cor: a.cor || '' }, Number(a.segundos) || 6);
          break;
        case 'overlay.hide':
          comp?.clearPluginOverlay?.();
          break;
        case 'scene.set':
          if (a.layout) setLayout(String(a.layout));
          break;
        case 'stage.add':
          if (a.fonte) setStage([...new Set([...(S.stage || []), String(a.fonte)])]);
          break;
        case 'stage.remove':
          if (a.fonte) setStage((S.stage || []).filter((id) => id !== String(a.fonte)));
          break;
        case 'mixer.setVolume':
          if (a.fonte) mixer?.setVolume?.(String(a.fonte), Math.max(0, Math.min(1, Number(a.volume) || 0)));
          break;
        case 'mixer.mute':
          if (a.fonte) mixer?.setMuted?.(String(a.fonte), a.on !== false);
          break;
        case 'media.play':
          if (a.fonte) playMedia(String(a.fonte));
          break;
        case 'media.stop':
          // para a mídia que estiver tocando (o playMedia troca a fonte em reprodução)
          if (a.fonte && S.sources.get(String(a.fonte))?.el) {
            const el = S.sources.get(String(a.fonte)).el;
            try { el.pause(); } catch { }
          }
          break;
        case 'cut':
          if (a.fonte) {
            const id = String(a.fonte);
            if (S.switcher) switcher?.cutTo(id);
            else if (S.solo !== id) setSolo(id);
          }
          break;
        case 'scene.apply':
          if (Number.isInteger(Number(a.index))) scenes?.apply(Number(a.index));
          break;
        case 'scene.cut': {
          const n = a.index != null ? Number(a.index) : Number(a.numero) - 1;
          if (Number.isInteger(n)) window.__castdeck?.cutScenePgm?.(n);
          break;
        }
        case 'scene.preview': {
          const n = a.index != null ? Number(a.index) : Number(a.numero) - 1;
          if (Number.isInteger(n)) window.__castdeck?.previewScene?.(n);
          break;
        }
        case 'pscene.preview':
        case 'pscene.cut':
        case 'pscene.auto': {
          const arr = productionScenes?.list?.() || [];
          const sc = a.id
            ? arr.find((x) => x.id === String(a.id))
            : a.nome
              ? arr.find((x) => String(x.name || '').toLowerCase() === String(a.nome).toLowerCase())
              : arr[a.index != null ? Number(a.index) : Number(a.numero) - 1];
          if (sc) {
            if (a.tipo === 'pscene.cut') productionScenes.cutScene(sc);
            else if (a.tipo === 'pscene.auto') productionScenes.autoScene(sc);
            else productionScenes.apply(sc, { preview: true });
          }
          break;
        }
        case 'pscene.undo':
          productionScenes?.undoScene?.();
          break;
        case 'pscene.move': {
          const sc = productionScenes?.selectedScene?.();
          if (sc) productionScenes.moveScene(sc, Number(a.dir) >= 0 ? 1 : -1);
          break;
        }
        case 'scene.transform': {
          const sel = productionScenes?.getSelectedSlot?.() || {};
          const sc = (sel.sceneId ? productionScenes.list().find((x) => x.id === sel.sceneId) : null) || productionScenes?.selectedScene?.();
          const idx = a.index != null ? Number(a.index) : sel.idx;
          if (sc && Number.isInteger(idx) && idx >= 0 && a.op) {
            productionScenes.transformItem(sc, idx, String(a.op));
          }
          break;
        }
        case 'scene.item': {
          const sel = productionScenes?.getSelectedSlot?.() || {};
          const sc = (sel.sceneId ? productionScenes.list().find((x) => x.id === sel.sceneId) : null) || productionScenes?.selectedScene?.();
          const idx = a.index != null ? Number(a.index) : sel.idx;
          if (sc && Number.isInteger(idx) && idx >= 0 && sc.stage?.[idx]) {
            const op = String(a.op || '');
            if (op === 'lock' && !sc.stage[idx].locked) productionScenes.toggleItemLocked(sc, idx);
            else if (op === 'unlock' && sc.stage[idx].locked) productionScenes.toggleItemLocked(sc, idx);
            else if (op === 'toggleLock') productionScenes.toggleItemLocked(sc, idx);
            else if (op === 'hide' && !sc.stage[idx].hidden) productionScenes.toggleItemHidden(sc, idx);
            else if (op === 'show' && sc.stage[idx].hidden) productionScenes.toggleItemHidden(sc, idx);
            else if (op === 'toggleEye') productionScenes.toggleItemHidden(sc, idx);
            else if (op === 'front') productionScenes.moveSourceExtreme(sc, idx, true);
            else if (op === 'back') productionScenes.moveSourceExtreme(sc, idx, false);
            else if (op === 'up') { productionScenes.pushUndo(sc); productionScenes.moveSource(sc, idx, 1); }
            else if (op === 'down') { productionScenes.pushUndo(sc); productionScenes.moveSource(sc, idx, -1); }
            else if (op === 'dup') { productionScenes.pushUndo(sc); productionScenes.duplicateSource(sc, idx); }
            else if (op === 'remove') { productionScenes.pushUndo(sc); productionScenes.removeSourceAt(sc, idx); }
            else if (op === 'fullscreen') productionScenes.toggleFullscreenItem(sc, idx);
          }
          break;
        }
        case 'action.run':
          if (a.id) window.__castdeck?.runShortcut?.(String(a.id));
          break;
        case 'midi.open':
          midiCtrl?.open?.();
          break;
        case 'source.cut':
          if (a.fonte) window.__castdeck?.cutSourcePgm?.(String(a.fonte));
          break;
        case 'source.preview':
          if (a.fonte) window.__castdeck?.previewSource?.(String(a.fonte));
          break;
        case 'mode.set':
          window.__castdeck?.setStudioMode?.(a.mode);
          break;
        case 'gc.toggle':
          if (a.id) window.__castdeck?.setGc?.(String(a.id), a.on !== false);
          break;
        case 'layout.set':
          if (a.layout) setLayout(String(a.layout));
          break;
        case 'mic.toggle':
          $('#c-mic')?.click();
          break;
        case 'ftb.toggle':
          if (switcher) switcher.setBlack(!S.ftb);
          break;
        case 'shortcut.run':
          if (a.id) window.__castdeck?.runShortcut?.(String(a.id));
          break;
        // ---- comandos expandidos da API v1 (Companion / automação) ----
        case 'pgm.cut':
        case 'switcher.cut':
          if (a.fonte) switcher?.cutTo?.(String(a.fonte));
          else if (switcher) switcher.take('cut');
          break;
        case 'pgm.auto':
        case 'switcher.auto':
          if (switcher) switcher.take('mix');
          break;
        case 'switcher.preview':
          if (a.fonte) switcher?.setPreview?.(String(a.fonte));
          break;
        case 'switcher.ftb':
          if (switcher) switcher.setBlack(a.on !== false);
          break;
        case 'stage.set':
          if (Array.isArray(a.fontes)) setStage(a.fontes.map(String));
          break;
        case 'gc.hide':
          if (S.activeBanner) toggleBanner(S.activeBanner);
          break;
        case 'mixer.setProgram':
          if (a.fonte) mixer?.setProgram?.(String(a.fonte), a.on !== false, { save: true });
          break;
        case 'mixer.setMonitor':
          if (a.fonte) mixer?.setMonitor?.(String(a.fonte), a.on !== false, { save: true });
          break;
        case 'mixer.setSolo':
          if (a.fonte) mixer?.setSolo?.(String(a.fonte), a.on !== false);
          break;
        case 'mixer.setCc':
        case 'captions.cc':
          if (a.fonte) mixer?.setCc?.(String(a.fonte), a.on !== false);
          break;
        case 'mixer.setMaster':
          if (a.volume != null) mixer?.setMaster?.(Number(a.volume));
          break;
        case 'mixer.setMasterMuted':
          mixer?.setMasterMuted?.(a.on !== false);
          break;
        case 'mixer.setDim':
          mixer?.setDim?.(a.on !== false);
          break;
        case 'mixer.setSend':
          if (a.fonte && a.bus) mixer?.setSend?.(String(a.fonte), String(a.bus), a.on !== false);
          break;
        case 'mixer.setIfbSend':
          if (a.fonte) mixer?.setIfbSend?.(String(a.fonte), a.on !== false);
          break;
        case 'mixer.setIfbMute':
          if (a.fonte) mixer?.setIfbMute?.(String(a.fonte), a.on !== false);
          break;
        case 'mixer.setIfbLevel':
          if (a.level != null) mixer?.setIfbLevel?.(Number(a.level));
          break;
        case 'mixer.setIfbTalk':
          if (a.camKey) mixer?.setIfbTalk?.(String(a.camKey), a.on !== false);
          break;
        case 'ifb.talk':
          if (a.camKey) mixer?.setIfbTalk?.(String(a.camKey), a.on !== false);
          break;
        case 'ifb.level':
          if (a.level != null) mixer?.setIfbLevel?.(Number(a.level));
          break;
        case 'mixer.setIntercomTalk':
        case 'intercom.talk':
          if (a.participantId) mixer?.setIntercomTalk?.(String(a.participantId), a.on !== false);
          break;
        case 'mixer.setIntercomProgram':
          if (a.participantId) mixer?.setIntercomProgram?.(String(a.participantId), a.on !== false, Number(a.level) || undefined);
          break;
        case 'mixer.setIntercomListen':
        case 'intercom.listen':
          if (a.sourceId) mixer?.setIntercomListen?.(String(a.sourceId), a.on !== false);
          break;
        case 'media.pause': {
          const el = a.fonte ? S.sources.get(String(a.fonte))?.el : null;
          if (el) { try { if (a.on === false) el.play().catch(() => { }); else el.pause(); } catch { } }
          break;
        }
        case 'media.seek': {
          const el = a.fonte ? S.sources.get(String(a.fonte))?.el : null;
          if (el && Number.isFinite(Number(a.segundos))) { try { el.currentTime = Math.max(0, Number(a.segundos)); } catch { } }
          break;
        }
        case 'media.next':
        case 'media.prev': {
          const cur = (S.take && S.sources.get(S.take)?.kind === 'media' ? S.take : null)
            || [...S.sources.values()].find((x) => x.kind === 'media' && x.el && !x.el.paused)?.id;
          if (cur) playlistStep(cur, a.tipo === 'media.next' ? 1 : -1, { auto: false });
          break;
        }
        case 'captions.engine':
          void captions?.setEngine?.(a.on !== false);
          break;
        case 'captions.show':
          captions?.setShow?.(a.on !== false);
          break;
        case 'captions.toggle':
          captions?.toggleShow?.();
          break;
        case 'record.start':
          if (!S.recording) void startRecording({ vertical: !!a.vertical });
          break;
        case 'record.stop':
          void stopRecordNow();
          break;
        case 'record.toggle':
          if (S.recording) void stopRecordNow(); else void startRecording({ vertical: !!a.vertical });
          break;
        case 'live.start': {
          const destinos = Array.isArray(a.destinos) ? a.destinos.map(String) : Array.isArray(a.destinationIds) ? a.destinationIds.map(String) : [];
          if (!destinos.length) { void openGoLive(); break; }
          void startLive({ destinationIds: destinos, record: !!a.record, vertical: !!a.vertical }).catch((e) => toast(e.message, 'err'));
          break;
        }
        case 'live.stop':
          void stopLiveNow();
          break;
        case 'live.toggle':
          if (S.streaming) void stopLiveNow(); else void openGoLive();
          break;
        case 'replay.open':
          window.__castdeck?.openReplayConsole?.();
          break;
        case 'vertical.toggle':
          $('#btn-vertical')?.click();
          break;
        // ---- Pad de efeitos sonoros (samples/vinhetas/overlays) ----
        case 'pad.play':
          if (a.amostra || a.sampleId) void music?.playPad?.(String(a.amostra || a.sampleId), { offset: Number(a.offset) || 0 });
          break;
        case 'pad.replay':
          music?.replayLastPad?.();
          break;
        case 'pad.stop':
          if (a.amostra || a.sampleId) music?.stopPadSample?.(String(a.amostra || a.sampleId));
          else music?.stopAllPads?.();
          break;
        case 'pad.stopAll':
          music?.stopAllPads?.();
          break;
        case 'pad.pause':
          if (a.amostra || a.sampleId) music?.togglePadPause?.(String(a.amostra || a.sampleId));
          break;
        case 'pad.seek':
          if (a.amostra || a.sampleId) music?.seekPad?.(String(a.amostra || a.sampleId), Number(a.segundos) || 0);
          break;
        case 'pad.volume':
          if (a.volume != null) music?.setPadVolume?.(Number(a.volume));
          break;
        case 'pad.mute':
          music?.setPadMuted?.(a.on !== false);
          break;
        case 'pad.monitor':
          music?.setPadMonitor?.(a.on !== false);
          break;
        case 'pad.overlap':
          music?.setPadOverlap?.(a.on !== false);
          break;
        case 'pad.ducking':
          music?.setPadDucking?.(a.on !== false);
          break;
        case 'pad.category':
          music?.setPadCategory?.(String(a.categoria || a.category || 'all'));
          break;
        case 'pad.search':
          music?.setPadSearch?.(String(a.termo || a.q || ''));
          break;
        case 'pad.open':
          music?.setViewMode?.('pad');
          openSideTab('music');
          break;
        case 'pad.openWindow':
          music?.openPadWindow?.();
          break;
        case 'pad.close':
          music?.closePadWindow?.();
          break;
        default:
          console.warn('[api] ação não suportada:', a.tipo);
      }
    } catch (e) {
      console.warn('[api]', e);
    }
  });
  sig.on('output-joined', (m) => outputs.add(m.id, m.src));
  sig.on('output-left', (m) => outputs.remove(m.id));
  sig.on('receiver-joined', (m) => receivers?.handleMessage('receiver-joined', m));
  sig.on('receiver-left', (m) => receivers?.handleMessage('receiver-left', m));
  sig.on('rx-subscribe', (m) => receivers?.handleMessage('rx-subscribe', m));
  sig.on('rx-unsubscribe', (m) => receivers?.handleMessage('rx-unsubscribe', m));
  sig.on('rx-stats', (m) => receivers?.handleMessage('rx-stats', m));
  sig.on('rx-ifb-talk', (m) => receivers?.handleMessage('rx-ifb-talk', m));
  sig.on('rx-ifb-audio', (m) => receivers?.handleMessage('rx-ifb-audio', m));
  sig.on('guest-joined', (m) => {
    removeGuest(m.guest.id, true);
    addGuest(m.guest);
    gcDesigner?.onGuestJoin?.(m.guest);
    cameras?.refresh();
    if (tabOpen('intercom')) renderIntercomPanel();
    if (!intercomMiniEl?.hidden) paintIntercomMini();
    toast(`${m.guest.name} entrou no backstage`, 'ok');
  });
  sig.on('guest-left', (m) => {
    const g = S.guests.get(m.id);
    if (g) toast(`${g.name} saiu`);
    removeGuest(m.id);
    cameras?.refresh();
    if (tabOpen('intercom')) renderIntercomPanel();
    if (!intercomMiniEl?.hidden) paintIntercomMini();
  });
  sig.on('guest-state', (m) => {
    const g = S.guests.get(m.id);
    if (!g) return;
    const hadScreen = g.state.screenStreamId;
    g.state = m.state || {};
    g.name = g.state.name || g.name;
    if (!hadScreen && g.state.screenStreamId) toast(`${g.name} está compartilhando a tela`);
    resolveGuest(g);
    cameras?.refresh();
    if (tabOpen('intercom')) renderIntercomPanel();
    if (!intercomMiniEl?.hidden) paintIntercomMini();
  });
  sig.on('signal', (m) => {
    if (outputs.handleSignal(m)) return; // página de saída (OBS/vMix)
    if (receivers?.handleSignal(m)) return; // CastLink Receiver
    if (remote?.handleSignal(m)) return; // controle remoto (áudio do PGM)
    const g = S.guests.get(m.from) || addGuest({ id: m.from, name: 'Convidado', state: {} });
    g.peer.handle(m.data);
  });
  sig.on('chat', addChat);
  sig.on('cohost-cmd', runCohostCmd);
  sig.on('remote-cmd', (m) => remote?.run(m));
  sig.on('remote-count', (m) => remote?.onCount(m));
  sig.on('remote-audio', (m) => remote?.onRemoteAudio(m));
  sig.on('remote-view', (m) => remote?.onRemoteView(m));
  setInterval(cohostSync, 250);
  sig.on('error', (m) => {
    toast(m.message, 'err');
    if (m.code === 'replaced') setTimeout(() => (location.href = '/'), 2500);
  });
  sig.connect({ type: 'join', room: studioId, role: 'host', name: S.local.name, state: { callQuality: callQualityId() } });
}

// Retorno: acompanha o fps da mesa (mínimo 30), em 540p e com bitrate moderado.
// O fps nunca cai para 15; se a rede piorar, o bitrate cede antes da fluidez.
function callQualityId() {
  return normalizeCallQuality(S.brand.callQuality);
}

function sendGuestCallQuality(g) {
  if (!g || !sig) return;
  const id = callQualityId();
  // Em "auto" não envia nada para quem nunca recebeu perfil: preserva a chamada
  // exatamente como era antes desta camada existir.
  if (id === 'auto' && !g._hadQualityProfile) return;
  if (id !== 'auto') g._hadQualityProfile = true;
  const send = () => {
    try { sig.send({ type: 'control', to: g.id, action: 'call-quality', data: { profile: id } }); } catch { }
  };
  if (g.peer?.pc?.connectionState === 'connected') send();
  else g.peer?.addEventListener('state', (e) => { if (e.detail === 'connected') send(); }, { once: true });
}

function applyGuestCallQuality(g) {
  if (!g) return;
  const profile = callQualityId();
  const settings = callQualitySettings(profile);
  if (g.videoSender) {
    if (settings) preferCodec(g.videoSender.transceiver, profile);
    const target = guestReturnTarget(g.quality?.quality ?? 3);
    if (target !== g.returnBps || settings) {
      g.returnBps = target;
      if (settings) {
        g.peer.setMaxBitrate(g.videoSender, target, {
          degradationPreference: hostReturnProfile(profile)?.degradation,
          maxFramerate: guestReturnFps(),
        }).catch(() => { });
      } else {
        g.peer.setMaxBitrate(g.videoSender, target).catch(() => { });
      }
    }
  }
  sendGuestCallQuality(g);
}

function setCallQuality(profile) {
  const id = normalizeCallQuality(profile);
  S.brand.callQuality = id;
  saveStudio();
  try { sig?.send({ type: 'state', state: { callQuality: id } }); } catch { }
  for (const g of S.guests.values()) applyGuestCallQuality(g);
  toast(`Perfil da chamada: ${callQualityLabel(id)}. O PGM local não é recodificado.`, 'ok');
}

function guestReturnFps() {
  return Math.max(30, Number(S.system?.presets?.[S.preset]?.fps) || 30);
}
function guestReturnBase() {
  const profile = hostReturnProfile(S.brand.callQuality);
  if (profile) return profile.base;
  return guestReturnFps() >= 50 ? 3_200_000 : 2_200_000;
}
function guestReturnTarget(quality = 3) {
  const n = Number(quality);
  const q = Number.isFinite(n) ? Math.max(0, Math.min(3, n)) : 3;
  const profile = hostReturnProfile(S.brand.callQuality);
  if (profile) {
    const factor = [0.74, 0.84, 0.94, 1][q];
    return Math.max(profile.min, Math.round((profile.base * factor) / 50_000) * 50_000);
  }
  const factor = [0.55, 0.68, 0.82, 1][q]; // ruim → bom
  return Math.round((guestReturnBase() * factor) / 50_000) * 50_000;
}

function addGuest(info) {
  if (S.guests.has(info.id)) return S.guests.get(info.id);
  const g = { id: info.id, name: info.name || 'Convidado', state: info.state || {}, streams: new Map(), cohost: !!info.cohost };
  // câmera remota (celular pelo QR /cam): recebe o IFB com mix-minus (sem a própria voz)
  // e envia apenas imagem/microfone; o host não monta GuestView.
  g.cam = !!g.state.cam;
  g.peer = new Peer({ id: g.id, polite: false, signal: (data) => sig.send({ type: 'signal', to: g.id, data }) });
  // Câmera remota e página de intercom usam o mesmo peer: um retorno de áudio pessoal
  // para o PTT do diretor/IFB, sem criar uma segunda conexão.
  if (g.cam) {
    // Garante m=video no mid=0 antes do áudio do intercom (mid=1) para evitar colisão de
    // header extension (id=1) no grupo BUNDLE quando o celular responde ou renegocia vídeo.
    g.peer.pc.addTransceiver('video', { direction: 'recvonly' });
    // Retorno de IFB com mix-minus: o diretor + programa, sem a própria voz da câmera.
    const track = mixer.addIfbOutput(g.id);
    if (track) {
      g.intercomTrack = track;
      g.intercomSender = g.peer.pc.addTrack(track, new MediaStream([track]));
      mixer.setIfbLevel(S.intercom.ifb ? S.intercom.ifbLevel ?? 0.18 : 0);
    }
  }
  if (!g.cam) {
    g.view = new GuestView(comp, g.id, { fps: guestReturnFps() });
    g.returnBps = guestReturnBase();
    const vt = g.view.track;
    const mm = mixer.addGuestOutput(g.id);
    // Convidados comuns também entram no intercom: o PTT do diretor é somado ao
    // áudio de retorno que eles já recebem (sem criar outra trilha/negociação).
    if (mixer.addIntercomOutput(g.id)) {
      mixer.setIntercomProgram(g.id, false, 0);
      mixer.attachIntercomToGuest(g.id);
    }
    const out = new MediaStream([vt, mm]);
    g.videoSender = g.peer.pc.addTrack(vt, out);
    g.audioSender = g.peer.pc.addTrack(mm, out);
    applyGuestCallQuality(g);
  }
  g.peer.addEventListener('track', (e) => {
    const { track, streams, transceiver } = e.detail;
    const stream = streams[0] || new MediaStream([track]);
    g.streams.set(stream.id, stream);
    if (transceiver && callQualitySettings(callQualityId())) preferCodec(transceiver, callQualityId());
    stream.onremovetrack = () => resolveGuest(g);
    stream.onaddtrack = () => resolveGuest(g);
    track.onunmute = () => resolveGuest(g);
    track.onended = () => resolveGuest(g);
    resolveGuest(g);
  });
  g.peer.addEventListener('state', (e) => {
    if (e.detail === 'connected') {
      S.stuckTries = 0;
      sendGuestCallQuality(g);
      if (!g.videoSender) return; // câmera remota: o host não envia nada para ela
      applyGuestCallQuality(g);
      g.peer.setMaxBitrate(g.audioSender, 128_000);
      try {
        const p = g.videoSender.getParameters();
        if (!p.encodings?.length) p.encodings = [{}];
        p.encodings[0].scaleResolutionDownBy = 1;
        g.videoSender.setParameters(p).catch(() => { });
      } catch { }
    }
  });
  g.peer.addEventListener('stuck', () => {
    if (!S.guests.has(g.id)) return;
    // o convidado só reentra poucas vezes; sem rota (TURN) insistir só faz ele entrar e sair em loop
    S.stuckTries = (S.stuckTries || 0) + 1;
    const n = S.stuckTries;
    if (n > 3) {
      if (n === 4) toast(`Sem rota até ${g.name}. Configure um servidor TURN em Painel → Conexão.`, 'err');
      return;
    }
    toast(`Conexão com ${g.name} instável — reconectando…`, 'err');
    sig.send({ type: 'control', to: g.id, action: 'reconnect' });
    removeGuest(g.id, true);
  });
  g.peer.monitor((q) => {
    g.quality = q;
    const el = document.querySelector(`[data-qdot="${g.id}"]`);
    if (el) {
      const codec = codecLabel(q.codecIn || q.codecOut);
      const res = q.widthIn && q.heightIn ? ` · ${q.widthIn}x${q.heightIn}` : '';
      el.className = `qdot q${q.quality}`;
      el.title = `${Math.round(q.rtt ?? 0)} ms · perda ${q.lossPct.toFixed(1)}% · ↑${Math.round(q.sendKbps)} ↓${Math.round(q.recvKbps)} kbps · ${codec}${res} · ${callQualityLabel(callQualityId())}`;
    }
    // A rede define o bitrate, não o fps: o retorno continua fluido no preset da mesa.
    // Em perfis de qualidade, o sinal do convidado/PGM tem prioridade; o retorno cede primeiro.
    if (g.videoSender) {
      const target = guestReturnTarget(q.quality);
      if (Math.abs(target - (g.returnBps || 0)) >= 50_000) {
        g.returnBps = target;
        const profile = hostReturnProfile(callQualityId());
        if (profile) g.peer.setMaxBitrate(g.videoSender, target, { degradationPreference: profile.degradation, maxFramerate: guestReturnFps() }).catch(() => { });
        else g.peer.setMaxBitrate(g.videoSender, target).catch(() => { });
      }
    }
  });
  S.guests.set(g.id, g);
  resolveGuest(g);
  switcher?.guestReset(g.id);
  switcher?.syncTally();
  return g;
}

function resolveGuest(g) {
  if (S.guests.get(g.id) !== g && S.guests.has(g.id)) return;
  if (g.removed) return;
  const st = g.state || {};
  const camId = `${g.id}:cam`;
  const scrId = `${g.id}:screen`;
  let camStream = null;
  let camFallback = null;
  let scrStream = null;
  const hasLiveVideo = (ms) => ms?.getVideoTracks?.().some((t) => t.readyState === 'live');
  for (const [sid, stream] of g.streams) {
    if (!stream.getTracks().some((t) => t.readyState === 'live')) {
      g.streams.delete(sid);
      continue;
    }
    if (st.screenStreamId && sid === st.screenStreamId) scrStream = stream;
    else if (st.camStreamId && sid === st.camStreamId) camStream = stream;
    else if (hasLiveVideo(stream)) camFallback ||= stream;
    else camFallback ||= stream;
  }
  if (!camStream || (!hasLiveVideo(camStream) && hasLiveVideo(camFallback))) {
    camStream = camFallback || camStream;
  }
  // Alguns navegadores entregam a trilha de vídeo/áudio sem streams[0] ou antes de camStreamId casar.
  const scrTrackIds = new Set(scrStream?.getTracks?.().map((t) => t.id) || []);
  const liveReceivers = (g.peer?.pc?.getReceivers?.() || []).filter((r) => r.track && r.track.readyState === 'live' && !scrTrackIds.has(r.track.id));
  if (!camStream) {
    const rxTracks = liveReceivers.map((r) => r.track);
    if (rxTracks.length) {
      camStream = new MediaStream(rxTracks);
      g.streams.set(camStream.id, camStream);
    }
  } else {
    const liveVid = liveReceivers.find((r) => r.track.kind === 'video')?.track;
    if (liveVid && !hasLiveVideo(camStream)) {
      camStream = new MediaStream([liveVid, ...camStream.getAudioTracks().filter((t) => t.readyState === 'live')]);
      g.streams.set(camStream.id, camStream);
    }
  }
  if (st.intercom === true) {
    // Participantes do /intercom/:id ficam APENAS no painel Intercom (nunca viram fonte de vídeo/PGM).
    if (S.sources.has(camId)) removeSource(camId);
    if (S.sources.has(scrId)) removeSource(scrId);
    const listen = S.intercom?.listen?.[g.id] !== false;
    syncAudio(camId + ':audio', camStream, g.id, camId, listen);
    if (mixer.sources.has(camId + ':audio')) {
      mixer.setRoute(camId + ':audio', { program: false, monitor: listen }, { save: false });
    }
    if (tabOpen('intercom')) renderIntercomPanel();
    paintIntercomMini?.();
    return;
  }
  addVideoSource(camId, camStream, {
    kind: 'camera',
    label: g.name,
    ownerId: g.id,
    camOff: st.camOn === false || !camStream?.getVideoTracks().length,
    micOn: st.micOn !== false,
    remoteCam: !!g.cam,
    remoteScreen: !!st.screen,
  });
  syncAudio(camId + ':audio', camStream, g.id, camId);
  // Câmera remota/app entra sempre nos bastidores. Nunca muda o palco sem ação do operador.
  if (scrStream) {
    addVideoSource(scrId, scrStream, { kind: 'screen', label: `Tela de ${g.name}`, ownerId: g.id });
    syncAudio(scrId + ':audio', scrStream, g.id, scrId);
  } else if (S.sources.has(scrId)) {
    removeSource(scrId);
  }
}

function syncAudio(id, stream, ownerId, stageKey, monitor = true) {
  const t = stream?.getAudioTracks()[0];
  const cur = mixer.sources.get(id);
  if (!t) {
    if (cur) mixer.remove(id);
    return;
  }
  if (cur?.trackId === t.id) return;
  const s = mixer.addStream(id, stream, { ownerId, stageKey, monitor, remote: true });
  if (s) s.trackId = t.id;
  if (tabOpen('audio')) renderAudioPanel();
}

function removeGuest(id, silent) {
  const g = S.guests.get(id);
  if (!g) return;
  g.removed = true;
  g.peer.close();
  g.view?.close();
  mixer.removeGuestOutput(id);
  mixer.removeIntercomOutput(id);
  mixer.removeIfbOutput(id);
  mixer.remove(`${id}:cam:audio`);
  mixer.remove(`${id}:screen:audio`);
  removeSource(`${id}:cam`);
  removeSource(`${id}:screen`);
  S.guests.delete(id);
  if (tabOpen('intercom')) renderIntercomPanel();
  paintIntercomMini?.();
  renderTiles();
  renderControls();
  if (!silent) pushStudioState();
}

async function kickGuest(id) {
  const g = S.guests.get(id);
  if (!g || !(await confirmDialog(`Remover ${g.name} do estúdio?`, { ok: 'Remover', danger: true }))) return;
  if (!S.guests.has(id)) return; // saiu sozinho enquanto o modal estava aberto
  sig.send({ type: 'control', to: id, action: 'kick' });
  removeGuest(id);
}

// =====================================================================
// Painéis laterais
// =====================================================================
function switchTab(tab) {
  if (floatWins?.has(tab)) return floatWins.raise(tab); // painel destacado: só traz a janela para frente
  const grp = TAB_GROUPS.find((g) => g.tabs.some(([id]) => id === tab));
  if (!grp) return;
  S.tab = tab;
  lastTabOf[grp.id] = tab;
  $$('.grp').forEach((g) => {
    const on = g.dataset.group === grp.id;
    g.classList.toggle('active', on);
    g.setAttribute('aria-current', on ? 'true' : 'false');
  });
  const curTabEl = $('#side-cur-tab');
  if (curTabEl) {
    const tabTuple = grp.tabs.find(([id]) => id === tab);
    curTabEl.textContent = tabTuple?.[1] || grp.label;
  }
  $$('.sq-pill[data-goto-tab]').forEach((b) => b.classList.toggle('active', b.dataset.gotoTab === tab));
  // o Pad é uma pílula sem data-goto-tab (abre o Pad por handler); acende quando a aba Trilha & Pad está ativa
  $('#sq-open-pad')?.classList.toggle('active', tab === 'music');
  // sub-abas só do grupo atual; grupo de um item só não mostra a segunda linha
  $$('.subtabs .tab').forEach((t) => {
    t.hidden = t.dataset.group !== grp.id;
    const on = t.dataset.tab === tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-current', on ? 'true' : 'false');
  });
  // sub-abas sempre visíveis: mesmo grupo de aba única mostra seu rótulo (confirmação de onde você está)
  // e o ritmo vertical fica uniforme entre as seções (antes o conteúdo "subia" quando o grupo tinha 1 aba)
  $('.subtabs')?.removeAttribute('hidden');
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tab));
  // proteção extra: o painel WhatsApp nunca deve ficar ativo dentro de Mídia/Banners/etc.
  const wpPanel = $('#panel-whatsapp');
  if (wpPanel) wpPanel.classList.toggle('active', tab === 'whatsapp' || !!floatWins?.has?.('whatsapp'));
  if (tab === 'chat') {
    S.unread = 0;
    updateUnread();
  }
  renderTabContent(tab);
  markFloating();
}

// abas abertas (na lateral ou destacadas) precisam continuar atualizando
function tabOpen(t) {
  return S.tab === t || !!floatWins?.has(t);
}
function renderTabContent(tab) {
  ({ replay: renderReplayPanel, journal: () => journal.render(), sports: () => sports.render(), ar: () => castArPanel?.render(), widgets: () => widgets.render(), raffle: () => raffle.render($('#panel-raffle')), messages: () => messages.render(), whatsapp: () => whatsapp?.renderPanel(), brand: renderBrandPanel, pip: renderPipPanel, banners: renderBannersPanel, chat: renderChatPanel, social: () => social.render($('#panel-social')), media: renderMediaPanel, playout: renderPlayoutPanel, audio: renderAudioPanel, music: renderMusicPanel, captions: () => captions?.render(), models: () => captions?.renderModels($('#panel-models')), director: () => (autoVoice?.mountPanel(), autoVoice?.paint(), remote?.mountPanel()), scenes: () => productionScenes?.render(), output: renderOutputPanel, display: renderDisplayPanel, devices: renderDevicesPanel, plugins: () => plugins?.render(), outputs: () => outputs.open(), receiver: () => receivers?.open(), ndi: renderNdiPanel, asio: () => asio?.render(), multirec: () => multiRec?.render?.(), intercom: renderIntercomPanel })[tab]?.();
}

// marca nas abas da lateral quais estão destacadas e cuida do botão ⧉
// ---------- Aba Replay: replay instantâneo dentro do estúdio ----------
// Funciona SEM a janela do console: buffer, gatilhos, TAKE e AO VIVO usam o motor do estúdio direto.
let replayTabTimer = null;
let replayTabLastClip = null;
let replayTabLastSeconds = 10;
let replayTabSpeed = 0.5;
try { replayTabSpeed = Number(localStorage.getItem('castdeck.replay.tabSpeed')) || 0.5; } catch { }

function replayOpenConsole() {
  const fn = window.__castdeck?.openReplayConsole;
  if (typeof fn === 'function') fn();
  else toast('Console de Replay indisponível neste dispositivo.');
}

function replayTabEnsureBuffer(seconds) {
  const eng = replayEngine;
  if (!eng) {
    toast('Replay indisponível neste dispositivo.');
    return false;
  }
  if (!eng.isBufferActive?.()) {
    eng.startBuffer?.();
    toast('Buffer ligado — aguarde ' + seconds + ' s e toque de novo.');
    setTimeout(renderReplayPanel, 400);
    return false;
  }
  return true;
}

async function replayTabTrigger(seconds) {
  const eng = replayEngine;
  if (!replayTabEnsureBuffer(seconds)) return;
  const clip = await eng.createClip(seconds);
  if (!clip) {
    toast('Ainda não há ' + seconds + ' s no buffer — aguarde mais um pouco.');
    return;
  }
  replayTabLastClip = clip;
  replayTabLastSeconds = seconds;
  const ok = eng.playoutReplay({ url: clip.url, speed: replayTabSpeed, currentTime: 0, audioRoute: 'pgm', audioVolume: 1 });
  if (!ok) toast('Não foi possível colocar o lance no ar.');
  setTimeout(renderReplayPanel, 700);
}

async function replayTabSave() {
  const eng = replayEngine;
  if (!replayTabEnsureBuffer(5)) return;
  const clip = replayTabLastClip || (await eng.createClip(replayTabLastSeconds || 10));
  if (!clip) {
    toast('Nada para salvar ainda — gere um lance primeiro.');
    return;
  }
  const meta = await eng.saveClipToDisk(clip, { title: 'Lance (aba Replay)', tag: 'LANCE', speed: replayTabSpeed, markIn: 0 });
  if (meta) {
    toast('Lance salvo em disco.');
    renderReplayPanel();
  } else {
    toast('Falha ao salvar o lance.');
  }
}

async function replayTabTake() {
  const eng = replayEngine;
  if (!replayTabEnsureBuffer(5)) return;
  const clip = replayTabLastClip || (await eng.createClip(10));
  if (!clip) {
    toast('Gere um lance com um gatilho primeiro.');
    return;
  }
  replayTabLastClip = clip;
  eng.playoutReplay({ url: clip.url, speed: replayTabSpeed, currentTime: 0, audioRoute: 'pgm', audioVolume: 1 });
  setTimeout(renderReplayPanel, 700);
}

function replayTabLive() {
  replayEngine?.stopPlayout?.();
  setTimeout(renderReplayPanel, 400);
}

function replayTabSetSpeed(v) {
  replayTabSpeed = Math.max(0.05, Math.min(2, Number(v) || 0.5));
  try { localStorage.setItem('castdeck.replay.tabSpeed', String(replayTabSpeed)); } catch { }
  if (replayEngine?.isPlayoutOnAir?.()) replayEngine.setPlayoutSpeed?.(replayTabSpeed);
  renderReplayPanel();
}

async function loadReplayTabClips(p) {
  const el = $('#rp-tab-last', p);
  if (!el) return;
  try {
    const list = await (await fetch('/api/replay/clips', { cache: 'no-store' })).json();
    const items = (Array.isArray(list) ? list : []).slice(0, 5);
    if (!items.length) {
      el.innerHTML = '<span class="hint">Nenhum lance salvo ainda. Use os gatilhos ou o botão Salvar lance.</span>';
      return;
    }
    el.innerHTML = items.map((c) => '<div class="rp-tab-clip"><b>' + esc(c.title || 'Lance') + '</b><span>' + (Number(c.duration) || 0).toFixed(1) + 's · ' + Math.round((Number(c.speed) || 0.5) * 100) + '%</span></div>').join('');
  } catch {
    el.innerHTML = '<span class="hint">Não foi possível ler a lista de lances.</span>';
  }
}

function renderReplayPanel() {
  const p = $('#panel-replay');
  if (!p) return;
  if (!replayEngine) {
    p.innerHTML = '<h3 style="margin:0 0 6px">Replay instantâneo</h3><p class="hint">O Replay &amp; VAR é exclusivo do app desktop.</p>';
    return;
  }
  const st = replayEngine?.getStats?.() || {};
  const active = !!st.active;
  const onAir = !!replayEngine?.isPlayoutOnAir?.();
  const dur = Number(st.duration) || 0;
  const max = Number(st.maxDuration) || 45;
  const pct = Math.max(0, Math.min(100, Math.round((dur / Math.max(1, max)) * 100)));
  const lastTxt = replayTabLastClip ? (Number(replayTabLastClip.duration) || 0).toFixed(1) + 's · ' + Math.round(replayTabSpeed * 100) + '%' : 'nenhum';
  p.innerHTML = [
    '<h3 style="display:flex;align-items:center;gap:8px;margin:0 0 4px"><span class="rp-tab-ico">' + icons.play + '</span><span>Replay instantâneo</span></h3>',
    '<p class="hint" style="margin:0 0 12px">O buffer grava o programa em segundo plano. Os gatilhos criam o lance e mandam direto ao PGM — funciona sem abrir o console.</p>',
    '<div class="rp-tab-card">',
    '  <div class="rp-tab-row"><span class="rp-dot ' + (active ? 'on' : '') + '"></span><b>' + (active ? 'Buffer ativo' : 'Buffer parado') + '</b><span class="rp-ms" id="rp-tab-buffer">' + dur.toFixed(1) + ' s / ' + max + ' s</span><span class="rp-bar"><i style="width:' + pct + '%"></i></span></div>',
    '  <div class="rp-tab-actions"><button class="btn ' + (active ? '' : 'primary') + '" id="rp-tab-toggle">' + (active ? 'Parar buffer' : 'Ligar buffer') + '</button><button class="btn sm" id="rp-tab-open">Abrir console</button></div>',
    '</div>',
    '<div class="rp-tab-card">',
    '  <div class="rp-tab-row" style="margin-bottom:8px"><b style="font-size:11px">NO AR</b><span id="rp-tab-air" class="rp-tab-air ' + (onAir ? 'on' : '') + '">' + (onAir ? 'PGM · REPLAY' : 'FORA DO AR') + '</span><span class="rp-ms" style="margin-left:auto;font-size:10px">último: ' + lastTxt + '</span></div>',
    '  <div class="rp-tab-title">Gatilhos — últimos N segundos no PGM</div>',
    '  <div class="rp-tab-grid">' + [5, 10, 15, 30].map((s) => '<button class="btn" data-rp-replay="' + s + '"' + (active ? '' : ' disabled') + '>' + s + 's</button>').join('') + '</div>',
    '  <div class="rp-tab-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-top:8px"><button class="btn" id="rp-tab-save">Salvar lance</button><button class="btn" id="rp-tab-take">TAKE</button><button class="btn" id="rp-tab-live">AO VIVO</button></div>',
    '  <div class="rp-tab-title" style="margin-top:10px">Velocidade</div>',
    '  <div class="rp-tab-grid" style="grid-template-columns:repeat(4,minmax(0,1fr))">' + [25, 50, 75, 100].map((v) => '<button class="btn sm ' + (Math.abs(replayTabSpeed - v / 100) < 0.01 ? 'primary' : '') + '" data-rp-speed="' + v / 100 + '">' + v + '%</button>').join('') + '</div>',
    '</div>',
    '<div class="rp-tab-card"><div class="rp-tab-title">Últimos lances salvos</div><div id="rp-tab-last" class="rp-tab-last">Carregando…</div></div>',
  ].join('');
  $('#rp-tab-toggle', p)?.addEventListener('click', () => {
    if (replayEngine?.isBufferActive?.()) replayEngine.stopBuffer?.();
    else replayEngine.startBuffer?.();
    setTimeout(renderReplayPanel, 400);
  });
  $('#rp-tab-open', p)?.addEventListener('click', replayOpenConsole);
  p.querySelectorAll('[data-rp-replay]').forEach((b) => b.addEventListener('click', () => replayTabTrigger(Number(b.dataset.rpReplay) || 10)));
  $('#rp-tab-save', p)?.addEventListener('click', replayTabSave);
  $('#rp-tab-take', p)?.addEventListener('click', replayTabTake);
  $('#rp-tab-live', p)?.addEventListener('click', replayTabLive);
  p.querySelectorAll('[data-rp-speed]').forEach((b) => b.addEventListener('click', () => replayTabSetSpeed(Number(b.dataset.rpSpeed) || 0.5)));
  loadReplayTabClips(p);
  clearInterval(replayTabTimer);
  replayTabTimer = setInterval(() => {
    if (!tabOpen('replay')) {
      clearInterval(replayTabTimer);
      replayTabTimer = null;
      return;
    }
    const s = replayEngine?.getStats?.() || {};
    const el = $('#rp-tab-buffer', p);
    if (el) el.textContent = (Number(s.duration) || 0).toFixed(1) + ' s / ' + (Number(s.maxDuration) || 45) + ' s';
    p.querySelector('.rp-dot')?.classList.toggle('on', !!s.active);
    const btn = $('#rp-tab-toggle', p);
    if (btn) btn.textContent = s.active ? 'Parar buffer' : 'Ligar buffer';
    p.querySelectorAll('[data-rp-replay]').forEach((b) => (b.disabled = !s.active));
    const air = $('#rp-tab-air', p);
    const nowAir = !!replayEngine?.isPlayoutOnAir?.();
    if (air) {
      air.textContent = nowAir ? 'PGM · REPLAY' : 'FORA DO AR';
      air.classList.toggle('on', nowAir);
    }
  }, 1000);
}

function markFloating() {
  $$('.subtabs .tab').forEach((b) => b.classList.toggle('floating', !!floatWins?.has(b.dataset.tab)));
  const d = $('#btn-detach');
  if (d) d.setAttribute('aria-pressed', String(!!floatWins?.has(S.tab)));
}
function detachCurrent(tab = S.tab) {
  if (!floatWins) return;
  if (!floatWins.open(tab)) return;
  const grp = TAB_GROUPS.find((g) => g.tabs.some(([id]) => id === tab));
  const next = grp?.tabs.find(([id]) => !floatWins.has(id))?.[0] || TAB_GROUPS.flatMap((g) => g.tabs).find(([id]) => !floatWins.has(id))?.[0];
  if (next) switchTab(next);
  else markFloating();
}

// ---------- Salvamento do estúdio (marca, GCs, widgets, times...) ----------
// Uma gravação por vez (nunca chegam fora de ordem), nova tentativa automática se falhar, detecção de
// outra janela salvando o mesmo estúdio (revisão/409) e gravação imediata ao esconder/fechar a página.
const saver = { timer: 0, running: null, dirty: false, rev: null, fails: 0, conflict: false, state: 'saved' };
const studioBody = () => {
  const spl = window.__castdeck?.scenePlaylists;
  const scenePlaylists = (spl && window.__castdeck?._plRestored)
    ? spl.serialize()
    : (Array.isArray(S.brand.scenePlaylists) ? S.brand.scenePlaylists : []);
  S.brand.scenePlaylists = scenePlaylists;
  const mediaPlaylist = {
    loop: !!S.playlist?.loop,
    follow: S.playlist?.follow !== false,
    endAction: S.playlist?.endAction || 'pause',
    itemLoops: Array.isArray(S.playlist?.itemLoops) ? [...S.playlist.itemLoops] : [],
    marks: S.playlist?.marks && typeof S.playlist.marks === 'object' ? { ...S.playlist.marks } : {},
    order: Array.isArray(S.playlist?.order) ? [...S.playlist.order] : [],
  };
  S.brand.mediaPlaylist = mediaPlaylist;
  return {
    brand: { ...S.brand, layout: S.layout, preset: S.preset, encoder: S.encoder, bitrate: S.bitrate, audioBitrate: S.audioBitrate, rateControl: S.rateControl, scenePlaylists, mediaPlaylist },
    banners: S.banners,
    gcTemplates: S.gcTemplates || [],
    gcPacks: S.gcPacks || [],
  };
};
function setSaveState(state, msg = '') {
  saver.state = state;
  const el = $('#save-state');
  if (!el) return;
  el.dataset.state = state;
  el.textContent = { saved: 'Salvo', pending: 'Salvando…', error: 'Não salvo — tentando de novo', conflict: 'Alterado em outra janela' }[state] || '';
  el.title = msg || (state === 'saved' ? 'Todas as alterações foram salvas' : state === 'conflict' ? 'Clique para resolver' : '');
}
function saveStudio() {
  renderGcBar();
  saver.dirty = true;
  if (saver.conflict) return;
  setSaveState('pending');
  clearTimeout(saver.timer);
  saver.timer = setTimeout(flushStudio, 400);
}
async function flushStudio(force = false) {
  clearTimeout(saver.timer);
  if (saver.running) return saver.running; // a gravação em andamento faz mais uma passada se houver mudanças
  if (!saver.dirty || (saver.conflict && !force)) return;
  saver.running = (async () => {
    while (saver.dirty && (!saver.conflict || force)) {
      saver.dirty = false;
      const body = studioBody();
      if (saver.rev !== null) body.baseRev = saver.rev;
      if (force) body.force = true;
      try {
        const r = await api(`/studios/${studioId}`, { method: 'PUT', body });
        if (typeof r?.rev === 'number') saver.rev = r.rev;
        saver.fails = 0;
        saver.conflict = false;
        force = false;
      } catch (e) {
        saver.dirty = true;
        if (e.status === 409) {
          saver.conflict = true;
          setSaveState('conflict', e.message);
          resolveConflict();
          break;
        }
        saver.fails++;
        setSaveState('error', e.message);
        if (saver.fails === 3) toast('Não foi possível salvar o estúdio (' + e.message + '). Vou continuar tentando.', 'err');
        await new Promise((r) => setTimeout(r, Math.min(15000, 800 * 2 ** saver.fails)));
      }
    }
  })();
  try {
    await saver.running;
  } finally {
    saver.running = null;
  }
  if (!saver.conflict) setSaveState(saver.dirty ? 'pending' : 'saved');
  if (saver.dirty && !saver.conflict) saver.timer = setTimeout(flushStudio, 400);
}
let conflictOpen = false;
async function resolveConflict() {
  if (conflictOpen) return;
  conflictOpen = true;
  const keep = await modal(
    `<h3>Estúdio alterado em outra janela</h3>
     <p class="sub">Outra janela ou aba salvou este estúdio depois que você o abriu. Para não perder nada, escolha qual versão fica valendo.</p>
     <div class="modal-actions"><button class="btn" id="cf-reload">Recarregar a versão salva</button><button class="btn primary" id="cf-keep">Manter as alterações desta janela</button></div>`,
    {
      onMount(m, close) {
        $('#cf-reload', m).onclick = () => close('reload');
        $('#cf-keep', m).onclick = () => close('keep');
      },
    },
  );
  conflictOpen = false;
  if (keep === 'reload') {
    saver.dirty = false;
    location.reload();
  } else if (keep === 'keep') {
    saver.dirty = true;
    await flushStudio(true);
    toast('Alterações desta janela salvas', 'ok');
  } else setSaveState('conflict');
}
// clique no indicador: resolve o conflito ou tenta salvar de novo agora
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('#save-state')) return;
  if (saver.state === 'conflict') resolveConflict();
  else if (saver.state === 'error' && !saver.running) flushStudio();
});
// esconder a aba/minimizar: grava já; fechar: tenta gravar e avisa se ainda houver algo pendente
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saver.dirty && flushStudio());
window.addEventListener('pagehide', () => {
  if (!saver.dirty || saver.conflict) return;
  const body = studioBody();
  if (saver.rev !== null) body.baseRev = saver.rev;
  const json = JSON.stringify(body);
  // keepalive só aceita corpos pequenos (~64 KB); acima disso o beforeunload avisa o usuário
  if (json.length < 60000) fetch(`/api/studios/${studioId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: json, keepalive: true }).catch(() => { });
});
window.addEventListener('beforeunload', (e) => {
  if ((saver.dirty || saver.running) && !saver.conflict) {
    flushStudio();
    e.preventDefault();
    e.returnValue = '';
  }
});

function setBrand(patch) {
  const bgChanged = !!patch && Object.prototype.hasOwnProperty.call(patch, 'background');
  Object.assign(S.brand, patch);
  if (bgChanged) {
    const bgVideoId = S.brand.background?.type === 'video' ? S.brand.background.value : '';
    if (bgVideoId) {
      if (S.stage.includes(bgVideoId)) setStage(S.stage.filter((id) => id !== bgVideoId));
      // O player da biblioteca não deve continuar rodando escondido: quem toca é o vídeo dedicado do fundo.
      const s = S.sources.get(bgVideoId);
      if (s?.kind === 'media') {
        try { s.el.pause(); } catch { }
        if (deckSel === bgVideoId) deckSel = null;
      }
    }
    normalizeQueue();
    renderTiles();
    switcher?.refresh?.();
    if (tabOpen('media')) renderMediaPanel();
    if (tabOpen('playout')) renderPlayoutPanel();
  }
  comp.setBrand(S.brand);
  if ('background' in patch) { comp?._nestedCache?.clear?.(); productionScenes?.syncActive?.(); productionScenes?.render?.(); syncSceneTile(); }
  saveStudio();
  if ('showNames' in patch || 'showMediaNames' in patch) renderControls();
  if ('autoPlayMedia' in patch) renderAutoPlayBtn();
}

function renderAutoPlayBtn() {
  window.__castdeck?.scenePlaylists?.syncAutoplayUi?.();
  const btn = $('#btn-autoplay');
  if (!btn) return;
  const on = autoPlayMediaEnabled();
  btn.classList.toggle('on', on);
  btn.classList.toggle('off', !on);
  btn.setAttribute('aria-pressed', String(on));
  const msg = on
    ? 'Auto play ligado: ao entrar no PGM ou no palco, o vídeo começa a tocar (um vídeo por vez).'
    : 'Auto play desligado: entrar no PGM ou no palco não inicia o vídeo; use Tocar manualmente.';
  btn.title = msg;
  btn.setAttribute('aria-label', msg);
  const state = btn.querySelector('.auto-state');
  if (state) state.textContent = on ? 'ON' : 'OFF';
}

function readImage(file, maxSide, type = 'image/png', quality = 0.88) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      // SVG sem width/height retorna 0: usa um tamanho base
      const iw = img.naturalWidth || img.width || 512;
      const ih = img.naturalHeight || img.height || 512;
      if (!iw || !ih) {
        URL.revokeObjectURL(url);
        reject(new Error('imagem sem dimensões válidas'));
        return;
      }
      const limit = Number(maxSide) > 0 ? Number(maxSide) : 1920;
      const sc = Math.min(1, limit / Math.max(iw, ih));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(iw * sc));
      c.height = Math.max(1, Math.round(ih * sc));
      const x = c.getContext('2d');
      if (type === 'image/jpeg') {
        x.fillStyle = '#000';
        x.fillRect(0, 0, c.width, c.height);
      }
      x.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let out = '';
      try { out = c.toDataURL(type, quality); } catch (e) {
        reject(e);
        return;
      }
      if (!out || out === 'data:,') {
        reject(new Error('não foi possível converter a imagem'));
        return;
      }
      resolve(out);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('formato de imagem não suportado'));
    };
    img.src = url;
  });
}

// Fundo: GIF animado precisa manter os quadros. Ele vira asset no servidor (não cabe no JSON do estúdio);
// imagens estáticas continuam sendo reduzidas/comprimidas como antes.
async function readBackground(file, maxSide = 1920) {
  const gif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
  if (!gif) {
    // Fundo não precisa dos 4K originais: 1600 px já cobre 1080p com folga.
    // Se a foto for muito detalhada, reduz mais para caber no JSON do estúdio.
    const limit = Math.min(Number(maxSide) || 1920, 1600);
    let data = await readImage(file, limit, 'image/jpeg', 0.84);
    if (data.length > 900_000) data = await readImage(file, 1280, 'image/jpeg', 0.78);
    if (data.length > 1_200_000) data = await readImage(file, 1024, 'image/jpeg', 0.72);
    return data;
  }
  if (file.size > 25 * 1024 * 1024) throw new Error('GIF maior que 25 MB');
  const r = await fetch(`/api/dsk/assets?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/gif' },
    body: file,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.url) throw new Error(data.error || 'não foi possível enviar o GIF');
  return data.url;
}

// Cartela Seguro: envia PNG/JPEG/WebP/GIF como asset no servidor para manter transparência e evitar exceder 2 MB no JSON do estúdio.
async function readSafeImage(file) {
  if (!file) return null;
  if (file.size > 25 * 1024 * 1024) throw new Error('Arquivo maior que 25 MB');
  const name = file.name || 'seguro.png';
  const rawType = String(file.type || '').toLowerCase();
  const mime = /^image\/(png|jpeg|webp|gif)$/.test(rawType)
    ? rawType
    : /\.png$/i.test(name) ? 'image/png'
      : /\.webp$/i.test(name) ? 'image/webp'
        : /\.gif$/i.test(name) ? 'image/gif'
          : /\.jpe?g$/i.test(name) ? 'image/jpeg'
            : null;
  if (mime) {
    try {
      const r = await fetch(`/api/dsk/assets?name=${encodeURIComponent(name)}`, {
        method: 'POST',
        headers: { 'Content-Type': mime },
        body: file,
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.url) return data.url;
    } catch { }
  }
  const outType = /png|webp|svg/i.test(rawType) || /\.(png|webp|svg)$/i.test(name) ? 'image/png' : 'image/jpeg';
  return readImage(file, 1920, outType);
}

// O input precisa estar no DOM: inputs soltos podem ser coletados pelo navegador antes do evento 'change'.
function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = h(`<input type="file" accept="${accept}" style="position:fixed;left:-9999px;opacity:0" tabindex="-1">`);
    const done = (f) => {
      inp.remove();
      resolve(f);
    };
    inp.onchange = () => done(inp.files[0] || null);
    inp.addEventListener('cancel', () => done(null));
    document.body.append(inp);
    inp.click();
  });
}

// Envia uma imagem (pelo seletor ou arrastada): valida, converte, mostra progresso e erros.
async function uploadImage(file, spec, apply) {
  const { maxSide, type, label } = spec;
  if (!file) return;
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(file.name)) return toast(`${label}: escolha um arquivo de imagem`, 'err');
  if (file.size > 40 * 1024 * 1024) return toast(`${label}: arquivo muito grande (máx. 40 MB)`, 'err');
  toast(`Enviando ${label.toLowerCase()}…`);
  try {
    const data = spec.read ? await spec.read(file, spec.maxSide) : await readImage(file, spec.maxSide, spec.type);
    spec.apply(data);
    toast(`${label} atualizado`, 'ok');
  } catch (e) {
    toast(`${label}: ${e.message}`, 'err');
  }
  renderBrandPanel();
}

function renderBrandPanel() {
  const b = S.brand;
  const bgs = [...BUILTIN_BG, ...(b.customBackgrounds || []).map((v) => ({ type: 'image', value: v, custom: true }))];
  const isBg = (x) => b.background?.type === x.type && b.background?.value === x.value;
  const bgVideoId = b.background?.type === 'video' ? b.background.value : '';
  const bgVideos = [...S.sources.values()].filter((s) => s.kind === 'media' && !s.isPlaylist && !s.camOff);
  const ovs = [...(Array.isArray(b.overlays) ? b.overlays : [])];
  if (b.overlay && !ovs.includes(b.overlay)) ovs.unshift(b.overlay);
  const bgStyle = (x) =>
    x.type === 'image' ? `background-image:url('${x.value}')` : x.type === 'color' ? `background:${x.value}` : `background:linear-gradient(135deg, ${b.color}, #0b0b12)`;
  const p = $('#panel-brand');
  p.innerHTML = `
    <h4>Cor do tema</h4>
    <div class="swatches">
      ${COLORS.map((c) => `<button class="swatch ${b.color === c ? 'active' : ''}" data-color="${c}" style="background:${c}" title="Cor do tema ${c}" aria-label="Cor do tema ${c}" aria-pressed="${b.color === c}"></button>`).join('')}
      <input type="color" id="b-color" value="${b.color}" title="Cor personalizada do tema" aria-label="Cor personalizada do tema" style="width:30px;height:30px;border:none;background:none;padding:0;cursor:pointer">
    </div>
    <h4>Fundo</h4>
    <div class="thumbs">
      ${bgs.map((x, i) => `<div class="thumb ${isBg(x) ? 'active' : ''}" data-bg="${i}" style="${bgStyle(x)}">${x.custom ? `<button class="x" data-delbg="${i}">✕</button>` : ''}</div>`).join('')}
      <div class="thumb add" id="b-addbg">${icons.plus}</div>
    </div>
    <p class="hint" style="margin:-2px 0 10px">Fundo aceita PNG, JPEG, WebP ou GIF animado. O GIF mantém a animação no palco.</p>
    <h4>Vídeo de fundo</h4>
    <div class="row bgvideo-row">
      <select class="input grow" id="b-bgvideo" title="Vídeo mudo em loop atrás da cena">
        <option value="">Nenhum — usar imagem/cor</option>
        ${bgVideos.map((s) => `<option value="${esc(s.id)}" ${bgVideoId === s.id ? 'selected' : ''}>${esc(s.label || s.id)}</option>`).join('')}
      </select>
      <button class="btn sm" id="b-bgvideo-add">${icons.film} Enviar vídeo</button>
      ${bgVideoId ? `<button class="btn sm danger icon" id="b-bgvideo-del" title="Remover vídeo de fundo e apagar o arquivo">${icons.trash}</button>` : ''}
    </div>
    <p class="hint" style="margin:-4px 0 10px">O vídeo de fundo fica mudo e em loop atrás da cena, independente do Playout e das miniaturas.</p>
    <h4>Logo</h4>
    <div class="row dropzone" data-drop="logo">
      ${b.logo ? `<img src="${b.logo}" style="height:40px;max-width:120px;object-fit:contain;background:var(--bg-2);border-radius:8px;padding:4px">` : '<span class="hint grow">Arraste uma imagem aqui ou clique em Enviar</span>'}
      <div class="grow"></div>
      <button class="btn sm" id="b-logo">${b.logo ? 'Trocar' : 'Enviar logo'}</button>
      ${b.logo ? '<button class="btn sm danger icon" id="b-logo-del">' + icons.trash + '</button>' : ''}
    </div>
    ${b.logo ? `<div class="seg" id="b-logopos" style="margin-top:10px">${[['tl', '↖ Cima esq.'], ['tr', 'Cima dir. ↗'], ['bl', '↙ Baixo esq.'], ['br', 'Baixo dir. ↘']].map(([v, l]) => `<button data-v="${v}" class="${(b.logoPos || 'tr') === v ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div class="mixer-row"><span class="nm">Tamanho</span><input type="range" id="b-logosize" min="5" max="35" value="${b.logoSize || 11}"></div>` : ''}
    <h4>Overlays (PNG/WebP 16:9 transparente)</h4>
    <div class="overlay-list">
      ${ovs.map((src, i) => `<div class="overlay-item"><img src="${src}" alt="Overlay ${i + 1}" style="height:44px;aspect-ratio:16/9;object-fit:cover;background:var(--bg-2);border-radius:6px"><span>${i + 1}</span><button class="btn sm danger icon" data-ov-del="${i}" title="Remover este overlay">${icons.trash}</button></div>`).join('') || ''}
    </div>
    <div class="row dropzone" data-drop="overlay">
      <span class="hint grow">${ovs.length ? 'Arraste mais um PNG/WebP transparente ou use o botão' : 'Arraste um PNG/WebP transparente aqui'}</span>
      <button class="btn sm" id="b-ov">＋ Adicionar overlay</button>
    </div>
    <p class="hint" style="margin:8px 0 0">Dá para empilhar vários overlays; a ordem da lista é a ordem de desenho.</p>
    <h4>Cartela Seguro (emergência / pausa)</h4>
    <div class="row dropzone" data-drop="safe">
      ${b.safe?.image ? `<img src="${esc(b.safe.image)}" alt="Cartela Seguro" style="height:44px;aspect-ratio:16/9;object-fit:contain;background:var(--bg-0);border-radius:6px;border:1px solid var(--line)">` : '<span class="hint grow">Arraste um PNG/imagem aqui ou personalize textos e cores</span>'}
      <div class="grow"></div>
      <button class="btn sm" id="b-safe-upload">${icons.film} ${b.safe?.image ? 'Trocar PNG' : 'Enviar PNG'}</button>
      <button class="btn sm primary" id="b-safe-cfg">⚙ Personalizar</button>
      ${b.safe?.image ? `<button class="btn sm danger icon" id="b-safe-del" title="Remover imagem da cartela Seguro">${icons.trash}</button>` : ''}
    </div>
    <p class="hint" style="margin:14px 0 0">Nomes na tela, espaçamento e cantos dos vídeos ficam na aba <b>Exibição</b>, ao lado.</p>
  `;
  $$('[data-color]', p).forEach((el) => (el.onclick = () => (setBrand({ color: el.dataset.color }), renderBrandPanel())));
  $('#b-color', p).onchange = (e) => (setBrand({ color: e.target.value }), renderBrandPanel());
  $$('[data-bg]', p).forEach(
    (el) =>
    (el.onclick = (e) => {
      if (e.target.closest('.x')) return;
      const x = bgs[+el.dataset.bg];
      setBrand({ background: { type: x.type, value: x.value } });
      renderBrandPanel();
    }),
  );
  $$('[data-delbg]', p).forEach(
    (el) =>
    (el.onclick = () => {
      const x = bgs[+el.dataset.delbg];
      if (!x?.custom) return;
      const patch = { customBackgrounds: (b.customBackgrounds || []).filter((v) => v !== x.value) };
      if (S.brand.background?.type === 'image' && S.brand.background.value === x.value) {
        patch.background = { type: 'gradient', value: '' };
      }
      setBrand(patch);
      if (/^\/api\/dsk\/assets\//.test(x.value)) fetch(x.value, { method: 'DELETE' }).catch(() => { });
      renderBrandPanel();
    }),
  );
  $('#b-bgvideo', p)?.addEventListener('change', (e) => {
    const id = e.target.value;
    setBrand({ background: id ? { type: 'video', value: id } : { type: 'gradient', value: '' } });
    renderBrandPanel();
  });
  $('#b-bgvideo-add', p)?.addEventListener('click', async () => {
    const f = await pickFile('video/*');
    if (!f) return;
    const s = addMediaFile(f, { silent: true });
    if (!s) return;
    setBrand({ background: { type: 'video', value: s.id } });
    extras?.save?.(true);
    if (tabOpen('brand')) renderBrandPanel();
    toast('Vídeo de fundo em loop e mudo', 'ok');
  });
  $('#b-bgvideo-del', p)?.addEventListener('click', () => {
    const id = bgVideoId;
    setBrand({ background: { type: 'gradient', value: '' } });
    if (id && S.sources.has(id)) removeSource(id);
    extras?.save?.(true);
    renderBrandPanel();
  });
  const UP = {
    bg: {
      maxSide: 1920,
      type: 'image/jpeg',
      label: 'Fundo',
      read: readBackground,
      apply: (d) => {
        if (!d || d === 'data:,') return toast('Fundo: não foi possível converter a imagem.', 'err');
        let list = [...(S.brand.customBackgrounds || []), d].slice(-6);
        // O estúdio inteiro cabe em 2 MB no servidor; mantém os fundos recentes
        // dentro de um orçamento seguro em vez de falhar o salvamento inteiro.
        const budget = 1_250_000;
        let total = list.reduce((n, x) => n + String(x).length, 0);
        while (list.length > 1 && total > budget) total -= String(list.shift()).length;
        setBrand({ customBackgrounds: list, background: { type: 'image', value: d } });
      },
    },
    logo: { maxSide: 600, type: 'image/png', label: 'Logo', apply: (d) => setBrand({ logo: d }) },
    overlay: {
      maxSide: 1600,
      type: 'image/webp',
      label: 'Overlay',
      apply: (d) => {
        const list = [...(Array.isArray(S.brand.overlays) ? S.brand.overlays : [])];
        if (S.brand.overlay && !list.includes(S.brand.overlay)) list.unshift(S.brand.overlay);
        if (list.includes(d)) return;
        if (list.length >= 6) return toast('Máximo de 6 overlays por estúdio.', 'err');
        const total = list.reduce((n, s) => n + String(s).length, 0) + d.length;
        if (total > 1_700_000) return toast('Overlays grandes demais juntos; use imagens mais leves.', 'err');
        list.push(d);
        setBrand({ overlays: list, overlay: null });
      },
    },
    safe: {
      maxSide: 1920,
      type: 'image/png',
      label: 'Cartela Seguro',
      read: readSafeImage,
      apply: (url) => {
        const prev = S.brand.safe?.image;
        const cur = S.brand.safe || {};
        setBrand({ safe: { ...cur, image: url, fit: cur.fit || 'contain' } });
        if (prev && prev !== url && /^\/api\/dsk\/assets\//.test(prev)) {
          fetch(prev, { method: 'DELETE' }).catch(() => { });
        }
      },
    },
  };
  const pickAndUpload = async (k) => uploadImage(await pickFile('image/*'), UP[k], UP[k].apply);
  $('#b-addbg', p).onclick = () => pickAndUpload('bg');
  $('#b-logo', p).onclick = () => pickAndUpload('logo');
  $('#b-ov', p).onclick = () => pickAndUpload('overlay');
  $('#b-safe-upload', p)?.addEventListener('click', () => pickAndUpload('safe'));
  $('#b-safe-cfg', p)?.addEventListener('click', () => $('#btn-safe-cfg')?.click());
  $('#b-safe-del', p)?.addEventListener('click', () => {
    const prev = S.brand.safe?.image;
    const next = { ...(S.brand.safe || {}), image: null, showText: true };
    setBrand({ safe: next });
    if (prev && /^\/api\/dsk\/assets\//.test(prev)) fetch(prev, { method: 'DELETE' }).catch(() => { });
    renderBrandPanel();
  });
  // arrastar e soltar arquivos de imagem sobre cada área
  const dropOn = (el, k) => {
    if (!el) return;
    el.addEventListener('dragover', (e) => {
      if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
      e.preventDefault();
      el.classList.add('drop-over');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop-over'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drop-over');
      const f = [...(e.dataTransfer?.files || [])].find((x) => /^image\//.test(x.type) || /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(x.name));
      if (f) uploadImage(f, UP[k], UP[k].apply);
      else toast('Solte um arquivo de imagem', 'err');
    });
  };
  dropOn($('.thumbs', p), 'bg');
  dropOn($('[data-drop=logo]', p), 'logo');
  dropOn($('[data-drop=overlay]', p), 'overlay');
  dropOn($('[data-drop=safe]', p), 'safe');
  $('#b-logo-del', p)?.addEventListener('click', () => (setBrand({ logo: null }), renderBrandPanel()));
  $$('#b-logopos button', p).forEach((el) => (el.onclick = () => (setBrand({ logoPos: el.dataset.v }), renderBrandPanel())));
  $('#b-logosize', p)?.addEventListener('input', (e) => setBrand({ logoSize: +e.target.value }));
  $$('[data-ov-del]', p).forEach((btn) => {
    btn.onclick = () => {
      const list = [...(Array.isArray(S.brand.overlays) ? S.brand.overlays : [])];
      if (S.brand.overlay && !list.includes(S.brand.overlay)) list.unshift(S.brand.overlay);
      list.splice(Number(btn.dataset.ovDel), 1);
      setBrand({ overlays: list, overlay: null });
      renderBrandPanel();
    };
  });
}

// Configurar → Exibição: como as pessoas aparecem no vídeo (nomes, espaçamento e cantos).
// Antes ficava na aba Marca; os valores continuam em S.brand (nada muda no que já estava salvo).
function renderDisplayPanel() {
  const b = S.brand;
  const p = $('#panel-display');
  p.innerHTML = `
    <h4>Nomes na tela</h4>
    <label class="check" style="justify-content:space-between"><span>Mostrar nomes</span><span class="switch"><input type="checkbox" id="b-names" ${b.showNames ? 'checked' : ''}><span></span></span></label>
    <div class="seg" id="b-namestyle">
      ${[['bubble', 'Bolha'], ['block', 'Bloco'], ['minimal', 'Mínimo']].map(([v, l]) => `<button data-v="${v}" class="${b.nameStyle === v ? 'active' : ''}">${l}</button>`).join('')}
    </div>
    <h4>Espaçamento e cantos</h4>
    <div class="seg" id="b-padding" style="margin-bottom:12px">
      ${[['tight', 'Justo'], ['normal', 'Normal'], ['wide', 'Amplo']].map(([v, l]) => `<button data-v="${v}" class="${b.padding === v ? 'active' : ''}">${l}</button>`).join('')}
    </div>
    <div class="mixer-row"><span class="nm">Arredondamento</span><input type="range" id="b-corner" min="0" max="40" value="${b.corner}"></div>
    <label class="check" style="justify-content:space-between;margin-top:10px"><span>Sombras (fontes, janelas e slots)</span><span class="switch"><input type="checkbox" id="b-shadows" ${b.shadows !== false ? 'checked' : ''}><span></span></span></label>
    <p class="hint" style="margin:4px 0 0">Desliga globalmente as sombras de fontes, janelas, slots, GCs, banners e widgets (também ajustável por fonte/slot dentro de cada cena).</p>
  `;
  $('#b-names', p).onchange = (e) => setBrand({ showNames: e.target.checked });
  $$('#b-namestyle button', p).forEach((el) => (el.onclick = () => (setBrand({ nameStyle: el.dataset.v }), renderDisplayPanel())));
  $$('#b-padding button', p).forEach((el) => (el.onclick = () => (setBrand({ padding: el.dataset.v }), renderDisplayPanel())));
  $('#b-corner', p).oninput = (e) => setBrand({ corner: +e.target.value });
  $('#b-shadows', p).onchange = (e) => setBrand({ shadows: e.target.checked });
}

// ---------- PIP (picture-in-picture): intérprete de Libras num canto, sobre tudo ----------
const PIP_GRID_Y = [[0, 'em cima'], [50, 'no meio'], [100, 'embaixo']];
const PIP_GRID_X = [[0, 'à esquerda'], [50, 'no centro'], [100, 'à direita']];
const PIP_LEGACY_XY = { tl: [0, 0], tc: [50, 0], tr: [100, 0], ml: [0, 50], mc: [50, 50], mr: [100, 50], bl: [0, 100], bc: [50, 100], br: [100, 100] };
let pipEditOrient = 'posH';
function pipPosNorm(cfg, key) {
  const raw = cfg?.[key];
  if (raw && Number.isFinite(Number(raw.x)) && Number.isFinite(Number(raw.y))) {
    return {
      x: Math.max(0, Math.min(100, Math.round(Number(raw.x)))),
      y: Math.max(0, Math.min(100, Math.round(Number(raw.y)))),
      free: !!raw.free,
    };
  }
  const [x, y] = PIP_LEGACY_XY[cfg?.pos] || [100, 100];
  return { x, y, free: false };
}
function pipSizeNorm(cfg, key) {
  const raw = cfg?.[key];
  const base = Number.isFinite(Number(cfg?.size)) ? Number(cfg.size) : 30;
  const v = Number.isFinite(Number(raw)) ? Number(raw) : base;
  return Math.max(10, Math.min(55, Math.round(v)));
}
function pipLegacyFromXY(x, y) {
  const col = x <= 25 ? 'l' : x >= 75 ? 'r' : 'r';
  const row = y <= 25 ? 't' : 'b';
  return row + col;
}
const PIP_ASPECT = [['3:4', '3:4 (retrato)'], ['1:1', '1:1 (quadrado)'], ['circle', 'Redondo (círculo)'], ['4:3', '4:3'], ['16:9', '16:9']];
const pipCfg = () => S.brand.pip || {};
const pipFontes = () => [...S.sources.values()].filter((s) => s.el && (s.el instanceof HTMLVideoElement || s.el instanceof HTMLImageElement));
function pipAtivo(id) { return !!S.brand.pip?.enabled && S.brand.pip?.id === id; }
function usarComoPip(id) {
  if (pipAtivo(id)) {
    setPipCfg({ enabled: false }, true);
    toast('PIP desligado.', 'info');
    return;
  }
  setPipCfg({ id, enabled: true }, true);
  const nome = S.sources.get(id)?.label || id;
  toast(`PIP (Libras): ${nome} no canto.`, 'ok');
}

function setPipCfg(patch, rerender = false, opts = {}) {
  const prev = S.brand.pip || {};
  const next = { ...prev, ...patch };
  // ligar o PIP sem ter escolhido fonte: pega a primeira fonte de vídeo disponível
  if (next.enabled && !next.id) next.id = pipFontes()[0]?.id || '';
  setBrand({ pip: next });
  // Só mexe no áudio do mixer quando habilitar/desabilitar, trocar fonte, volume ou mute explícito.
  // Mudar borda, sombra, cor, espessura, posição, formato ou tamanho NUNCA reabre o áudio!
  const touchedAudioKeys = ['enabled', 'id', 'muted', 'volume'].some((k) => k in patch);
  const explicitUnmute = 'muted' in patch && patch.muted === false;
  const explicitMute = 'muted' in patch && patch.muted === true;
  const explicitVol = 'volume' in patch;
  applyPip({
    touchAudio: opts.touchAudio !== false && touchedAudioKeys,
    explicitUnmute,
    explicitMute,
    explicitVol,
  });
  renderTiles(); // atualiza o rótulo da ação "Usar/Tirar do PIP (Libras)" na miniatura
  if (rerender && tabOpen('pip')) renderPipPanel();
}

function pipAudioChannels() {
  const id = S.brand.pip?.id;
  if (!id) return [];
  const out = [];
  try {
    for (const ch of mixer?.sources?.values?.() || []) {
      if (ch.id === id || ch.stageKey === id) out.push(ch);
    }
  } catch { }
  return out;
}

let pipAudioRouted = new Set();
// browser e mídia só-áudio têm PGM por padrão, independentemente do palco
function defaultProgramRoute(id) {
  const ch = mixer?.sources?.get?.(id);
  const src = ch && S.sources.get(ch.stageKey);
  return !!src && (src.kind === 'browser' || (src.kind === 'media' && src.camOff));
}
function applyPipAudio({ explicitUnmute = false, explicitMute = false, explicitVol = false } = {}) {
  const p = S.brand.pip || {};
  const channels = p.enabled ? pipAudioChannels() : [];
  const want = new Set(channels.map((ch) => ch.id));
  for (const id of pipAudioRouted) if (!want.has(id)) {
    // Só devolve a rota automática se o usuário não travou manualmente no mixer
    if (!mixer.hasManualProgram?.(id)) {
      try { mixer.setRoute(id, { program: defaultProgramRoute(id) ? true : null }); } catch { }
    }
  }
  if (p.enabled) {
    const rawVol = Number(p.volume);
    const vol = Number.isFinite(rawVol) ? Math.max(0, Math.min(1, rawVol / 100)) : 1;
    const pipMuted = !!p.muted;
    for (const ch of channels) {
      try {
        if (explicitVol) mixer.setVolume(ch.id, vol);
        const isChannelMuted = !!ch.muted;
        const manualProg = mixer.hasManualProgram?.(ch.id);
        const progIsOff = ch.route && ch.route.program === false;

        if (pipMuted || explicitMute) {
          // PIP mutado: mantém silenciado e NUNCA abre a rota de PGM automaticamente!
          mixer.setMuted(ch.id, true);
          if (!manualProg || ch.route?.program !== false) {
            mixer.setRoute(ch.id, { program: false });
          }
          continue;
        }
        if (explicitUnmute) {
          mixer.setMuted(ch.id, false);
          if (!manualProg) mixer.setRoute(ch.id, { program: true });
          continue;
        }
        // Quando apenas liga/seleciona o PIP sem clicar em desmutar:
        // se o canal já estava mutado no mixer ou com PGM desligado manualmente, NÃO abre o áudio sozinho!
        if (isChannelMuted || progIsOff) continue;
        if (!manualProg) mixer.setRoute(ch.id, { program: true });
      } catch { }
    }
  }
  pipAudioRouted = want;
}

function applyPip(opts = {}) {
  const p = S.brand.pip || {};
  const on = !!p.enabled && !!p.id && S.sources.has(p.id);
  // PIP de mídia/vídeo fora do palco pode estar pausado; toca para o quadro aparecer.
  const src = on ? S.sources.get(p.id) : null;
  if (src?.el?.play && src.el.paused) src.el.play().catch(() => { });
  comp.setPip(on ? {
    id: p.id,
    pos: p.pos,
    posH: pipPosNorm(p, 'posH'),
    posV: pipPosNorm(p, 'posV'),
    size: pipSizeNorm(p, 'sizeH'),
    sizeH: pipSizeNorm(p, 'sizeH'),
    sizeV: pipSizeNorm(p, 'sizeV'),
    aspect: p.aspect,
    border: p.border,
    borderWidth: p.borderWidth,
    borderColor: p.borderColor,
    shadow: p.shadow,
  } : null);
  if (opts.touchAudio !== false) applyPipAudio(opts);
  const btn = $('#btn-pip');
  if (btn) {
    btn.classList.toggle('active', !!on);
    btn.setAttribute('aria-pressed', String(!!on));
    btn.title = on ? 'PIP ativo (clique para desligar)' : 'PIP: intérprete de Libras num canto (clique para ativar/desativar)';
  }
}

function togglePip() {
  const p = S.brand.pip || {};
  // A fonte salva pode ter sido removida (ex.: estúdio reaberto): nesse caso o
  // clique antigo desligava um PIP que já estava "off" e parecia não funcionar.
  const savedOk = !!p.id && S.sources.has(p.id);
  if (!p.enabled || !savedOk) {
    const id = savedOk ? p.id : pipFontes()[0]?.id;
    if (!id) {
      openSideTab('pip');
      toast('Nenhuma fonte de vídeo disponível para o PIP. Adicione uma câmera ou mídia.', 'warn');
      return;
    }
    setPipCfg({ enabled: true, id }, true);
    const nome = S.sources.get(id)?.label || id;
    toast(`${p.enabled && !savedOk ? 'PIP religado' : 'PIP ligado'}: ${nome} no canto.`, 'ok');
  } else {
    setPipCfg({ enabled: false }, true);
    toast('PIP desligado.', 'info');
  }
}

function renderPipPanel() {
  const p = $('#panel-pip');
  const cfg = pipCfg();
  const fontes = pipFontes();
  const selId = cfg.id || fontes[0]?.id || '';
  const opts = fontes.map((s) => `<option value="${esc(s.id)}" ${s.id === selId ? 'selected' : ''}>${esc(s.label || s.id)}</option>`).join('');
  const posH = pipPosNorm(cfg, 'posH');
  const posV = pipPosNorm(cfg, 'posV');
  const curPos = pipEditOrient === 'posV' ? posV : posH;
  const sizeKey = pipEditOrient === 'posV' ? 'sizeV' : 'sizeH';
  const curSize = pipSizeNorm(cfg, sizeKey);
  const posGridHtml = (key, cur, ar) => {
    const cells = PIP_GRID_Y.map(([yv, yl]) => PIP_GRID_X.map(([xv, xl]) => {
      const on = !cur.free && cur.x === xv && cur.y === yv;
      return `<button type="button" class="${on ? 'on' : ''}" data-pip-grid="${key}" data-x="${xv}" data-y="${yv}" title="PIP ${yl}, ${xl}" aria-label="PIP ${yl}, ${xl}"><i></i></button>`;
    }).join('')).join('');
    return `<div class="cc-posgrid pip-posgrid ${pipEditOrient === key ? 'is-active' : ''}" data-pip-grid-box="${key}" style="aspect-ratio:${ar}">${cells}<span class="pip-pos-dot" data-pip-dot="${key}" style="left:${cur.x}%;top:${cur.y}%" aria-hidden="true"></span></div>`;
  };
  const aspOpts = PIP_ASPECT.map(([v, l]) => `<option value="${v}" ${cfg.aspect === v ? 'selected' : ''}>${l}</option>`).join('');
  const borderOn = cfg.border !== false;
  const shadowOn = cfg.shadow !== false;
  const borderW = Math.max(1, Math.min(14, Number(cfg.borderWidth) || 3));
  const borderCol = /^#[0-9a-f]{6}$/i.test(String(cfg.borderColor || '')) ? cfg.borderColor : '#ffffff';
  const muted = !!cfg.muted;
  const vol = Math.max(0, Math.min(100, Number(cfg.volume ?? 100)));
  p.innerHTML = `
    <div class="pip-head">
      <div><b>🖼️ PIP / Libras</b><small>Fonte fixa por cima da cena</small></div>
      <label class="switch" title="Ativar PIP"><input type="checkbox" id="pip-on" ${cfg.enabled ? 'checked' : ''}><span></span></label>
    </div>
    <label class="field"><span>Fonte (vídeo)</span>
      <select class="input sm" id="pip-src" ${fontes.length ? '' : 'disabled'}>${fontes.length ? opts : '<option value="">Nenhuma fonte de vídeo no estúdio</option>'}</select>
    </label>
    <div class="pip-pos-section">
      <div class="cc-pos-row pip-pos-row">
        <div class="cc-pos-col"><span class="cc-lbl">Programa 16:9</span>${posGridHtml('posH', posH, '16 / 9')}</div>
        <div class="cc-pos-col"><span class="cc-lbl">Vertical 9:16</span>${posGridHtml('posV', posV, '9 / 16')}</div>
      </div>
      <div class="pip-xy-box">
        <div class="pip-orient-head">
          <span>Posição e tamanho</span>
          <div class="seg pip-orient-seg" role="group" aria-label="Orientação do PIP">
            <button type="button" class="${pipEditOrient === 'posH' ? 'active' : ''}" data-pip-orient="posH">16:9</button>
            <button type="button" class="${pipEditOrient === 'posV' ? 'active' : ''}" data-pip-orient="posV">9:16</button>
          </div>
          <button type="button" class="btn sm ghost pip-sync-btn" id="pip-sync-orient" title="Copiar posição e tamanho desta orientação para a outra">⇄</button>
        </div>
        <div class="mixer-row"><span class="nm">Horizontal (X)</span><input type="range" id="pip-pos-x" min="0" max="100" step="1" value="${curPos.x}"><b id="pip-pos-x-v">${curPos.x}%</b></div>
        <div class="mixer-row"><span class="nm">Vertical (Y)</span><input type="range" id="pip-pos-y" min="0" max="100" step="1" value="${curPos.y}"><b id="pip-pos-y-v">${curPos.y}%</b></div>
        <div class="mixer-row"><span class="nm">Tamanho</span><input type="range" id="pip-size" min="10" max="55" step="1" value="${curSize}"><b id="pip-size-v">${curSize}%</b></div>
      </div>
    </div>
    <label class="field"><span>Formato / proporção</span><select class="input sm" id="pip-aspect">${aspOpts}</select></label>
    <div class="pip-appear">
      <div class="pip-toggles">
        <label class="check"><span>Borda</span><span class="switch"><input type="checkbox" id="pip-border" ${borderOn ? 'checked' : ''}><span></span></span></label>
        <label class="check"><span>Sombra</span><span class="switch"><input type="checkbox" id="pip-shadow" ${shadowOn ? 'checked' : ''}><span></span></span></label>
      </div>
      <div class="pip-border-opts" id="pip-border-opts" ${borderOn ? '' : 'hidden'}>
        <input type="color" class="pip-color" id="pip-border-color" value="${borderCol}" title="Cor da borda" aria-label="Cor da borda">
        <div class="pip-thick-wrap">
          <span>Espessura</span>
          <input type="range" id="pip-border-w" min="1" max="14" step="1" value="${borderW}" aria-label="Espessura da borda">
          <b id="pip-border-w-v">${borderW}px</b>
        </div>
      </div>
    </div>
    <div class="music-volume">
      <span>Áudio</span>
      <button type="button" class="btn sm ghost icon ${muted ? 'on danger' : ''}" id="pip-mute" aria-pressed="${muted}" title="${muted ? 'Reativar áudio do PIP' : 'Silenciar áudio do PIP'}">${muted ? icons.volumeOff : icons.volume}</button>
      <input id="pip-vol" type="range" min="0" max="100" step="1" value="${vol}" aria-label="Volume do áudio do PIP">
      <b id="pip-vol-v">${vol}%</b>
    </div>
    <p class="hint">Acima de GCs, DSK, enquetes e replay (inclusive no vertical 9:16). Quando mutado, o áudio nunca abre sozinho.</p>
  `;
  $('#pip-on', p).onchange = (e) => setPipCfg({ enabled: e.target.checked }, true);
  $('#pip-src', p).onchange = (e) => setPipCfg({ id: e.target.value, enabled: !!e.target.value && !!cfg.enabled }, true);
  const updateDot = (key, pos) => {
    const dot = p.querySelector(`[data-pip-dot="${key}"]`);
    if (dot) { dot.style.left = `${pos.x}%`; dot.style.top = `${pos.y}%`; }
  };
  $$('.pip-posgrid button[data-pip-grid]', p).forEach((b) => {
    b.onclick = () => {
      const key = b.dataset.pipGrid;
      const x = Number(b.dataset.x);
      const y = Number(b.dataset.y);
      pipEditOrient = key;
      const nextPos = { x, y, free: false };
      const patch = { [key]: nextPos };
      if (key === 'posH') patch.pos = pipLegacyFromXY(x, y);
      setPipCfg(patch, true, { touchAudio: false });
    };
  });
  $$('[data-pip-orient]', p).forEach((b) => {
    b.onclick = () => {
      pipEditOrient = b.dataset.pipOrient === 'posV' ? 'posV' : 'posH';
      renderPipPanel();
    };
  });
  $('#pip-sync-orient', p).onclick = () => {
    const srcKey = pipEditOrient;
    const dstKey = srcKey === 'posH' ? 'posV' : 'posH';
    const srcSizeKey = srcKey === 'posV' ? 'sizeV' : 'sizeH';
    const dstSizeKey = dstKey === 'posV' ? 'sizeV' : 'sizeH';
    const copied = { ...pipPosNorm(S.brand.pip, srcKey) };
    const copiedSize = pipSizeNorm(S.brand.pip, srcSizeKey);
    const patch = { [dstKey]: copied, [dstSizeKey]: copiedSize };
    if (dstKey === 'posH') { patch.pos = pipLegacyFromXY(copied.x, copied.y); patch.size = copiedSize; }
    setPipCfg(patch, true, { touchAudio: false });
    toast?.(`Posição e tamanho copiados para ${dstKey === 'posH' ? '16:9 Horizontal' : '9:16 Vertical'}.`, 'ok');
  };
  const onXY = (axis, rawVal) => {
    const key = pipEditOrient;
    const cur = pipPosNorm(S.brand.pip, key);
    const v = Math.max(0, Math.min(100, Math.round(Number(rawVal) || 0)));
    const nextPos = { ...cur, [axis]: v, free: true };
    const lbl = p.querySelector(`#pip-pos-${axis}-v`);
    if (lbl) lbl.textContent = `${v}%`;
    updateDot(key, nextPos);
    p.querySelectorAll(`.pip-posgrid[data-pip-grid-box="${key}"] button`).forEach((btn) => btn.classList.remove('on'));
    const patch = { [key]: nextPos };
    if (key === 'posH') patch.pos = pipLegacyFromXY(nextPos.x, nextPos.y);
    setPipCfg(patch, false, { touchAudio: false });
  };
  $('#pip-pos-x', p).oninput = (e) => onXY('x', e.target.value);
  $('#pip-pos-y', p).oninput = (e) => onXY('y', e.target.value);
  $('#pip-size', p).oninput = (e) => {
    const v = Math.max(10, Math.min(55, Math.round(Number(e.target.value) || 30)));
    const lbl = $('#pip-size-v', p);
    if (lbl) lbl.textContent = `${v}%`;
    const key = pipEditOrient === 'posV' ? 'sizeV' : 'sizeH';
    const patch = { [key]: v };
    if (key === 'sizeH') patch.size = v;
    setPipCfg(patch, false, { touchAudio: false });
  };
  $('#pip-aspect', p).onchange = (e) => setPipCfg({ aspect: e.target.value }, true, { touchAudio: false });
  $('#pip-border', p).onchange = (e) => {
    const on = e.target.checked;
    const optsRow = $('#pip-border-opts', p);
    if (optsRow) optsRow.hidden = !on;
    setPipCfg({ border: on }, false, { touchAudio: false });
  };
  $('#pip-shadow', p).onchange = (e) => setPipCfg({ shadow: e.target.checked }, false, { touchAudio: false });
  $('#pip-border-color', p).oninput = (e) => setPipCfg({ borderColor: e.target.value }, false, { touchAudio: false });
  $('#pip-border-w', p).oninput = (e) => {
    const v = Math.max(1, Math.min(14, Number(e.target.value) || 3));
    const lbl = $('#pip-border-w-v', p);
    if (lbl) lbl.textContent = `${v}px`;
    setPipCfg({ borderWidth: v }, false, { touchAudio: false });
  };
  $('#pip-mute', p).onclick = () => setPipCfg({ muted: !cfg.muted }, true);
  $('#pip-vol', p).oninput = (e) => {
    const v = Number(e.target.value) || 0;
    const lbl = $('#pip-vol-v', p);
    if (lbl) lbl.textContent = `${v}%`;
    setPipCfg({ volume: v }, false);
  };
}

const BN_STYLES = [['news', 'Jornal'], ['bar', 'Barra'], ['card', 'Cartão'], ['clean', 'Limpo'], ['center', 'Centro'], ['tpl', 'Template']];
const BN_POS = [['bl', 'Embaixo à esquerda'], ['bc', 'Embaixo no centro'], ['br', 'Embaixo à direita'], ['tl', 'Em cima à esquerda'], ['tc', 'Em cima no centro'], ['tr', 'Em cima à direita']];
const BN_DUR = [[0, 'Manual'], [5, '5 s'], [8, '8 s'], [10, '10 s'], [15, '15 s'], [30, '30 s'], [60, '1 min']];
const bnLabel = (arr, v) => arr.find(([k]) => k == v)?.[1] || '';
const bnOpts = (arr, v) => arr.map(([k, l]) => `<option value="${k}" ${k == v ? 'selected' : ''}>${l}</option>`).join('');
let bannerTimer = null;
let journal = null;
let widgets = null;
let messages = null;
let sports = null;
let castAr = null;
let castArPanel = null;
let rotateTimer = null;

function bannerFields(b = {}) {
  return `
    <label class="field"><span>Título</span><input class="input" id="bf-title" maxlength="90" value="${esc(b.title || '')}" placeholder="Ex.: Bem-vindos à live!"></label>
    <label class="field"><span>Subtítulo (opcional)</span><input class="input" id="bf-sub" maxlength="120" value="${esc(b.subtitle || '')}"></label>
    <div class="row" style="gap:10px"><label class="field grow"><span>Estilo</span><select class="input" id="bf-style">${bnOpts(BN_STYLES, b.style || 'bar')}</select></label>
    <label class="field grow"><span>Posição</span><select class="input" id="bf-pos">${bnOpts(BN_POS, b.pos || 'bl')}</select></label></div>
    <div class="row" style="gap:10px"><label class="field grow"><span>Tempo no ar</span><select class="input" id="bf-dur">${bnOpts(BN_DUR, b.dur || 0)}</select></label>
    <label class="field"><span>Cor</span><span class="row" style="gap:6px"><input type="color" id="bf-color" value="${b.color || S.brand.color || '#7c5cff'}" style="width:40px;height:40px;border:none;background:none;padding:0;cursor:pointer"><label class="check" style="font-size:12px"><input type="checkbox" id="bf-usecolor" ${b.color ? 'checked' : ''}> própria</label></span></label></div>`;
}
function readBannerFields(root) {
  const title = $('#bf-title', root).value.trim();
  return {
    title,
    subtitle: $('#bf-sub', root).value.trim(),
    style: $('#bf-style', root).value,
    pos: $('#bf-pos', root).value,
    dur: +$('#bf-dur', root).value,
    color: $('#bf-usecolor', root).checked ? $('#bf-color', root).value : null,
  };
}

// ---------- Menus em acordeão: cada seção (h4) do painel vira um <details> que lembra se estava aberto ----------
const ACC_KEY = 'castdeck.acc.v2';
const ACC_CLOSED = new Set(['Novo banner', 'Letreiro (ticker)', 'Exibição no ar', 'Playlist', 'Relógio e regras']);
function accordionize(panel) {
  if (!panel.querySelector(':scope > h4')) return;
  let state = {};
  try {
    state = JSON.parse(localStorage.getItem(ACC_KEY) || '{}');
  } catch { }
  const frag = document.createDocumentFragment();
  let body = null;
  let first = true;
  for (const node of [...panel.childNodes]) {
    if (node.nodeType === 1 && node.tagName === 'H4') {
      const title = (node.childNodes[0]?.textContent || node.textContent).trim();
      const key = `${panel.id}|${title}`;
      const d = document.createElement('details');
      d.className = 'acc';
      // Padrão: só o primeiro acordeão do painel nasce aberto.
      d.open = key in state ? !!state[key] : first;
      first = false;
      d.ontoggle = () => {
        let s = {};
        try {
          s = JSON.parse(localStorage.getItem(ACC_KEY) || '{}');
        } catch { }
        s[key] = d.open;
        localStorage.setItem(ACC_KEY, JSON.stringify(s));
      };
      const sum = document.createElement('summary');
      sum.append(...node.childNodes);
      body = document.createElement('div');
      body.className = 'acc-body';
      d.append(sum, body);
      frag.append(d);
    } else (body || frag).append(node);
  }
  panel.replaceChildren(frag);
  const dets = [...panel.querySelectorAll(':scope > details.acc')];
  if (dets.length > 1) {
    const bar = document.createElement('div');
    bar.className = 'acc-tools';
    bar.innerHTML = '<button type="button" class="btn ghost sm" data-acc-all="open">Expandir tudo</button><button type="button" class="btn ghost sm" data-acc-all="close">Recolher tudo</button>';
    bar.querySelector('[data-acc-all="open"]').onclick = () => dets.forEach((d) => { d.open = true; });
    bar.querySelector('[data-acc-all="close"]').onclick = () => dets.forEach((d) => { d.open = false; });
    panel.prepend(bar);
  }
}
function initAccordions() {
  for (const p of $$('.side .panel')) {
    new MutationObserver(() => accordionize(p)).observe(p, { childList: true });
  }
}
// Atualiza o strip de prévia ao vivo e o estado visual do letreiro/RSS no painel Grafismo.
function updateTickerLiveUi() {
  const st = news?.summary?.();
  const live = !!(st?.text || S.tickerOn || (S.brand.tickerOn && S.brand.tickerText));
  for (const d of $$('.gf-nav-dot')) d.hidden = !live;
  const pill = $('#tk-state-pill');
  if (pill) {
    pill.textContent = live ? 'NO AR' : 'Desligado';
    pill.classList.toggle('is-on', live);
  }
  const prev = $('#tk-live-preview');
  if (prev) {
    if (st?.text) {
      prev.classList.add('is-live');
      const lbl = st.label ? `<span class="tk-preview-lbl">${esc(st.label)}</span>` : '';
      prev.innerHTML = `${lbl}<span class="tk-preview-txt">${esc(st.text)}</span>`;
    } else {
      prev.classList.remove('is-live');
      prev.innerHTML = '<span class="tk-preview-empty">Nada passando no letreiro agora. Digite um texto acima ou ative um feed RSS abaixo.</span>';
    }
  }
  const sw = $('#tk-on');
  if (sw && document.activeElement !== sw) sw.checked = !!(S.brand.tickerOn && S.brand.tickerText);
}

// Desliga o letreiro manual e pausa eventuais feeds RSS ativos.
function stopAllTicker() {
  const hadManual = !!(S.brand.tickerOn && S.brand.tickerText);
  S.brand.tickerOn = false;
  const pausedRss = news?.pauseAll?.() || 0;
  news?.apply?.();
  saveStudio();
  renderGcBar();
  updateTickerLiveUi();
  if (pausedRss > 0 && hadManual) toast(`Letreiro e ${pausedRss} feed(s) RSS pausados.`);
  else if (pausedRss > 0) toast(`${pausedRss} feed(s) RSS pausados.`);
}

// Lista "No ar" do Grafismo: mostra GC, banner/placar e letreiro/RSS ativos no menu.
function renderGcAirList() {
  const items = [];
  if (S.activeBanner) {
    const id = String(S.activeBanner);
    const kind = id === 'gc:air' ? 'GC' : id.startsWith('sp:') ? 'Placar' : 'Banner';
    items.push({ kind, title: S.activeBannerTitle || kind, id });
  }
  const tkInfo = news?.summary?.();
  const tickerLive = !!(S.tickerOn || tkInfo?.text || (S.brand.tickerOn && S.brand.tickerText));
  if (tickerLive) {
    const hasManual = !!(S.brand.tickerOn && S.brand.tickerText);
    const hasRss = (tkInfo?.activeFeeds || 0) > 0 && (tkInfo?.totalItems || 0) > 0;
    const kind = hasManual && hasRss ? 'Letreiro + RSS' : hasRss ? 'RSS' : 'Letreiro';
    const title = tkInfo?.text || S.brand.tickerText || kind;
    items.push({ kind, title, id: 'ticker' });
  }

  const badges = $$('.gf-live-count');
  for (const b of badges) {
    b.textContent = String(items.length);
    b.hidden = items.length === 0;
  }
  for (const d of $$('.gf-nav-dot')) d.hidden = !tickerLive;

  const box = $('#gf-air-list');
  if (!box) return;
  const clear = $('#gf-air-clear');
  if (clear) clear.hidden = items.length === 0;
  box.innerHTML = items.length
    ? items.map((it) => `<div class="gf-air-item">
        <span class="pill live">NO AR</span>
        <b>${esc(it.kind)}</b>
        <span class="gf-air-title" title="${esc(it.title)}">${esc(it.title)}</span>
        <button type="button" class="btn ghost sm" data-air-off="${esc(it.id)}" title="Tirar do ar">✕ Tirar</button>
      </div>`).join('')
    : '<div class="gf-air-empty">Nada no ar agora. Clique num GC ou ative o letreiro.</div>';
}

function renderBannersPanel() {
  const p = $('#panel-banners');
  const rot = S.brand.bannerRotate || { on: false, secs: 10 };
  const layers = S.brand.overlayLayers || { aboveDsk: false };
  const android = S.system?.platform === 'android';
  const views = ['titles', 'bar', 'packs', 'ticker'];
  const view = views.includes(S.brand.gcPanelView) ? S.brand.gcPanelView : 'titles';
  const gtCount = (S.gcTemplates || []).filter((t) => t.kind === 'gt').length;
  const packCount = (S.gcPacks || []).length;
  const tplCount = (S.gcTemplates || []).length;
  const tkInfo = news?.summary?.();
  const tickerLive = !!(S.tickerOn || tkInfo?.text || (S.brand.tickerOn && S.brand.tickerText));

  p.innerHTML = `
    <div class="gf-hub">
      <div class="gf-air-box">
        <div class="gf-pane-head"><b>No ar agora</b><div class="row" style="gap:4px"><button type="button" class="btn ghost sm" id="gf-open-ar" title="Abrir Cast AR em janela separada">Cast AR</button><button type="button" class="btn ghost sm" id="gf-import-gt" title="Importar um título .gtzip do vMix">＋ Título GT</button><button type="button" class="btn ghost sm" id="gf-air-clear">Limpar tudo</button></div></div>
        <div id="gf-air-list"></div>
      </div>

      <nav class="gf-nav" aria-label="Seções do Grafismo">
        <button type="button" data-gf-view="titles" class="${view === 'titles' ? 'on' : ''}">Templates (${tplCount})</button>
        <button type="button" data-gf-view="bar" class="${view === 'bar' ? 'on' : ''}">Fita GC (${S.banners.length})</button>
        <button type="button" data-gf-view="packs" class="${view === 'packs' ? 'on' : ''}">Pacotes${packCount ? ` (${packCount})` : ''}</button>
        <button type="button" data-gf-view="ticker" class="${view === 'ticker' ? 'on' : ''}">Letreiro & RSS <i class="gf-nav-dot" ${tickerLive ? '' : 'hidden'} aria-hidden="true"></i></button>
      </nav>

      <section class="gf-view" id="gf-view-titles" data-gf-view="titles" ${view === 'titles' ? '' : 'hidden'}>
        ${gcDesigner ? gcDesigner.operatorHtml() : '<div class="hint">Template Studio indisponível.</div>'}
        ${gtCount ? '<p class="hint" style="margin:6px 0 0">Dica: títulos GT aparecem na mesma biblioteca, com badge GT A/B/C. Para trocar a estrutura de um GT, edite no GT Designer do vMix e importe de novo.</p>' : ''}
      </section>

      <section class="gf-view" id="gf-view-bar" data-gf-view="bar" ${view === 'bar' ? '' : 'hidden'}>
        <div class="gf-section-head">
          <div><b>Fita de GC</b><span class="hint"> ${S.banners.length} atalho(s) de 1 clique</span></div>
          <button type="button" class="btn primary sm" id="bn-quick-new">${icons.plus} Novo GC</button>
        </div>
        <div id="bn-list">${S.banners.length
      ? S.banners.map((bn, i) => `<div class="banner-item ${S.activeBanner === bn.id ? 'showing' : ''}" data-id="${bn.id}">
              <div class="row" style="gap:6px"><strong class="grow">${esc(bn.title)}</strong>${S.activeBanner === bn.id ? '<span class="pill live">NO AR</span>' : ''}</div>
              ${bn.subtitle ? `<span>${esc(bn.subtitle)}</span>` : ''}
              <div class="bn-meta"><i style="background:${bn.color || S.brand.color || '#7c5cff'}"></i>${esc(bn.tplName ? 'Título · ' + bn.tplName : bnLabel(BN_STYLES, bn.style || 'bar'))} · ${bnLabel(BN_POS, bn.pos || 'bl')} · ${bn.dur ? bn.dur + ' s' : 'manual'}</div>
              <div class="bn-acts">
                <button class="btn ghost sm icon" data-up="${bn.id}" title="Subir" ${i ? '' : 'disabled'}>▲</button>
                <button class="btn ghost sm icon" data-down="${bn.id}" title="Descer" ${i < S.banners.length - 1 ? '' : 'disabled'}>▼</button>
                <button class="btn ghost sm icon" data-edit="${bn.id}" title="Editar">✎</button>
                <button class="btn ghost sm icon" data-dup="${bn.id}" title="Duplicar">⧉</button>
                <button class="btn ghost sm icon" data-del="${bn.id}" title="Excluir">${icons.trash}</button>
              </div></div>`).join('')
      : '<div class="empty">Nenhum atalho na fita. Clique em <b>Novo GC</b> para escolher um template ou criar um banner simples.</div>'}
        </div>
        <div class="gf-box" id="bn-rot-card" style="margin-top:10px">
          <div class="gf-box-head">
            <div>
              <b>Alternar GCs automaticamente</b>
              <span class="gf-state-pill ${rot.on ? 'is-on' : ''}" id="bn-rot-pill">${rot.on ? `Ligado · a cada ${rot.secs}s` : 'Desligado'}</span>
            </div>
            <label class="switch" title="Alternar automaticamente os GCs da fita"><input type="checkbox" id="bn-rot" ${rot.on ? 'checked' : ''}><span></span></label>
          </div>
          <label class="mixer-row" style="margin-top:4px"><span class="nm">Intervalo</span><input type="range" id="bn-rot-s" min="5" max="60" step="5" value="${rot.secs}"><span class="hint" id="bn-rot-v">${rot.secs}s</span></label>
          ${S.banners.length < 2 ? '<p class="hint" style="margin:4px 0 0">Cadastre pelo menos 2 GCs na fita para alternar entre eles.</p>' : '<p class="hint" style="margin:4px 0 0">Passa um GC por vez na ordem da lista acima.</p>'}
        </div>
        <details class="acc bn-new-acc" style="margin-top:8px">
          <summary>＋ Cadastrar banner simples aqui</summary>
          <div class="acc-body">
            <p class="hint" style="margin:0 0 6px">Para modelos prontos com animação, use o botão <b>Novo GC</b> ou a aba <b>Templates</b>.</p>
            <div id="bn-new">${bannerFields({ style: 'bar', pos: 'bl' })}</div>
            <button class="btn primary" id="bn-add" style="width:100%">${icons.plus} Adicionar à fita</button>
          </div>
        </details>
      </section>

      <section class="gf-view" id="gf-view-packs" data-gf-view="packs" ${view === 'packs' ? '' : 'hidden'}>
        ${gcDesigner?.packsHtml?.() || '<div class="hint">Pacotes indisponíveis.</div>'}
      </section>

      <section class="gf-view" id="gf-view-ticker" data-gf-view="ticker" ${view === 'ticker' ? '' : 'hidden'}>
        <div class="gf-box tk-box">
          <div class="gf-box-head">
            <div>
              <b>Banner rotativo de texto (Letreiro)</b>
              <span class="gf-state-pill ${tickerLive ? 'is-on' : ''}" id="tk-state-pill">${tickerLive ? 'NO AR' : 'Desligado'}</span>
            </div>
            <label class="switch" title="Ligar/desligar o texto manual no letreiro"><input type="checkbox" id="tk-on" ${S.brand.tickerOn && S.brand.tickerText ? 'checked' : ''}><span></span></label>
          </div>
          <div class="tk-preview-strip ${tkInfo?.text ? 'is-live' : ''}" id="tk-live-preview" aria-live="polite">
            ${tkInfo?.text
              ? `${tkInfo.label ? `<span class="tk-preview-lbl">${esc(tkInfo.label)}</span>` : ''}<span class="tk-preview-txt">${esc(tkInfo.text)}</span>`
              : '<span class="tk-preview-empty">Nada passando no letreiro agora. Digite um texto acima ou ative um feed RSS abaixo.</span>'}
          </div>
          <label class="field" style="margin:6px 0 6px"><span>Texto manual do letreiro</span><textarea class="input" id="tk-text" placeholder="Ex.: Siga nossas redes @seucanal • Participe pelo chat ao vivo!" maxlength="400" rows="2">${esc(S.brand.tickerText || '')}</textarea></label>
          <div class="row" style="gap:6px">
            <button type="button" class="btn primary sm grow" id="tk-go">${S.brand.tickerOn && S.brand.tickerText ? '↻ Atualizar no ar' : '▶ Colocar no ar'}</button>
            <button type="button" class="btn ghost sm" id="tk-clear">Limpar texto</button>
          </div>
          <p class="hint" style="margin:6px 0 0">O texto manual é combinado automaticamente com os feeds RSS ativos abaixo.</p>
        </div>
        ${news ? news.html() : ''}
        <details class="acc" style="margin-top:8px">
          <summary>Camadas de exibição (DSK)</summary>
          <div class="acc-body">
            <div class="gc-layerbar ${android ? 'is-disabled' : ''}" title="Comentários, enquetes e banners: atrás ou acima do DSK 1/2">
              <div class="gc-layerbar-t">
                <strong>Overlays sobre o DSK</strong>
                <small>${android ? 'Indisponível no Android — o DSK não é renderizado aqui.' : 'Comentários, enquetes, widgets e GCs acima do DSK 1/2 (desligado = atrás).'}</small>
              </div>
              <label class="switch" aria-label="Colocar comentários, enquetes e banners acima do DSK">
                <input type="checkbox" id="gcl-front" ${layers.aboveDsk ? 'checked' : ''} ${android ? 'disabled' : ''}>
                <span></span>
              </label>
            </div>
          </div>
        </details>
      </section>
    </div>
  `;

  const setView = (next, persist = true) => {
    if (!views.includes(next)) next = 'titles';
    if (persist) S.brand.gcPanelView = next;
    for (const v of $$('.gf-view', p)) v.hidden = v.dataset.gfView !== next;
    for (const b of $$('.gf-nav [data-gf-view]', p)) b.classList.toggle('on', b.dataset.gfView === next);
    if (persist) saveStudio();
  };
  for (const b of $$('.gf-nav [data-gf-view]', p)) b.addEventListener('click', () => setView(b.dataset.gfView));

  renderGcAirList();
  $('#bn-quick-new', p)?.addEventListener('click', () => gcQuick());
  $('#gf-open-ar', p)?.addEventListener('click', () => castAr?.open?.());
  $('#gf-import-gt', p)?.addEventListener('click', () => gcDesigner?.importGt?.());
  $('#gf-air-list', p)?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-air-off]');
    if (!b) return;
    const id = b.dataset.airOff;
    if (id === 'ticker') stopAllTicker();
    else if (id) toggleBanner(id);
  });
  $('#gf-air-clear', p)?.addEventListener('click', () => {
    if (S.activeBanner) toggleBanner(S.activeBanner);
    stopAllTicker();
  });

  const gclFront = $('#gcl-front', p);
  if (gclFront) {
    gclFront.onchange = () => {
      setBrand({ overlayLayers: { aboveDsk: !!gclFront.checked } });
      toast(gclFront.checked
        ? 'Comentários, enquetes e banners agora ficam acima do DSK.'
        : 'Comentários, enquetes e banners voltaram para trás do DSK.');
    };
  }
  const add = () => {
    const f = readBannerFields($('#bn-new', p));
    if (!f.title) {
      const d = $('#bn-new', p)?.closest('details');
      if (d) d.open = true;
      return $('#bf-title', p)?.focus();
    }
    S.banners.push({ id: Math.random().toString(36).slice(2, 9), ...f });
    saveStudio();
    renderGcBar();
    renderBannersPanel();
  };
  if ($('#bn-add', p)) $('#bn-add', p).onclick = add;
  if ($('#bf-sub', p)) $('#bf-sub', p).onkeydown = (e) => { if (e.key === 'Enter') add(); };
  const move = (id, d) => {
    const i = S.banners.findIndex((b) => b.id === id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= S.banners.length) return;
    [S.banners[i], S.banners[j]] = [S.banners[j], S.banners[i]];
    saveStudio();
    renderBannersPanel();
  };
  $$('.banner-item', p).forEach((el) => (el.onclick = async (e) => {
    const b = e.target.closest('button');
    const id = el.dataset.id;
    if (b?.dataset.up) return move(id, -1);
    if (b?.dataset.down) return move(id, 1);
    if (b?.dataset.dup) {
      const src = S.banners.find((x) => x.id === id);
      if (!src) return;
      S.banners.splice(S.banners.indexOf(src) + 1, 0, { ...src, id: Math.random().toString(36).slice(2, 9), title: src.title + ' (cópia)' });
      saveStudio();
      return renderBannersPanel();
    }
    if (b?.dataset.del) {
      return deleteBannerById(id);
    }
    if (b?.dataset.edit) return editBanner(id);
    toggleBanner(id);
  }));
  const rotate = () => {
    S.brand.bannerRotate = { on: $('#bn-rot', p).checked, secs: +$('#bn-rot-s', p).value };
    if ($('#bn-rot-v', p)) $('#bn-rot-v', p).textContent = S.brand.bannerRotate.secs + 's';
    const rp = $('#bn-rot-pill', p);
    if (rp) {
      rp.textContent = S.brand.bannerRotate.on ? `Ligado · a cada ${S.brand.bannerRotate.secs}s` : 'Desligado';
      rp.classList.toggle('is-on', !!S.brand.bannerRotate.on);
    }
    applyBannerRotation();
    saveStudio();
  };
  if ($('#bn-rot', p)) $('#bn-rot', p).onchange = rotate;
  if ($('#bn-rot-s', p)) $('#bn-rot-s', p).oninput = rotate;
  const syncTkBtn = () => {
    const go = $('#tk-go', p);
    if (go) go.textContent = S.brand.tickerOn && S.brand.tickerText ? '↻ Atualizar no ar' : '▶ Colocar no ar';
  };
  const tk = () => {
    S.brand.tickerText = $('#tk-text', p).value.trim();
    S.brand.tickerOn = $('#tk-on', p).checked && !!S.brand.tickerText;
    news.apply();
    saveStudio();
    syncTkBtn();
    updateTickerLiveUi();
  };
  if ($('#tk-text', p)) $('#tk-text', p).oninput = tk;
  if ($('#tk-on', p)) $('#tk-on', p).onchange = tk;
  if ($('#tk-go', p)) {
    $('#tk-go', p).onclick = () => {
      const txt = $('#tk-text', p).value.trim();
      if (!txt) {
        $('#tk-text', p)?.focus();
        return toast('Digite um texto para colocar no letreiro.', 'err');
      }
      S.brand.tickerText = txt;
      S.brand.tickerOn = true;
      if ($('#tk-on', p)) $('#tk-on', p).checked = true;
      news.apply();
      saveStudio();
      syncTkBtn();
      updateTickerLiveUi();
      toast('Letreiro no ar.', 'ok');
    };
  }
  if ($('#tk-clear', p)) {
    $('#tk-clear', p).onclick = () => {
      if ($('#tk-text', p)) $('#tk-text', p).value = '';
      if ($('#tk-on', p)) $('#tk-on', p).checked = false;
      S.brand.tickerText = '';
      S.brand.tickerOn = false;
      news.apply();
      saveStudio();
      syncTkBtn();
      updateTickerLiveUi();
    };
  }
  news?.bind(p, renderBannersPanel);
  gcDesigner?.bind(p);
  gcDesigner?.bindPacks?.(p);
  setView(view, false);
  updateTickerLiveUi();
}

async function editBanner(id) {
  const bn = S.banners.find((b) => b.id === id);
  if (!bn) return;
  const res = await modal(
    `<h3>Editar GC</h3><div id="bn-edit">${bannerFields(bn)}</div>
     <div class="row" style="justify-content:flex-end;margin-top:6px;gap:8px"><button class="btn" data-close>Cancelar</button><button class="btn" id="bn-save" data-save>Salvar</button><button class="btn primary" id="bn-saveshow">Salvar e mostrar</button></div>`,
    {
      onMount: (m, close) => {
        const root = $('#bn-edit', m);
        const go = (show) => {
          const f = readBannerFields(root);
          if (!f.title) return $('#bf-title', root).focus();
          close({ f, show });
        };
        $('#bn-save', m).onclick = () => go(false);
        $('#bn-saveshow', m).onclick = () => go(true);
        $('#bf-title', root).focus();
      },
    },
  );
  if (!res) return;
  const prevStyle = bn.style;
  const prevGt = bn.gt;
  Object.assign(bn, res.f);
  if (prevStyle === 'gt' && prevGt) {
    bn.style = 'gt';
    bn.gt = prevGt;
  } else if (prevStyle === 'tpl' || Array.isArray(bn.layers)) {
    bn.style = 'tpl';
  }
  if ((bn.style === 'tpl' || Array.isArray(bn.layers)) && bn.data) {
    bn.data.name = res.f.title;
    if ('headline' in bn.data) bn.data.headline = res.f.title;
    if ('role' in bn.data) bn.data.role = res.f.subtitle;
  }
  saveStudio();
  if (S.activeBanner === id) {
    S.activeBanner = null;
    toggleBanner(id);
  } else if (res.show) toggleBanner(id);
  if (tabOpen('banners')) renderBannersPanel();
}

function clearAllGcsAndOverlays({ silent = false } = {}) {
  clearTimeout(bannerTimer);
  try {
    if (S.activeBanner) toggleBanner(S.activeBanner);
  } catch { }
  // Garante retirada mesmo para GC do Template Studio (gc:air) ou banner direto no compositor
  try { gcDesigner?.stop?.(); } catch { }
  try { comp?.hideBanner?.(); } catch { }
  S.activeBanner = null;
  S.activeBannerTitle = null;
  // Letreiro / ticker manual e feeds RSS ativos
  try {
    S.brand.tickerOn = false;
    news?.pauseAll?.();
    news?.apply?.();
    updateTickerLiveUi();
  } catch { }
  // Widgets, sorteio, mensagens, placar esportivo e Cast AR
  try { widgets?.clearAir?.(); } catch { }
  try { raffle?.clearAir?.(); } catch { }
  try { messages?.clearAir?.(); } catch { }
  try { sports?.clearAir?.(); } catch { }
  try { castAr?.clearAir?.(); } catch { }
  // DSK 1 e 2 (overlays por cima do programa)
  try {
    if (dsk) {
      for (const i of [0, 1]) {
        if (dsk.isOn?.(i)) dsk.toggle?.(i, { on: false, cut: true });
      }
    }
  } catch { }
  // Importante: NÃO pausa vídeos, mídias nem playlists!
  renderGcBar();
  renderGcAirList();
  productionScenes?.refreshGfx?.();
  if (tabOpen('banners')) renderBannersPanel();
  if (!silent) toast('Todos os GCs e overlays foram retirados do ar');
}

function toggleBanner(id, data) {
  // GC do Template Studio não vive em S.banners: quem manda nele é o gcDesigner.
  if (id === 'gc:air') return gcDesigner?.stop?.();
  clearTimeout(bannerTimer);
  if (S.activeBanner === id) {
    S.activeBanner = null;
    S.activeBannerTitle = null;
    comp.hideBanner();
  } else {
    const bn = data || S.banners.find((b) => b.id === id);
    if (!bn) return;
    // GC de jornal carrega logo e etiqueta; GCs salvos de Template carregam camadas/dados; demais carregam estilo simples
    let payload = bn.style === 'gt' && bn.gt
      ? { ...bn, style: 'gt' }
      : bn.style === 'news'
        ? (data ? data : newsPayload(bn, S.brand.logo))
        : (bn.style === 'tpl' || Array.isArray(bn.layers))
          ? { ...bn, style: 'tpl', data: { ...(bn.data || {}), logo: S.brand.logo || null } }
          : { title: bn.title, subtitle: bn.subtitle, style: bn.style, pos: bn.pos, color: bn.color };
    // variáveis dos times cadastrados na aba Sports: {mandante} {visitante} {placar} {competicao} {tempo}
    if (sports) {
      payload = { ...payload, title: sports.fill(payload.title), subtitle: sports.fill(payload.subtitle) };
      if (payload.data) {
        payload.data = { ...payload.data };
        for (const k of ['name', 'headline', 'role', 'tag']) {
          if (typeof payload.data[k] === 'string') payload.data[k] = sports.fill(payload.data[k]);
        }
      }
    }
    S.activeBanner = id;
    S.activeBannerTitle = payload.title;
    comp.showBanner(payload);
    if (bn.dur > 0)
      bannerTimer = setTimeout(() => {
        if (S.activeBanner === id) toggleBanner(id);
      }, bn.dur * 1000);
  }
  if (tabOpen('banners')) renderBannersPanel();
  if (tabOpen('journal')) journal.render();
  sports?.paintAir();
  if (tabOpen('chat')) renderChatPanel();
  renderGcBar();
  productionScenes?.syncActive();
}

// Mini player de GC em fita fina única: mostra apenas os GCs cadastrados pelo usuário + Playout/DSK/Diretor/Limpar
const deletedBanners = [];
function deleteBannerById(id) {
  const arr = S.banners || [];
  const index = arr.findIndex((x) => x.id === id);
  const gone = index >= 0 ? arr[index] : null;
  const linkedSceneIds = [];
  for (const sc of (S.brand?.scenes || [])) {
    if (sc && sc.banner === id) {
      linkedSceneIds.push(sc.id);
      sc.banner = null;
      if (sc.bannerMode === 'set') sc.bannerMode = 'keep';
    }
  }
  if (gone) {
    deletedBanners.push({ banner: { ...gone }, index, linkedSceneIds });
    if (deletedBanners.length > 10) deletedBanners.shift();
  }
  S.banners = arr.filter((x) => x.id !== id);
  if (S.activeBanner === id) {
    S.activeBanner = null;
    S.activeBannerTitle = '';
    clearTimeout(bannerTimer);
    comp.hideBanner();
  }
  try { productionScenes?.removeQuickGcByBanner?.(gone); } catch { }
  saveStudio();
  renderGcBar();
  if (tabOpen('banners')) renderBannersPanel();
  try { productionScenes?.refreshGfx?.(); } catch { }
}
function restoreLastDeletedBanner() {
  const entry = deletedBanners.pop();
  if (!entry?.banner) return false;
  S.banners ||= [];
  if (!S.banners.some((x) => x.id === entry.banner.id)) {
    const pos = Math.max(0, Math.min(S.banners.length, entry.index));
    S.banners.splice(pos, 0, entry.banner);
  }
  for (const sc of (S.brand?.scenes || [])) {
    if (sc && entry.linkedSceneIds?.includes(sc.id) && !sc.banner) {
      sc.banner = entry.banner.id;
      sc.bannerMode = 'set';
    }
  }
  saveStudio();
  renderGcBar();
  if (tabOpen('banners')) renderBannersPanel();
  try { productionScenes?.refreshGfx?.(); } catch { }
  toast?.((window.CDi18n?.t?.('GC restaurado') ?? 'GC restaurado') + ': ' + (entry.banner.title || ''), 'ok');
  return true;
}

function renderGcBar() {
  renderGcAirList();
  const bar = $('#gcbar');
  if (!bar) return;
  const on = !!S.activeBanner;
  bar.classList.toggle('on-air', on);
  if (!$('.deck-gc', bar)) {
    bar.innerHTML = `
      <div class="deck-row deck-row-1">
        <div class="deck-sec deck-gc"><span class="deck-lbl">GC</span><div class="deck-gc-body"></div></div>
        <div class="deck-sec deck-dsk" id="deck-dsk"></div>
        <button class="btn sm deck-clear" id="deck-clear" title="Limpar tela: tira todos os GCs, letreiro, DSK, placar e widgets do ar (sem pausar vídeos)"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg><span class="deck-txt">Limpar Tela</span></button>
      </div>
      <div class="deck-row deck-row-2">
        <div class="deck-sec deck-media" id="deck-media"><span class="deck-lbl" role="button" tabindex="0" title="Abrir o painel Playout">Playout</span><div class="deck-media-body"></div></div>
        <div class="deck-sec deck-wg" id="deck-wg"></div>
        <div class="deck-sec deck-dir" id="deck-dir"></div>
      </div>`;
    autoVoice?.mount(); // DIRETOR AUTO mora na barra (estúdio e mesa de corte)
    $('#deck-clear', bar).onclick = () => clearAllGcsAndOverlays();
    deckSig = null;
    const dmLabel = $('#deck-media .deck-lbl', bar);
    if (dmLabel) {
      const openPlayout = () => openSideTab('playout');
      dmLabel.onclick = openPlayout;
      dmLabel.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPlayout();
        }
      };
    }
  }
  // Widgets de tela (relógio/clima/previsão) direto no deck: um clique põe/tira do PGM como overlay.
  try {
    const wgBox = $('#deck-wg', bar);
    if (wgBox) {
      const wgIcons = {
        clock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
        weather: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H9a5 5 0 1 1 .9-9.9 6 6 0 0 1 11.4 2.4A3.5 3.5 0 0 1 17.5 19Z"/></svg>',
        forecast: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></svg>',
      };
      const wgLabels = { clock: 'Relógio', weather: 'Clima', forecast: '3 dias' };
      const items = (widgets?.deckItems?.() || []).filter((x) => /^(clock|weather|forecast)$/.test(x.id));
      wgBox.innerHTML = `<span class="deck-lbl">Tela</span><div class="deck-wg-body">${items.map((x) =>
        `<button class="btn sm ${x.on ? 'primary' : ''}" data-wg-toggle="${esc(x.id)}" title="${x.on ? 'Tirar do PGM' : 'Pôr no PGM como overlay'}">${wgIcons[x.id] || ''}<span>${esc(wgLabels[x.id] || x.label)}</span></button>`).join('')}
      <button class="btn sm icon ghost" data-wg-open title="Abrir painel de widgets" aria-label="Abrir painel de widgets"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg></button></div>`;
      wgBox.querySelectorAll('[data-wg-toggle]').forEach((b) => {
        b.onclick = () => { widgets.deckToggle(b.dataset.wgToggle); renderGcBar(); };
      });
      wgBox.querySelector('[data-wg-open]')?.addEventListener('click', () => openSideTab('widgets'));
    }
  } catch (e) { console.warn('[gcbar] falha ao montar widgets no deck:', e); }
  const all = S.banners;
  const pick = all;
  if (S.activeBanner && S.activeBanner !== gcLastOn && pick.some((b) => b.id === S.activeBanner)) gcSel = S.activeBanner; // segue o GC que entrou no ar
  gcLastOn = S.activeBanner || null;
  if (!pick.some((b) => b.id === gcSel)) gcSel = (pick.some((b) => b.id === S.activeBanner) && S.activeBanner) || pick[0]?.id || null;
  const opt = (b) => `<option value="${b.id}" ${b.id === gcSel ? 'selected' : ''}>${S.activeBanner === b.id ? '● ' : ''}${esc(b.title)}${b.subtitle ? ' — ' + esc(b.subtitle) : ''}</option>`;
  const news = all.filter((b) => b.style === 'news');
  const other = all.filter((b) => b.style !== 'news');
  const groups = [
    ['Jornal', news],
    ['Meus GCs', other],
  ].filter(([, l]) => l.length);
  const selOn = !!gcSel && S.activeBanner === gcSel;
  $('.deck-gc-body', bar).innerHTML = `
    <button class="btn danger sm gc-off-btn" id="gc-off" title="${on ? 'Tira o GC/banner da tela agora' : 'Nada no ar agora'}" ${on ? '' : 'disabled'}><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg><span class="deck-txt">Tirar</span></button>
    ${S.activeBanner === 'gc:air' ? `<span class="gc-pill on gc-air-tpl" title="Template Studio no ar"><i></i><span>${esc(S.activeBannerTitle || 'Template no ar')}</span></span>` : ''}
    ${pick.length
      ? `<div class="gc-strip-pills" role="list" aria-label="GCs cadastrados">${pick.map((b) => {
        const isOn = S.activeBanner === b.id;
        return `<button type="button" class="gc-pill ${isOn ? 'on' : ''}" data-gc-pill="${esc(b.id)}" title="${esc(b.title)}${b.subtitle ? ' — ' + esc(b.subtitle) : ''}${isOn ? ' · clique para tirar do ar' : ' · clique para pôr no ar'}"><i style="background:${esc(b.color || S.brand.color || '#7c5cff')}"></i><span>${esc(b.title)}</span></button>`;
      }).join('')}</div>
          <select class="input deck-sel gc-sel" id="gc-sel" title="Escolher GC cadastrado (${pick.length})" aria-label="Escolher GC">
            ${groups.length > 1 ? groups.map(([lbl, l]) => `<optgroup label="${lbl}">${l.map(opt).join('')}</optgroup>`).join('') : pick.map(opt).join('')}
          </select>
          <button class="btn sm ${selOn ? 'onair' : 'primary'}" id="gc-go" title="${selOn ? 'Este GC já está no ar (clique para tirar)' : 'Mandar o GC escolhido para a tela'}">${selOn ? '<svg width="8" height="8" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><circle cx="6" cy="6" r="5"/></svg><span>No ar</span>' : '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>Mandar</span>'}</button>`
      // Texto curto: a frase inteira era cortada pelo deck a 1366 px; a instrução vive no title.
      : '<span class="hint deck-empty" title="Sem GCs cadastrados — cadastre em Grafismo ou use ＋">Sem GCs cadastrados</span>'
    }
    <button class="btn sm icon" id="gc-quick" title="Banner rápido: escreva e mande na hora" aria-label="Banner rápido"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg></button>`;
  $('#gc-off', bar)?.addEventListener('click', () => S.activeBanner && toggleBanner(S.activeBanner));
  $$('.gc-pill[data-gc-pill]', bar).forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.gcPill;
      if (!id) return;
      gcSel = id;
      if (S.activeBanner === id) return toggleBanner(id);
      if (S.activeBanner) toggleBanner(S.activeBanner);
      toggleBanner(id);
    });
  });
  const sel = $('#gc-sel', bar);
  if (sel)
    sel.onchange = () => {
      gcSel = sel.value;
      renderGcBar();
    };
  const go = $('#gc-go', bar);
  if (go)
    go.onclick = () => {
      if (!gcSel) return;
      if (S.activeBanner === gcSel) return toggleBanner(gcSel);
      if (S.activeBanner) toggleBanner(S.activeBanner);
      toggleBanner(gcSel);
    };
  $('#gc-quick', bar).onclick = gcQuick;
  dsk?.renderDeck();
  productionScenes?.refreshGfx?.();
  tickDeck();
}

// ---- parte de mídia da barra: reconstrói só quando a lista muda; o resto é atualizado no lugar ----
var deckSig = null;
var gcSel = null; // GC escolhido no dropdown da barra
var gcLastOn = null;
var deckSel = null;
var deckPickT = 0;
function activeAirPlaylist() {
  const isPlWithItems = (id) => {
    const s = id ? S.sources.get(id) : null;
    return s && s.kind === 'media' && s.isPlaylist && s.playlist?.items?.length ? s : null;
  };
  const takePl = isPlWithItems(S.take);
  if (takePl) return takePl;
  if (S.take === null || !S.take) {
    const staged = (S.stage || []).map(isPlWithItems).filter(Boolean);
    if (staged.length) return staged.find((x) => x.el && !x.el.paused) || staged[0];
    const pgmSc = (S.brand?.scenes || []).find((sc) => sc && sc.id === S.programSceneId);
    const scPls = (pgmSc?.stage || []).map((it) => isPlWithItems(it?.id)).filter(Boolean);
    if (scPls.length) return scPls.find((x) => x.el && !x.el.paused) || scPls[0];
  }
  if (!mediaList().length) {
    const anyPls = (window.__castdeck?.scenePlaylists?.listPlaylists?.() || []).filter((p) => p.playlist?.items?.length);
    if (anyPls.length) return anyPls.find((x) => x.el && !x.el.paused) || anyPls[0];
  }
  return null;
}

function tickDeck() {
  if (document.hidden) return;
  const box = $('#gcbar .deck-media-body');
  if (!box) return;
  const deckEl = $('#deck-media');

  // Quando uma Playlist está NO AR, a barra PLAYOUT comanda os itens DENTRO dessa Playlist!
  const airPl = activeAirPlaylist();
  if (airPl && airPl.playlist?.items?.length) {
    const spl = window.__castdeck?.scenePlaylists;
    const items = airPl.playlist.items;
    const actIdx = Math.max(0, Math.min(items.length - 1, Number(airPl.playlist.activeIdx) || 0));
    deckEl?.classList.remove('is-empty');
    deckEl?.classList.add('is-playlist');
    const sig = `PL|${airPl.id}|${airPl.label}|` + items.map((it, i) => `${i}:${it.id}:${it.name}`).join(',');
    if (sig !== deckSig) {
      deckSig = sig;
      box.innerHTML = `<select class="input deck-sel" id="dm-sel" title="Itens da Playlist no ar — clique para trocar de vídeo">${items.map((it, i) => `<option value="pl:${i}">${esc(airPl.label)} · ${i + 1}/${items.length} · ${esc(it.name)}</option>`).join('')}</select>
         <button class="btn sm icon" id="dm-prev" title="Vídeo anterior da Playlist">⏮</button>
         <button class="btn sm icon primary" id="dm-play" title="Tocar/Pausar"></button>
         <button class="btn sm icon" id="dm-next" title="Próximo vídeo da Playlist">⏭</button>
         <div class="dm-prog" id="dm-prog" title="Clique para ir a um ponto"><b class="dm-trim-win" id="dm-trim-win" hidden></b><i></i></div>
         <span class="dm-time" id="dm-time">0:00</span>
         <button class="btn sm ghost dm-trim-btn" id="dm-in" title="Marcar ponto IN na posição atual">IN</button>
         <button class="btn sm ghost dm-trim-btn" id="dm-out" title="Marcar ponto OUT na posição atual">OUT</button>
         <button class="btn sm ghost dm-trim-btn" id="dm-trim-clr" title="Limpar IN/OUT" hidden>✕</button>
         <input type="range" class="dm-vol is-vert" id="dm-vol" min="0" max="2" step="0.01" aria-orientation="vertical" title="Volume (0–200%)">
         <button class="btn sm" id="dm-stage" title="Abrir painel da Playlist">☰ Lista</button>`;
      $('#dm-sel', box).onchange = (e) => {
        const idx = Number(String(e.target.value).replace(/^pl:/, ''));
        if (Number.isFinite(idx)) spl?.playIndex?.(airPl.id, idx, { autoplay: true });
        tickDeck();
      };
      $('#dm-prev', box).onclick = () => { spl?.step?.(airPl.id, -1); tickDeck(); };
      $('#dm-next', box).onclick = () => { spl?.step?.(airPl.id, 1); tickDeck(); };
      $('#dm-play', box).onclick = () => {
        if (airPl.el?.ended) spl?.playIndex?.(airPl.id, actIdx, { autoplay: true });
        else spl?.togglePlay?.(airPl.id);
        tickDeck();
      };
      $('#dm-prog', box).onclick = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (airPl.el?.duration && r.width > 0) safeSeek(airPl.el, ((e.clientX - r.left) / r.width) * airPl.el.duration);
      };
      $('#dm-in', box).onclick = () => { spl?.markIn?.(airPl.id); tickDeck(); };
      $('#dm-out', box).onclick = () => { spl?.markOut?.(airPl.id); tickDeck(); };
      $('#dm-trim-clr', box).onclick = () => { spl?.clearTrim?.(airPl.id); tickDeck(); };
      $('#dm-vol', box).oninput = (e) => mixer.setVolume(airPl.id, +e.target.value);
      $('#dm-stage', box).onclick = () => spl?.openManager?.(airPl.id);
    }
    const el = airPl.el;
    const sel = $('#dm-sel', box);
    if (sel && document.activeElement !== sel) sel.value = `pl:${actIdx}`;
    const play = $('#dm-play', box);
    const pst = el?.ended ? 'ended' : el?.paused ? 'paused' : 'playing';
    const icon = el?.ended ? '↻' : el?.paused ? icons.play : '⏸';
    if (play && play.dataset.st !== pst) {
      play.dataset.st = pst;
      play.innerHTML = icon;
      play.title = el?.ended ? 'Repetir' : el?.paused ? 'Tocar' : 'Pausar';
    }
    const curDur = Number(el?.duration) || Number(items[actIdx]?.duration) || 0;
    const curTime = Number(el?.currentTime) || 0;
    const bar = $('#dm-prog i', box);
    if (bar) bar.style.width = curDur ? `${Math.min(100, (curTime / curDur) * 100)}%` : '0%';
    const tm = $('#dm-time', box);
    if (tm) tm.textContent = `${fmtClock(curTime)} / ${fmtClock(curDur)}`;
    const curIt = items[actIdx];
    const tIn = Math.max(0, Number(curIt?.inSec) || 0);
    const tOut = Number(curIt?.outSec) || 0;
    const tWin = $('#dm-trim-win', box);
    if (tWin) {
      if (curDur > 0 && (tIn > 0 || tOut > tIn)) {
        const l = Math.max(0, Math.min(100, (tIn / curDur) * 100));
        const r = tOut > tIn ? Math.max(l, Math.min(100, (tOut / curDur) * 100)) : 100;
        tWin.style.left = `${l}%`;
        tWin.style.width = `${Math.max(0.5, r - l)}%`;
        tWin.hidden = false;
      } else tWin.hidden = true;
    }
    $('#dm-in', box)?.classList.toggle('on', tIn > 0);
    $('#dm-out', box)?.classList.toggle('on', tOut > tIn);
    const clr = $('#dm-trim-clr', box);
    if (clr) clr.hidden = !(tIn > 0 || tOut > tIn);
    const vol = $('#dm-vol', box);
    if (vol && document.activeElement !== vol) vol.value = mixer.sources.get(airPl.id)?.volume ?? 1;
    deckEl?.classList.toggle('playing', !!el && !el.paused);
    return;
  }

  deckEl?.classList.remove('is-playlist');
  const list = mediaList();
  deckEl?.classList.toggle('is-empty', !list.length);
  const playing = list.find((x) => !x.el.paused);
  // Operabilidade: o mini player segue o que está NA TELA MAIOR, como antes.
  // Take de mídia > palco (Cena) > prévia. A fila define a ordem; a tela define a seleção.
  const mediaId = (id) => (id && S.sources.get(id)?.kind === 'media' && !S.sources.get(id)?.isPlaylist ? id : null);
  let focused = mediaId(S.take);
  if (!focused && S.take === null) {
    const staged = S.stage.map(mediaId).filter(Boolean);
    focused = staged.find((id) => S.sources.get(id)?.el && !S.sources.get(id).el.paused) || staged[0] || null;
  }
  focused ||= mediaId(S.pvw);
  if (Date.now() - deckPickT > 10000) {
    if (focused) deckSel = focused;
    else if (playing) deckSel = playing.id;
  }
  if (!list.some((x) => x.id === deckSel)) deckSel = list[0]?.id || null;
  const sig = list.map((x) => x.id + '|' + x.label).join(',');
  if (sig !== deckSig) {
    deckSig = sig;
    box.innerHTML = list.length
      ? `<select class="input deck-sel" id="dm-sel" title="Fila do Playout — escolher vídeo/áudio">${list.map((x, i) => `<option value="${x.id}">${`${i + 1}/${list.length}`} · ${esc(String(x.label).replace(/^[^\p{L}\p{N}]+/u, ''))}</option>`).join('')}</select>
         <button class="btn sm icon" id="dm-prev" title="Anterior">⏮</button>
         <button class="btn sm icon primary" id="dm-play" title="Tocar/Pausar"></button>
         <button class="btn sm icon" id="dm-next" title="Próximo">⏭</button>
         <div class="dm-prog" id="dm-prog" title="Clique para ir a um ponto"><b class="dm-trim-win" id="dm-trim-win" hidden></b><i></i></div>
         <span class="dm-time" id="dm-time">0:00</span>
         <button class="btn sm ghost dm-trim-btn" id="dm-in" title="Marcar ponto IN na posição atual">IN</button>
         <button class="btn sm ghost dm-trim-btn" id="dm-out" title="Marcar ponto OUT na posição atual">OUT</button>
         <button class="btn sm ghost dm-trim-btn" id="dm-trim-clr" title="Limpar IN/OUT" hidden>✕</button>
         <input type="range" class="dm-vol is-vert" id="dm-vol" min="0" max="2" step="0.01" aria-orientation="vertical" title="Volume (0–200%)">
         <button class="btn sm" id="dm-stage" title="Colocar/tirar do palco"></button>`
      : `<span class="hint deck-empty">Nenhum vídeo ou áudio</span><button class="btn sm" id="dm-add" title="Adicionar vídeos, áudios ou imagens"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg><span>Adicionar</span></button>`;
    if (!list.length) {
      $('#dm-add', box).onclick = () => openMediaAdd();
      return;
    }
    const cur = () => S.sources.get(deckSel);
    $('#dm-sel', box).onchange = (e) => {
      deckSel = e.target.value;
      deckPickT = Date.now();
      tickDeck();
    };
    $('#dm-play', box).onclick = () => {
      const s = cur();
      if (!s) return;
      if (s.el.ended) {
        s.el.currentTime = 0;
        playMedia(s.id);
      } else if (s.el.paused) playMedia(s.id);
      else s.el.pause();
    };
    const step = (dir) => {
      const s = cur();
      if (!s) return;
      const wasPlaying = !s.el.paused;
      const l = mediaList();
      const n = (l.findIndex((x) => x.id === s.id) + dir + l.length) % l.length;
      if (wasPlaying) {
        s.el.pause();
        l[n].el.currentTime = 0;
        playMedia(l[n].id);
      }
      deckSel = l[n].id;
      tickDeck();
    };
    $('#dm-prev', box).onclick = () => step(-1);
    $('#dm-next', box).onclick = () => step(1);
    $('#dm-prog', box).onclick = (e) => {
      const s = cur();
      const r = e.currentTarget.getBoundingClientRect();
      if (s?.el.duration && r.width > 0) safeSeek(s.el, ((e.clientX - r.left) / r.width) * s.el.duration);
    };
    $('#dm-stage', box).onclick = () => {
      const s = cur();
      if (s) toggleStage(s.id);
      if (tabOpen('media')) updateMediaRows();
    };
    $('#dm-in', box).onclick = () => { const s = cur(); if (s) markMediaIn(s.id); tickDeck(); };
    $('#dm-out', box).onclick = () => { const s = cur(); if (s) markMediaOut(s.id); tickDeck(); };
    $('#dm-trim-clr', box).onclick = () => { const s = cur(); if (s) clearMediaTrim(s.id); tickDeck(); };
    $('#dm-vol', box).oninput = (e) => {
      const s = cur();
      if (s) mixer.setVolume(s.id, +e.target.value);
    };
  }
  const s = S.sources.get(deckSel);
  if (!s) return;
  const el = s.el;
  const sel = $('#dm-sel', box);
  if (sel && document.activeElement !== sel) sel.value = s.id;
  const play = $('#dm-play', box);
  const pst = el.ended ? 'ended' : el.paused ? 'paused' : 'playing';
  const icon = el.ended ? '↻' : el.paused ? icons.play : '⏸';
  if (play.dataset.st !== pst) {
    play.dataset.st = pst;
    play.innerHTML = icon;
    play.title = el.ended ? 'Repetir' : el.paused ? 'Tocar' : 'Pausar';
  }
  $('#dm-prog i', box).style.width = el.duration ? `${(el.currentTime / el.duration) * 100}%` : '0%';
  $('#dm-time', box).textContent = `${fmtClock(el.currentTime)} / ${fmtClock(el.duration)}`;
  const rMk = mediaMarkOf(s.id);
  const rWin = $('#dm-trim-win', box);
  if (rWin) {
    if (el.duration > 0 && rMk) {
      const l = Math.max(0, Math.min(100, (rMk.inSec / el.duration) * 100));
      const r = rMk.outSec > rMk.inSec ? Math.max(l, Math.min(100, (rMk.outSec / el.duration) * 100)) : 100;
      rWin.style.left = `${l}%`;
      rWin.style.width = `${Math.max(0.5, r - l)}%`;
      rWin.hidden = false;
    } else rWin.hidden = true;
  }
  $('#dm-in', box)?.classList.toggle('on', !!(rMk && rMk.inSec > 0));
  $('#dm-out', box)?.classList.toggle('on', !!(rMk && rMk.outSec > rMk.inSec));
  const rClr = $('#dm-trim-clr', box);
  if (rClr) rClr.hidden = !rMk;
  const onStage = S.stage.includes(s.id);
  const onAir = S.take === s.id;
  const sb = $('#dm-stage', box);
  const txt = onAir ? 'No ar' : onStage ? 'No palco' : 'Pôr no palco';
  if (sb.dataset.src !== txt) { sb.dataset.src = txt; sb.textContent = txt; }
  sb.hidden = false; // áudio também vai ao palco (o compositor desenha o visualizador animado)
  sb.classList.toggle('on', onStage);
  sb.classList.toggle('live', onAir);
  const vol = $('#dm-vol', box);
  if (document.activeElement !== vol) vol.value = mixer.sources.get(s.id)?.volume ?? 1;
  deckEl?.classList.toggle('playing', !el.paused);
  if (tabOpen('playout')) updatePlayout();
}

async function gcQuick(initialMode = 'tpl') {
  if (gcDesigner?.openQuickCreator) {
    return gcDesigner.openQuickCreator({
      initialMode,
      simpleFieldsHtml: (b) => bannerFields(b),
      readSimpleFields: (root) => readBannerFields(root),
      onSave: (item, { showNow } = {}) => {
        S.banners.push(item);
        saveStudio();
        renderGcBar();
        if (tabOpen('banners')) renderBannersPanel();
        if (showNow) {
          if (S.activeBanner) toggleBanner(S.activeBanner);
          toggleBanner(item.id);
          toast(`GC “${item.title}” cadastrado e no ar.`, 'ok');
        } else {
          toast(`GC “${item.title}” cadastrado na fita.`, 'ok');
        }
      },
      onShowTemp: (item) => {
        if (S.activeBanner) toggleBanner(S.activeBanner);
        toggleBanner('quick:gc', item);
        toast(`GC “${item.title}” exibido agora (não cadastrado).`);
      },
    });
  }
  // Fallback mínimo caso o Template Studio ainda não esteja carregado
  const res = await modal(
    `<h3>Novo GC</h3><div id="gq-simple">${bannerFields({ style: 'bar', pos: 'bl', dur: 10 })}</div>
     <div class="modal-actions">
       <button class="btn ghost sm" id="gq-temp" style="margin-right:auto">Só mostrar agora</button>
       <button class="btn" data-close>Cancelar</button>
       <button class="btn primary" id="gq-save">✓ Cadastrar GC</button>
     </div>`,
    {
      onMount(m, close) {
        const go = (action) => {
          const f = readBannerFields($('#gq-simple', m));
          if (!f.title) return $('#bf-title', m)?.focus();
          close({ action, f });
        };
        $('#gq-save', m).onclick = () => go('save');
        $('#gq-temp', m).onclick = () => go('temp');
        $('#bf-title', m)?.focus();
      },
    },
  );
  if (!res) return;
  if (res.action === 'temp') {
    if (S.activeBanner) toggleBanner(S.activeBanner);
    toggleBanner('quick:gc', res.f);
    return;
  }
  S.banners.push({ id: 'bn-' + Math.random().toString(36).slice(2, 9), ...res.f });
  saveStudio();
  renderGcBar();
  if (tabOpen('banners')) renderBannersPanel();
  toast(`GC “${res.f.title}” cadastrado na fita.`, 'ok');
}

// alterna entre os banners salvos (um por vez) a cada N segundos
function applyBannerRotation() {
  clearInterval(rotateTimer);
  const r = S.brand.bannerRotate;
  if (!r?.on) return;
  let i = -1;
  rotateTimer = setInterval(() => {
    if (!S.banners.length) return;
    i = (i + 1) % S.banners.length;
    const bn = S.banners[i];
    S.activeBanner = null;
    toggleBanner(bn.id);
  }, Math.max(5, r.secs) * 1000);
}
function renderChatPanel() {
  const p = $('#panel-chat');
  const isFloating = !!p.closest?.('.fw') || !!p.closest?.('.fw-popout-root') || p.classList.contains('fw-panel') || !!floatWins?.has?.('chat');
  p.innerHTML = `
    <div class="chat">
      ${!isFloating
      ? `<div class="chat-top-bar" style="display:flex;justify-content:flex-end;align-items:center;padding:0 0 6px">
              <button class="btn sm ghost" id="chat-btn-float" title="Destacar este painel em uma janela flutuante com botão de fixar no topo (📌)">
                <span>⧉ Destacar chat</span>
              </button>
            </div>`
      : ''
    }
      <div class="chat-log" id="chat-log">${S.chat.length ? '' : '<div class="empty">Chat privado do estúdio (host + convidados). Não vai ao ar, a menos que você clique em “Mostrar”.</div>'}</div>
      <form class="chat-form" id="chat-form"><input class="input" id="chat-input" placeholder="Mensagem…" maxlength="500" autocomplete="off" aria-label="Mensagem do chat"><button class="btn primary icon" type="submit" title="Enviar mensagem" aria-label="Enviar mensagem">${icons.up}</button></form>
    </div>`;
  const btnFloat = $('#chat-btn-float', p);
  if (btnFloat) {
    btnFloat.onclick = () => (floatWins?.has('chat') ? floatWins.close('chat') : detachCurrent('chat'));
  }
  const log = $('#chat-log', p);
  for (const m of S.chat) log.append(chatEl(m));
  log.scrollTop = log.scrollHeight;
  $('#chat-form', p).onsubmit = (e) => {
    e.preventDefault();
    const inp = $('#chat-input', p);
    const text = inp.value.trim();
    if (!text) return;
    sig.send({ type: 'chat', text });
    inp.value = '';
  };
}

function chatEl(m) {
  const el = h(`<div class="msg ${m.role === 'host' ? 'host' : ''}"><b>${esc(m.name)}</b><p>${esc(m.text)}</p>
    <button class="btn sm show ${S.activeBanner === 'chat:' + m.id ? 'primary' : ''}">${S.activeBanner === 'chat:' + m.id ? 'Ocultar' : 'Mostrar'}</button></div>`);
  el.querySelector('.show').onclick = () => toggleBanner('chat:' + m.id, { title: m.name, subtitle: m.text, style: 'card', pos: 'bl' });
  return el;
}

function addChat(m) {
  widgets?.onChatMessage({ key: `room:${m.id || m.name}`, text: m.text });
  if (m.role !== 'host' && typeof m.text === 'string' && m.text.includes('Chamando o diretor')) {
    toast(`✋ ${m.name || 'Convidado'} está chamando o diretor!`, 'warn');
    try { mixer?.resume?.(); mixer?.beep?.(); } catch {}
  }
  S.chat.push(m);
  if (S.chat.length > 300) S.chat.shift();
  if (tabOpen('chat')) {
    const log = $('#chat-log');
    if (S.chat.length === 1) log.innerHTML = '';
    log.append(chatEl(m));
    log.scrollTop = log.scrollHeight;
  } else if (m.role !== 'host') {
    S.unread++;
    updateUnread();
  }
}

function updateUnread() {
  $$('.chat-count').forEach((c) => {
    c.hidden = !S.unread;
    c.textContent = S.unread;
  });
}

function intercomGuests() {
  return [...S.guests.values()].filter((g) => !g.removed && (g.cam || g.state?.intercom === true || S.sources.has(`${g.id}:cam:audio`) || S.sources.has(`${g.id}:cam`)));
}

function intercomGroups() {
  const io = S.intercom;
  if (!Array.isArray(io.groups) || !io.groups.length) {
    io.groups = [
      { id: 'prod', name: 'Produção' },
      { id: 'cam', name: 'Câmeras' },
      { id: 'rep', name: 'Reportagem' },
      { id: 'guest', name: 'Convidados' },
    ];
  }
  if (!io.groups.some((g) => g.id === 'prod')) io.groups.unshift({ id: 'prod', name: 'Produção' });
  if (!io.groups.some((g) => g.id === 'guest')) io.groups.push({ id: 'guest', name: 'Convidados' });
  return io.groups;
}
function intercomGroupOf(g) {
  const custom = S.intercom.groupOf?.[g.id];
  const groups = intercomGroups();
  if (custom && groups.some((x) => x.id === custom)) return custom;
  const chosen = g.state?.intercomGroup;
  if (chosen && groups.some((x) => x.id === chosen)) return chosen;
  if (!g.cam) return 'guest';
  return g.state?.intercomRole === 'reporter' ? 'rep' : 'cam';
}
function intercomName(g) {
  const custom = S.intercom.names?.[g.id];
  return String(custom || g.name || 'Participante').trim().slice(0, 40) || 'Participante';
}
function intercomGroupName(id) {
  return intercomGroups().find((g) => g.id === id)?.name || 'Grupo';
}

function intercomSourceId(g) {
  return `${g.id}:cam:audio`;
}

function intercomTalkIds(key) {
  const all = intercomGuests();
  if (S.intercom.solo) return all.filter((g) => g.id === S.intercom.solo).map((g) => g.id);
  if (key === 'all') return all.map((g) => g.id);
  return all.filter((g) => intercomGroupOf(g) === key).map((g) => g.id);
}

function intercomApplyListen() {
  for (const g of intercomGuests()) {
    mixer.setIntercomListen(intercomSourceId(g), S.intercom.listen[g.id] !== false);
  }
}
function intercomToggleSolo(id) {
  const io = S.intercom;
  if (io.solo === id) {
    io.solo = null;
    if (io._soloListen && typeof io._soloListen === 'object') io.listen = { ...io._soloListen };
    delete io._soloListen;
    intercomApplyListen();
    toast?.('Modo solo encerrado.', 'info');
  } else {
    intercomSetTalk(Object.keys(io.talk || {}), false);
    io._soloListen = { ...(io.listen || {}) };
    io.solo = id;
    for (const g of intercomGuests()) io.listen[g.id] = g.id === id;
    intercomApplyListen();
    const who = intercomName(intercomGuests().find((g) => g.id === id) || {});
    toast?.('Modo solo: ' + who + '. Só esta pessoa recebe e é ouvida.', 'ok');
  }
  renderIntercomPanel();
  paintIntercomMini();
}

function intercomSetTalk(ids, on) {
  if (on) mixer?.resume?.();
  for (const id of ids) {
    if (S.intercom.solo && id !== S.intercom.solo) continue;
    if (on) S.intercom.talk[id] = true;
    else delete S.intercom.talk[id];
    const g = S.guests.get(id);
    if (g?.cam) {
      mixer.setIfbTalk(id, on);
      // avisa o celular (UI dele mostra "diretor falando")
      try { sig.send({ type: 'control', to: id, action: 'ifb-talk', data: { on: !!on } }); } catch { }
    } else mixer.setIntercomTalk(id, on);
  }
}

function intercomReleaseAll({ force = false } = {}) {
  if (!force && S.intercom?.latch) return;
  intercomSetTalk(Object.keys(S.intercom.talk), false);
  document.querySelectorAll('#panel-intercom .ic-key.on, #panel-intercom .ic-ptt.on, #panel-intercom .ic-person-ptt.on').forEach((b) => b.classList.remove('on'));
  document.querySelectorAll('#panel-intercom .ic-person.ic-talking').forEach((b) => b.classList.remove('ic-talking'));
  document.querySelector('#icm-ptt')?.classList.remove('on');
}

window.addEventListener('blur', () => intercomReleaseAll({ force: false }));
document.addEventListener('visibilitychange', () => { if (document.hidden) intercomReleaseAll({ force: false }); });
setInterval(() => {
  const bar = $('#ic-mic-bar');
  if (!bar || !tabOpen('intercom')) return;
  const pttActive = Object.keys(S.intercom?.talk || {}).length > 0;
  if (!pttActive) {
    bar.style.width = '0%';
    return;
  }
  const pre = mixer?.micPreLevelDb?.();
  const db = Number.isFinite(pre?.peak) ? pre.peak : (mixer?.levelDb?.('host:mic')?.peak ?? -90);
  const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  bar.style.width = `${pct}%`;
}, 120);

async function showIntercomLink() {
  let sys = S.system;
  try { sys = await api('/system'); } catch { }
  const key = encodeURIComponent(S.intercomKey || S.outKey || '');
  const lan = (sys.lan || [])[0];
  const tunnel = sys.tunnel?.url;
  const urls = [
    lan ? { title: 'Mesma rede (Wi‑Fi)', sub: 'Melhor qualidade, sem internet', url: `${lan.url}/intercom/${studioId}?k=${key}` } : null,
    tunnel ? { title: 'Internet', sub: 'De qualquer lugar (4G/5G)', url: `${tunnel}/intercom/${studioId}?k=${key}` } : null,
  ].filter(Boolean);
  await modal(
    `<h3>Link do intercom</h3>
     <p class="sub">Quem receber este link entra como câmera/repórter de áudio. A chave do estúdio é obrigatória.</p>
     <div class="camqr">${urls.length ? urls.map((x) => `<div class="camqr-card">
       <div class="camqr-head"><span>${x.title === 'Internet' ? '🌐' : '📶'}</span><div><strong>${esc(x.title)}</strong><small>${esc(x.sub)}</small></div></div>
       <div class="camqr-code">${qrSvg(x.url)}</div><code class="camqr-url" title="${esc(x.url)}">${esc(x.url)}</code>
       <div class="camqr-actions"><button class="btn sm" data-ic-copy="${esc(x.url)}">${icons.copy} Copiar</button><a class="btn sm ghost" href="${esc(x.url)}" target="_blank" rel="noopener">Abrir</a></div>
     </div>`).join('') : '<p class="hint">Nenhum link disponível. Verifique a rede local e o túnel em Painel → Conexão.</p>'}</div>
     <p class="hint">No celular, use fone. O microfone começa fechado; segure o PTT para falar.</p>
     <div class="modal-actions"><button class="btn primary" data-close>Pronto</button></div>`,
    { onMount: (m) => m.querySelectorAll('[data-ic-copy]').forEach((b) => (b.onclick = () => copyText(b.dataset.icCopy))) },
  );
}

let intercomMiniEl = null;

function intercomMiniCams() {
  return [...S.sources.values()].filter((s) => s.kind === 'camera').slice(0, 8);
}

function intercomMiniTalk(ids, on) {
  intercomSetTalk(ids, on);
  const btn = intercomMiniEl?.querySelector('#icm-ptt');
  if (btn) btn.classList.toggle('on', Object.keys(S.intercom.talk || {}).length > 0);
}

function ensureIntercomMini() {
  if (intercomMiniEl) return intercomMiniEl;
  const el = document.createElement('div');
  el.id = 'intercom-mini';
  el.className = 'ic-mini';
  el.hidden = true;
  el.innerHTML = `<div class="ic-mini-head" id="icm-drag" title="Arraste para mover"><span class="ic-mini-dot"></span><b>INTERCOM + CORTE</b><button type="button" class="ic-mini-x" data-icm-close aria-label="Fechar mini intercom">×</button></div>
    <button type="button" class="ic-mini-ptt" id="icm-ptt">SEGURE PARA FALAR</button>
    <div class="ic-mini-row"><button type="button" class="ic-mini-btn" id="icm-latch">Travar PTT</button><button type="button" class="ic-mini-btn" id="icm-open">Painel</button></div>
    <div class="ic-mini-label">CORTE RÁPIDO</div><div class="ic-mini-cams" id="icm-cams"></div>`;
  document.body.append(el);
  intercomMiniEl = el;
  const ptt = el.querySelector('#icm-ptt');
  const off = () => {
    if (S.intercom.latch) return;
    intercomMiniTalk(Object.keys(S.intercom.talk || {}), false);
  };
  ptt.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const list = intercomTalkIds('all');
    if (!list.length) {
      toast('Nenhum participante conectado no intercom. Abra o Link/QR para chamar a equipe.', 'info');
      return;
    }
    if (S.intercom.latch) {
      const on = !Object.keys(S.intercom.talk || {}).length;
      intercomMiniTalk(list, on);
    } else {
      try { ptt.setPointerCapture(e.pointerId); } catch { }
      intercomMiniTalk(list, true);
    }
  });
  ptt.addEventListener('pointerup', off);
  ptt.addEventListener('pointercancel', off);
  ptt.addEventListener('lostpointercapture', off);
  el.querySelector('#icm-latch').onclick = () => {
    S.intercom.latch = !S.intercom.latch;
    if (!S.intercom.latch) intercomReleaseAll({ force: true });
    paintIntercomMini();
    if (tabOpen('intercom')) renderIntercomPanel();
  };
  el.querySelector('#icm-open').onclick = () => {
    const st = $('.studio');
    if (st && !st.classList.contains('side-mini') && !st.classList.contains('panel-open')) $('#btn-panel')?.click();
    openSideTab('intercom');
    if (window.innerWidth < 900) toggleIntercomMini(false);
  };
  el.querySelector('[data-icm-close]').onclick = () => toggleIntercomMini(false);
  el.querySelector('#icm-cams').onclick = (e) => {
    const b = e.target.closest('[data-mini-cut]');
    if (!b || !S.sources.has(b.dataset.miniCut)) return;
    if (!S.switcher) switcher?.toggle();
    switcher?.cutTo(b.dataset.miniCut);
    paintIntercomMini();
  };
  // posição arrastável
  try {
    const pos = JSON.parse(localStorage.getItem('castdeck.intercomMiniPos') || 'null');
    if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) {
      el.style.left = `${Math.max(0, Math.min(innerWidth - 260, pos.left))}px`;
      el.style.top = `${Math.max(0, Math.min(innerHeight - 160, pos.top))}px`;
      el.style.bottom = 'auto';
      el.style.right = 'auto';
    }
  } catch { }
  const head = el.querySelector('#icm-drag');
  let drag = null;
  const moveDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const left = Math.max(0, Math.min(innerWidth - el.offsetWidth, drag.left + e.clientX - drag.x));
    const top = Math.max(0, Math.min(innerHeight - el.offsetHeight, drag.top + e.clientY - drag.y));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.bottom = 'auto';
    el.style.right = 'auto';
  };
  const stopDrag = (e) => {
    if (!drag || (e?.pointerId !== undefined && e.pointerId !== drag.id)) return;
    drag = null;
    try { localStorage.setItem('castdeck.intercomMiniPos', JSON.stringify({ left: Math.round(el.offsetLeft), top: Math.round(el.offsetTop) })); } catch { }
  };
  // Os listeners ficam na window: o ponteiro pode sair do cabeçalho (ou do painel)
  // durante o arraste; pointerup no próprio cabeçalho deixava o drag "colado" no mouse.
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: el.getBoundingClientRect().left, top: el.getBoundingClientRect().top };
  });
  window.addEventListener('pointermove', moveDrag, { passive: false });
  window.addEventListener('pointerup', stopDrag);
  window.addEventListener('pointercancel', stopDrag);
  window.addEventListener('blur', () => stopDrag());
  return el;
}

function paintIntercomMini() {
  if (!intercomMiniEl || intercomMiniEl.hidden) return;
  const cams = intercomMiniCams();
  const list = intercomMiniEl.querySelector('#icm-cams');
  list.innerHTML = cams.length
    ? cams.map((s, i) => `<button type="button" class="ic-mini-cut ${S.take === s.id ? 'pgm' : S.pvw === s.id ? 'pvw' : ''}" data-mini-cut="${esc(s.id)}"><b>${i + 1}</b><span>${esc(s.label || 'Câmera')}</span></button>`).join('')
    : '<div class="ic-mini-empty">Sem câmeras</div>';
  const ptt = intercomMiniEl.querySelector('#icm-ptt');
  if (ptt) {
    const on = Object.keys(S.intercom.talk || {}).length > 0;
    const hasPeople = intercomTalkIds('all').length > 0;
    ptt.disabled = !hasPeople;
    ptt.classList.toggle('on', on);
    ptt.textContent = !hasPeople ? 'SEM PARTICIPANTES' : S.intercom.latch ? (on ? 'MIC ABERTO · CLIQUE PARA FECHAR' : 'CLIQUE PARA ABRIR O MIC') : 'SEGURE PARA FALAR';
  }
  const latch = intercomMiniEl.querySelector('#icm-latch');
  if (latch) {
    latch.classList.toggle('on', S.intercom.latch);
    latch.textContent = S.intercom.latch ? 'MIC TRAVADO' : 'Travar PTT';
  }
  const topBtn = $('#btn-intercom-mini');
  if (topBtn) topBtn.setAttribute('aria-pressed', String(!intercomMiniEl.hidden));
}

function toggleIntercomMini(force) {
  const el = ensureIntercomMini();
  const show = typeof force === 'boolean' ? force : el.hidden;
  el.hidden = !show;
  if (show) paintIntercomMini();
  const topBtn = $('#btn-intercom-mini');
  if (topBtn) topBtn.setAttribute('aria-pressed', String(show));
  $('#c-intercom')?.classList.toggle('active', show);
}

setInterval(() => { if (intercomMiniEl && !intercomMiniEl.hidden) paintIntercomMini(); }, 700);

function renderIntercomPanel() {
  const p = $('#panel-intercom');
  if (!p) return;
  const gs = intercomGuests();
  const active = Object.keys(S.intercom.talk || {}).length;
  const groups = intercomGroups();
  if (S.intercom.solo && !gs.some((g) => g.id === S.intercom.solo)) {
    S.intercom.solo = null;
    if (S.intercom._soloListen && typeof S.intercom._soloListen === 'object') S.intercom.listen = { ...S.intercom._soloListen };
    delete S.intercom._soloListen;
    intercomApplyListen();
  }
  const rows = gs.length
    ? gs.map((g) => {
      const src = S.sources.get(`${g.id}:cam`);
      const onStage = !!(src && S.stage.includes(src.id));
      const onAir = !!(src && S.take === src.id);
      const listening = S.intercom.listen[g.id] !== false;
      const grp = intercomGroupOf(g);
      const solo = S.intercom.solo === g.id;
      return `<div class="ic-person ${onAir ? 'on-air' : onStage ? 'on-stage' : ''} ${solo ? 'ic-solo-person' : ''}" data-ic-person="${esc(g.id)}">
        <span class="ic-dot ${S.intercom.talk[g.id] ? 'talk' : 'on'}"></span>
        <div class="ic-who"><b class="ic-name" contenteditable="true" spellcheck="false" data-ic-name="${esc(g.id)}" title="Clique para editar o nome">${esc(intercomName(g))}</b><small>${esc(intercomGroupName(grp))}${onAir ? ' · PGM' : onStage ? ' · palco' : ''}</small>
          <select class="input sm ic-group-mini" data-ic-group="${esc(g.id)}" title="Grupo deste participante">${groups.map((x) => `<option value="${esc(x.id)}" ${x.id === grp ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        </div>
        <button type="button" class="btn sm ${solo ? 'danger' : 'ghost'} ic-solo" data-ic-solo="${esc(g.id)}" title="Modo solo: falar e ouvir somente esta pessoa">${solo ? 'SOLO' : 'Solo'}</button>
        <button type="button" class="btn sm ic-listen ${listening ? 'on' : ''}" data-ic-listen="${esc(g.id)}" aria-pressed="${listening}">${listening ? 'Ouvindo' : 'Ouvir'}</button>
        <button type="button" class="btn sm ic-person-ptt" data-ic-ptt="${esc(g.id)}" title="Segure para falar com ${esc(intercomName(g))}">PTT</button>
      </div>`;
    }).join('')
    : '<div class="ic-empty">Nenhum celular/câmera conectado. Use <b>Link/QR</b> para chamar a equipe.</div>'
  p.innerHTML = `<div class="ic-head"><div><b>Intercom</b><small>Diretor · câmeras · reportagem</small></div><span class="ic-count ${active ? 'on' : ''}">${gs.length} conectado${gs.length === 1 ? '' : 's'}${active ? ` · ${active} falando` : ''}</span><button type="button" class="btn sm" id="ic-mini-toggle" aria-pressed="${!!document.querySelector('#intercom-mini:not([hidden])')}">Mini</button><button type="button" class="btn sm" id="ic-link">Link/QR</button></div>
    ${S.intercom.solo ? `<div class="ic-solo-bar">🎧 MODO SOLO: <b>${esc(intercomName(gs.find((g) => g.id === S.intercom.solo) || {}))}</b><button type="button" class="btn sm ghost" id="ic-solo-off">Sair do solo</button></div>` : ''}
    <div class="ic-director">
      <button type="button" class="ic-ptt" id="ic-ptt" aria-label="Segure para falar com todos">🎙<b>PTT GERAL</b><small>${S.intercom.latch ? 'clique para abrir/fechar' : 'segure para falar com todos'}</small></button>
      <div class="ic-mic"><span>MIC</span><div class="ic-meter"><i id="ic-mic-bar"></i></div><small>${S.intercom.latch ? 'PTT travado: clique para fechar' : 'Fale e solte para fechar'}</small><button type="button" class="btn sm ic-latch ${S.intercom.latch ? 'on' : ''}" id="ic-latch" aria-pressed="${S.intercom.latch}">${S.intercom.latch ? 'MIC TRAVADO' : 'Travar PTT'}</button></div>
    </div>
    <div class="ic-audio">
      <label><span>Microfone da direção (programa + intercom)</span><select class="input sm" id="ic-mic-dev"></select></label>
      <label><span>Saída do retorno (fone)</span><select class="input sm" id="ic-out-dev"></select></label>
      <button type="button" class="btn sm" id="ic-audio-test">Testar saída</button>
      <span class="ic-audio-note" id="ic-audio-note">A troca vale na hora. A saída escolhida atende ao monitor e ao intercom.</span>
    </div>
    <div class="ic-keys">
      <button type="button" class="ic-key" data-ic-talk="all"><b>TODOS</b><small>${gs.length} pessoas</small><span class="ic-key-line"></span></button>
      ${groups.map((grp) => {
    const n = intercomTalkIds(grp.id).length;
    return `<button type="button" class="ic-key ic-key-group" data-ic-talk="${esc(grp.id)}" data-ic-group-name="${esc(grp.id)}" title="Segure para falar com ${esc(grp.name)} · duplo clique renomeia"><b>${esc(grp.name)}</b><small>${n} con.${n === 1 ? '' : 's'}</small><span class="ic-key-line"></span></button>`;
  }).join('')}
      <button type="button" class="ic-key ic-key-pgm" id="ic-pgm"><b>PGM</b><small>só escuta</small><span class="ic-key-line"></span></button>
    </div>
    <div class="ic-group-tools"><button type="button" class="btn sm ghost" id="ic-group-new">+ Grupo</button><span class="hint">Cada pessoa pode ir para um grupo; duplo clique no grupo renomeia.</span></div>
    <div class="ic-people">${rows}</div>
    <div class="ic-ifb"><label class="check"><input type="checkbox" id="ic-ifb" ${S.intercom.ifb !== false ? 'checked' : ''}> <span>Enviar programa no IFB</span></label>
      <input type="range" id="ic-ifb-level" min="0" max="1" step="0.01" value="${S.intercom.ifbLevel ?? 0.18}" aria-label="Volume do programa no IFB">
      <small>Nível do programa separado do PTT.</small></div>
    <div class="ic-admin"><button type="button" class="btn sm" id="ic-unlatch">Mic Unlatch</button><button type="button" class="btn sm danger" id="ic-mute-all">Silenciar todos</button><button type="button" class="btn sm" id="ic-mic-test">Testar fone</button></div>`;

  p.querySelectorAll('[data-ic-name]').forEach((el) => {
    el.onblur = () => {
      const id = el.dataset.icName;
      const g = intercomGuests().find((x) => x.id === id);
      const name = String(el.textContent || '').trim().slice(0, 40);
      if (!g) return;
      if (name) {
        S.intercom.names = S.intercom.names || {};
        S.intercom.names[id] = name;
      } else {
        delete S.intercom.names?.[id];
      }
      el.textContent = intercomName(g);
      saveStudio?.();
      paintIntercomMini();
    };
    el.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
      if (e.key === 'Escape') { e.preventDefault(); el.textContent = intercomName(intercomGuests().find((x) => x.id === el.dataset.icName) || {}); el.blur(); }
    };
  });
  p.querySelectorAll('[data-ic-group]').forEach((sel) => {
    sel.onchange = () => {
      S.intercom.groupOf = S.intercom.groupOf || {};
      S.intercom.groupOf[sel.dataset.icGroup] = sel.value;
      saveStudio?.();
      renderIntercomPanel();
    };
  });
  p.querySelectorAll('[data-ic-solo]').forEach((b) => {
    b.onclick = () => intercomToggleSolo(b.dataset.icSolo);
  });
  $('#ic-solo-off', p)?.addEventListener('click', () => intercomToggleSolo(S.intercom.solo));
  $('#ic-group-new', p)?.addEventListener('click', async () => {
    const name = await promptDialog('Nome do novo grupo do intercom:', 'Equipe', { ok: 'Criar', maxLength: 30 });
    if (!name || !name.trim()) return;
    intercomGroups().push({ id: 'g' + Date.now().toString(36), name: name.trim().slice(0, 30) });
    saveStudio?.();
    renderIntercomPanel();
  });
  p.querySelectorAll('[data-ic-group-name]').forEach((b) => {
    b.addEventListener('dblclick', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const grp = intercomGroups().find((x) => x.id === b.dataset.icGroupName);
      if (!grp) return;
      const name = await promptDialog('Nome do grupo:', grp.name, { ok: 'Salvar', maxLength: 30 });
      if (!name || !name.trim()) return;
      grp.name = name.trim().slice(0, 30);
      saveStudio?.();
      renderIntercomPanel();
    });
  });
  const idsFor = (key) => intercomTalkIds(key);
  const hold = (btn, ids) => {
    let pointer = null;
    const paint = () => {
      const list = ids();
      for (const id of list) p.querySelector(`[data-ic-person="${CSS.escape(id)}"]`)?.classList.add('ic-talking');
      btn.classList.add('on');
    };
    const off = () => {
      if (S.intercom.latch) return;
      if (pointer === null) return;
      pointer = null;
      intercomSetTalk(ids(), false);
      btn.classList.remove('on');
      p.querySelectorAll('.ic-person').forEach((row) => row.classList.remove('ic-talking'));
      p.querySelectorAll('[data-ic-talk]').forEach((b) => b.classList.remove('on'));
    };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      const list = ids();
      if (S.intercom.latch) {
        const on = !list.some((id) => S.intercom.talk[id]);
        intercomSetTalk(list, on);
        btn.classList.toggle('on', on);
        for (const id of list) p.querySelector(`[data-ic-person="${CSS.escape(id)}"]`)?.classList.toggle('ic-talking', on);
        p.querySelectorAll('[data-ic-talk]').forEach((b) => {
          const l = idsFor(b.dataset.icTalk);
          b.classList.toggle('on', l.some((id) => S.intercom.talk[id]));
        });
        return;
      }
      pointer = e.pointerId;
      try { btn.setPointerCapture(e.pointerId); } catch { }
      intercomSetTalk(list, true);
      paint();
    });
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointercancel', off);
    btn.addEventListener('lostpointercapture', off);
  };

  hold($('#ic-ptt', p), () => idsFor('all'));
  p.querySelectorAll('[data-ic-talk]').forEach((b) => hold(b, () => idsFor(b.dataset.icTalk)));
  p.querySelectorAll('[data-ic-ptt]').forEach((b) => hold(b, () => [b.dataset.icPtt]));
  p.querySelectorAll('[data-ic-listen]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.icListen;
      if (S.intercom.solo && id !== S.intercom.solo) return toast?.('Saia do modo solo para ouvir outra pessoa.', 'info');
      const on = S.intercom.listen[id] === false;
      S.intercom.listen[id] = on;
      mixer.setIntercomListen(intercomSourceId({ id }), on);
      saveStudio?.();
      b.classList.toggle('on', on);
      b.textContent = on ? 'Ouvindo' : 'Ouvir';
      b.setAttribute('aria-pressed', String(on));
    };
  });
  const applyIfb = () => {
    S.intercom.ifb = !!$('#ic-ifb', p)?.checked;
    const raw = $('#ic-ifb-level', p)?.value;
    const num = Number(raw);
    S.intercom.ifbLevel = Number.isFinite(num) ? Math.max(0, Math.min(1, num)) : 0.18;
    // Câmeras WebRTC usam addIfbOutput (mix-minus), não o intercom clássico.
    mixer.setIfbLevel(S.intercom.ifb ? S.intercom.ifbLevel : 0);
    saveStudio?.();
  };
  const pgmKey = $('#ic-pgm', p);
  if (pgmKey) {
    pgmKey.classList.toggle('on', !!mixer.listenProgram);
    pgmKey.setAttribute('aria-pressed', String(!!mixer.listenProgram));
    pgmKey.onclick = () => {
      const next = !mixer.listenProgram;
      mixer.setListenProgram(next);
      pgmKey.classList.toggle('on', next);
      pgmKey.setAttribute('aria-pressed', String(next));
      toast(next ? 'Ouvindo o áudio do programa (PGM) no retorno.' : 'Retorno normal (sem ouvir seu próprio microfone).', 'info');
    };
  }
  $('#ic-ifb', p).onchange = applyIfb;
  $('#ic-ifb-level', p).oninput = applyIfb;
  applyIfb();
  for (const g of gs) mixer.setIntercomListen(intercomSourceId(g), S.intercom.listen[g.id] !== false);
  $('#ic-link', p).onclick = showIntercomLink;
  $('#ic-mini-toggle', p).onclick = () => toggleIntercomMini();
  const icMicDev = $('#ic-mic-dev', p);
  const icOutDev = $('#ic-out-dev', p);
  const icAudioNote = $('#ic-audio-note', p);
  const canPickOutput = typeof mixer.ctx?.setSinkId === 'function';
  if (icOutDev) icOutDev.disabled = !canPickOutput;
  if (!canPickOutput && icAudioNote) icAudioNote.textContent = 'Neste aparelho, a saída de áudio segue o sistema. A escolha de microfone continua disponível.';
  listDevices().then(({ mics, speakers }) => {
    if (!document.body.contains(p)) return;
    if (icMicDev) {
      icMicDev.innerHTML = '<option value="">Padrão do sistema</option>' + mics.map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Microfone')}</option>`).join('');
      const saved = loadPrefs().micId || '';
      if ([...icMicDev.options].some((o) => o.value === saved)) icMicDev.value = saved;
      icMicDev.onchange = async () => {
        const deviceId = icMicDev.value;
        icMicDev.disabled = true;
        try {
          const mic = await getMic(deviceId || '');
          const old = S.local.mic;
          S.local.mic = mic;
          mixer.addStream('host:mic', mic, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
          mixer.setMuted('host:mic', !S.local.micOn, { save: false });
          old?.getTracks?.().forEach((t) => { try { t.stop(); } catch { } });
          savePrefs({ micId: deviceId || '' });
          toast('Microfone do intercom trocado.', 'ok');
        } catch (e) {
          if (icMicDev) icMicDev.value = loadPrefs().micId || '';
          toast('Não foi possível trocar o microfone: ' + (e.message || e.name), 'err');
        } finally {
          if (icMicDev) icMicDev.disabled = false;
        }
      };
    }
    if (icOutDev && canPickOutput) {
      const asioOut = asio?.outputOptions?.() || [];
      const asioGroup = asioOut.length ? `<optgroup label="ASIO">${asioOut.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</optgroup>` : '';
      icOutDev.innerHTML = '<option value="">Saída padrão do sistema</option>' + speakers.map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Saída')}</option>`).join('') + asioGroup;
      const saved = asio?.outputValueFor?.('monitor') || loadPrefs().speakerId || '';
      if ([...icOutDev.options].some((o) => o.value === saved)) icOutDev.value = saved;
      icOutDev.onchange = async () => {
        const v = icOutDev.value || '';
        try {
          if (v.startsWith('asio:')) {
            savePrefs({ speakerId: '' });
            await mixer.setSpeaker('').catch(() => { });
            await asio?.setOutputFor?.('monitor', v);
          } else {
            if (asio?.outputValueFor?.('monitor')) await asio?.setOutputFor?.('monitor', '');
            await mixer.setSpeaker(v);
            savePrefs({ speakerId: v });
          }
          toast('Saída do intercom trocada.', 'ok');
        } catch (e) {
          icOutDev.value = asio?.outputValueFor?.('monitor') || loadPrefs().speakerId || '';
          toast('Não foi possível trocar a saída: ' + (e.message || e.name), 'err');
        }
      };
    }
  }).catch(() => {
    if (icAudioNote) icAudioNote.textContent = 'Não foi possível listar os dispositivos de áudio.';
  });
  $('#ic-audio-test', p).onclick = async () => {
    try { await mixer.resume(); await mixer.beep(); toast('Tom tocado na saída escolhida.', 'info'); }
    catch (e) { toast('Não foi possível tocar o tom: ' + (e.message || e.name), 'err'); }
  };
  $('#ic-latch', p).onclick = () => {
    S.intercom.latch = !S.intercom.latch;
    if (!S.intercom.latch) intercomReleaseAll({ force: true });
    toast(S.intercom.latch ? 'PTT travado: clique para abrir/fechar o microfone.' : 'PTT momentâneo restaurado.', 'info');
    renderIntercomPanel();
  };
  $('#ic-unlatch', p).onclick = () => { intercomReleaseAll({ force: true }); toast('Microfones do intercom destravados.'); };
  $('#ic-mute-all', p).onclick = () => {
    intercomReleaseAll({ force: true });
    for (const g of intercomGuests()) sig?.send({ type: 'control', to: g.id, action: 'mute' });
    toast('Intercom silenciado para todos.', 'info');
  };
  $('#ic-mic-test', p).onclick = () => {
    const el = $('#ic-mic-bar', p);
    if (el) { el.style.width = '100%'; setTimeout(() => (el.style.width = '0%'), 450); }
    const sent = mixer.intercomTestTone?.();
    toast(sent ? 'Tom enviado para o retorno de quem está no intercom.' : 'Nenhum participante para testar o retorno.', sent ? 'info' : 'err');
  };
}

function renderMusicPanel() {
  music?.render($('#panel-music'));
}

function renderAudioPanel() {
  audioPanel?.render();
  try {
    if (window._audioPopout && !window._audioPopout.closed) {
      window._audioPopout.renderAudio?.();
    }
  } catch { }
}

function syncNdiButton() {
  const b = $('#btn-ndi');
  if (!b) return;
  b.classList.toggle('on', ndiEnabled);
  b.classList.toggle('live', ndiEnabled && !!ndiOut?.running);
  b.title = ndiEnabled ? 'NDI ativo — clique para desativar e abrir o painel' : 'NDI inativo — clique para ativar e abrir o painel';
  b.setAttribute('aria-pressed', ndiEnabled ? 'true' : 'false');
}

async function renderNdiPanel() {
  const el = $('#panel-ndi');
  if (!el) return;
  let st = null;
  let statusErr = '';
  try {
    st = await api('/ndi/status');
  } catch (e) {
    // Uma falha passageira da API não pode desligar o NDI na interface.
    statusErr = e.message || 'falha ao consultar o status';
    st = { enabled: ndiEnabled, available: true };
  }
  if (typeof st?.enabled === 'boolean') ndiEnabled = st.enabled;
  syncNdiButton();
  if (!ndiEnabled) {
    el.innerHTML = `
      <h4>NDI</h4>
      <div class="st-more">
        <div class="st-more-txt"><strong>NDI desligado</strong><span class="hint">Economiza CPU, rede e memória quando você não está usando entrada ou saída NDI.</span></div>
        <button class="btn sm primary" id="ndi-enable" ${st.available === false ? 'disabled' : ''}>Ativar</button>
      </div>
      ${st.available === false ? `<p class="hint err">Bridge NDI não encontrado. Reinstale o app ou compile <code>native/ndi-bridge</code>.</p>` : ''}
      ${statusErr ? `<p class="hint err">Não foi possível consultar o NDI agora: ${esc(statusErr)}</p>` : ''}
      <p class="hint" style="margin:10px 0 0">Requer NDI Runtime 6.3+ (NDI Tools). Fontes NDI na rede, programa como fonte NDI e retorno de áudio ficam disponíveis ao ativar.</p>`;
    $('#ndi-enable')?.addEventListener('click', async () => {
      try {
        await api('/ndi/enabled', { method: 'POST', body: { on: true } });
        ndiEnabled = true;
        ndiState = 'off';
        syncNdiButton();
        renderNdiPanel();
      } catch (e) { toast('NDI: ' + e.message, 'error'); }
    });
    return;
  }
  const running = !!ndiOut?.running;
  const name = localStorage.getItem('ndi.outputName') || 'CastDeck Local';
  const inputProfile = localStorage.getItem('ndi.inputProfile') || 'balanced';
  const fps = S.system?.presets?.[S.preset]?.fps || 30;
  const w = comp?.canvas?.width || 1280;
  const h = comp?.canvas?.height || 720;
  const dot = running ? 'ok' : ndiState === 'error' ? 'err' : '';
  const stateText = running ? `No ar · ${esc(ndiDetail)}` : ndiState === 'error' ? esc(ndiDetail || 'erro') : 'Desligada';
  el.innerHTML = `
    <div class="dm-head"><h4>NDI</h4><span class="row"><span class="pill ok">Ativo</span><button class="btn sm ghost" id="ndi-disable">Desativar</button></span></div>
    ${statusErr ? `<p class="hint err">Status indisponível: ${esc(statusErr)}</p>` : ''}

    <h4>Saída NDI</h4>
    <label class="field"><span>Nome da fonte</span><input class="input" id="ndi-name" maxlength="90" value="${esc(name)}" placeholder="CastDeck Local"></label>
    <div class="dest-status">
      <div class="dest-row">
        <div class="meta"><strong>Estado</strong><span>${esc(stateText)}</span></div>
        <span class="pill ${dot}">${running ? 'No ar' : 'Off'}</span>
        <div class="row">
          <button class="btn sm" id="ndi-stop" ${running ? '' : 'disabled'}>Parar</button>
          <button class="btn sm primary" id="ndi-start" ${running ? 'disabled' : ''}>Ligar saída NDI</button>
        </div>
      </div>
    </div>
    <p class="hint">Publica o programa horizontal como fonte NDI. É independente de transmissão e gravação. Saída ${w}×${h} @ ${fps} fps.</p>

    <div class="dm-head"><h4>Fontes NDI</h4><button class="btn sm ghost icon" id="ndi-refresh" title="Atualizar">${icons.refresh}</button></div>
    <label class="field"><span>Qualidade da entrada NDI (novas fontes)</span>
      <select class="input" id="ndi-profile">
        <option value="performance" ${inputProfile === 'performance' ? 'selected' : ''}>Performance — 720p30, menos CPU</option>
        <option value="balanced" ${inputProfile === 'balanced' ? 'selected' : ''}>Equilibrado — 1080p30</option>
        <option value="quality" ${inputProfile === 'quality' ? 'selected' : ''}>Qualidade — 1080p60</option>
      </select>
    </label>
    <div id="ndi-source-list" class="dest-status"><p class="hint ndi-loading"><span class="spinner"></span> Buscando fontes NDI…</p></div>

    <div class="dm-head"><h4>Teste de entrada NDI</h4><span class="hint" id="ndi-test-state">desligado</span></div>
    <p class="hint">Gera uma fonte NDI de teste com vídeo animado e áudio (tom 440 Hz). Serve para validar descoberta, entrada, vídeo e áudio sem depender de outro PC ou do NDI Tools.</p>
    <div class="row" style="gap:6px;flex-wrap:wrap">
      <button type="button" class="btn sm" id="ndi-test-start">▶ Gerar fonte de teste</button>
      <button type="button" class="btn sm primary" id="ndi-test-auto">Testar entrada agora</button>
      <button type="button" class="btn sm ghost" id="ndi-test-stop">Parar teste</button>
    </div>`;

  $('#ndi-start')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const n = ($('#ndi-name')?.value || '').trim().slice(0, 90) || 'CastDeck Local';
    localStorage.setItem('ndi.outputName', n);
    if (!programStream) { toast('Programa ainda não está pronto.'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Ligando…'; }
    try {
      await ndiOut.start({ stream: programStream, width: w, height: h, fps, name: n });
    } catch (e) {
      toast('NDI: ' + e.message, 'error');
    }
    renderNdiPanel();
  });
  $('#ndi-stop')?.addEventListener('click', () => { ndiOut?.stop(); renderNdiPanel(); });
  $('#ndi-disable')?.addEventListener('click', async () => {
    ndiOut?.stop();
    try { await api('/ndi/enabled', { method: 'POST', body: { on: false } }); } catch { }
    ndiEnabled = false;
    syncNdiButton();
    renderNdiPanel();
  });
  $('#ndi-refresh')?.addEventListener('click', () => loadNdiSources());
  $('#ndi-profile')?.addEventListener('change', (e) => {
    try { localStorage.setItem('ndi.inputProfile', e.target.value); } catch { }
  });
  const syncNdiTestState = async () => {
    try {
      const st = await api('/ndi/test-source');
      const label = st?.running ? `no ar · ${st.name}` : 'desligado';
      const el = $('#ndi-test-state'); if (el) el.textContent = label;
      const stopBtn = $('#ndi-test-stop'); if (stopBtn) stopBtn.disabled = !st?.running;
    } catch { }
  };
  $('#ndi-test-start')?.addEventListener('click', async () => {
    try {
      await api('/ndi/test-source', { method: 'POST', body: { name: 'CastDeck Teste NDI', seconds: 180 } });
      toast('Fonte NDI de teste gerada. Ela aparece na lista de fontes.', 'ok');
      await new Promise((r) => setTimeout(r, 1200));
      loadNdiSources();
      syncNdiTestState();
    } catch (e) { toast('Teste NDI: ' + e.message, 'err'); }
  });
  $('#ndi-test-auto')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    if (btn) { btn.disabled = true; btn.textContent = 'Testando…'; }
    try {
      await api('/ndi/test-source', { method: 'POST', body: { name: 'CastDeck Teste NDI', seconds: 180 } });
      let hit = null;
      for (let i = 0; i < 15 && !hit; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const data = await api('/ndi/sources').catch(() => null);
        hit = (data?.sources || []).find((s) => String(s.name || '').includes('CastDeck Teste NDI')) || null;
        if (!hit) loadNdiSources();
      }
      if (!hit) throw new Error('A fonte de teste não apareceu na descoberta NDI.');
      const src = await api('/ndi/sources', { method: 'POST', body: { name: hit.name, url: hit.url || '', profile: $('#ndi-profile')?.value || localStorage.getItem('ndi.inputProfile') || 'balanced' } });
      const added = await ingest?.addToStudio?.(src.key);
      if (!added) throw new Error('Fonte criada, mas não entrou no estúdio.');
      toast('Teste NDI no ar: confira vídeo e áudio nos bastidores e no mixer.', 'ok');
      loadNdiSources();
    } catch (e) {
      toast('Teste NDI: ' + e.message, 'err');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Testar entrada agora'; }
      syncNdiTestState();
    }
  });
  $('#ndi-test-stop')?.addEventListener('click', async () => {
    try { await api('/ndi/test-source', { method: 'DELETE' }); } catch { }
    loadNdiSources();
    syncNdiTestState();
  });
  syncNdiTestState();
  loadNdiSources();
}

async function loadNdiSources(attempt = 0) {
  const box = $('#ndi-source-list');
  if (!box) return;
  box.innerHTML = '<p class="hint ndi-loading"><span class="spinner"></span> Buscando fontes NDI…</p>';
  let data;
  try {
    data = await api('/ndi/sources');
  } catch (e) {
    box.innerHTML = `<p class="hint err">Falha ao buscar NDI: ${esc(e.message)}</p>`;
    return;
  }
  const active = new Map((data.active || []).map((a) => [a.ndiName, a]));
  const rows = (data.sources || []).map((s) => {
    const a = active.get(s.name);
    const key = a?.key;
    return `<div class="dest-row ndi-source-row" data-name="${esc(s.name)}">
      <div class="meta"><strong>${esc(s.name)}</strong><span>${esc(s.url || '—')}${a?.profileLabel ? ' · ' + esc(a.profileLabel) + (a.fps ? ' · ' + a.fps + ' fps' : '') : ''}</span></div>
      ${key ? `<span class="pill ${a.live ? 'ok' : 'warn'}">${a.live ? 'Ao vivo' : a.receiving ? 'Recebendo NDI…' : 'Sem sinal'}</span>` : ''}
      <div class="row ndi-source-actions">
        ${key
        ? `<button class="btn ghost sm icon" data-remove="${esc(key)}" title="Remover">${icons.trash}</button>`
        : `<button class="btn sm primary" data-add="${esc(s.name)}" data-url="${esc(s.url || '')}">${icons.plus} Adicionar</button>`}
      </div>
    </div>`;
  }).join('');
  box.innerHTML = rows || `<div class="empty">Nenhuma fonte NDI encontrada. Abra o NDI Tools/Test Patterns ou outra fonte na rede.${data.error ? `<br><span class="hint err">${esc(data.error)}</span>` : ''}</div>`;
  // A descoberta NDI pode demorar alguns segundos na primeira vez; tenta mais uma vez
  // em vez de deixar o operador com a lista vazia até clicar em atualizar.
  if (!rows.length && !data.error && attempt < 2) {
    setTimeout(() => { if (box.isConnected && box.querySelector('.empty')) loadNdiSources(attempt + 1); }, 1600);
  }
  box.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = btn.dataset.add;
      const url = btn.dataset.url || '';
      btn.disabled = true;
      btn.textContent = 'Adicionando…';
      try {
        const src = await api('/ndi/sources', { method: 'POST', body: { name, url, profile: $('#ndi-profile')?.value || localStorage.getItem('ndi.inputProfile') || 'balanced' } });
        const added = await ingest?.addToStudio?.(src.key);
        if (!added) toast('Fonte criada, mas não entrou no estúdio. Abra Sinais → Entradas e adicione.', 'err');
        else toast('Fonte NDI adicionada ao estúdio.');
      } catch (e) {
        toast('NDI: ' + e.message, 'error');
      }
      loadNdiSources();
    });
  });
  box.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.remove;
      btn.disabled = true;
      btn.textContent = 'Removendo…';
      try { await api('/ndi/sources/' + encodeURIComponent(key), { method: 'DELETE' }); } catch { }
      removeSource('ingest:' + key);
      loadNdiSources();
    });
  });
}

function renderOutputPanel() {
  const p = $('#panel-output');
  const st = S.status;
  const presets = S.system.presets;
  const stateLabel = { connecting: ['warn', 'Conectando'], reconnecting: ['warn', 'Reconectando'], live: ['ok', 'Ao vivo'], error: ['err', 'Erro'], failed: ['err', 'Falhou'], stopped: ['', 'Encerrado'], idle: ['', 'Aguardando'] };
  p.innerHTML = `
    <details class="out-acc">
      <summary>Qualidade de saída (avançado)</summary>
      <div class="out-acc-body">
    <label class="field"><span>Resolução / FPS</span>
      <select class="input" id="o-preset" ${S.live ? 'disabled' : ''}>
        ${Object.entries(presets).filter(([, v]) => !v.vertical).map(([k, v]) => `<option value="${k}" ${k === S.preset ? 'selected' : ''}>${v.height}p ${v.fps}fps — ${(v.videoKbps / 1000).toFixed(1)} Mbps</option>`).join('')}
      </select></label>
    <label class="field"><span>Bitrate de vídeo (kbps)</span>
      ${bitrateComboHtml({ selectId: 'o-bitrate', inputId: 'o-bitrate-num', value: S.bitrate || 0, disabled: !!S.live })}</label>
    <div class="enc-row-grid">
      <label class="field"><span>Bitrate de áudio</span>
        <select class="input" id="o-audio-bitrate" ${S.live ? 'disabled' : ''}>
          ${AUDIO_BITRATE_OPTS.map(([v, l]) => `<option value="${v}" ${v === (S.audioBitrate || 0) ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select></label>
      <label class="field"><span>Controle de taxa</span>
        <select class="input" id="o-rc" ${S.live ? 'disabled' : ''}>
          ${RATE_CONTROL_OPTS.map(([v, l]) => `<option value="${v}" ${v === (S.rateControl || 'cbr') ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select></label>
    </div>
    <p class="hint enc-total-hint" id="o-enc-total"></p>
    <label class="field"><span>Encoder (FFmpeg)</span>
      <select class="input" id="o-enc" ${S.live ? 'disabled' : ''}>
        ${S.system.ffmpeg.encoders.map((e) => `<option value="${e.id}" ${e.id === S.encoder ? 'selected' : ''}>${esc(e.label)}${e.hw ? ' (GPU)' : ''}</option>`).join('')}
      </select></label>
      </div>
    </details>
    ${st
      ? `<h4>Transmissão</h4>
      <div class="dest-status">
        <div class="dest-row"><div class="meta"><strong>Encoder</strong><span>${st.fps || 0} fps · ${esc(st.bitrate || '—')} · velocidade ${esc(st.speed || '—')}</span></div></div>
        ${st.outputs
        .map((o) => {
          const [cls, label] = stateLabel[o.state] || ['', o.state];
          const encInfo = o.encoding ? ` · ${o.encoding.videoKbps}k/${o.encoding.audioKbps}k ${String(o.encoding.rateControl || 'cbr').toUpperCase()}${o.encoding.transcoded ? ' (individual)' : ''}` : '';
          return `<div class="dest-row"><div class="meta"><strong>${esc(o.name)}</strong><span>${o.kind === 'record' ? esc(o.file || '') : fmtBytes(o.bytes) + ' enviados'}${encInfo}${o.restarts ? ` · ${o.restarts} reconexões` : ''}${o.error && o.state !== 'live' ? ' · ' + esc(o.error) : ''}</span></div><span class="pill ${cls}">${label}</span></div>`;
        })
        .join('')}
      </div>`
      : ''
    }
    <div class="dm-head"><h4>Destinos</h4><div style="display:flex;gap:6px"><button class="btn sm ghost" id="o-key-help" title="Onde pego a chave de transmissão?">❓</button><button class="btn sm primary" id="o-dest-add">${icons.plus} Novo destino</button></div></div>
    ${S.live ? '<p class="hint" style="margin:-4px 0 8px">Mudanças nos destinos valem para a próxima transmissão.</p>' : ''}
    <div class="dest-status dm-list">${S.destinations.length
      ? S.destinations
        .map(
          (d) => {
            const st = destState(d);
            const encBadge = destEncodingBadge(d);
            return `<div class="dest-row dm-row" data-id="${d.id}"><span class="plat ${d.platform}" style="width:30px;height:30px;font-size:11px;flex:none">${PLATFORMS[d.platform]?.short || '⚡'}</span>
                <div class="meta"><strong>${esc(d.name)} ${fmtBadge(d)}${encBadge ? ` <span class="d-enc-badge" title="Codificação individual">${esc(encBadge)}</span>` : ''} <span class="dest-chip ${st.cls}">${st.cls === 'ok' ? '●' : '!'} ${esc(st.label)}</span></strong><span>${esc(d.url)}${d.hasKey || d.connectionId ? '' : ' · <b style="color:var(--warn)">sem chave</b>'}</span></div>
                <label class="switch" title="Marcado por padrão ao transmitir"><input type="checkbox" data-dtog ${d.enabled ? 'checked' : ''}><span></span></label>
                ${d.connectionId ? `<button class="btn ghost sm" data-dprep title="Criar/renovar a live agora">${'Renovar'}</button>` : ''}
                <button class="btn ghost sm icon" data-dedit title="Editar (nome, servidor e chave)" aria-label="Editar destino">${icons.edit}</button>
                <button class="btn ghost sm icon" data-ddel title="Remover destino" aria-label="Remover destino">${icons.trash}</button></div>`;
          },
        )
        .join('')
      : '<div class="empty">Nenhum destino ainda. Adicione YouTube, Facebook, Twitch, Instagram, TikTok ou qualquer servidor RTMP.</div>'
    }</div>
    <p class="hint" style="margin-top:8px">A chave fica salva só neste aparelho. O botão ligado deixa o destino já marcado quando você clicar em Transmitir.</p>
    <p class="hint">Para enviar o vídeo para OBS/vMix (sem internet, pela rede local), use a aba <b>Sinais</b>.</p>`;
  const oBr = wireBitrateCombo(p, {
    selectId: 'o-bitrate',
    inputId: 'o-bitrate-num',
    audioSelectId: 'o-audio-bitrate',
    rcSelectId: 'o-rc',
    totalId: 'o-enc-total',
    getPreset: () => S.system.presets[S.preset],
    onChange: (v) => { S.bitrate = v; saveStudio(); },
  });
  $('#o-preset', p).onchange = (e) => {
    S.preset = e.target.value;
    applyPreset();
    oBr.updateTotal();
    saveStudio();
  };
  $('#o-audio-bitrate', p).onchange = (e) => {
    S.audioBitrate = Number(e.target.value) || 0;
    saveStudio();
  };
  $('#o-rc', p).onchange = (e) => {
    S.rateControl = e.target.value === 'vbr' ? 'vbr' : 'cbr';
    saveStudio();
  };
  $('#o-enc', p).onchange = (e) => {
    S.encoder = e.target.value;
    saveStudio();
  };
  const destOf = (el) => S.destinations.find((d) => d.id === el.closest('[data-id]')?.dataset.id);
  $('#o-dest-add', p).onclick = async () => (await editDestination()) && refreshDestinations();
  $('#o-key-help', p).onclick = () => showKeyHelp();
  $$('[data-dedit]', p).forEach((b) => (b.onclick = async () => (await editDestination(destOf(b))) && refreshDestinations()));
  $$('[data-ddel]', p).forEach((b) => (b.onclick = async () => (await deleteDestination(destOf(b))) && refreshDestinations()));
  $$('[data-dtog]', p).forEach((c) => (c.onchange = () => toggleDestination(destOf(c), c.checked)));
  $$('[data-dprep]', p).forEach(
    (b) =>
      (b.onclick = async () => {
        const d = destOf(b);
        if (!d) return;
        try {
          await prepareDestination(d, { title: `CastDeck · ${S.studio?.name || 'Live'}`, studioId });
          toast('Live renovada no destino', 'ok');
          await refreshDestinations();
          renderOutputPanel();
        } catch (e) {
          toast(e.message, 'err');
        }
      }),
  );
}

// recarrega os destinos e atualiza tudo que os mostra (painel Transmissão e painel Vertical)
async function refreshDestinations() {
  try {
    S.destinations = await api('/destinations');
  } catch { }
  if (tabOpen('output')) renderOutputPanel();
  buildVDests();
}

// =====================================================================
// Modo vertical 9:16 (Instagram / TikTok / Reels / Shorts), simultâneo ao horizontal.
// Painel acoplado ao lado do preview horizontal; o DOM é criado uma vez e só recebe
// atualizações pontuais (recriar o canvas a cada status fazia a prévia piscar).
// =====================================================================
const vPresetId = () => (S.system.presets[S.brand.vpreset]?.vertical ? S.brand.vpreset : 'v720p30');
const vPill = () => (S.vlive ? `<span class="pill live"><span class="dot"></span>VERTICAL ${fmtTime(Date.now() - S.vlive.startedAt)}</span>` : '');

function initVerticalDock() {
  const dock = $('#vdock');
  if (!dock || !vview) return;
  const vps = Object.entries(S.system.presets).filter(([, v]) => v.vertical);
  dock.innerHTML = `
    <div class="vd-head">
      <strong>Vertical 9:16</strong>
      <span class="vd-state" id="v-state"></span>
      <button class="btn ghost sm icon vd-focus" id="vd-focus" title="Foco no vertical (preview 9:16 grande)" aria-label="Foco no vertical" aria-pressed="false">${FOCUS_ICONS[0]}</button>
      <button class="btn ghost sm icon" id="vd-close" title="Ocultar o painel (a transmissão vertical continua se estiver ativa)" aria-label="Ocultar painel vertical">✕</button>
    </div>
    <div class="vframe" id="v-frame"></div>
    <div class="vd-layouts" id="v-layouts" role="group" aria-label="Layout vertical">${VERTICAL_LAYOUTS.map(([k, l], i) => `<button class="vl" data-l="${k}" title="Layout: ${l}" aria-label="${l}">${['Auto', 'Cheia', 'Pilha', 'Destaque', '16:9'][i] || l}</button>`).join('')}</div>
    <div class="vd-actions">
      <button class="btn primary grow" id="v-go"></button>
      <button class="btn icon" id="v-opt" title="Destinos, qualidade e gravação" aria-expanded="false" aria-label="Opções da saída vertical">⚙</button>
    </div>
    <div class="vd-opts" id="v-opts" hidden>
      <label class="field"><span>Qualidade</span><select class="input" id="v-preset">${vps.map(([k, v]) => `<option value="${k}">${v.width}×${v.height} · ${v.fps} fps · ${(v.videoKbps / 1000).toFixed(1)} Mbps</option>`).join('')}</select></label>
      <div class="vd-sub">Enviar para</div>
      <div class="list" id="v-dests"></div>
      <label class="check"><input type="checkbox" id="v-rec"> Gravar MP4 vertical</label>
      <label class="check"><input type="checkbox" id="v-safe"> Mostrar zona segura</label>
    </div>
    <div class="vd-status" id="v-status"></div>`;
  $('#v-frame', dock).appendChild(vview.canvas);
  $('#vd-close', dock).onclick = () => setVerticalDock(false);
  $('#vd-focus', dock).onclick = () => {
    const on = !dock.classList.contains('focus');
    dock.classList.toggle('focus', on);
    $('.stage-row')?.classList.toggle('v-focus', on);
    $('#vd-focus', dock).setAttribute('aria-pressed', String(on));
    $('#vd-focus', dock).innerHTML = FOCUS_ICONS[on ? 1 : 0];
  };
  $('#btn-vertical').onclick = () => setVerticalDock(!S.brand.vOn);
  $('#btn-pip').onclick = () => togglePip();
  $$('#v-layouts .vl', dock).forEach(
    (b) =>
    (b.onclick = () => {
      S.brand.vlayout = b.dataset.l;
      vview.layout = b.dataset.l;
      saveStudio();
      updateVerticalDock();
    }),
  );
  $('#v-opt', dock).onclick = () => {
    const o = $('#v-opts', dock);
    o.hidden = !o.hidden;
    $('#v-opt', dock).setAttribute('aria-expanded', String(!o.hidden));
    if (!o.hidden) buildVDests();
  };
  $('#v-preset', dock).onchange = (e) => {
    S.brand.vpreset = e.target.value;
    vview.setPreset(S.system.presets[vPresetId()]);
    saveStudio();
  };
  $('#v-rec', dock).onchange = () => saveVDest();
  $('#v-safe', dock).onchange = (e) => {
    S.vsafe = e.target.checked;
    updateVerticalDock();
  };
  $('#v-go', dock).onclick = () => {
    if (S.vlive) return stopVertical();
    saveVDest();
    if (!(S.brand.vdest || []).length && !S.brand.vrec) {
      $('#v-opts', dock).hidden = false;
      buildVDests();
      return toast('Escolha um destino ou marque "Gravar MP4 vertical".', 'err');
    }
    startVertical({ destinationIds: S.brand.vdest || [], record: !!S.brand.vrec });
  };
  setVerticalDock(!!S.brand.vOn, false);
  placeVFrame();
  MOBILE_MQ.addEventListener?.('change', placeVFrame);
}

// celular (em pé ou deitado): a prévia 9:16 fica ao lado do programa, na faixa fixa do topo,
// e os controles do vertical vão para a área de controles. No PC volta tudo para dentro do painel.
function placeVFrame() {
  const fr = $('#v-frame');
  const row = $('#stage-row');
  const dock = $('#vdock');
  if (!fr || !row || !dock) return;
  if (MOBILE_MQ.matches) {
    if (fr.parentElement !== row) row.append(fr);
    if (dock.parentElement === row) row.after(dock);
  } else {
    if (dock.parentElement !== row) row.append(dock);
    if (fr.parentElement !== dock) dock.querySelector('.vd-head')?.after(fr);
  }
}

function setVerticalDock(on, persist = true) {
  S.brand.vOn = !!on;
  $('#vdock').hidden = !on;
  if (!on) {
    $('#vdock').classList.remove('focus');
    $('.stage-row')?.classList.remove('v-focus');
  }
  $('.stage-row')?.classList.toggle('has-v', !!on);
  $('.stage-wrap')?.classList.toggle('v-on', !!on);
  if (persist) saveStudio();
  if (on) buildVDests();
  updateVerticalDock();
}

async function buildVDests() {
  const dock = $('#vdock');
  if (!dock || S.vlive) return;
  try {
    S.destinations = await api('/destinations');
  } catch { }
  const vds = S.destinations.filter((d) => destFormat(d) === 'v'); // só chaves verticais 9:16
  const sel = new Set(S.brand.vdest || vds.filter((d) => d.enabled).map((d) => d.id));
  const box = $('#v-dests', dock);
  if (!box) return;
  const html = vds.length
    ? vds
      .map((d) => `<label class="list-item card check"><input type="checkbox" name="vdest" value="${d.id}" ${sel.has(d.id) ? 'checked' : ''}><span class="plat ${d.platform}">${PLATFORMS[d.platform]?.short || '⚡'}</span><span class="meta"><strong>${esc(d.name)}</strong></span></label>`)
      .join('')
    : '<div class="empty">Nenhum destino vertical (9:16) cadastrado. <button class="btn sm" type="button" id="v-dest-add">＋ Adicionar</button> (Instagram, TikTok…)</div>';
  if (box._h !== html) {
    box.innerHTML = html;
    box._h = html;
    $$('input[name=vdest]', box).forEach((i) => (i.onchange = () => saveVDest()));
    const add = $('#v-dest-add', box);
    if (add) add.onclick = async () => (await editDestination(null, { format: 'v' })) && refreshDestinations();
  }
  $('#v-rec', dock).checked = !!S.brand.vrec;
  $('#v-preset', dock).value = vPresetId();
}

function saveVDest() {
  const dock = $('#vdock');
  S.brand.vdest = $$('input[name=vdest]:checked', dock).map((i) => i.value);
  S.brand.vrec = $('#v-rec', dock).checked;
  saveStudio();
}

// atualizações pontuais: nunca recria o canvas nem a lista inteira
function updateVerticalDock() {
  const dock = $('#vdock');
  if (!dock || !vview) return;
  const live = !!S.vlive;
  const on = !!S.brand.vOn;
  const btn = $('#btn-vertical');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.classList.toggle('is-live', live);
    btn.setAttribute('aria-pressed', String(on));
  }
  const stateEl = $('#v-state', dock);
  const stateHtml = live ? `<span class="pill live"><span class="dot"></span>${S.vlive.recordOnly ? 'GRAVANDO' : 'AO VIVO'} ${fmtTime(Date.now() - S.vlive.startedAt)}</span>` : S.vstarting ? '<span class="pill warn">Iniciando…</span>' : '<span class="pill">Pronto</span>';
  if (stateEl._h !== stateHtml) {
    stateEl.innerHTML = stateHtml;
    stateEl._h = stateHtml;
  }
  const go = $('#v-go', dock);
  const label = live ? `${icons.stop} Parar vertical` : S.vstarting ? 'Iniciando…' : `${icons.broadcast} Iniciar vertical`;
  if (go._h !== label) {
    go.innerHTML = label;
    go._h = label;
  }
  go.className = `btn grow ${live ? 'live' : 'primary'}`;
  go.disabled = !!S.vstarting;
  $$('#v-layouts .vl', dock).forEach((b) => b.classList.toggle('on', b.dataset.l === (S.brand.vlayout || 'auto')));
  for (const el of $$('#v-preset, #v-rec, input[name=vdest]', dock)) el.disabled = live;
  $('#v-frame')?.classList.toggle('safe', !!S.vsafe);
  const st = S.vstatus;
  const stateLabel = { connecting: ['warn', 'Conectando'], reconnecting: ['warn', 'Reconectando'], live: ['ok', 'No ar'], error: ['err', 'Erro'], failed: ['err', 'Falhou'], stopped: ['', 'Encerrado'], idle: ['', 'Aguardando'] };
  let html = '';
  if (st && live) {
    html = `<div class="vd-line"><span>${st.fps || 0} fps · ${esc(st.bitrate || '—')}</span><span>vel. ${esc(st.speed || '—')}</span></div>`;
    html += (st.outputs || [])
      .map((o) => {
        const [cls, lab] = stateLabel[o.state] || ['', o.state];
        return `<div class="vd-line"><span class="vd-name" title="${esc(o.error || o.file || '')}">${esc(o.name)}</span><span class="pill ${cls}">${lab}</span></div>`;
      })
      .join('');
  }
  const sb = $('#v-status', dock);
  if (sb._h !== html) {
    sb.innerHTML = html;
    sb._h = html;
  }
}
setInterval(() => (S.vlive || S.vstarting) && updateVerticalDock(), 1000);

async function startVertical({ destinationIds, record, linked = false }) {
  S.vstarting = true;
  if (!S.brand.vOn) setVerticalDock(true);
  updateVerticalDock();
  if (audioAdvancedOn() && audioGroups) {
    try {
      if (destinationIds?.length) await prepareConnectedDestinations(destinationIds);
      try { vview?.render(); } catch {}
      if (!audioGroups.hasVertical()) verticalLinked = !!linked;
      else if (linked) verticalLinked = true;
      const dests = (destinationIds || []).map((id) => S.destinations.find((d) => d.id === id)).filter(Boolean);
      const recordBus = record ? normalizeAudioBus(S.brand.recordAudioBusV || S.brand.recordAudioBus) : null;
      const id = vPresetId();
      const verticalEncoder = S.encoder === 'h264_amf' ? 'libx264' : S.encoder;
      await audioGroups.start({
        vertical: true,
        destinations: dests,
        recordBus,
        preset: id,
        presetInfo: S.system.presets[id],
        encoder: verticalEncoder,
        videoKbps: S.bitrate || S.system.presets[id]?.videoKbps,
        ...broadcastAudioParams(id),
        keyframeSec: Number(S.brand.keyframeSec) || 2,
      });
      syncAudioGroupsState();
      if (!audioGroups.hasVertical()) throw new Error('Não foi possível iniciar a saída vertical.');
      toast(record && !dests.length ? 'Gravando na vertical…' : 'Vertical AO VIVO!', 'ok');
    } catch (e) {
      toast('Vertical: ' + e.message, 'err');
    }
    S.vstarting = false;
    renderLiveStats();
    updateVerticalDock();
    return;
  }
  vBroadcaster = new Broadcaster();
  vBroadcaster.on('status', (st) => {
    S.vstatus = st;
    // o servidor é a fonte da verdade (ex.: destino que falhou de vez). A janela de 3 s evita que um status
    // enviado antes do servidor processar o último comando desfaça o que o operador acabou de ligar.
    if (S.vlive && typeof st.isRecording === 'boolean' && Date.now() - (S.vlive.changedAt || S.vlive.startedAt) > 3000) {
      const outs = Array.isArray(st.outputs) ? st.outputs : [];
      const hasRecOut = outs.some((o) => o.kind === 'record' && o.state !== 'stopped' && o.state !== 'failed');
      const hasRtmpOut = outs.some((o) => o.kind === 'rtmp' && o.state !== 'stopped' && o.state !== 'failed');
      const recAlive = !!st.isRecording || hasRecOut;
      const liveAlive = !!st.isStreaming || hasRtmpOut;
      if (S.vlive.record !== recAlive || (!liveAlive && S.vlive.destinationIds?.length)) {
        S.vlive.record = recAlive;
        if (!liveAlive) S.vlive.destinationIds = [];
        S.vlive.recordOnly = !S.vlive.destinationIds?.length;
        renderLiveStats();
      }
    }
    updateVerticalDock();
  });
  vBroadcaster.on('error', (msg) => toast('Vertical: ' + msg, 'err'));
  vBroadcaster.on('ended', () => {
    S.vlive = null;
    S.vstatus = null;
    renderLiveStats();
    updateVerticalDock();
    toast('Saída vertical encerrada', 'ok');
  });
  try {
    // Destinos com OAuth precisam estar renovados também no vertical; senão só o
    // horizontal sobe e o vertical falha silenciosamente no primeiro envio.
    if (destinationIds?.length) await prepareConnectedDestinations(destinationIds);
    try { vview?.render(); } catch {}
    const id = vPresetId();
    // AMD (AMF) costuma aceitar só uma sessão de encoder por vez. Quando o
    // horizontal já usa h264_amf, o vertical vai para CPU em vez de disputar o
    // hardware e encerrar com "no packets" (RX 580 e afins).
    const verticalEncoder = S.encoder === 'h264_amf' ? 'libx264' : S.encoder;
    const startOnce = (encoder = verticalEncoder) => vBroadcaster.start({ studioId, stream: vStream, destinationIds, record, preset: id, presetInfo: S.system.presets[id], encoder, vertical: true, videoKbps: S.bitrate || S.system.presets[id]?.videoKbps, ...broadcastAudioParams(id), keyframeSec: Number(S.brand.keyframeSec) || 2 });
    let st;
    try {
      st = await startOnce();
    } catch (e) {
      // Uma falha transitória ao subir o segundo encoder não pode derrubar o
      // formato que já estava no ar: tenta mais uma vez antes de desistir.
      await new Promise((r) => setTimeout(r, 1200));
      try {
        st = await startOnce();
      } catch (e2) {
        // Se o hardware não aceita duas sessões de encoder, o vertical cai para CPU.
        if (S.encoder && S.encoder !== 'libx264') {
          st = await startOnce('libx264');
          toast('Vertical usando encoder de CPU (o hardware não aceitou uma segunda sessão).', 'info');
        } else {
          throw e2;
        }
      }
    }
    S.vlive = { startedAt: Date.now(), record, destinationIds, recordOnly: !destinationIds.length, linked };
    S.vstatus = st;
    toast(S.vlive.recordOnly ? 'Gravando na vertical…' : 'Vertical AO VIVO!', 'ok');
  } catch (e) {
    toast('Vertical: ' + e.message, 'err');
  }
  S.vstarting = false;
  renderLiveStats();
  updateVerticalDock();
}

// A vertical "vinculada" (ligada pelos modais Gravar/Transmitir) acompanha os botões REC e LIVE:
// cada botão liga ou desliga só a sua parte (gravação ou destinos), sem derrubar a outra.
function vLinked() {
  return S.vlive?.linked && (vBroadcaster?.active || audioGroups?.hasVertical()) ? S.vlive : null;
}
function vPatch(p) {
  if (!S.vlive) return;
  Object.assign(S.vlive, p);
  S.vlive.recordOnly = !S.vlive.destinationIds?.length;
  S.vlive.changedAt = Date.now();
  renderLiveStats();
  updateVerticalDock();
}

async function stopVertical() {
  const rec = S.vlive?.recordOnly;
  if (!(await confirmDialog(rec ? 'Parar a gravação vertical?' : 'Encerrar a transmissão vertical?', { ok: rec ? 'Parar' : 'Encerrar', danger: true }))) return;
  if (!S.vlive) return; // já tinha parado enquanto o modal estava aberto
  if (audioGroups?.hasVertical()) {
    audioGroups.stopOrientation(true);
    verticalLinked = false;
    syncAudioGroupsState();
    toast('Saída vertical encerrada', 'ok');
    return;
  }
  vBroadcaster?.stop();
}

// =====================================================================
// Transmissão
// =====================================================================
function syncLiveCompat() {
  if (S.streaming || S.recording) {
    S.live = {
      startedAt: (S.streaming || S.recording).startedAt,
      record: !!S.recording,
      destinationIds: S.streaming?.destinationIds || [],
      recordOnly: !S.streaming,
    };
  } else {
    S.live = null;
  }
}

function setupBroadcasterEvents() {
  if (broadcaster) return;
  broadcaster = new Broadcaster();
  broadcaster.on('status', (st) => {
    S.status = st;
    // janela de 3 s: um status que já estava a caminho antes do comando start-record/start-destinations
    // chegar ao servidor não pode apagar o REC/LIVE que acabou de ser ligado
    const settled = (x) => Date.now() - x.startedAt > 3000;
    const outs = Array.isArray(st.outputs) ? st.outputs : [];
    const hasRecOut = outs.some((o) => o.kind === 'record' && o.state !== 'stopped' && o.state !== 'failed');
    const hasRtmpOut = outs.some((o) => o.kind === 'rtmp' && o.state !== 'stopped' && o.state !== 'failed');
    if (st.isRecording === false && !hasRecOut && S.recording && settled(S.recording)) {
      S.recording = null;
    }
    if (st.isStreaming === false && !hasRtmpOut && S.streaming && settled(S.streaming)) {
      S.streaming = null;
    }
    syncLiveCompat();
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
    outputs?.refresh?.();
  });
  broadcaster.on('error', (msg) => toast(msg, 'err'));
  broadcaster.on('ended', () => {
    S.streaming = null;
    S.recording = null;
    S.live = null;
    S.status = null;
    broadcaster = null;
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
    outputs?.refresh?.();
    pushStudioState();
  });
}

async function startLocalOutput() {
  if (audioGroups?.active()) {
    toast('A saída local (OBS/vMix) não participa do áudio por bus. Desligue o Avançado ou pare os grupos antes de usá-la.', 'err');
    return false;
  }
  if (broadcaster?.active) {
    broadcaster.startLocal();
    if (S.status) S.status = { ...S.status, isLocalOutput: true };
    outputs?.refresh?.();
    toast('Saída RTMP/SRT/WebRTC ativada!', 'ok');
    return true;
  }
  setupBroadcasterEvents();
  try {
    const st = await broadcaster.start({
      studioId,
      stream: programStream,
      destinationIds: [],
      record: false,
      localOut: true,
      preset: S.preset,
      presetInfo: S.system.presets[S.preset],
      encoder: S.encoder,
      videoKbps: S.bitrate || S.system.presets[S.preset].videoKbps,
      ...broadcastAudioParams(S.preset),
      keyframeSec: Number(S.brand.keyframeSec) || 2,
    });
    S.status = st;
    outputs?.refresh?.();
    toast('Saída RTMP/SRT/WebRTC ativada!', 'ok');
    return true;
  } catch (e) {
    toast(e.message || 'Falha ao iniciar saída RTMP/SRT/WebRTC.', 'err');
    return false;
  }
}

function stopLocalOutput() {
  if (!broadcaster?.active) return;
  broadcaster.stopLocal();
  if (S.status) S.status = { ...S.status, isLocalOutput: false };
  outputs?.refresh?.();
  toast('Saída RTMP/SRT/WebRTC desligada.');
}

// =====================================================================
// Áudio por bus (Avançado / multi-idioma): helpers da tela de transmissão/gravação
// =====================================================================
function busDisplayName(bus) {
  const id = normalizeAudioBus(bus);
  if (id === PROGRAM_BUS) return 'Programa (Master)';
  const custom = S.brand?.busLabels?.[id];
  return custom ? `Bus ${id} · ${custom}` : `Bus ${id}`;
}
function audioAdvancedOn() {
  return !!S.brand?.audioAdvanced;
}
function audioSelectOptions(selected) {
  const cur = normalizeAudioBus(selected);
  const opts = [`<option value="program"${cur === PROGRAM_BUS ? ' selected' : ''}>Programa (Master)</option>`];
  for (const b of AUDIO_BUS_IDS) opts.push(`<option value="${b}"${cur === b ? ' selected' : ''}>${esc(busDisplayName(b))}</option>`);
  return opts.join('');
}
function audioSelectHtml(selected, { id = '', cls = 'input' } = {}) {
  return `<select class="${cls}"${id ? ` id="${id}"` : ''}>${audioSelectOptions(selected)}</select>`;
}
function audioBusChannelInfo(bus) {
  const id = normalizeAudioBus(bus);
  if (id === PROGRAM_BUS) return null;
  let n = 0;
  for (const src of mixer?.sources?.values?.() || []) {
    if ((src?.sends?.get(id)?.gain?.value || 0) > 0.01) n++;
  }
  return { n, muted: !!mixer?.getBus?.(id)?.mute };
}
// Bloco recolhido "Avançado · áudio por bus" usado em "Transmitir ao vivo" e "Gravar localmente".
// Os seletores por destino ficam nas próprias linhas (quando existirem); aqui ficam o switch e a gravação.
function audioAdvancedBlockHtml({ recH = 'program', recV = 'program', recVisible = true, vertical = false } = {}) {
  const adv = audioAdvancedOn();
  const active = !!(S.streaming || S.recording || S.vlive);
  return `<details class="gl-adv" id="gl-adv"${adv ? ' open' : ''}>
    <summary><span class="gl-adv-title">Avançado · áudio por bus</span><span class="hint">multi-idioma</span></summary>
    <div class="gl-adv-in">
      <label class="check gl-adv-switch"><input type="checkbox" id="gl-adv-toggle" ${adv ? 'checked' : ''} ${active ? 'disabled' : ''}><span>Áudio por bus (multi-idioma)</span></label>
      <div id="gl-adv-body" ${adv ? '' : 'hidden'}>
        <p class="hint gl-adv-help">Cada destino/gravação usa o Programa ou um Bus A–G. O bus precisa ter canais enviados na Mesa de áudio. Sem ligar esta opção, tudo funciona como hoje (Programa).</p>
        <div class="gl-adv-rec" id="gl-adv-rec" ${recVisible ? '' : 'hidden'}>
          <label class="field grow"><span>Áudio da gravação (horizontal)</span>${audioSelectHtml(recH, { id: 'gl-rec-audio-h' })}</label>
          <label class="field grow" id="gl-rec-audio-v-wrap" ${vertical ? '' : 'hidden'}><span>Áudio da gravação (vertical)</span>${audioSelectHtml(recV, { id: 'gl-rec-audio-v' })}</label>
        </div>
        <p class="hint gl-adv-sum" id="gl-adv-summary"></p>
        <details class="gl-adv-labels">
          <summary>Rótulos dos buses (opcional)</summary>
          <div class="gl-adv-label-grid">
            ${AUDIO_BUS_IDS.map((b) => `<label class="field"><span>Bus ${b}</span><input class="input" data-bus-label="${b}" maxlength="24" placeholder="Ex.: ${b === 'A' ? 'Português' : b === 'B' ? 'English' : b === 'C' ? 'Español' : 'Idioma'}" value="${esc(S.brand?.busLabels?.[b] || '')}"></label>`).join('')}
          </div>
          <p class="hint">Só aparecem nos seletores desta tela; não mudam o roteamento nem os nomes dos arquivos (o sufixo continua <code>_audio-A/B/…</code>).</p>
        </details>
      </div>
    </div>
  </details>`;
}
function audioAdvancedSummary(m, { vertical = false, recVisible = true } = {}) {
  const sel = (id) => m.querySelector(`.gl-dest-audio[data-gl-audio="${id}"]`);
  const ids = [...$$('input[name=dest]:checked, input[name=vdest-gl]:checked', m)].map((i) => i.value);
  const byBus = new Map();
  for (const id of ids) {
    const bus = normalizeAudioBus(sel(id)?.value);
    byBus.set(bus, (byBus.get(bus) || 0) + 1);
  }
  const parts = [...byBus].map(([bus, n]) => `${n} destino${n > 1 ? 's' : ''} em ${busDisplayName(bus)}`);
  const used = new Set(byBus.keys());
  if (recVisible) {
    const rh = normalizeAudioBus($('#gl-rec-audio-h', m)?.value);
    parts.push(`gravação H em ${busDisplayName(rh)}`);
    used.add(rh);
    if (vertical) {
      const rv = normalizeAudioBus($('#gl-rec-audio-v', m)?.value || rh);
      parts.push(`gravação V em ${busDisplayName(rv)}`);
      used.add(rv);
    }
  }
  const warn = [];
  for (const bus of used) {
    const info = audioBusChannelInfo(bus);
    if (!info) continue;
    if (info.n === 0) warn.push(`${busDisplayName(bus)} sem canais`);
    else if (info.muted) warn.push(`${busDisplayName(bus)} mudo`);
  }
  return `${parts.length ? 'Resumo: ' + parts.join(' · ') : 'Selecione destinos/gravação para ver o resumo.'}${warn.length ? ' — atenção: ' + warn.join(', ') + ' (a saída pode ficar silenciosa).' : ''}`;
}
function syncAudioAdvancedUi(m, { vertical = false, recVisible = true } = {}) {
  const adv = !!$('#gl-adv-toggle', m)?.checked;
  m.querySelectorAll('[data-gl-audio-wrap]').forEach((el) => {
    el.hidden = !adv;
  });
  const body = $('#gl-adv-body', m);
  if (body) body.hidden = !adv;
  const rec = $('#gl-adv-rec', m);
  if (rec) rec.hidden = !adv || !recVisible;
  const vwrap = $('#gl-rec-audio-v-wrap', m);
  if (vwrap) vwrap.hidden = !adv || !recVisible || !vertical;
  const sum = $('#gl-adv-summary', m);
  if (sum) sum.textContent = adv ? audioAdvancedSummary(m, { vertical, recVisible }) : '';
}
async function wireAudioAdvanced(m, { vertical = () => false, recVisible = () => true, onChange = () => {} } = {}) {
  const toggle = $('#gl-adv-toggle', m);
  if (!toggle) return { sync: () => {} };
  const sync = () => syncAudioAdvancedUi(m, { vertical: vertical(), recVisible: recVisible() });
  toggle.addEventListener('change', async () => {
    if (!toggle.checked) {
      const hasBus = [...m.querySelectorAll('.gl-dest-audio')].some((s) => normalizeAudioBus(s.value) !== PROGRAM_BUS)
        || [$('#gl-rec-audio-h', m)?.value, $('#gl-rec-audio-v', m)?.value].some((v) => normalizeAudioBus(v) !== PROGRAM_BUS);
      if (hasBus) {
        const ok = await confirmDialog('Desligar o áudio por bus? Transmissões e gravações voltam ao Programa; as seleções de bus ficam salvas para quando você reativar.', { ok: 'Desligar áudio por bus' });
        if (!ok) {
          toggle.checked = true;
          sync();
          return;
        }
      }
    }
    S.brand.audioAdvanced = !!toggle.checked;
    const det = $('#gl-adv', m);
    if (det) det.open = true;
    saveStudio();
    sync();
    onChange();
  });
  $$('.gl-dest-audio, #gl-rec-audio-h, #gl-rec-audio-v', m).forEach((el) => el.addEventListener('change', () => { sync(); onChange(); }));
  const refreshLabels = () => {
    for (const sel of m.querySelectorAll('.gl-dest-audio, #gl-rec-audio-h, #gl-rec-audio-v')) {
      for (const opt of sel.options) opt.textContent = busDisplayName(opt.value);
    }
  };
  $$('[data-bus-label]', m).forEach((inp) => inp.addEventListener('input', () => {
    const id = inp.dataset.busLabel;
    S.brand.busLabels = { ...(S.brand.busLabels || {}), [id]: String(inp.value || '').trim().slice(0, 24) };
    saveStudio();
    refreshLabels();
    sync();
    onChange();
  }));
  sync();
  return { sync };
}

// =====================================================================
// Gravação Local (Independente)
// =====================================================================
// Estado agregado do modo avançado (múltiplos grupos) para a UI existente (botões REC/LIVE,
// onAir, saúde, pílula vertical, API local). Só é chamado quando o roteador avançado está em uso.
function syncAudioGroupsState() {
  if (!audioGroups) return;
  const hs = audioGroups.snapshot(false);
  const vs = audioGroups.snapshot(true);
  mixer.setOutputBuses([...(hs?.buses || []), ...(vs?.buses || [])]);
  if (hs) {
    S.status = hs.status;
    S.streaming = hs.destinationIds.length
      ? { startedAt: hs.startedAt, destinationIds: hs.destinationIds, vertical: false, groups: hs.groups }
      : null;
    const recs = hs.groups.filter((g) => g.record);
    S.recording = recs.length
      ? { startedAt: Math.min(...recs.map((g) => g.startedAt || hs.startedAt)), vertical: false, audioBus: recs[0].audioBus, groups: recs }
      : null;
  } else {
    S.status = null;
    S.streaming = null;
    S.recording = null;
  }
  if (vs) {
    S.vstatus = vs.status;
    S.vlive = {
      startedAt: vs.startedAt,
      record: vs.record,
      destinationIds: vs.destinationIds,
      recordOnly: !vs.destinationIds.length && vs.record,
      linked: !!verticalLinked,
      changedAt: S.vlive?.changedAt || Date.now(),
      groups: vs.groups,
    };
  } else {
    S.vstatus = null;
    S.vlive = null;
  }
  syncLiveCompat();
  renderLiveStats();
  if (tabOpen('output')) renderOutputPanel();
  outputs?.refresh?.();
  pushStudioState();
}

async function openRecordModal() {
  const recDir = S.system.recordingsDir || '';
  const vWanted = S.brand.recVert ?? !!S.brand.vOn;
  // vertical vinculada que só está transmitindo: dá para ligar a gravação nela também
  const vLinkLive = !!(vLinked() && !S.vlive.record);
  const vBusy = !!S.vlive && !vLinkLive;
  const vChecked = vWanted && !vBusy;
  const recH = normalizeAudioBus(S.brand.recordAudioBus);
  const recV = normalizeAudioBus(S.brand.recordAudioBusV || recH);

  const result = await modal(
    `
    <h3>Gravar localmente</h3>
    <p class="sub">${S.system.platform === 'android' ? 'Grava o programa em MP4 na memória deste aparelho com aceleração por hardware.' : 'Grava o programa em alta qualidade diretamente em MP4 neste computador.'}</p>
    <div class="rec-choice" role="radiogroup" aria-label="O que gravar">
      <label class="rc-opt"><input type="radio" name="glv" value="h" ${vChecked ? '' : 'checked'}><span class="rc-ico h"></span><span class="rc-txt"><strong>Só horizontal</strong><span>16:9 · 1 arquivo MP4</span></span></label>
      <label class="rc-opt ${vBusy ? 'disabled' : ''}"><input type="radio" name="glv" value="hv" ${vChecked ? 'checked' : ''} ${vBusy ? 'disabled' : ''}><span class="rc-ico hv"></span><span class="rc-txt"><strong>Horizontal + vertical</strong><span>16:9 e 9:16 ao mesmo tempo · 2 arquivos (…_vertical.mp4)</span></span></label>
    </div>
    <div class="rec-where" id="gl-where"><span class="rw-lbl">Gravações em</span><code id="gl-dir-path" title="${esc(recDir)}">${esc(recDir)}</code><button class="btn sm ghost" id="gl-dir" type="button">Alterar…</button></div>
    ${audioAdvancedBlockHtml({ recH, recV, recVisible: true, vertical: vChecked })}
    <div class="enc-row-grid enc-two" style="margin-top:10px">
      <label class="field"><span>Qualidade</span><select class="input" id="gl-preset">${Object.entries(S.system.presets)
      .filter(([, v]) => !v.vertical)
      .map(([k, v]) => `<option value="${k}" ${k === S.preset ? 'selected' : ''}>${v.height}p${v.fps} · ${(v.videoKbps / 1000).toFixed(1)} Mbps</option>`)
      .join('')}</select></label>
      <label class="field"><span>Encoder</span><select class="input" id="gl-enc">${S.system.ffmpeg.encoders
      .map((e) => `<option value="${e.id}" ${e.id === S.encoder ? 'selected' : ''}>${esc(e.label)}</option>`)
      .join('')}</select></label>
    </div>
    <label class="field" style="margin-top:8px"><span>Bitrate de vídeo (kbps)</span>${bitrateComboHtml({ selectId: 'gl-bitrate', inputId: 'gl-bitrate-num', value: S.bitrate || 0 })}</label>
    <div class="enc-row-grid">
      <label class="field"><span>Bitrate de áudio</span><select class="input" id="gl-audio-bitrate">${AUDIO_BITRATE_OPTS
      .map(([v, l]) => `<option value="${v}" ${v === (S.audioBitrate || 0) ? 'selected' : ''}>${esc(l)}</option>`)
      .join('')}</select></label>
      <label class="field"><span>Controle de taxa</span><select class="input" id="gl-rc">${RATE_CONTROL_OPTS
      .map(([v, l]) => `<option value="${v}" ${v === (S.rateControl || 'cbr') ? 'selected' : ''}>${esc(l)}</option>`)
      .join('')}</select></label>
    </div>
    <p class="hint enc-total-hint" id="gl-enc-total"></p>
    ${S.system.ffmpeg.available ? '' : `<p class="hint" style="color:hsl(354 90% 72%)">${esc(S.system.ffmpeg.error)}</p>`}
    <div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="gl-go">${icons.record} Começar a gravar</button></div>`,
    {
      onMount(m, close) {
        const isHV = () => $('input[name=glv]:checked', m)?.value === 'hv';
        const syncAdv = () => syncAudioAdvancedUi(m, { vertical: isHV(), recVisible: true });
        void wireAudioAdvanced(m, { vertical: isHV, recVisible: () => true, onChange: syncAdv });
        $$('input[name=glv]', m).forEach((i) => (i.onchange = syncAdv));
        $('#gl-dir', m).onclick = async () => {
          const dir = await chooseRecordingsDir(S.system.recordingsDir);
          if (!dir) return;
          S.system.recordingsDir = dir;
          const c = $('#gl-dir-path', m);
          c.textContent = dir;
          c.title = dir;
        };
        const recBr = wireBitrateCombo(m, {
          selectId: 'gl-bitrate',
          inputId: 'gl-bitrate-num',
          audioSelectId: 'gl-audio-bitrate',
          rcSelectId: 'gl-rc',
          totalId: 'gl-enc-total',
          getPreset: () => S.system.presets[$('#gl-preset', m)?.value || S.preset],
        });
        $('#gl-preset', m)?.addEventListener('change', () => recBr.updateTotal());
        $('#gl-go', m).onclick = () => {
          const vertical = isHV();
          const rawVk = Math.round(Number($('#gl-bitrate-num', m)?.value) || 0);
          if (rawVk > 0 && (rawVk < 300 || rawVk > 60000)) return toast('O bitrate de vídeo deve ficar entre 300 e 60000 kbps.', 'err');
          const advanced = !!S.brand.audioAdvanced;
          const recordBusH = advanced ? normalizeAudioBus($('#gl-rec-audio-h', m)?.value) : 'program';
          const recordBusV = advanced ? normalizeAudioBus($('#gl-rec-audio-v', m)?.value || recordBusH) : 'program';
          close({ vertical, preset: $('#gl-preset', m).value, bitrate: recBr.read(), audioBitrate: Number($('#gl-audio-bitrate', m)?.value) || 0, rateControl: $('#gl-rc', m)?.value === 'vbr' ? 'vbr' : 'cbr', encoder: $('#gl-enc', m).value, advanced, recordBusH, recordBusV });
        };
      },
    },
  );
  if (!result) return;
  if (typeof result.bitrate === 'number') S.bitrate = result.bitrate;
  if (typeof result.audioBitrate === 'number') S.audioBitrate = result.audioBitrate;
  if (result.rateControl === 'cbr' || result.rateControl === 'vbr') S.rateControl = result.rateControl;
  if (result.preset !== S.preset) {
    S.preset = result.preset;
    applyPreset();
  }
  S.encoder = result.encoder;
  if (!vBusy) S.brand.recVert = result.vertical;
  if (result.advanced) {
    S.brand.recordAudioBus = result.recordBusH;
    S.brand.recordAudioBusV = result.recordBusV;
  }
  saveStudio();

  await startRecording(result);
  if (result.vertical && S.recording) {
    if (!S.vlive) {
      await startVertical({ destinationIds: [], record: true, linked: true });
      buildVDests();
    } else if (vLinked() && !S.vlive.record) {
      if (audioGroups?.hasVertical()) {
        await startVertical({ destinationIds: S.vlive.destinationIds || [], record: true, linked: true });
      } else {
        vBroadcaster.startRecord();
        vPatch({ record: true });
      }
    }
  }
}

async function startRecording({ vertical }) {
  const recBtn = $('#btn-record');
  recBtn.disabled = true;
  try {
    const advanced = audioAdvancedOn() && !!audioGroups;
    if (advanced) {
      const bus = normalizeAudioBus(S.brand.recordAudioBus || PROGRAM_BUS);
      await audioGroups.start({
        vertical: false,
        destinations: [],
        recordBus: bus,
        preset: S.preset,
        presetInfo: S.system.presets[S.preset],
        encoder: S.encoder,
        videoKbps: S.bitrate || S.system.presets[S.preset].videoKbps,
        ...broadcastAudioParams(S.preset),
        keyframeSec: Number(S.brand.keyframeSec) || 2,
      });
      syncAudioGroupsState();
      if (!audioGroups.hasHorizontal()) throw new Error('Não foi possível iniciar a gravação local.');
      renderLiveStats();
      toast('Gravação iniciada!', 'ok');
      pushStudioState();
      return;
    }
    if (broadcaster?.active) {
      broadcaster.startRecord();
    } else {
      setupBroadcasterEvents();
      const st = await broadcaster.start({
        studioId,
        stream: programStream,
        destinationIds: [],
        record: true,
        preset: S.preset,
        presetInfo: S.system.presets[S.preset],
        encoder: S.encoder,
        videoKbps: S.bitrate || S.system.presets[S.preset].videoKbps,
        ...broadcastAudioParams(S.preset),
        keyframeSec: Number(S.brand.keyframeSec) || 2,
      });
      S.status = st;
    }
    S.recording = { startedAt: Date.now(), vertical: !!vertical };
    syncLiveCompat();
    toast('Gravação iniciada!', 'ok');
    pushStudioState();
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    recBtn.disabled = false;
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
  }
}

async function stopRecord() {
  if (!S.recording) return;
  if (!(await confirmDialog('Deseja parar a gravação local?', { ok: 'Parar gravação', danger: true }))) return;
  if (!S.recording) return;
  if (audioGroups?.hasHorizontal()) {
    const vl = vLinked();
    audioGroups.stopRecord(false);
    if (vl) audioGroups.stopRecord(true);
    syncAudioGroupsState();
    S.recording = null;
    syncLiveCompat();
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
    pushStudioState();
    toast('Gravação finalizada e salva em MP4', 'ok');
    return;
  }
  if (S.streaming) {
    broadcaster?.stopRecord();
  } else {
    broadcaster?.stop();
  }
  // vertical vinculada: para só a gravação dela; se ela também estiver transmitindo, continua no ar
  const v = vLinked();
  if (v?.record) {
    if (v.destinationIds?.length) {
      vBroadcaster.stopRecord();
      vPatch({ record: false });
    } else {
      vBroadcaster.stop();
    }
  }
  const _recEnd = { kind: 'Gravação', startedAt: S.recording?.startedAt || 0, avgBitrate: S.status?.bitrate || '', drops: S.status?.dropFrames || 0, files: (S.status?.outputs || []).filter((o) => o.kind === 'record' && o.file).map((o) => o.file) };
  S.recording = null;
  syncLiveCompat();
  renderLiveStats();
  if (tabOpen('output')) renderOutputPanel();
  pushStudioState();
  toast('Gravação finalizada e salva em MP4', 'ok');
  onAir.showPostLiveSummary?.(_recEnd);
}

async function stopRecordNow() {
  if (!S.recording) return false;
  const _recSum = { kind: 'Gravação', startedAt: S.recording.startedAt, avgBitrate: S.status?.bitrate || '', drops: S.status?.dropFrames || 0, files: (S.status?.outputs || []).filter((o) => o.kind === 'record' && o.file).map((o) => o.file) };
  if (audioGroups?.hasHorizontal()) {
    const vl = vLinked();
    audioGroups.stopRecord(false);
    if (vl) audioGroups.stopRecord(true);
    syncAudioGroupsState();
    S.recording = null;
    syncLiveCompat();
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
    pushStudioState();
    toast('Gravação finalizada e salva em MP4', 'ok');
    onAir.showPostLiveSummary?.(_recSum);
    return true;
  }
  if (S.streaming) broadcaster?.stopRecord();
  else broadcaster?.stop();
  const v = vLinked();
  if (v?.record) {
    if (v.destinationIds?.length) {
      vBroadcaster.stopRecord();
      vPatch({ record: false });
    } else {
      vBroadcaster.stop();
    }
  }
  S.recording = null;
  syncLiveCompat();
  renderLiveStats();
  if (tabOpen('output')) renderOutputPanel();
  pushStudioState();
  toast('Gravação finalizada e salva em MP4', 'ok');
  onAir.showPostLiveSummary?.(_recSum);
  return true;
}

// =====================================================================
// Transmissão ao Vivo (Independente)
// =====================================================================
async function openGoLive() {
  try {
    S.destinations = await api('/destinations');
  } catch { }
  const recDir = S.system.recordingsDir || '';
  const vWanted = S.brand.liveVert ?? !!S.brand.vOn;
  // vertical vinculada que só está gravando: dá para colocar os destinos verticais no ar nela
  const vLinkRec = !!(vLinked() && !S.vlive.destinationIds?.length);
  const vBusy = !!S.vlive && !vLinkRec;
  const vChecked = vWanted && !vBusy;
  const hDests = S.destinations.filter((d) => destFormat(d) === 'h');
  const vDests = S.destinations.filter((d) => destFormat(d) === 'v');
  const vSel = new Set(S.brand.vdest || vDests.filter((d) => d.enabled).map((d) => d.id));
  const destRow = (d, name, checked) => {
    const st = destState(d);
    const adv = audioAdvancedOn();
    const encBadge = destEncodingBadge(d);
    return `<div class="list-item card check gl-dest gl-dest-wrap">
      <label class="gl-dest-pick">
        <input type="checkbox" name="${name}" value="${d.id}" ${checked ? 'checked' : ''}>
        <span class="plat ${d.platform}">${PLATFORMS[d.platform]?.short || '⚡'}</span>
        <span class="meta"><strong>${esc(d.name)} ${fmtBadge(d)}${encBadge ? ` <span class="d-enc-badge" title="Codificação individual">${esc(encBadge)}</span>` : ''} <span class="dest-chip ${st.cls}">${st.cls === 'ok' ? '●' : '!'} ${esc(st.label)}</span></strong><span>${esc(d.url)}${d.hasKey || d.connectionId ? '' : ' · sem chave'}</span></span>
      </label>
      <label class="gl-audio-pick" data-gl-audio-wrap="${d.id}" ${adv ? '' : 'hidden'}>
        <span>Áudio</span>
        <select class="input gl-dest-audio" data-gl-audio="${d.id}" aria-label="Áudio para ${esc(d.name)}">${audioSelectOptions(d.audioBus)}</select>
      </label>
    </div>`;
  };
  const noDest = (f) => `<div class="empty gl-empty">${f === 'v' ? 'Nenhum destino vertical (9:16) cadastrado ainda.' : 'Nenhum destino horizontal (16:9) cadastrado ainda.'}</div>`;
  const addBtn = (f) => `<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm ghost gl-add" type="button" data-gl-add="${f}">${f === 'v' ? '＋ Novo destino vertical' : '＋ Novo destino horizontal'}</button><button class="btn sm ghost gl-add" type="button" data-gl-help="${f}">❓ <span>Onde pego a chave?</span></button></div>`;

  const isAlreadyRecording = !!S.recording;

  const result = await modal(
    `
    <h3>Transmitir ao vivo</h3>
    <div class="gl-scen" id="gl-scen" role="group" aria-label="Cenários de transmissão">
      <button type="button" class="gl-scen-btn" data-gl-scen="yt">YouTube + chat</button>
      <button type="button" class="gl-scen-btn" data-gl-scen="multi">Multistream 3 redes</button>
      <button type="button" class="gl-scen-btn" data-gl-scen="vertical">Vertical TikTok + Pad</button>
      <button type="button" class="gl-scen-btn" data-gl-scen="record">Só gravar</button>
      <button type="button" class="gl-scen-btn" data-gl-scen="last">Retomar última</button>
    </div>
    <p class="sub">${S.system.platform === 'android' ? 'Escolha o formato e os destinos. A codificação usa o hardware do aparelho.' : 'Escolha o formato e os destinos. Todo o processamento acontece neste PC via FFmpeg.'}</p>
    <div class="rec-choice" role="radiogroup" aria-label="O que transmitir">
      <label class="rc-opt"><input type="radio" name="glv" value="h" ${vChecked ? '' : 'checked'}><span class="rc-ico h"></span><span class="rc-txt"><strong>Só horizontal</strong><span>16:9 · YouTube, Facebook, Twitch…</span></span></label>
      <label class="rc-opt ${vBusy ? 'disabled' : ''}"><input type="radio" name="glv" value="hv" ${vChecked ? 'checked' : ''} ${vBusy ? 'disabled' : ''}><span class="rc-ico hv"></span><span class="rc-txt"><strong>Horizontal + vertical</strong><span>16:9 e 9:16 juntos · + Instagram, TikTok, Shorts</span></span></label>
    </div>
    ${vBusy ? '<p class="hint gl-note">A saída vertical já está ativa no painel Vertical e continua independente.</p>' : ''}
    <div class="gl-sec" id="gl-sec-h">
      <div class="gl-sec-hd"><span class="rc-ico h sm"></span><strong>Destinos horizontais</strong><span class="hint">16:9</span></div>
      <div class="list gl-list">${hDests.length ? hDests.map((d) => destRow(d, 'dest', d.enabled)).join('') : noDest('h')}</div>
      ${addBtn('h')}
    </div>
    <div class="gl-sec" id="gl-sec-v" ${vChecked ? '' : 'hidden'}>
      <div class="gl-sec-hd"><span class="rc-ico v sm"></span><strong>Destinos verticais</strong><span class="hint">9:16 · layout do painel Vertical</span></div>
      <div class="list gl-list">${vDests.length ? vDests.map((d) => destRow(d, 'vdest-gl', vSel.has(d.id))).join('') : noDest('v')}</div>
      ${addBtn('v')}
    </div>
    ${isAlreadyRecording ? '<p class="hint" style="color:var(--ok);margin:6px 0">⏺ Gravação local já está ativa.</p>' : `<label class="check gl-rec-row"><input type="checkbox" id="gl-rec" ${S.brand.liveRec ? 'checked' : ''}> <span>Também gravar MP4 neste PC <span class="hint" id="gl-rec-hint">${vChecked ? '(horizontal e vertical)' : ''}</span></span></label>`}
    <div class="rec-where" id="gl-where" ${isAlreadyRecording || S.brand.liveRec ? '' : 'hidden'}><span class="rw-lbl">Gravações em</span><code id="gl-dir-path" title="${esc(recDir)}">${esc(recDir)}</code><button class="btn sm ghost" id="gl-dir" type="button">Alterar…</button></div>
    ${audioAdvancedBlockHtml({ recH: normalizeAudioBus(S.brand.recordAudioBus), recV: normalizeAudioBus(S.brand.recordAudioBusV || S.brand.recordAudioBus), recVisible: !!S.recording || !!S.brand.liveRec, vertical: vChecked })}
    <div class="enc-row-grid enc-two" style="margin-top:10px">
      <label class="field"><span>Qualidade (horizontal)</span><select class="input" id="gl-preset">${Object.entries(S.system.presets)
      .filter(([, v]) => !v.vertical)
      .map(([k, v]) => `<option value="${k}" ${k === S.preset ? 'selected' : ''}>${v.height}p${v.fps} · ${(v.videoKbps / 1000).toFixed(1)} Mbps</option>`)
      .join('')}</select></label>
      <label class="field"><span>Encoder</span><select class="input" id="gl-enc">${S.system.ffmpeg.encoders
      .map((e) => `<option value="${e.id}" ${e.id === S.encoder ? 'selected' : ''}>${esc(e.label)}</option>`)
      .join('')}</select></label>
    </div>
    <label class="field" style="margin-top:8px"><span>Bitrate de vídeo (kbps)</span>${bitrateComboHtml({ selectId: 'gl-bitrate', inputId: 'gl-bitrate-num', value: S.bitrate || 0 })}</label>
    <div class="enc-row-grid">
      <label class="field"><span>Bitrate de áudio</span><select class="input" id="gl-audio-bitrate">${AUDIO_BITRATE_OPTS
      .map(([v, l]) => `<option value="${v}" ${v === (S.audioBitrate || 0) ? 'selected' : ''}>${esc(l)}</option>`)
      .join('')}</select></label>
      <label class="field"><span>Controle de taxa</span><select class="input" id="gl-rc">${RATE_CONTROL_OPTS
      .map(([v, l]) => `<option value="${v}" ${v === (S.rateControl || 'cbr') ? 'selected' : ''}>${esc(l)}</option>`)
      .join('')}</select></label>
      <label class="field"><span>Keyframe (GOP)</span><select class="input" id="gl-gop">${KEYFRAME_OPTS
      .map(([v, l]) => `<option value="${v}" ${v === (Number(S.brand.keyframeSec) || 2) ? 'selected' : ''}>${esc(l)}</option>`)
      .join('')}</select></label>
    </div>
    <p class="hint enc-total-hint" id="gl-enc-total"></p>
    <div class="gl-check" id="gl-check"></div>
    <label class="check gl-count-row"><input type="checkbox" id="gl-count" ${S.brand.liveCountdown !== false ? 'checked' : ''}> <span>Contagem 3‑2‑1 antes de entrar <span class="hint">(só aparece aqui no estúdio)</span></span></label>
    ${S.system.ffmpeg.available ? '' : `<p class="hint" style="color:hsl(354 90% 72%)">${esc(S.system.ffmpeg.error)}</p>`}
    <div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn live" id="gl-go">${icons.broadcast} Entrar ao vivo</button></div>`,
    {
      onMount(m, close) {
        const isHV = () => $('input[name=glv]:checked', m)?.value === 'hv';
        const sync = () => {
          const hv = isHV();
          const sv = $('#gl-sec-v', m);
          if (sv) sv.hidden = !hv;
          const rec = isAlreadyRecording || !!$('#gl-rec', m)?.checked;
          $('#gl-where', m).hidden = !rec;
          const hint = $('#gl-rec-hint', m);
          if (hint) hint.textContent = hv ? '(horizontal e vertical)' : '';
          const go = $('#gl-go', m);
          go.innerHTML = `${icons.broadcast} ${hv ? 'Entrar ao vivo (16:9 + 9:16)' : 'Entrar ao vivo'}`;
          syncAudioAdvancedUi(m, { vertical: hv, recVisible: rec });
          // checagem pré-live: mic, imagem, chaves e disco antes de apertar o botão
          const destIds = [...$$('input[name=dest]:checked', m), ...(hv ? $$('input[name=vdest-gl]:checked', m) : [])].map((i) => i.value);
          onAir.preflight($('#gl-check', m), { destIds, record: rec, lastSignal: () => meters?.lastSignal() || 0, hasMic: () => !!meters?.hasMic(), api });
        };
        $$('input[name=glv]', m).forEach((i) => (i.onchange = sync));
        $$('input[name=dest], input[name=vdest-gl]', m).forEach((i) => (i.onchange = sync));
        const rc = $('#gl-rec', m);
        if (rc) rc.onchange = sync;
        // Avançado: switch e seletores de áudio (ocultos no modo normal; mesma tela de transmissão).
        wireAudioAdvanced(m, {
          vertical: isHV,
          recVisible: () => isAlreadyRecording || !!$('#gl-rec', m)?.checked,
          onChange: () => sync(),
        });
        // ---- cenários: 1 clique monta formato + destinos + gravação ----
        const liveProfileKey = `castdeck.liveProfile.${studioId}`;
        const readProfile = () => {
          try {
            return JSON.parse(localStorage.getItem(liveProfileKey) || 'null');
          } catch {
            return null;
          }
        };
        const checkOnly = (ids, hv) => {
          m.querySelectorAll('input[name=glv]').forEach((r) => (r.checked = r.value === (hv ? 'hv' : 'h')));
          const want = new Set(ids || []);
          m.querySelectorAll('input[name=dest], input[name=vdest-gl]').forEach((i) => (i.checked = want.has(i.value)));
          sync();
        };
        $$('[data-gl-scen]', m).forEach((b) => {
          b.onclick = () => {
            const kind = b.dataset.glScen;
            const hD = S.destinations.filter((d) => destFormat(d) === 'h');
            const vD = S.destinations.filter((d) => destFormat(d) === 'v');
            if (kind === 'yt') {
              const yt = hD.filter((d) => d.platform === 'youtube');
              checkOnly((yt.length ? yt : hD).map((d) => d.id), false);
              if (rc) {
                rc.checked = isAlreadyRecording || !!S.brand.liveRec;
                sync();
              }
            } else if (kind === 'multi') {
              checkOnly(hD.slice(0, 3).map((d) => d.id), false);
            } else if (kind === 'vertical') {
              checkOnly(vD.map((d) => d.id), true);
            } else if (kind === 'record') {
              checkOnly([], false);
              if (rc) {
                rc.checked = true;
                sync();
              }
            } else if (kind === 'last') {
              const prof = readProfile();
              if (!prof) return toast('Ainda não há uma transmissão anterior neste estúdio.', 'err');
              checkOnly(prof.destIds || [], !!prof.hv);
              if (prof.preset) {
                const sel = $('#gl-preset', m);
                if (sel) sel.value = prof.preset;
              }
              if (rc) {
                rc.checked = !!prof.record || isAlreadyRecording;
                sync();
              }
            }
          };
        });
        sync();
        $$('[data-gl-add]', m).forEach(
          (b) =>
          (b.onclick = () => {
            close(null);
            setTimeout(async () => {
              await editDestination(null, { format: b.dataset.glAdd });
              await refreshDestinations();
              openGoLive();
            }, 50);
          }),
        );
        $$('[data-gl-help]', m).forEach((b) => (b.onclick = () => showKeyHelp(b.dataset.glHelp === 'v' ? 'instagram' : 'youtube')));
        const countBox = $('#gl-count', m);
        if (countBox) countBox.onchange = () => {
          S.brand.liveCountdown = countBox.checked;
          saveStudio();
        };
        $('#gl-dir', m).onclick = async () => {
          const dir = await chooseRecordingsDir(S.system.recordingsDir);
          if (!dir) return;
          S.system.recordingsDir = dir;
          const c = $('#gl-dir-path', m);
          c.textContent = dir;
          c.title = dir;
        };
        const glBr = wireBitrateCombo(m, {
          selectId: 'gl-bitrate',
          inputId: 'gl-bitrate-num',
          audioSelectId: 'gl-audio-bitrate',
          rcSelectId: 'gl-rc',
          totalId: 'gl-enc-total',
          getPreset: () => S.system.presets[$('#gl-preset', m)?.value || S.preset],
        });
        $('#gl-preset', m)?.addEventListener('change', () => glBr.updateTotal());
        $('#gl-go', m).onclick = () => {
          const vertical = isHV();
          const destinationIds = $$('input[name=dest]:checked', m).map((i) => i.value);
          const vDestinationIds = !vertical ? [] : $$('input[name=vdest-gl]:checked', m).map((i) => i.value);
          const record = isAlreadyRecording || !!$('#gl-rec', m)?.checked;
          if (!destinationIds.length && !vDestinationIds.length) return toast('Selecione ao menos um destino de transmissão.', 'err');
          if (!destinationIds.length) return toast('Escolha um destino horizontal.', 'err');
          if (vertical && !vDestinationIds.length) return toast('Escolha um destino vertical.', 'err');
          const rawVk = Math.round(Number($('#gl-bitrate-num', m)?.value) || 0);
          if (rawVk > 0 && (rawVk < 300 || rawVk > 60000)) return toast('O bitrate de vídeo deve ficar entre 300 e 60000 kbps.', 'err');
          const advanced = !!S.brand.audioAdvanced;
          const destAudio = {};
          if (advanced) $$('.gl-dest-audio', m).forEach((sel) => { destAudio[sel.dataset.glAudio] = normalizeAudioBus(sel.value); });
          const recordBusH = advanced ? normalizeAudioBus($('#gl-rec-audio-h', m)?.value) : 'program';
          const recordBusV = advanced ? normalizeAudioBus($('#gl-rec-audio-v', m)?.value || recordBusH) : 'program';
          close({ destinationIds, vDestinationIds, record, preset: $('#gl-preset', m).value, bitrate: glBr.read(), audioBitrate: Number($('#gl-audio-bitrate', m)?.value) || 0, rateControl: $('#gl-rc', m)?.value === 'vbr' ? 'vbr' : 'cbr', encoder: $('#gl-enc', m).value, keyframeSec: Number($('#gl-gop', m)?.value) || 2, vertical, countdown: !!$('#gl-count', m)?.checked, advanced, destAudio, recordBusH, recordBusV });
        };
      },
    },
  );
  if (!result) return;
  if (typeof result.bitrate === 'number') S.bitrate = result.bitrate;
  if (typeof result.audioBitrate === 'number') S.audioBitrate = result.audioBitrate;
  if (result.rateControl === 'cbr' || result.rateControl === 'vbr') S.rateControl = result.rateControl;
  if (result.preset !== S.preset) {
    S.preset = result.preset;
    applyPreset();
  }
  S.encoder = result.encoder;
  S.brand.keyframeSec = [1, 2, 3, 4].includes(result.keyframeSec) ? result.keyframeSec : 2;
  if (!vBusy) S.brand.liveVert = result.vertical;
  S.brand.liveRec = result.record;
  if (result.vertical) S.brand.vdest = result.vDestinationIds;
  S.brand.liveCountdown = !!result.countdown;
  if (result.advanced) {
    // Persistir a escolha de áudio dos destinos selecionados e das gravações.
    const selectedIds = new Set([...result.destinationIds, ...(result.vertical ? result.vDestinationIds : [])]);
    const updates = [];
    for (const [id, bus] of Object.entries(result.destAudio || {})) {
      if (!selectedIds.has(id)) continue;
      const d = S.destinations.find((x) => x.id === id);
      if (!d) continue;
      const next = normalizeAudioBus(bus);
      if (normalizeAudioBus(d.audioBus) !== next) {
        d.audioBus = next;
        updates.push(api('/destinations/' + id, { method: 'PUT', body: { ...d, audioBus: next } }));
      }
    }
    if (updates.length) {
      try { await Promise.all(updates); } catch (e) { toast('Não foi possível salvar o áudio de um destino: ' + e.message, 'err'); }
    }
    S.brand.recordAudioBus = normalizeAudioBus(result.recordBusH);
    S.brand.recordAudioBusV = normalizeAudioBus(result.recordBusV || result.recordBusH);
  }
  saveStudio();

  if (result.countdown && !(await onAir.countdown(3))) return toast('Entrada ao vivo cancelada');
  if (S.streaming) return; // alguém (co-host/outra aba) já entrou ao vivo durante a contagem
  // Horizontal e vertical são transmissões independentes: sobe uma sem esperar a
  // outra terminar. Se uma falhar, a outra continua no ar em vez de ficar só uma.
  const vRequested = !!result.vertical;
  const vStartedHere = vRequested && !S.vlive;
  if (audioAdvancedOn() && audioGroups) {
    // Avançado: cada bus vira um grupo; horizontal e vertical sobem em paralelo.
    const hTask = startLive(result).catch((e) => toast('Horizontal: ' + e.message, 'err'));
    const vTask = vRequested
      ? startVertical({ destinationIds: result.vDestinationIds, record: result.record, linked: true }).catch((e) => toast('Vertical: ' + e.message, 'err'))
      : Promise.resolve();
    await Promise.all([hTask, vTask]);
    if (vRequested) buildVDests();
    return;
  }
  const hTask = startLive(result).catch((e) => toast('Horizontal: ' + e.message, 'err'));
  const vTask = vStartedHere
    ? startVertical({ destinationIds: result.vDestinationIds, record: result.record, linked: true }).catch((e) => toast('Vertical: ' + e.message, 'err'))
    : Promise.resolve();
  await Promise.all([hTask, vTask]);
  if (vRequested) {
    if (vStartedHere) {
      buildVDests();
    } else if (S.vlive && vLinked()) {
      // a vertical já estava gravando (botão Gravar): agora ela também vai ao ar
      vBroadcaster.startDestinations(result.vDestinationIds);
      if (result.record && !S.vlive.record) vBroadcaster.startRecord();
      vPatch({ destinationIds: result.vDestinationIds, record: S.vlive.record || !!result.record });
      buildVDests();
      toast('Vertical AO VIVO!', 'ok');
    }
  }
}

// Antes de entrar ao vivo: renova a live dos destinos conectados (OAuth) e liga o chat daquela live.
// Só os destinos com "Conectar conta" passam por aqui; os de chave manual seguem como sempre.
async function prepareConnectedDestinations(destinationIds = []) {
  const prepared = [];
  for (const id of destinationIds) {
    const d = (S.destinations || []).find((x) => x.id === id);
    if (!d?.connectionId) continue;
    try {
      const r = await prepareDestination(d, { title: `CastDeck · ${S.studio?.name || 'Live'}`, studioId });
      if (r?.destination) {
        Object.assign(d, r.destination);
        prepared.push({ dest: d, chat: r.chat || null });
      }
    } catch (e) {
      throw new Error(`${d.name}: ${e.message}`);
    }
  }
  // chat pareado (YouTube/Twitch): entra sozinho na aba Redes
  for (const p of prepared) {
    if (!p.chat?.target) continue;
    try {
      await social?.addSource?.(p.chat.type, p.chat.target);
    } catch {}
  }
  if (prepared.length) await refreshDestinations().catch(() => {});
  return prepared;
}

async function startLive({ destinationIds, record, vertical }) {
  const btn = $('#btn-live');
  btn.disabled = true;
  try {
    if (audioAdvancedOn() && audioGroups) {
      await prepareConnectedDestinations(destinationIds);
      const dests = (destinationIds || []).map((id) => S.destinations.find((d) => d.id === id)).filter(Boolean);
      if (!dests.length) throw new Error('Nenhum destino válido selecionado.');
      const recordBus = record ? normalizeAudioBus(S.brand.recordAudioBus) : null;
      await audioGroups.start({
        vertical: false,
        destinations: dests,
        recordBus,
        preset: S.preset,
        presetInfo: S.system.presets[S.preset],
        encoder: S.encoder,
        videoKbps: S.bitrate || S.system.presets[S.preset].videoKbps,
        ...broadcastAudioParams(S.preset),
        keyframeSec: Number(S.brand.keyframeSec) || 2,
      });
      syncAudioGroupsState();
      if (!audioGroups.hasHorizontal()) throw new Error('Não foi possível iniciar a transmissão.');
      try {
        localStorage.setItem(
          `castdeck.liveProfile.${studioId}`,
          JSON.stringify({ destIds: destinationIds, hv: !!vertical, preset: S.preset, record: !!record || !!S.recording, at: Date.now() }),
        );
      } catch {}
      syncLiveCompat();
      toast('Você está AO VIVO!', 'ok');
      renderLiveStats();
      pushStudioState();
      return;
    }
    await prepareConnectedDestinations(destinationIds);
    if (broadcaster?.active) {
      broadcaster.startDestinations(destinationIds);
      if (record && !S.recording) {
        broadcaster.startRecord();
        S.recording = { startedAt: Date.now(), vertical: !!vertical };
      }
    } else {
      setupBroadcasterEvents();
      const st = await broadcaster.start({
        studioId,
        stream: programStream,
        destinationIds,
        record,
        preset: S.preset,
        presetInfo: S.system.presets[S.preset],
        encoder: S.encoder,
        videoKbps: S.bitrate || S.system.presets[S.preset].videoKbps,
        ...broadcastAudioParams(S.preset),
        keyframeSec: Number(S.brand.keyframeSec) || 2,
      });
      S.status = st;
      if (record) {
        S.recording = { startedAt: Date.now(), vertical: !!vertical };
      }
    }
    S.streaming = { startedAt: Date.now(), destinationIds, vertical: !!vertical };
    // guarda o perfil para o cenário "Retomar última" (destinos + preset + formato + gravação)
    try {
      localStorage.setItem(
        `castdeck.liveProfile.${studioId}`,
        JSON.stringify({ destIds: destinationIds, hv: !!vertical, preset: S.preset, record: !!record || !!S.recording, at: Date.now() }),
      );
    } catch {}
    syncLiveCompat();
    toast('Você está AO VIVO!', 'ok');
    pushStudioState();
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    btn.disabled = false;
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
  }
}

async function stopLive() {
  if (!S.streaming) return;
  const vl = vLinked();
  const both = vl?.destinationIds?.length ? ' (horizontal e vertical)' : '';
  if (!(await confirmDialog(`Encerrar a transmissão ao vivo${both}?`, { ok: 'Encerrar', danger: true }))) return;
  if (!S.streaming) return;
  if (audioGroups?.hasHorizontal()) {
    audioGroups.stopDestinations(false);
    if (vl?.destinationIds?.length) audioGroups.stopDestinations(true);
    syncAudioGroupsState();
    S.streaming = null;
    syncLiveCompat();
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
    pushStudioState();
    toast('Transmissão ao vivo encerrada', 'ok');
    return;
  }
  if (S.recording) {
    broadcaster?.stopDestinations();
  } else {
    broadcaster?.stop();
  }
  // vertical vinculada: tira só os destinos dela do ar; se estiver gravando, a gravação continua
  const v = vLinked();
  if (v?.destinationIds?.length) {
    if (v.record) {
      vBroadcaster.stopDestinations();
      vPatch({ destinationIds: [] });
    } else {
      vBroadcaster.stop();
    }
  }
  const _liveEnd = { kind: 'Transmissão', startedAt: S.streaming?.startedAt || 0, avgBitrate: S.status?.bitrate || '', drops: (S.status?.outputs || []).reduce((a, o) => a + (Number(o.restarts) || 0) + (Number(o.drops) || 0), 0), files: (S.status?.outputs || []).filter((o) => o.kind === 'record' && o.file).map((o) => o.file) };
  S.streaming = null;
  syncLiveCompat();
  renderLiveStats();
  if (tabOpen('output')) renderOutputPanel();
  pushStudioState();
  toast('Transmissão ao vivo encerrada', 'ok');
  onAir.showPostLiveSummary?.(_liveEnd);
}

async function stopLiveNow() {
  if (!S.streaming) return false;
  const _liveSum = { kind: 'Transmissão', startedAt: S.streaming.startedAt, avgBitrate: S.status?.bitrate || '', drops: (S.status?.outputs || []).reduce((a, o) => a + (Number(o.restarts) || 0) + (Number(o.drops) || 0), 0), files: (S.status?.outputs || []).filter((o) => o.kind === 'record' && o.file).map((o) => o.file) };
  const vl = vLinked();
  if (audioGroups?.hasHorizontal()) {
    audioGroups.stopDestinations(false);
    if (vl?.destinationIds?.length) audioGroups.stopDestinations(true);
    syncAudioGroupsState();
    S.streaming = null;
    syncLiveCompat();
    renderLiveStats();
    if (tabOpen('output')) renderOutputPanel();
    pushStudioState();
    toast('Transmissão ao vivo encerrada', 'ok');
    onAir.showPostLiveSummary?.(_liveSum);
    return true;
  }
  if (S.recording) broadcaster?.stopDestinations();
  else broadcaster?.stop();
  const v = vLinked();
  if (v?.destinationIds?.length) {
    if (v.record) {
      vBroadcaster.stopDestinations();
      vPatch({ destinationIds: [] });
    } else {
      vBroadcaster.stop();
    }
  }
  S.streaming = null;
  syncLiveCompat();
  renderLiveStats();
  if (tabOpen('output')) renderOutputPanel();
  pushStudioState();
  toast('Transmissão ao vivo encerrada', 'ok');
  onAir.showPostLiveSummary?.(_liveSum);
  return true;
}

// botões REC/LIVE, selos no programa e pílula de saúde: tudo em onair.js
function renderLiveStats() {
  onAir.render();
  liveSafety?.syncLiveState?.();
}
setInterval(() => (S.streaming || S.recording || S.vlive) && renderLiveStats(), 1000);

// =====================================================================
// Modais: convite e ajustes
// =====================================================================
async function showInvite() {
  let sys = S.system;
  try {
    sys = await api('/system');
  } catch { }
  // corpo da janela: refeito sozinho enquanto o túnel conecta (o usuário só espera, não precisa reabrir)
  const body = (sys) => {
    const t = sys.tunnel || {};
    const links = [];
    if (t.url) links.push({ label: '🌐 Internet (qualquer lugar)', url: `${t.url}/join/${studioId}`, main: true });
    for (const l of sys.lan) links.push({ label: `Rede local · ${l.name}`, url: `${l.url}/join/${studioId}` });
    const tunnelMsg = {
      on: '',
      downloading: `⏳ Preparando a conexão para convidados de fora (${Math.round(Number(t.download?.progress) || 0)}%)… aguarde, o link de Internet aparece aqui sozinho.`,
      starting: '⏳ Conectando para receber convidados de fora… aguarde alguns segundos, o link de Internet aparece aqui sozinho.',
      off: 'A conexão para convidados de fora está desligada. Ative em Painel → Configurações.',
      error: `Conexão para convidados de fora indisponível: ${t.error || 'erro'}`,
    }[t.status || 'off'];
    return `${tunnelMsg ? `<div class="status-banner" style="margin-bottom:12px">${esc(tunnelMsg)}</div>` : ''}
    <div class="list">${links.length
        ? links
          .map(
            (l) => `<div class="list-item card invite-card" style="box-shadow:none;padding:10px 12px;${l.main ? 'border-color:var(--accent)' : ''}"><div class="invite-qr">${qrSvg(l.url)}</div><div class="meta"><strong>${esc(l.label)}</strong><span>${esc(l.url)}</span></div>
              <button class="btn sm ${l.main ? 'primary' : ''}" data-copy="${esc(l.url)}">${icons.copy} Copiar</button></div>`,
          )
          .join('')
        : '<div class="empty">Nenhum link disponível.</div>'
      }</div>`;
  };
  await modal(
    `
    <h3>Convidar pessoas</h3>
    <p class="sub">Envie o link para o convidado. Ele entra pelo navegador (Chrome/Edge), sem instalar nada e sem conta.</p>
    <div class="inv-body">${body(sys)}</div>
    <p class="hint" style="margin-top:14px">💡 <b>Convidado no mesmo Wi‑Fi que você?</b> Mande o link da <b>rede local</b>: é mais rápido e tem a melhor qualidade. O link de Internet é para quem está fora da sua rede (alguns roteadores não o ligam a aparelhos da própria casa; nesse caso, o convidado pode usar os dados móveis).</p>
    <p class="hint">O link de Internet muda cada vez que o CastDeck é reiniciado. O link de rede local usa certificado autoassinado (o navegador mostra um aviso; clique em <b>Avançado → Continuar</b>).</p>
    <p class="hint">Quem estiver em rede muito restritiva pode não conectar sem um servidor TURN — configure em Painel → Configurações.</p>
    <div class="modal-actions"><button class="btn primary" data-close>Pronto</button></div>`,
    {
      onMount(m) {
        const bind = () => $$('[data-copy]', m).forEach((b) => (b.onclick = () => copyText(b.dataset.copy)));
        bind();
        let last = `${sys.tunnel?.status}|${sys.tunnel?.url}|${sys.tunnel?.download?.progress}`;
        const tick = async () => {
          if (!m.isConnected) return;
          const st = sys.tunnel?.status;
          if (st === 'starting' || st === 'downloading') {
            try {
              sys = await api('/system');
              const key = `${sys.tunnel?.status}|${sys.tunnel?.url}|${sys.tunnel?.download?.progress}`;
              if (key !== last && m.isConnected) {
                last = key;
                $('.inv-body', m).innerHTML = body(sys);
                bind();
                if (sys.tunnel?.status === 'on') toast('Link de Internet pronto!', 'ok');
              }
            } catch { }
          }
          setTimeout(tick, 1500);
        };
        setTimeout(tick, 1500);
      },
    },
  );
}

// Câmera USB/UVC no Android: o WebView não a enxerga via getUserMedia; o servidor
// nativo abre a AUSBC e publica JPEGs em /uvc/stream. A fonte abaixo é uma imagem MJPEG.
let uvcOfferLast = '';

function startUvcOfferPolling() {
  setInterval(async () => {
    const src = S.sources.get('uvc:1');
    if (src) {
      // Se a fonte ficou de uma sessão anterior mas o dispositivo não está aberto,
      // remove o card para o fluxo de "detectou → pergunta" rodar limpo.
      try {
        const st = await uvcJson('/uvc/status');
        if (!st.open) {
          removeSource('uvc:1');
          uvcOfferLast = '';
          return;
        }
      } catch { return; }
      // A sessão pode restaurar a fonte de vídeo sem o áudio; religa o UAC quando falta.
      if (!src.uvcAudio && !src.uvcAudioStarting) {
        src.uvcAudioStarting = true;
        stopUvcAudio(src);
        startUvcAudio(src, 'usb')
          .catch(() => { })
          .finally(() => { src.uvcAudioStarting = false; });
      }
      return;
    }
    try {
      const st = await uvcJson('/uvc/status');
      if (st.offer && st.offerId && st.offerId !== uvcOfferLast) {
        uvcOfferLast = st.offerId;
        await offerUvcSource(st);
      }
    } catch { }
  }, 1200);
}

async function offerUvcSource(st) {
  const name = st.device || 'Câmera USB';
  const use = await modal(
    `<div class="addcam-head"><div><h3>Câmera USB conectada</h3><p class="sub">O Android detectou <b>${esc(name)}</b>. Deseja colocá-la como fonte do estúdio?</p></div></div>
     <div class="modal-actions"><button class="btn ghost" type="button" data-close>Não</button><button class="btn primary" type="button" id="uvc-offer-yes">Usar como fonte</button></div>`,
    { onMount(m, close) { $('#uvc-offer-yes', m).onclick = () => close('yes'); } },
  );
  if (use === 'yes') {
    try {
      const st = await uvcJson('/uvc/status');
      const devId = Array.isArray(st.devices) ? st.devices[0]?.id : null;
      if (!devId) throw new Error('dispositivo não encontrado');
      const q = new URLSearchParams({ id: devId, w: '1280', h: '720', fps: '30' });
      const oj = await uvcJson('/uvc/open?' + q.toString(), { method: 'POST' });
      if (oj.error) throw new Error(oj.error);
      await waitUvcStream();
      await addUvcSource(name, 'usb');
      toast('Câmera USB adicionada ao palco.', 'ok');
    } catch (e) {
      toast('Câmera USB: ' + e.message, 'err');
    }
  } else {
    await uvcJson('/uvc/dismiss', { method: 'POST' }).catch(() => { });
  }
}

// Câmera USB/UVC no Android: o WebView não a enxerga via getUserMedia; o servidor
// nativo abre a AUSBC e publica JPEGs em /uvc/stream. A fonte abaixo é uma imagem MJPEG.
async function uvcJson(url, options = {}) {
  const r = await fetch(url, { cache: 'no-store', ...options });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch {
    throw new Error(`resposta inválida do servidor (${r.status})`);
  }
  if (!r.ok && !data.error) throw new Error(`servidor respondeu ${r.status}`);
  return data;
}
async function openUvcDialog() {
  let list = [];
  try {
    list = await uvcJson('/uvc/devices');
  } catch (e) {
    toast('Não foi possível consultar as câmeras USB: ' + e.message, 'err');
    return;
  }
  if (!Array.isArray(list) || !list.length) {
    let extra = '';
    try {
      const d = await uvcJson('/uvc/diag');
      extra = d && typeof d.usbDevices === 'number' ? ` O Android vê ${d.usbDevices} dispositivo(s) USB no total.` : '';
    } catch { }
    toast('Nenhuma câmera UVC encontrada.' + extra + ' Conecte a webcam/placa por OTG e tente de novo.', 'err');
    return;
  }
  const choice = await modal(
    `<div class="addcam-head"><div><h3>Câmera USB</h3><p class="sub">Webcam ou placa de captura UVC conectada por OTG. O vídeo entra como uma fonte do estúdio; use o microfone do aparelho para o áudio nesta primeira versão.</p></div></div>
     <label class="field"><span>Dispositivo</span><select class="input" id="uvc-device">${list.map((d) => `<option value="${esc(d.id)}">${esc(d.name || 'Câmera USB')}</option>`).join('')}</select></label>
     <label class="field" style="margin-top:10px"><span>Resolução</span><select class="input" id="uvc-size"><option value="640x480" selected>640 × 480</option><option value="1280x720">1280 × 720</option><option value="1920x1080">1920 × 1080</option></select></label>
     <label class="field" style="margin-top:10px"><span>Quadros por segundo</span><select class="input" id="uvc-fps"><option value="15">15</option><option value="25">25</option><option value="30" selected>30</option><option value="50">50</option><option value="60">60</option></select></label>
     <label class="field" style="margin-top:10px"><span>Áudio</span><select class="input" id="uvc-audio"><option value="usb" selected>Áudio da câmera USB (UAC)</option><option value="device">Microfone do aparelho</option><option value="none">Sem áudio</option></select></label>
     <div class="modal-actions"><button class="btn ghost" type="button" data-close>Cancelar</button><button class="btn primary" type="button" id="uvc-open">Abrir câmera USB</button></div>`,
    { onMount(m, close) { $('#uvc-open', m).onclick = () => { const id = $('#uvc-device', m).value; const [w, h] = ($('#uvc-size', m).value || '640x480').split('x'); close({ id, w: +w, h: +h, fps: +($('#uvc-fps', m).value || 30), audio: $('#uvc-audio', m).value || 'usb' }); }; } },
  );
  if (!choice) return;
  try {
    toast('Abrindo câmera USB… autorize o acesso se o Android pedir.', 'info');
    const q = new URLSearchParams({ id: choice.id, w: String(choice.w), h: String(choice.h), fps: String(choice.fps || 30) });
    const j = await uvcJson('/uvc/open?' + q.toString(), { method: 'POST' });
    if (j.error) throw new Error(j.error);
    const st = await waitUvcStream();
    const audioOk = await addUvcSource(st.device || 'Câmera USB', choice.audio);
    toast(audioOk ? 'Câmera USB adicionada ao palco.' : 'Câmera USB adicionada ao palco, mas sem áudio USB.', audioOk ? 'ok' : 'err');
  } catch (e) {
    toast('Câmera USB: ' + e.message, 'err');
  }
}

async function waitUvcStream() {
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      const st = await uvcJson('/uvc/status');
      if (st.state === 'streaming') return st;
      if (st.state === 'error') throw new Error(st.error || 'falha ao abrir');
    } catch (e) {
      if (e.message && !/fetch|Network|Failed/.test(e.message)) throw e;
    }
  }
  throw new Error('tempo esgotado. Verifique o cabo OTG e a permissão USB.');
}

async function addUvcSource(label, audio = 'usb') {
  const id = 'uvc:1';
  const isNewUvc = !S.sources.has(id);
  let s = S.sources.get(id);
  if (!s) {
    const img = document.createElement('img');
    img.alt = label;
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'contain';
    s = { id, el: img, kind: 'uvc', label, ownerId: 'host', camOff: false, uvc: true };
    S.sources.set(id, s);
  }
  s.label = label || 'Câmera USB';
  stopUvcVideo(s);
  s.el.src = '/uvc/stream?t=' + Date.now();
  s.el.onload = () => { clearTimeout(s.uvcFallback); s.uvcFallback = null; };
  s.el.onerror = () => { if (!s.uvcPolling) startUvcPolling(s); };
  // Alguns WebViews não renderizam multipart/x-mixed-replace; se o primeiro quadro
  // não chegar, troca para JPEGs atualizados em /uvc/frame.jpg.
  s.uvcFallback = setTimeout(() => { if (S.sources.has(id) && !s.el.naturalWidth) startUvcPolling(s); }, 2500);
  comp.upsertSource(id, { kind: 'uvc', label: s.label, el: s.el, camOff: false });
  if (isNewUvc) autoAddNewSourceToScene(id, s);
  if (!S.stage.includes(id) && S.stage.length < 10) setStage([...S.stage, id]);
  renderTiles();
  renderControls();
  try {
    await startUvcAudio(s, audio);
    return true;
  } catch (e) {
    toast('Vídeo USB pronto, mas o áudio USB falhou: ' + e.message + ' Escolha o microfone do aparelho na ação de áudio da miniatura.', 'err');
    return false;
  }
}

function stopUvcVideo(s) {
  if (!s) return;
  if (s.uvcFallback) { clearTimeout(s.uvcFallback); s.uvcFallback = null; }
  if (s.uvcPollTimer) { clearTimeout(s.uvcPollTimer); s.uvcPollTimer = null; }
  s.uvcPolling = false;
}

function startUvcPolling(s) {
  if (!s || s.uvcPolling) return;
  s.uvcPolling = true;
  const tick = () => {
    if (!S.sources.has(s.id)) { stopUvcVideo(s); return; }
    s.el.src = '/uvc/frame.jpg?t=' + Date.now();
    s.el.onload = () => { s.uvcPollTimer = setTimeout(tick, 80); };
    s.el.onerror = () => { s.uvcPollTimer = setTimeout(tick, 400); };
  };
  tick();
}

function stopUvcAudio(s) {
  const a = s?.uvcAudio;
  if (!a) return;
  s.uvcAudio = null;
  try { a.controller?.abort(); } catch { }
  try { a.reader?.cancel(); } catch { }
  try { a.node?.disconnect(); } catch { }
  try { a.stream?.getTracks().forEach((t) => t.stop()); } catch { }
  mixer.remove('uvc:1:audio');
}

async function startUvcAudio(s, mode) {
  stopUvcAudio(s);
  if (!s || mode === 'none') return;
  if (mode === 'device') {
    let mic = S.local.mic;
    if (!mic) mic = await getMic(loadPrefs().micId || '');
    const clone = new MediaStream(mic.getAudioTracks().map((t) => t.clone()));
    mixer.addStream('uvc:1:audio', clone, { ownerId: 'host', stageKey: 'uvc:1', monitor: true });
    s.uvcAudio = { mode: 'device', stream: clone };
    return;
  }
  // UAC: o servidor nativo publica PCM cru; o worklet reamostra para 48 kHz e entra no mixer.
  if (!mixer.ctx?.audioWorklet) throw new Error('AudioWorklet indisponível neste WebView');
  await mixer.resume();
  const controller = new AbortController();
  const res = await fetch('/uvc/audio', { cache: 'no-store', signal: controller.signal });
  if (!res.ok || !res.body) throw new Error('o áudio USB não está disponível');
  const rate = Number(res.headers.get('X-Audio-Rate')) || 48000;
  const channels = Math.max(1, Number(res.headers.get('X-Audio-Channels')) || 2);
  const bits = Number(res.headers.get('X-Audio-Bits')) || 16;
  await mixer.ctx.audioWorklet.addModule('/js/studio/uvc-audio-worklet.js');
  const node = new AudioWorkletNode(mixer.ctx, 'castdeck-uvc-audio', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  });
  mixer.addNode('uvc:1:audio', node, { ownerId: 'host', stageKey: 'uvc:1', monitor: true });
  const reader = res.body.getReader();
  const st = { mode: 'usb', controller, reader, node, stream: null, posted: 0, err: '' };
  s.uvcAudio = st;
  let leftover = new Uint8Array(0);
  let pending = new Uint8Array(0);
  const frameBytes = channels * (bits === 8 ? 1 : 2);
  const postEvery = frameBytes * 512; // ~10 ms por mensagem: menos troca de mensagens e menos "fritada"
  const cat = (a, b) => {
    if (!b || !b.length) return a;
    const out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  (async () => {
    try {
      for (; ;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value?.length) continue;
        const merged = cat(leftover, value);
        const usable = merged.length - (merged.length % frameBytes);
        if (!usable) { leftover = merged; continue; }
        leftover = merged.slice(usable);
        pending = cat(pending, merged.slice(0, usable));
        if (pending.length < postEvery) continue;
        const frames = pending.length / frameBytes;
        const samples = new Float32Array(frames * channels);
        const dv = new DataView(pending.buffer, pending.byteOffset, pending.length);
        for (let i = 0; i < frames; i++) {
          for (let c = 0; c < channels; c++) {
            const off = i * frameBytes + c * (bits === 8 ? 1 : 2);
            samples[i * channels + c] = bits === 8
              ? (pending[off] - 128) / 128
              : dv.getInt16(off, true) / 32768;
          }
        }
        node.port.postMessage({ samples, rate, channels });
        st.posted++;
        pending = new Uint8Array(0);
      }
    } catch (e) {
      st.err = String(e?.message || e);
    }
  })();
}

async function openUvcSettings(s) {
  const id = 'uvc:1';
  let st = { width: 640, height: 480, fps: 30 };
  try { st = await uvcJson('/uvc/status'); } catch { }
  const res = st.width + 'x' + st.height;
  const opt = (val, cur) => `<option value="${val}" ${String(val) === String(cur) ? 'selected' : ''}>${val}</option>`;
  const choice = await modal(
    `<div class="addcam-head"><div><h3>Configurações da câmera USB</h3><p class="sub">Alterar resolução e quadros por segundo. O dispositivo será reaberto com os novos valores.</p></div></div>
     <label class="field"><span>Resolução</span><select class="input" id="uvc-cfg-size">${['640x480', '1280x720', '1920x1080'].map((r) => `<option value="${r}" ${r === res ? 'selected' : ''}>${r.replace('x', ' × ')}</option>`).join('')}</select></label>
     <label class="field" style="margin-top:10px"><span>Quadros por segundo</span><select class="input" id="uvc-cfg-fps">${[15, 25, 30, 50, 60].map((f) => opt(f, st.fps || 30)).join('')}</select></label>
     <div class="modal-actions"><button class="btn ghost" type="button" data-close>Cancelar</button><button class="btn primary" type="button" id="uvc-cfg-apply">Aplicar</button></div>`,
    { onMount(m, close) { $('#uvc-cfg-apply', m).onclick = () => { const [w, h] = ($('#uvc-cfg-size', m).value || '640x480').split('x'); close({ w: +w, h: +h, fps: +($('#uvc-cfg-fps', m).value || 30) }); }; } },
  );
  if (!choice) return;
  try {
    const q = new URLSearchParams({ id, w: String(choice.w), h: String(choice.h), fps: String(choice.fps) });
    const j = await uvcJson('/uvc/open?' + q.toString(), { method: 'POST' });
    if (j.error) throw new Error(j.error);
    const nst = await waitUvcStream();
    // Reabre o áudio com a mesma fonte escolhida antes (USB/mic/none).
    const mode = s.uvcAudio?.mode || 'usb';
    try { await startUvcAudio(s, mode); } catch (e) { toast('Vídeo alterado, mas o áudio USB falhou: ' + e.message, 'err'); }
    toast(`Câmera USB: ${nst.width}×${nst.height} a ${choice.fps} fps.`, 'ok');
  } catch (e) {
    toast('Configuração USB: ' + e.message, 'err');
  }
}

async function openUvcAudioDialog(s) {
  const cur = s.uvcAudio?.mode || 'none';
  const mode = await modal(
    `<div class="addcam-head"><div><h3>Áudio da câmera USB</h3><p class="sub">Escolha de onde vem o som desta fonte. O áudio USB (UAC) depende da placa/câmera expor microfone.</p></div></div>
     <label class="field"><span>Fonte de áudio</span><select class="input" id="uvc-audio-mode">
       <option value="usb" ${cur === 'usb' ? 'selected' : ''}>Áudio da câmera USB (UAC)</option>
       <option value="device" ${cur === 'device' ? 'selected' : ''}>Microfone do aparelho</option>
       <option value="none" ${cur === 'none' ? 'selected' : ''}>Sem áudio</option>
     </select></label>
     <div class="modal-actions"><button class="btn ghost" type="button" data-close>Cancelar</button><button class="btn primary" type="button" id="uvc-audio-apply">Aplicar</button></div>`,
    { onMount(m, close) { $('#uvc-audio-apply', m).onclick = () => close($('#uvc-audio-mode', m).value); } },
  );
  if (!mode) return;
  try {
    await startUvcAudio(s, mode);
    toast('Áudio da câmera USB atualizado.', 'ok');
  } catch (e) {
    toast('Áudio USB: ' + e.message + ' Use o microfone do aparelho.', 'err');
  }
}

// Adicionar mídia: do computador ou da biblioteca (separando baixados de gravações).
async function openMediaAdd() {
  const res = await modal(
    `<div class="media-add">
      <h3>Adicionar mídia</h3>
      <p class="sub">Escolha de onde vem o vídeo, áudio ou imagem.</p>
      <div class="media-add-opts">
        <button type="button" class="media-add-opt" data-media-src="file">
          <span class="media-add-ico">${icons.film}</span>
          <span><b>Do computador</b><small>Escolher arquivos locais</small></span>
          <span class="media-add-go">→</span>
        </button>
        <button type="button" class="media-add-opt" data-media-src="library">
          <span class="media-add-ico lib">${icons.folder}</span>
          <span><b>Da biblioteca</b><small>Baixados e gravações já salvos no CastDeck</small></span>
          <span class="media-add-go">→</span>
        </button>
      </div>
      <div class="modal-actions"><button class="btn" data-close>Cancelar</button></div>
    </div>`,
    {
      onMount(m, close) {
        m.querySelector('[data-media-src="file"]').onclick = () => { close('file'); $('#media-file')?.click(); };
        m.querySelector('[data-media-src="library"]').onclick = () => close('library');
        m.querySelector('[data-media-src="file"]')?.focus({ preventScroll: true });
      },
    },
  );
  if (res === 'library') openMediaLibrary();
}

const LIB_MEDIA_RE = /\.(mp4|m4v|mov|mkv|webm|avi|mp3|wav|m4a|aac|ogg|flac|opus|png|jpe?g|webp|gif)$/i;
async function importRecordingFromLibrary(name) {
  const already = [...S.sources.values()].find((s) => s.recordingName === name);
  if (already) return already;
  const r = await fetch('/recordings/' + encodeURIComponent(name));
  if (!r.ok) throw new Error('não foi possível ler ' + name);
  const blob = await r.blob();
  const audio = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(name);
  const type = blob.type || (audio ? 'audio/mpeg' : 'video/mp4');
  const file = new File([blob], name, { type });
  const added = await addMediaFile(file, { recordingName: name, silent: true });
  normalizeQueue();
  if (tabOpen('playout')) renderPlayoutPanel();
  return added;
}

async function openMediaLibrary() {
  let all = [];
  try {
    all = await api('/recordings');
  } catch (e) {
    toast('Não foi possível ler a biblioteca: ' + e.message, 'err');
    return;
  }
  const items = (all || [])
    .filter((r) => r && r.name && LIB_MEDIA_RE.test(r.name) && !r.live && !r.processing)
    .map((r) => ({ ...r, downloaded: /\[YouTube\]/i.test(r.name) }))
    .sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  const groups = { down: items.filter((x) => x.downloaded), rec: items.filter((x) => !x.downloaded) };
  const already = new Set([...S.sources.values()].map((s) => s.recordingName).filter(Boolean));
  const fmtDate = (ms) => { try { return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); } catch { return ''; } };
  const cleanName = (n) => String(n || '').replace(/\s*\[YouTube\]/i, '');
  let tab = groups.down.length ? 'down' : 'rec';

  await modal(
    `<div class="library-picker">
      <h3>Da biblioteca</h3>
      <p class="sub">Escolha um arquivo já salvo. Nada é copiado nem apagado do disco.</p>
      <input class="input lib-search" id="lib-search" type="search" placeholder="Buscar na biblioteca…" autocomplete="off">
      <div class="lib-tabs" id="lib-tabs" role="tablist">
        <button type="button" class="lib-tab" data-lib-tab="down">Baixados <b id="lib-n-down">${groups.down.length}</b></button>
        <button type="button" class="lib-tab" data-lib-tab="rec">Gravações <b id="lib-n-rec">${groups.rec.length}</b></button>
      </div>
      <div class="lib-list" id="lib-list"></div>
      <div class="modal-actions"><button class="btn" data-close>Cancelar</button></div>
    </div>`,
    {
      onMount(m, close) {
        const listEl = $('#lib-list', m);
        const search = $('#lib-search', m);
        const paint = () => {
          $$('#lib-tabs .lib-tab', m).forEach((b) => b.classList.toggle('active', b.dataset.libTab === tab));
          const q = String(search?.value || '').toLowerCase().trim();
          const list = groups[tab].filter((x) => !q || cleanName(x.name).toLowerCase().includes(q));
          if (!list.length) {
            listEl.innerHTML = `<div class="lib-empty">${tab === 'down' ? 'Nenhum vídeo baixado do YouTube ainda.' : 'Nenhuma gravação encontrada.'}</div>`;
            return;
          }
          listEl.innerHTML = list
            .map((r) => {
              const has = already.has(r.name);
              const audio = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(r.name);
              const size = r.size ? fmtBytes(r.size) : '';
              const date = r.mtime ? fmtDate(r.mtime) : '';
              return `<button type="button" class="lib-row" data-lib-name="${esc(r.name)}" ${has ? 'disabled' : ''}>
                <span class="lib-ico">${audio ? '♪' : '▶'}</span>
                <span class="lib-info"><b>${esc(cleanName(r.name))}</b><small>${[size, date].filter(Boolean).join(' · ')}</small></span>
                <span class="lib-add">${has ? 'Já adicionado' : 'Adicionar'}</span>
              </button>`;
            })
            .join('');
          $$('[data-lib-name]', listEl).forEach((btn) => {
            btn.onclick = async () => {
              const name = btn.dataset.libName;
              btn.disabled = true;
              btn.querySelector('.lib-add').textContent = 'Importando…';
              try {
                const src = await importRecordingFromLibrary(name);
                already.add(name);
                if (src) toast(`“${cleanName(name)}” adicionado à biblioteca do estúdio.`, 'ok');
                else toast('Este arquivo já está na biblioteca do estúdio.', 'info');
                close(true);
                if (tabOpen('media')) renderMediaPanel();
              } catch (e) {
                btn.disabled = false;
                btn.querySelector('.lib-add').textContent = 'Adicionar';
                toast('Falha ao importar da biblioteca: ' + e.message, 'err');
              }
            };
          });
        };
        search.oninput = paint;
        $$('#lib-tabs .lib-tab', m).forEach((b) => (b.onclick = () => { tab = b.dataset.libTab; paint(); }));
        paint();
      },
    },
  );
}

// "＋ Fontes → Áudio": escolhe a entrada física antes de criar o canal.
async function openAudioInputDialog() {
  let mics = [];
  try {
    ({ mics } = await listDevices());
  } catch {}
  const opts = '<option value="__default__">Entrada padrão do sistema</option>' +
    (mics || []).map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Entrada de áudio')}</option>`).join('');
  const canAsio = S.system.platform === 'win32' || S.system.hw?.soc?.platform === 'win32';
  const choice = await modal(
    `<h3>Entrada de áudio</h3>
     <p class="sub">Escolha a placa, mesa, microfone ou cabo virtual que entra no mixer.</p>
     <label class="field"><span>Entrada</span><select class="input" id="ai-dev">${opts}</select></label>
     <p class="hint">Depois ela aparece como um canal próprio no Mixer, com fader, mute, solo e PGM.</p>
     ${canAsio ? `<div class="st-more">
       <div class="st-more-txt"><strong>Driver ASIO</strong><span class="hint">Interface, mesa ou driver virtual por ASIO (x64).</span></div>
       <button type="button" class="btn sm" id="ai-asio">Escolher fonte ASIO…</button>
     </div>` : ''}
     <div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="ai-add">Adicionar entrada</button></div>`,
    {
      onMount(m, close) {
        m.querySelector('#ai-add').onclick = () => close(m.querySelector('#ai-dev').value || '__default__');
        const asioBtn = m.querySelector('#ai-asio');
        if (asioBtn) asioBtn.onclick = () => close('__asio__');
      },
    }
  );
  if (!choice) return;
  if (choice === '__asio__') {
    await asio?.openSourceDialog?.();
    return;
  }
  await addAudioInput(choice === '__default__' ? '' : choice);
}

// "＋ Câmera": câmera ligada neste computador (USB/captura) ou um celular/aparelho pela rede (QR Code)
async function openAddCamera() {
  if ((!pendingAddScene || Date.now() - pendingAddScene.at >= 180_000) && S.switcher && S.pvwMode === 'scene') {
    const selSc = productionScenes?.selectedScene?.();
    if (selSc?.id) pendingAddScene = { sceneId: selSc.id, at: Date.now() };
  }
  const isWin = S.system.platform === 'win32' || S.system.hw?.soc?.platform === 'win32';
  const isAndroid = S.system.platform === 'android';
  const pick = await modal(
    `<div class="addcam-shell">
      <div class="addcam-head">
        <div>
          <h3>Fontes</h3>
          <p class="sub">Adicione câmeras, Cast AR, telas, áudio, mídia ou entradas de rede ao estúdio.</p>
        </div>
        <span class="addcam-count" id="addcam-count"></span>
      </div>

      <div class="addcam-toolbar">
        <div class="addcam-search-wrap">
          <span class="addcam-search-ico" aria-hidden="true">${ICO_SEARCH}</span>
          <input type="text" class="input addcam-search" id="addcam-search" placeholder="Buscar fonte — ex.: cast ar, câmera, celular, tela, NDI, WhatsApp…" autocomplete="off">
          <button type="button" class="addcam-search-clear" id="addcam-clear" title="Limpar filtro" aria-label="Limpar filtro" hidden>✕</button>
        </div>
        <div class="addcam-chips" role="tablist" aria-label="Filtrar tipos de fonte">
          <button type="button" class="addcam-chip active" data-cat-filter="all">Todas</button>
          <button type="button" class="addcam-chip" data-cat-filter="ar">AR &amp; Gráficos</button>
          <button type="button" class="addcam-chip" data-cat-filter="cam">Câmeras</button>
          <button type="button" class="addcam-chip" data-cat-filter="media">Mídia &amp; Tela</button>
          <button type="button" class="addcam-chip" data-cat-filter="audio">Áudio</button>
          <button type="button" class="addcam-chip" data-cat-filter="net">Rede</button>
        </div>
      </div>

      <div class="addcam-spotlight" id="addcam-spotlight">
        <button class="addcam-spot media" data-pick="media" data-cat="media" data-kw="midia arquivo video audio imagem foto biblioteca gravacoes download local">
          <span class="addcam-ico">${icons.film}</span>
          <span class="addcam-info">
            <strong>Adicionar mídia</strong>
            <small>Vídeos, imagens (PNG com transparência) e áudios do PC ou da biblioteca.</small>
          </span>
          <span class="addcam-arrow">${icons.arrowRight}</span>
        </button>
        <div class="addcam-spot-ar" data-cat="ar" data-kw="cast ar realidade aumentada tracking logo 3d gramado placar esportes overlay alpha composto grafico">
          <button type="button" class="addcam-spot-ar-main" data-pick="ar-comp">
            <span class="addcam-ico">${ICO_AR}</span>
            <span class="addcam-info">
              <strong>Cast AR <span class="addcam-badge is-new">AR</span></strong>
              <small>Gráficos 3D com tracking planar, placa no gramado e 31 esportes como fonte.</small>
            </span>
            <span class="addcam-arrow">${icons.arrowRight}</span>
          </button>
          <div class="addcam-spot-ar-acts">
            <button type="button" class="addcam-mini-pill" data-pick="ar-comp">＋ Composto</button>
            <button type="button" class="addcam-mini-pill" data-pick="ar-alpha">＋ Overlay α</button>
            <button type="button" class="addcam-mini-pill ghost" data-pick="ar-open">Janela separada</button>
            <button type="button" class="addcam-mini-pill ghost" data-pick="ar-tab">Aba AR</button>
          </div>
        </div>
      </div>

      <div class="addcam-groups" id="addcam-groups">
        <section class="addcam-group" data-group="cam">
          <div class="addcam-group-hd"><b>Câmeras e pessoas</b><span>Imagem ao vivo</span></div>
          <div class="addcam-grid">
            <button class="addcam-opt" data-pick="remote" data-cat="cam" data-kw="celular smartphone camera qr code rede lan internet"><span class="addcam-ico">${icons.remote}</span><span class="addcam-info"><strong>Celular como câmera</strong><small>QR Code no celular; mesma rede ou internet.</small></span><span class="addcam-badge">QR</span></button>
            ${isAndroid ? '' : `<button class="addcam-opt" data-pick="usb" data-cat="cam" data-kw="webcam usb placa captura camera virtual pc computador"><span class="addcam-ico">${icons.usbCam}</span><span class="addcam-info"><strong>Câmera deste PC</strong><small>Webcam, placa de captura ou câmera virtual.</small></span><span class="addcam-badge">USB</span></button>`}
            ${isAndroid ? `<button class="addcam-opt" data-pick="uvc" data-cat="cam" data-kw="camera usb uvc otg webcam placa captura android"><span class="addcam-ico">${icons.usbCam}</span><span class="addcam-info"><strong>Câmera USB (UVC)</strong><small>Webcam ou placa UVC conectada por OTG.</small></span><span class="addcam-badge">USB</span></button>` : ''}
            <button class="addcam-opt" data-pick="mochi" data-cat="cam" data-kw="castlink app android webrtc ifb internet camera"><span class="addcam-ico">${icons.remote}</span><span class="addcam-info"><strong>CastLink CastDeck</strong><small>App de câmera por WebRTC com IFB, inclusive pela internet.</small></span><span class="addcam-badge">APP</span></button>
            <button class="addcam-opt" data-pick="wa-call" data-cat="cam" data-kw="whatsapp chamada call video audio zap web"><span class="addcam-ico">${icons.whatsapp}</span><span class="addcam-info"><strong>Chamadas WhatsApp</strong><small>Vídeo e áudio da chamada do WhatsApp Web como fonte.</small></span><span class="addcam-badge">WEB</span></button>
            <button class="addcam-opt" data-pick="autoframe" data-cat="cam" data-kw="camera automatica autoframe mevo rosto corte ia multi"><span class="addcam-ico">${icons.copy}</span><span class="addcam-info"><strong>Câmeras Automáticas</strong><small>Uma câmera vira várias e enquadra cada pessoa sozinha.</small></span><span class="addcam-badge">AUTO</span></button>
            <button class="addcam-opt" data-pick="ingest" data-cat="net" data-kw="rtmp srt drone encoder camera rede entrada stream"><span class="addcam-ico">${icons.drone}</span><span class="addcam-info"><strong>Entrada RTMP / SRT</strong><small>Recebe drone, câmera, encoder ou app pela rede.</small></span><span class="addcam-badge">SRT</span></button>
          </div>
        </section>

        <section class="addcam-group" data-group="other">
          <div class="addcam-group-hd"><b>Telas, web e rede</b><span>Conteúdo externo e sem fio</span></div>
          <div class="addcam-grid">
            <button class="addcam-opt" data-pick="playlist" data-cat="media" data-kw="playlist lista videos fila cena sequencia vt comercial"><span class="addcam-ico">☰</span><span class="addcam-info"><strong>Playlist de vídeo</strong><small>Lista de 1 ou mais vídeos com painel flutuante sobre a mesa.</small></span><span class="addcam-badge is-new">LISTA</span></button>
            ${CAN_SHARE_SCREEN ? `<button class="addcam-opt" data-pick="screen" data-cat="media" data-kw="tela janela aba compartilhar screen captura pc"><span class="addcam-ico">${icons.screen}</span><span class="addcam-info"><strong>Compartilhar tela</strong><small>Tela inteira, janela ou aba do navegador.</small></span><span class="addcam-arrow">${icons.arrowRight}</span></button>` : ''}
            ${isAndroid ? '' : `<button class="addcam-opt" data-pick="browser" data-cat="media" data-kw="browser pagina web url site html overlay transparente placar youtube dashboard"><span class="addcam-ico">${icons.display}</span><span class="addcam-info"><strong>Página web (Browser)</strong><small>Painel, placar ou overlay HTML com transparência.</small></span><span class="addcam-badge">HTML</span></button>`}
            <button class="addcam-opt addcam-ndi" data-pick="ndi" data-cat="net" data-kw="ndi rede sinal outro pc obs vmix encoder"><span class="addcam-ico">${icons.ndi}</span><span class="addcam-info"><strong>Fonte NDI</strong><small>Recebe NDI de outro PC, câmera ou encoder.</small></span><span class="addcam-badge">NDI</span></button>
            ${isWin ? `<button class="addcam-opt" data-pick="omt" data-cat="net" data-kw="omt open media transport rede mit fonte"><span class="addcam-ico">${icons.signal}</span><span class="addcam-info"><strong>Fonte OMT</strong><small>Open Media Transport (MIT, sem limite de tempo).</small></span><span class="addcam-badge">OMT</span></button>` : ''}
            ${isAndroid ? '' : `<button class="addcam-opt" data-pick="airplay" data-cat="net" data-kw="airplay iphone ipad mac espelhar apple sem fio"><span class="addcam-ico">${ICO_AIRPLAY}</span><span class="addcam-info"><strong>AirPlay (iPhone, iPad, Mac)</strong><small>Espelha com áudio, nome próprio e senha opcional.</small></span><span class="addcam-badge">AirPlay</span></button>`}
            ${isAndroid ? '' : `<button class="addcam-opt" data-pick="miracast" data-cat="net" data-kw="miracast android espelhar tela audio sem fio"><span class="addcam-ico">${ICO_MIRACAST}</span><span class="addcam-info"><strong>Android (Miracast)</strong><small>Espelha tela e áudio sem instalar aplicativo.</small></span><span class="addcam-badge">Miracast</span></button>`}
          </div>
        </section>

        <section class="addcam-group" data-group="audio">
          <div class="addcam-group-hd"><b>Áudio</b><span>Entradas e som do sistema</span></div>
          <div class="addcam-grid">
            <button class="addcam-opt" data-pick="audio-in" data-cat="audio" data-kw="audio microfone placa som mesa externa interface cabo virtual"><span class="addcam-ico">${icons.mic}</span><span class="addcam-info"><strong>Entrada de áudio</strong><small>Microfone, placa de som, mesa externa ou cabo virtual.</small></span><span class="addcam-arrow">${icons.arrowRight}</span></button>
            ${isAndroid ? '' : `<button class="addcam-opt" data-pick="pc-audio" data-cat="audio" data-kw="audio pc loopback saida computador som sistema"><span class="addcam-ico">${icons.volume}</span><span class="addcam-info"><strong>Áudio do PC</strong><small>Captura a saída do computador (loopback).</small></span><span class="addcam-arrow">${icons.arrowRight}</span></button>`}
            ${isWin ? `<button class="addcam-opt" data-pick="asio" data-cat="audio" data-kw="asio driver placa interface audio profissional baixa latencia mesa mixer fonte"><span class="addcam-ico">${icons.mixer}</span><span class="addcam-info"><strong>Fonte ASIO</strong><small>Entrada de um driver ASIO x64 no mixer (interface, mesa ou driver virtual).</small></span><span class="addcam-badge">ASIO</span></button>` : ''}
          </div>
        </section>
      </div>

      <div class="addcam-empty" id="addcam-empty" hidden>Nenhuma fonte corresponde à sua busca. Limpe o filtro para ver todas as opções.</div>

      <div class="modal-actions addcam-actions">
        <button class="btn ghost" data-pick="manage">${icons.sliders} Gerenciar câmeras</button>
        <span class="grow"></span>
        <button class="btn" data-close>Cancelar</button>
      </div>
    </div>`,
    {
      onMount: (m, close) => {
        const searchInp = $('#addcam-search', m);
        const clearBtn = $('#addcam-clear', m);
        const countEl = $('#addcam-count', m);
        const emptyEl = $('#addcam-empty', m);
        const spotEl = $('#addcam-spotlight', m);
        const cards = [...m.querySelectorAll('[data-kw]')];
        const groups = [...m.querySelectorAll('.addcam-group')];
        let cat = 'all';
        const norm = (str) => String(str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

        const applyFilter = () => {
          const raw = searchInp.value || '';
          clearBtn.hidden = !raw;
          const terms = norm(raw).trim().split(/\s+/).filter(Boolean);
          let visCount = 0;
          for (const el of cards) {
            const c = el.dataset.cat || '';
            const hay = norm((el.dataset.kw || '') + ' ' + (el.textContent || ''));
            const okCat = cat === 'all' || c === cat;
            const okTerms = !terms.length || terms.every((t) => hay.includes(t));
            const show = okCat && okTerms;
            el.hidden = !show;
            if (show) visCount++;
          }
          spotEl.hidden = ![...spotEl.children].some((ch) => !ch.hidden);
          for (const g of groups) g.hidden = ![...g.querySelectorAll('[data-kw]')].some((ch) => !ch.hidden);
          emptyEl.hidden = visCount > 0;
          countEl.textContent = `${visCount} ${visCount === 1 ? 'opção' : 'opções'}`;
        };

        searchInp.addEventListener('input', applyFilter);
        clearBtn.addEventListener('click', () => { searchInp.value = ''; applyFilter(); searchInp.focus(); });
        m.querySelectorAll('[data-cat-filter]').forEach((chip) => {
          chip.onclick = () => {
            cat = chip.dataset.catFilter;
            m.querySelectorAll('[data-cat-filter]').forEach((c) => c.classList.toggle('active', c === chip));
            applyFilter();
          };
        });
        m.querySelectorAll('[data-pick]').forEach((b) => {
          b.onclick = () => {
            const p = b.dataset.pick;
            if (p === 'media') { close(null); setTimeout(() => openMediaAdd(), 60); return; }
            if (p === 'audio-in') { close(null); setTimeout(() => openAudioInputDialog(), 60); return; }
            if (p === 'asio') { close(null); setTimeout(() => asio?.openSourceDialog?.(), 60); return; }
            if (p === 'pc-audio') { close(null); capturePcAudio(); return; }
            if (p === 'wa-call') { close(null); setTimeout(() => whatsappCalls?.open(), 60); return; }
            if (p === 'mochi') { close(null); setTimeout(() => showRemoteCam({ mochi: true }), 60); return; }
            if (p === 'screen') { close(null); startScreen('screen'); return; }
            close(p);
          };
        });
        applyFilter();
        setTimeout(() => searchInp?.focus({ preventScroll: true }), 20);
      },
    },
  );
  if (pick === 'playlist') {
    const targetSc = S.switcher && S.pvwMode === 'scene' ? (productionScenes?.selectedScene?.()?.id || null) : null;
    const pl = window.__castdeck?.scenePlaylists?.createPlaylistSource?.({ addToSceneId: targetSc });
    if (pl) window.__castdeck?.scenePlaylists?.openManager?.(pl.id);
  }
  else if (pick === 'uvc') openUvcDialog();
  else if (pick === 'ar-comp') { castAr?.addOutputSource?.('composite'); castAr?.open?.(); }
  else if (pick === 'ar-alpha') { castAr?.addOutputSource?.('overlay'); castAr?.open?.(); }
  else if (pick === 'ar-open') castAr?.open?.();
  else if (pick === 'ar-tab') openSideTab('ar');
  else if (pick === 'usb') extras?.camDialog();
  else if (pick === 'remote') showRemoteCam();
  else if (pick === 'ingest') ingest?.openPanel();
  else if (pick === 'browser') browserSources?.openDialog();
  else if (pick === 'ndi') { openSideTab('ndi'); renderNdiPanel(); }
  else if (pick === 'omt') omt?.openModal();
  else if (pick === 'airplay') wireless?.openAirPlayModal();
  else if (pick === 'miracast') wireless?.openMiracastModal();
  else if (pick === 'autoframe') autoFrame?.openDialog();
  else if (pick === 'manage') cameras?.open();
}

const CASTLINK_RELEASE_API = 'https://api.github.com/repos/aloproducao2/castlink-apk/releases/latest';
// Fallback: release atual. Ao abrir o modal, o launcher consulta a API e troca pelo APK mais recente.
let castlinkApkUrl = 'https://github.com/aloproducao2/castlink-apk/releases/download/v2.9.4/CastLink-2.9.4.apk';
async function refreshCastlinkApk(onUpdate) {
  try {
    const r = await fetch(CASTLINK_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) return;
    const data = await r.json();
    const asset = (data.assets || []).find((a) => /\.apk$/i.test(a.name || ''));
    if (asset?.browser_download_url && asset.browser_download_url !== castlinkApkUrl) {
      castlinkApkUrl = asset.browser_download_url;
      onUpdate?.();
    }
  } catch { }
}

async function showRemoteCam({ mochi = false } = {}) {
  let sys = S.system;
  try {
    sys = await api('/system');
  } catch { }
  let lans = (Array.isArray(sys.lan) ? sys.lan : []).filter((x) => x?.url);
  let lanIndex = 0;
  try {
    const saved = Number(localStorage.getItem('castdeck.cam.lan'));
    if (Number.isInteger(saved) && saved >= 0 && saved < lans.length) lanIndex = saved;
  } catch { }
  let grid = null;
  let live = null;
  let toolbar = null;
  let timer = null;
  let refreshing = false;
  let quality = '1080';
  try {
    const savedQ = localStorage.getItem('castdeck.cam.q');
    if (savedQ === '720' || savedQ === '1080') quality = savedQ;
  } catch { }
  const base = (u) => String(u || '').replace(/\/+$/, '');
  const linkFor = (u) => (u ? `${base(u)}/cam/${studioId}?q=${quality}&fps=30` : '');
  const lanUrl = () => linkFor(lans[lanIndex]?.url);
  const lanHttpUrl = () => linkFor(lans[lanIndex]?.httpUrl);
  const apkUrl = () => castlinkApkUrl;
  const netUrl = () => linkFor(sys.tunnel?.url);
  const netMessage = () => {
    const t = sys.tunnel || {};
    return {
      downloading: `Preparando o link de internet (baixando ${t.download?.progress || 0}%)…`,
      starting: 'Abrindo o link de internet… aguarde alguns segundos.',
      off: 'Link de internet desligado. Ative em Painel → Conexão.',
      error: `Link de internet indisponível: ${t.error || 'erro'}`,
    }[t.status || 'off'] || 'Link de internet indisponível.';
  };
  const card = (ico, title, sub, url, empty) => `
    <div class="camqr-card">
      <div class="camqr-head"><span>${ico}</span><div><strong>${esc(title)}</strong><small>${esc(sub)}</small></div></div>
      ${url
      ? `<div class="camqr-qr"><div class="camqr-code">${qrSvg(url)}</div></div>
           <code class="camqr-url" title="${esc(url)}">${esc(url)}</code>
           <div class="camqr-actions">
             <button class="btn sm" data-copy="${esc(url)}">${icons.copy} Copiar link</button>
             <a class="btn sm ghost" href="${esc(url)}" target="_blank" rel="noopener">Abrir</a>
           </div>`
      : `<div class="camqr-empty">${esc(empty)}</div>`}
    </div>`;
  const renderToolbar = () => {
    if (!toolbar || !toolbar.isConnected) return;
    toolbar.innerHTML =
      `<label class="camqr-opt"><span>Qualidade</span><select class="input" id="camqr-quality">
        <option value="1080" ${quality === '1080' ? 'selected' : ''}>Full HD · 1080p</option>
        <option value="720" ${quality === '720' ? 'selected' : ''}>HD · 720p</option>
      </select></label>` +
      (lans.length > 1
        ? `<label class="camqr-opt"><span>Rede deste PC</span><select class="input" id="camqr-lan">${lans.map((l, i) => `<option value="${i}" ${i === lanIndex ? 'selected' : ''}>${esc(l.label || 'Rede local')} — ${esc(l.address || `Rede ${i + 1}`)}</option>`).join('')}</select></label>`
        : '');
    const q = $('#camqr-quality', toolbar);
    if (q) {
      q.onchange = () => {
        quality = q.value === '720' ? '720' : '1080';
        try { localStorage.setItem('castdeck.cam.q', quality); } catch { }
        renderCards();
      };
    }
    const pick = $('#camqr-lan', toolbar);
    if (pick) {
      pick.onchange = () => {
        lanIndex = Math.max(0, Math.min(lans.length - 1, Number(pick.value) || 0));
        try { localStorage.setItem('castdeck.cam.lan', String(lanIndex)); } catch { }
        renderCards();
      };
    }
  };
  const renderCards = () => {
    if (!grid || !grid.isConnected) return;
    if (mochi) {
      grid.className = 'camqr mochi';
      const apk = apkUrl();
      grid.innerHTML = `
        <div class="mochi-hero">
          <div class="mochi-qr">
            <span class="mochi-kicker">PASSO 1</span>
            <h4>Escaneie com o app CastLink</h4>
            ${netUrl() ? `<div class="mochi-code">${qrSvg(netUrl())}</div>` : `<div class="camqr-empty">${esc(netMessage())}</div>`}
            ${netUrl() ? `<code class="mochi-url" title="${esc(netUrl())}">${esc(netUrl())}</code>` : ''}
            <div class="mochi-actions">
              ${netUrl() ? `<button class="btn sm" data-copy="${esc(netUrl())}">${icons.copy} Copiar link</button><a class="btn sm ghost" href="${esc(netUrl())}" target="_blank" rel="noopener">Abrir</a>` : ''}
            </div>
          </div>
          <div class="mochi-side">
            <span class="mochi-badge">INTERNET · WEBRTC</span>
            <h4>Leve a câmera para qualquer lugar</h4>
            <p>UVC como fonte padrão, câmera traseira/frontal, IFB e tutorial guiado. Funciona em 4G/5G, outra rede ou outra cidade.</p>
            ${apk ? `<div class="mochi-dl"><a class="btn primary mochi-apk" href="${esc(apk)}" target="_blank" rel="noopener" download>${icons.broadcast} Baixar APK Android</a><div class="mochi-dl-qr" title="Escaneie para baixar o CastLink APK"><div class="mochi-dl-code">${qrSvg(apk)}</div><small>Escaneie para baixar o APK</small></div></div>` : ''}
            <small class="mochi-note">Instale o app, escaneie o QR e coloque a câmera no palco.</small>
            <div class="mochi-steps">
              <span><b>1</b> Instale o APK</span>
              <span><b>2</b> Escaneie o QR</span>
              <span><b>3</b> Entre no palco</span>
            </div>
          </div>
        </div>
        <details class="camqr-fold">
          <summary>Outras formas de conectar (mesma rede)</summary>
          <div class="camqr camqr-lan-grid">
            ${card('🔌', 'LAN · app (HTTP)', 'Sem certificado; use só na mesma rede', lanHttpUrl(), 'Nenhuma rede local encontrada.')}
            ${card('📶', 'LAN · navegador (HTTPS)', 'Página /cam no navegador, com certificado local', lanUrl(), 'Nenhuma rede local encontrada.')}
          </div>
        </details>
        <details class="camqr-fold">
          <summary>Como funciona</summary>
          <ol class="mochi-help">
            <li>Baixe e instale o APK no celular.</li>
            <li>No app, escolha UVC ou câmera traseira/frontal e o microfone.</li>
            <li>Escaneie o QR; vídeo, tally/prévia e IFB entram por WebRTC.</li>
            <li>Use fone no celular; o tutorial guiado aparece na primeira abertura.</li>
            <li>Se a internet cair, o app reconecta sozinho.</li>
          </ol>
        </details>`;
      grid.querySelectorAll('[data-copy]').forEach((b) => {
        b.onclick = () => copyText(b.dataset.copy);
      });
      return;
    }
    grid.className = 'camqr';
    grid.innerHTML =
      card('🌐', 'Internet (WebRTC)', 'App nativo/celular de qualquer lugar (4G/5G)', netUrl(), netMessage()) +
      card('🔌', 'Mesma rede · app (HTTP)', 'App nativo na LAN, sem certificado', lanHttpUrl(), 'Nenhuma rede local encontrada.') +
      card('📶', 'Mesma rede · navegador (HTTPS)', 'Página /cam no navegador, com certificado local', lanUrl(), 'Nenhuma rede local encontrada. Use a Internet ou conecte o PC ao Wi‑Fi.');
    grid.querySelectorAll('[data-copy]').forEach((b) => {
      b.onclick = () => copyText(b.dataset.copy);
    });
  };
  const renderLive = () => {
    if (!live || !live.isConnected) return;
    const cams = [...S.guests.values()].filter((g) => g.cam && !g.removed);
    if (!cams.length) {
      live.innerHTML = '<div class="camqr-wait"><span class="camqr-dot"></span><div><b>Aguardando o celular…</b><small>Escaneie um QR Code; a câmera aparece aqui quando conectar.</small></div></div>';
      return;
    }
    const rows = cams.map((g) => {
      const src = S.sources.get(`${g.id}:cam`);
      const onStage = !!(src && S.stage.includes(src.id));
      const onAir = !!(src && S.take === src.id);
      const where = onAir ? 'No ar' : onStage ? 'No palco' : 'Conectada';
      return `<div class="camqr-live-item">
        <span class="camqr-dot on"></span>
        <div class="camqr-live-txt"><b>${esc(g.name || 'Celular')}</b><small>${where}</small></div>
        ${src && !onStage ? `<button class="btn sm" data-cam-stage="${esc(g.id)}">Pôr no palco</button>` : ''}
      </div>`;
    }).join('');
    live.innerHTML = `<div class="camqr-live-title"><b>${cams.length} celular${cams.length === 1 ? '' : 'es'} conectado${cams.length === 1 ? '' : 's'}</b><small>${mochi ? 'IFB mix-minus via WebRTC ativo (sem a própria voz).' : 'A câmera está conectada ao estúdio.'}</small></div>${rows}`;
    live.querySelectorAll('[data-cam-stage]').forEach((b) => {
      b.onclick = () => {
        const src = S.sources.get(`${b.dataset.camStage}:cam`);
        if (src) {
          toggleStage(src.id);
          renderLive();
        }
      };
    });
  };
  const refresh = async (notify) => {
    if (refreshing) return;
    refreshing = true;
    try {
      const next = await api('/system');
      sys = next;
      lans = (Array.isArray(sys.lan) ? sys.lan : []).filter((x) => x?.url);
      if (lanIndex >= lans.length) lanIndex = 0;
      renderToolbar();
      renderCards();
      renderLive();
      if (notify) toast('Links atualizados.', 'ok');
    } catch (e) {
      if (notify) toast('Não foi possível atualizar os links: ' + e.message, 'err');
    } finally {
      refreshing = false;
    }
  };
  let ticks = 0;
  await modal(
    `<h3>${mochi ? 'CastLink CastDeck' : 'Celular como câmera'}</h3>
    <p class="sub">${mochi ? 'Área dedicada ao app CastLink: escaneie o QR de Internet, conecte a câmera por WebRTC e coloque no palco. O retorno de áudio é IFB com mix-minus.' : 'Aponte a câmera do celular para o QR Code (ou mande o link). A imagem aparece nos bastidores como <b>Câmera remota</b>.'}</p>
    <div class="camqr-toolbar" id="camqr-toolbar"></div>
    <div class="camqr" id="camqr-grid"></div>
    <div class="camqr-live" id="camqr-live" aria-live="polite"></div>
    <p class="hint">App nativo: use o QR da Internet; o envio é WebRTC (como convidado) e o áudio de retorno é IFB com mix-minus, sem a própria voz. No link local o navegador mostra aviso de certificado; o microfone começa desligado.</p>
    <div class="modal-actions">
      <button class="btn" id="camqr-refresh">↻ Atualizar links</button>
      <button class="btn primary" data-close>Pronto</button>
    </div>`,
    {
      onMount: (m) => {
        grid = $('#camqr-grid', m);
        live = $('#camqr-live', m);
        toolbar = $('#camqr-toolbar', m);
        renderToolbar();
        renderCards();
        renderLive();
        if (mochi) refreshCastlinkApk(renderCards);
        $('#camqr-refresh', m).onclick = () => refresh(true);
        timer = setInterval(() => {
          if (!live?.isConnected) {
            clearInterval(timer);
            timer = null;
            return;
          }
          ticks++;
          renderLive();
          const status = sys.tunnel?.status;
          if (ticks % 3 === 0 && (status === 'downloading' || status === 'starting')) refresh(false);
        }, 1000);
      },
    },
  );
  clearInterval(timer);
}

// Botão "Ajustes" da barra de baixo: abre Ajustes → Dispositivos no painel (no celular, abre o painel por cima).
// Antes era um modal separado; agora todos os ajustes ficam no mesmo grupo do painel.
function showSettings() {
  openSideTab('devices');
  // no celular/tablet o painel é uma gaveta (position: fixed) que precisa ser aberta; no PC ele já está à vista
  const side = $('#side');
  if (side && getComputedStyle(side).position === 'fixed') $('.studio')?.classList.add('panel-open');
}

// Ajustes → Dispositivos: nome, câmera, qualidade, microfone, câmeras extras, pasta das gravações e limpeza.
let devicesSeq = 0; // a lista de aparelhos é assíncrona: só a última chamada desenha
async function renderDevicesPanel() {
  const p = $('#panel-devices');
  if (!p) return;
  const seq = ++devicesSeq;
  const prefs = loadPrefs();
  const { cams, mics } = await listDevices();
  if (seq !== devicesSeq) return;
  const curCamId = S.local.cam?.getVideoTracks?.()[0]?.getSettings?.().deviceId || prefs.camId || '';
  const curMicId = S.local.mic?.getAudioTracks?.()[0]?.getSettings?.().deviceId || prefs.micId || '';
  p.innerHTML = `
    <h4>Você na tela</h4>
    <label class="field"><span>Seu nome na tela</span><input class="input" id="st-name" value="${esc(S.local.name)}" maxlength="40"></label>
    <h4>Câmera e microfone</h4>
    <label class="field"><span>Câmera</span><select class="input" id="st-cam">${cams.map((d, i) => `<option value="${d.deviceId}" ${d.deviceId === curCamId ? 'selected' : ''}>${esc(d.label || 'Câmera ' + (i + 1))}</option>`).join('')}</select></label>
    <label class="field"><span>Qualidade da câmera</span><select class="input" id="st-q">${[['720', 'HD 720p'], ['1080', 'Full HD 1080p'], ['480', 'SD 480p']].map(([v, l]) => `<option value="${v}" ${v === (prefs.quality || '720') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field"><span>Microfone</span><select class="input" id="st-mic">${mics.map((d, i) => `<option value="${d.deviceId}" ${d.deviceId === curMicId ? 'selected' : ''}>${esc(d.label || 'Microfone ' + (i + 1))}</option>`).join('')}</select></label>
    <label class="check st-raw-row"><input type="checkbox" id="st-raw" ${prefs.rawMic ? 'checked' : ''}> <span>Áudio puro <span class="hint">(sem redução de ruído e sem cancelamento de eco)</span></span></label>
    <h4>Qualidade da chamada</h4>
    <label class="field"><span>Perfil para convidados / PGM</span><select class="input" id="st-call-quality">${CALL_QUALITY_PROFILES.map(([v, l]) => `<option value="${v}" ${v === callQualityId() ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="hint">“Automático” mantém a negociação atual. “Qualidade máxima” preserva o sinal do convidado para o PGM e deixa o retorno ceder primeiro; nunca força queda de resolução.</p>
    <button class="btn primary st-apply" id="st-save" disabled>Aplicar</button>
    <h4>Câmeras extras e gravações</h4>
    <div class="st-more">
      <div class="st-more-txt"><strong>Câmeras extras</strong><span class="hint">${extras?.cams.size ? `${extras.cams.size} em uso: ${[...extras.cams.values()].map((c) => esc(c.label)).join(', ')}` : 'Webcams USB/UVC ou placas de captura, cada uma com seu áudio.'}</span></div>
      <button class="btn sm" id="st-addcam">＋ Adicionar</button>
    </div>
    <div class="st-more">
      <div class="st-more-txt"><strong>Pasta das gravações</strong><code class="hint" id="st-dir-path" style="overflow-wrap:anywhere">${esc(S.system.recordingsDir || '')}</code></div>
      <button class="btn sm" id="st-dir">Alterar…</button>
    </div>
    <div class="st-more">
      <div class="st-more-txt"><strong>Limpeza e armazenamento</strong><span class="hint">Gravações antigas, cache, mídias salvas e reset da cena.</span></div>
      <button class="btn sm" id="st-clean">Abrir</button>
    </div>
    <div class="st-more">
      <div class="st-more-txt"><strong>Diagnóstico</strong><span class="hint">Baixe versão, sistema, memória, FFmpeg, túnel e estado das salas para anexar no suporte.</span></div>
      <button class="btn sm" id="st-diag">Baixar .json</button>
    </div>
    <p class="hint" style="margin:10px 0 0">💾 O estúdio é salvo sozinho (câmeras, mídias, palco, marca e GCs) e volta como estava na próxima vez.</p>
    <h4>Aceleração de vídeo</h4>
    <div id="st-hw" class="st-hw"><span class="hint">Verificando o processador e os encoders…</span></div>`;
  const save = $('#st-save', p);
  mountHardwareSection(p);
  // "Aplicar" só acende quando algo mudou (trocar câmera/microfone reabre o aparelho: não fazer isso à toa)
  const dirty = () => {
    save.disabled = !(
      ($('#st-name', p).value.trim() || S.local.name) !== S.local.name ||
      $('#st-cam', p).value !== (curCamId || $('#st-cam', p).options[0]?.value) ||
      $('#st-mic', p).value !== (curMicId || $('#st-mic', p).options[0]?.value) ||
      $('#st-q', p).value !== (prefs.quality || '720') ||
      $('#st-raw', p).checked !== !!prefs.rawMic
    );
  };
  for (const id of ['#st-name', '#st-cam', '#st-mic', '#st-q', '#st-raw']) {
    $(id, p).addEventListener('input', dirty);
    $(id, p).addEventListener('change', dirty);
  }
  $('#st-name', p).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !save.disabled) {
      e.preventDefault();
      save.click();
    }
  });
  $('#st-addcam', p).onclick = () => extras.camDialog();
  $('#st-call-quality', p).onchange = (e) => setCallQuality(e.target.value);
  $('#st-clean', p).onclick = () => extras.openCleanup();
  $('#st-diag', p).onclick = async () => {
    try {
      const r = await fetch('/api/diagnostics', { headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const blob = new Blob([await r.text()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `castdeck-diagnostico-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      toast('Não foi possível gerar o diagnóstico: ' + e.message, 'err');
    }
  };
  $('#st-dir', p).onclick = async () => {
    const dir = await chooseRecordingsDir(S.system.recordingsDir);
    if (!dir) return;
    S.system.recordingsDir = dir;
    $('#st-dir-path', p).textContent = dir;
  };
  save.onclick = async () => {
    save.disabled = true;
    const name = $('#st-name', p).value.trim() || S.local.name;
    let camId = $('#st-cam', p).value;
    let micId = $('#st-mic', p).value;
    let quality = $('#st-q', p).value;
    const rawMic = $('#st-raw', p).checked;
    const rawChanged = rawMic !== !!prefs.rawMic;
    savePrefs({ rawMic });
    let ok = true;
    try {
      if (camId !== curCamId || quality !== (prefs.quality || '720') || !S.local.cam) {
        S.local.cam?.getTracks().forEach((t) => t.stop());
        try {
          const cam = await getCamera(camId, quality, { strict: !!camId });
          S.local.cam = cam;
          cam.getVideoTracks().forEach((t) => (t.enabled = S.local.camOn));
          camId = cam.getVideoTracks()[0]?.getSettings?.().deviceId || camId;
        } catch (camErr) {
          const rec = await getCamera(curCamId || undefined, prefs.quality || '720').catch(() => getCamera(undefined, '720').catch(() => null));
          if (rec) {
            S.local.cam = rec;
            rec.getVideoTracks().forEach((t) => (t.enabled = S.local.camOn));
          } else {
            S.local.cam = null;
          }
          camId = curCamId;
          quality = prefs.quality || '720';
          throw camErr;
        }
      }
      if (micId !== curMicId || !S.local.mic || rawChanged) {
        S.local.mic?.getTracks().forEach((t) => t.stop());
        try {
          const mic = await getMic(micId);
          S.local.mic = mic;
          mixer.addStream('host:mic', mic, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
          mixer.setMuted('host:mic', !S.local.micOn, { save: false });
          micId = mic.getAudioTracks()[0]?.getSettings?.().deviceId || micId;
        } catch (micErr) {
          const rec = await getMic(curMicId || undefined).catch(() => null);
          if (rec) {
            S.local.mic = rec;
            mixer.addStream('host:mic', rec, { ownerId: 'host', stageKey: 'host:cam', monitor: false });
            mixer.setMuted('host:mic', !S.local.micOn, { save: false });
          }
          micId = curMicId;
          throw micErr;
        }
      }
    } catch (e) {
      ok = false;
      toast('Falha ao trocar dispositivo: ' + e.message, 'err');
    }
    S.local.name = name;
    savePrefs({ name, camId, micId, quality });
    addVideoSource('host:cam', S.local.cam, { label: name, camOff: !S.local.camOn });
    if (S.sources.has('host:screen')) addVideoSource('host:screen', undefined, { label: `Tela de ${name}` });
    if (ok) toast('Ajustes aplicados', 'ok');
    if (tabOpen('devices')) renderDevicesPanel();
  };
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Cenas de produção no estilo OBS Studio / vMix.
//
// Recursos:
//   - Sincronizadas com o PGM/PVW da mesa de corte (PRÉVIA verde, CORTE/Espaço, AUTO/T, T-bar).
//   - Cenas aninhadas: uma cena pode ser adicionada dentro de outra (com detecção de ciclo).
//   - Fontes duplicadas: a mesma fonte (ou cena) pode aparecer mais de uma vez com posição/tamanho próprios.
//   - Redimensionamento direto na tela: arraste o corpo p/ mover e os cantos p/ redimensionar no monitor.
import {
  PRESETS,
  MAX_SLOTS,
  MIN_DIM,
  MAX_DIM,
  r3,
  clamp as clamp01,
  cloneSlot,
  applyShapeToSlot,
  openUniversalSlotEditor,
} from './layout-editor.js';
import { PreviewView } from './compositor.js';
import { esc } from '../ui.js';

const genId = () => 'sc-' + Math.random().toString(36).slice(2, 10);
const genUid = () => 'u-' + Math.random().toString(36).slice(2, 9);
const t = (s) => window.CDi18n?.t(s) ?? s;
const KIND = { camera: 'Câmera', screen: 'Tela', media: 'Mídia', browser: 'Navegador', ndi: 'NDI', ingest: 'Rede', guest: 'Convidado', image: 'Imagem', audio: 'Áudio', music: 'Música', scene: 'Cena' };
const kindLabel = (k) => KIND[k] || 'Fonte';

const ICO_EYE_ON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const ICO_VOL_ON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
const ICO_VOL_OFF = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
const ICO_EYE_OFF = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.4 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.9 10.9 0 0 1 12 4c6.4 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
const ICO_LAYOUT = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="11" y1="10" x2="11" y2="21"/></svg>';
const ICO_EDIT = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICO_DUP = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICO_DUP_SM = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICO_DEL = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
const ICO_REM_SM = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const ICO_BG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
const ICO_LOCK_OPEN = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>';
const ICO_LOCK_CLOSED = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const ICO_PIN = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
const ICO_PALETTE = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>';
const ICO_STOP = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';
const ICO_SLIDERS = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>';
const ICO_AUD_V = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="4" x2="6" y2="20"/><rect x="4" y="10" width="4" height="4" rx="1" fill="currentColor"/><line x1="12" y1="4" x2="12" y2="20"/><rect x="10" y="6" width="4" height="4" rx="1" fill="currentColor"/><line x1="18" y1="4" x2="18" y2="20"/><rect x="16" y="13" width="4" height="4" rx="1" fill="currentColor"/></svg>';
const ICO_AUD_H = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><rect x="10" y="4" width="4" height="4" rx="1" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><rect x="6" y="10" width="4" height="4" rx="1" fill="currentColor"/><line x1="4" y1="18" x2="20" y2="18"/><rect x="13" y="16" width="4" height="4" rx="1" fill="currentColor"/></svg>';
const AUD_BUS_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const AUD_MODE_KEY = 'castdeck.obsDock.audMode.v1';
const AUD_ACTIVE_KEY = 'castdeck.obsDock.audActiveOnly.v1';
const SCENE_TRANS_OPTS = [
  { id: 'default', label: 'Padrão da mesa', val: null },
  { id: 'cut', label: 'Corte seco', val: { kind: 'cut', ms: 0 } },
  { id: 'mix300', label: 'Dissolve 300 ms', val: { kind: 'mix', ms: 300 } },
  { id: 'mix500', label: 'Dissolve 500 ms', val: { kind: 'mix', ms: 500 } },
  { id: 'mix1000', label: 'Dissolve 1s', val: { kind: 'mix', ms: 1000 } },
];

const audDbPos = (db) => (db <= -60 ? 0 : db >= 0 ? 1 : db < -20 ? ((db + 60) / 40) * 0.4 : 0.4 + ((db + 20) / 20) * 0.6);

export function createProductionScenes({ S, comp, $, toast, modal, promptDialog, confirmDialog, saveStudio, setStage, setLayout, setSolo, toggleBanner, setTakeNull, renderTiles, renderStagebar, renderLayouts, syncTally, getSwitcher, getMixer, openAudioTab, toggleHostMic, openAddSourcePanel, openProjector, getBackgroundOptions, uploadSceneBg, gfx, isRebound, controls, onChange, onSelectChange }) {
  const list = () => (S.brand.scenes ||= []);
  let renderTimer = 0;
  let applying = false; // evita que syncActive() sobrescreva a cena durante troca/edição
  let selectedSlot = { sceneId: null, idx: -1, target: 'pvw' }; // instância selecionada p/ redimensionamento direto na tela
  let previewDirtySceneId = null; // edição pendente na Prévia de uma cena que também está no ar
  let copiedTransform = null; // clipboard de transformação (x,y,w,h,crop)
  let ctxMenuEl = null;
  let lastStudioStageSig = ''; // detecta mudanças reais feitas no Palco (modo Fontes/Estúdio)
  let activeEditor = null; // sincroniza remoções ao vivo quando o Construtor de layout estiver aberto
  let learnMode = false; // modo cadastro inline de MIDI / atalhos em Cenas, Fontes, GCs e Áudio
  let learnKind = 'midi'; // 'midi' | 'key'
  let learnKeyId = null;
  let wizScope = 'all'; // 'all' | 'scenes' | 'gcs' | 'audio' | 'faders'
  let midiUnsub = null;
  let thumbObserver = null;
  let thumbObsReady = false;
  const visibleThumbs = new Set();
  let dragSceneFromIdx = -1;
  const undoStacks = new Map(); // sceneId -> [{ layout, stage, slots }]
  const thumbViews = new Map(); // sceneId -> { canvas, view, sig } miniaturas ao vivo do dock OBS
  const sceneMutedChannels = new Set(); // canais de áudio mutados especificamente pelo Mute de cena

  const volActionId = (id) => (id === '__master' ? 'audio.master.vol' : id === 'music:ambient' ? 'audio.music.vol' : id === 'pad:sfx' ? 'audio.pad.vol' : `audio.ch.vol.${id}`);
  const muteActionId = (id) => (id === '__master' ? 'audio.master.mute' : id === 'music:ambient' ? 'audio.music.mute' : id === 'pad:sfx' ? 'audio.pad.mute' : `audio.ch.mute.${id}`);

  const bindInfo = (actionId, { continuous = false } = {}) => {
    const midi = controls?.getMidi?.();
    const mst = midi?.status?.();
    const m = midi?.getMapping?.(actionId);
    const mShort = m ? midi.describeShort(m) : '';
    const hk = controls?.getHotkey?.(actionId) || '';
    const hkDef = !hk && !continuous ? (controls?.getDefaultHotkey?.(actionId) || '') : '';
    const isLearning = (learnKind === 'midi' && mst?.learnId === actionId) || (learnKind === 'key' && learnKeyId === actionId);
    const activeLearning = mst?.learnId === actionId || learnKeyId === actionId;
    if (learnKind === 'key') {
      const text = activeLearning ? t('Tecla…') : (hk || hkDef || (continuous ? 'CC' : `+ ${t('Tecla')}`));
      return { text, mapped: !!hk, isDef: !hk && !!hkDef, learning: isLearning || activeLearning, continuous, mShort, hk };
    }
    const text = activeLearning ? (continuous ? t('Mova…') : t('Aperte…')) : (mShort || (continuous ? '+ CC' : '+ MIDI'));
    return { text, mapped: !!mShort, isDef: false, learning: isLearning || activeLearning, continuous, mShort, hk };
  };

  function bindBadgeHtml(actionId, { continuous = false, cls = '', compact = false } = {}) {
    if (!learnMode || !actionId) return '';
    const info = bindInfo(actionId, { continuous });
    const title = learnKind === 'key'
      ? (continuous ? t('Faders contínuos usam MIDI CC (0–127)') : t('Clique para definir atalho · Botão direito limpa'))
      : t('Clique para aprender MIDI · Shift+clique: atalho · Botão direito limpa');
    return `<button type="button" class="sw-bind ${cls} ${info.mapped ? 'is-mapped' : ''} ${info.isDef ? 'is-def' : ''} ${info.learning ? 'is-learning' : ''} ${continuous ? 'is-cc' : ''} ${compact ? 'is-compact' : ''}" data-act="bind" data-bind-id="${esc(actionId)}" ${continuous ? 'data-bind-cont="1"' : ''} title="${esc(title)}">${esc(compact && !info.mapped && !info.learning && !info.isDef ? '+' : info.text)}</button>`;
  }

  function learnSubmenuItems(actionId, { continuous = false } = {}) {
    if (!actionId || !controls) return [];
    const midi = controls.getMidi?.();
    const hasMidi = !!midi?.getMapping?.(actionId);
    const hasHk = !!controls.isCustomHotkey?.(actionId);
    const items = [
      {
        label: hasMidi ? `${t('Trocar MIDI')} (${midi.describeShort(midi.getMapping(actionId))})` : t('Cadastrar MIDI…'),
        run: () => {
          setLearnMode(true, { kind: 'midi', rerender: true });
          midi?.startInlineLearn?.(actionId);
        },
      },
    ];
    if (!continuous) {
      items.push({
        label: hasHk ? `${t('Trocar atalho')} (${controls.getHotkey(actionId)})` : t('Cadastrar atalho…'),
        run: () => {
          setLearnMode(true, { kind: 'key', rerender: true });
          startDockHotkey(actionId);
        },
      });
    }
    if (hasMidi) items.push({ label: t('Limpar MIDI'), danger: true, run: () => { midi?.clearMapping?.(actionId); syncLearnBadges(); } });
    if (hasHk) items.push({ label: t('Limpar atalho'), danger: true, run: () => { controls.clearHotkey?.(actionId); syncLearnBadges(); } });
    return items;
  }

  function buildDockWizardQueue(scope = wizScope) {
    const queue = [];
    const wantScenes = scope === 'all' || scope === 'scenes';
    const wantGcs = scope === 'all' || scope === 'gcs';
    const wantAudio = scope === 'all' || scope === 'audio';
    const wantFaders = scope === 'all' || scope === 'audio' || scope === 'faders';
    if (wantScenes) {
      for (const sc of list()) queue.push({ id: `pscene.cut.${sc.id}`, label: `${t('Cena')} · ${sc.name}`, continuous: false });
    }
    if (wantGcs) {
      for (const bn of (S.banners || [])) queue.push({ id: `gc.${bn.id}`, label: `GC · ${bn.title}`, continuous: false });
      const wgMod = gfx?.getWidgets?.();
      for (const x of (wgMod?.deckItems?.() || []).filter((w) => /^(clock|weather|forecast)$/.test(w.id))) {
        queue.push({ id: `overlay.wg.${x.id}`, label: `Widget · ${x.label || x.id}`, continuous: false });
      }
      if (gfx?.getDsk?.()) {
        queue.push({ id: 'overlay.dsk.0', label: 'DSK 1', continuous: false });
        queue.push({ id: 'overlay.dsk.1', label: 'DSK 2', continuous: false });
      }
      if (gfx?.getCaptions?.()) queue.push({ id: 'overlay.cc', label: t('Legenda'), continuous: false });
    }
    if (wantFaders) queue.push({ id: 'audio.master.vol', label: `${t('Master')} (${t('Fader')})`, continuous: true });
    if (wantAudio) {
      queue.push({ id: 'audio.master.mute', label: `${t('Master')} (M)`, continuous: false });
      queue.push({ id: 'audio.dim', label: `${t('Master')} (DIM)`, continuous: false });
    }
    if (wantFaders || wantAudio) {
      for (const r of audioDockChannels()) {
        if (wantFaders) queue.push({ id: volActionId(r.id), label: `${r.name} (${t('Fader')})`, continuous: true });
        if (wantAudio) queue.push({ id: muteActionId(r.id), label: `${r.name} (M)`, continuous: false });
      }
    }
    return queue;
  }

  function startDockHotkey(actionId) {
    if (!controls?.startHotkeyLearn) return;
    controls.getMidi?.()?.stopInlineLearn?.();
    if (learnKeyId === actionId) {
      controls.stopHotkeyLearn?.();
      learnKeyId = null;
      syncLearnBadges();
      return;
    }
    learnKeyId = actionId;
    syncLearnBadges();
    controls.startHotkeyLearn(actionId, () => {
      learnKeyId = null;
      syncLearnBadges();
    });
  }

  function learnBarHtml() {
    if (!learnMode) return '';
    const midi = controls?.getMidi?.();
    const mst = midi?.status?.() || { active: false, inputs: [], deviceId: '', lastSignal: '', inlineWiz: null, mappedCount: 0 };
    const wiz = mst.inlineWiz;
    if (wiz) {
      const pct = Math.round((wiz.idx / Math.max(1, wiz.total)) * 100);
      const isCont = !!wiz.current?.continuous;
      return `<div class="sw-learn-bar is-wiz" id="sw-learn-bar">
        <span class="sw-lb-step">${t('Passo')} ${wiz.idx + 1}/${wiz.total}</span>
        <b class="sw-lb-cur">${esc(wiz.current?.label || '')}</b>
        <span class="sw-lb-cue">${esc(isCont ? t('Mova um fader/knob (CC)…') : t('Pressione um botão ou pad…'))}</span>
        <span class="sw-lb-prog"><i style="width:${pct}%"></i></span>
        <button type="button" class="btn sm ghost" data-act="lb-wiz-prev" ${wiz.idx === 0 ? 'disabled' : ''}>←</button>
        <button type="button" class="btn sm ghost" data-act="lb-wiz-skip">${t('Pular')} →</button>
        <button type="button" class="btn sm" data-act="lb-wiz-stop">${t('Concluir')}</button>
      </div>`;
    }
    const devOpts = `<option value="">${t('Todos os controladores')}</option>${(mst.inputs || []).map((i) => `<option value="${esc(i.id)}" ${i.id === mst.deviceId ? 'selected' : ''}>${esc(i.name || i.id)}</option>`).join('')}`;
    return `<div class="sw-learn-bar" id="sw-learn-bar">
      <div class="sw-lb-seg" role="group" aria-label="${t('Tipo de cadastro')}">
        <button type="button" class="${learnKind === 'midi' ? 'on' : ''}" data-act="lb-kind" data-kind="midi">MIDI</button>
        <button type="button" class="${learnKind === 'key' ? 'on' : ''}" data-act="lb-kind" data-kind="key">${t('Atalho')}</button>
      </div>
      ${learnKind === 'midi' ? `
        <select class="sw-lb-dev" data-act="lb-dev" aria-label="${t('Controlador MIDI')}">${devOpts}</select>
        <button type="button" class="btn sm ${mst.active ? '' : 'primary'}" data-act="lb-midi-on">${mst.active ? t('MIDI ativo') : t('Ativar MIDI')}</button>
        <select class="sw-lb-scope" data-act="lb-scope" aria-label="${t('Escopo do guia rápido')}" title="${t('Filtrar o que o guia rápido vai mapear')}">
          <option value="all" ${wizScope === 'all' ? 'selected' : ''}>${t('Tudo')}</option>
          <option value="scenes" ${wizScope === 'scenes' ? 'selected' : ''}>${t('Só Cenas')}</option>
          <option value="gcs" ${wizScope === 'gcs' ? 'selected' : ''}>${t('Só GCs')}</option>
          <option value="audio" ${wizScope === 'audio' ? 'selected' : ''}>${t('Só Áudio')}</option>
          <option value="faders" ${wizScope === 'faders' ? 'selected' : ''}>${t('Só Faders')}</option>
        </select>
        <button type="button" class="btn sm" data-act="lb-wiz">${t('Guia rápido')}</button>
        <span class="sw-lb-sig" data-lb-sig title="${t('Último sinal MIDI')}"><i></i><span>${esc(mst.lastSignal || t('Aguardando sinal'))}</span></span>
      ` : `
        <span class="sw-lb-hint">${t('Clique em qualquer badge e pressione a tecla · Esc cancela · Botão direito limpa')}</span>
      `}
      <span class="grow"></span>
      ${learnKind === 'midi' && (mst.conflictsCount || 0) > 0 ? `<button type="button" class="btn sm danger" data-act="lb-fix-conf" title="${t('Remove duplicatas do Pad mantendo os controles globais')}">⚠ ${t('Conflitos')} (${mst.conflictsCount})</button>` : ''}
      ${learnKind === 'midi' ? `<button type="button" class="btn sm ghost danger" data-act="lb-clear-all" ${(mst.totalMappedCount || 0) > 0 ? '' : 'disabled'} title="${t('Limpar TODOS os mapeamentos MIDI (globais + Pad)')}">${t('Limpar todos MIDI')}</button>` : ''}
      <button type="button" class="btn sm ghost" data-act="lb-open">${t('Lista completa')}</button>
      <button type="button" class="btn sm primary" data-act="lb-done">${t('Concluir')}</button>
    </div>`;
  }

  function syncLearnBadges(dock = $('#sw-obs-dock')) {
    const toggleBtn = $('#sw-learn-btn');
    if (toggleBtn) {
      toggleBtn.classList.toggle('active', learnMode);
      toggleBtn.setAttribute('aria-pressed', String(learnMode));
    }
    if (!dock) return;
    dock.classList.toggle('is-learn', learnMode);
    if (!learnMode) return;
    const bar = dock.querySelector('#sw-learn-bar');
    if (bar) {
      const tmp = document.createElement('div');
      tmp.innerHTML = learnBarHtml();
      const nextBar = tmp.firstElementChild;
      if (nextBar) bar.replaceWith(nextBar);
    }
    dock.querySelectorAll('[data-act="bind"]').forEach((btn) => {
      const id = btn.dataset.bindId;
      const cont = btn.dataset.bindCont === '1';
      const compact = btn.classList.contains('is-compact');
      const info = bindInfo(id, { continuous: cont });
      btn.textContent = compact && !info.mapped && !info.learning && !info.isDef ? '+' : info.text;
      btn.classList.toggle('is-mapped', info.mapped);
      btn.classList.toggle('is-def', info.isDef);
      btn.classList.toggle('is-learning', info.learning);
    });
  }

  function setLearnMode(on, { kind, rerender = true } = {}) {
    const next = !!on;
    if (kind === 'midi' || kind === 'key') learnKind = kind;
    const changed = next !== learnMode;
    learnMode = next;
    if (!learnMode) {
      controls?.getMidi?.()?.stopInlineLearn?.();
      controls?.stopHotkeyLearn?.();
      learnKeyId = null;
      if (midiUnsub) { try { midiUnsub(); } catch {} midiUnsub = null; }
    } else if (!midiUnsub && controls?.getMidi?.()?.subscribe) {
      midiUnsub = controls.getMidi().subscribe(() => { if (learnMode) syncLearnBadges(); });
    }
    const toggleBtn = $('#sw-learn-btn');
    if (toggleBtn) {
      toggleBtn.classList.toggle('active', learnMode);
      toggleBtn.setAttribute('aria-pressed', String(learnMode));
    }
    if (rerender || changed) renderDock();
    else syncLearnBadges();
  }

  function toggleLearnMode() {
    setLearnMode(!learnMode);
    if (learnMode && learnKind === 'midi') {
      const midi = controls?.getMidi?.();
      if (midi && !midi.status?.()?.active) midi.enable?.({ silent: true });
    }
  }

  function closeCtxMenu() {
    if (ctxMenuEl) { ctxMenuEl.remove(); ctxMenuEl = null; }
  }

  function buildCtxItems(items) {
    const frag = document.createDocumentFragment();
    for (const it of items) {
      if (!it) continue;
      if (it.sep) {
        const sep = document.createElement('div');
        sep.className = 'cd-ctx-sep';
        frag.appendChild(sep);
        continue;
      }
      if (Array.isArray(it.submenu)) {
        const wrap = document.createElement('div');
        wrap.className = 'cd-ctx-sub-wrap';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cd-ctx-item ${it.disabled ? 'is-disabled' : ''}`;
        btn.disabled = !!it.disabled;
        btn.innerHTML = `<span class="cd-ctx-lbl">${esc(it.label)}</span><span class="cd-ctx-arrow">▸</span>`;
        const sub = document.createElement('div');
        sub.className = 'cd-ctx-sub';
        sub.appendChild(buildCtxItems(it.submenu));
        btn.onclick = (ev) => { ev.stopPropagation(); wrap.classList.toggle('open'); };
        wrap.append(btn, sub);
        frag.appendChild(wrap);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cd-ctx-item ${it.danger ? 'danger' : ''} ${it.disabled ? 'is-disabled' : ''}`;
      btn.disabled = !!it.disabled;
      btn.innerHTML = `<span class="cd-ctx-lbl">${esc(it.label)}</span>${it.kbd ? `<span class="cd-ctx-kbd">${esc(it.kbd)}</span>` : ''}`;
      btn.onclick = (ev) => {
        ev.stopPropagation();
        if (it.disabled) return;
        closeCtxMenu();
        it.run?.();
      };
      frag.appendChild(btn);
    }
    return frag;
  }

  function showCtxMenu(clientX, clientY, items) {
    closeCtxMenu();
    const menu = document.createElement('div');
    menu.className = 'cd-ctx';
    menu.setAttribute('role', 'menu');
    menu.appendChild(buildCtxItems(items));
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    const x = Math.max(8, Math.min(window.innerWidth - r.width - 8, clientX));
    const y = Math.max(8, Math.min(window.innerHeight - r.height - 8, clientY));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    // Se estiver perto da borda direita, abre submenus para a esquerda.
    if (x + r.width + 215 > window.innerWidth) {
      menu.querySelectorAll('.cd-ctx-sub').forEach((s) => s.classList.add('flip'));
    }
    ctxMenuEl = menu;
  }

  function pushUndo(scene) {
    if (!scene) return;
    const stack = undoStacks.get(scene.id) || [];
    stack.push(JSON.stringify({
      layout: scene.layout,
      stage: (scene.stage || []).map((x) => ({ ...x })),
      slots: (scene.slots || []).map((s) => cloneSlot(s)),
    }));
    if (stack.length > 30) stack.shift();
    undoStacks.set(scene.id, stack);
  }

  function undoScene(scene = selectedScene()) {
    if (!scene) return false;
    const stack = undoStacks.get(scene.id);
    if (!stack || !stack.length) {
      toast?.(t('Nada para desfazer nesta cena.'), 'info');
      return false;
    }
    const prev = JSON.parse(stack.pop());
    scene.layout = prev.layout;
    scene.stage = prev.stage;
    scene.slots = prev.slots;
    if (selectedSlot.sceneId === scene.id && selectedSlot.idx >= scene.stage.length) {
      selectedSlot = { ...selectedSlot, idx: scene.stage.length - 1 };
      onSelectChange?.(selectedSlot);
    }
    afterSceneEdit(scene);
    toast?.(t('Alteração desfeita.'), 'ok');
    return true;
  }

  const layoutLabel = (id) => {
    const L = { solo: 'Solo', grid: 'Grade', leader: 'Destaque', sidebar: 'Lateral', pip: 'PiP', split: 'Lado a lado', four: '4 colunas' };
    if (L[id]) return L[id];
    const custom = (S.brand.customLayouts || []).find((x) => x.id === id);
    return custom?.label || 'Livre';
  };

  function isEmptySlot(item) {
    return !!(item && (item.empty || item.kind === 'slot' || item.id === 'slot:empty'));
  }

  function studioStageSig() {
    return JSON.stringify({ st: S.stage || [], l: S.layout || 'grid', so: S.solo || null });
  }

  function isSceneRef(item) {
    return !!(item && (item.kind === 'scene' || item.sceneId || String(item.id || '').startsWith('scene:')));
  }

  function refSceneId(item) {
    if (!item) return null;
    if (item.sceneId) return item.sceneId;
    const id = String(item.id || '');
    return id.startsWith('scene:') ? id.slice(6) : null;
  }

  function findById(id) {
    return id ? list().find((x) => x.id === id) || null : null;
  }

  function ensureUids(scene) {
    if (!scene || !Array.isArray(scene.stage)) return;
    const seen = new Set();
    for (const item of scene.stage) {
      if (!item) continue;
      if (!item.uid || seen.has(item.uid)) item.uid = genUid();
      seen.add(item.uid);
    }
  }

  // Impede ciclos diretos ou indiretos (ex.: Cena A dentro de Cena B dentro de Cena A).
  function wouldCycle(candidateSceneId, hostSceneId, visited = new Set()) {
    if (!candidateSceneId || !hostSceneId) return false;
    if (candidateSceneId === hostSceneId) return true;
    if (visited.has(candidateSceneId)) return false;
    visited.add(candidateSceneId);
    const sc = findById(candidateSceneId);
    if (!sc) return false;
    for (const item of (sc.stage || [])) {
      const childId = refSceneId(item);
      if (childId && wouldCycle(childId, hostSceneId, visited)) return true;
    }
    return false;
  }

  function defaultSlots(n) {
    if (n <= 0) return [];
    if (n <= 2) return PRESETS[0].slots.slice(0, Math.max(1, n)).map((s) => ({ ...s }));
    const out = [{ x: 0.03, y: 0.10, w: 0.455, h: 0.60 }, { x: 0.515, y: 0.10, w: 0.455, h: 0.60 }];
    const rest = n - 2;
    for (let i = 0; i < rest; i++) {
      const w = Math.max(0.08, (0.94 - (rest - 1) * 0.02) / rest);
      out.push({ x: 0.03 + i * (w + 0.02), y: 0.74, w, h: 0.22 });
    }
    return out;
  }

  function newFreeSlot(existingCount) {
    const step = (existingCount % 5) * 0.04;
    return {
      x: clamp01(0.22 + step, 0.02, 0.55),
      y: clamp01(0.20 + step, 0.02, 0.50),
      w: 0.42,
      h: 0.42,
    };
  }

  function ensureFreeSlots(scene) {
    if (!scene || scene.layout !== 'free') return;
    ensureUids(scene);
    const n = (scene.stage || []).length;
    if (!Array.isArray(scene.slots)) scene.slots = [];
    if (scene.slots.length < n) {
      const fallbacks = defaultSlots(n);
      while (scene.slots.length < n) {
        const i = scene.slots.length;
        scene.slots.push(i < fallbacks.length ? fallbacks[i] : newFreeSlot(i));
      }
    } else if (scene.slots.length > n) {
      scene.slots.length = n;
    }
  }

  function capture(name) {
    const custom = (S.brand.customLayouts || []).find((x) => x.id === S.layout);
    const free = S.layout === 'free' || !!custom;
    const stage = (S.stage || []).map((id) => {
      const s = S.sources.get(id);
      return { uid: genUid(), id, label: s?.label || '', kind: s?.kind || '' };
    });
    return {
      id: genId(),
      name,
      layout: free ? 'free' : S.layout,
      slots: free ? (custom ? custom.slots.slice(0, stage.length).map((s) => cloneSlot(s, { allowOverflow: false })) : defaultSlots(stage.length)) : [],
      stage,
      solo: S.solo || null,
      banner: null,
      bannerMode: 'keep',
    };
  }

  // Resolve instâncias (incluindo fontes duplicadas e cenas aninhadas).
  // `stageIds` fica deduplicado com fontes reais para manter áudio/palco seguros.
  function resolveIdsWithSlots(scene, visited = new Set()) {
    ensureUids(scene);
    const ids = [];
    const keys = [];
    const slots = [];
    const noShadowIds = [];
    const stageSet = new Set();
    const stage = scene?.stage || [];
    const free = scene?.layout === 'free';
    const rawSlots = free ? (scene.slots || defaultSlots(stage.length)) : [];
    const hostId = scene?.id;
    const nextVisited = new Set(visited);
    if (hostId) nextVisited.add(hostId);

    for (let i = 0; i < stage.length; i++) {
      const item = stage[i];
      if (!item || item.hidden || isEmptySlot(item)) continue; // olho desligado ou slot vazio: continua na lista/editor, mas não desenha
      if (isSceneRef(item)) {
        const targetId = refSceneId(item);
        if (!targetId || nextVisited.has(targetId) || !findById(targetId)) continue;
        const synthId = `scene:${targetId}`;
        ids.push(synthId);
        keys.push(item.uid || `${synthId}#${i}`);
        if (item.shadow === false) noShadowIds.push(synthId);
        if (free) {
          const sl = rawSlots[i] || newFreeSlot(slots.length);
          const cloned = cloneSlot(sl);
          if (item.shadow === false) cloned.shadow = false;
          else delete cloned.shadow;
          slots.push(cloned);
        }
        continue;
      }
      let matched = null;
      if (S.sources.has(item.id)) matched = item.id;
      else {
        for (const s of S.sources.values()) {
          if (s.label && s.label === item.label && s.kind === item.kind) { matched = s.id; break; }
        }
      }
      if (matched) {
        ids.push(matched);
        keys.push(item.uid || `${matched}#${i}`);
        stageSet.add(matched);
        if (item.shadow === false) noShadowIds.push(matched);
        if (free) {
          const sl = rawSlots[i] || newFreeSlot(slots.length);
          const cloned = cloneSlot(sl);
          if (item.shadow === false) cloned.shadow = false;
          else delete cloned.shadow;
          slots.push(cloned);
        }
      }
    }
    return { ids, keys, slots, stageIds: [...stageSet], noShadowIds };
  }

  function resolveIds(scene) {
    return resolveIdsWithSlots(scene).stageIds;
  }

  function itemLabel(item) {
    if (!item) return '';
    if (isEmptySlot(item)) return item.label || t('Slot vazio');
    if (isSceneRef(item)) {
      const sc = findById(refSceneId(item));
      return sc?.name || item.label || t('Cena removida');
    }
    return S.sources.get(item.id)?.label || item.label || item.id;
  }

  function sceneSoloId(scene, stageIds) {
    if (!scene?.solo || scene.layout === 'free') return null;
    const item = (scene.stage || []).find((x) => x.id === scene.solo);
    if (S.sources.has(scene.solo) && stageIds.includes(scene.solo)) return scene.solo;
    if (item && !isSceneRef(item)) {
      const match = [...S.sources.values()].find((s) => stageIds.includes(s.id) && s.label === item.label && s.kind === item.kind);
      return match?.id || null;
    }
    return null;
  }

  function scenePayload(scene) {
    if (!scene) return null;
    const { ids, keys, slots, stageIds, noShadowIds } = resolveIdsWithSlots(scene);
    const hasNested = ids.some((id) => String(id).startsWith('scene:'));
    const hasDup = new Set(ids).size !== ids.length;
    const free = scene.layout === 'free' || hasNested || hasDup;
    const effSlots = free ? (slots.length === ids.length ? slots : defaultSlots(ids.length)) : [];
    return {
      id: scene.id,
      name: scene.name,
      stage: stageIds,
      layout: free ? 'free' : (scene.layout || 'grid'),
      solo: free ? null : sceneSoloId(scene, stageIds),
      freeScene: free,
      sceneSlots: effSlots,
      sceneIds: free ? ids : [],
      sceneKeys: free ? keys : [],
      sceneBg: scene.bg && scene.bg.type ? { ...scene.bg } : null,
      noShadowIds,
    };
  }

  function nameOf(id) {
    return findById(id)?.name || '—';
  }

  function selectedScene() {
    const arr = list();
    return arr.find((x) => x.id === S.previewSceneId) || arr.find((x) => x.id === S.programSceneId) || arr[0] || null;
  }

  function setSelectedSlot(sceneId, idx, target) {
    const effTarget = target === 'pgm' || target === 'pvw'
      ? target
      : (S.switcher && S.pvwMode === 'scene' ? 'pvw' : 'pgm');
    selectedSlot = { sceneId: sceneId || null, idx: Number.isInteger(idx) ? idx : -1, target: effTarget };
    onSelectChange?.(selectedSlot);
    scheduleRender();
  }

  function getSelectedSlot() {
    return { ...selectedSlot };
  }

  function getEditableScene(target = 'pvw') {
    if (target === 'pvw') {
      if (!S.switcher || S.pvwMode !== 'scene') return null;
      return findById(S.previewSceneId) || selectedScene();
    }
    if (S.take !== null || comp.take != null || S.solo || comp.solo) return null;
    const sc = findById(S.programSceneId);
    if (!sc) return null;
    // Garante que a cena está realmente no PGM antes de permitir seleção/caixa de resize no PGM.
    if (sc.layout === 'free' && !comp.freeScene) return null;
    return sc;
  }

  // Converte um layout automático para 'free' usando exatamente os retângulos atuais do compositor (sem salto).
  function snapshotSlotsFromView(scene, view) {
    ensureUids(scene);
    const stage = scene.stage || [];
    const n = stage.length;
    const fallback = defaultSlots(n);
    const W = view?.W || 1280;
    const H = view?.H || 720;
    const out = [];
    for (let i = 0; i < n; i++) {
      const item = stage[i];
      const key = item.uid;
      const a = view?.anim?.get(key) || view?.anim?.get(item.id);
      if (a && a.w > 4 && a.h > 4) {
        const w = clamp01(a.w / W, MIN_DIM, MAX_DIM);
        const h = clamp01(a.h / H, MIN_DIM, MAX_DIM);
        const prevSlot = scene.slots?.[i];
        out.push(cloneSlot({
          x: a.x / W,
          y: a.y / H,
          w,
          h,
          crop: a.crop || prevSlot?.crop || null,
          shape: a.shape || prevSlot?.shape || 'rect',
          shadow: prevSlot?.shadow === false ? false : undefined,
        }));
      } else {
        out.push({ ...fallback[i] });
      }
    }
    return out;
  }

  function ensureFreeForDirectEdit(scene, view) {
    if (!scene) return [];
    ensureUids(scene);
    if (scene.layout !== 'free' || !Array.isArray(scene.slots) || scene.slots.length !== (scene.stage || []).length) {
      scene.slots = snapshotSlotsFromView(scene, view);
      scene.layout = 'free';
    }
    return scene.slots;
  }

  // Atualiza um slot em tempo real durante o arrasto/redimensionamento/corte direto na tela.
  // No modo Mesa de corte, editar na PRÉVIA uma cena que também está no ar mantém o PGM intacto
  // até o operador clicar em CORTE/AUTO (evita mexer no ar sem querer, como no OBS Studio Mode).
  function updateSlotLive(scene, idx, slot, { commit = false, target } = {}) {
    if (!scene || !scene.stage?.[idx]) return;
    scene.layout = 'free';
    ensureFreeSlots(scene);
    scene.slots[idx] = cloneSlot(slot);
    const payload = scenePayload(scene);
    const editOnPreviewOfLive = target === 'pvw' && S.switcher && S.pvwMode === 'scene' && scene.id === S.programSceneId && S.take === null;
    const dirtyChanged = editOnPreviewOfLive && previewDirtySceneId !== scene.id;
    if (editOnPreviewOfLive) {
      previewDirtySceneId = scene.id;
    } else if (scene.id === S.programSceneId && S.take === null) {
      comp.setSceneFree(payload.sceneSlots, payload.sceneIds, { kind: 'cut', ms: 0, keys: payload.sceneKeys });
      comp.setNoShadowIds?.(payload.noShadowIds);
    }
    if (scene.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      getSwitcher?.()?.refreshScenePreview?.(payload);
    }
    const tv = thumbViews.get(scene.id);
    if (tv) {
      tv.sig = '';
      tv.view.set({ take: null, stage: payload.stage, layout: payload.layout, solo: payload.solo, freeScene: payload.freeScene, sceneSlots: payload.sceneSlots, sceneIds: payload.sceneIds, sceneKeys: payload.sceneKeys, sceneBg: payload.sceneBg, noShadowIds: payload.noShadowIds });
    }
    if (dirtyChanged && !commit) {
      getSwitcher?.()?.refresh?.();
      const cardWrap = $('#sw-obs-dock')?.querySelector(`.sw-sc-card[data-id="${CSS.escape(scene.id)}"]`);
      if (cardWrap) {
        cardWrap.classList.add('dirty');
        const cvWrap = cardWrap.querySelector('.sw-sc-cv-wrap');
        if (cvWrap && !cvWrap.querySelector('.sw-sc-dirty-tag')) {
          const tag = document.createElement('span');
          tag.className = 'sw-sc-dirty-tag';
          tag.textContent = t('EDITADA');
          cvWrap.appendChild(tag);
        }
      }
    }
    if (commit) {
      saveStudio();
      render();
      getSwitcher?.()?.refresh?.();
      onChange?.();
    }
  }

  function sceneAudioChannels(scene, visited = new Set()) {
    const mx = getMixer?.();
    if (!mx?.sources || !scene) return [];
    const out = new Set();
    if (scene.id) {
      if (visited.has(scene.id)) return [];
      visited.add(scene.id);
    }
    const stageIds = new Set();
    for (const item of scene.stage || []) {
      if (!item || item.hidden || isEmptySlot(item)) continue;
      if (isSceneRef(item)) {
        const sub = findById(refSceneId(item));
        if (sub) for (const cid of sceneAudioChannels(sub, visited)) out.add(cid);
        continue;
      }
      if (item.id) stageIds.add(item.id);
    }
    if (scene.isStage && stageIds.size === 0) {
      for (const id of S.stage || []) stageIds.add(id);
    }
    for (const [cid, ch] of mx.sources.entries()) {
      if (stageIds.has(cid) || (ch?.stageKey && stageIds.has(ch.stageKey)) || stageIds.has(cid.replace(/:audio$/, ''))) {
        out.add(cid);
      } else if (cid === 'host:mic' && stageIds.has('host:cam')) {
        out.add(cid);
      }
    }
    return [...out];
  }

  function scenePeakLevel(scene) {
    const mx = getMixer?.();
    if (!mx?.level || !scene) return 0;
    const chs = sceneAudioChannels(scene);
    let peak = 0;
    for (const cid of chs) {
      try {
        const lvl = Number(mx.level(cid)) || 0;
        if (lvl > peak) peak = lvl;
      } catch {}
    }
    return Math.max(0, Math.min(1, peak));
  }

  function applySceneMuteState(pgmScene) {
    const mx = getMixer?.();
    if (!mx?.setMuted) return;
    // Restaura canais que tinham sido mutados por uma cena anterior
    const wantMuted = new Set(pgmScene?.muted ? sceneAudioChannels(pgmScene) : []);
    for (const cid of [...sceneMutedChannels]) {
      if (!wantMuted.has(cid)) {
        sceneMutedChannels.delete(cid);
        try { mx.setMuted(cid, false, { save: false }); } catch {}
      }
    }
    if (pgmScene?.muted) {
      for (const cid of wantMuted) {
        const src = mx.sources?.get?.(cid);
        if (src && !src.muted) {
          sceneMutedChannels.add(cid);
          try { mx.setMuted(cid, true, { save: false }); } catch {}
        }
      }
    }
  }

  function toggleSceneMute(sc) {
    if (!sc) return;
    sc.muted = !sc.muted;
    saveStudio();
    if (sc.id === S.programSceneId && S.take === null) {
      applySceneMuteState(sc);
    }
    const dock = $('#sw-obs-dock');
    const card = dock?.querySelector(`.sw-sc-card[data-id="${CSS.escape(sc.id)}"]`);
    if (card) {
      card.classList.toggle('is-muted', !!sc.muted);
      const btn = card.querySelector('[data-act="sc-mute"]');
      if (btn) {
        btn.classList.toggle('muted', !!sc.muted);
        btn.innerHTML = sc.muted ? ICO_VOL_OFF : ICO_VOL_ON;
        btn.title = sc.muted ? t('Desmutar áudio desta cena') : t('Mutar áudio desta cena');
        btn.setAttribute('aria-label', btn.title);
      }
    } else {
      render();
    }
    toast?.(sc.muted ? `${sc.name}: áudio mutado` : `${sc.name}: áudio liberado`, 'info');
  }

  function sceneBannerMode(scene) {
    if (!scene) return 'keep';
    if (scene.bannerMode === 'clear') return 'clear';
    if (scene.bannerMode === 'set') {
      return scene.banner && (S.banners || []).some((b) => b.id === scene.banner) ? 'set' : 'keep';
    }
    if (scene.bannerMode === 'keep') return 'keep';
    // Compatibilidade: cenas antigas sem bannerMode só trocam GC se o banner salvo ainda existir.
    return scene.banner && (S.banners || []).some((b) => b.id === scene.banner) ? 'set' : 'keep';
  }

  function setSceneBanner(scene, mode, bannerId = null) {
    if (!scene) return;
    scene.bannerMode = mode === 'clear' ? 'clear' : mode === 'set' && bannerId ? 'set' : 'keep';
    scene.banner = scene.bannerMode === 'set' ? bannerId : null;
    saveStudio();
    render();
    if (scene.bannerMode === 'set') {
      const bn = (S.banners || []).find((b) => b.id === bannerId);
      toast?.(`${t('GC vinculado à cena')} ${scene.name}: ${bn?.title || ''}`, 'ok');
    } else if (scene.bannerMode === 'clear') {
      toast?.(`${scene.name}: ${t('tirará o GC ao entrar no ar')}`, 'info');
    } else {
      toast?.(`${scene.name}: ${t('manterá o GC atual ao entrar no ar')}`, 'info');
    }
  }

  function syncBanner(scene) {
    const mode = sceneBannerMode(scene);
    if (mode === 'keep') return;
    if (mode === 'clear') {
      if (S.activeBanner) toggleBanner(S.activeBanner);
      return;
    }
    const want = scene?.banner || null;
    if (!want || (S.activeBanner || null) === want) return;
    if (S.activeBanner) toggleBanner(S.activeBanner);
    if ((S.banners || []).some((b) => b.id === want)) toggleBanner(want);
  }

  function applyScene(scene, { preview = false, cut = false, kind, ms = 500, keepTake = false, animate = false } = {}) {
    if (!scene) return;
    if (preview) {
      S.previewSceneId = scene.id;
      const sw = getSwitcher?.();
      if (S.switcher && sw?.setPreviewScene) sw.setPreviewScene(scenePayload(scene));
      if (selectedSlot.sceneId !== scene.id) selectedSlot = { sceneId: scene.id, idx: -1 };
      onSelectChange?.(selectedSlot);
      render();
      onChange?.();
      return;
    }
    const transKind = kind || (cut ? 'cut' : 'mix');
    const transMs = transKind === 'cut' ? 0 : (transKind === 'manual' ? 0 : (ms ?? S.transMs ?? 500));
    const payload = scenePayload(scene);
    applying = true;
    try {
      if (!keepTake) setTakeNull?.();
      if (previewDirtySceneId === scene.id) previewDirtySceneId = null;
      S.programSceneId = scene.id;
      S.brand.activeSceneId = scene.id;
      comp.sceneBg = payload.sceneBg ? { ...payload.sceneBg } : null;
      comp.setNoShadowIds?.(payload.noShadowIds);
      if (payload.freeScene) {
        if (scene.layout === 'free') ensureFreeSlots(scene);
        const slots = payload.sceneSlots.length ? payload.sceneSlots : defaultSlots(payload.sceneIds.length);
        comp.setSceneFree(slots, payload.sceneIds, { kind: S.ftb ? 'cut' : transKind, ms: S.ftb ? 0 : transMs, keys: payload.sceneKeys, animate: animate && !S.ftb });
        comp.setNoShadowIds?.(payload.noShadowIds);
        setStage(payload.stage);
        if (S.solo) setSolo(null);
        else comp.solo = null;
      } else {
        comp.clearScene();
        comp.sceneBg = payload.sceneBg ? { ...payload.sceneBg } : null;
        comp.setNoShadowIds?.(payload.noShadowIds);
        if (!S.ftb && !animate) comp.transition(transKind, transMs);
        setLayout(scene.layout);
        setStage(payload.stage);
        setSolo(payload.solo);
      }
      syncBanner(scene);
      applySceneMuteState(scene);
    } finally {
      applying = false;
    }
    syncTally?.();
    saveStudio();
    render();
    onChange?.();
  }

  function takePreviewScene(kind = 'cut', ms = 0, { prevTake = null } = {}) {
    const pvwScene = findById(S.previewSceneId) || selectedScene();
    if (!pvwScene) return false;
    const prevSceneId = S.programSceneId;
    applyScene(pvwScene, { kind, ms, keepTake: true });
    if (prevTake === null && prevSceneId && prevSceneId !== pvwScene.id) {
      S.previewSceneId = prevSceneId;
    }
    selectedSlot = { sceneId: S.previewSceneId, idx: -1 };
    onSelectChange?.(selectedSlot);
    render();
    return { prevSceneId, nextSceneId: pvwScene.id };
  }

  function revertScene(snap) {
    if (!snap) return;
    const prevSc = findById(snap.programSceneId);
    if (prevSc) applyScene(prevSc, { kind: 'cut', ms: 0, keepTake: true });
    if (snap.previewSceneId) S.previewSceneId = snap.previewSceneId;
    render();
  }

  function cutScene(scene) {
    if (!scene) return;
    const sw = getSwitcher?.();
    if (S.switcher && sw?.take) {
      S.previewSceneId = scene.id;
      sw.setPreviewScene(scenePayload(scene));
      sw.take('cut');
      render();
      return;
    }
    const prev = S.programSceneId;
    applyScene(scene, { cut: true });
    if (prev && prev !== scene.id) S.previewSceneId = prev;
    render();
  }

  function autoScene(scene) {
    if (!scene) return;
    if (scene.trans?.kind === 'cut') {
      cutScene(scene);
      return;
    }
    const ms = Number(scene.trans?.ms) || S.transMs || 500;
    const sw = getSwitcher?.();
    if (S.switcher && sw?.take) {
      S.previewSceneId = scene.id;
      sw.setPreviewScene(scenePayload(scene));
      const prevMs = S.transMs;
      if (scene.trans?.ms) S.transMs = ms;
      try { sw.take('mix'); } finally { if (scene.trans?.ms) S.transMs = prevMs; }
      render();
      return;
    }
    const prev = S.programSceneId;
    applyScene(scene, { cut: false, ms });
    if (prev && prev !== scene.id) S.previewSceneId = prev;
    render();
  }

  function sceneTransShort(sc) {
    if (!sc?.trans) return '';
    if (sc.trans.kind === 'cut') return t('Corte');
    const ms = Number(sc.trans.ms) || 500;
    return ms >= 1000 ? `${(ms / 1000).toFixed(ms % 1000 ? 1 : 0)}s` : `${ms}ms`;
  }

  function setSceneTrans(sc, trans) {
    if (!sc) return;
    sc.trans = trans ? { kind: trans.kind === 'cut' ? 'cut' : 'mix', ms: Math.max(0, Number(trans.ms) || 0) } : null;
    saveStudio();
    render();
    onChange?.();
    const lbl = sc.trans ? sceneTransShort(sc) : t('Padrão da mesa');
    toast?.(`${sc.name}: ${t('transição')} → ${lbl}`, 'ok');
  }

  function cut(i) { cutScene(list()[i]); }
  function activateSceneCard(i) {
    const sc = list()[i];
    if (!sc) return;
    if (sc.trans?.kind === 'mix') autoScene(sc);
    else cutScene(sc);
  }
  function preview(i) { const sc = list()[i]; if (sc) applyScene(sc, { preview: true }); }

  function isItemOffline(item) {
    if (!item || isEmptySlot(item) || isSceneRef(item)) return false;
    const src = S.sources.get(item.id);
    return !src || !!src.camOff;
  }

  function sceneOfflineCount(sc) {
    if (!sc || !Array.isArray(sc.stage)) return 0;
    let count = 0;
    for (const item of sc.stage) {
      if (!item || item.hidden) continue;
      if (isItemOffline(item)) count++;
    }
    return count;
  }

  function reorderScene(fromIdx, toIdx) {
    const arr = list();
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= arr.length || toIdx >= arr.length) return false;
    const [moved] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, moved);
    saveStudio();
    render();
    onChange?.();
    return true;
  }

  function afterSceneEdit(scene, { animate = false } = {}) {
    saveStudio();
    if (scene.id === S.programSceneId && S.take === null) {
      applyScene(scene, { cut: !animate, ms: 0, keepTake: true, animate });
    }
    // Se esta cena está aninhada dentro da cena no ar ou na prévia, atualiza também
    const sw = getSwitcher?.();
    if (scene.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      sw?.refreshScenePreview?.(scenePayload(scene));
    } else if (S.switcher && S.pvwMode === 'scene') {
      const pvwSc = findById(S.previewSceneId);
      if (pvwSc) sw?.refreshScenePreview?.(scenePayload(pvwSc));
    }
    // Atualiza também a miniatura ao vivo desta cena no dock OBS
    const tv = thumbViews.get(scene.id);
    if (tv) tv.sig = '';
    render();
    onChange?.();
  }

  function setSceneBg(scene, bg) {
    if (!scene) return;
    scene.bg = bg && bg.type ? { type: bg.type, value: bg.value || '' } : null;
    afterSceneEdit(scene, { animate: true });
  }

  function openSceneBgPicker(scene) {
    if (!scene) return;
    const opts = typeof getBackgroundOptions === 'function' ? getBackgroundOptions() : [];
    const cur = scene.bg || null;
    const isSame = (o) => cur && cur.type === o.type && String(cur.value || '') === String(o.value || '');
    const SOLID_COLORS = ['#0b0d13', '#111827', '#0f172a', '#1e1b4b', '#064e3b', '#7f1d1d', '#1c1917'];
    const imgCards = opts.map((o, i) => `
      <button type="button" class="sbg-card ${isSame(o) ? 'active' : ''}" data-sbg-idx="${i}" title="${esc(o.label || 'Fundo')}">
        <span class="sbg-thumb" style="${o.type === 'image' ? `background-image:url('${esc(o.value)}')` : o.type === 'color' ? `background:${esc(o.value)}` : 'background:linear-gradient(135deg,#7c5cff,#0b0b12)'}"></span>
        <span class="sbg-lbl">${esc(o.label || (o.custom ? 'Enviada' : 'Modelo'))}</span>
      </button>`).join('');
    const colorDots = SOLID_COLORS.map((c) => `
      <button type="button" class="sbg-dot ${cur?.type === 'color' && cur.value === c ? 'active' : ''}" data-sbg-color="${c}" style="background:${c}" title="${c}" aria-label="${c}"></button>`).join('');
    modal(`<div class="sbg-modal">
      <h3>${t('Fundo da cena')} — ${esc(scene.name)}</h3>
      <p class="sub">${t('Escolha uma imagem já cadastrada, envie uma nova ou use o fundo padrão do estúdio.')}</p>
      <div class="sbg-top-acts">
        <button type="button" class="btn sm ${!cur ? 'primary' : ''}" data-sbg-default>${t('Padrão do estúdio')}</button>
        <button type="button" class="btn sm primary" id="sbg-upload">＋ ${t('Enviar imagem')}</button>
        <input type="file" id="sbg-file" accept="image/*" hidden>
      </div>
      ${opts.length ? `<div class="sbg-grid">${imgCards}</div>` : `<div class="osc-empty">${t('Nenhuma imagem cadastrada ainda.')}</div>`}
      <div class="sbg-colors">
        <span class="hint">${t('Cor sólida')}:</span>
        ${colorDots}
        <input type="color" id="sbg-custom-color" value="${cur?.type === 'color' ? esc(cur.value) : '#0b0d13'}" title="${t('Cor personalizada')}" aria-label="${t('Cor personalizada')}">
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>${t('Fechar')}</button>
      </div>
    </div>`, {
      onMount(m, close) {
        m.querySelector('[data-sbg-default]').onclick = () => {
          setSceneBg(scene, null);
          toast(`${t('Fundo da cena')} "${scene.name}": ${t('padrão do estúdio')}`, 'ok');
          close();
        };
        m.querySelectorAll('[data-sbg-idx]').forEach((b) => {
          b.onclick = () => {
            const o = opts[+b.dataset.sbgIdx];
            if (!o) return;
            setSceneBg(scene, { type: o.type, value: o.value });
            toast(`${t('Fundo aplicado à cena')} "${scene.name}"`, 'ok');
            close();
          };
        });
        m.querySelectorAll('[data-sbg-color]').forEach((b) => {
          b.onclick = () => {
            setSceneBg(scene, { type: 'color', value: b.dataset.sbgColor });
            toast(`${t('Cor de fundo aplicada à cena')} "${scene.name}"`, 'ok');
            close();
          };
        });
        m.querySelector('#sbg-custom-color').onchange = (e) => {
          setSceneBg(scene, { type: 'color', value: e.target.value });
        };
        const fileInp = m.querySelector('#sbg-file');
        m.querySelector('#sbg-upload').onclick = () => fileInp.click();
        fileInp.onchange = async () => {
          const file = fileInp.files?.[0];
          if (!file) return;
          if (!uploadSceneBg) return toast(t('Envio de imagem indisponível.'), 'err');
          const bgObj = await uploadSceneBg(file);
          if (bgObj?.value) {
            setSceneBg(scene, bgObj);
            toast(`${t('Imagem enviada e aplicada à cena')} "${scene.name}"`, 'ok');
            close();
          }
        };
      },
    });
  }

  async function saveNew() {
    const name = await promptDialog(t('Nome da cena'), t('Cena') + ' ' + (list().length + 1), { ok: t('Criar'), maxLength: 28 });
    if (name == null) return;
    const sc = {
      id: genId(),
      name: name.trim() || t('Cena'),
      layout: 'free',
      slots: [],
      stage: [],
      solo: null,
      banner: null,
      bannerMode: 'keep',
    };
    list().push(sc);
    S.previewSceneId = sc.id;
    selectedSlot = { sceneId: sc.id, idx: -1, target: 'pvw' };
    onSelectChange?.(selectedSlot);
    const sw = getSwitcher?.();
    if (S.switcher && sw?.setPreviewScene) sw.setPreviewScene(scenePayload(sc));
    saveStudio();
    render();
    onChange?.();
    toast(`${t('Cena criada vazia')}: ${sc.name}`, 'ok');
  }

  async function rename(sc) {
    const name = await promptDialog(t('Nome da cena'), sc.name, { ok: t('Salvar'), maxLength: 28 });
    if (name == null) return;
    sc.name = name.trim() || sc.name;
    saveStudio();
    getSwitcher?.()?.refresh?.();
    render();
    onChange?.();
  }

  function duplicate(sc) {
    ensureUids(sc);
    const copy = {
      ...sc,
      id: genId(),
      name: `${sc.name} (cópia)`,
      stage: (sc.stage || []).map((x) => ({ ...x, uid: genUid() })),
      slots: (sc.slots || []).map((s) => ({ ...s })),
    };
    list().splice(list().indexOf(sc) + 1, 0, copy);
    S.previewSceneId = copy.id;
    const sw = getSwitcher?.();
    if (S.switcher && sw?.setPreviewScene) sw.setPreviewScene(scenePayload(copy));
    saveStudio();
    render();
    onChange?.();
    toast(`${t('Cena duplicada')}: ${copy.name}`, 'ok');
  }

  async function remove(sc) {
    const arr = list();
    if (sc.isStage) {
      toast(t('A cena "Palco" é fixa (sincronizada com o modo Estúdio) e não pode ser apagada.'), 'warn');
      return;
    }
    if (!(await confirmDialog(`${t('Apagar a cena')} "${sc.name}"?`, { ok: t('Apagar'), danger: true }))) return;
    arr.splice(arr.indexOf(sc), 1);
    if (!arr.length) arr.push(capture(t('Programa')));
    // Remove referências aninhadas para a cena apagada.
    for (const other of arr) {
      if (!Array.isArray(other.stage)) continue;
      for (let i = other.stage.length - 1; i >= 0; i--) {
        if (refSceneId(other.stage[i]) === sc.id) {
          other.stage.splice(i, 1);
          if (Array.isArray(other.slots) && i < other.slots.length) other.slots.splice(i, 1);
        }
      }
      if (Array.isArray(other.slots) && other.slots.length > other.stage.length) {
        other.slots.length = other.stage.length;
      }
    }
    activeEditor?.pruneMissing?.(isOrphanItem);
    if (S.brand.activeSceneId === sc.id) S.brand.activeSceneId = arr[0].id;
    if (S.programSceneId === sc.id) applyScene(arr[0], { cut: true, ms: 0 });
    if (S.previewSceneId === sc.id) {
      S.previewSceneId = arr[0].id;
      const sw = getSwitcher?.();
      if (S.switcher && sw?.refreshScenePreview) sw.refreshScenePreview(scenePayload(arr[0]));
    }
    saveStudio();
    getSwitcher?.()?.refresh?.();
    render();
    onChange?.();
  }

  // Duplo clique numa fonte na tela (PRÉVIA ou PROGRAMA) alterna tela cheia (100% da cena), igual ao Palco.
  // Salva slot + camada anteriores para restaurar exatamente onde estava no próximo duplo clique.
  function toggleFullscreenItem(scene, idx, view) {
    if (!scene || idx < 0 || !scene.stage?.[idx]) return false;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, view || currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const item = scene.stage[idx];
    const slot = scene.slots[idx];
    const isFull = slot && slot.x <= 0.005 && slot.y <= 0.005 && slot.w >= 0.99 && slot.h >= 0.99;

    if (isFull && item._fullPrev?.slot) {
      const prev = item._fullPrev;
      delete item._fullPrev;
      scene.slots[idx] = cloneSlot(prev.slot);
      const targetIdx = clamp01(prev.idx, 0, scene.stage.length - 1);
      if (targetIdx !== idx) {
        const [movedItem] = scene.stage.splice(idx, 1);
        const [movedSlot] = scene.slots.splice(idx, 1);
        scene.stage.splice(targetIdx, 0, movedItem);
        scene.slots.splice(targetIdx, 0, movedSlot);
        selectedSlot = { sceneId: scene.id, idx: targetIdx };
      } else {
        selectedSlot = { sceneId: scene.id, idx };
      }
      onSelectChange?.(selectedSlot);
      afterSceneEdit(scene, { animate: true });
      toast(`${itemLabel(item)} voltou ao tamanho anterior`, 'ok');
      return false;
    }

    // Entra em tela cheia: salva slot/índice anterior e eleva ao topo da pilha.
    item._fullPrev = { slot: cloneSlot(slot), idx };
    scene.slots[idx] = { x: 0, y: 0, w: 1, h: 1 };
    const topIdx = scene.stage.length - 1;
    if (idx !== topIdx) {
      const [movedItem] = scene.stage.splice(idx, 1);
      const [movedSlot] = scene.slots.splice(idx, 1);
      scene.stage.push(movedItem);
      scene.slots.push(movedSlot);
      selectedSlot = { sceneId: scene.id, idx: topIdx };
    } else {
      selectedSlot = { sceneId: scene.id, idx };
    }
    onSelectChange?.(selectedSlot);
    afterSceneEdit(scene, { animate: true });
    toast(`${itemLabel(item)} em tela cheia (duplo clique para voltar)`, 'ok');
    return true;
  }

  function isOrphanItem(item) {
    if (!item || isEmptySlot(item)) return false;
    if (isSceneRef(item)) return !findById(refSceneId(item));
    return !S.sources.has(item.id);
  }

  // Remove itens órfãos (fontes/cenas já apagadas) e slots sobrando, preservando slots vazios intencionais.
  function pruneSceneOrphans(scene) {
    if (!scene || !Array.isArray(scene.stage)) return 0;
    let removed = 0;
    for (let i = scene.stage.length - 1; i >= 0; i--) {
      if (!isOrphanItem(scene.stage[i])) continue;
      const gone = scene.stage[i];
      scene.stage.splice(i, 1);
      if (Array.isArray(scene.slots) && i < scene.slots.length) scene.slots.splice(i, 1);
      if (scene.solo === gone?.id) scene.solo = null;
      if (selectedSlot.sceneId === scene.id) {
        if (selectedSlot.idx === i) selectedSlot = { sceneId: scene.id, idx: -1 };
        else if (selectedSlot.idx > i) selectedSlot.idx--;
      }
      removed++;
    }
    if (Array.isArray(scene.slots) && scene.slots.length > scene.stage.length) {
      removed += scene.slots.length - scene.stage.length;
      scene.slots.length = scene.stage.length;
    }
    if (removed > 0 && selectedSlot.sceneId === scene.id) {
      if (selectedSlot.idx >= scene.stage.length) selectedSlot.idx = -1;
      onSelectChange?.(selectedSlot);
    }
    return removed;
  }

  // Chamado quando uma fonte é apagada do estúdio: remove de TODAS as cenas e do Construtor aberto.
  function pruneSource(id) {
    if (!id) return 0;
    let total = 0;
    let touchedProgram = false;
    let touchedPreview = false;
    for (const sc of list()) {
      if (!Array.isArray(sc.stage)) continue;
      let hit = false;
      for (let i = sc.stage.length - 1; i >= 0; i--) {
        const it = sc.stage[i];
        if (it?.id === id) {
          sc.stage.splice(i, 1);
          if (Array.isArray(sc.slots) && i < sc.slots.length) sc.slots.splice(i, 1);
          if (selectedSlot.sceneId === sc.id) {
            if (selectedSlot.idx === i) selectedSlot = { sceneId: sc.id, idx: -1 };
            else if (selectedSlot.idx > i) selectedSlot.idx--;
          }
          total++;
          hit = true;
        }
      }
      if (Array.isArray(sc.slots) && sc.slots.length > sc.stage.length) {
        sc.slots.length = sc.stage.length;
        hit = true;
      }
      if (sc.solo === id) { sc.solo = null; hit = true; }
      if (hit) {
        if (sc.id === S.programSceneId) touchedProgram = true;
        if (sc.id === S.previewSceneId) touchedPreview = true;
      }
    }
    if (activeEditor) activeEditor.removeById(id);
    if (total > 0) {
      onSelectChange?.(selectedSlot);
      const sw = getSwitcher?.();
      if (touchedProgram && S.take === null) {
        const pgm = findById(S.programSceneId);
        if (pgm) applyScene(pgm, { cut: true, ms: 0 });
      }
      if (touchedPreview && S.switcher && S.pvwMode === 'scene') {
        const pvw = findById(S.previewSceneId);
        if (pvw) sw?.refreshScenePreview?.(scenePayload(pvw));
      }
      saveStudio();
      render();
      onChange?.();
    }
    return total;
  }

  function pickSourceItem(sc, targetIdx = -1) {
    const srcs = [...S.sources.values()].filter((s) => !s.derivedFrom);
    const nestedOpts = list().filter((other) => other.id !== sc.id && !wouldCycle(other.id, sc.id));
    if (!srcs.length && !nestedOpts.length) {
      toast(t('Nenhuma fonte ou cena disponível.'), 'warn');
      return Promise.resolve(null);
    }
    return modal(`<div class="osc-picker">
      <h4>${targetIdx >= 0 ? `${t('Escolher fonte para Slot')} #${targetIdx + 1}` : t('Adicionar na composição')}</h4>
      ${srcs.length ? `<div class="osc-picker-sec">${t('Fontes')}</div>${srcs.map((s) => `<button class="btn osc-pick" data-src="${esc(s.id)}"><span class="osc-kind">${esc(kindLabel(s.kind))}</span><span class="osc-pick-lbl">${esc(s.label || s.id)}</span></button>`).join('')}` : ''}
      ${nestedOpts.length ? `<div class="osc-picker-sec">${t('Cenas (aninhadas)')}</div>${nestedOpts.map((other) => `<button class="btn osc-pick osc-pick-scene" data-nscene="${esc(other.id)}"><span class="osc-kind scene">${t('Cena')}</span><span class="osc-pick-lbl">${esc(other.name)}</span></button>`).join('')}` : ''}
    </div>`, {
      onMount(pm, pclose) {
        pm.querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => pclose({ type: 'src', id: b.dataset.src })));
        pm.querySelectorAll('[data-nscene]').forEach((b) => (b.onclick = () => pclose({ type: 'scene', id: b.dataset.nscene })));
      },
    }).then((pick) => {
      if (!pick) return null;
      if (pick.type === 'scene') {
        const target = findById(pick.id);
        if (!target) return null;
        return { uid: genUid(), id: `scene:${target.id}`, sceneId: target.id, label: target.name, kind: 'scene' };
      }
      const s = S.sources.get(pick.id);
      if (!s) return null;
      return { uid: genUid(), id: s.id, label: s.label || '', kind: s.kind || '' };
    });
  }

  // Usa o mesmo motor universal de layout-editor.js (100% paridade de ferramentas e formatos).
  async function editComposition(sc) {
    if (!sc) return;
    const pruned = pruneSceneOrphans(sc);
    if (pruned > 0) {
      saveStudio();
      render();
      toast(`${pruned} ${t('item(ns) órfão(s) removido(s) da cena.')}`);
    }
    ensureUids(sc);
    const stageCopy = (sc.stage || []).map((x) => ({ ...x }));
    const fallbackSlots = defaultSlots(stageCopy.length);
    const baseSlots = stageCopy.map((_, i) => (Array.isArray(sc.slots) && sc.slots[i] ? sc.slots[i] : fallbackSlots[i]));
    const res = await openUniversalSlotEditor({
      title: `${t('Construtor de layout')} — ${sc.name}`,
      subtitle: t('Arraste as fontes, puxe o canto para redimensionar ou use as ferramentas abaixo. O maior número fica por cima.'),
      slots: baseSlots,
      items: stageCopy,
      allowOverflow: true,
      minSlots: 0,
      showNameField: false,
      canDelete: false,
      saveLabel: t('Salvar composição'),
      cancelLabel: t('Cancelar'),
      labelOf: (item) => itemLabel(item),
      isNested: isSceneRef,
      isEmpty: isEmptySlot,
      onPickSource: (targetIdx) => pickSourceItem(sc, targetIdx),
      onAddEmptySlot: (st) => ({ uid: genUid(), id: 'slot:empty', kind: 'slot', label: `${t('Slot')} #${st.slots.length + 1}`, empty: true }),
      onDuplicateItem: (item) => ({ ...item, uid: genUid() }),
      onBindSync: (ctrl) => {
        activeEditor = {
          sceneId: sc.id,
          removeById: (id) => ctrl.removeById(id),
          removeByUid: (sceneId, uid, fallbackIdx) => {
            if (sceneId !== sc.id) return;
            ctrl.removeByUid(uid, fallbackIdx);
          },
          pruneMissing: () => ctrl.pruneMissing(isOrphanItem),
        };
      },
      onClose: () => { activeEditor = null; },
      t,
    });
    if (res?.action === 'save') {
      sc.layout = 'free';
      sc.slots = res.slots;
      sc.stage = res.items || [];
      pruneSceneOrphans(sc);
      afterSceneEdit(sc);
      toast(`${t('Composição de')} "${sc.name}" ${t('salva')}`, 'ok');
    }
  }

  function currentViewFor(scene) {
    if (S.switcher && S.pvwMode === 'scene' && scene.id === S.previewSceneId) return getSwitcher?.()?.getPreviewView?.() || comp;
    if (scene.id === S.programSceneId && S.take === null) return comp;
    return null;
  }

  function appendSource(scene, id) {
    ensureUids(scene);
    const s = S.sources.get(id);
    if (!s) return -1;
    const alreadyIn = (scene.stage || []).some((x) => x.id === id);
    if (alreadyIn && scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    scene.stage = [...(scene.stage || []), { uid: genUid(), id, label: s?.label || '', kind: s?.kind || '' }];
    if (scene.layout === 'free') {
      ensureFreeSlots({ ...scene, stage: scene.stage.slice(0, -1) });
      scene.slots = [...(scene.slots || []), newFreeSlot((scene.slots || []).length)];
    }
    return scene.stage.length - 1;
  }

  function appendNestedScene(scene, targetSceneId) {
    if (!scene || !targetSceneId) return -1;
    if (wouldCycle(targetSceneId, scene.id)) {
      toast(t('Não é possível aninhar esta cena: criaria um ciclo.'), 'err');
      return -1;
    }
    const target = findById(targetSceneId);
    if (!target) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    scene.stage = [...(scene.stage || []), { uid: genUid(), id: `scene:${target.id}`, sceneId: target.id, label: target.name, kind: 'scene' }];
    ensureFreeSlots({ ...scene, stage: scene.stage.slice(0, -1) });
    scene.slots = [...(scene.slots || []), { x: 0.08, y: 0.08, w: 0.45, h: 0.45 }];
    return scene.stage.length - 1;
  }

  function duplicateSource(scene, idx) {
    if (!scene || !scene.stage?.[idx]) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const orig = scene.stage[idx];
    const origSlot = scene.slots[idx] || newFreeSlot(scene.slots.length);
    const copyItem = { ...orig, uid: genUid() };
    const copySlot = cloneSlot({
      ...origSlot,
      x: origSlot.x + 0.04,
      y: origSlot.y + 0.04,
    });
    scene.stage.push(copyItem);
    scene.slots.push(copySlot);
    const newIdx = scene.stage.length - 1;
    selectedSlot = { sceneId: scene.id, idx: newIdx };
    onSelectChange?.(selectedSlot);
    afterSceneEdit(scene);
    return newIdx;
  }

  function pickExistingForSlot(scene, targetIdx) {
    if (!scene || targetIdx < 0 || !scene.stage?.[targetIdx]) return;
    const srcs = [...S.sources.values()].filter((s) => !s.derivedFrom);
    const nestedOpts = list().filter((sc) => sc.id !== scene.id && !wouldCycle(sc.id, scene.id));
    if (!srcs.length && !nestedOpts.length) return toast(t('Nenhuma fonte ou cena disponível para adicionar.'), 'warn');
    modal(`<div class="osc-picker">
      <h4>${t('Escolher fonte para Slot')} #${targetIdx + 1}</h4>
      ${srcs.length ? `<div class="osc-picker-sec">${t('Fontes')}</div>${srcs.map((s) => `<button class="btn osc-pick" data-src="${esc(s.id)}"><span class="osc-kind">${esc(kindLabel(s.kind))}</span><span class="osc-pick-lbl">${esc(s.label || s.id)}</span></button>`).join('')}` : ''}
      ${nestedOpts.length ? `<div class="osc-picker-sec">${t('Cenas (aninhadas)')}</div>${nestedOpts.map((sc) => `<button class="btn osc-pick osc-pick-scene" data-nscene="${esc(sc.id)}"><span class="osc-kind scene">${t('Cena')}</span><span class="osc-pick-lbl">${esc(sc.name)}</span></button>`).join('')}` : ''}
    </div>`, {
      onMount(m, close) {
        m.querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => close({ type: 'src', id: b.dataset.src })));
        m.querySelectorAll('[data-nscene]').forEach((b) => (b.onclick = () => close({ type: 'scene', id: b.dataset.nscene })));
      },
    }).then((pick) => {
      if (!pick) return;
      replaceSlotSource(scene, targetIdx, pick.type === 'scene' ? `scene:${pick.id}` : pick.id);
    });
  }

  function pickExistingSource(scene) {
    if (!scene) return;
    const inIds = new Set((scene.stage || []).map((x) => x.id));
    const srcs = [...S.sources.values()].filter((s) => !s.derivedFrom);
    const nestedOpts = list().filter((sc) => sc.id !== scene.id && !wouldCycle(sc.id, scene.id));
    if (!srcs.length && !nestedOpts.length) return toast(t('Nenhuma fonte ou cena disponível para adicionar.'), 'warn');
    const srcHtml = srcs.map((s) => {
      const dup = inIds.has(s.id);
      return `<button class="btn osc-pick" data-src="${esc(s.id)}">
        <span class="osc-kind">${esc(kindLabel(s.kind))}</span>
        <span class="osc-pick-lbl">${esc(s.label || s.id)}</span>
        ${dup ? `<span class="osc-pick-tag">${t('duplicar')}</span>` : ''}
      </button>`;
    }).join('');
    const sceneHtml = nestedOpts.map((sc) => {
      const dup = inIds.has(`scene:${sc.id}`);
      return `<button class="btn osc-pick osc-pick-scene" data-nscene="${esc(sc.id)}">
        <span class="osc-kind scene">${t('Cena')}</span>
        <span class="osc-pick-lbl">${esc(sc.name)}</span>
        ${dup ? `<span class="osc-pick-tag">${t('duplicar')}</span>` : ''}
      </button>`;
    }).join('');
    modal(`<div class="osc-picker">
      <h4>${t('Adicionar fonte ou cena')}</h4>
      <p class="hint">${t('Escolha uma fonte (mesmo repetida) ou uma cena aninhada para')} "${esc(scene.name)}".</p>
      ${srcs.length ? `<div class="osc-picker-sec">${t('Fontes')}</div>${srcHtml}` : ''}
      ${nestedOpts.length ? `<div class="osc-picker-sec">${t('Cenas (aninhadas)')}</div>${sceneHtml}` : ''}
    </div>`, {
      onMount(m, close) {
        m.querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => close({ type: 'src', id: b.dataset.src })));
        m.querySelectorAll('[data-nscene]').forEach((b) => (b.onclick = () => close({ type: 'scene', id: b.dataset.nscene })));
      },
    }).then((pick) => {
      if (!pick) return;
      const newIdx = pick.type === 'scene' ? appendNestedScene(scene, pick.id) : appendSource(scene, pick.id);
      if (newIdx >= 0) {
        selectedSlot = { sceneId: scene.id, idx: newIdx };
        onSelectChange?.(selectedSlot);
        afterSceneEdit(scene);
      }
    });
  }

  function addSource(scene) {
    if (!scene) return;
    const hasExisting = [...S.sources.values()].some((s) => !s.derivedFrom)
      || list().some((sc) => sc.id !== scene.id && !wouldCycle(sc.id, scene.id));
    modal(`<div class="osc-choice">
      <h4>${t('Adicionar em')} "${esc(scene.name)}"</h4>
      <p class="hint">${t('Deseja reutilizar uma fonte já cadastrada ou cadastrar uma nova fonte no painel Fontes?')}</p>
      <div class="osc-choice-list">
        <button type="button" class="btn osc-choice-btn" data-add-mode="existing" ${hasExisting ? '' : 'disabled'}>
          <span class="osc-choice-ico existing" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
          </span>
          <span class="osc-choice-txt">
            <strong>${t('Usar fonte já cadastrada')}</strong>
            <small>${t('Reutilizar ou duplicar câmera, tela, mídia ou cena aninhada')}</small>
          </span>
        </button>
        <button type="button" class="btn osc-choice-btn primary-opt" data-add-mode="new">
          <span class="osc-choice-ico new" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
          </span>
          <span class="osc-choice-txt">
            <strong>${t('Usar uma fonte nova')}</strong>
            <small>${t('Abrir o painel Fontes (câmera, celular, tela, NDI, mídia, browser...)')}</small>
          </span>
        </button>
      </div>
    </div>`, {
      onMount(m, close) {
        m.querySelectorAll('[data-add-mode]').forEach((b) => (b.onclick = () => close(b.dataset.addMode)));
      },
    }).then((mode) => {
      if (mode === 'existing') pickExistingSource(scene);
      else if (mode === 'new') {
        if (openAddSourcePanel) openAddSourcePanel(scene);
        else {
          const sw = getSwitcher?.();
          if (sw?.setDockMode) sw.setDockMode('cams');
          $('#add-cam-tile')?.click();
        }
      }
    });
  }

  function removeSourceAt(scene, idx) {
    if (!scene || idx < 0 || idx >= (scene.stage || []).length) return;
    const removed = scene.stage[idx];
    scene.stage.splice(idx, 1);
    if (Array.isArray(scene.slots) && idx < scene.slots.length) {
      scene.slots.splice(idx, 1);
    }
    if (Array.isArray(scene.slots) && scene.slots.length > scene.stage.length) {
      scene.slots.length = scene.stage.length;
    }
    if (scene.solo === removed?.id) scene.solo = null;
    if (selectedSlot.sceneId === scene.id) {
      if (selectedSlot.idx === idx) selectedSlot = { sceneId: scene.id, idx: -1 };
      else if (selectedSlot.idx > idx) selectedSlot.idx--;
      onSelectChange?.(selectedSlot);
    }
    activeEditor?.removeByUid?.(scene.id, removed?.uid, idx);
    afterSceneEdit(scene);
  }

  function toggleSource(scene, id, idx = -1) {
    if (!scene) return;
    if (idx >= 0 && idx < (scene.stage || []).length) {
      removeSourceAt(scene, idx);
      return;
    }
    const found = (scene.stage || []).findIndex((x) => x.id === id);
    if (found >= 0) removeSourceAt(scene, found);
    else {
      const newIdx = appendSource(scene, id);
      if (newIdx >= 0) afterSceneEdit(scene);
    }
  }

  function setItemShape(scene, idx, shape) {
    if (!scene || !scene.stage?.[idx]) return;
    pushUndo(scene);
    ensureFreeForDirectEdit(scene, currentViewFor(scene));
    ensureFreeSlots(scene);
    applyShapeToSlot(scene.slots[idx], shape, { allowOverflow: true });
    afterSceneEdit(scene);
  }

  function toggleItemShadow(scene, idx) {
    if (!scene || !scene.stage?.[idx]) return;
    pushUndo(scene);
    const cur = scene.stage[idx].shadow !== false;
    scene.stage[idx].shadow = !cur;
    saveStudio();
    if (scene.id === S.programSceneId && S.take === null) {
      const payload = scenePayload(scene);
      comp.setNoShadowIds?.(payload.noShadowIds);
      if (payload.freeScene) {
        comp.setSceneFree(payload.sceneSlots, payload.sceneIds, { kind: 'cut', ms: 0, keys: payload.sceneKeys });
      }
    }
    if (scene.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      getSwitcher?.()?.refreshScenePreview?.(scenePayload(scene));
    }
    const tv = thumbViews.get(scene.id);
    if (tv) tv.sig = '';
    render();
    onChange?.();
    toast?.(scene.stage[idx].shadow ? `${itemLabel(scene.stage[idx])}: sombra ligada` : `${itemLabel(scene.stage[idx])}: sombra desligada`, 'info');
  }

  function toggleItemLocked(scene, idx) {
    if (!scene || !scene.stage?.[idx]) return;
    scene.stage[idx].locked = !scene.stage[idx].locked;
    saveStudio();
    render();
    onSelectChange?.(selectedSlot);
    onChange?.();
    toast?.(scene.stage[idx].locked ? `${itemLabel(scene.stage[idx])} travada` : `${itemLabel(scene.stage[idx])} destravada`, 'info');
  }

  function moveScene(sc, dir) {
    const arr = list();
    const i = arr.indexOf(sc);
    const j = i + (dir >= 0 ? 1 : -1);
    if (i < 0 || j < 0 || j >= arr.length) return false;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    saveStudio();
    render();
    onChange?.();
    return true;
  }

  async function clearSceneSources(sc) {
    if (!sc || !(sc.stage || []).length) return false;
    if (!(await confirmDialog(`${t('Remover todas as fontes da cena')} "${sc.name}"?`, { ok: t('Limpar'), danger: true }))) return false;
    pushUndo(sc);
    sc.stage = [];
    sc.slots = [];
    sc.solo = null;
    if (selectedSlot.sceneId === sc.id) {
      selectedSlot = { ...selectedSlot, idx: -1 };
      onSelectChange?.(selectedSlot);
    }
    afterSceneEdit(sc);
    toast?.(`${t('Fontes limpas em')} "${sc.name}"`, 'ok');
    return true;
  }

  function moveSourceExtreme(scene, idx, toTop = true) {
    if (!scene || !Array.isArray(scene.stage) || idx < 0 || idx >= scene.stage.length) return false;
    const dest = toTop ? scene.stage.length - 1 : 0;
    if (idx === dest) return false;
    pushUndo(scene);
    return reorderSource(scene, idx, dest);
  }

  function transformItem(scene, idx, op) {
    if (!scene || idx < 0 || !scene.stage?.[idx]) return false;
    const item = scene.stage[idx];
    if (op === 'copy') {
      ensureFreeForDirectEdit(scene, currentViewFor(scene));
      copiedTransform = cloneSlot(scene.slots[idx] || { x: 0, y: 0, w: 1, h: 1 });
      toast?.(t('Transformação copiada.'), 'ok');
      return true;
    }
    if (item.locked && op !== 'unlock') {
      toast?.(t('Fonte travada pelo cadeado. Destrave para transformar.'), 'warn');
      return false;
    }
    if (op === 'paste' && !copiedTransform) {
      toast?.(t('Nenhuma transformação copiada.'), 'warn');
      return false;
    }
    pushUndo(scene);
    ensureFreeForDirectEdit(scene, currentViewFor(scene));
    ensureFreeSlots(scene);
    const cur = cloneSlot(scene.slots[idx] || { x: 0, y: 0, w: 1, h: 1 });
    let next = { ...cur };
    switch (op) {
      case 'fit':
      case 'fill':
      case 'reset':
        next = { x: 0, y: 0, w: 1, h: 1 };
        break;
      case 'center':
        next = { ...cur, x: (1 - cur.w) / 2, y: (1 - cur.h) / 2 };
        break;
      case 'centerH':
        next = { ...cur, x: (1 - cur.w) / 2 };
        break;
      case 'centerV':
        next = { ...cur, y: (1 - cur.h) / 2 };
        break;
      case 'clearCrop':
        delete next.crop;
        break;
      case 'paste':
        next = cloneSlot(copiedTransform);
        break;
      default:
        return false;
    }
    updateSlotLive(scene, idx, next, { commit: true, target: selectedSlot.target });
    onSelectChange?.(selectedSlot);
    return true;
  }

  function sourceMenuItems(sc, idx) {
    const item = sc?.stage?.[idx];
    if (!sc || !item) return [];
    const n = sc.stage.length;
    const vis = !item.hidden;
    const locked = !!item.locked;
    const hasUndo = (undoStacks.get(sc.id) || []).length > 0;
    return [
      { label: vis ? t('Ocultar nesta cena') : t('Mostrar nesta cena'), run: () => toggleItemHidden(sc, idx) },
      { label: locked ? t('Destravar fonte') : t('Travar fonte (cadeado)'), run: () => toggleItemLocked(sc, idx) },
      { label: item.shadow === false ? t('Ativar sombra nesta fonte') : t('Desativar sombra nesta fonte'), run: () => toggleItemShadow(sc, idx) },
      {
        label: t('Formato'),
        submenu: [
          { label: (sc.slots?.[idx]?.shape ? '  ' : '✓ ') + t('Retângulo'), run: () => setItemShape(sc, idx, 'rect') },
          { label: (sc.slots?.[idx]?.shape === 'circle' ? '✓ ' : '  ') + t('Circular'), run: () => setItemShape(sc, idx, 'circle') },
          { label: (sc.slots?.[idx]?.shape === 'oval' ? '✓ ' : '  ') + t('Oval'), run: () => setItemShape(sc, idx, 'oval') },
        ],
      },
      { sep: true },
      {
        label: t('Transformar'),
        submenu: [
          { label: t('Ajustar à tela'), disabled: locked, run: () => transformItem(sc, idx, 'fit') },
          { label: t('Preencher tela (100%)'), disabled: locked, run: () => transformItem(sc, idx, 'fill') },
          { label: t('Centralizar na tela'), disabled: locked, run: () => transformItem(sc, idx, 'center') },
          { label: t('Centralizar horizontal'), disabled: locked, run: () => transformItem(sc, idx, 'centerH') },
          { label: t('Centralizar vertical'), disabled: locked, run: () => transformItem(sc, idx, 'centerV') },
          { label: t('Limpar corte (Alt)'), disabled: locked, run: () => transformItem(sc, idx, 'clearCrop') },
          { label: t('Redefinir transformação'), disabled: locked, run: () => transformItem(sc, idx, 'reset') },
          { sep: true },
          { label: t('Copiar transformação'), run: () => transformItem(sc, idx, 'copy') },
          { label: t('Colar transformação'), disabled: locked || !copiedTransform, run: () => transformItem(sc, idx, 'paste') },
        ],
      },
      {
        label: t('Ordem'),
        submenu: [
          { label: t('Trazer para o topo'), disabled: idx >= n - 1, run: () => moveSourceExtreme(sc, idx, true) },
          { label: t('Trazer para frente'), disabled: idx >= n - 1, run: () => { pushUndo(sc); moveSource(sc, idx, 1); } },
          { label: t('Enviar para trás'), disabled: idx <= 0, run: () => { pushUndo(sc); moveSource(sc, idx, -1); } },
          { label: t('Enviar para o fundo'), disabled: idx <= 0, run: () => moveSourceExtreme(sc, idx, false) },
        ],
      },
      { sep: true },
      { label: t('Tela cheia (alternar)'), kbd: '2× clique', disabled: locked, run: () => toggleFullscreenItem(sc, idx, currentViewFor(sc)) },
      { label: t('Desfazer alteração'), kbd: 'Ctrl+Z', disabled: !hasUndo, run: () => undoScene(sc) },
      { label: t('Duplicar na cena'), run: () => { pushUndo(sc); duplicateSource(sc, idx); } },
      { label: t('Remover da cena'), danger: true, run: () => { pushUndo(sc); removeSourceAt(sc, idx); } },
      ...(item.uid && controls ? [{ sep: true }, { label: t('MIDI / Atalho (olho)'), submenu: learnSubmenuItems(`pscene.layer.eye.${sc.id}.${item.uid}`) }] : []),
    ];
  }

  function openSceneContextMenu(e, sc) {
    if (!sc) return;
    const arr = list();
    const i = arr.indexOf(sc);
    const hasUndo = (undoStacks.get(sc.id) || []).length > 0;
    const banners = S.banners || [];
    const gcSubmenu = [
      { label: sceneBannerMode(sc) === 'keep' ? `✓ ${t('Manter GC atual')}` : t('Manter GC atual'), run: () => setSceneBanner(sc, 'keep') },
      { label: sceneBannerMode(sc) === 'clear' ? `✓ ${t('Tirar GC ao entrar')}` : t('Tirar GC ao entrar'), run: () => setSceneBanner(sc, 'clear') },
      ...(banners.length ? [{ sep: true }, ...banners.map((bn) => {
        const linked = sceneBannerMode(sc) === 'set' && sc.banner === bn.id;
        return { label: `${linked ? '✓ ' : ''}${bn.title}`, run: () => setSceneBanner(sc, 'set', bn.id) };
      })] : []),
    ];
    const transSubmenu = SCENE_TRANS_OPTS.map((opt) => {
      const same = (!opt.val && !sc.trans) || (!!opt.val && !!sc.trans && sc.trans.kind === opt.val.kind && Number(sc.trans.ms || 0) === Number(opt.val.ms || 0));
      return { label: `${same ? '✓ ' : ''}${t(opt.label)}`, run: () => setSceneTrans(sc, opt.val) };
    });
    showCtxMenu(e.clientX, e.clientY, [
      { label: t('Enviar para Prévia'), run: () => applyScene(sc, { preview: true }) },
      { label: t('Cortar agora (PGM)'), kbd: 'Espaço', run: () => cutScene(sc) },
      { label: t('Dissolver para o ar (AUTO)'), kbd: 'T', run: () => autoScene(sc) },
      ...(openProjector ? [{ label: t('Projetar esta cena…'), run: () => openProjector('scene:' + sc.id) }] : []),
      { label: t('Transição da cena'), submenu: transSubmenu },
      { label: sc.muted ? t('Desmutar áudio desta cena') : t('Mutar áudio desta cena'), run: () => toggleSceneMute(sc) },
      { sep: true },
      { label: t('GC da cena'), submenu: gcSubmenu },
      { label: t('Adicionar fonte ou cena…'), run: () => addSource(sc) },
      { label: t('Fundo da cena…'), run: () => openSceneBgPicker(sc) },
      { label: t('Construtor de layout…'), run: () => editComposition(sc) },
      { sep: true },
      { label: t('Mover para cima / esquerda'), disabled: i <= 0, run: () => moveScene(sc, -1) },
      { label: t('Mover para baixo / direita'), disabled: i < 0 || i >= arr.length - 1, run: () => moveScene(sc, 1) },
      { label: t('Desfazer alteração'), kbd: 'Ctrl+Z', disabled: !hasUndo, run: () => undoScene(sc) },
      { label: t('Renomear…'), run: () => rename(sc) },
      { label: t('Duplicar cena'), run: () => duplicate(sc) },
      { label: t('Limpar fontes da cena'), disabled: !(sc.stage || []).length, run: () => clearSceneSources(sc) },
      ...(controls ? [{ sep: true }, { label: t('MIDI / Atalho (cortar)'), submenu: learnSubmenuItems(`pscene.cut.${sc.id}`) }, { label: t('MIDI / Atalho (mudo)'), submenu: learnSubmenuItems(`pscene.mute.${sc.id}`) }] : []),
      { sep: true },
      { label: t('Apagar cena'), danger: true, disabled: !!sc.isStage, run: () => remove(sc) },
    ]);
  }

  function openSourceContextMenu(e, sc, idx) {
    const items = sourceMenuItems(sc, idx);
    if (items.length) showCtxMenu(e.clientX, e.clientY, items);
  }

  function openMonitorContextMenu(e, { scene, idx } = {}) {
    const sc = scene || selectedScene();
    if (!sc) return;
    if (idx >= 0 && sc.stage?.[idx]) {
      openSourceContextMenu(e, sc, idx);
      return;
    }
    const hasUndo = (undoStacks.get(sc.id) || []).length > 0;
    showCtxMenu(e.clientX, e.clientY, [
      { label: t('Adicionar fonte ou cena…'), run: () => addSource(sc) },
      { label: t('Fundo da cena…'), run: () => openSceneBgPicker(sc) },
      { label: t('Construtor de layout…'), run: () => editComposition(sc) },
      { sep: true },
      { label: t('Desfazer alteração'), kbd: 'Ctrl+Z', disabled: !hasUndo, run: () => undoScene(sc) },
    ]);
  }

  function toggleItemHidden(scene, idx) {
    if (!scene || !scene.stage?.[idx]) return;
    scene.stage[idx].hidden = !scene.stage[idx].hidden;
    afterSceneEdit(scene);
  }

  function replaceSlotSource(scene, idx, srcOrSceneId) {
    if (!scene || !srcOrSceneId) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const isScene = String(srcOrSceneId).startsWith('scene:');
    let newItem = null;
    if (isScene) {
      const tid = String(srcOrSceneId).slice(6);
      if (wouldCycle(tid, scene.id)) {
        toast(t('Não é possível aninhar esta cena: criaria um ciclo.'), 'err');
        return -1;
      }
      const target = findById(tid);
      if (!target) return -1;
      newItem = { uid: genUid(), id: `scene:${tid}`, sceneId: tid, label: target.name, kind: 'scene', hidden: false };
    } else {
      const s = S.sources.get(srcOrSceneId);
      if (!s) return -1;
      newItem = { uid: genUid(), id: s.id, label: s.label || '', kind: s.kind || '', hidden: false };
    }
    if (idx >= 0 && idx < scene.stage.length) {
      scene.stage[idx] = newItem;
      if (scene.layout === 'free' && scene.slots?.[idx]?.crop) delete scene.slots[idx].crop;
      selectedSlot = { sceneId: scene.id, idx };
      onSelectChange?.(selectedSlot);
      afterSceneEdit(scene);
      return idx;
    }
    return -1;
  }

  function placeSourceAtPoint(scene, srcOrSceneId, nx = 0.5, ny = 0.5) {
    if (!scene || !srcOrSceneId) return -1;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    const isScene = String(srcOrSceneId).startsWith('scene:');
    let newItem = null;
    if (isScene) {
      const tid = String(srcOrSceneId).slice(6);
      if (wouldCycle(tid, scene.id)) {
        toast(t('Não é possível aninhar esta cena: criaria um ciclo.'), 'err');
        return -1;
      }
      const target = findById(tid);
      if (!target) return -1;
      newItem = { uid: genUid(), id: `scene:${tid}`, sceneId: tid, label: target.name, kind: 'scene', hidden: false };
    } else {
      const s = S.sources.get(srcOrSceneId);
      if (!s) return -1;
      newItem = { uid: genUid(), id: s.id, label: s.label || '', kind: s.kind || '', hidden: false };
    }
    const w = 0.36;
    const h = 0.36;
    const x = clamp01(nx - w / 2, 0, 1 - w);
    const y = clamp01(ny - h / 2, 0, 1 - h);
    scene.stage.push(newItem);
    scene.slots.push({ x, y, w, h });
    const newIdx = scene.stage.length - 1;
    selectedSlot = { sceneId: scene.id, idx: newIdx };
    onSelectChange?.(selectedSlot);
    afterSceneEdit(scene);
    return newIdx;
  }

  function swapSlotPositions(scene, idxA, idxB) {
    if (!scene || idxA === idxB || !scene.stage?.[idxA] || !scene.stage?.[idxB]) return;
    ensureUids(scene);
    if (scene.layout !== 'free') {
      scene.slots = snapshotSlotsFromView(scene, currentViewFor(scene));
      scene.layout = 'free';
    }
    ensureFreeSlots(scene);
    [scene.slots[idxA], scene.slots[idxB]] = [scene.slots[idxB], scene.slots[idxA]];
    afterSceneEdit(scene, { animate: true });
  }

  function reorderSource(scene, fromIdx, toIdx) {
    if (!scene || fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    const n = (scene.stage || []).length;
    if (fromIdx >= n || toIdx >= n) return;
    ensureUids(scene);
    const move = (arr) => { const [x] = arr.splice(fromIdx, 1); arr.splice(toIdx, 0, x); };
    move(scene.stage);
    if (scene.layout === 'free') {
      ensureFreeSlots(scene);
      move(scene.slots);
    }
    if (selectedSlot.sceneId === scene.id) {
      selectedSlot.idx = toIdx;
      onSelectChange?.(selectedSlot);
    }
    afterSceneEdit(scene);
  }

  function moveSource(scene, idx, dir) {
    if (!scene) return;
    const j = idx + dir;
    if (j < 0 || j >= (scene.stage || []).length) return;
    ensureUids(scene);
    const st = scene.stage;
    [st[idx], st[j]] = [st[j], st[idx]];
    if (scene.layout === 'free') {
      ensureFreeSlots(scene);
      const sl = scene.slots;
      [sl[idx], sl[j]] = [sl[j], sl[idx]];
    }
    if (selectedSlot.sceneId === scene.id) {
      if (selectedSlot.idx === idx) selectedSlot.idx = j;
      else if (selectedSlot.idx === j) selectedSlot.idx = idx;
      onSelectChange?.(selectedSlot);
    }
    afterSceneEdit(scene);
  }

  // No modo Cena, Fontes lista EXCLUSIVAMENTE as fontes cadastradas nesta cena (como no OBS).
  // Olho = mostrar/ocultar (mantém na lista); ⧉ = duplicar; ▲▼ ou arrastar = ordem; ✕ = remover da cena.
  function sourcesHtml(scene) {
    ensureUids(scene);
    const stage = (scene?.stage || []).map((item, i) => ({ ...item, i }));
    const idCounts = new Map();
    for (const x of stage) idCounts.set(x.id, (idCounts.get(x.id) || 0) + 1);
    const n = stage.length;
    if (!stage.length) {
      return `<div class="osc-empty">
        <span>${t('Nenhuma fonte nesta cena.')}</span>
        <button type="button" class="btn sm primary osc-empty-add" data-act="addsrc">+ ${t('Adicionar fonte ou cena')}</button>
      </div>`;
    }
    const row = (item, stageIdx) => {
      const nested = isSceneRef(item);
      const empty = isEmptySlot(item);
      const vis = !item.hidden;
      const locked = !!item.locked;
      const hasShadow = item.shadow !== false;
      const lbl = empty ? `${t('Slot vazio')} #${stageIdx + 1}` : itemLabel(item);
      const isSel = selectedSlot.sceneId === scene?.id && selectedSlot.idx === stageIdx;
      const offline = isItemOffline(item);
      const dupBadge = !empty && idCounts.get(item.id) > 1 ? `<span class="osc-dup-num">#${stageIdx + 1}</span>` : '';
      const offBadge = offline ? `<span class="sw-src-off" title="${t('Fonte offline ou desligada')}">⚠</span>` : '';
      return `
      <div class="osc-src ${vis ? 'on' : 'hidden-src'} ${locked ? 'locked' : ''} ${nested ? 'nested' : ''} ${empty ? 'empty-slot' : ''} ${offline ? 'is-offline' : ''} ${isSel ? 'sel' : ''}" draggable="${locked ? 'false' : 'true'}" data-src="${esc(item.id)}" data-idx="${stageIdx}">
        <button class="osc-eye ${vis ? '' : 'off'}" data-act="eye" title="${vis ? t('Ocultar nesta cena') : t('Mostrar nesta cena')}" aria-label="${vis ? t('Ocultar nesta cena') : t('Mostrar nesta cena')}">${vis ? ICO_EYE_ON : ICO_EYE_OFF}</button>
        ${item.uid ? bindBadgeHtml(`pscene.layer.eye.${scene.id}.${item.uid}`, { cls: 'sw-bind-src', compact: true }) : ''}
        <button class="osc-eye osc-lock ${locked ? 'on' : ''}" data-act="lock" title="${locked ? t('Destravar fonte') : t('Travar fonte (cadeado)')}" aria-label="${locked ? t('Destravar fonte') : t('Travar fonte')}">${locked ? ICO_LOCK_CLOSED : ICO_LOCK_OPEN}</button>
        ${empty ? '' : `<button class="osc-eye osc-shadow ${hasShadow ? 'on' : 'off'}" data-act="shadow" title="${hasShadow ? t('Desativar sombra nesta fonte') : t('Ativar sombra nesta fonte')}" aria-label="${hasShadow ? t('Desativar sombra nesta fonte') : t('Ativar sombra nesta fonte')}"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M9 16v3a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-3" ${hasShadow ? 'fill="currentColor" fill-opacity="0.32"' : 'stroke-dasharray="2 2"'}/></svg></button>`}
        <span class="osc-src-name" title="${esc(lbl)}${offline ? ' — ' + t('Fonte offline ou desligada') : ''}">${offBadge}${esc(lbl)}${dupBadge}</span>
        <span class="osc-src-kind ${nested ? 'scene' : ''}">${esc(empty ? t('Slot') : nested ? t('Cena') : kindLabel(item.kind))}</span>
        <span class="osc-src-actions">
          <button data-act="dupsrc" title="${t('Duplicar na cena')}" aria-label="${t('Duplicar na cena')}">${ICO_DUP_SM}</button>
          <button data-act="up" ${stageIdx >= n - 1 ? 'disabled' : ''} title="${t('Para frente (por cima)')}">▲</button>
          <button data-act="down" ${stageIdx <= 0 ? 'disabled' : ''} title="${t('Para trás (por baixo)')}">▼</button>
          <button data-act="remsrc" class="danger" title="${t('Remover da cena')}" aria-label="${t('Remover da cena')}">${ICO_REM_SM}</button>
        </span>
      </div>`;
    };
    return stage.slice().reverse().map((x) => row(x, x.i)).join('');
  }

  function render() {
    const box = $('#panel-scenes');
    if (!box) return;
    const arr = list();
    const active = S.programSceneId;
    const pvw = S.previewSceneId;
    const sel = selectedScene();
    const sw = getSwitcher?.();
    const swOn = !!S.switcher;
    const ready = swOn && (sw?.canTake ? sw.canTake() : (S.take !== null || pvw !== active));

    const pgmLabel = S.take
      ? (S.sources.get(S.take)?.label || t('Fonte'))
      : nameOf(active);
    const pvwLabel = swOn && S.pvwMode === 'source' && S.pvw
      ? (S.sources.get(S.pvw)?.label || t('Fonte'))
      : nameOf(pvw);

    const scenesHtml = arr.map((sc, i) => {
      const isPgm = sc.id === active && (!swOn || S.take === null);
      const isPvw = sc.id === pvw && (!swOn || S.pvwMode === 'scene');
      const badges = [
        isPgm ? '<span class="osc-badge pgm">PGM</span>' : '',
        isPvw && !isPgm ? '<span class="osc-badge pvw">PVW</span>' : '',
      ].join('');
      const meta = sc.isStage
        ? `${t('Palco')} · ${layoutLabel(sc.layout)}`
        : sc.layout === 'free'
          ? `${sc.stage?.length || 0} ${t('camadas')}`
          : layoutLabel(sc.layout);
      return `
      <div class="osc-scene ${sc.isStage ? 'is-stage' : ''} ${isPgm ? 'on' : ''} ${isPvw ? 'pvw' : ''}" data-i="${i}" data-id="${esc(sc.id)}" title="${sc.isStage ? t('Cena Palco (sincronizada com o modo Estúdio) · clique = prévia · duplo clique = no ar') : t('Clique = prévia · duplo clique = no ar')}">
        <span class="osc-dot" aria-hidden="true"></span>
        <span class="osc-name">${esc(sc.name)}</span>
        ${badges || `<span class="osc-meta">${esc(meta)}</span>`}
      </div>`;
    }).join('');

    const headHtml = swOn ? `
      <div class="osc-trans">
        <button class="btn danger osc-cut-btn" data-act="cut" ${ready ? '' : 'disabled'} title="${t('Corte seco: a prévia entra no ar na hora (Espaço)')}">CORTE<small>Espaço</small></button>
        <button class="btn primary osc-auto-btn" data-act="auto" ${ready ? '' : 'disabled'} title="${t('Dissolve suave da prévia para o programa (T)')}">AUTO<small>T</small></button>
      </div>` : `
      <button class="btn primary osc-enable-sw" data-act="enable-sw" title="${t('Ativar monitores PRÉVIA + PROGRAMA lado a lado (como no OBS Studio Mode)')}">${t('Ativar modo PGM (Prévia + Corte)')}</button>`;

    box.innerHTML = `
      <div class="osc-shell">
        <div class="osc-top">
          ${headHtml}
          <div class="osc-mon">
            <span class="osc-mon-item pgm"><b>PGM</b><span title="${esc(pgmLabel)}">${esc(pgmLabel)}</span></span>
            <span class="osc-mon-item pvw"><b>${swOn ? 'PVW' : t('Edit.')}</b><span title="${esc(pvwLabel)}">${esc(pvwLabel)}</span></span>
          </div>
        </div>
        <div class="osc-cols">
          <div class="osc-col">
            <div class="osc-col-head">
              <b>${t('Cenas')}</b>
              <div class="osc-scene-tools">
                <button data-act="new" class="osc-add-btn" title="${t('Nova cena')}" aria-label="${t('Nova cena')}">+</button>
                <button data-act="bg" title="${t('Fundo da cena (imagem ou cor)')}" aria-label="${t('Fundo da cena')}">${ICO_BG}</button>
                <button data-act="layout" title="${t('Compor camadas (posição livre)')}" aria-label="${t('Compor camadas')}">${ICO_LAYOUT}</button>
                <button data-act="rename" title="${t('Renomear cena')}" aria-label="${t('Renomear cena')}">${ICO_EDIT}</button>
                <button data-act="dup" title="${t('Duplicar cena')}" aria-label="${t('Duplicar cena')}">${ICO_DUP}</button>
                <button data-act="del" class="danger" title="${t('Apagar cena')}" aria-label="${t('Apagar cena')}">${ICO_DEL}</button>
              </div>
            </div>
            <div class="osc-list">${scenesHtml}</div>
          </div>
          <div class="osc-col">
            <div class="osc-col-head">
              <b>${t('Fontes')}${sel ? ` · <span class="osc-col-sub">${esc(sel.name)}</span>` : ''}</b>
              <div class="osc-scene-tools">
                <button type="button" class="sw-undo-btn" data-act="sc-undo" ${sel && (undoStacks.get(sel.id) || []).length ? '' : 'disabled'} title="${t('Desfazer alteração na cena (Ctrl+Z)')}" aria-label="${t('Desfazer')}">↶</button>
                <button class="osc-add-btn" data-act="addsrc" title="${t('Adicionar fonte ou cena aninhada')}" aria-label="${t('Adicionar fonte ou cena aninhada')}">+</button>
              </div>
            </div>
            <div class="osc-list">${sourcesHtml(sel)}</div>
          </div>
        </div>
        <p class="hint osc-hint">${t('Arraste na tela p/ mover/redimensionar · + adiciona fonte ou cena · ⧉ duplica · olho mostra/oculta')}</p>
      </div>`;
    bind(box);
    renderDock();
  }

  function ensureThumb(sc) {
    let entry = thumbViews.get(sc.id);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = 288;
      canvas.height = 162;
      const view = new PreviewView(comp, canvas, { width: 288, height: 162, fps: 5 });
      entry = { canvas, view, sig: '' };
      thumbViews.set(sc.id, entry);
    }
    const payload = scenePayload(sc);
    const sig = JSON.stringify({
      l: payload.layout,
      f: payload.freeScene,
      st: payload.stage,
      ids: payload.sceneIds,
      sl: payload.sceneSlots.map((s) => [+s.x.toFixed(3), +s.y.toFixed(3), +s.w.toFixed(3), +s.h.toFixed(3), s.shape || null, s.crop ? [s.crop.l, s.crop.r, s.crop.t, s.crop.b] : null]),
      k: payload.sceneKeys,
      so: payload.solo,
      bg: payload.sceneBg || null,
      noSh: payload.noShadowIds || [],
    });
    if (sig !== entry.sig) {
      entry.sig = sig;
      entry.view.set({
        take: null,
        stage: payload.stage,
        layout: payload.layout,
        solo: payload.solo,
        freeScene: payload.freeScene,
        sceneSlots: payload.sceneSlots,
        sceneIds: payload.sceneIds,
        sceneKeys: payload.sceneKeys,
        sceneBg: payload.sceneBg,
        noShadowIds: payload.noShadowIds,
      });
    }
    return entry;
  }

  function pruneThumbs() {
    const valid = new Set(list().map((s) => s.id));
    for (const id of thumbViews.keys()) {
      if (!valid.has(id)) thumbViews.delete(id);
    }
  }

  function renderDock() {
    const dock = $('#sw-obs-dock');
    if (!dock) return;
    if (!S.switcher) {
      dock.hidden = true;
      return;
    }
    syncStageSceneFromStudio();
    pruneThumbs();
    const arr = list();
    const active = S.programSceneId;
    const pvw = S.previewSceneId;
    const sel = selectedScene();
    const swOn = !!S.switcher;

    const cardsHtml = arr.map((sc, i) => {
      const isPgm = sc.id === active && (!swOn || S.take === null);
      const isPvw = sc.id === pvw && (!swOn || S.pvwMode === 'scene');
      const hasNested = (sc.stage || []).some((x) => isSceneRef(x));
      const transLbl = sceneTransShort(sc);
      const offCount = sceneOfflineCount(sc);
      const meta = (sc.isStage
        ? `${t('Estúdio')} · ${layoutLabel(sc.layout)}`
        : sc.layout === 'free'
          ? `${sc.stage?.length || 0} ${t('camadas')}${hasNested ? ' · ' + t('aninhada') : ''}`
          : layoutLabel(sc.layout)) + (transLbl ? ` · ${transLbl}` : '');
      const badge = isPgm
        ? '<span class="sw-sc-badge pgm">NO AR</span>'
        : isPvw
          ? '<span class="sw-sc-badge pvw">PRÉVIA</span>'
          : sc.isStage
            ? '<span class="sw-sc-badge stage">PALCO</span>'
            : '';
      const dirtyTag = previewDirtySceneId === sc.id ? `<span class="sw-sc-dirty-tag" title="${t('Prévia editada em relação ao ar — corte ou dissolva para aplicar')}">${t('EDITADA')}</span>` : '';
      const offBadge = offCount > 0 ? `<span class="sw-sc-off" title="${offCount} ${t('fonte(s) offline ou desligada(s)')}">⚠ ${offCount}</span>` : '';
      const bm = sceneBannerMode(sc);
      const linkedBn = bm === 'set' ? (S.banners || []).find((b) => b.id === sc.banner) : null;
      const gcChip = linkedBn
        ? `<span class="sw-sc-gc-chip" title="${esc(t('GC vinculado'))}: ${esc(linkedBn.title)}"><i style="background:${esc(linkedBn.color || S.brand.color || '#7c5cff')}"></i><span>${esc(linkedBn.title)}</span></span>`
        : bm === 'clear'
          ? `<span class="sw-sc-gc-chip is-clear" title="${esc(t('Tirar GC ao entrar'))}">${t('GC OFF')}</span>`
          : '';
      return `
        <div class="sw-sc-card osc-scene ${sc.isStage ? 'is-stage' : ''} ${isPgm ? 'on' : ''} ${isPvw ? 'pvw' : ''} ${sc.muted ? 'is-muted' : ''} ${previewDirtySceneId === sc.id ? 'dirty' : ''}" draggable="true" data-i="${i}" data-id="${esc(sc.id)}" title="${sc.isStage ? t('Cena Palco (espelho do Estúdio) · clique = Prévia · duplo clique = no ar · arraste para reordenar · botão direito = menu') : t('Clique = Prévia · duplo clique = no ar · arraste para reordenar · botão direito = menu')}">
          <div class="sw-sc-cv-wrap" data-thumb-id="${esc(sc.id)}">${badge}${dirtyTag}${offBadge}${gcChip}${bindBadgeHtml(`pscene.cut.${sc.id}`, { cls: 'sw-bind-sc' })}</div>
          <div class="sw-sc-cap">
            <div class="sw-sc-info">
              <span class="sw-sc-nm">${esc(sc.name)}</span>
              <span class="sw-sc-meta">${esc(meta)}</span>
            </div>
            <div class="sw-sc-aud">
              <div class="sw-sc-vu" aria-hidden="true"><i data-sc-vu="${esc(sc.id)}"></i></div>
              ${bindBadgeHtml(`pscene.mute.${sc.id}`, { cls: 'sw-bind-sm', compact: true })}
              <button type="button" class="sw-sc-mute ${sc.muted ? 'muted' : ''}" data-act="sc-mute" data-sc-id="${esc(sc.id)}" title="${sc.muted ? t('Desmutar áudio desta cena') : t('Mutar áudio desta cena')}" aria-label="${sc.muted ? t('Desmutar áudio desta cena') : t('Mutar áudio desta cena')}">${sc.muted ? ICO_VOL_OFF : ICO_VOL_ON}</button>
            </div>
          </div>
        </div>`;
    }).join('');

    dock.classList.toggle('is-learn', learnMode);
    dock.innerHTML = `
      ${learnBarHtml()}
      <div class="sw-obs-rz-row" id="rz-obs-h" role="separator" aria-orientation="horizontal" tabindex="0" title="${t('Arraste para ajustar a altura dos painéis (duplo clique restaura)')}" aria-label="${t('Ajustar altura dos painéis de cenas')}"></div>
      <div class="sw-obs-pane sw-obs-scenes">
        <div class="sw-obs-head">
          <div class="sw-obs-title"><b>${t('Cenas')}</b><span class="sw-obs-cnt">${arr.length}</span></div>
          <div class="osc-scene-tools">
            <button data-act="new" class="osc-add-btn" title="${t('Nova cena')}" aria-label="${t('Nova cena')}">+</button>
            <button data-act="bg" title="${t('Fundo da cena (imagem ou cor)')}" aria-label="${t('Fundo da cena')}">${ICO_BG}</button>
            <button data-act="layout" title="${t('Compor camadas (editor amplo)')}" aria-label="${t('Compor camadas')}">${ICO_LAYOUT}</button>
            <button data-act="rename" title="${t('Renomear cena selecionada')}" aria-label="${t('Renomear cena')}">${ICO_EDIT}</button>
            <button data-act="dup" title="${t('Duplicar cena selecionada')}" aria-label="${t('Duplicar cena')}">${ICO_DUP}</button>
            <button data-act="del" class="danger" title="${t('Apagar cena selecionada')}" aria-label="${t('Apagar cena')}">${ICO_DEL}</button>
          </div>
        </div>
        <div class="sw-sc-grid">
          ${cardsHtml}
          <button type="button" class="sw-sc-add" data-act="new" title="${t('Criar nova cena vazia')}">
            <span class="sw-sc-add-ico">+</span>
            <span>${t('Nova cena')}</span>
          </button>
        </div>
      </div>
      <div class="sw-obs-rz-col" id="rz-obs-src" role="separator" aria-orientation="vertical" tabindex="0" title="${t('Arraste para redimensionar Cenas × Fontes (duplo clique restaura)')}" aria-label="${t('Redimensionar Cenas e Fontes')}"></div>
      <div class="sw-obs-pane sw-obs-sources">
        <div class="sw-obs-head">
          <div class="sw-obs-title"><b>${t('Fontes')}</b>${sel ? `<span class="osc-col-sub">${esc(sel.name)}</span>` : ''}</div>
          <div class="osc-scene-tools">
            <button type="button" class="sw-undo-btn" data-act="sc-undo" ${sel && (undoStacks.get(sel.id) || []).length ? '' : 'disabled'} title="${t('Desfazer alteração na cena (Ctrl+Z)')}" aria-label="${t('Desfazer')}">↶</button>
            <button class="osc-add-btn" data-act="addsrc" title="${t('Adicionar fonte ou cena aninhada')}" aria-label="${t('Adicionar fonte ou cena aninhada')}">+</button>
            <button data-act="layout" title="${t('Compor camadas')}" aria-label="${t('Compor camadas')}">${ICO_LAYOUT}</button>
          </div>
        </div>
        <div class="sw-obs-src-list">${sourcesHtml(sel)}</div>
      </div>
      <div class="sw-obs-rz-col" id="rz-obs-gfx" role="separator" aria-orientation="vertical" tabindex="0" title="${t('Arraste para redimensionar Fontes × GCs & Gráficos (duplo clique restaura)')}" aria-label="${t('Redimensionar Fontes e GCs')}"></div>
      <div class="sw-obs-pane sw-obs-gfx" id="sw-obs-gfx">${gfxPaneInnerHtml(sel)}</div>
      <div class="sw-obs-rz-col" id="rz-obs-aud" role="separator" aria-orientation="vertical" tabindex="0" title="${t('Arraste para redimensionar GCs × Mixer de Áudio (duplo clique restaura)')}" aria-label="${t('Redimensionar GCs e Mixer de Áudio')}"></div>
      <div class="sw-obs-pane sw-obs-aud ${audMode === 'vertical' ? 'is-vertical' : ''}" id="sw-obs-audio">${audioPaneInnerHtml()}</div>`;

    // Reanexa os canvas existentes (sem flicker ao trocar seleção ou fonte)
    for (const sc of arr) {
      const wrap = dock.querySelector(`.sw-sc-cv-wrap[data-thumb-id="${CSS.escape(sc.id)}"]`);
      if (!wrap) continue;
      const entry = ensureThumb(sc);
      wrap.prepend(entry.canvas);
    }
    setupThumbObserver(dock);
    applyObsDockSizes(dock);
    bindObsDockResizers(dock);
    bind(dock);
    invalidateDockCaches();
  }

  function setupThumbObserver(dock) {
    if (thumbObserver) { try { thumbObserver.disconnect(); } catch {} thumbObserver = null; }
    visibleThumbs.clear();
    thumbObsReady = false;
    if (typeof IntersectionObserver !== 'function') return;
    const root = dock.querySelector('.sw-sc-grid');
    if (!root) return;
    thumbObserver = new IntersectionObserver((entries) => {
      thumbObsReady = true;
      for (const en of entries) {
        const id = en.target.dataset?.thumbId;
        if (!id) continue;
        if (en.isIntersecting) visibleThumbs.add(id);
        else visibleThumbs.delete(id);
      }
    }, { root, rootMargin: '80px', threshold: 0.01 });
    root.querySelectorAll('.sw-sc-cv-wrap[data-thumb-id]').forEach((el) => thumbObserver.observe(el));
  }

  const DOCK_SIZE_KEY = 'castdeck.obsDock.sizes.v1';
  const loadObsDockSizes = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(DOCK_SIZE_KEY) || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch { return {}; }
  };
  const saveObsDockSizes = (sizes) => {
    try { localStorage.setItem(DOCK_SIZE_KEY, JSON.stringify(sizes)); } catch {}
  };
  const clampNum = (v, min, max) => Math.max(min, Math.min(max, v));
  function applyObsDockSizes(dock) {
    if (!dock) return;
    const sz = loadObsDockSizes();
    dock.style.setProperty('--obs-src-w', sz.srcW ? `${sz.srcW}px` : '');
    dock.style.setProperty('--obs-gfx-w', sz.gfxW ? `${sz.gfxW}px` : '');
    dock.style.setProperty('--obs-aud-w', sz.audW ? `${sz.audW}px` : '');
    dock.style.setProperty('--obs-dock-h', sz.h ? `${sz.h}px` : '');
  }
  function bindObsDockResizers(dock) {
    if (!dock) return;
    const attach = (el, { key, axis, calc, readCur, min, max, label }) => {
      if (!el) return;
      const update = (val) => {
        const sz = loadObsDockSizes();
        sz[key] = Math.round(clampNum(val, min(), max()));
        saveObsDockSizes(sz);
        applyObsDockSizes(dock);
        window.dispatchEvent(new Event('resize'));
      };
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startY = e.clientY;
        const startVal = readCur();
        el.setPointerCapture?.(e.pointerId);
        document.body.classList.add('resizing', axis === 'row' ? 'rz-row' : 'rz-col');
        el.classList.add('drag');
        const move = (ev) => update(calc(ev, startX, startY, startVal));
        const up = () => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', up);
          document.body.classList.remove('resizing', 'rz-row', 'rz-col');
          el.classList.remove('drag');
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      });
      el.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        const sz = loadObsDockSizes();
        delete sz[key];
        saveObsDockSizes(sz);
        applyObsDockSizes(dock);
        window.dispatchEvent(new Event('resize'));
        toast?.(`${label}: ${t('tamanho restaurado')}`, 'info');
      });
      el.addEventListener('keydown', (e) => {
        const delta = axis === 'row'
          ? (e.key === 'ArrowUp' ? 20 : e.key === 'ArrowDown' ? -20 : 0)
          : (e.key === 'ArrowLeft' ? 20 : e.key === 'ArrowRight' ? -20 : 0);
        if (!delta) return;
        e.preventDefault();
        update(readCur() + delta);
      });
    };

    attach(dock.querySelector('#rz-obs-h'), {
      key: 'h',
      axis: 'row',
      min: () => 150,
      max: () => Math.max(260, Math.round(innerHeight * 0.68)),
      readCur: () => dock.getBoundingClientRect().height || 260,
      calc: (ev, _sx, sy, sv) => sv + (sy - ev.clientY),
      label: t('Painéis de cenas'),
    });
    attach(dock.querySelector('#rz-obs-src'), {
      key: 'srcW',
      axis: 'col',
      min: () => 150,
      max: () => Math.max(260, Math.min(580, Math.round(dock.clientWidth * 0.5))),
      readCur: () => dock.querySelector('.sw-obs-sources')?.getBoundingClientRect().width || 240,
      calc: (ev, sx, _sy, sv) => sv + (sx - ev.clientX),
      label: t('Painel Fontes'),
    });
    attach(dock.querySelector('#rz-obs-gfx'), {
      key: 'gfxW',
      axis: 'col',
      min: () => 165,
      max: () => Math.max(280, Math.min(620, Math.round(dock.clientWidth * 0.45))),
      readCur: () => dock.querySelector('.sw-obs-gfx')?.getBoundingClientRect().width || 250,
      calc: (ev, sx, _sy, sv) => sv + (sx - ev.clientX),
      label: t('Painel GCs & Gráficos'),
    });
    attach(dock.querySelector('#rz-obs-aud'), {
      key: 'audW',
      axis: 'col',
      min: () => 185,
      max: () => Math.max(280, Math.min(560, Math.round(dock.clientWidth * 0.45))),
      readCur: () => dock.querySelector('.sw-obs-aud')?.getBoundingClientRect().width || 270,
      calc: (ev, sx, _sy, sv) => sv + (sx - ev.clientX),
      label: t('Mixer de Áudio'),
    });
  }

  let lastAudSig = '';
  let audMode = (() => {
    try { return localStorage.getItem(AUD_MODE_KEY) === 'vertical' ? 'vertical' : 'horizontal'; }
    catch { return 'horizontal'; }
  })();
  let audActiveOnly = (() => {
    try { return localStorage.getItem(AUD_ACTIVE_KEY) === '1'; }
    catch { return false; }
  })();
  const setAudMode = (next) => {
    audMode = next === 'vertical' ? 'vertical' : 'horizontal';
    try { localStorage.setItem(AUD_MODE_KEY, audMode); } catch {}
    refreshAudio();
  };
  const toggleAudActiveOnly = () => {
    audActiveOnly = !audActiveOnly;
    try { localStorage.setItem(AUD_ACTIVE_KEY, audActiveOnly ? '1' : '0'); } catch {}
    refreshAudio();
  };
  function visibleAudioDockChannels() {
    const all = audioDockChannels();
    if (!audActiveOnly) return all;
    const mx = getMixer?.();
    return all.filter((r) => {
      const s = mx?.sources?.get(r.id);
      const muted = r.id === 'host:mic' ? !S.local?.micOn : !!s?.muted;
      return !muted || !!s?.solo;
    });
  }
  function audioDockChannels() {
    const mx = getMixer?.();
    if (!mx?.sources) return [];
    const rows = [];
    if (mx.sources.has('host:mic')) rows.push({ id: 'host:mic', name: S.local?.name || 'Host', tag: 'MIC', max: 200 });
    for (const a of S.local?.audioSources || []) {
      if (mx.sources.has(a.id)) rows.push({ id: a.id, name: a.name, tag: a.tag || 'IN', max: 200 });
    }
    if (mx.sources.has('music:ambient')) rows.push({ id: 'music:ambient', name: t('Trilha'), tag: 'BGM', max: 100, ambient: true });
    if (mx.sources.has('pad:sfx')) rows.push({ id: 'pad:sfx', name: t('Pad / Efeitos'), tag: 'PAD', max: 100, ambient: true });
    for (const s of S.sources.values()) {
      if (s.ingest && s.ownerId === 'host') {
        const tag = s.ingestKind === 'miracast' ? 'MIRA' : s.ingestKind === 'airplay' ? 'AIR' : (s.ingestKind === 'omt' || /^OMT\b/i.test(s.label || '')) ? 'OMT' : (s.ingestKind === 'ndi' || /^NDI\b/i.test(s.label || '')) ? 'NDI' : 'NET';
        if (mx.sources.has(s.id + ':audio')) rows.push({ id: s.id + ':audio', name: s.label, tag, max: 200 });
      }
      if (s.id === 'uvc:1' && mx.sources.has('uvc:1:audio')) rows.push({ id: 'uvc:1:audio', name: s.label, tag: 'USB', max: 200 });
      if (s.ownerId !== 'host' && s.kind === 'camera' && mx.sources.has(s.id + ':audio')) rows.push({ id: s.id + ':audio', name: s.label, tag: S.guests.get(s.ownerId)?.cohost ? 'COH' : 'CONV', max: 200 });
      if (s.extraCam && mx.sources.has(s.id + ':audio')) rows.push({ id: s.id + ':audio', name: s.label, tag: 'CAM', max: 200 });
      if (s.kind === 'screen' && mx.sources.has(s.id + ':audio')) rows.push({ id: s.id + ':audio', name: s.label, tag: s.isWindow ? 'WIN' : 'TELA', max: 200 });
      if (s.kind === 'media' && mx.sources.has(s.id)) rows.push({ id: s.id, name: s.label, tag: 'MÍD', max: 200 });
      if (s.kind === 'browser' && mx.sources.has(s.id + ':audio')) rows.push({ id: s.id + ':audio', name: s.label, tag: 'WEB', max: 200 });
    }
    for (const id of ['dsk:1', 'dsk:2']) {
      if (mx.sources.has(id)) rows.push({ id, name: `DSK ${id.slice(4)}`, tag: 'DSK', max: 200 });
    }
    const seen = new Set();
    return rows.filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  }

  function audRouteButtonsHtml(r, mx, s) {
    const isAmbient = !!r.ambient;
    const pgmOn = !!s && !!mx?.isInProgram?.(r.id);
    const pgmLocked = typeof s?.route?.program === 'boolean';
    const monOn = !!s && !!mx?.isMonitored?.(r.id);
    const solo = !!s?.solo;
    const muted = r.id === 'host:mic' ? !S.local?.micOn : !!s?.muted;
    const hasCc = !isAmbient && typeof mx?.ccOf === 'function';
    const ccOn = hasCc && !!mx.ccOf(r.id);
    const ifb = mx?.ifbState?.(r.id) || { active: false, manual: false, program: false, available: false };
    const sends = AUD_BUS_IDS.map((b) => `<span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-send ${s && mx?.getSend?.(r.id, b) ? 'on' : ''}" data-act="aud-send" data-aud-id="${esc(r.id)}" data-aud-bus="${b}" ${s ? '' : 'disabled'} title="${t('Enviar para o bus')} ${b}">${b}</button>${bindBadgeHtml(`audio.ch.send.${r.id}.${b}`, { cls: 'sw-bind-micro', compact: true })}</span>`).join('');
    return `
      <div class="sw-aud-routes">
        <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-pgm ${pgmOn ? 'on' : ''} ${pgmLocked ? 'locked' : ''}" data-act="aud-pgm" data-aud-id="${esc(r.id)}" ${s ? '' : 'disabled'} aria-pressed="${pgmOn}" title="${isAmbient ? t('Ligar ou tirar do PGM') : t('Forçar PGM (duplo clique: segue o palco)')}">PGM</button>${bindBadgeHtml(`audio.ch.pgm.${r.id}`, { cls: 'sw-bind-micro', compact: true })}</span>
        <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-mon ${monOn ? 'on' : ''}" data-act="aud-mon" data-aud-id="${esc(r.id)}" ${s ? '' : 'disabled'} aria-pressed="${monOn}" title="${t('Monitoramento no fone (MON)')}">MON</button>${bindBadgeHtml(`audio.ch.mon.${r.id}`, { cls: 'sw-bind-micro', compact: true })}</span>
        <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-solo ${solo ? 'on' : ''}" data-act="aud-solo" data-aud-id="${esc(r.id)}" ${s ? '' : 'disabled'} aria-pressed="${solo}" title="${t('Solo no fone')}">S</button>${bindBadgeHtml(`audio.ch.solo.${r.id}`, { cls: 'sw-bind-micro', compact: true })}</span>
        <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-mute ${muted ? 'on' : ''}" data-act="aud-mute" data-aud-id="${esc(r.id)}" aria-pressed="${muted}" title="${muted ? t('Ativar som') : t('Silenciar canal')}">M</button>${bindBadgeHtml(muteActionId(r.id), { cls: 'sw-bind-micro', compact: true })}</span>
        ${hasCc ? `<span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-cc ${ccOn ? 'on' : ''} ${mx?.captionOn ? '' : 'idle'}" data-act="aud-cc" data-aud-id="${esc(r.id)}" aria-pressed="${ccOn}" title="${t('Enviar para legenda (duplo clique: só este)')}">CC</button>${bindBadgeHtml(`audio.ch.cc.${r.id}`, { cls: 'sw-bind-micro', compact: true })}</span>` : ''}
        <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-ifb ${ifb.active ? 'on' : ''} ${ifb.manual ? 'manual' : ''} ${ifb.program ? 'program' : ''} ${ifb.available ? '' : 'unavail'}" data-act="aud-ifb" data-aud-id="${esc(r.id)}" ${s ? '' : 'disabled'} aria-pressed="${ifb.active}" title="${t('Enviar para IFB / comunicação')}">IFB</button>${bindBadgeHtml(`audio.ch.ifb.${r.id}`, { cls: 'sw-bind-micro', compact: true })}</span>
      </div>
      <div class="sw-aud-sends" title="${t('Enviar para buses A–G')}">${sends}</div>`;
  }

  function audioPaneInnerHtml() {
    const mx = getMixer?.();
    const allRows = audioDockChannels();
    const rows = audActiveOnly ? visibleAudioDockChannels() : allRows;
    const isV = audMode === 'vertical';
    lastAudSig = `${audMode}|${audActiveOnly ? 1 : 0}|` + rows.map((r) => `${r.id}:${r.name}`).join('|');
    const mVol = mx?.master ?? 1;
    const mPct = Math.round(mVol * 100);
    const mFill = Math.max(0, Math.min(100, (mPct / 150) * 100)).toFixed(1);
    const mMuted = !!mx?.masterMuted;
    const mDim = !!mx?.dim;

    const chHtml = rows.length
      ? rows.map((r) => {
        const s = mx?.sources?.get(r.id);
        const vol = s?.volume ?? 1;
        const pct = Math.round(vol * 100);
        const fill = Math.max(0, Math.min(100, (pct / r.max) * 100)).toFixed(1);
        const muted = r.id === 'host:mic' ? !S.local?.micOn : !!s?.muted;
        const solo = !!s?.solo;
        const onAir = !!s && !!mx?.isOnAir?.(r.id);
        if (isV) {
          return `
            <div class="sw-aud-vch ${muted ? 'muted' : ''} ${onAir ? 'on-air' : ''} ${solo ? 'solo-on' : ''}" data-aud-ch="${esc(r.id)}" ${r.ambient ? 'data-aud-amb="1"' : ''}>
              <div class="sw-aud-vhead">
                <span class="sw-aud-tag">${esc(r.tag)}</span>
                <span class="sw-aud-air" ${onAir ? '' : 'hidden'} title="${t('No ar')}"></span>
              </div>
              <span class="sw-aud-vnm" title="${esc(r.name)}">${esc(r.name)}</span>
              <div class="sw-aud-vstage">
                <div class="sw-aud-vu is-vert" aria-hidden="true"><i data-aud-vu="${esc(r.id)}"></i></div>
                <div class="sw-aud-vfwrap">
                  <input type="range" class="sw-aud-fader is-vert" min="0" max="${r.max}" step="1" value="${pct}" data-aud-fader="${esc(r.id)}" style="--fpct:${fill}%" aria-orientation="vertical" title="${t('Volume (duplo clique: 100%)')}" aria-label="${esc(r.name)}">
                </div>
              </div>
              <span class="sw-aud-pct" data-aud-pct="${esc(r.id)}">${pct}%</span>
              ${bindBadgeHtml(volActionId(r.id), { continuous: true, cls: 'sw-bind-fader' })}
              ${audRouteButtonsHtml(r, mx, s)}
            </div>`;
        }
        return `
          <div class="sw-aud-ch ${muted ? 'muted' : ''} ${onAir ? 'on-air' : ''} ${solo ? 'solo-on' : ''}" data-aud-ch="${esc(r.id)}" ${r.ambient ? 'data-aud-amb="1"' : ''}>
            <div class="sw-aud-top">
              <span class="sw-aud-tag">${esc(r.tag)}</span>
              <span class="sw-aud-nm" title="${esc(r.name)}">${esc(r.name)}</span>
              <span class="sw-aud-air" ${onAir ? '' : 'hidden'} title="${t('No ar')}"></span>
              ${bindBadgeHtml(volActionId(r.id), { continuous: true, cls: 'sw-bind-fader' })}
              <span class="sw-aud-pct" data-aud-pct="${esc(r.id)}">${pct}%</span>
            </div>
            <div class="sw-aud-bot">
              <div class="sw-aud-vu" aria-hidden="true"><i data-aud-vu="${esc(r.id)}"></i></div>
              <input type="range" class="sw-aud-fader" min="0" max="${r.max}" step="1" value="${pct}" data-aud-fader="${esc(r.id)}" style="--fpct:${fill}%" title="${t('Volume (duplo clique: 100%)')}" aria-label="${esc(r.name)}">
            </div>
            ${audRouteButtonsHtml(r, mx, s)}
          </div>`;
      }).join('')
      : `<div class="sw-aud-empty">${audActiveOnly && allRows.length ? t('Todos os canais estão mutados.') : t('Nenhuma fonte de áudio ativa.')}</div>`;

    const masterHtml = isV
      ? `<div class="sw-aud-vch sw-aud-vmaster ${mMuted ? 'muted' : ''}" data-aud-master>
          <div class="sw-aud-vhead"><span class="sw-aud-pgm">PGM</span></div>
          <span class="sw-aud-vnm">${t('Master')}</span>
          <div class="sw-aud-vstage">
            <div class="sw-aud-vmvu" aria-hidden="true">
              <div class="sw-aud-vu is-vert"><i data-aud-ml></i></div>
              <div class="sw-aud-vu is-vert"><i data-aud-mr></i></div>
            </div>
            <div class="sw-aud-vfwrap">
              <input type="range" class="sw-aud-fader is-master is-vert" min="0" max="150" step="1" value="${mPct}" data-aud-fader="__master" style="--fpct:${mFill}%" aria-orientation="vertical" title="${t('Volume Master (duplo clique: 100%)')}" aria-label="Master">
            </div>
          </div>
          <span class="sw-aud-pct" data-aud-pct="__master">${mPct}%</span>
          ${bindBadgeHtml('audio.master.vol', { continuous: true, cls: 'sw-bind-fader' })}
          <div class="sw-aud-routes">
            <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-mute ${mMuted ? 'on' : ''}" data-act="aud-mute" data-aud-id="__master" title="${t('Mutar Master')}">M</button>${bindBadgeHtml('audio.master.mute', { cls: 'sw-bind-micro', compact: true })}</span>
            <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-dim ${mDim ? 'on' : ''}" data-act="aud-dim" title="${t('Dim: abaixa o Master (~14 dB)')}">DIM</button>${bindBadgeHtml('audio.dim', { cls: 'sw-bind-micro', compact: true })}</span>
          </div>
        </div>`
      : `<div class="sw-aud-master ${mMuted ? 'muted' : ''}" data-aud-master>
          <div class="sw-aud-top">
            <span class="sw-aud-pgm">PGM</span>
            <span class="sw-aud-nm">${t('Master')}</span>
            ${bindBadgeHtml('audio.master.vol', { continuous: true, cls: 'sw-bind-fader' })}
            <span class="sw-aud-pct" data-aud-pct="__master">${mPct}%</span>
            <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-dim ${mDim ? 'on' : ''}" data-act="aud-dim" title="${t('Dim: abaixa o Master (~14 dB)')}">DIM</button>${bindBadgeHtml('audio.dim', { cls: 'sw-bind-micro', compact: true })}</span>
            <span class="sw-aud-rt-wrap"><button type="button" class="sw-aud-rt is-mute ${mMuted ? 'on' : ''}" data-act="aud-mute" data-aud-id="__master" title="${t('Mutar Master')}">M</button>${bindBadgeHtml('audio.master.mute', { cls: 'sw-bind-micro', compact: true })}</span>
          </div>
          <div class="sw-aud-mvu" aria-hidden="true">
            <div class="sw-aud-vu"><i data-aud-ml></i></div>
            <div class="sw-aud-vu"><i data-aud-mr></i></div>
          </div>
          <input type="range" class="sw-aud-fader is-master" min="0" max="150" step="1" value="${mPct}" data-aud-fader="__master" style="--fpct:${mFill}%" title="${t('Volume Master (duplo clique: 100%)')}" aria-label="Master">
        </div>`;

    return `
      <div class="sw-obs-head">
        <div class="sw-obs-title"><b>${t('Áudio')}</b><span class="sw-obs-cnt">${audActiveOnly ? `${rows.length}/${allRows.length}` : rows.length}</span></div>
        <div class="osc-scene-tools">
          <button type="button" class="sw-aud-act-btn ${audActiveOnly ? 'active' : ''}" data-act="aud-active" aria-pressed="${audActiveOnly}" title="${t('Mostrar só canais ativos (desmutados ou no ar)')}">${t('Só ativos')}</button>
          <button type="button" class="${isV ? 'active' : ''}" data-act="aud-mode" title="${isV ? t('Voltar para modo horizontal') : t('Mudar para mesa vertical')}" aria-pressed="${isV}" aria-label="${isV ? t('Modo horizontal') : t('Modo vertical')}">${isV ? ICO_AUD_H : ICO_AUD_V}</button>
          <button type="button" data-act="aud-open" title="${t('Abrir mesa completa de áudio')}" aria-label="${t('Abrir mesa completa de áudio')}">${ICO_SLIDERS}</button>
        </div>
      </div>
      ${isV ? `<div class="sw-aud-vwrap">${masterHtml}<div class="sw-aud-vlist">${chHtml}</div></div>` : `${masterHtml}<div class="sw-aud-list">${chHtml}</div>`}`;
  }

  function refreshAudio() {
    const dock = $('#sw-obs-dock');
    const pane = dock?.querySelector('#sw-obs-audio');
    if (!pane) return;
    pane.classList.toggle('is-vertical', audMode === 'vertical');
    pane.innerHTML = audioPaneInnerHtml();
    audDomCache = null;
    audSigAt = 0;
  }

  let audDomCache = null;
  let audSigAt = 0;
  let audRowsCache = [];
  let scVuCache = null;
  let scAudioCache = new Map();
  let scAudioCacheAt = 0;
  let dockElCache = null;

  function buildAudDomCache(pane, rows) {
    const mWrap = pane.querySelector('[data-aud-master]');
    const mFader = mWrap?.querySelector('[data-aud-fader="__master"]') || null;
    const cache = {
      pane,
      rows,
      isV: audMode === 'vertical',
      ml: pane.querySelector('[data-aud-ml]'),
      mr: pane.querySelector('[data-aud-mr]'),
      mlT: '', mrT: '',
      mWrap,
      mMute: mWrap?.querySelector('[data-act="aud-mute"]') || null,
      mDim: mWrap?.querySelector('[data-act="aud-dim"]') || null,
      mFader,
      mPct: mWrap?.querySelector('[data-aud-pct="__master"]') || null,
      mMuted: null, mDimOn: null, mPctVal: null,
      channels: [],
    };
    for (const r of rows) {
      const rowEl = pane.querySelector(`[data-aud-ch="${CSS.escape(r.id)}"]`);
      if (!rowEl) continue;
      const sends = [];
      for (const sb of rowEl.querySelectorAll('[data-act="aud-send"]')) {
        sends.push({ bus: sb.dataset.audBus, el: sb, on: null });
      }
      cache.channels.push({
        r,
        rowEl,
        vu: rowEl.querySelector('[data-aud-vu]'),
        airEl: rowEl.querySelector('.sw-aud-air'),
        mute: rowEl.querySelector('[data-act="aud-mute"]'),
        solo: rowEl.querySelector('[data-act="aud-solo"]'),
        pgm: rowEl.querySelector('[data-act="aud-pgm"]'),
        mon: rowEl.querySelector('[data-act="aud-mon"]'),
        cc: rowEl.querySelector('[data-act="aud-cc"]'),
        ifb: rowEl.querySelector('[data-act="aud-ifb"]'),
        sends,
        fader: rowEl.querySelector('[data-aud-fader]'),
        pctEl: rowEl.querySelector('[data-aud-pct]'),
        last: { vuT: '', muted: null, onAir: null, solo: null, pgm: null, pgmL: null, mon: null, cc: null, ccI: null, ifb: null, ifbM: null, ifbP: null, ifbU: null, pct: null },
      });
    }
    audDomCache = cache;
    return cache;
  }

  function invalidateDockCaches() {
    audDomCache = null;
    audSigAt = 0;
    scVuCache = null;
    dockElCache = null;
    scAudioCacheAt = 0;
  }

  function tickDockAudio(dock) {
    const mx = getMixer?.();
    if (!mx) return;
    let c = audDomCache;
    if (!c || !c.pane?.isConnected) {
      const pane = dock?.querySelector('#sw-obs-audio');
      if (!pane) return;
      const rows = visibleAudioDockChannels();
      audRowsCache = rows;
      c = buildAudDomCache(pane, rows);
    }
    const now = performance.now();
    if (now - audSigAt >= 500) {
      audSigAt = now;
      const rows = visibleAudioDockChannels();
      const sig = `${audMode}|${audActiveOnly ? 1 : 0}|` + rows.map((r) => `${r.id}:${r.name}`).join('|');
      if (sig !== lastAudSig && !c.pane.contains(document.activeElement)) {
        c.pane.classList.toggle('is-vertical', audMode === 'vertical');
        c.pane.innerHTML = audioPaneInnerHtml();
        audRowsCache = rows;
        audDomCache = null;
        return;
      }
    }
    const isV = c.isV;
    if (typeof mx.programDb === 'function' && (c.ml || c.mr)) {
      const [l, r] = mx.programDb();
      const lv = audDbPos(l.peak).toFixed(3);
      const rv = audDbPos(r.peak).toFixed(3);
      const lt = isV ? `scaleY(${lv})` : `scaleX(${lv})`;
      const rt = isV ? `scaleY(${rv})` : `scaleX(${rv})`;
      if (c.ml && lt !== c.mlT) { c.mlT = lt; c.ml.style.transform = lt; }
      if (c.mr && rt !== c.mrT) { c.mrT = rt; c.mr.style.transform = rt; }
    }
    if (c.mWrap) {
      const mMuted = !!mx.masterMuted;
      if (mMuted !== c.mMuted) {
        c.mMuted = mMuted;
        c.mWrap.classList.toggle('muted', mMuted);
        c.mMute?.classList.toggle('on', mMuted);
      }
      const mDim = !!mx.dim;
      if (mDim !== c.mDimOn) {
        c.mDimOn = mDim;
        c.mDim?.classList.toggle('on', mDim);
      }
      const mp = Math.round((mx.master ?? 1) * 100);
      if (mp !== c.mPctVal && c.mFader && document.activeElement !== c.mFader) {
        c.mPctVal = mp;
        c.mFader.value = mp;
        c.mFader.style.setProperty('--fpct', `${Math.max(0, Math.min(100, (mp / 150) * 100)).toFixed(1)}%`);
        if (c.mPct) c.mPct.textContent = `${mp}%`;
      }
    }
    const activeEl = document.activeElement;
    for (const ch of c.channels) {
      const r = ch.r;
      const L = ch.last;
      const s = mx.sources.get(r.id);
      const muted = r.id === 'host:mic' ? !S.local?.micOn : !!s?.muted;
      const solo = !!s?.solo;
      const onAir = !!s && !!mx.isOnAir?.(r.id);
      const pgmOn = !!s && !!mx.isInProgram?.(r.id);
      const pgmLocked = typeof s?.route?.program === 'boolean';
      const monOn = !!s && !!mx.isMonitored?.(r.id);
      if (ch.vu && typeof mx.levelDb === 'function') {
        const lvl = muted ? '0.000' : audDbPos(mx.levelDb(r.id).peak).toFixed(3);
        const vt = isV ? `scaleY(${lvl})` : `scaleX(${lvl})`;
        if (vt !== L.vuT) { L.vuT = vt; ch.vu.style.transform = vt; }
      }
      if (muted !== L.muted) {
        L.muted = muted;
        ch.rowEl.classList.toggle('muted', muted);
        if (ch.mute) { ch.mute.classList.toggle('on', muted); ch.mute.setAttribute('aria-pressed', String(muted)); }
      }
      if (onAir !== L.onAir) {
        L.onAir = onAir;
        ch.rowEl.classList.toggle('on-air', onAir);
        if (ch.airEl) ch.airEl.hidden = !onAir;
      }
      if (solo !== L.solo) {
        L.solo = solo;
        ch.rowEl.classList.toggle('solo-on', solo);
        if (ch.solo) { ch.solo.classList.toggle('on', solo); ch.solo.setAttribute('aria-pressed', String(solo)); }
      }
      if (pgmOn !== L.pgm || pgmLocked !== L.pgmL) {
        L.pgm = pgmOn; L.pgmL = pgmLocked;
        if (ch.pgm) { ch.pgm.classList.toggle('on', pgmOn); ch.pgm.classList.toggle('locked', pgmLocked); ch.pgm.setAttribute('aria-pressed', String(pgmOn)); }
      }
      if (monOn !== L.mon) {
        L.mon = monOn;
        if (ch.mon) { ch.mon.classList.toggle('on', monOn); ch.mon.setAttribute('aria-pressed', String(monOn)); }
      }
      if (ch.cc && !r.ambient && typeof mx.ccOf === 'function') {
        const ccOn = !!mx.ccOf(r.id);
        const ccIdle = !mx.captionOn;
        if (ccOn !== L.cc || ccIdle !== L.ccI) {
          L.cc = ccOn; L.ccI = ccIdle;
          ch.cc.classList.toggle('on', ccOn);
          ch.cc.classList.toggle('idle', ccIdle);
          ch.cc.setAttribute('aria-pressed', String(ccOn));
        }
      }
      if (ch.ifb && typeof mx.ifbState === 'function') {
        const ifb = mx.ifbState(r.id);
        const ia = !!ifb.active, im = !!ifb.manual, ip = !!ifb.program, iu = !ifb.available;
        if (ia !== L.ifb || im !== L.ifbM || ip !== L.ifbP || iu !== L.ifbU) {
          L.ifb = ia; L.ifbM = im; L.ifbP = ip; L.ifbU = iu;
          ch.ifb.classList.toggle('on', ia);
          ch.ifb.classList.toggle('manual', im);
          ch.ifb.classList.toggle('program', ip);
          ch.ifb.classList.toggle('unavail', iu);
          ch.ifb.setAttribute('aria-pressed', String(ia));
        }
      }
      for (const sb of ch.sends) {
        const on = !!s && !!mx.getSend?.(r.id, sb.bus);
        if (on !== sb.on) { sb.on = on; sb.el.classList.toggle('on', on); }
      }
      const pct = Math.round((s?.volume ?? 1) * 100);
      if (pct !== L.pct && ch.fader && activeEl !== ch.fader) {
        L.pct = pct;
        ch.fader.value = pct;
        ch.fader.style.setProperty('--fpct', `${Math.max(0, Math.min(100, (pct / r.max) * 100)).toFixed(1)}%`);
        if (ch.pctEl) ch.pctEl.textContent = `${pct}%`;
      }
    }
  }

  let lastVuAt = 0;
  function renderThumbs() {
    if (!S.switcher || document.hidden) return;
    if (!dockElCache?.isConnected) {
      dockElCache = $('#sw-obs-dock');
      scVuCache = null;
      audDomCache = null;
    }
    const dock = dockElCache;
    if (!dock || dock.hidden) return;
    for (const [id, entry] of thumbViews.entries()) {
      if (!entry.canvas.isConnected) continue;
      if (thumbObsReady && !visibleThumbs.has(id)) continue;
      entry.view.render();
    }
    const now = performance.now();
    if (now - lastVuAt >= 66) { // ~15 Hz leve via transform scaleX na GPU, com cache DOM e dirty-check
      lastVuAt = now;
      const arr = list();
      if (!scVuCache || scVuCache.length !== arr.length) {
        scVuCache = arr.map((sc) => ({ sc, bar: dock.querySelector(`[data-sc-vu="${CSS.escape(sc.id)}"]`), last: '' }));
      }
      const refreshAudioChs = now - scAudioCacheAt >= 1000;
      if (refreshAudioChs) { scAudioCacheAt = now; scAudioCache.clear(); }
      const mx = getMixer?.();
      for (const item of scVuCache) {
        if (!item.bar) continue;
        let lvl = 0;
        if (!item.sc.muted && mx?.level) {
          let chs = scAudioCache.get(item.sc.id);
          if (!chs) { chs = sceneAudioChannels(item.sc); scAudioCache.set(item.sc.id, chs); }
          for (const cid of chs) {
            const v = Number(mx.level(cid)) || 0;
            if (v > lvl) lvl = v;
          }
          if (lvl > 1) lvl = 1;
        }
        const tStr = `scaleX(${lvl.toFixed(3)})`;
        if (tStr !== item.last) { item.last = tStr; item.bar.style.transform = tStr; }
      }
      tickDockAudio(dock);
    }
  }

  const QUICK_GC_HIST_KEY = 'castdeck.quickGc.history.v1';
  let quickGcHistory = (() => {
    try {
      const a = JSON.parse(localStorage.getItem(QUICK_GC_HIST_KEY) || '[]');
      return Array.isArray(a) ? a.slice(0, 5) : [];
    } catch { return []; }
  })();
  function pushQuickGcHistory(title, subtitle) {
    const k = `${title}|${subtitle}`.toLowerCase();
    quickGcHistory = [{ title, subtitle }, ...quickGcHistory.filter((x) => `${x.title}|${x.subtitle}`.toLowerCase() !== k)].slice(0, 5);
    try { localStorage.setItem(QUICK_GC_HIST_KEY, JSON.stringify(quickGcHistory)); } catch {}
  }
  function fireQuickGc(raw) {
    const txt = String(raw || '').trim();
    if (!txt) return;
    const parts = txt.split('|');
    const title = (parts[0] || '').trim();
    const subtitle = parts.slice(1).join('|').trim();
    if (!title) return;
    S.banners ||= [];
    let bn = S.banners.find((b) => b.id === '__quick_gc');
    if (!bn) {
      bn = { id: '__quick_gc', title, subtitle, color: S.brand.color || '#7c5cff', style: 'modern', showLogo: true };
      S.banners.push(bn);
    } else {
      bn.title = title;
      bn.subtitle = subtitle;
    }
    if (S.activeBanner && S.activeBanner !== bn.id) toggleBanner(S.activeBanner);
    if (S.activeBanner !== bn.id) toggleBanner(bn.id);
    else {
      // força redesenho imediato se já estava no ar
      toggleBanner(bn.id);
      toggleBanner(bn.id);
    }
    pushQuickGcHistory(title, subtitle);
    saveStudio();
    refreshGfx();
    toast?.(`${t('GC no ar')}: ${title}`, 'ok');
  }

  function gfxPaneInnerHtml(sel) {
    const banners = S.banners || [];
    const onId = S.activeBanner || null;
    const selMode = sceneBannerMode(sel);
    const wgMod = gfx?.getWidgets?.();
    const dskMod = gfx?.getDsk?.();
    const ccMod = gfx?.getCaptions?.();
    const wgItems = (wgMod?.deckItems?.() || []).filter((x) => /^(clock|weather|forecast)$/.test(x.id));
    const wgNames = { clock: t('Relógio'), weather: t('Clima'), forecast: t('3 dias') };
    const listHtml = banners.length
      ? banners.map((bn) => {
        const isOn = onId === bn.id;
        const isPinned = !!sel && selMode === 'set' && sel.banner === bn.id;
        return `
          <div class="sw-gc-card ${isOn ? 'on' : ''} ${isPinned ? 'pinned' : ''}" data-gc-id="${esc(bn.id)}" role="button" tabindex="0" title="${esc(bn.title)}${bn.subtitle ? ' — ' + esc(bn.subtitle) : ''} · ${isOn ? t('Clique para tirar do ar') : t('Clique para pôr no ar')}">
            <i class="sw-gc-bar" style="background:${esc(bn.color || S.brand.color || '#7c5cff')}"></i>
            <div class="sw-gc-txt">
              <strong translate="no">${esc(bn.title)}</strong>
              ${bn.subtitle ? `<small translate="no">${esc(bn.subtitle)}</small>` : ''}
            </div>
            <div class="sw-gc-badges">
              ${bindBadgeHtml(`gc.${bn.id}`, { cls: 'sw-bind-gc' })}
              ${isOn ? `<span class="sw-gc-live">NO AR</span>` : ''}
              ${isPinned ? `<span class="sw-gc-pin-tag">${t('VINC.')}</span>` : ''}
            </div>
            <div class="sw-gc-acts">
              <button type="button" class="sw-gc-btn ${isPinned ? 'active' : ''}" data-act="gc-pin" data-gc-id="${esc(bn.id)}" title="${isPinned ? t('Desvincular da cena') : t('Vincular à cena selecionada')}" aria-label="${isPinned ? t('Desvincular da cena') : t('Vincular à cena selecionada')}">${ICO_PIN}</button>
              <button type="button" class="sw-gc-btn" data-act="gc-edit" data-gc-id="${esc(bn.id)}" title="${t('Editar GC')}" aria-label="${t('Editar GC')}">${ICO_EDIT}</button>
            </div>
          </div>`;
      }).join('')
      : `<div class="sw-gc-empty">
          <span>${t('Sem GCs cadastrados')}</span>
          <div class="sw-gc-empty-btns">
            <button type="button" class="btn sm primary" data-act="gc-new">+ ${t('Criar GC')}</button>
            <button type="button" class="btn sm" data-act="gc-open">${ICO_PALETTE} ${t('Grafismo')}</button>
          </div>
        </div>`;
    const wgChips = wgItems.map((x) => `<span class="sw-ov-wrap"><button type="button" class="sw-ov-chip ${x.on ? 'on' : ''}" data-act="ov-wg" data-wg-id="${esc(x.id)}" title="${x.on ? t('Tirar do PGM') : t('Pôr no PGM')}">${esc(wgNames[x.id] || x.label)}</button>${bindBadgeHtml(`overlay.wg.${x.id}`, { cls: 'sw-bind-micro', compact: true })}</span>`).join('');
    const dskChips = dskMod ? [0, 1].map((i) => `<span class="sw-ov-wrap"><button type="button" class="sw-ov-chip ${dskMod.isOn?.(i) ? 'on-dsk' : ''}" data-act="ov-dsk" data-dsk-i="${i}" title="${t('Alternar DSK')} ${i + 1} (${t('botão direito: configurar')})">DSK ${i + 1}</button>${bindBadgeHtml(`overlay.dsk.${i}`, { cls: 'sw-bind-micro', compact: true })}</span>`).join('') : '';
    const ccOn = !!ccMod?.isShow?.();
    const ccChip = ccMod ? `<span class="sw-ov-wrap"><button type="button" class="sw-ov-chip ${ccOn ? 'on' : ''}" data-act="ov-cc" title="${t('Mostrar/esconder legenda na tela')}">${t('Legenda')}</button>${bindBadgeHtml('overlay.cc', { cls: 'sw-bind-micro', compact: true })}</span>` : '';
    return `
      <div class="sw-obs-head">
        <div class="sw-obs-title"><b>${t('GCs & Gráficos')}</b><span class="sw-obs-cnt">${banners.length}</span></div>
        <div class="osc-scene-tools">
          <button data-act="gc-new" class="osc-add-btn" title="${t('Banner rápido')}" aria-label="${t('Banner rápido')}">+</button>
          <button data-act="gc-open" title="${t('Abrir painel Grafismo')}" aria-label="${t('Abrir painel Grafismo')}">${ICO_PALETTE}</button>
          <button data-act="gc-off" class="danger" ${onId ? '' : 'disabled'} title="${onId ? t('Tirar GC do ar') : t('Nada no ar agora')}" aria-label="${t('Tirar GC do ar')}">${ICO_STOP}</button>
        </div>
      </div>
      <div class="sw-qgc-bar">
        <input type="text" class="sw-qgc-inp" id="sw-qgc-inp" placeholder="${t('Título | Subtítulo (Enter sobe)')}" autocomplete="off" maxlength="120" title="${t('Digite Título | Subtítulo e aperte Enter para subir o GC na hora')}">
        <button type="button" class="sw-qgc-go" data-act="qgc-go" title="${t('Subir GC agora')}">▶</button>
      </div>
      ${quickGcHistory.length ? `<div class="sw-qgc-hist" title="${t('Histórico rápido (últimos 5)')}">${quickGcHistory.map((h, i) => `<button type="button" class="sw-qgc-chip" data-act="qgc-hist" data-qgc-i="${i}" title="${esc(h.title)}${h.subtitle ? ' — ' + esc(h.subtitle) : ''}">${esc(h.title)}</button>`).join('')}</div>` : ''}
      <div class="sw-gc-list">${listHtml}</div>
      <div class="sw-ov-strip">
        ${wgChips}${dskChips}${ccChip}
        <span class="sw-ov-wrap"><button type="button" class="sw-ov-chip is-clear" data-act="ov-clear" title="${t('Limpar GCs, widgets e mensagens do ar')}">${t('Limpar ar')}</button>${bindBadgeHtml('overlay.clear', { cls: 'sw-bind-micro', compact: true })}</span>
      </div>`;
  }

  function refreshGfx() {
    const dock = $('#sw-obs-dock');
    if (!dock || dock.hidden) return;
    const pane = $('#sw-obs-gfx', dock);
    if (pane) pane.innerHTML = gfxPaneInnerHtml(selectedScene());
    for (const sc of list()) {
      const wrap = dock.querySelector(`.sw-sc-cv-wrap[data-thumb-id="${CSS.escape(sc.id)}"]`);
      if (!wrap) continue;
      wrap.querySelector('.sw-sc-gc-chip')?.remove();
      const bm = sceneBannerMode(sc);
      const linkedBn = bm === 'set' ? (S.banners || []).find((b) => b.id === sc.banner) : null;
      if (linkedBn) {
        const chip = document.createElement('span');
        chip.className = 'sw-sc-gc-chip';
        chip.title = `${t('GC vinculado')}: ${linkedBn.title}`;
        chip.innerHTML = `<i style="background:${esc(linkedBn.color || S.brand.color || '#7c5cff')}"></i><span>${esc(linkedBn.title)}</span>`;
        wrap.appendChild(chip);
      } else if (bm === 'clear') {
        const chip = document.createElement('span');
        chip.className = 'sw-sc-gc-chip is-clear';
        chip.title = t('Tirar GC ao entrar');
        chip.textContent = t('GC OFF');
        wrap.appendChild(chip);
      }
    }
  }

  function openGcContextMenu(e, bn) {
    if (!bn) return;
    const sel = selectedScene();
    const isOn = S.activeBanner === bn.id;
    const isPinned = !!sel && sceneBannerMode(sel) === 'set' && sel.banner === bn.id;
    showCtxMenu(e.clientX, e.clientY, [
      { label: isOn ? t('Tirar do ar') : t('Colocar no ar'), run: () => { toggleBanner(bn.id); refreshGfx(); } },
      { label: isPinned ? t('Desvincular da cena') : `${t('Vincular à cena')}${sel ? ` (${sel.name})` : ''}`, disabled: !sel, run: () => setSceneBanner(sel, isPinned ? 'keep' : 'set', bn.id) },
      { sep: true },
      { label: t('Editar GC'), run: () => gfx?.editBanner?.(bn.id) },
      { label: t('Duplicar'), run: () => { gfx?.duplicateBanner?.(bn.id); refreshGfx(); } },
      ...(controls ? [{ sep: true }, { label: t('MIDI / Atalho'), submenu: learnSubmenuItems(`gc.${bn.id}`) }] : []),
      { sep: true },
      { label: t('Apagar'), danger: true, run: () => { gfx?.deleteBanner?.(bn.id); refreshGfx(); } },
    ]);
  }

  function bind(box) {
    if (!box.dataset.audBound) {
      box.dataset.audBound = '1';
      box.addEventListener('change', (e) => {
        const dev = e.target.closest('[data-act="lb-dev"]');
        if (dev) {
          controls?.getMidi?.()?.setDeviceId?.(dev.value);
          return;
        }
        const sc = e.target.closest('[data-act="lb-scope"]');
        if (sc) {
          wizScope = sc.value || 'all';
        }
      });
      box.addEventListener('input', (e) => {
        const f = e.target.closest('[data-aud-fader]');
        if (!f) return;
        const mx = getMixer?.();
        const id = f.dataset.audFader;
        const max = +f.max || 100;
        const pct = Math.max(0, Math.min(max, Math.round(+f.value || 0)));
        const v = pct / 100;
        f.style.setProperty('--fpct', `${Math.max(0, Math.min(100, (pct / max) * 100)).toFixed(1)}%`);
        const pctEl = box.querySelector(`[data-aud-pct="${CSS.escape(id)}"]`);
        if (pctEl) pctEl.textContent = `${pct}%`;
        if (id === '__master') mx?.setMaster?.(v);
        else mx?.setVolume?.(id, v);
      });
      box.addEventListener('dblclick', (e) => {
        const f = e.target.closest('[data-aud-fader]');
        if (f) {
          f.value = 100;
          f.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        const pgm = e.target.closest('[data-act="aud-pgm"]');
        if (pgm && !pgm.closest('[data-aud-amb="1"]')) {
          const mx = getMixer?.();
          const id = pgm.dataset.audId;
          if (mx && id && mx.sources.get(id)) {
            mx.setProgram(id, null, { save: true });
            tickDockAudio(box);
            toast?.(t('PGM voltou a seguir o palco.'));
          }
          return;
        }
        const cc = e.target.closest('[data-act="aud-cc"]');
        if (cc) {
          const mx = getMixer?.();
          const id = cc.dataset.audId;
          if (mx && id && typeof mx.soloCc === 'function') {
            mx.soloCc(id);
            tickDockAudio(box);
            toast?.(t('Legenda: só este canal vai para a legenda.'));
          }
        }
      });
    }
    box.onclick = (e) => {
      const b = e.target.closest('[data-act]');
      const sel = selectedScene();
      if (b) {
        const act = b.dataset.act;
        if (act === 'bind') {
          e.stopPropagation();
          const aid = b.dataset.bindId;
          const cont = b.dataset.bindCont === '1';
          if (learnKind === 'key' || e.shiftKey) {
            if (cont) { toast?.(t('Faders contínuos usam MIDI CC (0–127).'), 'warn'); return; }
            startDockHotkey(aid);
          } else {
            controls?.stopHotkeyLearn?.();
            learnKeyId = null;
            controls?.getMidi?.()?.startInlineLearn?.(aid);
            syncLearnBadges(box);
          }
          return;
        }
        if (act === 'lb-kind') {
          e.stopPropagation();
          controls?.getMidi?.()?.stopInlineLearn?.();
          controls?.stopHotkeyLearn?.();
          learnKeyId = null;
          setLearnMode(true, { kind: b.dataset.kind, rerender: true });
          return;
        }
        if (act === 'lb-midi-on') { e.stopPropagation(); controls?.getMidi?.()?.enable?.(); return; }
        if (act === 'lb-wiz') {
          e.stopPropagation();
          const q = buildDockWizardQueue(wizScope);
          if (!q.length) { toast?.(t('Nenhum controle encontrado nesse filtro.'), 'warn'); return; }
          controls?.getMidi?.()?.startInlineWizard?.(q);
          return;
        }
        if (act === 'lb-wiz-prev') { e.stopPropagation(); controls?.getMidi?.()?.stepInlineWizard?.(-1); return; }
        if (act === 'lb-wiz-skip') { e.stopPropagation(); controls?.getMidi?.()?.stepInlineWizard?.(1); return; }
        if (act === 'lb-wiz-stop') { e.stopPropagation(); controls?.getMidi?.()?.stopInlineWizard?.(); return; }
        if (act === 'lb-fix-conf') {
          e.stopPropagation();
          const n = controls?.getMidi?.()?.resolveConflicts?.() || 0;
          syncLearnBadges(box);
          toast?.(`${n} ${t('conflito(s) MIDI resolvido(s) (mantidos os controles globais).')}`, 'ok');
          return;
        }
        if (act === 'lb-clear-all') {
          e.stopPropagation();
          confirmDialog(t('Limpar TODOS os mapeamentos MIDI (Cenas, Fontes, GCs, Áudio, Mesa e Pad)?'), { ok: t('Limpar todos'), danger: true }).then((ok) => {
            if (!ok) return;
            controls?.getMidi?.()?.clearAllGlobal?.();
            syncLearnBadges(box);
          });
          return;
        }
        if (act === 'lb-open') {
          e.stopPropagation();
          if (learnKind === 'key') controls?.openHotkeys?.();
          else controls?.openMidi?.();
          return;
        }
        if (act === 'lb-done') { e.stopPropagation(); setLearnMode(false); return; }
        if (act === 'sc-mute') {
          e.stopPropagation();
          const scMute = findById(b.dataset.scId);
          if (scMute) toggleSceneMute(scMute);
          return;
        }
        if (act === 'gc-new') { e.stopPropagation(); gfx?.quickBanner?.(); return; }
        if (act === 'qgc-go') {
          e.stopPropagation();
          const inp = $('#sw-qgc-inp', box);
          fireQuickGc(inp?.value || '');
          return;
        }
        if (act === 'qgc-hist') {
          e.stopPropagation();
          const it = quickGcHistory[+b.dataset.qgcI];
          if (it) fireQuickGc(it.subtitle ? `${it.title} | ${it.subtitle}` : it.title);
          return;
        }
        if (act === 'gc-open') { e.stopPropagation(); gfx?.openGraphicsTab?.(); return; }
        if (act === 'gc-off') { e.stopPropagation(); if (S.activeBanner) toggleBanner(S.activeBanner); refreshGfx(); return; }
        if (act === 'gc-pin') {
          e.stopPropagation();
          if (!sel) return;
          const id = b.dataset.gcId;
          const pinned = sceneBannerMode(sel) === 'set' && sel.banner === id;
          setSceneBanner(sel, pinned ? 'keep' : 'set', id);
          return;
        }
        if (act === 'gc-edit') { e.stopPropagation(); gfx?.editBanner?.(b.dataset.gcId); return; }
        if (act === 'ov-wg') { e.stopPropagation(); gfx?.getWidgets?.()?.deckToggle?.(b.dataset.wgId); refreshGfx(); return; }
        if (act === 'ov-dsk') { e.stopPropagation(); gfx?.getDsk?.()?.toggle?.(+b.dataset.dskI, { cut: e.shiftKey }); refreshGfx(); return; }
        if (act === 'ov-cc') { e.stopPropagation(); gfx?.getCaptions?.()?.toggleShow?.(); refreshGfx(); return; }
        if (act === 'ov-clear') { e.stopPropagation(); gfx?.clearOverlays?.(); refreshGfx(); return; }
        if (act === 'aud-open') { e.stopPropagation(); openAudioTab?.(); return; }
        if (act === 'aud-active') { e.stopPropagation(); toggleAudActiveOnly(); return; }
        if (act === 'aud-mode') { e.stopPropagation(); setAudMode(audMode === 'vertical' ? 'horizontal' : 'vertical'); return; }
        if (act === 'aud-dim') {
          e.stopPropagation();
          const mx = getMixer?.();
          if (mx) { mx.setDim?.(!mx.dim); tickDockAudio(box); }
          return;
        }
        if (act === 'aud-pgm') {
          e.stopPropagation();
          const mx = getMixer?.();
          const id = b.dataset.audId;
          if (mx && id && mx.sources.get(id)) {
            mx.setProgram?.(id, !mx.isInProgram?.(id), { save: true });
            tickDockAudio(box);
          }
          return;
        }
        if (act === 'aud-mon') {
          e.stopPropagation();
          const mx = getMixer?.();
          const id = b.dataset.audId;
          if (mx && id && mx.sources.get(id)) {
            mx.setMonitor?.(id, !mx.isMonitored?.(id), { save: true });
            tickDockAudio(box);
          }
          return;
        }
        if (act === 'aud-solo') {
          e.stopPropagation();
          const mx = getMixer?.();
          const id = b.dataset.audId;
          const s = mx?.sources?.get(id);
          if (mx && s) {
            mx.setSolo?.(id, !s.solo);
            tickDockAudio(box);
          }
          return;
        }
        if (act === 'aud-cc') {
          e.stopPropagation();
          const mx = getMixer?.();
          const id = b.dataset.audId;
          if (mx && id && typeof mx.ccOf === 'function') {
            mx.setCc?.(id, !mx.ccOf(id));
            tickDockAudio(box);
          }
          return;
        }
        if (act === 'aud-ifb') {
          e.stopPropagation();
          const mx = getMixer?.();
          const id = b.dataset.audId;
          if (!mx || !id || !mx.sources.get(id)) return;
          const st = mx.ifbState?.(id);
          if (!st?.available) {
            toast?.(t('IFB sem destino ativo. Ligue o IFB no Intercom e conecte uma câmera.'), 'warn');
            return;
          }
          if (st.active) {
            if (st.manual) mx.setIfbSend?.(id, false);
            else mx.setIfbMute?.(id, true);
          } else {
            mx.setIfbMute?.(id, false);
            if (st.inProgram) mx.setIfbSend?.(id, false);
            else mx.setIfbSend?.(id, true);
          }
          tickDockAudio(box);
          return;
        }
        if (act === 'aud-send') {
          e.stopPropagation();
          const mx = getMixer?.();
          const id = b.dataset.audId;
          const bus = b.dataset.audBus;
          if (mx && id && bus && mx.sources.get(id)) {
            const next = !mx.getSend?.(id, bus);
            mx.setSend?.(id, bus, next);
            b.classList.toggle('on', next);
          }
          return;
        }
        if (act === 'aud-mute') {
          e.stopPropagation();
          const mx = getMixer?.();
          const id = b.dataset.audId;
          if (!mx || !id) return;
          if (id === '__master') mx.setMasterMuted?.(!mx.masterMuted);
          else if (id === 'host:mic') {
            if (toggleHostMic) toggleHostMic();
            else mx.setMuted?.(id, !mx.sources.get(id)?.muted);
          } else {
            mx.setMuted?.(id, !mx.sources.get(id)?.muted);
          }
          if (audActiveOnly) refreshAudio();
          else tickDockAudio(box);
          return;
        }
        if (act === 'enable-sw') {
          const sw = getSwitcher?.();
          if (sw?.setMode) sw.setMode(true);
          else $('#btn-switcher')?.click();
          return;
        }
        if (act === 'cut') {
          const sw = getSwitcher?.();
          if (S.switcher && sw?.take) sw.take('cut');
          else cutScene(findById(S.previewSceneId) || sel);
        } else if (act === 'auto') {
          const sw = getSwitcher?.();
          if (S.switcher && sw?.take) sw.take('mix');
          else autoScene(findById(S.previewSceneId) || sel);
        } else if (act === 'new') saveNew();
        else if (act === 'sc-undo') undoScene(sel);
        else if (act === 'addsrc') addSource(sel);
        else if (act === 'eye') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) toggleItemHidden(sel, +row.dataset.idx);
        } else if (act === 'lock') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) toggleItemLocked(sel, +row.dataset.idx);
        } else if (act === 'shadow') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) toggleItemShadow(sel, +row.dataset.idx);
        } else if (act === 'remsrc') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) removeSourceAt(sel, +row.dataset.idx);
        } else if (act === 'dupsrc') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) duplicateSource(sel, +row.dataset.idx);
        } else if (act === 'up' || act === 'down') {
          const row = e.target.closest('.osc-src');
          if (row && +row.dataset.idx >= 0) moveSource(sel, +row.dataset.idx, act === 'up' ? 1 : -1);
        } else if (sel) {
          if (act === 'rename') rename(sel);
          else if (act === 'bg') openSceneBgPicker(sel);
          else if (act === 'dup') duplicate(sel);
          else if (act === 'del') remove(sel);
          else if (act === 'layout') editComposition(sel);
        }
        return;
      }
      const gcCard = e.target.closest('.sw-gc-card');
      if (gcCard && !e.target.closest('[data-act]')) {
        const id = gcCard.dataset.gcId;
        if (!id) return;
        if (S.activeBanner === id) toggleBanner(id);
        else {
          if (S.activeBanner) toggleBanner(S.activeBanner);
          toggleBanner(id);
        }
        refreshGfx();
        return;
      }
      const srcRow = e.target.closest('.osc-src');
      if (srcRow && sel && +srcRow.dataset.idx >= 0) {
        const idx = +srcRow.dataset.idx;
        if (isEmptySlot(sel.stage?.[idx])) {
          pickExistingForSlot(sel, idx);
        } else {
          setSelectedSlot(sel.id, idx);
        }
        return;
      }
      const scRow = e.target.closest('.osc-scene');
      if (scRow) preview(+scRow.dataset.i);
    };
    box.ondblclick = (e) => {
      const scRow = e.target.closest('.osc-scene');
      if (!scRow || e.target.closest('[data-act]')) return;
      activateSceneCard(+scRow.dataset.i);
    };
    box.oncontextmenu = (e) => {
      const bindBtn = e.target.closest('[data-act="bind"]');
      if (bindBtn) {
        e.preventDefault();
        e.stopPropagation();
        const aid = bindBtn.dataset.bindId;
        const cont = bindBtn.dataset.bindCont === '1';
        if (learnKind === 'key' && !cont) {
          if (controls?.clearHotkey?.(aid)) toast?.(t('Atalho removido.'), 'info');
        } else {
          if (controls?.getMidi?.()?.clearMapping?.(aid)) toast?.(t('MIDI removido.'), 'info');
        }
        syncLearnBadges(box);
        return;
      }
      const dskBtn = e.target.closest('[data-act="ov-dsk"]');
      if (dskBtn) {
        e.preventDefault();
        e.stopPropagation();
        const di = +dskBtn.dataset.dskI;
        if (controls) {
          showCtxMenu(e.clientX, e.clientY, [
            { label: `${t('Configurar')} DSK ${di + 1}`, run: () => gfx?.getDsk?.()?.openConfig?.(di) },
            { sep: true },
            ...learnSubmenuItems(`overlay.dsk.${di}`),
          ]);
        } else {
          gfx?.getDsk?.()?.openConfig?.(di);
        }
        return;
      }
      const ovWg = e.target.closest('[data-act="ov-wg"]');
      if (ovWg && controls) {
        e.preventDefault();
        e.stopPropagation();
        showCtxMenu(e.clientX, e.clientY, learnSubmenuItems(`overlay.wg.${ovWg.dataset.wgId}`));
        return;
      }
      const ovCc = e.target.closest('[data-act="ov-cc"]');
      if (ovCc && controls) {
        e.preventDefault();
        e.stopPropagation();
        showCtxMenu(e.clientX, e.clientY, learnSubmenuItems('overlay.cc'));
        return;
      }
      const ovClr = e.target.closest('[data-act="ov-clear"]');
      if (ovClr && controls) {
        e.preventDefault();
        e.stopPropagation();
        showCtxMenu(e.clientX, e.clientY, learnSubmenuItems('overlay.clear'));
        return;
      }
      const gcCard = e.target.closest('.sw-gc-card');
      if (gcCard) {
        const bn = (S.banners || []).find((x) => x.id === gcCard.dataset.gcId);
        if (!bn) return;
        e.preventDefault();
        e.stopPropagation();
        openGcContextMenu(e, bn);
        return;
      }
      const srcRow = e.target.closest('.osc-src');
      if (srcRow && +srcRow.dataset.idx >= 0) {
        const sel = selectedScene();
        if (!sel) return;
        e.preventDefault();
        e.stopPropagation();
        setSelectedSlot(sel.id, +srcRow.dataset.idx);
        openSourceContextMenu(e, sel, +srcRow.dataset.idx);
        return;
      }
      const scRow = e.target.closest('.osc-scene');
      if (scRow) {
        const sc = list()[+scRow.dataset.i];
        if (!sc) return;
        e.preventDefault();
        e.stopPropagation();
        openSceneContextMenu(e, sc);
      }
    };
    // Arrastar fontes da lista: soltar em outra linha reordena z-order; soltar no monitor PRÉVIA coloca no slot.
    // Arrastar cards de cena em .sw-sc-grid: reordena as cenas (e atualiza Alt+1..9).
    let dragFromIdx = -1;
    box.ondragstart = (e) => {
      const scCard = e.target.closest('.sw-sc-card');
      if (scCard && !e.target.closest('button')) {
        dragSceneFromIdx = +scCard.dataset.i;
        dragFromIdx = -1;
        scCard.classList.add('dragging');
        try {
          e.dataTransfer.setData('application/x-castdeck-scene-idx', String(dragSceneFromIdx));
          e.dataTransfer.effectAllowed = 'move';
        } catch {}
        return;
      }
      const row = e.target.closest('.osc-src');
      if (!row || +row.dataset.idx < 0 || e.target.closest('button')) return;
      const sel = selectedScene();
      if (!sel) return;
      dragFromIdx = +row.dataset.idx;
      dragSceneFromIdx = -1;
      const srcId = row.dataset.src;
      row.classList.add('dragging');
      window.__cdDragPayload = { type: 'scene-src', srcId, fromIdx: dragFromIdx, sceneId: sel.id };
      try {
        e.dataTransfer.setData('application/x-castdeck-src', srcId);
        e.dataTransfer.setData('application/x-castdeck-src-idx', String(dragFromIdx));
        e.dataTransfer.effectAllowed = 'move';
      } catch {}
    };
    box.ondragend = () => {
      dragFromIdx = -1;
      dragSceneFromIdx = -1;
      window.__cdDragPayload = null;
      box.querySelectorAll('.osc-src.dragging,.osc-src.drag-over,.sw-sc-card.dragging,.sw-sc-card.drag-over').forEach((el) => el.classList.remove('dragging', 'drag-over'));
    };
    box.ondragover = (e) => {
      if (dragSceneFromIdx >= 0) {
        const scCard = e.target.closest('.sw-sc-card');
        if (!scCard || +scCard.dataset.i === dragSceneFromIdx) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        box.querySelectorAll('.sw-sc-card.drag-over').forEach((el) => { if (el !== scCard) el.classList.remove('drag-over'); });
        scCard.classList.add('drag-over');
        return;
      }
      if (dragFromIdx < 0) return;
      const row = e.target.closest('.osc-src');
      if (!row || +row.dataset.idx < 0 || +row.dataset.idx === dragFromIdx) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      box.querySelectorAll('.osc-src.drag-over').forEach((el) => { if (el !== row) el.classList.remove('drag-over'); });
      row.classList.add('drag-over');
    };
    box.ondragleave = (e) => {
      const scCard = e.target.closest('.sw-sc-card');
      if (scCard) scCard.classList.remove('drag-over');
      const row = e.target.closest('.osc-src');
      if (row) row.classList.remove('drag-over');
    };
    box.onkeydown = (e) => {
      if (e.target?.id === 'sw-qgc-inp') {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          fireQuickGc(e.target.value);
        } else if (e.key === 'Escape') {
          e.target.blur();
        } else {
          e.stopPropagation();
        }
      }
    };
    box.ondrop = (e) => {
      if (dragSceneFromIdx >= 0) {
        const scCard = e.target.closest('.sw-sc-card');
        if (!scCard) return;
        e.preventDefault();
        const toIdx = +scCard.dataset.i;
        const from = dragSceneFromIdx;
        dragSceneFromIdx = -1;
        box.querySelectorAll('.sw-sc-card.dragging,.sw-sc-card.drag-over').forEach((el) => el.classList.remove('dragging', 'drag-over'));
        if (from !== toIdx) reorderScene(from, toIdx);
        return;
      }
      const row = e.target.closest('.osc-src');
      if (!row || dragFromIdx < 0 || +row.dataset.idx < 0) return;
      e.preventDefault();
      const sel = selectedScene();
      const toIdx = +row.dataset.idx;
      const from = dragFromIdx;
      dragFromIdx = -1;
      window.__cdDragPayload = null;
      box.querySelectorAll('.osc-src.dragging,.osc-src.drag-over').forEach((el) => el.classList.remove('dragging', 'drag-over'));
      if (sel && from !== toIdx) reorderSource(sel, from, toIdx);
    };
  }

  function syncStageSceneFromStudio({ force = false, create = false } = {}) {
    if (applying) return;
    if (S.take !== null) return;
    const palco = create ? ensureStageScene() : list().find((x) => x.isStage);
    if (!palco) return;
    const sig = studioStageSig();
    if (!force && sig === lastStudioStageSig) return;
    lastStudioStageSig = sig;
    const custom = (S.brand.customLayouts || []).find((x) => x.id === S.layout);
    const oldById = new Map();
    (palco.stage || []).forEach((item, i) => {
      if (item?.id && !isEmptySlot(item)) oldById.set(item.id, { item, slot: palco.slots?.[i] });
    });
    const newStage = (S.stage || []).map((id) => {
      const s = S.sources.get(id);
      const prev = oldById.get(id)?.item;
      return { uid: prev?.uid || genUid(), id, label: s?.label || prev?.label || '', kind: s?.kind || prev?.kind || '' };
    });
    palco.stage = newStage;
    if (custom) {
      palco.layout = 'free';
      palco.slots = newStage.map((_, i) => cloneSlot(custom.slots?.[i] || newFreeSlot(i)));
    } else if (S.layout === 'free') {
      palco.layout = 'free';
      palco.slots = newStage.map((item, i) => cloneSlot(oldById.get(item.id)?.slot || newFreeSlot(i)));
    } else if (S.layout) {
      palco.layout = S.layout;
      palco.slots = [];
    }
    palco.solo = S.solo || null;
    const tv = thumbViews.get(palco.id);
    if (tv) tv.sig = '';
    if (palco.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      getSwitcher?.()?.refreshScenePreview?.(scenePayload(palco));
    }
    saveStudio();
    scheduleRender();
  }

  function onManualLayout() {
    if (applying) return;
    comp.clearScene();
    const palco = list().find((x) => x.isStage);
    if (palco) {
      S.brand.activeSceneId = palco.id;
      S.programSceneId = palco.id;
      syncStageSceneFromStudio({ force: true });
    }
  }

  function syncActive() {
    if (applying) return;
    if (S.take !== null) return;
    const palco = list().find((x) => x.isStage);
    const dockMode = getSwitcher?.()?.getDockMode?.();
    // Quando o usuário mexe no palco real em Fontes/Estúdio, a cena "Palco" sempre espelha ele.
    if (palco && (!S.switcher || dockMode === 'cams' || S.brand.activeSceneId === palco.id)) {
      syncStageSceneFromStudio();
      if (S.brand.activeSceneId !== palco.id) return;
    }
    const sc = list().find((x) => x.id === S.brand.activeSceneId);
    if (!sc || sc.isStage) return;
    ensureUids(sc);
    const hasNestedOrDup = (sc.stage || []).some((x) => isSceneRef(x) || x.hidden || isEmptySlot(x)) || new Set((sc.stage || []).map((x) => x.id)).size !== (sc.stage || []).length;
    if (sc.layout === 'free' || hasNestedOrDup) {
      // Cenas posicionadas manualmente (layout livre), com itens ocultos, duplicados ou aninhados
      // NÃO devem ter stage/slots sobrescritos por mudanças externas em S.stage/S.layout.
      // Também NÃO sobrescrevemos sc.banner aqui: a vinculação de GC é explícita (botão/menu GC da cena).
      const tv = thumbViews.get(sc.id);
      if (tv) tv.sig = '';
      saveStudio();
      scheduleRender();
      return;
    }
    const oldSlots = new Map();
    if (sc.layout === 'free' && Array.isArray(sc.slots)) {
      (sc.stage || []).forEach((item, i) => {
        if (sc.slots[i]) oldSlots.set(item.id, { ...sc.slots[i] });
      });
    }
    const newStage = (S.stage || []).map((id) => {
      const s = S.sources.get(id);
      return { uid: genUid(), id, label: s?.label || '', kind: s?.kind || '' };
    });
    sc.stage = newStage;
    if (sc.layout === 'free') {
      sc.slots = newStage.map((item, i) => oldSlots.get(item.id) || newFreeSlot(i));
      const payload = scenePayload(sc);
      comp.setSceneFree(payload.sceneSlots, payload.sceneIds, { kind: 'cut', ms: 0, keys: payload.sceneKeys });
      comp.setNoShadowIds?.(payload.noShadowIds);
    } else if (S.layout && !String(S.layout).startsWith('c-')) {
      sc.layout = S.layout;
    }
    sc.solo = S.solo || null;
    const tv = thumbViews.get(sc.id);
    if (tv) tv.sig = '';
    if (sc.id === S.previewSceneId && S.switcher && S.pvwMode === 'scene') {
      getSwitcher?.()?.refreshScenePreview?.(scenePayload(sc));
    }
    saveStudio();
    scheduleRender();
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 120);
  }

  function ensureStageScene() {
    const arr = list();
    let palco = arr.find((s) => s.isStage);
    if (!palco) {
      palco = arr.find((s) => String(s.name || '').trim().toLowerCase() === 'palco');
      if (palco) palco.isStage = true;
    }
    if (!palco) {
      palco = { ...capture(t('Palco')), id: 'sc-palco', isStage: true };
      arr.unshift(palco);
    }
    return palco;
  }

  function ensure() {
    const arr = list();
    if (!arr.length) {
      arr.push({ ...capture(t('Palco')), id: 'sc-palco', isStage: true });
      for (const q of (S.brand.quickScenes || [])) {
        if (!q) continue;
        const custom = (S.brand.customLayouts || []).find((x) => x.id === q.layout);
        arr.push({
          id: genId(),
          name: q.name,
          layout: custom ? 'free' : q.layout,
          slots: custom ? custom.slots.map((s) => ({ x: s.x, y: s.y, w: s.w, h: s.h })) : [],
          stage: (q.stage || []).map((x) => ({ uid: genUid(), id: x.id, label: x.label || '', kind: x.kind || '' })),
          solo: q.solo || null,
          banner: q.banner || null,
        });
      }
    } else {
      ensureStageScene();
    }
    arr.forEach(ensureUids);
    lastStudioStageSig = studioStageSig();
    if (!S.brand.activeSceneId || !arr.some((s) => s.id === S.brand.activeSceneId)) S.brand.activeSceneId = arr[0].id;
    S.programSceneId = S.brand.activeSceneId;
    if (!S.previewSceneId || !arr.some((s) => s.id === S.previewSceneId)) S.previewSceneId = arr[0].id;
    comp.getNestedScene = (sceneId) => scenePayload(findById(sceneId));
    const activeSc = findById(S.programSceneId);
    if (activeSc) {
      const payload = scenePayload(activeSc);
      comp.sceneBg = payload.sceneBg ? { ...payload.sceneBg } : null;
      if (payload.freeScene && payload.sceneSlots.length) {
        comp.setSceneFree(payload.sceneSlots, payload.sceneIds, { kind: 'cut', ms: 0, keys: payload.sceneKeys });
      }
      comp.setNoShadowIds?.(payload.noShadowIds);
    }
    saveStudio();
  }

  function mount() {
    ensure();
    render();
    const sw = getSwitcher?.();
    if (S.switcher && sw?.refresh) {
      const pvwSc = findById(S.previewSceneId);
      if (pvwSc && pvwSc.id !== S.programSceneId && S.take === null) sw.setPreviewScene(scenePayload(pvwSc));
      else sw.refresh();
    }
    window.addEventListener('pointerdown', (e) => {
      if (ctxMenuEl && !ctxMenuEl.contains(e.target)) closeCtxMenu();
    }, true);
    window.addEventListener('scroll', closeCtxMenu, true);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ctxMenuEl) { closeCtxMenu(); return; }
      if (e.defaultPrevented) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.modal-back')) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !e.repeat && e.key.toLowerCase() === 'z') {
        if (isRebound?.('pscene.undo')) return;
        const sc = selectedScene();
        if (sc && (undoStacks.get(sc.id) || []).length) {
          e.preventDefault();
          e.stopPropagation();
          undoScene(sc);
        }
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat) {
        const m = /^Digit([1-9])$/.exec(e.code || '') || /^Numpad([1-9])$/.exec(e.code || '');
        const n = m ? +m[1] : (/^[1-9]$/.test(e.key) ? +e.key : 0);
        if (n >= 1 && n <= 9) {
          const sc = list()[n - 1];
          if (!sc) return;
          const aid = e.shiftKey ? 'pscene.cut.' + sc.id : 'pscene.preview.' + sc.id;
          if (isRebound?.(aid)) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) cut(n - 1);
          else preview(n - 1);
        }
      }
    });
  }

  // Garante que uma fonte recém-criada entre na lista de Fontes da cena alvo (sem duplicar).
  function ensureSourceInScene(sceneOrId, srcId) {
    if (!srcId || !S.sources.has(srcId)) return -1;
    const sc = typeof sceneOrId === 'string' ? findById(sceneOrId) : (sceneOrId || selectedScene());
    if (!sc) return -1;
    ensureUids(sc);
    const existing = (sc.stage || []).findIndex((x) => x.id === srcId);
    if (existing >= 0) {
      selectedSlot = { sceneId: sc.id, idx: existing };
      onSelectChange?.(selectedSlot);
      render();
      return existing;
    }
    const newIdx = appendSource(sc, srcId);
    if (newIdx >= 0) {
      selectedSlot = { sceneId: sc.id, idx: newIdx };
      onSelectChange?.(selectedSlot);
      afterSceneEdit(sc);
    }
    return newIdx;
  }

  return {
    mount,
    render: () => render(),
    renderDock,
    renderThumbs,
    refreshAudio,
    ensure,
    apply: applyScene,
    cut,
    preview,
    saveNew,
    capture,
    list,
    resolveIds,
    syncActive,
    toggleSource,
    moveSource,
    addSource,
    ensureSourceInScene,
    appendNestedScene,
    duplicateSource,
    removeSourceAt,
    pruneSource,
    pruneSceneOrphans,
    toggleItemHidden,
    toggleItemLocked,
    moveScene,
    reorderScene,
    setSceneTrans,
    clearSceneSources,
    transformItem,
    moveSourceExtreme,
    pushUndo,
    undoScene,
    hasPreviewDirty: (sceneId) => !!previewDirtySceneId && (!sceneId || previewDirtySceneId === sceneId),
    openMonitorContextMenu,
    openSceneContextMenu,
    openSourceContextMenu,
    closeCtxMenu,
    editComposition,
    rename,
    duplicate,
    remove,
    replaceSlotSource,
    placeSourceAtPoint,
    swapSlotPositions,
    reorderSource,
    toggleFullscreenItem,
    toggleSceneMute,
    isLearnMode: () => learnMode,
    setLearnMode,
    toggleLearnMode,
    setSceneBg,
    openSceneBgPicker,
    ensureStageScene,
    onManualLayout,
    isApplying: () => applying,
    syncStageSceneFromStudio,
    wouldCycle,
    selectedScene,
    cutScene,
    autoScene,
    getPreviewPayload: () => scenePayload(findById(S.previewSceneId) || selectedScene()),
    getProgramPayload: () => scenePayload(findById(S.programSceneId)),
    getPayloadById: (id) => scenePayload(findById(id)),
    getProgramName: () => nameOf(S.programSceneId),
    list,
    preview,
    activateById: (id, { cut = false } = {}) => {
      const sc = findById(id);
      if (!sc) return false;
      if (cut) cutScene(sc);
      else autoScene(sc);
      return true;
    },
    getEditableScene,
    ensureFreeForDirectEdit,
    updateSlotLive,
    getSelectedSlot,
    setSelectedSlot,
    itemLabel,
    takePreviewScene,
    revertScene,
    refreshGfx,
    setSceneBanner,
  };
}

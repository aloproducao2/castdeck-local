// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Mesa de corte (modo OBS/vMix/ATEM): PRÉVIA | transição | PROGRAMA lado a lado, barra de fontes com miniaturas
// ao vivo (multiview), CORTE seco, AUTO (dissolve), T-bar arrastável e FTB (fade to black).
//
//  - S.take: o que está no ar. null = "Cena" (o palco com o layout atual, como no modo Estúdio);
//    um id de fonte = essa fonte em tela cheia (com marca, GC, letreiro e widgets por cima).
//  - S.pvw: o que está na prévia (mesma convenção). Ao cortar, prévia e programa trocam de lugar, como no vMix.
//  - O palco continua valendo para o áudio: cortar para outra câmera não silencia quem está falando no palco.
//  - Tally: câmeras remotas (celular pelo QR) recebem 'tally' para acender a borda vermelha/verde.
//  - Cores como em qualquer mesa broadcast: vermelho = no ar, verde = prévia.
import { PreviewView, drawFramed } from './compositor.js';
import { icons } from '../ui.js';

const SCENE = '__scene__';
const KEY = 'castdeck.switcher';
const MS_OPTS = [300, 500, 1000];
const BUS_KINDS = new Set(['camera', 'screen', 'media', 'image', 'uvc']);

export function createSwitcher({ S, comp, $, esc, toast, sendControl, onIngestTally, onAir, onPreview, toggleStage, addCamera, onMode, onDockChange, openFx, fxActive, toggleCohost, isCohost, getScenePreview, getProgramSceneName, getProgramScenePreview, hasPreviewDirty, onTakeScene, onRevertScene, isRebound }) {
  let pref = {};
  try {
    pref = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch { }
  S.switcher = !!pref.on;
  S.transMs = MS_OPTS.includes(pref.ms) ? pref.ms : 500;
  S.take = null;
  S.pvw = null;
  S.pvwMode = 'scene'; // começa em Cenas ('scene' = cena de produção na prévia | 'source' = fonte única em tela cheia)
  S.ftb = false;
  let preview = null;
  let fadeWas = false; // para reabilitar CUT/AUTO quando a transição termina
  let swapSnap = null; // estado anterior à última troca da T-bar para desfazer com precisão
  const tallySent = new Map(); // guestId -> 'pgm' | 'pvw' | ''
  // T-bar: rest = ponta onde a alavanca está parada (0 = em cima, 1 = embaixo). Cada transição leva para a outra ponta.
  const tb = { rest: 1, pos: 1, drag: false, started: false, anim: false, from: 1, to: 0 };
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ on: S.switcher, ms: S.transMs }));
    } catch { }
  };
  const t = (s) => window.CDi18n?.t(s) ?? s;

  // fontes na ordem da barra: suas câmeras primeiro, depois convidados/câmeras remotas, telas e mídias
  function busList() {
    const rank = (s) => (s.kind === 'camera' ? (s.ownerId === 'host' ? 0 : 1) : s.kind === 'screen' ? 2 : 3);
    const bg = S.brand?.background;
    const bgVideo = bg?.type === 'video' ? bg.value : '';
    // mesma ordem dos bastidores (S.bsOrder, a que o usuário arrasta); fontes novas sem posição vão ao fim pela ordem antiga
    const pos = (s) => { const i = (S.bsOrder || []).indexOf(s.id); return i < 0 ? Infinity : i; };
    return [...S.sources.values()].filter((s) => BUS_KINDS.has(s.kind) && s.id !== bgVideo).sort((a, b) => pos(a) - pos(b) || rank(a) - rank(b));
  }
  const toPreviewData = (sc) => sc ? {
    take: null,
    stage: sc.stage || [],
    layout: sc.layout || null,
    solo: sc.solo !== undefined ? sc.solo : null,
    freeScene: !!sc.freeScene,
    sceneSlots: sc.sceneSlots || [],
    sceneIds: sc.sceneIds || [],
    sceneKeys: sc.sceneKeys || [],
    sceneBg: sc.sceneBg !== undefined ? sc.sceneBg : null,
  } : { take: null, stage: null, layout: null, solo: undefined, freeScene: false, sceneSlots: [], sceneIds: [], sceneKeys: [], sceneBg: undefined };

  const label = (id, isPvw = false) => {
    if (isPvw && S.pvwMode === 'scene') {
      const sc = getScenePreview?.();
      if (sc?.name) return `Cena: ${sc.name}`;
    }
    if (id) return S.sources.get(id)?.label || 'Fonte';
    if (!isPvw) {
      const pgmName = getProgramSceneName?.();
      if (pgmName) return `Cena: ${pgmName}`;
    }
    const solo = S.solo ? S.sources.get(S.solo)?.label : '';
    return solo ? `Cena (solo: ${solo})` : 'Cena (palco)';
  };
  const programFps = () => Math.max(1, Number(S.system?.presets?.[S.preset]?.fps) || 30);

  const DOCK_KEY = 'castdeck.swDock';
  let dockMode = 'scenes'; // 'scenes' = Cenas OBS com miniaturas ao vivo | 'cams' = strip de câmeras/fontes (backstage)
  try {
    const savedDock = localStorage.getItem(DOCK_KEY);
    if (savedDock === 'cams' || savedDock === 'scenes') dockMode = savedDock;
  } catch { }
  const saveDock = () => { try { localStorage.setItem(DOCK_KEY, dockMode); } catch { } };

  function applyDockMode(mode) {
    if (mode === 'cams' || mode === 'scenes') dockMode = mode;
    saveDock();
    const studio = $('.studio');
    studio?.classList.toggle('sw-dock-scenes', S.switcher && dockMode === 'scenes');
    studio?.classList.toggle('sw-dock-cams', S.switcher && dockMode === 'cams');
    const dock = $('#sw-obs-dock');
    if (dock) dock.hidden = !S.switcher || dockMode !== 'scenes';
    for (const b of document.querySelectorAll('#sw-dock-seg [data-dock]')) {
      const active = b.dataset.dock === dockMode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    const help = $('#sw-bus-help');
    if (help) {
      help.textContent = dockMode === 'scenes'
        ? 'Clique na cena = prévia · duplo clique = no ar · arraste na prévia p/ mover/redimensionar'
        : 'Clique na miniatura = prévia · duplo clique = corte direto · botão direito = ações';
    }
    const learnBtn = $('#sw-learn-btn');
    if (learnBtn) learnBtn.hidden = dockMode !== 'scenes';
    onDockChange?.(dockMode);
  }

  function mount() {
    // monitor de PRÉVIA, à esquerda do PROGRAMA (mesmo tamanho, como no vMix e no Studio Mode do OBS)
    $('#sw-pvw-box').innerHTML = `
      <div class="sw-pvw" title="Prévia: arraste para trocar fontes de lugar, duplo clique = solo, ou solte uma fonte aqui">
        <canvas id="sw-pvw-canvas"></canvas>
        <div class="dropmark" id="sw-pvw-dropmark" hidden></div>
        <span class="sw-tag pvw">PRÉVIA</span>
        <span class="sw-mon-name" id="sw-pvw-name"></span>
        <button class="mon-fs" data-fs="pvw" title="Tela cheia da prévia" data-tip="Tela cheia da prévia" aria-label="Tela cheia da prévia">${icons.expand}</button>
      </div>`;
    // coluna de transição entre os dois monitores
    $('#sw-tcol').innerHTML = `
      <button class="sw-cut" id="sw-cut" title="Corte seco: a prévia entra no ar na hora (Espaço ou Enter)">CORTE<small>Espaço ␣</small></button>
      <button class="sw-auto" id="sw-auto" title="Transição suave (dissolve) da prévia para o ar (T)">AUTO<small>T</small></button>
      <div class="sw-tbar" id="sw-tbar" title="T-bar: arraste até a outra ponta para fazer a transição na mão" role="slider" aria-label="T-bar" aria-valuemin="0" aria-valuemax="100" tabindex="0">
        <div class="sw-tbar-track"><div class="sw-tbar-fill" id="sw-tbar-fill"></div><div class="sw-tbar-handle" id="sw-tbar-handle"></div></div>
      </div>
      <div class="sw-ms" id="sw-ms" role="group" aria-label="Duração do AUTO">${MS_OPTS.map((ms) => `<button data-ms="${ms}">${ms < 1000 ? String(ms / 1000).replace('.', ',') : '1'}s</button>`).join('')}</div>
      <button class="sw-ftb" id="sw-ftb" title="Fade to black: escurece o programa inteiro (gráficos inclusive). Clique de novo para voltar">FTB</button>
      <button class="sw-dtv" id="sw-dtv" type="button" hidden title="Diretor automático das Câmeras Automáticas ativo — clique para desligar tudo">● DTV AUTO</button>`;
    // A lista de fontes é o backstage agrupado. Não existe uma segunda barra de miniaturas.
    $('#switcher').innerHTML = `
      <div class="sw-bus-head">
        <div class="sw-dock-seg" id="sw-dock-seg" role="group" aria-label="Visualização da mesa">
          <button type="button" data-dock="scenes" class="${dockMode === 'scenes' ? 'active' : ''}" aria-pressed="${dockMode === 'scenes'}" title="Cenas com miniaturas ao vivo e lista de fontes (estilo OBS)">Cenas</button>
          <button type="button" data-dock="cams" class="${dockMode === 'cams' ? 'active' : ''}" aria-pressed="${dockMode === 'cams'}" title="Miniaturas de todas as câmeras e fontes do estúdio">Fontes</button>
        </div>
        <button type="button" class="btn sm ghost sw-learn-toggle" id="sw-learn-btn" ${dockMode === 'scenes' ? '' : 'hidden'} aria-pressed="false" title="Cadastrar MIDI ou atalhos de teclado direto em Cenas, Fontes, GCs e Áudio">🎹 MIDI / Atalhos</button>
        <span class="sw-help" id="sw-bus-help" title="Atalhos: Shift+número = corte direto · Espaço corta · T dissolve · Shift+F tela cheia">${dockMode === 'scenes' ? 'Clique na cena = prévia · duplo clique = no ar · arraste na prévia p/ mover/redimensionar' : 'Clique na miniatura = prévia · duplo clique = corte direto · botão direito = ações'}</span>
        <span class="sw-help-touch">Toque = prévia · toque duplo = no ar</span>
        <span class="sw-legend"><i class="lg pgm"></i>No ar <i class="lg pvw"></i>Prévia</span>
        <button class="btn sm ghost" id="sw-scene" type="button" title="Cena: prévia do palco/layout; duplo clique corta para a Cena">Cena</button>
        <button class="btn sm ghost icon sw-fs" data-fs="wall" data-label="Tela cheia" title="Mesa inteira em tela cheia (Shift+F)" data-tip="Mesa inteira em tela cheia (Shift+F)" aria-label="Tela cheia">${icons.expand}</button>
      </div>`;
    $('#sw-dock-seg')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dock]');
      if (!b) return;
      applyDockMode(b.dataset.dock);
      if (e.detail) b.blur();
    });
    $('#sw-learn-btn')?.addEventListener('click', (e) => {
      window.__castdeck?.productionScenes?.toggleLearnMode?.();
      if (e.detail) e.currentTarget.blur();
    });
    preview = new PreviewView(comp, $('#sw-pvw-canvas'), { fps: programFps() });
    // e.detail > 0 = clique/ponteiro; teclado mantém o foco para a ativação nativa.
    $('#sw-scene').onclick = (e) => { setPreview(null); if (e?.detail) e.currentTarget.blur(); };
    $('#sw-scene').ondblclick = (e) => { cutTo(null); if (e?.detail) e.currentTarget.blur(); };
    $('#sw-cut').onclick = (e) => { take('cut'); if (e.detail) e.currentTarget.blur(); };
    $('#sw-auto').onclick = (e) => { take('mix'); if (e.detail) e.currentTarget.blur(); };
    $('#sw-ftb').onclick = (e) => { setBlack(!S.ftb); if (e?.detail) e.currentTarget.blur(); };
    $('#sw-ms').onclick = (e) => {
      const b = e.target.closest('[data-ms]');
      if (!b) return;
      S.transMs = +b.dataset.ms;
      save();
      refresh();
      if (e.detail) b.blur();
    };
    bindTbar();

    window.addEventListener('keydown', onKey);
    setMode(S.switcher, { silent: true });
  }

  function onKey(e) {
    if (e.defaultPrevented) return;
    if (!S.switcher || tb.drag || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat) return; // segurar Espaço/Enter/T não pode alternar o PGM repetidamente
    const el = e.target;
    if (el?.closest?.('input, textarea, select, [contenteditable="true"], .modal-back')) return;
    // Deixa botões/links receberem Espaço/Enter nativos (AUTO, cartões, Adicionar câmera).
    // Os cliques de mouse dão blur nesses controles para os atalhos globais continuarem valendo.
    if (el?.closest?.('button, a, [role="button"], [role="link"], [role="menuitem"]')) return;
    if (document.querySelector('.modal-back')) return;
    const m = /^Digit(\d)$/.exec(e.code) || /^Numpad(\d)$/.exec(e.code);
    if (m) {
      const n = +m[1];
      const id = n === 0 ? null : busList()[n - 1]?.id;
      if (n !== 0 && !id) return;
      if (e.shiftKey && id && isRebound?.('source.pgm.' + id)) return;
      if (!e.shiftKey && id && isRebound?.('source.preview.' + id)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) cutTo(id);
      else setPreview(id);
    } else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (isRebound?.('pgm.cut')) return;
      e.preventDefault();
      e.stopPropagation();
      take('cut');
    } else if (e.code === 'KeyT') {
      if (isRebound?.('pgm.auto')) return;
      e.preventDefault();
      e.stopPropagation();
      take('mix');
    }
  }

  function setMode(on, { silent = false } = {}) {
    S.switcher = !!on;
    save();
    const studio = $('.studio');
    studio?.classList.toggle('sw-on', S.switcher);
    studio?.classList.toggle('sw-dock-scenes', S.switcher && dockMode === 'scenes');
    studio?.classList.toggle('sw-dock-cams', S.switcher && dockMode === 'cams');
    $('#switcher').hidden = !S.switcher;
    const dock = $('#sw-obs-dock');
    if (dock) dock.hidden = !S.switcher || dockMode !== 'scenes';
    $('#sw-pvw-box').hidden = !S.switcher;
    $('#sw-tcol').hidden = !S.switcher;
    $('#btn-switcher')?.setAttribute('aria-pressed', String(S.switcher));
    if (!S.switcher) {
      // de volta ao modo Estúdio: o programa volta a ser o palco, sem dissolve pela metade nem tela preta esquecida
      const prev = S.take;
      S.take = null;
      S.pvw = null;
      S.pvwMode = 'source';
      swapSnap = null;
      comp.take = null;
      comp.endMix();
      tb.drag = tb.started = tb.anim = false;
      tb.pos = tb.rest;
      if (S.ftb) setBlack(false);
      onAir(prev);
      if (prev && !silent) {
        toast(`Mesa desligada: "${label(prev)}" saiu do ar; o PGM voltou para a ${label(null)}.`, 'ok');
      }
    } else {
      dockMode = 'scenes';
      saveDock();
      studio?.classList.toggle('sw-dock-scenes', true);
      studio?.classList.toggle('sw-dock-cams', false);
      if (dock) dock.hidden = false;
      for (const b of document.querySelectorAll('#sw-dock-seg [data-dock]')) {
        const active = b.dataset.dock === 'scenes';
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      }
      const learnBtn = $('#sw-learn-btn');
      if (learnBtn) learnBtn.hidden = false;
      const pvwSc = getScenePreview?.();
      if (pvwSc) {
        S.pvw = null;
        S.pvwMode = 'scene';
        preview.set(toPreviewData(pvwSc));
      } else {
        S.pvw = S.pvw ?? busList().find((s) => s.id !== S.take && s.kind === 'camera')?.id ?? null;
        S.pvwMode = S.pvw ? 'source' : 'scene';
        preview.set(S.pvw ? { take: S.pvw } : toPreviewData(pvwSc));
      }
      if (!silent) toast('Mesa de corte ligada em Cenas: escolha a prévia e corte com Espaço (ou T para dissolver).', 'ok');
    }
    onMode?.(S.switcher);
    refresh();
    syncTally();
  }

  function setPreviewScene(sceneData) {
    S.pvw = null;
    S.pvwMode = 'scene';
    preview?.set(toPreviewData(sceneData || getScenePreview?.()));
    refresh();
    onPreview?.();
    syncTally();
  }

  function setPreview(id) {
    if (id && !S.sources.has(id)) return;
    if (id === null) {
      setPreviewScene(getScenePreview?.());
      return;
    }
    S.pvw = id;
    S.pvwMode = 'source';
    preview?.set({ take: id });
    refresh();
    onPreview?.();
    syncTally();
  }

  function refreshScenePreview(sceneData) {
    if (!S.switcher || S.pvwMode !== 'scene') return;
    preview?.set(toPreviewData(sceneData || getScenePreview?.()));
    refresh();
    syncTally();
  }

  function setPreviewFps(fps) {
    preview?.setFps(fps);
  }

  // Nenhuma troca nova enquanto qualquer transição (AUTO ou T-bar) estiver em andamento.
  // No modo OBS (cena na prévia), permite cortar se há fonte única no ar OU outra cena na prévia.
  const canTake = () => {
    if (!S.switcher || comp.fade) return false;
    if (S.pvwMode === 'scene' && onTakeScene) {
      const pvwSc = getScenePreview?.();
      if (!pvwSc) return S.take !== null || comp.take != null;
      const dirty = !!hasPreviewDirty?.(pvwSc.id);
      const outOfSync = S.take !== null || comp.take != null || !!S.solo || !!comp.solo || (!!pvwSc.freeScene !== !!comp.freeScene);
      return dirty || outOfSync || pvwSc.id !== S.programSceneId;
    }
    return S.pvw !== S.take && (!S.pvw || S.sources.has(S.pvw));
  };

  // prévia vai ao ar e o que estava no ar volta para a prévia
  function swap(kind, ms = 0) {
    const prevTake = S.take;
    const prevPvw = S.pvw;
    const prevPvwMode = S.pvwMode;
    const prevProgramSceneId = S.programSceneId;
    const prevPreviewSceneId = S.previewSceneId;
    swapSnap = {
      take: prevTake,
      pvw: prevPvw,
      pvwMode: prevPvwMode,
      programSceneId: prevProgramSceneId,
      previewSceneId: prevPreviewSceneId,
      kind: prevPvwMode === 'scene' ? 'scene' : 'source',
    };

    if (S.pvwMode === 'scene' && onTakeScene) {
      const ok = onTakeScene(kind, ms, { prevTake });
      if (ok === false) { swapSnap = null; return; }
      S.take = null;
      comp.take = null;
      if (prevTake !== null) {
        S.pvw = prevTake;
        S.pvwMode = 'source';
        preview?.set({ take: prevTake });
      } else {
        S.pvw = null;
        S.pvwMode = 'scene';
        preview?.set(toPreviewData(getScenePreview?.()));
      }
      onAir(prevTake);
      refresh();
      onPreview?.();
      syncTally();
      return;
    }

    const next = S.pvw;
    const prev = S.take;
    comp.transition(kind, ms);
    S.take = next;
    comp.take = next;
    if (prev !== null) {
      S.pvw = prev;
      S.pvwMode = 'source';
      preview?.set({ take: prev });
    } else {
      // Estava em uma Cena e cortou para fonte única: a Cena que saiu do ar vai para a PRÉVIA.
      S.pvw = null;
      S.pvwMode = 'scene';
      if (S.programSceneId) S.previewSceneId = S.programSceneId;
      preview?.set(toPreviewData(getProgramScenePreview?.() || getScenePreview?.()));
    }
    onAir(prev);
    refresh();
    onPreview?.();
    syncTally();
  }

  // corte/dissolve pelos botões ou teclado
  function take(kind = 'cut') {
    if (S.pvwMode === 'source' && S.pvw && !S.sources.has(S.pvw)) {
      S.pvw = null;
      S.pvwMode = 'scene';
    }
    if (!canTake()) return;
    const mix = kind === 'mix';
    swap(mix ? 'mix' : 'cut', mix ? S.transMs : 0);
    if (mix) {
      // a T-bar acompanha o AUTO até a outra ponta, como numa mesa física motorizada
      tb.from = tb.rest;
      tb.to = 1 - tb.rest;
      tb.rest = tb.to;
      tb.anim = true;
    } else {
      // CORTE seco: nunca deixa animação residual da T-bar rodar junto
      tb.anim = false;
      tb.pos = tb.rest;
    }
    const btn = $(mix ? '#sw-auto' : '#sw-cut');
    btn?.classList.remove('flash');
    void btn?.offsetWidth;
    btn?.classList.add('flash');
  }

  function cutTo(id) {
    if (id && !S.sources.has(id)) return;
    if (id === null) {
      setPreviewScene(getScenePreview?.());
      take('cut');
      return;
    }
    if (id === S.take) return;
    S.pvw = id;
    S.pvwMode = 'source';
    take('cut');
  }

  // ---------- T-bar ----------
  function bindTbar() {
    const bar = $('#sw-tbar');
    const track = bar.querySelector('.sw-tbar-track');
    const posAt = (e) => {
      const r = track.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    };
    const move = (e) => {
      if (!tb.drag) return;
      tb.pos = posAt(e);
      const p = Math.abs(tb.pos - tb.rest);
      if (!tb.started) {
        // Já existe uma transição manual parada no meio: continua dela, sem trocar PGM/prévia de novo.
        if (comp.fade?.manual) {
          tb.started = true;
          comp.setMix(p);
          return;
        }
        if (p < 0.03 || !canTake()) return;
        tb.started = true;
        swap('manual');
      }
      comp.setMix(p);
    };
    bar.onpointerdown = (e) => {
      if (!S.switcher || (comp.fade && !comp.fade.manual)) return;
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      tb.drag = true;
      tb.started = false;
      tb.anim = false;
      move(e);
    };
    bar.onpointermove = move;
    const up = () => {
      if (!tb.drag) return;
      tb.drag = false;
      if (!tb.started) return (tb.pos = tb.rest);
      tb.started = false;
      const p = comp.fade?.p ?? 1;
      if (p >= 0.97) {
        comp.endMix();
        tb.rest = tb.pos = 1 - tb.rest;
      } else if (p <= 0.08) revert();
      // Soltou no meio: o T-bar FICA onde o operador deixou, como numa mesa física.
      // A transição manual continua parada nessa posição; o próximo arrasto retoma dali.
    };
    bar.onpointerup = up;
    bar.onpointercancel = up;
    bar.onkeydown = (e) => {
      // teclado/acessibilidade: setas também levam a T-bar até a outra ponta (= AUTO)
      if (/^Arrow(Up|Down)$/.test(e.key)) {
        e.preventDefault();
        take('mix');
      }
    };
  }

  // T-bar voltou para perto da ponta de partida: desfaz a troca (nada foi ao ar)
  function revert() {
    comp.endMix();
    const snap = swapSnap;
    swapSnap = null;
    const was = S.take;
    if (snap) {
      if (snap.kind === 'scene' && onRevertScene) {
        onRevertScene(snap);
      }
      S.take = snap.take;
      comp.take = snap.take;
      S.pvw = snap.pvw;
      S.pvwMode = snap.pvwMode;
      S.previewSceneId = snap.previewSceneId;
      if (snap.pvwMode === 'scene') preview?.set(toPreviewData(getScenePreview?.()));
      else preview?.set({ take: snap.pvw });
    } else {
      const back = S.pvw;
      S.take = back;
      comp.take = back;
      S.pvw = was;
      preview?.set({ take: was });
    }
    comp.snap = true;
    comp.cutSeq++;
    tb.pos = tb.rest;
    onAir(was);
    refresh();
    onPreview?.();
    syncTally();
  }

  function setBlack(on) {
    S.ftb = !!on;
    comp.setBlack(S.ftb);
    $('#sw-ftb')?.classList.toggle('on', S.ftb);
    $('.studio')?.classList.toggle('sw-black', S.ftb);
  }

  // fonte removida (convidado saiu, câmera desligada): o programa volta para a Cena
  function sourceGone(id) {
    let changed = false;
    if (S.take === id) {
      S.take = null;
      comp.take = null;
      comp.transition('cut');
      changed = true;
    }
    if (S.pvw === id) {
      S.pvw = null;
      S.pvwMode = 'scene';
      preview?.set(toPreviewData(getScenePreview?.()));
      changed = true;
    }
    if (changed) onAir(id);
    tallySent.delete(id.split(':')[0]);
    refresh();
  }

  function refresh() {
    if (!S.switcher) return;
    const nm = $('#sw-pvw-name');
    const pvwDirty = S.pvwMode === 'scene' && !!hasPreviewDirty?.(S.previewSceneId);
    if (nm) nm.textContent = label(S.pvw, true) + (pvwDirty ? ` • ${t('Editada')}` : '');
    const pvwBox = nm?.closest?.('.sw-pvw-box') || $('.sw-pvw');
    if (pvwBox) pvwBox.classList.toggle('is-dirty', pvwDirty);
    const pn = $('#sw-pgm-name');
    if (pn) pn.textContent = label(S.take, false);
    for (const b of document.querySelectorAll('#sw-ms [data-ms]')) b.classList.toggle('active', +b.dataset.ms === S.transMs);
    const ready = canTake();
    const cut = $('#sw-cut');
    const auto = $('#sw-auto');
    if (cut) {
      cut.disabled = !ready;
      cut.title = ready ? 'Corte seco: a prévia entra no ar na hora (Espaço ou Enter)' : 'Corte indisponível durante a transição ou sem prévia diferente';
    }
    if (auto) {
      auto.disabled = !ready;
      auto.title = ready ? 'Transição suave (dissolve) da prévia para o ar (T)' : 'AUTO indisponível durante a transição ou sem prévia diferente';
    }
    const scene = $('#sw-scene');
    if (scene) {
      const pvwName = getScenePreview?.()?.name;
      scene.classList.toggle('active', S.pvwMode === 'scene');
      scene.textContent = pvwName ? `Cena` : 'Cena';
      scene.title = pvwName ? `Prévia da cena "${pvwName}" (duplo clique corta para o ar)` : 'Cena: prévia do palco/layout; duplo clique corta para a Cena';
    }
  }

  // luz de "no ar"/"prévia" no celular das câmeras remotas (WebRTC e RTMP/SRT+IFB; no modo Estúdio: no palco = no ar)
  function syncTally() {
    const pvwSceneIds = S.pvwMode === 'scene' ? (getScenePreview?.()?.stage || null) : null;
    for (const g of S.guests.values()) {
      if (!g.cam) continue;
      const id = `${g.id}:cam`;
      const pgm = S.take ? S.take === id : S.stage.includes(id) && (!S.solo || S.solo === id);
      const pvw = S.switcher && !pgm && (S.pvwMode === 'source' && S.pvw ? S.pvw === id : (pvwSceneIds ? pvwSceneIds.includes(id) : S.stage.includes(id)));
      const v = pgm ? 'pgm' : pvw ? 'pvw' : '';
      if (tallySent.get(g.id) === v) continue;
      tallySent.set(g.id, v);
      sendControl(g.id, 'tally', { pgm, pvw });
    }
    for (const s of S.sources.values()) {
      if (!s.ingest || !s.ingestKey) continue;
      const pgm = S.take ? S.take === s.id : S.stage.includes(s.id) && (!S.solo || S.solo === s.id);
      const pvw = S.switcher && !pgm && (S.pvwMode === 'source' && S.pvw ? S.pvw === s.id : (pvwSceneIds ? pvwSceneIds.includes(s.id) : S.stage.includes(s.id)));
      const v = pgm ? 'pgm' : pvw ? 'pvw' : '';
      const tk = 'ingest:' + s.ingestKey;
      if (tallySent.get(tk) === v) continue;
      tallySent.set(tk, v);
      onIngestTally?.(s.ingestKey, pgm, pvw);
    }
  }
  function guestReset(id) {
    tallySent.delete(id);
  }

  function render() {
    if (!S.switcher) return;
    // canTake() fica false durante toda transição; quando ela termina (AUTO ou T-bar),
    // é preciso atualizar os botões, senão CUT/AUTO continuam desabilitados.
    const fadeNow = !!comp.fade;
    if (fadeNow !== fadeWas) {
      fadeWas = fadeNow;
      refresh();
    }
    preview?.render();
    const now = performance.now();
    // T-bar: segue a mão, o AUTO ou fica parada na ponta
    const prog = comp.mixProgress(now);
    if (tb.anim && prog === null) {
      tb.anim = false;
      tb.pos = tb.rest; // AUTO terminou: a alavanca fica na nova ponta
    }
    const base = tb.anim ? tb.from : tb.rest;
    const pos = tb.drag ? tb.pos : tb.anim ? tb.from + (tb.to - tb.from) * prog : tb.pos;
    if (!tb._h?.isConnected) {
      tb._h = $('#sw-tbar-handle');
      tb._f = $('#sw-tbar-fill');
      tb._lastPos = NaN;
      tb._lastBase = NaN;
    }
    const h = tb._h;
    if (h && (pos !== tb._lastPos || base !== tb._lastBase)) {
      tb._lastPos = pos;
      tb._lastBase = base;
      const pct = Math.round(pos * 100);
      h.style.top = `${pos * 100}%`;
      h.setAttribute('aria-valuenow', String(pct));
      h.setAttribute('aria-valuetext', `${pct}%`);
      const f = tb._f;
      if (f) {
        const p = Math.abs(pos - base);
        f.style.top = `${Math.min(pos, base) * 100}%`;
        f.style.height = `${p * 100}%`;
      }
    }
    $('.studio')?.classList.toggle('sw-mixing', prog !== null);
  }

  return { mount, setMode, setDockMode: applyDockMode, getDockMode: () => dockMode, take, cutTo, canTake, setPreview, setPreviewScene, refreshScenePreview, setPreviewFps, getPreviewView: () => preview?.view || null, sourceGone, refresh, syncTally, guestReset, render, setBlack, toggle: () => setMode(!S.switcher) };
}

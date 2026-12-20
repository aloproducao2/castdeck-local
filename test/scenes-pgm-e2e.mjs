// Teste E2E das Cenas de Produção integradas à Mesa de Corte (PGM/PVW estilo OBS Studio).
// Usa portas isoladas para não interferir no servidor em execução do usuário.
// Uso: node test/scenes-pgm-e2e.mjs [--shots]
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = 4634, CDP = 9644;
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-sc-e2e-' + crypto.randomBytes(4).toString('hex'));
const SHOT_DIR = process.env.SHOT_DIR || '';
const SAVE_SHOTS = process.argv.includes('--shots') && !!SHOT_DIR;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(ok ? 'OK   ' : 'FALHA', name, ok ? '' : extra);
  if (!ok) fails++;
};

const edgePath = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const srv = spawn(process.execPath, [path.join('D:/REA', 'server', 'index.js')], {
  cwd: 'D:/REA',
  env: {
    ...process.env,
    PORT: String(PORTA),
    HTTPS_PORT: String(PORTA + 1),
    CD_RTMP_PORT: '11944',
    CD_SRT_PORT: '18899',
    CD_MTX_API_PORT: '29995',
    CASTDECK_DATA: DADOS,
    NO_OPEN: '1',
    CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json',
  },
  stdio: 'ignore',
  windowsHide: true,
});
const perfil = path.join(os.tmpdir(), 'cd-sc-e2e-edge-' + crypto.randomBytes(3).toString('hex'));
const edge = spawn(edgePath, [
  `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${perfil}`,
  '--no-first-run',
  '--headless=new',
  '--window-size=1440,900',
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
  'about:blank',
], { stdio: 'ignore', windowsHide: true });

async function conectar(alvo) {
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.on('open', r), ws.on('error', r)));
  let seq = 0;
  const pend = new Map();
  const pageErrs = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.method === 'Runtime.exceptionThrown') pageErrs.push(m.params?.exceptionDetails?.exception?.description || 'err');
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  const cmd = (method, params = {}) => new Promise((res) => {
    const id = ++seq;
    const t = setTimeout(() => { pend.delete(id); res({}); }, 60000);
    pend.set(id, (m) => { clearTimeout(t); res(m); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (e) => {
    const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '').slice(0, 700));
    return r.result?.result?.value;
  };
  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  return { ws, cmd, ev, pageErrs };
}

const shot = async (s, name) => {
  if (!SAVE_SHOTS) return;
  const r = await s.cmd('Page.captureScreenshot', { format: 'png' });
  if (r.result?.data) fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.result.data, 'base64'));
};

let studio;
try {
  let pronto = false;
  for (let i = 0; i < 120 && !pronto; i++) { await esperar(500); try { pronto = (await fetch(BASE + '/')).ok; } catch {} }
  check('servidor isolado pronto', pronto);

  const est = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Cenas PGM E2E' }) }).then((r) => r.json());
  const sid = est.id || est.studio?.id;
  let alvo = null;
  for (let i = 0; i < 40 && !alvo; i++) { await esperar(300); try { alvo = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {} }
  studio = await conectar(alvo);
  await studio.cmd('Page.navigate', { url: `${BASE}/studio/${sid}?lang=pt` });
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!document.querySelector('#lb-go')`)) break; await esperar(250); }
  await studio.ev(`document.querySelector('#lb-go')?.click()`);
  for (let i = 0; i < 40; i++) { if (await studio.ev(`!!window.__castdeck?.productionScenes && !!window.__castdeck?.switcher`)) break; await esperar(300); }
  for (let i = 0; i < 15; i++) { if (await studio.ev(`!!document.querySelector('#studio-tour:not([hidden])')`)) { await studio.ev(`document.querySelector('#studio-tour-skip')?.click()`); break; } await esperar(200); }

  // Monta fontes simuladas + 3 cenas (solo, grade, composição livre)
  await studio.ev(`(async () => {
    const a = window.__castdeck, S = a.S;
    const mkCanvas = (color, text) => {
      const c = document.createElement('canvas'); c.width = 640; c.height = 360;
      const x = c.getContext('2d');
      x.fillStyle = color; x.fillRect(0, 0, 640, 360);
      x.fillStyle = '#fff'; x.font = 'bold 48px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(text, 320, 180);
      return c.captureStream(5);
    };
    const v1 = document.createElement('video'); v1.muted = true; v1.playsInline = true; v1.srcObject = mkCanvas('#1e3a8a', 'CAM 2'); await v1.play().catch(()=>{});
    const v2 = document.createElement('video'); v2.muted = true; v2.playsInline = true; v2.srcObject = mkCanvas('#065f46', 'SLIDES'); await v2.play().catch(()=>{});
    S.sources.set('cam:2', { id: 'cam:2', kind: 'camera', label: 'Câmera 2', ownerId: 'host', el: v1, camOff: false });
    S.sources.set('scr:1', { id: 'scr:1', kind: 'screen', label: 'Tela slides', ownerId: 'host', el: v2, camOff: false });
    a.comp.upsertSource?.('cam:2', S.sources.get('cam:2'));
    a.comp.upsertSource?.('scr:1', S.sources.get('scr:1'));
    S.brand.scenes = [
      { id: 'sc-1', name: 'Abertura', layout: 'solo', slots: [], stage: [{ id: 'host:cam', label: 'Host', kind: 'camera' }], solo: null, banner: null },
      { id: 'sc-2', name: 'Entrevista', layout: 'grid', slots: [], stage: [{ id: 'host:cam', label: 'Host', kind: 'camera' }, { id: 'cam:2', label: 'Câmera 2', kind: 'camera' }], solo: null, banner: null },
      { id: 'sc-3', name: 'Apresentação PiP', layout: 'free', slots: [{ x: 0.02, y: 0.04, w: 0.96, h: 0.92 }, { x: 0.68, y: 0.56, w: 0.28, h: 0.36 }], stage: [{ id: 'scr:1', label: 'Tela slides', kind: 'screen' }, { id: 'cam:2', label: 'Câmera 2', kind: 'camera' }], solo: null, banner: null },
    ];
    S.brand.activeSceneId = 'sc-1';
    S.programSceneId = 'sc-1';
    S.previewSceneId = 'sc-2';
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    if (!S.switcher) document.querySelector('#btn-switcher')?.click();
    await new Promise((r) => setTimeout(r, 300));
    if (document.querySelector('.studio.side-mini')) document.querySelector('#btn-side-mini')?.click();
    document.querySelector('[data-tab="scenes"]')?.click();
    await new Promise((r) => setTimeout(r, 350));
    a.productionScenes.render();
  })()`);

  // 1) Prévia inicial no monitor verde acompanha S.previewSceneId
  const initState = await studio.ev(`({
    pvwName: document.querySelector('#sw-pvw-name')?.textContent,
    pgmName: document.querySelector('#sw-pgm-name')?.textContent,
    pvwMode: __castdeck.S.pvwMode,
    canTake: __castdeck.switcher.canTake(),
    cutDisabled: document.querySelector('#sw-cut')?.disabled,
    panelOverflow: (() => { const el = document.querySelector('#panel-scenes'); return el ? el.scrollWidth - el.clientWidth : 0; })(),
    colCount: (() => { const el = document.querySelector('#panel-scenes .osc-cols'); return el ? getComputedStyle(el).gridTemplateColumns.split(' ').length : 0; })(),
  })`);
  check('monitor PRÉVIA mostra Cena: Entrevista', initState.pvwName?.includes('Entrevista'), JSON.stringify(initState));
  check('monitor PROGRAMA mostra Cena: Abertura', initState.pgmName?.includes('Abertura'), JSON.stringify(initState));
  check('CORTE habilitado quando PVW != PGM', initState.canTake === true && initState.cutDisabled === false, JSON.stringify(initState));
  check('painel lateral estreito empilha em 1 coluna sem overflow', initState.colCount === 1 && initState.panelOverflow <= 1, JSON.stringify(initState));

  await esperar(400);
  await shot(studio, 'pgm_scenes_after.png');

  // 2) Clicar na cena Apresentação PiP (livre) atualiza o monitor verde PRÉVIA com freeScene
  await studio.ev(`document.querySelector('#panel-scenes .osc-scene[data-id="sc-3"]').click()`);
  await esperar(400);
  const freePvw = await studio.ev(`({
    pvwName: document.querySelector('#sw-pvw-name')?.textContent,
    pvFree: __castdeck.switcher.getPreviewView()?.freeScene,
    pvSlots: __castdeck.switcher.getPreviewView()?.sceneSlots?.length,
    pvIds: __castdeck.switcher.getPreviewView()?.sceneIds,
  })`);
  check('clicar em cena livre atualiza PreviewView com freeScene', freePvw.pvwName?.includes('Apresentação PiP') && freePvw.pvFree === true && freePvw.pvSlots === 2, JSON.stringify(freePvw));
  await shot(studio, 'pgm_scenes_after_free.png');

  // 3) Botão central CORTE coloca Apresentação PiP no ar e devolve Abertura para a PRÉVIA
  await studio.ev(`document.querySelector('#sw-cut').click()`);
  await esperar(350);
  const afterCut = await studio.ev(`({
    pgmId: __castdeck.S.programSceneId,
    pvwId: __castdeck.S.previewSceneId,
    pgmName: document.querySelector('#sw-pgm-name')?.textContent,
    pvwName: document.querySelector('#sw-pvw-name')?.textContent,
    compFree: __castdeck.comp.freeScene,
    take: __castdeck.S.take,
  })`);
  check('CORTE central troca cena livre para PGM e Abertura para PRÉVIA', afterCut.pgmId === 'sc-3' && afterCut.pvwId === 'sc-1' && afterCut.compFree === true && afterCut.pgmName?.includes('Apresentação PiP') && afterCut.pvwName?.includes('Abertura'), JSON.stringify(afterCut));

  // 4) Cortar para uma fonte única (cam:2) vence freeScene no compositor
  await studio.ev(`__castdeck.switcher.setPreview('cam:2'); __castdeck.switcher.take('cut');`);
  await esperar(300);
  const afterSrcCut = await studio.ev(`({
    take: __castdeck.S.take,
    pvwMode: __castdeck.S.pvwMode,
    pvwId: __castdeck.S.previewSceneId,
    pgmName: document.querySelector('#sw-pgm-name')?.textContent,
    pvwName: document.querySelector('#sw-pvw-name')?.textContent,
  })`);
  check('cortar para fonte única devolve a cena que saiu para a PRÉVIA', afterSrcCut.take === 'cam:2' && afterSrcCut.pvwMode === 'scene' && afterSrcCut.pvwId === 'sc-3' && afterSrcCut.pgmName?.includes('Câmera 2') && afterSrcCut.pvwName?.includes('Apresentação PiP'), JSON.stringify(afterSrcCut));

  // 5) AUTO volta para a cena livre e põe cam:2 na PRÉVIA
  await studio.ev(`document.querySelector('#sw-auto').click()`);
  const midAuto = await studio.ev(`({ fading: !!__castdeck.comp.fade, take: __castdeck.S.take })`);
  check('AUTO inicia dissolve suave de volta para cena', midAuto.fading === true && midAuto.take === null, JSON.stringify(midAuto));
  await esperar(900);
  const postAuto = await studio.ev(`({ fading: !!__castdeck.comp.fade, pgmId: __castdeck.S.programSceneId, pvw: __castdeck.S.pvw, pvwMode: __castdeck.S.pvwMode })`);
  check('AUTO conclui com cena no PGM e cam:2 na PRÉVIA', !postAuto.fading && postAuto.pgmId === 'sc-3' && postAuto.pvw === 'cam:2' && postAuto.pvwMode === 'source', JSON.stringify(postAuto));

  // 6) Clicar na mesma cena que está no PGM desabilita CORTE/AUTO
  await studio.ev(`document.querySelector('#panel-scenes .osc-scene[data-id="sc-3"]').click()`);
  await esperar(200);
  const sameState = await studio.ev(`({ canTake: __castdeck.switcher.canTake(), cutDisabled: document.querySelector('#sw-cut')?.disabled, oscCutDisabled: document.querySelector('#panel-scenes [data-act="cut"]')?.disabled })`);
  check('CORTE desabilitado quando PRÉVIA == PROGRAMA', sameState.canTake === false && sameState.cutDisabled === true && sameState.oscCutDisabled === true, JSON.stringify(sameState));

  // 7) Cancelar no construtor completo de layout NÃO corrompe layout de cena automática
  await studio.ev(`document.querySelector('#panel-scenes .osc-scene[data-id="sc-2"]').click()`);
  await esperar(150);
  await studio.ev(`document.querySelector('#panel-scenes [data-act="layout"]').click()`);
  await esperar(250);
  await shot(studio, 'pgm_scenes_after_editor.png');
  const edOpen = await studio.ev(`(() => ({
    canvas: !!document.querySelector('#se-canvas'),
    zCount: document.querySelectorAll('.se-z').length,
    hasTools: !!document.querySelector('#se-add') && !!document.querySelector('#se-dup') && !!document.querySelector('#se-same') && !!document.querySelector('#se-169') && !!document.querySelector('#se-full') && !!document.querySelector('#se-dh') && !!document.querySelector('#se-dv') && !!document.querySelector('#se-undo'),
    hasFine: !!document.querySelector('#se-x') && !!document.querySelector('#se-y') && !!document.querySelector('#se-w') && !!document.querySelector('#se-h') && !!document.querySelector('#se-snap'),
    presets: document.querySelectorAll('.se-full [data-preset]').length,
  }))()`);
  check('construtor completo de layout abre com ferramentas, ajuste fino e modelos', edOpen.canvas && edOpen.zCount === 2 && edOpen.hasTools && edOpen.hasFine && edOpen.presets >= 5, JSON.stringify(edOpen));
  await studio.ev(`document.querySelector('.modal [data-close]').click()`);
  await esperar(150);
  const sc2AfterCancel = await studio.ev(`(() => { const s = __castdeck.S.brand.scenes.find(x => x.id === 'sc-2'); return { layout: s.layout, slotsLen: s.slots?.length || 0 }; })()`);
  check('Cancelar no editor preserva layout original da cena', sc2AfterCancel.layout === 'grid' && sc2AfterCancel.slotsLen === 0, JSON.stringify(sc2AfterCancel));

  // 8) Reordenar / adicionar / remover fonte em cena livre mantém slots sincronizados
  const slotSync = await studio.ev(`(() => {
    const ps = __castdeck.productionScenes;
    const sc = __castdeck.S.brand.scenes.find(x => x.id === 'sc-3');
    const beforeIds = sc.stage.map(x => x.id);
    const beforeSlot0 = { ...sc.slots[0] };
    const beforeSlot1 = { ...sc.slots[1] };
    ps.moveSource(sc, 0, 1);
    const swappedOk = sc.stage[0].id === beforeIds[1] && sc.stage[1].id === beforeIds[0] && sc.slots[0].x === beforeSlot1.x && sc.slots[1].x === beforeSlot0.x;
    ps.toggleSource(sc, 'host:cam');
    const addOk = sc.stage.length === 3 && sc.slots.length === 3;
    ps.toggleSource(sc, 'host:cam');
    const remOk = sc.stage.length === 2 && sc.slots.length === 2;
    return { swappedOk, addOk, remOk, stageLen: sc.stage.length, slotsLen: sc.slots.length };
  })()`);
  check('cena livre mantém slots sincronizados ao reordenar/adicionar/remover', slotSync.swappedOk && slotSync.addOk && slotSync.remOk, JSON.stringify(slotSync));

  // 9) Duplicar fonte dentro da cena gera instâncias independentes com uid/key distintos
  await studio.ev(`document.querySelector('#panel-scenes .osc-scene[data-id="sc-3"]').click()`);
  await esperar(250);
  const dupRes = await studio.ev(`(() => {
    const ps = __castdeck.productionScenes;
    const sc = __castdeck.S.brand.scenes.find(x => x.id === 'sc-3');
    const camIdx = sc.stage.findIndex(x => x.id === 'cam:2');
    const newIdx = ps.duplicateSource(sc, camIdx);
    const payload = ps.getPreviewPayload();
    const pv = __castdeck.switcher.getPreviewView();
    const camCount = sc.stage.filter(x => x.id === 'cam:2').length;
    const uniqueKeys = new Set(payload.sceneKeys).size;
    return { newIdx, camCount, payloadLen: payload.sceneIds.length, uniqueKeys, pvKeys: pv?.sceneKeys?.length || 0, animSize: pv?.anim?.size || 0 };
  })()`);
  check('duplicar fonte na cena cria 2 instâncias distintas no compositor', dupRes.camCount === 2 && dupRes.payloadLen === 3 && dupRes.uniqueKeys === 3, JSON.stringify(dupRes));

  // Remove a cópia duplicada sem afetar a original
  const remDup = await studio.ev(`(() => {
    const ps = __castdeck.productionScenes;
    const sc = __castdeck.S.brand.scenes.find(x => x.id === 'sc-3');
    ps.removeSourceAt(sc, dupRes.newIdx ?? 2);
    return { len: sc.stage.length, hasCam: sc.stage.some(x => x.id === 'cam:2') };
  })()`.replace('dupRes.newIdx', String(dupRes.newIdx)));
  check('remover cópia duplicada mantém a instância original', remDup.len === 2 && remDup.hasCam === true, JSON.stringify(remDup));

  // 10) Cena aninhada (Entrevista dentro de uma nova cena "Mosaico") + bloqueio de ciclo
  const nestRes = await studio.ev(`(() => {
    const ps = __castdeck.productionScenes;
    const mosaic = { id: 'sc-mosaic', name: 'Mosaico Aninhado', layout: 'free', slots: [{ x: 0, y: 0, w: 1, h: 1 }], stage: [{ uid: 'u-m1', id: 'scr:1', label: 'Tela slides', kind: 'screen' }], solo: null, banner: null };
    __castdeck.S.brand.scenes.push(mosaic);
    const idx = ps.appendNestedScene(mosaic, 'sc-2');
    const cycleSelf = ps.wouldCycle('sc-mosaic', 'sc-mosaic');
    const cycleIndirect = ps.wouldCycle('sc-mosaic', 'sc-2');
    const payload = ps.getPreviewPayload();
    ps.apply(mosaic, { preview: true });
    return { idx, cycleSelf, cycleIndirect, len: mosaic.stage.length, hasNestedRef: mosaic.stage.some(x => x.id === 'scene:sc-2' && x.kind === 'scene') };
  })()`);
  check('cena aninhada adicionada e proteção de ciclo ativa', nestRes.idx === 1 && nestRes.hasNestedRef && nestRes.cycleSelf === true && nestRes.cycleIndirect === true, JSON.stringify(nestRes));
  await esperar(400);

  // Confere se o compositor criou o cache da cena aninhada e renderizou no PreviewView
  const nestRender = await studio.ev(`(() => {
    const pv = __castdeck.switcher.getPreviewView();
    const hasNested = pv?.sceneIds?.includes('scene:sc-2');
    const hasCache = pv?._nestedCache?.has('sc-2');
    const src = pv?.getRenderSource?.('scene:sc-2', new Set(['sc-mosaic']), 0);
    return { hasNested, hasCache, srcKind: src?.kind, w: src?.el?.width || 0, h: src?.el?.height || 0 };
  })()`);
  check('cena aninhada renderiza em canvas offscreen no PreviewView', nestRender.hasNested && nestRender.hasCache && nestRender.srcKind === 'scene' && nestRender.w > 0, JSON.stringify(nestRender));

  // 11) Duplicar a cena aninhada + selecionar e redimensionar diretamente na tela (PRÉVIA)
  await studio.ev(`(() => {
    const ps = __castdeck.productionScenes;
    const mosaic = __castdeck.S.brand.scenes.find(x => x.id === 'sc-mosaic');
    ps.duplicateSource(mosaic, 1);
    // Posiciona a cópia para ficar claramente visível no screenshot
    mosaic.slots[2] = { x: 0.56, y: 0.46, w: 0.38, h: 0.40 };
    ps.updateSlotLive(mosaic, 2, mosaic.slots[2], { commit: true });
    ps.setSelectedSlot('sc-mosaic', 2);
    __castdeck.transforms?.sync();
  })()`);
  await esperar(400);

  const boxState = await studio.ev(`(() => {
    const box = document.querySelector('.sw-pvw .cd-xf-box');
    const handles = document.querySelectorAll('.sw-pvw .cd-xf-h').length;
    return { visible: !!box && !box.hidden, handles, rect: box?.getBoundingClientRect().toJSON() };
  })()`);
  check('caixa de seleção com 4 alças aparece sobre o monitor PRÉVIA', boxState.visible && boxState.handles === 4, JSON.stringify(boxState));
  await shot(studio, 'pgm_nested_dup_resize.png');

  // Arrasta a alça inferior direita (se) para redimensionar livremente a cena aninhada na tela
  const beforeSlot = await studio.ev(`({ ...__castdeck.S.brand.scenes.find(x => x.id === 'sc-mosaic').slots[2] })`);
  const sePt = await studio.ev(`(() => { const h = document.querySelector('.sw-pvw .cd-xf-h.se').getBoundingClientRect(); return { x: h.left + h.width / 2, y: h.top + h.height / 2 }; })()`);
  const dragMouse = (type, x, y) => studio.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  await dragMouse('mousePressed', sePt.x, sePt.y);
  await dragMouse('mouseMoved', sePt.x - 45, sePt.y - 30);
  await dragMouse('mouseMoved', sePt.x - 90, sePt.y - 55);
  await dragMouse('mouseReleased', sePt.x - 90, sePt.y - 55);
  await esperar(300);
  const afterSlot = await studio.ev(`({ ...__castdeck.S.brand.scenes.find(x => x.id === 'sc-mosaic').slots[2] })`);
  check('arrastar canto SE redimensiona fonte diretamente na tela', afterSlot.w < beforeSlot.w - 0.05 && afterSlot.h < beforeSlot.h - 0.05, JSON.stringify({ beforeSlot, afterSlot }));

  // 12) Botão "+" pergunta se quer usar fonte já cadastrada ou fonte nova
  await studio.ev(`document.querySelector('#sw-obs-dock [data-act="addsrc"]').click()`);
  await esperar(250);
  const choiceOk = await studio.ev(`!!document.querySelector('.osc-choice [data-add-mode="existing"]') && !!document.querySelector('.osc-choice [data-add-mode="new"]')`);
  check('botão + pergunta: fonte já cadastrada ou fonte nova', choiceOk);
  await shot(studio, 'pgm_add_choice.png');
  await studio.ev(`document.querySelector('.osc-choice [data-add-mode="existing"]').click()`);
  await esperar(300);
  const pickerOk = await studio.ev(`!!document.querySelector('.osc-picker') && document.querySelectorAll('.osc-pick-scene').length >= 1`);
  check('opção "já cadastrada" abre seletor com Fontes e Cenas (aninhadas)', pickerOk);
  await shot(studio, 'pgm_picker_nested.png');
  await studio.cmd('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await studio.cmd('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await esperar(200);

  // Opção "fonte nova" abre o painel nativo Fontes (openAddCamera)
  await studio.ev(`document.querySelector('#sw-obs-dock [data-act="addsrc"]').click()`);
  await esperar(200);
  await studio.ev(`document.querySelector('.osc-choice [data-add-mode="new"]').click()`);
  await esperar(350);
  const newPanelOk = await studio.ev(`!!document.querySelector('.modal') && !document.querySelector('.osc-choice') && !document.querySelector('.osc-picker')`);
  check('opção "fonte nova" abre o painel nativo Fontes', newPanelOk);
  await studio.cmd('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await studio.cmd('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await esperar(200);

  // 13) Confere o dock OBS inferior com miniaturas ao vivo + alternância Cenas/Fontes
  await studio.ev(`(() => {
    if (!document.querySelector('.studio.side-mini')) document.querySelector('#btn-side-mini')?.click();
    __castdeck.productionScenes.setSelectedSlot('sc-mosaic', 2);
    __castdeck.transforms?.sync();
  })()`);
  await esperar(450);
  const dockInfo = await studio.ev(`({
    dockVisible: !document.querySelector('#sw-obs-dock')?.hidden,
    cards: document.querySelectorAll('#sw-obs-dock .sw-sc-card').length,
    canvases: document.querySelectorAll('#sw-obs-dock .sw-sc-card canvas').length,
    srcRows: document.querySelectorAll('#sw-obs-dock .osc-src.on').length,
    hasOutSection: !!document.querySelector('#sw-obs-dock .osc-src-sep'),
    layoutsHidden: getComputedStyle(document.querySelector('#layouts')).display === 'none',
    backstageHidden: getComputedStyle(document.querySelector('#backstage')).display === 'none',
    overflow: (() => { const el = document.querySelector('#sw-obs-dock'); return el ? el.scrollWidth - el.clientWidth : 0; })(),
  })`);
  check('dock OBS mostra miniaturas ao vivo e SOMENTE fontes da cena (sem "fora desta cena")', dockInfo.dockVisible && dockInfo.cards === 4 && dockInfo.canvases === 4 && dockInfo.srcRows === 3 && !dockInfo.hasOutSection && dockInfo.layoutsHidden && dockInfo.backstageHidden && dockInfo.overflow <= 1, JSON.stringify(dockInfo));

  // 13b) Cena Palco garantida + olho oculta sem remover + drag/drop em slot
  const palcoAndSlots = await studio.ev(`(() => {
    const ps = __castdeck.productionScenes;
    const palco = ps.ensureStageScene();
    ps.render();
    const palcoBadge = !!document.querySelector('#sw-obs-dock .sw-sc-card.is-stage');
    const sc = __castdeck.S.brand.scenes.find(x => x.id === 'sc-mosaic');
    // Olho oculta o item #0 (Tela slides) mantendo-o na lista da cena
    ps.toggleItemHidden(sc, 0);
    const hiddenKept = sc.stage.length === 3 && sc.stage[0].hidden === true;
    const hiddenOutOfPayload = !ps.getPreviewPayload().sceneIds.includes('scr:1');
    ps.toggleItemHidden(sc, 0);
    // Trocar posição dos slots (swapSlotPositions) e adicionar em ponto livre (placeSourceAtPoint)
    const x1Before = sc.slots[1].x, x2Before = sc.slots[2].x;
    ps.swapSlotPositions(sc, 1, 2);
    const swapped = sc.slots[1].x === x2Before && sc.slots[2].x === x1Before;
    const placedIdx = ps.placeSourceAtPoint(sc, 'host:cam', 0.25, 0.72);
    const replaced = ps.replaceSlotSource(sc, placedIdx, 'cam:2') === placedIdx && sc.stage[placedIdx].id === 'cam:2';
    ps.removeSourceAt(sc, placedIdx);
    ps.setSelectedSlot('sc-mosaic', 2);
    __castdeck.transforms?.sync();
    return { palcoOk: !!palco?.isStage && palcoBadge, hiddenKept, hiddenOutOfPayload, swapped, placedOk: placedIdx === 3, replaced, finalLen: sc.stage.length };
  })()`);
  check('cena Palco garantida, olho oculta mantendo na lista e slots suportam drop/swap', palcoAndSlots.palcoOk && palcoAndSlots.hiddenKept && palcoAndSlots.hiddenOutOfPayload && palcoAndSlots.swapped && palcoAndSlots.placedOk && palcoAndSlots.replaced, JSON.stringify(palcoAndSlots));
  await esperar(400);
  await shot(studio, 'pgm_obs_dock.png');

  // 13c) Duplo clique em fonte na tela (PRÉVIA) alterna tela cheia e restaura posição/camada anterior
  const dblFull = await studio.ev(`(() => {
    const ps = __castdeck.productionScenes;
    const sc = __castdeck.S.brand.scenes.find(x => x.id === 'sc-mosaic');
    const origSlot = { ...sc.slots[1] };
    const origId = sc.stage[1].uid;
    const entered = ps.toggleFullscreenItem(sc, 1, __castdeck.switcher.getPreviewView());
    const topItem = sc.stage[sc.stage.length - 1];
    const topSlot = sc.slots[sc.slots.length - 1];
    const isFull = topItem.uid === origId && topSlot.w === 1 && topSlot.h === 1;
    const exited = ps.toggleFullscreenItem(sc, sc.stage.length - 1, __castdeck.switcher.getPreviewView());
    const restoredIdx = sc.stage.findIndex(x => x.uid === origId);
    const restoredSlot = sc.slots[restoredIdx];
    const restoredOk = restoredIdx === 1 && Math.abs(restoredSlot.w - origSlot.w) < 0.001 && Math.abs(restoredSlot.x - origSlot.x) < 0.001;
    return { entered, isFull, exited, restoredOk };
  })()`);
  check('duplo clique na fonte alterna tela cheia e restaura slot/camada exatos', dblFull.entered === true && dblFull.isFull && dblFull.exited === false && dblFull.restoredOk, JSON.stringify(dblFull));

  // 13d) Fundo próprio por cena (escolher existente/enviar/cor) + isolamento do fundo global
  await studio.ev(`document.querySelector('#sw-obs-dock [data-act="bg"]').click()`);
  await esperar(300);
  const bgModalOk = await studio.ev(`!!document.querySelector('.sbg-modal') && document.querySelectorAll('.sbg-card').length >= 1 && !!document.querySelector('#sbg-upload')`);
  check('modal de fundo por cena abre com galeria já cadastrada e upload', bgModalOk);
  await shot(studio, 'pgm_scene_bg_picker.png');
  await studio.ev(`document.querySelector('.sbg-card').click()`);
  await esperar(250);
  const bgApplied = await studio.ev(`(() => {
    const sc = __castdeck.S.brand.scenes.find(x => x.id === 'sc-mosaic');
    const other = __castdeck.S.brand.scenes.find(x => x.id === 'sc-2');
    const pv = __castdeck.switcher.getPreviewView();
    return { scHasBg: !!sc?.bg?.value, otherBg: other?.bg || null, pvBg: pv?.sceneBg?.value || null };
  })()`);
  check('fundo aplicado fica exclusivo da cena e atualiza PreviewView', bgApplied.scHasBg && !bgApplied.otherBg && !!bgApplied.pvBg, JSON.stringify(bgApplied));

  // 13e) Duplo clique em fonte no monitor PGM também funciona no modo PGM (sem exigir modo Estúdio)
  const pgmDblEnabled = await studio.ev(`(() => {
    const pgmLayer = document.querySelector('#program .cd-xf-layer');
    return { pgmLayerVisible: !!pgmLayer && !pgmLayer.hidden, swOn: !!__castdeck.S.switcher };
  })()`);
  check('overlay de duplo clique/tela cheia ativo no monitor PGM mesmo no modo Mesa', pgmDblEnabled.pgmLayerVisible && pgmDblEnabled.swOn, JSON.stringify(pgmDblEnabled));

  // Alterna para aba "Fontes" (backstage de câmeras) e volta para "Cenas"
  await studio.ev(`document.querySelector('#sw-dock-seg [data-dock="cams"]').click()`);
  await esperar(250);
  const camsMode = await studio.ev(`({ dockHidden: !!document.querySelector('#sw-obs-dock')?.hidden, backstageVisible: getComputedStyle(document.querySelector('#backstage')).display !== 'none' })`);
  check('botão Fontes no switcher mostra o backstage de câmeras', camsMode.dockHidden && camsMode.backstageVisible, JSON.stringify(camsMode));
  await studio.ev(`document.querySelector('#sw-dock-seg [data-dock="scenes"]').click()`);
  await esperar(250);

  // 14) Zero erros JS
  check('sem erros JS no estúdio', studio.pageErrs.length === 0, studio.pageErrs.join(' | '));
  studio.ws.close();
} catch (e) {
  console.error('FALHA EXCECAO:', e.message);
  fails++;
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { edge.kill('SIGKILL'); } catch {}
  await esperar(300);
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {}
}

console.log(fails ? `\nSCENES_PGM_FAIL (${fails})` : '\nSCENES_PGM_OK');
process.exit(fails ? 1 : 0);

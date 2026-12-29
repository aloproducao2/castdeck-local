// E2E da aba ASIO no Edge real: painel, seleção de driver, entrada no mixer,
// saída do Programa, tom de teste e remoção — com worklets e WebSockets de verdade.
// Uso: node test/asio-ui-e2e.mjs   (precisa de Edge ou Chrome; sem driver ASIO utilizável, SKIP parcial)
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORTA = Number(process.env.ASIO_UI_PORT || 4475);
const CDP = Number(process.env.ASIO_UI_CDP || 9505);
const BASE = `http://127.0.0.1:${PORTA}`;
const DADOS = path.join(os.tmpdir(), 'cd-asio-ui-' + crypto.randomBytes(4).toString('hex'));
const PERFIL = path.join(os.tmpdir(), 'cd-asio-ui-edge-' + crypto.randomBytes(3).toString('hex'));
const REALTEK = '{A80362FF-CE76-4DD9-874A-704C57BF0D6A}';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
const ok = (n, c, i = '') => {
  if (!c) falhas++;
  console.log(`${c ? 'OK   ' : 'FALHA'} ${n}${c ? '' : ' :: ' + String(i).slice(0, 400)}`);
};

const browserPath = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p) => fs.existsSync(p));
if (!browserPath) {
  console.log('SKIP navegador não encontrado (Edge/Chrome).');
  process.exit(0);
}

const srv = spawn(process.execPath, [path.join(process.cwd(), 'server', 'index.js')], {
  env: {
    ...process.env,
    PORT: String(PORTA),
    HTTPS_PORT: String(PORTA + 100),
    CASTDECK_DATA: DADOS,
    NO_OPEN: '1',
    CASTDECK_PLUGIN_CATALOG: 'http://127.0.0.1:9/i.json',
  },
  stdio: 'ignore',
  windowsHide: true,
});
const browser = spawn(browserPath, [
  `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${PERFIL}`,
  '--no-first-run',
  '--headless=new',
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  'about:blank',
], { stdio: 'ignore', windowsHide: true });

let cdp = null;
try {
  let pronto = false;
  for (let i = 0; i < 150 && !pronto; i++) {
    await esperar(400);
    try { pronto = (await fetch(BASE + '/')).ok; } catch { }
  }
  ok('servidor subiu', pronto);
  if (!pronto) throw new Error('servidor não subiu');
  let est = null;
  for (let i = 0; i < 20 && !est; i++) {
    try {
      const r = await fetch(BASE + '/api/studios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'ASIO UI' }) });
      est = await r.json();
    } catch { await esperar(300); }
  }
  const sid = est?.id || est?.studio?.id;
  ok('estúdio criado', !!sid, JSON.stringify(est).slice(0, 140));

  const asioStatus = await fetch(BASE + '/api/asio/status').then((r) => r.json());
  console.log(`     bridge: ${asioStatus.bridge || 'ausente'} · disponível=${asioStatus.available}`);

  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) {
    await esperar(400);
    try { alvo = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch { }
  }
  ok('navegador CDP disponível', !!alvo);
  if (!alvo) throw new Error('sem CDP');

  cdp = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r, j) => { cdp.on('open', r); cdp.on('error', j); });
  let seq = 0;
  const pend = new Map();
  const erros = [];
  cdp.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      erros.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || 'erro');
    }
  });
  const cmd = (method, params = {}) => new Promise((res) => { const id = ++seq; pend.set(id, res); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => {
    const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text || '').slice(0, 400));
    return r.result?.result?.value;
  };
  const waitFor = async (expr, ms = 12000, step = 150) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try { if (await ev(expr)) return true; } catch { }
      await esperar(step);
    }
    return false;
  };
  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cmd('Page.navigate', { url: `${BASE}/studio/${sid}` });
  let abriu = await waitFor('!!window.__castdeck?.S', 15000, 400);
  if (!abriu) {
    await ev(`document.querySelector('#lb-go')?.click()`);
    abriu = await waitFor('!!window.__castdeck?.S', 15000, 400);
  }
  ok('estúdio abriu no navegador', abriu);
  if (!abriu) throw new Error('estúdio não abriu');
  ok('manager ASIO exposto no estúdio', await waitFor('!!window.__castdeck?.asio', 6000));

  // Abre a aba ASIO pelo menu lateral (grupo Áudio)
  await ev(`document.querySelector('.grp[data-group="audio"]')?.click(); document.querySelector('.tab[data-tab="asio"]')?.click();`);
  const pintou = await waitFor(`!!document.querySelector('#panel-asio.asio-panel, #panel-asio .asio-panel')`, 8000);
  ok('painel ASIO renderiza', pintou);
  if (!pintou) throw new Error('painel ASIO não renderizou');
  ok('aba identificada como ASIO (sem nome de driver no título)', (await ev(`document.querySelector('#panel-asio h4')?.textContent || ''`)).trim() === 'ASIO');

  const driversOk = await waitFor(`!!window.__castdeck.asio.state.drivers`, 8000);
  ok('lista de drivers ASIO carregada', driversOk && (await ev(`window.__castdeck.asio.state.drivers.drivers?.length || 0`)) > 0);
  const D = await ev(`JSON.stringify({ available: window.__castdeck.asio.state.drivers?.available, n: window.__castdeck.asio.state.drivers?.drivers?.length || 0, error: window.__castdeck.asio.state.drivers?.error || '' })`);
  console.log('     drivers:', D);
  const listaOrd = await ev(`(() => { const ks = (window.__castdeck.asio.state.drivers?.drivers || []).map((d) => String(d.keyName || '').toLowerCase()); return ks.every((n, i) => i === 0 || ks[i - 1] <= n); })()`);
  ok('lista de drivers em ordem alfabética (nenhum driver privilegiado)', listaOrd === true);

  // Espera a sonda do driver selecionado terminar e o cartão de status sair do estado "sondando"
  const cartaoOk = await waitFor(`/Pronto|Indisponível|Sem canais|Unavailable|Ready|No channels/.test(document.querySelector('#panel-asio .asio-card')?.innerText || '')`, 10000);
  const statusCard = await ev(`document.querySelector('#panel-asio .asio-card')?.innerText || ''`);
  const selDrv = await ev(`document.querySelector('#asio-driver')?.selectedOptions?.[0]?.textContent || ''`);
  ok('cartão de status mostra estado/erro do driver selecionado', cartaoOk && statusCard.length > 8, `${selDrv} :: ${statusCard.slice(0, 140)}`);

  // ---- Tela de configuração do dispositivo (estilo "Audio device settings" do REAPER) ----
  const deviceOk = await waitFor(
    `(() => {
      const d = document.querySelector('#asio-device');
      if (!d) return false;
      return /Configurações do dispositivo de áudio|Audio device settings/.test(d.innerText || '') && !!d.querySelector('#asio-system') && !!d.querySelector('#asio-driver') && !!d.querySelector('#asio-in-enabled') && !!d.querySelector('#asio-in-first') && !!d.querySelector('#asio-in-last') && !!d.querySelector('#asio-out-first') && !!d.querySelector('#asio-out-last') && !!d.querySelector('#asio-req-rate') && !!d.querySelector('#asio-rate-val') && !!d.querySelector('#asio-req-buf') && !!d.querySelector('#asio-buf-val') && !!d.querySelector('#asio-open-panel');
    })()`,
    8000,
  );
  ok('tela estilo REAPER: Sistema de áudio, Driver ASIO, faixas, taxa/bloco e ASIO Configuration…', deviceOk);
  const nOpts = await ev(`document.querySelectorAll('#asio-driver option').length`);
  const nDrv = await ev(`window.__castdeck.asio.state.drivers?.drivers?.length || 0`);
  ok('picker lista todos os drivers ASIO instalados', nOpts === nDrv && nOpts > 0, `picker=${nOpts} lista=${nDrv}`);
  ok('Sistema de áudio mostra ASIO', (await ev(`document.querySelector('#asio-system')?.value`)) === 'asio');
  const labelsDrv = await ev(`(() => { const s = document.querySelector('#asio-driver'); const o = s?.selectedOptions?.[0]?.textContent || ''; return JSON.stringify({ selected: o, first: s?.options?.[0]?.textContent || '' }); })()`);
  console.log('     picker:', labelsDrv);

  // Escolhe um driver que consiga abrir para o teste ao vivo (env CASTDECK_ASIO_TEST_DRIVER ou Realtek ASIO)
  const driverTeste = await ev(`(async () => {
    const candidatos = ${JSON.stringify([process.env.CASTDECK_ASIO_TEST_DRIVER || '', REALTEK].filter(Boolean))};
    for (const k of candidatos) {
      try {
        const r = await fetch('/api/asio/driver?driver=' + encodeURIComponent(k)).then((x) => x.json());
        if (r.ok && r.channels?.inputs > 0 && r.channels?.outputs > 0) return r.clsid;
      } catch {}
    }
    return '';
  })()`);
  if (!driverTeste) {
    console.log('SKIP parte ao vivo da UI: nenhum driver ASIO abriu com entrada e saída.');
  } else {
    console.log('     driver do teste: ' + driverTeste);
    // Seleciona o driver no <select> e dispara change
    await ev(`(() => { const sel = document.querySelector('#asio-driver'); sel.value = '${driverTeste}'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const prontoDriver = await waitFor(`(() => { const b = document.querySelector('#asio-in-add'); return !!b && !b.disabled && (document.querySelector('#asio-in-pair')?.options.length || 0) > 0; })()`, 10000);
    ok('driver selecionado habilita canais de entrada/saída', prontoDriver, await ev(`document.querySelector('#panel-asio')?.innerText?.slice(0, 300)`));
    if (prontoDriver) {
      // ---- Entrada ----
      await ev(`document.querySelector('#asio-in-add')?.click()`);
      const temEntrada = await waitFor(`window.__castdeck.asio.inputs.size >= 1`, 8000);
      ok('entrada ASIO criada', temEntrada);
      const srcInfo = await ev(`JSON.stringify([...window.__castdeck.asio.inputs.values()].map((s) => ({ id: s.id, name: s.name, status: s.status, ch: s.channels })))`);
      console.log('     entrada:', srcInfo);
      const noMixer = await waitFor(`(() => { const a = window.__castdeck.asio; const s = [...a.inputs.values()][0]; return !!s && window.__castdeck.mixer.sources.has(s.id) && (window.__castdeck.S.local.audioSources || []).some((x) => x.id === s.id); })()`, 4000);
      ok('entrada aparece como fonte do mixer (audioSources)', noMixer);
      const aoVivo = await waitFor(`(() => { const s = [...window.__castdeck.asio.inputs.values()][0]; return !!s && s.status === 'live' && s.frames > 0; })()`, 10000);
      ok('captura ASIO ao vivo recebendo quadros', aoVivo, await ev(`JSON.stringify([...window.__castdeck.asio.inputs.values()][0] || {})`.replace(/,/g, ', ')).catch(() => ''));
      const framesIn = await ev(`[...window.__castdeck.asio.inputs.values()][0]?.frames || 0`);
      await esperar(700);
      const framesIn2 = await ev(`[...window.__castdeck.asio.inputs.values()][0]?.frames || 0`);
      ok('quadros de captura avançam no tempo real', framesIn2 > framesIn, `${framesIn} → ${framesIn2}`);

      // ---- Saída do Programa ----
      await ev(`(() => { const s = document.querySelector('#asio-out-source'); s.value = 'program'; s.dispatchEvent(new Event('change', { bubbles: true })); const b = document.querySelector('#asio-out-add'); b?.click(); })()`);
      const temSaida = await waitFor(`window.__castdeck.asio.outputs.size >= 1`, 8000);
      ok('saída ASIO (Programa) criada', temSaida, await ev(`document.querySelector('#panel-asio')?.innerText?.slice(-300)`));
      const saidaViva = await waitFor(`(() => { const s = [...window.__castdeck.asio.outputs.values()][0]; return !!s && s.status === 'live' && s.frames > 0; })()`, 10000);
      ok('saída ASIO ao vivo enviando quadros', saidaViva, await ev(`JSON.stringify([...window.__castdeck.asio.outputs.values()][0] || {})`).catch(() => ''));
      const rows = await ev(`document.querySelectorAll('#asio-out-list .asio-row').length`);
      ok('linha da saída listada no painel', rows === 1, `linhas=${rows}`);

      // ---- Tom de teste pelo botão (o rótulo pode estar traduzido pelo i18n) ----
      const rotuloTom = await ev(`document.querySelector('[data-asio-tone]')?.textContent || ''`);
      await ev(`document.querySelector('[data-asio-tone]')?.click()`);
      const tomOk = await waitFor(`(() => { const b = document.querySelector('[data-asio-tone]'); return !!b && !b.disabled && b.textContent === ${JSON.stringify(rotuloTom)}; })()`, 6000);
      ok('botão Tom 440 Hz conclui sem travar', tomOk && !!rotuloTom, `rótulo=${JSON.stringify(rotuloTom)}`);
      await esperar(300);

      // ---- Persistência ----
      const salvo = await ev(`(() => { try { const k = Object.keys(localStorage).find((x) => x.startsWith('castdeck.asio.v1.')); return k ? localStorage.getItem(k) : ''; } catch { return ''; } })()`);
      ok('conexões ASIO salvas no localStorage', /asio:in|"inputs":\[\{/.test(salvo || '') && /"outputs":\[\{/.test(salvo || ''), String(salvo).slice(0, 200));

      // ---- Tela estilo REAPER: faixas de canais, taxa/bloco e aplicação ao vivo ----
      const apiCfg = async () => (await fetch(`${BASE}/api/asio/config?driver=${encodeURIComponent(driverTeste)}`)).json();
      const cfg0 = await apiCfg();
      ok('config inicial do driver tem todos os canais e não pede taxa/bloco', cfg0.config?.inputs?.enabled === true && cfg0.config.inputs.last >= 1 && cfg0.config.outputs.last >= 1 && cfg0.config.requestRate.enabled === false && cfg0.config.requestBuffer.enabled === false, JSON.stringify(cfg0.config));
      const oc = JSON.parse(await ev(`JSON.stringify({ inF: document.querySelectorAll('#asio-in-first option').length, inL: document.querySelectorAll('#asio-in-last option').length, outF: document.querySelectorAll('#asio-out-first option').length, outL: document.querySelectorAll('#asio-out-last option').length })`));
      ok('Primeiro/Último listam os canais do driver', oc.inF >= 1 && oc.inL >= 1 && oc.outF >= 1 && oc.outL >= 1, JSON.stringify(oc));

      // Desmarca "Habilitar entradas": faixa desabilita, salva no servidor e a entrada ativa (fora da faixa) é removida.
      await ev(`document.querySelector('#asio-in-enabled')?.click()`);
      const inOff = await waitFor(`(() => { const s = window.__castdeck.asio; return s.inputs.size === 0 && document.querySelector('#asio-in-first')?.disabled && document.querySelector('#asio-in-pair')?.disabled; })()`, 8000);
      const cfgOff = await apiCfg();
      ok('desmarcar "Habilitar entradas" aplica e remove a entrada ativa', inOff && cfgOff.config?.inputs?.enabled === false, JSON.stringify(cfgOff.config?.inputs));
      ok('entrada removida também sai do mixer', await waitFor(`![...window.__castdeck.mixer.sources.keys()].some((k) => String(k).startsWith('asio:in:'))`, 4000));

      // Marca de novo e restringe a faixa de entrada ao canal 2 (índice 1), como no REAPER.
      await ev(`document.querySelector('#asio-in-enabled')?.click()`);
      await waitFor(`!!document.querySelector('#asio-in-first') && !document.querySelector('#asio-in-first').disabled`, 5000);
      await ev(`(() => { const f = document.querySelector('#asio-in-first'); f.value = '1'; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const pairRestr = await waitFor(`(() => { const p = document.querySelector('#asio-in-pair'); return !!p && !p.disabled && p.options.length === 1 && p.options[0].value === '1'; })()`, 8000);
      // O PUT é debounced (~350 ms): espera o servidor confirmar a nova faixa antes de conferir.
      const rangeSaved = await waitFor(`(async () => { const c = await fetch('/api/asio/config?driver=${encodeURIComponent(driverTeste)}').then((r) => r.json()); return c.config?.inputs?.enabled === true && c.config.inputs.first === 1 && c.config.inputs.last === 1; })()`, 8000, 250);
      const cfgR = await apiCfg();
      ok('faixa de entrada restrita (Primeiro=2, Último=2) limita os pares e salva no servidor', pairRestr && rangeSaved && cfgR.config?.inputs?.first === 1 && cfgR.config?.inputs?.last === 1, JSON.stringify(cfgR.config?.inputs));
      await ev(`document.querySelector('#asio-in-add')?.click()`);
      const inCh2 = await waitFor(`(() => { const s = [...window.__castdeck.asio.inputs.values()][0]; return !!s && s.channels.length === 1 && s.channels[0] === 1; })()`, 9000);
      ok('entrada criada dentro da faixa usa só o canal 2 (índice 1)', inCh2, await ev(`JSON.stringify([...window.__castdeck.asio.inputs.values()].map((s) => s.channels))`));
      await waitFor(`[...window.__castdeck.asio.inputs.values()][0]?.status === 'live'`, 9000);
      // Restaura a faixa de entrada completa: a entrada do canal 2 continua válida e volta a ficar "live".
      await ev(`(() => { const f = document.querySelector('#asio-in-first'); f.value = '0'; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const restoredRange = await waitFor(`(() => { const f = document.querySelector('#asio-in-first'); return !!f && f.options.length >= 2 && [...window.__castdeck.asio.inputs.values()][0]?.status === 'live'; })()`, 9000);
      ok('restaurar a faixa mantém a entrada válida (reconecta sozinha)', restoredRange, await ev(`JSON.stringify([...window.__castdeck.asio.inputs.values()].map((s) => s.status + ':' + s.channels))`));

      // "Solicitar taxa de amostragem" e "Solicitar tamanho de bloco"
      await ev(`document.querySelector('#asio-req-rate')?.click()`);
      await waitFor(`!document.querySelector('#asio-rate-val')?.disabled`, 4000);
      await ev(`(() => { const r = document.querySelector('#asio-rate-val'); r.value = '48000'; r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await ev(`document.querySelector('#asio-req-buf')?.click()`);
      await waitFor(`!document.querySelector('#asio-buf-val')?.disabled`, 4000);
      await ev(`(() => { const b = document.querySelector('#asio-buf-val'); b.value = '256'; b.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const reqOk = await waitFor(`(async () => { const c = await fetch('/api/asio/config?driver=${encodeURIComponent(driverTeste)}').then((r) => r.json()); return c.config?.requestRate?.enabled === true && c.config.requestRate.value === 48000 && c.config.requestBuffer?.enabled === true && c.config.requestBuffer.value === 256; })()`, 9000, 250);
      const cfgReq = await apiCfg();
      ok('Solicitar taxa/bloco são salvos no servidor', reqOk, JSON.stringify({ r: cfgReq.config?.requestRate, b: cfgReq.config?.requestBuffer }));
      ok('saída ASIO continua ao vivo após aplicar as configurações', await waitFor(`(() => { const s = [...window.__castdeck.asio.outputs.values()][0]; return !!s && s.status === 'live'; })()`, 10000), await ev(`JSON.stringify([...window.__castdeck.asio.outputs.values()].map((s) => ({ st: s.status, f: s.frames })))`));
      await esperar(400);

      // ---- Remoção ----
      await ev(`document.querySelector('[data-asio-remove-out]')?.click()`);
      ok('saída removida pelo painel', await waitFor(`window.__castdeck.asio.outputs.size === 0`, 4000));
      await ev(`document.querySelector('[data-asio-remove-in]')?.click()`);
      ok('entrada removida pelo painel', await waitFor(`window.__castdeck.asio.inputs.size === 0`, 4000));
      const somNoMixer = await waitFor(`!Object.keys(window.__castdeck.mixer.sources).length || ![...window.__castdeck.mixer.sources.keys()].some((k) => String(k).startsWith('asio:in:'))`, 3000);
      ok('entrada some do mixer ao remover', somNoMixer);
    }

    // ---- "＋ Fontes → Áudio → Fonte ASIO": adicionar ASIO como fonte pelo catálogo ----
    await esperar(300);
    await ev(`document.querySelector('#add-cam-tile')?.click()`);
    const temOpcao = await waitFor(`!!document.querySelector('.addcam-opt[data-pick="asio"]')`, 6000);
    const textoOpcao = await ev(`document.querySelector('.addcam-opt[data-pick="asio"]')?.innerText?.replace(/\\s+/g, ' ') || ''`);
    ok('catálogo + Fontes → Áudio lista "Fonte ASIO"', temOpcao && /Fonte ASIO|ASIO Source/.test(textoOpcao) && /ASIO/.test(textoOpcao), textoOpcao);
    await ev(`document.querySelector('.addcam-opt[data-pick="asio"]')?.click()`);
    const dlgAs = await waitFor(`!!document.querySelector('#as-driver') && !!document.querySelector('#as-pair')`, 6000);
    ok('"Fonte ASIO" abre o seletor de driver/canais', dlgAs);
    if (dlgAs) {
      await ev(`(() => { const s = document.querySelector('#as-driver'); s.value = '${driverTeste}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const prontoAs = await waitFor(`(() => { const p = document.querySelector('#as-pair'); const b = document.querySelector('#as-add'); return !!p && !p.disabled && p.options.length > 0 && !!b && !b.disabled; })()`, 9000);
      const textoStatus = await ev(`document.querySelector('#as-status')?.innerText?.replace(/\\s+/g, ' ') || ''`);
      ok('seletor sonda o driver e habilita os canais', prontoAs && /Pronto|Ready/.test(textoStatus), textoStatus.slice(0, 120));
      const parAs = await ev(`document.querySelector('#as-pair')?.value || ''`);
      await ev(`document.querySelector('#as-add')?.click()`);
      const fonteCriada = await waitFor(`window.__castdeck.asio.inputs.size >= 1 && !document.querySelector('#as-add')`, 8000);
      ok('"Adicionar fonte" cria a fonte ASIO', fonteCriada);
      const infoFonte = await ev(`(() => { const s = [...window.__castdeck.asio.inputs.values()][0]; if (!s) return null; const mx = window.__castdeck.mixer.sources.has(s.id); const aux = (window.__castdeck.S.local.audioSources || []).find((x) => x.id === s.id); return JSON.stringify({ id: s.id, name: s.name, ch: s.channels, tag: s.tag, noMixer: mx, auxTag: aux?.tag || '' }); })()`);
      const inf = infoFonte ? JSON.parse(infoFonte) : null;
      ok('fonte ASIO entra no mixer com tag ASIO', !!inf && inf.noMixer === true && inf.tag === 'ASIO' && inf.auxTag === 'ASIO' && inf.ch.join(',') === parAs, infoFonte);
      const fonteViva = await waitFor(`(() => { const s = [...window.__castdeck.asio.inputs.values()][0]; return !!s && s.status === 'live' && s.frames > 0; })()`, 9000);
      ok('fonte ASIO adicionada fica ao vivo', fonteViva);
      await esperar(400);
      await ev(`(() => { const id = [...window.__castdeck.asio.inputs.keys()][0]; if (id) window.__castdeck.asio.removeInput(id); })()`);
      ok('fonte ASIO removida ao final', await waitFor(`window.__castdeck.asio.inputs.size === 0`, 4000));
    }
    // "Abrir configurações ASIO" no seletor leva à aba ASIO do painel
    await esperar(500);
    await ev(`document.querySelector('#add-cam-tile')?.click()`);
    await waitFor(`!!document.querySelector('.addcam-opt[data-pick="asio"]')`, 5000);
    await ev(`document.querySelector('.addcam-opt[data-pick="asio"]')?.click()`);
    await waitFor(`!!document.querySelector('#as-open-settings')`, 6000);
    await ev(`document.querySelector('#as-open-settings')?.click()`);
    const foiPainel = await waitFor(`(() => { const p = document.querySelector('#panel-asio'); return !!p && p.classList.contains('active') && !!p.querySelector('#asio-device'); })()`, 6000);
    ok('"Abrir configurações ASIO" leva à aba ASIO', foiPainel);

    // ---- Botão "+ ASIO" no topo do Mixer abre o mesmo seletor ----
    await ev(`document.querySelector('.grp[data-group="audio"]')?.click(); document.querySelector('.tab[data-tab="audio"]')?.click();`);
    const temBtnMixer = await waitFor(`!!document.querySelector('#ax-add-asio')`, 6000);
    ok('Mixer tem o botão "+ ASIO" em Adicionar fonte', temBtnMixer);
    if (temBtnMixer) {
      await ev(`document.querySelector('#ax-add-asio')?.click()`);
      ok('botão "+ ASIO" do Mixer abre o seletor de Fonte ASIO', await waitFor(`!!document.querySelector('#as-driver')`, 6000));
      await ev(`document.querySelector('.modal-back [data-close]')?.click()`);
      await esperar(250);
    }

    // ---- Outros locais do app com entrada/saída de áudio (também com ASIO) ----
    // (o painel do Mixer já está aberto nesta altura: aba Áudio → Mixer)
    await ev(`document.querySelector('.grp[data-group="audio"]')?.click(); document.querySelector('.tab[data-tab="audio"]')?.click();`);
    const optIn = await waitFor(`!!document.querySelector('#ax-add-dev option[value^="asio:"]')`, 8000);
    ok('Mixer → Adicionar fonte: seletor lista entradas ASIO', optIn, await ev(`[...(document.querySelector('#ax-add-dev')?.options || [])].map((o) => o.textContent).join(' | ')`));
    if (optIn) {
      await ev(`(() => { const s = document.querySelector('#ax-add-dev'); s.value = [...s.options].find((o) => o.value.startsWith('asio:')).value; })()`);
      const labelIn = await ev(`document.querySelector('#ax-add-dev')?.selectedOptions?.[0]?.textContent || ''`);
      await ev(`document.querySelector('#ax-add-input')?.click()`);
      const criadaIn = await waitFor(`window.__castdeck.asio.inputs.size >= 1`, 8000);
      const detIn = await ev(`JSON.stringify([...window.__castdeck.asio.inputs.values()].map((s) => ({ ch: s.channels, tag: s.tag, name: s.name, status: s.status })))`);
      ok('"+ Entrada" com opção ASIO cria a fonte no mixer', criadaIn && /"tag":"ASIO"/.test(detIn || ''), `${labelIn} :: ${detIn}`);
      await waitFor(`[...window.__castdeck.asio.inputs.values()][0]?.status === 'live'`, 9000);
      await ev(`(() => { const id = [...window.__castdeck.asio.inputs.keys()][0]; if (id) window.__castdeck.asio.removeInput(id); })()`);
      await waitFor(`window.__castdeck.asio.inputs.size === 0`, 4000);
      await esperar(400);
    }

    const selectAsioOption = async (sel) => {
      await waitFor(`!!document.querySelector('${sel} option[value^="asio:"]')`, 8000);
      await ev(`(() => { const s = document.querySelector('${sel}'); if (!s) return; s.value = [...s.options].find((o) => o.value.startsWith('asio:')).value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    };
    const selectEmpty = async (sel) => {
      await ev(`(() => { const s = document.querySelector('${sel}'); if (!s) return; s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    };
    // Bus A
    await selectAsioOption('[data-bus-dev="A"]');
    const busA = await waitFor(`(() => { const o = [...window.__castdeck.asio.outputs.values()].find((x) => x.source === 'A'); return !!o && o.status === 'live' && o.frames > 0; })()`, 9000);
    ok('Mixer → seletor do bus A envia o bus para o ASIO', busA, await ev(`JSON.stringify([...window.__castdeck.asio.outputs.values()].map((s) => ({ src: s.source, st: s.status, f: s.frames })))`));
    const busAVal = await waitFor(`(document.querySelector('[data-bus-dev="A"]')?.value || '').startsWith('asio:')`, 6000);
    ok('seletor do bus A permanece com a saída ASIO selecionada', busAVal);
    await selectEmpty('[data-bus-dev="A"]');
    ok('voltar para "Sem saída" remove a saída ASIO do bus A', await waitFor(`![...window.__castdeck.asio.outputs.values()].some((x) => x.source === 'A')`, 5000));

    // Master (Programa)
    await selectAsioOption('#ax-master-dev');
    const progOut = await waitFor(`(() => { const o = [...window.__castdeck.asio.outputs.values()].find((x) => x.source === 'program'); return !!o && o.status === 'live'; })()`, 9000);
    ok('Mixer → seletor de saída do Master envia o Programa para o ASIO', progOut);
    await selectEmpty('#ax-master-dev');
    ok('remover a saída ASIO do Master', await waitFor(`![...window.__castdeck.asio.outputs.values()].some((x) => x.source === 'program')`, 6000));

    // Retorno / Fone (monitor)
    await selectAsioOption('#spk');
    const monOut = await waitFor(`(() => { const o = [...window.__castdeck.asio.outputs.values()].find((x) => x.source === 'monitor'); return !!o && o.status === 'live'; })()`, 9000);
    ok('Mixer → "Saída de áudio" do Retorno envia o monitor para o ASIO', monOut);
    const monGain = await waitFor(`(() => { const g = window.__castdeck.mixer.monitorOut?.gain?.value ?? 1; return g < 0.05; })()`, 5000);
    ok('saída padrão do retorno fica muda quando o ASIO assume o monitor', monGain, await ev(`String(window.__castdeck.mixer.monitorOut?.gain?.value)`));
    await selectEmpty('#spk');
    const monBack = await waitFor(`(() => { const o = [...window.__castdeck.asio.outputs.values()].some((x) => x.source === 'monitor'); const g = window.__castdeck.mixer.monitorOut?.gain?.value ?? 0; return !o && g > 0.9; })()`, 6000);
    ok('voltar a saída padrão reativa o retorno e remove a saída ASIO "monitor"', monBack);
    await esperar(300);

    // Intercom → Saída de áudio
    await ev(`document.querySelector('.grp[data-group="audio"]')?.click(); document.querySelector('.tab[data-tab="intercom"]')?.click();`);
    const icOpt = await waitFor(`!!document.querySelector('#ic-out-dev option[value^="asio:"]')`, 8000);
    ok('Intercom → seletor de saída de áudio lista opções ASIO', icOpt);
    if (icOpt) {
      await selectAsioOption('#ic-out-dev');
      const icOut = await waitFor(`[...window.__castdeck.asio.outputs.values()].some((x) => x.source === 'monitor')`, 8000);
      ok('Intercom → selecionar ASIO envia o retorno para o ASIO', icOut);
      // O painel do Intercom é redesenhado quando a saída ASIO é criada: espera o seletor refletir
      // o valor e os handlers serem religados antes de voltar para a saída padrão.
      await waitFor(`(document.querySelector('#ic-out-dev')?.value || '').startsWith('asio:')`, 6000);
      await esperar(350);
      await selectEmpty('#ic-out-dev');
      ok('Intercom → voltar à saída padrão remove a saída ASIO', await waitFor(`![...window.__castdeck.asio.outputs.values()].some((x) => x.source === 'monitor')`, 6000));
      await esperar(300);
    }

    // ASIO → Saídas: fonte "Retorno / Fone (monitor)" disponível
    await ev(`document.querySelector('.tab[data-tab="asio"]')?.click();`);
    await waitFor(`!!document.querySelector('#asio-out-source')`, 6000);
    ok('Aba ASIO → Saídas oferece a fonte "Retorno / Fone (monitor)"', await ev(`!!document.querySelector('#asio-out-source option[value="monitor"]')`));

    // Fontes → Entrada de áudio → "Escolher fonte ASIO…"
    await ev(`document.querySelector('#add-cam-tile')?.click()`);
    await waitFor(`!!document.querySelector('.addcam-opt[data-pick="audio-in"]')`, 6000);
    await ev(`document.querySelector('.addcam-opt[data-pick="audio-in"]')?.click()`);
    const temAi = await waitFor(`!!document.querySelector('#ai-dev') && !!document.querySelector('#ai-asio')`, 6000);
    ok('Fontes → Entrada de áudio oferece "Escolher fonte ASIO…"', temAi);
    if (temAi) {
      await ev(`document.querySelector('#ai-asio')?.click()`);
      ok('"Escolher fonte ASIO…" abre o seletor de Fonte ASIO', await waitFor(`!!document.querySelector('#as-driver')`, 6000));
      await ev(`document.querySelector('.modal-back [data-close]')?.click()`);
      await esperar(300);
    }
  }

  const errosReais = erros.filter((e) => !/favicon|net::ERR_|Failed to load resource/i.test(String(e)));
  ok('sem exceções JavaScript no estúdio', errosReais.length === 0, errosReais.join(' | '));
} catch (e) {
  ok('execução do teste', false, e.stack || e.message);
} finally {
  try { cdp?.close(); } catch { }
  try { browser.kill('SIGKILL'); } catch { }
  try { srv.kill('SIGKILL'); } catch { }
  await esperar(600);
  try { fs.rmSync(PERFIL, { recursive: true, force: true }); } catch { }
  try { fs.rmSync(DADOS, { recursive: true, force: true }); } catch { }
}
console.log(falhas ? `\nASIO_UI_FAIL (${falhas})` : '\nASIO_UI_OK');
process.exit(falhas ? 1 : 0);

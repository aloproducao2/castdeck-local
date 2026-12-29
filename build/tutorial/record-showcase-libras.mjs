// Showcase dedicado à Libras Automática do CastDeck Local v2.2.2.
// Grava o estúdio real via CDP (:9335) em servidor isolado (:3200) com cache VLibras 3D.
import { openPage, BASE, sleep, recStart, recFocus, recPause, recStop } from './tut-lib.mjs';

async function scrollCenter(p, sel) {
  await p.ev(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await sleep(180);
}

async function runLiveSentence(p, text, stepMs = 135) {
  const words = text.split(/\s+/).filter(Boolean);
  // Atualiza campo de teste visível e dispara sinalização real em Libras
  await p.ev(`(() => {
    const inp = document.querySelector('#lb-test-inp');
    if (inp) inp.value = ${JSON.stringify(text)};
  })()`);
  const hasBtn = await p.ev(`!!document.querySelector('#lb-test-btn')`);
  if (hasBtn) {
    await p.click('#lb-test-btn', { wait: 450, after: 150 });
  } else {
    // Quando o painel lateral já foi fechado (cena Vertical 9:16), traduz e envia direto para o player 3D
    await p.ev(`(async () => {
      const r = await fetch('/api/libras/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: ${JSON.stringify(text)}, mode: 'local' }),
      }).then((x) => x.json()).catch(() => null);
      const lb = window.__castdeck?.comp?.libras;
      if (lb && r?.gloss) {
        lb.lastText = ${JSON.stringify(text)};
        lb.gloss = r.gloss;
        const ifr = document.querySelector('#cd-libras-host iframe');
        ifr?.contentWindow?.__librasPlayer?.playGloss?.(r.gloss);
      }
    })()`);
  }
  // Revela legenda ao vivo palavra a palavra no compositor (PGM 16:9 e Vertical 9:16) em sincronia com os sinais
  await p.ev(`(() => {
    const cc = window.__castdeck?.comp?.cc;
    if (!cc) return;
    cc.show = true;
    cc.style = { size: 'm', lines: 2, color: '#ffffff', bgColor: '#000000', bg: 0.78, upper: false };
    cc.partial = '';
  })()`);
  for (let i = 1; i <= words.length; i++) {
    const partial = words.slice(0, i).join(' ');
    await p.ev(`(() => {
      const cc = window.__castdeck?.comp?.cc;
      if (!cc) return;
      cc.show = true;
      cc.partial = ${JSON.stringify(partial)};
      cc.t = performance.now();
    })()`);
    await sleep(stepMs);
  }
  await p.ev(`(() => {
    const cc = window.__castdeck?.comp?.cc;
    if (!cc) return;
    const prev = Array.isArray(cc.items) ? cc.items.slice(-2) : [];
    cc.items = [...prev, { id: Date.now(), text: ${JSON.stringify(text)} }].slice(-2);
    cc.text = cc.items.map((x) => x.text).join(' ');
    cc.partial = '';
    cc.t = performance.now();
  })()`);
}

try {
  const p = await openPage(`${BASE}/`, { cam: 'host', left: 0 });
  await p.waitFor(`!!document.querySelector('#ns-name')`);
  await sleep(600);
  await p.ev(`fetch('/api/tunnel/stop',{method:'POST'}).catch(()=>{})`);
  await sleep(500);
  await p.ev(`document.querySelector('.tun-card.err')?.remove()`);

  // Cria estúdio de demonstração antes de ligar a gravação
  await p.type('#ns-name', 'CastDeck · Acessibilidade ao Vivo', { delay: 18 });
  await p.click('#new-studio button', { wait: 400, after: 400 });
  await p.waitFor(`!!document.querySelector('#lb-go')`);
  await sleep(400);
  await p.ev(`document.querySelector('#lb-name').value = 'Apresentador'`);
  await p.click('#lb-go', { wait: 400, after: 600 });
  await p.waitFor(`!!window.__castdeck`);
  await sleep(1200);
  // Dispensa o tour inicial e garante barra lateral aberta
  await p.ev(`document.querySelector('#studio-tour-skip, .tour-skip')?.click()`);
  await sleep(400);
  await p.ev(`document.querySelector('#studio-tour-skip, .tour-skip')?.click()`);
  await p.ev(`(() => {
    const s = document.querySelector('.studio');
    const b = document.querySelector('#btn-side-mini');
    if (s?.classList.contains('side-mini')) b?.click();
  })()`);
  await sleep(700);

  // Garante painel lateral fechado na abertura hero para exibir a mesa limpa com Preview + PGM
  await p.ev(`document.querySelector('#side-drawer-close')?.click()`);
  await sleep(600);

  // Inicia gravação limpa a partir daqui
  recStart();
  await recFocus(p);

  // Cena 1 — Abertura no Estúdio
  await p.step('CASTDECK v2.2.2 · LIBRAS AUTOMÁTICA');
  await p.cap('Acessibilidade em tempo real nas suas transmissões', 'Legendas ao vivo + intérprete 3D rodando 100% local');
  await sleep(3200);

  // Cena 2 — Abrir Legendas e ligar Libras Automática
  await p.step('1 · ATIVAÇÃO EM 1 CLIQUE');
  await p.cap('Ative na aba Legendas sem token pago e sem nuvem externa');
  await p.click('.grp[data-group="captions"]', { wait: 850, after: 600 });
  await p.waitFor(`!!document.querySelector('#lb-on')`, 8000);
  await sleep(500);
  const accOpen = await p.ev(`!!document.querySelector('.lb-card')?.open`);
  if (!accOpen) {
    await scrollCenter(p, '.lb-card > summary');
    await p.click('.lb-card > summary', { wait: 500, after: 450 });
  }
  await scrollCenter(p, '.lb-card label.cc-master .switch');
  await p.click('.lb-card label.cc-master .switch', { wait: 700, after: 350 });
  if (!(await p.ev(`!!document.querySelector('#lb-on')?.checked`))) {
    await p.ev(`document.querySelector('#lb-on')?.click()`);
  }

  // Aguarda o motor 3D VLibras carregar sem longas esperas mortas no vídeo
  const tWait0 = Date.now();
  await sleep(900);
  if (!(await p.ev(`!!window.__castdeck?.comp?.libras?.ready`))) {
    recPause(true);
    await p.waitFor(`!!window.__castdeck?.comp?.libras?.ready`, 45000);
    await sleep(400);
    recPause(false);
  }
  console.log('Unity ready em ms:', Date.now() - tWait0);
  await sleep(1000);

  // Cena 3 — Tradução ao vivo (Fala/Legenda + Glosa + Sinais em 1.85x)
  await p.step('2 · TRADUÇÃO INSTANTÂNEA + LEGENDA');
  await p.cap('Fala → Glosa → Sinais em 3D (1,85×) sem cortar palavras');
  await sleep(1800);
  await p.cap(''); // Limpa barra inferior para exibir legenda e intérprete sem obstrução
  await scrollCenter(p, '#lb-test-inp');

  await runLiveSentence(p, 'Olá pessoal, sejam bem-vindos à transmissão ao vivo!', 130);
  await sleep(2200);
  await runLiveSentence(p, 'Hoje apresentamos Libras Automática com qualidade profissional.', 125);
  await sleep(2600);

  // Cena 4 — Recorte transparente (Chroma) + 3 Avatares (Ícaro, Hosana e Guga)
  await p.step('3 · RECORTE TRANSPARENTE & 3 AVATARES');
  await p.cap('Recorte limpo sem fundo direto sobre o vídeo + Ícaro, Hosana e Guga');
  await scrollCenter(p, '#lb-bgmode');
  await p.moveTo('#lb-bgmode', 850);
  await p.ev(`(() => {
    const sel = document.querySelector('#lb-bgmode');
    if (sel) { sel.value = 'chroma'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  })()`);
  await sleep(1400);
  await scrollCenter(p, '[data-lb-avatar="hosana"]');
  await p.click('[data-lb-avatar="hosana"]', { wait: 750, after: 700 });
  await p.cap('');
  await runLiveSentence(p, 'Obrigado pela audiência hoje no Brasil!', 130);
  await sleep(2400);
  await scrollCenter(p, '[data-lb-avatar="guga"]');
  await p.click('[data-lb-avatar="guga"]', { wait: 750, after: 800 });
  await sleep(1200);

  // Cena 5 — Posição, Tamanho e Vertical 9:16 simultâneo
  await p.step('4 · POSIÇÃO LIVRE & VERTICAL 9:16');
  await p.cap('Posição (-25% a 125%) e tamanho independentes para 16:9 e Vertical 9:16');
  await scrollCenter(p, '#lb-size-rng');
  await p.moveTo('#lb-size-rng', 750);
  await p.ev(`(() => {
    const r = document.querySelector('#lb-size-rng');
    if (r) { r.value = '28'; r.dispatchEvent(new Event('input', { bubbles: true })); }
  })()`);
  await sleep(800);
  await scrollCenter(p, '[data-lb-grid="16:9"] button[data-x="100"][data-y="0"]');
  await p.click('[data-lb-grid="16:9"] button[data-x="100"][data-y="0"]', { wait: 650, after: 800 });
  await p.click('[data-lb-grid="16:9"] button[data-x="100"][data-y="100"]', { wait: 650, after: 700 });
  await p.click('#btn-vertical', { wait: 850, after: 900 });
  await scrollCenter(p, '[data-lb-target="9:16"]');
  await p.click('[data-lb-target="9:16"]', { wait: 650, after: 550 });
  await scrollCenter(p, '#lb-size-rng');
  await p.ev(`(() => {
    const r = document.querySelector('#lb-size-rng');
    if (r) { r.value = '38'; r.dispatchEvent(new Event('input', { bubbles: true })); }
  })()`);
  await sleep(700);
  await p.click('#side-drawer-close', { wait: 700, after: 700 });
  await p.cap('');

  // Gran Finale exibindo Prévia + PGM 16:9 + Vertical 9:16 lado a lado
  await p.step('CASTDECK LOCAL v2.2.2 · cast.flue.live');
  await runLiveSentence(p, 'Agora sua live no 16:9 e no Vertical 9:16 é acessível para todos!', 120);
  await sleep(2800);

  await p.cap('CastDeck Local v2.2.2 — Libras Automática grátis e 100% offline', 'Baixe em cast.flue.live');
  await sleep(2600);
  await p.cap('');
  await p.step('');
  await sleep(500);

  const count = await recStop();
  console.log('Libras showcase frames gravados:', count);
  console.log('JS errors:', JSON.stringify(p.errors));
  await p.close().catch(() => {});
  process.exit(0);
} catch (e) {
  console.error('FALHA showcase-libras:', e.stack || e);
  await recStop().catch(() => {});
  process.exit(1);
}

// Showcase LIMPO (sem tarjas, sem badges e sem cursor parado em cenas de B-roll) para edição de vídeo posterior.
// Usa NO_CAPTION=1 + alta fluidez nos blocos de sinalização em 3D (Ícaro, Hosana e Guga em 16:9 e Vertical 9:16).
import { openPage, BASE, sleep, recStart, recFocus, recPause, recStop } from './tut-lib.mjs';

async function scrollCenter(p, sel) {
  await p.ev(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await sleep(160);
}

async function cursorVisible(p, on) {
  await p.ev(`(() => { const el = document.getElementById('tut-cur'); if (el) { el.style.transition = 'opacity .25s'; el.style.opacity = ${on ? "'1'" : "'0'"}; } })()`);
}

async function runLiveSentence(p, text, stepMs = 125) {
  const words = text.split(/\s+/).filter(Boolean);
  await p.ev(`(() => {
    const inp = document.querySelector('#lb-test-inp');
    if (inp) inp.value = ${JSON.stringify(text)};
  })()`);
  const hasBtn = await p.ev(`!!document.querySelector('#lb-test-btn')`);
  if (hasBtn) {
    await cursorVisible(p, true);
    await p.click('#lb-test-btn', { wait: 420, after: 120 });
    await cursorVisible(p, false);
  } else {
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
    const prev = Array.isArray(cc.items) ? cc.items.slice(-1) : [];
    cc.items = [...prev, { id: Date.now(), text: ${JSON.stringify(text)} }].slice(-2);
    cc.text = cc.items.map((x) => x.text).join(' ');
    cc.partial = '';
    cc.t = performance.now();
  })()`);
}

try {
  const p = await openPage(`${BASE}/`, { cam: 'host', left: 0 });
  await p.waitFor(`!!document.querySelector('#ns-name')`);
  await sleep(900);
  await p.ev(`fetch('/api/tunnel/stop',{method:'POST'}).catch(()=>{})`);
  await sleep(600);
  await p.ev(`document.querySelector('.tun-card.err')?.remove()`);

  // Pré-configura estúdio antes da captura
  await p.waitFor(`!!document.querySelector('#ns-name')`);
  await p.type('#ns-name', 'Estúdio CastDeck · Libras', { delay: 16 });
  await p.click('#new-studio button', { wait: 350, after: 350 });
  await p.waitFor(`!!document.querySelector('#lb-go')`);
  await sleep(350);
  await p.ev(`document.querySelector('#lb-name').value = 'Apresentador'`);
  await p.click('#lb-go', { wait: 350, after: 550 });
  await p.waitFor(`!!window.__castdeck`);
  await p.send('Page.bringToFront');
  await sleep(1000);
  await p.ev(`document.querySelector('#studio-tour-skip, .tour-skip')?.click()`);
  await sleep(350);
  await p.ev(`document.querySelector('#studio-tour-skip, .tour-skip')?.click()`);
  await p.ev(`(() => {
    const s = document.querySelector('.studio');
    const b = document.querySelector('#btn-side-mini');
    if (s?.classList.contains('side-mini')) b?.click();
    // Remove eventuais avisos transitórios e garante câmera viva antes de gravar
    document.querySelectorAll('.toast, .toast-item').forEach((t) => t.remove());
  })()`);
  await p.waitFor(`(() => {
    const v = [...document.querySelectorAll('video')].find((x) => x.videoWidth > 0);
    return !!v;
  })()`, 12000).catch(() => {});
  await sleep(600);
  await p.ev(`document.querySelectorAll('.toast, .toast-item').forEach((t) => t.remove())`);

  // Gravação LIMPA (sem #tut-cap nem #tut-step)
  recStart();
  await recFocus(p);

  // 1) Take limpo de abertura no estúdio (2,5 s)
  await cursorVisible(p, false);
  await sleep(2400);

  // 2) Abrir aba Legendas e ativar Libras Automática (cursor visível guiando o clique)
  await cursorVisible(p, true);
  await p.click('.grp[data-group="captions"]', { wait: 750, after: 550 });
  await p.waitFor(`!!document.querySelector('#lb-on')`, 8000);
  await sleep(400);
  if (!(await p.ev(`!!document.querySelector('.lb-card')?.open`))) {
    await scrollCenter(p, '.lb-card > summary');
    await p.click('.lb-card > summary', { wait: 450, after: 400 });
  }
  await scrollCenter(p, '.lb-card label.cc-master .switch');
  await p.click('.lb-card label.cc-master .switch', { wait: 650, after: 350 });
  if (!(await p.ev(`!!document.querySelector('#lb-on')?.checked`))) {
    await p.ev(`document.querySelector('#lb-on')?.click()`);
  }

  // Aguarda Unity pronto sem tempo morto na gravação
  await sleep(800);
  if (!(await p.ev(`!!window.__castdeck?.comp?.libras?.ready`))) {
    recPause(true);
    await p.waitFor(`!!window.__castdeck?.comp?.libras?.ready`, 45000);
    await sleep(400);
    recPause(false);
  }
  await cursorVisible(p, false);
  await sleep(1000);

  // 3) Take 1: Ícaro no modo Janela Acessível + Legendas ao vivo em sincronia (~10s contínuos para corte)
  await scrollCenter(p, '#lb-test-inp');
  await runLiveSentence(p, 'Olá pessoal, sejam bem-vindos à nossa transmissão ao vivo no CastDeck!', 120);
  await sleep(2600);
  await runLiveSentence(p, 'Agora sua live conta com legendas ao vivo e intérprete 3D de Libras em tempo real.', 115);
  await sleep(3400);

  // 4) Take 2: Troca para Recorte Transparente (chroma) + Hosana (~10s limpos)
  await cursorVisible(p, true);
  await scrollCenter(p, '#lb-bgmode');
  await p.moveTo('#lb-bgmode', 750);
  await p.ev(`(() => {
    const sel = document.querySelector('#lb-bgmode');
    if (sel) { sel.value = 'chroma'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  })()`);
  await sleep(1100);
  await scrollCenter(p, '[data-lb-avatar="hosana"]');
  await p.click('[data-lb-avatar="hosana"]', { wait: 650, after: 600 });
  await cursorVisible(p, false);
  await runLiveSentence(p, 'Recorte transparente direto sobre o programa sem depender de servidor externo!', 120);
  await sleep(3600);

  // 5) Take 3: Troca para Guga + Posição/Tamanho + Vertical 9:16 aberto (~12s limpos para edição)
  await cursorVisible(p, true);
  await scrollCenter(p, '[data-lb-avatar="guga"]');
  await p.click('[data-lb-avatar="guga"]', { wait: 650, after: 700 });
  await scrollCenter(p, '#lb-size-rng');
  await p.moveTo('#lb-size-rng', 600);
  await p.ev(`(() => {
    const r = document.querySelector('#lb-size-rng');
    if (r) { r.value = '28'; r.dispatchEvent(new Event('input', { bubbles: true })); }
  })()`);
  await sleep(700);
  await scrollCenter(p, '[data-lb-grid="16:9"] button[data-x="100"][data-y="0"]');
  await p.click('[data-lb-grid="16:9"] button[data-x="100"][data-y="0"]', { wait: 550, after: 750 });
  await p.click('[data-lb-grid="16:9"] button[data-x="100"][data-y="100"]', { wait: 550, after: 650 });

  // Abre Vertical 9:16 e ajusta tamanho/posição no vertical
  await p.click('#btn-vertical', { wait: 750, after: 800 });
  await scrollCenter(p, '[data-lb-target="9:16"]');
  await p.click('[data-lb-target="9:16"]', { wait: 600, after: 500 });
  await scrollCenter(p, '#lb-size-rng');
  await p.ev(`(() => {
    const r = document.querySelector('#lb-size-rng');
    if (r) { r.value = '38'; r.dispatchEvent(new Event('input', { bubbles: true })); }
  })()`);
  await cursorVisible(p, false);
  await sleep(900);

  // 6) Take Hero Final: 16:9 PGM + Vertical 9:16 sinalizando juntos (~8s sem cursor nem tarja)
  await runLiveSentence(p, 'Acessibilidade completa no programa horizontal e no vertical ao mesmo tempo!', 115);
  await sleep(4200);

  // Recolhe o painel lateral direito para dar 1 take final ultra limpo dos monitores + vertical sem menu aberto
  await cursorVisible(p, true);
  await p.click('#btn-side-mini', { wait: 600, after: 600 });
  await cursorVisible(p, false);
  await runLiveSentence(p, 'Obrigado pela audiência hoje no Brasil!', 120);
  await sleep(4000);

  const count = await recStop();
  console.log('Edit showcase frames:', count, 'JS errors:', JSON.stringify(p.errors));
  await p.close().catch(() => {});
  process.exit(0);
} catch (e) {
  console.error('FALHA edit showcase:', e.stack || e);
  await recStop().catch(() => {});
  process.exit(1);
}

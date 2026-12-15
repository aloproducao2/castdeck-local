// Showcase extra: midia/YouTube real, CastLink QR and remote control on a phone-sized window.
// Base env: TUTORIAL_DIR=build/tmp/showcase-extra, servidor :3200, Edge :9335, NO_CAPTION=1.
import { openPage, BASE, CDP, sleep, bsend, recStart, recFocus, recStop } from './tut-lib.mjs';
const byText = (sel, txt) => `js:[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.textContent.includes(${JSON.stringify(txt)}))`;
async function group(p, g, tab) {
  await p.click(`.grp[data-group="${g}"]`, { after: 500 });
  if (tab) {
    const sel = `.tab[data-tab="${tab}"]`;
    await p.waitFor(`!!document.querySelector(${JSON.stringify(sel)})`, 5000).catch(() => {});
    if (await p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return !!e && !e.hidden && e.offsetParent !== null})()`)) await p.click(sel, { after: 800 });
  }
}
try {
  const p = await openPage(`${BASE}/`, { cam: 'host', left: 0 });
  await p.waitFor(`!!document.querySelector('#ns-name')`);
  await sleep(800);
  await p.ev(`fetch('/api/tunnel/stop',{method:'POST'}).catch(()=>{})`);
  await sleep(1000);
  await p.ev(`document.querySelector('.tun-card.err')?.remove()`);
  recStart(); await recFocus(p);
  await p.type('#ns-name', 'Showcase CastDeck');
  await p.click('#new-studio button', { after: 400 });
  await p.waitFor(`!!document.querySelector('#lb-go')`);
  await sleep(600); await p.ev(`document.querySelector('#lb-name').value='Miguel'`); await p.click('#lb-go', { after: 500 });
  await p.waitFor(`!!window.__castdeck`);
  await p.ev(`document.querySelector('#studio-tour-skip')?.click()`);
  await sleep(700);
  await p.ev(`(()=>{const s=document.querySelector('.studio');const b=document.querySelector('#btn-side-mini');if(s?.classList.contains('side-mini'))b?.click()})()`);
  await sleep(1700);

  // Media + YouTube real clip
  await group(p, 'content', 'media');
  await sleep(1200);
  const midia = await p.ev(`(()=>{const b=document.querySelector('#yt-body');return b&&b.hidden?false:true})()`);
  if (!midia) await p.click('#yt-toggle', { after: 500 });
  await p.type('#yt-url', 'https://www.youtube.com/watch?v=zoXTYrtksNE', { delay: 12 });
  await p.click('#yt-go', { after: 800 });
  await p.waitFor(`document.querySelector('#yt-status')?.textContent.includes('adicionado') || document.querySelectorAll('.m-card').length>0`, 60000).catch(() => {});
  await sleep(1800);
  const cards = await p.ev(`document.querySelectorAll('.m-card').length`);
  if (cards) {
    const mid = await p.ev(`document.querySelector('.m-card')?.dataset.mid`);
    if (mid) {
      await p.ev(`window.__castdeck.setStage(['${mid}'])`);
      await sleep(1800);
      const play = await p.ev(`!!document.querySelector('.m-card .m-play')`);
      if (play) await p.click('.m-card .m-play', { after: 1200 });
    }
  }
  await sleep(2800);

  // CastLink
  const mochi = await p.ev(`!!document.querySelector('#add-mochi-tile')`);
  if (mochi) {
    await p.click('#add-mochi-tile', { wait: 600, after: 1000 });
    await p.waitFor(`!!document.querySelector('.modal-back')`, 5000).catch(() => {});
    await sleep(3500);
    const qr = await p.ev(`!!document.querySelector('.mochi-code, .camqr-code, .mochi-hero')`);
    if (qr) await p.moveTo('.mochi-code, .camqr-code, .mochi-hero', 1200).catch(() => {});
    await sleep(3000);
    await p.ev(`document.querySelector('.modal-back .modal-x')?.click()`);
    await sleep(800);
  }

  // Remote control in a phone window
  const link = await p.ev(`window.__castdeck.remote.link()`);
  if (link) {
    const r = await openPage(link, { w: 1280, h: 800, left: 120 });
    await r.waitFor(`document.querySelectorAll('.mon').length>0`, 12000).catch(() => {});
    await sleep(2500); await recFocus(r);
    const sw = await r.ev(`!!document.querySelector('[data-act="sw-on"]')`);
    if (sw) { await r.click('[data-act="sw-on"]', { wait: 500, after: 1600 }); }
    await sleep(3000);
    await r.cap?.(''); // no captions
    await sleep(2500);
    const src = await r.ev(`!!document.querySelector('.src')`);
    if (src) await r.click('.src', { wait: 700, after: 1400 });
    const cut = await r.ev(`!!document.querySelector('[data-act="cut"]')`);
    if (cut) await r.click('[data-act="cut"]', { wait: 500, after: 1600 });
    await sleep(3000);
    await r.close?.();
    await recFocus(p);
  }
  await sleep(2000);
  await p.step('');
  await p.cap('');
  await sleep(2500);
  const n = await recStop();
  console.log('extra frames', n);
  await p.close().catch(() => {});
  process.exit(0);
} catch (e) {
  console.error('FALHA extra:', e.stack || e);
  await recStop().catch(() => {});
  process.exit(1);
}

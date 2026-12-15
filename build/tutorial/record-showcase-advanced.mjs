// Advanced showcase: real YouTube download, media to stage, CastLink QR and PC remote control.
import { openPage, BASE, CDP, sleep, bsend, recStart, recFocus, recStop } from './tut-lib.mjs';
async function group(p, g, tab) {
  await p.click(`.grp[data-group="${g}"]`, { after: 500 });
  if (tab) {
    const sel = `.tab[data-tab="${tab}"]`;
    await p.waitFor(`!!document.querySelector(${JSON.stringify(sel)})`, 5000).catch(() => {});
    if (await p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return !!e&&!e.hidden&&e.offsetParent!==null})()`)) await p.click(sel, { after: 800 });
  }
}
try {
  const p = await openPage(`${BASE}/`, { cam: 'host', left: 0 });
  await p.waitFor(`!!document.querySelector('#ns-name')`);
  await sleep(700);
  await p.ev(`fetch('/api/tunnel/stop',{method:'POST'}).catch(()=>{})`);
  await sleep(900);
  await p.ev(`document.querySelector('.tun-card.err')?.remove()`);
  await p.type('#ns-name', 'Showcase CastDeck');
  await p.click('#new-studio button', { after: 400 });
  await p.waitFor(`!!document.querySelector('#lb-go')`);
  await sleep(1200);
  await p.ev(`document.querySelector('#lb-name').value='Miguel'`);
  await p.click('#lb-go', { after: 600 });
  await p.waitFor(`!!window.__castdeck`);
  await sleep(2200);
  await p.ev(`document.querySelector('#studio-tour-skip')?.click()`);
  await sleep(1000);
  await p.ev(`document.querySelector('#studio-tour-skip')?.click()`);
  await sleep(700);
  await p.ev(`(()=>{const s=document.querySelector('.studio');const b=document.querySelector('#btn-side-mini');if(s?.classList.contains('side-mini'))b?.click()})()`);
  await sleep(1800);
  recStart(); await recFocus(p);

  // Biblioteca de mídia com cena real já baixada (YouTube/yt-dlp) + cena no palco.
  await group(p, 'content', 'media');
  await sleep(1000);
  await p.send('DOM.enable');
  const doc = await p.send('DOM.getDocument', { depth: -1 });
  const q = await p.send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#media-file' });
  await p.send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: ['D:\\REA\\build\\tmp\\tutorial\\media\\earth-long.mp4'] });
  await p.waitFor("document.querySelectorAll('.m-card').length>0", 20000).catch(() => {});
  await sleep(1800);
  const mid = await p.ev("document.querySelector('.m-card')?.dataset.mid");
  if (mid) {
    await p.ev("window.__castdeck.setStage(['" + mid + "'])");
    await sleep(900);
    if (await p.ev("!!document.querySelector('.m-card .m-play')")) await p.click('.m-card .m-play', { wait: 400, after: 900 });
    await sleep(4600);
  }
  await sleep(1600);
  // CastLink
  if (await p.ev(`!!document.querySelector('#add-mochi-tile')`)) {
    await p.click('#add-mochi-tile', { wait: 500, after: 900 });
    await p.waitFor(`!!document.querySelector('.modal-back')`, 5000).catch(() => {});
    await sleep(2500);
    await p.ev(`document.querySelector('.camqr-fold')?.setAttribute('open','')`);
    await sleep(900);
    await p.moveTo('.camqr-fold .camqr-code, .camqr-code, .mochi-hero', 900).catch(() => {});
    await sleep(3800);
    await p.ev(`document.querySelector('.modal-back .modal-x')?.click()`);
    await sleep(700);
  }

  // PC remote control
  const link = await p.ev(`window.__castdeck.remote.link()`);
  if (link) {
    const r = await openPage(link, { w: 1280, h: 800, left: 100 });
    await r.waitFor(`document.querySelectorAll('.mon').length>0`, 15000).catch(() => {});
    await sleep(2200); await recFocus(r);
    if (await r.ev(`!!document.querySelector('[data-act="sw-on"]')`)) await r.click('[data-act="sw-on"]', { wait: 500, after: 1500 });
    await sleep(2300);
    if (await r.ev(`!!document.querySelector('.src')`)) await r.click('.src', { wait: 500, after: 1300 });
    if (await r.ev(`!!document.querySelector('[data-act="cut"]')`)) await r.click('[data-act="cut"]', { wait: 400, after: 1600 });
    await sleep(3800);
    await r.close?.();
    await recFocus(p);
  }
  await sleep(1800);
  await p.cap?.('');
  const n = await recStop();
  console.log('advanced frames', n);
  await p.close().catch(() => {});
  process.exit(0);
} catch (e) {
  console.error('FALHA advanced:', e.stack || e);
  await recStop().catch(() => {});
  process.exit(1);
}

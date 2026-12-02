// Fullscreen de páginas web capturadas pelo navegador headless (Browser/DSK).
// O requestFullscreen nativo usa o tamanho físico da tela; em headless isso cresce além do
// viewport capturado e o vídeo aparece cortado. Este shim mantém o fullscreen no viewport da página.
export const BROWSER_FULLSCREEN_SHIM = `(() => {
  if (window.__castdeckFullscreenShim) return;
  window.__castdeckFullscreenShim = true;
  const doc = document;
  let fsEl = null;
  const style = doc.createElement('style');
  style.textContent = 'html.castdeck-fs, html.castdeck-fs body { overflow:hidden!important; width:100%!important; height:100%!important; }'
    + '.castdeck-fs-element { position:fixed!important; inset:0!important; width:100vw!important; height:100vh!important;'
    + ' max-width:none!important; max-height:none!important; margin:0!important; padding:0!important;'
    + ' transform:none!important; z-index:2147483647!important; background:#000!important; }'
    + ' :fullscreen, :-webkit-full-screen { width:100vw!important; height:100vh!important; }';
  const ensureStyle = () => { if (!style.isConnected) (doc.head || doc.documentElement).appendChild(style); };
  const fire = () => {
    try { doc.dispatchEvent(new Event('fullscreenchange')); } catch {}
    try { doc.dispatchEvent(new Event('webkitfullscreenchange')); } catch {}
  };
  const setDocGetter = (name, getter) => {
    try { Object.defineProperty(doc, name, { configurable: true, get: getter }); } catch {}
    try { Object.defineProperty(Document.prototype, name, { configurable: true, get: getter }); } catch {}
  };
  const exit = () => {
    if (!fsEl) return Promise.resolve();
    try { fsEl.classList.remove('castdeck-fs-element'); } catch {}
    fsEl = null;
    doc.documentElement.classList.remove('castdeck-fs');
    setDocGetter('fullscreenElement', () => null);
    setDocGetter('webkitFullscreenElement', () => null);
    fire();
    return Promise.resolve();
  };
  const enter = (el) => {
    if (!el || el === fsEl) return Promise.resolve();
    if (fsEl) exit();
    fsEl = el;
    ensureStyle();
    try { el.classList.add('castdeck-fs-element'); } catch {}
    doc.documentElement.classList.add('castdeck-fs');
    setDocGetter('fullscreenElement', () => fsEl);
    setDocGetter('webkitFullscreenElement', () => fsEl);
    fire();
    return Promise.resolve();
  };
  const proto = Element.prototype;
  proto.requestFullscreen = function () { return enter(this); };
  proto.webkitRequestFullscreen = function () { return enter(this); };
  proto.webkitRequestFullScreen = function () { return enter(this); };
  doc.exitFullscreen = exit;
  doc.webkitExitFullscreen = exit;
  doc.webkitCancelFullScreen = exit;
  try { Object.defineProperty(Document.prototype, 'fullscreenEnabled', { configurable: true, get: () => true }); } catch {}
  try { Object.defineProperty(Document.prototype, 'webkitFullscreenEnabled', { configurable: true, get: () => true }); } catch {}
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && fsEl) { e.preventDefault(); e.stopPropagation(); exit(); }
  }, true);
})();`;

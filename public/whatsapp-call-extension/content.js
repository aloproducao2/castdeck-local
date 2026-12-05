// Laboratório local: content script do WhatsApp Web.
(() => {
  let injected = false;
  function injectPageScript() {
    if (injected) return;
    injected = true;
    try {
      const s = document.createElement('script');
      s.src = chrome.runtime.getURL('inject.js');
      s.onload = () => s.remove();
      (document.head || document.documentElement).appendChild(s);
    } catch {}
    chrome.runtime.sendMessage({ type: 'inject' }, () => void chrome.runtime.lastError);
  }
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const d = event.data;
    if (!d || d.__waLabToContent !== 1 || !d.payload) return;
    chrome.runtime.sendMessage({ type: 'relay', payload: d.payload });
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'bridge-message') return;
    window.postMessage({ __waLabFromContent: 1, data: msg.data }, '*');
  });
  injectPageScript();
})();

// Laboratório local: ponte entre o page-world do WhatsApp Web e o receptor.
const PORTS = [3000, 3100, 3001, 3002];
let portIndex = 0;
let ws = null;
let retry = null;
const outbox = [];
let state = { connected: false, error: null };
function sendToTabs(msg) {
  chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }, (tabs) => {
    for (const tab of tabs) if (tab.id) chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
  });
}
function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const localWs = `ws://127.0.0.1:${PORTS[portIndex]}/wa-call?role=extension`;
  try { ws = new WebSocket(localWs); } catch (e) { retry = setTimeout(connect, 1500); return; }
  ws.onopen = () => { state = { connected: true, error: null }; sendToTabs({ type: 'bridge-status', connected: true }); console.log('[wa-lab-bg] ws open'); for (const m of outbox.splice(0)) { try { ws.send(JSON.stringify(m)); } catch {} } };
  ws.onmessage = (event) => {
    let data; try { data = JSON.parse(event.data); } catch { return; }
    if (data?.type === 'answer' || data?.type === 'ice') sendToTabs({ type: 'bridge-message', data });
  };
  ws.onclose = () => { state = { connected: false, error: null }; sendToTabs({ type: 'bridge-status', connected: false }); ws = null; portIndex = (portIndex + 1) % PORTS.length; clearTimeout(retry); retry = setTimeout(connect, 1500); };
  ws.onerror = () => { state = { connected: false, error: 'WebSocket local indisponível' }; };
}
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA'],
    justification: 'Capturar o áudio da chamada do WhatsApp Web para o laboratório local',
  });
}
async function startAudio() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { ok: false, error: 'aba ativa não encontrada' };
  if (!/web\.whatsapp\.com/.test(tab.url || '')) return { ok: false, error: 'abra o WhatsApp Web na aba ativa' };
  const streamId = await new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (id) => {
      if (chrome.runtime.lastError || !id) reject(new Error(chrome.runtime.lastError?.message || 'tabCapture não devolveu streamId'));
      else resolve(id);
    });
  });
  await ensureOffscreen();
  const r = await chrome.runtime.sendMessage({ type: 'start-audio', streamId, port: PORTS[portIndex] }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
  return r?.ok ? { ok: true } : { ok: false, error: r?.error || 'offscreen não iniciou' };
}
connect();
setInterval(() => { if (!ws || ws.readyState === WebSocket.CLOSED) connect(); }, 3000);
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'inject') {
    const tabId = sender?.tab?.id;
    if (!tabId) return;
    chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', files: ['inject.js'] })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  if (msg.type === 'relay') {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg.payload));
    else { outbox.push(msg.payload); if (outbox.length > 100) outbox.shift(); }
    return;
  }
  if (msg.type === 'capture-audio') {
    startAudio().then(sendResponse).catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  if (msg.type === 'status') { sendResponse({ ...state, tabId: sender?.tab?.id || null }); return; }
});

// Laboratório local: captura o canvas de vídeo remoto da chamada do WhatsApp Web.
// O WhatsApp Web não expõe o vídeo remoto como <video>/track: ele desenha a
// chamada em canvas.waweb-canvas-voipui. Capturamos esse canvas como uma fonte.
(() => {
  if (window.__waLabInjected) return;
  window.__waLabInjected = true;
  const OrigPC = window.RTCPeerConnection;
  if (!OrigPC) return;
  const post = (payload) => window.postMessage({ __waLabToContent: 1, payload }, '*');
  const entries = new Map();
  let canvasEl = null;

  const clean = (raw) => {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const digits = s.replace(/\D/g, '');
    if (digits.length >= 8 && /^[+\d\s().-]+$/.test(s)) return '';
    return s.slice(0, 60);
  };
  function callName() {
    // O nome do contato aparece imediatamente antes do tempo da chamada (ex.: 1:41).
    const lines = String(document.body.innerText || '').split('\n').map((x) => x.trim()).filter(Boolean);
    for (let i = 1; i < lines.length; i++) {
      if (/^\d{1,2}:\d{2}$/.test(lines[i])) {
        const n = clean(lines[i - 1]);
        if (n && !/^(ligação|chamada|conversas|ativa)$/i.test(n)) return n;
      }
    }
    return 'Chamada WhatsApp';
  }
  function snapshot() {
    return [...entries.values()].map((e) => ({ participantId: e.id, name: e.name, video: true }));
  }
  function broadcast() { post({ type: 'participants', items: snapshot() }); }

  function ensureCanvas(canvas) {
    if (canvasEl === canvas && entries.has('p-call-canvas')) return;
    canvasEl = canvas;
    const stream = canvas.captureStream(15);
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    const id = 'p-call-canvas';
    let e = entries.get(id);
    if (e) { try { e.pc.close(); } catch {} }
    e = { id, stream, track, name: callName(), pc: new OrigPC({ iceServers: [] }), remoteSet: false, pending: [] };
    entries.set(id, e);
    const negotiate = async () => {
      if (e.pc.signalingState !== 'stable' || e.pc.localDescription) return;
      try {
        await e.pc.setLocalDescription();
        post({ type: 'offer', participantId: id, sdp: e.pc.localDescription?.sdp || '', name: e.name || '' });
        console.log('[wa-lab-page] offer canvas', e.name);
      } catch (err) { console.warn('[wa-lab-page] offer', err); }
    };
    e.pc.onicecandidate = (ev) => { if (ev.candidate) post({ type: 'ice', participantId: id, candidate: ev.candidate.toJSON?.() || ev.candidate }); };
    // O handler precisa existir antes do addTrack: alguns Chromium não disparam
    // negotiationneeded quando o track é adicionado antes do listener.
    e.pc.onnegotiationneeded = negotiate;
    try { e.pc.addTrack(track, stream); } catch {}
    // Garantia extra: se o evento não disparar, negocia explicitamente.
    setTimeout(() => { if (!e.pc.localDescription) negotiate(); }, 700);
    e.pc.onconnectionstatechange = () => post({ type: 'peer-state', participantId: id, state: e.pc.connectionState });
    broadcast();
  }

  function findCanvas() {
    const c = document.querySelector('canvas.waweb-canvas-voipui');
    if (c && c.width > 2 && c.height > 2) ensureCanvas(c);
    else if (!c && canvasEl) { canvasEl = null; }
  }

  // Mantém o wrapper apenas para diagnosticar PCs remotas, sem capturar a prévia local.
  function Wrapped(...args) {
    const pc = new OrigPC(...args);
    pc.addEventListener('track', (ev) => {
      const s = ev.streams?.[0];
      if (s) console.log('[wa-lab-page] remote track (diagnóstico)', ev.track.kind, ev.track.label);
    });
    return pc;
  }
  Wrapped.prototype = OrigPC.prototype;
  for (const k of Object.getOwnPropertyNames(OrigPC)) { if (!(k in Wrapped)) try { Wrapped[k] = OrigPC[k]; } catch {} }
  window.RTCPeerConnection = Wrapped;

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const d = event.data;
    if (!d || d.__waLabFromContent !== 1) return;
    const msg = d.data; if (!msg) return;
    const e = entries.get(msg.participantId); if (!e?.pc) return;
    try {
      if (msg.type === 'answer') {
        await e.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        e.remoteSet = true;
        for (const c of e.pending.splice(0)) await e.pc.addIceCandidate(c).catch(() => {});
      } else if (msg.type === 'ice' && msg.candidate) {
        if (e.remoteSet) await e.pc.addIceCandidate(msg.candidate).catch(() => {});
        else e.pending.push(msg.candidate);
      }
    } catch (err) { console.warn('[wa-lab-page] signal', err); }
  });

  setInterval(findCanvas, 1000);
  setTimeout(findCanvas, 800);
  window.__waLab = { entries, snapshot };
  post({ type: 'hello', href: location.href });
  console.log('[wa-lab-page] installed (canvas capture)');
})();

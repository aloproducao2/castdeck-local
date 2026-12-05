// Offscreen: captura o áudio misto da aba do WhatsApp Web e envia por WebRTC
// como UM único canal "Áudio da chamada".
let current = null;
const TAG = '[wa-lab-audio]';

function stopCurrent() {
  if (!current) return;
  try { current.pc.close(); } catch {}
  try { current.ws.close(); } catch {}
  try { current.stream.getTracks().forEach((t) => t.stop()); } catch {}
  current = null;
}

async function start(streamId, port = 3000) {
  stopCurrent();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
    video: false,
  });
  const track = stream.getAudioTracks()[0];
  if (!track) throw new Error('aba não entregou áudio');
  const pc = new RTCPeerConnection({ iceServers: [] });
  const ws = new WebSocket(`ws://127.0.0.1:${port}/wa-call?role=extension`);
  current = { pc, ws, stream };
  const id = 'call-audio';
  pc.addTrack(track, stream);
  pc.onicecandidate = (ev) => { if (ev.candidate && ws.readyState === 1) ws.send(JSON.stringify({ type: 'ice', participantId: id, candidate: ev.candidate.toJSON?.() || ev.candidate })); };
  ws.onopen = async () => {
    try {
      await pc.setLocalDescription();
      ws.send(JSON.stringify({ type: 'offer', participantId: id, sdp: pc.localDescription.sdp, name: 'Áudio da chamada' }));
      console.log(TAG, 'offer audio');
    } catch (e) { console.warn(TAG, 'offer', e); }
  };
  ws.onmessage = async (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.participantId !== id) return;
    try {
      if (m.type === 'answer') await pc.setRemoteDescription({ type: 'answer', sdp: m.sdp });
      else if (m.type === 'ice' && m.candidate && pc.remoteDescription) await pc.addIceCandidate(m.candidate).catch(() => {});
    } catch (e) { console.warn(TAG, 'signal', e); }
  };
  track.onended = () => { console.log(TAG, 'track ended'); stopCurrent(); };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'start-audio' || !msg.streamId) return;
  start(msg.streamId, Number(msg.port) || 3000).then(() => sendResponse({ ok: true })).catch((e) => { console.error(TAG, e); sendResponse({ ok: false, error: String(e?.message || e) }); });
  return true;
});

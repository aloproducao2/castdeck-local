// Fonte "Chamadas WhatsApp": recebe a sinalização da extensão e transforma o
// canvas da chamada em uma fonte de vídeo + um canal único de áudio no mixer.
import { $, toast } from '../ui.js';

export function createWhatsAppCalls({ S, api, mixer, addVideoSource, removeSource, modal, toggleStage }) {
  const SOURCE_ID = 'wa:call';
  const AUDIO_ID = 'wa:call:audio';
  let ws = null;
  let videoPc = null;
  let videoStream = null;
  let audioPc = null;
  let audioStream = null;
  let openCard = null;
  let timer = null;
  let retry = null;
  let info = { available: false, extensionConnected: false, hostConnected: false, participants: [] };

  const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/wa-call?role=host`;
  const isAudio = (msg) => msg?.participantId === 'call-audio' || msg?.kind === 'audio';

  function renderStatus() {
    if (!openCard?.isConnected) return;
    const box = $('#wa-call-status', openCard);
    if (!box) return;
    const parts = [
      info.extensionConnected ? '🟢 Extensão conectada' : '⚪ Extensão desconectada',
      info.hostConnected ? '🟢 Estúdio conectado' : '⚪ Estúdio desconectado',
      videoStream ? '🎥 Vídeo ativo' : null,
      audioStream ? '🔊 Áudio ativo' : null,
    ].filter(Boolean);
    box.textContent = parts.join(' · ');
    const btn = $('#wa-call-stage', openCard);
    if (btn) {
      const has = S.sources.has(SOURCE_ID);
      btn.disabled = !has;
      btn.textContent = !has ? 'Aguardando chamada…' : (S.stage.includes(SOURCE_ID) ? 'Tirar do palco' : 'Pôr no palco');
    }
  }

  async function refresh() {
    if (!openCard?.isConnected) return;
    try { info = await api('/wa-call/status'); } catch {}
    renderStatus();
  }

  function clearVideo() {
    if (videoStream) {
      for (const t of videoStream.getTracks()) { try { t.stop(); } catch {} }
      videoStream = null;
    }
    if (videoPc) { try { videoPc.close(); } catch {} videoPc = null; }
    if (S.sources.has(SOURCE_ID)) removeSource(SOURCE_ID);
  }

  function clearAudio() {
    if (audioStream) {
      for (const t of audioStream.getTracks()) { try { t.stop(); } catch {} }
      audioStream = null;
    }
    if (audioPc) { try { audioPc.close(); } catch {} audioPc = null; }
    if (mixer?.sources?.has?.(AUDIO_ID)) { try { mixer.remove(AUDIO_ID); } catch {} }
  }

  function attachAudio(stream) {
    audioStream = stream;
    if (!mixer?.addStream) return;
    try { mixer.remove(AUDIO_ID); } catch {}
    const src = mixer.addStream(AUDIO_ID, stream, {
      ownerId: 'whatsapp-call',
      stageKey: SOURCE_ID,
      monitor: true,
      remote: true,
    });
    if (src) src.label = 'Áudio da chamada';
    // Se o vídeo já está no palco, o áudio entra no PGM imediatamente.
    try { mixer.setStage([...S.stage]); } catch {}
    renderStatus();
    toast?.('Áudio da chamada entrou no mixer.', 'ok');
  }

  function answer(pc, msg) {
    (async () => {
      await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
      const a = await pc.createAnswer();
      await pc.setLocalDescription(a);
      ws?.send(JSON.stringify({ type: 'answer', participantId: msg.participantId, sdp: pc.localDescription.sdp }));
    })().catch((err) => toast?.('WhatsApp: ' + (err.message || err), 'err'));
  }

  function handleAudioOffer(msg) {
    if (!msg?.sdp) return;
    clearAudio();
    audioPc = new RTCPeerConnection({ iceServers: [] });
    audioPc.onicecandidate = (e) => { if (e.candidate && ws?.readyState === 1) ws.send(JSON.stringify({ type: 'ice', participantId: msg.participantId, candidate: e.candidate.toJSON?.() || e.candidate })); };
    audioPc.ontrack = (e) => {
      if (e.track.kind !== 'audio') return;
      attachAudio(e.streams[0] || new MediaStream([e.track]));
    };
    audioPc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(audioPc?.connectionState)) { clearAudio(); renderStatus(); }
    };
    answer(audioPc, msg);
  }

  function handleVideoOffer(msg) {
    if (!msg?.sdp) return;
    clearVideo();
    videoPc = new RTCPeerConnection({ iceServers: [] });
    videoPc.onicecandidate = (e) => { if (e.candidate && ws?.readyState === 1) ws.send(JSON.stringify({ type: 'ice', participantId: msg.participantId, candidate: e.candidate.toJSON?.() || e.candidate })); };
    videoPc.ontrack = (e) => {
      if (e.track.kind !== 'video') return;
      videoStream = e.streams[0] || new MediaStream([e.track]);
      const src = addVideoSource(SOURCE_ID, videoStream, {
        kind: 'camera',
        label: 'Chamadas WhatsApp',
        ownerId: 'whatsapp-call',
        remoteCam: true,
      });
      if (src) src.whatsappCall = true;
      renderStatus();
      toast?.('Chamada WhatsApp recebida no estúdio.', 'ok');
    };
    videoPc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(videoPc?.connectionState)) {
        clearVideo();
        clearAudio();
        renderStatus();
      }
    };
    answer(videoPc, msg);
  }

  function handleOffer(msg) {
    if (isAudio(msg)) handleAudioOffer(msg);
    else handleVideoOffer(msg);
  }

  function pcFor(participantId) {
    return participantId === 'call-audio' ? audioPc : videoPc;
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    try { ws = new WebSocket(wsUrl()); } catch { retry = setTimeout(connect, 1500); return; }
    ws.onopen = () => { info.hostConnected = true; renderStatus(); refresh(); };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'offer') handleOffer(msg);
      else if (msg.type === 'ice' && msg.candidate) pcFor(msg.participantId)?.addIceCandidate(msg.candidate).catch(() => {});
      else if (msg.type === 'participants') { info.participants = msg.items || []; renderStatus(); }
      else if (msg.type === 'bridge-status') { Object.assign(info, msg); renderStatus(); }
    };
    ws.onclose = () => { info.hostConnected = false; renderStatus(); ws = null; clearTimeout(retry); retry = setTimeout(connect, 1500); };
    ws.onerror = () => {};
  }

  async function open() {
    connect();
    await refresh();
    if (openCard?.isConnected) return;
    modal(`<h3>Chamadas WhatsApp</h3>
      <p class="hint">O vídeo da chamada entra como fonte separada; o áudio é um canal único no mixer e vai ao PGM quando a fonte está no palco.</p>
      <div class="wa-call-status" id="wa-call-status"></div>
      <div class="wa-call-actions">
        <button class="btn primary" id="wa-call-browser">Abrir WhatsApp</button>
        <button class="btn" id="wa-call-reconnect">Reconectar</button>
        <button class="btn" id="wa-call-stage" disabled>Aguardando chamada…</button>
      </div>
      <details class="wa-call-help">
        <summary>Como funciona</summary>
        <ol>
          <li>Clique em <b>Abrir WhatsApp</b>; o CastDeck abre um Edge dedicado.</li>
          <li>Escaneie o QR uma vez e faça/atenda a chamada de vídeo.</li>
          <li>O vídeo aparece como a fonte <b>Chamadas WhatsApp</b>.</li>
          <li>Use <b>Pôr no palco</b> para levar vídeo e áudio ao programa.</li>
          <li>Para o áudio, clique no ícone da extensão <b>Chamadas WhatsApp</b> e em <b>Ativar áudio da chamada</b>.</li>
        </ol>
      </details>`, {
      onMount: (card) => {
        openCard = card;
        $('#wa-call-browser', card).onclick = async () => {
          try { await api('/wa-call/browser', { method: 'POST' }); toast('WhatsApp aberto no Edge dedicado.', 'ok'); await refresh(); }
          catch (e) { toast('WhatsApp: ' + (e.message || e), 'err'); }
        };
        $('#wa-call-reconnect', card).onclick = () => { try { ws?.close(); } catch {} ws = null; connect(); refresh(); };
        $('#wa-call-stage', card).onclick = () => { if (S.sources.has(SOURCE_ID)) toggleStage(SOURCE_ID); renderStatus(); };
        clearInterval(timer);
        timer = setInterval(() => {
          if (!openCard?.isConnected) { clearInterval(timer); openCard = null; return; }
          refresh();
        }, 4000);
        renderStatus();
      },
    });
  }

  function close() {
    clearInterval(timer);
    try { ws?.close(); } catch {}
    ws = null;
    clearVideo();
    clearAudio();
    openCard = null;
  }

  return { open, close, connect, getInfo: () => info, SOURCE_ID, AUDIO_ID };
}

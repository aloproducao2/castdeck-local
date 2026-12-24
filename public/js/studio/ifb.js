// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Host do IFB nativo por câmera: abre um WebSocket por camKey vinculada ao
// estúdio e publica o mix-minus daquela câmera quando há ouvintes.
export function createIfb({ S, studioId, api, getMixer, toast }) {
  const sessions = new Map(); // camKey -> { ws, listeners, tap, retry, timer }
  let stopped = false;
  let muted = false;
  let pollT = null;
  let workletReady = null;
  let workletCtx = null;

  const closeSession = (camKey) => {
    const s = sessions.get(camKey);
    if (!s) return;
    sessions.delete(camKey);
    clearTimeout(s.retry);
    clearInterval(s.pingT);
    s.pingT = null;
    stopTap(s);
    try { s.ws?.close(); } catch {}
  };

  function connect(camKey) {
    const s = sessions.get(camKey);
    if (!s || stopped) return;
    clearTimeout(s.retry);
    try {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ifb-host?studio=${encodeURIComponent(studioId)}&cam=${encodeURIComponent(camKey)}`);
      s.ws = ws;
      ws.onopen = () => {
        s.retry = null;
        clearInterval(s.pingT);
        s.pingT = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping' })); }, 15000);
        try { ws.send(JSON.stringify({ type: 'host-hello', studio: studioId, cam: camKey, audio: { codec: 'pcm_s16le', rate: 16000, channels: 1, blockMs: 20 } })); } catch {}
        if (s.lastTally) {
          try { ws.send(JSON.stringify({ type: 'tally', pgm: !!s.lastTally.pgm, pvw: !!s.lastTally.pvw })); } catch {}
        }
      };
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m?.type === 'listeners') {
          s.listeners = Math.max(0, Number(m.n) || 0);
          if (s.listeners > 0) startTap(camKey).catch((err) => toast?.('IFB: ' + err.message, 'err'));
          else stopTap(s);
        }
      };
      ws.onclose = (ev) => {
        console.warn('[ifb] host ws close', camKey, ev.code, ev.reason);
        if (!sessions.has(camKey) || stopped) return;
        clearInterval(s.pingT);
        s.pingT = null;
        s.ws = null;
        stopTap(s);
        s.retry = setTimeout(() => connect(camKey), 2000);
      };
      ws.onerror = () => {};
    } catch {
      s.retry = setTimeout(() => connect(camKey), 2000);
    }
  }

  async function startTap(camKey) {
    const s = sessions.get(camKey);
    if (!s || s.tap) return;
    const mixer = getMixer?.();
    if (!mixer || !mixer.ctx) throw new Error('Mixer ainda não está pronto.');
    await mixer.resume();
    if (!workletReady || workletCtx !== mixer.ctx) {
      workletCtx = mixer.ctx;
      workletReady = mixer.ctx.audioWorklet.addModule('/js/studio/ifb-worklet.js').catch((err) => {
        workletReady = null;
        throw err;
      });
    }
    await workletReady;
    const track = mixer.addIfbOutput(camKey);
    if (!track) throw new Error('Não foi possível criar o mix de IFB da câmera.');
    mixer.setIfbLevel(S.intercom?.ifbLevel ?? 0.18);
    mixer.setIfbTalk(camKey, !muted);
    const node = new AudioWorkletNode(mixer.ctx, 'castdeck-ifb-tap', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const src = mixer.ctx.createMediaStreamSource(new MediaStream([track]));
    const sink = mixer.ctx.createGain();
    sink.gain.value = 0;
    src.connect(node).connect(sink).connect(mixer.ctx.destination);
    node.port.onmessage = (e) => {
      const ws = sessions.get(camKey)?.ws;
      if (!ws || ws.readyState !== 1 || !s.listeners) return;
      if (ws.bufferedAmount > 256 * 1024) return;
      try { ws.send(e.data); } catch {}
    };
    s.tap = { node, src, sink };
  }

  function stopTap(s) {
    if (!s?.tap) return;
    const t = s.tap;
    s.tap = null;
    try { t.node.port.onmessage = null; } catch {}
    try { t.src.disconnect(); } catch {}
    try { t.node.disconnect(); } catch {}
    try { t.sink.disconnect(); } catch {}
    try { getMixer?.()?.removeIfbOutput(s.camKey); } catch {}
  }

  async function refreshCams() {
    if (stopped) return;
    let sources = [];
    try {
      const info = await api('/ingest');
      sources = (info?.sources || []).filter((x) => String(x.studioId || '') === String(studioId)).map((x) => x.key);
    } catch {
      return;
    }
    const wanted = new Set(sources);
    for (const camKey of sessions.keys()) if (!wanted.has(camKey)) closeSession(camKey);
    for (const camKey of wanted) {
      if (sessions.has(camKey)) continue;
      const s = { camKey, ws: null, listeners: 0, tap: null, retry: null };
      sessions.set(camKey, s);
      connect(camKey);
    }
  }

  function setMuted(on) {
    muted = !!on;
    for (const camKey of sessions.keys()) {
      try { getMixer?.()?.setIfbTalk(camKey, !muted); } catch {}
    }
    return muted;
  }
  function sendTally(camKey, pgm, pvw) {
    const s = sessions.get(camKey);
    if (!s) return false;
    s.lastTally = { pgm: !!pgm, pvw: !!pvw };
    if (s.ws?.readyState !== 1) return false;
    try {
      s.ws.send(JSON.stringify({ type: 'tally', pgm: !!pgm, pvw: !!pvw }));
      return true;
    } catch {
      return false;
    }
  }
  const isMuted = () => muted;
  const toggleMuted = () => setMuted(!muted);

  function close() {
    stopped = true;
    clearInterval(pollT);
    for (const camKey of [...sessions.keys()]) closeSession(camKey);
  }

  refreshCams();
  pollT = setInterval(refreshCams, 5000);
  return {
    close,
    refresh: refreshCams,
    sendTally,
    getListeners: () => [...sessions.values()].reduce((n, s) => n + (s.listeners || 0), 0),
    getCameras: () => [...sessions.keys()],
    isMuted,
    setMuted,
    toggleMuted,
  };
}

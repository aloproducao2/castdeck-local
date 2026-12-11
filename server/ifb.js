// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// IFB nativo por câmera: o host abre um WebSocket local por camKey; cada um
// recebe o mix-minus daquela câmera (diretor + programa, sem a própria voz).
// O aparelho abre /ifb?studio=&cam=&k= e recebe só o PCM daquele mix.
const MAX_LISTENERS = 8;
const MAX_HOST_BUFFER = 256 * 1024;

const close = (ws, code, reason) => { try { ws.close(code, reason); } catch {} };

export class IfbHub {
  constructor({ store, ingest }) {
    this.store = store;
    this.ingest = ingest;
    this.hosts = new Map(); // `${studioId}:${camKey}` -> { ws, listeners }
  }

  sourceBelongs(studioId, camKey) {
    if (!studioId || !camKey) return false;
    const src = this.ingest?.info?.().sources?.find((s) => s.key === camKey);
    return !!src && String(src.studioId || '') === String(studioId);
  }

  keyOf(studioId, camKey) {
    return `${studioId}:${camKey}`;
  }

  notify(host) {
    if (!host || host.ws.readyState !== 1) return;
    try { host.ws.send(JSON.stringify({ type: 'listeners', n: host.listeners.size })); } catch {}
  }

  attachHost(ws, studioId, camKey) {
    const id = String(studioId || '');
    const cam = String(camKey || '');
    if (!this.store.getStudio(id) || !this.sourceBelongs(id, cam)) return close(ws, 4004, 'no-studio');
    const key = this.keyOf(id, cam);
    const old = this.hosts.get(key);
    if (old && old.ws !== ws) close(old.ws, 1000, 'replaced');
    let host = this.hosts.get(key);
    if (host) {
      clearTimeout(host.closeTimer);
      host.closeTimer = null;
      host.ws = ws;
    } else {
      host = { ws, listeners: new Set(), closeTimer: null, lastTally: null };
      this.hosts.set(key, host);
    }
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        let m;
        try { m = JSON.parse(String(data)); } catch { return; }
        if (m?.type === 'host-hello') this.notify(host);
        else if (m?.type === 'tally') {
          host.lastTally = { pgm: !!m.pgm, pvw: !!m.pvw };
          const msg = JSON.stringify({ type: 'tally', ...host.lastTally });
          for (const dev of host.listeners) {
            if (dev.readyState !== 1) continue;
            try { dev.send(msg); } catch {}
          }
        }
        return;
      }
      for (const dev of host.listeners) {
        if (dev.readyState !== 1 || dev.bufferedAmount > MAX_HOST_BUFFER) continue;
        try { dev.send(data); } catch {}
      }
    });
    ws.on('close', () => {
      if (this.hosts.get(key) !== host || host.ws !== ws) return;
      host.ws = null;
      // O host pode oscilar (reload, aba suspensa, rede). Mantém os ouvintes
      // por alguns segundos para o host client reabrir sem derrubar o IFB.
      clearTimeout(host.closeTimer);
      host.closeTimer = setTimeout(() => {
        if (host.ws) return;
        if (this.hosts.get(key) === host) this.hosts.delete(key);
        for (const dev of host.listeners) close(dev, 4007, 'host-offline');
        host.listeners.clear();
      }, 20000);
    });
    ws.on('error', () => {});
    this.notify(host);
  }

  attachDevice(ws, { studioId, camKey, key }) {
    const id = String(studioId || '');
    const cam = String(camKey || '');
    if (!this.store.getStudio(id)) return close(ws, 4004, 'no-studio');
    if (String(key || '') !== String(this.store.studioIfbKey(id))) return close(ws, 4005, 'bad-key');
    if (!this.sourceBelongs(id, cam)) return close(ws, 4004, 'no-studio');
    const host = this.hosts.get(this.keyOf(id, cam));
    if (!host || host.ws?.readyState !== 1) return close(ws, 4007, 'host-offline');
    if (host.listeners.size >= MAX_LISTENERS) return close(ws, 4006, 'too-many-listeners');
    host.listeners.add(ws);
    try {
      ws.send(JSON.stringify({
        type: 'hello',
        v: 2,
        audio: { codec: 'pcm_s16le', rate: 16000, channels: 1, blockMs: 20 },
      }));
      if (host.lastTally) {
        ws.send(JSON.stringify({ type: 'tally', pgm: !!host.lastTally.pgm, pvw: !!host.lastTally.pvw }));
      }
    } catch {}
    this.notify(host);
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      try {
        const m = JSON.parse(String(data));
        if (m?.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      } catch {}
    });
    ws.on('close', () => { host.listeners.delete(ws); this.notify(host); });
    ws.on('error', () => {});
  }

  resetStudio(studioId) {
    const id = String(studioId || '');
    for (const [key, host] of this.hosts) {
      if (!key.startsWith(id + ':')) continue;
      for (const dev of host.listeners) close(dev, 4005, 'bad-key');
      host.listeners.clear();
      this.notify(host);
    }
  }
}

export { MAX_LISTENERS };

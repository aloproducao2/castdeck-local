// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// AudioWorklet da saída ASIO (Dante Virtual Soundcard): puxa o áudio de um barramento
// do mixer (Programa ou bus A–G), intercala em f32le e transfere os quadros para a
// thread principal, que os envia ao WebSocket local /asio/playback.
// A saída do próprio nó é silenciosa (só existe para o grafo processar o nó).
class AsioPlaybackProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    this.outChannels = Math.max(1, Math.min(8, o.outChannels | 0 || 2));
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d && d.type === 'config' && d.outChannels) {
        this.outChannels = Math.max(1, Math.min(8, d.outChannels | 0 || 2));
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const out = outputs[0];
    const n = out?.[0]?.length || input?.[0]?.length || 128;
    // A saída do nó é sempre silêncio: o áudio já segue por postMessage para o WebSocket.
    if (out) for (let c = 0; c < out.length; c++) out[c].fill(0);
    if (!input || !input.length || !input[0]) return true;
    const L = input[0];
    const R = input[1] || null;
    const nOut = this.outChannels;
    const frames = Math.min(n, L.length);
    const data = new Float32Array(frames * nOut);
    if (nOut === 1) {
      for (let i = 0; i < frames; i++) {
        const l = L[i] || 0;
        const r = R ? (R[i] || 0) : l;
        data[i] = (l + r) * 0.5;
      }
    } else {
      for (let i = 0; i < frames; i++) {
        const l = L[i] || 0;
        const r = R ? (R[i] || 0) : l;
        const base = i * nOut;
        data[base] = l;
        data[base + 1] = r;
        // canais extras (raro) ficam em silêncio
      }
    }
    this.port.postMessage(data, [data.buffer]);
    return true;
  }
}

registerProcessor('asio-playback', AsioPlaybackProcessor);

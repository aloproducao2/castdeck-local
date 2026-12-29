// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// AudioWorklet da captura ASIO (Dante Virtual Soundcard): recebe blocos PCM f32le
// 48 kHz entrelaçados pelo WebSocket local (/asio/capture) e os entrega como fonte
// estéreo para o mixer. Toca silêncio em underrun e mantém um pequeno pré-roll.
class AsioCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    this.inChannels = Math.max(1, o.inChannels | 0 || 1);
    this.outL = Math.max(0, Math.min(this.inChannels - 1, o.outL | 0 || 0));
    this.outR = o.outR == null ? Math.min(1, this.inChannels - 1) : Math.max(0, Math.min(this.inChannels - 1, o.outR | 0));
    this.chunks = [];
    this.queuedFrames = 0;
    this.maxFrames = 48000; // 1 s de folga; acima disso descarta o mais antigo
    this.primed = false;
    this.preroll = 512; // ~10,7 ms
    this.underruns = 0;
    this.receivedFrames = 0;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d instanceof Float32Array) {
        this._push(d);
      } else if (d && d.type === 'reset') {
        this.chunks = [];
        this.queuedFrames = 0;
        this.primed = false;
      }
    };
  }

  _push(f32) {
    const frames = Math.floor(f32.length / this.inChannels);
    if (frames <= 0) return;
    this.chunks.push({ data: f32, frames, offset: 0 });
    this.queuedFrames += frames;
    this.receivedFrames += frames;
    while (this.queuedFrames > this.maxFrames && this.chunks.length > 1) {
      const old = this.chunks.shift();
      this.queuedFrames -= old.frames - old.offset;
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || !out.length) return true;
    const L = out[0];
    const R = out[1] || null;
    const n = L.length;
    // Pré-roll: espera alguns blocos para absorver a oscilação de entrega do WebSocket.
    if (!this.primed) {
      if (this.queuedFrames < this.preroll) {
        L.fill(0);
        if (R) R.fill(0);
        return true;
      }
      this.primed = true;
    }
    let produced = 0;
    const stride = this.inChannels;
    const chL = this.outL;
    const chR = this.outR;
    while (produced < n) {
      while (this.chunks.length && this.chunks[0].offset >= this.chunks[0].frames) this.chunks.shift();
      const head = this.chunks[0];
      if (!head) break;
      const avail = head.frames - head.offset;
      const take = Math.min(avail, n - produced);
      const data = head.data;
      for (let i = 0; i < take; i++) {
        const base = (head.offset + i) * stride;
        const l = data[base + chL] || 0;
        L[produced + i] = l;
        if (R) R[produced + i] = chR === chL ? l : (data[base + chR] || 0);
      }
      head.offset += take;
      this.queuedFrames -= take;
      produced += take;
    }
    if (produced < n) {
      for (let i = produced; i < n; i++) {
        L[i] = 0;
        if (R) R[i] = 0;
      }
      this.underruns += 1;
      if (this.queuedFrames === 0) this.primed = false;
    }
    return true;
  }
}

registerProcessor('asio-capture', AsioCaptureProcessor);

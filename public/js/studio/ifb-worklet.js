// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// AudioWorklet do IFB nativo: recebe o mix de intercom do estúdio, reduz para
// 16 kHz mono e entrega blocos de 20 ms (320 amostras / 640 bytes) ao /ifb.
class IfbTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.pos = 0;
    this.acc = 0;
    this.n = 0;
    this.out = new Int16Array(320);
    this.k = 0;
    this.on = true;
    this.port.onmessage = (e) => {
      if (typeof e.data?.on === 'boolean') this.on = e.data.on;
    };
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!this.on) return true;
    const len = ch ? ch.length : 128;
    for (let i = 0; i < len; i++) {
      this.acc += ch ? ch[i] : 0;
      this.n++;
      this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        let v = this.acc / this.n;
        this.acc = 0;
        this.n = 0;
        v = v > 1 ? 1 : v < -1 ? -1 : v;
        this.out[this.k++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        if (this.k === this.out.length) {
          this.port.postMessage(this.out.buffer, [this.out.buffer]);
          this.out = new Int16Array(320);
          this.k = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('castdeck-ifb-tap', IfbTap);

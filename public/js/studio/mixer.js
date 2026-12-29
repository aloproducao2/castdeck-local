// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Mixer de áudio (WebAudio).
//  - programa: só fontes "no palco" (o que vai ao ar)
//  - monitor: o que o host ouve (convidados + mídias; nunca o próprio microfone)
//  - mix-minus por convidado: tudo menos o próprio áudio do convidado (evita eco)

export class AudioMixer {
  constructor() {
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' });
    this.ctx = ctx;
    this.programBus = ctx.createGain();
    this.programBus.channelCount = 2;
    this.programBus.channelCountMode = 'explicit';
    this.programBus.channelInterpretation = 'speakers';
    // Limiter do programa: o compressor antigo (-3 dB / 12:1 / 5 ms) deixava
    // transientes passarem quando uma fonte estava acima de 100% (ex.: áudio do PC
    // em 200%). Isso saturava o WebM antes do AAC e soava como "fritando".
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.12;
    this.sceneBus = ctx.createGain();
    this.sceneBus.channelCount = 2;
    this.sceneBus.channelCountMode = 'explicit';
    this.sceneBus.channelInterpretation = 'speakers';
    this.sceneBus.connect(this.programBus);
    this.programDest = ctx.createMediaStreamDestination();
    this.programBus.connect(limiter).connect(this.programDest);
    // Destino independente para a saída vertical: duas tracks separadas com o mesmo áudio.
    // Evita que o segundo MediaRecorder fique sem pacotes quando o horizontal já está gravando.
    this.programDestAlt = ctx.createMediaStreamDestination();
    limiter.connect(this.programDestAlt);
    this.programAnalyser = ctx.createAnalyser();
    this.programAnalyser.fftSize = 512;
    limiter.connect(this.programAnalyser);
    // medidores L/R do programa (padrão de mesa de broadcast)
    const split = ctx.createChannelSplitter(2);
    limiter.connect(split);
    const pgmPull = ctx.createGain();
    pgmPull.gain.value = 0;
    pgmPull.connect(ctx.destination);
    this.programLR = [0, 1].map((ch) => {
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      split.connect(an, ch);
      an.connect(pgmPull);
      return an;
    });
    this.limiter = limiter;
    // monitor da SAÍDA: o host ouve exatamente o que vai ao ar (inclui o próprio microfone)
    this.programMonitor = ctx.createGain();
    this.programMonitor.gain.value = 0;
    limiter.connect(this.programMonitor);

    this.monitorBus = ctx.createGain();

    // Fone / CUE: solo substitui o retorno normal e sai com prioridade (vMix).
    this.cueBus = ctx.createGain();
    this.cueBus.gain.value = 0;
    this.anySolo = false;

    // Soma do retorno/fone (o que o host ouve): vai para a saída padrão do sistema através de
    // monitorOut e também pode ser capturada por uma saída ASIO (fonte "monitor").
    this.monitorMix = ctx.createGain();
    this.monitorMix.channelCount = 2;
    this.monitorMix.channelCountMode = 'explicit';
    this.monitorMix.channelInterpretation = 'speakers';
    this.programMonitor.connect(this.monitorMix);
    this.monitorBus.connect(this.monitorMix);
    this.cueBus.connect(this.monitorMix);
    this.monitorOut = ctx.createGain();
    this.monitorMix.connect(this.monitorOut).connect(ctx.destination);

    // Buses auxiliares A–G (Master é o programBus). Cada bus tem seu próprio MediaStreamDestination
    // para ir a um dispositivo de saída (interface USB, placa, etc.) — um par estéreo por dispositivo.
    this.busOrder = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    this.buses = new Map();
    this.busOrder.forEach((id) => {
      const gain = ctx.createGain();
      // Gate de saída: só corta o bus quando ele é usado por uma transmissão/gravação avançada
      // e o Mudo geral/Cena segura está ativo. Fora disso fica em 1 (Multi-Rec/saída física iguais).
      const gate = ctx.createGain();
      gate.gain.value = 1;
      const dest = ctx.createMediaStreamDestination();
      const destAlt = ctx.createMediaStreamDestination();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      const pull = ctx.createGain();
      pull.gain.value = 0;
      gain.connect(gate);
      gate.connect(dest);
      gate.connect(destAlt);
      gate.connect(an);
      an.connect(pull).connect(ctx.destination);
      this.buses.set(id, { id, gain, gate, dest, destAlt, analyser: an, pull, mute: false, level: 1, deviceId: '', el: null });
    });
    this.masterMuted = false;
    this.safeMuted = false;
    this.outputBusIds = new Set(); // buses usados por transmissão/gravação avançada (para o gate de Mudo/Cena segura) // Cena segura: corta o áudio do PGM sem perder o estado do master
    this.dim = false;
    this.masterDeviceId = '';
    this.masterEl = null;

    // Barramento da LEGENDA ao vivo: só canais no ar com o botão CC ligado (padrão: as pessoas). Não usa o programBus
    // inteiro porque música/vinheta no meio da fala faz o reconhecedor inventar texto. Mono, pós volume/mudo.
    this.captionBus = ctx.createGain();
    this.captionBus.channelCount = 1;
    this.captionBus.channelCountMode = 'explicit';
    this.captionBus.channelInterpretation = 'speakers';
    this.captionOn = false; // a legenda está ligada no estúdio (sem isso os envios ficam em 0)
    this.ccDefault = null; // (id, src) => boolean: padrão do CC por tipo de fonte (definido pelo estúdio)

    this.sources = new Map();
    this.outputs = new Map(); // guestId -> { bus, dest }
    this.intercomOutputs = new Map(); // participantId -> { bus, dest, talk, program, host }
    this.ifbOutputs = new Map(); // camKey -> { bus, dest, talk, program, host, hostProgram, sends }
    this._ifbLevel = 0.18;
    this.isos = new Map(); // fonte de vídeo (stageKey) -> destino com só o áudio dela (sinais para OBS/vMix)
    this.onStage = new Set();
    this._buf = new Float32Array(1024);
    this.master = 1;
    // ajustes por canal (volume, mudo, redução de ruído): sobrevivem à reconexão do convidado / troca de faixa
    this.prefs = new Map();
    this.onPrefs = null; // (id, prefs) => void, para persistir
    this.onChange = null; // (id, kind) => void, UI/remoto sincronizam
    this.onMute = null; // (id, muted) => void, mantém botão do host coerente
    this._nrReady = null;
  }

  resume() {
    return this.ctx.state !== 'running' ? this.ctx.resume() : Promise.resolve();
  }

  get programTrack() {
    return this.programDest.stream.getAudioTracks()[0];
  }

  get programTrackAlt() {
    return this.programDestAlt?.stream.getAudioTracks()[0] || this.programTrack;
  }

  addStream(id, stream, { ownerId = null, stageKey = id, monitor = true, remote = false } = {}) {
    this.remove(id);
    const track = stream?.getAudioTracks()[0];
    if (!track) return null;
    // Chromium Issue 40094084: faixas de áudio WebRTC remotas e captura de tela/janela (getDisplayMedia)
    // só fluem no WebAudio se estiverem anexadas a um elemento de mídia HTML ativo (pull model do Chromium).
    // Sem o keepAlive, o Chromium suspende a extração de pacotes de áudio e a entrada fica em silêncio.
    const keepAlive = new Audio();
    keepAlive.muted = false;
    keepAlive.volume = 0;
    keepAlive.srcObject = stream;
    keepAlive.play().catch(() => { });
    let input;
    try {
      input = this.ctx.createMediaStreamSource(stream);
    } catch {
      input = this.ctx.createMediaStreamSource(new MediaStream([track]));
    }
    const src = this._register(id, input, { ownerId, stageKey, monitor, keepAlive });
    if (id === 'host:mic') this._wireIntercomHosts();
    return src;
  }

  addElement(id, el, { ownerId = null, stageKey = id, monitor = true, bypassSceneFade = false } = {}) {
    this.remove(id);
    // createMediaElementSource só pode ser chamado uma vez por elemento
    el._mixerNode ||= this.ctx.createMediaElementSource(el);
    return this._register(id, el._mixerNode, { ownerId, stageKey, monitor, keepAlive: null, persistent: true, bypassSceneFade });
  }

  // canal a partir de um nó WebAudio do próprio contexto (ex.: áudio da página do DSK, que chega em PCM pelo WS)
  addNode(id, node, { ownerId = null, stageKey = id, monitor = true, bypassSceneFade = false } = {}) {
    this.remove(id);
    return this._register(id, node, { ownerId, stageKey, monitor, keepAlive: null, persistent: true, bypassSceneFade });
  }

  // Toca um elemento de áudio direto no programa, no retorno do host e no dos convidados, sem criar canal
  // (não depende do palco). Usado pelas mensagens de áudio do público. Devolve a função que desliga.
  playOnProgram(el) {
    el._mixerNode ||= this.ctx.createMediaElementSource(el);
    const node = el._mixerNode;
    const g = this.ctx.createGain();
    node.connect(g);
    g.connect(this.programBus);
    g.connect(this.monitorBus);
    for (const out of this.outputs.values()) g.connect(out.bus);
    this.resume();
    return () => {
      try {
        node.disconnect(g);
        g.disconnect();
      } catch { }
    };
  }

  _register(id, input, { ownerId, stageKey, monitor, keepAlive, persistent, bypassSceneFade = false }) {
    const ctx = this.ctx;
    const pre = ctx.createGain(); // ponto de inserção da redução de ruído
    const gain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const p = this.prefs.get(id) || {};
    const savedRoute = p.route && typeof p.route === 'object'
      ? {
        program: typeof p.route.program === 'boolean' ? p.route.program : null,
        monitor: typeof p.route.monitor === 'boolean' ? p.route.monitor : null,
      }
      : null;
    const route = savedRoute && (savedRoute.program !== null || savedRoute.monitor !== null) ? savedRoute : null;
    const toProgram = ctx.createGain();
    toProgram.gain.value = (route && typeof route.program === 'boolean' ? route.program : this.onStage.has(stageKey)) ? 1 : 0;
    const toMonitor = ctx.createGain();
    toMonitor.gain.value = (route && typeof route.monitor === 'boolean' ? route.monitor : !!monitor) ? 1 : 0;
    const toCaption = ctx.createGain();
    toCaption.gain.value = 0;
    // Separar volume de mute permite ao Solo ouvir o canal mesmo mudo (pós-fader, pré-mute), como no vMix.
    const muteGain = ctx.createGain();
    const toCue = ctx.createGain();
    toCue.gain.value = 0;
    const sends = new Map();
    for (const busId of this.busOrder) {
      const send = ctx.createGain();
      send.gain.value = 0; // padrão vMix: entra só no Master
      muteGain.connect(send).connect(this.buses.get(busId).gain);
      sends.set(busId, send);
    }

    // Pull node com ganho 0 conectado diretamente ao hardware (ctx.destination):
    // Garante que o WebAudio processe e puxe os blocos de áudio através do analyser
    // mesmo quando o canal não está sendo ouvido nos fones (monitor = false)
    // ou quando o programa ainda não foi ligado.
    const pull = ctx.createGain();
    pull.gain.value = 0;
    analyser.connect(pull).connect(ctx.destination);

    input.connect(pre);
    pre.connect(gain);
    // gain = fader; muteGain = mute (todos os buses); toCue = fone (solo), pré-mute.
    gain.connect(muteGain);
    gain.connect(toCue).connect(this.cueBus);
    muteGain.connect(analyser);
    muteGain.connect(toProgram).connect(bypassSceneFade ? this.programBus : this.sceneBus);
    muteGain.connect(toMonitor).connect(this.monitorBus);
    muteGain.connect(toCaption).connect(this.captionBus);
    // Envio manual do canal para o IFB da comunicação.
    // Para `host:mic`, conecta em `gain` (pós-fader, PRÉ-mute): mutar o microfone
    // para o ar (PGM) nunca deve cortar a fala do diretor no intercom/IFB.
    // O destino é conectado por câmera em _connectIfbSendSource; assim a
    // própria câmera nunca recebe o seu próprio áudio de volta.
    const ifbSend = ctx.createGain();
    ifbSend.gain.value = p.ifb && !p.ifbMuted ? 1 : 0;
    (id === 'host:mic' ? gain : muteGain).connect(ifbSend);

    const src = { id, input, pre, nr: null, voiceFx: null, voiceLevelOn: !!p.voiceLevel, preAnalyser: null, gain, muteGain, toCue, sends, analyser, pull, toProgram, toMonitor, toCaption, ifbSend, ifbSendOn: !!p.ifb, ifbMuted: !!p.ifbMuted, ifbSendOuts: new Map(), cc: typeof p.cc === 'boolean' ? p.cc : null, ownerId, stageKey, keepAlive, persistent, monitor, route, volume: p.volume ?? 1, muted: !!p.muted, nrOn: !!p.nrOn, nrAmount: p.nrAmount ?? 0.8, solo: false, outs: new Map(), ifbOuts: new Map(), meter: { peak: -90, hold: -90, holdT: 0, clipT: 0 } };
    gain.gain.value = src.volume;
    muteGain.gain.value = src.muted ? 0 : 1;
    // Analisador pré-mute para o microfone do host: detecta fala mesmo com o canal mutado.
    if (id === 'host:mic') {
      const preAn = ctx.createAnalyser();
      preAn.fftSize = 256;
      gain.connect(preAn);
      preAn.connect(pull);
      src.preAnalyser = preAn;
    }
    // Rotas de bus salvas (o operador não perde o roteamento ao reconectar um convidado).
    const savedSends = p.sends || {};
    for (const busId of this.busOrder) {
      if (savedSends[busId]) sends.get(busId).gain.value = 1;
    }
    this.sources.set(id, src);
    for (const [guestId, out] of this.outputs) this._connectOut(src, guestId, out);
    for (const [camKey, out] of this.ifbOutputs) {
      this._connectIfbSource(src, camKey, out);
      this._connectIfbSendSource(src, camKey, out);
    }
    this.isos.get(stageKey) && muteGain.connect(this.isos.get(stageKey));
    if (src.nrOn || src.voiceLevelOn) this._rewireInputChain(src);
    if (src.nrOn) this._applyNoise(src).catch(() => { });
    this._ccApply(src);
    return src;
  }

  // ---------- legenda (CC por canal) ----------
  // CC efetivo do canal: escolha salva do operador ou o padrão do tipo (pessoas ligadas, mídia/tela desligadas)
  ccOf(id) {
    const s = this.sources.get(id);
    if (s && typeof s.cc === 'boolean') return s.cc;
    const p = this.prefs.get(id);
    if (typeof p?.cc === 'boolean') return p.cc;
    return this.ccDefault ? !!this.ccDefault(id, s) : false;
  }

  // vai para a legenda = legenda ligada + no ar (PGM/palco) + CC ligado.
  // O Replay fica fora: é material de VT, não fala do apresentador.
  // Rotas explícitas (PGM manual, take, PIP, mídia) também entram — antes o `route`
  // existir bloqueava o CC e a legenda parava justamente ao direcionar o áudio.
  _ccApply(s, t = this.ctx.currentTime) {
    // Se route.program é boolean, usa a rota explícita; se é null (ex.: só monitor:true configurado), segue o palco!
    const onProgram = (s.route && typeof s.route.program === 'boolean') ? s.route.program : this.onStage.has(s.stageKey);
    const eligible = s.id !== 'replay:out' && onProgram;
    const on = this.captionOn && eligible && this.ccOf(s.id);
    s.toCaption.gain.setTargetAtTime(on ? 1 : 0, t, 0.05);
  }

  setCaptionOn(on) {
    this.captionOn = !!on;
    for (const s of this.sources.values()) this._ccApply(s);
  }

  setCc(id, on, { save = true } = {}) {
    if (save) this._savePref(id, { cc: !!on });
    const s = this.sources.get(id);
    if (!s) return;
    s.cc = !!on;
    this._ccApply(s);
  }

  // "só este": liga o CC deste canal e desliga o dos outros (duplo clique no botão CC)
  soloCc(id) {
    for (const s of this.sources.values()) this.setCc(s.id, s.id === id);
  }

  _savePref(id, patch) {
    const p = { ...(this.prefs.get(id) || {}), ...patch };
    this.prefs.set(id, p);
    this.onPrefs?.(id, p);
  }

  // ---------- redução de ruído (RNNoise em AudioWorklet, carregado só quando alguém liga) ----------
  _loadNoise() {
    this._nrReady ||= (async () => {
      await this.ctx.audioWorklet.addModule('/js/studio/denoise-worklet.js');
      const r = await fetch('/vendor/rnnoise/rnnoise.wasm');
      if (!r.ok) throw new Error('rnnoise.wasm ' + r.status);
      return r.arrayBuffer();
    })();
    this._nrReady.catch(() => (this._nrReady = null));
    return this._nrReady;
  }

  // ---------- rampa suave anti-estalo (60–80 ms) ----------
  _ramp(param, target, ms = 70) {
    if (!param) return;
    const t = this.ctx.currentTime;
    if (this.ctx.state !== 'running') {
      try { param.cancelScheduledValues(t); } catch { }
      param.value = target;
      return;
    }
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(t);
      else {
        param.cancelScheduledValues(t);
        param.setValueAtTime(param.value, t);
      }
      param.linearRampToValueAtTime(target, t + Math.max(0.015, ms / 1000));
    } catch {
      param.setTargetAtTime(target, t, 0.025);
    }
  }

  // ---------- "Nivelar voz (1 clique)": passa-altas + presença + compressor suave + limitador ----------
  _ensureVoiceFx(src) {
    if (src.voiceFx) return src.voiceFx;
    const ctx = this.ctx;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 85;
    hp.Q.value = 0.7;

    const pres = ctx.createBiquadFilter();
    pres.type = 'peaking';
    pres.frequency.value = 3200;
    pres.Q.value = 1.0;
    pres.gain.value = 2.5;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.008;
    comp.release.value = 0.15;

    const ceil = ctx.createDynamicsCompressor();
    ceil.threshold.value = -1;
    ceil.knee.value = 0;
    ceil.ratio.value = 20;
    ceil.attack.value = 0.001;
    ceil.release.value = 0.08;

    hp.connect(pres).connect(comp).connect(ceil);
    src.voiceFx = { input: hp, output: ceil, nodes: [hp, pres, comp, ceil] };
    return src.voiceFx;
  }

  _rewireInputChain(src) {
    if (!src?.pre || !src?.gain) return;
    try { src.pre.disconnect(); } catch { }
    try { src.nr?.disconnect(); } catch { }
    try { src.voiceFx?.output?.disconnect(); } catch { }
    let tail = src.pre;
    if (src.nr) {
      tail.connect(src.nr);
      tail = src.nr;
    }
    if (src.voiceLevelOn) {
      const fx = this._ensureVoiceFx(src);
      tail.connect(fx.input);
      tail = fx.output;
    }
    tail.connect(src.gain);
  }

  setVoiceLevel(id, on, { save = true } = {}) {
    const en = !!on;
    if (save) this._savePref(id, { voiceLevel: en });
    const s = this.sources.get(id);
    if (!s) return false;
    s.voiceLevelOn = en;
    this._rewireInputChain(s);
    this.onChange?.(id, 'voice-level');
    return true;
  }

  voiceLevelOf(id) {
    const s = this.sources.get(id);
    if (s) return !!s.voiceLevelOn;
    return !!this.prefs.get(id)?.voiceLevel;
  }

  micPreLevelDb() {
    const s = this.sources.get('host:mic');
    if (!s?.preAnalyser) return { peak: -90, rms: -90 };
    return this._db(s.preAnalyser);
  }

  async _applyNoise(src) {
    if (src.nrOn && !src.nr) {
      const wasm = await this._loadNoise();
      if (this.sources.get(src.id) !== src) return; // fonte removida enquanto carregava
      const node = new AudioWorkletNode(this.ctx, 'castdeck-denoise', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        processorOptions: { wasm, amount: src.nrAmount, active: true },
      });
      src.nr = node;
      this._rewireInputChain(src);
    }
    // depois de criado, ligar/desligar só muda a mistura (sem refazer o grafo e sem estalos)
    src.nr?.port.postMessage({ active: src.nrOn, amount: src.nrAmount });
  }

  async setNoise(id, { on, amount } = {}) {
    const s = this.sources.get(id);
    if (!s) return;
    if (typeof on === 'boolean') s.nrOn = on;
    if (typeof amount === 'number') s.nrAmount = Math.max(0, Math.min(1, amount));
    this._savePref(id, { nrOn: s.nrOn, nrAmount: s.nrAmount });
    await this._applyNoise(s);
  }

  _connectOut(src, guestId, out) {
    if (src.ownerId === guestId) return;
    const g = this.ctx.createGain();
    src.muteGain.connect(g).connect(out.bus);
    src.outs.set(guestId, g);
  }

  remove(id) {
    const s = this.sources.get(id);
    if (!s) return;
    try {
      s.input.disconnect();
    } catch { }
    for (const n of [s.pre, s.nr, ...(s.voiceFx?.nodes || []), s.preAnalyser, s.gain, s.muteGain, s.toCue, s.analyser, s.pull, s.toProgram, s.toMonitor, s.toCaption, s.ifbSend, ...(s.sends?.values() || []), ...s.outs.values(), ...(s.ifbOuts?.values() || []), ...(s.ifbSendOuts?.values() || [])]) {
      try {
        n?.disconnect();
      } catch { }
    }
    if (s.keepAlive) {
      try {
        s.keepAlive.pause();
      } catch { }
      s.keepAlive.srcObject = null;
    }
    this.sources.delete(id);
    // Se o canal removido estava em Solo, o fone não pode ficar mudo para sempre.
    if (s.solo) this._applySolo();
  }

  // áudio isolado de uma fonte de vídeo (todos os canais com esse stageKey: ex. microfone + câmera do convidado),
  // pós volume/mudo/redução de ruído e sem depender do palco. Usado nos sinais individuais para OBS/vMix.
  isoTrack(key) {
    let dest = this.isos.get(key);
    if (!dest) {
      dest = this.ctx.createMediaStreamDestination();
      this.isos.set(key, dest);
      for (const s of this.sources.values()) if (s.stageKey === key) s.muteGain.connect(dest);
    }
    return dest.stream.getAudioTracks()[0];
  }

  addGuestOutput(guestId) {
    this.removeGuestOutput(guestId);
    const bus = this.ctx.createGain();
    const dest = this.ctx.createMediaStreamDestination();
    bus.connect(dest);
    const out = { bus, dest };
    this.outputs.set(guestId, out);
    for (const s of this.sources.values()) this._connectOut(s, guestId, out);
    return dest.stream.getAudioTracks()[0];
  }

  removeGuestOutput(guestId) {
    const out = this.outputs.get(guestId);
    if (!out) return;
    for (const s of this.sources.values()) {
      const g = s.outs.get(guestId);
      if (g) {
        try {
          g.disconnect();
        } catch { }
        s.outs.delete(guestId);
      }
    }
    try {
      out.bus.disconnect();
    } catch { }
    this.outputs.delete(guestId);
  }

  // Intercom de produção: um retorno WebAudio por participante. O host mic entra
  // pós-fader e pré-mute (PTT pode falar mesmo com o microfone do PGM mutado).
  addIntercomOutput(participantId) {
    this.removeIntercomOutput(participantId);
    const ctx = this.ctx;
    const bus = ctx.createGain();
    const dest = ctx.createMediaStreamDestination();
    const talk = ctx.createGain();
    const program = ctx.createGain();
    talk.gain.value = 0;
    program.gain.value = 0;
    talk.connect(bus);
    program.connect(bus);
    this.limiter.connect(program);
    bus.connect(dest);
    const out = { bus, dest, talk, program, host: null };
    this._connectIntercomHost(out, this.sources.get('host:mic'));
    this.intercomOutputs.set(participantId, out);
    return dest.stream.getAudioTracks()[0];
  }

  _connectIntercomHost(out, host) {
    if (!out || !host?.gain) return;
    try { out.host?.disconnect(out.talk); } catch { }
    try {
      host.gain.connect(out.talk);
      out.host = host.gain;
    } catch { }
  }

  _wireIntercomHosts() {
    const host = this.sources.get('host:mic');
    for (const out of this.intercomOutputs.values()) this._connectIntercomHost(out, host);
    for (const out of this.ifbOutputs.values()) this._connectIntercomHost(out, host);
  }

  // IFB nativo por câmera: o bus do ouvinte recebe o programa (pós-fader,
  // só o que está no palco) MENOS o áudio da própria câmera. O microfone do
  // diretor entra sempre, pós-fader/pré-mute, como no intercom.
  addIfbOutput(camKey) {
    this.removeIfbOutput(camKey);
    const ctx = this.ctx;
    const bus = ctx.createGain();
    const dest = ctx.createMediaStreamDestination();
    const talk = ctx.createGain();
    const program = ctx.createGain();
    talk.gain.value = 0; // o PTT do intercom abre o microfone da direção
    program.gain.value = Math.max(0, Math.min(1, this._ifbLevel ?? 0.18));
    talk.connect(bus);
    program.connect(bus);
    bus.connect(dest);
    const out = { bus, dest, talk, program, host: null, hostProgram: null, sends: new Map() };
    this._connectIntercomHost(out, this.sources.get('host:mic'));
    for (const src of this.sources.values()) {
      this._connectIfbSource(src, camKey, out);
      this._connectIfbSendSource(src, camKey, out);
    }
    this.ifbOutputs.set(camKey, out);
    this.onChange?.(null, 'ifb');
    return dest.stream.getAudioTracks()[0];
  }

  _isOwnIfbSource(src, camKey) {
    // Exclui a própria câmera, seja uma entrada MediaMTX (ingest:<camKey>:audio)
    // ou um convidado/câmera WebRTC (<guestId>:cam:audio).
    return src.id === 'ingest:' + camKey + ':audio' || src.stageKey === 'ingest:' + camKey ||
      src.id === camKey + ':cam:audio' || src.stageKey === camKey + ':cam' ||
      src.ownerId === camKey || src.id === camKey;
  }

  _connectIfbSource(src, camKey, out) {
    if (!src || !out || this._isOwnIfbSource(src, camKey)) return;
    // O microfone da direção entra no programa (como qualquer fonte no palco) e é
    // "duckado" quando o PTT abre o talk, para não duplicar.
    if (src.ifbOuts?.has(camKey)) return;
    const g = this.ctx.createGain();
    // Se o canal tem IFB manual ligado, o caminho normal do programa fica mudo
    // neste retorno; o áudio entra pelo envio pós-fader (sem duplicar).
    g.gain.value = src.ifbSendOn || src.ifbMuted ? 0 : 1;
    try { src.toProgram.connect(g).connect(out.program); } catch { }
    src.ifbOuts?.set(camKey, g);
    out.sends.set(src.id, g);
    if (src.id === 'host:mic') out.hostProgram = g;
  }

  // Envio manual de um canal para o bus IFB da câmera (pós-fader/mute).
  _connectIfbSendSource(src, camKey, out) {
    if (!src || !out || this._isOwnIfbSource(src, camKey)) return;
    if (src.ifbSendOuts?.has(camKey)) return;
    const g = this.ctx.createGain();
    g.gain.value = 1;
    try { src.ifbSend.connect(g).connect(out.bus); } catch { }
    src.ifbSendOuts?.set(camKey, g);
  }

  removeIfbOutput(camKey) {
    const out = this.ifbOutputs.get(camKey);
    if (!out) return;
    for (const src of this.sources.values()) {
      const g = src.ifbOuts?.get(camKey);
      if (g) { try { g.disconnect(); } catch { } src.ifbOuts.delete(camKey); }
      const sg = src.ifbSendOuts?.get(camKey);
      if (sg) { try { sg.disconnect(); } catch { } src.ifbSendOuts.delete(camKey); }
    }
    try { out.host?.disconnect(out.talk); } catch { }
    try { out.bus.disconnect(); } catch { }
    try { out.talk.disconnect(); } catch { }
    try { out.program.disconnect(); } catch { }
    this.ifbOutputs.delete(camKey);
    this.onChange?.(null, 'ifb');
  }

  ifbSendOf(id) {
    return this.ifbState(id).manual;
  }

  _applyIfbChannel(s) {
    if (!s) return;
    const t = this.ctx.currentTime;
    const manual = !!s.ifbSendOn && !s.ifbMuted;
    try { s.ifbSend?.gain.setTargetAtTime(manual ? 1 : 0, t, 0.015); } catch { }
    // O caminho normal (programa) é cortado quando há envio manual ou mute do IFB.
    const base = s.ifbSendOn || s.ifbMuted ? 0 : 1;
    for (const g of s.ifbOuts?.values() || []) {
      try { g.gain.setTargetAtTime(base, t, 0.015); } catch { }
    }
  }

  // Estado REAL do canal no IFB usando flags lógicos (sem depender do gain.value no meio da rampa).
  ifbState(id) {
    const s = this.sources.get(id);
    const destinations = this.ifbOutputs.size;
    const level = this._ifbLevel || 0;
    if (!s) return { active: false, manual: false, program: false, inProgram: false, available: false, programAvailable: false, destinations, level };
    const basePath = !s.ifbSendOn && !s.ifbMuted && (s.ifbOuts?.size || 0) > 0;
    const onAir = this.isOnAir(id);
    const inProgram = onAir && !s.muted;
    const manual = !!s.ifbSendOn && !s.ifbMuted && (s.id === 'host:mic' || !s.muted);
    const programAvailable = destinations > 0 && level > 0.001;
    const available = destinations > 0;
    const program = programAvailable && basePath && inProgram;
    return { active: (manual && destinations > 0) || program, manual, program, inProgram, available, programAvailable, destinations, level };
  }

  ifbSummary() {
    const manual = [...this.sources.values()].filter((s) => s.ifbSendOn && !s.ifbMuted && (s.id === 'host:mic' || !s.muted)).length;
    return { destinations: this.ifbOutputs.size, level: this._ifbLevel || 0, manual, available: this.ifbOutputs.size > 0 && ((this._ifbLevel || 0) > 0.001 || manual > 0) };
  }

  // Botão IFB do canal: pós-fader/mute, envia para todos os IFBs de câmera
  // (exceto a própria câmera, para não gerar eco).
  setIfbSend(id, on, { save = true } = {}) {
    const s = this.sources.get(id);
    if (!s) return false;
    const en = !!on;
    s.ifbSendOn = en;
    if (en) s.ifbMuted = false;
    this._applyIfbChannel(s);
    if (save) this._savePref(id, { ifb: en, ifbMuted: false });
    this.onChange?.(id, 'ifb');
    return true;
  }

  setIfbMute(id, on, { save = true } = {}) {
    const s = this.sources.get(id);
    if (!s) return false;
    s.ifbMuted = !!on;
    if (on) s.ifbSendOn = false;
    this._applyIfbChannel(s);
    if (save) this._savePref(id, { ifb: false, ifbMuted: !!on });
    this.onChange?.(id, 'ifb');
    return true;
  }

  setIfbLevel(level) {
    this._ifbLevel = Math.max(0, Math.min(1, Number(level) || 0));
    for (const out of this.ifbOutputs.values()) out.program.gain.setTargetAtTime(this._ifbLevel, this.ctx.currentTime, 0.05);
    this.onChange?.(null, 'ifb');
  }

  setIfbTalk(camKey, on) {
    const out = this.ifbOutputs.get(camKey);
    if (!out) return false;
    const t = this.ctx.currentTime;
    out.talk.gain.setTargetAtTime(on ? 1 : 0, t, 0.015);
    // programa, ifbSend (pré-mute de host:mic) e talk carregam o mesmo mic da direção:
    // ao abrir o PTT, faz ducking nos outros dois caminhos para evitar soma de +6 dB.
    const host = this.sources.get('host:mic');
    const restore = host && (host.ifbSendOn || host.ifbMuted) ? 0 : 1;
    try { out.hostProgram?.gain.setTargetAtTime(on ? 0 : restore, t, 0.015); } catch { }
    try { host?.ifbSendOuts?.get(camKey)?.gain.setTargetAtTime(on ? 0 : 1, t, 0.015); } catch { }
    return true;
  }

  setIntercomTalk(participantId, on) {
    const out = this.intercomOutputs.get(participantId);
    if (!out) return false;
    out.talk.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.015);
    return true;
  }

  setIntercomProgram(participantId, on, level = 0.18) {
    const out = this.intercomOutputs.get(participantId);
    if (!out) return false;
    out.program.gain.setTargetAtTime(on ? Math.max(0, Math.min(1, level)) : 0, this.ctx.currentTime, 0.08);
    return true;
  }

  // Escuta do host por participante: usa o monitor do canal, sem tocar no programa.
  setIntercomListen(sourceId, on) {
    const s = this.sources.get(sourceId);
    if (!s) return false;
    s.toMonitor.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.03);
    return true;
  }

  intercomTestTone(ms = 420) {
    const targets = [...this.intercomOutputs.values(), ...this.ifbOutputs.values()];
    if (!targets.length) return false;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.12;
    osc.connect(gain);
    for (const out of targets) gain.connect(out.bus);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.setValueAtTime(0, now + ms / 1000);
    osc.start(now);
    osc.stop(now + ms / 1000 + 0.02);
    osc.onended = () => { try { gain.disconnect(); } catch { } };
    return true;
  }

  attachIntercomToGuest(guestId) {
    const io = this.intercomOutputs.get(guestId);
    const out = this.outputs.get(guestId);
    if (!io || !out) return false;
    try {
      io.bus.connect(out.bus);
      return true;
    } catch {
      return false;
    }
  }

  removeIntercomOutput(participantId) {
    const out = this.intercomOutputs.get(participantId);
    if (!out) return;
    try { out.bus.disconnect(); } catch { }
    try { out.talk.disconnect(); } catch { }
    try { out.program.disconnect(); } catch { }
    try { out.host?.disconnect(out.talk); } catch { }
    this.intercomOutputs.delete(participantId);
  }

  // Fade suave só do áudio das cenas (stingers usam bypassSceneFade e permanecem livres)
  setSceneFade(target = 1, ms = 70) {
    const v = Math.max(0, Math.min(1, Number(target) || 0));
    this._ramp(this.sceneBus.gain, v, ms);
  }

  setStage(keys, { crossfadeMs = 0 } = {}) {
    this.onStage = new Set(keys);
    const t = this.ctx.currentTime;
    const cf = Math.max(0, Number(crossfadeMs) || 0);
    for (const s of this.sources.values()) {
      // Rota fixa (ex.: áudio do Replay) vence o palco; sem rota, segue o comportamento normal.
      const on = s.route?.program ?? this.onStage.has(s.stageKey);
      if (cf > 0 && s.route?.program === undefined) {
        this._ramp(s.toProgram.gain, on ? 1 : 0, cf);
      } else if (cf > 0 && s.route?.program === null) {
        this._ramp(s.toProgram.gain, on ? 1 : 0, cf);
      } else {
        s.toProgram.gain.setTargetAtTime(on ? 1 : 0, t, 0.05);
      }
      this._ccApply(s, t);
    }
  }

  // Fixa a rota de programa/monitoramento de qualquer canal. Campos omitidos preservam o estado anterior.
  // `null` em `program` devolve o controle do PGM ao palco (`setStage`).
  setRoute(id, patch = {}, { save = false } = {}) {
    const s = this.sources.get(id);
    if (!s) return false;
    const prev = s.route || { program: null, monitor: null };
    const program = 'program' in patch ? patch.program : prev.program;
    const monitor = 'monitor' in patch ? patch.monitor : prev.monitor;
    s.route = program === null && monitor === null ? null : { program, monitor };
    const t = this.ctx.currentTime;
    const onProgram = program === null ? this.onStage.has(s.stageKey) : !!program;
    const onMonitor = monitor === null ? !!s.monitor : !!monitor;
    // Rampa suave de ~35 ms evita estalo/pop ao alternar rota de áudio no ar.
    this._ramp(s.toProgram.gain, onProgram ? 1 : 0, 35);
    this._ramp(s.toMonitor.gain, onMonitor ? 1 : 0, 35);
    if (save) this._savePref(id, { route: s.route ? { ...s.route } : null });
    this._ccApply(s, t);
    this.onChange?.(id, 'route');
    return true;
  }

  isInProgram(id) {
    return this.isOnAir(id);
  }

  hasManualProgram(id) {
    return typeof this.prefs.get(id)?.route?.program === 'boolean';
  }

  isMonitored(id) {
    const s = this.sources.get(id);
    if (!s) return false;
    return s.route && typeof s.route.monitor === 'boolean' ? s.route.monitor : !!s.monitor;
  }

  setProgram(id, on, { save = true } = {}) {
    return this.setRoute(id, { program: on === null ? null : !!on }, { save });
  }

  setMonitor(id, on, { save = true } = {}) {
    return this.setRoute(id, { monitor: on === null ? null : !!on }, { save });
  }

  setVolume(id, v, { save = true } = {}) {
    if (save) this._savePref(id, { volume: v });
    const s = this.sources.get(id);
    if (!s) return;
    s.volume = v;
    s.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    this.onChange?.(id, 'volume');
  }

  setMuted(id, muted, { save = true } = {}) {
    if (save) this._savePref(id, { muted });
    const s = this.sources.get(id);
    if (!s) return;
    s.muted = muted;
    // Mute separado do fader: rampa suave anti-estalo (~70 ms); Solo continua ouvindo pré-mute.
    this._ramp(s.muteGain.gain, muted ? 0 : 1, 70);
    this.onMute?.(id, !!muted);
    this.onChange?.(id, 'mute');
  }

  // fader master do programa (antes do limitador), com mute/dim independentes
  _applyMaster() {
    const v = this.safeMuted || this.masterMuted ? 0 : this.master * (this.dim ? 0.2 : 1);
    this._ramp(this.programBus.gain, v, 70);
    this._applyBusGates();
  }
  // Só os buses usados por um grupo de transmissão/gravação entram no gate de Mudo/Cena segura.
  // Buses não usados (Multi-Rec/saída física) seguem exatamente como antes.
  setOutputBuses(ids = []) {
    this.outputBusIds = new Set([...ids].map((v) => String(v || '').toUpperCase()).filter((id) => this.buses.has(id)));
    this._applyBusGates();
  }
  _applyBusGates() {
    for (const [id, bus] of this.buses) {
      if (!bus?.gate) continue;
      const cut = this.outputBusIds.has(id) && (this.safeMuted || this.masterMuted);
      this._ramp(bus.gate.gain, cut ? 0 : 1, 70);
    }
  }
  setMaster(v) {
    this.master = v;
    this._applyMaster();
    this.onChange?.('__master', 'master');
  }
  setMasterMuted(on) {
    this.masterMuted = !!on;
    this._applyMaster();
    this.onChange?.('__master', 'master-mute');
  }
  // Cena segura: corta o áudio do programa (PGM/gravação/transmissão), mantendo o estado
  // do master para restaurar exatamente o que estava antes. Não mexe nos buses auxiliares.
  setSafeMuted(on) {
    this.safeMuted = !!on;
    this._applyMaster();
    this.onChange?.('__master', 'safe-mute');
  }
  setDim(on) {
    this.dim = !!on;
    this._applyMaster();
    this.onChange?.('__master', 'dim');
  }

  setMonitorVolume(v) {
    this.monitorVol = v;
    const t = this.ctx.currentTime;
    if (this.anySolo) this.cueBus.gain.setTargetAtTime(v, t, 0.03);
    else if (!this.listenProgram) this.monitorBus.gain.setTargetAtTime(v, t, 0.03);
    else this.programMonitor.gain.setTargetAtTime(v, t, 0.03);
    this.onChange?.('__mon', 'monitor');
  }

  // true: ouve a saída do programa; false: ouve o retorno (convidados + mídias, sem o próprio mic)
  setListenProgram(on) {
    this.listenProgram = !!on;
    const v = this.monitorVol ?? 1;
    const t = this.ctx.currentTime;
    if (this.anySolo) return; // Solo tem prioridade no fone
    this.monitorBus.gain.setTargetAtTime(on ? 0 : v, t, 0.03);
    this.programMonitor.gain.setTargetAtTime(on ? v : 0, t, 0.03);
  }

  // ---------- Solo / PFL (fone) ----------
  setSolo(id, on) {
    const s = this.sources.get(id);
    if (!s) return false;
    s.solo = !!on;
    this._applySolo();
    this.onChange?.(id, 'solo');
    return true;
  }
  toggleSolo(id) {
    const s = this.sources.get(id);
    if (!s) return false;
    return this.setSolo(id, !s.solo);
  }
  clearSolo() {
    for (const s of this.sources.values()) s.solo = false;
    this._applySolo();
    this.onChange?.('__solo', 'clear');
  }
  _applySolo() {
    this.anySolo = [...this.sources.values()].some((s) => s.solo);
    const t = this.ctx.currentTime;
    const v = this.monitorVol ?? 1;
    for (const s of this.sources.values()) s.toCue.gain.setTargetAtTime(this.anySolo && s.solo ? 1 : 0, t, 0.02);
    this.cueBus.gain.setTargetAtTime(this.anySolo ? v : 0, t, 0.03);
    if (this.anySolo) {
      this.monitorBus.gain.setTargetAtTime(0, t, 0.03);
      this.programMonitor.gain.setTargetAtTime(0, t, 0.03);
    } else if (!this.listenProgram) {
      this.monitorBus.gain.setTargetAtTime(v, t, 0.03);
      this.programMonitor.gain.setTargetAtTime(0, t, 0.03);
    } else {
      this.monitorBus.gain.setTargetAtTime(0, t, 0.03);
      this.programMonitor.gain.setTargetAtTime(v, t, 0.03);
    }
  }

  // ---------- Buses auxiliares A–G ----------
  busList() {
    return this.busOrder.map((id) => this.buses.get(id)).filter(Boolean);
  }
  getBus(id) {
    return this.buses.get(id) || null;
  }
  setSend(id, busId, on, { save = true } = {}) {
    const s = this.sources.get(id);
    const bus = this.buses.get(busId);
    if (!s || !bus) return false;
    const g = s.sends.get(busId);
    if (!g) return false;
    g.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.02);
    if (save) this._savePref(id, { sends: { ...(this.prefs.get(id)?.sends || {}), [busId]: !!on } });
    this.onChange?.(id, 'send');
    return true;
  }
  getSend(id, busId) {
    const s = this.sources.get(id);
    const g = s?.sends.get(busId);
    return !!g && g.gain.value > 0.01;
  }
  setBusLevel(id, v) {
    const bus = this.buses.get(id);
    if (!bus) return;
    bus.level = Math.max(0, Math.min(2, Number(v) || 0));
    this._applyBus(bus);
    this.onChange?.('bus:' + id, 'level');
  }
  setBusMute(id, on) {
    const bus = this.buses.get(id);
    if (!bus) return;
    bus.mute = !!on;
    this._applyBus(bus);
    this.onChange?.('bus:' + id, 'mute');
  }
  _applyBus(bus) {
    bus.gain.gain.setTargetAtTime(bus.mute ? 0 : bus.level, this.ctx.currentTime, 0.03);
  }
  busTrack(id) {
    const bus = this.buses.get(id);
    return bus ? bus.dest.stream.getAudioTracks()[0] : null;
  }
  busTrackAlt(id) {
    const bus = this.buses.get(id);
    return bus ? (bus.destAlt || bus.dest).stream.getAudioTracks()[0] : null;
  }
  // Taps independentes para gravações simultâneas (Multi-Rec). Cada MediaRecorder recebe
  // a sua própria track: compartilhar a mesma track entre recorders pode deixar alguns
  // sem pacotes de áudio (comportamento conhecido do Chromium/CEF).
  _audioTap(node) {
    try {
      const dest = this.ctx.createMediaStreamDestination();
      node.connect(dest);
      let released = false;
      return {
        track: dest.stream.getAudioTracks()[0],
        release: () => {
          if (released) return;
          released = true;
          try { node.disconnect(dest); } catch { }
          try { dest.stream.getTracks().forEach((t) => t.stop()); } catch { }
        },
      };
    } catch {
      return null;
    }
  }
  createProgramAudioTap() {
    return this._audioTap(this.limiter);
  }
  createBusAudioTap(id) {
    const bus = this.buses.get(id);
    return bus ? this._audioTap(bus.gate || bus.gain) : null;
  }
  createStreamAudioTap(stream) {
    const track = stream?.getAudioTracks?.().find((t) => t.readyState === 'live' && t.enabled !== false);
    if (!track) return null;
    try {
      return this._audioTap(this.ctx.createMediaStreamSource(new MediaStream([track])));
    } catch {
      return null;
    }
  }
  busDb(id) {
    const bus = this.buses.get(id);
    return bus ? this._db(bus.analyser) : { peak: -90, rms: -90 };
  }
  // Saída física do bus (um par estéreo por dispositivo). Elemento oculto + setSinkId.
  async setBusDevice(id, deviceId) {
    const bus = this.buses.get(id);
    if (!bus) return false;
    bus.deviceId = deviceId || '';
    if (!deviceId) {
      try { bus.el?.pause(); } catch { }
      return true;
    }
    if (!bus.el) {
      const el = document.createElement('audio');
      el.autoplay = true;
      el.crossOrigin = 'anonymous';
      el.srcObject = bus.dest.stream;
      bus.el = el;
    }
    try {
      if (bus.el.setSinkId) await bus.el.setSinkId(deviceId);
      await bus.el.play();
      return true;
    } catch (err) {
      console.warn('[mixer] Falha ao abrir saída do bus', id, err);
      return false;
    }
  }
  async setMasterDevice(deviceId) {
    this.masterDeviceId = deviceId || '';
    if (!deviceId) {
      try { this.masterEl?.pause(); } catch { }
      return true;
    }
    if (!this.masterEl) {
      const el = document.createElement('audio');
      el.autoplay = true;
      el.srcObject = this.programDest.stream;
      this.masterEl = el;
    }
    try {
      if (this.masterEl.setSinkId) await this.masterEl.setSinkId(deviceId);
      await this.masterEl.play();
      return true;
    } catch (err) {
      console.warn('[mixer] Falha ao abrir saída master:', err);
      return false;
    }
  }
  // Tom de teste no bus (confere a interface escolhida sem passar pelo programa)
  async testBus(id) {
    const bus = this.buses.get(id);
    if (!bus) return;
    await this.resume();
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.value = id === 'M' ? 660 : 880;
    g.gain.value = 0.0001;
    o.connect(g).connect(bus.gain);
    const t = this.ctx.currentTime;
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.start(t);
    o.stop(t + 0.75);
  }
  isOnAir(id) {
    const s = this.sources.get(id);
    if (!s) return false;
    if (s.route?.program === true) return true;
    if (s.route?.program === false) return false;
    return this.onStage.has(s.stageKey);
  }

  // bipe curto no retorno para o usuário confirmar que a saída de áudio escolhida funciona
  async beep() {
    await this.resume();
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.value = 660;
    g.gain.value = 0.0001;
    o.connect(g).connect(this.ctx.destination);
    const t = this.ctx.currentTime;
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.start(t);
    o.stop(t + 0.65);
  }

  async setSpeaker(deviceId) {
    if (this.ctx.setSinkId) await this.ctx.setSinkId(deviceId || '');
  }

  // Muta a saída física padrão do retorno/fone (monitorOut). Usado quando o retorno está sendo
  // enviado por um driver ASIO (fonte "monitor") para não tocar em dobro na placa padrão.
  setMonitorOutputEnabled(on) {
    const g = this.monitorOut?.gain;
    if (!g) return;
    const t = this.ctx.currentTime;
    try {
      g.cancelScheduledValues(t);
      g.setTargetAtTime(on ? 1 : 0, t, 0.02);
    } catch {
      g.value = on ? 1 : 0;
    }
  }

  _rms(an) {
    const buf = this._buf.subarray(0, an.fftSize);
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.min(1, Math.sqrt(sum / buf.length) * 4);
  }

  // pico e RMS em dBFS (para os medidores estilo broadcast)
  _db(an) {
    const buf = this._buf.subarray(0, an.fftSize);
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    let pk = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      sum += v * v;
      const a = v < 0 ? -v : v;
      if (a > pk) pk = a;
    }
    const rms = Math.sqrt(sum / buf.length);
    return { peak: pk > 1e-5 ? 20 * Math.log10(pk) : -90, rms: rms > 1e-5 ? 20 * Math.log10(rms) : -90 };
  }

  level(id) {
    const s = this.sources.get(id);
    return s ? this._rms(s.analyser) : 0;
  }

  levelDb(id) {
    const s = this.sources.get(id);
    return s ? this._db(s.analyser) : { peak: -90, rms: -90 };
  }

  programLevel() {
    return this._rms(this.programAnalyser);
  }

  programDb() {
    return this.programLR.map((an) => this._db(an));
  }

  // redução de ganho do limitador do programa (dB, positivo)
  limiterGR() {
    return Math.max(0, -(this.limiter.reduction || 0));
  }
}

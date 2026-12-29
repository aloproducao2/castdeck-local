// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// Modo "engine" do castdeck-asio: mantém UMA sessão ASIO full-duplex por driver
// (muitos drivers, como o Dante Virtual Soundcard, só aceitam um host por vez)
// e conversa com o servidor Node por frames binários em stdin/stdout:
//
//   frame = [u8 tipo][u32le tamanho][payload]
//   tipo 1 = JSON (eventos/comandos)   tipo 2 = PCM f32le 48 kHz entrelaçado
//
// Captura: callbacks do driver -> conversão p/ f32 -> reamostragem p/ 48 kHz se
// o relógio do driver estiver em 44,1/96 kHz -> fila limitada -> thread escritora -> stdout.
// Reprodução: Node envia PCM 48 kHz sob demanda ("pull") -> anel -> callback
// preenche os buffers de saída dos canais abertos (silencio quando falta dado).
use crate::asio_ffi::*;
use crate::convert::{playback_resample_need, read_channel, resample_capture, resample_playback_channel, write_channel, zero_buffer};
use crate::json::{jnum, jstr};
use crate::registry;
use crate::win;

use std::collections::VecDeque;
use std::ffi::c_void;
use std::io::{BufReader, Read, Write};
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const OUT_RATE: f64 = 48000.0;
const FRAME_JSON: u8 = 1;
const FRAME_PCM: u8 = 2;
const PROTOCOL: i32 = 1;
const MAX_CHANNELS: i32 = 64;

// ---------------------------------------------------------------------------
// Fila de saída (eventos JSON têm prioridade; PCM pode ser descartado se o Node atrasar)
// ---------------------------------------------------------------------------

struct PcmChunk {
    data: Vec<f32>,
    frames: usize,
}

struct OutState {
    events: VecDeque<String>,
    pcm: VecDeque<PcmChunk>,
    pcm_frames: usize,
    closed: bool,
}

struct OutQueue {
    state: Mutex<OutState>,
    cv: Condvar,
    max_pcm_frames: usize,
}

impl OutQueue {
    fn new(max_pcm_frames: usize) -> Arc<OutQueue> {
        Arc::new(OutQueue {
            state: Mutex::new(OutState { events: VecDeque::new(), pcm: VecDeque::new(), pcm_frames: 0, closed: false }),
            cv: Condvar::new(),
            max_pcm_frames,
        })
    }

    fn push_event(&self, json: String) {
        if let Ok(mut st) = self.state.lock() {
            st.events.push_back(json);
            self.cv.notify_one();
        }
    }

    /// Empilha captura; se a fila passar do limite, descarta os blocos mais antigos.
    fn push_pcm(&self, chunk: PcmChunk, dropped: &AtomicU64) {
        let Ok(mut st) = self.state.lock() else { return };
        while st.pcm_frames + chunk.frames > self.max_pcm_frames {
            if let Some(old) = st.pcm.pop_front() {
                st.pcm_frames = st.pcm_frames.saturating_sub(old.frames);
                dropped.fetch_add(old.frames as u64, Ordering::Relaxed);
            } else {
                break;
            }
        }
        if st.pcm_frames + chunk.frames > self.max_pcm_frames {
            dropped.fetch_add(chunk.frames as u64, Ordering::Relaxed);
            return;
        }
        st.pcm_frames += chunk.frames;
        st.pcm.push_back(chunk);
        self.cv.notify_one();
    }

    fn close(&self) {
        if let Ok(mut st) = self.state.lock() {
            st.closed = true;
            self.cv.notify_all();
        }
    }
}

fn write_frame<W: Write>(w: &mut W, kind: u8, payload: &[u8]) -> std::io::Result<()> {
    w.write_all(&[kind])?;
    w.write_all(&(payload.len() as u32).to_le_bytes())?;
    w.write_all(payload)?;
    Ok(())
}

fn spawn_writer(outq: Arc<OutQueue>, on_dead: Arc<AtomicBool>) -> JoinHandle<()> {
    thread::Builder::new()
        .name("asio-out".into())
        .spawn(move || {
            let stdout = std::io::stdout();
            let mut w = std::io::BufWriter::with_capacity(64 * 1024, stdout.lock());
            loop {
                let (events, pcm, closed) = {
                    let Ok(mut st) = outq.state.lock() else { break };
                    loop {
                        if !st.events.is_empty() || !st.pcm.is_empty() || st.closed {
                            break;
                        }
                        st = match outq.cv.wait(st) {
                            Ok(g) => g,
                            Err(e) => e.into_inner(),
                        };
                    }
                    let events: Vec<String> = st.events.drain(..).collect();
                    let mut pcm: Vec<PcmChunk> = Vec::new();
                    let mut taken_frames = 0usize;
                    // Lotes de até ~64 KB por frame para não atrasar o controle.
                    while let Some(front) = st.pcm.front() {
                        let n = front.frames;
                        if !pcm.is_empty() && taken_frames + n > 16384 {
                            break;
                        }
                        if let Some(c) = st.pcm.pop_front() {
                            st.pcm_frames = st.pcm_frames.saturating_sub(c.frames);
                            taken_frames += c.frames;
                            pcm.push(c);
                        } else {
                            break;
                        }
                    }
                    let closed = st.closed && st.events.is_empty() && st.pcm.is_empty();
                    (events, pcm, closed)
                };
                for ev in &events {
                    if write_frame(&mut w, FRAME_JSON, ev.as_bytes()).is_err() {
                        on_dead.store(true, Ordering::Release);
                        return;
                    }
                }
                if !pcm.is_empty() {
                    // Um frame PCM por lote: concatena os blocos (f32le nativo em x86).
                    let n_ch = pcm.first().map(|c| if c.frames > 0 { c.data.len() / c.frames } else { 0 }).unwrap_or(0);
                    if n_ch > 0 {
                        let total_frames: usize = pcm.iter().map(|c| c.frames).sum();
                        let mut payload: Vec<u8> = Vec::with_capacity(total_frames * n_ch * 4);
                        for c in &pcm {
                            let bytes = unsafe { std::slice::from_raw_parts(c.data.as_ptr() as *const u8, c.data.len() * 4) };
                            payload.extend_from_slice(bytes);
                        }
                        if write_frame(&mut w, FRAME_PCM, &payload).is_err() {
                            on_dead.store(true, Ordering::Release);
                            return;
                        }
                    }
                }
                if w.flush().is_err() {
                    on_dead.store(true, Ordering::Release);
                    return;
                }
                if closed {
                    break;
                }
            }
        })
        .expect("thread escritora")
}

// ---------------------------------------------------------------------------
// Anel de reprodução (PCM 48 kHz entrelaçado com todos os canais de saída abertos)
// ---------------------------------------------------------------------------

struct PlayRing {
    buf: Vec<f32>,
    cap: usize, // quadros
    head: usize,
    len: usize,
    pos: f64,              // cursor de reamostragem (em quadros do anel), sempre em [0, 1) após cada callback
    scratch: Vec<f32>,     // cópia linear para reamostrar (somente no callback)
}

struct PlayShared {
    ring: Mutex<PlayRing>,
    cv_space: Condvar,
}

impl PlayShared {
    fn new(cap_frames: usize, n_out: usize) -> PlayShared {
        PlayShared {
            ring: Mutex::new(PlayRing { buf: vec![0.0; cap_frames * n_out.max(1)], cap: cap_frames, head: 0, len: 0, pos: 0.0, scratch: Vec::new() }),
            cv_space: Condvar::new(),
        }
    }

    /// Empurra quadros 48 kHz entrelaçados (todos os canais de saída). Bloqueia se o anel estiver cheio.
    fn push_pcm(&self, incoming: &[f32], frames: usize, n_out: usize, stop: &AtomicBool) {
        if n_out == 0 || frames == 0 {
            return;
        }
        let Ok(mut ring) = self.ring.lock() else { return };
        let mut off = 0usize;
        let mut left = frames;
        while left > 0 {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            let free = ring.cap.saturating_sub(ring.len);
            if free == 0 {
                let (g, _) = match self.cv_space.wait_timeout(ring, Duration::from_millis(40)) {
                    Ok(v) => v,
                    Err(e) => e.into_inner(),
                };
                ring = g;
                continue;
            }
            let write_start = (ring.head + ring.len) % ring.cap;
            let chunk = free.min(left).min(ring.cap - write_start);
            let src_start = off * n_out;
            let dst_start = write_start * n_out;
            let n = chunk * n_out;
            if src_start + n <= incoming.len() && dst_start + n <= ring.buf.len() {
                ring.buf[dst_start..dst_start + n].copy_from_slice(&incoming[src_start..src_start + n]);
            }
            ring.len += chunk;
            off += chunk;
            left -= chunk;
        }
    }
}

// ---------------------------------------------------------------------------
// Estado em tempo real compartilhado com os callbacks do driver
// ---------------------------------------------------------------------------

struct IoChan {
    ch_index: i32,
    name: String,
    stype: i32,
    ptr0: *mut u8,
    ptr1: *mut u8,
}

struct CapChanState {
    prev: f32,
    pos: f64,
}

struct CapState {
    chans: Vec<CapChanState>,
    planar: Vec<Vec<f32>>,
    tmp: Vec<f32>,
}

#[derive(Default)]
struct Stats {
    callbacks: AtomicU64,
    overloads: AtomicU64,
    resyncs: AtomicU64,
    cap_dropped: AtomicU64,
    play_underrun_frames: AtomicU64,
    cb_last_us: AtomicU64,
    cb_max_us: AtomicU64,
    cb_total_us: AtomicU64,
}

struct EngineRt {
    inputs: Vec<IoChan>,
    outputs: Vec<IoChan>,
    buffer_frames: usize,
    dev_rate: f64,
    resample: bool,
    cap: Mutex<CapState>,
    outq: Arc<OutQueue>,
    play: PlayShared,
    stats: Stats,
    stop_flag: Arc<AtomicBool>,
    exit_code_flag: AtomicU32,
    reset_requested: AtomicBool,
    rate_changed: AtomicBool,
    rate_changed_bits: AtomicU64,
    latencies_changed: AtomicBool,
    driver_this: usize,
    vtbl: *const IasioVtbl,
    output_ready: bool,
    want_output: AtomicBool,
    open_panel_requested: AtomicBool,
    outstanding_pull: AtomicU64,
    target_frames: usize,
    block48: usize,
}

unsafe impl Send for EngineRt {}
unsafe impl Sync for EngineRt {}

static ENGINE: OnceLock<Arc<EngineRt>> = OnceLock::new();

static CALLBACKS: AsioCallbacks = AsioCallbacks {
    buffer_switch: Some(cb_buffer_switch),
    sample_rate_did_change: Some(cb_sample_rate_did_change),
    asio_message: Some(cb_asio_message),
    buffer_switch_time_info: Some(cb_buffer_switch_time_info),
};

unsafe extern "system" fn cb_buffer_switch(index: i32, _direct: i32) {
    if let Some(rt) = ENGINE.get() {
        process_buffers(rt, index);
    }
}

unsafe extern "system" fn cb_buffer_switch_time_info(params: *mut AsioTime, index: i32, _direct: i32) -> *mut AsioTime {
    if let Some(rt) = ENGINE.get() {
        process_buffers(rt, index);
    }
    params
}

unsafe extern "system" fn cb_sample_rate_did_change(rate: f64) {
    if let Some(rt) = ENGINE.get() {
        rt.rate_changed_bits.store(rate.to_bits(), Ordering::Relaxed);
        rt.rate_changed.store(true, Ordering::Release);
    }
}

unsafe extern "system" fn cb_asio_message(selector: i32, value: i32, _message: *mut c_void, _opt: *mut f64) -> i32 {
    match selector {
        K_ASIO_SELECTOR_SUPPORTED => match value {
            K_ASIO_SELECTOR_SUPPORTED
            | K_ASIO_ENGINE_VERSION
            | K_ASIO_RESET_REQUEST
            | K_ASIO_RESYNC_REQUEST
            | K_ASIO_LATENCIES_CHANGED
            | K_ASIO_SUPPORTS_TIME_INFO
            | K_ASIO_SUPPORTS_TIME_CODE
            | K_ASIO_SUPPORTS_INPUT_MONITOR
            | K_ASIO_OVERLOAD => 1,
            _ => 0,
        },
        K_ASIO_ENGINE_VERSION => 2,
        K_ASIO_RESET_REQUEST => {
            if let Some(rt) = ENGINE.get() {
                rt.reset_requested.store(true, Ordering::Release);
            }
            1
        }
        K_ASIO_RESYNC_REQUEST => {
            if let Some(rt) = ENGINE.get() {
                rt.stats.resyncs.fetch_add(1, Ordering::Relaxed);
            }
            1
        }
        K_ASIO_LATENCIES_CHANGED => {
            if let Some(rt) = ENGINE.get() {
                rt.latencies_changed.store(true, Ordering::Release);
            }
            1
        }
        // Usamos o callback clássico bufferSwitch (mais simples e universal).
        K_ASIO_SUPPORTS_TIME_INFO => 0,
        K_ASIO_SUPPORTS_TIME_CODE => 0,
        K_ASIO_SUPPORTS_INPUT_MONITOR => 1,
        K_ASIO_OVERLOAD => {
            if let Some(rt) = ENGINE.get() {
                rt.stats.overloads.fetch_add(1, Ordering::Relaxed);
            }
            1
        }
        _ => 0,
    }
}

/// Callback de áudio: nunca bloqueia em I/O; só converte, move dados para a fila/anel e conta estatísticas.
unsafe fn process_buffers(rt: &EngineRt, buf_index: i32) {
    let t0 = Instant::now();
    let idx = if buf_index == 0 { 0 } else { 1 };
    let n_dev = rt.buffer_frames;
    let n_in = rt.inputs.len();
    let n_out = rt.outputs.len();
    if n_dev == 0 {
        return;
    }

    // ---------- Captura: driver -> f32 48 kHz entrelaçado ----------
    if n_in > 0 {
        if let Ok(mut cap) = rt.cap.lock() {
            let CapState { chans, planar, tmp } = &mut *cap;
            let mut common_frames: Option<usize> = None;
            for (ci, ch) in rt.inputs.iter().enumerate() {
                let ptr = (if idx == 0 { ch.ptr0 } else { ch.ptr1 }) as *const u8;
                if !rt.resample {
                    read_channel(ptr, ch.stype, n_dev, &mut planar[ci]);
                } else {
                    read_channel(ptr, ch.stype, n_dev, tmp);
                    let ratio = rt.dev_rate / OUT_RATE;
                    let st = &mut chans[ci];
                    resample_capture(&mut st.prev, &mut st.pos, ratio, tmp, &mut planar[ci]);
                }
                let len = planar[ci].len();
                common_frames = Some(match common_frames {
                    Some(c) => c.min(len),
                    None => len,
                });
            }
            let frames = common_frames.unwrap_or(0);
            if frames > 0 {
                let mut inter: Vec<f32> = Vec::with_capacity(frames * n_in);
                for f in 0..frames {
                    for ci in 0..n_in {
                        inter.push(planar[ci][f]);
                    }
                }
                drop(cap);
                rt.outq.push_pcm(PcmChunk { data: inter, frames }, &rt.stats.cap_dropped);
            }
        }
    }

    // ---------- Reprodução: anel (48 kHz) -> buffers de saída nativos ----------
    if n_out > 0 {
        if let Ok(mut ring) = rt.play.ring.lock() {
            let mut out_tmp = vec![0.0f32; n_dev];
            let mut underrun = 0u64;
            // Sem demanda de saída (out-stop), tocar silêncio é o esperado: não conta como underrun.
            let out_wanted = rt.want_output.load(Ordering::Relaxed);
            let PlayRing { buf, cap, head, len, pos, scratch } = &mut *ring;
            if !rt.resample {
                let avail = *len;
                if avail < n_dev && out_wanted {
                    underrun += (n_dev - avail) as u64;
                }
                for (oi, ch) in rt.outputs.iter().enumerate() {
                    let ptr = (if idx == 0 { ch.ptr0 } else { ch.ptr1 }) as *mut u8;
                    for (f, slot) in out_tmp.iter_mut().enumerate() {
                        *slot = if f < avail {
                            let fi = (*head + f) % *cap;
                            buf[fi * n_out + oi]
                        } else {
                            0.0
                        };
                    }
                    write_channel(ptr, ch.stype, n_dev, &out_tmp);
                }
                let drop_n = n_dev.min(avail);
                *head = (*head + drop_n) % *cap;
                *len -= drop_n;
            } else {
                let step = OUT_RATE / rt.dev_rate;
                let p0 = *pos;
                let p_last = p0 + (n_dev as f64 - 1.0) * step;
                let p_next = p0 + n_dev as f64 * step;
                let need = playback_resample_need(p0, step, n_dev);
                let can_render = *len >= need;
                if can_render {
                    // Copia os quadros necessários para um buffer linear e interpola cada canal.
                    scratch.clear();
                    scratch.resize(need * n_out, 0.0);
                    for i in 0..need {
                        let src = ((*head + i) % *cap) * n_out;
                        scratch[i * n_out..(i + 1) * n_out].copy_from_slice(&buf[src..src + n_out]);
                    }
                    for (oi, ch) in rt.outputs.iter().enumerate() {
                        let ptr = (if idx == 0 { ch.ptr0 } else { ch.ptr1 }) as *mut u8;
                        resample_playback_channel(scratch, n_out, oi, p0, step, &mut out_tmp);
                        write_channel(ptr, ch.stype, n_dev, &out_tmp);
                    }
                    // Descarta os quadros anteriores a floor(p_last); o cursor avança para a
                    // posição do PRÓXIMO quadro (p_next), relativa ao novo início do anel.
                    let drop_n = (p_last.floor().max(0.0) as usize).min((*len).saturating_sub(1));
                    *head = (*head + drop_n) % *cap;
                    *len -= drop_n;
                    let np = p_next - drop_n as f64;
                    *pos = if np.is_finite() && np >= 0.0 { np } else { 0.0 };
                } else {
                    for ch in rt.outputs.iter() {
                        let ptr = (if idx == 0 { ch.ptr0 } else { ch.ptr1 }) as *mut u8;
                        zero_buffer(ptr, n_dev, ch.stype);
                    }
                    if *len == 0 {
                        *pos = 0.0;
                    }
                    if out_wanted {
                        underrun += n_dev as u64;
                    }
                }
            }
            drop(ring);
            if underrun > 0 {
                rt.stats.play_underrun_frames.fetch_add(underrun, Ordering::Relaxed);
            }
            if rt.output_ready && rt.driver_this != 0 {
                let vt = &*(rt.vtbl);
                let _ = (vt.output_ready)(rt.driver_this as *mut c_void);
            }
        }
    }

    let us = t0.elapsed().as_micros() as u64;
    rt.stats.callbacks.fetch_add(1, Ordering::Relaxed);
    rt.stats.cb_last_us.store(us, Ordering::Relaxed);
    rt.stats.cb_total_us.fetch_add(us, Ordering::Relaxed);
    rt.stats.cb_max_us.fetch_max(us, Ordering::Relaxed);
}

// ---------------------------------------------------------------------------
// Threads auxiliares
// ---------------------------------------------------------------------------

fn spawn_reader(rt: Arc<EngineRt>) {
    let _ = thread::Builder::new().name("asio-in".into()).spawn(move || {
        let stdin = std::io::stdin();
        let mut r = BufReader::with_capacity(64 * 1024, stdin.lock());
        let n_out = rt.outputs.len();
        let frame_bytes = n_out * 4;
        let mut payload: Vec<u8> = Vec::new();
        loop {
            let mut hdr = [0u8; 5];
            if r.read_exact(&mut hdr).is_err() {
                break;
            }
            let kind = hdr[0];
            let len = u32::from_le_bytes([hdr[1], hdr[2], hdr[3], hdr[4]]) as usize;
            if len > 32 * 1024 * 1024 {
                break;
            }
            payload.resize(len, 0);
            if len > 0 && r.read_exact(&mut payload).is_err() {
                break;
            }
            match kind {
                FRAME_JSON => {
                    let s = String::from_utf8_lossy(&payload);
                    if s.contains("out-start") {
                        rt.want_output.store(true, Ordering::Release);
                    } else if s.contains("out-stop") {
                        rt.want_output.store(false, Ordering::Release);
                    } else if s.contains("open-panel") {
                        rt.open_panel_requested.store(true, Ordering::Release);
                    } else if s.contains("\"cmd\":\"stop\"") || s.contains("\"cmd\": \"stop\"") {
                        rt.stop_flag.store(true, Ordering::Release);
                    } else if s.contains("ping") {
                        rt.outq.push_event("{\"type\":\"pong\"}".to_string());
                    }
                }
                FRAME_PCM => {
                    if n_out == 0 || len == 0 || len % frame_bytes != 0 {
                        continue;
                    }
                    let frames = len / frame_bytes;
                    let mut pcm = vec![0.0f32; frames * n_out];
                    for (i, c) in payload.chunks_exact(4).enumerate() {
                        pcm[i] = f32::from_le_bytes([c[0], c[1], c[2], c[3]]);
                    }
                    let debt = rt.outstanding_pull.load(Ordering::Acquire);
                    let paid = (frames as u64).min(debt);
                    rt.outstanding_pull.fetch_sub(paid, Ordering::AcqRel);
                    rt.play.push_pcm(&pcm, frames, n_out, &rt.stop_flag);
                }
                _ => {}
            }
        }
        // stdin fechou (servidor encerrou ou morreu): não deixa o driver preso.
        rt.stop_flag.store(true, Ordering::Release);
    });
}

fn spawn_monitor(rt: Arc<EngineRt>, open_rate: f64, device_rate: f64) {
    let _ = thread::Builder::new().name("asio-mon".into()).spawn(move || {
        let start = Instant::now();
        let mut last_stats = Instant::now();
        let mut last_rate_bits = rt.rate_changed_bits.load(Ordering::Relaxed);
        while !rt.stop_flag.load(Ordering::Relaxed) {
            // 1) Pede PCM de saída ao Node para manter o anel no alvo (ritmo do relógio ASIO).
            // Só puxa quando o servidor avisou que há alguma fonte de saída ativa (playback/tom).
            if !rt.outputs.is_empty() && rt.want_output.load(Ordering::Relaxed) {
                let (avail, free) = match rt.play.ring.lock() {
                    Ok(r) => (r.len, r.cap.saturating_sub(r.len)),
                    Err(_) => (0, 0),
                };
                let debt = rt.outstanding_pull.load(Ordering::Acquire);
                let have = avail as u64 + debt;
                let target = rt.target_frames as u64;
                if have < target {
                    let free_after_debt = (free as u64).saturating_sub(debt);
                    let need = (target - have).min(free_after_debt);
                    if need > 0 {
                        rt.outstanding_pull.fetch_add(need, Ordering::AcqRel);
                        rt.outq.push_event(format!("{{\"type\":\"pull\",\"frames\":{}}}", need));
                    }
                }
            }

            // 2) Eventos assíncronos do driver.
            if rt.reset_requested.swap(false, Ordering::AcqRel) {
                rt.outq.push_event(format!(
                    "{{\"type\":\"notice\",\"kind\":\"reset-request\",\"message\":{}}}",
                    jstr("O driver ASIO pediu reinício (alteração de canais, buffer ou taxa no painel do driver).")
                ));
                rt.exit_code_flag.store(3, Ordering::Release);
                rt.stop_flag.store(true, Ordering::Release);
                break;
            }
            if rt.latencies_changed.swap(false, Ordering::AcqRel) {
                rt.outq.push_event("{\"type\":\"notice\",\"kind\":\"latencies-changed\"}".to_string());
            }
            if rt.rate_changed.swap(false, Ordering::AcqRel) {
                let bits = rt.rate_changed_bits.load(Ordering::Relaxed);
                if bits != last_rate_bits {
                    last_rate_bits = bits;
                    let nr = f64::from_bits(bits);
                    rt.outq.push_event(format!(
                        "{{\"type\":\"notice\",\"kind\":\"sample-rate-changed\",\"rate\":{},\"message\":{}}}",
                        jnum(nr),
                        jstr("O relógio do driver ASIO mudou de taxa; reiniciando para acompanhar.")
                    ));
                    if nr > 0.0 && (nr - open_rate).abs() > 0.5 {
                        rt.exit_code_flag.store(3, Ordering::Release);
                        rt.stop_flag.store(true, Ordering::Release);
                        break;
                    }
                }
            }

            // 3) Estatísticas periódicas.
            if last_stats.elapsed() >= Duration::from_millis(500) {
                last_stats = Instant::now();
                let ring_frames = rt.play.ring.lock().map(|r| r.len).unwrap_or(0);
                let cb = rt.stats.callbacks.load(Ordering::Relaxed).max(1);
                let avg = rt.stats.cb_total_us.load(Ordering::Relaxed) / cb;
                rt.outq.push_event(format!(
                    "{{\"type\":\"stats\",\"uptimeMs\":{},\"callbacks\":{},\"overloads\":{},\"resyncs\":{},\"captureDropped\":{},\"playbackUnderrunFrames\":{},\"ringFrames\":{},\"ringTarget\":{},\"callbackAvgUs\":{},\"callbackMaxUs\":{},\"deviceRate\":{},\"sampleRate\":{}}}",
                    start.elapsed().as_millis(),
                    rt.stats.callbacks.load(Ordering::Relaxed),
                    rt.stats.overloads.load(Ordering::Relaxed),
                    rt.stats.resyncs.load(Ordering::Relaxed),
                    rt.stats.cap_dropped.load(Ordering::Relaxed),
                    rt.stats.play_underrun_frames.load(Ordering::Relaxed),
                    ring_frames,
                    rt.target_frames,
                    avg,
                    rt.stats.cb_max_us.load(Ordering::Relaxed),
                    jnum(device_rate),
                    jnum(OUT_RATE),
                ));
            }
            thread::sleep(Duration::from_millis(5));
        }
    });
}

// ---------------------------------------------------------------------------
// CLI / configuração
// ---------------------------------------------------------------------------

struct EngineArgs {
    clsid: String,
    rate: f64,
    buffer: Option<i32>,
    inputs: Option<Vec<i32>>,
    outputs: Option<Vec<i32>>,
}

enum Sel {
    All,
    List(Vec<i32>),
}

/// Lista de canais: "all"/"*" (todos), "none"/"off" (nenhum), "0,1,4", "2-7" ou misto ("0,2-4").
fn parse_channel_list(s: &str) -> Result<Option<Vec<i32>>, String> {
    let t = s.trim();
    if t.eq_ignore_ascii_case("all") || t == "*" {
        return Ok(None);
    }
    if t.eq_ignore_ascii_case("none") || t.eq_ignore_ascii_case("off") {
        return Ok(Some(Vec::new()));
    }
    let mut out = Vec::new();
    for part in t.split(',') {
        let p = part.trim();
        if p.is_empty() {
            continue;
        }
        if let Some((a, b)) = p.split_once('-') {
            let first: i32 = a.trim().parse().map_err(|_| format!("canal inválido: {}", p))?;
            let last: i32 = b.trim().parse().map_err(|_| format!("canal inválido: {}", p))?;
            if first < 0 || last < first || last >= MAX_CHANNELS {
                return Err(format!("faixa de canais inválida: {} (use 0..{})", p, MAX_CHANNELS - 1));
            }
            for v in first..=last {
                if !out.contains(&v) {
                    out.push(v);
                }
            }
        } else {
            let v: i32 = p.parse().map_err(|_| format!("canal inválido: {}", p))?;
            if v < 0 || v >= MAX_CHANNELS {
                return Err(format!("canal fora do intervalo 0..{}: {}", MAX_CHANNELS - 1, v));
            }
            if !out.contains(&v) {
                out.push(v);
            }
        }
    }
    Ok(Some(out))
}

fn parse_engine_args(args: &[String]) -> Result<EngineArgs, String> {
    let mut clsid = String::new();
    // rate 0 = não solicitar taxa (usa o relógio atual do driver; o bridge reamostra p/ 48 kHz se preciso)
    let mut rate = 0.0f64;
    let mut buffer: Option<i32> = None;
    let mut inputs = None;
    let mut outputs = None;
    let mut i = 0usize;
    while i < args.len() {
        let a = args[i].as_str();
        let next = |i: &mut usize| -> Result<String, String> {
            *i += 1;
            args.get(*i).cloned().ok_or_else(|| format!("valor ausente para {}", a))
        };
        match a {
            "--clsid" | "--driver" => clsid = next(&mut i)?,
            "--rate" => {
                let v = next(&mut i)?;
                rate = v.parse::<f64>().map_err(|_| format!("taxa inválida: {}", v))?;
            }
            "--buffer" => {
                let v = next(&mut i)?;
                if !v.eq_ignore_ascii_case("auto") && v != "0" {
                    buffer = Some(v.parse::<i32>().map_err(|_| format!("buffer inválido: {}", v))?);
                }
            }
            "--inputs" => {
                let v = next(&mut i)?;
                inputs = parse_channel_list(&v)?;
            }
            "--outputs" => {
                let v = next(&mut i)?;
                outputs = parse_channel_list(&v)?;
            }
            other if !other.starts_with("--") && clsid.is_empty() => clsid = other.to_string(),
            other => return Err(format!("argumento desconhecido: {}", other)),
        }
        i += 1;
    }
    if clsid.trim().is_empty() {
        return Err("--clsid é obrigatório".into());
    }
    if !(rate == 0.0 || (rate >= 8000.0 && rate <= 384000.0)) {
        return Err(format!("taxa fora do intervalo (0 = não solicitar, ou 8000..384000): {}", rate));
    }
    Ok(EngineArgs { clsid, rate, buffer, inputs, outputs })
}

fn emit_fatal_direct(code: &str, message: &str, detail: Option<&str>) {
    let json = format!(
        "{{\"type\":\"error\",\"code\":{},\"message\":{},\"detail\":{}}}",
        jstr(code),
        jstr(message),
        jstr(detail.unwrap_or(""))
    );
    let stdout = std::io::stdout();
    let mut w = stdout.lock();
    let _ = write_frame(&mut w, FRAME_JSON, json.as_bytes());
    let _ = w.flush();
}

fn choose_buffer_size(req: Option<i32>, min: i32, max: i32, pref: i32, gran: i32) -> i32 {
    let pref = pref.clamp(min, max);
    let Some(req) = req else { return pref };
    if req < min || req > max {
        return pref;
    }
    let ok = if gran == -1 {
        req > 0 && (req & (req - 1)) == 0
    } else if gran > 0 {
        (req - min) % gran == 0
    } else {
        req == pref
    };
    if ok { req } else { pref }
}

fn ch_json(c: &IoChan) -> String {
    format!(
        "{{\"index\":{},\"name\":{},\"type\":{},\"typeCode\":{}}}",
        c.ch_index,
        jstr(&c.name),
        jstr(sample_type_name(c.stype)),
        c.stype
    )
}

struct Fatal {
    code: &'static str,
    message: String,
    detail: Option<String>,
}

fn setup(cfg: &EngineArgs, hwnd: *mut c_void) -> Result<(AsioDriver, Arc<EngineRt>, String, JoinHandle<()>, Arc<OutQueue>), Fatal> {
    let list = registry::list_registered_drivers();
    let reg = registry::resolve_driver(&cfg.clsid, &list).ok_or_else(|| Fatal {
        code: "driver-not-found",
        message: format!("Driver ASIO não encontrado: {}", cfg.clsid),
        detail: None,
    })?;

    let mut drv = AsioDriver::load(&reg.guid).map_err(|e| Fatal { code: "load-failed", message: e, detail: None })?;
    if !drv.init(hwnd) {
        let msg = drv.error_message();
        return Err(Fatal {
            code: "init-failed",
            message: if msg.is_empty() { "O driver ASIO não inicializou (indisponível, em uso por outro programa ou sem dispositivo).".into() } else { msg },
            detail: Some(format!("{} [{}]", reg.key_name, reg.clsid)),
        });
    }
    let driver_name = drv.driver_name();
    let driver_version = drv.driver_version();
    let (total_in, total_out) = drv.get_channels().map_err(|e| Fatal {
        code: "channels-failed",
        message: format!("getChannels falhou: {}", ase_name(e)),
        detail: None,
    })?;
    let total_in = total_in.clamp(0, MAX_CHANNELS);
    let total_out = total_out.clamp(0, MAX_CHANNELS);
    if total_in == 0 && total_out == 0 {
        return Err(Fatal { code: "no-channels", message: "O driver ASIO não expõe canais de entrada nem de saída.".into(), detail: Some(driver_name) });
    }

    let sel_in: Sel = match &cfg.inputs {
        None => Sel::All,
        Some(v) => Sel::List(v.clone()),
    };
    let sel_out: Sel = match &cfg.outputs {
        None => Sel::All,
        Some(v) => Sel::List(v.clone()),
    };
    let in_chans: Vec<i32> = match sel_in {
        Sel::All => (0..total_in).collect(),
        Sel::List(v) => v.into_iter().filter(|c| *c >= 0 && *c < total_in).collect(),
    };
    let out_chans: Vec<i32> = match sel_out {
        Sel::All => (0..total_out).collect(),
        Sel::List(v) => v.into_iter().filter(|c| *c >= 0 && *c < total_out).collect(),
    };
    if in_chans.is_empty() && out_chans.is_empty() {
        return Err(Fatal { code: "no-channels", message: "Nenhum canal ASIO selecionado.".into(), detail: None });
    }

    // Buffer size
    let (b_min, b_max, b_pref, b_gran) = drv.get_buffer_size().unwrap_or((512, 512, 512, 0));
    let buffer_frames = choose_buffer_size(cfg.buffer, b_min, b_max, b_pref, b_gran);
    if buffer_frames <= 0 {
        return Err(Fatal { code: "buffer-failed", message: "O driver ASIO retornou um tamanho de buffer inválido.".into(), detail: None });
    }

    // Taxa de amostragem: só solicita ao driver quando cfg.rate > 0 ("Request sample rate").
    // Sem pedido, usa o relógio atual do driver e reamostra para 48 kHz se for diferente.
    let mut rate_detail = String::new();
    if cfg.rate > 0.0 {
        let can = drv.can_sample_rate(cfg.rate);
        if can == ASE_OK {
            let sr = drv.set_sample_rate(cfg.rate);
            if sr != ASE_OK {
                rate_detail = format!("setSampleRate({}) = {}", cfg.rate as i64, ase_name(sr));
            }
        } else {
            rate_detail = format!("canSampleRate({}) = {}", cfg.rate as i64, ase_name(can));
        }
    }
    let actual_rate = drv.get_sample_rate().ok().filter(|r| r.is_finite() && *r > 0.0);
    // Sem taxa conhecida: usa a solicitada (se houver) ou assume 48 kHz (sem reamostragem).
    let fallback_rate = if cfg.rate > 0.0 { cfg.rate } else { OUT_RATE };
    let dev_rate = actual_rate.unwrap_or(fallback_rate).max(8000.0);
    let resample = (dev_rate - OUT_RATE).abs() > 0.5;

    // Info dos canais escolhidos
    struct ChanSpec {
        index: i32,
        name: String,
        stype: i32,
    }
    let mut in_specs: Vec<ChanSpec> = Vec::new();
    for &ch in &in_chans {
        let info = drv.get_channel_info(ch, true).map_err(|e| Fatal {
            code: "channel-info-failed",
            message: format!("getChannelInfo(entrada {}, {}) falhou: {}", ch, "in", ase_name(e)),
            detail: None,
        })?;
        if is_dsd(info.sample_type) || sample_bytes(info.sample_type) == 0 {
            return Err(Fatal {
                code: "unsupported-format",
                message: format!("Canal de entrada {} usa formato não suportado ({}).", ch, sample_type_name(info.sample_type)),
                detail: None,
            });
        }
        in_specs.push(ChanSpec { index: ch, name: cstr_from_fixed(&info.name), stype: info.sample_type });
    }
    let mut out_specs: Vec<ChanSpec> = Vec::new();
    for &ch in &out_chans {
        let info = drv.get_channel_info(ch, false).map_err(|e| Fatal {
            code: "channel-info-failed",
            message: format!("getChannelInfo(saída {}) falhou: {}", ch, ase_name(e)),
            detail: None,
        })?;
        if is_dsd(info.sample_type) || sample_bytes(info.sample_type) == 0 {
            return Err(Fatal {
                code: "unsupported-format",
                message: format!("Canal de saída {} usa formato não suportado ({}).", ch, sample_type_name(info.sample_type)),
                detail: None,
            });
        }
        out_specs.push(ChanSpec { index: ch, name: cstr_from_fixed(&info.name), stype: info.sample_type });
    }

    // Buffers ASIO
    let mut infos: Vec<AsioBufferInfo> = Vec::with_capacity(in_specs.len() + out_specs.len());
    for s in &in_specs {
        infos.push(AsioBufferInfo { is_input: 1, channel_num: s.index, buffers: [std::ptr::null_mut(); 2] });
    }
    for s in &out_specs {
        infos.push(AsioBufferInfo { is_input: 0, channel_num: s.index, buffers: [std::ptr::null_mut(); 2] });
    }
    let cr = drv.create_buffers(&mut infos, buffer_frames, &CALLBACKS);
    if cr != ASE_OK {
        let msg = drv.error_message();
        return Err(Fatal {
            code: "create-buffers-failed",
            message: format!(
                "ASIOCreateBuffers falhou ({}).{}",
                ase_name(cr),
                if msg.is_empty() { String::new() } else { format!(" {}", msg) }
            ),
            detail: Some(format!("{} canais, buffer {} quadros", infos.len(), buffer_frames)),
        });
    }

    let n_in = in_specs.len();
    let io_inputs: Vec<IoChan> = in_specs
        .iter()
        .enumerate()
        .map(|(i, s)| IoChan {
            ch_index: s.index,
            name: s.name.clone(),
            stype: s.stype,
            ptr0: infos[i].buffers[0] as *mut u8,
            ptr1: infos[i].buffers[1] as *mut u8,
        })
        .collect();
    let io_outputs: Vec<IoChan> = out_specs
        .iter()
        .enumerate()
        .map(|(i, s)| IoChan {
            ch_index: s.index,
            name: s.name.clone(),
            stype: s.stype,
            ptr0: infos[n_in + i].buffers[0] as *mut u8,
            ptr1: infos[n_in + i].buffers[1] as *mut u8,
        })
        .collect();
    // Buffers de saída começam zerados (o buffer B já soa antes do primeiro callback).
    for c in &io_outputs {
        unsafe {
            zero_buffer(c.ptr0, buffer_frames as usize, c.stype);
            zero_buffer(c.ptr1, buffer_frames as usize, c.stype);
        }
    }

    let output_ready = drv.output_ready() == ASE_OK;
    let latency = drv.get_latencies().ok();
    let clocks = drv.get_clock_sources().unwrap_or_default();

    let vtbl = drv.vtable_ptr();
    let driver_this = drv.raw_this() as usize;

    let block48 = (((buffer_frames as f64) * OUT_RATE / dev_rate).round() as usize).max(1);
    let target_frames = (block48 * 4).max(1024);
    let ring_cap = (target_frames * 4).max(48000);
    let outq = OutQueue::new(48000);
    let stop_flag = Arc::new(AtomicBool::new(false));

    let rt = Arc::new(EngineRt {
        inputs: io_inputs,
        outputs: io_outputs,
        buffer_frames: buffer_frames as usize,
        dev_rate,
        resample,
        cap: Mutex::new(CapState {
            chans: (0..n_in).map(|_| CapChanState { prev: 0.0, pos: 0.0 }).collect(),
            planar: (0..n_in).map(|_| Vec::with_capacity(buffer_frames as usize * 2 + 8)).collect(),
            tmp: vec![0.0; buffer_frames as usize],
        }),
        outq: outq.clone(),
        play: PlayShared::new(ring_cap, out_specs.len()),
        stats: Stats::default(),
        stop_flag: stop_flag.clone(),
        exit_code_flag: AtomicU32::new(0),
        reset_requested: AtomicBool::new(false),
        rate_changed: AtomicBool::new(false),
        rate_changed_bits: AtomicU64::new(dev_rate.to_bits()),
        latencies_changed: AtomicBool::new(false),
        driver_this,
        vtbl,
        output_ready,
        want_output: AtomicBool::new(false),
        open_panel_requested: AtomicBool::new(false),
        outstanding_pull: AtomicU64::new(0),
        target_frames,
        block48,
    });
    let _ = ENGINE.set(rt.clone());

    // JSON de "ready"
    let in_json: Vec<String> = rt.inputs.iter().map(ch_json).collect();
    let out_json: Vec<String> = rt.outputs.iter().map(ch_json).collect();
    let opened_in: Vec<String> = in_chans.iter().map(|c| c.to_string()).collect();
    let opened_out: Vec<String> = out_chans.iter().map(|c| c.to_string()).collect();
    let clocks_json: Vec<String> = clocks
        .iter()
        .map(|c| format!("{{\"index\":{},\"name\":{},\"current\":{}}}", c.index, jstr(&cstr_from_fixed(&c.name)), if c.is_current_source != 0 { "true" } else { "false" }))
        .collect();
    let (lat_in, lat_out) = latency.unwrap_or((0, 0));
    let ready = format!(
        "{{\"type\":\"ready\",\"protocol\":{},\"clsid\":{},\"keyName\":{},\"driverName\":{},\"driverVersion\":{},\"totalChannels\":{{\"inputs\":{},\"outputs\":{}}},\"openedInputs\":[{}],\"openedOutputs\":[{}],\"inputChannels\":[{}],\"outputChannels\":[{}],\"bufferSize\":{},\"deviceRate\":{},\"sampleRate\":{},\"resampled\":{},\"latency\":{{\"input\":{},\"output\":{}}},\"latencyMs\":{{\"input\":{},\"output\":{}}},\"outputReady\":{},\"clockSources\":[{}],\"blockFrames48k\":{},\"ringTargetFrames\":{},\"rateNote\":{}}}",
        PROTOCOL,
        jstr(&reg.clsid),
        jstr(&reg.key_name),
        jstr(&driver_name),
        driver_version,
        total_in,
        total_out,
        opened_in.join(","),
        opened_out.join(","),
        in_json.join(","),
        out_json.join(","),
        buffer_frames,
        jnum(dev_rate),
        jnum(OUT_RATE),
        if resample { "true" } else { "false" },
        lat_in,
        lat_out,
        jnum(lat_in as f64 / dev_rate * 1000.0),
        jnum(lat_out as f64 / dev_rate * 1000.0),
        if output_ready { "true" } else { "false" },
        clocks_json.join(","),
        rt.block48,
        rt.target_frames,
        jstr(&rate_detail),
    );

    let writer = spawn_writer(outq.clone(), stop_flag.clone());
    Ok((drv, rt, ready, writer, outq))
}

fn run_engine(cfg: EngineArgs) -> Result<u8, Fatal> {
    // Janela oculta: vira o HWND do init (donos de diálogo do driver) e o timer do pump do painel.
    let hidden = win::HiddenWindow::new("CastDeck ASIO (motor)");
    let hwnd = hidden.as_ref().map(|w| w.hwnd()).unwrap_or(std::ptr::null_mut());
    let (drv, rt, ready, writer, outq) = setup(&cfg, hwnd)?;

    // Threads antes do start: leitor (stdin), monitor (pull/stats).
    spawn_reader(rt.clone());
    spawn_monitor(rt.clone(), rt.dev_rate, rt.dev_rate);

    let sr = drv.start();
    if sr != ASE_OK {
        let msg = drv.error_message();
        rt.stop_flag.store(true, Ordering::Release);
        outq.close();
        let _ = writer.join();
        return Err(Fatal {
            code: "start-failed",
            message: format!("ASIOStart falhou ({}).{}", ase_name(sr), if msg.is_empty() { String::new() } else { format!(" {}", msg) }),
            detail: None,
        });
    }
    outq.push_event(ready);

    loop {
        if rt.stop_flag.load(Ordering::Relaxed) {
            break;
        }
        // "ASIO Configuration…" com o motor rodando: controlPanel() na thread principal
        // (o driver continua entregando áudio pela thread de callback) + pump de mensagens.
        if rt.open_panel_requested.swap(false, Ordering::AcqRel) {
            let t0 = Instant::now();
            let rc = drv.control_panel();
            let took_ms = t0.elapsed().as_millis() as u64;
            if rc == ASE_OK {
                // Se o painel ficou aberto (modal ou modeless), processa mensagens até fechar.
                let grace = if took_ms > 900 { 150 } else { 1500 };
                win::pump_until_no_panels(hwnd, grace, 30 * 60 * 1000);
            }
            let message = if rc == ASE_OK {
                "Painel de configuração do driver fechado."
            } else {
                "Este driver não abriu um painel de configuração."
            };
            rt.outq.push_event(format!(
                "{{\"type\":\"notice\",\"kind\":\"panel-closed\",\"result\":{},\"message\":{}}}",
                jstr(&ase_name(rc)),
                jstr(message)
            ));
        }
        win::pump_messages_nonblocking();
        thread::sleep(Duration::from_millis(5));
    }
    // ASIOStop retorna quando nenhum callback novo será chamado.
    let _ = drv.stop();
    let code = rt.exit_code_flag.load(Ordering::Acquire).min(255) as u8;
    outq.push_event(format!("{{\"type\":\"stopped\",\"code\":{}}}", code));
    outq.close();
    let _ = writer.join();
    // O Drop de `drv` faz disposeBuffers + Release + CoUninitialize antes de sair.
    drop(drv);
    drop(hidden);
    Ok(code)
}

pub fn run_engine_cli(args: &[String]) -> ExitCode {
    let cfg = match parse_engine_args(args) {
        Ok(c) => c,
        Err(e) => {
            emit_fatal_direct("usage", &e, None);
            return ExitCode::from(64);
        }
    };
    match run_engine(cfg) {
        Ok(code) => ExitCode::from(code),
        Err(f) => {
            emit_fatal_direct(f.code, &f.message, f.detail.as_deref());
            ExitCode::from(2)
        }
    }
}

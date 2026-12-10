// SPDX-License-Identifier: GPL-3.0-or-later
// Bridge nativo AirPlay (vídeo H.264 Annex-B + áudio RTP) para o CastDeck Local.

use std::io::{self, BufRead, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use rust_airplay::server::PinMode;
use rust_airplay::{
    AudioCodec, AudioConfig, AudioFrame, AudioStream, Config, RenderError, Renderer, VideoConfig,
    VideoFrame, VideoStream, Volume,
};

fn emit_json(line: &str) {
    let mut out = io::stdout().lock();
    let _ = out.write_all(line.as_bytes());
    let _ = out.write_all(b"\n");
    let _ = out.flush();
}

fn json_esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            _ => out.push(ch),
        }
    }
    out
}

struct BridgeLogger {
    name: String,
    port: u16,
    device_id: String,
    password_protected: bool,
    emitted_listening: AtomicBool,
}

impl log::Log for BridgeLogger {
    fn enabled(&self, meta: &log::Metadata) -> bool {
        meta.level() <= log::Level::Info
    }

    fn log(&self, record: &log::Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let msg = record.args().to_string();
        if msg.contains("waiting for a client")
            && !self.emitted_listening.swap(true, Ordering::SeqCst)
        {
            emit_json(&format!(
                "{{\"event\":\"listening\",\"name\":\"{}\",\"port\":{},\"deviceId\":\"{}\",\"passwordProtected\":{}}}",
                json_esc(&self.name),
                self.port,
                json_esc(&self.device_id),
                self.password_protected
            ));
        } else if msg.contains("mirror stream connected") {
            emit_json("{\"event\":\"connected\",\"video\":true}");
        } else if record.level() == log::Level::Warn || record.level() == log::Level::Error {
            eprintln!("[airplay-bridge] {msg}");
        }
    }

    fn flush(&self) {}
}

#[derive(Debug)]
struct UdpVideoStream {
    sock: Arc<UdpSocket>,
    target: SocketAddr,
    sent_first: AtomicBool,
}

impl VideoStream for UdpVideoStream {
    fn push(&self, frame: VideoFrame) -> Result<(), RenderError> {
        if !self.sent_first.swap(true, Ordering::Relaxed) {
            emit_json(&format!(
                "{{\"event\":\"video_frame\",\"bytes\":{},\"keyframe\":{}}}",
                frame.data.len(),
                frame.keyframe
            ));
        }
        // Divide em datagramas <= 32 KiB para não exceder o MTU/EMSGSIZE do UDP loopback no Windows.
        const MAX_CHUNK: usize = 32768;
        for chunk in frame.data.chunks(MAX_CHUNK) {
            let _ = self.sock.send_to(chunk, self.target);
        }
        Ok(())
    }

    fn flush(&self) -> Result<(), RenderError> {
        Ok(())
    }

    fn close(&self) -> Result<(), RenderError> {
        emit_json("{\"event\":\"video_close\"}");
        Ok(())
    }
}

#[derive(Debug)]
struct UdpAudioStream {
    sock: Arc<UdpSocket>,
    target: SocketAddr,
    cfg: AudioConfig,
    seq: Mutex<(u16, u32)>,
    pkt_buf: Mutex<Vec<u8>>,
}

impl AudioStream for UdpAudioStream {
    fn push(&self, frame: AudioFrame) -> Result<(), RenderError> {
        if self.cfg.codec != AudioCodec::AacEld || frame.data.is_empty() {
            return Ok(());
        }
        let len = frame.data.len();
        if len > 8191 {
            return Ok(());
        }
        let mut st = self.seq.lock().unwrap_or_else(|e| e.into_inner());
        let seq = st.0;
        let ts = st.1;
        st.0 = seq.wrapping_add(1);
        st.1 = ts.wrapping_add(u32::from(self.cfg.samples_per_frame.max(480)));
        drop(st);

        // Cabeçalho RTP (12 B, PT=96, SSRC=0x43444150) + RFC 3640 AU-header (16 bits = 1 AU de 13 bits).
        let mut pkt = self.pkt_buf.lock().unwrap_or_else(|e| e.into_inner());
        pkt.clear();
        pkt.extend_from_slice(&[
            0x80,
            0xE0, // Marker=1, PT=96
            (seq >> 8) as u8,
            seq as u8,
            (ts >> 24) as u8,
            (ts >> 16) as u8,
            (ts >> 8) as u8,
            ts as u8,
            0x43,
            0x44,
            0x41,
            0x50,
            0x00,
            0x10,
            (len >> 5) as u8,
            ((len & 0x1F) << 3) as u8,
        ]);
        pkt.extend_from_slice(&frame.data);
        let _ = self.sock.send_to(&pkt, self.target);
        Ok(())
    }

    fn flush(&self) -> Result<(), RenderError> {
        Ok(())
    }

    fn close(&self) -> Result<(), RenderError> {
        emit_json("{\"event\":\"audio_close\"}");
        Ok(())
    }
}

struct CastRenderer {
    sock: Arc<UdpSocket>,
    video_target: Option<SocketAddr>,
    audio_target: Option<SocketAddr>,
    volume_pct: AtomicU32,
}

impl std::fmt::Debug for CastRenderer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CastRenderer")
            .field("video_target", &self.video_target)
            .field("audio_target", &self.audio_target)
            .finish()
    }
}

impl Renderer for CastRenderer {
    fn open_video(&self, config: VideoConfig) -> Result<Box<dyn VideoStream>, RenderError> {
        emit_json(&format!(
            "{{\"event\":\"video_open\",\"width\":{},\"height\":{}}}",
            config.width.unwrap_or(1920),
            config.height.unwrap_or(1080)
        ));
        let target = self
            .video_target
            .ok_or_else(|| RenderError::Unavailable("video-udp nao configurado".into()))?;
        Ok(Box::new(UdpVideoStream {
            sock: Arc::clone(&self.sock),
            target,
            sent_first: AtomicBool::new(false),
        }))
    }

    fn open_audio(&self, config: AudioConfig) -> Result<Box<dyn AudioStream>, RenderError> {
        emit_json(&format!(
            "{{\"event\":\"audio_open\",\"codec\":\"{}\",\"rate\":{},\"channels\":{},\"spf\":{}}}",
            config.codec.name(),
            config.sample_rate,
            config.channels,
            config.samples_per_frame
        ));
        let target = self
            .audio_target
            .ok_or_else(|| RenderError::Unavailable("audio-udp nao configurado".into()))?;
        Ok(Box::new(UdpAudioStream {
            sock: Arc::clone(&self.sock),
            target,
            cfg: config,
            seq: Mutex::new((1, 0)),
            pkt_buf: Mutex::new(Vec::with_capacity(2048)),
        }))
    }

    fn set_volume(&self, volume: Volume) -> Result<(), RenderError> {
        self.volume_pct
            .store((volume.fraction() * 100.0).round() as u32, Ordering::Relaxed);
        Ok(())
    }
}

fn derive_seed(device_id: &str, name: &str) -> [u8; 32] {
    let mut seed = [0x42u8; 32];
    let bytes = format!("{device_id}|{name}|castdeck-airplay").into_bytes();
    for (i, b) in bytes.iter().enumerate() {
        seed[i % 32] ^= b.wrapping_add((i as u8).wrapping_mul(31));
    }
    seed
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--check") {
        emit_json("{\"ok\":true,\"version\":\"0.1.0\",\"crate\":\"rust-airplay-0.3.2\",\"mdns\":true,\"fairplay\":true,\"password\":true}");
        return;
    }

    let mut name = String::from("CastDeck AirPlay");
    let mut port: u16 = 7000;
    let mut bind_ip: IpAddr = IpAddr::V4(Ipv4Addr::UNSPECIFIED);
    let mut device_id = String::from("02:CD:41:52:50:01");
    let mut password: Option<String> = None;
    let mut video_udp: Option<SocketAddr> = None;
    let mut audio_udp: Option<SocketAddr> = None;
    let mut advertise = true;

    let mut i = 1;
    while i < args.len() {
        let flag = args[i].as_str();
        let next = args.get(i + 1).map(String::as_str);
        match (flag, next) {
            ("--name", Some(v)) => {
                if !v.trim().is_empty() {
                    name = v.trim().to_string();
                }
                i += 2;
            }
            ("--port", Some(v)) => {
                if let Ok(p) = v.parse::<u16>() {
                    port = p;
                }
                i += 2;
            }
            ("--bind", Some(v)) => {
                if let Ok(ip) = v.parse::<IpAddr>() {
                    bind_ip = ip;
                }
                i += 2;
            }
            ("--device-id", Some(v)) => {
                if !v.trim().is_empty() {
                    device_id = v.trim().to_string();
                }
                i += 2;
            }
            ("--password", Some(v)) => {
                if !v.is_empty() {
                    password = Some(v.to_string());
                }
                i += 2;
            }
            ("--video-udp", Some(v)) => {
                video_udp = v.parse().ok();
                i += 2;
            }
            ("--audio-udp", Some(v)) => {
                audio_udp = v.parse().ok();
                i += 2;
            }
            ("--no-advertise", _) => {
                advertise = false;
                i += 1;
            }
            _ => i += 1,
        }
    }

    let sock = Arc::new(
        UdpSocket::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0))
            .expect("falha ao abrir socket UDP"),
    );

    let logger = Box::leak(Box::new(BridgeLogger {
        name: name.clone(),
        port,
        device_id: device_id.clone(),
        password_protected: password.is_some(),
        emitted_listening: AtomicBool::new(false),
    }));
    let _ = log::set_logger(logger);
    log::set_max_level(log::LevelFilter::Info);

    let renderer = Arc::new(CastRenderer {
        sock,
        video_target: video_udp,
        audio_target: audio_udp,
        volume_pct: AtomicU32::new(100),
    });

    let seed = derive_seed(&device_id, &name);
    let mut cfg = Config::new(name.clone(), seed, renderer);
    cfg.port = port;
    cfg.bind = bind_ip;
    cfg.advertise = advertise;
    cfg.device_id = Some(device_id.clone());
    cfg.pin = PinMode::Disabled;
    cfg.password = password;
    cfg.audio_codec = AudioCodec::AacEld;
    cfg.nohold = true;

    let (stop_tx, stop_rx) = tokio::sync::oneshot::channel::<()>();
    std::thread::spawn(move || {
        let stdin = io::stdin();
        for line in stdin.lock().lines() {
            match line {
                Ok(l) if l.trim().eq_ignore_ascii_case("quit") => break,
                Err(_) => break,
                _ => {}
            }
        }
        let _ = stop_tx.send(());
    });

    let res = rust_airplay::serve(cfg, async move {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = stop_rx => {}
        }
    })
    .await;

    if let Err(e) = res {
        emit_json(&format!("{{\"event\":\"error\",\"message\":\"{}\"}}", json_esc(&e.to_string())));
        std::process::exit(1);
    }
    emit_json("{\"event\":\"stopped\"}");
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// castdeck-ndi (Rust): ponte NDI de alta performance, sem SDK linkado.
// O runtime é carregado dinamicamente; o SDK não é distribuído no repositório.
//
// Fase 0: list/version/receive/send-test. A integração com servidor, MediaMTX
// e UI virá nas próximas fases. O caminho quente evita alocações por quadro:
// buffers de vídeo pré-alocados, envio assíncrono do NDI e áudio planar.

use std::env;
use std::ffi::{c_void, CStr, CString};
use std::io::{BufRead, Read, Write};
use std::os::raw::c_char;
use std::path::PathBuf;
use std::process::ExitCode;
use std::ptr;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

const NDI_FOURCC_BGRA: u32 = u32::from_le_bytes(*b"BGRA");
const NDI_FOURCC_BGRX: u32 = u32::from_le_bytes(*b"BGRX");
const NDI_FOURCC_RGBA: u32 = u32::from_le_bytes(*b"RGBA");
const NDI_FOURCC_RGBX: u32 = u32::from_le_bytes(*b"RGBX");
const NDI_FOURCC_UYVY: u32 = u32::from_le_bytes(*b"UYVY");
const NDI_FOURCC_FLTP: u32 = u32::from_le_bytes(*b"FLTp");
const NDI_FRAME_PROGRESSIVE: i32 = 1;
const NDI_SEND_TIMECODE_SYNTHESIZE: i64 = i64::MAX;
const NDI_RECV_BANDWIDTH_HIGHEST: i32 = 100;
const NDI_RECV_BANDWIDTH_LOWEST: i32 = 0;
const NDI_RECV_COLOR_UYVY_BGRA: i32 = 1;
const NDI_FRAME_VIDEO: i32 = 1;
const NDI_FRAME_AUDIO: i32 = 2;

#[repr(C)]
#[derive(Clone, Copy)]
struct NdiSource {
    p_ndi_name: *const c_char,
    p_url_address: *const c_char,
}

#[repr(C)]
struct NdiFindCreate {
    show_local_sources: u8,
    p_groups: *const c_char,
    p_extra_ips: *const c_char,
}

#[repr(C)]
struct NdiSendCreate {
    p_ndi_name: *const c_char,
    p_groups: *const c_char,
    clock_video: u8,
    clock_audio: u8,
}

#[repr(C)]
struct NdiRecvCreate {
    source_to_connect_to: NdiSource,
    color_format: i32,
    bandwidth: i32,
    allow_video_fields: u8,
    p_ndi_recv_name: *const c_char,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct NdiVideoFrame {
    xres: i32,
    yres: i32,
    fourcc: u32,
    frame_rate_n: i32,
    frame_rate_d: i32,
    picture_aspect_ratio: f32,
    frame_format_type: i32,
    timecode: i64,
    p_data: *mut u8,
    line_stride_in_bytes: i32,
    p_metadata: *const c_char,
    timestamp: i64,
}

#[repr(C)]
struct NdiAudioFrame {
    sample_rate: i32,
    no_channels: i32,
    no_samples: i32,
    timecode: i64,
    fourcc: u32,
    p_data: *mut u8,
    channel_stride_in_bytes: i32,
    p_metadata: *const c_char,
    timestamp: i64,
}

type InitFn = unsafe extern "C" fn() -> u8;
type VersionFn = unsafe extern "C" fn() -> *const c_char;
type FindCreateFn = unsafe extern "C" fn(*const NdiFindCreate) -> *mut c_void;
type FindDestroyFn = unsafe extern "C" fn(*mut c_void);
type FindWaitFn = unsafe extern "C" fn(*mut c_void, u32) -> u8;
type FindGetFn = unsafe extern "C" fn(*mut c_void, *mut u32) -> *const NdiSource;
type RecvCreateFn = unsafe extern "C" fn(*const NdiRecvCreate) -> *mut c_void;
type RecvDestroyFn = unsafe extern "C" fn(*mut c_void);
type RecvCaptureFn = unsafe extern "C" fn(*mut c_void, *mut NdiVideoFrame, *mut NdiAudioFrame, *mut c_void, u32) -> i32;
type RecvFreeVideoFn = unsafe extern "C" fn(*mut c_void, *const NdiVideoFrame);
type RecvFreeAudioFn = unsafe extern "C" fn(*mut c_void, *const NdiAudioFrame);
type SendCreateFn = unsafe extern "C" fn(*const NdiSendCreate) -> *mut c_void;
type SendDestroyFn = unsafe extern "C" fn(*mut c_void);
type SendVideoAsyncFn = unsafe extern "C" fn(*mut c_void, *const NdiVideoFrame);
type SendVideoFn = unsafe extern "C" fn(*mut c_void, *const NdiVideoFrame);
type SendAudioFn = unsafe extern "C" fn(*mut c_void, *const NdiAudioFrame);
type PtzSupportedFn = unsafe extern "C" fn(*mut c_void) -> u8;
type PtzZoomFn = unsafe extern "C" fn(*mut c_void, f32) -> u8;
type PtzZoomSpeedFn = unsafe extern "C" fn(*mut c_void, f32) -> u8;
type PtzPanTiltFn = unsafe extern "C" fn(*mut c_void, f32, f32) -> u8;
type PtzPanTiltSpeedFn = unsafe extern "C" fn(*mut c_void, f32, f32) -> u8;
type PtzPresetFn = unsafe extern "C" fn(*mut c_void, i32) -> u8;
type PtzRecallFn = unsafe extern "C" fn(*mut c_void, i32, f32) -> u8;

struct NdiApi {
    initialize: InitFn,
    version: VersionFn,
    find_create: FindCreateFn,
    find_destroy: FindDestroyFn,
    find_wait: FindWaitFn,
    find_get: FindGetFn,
    recv_create: RecvCreateFn,
    recv_destroy: RecvDestroyFn,
    recv_capture: RecvCaptureFn,
    recv_free_video: RecvFreeVideoFn,
    recv_free_audio: RecvFreeAudioFn,
    ptz_is_supported: Option<PtzSupportedFn>,
    ptz_zoom: Option<PtzZoomFn>,
    ptz_zoom_speed: Option<PtzZoomSpeedFn>,
    ptz_pan_tilt: Option<PtzPanTiltFn>,
    ptz_pan_tilt_speed: Option<PtzPanTiltSpeedFn>,
    ptz_store_preset: Option<PtzPresetFn>,
    ptz_recall_preset: Option<PtzRecallFn>,
    send_create: SendCreateFn,
    send_destroy: SendDestroyFn,
    send_video_async: SendVideoAsyncFn,
    send_video: Option<SendVideoFn>,
    send_audio: SendAudioFn,
    _lib: Library,
}

struct Library(*mut c_void);

impl Drop for Library {
    fn drop(&mut self) {
        unsafe {
            if !self.0.is_null() {
                #[cfg(windows)]
                FreeLibrary(self.0);
                #[cfg(unix)]
                dlclose(self.0);
            }
        }
    }
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryW(name: *const u16) -> *mut c_void;
    fn GetProcAddress(lib: *mut c_void, name: *const c_char) -> *mut c_void;
    fn FreeLibrary(lib: *mut c_void) -> i32;
}

#[cfg(unix)]
#[cfg_attr(target_os = "linux", link(name = "dl"))]
extern "C" {
    fn dlopen(filename: *const c_char, flag: i32) -> *mut c_void;
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    fn dlclose(handle: *mut c_void) -> i32;
}

#[cfg(windows)]
fn wide(path: &std::path::Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn load_library(path: &std::path::Path) -> Option<Library> {
    let w = wide(path);
    let h = unsafe { LoadLibraryW(w.as_ptr()) };
    if h.is_null() { None } else { Some(Library(h)) }
}

#[cfg(unix)]
fn load_library(path: &std::path::Path) -> Option<Library> {
    use std::os::unix::ffi::OsStrExt;
    // RTLD_NOW = 2 na glibc (Linux) e no XNU/dyld (macOS).
    const RTLD_NOW: i32 = 2;
    let c = CString::new(path.as_os_str().as_bytes()).ok()?;
    let h = unsafe { dlopen(c.as_ptr(), RTLD_NOW) };
    if h.is_null() { None } else { Some(Library(h)) }
}

fn exe_dir() -> Option<PathBuf> {
    env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()))
}

#[cfg(windows)]
fn runtime_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(dir) = exe_dir() {
        out.push(dir.join("Processing.NDI.Lib.x64.dll"));
    }
    if let Ok(dir) = env::var("NDI_RUNTIME_DIR") {
        out.push(PathBuf::from(dir).join("Processing.NDI.Lib.x64.dll"));
    }
    out.push(PathBuf::from(
        r"C:\Program Files\NDI\NDI 6 Tools\Runtime\Processing.NDI.Lib.x64.dll",
    ));
    out.push(PathBuf::from(
        r"C:\Program Files\NDI\NDI 6 Tools\Bridge\Processing.NDI.Lib.Advanced.x64.dll",
    ));
    out
}

#[cfg(target_os = "macos")]
fn runtime_candidates() -> Vec<PathBuf> {
    let names = ["libndi.dylib", "libndi.6.dylib", "libndi.5.dylib", "libndi.4.dylib", "libndi_advanced.dylib"];
    let mut out = Vec::new();
    if let Some(dir) = exe_dir() {
        for n in names { out.push(dir.join(n)); }
    }
    if let Ok(dir) = env::var("NDI_RUNTIME_DIR") {
        let p = PathBuf::from(&dir);
        if p.extension().and_then(|e| e.to_str()) == Some("dylib") { out.push(p.clone()); }
        for n in names { out.push(p.join(n)); }
    }
    let dirs = [
        "/Library/NDI SDK for Apple/lib/macOS",
        "/usr/local/lib",
        "/opt/homebrew/lib",
        "/Applications/NDI Video Monitor.app/Contents/Frameworks",
        "/Applications/NDI Virtual Input.app/Contents/Frameworks",
        "/Applications/NDI Tools.app/Contents/Frameworks",
    ];
    for d in dirs {
        let base = PathBuf::from(d);
        for n in names { out.push(base.join(n)); }
    }
    for n in names { out.push(PathBuf::from(n)); }
    out
}

#[cfg(all(unix, not(target_os = "macos")))]
fn runtime_candidates() -> Vec<PathBuf> {
    let names = ["libndi.so.6", "libndi.so.5", "libndi.so"];
    let mut out = Vec::new();
    if let Some(dir) = exe_dir() {
        for n in names { out.push(dir.join(n)); }
    }
    if let Ok(dir) = env::var("NDI_RUNTIME_DIR") {
        let p = PathBuf::from(&dir);
        if p.file_name().and_then(|s| s.to_str()).map(|s| s.starts_with("libndi.so")).unwrap_or(false) {
            out.push(p.clone());
        }
        for n in names { out.push(p.join(n)); }
    }
    let dirs = [
        "/usr/local/lib",
        "/usr/lib",
        "/usr/lib/x86_64-linux-gnu",
        "/usr/lib/aarch64-linux-gnu",
        "/usr/lib64",
    ];
    for d in dirs {
        let base = PathBuf::from(d);
        for n in names { out.push(base.join(n)); }
    }
    for n in names { out.push(PathBuf::from(n)); }
    out
}

unsafe fn symbol<T: Copy>(lib: &Library, name: &str) -> Option<T> {
    let c = CString::new(name).ok()?;
    #[cfg(windows)]
    let p = GetProcAddress(lib.0, c.as_ptr());
    #[cfg(unix)]
    let p = dlsym(lib.0, c.as_ptr());
    if p.is_null() { None } else { Some(std::mem::transmute_copy::<*mut c_void, T>(&p)) }
}

fn load_ndi() -> Result<NdiApi, String> {
    for path in runtime_candidates() {
        if path.components().count() > 1 && !path.is_file() { continue; }
        let Some(lib) = load_library(&path) else { continue };
        unsafe {
            macro_rules! sym {
                ($name:literal) => {
                    match symbol::<_>(&lib, $name) {
                        Some(f) => f,
                        None => continue,
                    }
                };
            }
            let api = NdiApi {
                initialize: sym!("NDIlib_initialize"),
                version: sym!("NDIlib_version"),
                find_create: sym!("NDIlib_find_create_v2"),
                find_destroy: sym!("NDIlib_find_destroy"),
                find_wait: sym!("NDIlib_find_wait_for_sources"),
                find_get: sym!("NDIlib_find_get_current_sources"),
                recv_create: sym!("NDIlib_recv_create_v3"),
                recv_destroy: sym!("NDIlib_recv_destroy"),
                recv_capture: sym!("NDIlib_recv_capture_v3"),
                recv_free_video: sym!("NDIlib_recv_free_video_v2"),
                recv_free_audio: sym!("NDIlib_recv_free_audio_v3"),
                ptz_is_supported: symbol(&lib, "NDIlib_recv_ptz_is_supported"),
                ptz_zoom: symbol(&lib, "NDIlib_recv_ptz_zoom"),
                ptz_zoom_speed: symbol(&lib, "NDIlib_recv_ptz_zoom_speed"),
                ptz_pan_tilt: symbol(&lib, "NDIlib_recv_ptz_pan_tilt"),
                ptz_pan_tilt_speed: symbol(&lib, "NDIlib_recv_ptz_pan_tilt_speed"),
                ptz_store_preset: symbol(&lib, "NDIlib_recv_ptz_store_preset"),
                ptz_recall_preset: symbol(&lib, "NDIlib_recv_ptz_recall_preset"),
                send_create: sym!("NDIlib_send_create"),
                send_destroy: sym!("NDIlib_send_destroy"),
                send_video_async: sym!("NDIlib_send_send_video_async_v2"),
                send_video: symbol(&lib, "NDIlib_send_send_video_v2"),
                send_audio: sym!("NDIlib_send_send_audio_v3"),
                _lib: lib,
            };
            if (api.initialize)() == 0 {
                return Err(format!("NDI Runtime encontrado em {}, mas initialize() falhou", path.display()));
            }
            return Ok(api);
        }
    }
    #[cfg(windows)]
    let msg = "NDI Runtime não encontrado. Instale o NDI Runtime 6.3+ (https://ndi.video/tools/) ou coloque Processing.NDI.Lib.x64.dll na pasta do castdeck-ndi.";
    #[cfg(target_os = "macos")]
    let msg = "NDI Runtime não encontrado. Instale o NDI Tools / NDI Runtime para macOS (libndi.dylib em /usr/local/lib ou /Library/NDI SDK for Apple/lib/macOS, ou defina NDI_RUNTIME_DIR).";
    #[cfg(all(unix, not(target_os = "macos")))]
    let msg = "NDI Runtime não encontrado. Instale o NDI SDK/Runtime para Linux (libndi.so.6 em /usr/local/lib ou defina NDI_RUNTIME_DIR).";
    Err(msg.into())
}

fn json(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

unsafe fn cstr(p: *const c_char) -> String {
    if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
}

unsafe fn list_sources(api: &NdiApi) -> Result<Vec<(String, String)>, String> {
    let fc = NdiFindCreate { show_local_sources: 1, p_groups: ptr::null(), p_extra_ips: ptr::null() };
    let finder = (api.find_create)(&fc);
    if finder.is_null() { return Err("Finder NDI indisponível".into()); }
    (api.find_wait)(finder, 1000);
    let mut n = 0u32;
    let p = (api.find_get)(finder, &mut n);
    let mut out = Vec::with_capacity(n as usize);
    if !p.is_null() {
        for i in 0..n as usize {
            let s = &*p.add(i);
            out.push((cstr(s.p_ndi_name), cstr(s.p_url_address)));
        }
    }
    (api.find_destroy)(finder);
    Ok(out)
}

unsafe fn receive(api: &NdiApi, name: &str, seconds: u32) -> Result<(), String> {
    let sources = list_sources(api)?;
    let (found_name, found_url) = sources
        .into_iter()
        .find(|(n, _)| n == name)
        .ok_or_else(|| format!("Fonte NDI não encontrada: {name}"))?;
    let cname = CString::new(found_name).map_err(|_| "Nome NDI inválido".to_string())?;
    let curl = CString::new(found_url).map_err(|_| "URL NDI inválida".to_string())?;
    let source = NdiSource { p_ndi_name: cname.as_ptr(), p_url_address: curl.as_ptr() };
    let rc = NdiRecvCreate {
        source_to_connect_to: source,
        color_format: NDI_RECV_COLOR_UYVY_BGRA,
        bandwidth: NDI_RECV_BANDWIDTH_HIGHEST,
        allow_video_fields: 0,
        p_ndi_recv_name: b"CastDeck NDI Bridge\0".as_ptr() as *const c_char,
    };
    let recv = (api.recv_create)(&rc);
    if recv.is_null() { return Err("Não foi possível criar o receiver NDI".into()); }
    let until = Instant::now() + Duration::from_secs(seconds.max(1) as u64);
    let mut video = 0u64;
    let mut audio = 0u64;
    while Instant::now() < until {
        let mut vf = std::mem::zeroed::<NdiVideoFrame>();
        let mut af = std::mem::zeroed::<NdiAudioFrame>();
        let t = (api.recv_capture)(recv, &mut vf, &mut af, ptr::null_mut(), 500);
        if t == NDI_FRAME_VIDEO {
            video += 1;
            if video == 1 {
                println!("{{\"video\":true,\"width\":{},\"height\":{},\"fourcc\":{},\"fps\":\"{}/{}\"}}", vf.xres, vf.yres, vf.fourcc, vf.frame_rate_n, vf.frame_rate_d);
            }
            (api.recv_free_video)(recv, &vf);
        } else if t == NDI_FRAME_AUDIO {
            audio += 1;
            (api.recv_free_audio)(recv, &af);
        }
    }
    (api.recv_destroy)(recv);
    println!("{{\"ok\":true,\"video_frames\":{},\"audio_frames\":{}}}", video, audio);
    Ok(())
}

unsafe fn send_test(api: &NdiApi, name: &str, seconds: u32) -> Result<(), String> {
    let cname = CString::new(name).map_err(|_| "Nome NDI inválido".to_string())?;
    let sc = NdiSendCreate { p_ndi_name: cname.as_ptr(), p_groups: ptr::null(), clock_video: 0, clock_audio: 0 };
    let send = (api.send_create)(&sc);
    if send.is_null() { return Err("Não foi possível criar o sender NDI".into()); }

    const W: usize = 1280;
    const H: usize = 720;
    const SAMPLES: usize = 1600;
    let mut video_bufs = [vec![0u8; W * H * 4], vec![0u8; W * H * 4]];
    let mut audio = vec![0f32; 2 * SAMPLES];
    let mut video = [NdiVideoFrame {
        xres: W as i32, yres: H as i32, fourcc: NDI_FOURCC_BGRA,
        frame_rate_n: 30000, frame_rate_d: 1001, picture_aspect_ratio: 16.0 / 9.0,
        frame_format_type: NDI_FRAME_PROGRESSIVE, timecode: NDI_SEND_TIMECODE_SYNTHESIZE,
        p_data: ptr::null_mut(), line_stride_in_bytes: (W * 4) as i32,
        p_metadata: ptr::null(), timestamp: 0,
    }; 2];
    let mut audio_frame = NdiAudioFrame {
        sample_rate: 48000, no_channels: 2, no_samples: SAMPLES as i32,
        timecode: NDI_SEND_TIMECODE_SYNTHESIZE, fourcc: NDI_FOURCC_FLTP,
        p_data: ptr::null_mut(), channel_stride_in_bytes: (SAMPLES * 4) as i32,
        p_metadata: ptr::null(), timestamp: 0,
    };

    println!("READY {}", name);
    let until = Instant::now() + Duration::from_secs(seconds.max(1) as u64);
    let start = Instant::now();
    let mut frame = 0u64;
    while Instant::now() < until {
        let b = &mut video_bufs[(frame as usize) & 1];
        // Padrão de teste BGRA, sem alocação por quadro.
        for y in 0..H {
            let gy = (y * 255 / (H - 1)) as u8;
            for x in 0..W {
                let i = (y * W + x) * 4;
                b[i] = ((frame as usize * 3 + x / 8 + y / 8) & 0xff) as u8;
                b[i + 1] = gy;
                b[i + 2] = (x * 255 / (W - 1)) as u8;
                b[i + 3] = 255;
            }
        }
        video[(frame as usize) & 1].p_data = b.as_mut_ptr();
        (api.send_video_async)(send, &video[(frame as usize) & 1]);

        let t0 = frame as f64 / 30.0;
        for i in 0..SAMPLES {
            let s = (0.06 * (2.0 * std::f64::consts::PI * 440.0 * (t0 + i as f64 / 48000.0)).sin()) as f32;
            audio[i] = s;
            audio[SAMPLES + i] = s;
        }
        audio_frame.p_data = audio.as_mut_ptr() as *mut u8;
        (api.send_audio)(send, &audio_frame);

        frame += 1;
        let target = start + Duration::from_secs_f64(frame as f64 / 30.0);
        let now = Instant::now();
        if target > now {
            thread::sleep(target - now);
        }
    }
    (api.send_destroy)(send);
    println!("{{\"ok\":true,\"frames\":{}}}", frame);
    Ok(())
}

fn clamp_u8(v: i32) -> u8 { v.clamp(0, 255) as u8 }

// BGRA/BGRX/RGBA/RGBX -> UYVY (BT.601 limitado). Reduz o pipe pela metade,
// que é o que impede o áudio de picotar em fontes BGRA.
fn bgra_to_uyvy(src: &[u8], stride: usize, w: usize, h: usize, rgba: bool, bottom_up: bool, out: &mut Vec<u8>) {
    let out_row = w * 2;
    out.resize(out_row * h, 0);
    let ch = |row: &[u8], x: usize| -> (i32, i32, i32) {
        let i = x * 4;
        if rgba {
            (row[i] as i32, row[i + 1] as i32, row[i + 2] as i32)
        } else {
            (row[i + 2] as i32, row[i + 1] as i32, row[i] as i32)
        }
    };
    let yuv = |r: i32, g: i32, b: i32| -> (i32, i32, i32) {
        let y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
        let u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
        let v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
        (y, u, v)
    };
    for y in 0..h {
        let sy = if bottom_up { h - 1 - y } else { y };
        let row = &src[sy * stride..sy * stride + stride];
        let mut o = y * out_row;
        let mut x = 0;
        while x < w {
            let (r0, g0, b0) = ch(row, x);
            let (r1, g1, b1) = if x + 1 < w { ch(row, x + 1) } else { (r0, g0, b0) };
            let (y0, u0, v0) = yuv(r0, g0, b0);
            let (y1, u1, v1) = yuv(r1, g1, b1);
            let u = (u0 + u1) / 2;
            let v = (v0 + v1) / 2;
            out[o] = clamp_u8(u);
            out[o + 1] = clamp_u8(y0);
            out[o + 2] = clamp_u8(v);
            out[o + 3] = clamp_u8(y1);
            o += 4;
            x += 2;
        }
    }
}

unsafe fn extract(api: &NdiApi, name: &str, url: Option<&str>, max_fps: u32) -> Result<(), String> {
    // Com a URL que a descoberta já entregou, o servidor evita um finder de ~1 s no caminho crítico.
    let cname = CString::new(name).map_err(|_| "Nome NDI inválido")?;
    let curl = if let Some(u) = url {
        CString::new(u).map_err(|_| "URL NDI inválida")?
    } else {
        let source = list_sources(api)?
            .into_iter()
            .find(|(n, _)| n == name)
            .ok_or_else(|| format!("Fonte NDI não encontrada: {name}"))?;
        CString::new(source.1).map_err(|_| "URL NDI inválida")?
    };
    let rc = NdiRecvCreate {
        source_to_connect_to: NdiSource { p_ndi_name: cname.as_ptr(), p_url_address: curl.as_ptr() },
        color_format: NDI_RECV_COLOR_UYVY_BGRA,
        bandwidth: NDI_RECV_BANDWIDTH_HIGHEST,
        allow_video_fields: 0,
        p_ndi_recv_name: b"CastDeck NDI Extract\0".as_ptr() as *const c_char,
    };
    let recv = (api.recv_create)(&rc);
    if recv.is_null() { return Err("Não foi possível criar o receiver NDI".into()); }
    // Vídeo vai por stdout em uma thread própria. Áudio vai por stderr, em fluxo
    // separado: o vídeo pode dar backpressure sem travar/engasgar o áudio.
    let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(4);
    let writer = thread::spawn(move || {
        let mut out = std::io::stdout().lock();
        for rec in rx {
            if out.write_all(&rec).is_err() { break; }
        }
        let _ = out.flush();
    });
    let mut audio_out = std::io::stderr().lock();
    let mut meta_sent = false;
    let mut last_meta: Option<(i32, i32, i32, i32, u32)> = None;
    let mut last_video_sent: Option<Instant> = None;
    let min_interval = if max_fps > 0 { Duration::from_secs_f64(1.0 / max_fps as f64) } else { Duration::ZERO };
    let first_frame_deadline = Instant::now() + Duration::from_secs(8);
    loop {
        let mut vf = std::mem::zeroed::<NdiVideoFrame>();
        let mut af = std::mem::zeroed::<NdiAudioFrame>();
        let t = (api.recv_capture)(recv, &mut vf, &mut af, ptr::null_mut(), 500);
        if t == 0 && !meta_sent && Instant::now() > first_frame_deadline {
            (api.recv_destroy)(recv);
            return Err("NDI não entregou vídeo em 8 s (fonte offline, URL antiga ou codec não suportado)".into());
        }
        if t == NDI_FRAME_VIDEO {
            // Fontes BGRA/BGRX/RGBA/RGBX são convertidas para UYVY ainda no bridge:
            // metade do pipe e menos conversão no FFmpeg (evita o áudio picotar).
            let convert = matches!(vf.fourcc, NDI_FOURCC_BGRA | NDI_FOURCC_BGRX | NDI_FOURCC_RGBA | NDI_FOURCC_RGBX);
            let out_fourcc = if convert { NDI_FOURCC_UYVY } else { vf.fourcc };
            let cur = (vf.xres, vf.yres, vf.frame_rate_n, vf.frame_rate_d, out_fourcc);
            if !meta_sent {
                let text = format!("META {} {} {} {} {}\n", vf.xres, vf.yres, vf.frame_rate_n, vf.frame_rate_d, out_fourcc);
                if tx.send(text.into_bytes()).is_err() { break; }
                meta_sent = true;
                last_meta = Some(cur);
            } else if last_meta != Some(cur) {
                // Resolução/FourCC mudou (comum em NDI Webcam/Test Patterns redimensionado).
                // Envia um registro M para o servidor reiniciar o FFmpeg com o novo formato.
                let text = format!("{} {} {} {} {}\n", vf.xres, vf.yres, vf.frame_rate_n, vf.frame_rate_d, out_fourcc);
                let mut mrec = Vec::with_capacity(5 + text.len());
                mrec.extend_from_slice(&[b'M', 0, 0, 0, 0]);
                mrec[1..5].copy_from_slice(&(text.len() as u32).to_le_bytes());
                mrec.extend_from_slice(text.as_bytes());
                if tx.send(mrec).is_err() { break; }
                last_meta = Some(cur);
            }
            // Decimação para o FPS pedido: fontes 50/60 fps não precisam atravessar o
            // pipe em 60 fps quando o preview do navegador roda a 30 — isso economiza CPU.
            if max_fps > 0 {
                let now = Instant::now();
                let due = last_video_sent.map_or(true, |t| now.duration_since(t) >= min_interval);
                if !due {
                    (api.recv_free_video)(recv, &vf);
                    continue;
                }
                last_video_sent = Some(now);
            }
            let src_bpp = if convert { 4 } else if vf.fourcc == NDI_FOURCC_UYVY { 2 } else { 4 };
            let src_row = vf.xres as usize * src_bpp;
            // Alguns senders devolvem line_stride 0 (usar a largura) ou stride negativo
            // (imagem bottom-up). Sem esse ajuste o stream desalinha e a imagem quebra.
            let raw_stride = vf.line_stride_in_bytes;
            let stride = if raw_stride == 0 { src_row } else { (raw_stride.unsigned_abs() as usize).max(src_row) };
            let data = std::slice::from_raw_parts(vf.p_data, stride * vf.yres as usize);
            let mut head = [0u8; 5];
            head[0] = b'V';
            if convert {
                let w = vf.xres as usize;
                let h = vf.yres as usize;
                let mut uyvy = Vec::new();
                bgra_to_uyvy(data, stride, w, h, matches!(vf.fourcc, NDI_FOURCC_RGBA | NDI_FOURCC_RGBX), raw_stride < 0, &mut uyvy);
                head[1..].copy_from_slice(&(uyvy.len() as u32).to_le_bytes());
                let mut rec = Vec::with_capacity(5 + uyvy.len());
                rec.extend_from_slice(&head);
                rec.extend_from_slice(&uyvy);
                let _ = tx.try_send(rec);
            } else {
                head[1..].copy_from_slice(&((src_row * vf.yres as usize) as u32).to_le_bytes());
                let mut rec = Vec::with_capacity(5 + src_row * vf.yres as usize);
                rec.extend_from_slice(&head);
                if stride == src_row && raw_stride >= 0 {
                    rec.extend_from_slice(data);
                } else {
                    for y in 0..vf.yres as usize {
                        let src = if raw_stride < 0 { vf.yres as usize - 1 - y } else { y };
                        rec.extend_from_slice(&data[src * stride..src * stride + src_row]);
                    }
                }
                let _ = tx.try_send(rec);
            }
            (api.recv_free_video)(recv, &vf);
        } else if t == NDI_FRAME_AUDIO {
            if !meta_sent {
                (api.recv_free_audio)(recv, &af);
                continue;
            }
            let ch = af.no_channels.max(1) as usize;
            let n = af.no_samples.max(0) as usize;
            let stride = af.channel_stride_in_bytes.max(0) as usize;
            if n > 0 && !af.p_data.is_null() {
                let mut inter = vec![0f32; n * 2];
                if stride >= n * 4 {
                    // NDI planar (FLTp): uma stride por canal.
                    for c in 0..ch.min(2) {
                        let plane = std::slice::from_raw_parts(af.p_data.add(c * stride) as *const f32, n);
                        for i in 0..n { inter[i * 2 + c] = plane[i]; }
                    }
                } else {
                    // Alguns senders entregam áudio intercalado (channel_stride_in_bytes = 0).
                    let data = std::slice::from_raw_parts(af.p_data as *const f32, n * ch);
                    for i in 0..n {
                        inter[i * 2] = data[i * ch];
                        inter[i * 2 + 1] = if ch > 1 { data[i * ch + 1] } else { data[i * ch] };
                    }
                }
                if ch == 1 { for i in 0..n { inter[i * 2 + 1] = inter[i * 2]; } }
                let bytes = std::slice::from_raw_parts(inter.as_ptr() as *const u8, inter.len() * 4);
                if audio_out.write_all(bytes).is_err() { break; }
                let _ = audio_out.flush();
            }
            (api.recv_free_audio)(recv, &af);
        }
    }
    drop(tx);
    let _ = writer.join();
    (api.recv_destroy)(recv);
    Ok(())
}


unsafe fn send_raw(api: &NdiApi, name: &str, width: u32, height: u32, fps: u32) -> Result<(), String> {
    let cname = CString::new(name).map_err(|_| "Nome NDI inválido".to_string())?;
    // clock_video=false: o FFmpeg já entrega a 30 fps; o relógio do NDI só adicionaria buffer.
    let sc = NdiSendCreate { p_ndi_name: cname.as_ptr(), p_groups: ptr::null(), clock_video: 1, clock_audio: 0 };
    let send = (api.send_create)(&sc);
    if send.is_null() { return Err("Não foi possível criar o sender NDI".into()); }
    let frame_bytes = width as usize * height as usize * 2;
    let mut bufs = [vec![0u8; frame_bytes], vec![0u8; frame_bytes], vec![0u8; frame_bytes], vec![0u8; frame_bytes]];
    let mut video = [NdiVideoFrame {
        xres: width as i32, yres: height as i32, fourcc: NDI_FOURCC_UYVY,
        frame_rate_n: fps as i32, frame_rate_d: 1, picture_aspect_ratio: 16.0 / 9.0,
        frame_format_type: NDI_FRAME_PROGRESSIVE, timecode: NDI_SEND_TIMECODE_SYNTHESIZE,
        p_data: ptr::null_mut(), line_stride_in_bytes: width as i32 * 2,
        p_metadata: ptr::null(), timestamp: 0,
    }; 4];
    let mut audio_acc: Vec<f32> = Vec::with_capacity(8192);
    let mut planar: Vec<f32> = vec![0.0; 2 * 1600];
    let mut stdin = std::io::stdin().lock();
    let mut header = [0u8; 5];
    let mut frame = 0u64;
    // Carimbo de 100 ns por quadro: com clock_video=0 o NDI usa este relógio, o que
    // estabiliza o fps/sync no Studio Monitor (antes cada quadro levava timestamp 0).
    let mut frame_ts: i64 = 0;
    let ts_step: i64 = (10_000_000i64 / (fps.max(1) as i64)).max(1);
    println!("NDI_READY {name} {width}x{height}@{fps}");
    let _ = std::io::stdout().flush();
    loop {
        if stdin.read_exact(&mut header).is_err() { break; }
        let len = u32::from_le_bytes([header[1], header[2], header[3], header[4]]) as usize;
        if len == 0 || len > 64 * 1024 * 1024 { return Err("frame inválido".into()); }
        if header[0] == b'V' {
            if len != frame_bytes { return Err(format!("vídeo {len} != {frame_bytes}")); }
            let b = &mut bufs[(frame as usize) & 3];
            stdin.read_exact(b).map_err(|e| format!("vídeo: {e}"))?;
            video[(frame as usize) & 3].p_data = b.as_mut_ptr();
            video[(frame as usize) & 3].timestamp = frame_ts;
            frame_ts += ts_step;
            // Async evita bloquear o loop no envio de 720p60/1080p60; os 4 buffers
            // mantêm a vida útil até o SDK consumir.
            (api.send_video_async)(send, &video[(frame as usize) & 3]);
            frame += 1;
        } else if header[0] == b'A' {
            let mut raw = vec![0u8; len];
            stdin.read_exact(&mut raw).map_err(|e| format!("áudio: {e}"))?;
            audio_acc.extend(raw.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])));
            while audio_acc.len() >= 3200 {
                for i in 0..1600 {
                    planar[i] = audio_acc[i * 2];
                    planar[1600 + i] = audio_acc[i * 2 + 1];
                }
                audio_acc.drain(..3200);
                let af = NdiAudioFrame {
                    sample_rate: 48000, no_channels: 2, no_samples: 1600,
                    timecode: NDI_SEND_TIMECODE_SYNTHESIZE, fourcc: NDI_FOURCC_FLTP,
                    p_data: planar.as_mut_ptr() as *mut u8,
                    channel_stride_in_bytes: 1600 * 4,
                    p_metadata: ptr::null(), timestamp: 0,
                };
                (api.send_audio)(send, &af);
            }
        } else {
            return Err("tipo de frame desconhecido".into());
        }
    }
    (api.send_destroy)(send);
    println!("{{\"ok\":true,\"video_frames\":{}}}", frame);
    Ok(())
}



// NDI PTZ: receiver dedicado, sem tocar no pipe de mÃ­dia do extract.
// Entrada por stdin (uma linha por comando) e saÃ­da JSON por stdout.
unsafe fn ptz(api: &NdiApi, name: &str, url: Option<&str>) -> Result<(), String> {
    let (Some(is_supported), Some(zoom), Some(zoom_speed), Some(pan_tilt), Some(pan_tilt_speed), Some(store_preset), Some(recall_preset)) = (
        api.ptz_is_supported, api.ptz_zoom, api.ptz_zoom_speed, api.ptz_pan_tilt,
        api.ptz_pan_tilt_speed, api.ptz_store_preset, api.ptz_recall_preset,
    ) else {
        return Err("NDI Runtime sem API PTZ (atualize o NDI Runtime 6.3+).".into());
    };
    let cname = CString::new(name).map_err(|_| "Nome NDI invÃ¡lido")?;
    let curl = if let Some(u) = url {
        CString::new(u).map_err(|_| "URL NDI invÃ¡lida")?
    } else {
        let source = list_sources(api)?
            .into_iter()
            .find(|(n, _)| n == name)
            .ok_or_else(|| format!("Fonte NDI nÃ£o encontrada: {name}"))?;
        CString::new(source.1).map_err(|_| "URL NDI invÃ¡lida")?
    };
    let rc = NdiRecvCreate {
        source_to_connect_to: NdiSource { p_ndi_name: cname.as_ptr(), p_url_address: curl.as_ptr() },
        color_format: NDI_RECV_COLOR_UYVY_BGRA,
        bandwidth: NDI_RECV_BANDWIDTH_LOWEST,
        allow_video_fields: 0,
        p_ndi_recv_name: b"CastDeck NDI PTZ\0".as_ptr() as *const c_char,
    };
    let recv = (api.recv_create)(&rc);
    if recv.is_null() { return Err("NÃ£o foi possÃ­vel criar o receiver PTZ NDI".into()); }

    let (tx, rx) = mpsc::channel::<String>();
    thread::spawn(move || {
        let stdin = std::io::stdin();
        for line in stdin.lock().lines().map_while(Result::ok) {
            if tx.send(line).is_err() { break; }
        }
    });

    let mut last_support: Option<bool> = None;
    let mut last_poll = Instant::now();
    let mut stdout = std::io::stdout().lock();
    loop {
        while let Ok(line) = rx.try_recv() {
            let line = line.trim();
            if line.is_empty() { continue; }
            let mut parts = line.split_whitespace();
            let cmd = parts.next().unwrap_or("");
            let supported = is_supported(recv) != 0;
            let mut ok = supported;
            let mut err = if supported { "" } else { "fonte sem suporte PTZ" };
            match cmd {
                "ping" => { ok = true; err = ""; }
                "stop" => {
                    if supported {
                        pan_tilt_speed(recv, 0.0, 0.0);
                        zoom_speed(recv, 0.0);
                    }
                }
                "pan_tilt" => {
                    let p = parts.next().and_then(|v| v.parse::<f32>().ok());
                    let t = parts.next().and_then(|v| v.parse::<f32>().ok());
                    if supported {
                        if let (Some(p), Some(t)) = (p, t) { ok = pan_tilt(recv, p.clamp(-1.0, 1.0), t.clamp(-1.0, 1.0)) != 0; } else { ok = false; err = "parÃ¢metros"; }
                    }
                }
                "zoom" => {
                    let z = parts.next().and_then(|v| v.parse::<f32>().ok());
                    if supported {
                        if let Some(z) = z { ok = zoom(recv, z.clamp(0.0, 1.0)) != 0; } else { ok = false; err = "parÃ¢metros"; }
                    }
                }
                "pan_tilt_speed" => {
                    let p = parts.next().and_then(|v| v.parse::<f32>().ok());
                    let t = parts.next().and_then(|v| v.parse::<f32>().ok());
                    if supported {
                        if let (Some(p), Some(t)) = (p, t) { ok = pan_tilt_speed(recv, p.clamp(-1.0, 1.0), t.clamp(-1.0, 1.0)) != 0; } else { ok = false; err = "parÃ¢metros"; }
                    }
                }
                "zoom_speed" => {
                    let z = parts.next().and_then(|v| v.parse::<f32>().ok());
                    if supported {
                        if let Some(z) = z { ok = zoom_speed(recv, z.clamp(-1.0, 1.0)) != 0; } else { ok = false; err = "parÃ¢metros"; }
                    }
                }
                "preset_store" => {
                    let n = parts.next().and_then(|v| v.parse::<i32>().ok());
                    if supported {
                        if let Some(n) = n { ok = store_preset(recv, n.clamp(0, 99)) != 0; } else { ok = false; err = "parÃ¢metros"; }
                    }
                }
                "preset_recall" => {
                    let n = parts.next().and_then(|v| v.parse::<i32>().ok());
                    let sp = parts.next().and_then(|v| v.parse::<f32>().ok()).unwrap_or(0.4);
                    if supported {
                        if let Some(n) = n { ok = recall_preset(recv, n.clamp(0, 99), sp.clamp(0.0, 1.0)) != 0; } else { ok = false; err = "parÃ¢metros"; }
                    }
                }
                _ => { ok = false; err = "comando desconhecido"; }
            }
            let _ = write!(stdout, "{{\"type\":\"ack\",\"cmd\":\"{}\",\"ok\":{},\"supported\":{},\"error\":\"{}\"}}\n", cmd, ok, supported, err);
            let _ = stdout.flush();
        }

        let mut vf = std::mem::zeroed::<NdiVideoFrame>();
        let mut af = std::mem::zeroed::<NdiAudioFrame>();
        let t = (api.recv_capture)(recv, &mut vf, &mut af, ptr::null_mut(), 100);
        if t == NDI_FRAME_VIDEO { (api.recv_free_video)(recv, &vf); }
        else if t == NDI_FRAME_AUDIO { (api.recv_free_audio)(recv, &af); }
        else if t == 3 { /* status_change */ }

        if last_poll.elapsed() >= Duration::from_millis(500) {
            last_poll = Instant::now();
            let now = is_supported(recv) != 0;
            if last_support != Some(now) {
                last_support = Some(now);
                let _ = write!(stdout, "{{\"type\":\"ptz\",\"supported\":{}}}\n", now);
                let _ = stdout.flush();
            }
        }
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    let cmd = args.get(1).map(String::as_str).unwrap_or("version");
    let api = match load_ndi() {
        Ok(a) => a,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };
    let result = unsafe {
        match cmd {
            "version" => {
                let p = (api.version)();
                let v = if p.is_null() { "unknown".to_string() } else { CStr::from_ptr(p).to_string_lossy().into_owned() };
                println!("{{\"ndi\":\"{}\"}}", json(&v));
                Ok(())
            }
            "list" => match list_sources(&api) {
                Ok(v) => {
                    let body = v.iter().map(|(n, u)| format!("{{\"name\":\"{}\",\"url\":\"{}\"}}", json(n), json(u))).collect::<Vec<_>>().join(",");
                    println!("{{\"sources\":[{body}]}}");
                    Ok(())
                }
                Err(e) => Err(e),
            },
            "receive" => {
                let name = match args.get(2) { Some(n) => n, None => { eprintln!("Uso: castdeck-ndi receive \"NOME\" [segundos]"); return ExitCode::from(1); } };
                let secs = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(5);
                receive(&api, name, secs)
            }
            "send-test" => {
                let name = match args.get(2) { Some(n) => n, None => { eprintln!("Uso: castdeck-ndi send-test \"NOME\" [segundos]"); return ExitCode::from(1); } };
                let secs = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(10);
                send_test(&api, name, secs)
            }
            "send-raw" => {
                let name = match args.get(2) { Some(n) => n, None => { eprintln!("Uso: castdeck-ndi send-raw \"NOME\" LARGURA ALTURA FPS"); return ExitCode::from(1); } };
                let width = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1280u32);
                let height = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(720u32);
                let fps = args.get(5).and_then(|s| s.parse().ok()).unwrap_or(30u32);
                send_raw(&api, name, width, height, fps)
            }
            "ptz" => {
                let name = match args.get(2) { Some(n) => n, None => { eprintln!("Uso: castdeck-ndi ptz \"NOME\" [URL]"); return ExitCode::from(1); } };
                ptz(&api, name, args.get(3).map(String::as_str))
            }
            "extract" => {
                let name = match args.get(2) { Some(n) => n, None => { eprintln!("Uso: castdeck-ndi extract \"NOME\" [URL] [FPS]"); return ExitCode::from(1); } };
                let fps = args.get(4).and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
                extract(&api, name, args.get(3).map(String::as_str), fps)
            }
            _ => Err("Comando desconhecido. Use version, list, receive, send-test, send-raw, extract ou ptz.".into()),
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::from(1)
        }
    }
}

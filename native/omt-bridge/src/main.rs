// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// castdeck-omt (Rust): bridge nativo OMT (Open Media Transport) do CastDeck.
// Carrega libvmx + libomt dinamicamente em runtime, sem dependência de NDI ou limite de tempo.

use std::env;
use std::ffi::{c_void, CStr, CString};
use std::io::{ErrorKind, Write};
use std::os::raw::c_char;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::ptr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, TrySendError};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

const OMT_FRAME_VIDEO: i32 = 2;
const OMT_FRAME_AUDIO: i32 = 4;

const OMT_CODEC_FPA1: i32 = 0x3141_5046u32 as i32; // 'FPA1'
const OMT_CODEC_UYVY: i32 = 0x5956_5955u32 as i32; // 'UYVY'
const OMT_CODEC_UYVA: i32 = 0x4156_5955u32 as i32; // 'UYVA'
const OMT_CODEC_BGRA: i32 = 0x4152_4742u32 as i32; // 'BGRA'

const OMT_QUALITY_LOW: i32 = 1;
const OMT_COLOR_BT709: i32 = 709;
const OMT_PREFERRED_UYVY: i32 = 0;
const OMT_RECEIVE_NONE: i32 = 0;

#[repr(C)]
struct OmtMediaFrame {
    frame_type: i32,
    timestamp: i64,
    codec: i32,
    width: i32,
    height: i32,
    stride: i32,
    flags: i32,
    frame_rate_n: i32,
    frame_rate_d: i32,
    aspect_ratio: f32,
    color_space: i32,
    sample_rate: i32,
    channels: i32,
    samples_per_channel: i32,
    data: *mut u8,
    data_length: i32,
    compressed_data: *mut u8,
    compressed_length: i32,
    frame_metadata: *mut u8,
    frame_metadata_length: i32,
}

const _: () = assert!(std::mem::size_of::<OmtMediaFrame>() == 112);

#[repr(C)]
struct OmtSenderInfo {
    product_name: [u8; 1024],
    manufacturer: [u8; 1024],
    version: [u8; 1024],
    reserved1: [u8; 1024],
    reserved2: [u8; 1024],
    reserved3: [u8; 1024],
}

type DiscoveryGetAddressesFn = unsafe extern "C" fn(*mut i32) -> *const *const c_char;
type ReceiveCreateFn = unsafe extern "C" fn(*const c_char, i32, i32, i32) -> *mut c_void;
type ReceiveDestroyFn = unsafe extern "C" fn(*mut c_void);
type ReceiveFn = unsafe extern "C" fn(*mut c_void, i32, i32) -> *const OmtMediaFrame;
type SendCreateFn = unsafe extern "C" fn(*const c_char, i32) -> *mut c_void;
type SendSetInfoFn = unsafe extern "C" fn(*mut c_void, *const OmtSenderInfo);
type SendDestroyFn = unsafe extern "C" fn(*mut c_void);
type SendFn = unsafe extern "C" fn(*mut c_void, *mut OmtMediaFrame) -> i32;
type SetLoggingFilenameFn = unsafe extern "C" fn(*const c_char);
type ShutdownFn = unsafe extern "C" fn();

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

struct OmtApi {
    discovery_getaddresses: DiscoveryGetAddressesFn,
    receive_create: ReceiveCreateFn,
    receive_destroy: ReceiveDestroyFn,
    receive: ReceiveFn,
    send_create: SendCreateFn,
    send_setsenderinformation: Option<SendSetInfoFn>,
    send_destroy: SendDestroyFn,
    send: SendFn,
    shutdown: Option<ShutdownFn>,
    runtime_path: PathBuf,
    // Drop libomt antes de libvmx para não descarregar P/Invoke em uso.
    _lib_omt: Library,
    _lib_vmx: Option<Library>,
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryW(name: *const u16) -> *mut c_void;
    fn GetProcAddress(lib: *mut c_void, name: *const c_char) -> *mut c_void;
    fn FreeLibrary(lib: *mut c_void) -> i32;
    fn SetDllDirectoryW(path: *const u16) -> i32;
}

#[cfg(unix)]
#[cfg_attr(target_os = "linux", link(name = "dl"))]
extern "C" {
    fn dlopen(filename: *const c_char, flag: i32) -> *mut c_void;
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    fn dlclose(handle: *mut c_void) -> i32;
}

#[cfg(windows)]
fn wide(path: &Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn load_library(path: &Path) -> Option<Library> {
    let w = wide(path);
    let h = unsafe { LoadLibraryW(w.as_ptr()) };
    if h.is_null() { None } else { Some(Library(h)) }
}

#[cfg(unix)]
fn load_library(path: &Path) -> Option<Library> {
    use std::os::unix::ffi::OsStrExt;
    const RTLD_NOW: i32 = 2;
    let c = CString::new(path.as_os_str().as_bytes()).ok()?;
    let h = unsafe { dlopen(c.as_ptr(), RTLD_NOW) };
    if h.is_null() { None } else { Some(Library(h)) }
}

unsafe fn get_sym<T>(lib: &Library, name: &[u8]) -> Result<T, String> {
    #[cfg(windows)]
    let p = GetProcAddress(lib.0, name.as_ptr() as *const c_char);
    #[cfg(unix)]
    let p = dlsym(lib.0, name.as_ptr() as *const c_char);
    if p.is_null() {
        let s = CStr::from_bytes_with_nul(name)
            .map(|c| c.to_string_lossy().into_owned())
            .unwrap_or_else(|_| "simbolo".into());
        return Err(format!("Símbolo ausente em libomt: {s}"));
    }
    Ok(std::mem::transmute_copy(&p))
}

fn exe_dir() -> Option<PathBuf> {
    env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()))
}

fn runtime_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    #[cfg(windows)]
    let lib_name = "libomt.dll";
    #[cfg(target_os = "macos")]
    let lib_name = "libomt.dylib";
    #[cfg(all(unix, not(target_os = "macos")))]
    let lib_name = "libomt.so";

    if let Some(dir) = exe_dir() {
        out.push(dir.join(lib_name));
        if let Some(p) = dir.parent() {
            out.push(p.join(lib_name));
            if let Some(pp) = p.parent() {
                if let Some(ppp) = pp.parent() {
                    #[cfg(windows)]
                    out.push(ppp.join("build").join("vendor").join("win-x64").join(lib_name));
                }
            }
        }
    }
    if let Ok(dir) = env::var("OMT_RUNTIME_DIR") {
        let p = PathBuf::from(&dir);
        if p.is_file() {
            out.push(p.clone());
        }
        out.push(p.join(lib_name));
    }
    if let Ok(cwd) = env::current_dir() {
        #[cfg(windows)]
        out.push(cwd.join("build").join("vendor").join("win-x64").join(lib_name));
        out.push(cwd.join(lib_name));
    }
    #[cfg(windows)]
    out.push(PathBuf::from(r"C:\ProgramData\obs-studio\plugins\omtplugin\bin\64bit").join(lib_name));
    out.push(PathBuf::from(lib_name));
    out
}

unsafe fn load_omt_api() -> Result<OmtApi, String> {
    let mut found: Option<PathBuf> = None;
    for c in runtime_candidates() {
        if c.is_file() {
            found = Some(c);
            break;
        }
    }
    let omt_path = found.ok_or_else(|| {
        "Runtime OMT (libomt.dll / libvmx.dll) não encontrado em build/vendor ou OMT_RUNTIME_DIR.".to_string()
    })?;

    let mut lib_vmx: Option<Library> = None;
    if let Some(parent) = omt_path.parent() {
        #[cfg(windows)]
        {
            if !parent.as_os_str().is_empty() {
                let wdir = wide(parent);
                SetDllDirectoryW(wdir.as_ptr());
                let cur_path = env::var_os("PATH").unwrap_or_default();
                let mut new_path = parent.as_os_str().to_os_string();
                new_path.push(";");
                new_path.push(cur_path);
                env::set_var("PATH", new_path);
            }
            let vmx_path = parent.join("libvmx.dll");
            if vmx_path.is_file() {
                lib_vmx = load_library(&vmx_path);
            }
        }
        #[cfg(target_os = "macos")]
        {
            let vmx_path = parent.join("libvmx.dylib");
            if vmx_path.is_file() {
                lib_vmx = load_library(&vmx_path);
            }
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let vmx_path = parent.join("libvmx.so");
            if vmx_path.is_file() {
                lib_vmx = load_library(&vmx_path);
            }
        }
    }

    let lib_omt = load_library(&omt_path)
        .ok_or_else(|| format!("Falha ao carregar runtime OMT em {}", omt_path.display()))?;

    let setloggingfilename = get_sym::<SetLoggingFilenameFn>(&lib_omt, b"omt_setloggingfilename\0").ok();
    if let Some(f) = setloggingfilename {
        f(ptr::null());
    }

    Ok(OmtApi {
        discovery_getaddresses: get_sym(&lib_omt, b"omt_discovery_getaddresses\0")?,
        receive_create: get_sym(&lib_omt, b"omt_receive_create\0")?,
        receive_destroy: get_sym(&lib_omt, b"omt_receive_destroy\0")?,
        receive: get_sym(&lib_omt, b"omt_receive\0")?,
        send_create: get_sym(&lib_omt, b"omt_send_create\0")?,
        send_setsenderinformation: get_sym::<SendSetInfoFn>(&lib_omt, b"omt_send_setsenderinformation\0").ok(),
        send_destroy: get_sym(&lib_omt, b"omt_send_destroy\0")?,
        send: get_sym(&lib_omt, b"omt_send\0")?,
        shutdown: get_sym::<ShutdownFn>(&lib_omt, b"omt_shutdown\0").ok(),
        runtime_path: omt_path,
        _lib_omt: lib_omt,
        _lib_vmx: lib_vmx,
    })
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out
}

unsafe fn discover_sources(api: &OmtApi, wait_ms: u64) -> Vec<String> {
    let start = Instant::now();
    let deadline = start + Duration::from_millis(wait_ms.clamp(300, 8000));
    let min_wait = Duration::from_millis(600);
    let mut seen: Vec<String> = Vec::new();
    loop {
        let mut count: i32 = 0;
        let ptrs = (api.discovery_getaddresses)(&mut count);
        if !ptrs.is_null() && count > 0 {
            let slice = std::slice::from_raw_parts(ptrs, count as usize);
            seen.clear();
            for &p in slice {
                if !p.is_null() {
                    let s = CStr::from_ptr(p).to_string_lossy().into_owned();
                    if !s.is_empty() && !seen.iter().any(|x| x == &s) {
                        seen.push(s);
                    }
                }
            }
        }
        let now = Instant::now();
        if (!seen.is_empty() && now.duration_since(start) >= min_wait) || now >= deadline {
            break;
        }
        thread::sleep(Duration::from_millis(120));
    }
    seen
}

fn normalize_audio_fpa1(frame: &OmtMediaFrame, out: &mut Vec<f32>) -> bool {
    if frame.data.is_null() || frame.data_length <= 0 {
        return false;
    }
    let ch = frame.channels.max(1) as usize;
    let n = frame.samples_per_channel.max(0) as usize;
    if n == 0 {
        return false;
    }
    let total_floats = (frame.data_length as usize) / 4;
    if total_floats < n {
        return false;
    }
    let planes = unsafe { std::slice::from_raw_parts(frame.data as *const f32, total_floats) };
    let sample_at = |c: usize, i: usize| -> f32 {
        let cc = if c < ch { c } else { 0 };
        let idx = cc * n + i;
        if idx < planes.len() { planes[idx] } else { 0.0 }
    };
    let sr = if frame.sample_rate > 0 { frame.sample_rate as usize } else { 48000 };
    if sr == 48000 {
        out.resize(n * 2, 0.0);
        for i in 0..n {
            let l = sample_at(0, i);
            let r = if ch > 1 { sample_at(1, i) } else { l };
            out[i * 2] = l;
            out[i * 2 + 1] = r;
        }
        return true;
    }
    let out_n = ((n as f64 * 48000.0) / sr as f64).round().max(1.0) as usize;
    out.resize(out_n * 2, 0.0);
    let ratio = n as f64 / out_n as f64;
    let max_i = n - 1;
    for i in 0..out_n {
        let pos = i as f64 * ratio;
        let i0 = (pos.floor() as usize).min(max_i);
        let i1 = (i0 + 1).min(max_i);
        let frac = (pos - i0 as f64) as f32;
        let l = sample_at(0, i0) * (1.0 - frac) + sample_at(0, i1) * frac;
        let r = if ch > 1 {
            sample_at(1, i0) * (1.0 - frac) + sample_at(1, i1) * frac
        } else {
            l
        };
        out[i * 2] = l;
        out[i * 2 + 1] = r;
    }
    true
}

unsafe fn extract(api: &OmtApi, address: &str, max_fps: u32) -> Result<(), String> {
    let caddr = CString::new(address).map_err(|_| "Endereço OMT inválido")?;
    let recv = (api.receive_create)(
        caddr.as_ptr(),
        OMT_FRAME_VIDEO | OMT_FRAME_AUDIO,
        OMT_PREFERRED_UYVY,
        OMT_RECEIVE_NONE,
    );
    if recv.is_null() {
        return Err("Não foi possível criar o receiver OMT".into());
    }

    let stop = Arc::new(AtomicBool::new(false));
    let meta_sent_flag = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(4);

    let writer = thread::spawn(move || {
        let mut out = std::io::stdout().lock();
        for rec in rx {
            if out.write_all(&rec).is_err() {
                break;
            }
        }
        let _ = out.flush();
    });

    // Thread de áudio separada: permite ler áudio e vídeo sem contenção entre filas do libomt.
    let recv_addr = recv as usize;
    let audio_fn = api.receive;
    let stop_a = Arc::clone(&stop);
    let meta_a = Arc::clone(&meta_sent_flag);
    let audio_thread = thread::spawn(move || {
        let recv_ptr = recv_addr as *mut c_void;
        let mut err_out = std::io::stderr().lock();
        let mut pcm = Vec::<f32>::with_capacity(4096);
        while !stop_a.load(Ordering::Acquire) {
            let fp = audio_fn(recv_ptr, OMT_FRAME_AUDIO, 100);
            if fp.is_null() {
                continue;
            }
            if !meta_a.load(Ordering::Acquire) {
                continue;
            }
            let frame = &*fp;
            if frame.frame_type != OMT_FRAME_AUDIO {
                continue;
            }
            if !normalize_audio_fpa1(frame, &mut pcm) {
                continue;
            }
            let byte_slice = std::slice::from_raw_parts(pcm.as_ptr() as *const u8, pcm.len() * 4);
            if let Err(e) = err_out.write_all(byte_slice) {
                if e.kind() == ErrorKind::BrokenPipe {
                    stop_a.store(true, Ordering::Release);
                }
                break;
            }
        }
        let _ = err_out.flush();
    });

    let mut meta_sent = false;
    let mut last_meta: Option<(i32, i32, i32, i32, i32)> = None;
    let mut last_video_sent: Option<Instant> = None;
    let min_interval = if max_fps > 0 {
        Duration::from_secs_f64(1.0 / max_fps as f64)
    } else {
        Duration::ZERO
    };
    let first_frame_deadline = Instant::now() + Duration::from_secs(10);

    let mut exit_err: Option<String> = None;
    while !stop.load(Ordering::Acquire) {
        let fp = (api.receive)(recv, OMT_FRAME_VIDEO, 200);
        if fp.is_null() {
            if !meta_sent && Instant::now() > first_frame_deadline {
                exit_err = Some("OMT não entregou vídeo em 10 s (fonte offline ou endereço inválido)".into());
                break;
            }
            continue;
        }
        let vf = &*fp;
        if vf.frame_type != OMT_FRAME_VIDEO || vf.data.is_null() || vf.width <= 0 || vf.height <= 0 {
            continue;
        }

        let w = vf.width;
        let h = vf.height;
        let fps_n = if vf.frame_rate_n > 0 { vf.frame_rate_n } else { 30 };
        let fps_d = if vf.frame_rate_d > 0 { vf.frame_rate_d } else { 1 };
        let out_fourcc = if vf.codec == OMT_CODEC_UYVA {
            OMT_CODEC_UYVY
        } else {
            vf.codec
        };
        let bpp: usize = if out_fourcc == OMT_CODEC_BGRA { 4 } else { 2 };
        let row_bytes = (w as usize) * bpp;
        let stride = (vf.stride.max(0) as usize).max(row_bytes);
        let needed_bytes = stride * (h as usize);
        if (vf.data_length as usize) < needed_bytes {
            continue;
        }

        let cur = (w, h, fps_n, fps_d, out_fourcc);
        if !meta_sent {
            let text = format!(
                "META {} {} {} {} {}\n",
                w, h, fps_n, fps_d, out_fourcc as u32
            );
            if tx.send(text.into_bytes()).is_err() {
                break;
            }
            meta_sent = true;
            meta_sent_flag.store(true, Ordering::Release);
            last_meta = Some(cur);
        } else if last_meta != Some(cur) {
            let text = format!("{} {} {} {} {}\n", w, h, fps_n, fps_d, out_fourcc as u32);
            let mut mrec = Vec::with_capacity(5 + text.len());
            mrec.extend_from_slice(&[b'M', 0, 0, 0, 0]);
            mrec[1..5].copy_from_slice(&(text.len() as u32).to_le_bytes());
            mrec.extend_from_slice(text.as_bytes());
            if tx.send(mrec).is_err() {
                break;
            }
            last_meta = Some(cur);
        }

        if max_fps > 0 {
            let now = Instant::now();
            let due = last_video_sent.map_or(true, |t| now.duration_since(t) >= min_interval);
            if !due {
                continue;
            }
            last_video_sent = Some(now);
        }

        let src = std::slice::from_raw_parts(vf.data, needed_bytes);
        let payload_len = row_bytes * (h as usize);
        let mut rec = Vec::with_capacity(5 + payload_len);
        rec.push(b'V');
        rec.extend_from_slice(&(payload_len as u32).to_le_bytes());
        if stride == row_bytes {
            rec.extend_from_slice(&src[..payload_len]);
        } else {
            for y in 0..(h as usize) {
                let off = y * stride;
                rec.extend_from_slice(&src[off..off + row_bytes]);
            }
        }
        if let Err(TrySendError::Disconnected(_)) = tx.try_send(rec) {
            break;
        }
    }

    stop.store(true, Ordering::Release);
    drop(tx);
    let _ = audio_thread.join();
    let _ = writer.join();
    (api.receive_destroy)(recv);
    if let Some(s) = api.shutdown {
        s();
    }
    if let Some(e) = exit_err {
        return Err(e);
    }
    Ok(())
}

fn copy_c_field(dst: &mut [u8; 1024], src: &str) {
    dst.fill(0);
    let bytes = src.as_bytes();
    let n = bytes.len().min(1023);
    dst[..n].copy_from_slice(&bytes[..n]);
}

unsafe fn send_test(api: &OmtApi, name: &str, seconds: u64) -> Result<(), String> {
    let cname = CString::new(name).map_err(|_| "Nome OMT inválido")?;
    let send = (api.send_create)(cname.as_ptr(), OMT_QUALITY_LOW);
    if send.is_null() {
        return Err("Não foi possível criar fonte OMT de teste".into());
    }
    if let Some(set_info) = api.send_setsenderinformation {
        let mut info = std::mem::zeroed::<OmtSenderInfo>();
        copy_c_field(&mut info.product_name, "CastDeck");
        copy_c_field(&mut info.manufacturer, "CastDeck");
        copy_c_field(&mut info.version, "1.0");
        set_info(send, &info);
    }

    const W: usize = 1280;
    const H: usize = 720;
    const SAMPLES: usize = 1600; // 48000 / 30 fps
    let mut video_buf = vec![0u8; W * H * 2];
    let mut audio_buf = vec![0f32; SAMPLES * 2];

    let until = Instant::now() + Duration::from_secs(seconds.clamp(1, 3600));
    let start = Instant::now();
    let mut frame: u64 = 0;

    while Instant::now() < until {
        // Gera padrão UYVY animado leve (Y gradiente + barra móvel).
        let bar_x = ((frame as usize * 12) % W) & !1;
        for y in 0..H {
            let row = y * W * 2;
            let base_y = ((y * 180 / H) + 30) as u8;
            let mut x = 0;
            while x < W {
                let on_bar = x >= bar_x && x < bar_x + 48;
                let yv = if on_bar { 235 } else { base_y };
                let u = if on_bar { 90 } else { (((x * 160 / W) + (frame as usize * 2)) % 180 + 40) as u8 };
                let v = if on_bar { 210 } else { (((y * 160 / H) + (frame as usize)) % 180 + 40) as u8 };
                let off = row + x * 2;
                video_buf[off] = u;
                video_buf[off + 1] = yv;
                video_buf[off + 2] = v;
                video_buf[off + 3] = yv;
                x += 2;
            }
        }

        let ts = (frame as i64) * 333_333;
        let mut vf = std::mem::zeroed::<OmtMediaFrame>();
        vf.frame_type = OMT_FRAME_VIDEO;
        vf.timestamp = ts;
        vf.codec = OMT_CODEC_UYVY;
        vf.width = W as i32;
        vf.height = H as i32;
        vf.stride = (W * 2) as i32;
        vf.frame_rate_n = 30000;
        vf.frame_rate_d = 1000;
        vf.aspect_ratio = 16.0 / 9.0;
        vf.color_space = OMT_COLOR_BT709;
        vf.data = video_buf.as_mut_ptr();
        vf.data_length = video_buf.len() as i32;
        (api.send)(send, &mut vf);

        let t0 = frame as f64 / 30.0;
        for i in 0..SAMPLES {
            let s = (0.08 * (2.0 * std::f64::consts::PI * 440.0 * (t0 + i as f64 / 48000.0)).sin()) as f32;
            audio_buf[i] = s;
            audio_buf[SAMPLES + i] = s;
        }
        let mut af = std::mem::zeroed::<OmtMediaFrame>();
        af.frame_type = OMT_FRAME_AUDIO;
        af.timestamp = ts;
        af.codec = OMT_CODEC_FPA1;
        af.sample_rate = 48000;
        af.channels = 2;
        af.samples_per_channel = SAMPLES as i32;
        af.data = audio_buf.as_mut_ptr() as *mut u8;
        af.data_length = (audio_buf.len() * 4) as i32;
        (api.send)(send, &mut af);

        frame += 1;
        let target = start + Duration::from_secs_f64(frame as f64 / 30.0);
        let now = Instant::now();
        if target > now {
            thread::sleep(target - now);
        }
    }

    (api.send_destroy)(send);
    if let Some(s) = api.shutdown {
        s();
    }
    println!("{{\"ok\":true,\"frames\":{frame}}}");
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    let cmd = args.get(1).map(|s| s.as_str()).unwrap_or("list");

    let api = match unsafe { load_omt_api() } {
        Ok(a) => a,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };

    match cmd {
        "version" => {
            println!("{{\"ok\":true,\"runtime\":\"{}\"}}", json_escape(&api.runtime_path.display().to_string()));
            if let Some(s) = api.shutdown {
                unsafe { s(); }
            }
            ExitCode::SUCCESS
        }
        "list" => {
            let wait_ms = args.get(2).and_then(|s| s.parse::<u64>().ok()).unwrap_or(1800);
            let sources = unsafe { discover_sources(&api, wait_ms) };
            let items: Vec<String> = sources
                .iter()
                .map(|n| format!("{{\"name\":\"{}\",\"url\":\"\"}}", json_escape(n)))
                .collect();
            println!("{{\"sources\":[{}]}}", items.join(","));
            if let Some(s) = api.shutdown {
                unsafe { s(); }
            }
            ExitCode::SUCCESS
        }
        "extract" => {
            let Some(address) = args.get(2) else {
                eprintln!("uso: castdeck-omt extract <nome_ou_url> [max_fps]");
                return ExitCode::from(1);
            };
            let max_fps = args.get(3).and_then(|s| s.parse::<u32>().ok()).unwrap_or(30);
            if let Err(e) = unsafe { extract(&api, address, max_fps) } {
                eprintln!("{e}");
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
        "test-source" => {
            let name = args.get(2).map(|s| s.as_str()).unwrap_or("CastDeck Teste OMT");
            let secs = args.get(3).and_then(|s| s.parse::<u64>().ok()).unwrap_or(60);
            if let Err(e) = unsafe { send_test(&api, name, secs) } {
                eprintln!("{e}");
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
        _ => {
            eprintln!("uso: castdeck-omt <version|list|extract|test-source>");
            ExitCode::from(1)
        }
    }
}

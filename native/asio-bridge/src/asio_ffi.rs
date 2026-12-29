// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// Declarações ABI (COM + interface IASIO 2.3) usadas pelo bridge ASIO.
// O SDK da Steinberg NÃO é incluído, copiado nem linkado: os tipos abaixo foram
// escritos à mão a partir da especificação pública da interface (vtable COM,
// estruturas e códigos de retorno), como fazem outros hosts ASIO de código aberto.
#![allow(dead_code)]

use std::ffi::{c_char, c_void};

pub const ASE_OK: i32 = 0;
pub const ASE_SUCCESS: i32 = 0x3f48_47a0;
pub const ASE_NOT_PRESENT: i32 = -1000;
pub const ASE_HW_MALFUNCTION: i32 = -1001;
pub const ASE_INVALID_PARAMETER: i32 = -1002;
pub const ASE_INVALID_MODE: i32 = -1003;
pub const ASE_SP_NOT_ADVANCING: i32 = -1004;
pub const ASE_NO_CLOCK: i32 = -1005;
pub const ASE_NO_MEMORY: i32 = -1006;

pub fn ase_name(code: i32) -> String {
    match code {
        ASE_OK => "ASE_OK".into(),
        ASE_SUCCESS => "ASE_SUCCESS".into(),
        ASE_NOT_PRESENT => "ASE_NotPresent".into(),
        ASE_HW_MALFUNCTION => "ASE_HWMalfunction".into(),
        ASE_INVALID_PARAMETER => "ASE_InvalidParameter".into(),
        ASE_INVALID_MODE => "ASE_InvalidMode".into(),
        ASE_SP_NOT_ADVANCING => "ASE_SPNotAdvancing".into(),
        ASE_NO_CLOCK => "ASE_NoClock".into(),
        ASE_NO_MEMORY => "ASE_NoMemory".into(),
        other => format!("ASE?({})", other),
    }
}

// ---------- Tipos de amostra ASIO ----------
pub const ASIOST_INT16_MSB: i32 = 0;
pub const ASIOST_INT24_MSB: i32 = 1;
pub const ASIOST_INT32_MSB: i32 = 2;
pub const ASIOST_FLOAT32_MSB: i32 = 3;
pub const ASIOST_FLOAT64_MSB: i32 = 4;
pub const ASIOST_INT32_MSB16: i32 = 8;
pub const ASIOST_INT32_MSB18: i32 = 9;
pub const ASIOST_INT32_MSB20: i32 = 10;
pub const ASIOST_INT32_MSB24: i32 = 11;
pub const ASIOST_INT16_LSB: i32 = 16;
pub const ASIOST_INT24_LSB: i32 = 17;
pub const ASIOST_INT32_LSB: i32 = 18;
pub const ASIOST_FLOAT32_LSB: i32 = 19;
pub const ASIOST_FLOAT64_LSB: i32 = 20;
pub const ASIOST_INT32_LSB16: i32 = 24;
pub const ASIOST_INT32_LSB18: i32 = 25;
pub const ASIOST_INT32_LSB20: i32 = 26;
pub const ASIOST_INT32_LSB24: i32 = 27;
pub const ASIOST_DSD_INT8_LSB1: i32 = 32;
pub const ASIOST_DSD_INT8_MSB1: i32 = 33;
pub const ASIOST_DSD_INT8_NER8: i32 = 40;

pub fn sample_type_name(t: i32) -> &'static str {
    match t {
        ASIOST_INT16_MSB => "ASIOSTInt16MSB",
        ASIOST_INT24_MSB => "ASIOSTInt24MSB",
        ASIOST_INT32_MSB => "ASIOSTInt32MSB",
        ASIOST_FLOAT32_MSB => "ASIOSTFloat32MSB",
        ASIOST_FLOAT64_MSB => "ASIOSTFloat64MSB",
        ASIOST_INT32_MSB16 => "ASIOSTInt32MSB16",
        ASIOST_INT32_MSB18 => "ASIOSTInt32MSB18",
        ASIOST_INT32_MSB20 => "ASIOSTInt32MSB20",
        ASIOST_INT32_MSB24 => "ASIOSTInt32MSB24",
        ASIOST_INT16_LSB => "ASIOSTInt16LSB",
        ASIOST_INT24_LSB => "ASIOSTInt24LSB",
        ASIOST_INT32_LSB => "ASIOSTInt32LSB",
        ASIOST_FLOAT32_LSB => "ASIOSTFloat32LSB",
        ASIOST_FLOAT64_LSB => "ASIOSTFloat64LSB",
        ASIOST_INT32_LSB16 => "ASIOSTInt32LSB16",
        ASIOST_INT32_LSB18 => "ASIOSTInt32LSB18",
        ASIOST_INT32_LSB20 => "ASIOSTInt32LSB20",
        ASIOST_INT32_LSB24 => "ASIOSTInt32LSB24",
        ASIOST_DSD_INT8_LSB1 => "ASIOSTDSDInt8LSB1",
        ASIOST_DSD_INT8_MSB1 => "ASIOSTDSDInt8MSB1",
        ASIOST_DSD_INT8_NER8 => "ASIOSTDSDInt8NER8",
        _ => "ASIOSTUnknown",
    }
}

/// Bytes ocupados por amostra no buffer do driver (PCM apenas; DSD não é suportado).
pub fn sample_bytes(t: i32) -> usize {
    match t {
        ASIOST_INT16_MSB | ASIOST_INT16_LSB => 2,
        ASIOST_INT24_MSB | ASIOST_INT24_LSB => 3,
        ASIOST_INT32_MSB | ASIOST_INT32_LSB | ASIOST_FLOAT32_MSB | ASIOST_FLOAT32_LSB
        | ASIOST_INT32_MSB16 | ASIOST_INT32_MSB18 | ASIOST_INT32_MSB20 | ASIOST_INT32_MSB24
        | ASIOST_INT32_LSB16 | ASIOST_INT32_LSB18 | ASIOST_INT32_LSB20 | ASIOST_INT32_LSB24 => 4,
        ASIOST_FLOAT64_MSB | ASIOST_FLOAT64_LSB => 8,
        _ => 0,
    }
}

pub fn is_dsd(t: i32) -> bool {
    matches!(t, ASIOST_DSD_INT8_LSB1 | ASIOST_DSD_INT8_MSB1 | ASIOST_DSD_INT8_NER8)
}

// ---------- GUID / COM ----------
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Guid {
    pub data1: u32,
    pub data2: u16,
    pub data3: u16,
    pub data4: [u8; 8],
}

pub fn parse_clsid(s: &str) -> Option<Guid> {
    let t = s.trim().trim_start_matches('{').trim_end_matches('}');
    let p: Vec<&str> = t.split('-').collect();
    if p.len() != 5 || p[0].len() != 8 || p[1].len() != 4 || p[2].len() != 4 || p[3].len() != 4 || p[4].len() != 12 {
        return None;
    }
    let data1 = u32::from_str_radix(p[0], 16).ok()?;
    let data2 = u16::from_str_radix(p[1], 16).ok()?;
    let data3 = u16::from_str_radix(p[2], 16).ok()?;
    let mut data4 = [0u8; 8];
    for i in 0..2 {
        data4[i] = u8::from_str_radix(&p[3][i * 2..i * 2 + 2], 16).ok()?;
    }
    for i in 0..6 {
        data4[2 + i] = u8::from_str_radix(&p[4][i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(Guid { data1, data2, data3, data4 })
}

pub fn format_clsid(g: &Guid) -> String {
    format!(
        "{{{:08X}-{:04X}-{:04X}-{:02X}{:02X}-{:02X}{:02X}{:02X}{:02X}{:02X}{:02X}}}",
        g.data1,
        g.data2,
        g.data3,
        g.data4[0],
        g.data4[1],
        g.data4[2],
        g.data4[3],
        g.data4[4],
        g.data4[5],
        g.data4[6],
        g.data4[7],
    )
}

const IID_IUNKNOWN: Guid = Guid {
    data1: 0,
    data2: 0,
    data3: 0,
    data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
};
const CLSCTX_INPROC_SERVER: u32 = 1;
const COINIT_APARTMENTTHREADED: u32 = 0x2;
const RPC_E_CHANGED_MODE: i32 = 0x8001_0106u32 as i32;

#[link(name = "ole32")]
extern "system" {
    fn CoInitializeEx(reserved: *mut c_void, coinit: u32) -> i32;
    fn CoUninitialize();
    fn CoCreateInstance(rclsid: *const Guid, outer: *mut c_void, clsctx: u32, riid: *const Guid, ppv: *mut *mut c_void) -> i32;
}

// ---------- Estruturas ASIO (pack(4); em x64 o alinhamento natural já coincide) ----------
#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioSamples {
    pub hi: u32,
    pub lo: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioTimeStamp {
    pub hi: u32,
    pub lo: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioTimeCode {
    pub speed: f64,
    pub time_code_samples: AsioSamples,
    pub flags: u32,
    pub future: [c_char; 64],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioTimeInfo {
    pub speed: f64,
    pub system_time: AsioTimeStamp,
    pub sample_position: AsioSamples,
    pub sample_rate: f64,
    pub flags: u32,
    pub reserved: [c_char; 12],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioTime {
    pub reserved: [i32; 4],
    pub time_info: AsioTimeInfo,
    pub time_code: AsioTimeCode,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioClockSource {
    pub index: i32,
    pub associated_channel: i32,
    pub associated_group: i32,
    pub is_current_source: i32,
    pub name: [c_char; 32],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioChannelInfo {
    pub channel: i32,
    pub is_input: i32,
    pub is_active: i32,
    pub channel_group: i32,
    pub sample_type: i32,
    pub name: [c_char; 32],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioBufferInfo {
    pub is_input: i32,
    pub channel_num: i32,
    pub buffers: [*mut c_void; 2],
}

// Callbacks do host (chamados pelo driver na thread de áudio dele).
pub type BufferSwitchFn = unsafe extern "system" fn(i32, i32);
pub type SampleRateDidChangeFn = unsafe extern "system" fn(f64);
pub type AsioMessageFn = unsafe extern "system" fn(i32, i32, *mut c_void, *mut f64) -> i32;
pub type BufferSwitchTimeInfoFn = unsafe extern "system" fn(*mut AsioTime, i32, i32) -> *mut AsioTime;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct AsioCallbacks {
    pub buffer_switch: Option<BufferSwitchFn>,
    pub sample_rate_did_change: Option<SampleRateDidChangeFn>,
    pub asio_message: Option<AsioMessageFn>,
    pub buffer_switch_time_info: Option<BufferSwitchTimeInfoFn>,
}

// Seletores de asioMessage / ASIOFuture (subconjunto usado pelo host).
pub const K_ASIO_SELECTOR_SUPPORTED: i32 = 1;
pub const K_ASIO_ENGINE_VERSION: i32 = 2;
pub const K_ASIO_RESET_REQUEST: i32 = 3;
pub const K_ASIO_BUFFER_SIZE_CHANGE: i32 = 4;
pub const K_ASIO_RESYNC_REQUEST: i32 = 5;
pub const K_ASIO_LATENCIES_CHANGED: i32 = 6;
pub const K_ASIO_SUPPORTS_TIME_INFO: i32 = 7;
pub const K_ASIO_SUPPORTS_TIME_CODE: i32 = 8;
pub const K_ASIO_MMC_COMMAND: i32 = 9;
pub const K_ASIO_SUPPORTS_INPUT_MONITOR: i32 = 10;
pub const K_ASIO_OVERLOAD: i32 = 16;

// ---------- Vtable de IASIO (IUnknown + 20 métodos) ----------
#[repr(C)]
pub struct IasioVtbl {
    pub query_interface: unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32,
    pub add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    pub release: unsafe extern "system" fn(*mut c_void) -> u32,
    pub init: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32,
    pub get_driver_name: unsafe extern "system" fn(*mut c_void, *mut c_char),
    pub get_driver_version: unsafe extern "system" fn(*mut c_void) -> i32,
    pub get_error_message: unsafe extern "system" fn(*mut c_void, *mut c_char),
    pub start: unsafe extern "system" fn(*mut c_void) -> i32,
    pub stop: unsafe extern "system" fn(*mut c_void) -> i32,
    pub get_channels: unsafe extern "system" fn(*mut c_void, *mut i32, *mut i32) -> i32,
    pub get_latencies: unsafe extern "system" fn(*mut c_void, *mut i32, *mut i32) -> i32,
    pub get_buffer_size: unsafe extern "system" fn(*mut c_void, *mut i32, *mut i32, *mut i32, *mut i32) -> i32,
    pub can_sample_rate: unsafe extern "system" fn(*mut c_void, f64) -> i32,
    pub get_sample_rate: unsafe extern "system" fn(*mut c_void, *mut f64) -> i32,
    pub set_sample_rate: unsafe extern "system" fn(*mut c_void, f64) -> i32,
    pub get_clock_sources: unsafe extern "system" fn(*mut c_void, *mut AsioClockSource, *mut i32) -> i32,
    pub set_clock_source: unsafe extern "system" fn(*mut c_void, i32) -> i32,
    pub get_sample_position: unsafe extern "system" fn(*mut c_void, *mut AsioSamples, *mut AsioTimeStamp) -> i32,
    pub get_channel_info: unsafe extern "system" fn(*mut c_void, *mut AsioChannelInfo) -> i32,
    pub create_buffers: unsafe extern "system" fn(*mut c_void, *mut AsioBufferInfo, i32, i32, *mut AsioCallbacks) -> i32,
    pub dispose_buffers: unsafe extern "system" fn(*mut c_void) -> i32,
    pub control_panel: unsafe extern "system" fn(*mut c_void) -> i32,
    pub future: unsafe extern "system" fn(*mut c_void, i32, *mut c_void) -> i32,
    pub output_ready: unsafe extern "system" fn(*mut c_void) -> i32,
}

pub fn cstr_from_fixed(buf: &[c_char]) -> String {
    let bytes: Vec<u8> = buf.iter().take_while(|c| **c != 0).map(|c| *c as u8).collect();
    String::from_utf8_lossy(&bytes).trim().to_string()
}

/// Driver ASIO carregado por COM (CLSID registrado em HKLM\SOFTWARE\ASIO).
pub struct AsioDriver {
    this: *mut c_void,
    com_init: bool,
    pub initialized: bool,
    pub buffers_created: bool,
}

unsafe impl Send for AsioDriver {}

impl AsioDriver {
    pub fn load(clsid: &Guid) -> Result<AsioDriver, String> {
        unsafe {
            let hr_init = CoInitializeEx(std::ptr::null_mut(), COINIT_APARTMENTTHREADED);
            let com_init = if hr_init >= 0 {
                true
            } else if hr_init == RPC_E_CHANGED_MODE {
                false // já inicializado neste thread em outro modo; segue sem CoUninitialize
            } else {
                return Err(format!("CoInitializeEx falhou (0x{:08X})", hr_init as u32));
            };
            let mut ptr: *mut c_void = std::ptr::null_mut();
            // Convenção ASIO: CoCreateInstance com riid == clsid do driver.
            let mut hr = CoCreateInstance(clsid, std::ptr::null_mut(), CLSCTX_INPROC_SERVER, clsid, &mut ptr);
            if hr < 0 || ptr.is_null() {
                // Alguns drivers respondem apenas a IID_IUnknown; tenta como alternativa.
                let mut ptr2: *mut c_void = std::ptr::null_mut();
                let hr2 = CoCreateInstance(clsid, std::ptr::null_mut(), CLSCTX_INPROC_SERVER, &IID_IUNKNOWN, &mut ptr2);
                if hr2 >= 0 && !ptr2.is_null() {
                    ptr = ptr2;
                    hr = hr2;
                }
            }
            if hr < 0 || ptr.is_null() {
                if com_init {
                    CoUninitialize();
                }
                return Err(format!(
                    "CoCreateInstance falhou (HRESULT 0x{:08X}). O driver ASIO não está instalado, é de outra arquitetura (32 bits) ou a DLL não pôde ser carregada.",
                    hr as u32
                ));
            }
            Ok(AsioDriver { this: ptr, com_init, initialized: false, buffers_created: false })
        }
    }

    #[inline]
    fn vtbl(&self) -> &IasioVtbl {
        unsafe {
            let vt = *(self.this as *const *const IasioVtbl);
            &*vt
        }
    }

    pub fn init(&mut self, sys_handle: *mut c_void) -> bool {
        let ok = unsafe { (self.vtbl().init)(self.this, sys_handle) } != 0;
        self.initialized = ok;
        ok
    }

    pub fn driver_name(&self) -> String {
        let mut buf = [0 as c_char; 64];
        unsafe { (self.vtbl().get_driver_name)(self.this, buf.as_mut_ptr()) };
        cstr_from_fixed(&buf)
    }

    pub fn driver_version(&self) -> i32 {
        unsafe { (self.vtbl().get_driver_version)(self.this) }
    }

    pub fn error_message(&self) -> String {
        let mut buf = [0 as c_char; 256];
        unsafe { (self.vtbl().get_error_message)(self.this, buf.as_mut_ptr()) };
        cstr_from_fixed(&buf)
    }

    pub fn start(&self) -> i32 {
        unsafe { (self.vtbl().start)(self.this) }
    }

    pub fn stop(&self) -> i32 {
        unsafe { (self.vtbl().stop)(self.this) }
    }

    pub fn get_channels(&self) -> Result<(i32, i32), i32> {
        let (mut i, mut o) = (0i32, 0i32);
        let r = unsafe { (self.vtbl().get_channels)(self.this, &mut i, &mut o) };
        if r == ASE_OK { Ok((i, o)) } else { Err(r) }
    }

    pub fn get_latencies(&self) -> Result<(i32, i32), i32> {
        let (mut i, mut o) = (0i32, 0i32);
        let r = unsafe { (self.vtbl().get_latencies)(self.this, &mut i, &mut o) };
        if r == ASE_OK { Ok((i, o)) } else { Err(r) }
    }

    pub fn get_buffer_size(&self) -> Result<(i32, i32, i32, i32), i32> {
        let (mut min, mut max, mut pref, mut gran) = (0i32, 0i32, 0i32, 0i32);
        let r = unsafe { (self.vtbl().get_buffer_size)(self.this, &mut min, &mut max, &mut pref, &mut gran) };
        if r == ASE_OK { Ok((min, max, pref, gran)) } else { Err(r) }
    }

    pub fn can_sample_rate(&self, rate: f64) -> i32 {
        unsafe { (self.vtbl().can_sample_rate)(self.this, rate) }
    }

    pub fn get_sample_rate(&self) -> Result<f64, i32> {
        let mut rate = 0f64;
        let r = unsafe { (self.vtbl().get_sample_rate)(self.this, &mut rate) };
        if r == ASE_OK { Ok(rate) } else { Err(r) }
    }

    pub fn set_sample_rate(&self, rate: f64) -> i32 {
        unsafe { (self.vtbl().set_sample_rate)(self.this, rate) }
    }

    pub fn get_clock_sources(&self) -> Result<Vec<AsioClockSource>, i32> {
        unsafe {
            const MAX_CLOCKS: usize = 64;
            let mut arr = vec![
                AsioClockSource {
                    index: 0,
                    associated_channel: -1,
                    associated_group: -1,
                    is_current_source: 0,
                    name: [0; 32],
                };
                MAX_CLOCKS
            ];
            let mut cnt = MAX_CLOCKS as i32;
            let r = (self.vtbl().get_clock_sources)(self.this, arr.as_mut_ptr(), &mut cnt);
            if r != ASE_OK {
                return Err(r);
            }
            arr.truncate(cnt.clamp(0, MAX_CLOCKS as i32) as usize);
            Ok(arr)
        }
    }

    /// Ponteiro bruto do objeto COM (para chamar outputReady de dentro do callback).
    pub fn raw_this(&self) -> *mut c_void {
        self.this
    }

    /// Vtable do driver (válida enquanto o objeto COM não for liberado).
    pub fn vtable_ptr(&self) -> *const IasioVtbl {
        unsafe { *(self.this as *const *const IasioVtbl) }
    }

    pub fn get_channel_info(&self, channel: i32, is_input: bool) -> Result<AsioChannelInfo, i32> {
        let mut info = AsioChannelInfo {
            channel,
            is_input: if is_input { 1 } else { 0 },
            is_active: 0,
            channel_group: 0,
            sample_type: 0,
            name: [0; 32],
        };
        let r = unsafe { (self.vtbl().get_channel_info)(self.this, &mut info) };
        if r == ASE_OK { Ok(info) } else { Err(r) }
    }

    pub fn create_buffers(&mut self, infos: &mut [AsioBufferInfo], buffer_size: i32, callbacks: &AsioCallbacks) -> i32 {
        let r = unsafe {
            (self.vtbl().create_buffers)(self.this, infos.as_mut_ptr(), infos.len() as i32, buffer_size, callbacks as *const AsioCallbacks as *mut AsioCallbacks)
        };
        if r == ASE_OK {
            self.buffers_created = true;
        }
        r
    }

    pub fn dispose_buffers(&mut self) -> i32 {
        let r = unsafe { (self.vtbl().dispose_buffers)(self.this) };
        if r == ASE_OK || self.buffers_created {
            self.buffers_created = false;
        }
        r
    }

    pub fn output_ready(&self) -> i32 {
        unsafe { (self.vtbl().output_ready)(self.this) }
    }

    /// Abre o painel de configuração do próprio driver (botão "ASIO Configuration…").
    pub fn control_panel(&self) -> i32 {
        unsafe { (self.vtbl().control_panel)(self.this) }
    }

    /// Encerra a sessão ASIO: para o stream, libera os buffers e solta o objeto COM.
    /// (A interface IASIO não tem método exit(); o host SDK faz stop/dispose/Release.)
    pub fn exit(&mut self) {
        if self.this.is_null() {
            return;
        }
        unsafe {
            if self.buffers_created {
                let _ = (self.vtbl().stop)(self.this);
                let _ = (self.vtbl().dispose_buffers)(self.this);
                self.buffers_created = false;
            }
            let _ = (self.vtbl().release)(self.this);
        }
        self.this = std::ptr::null_mut();
        self.initialized = false;
        if self.com_init {
            unsafe { CoUninitialize() };
            self.com_init = false;
        }
    }
}

impl Drop for AsioDriver {
    fn drop(&mut self) {
        self.exit();
    }
}

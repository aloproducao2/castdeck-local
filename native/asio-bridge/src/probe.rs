// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// Sonda de driver ASIO: instancia o driver via COM, faz init/fim e reporta
// canais, tipos de amostra, taxas suportadas, tamanhos de buffer, latências e relógios.
// Não cria buffers nem inicia streaming (não interrompe quem já está usando o driver).
#![allow(dead_code)]

use crate::asio_ffi::*;
use crate::json::{jstr, jnum};
use crate::registry::{driver_dll_path, pe_arch, RegisteredDriver};

pub const PROBE_RATES: [f64; 6] = [44100.0, 48000.0, 88200.0, 96000.0, 176400.0, 192000.0];

#[derive(Clone, Debug)]
pub struct ChannelReport {
    pub index: i32,
    pub name: String,
    pub group: i32,
    pub sample_type: i32,
    pub sample_type_name: String,
    pub is_active: bool,
}

#[derive(Clone, Debug)]
pub struct ClockReport {
    pub index: i32,
    pub name: String,
    pub current: bool,
}

fn channel_info_to_report(index: i32, info: &AsioChannelInfo) -> ChannelReport {
    ChannelReport {
        index,
        name: cstr_from_fixed(&info.name),
        group: info.channel_group,
        sample_type: info.sample_type,
        sample_type_name: sample_type_name(info.sample_type).to_string(),
        is_active: info.is_active != 0,
    }
}

fn channel_list_json(list: &[ChannelReport]) -> String {
    let items: Vec<String> = list
        .iter()
        .map(|c| {
            format!(
                "{{\"index\":{},\"name\":{},\"group\":{},\"type\":{},\"typeCode\":{}}}",
                c.index,
                jstr(&c.name),
                c.group,
                jstr(&c.sample_type_name),
                c.sample_type
            )
        })
        .collect();
    format!("[{}]", items.join(","))
}

/// Resultado completo de uma sonda (também usado pelo engine antes de abrir os buffers).
pub struct DriverProbe {
    pub ok: bool,
    pub error: String,
    pub driver_name: String,
    pub version: i32,
    pub inputs: i32,
    pub outputs: i32,
    pub sample_rate: Option<f64>,
    pub sample_rate_err: Option<i32>,
    pub can_rates: Vec<(f64, bool)>,
    pub buffer_size: Option<(i32, i32, i32, i32)>,
    pub latency: Option<(i32, i32)>,
    pub clocks: Vec<ClockReport>,
    pub input_info: Vec<ChannelReport>,
    pub output_info: Vec<ChannelReport>,
}

impl DriverProbe {
    pub fn to_json(&self, reg: &RegisteredDriver, dll: &str) -> String {
        let arch = if dll.is_empty() { "missing" } else { pe_arch(dll) };
        let exists = !dll.is_empty() && arch != "missing";
        let can: Vec<String> = self
            .can_rates
            .iter()
            .map(|(r, ok)| format!("\"{}\":{}", *r as i64, if *ok { "true" } else { "false" }))
            .collect();
        let clocks: Vec<String> = self
            .clocks
            .iter()
            .map(|c| format!("{{\"index\":{},\"name\":{},\"current\":{}}}", c.index, jstr(&c.name), if c.current { "true" } else { "false" }))
            .collect();
        let buffer = match self.buffer_size {
            Some((min, max, pref, gran)) => format!(
                "{{\"min\":{},\"max\":{},\"preferred\":{},\"granularity\":{}}}",
                min, max, pref, gran
            ),
            None => "null".to_string(),
        };
        let latency = match self.latency {
            Some((i, o)) => format!("{{\"input\":{},\"output\":{}}}", i, o),
            None => "null".to_string(),
        };
        let sr = match self.sample_rate {
            Some(r) => format!("{}", jnum(r)),
            None => "null".to_string(),
        };
        format!(
            "{{\"ok\":{},\"clsid\":{},\"keyName\":{},\"description\":{},\"dll\":{},\"dllExists\":{},\"arch\":{},\"driverName\":{},\"version\":{},\"versionHex\":{},\"channels\":{{\"inputs\":{},\"outputs\":{}}},\"sampleRate\":{},\"canSampleRates\":{{{}}},\"bufferSize\":{},\"latency\":{},\"clockSources\":[{}],\"channelsInfo\":{{\"inputs\":{},\"outputs\":{}}},\"error\":{}}}",
            if self.ok { "true" } else { "false" },
            jstr(&reg.clsid),
            jstr(&reg.key_name),
            jstr(&reg.description),
            jstr(dll),
            if exists { "true" } else { "false" },
            jstr(arch),
            jstr(&self.driver_name),
            self.version,
            jstr(&format!("0x{:08X}", self.version as u32)),
            self.inputs,
            self.outputs,
            sr,
            can.join(","),
            buffer,
            latency,
            clocks.join(","),
            channel_list_json(&self.input_info),
            channel_list_json(&self.output_info),
            jstr(&self.error)
        )
    }
}

/// Abre o driver, inicializa e coleta tudo. Em seguida já chama exit() — o driver
/// fica livre de novo (importante para drivers de host exclusivo, como o Dante Virtual Soundcard).
pub fn probe_driver(reg: &RegisteredDriver) -> DriverProbe {
    let mut p = DriverProbe {
        ok: false,
        error: String::new(),
        driver_name: String::new(),
        version: 0,
        inputs: 0,
        outputs: 0,
        sample_rate: None,
        sample_rate_err: None,
        can_rates: Vec::new(),
        buffer_size: None,
        latency: None,
        clocks: Vec::new(),
        input_info: Vec::new(),
        output_info: Vec::new(),
    };
    let mut drv = match AsioDriver::load(&reg.guid) {
        Ok(d) => d,
        Err(e) => {
            p.error = e;
            return p;
        }
    };
    if !drv.init(std::ptr::null_mut()) {
        p.error = drv.error_message();
        if p.error.is_empty() {
            p.error = "init() retornou falso (driver indisponível, em uso ou sem dispositivo)".to_string();
        }
        drv.exit();
        return p;
    }
    p.driver_name = drv.driver_name();
    p.version = drv.driver_version();
    match drv.get_channels() {
        Ok((i, o)) => {
            p.inputs = i;
            p.outputs = o;
        }
        Err(e) => {
            p.error = format!("getChannels falhou: {}", ase_name(e));
        }
    }
    match drv.get_sample_rate() {
        Ok(r) => p.sample_rate = Some(r),
        Err(e) => p.sample_rate_err = Some(e),
    }
    for r in PROBE_RATES {
        let c = drv.can_sample_rate(r);
        p.can_rates.push((r, c == ASE_OK));
    }
    if let Ok(b) = drv.get_buffer_size() {
        p.buffer_size = Some(b);
    }
    if let Ok(l) = drv.get_latencies() {
        p.latency = Some(l);
    }
    if let Ok(cl) = drv.get_clock_sources() {
        for c in cl {
            p.clocks.push(ClockReport { index: c.index, name: cstr_from_fixed(&c.name), current: c.is_current_source != 0 });
        }
    }
    for ch in 0..p.inputs {
        if let Ok(info) = drv.get_channel_info(ch, true) {
            p.input_info.push(channel_info_to_report(ch, &info));
        }
    }
    for ch in 0..p.outputs {
        if let Ok(info) = drv.get_channel_info(ch, false) {
            p.output_info.push(channel_info_to_report(ch, &info));
        }
    }
    p.ok = p.error.is_empty();
    drv.exit();
    p
}

pub fn probe_json(reg: &RegisteredDriver) -> String {
    let dll = driver_dll_path(&reg.clsid).unwrap_or_default();
    let p = probe_driver(reg);
    p.to_json(reg, &dll)
}

/// JSON de um driver apenas pelo registro (sem carregar a DLL).
pub fn registry_entry_json(reg: &RegisteredDriver) -> String {
    let dll = driver_dll_path(&reg.clsid).unwrap_or_default();
    let arch = if dll.is_empty() { "missing" } else { pe_arch(&dll) };
    let exists = !dll.is_empty() && arch != "missing";
    format!(
        "{{\"clsid\":{},\"keyName\":{},\"description\":{},\"dll\":{},\"dllExists\":{},\"arch\":{},\"loadable\":{}}}",
        jstr(&reg.clsid),
        jstr(&reg.key_name),
        jstr(&reg.description),
        jstr(&dll),
        if exists { "true" } else { "false" },
        jstr(arch),
        if exists && arch == "x64" { "true" } else { "false" }
    )
}

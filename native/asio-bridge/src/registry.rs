// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// Descoberta dos drivers ASIO registrados no Windows (HKLM\SOFTWARE\ASIO) e da
// DLL de cada um (HKLM\SOFTWARE\Classes\CLSID\{...}\InprocServer32).
// Um processo de 64 bits só enxerga drivers ASIO de 64 bits (registrados na visão
// de 64 bits do registro); drivers de 32 bits não podem ser carregados aqui.
#![allow(dead_code)]

use crate::asio_ffi::{parse_clsid, Guid};
use std::ffi::c_void;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::ptr;

type Hkey = *mut c_void;

const HKEY_LOCAL_MACHINE: Hkey = 0x8000_0002u32 as i32 as isize as Hkey;
const KEY_READ: u32 = 0x20019;
const KEY_WOW64_64KEY: u32 = 0x0100;
const ERROR_SUCCESS: i32 = 0;
const ERROR_MORE_DATA: i32 = 234;
const ERROR_NO_MORE_ITEMS: i32 = 259;
const REG_SZ: u32 = 1;
const REG_EXPAND_SZ: u32 = 2;

#[link(name = "advapi32")]
extern "system" {
    fn RegOpenKeyExW(hkey: Hkey, subkey: *const u16, options: u32, sam: u32, result: *mut Hkey) -> i32;
    fn RegEnumKeyExW(
        hkey: Hkey,
        index: u32,
        name: *mut u16,
        name_len: *mut u32,
        reserved: *mut u32,
        class: *mut u16,
        class_len: *mut u32,
        last_write: *mut c_void,
    ) -> i32;
    fn RegQueryValueExW(hkey: Hkey, value_name: *const u16, reserved: *mut u32, ty: *mut u32, data: *mut u8, data_len: *mut u32) -> i32;
    fn RegCloseKey(hkey: Hkey) -> i32;
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

struct RegKey(Hkey);

impl RegKey {
    fn open(subkey: &str) -> Option<RegKey> {
        let w = wide(subkey);
        let mut h: Hkey = ptr::null_mut();
        let r = unsafe { RegOpenKeyExW(HKEY_LOCAL_MACHINE, w.as_ptr(), 0, KEY_READ | KEY_WOW64_64KEY, &mut h) };
        if r == ERROR_SUCCESS && !h.is_null() {
            Some(RegKey(h))
        } else {
            None
        }
    }

    fn enum_subkeys(&self) -> Vec<String> {
        let mut out = Vec::new();
        for idx in 0u32..512 {
            let mut buf = [0u16; 256];
            let mut len = buf.len() as u32;
            let r = unsafe {
                RegEnumKeyExW(
                    self.0,
                    idx,
                    buf.as_mut_ptr(),
                    &mut len,
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                )
            };
            if r == ERROR_NO_MORE_ITEMS {
                break;
            }
            if r != ERROR_SUCCESS && r != ERROR_MORE_DATA {
                break;
            }
            out.push(String::from_utf16_lossy(&buf[..len as usize]));
        }
        out
    }

    fn query_string(&self, value: Option<&str>) -> Option<String> {
        let vw = value.map(wide);
        let name_ptr = match &vw {
            Some(v) => v.as_ptr(),
            None => ptr::null(),
        };
        let mut ty = 0u32;
        let mut size = 0u32;
        let r = unsafe { RegQueryValueExW(self.0, name_ptr, ptr::null_mut(), &mut ty, ptr::null_mut(), &mut size) };
        if r != ERROR_SUCCESS && r != ERROR_MORE_DATA {
            return None;
        }
        if ty != REG_SZ && ty != REG_EXPAND_SZ {
            return None;
        }
        let mut data = vec![0u8; size as usize + 2];
        let mut sz = data.len() as u32;
        let r2 = unsafe { RegQueryValueExW(self.0, name_ptr, ptr::null_mut(), &mut ty, data.as_mut_ptr(), &mut sz) };
        if r2 != ERROR_SUCCESS {
            return None;
        }
        let units: Vec<u16> = data[..(sz as usize).min(data.len())]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        let end = units.iter().position(|c| *c == 0).unwrap_or(units.len());
        Some(String::from_utf16_lossy(&units[..end]))
    }
}

impl Drop for RegKey {
    fn drop(&mut self) {
        unsafe {
            RegCloseKey(self.0);
        }
    }
}

#[derive(Clone, Debug)]
pub struct RegisteredDriver {
    pub key_name: String,
    pub description: String,
    pub clsid: String,
    pub guid: Guid,
}

/// Lista os drivers ASIO de 64 bits registrados (HKLM\SOFTWARE\ASIO).
pub fn list_registered_drivers() -> Vec<RegisteredDriver> {
    let mut out = Vec::new();
    let Some(root) = RegKey::open("SOFTWARE\\ASIO") else {
        return out;
    };
    for name in root.enum_subkeys() {
        let Some(k) = RegKey::open(&format!("SOFTWARE\\ASIO\\{}", name)) else {
            continue;
        };
        let clsid_raw = k.query_string(Some("CLSID")).or_else(|| k.query_string(None)).unwrap_or_default();
        let Some(guid) = parse_clsid(&clsid_raw) else {
            continue;
        };
        let description = k.query_string(Some("Description")).unwrap_or_else(|| name.clone());
        out.push(RegisteredDriver {
            key_name: name,
            description,
            clsid: crate::asio_ffi::format_clsid(&guid),
            guid,
        });
    }
    // Todos os drivers por igual, em ordem alfabética (como o REAPER).
    out.sort_by(|a, b| a.key_name.to_lowercase().cmp(&b.key_name.to_lowercase()));
    out
}

/// Caminho da DLL do driver (InprocServer32 do CLSID).
pub fn driver_dll_path(clsid: &str) -> Option<String> {
    let key = format!("SOFTWARE\\Classes\\CLSID\\{}\\InprocServer32", clsid.trim());
    let k = RegKey::open(&key)?;
    let raw = k.query_string(None)?;
    let cleaned = raw.trim().trim_matches('"').trim().to_string();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

/// Arquitetura da DLL PE (x64, x86, arm64 ou desconhecida).
pub fn pe_arch(path: &str) -> &'static str {
    let Ok(mut f) = File::open(path) else {
        return "missing";
    };
    let mut dos = [0u8; 64];
    if f.read_exact(&mut dos).is_err() {
        return "unknown";
    }
    if &dos[0..2] != b"MZ" {
        return "unknown";
    }
    let e_lfanew = u32::from_le_bytes([dos[0x3C], dos[0x3D], dos[0x3E], dos[0x3F]]) as u64;
    if f.seek(SeekFrom::Start(e_lfanew)).is_err() {
        return "unknown";
    }
    let mut hdr = [0u8; 6];
    if f.read_exact(&mut hdr).is_err() || &hdr[0..4] != b"PE\0\0" {
        return "unknown";
    }
    match u16::from_le_bytes([hdr[4], hdr[5]]) {
        0x8664 => "x64",
        0x014c => "x86",
        0xAA64 => "arm64",
        _ => "unknown",
    }
}

/// Localiza um driver pela CLSID ou por parte do nome/chave (ex.: "realtek").
pub fn resolve_driver(query: &str, list: &[RegisteredDriver]) -> Option<RegisteredDriver> {
    let q = query.trim();
    if q.is_empty() {
        return None;
    }
    if let Some(g) = parse_clsid(q) {
        let want = crate::asio_ffi::format_clsid(&g);
        if let Some(d) = list.iter().find(|d| d.clsid.eq_ignore_ascii_case(&want)) {
            return Some(d.clone());
        }
        return Some(RegisteredDriver {
            key_name: want.clone(),
            description: want.clone(),
            clsid: want,
            guid: g,
        });
    }
    let ql = q.to_lowercase();
    let mut candidates: Vec<&RegisteredDriver> = list
        .iter()
        .filter(|d| d.clsid.eq_ignore_ascii_case(q) || d.key_name.to_lowercase() == ql || d.description.to_lowercase() == ql)
        .collect();
    if candidates.is_empty() {
        candidates = list
            .iter()
            .filter(|d| d.key_name.to_lowercase().contains(&ql) || d.description.to_lowercase().contains(&ql))
            .collect();
    }
    if candidates.is_empty() {
        return None;
    }
    Some(candidates[0].clone())
}

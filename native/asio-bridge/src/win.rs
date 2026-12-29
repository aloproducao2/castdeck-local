// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// Janela oculta + bomba de mensagens Win32 para o botão "ASIO Configuration…".
// O driver recebe um HWND de verdade no init() e controlPanel() roda na thread
// principal, que processa mensagens até a janela do painel ser fechada.
#![allow(dead_code)]

use std::ffi::c_void;
use std::ptr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::SystemTime;

pub type Hwnd = *mut c_void;
type Hinstance = *mut c_void;
type Hicon = *mut c_void;
type Hcursor = *mut c_void;
type Hbrush = *mut c_void;
type Hmenu = *mut c_void;
type Wparam = usize;
type Lparam = isize;
type Lresult = isize;

const WM_DESTROY: u32 = 0x0002;
const WM_CLOSE: u32 = 0x0010;
const WM_TIMER: u32 = 0x0113;
const PM_REMOVE: u32 = 0x0001;
const TIMER_ID_PANEL: usize = 1;
const TIMER_MS: u32 = 120;

/// Instante (ms desde a época) a partir do qual o pump pode encerrar se não houver janela visível.
static PUMP_DEADLINE_MS: AtomicU64 = AtomicU64::new(0);
/// Limite absoluto do pump (segurança contra painel que nunca fecha).
static PUMP_HARD_MS: AtomicU64 = AtomicU64::new(0);

#[repr(C)]
struct Point {
    x: i32,
    y: i32,
}

#[repr(C)]
struct Msg {
    hwnd: Hwnd,
    message: u32,
    wparam: Wparam,
    lparam: Lparam,
    time: u32,
    pt: Point,
    lprivate: u32,
}

#[repr(C)]
struct WndClassExW {
    cb_size: u32,
    style: u32,
    lpfn_wnd_proc: Option<unsafe extern "system" fn(Hwnd, u32, Wparam, Lparam) -> Lresult>,
    cb_cls_extra: i32,
    cb_wnd_extra: i32,
    h_instance: Hinstance,
    h_icon: Hicon,
    h_cursor: Hcursor,
    hbr_background: Hbrush,
    lpsz_menu_name: *const u16,
    lpsz_class_name: *const u16,
    h_icon_sm: Hicon,
}

#[link(name = "user32")]
extern "system" {
    fn RegisterClassExW(wc: *const WndClassExW) -> u16;
    fn CreateWindowExW(
        ex_style: u32,
        class_name: *const u16,
        window_name: *const u16,
        style: u32,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        parent: Hwnd,
        menu: Hmenu,
        instance: Hinstance,
        param: *mut c_void,
    ) -> Hwnd;
    fn DefWindowProcW(hwnd: Hwnd, msg: u32, wparam: Wparam, lparam: Lparam) -> Lresult;
    fn DestroyWindow(hwnd: Hwnd) -> i32;
    fn GetMessageW(msg: *mut Msg, hwnd: Hwnd, min: u32, max: u32) -> i32;
    fn PeekMessageW(msg: *mut Msg, hwnd: Hwnd, min: u32, max: u32, remove: u32) -> i32;
    fn TranslateMessage(msg: *const Msg) -> i32;
    fn DispatchMessageW(msg: *const Msg) -> Lresult;
    fn PostQuitMessage(code: i32);
    fn SetTimer(hwnd: Hwnd, id: usize, elapse: u32, func: *mut c_void) -> usize;
    fn KillTimer(hwnd: Hwnd, id: usize) -> i32;
    fn EnumWindows(cb: unsafe extern "system" fn(Hwnd, Lparam) -> i32, lparam: Lparam) -> i32;
    fn IsWindowVisible(hwnd: Hwnd) -> i32;
    fn GetWindowThreadProcessId(hwnd: Hwnd, pid: *mut u32) -> u32;
}

#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> Hinstance;
    fn GetCurrentProcessId() -> u32;
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn zero_msg() -> Msg {
    unsafe { std::mem::MaybeUninit::<Msg>::zeroed().assume_init() }
}

unsafe extern "system" fn enum_visible_proc(hwnd: Hwnd, lparam: Lparam) -> i32 {
    let count = &mut *(lparam as *mut u32);
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, &mut pid);
    if pid == GetCurrentProcessId() && IsWindowVisible(hwnd) != 0 {
        *count += 1;
        return 0; // já achou uma janela visível: interrompe a enumeração
    }
    1
}

/// Existe alguma janela visível pertencente a este processo? (inclui janelas criadas
/// em outras threads pelo próprio driver, como painéis modais/modeless).
pub fn process_has_visible_window() -> bool {
    let mut count = 0u32;
    unsafe {
        EnumWindows(enum_visible_proc, &mut count as *mut u32 as Lparam);
    }
    count > 0
}

unsafe extern "system" fn wnd_proc(hwnd: Hwnd, msg: u32, wparam: Wparam, lparam: Lparam) -> Lresult {
    match msg {
        WM_TIMER => {
            if wparam == TIMER_ID_PANEL {
                let now = now_ms();
                let deadline = PUMP_DEADLINE_MS.load(Ordering::Relaxed);
                let hard = PUMP_HARD_MS.load(Ordering::Relaxed);
                if now >= hard || (now >= deadline && !process_has_visible_window()) {
                    // Encerra apenas o pump: a janela oculta continua válida para um próximo
                    // "ASIO Configuration…" e para o HWND do driver até o fim do processo.
                    KillTimer(hwnd, TIMER_ID_PANEL);
                    PostQuitMessage(0);
                }
            }
            0
        }
        WM_CLOSE => {
            DestroyWindow(hwnd);
            0
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

/// Janela oculta usada como HWND do driver (sysHandle do init) e dona do timer do pump.
pub struct HiddenWindow {
    hwnd: Hwnd,
}

impl HiddenWindow {
    pub fn new(title: &str) -> Option<HiddenWindow> {
        let class_w = wide("CastDeckAsioHiddenWnd");
        let title_w = wide(title);
        unsafe {
            let hinst = GetModuleHandleW(ptr::null());
            let wc = WndClassExW {
                cb_size: std::mem::size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: Some(wnd_proc),
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance: hinst,
                h_icon: ptr::null_mut(),
                h_cursor: ptr::null_mut(),
                hbr_background: ptr::null_mut(),
                lpsz_menu_name: ptr::null(),
                lpsz_class_name: class_w.as_ptr(),
                h_icon_sm: ptr::null_mut(),
            };
            // Se a classe já existir (segunda janela no mesmo processo), o CreateWindowExW continua válido.
            let _ = RegisterClassExW(&wc);
            // style 0 = janela oculta (IsWindowVisible == false): não conta como painel aberto.
            let hwnd = CreateWindowExW(
                0,
                class_w.as_ptr(),
                title_w.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                ptr::null_mut(),
                ptr::null_mut(),
                hinst,
                ptr::null_mut(),
            );
            if hwnd.is_null() {
                None
            } else {
                Some(HiddenWindow { hwnd })
            }
        }
    }

    pub fn hwnd(&self) -> Hwnd {
        self.hwnd
    }
}

impl Drop for HiddenWindow {
    fn drop(&mut self) {
        if !self.hwnd.is_null() {
            unsafe {
                let _ = DestroyWindow(self.hwnd);
            }
            self.hwnd = ptr::null_mut();
        }
    }
}

/// Processa mensagens pendentes sem bloquear (chamado no loop principal do engine).
pub fn pump_messages_nonblocking() {
    let mut msg = zero_msg();
    unsafe {
        while PeekMessageW(&mut msg, ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
            if msg.message == 0x0012 {
                // WM_QUIT
                break;
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

/// Bombeia mensagens até não existir nenhuma janela visível deste processo (o painel fechou).
/// `grace_ms` é o tempo mínimo antes de concluir que nenhum painel abriu; `hard_ms` é o limite total.
pub fn pump_until_no_panels(hwnd: Hwnd, grace_ms: u64, hard_ms: u64) {
    if hwnd.is_null() {
        return;
    }
    let now = now_ms();
    PUMP_DEADLINE_MS.store(now + grace_ms, Ordering::Relaxed);
    PUMP_HARD_MS.store(now + hard_ms, Ordering::Relaxed);
    unsafe {
        SetTimer(hwnd, TIMER_ID_PANEL, TIMER_MS, ptr::null_mut());
        let mut msg = zero_msg();
        loop {
            let r = GetMessageW(&mut msg, ptr::null_mut(), 0, 0);
            if r <= 0 {
                break;
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        KillTimer(hwnd, TIMER_ID_PANEL);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hidden_window_is_invisible_and_pump_ends_without_panels() {
        let w = HiddenWindow::new("CastDeck ASIO teste").expect("criar janela oculta");
        assert!(!w.hwnd().is_null());
        assert!(!process_has_visible_window(), "janela oculta não pode contar como painel visível");
        pump_messages_nonblocking();
        let t0 = std::time::Instant::now();
        pump_until_no_panels(w.hwnd(), 160, 3000);
        let took = t0.elapsed().as_millis();
        assert!(took >= 140 && took < 2500, "pump levou {} ms", took);
    }
}

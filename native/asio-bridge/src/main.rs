// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// castdeck-asio: bridge ASIO nativo do CastDeck Local para qualquer driver
// ASIO x64 instalado no Windows. O servidor Node conversa por stdin/stdout
// com frames binários (JSON + PCM f32le 48 kHz). Nenhum SDK proprietário é
// linkado: o driver ASIO é carregado por COM a partir do registro do Windows.
//
// Uso:
//   castdeck-asio version
//   castdeck-asio list [--json]
//   castdeck-asio info <clsid|nome> [--json]
//   castdeck-asio panel <clsid|nome>                (abre o "ASIO Configuration…" do driver)
//   castdeck-asio engine --clsid <clsid> [--rate 48000|0] [--buffer N] [--inputs all|0-3|0,1|none] [--outputs all|0-3|none]
mod asio_ffi;
mod convert;
mod engine;
mod json;
mod probe;
mod registry;
mod win;

use json::jstr;
use std::process::ExitCode;
use std::time::Instant;

const BRIDGE_VERSION: &str = env!("CARGO_PKG_VERSION");

fn print_version() {
    let arch = if cfg!(target_arch = "x86_64") { "x64" } else { std::env::consts::ARCH };
    println!(
        "{{\"name\":\"castdeck-asio\",\"version\":{},\"protocol\":1,\"arch\":{},\"os\":{}}}",
        jstr(BRIDGE_VERSION),
        jstr(arch),
        jstr(std::env::consts::OS)
    );
}

fn print_list(as_json: bool) {
    let drivers = registry::list_registered_drivers();
    if as_json {
        let items: Vec<String> = drivers.iter().map(probe::registry_entry_json).collect();
        println!("{{\"platform\":{},\"drivers\":[{}]}}", jstr(std::env::consts::OS), items.join(","));
        return;
    }
    if drivers.is_empty() {
        println!("Nenhum driver ASIO registrado em HKLM\\SOFTWARE\\ASIO.");
        return;
    }
    for d in &drivers {
        let dll = registry::driver_dll_path(&d.clsid).unwrap_or_default();
        let arch = if dll.is_empty() { "missing" } else { registry::pe_arch(&dll) };
        println!("{}\n  CLSID: {}\n  DLL:   {} ({})", d.key_name, d.clsid, if dll.is_empty() { "?" } else { &dll }, arch);
    }
}

/// Abre o painel de configuração do próprio driver ("ASIO Configuration…" do REAPER).
/// Cria uma janela oculta (HWND do init), chama controlPanel() e bombeia mensagens até
/// o painel visível ser fechado (seja modal, modeless na mesma thread ou em outra thread).
fn run_panel(args: &[String]) -> ExitCode {
    let query = args.iter().skip(1).find(|a| !a.starts_with("--")).cloned().unwrap_or_default();
    let list = registry::list_registered_drivers();
    let Some(reg) = registry::resolve_driver(&query, &list) else {
        println!("{{\"ok\":false,\"error\":{}}}", jstr(&format!("Driver ASIO não encontrado: {}", query)));
        return ExitCode::from(2);
    };
    let Some(window) = win::HiddenWindow::new("CastDeck ASIO (painel)") else {
        println!("{{\"ok\":false,\"clsid\":{},\"error\":{}}}", jstr(&reg.clsid), jstr("Não foi possível criar a janela de mensagens do painel ASIO."));
        return ExitCode::from(2);
    };
    let mut drv = match asio_ffi::AsioDriver::load(&reg.guid) {
        Ok(d) => d,
        Err(e) => {
            println!("{{\"ok\":false,\"clsid\":{},\"error\":{}}}", jstr(&reg.clsid), jstr(&e));
            return ExitCode::from(2);
        }
    };
    if !drv.init(window.hwnd()) {
        let mut msg = drv.error_message();
        if msg.is_empty() {
            msg = "O driver ASIO não inicializou (indisponível, em uso por outro programa ou sem dispositivo).".into();
        }
        println!("{{\"ok\":false,\"clsid\":{},\"error\":{}}}", jstr(&reg.clsid), jstr(&msg));
        return ExitCode::from(2);
    }
    let t0 = Instant::now();
    let rc = drv.control_panel();
    let took_ms = t0.elapsed().as_millis() as u64;
    if rc != asio_ffi::ASE_OK {
        let msg = format!("O driver não abriu o painel de configuração ({}).", asio_ffi::ase_name(rc));
        println!("{{\"ok\":false,\"clsid\":{},\"result\":{},\"error\":{}}}", jstr(&reg.clsid), jstr(&asio_ffi::ase_name(rc)), jstr(&msg));
        drv.exit();
        return ExitCode::from(3);
    }
    // Modal: controlPanel só retorna quando o painel fecha. Modeless (ou em outra thread):
    // retorna logo; o pump espera a janela visível aparecer e depois ser fechada.
    let grace = if took_ms > 900 { 150 } else { 1500 };
    win::pump_until_no_panels(window.hwnd(), grace, 30 * 60 * 1000);
    println!(
        "{{\"ok\":true,\"clsid\":{},\"driverName\":{},\"panelMs\":{}}}",
        jstr(&reg.clsid),
        jstr(&drv.driver_name()),
        t0.elapsed().as_millis()
    );
    drv.exit();
    ExitCode::SUCCESS
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(|s| s.as_str()).unwrap_or("");
    match cmd {
        "version" | "--version" | "-v" => {
            print_version();
            ExitCode::SUCCESS
        }
        "list" => {
            print_list(args.iter().any(|a| a == "--json"));
            ExitCode::SUCCESS
        }
        "info" => {
            let query = args.iter().skip(1).find(|a| !a.starts_with("--")).cloned().unwrap_or_default();
            let list = registry::list_registered_drivers();
            let Some(reg) = registry::resolve_driver(&query, &list) else {
                println!("{{\"ok\":false,\"error\":{}}}", jstr(&format!("Driver ASIO não encontrado: {}", query)));
                return ExitCode::from(2);
            };
            println!("{}", probe::probe_json(&reg));
            ExitCode::SUCCESS
        }
        "panel" => run_panel(&args),
        "engine" => engine::run_engine_cli(&args[1..]),
        _ => {
            eprintln!(
                "castdeck-asio {}\nUso:\n  castdeck-asio version\n  castdeck-asio list [--json]\n  castdeck-asio info <clsid|nome> [--json]\n  castdeck-asio panel <clsid|nome>\n  castdeck-asio engine --clsid <clsid> [--rate 48000|0] [--buffer N] [--inputs all|0-3|0,1|none] [--outputs all|0-3|none]",
                BRIDGE_VERSION
            );
            ExitCode::from(64)
        }
    }
}

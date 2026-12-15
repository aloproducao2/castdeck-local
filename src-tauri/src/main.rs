// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Lançador Desktop nativo do CastDeck em Rust.
// Substitui o antigo lançador C# (.NET Framework 4), oferecendo:
//   - Janela nativa em modo App dedicada (sem barras do navegador);
//   - Ícone oficial do CastDeck no executável e na bandeja;
//   - Notificação ao fechar a janela avisando que continua na bandeja;
//   - Menor consumo de RAM (~8 MB vs ~60 MB do runtime .NET);
//   - Gerenciamento de ciclo de vida seguro com Job Object no Windows.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod job;

use std::io::{Read, Write};
use std::net::{IpAddr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU16, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use muda::{Menu, MenuItem, MenuEvent};
use tray_icon::{TrayIconBuilder, TrayIconEvent, Icon, MouseButton, MouseButtonState};

// PIDs para encerrar explicitamente no "Sair" (além do Job Object, que pode não pegar
// processos já dentro de outro Job, ex.: iniciado por terminal/IDE).
static SERVER_PID: AtomicU32 = AtomicU32::new(0);
static BROWSER_PID: AtomicU32 = AtomicU32::new(0);
// HWND exato da janela do estúdio aberta pelo launcher. Evita confundir uma aba
// normal do navegador com a janela do app ao detectar o fechamento ou ao sair.
static STUDIO_HWND: AtomicIsize = AtomicIsize::new(0);
static WINDOW_WATCH_GEN: AtomicU32 = AtomicU32::new(0);

const DEFAULT_PORT: u16 = 3000;
static ACTIVE_PORT: AtomicU16 = AtomicU16::new(DEFAULT_PORT);

fn studio_url() -> String {
    format!("http://localhost:{}/", ACTIVE_PORT.load(Ordering::SeqCst))
}

fn check_health_on(port: u16) -> bool {
    health_body_on(port).map_or(false, |b| b.contains("\"app\":\"castdeck\"") && b.contains("\"exe\":"))
}

// Corpo do /api/health (para saber a VERSÃO do servidor que está naquela porta).
fn health_body_on(port: u16) -> Option<String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(400)));
    stream
        .write_all(b"GET /api/health HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
        .ok()?;
    let mut buf = [0u8; 2048];
    let mut total = 0;
    while total < buf.len() {
        match stream.read(&mut buf[total..]) {
            Ok(0) => break,
            Ok(n) => total += n,
            Err(_) => break,
        }
    }
    Some(String::from_utf8_lossy(&buf[..total]).to_string())
}

// A versão da build que este launcher carrega (a mesma do servidor embutido).
fn launcher_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

fn health_version_on(port: u16) -> Option<String> {
    health_field_on(port, "version")
}

fn health_field_on(port: u16, field: &str) -> Option<String> {
    let body = health_body_on(port)?;
    let key = format!("\"{}\":\"", field);
    let i = body.find(&key)? + key.len();
    let rest = &body[i..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

// O servidor naquela porta é DESTA build? Servidor SEM identidade de build é de uma build anterior
// (todas as novas mandam `build` no /api/health) — e aí não pode ser reaproveitado: ele serve a
// interface antiga e o app pareceria "não atualizado".
fn server_is_ours(port: u16) -> bool {
    match health_field_on(port, "build") {
        Some(b) if !b.is_empty() => b == build_id(),
        _ => false,
    }
}

fn select_free_port() -> u16 {
    const CANDIDATES: [u16; 7] = [3000, 3480, 3001, 3002, 3003, 3004, 3005];
    for p in CANDIDATES {
        if !is_port_busy_anywhere(p) {
            ACTIVE_PORT.store(p, Ordering::SeqCst);
            return p;
        }
    }
    ACTIVE_PORT.store(DEFAULT_PORT, Ordering::SeqCst);
    DEFAULT_PORT
}

fn check_health() -> bool {
    check_health_on(ACTIVE_PORT.load(Ordering::SeqCst))
}

fn is_port_busy_anywhere(port: u16) -> bool {
    let v4 = SocketAddr::from(([127, 0, 0, 1], port));
    if TcpStream::connect_timeout(&v4, Duration::from_millis(180)).is_ok() {
        return true;
    }
    let v6 = SocketAddr::new(IpAddr::V6(Ipv6Addr::LOCALHOST), port);
    if TcpStream::connect_timeout(&v6, Duration::from_millis(180)).is_ok() {
        return true;
    }
    TcpListener::bind(("0.0.0.0", port)).is_err()
}

fn select_server_port() -> u16 {
    const CANDIDATES: [u16; 7] = [3000, 3480, 3001, 3002, 3003, 3004, 3005];
    // 1) só reaproveita um servidor da MESMA versão (build desta exe)
    for p in CANDIDATES {
        if server_is_ours(p) {
            ACTIVE_PORT.store(p, Ordering::SeqCst);
            return p;
        }
    }
    // 2) qualquer outra porta livre
    for p in CANDIDATES {
        if !is_port_busy_anywhere(p) {
            ACTIVE_PORT.store(p, Ordering::SeqCst);
            return p;
        }
    }
    ACTIVE_PORT.store(DEFAULT_PORT, Ordering::SeqCst);
    DEFAULT_PORT
}

fn get_app_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            return PathBuf::from(local_app_data).join("CastDeck");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join("Library/Application Support/CastDeck");
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
            if !xdg.is_empty() {
                return PathBuf::from(xdg).join("CastDeck");
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join(".local/share/CastDeck");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join(".castdeck");
    }
    PathBuf::from(".").join("CastDeck")
}

fn get_recordings_dir() -> PathBuf {
    #[cfg(windows)]
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).ok();
    #[cfg(not(windows))]
    let home = std::env::var("HOME").ok();

    let rec = if let Some(h) = home.filter(|s| !s.is_empty()) {
        #[cfg(target_os = "macos")]
        let sub = "Movies";
        #[cfg(not(target_os = "macos"))]
        let sub = "Videos";
        PathBuf::from(h).join(sub).join("CastDeck")
    } else {
        get_app_dir().join("recordings")
    };
    if !rec.exists() {
        let _ = std::fs::create_dir_all(&rec);
    }
    rec
}

fn get_logs_dir() -> PathBuf {
    let data = get_app_dir();
    let logs = data.join("logs");
    if !logs.exists() {
        let _ = std::fs::create_dir_all(&logs);
    }
    logs
}

// Caminho do registro do servidor desta instância (PID + executável).
fn server_pid_file() -> PathBuf {
    get_app_dir().join("app").join("server.pid")
}

fn write_server_pid(pid: u32, exe: &std::path::Path) {
    let _ = std::fs::create_dir_all(get_app_dir().join("app"));
    let _ = std::fs::write(server_pid_file(), format!("{}\n{}", pid, exe.display()));
}

fn clear_server_pid() {
    let _ = std::fs::remove_file(server_pid_file());
}

/// Encerra SOMENTE o servidor que esta instalação registrou (e que ainda aponta para a nossa pasta).
/// Encerra SOMENTE o servidor que esta instalação registrou (e que ainda aponta para a nossa pasta).
/// Antes daqui saia um taskkill /IM castdeck-server-embedded*.exe, que alem de matar processos de
/// outra instalação é exatamente o tipo de comportamento (matar processos em massa) que antivírus
/// classificam como suspeito.
///
/// Arquivos de servidor de versões antigas (e o modelo antigo "castdeck-server-embedded-*.exe")
/// acumulavam ~190 MB por versão em app/. Aqui a limpeza roda depois de encerrar o órfão: apagar as
/// versões que não são a atual some do disco (e da memória do antivírus).
fn cleanup_old_server_files() {
    let app = get_app_dir().join("app");
    let atual = env!("CARGO_PKG_VERSION");
    let Ok(entradas) = std::fs::read_dir(&app) else {
        return;
    };
    for e in entradas.flatten() {
        let caminho = e.path();
        let nome = e.file_name().to_string_lossy().to_lowercase();
        // modelo antigo: castdeck-server-embedded-<versao>-<hash>.exe (+ .sig)
        if nome.starts_with("castdeck-server-embedded") {
            let _ = std::fs::remove_file(&caminho);
            continue;
        }
        // pastas de outras versões (mantém a atual)
        if caminho.is_dir() && nome != atual.to_lowercase() && nome.starts_with("1.") {
            let _ = std::fs::remove_dir_all(&caminho);
        }
    }
}

fn kill_orphan_servers() {
    let registro = server_pid_file();
    let Ok(txt) = std::fs::read_to_string(&registro) else {
        return;
    };
    let mut linhas = txt.lines();
    let pid: u32 = linhas.next().unwrap_or("").trim().parse().unwrap_or(0);
    let exe = linhas.next().unwrap_or("").trim().to_string();
    let nosso = exe.to_lowercase().contains("castdeck") && exe.to_lowercase().contains("app");
    if pid != 0 && nosso {
        kill_pid(pid);
    }
    let _ = std::fs::remove_file(&registro);
}

/// Encerra o lançador anterior que ficou preso (só o PID registrado por ele).
/// Não usa mais taskkill por nome de imagem: matar "todo CastDeck.exe" derrubava a instalação
/// instalada quando o usuário abria o portátil, e é comportamento de malware aos olhos do AV.
fn kill_other_castdeck_processes() {
    let lock_path = get_app_dir().join("launcher.pid");
    if let Ok(raw) = std::fs::read_to_string(&lock_path) {
        if let Ok(pid) = raw.trim().parse::<u32>() {
            if pid != 0 && pid != std::process::id() {
                kill_pid(pid);
            }
        }
    }
    let _ = std::fs::remove_file(lock_path);
    kill_orphan_servers();
}

#[cfg(windows)]
fn ensure_studio_window_visible() -> bool {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextW, IsIconic, IsWindowVisible, SetForegroundWindow,
        ShowWindow, SW_RESTORE, SW_SHOW,
    };

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut cls_buf = [0u16; 128];
        let cls_len = GetClassNameW(hwnd, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
        if cls_len <= 0 {
            return 1;
        }
        let cls = std::ffi::OsString::from_wide(&cls_buf[..cls_len as usize])
            .to_string_lossy()
            .to_string();
        if !cls.starts_with("Chrome_WidgetWin") {
            return 1;
        }
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if len > 0 {
            let title = std::ffi::OsString::from_wide(&buf[..len as usize])
                .to_string_lossy()
                .to_string();
            if title.contains("CastDeck") {
                if IsIconic(hwnd) != 0 {
                    ShowWindow(hwnd, SW_RESTORE);
                } else {
                    ShowWindow(hwnd, SW_SHOW);
                }
                SetForegroundWindow(hwnd);
                STUDIO_HWND.store(hwnd as isize, Ordering::SeqCst);
                let found = &mut *(lparam as *mut bool);
                *found = true;
            }
        }
        1
    }

    let mut found = false;
    unsafe {
        EnumWindows(Some(enum_cb), &mut found as *mut bool as LPARAM);
    }
    found
}

#[cfg(windows)]
fn is_studio_window_open() -> bool {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextW, IsWindow, IsWindowVisible,
    };

    // Se já sabemos qual HWND foi aberto pelo launcher, ele manda. Assim uma aba
    // normal do navegador com “CastDeck” no título não impede o modal de fechamento.
    let salvo = STUDIO_HWND.load(Ordering::SeqCst);
    if salvo != 0 {
        let h = salvo as HWND;
        unsafe {
            if IsWindow(h) != 0 && IsWindowVisible(h) != 0 {
                return true;
            }
        }
        STUDIO_HWND.store(0, Ordering::SeqCst);
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut cls_buf = [0u16; 128];
        let cls_len = GetClassNameW(hwnd, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
        if cls_len <= 0 {
            return 1;
        }
        let cls = std::ffi::OsString::from_wide(&cls_buf[..cls_len as usize])
            .to_string_lossy()
            .to_string();
        if !cls.starts_with("Chrome_WidgetWin") {
            return 1;
        }
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if len > 0 {
            let title = std::ffi::OsString::from_wide(&buf[..len as usize])
                .to_string_lossy()
                .to_string();
            if title.contains("CastDeck") {
                STUDIO_HWND.store(hwnd as isize, Ordering::SeqCst);
                let found = &mut *(lparam as *mut bool);
                *found = true;
                return 0;
            }
        }
        1
    }

    let mut found = false;
    unsafe {
        EnumWindows(Some(enum_cb), &mut found as *mut bool as LPARAM);
    }
    found
}

#[cfg(windows)]
fn close_studio_windows() {
    use std::os::windows::ffi::OsStringExt;

    // Fecha só a janela que o launcher abriu. Nunca mata o processo do navegador:
    // ele pode compartilhar processo com janelas normais do usuário.
    let salvo = STUDIO_HWND.load(Ordering::SeqCst);
    if salvo != 0 {
        let h = salvo as HWND;
        unsafe {
            if IsWindow(h) != 0 {
                PostMessageW(h, WM_CLOSE, 0, 0);
                STUDIO_HWND.store(0, Ordering::SeqCst);
                return;
            }
        }
        STUDIO_HWND.store(0, Ordering::SeqCst);
    }
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextW, IsWindow, IsWindowVisible, PostMessageW, WM_CLOSE,
    };

    unsafe extern "system" fn enum_cb(hwnd: HWND, _lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut cls_buf = [0u16; 128];
        let cls_len = GetClassNameW(hwnd, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
        if cls_len <= 0 {
            return 1;
        }
        let cls = std::ffi::OsString::from_wide(&cls_buf[..cls_len as usize])
            .to_string_lossy()
            .to_string();
        if !cls.starts_with("Chrome_WidgetWin") {
            return 1;
        }
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if len > 0 {
            let title = std::ffi::OsString::from_wide(&buf[..len as usize])
                .to_string_lossy()
                .to_string();
            if title.contains("CastDeck") {
                PostMessageW(hwnd, WM_CLOSE, 0, 0);
            }
        }
        1
    }

    unsafe {
        EnumWindows(Some(enum_cb), 0);
    }
}

// Identidade desta build (versão + tamanho + hash dos bytes do servidor embutido).
// Vai como CASTDECK_BUILD_ID para o servidor e aparece no /api/health: assim o app novo reconhece um
// servidor órfão de OUTRA build mesmo quando a versão é a mesma (antes ele reaproveitava o antigo e a
// interface parecia não atualizada).
fn build_id() -> &'static str {
    static BUILD_ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    BUILD_ID.get_or_init(|| {
        #[cfg(feature = "embedded-server")]
        {
            static SERVER_BYTES: &[u8] = include_bytes!("../server.bin");
            let n = SERVER_BYTES.len();
            let mut h: u64 = 0xcbf29ce484222325;
            let step = (n / 1024).max(1);
            let mut i = 0;
            while i < n {
                h ^= SERVER_BYTES[i] as u64;
                h = h.wrapping_mul(0x100000001b3);
                i += step;
            }
            format!("{}:{}:{:x}", env!("CARGO_PKG_VERSION"), n, h)
        }
        #[cfg(not(feature = "embedded-server"))]
        {
            format!("{}:0:0", env!("CARGO_PKG_VERSION"))
        }
    })
}

fn get_embedded_server_path() -> Option<PathBuf> {
    #[cfg(feature = "embedded-server")]
    {
        static SERVER_BYTES: &[u8] = include_bytes!("../server.bin");
        // app/<versão>/castdeck-server.exe: nome fixo e pasta que diz o que é (antes era
        // castdeck-server-embedded-<versão>-<hash>.exe na raiz de app/, nome que muda a cada build e
        // parece "dropper" tanto para o usuário quanto para o antivírus).
        let app_dir = get_app_dir().join("app").join(env!("CARGO_PKG_VERSION"));
        let _ = std::fs::create_dir_all(&app_dir);
        #[cfg(windows)]
        let exe_base = "castdeck-server";
        #[cfg(not(windows))]
        let exe_base = "castdeck-server";

        // Assinatura simples (tamanho + versão + amostra distribuída) para garantir regravação em builds novos
        let sig = {
            let n = SERVER_BYTES.len();
            let mut h: u64 = 0xcbf29ce484222325;
            let step = (n / 1024).max(1);
            let mut i = 0;
            while i < n {
                h ^= SERVER_BYTES[i] as u64;
                h = h.wrapping_mul(0x100000001b3);
                i += step;
            }
            format!("{}:{}:{}", env!("CARGO_PKG_VERSION"), n, h)
        };
        // Nome do arquivo com versão + hash: duas builds diferentes (instalada e portátil) NÃO disputam o
        // mesmo arquivo — antes uma sobrescrevia a outra/ficava travada (EBUSY) e o servidor antigo continuava
        // rodando e servindo a interface velha.
        let tag = sig.rsplit(':').next().unwrap_or("0").to_string();
        let tag8: String = tag.chars().rev().take(8).collect::<String>().chars().rev().collect();
        // o hash continua no arquivo .sig (controle de atualização), não no nome
        let _ = tag8;
        #[cfg(windows)]
        let exe_name = format!("{}.exe", exe_base);
        #[cfg(not(windows))]
        let exe_name = exe_base.to_string();
        let target_exe = app_dir.join(&exe_name);
        let sig_file = app_dir.join(format!("{}.sig", exe_name));

        let same_size = std::fs::metadata(&target_exe).map_or(false, |m| m.len() == SERVER_BYTES.len() as u64);
        let same_sig = std::fs::read_to_string(&sig_file).map_or(false, |s| s.trim() == sig);
        let needs_write = !(same_size && same_sig);

        if needs_write {
            if std::fs::write(&target_exe, SERVER_BYTES).is_err() {
                kill_orphan_servers();
                std::thread::sleep(Duration::from_millis(400));
                if std::fs::write(&target_exe, SERVER_BYTES).is_ok() {
                    let _ = std::fs::write(&sig_file, &sig);
                }
            } else {
                let _ = std::fs::write(&sig_file, &sig);
            }
        }
        #[cfg(unix)]
        if target_exe.exists() {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&target_exe, std::fs::Permissions::from_mode(0o755));
        }
        if target_exe.exists() {
            let leia = app_dir.join("LEIA-ME.txt");
            if !leia.exists() {
                let _ = std::fs::write(
                    &leia,
                    "CastDeck Local - servidor local\r\n\
\r\n\
Este arquivo \"castdeck-server.exe\" e o servidor do proprio CastDeck (interface + streaming),\r\n\
extraido do executavel que voce baixou em https://cast.flue.live. Ele NAO e instalado como servico\r\n\
e some quando voce desinstala/remove a pasta de dados.\r\n\
\r\n\
Se o seu antivirus isolar este arquivo: adicione a pasta do CastDeck nas exclusoes.\r\n\
SHA-256 dos binarios publicados: https://cast.flue.live/downloads.html\r\n",
                );
            }
            return Some(target_exe);
        }
    }
    None
}

fn spawn_server(job: &Option<job::ProcessJob>) -> Option<Child> {
    let mut port = select_server_port();
    if check_health_on(port) && server_is_ours(port) {
        println!("CastDeck Server {} já está ativo na porta {}.", launcher_version(), port);
        return None;
    }
    if check_health_on(port) {
        // Servidor de OUTRA build (instalação antiga/órfã) segurando a porta: ela serviria a interface
        // antiga e o app pareceria desatualizado. Encerra e sobe o desta exe.
        println!(
            "Servidor de outra versão na porta {} ({:?}); encerrando para usar a {}.",
            port,
            health_version_on(port),
            launcher_version()
        );
        kill_orphan_servers();
        for _ in 0..25 {
            std::thread::sleep(Duration::from_millis(100));
            if !check_health_on(port) {
                break;
            }
        }
        if check_health_on(port) || is_port_busy_anywhere(port) {
            port = select_free_port();
        }
        ACTIVE_PORT.store(port, Ordering::SeqCst);
    }

    let current_exe = std::env::current_exe().unwrap_or_default();
    let base_dir = current_exe.parent().unwrap_or(std::path::Path::new("."));
    
    let mut candidates = Vec::new();
    if let Some(embedded) = get_embedded_server_path() {
        candidates.push(embedded);
    }
    candidates.push(base_dir.join("castdeck-server.exe"));
    candidates.push(base_dir.join("castdeck-server"));
    candidates.push(base_dir.join("server.exe"));
    candidates.push(base_dir.join("server/index.js"));
    candidates.push(PathBuf::from("server/index.js"));

    for candidate in &candidates {
        if candidate.exists() {
            let mut cmd = if candidate.extension().map_or(false, |ext| ext == "js") {
                let mut c = Command::new("node");
                c.arg(candidate);
                c
            } else {
                Command::new(candidate)
            };

            cmd.env("NO_OPEN", "1");
            cmd.env("CASTDECK_LAUNCHER", "1");
            cmd.env("PORT", port.to_string());
            // identidade desta build: o servidor devolve no /api/health e o launcher usa para não
            // reaproveitar servidor órfão de outra build
            cmd.env("CASTDECK_BUILD_ID", build_id());
            if let Ok(exe) = std::env::current_exe() {
                cmd.env("CASTDECK_EXE", exe);
            }

            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            // Diagnóstico essencial no instalador: o servidor roda sem console;
            // sem gravar stdout/stderr, "travou na bandeja" não deixa rastro.
            let log_path = get_logs_dir().join("server.log");
            if let Ok(log) = std::fs::File::create(&log_path) {
                if let Ok(err) = log.try_clone() {
                    cmd.stdout(Stdio::from(log));
                    cmd.stderr(Stdio::from(err));
                }
            }

            if let Ok(child) = cmd.spawn() {
                SERVER_PID.store(child.id(), Ordering::SeqCst);
                write_server_pid(child.id(), &candidate);
                #[cfg(windows)]
                {
                    if let Some(j) = job {
                        use std::os::windows::io::AsRawHandle;
                        j.assign_process(child.as_raw_handle() as _);
                    }
                }
                return Some(child);
            }
        }
    }

    None
}

fn wait_for_server(max_attempts: usize) -> bool {
    for _ in 0..max_attempts {
        if check_health() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    false
}

fn find_app_browser() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let pf86 = std::env::var("ProgramFiles(x86)").unwrap_or_default();
        let pf = std::env::var("ProgramFiles").unwrap_or_default();
        let lad = std::env::var("LOCALAPPDATA").unwrap_or_default();

        let candidates = [
            PathBuf::from(&pf86).join(r"Microsoft\Edge\Application\msedge.exe"),
            PathBuf::from(&pf).join(r"Microsoft\Edge\Application\msedge.exe"),
            PathBuf::from(&lad).join(r"Microsoft\Edge\Application\msedge.exe"),
            PathBuf::from(&pf).join(r"Google\Chrome\Application\chrome.exe"),
            PathBuf::from(&pf86).join(r"Google\Chrome\Application\chrome.exe"),
            PathBuf::from(&lad).join(r"Google\Chrome\Application\chrome.exe"),
            PathBuf::from(&pf).join(r"BraveSoftware\Brave-Browser\Application\brave.exe"),
        ];

        for c in &candidates {
            if c.exists() {
                return Some(c.clone());
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        let apps = [
            "Google Chrome.app/Contents/MacOS/Google Chrome",
            "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "Chromium.app/Contents/MacOS/Chromium",
            "Brave Browser.app/Contents/MacOS/Brave Browser",
            "Vivaldi.app/Contents/MacOS/Vivaldi",
        ];
        let mut roots = vec![PathBuf::from("/Applications")];
        if let Ok(home) = std::env::var("HOME") {
            roots.push(PathBuf::from(home).join("Applications"));
        }
        for root in roots {
            for app in apps {
                let c = root.join(app);
                if c.is_file() {
                    return Some(c);
                }
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        let bins = [
            "google-chrome",
            "google-chrome-stable",
            "microsoft-edge",
            "microsoft-edge-stable",
            "chromium",
            "chromium-browser",
            "brave-browser",
            "vivaldi",
        ];
        let mut dirs: Vec<PathBuf> = std::env::var("PATH")
            .unwrap_or_default()
            .split(':')
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .collect();
        for std_dir in ["/usr/bin", "/usr/local/bin", "/snap/bin"] {
            dirs.push(PathBuf::from(std_dir));
        }
        for d in dirs {
            for b in bins {
                let c = d.join(b);
                if c.is_file() {
                    return Some(c);
                }
            }
        }
    }
    None
}

fn open_studio_window(_job: &Option<job::ProcessJob>, quitting: Arc<AtomicBool>) -> Option<Child> {
    let url = studio_url();
    if let Some(browser_exe) = find_app_browser() {
        let profile_dir = get_app_dir().join("window");
        let _ = std::fs::create_dir_all(&profile_dir);

        let mut cmd = Command::new(browser_exe);
        cmd.arg(format!("--app={}", url));
        cmd.arg(format!("--user-data-dir={}", profile_dir.display()));
        cmd.arg("--new-window");
        cmd.arg("--no-first-run");
        cmd.arg("--no-default-browser-check");
        cmd.arg("--disable-background-mode");
        // Manter mídia/WebRTC vivos quando a janela está minimizada, coberta por
        // outro app ou perde o foco. O ticker do compositor já roda em Worker;
        // estas flags evitam o restante do navegador de estrangular a página.
        cmd.arg("--disable-background-timer-throttling");
        cmd.arg("--disable-renderer-backgrounding");
        cmd.arg("--disable-backgrounding-occluded-windows");
        cmd.arg("--disable-background-media-suspend");
        cmd.arg("--disable-features=Translate,msEdgeStartupBoost,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling");
        cmd.arg("--window-size=1440,900");
        cmd.arg("--window-position=60,40");

        if let Ok(child) = cmd.spawn() {
            let browser_pid = child.id();
            BROWSER_PID.store(browser_pid, Ordering::SeqCst);
            // NÃO colocar o navegador no Job Object do launcher: se o Edge/Chrome
            // compartilhar o processo com janelas normais, fechar o CastDeck mataria
            // todas elas. A janela dedicada é fechada por HWND (close_studio_windows).

            // Garante visibilidade inicial e acompanha o ciclo real da janela.
            // No Edge/Chrome com instância em segundo plano, `cmd.spawn()` pode devolver controle ao
            // processo principal e encerrar `child` em ~200 ms com a janela recém-aberta na tela;
            // por isso monitoramos a presença real da janela `CastDeck` em vez de só `child.wait()`.
            std::thread::spawn(move || {
                for _ in 0..25 {
                    std::thread::sleep(Duration::from_millis(200));
                    #[cfg(windows)]
                    if ensure_studio_window_visible() {
                        break;
                    }
                }
            });
            let q = quitting.clone();
            let watch_gen = WINDOW_WATCH_GEN.fetch_add(1, Ordering::SeqCst) + 1;
            std::thread::spawn(move || {
                #[cfg(windows)]
                {
                    let mut child = child;
                    let mut saw_window = false;
                    for _ in 0..50 {
                        if q.load(Ordering::SeqCst) || WINDOW_WATCH_GEN.load(Ordering::SeqCst) != watch_gen {
                            let _ = child.wait();
                            return;
                        }
                        if is_studio_window_open() {
                            saw_window = true;
                            break;
                        }
                        let _ = child.try_wait();
                        std::thread::sleep(Duration::from_millis(200));
                    }
                    if !saw_window {
                        let _ = child.wait();
                        let _ = BROWSER_PID.compare_exchange(browser_pid, 0, Ordering::SeqCst, Ordering::SeqCst);
                        return;
                    }
                    // A janela do Edge pode sumir por alguns instantes enquanto a página
                    // inicial carrega/redireciona. Só começa a vigiar o fechamento depois
                    // que ela ficou visível e estável por 2 s; qualquer ausência antes disso
                    // é tratada como carregamento, não como fechamento pelo usuário.
                    let mut stable = false;
                    let mut open_since = Instant::now();
                    let watch_started = Instant::now();
                    loop {
                        if q.load(Ordering::SeqCst) || WINDOW_WATCH_GEN.load(Ordering::SeqCst) != watch_gen {
                            return;
                        }
                        if is_studio_window_open() {
                            if !stable && open_since.elapsed() >= Duration::from_secs(2) {
                                stable = true;
                            }
                        } else {
                            if stable {
                                // Fechamento de verdade: confirma duas vezes antes do modal.
                                std::thread::sleep(Duration::from_millis(1200));
                                if !is_studio_window_open() {
                                    break;
                                }
                            }
                            open_since = Instant::now();
                        }
                        if !stable && watch_started.elapsed() >= Duration::from_secs(12) {
                            // Abriu e sumiu antes de estabilizar (ex.: navegador em IPC):
                            // não é fechamento do usuário; não mostra o modal.
                            return;
                        }
                        let _ = child.try_wait();
                        std::thread::sleep(Duration::from_millis(300));
                    }
                    let _ = BROWSER_PID.compare_exchange(browser_pid, 0, Ordering::SeqCst, Ordering::SeqCst);
                    if !q.load(Ordering::SeqCst) && WINDOW_WATCH_GEN.load(Ordering::SeqCst) == watch_gen {
                        prompt_after_window_close(q);
                    }
                }
                #[cfg(not(windows))]
                {
                    let _ = watch_gen;
                    let _ = child.wait();
                    let _ = BROWSER_PID.compare_exchange(browser_pid, 0, Ordering::SeqCst, Ordering::SeqCst);
                    if !q.load(Ordering::SeqCst) {
                        prompt_after_window_close(q);
                    }
                }
            });

            return None;
        }
    }

    // Fallback caso navegador não suporte modo app
    let _ = open::that(url);
    None
}

// Encerra um PID e a árvore dele (Edge/Chromium + servidor Node/FFmpeg). Silencioso se já morreu.
fn kill_pid(pid: u32) {
    if pid == 0 {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let mut cmd = Command::new("taskkill");
        cmd.args(["/PID", &pid.to_string(), "/T", "/F"]);
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill").args(["-9", &pid.to_string()]).status();
    }
}

// Fechou a janela (X): pergunta explicitamente se quer encerrar ou continuar na bandeja.
// Sim = encerra tudo; Não = mantém o servidor/tray e mostra o aviso. Evita que o cliente
// ache que fechou e abra outro CastDeck sem perceber que o anterior segue rodando.
fn prompt_after_window_close(quitting: Arc<AtomicBool>) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_SETFOREGROUND, MB_SYSTEMMODAL,
            MB_TOPMOST, MB_YESNO,
        };
        let texto: Vec<u16> = "A janela do CastDeck foi fechada.\n\nO CastDeck continua na bandeja do sistema para não derrubar a live.\n\nSim = encerrar o CastDeck agora\nNão = continuar na bandeja e abrir depois"
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let titulo: Vec<u16> = "CastDeck Local".encode_utf16().chain(Some(0)).collect();
        let r = unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                texto.as_ptr(),
                titulo.as_ptr(),
                MB_YESNO | MB_ICONQUESTION | MB_SYSTEMMODAL | MB_TOPMOST | MB_SETFOREGROUND | MB_DEFBUTTON2,
            )
        };
        if r == IDYES {
            quitting.store(true, Ordering::SeqCst);
            kill_pid(SERVER_PID.swap(0, Ordering::SeqCst));
            clear_server_pid();
            kill_orphan_servers();
            clear_launcher_pid();
            std::process::exit(0);
        }
        notify_tray_running();
        return;
    }
    #[cfg(not(windows))]
    {
        let _ = quitting;
        notify_tray_running();
    }
}

fn notify_tray_running() {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.SystemIcons]::Information
$n.Visible = $true
$n.ShowBalloonTip(5000, "CastDeck em segundo plano", "O aplicativo continua ativo na bandeja do sistema. Use 'Sair' pelo menu da bandeja para encerrar.", [System.Windows.Forms.ToolTipIcon]::Info)
Start-Sleep -Seconds 6
$n.Dispose()
"#;
        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", script]);
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("osascript")
            .args([
                "-e",
                r#"display notification "O aplicativo continua ativo na barra de menu. Use 'Sair do CastDeck' para encerrar." with title "CastDeck em segundo plano""#,
            ])
            .spawn();
    }
    #[cfg(target_os = "linux")]
    {
        let _ = Command::new("notify-send")
            .args([
                "CastDeck em segundo plano",
                "O aplicativo continua ativo na bandeja do sistema. Use 'Sair do CastDeck' para encerrar.",
            ])
            .spawn();
    }
}

fn get_app_icon() -> Icon {
    // Gerado de build/assets/icon-256.png em 32x32 RGBA (não é para editar este binário à mão).
    static ICON_BYTES: &[u8] = include_bytes!("../icon_32.rgba");
    Icon::from_rgba(ICON_BYTES.to_vec(), 32, 32).unwrap()
}

// Instância única: se o usuário abrir o atalho de novo com o app já na bandeja, NÃO cria
// um segundo lançador/ícone (o "Sair" de um deixava o outro vivo e a janela parecia reabrir).
fn clear_launcher_pid() {
    let _ = std::fs::remove_file(get_app_dir().join("launcher.pid"));
}

#[cfg(windows)]
fn acquire_single_instance() -> Option<windows_sys::Win32::Foundation::HANDLE> {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    unsafe {
        let name: Vec<u16> = "Local\\CastDeckLauncher\0".encode_utf16().collect();
        let handle = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
        if handle.is_null() {
            return Some(handle); // falha ao criar: segue sem trava (melhor abrir que travar)
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            CloseHandle(handle);
            return None;
        }
        // Registra o PID do lançador (Windows não tinha esse arquivo; sem ele o fallback
        // não conseguia encerrar a instância antiga e podia abrir dois servidores/bandejas).
        let dir = get_app_dir();
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join("launcher.pid"), std::process::id().to_string());
        Some(handle)
    }
}

#[cfg(not(windows))]
struct PidLock(PathBuf);

#[cfg(not(windows))]
impl Drop for PidLock {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

#[cfg(not(windows))]
fn acquire_single_instance() -> Option<PidLock> {
    let dir = get_app_dir();
    let _ = std::fs::create_dir_all(&dir);
    let lock = dir.join("launcher.pid");
    if let Ok(raw) = std::fs::read_to_string(&lock) {
        if let Ok(pid) = raw.trim().parse::<u32>() {
            if pid != 0 && pid != std::process::id() {
                if let Ok(st) = Command::new("kill").args(["-0", &pid.to_string()]).status() {
                    if st.success() {
                        return None;
                    }
                }
            }
        }
    }
    let _ = std::fs::write(&lock, std::process::id().to_string());
    Some(PidLock(lock))
}

#[cfg(not(windows))]
fn ensure_studio_window_visible() -> bool {
    false
}

#[cfg(not(windows))]
fn close_studio_windows() {}

fn handle_tray_events(
    menu_channel: &muda::MenuEventReceiver,
    tray_channel: &tray_icon::TrayIconEventReceiver,
    job: &Option<job::ProcessJob>,
    quitting: &Arc<AtomicBool>,
) -> bool {
    if let Ok(event) = menu_channel.try_recv() {
        match event.id.0.as_str() {
            "open_studio" => {
                if !ensure_studio_window_visible() {
                    open_studio_window(job, quitting.clone());
                }
            }
            "recordings" => {
                let _ = open::that(get_recordings_dir());
            }
            "logs" => {
                let _ = open::that(get_logs_dir());
            }
            "quit" => {
                quitting.store(true, Ordering::SeqCst);
                // Fecha só a janela do estúdio e o servidor. NÃO matar BROWSER_PID:
                // em algumas instalações o Edge compartilha o processo com janelas normais.
                close_studio_windows();
                BROWSER_PID.store(0, Ordering::SeqCst);
                kill_pid(SERVER_PID.swap(0, Ordering::SeqCst));
                clear_server_pid();
                kill_orphan_servers();
                clear_launcher_pid();
                return true;
            }
            _ => {}
        }
    }

    if let Ok(event) = tray_channel.try_recv() {
        // Só o clique ESQUERDO (soltar) abre o estúdio. O clique direito é o que abre
        // o menu da bandeja — antes ele também abria uma janela, o que dava a impressão
        // de o app "reabrir" na hora de escolher Sair.
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = event
        {
            if !quitting.load(Ordering::SeqCst) && !ensure_studio_window_visible() {
                open_studio_window(job, quitting.clone());
            }
        }
    }

    false
}

fn main() {
    // O handle fica vivo até o processo terminar (não fechar).
    let _single_instance = match acquire_single_instance() {
        Some(h) => Some(h),
        None => {
            // Já existe um CastDeck rodando (na bandeja). Primeiro tenta trazer a janela.
            let port = select_server_port();
            if check_health_on(port) {
                if ensure_studio_window_visible() {
                    return;
                }
                // A janela foi fechada mas o servidor/live continuam vivos: abre só a janela
                // apontando para o servidor existente. NUNCA mata/reinicia para não derrubar a live.
                ACTIVE_PORT.store(port, Ordering::SeqCst);
                open_studio_window(&None, Arc::new(AtomicBool::new(false)));
                return;
            }
            // Não há servidor de pé: limpa a instância antiga (agora o launcher.pid também
            // existe no Windows) e tenta assumir a trava. Se ainda não conseguir, NÃO abre
            // outra bandeja/servidor.
            kill_other_castdeck_processes();
            std::thread::sleep(Duration::from_millis(650));
            match acquire_single_instance() {
                Some(h) => Some(h),
                None => {
                    notify_tray_running();
                    return;
                }
            }
        }
    };

    // Sem outro lançador na bandeja, qualquer servidor rodando ficou órfão de execução anterior.
    kill_orphan_servers();
    cleanup_old_server_files();

    let job = Arc::new(job::ProcessJob::new());
    let _server_child = spawn_server(&job);
    let quitting = Arc::new(AtomicBool::new(false));

    // Inicializa Menu da Bandeja
    let menu = Menu::new();
    let item_studio = MenuItem::with_id("open_studio", "Abrir Estúdio", true, None);
    let item_recordings = MenuItem::with_id("recordings", "Pasta de Gravações", true, None);
    let item_logs = MenuItem::with_id("logs", "Ver Logs", true, None);
    let item_quit = MenuItem::with_id("quit", "Sair do CastDeck", true, None);

    let _ = menu.append_items(&[
        &item_studio,
        &item_recordings,
        &item_logs,
        &item_quit,
    ]);

    let _tray = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_tooltip("CastDeck Local — Estúdio ao Vivo")
        .with_icon(get_app_icon())
        .build()
        .expect("Falha ao inicializar ícone da bandeja");

    // Aguarda o servidor subir em segundo plano e abre a janela dedicada do estúdio
    {
        let q = quitting.clone();
        let j = job.clone();
        std::thread::spawn(move || {
            if wait_for_server(100) {
                open_studio_window(&j, q);
            } else {
                let logs = get_logs_dir();
                let _ = std::fs::write(
                    logs.join("startup-error.txt"),
                    format!(
                        "CastDeck {}\nO servidor local não respondeu na porta {}.\nVeja server.log nesta pasta.\n",
                        env!("CARGO_PKG_VERSION"),
                        ACTIVE_PORT.load(Ordering::SeqCst)
                    ),
                );
                notify_tray_running();
            }
        });
    }

    let menu_channel = MenuEvent::receiver();
    let tray_channel = TrayIconEvent::receiver();

    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        let mut msg: MSG = std::mem::zeroed();

        loop {
            while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                if msg.message == WM_QUIT {
                    return;
                }
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            if handle_tray_events(&menu_channel, &tray_channel, &job, &quitting) {
                PostQuitMessage(0);
                return;
            }

            std::thread::sleep(Duration::from_millis(16));
        }
    }

    #[cfg(not(windows))]
    loop {
        if handle_tray_events(&menu_channel, &tray_channel, &job, &quitting) {
            return;
        }
        std::thread::sleep(Duration::from_millis(16));
    }
}

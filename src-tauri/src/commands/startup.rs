#[cfg(windows)]
mod windows {
    use std::{env, io, io::ErrorKind};
    use winreg::{enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE}, RegKey};

    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const NAME: &str = "RITWICH";
    pub const TRAY: &str = "--ritwich-startup-tray";
    const WINDOW: &str = "--ritwich-startup-window";

    fn read() -> io::Result<String> {
        let root = RegKey::predef(HKEY_CURRENT_USER);
        let value: io::Result<String> = root.open_subkey_with_flags(RUN, KEY_QUERY_VALUE)
            .and_then(|key| key.get_value(NAME));
        match value {
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(String::new()),
            other => other,
        }
    }

    pub fn update(mode: Option<&str>) -> io::Result<String> {
        let current = read()?;
        let state = if current.is_empty() {
            "off"
        } else if current.ends_with(&format!("\" {TRAY}")) {
            "tray"
        } else if current.ends_with(&format!("\" {WINDOW}")) {
            "window"
        } else {
            return Err(io::Error::other("Конфликт имён автозапуска RITWICH"));
        };
        let Some(mode) = mode else {
            if state != "off" {
                let exe = env::current_exe()?;
                let prefix = format!("\"{}\" ", exe.display());
                if !current.starts_with(&prefix) {
                    return Ok("other".into());
                }
            }
            return Ok(state.into());
        };
        let root = RegKey::predef(HKEY_CURRENT_USER);
        match mode {
            "off" if state != "off" => {
                root.open_subkey_with_flags(RUN, KEY_SET_VALUE)?.delete_value(NAME)?;
            }
            "off" => (),
            "window" | "tray" => {
                let exe = env::current_exe()?;
                let path = exe.to_str().ok_or_else(|| io::Error::other("Недопустимый путь"))?;
                let arg = if mode == "tray" { TRAY } else { WINDOW };
                let command = format!("\"{path}\" {arg}");
                if command.encode_utf16().count() >= 260 {
                    return Err(io::Error::other("Слишком длинный путь к RITWICH"));
                }
                root.create_subkey_with_flags(RUN, KEY_SET_VALUE)?.0.set_value(NAME, &command)?;
            }
            _ => return Err(io::Error::other("Неизвестный режим")),
        }
        Ok(mode.into())
    }
}

#[cfg(windows)]
pub fn start_hidden() -> bool {
    env_args_tray() && crate::auth::load_app_settings()
        .map(|s| !matches!(s.tray_display_mode, crate::types::TrayDisplayMode::Hidden))
        .unwrap_or(false)
}

#[cfg(windows)]
fn env_args_tray() -> bool {
    std::env::args_os().skip(1).any(|a| a == windows::TRAY)
}

#[tauri::command]
pub fn windows_startup(mode: Option<String>) -> Result<String, String> {
    #[cfg(windows)]
    return windows::update(mode.as_deref()).map_err(|e| e.to_string());
    #[cfg(not(windows))]
    {
        let _ = mode;
        Err("Только для Windows".into())
    }
}

//! Tauri commands module

pub mod account;
pub mod account_stats;
pub mod startup;
pub mod oauth;
pub mod process;
mod running_recovery;
pub mod session_recovery;
pub mod usage;
pub mod window;
#[cfg(any(windows, test))]
mod windows_cli;
#[cfg(windows)]
pub(crate) mod windows_native;

pub use account_stats::*;
pub use account::*;
pub use process::*;
pub use oauth::*;
pub use session_recovery::*;
pub use usage::*;
pub use window::*;
#[cfg(windows)]
mod chat_capture;

#[tauri::command]
pub async fn capture_current_chat() -> Result<String, &'static str> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| {
            static CAPTURE: std::sync::Mutex<()> = std::sync::Mutex::new(());
            let _guard = CAPTURE.try_lock().map_err(|_| "busy")?;
            let server = windows_native::LiveServer::find().map_err(|_| "server")?.ok_or("server")?;
            if !server.desktop_alive() { return Err("server"); }
            unsafe { chat_capture::capture(server.root) }
        }).await.map_err(|_| "worker")?
    }
    #[cfg(not(windows))]
    { Err("platform") }
}

// WebView timers can be throttled while the main window is in the tray.
#[tauri::command]
pub async fn wait_auto_check(ms:u64) -> bool {
    tokio::time::sleep(std::time::Duration::from_millis(ms.clamp(1,30_000))).await;
    true
}

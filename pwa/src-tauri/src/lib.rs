pub mod shortcuts;
pub mod supervisor;

use std::sync::{Arc, Mutex};
use serde_json::{json, Value};
use tauri::State;

use crate::shortcuts::GlobalShortcutStatusReport;
use crate::supervisor::{
    DesktopRuntimeSupervisor, DeviceStatusReport, RuntimeDiagnostics,
};

#[tauri::command]
fn isvision_bridge_connect(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<Value, String> {
    let state = supervisor.get_state();
    Ok(json!({
        "status": "ok",
        "state": format!("{:?}", state).to_lowercase(),
    }))
}

#[tauri::command]
fn isvision_bridge_send(
    message: Value,
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<Value, String> {
    supervisor.send(message)
}

#[tauri::command]
fn isvision_bridge_clear(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<Value, String> {
    supervisor.send(json!({ "type": "clear_display" }))
}

#[tauri::command]
fn isvision_bridge_status(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<DeviceStatusReport, String> {
    Ok(supervisor.get_device_status_report())
}

#[tauri::command]
fn isvision_runtime_diagnostics(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<RuntimeDiagnostics, String> {
    Ok(supervisor.get_diagnostics())
}

#[tauri::command]
fn isvision_export_diagnostics(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<String, String> {
    Ok(supervisor.export_content_safe_diagnostics())
}

#[tauri::command]
fn isvision_sidecar_restart(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<bool, String> {
    supervisor.restart()
}

// Legacy compatibility commands
#[tauri::command]
fn get_capabilities(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<Value, String> {
    supervisor.send(json!({ "type": "get_capabilities" }))
}

#[tauri::command]
fn send_document_block(
    block: Value,
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<Value, String> {
    supervisor.send(json!({ "type": "send_document_block", "block": block }))
}

#[tauri::command]
fn send_braille_frame(
    frame: Value,
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<Value, String> {
    supervisor.send(json!({ "type": "send_braille_frame", "frame": frame }))
}

#[tauri::command]
fn clear_display(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<Value, String> {
    supervisor.send(json!({ "type": "clear_display" }))
}

#[tauri::command]
fn get_device_status(
    supervisor: State<'_, Arc<DesktopRuntimeSupervisor>>,
) -> Result<DeviceStatusReport, String> {
    Ok(supervisor.get_device_status_report())
}

#[tauri::command]
fn read_clipboard_text() -> Result<String, String> {
    shortcuts::read_os_clipboard_text()
}

#[tauri::command]
fn get_shortcut_status(
    shortcut_status: State<'_, Arc<Mutex<GlobalShortcutStatusReport>>>,
) -> Result<GlobalShortcutStatusReport, String> {
    let guard = shortcut_status
        .lock()
        .map_err(|_| "Failed to lock global shortcut status state".to_string())?;
    Ok(guard.clone())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let supervisor = DesktopRuntimeSupervisor::new();
    let shortcut_status = Arc::new(Mutex::new(GlobalShortcutStatusReport::default()));

    // Start supervisor in background on launch
    let supervisor_for_start = Arc::clone(&supervisor);
    std::thread::spawn(move || {
        if let Err(e) = supervisor_for_start.start() {
            eprintln!("Warning: Initial supervisor startup deferred: {}", e);
        }
    });

    let supervisor_for_setup = Arc::clone(&supervisor);
    let shortcut_status_for_setup = Arc::clone(&shortcut_status);
    let supervisor_for_shutdown = Arc::clone(&supervisor);

    tauri::Builder::default()
        .manage(supervisor)
        .manage(shortcut_status)
        .invoke_handler(tauri::generate_handler![
            isvision_bridge_connect,
            isvision_bridge_send,
            isvision_bridge_clear,
            isvision_bridge_status,
            isvision_runtime_diagnostics,
            isvision_export_diagnostics,
            isvision_sidecar_restart,
            get_capabilities,
            send_document_block,
            send_braille_frame,
            clear_display,
            get_device_status,
            read_clipboard_text,
            get_shortcut_status,
        ])
        .setup(move |app| {
            supervisor_for_setup.set_app_handle(app.handle().clone());
            #[cfg(desktop)]
            {
                let report = shortcuts::register_desktop_shortcuts(app.handle());
                if let Ok(mut guard) = shortcut_status_for_setup.lock() {
                    *guard = report;
                }
            }
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |_app_handle, event| {
            if let tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit = event {
                supervisor_for_shutdown.shutdown();
            }
        });
}

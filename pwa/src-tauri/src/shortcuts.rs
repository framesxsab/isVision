//! System-wide Desktop Global Shortcuts & Safe Clipboard Reader.
//!
//! Least-privilege design:
//! - Shortcuts (`CommandOrControl+Alt+R` and `CommandOrControl+Alt+B`) are
//!   registered from Rust without granting broad clipboard or global-shortcut
//!   permissions to arbitrary web content in `capabilities/default.json`.
//! - Registration conflicts (e.g. an accelerator already bound by another app or
//!   the OS) are recorded in `GlobalShortcutStatusReport` and logged instead of
//!   failing startup.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::os_inspector::OsInspectorManager;

pub const SHORTCUT_CLIPBOARD_READER: &str = "CommandOrControl+Alt+R";
pub const SHORTCUT_CLIPBOARD_BRAILLE: &str = "CommandOrControl+Alt+B";
pub const SHORTCUT_OS_INSPECTOR: &str = "CommandOrControl+Alt+I";

pub const EVENT_CLIPBOARD_READER: &str = "isvision_global_clipboard_reader";
pub const EVENT_CLIPBOARD_BRAILLE: &str = "isvision_global_clipboard_braille";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutEntryStatus {
    pub id: String,
    pub accelerator: String,
    pub description: String,
    pub registered: bool,
    pub conflict_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalShortcutStatusReport {
    pub supported: bool,
    pub shortcuts: Vec<ShortcutEntryStatus>,
}

impl Default for GlobalShortcutStatusReport {
    fn default() -> Self {
        Self {
            supported: true,
            shortcuts: vec![
                ShortcutEntryStatus {
                    id: "clipboard_to_reader".to_string(),
                    accelerator: SHORTCUT_CLIPBOARD_READER.to_string(),
                    description: "Read clipboard text in Structured Reader".to_string(),
                    registered: false,
                    conflict_reason: None,
                },
                ShortcutEntryStatus {
                    id: "clipboard_to_braille".to_string(),
                    accelerator: SHORTCUT_CLIPBOARD_BRAILLE.to_string(),
                    description: "Send clipboard text to Braille / Tactile Output".to_string(),
                    registered: false,
                    conflict_reason: None,
                },
                ShortcutEntryStatus {
                    id: "os_inspector_toggle".to_string(),
                    accelerator: SHORTCUT_OS_INSPECTOR.to_string(),
                    description: "Toggle OS-Wide Cursor & Touch Explorer".to_string(),
                    registered: false,
                    conflict_reason: None,
                },
            ],
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardShortcutPayload {
    pub text: String,
    pub error: Option<String>,
    pub accelerator: String,
}

/// Reads plain text from the OS clipboard safely.
/// Returns `Ok(String::new())` when the clipboard is empty or holds non-text data.
pub fn read_os_clipboard_text() -> Result<String, String> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| format!("Failed to open OS clipboard: {}", e))?;

    match clipboard.get_text() {
        Ok(text) => Ok(text),
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        Err(err) => Err(format!("Could not read clipboard text: {}", err)),
    }
}

fn bring_main_window_to_focus(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn build_clipboard_payload(accelerator: &str) -> ClipboardShortcutPayload {
    match read_os_clipboard_text() {
        Ok(text) => ClipboardShortcutPayload {
            text,
            error: None,
            accelerator: accelerator.to_string(),
        },
        Err(err) => ClipboardShortcutPayload {
            text: String::new(),
            error: Some(err),
            accelerator: accelerator.to_string(),
        },
    }
}

/// Registers system-wide global shortcuts on desktop and returns an honest
/// status report including any OS/third-party binding conflicts.
pub fn register_desktop_shortcuts(
    app: &AppHandle,
    os_inspector: Arc<OsInspectorManager>,
) -> GlobalShortcutStatusReport {
    let mut report = GlobalShortcutStatusReport::default();

    let reader_shortcut: Option<Shortcut> = SHORTCUT_CLIPBOARD_READER.parse().ok();
    let braille_shortcut: Option<Shortcut> = SHORTCUT_CLIPBOARD_BRAILLE.parse().ok();
    let inspector_shortcut: Option<Shortcut> = SHORTCUT_OS_INSPECTOR.parse().ok();

    let reader_id = reader_shortcut.as_ref().map(|s| s.id());
    let braille_id = braille_shortcut.as_ref().map(|s| s.id());
    let inspector_id = inspector_shortcut.as_ref().map(|s| s.id());

    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |handle, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let sid = shortcut.id();
            if Some(sid) == reader_id {
                bring_main_window_to_focus(handle);
                let payload = build_clipboard_payload(SHORTCUT_CLIPBOARD_READER);
                if let Err(err) = handle.emit(EVENT_CLIPBOARD_READER, payload) {
                    eprintln!("Warning: Failed to emit {}: {}", EVENT_CLIPBOARD_READER, err);
                }
            } else if Some(sid) == braille_id {
                let payload = build_clipboard_payload(SHORTCUT_CLIPBOARD_BRAILLE);
                if let Err(err) = handle.emit(EVENT_CLIPBOARD_BRAILLE, payload) {
                    eprintln!("Warning: Failed to emit {}: {}", EVENT_CLIPBOARD_BRAILLE, err);
                }
            } else if Some(sid) == inspector_id {
                let _ = os_inspector.toggle();
            }
        })
        .build();

    if let Err(err) = app.plugin(plugin) {
        let reason = format!("Global shortcut plugin init failed: {}", err);
        eprintln!("Warning: {}", reason);
        for entry in &mut report.shortcuts {
            entry.registered = false;
            entry.conflict_reason = Some(reason.clone());
        }
        return report;
    }

    let mgr = app.global_shortcut();

    for (entry, parsed) in report
        .shortcuts
        .iter_mut()
        .zip([reader_shortcut, braille_shortcut, inspector_shortcut])
    {
        match parsed {
            Some(shortcut) => match mgr.register(shortcut) {
                Ok(()) => {
                    entry.registered = true;
                    entry.conflict_reason = None;
                }
                Err(err) => {
                    let msg = err.to_string();
                    eprintln!(
                        "Warning: Could not register global shortcut {} ({}): {}",
                        entry.accelerator, entry.id, msg
                    );
                    entry.registered = false;
                    entry.conflict_reason = Some(msg);
                }
            },
            None => {
                entry.registered = false;
                entry.conflict_reason = Some("Invalid shortcut accelerator syntax".to_string());
            }
        }
    }

    report
}

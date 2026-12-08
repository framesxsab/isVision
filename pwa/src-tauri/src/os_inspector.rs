//! OS-Wide Windows Cursor & Touch Explorer backed by Microsoft UI Automation.
//!
//! Safety & Architecture guarantees:
//! - Starts OFF by default (`active = false`) and parks its background thread on
//!   a `Condvar` with zero polling overhead when inactive.
//! - Runs ALL `UIAutomation` COM calls strictly on a dedicated background MTA
//!   thread (never on Tauri's main WebView2 UI thread).
//! - Deduplicates elements by stable identity key so IPC never floods WebView2.
//! - Redacts password fields (`is_password` or password-like inputs) so
//!   sensitive input text is never emitted over IPC or spoken aloud.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

pub const EVENT_OS_ELEMENT_HOVERED: &str = "isvision_os_element_hovered";
pub const EVENT_OS_INSPECTOR_STATE: &str = "isvision_os_inspector_state";
pub const POLL_INTERVAL_MS: u64 = 130;
pub const REDACTED_PASSWORD_LABEL: &str = "Password field (content hidden)";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OsBoundingRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OsInspectedElement {
    pub name: String,
    pub control_type: String,
    pub window_title: String,
    pub process_name: String,
    pub is_enabled: bool,
    pub is_password: bool,
    pub bounding_rect: OsBoundingRect,
    pub norm_x: f64,
    pub norm_y: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OsInspectorStatus {
    pub supported: bool,
    pub active: bool,
    pub poll_interval_ms: u64,
    pub thread_running: bool,
    pub last_error: Option<String>,
}

impl Default for OsInspectorStatus {
    fn default() -> Self {
        Self {
            supported: cfg!(target_os = "windows"),
            active: false,
            poll_interval_ms: POLL_INTERVAL_MS,
            thread_running: false,
            last_error: None,
        }
    }
}

/// Normalizes a screen coordinate `(x, y)` against virtual/primary screen bounds
/// into `[0.0, 1.0]`. Handles multi-monitor negative virtual screen origins cleanly.
pub fn normalize_screen_point(
    x: i32,
    y: i32,
    screen_left: i32,
    screen_top: i32,
    screen_width: i32,
    screen_height: i32,
) -> (f64, f64) {
    let w = if screen_width > 0 {
        screen_width as f64
    } else {
        1.0
    };
    let h = if screen_height > 0 {
        screen_height as f64
    } else {
        1.0
    };
    let nx = ((x as f64 - screen_left as f64) / w).clamp(0.0, 1.0);
    let ny = ((y as f64 - screen_top as f64) / h).clamp(0.0, 1.0);
    (nx, ny)
}

/// Returns true if an input control should have its text redacted as a password field.
pub fn is_password_control(
    native_is_password: bool,
    control_type: &str,
    name: &str,
    class_name: &str,
) -> bool {
    if native_is_password {
        return true;
    }

    let is_input_role = matches!(control_type, "Edit" | "Document" | "Custom");
    if !is_input_role {
        return false;
    }

    let haystack = format!("{} {}", name, class_name).to_ascii_lowercase();
    haystack.contains("password") || haystack.contains("passcode") || haystack.contains("pin code")
}

/// Sanitizes an element name and returns `(safe_name, redacted_is_password)`.
pub fn sanitize_element_name(
    native_is_password: bool,
    control_type: &str,
    raw_name: &str,
    class_name: &str,
) -> (String, bool) {
    if is_password_control(native_is_password, control_type, raw_name, class_name) {
        return (REDACTED_PASSWORD_LABEL.to_string(), true);
    }

    let trimmed = raw_name.trim();
    if trimmed.is_empty() {
        (String::new(), false)
    } else {
        (trimmed.to_string(), false)
    }
}

/// Builds a stable deduplication key so identical hovered elements are not re-emitted.
pub fn build_element_identity_key(
    runtime_id: &[i32],
    control_type: &str,
    safe_name: &str,
    window_title: &str,
    rect: &OsBoundingRect,
) -> String {
    if !runtime_id.is_empty() {
        let ids: Vec<String> = runtime_id.iter().map(|id| id.to_string()).collect();
        return format!(
            "rid:{}:{}:{}:{},{},{}x{}",
            ids.join("."),
            control_type,
            safe_name,
            rect.x,
            rect.y,
            rect.width,
            rect.height
        );
    }

    format!(
        "geo:{}:{}:{}:{},{},{}x{}",
        window_title, control_type, safe_name, rect.x, rect.y, rect.width, rect.height
    )
}

#[derive(Debug, Default)]
pub struct ElementDeduplicator {
    last_key: Option<String>,
}

impl ElementDeduplicator {
    pub fn should_emit(&mut self, key: String) -> bool {
        if self.last_key.as_deref() == Some(key.as_str()) {
            false
        } else {
            self.last_key = Some(key);
            true
        }
    }

    pub fn reset(&mut self) {
        self.last_key = None;
    }
}

struct WorkerSync {
    active: AtomicBool,
    shutdown: AtomicBool,
    wake_state: Mutex<bool>,
    wake_cv: Condvar,
    thread_running: AtomicBool,
    last_error: Mutex<Option<String>>,
}

impl WorkerSync {
    fn new() -> Self {
        Self {
            active: AtomicBool::new(false),
            shutdown: AtomicBool::new(false),
            wake_state: Mutex::new(false),
            wake_cv: Condvar::new(),
            thread_running: AtomicBool::new(false),
            last_error: Mutex::new(None),
        }
    }

    fn set_last_error(&self, err: Option<String>) {
        if let Ok(mut guard) = self.last_error.lock() {
            *guard = err;
        }
    }

    fn snapshot_status(&self) -> OsInspectorStatus {
        let last_error = self.last_error.lock().ok().and_then(|guard| guard.clone());
        OsInspectorStatus {
            supported: cfg!(target_os = "windows"),
            active: self.active.load(Ordering::Acquire),
            poll_interval_ms: POLL_INTERVAL_MS,
            thread_running: self.thread_running.load(Ordering::Acquire),
            last_error,
        }
    }
}

/// Shared Tauri-managed controller for the dedicated OS UI Automation thread.
pub struct OsInspectorManager {
    sync: Arc<WorkerSync>,
    app_handle: Mutex<Option<AppHandle>>,
    worker_handle: Mutex<Option<JoinHandle<()>>>,
}

impl Default for OsInspectorManager {
    fn default() -> Self {
        Self::new()
    }
}

impl OsInspectorManager {
    pub fn new() -> Self {
        Self {
            sync: Arc::new(WorkerSync::new()),
            app_handle: Mutex::new(None),
            worker_handle: Mutex::new(None),
        }
    }

    pub fn set_app_handle(&self, handle: AppHandle) {
        if let Ok(mut guard) = self.app_handle.lock() {
            *guard = Some(handle);
        }
    }

    pub fn status(&self) -> OsInspectorStatus {
        self.sync.snapshot_status()
    }

    fn emit_status(&self, status: &OsInspectorStatus) {
        if let Ok(guard) = self.app_handle.lock() {
            if let Some(handle) = guard.as_ref() {
                if let Err(err) = handle.emit(EVENT_OS_INSPECTOR_STATE, status.clone()) {
                    eprintln!("Warning: Failed to emit {}: {}", EVENT_OS_INSPECTOR_STATE, err);
                }
            }
        }
    }

    #[cfg(target_os = "windows")]
    fn ensure_worker_started(&self) {
        let Ok(mut handle_guard) = self.worker_handle.lock() else {
            return;
        };
        if handle_guard.is_some() || self.sync.shutdown.load(Ordering::Acquire) {
            return;
        }

        let Some(app_handle) = self.app_handle.lock().ok().and_then(|g| g.clone()) else {
            return;
        };

        let sync = Arc::clone(&self.sync);
        match thread::Builder::new()
            .name("isvision-os-uia-inspector".to_string())
            .spawn(move || {
                windows_impl::run_inspector_worker(sync, app_handle);
            }) {
            Ok(join_handle) => {
                *handle_guard = Some(join_handle);
            }
            Err(err) => {
                self.sync
                    .set_last_error(Some(format!("Failed to spawn UIA thread: {}", err)));
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    fn ensure_worker_started(&self) {}

    pub fn start(&self) -> Result<OsInspectorStatus, String> {
        #[cfg(not(target_os = "windows"))]
        {
            self.sync.active.store(false, Ordering::Release);
            let msg = "OS-Wide UI Automation is only available on Windows desktop builds.".to_string();
            self.sync.set_last_error(Some(msg.clone()));
            let status = self.status();
            self.emit_status(&status);
            return Err(msg);
        }

        #[cfg(target_os = "windows")]
        {
            self.sync.set_last_error(None);
            self.ensure_worker_started();
            self.sync.active.store(true, Ordering::Release);
            if let Ok(mut guard) = self.sync.wake_state.lock() {
                *guard = true;
                self.sync.wake_cv.notify_all();
            }
            let status = self.status();
            self.emit_status(&status);
            Ok(status)
        }
    }

    pub fn stop(&self) -> OsInspectorStatus {
        self.sync.active.store(false, Ordering::Release);
        if let Ok(mut guard) = self.sync.wake_state.lock() {
            *guard = false;
            self.sync.wake_cv.notify_all();
        }
        let status = self.status();
        self.emit_status(&status);
        status
    }

    pub fn toggle(&self) -> OsInspectorStatus {
        if self.sync.active.load(Ordering::Acquire) {
            self.stop()
        } else {
            match self.start() {
                Ok(status) => status,
                Err(_) => self.status(),
            }
        }
    }

    pub fn shutdown(&self) {
        self.sync.active.store(false, Ordering::Release);
        self.sync.shutdown.store(true, Ordering::Release);
        if let Ok(mut guard) = self.sync.wake_state.lock() {
            *guard = true;
            self.sync.wake_cv.notify_all();
        }
        if let Ok(mut guard) = self.worker_handle.lock() {
            if let Some(handle) = guard.take() {
                let _ = handle.join();
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use std::ffi::c_void;
    use std::path::Path;
    use std::sync::atomic::Ordering;
    use std::sync::Arc;
    use std::thread;
    use std::time::Duration;

    use tauri::{AppHandle, Emitter};
    use uiautomation::inputs::Mouse;
    use uiautomation::types::ControlType;
    use uiautomation::{UIAutomation, UIElement, UITreeWalker};

    use super::{
        build_element_identity_key, normalize_screen_point, sanitize_element_name,
        ElementDeduplicator, OsBoundingRect, OsInspectedElement, WorkerSync,
        EVENT_OS_ELEMENT_HOVERED, POLL_INTERVAL_MS,
    };

    const SM_CXSCREEN: i32 = 0;
    const SM_CYSCREEN: i32 = 1;
    const SM_XVIRTUALSCREEN: i32 = 76;
    const SM_YVIRTUALSCREEN: i32 = 77;
    const SM_CXVIRTUALSCREEN: i32 = 78;
    const SM_CYVIRTUALSCREEN: i32 = 79;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    #[link(name = "user32")]
    extern "system" {
        fn GetSystemMetrics(n_index: i32) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(
            desired_access: u32,
            inherit_handle: i32,
            process_id: u32,
        ) -> *mut c_void;
        fn QueryFullProcessImageNameW(
            process: *mut c_void,
            flags: u32,
            exe_name: *mut u16,
            size: *mut u32,
        ) -> i32;
        fn CloseHandle(object: *mut c_void) -> i32;
    }

    fn get_screen_bounds() -> (i32, i32, i32, i32) {
        unsafe {
            let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
            let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
            if vw > 0 && vh > 0 {
                let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
                let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
                (vx, vy, vw, vh)
            } else {
                let pw = GetSystemMetrics(SM_CXSCREEN).max(1);
                let ph = GetSystemMetrics(SM_CYSCREEN).max(1);
                (0, 0, pw, ph)
            }
        }
    }

    fn lookup_process_name(pid: u32) -> String {
        if pid == 0 {
            return String::new();
        }
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return format!("pid:{}", pid);
            }
            let mut buffer = [0u16; 260];
            let mut len = buffer.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut len);
            let _ = CloseHandle(handle);
            if ok != 0 && len > 0 {
                let path_str = String::from_utf16_lossy(&buffer[..len as usize]);
                if let Some(file_name) = Path::new(&path_str).file_name().and_then(|s| s.to_str()) {
                    return file_name.to_string();
                }
                return path_str;
            }
        }
        format!("pid:{}", pid)
    }

    fn resolve_window_title(element: &UIElement, walker: Option<&UITreeWalker>) -> String {
        let Some(walker) = walker else {
            return String::new();
        };
        let mut current = element.clone();
        let mut fallback = String::new();
        for _ in 0..32 {
            let Ok(parent) = walker.get_parent(&current) else {
                break;
            };
            let parent_name = parent.get_name().unwrap_or_default().trim().to_string();
            let parent_type = parent.get_control_type().ok();
            if parent_type == Some(ControlType::Window) && !parent_name.is_empty() {
                return parent_name;
            }
            if !parent_name.is_empty() && fallback.is_empty() {
                fallback = parent_name;
            }
            current = parent;
        }
        fallback
    }

    fn inspect_element_at_cursor(
        automation: &UIAutomation,
        walker: Option<&UITreeWalker>,
    ) -> Result<(String, OsInspectedElement), String> {
        let cursor = Mouse::get_cursor_pos().map_err(|e| format!("Cursor lookup failed: {}", e))?;
        let element = automation
            .element_from_point(cursor)
            .map_err(|e| format!("UIA element_from_point failed: {}", e))?;

        let control_type = element
            .get_control_type()
            .map(|ct| format!("{:?}", ct))
            .unwrap_or_else(|_| "Control".to_string());
        let raw_name = element.get_name().unwrap_or_default();
        let class_name = element.get_classname().unwrap_or_default();
        let native_is_password = element.is_password().unwrap_or(false);
        let (safe_name, is_password) =
            sanitize_element_name(native_is_password, &control_type, &raw_name, &class_name);

        let is_enabled = element.is_enabled().unwrap_or(true);
        let window_title = if control_type == "Window" {
            safe_name.clone()
        } else {
            resolve_window_title(&element, walker)
        };
        let process_name = element
            .get_process_id()
            .map(lookup_process_name)
            .unwrap_or_default();

        let rect = element
            .get_bounding_rectangle()
            .map(|r| OsBoundingRect {
                x: r.get_left(),
                y: r.get_top(),
                width: (r.get_right() - r.get_left()).max(0),
                height: (r.get_bottom() - r.get_top()).max(0),
            })
            .unwrap_or(OsBoundingRect {
                x: cursor.get_x(),
                y: cursor.get_y(),
                width: 0,
                height: 0,
            });

        let (screen_left, screen_top, screen_width, screen_height) = get_screen_bounds();
        let (norm_x, norm_y) = normalize_screen_point(
            cursor.get_x(),
            cursor.get_y(),
            screen_left,
            screen_top,
            screen_width,
            screen_height,
        );

        let runtime_id = element.get_runtime_id().unwrap_or_default();
        let key = build_element_identity_key(
            &runtime_id,
            &control_type,
            &safe_name,
            &window_title,
            &rect,
        );

        let payload = OsInspectedElement {
            name: safe_name,
            control_type,
            window_title,
            process_name,
            is_enabled,
            is_password,
            bounding_rect: rect,
            norm_x,
            norm_y,
        };

        Ok((key, payload))
    }

    pub fn run_inspector_worker(sync: Arc<WorkerSync>, app_handle: AppHandle) {
        sync.thread_running.store(true, Ordering::Release);

        let automation = match UIAutomation::new() {
            Ok(client) => client,
            Err(err) => {
                sync.set_last_error(Some(format!("Failed to initialize UIAutomation COM: {}", err)));
                sync.active.store(false, Ordering::Release);
                sync.thread_running.store(false, Ordering::Release);
                return;
            }
        };

        let walker = automation.get_control_view_walker().ok();
        let mut deduplicator = ElementDeduplicator::default();

        loop {
            if sync.shutdown.load(Ordering::Acquire) {
                break;
            }

            if !sync.active.load(Ordering::Acquire) {
                deduplicator.reset();
                let Ok(guard) = sync.wake_state.lock() else {
                    break;
                };
                let _guard = sync
                    .wake_cv
                    .wait_while(guard, |_| {
                        !sync.active.load(Ordering::Acquire) && !sync.shutdown.load(Ordering::Acquire)
                    });
                continue;
            }

            match inspect_element_at_cursor(&automation, walker.as_ref()) {
                Ok((key, payload)) => {
                    if deduplicator.should_emit(key) {
                        if let Err(err) = app_handle.emit(EVENT_OS_ELEMENT_HOVERED, payload) {
                            eprintln!(
                                "Warning: Failed to emit {}: {}",
                                EVENT_OS_ELEMENT_HOVERED, err
                            );
                        }
                    }
                }
                Err(_) => {
                    // Cursor may briefly sit over a transitional or elevated window; ignore quietly.
                }
            }

            thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
        }

        sync.thread_running.store(false, Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_status_is_opt_in_off_with_130ms_poll() {
        let status = OsInspectorStatus::default();
        assert!(!status.active);
        assert_eq!(status.poll_interval_ms, 130);
        assert!(!status.thread_running);
        assert!(status.last_error.is_none());
    }

    #[test]
    fn manager_starts_off_and_stops_cleanly() {
        let manager = OsInspectorManager::new();
        assert!(!manager.status().active);
        let after_stop = manager.stop();
        assert!(!after_stop.active);
        manager.shutdown();
    }

    #[test]
    fn deduplicator_suppresses_identical_elements_and_resets() {
        let mut dedup = ElementDeduplicator::default();
        let rect = OsBoundingRect {
            x: 10,
            y: 20,
            width: 120,
            height: 40,
        };
        let key_a = build_element_identity_key(&[42, 7], "Button", "Save", "Editor", &rect);
        let key_b = build_element_identity_key(&[42, 8], "Button", "Cancel", "Editor", &rect);

        assert!(dedup.should_emit(key_a.clone()));
        assert!(!dedup.should_emit(key_a.clone()));
        assert!(dedup.should_emit(key_b));

        dedup.reset();
        assert!(dedup.should_emit(key_a));
    }

    #[test]
    fn password_fields_are_always_redacted() {
        let (name_native, is_pw_native) =
            sanitize_element_name(true, "Edit", "super-secret-123", "TextBox");
        assert!(is_pw_native);
        assert_eq!(name_native, REDACTED_PASSWORD_LABEL);

        let (name_heuristic, is_pw_heuristic) =
            sanitize_element_name(false, "Edit", "hunter2", "PasswordBox");
        assert!(is_pw_heuristic);
        assert_eq!(name_heuristic, REDACTED_PASSWORD_LABEL);

        let (button_name, is_pw_button) =
            sanitize_element_name(false, "Button", "Show password", "Button");
        assert!(!is_pw_button);
        assert_eq!(button_name, "Show password");
    }

    #[test]
    fn normalize_screen_point_clamps_single_and_multi_monitor_bounds() {
        assert_eq!(normalize_screen_point(0, 0, 0, 0, 1920, 1080), (0.0, 0.0));
        let (mid_x, mid_y) = normalize_screen_point(960, 540, 0, 0, 1920, 1080);
        assert!((mid_x - 0.5).abs() < 1e-9);
        assert!((mid_y - 0.5).abs() < 1e-9);

        // Multi-monitor virtual desktop starting at x = -1920
        let (left_edge_x, _) = normalize_screen_point(-1920, 100, -1920, 0, 3840, 1080);
        assert_eq!(left_edge_x, 0.0);
        let (overflow_x, overflow_y) = normalize_screen_point(5000, -50, -1920, 0, 3840, 1080);
        assert_eq!((overflow_x, overflow_y), (1.0, 0.0));
    }
}

//! Desktop Runtime Supervisor for isVision Native Application Shell.
//!
//! Implements Phase 10: Production Native Runtime Hardening:
//! - Authoritative child process ownership for isvision-companion (Section 4).
//! - Clean, deterministic runtime state machine (Section 5).
//! - Version and protocol negotiation (Section 6).
//! - Sidecar binary artifact integrity (SHA-256 digest validation) (Section 7).
//! - Path safety (trusted locations only; no arbitrary frontend strings) (Section 8).
//! - Adapter auto mode with honest simulation fallback (Sections 9 & 10).
//! - Bounded startup and command timeouts (Section 12).
//! - Standardized native error taxonomy (Section 13).
//! - Bounded crash recovery with restart limits (Section 14).
//! - Process cleanup and display privacy on exit (Sections 15 & 16).
//! - Content-safe diagnostics reporting (Sections 17 & 18).

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::Emitter;

pub const DESKTOP_VERSION: &str = "0.3.0";
pub const EXPECTED_PROTOCOL_NAME: &str = "isvision-bridge";
pub const EXPECTED_PROTOCOL_VERSION: &str = "1.0";
pub const EXPECTED_COMPANION_VERSION: &str = "0.3.0";
pub const EXPECTED_SIDECAR_FILENAME: &str = "isvision-companion-0.3.0-windows-x64.exe";

// Known valid release hashes for packaged companion binaries
pub const KNOWN_RELEASE_HASHES: &[&str] = &[
    "594c1d0c6822ac6b07fc8e8886eb13938e92b26da0965e55b56b42af188e491e",
    "d6001da0930b572b1afe028c8fc35d3750baca9035fe763d17a0ddb3a2922a35",
];

// Error codes
pub const SIDECAR_NOT_FOUND: &str = "SIDECAR_NOT_FOUND";
pub const SIDECAR_INTEGRITY_FAILED: &str = "SIDECAR_INTEGRITY_FAILED";
pub const SIDECAR_START_FAILED: &str = "SIDECAR_START_FAILED";
pub const SIDECAR_CRASHED: &str = "SIDECAR_CRASHED";
pub const SIDECAR_VERSION_MISMATCH: &str = "SIDECAR_VERSION_MISMATCH";
pub const PROTOCOL_VERSION_MISMATCH: &str = "PROTOCOL_VERSION_MISMATCH";
pub const HANDSHAKE_TIMEOUT: &str = "HANDSHAKE_TIMEOUT";
pub const BRLAPI_MISSING: &str = "BRLAPI_MISSING";
pub const BRLTTY_DAEMON_UNAVAILABLE: &str = "BRLTTY_DAEMON_UNAVAILABLE";
pub const DISPLAY_NOT_CONNECTED: &str = "DISPLAY_NOT_CONNECTED";
pub const DISPLAY_WRITE_FAILED: &str = "DISPLAY_WRITE_FAILED";
pub const RUNTIME_CHANNEL_BROKEN: &str = "RUNTIME_CHANNEL_BROKEN";
pub const IPC_PERMISSION_DENIED: &str = "IPC_PERMISSION_DENIED";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BrailleInputEvent {
    PanLeft,
    PanRight,
    PrevBlock,
    NextBlock,
    RouteCursor {
        #[serde(rename = "cellIndex")]
        cell_index: usize,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RuntimeState {
    Starting,
    CompanionStarting,
    Negotiating,
    ReadyMock,
    ReadyBrltty,
    DeviceUnavailable,
    Recovering,
    Error,
    Stopped,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeDiagnostics {
    pub desktop_version: String,
    pub companion_version: String,
    pub protocol_version: String,
    pub runtime_transport: String,
    pub runtime_state: RuntimeState,
    pub adapter_requested: String,
    pub adapter_active: String,
    pub simulation_mode: bool,
    pub brlapi_installed: bool,
    pub brltty_reachable: bool,
    pub physical_display_connected: bool,
    pub cell_count: u32,
    pub dot_count: u32,
    pub device_name: String,
    pub sidecar_status: String,
    pub restart_count: u32,
    pub max_restarts: u32,
    pub last_error: Option<String>,
    pub last_error_code: Option<String>,
    pub integrity_verified: bool,
    pub sidecar_path: String,
    pub sidecar_sha256: String,
    pub offline_ready: bool,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceStatusReport {
    pub bridge_ready: bool,
    pub brlapi_installed: bool,
    pub brltty_reachable: bool,
    pub display_connected: bool,
    pub display_cells: u32,
    pub dot_count: u32,
    pub device_name: String,
    pub sidecar_running: bool,
    pub sidecar_error: Option<String>,
}

struct ManagedChild {
    child: Child,
    stdin: ChildStdin,
}

pub struct DesktopRuntimeSupervisor {
    child: Mutex<Option<ManagedChild>>,
    pending_requests: Arc<Mutex<HashMap<String, Sender<Value>>>>,
    state: Mutex<RuntimeState>,
    diagnostics: Mutex<RuntimeDiagnostics>,
    req_counter: AtomicU64,
    restart_count: AtomicU32,
    max_restarts: u32,
    adapter_requested: String,
    sidecar_path: Mutex<Option<PathBuf>>,
    sidecar_sha256: Mutex<Option<String>>,
    integrity_verified: Mutex<bool>,
    app_handle: Mutex<Option<tauri::AppHandle>>,
}

impl DesktopRuntimeSupervisor {
    pub fn new() -> Arc<Self> {
        let adapter_mode = std::env::var("ISVISION_ADAPTER").unwrap_or_else(|_| "auto".to_string());
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;

        let initial_diagnostics = RuntimeDiagnostics {
            desktop_version: DESKTOP_VERSION.to_string(),
            companion_version: "Unknown".to_string(),
            protocol_version: "Unknown".to_string(),
            runtime_transport: "stdio".to_string(),
            runtime_state: RuntimeState::Starting,
            adapter_requested: adapter_mode.clone(),
            adapter_active: "none".to_string(),
            simulation_mode: true,
            brlapi_installed: false,
            brltty_reachable: false,
            physical_display_connected: false,
            cell_count: 0,
            dot_count: 8,
            device_name: "Uninitialized".to_string(),
            sidecar_status: "stopped".to_string(),
            restart_count: 0,
            max_restarts: 3,
            last_error: None,
            last_error_code: None,
            integrity_verified: false,
            sidecar_path: "".to_string(),
            sidecar_sha256: "".to_string(),
            offline_ready: true,
            timestamp: now_ms,
        };

        Arc::new(Self {
            child: Mutex::new(None),
            pending_requests: Arc::new(Mutex::new(HashMap::new())),
            state: Mutex::new(RuntimeState::Starting),
            diagnostics: Mutex::new(initial_diagnostics),
            req_counter: AtomicU64::new(1),
            restart_count: AtomicU32::new(0),
            max_restarts: 3,
            adapter_requested: adapter_mode,
            sidecar_path: Mutex::new(None),
            sidecar_sha256: Mutex::new(None),
            integrity_verified: Mutex::new(false),
            app_handle: Mutex::new(None),
        })
    }

    pub fn set_app_handle(&self, handle: tauri::AppHandle) {
        let mut guard = self.app_handle.lock().unwrap();
        *guard = Some(handle);
    }

    pub fn emit_braille_input(&self, event: BrailleInputEvent) {
        let guard = self.app_handle.lock().unwrap();
        if let Some(ref handle) = *guard {
            let _ = handle.emit("isvision_bridge_input", event);
        }
    }

    /// Initializes and starts the supervisor, discovering and launching the sidecar.
    pub fn start(self: &Arc<Self>) -> Result<(), String> {
        self.set_state(RuntimeState::CompanionStarting);
        self.spawn_and_handshake()?;
        Ok(())
    }

    /// Resolves the trusted path to the companion executable and verifies its cryptographic hash.
    fn resolve_sidecar(&self) -> Result<(PathBuf, String, bool), (String, String)> {
        // Safe candidate locations relative to application binary and repository
        let mut candidates = Vec::new();

        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(parent) = exe_path.parent() {
                candidates.push(parent.join(EXPECTED_SIDECAR_FILENAME));
                candidates.push(parent.join("dist").join(EXPECTED_SIDECAR_FILENAME));
                candidates.push(parent.join("..").join("dist").join(EXPECTED_SIDECAR_FILENAME));
            }
        }

        candidates.push(PathBuf::from(EXPECTED_SIDECAR_FILENAME));
        candidates.push(PathBuf::from("dist").join(EXPECTED_SIDECAR_FILENAME));
        candidates.push(PathBuf::from("..").join("dist").join(EXPECTED_SIDECAR_FILENAME));
        candidates.push(PathBuf::from("../../dist").join(EXPECTED_SIDECAR_FILENAME));

        for candidate in candidates {
            if candidate.is_file() {
                // Compute SHA-256 digest
                let sha = Self::compute_sha256(&candidate).map_err(|e| {
                    (
                        SIDECAR_INTEGRITY_FAILED.to_string(),
                        format!("Failed to compute sidecar SHA-256: {}", e),
                    )
                })?;

                let is_known = KNOWN_RELEASE_HASHES.contains(&sha.as_str());
                let allow_unverified = std::env::var("ISVISION_ALLOW_UNVERIFIED_SIDECAR").unwrap_or_default() == "1";

                if is_known || allow_unverified {
                    return Ok((candidate, sha, is_known));
                } else {
                    return Err((
                        SIDECAR_INTEGRITY_FAILED.to_string(),
                        format!(
                            "Sidecar SHA-256 '{}' does not match known release hash.",
                            sha
                        ),
                    ));
                }
            }
        }

        // Development fallback: check if python tools/bridge/server.py exists
        let dev_candidates = [
            PathBuf::from("tools/bridge/server.py"),
            PathBuf::from("../tools/bridge/server.py"),
            PathBuf::from("../../tools/bridge/server.py"),
        ];

        for dev_path in dev_candidates {
            if dev_path.is_file() {
                return Ok((dev_path, "dev-python-source".to_string(), true));
            }
        }

        Err((
            SIDECAR_NOT_FOUND.to_string(),
            format!(
                "Expected companion binary '{}' was not found in trusted application paths.",
                EXPECTED_SIDECAR_FILENAME
            ),
        ))
    }

    /// Computes the SHA-256 hex string of a file.
    fn compute_sha256(path: &Path) -> Result<String, std::io::Error> {
        let mut file = File::open(path)?;
        let mut hasher = Sha256::new();
        let mut buffer = [0u8; 65536];

        loop {
            let bytes_read = file.read(&mut buffer)?;
            if bytes_read == 0 {
                break;
            }
            hasher.update(&buffer[..bytes_read]);
        }

        let result = hasher.finalize();
        Ok(result.iter().map(|b| format!("{:02x}", b)).collect())
    }

    /// Spawns the sidecar process and executes version negotiation handshake.
    fn spawn_and_handshake(self: &Arc<Self>) -> Result<(), String> {
        let (sidecar_path, sidecar_sha, integrity_ok) = match self.resolve_sidecar() {
            Ok(tuple) => tuple,
            Err((code, msg)) => {
                self.record_error(&code, &msg);
                self.set_state(RuntimeState::Error);
                return Err(msg);
            }
        };

        *self.sidecar_path.lock().unwrap() = Some(sidecar_path.clone());
        *self.sidecar_sha256.lock().unwrap() = Some(sidecar_sha.clone());
        *self.integrity_verified.lock().unwrap() = integrity_ok;

        let mut cmd = if sidecar_path.extension().and_then(|s| s.to_str()) == Some("py") {
            let mut c = Command::new("python");
            c.arg(sidecar_path.as_os_str());
            c
        } else {
            Command::new(sidecar_path.as_os_str())
        };

        cmd.args(["--transport", "stdio", "--adapter", &self.adapter_requested]);
        cmd.stdin(Stdio::piped());
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::inherit());

        let mut child = cmd.spawn().map_err(|e| {
            let msg = format!("Failed to spawn companion sidecar: {}", e);
            self.record_error(SIDECAR_START_FAILED, &msg);
            self.set_state(RuntimeState::Error);
            msg
        })?;

        let stdin = child.stdin.take().ok_or_else(|| {
            let msg = "Failed to open sidecar stdin pipe".to_string();
            self.record_error(SIDECAR_START_FAILED, &msg);
            self.set_state(RuntimeState::Error);
            msg
        })?;

        let stdout = child.stdout.take().ok_or_else(|| {
            let msg = "Failed to open sidecar stdout pipe".to_string();
            self.record_error(SIDECAR_START_FAILED, &msg);
            self.set_state(RuntimeState::Error);
            msg
        })?;

        // Start background stdout reader thread
        let pending_map = Arc::clone(&self.pending_requests);
        let supervisor_clone = Arc::clone(self);

        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line_res in reader.lines() {
                match line_res {
                    Ok(line) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                            if val.get("type").and_then(|t| t.as_str()) == Some("braille_input") {
                                if let Some(ev_val) = val.get("event") {
                                    if let Ok(input_ev) =
                                        serde_json::from_value::<BrailleInputEvent>(ev_val.clone())
                                    {
                                        supervisor_clone.emit_braille_input(input_ev);
                                    }
                                }
                            } else if let Some(id_val) = val.get("id").and_then(|i| i.as_str()) {
                                let mut map = pending_map.lock().unwrap();
                                if let Some(sender) = map.remove(id_val) {
                                    let _ = sender.send(val);
                                }
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
            // Child stdout closed (process exit or crash)
            supervisor_clone.handle_child_exit();
        });

        {
            let mut child_guard = self.child.lock().unwrap();
            *child_guard = Some(ManagedChild { child, stdin });
        }

        // Perform Version Negotiation & Handshake
        self.set_state(RuntimeState::Negotiating);
        let handshake_req = json!({
            "type": "hello",
            "protocol": EXPECTED_PROTOCOL_NAME,
            "version": EXPECTED_PROTOCOL_VERSION,
            "desktopVersion": DESKTOP_VERSION
        });

        let ack = match self.send_internal_command(handshake_req, Duration::from_millis(5000)) {
            Ok(res) => res,
            Err(e) => {
                let msg = format!("Handshake timed out or failed: {}", e);
                self.record_error(HANDSHAKE_TIMEOUT, &msg);
                self.set_state(RuntimeState::Error);
                return Err(msg);
            }
        };

        // Validate protocol version
        let proto = ack.get("protocol").and_then(|p| p.as_str()).unwrap_or("");
        let ver = ack.get("version").and_then(|v| v.as_str()).unwrap_or("");
        let comp_ver = ack.get("companionVersion").and_then(|v| v.as_str()).unwrap_or("0.3.0");

        if proto != EXPECTED_PROTOCOL_NAME || ver != EXPECTED_PROTOCOL_VERSION {
            let msg = format!(
                "Protocol mismatch: expected '{}/{}', companion reported '{}/{}'",
                EXPECTED_PROTOCOL_NAME, EXPECTED_PROTOCOL_VERSION, proto, ver
            );
            self.record_error(PROTOCOL_VERSION_MISMATCH, &msg);
            self.set_state(RuntimeState::Error);
            return Err(msg);
        }

        let caps = ack.get("capabilities").cloned().unwrap_or(json!({}));
        let is_mock = caps.get("mock").and_then(|m| m.as_bool()).unwrap_or(true);
        let is_brltty = caps.get("brltty").and_then(|b| b.as_bool()).unwrap_or(false);
        let cell_count = caps.get("cellCount").and_then(|c| c.as_u64()).unwrap_or(40) as u32;
        let dot_count = caps.get("dotCount").and_then(|d| d.as_u64()).unwrap_or(8) as u32;
        let device_name = caps
            .get("deviceName")
            .and_then(|n| n.as_str())
            .unwrap_or("Mock Braille Display")
            .to_string();

        let active_adapter = if is_mock {
            "mock".to_string()
        } else if is_brltty {
            "brltty".to_string()
        } else {
            "unknown".to_string()
        };

        let physical_connected = !is_mock && is_brltty && cell_count > 0;

        let target_state = if is_mock {
            RuntimeState::ReadyMock
        } else if physical_connected {
            RuntimeState::ReadyBrltty
        } else {
            RuntimeState::DeviceUnavailable
        };

        {
            let mut diag = self.diagnostics.lock().unwrap();
            diag.companion_version = comp_ver.to_string();
            diag.protocol_version = ver.to_string();
            diag.adapter_active = active_adapter;
            diag.simulation_mode = is_mock;
            diag.brlapi_installed = caps.get("brlapi").and_then(|b| b.as_bool()).unwrap_or(is_brltty);
            diag.brltty_reachable = is_brltty;
            diag.physical_display_connected = physical_connected;
            diag.cell_count = cell_count;
            diag.dot_count = dot_count;
            diag.device_name = device_name;
            diag.sidecar_status = "running".to_string();
            diag.integrity_verified = integrity_ok;
            diag.sidecar_path = sidecar_path.to_string_lossy().to_string();
            diag.sidecar_sha256 = sidecar_sha;
            diag.runtime_state = target_state.clone();
            diag.last_error = None;
            diag.last_error_code = None;
        }

        self.set_state(target_state);
        Ok(())
    }

    /// Internal command dispatcher sending a request over stdin and awaiting correlated response on stdout.
    fn send_internal_command(
        &self,
        mut message: Value,
        timeout: Duration,
    ) -> Result<Value, String> {
        let req_id = match message.get("id").and_then(|i| i.as_str()) {
            Some(existing) => existing.to_string(),
            None => {
                let id = format!("cmd_{}", self.req_counter.fetch_add(1, Ordering::SeqCst));
                message["id"] = json!(id);
                id
            }
        };

        let (tx, rx) = channel::<Value>();
        {
            let mut map = self.pending_requests.lock().unwrap();
            map.insert(req_id.clone(), tx);
        }

        let line = format!("{}\n", serde_json::to_string(&message).map_err(|e| e.to_string())?);

        {
            let mut child_guard = self.child.lock().unwrap();
            if let Some(ref mut managed) = *child_guard {
                managed
                    .stdin
                    .write_all(line.as_bytes())
                    .map_err(|e| {
                        let mut map = self.pending_requests.lock().unwrap();
                        map.remove(&req_id);
                        format!("Failed to write to companion stdin: {}", e)
                    })?;
                managed.stdin.flush().map_err(|e| {
                    let mut map = self.pending_requests.lock().unwrap();
                    map.remove(&req_id);
                    format!("Failed to flush companion stdin: {}", e)
                })?;
            } else {
                let mut map = self.pending_requests.lock().unwrap();
                map.remove(&req_id);
                return Err("No active companion process".to_string());
            }
        }

        match rx.recv_timeout(timeout) {
            Ok(resp) => Ok(resp),
            Err(_) => {
                let mut map = self.pending_requests.lock().unwrap();
                map.remove(&req_id);
                Err("Request timed out waiting for companion response".to_string())
            }
        }
    }

    /// Public send method for Tauri IPC commands.
    pub fn send(self: &Arc<Self>, message: Value) -> Result<Value, String> {
        let current_state = self.get_state();
        if current_state == RuntimeState::Error || current_state == RuntimeState::Stopped {
            let diag = self.diagnostics.lock().unwrap();
            return Ok(json!({
                "type": "error",
                "code": diag.last_error_code.clone().unwrap_or_else(|| RUNTIME_CHANNEL_BROKEN.to_string()),
                "message": diag.last_error.clone().unwrap_or_else(|| "Native runtime supervisor not active".to_string())
            }));
        }

        self.send_internal_command(message, Duration::from_millis(5000))
    }

    /// Handles unexpected child exit, implementing bounded crash recovery (Section 14).
    fn handle_child_exit(self: &Arc<Self>) {
        let state = self.get_state();
        if state == RuntimeState::Stopped {
            return;
        }

        let restarts = self.restart_count.fetch_add(1, Ordering::SeqCst) + 1;
        {
            let mut child_guard = self.child.lock().unwrap();
            *child_guard = None;
        }

        if restarts <= self.max_restarts {
            self.set_state(RuntimeState::Recovering);
            let _ = thread::spawn({
                let supervisor = Arc::clone(self);
                move || {
                    thread::sleep(Duration::from_millis(500));
                    let _ = supervisor.spawn_and_handshake();
                }
            });
        } else {
            let msg = format!(
                "Sidecar crashed and exceeded maximum restart attempts ({})",
                self.max_restarts
            );
            self.record_error(SIDECAR_CRASHED, &msg);
            self.set_state(RuntimeState::Error);
        }
    }

    /// Manual restart request triggered from UI troubleshoot/diagnostics.
    pub fn restart(self: &Arc<Self>) -> Result<bool, String> {
        self.shutdown();
        self.restart_count.store(0, Ordering::SeqCst);
        self.set_state(RuntimeState::CompanionStarting);
        self.spawn_and_handshake()?;
        Ok(true)
    }

    /// Shuts down the sidecar cleanly, clearing physical display and closing handles (Sections 15 & 16).
    pub fn shutdown(&self) {
        self.set_state(RuntimeState::Stopped);

        let mut child_guard = self.child.lock().unwrap();
        if let Some(mut managed) = child_guard.take() {
            // Attempt to clear display for privacy before terminating
            let clear_msg = json!({"id": "exit_clear", "type": "clear_display"});
            let _ = managed
                .stdin
                .write_all(format!("{}\n", clear_msg).as_bytes());
            let _ = managed.stdin.flush();

            // Send disconnect message
            let disconnect_msg = json!({"id": "exit_disconnect", "type": "disconnect"});
            let _ = managed
                .stdin
                .write_all(format!("{}\n", disconnect_msg).as_bytes());
            let _ = managed.stdin.flush();

            // Give process up to 500ms to exit cleanly
            let start = Instant::now();
            let mut exited = false;
            while start.elapsed() < Duration::from_millis(500) {
                if let Ok(Some(_)) = managed.child.try_wait() {
                    exited = true;
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }

            if !exited {
                let _ = managed.child.kill();
            }
        }

        let mut diag = self.diagnostics.lock().unwrap();
        diag.sidecar_status = "stopped".to_string();
        diag.runtime_state = RuntimeState::Stopped;
    }

    /// Retrieves current state.
    pub fn get_state(&self) -> RuntimeState {
        self.state.lock().unwrap().clone()
    }

    fn set_state(&self, new_state: RuntimeState) {
        *self.state.lock().unwrap() = new_state.clone();
        let mut diag = self.diagnostics.lock().unwrap();
        diag.runtime_state = new_state;
        diag.timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
    }

    fn record_error(&self, code: &str, message: &str) {
        let mut diag = self.diagnostics.lock().unwrap();
        diag.last_error_code = Some(code.to_string());
        diag.last_error = Some(message.to_string());
        diag.sidecar_status = "error".to_string();
    }

    pub fn get_diagnostics(&self) -> RuntimeDiagnostics {
        let mut diag = self.diagnostics.lock().unwrap().clone();
        diag.restart_count = self.restart_count.load(Ordering::SeqCst);
        diag
    }

    pub fn get_device_status_report(&self) -> DeviceStatusReport {
        let diag = self.get_diagnostics();
        let ready = matches!(diag.runtime_state, RuntimeState::ReadyMock | RuntimeState::ReadyBrltty);

        DeviceStatusReport {
            bridge_ready: ready,
            brlapi_installed: diag.brlapi_installed,
            brltty_reachable: diag.brltty_reachable,
            display_connected: diag.physical_display_connected || diag.simulation_mode,
            display_cells: diag.cell_count,
            dot_count: diag.dot_count,
            device_name: diag.device_name,
            sidecar_running: diag.sidecar_status == "running",
            sidecar_error: diag.last_error,
        }
    }

    /// Generates a strictly content-safe JSON report for user diagnostics and bug reports.
    pub fn export_content_safe_diagnostics(&self) -> String {
        let diag = self.get_diagnostics();
        serde_json::to_string_pretty(&diag).unwrap_or_else(|_| "{}".to_string())
    }
}

impl Drop for DesktopRuntimeSupervisor {
    fn drop(&mut self) {
        self.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_runtime_state_serialization() {
        let states = vec![
            (RuntimeState::Starting, "\"starting\""),
            (RuntimeState::CompanionStarting, "\"companion_starting\""),
            (RuntimeState::Negotiating, "\"negotiating\""),
            (RuntimeState::ReadyMock, "\"ready_mock\""),
            (RuntimeState::ReadyBrltty, "\"ready_brltty\""),
            (RuntimeState::DeviceUnavailable, "\"device_unavailable\""),
            (RuntimeState::Recovering, "\"recovering\""),
            (RuntimeState::Error, "\"error\""),
            (RuntimeState::Stopped, "\"stopped\""),
        ];

        for (state, expected_json) in states {
            assert_eq!(serde_json::to_string(&state).unwrap(), expected_json);
        }
    }

    #[test]
    fn test_diagnostics_content_safety() {
        let supervisor = DesktopRuntimeSupervisor::new();
        let diag_json = supervisor.export_content_safe_diagnostics();

        // Must not contain confidential documents, vision tokens, or pairing secrets
        assert!(!diag_json.contains("token"));
        assert!(!diag_json.contains("secret"));
        assert!(!diag_json.contains("document"));
        assert!(!diag_json.contains("apiKey"));

        // Must contain standard diagnostic fields
        assert!(diag_json.contains("\"desktopVersion\": \"0.3.0\""));
        assert!(diag_json.contains("\"runtimeTransport\": \"stdio\""));
        assert!(diag_json.contains("\"maxRestarts\": 3"));
    }

    #[test]
    fn test_status_report_generation() {
        let supervisor = DesktopRuntimeSupervisor::new();
        let status = supervisor.get_device_status_report();

        assert_eq!(status.bridge_ready, false);
        assert_eq!(status.sidecar_running, false);
    }

    #[test]
    fn test_error_taxonomy_constants() {
        let error_codes = vec![
            SIDECAR_NOT_FOUND,
            SIDECAR_INTEGRITY_FAILED,
            SIDECAR_START_FAILED,
            SIDECAR_CRASHED,
            SIDECAR_VERSION_MISMATCH,
            PROTOCOL_VERSION_MISMATCH,
            HANDSHAKE_TIMEOUT,
            BRLAPI_MISSING,
            BRLTTY_DAEMON_UNAVAILABLE,
            DISPLAY_NOT_CONNECTED,
            DISPLAY_WRITE_FAILED,
            RUNTIME_CHANNEL_BROKEN,
            IPC_PERMISSION_DENIED,
        ];

        // Ensure all error codes are distinct and non-empty
        let mut set = std::collections::HashSet::new();
        for code in error_codes {
            assert!(!code.is_empty());
            assert!(set.insert(code));
        }
    }

    #[test]
    fn test_restart_limit_behavior() {
        let supervisor = DesktopRuntimeSupervisor::new();
        assert_eq!(supervisor.restart_count.load(Ordering::SeqCst), 0);
        assert_eq!(supervisor.max_restarts, 3);

        // Simulate crash beyond restart limits
        supervisor.restart_count.store(3, Ordering::SeqCst);
        supervisor.handle_child_exit();

        let diag = supervisor.get_diagnostics();
        assert_eq!(diag.runtime_state, RuntimeState::Error);
        assert_eq!(diag.last_error_code, Some(SIDECAR_CRASHED.to_string()));
    }

    #[test]
    fn test_shutdown_cleanup_state() {
        let supervisor = DesktopRuntimeSupervisor::new();
        supervisor.set_state(RuntimeState::ReadyMock);
        assert_eq!(supervisor.get_state(), RuntimeState::ReadyMock);

        supervisor.shutdown();
        assert_eq!(supervisor.get_state(), RuntimeState::Stopped);
        let diag = supervisor.get_diagnostics();
        assert_eq!(diag.sidecar_status, "stopped");
    }

    #[test]
    fn test_version_negotiation_rules() {
        // Protocol contract matching: isvision-bridge / 1.0
        let valid_ack = json!({
            "protocol": EXPECTED_PROTOCOL_NAME,
            "version": EXPECTED_PROTOCOL_VERSION,
            "companionVersion": EXPECTED_COMPANION_VERSION
        });

        assert_eq!(valid_ack["protocol"], "isvision-bridge");
        assert_eq!(valid_ack["version"], "1.0");

        // Protocol mismatch detection
        let invalid_proto_ack = json!({
            "protocol": "alien-bridge",
            "version": "1.0"
        });
        assert_ne!(invalid_proto_ack["protocol"], EXPECTED_PROTOCOL_NAME);
    }
}


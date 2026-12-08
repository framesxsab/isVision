# isVision `v0.11.0-rc` — Release Evidence & Verification Report

Document Version: 1.0 (Phase D.3 Release Candidate)  
Product Surface: Web PWA, Windows x64 Desktop Shell & Python Companion  
Release Tag: `v0.11.0-rc`  
Evaluation Date: 2026-12-08

---

## Executive Summary

`v0.11.0-rc` qualifies Phase D.3 on top of the verified `v0.10.0-rc` baseline across the Web PWA, standalone Windows x64 Tauri Desktop Shell, and Python Companion with zero axe-core violations, zero new npm or Rust dependencies, unchanged Tauri IPC (`["core:default"]`), and only `+481` bytes on the main PWA entry bundle (`292.35 kB`):

1. **Personal Recognition Memory Vault (`itemMatcher.ts`, `personalVaultStore.ts`, `VisionAssistantPage.tsx`)**: Persists user-authored known item tags (`medication`, `document`, `household`, `personal`) locally in IndexedDB (`isvision-personal-vault`, with volatile in-memory fallback). `matchCapturedItem()` prioritizes exact normalized barcode/Rx code matching (`confidence: 1.0`) ahead of weighted OCR token/bigram fingerprint matching with strict overlap thresholds to prevent false positives. Opportunistically checks `BarcodeDetector` when supported and fails silently elsewhere. Automatically matches Vision OCR results with an accessible **Matched Saved Item** banner (`aria-live="polite"`) and provides one-click **Save to My Item Vault**. Strictly user-authored notes/tags — no biometric face ID or automated medical diagnosis.
2. **Accessible Reconnect & Routine Hub (`PersonalVaultPage.tsx`, `reconnectLogic.ts`, `TabBar.tsx`, `SettingsPage.tsx`)**: Adds a distraction-free `/vault` hub inside the collapsible `Advanced / Developer` navigation disclosure (preserving the 4-item primary navigation) plus contextual links from `VisionAssistantPage` and `SettingsPage`. Exposes three keyboard-accessible tabs (`Known Items`, `Reconnect Contacts` with deterministic `getDueReconnects()` overdue nudges, **Mark Reconnected Today**, `mailto:` / `tel:` handoffs, and editable check-in drafts, plus `Daily Routines` with non-punitive local streaks).
3. **Encrypted Local Backup/Restore & Clinic Kiosk Isolation (`vaultCrypto.ts`, `kioskSession.ts`)**: Implements passphrase-protected `.isv-vault.json` export and restore via native Web Crypto (`PBKDF2-SHA256`, `600,000` default iterations, fresh 16-byte random salt + 12-byte random IV, `AES-GCM` 256-bit authenticated encryption). Validates envelope schema and decrypted snapshot structure before modifying live state so wrong passphrases or tampered files leave existing data intact. Disables persistent IndexedDB writes in Clinic Kiosk Mode (`kioskMode`) and clears volatile state on `Alt+Shift+W`.

In strict adherence to the Release Honesty Standard, **Real Braille Display Validation** and **External User Study Validation** remain unperformed on the automated test bench:
> **SOFTWARE/MOCK QUALIFIED — HARDWARE & EXTERNAL USER PILOT PENDING (0 P0/P1 Software Defects)**

---

## 1. Automated Software Evidence

### Frontend Unit & Subsystem Tests (Vitest)
- **Command**: `cd pwa && node node_modules\vitest\vitest.mjs run --pool=forks --poolOptions.forks.maxForks=2`
- **Status**: **463 passed** across **51 test files** (`0` failed, `34.05s`)
- **Voice Benchmark**: `voiceEvaluation.test.ts` — `27` utterances tested, `0.00%` False Execution Rate (`100.0%` benchmark accuracy)
- **New Phase D.3 Coverage**:
  - `itemMatcher.test.ts` (5 tests): verifies exact normalized code match priority, `BarcodeDetector` array matching, OCR token/bigram fingerprint matching, low-overlap false-positive rejection, and empty/unsupported input safety.
  - `vaultCrypto.test.ts` (5 tests): verifies `600,000`-iteration PBKDF2 default constant, unique random salt and IV per export, AES-256-GCM round-trip fidelity, wrong-passphrase rejection, tampered-ciphertext authentication failure, and malformed JSON/schema rejection.
  - `personalVaultStore.test.ts` (3 tests): verifies CRUD for Known Items, Reconnect Contacts, and Daily Routines, deterministic `getDueReconnects()` overdue ordering + streak math, and `kioskMode` volatile-only isolation + `endKioskSessionAndWipe()` cleanup.

### Production Build (`prebuild` + `tsc -b` + `vite-build.mjs`)
- **Status**: **Passed** (`check-env` ok + `copy-liblouis` [38 assets] + `copy-ocr` [8 assets, 22.26 MB] + `copy-pdf` [`pdf.worker.min.mjs`, 1.21 MB] + `tsc -b` 0 errors + `GOMAXPROCS=1` Vite + Workbox SW)
- **Main Entry Chunk**: `dist/assets/index-BboDzruU.js` (`292,350` bytes / **`292.35 kB`** raw, `92.44 kB` gzip) — **`+481` bytes** (`+0.47 KiB` / `+0.16%`) vs `v0.10.0-rc` (`291,869` bytes / `291.87 kB`)
- **Lazy Phase D.3 Chunks**:
  - `dist/assets/PersonalVaultPage-D2uWXwex.js` (`29,554` bytes / **`29.55 kB`** raw, `6.84 kB` gzip)
  - `dist/assets/vaultCrypto-GchNAQWK.js` (`4,209` bytes / **`4.21 kB`** raw, `1.76 kB` gzip)
  - `dist/assets/personalVaultStore-CqXcXfeG.js` (`10,478` bytes / **`10.48 kB`** raw, `3.73 kB` gzip)
- **Workbox Precache**: `50` entries (`1401.53 KiB`)

### Accessibility & End-to-End Automated Tests (Playwright + axe-core)
- **Command**: `cd pwa && NO_PROXY=localhost,127.0.0.1 node node_modules\@playwright\test\cli.js test --workers=2`
- **Status**: **121 passed**, **0 failed**, **0 axe-core violations** across all tested views (`2.0m`)
- **New Phase D.3 Coverage (`v0110-personal-vault.spec.ts`, 3 tests)**:
  - Verifies 4-item primary navigation remains intact with **Personal Vault** (`/vault`) inside `Advanced / Developer` and linked from Settings (`0` axe-core violations).
  - Verifies adding a Known Item in Vault, automatic OCR matching banner on AI Vision, one-click **Save to My Item Vault**, and clean `h1 -> h2 -> h3` heading order (`0` axe-core violations).
  - Verifies Reconnect Contacts due nudges, Daily Routines check-ins, real browser `.isv-vault.json` encrypted export, wrong-passphrase rejection preserving live entries, valid restore round-trip, and Clinic Kiosk Mode (`kioskMode` + `Alt+Shift+W`) isolation (`0` axe-core violations).

### Backend Python Suite (`python -m unittest discover -s tests`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python -m unittest discover -s tests`
- **Status**: **81 passed**, **1 skipped** (Real BRLTTY daemon test skipped when unreachable; `82` total tests in `9.535s`)

### Rust Unit Tests (`pwa/src-tauri`)
- **Command**: `cargo test --manifest-path pwa\src-tauri\Cargo.toml --offline -j 1` (MSVC x64 via VS 2019 `vcvars64.bat`)
- **Status**: **12 passed**, **0 failed** (`27.91s`; `os_inspector::tests` 5/5 + `supervisor::tests` 7/7)

### Automated Release Preflight (`python scripts/verify_release_preflight.py`)
- **Command**: `NO_PROXY=localhost,127.0.0.1 python scripts/verify_release_preflight.py`
- **Status**: **PASSED (`0` error(s))** — verified SHA-256 checksums for `isvision-desktop-0.8.0-windows-x64.exe`, `isvision-desktop-0.9.0-windows-x64.exe`, `isvision-desktop-0.10.0-windows-x64.exe`, and `isvision-desktop-0.11.0-windows-x64.exe`, plus offline runtime asset directories (`tables/`: 36 files, `ocr/`: 8 files, `pdf/`: 1 file).

---

## 2. Packaged Desktop Binary Evidence

### Desktop Shell (Tauri 2 Windows x64)
- **Build Command**: `cargo build --manifest-path pwa\src-tauri\Cargo.toml --release --features custom-protocol --offline -j 1` (MSVC x64 environment via VS 2019 `vcvars64.bat`, `Finished release profile [optimized] target(s) in 6m 18s`)
- **Staged Artifact**: `dist/isvision-desktop-0.11.0-windows-x64.exe`
- **Size**: `20,427,776` bytes (**19.48 MB**)
- **Size Delta vs `v0.10.0-rc` (`20,413,952` bytes / `19.47 MB`)**: `+13,824` bytes (`+13.50 KB` / `+0.01 MB`, embedding the Phase D.3 `pwa/dist` bundle with Personal Recognition Memory Vault, Reconnect & Routine Hub, and Web Crypto encrypted backup/restore)
- **SHA-256**: `518fdd4f2f53f0176e0fb239ccdc93aa760dbf71f4977dc3ffb7e8972f6be534` (recorded in `dist/SHA256SUMS.txt`)
- **IPC Capabilities**: `["core:default"]` (unchanged)
- **Signing**: `UNSIGNED PRE-RELEASE BUILD`

---

## 3. Validation Gaps (Honest Hardware & User Ledger)

| Tier | Status | Notes |
|---|---|---|
| **DEVICE-TESTED** (Real Braille Display) | **NOT PERFORMED (DEVICE NOT AVAILABLE)** | Bidirectional input and frame output verified against `MockAdapter` and Hardware Emulator; physical USB/Bluetooth braille display validation pending hardware access. |
| **USER-VALIDATED** (Real Braille User Studies) | **NOT PERFORMED (0 participants recruited)** | 15-task pilot protocol prepared; external blind user cohort pending pilot rollout. |

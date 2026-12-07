#!/usr/bin/env python3
"""Reproducible Build and Packaging Script for isVision Companion.

Implements Phase 7 Sections 35, 36, 38, 39, 53:
- Cleans prior build artifacts.
- Validates version consistency.
- Bundles using PyInstaller (single-file executable for Windows x64).
- Runs automated smoke tests against the packaged binary.
- Computes SHA-256 checksum and produces release-manifest.json.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DIST_DIR = os.path.join(REPO_ROOT, "dist")
BUILD_DIR = os.path.join(REPO_ROOT, "build")
ENTRY_POINT = os.path.join(REPO_ROOT, "tools", "bridge", "server.py")

COMPANION_VERSION = "0.3.0"
PROTOCOL_VERSION = "1.0"
ARTIFACT_NAME = f"isvision-companion-{COMPANION_VERSION}-windows-x64.exe"
EXE_PATH = os.path.join(DIST_DIR, ARTIFACT_NAME)


def clean() -> None:
    print("[1/5] Cleaning previous build artifacts...")
    for path in [DIST_DIR, BUILD_DIR]:
        if os.path.exists(path):
            shutil.rmtree(path)
    os.makedirs(DIST_DIR, exist_ok=True)
    # Also clean PyInstaller .spec file if left behind
    spec_path = os.path.join(REPO_ROOT, "server.spec")
    if os.path.exists(spec_path):
        os.remove(spec_path)


def package_binary() -> str:
    print(f"[2/5] Packaging {ARTIFACT_NAME} with PyInstaller...")
    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--onefile",
        "--clean",
        "--name",
        f"isvision-companion-{COMPANION_VERSION}-windows-x64",
        "--distpath",
        DIST_DIR,
        "--workpath",
        BUILD_DIR,
        "--paths",
        REPO_ROOT,
        "--hidden-import",
        "websockets",
        "--hidden-import",
        "websockets.server",
        ENTRY_POINT,
    ]
    print("Running command:", " ".join(cmd))
    res = subprocess.run(cmd, cwd=REPO_ROOT)
    if res.returncode != 0:
        print("PyInstaller build failed!", file=sys.stderr)
        sys.exit(res.returncode)

    if not os.path.exists(EXE_PATH):
        # Check if it was created under standard name
        alt_path = os.path.join(DIST_DIR, f"isvision-companion-{COMPANION_VERSION}-windows-x64.exe")
        if os.path.exists(alt_path):
            return alt_path
        raise FileNotFoundError(f"Built executable not found at {EXE_PATH}")

    return EXE_PATH


def smoke_test(binary_path: str) -> None:
    print(f"[3/5] Running automated smoke tests against packaged binary: {binary_path}...")

    # 1. Version test
    res = subprocess.run([binary_path, "--version"], capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"--version failed with code {res.returncode}: {res.stderr}")
    print("  [OK] --version output:")
    for line in res.stdout.strip().splitlines():
        print(f"    {line}")
    assert f"isVision Companion {COMPANION_VERSION}" in res.stdout, "Version string mismatch"

    # 2. Doctor diagnostics test
    res = subprocess.run([binary_path, "doctor"], capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"doctor failed with code {res.returncode}: {res.stderr}")
    print("  [OK] doctor output:")
    for line in res.stdout.strip().splitlines():
        print(f"    {line}")
    assert "Mock adapter: Available" in res.stdout, "Mock adapter missing from diagnostics"
    assert "Loopback bind: OK" in res.stdout, "Loopback bind failed in diagnostics"

    # 3. Port collision test
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 8765))
    s.listen(1)
    res = subprocess.run([binary_path, "--port", "8765"], capture_output=True, text=True)
    s.close()
    assert res.returncode != 0, "Binary did not fail on port collision"
    assert "already in use" in res.stderr, "Binary did not report port collision"
    print("  [OK] port collision handled cleanly")

    # 4. Stdio transport test
    p = subprocess.Popen(
        [binary_path, "--transport", "stdio", "--adapter", "mock"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    p.stdin.write(json.dumps({"id": "st-1", "type": "hello", "protocol": PROTOCOL_VERSION and "isvision-bridge", "version": "1.0"}) + "\n")
    p.stdin.flush()
    line = p.stdout.readline()
    p.stdin.close()
    p.wait(timeout=5)
    resp = json.loads(line)
    assert resp["type"] == "hello_ack", "Packaged binary stdio hello_ack failed"
    p.stdout.close()
    p.stderr.close()
    print("  [OK] stdio transport verified on packaged binary")

    print("All packaged binary smoke tests passed!")


def generate_checksums(binary_path: str) -> str:
    print("[4/5] Computing SHA-256 checksum...")
    sha = hashlib.sha256()
    with open(binary_path, "rb") as f:
        while chunk := f.read(65536):
            sha.update(chunk)
    digest = sha.hexdigest()

    checksum_file = os.path.join(DIST_DIR, "SHA256SUMS.txt")
    with open(checksum_file, "w", encoding="utf-8") as f:
        f.write(f"{digest}  {os.path.basename(binary_path)}\n")
    print(f"  SHA-256: {digest}")
    print(f"  Saved to: {checksum_file}")
    return digest


def generate_release_manifest(binary_path: str, checksum: str) -> None:
    print("[5/5] Generating release-manifest.json...")
    stat = os.stat(binary_path)
    manifest = {
        "schemaVersion": 1,
        "product": "isVision",
        "release": COMPANION_VERSION,
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "bridgeProtocol": PROTOCOL_VERSION,
        "artifacts": {
            "windows-x64": {
                "name": os.path.basename(binary_path),
                "type": "executable",
                "platform": "windows-x64",
                "sizeBytes": stat.st_size,
                "sha256": checksum,
                "signingStatus": "Unsigned (community/self-built binary)",
                "minOsVersion": "Windows 10 x64 (Build 19041+)",
            }
        },
        "supportedModes": [
            "Mode A (PWA Only)",
            "Mode B (PWA + Local Companion Mock)",
            "Mode C (PWA + Companion + BRLTTY)",
        ],
    }

    manifest_path = os.path.join(DIST_DIR, "release-manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    # Also copy to root for repository reference
    root_manifest_path = os.path.join(REPO_ROOT, "release-manifest.json")
    with open(root_manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"  Saved manifest to {manifest_path} and {root_manifest_path}")


def main() -> None:
    print("=" * 60)
    print("  isVision Companion Packaging Pipeline (Phase 7)")
    print("=" * 60)
    clean()
    binary_path = package_binary()
    smoke_test(binary_path)
    checksum = generate_checksums(binary_path)
    generate_release_manifest(binary_path, checksum)
    print("\n[OK] Packaging pipeline completed successfully!")


if __name__ == "__main__":
    main()

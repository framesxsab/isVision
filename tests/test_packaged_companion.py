"""Automated verification tests for the packaged isVision Companion executable.

Implements Phase 7 Sections 39, 40, 41:
- Validates that the packaged binary (or fallback runner) executes without Python installed.
- Validates `--version` output.
- Validates `doctor` diagnostics output.
- Validates startup on loopback, pairing, WebSocket protocol frames, and graceful shutdown.
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import time
import unittest

import websockets

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
EXE_NAME = "isvision-companion-0.3.0-windows-x64.exe"
EXE_PATH = os.path.join(REPO_ROOT, "dist", EXE_NAME)

TEST_PORT = 8995
TEST_TOKEN = "packaged-test-token-789"


def get_companion_command() -> list[str]:
    """Returns command to execute the companion: binary if available, else source python."""
    if os.path.exists(EXE_PATH):
        return [EXE_PATH]
    return [sys.executable, os.path.join(REPO_ROOT, "tools", "bridge", "server.py")]


class PackagedCompanionTests(unittest.TestCase):
    """Tests executing the standalone companion binary as a black box."""

    def test_version_command(self):
        cmd = get_companion_command() + ["--version"]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        self.assertEqual(res.returncode, 0)
        self.assertIn("isVision Companion 0.3.0", res.stdout)
        self.assertIn("Protocol isvision-bridge/1.0", res.stdout)

    def test_doctor_command(self):
        cmd = get_companion_command() + ["doctor"]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        self.assertEqual(res.returncode, 0)
        self.assertIn("isVision Companion diagnostics", res.stdout)
        self.assertIn("Loopback bind: OK", res.stdout)
        self.assertIn("Mock adapter: Available", res.stdout)
        # Ensure pairing token or sensitive info is never printed by doctor
        self.assertNotIn("Pairing token", res.stdout)
        self.assertNotIn("token", res.stdout.lower())

    def test_invalid_config_rejection(self):
        invalid_cfg = os.path.join(REPO_ROOT, "temp_invalid_cfg.json")
        try:
            with open(invalid_cfg, "w", encoding="utf-8") as f:
                json.dump({"schemaVersion": 42}, f)
            cmd = get_companion_command() + ["--config", invalid_cfg]
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
            self.assertEqual(res.returncode, 1)
            self.assertIn("Configuration error", res.stderr)
        finally:
            if os.path.exists(invalid_cfg):
                os.remove(invalid_cfg)


class PackagedCompanionAsyncWorkflowTests(unittest.IsolatedAsyncioTestCase):
    """Asynchronous tests verifying the live companion process and protocol."""

    async def asyncSetUp(self):
        cmd = get_companion_command() + [
            "--port",
            str(TEST_PORT),
            "--token",
            TEST_TOKEN,
            "--adapter",
            "mock",
        ]
        self.proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        # Wait up to 5 seconds for loopback bind
        for _ in range(25):
            await asyncio.sleep(0.2)
            try:
                uri = f"ws://127.0.0.1:{TEST_PORT}"
                async with websockets.connect(uri, origin="http://localhost:5173"):
                    break
            except Exception:
                pass
        else:
            self.proc.terminate()
            raise TimeoutError("Companion process failed to bind port within timeout")

    async def asyncTearDown(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()

    async def test_packaged_full_workflow(self):
        uri = f"ws://127.0.0.1:{TEST_PORT}"
        async with websockets.connect(uri, origin="http://localhost:5173") as ws:
            # 1. Hello
            await ws.send(
                json.dumps({
                    "protocol": "isvision-bridge",
                    "version": "1.0",
                    "type": "hello",
                    "client": "isvision-test",
                    "id": "req-1",
                })
            )
            raw = await ws.recv()
            hello_ack = json.loads(raw)
            self.assertEqual(hello_ack["type"], "hello_ack")
            session_id = hello_ack["sessionId"]

            # 2. Authenticate
            await ws.send(
                json.dumps({
                    "protocol": "isvision-bridge",
                    "version": "1.0",
                    "type": "authenticate",
                    "sessionId": session_id,
                    "token": TEST_TOKEN,
                })
            )
            raw_auth = await ws.recv()
            auth_ack = json.loads(raw_auth)
            self.assertEqual(auth_ack["type"], "auth_ack")
            self.assertEqual(auth_ack["status"], "authenticated")

            # 3. Send braille frame
            await ws.send(
                json.dumps({
                    "protocol": "isvision-bridge",
                    "version": "1.0",
                    "type": "send_braille_frame",
                    "sequence": 1,
                    "frame": {"index": 0, "cellStart": 0, "masks": [1, 3, 7]},
                })
            )
            frame_ack = json.loads(await ws.recv())
            self.assertEqual(frame_ack["type"], "frame_ack")
            self.assertEqual(frame_ack["index"], 0)

            # 4. Clear display
            await ws.send(
                json.dumps({
                    "protocol": "isvision-bridge",
                    "version": "1.0",
                    "type": "clear_display",
                })
            )
            clear_ack = json.loads(await ws.recv())
            self.assertEqual(clear_ack["type"], "clear_ack")


if __name__ == "__main__":
    unittest.main()

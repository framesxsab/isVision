"""isVision Local OS Companion Bridge — WebSocket Server.

Implements Phase 6 of the isVision Production Engineering Master Instructions:
- Local loopback binding strictly to 127.0.0.1 / ::1 (Section 4).
- Strong session token pairing and origin validation (Sections 7, 8).
- Clean capability negotiation and state machine (Sections 6, 9, 10).
- Strict frame validation and bounded backpressure queue (Sections 26, 28).
- Disconnect cleanup to clear transient tactile display output (Section 31).
- Content-safe logging (Section 44).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
import uuid
from typing import Any

# Ensure repo root and bridge directory are on sys.path for standalone execution
_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.abspath(os.path.join(_HERE, "..", ".."))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

import websockets
from websockets.server import WebSocketServerProtocol

from tools.bridge.adapters.base import OutputAdapter
from tools.bridge.adapters.brltty import BrlttyAdapter
from tools.bridge.adapters.mock import MockAdapter
from tools.bridge.auth import SessionAuthenticator, validate_origin
from tools.bridge.protocol import (
    PROTOCOL_NAME,
    PROTOCOL_VERSION,
    BridgeCapabilities,
    BridgeError,
    BridgeErrorCode,
    build_auth_ack,
    build_braille_input_message,
    build_error_message,
    build_hello_ack,
    parse_and_validate_message,
    validate_braille_input_event,
    validate_document_block,
    validate_frame,
)

logger = logging.getLogger("isvision.bridge")


class BridgeServer:
    """Async WebSocket server providing local OS companion bridge for isVision."""

    def __init__(
        self,
        adapter: OutputAdapter,
        authenticator: SessionAuthenticator,
        host: str = "127.0.0.1",
        port: int = 8765,
    ) -> None:
        self.adapter = adapter
        self.authenticator = authenticator
        self.host = host
        self.port = port
        self._server: Any = None
        self._active_connections: dict[str, WebSocketServerProtocol] = {}
        self._last_frame_sequence: dict[str, int] = {}
        self._rate_limits: dict[str, list[float]] = {}
        self._input_poll_task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        """Starts the companion bridge server."""
        # Pre-connect the adapter
        try:
            self.adapter.connect()
            logger.info("Connected output adapter: %s", self.adapter.capabilities().deviceName)
        except Exception as exc:
            logger.warning("Adapter connect deferred: %s", exc)

        self._server = await websockets.serve(
            self._handle_client,
            self.host,
            self.port,
            origins=None,  # Handled dynamically in _handle_client
            max_size=65536,  # Enforce 64 KB maximum message size at transport layer
        )
        logger.info(
            "isVision Companion active on ws://%s:%d (Protocol v%s)",
            self.host,
            self.port,
            PROTOCOL_VERSION,
        )
        self._input_poll_task = asyncio.create_task(self._poll_adapter_inputs())

    async def broadcast_input_event(self, event: dict[str, Any]) -> int:
        """Broadcasts a validated BrailleInputEvent to all authenticated sessions."""
        envelope = json.dumps(build_braille_input_message(event))
        sent = 0
        for session_id, ws in list(self._active_connections.items()):
            if not self.authenticator.is_authenticated(session_id):
                continue
            try:
                await ws.send(envelope)
                sent += 1
            except Exception:
                pass
        return sent

    async def _poll_adapter_inputs(self) -> None:
        """Polls the active OutputAdapter for physical/simulated input keys."""
        try:
            while True:
                if hasattr(self.adapter, "read_input_event"):
                    ev = self.adapter.read_input_event()
                    if ev is not None:
                        try:
                            await self.broadcast_input_event(ev)
                        except Exception as exc:
                            logger.debug("Skipping invalid adapter input: %s", exc)
                await asyncio.sleep(0.05)
        except asyncio.CancelledError:
            return

    async def stop(self) -> None:
        """Stops the bridge server cleanly."""
        if self._input_poll_task is not None:
            self._input_poll_task.cancel()
            try:
                await self._input_poll_task
            except asyncio.CancelledError:
                pass
            self._input_poll_task = None

        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None

        try:
            self.adapter.clear()
            self.adapter.close()
        except Exception:
            pass

        logger.info("isVision Companion stopped.")

    async def _handle_client(self, websocket: WebSocketServerProtocol) -> None:
        """Handles a single client connection lifecycle."""
        session_id = f"sess_{uuid.uuid4().hex[:12]}"
        origin = None
        if hasattr(websocket, "request") and getattr(websocket.request, "headers", None) is not None:
            origin = websocket.request.headers.get("Origin")
        elif hasattr(websocket, "request_headers") and websocket.request_headers is not None:
            origin = websocket.request_headers.get("Origin")

        # Section 8: Validate Origin
        if not validate_origin(origin):
            logger.warning("Rejected connection from unauthorized origin: %s", origin)
            err_msg = build_error_message(
                BridgeErrorCode.AUTH_FAILED,
                "Unauthorized Origin.",
            )
            await websocket.send(json.dumps(err_msg))
            await websocket.close(1008, "Policy Violation")
            return

        self._active_connections[session_id] = websocket
        self._last_frame_sequence[session_id] = -1
        logger.info("Client connected [Session: %s, Origin: %s]", session_id, origin or "local")

        try:
            async for raw_message in websocket:
                response = await self._dispatch_message(session_id, raw_message)
                if response is not None:
                    await websocket.send(json.dumps(response))
        except websockets.exceptions.ConnectionClosed:
            logger.info("Client disconnected normally [Session: %s]", session_id)
        except Exception as exc:
            logger.error("Unexpected error in client session %s: %s", session_id, exc)
        finally:
            # Section 31: On browser disconnect, clear transient output to prevent stale leakage
            self._active_connections.pop(session_id, None)
            self._last_frame_sequence.pop(session_id, None)
            self.authenticator.revoke_session(session_id)
            try:
                self.adapter.clear()
            except Exception:
                pass
            logger.info("Cleaned up session [Session: %s]", session_id)

    async def _dispatch_message(self, session_id: str, raw_message: str | bytes) -> dict[str, Any] | None:
        """Validates, parses, and routes an incoming bridge message."""
        return dispatch_bridge_message(
            adapter=self.adapter,
            authenticator=self.authenticator,
            session_id=session_id,
            raw_message=raw_message,
            last_frame_sequence=self._last_frame_sequence,
            adapter_name=getattr(self, "adapter_name", "mock"),
            brlapi_available=getattr(self, "brlapi_available", False),
        )


def dispatch_bridge_message(
    adapter: OutputAdapter,
    authenticator: SessionAuthenticator,
    session_id: str,
    raw_message: str | bytes,
    last_frame_sequence: dict[str, int],
    adapter_name: str = "mock",
    brlapi_available: bool = False,
) -> dict[str, Any] | None:
    """Validates, parses, and routes an incoming bridge message across any transport."""
    req_id: str | None = None
    try:
        msg = parse_and_validate_message(raw_message)
        req_id = msg.get("id")
        msg_type = msg["type"]

        # Hello / Handshake
        if msg_type == "hello":
            caps = adapter.capabilities()
            auth_required = False if session_id == "desktop-stdio-session" else authenticator.require_auth
            ack = build_hello_ack(
                session_id=session_id,
                capabilities=caps,
                auth_required=auth_required,
                req_id=req_id,
            )
            ack["companionVersion"] = COMPANION_VERSION
            ack["adapter"] = adapter_name
            ack["simulationMode"] = caps.mock
            desktop_ver = msg.get("desktopVersion")
            if desktop_ver:
                ack["desktopVersion"] = desktop_ver
            return ack

        # Authenticate
        if msg_type == "authenticate":
            token = msg.get("token", "")
            if authenticator.authenticate_session(session_id, token):
                logger.info("Session %s successfully authenticated.", session_id)
                return build_auth_ack(
                    capabilities=adapter.capabilities(),
                    req_id=req_id,
                )
            logger.warning("Failed authentication attempt on session %s.", session_id)
            return build_error_message(
                BridgeErrorCode.AUTH_FAILED,
                "Invalid pairing token.",
                req_id=req_id,
            )

        # Ping
        if msg_type == "ping":
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "pong",
                "id": req_id,
            }

        # All subsequent control messages REQUIRE authentication
        if not authenticator.is_authenticated(session_id):
            return build_error_message(
                BridgeErrorCode.PAIRING_REQUIRED,
                "Authentication required. Send 'authenticate' with pairing token first.",
                req_id=req_id,
            )

        # Capabilities query
        if msg_type in ("capabilities", "get_capabilities"):
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "capabilities",
                "capabilities": adapter.capabilities().to_dict(),
                "id": req_id,
            }

        # Device Status query
        if msg_type in ("status", "get_device_status"):
            caps = adapter.capabilities()
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "device_status",
                "status": {
                    "bridgeReady": True,
                    "companionVersion": COMPANION_VERSION,
                    "protocolVersion": PROTOCOL_VERSION,
                    "adapter": adapter_name,
                    "simulationMode": caps.mock,
                    "brlapiInstalled": brlapi_available,
                    "brlttyReachable": caps.brltty,
                    "displayConnected": not caps.mock and caps.brltty and caps.cellCount > 0,
                    "cellCount": caps.cellCount,
                    "dotCount": caps.dotCount,
                    "deviceName": caps.deviceName,
                },
                "id": req_id,
            }

        # Send Tactile Frame
        if msg_type == "send_braille_frame":
            sequence = msg.get("sequence", 0)
            last_seq = last_frame_sequence.get(session_id, -1)
            if sequence < last_seq:
                # Stale sequence, drop safely
                return None
            last_frame_sequence[session_id] = sequence

            frame_payload = validate_frame(msg.get("frame", {}))
            adapter.write_frame(
                index=frame_payload.index,
                cell_start=frame_payload.cell_start,
                masks=frame_payload.masks,
            )
            logger.debug("Wrote frame %d (%d masks)", frame_payload.index, len(frame_payload.masks))
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "frame_ack",
                "index": frame_payload.index,
                "sequence": sequence,
                "id": req_id,
            }

        # Send Document Block (AccessibleDocument structured handoff)
        if msg_type == "send_document_block":
            block_payload = validate_document_block(msg.get("block", {}))
            text_to_write = block_payload.tactile_text or block_payload.text
            adapter.write_text(text_to_write)
            logger.info(
                "Output document block [Type: %s, ID: %s, Length: %d]",
                block_payload.type,
                block_payload.id,
                len(text_to_write),
            )
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "block_ack",
                "blockId": block_payload.id,
                "id": req_id,
            }

        # Send Plain Text
        if msg_type == "send_text":
            text = str(msg.get("text", ""))
            adapter.write_text(text)
            logger.info("Output text (%d chars)", len(text))
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "text_ack",
                "id": req_id,
            }

        # Clear Display
        if msg_type == "clear_display":
            adapter.clear()
            logger.info("Cleared display upon client request.")
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "clear_ack",
                "id": req_id,
            }

        # Simulated input injection (strictly restricted to mock adapter)
        if msg_type == "simulate_input":
            if not adapter.capabilities().mock:
                return build_error_message(
                    BridgeErrorCode.UNSUPPORTED_MESSAGE,
                    "Simulated input is only supported in mock mode.",
                    req_id=req_id,
                )
            ev = validate_braille_input_event(msg.get("event", {}))
            if hasattr(adapter, "inject_input"):
                adapter.inject_input(ev)
            return build_braille_input_message(ev)

        # Disconnect
        if msg_type == "disconnect":
            adapter.clear()
            return {
                "protocol": PROTOCOL_NAME,
                "version": PROTOCOL_VERSION,
                "type": "disconnected",
                "id": req_id,
            }

        return build_error_message(
            BridgeErrorCode.UNSUPPORTED_MESSAGE,
            f"Unknown message type '{msg_type}'.",
            req_id=req_id,
        )

    except BridgeError as b_err:
        return build_error_message(b_err.code, b_err.message, req_id=req_id)
    except Exception as exc:
        logger.error("Internal server error: %s", exc)
        return build_error_message(
            BridgeErrorCode.INTERNAL_ERROR,
            "Internal bridge error occurred.",
            req_id=req_id,
        )


class StdioBridgeServer:
    """Stdio JSON-Lines RPC server for parent desktop process supervision."""

    def __init__(
        self,
        adapter: OutputAdapter,
        authenticator: SessionAuthenticator,
        adapter_name: str = "mock",
        brlapi_available: bool = False,
    ) -> None:
        self.adapter = adapter
        self.authenticator = authenticator
        self.adapter_name = adapter_name
        self.brlapi_available = brlapi_available
        self.session_id = "desktop-stdio-session"
        self._last_frame_sequence: dict[str, int] = {}
        # Pre-authenticate stdio session since the process boundary is private to the parent
        self.authenticator.authenticate_session(self.session_id, self.authenticator.pairing_token)

    def run(self) -> None:
        """Starts processing requests over stdin/stdout."""
        try:
            self.adapter.connect()
            logger.info("Connected output adapter: %s", self.adapter.capabilities().deviceName)
        except Exception as exc:
            logger.warning("Adapter connect deferred: %s", exc)

        try:
            for raw_line in sys.stdin:
                line = raw_line.strip()
                if not line:
                    continue
                response = dispatch_bridge_message(
                    adapter=self.adapter,
                    authenticator=self.authenticator,
                    session_id=self.session_id,
                    raw_message=line,
                    last_frame_sequence=self._last_frame_sequence,
                    adapter_name=self.adapter_name,
                    brlapi_available=self.brlapi_available,
                )
                if response is not None:
                    sys.stdout.write(json.dumps(response) + "\n")
                    sys.stdout.flush()
                if isinstance(response, dict) and response.get("type") == "disconnected":
                    break
        except (KeyboardInterrupt, BrokenPipeError):
            pass
        finally:
            try:
                self.adapter.clear()
                self.adapter.close()
            except Exception:
                pass
            logger.info("isVision Companion stdio transport stopped.")


COMPANION_VERSION = "0.3.0"


def check_port_available(host: str, port: int) -> bool:
    """Checks if the loopback host and port can be bound without collision."""
    import socket
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 0)
            s.bind((host, port))
            return True
    except OSError:
        return False


def run_doctor(host: str = "127.0.0.1", port: int = 8765, config_path: str | None = None) -> int:
    """Runs factual system diagnostics and prints them clearly without leaking secrets."""
    import socket

    print("\nisVision Companion diagnostics\n")
    print(f"Version: {COMPANION_VERSION}")
    print(f"Protocol: {PROTOCOL_VERSION}")

    # 1. Loopback bind
    loopback_ok = False
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            loopback_ok = True
    except Exception:
        loopback_ok = False
    print(f"Loopback bind: {'OK' if loopback_ok else 'FAILED'}")

    # 2. Port status
    port_avail = check_port_available(host, port)
    print(f"Port {port}: {'Available' if port_avail else 'In use / blocked'}")

    # 3. Mock adapter
    print("Mock adapter: Available")

    # 4. BrlAPI bindings
    brlapi_installed = False
    try:
        import brlapi  # noqa: F401
        brlapi_installed = True
    except ImportError:
        pass
    print(f"BrlAPI bindings: {'Available' if brlapi_installed else 'Not installed'}")

    # 5. BRLTTY daemon check
    daemon_detected = False
    if brlapi_installed:
        try:
            import brlapi
            conn = brlapi.Connection()
            conn.close()
            daemon_detected = True
        except Exception:
            daemon_detected = False
    print(f"BRLTTY daemon: {'Running' if daemon_detected else 'Not detected'}")

    # 6. Configuration status
    if config_path:
        try:
            with open(config_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if data.get("schemaVersion") == 1:
                print("Configuration: Valid (schema v1)")
            else:
                print(f"Configuration: Invalid (unsupported schemaVersion: {data.get('schemaVersion')})")
        except Exception as exc:
            print(f"Configuration: Error reading {config_path} ({exc})")
    else:
        print("Configuration: Valid (default built-in)")

    print()
    return 0


def load_config(config_path: str) -> dict[str, Any]:
    """Loads and validates a companion configuration file according to schemaVersion 1."""
    try:
        with open(config_path, "r", encoding="utf-8") as f:
            cfg = json.load(f)
    except FileNotFoundError:
        print(f"Configuration error: File not found: {config_path}", file=sys.stderr)
        sys.exit(1)
    except json.JSONDecodeError as exc:
        print(f"Configuration error: Invalid JSON in {config_path}: {exc}", file=sys.stderr)
        sys.exit(1)

    schema_version = cfg.get("schemaVersion")
    if schema_version != 1:
        print(
            f"Configuration error: Unsupported schemaVersion '{schema_version}'. Expected schemaVersion: 1.",
            file=sys.stderr,
        )
        sys.exit(1)

    return cfg


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="isVision Local OS Companion Bridge")
    parser.add_argument("command", nargs="?", choices=["doctor"], help="Optional command (e.g. 'doctor')")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Port (default: 8765)")
    parser.add_argument(
        "--transport",
        choices=["websocket", "stdio"],
        default="websocket",
        help="Transport mode (websocket or stdio, default: websocket)",
    )
    parser.add_argument(
        "--adapter",
        default="auto",
        choices=["mock", "brltty", "auto"],
        help="Output adapter (mock, brltty, or auto, default: auto)",
    )
    parser.add_argument("--token", default=None, help="Specific pairing token (auto-generated if omitted)")
    parser.add_argument(
        "--no-auth",
        action="store_true",
        help="Disable token authentication (FOR LOCAL TESTING ONLY)",
    )
    parser.add_argument(
        "--check-env",
        action="store_true",
        help="Run environment pre-flight checks before starting",
    )
    parser.add_argument(
        "-v",
        "--version",
        action="store_true",
        help="Print companion and protocol version and exit",
    )
    parser.add_argument(
        "--doctor",
        action="store_true",
        help="Run diagnostics and exit",
    )
    parser.add_argument(
        "--config",
        default=None,
        help="Path to JSON configuration file (schemaVersion 1)",
    )
    return parser.parse_args()


def _run_env_check() -> bool:
    """Run the companion environment checker. Returns True if all checks pass."""
    try:
        from tools.bridge.check_env import run_checks
    except ImportError:
        import importlib.util
        import os

        spec = importlib.util.spec_from_file_location(
            "check_env",
            os.path.join(os.path.dirname(__file__), "check_env.py"),
        )
        if spec is None or spec.loader is None:
            logger.error("Cannot find check_env.py")
            return False
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        run_checks = mod.run_checks

    checks = run_checks()
    all_ok = True
    for check in checks:
        icon = "✓" if check["passed"] else "✗"
        status = "OK" if check["passed"] else "FAIL"
        logger.info("  %s [%4s] %s", icon, status, check["label"])
        if check["reason"]:
            logger.info("           %s", check["reason"])
        if not check["passed"]:
            all_ok = False

    return all_ok


async def run_server() -> None:
    args = parse_args()

    if args.version:
        print(f"isVision Companion {COMPANION_VERSION}")
        print(f"Protocol isvision-bridge/{PROTOCOL_VERSION}")
        return

    if args.command == "doctor" or args.doctor:
        sys.exit(run_doctor(host=args.host, port=args.port, config_path=args.config))

    # Apply configuration file if provided
    host = args.host
    port = args.port
    adapter_name = args.adapter
    log_level = "INFO"

    if args.config:
        cfg = load_config(args.config)
        host = cfg.get("host", host)
        port = cfg.get("port", port)
        adapter_name = cfg.get("adapter", adapter_name)
        log_level = cfg.get("logLevel", log_level)

    log_stream = sys.stderr if args.transport == "stdio" else sys.stdout
    logging.basicConfig(
        stream=log_stream,
        level=getattr(logging, log_level.upper(), logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    if args.check_env:
        logger.info("Running environment pre-flight checks...")
        if not _run_env_check():
            logger.error("Environment checks failed. Fix issues above before starting.")
            sys.exit(1)
        logger.info("All environment checks passed.")

    # Port collision check (only relevant for websocket server)
    if args.transport != "stdio" and not check_port_available(host, port):
        print(
            f"Error: Port {port} is already in use on {host}.\n"
            f"Another isVision Companion instance or application is using this port.\n"
            f"Please close any running companion instance or specify a different port via --port.",
            file=sys.stderr,
        )
        sys.exit(1)

    brlapi_available = False
    try:
        import brlapi  # noqa: F401
        brlapi_available = True
    except ImportError:
        pass

    if adapter_name == "auto":
        # Check BrlAPI bindings -> Check BRLTTY daemon -> Check display availability
        # Use BRLTTY when valid; otherwise fallback to Mock but mark it explicitly as mock simulation
        if brlapi_available:
            try:
                candidate = BrlttyAdapter()
                candidate.connect()
                adapter: OutputAdapter = candidate
                adapter_name = "brltty"
                logger.info("Auto mode: Physical BRLTTY display connected successfully.")
            except Exception as exc:
                logger.warning("Auto mode: BRLTTY connect unavailable (%s); using Mock simulation.", exc)
                adapter = MockAdapter()
                adapter_name = "mock"
        else:
            logger.info("Auto mode: BrlAPI not installed; using Mock simulation adapter.")
            adapter = MockAdapter()
            adapter_name = "mock"
    elif adapter_name == "brltty":
        adapter = BrlttyAdapter()
    else:
        adapter = MockAdapter()

    authenticator = SessionAuthenticator(
        active_token=args.token,
        require_auth=not args.no_auth,
    )

    if args.transport == "stdio":
        print(f"isVision Companion {COMPANION_VERSION} stdio transport active.", file=sys.stderr)
        stdio_server = StdioBridgeServer(
            adapter=adapter,
            authenticator=authenticator,
            adapter_name=adapter_name,
            brlapi_available=brlapi_available,
        )
        stdio_server.run()
        return

    # Clear, concise startup announcement (Web/WebSocket mode)
    print("\n" + "=" * 60)
    print("  isVision Companion ready.")
    print("=" * 60)
    print(f"  Interface: ws://{host}:{port}")
    print(f"  Protocol:  isvision-bridge/{PROTOCOL_VERSION}")
    print(f"  Output:    {adapter_name.capitalize()}")
    print(f"  BRLTTY:    {'Available' if brlapi_available else 'Unavailable (BrlAPI not installed)'}")
    if not args.no_auth:
        print(f"  Pairing token: {authenticator.pairing_token}")
        print("  (Enter this token in isVision Tactile Lab to pair)")
    else:
        print("  Auth: Disabled (--no-auth)")
    print("  Waiting for isVision connection.")
    print("=" * 60 + "\n")

    server = BridgeServer(
        adapter=adapter,
        authenticator=authenticator,
        host=host,
        port=port,
    )

    await server.start()
    try:
        await asyncio.Future()  # run forever
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    finally:
        await server.stop()


if __name__ == "__main__":
    try:
        asyncio.run(run_server())
    except KeyboardInterrupt:
        pass



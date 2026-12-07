"""isVision Companion Bridge — Environment Pre-flight Checker.

Validates that the local system meets the requirements for running the
companion bridge server. Can be run standalone or invoked by the server
with --check-env.

Usage:
    python tools/bridge/check_env.py          # Human-readable
    python tools/bridge/check_env.py --json   # Machine-readable JSON
"""

from __future__ import annotations

import json
import socket
import sys


def check_python_version() -> dict:
    """Python >= 3.10 is required."""
    major, minor = sys.version_info[:2]
    passed = (major, minor) >= (3, 10)
    return {
        "id": "python-version",
        "label": f"Python {major}.{minor}",
        "passed": passed,
        "reason": "" if passed else f"Python >= 3.10 required, found {major}.{minor}",
        "suggestion": "" if passed else "Install Python 3.10 or later.",
    }


def check_websockets() -> dict:
    """The websockets library must be importable."""
    try:
        import websockets  # noqa: F401

        version = getattr(websockets, "__version__", "unknown")
        return {
            "id": "websockets",
            "label": f"websockets {version}",
            "passed": True,
            "reason": "",
            "suggestion": "",
        }
    except ImportError:
        return {
            "id": "websockets",
            "label": "websockets",
            "passed": False,
            "reason": "The 'websockets' package is not installed.",
            "suggestion": "Run: pip install websockets>=12.0",
        }


def check_brlapi() -> dict:
    """BrlAPI is optional — required only for the BRLTTY adapter."""
    try:
        import brlapi  # noqa: F401

        return {
            "id": "brlapi",
            "label": "brlapi (optional)",
            "passed": True,
            "reason": "",
            "suggestion": "",
        }
    except ImportError:
        return {
            "id": "brlapi",
            "label": "brlapi (optional)",
            "passed": True,  # Optional — not a failure
            "reason": "brlapi is not installed. The BRLTTY adapter will not be available.",
            "suggestion": "Install with: apt install python3-brlapi (Linux only).",
        }


def check_loopback(port: int = 8765) -> dict:
    """Can we bind to 127.0.0.1 on the default port?"""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))
        sock.close()
        return {
            "id": "loopback-bind",
            "label": f"Loopback 127.0.0.1:{port}",
            "passed": True,
            "reason": "",
            "suggestion": "",
        }
    except OSError as exc:
        return {
            "id": "loopback-bind",
            "label": f"Loopback 127.0.0.1:{port}",
            "passed": False,
            "reason": f"Cannot bind to 127.0.0.1:{port}: {exc}",
            "suggestion": f"Another process may be using port {port}. "
            f"Stop it or use --port to choose a different port.",
        }


def run_checks() -> list[dict]:
    """Run all pre-flight checks and return structured results."""
    return [
        check_python_version(),
        check_websockets(),
        check_brlapi(),
        check_loopback(),
    ]


def main() -> None:
    checks = run_checks()
    use_json = "--json" in sys.argv

    if use_json:
        all_passed = all(c["passed"] for c in checks)
        print(json.dumps({"checks": checks, "allPassed": all_passed}, indent=2))
    else:
        print()
        print("=" * 50)
        print("  isVision Companion — Environment Check")
        print("=" * 50)

        all_ok = True
        for check in checks:
            icon = "✓" if check["passed"] else "✗"
            status = "OK" if check["passed"] else "FAIL"
            print(f"  {icon} [{status:4s}] {check['label']}")
            if check["reason"]:
                print(f"           {check['reason']}")
            if not check["passed"] and check["suggestion"]:
                print(f"           → {check['suggestion']}")
                all_ok = False

        print()
        if all_ok:
            print("  All checks passed. Ready to start the companion bridge.")
        else:
            print("  Some checks failed. Fix the issues above before starting.")
        print("=" * 50)
        print()

    sys.exit(0 if all(c["passed"] for c in checks) else 1)


if __name__ == "__main__":
    main()

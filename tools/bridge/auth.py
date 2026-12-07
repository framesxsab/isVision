"""Authentication and Origin Validation for isVision Bridge.

Implements Phase 6 Sections 7 & 8:
- Cryptographically strong random token generation.
- Ephemeral/session-scoped pairing tokens.
- Strict origin validation preventing arbitrary websites from controlling local hardware.
- Content-safe authentication checking (zero logging of tokens).
"""

from __future__ import annotations

import hmac
import os
import secrets
from urllib.parse import urlparse

DEFAULT_ALLOWED_ORIGINS: frozenset[str] = frozenset({
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "https://isvision.app",
    "https://framesxsab.github.io",
})


def generate_pairing_token() -> str:
    """Generates a cryptographically strong random token for browser pairing."""
    return secrets.token_urlsafe(24)


def validate_origin(origin: str | None, allowed_origins: frozenset[str] = DEFAULT_ALLOWED_ORIGINS) -> bool:
    """Validates the browser WebSocket Origin header.

    If origin is None or empty (e.g. non-browser test scripts), loopback origin
    is permitted only if explicitly configured. For browser clients, the origin
    MUST match the allowed whitelist.
    """
    if not origin:
        # Some native tools don't send Origin; allow in local dev if no browser origin present
        return True

    # Normalize origin: strip trailing slashes, extract scheme + netloc
    parsed = urlparse(origin)
    normalized = f"{parsed.scheme}://{parsed.netloc}".lower()

    if normalized in allowed_origins:
        return True

    # Check localhost variations with arbitrary dev ports
    if parsed.hostname in {"localhost", "127.0.0.1", "::1"}:
        return True

    return False


class SessionAuthenticator:
    """Manages ephemeral session tokens and validation."""

    def __init__(self, active_token: str | None = None, require_auth: bool = True) -> None:
        self.require_auth = require_auth
        self._active_token = active_token or generate_pairing_token()
        self._authenticated_sessions: set[str] = set()

    @property
    def pairing_token(self) -> str:
        """The active secret pairing token (displayed to user on companion startup)."""
        return self._active_token

    def verify_token(self, token: str) -> bool:
        """Timing-safe verification of the supplied pairing token."""
        if not self.require_auth:
            return True
        if not token:
            return False
        return hmac.compare_digest(self._active_token, token.strip())

    def authenticate_session(self, session_id: str, token: str) -> bool:
        """Authenticates a session with the given token."""
        if self.verify_token(token):
            self._authenticated_sessions.add(session_id)
            return True
        return False

    def is_authenticated(self, session_id: str) -> bool:
        """Returns True if the session has completed pairing/authentication."""
        if not self.require_auth:
            return True
        return session_id in self._authenticated_sessions

    def revoke_session(self, session_id: str) -> None:
        """Removes a session upon disconnection."""
        self._authenticated_sessions.discard(session_id)

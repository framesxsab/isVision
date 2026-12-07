"""Unit tests for the isVision bridge authentication and origin validation."""

import unittest
from tools.bridge.auth import SessionAuthenticator, generate_pairing_token, validate_origin


class BridgeAuthTests(unittest.TestCase):
    def test_pairing_token_generation_length_and_uniqueness(self):
        t1 = generate_pairing_token()
        t2 = generate_pairing_token()
        self.assertGreater(len(t1), 20)
        self.assertNotEqual(t1, t2)

    def test_session_authenticator_valid_and_invalid_tokens(self):
        auth = SessionAuthenticator(active_token="secret-token-123", require_auth=True)
        self.assertTrue(auth.verify_token("secret-token-123"))
        self.assertFalse(auth.verify_token("wrong-token"))
        self.assertFalse(auth.verify_token(""))

    def test_session_authenticator_lifecycle(self):
        auth = SessionAuthenticator(active_token="test-token", require_auth=True)
        session_id = "sess-abc"
        self.assertFalse(auth.is_authenticated(session_id))

        # Failed attempt
        self.assertFalse(auth.authenticate_session(session_id, "wrong"))
        self.assertFalse(auth.is_authenticated(session_id))

        # Successful attempt
        self.assertTrue(auth.authenticate_session(session_id, "test-token"))
        self.assertTrue(auth.is_authenticated(session_id))

        # Revocation
        auth.revoke_session(session_id)
        self.assertFalse(auth.is_authenticated(session_id))

    def test_session_authenticator_no_auth_mode(self):
        auth = SessionAuthenticator(require_auth=False)
        self.assertTrue(auth.is_authenticated("any-session"))
        self.assertTrue(auth.verify_token("anything"))

    def test_origin_validation(self):
        self.assertTrue(validate_origin("http://127.0.0.1:5173"))
        self.assertTrue(validate_origin("http://localhost:5173"))
        self.assertTrue(validate_origin("http://127.0.0.1:4173"))
        self.assertTrue(validate_origin("https://isvision.app"))
        self.assertTrue(validate_origin(None))  # Non-browser script

        # Reject untrusted external origins
        self.assertFalse(validate_origin("https://evil-hacker.com"))
        self.assertFalse(validate_origin("http://phishing-site.org"))


if __name__ == "__main__":
    unittest.main()

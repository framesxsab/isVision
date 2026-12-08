"""Unit tests for scripts/verify_release_preflight.py."""

from __future__ import annotations

from pathlib import Path
import sys
import tempfile
import unittest

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import verify_release_preflight as preflight  # noqa: E402


def _populate_offline_assets(public_dir: Path) -> None:
    for group, filenames in preflight.REQUIRED_OFFLINE_ASSETS.items():
        group_dir = public_dir / group
        group_dir.mkdir(parents=True, exist_ok=True)
        for name in filenames:
            (group_dir / name).write_bytes(b"fixture-asset-bytes")


def _stage_artifact(dist_dir: Path, name: str, payload: bytes) -> str:
    dist_dir.mkdir(parents=True, exist_ok=True)
    target = dist_dir / name
    target.write_bytes(payload)
    return preflight.compute_sha256(target)


class TestReleasePreflight(unittest.TestCase):
    """Tests checksum verification, tamper detection, and offline asset checks."""

    def test_valid_checksums_and_offline_assets_pass(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dist_dir = root / "dist"
            public_dir = root / "pwa" / "public"
            _populate_offline_assets(public_dir)

            digest_a = _stage_artifact(dist_dir, "isvision-desktop-0.8.0-windows-x64.exe", b"pe-binary-v0.8.0")
            digest_b = _stage_artifact(dist_dir, "isvision-companion-0.3.0-windows-x64.exe", b"companion-v0.3.0")
            (dist_dir / "SHA256SUMS.txt").write_text(
                f"{digest_a}  isvision-desktop-0.8.0-windows-x64.exe\n"
                f"{digest_b}  isvision-companion-0.3.0-windows-x64.exe\n",
                encoding="utf-8",
            )

            report = preflight.run_preflight(root)
            self.assertTrue(report.ok, msg=preflight.format_report(report))
            self.assertEqual(len(report.errors), 0)
            self.assertEqual([a.status for a in report.artifacts], ["pass", "pass"])
            self.assertTrue(all(g.ok for g in report.asset_groups))

    def test_tampered_checksum_mismatch_detected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dist_dir = root / "dist"
            public_dir = root / "pwa" / "public"
            _populate_offline_assets(public_dir)

            digest = _stage_artifact(dist_dir, "isvision-desktop-0.8.0-windows-x64.exe", b"original-bytes")
            (dist_dir / "SHA256SUMS.txt").write_text(
                f"{digest}  isvision-desktop-0.8.0-windows-x64.exe\n",
                encoding="utf-8",
            )
            # Tamper with staged artifact after recording SHA256SUMS.txt
            (dist_dir / "isvision-desktop-0.8.0-windows-x64.exe").write_bytes(b"tampered-bytes")

            report = preflight.run_preflight(root)
            self.assertFalse(report.ok)
            self.assertEqual(report.artifacts[0].status, "mismatch")
            self.assertEqual(report.artifacts[0].expected_sha256, digest)
            self.assertNotEqual(report.artifacts[0].actual_sha256, digest)

    def test_missing_artifact_in_dist_detected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dist_dir = root / "dist"
            public_dir = root / "pwa" / "public"
            _populate_offline_assets(public_dir)
            dist_dir.mkdir(parents=True, exist_ok=True)
            (dist_dir / "SHA256SUMS.txt").write_text(
                f"{'a' * 64}  isvision-desktop-0.8.0-windows-x64.exe\n",
                encoding="utf-8",
            )

            report = preflight.run_preflight(root)
            self.assertFalse(report.ok)
            self.assertEqual(report.artifacts[0].status, "missing")

    def test_unlisted_executable_flagged(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dist_dir = root / "dist"
            public_dir = root / "pwa" / "public"
            _populate_offline_assets(public_dir)

            digest = _stage_artifact(dist_dir, "isvision-desktop-0.8.0-windows-x64.exe", b"v0.8.0")
            _stage_artifact(dist_dir, "rogue-unlisted.exe", b"extra")
            (dist_dir / "SHA256SUMS.txt").write_text(
                f"{digest}  isvision-desktop-0.8.0-windows-x64.exe\n",
                encoding="utf-8",
            )

            report = preflight.run_preflight(root)
            self.assertFalse(report.ok)
            statuses = {a.filename: a.status for a in report.artifacts}
            self.assertEqual(statuses["isvision-desktop-0.8.0-windows-x64.exe"], "pass")
            self.assertEqual(statuses["rogue-unlisted.exe"], "unlisted")

    def test_missing_offline_asset_fails_preflight(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dist_dir = root / "dist"
            public_dir = root / "pwa" / "public"
            _populate_offline_assets(public_dir)

            digest = _stage_artifact(dist_dir, "isvision-desktop-0.8.0-windows-x64.exe", b"v0.8.0")
            (dist_dir / "SHA256SUMS.txt").write_text(
                f"{digest}  isvision-desktop-0.8.0-windows-x64.exe\n",
                encoding="utf-8",
            )
            (public_dir / "pdf" / "pdf.worker.min.mjs").unlink()
            (public_dir / "ocr" / "eng.traineddata.gz").unlink()

            report = preflight.run_preflight(root)
            self.assertFalse(report.ok)
            groups = {g.name: g for g in report.asset_groups}
            self.assertFalse(groups["pdf"].ok)
            self.assertIn("pdf.worker.min.mjs", groups["pdf"].missing_files)
            self.assertFalse(groups["ocr"].ok)
            self.assertIn("eng.traineddata.gz", groups["ocr"].missing_files)

    def test_repository_preflight_read_only(self) -> None:
        dist_dir = REPO_ROOT / "dist"
        sums_path = dist_dir / "SHA256SUMS.txt"
        public_dir = REPO_ROOT / "pwa" / "public"

        missing_staged_binary = False
        if sums_path.is_file():
            entries = preflight.parse_sha256sums(sums_path)
            valid_names = [
                name for expected, name, err in entries
                if err is None and expected is not None
            ]
            if valid_names and not any(err is not None for _, _, err in entries):
                missing_staged_binary = any(
                    not (dist_dir / name).is_file() for name in valid_names
                )

        missing_prebuilt_dirs = any(
            not (public_dir / group).is_dir()
            for group in preflight.REQUIRED_OFFLINE_ASSETS
        )

        if missing_staged_binary or missing_prebuilt_dirs:
            self.skipTest(
                "Staged release binary or prebuilt offline assets not present in clean CI checkout"
            )

        report = preflight.run_preflight(REPO_ROOT)
        self.assertTrue(report.ok, msg=preflight.format_report(report))
        statuses = {a.filename: a.status for a in report.artifacts}
        self.assertEqual(statuses.get("isvision-desktop-1.0.0-windows-x64.exe"), "pass")


if __name__ == "__main__":
    unittest.main()

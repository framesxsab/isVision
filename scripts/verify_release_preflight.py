"""Automated release & offline environment preflight verifier for isVision.

Verifies:
1. Every entry in ``dist/SHA256SUMS.txt`` matches its staged file in ``dist/``
   and no staged binary/archive in ``dist/`` is missing from ``SHA256SUMS.txt``.
2. Required local offline asset directories (``pwa/public/tables/``,
   ``pwa/public/ocr/``, ``pwa/public/pdf/``) exist and contain expected
   non-empty runtime assets without performing any network requests.

This script is read-only and never modifies ``dist/`` or ``SHA256SUMS.txt``.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import hashlib
import json
from pathlib import Path
import sys
from typing import Literal

ArtifactStatus = Literal["pass", "mismatch", "missing", "unlisted", "malformed"]

REQUIRED_OFFLINE_ASSETS: dict[str, tuple[str, ...]] = {
    "tables": (
        "en-ueb-g2.ctb",
        "en-ueb-g1.ctb",
        "en-us-comp8.ctb",
        "fr-bfu-g2.ctb",
        "de-de-g2.ctb",
        "es-g1.ctb",
        "hi-in-g1.utb",
        "nemeth.ctb",
        "unicode.dis",
        "text_nabcc.dis",
    ),
    "ocr": (
        "eng.traineddata.gz",
        "worker.min.js",
        "tesseract-core-lstm.wasm",
        "tesseract-core-lstm.wasm.js",
    ),
    "pdf": (
        "pdf.worker.min.mjs",
    ),
}

STAGED_BINARY_EXTENSIONS: tuple[str, ...] = (
    ".exe",
    ".msi",
    ".appimage",
    ".dmg",
    ".zip",
    ".tar.gz",
)

IGNORED_DIST_FILES: set[str] = {
    "SHA256SUMS.txt",
    "release-manifest.json",
}

CHUNK_SIZE = 65_536


@dataclass(frozen=True)
class ArtifactCheckResult:
    filename: str
    status: ArtifactStatus
    expected_sha256: str | None
    actual_sha256: str | None
    size_bytes: int | None
    detail: str


@dataclass(frozen=True)
class AssetGroupCheckResult:
    name: str
    directory: str
    exists: bool
    file_count: int
    missing_files: list[str]
    empty_files: list[str]
    ok: bool


@dataclass(frozen=True)
class PreflightReport:
    ok: bool
    dist_dir: str
    sums_path: str
    pwa_public_dir: str
    artifacts: list[ArtifactCheckResult]
    asset_groups: list[AssetGroupCheckResult]
    errors: list[str]

    def to_dict(self) -> dict[str, object]:
        return {
            "ok": self.ok,
            "dist_dir": self.dist_dir,
            "sums_path": self.sums_path,
            "pwa_public_dir": self.pwa_public_dir,
            "artifacts": [asdict(a) for a in self.artifacts],
            "asset_groups": [asdict(g) for g in self.asset_groups],
            "errors": list(self.errors),
        }


def compute_sha256(path: Path) -> str:
    """Stream a file in 64 KiB chunks and return its lowercase SHA-256 hex digest."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(CHUNK_SIZE)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest().lower()


def _is_hex_sha256(value: str) -> bool:
    if len(value) != 64:
        return False
    try:
        int(value, 16)
        return True
    except ValueError:
        return False


def parse_sha256sums(sums_path: Path) -> list[tuple[str | None, str, str | None]]:
    """Parse ``SHA256SUMS.txt`` into ``(expected_sha256, filename, error_detail)``."""
    entries: list[tuple[str | None, str, str | None]] = []
    content = sums_path.read_text(encoding="utf-8")
    for line_no, raw_line in enumerate(content.splitlines(), start=1):
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        parts = stripped.split(None, 1)
        if len(parts) != 2:
            entries.append((None, stripped, f"Line {line_no}: malformed checksum line"))
            continue
        expected_hash, raw_name = parts[0].lower(), parts[1].strip()
        if raw_name.startswith("*"):
            raw_name = raw_name[1:].strip()
        if not _is_hex_sha256(expected_hash) or not raw_name:
            entries.append(
                (None, raw_name or stripped, f"Line {line_no}: invalid SHA-256 digest")
            )
            continue
        entries.append((expected_hash, raw_name, None))
    return entries


def _is_staged_binary(name: str) -> bool:
    if name in IGNORED_DIST_FILES:
        return False
    lower = name.lower()
    return any(lower.endswith(ext) for ext in STAGED_BINARY_EXTENSIONS)


def verify_checksums(
    dist_dir: Path,
    sums_path: Path | None = None,
) -> tuple[list[ArtifactCheckResult], list[str]]:
    """Verify every SHA256SUMS entry and check for unlisted staged binaries in ``dist_dir``."""
    resolved_sums = sums_path or (dist_dir / "SHA256SUMS.txt")
    results: list[ArtifactCheckResult] = []
    errors: list[str] = []

    if not dist_dir.is_dir():
        errors.append(f"Distribution directory not found: {dist_dir}")
        return results, errors

    if not resolved_sums.is_file():
        errors.append(f"Checksum manifest not found: {resolved_sums}")
        return results, errors

    entries = parse_sha256sums(resolved_sums)
    if not entries:
        errors.append(f"Checksum manifest is empty: {resolved_sums}")
        return results, errors

    listed_names: set[str] = set()
    for expected_hash, filename, parse_error in entries:
        if parse_error or expected_hash is None:
            detail = parse_error or "Invalid checksum entry"
            results.append(
                ArtifactCheckResult(
                    filename=filename,
                    status="malformed",
                    expected_sha256=expected_hash,
                    actual_sha256=None,
                    size_bytes=None,
                    detail=detail,
                )
            )
            errors.append(detail)
            continue

        listed_names.add(filename)
        target = dist_dir / filename
        if not target.is_file():
            detail = f"Missing staged file: {filename}"
            results.append(
                ArtifactCheckResult(
                    filename=filename,
                    status="missing",
                    expected_sha256=expected_hash,
                    actual_sha256=None,
                    size_bytes=None,
                    detail=detail,
                )
            )
            errors.append(detail)
            continue

        size_bytes = target.stat().st_size
        actual_hash = compute_sha256(target)
        if actual_hash != expected_hash:
            detail = (
                f"SHA-256 mismatch for {filename}: "
                f"expected {expected_hash}, got {actual_hash}"
            )
            results.append(
                ArtifactCheckResult(
                    filename=filename,
                    status="mismatch",
                    expected_sha256=expected_hash,
                    actual_sha256=actual_hash,
                    size_bytes=size_bytes,
                    detail=detail,
                )
            )
            errors.append(detail)
            continue

        results.append(
            ArtifactCheckResult(
                filename=filename,
                status="pass",
                expected_sha256=expected_hash,
                actual_sha256=actual_hash,
                size_bytes=size_bytes,
                detail="SHA-256 verified",
            )
        )

    for child in sorted(dist_dir.iterdir(), key=lambda p: p.name.lower()):
        if not child.is_file():
            continue
        if _is_staged_binary(child.name) and child.name not in listed_names:
            actual_hash = compute_sha256(child)
            detail = f"Unlisted staged artifact in dist/: {child.name}"
            results.append(
                ArtifactCheckResult(
                    filename=child.name,
                    status="unlisted",
                    expected_sha256=None,
                    actual_sha256=actual_hash,
                    size_bytes=child.stat().st_size,
                    detail=detail,
                )
            )
            errors.append(detail)

    return results, errors


def verify_offline_assets(
    pwa_public_dir: Path,
) -> tuple[list[AssetGroupCheckResult], list[str]]:
    """Verify local offline asset directories (tables, ocr, pdf) exist with non-empty key files."""
    groups: list[AssetGroupCheckResult] = []
    errors: list[str] = []

    for group_name, required_files in REQUIRED_OFFLINE_ASSETS.items():
        group_dir = pwa_public_dir / group_name
        if not group_dir.is_dir():
            missing = list(required_files)
            groups.append(
                AssetGroupCheckResult(
                    name=group_name,
                    directory=str(group_dir),
                    exists=False,
                    file_count=0,
                    missing_files=missing,
                    empty_files=[],
                    ok=False,
                )
            )
            errors.append(f"Missing offline asset directory: {group_dir}")
            continue

        file_count = sum(1 for item in group_dir.iterdir() if item.is_file())
        missing_files: list[str] = []
        empty_files: list[str] = []

        for filename in required_files:
            asset_path = group_dir / filename
            if not asset_path.is_file():
                missing_files.append(filename)
            elif asset_path.stat().st_size == 0:
                empty_files.append(filename)

        group_ok = not missing_files and not empty_files
        if missing_files:
            errors.append(
                f"Offline asset group '{group_name}' missing required files: "
                f"{', '.join(missing_files)}"
            )
        if empty_files:
            errors.append(
                f"Offline asset group '{group_name}' has empty files: "
                f"{', '.join(empty_files)}"
            )

        groups.append(
            AssetGroupCheckResult(
                name=group_name,
                directory=str(group_dir),
                exists=True,
                file_count=file_count,
                missing_files=missing_files,
                empty_files=empty_files,
                ok=group_ok,
            )
        )

    return groups, errors


def run_preflight(
    repo_root: Path,
    dist_dir: Path | None = None,
    pwa_public_dir: Path | None = None,
) -> PreflightReport:
    """Run full read-only release and offline asset preflight checks."""
    resolved_dist = dist_dir or (repo_root / "dist")
    resolved_sums = resolved_dist / "SHA256SUMS.txt"
    resolved_public = pwa_public_dir or (repo_root / "pwa" / "public")

    artifacts, checksum_errors = verify_checksums(resolved_dist, resolved_sums)
    asset_groups, asset_errors = verify_offline_assets(resolved_public)
    all_errors = [*checksum_errors, *asset_errors]

    return PreflightReport(
        ok=len(all_errors) == 0,
        dist_dir=str(resolved_dist),
        sums_path=str(resolved_sums),
        pwa_public_dir=str(resolved_public),
        artifacts=artifacts,
        asset_groups=asset_groups,
        errors=all_errors,
    )


def format_report(report: PreflightReport) -> str:
    """Render a concise human-readable verification report."""
    lines: list[str] = [
        "=== isVision Release & Offline Asset Preflight ===",
        f"Checksums ({report.sums_path}):",
    ]
    if not report.artifacts:
        lines.append("  [FAIL] No artifacts verified.")
    for item in report.artifacts:
        tag = "PASS" if item.status == "pass" else "FAIL"
        size_str = f"{item.size_bytes:,} bytes" if item.size_bytes is not None else "n/a"
        digest = item.actual_sha256 or item.expected_sha256 or "n/a"
        lines.append(
            f"  [{tag}] {item.filename} ({size_str}) sha256={digest} — {item.detail}"
        )

    lines.append(f"Offline Assets ({report.pwa_public_dir}):")
    for group in report.asset_groups:
        tag = "PASS" if group.ok else "FAIL"
        extra = ""
        if not group.exists:
            extra = " (directory missing)"
        elif group.missing_files:
            extra = f" (missing: {', '.join(group.missing_files)})"
        elif group.empty_files:
            extra = f" (empty: {', '.join(group.empty_files)})"
        lines.append(
            f"  [{tag}] {group.name}/: {group.file_count} files{extra}"
        )

    status_word = "PASSED" if report.ok else "FAILED"
    lines.append(f"Preflight Summary: {status_word} ({len(report.errors)} error(s))")
    if report.errors:
        for err in report.errors:
            lines.append(f"  - {err}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify isVision staged release checksums and local offline assets."
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Repository root directory (defaults to parent of scripts/).",
    )
    parser.add_argument(
        "--dist-dir",
        type=Path,
        default=None,
        help="Override dist directory path.",
    )
    parser.add_argument(
        "--pwa-public-dir",
        type=Path,
        default=None,
        help="Override pwa/public directory path.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Output machine-readable JSON instead of plain text.",
    )
    args = parser.parse_args(argv)

    report = run_preflight(
        repo_root=args.repo_root.resolve(),
        dist_dir=args.dist_dir.resolve() if args.dist_dir else None,
        pwa_public_dir=args.pwa_public_dir.resolve() if args.pwa_public_dir else None,
    )
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(format_report(report))
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())

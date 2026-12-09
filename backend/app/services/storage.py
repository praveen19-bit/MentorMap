"""File storage service supporting local disk and S3-compatible object storage (Cloudflare R2 / Supabase).

P0 hardening (audit 2026-12-09, section 3.9/3.10):
- Uploads are validated by sniffing the file's magic bytes, not just its
  extension, via :func:`validate_file_content`.
- :func:`read_upload_with_limit` reads an upload in chunks and aborts as
  soon as the size limit is exceeded, so a large file is never held fully
  in memory before the size check (the old code did ``await file.read()``
  first, then checked the length).
- Downloads must use :func:`safe_content_disposition` (``attachment``,
  sanitised filename) instead of the original unsanitised filename with
  ``inline`` — see the wiring notes in :func:`can_access_upload` and in
  the coordinator handoff.
- :func:`can_access_upload` / :func:`ensure_upload_access` implement the
  download authorisation check (uploader, team member, mentor of that
  team, admin/HOD). The admin router (``admin.py``, owned by another
  workstream) must call them — this module cannot enforce them itself.

``apk``/``aab`` remain in the allow-list because they are the teams'
actual deliverables, but they are stored as opaque bytes and served only
as ``attachment`` with ``application/octet-stream``; the server never
executes or sniffs them as code. Virus scanning is opt-in via
:func:`scan_upload`:
- ``CLAMAV_HOST`` set: the bytes are streamed to the ClamAV daemon
  over TCP (``zINSTREAM``) and the scan FAILS CLOSED — a scanner
  error, timeout or refused connection rejects the upload, because an
  operator who configured a scanner expects every upload to be
  scanned. See :func:`scan_upload`.
- ``VIRUS_SCAN_ENABLED=true`` without ``CLAMAV_HOST``: the legacy
  ``clamdscan`` subprocess path (fail open, loudly — see
  :func:`scan_upload`).
- neither set (default): documented no-op — only the allow-list /
  magic-byte checks run.
"""
from __future__ import annotations

import io
import logging
import os
import re
import shutil
import socket
import struct
import subprocess
import tempfile
import unicodedata
import zipfile
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

from fastapi import HTTPException, UploadFile, status

from ..config import settings
from ..security import ALLOWED_UPLOAD_EXTENSIONS

logger = logging.getLogger(__name__)

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_LOCAL_UPLOAD_DIR = _BACKEND_DIR / settings.upload_dir

#: Default chunk size for streaming upload reads.
UPLOAD_CHUNK_SIZE = 1024 * 1024  # 1 MiB

#: Magic-byte prefixes (first bytes of the file) per extension.
_MAGIC_BYTES: dict[str, tuple[bytes, ...]] = {
    "jpg": (b"\xff\xd8\xff",),
    "jpeg": (b"\xff\xd8\xff",),
    "png": (b"\x89PNG\r\n\x1a\n",),
    "pdf": (b"%PDF",),
    # xlsx / apk / aab are all ZIP containers — see _sniff_zip_kind().
    "xlsx": (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"),
    "apk": (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"),
    "aab": (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"),
}

#: Declared content types accepted per extension. A mismatch between the
#: sniffed bytes and the declared type is rejected.
_EXPECTED_CONTENT_TYPES: dict[str, set[str]] = {
    "jpg": {"image/jpeg"},
    "jpeg": {"image/jpeg"},
    "png": {"image/png"},
    "pdf": {"application/pdf"},
    "xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
    "csv": {"text/csv", "application/csv", "text/plain"},
    "apk": {"application/vnd.android.package-archive"},
    "aab": {"application/octet-stream", "application/x-authorware-bin"},
}

#: Content type forced on download for package types (never served inline
#: or with a sniffable type).
_DOWNLOAD_CONTENT_TYPE: dict[str, str] = {
    "apk": "application/octet-stream",
    "aab": "application/octet-stream",
}


class UploadTooLargeError(ValueError):
    """Raised when a streamed upload exceeds the size limit mid-read."""

    def __init__(self, max_bytes: int, received_bytes: int) -> None:
        super().__init__(f"File exceeds {max_bytes / (1024 * 1024):.1f} MB limit")
        self.max_bytes = max_bytes
        self.received_bytes = received_bytes


class InvalidUploadError(ValueError):
    """Raised when an upload's content does not match its claimed type."""


def _safe_filename(filename: str) -> str:
    base = os.path.basename(filename or "upload.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "upload.bin"


def _sniff_zip_kind(data: bytes) -> Optional[str]:
    """Distinguish the ZIP-based types by their archive contents.

    Returns "xlsx" (contains xl/workbook.xml), "apk" (contains
    AndroidManifest.xml), "aab" (contains BundleConfig.pb / a base
    module manifest), or None if the archive matches none of them.
    """
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = zf.namelist()
    except zipfile.BadZipFile:
        return None
    if any(n == "AndroidManifest.xml" or n.endswith("/AndroidManifest.xml") for n in names):
        return "apk"
    if any(n == "BundleConfig.pb" or n.startswith("base/") for n in names):
        return "aab"
    if any("xl/workbook.xml" in n or n == "[Content_Types].xml" for n in names):
        return "xlsx"
    return None


def sniff_file_type(data: bytes) -> Optional[str]:
    """Detect a file type from its magic bytes. Returns an extension or None."""
    if not data:
        return None
    for ext, prefixes in _MAGIC_BYTES.items():
        if any(data.startswith(p) for p in prefixes):
            if ext in ("xlsx", "apk", "aab"):
                return _sniff_zip_kind(data) or ext
            return ext
    # CSV has no magic bytes: printable UTF-8 text with no NUL bytes.
    if b"\x00" not in data[:8192]:
        try:
            data[:8192].decode("utf-8")
        except UnicodeDecodeError:
            return None
        return "csv"
    return None


def validate_file_content(
    filename: str,
    data: bytes,
    declared_content_type: Optional[str] = None,
) -> str:
    """Validate an upload by sniffing its bytes, not just its extension.

    Returns the detected extension. Raises :class:`InvalidUploadError`
    if the extension is not in ``ALLOWED_UPLOAD_EXTENSIONS``, the magic
    bytes do not match the extension, a ZIP container is not the kind it
    claims to be, or the declared content type disagrees with the
    extension. Call this in ``admin.py: upload_file`` *after* the
    streaming size check and *before* ``save_file``.
    """
    ext = (filename or "").rsplit(".", 1)[-1].lower() if "." in (filename or "") else ""
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise InvalidUploadError(
            f"File type '.{ext}' is not allowed. "
            f"Allowed: {', '.join(sorted(ALLOWED_UPLOAD_EXTENSIONS))}"
        )
    detected = sniff_file_type(data)
    if detected is None:
        raise InvalidUploadError("Could not determine file type from its contents")
    if detected != ext:
        raise InvalidUploadError(
            f"File contents look like '.{detected}', not the claimed '.{ext}'"
        )
    if declared_content_type:
        expected = _EXPECTED_CONTENT_TYPES.get(ext, set())
        declared = declared_content_type.split(";")[0].strip().lower()
        if expected and declared not in expected and declared != "application/octet-stream":
            raise InvalidUploadError(
                f"Content-Type '{declared}' does not match '.{ext}'"
            )
    return detected


async def read_upload_with_limit(
    upload_file: UploadFile,
    max_bytes: int,
    chunk_size: int = UPLOAD_CHUNK_SIZE,
) -> bytes:
    """Read an upload in chunks, enforcing ``max_bytes`` *while* reading.

    Raises :class:`UploadTooLargeError` as soon as the cumulative size
    exceeds ``max_bytes`` — the whole file is never buffered before the
    check. The coordinator should map this to HTTP 413 in ``admin.py``.
    """
    received = 0
    chunks: list[bytes] = []
    while True:
        chunk = await upload_file.read(chunk_size)
        if not chunk:
            break
        received += len(chunk)
        if received > max_bytes:
            raise UploadTooLargeError(max_bytes, received)
        chunks.append(chunk)
    return b"".join(chunks)


async def read_and_validate_upload(
    upload_file: UploadFile,
    max_bytes: int,
    chunk_size: int = UPLOAD_CHUNK_SIZE,
) -> tuple[bytes, str]:
    """One-call helper for ``admin.py: upload_file``: stream the upload
    with the size limit enforced, then magic-byte-validate it.

    Returns ``(data, detected_extension)``. Raises
    :class:`UploadTooLargeError` or :class:`InvalidUploadError`.
    """
    data = await read_upload_with_limit(upload_file, max_bytes, chunk_size)
    detected = validate_file_content(
        upload_file.filename or "upload.bin", data, upload_file.content_type
    )
    return data, detected


# ---------------------------------------------------------------------------
# Virus-scan hook point (PRD §9 file safety; optional ClamAV integration)
# ---------------------------------------------------------------------------

def _scan_with_clamd_tcp(data: bytes, filename: str) -> None:
    """Scan ``data`` against clamd over TCP (``zINSTREAM``).

    FAILS CLOSED: any connection error, timeout, unexpected reply or
    ``FOUND`` verdict raises :class:`InvalidUploadError` and the upload
    is rejected. When an operator configures ``CLAMAV_HOST`` they expect
    every upload to be scanned; silently admitting unscanned files
    during a scanner outage would defeat the point. The daemon address
    comes from ``settings.clamav_host`` / ``clamav_port``.
    """
    host = (settings.clamav_host or "").strip()
    port = int(getattr(settings, "clamav_port", 3310) or 3310)
    timeout = int(getattr(settings, "clamav_timeout_seconds", 30) or 30)
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
    except OSError as e:
        logger.error("ClamAV connection failed for %s (%s:%s): %s", filename, host, port, e)
        raise InvalidUploadError(
            "Virus scan unavailable (ClamAV daemon unreachable); upload rejected"
        ) from e
    try:
        sock.sendall(b"zINSTREAM\0")
        for offset in range(0, len(data), 8192):
            chunk = data[offset : offset + 8192]
            sock.sendall(struct.pack(">I", len(chunk)) + chunk)
        sock.sendall(struct.pack(">I", 0))
        response = b""
        while not response.endswith(b"\n"):
            part = sock.recv(4096)
            if not part:
                break
            response += part
    except OSError as e:
        logger.error("ClamAV scan I/O failed for %s: %s", filename, e)
        raise InvalidUploadError("Virus scan failed; upload rejected") from e
    finally:
        sock.close()
    text = response.decode("utf-8", "replace").strip()
    if text.endswith("OK"):
        return
    if "FOUND" in text:
        logger.warning("virus scan rejected upload %s: %s", filename, text)
        raise InvalidUploadError("File failed the virus scan and was rejected")
    logger.error("ClamAV unexpected reply for %s: %r", filename, text)
    raise InvalidUploadError("Virus scan failed; upload rejected")


def scan_upload(data: bytes, filename: str) -> None:
    """Virus-scan hook point for an upload's bytes.

    Behaviour (read at call time so tests can toggle it):
    - ``CLAMAV_HOST`` set: TCP ``zINSTREAM`` scan against the daemon
      (see :func:`_scan_with_clamd_tcp`) — FAILS CLOSED on any scanner
      error, timeout or connection failure. Takes precedence over the
      legacy path below when both are configured.
    - ``virus_scan_enabled`` true (and no ``CLAMAV_HOST``): the bytes
      are written to a temp file and scanned with ``clamdscan``.
      Exit 0 = clean; exit 1 = virus found, the upload is rejected
      with :class:`InvalidUploadError`; any other exit code (scanner
      error) is logged and the upload is allowed — the scanner is
      optional infrastructure, so a broken scanner must not take
      uploads down (fail open, loudly).
    - neither set (default): documented no-op — the upload proceeds
      with only the allow-list / magic-byte checks.

    To enable the TCP path: run a ClamAV daemon reachable from the app
    (``apt install clamav-daemon``, or a ``clamav/clamav`` container)
    and set ``CLAMAV_HOST`` (and ``CLAMAV_PORT``, default 3310).
    No scanner is bundled with this repo and no new dependency was
    added.
    """
    if (settings.clamav_host or "").strip():
        _scan_with_clamd_tcp(data, filename)
        return
    if not getattr(settings, "virus_scan_enabled", False):
        return
    clamdscan = shutil.which("clamdscan")
    if clamdscan is None:
        logger.warning(
            "virus_scan_enabled=true but 'clamdscan' is not installed; "
            "skipping virus scan for %s",
            filename,
        )
        return
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix="_mdcp_scan") as tmp:
            tmp.write(data)
            tmp_path = tmp.name
        result = subprocess.run(
            [clamdscan, "--no-summary", tmp_path],
            capture_output=True,
            text=True,
            timeout=120,
        )
    except subprocess.TimeoutExpired:
        logger.warning("clamdscan timed out for %s; allowing upload", filename)
        return
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    if result.returncode == 0:
        return
    if result.returncode == 1:
        logger.warning("virus scan rejected upload %s: %s", filename, result.stdout.strip())
        raise InvalidUploadError("File failed the virus scan and was rejected")
    logger.warning(
        "clamdscan exited %s for %s (%s); allowing upload",
        result.returncode,
        filename,
        (result.stderr or result.stdout).strip(),
    )


# ---------------------------------------------------------------------------
# Download sanitisation
# ---------------------------------------------------------------------------

def sanitised_download_filename(filename: str) -> str:
    """Return a download filename safe for a Content-Disposition header.

    Strips directories, control characters and non-ASCII (transliterated
    where possible), collapses anything else to ``_``, and falls back to
    ``download.bin``. The result never contains ``"``, ``\\n``/``\\r`` or
    a path separator, so it cannot break out of the quoted header value.
    """
    base = os.path.basename(filename or "")
    base = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode("ascii")
    base = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    if not base or "." not in base:
        base = (base or "download") + ".bin"
    return base[:100]


def safe_content_disposition(filename: str) -> str:
    """``Content-Disposition: attachment`` header for a download.

    Always ``attachment`` (never ``inline``) so a hostile file cannot be
    rendered in the app's origin, with both the ASCII ``filename`` and
    the RFC 5987 ``filename*`` forms.
    """
    safe = sanitised_download_filename(filename)
    return f'attachment; filename="{safe}"; filename*=UTF-8\'\'{quote(safe)}'


def download_headers(filename: str, content_type: Optional[str] = None) -> dict[str, str]:
    """Headers for serving a stored upload: forced ``attachment``,
    a sanitised filename, ``nosniff``, and ``application/octet-stream``
    for apk/aab regardless of the stored content type.
    """
    ext = (filename or "").rsplit(".", 1)[-1].lower() if "." in (filename or "") else ""
    media_type = _DOWNLOAD_CONTENT_TYPE.get(ext) or (content_type or "application/octet-stream")
    return {
        "Content-Disposition": safe_content_disposition(filename),
        "Content-Type": media_type,
        "X-Content-Type-Options": "nosniff",
    }


# ---------------------------------------------------------------------------
# Upload authorisation (audit 3.10)
# ---------------------------------------------------------------------------

def can_access_upload(
    user: dict[str, Any],
    upload: dict[str, Any],
    team: Optional[dict[str, Any]] = None,
    teams: Optional[list[dict[str, Any]]] = None,
    students: Optional[list[dict[str, Any]]] = None,
) -> bool:
    """True if ``user`` may download ``upload``.

    Allowed: the uploader (``upload["uploaded_by"]``), any admin, a
    department head of the team's department, the mentor of the team's
    team, or a student on that team. ``team`` is the upload's team record
    (``upload.get("teamId")`` is used to look it up in ``teams`` when
    ``team`` is not passed). Uploads with no team context are visible
    only to the uploader and admins — the coordinator must therefore
    record ``teamId`` on the upload record in ``admin.py: upload_file``
    (currently it does not) or downloads stay restricted to those two.
    """
    if not user or not upload:
        return False
    if user.get("role") == "admin":
        return True
    if upload.get("uploaded_by") and upload.get("uploaded_by") == user.get("id"):
        return True
    team_id = upload.get("teamId") or (team or {}).get("id")
    if team is None and team_id and teams is not None:
        team = next((t for t in teams if t.get("id") == team_id), None)
    if not team:
        return False
    role = user.get("role")
    if role == "department_head" and user.get("dept") and team.get("dept") == user.get("dept"):
        return True
    if role == "mentor" and team.get("mentorId") == user.get("id"):
        return True
    if role == "student" and students is not None:
        student = next((s for s in students if s.get("id") == user.get("id")), None)
        if student and student.get("teamId") == team.get("id"):
            return True
    return False


def ensure_upload_access(
    user: dict[str, Any],
    upload: Optional[dict[str, Any]],
    team: Optional[dict[str, Any]] = None,
    teams: Optional[list[dict[str, Any]]] = None,
    students: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Like :func:`can_access_upload` but raises 404 for a missing upload
    and 403 for an unauthorised caller. Intended call site:
    ``admin.py: download_file``, before ``storage.read_file(rec)``.
    """
    if not upload:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    if not can_access_upload(user, upload, team=team, teams=teams, students=students):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this file")
    return upload


def _s3_enabled() -> bool:
    return bool(settings.s3_bucket and settings.s3_access_key_id and settings.s3_secret_access_key)


def _s3_client():
    import boto3

    kwargs: dict[str, Any] = {
        "aws_access_key_id": settings.s3_access_key_id,
        "aws_secret_access_key": settings.s3_secret_access_key,
        "region_name": settings.s3_region or "auto",
    }
    if settings.s3_endpoint_url:
        kwargs["endpoint_url"] = settings.s3_endpoint_url
    return boto3.client("s3", **kwargs)


def save_file(file_id: str, filename: str, content_type: str, data: bytes) -> dict[str, Any]:
    safe_name = _safe_filename(filename)
    object_key = f"{file_id}_{safe_name}"

    if _s3_enabled():
        client = _s3_client()
        client.put_object(
            Bucket=settings.s3_bucket,
            Key=object_key,
            Body=data,
            ContentType=content_type or "application/octet-stream",
        )
        return {
            "storage": "s3",
            "key": object_key,
            "content_type": content_type or "application/octet-stream",
        }

    _LOCAL_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    target = _LOCAL_UPLOAD_DIR / object_key
    target.write_bytes(data)
    return {
        "storage": "local",
        "key": object_key,
        "content_type": content_type or "application/octet-stream",
    }


def read_file(rec: dict[str, Any]) -> bytes:
    key = rec.get("key") or ""
    if rec.get("storage") == "s3" and _s3_enabled():
        client = _s3_client()
        resp = client.get_object(Bucket=settings.s3_bucket, Key=key)
        return resp["Body"].read()

    target = _LOCAL_UPLOAD_DIR / key
    if not target.is_file():
        raise FileNotFoundError(f"Stored file '{key}' not found")
    return target.read_bytes()

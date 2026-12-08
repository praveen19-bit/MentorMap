"""File storage service supporting local disk and S3-compatible object storage (Cloudflare R2 / Supabase)."""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

from ..config import settings

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_LOCAL_UPLOAD_DIR = _BACKEND_DIR / settings.upload_dir


def _safe_filename(filename: str) -> str:
    base = os.path.basename(filename or "upload.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "upload.bin"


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

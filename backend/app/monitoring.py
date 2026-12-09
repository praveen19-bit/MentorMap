"""Optional error tracking (Sentry) — no-op when unconfigured.

``init_sentry`` is called once from ``app.main`` at import time. When
``SENTRY_DSN`` is empty (the default) nothing happens and the app runs
exactly as before; when it is set but ``sentry-sdk`` is not installed
(it is an optional dependency — see ``requirements.txt``), a warning is
logged and the app still starts. No code anywhere else depends on
Sentry being present.
"""
from __future__ import annotations

import logging

from .config import settings

logger = logging.getLogger(__name__)


def init_sentry() -> bool:
    """Initialise Sentry from ``SENTRY_DSN``. Returns True when Sentry
    is active, False otherwise (unset DSN or SDK missing)."""
    dsn = (settings.sentry_dsn or "").strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        logger.warning("SENTRY_DSN is set but sentry-sdk is not installed; error tracking disabled")
        return False
    sentry_sdk.init(dsn=dsn, environment=settings.environment, traces_sample_rate=0.0)
    logger.info("Sentry error tracking enabled")
    return True

# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Fail-fast validation of production security settings.

Enabled with ``REQUIRE_SECURE_SETTINGS=1`` (set it on every public deployment).
Local and test stacks leave it unset, so plain-HTTP development keeps working.
This module only reads a mapping of environment values so it can be unit tested
without configuring Django.
"""

from collections.abc import Mapping
from urllib.parse import urlparse

MIN_SECRET_KEY_LENGTH = 50
MIN_SECRET_KEY_UNIQUE_CHARS = 5

# Publicly known values; mirrors the warning list in plane.settings.common.
INSECURE_SECRET_KEYS = frozenset(
    {
        "60gp0byfz2dvffa45cxl20p1scy9xbpf6d8c5y0geejgkyp1b5",
        "change-this-key-on-deployment",
    }
)

_TRUE_VALUES = {"1", "true", "yes", "on"}


def is_enabled(env: Mapping[str, str], name: str) -> bool:
    return env.get(name, "").strip().lower() in _TRUE_VALUES


def _split(raw: str) -> list[str]:
    return [item.strip() for item in raw.split(",") if item.strip()]


def production_security_errors(env: Mapping[str, str]) -> list[str]:
    """Return human-readable problems that make a public deployment unsafe.

    Messages name environment variables only; they never echo secret values.
    """
    errors: list[str] = []

    secret_key = env.get("SECRET_KEY", "")
    if not secret_key:
        errors.append(
            "SECRET_KEY is not set. Without it every process generates its own random key, "
            "so sessions break across workers and restarts."
        )
    elif secret_key in INSECURE_SECRET_KEYS:
        errors.append("SECRET_KEY is a publicly known placeholder value.")
    elif len(secret_key) < MIN_SECRET_KEY_LENGTH or len(set(secret_key)) < MIN_SECRET_KEY_UNIQUE_CHARS:
        errors.append(f"SECRET_KEY is too weak; use at least {MIN_SECRET_KEY_LENGTH} random characters.")

    if env.get("DEBUG", "0").strip() not in {"", "0"}:
        errors.append("DEBUG must be 0.")

    origins = _split(env.get("CORS_ALLOWED_ORIGINS", ""))
    if not origins:
        errors.append("CORS_ALLOWED_ORIGINS is empty, which allows every origin to make credentialed requests.")
    for origin in origins:
        parsed = urlparse(origin)
        if parsed.scheme != "https" or not parsed.netloc or parsed.path not in {"", "/"}:
            errors.append(f"CORS_ALLOWED_ORIGINS entry {origin!r} must be an https:// origin.")

    hosts = _split(env.get("ALLOWED_HOSTS", "*"))
    if not hosts or "*" in hosts:
        errors.append("ALLOWED_HOSTS must list the backend host names instead of '*'.")

    for name in ("WEB_URL", "APP_BASE_URL", "ADMIN_BASE_URL", "SPACE_BASE_URL"):
        value = env.get(name, "")
        if value and urlparse(value).scheme != "https":
            errors.append(f"{name} must use https://.")

    return errors

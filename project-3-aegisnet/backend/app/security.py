"""Security primitives for AegisNet: PBKDF2-HMAC-SHA256 hashing and HMAC-SHA256 JWTs."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any

JWT_SECRET = os.environ.get("AEGISNET_JWT_SECRET", "aegisnet-soc-workbench-secret-2026")
TOKEN_TTL = 60 * 60 * 12


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}:{dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    if ":" not in stored:
        return False
    salt, expected_hex = stored.split(":", 1)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return hmac.compare_digest(dk.hex(), expected_hex)


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    padding = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + padding)


def create_jwt(payload: dict[str, Any]) -> str:
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    now = int(time.time())
    body_obj = {**payload, "iat": now, "exp": now + TOKEN_TTL}
    body = _b64url_encode(json.dumps(body_obj).encode("utf-8"))
    sig = hmac.new(
        JWT_SECRET.encode("utf-8"),
        f"{header}.{body}".encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{header}.{body}.{_b64url_encode(sig)}"


def decode_jwt(token: str) -> dict[str, Any] | None:
    if not token or token.count(".") != 2:
        return None
    header, body, sig = token.split(".")
    expected_sig = _b64url_encode(
        hmac.new(
            JWT_SECRET.encode("utf-8"),
            f"{header}.{body}".encode("ascii"),
            hashlib.sha256,
        ).digest()
    )
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        decoded = json.loads(_b64url_decode(body).decode("utf-8"))
    except Exception:
        return None
    if decoded.get("exp", 0) < int(time.time()):
        return None
    return decoded

"""Multi-format security log parser supporting JSON API logs, Nginx access logs, and Auth syslog."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any

NGINX_RE = re.compile(
    r'^(?P<ip>\d{1,3}(?:\.\d{1,3}){3})\s+\S+\s+(?P<user>\S+)\s+\[(?P<ts>[^\]]+)\]\s+'
    r'"(?P<method>[A-Z]+)\s+(?P<path>\S+)\s+[^"]+"\s+(?P<status>\d{3})\s+(?P<bytes>\d+)'
    r'(?:\s+"[^"]*"\s+"(?P<ua>[^"]*)")?'
)

AUTH_RE = re.compile(
    r'^(?P<ts>\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:Z)?)\s+(?P<host>\S+)\s+sshd\[\d+\]:\s+'
    r'(?P<msg>.+?)\s+for\s+(?:invalid user\s+)?(?P<user>\S+)\s+from\s+(?P<ip>\d{1,3}(?:\.\d{1,3}){3})'
)


def parse_raw_log_line(line: str) -> dict[str, Any] | None:
    """Normalize a raw log line into a canonical telemetry event dict."""
    text = line.strip()
    if not text or text.startswith("#"):
        return None

    # 1. JSON structured log
    if text.startswith("{"):
        try:
            obj = json.loads(text)
            return {
                "timestamp": str(obj.get("timestamp") or datetime.now(timezone.utc).isoformat()),
                "source_ip": str(obj.get("source_ip") or obj.get("ip") or "0.0.0.0"),
                "username": str(obj.get("username") or obj.get("user") or "anonymous"),
                "service": str(obj.get("service") or "api-gateway"),
                "method": str(obj.get("method") or "GET").upper(),
                "path": str(obj.get("path") or obj.get("endpoint") or "/"),
                "status_code": int(obj.get("status_code") or obj.get("status") or 200),
                "bytes_sent": int(obj.get("bytes_sent") or obj.get("bytes") or 0),
                "user_agent": str(obj.get("user_agent") or "unknown"),
                "geo_country": str(obj.get("geo_country") or "US"),
                "raw_line": text[:500],
            }
        except (ValueError, TypeError):
            return None

    # 2. Nginx / Apache combined access log
    m = NGINX_RE.match(text)
    if m:
        status = int(m.group("status"))
        return {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "source_ip": m.group("ip"),
            "username": m.group("user") if m.group("user") != "-" else "anonymous",
            "service": "web-ingress",
            "method": m.group("method"),
            "path": m.group("path"),
            "status_code": status,
            "bytes_sent": int(m.group("bytes")),
            "user_agent": m.group("ua") or "curl/unknown",
            "geo_country": "EXT",
            "raw_line": text[:500],
        }

    # 3. SSH / Auth syslog line
    a = AUTH_RE.match(text)
    if a:
        msg = a.group("msg").lower()
        status = 401 if "failed" in msg or "invalid" in msg else 200
        return {
            "timestamp": a.group("ts"),
            "source_ip": a.group("ip"),
            "username": a.group("user"),
            "service": "ssh-auth",
            "method": "AUTH",
            "path": "/ssh/login" if "failed" in msg else "/ssh/session",
            "status_code": status,
            "bytes_sent": 512,
            "user_agent": "OpenSSH",
            "geo_country": "EXT",
            "raw_line": text[:500],
        }

    return None

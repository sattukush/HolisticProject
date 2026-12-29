"""SQLite persistence, baseline seeding, and audit logging for AegisNet."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from .detector import analyze_telemetry_event
from .security import hash_password

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "aegisnet.db"


@contextmanager
def get_conn(db_path: str | Path = DEFAULT_DB_PATH) -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: str | Path = DEFAULT_DB_PATH, seed_if_empty: bool = True) -> None:
    with get_conn(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('analyst', 'lead_secops')),
                created_at TEXT DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS telemetry_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                source_ip TEXT NOT NULL,
                username TEXT NOT NULL,
                service TEXT NOT NULL,
                method TEXT NOT NULL,
                path TEXT NOT NULL,
                status_code INTEGER NOT NULL,
                bytes_sent INTEGER NOT NULL,
                user_agent TEXT NOT NULL,
                geo_country TEXT DEFAULT 'US',
                entropy REAL NOT NULL,
                risk_score INTEGER NOT NULL,
                severity TEXT NOT NULL,
                signals_json TEXT NOT NULL,
                mitre_json TEXT NOT NULL,
                is_anomaly INTEGER NOT NULL,
                raw_line TEXT DEFAULT ''
            );

            CREATE INDEX IF NOT EXISTS idx_events_ip ON telemetry_events(source_ip);
            CREATE INDEX IF NOT EXISTS idx_events_sev ON telemetry_events(severity);

            CREATE TABLE IF NOT EXISTS blocklist (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ip_address TEXT NOT NULL UNIQUE,
                reason TEXT NOT NULL,
                added_by TEXT NOT NULL,
                created_at TEXT DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS incidents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                source_ip TEXT NOT NULL,
                severity TEXT NOT NULL,
                mitre_technique TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'open'
                    CHECK(status IN ('open', 'investigating', 'contained', 'resolved')),
                assigned_to TEXT DEFAULT 'Unassigned',
                notes TEXT DEFAULT '',
                event_id INTEGER REFERENCES telemetry_events(id) ON DELETE SET NULL,
                created_at TEXT DEFAULT (datetime('now')),
                updated_at TEXT DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_email TEXT NOT NULL,
                action TEXT NOT NULL,
                target TEXT NOT NULL,
                detail TEXT DEFAULT '',
                created_at TEXT DEFAULT (datetime('now'))
            );
            """
        )

        if seed_if_empty:
            cnt = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
            if cnt == 0:
                seed_initial_data(conn)


def ingest_events_batch(
    conn: sqlite3.Connection, events: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Score and store a list of canonical telemetry events against live SQLite baselines."""
    baseline_rows = conn.execute(
        "SELECT bytes_sent FROM telemetry_events WHERE is_anomaly = 0 ORDER BY id DESC LIMIT 60"
    ).fetchall()
    baseline_bytes = [int(r["bytes_sent"]) for r in baseline_rows]

    blocked_rows = conn.execute("SELECT ip_address FROM blocklist").fetchall()
    blocked_ips = {r["ip_address"] for r in blocked_rows}

    stored: list[dict[str, Any]] = []
    for ev in events:
        ip = ev["source_ip"]
        recent_rows = conn.execute(
            "SELECT status_code FROM telemetry_events WHERE source_ip = ? ORDER BY id DESC LIMIT 20",
            (ip,),
        ).fetchall()
        recent_requests = len(recent_rows)
        recent_failures = sum(1 for r in recent_rows if int(r["status_code"]) in (401, 403))

        analysis = analyze_telemetry_event(
            ev,
            baseline_bytes=baseline_bytes,
            recent_ip_failures=recent_failures,
            recent_ip_requests=recent_requests,
            is_blocked_ip=(ip in blocked_ips),
        )

        cur = conn.execute(
            """
            INSERT INTO telemetry_events (
                timestamp, source_ip, username, service, method, path, status_code,
                bytes_sent, user_agent, geo_country, entropy, risk_score, severity,
                signals_json, mitre_json, is_anomaly, raw_line
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ev["timestamp"],
                ip,
                ev["username"],
                ev["service"],
                ev["method"],
                ev["path"],
                ev["status_code"],
                ev["bytes_sent"],
                ev["user_agent"],
                ev.get("geo_country", "US"),
                analysis["entropy"],
                analysis["risk_score"],
                analysis["severity"],
                json.dumps(analysis["signals"]),
                json.dumps(analysis["mitre_techniques"]),
                1 if analysis["is_anomaly"] else 0,
                ev.get("raw_line", ""),
            ),
        )
        if not analysis["is_anomaly"]:
            baseline_bytes.append(int(ev["bytes_sent"]))

        stored.append(
            {
                "id": cur.lastrowid,
                **ev,
                **analysis,
            }
        )

    return stored


def seed_initial_data(conn: sqlite3.Connection) -> None:
    demo_hash = hash_password("AegisSec#2026")
    conn.execute(
        "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)",
        ("Liam Mercer (SOC Lead)", "lead@aegisnet.sec", demo_hash, "lead_secops"),
    )
    conn.execute(
        "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)",
        ("Nora Chen (Tier-1 Analyst)", "analyst@aegisnet.sec", demo_hash, "analyst"),
    )

    now = datetime.now(timezone.utc)
    baseline = []
    normal_paths = [
        "/api/v1/projects",
        "/api/v1/health",
        "/api/v1/billing/summary",
        "/api/v1/users/profile",
        "/api/v1/reports/weekly",
        "/api/v1/notifications",
    ]
    for i in range(14):
        ts = (now - timedelta(minutes=30 - i)).isoformat()
        baseline.append(
            {
                "timestamp": ts,
                "source_ip": f"10.24.1.{(i % 5) + 10}",
                "username": f"eng_{i % 4}",
                "service": "api-gateway",
                "method": "GET",
                "path": normal_paths[i % len(normal_paths)],
                "status_code": 200,
                "bytes_sent": 1400 + (i * 180),
                "user_agent": "Mozilla/5.0 (Windows NT 10.0)",
                "geo_country": "US",
                "raw_line": "",
            }
        )

    # Add realistic initial attack wave for portfolio inspection
    attacks = [
        {
            "timestamp": (now - timedelta(minutes=6)).isoformat(),
            "source_ip": "185.220.101.44",
            "username": "admin",
            "service": "auth-service",
            "method": "POST",
            "path": "/api/v1/auth/login",
            "status_code": 401,
            "bytes_sent": 420,
            "user_agent": "python-requests/2.31",
            "geo_country": "DE",
            "raw_line": "Repeated failed login attempt",
        },
        {
            "timestamp": (now - timedelta(minutes=5, seconds=40)).isoformat(),
            "source_ip": "185.220.101.44",
            "username": "admin",
            "service": "auth-service",
            "method": "POST",
            "path": "/api/v1/auth/login",
            "status_code": 401,
            "bytes_sent": 420,
            "user_agent": "python-requests/2.31",
            "geo_country": "DE",
            "raw_line": "Repeated failed login attempt",
        },
        {
            "timestamp": (now - timedelta(minutes=5, seconds=20)).isoformat(),
            "source_ip": "185.220.101.44",
            "username": "admin",
            "service": "auth-service",
            "method": "POST",
            "path": "/api/v1/auth/login",
            "status_code": 401,
            "bytes_sent": 420,
            "user_agent": "python-requests/2.31",
            "geo_country": "DE",
            "raw_line": "Repeated failed login attempt",
        },
        {
            "timestamp": (now - timedelta(minutes=5)).isoformat(),
            "source_ip": "185.220.101.44",
            "username": "admin",
            "service": "auth-service",
            "method": "POST",
            "path": "/api/v1/auth/login",
            "status_code": 401,
            "bytes_sent": 420,
            "user_agent": "python-requests/2.31",
            "geo_country": "DE",
            "raw_line": "Repeated failed login attempt",
        },
        {
            "timestamp": (now - timedelta(minutes=4)).isoformat(),
            "source_ip": "185.220.101.44",
            "username": "admin",
            "service": "auth-service",
            "method": "POST",
            "path": "/api/v1/auth/login",
            "status_code": 200,
            "bytes_sent": 1820,
            "user_agent": "python-requests/2.31",
            "geo_country": "DE",
            "raw_line": "Auth success after burst",
        },
        {
            "timestamp": (now - timedelta(minutes=3)).isoformat(),
            "source_ip": "91.199.212.52",
            "username": "anonymous",
            "service": "web-ingress",
            "method": "GET",
            "path": "/api/v1/search?q=1%27+OR+1%3D1+UNION+SELECT+username,password_hash+FROM+users--",
            "status_code": 403,
            "bytes_sent": 612,
            "user_agent": "sqlmap/1.8",
            "geo_country": "NL",
            "raw_line": "SQLi probe on search endpoint",
        },
        {
            "timestamp": (now - timedelta(minutes=2)).isoformat(),
            "source_ip": "185.220.101.44",
            "username": "admin",
            "service": "api-gateway",
            "method": "GET",
            "path": "/internal/dump?format=csv&token=ZXhmaWx0cmF0aW9uX3BheWxvYWRfOTg3NjU0MzIx",
            "status_code": 200,
            "bytes_sent": 4_850_000,
            "user_agent": "python-requests/2.31",
            "geo_country": "DE",
            "raw_line": "Large internal dump export",
        },
    ]

    stored = ingest_events_batch(conn, baseline + attacks)
    critical_event = max(stored, key=lambda e: e["risk_score"])

    conn.execute(
        """
        INSERT INTO incidents (title, source_ip, severity, mitre_technique, status, assigned_to, notes, event_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "Suspected Credential Stuffing & Data Exfiltration Pivot",
            "185.220.101.44",
            "CRITICAL",
            "T1078 / T1041",
            "investigating",
            "Liam Mercer (SOC Lead)",
            "Observed 4 consecutive 401 auth failures followed by 200 OK and 4.85MB export on /internal/dump.",
            critical_event["id"],
        ),
    )

    conn.execute(
        "INSERT INTO audit_logs (actor_email, action, target, detail) VALUES (?, ?, ?, ?)",
        ("system@aegisnet.sec", "SEED_BASELINE", "telemetry_events", "Initialized baseline + sample attack telemetry"),
    )

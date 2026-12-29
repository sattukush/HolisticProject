"""AegisNet FastAPI application: Real-time SSE telemetry, log ingestion, ML anomaly triage,
automated response playbooks, incident case management, and Markdown report export.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel, Field

from .database import DEFAULT_DB_PATH, get_conn, ingest_events_batch, init_db
from .parser import parse_raw_log_line
from .security import create_jwt, decode_jwt, verify_password

SCENARIOS = {
    "credential_stuffing": [
        ("POST", "/api/v1/auth/login", 401, 410, "python-requests/2.32", "RU", "194.26.135.88", "admin"),
        ("POST", "/api/v1/auth/login", 401, 410, "python-requests/2.32", "RU", "194.26.135.88", "admin"),
        ("POST", "/api/v1/auth/login", 401, 410, "python-requests/2.32", "RU", "194.26.135.88", "admin"),
        ("POST", "/api/v1/auth/login", 401, 410, "python-requests/2.32", "RU", "194.26.135.88", "admin"),
        ("POST", "/api/v1/auth/login", 200, 1920, "python-requests/2.32", "RU", "194.26.135.88", "admin"),
    ],
    "sqli_recon": [
        ("GET", "/api/v1/products?id=1", 200, 1520, "nuclei/3.2", "CN", "45.155.205.77", "anonymous"),
        ("GET", "/api/v1/products?id=1 UNION SELECT null,table_name FROM information_schema.tables", 403, 520, "sqlmap/1.8", "CN", "45.155.205.77", "anonymous"),
        ("GET", "/api/v1/files?name=../../../../etc/passwd", 403, 490, "nuclei/3.2", "CN", "45.155.205.77", "anonymous"),
        ("GET", "/api/v1/proxy?url=http://169.254.169.254/latest/meta-data/", 403, 510, "nuclei/3.2", "CN", "45.155.205.77", "anonymous"),
    ],
    "exfiltration": [
        ("GET", "/api/v1/users/profile", 200, 1650, "Mozilla/5.0", "US", "172.18.4.91", "svc_backup"),
        ("GET", "/api/keys/all?enc=aGVsbG9fd29ybGRfZXhmaWxfdG9rZW5fMTIzNDU2Nzg5MA==", 200, 6_420_000, "curl/8.4", "US", "172.18.4.91", "svc_backup"),
    ],
}


class LoginRequest(BaseModel):
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=4, max_length=120)


class RawLogIngestRequest(BaseModel):
    raw_logs: str = Field(min_length=5, max_length=100_000)


class SimulateRequest(BaseModel):
    scenario: str = Field(pattern="^(credential_stuffing|sqli_recon|exfiltration)$")


class QuarantineRequest(BaseModel):
    ip_address: str = Field(min_length=7, max_length=45)
    reason: str = Field(min_length=3, max_length=240)


class IncidentCreateRequest(BaseModel):
    title: str = Field(min_length=4, max_length=180)
    source_ip: str = Field(min_length=7, max_length=45)
    severity: str = Field(pattern="^(LOW|MEDIUM|HIGH|CRITICAL)$")
    mitre_technique: str = ""
    notes: str = ""
    event_id: int | None = None


class IncidentUpdateRequest(BaseModel):
    status: str = Field(pattern="^(open|investigating|contained|resolved)$")
    notes: str = Field(default="", max_length=2000)
    assigned_to: str = Field(default="", max_length=120)


def create_app(db_path: str | Path = DEFAULT_DB_PATH, seed: bool = True) -> FastAPI:
    app = FastAPI(title="AegisNet SOC Threat Workbench", version="1.0.0")
    app.state.db_path = str(db_path)
    app.state.stream_subscribers: list[asyncio.Queue[str]] = []

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    init_db(app.state.db_path, seed_if_empty=seed)

    def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Missing bearer token.")
        payload = decode_jwt(authorization[7:])
        if not payload:
            raise HTTPException(status_code=401, detail="Invalid or expired token.")
        return payload

    def require_lead(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user.get("role") != "lead_secops":
            raise HTTPException(
                status_code=403,
                detail="Lead SecOps role required to execute containment playbooks.",
            )
        return user

    async def broadcast_events(events: list[dict[str, Any]]) -> None:
        if not app.state.stream_subscribers:
            return
        for ev in events:
            payload = json.dumps(ev)
            for q in list(app.state.stream_subscribers):
                await q.put(payload)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "AegisNet"}

    @app.post("/api/auth/login")
    def login(body: LoginRequest) -> dict[str, Any]:
        with get_conn(app.state.db_path) as conn:
            row = conn.execute(
                "SELECT id, full_name, email, password_hash, role FROM users WHERE email = ?",
                (body.email.strip().lower(),),
            ).fetchone()
        if not row or not verify_password(body.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        token = create_jwt({"user_id": row["id"], "email": row["email"], "role": row["role"]})
        return {
            "token": token,
            "user": {
                "id": row["id"],
                "full_name": row["full_name"],
                "email": row["email"],
                "role": row["role"],
            },
        }

    @app.get("/api/auth/me")
    def me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        with get_conn(app.state.db_path) as conn:
            row = conn.execute(
                "SELECT id, full_name, email, role FROM users WHERE id = ?",
                (user["user_id"],),
            ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="User not found.")
        return {"user": dict(row)}

    @app.get("/api/dashboard")
    def dashboard(
        severity: str | None = Query(default=None),
        _user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        with get_conn(app.state.db_path) as conn:
            all_events = conn.execute(
                "SELECT * FROM telemetry_events ORDER BY id DESC LIMIT 200"
            ).fetchall()
            blocklist = [
                dict(r)
                for r in conn.execute("SELECT * FROM blocklist ORDER BY id DESC").fetchall()
            ]
            incidents = [
                dict(r)
                for r in conn.execute("SELECT * FROM incidents ORDER BY id DESC").fetchall()
            ]
            audit_logs = [
                dict(r)
                for r in conn.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 25").fetchall()
            ]

        events_formatted = []
        severity_counts = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0}
        mitre_counts: dict[str, int] = {}
        anomalies_count = 0

        for r in all_events:
            d = dict(r)
            d["signals"] = json.loads(d.pop("signals_json", "[]"))
            d["mitre_techniques"] = json.loads(d.pop("mitre_json", "[]"))
            d["is_anomaly"] = bool(d["is_anomaly"])
            severity_counts[d["severity"]] = severity_counts.get(d["severity"], 0) + 1
            if d["is_anomaly"]:
                anomalies_count += 1
            for m in d["mitre_techniques"]:
                mitre_counts[m] = mitre_counts.get(m, 0) + 1
            if severity and d["severity"] != severity:
                continue
            events_formatted.append(d)

        return {
            "metrics": {
                "total_events": len(all_events),
                "anomalies_detected": anomalies_count,
                "open_incidents": sum(1 for inc in incidents if inc["status"] != "resolved"),
                "quarantined_ips": len(blocklist),
                "severity_counts": severity_counts,
                "mitre_heatmap": [
                    {"technique": k, "hits": v}
                    for k, v in sorted(mitre_counts.items(), key=lambda kv: kv[1], reverse=True)
                ],
            },
            "events": events_formatted,
            "blocklist": blocklist,
            "incidents": incidents,
            "audit_logs": audit_logs,
        }

    @app.post("/api/logs/ingest")
    async def ingest_logs(
        body: RawLogIngestRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        parsed = []
        invalid_lines = 0
        for line in body.raw_logs.splitlines():
            if not line.strip():
                continue
            ev = parse_raw_log_line(line)
            if ev:
                parsed.append(ev)
            else:
                invalid_lines += 1

        if not parsed:
            raise HTTPException(
                status_code=400,
                detail="No valid JSON, Nginx access, or SSH auth log lines found.",
            )

        with get_conn(app.state.db_path) as conn:
            stored = ingest_events_batch(conn, parsed)
            conn.execute(
                "INSERT INTO audit_logs (actor_email, action, target, detail) VALUES (?, ?, ?, ?)",
                (
                    user["email"],
                    "INGEST_LOGS",
                    "telemetry_events",
                    f"Ingested {len(stored)} events ({invalid_lines} unparsed lines)",
                ),
            )

        await broadcast_events(stored)
        return {
            "ingested": len(stored),
            "invalid_lines": invalid_lines,
            "anomalies_found": sum(1 for e in stored if e["is_anomaly"]),
            "events": stored,
        }

    @app.post("/api/simulate")
    async def simulate_attack(
        body: SimulateRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        template = SCENARIOS[body.scenario]
        now = datetime.now(timezone.utc)
        events = []
        for idx, (method, path, status, size, ua, geo, ip, uname) in enumerate(template):
            events.append(
                {
                    "timestamp": (now + timedelta(seconds=idx)).isoformat(),
                    "source_ip": ip,
                    "username": uname,
                    "service": "api-gateway",
                    "method": method,
                    "path": path,
                    "status_code": status,
                    "bytes_sent": size,
                    "user_agent": ua,
                    "geo_country": geo,
                    "raw_line": f"[SIM:{body.scenario}] {method} {path} -> {status}",
                }
            )

        with get_conn(app.state.db_path) as conn:
            stored = ingest_events_batch(conn, events)
            conn.execute(
                "INSERT INTO audit_logs (actor_email, action, target, detail) VALUES (?, ?, ?, ?)",
                (user["email"], "SIMULATE_WAVE", body.scenario, f"Replayed {len(stored)} attack events"),
            )

        await broadcast_events(stored)
        return {"scenario": body.scenario, "generated": len(stored), "events": stored}

    @app.get("/api/stream/telemetry")
    async def stream_telemetry(token: str = Query(...)) -> StreamingResponse:
        if not decode_jwt(token):
            raise HTTPException(status_code=401, detail="Invalid stream token.")
        queue: asyncio.Queue[str] = asyncio.Queue()
        app.state.stream_subscribers.append(queue)

        async def event_gen():
            try:
                yield "event: connected\ndata: {\"status\":\"live\"}\n\n"
                while True:
                    try:
                        data = await asyncio.wait_for(queue.get(), timeout=15.0)
                        yield f"event: telemetry\ndata: {data}\n\n"
                    except asyncio.TimeoutError:
                        yield ": keepalive\n\n"
            finally:
                if queue in app.state.stream_subscribers:
                    app.state.stream_subscribers.remove(queue)

        return StreamingResponse(event_gen(), media_type="text/event-stream")

    @app.post("/api/playbooks/quarantine")
    def quarantine_ip(
        body: QuarantineRequest,
        user: dict[str, Any] = Depends(require_lead),
    ) -> dict[str, Any]:
        ip = body.ip_address.strip()
        with get_conn(app.state.db_path) as conn:
            conn.execute(
                """
                INSERT INTO blocklist (ip_address, reason, added_by)
                VALUES (?, ?, ?)
                ON CONFLICT(ip_address) DO UPDATE SET reason = excluded.reason
                """,
                (ip, body.reason.strip(), user["email"]),
            )
            conn.execute(
                "INSERT INTO audit_logs (actor_email, action, target, detail) VALUES (?, ?, ?, ?)",
                (user["email"], "QUARANTINE_IP", ip, body.reason.strip()),
            )
        return {"quarantined": ip}

    @app.delete("/api/playbooks/quarantine/{ip_address}")
    def unquarantine_ip(
        ip_address: str,
        user: dict[str, Any] = Depends(require_lead),
    ) -> dict[str, Any]:
        with get_conn(app.state.db_path) as conn:
            cur = conn.execute("DELETE FROM blocklist WHERE ip_address = ?", (ip_address,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="IP not found in blocklist.")
            conn.execute(
                "INSERT INTO audit_logs (actor_email, action, target, detail) VALUES (?, ?, ?, ?)",
                (user["email"], "UNBLOCK_IP", ip_address, "Removed from active firewall blocklist"),
            )
        return {"removed": ip_address}

    @app.post("/api/incidents", status_code=201)
    def create_incident(
        body: IncidentCreateRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        with get_conn(app.state.db_path) as conn:
            cur = conn.execute(
                """
                INSERT INTO incidents (title, source_ip, severity, mitre_technique, status, assigned_to, notes, event_id)
                VALUES (?, ?, ?, ?, 'open', ?, ?, ?)
                """,
                (
                    body.title.strip(),
                    body.source_ip.strip(),
                    body.severity,
                    body.mitre_technique.strip(),
                    user["email"],
                    body.notes.strip(),
                    body.event_id,
                ),
            )
            conn.execute(
                "INSERT INTO audit_logs (actor_email, action, target, detail) VALUES (?, ?, ?, ?)",
                (user["email"], "CREATE_INCIDENT", body.source_ip, body.title.strip()),
            )
            row = conn.execute("SELECT * FROM incidents WHERE id = ?", (cur.lastrowid,)).fetchone()
        return {"incident": dict(row)}

    @app.patch("/api/incidents/{incident_id}")
    def update_incident(
        incident_id: int,
        body: IncidentUpdateRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        with get_conn(app.state.db_path) as conn:
            existing = conn.execute("SELECT * FROM incidents WHERE id = ?", (incident_id,)).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Incident not found.")
            conn.execute(
                """
                UPDATE incidents
                SET status = ?, notes = ?, assigned_to = ?, updated_at = datetime('now')
                WHERE id = ?
                """,
                (
                    body.status,
                    body.notes or existing["notes"],
                    body.assigned_to or existing["assigned_to"],
                    incident_id,
                ),
            )
            conn.execute(
                "INSERT INTO audit_logs (actor_email, action, target, detail) VALUES (?, ?, ?, ?)",
                (user["email"], "UPDATE_INCIDENT", f"INC-{incident_id}", f"Status -> {body.status}"),
            )
            updated = conn.execute("SELECT * FROM incidents WHERE id = ?", (incident_id,)).fetchone()
        return {"incident": dict(updated)}

    @app.get("/api/incidents/{incident_id}/report")
    def export_incident_report(
        incident_id: int,
        _user: dict[str, Any] = Depends(get_current_user),
    ) -> PlainTextResponse:
        with get_conn(app.state.db_path) as conn:
            inc = conn.execute("SELECT * FROM incidents WHERE id = ?", (incident_id,)).fetchone()
            if not inc:
                raise HTTPException(status_code=404, detail="Incident not found.")
            related_events = conn.execute(
                "SELECT timestamp, method, path, status_code, risk_score, severity FROM telemetry_events WHERE source_ip = ? ORDER BY id DESC LIMIT 10",
                (inc["source_ip"],),
            ).fetchall()

        lines = [
            f"# AegisNet SOC Incident Report — INC-{inc['id']}",
            "",
            f"- **Title:** {inc['title']}",
            f"- **Severity:** {inc['severity']}",
            f"- **Status:** {inc['status'].upper()}",
            f"- **Source IP:** `{inc['source_ip']}`",
            f"- **MITRE ATT&CK:** {inc['mitre_technique'] or 'N/A'}",
            f"- **Assigned Analyst:** {inc['assigned_to']}",
            f"- **Created:** {inc['created_at']}",
            "",
            "## Investigation Notes",
            inc["notes"] or "No notes recorded.",
            "",
            "## Correlated Telemetry Evidence",
            "| Timestamp | Method | Path | Status | Risk | Severity |",
            "|---|---|---|---:|---:|---|",
        ]
        for ev in related_events:
            lines.append(
                f"| {ev['timestamp']} | {ev['method']} | `{ev['path'][:60]}` | {ev['status_code']} | {ev['risk_score']} | {ev['severity']} |"
            )

        return PlainTextResponse(
            "\n".join(lines),
            headers={"Content-Disposition": f"attachment; filename=aegisnet_incident_{incident_id}.md"},
        )

    return app


app = create_app()

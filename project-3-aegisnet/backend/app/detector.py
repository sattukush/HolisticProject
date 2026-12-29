"""Hybrid ML / Statistical Threat & Anomaly Detection Engine for AegisNet.

Combines:
1. Shannon entropy analysis on URIs/payloads for obfuscated injection detection.
2. Regex/AST signature heuristics mapped to MITRE ATT&CK techniques.
3. NumPy-backed Z-score statistical deviation on outbound bytes and per-IP burst velocity.
4. Behavioral privilege/auth-pivot detection (brute-force followed by 200 OK).
"""

from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any

import numpy as np

ATTACK_SIGNATURES: list[tuple[re.Pattern[str], str, int, str]] = [
    (
        re.compile(r"(\bunion\s+select\b|\bor\s+1\s*=\s*1\b|sleep\(\d+\)|information_schema)", re.I),
        "SQL Injection Probe",
        48,
        "T1190 - Exploit Public-Facing Application",
    ),
    (
        re.compile(r"(\.\./\.\./|/etc/passwd|/etc/shadow|win\.ini)", re.I),
        "Path Traversal Attempt",
        45,
        "T1083 - File and Directory Discovery",
    ),
    (
        re.compile(r"(<script|onerror\s*=|javascript:|document\.cookie)", re.I),
        "Reflected XSS / Script Payload",
        38,
        "T1059 - Command and Scripting Interpreter",
    ),
    (
        re.compile(r"(169\.254\.169\.254|metadata\.google\.internal|\bcurl\s+http|\$\(.*\))", re.I),
        "SSRF / Command Injection Probe",
        55,
        "T1059.004 - Unix Shell / Cloud Metadata SSRF",
    ),
    (
        re.compile(r"(/admin/export|/internal/dump|/api/keys/all|/\.env|/\.git/config)", re.I),
        "Sensitive Endpoint Enumeration",
        36,
        "T1087 - Account & Resource Discovery",
    ),
]


def shannon_entropy(text: str) -> float:
    """Calculate character-level Shannon entropy in bits per symbol."""
    if not text:
        return 0.0
    counts = Counter(text)
    length = len(text)
    entropy = 0.0
    for count in counts.values():
        p = count / length
        entropy -= p * math.log2(p)
    return round(entropy, 3)


def analyze_telemetry_event(
    event: dict[str, Any],
    baseline_bytes: list[int],
    recent_ip_failures: int,
    recent_ip_requests: int,
    is_blocked_ip: bool = False,
) -> dict[str, Any]:
    """Score a canonical telemetry event and produce structured threat intelligence."""
    risk_score = 4
    signals: list[str] = []
    mitre_techniques: list[str] = []

    path = str(event.get("path") or "")
    status_code = int(event.get("status_code") or 200)
    bytes_sent = int(event.get("bytes_sent") or 0)
    ua = str(event.get("user_agent") or "")

    # 1. Payload Signature Matching
    for pattern, label, weight, mitre in ATTACK_SIGNATURES:
        if pattern.search(path) or pattern.search(str(event.get("raw_line") or "")):
            risk_score += weight
            signals.append(label)
            mitre_techniques.append(mitre)

    # 2. Shannon Entropy Anomaly on long query/path strings
    entropy = shannon_entropy(path)
    if len(path) > 36 and entropy >= 4.45:
        risk_score += 22
        signals.append(f"High-entropy URI payload (H={entropy})")
        mitre_techniques.append("T1027 - Obfuscated Files or Information")

    # 3. Statistical Z-Score on Outbound Payload Size (Data Exfiltration Detection)
    if len(baseline_bytes) >= 6 and bytes_sent > 50_000:
        arr = np.array(baseline_bytes, dtype=float)
        mean = float(np.mean(arr))
        std = float(np.std(arr))
        effective_std = max(std, 2048.0)
        z_score = (bytes_sent - mean) / effective_std
        if z_score >= 2.8:
            risk_score += min(45, int(18 + z_score * 4))
            signals.append(
                f"Exfiltration spike: {bytes_sent:,} bytes (z={z_score:.1f} vs baseline {int(mean):,}B)"
            )
            mitre_techniques.append("T1041 - Exfiltration Over C2 / API Channel")

    # 4. Credential Stuffing / Brute Force & Account Takeover Pivot
    if status_code in (401, 403):
        if recent_ip_failures >= 4:
            risk_score += 36
            signals.append(f"Auth failure burst ({recent_ip_failures + 1} recent failures from IP)")
            mitre_techniques.append("T1110 - Brute Force / Credential Stuffing")
        elif recent_ip_failures >= 2:
            risk_score += 16
            signals.append("Repeated authentication failures")
    elif status_code == 200 and recent_ip_failures >= 3 and ("login" in path or "auth" in path or "ssh" in path):
        risk_score += 46
        signals.append(
            f"Suspicious auth pivot: 200 OK immediately after {recent_ip_failures} failed attempts"
        )
        mitre_techniques.append("T1078 - Valid Accounts (Post-Brute-Force)")

    # 5. Request Velocity Burst & Automated Scanner User-Agents
    if recent_ip_requests >= 8:
        risk_score += 20
        signals.append(f"High-velocity IP burst ({recent_ip_requests + 1} events in window)")
        mitre_techniques.append("T1595 - Active Scanning")

    if any(tool in ua.lower() for tool in ("sqlmap", "nikto", "masscan", "hydra", "nuclei")):
        risk_score += 35
        signals.append(f"Offensive scanner signature ({ua[:32]})")
        mitre_techniques.append("T1595.002 - Vulnerability Scanning")

    if is_blocked_ip:
        risk_score = max(risk_score, 85)
        signals.append("Traffic from quarantined/blocklisted IP")

    risk_score = min(100, max(1, risk_score))

    if risk_score >= 75:
        severity = "CRITICAL"
    elif risk_score >= 50:
        severity = "HIGH"
    elif risk_score >= 28:
        severity = "MEDIUM"
    else:
        severity = "LOW"

    dedup_mitre = list(dict.fromkeys(mitre_techniques))
    if not signals:
        signals.append("Normal baseline telemetry")

    return {
        "risk_score": risk_score,
        "severity": severity,
        "entropy": entropy,
        "signals": signals,
        "mitre_techniques": dedup_mitre,
        "is_anomaly": risk_score >= 35,
    }

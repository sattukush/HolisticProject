"""Automated unit and FastAPI integration tests for AegisNet."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.detector import analyze_telemetry_event, shannon_entropy
from app.main import create_app
from app.parser import parse_raw_log_line


class AegisNetEngineTests(unittest.TestCase):
    def test_shannon_entropy_and_sqli_detection(self):
        low = shannon_entropy("/api/v1/health")
        high = shannon_entropy("/api/v1/export?token=aGVsbG9fd29ybGRfOTg3NjU0MzIxX3h5eg==&sig=Q8z9K2mP7wL4")
        self.assertGreater(high, low)

        res = analyze_telemetry_event(
            {
                "path": "/search?q=1' OR 1=1 UNION SELECT * FROM users--",
                "status_code": 403,
                "bytes_sent": 500,
                "user_agent": "sqlmap/1.8",
            },
            baseline_bytes=[1200] * 10,
            recent_ip_failures=0,
            recent_ip_requests=1,
        )
        self.assertTrue(res["is_anomaly"])
        self.assertIn(res["severity"], ("HIGH", "CRITICAL"))
        self.assertTrue(any("T1190" in m for m in res["mitre_techniques"]))

    def test_multi_format_log_parser(self):
        nginx_line = '203.0.113.5 - - [29/Dec/2026:14:20:10 +0000] "GET /etc/passwd HTTP/1.1" 403 512 "-" "nuclei/3.2"'
        ssh_line = "2026-12-29T14:21:00Z prod sshd[101]: Failed password for root from 198.51.100.9 port 22"
        json_line = '{"source_ip":"10.0.0.5","method":"POST","path":"/login","status_code":200,"bytes_sent":900}'

        p1 = parse_raw_log_line(nginx_line)
        p2 = parse_raw_log_line(ssh_line)
        p3 = parse_raw_log_line(json_line)

        self.assertEqual(p1["source_ip"], "203.0.113.5")
        self.assertEqual(p2["status_code"], 401)
        self.assertEqual(p3["method"], "POST")


class AegisNetApiTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        db_file = Path(self.tmpdir.name) / "test_aegis.db"
        self.app = create_app(db_path=db_file, seed=True)
        self.client = TestClient(self.app)

    def tearDown(self):
        self.tmpdir.cleanup()

    def _login(self, email: str) -> str:
        res = self.client.post("/api/auth/login", json={"email": email, "password": "AegisSec#2026"})
        self.assertEqual(res.status_code, 200)
        return res.json()["token"]

    def test_rbac_quarantine_and_incident_report_export(self):
        analyst_token = self._login("analyst@aegisnet.sec")
        lead_token = self._login("lead@aegisnet.sec")

        # Analyst cannot execute IP quarantine playbook
        denied = self.client.post(
            "/api/playbooks/quarantine",
            json={"ip_address": "45.155.205.77", "reason": "SQLi scanner"},
            headers={"Authorization": f"Bearer {analyst_token}"},
        )
        self.assertEqual(denied.status_code, 403)

        # Lead SecOps can quarantine IP
        allowed = self.client.post(
            "/api/playbooks/quarantine",
            json={"ip_address": "45.155.205.77", "reason": "SQLi scanner"},
            headers={"Authorization": f"Bearer {lead_token}"},
        )
        self.assertEqual(allowed.status_code, 200)

        # Simulate SQLi recon wave and verify anomaly detection
        sim = self.client.post(
            "/api/simulate",
            json={"scenario": "sqli_recon"},
            headers={"Authorization": f"Bearer {analyst_token}"},
        )
        self.assertEqual(sim.status_code, 200)
        self.assertGreaterEqual(sim.json()["generated"], 4)

        # Export Markdown incident report
        rep = self.client.get(
            "/api/incidents/1/report",
            headers={"Authorization": f"Bearer {analyst_token}"},
        )
        self.assertEqual(rep.status_code, 200)
        self.assertIn("AegisNet SOC Incident Report", rep.text)

        # Ingest multi-format raw logs including exfiltration spike
        sample_log = Path(__file__).resolve().parents[2] / "sample_data" / "mixed_access_auth.log"
        ingest_res = self.client.post(
            "/api/logs/ingest",
            json={"raw_logs": sample_log.read_text(encoding="utf-8")},
            headers={"Authorization": f"Bearer {analyst_token}"},
        )
        self.assertEqual(ingest_res.status_code, 200)
        self.assertGreaterEqual(ingest_res.json()["anomalies_found"], 3)

        dash = self.client.get(
            "/api/dashboard",
            headers={"Authorization": f"Bearer {analyst_token}"},
        )
        self.assertEqual(dash.status_code, 200)
        self.assertGreater(dash.json()["metrics"]["total_events"], 20)


if __name__ == "__main__":
    unittest.main()

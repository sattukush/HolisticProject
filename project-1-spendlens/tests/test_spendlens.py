"""Automated unit and integration tests for SpendLens."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from app import create_app
from src.intelligence import categorize_transaction, detect_subscriptions
from src.validators import ValidationError, parse_bank_csv


class SpendLensIntelligenceTests(unittest.TestCase):
    def test_auto_categorize_custom_rule_overrides_default(self):
        rules = [{"keyword": "BLUE BOTTLE", "category": "Shopping"}]
        cat = categorize_transaction("BLUE BOTTLE COFFEE", "expense", rules)
        self.assertEqual(cat, "Shopping")

    def test_subscription_detector_identifies_monthly_cadence(self):
        txs = [
            {"id": 1, "tx_date": "2026-09-03", "description": "NETFLIX.COM STREAMING", "tx_type": "expense", "amount": 22.99, "category": "Subscriptions"},
            {"id": 2, "tx_date": "2026-10-03", "description": "NETFLIX.COM STREAMING", "tx_type": "expense", "amount": 22.99, "category": "Subscriptions"},
            {"id": 3, "tx_date": "2026-11-03", "description": "NETFLIX.COM STREAMING", "tx_type": "expense", "amount": 22.99, "category": "Subscriptions"},
            {"id": 4, "tx_date": "2026-12-03", "description": "NETFLIX.COM STREAMING", "tx_type": "expense", "amount": 22.99, "category": "Subscriptions"},
        ]
        subs = detect_subscriptions(txs)
        self.assertEqual(len(subs), 1)
        self.assertEqual(subs[0]["cadence"], "Monthly")
        self.assertAlmostEqual(subs[0]["annual_cost"], 275.88, places=2)

    def test_csv_parser_handles_signed_amounts_and_rejects_bad_headers(self):
        csv_text = "date,description,amount\n2026-12-28,STARBUCKS,-7.50\n2026-12-28,CLIENT PAYOUT,500.00\n"
        rows, errs = parse_bank_csv(csv_text)
        self.assertEqual(len(rows), 2)
        self.assertEqual(errs, [])
        self.assertEqual(rows[0]["tx_type"], "expense")
        self.assertEqual(rows[1]["tx_type"], "income")

        with self.assertRaises(ValidationError):
            parse_bank_csv("foo,bar\n1,2\n")


class SpendLensApiTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        db_file = Path(self.tmpdir.name) / "test_spendlens.db"
        self.app = create_app(db_path=db_file, seed=True)
        self.client = self.app.test_client()

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_dashboard_returns_kpis_and_subscriptions(self):
        res = self.client.get("/api/dashboard?month=2026-12")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data["active_month"], "2026-12")
        self.assertGreater(data["kpis"]["total_income"], 0)
        self.assertGreaterEqual(len(data["subscriptions"]), 5)

    def test_create_update_delete_transaction_and_validation(self):
        bad = self.client.post("/api/transactions", json={"tx_date": "bad", "description": "x", "tx_type": "expense", "amount": -5})
        self.assertEqual(bad.status_code, 400)

        created = self.client.post(
            "/api/transactions",
            json={
                "tx_date": "2026-12-29",
                "description": "WHOLE FOODS MARKET",
                "tx_type": "expense",
                "amount": 64.50,
            },
        )
        self.assertEqual(created.status_code, 201)
        tx = created.get_json()["transaction"]
        self.assertEqual(tx["category"], "Groceries")

        patched = self.client.patch(f"/api/transactions/{tx['id']}", json={"category": "Shopping", "amount": 70.0})
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.get_json()["transaction"]["category"], "Shopping")

        deleted = self.client.delete(f"/api/transactions/{tx['id']}")
        self.assertEqual(deleted.status_code, 200)

    def test_csv_import_deduplication_and_custom_rule_reclassification(self):
        csv_body = "date,description,amount\n2026-12-29,ACME COFFEE LAB,-12.00\n"
        r1 = self.client.post("/api/transactions/import-csv", json={"csv_text": csv_body})
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r1.get_json()["imported"], 1)

        r2 = self.client.post("/api/transactions/import-csv", json={"csv_text": csv_body})
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r2.get_json()["duplicates_skipped"], 1)

        rule_res = self.client.post("/api/rules", json={"keyword": "ACME COFFEE", "category": "Dining & Coffee"})
        self.assertEqual(rule_res.status_code, 201)
        self.assertGreaterEqual(rule_res.get_json()["reclassified_transactions"], 1)


if __name__ == "__main__":
    unittest.main()

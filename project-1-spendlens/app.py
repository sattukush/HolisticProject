"""SpendLens Flask application: REST API and interactive financial dashboard."""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any

from flask import Flask, Response, jsonify, render_template, request

from src.database import (
    DEFAULT_DB_PATH,
    fetch_all_transactions,
    fetch_budgets,
    fetch_rules,
    get_connection,
    init_db,
    seed_sample_data,
)
from src.intelligence import build_analytics_summary, categorize_transaction
from src.validators import (
    VALID_CATEGORIES,
    ValidationError,
    compute_tx_hash,
    parse_bank_csv,
    validate_budget_payload,
    validate_rule_payload,
    validate_transaction_payload,
)


def create_app(db_path: str | Path = DEFAULT_DB_PATH, seed: bool = True) -> Flask:
    """Create and configure the SpendLens Flask application."""
    app = Flask(__name__)
    app.config["DB_PATH"] = str(db_path)

    init_db(app.config["DB_PATH"], seed_if_empty=seed)

    @app.errorhandler(ValidationError)
    def handle_validation_error(err: ValidationError):
        return jsonify({"error": str(err)}), 400

    @app.errorhandler(404)
    def handle_not_found(_err):
        return jsonify({"error": "Resource not found."}), 404

    @app.route("/")
    def index():
        return render_template("index.html", categories=VALID_CATEGORIES)

    @app.route("/api/health", methods=["GET"])
    def health():
        return jsonify({"status": "ok", "app": "SpendLens"})

    @app.route("/api/dashboard", methods=["GET"])
    def get_dashboard():
        month = request.args.get("month")
        with get_connection(app.config["DB_PATH"]) as conn:
            txs = fetch_all_transactions(conn)
            budgets = fetch_budgets(conn)
            rules = fetch_rules(conn)
        summary = build_analytics_summary(txs, budgets, month_filter=month)
        summary["categories"] = VALID_CATEGORIES
        summary["rules"] = rules
        return jsonify(summary)

    @app.route("/api/transactions", methods=["GET"])
    def list_transactions():
        month = (request.args.get("month") or "").strip()
        category = (request.args.get("category") or "").strip()
        tx_type = (request.args.get("tx_type") or "").strip().lower()
        search = (request.args.get("search") or "").strip().lower()

        with get_connection(app.config["DB_PATH"]) as conn:
            txs = fetch_all_transactions(conn)

        filtered = []
        for tx in txs:
            if month and not tx["tx_date"].startswith(month):
                continue
            if category and tx["category"] != category:
                continue
            if tx_type in ("income", "expense") and tx["tx_type"] != tx_type:
                continue
            if search and (
                search not in tx["description"].lower()
                and search not in (tx["notes"] or "").lower()
                and search not in tx["category"].lower()
            ):
                continue
            filtered.append(tx)

        return jsonify({"transactions": filtered, "total": len(filtered)})

    @app.route("/api/transactions", methods=["POST"])
    def create_transaction():
        payload = validate_transaction_payload(request.get_json(silent=True) or {})
        with get_connection(app.config["DB_PATH"]) as conn:
            rules = fetch_rules(conn)
            category = payload["category"] or categorize_transaction(
                payload["description"], payload["tx_type"], rules
            )
            tx_hash = compute_tx_hash(
                payload["tx_date"],
                payload["description"],
                payload["amount"],
                payload["tx_type"],
            )
            # Allow manual identical transactions by salting hash only if user explicitly submits manually
            existing = conn.execute(
                "SELECT id FROM transactions WHERE tx_hash = ?", (tx_hash,)
            ).fetchone()
            if existing:
                tx_hash = f"{tx_hash}-{existing['id']}-{len(fetch_all_transactions(conn))}"

            cur = conn.execute(
                """
                INSERT INTO transactions
                    (tx_date, description, tx_type, amount, category, notes, tx_hash)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    payload["tx_date"],
                    payload["description"],
                    payload["tx_type"],
                    payload["amount"],
                    category,
                    payload["notes"],
                    tx_hash,
                ),
            )
            conn.commit()
            created = conn.execute(
                "SELECT * FROM transactions WHERE id = ?", (cur.lastrowid,)
            ).fetchone()
        return jsonify({"transaction": dict(created)}), 201

    @app.route("/api/transactions/<int:tx_id>", methods=["PATCH"])
    def update_transaction(tx_id: int):
        data = request.get_json(silent=True) or {}
        with get_connection(app.config["DB_PATH"]) as conn:
            existing = conn.execute(
                "SELECT * FROM transactions WHERE id = ?", (tx_id,)
            ).fetchone()
            if not existing:
                return jsonify({"error": "Transaction not found."}), 404

            merged = {
                "tx_date": data.get("tx_date", existing["tx_date"]),
                "description": data.get("description", existing["description"]),
                "tx_type": data.get("tx_type", existing["tx_type"]),
                "amount": data.get("amount", existing["amount"]),
                "category": data.get("category", existing["category"]),
                "notes": data.get("notes", existing["notes"]),
            }
            validated = validate_transaction_payload(merged)
            category = validated["category"] or existing["category"]

            conn.execute(
                """
                UPDATE transactions
                SET tx_date = ?, description = ?, tx_type = ?, amount = ?, category = ?, notes = ?
                WHERE id = ?
                """,
                (
                    validated["tx_date"],
                    validated["description"],
                    validated["tx_type"],
                    validated["amount"],
                    category,
                    validated["notes"],
                    tx_id,
                ),
            )
            conn.commit()
            updated = conn.execute(
                "SELECT * FROM transactions WHERE id = ?", (tx_id,)
            ).fetchone()
        return jsonify({"transaction": dict(updated)})

    @app.route("/api/transactions/<int:tx_id>", methods=["DELETE"])
    def delete_transaction(tx_id: int):
        with get_connection(app.config["DB_PATH"]) as conn:
            cur = conn.execute("DELETE FROM transactions WHERE id = ?", (tx_id,))
            conn.commit()
            if cur.rowcount == 0:
                return jsonify({"error": "Transaction not found."}), 404
        return jsonify({"deleted": tx_id})

    @app.route("/api/transactions/import-csv", methods=["POST"])
    def import_csv():
        csv_text = ""
        if "file" in request.files:
            uploaded = request.files["file"]
            csv_text = uploaded.read().decode("utf-8-sig", errors="replace")
        else:
            body = request.get_json(silent=True) or {}
            csv_text = str(body.get("csv_text") or "")

        parsed_rows, row_errors = parse_bank_csv(csv_text)

        imported = 0
        duplicates = 0
        with get_connection(app.config["DB_PATH"]) as conn:
            rules = fetch_rules(conn)
            for row in parsed_rows:
                category = row["category"] or categorize_transaction(
                    row["description"], row["tx_type"], rules
                )
                tx_hash = compute_tx_hash(
                    row["tx_date"], row["description"], row["amount"], row["tx_type"]
                )
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO transactions
                        (tx_date, description, tx_type, amount, category, notes, tx_hash)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row["tx_date"],
                        row["description"],
                        row["tx_type"],
                        row["amount"],
                        category,
                        row["notes"],
                        tx_hash,
                    ),
                )
                if cur.rowcount == 1:
                    imported += 1
                else:
                    duplicates += 1
            conn.commit()

        return jsonify(
            {
                "imported": imported,
                "duplicates_skipped": duplicates,
                "row_errors": row_errors[:10],
            }
        ), 201

    @app.route("/api/transactions/export-csv", methods=["GET"])
    def export_csv():
        month = (request.args.get("month") or "").strip()
        with get_connection(app.config["DB_PATH"]) as conn:
            txs = fetch_all_transactions(conn)
        if month:
            txs = [t for t in txs if t["tx_date"].startswith(month)]

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["date", "description", "type", "amount", "category", "notes"])
        for t in txs:
            writer.writerow(
                [t["tx_date"], t["description"], t["tx_type"], f"{t['amount']:.2f}", t["category"], t["notes"]]
            )

        filename = f"spendlens_export_{month or 'all'}.csv"
        return Response(
            buf.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": f"attachment; filename={filename}"},
        )

    @app.route("/api/budgets", methods=["PUT"])
    def upsert_budget():
        payload = validate_budget_payload(request.get_json(silent=True) or {})
        with get_connection(app.config["DB_PATH"]) as conn:
            conn.execute(
                """
                INSERT INTO budgets (category, monthly_limit, updated_at)
                VALUES (?, ?, datetime('now'))
                ON CONFLICT(category) DO UPDATE SET
                    monthly_limit = excluded.monthly_limit,
                    updated_at = datetime('now')
                """,
                (payload["category"], payload["monthly_limit"]),
            )
            conn.commit()
        return jsonify({"budget": payload})

    @app.route("/api/rules", methods=["POST"])
    def create_rule():
        payload = validate_rule_payload(request.get_json(silent=True) or {})
        with get_connection(app.config["DB_PATH"]) as conn:
            try:
                cur = conn.execute(
                    "INSERT INTO category_rules (keyword, category) VALUES (?, ?)",
                    (payload["keyword"], payload["category"]),
                )
                conn.commit()
                rule_id = cur.lastrowid
            except Exception as exc:
                if "UNIQUE" in str(exc):
                    raise ValidationError(
                        f"Rule for keyword '{payload['keyword']}' already exists."
                    ) from exc
                raise

            # Reclassify matching expense transactions immediately
            txs = fetch_all_transactions(conn)
            updated_count = 0
            for tx in txs:
                if tx["tx_type"] == "expense" and payload["keyword"] in tx["description"].upper():
                    conn.execute(
                        "UPDATE transactions SET category = ? WHERE id = ?",
                        (payload["category"], tx["id"]),
                    )
                    updated_count += 1
            conn.commit()

        return jsonify(
            {
                "rule": {"id": rule_id, **payload},
                "reclassified_transactions": updated_count,
            }
        ), 201

    @app.route("/api/rules/<int:rule_id>", methods=["DELETE"])
    def delete_rule(rule_id: int):
        with get_connection(app.config["DB_PATH"]) as conn:
            cur = conn.execute("DELETE FROM category_rules WHERE id = ?", (rule_id,))
            conn.commit()
            if cur.rowcount == 0:
                return jsonify({"error": "Rule not found."}), 404
        return jsonify({"deleted": rule_id})

    @app.route("/api/sample/reset", methods=["POST"])
    def reset_sample():
        with get_connection(app.config["DB_PATH"]) as conn:
            seed_sample_data(conn)
        return jsonify({"status": "reset_complete"})

    return app


if __name__ == "__main__":
    application = create_app()
    application.run(host="127.0.0.1", port=5001, debug=False)

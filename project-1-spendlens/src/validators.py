"""Input validation and CSV parsing utilities for SpendLens."""

from __future__ import annotations

import csv
import hashlib
import io
from datetime import datetime
from typing import Any

VALID_TYPES = {"income", "expense"}

VALID_CATEGORIES = [
    "Income",
    "Housing & Rent",
    "Groceries",
    "Dining & Coffee",
    "Subscriptions",
    "Utilities & Internet",
    "Transportation",
    "Health & Fitness",
    "Shopping",
    "Travel",
    "Other",
]


class ValidationError(ValueError):
    """Raised when user-supplied payload or CSV data fails validation."""


def parse_iso_date(value: Any, field: str = "tx_date") -> str:
    """Validate and normalize a date string into YYYY-MM-DD format."""
    if not isinstance(value, str) or not value.strip():
        raise ValidationError(f"{field} is required in YYYY-MM-DD format.")
    text = value.strip()
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(text, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise ValidationError(f"Invalid {field} '{text}'. Expected YYYY-MM-DD.")


def parse_positive_amount(value: Any, field: str = "amount") -> float:
    """Validate a positive monetary amount rounded to 2 decimal places."""
    try:
        num = float(str(value).replace("$", "").replace(",", "").strip())
    except (TypeError, ValueError) as exc:
        raise ValidationError(f"{field} must be a valid number.") from exc
    if num <= 0 or num > 10_000_000:
        raise ValidationError(f"{field} must be greater than 0 and at most 10,000,000.")
    return round(num, 2)


def validate_transaction_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Validate JSON body for creating or updating a transaction."""
    if not isinstance(data, dict):
        raise ValidationError("Request body must be a JSON object.")

    tx_date = parse_iso_date(data.get("tx_date"), "tx_date")
    description = str(data.get("description") or "").strip()
    if len(description) < 2 or len(description) > 140:
        raise ValidationError("description must be between 2 and 140 characters.")

    tx_type = str(data.get("tx_type") or "").strip().lower()
    if tx_type not in VALID_TYPES:
        raise ValidationError("tx_type must be 'income' or 'expense'.")

    amount = parse_positive_amount(data.get("amount"), "amount")

    category = str(data.get("category") or "").strip()
    if category and category not in VALID_CATEGORIES:
        raise ValidationError(f"Unsupported category '{category}'.")

    notes = str(data.get("notes") or "").strip()[:240]

    return {
        "tx_date": tx_date,
        "description": description,
        "tx_type": tx_type,
        "amount": amount,
        "category": category,
        "notes": notes,
    }


def validate_budget_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Validate JSON body for creating or updating a category budget limit."""
    if not isinstance(data, dict):
        raise ValidationError("Request body must be a JSON object.")
    category = str(data.get("category") or "").strip()
    if category not in VALID_CATEGORIES or category == "Income":
        raise ValidationError("Provide a valid expense category for the budget.")
    monthly_limit = parse_positive_amount(data.get("monthly_limit"), "monthly_limit")
    return {"category": category, "monthly_limit": monthly_limit}


def validate_rule_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Validate JSON body for a custom merchant categorization rule."""
    if not isinstance(data, dict):
        raise ValidationError("Request body must be a JSON object.")
    keyword = str(data.get("keyword") or "").strip().upper()
    if len(keyword) < 2 or len(keyword) > 60:
        raise ValidationError("keyword must be between 2 and 60 characters.")
    category = str(data.get("category") or "").strip()
    if category not in VALID_CATEGORIES:
        raise ValidationError(f"Unsupported category '{category}'.")
    return {"keyword": keyword, "category": category}


def compute_tx_hash(tx_date: str, description: str, amount: float, tx_type: str) -> str:
    """Create a deterministic fingerprint to prevent duplicate CSV re-imports."""
    raw = f"{tx_date}|{description.strip().upper()}|{amount:.2f}|{tx_type}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def parse_bank_csv(csv_text: str) -> tuple[list[dict[str, Any]], list[str]]:
    """Parse bank statement CSV text into validated transaction dicts and row errors.

    Supports either:
    - columns: date, description, amount, type (optional)
    - signed amounts where negative = expense and positive = income when type is omitted
    """
    if not csv_text or not csv_text.strip():
        raise ValidationError("Uploaded CSV file is empty.")

    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    if not reader.fieldnames:
        raise ValidationError("CSV file is missing a header row.")

    headers = {h.strip().lower(): h for h in reader.fieldnames if h}
    date_col = headers.get("date") or headers.get("tx_date")
    desc_col = headers.get("description") or headers.get("merchant") or headers.get("memo")
    amt_col = headers.get("amount")
    type_col = headers.get("type") or headers.get("tx_type")
    cat_col = headers.get("category")

    if not date_col or not desc_col or not amt_col:
        raise ValidationError(
            "CSV must include 'date', 'description', and 'amount' columns."
        )

    parsed: list[dict[str, Any]] = []
    errors: list[str] = []

    for idx, row in enumerate(reader, start=2):
        try:
            tx_date = parse_iso_date(row.get(date_col), "date")
            description = str(row.get(desc_col) or "").strip()
            if len(description) < 2:
                raise ValidationError("description too short.")

            raw_amt_str = str(row.get(amt_col) or "").replace("$", "").replace(",", "").strip()
            raw_amt = float(raw_amt_str)
            if raw_amt == 0:
                raise ValidationError("amount cannot be zero.")

            explicit_type = str(row.get(type_col) or "").strip().lower() if type_col else ""
            if explicit_type in VALID_TYPES:
                tx_type = explicit_type
                amount = round(abs(raw_amt), 2)
            else:
                tx_type = "income" if raw_amt > 0 else "expense"
                amount = round(abs(raw_amt), 2)

            if amount > 10_000_000:
                raise ValidationError("amount exceeds 10,000,000 limit.")

            category = str(row.get(cat_col) or "").strip() if cat_col else ""
            if category and category not in VALID_CATEGORIES:
                category = ""

            parsed.append(
                {
                    "tx_date": tx_date,
                    "description": description[:140],
                    "tx_type": tx_type,
                    "amount": amount,
                    "category": category,
                    "notes": "Imported via CSV",
                }
            )
        except (ValidationError, ValueError) as exc:
            errors.append(f"Row {idx}: {exc}")

    if not parsed and errors:
        raise ValidationError("No valid rows found in CSV. " + "; ".join(errors[:3]))

    return parsed, errors

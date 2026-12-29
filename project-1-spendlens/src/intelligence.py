"""Financial intelligence engine: auto-categorization, subscription detection, and runway forecasts."""

from __future__ import annotations

import re
import statistics
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

DEFAULT_KEYWORD_RULES: list[tuple[str, str]] = [
    ("PAYROLL", "Income"),
    ("SALARY", "Income"),
    ("DIRECT DEPOSIT", "Income"),
    ("STRIPE PAYOUT", "Income"),
    ("FREELANCE", "Income"),
    ("RENT", "Housing & Rent"),
    ("APARTMENT", "Housing & Rent"),
    ("MORTGAGE", "Housing & Rent"),
    ("TRADER JOE", "Groceries"),
    ("WHOLE FOODS", "Groceries"),
    ("COSTCO", "Groceries"),
    ("KROGER", "Groceries"),
    ("ALDI", "Groceries"),
    ("SAFEWAY", "Groceries"),
    ("STARBUCKS", "Dining & Coffee"),
    ("BLUE BOTTLE", "Dining & Coffee"),
    ("CHIPOTLE", "Dining & Coffee"),
    ("DOORDASH", "Dining & Coffee"),
    ("UBER EATS", "Dining & Coffee"),
    ("SWEETGREEN", "Dining & Coffee"),
    ("NETFLIX", "Subscriptions"),
    ("SPOTIFY", "Subscriptions"),
    ("YOUTUBE PREMIUM", "Subscriptions"),
    ("APPLE.COM/BILL", "Subscriptions"),
    ("GITHUB", "Subscriptions"),
    ("FIGMA", "Subscriptions"),
    ("NOTION", "Subscriptions"),
    ("ADOBE", "Subscriptions"),
    ("CHATGPT", "Subscriptions"),
    ("CON EDISON", "Utilities & Internet"),
    ("COMCAST", "Utilities & Internet"),
    ("VERIZON", "Utilities & Internet"),
    ("AT&T", "Utilities & Internet"),
    ("WATER BILL", "Utilities & Internet"),
    ("ELECTRIC", "Utilities & Internet"),
    ("UBER TRIP", "Transportation"),
    ("LYFT", "Transportation"),
    ("SHELL OIL", "Transportation"),
    ("CHEVRON", "Transportation"),
    ("DELTA AIR", "Travel"),
    ("AIRBNB", "Travel"),
    ("EQUINOX", "Health & Fitness"),
    ("PLANET FITNESS", "Health & Fitness"),
    ("CVS PHARMACY", "Health & Fitness"),
    ("WALGREENS", "Health & Fitness"),
    ("AMAZON", "Shopping"),
    ("TARGET", "Shopping"),
    ("APPLE STORE", "Shopping"),
]


def normalize_merchant(description: str) -> str:
    """Normalize noisy bank descriptions into a clean merchant key for grouping."""
    upper = description.upper()
    cleaned = re.sub(r"[#*0-9]{3,}", " ", upper)
    cleaned = re.sub(r"\b(POS|DEBIT|CARD|PURCHASE|ACH|AUTOPAY|INC|LLC)\b", " ", cleaned)
    cleaned = re.sub(r"[^A-Z0-9\s/.-]", " ", cleaned)
    tokens = [tok for tok in cleaned.split() if len(tok) > 1]
    return " ".join(tokens[:3]) if tokens else upper[:24].strip()


def categorize_transaction(
    description: str,
    tx_type: str,
    custom_rules: list[dict[str, str]] | None = None,
) -> str:
    """Assign a category using custom user rules first, then built-in merchant heuristics."""
    if tx_type == "income":
        return "Income"

    upper = description.upper()
    for rule in custom_rules or []:
        if rule["keyword"].upper() in upper:
            return rule["category"]

    for keyword, category in DEFAULT_KEYWORD_RULES:
        if keyword in upper:
            return category

    return "Other"


def _classify_cadence(avg_gap: float) -> tuple[str, float] | None:
    """Map average inter-transaction gap (days) to cadence label and monthly multiplier."""
    if 5.5 <= avg_gap <= 9.0:
        return ("Weekly", 4.33)
    if 12.0 <= avg_gap <= 16.5:
        return ("Biweekly", 2.17)
    if 25.0 <= avg_gap <= 35.0:
        return ("Monthly", 1.0)
    if 80.0 <= avg_gap <= 100.0:
        return ("Quarterly", 1.0 / 3.0)
    if 350.0 <= avg_gap <= 380.0:
        return ("Annual", 1.0 / 12.0)
    return None


def detect_subscriptions(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Detect recurring expense charges from interval cadence and amount consistency."""
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for tx in transactions:
        if tx["tx_type"] != "expense":
            continue
        key = normalize_merchant(tx["description"])
        grouped[key].append(tx)

    subscriptions: list[dict[str, Any]] = []
    for merchant, items in grouped.items():
        if len(items) < 2:
            continue

        # Exclude core rent/groceries unless explicitly categorized as Subscriptions
        # so rent isn't confused with discretionary SaaS subscriptions, while still flagging utilities/memberships
        ordered = sorted(items, key=lambda x: x["tx_date"])
        dates = [datetime.strptime(x["tx_date"], "%Y-%m-%d").date() for x in ordered]
        amounts = [float(x["amount"]) for x in ordered]

        gaps = [(dates[i] - dates[i - 1]).days for i in range(1, len(dates))]
        positive_gaps = [g for g in gaps if g > 0]
        if not positive_gaps:
            continue

        avg_gap = sum(positive_gaps) / len(positive_gaps)
        cadence_info = _classify_cadence(avg_gap)
        if not cadence_info:
            continue

        mean_amt = sum(amounts) / len(amounts)
        if mean_amt <= 0:
            continue

        amt_cv = (statistics.pstdev(amounts) / mean_amt) if len(amounts) > 1 else 0.0
        gap_spread = max(positive_gaps) - min(positive_gaps)

        # Require consistent recurring price (<= 15% variation) and reasonably steady cadence
        if amt_cv > 0.15 or gap_spread > 10:
            continue

        cadence_label, monthly_multiplier = cadence_info
        latest = ordered[-1]
        if latest["category"] == "Housing & Rent":
            continue

        next_due = dates[-1] + timedelta(days=round(avg_gap))
        monthly_cost = round(mean_amt * monthly_multiplier, 2)
        annual_cost = round(monthly_cost * 12, 2)

        confidence = 95 if len(ordered) >= 3 and amt_cv < 0.03 else 82
        subscriptions.append(
            {
                "merchant": merchant.title(),
                "sample_description": latest["description"],
                "category": latest["category"],
                "cadence": cadence_label,
                "amount": round(mean_amt, 2),
                "monthly_cost": monthly_cost,
                "annual_cost": annual_cost,
                "occurrences": len(ordered),
                "last_charged": latest["tx_date"],
                "next_expected": next_due.isoformat(),
                "confidence": confidence,
            }
        )

    subscriptions.sort(key=lambda s: s["annual_cost"], reverse=True)
    return subscriptions


def build_analytics_summary(
    transactions: list[dict[str, Any]],
    budgets: list[dict[str, Any]],
    month_filter: str | None = None,
    reference_today: date | None = None,
) -> dict[str, Any]:
    """Compute cashflow totals, monthly series, category breakdown, budget health, and alerts."""
    available_months = sorted({tx["tx_date"][:7] for tx in transactions}, reverse=True)
    active_month = month_filter if month_filter in available_months else (
        available_months[0] if available_months else date.today().strftime("%Y-%m")
    )

    monthly_series_map: dict[str, dict[str, float]] = defaultdict(
        lambda: {"income": 0.0, "expense": 0.0}
    )
    for tx in transactions:
        m = tx["tx_date"][:7]
        monthly_series_map[m][tx["tx_type"]] += float(tx["amount"])

    monthly_trend = []
    for m in sorted(monthly_series_map.keys()):
        inc = round(monthly_series_map[m]["income"], 2)
        exp = round(monthly_series_map[m]["expense"], 2)
        monthly_trend.append(
            {
                "month": m,
                "income": inc,
                "expense": exp,
                "net": round(inc - exp, 2),
            }
        )

    month_txs = [tx for tx in transactions if tx["tx_date"].startswith(active_month)]
    total_income = round(
        sum(float(t["amount"]) for t in month_txs if t["tx_type"] == "income"), 2
    )
    total_expense = round(
        sum(float(t["amount"]) for t in month_txs if t["tx_type"] == "expense"), 2
    )
    net_cashflow = round(total_income - total_expense, 2)
    savings_rate = round((net_cashflow / total_income) * 100, 1) if total_income > 0 else 0.0

    category_totals: dict[str, float] = defaultdict(float)
    merchant_totals: dict[str, float] = defaultdict(float)
    for tx in month_txs:
        if tx["tx_type"] == "expense":
            category_totals[tx["category"]] += float(tx["amount"])
            merchant_totals[normalize_merchant(tx["description"]).title()] += float(tx["amount"])

    category_breakdown = [
        {
            "category": cat,
            "spent": round(val, 2),
            "share": round((val / total_expense) * 100, 1) if total_expense > 0 else 0.0,
        }
        for cat, val in sorted(category_totals.items(), key=lambda kv: kv[1], reverse=True)
    ]

    top_merchants = [
        {"merchant": m, "spent": round(val, 2)}
        for m, val in sorted(merchant_totals.items(), key=lambda kv: kv[1], reverse=True)[:6]
    ]

    # Budget health + month-end projection
    ref_day = reference_today or date.today()
    yr, mo = map(int, active_month.split("-"))
    if mo == 12:
        days_in_month = 31
    else:
        days_in_month = (date(yr, mo + 1, 1) - date(yr, mo, 1)).days

    if ref_day.year == yr and ref_day.month == mo:
        elapsed_days = max(1, ref_day.day)
    elif (yr, mo) < (ref_day.year, ref_day.month):
        elapsed_days = days_in_month
    else:
        elapsed_days = 1

    budget_health = []
    alerts = []
    budget_map = {b["category"]: float(b["monthly_limit"]) for b in budgets}
    for cat, limit_val in sorted(budget_map.items()):
        spent = round(category_totals.get(cat, 0.0), 2)
        pct = round((spent / limit_val) * 100, 1) if limit_val > 0 else 0.0
        projected = round((spent / elapsed_days) * days_in_month, 2) if elapsed_days > 0 else spent
        status = "ok"
        if pct >= 100:
            status = "exceeded"
            alerts.append(
                {
                    "severity": "critical",
                    "title": f"{cat} budget exceeded",
                    "detail": f"Spent ${spent:,.2f} of ${limit_val:,.2f} limit ({pct}%).",
                }
            )
        elif pct >= 80 or projected > limit_val * 1.05:
            status = "warning"
            alerts.append(
                {
                    "severity": "warning",
                    "title": f"{cat} pacing high",
                    "detail": f"At current pace, projected to reach ${projected:,.2f} vs ${limit_val:,.2f} budget.",
                }
            )
        budget_health.append(
            {
                "category": cat,
                "monthly_limit": round(limit_val, 2),
                "spent": spent,
                "remaining": round(limit_val - spent, 2),
                "utilization_pct": pct,
                "projected_month_end": projected,
                "status": status,
            }
        )

    # Anomaly detection: flag individual expenses > 2.2x median expense in same category across all history
    cat_history: dict[str, list[float]] = defaultdict(list)
    for tx in transactions:
        if tx["tx_type"] == "expense":
            cat_history[tx["category"]].append(float(tx["amount"]))

    anomalies = []
    for tx in month_txs:
        if tx["tx_type"] != "expense" or tx["category"] == "Housing & Rent":
            continue
        hist = cat_history.get(tx["category"], [])
        if len(hist) >= 3:
            med = statistics.median(hist)
            if med > 0 and float(tx["amount"]) > max(med * 2.2, med + 45):
                anomalies.append(
                    {
                        "id": tx["id"],
                        "tx_date": tx["tx_date"],
                        "description": tx["description"],
                        "category": tx["category"],
                        "amount": round(float(tx["amount"]), 2),
                        "baseline_median": round(med, 2),
                    }
                )

    subscriptions = detect_subscriptions(transactions)
    monthly_sub_burn = round(sum(s["monthly_cost"] for s in subscriptions), 2)
    annual_sub_burn = round(sum(s["annual_cost"] for s in subscriptions), 2)

    return {
        "active_month": active_month,
        "available_months": available_months,
        "kpis": {
            "total_income": total_income,
            "total_expense": total_expense,
            "net_cashflow": net_cashflow,
            "savings_rate": savings_rate,
            "monthly_sub_burn": monthly_sub_burn,
            "annual_sub_burn": annual_sub_burn,
            "tx_count": len(month_txs),
        },
        "monthly_trend": monthly_trend,
        "category_breakdown": category_breakdown,
        "top_merchants": top_merchants,
        "budget_health": budget_health,
        "alerts": alerts,
        "anomalies": anomalies,
        "subscriptions": subscriptions,
    }

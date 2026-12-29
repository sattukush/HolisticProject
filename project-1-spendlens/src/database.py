"""SQLite database layer and realistic sample dataset seeder for SpendLens."""

from __future__ import annotations

from contextlib import contextmanager
import sqlite3
from pathlib import Path
from typing import Any, Iterator

from .intelligence import categorize_transaction
from .validators import compute_tx_hash

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "spendlens.db"


@contextmanager
def get_connection(db_path: str | Path = DEFAULT_DB_PATH) -> Iterator[sqlite3.Connection]:
    """Open and reliably close a SQLite connection with row dictionary access."""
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
    """Create tables if needed and optionally seed realistic sample financial data."""
    with get_connection(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tx_date TEXT NOT NULL,
                description TEXT NOT NULL,
                tx_type TEXT NOT NULL CHECK(tx_type IN ('income', 'expense')),
                amount REAL NOT NULL CHECK(amount > 0),
                category TEXT NOT NULL,
                notes TEXT DEFAULT '',
                tx_hash TEXT UNIQUE,
                created_at TEXT DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(tx_date);
            CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category);

            CREATE TABLE IF NOT EXISTS budgets (
                category TEXT PRIMARY KEY,
                monthly_limit REAL NOT NULL CHECK(monthly_limit > 0),
                updated_at TEXT DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS category_rules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                keyword TEXT NOT NULL UNIQUE,
                category TEXT NOT NULL,
                created_at TEXT DEFAULT (datetime('now'))
            );
            """
        )
        if seed_if_empty:
            count = conn.execute("SELECT COUNT(*) AS cnt FROM transactions").fetchone()["cnt"]
            if count == 0:
                seed_sample_data(conn)


def seed_sample_data(conn: sqlite3.Connection) -> None:
    """Populate 4 months of realistic transactions, budgets, and merchant rules."""
    conn.execute("DELETE FROM transactions;")
    conn.execute("DELETE FROM budgets;")
    conn.execute("DELETE FROM category_rules;")

    default_rules = [
        ("FIGMA", "Subscriptions"),
        ("NOTION", "Subscriptions"),
        ("EQUINOX", "Health & Fitness"),
        ("BLUE BOTTLE", "Dining & Coffee"),
    ]
    conn.executemany(
        "INSERT OR IGNORE INTO category_rules (keyword, category) VALUES (?, ?)",
        default_rules,
    )

    default_budgets = [
        ("Housing & Rent", 1850.00),
        ("Groceries", 520.00),
        ("Dining & Coffee", 260.00),
        ("Subscriptions", 130.00),
        ("Utilities & Internet", 210.00),
        ("Transportation", 180.00),
        ("Health & Fitness", 160.00),
        ("Shopping", 250.00),
    ]
    conn.executemany(
        "INSERT OR REPLACE INTO budgets (category, monthly_limit) VALUES (?, ?)",
        default_budgets,
    )

    sample_rows: list[tuple[str, str, str, float, str]] = [
        # September 2026
        ("2026-09-01", "ACME CORP DIRECT DEPOSIT PAYROLL", "income", 4850.00, "Bi-monthly salary"),
        ("2026-09-01", "PARKVIEW APARTMENTS RENT", "expense", 1850.00, "Monthly lease"),
        ("2026-09-03", "NETFLIX.COM STREAMING", "expense", 22.99, "4K plan"),
        ("2026-09-04", "TRADER JOE'S #114", "expense", 118.40, "Weekly groceries"),
        ("2026-09-06", "SPOTIFY USA PREMIUM", "expense", 11.99, "Music plan"),
        ("2026-09-08", "CON EDISON ELECTRIC BILL", "expense", 94.20, "Monthly electric"),
        ("2026-09-09", "BLUE BOTTLE COFFEE", "expense", 8.75, "Morning espresso"),
        ("2026-09-10", "GITHUB COPILOT PRO", "expense", 10.00, "Dev subscription"),
        ("2026-09-12", "EQUINOX FITNESS CLUB", "expense", 145.00, "Gym membership"),
        ("2026-09-14", "COMCAST XFINITY INTERNET", "expense", 79.99, "Fiber internet"),
        ("2026-09-15", "ACME CORP DIRECT DEPOSIT PAYROLL", "income", 2400.00, "Mid-month bonus"),
        ("2026-09-16", "WHOLE FOODS MARKET", "expense", 142.30, "Groceries"),
        ("2026-09-18", "FIGMA PROFESSIONAL PLAN", "expense", 15.00, "Design SaaS"),
        ("2026-09-20", "UBER TRIP DOWNTOWN", "expense", 28.50, "Client meetup"),
        ("2026-09-22", "NOTION LABS INC", "expense", 10.00, "Workspace Pro"),
        ("2026-09-25", "CHIPOTLE MEXICAN GRILL", "expense", 17.85, "Lunch"),
        ("2026-09-27", "TARGET STORE #042", "expense", 84.10, "Household supplies"),
        # October 2026
        ("2026-10-01", "ACME CORP DIRECT DEPOSIT PAYROLL", "income", 4850.00, "Monthly salary"),
        ("2026-10-01", "PARKVIEW APARTMENTS RENT", "expense", 1850.00, "Monthly lease"),
        ("2026-10-03", "NETFLIX.COM STREAMING", "expense", 22.99, "4K plan"),
        ("2026-10-05", "TRADER JOE'S #114", "expense", 124.80, "Weekly groceries"),
        ("2026-10-06", "SPOTIFY USA PREMIUM", "expense", 11.99, "Music plan"),
        ("2026-10-08", "CON EDISON ELECTRIC BILL", "expense", 88.40, "Monthly electric"),
        ("2026-10-10", "GITHUB COPILOT PRO", "expense", 10.00, "Dev subscription"),
        ("2026-10-12", "EQUINOX FITNESS CLUB", "expense", 145.00, "Gym membership"),
        ("2026-10-13", "STARBUCKS #2091", "expense", 12.40, "Coffee & pastry"),
        ("2026-10-14", "COMCAST XFINITY INTERNET", "expense", 79.99, "Fiber internet"),
        ("2026-10-17", "WHOLE FOODS MARKET", "expense", 156.20, "Groceries"),
        ("2026-10-18", "FIGMA PROFESSIONAL PLAN", "expense", 15.00, "Design SaaS"),
        ("2026-10-20", "FREELANCE UI CONSULTING", "income", 950.00, "Side project"),
        ("2026-10-22", "NOTION LABS INC", "expense", 10.00, "Workspace Pro"),
        ("2026-10-24", "DOORDASH*THAI KITCHEN", "expense", 46.90, "Dinner delivery"),
        ("2026-10-26", "AMAZON.COM*MKTPLACE", "expense", 119.50, "Desk lamp & cables"),
        ("2026-10-28", "SHELL OIL #8832", "expense", 54.00, "Fuel"),
        # November 2026
        ("2026-11-01", "ACME CORP DIRECT DEPOSIT PAYROLL", "income", 4850.00, "Monthly salary"),
        ("2026-11-01", "PARKVIEW APARTMENTS RENT", "expense", 1850.00, "Monthly lease"),
        ("2026-11-03", "NETFLIX.COM STREAMING", "expense", 22.99, "4K plan"),
        ("2026-11-04", "TRADER JOE'S #114", "expense", 132.15, "Groceries"),
        ("2026-11-06", "SPOTIFY USA PREMIUM", "expense", 11.99, "Music plan"),
        ("2026-11-08", "CON EDISON ELECTRIC BILL", "expense", 105.60, "Heating increase"),
        ("2026-11-10", "GITHUB COPILOT PRO", "expense", 10.00, "Dev subscription"),
        ("2026-11-12", "EQUINOX FITNESS CLUB", "expense", 145.00, "Gym membership"),
        ("2026-11-14", "COMCAST XFINITY INTERNET", "expense", 79.99, "Fiber internet"),
        ("2026-11-16", "COSTCO WHOLESALE", "expense", 214.00, "Bulk household & food"),
        ("2026-11-18", "FIGMA PROFESSIONAL PLAN", "expense", 15.00, "Design SaaS"),
        ("2026-11-21", "UBER EATS*SUSHI BAR", "expense", 62.30, "Weekend dinner"),
        ("2026-11-22", "NOTION LABS INC", "expense", 10.00, "Workspace Pro"),
        ("2026-11-25", "DELTA AIR LINES", "expense", 348.00, "Thanksgiving flight"),
        ("2026-11-28", "BLUE BOTTLE COFFEE", "expense", 14.50, "Coffee beans"),
        # December 2026 (Current Month)
        ("2026-12-01", "ACME CORP DIRECT DEPOSIT PAYROLL", "income", 4850.00, "Monthly salary"),
        ("2026-12-01", "PARKVIEW APARTMENTS RENT", "expense", 1850.00, "Monthly lease"),
        ("2026-12-03", "NETFLIX.COM STREAMING", "expense", 22.99, "4K plan"),
        ("2026-12-04", "TRADER JOE'S #114", "expense", 129.60, "Weekly groceries"),
        ("2026-12-06", "SPOTIFY USA PREMIUM", "expense", 11.99, "Music plan"),
        ("2026-12-08", "CON EDISON ELECTRIC BILL", "expense", 118.90, "Winter electric"),
        ("2026-12-10", "GITHUB COPILOT PRO", "expense", 10.00, "Dev subscription"),
        ("2026-12-11", "ADOBE CREATIVE CLOUD", "expense", 59.99, "New subscription"),
        ("2026-12-12", "EQUINOX FITNESS CLUB", "expense", 145.00, "Gym membership"),
        ("2026-12-14", "COMCAST XFINITY INTERNET", "expense", 79.99, "Fiber internet"),
        ("2026-12-15", "FREELANCE DESIGN AUDIT", "income", 1200.00, "Client invoice"),
        ("2026-12-16", "WHOLE FOODS MARKET", "expense", 168.40, "Holiday groceries"),
        ("2026-12-18", "FIGMA PROFESSIONAL PLAN", "expense", 15.00, "Design SaaS"),
        ("2026-12-19", "APPLE STORE ONLINE", "expense", 389.00, "Holiday electronics gift"),
        ("2026-12-20", "DOORDASH*STEAKHOUSE", "expense", 112.50, "Celebration dinner"),
        ("2026-12-22", "NOTION LABS INC", "expense", 10.00, "Workspace Pro"),
        ("2026-12-23", "BLUE BOTTLE COFFEE", "expense", 18.25, "Coffee & pastries"),
        ("2026-12-24", "UBER TRIP AIRPORT", "expense", 64.20, "Holiday ride"),
        ("2026-12-26", "SWEETGREEN SALADS", "expense", 21.40, "Lunch"),
        ("2026-12-27", "TRADER JOE'S #114", "expense", 98.75, "Groceries"),
    ]

    rules = [{"keyword": k, "category": c} for k, c in default_rules]
    for tx_date, desc, tx_type, amount, notes in sample_rows:
        cat = categorize_transaction(desc, tx_type, rules)
        tx_hash = compute_tx_hash(tx_date, desc, amount, tx_type)
        conn.execute(
            """
            INSERT OR IGNORE INTO transactions
                (tx_date, description, tx_type, amount, category, notes, tx_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (tx_date, desc, tx_type, amount, cat, notes, tx_hash),
        )
    conn.commit()


def fetch_all_transactions(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Return all transactions ordered newest first."""
    rows = conn.execute(
        """
        SELECT id, tx_date, description, tx_type, amount, category, notes, created_at
        FROM transactions
        ORDER BY tx_date DESC, id DESC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_budgets(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Return all configured category budgets."""
    rows = conn.execute(
        "SELECT category, monthly_limit, updated_at FROM budgets ORDER BY category"
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_rules(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Return all user-defined merchant categorization rules."""
    rows = conn.execute(
        "SELECT id, keyword, category, created_at FROM category_rules ORDER BY id DESC"
    ).fetchall()
    return [dict(r) for r in rows]

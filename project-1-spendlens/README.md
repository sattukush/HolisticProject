# SpendLens — Personal Cashflow & Subscription Intelligence Engine

## Problem Statement
Most personal finance spreadsheets and basic expense trackers only record static rows without surfacing hidden recurring subscription drain, pacing risk before the month ends, or unusual spending spikes.

## Real-World Use Case
Individuals and freelancers import monthly bank CSV exports into SpendLens to automatically categorize merchants, uncover silent recurring SaaS/membership subscriptions, forecast month-end category overruns, and simulate how cancelling specific subscriptions or trimming discretionary categories impacts 12-month and 5-year savings.

## Key Features
- **CSV Bank Statement Importer**: Validates CSV columns (`date`, `description`, `amount`, optional `type`), supports signed amounts, and prevents duplicate re-imports via deterministic SHA-256 transaction fingerprinting.
- **Rule-Based Auto-Categorization**: Built-in merchant heuristics plus user-defined keyword rules stored in SQLite that immediately reclassify historical transactions.
- **Recurring Subscription Detector**: Analyzes transaction cadence regularity (weekly, biweekly, monthly, quarterly, annual) and price variance to detect subscriptions and compute annualized burn.
- **Budget Guardrails & Spend Anomaly Alerts**: Tracks monthly category utilization, projects month-end spend pace, and flags outlier expenses above 2.2x historical category median.
- **Interactive What-If Savings Simulator**: Toggle detected subscriptions and adjust dining/shopping trim sliders to project monthly, 12-month, and 5-year compounded savings.
- **Full Ledger Management & CSV Export**: Search, filter by month/category/type, add/edit/delete transactions, toggle Dark/Light theme, and export filtered statements as CSV.

## Tech Stack
- **Backend**: Python 3.14, Flask 3.1
- **Database**: SQLite3 (`spendlens.db`)
- **Frontend**: Jinja2 HTML5, CSS3 (Dark/Light design tokens), Vanilla ES6 JavaScript, Custom SVG Charts
- **Testing**: `unittest` / `pytest`

## Folder Structure
```text
project-1-spendlens/
├── app.py
├── requirements.txt
├── README.md
├── sample_data/
│   └── sample_bank_statement.csv
├── src/
│   ├── __init__.py
│   ├── database.py
│   ├── intelligence.py
│   └── validators.py
├── static/
│   ├── css/styles.css
│   └── js/app.js
├── templates/
│   └── index.html
└── tests/
    └── test_spendlens.py
```

## Run Locally in VS Code
1. Open the `project-1-spendlens` folder in VS Code.
2. Open the integrated terminal (`Ctrl + ~`) and create a virtual environment:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
3. Run the automated test suite:
   ```powershell
   python -m pytest -v
   ```
4. Start the application:
   ```powershell
   python app.py
   ```
5. Open `http://127.0.0.1:5001` in your browser. Pre-seeded 4-month sample data loads automatically, and you can test CSV import with `sample_data/sample_bank_statement.csv`.

## Future Improvements
- Multi-currency normalization with live FX conversion rates.
- OAuth bank feed sync via Plaid / Open Banking APIs.
- PDF bank statement parser and tax-deductible expense tagging.

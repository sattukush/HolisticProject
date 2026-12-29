# VS Code Local Execution Guide

## Recommended Extensions
- **Python** (`ms-python.python`)
- **ESLint / TypeScript** (built-in VS Code JS/TS support)
- **SQLite Viewer** (optional, to inspect `.db` files)

## Running Each Project Independently
1. **SpendLens:** Open integrated terminal in `project-1-spendlens`, activate `.venv`, run `python app.py`, visit `http://127.0.0.1:5001`.
2. **CareSync:** Use Split Terminal in VS Code — Terminal 1 in `project-2-caresync/server` (`npm start`), Terminal 2 in `project-2-caresync/client` (`npm run dev`), visit `http://localhost:5173`.
3. **AegisNet:** Use Split Terminal in VS Code — Terminal 1 in `project-3-aegisnet/backend` (`uvicorn app.main:app --port 5003`), Terminal 2 in `project-3-aegisnet/frontend` (`npm run dev`), visit `http://localhost:5174`.

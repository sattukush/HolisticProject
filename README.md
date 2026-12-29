# Holistic Portfolio Projects

Three complete, full-stack, industry-level portfolio applications spanning **Finance & Data Analytics**, **Healthcare Full-Stack Engineering**, and **Cybersecurity & ML Threat Triage**.

## Projects Overview

| # | Project | Domain | Tech Stack | Folder |
|---|---|---|---|---|
| 1 | **SpendLens** | Finance & Data Analytics | Python, Flask, SQLite3, Vanilla JS, Custom SVG Charts | [`project-1-spendlens`](./project-1-spendlens) |
| 2 | **CareSync** | Healthcare & Full-Stack Web | Node.js, Express, `node:sqlite`, React 19, Vite, RBAC JWT | [`project-2-caresync`](./project-2-caresync) |
| 3 | **AegisNet** | Cybersecurity, ML & Automation | Python, FastAPI, NumPy, SQLite3, SSE, React 19, TypeScript | [`project-3-aegisnet`](./project-3-aegisnet) |

---

## Quick Start in VS Code

### 1. SpendLens (`project-1-spendlens`)
```powershell
cd project-1-spendlens
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m pytest -v
python app.py
# Open http://127.0.0.1:5001
```

### 2. CareSync (`project-2-caresync`)
```powershell
# Terminal 1 (Backend)
cd project-2-caresync\server
npm install
npm test
npm start

# Terminal 2 (Frontend)
cd project-2-caresync\client
npm install
npm run dev
# Open http://localhost:5173
```

### 3. AegisNet (`project-3-aegisnet`)
```powershell
# Terminal 1 (Backend)
cd project-3-aegisnet\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m pytest -v
python -m uvicorn app.main:app --host 127.0.0.1 --port 5003

# Terminal 2 (Frontend)
cd project-3-aegisnet\frontend
npm install
npm run dev
# Open http://localhost:5174
```

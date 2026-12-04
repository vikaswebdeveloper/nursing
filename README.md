# Nursing

Watches your live sites, finds the cause when one breaks, fixes it, ships the fix, and emails you.
Built from `NURSING_PROJECT_PROMPT.md` (behaviour, API, data) and `NURSING_DESIGN_PROMPT.md` (the frontend, word for word).

## Run it (Windows, PowerShell)

```powershell
# 1. Settings (.env and backend\.env with random secrets; fill in GROQ_API_KEY / ANTHROPIC_API_KEY in .env)
cd backend
python -m venv .venv ; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m app.cli init-env

# 2. Database (PostgreSQL 17 in Docker, port 5434) and schema
cd .. ; docker compose up -d db
cd backend ; alembic upgrade head
python -m app.cli create-admin you@example.com --name "Your Name"

# 3. Backend (http://localhost:8000, docs at /api/docs) - no AI key means demo mode
uvicorn app.main:app --reload --port 8000

# 4. Frontend (http://localhost:5173, proxies /api to the backend)
cd ..\frontend ; npm install ; npm run dev
```

Everything in Docker instead: `docker compose up -d --build` (site on http://localhost:8080; the sandbox
for "Run tests" is off in Docker, use the local backend for that).

Tests: `cd backend ; python -m pytest -q` (uses the `<db>_test` database).
Load the data from Appendix A of the prompt: `python -m app.cli load-data ..\NURSING_PROJECT_PROMPT.md`, then `set-password` per account.

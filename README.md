# Nursing

Watches your live sites, finds the cause when one breaks, fixes it, ships the fix, and emails you.

## Run it (Windows, PowerShell)

```powershell
# 1. Backend setup
cd backend
python -m venv .venv ; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# 2. Settings: put your keys in .env (GROQ_API_KEY, SMTP_*, GITHUB_TOKEN) and the database in backend\.env:
#    DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST/DB?sslmode=require        (Neon: use the direct, non-pooled host)
#    TEST_DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST/DB_test?sslmode=require
#    JWT_SECRET=<at least 32 random characters>
alembic upgrade head
python -m app.cli create-admin you@example.com --name "Your Name"

# 3. Backend (http://localhost:8000, docs at /api/docs). No AI key means demo mode.
uvicorn app.main:app --reload --port 8000

# 4. Frontend (http://localhost:5173, proxies /api to the backend)
cd ..\frontend ; npm install ; npm run dev
```

Tests: `cd backend ; python -m pytest -q` (wipes the `TEST_DATABASE_URL` database, never point it at real data).
"Run tests" on findings uses Docker for its sandbox; without Docker that button simply reports it is unavailable.

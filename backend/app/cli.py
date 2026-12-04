"""Command line: init-env, create-admin, set-password, unlock, export-data, load-data."""
import argparse
import getpass
import json
import re
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select, text

from . import security
from .config import BACKEND_DIR, ROOT_DIR

DATA_START, DATA_END = "<!-- BUGHUNTER-DATA:START -->", "<!-- BUGHUNTER-DATA:END -->"
HEAD_REVISION = "d4f9c7e30b61"
TABLE_ORDER = ["github_settings", "users", "repositories", "repo_suggestions", "scans", "findings", "fix_versions",
               "fix_reviews", "submissions", "test_runs", "maintenance_targets", "maintenance_events", "ai_usage",
               "activity_events"]
SECRETS = {"users": ["password_hash"], "github_settings": ["token_encrypted", "token_hint"],
           "maintenance_targets": ["ingest_token"]}


def cmd_init_env(args) -> None:
    """Create the root .env (with a random database password) and backend/.env (JWT secret and database URLs)."""
    root_env, back_env = ROOT_DIR / ".env", BACKEND_DIR / ".env"
    if back_env.exists() and not args.force:
        print("backend/.env already exists; use --force to replace it.")
        return
    pw, secret, port = secrets.token_hex(16), secrets.token_urlsafe(48), 5434
    user = db = "nursing"
    if not root_env.exists() or args.force:
        root_env.write_text(f"""POSTGRES_USER={user}
POSTGRES_PASSWORD={pw}
POSTGRES_DB={db}
POSTGRES_PORT={port}
GROQ_API_KEY=
GROQ_KEY_BUG_HUNTER=
GROQ_KEY_SECURITY_AUDITOR=
GROQ_KEY_VERIFIER=
GROQ_KEY_FIXER=
GROQ_KEY_TESTER=
GROQ_KEY_PR_WRITER=
GROQ_KEY_TRIAGE=
ANTHROPIC_API_KEY=
LLM_PROVIDER=
GROQ_MODEL=openai/gpt-oss-120b
GROQ_MODELS=openai/gpt-oss-120b
CLAUDE_MODEL=claude-opus-5-5
GITHUB_TOKEN=
JWT_SECRET={secret}
# Email alerts (leave SMTP_HOST empty to turn them off)
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=
SMTP_FROM_NAME=Nursing
""", encoding="utf-8")
    else:
        m = re.search(r"POSTGRES_PASSWORD=(\S+)", root_env.read_text(encoding="utf-8"))
        pw = m.group(1) if m else pw
    back_env.write_text(f"""JWT_SECRET={secret}
DATABASE_URL=postgresql+psycopg://{user}:{pw}@127.0.0.1:{port}/{db}
TEST_DATABASE_URL=postgresql+psycopg://{user}:{pw}@127.0.0.1:{port}/{db}_test
""", encoding="utf-8")
    print("Wrote .env and backend/.env. Next: docker compose up -d db, then alembic upgrade head.")


def _db():
    from .database import SessionLocal

    return SessionLocal()


def cmd_create_admin(args) -> None:
    from .models import Role, User

    password = args.password or getpass.getpass("Password: ")
    problem = security.check_password_rules(password)
    if problem:
        sys.exit(problem)
    with _db() as db:
        if db.scalar(select(User).where(User.role == Role.admin.value)):
            sys.exit("An admin already exists. There is exactly one admin.")
        db.add(User(email=args.email.strip().lower(), full_name=args.name, password_hash=security.hash_password(password),
                    role=Role.admin.value))
        db.commit()
    print("Admin created.")


def cmd_set_password(args) -> None:
    from .models import User

    password = args.password or getpass.getpass("New password: ")
    problem = security.check_password_rules(password)
    if problem:
        sys.exit(problem)
    with _db() as db:
        u = db.scalar(select(User).where(User.email == args.email.strip().lower()))
        if not u:
            sys.exit("No such user.")
        u.password_hash = security.hash_password(password)
        u.session_version += 1
        u.failed_logins, u.locked_until = 0, None
        db.commit()
    print("Password set.")


def cmd_unlock(args) -> None:
    from .models import User

    with _db() as db:
        u = db.scalar(select(User).where(User.email == args.email.strip().lower()))
        if not u:
            sys.exit("No such user.")
        u.failed_logins, u.locked_until = 0, None
        db.commit()
    print("Unlocked.")


def _jsonable(v):
    return v.isoformat() if isinstance(v, datetime) else v


def build_export() -> dict:
    from .database import Base

    tables = {}
    with _db() as db:
        for name in TABLE_ORDER:
            t = Base.metadata.tables[name]
            rows = []
            for row in db.execute(select(t).order_by(t.c.id)).mappings():
                d = {k: _jsonable(v) for k, v in row.items()}
                for s in SECRETS.get(name, []):
                    d[s] = None if s != "token_hint" else ""
                rows.append(d)
            tables[name] = rows
    return {"format": 1, "schema_version": HEAD_REVISION, "exported_at": datetime.now(timezone.utc).isoformat(),
            "secrets_removed": [f"{t}.{c}" for t, cs in SECRETS.items() for c in cs], "tables": tables}


def cmd_export_data(args) -> None:
    block = f"{DATA_START}\n```json\n{json.dumps(build_export(), indent=1, ensure_ascii=False)}\n```\n{DATA_END}"
    if not args.into:
        print(block)
        return
    p = Path(args.into)
    text_ = p.read_text(encoding="utf-8")
    if DATA_START in text_:
        text_ = re.sub(re.escape(DATA_START) + r".*?" + re.escape(DATA_END), lambda m: block, text_, flags=re.S)
    else:
        text_ += "\n" + block + "\n"
    p.write_text(text_, encoding="utf-8")
    print(f"Data written into {p}.")


def load_data(payload: dict, db) -> dict[str, int]:
    from sqlalchemy import DateTime, inspect

    from .database import Base

    if payload.get("format") != 1:
        raise ValueError("Unknown data format.")
    if payload.get("schema_version") != HEAD_REVISION:
        raise ValueError(f"The data is for schema {payload.get('schema_version')}, this code is {HEAD_REVISION}.")
    counts = {}
    for name in TABLE_ORDER:
        t = Base.metadata.tables[name]
        rows = payload["tables"].get(name, [])
        for raw in rows:
            row = {}
            for col in t.columns:
                if col.name not in raw:
                    continue
                v = raw[col.name]
                if v is None and not col.nullable:
                    continue  # let the default apply
                if v is not None and isinstance(col.type, DateTime):
                    v = datetime.fromisoformat(v)
                row[col.name] = v
            if name == "users" and "password_hash" not in row:
                row["password_hash"] = security.hash_password(secrets.token_urlsafe(24))  # unusable until set-password
            if name == "maintenance_targets" and not row.get("ingest_token"):
                from .maintenance import new_token

                row["ingest_token"] = new_token()
            db.execute(t.insert().values(**row))
        counts[name] = len(rows)
        if rows:
            db.execute(text(f"SELECT setval(pg_get_serial_sequence('{name}', 'id'), (SELECT MAX(id) FROM {name}))"))
    db.commit()
    return counts


def cmd_load_data(args) -> None:
    body = Path(args.file).read_text(encoding="utf-8")
    m = re.search(re.escape(DATA_START) + r"\s*```json\s*(.*?)```\s*" + re.escape(DATA_END), body, re.S)
    payload = json.loads(m.group(1) if m else body)
    with _db() as db:
        counts = load_data(payload, db)
    print("Loaded:", ", ".join(f"{k}={v}" for k, v in counts.items()))
    print("Passwords are not included: run  python -m app.cli set-password <email>  for each account.")


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("init-env"); a.add_argument("--force", action="store_true"); a.set_defaults(fn=cmd_init_env)
    a = sub.add_parser("create-admin"); a.add_argument("email"); a.add_argument("--name", default="Admin")
    a.add_argument("--password"); a.set_defaults(fn=cmd_create_admin)
    a = sub.add_parser("set-password"); a.add_argument("email"); a.add_argument("--password"); a.set_defaults(fn=cmd_set_password)
    a = sub.add_parser("unlock"); a.add_argument("email"); a.set_defaults(fn=cmd_unlock)
    a = sub.add_parser("export-data"); a.add_argument("--into"); a.set_defaults(fn=cmd_export_data)
    a = sub.add_parser("load-data"); a.add_argument("file"); a.set_defaults(fn=cmd_load_data)
    args = p.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()

"""Tests run against the PostgreSQL test database (never the real one), in demo mode, with GitHub, Docker,
SMTP and health checks faked and background jobs run inline."""
import os

os.environ.setdefault("DEMO_MODE", "true")

from app.config import settings  # noqa: E402

assert settings.test_database_url, "TEST_DATABASE_URL is not set (run: python -m app.cli init-env)"
settings.database_url = settings.test_database_url
settings.demo_mode = True
settings.sandbox_enabled = False
settings.smtp_host = ""

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import jobs, maintenance, security  # noqa: E402
from app.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Repository, Role, User  # noqa: E402

jobs.INLINE = True


@pytest.fixture(scope="session", autouse=True)
def _schema():
    cfg = Config(str(os.path.join(os.path.dirname(__file__), "..", "alembic.ini")))
    cfg.set_main_option("script_location", str(os.path.join(os.path.dirname(__file__), "..", "alembic")))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture(autouse=True)
def _clean():
    with engine.begin() as c:
        c.execute(text("TRUNCATE users, repositories, github_settings, ai_usage, activity_events RESTART IDENTITY CASCADE"))
    yield


class FakeGitHub:
    """An offline GitHub: every request is answered here unless a test installs its own."""
    calls: list = []


@pytest.fixture(autouse=True)
def _offline(monkeypatch):
    from app import github_client

    def fake(self, method, path, **kw):
        FakeGitHub.calls.append((method, path))
        raise github_client.GitHubError("offline in tests", 503)

    monkeypatch.setattr(github_client.GitHub, "request", fake)
    monkeypatch.setattr(github_client.GitHub, "json", lambda self, m, p, **kw: fake(self, m, p, **kw))
    monkeypatch.setattr(maintenance, "probe", lambda url: (True, "HTTP 200"))
    FakeGitHub.calls = []


def make_user(email: str, role: str = "user", password: str = "correct-horse-1", name: str | None = None) -> User:
    with SessionLocal() as db:
        u = User(email=email, full_name=name or email.split("@")[0], role=role, password_hash=security.hash_password(password))
        db.add(u)
        db.commit()
        return u


@pytest.fixture
def client():
    return TestClient(app)


def login(client: TestClient, email: str, password: str = "correct-horse-1") -> dict:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def admin(client):
    make_user("admin@example.com", Role.admin.value, name="Ada Admin")
    return login(client, "admin@example.com")


@pytest.fixture
def user(client):
    make_user("user@example.com", name="Una User")
    return login(client, "user@example.com")


@pytest.fixture
def repo(client, admin):
    r = client.post("/repos", json={"url": "https://github.com/acme/shop"}, headers=admin)
    assert r.status_code == 201, r.text
    return r.json()

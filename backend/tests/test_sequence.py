from sqlalchemy import func, select

from app import maintenance
from app.database import SessionLocal
from app.models import MaintenanceTarget, Scan
from tests.test_core import _site


def _busy_scan(repository_id: int, status: str = "running") -> None:
    with SessionLocal() as db:
        db.add(Scan(repository_id=repository_id, auto=True, status=status))
        db.commit()


def test_a_second_scan_is_refused_while_one_runs_on_the_repository(client, admin):
    t = _site(client, admin)
    _busy_scan(t["repository_id"])
    r = client.post(f"/repos/{t['repository_id']}/scans", headers=admin)
    assert r.status_code == 409, r.text


def test_an_incident_does_not_start_a_second_scan_on_a_busy_repository(client, admin, monkeypatch):
    t = _site(client, admin)
    _busy_scan(t["repository_id"], "queued")
    monkeypatch.setattr(maintenance, "probe", lambda url: (False, "HTTP 500"))
    for _ in range(3):
        client.post(f"/maintenance/{t['id']}/check", headers=admin)
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Scan)) == 1
        assert db.get(MaintenanceTarget, t["id"]).status == "down"


def test_an_auto_scan_is_completed_only_after_its_follow_up(client, admin, monkeypatch):
    t = _site(client, admin)
    monkeypatch.setattr(maintenance, "probe", lambda url: (False, "HTTP 500"))
    client.post(f"/maintenance/{t['id']}/check", headers=admin)
    client.post(f"/maintenance/{t['id']}/check", headers=admin)
    with SessionLocal() as db:
        s = db.scalar(select(Scan))
        assert s.status == "completed" and s.finished_at is not None
        assert "Auto step 1" in s.log or "Auto: working on" in s.log

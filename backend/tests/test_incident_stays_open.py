from sqlalchemy import select

from app import maintenance
from app.database import SessionLocal
from app.models import MaintenanceTarget
from tests.test_core import _site


def test_a_passing_check_does_not_close_an_incident_that_the_site_reported(client, admin, monkeypatch):
    t = _site(client, admin)
    monkeypatch.setattr(maintenance, "probe", lambda url: (True, "HTTP 200"))
    with SessionLocal() as db:
        tt = db.get(MaintenanceTarget, t["id"])
        for _ in range(2):
            maintenance.ingest_log(db, tt, "error", "Cannot read properties of null (reading 'addEventListener')", "", "/")
        assert tt.status == "fixing"
    d = client.post(f"/maintenance/{t['id']}/check", headers=admin).json()
    assert d["status"] == "fixing", [e["kind"] for e in d["events"]]
    assert "recovered" not in [e["kind"] for e in d["events"]]

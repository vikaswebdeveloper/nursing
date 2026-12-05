from tests.test_core import _site


def test_change_details_updates_everything_and_keeps_history(client, admin):
    t = _site(client, admin)
    r = client.patch(f"/maintenance/{t['id']}", headers=admin, json={
        "name": "Portfolio", "url": "https://me.example.com", "interval_minutes": 10,
        "repo_url": "https://github.com/acme/portfolio", "repo_branch": "test-branch", "notify_email": "me@example.com"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["name"] == "Portfolio" and d["url"] == "https://me.example.com" and d["interval_minutes"] == 10
    assert d["repo_url"] == "https://github.com/acme/portfolio" and d["repo_branch"] == "test-branch"
    assert d["notify_email"] == "me@example.com" and d["status"] == "pending"
    assert d["id"] == t["id"]
    # empty branch = default branch; clearing the email works
    r = client.patch(f"/maintenance/{t['id']}", headers=admin, json={"repo_branch": "", "clear_notify_email": True})
    assert r.json()["repo_branch"] is None and r.json()["notify_email"] is None
    # bad input is refused
    for bad in ({"name": "  "}, {"url": "ftp://x"}, {"repo_url": "http://127.0.0.1/a/b"}, {"repo_branch": "a b"}):
        assert client.patch(f"/maintenance/{t['id']}", headers=admin, json=bad).status_code == 400, bad


def test_only_admins_can_change_details(client, admin, user):
    t = _site(client, admin)
    assert client.patch(f"/maintenance/{t['id']}", headers=user, json={"name": "x"}).status_code == 403

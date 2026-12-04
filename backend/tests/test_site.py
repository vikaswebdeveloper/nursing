"""The backend serves the built website and answers the API under /api (one address)."""
from app import main


def test_site_and_api_share_one_address(client, tmp_path, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "a.js").write_text("x")
    monkeypatch.setattr(main, "DIST", tmp_path)
    page = client.get("/users", headers={"Accept": "text/html"})  # a page reload, not an API call
    assert page.status_code == 200 and "app" in page.text and "script-src 'self'" in page.headers["content-security-policy"]
    assert client.get("/assets/a.js").headers["cache-control"].startswith("public, immutable")
    assert client.get("/api/auth/me").status_code == 401  # reaches the API (login required)
    assert client.get("/users", headers={"Accept": "application/json"}).status_code == 401
    assert client.get("/health").json()["status"] == "ok"
    assert client.get("/../../etc/passwd", headers={"Accept": "text/html"}).status_code in (200, 404)

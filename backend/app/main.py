import logging
import os
from pathlib import Path
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import select

from . import live, sandbox, scheduler
from .config import BACKEND_DIR, settings
from .database import SessionLocal
from .models import FixReview, Scan, ScanStatus, Submission, TestRun, TestRunStatus
from .routers import admin, auth, findings, repos, reviews, submissions, users
from .routers import live as live_router
from .routers import maintenance as maintenance_router

log = logging.getLogger("nursing")
INTERRUPTED = "Interrupted: the server restarted during this scan."


def _recover_interrupted() -> None:
    """Scans and test runs left running are failed; Publisher jobs left running are stopped."""
    with SessionLocal() as db:
        for s in db.scalars(select(Scan).where(Scan.status.in_([ScanStatus.queued.value, ScanStatus.running.value]))):
            s.status, s.error, s.finished_at = ScanStatus.failed.value, INTERRUPTED, datetime.now(timezone.utc)
        for t in db.scalars(select(TestRun).where(TestRun.status.in_([TestRunStatus.queued.value, TestRunStatus.running.value]))):
            t.status, t.summary, t.finished_at = TestRunStatus.error.value, "Interrupted: the server restarted.", datetime.now(timezone.utc)
        for r in db.scalars(select(FixReview).where(FixReview.agent_status != "")):
            r.agent_status, r.agent_error = "", "Interrupted: the server restarted. Click the button again."
        for s in db.scalars(select(Submission).where(Submission.agent_status != "")):
            s.agent_status, s.agent_error = "", "Interrupted: the server restarted. Click the button again."
        db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.require_secret()
    try:
        _recover_interrupted()
    except Exception:
        log.warning("could not clean up interrupted work", exc_info=True)
    sandbox.remove_leftovers()
    live.start_listener()
    scheduler.start()
    yield
    scheduler.stop()
    live.stop_listener()


app = FastAPI(title="Nursing", lifespan=lifespan, docs_url="/api/docs", openapi_url="/openapi.json")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                   allow_headers=["Authorization", "Content-Type", "X-Ingest-Token"])


DIST = Path(os.environ.get("FRONTEND_DIST") or BACKEND_DIR.parent / "frontend" / "dist")
SITE_CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; "
            "frame-ancestors 'none'")
NOT_PAGES = ("/health", "/openapi.json", "/api/")


def _site_response(request) -> FileResponse | None:
    """The built website (when frontend/dist exists): its files, or index.html for a page opened in the browser."""
    if not (DIST / "index.html").is_file() or request.method not in ("GET", "HEAD"):
        return None
    path = request.url.path
    if path.startswith("/api/"):
        return None
    f = (DIST / path.lstrip("/")).resolve()
    immutable = False
    if f.is_file() and DIST.resolve() in f.parents:
        immutable = path.startswith("/assets/")
    elif "text/html" in request.headers.get("accept", "") and not path.startswith(NOT_PAGES):
        f = DIST / "index.html"
    else:
        return None
    resp = FileResponse(f)
    resp.headers["Content-Security-Policy"] = SITE_CSP
    resp.headers["Cache-Control"] = "public, immutable, max-age=31536000" if immutable else "no-cache"
    resp.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
    return resp


@app.middleware("http")
async def security_headers(request, call_next):
    site = _site_response(request)
    if site is not None:
        site.headers["X-Content-Type-Options"] = "nosniff"
        site.headers["X-Frame-Options"] = "DENY"
        site.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return site
    # One address for site and API: the website calls /api/..., the routes live at the root (like the dev proxy).
    path = request.scope["path"]
    if (DIST / "index.html").is_file() and path.startswith("/api/") and not path.startswith("/api/docs"):
        request.scope["path"] = path[4:]
        request.scope["raw_path"] = request.scope["path"].encode()
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    if not request.url.path.startswith("/api/docs"):
        resp.headers["Content-Security-Policy"] = "default-src 'none'"
    resp.headers.setdefault("Cache-Control", "no-store")
    return resp


for r in (auth.router, users.router, repos.router, findings.router, reviews.router, submissions.router,
          maintenance_router.router, admin.router, live_router.router):
    app.include_router(r)


@app.get("/health")
def health():
    """Public. Never names the AI engine."""
    return {"status": "ok", "demo_mode": settings.is_demo, "sandbox": settings.sandbox_enabled and sandbox.available()}

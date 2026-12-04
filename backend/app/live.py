"""Live updates: commit hooks -> PostgreSQL NOTIFY -> one LISTEN thread per process -> browsers (SSE).

Events carry topic names only; pages refetch through the normal, permission-checked endpoints.
"""
import asyncio
import json
import logging
import threading
import time

from sqlalchemy import event, text
from sqlalchemy.orm import Session

CHANNEL = "bughunter_events"
MERGE_SECONDS = 0.3
MAX_PAYLOAD = 7000

log = logging.getLogger(__name__)


def topics_for(obj) -> set[str]:
    """Which topics a changed row belongs to (looked up by class name, so models.py needs no import here)."""
    name = type(obj).__name__
    g = lambda a: getattr(obj, a, None)  # noqa: E731
    t: set[str] = set()
    if name == "Repository":
        t |= {"repos", "scans"}
    elif name == "RepoSuggestion":
        t |= {"suggestions", "notifications"}
    elif name == "Scan":
        t |= {"scans", f"scan:{g('id')}", "maintenance"}
    elif name == "Finding":
        t |= {f"finding:{g('id')}", f"scan:{g('scan_id')}"}
    elif name in ("FixVersion", "TestRun"):
        t |= {f"finding:{g('finding_id')}"}
    elif name == "FixReview":
        t |= {"reviews", "notifications", f"review:{g('id')}", f"finding:{g('finding_id')}"}
    elif name == "Submission":
        t |= {"submissions", "notifications", f"finding:{g('finding_id')}"}
    elif name == "MaintenanceTarget":
        t |= {"maintenance", f"maintenance:{g('id')}"}
    elif name == "MaintenanceEvent":
        t |= {"maintenance", f"maintenance:{g('target_id')}"}
    elif name == "AIUsage":
        t.add("usage")
    elif name == "GitHubSettings":
        t.add("github")
    elif name == "ActivityEvent":
        t.add("activity")
    elif name == "User":
        t.add("users")
    return t


_PENDING = "live_topics"


@event.listens_for(Session, "after_flush")
def _collect(session: Session, _ctx) -> None:
    topics = session.info.setdefault(_PENDING, set())
    for obj in list(session.new) + list(session.dirty) + list(session.deleted):
        topics |= topics_for(obj)


@event.listens_for(Session, "after_commit")
def _announce(session: Session) -> None:
    topics = session.info.pop(_PENDING, None)
    if not topics:
        return
    payload = json.dumps(sorted(topics))
    if len(payload) > MAX_PAYLOAD:
        payload = json.dumps(["*"])
    try:
        from .database import engine

        with engine.connect() as conn:
            conn.execute(text("SELECT pg_notify(:c, :p)"), {"c": CHANNEL, "p": payload})
            conn.commit()
    except Exception:  # announcing must never break the change itself
        log.warning("could not send live update", exc_info=True)


@event.listens_for(Session, "after_rollback")
def _forget(session: Session) -> None:
    session.info.pop(_PENDING, None)


@event.listens_for(Session, "after_soft_rollback")
def _forget_soft(session: Session, _prev) -> None:
    session.info.pop(_PENDING, None)


# ---- broadcasting to this process's open streams ----
_subscribers: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = set()
_lock = threading.Lock()
_listener: threading.Thread | None = None
_stop = threading.Event()


def subscribe(loop: asyncio.AbstractEventLoop) -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue()
    with _lock:
        _subscribers.add((loop, q))
    return q


def unsubscribe(q: asyncio.Queue) -> None:
    with _lock:
        for item in list(_subscribers):
            if item[1] is q:
                _subscribers.discard(item)


def _deliver(topics: list[str]) -> None:
    with _lock:
        subs = list(_subscribers)
    for loop, q in subs:
        try:
            loop.call_soon_threadsafe(q.put_nowait, topics)
        except RuntimeError:
            pass


def _listen_loop() -> None:
    import psycopg

    from .database import engine

    url = engine.url.render_as_string(hide_password=False).replace("+psycopg", "")
    while not _stop.is_set():
        try:
            with psycopg.connect(url, autocommit=True) as conn:
                conn.execute(f"LISTEN {CHANNEL}")
                buf: set[str] = set()
                first = 0.0
                while not _stop.is_set():
                    got = False
                    for n in conn.notifies(timeout=MERGE_SECONDS, stop_after=1):
                        got = True
                        try:
                            buf |= set(json.loads(n.payload))
                        except ValueError:
                            buf.add("*")
                        if not first:
                            first = time.monotonic()
                    if buf and (not got or time.monotonic() - first >= MERGE_SECONDS):
                        _deliver(sorted(buf))
                        buf, first = set(), 0.0
        except Exception:
            if _stop.is_set():
                break
            log.warning("live listener lost its connection; retrying", exc_info=True)
            time.sleep(2)


def start_listener() -> None:
    global _listener
    if _listener and _listener.is_alive():
        return
    _stop.clear()
    _listener = threading.Thread(target=_listen_loop, name="live-listener", daemon=True)
    _listener.start()


def stop_listener() -> None:
    _stop.set()
    _deliver(["*bye"])

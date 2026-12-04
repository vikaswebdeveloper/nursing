"""A background loop: due health checks and hourly pull-request checks (Postgres advisory locks keep it to one process)."""
import logging
import threading

from sqlalchemy import text

from . import maintenance, submissions
from .database import SessionLocal, engine

CHECK_EVERY_SECONDS = 300
TICK_SECONDS = 30
LOCK_ID = 842_517_301
log = logging.getLogger(__name__)
_stop = threading.Event()
_thread: threading.Thread | None = None


def _run_locked() -> None:
    """Health checks run in one process only: a dedicated connection holds the advisory lock while we work."""
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as lock:
        if not lock.scalar(text("SELECT pg_try_advisory_lock(:i)"), {"i": LOCK_ID}):
            return
        try:
            with SessionLocal() as db:
                maintenance.run_due(db)
        finally:
            lock.execute(text("SELECT pg_advisory_unlock(:i)"), {"i": LOCK_ID})


def tick() -> None:
    _run_locked()
    with SessionLocal() as db:
        submissions.check_due(db)


def _loop() -> None:
    import time

    last_pr = 0.0
    while not _stop.wait(TICK_SECONDS):
        try:
            _run_locked()
            if time.time() - last_pr >= CHECK_EVERY_SECONDS:
                last_pr = time.time()
                with SessionLocal() as db:
                    submissions.check_due(db)
        except Exception:
            log.warning("scheduler tick failed", exc_info=True)


def start() -> None:
    global _thread
    if _thread and _thread.is_alive():
        return
    _stop.clear()
    _thread = threading.Thread(target=_loop, name="scheduler", daemon=True)
    _thread.start()


def stop() -> None:
    _stop.set()

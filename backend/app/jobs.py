"""Background jobs: a thread pool (max 3 agent jobs, 1 sandbox run at a time). Each job runs in a copy of the
caller's context so AI usage is counted for the right person."""
import contextvars
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from . import fixes, github_settings, sandbox, sending
from .agents import pipeline
from .database import SessionLocal
from .models import Finding, FixReview, ReviewStatus, Role, Scan, ScanStatus, TestRun, TestRunStatus

log = logging.getLogger(__name__)
MAX_CONCURRENT_JOBS = 3
INLINE = False  # tests run jobs inline
_pool = ThreadPoolExecutor(max_workers=MAX_CONCURRENT_JOBS, thread_name_prefix="job")
_sandbox_lock = threading.Semaphore(1)


def _submit(fn, *args) -> None:
    ctx = contextvars.copy_context()

    def run():
        try:
            ctx.run(fn, *args)
        except Exception:
            log.warning("background job %s failed", getattr(fn, "__name__", fn), exc_info=True)

    if INLINE:
        run()
    else:
        _pool.submit(run)


def start_scan(scan_id: int, auto: bool = False, resume: bool = False) -> None:
    _submit(_scan_job, scan_id, auto, resume)


def _scan_job(scan_id: int, auto: bool, resume: bool) -> None:
    try:
        pipeline.run_scan(scan_id, resume=resume, defer_complete=auto)
    except Exception:
        with SessionLocal() as db:
            scan = db.get(Scan, scan_id)
            retry = not resume and pipeline.has_checkpoint(scan)
        if not retry:
            return
        pipeline.Logger(scan_id)("Retrying once from the checkpoint...")
        try:
            pipeline.run_scan(scan_id, resume=True, defer_complete=auto)
        except Exception:
            return
    if auto:
        try:
            _auto_followup(scan_id)
        finally:
            pipeline.complete(scan_id)  # only now is the whole job (analysis, fix, tests, pull request) finished


def start_fix(finding_id: int, feedback: str | None = None, base_version: int | None = None) -> None:
    _submit(fixes.generate_fix, finding_id, feedback, base_version)


def start_add_test(finding_id: int, version: int) -> None:
    _submit(fixes.add_test, finding_id, version)


def start_test_run(run_id: int) -> None:
    def job():
        with _sandbox_lock:
            sandbox.run_tests(run_id)
    _submit(job)


def start_publisher(fn, *args) -> None:
    _submit(fn, *args)


def new_test_run(finding_id: int, version_id: int | None, user_id: int | None) -> int:
    with SessionLocal() as db:
        run = TestRun(finding_id=finding_id, fix_version_id=version_id, requested_by_id=user_id,
                      status=TestRunStatus.queued.value, step="Queued")
        db.add(run)
        db.commit()
        return run.id


# ---- Auto mode: the whole chain after a scan, no further clicks ----
def _auto_followup(scan_id: int) -> None:
    logf = pipeline.Logger(scan_id)
    with SessionLocal() as db:
        scan = db.get(Scan, scan_id)
        if scan.status != ScanStatus.running.value:
            return
        ids = [f.id for f in scan.findings if not f.dismissed_at]
        admin_run = scan.requested_by is not None and scan.requested_by.role == Role.admin.value
        admin_id = scan.requested_by_id
        has_token = bool(github_settings.token(db))
    logf(f"Auto: working on {len(ids)} finding(s).")
    can_send = admin_run and has_token
    can_test = sandbox.available()
    for fid in ids:
        try:
            logf(f"Auto step 1: writing the fix for finding #{fid}...")
            fixes.generate_fix(fid)
            with SessionLocal() as db:
                f = db.get(Finding, fid)
                if not f.fix_versions or not (f.fix_diff or "").strip():
                    logf(f"Auto: no fix produced for finding #{fid}.")
                    continue
                n = f.fix_versions[-1].number
            logf(f"Auto step 2: writing the regression tests for finding #{fid}...")
            fixes.add_test(fid, n)
            with SessionLocal() as db:
                f = db.get(Finding, fid)
                v = f.fix_versions[-1]
                vid = v.id
            test_status, test_summary = "", ""
            if can_test and not scan.demo:
                logf(f"Auto step 3: running the tests in the sandbox for finding #{fid}...")
                run_id = new_test_run(fid, vid, admin_id)
                with _sandbox_lock:
                    sandbox.run_tests(run_id)
                with SessionLocal() as db:
                    run = db.get(TestRun, run_id)
                    test_status, test_summary = run.status, run.summary
                if test_status == TestRunStatus.failed.value:
                    logf(f"Auto: the fix for #{fid} breaks the sandbox tests, left for a human.")
                    continue
            logf(f"Auto: fix and tests ready for finding #{fid}.")
            if can_send and not scan.demo:
                logf(f"Auto step 4: pushing the fix and opening the pull request for finding #{fid}...")
                _auto_send(fid, vid, admin_id, test_summary, logf)
        except Exception as e:  # one finding failing must not stop the rest
            log.warning("auto follow-up for finding %s failed", fid, exc_info=True)
            logf(f"Auto: finding #{fid} failed ({e}).")


def _auto_send(finding_id: int, version_id: int, admin_id: int | None, sandbox_summary: str, logf) -> None:
    with SessionLocal() as db:
        r = FixReview(finding_id=finding_id, fix_version_id=version_id, submitted_by_id=admin_id,
                      status=ReviewStatus.approved.value, reviewed_by_id=admin_id, reviewed_at=datetime.now(timezone.utc),
                      queued_at=datetime.now(timezone.utc), steps_done=[1], admin_seen=True,
                      testing_notes="Prepared automatically. Sandbox: " + (sandbox_summary or "not run."))
        db.add(r)
        db.commit()
        rid = r.id
    sending.prepare_branch(rid)
    with SessionLocal() as db:
        r = db.get(FixReview, rid)
        if not r.head_sha:
            logf(f"Auto: could not push a branch ({r.agent_error}). Left in To send.")
            return
        r.tested_at = datetime.now(timezone.utc)
        db.commit()
    sending.write_pr_text(rid)
    try:
        sub = sending.open_pr(rid, admin_id)
        logf(f"Auto: opened {sub.pr_url}")
    except Exception as e:
        logf(f"Auto: could not open the pull request ({e}). Left in To send.")

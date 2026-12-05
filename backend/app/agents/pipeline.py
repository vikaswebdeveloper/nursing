"""The scan flow. The orchestrator is plain code, not an AI: clone, plan, scanners, hunters, dedupe, verify, save."""
import logging
import re
import shutil
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .. import known_findings, usage
from ..config import settings
from ..database import SessionLocal
from ..models import Finding, Scan, ScanStatus
from ..severity import rank
from . import demo, hunters, scanners, verifier
from .types import CandidateFinding
from .workspace import Workspace, WorkspaceError, clone_repo

log = logging.getLogger(__name__)


class Logger:
    """Appends '[HH:MM:SS] text' (UTC) lines to the scan's log, committing so the page updates live."""

    def __init__(self, scan_id: int):
        self.scan_id = scan_id

    def __call__(self, msg: str) -> None:
        with SessionLocal() as db:
            scan = db.get(Scan, self.scan_id)
            if scan:
                scan.log = (scan.log or "") + f"[{datetime.now(timezone.utc):%H:%M:%S}] {msg}\n"
                db.commit()


def dedupe(cands: list[CandidateFinding]) -> list[CandidateFinding]:
    seen: dict[tuple, CandidateFinding] = {}
    for c in cands:
        key = (c.file_path, c.line, c.kind)
        other = next((v for k, v in seen.items() if k[0] == c.file_path and k[2] == c.kind and
                      (k[1] == c.line or (k[1] and c.line and abs(k[1] - c.line) <= 3) or
                       re.sub(r"\W", "", v.title.lower()) == re.sub(r"\W", "", c.title.lower()))), None)
        if other:
            if rank(c.severity) < rank(other.severity):
                other.severity = c.severity
            continue
        seen[key] = c
    return list(seen.values())


def _scan_target(scan: Scan) -> tuple[str, str | None, str | None]:
    return scan.repository.url, scan.repository.branch, scan.focus


def _save(db: Session, scan: Scan, cands: list[CandidateFinding]) -> None:
    for c in sorted(cands, key=lambda c: rank(c.severity)):
        db.add(Finding(scan_id=scan.id, kind=c.kind, severity=c.severity, title=c.title, file_path=c.file_path or "",
                       line=c.line, description=c.description, evidence=c.evidence, verifier_notes=c.verifier_notes))
    db.flush()
    db.refresh(scan)
    known_findings.link_repeats(db, scan)


def complete(scan_id: int) -> None:
    """Mark a scan finished (used when its follow-up work ran after the analysis)."""
    with SessionLocal() as db:
        scan = db.get(Scan, scan_id)
        if scan and scan.status == ScanStatus.running.value:
            scan.status, scan.finished_at = ScanStatus.completed.value, datetime.now(timezone.utc)
            db.commit()


def run_scan(scan_id: int, resume: bool = False, defer_complete: bool = False) -> None:
    """Run a whole scan. Resumes from the scan's checkpoint after a failure. With defer_complete the scan stays
    'running' after the analysis, so the work that follows (fix, tests, pull request) is part of the same scan."""
    logf = Logger(scan_id)
    ws: Workspace | None = None
    with SessionLocal() as db:
        scan = db.get(Scan, scan_id)
        if not scan:
            return
        usage.act_as(scan.requested_by_id)
        usage.note(scan_id=scan_id)
        scan.status = ScanStatus.running.value
        scan.error = scan.warning = None
        scan.demo = settings.is_demo
        db.commit()
        url, branch, focus = _scan_target(scan)
        checkpoint = scan.checkpoint if resume else None
        demo_mode = scan.demo
    try:
        if demo_mode:
            logf("Demo mode: no AI is called. These are clearly labelled sample findings.")
            with SessionLocal() as db:
                scan = db.get(Scan, scan_id)
                _save(db, scan, list(demo.DEMO_FINDINGS))
                scan.checkpoint = None
                if not defer_complete:
                    scan.status, scan.finished_at = ScanStatus.completed.value, datetime.now(timezone.utc)
                db.commit()
            logf(f"Done: {len(demo.DEMO_FINDINGS)} sample findings.")
            return

        logf("Cloning the repository...")
        ws = Workspace(clone_repo(url, branch))
        priority = ws.plan()
        if not ws.code_files():
            raise WorkspaceError("The repository has no code files, so there is nothing to scan or fix")
        logf(f"Planned {len(priority)} files, riskiest first.")
        incomplete = False
        if checkpoint and checkpoint.get("candidates") is not None:
            logf("Resuming from the checkpoint: skipping the scanners and hunters.")
            candidates = [CandidateFinding.from_dict(d) for d in checkpoint["candidates"]]
            confirmed = [CandidateFinding.from_dict(d) for d in checkpoint.get("confirmed", [])]
            upto = checkpoint.get("verified_upto", 0)
        else:
            if focus:  # an incident scan: the site is failing now, so read only the code on the failing path
                logf("Incident scan: looking for the bug that caused the error, not auditing the whole repository.")
                found, leads, roles = [], [], ("bug",)
            else:
                found, leads = scanners.scan(ws.root, logf)
                roles = ("bug", "security")
            for role in roles:
                logf("Reading the code on the failing path..." if focus else f"{hunters.ROLES[role][0]} is reading the code...")
                res, inc = hunters.hunt(role, ws, priority, leads, focus, logf)
                found += res
                incomplete = incomplete or inc
            if focus and incomplete and not found:
                raise WorkspaceError("The analysis could not run, so the cause of the error was not found. "
                                     "Check the Groq keys and usage limit (see the log above), then use Check now.")
            candidates = dedupe(found)
            confirmed, upto = [], 0
            _checkpoint(scan_id, candidates, confirmed, upto)
            logf(f"{len(candidates)} candidate(s) after removing duplicates.")
        for i in range(upto, len(candidates), verifier.BATCH):
            batch = candidates[i:i + verifier.BATCH]
            confirmed += verifier.verify_batch(ws, batch, logf)
            _checkpoint(scan_id, candidates, confirmed, i + len(batch))
        with SessionLocal() as db:
            scan = db.get(Scan, scan_id)
            _save(db, scan, confirmed)
            scan.checkpoint = None
            if not defer_complete:
                scan.status, scan.finished_at = ScanStatus.completed.value, datetime.now(timezone.utc)
            scan.error = None
            scan.warning = ("Analysis incomplete: an AI agent could not finish, so this scan may have missed problems."
                            if incomplete else None)
            db.commit()
        logf(f"Done: {len(confirmed)} verified finding(s).")
    except Exception as e:
        log.warning("scan %s failed", scan_id, exc_info=True)
        with SessionLocal() as db:
            scan = db.get(Scan, scan_id)
            scan.status, scan.error, scan.finished_at = ScanStatus.failed.value, str(e)[:2000], datetime.now(timezone.utc)
            db.commit()
        logf(f"Failed: {e}")
        raise
    finally:
        if ws:
            ws.cleanup()


def _checkpoint(scan_id: int, candidates, confirmed, upto: int) -> None:
    with SessionLocal() as db:
        scan = db.get(Scan, scan_id)
        scan.checkpoint = {"candidates": [c.to_dict() for c in candidates],
                           "confirmed": [c.to_dict() for c in confirmed], "verified_upto": upto}
        db.commit()


def has_checkpoint(scan: Scan) -> bool:
    return bool(scan.checkpoint and scan.checkpoint.get("candidates") is not None)

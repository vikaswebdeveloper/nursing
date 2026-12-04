"""Fix generation, regression tests and revisions (the work behind the Fix / Add test / Revise buttons)."""
import logging

from sqlalchemy.orm import Session

from . import usage
from .agents import demo, fixer, tester
from .agents.pipeline import Logger
from .agents.workspace import Workspace, clone_repo
from .config import settings
from .database import SessionLocal
from .models import Finding, FixVersion

log = logging.getLogger(__name__)


def next_number(f: Finding) -> int:
    return max((v.number for v in f.fix_versions), default=0) + 1


def save_version(db: Session, f: Finding, explanation: str, diff: str, feedback: str | None = None,
                 stages: list | None = None) -> FixVersion:
    v = FixVersion(finding_id=f.id, number=next_number(f), explanation=explanation, diff=diff, feedback=feedback,
                   test_stages=stages or [])
    db.add(v)
    f.fix_explanation, f.fix_diff = explanation, diff
    db.flush()
    return v


def _workspace(f: Finding) -> Workspace:
    repo = f.scan.repository
    if not repo:
        raise RuntimeError("This finding's repository no longer exists.")
    return Workspace(clone_repo(repo.url, repo.branch))


def generate_fix(finding_id: int, feedback: str | None = None, base_version: int | None = None) -> int | None:
    """Write a new fix version. Returns its id. `feedback` makes it a revision of the previous (or given) version."""
    with SessionLocal() as db:
        f = db.get(Finding, finding_id)
        usage.note(finding_id=finding_id, scan_id=f.scan_id)
        f.fix_running = True
        db.commit()
    ws = None
    try:
        with SessionLocal() as db:
            f = db.get(Finding, finding_id)
            if settings.is_demo or f.scan.demo:
                expl, diff = demo.fix_for(f.file_path)
            else:
                ws = _workspace(f)
                prev = next((v for v in reversed(f.fix_versions) if base_version in (None, v.number)), None)
                expl, diff = fixer.write_fix(ws, f, Logger(f.scan_id), feedback, prev.diff if prev else None)
                if not diff.strip():
                    expl = (expl or "The Fixer made no changes.") + "\n\n(No code change was produced.)"
            v = save_version(db, f, expl, diff, feedback)
            f.fix_running = False
            db.commit()
            return v.id
    except Exception as e:
        log.warning("fix for finding %s failed", finding_id, exc_info=True)
        with SessionLocal() as db:
            f = db.get(Finding, finding_id)
            f.fix_running = False
            f.fix_explanation = f"The fix could not be written: {e}"
            db.commit()
        return None
    finally:
        if ws:
            ws.cleanup()


def add_test(finding_id: int, version_number: int) -> int | None:
    """Write step-wise regression tests on top of a fix version; saved as the next version."""
    with SessionLocal() as db:
        f = db.get(Finding, finding_id)
        usage.note(finding_id=finding_id, scan_id=f.scan_id)
        f.fix_running = True
        db.commit()
    ws = None
    try:
        with SessionLocal() as db:
            f = db.get(Finding, finding_id)
            base = next(v for v in f.fix_versions if v.number == version_number)
            if settings.is_demo or f.scan.demo:
                diff = base.diff.rstrip("\n") + "\n" + demo.DEMO_TEST
                expl = base.explanation + "\n\n**Tests added (demo):**\n" + "\n".join(
                    f"{i}. {s['stage']} (`{s['test']}`)" for i, s in enumerate(demo.DEMO_STAGES, 1))
                stages = list(demo.DEMO_STAGES)
            else:
                ws = _workspace(f)
                stages, summary, run, diff = tester.write_tests(ws, f, base.diff, Logger(f.scan_id))
                expl = base.explanation + "\n\n**Regression tests:**\n" + "\n".join(
                    f"{i}. {s['stage']} (`{s['test']}` in `{s['file']}`)" for i, s in enumerate(stages, 1))
                if summary:
                    expl += f"\n\n{summary}"
                if run:
                    expl += f"\n\nRun: `{run}`"
            v = save_version(db, f, expl, diff, None, stages)
            f.fix_running = False
            db.commit()
            return v.id
    except Exception as e:
        log.warning("tests for finding %s failed", finding_id, exc_info=True)
        with SessionLocal() as db:
            f = db.get(Finding, finding_id)
            f.fix_running = False
            db.commit()
        return None
    finally:
        if ws:
            ws.cleanup()

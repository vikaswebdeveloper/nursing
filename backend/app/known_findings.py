"""'Seen in an earlier scan': match a finding with an earlier one of the same repository (everyone's scans count)."""
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Finding, Scan
from .repo_url import normalise

LINE_WINDOW = 10
TITLE_SIMILARITY = 0.5
_WORD = re.compile(r"[a-z0-9_]+")
_STOP = {"the", "a", "an", "in", "of", "to", "is", "on", "for", "and", "or", "with", "when", "not", "demo"}


def _words(t: str) -> set[str]:
    return {w for w in _WORD.findall((t or "").lower()) if w not in _STOP}


def _similar(a: str, b: str) -> bool:
    wa, wb = _words(a), _words(b)
    if not wa or not wb:
        return False
    return len(wa & wb) / min(len(wa), len(wb)) >= TITLE_SIMILARITY


def find_earlier(db: Session, scan: Scan, f: Finding) -> Finding | None:
    """The first time this problem was found in this repository, or None."""
    if scan.repository is None:
        return None
    want = normalise(scan.repository.url)
    q = (select(Finding).join(Scan, Finding.scan_id == Scan.id)
         .where(Scan.id != scan.id, Finding.file_path == f.file_path, Finding.kind == f.kind)
         .order_by(Finding.id))
    for cand in db.scalars(q):
        s = cand.scan
        if s.repository is None or normalise(s.repository.url) != want:
            continue
        near = f.line is not None and cand.line is not None and abs(f.line - cand.line) <= LINE_WINDOW
        if near or _similar(f.title, cand.title):
            return db.get(Finding, cand.previous_finding_id) if cand.previous_finding_id else cand
    return None


def link_repeats(db: Session, scan: Scan) -> None:
    for f in scan.findings:
        earlier = find_earlier(db, scan, f)
        if earlier:
            f.previous_finding_id = earlier.id
            if earlier.dismissed_at:
                f.dismissed_at = earlier.dismissed_at
                f.dismissed_reason = earlier.dismissed_reason

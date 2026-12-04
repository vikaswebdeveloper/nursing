"""The Verifier rejects false positives and corrects severities (structured JSON output)."""
from . import llm, prompts
from .types import CandidateFinding
from .workspace import Workspace

BATCH = 5
SCHEMA = {"type": "object", "properties": {"verdicts": {"type": "array", "items": {"type": "object", "properties": {
    "index": {"type": "integer"}, "is_real": {"type": "boolean"},
    "severity": {"type": "string", "enum": ["critical", "high", "medium", "low", "info"]},
    "notes": {"type": "string"}}, "required": ["index", "is_real", "severity", "notes"]}}}, "required": ["verdicts"]}


def _snippet(ws: Workspace, c: CandidateFinding) -> str:
    try:
        lines = ws.read(c.file_path).splitlines()
    except Exception:
        return "(file not readable)"
    mid = (c.line or 1) - 1
    a, b = max(0, mid - 25), min(len(lines), mid + 25)
    return "\n".join(f"{i + 1}: {lines[i]}" for i in range(a, b))


def verify_batch(ws: Workspace, batch: list[CandidateFinding], log) -> list[CandidateFinding]:
    text = []
    for i, c in enumerate(batch):
        text.append(f"### Candidate {i}\nTitle: {c.title}\nSeverity: {c.severity}\nFile: {c.file_path}:{c.line}\n"
                    f"Claim: {c.description}\nEvidence: {c.evidence}\nCode:\n{_snippet(ws, c)}")
    res = llm.structured("Verifier", prompts.VERIFIER, "\n\n".join(text), SCHEMA, log)
    verdicts = {v["index"]: v for v in res.get("verdicts", []) if isinstance(v, dict) and "index" in v}
    kept = []
    for i, c in enumerate(batch):
        v = verdicts.get(i)
        if v and not v.get("is_real", False):
            continue
        if v:
            c.severity = v.get("severity") or c.severity
            c.verifier_notes = v.get("notes", "")
        kept.append(c)
    return kept

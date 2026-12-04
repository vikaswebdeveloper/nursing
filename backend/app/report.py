"""The finding report (JSON + Markdown)."""
from .models import Finding
from .routers.serializers import pr_status_for
from .visibility import Redactor


def build(f: Finding, admin: bool, version: int | None = None) -> dict:
    red = Redactor(admin, [f.scan.repository.url] if f.scan.repository else [])
    v = next((x for x in f.fix_versions if x.number == version), None) if version else (f.fix_versions[-1] if f.fix_versions else None)
    done = [t for t in f.test_runs if t.finished_at]
    t = done[-1] if done else None
    repo = f.scan.repository
    sub = f.submissions[-1] if f.submissions and admin else None
    return {
        "finding_id": f.id, "title": red.text(f.title), "severity": f.severity, "kind": f.kind,
        "repo_url": repo.url if admin and repo else None,
        "target": (repo.name if admin and repo else f"Repository #{repo.id}" if repo else "Repository"),
        "location": f"{f.file_path}:{f.line}" if f.line else f.file_path, "found_at": f.created_at,
        "scan_id": f.scan_id, "description": red.text(f.description), "evidence": f.evidence,
        "verification": red.text(f.verifier_notes) or "", "fix_version": v.number if v else None,
        "fix_explanation": red.text(v.explanation) if v else None, "fix_diff": v.diff if v else None,
        "test_result": {"status": t.status, "summary": t.summary, "finished_at": t.finished_at} if t else None,
        "pr_url": sub.pr_url if sub else None, "pr_status": pr_status_for(f) if admin else None,
    }


def markdown(r: dict) -> str:
    lines = [f"# {r['title']}", "", "| | |", "|---|---|", f"| Severity | {r['severity']} |", f"| Type | {r['kind']} |",
             f"| Repository | {r['target']} |", f"| Location | `{r['location']}` |", f"| Found | {r['found_at']:%Y-%m-%d} |"]
    if r["pr_url"]:
        lines.append(f"| Pull request | {r['pr_url']} ({r['pr_status']}) |")
    lines += ["", "## Description", "", r["description"] or "", "", "## Evidence", "", "```", r["evidence"] or "", "```",
              "", "## Verification", "", r["verification"] or "Not verified."]
    if r["fix_diff"]:
        lines += ["", f"## Suggested fix (version {r['fix_version']})", "", r["fix_explanation"] or "", "", "```diff",
                  r["fix_diff"].rstrip(), "```"]
    if r["test_result"]:
        t = r["test_result"]
        lines += ["", "## Test results", "", f"**{t['status']}**: {t['summary']}"]
    lines += ["", "---", "*This report was prepared with AI assistance. Please review it before acting on it.*", ""]
    return "\n".join(lines)

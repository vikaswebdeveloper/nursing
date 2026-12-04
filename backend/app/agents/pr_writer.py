"""The PR Writer: one structured AI call writing the pull request title and body in plain English."""
from ..models import Finding
from . import llm
from ._pr_writer_prompt import MAX_DIFF_CHARS, MAX_TITLE, SYSTEM

SCHEMA = {"type": "object", "properties": {"title": {"type": "string"}, "body": {"type": "string"}},
          "required": ["title", "body"]}


def template(f: Finding, notes: str) -> tuple[str, str]:
    title = f"Fix: {f.title}"[:MAX_TITLE]
    body = (f"This PR fixes a problem in `{f.file_path}`.\n\n## What was wrong\n{f.description}\n\n"
            f"## What I changed\n- {(f.fix_explanation or 'See the diff.').splitlines()[0] if f.fix_explanation else 'See the diff.'}\n\n"
            f"## How I tested it\n{notes or '- I have not added testing notes yet.'}")
    return title, body


def write(f: Finding, diff: str, notes: str, issue: int | None = None) -> tuple[str, str]:
    from ..config import settings

    if settings.is_demo:
        title, body = template(f, notes)
    else:
        try:
            user = (f"Problem: {f.title}\nKind: {f.kind}\nFile: {f.file_path}\nWhat was wrong: {f.description}\n"
                    f"Fix explanation: {f.fix_explanation}\n\nDiff:\n{diff[:MAX_DIFF_CHARS]}\n\n"
                    f"The contributor's testing notes (the ONLY source for 'How I tested it'):\n{notes}")
            res = llm.structured("PR Writer", SYSTEM, user, SCHEMA)
            title, body = res["title"].strip()[:MAX_TITLE], res["body"].strip()
        except Exception:
            title, body = template(f, notes)
    if issue:
        body += f"\n\nFixes #{issue}"
    return title, body

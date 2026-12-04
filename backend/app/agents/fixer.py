"""The Fixer writes the smallest correct fix with an in-memory propose_edit tool (files on disk never change)."""
from ..models import Finding
from . import llm, prompts
from .hunters import read_tools
from .workspace import Workspace


def _tools(ws: Workspace) -> list[llm.Tool]:
    return read_tools(ws) + [llm.Tool(
        "propose_edit", "Replace exactly one occurrence of `old` with `new` in a file (in memory).",
        llm.obj({"path": {"type": "string"}, "old": {"type": "string"}, "new": {"type": "string"}}),
        lambda path, old, new: ws.propose_edit(path, old, new))]


def describe(f: Finding) -> str:
    return (f"Title: {f.title}\nKind: {f.kind}\nSeverity: {f.severity}\nFile: {f.file_path}:{f.line}\n"
            f"What is wrong: {f.description}\nEvidence: {f.evidence}\nVerifier notes: {f.verifier_notes}")


def write_fix(ws: Workspace, f: Finding, log, feedback: str | None = None, previous_diff: str | None = None) -> tuple[str, str]:
    user = describe(f)
    if feedback:
        user += (f"\n\nA reviewer or maintainer gave feedback on the previous fix. Write a new COMPLETE fix that "
                 f"addresses each point.\nFeedback:\n{feedback}\n\nPrevious diff:\n{(previous_diff or '')[:6000]}")
    text = llm.run_agent("Fixer", prompts.FIXER, user, _tools(ws), log)
    return text.strip(), ws.diff()

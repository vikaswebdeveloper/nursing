"""The two hunters: Bug Hunter and Security Auditor (AI agents with read-only tools)."""
from . import llm, prompts
from .types import CandidateFinding
from .workspace import Workspace

ROLES = {
    "bug": ("Bug Hunter", prompts.BUG_HUNTER),
    "security": ("Security Auditor", prompts.SECURITY_AUDITOR),
}

_REPORT_PARAMS = llm.obj({
    "title": {"type": "string"},
    "severity": {"type": "string", "enum": ["critical", "high", "medium", "low", "info"]},
    "file_path": {"type": "string"},
    "line": {"type": "integer"},
    "description": {"type": "string", "description": "What is wrong and how it is triggered"},
    "evidence": {"type": "string", "description": "The exact offending code"},
}, ["title", "severity", "file_path", "description"])


def read_tools(ws: Workspace) -> list[llm.Tool]:
    return [
        llm.Tool("list_files", "List readable files, optionally under a folder.", llm.obj({"subdir": {"type": "string"}}, []),
                 lambda subdir="": ws.list_files(subdir)),
        llm.Tool("read_file", "Read a file with line numbers (up to 400 lines).",
                 llm.obj({"path": {"type": "string"}, "start": {"type": "integer"}, "end": {"type": "integer"}}, ["path"]),
                 lambda path, start=1, end=None: ws.read_file(path, start, end)),
        llm.Tool("search_code", "Search the code with a regular expression.", llm.obj({"pattern": {"type": "string"}}),
                 lambda pattern: ws.search_code(pattern)),
    ]


def hunt(role: str, ws: Workspace, priority: list[str], leads: list[str], focus: str | None,
         log) -> tuple[list[CandidateFinding], bool]:
    """Returns (candidates, incomplete). incomplete=True means the agent could not finish."""
    name, system = ROLES[role]
    found: list[CandidateFinding] = []

    def report(title, severity, file_path, description, evidence="", line=None):
        found.append(CandidateFinding(kind=role, severity=severity, title=title[:300], file_path=file_path,
                                      line=line, description=description, evidence=evidence))
        return "Recorded."

    tools = read_tools(ws) + [llm.Tool("report_finding", "Report one distinct problem.", _REPORT_PARAMS, report)]
    brief = "Priority files (riskiest first):\n" + "\n".join(priority[:(12 if focus else 30)])
    if leads:
        brief += "\n\nScanner leads (unverified, check them):\n" + "\n".join(leads)
    if focus:
        brief = ("A live site just failed. Look FIRST at the code on the failing path. Error log:\n" + focus[:1500]
                 + "\n\n" + brief)
    try:
        llm.run_agent(name, system, brief, tools, (lambda m: log(m)) if focus else (lambda m: log(f"{name}: {m}")))
        return found, False
    except llm.LLMError as e:
        log(f"The analysis could not finish: {e}" if focus else f"{name} could not finish: {e}")
        return found, True

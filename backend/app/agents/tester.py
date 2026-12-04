"""The Tester writes one regression test per stage of the problem. It may only touch test files."""
import re

from ..models import Finding
from . import llm, prompts
from .fixer import describe
from .hunters import read_tools
from .workspace import Workspace

_TEST_PATH = re.compile(
    r"(^|/)(tests?|__tests__|spec|specs|testing)/"
    r"|(^|/)test_[^/]+$|_(test|spec)\.[a-z]+$|[.-](test|spec)\.[a-z]+$|(^|/)tests?\.[a-z]+$",
    re.IGNORECASE,
)
_JAVA_STYLE_TEST = re.compile(r"[a-z0-9]Tests?\.(java|kt|cs|scala|swift|groovy)$")
_STAGE_LINE = re.compile(r"^\s*(\d+)[.)]\s*(.+?)\s*\|\s*`?([^|`]+?)`?\s*\|\s*`?([^|`]+?)`?\s*$")
_FIELD = re.compile(r"^\s*(RUN|SUMMARY)\s*:\s*(.+)$", re.IGNORECASE)
MAX_STAGES = 6


def is_test_path(path: str) -> bool:
    return bool(_TEST_PATH.search(path) or _JAVA_STYLE_TEST.search(path))


def parse_report(text: str) -> tuple[list[dict], str, str]:
    stages, run, summary = [], "", ""
    for line in text.splitlines():
        m = _STAGE_LINE.match(line)
        if m and len(stages) < MAX_STAGES:
            stages.append({"stage": m.group(2).strip(), "test": m.group(3).strip(), "file": m.group(4).strip()})
            continue
        f = _FIELD.match(line)
        if f:
            if f.group(1).upper() == "RUN":
                run = f.group(2).strip()
            else:
                summary = f.group(2).strip()
    return stages, run, summary


def split_diff(diff: str) -> tuple[str, str]:
    """(tests part, code part) of a unified diff."""
    tests, code, cur, is_t = [], [], None, False
    for line in diff.splitlines(keepends=True):
        if line.startswith("--- "):
            cur = [line]
            continue
        if cur is not None and line.startswith("+++ "):
            name = line[4:].strip()
            name = name[2:] if name.startswith("b/") else name
            is_t = is_test_path(name)
            (tests if is_t else code).extend(cur)
            cur = None
        (tests if is_t else code).append(line)
    return "".join(tests), "".join(code)


def write_tests(ws: Workspace, f: Finding, fix_diff: str, log) -> tuple[list[dict], str, str, str]:
    """Returns (stages, summary, run command, test diff). Stages whose test is not in the diff are dropped."""
    ws.load_diff(fix_diff)
    before = set(ws.edits)

    def guard(fn):
        def inner(path, *a):
            if not is_test_path(path):
                return "Error: you may only edit or create test files."
            return fn(path, *a)
        return inner

    tools = read_tools(ws) + [
        llm.Tool("propose_edit", "Edit a test file (in memory).",
                 llm.obj({"path": {"type": "string"}, "old": {"type": "string"}, "new": {"type": "string"}}),
                 guard(ws.propose_edit)),
        llm.Tool("create_test_file", "Create a new test file (in memory).",
                 llm.obj({"path": {"type": "string"}, "content": {"type": "string"}}), guard(ws.create_file)),
    ]
    text = llm.run_agent("Tester", prompts.TESTER, describe(f) + "\n\nThe fix (already applied):\n" + fix_diff[:6000], tools, log)
    stages, run, summary = parse_report(text)
    full = ws.diff()
    _, code = split_diff(full)
    tests, _ = split_diff(full)
    stages = [s for s in stages if s["test"] in tests]
    return stages, summary, run, full

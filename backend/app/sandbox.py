"""Docker test sandbox ("Run tests"): install online, then cut the network, then run the tests.

Tests-only patch on the original code first ("before"), then the code fix too ("after"). Containers are
locked down (no capabilities, read-only root, no network while tests run) and always removed.
"""
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from .agents.tester import split_diff
from .agents.workspace import Workspace, WorkspaceError, clone_repo
from .config import settings
from .database import SessionLocal
from .models import TestRun, TestRunStatus

log = logging.getLogger(__name__)

PULL_TIMEOUT = 600
INSTALL_TIMEOUT = 600
TEST_TIMEOUT = 300
OUTPUT_TAIL = 6000
CONTAINER_PREFIX = "bughunter-test-"
LABEL = "bughunter=test-sandbox"


@dataclass
class Project:
    name: str
    image: str
    install: str
    test: str
    env: dict = field(default_factory=dict)


PYTHON = Project(
    "python",
    "python:3.12-slim",
    install=(
        "python -m venv /tmp/venv && . /tmp/venv/bin/activate"
        " && pip install -q --disable-pip-version-check pytest"
        " && if [ -f requirements.txt ]; then pip install -q -r requirements.txt; fi"
        " && for f in requirements-dev.txt requirements_dev.txt requirements-test.txt dev-requirements.txt; do"
        "    if [ -f $f ]; then pip install -q -r $f || true; fi; done"
        " && if [ -f pyproject.toml ] || [ -f setup.py ]; then pip install -q -e . || pip install -q . || true; fi"
    ),
    test=". /tmp/venv/bin/activate && python -m pytest -q -rA -p no:cacheprovider --no-header",
)
GO = Project(
    "go",
    "golang:1.23",
    install="go mod download",
    test="go test -v ./...",
    env={"GOPATH": "/tmp/go", "GOCACHE": "/tmp/gocache", "GOTOOLCHAIN": "local", "GOFLAGS": "-mod=mod"},
)
_JS = (".js", ".mjs", ".cjs")
_TEST_NAME = re.compile(r"(^test[-_.]|[-_.]test\.|[-_.]spec\.|^test\.)", re.IGNORECASE)
_SHELL_OPS = {"&&", "||", ";", "|", ">", "<", "&"}
_WORKSPACE = re.compile(r"^npm\s+(?:run\s+)?test\s+(?:-w|--workspace)[ =](\S+)\s*$")
_FAIL_MARK = re.compile(r"\b(FAILED|FAIL|ERROR)\b|^\s*not ok\b|[✕✗×✖]|--- FAIL", re.IGNORECASE)
_PASS_MARK = re.compile(r"\bPASSED\b|--- PASS|^\s*ok\b|[✓✔√]|\bPASS\b")


def available() -> bool:
    if not settings.sandbox_enabled or not shutil.which("docker"):
        return False
    try:
        return subprocess.run(["docker", "info"], capture_output=True, timeout=10).returncode == 0
    except Exception:
        return False


def _node_project(root: Path) -> Project | None:
    pkg = root / "package.json"
    if not pkg.exists():
        return None
    try:
        script = (json.loads(pkg.read_text(encoding="utf-8")).get("scripts") or {}).get("test", "")
    except ValueError:
        return None
    if not script or "no test specified" in script:
        return None
    test = _expand_node_test(root, script)
    install = "npm ci --ignore-scripts --no-audit --no-fund || npm install --ignore-scripts --no-audit --no-fund"
    return Project("node", "node:22-slim", install=install, test=test,
                   env={"npm_config_cache": "/tmp/npm", "HOME": "/tmp"})


def _expand_node_test(root: Path, script: str) -> str:
    """Node 22 treats `node --test <folder>` as a file and crashes; run the folder's test files instead."""
    cd = ""
    m = _WORKSPACE.match(script.strip())
    base = root
    if m:
        cd = f"cd {m.group(1)} && "
        base = root / m.group(1)
        try:
            script = (json.loads((base / "package.json").read_text(encoding="utf-8")).get("scripts") or {}).get("test", "")
        except (OSError, ValueError):
            return "npm test --silent"
    parts = script.split()
    if "--test" not in parts or any(p in _SHELL_OPS for p in parts):
        return "npm test --silent"
    i = parts.index("--test")
    target = next((p for p in parts[i + 1:] if not p.startswith("-")), None)
    if not target or not (base / target).is_dir():
        return "npm test --silent"
    files = sorted(p.relative_to(base).as_posix() for p in (base / target).rglob("*") if p.suffix in _JS)
    named = [f for f in files if _TEST_NAME.search(Path(f).name)]
    chosen = named or files
    return "npm test --silent" if not chosen else f"{cd}node --test {' '.join(chosen)}"


def detect(root: Path) -> Project | None:
    if (root / "go.mod").exists():
        return GO
    n = _node_project(root)
    if n:
        return n
    if any((root / f).exists() for f in ("pyproject.toml", "setup.py", "requirements.txt", "pytest.ini", "tox.ini")):
        return PYTHON
    return None


# ---- scoring ----
def score_stage(output: str, test: str) -> str:
    status = "missing"
    for line in output.splitlines():
        if test in line:
            if _FAIL_MARK.search(line):
                return "failed"
            if _PASS_MARK.search(line):
                status = "passed"
            elif status == "missing":
                status = "unclear"
    return status


def score_stages(stages: list[dict], before_out: str, after_out: str) -> list[dict]:
    out = []
    for s in stages:
        b, a = score_stage(before_out, s["test"]), score_stage(after_out, s["test"])
        out.append({**s, "before": b, "after": a, "proven": b == "failed" and a == "passed"})
    return out


def judge(before: str, after: str) -> tuple[str, str]:
    """(status, summary) from 'passed'/'failed' runs."""
    if before == "failed" and after == "passed":
        return "passed", "Tests fail without the fix and pass with it - the fix is proven by a test."
    if before == "passed" and after == "passed":
        return "passed", "Tests pass both with and without the fix: no existing test catches the bug. Use Add test."
    if before == "passed" and after == "failed":
        return "failed", "Tests passed before the fix and fail after it: the fix breaks something."
    return "failed", "Tests fail both with and without the fix: they probably can't run in the sandbox."


# ---- running ----
def _docker(args: list[str], timeout: int) -> subprocess.CompletedProcess:
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout)


def _user() -> str:
    if os.name == "nt" or not hasattr(os, "getuid") or os.getuid() == 0:
        return "65534:65534"
    return f"{os.getuid()}:{os.getgid()}"


def _set(run_id: int, **kw) -> None:
    with SessionLocal() as db:
        r = db.get(TestRun, run_id)
        for k, v in kw.items():
            setattr(r, k, v)
        db.commit()


def run_tests(run_id: int) -> None:
    """Background job behind the 'Run tests' button."""
    with SessionLocal() as db:
        run = db.get(TestRun, run_id)
        finding, version = run.finding, run.fix_version
        diff = version.diff if version else ""
        stages = list(version.test_stages) if version else []
        repo = finding.scan.repository
        demo = finding.scan.demo
    _set(run_id, status=TestRunStatus.running.value, step="Starting")
    if demo or not repo:
        _finish(run_id, TestRunStatus.unsupported.value, "Demo findings have no real repository to test.")
        return
    if not available():
        _finish(run_id, TestRunStatus.error.value, "The test sandbox is not available on this server.")
        return
    name = f"{CONTAINER_PREFIX}{run_id}-{uuid.uuid4().hex[:6]}"
    ws = None
    work = Path(tempfile.mkdtemp(prefix="sandbox-"))
    try:
        _set(run_id, step="Cloning the repository")
        ws = Workspace(clone_repo(repo.url, repo.branch))
        src = work / "src"
        shutil.copytree(ws.root, src, ignore=shutil.ignore_patterns(".git"))
        subprocess.run(["git", "init", "-q"], cwd=src, check=True, capture_output=True)
        project = detect(src)
        if not project:
            _finish(run_id, TestRunStatus.unsupported.value, "No supported test setup found (Python, Node or Go).")
            return
        _set(run_id, project=project.name, step=f"Pulling image {project.image}")
        _docker(["pull", "-q", project.image], PULL_TIMEOUT)
        tests_patch, fix_patch = split_diff(diff)
        env = [x for k, v in project.env.items() for x in ("-e", f"{k}={v}")]
        r = _docker(["run", "-d", "--name", name, "--label", LABEL, "--cap-drop", "ALL", "--security-opt",
                     "no-new-privileges", "--read-only", "--tmpfs", "/tmp:rw,exec,size=2g", "--pids-limit", "512",
                     "--memory", "2g", "--cpus", "2", "--user", _user(), "-e", "HOME=/tmp", *env,
                     "-v", f"{src}:/work", "-w", "/work", project.image, "sleep", "infinity"], 120)
        if r.returncode != 0:
            raise RuntimeError("Could not start the container: " + r.stderr.strip()[-300:])
        _set(run_id, step="Installing dependencies (online)")
        inst = _docker(["exec", name, "sh", "-c", project.install], INSTALL_TIMEOUT)
        if inst.returncode != 0:
            _finish(run_id, TestRunStatus.error.value, "Installing dependencies failed.", (inst.stdout + inst.stderr)[-OUTPUT_TAIL:])
            return
        _set(run_id, step="Disconnecting the network")
        nets = _docker(["inspect", "-f", "{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}", name], 20).stdout.split()
        for net in nets or ["bridge"]:
            d = _docker(["network", "disconnect", net, name], 20)
            if d.returncode != 0:
                _finish(run_id, TestRunStatus.error.value, "Could not cut the container's network, so the tests were not run (never test online).")
                return
        if tests_patch:
            if not _apply(src, tests_patch):
                _finish(run_id, TestRunStatus.error.value, "The test files of this fix no longer apply to the latest code.")
                return
        _set(run_id, step="Running tests on the original code")
        b = _docker(["exec", name, "sh", "-c", project.test], TEST_TIMEOUT)
        before_out = b.stdout + b.stderr
        before = "passed" if b.returncode == 0 else "failed"
        if fix_patch and not _apply(src, fix_patch):
            _finish(run_id, TestRunStatus.error.value, "The fix no longer applies to the latest code.")
            return
        _set(run_id, step="Running tests with the fix", before=before)
        a = _docker(["exec", name, "sh", "-c", project.test], TEST_TIMEOUT)
        after_out = a.stdout + a.stderr
        after = "passed" if a.returncode == 0 else "failed"
        status, summary = judge(before, after)
        scored = score_stages(stages, before_out, after_out)
        if scored:
            proven = sum(1 for s in scored if s["proven"])
            summary += f" {proven} of {len(scored)} stages proven."
        _finish(run_id, status, summary, after_out[-OUTPUT_TAIL:], before=before, after=after, stages=scored)
    except subprocess.TimeoutExpired:
        _finish(run_id, TestRunStatus.error.value, "Timed out.")
    except Exception as e:
        log.warning("test run %s failed", run_id, exc_info=True)
        _finish(run_id, TestRunStatus.error.value, f"The test run failed: {e}")
    finally:
        try:
            _docker(["rm", "-f", name], 60)
        except Exception:
            pass
        shutil.rmtree(work, ignore_errors=True)
        if ws:
            ws.cleanup()


def _apply(cwd: Path, patch: str) -> bool:
    r = subprocess.run(["git", "apply", "--whitespace=nowarn", "-"], cwd=cwd, input=patch, text=True, capture_output=True)
    return r.returncode == 0


def _finish(run_id: int, status: str, summary: str, output: str = "", before=None, after=None, stages=None) -> None:
    _set(run_id, status=status, summary=summary, output=output, step="Done", before=before, after=after,
         stages=stages or [], finished_at=datetime.now(timezone.utc))


def remove_leftovers() -> None:
    """At startup: remove sandbox containers a crash left behind."""
    if not shutil.which("docker"):
        return
    try:
        ids = _docker(["ps", "-aq", "--filter", f"label={LABEL}"], 20).stdout.split()
        if ids:
            _docker(["rm", "-f", *ids], 60)
    except Exception:
        pass

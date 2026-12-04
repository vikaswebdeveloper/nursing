"""Security scanners run before the AI and give it leads. Any scanner that isn't installed is skipped."""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from ..config import settings
from .types import CandidateFinding

MAX_LEADS = 25
_SEMGREP_SEVERITY = {"ERROR": "high", "WARNING": "medium", "INFO": "low"}


def _run(cmd: list[str], cwd: Path) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=settings.scanner_timeout_seconds)


def run_semgrep(root: Path) -> list[str]:
    r = _run(["semgrep", "--config", "p/default", "--json", "--quiet", "--metrics=off", str(root)], root)
    data = json.loads(r.stdout or "{}")
    leads = []
    for x in data.get("results", [])[:MAX_LEADS]:
        path = Path(x["path"])
        try:
            path = path.relative_to(root)
        except ValueError:
            pass
        sev = _SEMGREP_SEVERITY.get(x.get("extra", {}).get("severity", ""), "low")
        leads.append(f"[{sev}] {path.as_posix()}:{x['start']['line']} {x['check_id']}: "
                     f"{x.get('extra', {}).get('message', '')[:200]}")
    return leads


def run_gitleaks(root: Path) -> list[CandidateFinding]:
    with tempfile.TemporaryDirectory() as d:
        report = Path(d) / "r.json"
        _run(["gitleaks", "detect", "--no-git", "--redact", "--source", str(root), "--report-format", "json",
              "--report-path", str(report), "--exit-code", "0"], root)
        data = json.loads(report.read_text() or "[]") if report.exists() else []
    out = []
    for x in data:
        out.append(CandidateFinding(
            kind="security", severity="high", title=f"Committed secret: {x.get('Description', x.get('RuleID', 'secret'))}",
            file_path=x.get("File", "").replace(str(root), "").lstrip("/\\").replace("\\", "/"),
            line=x.get("StartLine"), description="A secret appears to be committed in the repository. Anyone with "
            "access to the code can use it. The value was redacted by the scanner and is not stored.",
            evidence=f"Rule {x.get('RuleID', '?')} matched (value redacted)."))
    return out


def run_osv(root: Path) -> list[CandidateFinding]:
    r = _run(["osv-scanner", "--format", "json", "-r", str(root)], root)
    data = json.loads(r.stdout or "{}")
    per_pkg: dict[tuple, dict] = {}
    for res in data.get("results", []):
        src = res.get("source", {}).get("path", "")
        for pk in res.get("packages", []):
            info = pk.get("package", {})
            vulns = pk.get("vulnerabilities", [])
            if vulns:
                per_pkg.setdefault((info.get("ecosystem"), info.get("name"), info.get("version")),
                                   {"src": src, "ids": []})["ids"] += [v.get("id") for v in vulns]
    out = []
    for (eco, name, ver), v in per_pkg.items():
        ids = sorted(set(i for i in v["ids"] if i))
        out.append(CandidateFinding(
            kind="security", severity="medium", title=f"Vulnerable dependency: {name} {ver}",
            file_path=Path(v["src"]).name or "dependencies", line=None,
            description=f"The {eco} package {name} {ver} has known vulnerabilities: {', '.join(ids[:8])}"
            f"{' and more' if len(ids) > 8 else ''}. Upgrade to a fixed version.",
            evidence=", ".join(ids[:8])))
    return out


def scan(root: Path, log) -> tuple[list[CandidateFinding], list[str]]:
    """Returns (candidates from Gitleaks/OSV, leads from Semgrep for the hunters)."""
    cands: list[CandidateFinding] = []
    leads: list[str] = []
    if not settings.scanners_enabled:
        log("Scanners are turned off.")
        return cands, leads
    for name, fn, is_lead in (("Semgrep", run_semgrep, True), ("Gitleaks", run_gitleaks, False), ("OSV-Scanner", run_osv, False)):
        exe = {"Semgrep": "semgrep", "Gitleaks": "gitleaks", "OSV-Scanner": "osv-scanner"}[name]
        if not shutil.which(exe):
            log(f"{name} is not installed; skipped.")
            continue
        try:
            res = fn(root)
        except Exception as e:
            log(f"{name} failed ({e}); skipped.")
            continue
        log(f"{name}: {len(res)} result(s).")
        if is_lead:
            leads += res
        else:
            cands += res
    return cands, leads

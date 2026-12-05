"""The cloned repository an agent works in: safe reading, ranking files by risk, in-memory edits, diffs."""
import difflib
import re
import shutil
import subprocess
import uuid
from pathlib import Path

from ..config import settings
from ..repo_url import check_url

SKIP_DIRS = {
    ".git", "node_modules", "vendor", "dist", "build", ".venv", "venv", "env",
    "__pycache__", "target", ".next", ".idea", ".vscode", "coverage", "third_party",
}

BINARY_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".ico", ".svg", ".webp", ".pdf", ".zip", ".gz", ".tar",
    ".jar", ".class", ".so", ".dll", ".exe", ".bin", ".woff", ".woff2", ".ttf", ".eot",
    ".mp3", ".mp4", ".mov", ".lock", ".min.js", ".map", ".pyc",
}

MAX_FILE_BYTES = 200_000
MAX_READ_LINES = 150
MAX_SEARCH_MATCHES = 60

CODE_EXTS = {
    ".py", ".js", ".jsx", ".ts", ".tsx", ".go", ".java", ".kt", ".rb", ".php", ".cs", ".rs",
    ".c", ".cc", ".cpp", ".h", ".hpp", ".swift", ".scala", ".sol", ".sh",
}
CONFIG_EXTS = {".yml", ".yaml", ".json", ".toml", ".ini", ".cfg", ".conf", ".env", ".xml", ".tf"}

RISKY_PATH_WORDS = re.compile(
    r"auth|login|session|token|password|admin|api|route|controller|handler|view|upload|"
    r"db|sql|query|model|crypto|secret|payment|user|permission|middleware|parser|serializ",
    re.IGNORECASE,
)
RISKY_CODE = re.compile(
    r"\beval\(|\bexec\(|subprocess|os\.system|child_process|Runtime\.getRuntime|shell=True|"
    r"pickle\.loads|yaml\.load\(|unserialize|deserializ|innerHTML|dangerouslySetInnerHTML|"
    r"execute\(|raw\(|\.query\(|SELECT .* FROM|password|secret|api[_-]?key|token|"
    r"md5|sha1\(|random\(|verify\s*=\s*False|open\(|readFile|redirect|request\.",
    re.IGNORECASE,
)
TEST_PATH = re.compile(r"(^|/)(tests?|__tests__|spec|fixtures?|examples?|docs?)/|_test\.|\.test\.|\.spec\.", re.I)


class WorkspaceError(Exception):
    pass


def _git_env() -> dict:
    import os

    env = dict(os.environ)
    env.update(GIT_TERMINAL_PROMPT="0", GIT_ASKPASS="echo", GIT_CONFIG_NOSYSTEM="1")
    return env


def clone_repo(url: str, branch: str | None, token: str | None = None) -> Path:
    """Shallow clone into the workspace folder (outside the project). HTTPS public hosts only."""
    check_url(url, resolve=True)
    base = settings.workspace_path
    base.mkdir(parents=True, exist_ok=True)
    dest = base / f"scan-{uuid.uuid4().hex[:12]}"
    cmd = ["git", "-c", "core.hooksPath=NUL" if __import__("os").name == "nt" else "core.hooksPath=/dev/null",
           "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "clone", "--depth", "1"]
    if branch:
        cmd += ["--branch", branch]
    cmd += ["--", url, str(dest)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=300, env=_git_env())
    if r.returncode != 0:
        shutil.rmtree(dest, ignore_errors=True)
        raise WorkspaceError("Could not clone the repository: " + (r.stderr.strip().splitlines() or ["unknown error"])[-1])
    return dest


class Workspace:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.edits: dict[str, str] = {}  # in-memory proposed file contents (files on disk never change)
        self.created: set[str] = set()

    # -- safety --
    def _safe(self, rel: str) -> Path:
        rel = (rel or "").replace("\\", "/").lstrip("/")
        if not rel or ".." in rel.split("/") or re.match(r"^[A-Za-z]:", rel):
            raise WorkspaceError("Path is outside the repository.")
        p = (self.root / rel)
        try:
            resolved = p.resolve()
        except OSError:
            raise WorkspaceError("Bad path.")
        if self.root != resolved and self.root not in resolved.parents:
            raise WorkspaceError("Path is outside the repository.")
        return p

    def _skip(self, rel: Path) -> bool:
        return any(part in SKIP_DIRS for part in rel.parts[:-1]) or rel.suffix.lower() in BINARY_EXTS

    # -- listing and planning --
    def files(self) -> list[str]:
        out = []
        for p in self.root.rglob("*"):
            try:
                if p.is_symlink() or not p.is_file():
                    continue
                rel = p.relative_to(self.root)
                if self._skip(rel) or p.stat().st_size > MAX_FILE_BYTES:
                    continue
                out.append(rel.as_posix())
            except OSError:
                continue
        return sorted(out)

    def code_files(self) -> list[str]:
        return [f for f in self.files() if Path(f).suffix.lower() in CODE_EXTS]

    def plan(self, limit: int = 40) -> list[str]:
        """Source and config files, riskiest first (paths and contents that touch input, auth, SQL, secrets...)."""
        scored = []
        for f in self.files():
            ext = Path(f).suffix.lower()
            if ext not in CODE_EXTS and ext not in CONFIG_EXTS:
                continue
            score = 3 if ext in CODE_EXTS else 1
            if RISKY_PATH_WORDS.search(f):
                score += 3
            if TEST_PATH.search(f):
                score -= 4
            try:
                text = (self.root / f).read_text(encoding="utf-8", errors="ignore")
                score += min(len(RISKY_CODE.findall(text)), 6)
            except OSError:
                pass
            scored.append((-score, f))
        return [f for _, f in sorted(scored)[:limit]]

    # -- tools the agents call --
    def list_files(self, subdir: str = "") -> str:
        prefix = subdir.strip("/").replace("\\", "/")
        if ".." in prefix.split("/"):
            return "Path is outside the repository."
        names = [f for f in self.files() if f.startswith(prefix)]
        return "\n".join(names[:500]) or "(no files)"

    def read(self, rel: str) -> str:
        if rel in self.edits:
            return self.edits[rel]
        p = self._safe(rel)
        if p.is_symlink() or not p.is_file():
            raise WorkspaceError("No such file.")
        if p.stat().st_size > MAX_FILE_BYTES:
            raise WorkspaceError("File is too large to read.")
        return p.read_text(encoding="utf-8", errors="replace")

    def read_file(self, path: str, start: int = 1, end: int | None = None) -> str:
        try:
            lines = self.read(path).splitlines()
        except WorkspaceError as e:
            return f"Error: {e}"
        start = max(1, int(start or 1))
        end = min(len(lines), int(end) if end else start + MAX_READ_LINES - 1, start + MAX_READ_LINES - 1)
        body = "\n".join(f"{i}: {lines[i - 1]}" for i in range(start, end + 1))
        more = f"\n(... {len(lines) - end} more lines)" if end < len(lines) else ""
        return body + more

    def search_code(self, pattern: str) -> str:
        try:
            rx = re.compile(pattern, re.IGNORECASE)
        except re.error as e:
            return f"Invalid pattern: {e}"
        hits = []
        for f in self.files():
            try:
                for n, line in enumerate(self.read(f).splitlines(), 1):
                    if rx.search(line):
                        hits.append(f"{f}:{n}: {line.strip()[:200]}")
                        if len(hits) >= MAX_SEARCH_MATCHES:
                            return "\n".join(hits) + "\n(more matches not shown)"
            except WorkspaceError:
                continue
        return "\n".join(hits) or "No matches."

    # -- in-memory edits (the Fixer and the Tester) --
    def propose_edit(self, path: str, old: str, new: str) -> str:
        try:
            text = self.read(path)
        except WorkspaceError as e:
            return f"Error: {e}"
        if old not in text:
            return "Error: the text to replace was not found exactly."
        if text.count(old) > 1:
            return "Error: the text to replace appears more than once; include more context."
        self.edits[path] = text.replace(old, new, 1)
        return "Edit recorded."

    def create_file(self, path: str, content: str) -> str:
        try:
            p = self._safe(path)
        except WorkspaceError as e:
            return f"Error: {e}"
        if p.exists() and path not in self.created:
            return "Error: file exists; use propose_edit."
        self.edits[path] = content
        self.created.add(path)
        return "File recorded."

    def load_diff(self, diff: str) -> None:
        """Load a unified diff into memory (used by the Tester so it sees the fixed code)."""
        for path, hunks in parse_diff(diff).items():
            try:
                old = "" if path in self.created else (self.read(path) if (self.root / path).exists() else "")
            except WorkspaceError:
                continue
            new = apply_hunks(old, hunks)
            if new is not None:
                self.edits[path] = new

    def diff(self) -> str:
        out = []
        for path, new in sorted(self.edits.items()):
            p = self.root / path
            old = p.read_text(encoding="utf-8", errors="replace") if p.exists() else None
            if old == new:
                continue
            a = (old or "").splitlines(keepends=True)
            b = new.splitlines(keepends=True)
            fromfile = f"a/{path}" if old is not None else "/dev/null"
            d = list(difflib.unified_diff(a, b, fromfile, f"b/{path}", n=3))
            if d:
                out.append("".join(x if x.endswith("\n") else x + "\n" for x in d))
        return "".join(out)

    def cleanup(self) -> None:
        shutil.rmtree(self.root, ignore_errors=True)


_HUNK = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def parse_diff(diff: str) -> dict[str, list[list[str]]]:
    files: dict[str, list[list[str]]] = {}
    cur = None
    for line in diff.splitlines():
        if line.startswith("+++ "):
            name = line[4:].strip()
            cur = name[2:] if name.startswith("b/") else name
            files[cur] = []
        elif line.startswith("--- "):
            continue
        elif _HUNK.match(line) and cur is not None:
            files[cur].append([line])
        elif cur is not None and files[cur]:
            files[cur][-1].append(line)
    return files


def apply_hunks(old: str, hunks: list[list[str]]) -> str | None:
    lines = old.splitlines()
    out: list[str] = []
    pos = 0
    for h in hunks:
        m = _HUNK.match(h[0])
        start = int(m.group(1)) - 1 if m else 0
        start = max(start, 0)
        out += lines[pos:start]
        pos = start
        for l in h[1:]:
            if l.startswith("+"):
                out.append(l[1:])
            elif l.startswith("-"):
                pos += 1
            elif l.startswith("\\"):
                continue
            else:
                out.append(l[1:] if l.startswith(" ") else l)
                pos += 1
    out += lines[pos:]
    return "\n".join(out) + "\n"

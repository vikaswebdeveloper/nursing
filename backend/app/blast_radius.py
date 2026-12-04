"""Never auto-merge a change to sensitive code (auth, payments, migrations, secrets) or a large one."""
import re

MAX_CHANGED_LINES = 120
MAX_FILES = 6

SENSITIVE = re.compile(
    r"(^|/)(auth|authn|authz|login|session|sessions|oauth|jwt|password|passwords|permissions?|rbac|acl|"
    r"payments?|billing|checkout|stripe|invoice|wallet|migrations?|alembic|secrets?|credentials?|crypto|keys?)(/|\.|_|-|$)"
    r"|(^|/)\.env|\.pem$|\.key$|(^|/)(schema|models?)\.(sql|prisma)$",
    re.IGNORECASE,
)


def changed_files(diff: str) -> list[str]:
    out = []
    for line in diff.splitlines():
        if line.startswith("+++ "):
            name = line[4:].strip()
            out.append(name[2:] if name.startswith("b/") else name)
    return out


def changed_lines(diff: str) -> int:
    return sum(1 for l in diff.splitlines() if (l.startswith("+") or l.startswith("-")) and not l.startswith(("+++", "---")))


def assess(diff: str) -> str | None:
    """None when a change is small and ordinary; otherwise the reason it must be held for the owner."""
    files = changed_files(diff)
    touched = [f for f in files if SENSITIVE.search(f)]
    if touched:
        return "it changes sensitive code (" + ", ".join(touched[:3]) + ")"
    if len(files) > MAX_FILES:
        return f"it changes {len(files)} files"
    n = changed_lines(diff)
    if n > MAX_CHANGED_LINES:
        return f"it changes {n} lines"
    return None

"""Demo mode: no key, no AI calls. Clearly labelled sample findings, fixes and tests."""
from ._demo_data import DEMO_FINDINGS, DEMO_FIXES, DEMO_STAGES, DEMO_TEST  # noqa: F401


def fix_for(file_path: str) -> tuple[str, str]:
    expl, diff = DEMO_FIXES.get(file_path) or next(iter(DEMO_FIXES.values()))
    return "[DEMO] " + expl, diff

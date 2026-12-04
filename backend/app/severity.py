"""How critical a finding is: stated labels first, then keywords. No AI."""
import re

from .models import Severity

ORDER = [Severity.critical, Severity.high, Severity.medium, Severity.low, Severity.info]

_STATED = [
    (Severity.critical, r"\b(?:sev(?:erity)?|priority|prio)\s*[:=/_-]?\s*(?:critical|crit|blocker|urgent|0|1)\b"
                        r"|\bp0\b|(?<!non-)(?<!non )\bcritical\b|\bblocker\b|\burgent\b|\bsecurity[\s:_-]*critical\b"),
    (Severity.high, r"\b(?:sev(?:erity)?|priority|prio)\s*[:=/_-]?\s*(?:high|major|2)\b|\bp1\b"),
    (Severity.medium, r"\b(?:sev(?:erity)?|priority|prio)\s*[:=/_-]?\s*(?:medium|moderate|normal|3)\b|\bp2\b"),
    (Severity.low, r"\b(?:sev(?:erity)?|priority|prio)\s*[:=/_-]?\s*(?:low|minor|trivial|4)\b|\bp3\b|\bp4\b"),
]

_KIND = [
    (Severity.critical, [
        r"remote code execution", r"\brce\b", r"command injection", r"code injection", r"arbitrary code",
        r"auth(?:entication)? bypass", r"bypass(?:es|ing)? (?:the )?(?:auth|login|authentication)",
        r"privilege escalation", r"account takeover", r"impersonat",
        r"(?:token|session)s? (?:can |may )?(?:reference|belong|point|map)\w*(?: to)? (?:a |an )?(?:different|another|other) user", r"sql injection", r"\bsqli\b", r"insecure deserializ",
        r"(?:leak|expos)\w* (?:\w+ ){0,3}(?:secret|private key|api key|credential|password)s?",
        r"hard[- ]?coded (?:secret|password|credential|api key|token)",
    ]),
    (Severity.high, [
        r"\bxss\b", r"cross[- ]site scripting", r"\bcsrf\b", r"\bssrf\b", r"path traversal", r"directory traversal",
        r"\bidor\b", r"missing auth", r"lacks? auth", r"without auth", r"no auth", r"unauthenticated",
        r"unauthori[sz]ed", r"authori[sz]ation (?:check|bypass|missing)", r"broken access control",
        r"open redirect", r"data (?:leak|exposure|loss|corruption)", r"(?:leak|expos)\w* (?:user|personal|private) ",
        r"payment", r"billing", r"injection", r"\bcors\b", r"(?:issues?|grants?|returns?) tokens? without",
        r"without (?:verif|check)\w* (?:the )?(?:user|requester|caller|owner|permission|signature|token)", r"security (?:hole|vulnerability|issue|flaw)", r"\bcve-\d",
    ]),
    (Severity.medium, [
        r"\bcrash", r"\bpanic", r"segfault", r"denial of service", r"\bdos\b", r"memory leak", r"race condition",
        r"deadlock", r"infinite loop", r"hangs?\b", r"missing (?:input )?validation", r"no (?:input )?validation",
        r"rate limit", r"wrong (?:result|value|output|calculation)", r"incorrect", r"data (?:not saved|lost)",
        r"\bfails?\b", r"\berror\b", r"broken", r"regression", r"\bdrops?\b", r"\bignor(?:es|ed|ing)\b",
        r"\bmissing\b", r"accepts? (?:empty|invalid|negative|malformed)", r"not (?:working|handled|validated)",
    ]),
    (Severity.low, [
        r"\btypo", r"spelling", r"\bdocs?\b", r"documentation", r"readme", r"cosmetic", r"\bstyl(?:e|ing)\b",
        r"alignment", r"padding", r"\bcss\b", r"tooltip", r"wording", r"\blog(?:ging)? message", r"deprecat",
        r"\bwarning\b", r"\blint", r"refactor", r"\bui\b",
    ]),
]


def rank(sev: str | Severity) -> int:
    s = Severity(sev) if isinstance(sev, str) else sev
    return ORDER.index(s)


def assess(text: str, default: Severity = Severity.medium) -> Severity:
    """Severity from free text: an explicit label wins, otherwise the first keyword class that matches."""
    t = (text or "").lower()
    for sev, pat in _STATED:
        if re.search(pat, t):
            return sev
    for sev, pats in _KIND:
        if any(re.search(p, t) for p in pats):
            return sev
    return default

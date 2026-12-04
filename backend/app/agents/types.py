from dataclasses import dataclass


@dataclass
class CandidateFinding:
    kind: str
    severity: str
    title: str
    file_path: str
    line: int | None
    description: str
    evidence: str = ""
    verifier_notes: str = ""

    def to_dict(self) -> dict:
        return dict(self.__dict__)

    @classmethod
    def from_dict(cls, d: dict) -> "CandidateFinding":
        return cls(**{k: d.get(k) for k in ("kind", "severity", "title", "file_path", "line", "description",
                                            "evidence", "verifier_notes")})

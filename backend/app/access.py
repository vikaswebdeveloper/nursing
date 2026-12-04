"""Lookups that answer 404 when missing."""
from fastapi import HTTPException
from sqlalchemy.orm import Session

from .models import Finding, FixReview, MaintenanceTarget, Repository, Scan, Submission


def _get(db: Session, model, id_: int, what: str):
    obj = db.get(model, id_)
    if not obj:
        raise HTTPException(404, f"{what} not found")
    return obj


def get_repo(db: Session, id_: int) -> Repository:
    return _get(db, Repository, id_, "Repository")


def get_scan(db: Session, id_: int) -> Scan:
    return _get(db, Scan, id_, "Scan")


def get_finding(db: Session, id_: int) -> Finding:
    return _get(db, Finding, id_, "Finding")


def get_review(db: Session, id_: int) -> FixReview:
    return _get(db, FixReview, id_, "Review")


def get_submission(db: Session, id_: int) -> Submission:
    return _get(db, Submission, id_, "Pull request")


def get_target(db: Session, id_: int) -> MaintenanceTarget:
    return _get(db, MaintenanceTarget, id_, "Monitored site")

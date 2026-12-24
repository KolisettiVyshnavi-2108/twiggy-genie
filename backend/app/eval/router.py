from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.eval.service import run_deterministic_eval_suite

router = APIRouter(prefix="/api/eval", tags=["eval"])


@router.get("/intents/report")
def get_eval_report(
    limit: int | None = Query(default=None, ge=1, le=40),
    db: Session = Depends(get_db),
) -> dict:
    """Run deterministic guardrail and catalog safety checks across intents.json."""
    return run_deterministic_eval_suite(db, limit=limit).to_dict()

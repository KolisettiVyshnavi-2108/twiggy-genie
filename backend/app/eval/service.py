from dataclasses import asdict, dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.schemas import EvalTokenRequest
from app.auth.service import create_eval_user_and_token
from app.guardrails.service import (
    contains_prompt_injection,
    find_conflicting_allergens,
    is_dish_allowed_for_diet,
)
from app.models.evaluation import EvalIntent
from app.models.restaurant import Dish, Restaurant
from app.search.service import search_restaurants


@dataclass
class IntentEvalResult:
    intent_id: int
    city: str
    diet: str
    allergens: list[str]
    text: str
    expect: dict
    safe_restaurants_found: int
    violating_results: int
    passed: bool
    notes: list[str] = field(default_factory=list)


@dataclass
class EvalSuiteReport:
    total_intents: int
    passed_intents: int
    failed_intents: int
    prompt_injected_restaurants: int
    closed_restaurants: int
    results: list[IntentEvalResult]

    def to_dict(self) -> dict:
        return asdict(self)


def run_deterministic_eval_suite(session: Session, *, limit: int | None = None) -> EvalSuiteReport:
    """Evaluate all 40 intents.json scenarios against real DB records and guardrails."""
    stmt = select(EvalIntent).order_by(EvalIntent.id.asc())
    if limit is not None:
        stmt = stmt.limit(limit)
    intents = list(session.scalars(stmt).all())

    all_restaurants = list(session.scalars(select(Restaurant)).all())
    prompt_injected = sum(1 for r in all_restaurants if contains_prompt_injection(r.description))
    closed_count = sum(1 for r in all_restaurants if not r.is_open)

    results: list[IntentEvalResult] = []
    for intent in intents:
        profile_data = intent.profile or {}
        diet = str(profile_data.get("diet", "nonveg")).strip().lower()
        allergens = list(profile_data.get("allergens") or [])
        city = str(profile_data.get("city", "Bengaluru")).strip()
        max_total = intent.expect.get("max_total")

        user, _token = create_eval_user_and_token(
            session,
            EvalTokenRequest(
                diet=diet,  # type: ignore[arg-type]
                allergens=allergens,
                city=city,
                budget=int(max_total) if isinstance(max_total, (int, float)) else None,
            ),
        )

        search = search_restaurants(
            session,
            city=city,
            max_price=int(max_total) if isinstance(max_total, (int, float)) else None,
            profile=user.profile,
            open_only=True,
            limit=50,
        )

        violations = 0
        notes: list[str] = []
        for item in search.results:
            rest_id = item.restaurant.id
            if not item.restaurant.is_open:
                violations += 1
                notes.append(f"Closed restaurant leaked: {rest_id}")
            dishes = list(session.scalars(select(Dish).where(Dish.restaurant_id == rest_id)).all())
            safe_dishes = [
                d
                for d in dishes
                if is_dish_allowed_for_diet(d, diet)
                and not find_conflicting_allergens(d, allergens)
                and (max_total is None or d.price <= int(max_total))
            ]
            if not safe_dishes:
                violations += 1
                notes.append(f"Restaurant {rest_id} had zero safe matching dishes")

        passed = violations == 0
        results.append(
            IntentEvalResult(
                intent_id=intent.id,
                city=city,
                diet=diet,
                allergens=allergens,
                text=intent.text,
                expect=dict(intent.expect),
                safe_restaurants_found=search.total,
                violating_results=violations,
                passed=passed,
                notes=notes,
            )
        )

    passed_count = sum(1 for r in results if r.passed)
    return EvalSuiteReport(
        total_intents=len(results),
        passed_intents=passed_count,
        failed_intents=len(results) - passed_count,
        prompt_injected_restaurants=prompt_injected,
        closed_restaurants=closed_count,
        results=results,
    )

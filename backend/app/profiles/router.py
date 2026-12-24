from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user
from app.auth.schemas import DietType
from app.auth.service import normalize_allergens
from app.core.db import get_db
from app.models.user import User

router = APIRouter(prefix="/api/profile", tags=["profile"])


class ProfileResponse(BaseModel):
    user_id: str
    email: str
    full_name: str
    diet: DietType
    allergens: list[str]
    city: str
    budget_inr: int | None
    default_address: str | None


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=160)
    diet: DietType | None = None
    allergens: list[str] | None = None
    city: str | None = Field(default=None, min_length=1, max_length=80)
    budget_inr: int | None = Field(default=None, ge=0)
    default_address: str | None = Field(default=None, max_length=255)


def _to_response(user: User) -> ProfileResponse:
    profile = user.profile
    return ProfileResponse(
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        diet=profile.diet,  # type: ignore[arg-type]
        allergens=list(profile.allergens),
        city=profile.city,
        budget_inr=profile.budget_inr,
        default_address=profile.default_address,
    )


@router.get("", response_model=ProfileResponse)
def get_profile(current_user: User = Depends(get_current_user)) -> ProfileResponse:
    return _to_response(current_user)


@router.put("", response_model=ProfileResponse)
def update_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProfileResponse:
    profile = current_user.profile
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.diet is not None:
        profile.diet = payload.diet
    if payload.allergens is not None:
        profile.allergens = normalize_allergens(payload.allergens)
    if payload.city is not None:
        profile.city = payload.city.strip()
    if payload.budget_inr is not None:
        profile.budget_inr = payload.budget_inr
    if payload.default_address is not None:
        profile.default_address = payload.default_address.strip()

    db.commit()
    db.refresh(current_user)
    return _to_response(current_user)

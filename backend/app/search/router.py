from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.auth.service import authenticate_bearer_token
from app.core.db import get_db
from app.core.errors import AuthenticationError
from app.models.user import UserProfile
from app.search.service import SearchResponse, search_restaurants

router = APIRouter(prefix="/api/restaurants", tags=["search"])


def _optional_profile(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> UserProfile | None:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    try:
        return authenticate_bearer_token(db, parts[1].strip()).profile
    except AuthenticationError:
        return None


@router.get("", response_model=SearchResponse)
def list_or_search_restaurants(
    q: str | None = Query(default=None),
    city: str | None = Query(default=None),
    cuisine: str | None = Query(default=None),
    diet: str | None = Query(default=None),
    max_price: int | None = Query(default=None, ge=0),
    max_eta: int | None = Query(default=None, ge=1),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    price_band: int | None = Query(default=None, ge=1, le=4),
    open_only: bool = Query(default=True),
    limit: int = Query(default=20, ge=1, le=120),
    user_lat: float | None = Query(default=None),
    user_lng: float | None = Query(default=None),
    profile: UserProfile | None = Depends(_optional_profile),
    db: Session = Depends(get_db),
) -> SearchResponse:
    return search_restaurants(
        db,
        query=q,
        city=city,
        cuisine=cuisine,
        diet=diet,
        max_price=max_price,
        max_eta_minutes=max_eta,
        min_rating=min_rating,
        price_band=price_band,
        open_only=open_only,
        profile=profile,
        user_lat=user_lat,
        user_lng=user_lng,
        limit=limit,
    )

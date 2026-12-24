from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.auth.service import authenticate_bearer_token
from app.core.db import get_db
from app.core.errors import AuthenticationError
from app.menus.service import MenuResponse, get_menu_for_restaurant
from app.models.user import UserProfile

router = APIRouter(prefix="/api/restaurants", tags=["menus"])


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
        user = authenticate_bearer_token(db, parts[1].strip())
        return user.profile
    except AuthenticationError:
        return None


@router.get("/{restaurant_id}/menu", response_model=MenuResponse)
def get_menu(
    restaurant_id: str,
    only_safe: bool = Query(default=False),
    max_price: int | None = Query(default=None, ge=0),
    min_spice: int | None = Query(default=None, ge=0, le=5),
    max_spice: int | None = Query(default=None, ge=0, le=5),
    user_lat: float | None = Query(default=None),
    user_lng: float | None = Query(default=None),
    profile: UserProfile | None = Depends(_optional_profile),
    db: Session = Depends(get_db),
) -> MenuResponse:
    return get_menu_for_restaurant(
        db,
        restaurant_id,
        profile=profile,
        only_safe=only_safe,
        max_price=max_price,
        min_spice=min_spice,
        max_spice=max_spice,
        user_lat=user_lat,
        user_lng=user_lng,
    )

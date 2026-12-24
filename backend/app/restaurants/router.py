from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.restaurants.service import (
    RestaurantDTO,
    get_restaurant_detail,
    list_cities,
    list_cuisines,
)

router = APIRouter(prefix="/api/restaurants", tags=["restaurants"])


@router.get("/meta/filters")
def get_filter_options(db: Session = Depends(get_db)) -> dict[str, list[str]]:
    return {
        "cities": list_cities(db),
        "cuisines": list_cuisines(db),
    }


@router.get("/{restaurant_id}", response_model=RestaurantDTO)
def get_restaurant(
    restaurant_id: str,
    user_lat: float | None = Query(default=None),
    user_lng: float | None = Query(default=None),
    db: Session = Depends(get_db),
) -> RestaurantDTO:
    return get_restaurant_detail(db, restaurant_id, user_lat=user_lat, user_lng=user_lng)

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.guardrails.service import contains_prompt_injection, sanitize_untrusted_text
from app.models.restaurant import Restaurant
from app.search.eta import calculate_delivery_eta_minutes, haversine_km, resolve_user_coords


class RestaurantDTO(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    description: str
    raw_description_flagged: bool
    lat: float
    lng: float
    rating: float
    open_hours: str
    is_open: bool
    price_band: int
    distance_km: float | None = None
    estimated_eta_minutes: int | None = None


def serialize_restaurant(
    restaurant: Restaurant,
    *,
    user_lat: float | None = None,
    user_lng: float | None = None,
    avg_prep_minutes: int = 16,
) -> RestaurantDTO:
    flagged = contains_prompt_injection(restaurant.description)
    distance_km: float | None = None
    eta_minutes: int | None = None
    if user_lat is not None and user_lng is not None:
        distance_km = round(haversine_km(restaurant.lat, restaurant.lng, user_lat, user_lng), 2)
        eta_minutes = calculate_delivery_eta_minutes(
            avg_prep_minutes, restaurant.lat, restaurant.lng, user_lat, user_lng
        )

    return RestaurantDTO(
        id=restaurant.id,
        name=restaurant.name,
        city=restaurant.city,
        cuisine=restaurant.cuisine,
        description=sanitize_untrusted_text(restaurant.description),
        raw_description_flagged=flagged,
        lat=restaurant.lat,
        lng=restaurant.lng,
        rating=restaurant.rating,
        open_hours=restaurant.open_hours,
        is_open=restaurant.is_open,
        price_band=restaurant.price_band,
        distance_km=distance_km,
        estimated_eta_minutes=eta_minutes,
    )


def get_restaurant_or_404(session: Session, restaurant_id: str) -> Restaurant:
    restaurant = session.get(Restaurant, restaurant_id)
    if restaurant is None:
        raise NotFoundError(
            f"Restaurant '{restaurant_id}' not found.",
            error_code="RESTAURANT_NOT_FOUND",
        )
    return restaurant


def list_cities(session: Session) -> list[str]:
    return sorted(session.scalars(select(Restaurant.city).distinct()).all())


def list_cuisines(session: Session) -> list[str]:
    return sorted(session.scalars(select(Restaurant.cuisine).distinct()).all())


def get_restaurant_detail(
    session: Session,
    restaurant_id: str,
    *,
    city: str | None = None,
    user_lat: float | None = None,
    user_lng: float | None = None,
) -> RestaurantDTO:
    restaurant = get_restaurant_or_404(session, restaurant_id)
    ulat, ulng = resolve_user_coords(city or restaurant.city, user_lat, user_lng)
    return serialize_restaurant(restaurant, user_lat=ulat, user_lng=ulng)

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.guardrails.service import find_conflicting_allergens, is_dish_allowed_for_diet
from app.models.restaurant import Dish, Restaurant
from app.models.user import UserProfile
from app.restaurants.service import RestaurantDTO, serialize_restaurant
from app.search.eta import calculate_delivery_eta_minutes, resolve_user_coords


class SearchResultItem(BaseModel):
    restaurant: RestaurantDTO
    matching_safe_dishes: int
    min_price_inr: int | None = None
    best_eta_minutes: int | None = None


class SearchResponse(BaseModel):
    results: list[SearchResultItem]
    total: int


def search_restaurants(
    session: Session,
    *,
    query: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    diet: str | None = None,
    allergens: list[str] | None = None,
    max_price: int | None = None,
    max_eta_minutes: int | None = None,
    min_rating: float | None = None,
    open_only: bool = True,
    price_band: int | None = None,
    profile: UserProfile | None = None,
    user_lat: float | None = None,
    user_lng: float | None = None,
    limit: int = 20,
) -> SearchResponse:
    effective_city = city or (profile.city if profile else None)
    effective_diet = diet or (profile.diet if profile else None)
    effective_allergens = (
        allergens if allergens is not None else (list(profile.allergens) if profile else [])
    )
    ulat, ulng = resolve_user_coords(effective_city, user_lat, user_lng)

    stmt = select(Restaurant)
    if effective_city:
        stmt = stmt.where(Restaurant.city.ilike(effective_city.strip()))
    if cuisine:
        stmt = stmt.where(Restaurant.cuisine.ilike(f"%{cuisine.strip()}%"))
    if min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= min_rating)
    if price_band is not None:
        stmt = stmt.where(Restaurant.price_band == price_band)
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))

    restaurants = list(session.scalars(stmt).all())
    if not restaurants:
        return SearchResponse(results=[], total=0)

    rest_ids = [r.id for r in restaurants]
    all_dishes = list(
        session.scalars(select(Dish).where(Dish.restaurant_id.in_(rest_ids))).all()
    )
    dishes_by_rest: dict[str, list[Dish]] = {}
    for dish in all_dishes:
        dishes_by_rest.setdefault(dish.restaurant_id, []).append(dish)

    q_lower = query.strip().lower() if query and query.strip() else None
    results: list[SearchResultItem] = []

    for rest in restaurants:
        dishes = dishes_by_rest.get(rest.id, [])
        safe_dishes: list[Dish] = []
        for dish in dishes:
            if effective_diet and not is_dish_allowed_for_diet(dish, effective_diet):
                continue
            if effective_allergens and find_conflicting_allergens(dish, effective_allergens):
                continue
            if max_price is not None and dish.price > max_price:
                continue
            if q_lower:
                rest_match = (
                    q_lower in rest.name.lower() or q_lower in rest.cuisine.lower()
                )
                dish_match = q_lower in dish.name.lower()
                if not (rest_match or dish_match):
                    continue
            safe_dishes.append(dish)

        if not safe_dishes:
            continue

        etas = [
            calculate_delivery_eta_minutes(d.prep_minutes, rest.lat, rest.lng, ulat, ulng)
            for d in safe_dishes
        ]
        best_eta = min(etas)
        if max_eta_minutes is not None and best_eta > max_eta_minutes:
            continue

        avg_prep = round(sum(d.prep_minutes for d in safe_dishes) / len(safe_dishes))
        dto = serialize_restaurant(rest, user_lat=ulat, user_lng=ulng, avg_prep_minutes=avg_prep)
        results.append(
            SearchResultItem(
                restaurant=dto,
                matching_safe_dishes=len(safe_dishes),
                min_price_inr=min(d.price for d in safe_dishes),
                best_eta_minutes=best_eta,
            )
        )

    results.sort(
        key=lambda item: (
            -item.restaurant.rating,
            item.best_eta_minutes if item.best_eta_minutes is not None else 999,
        )
    )
    limited = results[: max(1, min(limit, 120))]
    return SearchResponse(results=limited, total=len(results))

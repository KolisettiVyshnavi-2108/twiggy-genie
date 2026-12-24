from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.guardrails.service import find_conflicting_allergens, is_dish_allowed_for_diet
from app.models.restaurant import Dish
from app.models.user import UserProfile
from app.restaurants.service import RestaurantDTO, get_restaurant_or_404, serialize_restaurant
from app.search.eta import calculate_delivery_eta_minutes, resolve_user_coords


class DishDTO(BaseModel):
    id: str
    restaurant_id: str
    name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: int
    prep_minutes: int
    rating: float
    safe_for_profile: bool = True
    blocked_reasons: list[str] = []
    estimated_eta_minutes: int | None = None


class MenuResponse(BaseModel):
    restaurant: RestaurantDTO
    dishes: list[DishDTO]
    total_dishes: int


def get_dish_or_404(session: Session, dish_id: str) -> Dish:
    dish = session.get(Dish, dish_id)
    if dish is None:
        raise NotFoundError(f"Dish '{dish_id}' not found.", error_code="DISH_NOT_FOUND")
    return dish


def get_menu_for_restaurant(
    session: Session,
    restaurant_id: str,
    *,
    profile: UserProfile | None = None,
    only_safe: bool = False,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    user_lat: float | None = None,
    user_lng: float | None = None,
) -> MenuResponse:
    restaurant = get_restaurant_or_404(session, restaurant_id)
    city = profile.city if profile else restaurant.city
    ulat, ulng = resolve_user_coords(city, user_lat, user_lng)

    query = select(Dish).where(Dish.restaurant_id == restaurant_id).order_by(Dish.id.asc())
    dishes = list(session.scalars(query).all())

    avg_prep = round(sum(d.prep_minutes for d in dishes) / len(dishes)) if dishes else 16
    rest_dto = serialize_restaurant(
        restaurant, user_lat=ulat, user_lng=ulng, avg_prep_minutes=avg_prep
    )

    items: list[DishDTO] = []
    for dish in dishes:
        if max_price is not None and dish.price > max_price:
            continue
        if min_spice is not None and dish.spice_level < min_spice:
            continue
        if max_spice is not None and dish.spice_level > max_spice:
            continue

        blocked_reasons: list[str] = []
        if profile is not None:
            if not is_dish_allowed_for_diet(dish, profile.diet):
                blocked_reasons.append(f"Violates '{profile.diet}' diet")
            conflicts = find_conflicting_allergens(dish, list(profile.allergens or []))
            if conflicts:
                blocked_reasons.append(f"Contains allergen(s): {', '.join(conflicts)}")

        safe = len(blocked_reasons) == 0
        if only_safe and not safe:
            continue

        eta = calculate_delivery_eta_minutes(
            dish.prep_minutes, restaurant.lat, restaurant.lng, ulat, ulng
        )
        items.append(
            DishDTO(
                id=dish.id,
                restaurant_id=dish.restaurant_id,
                name=dish.name,
                veg_type=dish.veg_type,
                jain_friendly=dish.jain_friendly,
                spice_level=dish.spice_level,
                allergens=list(dish.allergens or []),
                price=dish.price,
                prep_minutes=dish.prep_minutes,
                rating=dish.rating,
                safe_for_profile=safe,
                blocked_reasons=blocked_reasons,
                estimated_eta_minutes=eta,
            )
        )

    return MenuResponse(restaurant=rest_dto, dishes=items, total_dishes=len(items))

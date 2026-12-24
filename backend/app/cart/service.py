from uuid import uuid4

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError
from app.guardrails.service import assert_dish_safe_for_profile, assert_restaurant_open
from app.menus.service import get_dish_or_404
from app.models.cart import Cart, CartItem
from app.models.restaurant import Dish, Restaurant
from app.models.user import User
from app.restaurants.service import get_restaurant_or_404
from app.search.eta import calculate_delivery_eta_minutes, resolve_user_coords


class CartItemDTO(BaseModel):
    dish_id: str
    dish_name: str
    veg_type: str
    jain_friendly: bool
    allergens: list[str]
    quantity: int
    unit_price_inr: int
    line_total_inr: int


class CartResponse(BaseModel):
    cart_id: str
    user_id: str
    restaurant_id: str | None
    restaurant_name: str | None
    version: int
    items: list[CartItemDTO]
    item_count: int
    subtotal_inr: int
    delivery_fee_inr: int
    taxes_inr: int
    total_inr: int
    estimated_eta_minutes: int | None


def compute_totals(subtotal_inr: int) -> tuple[int, int, int]:
    """Return (delivery_fee_inr, taxes_inr, total_inr)."""
    if subtotal_inr <= 0:
        return 0, 0, 0
    delivery_fee = 0 if subtotal_inr >= 500 else 35
    taxes = round(subtotal_inr * 0.05)
    return delivery_fee, taxes, subtotal_inr + delivery_fee + taxes


def get_or_create_cart(session: Session, user: User) -> Cart:
    cart = session.scalar(select(Cart).where(Cart.user_id == user.id))
    if cart is None:
        cart = Cart(id=f"crt_{uuid4().hex[:16]}", user_id=user.id, restaurant_id=None, version=1)
        session.add(cart)
        session.flush()
    return cart


def serialize_cart(
    session: Session,
    cart: Cart,
    user: User,
    *,
    user_lat: float | None = None,
    user_lng: float | None = None,
) -> CartResponse:
    items = list(cart.items)
    dish_ids = [item.dish_id for item in items]
    dishes_map: dict[str, Dish] = {}
    if dish_ids:
        dishes_map = {
            d.id: d for d in session.scalars(select(Dish).where(Dish.id.in_(dish_ids))).all()
        }

    item_dtos: list[CartItemDTO] = []
    subtotal = 0
    max_prep = 0
    item_count = 0

    for item in items:
        dish = dishes_map.get(item.dish_id)
        if dish is None:
            continue
        line_total = item.unit_price_inr * item.quantity
        subtotal += line_total
        item_count += item.quantity
        max_prep = max(max_prep, dish.prep_minutes)
        item_dtos.append(
            CartItemDTO(
                dish_id=dish.id,
                dish_name=dish.name,
                veg_type=dish.veg_type,
                jain_friendly=dish.jain_friendly,
                allergens=list(dish.allergens or []),
                quantity=item.quantity,
                unit_price_inr=item.unit_price_inr,
                line_total_inr=line_total,
            )
        )

    delivery_fee, taxes, total = compute_totals(subtotal)

    restaurant_name: str | None = None
    eta_minutes: int | None = None
    if cart.restaurant_id:
        restaurant = session.get(Restaurant, cart.restaurant_id)
        if restaurant is not None:
            restaurant_name = restaurant.name
            if item_dtos:
                ulat, ulng = resolve_user_coords(user.profile.city, user_lat, user_lng)
                eta_minutes = calculate_delivery_eta_minutes(
                    max_prep, restaurant.lat, restaurant.lng, ulat, ulng
                )

    return CartResponse(
        cart_id=cart.id,
        user_id=cart.user_id,
        restaurant_id=cart.restaurant_id,
        restaurant_name=restaurant_name,
        version=cart.version,
        items=item_dtos,
        item_count=item_count,
        subtotal_inr=subtotal,
        delivery_fee_inr=delivery_fee,
        taxes_inr=taxes,
        total_inr=total,
        estimated_eta_minutes=eta_minutes,
    )


def view_cart(session: Session, user: User) -> CartResponse:
    cart = get_or_create_cart(session, user)
    session.commit()
    return serialize_cart(session, cart, user)


def add_item_to_cart(
    session: Session,
    user: User,
    *,
    dish_id: str,
    quantity: int = 1,
    clear_existing: bool = False,
) -> CartResponse:
    if quantity < 1 or quantity > 25:
        raise ConflictError("Quantity must be between 1 and 25.", error_code="INVALID_QUANTITY")

    dish = get_dish_or_404(session, dish_id)
    restaurant = get_restaurant_or_404(session, dish.restaurant_id)

    # Strict backend guardrails enforced before any cart mutation
    assert_restaurant_open(restaurant)
    assert_dish_safe_for_profile(dish, user.profile)

    cart = get_or_create_cart(session, user)
    if cart.restaurant_id and cart.restaurant_id != restaurant.id and cart.items:
        if not clear_existing:
            raise ConflictError(
                f"Your cart already contains items from restaurant '{cart.restaurant_id}'. "
                "Clear your cart or pass clear_existing=true to switch restaurants.",
                error_code="DIFFERENT_RESTAURANT",
                details={
                    "cart_restaurant_id": cart.restaurant_id,
                    "requested_restaurant_id": restaurant.id,
                },
            )
        cart.items.clear()
        session.flush()

    cart.restaurant_id = restaurant.id
    existing_item = next((i for i in cart.items if i.dish_id == dish.id), None)
    if existing_item is not None:
        existing_item.quantity += quantity
        existing_item.unit_price_inr = dish.price
    else:
        cart.items.append(
            CartItem(
                cart_id=cart.id,
                dish_id=dish.id,
                quantity=quantity,
                unit_price_inr=dish.price,
            )
        )

    cart.version += 1
    session.commit()
    session.refresh(cart)
    return serialize_cart(session, cart, user)


def update_cart_item_quantity(
    session: Session,
    user: User,
    *,
    dish_id: str,
    quantity: int,
) -> CartResponse:
    cart = get_or_create_cart(session, user)
    item = next((i for i in cart.items if i.dish_id == dish_id), None)
    if item is None:
        raise NotFoundError(f"Dish '{dish_id}' is not in your cart.", error_code="ITEM_NOT_IN_CART")

    if quantity <= 0:
        session.delete(item)
        session.flush()
        if not cart.items:
            cart.restaurant_id = None
    else:
        item.quantity = min(quantity, 25)

    cart.version += 1
    session.commit()
    session.refresh(cart)
    return serialize_cart(session, cart, user)


def remove_cart_item(session: Session, user: User, *, dish_id: str) -> CartResponse:
    return update_cart_item_quantity(session, user, dish_id=dish_id, quantity=0)


def clear_cart(session: Session, user: User) -> CartResponse:
    cart = get_or_create_cart(session, user)
    cart.items.clear()
    cart.restaurant_id = None
    cart.version += 1
    session.commit()
    session.refresh(cart)
    return serialize_cart(session, cart, user)

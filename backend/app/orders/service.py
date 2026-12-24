from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cart.service import CartResponse, get_or_create_cart, serialize_cart
from app.config import get_settings
from app.core.errors import ConflictError, GuardrailViolationError, NotFoundError
from app.core.security import generate_confirmation_id
from app.guardrails.service import (
    assert_dish_safe_for_profile,
    assert_resource_owner,
    assert_restaurant_open,
    requires_high_value_confirmation,
)
from app.lifecycle.service import advance_order_lifecycle, can_cancel, record_status_event
from app.models.order import Order, OrderConfirmation, OrderItem
from app.models.restaurant import Dish, Restaurant
from app.models.user import User


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


class OrderPreviewResponse(BaseModel):
    confirmation_id: str
    cart_version: int
    expires_at: datetime
    requires_high_value_ack: bool
    high_value_threshold_inr: int
    cart: CartResponse
    message: str


class OrderItemDTO(BaseModel):
    dish_id: str
    dish_name: str
    quantity: int
    unit_price_inr: int
    line_total_inr: int


class OrderEventDTO(BaseModel):
    status: str
    note: str
    created_at: datetime


class OrderResponse(BaseModel):
    id: str
    user_id: str
    restaurant_id: str
    restaurant_name: str
    confirmation_id: str
    status: str
    subtotal_inr: int
    delivery_fee_inr: int
    taxes_inr: int
    total_inr: int
    eta_minutes: int
    delivery_address: str
    created_at: datetime
    updated_at: datetime
    items: list[OrderItemDTO]
    events: list[OrderEventDTO]


def _serialize_order(session: Session, order: Order) -> OrderResponse:
    restaurant = session.get(Restaurant, order.restaurant_id)
    rest_name = restaurant.name if restaurant else order.restaurant_id
    return OrderResponse(
        id=order.id,
        user_id=order.user_id,
        restaurant_id=order.restaurant_id,
        restaurant_name=rest_name,
        confirmation_id=order.confirmation_id,
        status=order.status,
        subtotal_inr=order.subtotal_inr,
        delivery_fee_inr=order.delivery_fee_inr,
        taxes_inr=order.taxes_inr,
        total_inr=order.total_inr,
        eta_minutes=order.eta_minutes,
        delivery_address=order.delivery_address,
        created_at=_ensure_utc(order.created_at),
        updated_at=_ensure_utc(order.updated_at),
        items=[
            OrderItemDTO(
                dish_id=item.dish_id,
                dish_name=item.dish_name,
                quantity=item.quantity,
                unit_price_inr=item.unit_price_inr,
                line_total_inr=item.unit_price_inr * item.quantity,
            )
            for item in order.items
        ],
        events=[
            OrderEventDTO(
                status=event.status,
                note=event.note,
                created_at=_ensure_utc(event.created_at),
            )
            for event in sorted(order.events, key=lambda e: e.id or 0)
        ],
    )


def _validate_cart_for_checkout(session: Session, user: User) -> tuple[Restaurant, CartResponse]:
    cart = get_or_create_cart(session, user)
    if not cart.items or not cart.restaurant_id:
        raise ConflictError("Your cart is empty.", error_code="EMPTY_CART")

    restaurant = session.get(Restaurant, cart.restaurant_id)
    if restaurant is None:
        raise NotFoundError("Restaurant for this cart no longer exists.", error_code="RESTAURANT_NOT_FOUND")
    assert_restaurant_open(restaurant)

    for item in cart.items:
        dish = session.get(Dish, item.dish_id)
        if dish is None:
            raise NotFoundError(f"Dish '{item.dish_id}' no longer exists.", error_code="DISH_NOT_FOUND")
        assert_dish_safe_for_profile(dish, user.profile)

    summary = serialize_cart(session, cart, user)
    return restaurant, summary


def preview_order(session: Session, user: User) -> OrderPreviewResponse:
    """Validate cart and issue a backend-owned confirmation ID bound to user + cart version."""
    settings = get_settings()
    _restaurant, summary = _validate_cart_for_checkout(session, user)

    needs_high_value = requires_high_value_confirmation(summary.total_inr)
    expires_at = datetime.now(UTC) + timedelta(seconds=settings.confirmation_ttl_seconds)

    confirmation = OrderConfirmation(
        id=generate_confirmation_id(),
        user_id=user.id,
        cart_id=summary.cart_id,
        cart_version=summary.version,
        total_inr=summary.total_inr,
        requires_high_value_ack=needs_high_value,
        high_value_acknowledged=False,
        expires_at=expires_at,
    )
    session.add(confirmation)
    session.commit()

    threshold = settings.high_value_order_threshold_inr
    message = (
        f"This order totals ₹{summary.total_inr} (above ₹{threshold}). "
        "Please provide explicit high-value confirmation before placing the order."
        if needs_high_value
        else f"Order preview ready (₹{summary.total_inr}). Confirm with ID {confirmation.id} to place."
    )
    return OrderPreviewResponse(
        confirmation_id=confirmation.id,
        cart_version=confirmation.cart_version,
        expires_at=expires_at,
        requires_high_value_ack=needs_high_value,
        high_value_threshold_inr=threshold,
        cart=summary,
        message=message,
    )


def place_order(
    session: Session,
    user: User,
    *,
    confirmation_id: str | None,
    delivery_address: str | None = None,
    confirm_high_value: bool = False,
) -> OrderResponse:
    """Place an order only with a valid, unexpired, unused, matching confirmation ID."""
    if not confirmation_id or not confirmation_id.strip():
        raise GuardrailViolationError(
            "A valid confirmation_id from preview_order is required before placing an order.",
            error_code="CONFIRMATION_REQUIRED",
        )

    confirmation = session.get(OrderConfirmation, confirmation_id.strip())
    if confirmation is None:
        raise GuardrailViolationError(
            "Invalid confirmation_id.",
            error_code="CONFIRMATION_INVALID",
        )

    assert_resource_owner(confirmation.user_id, user.id, "confirmation")

    if confirmation.used_at is not None:
        raise ConflictError(
            "This confirmation_id has already been used.",
            error_code="CONFIRMATION_REUSED",
        )

    now = datetime.now(UTC)
    if _ensure_utc(confirmation.expires_at) <= now:
        raise GuardrailViolationError(
            "This confirmation_id has expired. Please preview your order again.",
            error_code="CONFIRMATION_EXPIRED",
        )

    cart = get_or_create_cart(session, user)
    if confirmation.cart_id != cart.id or confirmation.cart_version != cart.version:
        raise ConflictError(
            "Your cart has changed since this confirmation was issued. Please preview again.",
            error_code="CONFIRMATION_MISMATCH",
        )

    restaurant, summary = _validate_cart_for_checkout(session, user)
    if summary.total_inr != confirmation.total_inr:
        raise ConflictError(
            "Order total has changed since preview. Please preview again.",
            error_code="CONFIRMATION_TOTAL_MISMATCH",
        )

    if confirmation.requires_high_value_ack and not confirm_high_value:
        threshold = get_settings().high_value_order_threshold_inr
        raise GuardrailViolationError(
            f"Order total (₹{summary.total_inr}) exceeds ₹{threshold}. "
            "Explicit confirm_high_value=true approval is required.",
            error_code="HIGH_VALUE_CONFIRMATION_REQUIRED",
            details={"total_inr": summary.total_inr, "threshold_inr": threshold},
        )

    confirmation.used_at = now
    confirmation.high_value_acknowledged = bool(confirm_high_value)

    address = (delivery_address or user.profile.default_address or f"{user.profile.city} Address").strip()
    order = Order(
        id=f"ord_{uuid4().hex[:16]}",
        user_id=user.id,
        restaurant_id=restaurant.id,
        confirmation_id=confirmation.id,
        status="confirmed",
        subtotal_inr=summary.subtotal_inr,
        delivery_fee_inr=summary.delivery_fee_inr,
        taxes_inr=summary.taxes_inr,
        total_inr=summary.total_inr,
        eta_minutes=summary.estimated_eta_minutes or 30,
        delivery_address=address,
    )
    session.add(order)
    session.flush()

    for item in summary.items:
        session.add(
            OrderItem(
                order_id=order.id,
                dish_id=item.dish_id,
                dish_name=item.dish_name,
                quantity=item.quantity,
                unit_price_inr=item.unit_price_inr,
            )
        )

    record_status_event(order, "confirmed")

    # Clear cart and bump version so confirmation cannot match any future state
    cart.items.clear()
    cart.restaurant_id = None
    cart.version += 1

    session.commit()
    session.refresh(order)
    return _serialize_order(session, order)


def list_user_orders(session: Session, user: User) -> list[OrderResponse]:
    stmt = select(Order).where(Order.user_id == user.id).order_by(Order.created_at.desc())
    orders = list(session.scalars(stmt).all())
    return [_serialize_order(session, order) for order in orders]


def get_order_for_user(session: Session, user: User, order_id: str) -> OrderResponse:
    order = session.get(Order, order_id)
    if order is None:
        raise NotFoundError(f"Order '{order_id}' not found.", error_code="ORDER_NOT_FOUND")
    assert_resource_owner(order.user_id, user.id, "order")
    return _serialize_order(session, order)


def cancel_order_for_user(session: Session, user: User, order_id: str) -> OrderResponse:
    order = session.get(Order, order_id)
    if order is None:
        raise NotFoundError(f"Order '{order_id}' not found.", error_code="ORDER_NOT_FOUND")
    assert_resource_owner(order.user_id, user.id, "order")
    if not can_cancel(order.status):
        raise ConflictError(
            f"Order '{order_id}' cannot be cancelled while in status '{order.status}'.",
            error_code="ORDER_NOT_CANCELLABLE",
        )
    record_status_event(order, "cancelled")
    session.commit()
    session.refresh(order)
    return _serialize_order(session, order)


def advance_order_for_user(session: Session, user: User, order_id: str) -> OrderResponse:
    order = session.get(Order, order_id)
    if order is None:
        raise NotFoundError(f"Order '{order_id}' not found.", error_code="ORDER_NOT_FOUND")
    assert_resource_owner(order.user_id, user.id, "order")
    advance_order_lifecycle(order)
    session.commit()
    session.refresh(order)
    return _serialize_order(session, order)

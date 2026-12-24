from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user
from app.core.db import get_db
from app.models.user import User
from app.orders.service import (
    OrderPreviewResponse,
    OrderResponse,
    advance_order_for_user,
    cancel_order_for_user,
    get_order_for_user,
    list_user_orders,
    place_order,
    preview_order,
)

router = APIRouter(prefix="/api/orders", tags=["orders"])


class PlaceOrderRequest(BaseModel):
    confirmation_id: str | None = Field(default=None)
    delivery_address: str | None = Field(default=None, max_length=255)
    confirm_high_value: bool = False


@router.get("", response_model=list[OrderResponse])
def get_order_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OrderResponse]:
    return list_user_orders(db, current_user)


@router.post("/preview", response_model=OrderPreviewResponse)
def create_order_preview(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderPreviewResponse:
    return preview_order(db, current_user)


@router.post("", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
def submit_order(
    payload: PlaceOrderRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    return place_order(
        db,
        current_user,
        confirmation_id=payload.confirmation_id,
        delivery_address=payload.delivery_address,
        confirm_high_value=payload.confirm_high_value,
    )


@router.get("/{order_id}", response_model=OrderResponse)
def track_order(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    return get_order_for_user(db, current_user, order_id)


@router.post("/{order_id}/cancel", response_model=OrderResponse)
def cancel_order(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    return cancel_order_for_user(db, current_user, order_id)


@router.post("/{order_id}/advance", response_model=OrderResponse)
def advance_order(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    """Advance simulated order lifecycle status by one step."""
    return advance_order_for_user(db, current_user, order_id)

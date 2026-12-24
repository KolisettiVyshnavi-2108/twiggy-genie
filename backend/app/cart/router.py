from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user
from app.cart.service import (
    CartResponse,
    add_item_to_cart,
    clear_cart,
    remove_cart_item,
    update_cart_item_quantity,
    view_cart,
)
from app.core.db import get_db
from app.models.user import User

router = APIRouter(prefix="/api/cart", tags=["cart"])


class AddToCartRequest(BaseModel):
    dish_id: str = Field(..., min_length=1)
    quantity: int = Field(default=1, ge=1, le=25)
    clear_existing: bool = False


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(..., ge=0, le=25)


@router.get("", response_model=CartResponse)
def get_cart(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartResponse:
    return view_cart(db, current_user)


@router.post("/items", response_model=CartResponse)
def add_cart_item(
    payload: AddToCartRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartResponse:
    return add_item_to_cart(
        db,
        current_user,
        dish_id=payload.dish_id,
        quantity=payload.quantity,
        clear_existing=payload.clear_existing,
    )


@router.patch("/items/{dish_id}", response_model=CartResponse)
def patch_cart_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartResponse:
    return update_cart_item_quantity(
        db,
        current_user,
        dish_id=dish_id,
        quantity=payload.quantity,
    )


@router.delete("/items/{dish_id}", response_model=CartResponse)
def delete_cart_item(
    dish_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartResponse:
    return remove_cart_item(db, current_user, dish_id=dish_id)


@router.delete("", response_model=CartResponse)
def empty_cart(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartResponse:
    return clear_cart(db, current_user)

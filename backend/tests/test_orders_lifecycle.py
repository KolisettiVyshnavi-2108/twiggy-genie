from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.orm import Session

from app.dataset.importer import import_dataset_from_dir
from app.models.order import OrderConfirmation
from app.models.restaurant import Dish, Restaurant
from tests.conftest import DATASET_DIR


@pytest.fixture()
def seeded_db(db_session: Session) -> Session:
    import_dataset_from_dir(db_session, DATASET_DIR, dry_run=False)
    return db_session


def _safe_open_dish(db: Session, *, veg_type: str = "veg", min_price: int = 0) -> Dish:
    dish = (
        db.query(Dish)
        .join(Restaurant)
        .filter(
            Restaurant.is_open.is_(True),
            Dish.veg_type == veg_type,
            Dish.price >= min_price,
        )
        .first()
    )
    assert dish is not None
    return dish


@pytest.mark.asyncio
async def test_confirmation_lifecycle_and_replay_expiry_mismatch_rejection(
    client: AsyncClient, seeded_db: Session
) -> None:
    dish = _safe_open_dish(seeded_db, veg_type="veg", min_price=150)

    tok_a = (
        await client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru"})
    ).json()["token"]
    tok_b = (
        await client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru"})
    ).json()["token"]
    headers_a = {"Authorization": f"Bearer {tok_a}"}
    headers_b = {"Authorization": f"Bearer {tok_b}"}

    # Add dish
    add = await client.post("/api/cart/items", headers=headers_a, json={"dish_id": dish.id, "quantity": 1})
    assert add.status_code == 200
    assert add.json()["version"] == 2

    # Missing & invalid confirmation IDs rejected
    assert (await client.post("/api/orders", headers=headers_a, json={})).status_code == 422
    assert (
        await client.post("/api/orders", headers=headers_a, json={"confirmation_id": "cfm_fake"})
    ).status_code == 422

    # Preview generates confirmation bound to cart v2
    prev1 = await client.post("/api/orders/preview", headers=headers_a)
    assert prev1.status_code == 200
    cfm1 = prev1.json()["confirmation_id"]

    # Mutate cart -> old confirmation becomes mismatched
    await client.patch(f"/api/cart/items/{dish.id}", headers=headers_a, json={"quantity": 2})
    mismatch = await client.post("/api/orders", headers=headers_a, json={"confirmation_id": cfm1})
    assert mismatch.status_code == 409
    assert mismatch.json()["error"] == "CONFIRMATION_MISMATCH"

    # Expired confirmation rejected
    prev2 = await client.post("/api/orders/preview", headers=headers_a)
    cfm2 = prev2.json()["confirmation_id"]
    rec = seeded_db.get(OrderConfirmation, cfm2)
    assert rec is not None
    rec.expires_at = datetime.now(UTC) - timedelta(seconds=10)
    seeded_db.commit()
    expired = await client.post("/api/orders", headers=headers_a, json={"confirmation_id": cfm2})
    assert expired.status_code == 422
    assert expired.json()["error"] == "CONFIRMATION_EXPIRED"

    # Cross-user confirmation rejected
    prev3 = await client.post("/api/orders/preview", headers=headers_a)
    cfm3 = prev3.json()["confirmation_id"]
    cross = await client.post("/api/orders", headers=headers_b, json={"confirmation_id": cfm3})
    assert cross.status_code == 403

    # Valid order placement succeeds & clears cart
    placed = await client.post("/api/orders", headers=headers_a, json={"confirmation_id": cfm3})
    assert placed.status_code == 201
    order_id = placed.json()["id"]
    assert placed.json()["status"] == "confirmed"

    # Reused confirmation rejected
    reused = await client.post("/api/orders", headers=headers_a, json={"confirmation_id": cfm3})
    assert reused.status_code == 409
    assert reused.json()["error"] == "CONFIRMATION_REUSED"

    # Cross-user order tracking & cancel rejected
    assert (await client.get(f"/api/orders/{order_id}", headers=headers_b)).status_code == 403
    assert (await client.post(f"/api/orders/{order_id}/cancel", headers=headers_b)).status_code == 403

    # Lifecycle advance: confirmed -> preparing -> out_for_delivery -> delivered
    adv1 = await client.post(f"/api/orders/{order_id}/advance", headers=headers_a)
    assert adv1.json()["status"] == "preparing"
    adv2 = await client.post(f"/api/orders/{order_id}/advance", headers=headers_a)
    assert adv2.json()["status"] == "out_for_delivery"

    # Cannot cancel once out_for_delivery
    late_cancel = await client.post(f"/api/orders/{order_id}/cancel", headers=headers_a)
    assert late_cancel.status_code == 409

    adv3 = await client.post(f"/api/orders/{order_id}/advance", headers=headers_a)
    assert adv3.json()["status"] == "delivered"
    assert len(adv3.json()["events"]) == 4


@pytest.mark.asyncio
async def test_high_value_order_requires_explicit_acknowledgement(
    client: AsyncClient, seeded_db: Session
) -> None:
    dish = _safe_open_dish(seeded_db, veg_type="nonveg", min_price=300)
    tok = (
        await client.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Bengaluru"})
    ).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}

    qty = (2200 // dish.price) + 1
    await client.post("/api/cart/items", headers=headers, json={"dish_id": dish.id, "quantity": qty})
    prev = await client.post("/api/orders/preview", headers=headers)
    assert prev.status_code == 200
    assert prev.json()["requires_high_value_ack"] is True
    cfm_id = prev.json()["confirmation_id"]

    blocked = await client.post("/api/orders", headers=headers, json={"confirmation_id": cfm_id})
    assert blocked.status_code == 422
    assert blocked.json()["error"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"

    allowed = await client.post(
        "/api/orders",
        headers=headers,
        json={"confirmation_id": cfm_id, "confirm_high_value": True},
    )
    assert allowed.status_code == 201
    assert allowed.json()["total_inr"] > 2000


@pytest.mark.asyncio
async def test_single_restaurant_cart_conflict_and_cancel_order(
    client: AsyncClient, seeded_db: Session
) -> None:
    open_rests = seeded_db.query(Restaurant).filter(Restaurant.is_open.is_(True)).limit(2).all()
    assert len(open_rests) == 2
    d1 = seeded_db.query(Dish).filter(Dish.restaurant_id == open_rests[0].id).first()
    d2 = seeded_db.query(Dish).filter(Dish.restaurant_id == open_rests[1].id).first()
    assert d1 and d2

    tok = (
        await client.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Bengaluru"})
    ).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}

    assert (await client.post("/api/cart/items", headers=headers, json={"dish_id": d1.id})).status_code == 200
    conflict = await client.post("/api/cart/items", headers=headers, json={"dish_id": d2.id})
    assert conflict.status_code == 409

    switched = await client.post(
        "/api/cart/items",
        headers=headers,
        json={"dish_id": d2.id, "clear_existing": True},
    )
    assert switched.status_code == 200
    assert switched.json()["restaurant_id"] == open_rests[1].id

    cfm = (await client.post("/api/orders/preview", headers=headers)).json()["confirmation_id"]
    order_id = (await client.post("/api/orders", headers=headers, json={"confirmation_id": cfm})).json()["id"]
    cancelled = await client.post(f"/api/orders/{order_id}/cancel", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"

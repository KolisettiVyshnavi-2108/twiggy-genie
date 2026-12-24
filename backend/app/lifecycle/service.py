from app.core.errors import ConflictError
from app.models.order import Order, OrderEvent

ORDER_SEQUENCE: tuple[str, ...] = (
    "confirmed",
    "preparing",
    "out_for_delivery",
    "delivered",
)

CANCELLABLE_STATUSES: frozenset[str] = frozenset({"confirmed", "preparing"})

STATUS_NOTES: dict[str, str] = {
    "confirmed": "Order confirmed and sent to the restaurant.",
    "preparing": "The kitchen has started preparing your dishes.",
    "out_for_delivery": "Your delivery partner has picked up the order and is on the way.",
    "delivered": "Order delivered. Enjoy your meal!",
    "cancelled": "Order cancelled at customer request.",
}


def next_lifecycle_status(current_status: str) -> str | None:
    if current_status not in ORDER_SEQUENCE:
        return None
    idx = ORDER_SEQUENCE.index(current_status)
    if idx + 1 >= len(ORDER_SEQUENCE):
        return None
    return ORDER_SEQUENCE[idx + 1]


def can_cancel(current_status: str) -> bool:
    return current_status in CANCELLABLE_STATUSES


def record_status_event(order: Order, status: str, note: str | None = None) -> OrderEvent:
    order.status = status
    event = OrderEvent(
        order_id=order.id,
        status=status,
        note=note or STATUS_NOTES.get(status, f"Status updated to {status}."),
    )
    order.events.append(event)
    return event


def advance_order_lifecycle(order: Order) -> str:
    nxt = next_lifecycle_status(order.status)
    if nxt is None:
        raise ConflictError(
            f"Order '{order.id}' in status '{order.status}' cannot be advanced further.",
            error_code="INVALID_ORDER_TRANSITION",
        )
    record_status_event(order, nxt)
    return nxt

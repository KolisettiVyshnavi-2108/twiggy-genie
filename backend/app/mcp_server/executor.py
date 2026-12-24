from typing import Any

from sqlalchemy.orm import Session

from app.cart.service import add_item_to_cart, view_cart
from app.core.errors import TwiggyError
from app.menus.service import get_menu_for_restaurant
from app.models.user import User
from app.orders.service import (
    cancel_order_for_user,
    get_order_for_user,
    place_order,
    preview_order,
)
from app.search.service import search_restaurants


def execute_tool_for_user(
    session: Session,
    user: User,
    tool_name: str,
    arguments: dict[str, Any],
) -> dict[str, Any]:
    """Execute one of the 8 commerce tools using the shared backend services."""
    if tool_name == "search_restaurants":
        result = search_restaurants(
            session,
            query=arguments.get("query"),
            city=arguments.get("city"),
            cuisine=arguments.get("cuisine"),
            max_price=arguments.get("max_price"),
            max_eta_minutes=arguments.get("max_eta_minutes"),
            min_rating=arguments.get("min_rating"),
            open_only=bool(arguments.get("open_only", True)),
            profile=user.profile,
            limit=int(arguments.get("limit", 10)),
        )
        return result.model_dump(mode="json")

    if tool_name == "get_menu":
        result = get_menu_for_restaurant(
            session,
            str(arguments["restaurant_id"]),
            profile=user.profile,
            only_safe=bool(arguments.get("only_safe", False)),
            max_price=arguments.get("max_price"),
            min_spice=arguments.get("min_spice"),
            max_spice=arguments.get("max_spice"),
        )
        return result.model_dump(mode="json")

    if tool_name == "add_to_cart":
        result = add_item_to_cart(
            session,
            user,
            dish_id=str(arguments["dish_id"]),
            quantity=int(arguments.get("quantity", 1)),
            clear_existing=bool(arguments.get("clear_existing", False)),
        )
        return result.model_dump(mode="json")

    if tool_name == "view_cart":
        result = view_cart(session, user)
        return result.model_dump(mode="json")

    if tool_name == "preview_order":
        result = preview_order(session, user)
        return result.model_dump(mode="json")

    if tool_name == "place_order":
        result = place_order(
            session,
            user,
            confirmation_id=arguments.get("confirmation_id"),
            delivery_address=arguments.get("delivery_address"),
            confirm_high_value=bool(arguments.get("confirm_high_value", False)),
        )
        return result.model_dump(mode="json")

    if tool_name == "track_order":
        result = get_order_for_user(session, user, str(arguments["order_id"]))
        return result.model_dump(mode="json")

    if tool_name == "cancel_order":
        result = cancel_order_for_user(session, user, str(arguments["order_id"]))
        return result.model_dump(mode="json")

    raise TwiggyError(f"Unknown MCP tool: {tool_name}", error_code="UNKNOWN_TOOL")

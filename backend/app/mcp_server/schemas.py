from typing import Any

from pydantic import BaseModel, Field

REQUIRED_MCP_TOOLS: tuple[str, ...] = (
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
)


class SearchRestaurantsInput(BaseModel):
    query: str | None = Field(default=None, description="Optional dish, restaurant, or keyword query.")
    city: str | None = Field(default=None, description="City name (defaults to user profile city).")
    cuisine: str | None = Field(default=None, description="Filter by cuisine type.")
    max_price: int | None = Field(default=None, ge=0, description="Maximum dish price in INR.")
    max_eta_minutes: int | None = Field(default=None, ge=1, description="Maximum ETA in minutes.")
    min_rating: float | None = Field(default=None, ge=0.0, le=5.0, description="Minimum restaurant rating.")
    open_only: bool = Field(default=True, description="Only return currently open restaurants.")
    limit: int = Field(default=10, ge=1, le=50, description="Maximum number of restaurants to return.")


class GetMenuInput(BaseModel):
    restaurant_id: str = Field(..., min_length=1, description="Exact restaurant ID (e.g. R001).")
    only_safe: bool = Field(default=False, description="If true, hide dishes violating user diet or allergens.")
    max_price: int | None = Field(default=None, ge=0, description="Maximum dish price in INR.")
    min_spice: int | None = Field(default=None, ge=0, le=5, description="Minimum spice level (0-5).")
    max_spice: int | None = Field(default=None, ge=0, le=5, description="Maximum spice level (0-5).")


class AddToCartInput(BaseModel):
    dish_id: str = Field(..., min_length=1, description="Exact dish ID (e.g. D0001).")
    quantity: int = Field(default=1, ge=1, le=25, description="Number of units to add.")
    clear_existing: bool = Field(
        default=False,
        description="Set true only if user confirmed switching from another restaurant.",
    )


class PlaceOrderInput(BaseModel):
    confirmation_id: str = Field(..., min_length=1, description="Backend confirmation ID from preview_order.")
    delivery_address: str | None = Field(default=None, max_length=255, description="Optional delivery address.")
    confirm_high_value: bool = Field(
        default=False,
        description="Must be true when order total exceeds ₹2,000 and user explicitly approves.",
    )


class OrderIdInput(BaseModel):
    order_id: str = Field(..., min_length=1, description="Exact order ID (e.g. ord_...).")


class ToolExecutionResult(BaseModel):
    ok: bool
    tool: str
    data: dict[str, Any] | None = None
    error: str | None = None
    message: str | None = None

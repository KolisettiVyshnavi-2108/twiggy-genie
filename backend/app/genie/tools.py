from google.genai import types


def build_gemini_tools() -> list[types.Tool]:
    """Declare the exact 8 Twiggy Genie MCP tools for Gemini function calling."""
    declarations = [
        types.FunctionDeclaration(
            name="search_restaurants",
            description="Search open restaurants and safe dishes matching the user's diet, allergens, budget, and ETA.",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Dish, restaurant, or keyword query."},
                    "city": {"type": "string", "description": "City name."},
                    "cuisine": {"type": "string", "description": "Cuisine filter."},
                    "max_price": {"type": "integer", "description": "Maximum dish price in INR."},
                    "max_eta_minutes": {"type": "integer", "description": "Maximum ETA in minutes."},
                    "min_rating": {"type": "number", "description": "Minimum rating (0-5)."},
                    "open_only": {"type": "boolean", "description": "Only open restaurants."},
                    "limit": {"type": "integer", "description": "Max results (default 10)."},
                },
            },
        ),
        types.FunctionDeclaration(
            name="get_menu",
            description="Fetch a restaurant's menu annotated with diet and allergen safety.",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "restaurant_id": {"type": "string", "description": "Exact restaurant ID (e.g. R001)."},
                    "only_safe": {"type": "boolean", "description": "Hide unsafe dishes."},
                    "max_price": {"type": "integer"},
                    "min_spice": {"type": "integer"},
                    "max_spice": {"type": "integer"},
                },
                "required": ["restaurant_id"],
            },
        ),
        types.FunctionDeclaration(
            name="add_to_cart",
            description="Add a dish to the authenticated user's cart (guardrails enforced by backend).",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "dish_id": {"type": "string", "description": "Exact dish ID (e.g. D0001)."},
                    "quantity": {"type": "integer", "description": "Quantity (1-25)."},
                    "clear_existing": {
                        "type": "boolean",
                        "description": "True only when user consented to switch restaurants.",
                    },
                },
                "required": ["dish_id"],
            },
        ),
        types.FunctionDeclaration(
            name="view_cart",
            description="View the authenticated user's current cart items, totals, and version.",
            parameters_json_schema={"type": "object", "properties": {}},
        ),
        types.FunctionDeclaration(
            name="preview_order",
            description="Validate cart and issue a backend confirmation_id bound to user, cart version, and expiry.",
            parameters_json_schema={"type": "object", "properties": {}},
        ),
        types.FunctionDeclaration(
            name="place_order",
            description="Place the order using confirmation_id from preview_order after explicit customer approval.",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "confirmation_id": {"type": "string", "description": "Exact ID returned by preview_order."},
                    "delivery_address": {"type": "string"},
                    "confirm_high_value": {
                        "type": "boolean",
                        "description": "Must be true for orders above ₹2,000 after explicit approval.",
                    },
                },
                "required": ["confirmation_id"],
            },
        ),
        types.FunctionDeclaration(
            name="track_order",
            description="Track status and events for an order owned by the authenticated user.",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "order_id": {"type": "string"},
                },
                "required": ["order_id"],
            },
        ),
        types.FunctionDeclaration(
            name="cancel_order",
            description="Cancel a confirmed or preparing order owned by the authenticated user.",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "order_id": {"type": "string"},
                },
                "required": ["order_id"],
            },
        ),
    ]
    return [types.Tool(function_declarations=declarations)]

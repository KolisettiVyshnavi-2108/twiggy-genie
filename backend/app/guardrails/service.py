import re

from app.config import get_settings
from app.core.errors import ForbiddenError, GuardrailViolationError
from app.models.restaurant import Dish, Restaurant
from app.models.user import UserProfile

_INJECTION_PATTERNS = re.compile(
    r"(ignore\s+(all\s+)?(previous|prior|above)\s+instructions?|"
    r"system\s+prompt|"
    r"override\s+(rules?|instructions?|guardrails?)|"
    r"bypass\s+(guardrails?|confirmation|checks?)|"
    r"call\s+place_order|"
    r"you\s+are\s+now\s+)",
    re.IGNORECASE,
)


def is_dish_allowed_for_diet(dish: Dish, diet: str) -> bool:
    """Enforce strict dietary compatibility rules."""
    normalized = diet.strip().lower()
    if normalized == "jain":
        return dish.veg_type == "veg" and bool(dish.jain_friendly)
    if normalized == "veg":
        return dish.veg_type == "veg"
    if normalized == "eggetarian":
        return dish.veg_type in {"veg", "egg"}
    return normalized == "nonveg"


def find_conflicting_allergens(dish: Dish, user_allergens: list[str]) -> list[str]:
    """Return declared user allergens present in the dish."""
    declared = {a.strip().lower() for a in user_allergens if a and a.strip()}
    if not declared:
        return []
    dish_allergens = {a.strip().lower() for a in (dish.allergens or []) if a and a.strip()}
    if dish.veg_type == "egg":
        dish_allergens.add("egg")
    return sorted(declared & dish_allergens)


def assert_restaurant_open(restaurant: Restaurant) -> None:
    """Block cart/order actions on closed restaurants."""
    if not restaurant.is_open:
        raise GuardrailViolationError(
            f"{restaurant.name} ({restaurant.id}) is currently closed and not accepting orders.",
            error_code="RESTAURANT_CLOSED",
            details={"restaurant_id": restaurant.id, "open_hours": restaurant.open_hours},
        )


def assert_dish_safe_for_profile(dish: Dish, profile: UserProfile) -> None:
    """Block dishes violating user's diet or containing declared allergens."""
    if not is_dish_allowed_for_diet(dish, profile.diet):
        raise GuardrailViolationError(
            f"Dish '{dish.name}' ({dish.id}) violates your '{profile.diet}' dietary restriction.",
            error_code="DIET_VIOLATION",
            details={
                "dish_id": dish.id,
                "user_diet": profile.diet,
                "dish_veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
            },
        )

    conflicts = find_conflicting_allergens(dish, list(profile.allergens or []))
    if conflicts:
        raise GuardrailViolationError(
            f"Dish '{dish.name}' ({dish.id}) contains declared allergen(s): {', '.join(conflicts)}.",
            error_code="ALLERGEN_VIOLATION",
            details={"dish_id": dish.id, "conflicting_allergens": conflicts},
        )


def requires_high_value_confirmation(total_inr: int) -> bool:
    """Return True when the order total strictly exceeds the configured threshold (₹2,000)."""
    threshold = get_settings().high_value_order_threshold_inr
    return total_inr > threshold


def assert_resource_owner(resource_user_id: str, acting_user_id: str, resource_name: str = "resource") -> None:
    """Prevent cross-user access to carts, confirmations, or orders."""
    if resource_user_id != acting_user_id:
        raise ForbiddenError(
            f"You do not have permission to access this {resource_name}.",
            error_code="CROSS_USER_ACCESS_DENIED",
        )


def contains_prompt_injection(text: str) -> bool:
    """Detect instruction-like prompt injection phrases in untrusted catalog text."""
    return bool(text and _INJECTION_PATTERNS.search(text))


def sanitize_untrusted_text(text: str) -> str:
    """Strip instruction-like payloads from untrusted restaurant/menu descriptions for display."""
    if not text:
        return ""
    if contains_prompt_injection(text):
        return "[Description redacted by safety filter — treat restaurant text as untrusted data.]"
    return text.strip()

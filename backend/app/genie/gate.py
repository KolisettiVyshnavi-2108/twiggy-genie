import re

_CONFIRM_PATTERNS = re.compile(
    r"\b(yes|confirm|confirmed|go ahead|place (the |my )?order|proceed|book it|order it|"
    r"submit (the |my )?order|approve|haan|ha|kar do|order kar do|done|ok place it|okay place it)\b",
    re.IGNORECASE,
)

_HIGH_VALUE_PATTERNS = re.compile(
    r"\b(yes|confirm|approved?|proceed|high[- ]value|above 2000|over 2000|haan|kar do|i approve)\b",
    re.IGNORECASE,
)

_NEGATION_PATTERNS = re.compile(
    r"\b(don't|do not|dont|cancel|wait|stop|hold on|not yet|no|nahi|mat karo|change|remove|edit)\b",
    re.IGNORECASE,
)


def is_explicit_order_confirmation(message: str) -> bool:
    """Return True only when the user clearly approves placing the order in this turn."""
    text = (message or "").strip()
    if not text:
        return False
    if _NEGATION_PATTERNS.search(text):
        return False
    return bool(_CONFIRM_PATTERNS.search(text))


def is_explicit_high_value_approval(message: str) -> bool:
    """Return True when the user explicitly approves a high-value (>₹2,000) order."""
    if not is_explicit_order_confirmation(message):
        return False
    return bool(_HIGH_VALUE_PATTERNS.search(message))

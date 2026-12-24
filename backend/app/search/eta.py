import math

CITY_DEFAULT_COORDS: dict[str, tuple[float, float]] = {
    "bengaluru": (12.9716, 77.5946),
    "mumbai": (19.0760, 72.8777),
    "delhi": (28.6139, 77.2090),
    "hyderabad": (17.3850, 78.4867),
    "chennai": (13.0827, 80.2707),
    "pune": (18.5204, 73.8567),
}

_DEFAULT_CITY_SPEED_KMPH = 22.0
_HANDOFF_MINUTES = 4


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute great-circle distance between two coordinates in kilometers."""
    radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)

    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    )
    return radius_km * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def resolve_user_coords(
    city: str | None,
    user_lat: float | None = None,
    user_lng: float | None = None,
) -> tuple[float, float]:
    if user_lat is not None and user_lng is not None:
        return user_lat, user_lng
    if city:
        coords = CITY_DEFAULT_COORDS.get(city.strip().lower())
        if coords:
            return coords
    return CITY_DEFAULT_COORDS["bengaluru"]


def calculate_travel_minutes(
    rest_lat: float,
    rest_lng: float,
    user_lat: float,
    user_lng: float,
) -> int:
    distance_km = haversine_km(rest_lat, rest_lng, user_lat, user_lng)
    # Realistic urban routing factor (1.25x straight-line distance)
    travel = ((distance_km * 1.25) / _DEFAULT_CITY_SPEED_KMPH) * 60.0
    return max(5, min(60, math.ceil(travel)))


def calculate_delivery_eta_minutes(
    prep_minutes: int,
    rest_lat: float,
    rest_lng: float,
    user_lat: float,
    user_lng: float,
) -> int:
    """ETA = prep_minutes + travel time + brief pickup/dropoff handoff."""
    travel = calculate_travel_minutes(rest_lat, rest_lng, user_lat, user_lng)
    return int(prep_minutes) + travel + _HANDOFF_MINUTES

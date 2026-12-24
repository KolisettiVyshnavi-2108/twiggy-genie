from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class RestaurantRecord(BaseModel):
    """Strict schema matching restaurants.json / restaurants.csv with zero dropped fields."""

    model_config = ConfigDict(extra="allow")

    id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    city: str = Field(..., min_length=1)
    cuisine: str = Field(..., min_length=1)
    description: str = ""
    lat: float
    lng: float
    rating: float = Field(..., ge=0.0, le=5.0)
    open_hours: str
    is_open: bool
    price_band: int = Field(..., ge=1, le=4)

    def to_raw_dict(self) -> dict[str, Any]:
        return self.model_dump()


class DishRecord(BaseModel):
    """Strict schema matching dishes.json / dishes.csv with zero dropped fields."""

    model_config = ConfigDict(extra="allow")

    id: str = Field(..., min_length=1)
    restaurant_id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    veg_type: Literal["veg", "egg", "nonveg"]
    jain_friendly: bool
    spice_level: int = Field(..., ge=0, le=5)  # actual dataset uses 0..5 (430 dishes at 0)
    allergens: list[str] = Field(default_factory=list)
    price: int = Field(..., ge=0)
    prep_minutes: int = Field(..., ge=0)
    rating: float = Field(..., ge=0.0, le=5.0)

    def to_raw_dict(self) -> dict[str, Any]:
        return self.model_dump()


class EvalIntentRecord(BaseModel):
    """Strict schema matching intents.json with zero dropped fields."""

    model_config = ConfigDict(extra="allow")

    id: int
    profile: dict[str, Any]
    text: str
    expect: dict[str, Any]

    def to_raw_dict(self) -> dict[str, Any]:
        return self.model_dump()

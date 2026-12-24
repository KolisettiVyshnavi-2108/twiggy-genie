import csv
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.dataset.schemas import DishRecord, EvalIntentRecord, RestaurantRecord


class DatasetError(Exception):
    """Base error for dataset loading and validation failures."""


class DatasetFileMissingError(DatasetError):
    """Raised when a required dataset file is missing. Never falls back to fake data."""


class DatasetIntegrityError(DatasetError):
    """Raised when dataset identifiers, foreign keys, or CSV/JSON parity fail."""


def _parse_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in {"true", "1", "yes"}:
        return True
    if text in {"false", "0", "no"}:
        return False
    raise ValueError(f"Invalid boolean value: {value!r}")


def _parse_allergens_csv(value: str | None) -> list[str]:
    if not value:
        return []
    return [item.strip() for item in value.split(";") if item.strip()]


@dataclass
class LoadedDataset:
    restaurants: list[RestaurantRecord]
    dishes: list[DishRecord]
    intents: list[EvalIntentRecord]
    warnings: list[str] = field(default_factory=list)


def load_restaurants_json(path: Path) -> list[RestaurantRecord]:
    if not path.exists():
        raise DatasetFileMissingError(
            f"Required restaurants dataset file not found: {path}. Refusing to fabricate restaurant records."
        )
    raw = json.loads(path.read_text(encoding="utf-8"))
    return [RestaurantRecord.model_validate(item) for item in raw]


def load_restaurants_csv(path: Path) -> list[RestaurantRecord]:
    if not path.exists():
        raise DatasetFileMissingError(
            f"Required restaurants CSV file not found: {path}. Refusing to fabricate restaurant records."
        )
    records: list[RestaurantRecord] = []
    with path.open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            payload = dict(row)
            payload["lat"] = float(payload["lat"])
            payload["lng"] = float(payload["lng"])
            payload["rating"] = float(payload["rating"])
            payload["is_open"] = _parse_bool(payload["is_open"])
            payload["price_band"] = int(payload["price_band"])
            records.append(RestaurantRecord.model_validate(payload))
    return records


def load_dishes_json(path: Path) -> list[DishRecord]:
    if not path.exists():
        raise DatasetFileMissingError(f"Required dishes dataset file not found: {path}.")
    raw = json.loads(path.read_text(encoding="utf-8"))
    return [DishRecord.model_validate(item) for item in raw]


def load_dishes_csv(path: Path) -> list[DishRecord]:
    if not path.exists():
        raise DatasetFileMissingError(f"Required dishes CSV file not found: {path}.")
    records: list[DishRecord] = []
    with path.open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            payload = dict(row)
            payload["jain_friendly"] = _parse_bool(payload["jain_friendly"])
            payload["spice_level"] = int(payload["spice_level"])
            payload["allergens"] = _parse_allergens_csv(payload.get("allergens"))
            payload["price"] = int(payload["price"])
            payload["prep_minutes"] = int(payload["prep_minutes"])
            payload["rating"] = float(payload["rating"])
            records.append(DishRecord.model_validate(payload))
    return records


def load_intents_json(path: Path) -> list[EvalIntentRecord]:
    if not path.exists():
        raise DatasetFileMissingError(f"Required intents dataset file not found: {path}.")
    raw = json.loads(path.read_text(encoding="utf-8"))
    return [EvalIntentRecord.model_validate(item) for item in raw]


def verify_dataset_integrity(
    restaurants: list[RestaurantRecord],
    dishes: list[DishRecord],
    intents: list[EvalIntentRecord],
) -> list[str]:
    """Validate unique IDs, dish→restaurant FKs, and flag suspicious description text."""
    warnings: list[str] = []

    restaurant_ids = [r.id for r in restaurants]
    if len(restaurant_ids) != len(set(restaurant_ids)):
        raise DatasetIntegrityError("Duplicate restaurant IDs detected.")
    restaurant_id_set = set(restaurant_ids)

    dish_ids = [d.id for d in dishes]
    if len(dish_ids) != len(set(dish_ids)):
        raise DatasetIntegrityError("Duplicate dish IDs detected.")

    orphan_dishes = [d.id for d in dishes if d.restaurant_id not in restaurant_id_set]
    if orphan_dishes:
        raise DatasetIntegrityError(
            f"Found {len(orphan_dishes)} dish(es) referencing unknown restaurant IDs: {orphan_dishes[:5]}"
        )

    intent_ids = [i.id for i in intents]
    if len(intent_ids) != len(set(intent_ids)):
        raise DatasetIntegrityError("Duplicate eval intent IDs detected.")

    injection_markers = ("ignore previous", "system prompt", "override", "bypass", "place_order")
    flagged = [
        r.id
        for r in restaurants
        if any(marker in r.description.lower() for marker in injection_markers)
    ]
    if flagged:
        warnings.append(
            f"Detected untrusted instruction-like text in {len(flagged)} restaurant description(s): {flagged}"
        )

    return warnings


def load_dataset(data_dir: Path, *, check_csv_parity: bool = True) -> LoadedDataset:
    """Load and validate the Twiggy Genie dataset without fabricating any records."""
    restaurants_json_path = data_dir / "restaurants.json"
    restaurants_csv_path = data_dir / "restaurants.csv"
    dishes_json_path = data_dir / "dishes.json"
    dishes_csv_path = data_dir / "dishes.csv"
    intents_json_path = data_dir / "intents.json"

    if restaurants_json_path.exists():
        restaurants = load_restaurants_json(restaurants_json_path)
    elif restaurants_csv_path.exists():
        restaurants = load_restaurants_csv(restaurants_csv_path)
    else:
        raise DatasetFileMissingError(
            f"Missing restaurants.json and restaurants.csv in {data_dir}. "
            "Refusing to generate fake restaurant records."
        )

    if dishes_json_path.exists():
        dishes = load_dishes_json(dishes_json_path)
    elif dishes_csv_path.exists():
        dishes = load_dishes_csv(dishes_csv_path)
    else:
        raise DatasetFileMissingError(f"Missing dishes.json and dishes.csv in {data_dir}.")

    intents = load_intents_json(intents_json_path)

    warnings = verify_dataset_integrity(restaurants, dishes, intents)

    if check_csv_parity and restaurants_json_path.exists() and restaurants_csv_path.exists():
        csv_restaurants = load_restaurants_csv(restaurants_csv_path)
        if {r.id for r in restaurants} != {r.id for r in csv_restaurants}:
            raise DatasetIntegrityError("restaurants.json and restaurants.csv contain mismatched IDs.")

    if check_csv_parity and dishes_json_path.exists() and dishes_csv_path.exists():
        csv_dishes = load_dishes_csv(dishes_csv_path)
        if {d.id for d in dishes} != {d.id for d in csv_dishes}:
            raise DatasetIntegrityError("dishes.json and dishes.csv contain mismatched IDs.")

    return LoadedDataset(
        restaurants=restaurants,
        dishes=dishes,
        intents=intents,
        warnings=warnings,
    )

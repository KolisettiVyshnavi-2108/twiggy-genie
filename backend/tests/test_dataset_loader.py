from pathlib import Path

import pytest

from app.dataset.loader import (
    DatasetFileMissingError,
    DatasetIntegrityError,
    load_dataset,
    load_dishes_csv,
    load_dishes_json,
    load_restaurants_csv,
    load_restaurants_json,
    verify_dataset_integrity,
)
from tests.conftest import DATASET_DIR


def test_load_real_dataset_counts_and_ids() -> None:
    dataset = load_dataset(DATASET_DIR)

    assert len(dataset.restaurants) == 120
    assert len(dataset.dishes) == 3000
    assert len(dataset.intents) == 40

    assert dataset.restaurants[0].id == "R001"
    assert dataset.restaurants[-1].id == "R120"
    assert dataset.dishes[0].id == "D0001"
    assert dataset.dishes[-1].id == "D3000"
    assert any(not r.is_open for r in dataset.restaurants)


def test_csv_and_json_records_match_exactly() -> None:
    r_json = {r.id: r for r in load_restaurants_json(DATASET_DIR / "restaurants.json")}
    r_csv = {r.id: r for r in load_restaurants_csv(DATASET_DIR / "restaurants.csv")}
    assert r_json == r_csv

    d_json = {d.id: d for d in load_dishes_json(DATASET_DIR / "dishes.json")}
    d_csv = {d.id: d for d in load_dishes_csv(DATASET_DIR / "dishes.csv")}
    assert d_json == d_csv


def test_missing_restaurant_files_raises_instead_of_fabricating(tmp_path: Path) -> None:
    with pytest.raises(DatasetFileMissingError, match="Refusing to generate fake restaurant records"):
        load_dataset(tmp_path)


def test_orphan_dish_fails_integrity_check() -> None:
    dataset = load_dataset(DATASET_DIR)
    bad_dish = dataset.dishes[0].model_copy(update={"restaurant_id": "R999"})
    with pytest.raises(DatasetIntegrityError, match="unknown restaurant IDs"):
        verify_dataset_integrity(dataset.restaurants, [bad_dish], dataset.intents)

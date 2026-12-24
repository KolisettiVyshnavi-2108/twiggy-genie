from sqlalchemy.orm import Session

from app.dataset.importer import import_dataset_from_dir
from app.models.evaluation import EvalIntent
from app.models.restaurant import Dish, Restaurant
from tests.conftest import DATASET_DIR


def test_dry_run_writes_no_rows(db_session: Session) -> None:
    report = import_dataset_from_dir(db_session, DATASET_DIR, dry_run=True)

    assert report.dry_run is True
    assert report.restaurants_inserted == 120
    assert report.dishes_inserted == 3000
    assert report.intents_inserted == 40
    assert report.closed_restaurants == 9

    assert db_session.query(Restaurant).count() == 0
    assert db_session.query(Dish).count() == 0
    assert db_session.query(EvalIntent).count() == 0


def test_import_is_idempotent_and_preserves_exact_ids_and_fields(db_session: Session) -> None:
    first = import_dataset_from_dir(db_session, DATASET_DIR, dry_run=False)
    assert first.restaurants_inserted == 120
    assert first.dishes_inserted == 3000
    assert first.intents_inserted == 40
    assert first.restaurants_updated == 0
    assert first.dishes_updated == 0
    assert first.intents_updated == 0

    second = import_dataset_from_dir(db_session, DATASET_DIR, dry_run=False)
    assert second.restaurants_inserted == 0
    assert second.dishes_inserted == 0
    assert second.intents_inserted == 0
    assert second.restaurants_updated == 120
    assert second.dishes_updated == 3000
    assert second.intents_updated == 40

    r001 = db_session.get(Restaurant, "R001")
    d0001 = db_session.get(Dish, "D0001")
    assert r001 is not None
    assert r001.city == "Bengaluru"
    assert r001.raw_data["id"] == "R001"
    assert d0001 is not None
    assert d0001.restaurant_id == "R001"
    assert d0001.raw_data["id"] == "D0001"
    assert db_session.query(EvalIntent).count() == 40

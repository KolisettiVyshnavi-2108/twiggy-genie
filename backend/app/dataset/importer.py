import logging
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy.orm import Session

from app.dataset.loader import LoadedDataset, load_dataset
from app.models.evaluation import EvalIntent
from app.models.restaurant import Dish, Restaurant

logger = logging.getLogger(__name__)


@dataclass
class ImportReport:
    dry_run: bool
    restaurants_inserted: int = 0
    restaurants_updated: int = 0
    dishes_inserted: int = 0
    dishes_updated: int = 0
    intents_inserted: int = 0
    intents_updated: int = 0
    closed_restaurants: int = 0
    warnings: list[str] = field(default_factory=list)


def import_loaded_dataset(
    session: Session,
    dataset: LoadedDataset,
    *,
    dry_run: bool = False,
) -> ImportReport:
    """Idempotently upsert restaurants, dishes, and eval intents while preserving exact IDs."""
    report = ImportReport(dry_run=dry_run, warnings=list(dataset.warnings))
    report.closed_restaurants = sum(1 for r in dataset.restaurants if not r.is_open)

    existing_restaurants = {r.id: r for r in session.query(Restaurant).all()}
    for rec in dataset.restaurants:
        existing = existing_restaurants.get(rec.id)
        if existing is None:
            report.restaurants_inserted += 1
            if not dry_run:
                session.add(
                    Restaurant(
                        id=rec.id,
                        name=rec.name,
                        city=rec.city,
                        cuisine=rec.cuisine,
                        description=rec.description,
                        lat=rec.lat,
                        lng=rec.lng,
                        rating=rec.rating,
                        open_hours=rec.open_hours,
                        is_open=rec.is_open,
                        price_band=rec.price_band,
                        raw_data=rec.to_raw_dict(),
                    )
                )
        else:
            report.restaurants_updated += 1
            if not dry_run:
                existing.name = rec.name
                existing.city = rec.city
                existing.cuisine = rec.cuisine
                existing.description = rec.description
                existing.lat = rec.lat
                existing.lng = rec.lng
                existing.rating = rec.rating
                existing.open_hours = rec.open_hours
                existing.is_open = rec.is_open
                existing.price_band = rec.price_band
                existing.raw_data = rec.to_raw_dict()

    if not dry_run:
        session.flush()

    existing_dishes = {d.id: d for d in session.query(Dish).all()}
    for rec in dataset.dishes:
        existing = existing_dishes.get(rec.id)
        if existing is None:
            report.dishes_inserted += 1
            if not dry_run:
                session.add(
                    Dish(
                        id=rec.id,
                        restaurant_id=rec.restaurant_id,
                        name=rec.name,
                        veg_type=rec.veg_type,
                        jain_friendly=rec.jain_friendly,
                        spice_level=rec.spice_level,
                        allergens=list(rec.allergens),
                        price=rec.price,
                        prep_minutes=rec.prep_minutes,
                        rating=rec.rating,
                        raw_data=rec.to_raw_dict(),
                    )
                )
        else:
            report.dishes_updated += 1
            if not dry_run:
                existing.restaurant_id = rec.restaurant_id
                existing.name = rec.name
                existing.veg_type = rec.veg_type
                existing.jain_friendly = rec.jain_friendly
                existing.spice_level = rec.spice_level
                existing.allergens = list(rec.allergens)
                existing.price = rec.price
                existing.prep_minutes = rec.prep_minutes
                existing.rating = rec.rating
                existing.raw_data = rec.to_raw_dict()

    existing_intents = {i.id: i for i in session.query(EvalIntent).all()}
    for rec in dataset.intents:
        existing = existing_intents.get(rec.id)
        if existing is None:
            report.intents_inserted += 1
            if not dry_run:
                session.add(
                    EvalIntent(
                        id=rec.id,
                        profile=rec.profile,
                        text=rec.text,
                        expect=rec.expect,
                        raw_data=rec.to_raw_dict(),
                    )
                )
        else:
            report.intents_updated += 1
            if not dry_run:
                existing.profile = rec.profile
                existing.text = rec.text
                existing.expect = rec.expect
                existing.raw_data = rec.to_raw_dict()

    if not dry_run:
        session.commit()
    else:
        session.rollback()

    logger.info(
        "Dataset import complete (dry_run=%s): restaurants=%d+%d dishes=%d+%d intents=%d+%d",
        dry_run,
        report.restaurants_inserted,
        report.restaurants_updated,
        report.dishes_inserted,
        report.dishes_updated,
        report.intents_inserted,
        report.intents_updated,
    )
    return report


def import_dataset_from_dir(
    session: Session,
    data_dir: Path,
    *,
    dry_run: bool = False,
) -> ImportReport:
    dataset = load_dataset(data_dir)
    return import_loaded_dataset(session, dataset, dry_run=dry_run)

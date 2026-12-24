import argparse
import json
from dataclasses import asdict
from pathlib import Path

from app.config import get_settings
from app.core.db import get_session_factory
from app.dataset.importer import import_dataset_from_dir
from app.logging_config import configure_logging


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)

    parser = argparse.ArgumentParser(description="Import Twiggy Genie dataset into PostgreSQL.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=settings.dataset_dir,
        help="Path to directory containing restaurants/dishes/intents files.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and compute import counts without writing to the database.",
    )
    args = parser.parse_args()

    session = get_session_factory()()
    try:
        report = import_dataset_from_dir(session, args.data_dir, dry_run=args.dry_run)
        print(json.dumps(asdict(report), indent=2))
    finally:
        session.close()


if __name__ == "__main__":
    main()

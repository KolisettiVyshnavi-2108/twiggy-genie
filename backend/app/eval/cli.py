import argparse
import json

from app.core.db import get_session_factory
from app.eval.service import run_deterministic_eval_suite


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Twiggy Genie evaluation suite over intents.json.")
    parser.add_argument("--limit", type=int, default=None, help="Limit number of intents to run.")
    args = parser.parse_args()

    session = get_session_factory()()
    try:
        report = run_deterministic_eval_suite(session, limit=args.limit)
        print(json.dumps(report.to_dict(), indent=2))
    finally:
        session.close()


if __name__ == "__main__":
    main()

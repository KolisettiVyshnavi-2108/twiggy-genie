"""Start a persistent local PostgreSQL 16 instance (via pixeltable-pgserver) for development."""

from pathlib import Path
import re
import time

import pixeltable_pgserver as pg
import psycopg

REPO_ROOT = Path(__file__).resolve().parents[2]
PGDATA_DIR = REPO_ROOT / ".pgdata"
ENV_FILE = REPO_ROOT / ".env"
DB_NAME = "twiggy_genie"


def _to_psycopg_sqlalchemy_uri(uri: str, db_name: str = DB_NAME) -> str:
    # Convert postgresql://.../<old_db> -> postgresql+psycopg://.../<db_name>
    base = re.sub(r"^postgresql(\+\w+)?://", "postgresql+psycopg://", uri)
    base_no_query, *rest = base.split("?", 1)
    prefix = base_no_query.rsplit("/", 1)[0]
    suffix = f"?{rest[0]}" if rest else ""
    return f"{prefix}/{db_name}{suffix}"


def _update_env_database_url(db_url: str) -> None:
    if not ENV_FILE.exists():
        return
    content = ENV_FILE.read_text(encoding="utf-8")
    if re.search(r"^DATABASE_URL=.*$", content, flags=re.MULTILINE):
        updated = re.sub(
            r"^DATABASE_URL=.*$",
            f"DATABASE_URL={db_url}",
            content,
            flags=re.MULTILINE,
        )
    else:
        updated = f"DATABASE_URL={db_url}\n{content}"
    ENV_FILE.write_text(updated, encoding="utf-8")


def main() -> None:
    PGDATA_DIR.mkdir(parents=True, exist_ok=True)
    server = pg.get_server(PGDATA_DIR, cleanup_mode=None, start=True)
    admin_uri = server.get_uri("postgres")

    # Wait briefly if postgres is finishing startup
    for _ in range(15):
        try:
            with psycopg.connect(admin_uri, autocommit=True) as conn:
                exists = conn.execute(
                    "SELECT 1 FROM pg_database WHERE datname = %s", (DB_NAME,)
                ).fetchone()
                if not exists:
                    conn.execute(f'CREATE DATABASE "{DB_NAME}"')
            break
        except psycopg.OperationalError:
            time.sleep(0.5)
    else:
        raise RuntimeError("PostgreSQL did not become ready in time.")

    app_url = _to_psycopg_sqlalchemy_uri(server.get_uri(DB_NAME), DB_NAME)
    _update_env_database_url(app_url)
    print(f"PostgreSQL 16 running (pid={server.get_pid()})", flush=True)
    print(f"Updated .env DATABASE_URL -> {app_url}", flush=True)

    import sys

    if "--daemon" in sys.argv:
        try:
            while True:
                time.sleep(30)
        except KeyboardInterrupt:
            server.stop()


if __name__ == "__main__":
    main()

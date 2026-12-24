import os
from collections.abc import Generator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401
from app.core.db import Base, get_db
from app.main import create_app

DATASET_DIR = Path(__file__).resolve().parents[2] / "data" / "twiggy_genie_v1"


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    """Isolated database session for unit tests.

    Uses TEST_DATABASE_URL if provided (e.g., a disposable PostgreSQL schema),
    otherwise falls back to an in-memory SQLite DB strictly for test isolation.
    """
    test_url = os.getenv("TEST_DATABASE_URL", "sqlite:///:memory:")
    kwargs = {"pool_pre_ping": True}
    if test_url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if ":memory:" in test_url:
            kwargs["poolclass"] = StaticPool

    engine = create_engine(test_url, **kwargs)
    Base.metadata.create_all(engine)
    session_local = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    session = session_local()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture()
async def client(db_session: Session) -> Generator[AsyncClient, None, None]:
    app = create_app()

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as async_client:
        yield async_client

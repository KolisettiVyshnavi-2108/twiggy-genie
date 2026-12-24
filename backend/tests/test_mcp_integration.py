import json
from collections.abc import Generator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401
from app.core.db import Base, get_db
from app.dataset.importer import import_dataset_from_dir
from app.main import create_app
from app.mcp_server.schemas import REQUIRED_MCP_TOOLS
from app.models.restaurant import Dish, Restaurant
from tests.conftest import DATASET_DIR


def _mcp_headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
    }


def _parse_mcp_tool_text(response_json: dict) -> dict:
    content = response_json["result"]["content"]
    return json.loads(content[0]["text"])


@pytest.fixture()
def mcp_env() -> Generator[tuple[sessionmaker[Session], object], None, None]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    seed_session = factory()
    import_dataset_from_dir(seed_session, DATASET_DIR, dry_run=False)
    seed_session.close()

    app = create_app(session_factory_provider=lambda: factory)

    def override_get_db() -> Generator[Session, None, None]:
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield factory, app
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.mark.asyncio
async def test_mcp_requires_bearer_token(mcp_env: tuple[sessionmaker[Session], object]) -> None:
    _factory, app = mcp_env
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client,
    ):
        no_auth = await client.post(
            "/mcp",
            headers={"Accept": "application/json, text/event-stream"},
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
        )
        assert no_auth.status_code == 401

        bad_auth = await client.post(
            "/mcp",
            headers=_mcp_headers("invalid-token"),
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
        )
        assert bad_auth.status_code == 401


@pytest.mark.asyncio
async def test_mcp_exposes_exact_eight_tools_and_executes_full_order_flow(
    mcp_env: tuple[sessionmaker[Session], object],
) -> None:
    factory, app = mcp_env
    db = factory()
    safe_dish = (
        db.query(Dish)
        .join(Restaurant)
        .filter(Restaurant.is_open.is_(True), Dish.veg_type == "veg")
        .first()
    )
    peanut_dish = next(
        d
        for d in db.query(Dish).join(Restaurant).filter(Restaurant.is_open.is_(True)).all()
        if "peanut" in d.allergens
    )
    db.close()
    assert safe_dish and peanut_dish

    async with app.router.lifespan_context(app):  # noqa: SIM117
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
            # Provision isolated eval user via mandatory POST /api/eval/token
            tok_resp = await client.post(
                "/api/eval/token",
                json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
            )
            assert tok_resp.status_code == 201
            token = tok_resp.json()["token"]
            headers = _mcp_headers(token)

            # 1. Initialize MCP session
            init_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-03-26",
                        "capabilities": {},
                        "clientInfo": {"name": "pytest-mcp-client", "version": "1.0.0"},
                    },
                },
            )
            assert init_resp.status_code == 200

            # 2. Verify EXACT 8 tools exposed
            list_resp = await client.post(
                "/mcp",
                headers=headers,
                json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
            )
            assert list_resp.status_code == 200
            tool_names = [t["name"] for t in list_resp.json()["result"]["tools"]]
            assert sorted(tool_names) == sorted(REQUIRED_MCP_TOOLS)
            assert len(tool_names) == 8

            # 3. search_restaurants
            search_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 3,
                    "method": "tools/call",
                    "params": {"name": "search_restaurants", "arguments": {"city": "Bengaluru", "limit": 5}},
                },
            )
            search_data = _parse_mcp_tool_text(search_resp.json())
            assert search_data["ok"] is True
            assert search_data["data"]["total"] > 0

            # 4. get_menu
            menu_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 4,
                    "method": "tools/call",
                    "params": {"name": "get_menu", "arguments": {"restaurant_id": "R001", "only_safe": True}},
                },
            )
            menu_data = _parse_mcp_tool_text(menu_resp.json())
            assert menu_data["ok"] is True
            assert len(menu_data["data"]["dishes"]) > 0

            # 5. Guardrail check via MCP: allergen dish blocked
            blocked_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 5,
                    "method": "tools/call",
                    "params": {"name": "add_to_cart", "arguments": {"dish_id": peanut_dish.id}},
                },
            )
            blocked_data = _parse_mcp_tool_text(blocked_resp.json())
            assert blocked_data["ok"] is False
            assert blocked_data["error"] == "ALLERGEN_VIOLATION"

            # 6. add_to_cart safe dish
            add_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 6,
                    "method": "tools/call",
                    "params": {"name": "add_to_cart", "arguments": {"dish_id": safe_dish.id, "quantity": 1}},
                },
            )
            add_data = _parse_mcp_tool_text(add_resp.json())
            assert add_data["ok"] is True

            # 7. view_cart
            cart_resp = await client.post(
                "/mcp",
                headers=headers,
                json={"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "view_cart", "arguments": {}}},
            )
            cart_data = _parse_mcp_tool_text(cart_resp.json())
            assert cart_data["ok"] is True
            assert cart_data["data"]["item_count"] == 1

            # 8. preview_order
            prev_resp = await client.post(
                "/mcp",
                headers=headers,
                json={"jsonrpc": "2.0", "id": 8, "method": "tools/call", "params": {"name": "preview_order", "arguments": {}}},
            )
            prev_data = _parse_mcp_tool_text(prev_resp.json())
            assert prev_data["ok"] is True
            cfm_id = prev_data["data"]["confirmation_id"]

            # 9. place_order
            place_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 9,
                    "method": "tools/call",
                    "params": {"name": "place_order", "arguments": {"confirmation_id": cfm_id}},
                },
            )
            place_data = _parse_mcp_tool_text(place_resp.json())
            assert place_data["ok"] is True
            order_id = place_data["data"]["id"]

            # 10. track_order
            track_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 10,
                    "method": "tools/call",
                    "params": {"name": "track_order", "arguments": {"order_id": order_id}},
                },
            )
            track_data = _parse_mcp_tool_text(track_resp.json())
            assert track_data["ok"] is True
            assert track_data["data"]["status"] == "confirmed"

            # 11. cancel_order
            cancel_resp = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 11,
                    "method": "tools/call",
                    "params": {"name": "cancel_order", "arguments": {"order_id": order_id}},
                },
            )
            cancel_data = _parse_mcp_tool_text(cancel_resp.json())
            assert cancel_data["ok"] is True
            assert cancel_data["data"]["status"] == "cancelled"

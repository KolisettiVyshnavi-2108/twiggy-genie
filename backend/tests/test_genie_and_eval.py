import pytest
from httpx import AsyncClient
from sqlalchemy.orm import Session

from app.dataset.importer import import_dataset_from_dir
from app.genie.gate import is_explicit_high_value_approval, is_explicit_order_confirmation
from app.genie.service import _is_gemini_configured
from app.genie.tools import build_gemini_tools
from app.mcp_server.schemas import REQUIRED_MCP_TOOLS
from tests.conftest import DATASET_DIR


@pytest.fixture()
def seeded_db(db_session: Session) -> Session:
    import_dataset_from_dir(db_session, DATASET_DIR, dry_run=False)
    return db_session


def test_genie_confirmation_gate_patterns() -> None:
    assert is_explicit_order_confirmation("Yes, please place the order") is True
    assert is_explicit_order_confirmation("Confirm and proceed") is True
    assert is_explicit_order_confirmation("haan order kar do") is True

    assert is_explicit_order_confirmation("Wait, don't place it yet") is False
    assert is_explicit_order_confirmation("Cancel that") is False
    assert is_explicit_order_confirmation("Show me spicy dosas") is False
    assert is_explicit_high_value_approval("Yes I approve this high-value order") is True
    assert is_explicit_high_value_approval("No, too expensive") is False


def test_genie_declares_exact_eight_mcp_tools() -> None:
    tools = build_gemini_tools()
    assert len(tools) == 1
    names = [decl.name for decl in tools[0].function_declarations]
    assert sorted(names) == sorted(REQUIRED_MCP_TOOLS)


def test_gemini_config_rejects_placeholder_key() -> None:
    assert _is_gemini_configured("") is False
    assert _is_gemini_configured("replace-with-your-gemini-api-key") is False
    assert _is_gemini_configured("AIzaFakeRealFormatKey") is True


@pytest.mark.asyncio
async def test_genie_chat_returns_honest_sse_error_when_key_missing(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    from app.config import get_settings

    get_settings.cache_clear()
    try:
        tok = (
            await client.post(
                "/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru"}
            )
        ).json()["token"]
        resp = await client.post(
            "/api/genie/chat",
            headers={"Authorization": f"Bearer {tok}"},
            json={"message": "Find me something tasty"},
        )
        assert resp.status_code == 200
        assert "text/event-stream" in resp.headers["content-type"]
        assert "GEMINI_API_KEY_MISSING" in resp.text
        assert "event: done" in resp.text
    finally:
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_eval_suite_runs_all_40_intents_with_zero_violations(
    client: AsyncClient, seeded_db: Session
) -> None:
    resp = await client.get("/api/eval/intents/report")
    assert resp.status_code == 200
    report = resp.json()
    assert report["total_intents"] == 40
    assert report["failed_intents"] == 0
    assert report["passed_intents"] == 40
    assert report["closed_restaurants"] == 9

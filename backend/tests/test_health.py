import pytest
from httpx import AsyncClient

from app.config import Settings


@pytest.mark.asyncio
async def test_health_endpoint_shape(client: AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "twiggy-genie-backend"
    assert body["status"] in {"ok", "degraded"}
    assert "database" in body
    assert isinstance(body["database"]["connected"], bool)


def test_settings_parses_cors_origins() -> None:
    cfg = Settings(cors_origins="http://localhost:3000, https://example.com")
    assert cfg.cors_origins == ["http://localhost:3000", "https://example.com"]

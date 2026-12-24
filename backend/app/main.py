import logging
from collections.abc import Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session, sessionmaker
from starlette.types import ASGIApp, Receive, Scope, Send

from app.auth.router import router as auth_router
from app.cart.router import router as cart_router
from app.config import get_settings
from app.core.db import check_database_connection
from app.core.errors import TwiggyError
from app.eval.router import router as eval_router
from app.genie.router import router as genie_router
from app.logging_config import configure_logging
from app.mcp_server.server import build_mcp_asgi_app, create_mcp_server
from app.menus.router import router as menus_router
from app.orders.router import router as orders_router
from app.profiles.router import router as profiles_router
from app.restaurants.router import router as restaurants_router
from app.search.router import router as search_router

logger = logging.getLogger(__name__)


class MCPRouteDispatcher:
    """Route /mcp and /mcp/ directly to the Streamable HTTP MCP ASGI app without redirects."""

    def __init__(self, app: ASGIApp, mcp_app: ASGIApp) -> None:
        self.app = app
        self.mcp_app = mcp_app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope.get("path") in {"/mcp", "/mcp/"}:
            routed_scope = dict(scope)
            routed_scope["path"] = "/mcp"
            routed_scope["raw_path"] = b"/mcp"
            await self.mcp_app(routed_scope, receive, send)
            return
        await self.app(scope, receive, send)


def create_app(
    *,
    session_factory_provider: Callable[[], sessionmaker[Session]] | None = None,
) -> FastAPI:
    settings = get_settings()
    mcp_server = create_mcp_server()
    mcp_asgi_app = build_mcp_asgi_app(
        mcp_server,
        session_factory_provider=session_factory_provider,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        configure_logging(settings.log_level)
        logger.info("Starting %s in %s mode", settings.app_name, settings.app_env)
        async with mcp_server.session_manager.run():
            yield
        logger.info("Shutting down %s", settings.app_name)

    application = FastAPI(
        title=settings.app_name,
        version="0.3.0",
        description="AI-powered food ordering platform backend (FastAPI, PostgreSQL, MCP, Gemini)",
        lifespan=lifespan,
    )
    application.state.mcp_server = mcp_server

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.add_middleware(MCPRouteDispatcher, mcp_app=mcp_asgi_app)

    @application.exception_handler(TwiggyError)
    async def twiggy_error_handler(_request: Request, exc: TwiggyError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": exc.error_code,
                "message": exc.message,
                "details": exc.details,
            },
        )

    @application.get("/health", tags=["system"])
    def health() -> dict:
        db_ok, db_error = check_database_connection()
        payload = {
            "status": "ok" if db_ok else "degraded",
            "service": "twiggy-genie-backend",
            "environment": settings.app_env,
            "mcp_endpoint": "/mcp",
            "database": {
                "connected": db_ok,
                "dialect": settings.database_url.split(":", 1)[0],
            },
        }
        if not db_ok and db_error:
            payload["database"]["error"] = "Database unreachable"
        return payload

    # Register modular commerce, AI agent, and eval routers
    application.include_router(auth_router)
    application.include_router(profiles_router)
    application.include_router(search_router)
    application.include_router(restaurants_router)
    application.include_router(menus_router)
    application.include_router(cart_router)
    application.include_router(orders_router)
    application.include_router(genie_router)
    application.include_router(eval_router)

    return application


app = create_app()

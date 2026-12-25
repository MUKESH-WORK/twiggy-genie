from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from contextlib import asynccontextmanager
from datetime import datetime, timezone

logger = logging.getLogger("twiggy.api")

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import Engine

from app.api.routes import agent, auth, cart, health, orders, profile, restaurants, stream
from app.core.config import Settings, get_settings
from app.core.database import create_db_engine
from app.core.errors import AppError
from app.mcp.server import McpContext, build_mcp_server
from app.simulator.order_simulator import simulator_loop


def create_app(
    *,
    settings: Settings | None = None,
    engine: Engine | None = None,
    expected_mcp_resource: str | None = None,
    sim_stage_ms: tuple[int, int, int, int] | None = None,
    start_simulator: bool = True,
    now_provider: Callable[[], datetime] | None = None,
    llm_provider: object | None = None,
) -> FastAPI:
    cfg = settings or get_settings()
    db_engine = engine or create_db_engine(cfg)
    owns_engine = engine is None
    resource_url = expected_mcp_resource or cfg.expected_mcp_resource
    stages = sim_stage_ms or cfg.sim_stage_ms_tuple
    clock = now_provider or (lambda: datetime.now(timezone.utc))

    def get_mcp_ctx() -> McpContext:
        return McpContext(
            engine=db_engine,
            settings=cfg,
            sim_stage_ms=stages,
            now_provider=clock,
        )

    mcp_server, mcp_app = build_mcp_server(
        get_ctx=get_mcp_ctx,
        settings=cfg,
        expected_resource=resource_url,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        stop_event = asyncio.Event()
        sim_task: asyncio.Task[None] | None = None
        async with mcp_server.session_manager.run():
            if start_simulator:
                sim_task = asyncio.create_task(
                    simulator_loop(db_engine, cfg.simulator_tick_ms, stages, stop_event)
                )
            try:
                yield
            finally:
                stop_event.set()
                if sim_task is not None:
                    sim_task.cancel()
                    try:
                        await sim_task
                    except asyncio.CancelledError:
                        pass
                if owns_engine:
                    db_engine.dispose()

    app = FastAPI(
        title="Twiggy Genie API",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.state.settings = cfg
    app.state.engine = db_engine
    app.state.expected_mcp_resource = resource_url
    app.state.sim_stage_ms = stages
    app.state.now_provider = clock
    app.state.llm_provider = llm_provider

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(status_code=exc.status, content=exc.to_http_body())

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = [
            {"path": ".".join(str(p) for p in err.get("loc", ())), "message": err.get("msg", "")}
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=400,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid request payload.",
                    "details": details,
                }
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": "An unexpected server error occurred.",
                }
            },
        )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(profile.router)
    app.include_router(restaurants.router)
    app.include_router(cart.router)
    app.include_router(orders.router)
    app.include_router(stream.router)
    app.include_router(agent.router)

    # Mount Streamable HTTP MCP app at root so /mcp matches directly without 307 redirect.
    app.mount("/", mcp_app)
    return app


app = create_app()

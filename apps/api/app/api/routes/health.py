from __future__ import annotations

import time

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

router = APIRouter()
_START_TIME = time.monotonic()


@router.get("/health/live")
def health_live() -> dict[str, object]:
    return {"status": "ok", "uptime": round(time.monotonic() - _START_TIME, 3)}


@router.get("/health")
def health_ready(request: Request) -> JSONResponse:
    engine = request.app.state.engine
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return JSONResponse(
            status_code=200,
            content={"status": "ok", "db": "up", "uptime": round(time.monotonic() - _START_TIME, 3)},
        )
    except Exception:
        return JSONResponse(
            status_code=503,
            content={
                "status": "degraded",
                "db": "down",
                "uptime": round(time.monotonic() - _START_TIME, 3),
            },
        )

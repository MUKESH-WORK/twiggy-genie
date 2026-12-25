from __future__ import annotations

from sqlalchemy import Engine, create_engine

from app.core.config import Settings


def _to_psycopg3_url(database_url: str) -> str:
    if database_url.startswith("postgres://"):
        return "postgresql+psycopg://" + database_url[len("postgres://") :]
    if database_url.startswith("postgresql://") and "+psycopg" not in database_url:
        return "postgresql+psycopg://" + database_url[len("postgresql://") :]
    return database_url


def create_db_engine(settings: Settings) -> Engine:
    connect_args: dict[str, object] = {
        "connect_timeout": max(1, settings.db_connection_timeout_ms // 1000),
    }
    if settings.pgsslmode != "disable":
        connect_args["sslmode"] = settings.pgsslmode

    return create_engine(
        _to_psycopg3_url(settings.database_url),
        pool_size=max(1, settings.db_pool_max),
        max_overflow=max(2, settings.db_pool_max // 2),
        pool_pre_ping=True,
        pool_recycle=max(60, settings.db_idle_timeout_ms // 1000),
        connect_args=connect_args,
        future=True,
    )

"""Regression tests for approved security/bug audit fixes (AUD-01..AUD-05, AUD-08)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import create_db_engine
from app.core.errors import AppError
from app.core.security import AuthenticatedUser
from app.services.order_service import cancel_order, get_order_by_id
from app.services.restaurant_service import search_restaurants


def _dummy_user(city: str = "Bengaluru") -> AuthenticatedUser:
    return AuthenticatedUser(
        user_id="00000000-0000-0000-0000-000000000001",
        is_eval_user=True,
        city=city,
        delivery_address=None,
        lat=None,
        lng=None,
        diet="veg",
        allergens=[],
        budget=500.0,
        resource="http://127.0.0.1:4000/mcp",
        scopes=["mcp:tools"],
        expires_at_epoch_sec=9999999999,
    )


def test_aud01_search_restaurants_applies_diet_filter():
    settings = get_settings()
    engine = create_db_engine(settings)
    user = _dummy_user("Bengaluru")
    try:
        res_jain = search_restaurants(
            engine,
            user,
            city="Bengaluru",
            diet="jain",
            delivery_config=settings.delivery_config,
            tz_name=settings.timezone,
        )
        assert res_jain["appliedFilters"]["diet"] == "jain"
        with engine.connect() as conn:
            for r in res_jain["restaurants"]:
                has_jain = conn.execute(
                    text(
                        "SELECT EXISTS (SELECT 1 FROM dishes WHERE restaurant_id = :rid "
                        "AND veg_type = 'veg' AND jain_friendly = true)"
                    ),
                    {"rid": r["id"]},
                ).scalar_one()
                assert has_jain is True

        with pytest.raises(AppError) as exc_info:
            search_restaurants(
                engine,
                user,
                city="Bengaluru",
                diet="invalid_diet",
                delivery_config=settings.delivery_config,
                tz_name=settings.timezone,
            )
        assert exc_info.value.status == 400
    finally:
        engine.dispose()


def test_aud02_invalid_order_uuid_returns_400():
    settings = get_settings()
    engine = create_db_engine(settings)
    uid = "00000000-0000-0000-0000-000000000001"
    try:
        with pytest.raises(AppError) as exc_get:
            get_order_by_id(engine, uid, "not-a-uuid", settings.sim_stage_ms_tuple)
        assert exc_get.value.status == 400
        assert exc_get.value.code == "VALIDATION_ERROR"

        with pytest.raises(AppError) as exc_cancel:
            cancel_order(engine, uid, "not-a-uuid", "oops", settings.sim_stage_ms_tuple)
        assert exc_cancel.value.status == 400
        assert exc_cancel.value.code == "VALIDATION_ERROR"
    finally:
        engine.dispose()

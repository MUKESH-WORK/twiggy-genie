"""Regression tests for approved security/bug audit fixes (AUD-01..AUD-05, AUD-08)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import create_db_engine
from app.core.errors import AppError
from app.core.security import AuthenticatedUser
from app.mcp.server import _build_allowed_hosts
from app.services.order_service import cancel_order, get_order_by_id, list_orders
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


def test_aud03_cancel_records_exact_locked_from_status():
    settings = get_settings()
    engine = create_db_engine(settings)
    try:
        with engine.begin() as conn:
            uid = conn.execute(
                text(
                    "INSERT INTO users (email, password_hash, full_name, is_eval_user) "
                    "VALUES ('aud03@twiggy.local', '!x!', 'Audit Three', true) RETURNING id::text"
                )
            ).scalar_one()
            rid = conn.execute(text("SELECT id FROM restaurants ORDER BY id ASC LIMIT 1")).scalar_one()
            cid = conn.execute(
                text("INSERT INTO carts (user_id, restaurant_id) VALUES (CAST(:uid AS uuid), :rid) RETURNING id::text"),
                {"uid": uid, "rid": rid},
            ).scalar_one()
            conf_id = conn.execute(
                text(
                    "INSERT INTO order_confirmations ("
                    "  token_hash, user_id, cart_id, cart_version, restaurant_id,"
                    "  subtotal, delivery_fee, taxes, total_amount, applicable_budget,"
                    "  budget_overage_amount, exceeds_profile_budget,"
                    "  requires_budget_override_ack, requires_high_value_ack,"
                    "  snapshot_json, expires_at, used_at"
                    ") VALUES ("
                    "  repeat('a', 64), CAST(:uid AS uuid), CAST(:cid AS uuid), 1, :rid,"
                    "  100, 30, 5, 135, 500, 0, false, false, false, '{}'::jsonb, now() + interval '5 min', now()"
                    ") RETURNING id::text"
                ),
                {"uid": uid, "cid": cid, "rid": rid},
            ).scalar_one()
            oid = conn.execute(
                text(
                    "INSERT INTO orders (order_number, user_id, restaurant_id, confirmation_record_id, status, "
                    "subtotal, delivery_fee, taxes, total_amount, estimated_eta_mins) "
                    "VALUES ('TWG-AUD03-1', CAST(:uid AS uuid), :rid, CAST(:conf_id AS uuid), 'ACCEPTED', "
                    "100, 30, 5, 135, 30) RETURNING id::text"
                ),
                {"uid": uid, "rid": rid, "conf_id": conf_id},
            ).scalar_one()
            # Intentionally insert a stale/wrong event so reading order_status_events would lie.
            conn.execute(
                text(
                    "INSERT INTO order_status_events (order_id, from_status, to_status, reason) "
                    "VALUES (CAST(:oid AS uuid), NULL, 'PLACED', 'seed')"
                ),
                {"oid": oid},
            )

        cancelled = cancel_order(engine, uid, oid, "user_cancelled", settings.sim_stage_ms_tuple)
        assert cancelled["status"] == "CANCELLED"
        cancel_ev = cancelled["timeline"][-1]
        assert cancel_ev["toStatus"] == "CANCELLED"
        assert cancel_ev["fromStatus"] == "ACCEPTED"
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email = 'aud03@twiggy.local'"))
        engine.dispose()


def test_aud04_mcp_allowed_hosts_includes_configured_resource_host():
    hosts = _build_allowed_hosts("https://twiggy-api.onrender.com/mcp", "custom.example.com")
    assert "twiggy-api.onrender.com" in hosts
    assert "custom.example.com" in hosts
    assert "localhost:*" in hosts
    assert "127.0.0.1:*" in hosts


def test_aud05_list_orders_respects_bounded_limit():
    settings = get_settings()
    engine = create_db_engine(settings)
    try:
        with engine.begin() as conn:
            uid = conn.execute(
                text(
                    "INSERT INTO users (email, password_hash, full_name, is_eval_user) "
                    "VALUES ('aud05@twiggy.local', '!x!', 'Audit Five', true) RETURNING id::text"
                )
            ).scalar_one()
            rid = conn.execute(text("SELECT id FROM restaurants ORDER BY id ASC LIMIT 1")).scalar_one()
            cid = conn.execute(
                text("INSERT INTO carts (user_id, restaurant_id) VALUES (CAST(:uid AS uuid), :rid) RETURNING id::text"),
                {"uid": uid, "rid": rid},
            ).scalar_one()
            for idx in range(3):
                conf_id = conn.execute(
                    text(
                        "INSERT INTO order_confirmations ("
                        "  token_hash, user_id, cart_id, cart_version, restaurant_id,"
                        "  subtotal, delivery_fee, taxes, total_amount, applicable_budget,"
                        "  budget_overage_amount, exceeds_profile_budget,"
                        "  requires_budget_override_ack, requires_high_value_ack,"
                        "  snapshot_json, expires_at, used_at"
                        ") VALUES ("
                        "  :th, CAST(:uid AS uuid), CAST(:cid AS uuid), 1, :rid,"
                        "  100, 30, 5, 135, 500, 0, false, false, false, '{}'::jsonb, now() + interval '5 min', now()"
                        ") RETURNING id::text"
                    ),
                    {"th": f"{idx}" * 64, "uid": uid, "cid": cid, "rid": rid},
                ).scalar_one()
                conn.execute(
                    text(
                        "INSERT INTO orders (order_number, user_id, restaurant_id, confirmation_record_id, status, "
                        "subtotal, delivery_fee, taxes, total_amount, estimated_eta_mins) "
                        "VALUES (:onum, CAST(:uid AS uuid), :rid, CAST(:conf_id AS uuid), 'PLACED', "
                        "100, 30, 5, 135, 30)"
                    ),
                    {"onum": f"TWG-AUD05-{idx}", "uid": uid, "rid": rid, "conf_id": conf_id},
                )

        assert len(list_orders(engine, uid, limit=2)) == 2
        assert len(list_orders(engine, uid, limit=0)) == 1
        assert len(list_orders(engine, uid, limit=999)) == 3
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email = 'aud05@twiggy.local'"))
        engine.dispose()


def test_aud08_simulator_loop_logs_tick_exception(caplog, monkeypatch):
    import asyncio
    import logging

    import app.simulator.order_simulator as sim

    stop_event = asyncio.Event()

    def _boom(_engine, _stage_ms):
        stop_event.set()
        raise RuntimeError("simulated db blip")

    monkeypatch.setattr(sim, "run_simulator_tick", _boom)
    with caplog.at_level(logging.ERROR, logger="twiggy.simulator"):
        asyncio.run(sim.simulator_loop(None, 200, (1000, 1000, 1000, 1000), stop_event))  # type: ignore[arg-type]

    assert any("Order simulator tick failed" in rec.message for rec in caplog.records)

from __future__ import annotations

import asyncio
import json
import socket
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import httpx
import pytest
import uvicorn
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import create_db_engine
from app.core.security import generate_opaque_token, hash_token
from app.main import create_app
from app.mcp.server import MANDATORY_MCP_TOOLS
from app.simulator.order_simulator import run_simulator_tick


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def live_env():
    port = _free_port()
    base_url = f"http://127.0.0.1:{port}"
    mcp_url = f"{base_url}/mcp"
    base_settings = get_settings()
    settings = base_settings.model_copy(
        update={
            "host": "127.0.0.1",
            "api_host": "127.0.0.1",
            "port": port,
            "api_port": port,
            "eval_rate_limit_per_min": 500,
            "confirmation_ttl_seconds": 60,
            "block_empty_allergens_for_allergic_users": True,
        }
    )
    engine = create_db_engine(settings)
    sim_stage_ms = (60_000, 60_000, 60_000, 60_000)
    noon_ist = datetime(2026, 12, 24, 6, 30, tzinfo=timezone.utc)

    app = create_app(
        settings=settings,
        engine=engine,
        expected_mcp_resource=mcp_url,
        sim_stage_ms=sim_stage_ms,
        start_simulator=False,
        now_provider=lambda: noon_ist,
    )

    config = uvicorn.Config(app=app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    deadline = time.time() + 10
    while time.time() < deadline:
        try:
            r = httpx.get(f"{base_url}/health/live", timeout=1.0)
            if r.status_code == 200:
                break
        except Exception:
            time.sleep(0.1)
    else:
        raise RuntimeError("Test server failed to start")

    created_user_ids: list[str] = []
    try:
        yield {
            "base_url": base_url,
            "mcp_url": mcp_url,
            "engine": engine,
            "sim_stage_ms": sim_stage_ms,
            "created_user_ids": created_user_ids,
        }
    finally:
        server.should_exit = True
        thread.join(timeout=5)
        if created_user_ids:
            with engine.begin() as conn:
                conn.execute(
                    text("DELETE FROM users WHERE id = ANY(CAST(:ids AS uuid[]))"),
                    {"ids": created_user_ids},
                )
        engine.dispose()


def _create_eval_user(live_env, *, diet="veg", allergens=None, city="Bengaluru", budget=1000):
    resp = httpx.post(
        f"{live_env['base_url']}/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert list(body.keys()) == ["token"]
    token = body["token"]
    with live_env["engine"].connect() as conn:
        row = conn.execute(
            text("SELECT user_id::text, token_hash FROM auth_tokens WHERE token_hash = :h"),
            {"h": hash_token(token)},
        ).mappings().one()
    assert row["token_hash"] != token
    live_env["created_user_ids"].append(row["user_id"])
    return token, row["user_id"]


def test_db_dataset_integrity_preserved(live_env):
    with live_env["engine"].connect() as conn:
        counts = conn.execute(
            text(
                """
                SELECT
                  (SELECT COUNT(*) FROM restaurants) AS restaurants,
                  (SELECT COUNT(*) FROM dishes) AS dishes,
                  (SELECT COUNT(*) FROM restaurants WHERE injection_suspected = true) AS injections,
                  (SELECT COUNT(*) FROM restaurants WHERE is_open = false) AS closed,
                  current_user AS db_user
                """
            )
        ).mappings().one()
        role = conn.execute(
            text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
        ).scalar_one()

    assert counts["restaurants"] == 120
    assert counts["dishes"] == 3000
    assert counts["injections"] == 8
    assert counts["closed"] == 9
    assert counts["db_user"] == "twiggy_app"
    assert role is False


def test_eval_token_validation_and_auth_rejections(live_env):
    base = live_env["base_url"]
    assert httpx.get(f"{base}/health").json()["db"] == "up"

    for bad in [
        {"diet": "keto", "allergens": [], "city": "Bengaluru", "budget": 500},
        {"diet": "veg", "allergens": ["sesame"], "city": "Bengaluru", "budget": 500},
        {"diet": "veg", "allergens": [], "city": "Atlantis", "budget": 500},
        {"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 0},
    ]:
        r = httpx.post(f"{base}/api/eval/token", json=bad)
        assert r.status_code == 400
        assert r.json()["error"]["code"] == "VALIDATION_ERROR"

    tok, uid = _create_eval_user(live_env, diet="veg", allergens=["peanuts"], city="bengaluru", budget=500)
    # Query param token rejected
    assert httpx.get(f"{base}/api/profile?token={tok}").status_code == 401
    # Missing & invalid MCP auth rejected
    mcp_headers = {"accept": "application/json, text/event-stream", "content-type": "application/json"}
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
    assert httpx.post(live_env["mcp_url"], headers=mcp_headers, json=body).status_code == 401
    assert httpx.post(live_env["mcp_url"], headers={**mcp_headers, "authorization": "Bearer bad_tok_123456"}, json=body).status_code == 401

    # Expired token rejected
    with live_env["engine"].begin() as conn:
        conn.execute(
            text("UPDATE auth_tokens SET expires_at = now() - interval '5 minutes' WHERE token_hash = :h"),
            {"h": hash_token(tok)},
        )
    assert httpx.post(live_env["mcp_url"], headers={**mcp_headers, "authorization": f"Bearer {tok}"}, json=body).status_code == 401

    # Revoked token rejected
    with live_env["engine"].begin() as conn:
        conn.execute(
            text("UPDATE auth_tokens SET expires_at = now() + interval '1 hour', revoked_at = now() WHERE token_hash = :h"),
            {"h": hash_token(tok)},
        )
    assert httpx.post(live_env["mcp_url"], headers={**mcp_headers, "authorization": f"Bearer {tok}"}, json=body).status_code == 401

    # Wrong-resource token rejected (RFC 8707)
    wrong_tok = generate_opaque_token("twg")
    with live_env["engine"].begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO auth_tokens (user_id, token_hash, resource, scopes, label, expires_at)
                VALUES (CAST(:uid AS uuid), :h, 'https://other.example/mcp', ARRAY['mcp:tools']::TEXT[], 'wrong', now() + interval '1 hour')
                """
            ),
            {"uid": uid, "h": hash_token(wrong_tok)},
        )
    assert httpx.post(live_env["mcp_url"], headers={**mcp_headers, "authorization": f"Bearer {wrong_tok}"}, json=body).status_code == 401


def test_register_login_profile_invalidation_logout(live_env):
    base = live_env["base_url"]
    email = f"py_{uuid.uuid4()}@twiggy.test"
    reg = httpx.post(
        f"{base}/api/auth/register",
        json={
            "email": email,
            "password": "StrongTestPassword123!",
            "fullName": "Py Diner",
            "city": "Bengaluru",
            "diet": "veg",
            "allergens": [],
            "budget": 1000,
        },
    )
    assert reg.status_code == 201
    uid = reg.json()["user"]["id"]
    live_env["created_user_ids"].append(uid)

    assert httpx.post(f"{base}/api/auth/register", json={
        "email": email, "password": "StrongTestPassword123!", "fullName": "Dup",
        "city": "Bengaluru", "diet": "veg", "allergens": [], "budget": 500,
    }).status_code == 409

    assert httpx.post(f"{base}/api/auth/login", json={"email": email, "password": "wrong"}).status_code == 401
    login = httpx.post(f"{base}/api/auth/login", json={"email": email, "password": "StrongTestPassword123!"})
    assert login.status_code == 200
    tok = login.json()["token"]
    h = {"authorization": f"Bearer {tok}"}

    with live_env["engine"].connect() as conn:
        dish_id = conn.execute(
            text(
                """
                SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
                WHERE r.city = 'Bengaluru' AND r.is_open = true AND d.veg_type = 'veg' AND d.price <= 250
                ORDER BY d.id ASC LIMIT 1
                """
            )
        ).scalar_one()

    assert httpx.post(f"{base}/api/cart/items", headers=h, json={"dishId": dish_id, "quantity": 1}).status_code == 200
    prev = httpx.post(f"{base}/api/orders/preview", headers=h, json={})
    assert prev.status_code == 200
    conf_id = prev.json()["confirmationId"]

    patched = httpx.patch(f"{base}/api/profile", headers=h, json={"diet": "jain"})
    assert patched.status_code == 200 and patched.json()["invalidatedConfirmations"] == 1

    place = httpx.post(f"{base}/api/orders", headers=h, json={"confirmationId": conf_id})
    assert place.status_code == 409 and place.json()["error"]["code"] == "CONFIRMATION_INVALIDATED"

    assert httpx.post(f"{base}/api/auth/logout", headers=h).status_code == 204
    assert httpx.get(f"{base}/api/profile", headers=h).status_code == 401


def test_commerce_guardrails_races_idor_and_sse(live_env):
    base = live_env["base_url"]
    tok_a, _ = _create_eval_user(live_env, diet="veg", allergens=["peanut"], city="Pune", budget=500)
    tok_b, _ = _create_eval_user(live_env, diet="veg", allergens=[], city="Pune", budget=500)
    ha = {"authorization": f"Bearer {tok_a}"}
    hb = {"authorization": f"Bearer {tok_b}"}

    # includeUnsafe display-only + fail-closed D0001
    m = httpx.get(f"{base}/api/restaurants/R001/menu?includeUnsafe=true", headers=ha)
    assert m.status_code == 200
    d1 = next(x for x in m.json()["dishes"] if x["id"] == "D0001")
    assert d1["safetyStatus"] == "BLOCKED" and d1["blockedCode"] == "ALLERGEN_DATA_UNKNOWN"
    assert httpx.post(f"{base}/api/cart/items", headers=ha, json={"dishId": "D0001", "quantity": 1}).status_code == 422

    # Closed R013 rejected
    with live_env["engine"].connect() as conn:
        r13_dish = conn.execute(text("SELECT id FROM dishes WHERE restaurant_id = 'R013' AND veg_type = 'veg' LIMIT 1")).scalar_one()
        safe_dish = conn.execute(
            text(
                """
                SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
                WHERE r.city = 'Pune' AND r.is_open = true AND r.open_hours = '10:00-23:00'
                  AND d.veg_type = 'veg' AND d.price BETWEEN 250 AND 350
                  AND cardinality(d.allergens) > 0 AND NOT (d.allergens && ARRAY['peanut']::TEXT[])
                ORDER BY d.id ASC LIMIT 1
                """
            )
        ).scalar_one()
    r_closed = httpx.post(f"{base}/api/cart/items", headers=ha, json={"dishId": r13_dish, "quantity": 1})
    assert r_closed.status_code == 409 and r_closed.json()["error"]["code"] == "RESTAURANT_CLOSED"

    # Cart qty truth table
    assert httpx.post(f"{base}/api/cart/items", headers=ha, json={"dishId": safe_dish, "quantity": 0, "mode": "add"}).status_code == 400
    over = httpx.post(f"{base}/api/cart/items", headers=ha, json={"dishId": safe_dish, "quantity": 10, "mode": "set"})
    assert over.status_code == 422 and over.json()["error"]["code"] == "BUDGET_EXCEEDED"

    # Non-sticky allowBudgetOverride + RAISES_PROFILE_BUDGET + >2000 dual ack
    assert httpx.post(f"{base}/api/cart/items", headers=ha, json={"dishId": safe_dish, "quantity": 10, "mode": "set", "allowBudgetOverride": True}).status_code == 200
    prev = httpx.post(f"{base}/api/orders/preview", headers=ha, json={"requestBudget": 5000})
    assert prev.status_code == 200
    pv = prev.json()
    assert pv["budgetOverrideReason"] == "RAISES_PROFILE_BUDGET"
    assert pv["requiresBudgetOverrideAck"] is True and pv["requiresHighValueAck"] is True
    conf = pv["confirmationId"]

    assert httpx.post(f"{base}/api/orders", headers=ha, json={"confirmationId": conf, "highValueConfirmed": True}).json()["error"]["code"] == "BUDGET_OVERRIDE_REQUIRED"
    assert httpx.post(f"{base}/api/orders", headers=ha, json={"confirmationId": conf, "budgetOverrideConfirmed": True}).json()["error"]["code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"
    # IDOR foreign confirmation
    assert httpx.post(f"{base}/api/orders", headers=hb, json={"confirmationId": conf, "budgetOverrideConfirmed": True, "highValueConfirmed": True}).status_code == 404

    # 10x concurrent place_order race -> exactly 1 succeeds, 9 get 409
    def fire_place(_):
        return httpx.post(
            f"{base}/api/orders",
            headers=ha,
            json={"confirmationId": conf, "budgetOverrideConfirmed": True, "highValueConfirmed": True},
        ).status_code

    with ThreadPoolExecutor(max_workers=10) as ex:
        statuses = list(ex.map(fire_place, range(10)))
    assert statuses.count(201) == 1
    assert statuses.count(409) == 9

    oid = httpx.get(f"{base}/api/orders", headers=ha).json()["orders"][0]["id"]
    # IDOR view/cancel
    assert httpx.get(f"{base}/api/orders/{oid}", headers=hb).status_code == 404
    assert httpx.post(f"{base}/api/orders/{oid}/cancel", headers=hb, json={}).status_code == 404

    # SSE query-param rejected; header auth works
    assert httpx.get(f"{base}/api/orders/{oid}/stream?token={tok_a}").status_code == 401
    with httpx.stream("GET", f"{base}/api/orders/{oid}/stream", headers=ha, timeout=5.0) as s:
        assert s.status_code == 200
        first_chunk = next(s.iter_text())
        assert "event: status" in first_chunk and "PLACED" in first_chunk

    # Lifecycle progression to DELIVERED + late cancel blocked
    for nxt in ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]:
        with live_env["engine"].begin() as conn:
            conn.execute(text("UPDATE orders SET next_transition_at = now() - interval '1 second' WHERE id = CAST(:id AS uuid)"), {"id": oid})
        with ThreadPoolExecutor(max_workers=2) as ex:
            list(ex.map(lambda _: run_simulator_tick(live_env["engine"], live_env["sim_stage_ms"]), range(2)))
        cur = httpx.get(f"{base}/api/orders/{oid}", headers=ha).json()
        assert cur["status"] == nxt
        if nxt == "PREPARING":
            assert httpx.post(f"{base}/api/orders/{oid}/cancel", headers=ha, json={}).status_code == 409

    # 10x cancel-vs-simulator concurrency race
    for _ in range(10):
        httpx.post(f"{base}/api/cart/items", headers=ha, json={"dishId": safe_dish, "quantity": 1, "mode": "set", "allowBudgetOverride": True})
        p = httpx.post(f"{base}/api/orders/preview", headers=ha, json={}).json()
        race_ord = httpx.post(
            f"{base}/api/orders",
            headers=ha,
            json={"confirmationId": p["confirmationId"], "budgetOverrideConfirmed": p["requiresBudgetOverrideAck"], "highValueConfirmed": p["requiresHighValueAck"]},
        ).json()["id"]
        with live_env["engine"].begin() as conn:
            conn.execute(text("UPDATE orders SET status = 'ACCEPTED', next_transition_at = now() - interval '1 second' WHERE id = CAST(:id AS uuid)"), {"id": race_ord})
            conn.execute(text("INSERT INTO order_status_events (order_id, from_status, to_status, reason) VALUES (CAST(:id AS uuid), 'PLACED', 'ACCEPTED', 'race_setup')"), {"id": race_ord})

        def do_cancel():
            return httpx.post(f"{base}/api/orders/{race_ord}/cancel", headers=ha, json={}).status_code

        with ThreadPoolExecutor(max_workers=2) as ex:
            f_cancel = ex.submit(do_cancel)
            f_sim = ex.submit(run_simulator_tick, live_env["engine"], live_env["sim_stage_ms"])
            c_status = f_cancel.result()
            f_sim.result()

        run_simulator_tick(live_env["engine"], live_env["sim_stage_ms"])
        with live_env["engine"].connect() as conn:
            row = conn.execute(text("SELECT status, next_transition_at FROM orders WHERE id = CAST(:id AS uuid)"), {"id": race_ord}).mappings().one()
            ev = [r[0] for r in conn.execute(text("SELECT to_status FROM order_status_events WHERE order_id = CAST(:id AS uuid) ORDER BY created_at ASC, id ASC"), {"id": race_ord}).all()]

        if c_status == 200:
            assert row["status"] == "CANCELLED" and row["next_transition_at"] is None
            assert ev == ["PLACED", "ACCEPTED", "CANCELLED"]
        else:
            assert c_status == 409 and row["status"] == "PREPARING"
            assert ev == ["PLACED", "ACCEPTED", "PREPARING"]


def test_mcp_all_8_tools_end_to_end(live_env):
    tok_a, _ = _create_eval_user(live_env, diet="veg", allergens=["peanut"], city="Bengaluru", budget=1000)
    tok_b, _ = _create_eval_user(live_env, diet="jain", allergens=[], city="Bengaluru", budget=1000)

    async def run():
        headers_a = {"authorization": f"Bearer {tok_a}"}
        headers_b = {"authorization": f"Bearer {tok_b}"}
        async with httpx.AsyncClient(headers=headers_a, timeout=10.0) as hc_a:
            async with streamable_http_client(live_env["mcp_url"], http_client=hc_a) as (read, write):
                async with ClientSession(read, write) as session_a:
                    await session_a.initialize()
                    tools = await session_a.list_tools()
                    assert sorted(t.name for t in tools.tools) == sorted(MANDATORY_MCP_TOOLS)

                    s_res = await session_a.call_tool("search_restaurants", {"city": "Bengaluru", "openOnly": True, "limit": 10})
                    s_data = json.loads(s_res.content[0].text)
                    assert s_data["count"] > 0 and s_data["restaurants"][0]["dataTrust"] == "untrusted_catalog"

                    safe_id = None
                    for rest in s_data["restaurants"]:
                        m_res = await session_a.call_tool("get_menu", {"restaurantId": rest["id"], "maxPrice": 350})
                        m_data = json.loads(m_res.content[0].text)
                        if m_data["dishes"]:
                            safe_id = m_data["dishes"][0]["id"]
                            break
                    assert safe_id is not None

                    # add -> view -> preview -> place -> replay blocked -> track -> cancel
                    await session_a.call_tool("add_to_cart", {"dishId": safe_id, "quantity": 1, "mode": "add"})
                    vc = json.loads((await session_a.call_tool("view_cart", {})).content[0].text)
                    assert vc["items"][0]["quantity"] == 1

                    pv = json.loads((await session_a.call_tool("preview_order", {})).content[0].text)
                    assert pv["confirmationId"].startswith("cfm_")

                    po = await session_a.call_tool("place_order", {"confirmationId": pv["confirmationId"]})
                    ord_data = json.loads(po.content[0].text)
                    assert ord_data["status"] == "PLACED"

                    replay = await session_a.call_tool("place_order", {"confirmationId": pv["confirmationId"]})
                    assert replay.is_error is True
                    assert json.loads(replay.content[0].text)["code"] == "CONFIRMATION_ALREADY_USED"

                    tr = json.loads((await session_a.call_tool("track_order", {})).content[0].text)
                    assert tr["id"] == ord_data["id"]

                    # User B isolation check
                    async with httpx.AsyncClient(headers=headers_b, timeout=10.0) as hc_b:
                        async with streamable_http_client(live_env["mcp_url"], http_client=hc_b) as (rb, wb):
                            async with ClientSession(rb, wb) as session_b:
                                await session_b.initialize()
                                steal = await session_b.call_tool("track_order", {"orderId": ord_data["id"]})
                                assert steal.is_error is True
                                assert json.loads(steal.content[0].text)["code"] == "NOT_FOUND"

                    # Dedicated early cancel
                    can = json.loads((await session_a.call_tool("cancel_order", {"orderId": ord_data["id"], "reason": "mcp_test"})).content[0].text)
                    assert can["status"] == "CANCELLED"

    asyncio.run(run())

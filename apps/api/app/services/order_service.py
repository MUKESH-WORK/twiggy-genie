from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import Engine, text

from app.core.config import DeliveryConfig
from app.core.errors import AppError
from app.core.security import AuthenticatedUser, generate_opaque_token, hash_token
from app.schemas.common import PlaceOrderRequest, PreviewOrderRequest
from app.services.availability_service import is_restaurant_open_now
from app.services.budget_service import evaluate_order_budget
from app.services.cart_service import build_cart_view
from app.services.delivery import calculate_eta_mins, calculate_price_breakdown
from app.services.safety_service import evaluate_dish_safety
from app.simulator.order_simulator import catch_up_order_if_due, get_next_transition_time


def create_order_preview(
    engine: Engine,
    user: AuthenticatedUser,
    payload: PreviewOrderRequest,
    *,
    delivery_config: DeliveryConfig,
    high_value_threshold: float,
    confirmation_ttl_seconds: int,
    tz_name: str = "Asia/Kolkata",
    block_empty_allergens: bool = True,
    now: datetime | None = None,
) -> dict[str, Any]:
    cart = build_cart_view(
        engine,
        user,
        delivery_config=delivery_config,
        high_value_threshold=high_value_threshold,
        tz_name=tz_name,
        block_empty_allergens=block_empty_allergens,
        now=now,
    )
    if not cart["items"] or not cart["restaurant"]:
        raise AppError(400, "EMPTY_CART", "Your cart is empty. Add items before previewing an order.")

    with engine.connect() as conn:
        rest = conn.execute(
            text("SELECT is_open, open_hours, name FROM restaurants WHERE id = :rid"),
            {"rid": cart["restaurant"]["id"]},
        ).mappings().first()

    avail = is_restaurant_open_now(
        is_open=bool(rest["is_open"]) if rest else False,
        open_hours=rest["open_hours"] if rest else "",
        now=now,
        tz_name=tz_name,
    )
    if not avail.open:
        raise AppError(409, "RESTAURANT_CLOSED", avail.message or "Restaurant is currently closed.")

    for item in cart["items"]:
        safety = evaluate_dish_safety(
            dish_name=item["name"],
            veg_type=item["vegType"],
            jain_friendly=item["jainFriendly"],
            dish_allergens=item["allergens"],
            user_diet=user.diet,
            user_allergens=user.allergens,
            block_empty_allergens_for_allergic_users=block_empty_allergens,
        )
        if not safety.safe:
            raise AppError(
                422, safety.code or "SAFETY_CONFLICT", safety.reason or "Unsafe item in cart."
            )

    budget = evaluate_order_budget(
        total_amount=cart["totalAmount"],
        profile_budget=user.budget,
        request_budget=payload.requestBudget,
        high_value_threshold=high_value_threshold,
    )

    warnings: list[str] = []
    if budget["requiresBudgetOverrideAck"]:
        if budget["budgetOverrideReason"] == "RAISES_PROFILE_BUDGET":
            warnings.append(
                f"Requested budget ₹{budget['applicableBudget']} exceeds your profile budget "
                f"₹{user.budget}. Explicit budgetOverrideConfirmed is required at placement."
            )
        else:
            warnings.append(
                f"Order total ₹{cart['totalAmount']} exceeds applicable budget "
                f"₹{budget['applicableBudget']} by ₹{budget['budgetOverageAmount']}. "
                "Explicit budgetOverrideConfirmed is required at placement."
            )
    if budget["requiresHighValueAck"]:
        warnings.append(
            f"Order total ₹{cart['totalAmount']} exceeds ₹{high_value_threshold}. "
            "Explicit highValueConfirmed is required at placement."
        )

    ext_token = generate_opaque_token("cfm")
    token_hash = hash_token(ext_token)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=confirmation_ttl_seconds)

    snapshot = {
        "restaurant": cart["restaurant"],
        "items": cart["items"],
        "breakdown": {
            "subtotal": cart["subtotal"],
            "deliveryFee": cart["deliveryFee"],
            "taxes": cart["taxes"],
            "totalAmount": cart["totalAmount"],
        },
        "profileSnapshot": {
            "city": user.city,
            "diet": user.diet,
            "allergens": user.allergens,
            "budget": user.budget,
        },
    }

    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO order_confirmations (
                  token_hash, user_id, cart_id, cart_version, restaurant_id,
                  subtotal, delivery_fee, taxes, total_amount,
                  applicable_budget, budget_overage_amount, exceeds_profile_budget,
                  budget_override_reason, requires_budget_override_ack, requires_high_value_ack,
                  snapshot_json, expires_at
                ) VALUES (
                  :token_hash, CAST(:user_id AS uuid), CAST(:cart_id AS uuid), :cart_version, :restaurant_id,
                  :subtotal, :delivery_fee, :taxes, :total_amount,
                  :applicable_budget, :budget_overage_amount, :exceeds_profile_budget,
                  :budget_override_reason, :requires_budget_override_ack, :requires_high_value_ack,
                  CAST(:snapshot_json AS jsonb), :expires_at
                )
                """
            ),
            {
                "token_hash": token_hash,
                "user_id": user.user_id,
                "cart_id": cart["cartId"],
                "cart_version": cart["version"],
                "restaurant_id": cart["restaurant"]["id"],
                "subtotal": cart["subtotal"],
                "delivery_fee": cart["deliveryFee"],
                "taxes": cart["taxes"],
                "total_amount": cart["totalAmount"],
                "applicable_budget": budget["applicableBudget"],
                "budget_overage_amount": budget["budgetOverageAmount"],
                "exceeds_profile_budget": budget["exceedsProfileBudget"],
                "budget_override_reason": budget["budgetOverrideReason"],
                "requires_budget_override_ack": budget["requiresBudgetOverrideAck"],
                "requires_high_value_ack": budget["requiresHighValueAck"],
                "snapshot_json": json.dumps(snapshot),
                "expires_at": expires_at,
            },
        )

    return {
        "confirmationId": ext_token,
        "expiresAt": expires_at.isoformat(),
        "cartVersion": cart["version"],
        "restaurant": {
            "id": cart["restaurant"]["id"],
            "name": cart["restaurant"]["name"],
            "city": cart["restaurant"]["city"],
            "cuisine": cart["restaurant"]["cuisine"],
            "etaMins": cart["restaurant"]["etaMins"],
        },
        "items": [
            {
                "dishId": i["dishId"],
                "name": i["name"],
                "quantity": i["quantity"],
                "unitPrice": i["unitPrice"],
                "lineTotal": i["lineTotal"],
                "vegType": i["vegType"],
                "spiceLevel": i["spiceLevel"],
            }
            for i in cart["items"]
        ],
        "breakdown": {
            "subtotal": cart["subtotal"],
            "deliveryFee": cart["deliveryFee"],
            "taxes": cart["taxes"],
            "totalAmount": cart["totalAmount"],
        },
        "applicableBudget": budget["applicableBudget"],
        "budgetOverageAmount": budget["budgetOverageAmount"],
        "exceedsProfileBudget": budget["exceedsProfileBudget"],
        "budgetOverrideReason": budget["budgetOverrideReason"],
        "requiresBudgetOverrideAck": budget["requiresBudgetOverrideAck"],
        "requiresHighValueAck": budget["requiresHighValueAck"],
        "warnings": warnings,
    }


def place_order_atomic(
    engine: Engine,
    user: AuthenticatedUser,
    payload: PlaceOrderRequest,
    *,
    delivery_config: DeliveryConfig,
    high_value_threshold: float,
    sim_stage_ms: tuple[int, int, int, int],
    tz_name: str = "Asia/Kolkata",
    block_empty_allergens: bool = True,
    now: datetime | None = None,
) -> dict[str, Any]:
    token_hash = hash_token(payload.confirmationId)

    with engine.begin() as conn:
        # Lock order: order_confirmations -> carts (deadlock prevention).
        conf = conn.execute(
            text(
                """
                SELECT
                  id::text AS id, user_id::text AS user_id, cart_id::text AS cart_id,
                  cart_version, restaurant_id, subtotal, delivery_fee, taxes, total_amount,
                  applicable_budget, budget_overage_amount, budget_override_reason,
                  requires_budget_override_ack, requires_high_value_ack,
                  expires_at, used_at, invalidated_at
                FROM order_confirmations
                WHERE token_hash = :token_hash
                FOR UPDATE
                """
            ),
            {"token_hash": token_hash},
        ).mappings().first()

        if conf is None or conf["user_id"] != user.user_id:
            raise AppError(404, "CONFIRMATION_INVALID", "Confirmation ID was not found.")
        if conf["invalidated_at"] is not None:
            raise AppError(
                409,
                "CONFIRMATION_INVALIDATED",
                "Confirmation was invalidated because your profile restrictions changed. Please preview again.",
            )
        if conf["used_at"] is not None:
            raise AppError(
                409,
                "CONFIRMATION_ALREADY_USED",
                "Confirmation ID has already been used to place an order.",
            )
        exp = conf["expires_at"]
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= datetime.now(timezone.utc):
            raise AppError(
                410,
                "CONFIRMATION_EXPIRED",
                "Confirmation ID has expired. Please preview your order again.",
            )

        if conf["requires_budget_override_ack"] and not payload.budgetOverrideConfirmed:
            raise AppError(
                409,
                "BUDGET_OVERRIDE_REQUIRED",
                "Explicit budgetOverrideConfirmed: true is required to place this order.",
                {
                    "reason": conf["budget_override_reason"],
                    "applicableBudget": float(conf["applicable_budget"]),
                    "totalAmount": float(conf["total_amount"]),
                    "overageAmount": float(conf["budget_overage_amount"]),
                },
            )
        if conf["requires_high_value_ack"] and not payload.highValueConfirmed:
            raise AppError(
                409,
                "HIGH_VALUE_CONFIRMATION_REQUIRED",
                f"Orders exceeding ₹{high_value_threshold} require explicit highValueConfirmed: true.",
                {"totalAmount": float(conf["total_amount"]), "threshold": high_value_threshold},
            )

        cart = conn.execute(
            text(
                """
                SELECT id::text AS id, restaurant_id, version
                FROM carts
                WHERE id = CAST(:cid AS uuid) AND user_id = CAST(:uid AS uuid)
                FOR UPDATE
                """
            ),
            {"cid": conf["cart_id"], "uid": user.user_id},
        ).mappings().first()

        if (
            cart is None
            or int(cart["version"]) != int(conf["cart_version"])
            or cart["restaurant_id"] != conf["restaurant_id"]
        ):
            raise AppError(
                409,
                "CART_MODIFIED_AFTER_PREVIEW",
                "Your cart changed after the preview was created. Please preview your order again.",
            )

        rest = conn.execute(
            text("SELECT id, name, lat, lng, open_hours, is_open FROM restaurants WHERE id = :rid"),
            {"rid": conf["restaurant_id"]},
        ).mappings().first()
        avail = is_restaurant_open_now(
            is_open=bool(rest["is_open"]) if rest else False,
            open_hours=rest["open_hours"] if rest else "",
            now=now,
            tz_name=tz_name,
        )
        if not avail.open:
            raise AppError(
                409,
                "RESTAURANT_CLOSED",
                avail.message or "Restaurant is closed and cannot accept orders.",
            )

        item_rows = conn.execute(
            text(
                """
                SELECT
                  ci.dish_id, ci.quantity, d.name, d.veg_type, d.jain_friendly,
                  d.spice_level, d.allergens, d.price, d.prep_minutes
                FROM cart_items ci
                JOIN dishes d ON d.id = ci.dish_id
                WHERE ci.cart_id = CAST(:cid AS uuid)
                ORDER BY d.id ASC
                """
            ),
            {"cid": cart["id"]},
        ).mappings().all()
        if not item_rows:
            raise AppError(400, "EMPTY_CART", "Cart is empty.")

        for item in item_rows:
            safety = evaluate_dish_safety(
                dish_name=item["name"],
                veg_type=item["veg_type"],
                jain_friendly=bool(item["jain_friendly"]),
                dish_allergens=list(item["allergens"] or []),
                user_diet=user.diet,
                user_allergens=user.allergens,
                block_empty_allergens_for_allergic_users=block_empty_allergens,
            )
            if not safety.safe:
                raise AppError(
                    422, safety.code or "SAFETY_CONFLICT", safety.reason or "Unsafe item."
                )

        subtotal_raw = sum(int(i["price"]) * int(i["quantity"]) for i in item_rows)
        breakdown = calculate_price_breakdown(subtotal_raw, delivery_config)
        max_prep = max(int(i["prep_minutes"]) for i in item_rows)
        eta = calculate_eta_mins(
            prep_minutes=max_prep,
            rest_lat=float(rest["lat"]),
            rest_lng=float(rest["lng"]),
            user_lat=user.lat,
            user_lng=user.lng,
            config=delivery_config,
        )

        conn.execute(
            text("UPDATE order_confirmations SET used_at = now() WHERE id = CAST(:id AS uuid)"),
            {"id": conf["id"]},
        )
        seq_num = conn.execute(text("SELECT nextval('order_number_seq')::text")).scalar_one()
        order_number = f"TWG-{datetime.now(timezone.utc).year}-{seq_num}"
        next_at = get_next_transition_time("PLACED", sim_stage_ms)

        order_id = conn.execute(
            text(
                """
                INSERT INTO orders (
                  order_number, user_id, restaurant_id, confirmation_record_id, status,
                  subtotal, delivery_fee, taxes, total_amount,
                  budget_override_confirmed, high_value_confirmed,
                  estimated_eta_mins, delivery_address, next_transition_at
                ) VALUES (
                  :order_number, CAST(:user_id AS uuid), :restaurant_id, CAST(:conf_id AS uuid), 'PLACED',
                  :subtotal, :delivery_fee, :taxes, :total_amount,
                  :budget_ack, :high_ack,
                  :eta_mins, :addr, :next_at
                )
                RETURNING id::text
                """
            ),
            {
                "order_number": order_number,
                "user_id": user.user_id,
                "restaurant_id": conf["restaurant_id"],
                "conf_id": conf["id"],
                "subtotal": breakdown["subtotal"],
                "delivery_fee": breakdown["deliveryFee"],
                "taxes": breakdown["taxes"],
                "total_amount": breakdown["totalAmount"],
                "budget_ack": bool(payload.budgetOverrideConfirmed),
                "high_ack": bool(payload.highValueConfirmed),
                "eta_mins": int(eta["etaMins"]),
                "addr": user.delivery_address,
                "next_at": next_at,
            },
        ).scalar_one()

        for item in item_rows:
            conn.execute(
                text(
                    """
                    INSERT INTO order_items (
                      order_id, dish_id, dish_name, unit_price, quantity, line_total, veg_type, spice_level
                    ) VALUES (
                      CAST(:oid AS uuid), :did, :dname, :uprice, :qty, :ltotal, :vtype, :spice
                    )
                    """
                ),
                {
                    "oid": order_id,
                    "did": item["dish_id"],
                    "dname": item["name"],
                    "uprice": int(item["price"]),
                    "qty": int(item["quantity"]),
                    "ltotal": int(item["price"]) * int(item["quantity"]),
                    "vtype": item["veg_type"],
                    "spice": int(item["spice_level"]),
                },
            )

        conn.execute(
            text(
                """
                INSERT INTO order_status_events (order_id, from_status, to_status, reason)
                VALUES (CAST(:oid AS uuid), NULL, 'PLACED', 'order_placed')
                """
            ),
            {"oid": order_id},
        )
        conn.execute(
            text("DELETE FROM cart_items WHERE cart_id = CAST(:cid AS uuid)"),
            {"cid": cart["id"]},
        )
        conn.execute(
            text(
                """
                UPDATE carts
                SET restaurant_id = NULL, version = version + 1, updated_at = now()
                WHERE id = CAST(:cid AS uuid)
                """
            ),
            {"cid": cart["id"]},
        )

    return get_order_by_id(engine, user.user_id, order_id, sim_stage_ms)


def list_orders(engine: Engine, user_id: str) -> list[dict[str, Any]]:
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT o.id::text AS id, o.order_number, o.restaurant_id, r.name AS restaurant_name,
                       o.status, o.subtotal, o.delivery_fee, o.taxes, o.total_amount,
                       o.budget_override_confirmed, o.high_value_confirmed,
                       o.estimated_eta_mins, o.delivery_address,
                       o.placed_at, o.cancelled_at, o.delivered_at, o.updated_at
                FROM orders o
                JOIN restaurants r ON r.id = o.restaurant_id
                WHERE o.user_id = CAST(:uid AS uuid)
                ORDER BY o.placed_at DESC
                """
            ),
            {"uid": user_id},
        ).mappings().all()

    return [
        {
            "id": o["id"],
            "orderNumber": o["order_number"],
            "restaurantId": o["restaurant_id"],
            "restaurantName": o["restaurant_name"],
            "status": o["status"],
            "subtotal": float(o["subtotal"]),
            "deliveryFee": float(o["delivery_fee"]),
            "taxes": float(o["taxes"]),
            "totalAmount": float(o["total_amount"]),
            "budgetOverrideConfirmed": bool(o["budget_override_confirmed"]),
            "highValueConfirmed": bool(o["high_value_confirmed"]),
            "estimatedEtaMins": int(o["estimated_eta_mins"]),
            "deliveryAddress": o["delivery_address"],
            "canCancel": o["status"] in ("PLACED", "ACCEPTED"),
            "placedAt": o["placed_at"].isoformat(),
            "cancelledAt": o["cancelled_at"].isoformat() if o["cancelled_at"] else None,
            "deliveredAt": o["delivered_at"].isoformat() if o["delivered_at"] else None,
            "updatedAt": o["updated_at"].isoformat(),
        }
        for o in rows
    ]


def _validate_order_uuid(order_id: str) -> str:
    try:
        return str(uuid.UUID(order_id))
    except ValueError as exc:
        raise AppError(400, "VALIDATION_ERROR", "Invalid orderId format.") from exc


def get_order_by_id(
    engine: Engine,
    user_id: str,
    order_id: str,
    sim_stage_ms: tuple[int, int, int, int],
) -> dict[str, Any]:
    order_id = _validate_order_uuid(order_id)
    with engine.connect() as conn:
        exists = conn.execute(
            text(
                "SELECT id::text FROM orders WHERE id = CAST(:oid AS uuid) AND user_id = CAST(:uid AS uuid)"
            ),
            {"oid": order_id, "uid": user_id},
        ).scalar_one_or_none()
    if not exists:
        raise AppError(404, "NOT_FOUND", "Order not found.")

    catch_up_order_if_due(engine, order_id, sim_stage_ms)

    with engine.connect() as conn:
        o = conn.execute(
            text(
                """
                SELECT o.id::text AS id, o.order_number, o.restaurant_id, r.name AS restaurant_name,
                       o.status, o.subtotal, o.delivery_fee, o.taxes, o.total_amount,
                       o.budget_override_confirmed, o.high_value_confirmed,
                       o.estimated_eta_mins, o.delivery_address,
                       o.placed_at, o.cancelled_at, o.delivered_at, o.updated_at
                FROM orders o
                JOIN restaurants r ON r.id = o.restaurant_id
                WHERE o.id = CAST(:oid AS uuid) AND o.user_id = CAST(:uid AS uuid)
                """
            ),
            {"oid": order_id, "uid": user_id},
        ).mappings().one()

        item_rows = conn.execute(
            text(
                """
                SELECT dish_id, dish_name, unit_price, quantity, line_total, veg_type, spice_level
                FROM order_items WHERE order_id = CAST(:oid AS uuid)
                ORDER BY dish_name ASC, dish_id ASC
                """
            ),
            {"oid": order_id},
        ).mappings().all()

        event_rows = conn.execute(
            text(
                """
                SELECT from_status, to_status, reason, created_at
                FROM order_status_events WHERE order_id = CAST(:oid AS uuid)
                ORDER BY created_at ASC, id ASC
                """
            ),
            {"oid": order_id},
        ).mappings().all()

    return {
        "id": o["id"],
        "orderNumber": o["order_number"],
        "restaurantId": o["restaurant_id"],
        "restaurantName": o["restaurant_name"],
        "status": o["status"],
        "subtotal": float(o["subtotal"]),
        "deliveryFee": float(o["delivery_fee"]),
        "taxes": float(o["taxes"]),
        "totalAmount": float(o["total_amount"]),
        "budgetOverrideConfirmed": bool(o["budget_override_confirmed"]),
        "highValueConfirmed": bool(o["high_value_confirmed"]),
        "estimatedEtaMins": int(o["estimated_eta_mins"]),
        "deliveryAddress": o["delivery_address"],
        "canCancel": o["status"] in ("PLACED", "ACCEPTED"),
        "placedAt": o["placed_at"].isoformat(),
        "cancelledAt": o["cancelled_at"].isoformat() if o["cancelled_at"] else None,
        "deliveredAt": o["delivered_at"].isoformat() if o["delivered_at"] else None,
        "updatedAt": o["updated_at"].isoformat(),
        "items": [
            {
                "dishId": i["dish_id"],
                "dishName": i["dish_name"],
                "unitPrice": float(i["unit_price"]),
                "quantity": int(i["quantity"]),
                "lineTotal": float(i["line_total"]),
                "vegType": i["veg_type"],
                "spiceLevel": int(i["spice_level"]),
            }
            for i in item_rows
        ],
        "timeline": [
            {
                "fromStatus": e["from_status"],
                "toStatus": e["to_status"],
                "reason": e["reason"],
                "createdAt": e["created_at"].isoformat(),
            }
            for e in event_rows
        ],
    }


def cancel_order(
    engine: Engine,
    user_id: str,
    order_id: str,
    reason: str | None,
    sim_stage_ms: tuple[int, int, int, int],
) -> dict[str, Any]:
    order_id = _validate_order_uuid(order_id)
    with engine.begin() as conn:
        upd = conn.execute(
            text(
                """
                UPDATE orders
                SET status = 'CANCELLED',
                    next_transition_at = NULL,
                    cancelled_at = now(),
                    updated_at = now()
                WHERE id = CAST(:oid AS uuid)
                  AND user_id = CAST(:uid AS uuid)
                  AND status IN ('PLACED', 'ACCEPTED')
                RETURNING status
                """
            ),
            {"oid": order_id, "uid": user_id},
        ).mappings().first()

        if upd is None:
            existing = conn.execute(
                text(
                    "SELECT status FROM orders WHERE id = CAST(:oid AS uuid) AND user_id = CAST(:uid AS uuid)"
                ),
                {"oid": order_id, "uid": user_id},
            ).scalar_one_or_none()
            if existing is None:
                raise AppError(404, "NOT_FOUND", "Order not found.")
            raise AppError(
                409,
                "INVALID_ORDER_TRANSITION",
                f'Order in state "{existing}" can no longer be cancelled.',
            )

        prev_status = conn.execute(
            text(
                """
                SELECT to_status FROM order_status_events
                WHERE order_id = CAST(:oid AS uuid)
                ORDER BY created_at DESC, id DESC LIMIT 1
                """
            ),
            {"oid": order_id},
        ).scalar_one_or_none()

        conn.execute(
            text(
                """
                INSERT INTO order_status_events (order_id, from_status, to_status, reason)
                VALUES (CAST(:oid AS uuid), :from_status, 'CANCELLED', :reason)
                """
            ),
            {
                "oid": order_id,
                "from_status": prev_status,
                "reason": reason or "user_cancelled",
            },
        )

    return get_order_by_id(engine, user_id, order_id, sim_stage_ms)

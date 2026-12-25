from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import Engine, text
from sqlalchemy.engine import Connection

from app.core.config import DeliveryConfig
from app.core.errors import AppError
from app.core.security import AuthenticatedUser
from app.schemas.common import CartItemMutationRequest
from app.services.availability_service import is_restaurant_open_now
from app.services.budget_service import evaluate_cart_budget
from app.services.delivery import calculate_eta_mins, calculate_price_breakdown
from app.services.safety_service import evaluate_dish_safety


def _ensure_cart_locked(conn: Connection, user_id: str) -> dict[str, Any]:
    conn.execute(
        text("INSERT INTO carts (user_id) VALUES (CAST(:uid AS uuid)) ON CONFLICT (user_id) DO NOTHING"),
        {"uid": user_id},
    )
    row = conn.execute(
        text(
            "SELECT id::text AS id, restaurant_id, version FROM carts WHERE user_id = CAST(:uid AS uuid) FOR UPDATE"
        ),
        {"uid": user_id},
    ).mappings().one()
    return dict(row)


def build_cart_view(
    engine: Engine,
    user: AuthenticatedUser,
    *,
    delivery_config: DeliveryConfig,
    high_value_threshold: float,
    tz_name: str = "Asia/Kolkata",
    block_empty_allergens: bool = True,
    now: datetime | None = None,
) -> dict[str, Any]:
    with engine.begin() as conn:
        cart = conn.execute(
            text("SELECT id::text AS id, restaurant_id, version FROM carts WHERE user_id = CAST(:uid AS uuid)"),
            {"uid": user.user_id},
        ).mappings().first()
        if cart is None:
            conn.execute(
                text("INSERT INTO carts (user_id) VALUES (CAST(:uid AS uuid)) ON CONFLICT (user_id) DO NOTHING"),
                {"uid": user.user_id},
            )
            cart = conn.execute(
                text("SELECT id::text AS id, restaurant_id, version FROM carts WHERE user_id = CAST(:uid AS uuid)"),
                {"uid": user.user_id},
            ).mappings().one()

        item_rows = conn.execute(
            text(
                """
                SELECT
                  ci.dish_id, ci.quantity, ci.special_instructions,
                  d.name, d.veg_type, d.jain_friendly, d.spice_level,
                  d.allergens, d.price, d.prep_minutes, d.restaurant_id
                FROM cart_items ci
                JOIN dishes d ON d.id = ci.dish_id
                WHERE ci.cart_id = CAST(:cid AS uuid)
                ORDER BY d.name ASC, ci.dish_id ASC
                """
            ),
            {"cid": cart["id"]},
        ).mappings().all()

        items: list[dict[str, Any]] = [
            {
                "dishId": r["dish_id"],
                "name": r["name"],
                "vegType": r["veg_type"],
                "jainFriendly": bool(r["jain_friendly"]),
                "spiceLevel": int(r["spice_level"]),
                "allergens": list(r["allergens"] or []),
                "unitPrice": int(r["price"]),
                "quantity": int(r["quantity"]),
                "lineTotal": int(r["price"]) * int(r["quantity"]),
                "prepMinutes": int(r["prep_minutes"]),
                "specialInstructions": r["special_instructions"],
            }
            for r in item_rows
        ]

        raw_subtotal = sum(i["lineTotal"] for i in items)
        breakdown = calculate_price_breakdown(raw_subtotal, delivery_config)
        budget_status = evaluate_cart_budget(
            total_amount=breakdown["totalAmount"],
            profile_budget=user.budget,
            high_value_threshold=high_value_threshold,
        )
        warnings: list[str] = []

        restaurant_view: dict[str, Any] | None = None
        if cart["restaurant_id"] and items:
            rest = conn.execute(
                text(
                    "SELECT id, name, city, cuisine, lat, lng, open_hours, is_open FROM restaurants WHERE id = :rid"
                ),
                {"rid": cart["restaurant_id"]},
            ).mappings().first()
            if rest is not None:
                avail = is_restaurant_open_now(
                    is_open=bool(rest["is_open"]),
                    open_hours=rest["open_hours"],
                    now=now,
                    tz_name=tz_name,
                )
                if not avail.open:
                    warnings.append(avail.message or "Restaurant is currently closed.")
                max_prep = max(i["prepMinutes"] for i in items)
                eta = calculate_eta_mins(
                    prep_minutes=max_prep,
                    rest_lat=float(rest["lat"]),
                    rest_lng=float(rest["lng"]),
                    user_lat=user.lat,
                    user_lng=user.lng,
                    config=delivery_config,
                )
                restaurant_view = {
                    "id": rest["id"],
                    "name": rest["name"],
                    "city": rest["city"],
                    "cuisine": rest["cuisine"],
                    "openHours": rest["open_hours"],
                    "isOpen": avail.open,
                    "etaMins": int(eta["etaMins"]),
                }

        for item in items:
            safety = evaluate_dish_safety(
                dish_name=item["name"],
                veg_type=item["vegType"],
                jain_friendly=item["jainFriendly"],
                dish_allergens=item["allergens"],
                user_diet=user.diet,
                user_allergens=user.allergens,
                block_empty_allergens_for_allergic_users=block_empty_allergens,
            )
            if not safety.safe and safety.reason:
                warnings.append(safety.reason)

        if budget_status["exceedsBudget"]:
            warnings.append(
                f"Cart total ₹{breakdown['totalAmount']} exceeds your profile budget "
                f"₹{budget_status['applicableBudget']} by ₹{budget_status['overageAmount']}."
            )
        if budget_status["requiresHighValueAck"]:
            warnings.append(
                f"Cart total ₹{breakdown['totalAmount']} exceeds ₹{high_value_threshold} "
                "and will require extra confirmation at checkout."
            )

    return {
        "cartId": cart["id"],
        "version": int(cart["version"]),
        "restaurant": restaurant_view,
        "items": items,
        "subtotal": breakdown["subtotal"],
        "deliveryFee": breakdown["deliveryFee"],
        "taxes": breakdown["taxes"],
        "totalAmount": breakdown["totalAmount"],
        "budgetStatus": budget_status,
        "warnings": warnings,
    }


def mutate_cart_item(
    engine: Engine,
    user: AuthenticatedUser,
    payload: CartItemMutationRequest,
    *,
    delivery_config: DeliveryConfig,
    high_value_threshold: float,
    tz_name: str = "Asia/Kolkata",
    block_empty_allergens: bool = True,
    now: datetime | None = None,
) -> dict[str, Any]:
    if payload.mode == "add" and payload.quantity == 0:
        raise AppError(400, "VALIDATION_ERROR", 'Quantity 0 is invalid when mode is "add".')

    with engine.begin() as conn:
        cart = _ensure_cart_locked(conn, user.user_id)

        dish = conn.execute(
            text(
                """
                SELECT
                  d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly,
                  d.allergens, d.price, r.is_open, r.open_hours, r.name AS restaurant_name
                FROM dishes d
                JOIN restaurants r ON r.id = d.restaurant_id
                WHERE d.id = :did
                """
            ),
            {"did": payload.dishId},
        ).mappings().first()

        if dish is None:
            raise AppError(404, "NOT_FOUND", f'Dish "{payload.dishId}" not found.')

        existing = conn.execute(
            text(
                "SELECT quantity FROM cart_items WHERE cart_id = CAST(:cid AS uuid) AND dish_id = :did"
            ),
            {"cid": cart["id"], "did": dish["id"]},
        ).scalar_one_or_none()
        existing_qty = int(existing or 0)

        # mode="set" with quantity=0 removes the item (idempotent no-op if absent).
        if payload.mode == "set" and payload.quantity == 0:
            if existing_qty > 0:
                conn.execute(
                    text(
                        "DELETE FROM cart_items WHERE cart_id = CAST(:cid AS uuid) AND dish_id = :did"
                    ),
                    {"cid": cart["id"], "did": dish["id"]},
                )
                remaining = conn.execute(
                    text("SELECT COUNT(*) FROM cart_items WHERE cart_id = CAST(:cid AS uuid)"),
                    {"cid": cart["id"]},
                ).scalar_one()
                next_rest = None if int(remaining) == 0 else cart["restaurant_id"]
                conn.execute(
                    text(
                        """
                        UPDATE carts
                        SET restaurant_id = :rid, version = version + 1, updated_at = now()
                        WHERE id = CAST(:cid AS uuid)
                        """
                    ),
                    {"cid": cart["id"], "rid": next_rest},
                )
            return_view = True
        else:
            return_view = False
            avail = is_restaurant_open_now(
                is_open=bool(dish["is_open"]),
                open_hours=dish["open_hours"],
                now=now,
                tz_name=tz_name,
            )
            if not avail.open:
                raise AppError(
                    409,
                    "RESTAURANT_CLOSED",
                    avail.message or f'Restaurant "{dish["restaurant_name"]}" is closed.',
                )

            safety = evaluate_dish_safety(
                dish_name=dish["name"],
                veg_type=dish["veg_type"],
                jain_friendly=bool(dish["jain_friendly"]),
                dish_allergens=list(dish["allergens"] or []),
                user_diet=user.diet,
                user_allergens=user.allergens,
                block_empty_allergens_for_allergic_users=block_empty_allergens,
            )
            if not safety.safe:
                raise AppError(
                    422, safety.code or "SAFETY_CONFLICT", safety.reason or "Dish is unsafe."
                )

            switching = cart["restaurant_id"] is not None and cart["restaurant_id"] != dish["restaurant_id"]
            if switching and not payload.replaceCart:
                raise AppError(
                    409,
                    "CROSS_RESTAURANT_CONFLICT",
                    f'Your cart contains items from another restaurant. Pass replaceCart: true to switch to "{dish["restaurant_name"]}".',
                    {
                        "currentRestaurantId": cart["restaurant_id"],
                        "requestedRestaurantId": dish["restaurant_id"],
                    },
                )

            eff_existing = 0 if switching else existing_qty
            next_qty = eff_existing + payload.quantity if payload.mode == "add" else payload.quantity
            if next_qty > 20:
                raise AppError(
                    400,
                    "QUANTITY_LIMIT_EXCEEDED",
                    f"Quantity cannot exceed 20 per dish (requested resulting quantity: {next_qty}).",
                )

            other_sub = 0.0
            if not switching:
                other_sub = float(
                    conn.execute(
                        text(
                            """
                            SELECT COALESCE(SUM(ci.quantity * d.price), 0)
                            FROM cart_items ci
                            JOIN dishes d ON d.id = ci.dish_id
                            WHERE ci.cart_id = CAST(:cid AS uuid) AND ci.dish_id <> :did
                            """
                        ),
                        {"cid": cart["id"], "did": dish["id"]},
                    ).scalar_one()
                )

            prospective = calculate_price_breakdown(
                other_sub + next_qty * int(dish["price"]), delivery_config
            )
            prospective_budget = evaluate_cart_budget(
                total_amount=prospective["totalAmount"],
                profile_budget=user.budget,
                high_value_threshold=high_value_threshold,
            )
            # allowBudgetOverride applies to THIS cart write only (never carries to place_order!).
            if prospective_budget["exceedsBudget"] and not payload.allowBudgetOverride:
                raise AppError(
                    422,
                    "BUDGET_EXCEEDED",
                    f"Adding this item brings the cart total to ₹{prospective['totalAmount']}, "
                    f"exceeding your profile budget ₹{user.budget} by ₹{prospective_budget['overageAmount']}.",
                    {
                        "totalAmount": prospective["totalAmount"],
                        "applicableBudget": user.budget,
                        "overageAmount": prospective_budget["overageAmount"],
                    },
                )

            if switching:
                conn.execute(
                    text("DELETE FROM cart_items WHERE cart_id = CAST(:cid AS uuid)"),
                    {"cid": cart["id"]},
                )

            conn.execute(
                text(
                    """
                    INSERT INTO cart_items (cart_id, dish_id, quantity, special_instructions)
                    VALUES (CAST(:cid AS uuid), :did, :qty, :note)
                    ON CONFLICT (cart_id, dish_id) DO UPDATE SET
                      quantity = EXCLUDED.quantity,
                      special_instructions = COALESCE(EXCLUDED.special_instructions, cart_items.special_instructions)
                    """
                ),
                {
                    "cid": cart["id"],
                    "did": dish["id"],
                    "qty": next_qty,
                    "note": payload.specialInstructions,
                },
            )
            conn.execute(
                text(
                    """
                    UPDATE carts
                    SET restaurant_id = :rid, version = version + 1, updated_at = now()
                    WHERE id = CAST(:cid AS uuid)
                    """
                ),
                {"cid": cart["id"], "rid": dish["restaurant_id"]},
            )

    _ = return_view
    return build_cart_view(
        engine,
        user,
        delivery_config=delivery_config,
        high_value_threshold=high_value_threshold,
        tz_name=tz_name,
        block_empty_allergens=block_empty_allergens,
        now=now,
    )


def clear_cart(
    engine: Engine,
    user: AuthenticatedUser,
    *,
    delivery_config: DeliveryConfig,
    high_value_threshold: float,
    tz_name: str = "Asia/Kolkata",
    block_empty_allergens: bool = True,
    now: datetime | None = None,
) -> dict[str, Any]:
    with engine.begin() as conn:
        cart = _ensure_cart_locked(conn, user.user_id)
        del_res = conn.execute(
            text("DELETE FROM cart_items WHERE cart_id = CAST(:cid AS uuid)"),
            {"cid": cart["id"]},
        )
        if (del_res.rowcount or 0) > 0 or cart["restaurant_id"] is not None:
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

    return build_cart_view(
        engine,
        user,
        delivery_config=delivery_config,
        high_value_threshold=high_value_threshold,
        tz_name=tz_name,
        block_empty_allergens=block_empty_allergens,
        now=now,
    )

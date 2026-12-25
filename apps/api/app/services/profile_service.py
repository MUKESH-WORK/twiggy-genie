from __future__ import annotations

from typing import Any

from sqlalchemy import Engine, text

from app.core.errors import AppError
from app.schemas.common import UpdateProfileRequest


def get_profile(engine: Engine, user_id: str) -> dict[str, Any]:
    with engine.connect() as conn:
        row = conn.execute(
            text(
                """
                SELECT
                  u.id::text AS id, u.email, u.full_name, u.is_eval_user,
                  p.city, p.delivery_address, p.lat, p.lng, p.diet,
                  p.allergens, p.default_budget, p.updated_at
                FROM users u
                JOIN user_profiles p ON p.user_id = u.id
                WHERE u.id = CAST(:user_id AS uuid)
                """
            ),
            {"user_id": user_id},
        ).mappings().first()

    if row is None:
        raise AppError(404, "NOT_FOUND", "User profile not found.")

    return {
        "user": {
            "id": row["id"],
            "email": row["email"],
            "fullName": row["full_name"],
            "isEvalUser": bool(row["is_eval_user"]),
        },
        "profile": {
            "city": row["city"],
            "deliveryAddress": row["delivery_address"],
            "lat": float(row["lat"]) if row["lat"] is not None else None,
            "lng": float(row["lng"]) if row["lng"] is not None else None,
            "diet": row["diet"],
            "allergens": list(row["allergens"] or []),
            "budget": float(row["default_budget"]),
            "updatedAt": row["updated_at"].isoformat(),
        },
    }


def update_profile(
    engine: Engine, user_id: str, patch: UpdateProfileRequest
) -> dict[str, Any]:
    fields = patch.model_fields_set
    with engine.begin() as conn:
        current = conn.execute(
            text(
                """
                SELECT city, delivery_address, lat, lng, diet, allergens, default_budget
                FROM user_profiles
                WHERE user_id = CAST(:user_id AS uuid)
                FOR UPDATE
                """
            ),
            {"user_id": user_id},
        ).mappings().first()

        if current is None:
            raise AppError(404, "NOT_FOUND", "User profile not found.")

        next_city = patch.city if "city" in fields else current["city"]
        next_addr = (
            patch.deliveryAddress if "deliveryAddress" in fields else current["delivery_address"]
        )
        next_lat = patch.lat if "lat" in fields else current["lat"]
        next_lng = patch.lng if "lng" in fields else current["lng"]
        next_diet = patch.diet if "diet" in fields else current["diet"]
        next_allergens = patch.allergens if "allergens" in fields else list(current["allergens"] or [])
        next_budget = patch.budget if "budget" in fields else float(current["default_budget"])

        conn.execute(
            text(
                """
                UPDATE user_profiles
                SET city = :city,
                    delivery_address = :addr,
                    lat = :lat,
                    lng = :lng,
                    diet = :diet,
                    allergens = :allergens,
                    default_budget = :budget,
                    updated_at = now()
                WHERE user_id = CAST(:user_id AS uuid)
                """
            ),
            {
                "user_id": user_id,
                "city": next_city,
                "addr": next_addr,
                "lat": next_lat,
                "lng": next_lng,
                "diet": next_diet,
                "allergens": next_allergens,
                "budget": next_budget,
            },
        )

        invalidated = 0
        if fields.intersection({"city", "diet", "allergens", "budget"}):
            res = conn.execute(
                text(
                    """
                    UPDATE order_confirmations
                    SET invalidated_at = now()
                    WHERE user_id = CAST(:user_id AS uuid)
                      AND used_at IS NULL
                      AND invalidated_at IS NULL
                    """
                ),
                {"user_id": user_id},
            )
            invalidated = res.rowcount or 0

    updated = get_profile(engine, user_id)
    updated["invalidatedConfirmations"] = invalidated
    return updated

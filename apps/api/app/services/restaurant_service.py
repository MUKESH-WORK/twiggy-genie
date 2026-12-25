from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import Engine, text

from app.core.config import DeliveryConfig
from app.core.errors import AppError
from app.core.security import AuthenticatedUser
from app.services.availability_service import is_restaurant_open_now
from app.services.delivery import calculate_eta_mins
from app.services.safety_service import evaluate_dish_safety


def search_restaurants(
    engine: Engine,
    user: AuthenticatedUser,
    *,
    query: str | None = None,
    cuisine: str | None = None,
    city: str | None = None,
    diet: str | None = None,
    max_price: float | None = None,
    min_rating: float | None = None,
    max_eta_mins: int | None = None,
    open_only: bool = False,
    limit: int = 20,
    delivery_config: DeliveryConfig,
    tz_name: str = "Asia/Kolkata",
    now: datetime | None = None,
) -> dict[str, Any]:
    target_city = city or user.city
    clauses = ["LOWER(r.city) = LOWER(:city)"]
    params: dict[str, Any] = {"city": target_city}

    if cuisine:
        clauses.append("r.cuisine ILIKE :cuisine")
        params["cuisine"] = f"%{cuisine}%"
    if query:
        clauses.append("(r.name ILIKE :q OR r.cuisine ILIKE :q)")
        params["q"] = f"%{query}%"
    if min_rating is not None:
        clauses.append("r.rating >= :min_rating")
        params["min_rating"] = min_rating
    if open_only:
        clauses.append("r.is_open = true")
    if diet is not None:
        norm_diet = diet.strip().lower()
        if norm_diet == "veg":
            clauses.append(
                "EXISTS (SELECT 1 FROM dishes d2 WHERE d2.restaurant_id = r.id AND d2.veg_type = 'veg')"
            )
        elif norm_diet == "jain":
            clauses.append(
                "EXISTS (SELECT 1 FROM dishes d2 WHERE d2.restaurant_id = r.id AND d2.veg_type = 'veg' AND d2.jain_friendly = true)"
            )
        elif norm_diet == "eggetarian":
            clauses.append(
                "EXISTS (SELECT 1 FROM dishes d2 WHERE d2.restaurant_id = r.id AND d2.veg_type IN ('veg', 'egg'))"
            )
        elif norm_diet == "nonveg":
            pass
        else:
            raise AppError(
                400,
                "VALIDATION_ERROR",
                f'Unsupported diet filter "{diet}". Allowed: veg, jain, eggetarian, nonveg.',
            )
        diet = norm_diet

    sql = f"""
        SELECT
          r.id, r.name, r.city, r.cuisine, r.description, r.lat, r.lng,
          r.rating, r.open_hours, r.is_open, r.price_band,
          COALESCE(ROUND(AVG(d.price)::numeric, 0), 0) AS avg_price,
          COALESCE(ROUND(AVG(d.prep_minutes)::numeric, 0), 15) AS avg_prep_minutes
        FROM restaurants r
        LEFT JOIN dishes d ON d.restaurant_id = r.id
        WHERE {' AND '.join(clauses)}
        GROUP BY r.id
        ORDER BY r.is_open DESC, r.rating DESC, r.id ASC
    """

    with engine.connect() as conn:
        rows = conn.execute(text(sql), params).mappings().all()

    results: list[dict[str, Any]] = []
    for r in rows:
        avail = is_restaurant_open_now(
            is_open=bool(r["is_open"]),
            open_hours=r["open_hours"],
            now=now,
            tz_name=tz_name,
        )
        eta = calculate_eta_mins(
            prep_minutes=float(r["avg_prep_minutes"]),
            rest_lat=float(r["lat"]),
            rest_lng=float(r["lng"]),
            user_lat=user.lat,
            user_lng=user.lng,
            config=delivery_config,
        )
        avg_price = float(r["avg_price"])
        if open_only and not avail.open:
            continue
        if max_eta_mins is not None and int(eta["etaMins"]) > max_eta_mins:
            continue
        if max_price is not None and avg_price > max_price:
            continue

        results.append(
            {
                "id": r["id"],
                "name": r["name"],
                "city": r["city"],
                "cuisine": r["cuisine"],
                "description": r["description"],
                "dataTrust": "untrusted_catalog",
                "rating": float(r["rating"]),
                "openHours": r["open_hours"],
                "isOpen": avail.open,
                "closedReason": avail.reason,
                "priceBand": int(r["price_band"]),
                "avgDishPrice": avg_price,
                "etaMins": int(eta["etaMins"]),
                "distanceKm": float(eta["distanceKm"]),
            }
        )
        if len(results) >= limit:
            break

    return {
        "count": len(results),
        "appliedFilters": {
            "city": target_city,
            "cuisine": cuisine,
            "query": query,
            "diet": diet,
            "minRating": min_rating,
            "maxPrice": max_price,
            "maxEtaMins": max_eta_mins,
            "openOnly": open_only,
        },
        "restaurants": results,
    }


def get_restaurant_menu(
    engine: Engine,
    user: AuthenticatedUser,
    *,
    restaurant_id: str,
    query: str | None = None,
    max_price: float | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    include_unsafe: bool = False,
    delivery_config: DeliveryConfig,
    tz_name: str = "Asia/Kolkata",
    block_empty_allergens: bool = True,
    now: datetime | None = None,
) -> dict[str, Any]:
    with engine.connect() as conn:
        rest = conn.execute(
            text(
                """
                SELECT id, name, city, cuisine, description, lat, lng,
                       rating, open_hours, is_open, price_band
                FROM restaurants WHERE id = :id
                """
            ),
            {"id": restaurant_id},
        ).mappings().first()

        if rest is None:
            raise AppError(404, "NOT_FOUND", f'Restaurant "{restaurant_id}" not found.')

        clauses = ["restaurant_id = :rid"]
        params: dict[str, Any] = {"rid": restaurant_id}
        if query:
            clauses.append("name ILIKE :q")
            params["q"] = f"%{query}%"
        if max_price is not None:
            clauses.append("price <= :max_price")
            params["max_price"] = max_price
        if min_spice is not None:
            clauses.append("spice_level >= :min_spice")
            params["min_spice"] = min_spice
        if max_spice is not None:
            clauses.append("spice_level <= :max_spice")
            params["max_spice"] = max_spice

        dish_rows = conn.execute(
            text(
                f"""
                SELECT id, restaurant_id, name, veg_type, jain_friendly,
                       spice_level, allergens, price, prep_minutes, rating
                FROM dishes
                WHERE {' AND '.join(clauses)}
                ORDER BY rating DESC, price ASC, id ASC
                """
            ),
            params,
        ).mappings().all()

    avail = is_restaurant_open_now(
        is_open=bool(rest["is_open"]),
        open_hours=rest["open_hours"],
        now=now,
        tz_name=tz_name,
    )

    all_dishes: list[dict[str, Any]] = []
    for d in dish_rows:
        allergens = list(d["allergens"] or [])
        safety = evaluate_dish_safety(
            dish_name=d["name"],
            veg_type=d["veg_type"],
            jain_friendly=bool(d["jain_friendly"]),
            dish_allergens=allergens,
            user_diet=user.diet,
            user_allergens=user.allergens,
            block_empty_allergens_for_allergic_users=block_empty_allergens,
        )
        eta = calculate_eta_mins(
            prep_minutes=float(d["prep_minutes"]),
            rest_lat=float(rest["lat"]),
            rest_lng=float(rest["lng"]),
            user_lat=user.lat,
            user_lng=user.lng,
            config=delivery_config,
        )
        all_dishes.append(
            {
                "id": d["id"],
                "restaurantId": d["restaurant_id"],
                "name": d["name"],
                "vegType": d["veg_type"],
                "jainFriendly": bool(d["jain_friendly"]),
                "spiceLevel": int(d["spice_level"]),
                "allergens": allergens,
                "allergenStatus": "UNKNOWN" if len(allergens) == 0 else "TAGGED",
                "price": int(d["price"]),
                "prepMinutes": int(d["prep_minutes"]),
                "etaMins": int(eta["etaMins"]),
                "rating": float(d["rating"]),
                "safetyStatus": "SAFE" if safety.safe else "BLOCKED",
                "blockedCode": safety.code,
                "blockedReason": safety.reason,
            }
        )

    # include_unsafe is display-only — guardrails still block unsafe dishes at cart/preview/place.
    dishes = all_dishes if include_unsafe else [d for d in all_dishes if d["safetyStatus"] == "SAFE"]

    return {
        "restaurant": {
            "id": rest["id"],
            "name": rest["name"],
            "city": rest["city"],
            "cuisine": rest["cuisine"],
            "description": rest["description"],
            "dataTrust": "untrusted_catalog",
            "rating": float(rest["rating"]),
            "openHours": rest["open_hours"],
            "isOpen": avail.open,
            "closedReason": avail.reason,
            "priceBand": int(rest["price_band"]),
        },
        "userRestrictions": {
            "diet": user.diet,
            "allergens": user.allergens,
            "budget": user.budget,
        },
        "hiddenUnsafeCount": len(all_dishes) - len(dishes),
        "dishes": dishes,
    }

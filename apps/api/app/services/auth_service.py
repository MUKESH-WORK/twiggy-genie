from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from app.core.errors import AppError
from app.core.security import (
    generate_opaque_token,
    hash_password,
    hash_token,
    normalize_resource_url,
    verify_password,
)
from app.schemas.common import EvalTokenRequest, LoginRequest, RegisterRequest


def issue_eval_token(
    engine: Engine,
    profile: EvalTokenRequest,
    *,
    resource_url: str,
    ttl_hours: int,
) -> dict[str, str]:
    email = f"eval_{uuid.uuid4()}@twiggy.local"
    raw_token = generate_opaque_token("twg")
    token_hash = hash_token(raw_token)
    norm_resource = normalize_resource_url(resource_url)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=ttl_hours)

    with engine.begin() as conn:
        user_id = conn.execute(
            text(
                """
                INSERT INTO users (email, password_hash, full_name, is_eval_user)
                VALUES (:email, '!eval-no-login!', 'Evaluation User', true)
                RETURNING id::text
                """
            ),
            {"email": email},
        ).scalar_one()

        conn.execute(
            text(
                """
                INSERT INTO user_profiles (user_id, city, diet, allergens, default_budget)
                VALUES (CAST(:user_id AS uuid), :city, :diet, :allergens, :budget)
                """
            ),
            {
                "user_id": user_id,
                "city": profile.city,
                "diet": profile.diet,
                "allergens": profile.allergens,
                "budget": profile.budget,
            },
        )

        conn.execute(
            text(
                """
                INSERT INTO auth_tokens (user_id, token_hash, resource, scopes, label, expires_at)
                VALUES (
                  CAST(:user_id AS uuid), :token_hash, :resource,
                  ARRAY['mcp:tools']::TEXT[], 'eval_token', :expires_at
                )
                """
            ),
            {
                "user_id": user_id,
                "token_hash": token_hash,
                "resource": norm_resource,
                "expires_at": expires_at,
            },
        )

    return {"token": raw_token}


def register_user(
    engine: Engine,
    payload: RegisterRequest,
    *,
    resource_url: str,
    ttl_hours: int,
) -> dict[str, Any]:
    pw_hash = hash_password(payload.password)
    raw_token = generate_opaque_token("twg")
    token_hash = hash_token(raw_token)
    norm_resource = normalize_resource_url(resource_url)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=ttl_hours)

    try:
        with engine.begin() as conn:
            user_row = conn.execute(
                text(
                    """
                    INSERT INTO users (email, password_hash, full_name, is_eval_user)
                    VALUES (:email, :pw_hash, :full_name, false)
                    RETURNING id::text AS id, email, full_name, is_eval_user
                    """
                ),
                {
                    "email": payload.email,
                    "pw_hash": pw_hash,
                    "full_name": payload.fullName,
                },
            ).mappings().one()

            conn.execute(
                text(
                    """
                    INSERT INTO user_profiles (
                      user_id, city, delivery_address, lat, lng, diet, allergens, default_budget
                    ) VALUES (
                      CAST(:user_id AS uuid), :city, :addr, :lat, :lng, :diet, :allergens, :budget
                    )
                    """
                ),
                {
                    "user_id": user_row["id"],
                    "city": payload.city,
                    "addr": payload.deliveryAddress,
                    "lat": payload.lat,
                    "lng": payload.lng,
                    "diet": payload.diet,
                    "allergens": payload.allergens,
                    "budget": payload.budget,
                },
            )

            conn.execute(
                text(
                    """
                    INSERT INTO carts (user_id)
                    VALUES (CAST(:user_id AS uuid))
                    ON CONFLICT (user_id) DO NOTHING
                    """
                ),
                {"user_id": user_row["id"]},
            )

            conn.execute(
                text(
                    """
                    INSERT INTO auth_tokens (user_id, token_hash, resource, scopes, label, expires_at)
                    VALUES (
                      CAST(:user_id AS uuid), :token_hash, :resource,
                      ARRAY['mcp:tools']::TEXT[], 'web_session', :expires_at
                    )
                    """
                ),
                {
                    "user_id": user_row["id"],
                    "token_hash": token_hash,
                    "resource": norm_resource,
                    "expires_at": expires_at,
                },
            )
    except IntegrityError as exc:
        raise AppError(409, "EMAIL_EXISTS", "An account with this email already exists.") from exc

    return {
        "token": raw_token,
        "user": {
            "id": user_row["id"],
            "email": user_row["email"],
            "fullName": user_row["full_name"],
            "isEvalUser": bool(user_row["is_eval_user"]),
        },
        "profile": {
            "city": payload.city,
            "deliveryAddress": payload.deliveryAddress,
            "lat": payload.lat,
            "lng": payload.lng,
            "diet": payload.diet,
            "allergens": payload.allergens,
            "budget": payload.budget,
        },
    }


def login_user(
    engine: Engine,
    payload: LoginRequest,
    *,
    resource_url: str,
    ttl_hours: int,
) -> dict[str, Any]:
    with engine.begin() as conn:
        row = conn.execute(
            text(
                """
                SELECT
                  u.id::text AS id, u.email, u.full_name, u.password_hash, u.is_eval_user,
                  p.city, p.delivery_address, p.lat, p.lng, p.diet, p.allergens, p.default_budget
                FROM users u
                JOIN user_profiles p ON p.user_id = u.id
                WHERE u.email = :email AND u.is_eval_user = false
                LIMIT 1
                """
            ),
            {"email": payload.email},
        ).mappings().first()

        if row is None or not verify_password(payload.password, row["password_hash"]):
            raise AppError(401, "UNAUTHENTICATED", "Invalid email or password.")

        raw_token = generate_opaque_token("twg")
        token_hash = hash_token(raw_token)
        norm_resource = normalize_resource_url(resource_url)
        expires_at = datetime.now(timezone.utc) + timedelta(hours=ttl_hours)

        conn.execute(
            text(
                """
                INSERT INTO auth_tokens (user_id, token_hash, resource, scopes, label, expires_at)
                VALUES (
                  CAST(:user_id AS uuid), :token_hash, :resource,
                  ARRAY['mcp:tools']::TEXT[], 'web_session', :expires_at
                )
                """
            ),
            {
                "user_id": row["id"],
                "token_hash": token_hash,
                "resource": norm_resource,
                "expires_at": expires_at,
            },
        )

    return {
        "token": raw_token,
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
        },
    }


def logout_token(engine: Engine, raw_token: str) -> None:
    token_hash = hash_token(raw_token)
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                UPDATE auth_tokens
                SET revoked_at = now()
                WHERE token_hash = :token_hash AND revoked_at IS NULL
                """
            ),
            {"token_hash": token_hash},
        )

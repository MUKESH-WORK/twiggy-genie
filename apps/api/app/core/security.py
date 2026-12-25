from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import urlsplit, urlunsplit

import bcrypt
from sqlalchemy import text
from sqlalchemy.engine import Connection


@dataclass(frozen=True)
class AuthenticatedUser:
    user_id: str
    is_eval_user: bool
    city: str
    delivery_address: str | None
    lat: float | None
    lng: float | None
    diet: str
    allergens: list[str]
    budget: float
    resource: str
    scopes: list[str]
    expires_at_epoch_sec: int


class TokenAuthError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def hash_password(plain_password: str) -> str:
    return bcrypt.hashpw(plain_password.encode("utf-8"), bcrypt.gensalt(rounds=10)).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def generate_opaque_token(prefix: str = "twg") -> str:
    return f"{prefix}_{secrets.token_hex(24)}"


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def normalize_resource_url(resource: str) -> str:
    parts = urlsplit(resource.strip())
    normalized = urlunsplit((parts.scheme, parts.netloc, parts.path.rstrip("/"), parts.query, ""))
    return normalized


def verify_bearer_token(
    conn: Connection,
    raw_token: str,
    expected_resource: str,
) -> AuthenticatedUser:
    if not raw_token or len(raw_token) < 16 or len(raw_token) > 256:
        raise TokenAuthError("INVALID_TOKEN", "Invalid or unknown Bearer token")

    candidate_hash = hash_token(raw_token)
    row = conn.execute(
        text(
            """
            SELECT
              t.user_id::text AS user_id,
              u.is_eval_user,
              t.token_hash,
              t.resource,
              t.scopes,
              t.expires_at,
              t.revoked_at,
              p.city,
              p.delivery_address,
              p.lat,
              p.lng,
              p.diet,
              p.allergens,
              p.default_budget
            FROM auth_tokens t
            JOIN users u ON u.id = t.user_id
            JOIN user_profiles p ON p.user_id = t.user_id
            WHERE t.token_hash = :token_hash
            LIMIT 1
            """
        ),
        {"token_hash": candidate_hash},
    ).mappings().first()

    if row is None:
        raise TokenAuthError("INVALID_TOKEN", "Invalid or unknown Bearer token")

    if not hmac.compare_digest(row["token_hash"], candidate_hash):
        raise TokenAuthError("INVALID_TOKEN", "Invalid or unknown Bearer token")

    if row["revoked_at"] is not None:
        raise TokenAuthError("TOKEN_REVOKED", "Bearer token has been revoked")

    expires_at: datetime = row["expires_at"]
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    expires_at_epoch = int(expires_at.timestamp())
    now_epoch = int(datetime.now(timezone.utc).timestamp())
    if expires_at_epoch <= now_epoch:
        raise TokenAuthError("TOKEN_EXPIRED", "Bearer token has expired")

    if normalize_resource_url(row["resource"]) != normalize_resource_url(expected_resource):
        raise TokenAuthError("WRONG_RESOURCE", "Bearer token is not valid for this resource")

    return AuthenticatedUser(
        user_id=row["user_id"],
        is_eval_user=bool(row["is_eval_user"]),
        city=row["city"],
        delivery_address=row["delivery_address"],
        lat=float(row["lat"]) if row["lat"] is not None else None,
        lng=float(row["lng"]) if row["lng"] is not None else None,
        diet=row["diet"],
        allergens=list(row["allergens"] or []),
        budget=float(row["default_budget"]),
        resource=row["resource"],
        scopes=list(row["scopes"] or []),
        expires_at_epoch_sec=expires_at_epoch,
    )

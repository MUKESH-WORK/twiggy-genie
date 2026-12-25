from __future__ import annotations

import threading
import time

from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import extract_bearer_token, require_auth
from app.core.errors import AppError
from app.core.security import AuthenticatedUser
from app.schemas.common import EvalTokenRequest, LoginRequest, RegisterRequest
from app.services.auth_service import issue_eval_token, login_user, logout_token, register_user

router = APIRouter()

_rl_lock = threading.Lock()
_rl_buckets: dict[str, tuple[int, float]] = {}


def _check_eval_rate_limit(client_ip: str, max_per_min: int) -> None:
    now = time.monotonic()
    with _rl_lock:
        count, reset_at = _rl_buckets.get(client_ip, (0, 0.0))
        if reset_at <= now:
            _rl_buckets[client_ip] = (1, now + 60.0)
            if len(_rl_buckets) > 10_000:
                stale = [k for k, (_, exp) in _rl_buckets.items() if exp <= now]
                for k in stale:
                    del _rl_buckets[k]
            return
        if count >= max_per_min:
            raise AppError(
                429,
                "RATE_LIMITED",
                "Too many evaluation token requests. Please retry shortly.",
            )
        _rl_buckets[client_ip] = (count + 1, reset_at)


@router.post("/api/eval/token")
def create_eval_token(payload: EvalTokenRequest, request: Request) -> dict[str, str]:
    settings = request.app.state.settings
    ip = request.client.host if request.client else "unknown"
    _check_eval_rate_limit(ip, settings.eval_rate_limit_per_min)
    return issue_eval_token(
        request.app.state.engine,
        payload,
        resource_url=request.app.state.expected_mcp_resource,
        ttl_hours=settings.eval_token_ttl_hours,
    )


@router.post("/api/auth/register", status_code=201)
def register(payload: RegisterRequest, request: Request) -> dict[str, object]:
    settings = request.app.state.settings
    return register_user(
        request.app.state.engine,
        payload,
        resource_url=request.app.state.expected_mcp_resource,
        ttl_hours=settings.web_token_ttl_hours,
    )


@router.post("/api/auth/login")
def login(payload: LoginRequest, request: Request) -> dict[str, object]:
    settings = request.app.state.settings
    return login_user(
        request.app.state.engine,
        payload,
        resource_url=request.app.state.expected_mcp_resource,
        ttl_hours=settings.web_token_ttl_hours,
    )


@router.post("/api/auth/logout", status_code=204)
def logout(
    request: Request,
    _user: AuthenticatedUser = Depends(require_auth),
) -> Response:
    raw = extract_bearer_token(request.headers.get("authorization"))
    if raw:
        logout_token(request.app.state.engine, raw)
    return Response(status_code=204)

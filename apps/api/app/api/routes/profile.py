from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.deps import require_auth
from app.core.security import AuthenticatedUser
from app.schemas.common import UpdateProfileRequest
from app.services.profile_service import get_profile, update_profile

router = APIRouter()


@router.get("/api/profile")
def read_profile(
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    return get_profile(request.app.state.engine, user.user_id)


@router.patch("/api/profile")
def patch_profile(
    payload: UpdateProfileRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    return update_profile(request.app.state.engine, user.user_id, payload)

"""REST & SSE routes for the Genie AI agent (Bearer header auth only)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.ai.agent_service import (
    ensure_session,
    get_session_messages,
    list_sessions,
    run_genie_chat_stream,
)
from app.ai.factory import build_llm_provider
from app.api.deps import extract_bearer_token, require_auth
from app.core.errors import AppError
from app.core.security import AuthenticatedUser

router = APIRouter(prefix="/api/agent", tags=["agent"])


class AgentChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    sessionId: str | None = Field(default=None, max_length=64)


@router.get("/sessions")
def get_agent_sessions(
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    sessions = list_sessions(request.app.state.engine, user.user_id)
    return {"sessions": sessions}


@router.get("/sessions/{session_id}/messages")
def get_agent_session_messages(
    session_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    messages = get_session_messages(request.app.state.engine, user.user_id, session_id)
    return {"sessionId": session_id, "messages": messages}


@router.post("/chat")
async def chat_with_genie(
    payload: AgentChatRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> StreamingResponse:
    raw_token = extract_bearer_token(request.headers.get("authorization"))
    if not raw_token:
        raise AppError(401, "UNAUTHENTICATED", "Missing Authorization Bearer header.")

    settings = request.app.state.settings
    llm_provider = getattr(request.app.state, "llm_provider", None) or build_llm_provider(settings)
    mcp_url = request.app.state.expected_mcp_resource
    # Validate session ownership upfront so 404/400 return cleanly before SSE starts.
    sid = ensure_session(request.app.state.engine, user.user_id, payload.sessionId, payload.message)

    stream = run_genie_chat_stream(
        engine=request.app.state.engine,
        user=user,
        bearer_token=raw_token,
        mcp_url=mcp_url,
        llm_provider=llm_provider,
        message=payload.message,
        session_id=sid,
        llm_price_in_per_1m=settings.llm_price_in_per_1m,
        llm_price_out_per_1m=settings.llm_price_out_per_1m,
    )
    return StreamingResponse(
        stream,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )

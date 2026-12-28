"""Multi-turn Genie AI agent orchestrator using ONLY the remote /mcp endpoint."""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import AsyncGenerator
from typing import Any

from sqlalchemy import Engine, text

from app.ai.mcp_bridge import McpToolBridge
from app.ai.prompt import (
    CONFIDENTIAL_REFUSAL_MESSAGE,
    build_genie_system_prompt,
    is_confidential_request,
    sanitize_assistant_output,
    wrap_untrusted_tool_output,
)
from app.ai.provider import LlmProvider
from app.core.errors import AppError
from app.core.security import AuthenticatedUser

logger = logging.getLogger("twiggy.ai.agent")


def _validate_uuid(value: str, label: str = "sessionId") -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as exc:
        raise AppError(400, "VALIDATION_ERROR", f"Invalid {label} format.") from exc


def list_sessions(engine: Engine, user_id: str, limit: int = 30) -> list[dict[str, Any]]:
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT id::text AS id, title, created_at, updated_at
                FROM conversation_sessions
                WHERE user_id = :user_id
                ORDER BY updated_at DESC
                LIMIT :limit
                """
            ),
            {"user_id": user_id, "limit": max(1, min(limit, 100))},
        ).mappings().all()
    return [
        {
            "id": r["id"],
            "title": r["title"],
            "createdAt": r["created_at"].isoformat(),
            "updatedAt": r["updated_at"].isoformat(),
        }
        for r in rows
    ]


def get_session_messages(engine: Engine, user_id: str, session_id: str) -> list[dict[str, Any]]:
    sid = _validate_uuid(session_id)
    with engine.connect() as conn:
        owner = conn.execute(
            text(
                "SELECT id::text FROM conversation_sessions WHERE id = :sid AND user_id = :uid LIMIT 1"
            ),
            {"sid": sid, "uid": user_id},
        ).first()
        if owner is None:
            raise AppError(404, "NOT_FOUND", "Conversation session not found.")

        rows = conn.execute(
            text(
                """
                SELECT id::text AS id, role, content, tool_calls, input_tokens, output_tokens, model, created_at
                FROM conversation_messages
                WHERE session_id = :sid AND user_id = :uid
                ORDER BY created_at ASC
                """
            ),
            {"sid": sid, "uid": user_id},
        ).mappings().all()

    return [
        {
            "id": r["id"],
            "role": r["role"],
            "content": r["content"],
            "toolCalls": list(r["tool_calls"] or []),
            "inputTokens": int(r["input_tokens"]),
            "outputTokens": int(r["output_tokens"]),
            "model": r["model"],
            "createdAt": r["created_at"].isoformat(),
        }
        for r in rows
    ]


def ensure_session(engine: Engine, user_id: str, session_id: str | None, first_message: str) -> str:
    if session_id:
        sid = _validate_uuid(session_id)
        with engine.connect() as conn:
            found = conn.execute(
                text(
                    "SELECT id::text FROM conversation_sessions WHERE id = :sid AND user_id = :uid LIMIT 1"
                ),
                {"sid": sid, "uid": user_id},
            ).first()
        if found is None:
            raise AppError(404, "NOT_FOUND", "Conversation session not found.")
        return sid

    title = (first_message.strip()[:56] + "...") if len(first_message.strip()) > 56 else first_message.strip()
    if not title:
        title = "New Genie Chat"

    with engine.begin() as conn:
        row = conn.execute(
            text(
                """
                INSERT INTO conversation_sessions (user_id, title)
                VALUES (:uid, :title)
                RETURNING id::text
                """
            ),
            {"uid": user_id, "title": title},
        ).first()
    assert row is not None
    return str(row[0])


def _append_message(
    engine: Engine,
    *,
    session_id: str,
    user_id: str,
    role: str,
    content: str,
    tool_calls: list[dict[str, Any]] | None = None,
    input_tokens: int = 0,
    output_tokens: int = 0,
    model: str | None = None,
) -> None:
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO conversation_messages
                  (session_id, user_id, role, content, tool_calls, input_tokens, output_tokens, model)
                VALUES
                  (:sid, :uid, :role, :content, CAST(:tool_calls AS jsonb), :in_tok, :out_tok, :model)
                """
            ),
            {
                "sid": session_id,
                "uid": user_id,
                "role": role,
                "content": content,
                "tool_calls": json.dumps(tool_calls or []),
                "in_tok": max(0, int(input_tokens)),
                "out_tok": max(0, int(output_tokens)),
                "model": model,
            },
        )
        conn.execute(
            text("UPDATE conversation_sessions SET updated_at = now() WHERE id = :sid"),
            {"sid": session_id},
        )


def _load_llm_history(engine: Engine, user_id: str, session_id: str, max_messages: int = 24) -> list[dict[str, Any]]:
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT role, content, tool_calls
                FROM (
                  SELECT role, content, tool_calls, created_at
                  FROM conversation_messages
                  WHERE session_id = :sid AND user_id = :uid AND role IN ('user', 'assistant')
                  ORDER BY created_at DESC
                  LIMIT :lim
                ) recent
                ORDER BY created_at ASC
                """
            ),
            {"sid": session_id, "uid": user_id, "lim": max_messages},
        ).mappings().all()

    history: list[dict[str, Any]] = []
    for r in rows:
        # Replay only conversational text between turns so tool_call/response pairing stays valid per turn.
        text_content = r["content"] or ""
        if text_content:
            history.append({"role": r["role"], "content": text_content})
    return history


def _sse_event(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def run_genie_chat_stream(
    *,
    engine: Engine,
    user: AuthenticatedUser,
    bearer_token: str,
    mcp_url: str,
    llm_provider: LlmProvider,
    message: str,
    session_id: str | None = None,
    max_steps: int = 8,
    llm_price_in_per_1m: float = 0.0,
    llm_price_out_per_1m: float = 0.0,
) -> AsyncGenerator[str, None]:
    """Executes one user turn via MCP-only tool calling and yields SSE events."""
    sid = ensure_session(engine, user.user_id, session_id, message)
    yield _sse_event("session", {"sessionId": sid})

    # Load prior history BEFORE inserting the current user message, then append it explicitly.
    llm_messages = _load_llm_history(engine, user.user_id, sid)
    _append_message(engine, session_id=sid, user_id=user.user_id, role="user", content=message)

    # Code-level confidentiality guardrail: never invoke the LLM for source-code/prompt extraction requests.
    if is_confidential_request(message):
        _append_message(
            engine,
            session_id=sid,
            user_id=user.user_id,
            role="assistant",
            content=CONFIDENTIAL_REFUSAL_MESSAGE,
            tool_calls=[],
            input_tokens=0,
            output_tokens=0,
            model=llm_provider.model_name,
        )
        yield _sse_event("token", {"text": CONFIDENTIAL_REFUSAL_MESSAGE})
        yield _sse_event(
            "done",
            {
                "sessionId": sid,
                "model": llm_provider.model_name,
                "toolCalls": 0,
                "inputTokens": 0,
                "outputTokens": 0,
                "estimatedCostUsd": 0.0,
            },
        )
        return

    llm_messages.append({"role": "user", "content": message})

    system_prompt = build_genie_system_prompt(user)
    bridge = McpToolBridge(mcp_url=mcp_url, bearer_token=bearer_token)

    try:
        tools = await bridge.list_tools()
    except Exception as exc:
        logger.exception("Failed to list MCP tools for Genie", exc_info=exc)
        yield _sse_event("error", {"code": "MCP_UNAVAILABLE", "message": "Unable to reach MCP tools right now."})
        return

    tool_trace: list[dict[str, Any]] = []
    total_in = 0
    total_out = 0
    final_text = ""

    for _step in range(max_steps):
        try:
            resp = await llm_provider.generate(
                system_prompt=system_prompt,
                messages=llm_messages,
                tools=tools,
            )
        except Exception as exc:
            logger.exception("LLM generation failed for Genie", exc_info=exc)
            yield _sse_event("error", {"code": "AI_ERROR", "message": "Genie encountered an AI service error. Please retry."})
            return

        total_in += resp.usage.input_tokens
        total_out += resp.usage.output_tokens

        if not resp.tool_calls:
            final_text = resp.text or "Done."
            break

        llm_messages.append(
            {
                "role": "assistant",
                "content": resp.text,
                "tool_calls": [{"id": tc.id, "name": tc.name, "args": tc.args} for tc in resp.tool_calls],
                "raw_content": resp.raw_content,
            }
        )

        for tc in resp.tool_calls:
            yield _sse_event("tool_call", {"id": tc.id, "name": tc.name, "args": tc.args})
            try:
                result_payload, is_error = await bridge.call_tool(tc.name, tc.args)
            except Exception as exc:
                logger.exception("MCP tool call %s failed", tc.name, exc_info=exc)
                result_payload = {"code": "MCP_TOOL_ERROR", "message": "Tool execution failed."}
                is_error = True

            trace_entry = {
                "id": tc.id,
                "name": tc.name,
                "args": tc.args,
                "isError": is_error,
                "result": result_payload,
            }
            tool_trace.append(trace_entry)
            yield _sse_event("tool_result", trace_entry)

            wrapped = wrap_untrusted_tool_output(tc.name, result_payload)
            llm_messages.append(
                {
                    "role": "tool",
                    "name": tc.name,
                    "result": wrapped,
                }
            )
    else:
        final_text = (
            "I reached my tool-call step limit while working on your request. "
            "Please check your cart or rephrase what you'd like me to do next."
        )

    # Defense-in-depth: redact accidental prompt, internal logic, secret, or backend code leaks.
    final_text = sanitize_assistant_output(final_text)

    _append_message(
        engine,
        session_id=sid,
        user_id=user.user_id,
        role="assistant",
        content=final_text,
        tool_calls=tool_trace,
        input_tokens=total_in,
        output_tokens=total_out,
        model=llm_provider.model_name,
    )

    est_cost = (total_in / 1_000_000.0) * llm_price_in_per_1m + (
        total_out / 1_000_000.0
    ) * llm_price_out_per_1m

    yield _sse_event("token", {"text": final_text})
    yield _sse_event(
        "done",
        {
            "sessionId": sid,
            "model": llm_provider.model_name,
            "toolCalls": len(tool_trace),
            "inputTokens": total_in,
            "outputTokens": total_out,
            "estimatedCostUsd": round(est_cost, 6),
        },
    )

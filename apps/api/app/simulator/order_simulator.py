from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import Engine, text
from sqlalchemy.engine import Connection

logger = logging.getLogger("twiggy.simulator")

NEXT_ORDER_STATUS: dict[str, str] = {
    "PLACED": "ACCEPTED",
    "ACCEPTED": "PREPARING",
    "PREPARING": "OUT_FOR_DELIVERY",
    "OUT_FOR_DELIVERY": "DELIVERED",
}

STAGE_INDEX: dict[str, int] = {
    "PLACED": 0,
    "ACCEPTED": 1,
    "PREPARING": 2,
    "OUT_FOR_DELIVERY": 3,
}


def get_next_transition_time(
    current_status: str,
    stage_ms: tuple[int, int, int, int],
    from_time: datetime | None = None,
) -> datetime | None:
    idx = STAGE_INDEX.get(current_status)
    if idx is None:
        return None
    base = from_time or datetime.now(timezone.utc)
    return base + timedelta(milliseconds=stage_ms[idx])


def _advance_locked_order(
    conn: Connection,
    order_id: str,
    expected_status: str,
    stage_ms: tuple[int, int, int, int],
) -> bool:
    next_status = NEXT_ORDER_STATUS.get(expected_status)
    if not next_status:
        return False

    is_terminal = next_status == "DELIVERED"
    next_at = None if is_terminal else get_next_transition_time(next_status, stage_ms)

    upd = conn.execute(
        text(
            """
            UPDATE orders
            SET status = :next_status,
                next_transition_at = :next_at,
                delivered_at = CASE WHEN :is_terminal THEN now() ELSE delivered_at END,
                updated_at = now()
            WHERE id = CAST(:oid AS uuid) AND status = :expected_status
            """
        ),
        {
            "oid": order_id,
            "expected_status": expected_status,
            "next_status": next_status,
            "next_at": next_at,
            "is_terminal": is_terminal,
        },
    )
    if (upd.rowcount or 0) == 0:
        return False

    conn.execute(
        text(
            """
            INSERT INTO order_status_events (order_id, from_status, to_status, reason)
            VALUES (CAST(:oid AS uuid), :from_status, :to_status, 'simulator_tick')
            """
        ),
        {"oid": order_id, "from_status": expected_status, "to_status": next_status},
    )
    return True


def run_simulator_tick(engine: Engine, stage_ms: tuple[int, int, int, int]) -> int:
    """Atomic multi-worker-safe tick using FOR UPDATE SKIP LOCKED."""
    with engine.begin() as conn:
        due = conn.execute(
            text(
                """
                SELECT id::text AS id, status
                FROM orders
                WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
                  AND next_transition_at IS NOT NULL
                  AND next_transition_at <= now()
                ORDER BY next_transition_at ASC
                LIMIT 25
                FOR UPDATE SKIP LOCKED
                """
            )
        ).mappings().all()

        transitioned = 0
        for row in due:
            if _advance_locked_order(conn, row["id"], row["status"], stage_ms):
                transitioned += 1
        return transitioned


def catch_up_order_if_due(
    engine: Engine, order_id: str, stage_ms: tuple[int, int, int, int]
) -> bool:
    """Single-order lazy catch-up advancing at most 1 due step safely."""
    with engine.begin() as conn:
        row = conn.execute(
            text(
                """
                SELECT id::text AS id, status
                FROM orders
                WHERE id = CAST(:oid AS uuid)
                  AND status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
                  AND next_transition_at IS NOT NULL
                  AND next_transition_at <= now()
                FOR UPDATE SKIP LOCKED
                """
            ),
            {"oid": order_id},
        ).mappings().first()
        if row is None:
            return False
        return _advance_locked_order(conn, row["id"], row["status"], stage_ms)


async def simulator_loop(
    engine: Engine,
    tick_ms: int,
    stage_ms: tuple[int, int, int, int],
    stop_event: asyncio.Event,
) -> None:
    interval_sec = max(0.2, tick_ms / 1000.0)
    while not stop_event.is_set():
        try:
            await asyncio.to_thread(run_simulator_tick, engine, stage_ms)
        except Exception:
            logger.exception("Order simulator tick failed")
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_sec)
        except asyncio.TimeoutError:
            continue

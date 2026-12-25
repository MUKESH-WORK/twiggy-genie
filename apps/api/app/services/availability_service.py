from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timezone
from zoneinfo import ZoneInfo


@dataclass(frozen=True)
class AvailabilityResult:
    open: bool
    reason: str | None = None
    message: str | None = None


_HHMM_RE = re.compile(r"^(\d{2}):(\d{2})$")


def _parse_minutes(hhmm: str) -> int | None:
    match = _HHMM_RE.match(hhmm.strip())
    if not match:
        return None
    h, m = int(match.group(1)), int(match.group(2))
    if h < 0 or h > 23 or m < 0 or m > 59:
        return None
    return h * 60 + m


def is_restaurant_open_now(
    *,
    is_open: bool,
    open_hours: str,
    now: datetime | None = None,
    tz_name: str = "Asia/Kolkata",
) -> AvailabilityResult:
    if not is_open:
        return AvailabilityResult(
            open=False,
            reason="FLAGGED_CLOSED",
            message="Restaurant is currently closed and cannot accept orders.",
        )

    parts = open_hours.strip().split("-")
    if len(parts) != 2:
        return AvailabilityResult(
            open=False,
            reason="INVALID_OPEN_HOURS",
            message="Restaurant opening hours could not be verified; treating as closed.",
        )

    start_mins = _parse_minutes(parts[0])
    end_mins = _parse_minutes(parts[1])
    if start_mins is None or end_mins is None:
        return AvailabilityResult(
            open=False,
            reason="INVALID_OPEN_HOURS",
            message="Restaurant opening hours could not be verified; treating as closed.",
        )

    ref = now or datetime.now(timezone.utc)
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=timezone.utc)
    local_dt = ref.astimezone(ZoneInfo(tz_name))
    current_mins = local_dt.hour * 60 + local_dt.minute

    within_window = (
        start_mins <= current_mins < end_mins
        if start_mins <= end_mins
        else (current_mins >= start_mins or current_mins < end_mins)
    )

    if not within_window:
        return AvailabilityResult(
            open=False,
            reason="OUTSIDE_OPEN_HOURS",
            message=f"Restaurant is outside open hours ({open_hours} {tz_name}).",
        )

    return AvailabilityResult(open=True)

from __future__ import annotations

from app.services.delivery import round_money


def evaluate_cart_budget(
    *, total_amount: float, profile_budget: float, high_value_threshold: float
) -> dict[str, object]:
    total = round_money(total_amount)
    applicable = round_money(profile_budget)
    overage = round_money(total - applicable) if total > applicable else 0.0
    exceeds = total > applicable
    requires_high_value = total > high_value_threshold

    if exceeds:
        status = "EXCEEDS_PROFILE_BUDGET"
    elif requires_high_value:
        status = "REQUIRES_HIGH_VALUE_ACK"
    else:
        status = "WITHIN_BUDGET"

    return {
        "applicableBudget": applicable,
        "overageAmount": overage,
        "exceedsBudget": exceeds,
        "requiresHighValueAck": requires_high_value,
        "status": status,
    }


def evaluate_order_budget(
    *,
    total_amount: float,
    profile_budget: float,
    request_budget: float | None,
    high_value_threshold: float,
) -> dict[str, object]:
    total = round_money(total_amount)
    prof = round_money(profile_budget)
    req = round_money(request_budget) if request_budget is not None else None

    raises_profile = req is not None and req > prof
    applicable = req if req is not None else prof
    exceeds_profile = total > prof or raises_profile
    overage = round_money(total - applicable) if total > applicable else 0.0

    reason: str | None = None
    if total > applicable:
        reason = (
            "EXCEEDS_REQUEST_BUDGET"
            if req is not None and req <= prof
            else "EXCEEDS_PROFILE_BUDGET"
        )
    elif raises_profile:
        reason = "RAISES_PROFILE_BUDGET"

    return {
        "applicableBudget": applicable,
        "budgetOverageAmount": overage,
        "exceedsProfileBudget": exceeds_profile,
        "budgetOverrideReason": reason,
        "requiresBudgetOverrideAck": reason is not None,
        "requiresHighValueAck": total > high_value_threshold,
    }

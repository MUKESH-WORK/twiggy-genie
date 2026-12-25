from __future__ import annotations

from typing import Any


class AppError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details

    def to_http_body(self) -> dict[str, Any]:
        error: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.details:
            error["details"] = self.details
        return {"error": error}


REMEDIATION_BY_CODE: dict[str, str] = {
    "VALIDATION_ERROR": "Check the tool input parameters and retry with valid values.",
    "NOT_FOUND": "Verify the ID exists and belongs to the authenticated user.",
    "EMPTY_CART": "Add at least one safe dish with add_to_cart before previewing an order.",
    "RESTAURANT_CLOSED": "Choose an open restaurant from search_restaurants with openOnly: true.",
    "DIET_CONFLICT": "Choose a compatible dish from get_menu (unsafe dishes are hidden by default).",
    "ALLERGEN_CONFLICT": "Choose an allergen-safe dish from get_menu and explain the allergen conflict to the user.",
    "ALLERGEN_DATA_UNKNOWN": (
        "Do not order dishes with empty/unverified allergen metadata for allergic users. "
        "Pick a tagged safe dish or explain why it cannot be verified."
    ),
    "CROSS_RESTAURANT_CONFLICT": (
        "Ask the user whether to replace their current cart, then pass replaceCart: true only if approved."
    ),
    "QUANTITY_LIMIT_EXCEEDED": "Reduce dish quantity to 20 or fewer.",
    "BUDGET_EXCEEDED": (
        "Pick lower-priced items or ask the user for explicit approval before passing allowBudgetOverride: true."
    ),
    "BUDGET_OVERRIDE_REQUIRED": (
        "Show the preview breakdown and obtain explicit user approval before passing "
        "budgetOverrideConfirmed: true to place_order."
    ),
    "HIGH_VALUE_CONFIRMATION_REQUIRED": (
        "Orders above ₹2,000 require a second explicit user confirmation before passing highValueConfirmed: true."
    ),
    "CONFIRMATION_INVALID": "Call preview_order to obtain a valid confirmationId for this user.",
    "CONFIRMATION_INVALIDATED": (
        "User profile restrictions changed after preview. Call preview_order again."
    ),
    "CONFIRMATION_EXPIRED": "Call preview_order again to generate a fresh confirmationId.",
    "CONFIRMATION_ALREADY_USED": "Do not reuse a confirmationId. Check track_order to view the placed order.",
    "CART_MODIFIED_AFTER_PREVIEW": "The cart changed after preview. Call preview_order again before placing.",
    "INVALID_ORDER_TRANSITION": "Cancellation is allowed only while an order is PLACED or ACCEPTED.",
}


def to_mcp_error_payload(err: Exception) -> dict[str, Any]:
    if isinstance(err, AppError):
        payload: dict[str, Any] = {
            "code": err.code,
            "message": err.message,
            "remediation": REMEDIATION_BY_CODE.get(
                err.code, "Explain the error clearly to the user and adjust the request."
            ),
        }
        if err.details:
            payload["details"] = err.details
        return payload
    return {
        "code": "INTERNAL_ERROR",
        "message": "An unexpected error occurred while executing the tool.",
        "remediation": "Retry once or inform the user of the temporary failure.",
    }

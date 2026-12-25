from __future__ import annotations

from dataclasses import dataclass

from app.schemas.common import TRACKED_ALLERGENS, normalize_allergen_key

_TRACKED_SET = set(TRACKED_ALLERGENS)


@dataclass(frozen=True)
class DishSafetyResult:
    safe: bool
    code: str | None = None
    reason: str | None = None


def is_diet_compatible(*, veg_type: str, jain_friendly: bool, diet: str) -> bool:
    if diet == "nonveg":
        return True
    if diet == "eggetarian":
        return veg_type in ("veg", "egg")
    if diet == "veg":
        return veg_type == "veg"
    if diet == "jain":
        return veg_type == "veg" and bool(jain_friendly)
    return False


def evaluate_dish_safety(
    *,
    dish_name: str,
    veg_type: str,
    jain_friendly: bool,
    dish_allergens: list[str],
    user_diet: str,
    user_allergens: list[str],
    block_empty_allergens_for_allergic_users: bool = True,
) -> DishSafetyResult:
    if not is_diet_compatible(veg_type=veg_type, jain_friendly=jain_friendly, diet=user_diet):
        if user_diet == "jain":
            msg = f'Dish "{dish_name}" is not verified Jain-friendly.'
        else:
            msg = f'Dish "{dish_name}" ({veg_type}) is incompatible with {user_diet} diet.'
        return DishSafetyResult(safe=False, code="DIET_CONFLICT", reason=msg)

    normalized_user = [normalize_allergen_key(a) for a in user_allergens if a and a.strip()]
    if not normalized_user:
        return DishSafetyResult(safe=True)

    untracked = [a for a in normalized_user if a not in _TRACKED_SET]
    if untracked:
        return DishSafetyResult(
            safe=False,
            code="ALLERGEN_DATA_UNKNOWN",
            reason=(
                f"Cannot verify absence of untracked allergen(s): {', '.join(untracked)}. "
                "Failing closed for safety."
            ),
        )

    normalized_dish = {normalize_allergen_key(a) for a in dish_allergens if a and a.strip()}
    if not normalized_dish and block_empty_allergens_for_allergic_users:
        return DishSafetyResult(
            safe=False,
            code="ALLERGEN_DATA_UNKNOWN",
            reason=(
                f'Dish "{dish_name}" has empty allergen metadata (allergens: []), '
                "which does not prove it is allergen-free."
            ),
        )

    conflicts = [a for a in normalized_user if a in normalized_dish]
    if conflicts:
        return DishSafetyResult(
            safe=False,
            code="ALLERGEN_CONFLICT",
            reason=f'Dish "{dish_name}" contains restricted allergen(s): {", ".join(conflicts)}.',
        )

    return DishSafetyResult(safe=True)

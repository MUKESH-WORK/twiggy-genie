from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SUPPORTED_CITIES: tuple[str, ...] = (
    "Bengaluru",
    "Chennai",
    "Delhi",
    "Hyderabad",
    "Mumbai",
    "Pune",
)
_CITY_LOOKUP: dict[str, str] = {c.lower(): c for c in SUPPORTED_CITIES}

TRACKED_ALLERGENS: tuple[str, ...] = (
    "dairy",
    "egg",
    "gluten",
    "peanut",
    "shellfish",
    "soy",
    "tree_nut",
)
_TRACKED_ALLERGEN_SET = set(TRACKED_ALLERGENS)

ALLERGEN_ALIASES: dict[str, str] = {
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "cheese": "dairy",
    "paneer": "dairy",
    "butter": "dairy",
    "ghee": "dairy",
    "egg": "egg",
    "eggs": "egg",
    "gluten": "gluten",
    "wheat": "gluten",
    "maida": "gluten",
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "shellfish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "soybeans": "soy",
    "tree_nut": "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "tree_nuts": "tree_nut",
    "treenut": "tree_nut",
    "treenuts": "tree_nut",
    "cashew": "tree_nut",
    "almond": "tree_nut",
    "walnut": "tree_nut",
    "pistachio": "tree_nut",
}

DietProfile = Literal["veg", "jain", "eggetarian", "nonveg"]
VegType = Literal["veg", "egg", "nonveg"]
OrderStatus = Literal[
    "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"
]
BudgetOverrideReason = Literal[
    "EXCEEDS_REQUEST_BUDGET", "EXCEEDS_PROFILE_BUDGET", "RAISES_PROFILE_BUDGET"
]


def normalize_allergen_key(raw: str) -> str:
    cleaned = raw.strip().lower()
    return ALLERGEN_ALIASES.get(cleaned, cleaned)


def validate_city(value: str) -> str:
    match = _CITY_LOOKUP.get(value.strip().lower())
    if not match:
        raise ValueError(
            f'Unsupported city "{value}". Supported cities: {", ".join(SUPPORTED_CITIES)}.'
        )
    return match


def validate_tracked_allergens(items: list[str]) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for raw in items:
        if not raw or not raw.strip():
            raise ValueError("Allergen entries must be non-empty strings.")
        key = normalize_allergen_key(raw)
        if key not in _TRACKED_ALLERGEN_SET:
            raise ValueError(
                f'Unsupported allergen "{raw}". Allowed tracked keys (or aliases): '
                f'{", ".join(TRACKED_ALLERGENS)}.'
            )
        if key not in seen:
            seen.add(key)
            result.append(key)
    return result


class ApiModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")


class EvalTokenRequest(ApiModel):
    diet: DietProfile
    allergens: list[str] = Field(default_factory=list)
    city: str
    budget: float = Field(gt=0, le=1_000_000)

    @field_validator("city")
    @classmethod
    def _city(cls, v: str) -> str:
        return validate_city(v)

    @field_validator("allergens")
    @classmethod
    def _allergens(cls, v: list[str]) -> list[str]:
        return validate_tracked_allergens(v)


class RegisterRequest(ApiModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    fullName: str = Field(min_length=1, max_length=120)
    city: str
    diet: DietProfile
    allergens: list[str] = Field(default_factory=list)
    budget: float = Field(gt=0, le=1_000_000)
    deliveryAddress: str | None = Field(default=None, max_length=500)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if "@" not in cleaned or "." not in cleaned.split("@", 1)[-1]:
            raise ValueError("Invalid email address.")
        return cleaned

    @field_validator("fullName")
    @classmethod
    def _full_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("fullName must not be empty.")
        return cleaned

    @field_validator("city")
    @classmethod
    def _city(cls, v: str) -> str:
        return validate_city(v)

    @field_validator("allergens")
    @classmethod
    def _allergens(cls, v: list[str]) -> list[str]:
        return validate_tracked_allergens(v)


class LoginRequest(ApiModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return v.strip().lower()


class UpdateProfileRequest(ApiModel):
    city: str | None = None
    deliveryAddress: str | None = Field(default=None, max_length=500)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    diet: DietProfile | None = None
    allergens: list[str] | None = None
    budget: float | None = Field(default=None, gt=0, le=1_000_000)

    @field_validator("city")
    @classmethod
    def _city(cls, v: str | None) -> str | None:
        return validate_city(v) if v is not None else None

    @field_validator("allergens")
    @classmethod
    def _allergens(cls, v: list[str] | None) -> list[str] | None:
        return validate_tracked_allergens(v) if v is not None else None

    @model_validator(mode="after")
    def _non_empty(self) -> "UpdateProfileRequest":
        if not self.model_fields_set:
            raise ValueError("At least one profile field must be provided.")
        return self


class CartItemMutationRequest(ApiModel):
    dishId: str = Field(min_length=1, max_length=32)
    quantity: int = Field(ge=0, le=20)
    mode: Literal["add", "set"] = "add"
    specialInstructions: str | None = Field(default=None, max_length=250)
    replaceCart: bool = False
    allowBudgetOverride: bool = False


class CartPatchItemRequest(ApiModel):
    quantity: int = Field(ge=0, le=20)
    specialInstructions: str | None = Field(default=None, max_length=250)
    allowBudgetOverride: bool = False


class PreviewOrderRequest(ApiModel):
    requestBudget: float | None = Field(default=None, gt=0, le=1_000_000)


class PlaceOrderRequest(ApiModel):
    confirmationId: str = Field(min_length=16, max_length=128)
    budgetOverrideConfirmed: bool = False
    highValueConfirmed: bool = False


class CancelOrderRequest(ApiModel):
    reason: str | None = Field(default=None, max_length=250)

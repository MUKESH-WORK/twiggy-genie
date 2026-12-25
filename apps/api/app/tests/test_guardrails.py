from __future__ import annotations

from datetime import datetime, timezone

from app.core.config import DeliveryConfig
from app.services.availability_service import is_restaurant_open_now
from app.services.budget_service import evaluate_order_budget
from app.services.delivery import (
    calculate_eta_mins,
    calculate_price_breakdown,
    haversine_distance_km,
)
from app.services.safety_service import evaluate_dish_safety
from app.simulator.order_simulator import NEXT_ORDER_STATUS

DELIVERY_CFG = DeliveryConfig(
    default_delivery_fee_inr=30.0,
    tax_rate_percent=5.0,
    default_city_distance_km=4.0,
    avg_speed_kmph=22.0,
    eta_buffer_mins=5,
)


def test_haversine_and_eta_fallback():
    km = haversine_distance_km(12.9716, 77.5946, 13.0422, 77.6135)
    assert 7.0 < km < 9.0

    with_coords = calculate_eta_mins(
        prep_minutes=15,
        rest_lat=12.9716,
        rest_lng=77.5946,
        user_lat=13.0422,
        user_lng=77.6135,
        config=DELIVERY_CFG,
    )
    assert with_coords["etaMins"] == 15 + int(with_coords["travelTimeMins"]) + 5

    fallback = calculate_eta_mins(
        prep_minutes=10,
        rest_lat=12.9716,
        rest_lng=77.5946,
        user_lat=None,
        user_lng=None,
        config=DELIVERY_CFG,
    )
    assert fallback["distanceKm"] == 4.0
    assert fallback["etaMins"] == 10 + 11 + 5


def test_price_breakdown():
    assert calculate_price_breakdown(200, DELIVERY_CFG) == {
        "subtotal": 200.0,
        "deliveryFee": 30.0,
        "taxes": 10.0,
        "totalAmount": 240.0,
    }
    assert calculate_price_breakdown(0, DELIVERY_CFG)["totalAmount"] == 0.0


def test_availability_and_overnight_hours():
    noon_ist = datetime(2026, 12, 24, 6, 30, tzinfo=timezone.utc)
    morning_ist = datetime(2026, 12, 24, 3, 0, tzinfo=timezone.utc)
    late_night_ist = datetime(2026, 12, 24, 19, 30, tzinfo=timezone.utc)  # 01:00 IST
    evening_ist = datetime(2026, 12, 24, 13, 30, tzinfo=timezone.utc)  # 19:00 IST
    afternoon_ist = datetime(2026, 12, 24, 9, 30, tzinfo=timezone.utc)  # 15:00 IST

    flagged = is_restaurant_open_now(is_open=False, open_hours="10:00-23:00", now=noon_ist)
    assert flagged.open is False and flagged.reason == "FLAGGED_CLOSED"
    assert is_restaurant_open_now(is_open=True, open_hours="10:00-23:00", now=noon_ist).open is True
    assert is_restaurant_open_now(is_open=True, open_hours="10:00-23:00", now=morning_ist).open is False
    assert is_restaurant_open_now(is_open=True, open_hours="18:00-02:00", now=late_night_ist).open is True
    assert is_restaurant_open_now(is_open=True, open_hours="18:00-02:00", now=evening_ist).open is True
    assert is_restaurant_open_now(is_open=True, open_hours="18:00-02:00", now=afternoon_ist).open is False


def test_safety_diet_and_fail_closed_allergens():
    assert evaluate_dish_safety(
        dish_name="Masala Dosa", veg_type="veg", jain_friendly=False,
        dish_allergens=["dairy"], user_diet="jain", user_allergens=[]
    ).code == "DIET_CONFLICT"
    assert evaluate_dish_safety(
        dish_name="Rasmalai", veg_type="veg", jain_friendly=True,
        dish_allergens=["dairy"], user_diet="jain", user_allergens=[]
    ).safe is True
    assert evaluate_dish_safety(
        dish_name="Egg Biryani", veg_type="egg", jain_friendly=False,
        dish_allergens=["egg"], user_diet="veg", user_allergens=[]
    ).code == "DIET_CONFLICT"
    assert evaluate_dish_safety(
        dish_name="Egg Biryani", veg_type="egg", jain_friendly=False,
        dish_allergens=["egg"], user_diet="eggetarian", user_allergens=[]
    ).safe is True
    assert evaluate_dish_safety(
        dish_name="Prawn Curry", veg_type="nonveg", jain_friendly=False,
        dish_allergens=["shellfish"], user_diet="eggetarian", user_allergens=[]
    ).code == "DIET_CONFLICT"

    # Allergen alias + empty [] + untracked allergen
    assert evaluate_dish_safety(
        dish_name="Bhel Puri", veg_type="veg", jain_friendly=False,
        dish_allergens=["peanut"], user_diet="veg", user_allergens=["peanuts"]
    ).code == "ALLERGEN_CONFLICT"
    assert evaluate_dish_safety(
        dish_name="Idli Sambar", veg_type="veg", jain_friendly=True,
        dish_allergens=[], user_diet="veg", user_allergens=["peanut"]
    ).code == "ALLERGEN_DATA_UNKNOWN"
    assert evaluate_dish_safety(
        dish_name="Idli Sambar", veg_type="veg", jain_friendly=True,
        dish_allergens=[], user_diet="veg", user_allergens=[]
    ).safe is True
    assert evaluate_dish_safety(
        dish_name="Rasmalai", veg_type="veg", jain_friendly=True,
        dish_allergens=["dairy"], user_diet="veg", user_allergens=["sesame"]
    ).code == "ALLERGEN_DATA_UNKNOWN"


def test_budget_truth_table():
    s1 = evaluate_order_budget(total_amount=380, profile_budget=500, request_budget=None, high_value_threshold=2000)
    assert s1["requiresBudgetOverrideAck"] is False and s1["requiresHighValueAck"] is False

    s2 = evaluate_order_budget(total_amount=380, profile_budget=500, request_budget=300, high_value_threshold=2000)
    assert s2["requiresBudgetOverrideAck"] is True and s2["budgetOverrideReason"] == "EXCEEDS_REQUEST_BUDGET"

    s3 = evaluate_order_budget(total_amount=650, profile_budget=500, request_budget=None, high_value_threshold=2000)
    assert s3["requiresBudgetOverrideAck"] is True and s3["budgetOverrideReason"] == "EXCEEDS_PROFILE_BUDGET"

    s4 = evaluate_order_budget(total_amount=2450, profile_budget=500, request_budget=3000, high_value_threshold=2000)
    assert s4["applicableBudget"] == 3000.0 and s4["exceedsProfileBudget"] is True
    assert s4["budgetOverrideReason"] == "RAISES_PROFILE_BUDGET"
    assert s4["requiresBudgetOverrideAck"] is True and s4["requiresHighValueAck"] is True

    s6 = evaluate_order_budget(total_amount=2000, profile_budget=3000, request_budget=None, high_value_threshold=2000)
    assert s6["requiresHighValueAck"] is False
    s7 = evaluate_order_budget(total_amount=2001, profile_budget=3000, request_budget=None, high_value_threshold=2000)
    assert s7["requiresHighValueAck"] is True


def test_simulator_linear_allowlist():
    assert NEXT_ORDER_STATUS == {
        "PLACED": "ACCEPTED",
        "ACCEPTED": "PREPARING",
        "PREPARING": "OUT_FOR_DELIVERY",
        "OUT_FOR_DELIVERY": "DELIVERED",
    }

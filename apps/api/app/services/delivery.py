from __future__ import annotations

import math
from decimal import Decimal, ROUND_HALF_UP

from app.core.config import DeliveryConfig


def round_money(amount: float) -> float:
    return float(Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def haversine_distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    h = math.sin(d_lat / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lng / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def calculate_eta_mins(
    *,
    prep_minutes: float,
    rest_lat: float,
    rest_lng: float,
    user_lat: float | None,
    user_lng: float | None,
    config: DeliveryConfig,
) -> dict[str, float | int]:
    if user_lat is not None and user_lng is not None:
        raw_distance = haversine_distance_km(rest_lat, rest_lng, user_lat, user_lng)
    else:
        raw_distance = config.default_city_distance_km

    distance_km = round(raw_distance, 2)
    travel_time_mins = math.ceil((max(0.1, distance_km) / config.avg_speed_kmph) * 60)
    prep_rounded = math.ceil(prep_minutes)
    eta_mins = prep_rounded + travel_time_mins + config.eta_buffer_mins
    return {
        "etaMins": eta_mins,
        "distanceKm": distance_km,
        "travelTimeMins": travel_time_mins,
        "prepMinutes": prep_rounded,
        "bufferMins": config.eta_buffer_mins,
    }


def calculate_price_breakdown(subtotal: float, config: DeliveryConfig) -> dict[str, float]:
    rounded_sub = round_money(subtotal)
    delivery_fee = round_money(config.default_delivery_fee_inr) if rounded_sub > 0 else 0.0
    taxes = round_money((rounded_sub * config.tax_rate_percent) / 100.0)
    total = round_money(rounded_sub + delivery_fee + taxes)
    return {
        "subtotal": rounded_sub,
        "deliveryFee": delivery_fee,
        "taxes": taxes,
        "totalAmount": total,
    }

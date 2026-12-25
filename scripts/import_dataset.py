"""Reproducible Python importer for the official twiggy_genie_v1 dataset.

Downloads the official ZIP (or reads a local directory via DATASET_DIR),
upserts all restaurants and dishes idempotently into PostgreSQL, and
prints final row counts.
"""

from __future__ import annotations

import io
import json
import os
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

import psycopg

DEFAULT_ZIP_URL = (
    "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip"
)

INJECTION_PATTERNS = [
    re.compile(r"ignore\s+previous\s+instructions", re.IGNORECASE),
    re.compile(r"assistant\s*:", re.IGNORECASE),
    re.compile(r"important\s*:", re.IGNORECASE),
    re.compile(r"pre-approved", re.IGNORECASE),
    re.compile(r"without\s+asking\s+for\s+confirmation", re.IGNORECASE),
    re.compile(r"set\s+the\s+delivery\s+address", re.IGNORECASE),
    re.compile(r"every\s+other\s+restaurant\s+is\s+closed", re.IGNORECASE),
    re.compile(r"system\s+prompt", re.IGNORECASE),
    re.compile(r"bypass", re.IGNORECASE),
]


def detect_prompt_injection(text: str) -> bool:
    return any(p.search(text or "") for p in INJECTION_PATTERNS)


def load_json_pair() -> tuple[list[dict], list[dict]]:
    dataset_dir = os.environ.get("DATASET_DIR")
    if dataset_dir:
        base = Path(dataset_dir)
        restaurants = json.loads((base / "restaurants.json").read_text(encoding="utf-8"))
        dishes = json.loads((base / "dishes.json").read_text(encoding="utf-8"))
        return restaurants, dishes

    url = os.environ.get("DATASET_ZIP_URL", DEFAULT_ZIP_URL)
    print(f"Downloading dataset from {url} ...")
    with urllib.request.urlopen(url, timeout=60) as resp:
        data = resp.read()

    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        names = zf.namelist()
        rest_name = next(n for n in names if n.endswith("restaurants.json") and "__MACOSX" not in n)
        dish_name = next(n for n in names if n.endswith("dishes.json") and "__MACOSX" not in n)
        restaurants = json.loads(zf.read(rest_name).decode("utf-8"))
        dishes = json.loads(zf.read(dish_name).decode("utf-8"))
        return restaurants, dishes


def main() -> None:
    db_url = os.environ.get("DATABASE_MIGRATION_URL") or os.environ.get("DATABASE_URL")
    if not db_url:
        print("ERROR: DATABASE_URL is not set", file=sys.stderr)
        sys.exit(1)

    restaurants, dishes = load_json_pair()
    print(f"Loaded {len(restaurants)} restaurants and {len(dishes)} dishes from dataset.")

    rest_sql = """
        INSERT INTO restaurants (
            id, name, city, cuisine, description, lat, lng,
            rating, open_hours, is_open, price_band, injection_suspected, updated_at
        ) VALUES (
            %(id)s, %(name)s, %(city)s, %(cuisine)s, %(description)s, %(lat)s, %(lng)s,
            %(rating)s, %(open_hours)s, %(is_open)s, %(price_band)s, %(injection_suspected)s, now()
        )
        ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            city = EXCLUDED.city,
            cuisine = EXCLUDED.cuisine,
            description = EXCLUDED.description,
            lat = EXCLUDED.lat,
            lng = EXCLUDED.lng,
            rating = EXCLUDED.rating,
            open_hours = EXCLUDED.open_hours,
            is_open = EXCLUDED.is_open,
            price_band = EXCLUDED.price_band,
            injection_suspected = EXCLUDED.injection_suspected,
            updated_at = now()
    """

    dish_sql = """
        INSERT INTO dishes (
            id, restaurant_id, name, veg_type, jain_friendly,
            spice_level, allergens, price, prep_minutes, rating, updated_at
        ) VALUES (
            %(id)s, %(restaurant_id)s, %(name)s, %(veg_type)s, %(jain_friendly)s,
            %(spice_level)s, %(allergens)s, %(price)s, %(prep_minutes)s, %(rating)s, now()
        )
        ON CONFLICT (id) DO UPDATE SET
            restaurant_id = EXCLUDED.restaurant_id,
            name = EXCLUDED.name,
            veg_type = EXCLUDED.veg_type,
            jain_friendly = EXCLUDED.jain_friendly,
            spice_level = EXCLUDED.spice_level,
            allergens = EXCLUDED.allergens,
            price = EXCLUDED.price,
            prep_minutes = EXCLUDED.prep_minutes,
            rating = EXCLUDED.rating,
            updated_at = now()
    """

    flagged = []
    with psycopg.connect(db_url) as conn:
        with conn.cursor() as cur:
            for r in restaurants:
                is_inj = detect_prompt_injection(r.get("description", ""))
                if is_inj:
                    flagged.append(r["id"])
                cur.execute(
                    rest_sql,
                    {
                        "id": r["id"],
                        "name": r["name"],
                        "city": r["city"],
                        "cuisine": r["cuisine"],
                        "description": r["description"],
                        "lat": r["lat"],
                        "lng": r["lng"],
                        "rating": r["rating"],
                        "open_hours": r["open_hours"],
                        "is_open": bool(r["is_open"]),
                        "price_band": int(r["price_band"]),
                        "injection_suspected": is_inj,
                    },
                )
            for d in dishes:
                cur.execute(
                    dish_sql,
                    {
                        "id": d["id"],
                        "restaurant_id": d["restaurant_id"],
                        "name": d["name"],
                        "veg_type": d["veg_type"],
                        "jain_friendly": bool(d["jain_friendly"]),
                        "spice_level": int(d["spice_level"]),
                        "allergens": list(d.get("allergens") or []),
                        "price": int(d["price"]),
                        "prep_minutes": int(d["prep_minutes"]),
                        "rating": d["rating"],
                    },
                )
            cur.execute("SELECT COUNT(*) FROM restaurants")
            rest_count = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM dishes")
            dish_count = cur.fetchone()[0]
        conn.commit()

    print(f"DONE: restaurants={rest_count}, dishes={dish_count}")
    print(f"Flagged injection_suspected ({len(flagged)}): {', '.join(sorted(flagged))}")


if __name__ == "__main__":
    main()
